// csv-calc.js — pure calculations for the CSV workbench: exact decimal
// arithmetic, column summaries, the calculated-column expression grammar,
// calculated-column assembly, and chart preparation.
//
// Contract:
//   - ES module, zero dependencies. No DOM, no network, no storage, no eval,
//     no `new Function`. All functions are pure; no module-level mutable state.
//   - Decimal values cross this API as exact text and are never coerced into
//     Number on the value path; arithmetic uses BigInt. `Number` appears only
//     for pixel geometry and tick scaling inside `prepareChart`.
//   - Accepted decimal text: a plain decimal (`123`, `-0.5`, `.5`, `+7.`), or
//     exponent form (`1e3`, `2.5E-4`) whose expanded decimal scale is at most
//     20 and a magnitude of at most 40 digits after the leading zeros; those
//     bounds apply to every accepted decimal, plain or exponent form. Output is
//     canonical: no exponent, no leading "+", no trailing fractional zeros,
//     "0.5" not ".5", "-0.5" for negatives, "0" for zero.
//   - Every fallible call returns an object with `ok`; user input never
//     throws. Row markers (#MISSING!, #VALUE!, #DIV/0!, #RANGE!) and
//     definition errors (#SYNTAX!, #NAME?) are returned, never raised.

const NUMERIC_RE = /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/;

const MAX_EXPRESSION_LENGTH = 500;
const MAX_LITERAL_FRACTION_DIGITS = 12;
const MAX_EXPANDED_SCALE = 20;
const MAX_SIGNIFICANT_DIGITS = 40;
const MAX_ROUND_DIGITS = 12;
const DIV_FRACTION_DIGITS = 12;

const BAR_POINT_LIMIT = 200;
const LINE_POINT_LIMIT = 2000;

const MARGIN_LEFT = 48;
const MARGIN_RIGHT = 8;
const MARGIN_TOP = 8;
const MARGIN_BOTTOM = 28;

const COMPARATOR_TEXTS = ["<=", ">=", "<>", "<", ">", "="];

// ---------------------------------------------------------------------------
// Decimal core (internal). A parsed decimal is { neg, d, scale }: the exact
// value (-1 if neg) * d / 10^scale with d > 0 or the zero value, no leading
// zeros and no trailing fractional zeros.
// ---------------------------------------------------------------------------

function parsePlainDecimal(t) {
  let neg = false;
  let body = t;
  if (body.charAt(0) === "+" || body.charAt(0) === "-") {
    neg = body.charAt(0) === "-";
    body = body.slice(1);
  }
  const m = /^(\d*)(?:\.(\d*))?$/.exec(body);
  if (m === null) return null;
  const int = m[1] || "";
  const frac = m[2] || "";
  if (int === "" && frac === "") return null;
  return { neg, int, frac };
}

// Parse accepted decimal text, or report why it is not accepted:
// { invalid: true } for text outside the numeric pattern, { range: true } for
// text beyond the expanded scale / significant-digit bounds.
function parseDecimalValue(text) {
  if (typeof text !== "string" || !NUMERIC_RE.test(text)) {
    return { invalid: true };
  }
  const t = text.trim();
  const eMatch = /[eE]/.exec(t);
  if (eMatch === null) {
    const p = parsePlainDecimal(t);
    if (p === null) return { invalid: true };
    const significant = (p.int + p.frac).replace(/^0+(?=\d)/, "") || "0";
    if (significant.length > MAX_SIGNIFICANT_DIGITS) return { range: true };
    if (p.frac.length > MAX_EXPANDED_SCALE) return { range: true };
    return makeRep(p.neg, p.int + p.frac, p.frac.length);
  }
  const mant = parsePlainDecimal(t.slice(0, eMatch.index));
  if (mant === null) return { invalid: true };
  const exp = Number(t.slice(eMatch.index + 1));
  let digits = (mant.int + mant.frac).replace(/^0+(?=\d)/, "") || "0";
  let scale = mant.frac.length - exp;
  // Bound the expansion before building any digit string: a negative scale
  // appends -scale zeros to the right, so a huge exponent must not reach
  // "0".repeat, and trailing zeros count toward the significant-digit bound.
  if (!Number.isFinite(scale)) return { range: true };
  if (digits.length + Math.max(-scale, 0) > MAX_SIGNIFICANT_DIGITS) return { range: true };
  if (scale > MAX_EXPANDED_SCALE) return { range: true };
  if (scale < 0) {
    digits += "0".repeat(-scale);
    scale = 0;
  }
  return makeRep(mant.neg, digits, scale);
}

// Normalize a digit string + scale into the canonical representation.
function makeRep(neg, digitsStr, scale) {
  let digits = digitsStr.replace(/^0+(?=\d)/, "");
  if (digits === "0") return { neg: false, d: 0n, scale: 0 };
  while (scale > 0 && digits.endsWith("0")) {
    digits = digits.slice(0, -1);
    scale -= 1;
  }
  return { neg, d: BigInt(digits), scale };
}

function canonicalFromRep(rep) {
  if (rep.d === 0n) return "0";
  const sign = rep.neg ? "-" : "";
  const digits = rep.d.toString();
  const scale = rep.scale;
  if (scale === 0) return sign + digits;
  if (scale >= digits.length) {
    return sign + "0." + "0".repeat(scale - digits.length) + digits;
  }
  return sign + digits.slice(0, digits.length - scale) + "." + digits.slice(digits.length - scale);
}

function zeroRep() {
  return { neg: false, d: 0n, scale: 0 };
}

function negateRep(rep) {
  if (rep.d === 0n) return rep;
  return { neg: !rep.neg, d: rep.d, scale: rep.scale };
}

function addReps(a, b) {
  const scale = Math.max(a.scale, b.scale);
  const av = (a.neg ? -a.d : a.d) * 10n ** BigInt(scale - a.scale);
  const bv = (b.neg ? -b.d : b.d) * 10n ** BigInt(scale - b.scale);
  const sum = av + bv;
  return makeRep(sum < 0n, (sum < 0n ? -sum : sum).toString(), scale);
}

function mulReps(a, b) {
  const product = a.d * b.d;
  return makeRep(a.neg !== b.neg, product.toString(), a.scale + b.scale);
}

// Half-up rounding of a positive BigInt quotient: floor((num + den/2) / den).
function halfUpDiv(num, den) {
  return (2n * num + den) / (2n * den);
}

function divReps(a, b) {
  if (b.d === 0n) return null;
  const shift = b.scale - a.scale + DIV_FRACTION_DIGITS;
  const num = a.d * 10n ** BigInt(Math.max(shift, 0));
  const den = b.d * 10n ** BigInt(Math.max(-shift, 0));
  const q = halfUpDiv(num, den);
  const neg = a.neg !== b.neg && q !== 0n;
  return makeRep(neg, q.toString(), DIV_FRACTION_DIGITS);
}

function compareReps(a, b) {
  const scale = Math.max(a.scale, b.scale);
  const av = (a.neg ? -a.d : a.d) * 10n ** BigInt(scale - a.scale);
  const bv = (b.neg ? -b.d : b.d) * 10n ** BigInt(scale - b.scale);
  if (av < bv) return -1;
  if (av > bv) return 1;
  return 0;
}

function roundRep(rep, digits) {
  if (rep.d === 0n) return zeroRep();
  if (rep.scale <= digits) {
    const scaled = rep.d * 10n ** BigInt(digits - rep.scale);
    return makeRep(rep.neg, scaled.toString(), digits);
  }
  const q = halfUpDiv(rep.d, 10n ** BigInt(rep.scale - digits));
  return makeRep(rep.neg, q.toString(), digits);
}

function textOf(value) {
  return typeof value === "string" ? value : String(value);
}

function notDecimalResult(value) {
  return { ok: false, code: "#VALUE!", message: '"' + textOf(value) + '" is not a decimal number.' };
}

function outOfRangeResult() {
  return {
    ok: false,
    code: "#RANGE!",
    message: "Decimal is outside the accepted range (expanded scale at most 20, magnitude at most 40 digits after leading zeros).",
  };
}

// ---------------------------------------------------------------------------
// Text classification.
// ---------------------------------------------------------------------------

/**
 * Whether text is null, undefined, or whitespace only.
 *
 * @param {string | null | undefined} text
 * @returns {boolean}
 */
export function isBlankText(text) {
  if (text == null) return true;
  if (typeof text !== "string") return false;
  return text.trim() === "";
}

/**
 * Whether text is an exact numeric cell: it matches
 * /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/ with no coercion.
 *
 * @param {string | null | undefined} text
 * @returns {boolean}
 */
export function isNumericText(text) {
  return typeof text === "string" && NUMERIC_RE.test(text);
}

/**
 * Classify a cell: "blank", "numeric", or "nonNumeric".
 *
 * @param {string | null | undefined} text
 * @returns {"blank" | "numeric" | "nonNumeric"}
 */
export function classifyCell(text) {
  if (isBlankText(text)) return "blank";
  if (isNumericText(text)) return "numeric";
  return "nonNumeric";
}

// ---------------------------------------------------------------------------
// Exact decimal arithmetic. Inputs are decimal strings; outputs are canonical
// decimal strings. Fallible calls return { ok } objects and never throw.
// ---------------------------------------------------------------------------

/**
 * Canonical decimal text for an accepted decimal, or null when text is not
 * an accepted decimal (wrong pattern, or exponent form out of bounds).
 *
 * @param {string} text
 * @returns {string | null}
 */
export function formatDec(text) {
  const p = parseDecimalValue(text);
  if (p.invalid || p.range) return null;
  return canonicalFromRep(p);
}

/**
 * Exact a + b.
 *
 * @param {string} a
 * @param {string} b
 * @returns {{ ok: true, value: string } | { ok: false, code: string, message: string }}
 */
export function addDec(a, b) {
  const pa = parseDecimalValue(a);
  if (pa.invalid) return notDecimalResult(a);
  if (pa.range) return outOfRangeResult();
  const pb = parseDecimalValue(b);
  if (pb.invalid) return notDecimalResult(b);
  if (pb.range) return outOfRangeResult();
  return { ok: true, value: canonicalFromRep(addReps(pa, pb)) };
}

/**
 * Exact a - b.
 *
 * @param {string} a
 * @param {string} b
 * @returns {{ ok: true, value: string } | { ok: false, code: string, message: string }}
 */
export function subDec(a, b) {
  const pa = parseDecimalValue(a);
  if (pa.invalid) return notDecimalResult(a);
  if (pa.range) return outOfRangeResult();
  const pb = parseDecimalValue(b);
  if (pb.invalid) return notDecimalResult(b);
  if (pb.range) return outOfRangeResult();
  return { ok: true, value: canonicalFromRep(addReps(pa, negateRep(pb))) };
}

/**
 * Exact a * b.
 *
 * @param {string} a
 * @param {string} b
 * @returns {{ ok: true, value: string } | { ok: false, code: string, message: string }}
 */
export function mulDec(a, b) {
  const pa = parseDecimalValue(a);
  if (pa.invalid) return notDecimalResult(a);
  if (pa.range) return outOfRangeResult();
  const pb = parseDecimalValue(b);
  if (pb.invalid) return notDecimalResult(b);
  if (pb.range) return outOfRangeResult();
  return { ok: true, value: canonicalFromRep(mulReps(pa, pb)) };
}

/**
 * a / b with at most 12 fractional digits, rounded half-up on the magnitude;
 * #DIV/0! on a zero divisor.
 *
 * @param {string} a
 * @param {string} b
 * @returns {{ ok: true, value: string } | { ok: false, code: string, message: string }}
 */
export function divDec(a, b) {
  const pa = parseDecimalValue(a);
  if (pa.invalid) return notDecimalResult(a);
  if (pa.range) return outOfRangeResult();
  const pb = parseDecimalValue(b);
  if (pb.invalid) return notDecimalResult(b);
  if (pb.range) return outOfRangeResult();
  if (pb.d === 0n) {
    return { ok: false, code: "#DIV/0!", message: "Division by zero." };
  }
  return { ok: true, value: canonicalFromRep(divReps(pa, pb)) };
}

/**
 * Exact three-way comparison: -1, 0, or 1; null when either side is not an
 * accepted decimal.
 *
 * @param {string} a
 * @param {string} b
 * @returns {-1 | 0 | 1 | null}
 */
export function compareDec(a, b) {
  const pa = parseDecimalValue(a);
  if (pa.invalid || pa.range) return null;
  const pb = parseDecimalValue(b);
  if (pb.invalid || pb.range) return null;
  return compareReps(pa, pb);
}

/**
 * Round a half-up on the magnitude at `digits` places (0..12); #VALUE! when
 * digits is outside that range.
 *
 * @param {string} a
 * @param {number} digits
 * @returns {{ ok: true, value: string } | { ok: false, code: string, message: string }}
 */
export function roundDec(a, digits) {
  if (typeof digits !== "number" || !Number.isInteger(digits) || digits < 0 || digits > MAX_ROUND_DIGITS) {
    return { ok: false, code: "#VALUE!", message: "roundDec digits must be an integer from 0 to 12." };
  }
  const pa = parseDecimalValue(a);
  if (pa.invalid) return notDecimalResult(a);
  if (pa.range) return outOfRangeResult();
  return { ok: true, value: canonicalFromRep(roundRep(pa, digits)) };
}

// ---------------------------------------------------------------------------
// Table helpers.
// ---------------------------------------------------------------------------

// Mirrors csv-core.js displayHeaders: width is max(header length, widest row, 1),
// missing header fields display as "Column N", duplicates get " (2)", " (3)"...
function displayHeaders(table) {
  const rows = Array.isArray(table.rows) ? table.rows : [];
  let widest = 0;
  for (const r of rows) {
    if (r.length > widest) widest = r.length;
  }
  const width = Math.max(table.header ? table.header.length : 0, widest, 1);
  const names = [];
  for (let c = 0; c < width; c += 1) {
    const raw = table.header ? table.header[c] : undefined;
    names.push(raw == null ? "Column " + (c + 1) : raw);
  }
  const seen = new Map();
  const out = [];
  for (const name of names) {
    const count = seen.has(name) ? seen.get(name) : 0;
    seen.set(name, count + 1);
    out.push(count === 0 ? name : name + " (" + (count + 1) + ")");
  }
  return out;
}

function resolveScope(options, rowCount) {
  if (options.scope === "visible") {
    return Array.isArray(options.visibleRowIndexes) ? options.visibleRowIndexes : [];
  }
  const indexes = [];
  for (let i = 0; i < rowCount; i += 1) indexes.push(i);
  return indexes;
}

/**
 * Summary of one column over a scope. `count` is the number of rows in scope;
 * a cell is blank when the column index is beyond the row's fields or the text
 * is empty after trimming; numeric per isNumericText within the accepted
 * decimal bounds (an out-of-bounds numeric-pattern cell is nonNumeric);
 * anything else nonNumeric. sum/mean/min/max are canonical decimal strings, all "" when
 * numeric is 0. Scope "visible" uses visibleRowIndexes in the given order.
 *
 * @param {{ header: string[] | null, rows: string[][] }} table
 * @param {number} columnIndex
 * @param {{ scope?: "all" | "visible", visibleRowIndexes?: number[] }} [options]
 * @returns {{ columnIndex: number, header: string, scope: "all" | "visible",
 *   count: number, blank: number, numeric: number, nonNumeric: number,
 *   sum: string, mean: string, min: string, max: string }}
 */
export function summarizeColumn(table, columnIndex, options = {}) {
  const opts = options || {};
  const safeTable = table || { header: null, rows: [] };
  const rows = Array.isArray(safeTable.rows) ? safeTable.rows : [];
  const headers = displayHeaders(safeTable);
  const scope = opts.scope === "visible" ? "visible" : "all";
  const indexes = resolveScope(opts, rows.length);

  let count = 0;
  let blank = 0;
  let numeric = 0;
  let nonNumeric = 0;
  let sumRep = null;
  let minRep = null;
  let maxRep = null;
  for (const rowIndex of indexes) {
    count += 1;
    const row = rows[rowIndex];
    const cell = row && row[columnIndex] != null ? String(row[columnIndex]) : "";
    const kind = classifyCell(cell);
    if (kind === "blank") {
      blank += 1;
      continue;
    }
    if (kind === "nonNumeric") {
      nonNumeric += 1;
      continue;
    }
    const rep = parseDecimalValue(cell);
    if (rep.invalid || rep.range) {
      nonNumeric += 1;
      continue;
    }
    numeric += 1;
    if (sumRep === null) sumRep = rep;
    else sumRep = addReps(sumRep, rep);
    if (minRep === null || compareReps(rep, minRep) < 0) minRep = rep;
    if (maxRep === null || compareReps(rep, maxRep) > 0) maxRep = rep;
  }

  const hasValues = sumRep !== null;
  return {
    columnIndex,
    header: headers[columnIndex] != null ? headers[columnIndex] : "",
    scope,
    count,
    blank,
    numeric,
    nonNumeric,
    sum: hasValues ? canonicalFromRep(sumRep) : "",
    mean: hasValues ? canonicalFromRep(divReps(sumRep, makeRep(false, String(numeric), 0))) : "",
    min: hasValues ? canonicalFromRep(minRep) : "",
    max: hasValues ? canonicalFromRep(maxRep) : "",
  };
}

// ---------------------------------------------------------------------------
// Expression grammar.
//
//   expression := term (("+" | "-") term)*
//   term       := unary (("*" | "/") unary)*
//   unary      := ("+" | "-") unary | primary
//   primary    := number | "[" displayHeader "]" | call | "(" expression ")"
//   call       := "abs" "(" expression ")"
//               | "round" "(" expression "," expression ")"
//               | "min" "(" expression "," expression ("," expression)* ")"
//               | "max" "(" expression "," expression ("," expression)* ")"
//               | "if" "(" expression comparator expression "," expression "," expression ")"
//   comparator := "<" | "<=" | ">" | ">=" | "=" | "<>"
//
// Whitespace around tokens is allowed. Numeric literals are plain decimal only
// with at most 12 fractional digits. Sources longer than 500 characters are
// rejected. Syntax errors carry the 0-based code-unit offset where scanning
// failed; an unknown column name is #NAME? and names the column.
// ---------------------------------------------------------------------------

function isWhitespaceChar(ch) {
  return ch === " " || ch === "\t" || ch === "\r" || ch === "\n";
}

function tokenizeExpression(source) {
  const tokens = [];
  const n = source.length;
  let i = 0;
  while (i < n) {
    const ch = source[i];
    if (isWhitespaceChar(ch)) {
      i += 1;
      continue;
    }
    if (ch === "[") {
      const close = source.indexOf("]", i + 1);
      if (close === -1) {
        return { ok: false, code: "#SYNTAX!", message: "Unterminated column reference.", offset: i };
      }
      tokens.push({ type: "ref", name: source.slice(i + 1, close), offset: i });
      i = close + 1;
      continue;
    }
    if ((ch >= "0" && ch <= "9") || ch === ".") {
      const m = /^(?:\d+\.?\d*|\.\d+)/.exec(source.slice(i));
      if (m === null) {
        return { ok: false, code: "#SYNTAX!", message: 'Unexpected character "' + ch + '".', offset: i };
      }
      const text = m[0];
      const dot = text.indexOf(".");
      const fractionDigits = dot === -1 ? 0 : text.length - dot - 1;
      if (fractionDigits > MAX_LITERAL_FRACTION_DIGITS) {
        return {
          ok: false,
          code: "#SYNTAX!",
          message: 'Numeric literal "' + text + '" has more than 12 fractional digits.',
          offset: i,
        };
      }
      tokens.push({ type: "num", text, offset: i });
      i += text.length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i));
      const text = m[0];
      tokens.push({ type: "name", text, offset: i });
      i += text.length;
      continue;
    }
    const two = source.slice(i, i + 2);
    if (two === "<=" || two === ">=" || two === "<>") {
      tokens.push({ type: "op", text: two, offset: i });
      i += 2;
      continue;
    }
    if ("+-*/(),".indexOf(ch) !== -1 || ch === "<" || ch === ">" || ch === "=") {
      tokens.push({ type: "op", text: ch, offset: i });
      i += 1;
      continue;
    }
    return { ok: false, code: "#SYNTAX!", message: 'Unexpected character "' + ch + '".', offset: i };
  }
  return { ok: true, tokens };
}

function makeParserState(tokens, source, headers) {
  return { tokens, source, headers, pos: 0 };
}

function peekToken(state) {
  return state.pos < state.tokens.length ? state.tokens[state.pos] : null;
}

function syntaxError(state, message, token) {
  return {
    ok: false,
    code: "#SYNTAX!",
    message,
    offset: token !== null && typeof token.offset === "number" ? token.offset : state.source.length,
  };
}

function expectOp(state, text) {
  const tok = peekToken(state);
  if (tok === null || tok.type !== "op" || tok.text !== text) {
    return syntaxError(state, 'Expected "' + text + '".', tok);
  }
  state.pos += 1;
  return null;
}

function parseExpr(state) {
  const first = parseTerm(state);
  if (first.error) return first;
  let node = first.ast;
  for (;;) {
    const tok = peekToken(state);
    if (tok === null || tok.type !== "op" || (tok.text !== "+" && tok.text !== "-")) break;
    state.pos += 1;
    const rhs = parseTerm(state);
    if (rhs.error) return rhs;
    node = { kind: "bin", op: tok.text, left: node, right: rhs.ast };
  }
  return { ast: node };
}

function parseTerm(state) {
  const first = parseUnary(state);
  if (first.error) return first;
  let node = first.ast;
  for (;;) {
    const tok = peekToken(state);
    if (tok === null || tok.type !== "op" || (tok.text !== "*" && tok.text !== "/")) break;
    state.pos += 1;
    const rhs = parseUnary(state);
    if (rhs.error) return rhs;
    node = { kind: "bin", op: tok.text, left: node, right: rhs.ast };
  }
  return { ast: node };
}

function parseUnary(state) {
  const tok = peekToken(state);
  if (tok === null) return { error: syntaxError(state, "Unexpected end of expression.", null) };
  if (tok.type === "op" && (tok.text === "+" || tok.text === "-")) {
    state.pos += 1;
    const operand = parseUnary(state);
    if (operand.error) return operand;
    return { ast: { kind: "un", op: tok.text, operand: operand.ast } };
  }
  return parsePrimary(state);
}

function parsePrimary(state) {
  const tok = peekToken(state);
  if (tok === null) return { error: syntaxError(state, "Unexpected end of expression.", null) };
  if (tok.type === "num") {
    state.pos += 1;
    return { ast: { kind: "num", text: tok.text } };
  }
  if (tok.type === "ref") {
    state.pos += 1;
    const index = state.headers.indexOf(tok.name);
    if (index === -1) {
      return {
        error: { ok: false, code: "#NAME?", message: 'Unknown column "' + tok.name + '".', offset: tok.offset },
      };
    }
    return { ast: { kind: "ref", name: tok.name, index } };
  }
  if (tok.type === "name") {
    state.pos += 1;
    const next = peekToken(state);
    if (next === null || next.type !== "op" || next.text !== "(") {
      return { error: syntaxError(state, 'Unexpected name "' + tok.text + '".', tok) };
    }
    return parseCall(state, tok);
  }
  if (tok.type === "op" && tok.text === "(") {
    state.pos += 1;
    const inner = parseExpr(state);
    if (inner.error) return inner;
    const failure = expectOp(state, ")");
    if (failure) return { error: failure };
    return { ast: inner.ast };
  }
  return { error: syntaxError(state, 'Unexpected "' + tok.text + '".', tok) };
}

function parseCall(state, nameToken) {
  const failure = expectOp(state, "(");
  if (failure) return { error: failure };
  const fn = nameToken.text;
  if (fn === "abs") {
    const arg = parseExpr(state);
    if (arg.error) return arg;
    const close = expectOp(state, ")");
    if (close) return { error: close };
    return { ast: { kind: "call", fn, args: [arg.ast] } };
  }
  if (fn === "round") {
    const first = parseExpr(state);
    if (first.error) return first;
    const comma = expectOp(state, ",");
    if (comma) return { error: comma };
    const second = parseExpr(state);
    if (second.error) return second;
    const close = expectOp(state, ")");
    if (close) return { error: close };
    return { ast: { kind: "call", fn, args: [first.ast, second.ast] } };
  }
  if (fn === "min" || fn === "max") {
    const args = [];
    const first = parseExpr(state);
    if (first.error) return first;
    args.push(first.ast);
    for (;;) {
      const tok = peekToken(state);
      if (tok !== null && tok.type === "op" && tok.text === ",") {
        state.pos += 1;
        const arg = parseExpr(state);
        if (arg.error) return arg;
        args.push(arg.ast);
        continue;
      }
      break;
    }
    if (args.length < 2) {
      return { error: syntaxError(state, '"' + fn + '" requires at least two arguments.', peekToken(state)) };
    }
    const close = expectOp(state, ")");
    if (close) return { error: close };
    return { ast: { kind: "call", fn, args } };
  }
  if (fn === "if") {
    const left = parseExpr(state);
    if (left.error) return left;
    const cmpTok = peekToken(state);
    if (cmpTok === null || cmpTok.type !== "op" || COMPARATOR_TEXTS.indexOf(cmpTok.text) === -1) {
      return { error: syntaxError(state, "Expected a comparator (<, <=, >, >=, =, <>).", cmpTok) };
    }
    state.pos += 1;
    const right = parseExpr(state);
    if (right.error) return right;
    const comma1 = expectOp(state, ",");
    if (comma1) return { error: comma1 };
    const thenExpr = parseExpr(state);
    if (thenExpr.error) return thenExpr;
    const comma2 = expectOp(state, ",");
    if (comma2) return { error: comma2 };
    const elseExpr = parseExpr(state);
    if (elseExpr.error) return elseExpr;
    const close = expectOp(state, ")");
    if (close) return { error: close };
    return {
      ast: {
        kind: "if",
        op: cmpTok.text,
        left: left.ast,
        right: right.ast,
        thenExpr: thenExpr.ast,
        elseExpr: elseExpr.ast,
      },
    };
  }
  return {
    error: { ok: false, code: "#NAME?", message: 'Unknown function "' + fn + '".', offset: nameToken.offset },
  };
}

/**
 * Parse a calculated-column expression against display headers (as produced by
 * csv-core.js displayHeaders, so duplicate headers are addressable as
 * "[Name]", "[Name (2)]", ...).
 *
 * @param {string} source
 * @param {string[]} headers
 * @returns {{ ok: true, ast: object } |
 *   { ok: false, code: "#SYNTAX!" | "#NAME?", message: string, offset?: number }}
 */
export function parseExpression(source, headers) {
  if (typeof source !== "string") {
    return { ok: false, code: "#SYNTAX!", message: "Expression must be a string." };
  }
  if (source.length > MAX_EXPRESSION_LENGTH) {
    return {
      ok: false,
      code: "#SYNTAX!",
      message: "Expression is longer than 500 characters (" + source.length + ").",
    };
  }
  const scanned = tokenizeExpression(source);
  if (!scanned.ok) {
    return { ok: false, code: scanned.code, message: scanned.message, offset: scanned.offset };
  }
  const state = makeParserState(scanned.tokens, source, Array.isArray(headers) ? headers : []);
  const parsed = parseExpr(state);
  if (parsed.error) return parsed.error;
  const trailing = peekToken(state);
  if (trailing !== null) {
    return { ok: false, code: "#SYNTAX!", message: "Unexpected input after the expression.", offset: trailing.offset };
  }
  return { ok: true, ast: parsed.ast };
}

// ---------------------------------------------------------------------------
// Expression evaluation.
// ---------------------------------------------------------------------------

function evalNode(node, table, rowIndex) {
  if (node.kind === "num") {
    const rep = parseDecimalValue(node.text);
    if (rep.invalid || rep.range) {
      const literal = node.text.length > MAX_SIGNIFICANT_DIGITS ? node.text.slice(0, MAX_SIGNIFICANT_DIGITS) : node.text;
      return {
        ok: false,
        code: "#RANGE!",
        message: 'Numeric literal "' + literal + '" is outside the accepted decimal range.',
      };
    }
    return { ok: true, value: canonicalFromRep(rep) };
  }
  if (node.kind === "ref") {
    const rows = table && Array.isArray(table.rows) ? table.rows : [];
    const row = rows[rowIndex];
    const raw = row && row[node.index] != null ? String(row[node.index]) : "";
    if (isBlankText(raw)) {
      return { ok: false, code: "#MISSING!", message: "Referenced cell is blank or missing." };
    }
    if (!isNumericText(raw)) {
      return { ok: false, code: "#VALUE!", message: 'Referenced cell "' + raw + '" is not numeric.' };
    }
    const canonical = formatDec(raw);
    if (canonical === null) {
      return { ok: false, code: "#RANGE!", message: 'Referenced cell "' + raw + '" is outside the accepted decimal range.' };
    }
    return { ok: true, value: canonical };
  }
  if (node.kind === "un") {
    const operand = evalNode(node.operand, table, rowIndex);
    if (!operand.ok) return operand;
    return { ok: true, value: node.op === "-" ? negateDec(operand.value) : operand.value };
  }
  if (node.kind === "bin") {
    const left = evalNode(node.left, table, rowIndex);
    if (!left.ok) return left;
    const right = evalNode(node.right, table, rowIndex);
    if (!right.ok) return right;
    if (node.op === "+") return addDec(left.value, right.value);
    if (node.op === "-") return subDec(left.value, right.value);
    if (node.op === "*") return mulDec(left.value, right.value);
    return divDec(left.value, right.value);
  }
  if (node.kind === "call") {
    return evalCall(node, table, rowIndex);
  }
  if (node.kind === "if") {
    const left = evalNode(node.left, table, rowIndex);
    if (!left.ok) return left;
    const right = evalNode(node.right, table, rowIndex);
    if (!right.ok) return right;
    const cmp = compareDec(left.value, right.value);
    if (cmp === null) {
      return { ok: false, code: "#VALUE!", message: "Comparison operands are not numeric." };
    }
    let taken;
    if (node.op === "<") taken = cmp < 0;
    else if (node.op === "<=") taken = cmp <= 0;
    else if (node.op === ">") taken = cmp > 0;
    else if (node.op === ">=") taken = cmp >= 0;
    else if (node.op === "=") taken = cmp === 0;
    else taken = cmp !== 0;
    return evalNode(taken ? node.thenExpr : node.elseExpr, table, rowIndex);
  }
  return { ok: false, code: "#VALUE!", message: "Unknown expression node." };
}

function evalCall(node, table, rowIndex) {
  if (node.fn === "abs") {
    const arg = evalNode(node.args[0], table, rowIndex);
    if (!arg.ok) return arg;
    return { ok: true, value: absDec(arg.value) };
  }
  if (node.fn === "round") {
    const x = evalNode(node.args[0], table, rowIndex);
    if (!x.ok) return x;
    const digits = evalNode(node.args[1], table, rowIndex);
    if (!digits.ok) return digits;
    return roundDec(x.value, Number(digits.value));
  }
  if (node.fn === "min" || node.fn === "max") {
    let acc = null;
    for (const arg of node.args) {
      const r = evalNode(arg, table, rowIndex);
      if (!r.ok) return r;
      if (acc === null) {
        acc = r.value;
        continue;
      }
      const cmp = compareDec(r.value, acc);
      if (node.fn === "min" ? cmp < 0 : cmp > 0) acc = r.value;
    }
    return { ok: true, value: acc };
  }
  return { ok: false, code: "#VALUE!", message: 'Unknown function "' + node.fn + '".' };
}

function negateDec(text) {
  const p = parseDecimalValue(text);
  if (p.invalid || p.range) return text;
  return canonicalFromRep(negateRep(p));
}

function absDec(text) {
  const p = parseDecimalValue(text);
  if (p.invalid || p.range) return text;
  return canonicalFromRep({ neg: false, d: p.d, scale: p.scale });
}

/**
 * Evaluate a parsed expression against one data row. Children are evaluated
 * before the parent and a failing child's result is propagated unchanged;
 * `if` evaluates only the taken branch.
 *
 * @param {object} ast Parsed AST from parseExpression.
 * @param {{ header: string[] | null, rows: string[][] }} table
 * @param {number} rowIndex 0-based data-row index.
 * @returns {{ ok: true, value: string } | { ok: false, code: string, message: string }}
 */
export function evaluateExpression(ast, table, rowIndex) {
  return evalNode(ast, table, rowIndex);
}

/**
 * Evaluate a calculated-column definition over every data row. A definition
 * error (#SYNTAX! / #NAME?) returns ok:false with no values. Otherwise values
 * has one entry per data row: the canonical decimal string, or the verbatim
 * marker of the row failure; errors lists { row, code } in ascending row order.
 *
 * @param {string} source
 * @param {{ header: string[] | null, rows: string[][] }} table
 * @returns {{ ok: true, values: string[], errorCount: number, errors: { row: number, code: string }[] } |
 *   { ok: false, code: "#SYNTAX!" | "#NAME?", message: string, offset?: number }}
 */
export function evaluateColumnDefinition(source, table) {
  const safeTable = table || { header: null, rows: [] };
  const rows = Array.isArray(safeTable.rows) ? safeTable.rows : [];
  const parsed = parseExpression(source, displayHeaders(safeTable));
  if (!parsed.ok) return parsed;
  const values = [];
  const errors = [];
  for (let row = 0; row < rows.length; row += 1) {
    const result = evalNode(parsed.ast, safeTable, row);
    if (result.ok) {
      values.push(result.value);
      continue;
    }
    values.push(result.code);
    errors.push({ row, code: result.code });
  }
  return { ok: true, values, errorCount: errors.length, errors };
}

// ---------------------------------------------------------------------------
// Calculated-column assembly.
// ---------------------------------------------------------------------------

/**
 * Build a new table with calculated columns appended. Every row is padded with
 * "" up to the display width (max of header length, widest row, 0) before the
 * appended block, so all returned rows have the same length. With
 * table.header null the returned header is null and rows still get the values.
 * Never mutates the input table or the column values; markers are copied
 * verbatim.
 *
 * @param {{ header: string[] | null, rows: string[][] }} table
 * @param {{ name: string, values: string[] }[]} columns
 * @returns {{ header: string[] | null, rows: string[][] }}
 */
export function appendCalculatedColumns(table, columns) {
  const sourceRows = table && Array.isArray(table.rows) ? table.rows : [];
  const cols = Array.isArray(columns) ? columns : [];
  const names = cols.map((column) => String(column && column.name != null ? column.name : ""));
  let widest = 0;
  for (const r of sourceRows) {
    if (r.length > widest) widest = r.length;
  }
  const headerLength = table && table.header ? table.header.length : 0;
  const width = Math.max(headerLength, widest, 0);
  const header = table && table.header != null ? table.header.slice().concat(names) : null;
  const rows = sourceRows.map((r, rowIndex) => {
    const row = Array.isArray(r) ? r.slice() : [];
    while (row.length < width) row.push("");
    for (let c = 0; c < cols.length; c += 1) {
      const values = cols[c] && Array.isArray(cols[c].values) ? cols[c].values : [];
      const value = values[rowIndex];
      row.push(value == null ? "" : String(value));
    }
    return row;
  });
  return { header, rows };
}

/**
 * First free variant of a base name: the base itself when free, else
 * "base (2)", "base (3)", ... `taken` may hold display headers and other
 * calculated names.
 *
 * @param {string} base
 * @param {string[]} taken
 * @returns {string}
 */
export function makeUniqueName(base, taken) {
  const name = String(base);
  const takenNames = Array.isArray(taken) ? taken : [];
  if (takenNames.indexOf(name) === -1) return name;
  for (let n = 2; ; n += 1) {
    const candidate = name + " (" + n + ")";
    if (takenNames.indexOf(candidate) === -1) return candidate;
  }
}

// ---------------------------------------------------------------------------
// Chart preparation. `Number` is used only here, for pixel geometry and tick
// scaling; plotted values stay decimal strings.
// ---------------------------------------------------------------------------

function makeStepRep(multiplier, exponent) {
  const fractionDigits = multiplier === 2.5 ? 1 : 0;
  const scaled = Math.round(multiplier * Math.pow(10, fractionDigits));
  let digits = BigInt(scaled);
  let scale = fractionDigits - exponent;
  if (scale < 0) {
    digits *= 10n ** BigInt(-scale);
    scale = 0;
  }
  return { neg: false, d: digits, scale };
}

function formatTick(i, step) {
  const magnitude = i < 0 ? -i : i;
  const digits = (BigInt(magnitude) * step.d).toString();
  const neg = i < 0 && BigInt(magnitude) * step.d !== 0n;
  return canonicalFromRep(makeRep(neg, digits, step.scale));
}

// Deterministic nice ticks covering [minStr, maxStr]: 2 to 6 ascending decimal
// strings from steps 1, 2, 2.5, 5 times a power of ten, no locale formatting.
function niceTicks(minN, maxN, minStr, maxStr) {
  const range = maxN - minN;
  if (!(range > 0) || !Number.isFinite(range)) {
    return minStr === maxStr ? ["0", "1"] : [minStr, maxStr];
  }
  const target = range / 5;
  const baseExponent = Math.floor(Math.log10(target));
  const candidates = [];
  for (let exponent = baseExponent - 1; exponent <= baseExponent + 6; exponent += 1) {
    if (!Number.isFinite(exponent)) break;
    for (const multiplier of [1, 2, 2.5, 5, 10]) {
      const stepN = multiplier * Math.pow(10, exponent);
      if (!(stepN > 0) || !Number.isFinite(stepN)) continue;
      const start = Math.floor(minN / stepN);
      const end = Math.ceil(maxN / stepN);
      if (!Number.isInteger(start) || !Number.isInteger(end)) continue;
      const count = end - start + 1;
      if (count < 2 || count > 6) continue;
      candidates.push({ stepN, step: makeStepRep(multiplier, exponent), start, end });
    }
  }
  candidates.sort((a, b) => a.stepN - b.stepN);
  const seen = new Set();
  for (const candidate of candidates) {
    const key = canonicalFromRep(candidate.step);
    if (seen.has(key)) continue;
    seen.add(key);
    const ticks = [];
    for (let i = candidate.start; i <= candidate.end; i += 1) {
      ticks.push(formatTick(i, candidate.step));
    }
    return ticks;
  }
  return minStr === maxStr ? ["0", "1"] : [minStr, maxStr];
}

function normalizeColumnIndex(value) {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return null;
}

/**
 * Resolve chart data and deterministic geometry for a bar or line chart.
 *
 * Scope "all" is every data row in order; scope "visible" uses
 * visibleRowIndexes in the given order. A y cell that is blank, non-numeric,
 * or an out-of-bounds exponent form is skipped (counted in `skipped`);
 * everything else is plotted. Caps apply to the plotted count: 200 bars,
 * 2000 line points; over the cap the chart is refused, never truncated. The
 * label is the label cell text when labelColumn is a number and the cell is
 * non-blank, otherwise the 1-based position among plotted points. Bars grow
 * from the zero baseline (downward for negative values); line points have
 * strictly ascending x. Axis min/max span every plotted value and include 0
 * when any plotted value is 0 or negative (zeroBaseline); ticks are 2 to 6
 * ascending decimal strings with no locale formatting.
 *
 * @param {{ header: string[] | null, rows: string[][] }} table
 * @param {{ type: "bar" | "line", yColumn: number, labelColumn: number | null,
 *   scope?: "all" | "visible", visibleRowIndexes?: number[],
 *   width?: number, height?: number }} options
 * @returns {{ ok: true, type: "bar" | "line", points: { label: string, value: string }[],
 *   skipped: number, total: number, empty: boolean,
 *   geometry: { width: number, height: number, bars: { x: number, y: number, w: number, h: number }[],
 *   line: { x: number, y: number }[], axis: { min: string, max: string, ticks: string[] },
 *   zeroBaseline: boolean } } |
 *   { ok: false, code: "#LIMIT!", limit: number, message: string } |
 *   { ok: false, code: "#VALUE!", message: string }}
 */
export function prepareChart(table, options = {}) {
  const opts = options || {};
  const type = opts.type;
  if (type !== "bar" && type !== "line") {
    return { ok: false, code: "#VALUE!", message: 'Chart type must be "bar" or "line".' };
  }
  const limit = type === "bar" ? BAR_POINT_LIMIT : LINE_POINT_LIMIT;
  const safeTable = table || { header: null, rows: [] };
  const rows = Array.isArray(safeTable.rows) ? safeTable.rows : [];
  const indexes = resolveScope(opts, rows.length);
  const yColumn = normalizeColumnIndex(opts.yColumn);
  const labelColumn = opts.labelColumn == null ? null : normalizeColumnIndex(opts.labelColumn);

  const points = [];
  let skipped = 0;
  for (const rowIndex of indexes) {
    const row = rows[rowIndex];
    const raw = row && row[yColumn] != null ? String(row[yColumn]) : "";
    if (isBlankText(raw) || !isNumericText(raw)) {
      skipped += 1;
      continue;
    }
    const value = formatDec(raw);
    if (value === null) {
      skipped += 1;
      continue;
    }
    const labelCell =
      typeof labelColumn === "number" && row && row[labelColumn] != null ? String(row[labelColumn]) : "";
    const label = !isBlankText(labelCell) ? labelCell : String(points.length + 1);
    points.push({ label, value });
  }
  const total = indexes.length;
  if (points.length > limit) {
    return {
      ok: false,
      code: "#LIMIT!",
      limit,
      message:
        type === "bar"
          ? "Bar charts are limited to 200 plotted bars; " + points.length + " plotted."
          : "Line charts are limited to 2000 plotted points; " + points.length + " plotted.",
    };
  }

  const width = typeof opts.width === "number" && Number.isFinite(opts.width) ? opts.width : 600;
  const height = typeof opts.height === "number" && Number.isFinite(opts.height) ? opts.height : 300;

  if (points.length === 0) {
    return {
      ok: true,
      type,
      points,
      skipped,
      total,
      empty: true,
      geometry: {
        width,
        height,
        bars: [],
        line: [],
        axis: { min: "0", max: "0", ticks: ["0"] },
        zeroBaseline: false,
      },
    };
  }

  const zeroRepValue = makeRep(false, "0", 0);
  let minRep = null;
  let maxRep = null;
  let zeroBaseline = false;
  for (const point of points) {
    const rep = parseDecimalValue(point.value);
    if (rep.invalid || rep.range) continue;
    if (minRep === null || compareReps(rep, minRep) < 0) minRep = rep;
    if (maxRep === null || compareReps(rep, maxRep) > 0) maxRep = rep;
    if (compareReps(rep, zeroRepValue) <= 0) zeroBaseline = true;
  }

  let axisMin = minRep;
  let axisMax = maxRep;
  if (zeroBaseline && compareReps(minRep, zeroRepValue) > 0) axisMin = zeroRepValue;
  if (zeroBaseline && compareReps(maxRep, zeroRepValue) < 0) axisMax = zeroRepValue;
  if (compareReps(axisMin, axisMax) === 0) {
    const single = axisMin;
    const doubled = mulReps(single, makeRep(false, "2", 0));
    if (compareReps(single, zeroRepValue) === 0) {
      axisMin = makeRep(false, "-1", 0);
      axisMax = makeRep(false, "1", 0);
    } else if (compareReps(single, zeroRepValue) > 0) {
      axisMin = zeroRepValue;
      axisMax = doubled;
    } else {
      axisMax = zeroRepValue;
      axisMin = doubled;
    }
  }

  const axisMinText = canonicalFromRep(axisMin);
  const axisMaxText = canonicalFromRep(axisMax);
  const ticks = niceTicks(Number(axisMinText), Number(axisMaxText), axisMinText, axisMaxText);

  const plotX = MARGIN_LEFT;
  const plotY = MARGIN_TOP;
  const plotW = width - MARGIN_LEFT - MARGIN_RIGHT;
  const plotH = height - MARGIN_TOP - MARGIN_BOTTOM;
  const axisMinN = Number(axisMinText);
  const axisMaxN = Number(axisMaxText);
  const span = axisMaxN - axisMinN > 0 ? axisMaxN - axisMinN : 1;
  function yFor(v) {
    return plotY + (plotH * (axisMaxN - v)) / span;
  }

  const bars = [];
  const line = [];
  const n = points.length;
  const baselineY = zeroBaseline ? yFor(0) : plotY + plotH;
  for (let k = 0; k < n; k += 1) {
    const x = plotX + (plotW * (k + 0.5)) / n;
    const valueY = yFor(Number(points[k].value));
    if (type === "line") {
      line.push({ x, y: valueY });
      continue;
    }
    const slot = plotW / n;
    let barW = slot * 0.6;
    if (!(barW > 0)) barW = 1;
    let barX = x - barW / 2;
    if (barX < 0) barX = 0;
    if (barX + barW > width) barX = width - barW;
    let y = Math.min(valueY, baselineY);
    let h = Math.abs(baselineY - valueY);
    if (h < 1) h = 1;
    if (y + h > height) y = height - h;
    if (y < 0) y = 0;
    bars.push({ x: barX, y, w: barW, h });
  }

  return {
    ok: true,
    type,
    points,
    skipped,
    total,
    empty: false,
    geometry: {
      width,
      height,
      bars,
      line,
      axis: { min: axisMinText, max: axisMaxText, ticks },
      zeroBaseline,
    },
  };
}
