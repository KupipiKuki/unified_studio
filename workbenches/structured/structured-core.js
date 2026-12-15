// structured-core.js — pure JSON inspection core: strict parse, paths,
// flatten, find, numbers, positions, UTF-8 decode.
//
// Contract:
//   - ES module, zero dependencies, no DOM, no module-level mutable state.
//   - Lossless source model: every node records `start`/`end` as 0-based
//     UTF-16 code-unit offsets into the exact source string, start inclusive
//     and end exclusive, covering the value token only; `raw` is
//     `text.slice(start, end)`; `line`/`column` are 1-based at `start`.
//     Line breaks are "\r\n", "\n" or a lone "\r", each one break.
//   - Strict RFC 8259 grammar: whitespace is space, tab, LF and CR only;
//     numbers match -?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?
//     exactly; escapes are \" \\ \/ \b \f \n \r \t and \uXXXX; unescaped
//     code units U+0000..U+001F are errors. Duplicate object keys are kept
//     as separate member nodes, never merged.
//   - Fail closed: parseJson returns either a full tree or an error with
//     the offending code unit's offset (end of input where applicable) and
//     its line/column; never a partial tree. The parser is iterative (an
//     explicit stack), so deeply nested documents parse without overflow.
//   - Paths are unambiguous: root "$", dot identifiers for simple keys,
//     quoted escapes otherwise, and a "#K" occurrence suffix on every
//     member whose key is duplicated among its siblings.
//   - Numbers never become JavaScript numbers in any value or path field.

const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_SAFE_INTEGER_VALUE = 9007199254740991n;

/**
 * Compute the 1-based line and column of a 0-based code-unit offset.
 * Line breaks are "\r\n", "\n" or a lone "\r", each counting once; column
 * counts code units from the start of the line.
 *
 * @param {string} text Full input text.
 * @param {number} offset Code-unit offset (clamped to the text bounds).
 * @returns {{ line: number, column: number }}
 */
export function lineColumn(text, offset) {
  if (typeof text !== "string") return { line: 1, column: 1 };
  const at = Math.max(0, Math.min(offset, text.length));
  let line = 1;
  let column = 1;
  let i = 0;
  while (i < at) {
    const c = text.charCodeAt(i);
    if (c === 0x0d) {
      i += i + 1 < text.length && text.charCodeAt(i + 1) === 0x0a ? 2 : 1;
      line++;
      column = 1;
    } else {
      if (c === 0x0a) {
        line++;
        column = 1;
      } else {
        column++;
      }
      i++;
    }
  }
  return { line, column };
}

/**
 * Metadata for an exact numeric lexeme.
 *
 * `integer` is true when the lexeme has no fraction part and no exponent
 * part. `safeInteger` is true only for an integer lexeme whose exact value
 * lies within +/-9007199254740991; the comparison uses BigInt so the value
 * is never rounded through a JavaScript number.
 *
 * @param {string} lexeme The numeric lexeme as it appeared in the source.
 * @returns {{ lexeme: string, integer: boolean, safeInteger: boolean }}
 */
export function numberInfo(lexeme) {
  const m = /^(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?$/.exec(lexeme);
  if (!m) return { lexeme, integer: false, safeInteger: false };
  const integer = m[3] === undefined && m[4] === undefined;
  let safeInteger = false;
  if (integer) {
    // Compare the magnitude exactly through BigInt; the sign never matters
    // for the +/-9007199254740991 range check.
    const magnitude = BigInt(m[2]);
    safeInteger = magnitude <= MAX_SAFE_INTEGER_VALUE;
  }
  return { lexeme, integer, safeInteger };
}

const HEX_DIGITS = "0123456789abcdef";

function hexValue(code) {
  if (code >= 0x30 && code <= 0x39) return code - 0x30;
  if (code >= 0x61 && code <= 0x66) return code - 0x57;
  if (code >= 0x41 && code <= 0x46) return code - 0x37;
  return -1;
}

// Strict UTF-8 sequence shape: for a lead byte, the number of continuation
// bytes and the bounds of the first continuation (overlong and surrogate
// encodings are rejected by narrowing it).
function utf8Lead(b0) {
  if (b0 < 0x80) return { count: 0, value: b0, min1: 0x80, max1: 0xbf };
  if (b0 >= 0xc2 && b0 <= 0xdf) return { count: 1, value: b0 & 0x1f, min1: 0x80, max1: 0xbf };
  if (b0 === 0xe0) return { count: 2, value: 0, min1: 0xa0, max1: 0xbf };
  if ((b0 >= 0xe1 && b0 <= 0xec) || (b0 >= 0xee && b0 <= 0xef)) {
    return { count: 2, value: b0 & 0x0f, min1: 0x80, max1: 0xbf };
  }
  if (b0 === 0xed) return { count: 2, value: 0x0d, min1: 0x80, max1: 0x9f };
  if (b0 === 0xf0) return { count: 3, value: 0, min1: 0x90, max1: 0xbf };
  if (b0 >= 0xf1 && b0 <= 0xf3) return { count: 3, value: b0 & 0x07, min1: 0x80, max1: 0xbf };
  if (b0 === 0xf4) return { count: 3, value: 4, min1: 0x80, max1: 0x8f };
  return null;
}

/**
 * Decode a Uint8Array as strict UTF-8. A leading EF BB BF is recorded as
 * hadBom and removed from the text; invalid, truncated, overlong or
 * surrogate sequences fail closed with the byte offset of the start of the
 * offending sequence; CRLF and lone CR pass through untouched.
 *
 * @param {Uint8Array} bytes
 * @returns {{ ok: true, text: string, hadBom: boolean } |
 *   { ok: false, error: { message: string, offset: number } }}
 */
export function decodeUtf8(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    return { ok: false, error: { message: "Input must be a Uint8Array.", offset: 0 } };
  }
  const total = bytes.length;
  let hadBom = false;
  let i = 0;
  if (total >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    hadBom = true;
    i = 3;
  }
  const chunks = [];
  let chunk = "";
  while (i < total) {
    const b0 = bytes[i];
    const lead = utf8Lead(b0);
    if (!lead) {
      return { ok: false, error: { message: "Invalid UTF-8 byte sequence.", offset: i } };
    }
    if (i + lead.count >= total) {
      return { ok: false, error: { message: "Truncated UTF-8 byte sequence.", offset: i } };
    }
    let value = lead.value;
    for (let k = 1; k <= lead.count; k++) {
      const b = bytes[i + k];
      const min = k === 1 ? lead.min1 : 0x80;
      const max = k === 1 ? lead.max1 : 0xbf;
      if (b < min || b > max) {
        return { ok: false, error: { message: "Invalid UTF-8 byte sequence.", offset: i } };
      }
      value = value * 64 + (b & 0x3f);
    }
    chunk += String.fromCodePoint(value);
    i += lead.count + 1;
    if (chunk.length >= 4096) {
      chunks.push(chunk);
      chunk = "";
    }
  }
  chunks.push(chunk);
  return { ok: true, text: chunks.join(""), hadBom };
}

// Escape one decoded key for the quoted path form: quote and backslash get
// their two-character escapes, control code units get the short escapes or
// \u with four lowercase hex digits, and every other code unit is literal.
function escapePathKey(key) {
  let out = "";
  for (let i = 0; i < key.length; i++) {
    const c = key[i];
    const code = key.charCodeAt(i);
    if (c === '"') out += '\\"';
    else if (c === "\\") out += "\\\\";
    else if (code === 0x0a) out += "\\n";
    else if (code === 0x0d) out += "\\r";
    else if (code === 0x09) out += "\\t";
    else if (code === 0x08) out += "\\b";
    else if (code === 0x0c) out += "\\f";
    else if (code < 0x20) {
      let hex = code.toString(16);
      while (hex.length < 4) hex = "0" + hex;
      out += "\\u" + hex;
    } else out += c;
  }
  return out;
}

// One member segment of a path, without the occurrence suffix.
function memberSegment(key) {
  if (IDENTIFIER_RE.test(key)) return "." + key;
  return '["' + escapePathKey(key) + '"]';
}

// Assign paths, occurrence counts, duplicate flags and duplicateKeys over
// the finished tree (iterative, preorder; deep documents included).
function assignPaths(root) {
  root.path = "$";
  root.duplicate = false;
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node.kind === "object") {
      const counts = new Map();
      for (const m of node.members) counts.set(m.key, (counts.get(m.key) || 0) + 1);
      const duplicateKeys = [];
      const seen = new Set();
      const nextOccurrence = new Map();
      for (const m of node.members) {
        const total = counts.get(m.key);
        let suffix = "";
        if (total > 1) {
          m.duplicate = true;
          if (!seen.has(m.key)) {
            seen.add(m.key);
            duplicateKeys.push(m.key);
          }
          const occurrence = (nextOccurrence.get(m.key) || 0) + 1;
          nextOccurrence.set(m.key, occurrence);
          suffix = "#" + occurrence;
        } else {
          m.duplicate = false;
        }
        m.path = node.path + memberSegment(m.key) + suffix;
      }
      node.duplicateKeys = duplicateKeys;
      for (let k = node.members.length - 1; k >= 0; k--) stack.push(node.members[k]);
    } else if (node.kind === "array") {
      for (let k = 0; k < node.items.length; k++) {
        node.items[k].path = node.path + "[" + k + "]";
        node.items[k].duplicate = false;
      }
      for (let k = node.items.length - 1; k >= 0; k--) stack.push(node.items[k]);
    }
  }
}

/**
 * Parse JSON text strictly (RFC 8259) with exact source spans.
 *
 * Offsets are 0-based UTF-16 code-unit indices into the exact `text` passed
 * in (a leading U+FEFF is recorded as hadBom and skipped, so offsets remain
 * relative to the passed text). Syntax errors carry the offset of the
 * offending code unit, or the end of input for an unexpected end, and their
 * line/column; a trailing comma, single-quoted string, comment, `+` or
 * leading zero in a number, NaN/Infinity, a bare ".5" or "1.", trailing
 * content, an unterminated string/array/object, or an empty input is an
 * error. No partial tree is ever returned; the parser uses an explicit
 * stack rather than recursion.
 *
 * @param {string} text
 * @returns {{ ok: true, root: object, hadBom: boolean, nodeCount: number } |
 *   { ok: false, error: { message: string, offset: number, line: number, column: number } }}
 */
export function parseJson(text) {
  if (typeof text !== "string") {
    return { ok: false, error: { message: "Input must be a string.", offset: 0, line: 1, column: 1 } };
  }
  const n = text.length;
  let pos = 0;
  let hadBom = false;
  if (text.charCodeAt(0) === 0xfeff) {
    hadBom = true;
    pos = 1;
  }
  let counted = 0;
  let line = 1;
  let column = 1;
  let nodeCount = 0;
  let root = null;
  const stack = [];

  function fail(offset, message) {
    const lc = lineColumn(text, offset);
    return { ok: false, error: { message, offset, line: lc.line, column: lc.column } };
  }

  // Bring the tracked line/column up to `pos`; every code unit is counted
  // exactly once across the whole parse, so this stays linear.
  function syncPosition() {
    while (counted < pos) {
      const c = text.charCodeAt(counted);
      counted++;
      if (c === 0x0d) {
        if (counted < n && text.charCodeAt(counted) === 0x0a) counted++;
        line++;
        column = 1;
      } else if (c === 0x0a) {
        line++;
        column = 1;
      } else {
        column++;
      }
    }
  }

  function skipWs() {
    while (pos < n) {
      const c = text.charCodeAt(pos);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) pos++;
      else break;
    }
  }

  function newNode(kind, start, value, lc) {
    return {
      kind, path: null, name: null, key: null, index: null,
      start, end: start, line: lc.line, column: lc.column, raw: "",
      value, childCount: 0, duplicate: false,
    };
  }

  function deliver(node) {
    nodeCount++;
    const parent = stack.length > 0 ? stack[stack.length - 1] : null;
    if (!parent) {
      node.name = "(root)";
      root = node;
      return;
    }
    if (parent.kind === "object") {
      node.key = parent.key;
      node.name = parent.key;
      node.index = null;
      node.keyStart = parent.keyStart;
      node.keyEnd = parent.keyEnd;
      parent.node.members.push(node);
      parent.expect = "after-member";
    } else {
      node.key = null;
      node.index = parent.node.items.length;
      node.name = "[" + node.index + "]";
      parent.node.items.push(node);
      parent.expect = "after-element";
    }
  }

  // pos sits on the opening quote; returns the decoded value and end, or a
  // failure at the offending code unit (end of input when unterminated).
  function scanString() {
    const start = pos;
    pos++;
    let out = "";
    while (true) {
      if (pos >= n) return fail(n, "Unterminated string.");
      const c = text.charCodeAt(pos);
      if (c === 0x22) {
        pos++;
        return { ok: true, value: out, end: pos };
      }
      if (c === 0x5c) {
        if (pos + 1 >= n) return fail(n, "Unterminated string.");
        const e = text[pos + 1];
        if (e === '"') { out += '"'; pos += 2; }
        else if (e === "\\") { out += "\\"; pos += 2; }
        else if (e === "/") { out += "/"; pos += 2; }
        else if (e === "b") { out += "\b"; pos += 2; }
        else if (e === "f") { out += "\f"; pos += 2; }
        else if (e === "n") { out += "\n"; pos += 2; }
        else if (e === "r") { out += "\r"; pos += 2; }
        else if (e === "t") { out += "\t"; pos += 2; }
        else if (e === "u") {
          let cp = 0;
          for (let k = 0; k < 4; k++) {
            const h = pos + 2 + k;
            if (h >= n) return fail(n, "Invalid escape sequence.");
            const d = hexValue(text.charCodeAt(h));
            if (d < 0) return fail(h, "Invalid escape sequence.");
            cp = cp * 16 + d;
          }
          out += String.fromCharCode(cp);
          pos += 6;
        } else {
          return fail(pos + 1, "Invalid escape sequence.");
        }
        continue;
      }
      if (c < 0x20) return fail(pos, "Unescaped control character in string.");
      out += text[pos];
      pos++;
    }
  }

  // pos sits on "-" or a digit; returns the token end, or a failure. A
  // fraction or exponent part must carry at least one digit.
  function scanNumber() {
    const start = pos;
    if (text[pos] === "-") pos++;
    if (pos >= n) return fail(n, "Unexpected end of input.");
    const first = text[pos];
    if (first === "0") {
      pos++;
      if (pos < n && text[pos] >= "0" && text[pos] <= "9") {
        return fail(pos, "Invalid number: unexpected digit after leading zero.");
      }
    } else if (first >= "0" && first <= "9") {
      while (pos < n && text[pos] >= "0" && text[pos] <= "9") pos++;
    } else {
      return fail(pos, "Invalid number.");
    }
    if (pos < n && text[pos] === ".") {
      if (!(pos + 1 < n && text[pos + 1] >= "0" && text[pos + 1] <= "9")) {
        return fail(start, "Invalid number: missing digits after decimal point.");
      }
      pos += 2;
      while (pos < n && text[pos] >= "0" && text[pos] <= "9") pos++;
    }
    if (pos < n && (text[pos] === "e" || text[pos] === "E")) {
      let p = pos + 1;
      if (p < n && (text[p] === "+" || text[p] === "-")) p++;
      if (!(p < n && text[p] >= "0" && text[p] <= "9")) {
        return fail(pos, "Invalid number: missing exponent digits.");
      }
      pos = p;
      while (pos < n && text[pos] >= "0" && text[pos] <= "9") pos++;
    }
    return { ok: true, end: pos };
  }

  // pos is past whitespace on the first code unit of a value; parses one
  // value, pushing a frame for containers (closed later) and delivering
  // scalars immediately.
  function parseValue() {
    syncPosition();
    const start = pos;
    const lc = { line, column };
    const ch = text[pos];
    if (ch === "{") {
      pos++;
      const node = newNode("object", start, null, lc);
      node.members = [];
      stack.push({ kind: "object", node, expect: "first-key", key: null, keyStart: -1, keyEnd: -1 });
      return { ok: true };
    }
    if (ch === "[") {
      pos++;
      const node = newNode("array", start, null, lc);
      node.items = [];
      stack.push({ kind: "array", node, expect: "first-element" });
      return { ok: true };
    }
    if (ch === '"') {
      const s = scanString();
      if (!s.ok) return s;
      const node = newNode("string", start, s.value, lc);
      node.end = s.end;
      node.raw = text.slice(start, s.end);
      deliver(node);
      return { ok: true };
    }
    if (ch === "-" || (ch >= "0" && ch <= "9")) {
      const num = scanNumber();
      if (!num.ok) return num;
      const raw = text.slice(start, num.end);
      const node = newNode("number", start, raw, lc);
      node.end = num.end;
      node.raw = raw;
      deliver(node);
      return { ok: true };
    }
    if (ch === "t" || ch === "f" || ch === "n") {
      const word = ch === "t" ? "true" : ch === "f" ? "false" : "null";
      if (text.slice(pos, pos + word.length) !== word) {
        return fail(n, "Invalid literal.");
      }
      pos += word.length;
      const node = newNode(ch === "n" ? "null" : "boolean", start, word, lc);
      node.end = pos;
      node.raw = word;
      deliver(node);
      return { ok: true };
    }
    return fail(pos, "Unexpected character.");
  }

  function closeContainer() {
    const frame = stack.pop();
    const node = frame.node;
    node.end = pos;
    node.raw = text.slice(node.start, pos);
    node.childCount = frame.kind === "object" ? node.members.length : node.items.length;
    deliver(node);
  }

  while (true) {
    if (stack.length === 0 && root !== null) {
      skipWs();
      if (pos < n) return fail(pos, "Unexpected content after the root value.");
      break;
    }
    const frame = stack.length > 0 ? stack[stack.length - 1] : null;
    if (!frame) {
      skipWs();
      if (pos >= n) return fail(n, "Unexpected end of input.");
      const r = parseValue();
      if (!r.ok) return r;
      continue;
    }
    if (frame.kind === "object") {
      if (frame.expect === "first-key" || frame.expect === "key") {
        skipWs();
        if (pos >= n) return fail(n, "Unexpected end of input.");
        const ch = text[pos];
        if (ch === "}") {
          if (frame.expect === "key") return fail(pos, "Expected an object key.");
          pos++;
          closeContainer();
          continue;
        }
        if (ch !== '"') return fail(pos, "Expected a quoted object key.");
        frame.keyStart = pos;
        const key = scanString();
        if (!key.ok) return key;
        frame.keyEnd = key.end;
        frame.key = key.value;
        frame.expect = "colon";
        continue;
      }
      if (frame.expect === "colon") {
        skipWs();
        if (pos >= n) return fail(n, "Unexpected end of input.");
        if (text[pos] !== ":") return fail(pos, "Expected ':' after object key.");
        pos++;
        frame.expect = "value";
        continue;
      }
      if (frame.expect === "value") {
        skipWs();
        if (pos >= n) return fail(n, "Unexpected end of input.");
        const r = parseValue();
        if (!r.ok) return r;
        continue;
      }
      // after-member
      skipWs();
      if (pos >= n) return fail(n, "Unexpected end of input.");
      const ch = text[pos];
      if (ch === ",") {
        pos++;
        frame.expect = "key";
        continue;
      }
      if (ch === "}") {
        pos++;
        closeContainer();
        continue;
      }
      return fail(pos, "Expected ',' or '}' in object.");
    }
    // array frame
    if (frame.expect === "first-element" || frame.expect === "element") {
      skipWs();
      if (pos >= n) return fail(n, "Unexpected end of input.");
      if (text[pos] === "]") {
        if (frame.expect === "element") return fail(pos, "Expected an array element.");
        pos++;
        closeContainer();
        continue;
      }
      const r = parseValue();
      if (!r.ok) return r;
      continue;
    }
    // after-element
    skipWs();
    if (pos >= n) return fail(n, "Unexpected end of input.");
    const ch = text[pos];
    if (ch === ",") {
      pos++;
      frame.expect = "element";
      continue;
    }
    if (ch === "]") {
      pos++;
      closeContainer();
      continue;
    }
    return fail(pos, "Expected ',' or ']' in array.");
  }

  assignPaths(root);
  return { ok: true, root, hadBom, nodeCount };
}

// Parse a path (as built by assignPaths) into segments: { key, occurrence }
// for member segments or { index } for array segments, or null when
// malformed. Iterative, so very deep paths resolve without overflow.
function parsePath(path) {
  if (typeof path !== "string" || path === "" || path[0] !== "$") return null;
  const segments = [];
  let i = 1;
  const n = path.length;
  while (i < n) {
    const ch = path[i];
    if (ch === ".") {
      i++;
      const start = i;
      if (i < n && (path[i] === "_" || (path[i] >= "a" && path[i] <= "z") || (path[i] >= "A" && path[i] <= "Z"))) {
        i++;
        while (i < n && (path[i] === "_" || (path[i] >= "a" && path[i] <= "z") ||
            (path[i] >= "A" && path[i] <= "Z") || (path[i] >= "0" && path[i] <= "9"))) i++;
      }
      if (i === start) return null;
      const keyEnd = i;
      let occurrence = null;
      if (i < n && path[i] === "#") {
        i++;
        const digitsStart = i;
        while (i < n && path[i] >= "0" && path[i] <= "9") i++;
        if (i === digitsStart) return null;
        occurrence = Number(path.slice(digitsStart, i));
      }
      segments.push({ key: path.slice(start, keyEnd), occurrence });
      continue;
    }
    if (ch === "[") {
      i++;
      if (i < n && path[i] === '"') {
        i++;
        let key = "";
        let closed = false;
        while (i < n) {
          const c = path[i];
          if (c === "\\") {
            if (i + 1 >= n) return null;
            const e = path[i + 1];
            if (e === '"') { key += '"'; i += 2; }
            else if (e === "\\") { key += "\\"; i += 2; }
            else if (e === "n") { key += "\n"; i += 2; }
            else if (e === "r") { key += "\r"; i += 2; }
            else if (e === "t") { key += "\t"; i += 2; }
            else if (e === "b") { key += "\b"; i += 2; }
            else if (e === "f") { key += "\f"; i += 2; }
            else if (e === "u") {
              if (i + 5 >= n) return null;
              let cp = 0;
              for (let k = 0; k < 4; k++) {
                const d = hexValue(path.charCodeAt(i + 2 + k));
                if (d < 0) return null;
                cp = cp * 16 + d;
              }
              key += String.fromCharCode(cp);
              i += 6;
            } else return null;
            continue;
          }
          if (c === '"') { closed = true; i++; break; }
          key += c;
          i++;
        }
        if (!closed) return null;
        if (i >= n || path[i] !== "]") return null;
        i++;
        let occurrence = null;
        if (i < n && path[i] === "#") {
          i++;
          const digitsStart = i;
          while (i < n && path[i] >= "0" && path[i] <= "9") i++;
          if (i === digitsStart) return null;
          occurrence = Number(path.slice(digitsStart, i));
        }
        segments.push({ key, occurrence });
        continue;
      }
      const digitsStart = i;
      while (i < n && path[i] >= "0" && path[i] <= "9") i++;
      if (i === digitsStart) return null;
      const digitsEnd = i;
      if (i >= n || path[i] !== "]") return null;
      i++;
      segments.push({ index: Number(path.slice(digitsStart, digitsEnd)) });
      continue;
    }
    return null;
  }
  return segments;
}

/**
 * Resolve an exact path (see contract item 6) against a parsed tree.
 * A bare duplicated key (no occurrence suffix) resolves only when the key
 * is unique among its siblings; otherwise null. Returns null for unknown,
 * malformed or out-of-range paths.
 *
 * @param {object} root Parsed root node.
 * @param {string} path
 * @returns {object | null}
 */
export function getNode(root, path) {
  if (!root || typeof root.kind !== "string") return null;
  if (path === "$") return root;
  const segments = parsePath(path);
  if (segments === null) return null;
  let node = root;
  for (let s = 0; s < segments.length; s++) {
    const segment = segments[s];
    if (segment.key !== undefined) {
      if (node.kind !== "object") return null;
      const hits = [];
      for (const m of node.members) {
        if (m.key === segment.key) hits.push(m);
      }
      if (segment.occurrence === null) {
        if (hits.length !== 1) return null;
        node = hits[0];
      } else {
        if (segment.occurrence < 1 || segment.occurrence > hits.length) return null;
        node = hits[segment.occurrence - 1];
      }
    } else {
      if (node.kind !== "array") return null;
      if (segment.index >= node.items.length) return null;
      node = node.items[segment.index];
    }
  }
  return node;
}

/**
 * Flatten the tree into one row per node in preorder.
 *
 * @param {object} root Parsed root node.
 * @returns {Array<{ path: string, name: string, type: string, value: string,
 *   depth: number, childCount: number, start: number, end: number,
 *   line: number, column: number, duplicate: boolean }>}
 *   `type` is the node kind, `value` the scalar value or "" for containers,
 *   `depth` 0 at the root.
 */
export function flattenNodes(root) {
  if (!root || typeof root.kind !== "string") return [];
  const rows = [];
  const stack = [{ node: root, depth: 0 }];
  while (stack.length > 0) {
    const entry = stack.pop();
    const node = entry.node;
    const isObject = node.kind === "object";
    const isArray = node.kind === "array";
    rows.push({
      path: node.path,
      name: node.name,
      type: node.kind,
      value: isObject || isArray ? "" : node.value,
      depth: entry.depth,
      childCount: node.childCount,
      start: node.start,
      end: node.end,
      line: node.line,
      column: node.column,
      duplicate: node.duplicate,
    });
    const kids = isObject ? node.members : isArray ? node.items : null;
    if (kids) {
      for (let k = kids.length - 1; k >= 0; k--) stack.push({ node: kids[k], depth: entry.depth + 1 });
    }
  }
  return rows;
}

/**
 * Find node paths matching a query over keys and/or values, in preorder.
 * preorder. Target "key" matches the decoded key of object members only,
 * "value" the scalar value of non-container nodes only, "any" either;
 * containers match through their key only. Matching is a case-insensitive
 * substring unless caseSensitive is true; an empty query matches nothing.
 *
 * @param {object} root Parsed root node.
 * @param {string} query
 * @param {{ target?: "key" | "value" | "any", caseSensitive?: boolean }} [options]
 * @returns {{ ok: true, matches: string[] }}
 */
export function findMatches(root, query, options) {
  const opts = options || {};
  const target = opts.target === "key" || opts.target === "value" ? opts.target : "any";
  const caseSensitive = opts.caseSensitive === true;
  const q = typeof query === "string" ? query : String(query == null ? "" : query);
  if (q === "") return { ok: true, matches: [] };
  const needle = caseSensitive ? q : q.toLowerCase();
  const wantKey = target === "key" || target === "any";
  const wantValue = target === "value" || target === "any";
  if (!root || typeof root.kind !== "string") return { ok: true, matches: [] };
  const matches = [];
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    let hit = false;
    if (wantKey && node.key !== null) {
      const key = caseSensitive ? node.key : node.key.toLowerCase();
      if (key.indexOf(needle) !== -1) hit = true;
    }
    if (!hit && wantValue && node.kind !== "object" && node.kind !== "array") {
      const value = caseSensitive ? node.value : node.value.toLowerCase();
      if (value.indexOf(needle) !== -1) hit = true;
    }
    if (hit) matches.push(node.path);
    const kids = node.kind === "object" ? node.members : node.kind === "array" ? node.items : null;
    if (kids) {
      for (let k = kids.length - 1; k >= 0; k--) stack.push(kids[k]);
    }
  }
  return { ok: true, matches };
}
