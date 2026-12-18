// structured-core.js — pure inspection core for JSON, XML and HTML: strict
// parse, format detection, paths, flatten, find, numbers, positions, UTF-8
// decode and encode.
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
//   - XML adds the same source model over a strict, well-formed,
//     namespace-aware subset: one root element, an optional leading
//     declaration, at most one DOCTYPE without an internal subset,
//     comments, processing instructions, CDATA sections, mixed content,
//     the five predefined entities and numeric character references. The
//     parser is iterative; paths use /name, [k] for repeated siblings,
//     /@attr and /text()-style kind segments.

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

/**
 * Encode a string as strict UTF-8, the exact inverse of decodeUtf8 for any
 * text that decoder produced. Every code point is encoded in 1-4 bytes; a
 * leading EF BB BF is prepended when hadBom is true; CR, LF and CRLF pass
 * through byte-for-byte with no normalization. An unpaired surrogate fails
 * closed with the offending UTF-16 code-unit offset instead of being
 * silently replaced.
 *
 * @param {string} text
 * @param {boolean} [hadBom] Prepend the UTF-8 BOM bytes when truthy.
 * @returns {{ ok: true, bytes: Uint8Array, byteLength: number } |
 *   { ok: false, error: { message: string, offset: number } }}
 */
export function encodeUtf8(text, hadBom = false) {
  if (typeof text !== "string") {
    return { ok: false, error: { message: "Input must be a string.", offset: 0 } };
  }
  const n = text.length;
  // Worst case: three bytes per UTF-16 code unit (BMP non-ASCII), plus the
  // three BOM bytes; surrogate pairs use two units for four bytes.
  const buffer = new Uint8Array(n * 3 + (hadBom ? 3 : 0));
  let out = 0;
  if (hadBom) {
    buffer[out++] = 0xef;
    buffer[out++] = 0xbb;
    buffer[out++] = 0xbf;
  }
  let i = 0;
  while (i < n) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < n ? text.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) {
        return { ok: false, error: { message: "Text contains an unpaired surrogate.", offset: i } };
      }
      const value = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
      buffer[out++] = 0xf0 | (value >> 18);
      buffer[out++] = 0x80 | ((value >> 12) & 0x3f);
      buffer[out++] = 0x80 | ((value >> 6) & 0x3f);
      buffer[out++] = 0x80 | (value & 0x3f);
      i += 2;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      return { ok: false, error: { message: "Text contains an unpaired surrogate.", offset: i } };
    }
    if (code < 0x80) {
      buffer[out++] = code;
    } else if (code < 0x800) {
      buffer[out++] = 0xc0 | (code >> 6);
      buffer[out++] = 0x80 | (code & 0x3f);
    } else {
      buffer[out++] = 0xe0 | (code >> 12);
      buffer[out++] = 0x80 | ((code >> 6) & 0x3f);
      buffer[out++] = 0x80 | (code & 0x3f);
    }
    i++;
  }
  return { ok: true, bytes: buffer.subarray(0, out), byteLength: out };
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
  if (root.kind === XML_DOC_KIND) return xmlGetNode(root, path);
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
  if (root.kind === XML_DOC_KIND) return flattenXmlNodes(root);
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
  if (root.kind === XML_DOC_KIND) {
    return { ok: true, matches: findXmlMatches(root, needle, wantKey, wantValue, caseSensitive) };
  }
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

// ----------------------------------------------------------------- XML -----
// XML inspection: strict parsing of a well-formed, namespace-aware XML
// subset with the same lossless source model as the JSON side. The parser
// makes a single pass over the source with an explicit element stack, so
// nesting depth never causes recursion. It accepts one root element, an
// optional leading declaration, at most one DOCTYPE without an internal
// subset, comments, processing instructions, CDATA sections, mixed content,
// the five predefined entities, and numeric character references. No DTD is
// read and no external resource is ever resolved.
//
// The two namespace names are XML identifiers, not network locations: no
// request is ever made and no external resource is loaded.
const XML_DOC_KIND = "document";
const XML_DOC_NAME = "(" + XML_DOC_KIND + ")";
const XML_NAMESPACE_URI = "http://www.w3.org/XML/1998/namespace";
const XMLNS_NAMESPACE_URI = "http://www.w3.org/2000/xmlns/";

// Path segment text for each non-element child kind under an element.
const XML_KIND_PATH_NAMES = {
  text: "text()",
  cdata: "cdata()",
  comment: "comment()",
  "processing-instruction": "processing-instruction()",
};

// Kind for each reserved path segment (the inverse of the above, plus the
// two kinds that only occur as children of the root kind).
const XML_PATH_KIND_SEGMENTS = {
  "text()": "text",
  "cdata()": "cdata",
  "comment()": "comment",
  "processing-instruction()": "processing-instruction",
  "declaration()": "declaration",
  "doctype()": "doctype",
};

function isXmlWhitespace(code) {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

// Pragmatic name rule: start with an ASCII letter, "_", ":" or any code
// unit >= 0xA0; continue with those plus ASCII digits, "." and "-".
function isXmlNameStartCode(code) {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a) ||
    code === 0x5f || code === 0x3a || code >= 0xa0;
}

function isXmlNameCode(code) {
  return isXmlNameStartCode(code) || (code >= 0x30 && code <= 0x39) || code === 0x2e || code === 0x2d;
}

function isValidXmlCodePoint(cp) {
  return cp === 0x09 || cp === 0x0a || cp === 0x0d ||
    (cp >= 0x20 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0xfffd) ||
    (cp >= 0x10000 && cp <= 0x10ffff);
}

// Literal C0 control characters other than tab, LF and CR are errors
// anywhere in an XML input.
function isForbiddenXmlLiteral(code) {
  return code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d;
}

// Decoded values normalize literal line ends: CRLF and lone CR become LF.
function normalizeXmlLineEnds(value) {
  return value.replace(/\r\n?/g, "\n");
}

function xmlNode(kind, start, lc) {
  return {
    kind, path: null, name: null, key: null, index: null,
    start, end: start, line: lc.line, column: lc.column, raw: "",
    value: null, childCount: 0, duplicate: false,
  };
}

// Expand one reference whose "&" sits at `ampersand`. A false result means
// the caller reports the failure at the "&" itself.
function scanXmlReference(text, ampersand) {
  const n = text.length;
  let i = ampersand + 1;
  if (i >= n) return { ok: false };
  if (text.charCodeAt(i) === 0x23) {
    i++;
    const isHex = i < n && (text.charCodeAt(i) === 0x78 || text.charCodeAt(i) === 0x58);
    if (isHex) i++;
    const base = isHex ? 16 : 10;
    let cp = 0;
    let digits = 0;
    while (i < n) {
      const code = text.charCodeAt(i);
      const digit = isHex ? hexValue(code) : (code >= 0x30 && code <= 0x39 ? code - 0x30 : -1);
      if (digit < 0) break;
      cp = cp * base + digit;
      digits++;
      i++;
      if (cp > 0x10ffff) return { ok: false };
    }
    if (digits === 0 || i >= n || text.charCodeAt(i) !== 0x3b) return { ok: false };
    if (!isValidXmlCodePoint(cp)) return { ok: false };
    return { ok: true, value: String.fromCodePoint(cp), end: i + 1 };
  }
  const nameStart = i;
  while (i < n && isXmlNameCode(text.charCodeAt(i))) i++;
  if (i === nameStart || i >= n || text.charCodeAt(i) !== 0x3b) return { ok: false };
  const name = text.slice(nameStart, i);
  let value = null;
  if (name === "lt") value = "<";
  else if (name === "gt") value = ">";
  else if (name === "amp") value = "&";
  else if (name === "apos") value = "'";
  else if (name === "quot") value = "\"";
  if (value === null) return { ok: false };
  return { ok: true, value, end: i + 1 };
}

// One element's namespace context: its own declarations on top of the
// enclosing context. `defaultUri === ""` records xmlns="" (no namespace).
function xmlLookupPrefix(scope, prefix) {
  if (prefix === "xml") return XML_NAMESPACE_URI;
  if (prefix === "xmlns") return XMLNS_NAMESPACE_URI;
  for (let s = scope; s !== null; s = s.parent) {
    if (s.prefixed !== null && s.prefixed.has(prefix)) return s.prefixed.get(prefix);
  }
  return null;
}

function xmlLookupDefault(scope) {
  for (let s = scope; s !== null; s = s.parent) {
    if (s.hasDefault) return s.defaultUri;
  }
  return null;
}

/**
 * Parse XML text strictly (well-formed, namespace-aware subset) with exact
 * source spans, mirroring the JSON contract: offsets are 0-based UTF-16
 * code-unit indices into the exact `text`, a leading U+FEFF is recorded as
 * hadBom and skipped, `raw` is never normalized while decoded values
 * normalize literal line ends (and, in attribute values, tabs and line
 * breaks to spaces), duplicate attribute names (raw or expanded) are kept
 * out, and every failure carries the offending code unit's offset (end of
 * input where applicable) with its line/column. No partial tree is ever
 * returned; the parser uses an explicit element stack rather than
 * recursion. The result of this function carries no format field.
 *
 * @param {string} text
 * @returns {{ ok: true, root: object, hadBom: boolean, nodeCount: number } |
 *   { ok: false, error: { message: string, offset: number, line: number, column: number } }}
 */
export function parseXml(text) {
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
  const contentStart = pos;

  // Incremental line/column tracking over the source; every code unit is
  // counted exactly once and nodes are created in source order, so this
  // stays linear and always agrees with lineColumn().
  let counted = 0;
  let runLine = 1;
  let runColumn = 1;
  function syncTo(target) {
    while (counted < target) {
      const code = text.charCodeAt(counted);
      counted++;
      if (code === 0x0d) {
        if (counted < n && text.charCodeAt(counted) === 0x0a) counted++;
        runLine++;
        runColumn = 1;
      } else if (code === 0x0a) {
        runLine++;
        runColumn = 1;
      } else {
        runColumn++;
      }
    }
  }
  function lcAt(offset) {
    syncTo(offset);
    return { line: runLine, column: runColumn };
  }
  function fail(offset, message) {
    const lc = lineColumn(text, offset);
    return { ok: false, error: { message, offset, line: lc.line, column: lc.column } };
  }

  let nodeCount = 0;
  const doc = xmlNode(XML_DOC_KIND, 0, { line: 1, column: 1 });
  doc.path = "$";
  doc.name = XML_DOC_NAME;
  doc.end = n;
  doc.raw = text;
  doc.children = [];
  nodeCount++;
  const topScope = { parent: null, hasDefault: false, defaultUri: null, prefixed: null };
  const stack = [];
  let rootSeen = false;
  let seenDoctype = false;

  function appendChild(parent, child) {
    parent.children.push(child);
    parent.childCount = parent.children.length;
  }

  // A pragmatic qualified name: at most one ":", none leading or trailing.
  function scanQName(start) {
    let i = start;
    if (i >= n || !isXmlNameStartCode(text.charCodeAt(i))) {
      return { ok: false, offset: start, message: "Expected a name." };
    }
    while (i < n && isXmlNameCode(text.charCodeAt(i))) i++;
    const qname = text.slice(start, i);
    let colons = 0;
    for (let k = 0; k < qname.length; k++) {
      if (qname.charCodeAt(k) === 0x3a) colons++;
    }
    if (colons > 1 || qname.charCodeAt(0) === 0x3a || qname.charCodeAt(qname.length - 1) === 0x3a) {
      return { ok: false, offset: start, message: "Invalid qualified name \"" + qname + "\"." };
    }
    const colon = qname.indexOf(":");
    return {
      ok: true, qname, end: i,
      prefix: colon === -1 ? null : qname.slice(0, colon),
      localName: colon === -1 ? qname : qname.slice(colon + 1),
    };
  }

  // pos sits on the opening quote; attribute-value normalization applies
  // (literal tab/LF/CR and CRLF become one space, references survive).
  function scanAttrValue(quote) {
    pos++;
    let out = "";
    while (true) {
      if (pos >= n) return fail(n, "Unterminated attribute value.");
      const code = text.charCodeAt(pos);
      if (code === quote) {
        pos++;
        return { ok: true, value: out, end: pos };
      }
      if (code === 0x3c) return fail(pos, "Unexpected \"<\" in an attribute value.");
      if (code === 0x26) {
        const reference = scanXmlReference(text, pos);
        if (reference.ok === false) return fail(pos, "Unknown or malformed entity or character reference.");
        out += reference.value;
        pos = reference.end;
        continue;
      }
      if (code === 0x0d) {
        out += " ";
        pos += pos + 1 < n && text.charCodeAt(pos + 1) === 0x0a ? 2 : 1;
        continue;
      }
      if (code === 0x0a || code === 0x09) {
        out += " ";
        pos++;
        continue;
      }
      if (isForbiddenXmlLiteral(code)) return fail(pos, "Forbidden control character in an attribute value.");
      out += text[pos];
      pos++;
    }
  }

  // One maximal character-data run between markup; ends at "<" or end of
  // input (the caller decides what end of input means here).
  function scanTextRun() {
    const start = pos;
    let out = "";
    while (pos < n) {
      const code = text.charCodeAt(pos);
      if (code === 0x3c) break;
      if (code === 0x5d && pos + 2 < n && text.charCodeAt(pos + 1) === 0x5d && text.charCodeAt(pos + 2) === 0x3e) {
        return fail(pos, "Unexpected \"]]>\" in character data.");
      }
      if (code === 0x26) {
        const reference = scanXmlReference(text, pos);
        if (reference.ok === false) return fail(pos, "Unknown or malformed entity or character reference.");
        out += reference.value;
        pos = reference.end;
        continue;
      }
      if (code === 0x0d) {
        out += "\n";
        pos += pos + 1 < n && text.charCodeAt(pos + 1) === 0x0a ? 2 : 1;
        continue;
      }
      if (code === 0x0a || code === 0x09) {
        out += text[pos];
        pos++;
        continue;
      }
      if (isForbiddenXmlLiteral(code)) return fail(pos, "Forbidden control character in character data.");
      out += text[pos];
      pos++;
    }
    const lc = lcAt(start);
    const node = xmlNode("text", start, lc);
    node.name = "#text";
    node.end = pos;
    node.raw = text.slice(start, pos);
    node.value = out;
    nodeCount++;
    return { ok: true, node };
  }

  function scanComment(tagStart) {
    const bodyStart = tagStart + 4;
    const end = text.indexOf("-->", bodyStart);
    if (end === -1) return fail(n, "Unterminated comment.");
    const body = text.slice(bodyStart, end);
    for (let i = 0; i < body.length; i++) {
      if (isForbiddenXmlLiteral(body.charCodeAt(i))) return fail(bodyStart + i, "Forbidden control character in a comment.");
    }
    const doubleHyphen = body.indexOf("--");
    if (doubleHyphen !== -1) return fail(bodyStart + doubleHyphen, "Comments may not contain \"--\".");
    if (body.charCodeAt(body.length - 1) === 0x2d) {
      return fail(end - 1, "A comment may not end with \"-\".");
    }
    const lc = lcAt(tagStart);
    const node = xmlNode("comment", tagStart, lc);
    node.name = "#comment";
    node.end = end + 3;
    node.raw = text.slice(tagStart, end + 3);
    node.value = normalizeXmlLineEnds(body);
    nodeCount++;
    pos = end + 3;
    return { ok: true, node };
  }

  function scanCdata(tagStart) {
    const contentStart2 = tagStart + 9;
    const end = text.indexOf("]]>", contentStart2);
    if (end === -1) return fail(n, "Unterminated CDATA section.");
    for (let i = contentStart2; i < end; i++) {
      if (isForbiddenXmlLiteral(text.charCodeAt(i))) return fail(i, "Forbidden control character in a CDATA section.");
    }
    const lc = lcAt(tagStart);
    const node = xmlNode("cdata", tagStart, lc);
    node.name = "#cdata";
    node.end = end + 3;
    node.raw = text.slice(tagStart, end + 3);
    node.value = normalizeXmlLineEnds(text.slice(contentStart2, end));
    nodeCount++;
    pos = end + 3;
    return { ok: true, node };
  }

  function scanPiTarget(from) {
    if (from >= n || !isXmlNameStartCode(text.charCodeAt(from))) {
      return fail(from < n ? from : n, "Expected a processing instruction target.");
    }
    let i = from;
    while (i < n && isXmlNameCode(text.charCodeAt(i))) i++;
    return { ok: true, name: text.slice(from, i), end: i };
  }

  function scanPiBody(tagStart, targetName, targetEnd) {
    let value = "";
    if (text.startsWith("?>", targetEnd)) {
      pos = targetEnd + 2;
    } else {
      if (targetEnd >= n) return fail(n, "Unterminated processing instruction.");
      if (!isXmlWhitespace(text.charCodeAt(targetEnd))) {
        return fail(targetEnd, "Expected whitespace after the processing instruction target.");
      }
      const dataStart = targetEnd + 1;
      const end = text.indexOf("?>", dataStart);
      if (end === -1) return fail(n, "Unterminated processing instruction.");
      for (let i = dataStart; i < end; i++) {
        if (isForbiddenXmlLiteral(text.charCodeAt(i))) return fail(i, "Forbidden control character in a processing instruction.");
      }
      value = normalizeXmlLineEnds(text.slice(dataStart, end));
      pos = end + 2;
    }
    const lc = lcAt(tagStart);
    const node = xmlNode("processing-instruction", tagStart, lc);
    node.name = "?" + targetName;
    node.key = targetName;
    node.end = pos;
    node.raw = text.slice(tagStart, pos);
    node.value = value;
    nodeCount++;
    return { ok: true, node };
  }

  function scanDeclaration(tagStart, targetEnd) {
    let value = "";
    if (text.startsWith("?>", targetEnd)) {
      pos = targetEnd + 2;
    } else {
      if (targetEnd >= n) return fail(n, "Unterminated XML declaration.");
      if (!isXmlWhitespace(text.charCodeAt(targetEnd))) {
        return fail(targetEnd, "Expected whitespace after the XML declaration target.");
      }
      const end = text.indexOf("?>", targetEnd);
      if (end === -1) return fail(n, "Unterminated XML declaration.");
      for (let i = targetEnd; i < end; i++) {
        if (isForbiddenXmlLiteral(text.charCodeAt(i))) return fail(i, "Forbidden control character in the XML declaration.");
      }
      value = normalizeXmlLineEnds(text.slice(targetEnd, end)).trim();
      pos = end + 2;
    }
    const lc = lcAt(tagStart);
    const node = xmlNode("declaration", tagStart, lc);
    node.name = "#declaration";
    node.end = pos;
    node.raw = text.slice(tagStart, pos);
    node.value = value;
    nodeCount++;
    return { ok: true, node };
  }

  function scanDoctype(tagStart) {
    let i = tagStart + 9;
    let end = -1;
    while (i < n) {
      const code = text.charCodeAt(i);
      if (code === 0x3e) { end = i; break; }
      if (code === 0x5b) return fail(i, "A DOCTYPE internal subset is not supported.");
      if (isForbiddenXmlLiteral(code)) return fail(i, "Forbidden control character in the DOCTYPE.");
      i++;
    }
    if (end === -1) return fail(n, "Unterminated DOCTYPE declaration.");
    const lc = lcAt(tagStart);
    const node = xmlNode("doctype", tagStart, lc);
    node.name = "#doctype";
    node.end = end + 1;
    node.raw = text.slice(tagStart, end + 1);
    node.value = normalizeXmlLineEnds(text.slice(tagStart + 9, end)).trim();
    nodeCount++;
    pos = end + 1;
    return { ok: true, node };
  }

  // pos sits on "<" of a start tag whose next code unit is a name start.
  function scanStartTag(tagStart) {
    const lc = lcAt(tagStart);
    const name = scanQName(tagStart + 1);
    if (name.ok === false) return fail(name.offset, name.message);
    pos = name.end;
    const attrs = [];
    while (true) {
      const beforeWhitespace = pos;
      while (pos < n && isXmlWhitespace(text.charCodeAt(pos))) pos++;
      if (pos >= n) return fail(n, "Unexpected end of input in a start tag.");
      const code = text.charCodeAt(pos);
      if (code === 0x3e) {
        pos++;
        return { ok: true, selfClosing: false, qname: name.qname, prefix: name.prefix, localName: name.localName, nameStart: tagStart + 1, lc, attrs };
      }
      if (code === 0x2f) {
        pos++;
        if (pos >= n) return fail(n, "Unexpected end of input in a start tag.");
        if (text.charCodeAt(pos) !== 0x3e) return fail(pos, "Expected \">\" after \"/\" in a start tag.");
        pos++;
        return { ok: true, selfClosing: true, qname: name.qname, prefix: name.prefix, localName: name.localName, nameStart: tagStart + 1, lc, attrs };
      }
      if (pos === beforeWhitespace) {
        return fail(pos, "Expected whitespace between the element name and its attributes, or between attributes.");
      }
      const keyStart = pos;
      const attributeName = scanQName(keyStart);
      if (attributeName.ok === false) return fail(attributeName.offset, attributeName.message);
      pos = attributeName.end;
      while (pos < n && isXmlWhitespace(text.charCodeAt(pos))) pos++;
      if (pos >= n) return fail(n, "Unexpected end of input in a start tag.");
      if (text.charCodeAt(pos) !== 0x3d) return fail(pos, "Expected \"=\" after the attribute name.");
      pos++;
      while (pos < n && isXmlWhitespace(text.charCodeAt(pos))) pos++;
      if (pos >= n) return fail(n, "Unexpected end of input in a start tag.");
      const quote = text.charCodeAt(pos);
      if (quote !== 0x22 && quote !== 0x27) return fail(pos, "Expected a quoted attribute value.");
      const valueStart = pos;
      const value = scanAttrValue(quote);
      if (value.ok === false) return value;
      for (const previous of attrs) {
        if (previous.qname === attributeName.qname) {
          return fail(keyStart, "Duplicate attribute \"" + attributeName.qname + "\".");
        }
      }
      attrs.push({
        qname: attributeName.qname, prefix: attributeName.prefix, localName: attributeName.localName,
        keyStart, keyEnd: attributeName.end, valueStart, valueEnd: value.end, value: value.value,
      });
    }
  }

  // Build the element node once its whole start tag has been scanned: the
  // element's own declarations join the scope first, then the element name
  // and every attribute resolve against it (declarations included).
  function buildElement(tag, parentScope) {
    const scope = { parent: parentScope, hasDefault: false, defaultUri: null, prefixed: null };
    for (const a of tag.attrs) {
      if (a.qname === "xmlns") {
        if (a.value === XMLNS_NAMESPACE_URI) {
          return fail(a.keyStart, "The default namespace may not be bound to the xmlns namespace.");
        }
        if (a.value === XML_NAMESPACE_URI) {
          return fail(a.keyStart, "The default namespace may not be bound to the xml namespace.");
        }
        scope.hasDefault = true;
        scope.defaultUri = a.value;
      } else if (a.prefix === "xmlns") {
        const declared = a.localName;
        if (declared === "xmlns") {
          return fail(a.keyStart, "The prefix \"xmlns\" may not be declared.");
        }
        if (a.value === "") {
          return fail(a.keyStart, "The prefix \"" + declared + "\" may not be bound to an empty namespace name.");
        }
        if (a.value === XMLNS_NAMESPACE_URI) {
          return fail(a.keyStart, "The prefix \"" + declared + "\" may not be bound to the xmlns namespace.");
        }
        if (declared === "xml" && a.value !== XML_NAMESPACE_URI) {
          return fail(a.keyStart, "The prefix \"xml\" may only be bound to the xml namespace.");
        }
        if (declared !== "xml" && a.value === XML_NAMESPACE_URI) {
          return fail(a.keyStart, "Only the prefix \"xml\" may be bound to the xml namespace.");
        }
        if (scope.prefixed === null) scope.prefixed = new Map();
        scope.prefixed.set(declared, a.value);
      }
    }
    const node = xmlNode("element", tag.nameStart - 1, tag.lc);
    node.name = tag.qname;
    node.key = tag.qname;
    node.prefix = tag.prefix;
    node.localName = tag.localName;
    node.namespaceUri = null;
    node.attributes = [];
    node.children = [];
    nodeCount++;
    if (tag.prefix !== null) {
      const uri = xmlLookupPrefix(scope, tag.prefix);
      if (uri === null) {
        return fail(tag.nameStart, "Undeclared namespace prefix \"" + tag.prefix + "\" on element \"" + tag.qname + "\".");
      }
      node.namespaceUri = uri;
    } else {
      const uri = xmlLookupDefault(scope);
      node.namespaceUri = uri === "" ? null : uri;
    }
    const seen = new Map();
    for (const a of tag.attrs) {
      const lc = lcAt(a.keyStart);
      const attribute = xmlNode("attribute", a.keyStart, lc);
      attribute.name = "@" + a.qname;
      attribute.key = a.qname;
      attribute.end = a.valueEnd;
      attribute.raw = text.slice(a.keyStart, a.valueEnd);
      attribute.value = a.value;
      attribute.prefix = a.prefix;
      attribute.localName = a.localName;
      attribute.namespaceUri = null;
      attribute.isNamespaceDeclaration = false;
      attribute.keyStart = a.keyStart;
      attribute.keyEnd = a.keyEnd;
      attribute.valueStart = a.valueStart;
      attribute.valueEnd = a.valueEnd;
      nodeCount++;
      if (a.prefix === null) {
        if (a.localName === "xmlns") {
          attribute.namespaceUri = XMLNS_NAMESPACE_URI;
          attribute.isNamespaceDeclaration = true;
        }
      } else if (a.prefix === "xmlns") {
        attribute.namespaceUri = XMLNS_NAMESPACE_URI;
        attribute.isNamespaceDeclaration = true;
      } else {
        const uri = xmlLookupPrefix(scope, a.prefix);
        if (uri === null) {
          return fail(a.keyStart, "Undeclared namespace prefix \"" + a.prefix + "\" on attribute \"" + a.qname + "\".");
        }
        attribute.namespaceUri = uri;
      }
      const expandedKey = (attribute.namespaceUri === null ? "\u0000" : attribute.namespaceUri) + "|" + a.localName;
      if (seen.has(expandedKey)) {
        return fail(a.keyStart, "Duplicate attribute \"" + a.qname + "\": it expands to the same name as \"" + seen.get(expandedKey) + "\".");
      }
      seen.set(expandedKey, a.qname);
      node.attributes.push(attribute);
    }
    return { ok: true, node, scope };
  }

  function closeElement(frame) {
    const node = frame.node;
    node.end = pos;
    node.raw = text.slice(node.start, pos);
    node.childCount = node.children.length;
    stack.pop();
    appendChild(stack.length === 0 ? doc : stack[stack.length - 1].node, node);
    if (stack.length === 0) rootSeen = true;
  }

  // Outside the root element: whitespace, at most one declaration, at most
  // one DOCTYPE, comments, processing instructions, exactly one element.
  while (true) {
    if (stack.length === 0) {
      if (pos >= n) {
        if (!rootSeen) return fail(n, "No root element found.");
        break;
      }
      const code = text.charCodeAt(pos);
      if (isXmlWhitespace(code)) { pos++; continue; }
      if (code !== 0x3c) return fail(pos, "Unexpected character data outside the root element.");
      if (text.startsWith("<!--", pos)) {
        const r = scanComment(pos);
        if (r.ok === false) return r;
        appendChild(doc, r.node);
        continue;
      }
      if (text.startsWith("<![CDATA[", pos)) {
        return fail(pos, "A CDATA section is not allowed outside the root element.");
      }
      if (text.startsWith("<!", pos)) {
        if (!text.startsWith("<!DOCTYPE", pos)) return fail(pos, "Unsupported markup declaration.");
        if (rootSeen || seenDoctype) return fail(pos, "Unexpected DOCTYPE declaration.");
        const r = scanDoctype(pos);
        if (r.ok === false) return r;
        seenDoctype = true;
        appendChild(doc, r.node);
        continue;
      }
      if (text.startsWith("<?", pos)) {
        const target = scanPiTarget(pos + 2);
        if (target.ok === false) return target;
        if (target.name === "xml") {
          if (pos !== contentStart || doc.children.length > 0) {
            return fail(pos, "The XML declaration is only allowed at the very start of the input.");
          }
          const r = scanDeclaration(pos, target.end);
          if (r.ok === false) return r;
          appendChild(doc, r.node);
          continue;
        }
        if (target.name.toLowerCase() === "xml") {
          return fail(pos, "A processing instruction target may not equal \"xml\" in any case; the XML declaration is only the lowercase \"xml\" at the very start.");
        }
        const r = scanPiBody(pos, target.name, target.end);
        if (r.ok === false) return r;
        appendChild(doc, r.node);
        continue;
      }
      if (text.startsWith("</", pos)) {
        return fail(pos, "Unexpected end tag outside the root element.");
      }
      if (rootSeen) return fail(pos, "Unexpected second root element.");
      if (pos + 1 >= n || !isXmlNameStartCode(text.charCodeAt(pos + 1))) {
        return fail(pos, "Expected an element name after \"<\".");
      }
      const tag = scanStartTag(pos);
      if (tag.ok === false) return tag;
      const built = buildElement(tag, topScope);
      if (built.ok === false) return built;
      if (tag.selfClosing) {
        built.node.end = pos;
        built.node.raw = text.slice(built.node.start, pos);
        appendChild(doc, built.node);
        rootSeen = true;
      } else {
        stack.push({ node: built.node, scope: built.scope });
      }
      continue;
    }
    // Inside an element: character data, child elements, CDATA sections,
    // comments and processing instructions in any mixed order.
    const frame = stack[stack.length - 1];
    if (pos >= n) return fail(n, "Unclosed element \"" + frame.node.name + "\".");
    const code = text.charCodeAt(pos);
    if (code === 0x3c) {
      if (text.startsWith("<!--", pos)) {
        const r = scanComment(pos);
        if (r.ok === false) return r;
        appendChild(frame.node, r.node);
        continue;
      }
      if (text.startsWith("<![CDATA[", pos)) {
        const r = scanCdata(pos);
        if (r.ok === false) return r;
        appendChild(frame.node, r.node);
        continue;
      }
      if (text.startsWith("<!", pos)) {
        return fail(pos, "Unsupported markup declaration inside an element.");
      }
      if (text.startsWith("<?", pos)) {
        const target = scanPiTarget(pos + 2);
        if (target.ok === false) return target;
        if (target.name.toLowerCase() === "xml") {
          return fail(pos, "A processing instruction with the target \"xml\" is not allowed inside an element.");
        }
        const r = scanPiBody(pos, target.name, target.end);
        if (r.ok === false) return r;
        appendChild(frame.node, r.node);
        continue;
      }
      if (text.startsWith("</", pos)) {
        const nameStart = pos + 2;
        if (nameStart >= n) return fail(n, "Unexpected end of input in an end tag.");
        const closing = scanQName(nameStart);
        if (closing.ok === false) return fail(nameStart, "Expected an end tag name.");
        if (closing.qname !== frame.node.name) {
          return fail(nameStart, "Mismatched end tag: expected \"</" + frame.node.name + ">\", found \"</" + closing.qname + ">\".");
        }
        pos = closing.end;
        while (pos < n && isXmlWhitespace(text.charCodeAt(pos))) pos++;
        if (pos >= n) return fail(n, "Unexpected end of input in an end tag.");
        if (text.charCodeAt(pos) !== 0x3e) return fail(pos, "Expected \">\" in the end tag.");
        pos++;
        closeElement(frame);
        continue;
      }
      if (pos + 1 >= n || !isXmlNameStartCode(text.charCodeAt(pos + 1))) {
        return fail(pos, "Unexpected \"<\" in element content.");
      }
      const tag = scanStartTag(pos);
      if (tag.ok === false) return tag;
      const built = buildElement(tag, frame.scope);
      if (built.ok === false) return built;
      if (tag.selfClosing) {
        built.node.end = pos;
        built.node.raw = text.slice(built.node.start, pos);
        appendChild(frame.node, built.node);
      } else {
        stack.push({ node: built.node, scope: built.scope });
      }
      continue;
    }
    const textResult = scanTextRun();
    if (textResult.ok === false) return textResult;
    appendChild(frame.node, textResult.node);
  }

  assignXmlPaths(doc);
  return { ok: true, root: doc, hadBom, nodeCount };
}

// ----------------------------------------------------------------- HTML -----
// HTML inspection: strict parsing of a deliberately small, well-formed HTML
// subset with the same lossless source model as JSON and XML: one optional
// DOCTYPE, comments, exactly one root element, void elements, explicit
// self-closing syntax, raw-text script and style bodies, the five predefined
// character references and numeric references. HTML text is inert data:
// nothing is ever executed, fetched, loaded, or resolved, and markup is only
// ever reported, never created. HTML has no prefixes and no namespaces;
// element and attribute nodes carry null namespace fields so the accepted
// XML rendering and inspector branches apply unchanged.
//
// The parser is a single pass with an explicit element stack, so nesting
// depth never causes recursion.

const HTML_VOID_ELEMENTS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr",
]);

function isHtmlWhitespace(code) {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

function isHtmlAsciiLetter(code) {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

// Tag-name rule: a leading ASCII letter, then ASCII letters, digits, "-",
// "_" and ":".
function isHtmlTagNameCode(code) {
  return isHtmlAsciiLetter(code) || (code >= 0x30 && code <= 0x39) ||
    code === 0x2d || code === 0x5f || code === 0x3a;
}

// Attribute-name rule: the first code unit is an ASCII letter, "_" or ":";
// the rest are anything but whitespace, "=", "/", ">", "<", "\"" and "'".
function isHtmlAttributeNameStartCode(code) {
  return isHtmlAsciiLetter(code) || code === 0x5f || code === 0x3a;
}

function isHtmlAttributeNameCode(code) {
  return !isHtmlWhitespace(code) && code !== 0x3d && code !== 0x2f &&
    code !== 0x3e && code !== 0x3c && code !== 0x22 && code !== 0x27;
}

// True when the text at `at` begins with a case-insensitive "<!DOCTYPE".
function isHtmlDoctypeAt(text, at) {
  const keyword = "doctype";
  for (let k = 0; k < keyword.length; k++) {
    const code = text.charCodeAt(at + 2 + k);
    if ((code | 0x20) !== keyword.charCodeAt(k)) return false;
  }
  return true;
}

// Expand one character reference whose "&" sits at `ampersand`:
//   - { decoded, end } for a decoded reference,
//   - { decoded: null } for anything that must stay literal (the caller
//     keeps the "&" itself and advances one code unit),
//   - { invalid: true } for a well-formed numeric reference whose value is
//     not a valid XML Char (the caller reports the failure at the "&").
function scanHtmlReference(text, ampersand) {
  const n = text.length;
  let i = ampersand + 1;
  if (i >= n) return { decoded: null };
  if (text.charCodeAt(i) === 0x23) {
    i++;
    const isHex = i < n && (text.charCodeAt(i) === 0x78 || text.charCodeAt(i) === 0x58);
    if (isHex) i++;
    const base = isHex ? 16 : 10;
    let cp = 0;
    let digits = 0;
    let overflow = false;
    while (i < n) {
      const code = text.charCodeAt(i);
      const digit = isHex ? hexValue(code) : (code >= 0x30 && code <= 0x39 ? code - 0x30 : -1);
      if (digit < 0) break;
      if (!overflow) {
        cp = cp * base + digit;
        if (cp > 0x10ffff) overflow = true;
      }
      digits++;
      i++;
    }
    if (digits === 0 || i >= n || text.charCodeAt(i) !== 0x3b) return { decoded: null };
    if (overflow || !isValidXmlCodePoint(cp)) return { invalid: true };
    return { decoded: String.fromCodePoint(cp), end: i + 1 };
  }
  const nameStart = i;
  while (i < n && isXmlNameCode(text.charCodeAt(i))) i++;
  if (i === nameStart || i >= n || text.charCodeAt(i) !== 0x3b) return { decoded: null };
  const name = text.slice(nameStart, i);
  let decoded = null;
  if (name === "lt") decoded = "<";
  else if (name === "gt") decoded = ">";
  else if (name === "amp") decoded = "&";
  else if (name === "apos") decoded = "'";
  else if (name === "quot") decoded = "\"";
  if (decoded === null) return { decoded: null };
  return { decoded, end: i + 1 };
}

/**
 * Parse HTML text (a strict, well-formed subset: one optional DOCTYPE,
 * comments, exactly one root element, void elements, explicit self-closing
 * syntax, raw-text script/style bodies, the five predefined character
 * references and numeric references) with exact source spans, mirroring the
 * JSON and XML contract: offsets are 0-based UTF-16 code-unit indices into
 * the exact `text`, a leading U+FEFF is recorded as hadBom and skipped,
 * `raw` is never normalized while decoded values normalize literal line ends
 * (CRLF and lone CR become LF), duplicate attribute names are kept out, and
 * every failure carries the offending code unit's offset (end of input where
 * applicable) with its line/column. No partial tree is ever returned; the
 * parser uses an explicit element stack rather than recursion. The result of
 * this function carries no format field. Tag and attribute names are
 * ASCII-lowercased for name, key, localName and paths while `raw` keeps the
 * original spelling; HTML has no prefixes and no namespaces.
 *
 * @param {string} text
 * @returns {{ ok: true, root: object, hadBom: boolean, nodeCount: number } |
 *   { ok: false, error: { message: string, offset: number, line: number, column: number } }}
 */
export function parseHtml(text) {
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

  // Incremental line/column tracking over the source; every code unit is
  // counted exactly once and nodes are created in source order, so this
  // stays linear and always agrees with lineColumn().
  let counted = 0;
  let runLine = 1;
  let runColumn = 1;
  function syncTo(target) {
    while (counted < target) {
      const code = text.charCodeAt(counted);
      counted++;
      if (code === 0x0d) {
        if (counted < n && text.charCodeAt(counted) === 0x0a) counted++;
        runLine++;
        runColumn = 1;
      } else if (code === 0x0a) {
        runLine++;
        runColumn = 1;
      } else {
        runColumn++;
      }
    }
  }
  function lcAt(offset) {
    syncTo(offset);
    return { line: runLine, column: runColumn };
  }
  function fail(offset, message) {
    const lc = lineColumn(text, offset);
    return { ok: false, error: { message, offset, line: lc.line, column: lc.column } };
  }

  let nodeCount = 0;
  const doc = xmlNode(XML_DOC_KIND, 0, { line: 1, column: 1 });
  doc.path = "$";
  doc.name = XML_DOC_NAME;
  doc.end = n;
  doc.raw = text;
  doc.children = [];
  nodeCount++;
  const stack = [];
  let rootSeen = false;
  let seenDoctype = false;

  function appendChild(parent, child) {
    parent.children.push(child);
    parent.childCount = parent.children.length;
  }

  function closeOpenElement() {
    const node = stack.pop().node;
    node.end = pos;
    node.raw = text.slice(node.start, pos);
    node.childCount = node.children.length;
    appendChild(stack.length === 0 ? doc : stack[stack.length - 1].node, node);
    if (stack.length === 0) rootSeen = true;
  }

  // Decode the character reference at `from` and append its value to `out`;
  // returns the new position, or a failure for an invalid numeric value.
  function consumeReference(out, from) {
    const ref = scanHtmlReference(text, from);
    if (ref.invalid) return fail(from, "Invalid character reference: the value is not a valid XML Char.");
    if (ref.decoded === null) {
      out.value += "&";
      return { ok: true, pos: from + 1 };
    }
    out.value += ref.decoded;
    return { ok: true, pos: ref.end };
  }

  // One maximal character-data run between markup; ends at "<" or end of
  // input (the caller decides what end of input means here). Returns a null
  // node for an empty run.
  function scanHtmlTextRun() {
    const start = pos;
    const out = { value: "" };
    while (pos < n) {
      const code = text.charCodeAt(pos);
      if (code === 0x3c) break;
      if (code === 0x26) {
        const ref = consumeReference(out, pos);
        if (ref.ok === false) return ref;
        pos = ref.pos;
        continue;
      }
      if (code === 0x0d) {
        out.value += "\n";
        pos += pos + 1 < n && text.charCodeAt(pos + 1) === 0x0a ? 2 : 1;
        continue;
      }
      if (isForbiddenXmlLiteral(code)) return fail(pos, "Forbidden control character in character data.");
      out.value += text[pos];
      pos++;
    }
    if (pos === start) return { ok: true, node: null };
    // Maximal runs between markup are kept even when they are only whitespace,
    // as in XML: the source model is lossless inside elements.
    const lc = lcAt(start);
    const node = xmlNode("text", start, lc);
    node.name = "#text";
    node.end = pos;
    node.raw = text.slice(start, pos);
    node.value = out.value;
    nodeCount++;
    return { ok: true, node };
  }

  // pos sits on "<!--" of a comment; HTML comments run to the first "-->"
  // and their body may contain "--".
  function scanHtmlComment(tagStart) {
    const bodyStart = tagStart + 4;
    const end = text.indexOf("-->", bodyStart);
    if (end === -1) return fail(n, "Unterminated comment.");
    for (let i = bodyStart; i < end; i++) {
      if (isForbiddenXmlLiteral(text.charCodeAt(i))) return fail(i, "Forbidden control character in a comment.");
    }
    const lc = lcAt(tagStart);
    const node = xmlNode("comment", tagStart, lc);
    node.name = "#comment";
    node.end = end + 3;
    node.raw = text.slice(tagStart, end + 3);
    node.value = normalizeXmlLineEnds(text.slice(bodyStart, end));
    nodeCount++;
    pos = end + 3;
    return { ok: true, node };
  }

  // pos sits on "<!" of a DOCTYPE; the body runs to the first ">", is
  // trimmed and line-end-normalized, and may not contain "[" or "<".
  function scanHtmlDoctype(tagStart) {
    let i = tagStart + 9;
    let end = -1;
    while (i < n) {
      const code = text.charCodeAt(i);
      if (code === 0x3e) { end = i; break; }
      if (code === 0x5b) return fail(i, "A DOCTYPE internal subset is not supported.");
      if (code === 0x3c) return fail(i, "Unexpected \"<\" in the DOCTYPE.");
      if (isForbiddenXmlLiteral(code)) return fail(i, "Forbidden control character in the DOCTYPE.");
      i++;
    }
    if (end === -1) return fail(n, "Unterminated DOCTYPE declaration.");
    const lc = lcAt(tagStart);
    const node = xmlNode("doctype", tagStart, lc);
    node.name = "#doctype";
    node.end = end + 1;
    node.raw = text.slice(tagStart, end + 1);
    node.value = normalizeXmlLineEnds(text.slice(tagStart + 9, end)).trim();
    nodeCount++;
    pos = end + 1;
    return { ok: true, node };
  }

  // pos sits on "<" of a start tag whose next code unit is an ASCII letter;
  // returns the lowercased tag name and its scanned attributes.
  function scanHtmlStartTag(tagStart) {
    const lc = lcAt(tagStart);
    let nameEnd = tagStart + 2;
    while (nameEnd < n && isHtmlTagNameCode(text.charCodeAt(nameEnd))) nameEnd++;
    const tagName = text.slice(tagStart + 1, nameEnd).toLowerCase();
    pos = nameEnd;
    const attrs = [];
    const seen = new Set();
    while (true) {
      while (pos < n && isHtmlWhitespace(text.charCodeAt(pos))) pos++;
      if (pos >= n) return fail(n, "Unexpected end of input in a start tag.");
      const code = text.charCodeAt(pos);
      if (code === 0x3e) {
        pos++;
        return { ok: true, selfClosing: false, name: tagName, nameStart: tagStart + 1, lc, attrs };
      }
      if (code === 0x2f) {
        if (pos + 1 < n && text.charCodeAt(pos + 1) === 0x3e) {
          pos += 2;
          return { ok: true, selfClosing: true, name: tagName, nameStart: tagStart + 1, lc, attrs };
        }
        return fail(pos, "Expected \">\" directly after \"/\" in a start tag.");
      }
      if (!isHtmlAttributeNameStartCode(code)) {
        return fail(pos, "Unexpected character where an attribute name or \">\" was expected.");
      }
      const keyStart = pos;
      let keyEnd = keyStart + 1;
      while (keyEnd < n && isHtmlAttributeNameCode(text.charCodeAt(keyEnd))) keyEnd++;
      pos = keyEnd;
      let cursor = pos;
      while (cursor < n && isHtmlWhitespace(text.charCodeAt(cursor))) cursor++;
      let valueStart = keyEnd;
      let valueEnd = keyEnd;
      let value = "";
      if (cursor < n && text.charCodeAt(cursor) === 0x3d) {
        pos = cursor + 1;
        while (pos < n && isHtmlWhitespace(text.charCodeAt(pos))) pos++;
        if (pos >= n) return fail(n, "Unexpected end of input in an attribute value.");
        const valueCode = text.charCodeAt(pos);
        if (valueCode === 0x22 || valueCode === 0x27) {
          const quote = valueCode;
          valueStart = pos;
          pos++;
          const out = { value: "" };
          while (true) {
            if (pos >= n) return fail(n, "Unterminated attribute value.");
            const c = text.charCodeAt(pos);
            if (c === quote) { pos++; break; }
            if (c === 0x26) {
              const ref = consumeReference(out, pos);
              if (ref.ok === false) return ref;
              pos = ref.pos;
              continue;
            }
            if (c === 0x0d) {
              out.value += "\n";
              pos += pos + 1 < n && text.charCodeAt(pos + 1) === 0x0a ? 2 : 1;
              continue;
            }
            if (isForbiddenXmlLiteral(c)) return fail(pos, "Forbidden control character in an attribute value.");
            out.value += text[pos];
            pos++;
          }
          // After a closing quote the next code unit must be whitespace,
          // ">" or the "/" of "/>"; a missing separator is an error there.
          if (pos < n) {
            const sep = text.charCodeAt(pos);
            if (!isHtmlWhitespace(sep) && sep !== 0x3e && sep !== 0x2f) {
              return fail(pos, "Expected whitespace between attributes.");
            }
          }
          valueEnd = pos;
          value = out.value;
        } else if (valueCode === 0x3e) {
          return fail(pos, "Expected an attribute value after \"=\".");
        } else {
          valueStart = pos;
          const out = { value: "" };
          while (pos < n) {
            const c = text.charCodeAt(pos);
            if (isHtmlWhitespace(c) || c === 0x3e) break;
            if (c === 0x22 || c === 0x27 || c === 0x3d || c === 0x3c || c === 0x60) {
              return fail(pos, "Invalid character in an unquoted attribute value.");
            }
            if (c === 0x26) {
              const ref = consumeReference(out, pos);
              if (ref.ok === false) return ref;
              pos = ref.pos;
              continue;
            }
            if (isForbiddenXmlLiteral(c)) return fail(pos, "Forbidden control character in an attribute value.");
            out.value += text[pos];
            pos++;
          }
          if (pos === valueStart) return fail(pos, "Expected an attribute value after \"=\".");
          valueEnd = pos;
          value = out.value;
        }
      }
      const key = text.slice(keyStart, keyEnd).toLowerCase();
      if (seen.has(key)) return fail(keyStart, "Duplicate attribute \"" + key + "\".");
      seen.add(key);
      attrs.push({ keyStart, keyEnd, valueStart, valueEnd, value, name: key });
    }
  }

  function buildHtmlElement(tag) {
    const node = xmlNode("element", tag.nameStart - 1, tag.lc);
    node.name = tag.name;
    node.key = tag.name;
    node.prefix = null;
    node.localName = tag.name;
    node.namespaceUri = null;
    node.attributes = [];
    node.children = [];
    nodeCount++;
    for (const a of tag.attrs) {
      const lc = lcAt(a.keyStart);
      const attribute = xmlNode("attribute", a.keyStart, lc);
      attribute.name = "@" + a.name;
      attribute.key = a.name;
      attribute.end = a.valueEnd;
      attribute.raw = text.slice(a.keyStart, a.valueEnd);
      attribute.value = a.value;
      attribute.prefix = null;
      attribute.localName = a.name;
      attribute.namespaceUri = null;
      attribute.isNamespaceDeclaration = false;
      attribute.keyStart = a.keyStart;
      attribute.keyEnd = a.keyEnd;
      attribute.valueStart = a.valueStart;
      attribute.valueEnd = a.valueEnd;
      nodeCount++;
      node.attributes.push(attribute);
    }
    return node;
  }

  // Find the first case-insensitive "</name" followed by optional
  // whitespace and ">" from `from`; the raw-text body runs to its "<".
  function findHtmlRawTextEnd(from, name) {
    let search = from;
    while (search < n) {
      const lt = text.indexOf("<", search);
      if (lt === -1) return fail(n, "Unterminated raw-text element \"" + name + "\".");
      if (lt + 1 < n && text.charCodeAt(lt + 1) === 0x2f) {
        let k = 0;
        while (k < name.length && lt + 2 + k < n &&
            (text.charCodeAt(lt + 2 + k) | 0x20) === name.charCodeAt(k)) k++;
        if (k === name.length) {
          let j = lt + 2 + k;
          while (j < n && isHtmlWhitespace(text.charCodeAt(j))) j++;
          if (j < n && text.charCodeAt(j) === 0x3e) {
            return { ok: true, bodyEnd: lt, after: j + 1 };
          }
        }
      }
      search = lt + 1;
    }
    return fail(n, "Unterminated raw-text element \"" + name + "\".");
  }

  // Outside the root element: whitespace, at most one DOCTYPE, comments,
  // exactly one element, trailing comments.
  while (true) {
    if (stack.length === 0) {
      if (pos >= n) {
        if (!rootSeen) return fail(n, "No root element found.");
        break;
      }
      const code = text.charCodeAt(pos);
      if (isHtmlWhitespace(code)) { pos++; continue; }
      if (code === 0x3c) {
        if (text.startsWith("<!--", pos)) {
          const r = scanHtmlComment(pos);
          if (r.ok === false) return r;
          appendChild(doc, r.node);
          continue;
        }
        if (text.startsWith("</", pos)) {
          return fail(pos, "Unexpected end tag outside the root element.");
        }
        if (text.startsWith("<!", pos)) {
          if (isHtmlDoctypeAt(text, pos)) {
            if (rootSeen || seenDoctype) return fail(pos, "Unexpected DOCTYPE declaration.");
            const r = scanHtmlDoctype(pos);
            if (r.ok === false) return r;
            seenDoctype = true;
            appendChild(doc, r.node);
            continue;
          }
          return fail(pos, "Unsupported markup declaration outside the root element.");
        }
        if (text.startsWith("<?", pos)) {
          return fail(pos, "Processing instructions are not allowed in HTML.");
        }
        if (rootSeen) return fail(pos, "Unexpected second root element.");
        if (pos + 1 >= n || !isHtmlAsciiLetter(text.charCodeAt(pos + 1))) {
          return fail(pos, "Expected an element name after \"<\".");
        }
        const tag = scanHtmlStartTag(pos);
        if (tag.ok === false) return tag;
        const node = buildHtmlElement(tag);
        if (tag.selfClosing || HTML_VOID_ELEMENTS.has(tag.name)) {
          node.end = pos;
          node.raw = text.slice(node.start, pos);
          appendChild(doc, node);
          rootSeen = true;
        } else {
          const rawName = tag.name === "script" || tag.name === "style" ? tag.name : null;
          stack.push({ node, rawName });
        }
        continue;
      }
      return fail(pos, "Unexpected character data outside the root element.");
    }
    // Inside an element: raw-text bodies, character data, child elements,
    // comments and end tags in any mixed order.
    const frame = stack[stack.length - 1];
    if (pos >= n) return fail(n, "Unclosed element \"" + frame.node.name + "\".");
    if (frame.rawName !== null) {
      const raw = findHtmlRawTextEnd(pos, frame.rawName);
      if (raw.ok === false) return raw;
      if (raw.bodyEnd > pos) {
        for (let i = pos; i < raw.bodyEnd; i++) {
          if (isForbiddenXmlLiteral(text.charCodeAt(i))) {
            return fail(i, "Forbidden control character in raw text.");
          }
        }
        const lc = lcAt(pos);
        const textNode = xmlNode("text", pos, lc);
        textNode.name = "#text";
        textNode.end = raw.bodyEnd;
        textNode.raw = text.slice(pos, raw.bodyEnd);
        textNode.value = normalizeXmlLineEnds(text.slice(pos, raw.bodyEnd));
        nodeCount++;
        appendChild(frame.node, textNode);
      }
      pos = raw.after;
      closeOpenElement();
      continue;
    }
    const code = text.charCodeAt(pos);
    if (code === 0x3c) {
      if (text.startsWith("<!--", pos)) {
        const r = scanHtmlComment(pos);
        if (r.ok === false) return r;
        appendChild(frame.node, r.node);
        continue;
      }
      if (text.startsWith("</", pos)) {
        const nameStart = pos + 2;
        if (nameStart >= n) return fail(n, "Unexpected end of input in an end tag.");
        if (!isHtmlAsciiLetter(text.charCodeAt(nameStart))) {
          return fail(nameStart, "Expected an element name after \"</\".");
        }
        let nameEnd = nameStart + 1;
        while (nameEnd < n && isHtmlTagNameCode(text.charCodeAt(nameEnd))) nameEnd++;
        const closingName = text.slice(nameStart, nameEnd).toLowerCase();
        if (closingName !== frame.node.name) {
          return fail(nameStart, "Mismatched end tag: expected \"</" + frame.node.name + ">\", found \"</" + closingName + ">\".");
        }
        pos = nameEnd;
        while (pos < n && isHtmlWhitespace(text.charCodeAt(pos))) pos++;
        if (pos >= n) return fail(n, "Unexpected end of input in an end tag.");
        if (text.charCodeAt(pos) !== 0x3e) return fail(pos, "Expected \">\" in the end tag.");
        pos++;
        closeOpenElement();
        continue;
      }
      if (text.startsWith("<!", pos)) {
        return fail(pos, "Unsupported markup declaration inside an element.");
      }
      if (text.startsWith("<?", pos)) {
        return fail(pos, "Processing instructions are not allowed in HTML.");
      }
      if (pos + 1 >= n || !isHtmlAsciiLetter(text.charCodeAt(pos + 1))) {
        return fail(pos, "Unexpected \"<\" in element content.");
      }
      const tag = scanHtmlStartTag(pos);
      if (tag.ok === false) return tag;
      const node = buildHtmlElement(tag);
      if (tag.selfClosing || HTML_VOID_ELEMENTS.has(tag.name)) {
        node.end = pos;
        node.raw = text.slice(node.start, pos);
        appendChild(frame.node, node);
      } else {
        const rawName = tag.name === "script" || tag.name === "style" ? tag.name : null;
        stack.push({ node, rawName });
      }
      continue;
    }
    const textResult = scanHtmlTextRun();
    if (textResult.ok === false) return textResult;
    if (textResult.node !== null) appendChild(frame.node, textResult.node);
  }

  assignXmlPaths(doc);
  return { ok: true, root: doc, hadBom, nodeCount };
}

/**
 * Detect whether `text` looks like JSON, XML or HTML: skip a leading U+FEFF
 * and XML whitespace (space, tab, LF, CR), then return "json" when the next
 * code unit is not "<" (including empty text and JSON scalar roots), "xml"
 * when the text from there begins with "<?", "html" when it begins with a
 * case-insensitive "<!DOCTYPE", whitespace, a case-insensitive "html" and
 * then whitespace or ">", and "xml" otherwise. An initial comment before a
 * doctype is therefore detected as XML.
 *
 * @param {string} text
 * @returns {"json" | "xml" | "html"}
 */
export function detectFormat(text) {
  if (typeof text !== "string") return "json";
  let i = 0;
  if (text.charCodeAt(0) === 0xfeff) i = 1;
  while (i < text.length && isXmlWhitespace(text.charCodeAt(i))) i++;
  if (i >= text.length || text.charCodeAt(i) !== 0x3c) return "json";
  if (text.startsWith("<?", i)) return "xml";
  if (isHtmlDoctypeAt(text, i)) {
    let j = i + 9;
    const afterKeyword = j;
    while (j < text.length && isXmlWhitespace(text.charCodeAt(j))) j++;
    if (j > afterKeyword) {
      const word = "html";
      let k = 0;
      while (k < 4 && j + k < text.length && (text.charCodeAt(j + k) | 0x20) === word.charCodeAt(k)) k++;
      if (k === 4) {
        const after = j + 4;
        if (after < text.length && (isXmlWhitespace(text.charCodeAt(after)) || text.charCodeAt(after) === 0x3e)) {
          return "html";
        }
      }
    }
  }
  return "xml";
}

/**
 * Parse `text` as JSON, XML or HTML. `format` accepts "auto" (default:
 * detect via detectFormat), "json" (parseJson), "xml" (parseXml) or "html"
 * (parseHtml). A successful result adds `format` ("json", "xml" or "html")
 * to the parser's own result; a failed result is `{ ok:false, error, format }`
 * with the attempted format. An unknown format argument fails with an error
 * at offset 0 and carries no format field.
 *
 * @param {string} text
 * @param {"auto" | "json" | "xml" | "html"} [format]
 * @returns {{ ok: true, root: object, hadBom: boolean, nodeCount: number, format: string } |
 *   { ok: false, error: { message: string, offset: number, line: number, column: number }, format?: string }}
 */
export function parseDocument(text, format = "auto") {
  const requested = format === undefined ? "auto" : format;
  const attempted = requested === "auto" ? detectFormat(text) : requested;
  if (attempted === "json") {
    const r = parseJson(text);
    return r.ok
      ? { ok: true, root: r.root, hadBom: r.hadBom, nodeCount: r.nodeCount, format: "json" }
      : { ok: false, error: r.error, format: "json" };
  }
  if (attempted === "xml") {
    const r = parseXml(text);
    return r.ok
      ? { ok: true, root: r.root, hadBom: r.hadBom, nodeCount: r.nodeCount, format: "xml" }
      : { ok: false, error: r.error, format: "xml" };
  }
  if (attempted === "html") {
    const r = parseHtml(text);
    return r.ok
      ? { ok: true, root: r.root, hadBom: r.hadBom, nodeCount: r.nodeCount, format: "html" }
      : { ok: false, error: r.error, format: "html" };
  }
  return { ok: false, error: { message: "Format must be \"auto\", \"json\", \"xml\", or \"html\".", offset: 0, line: 1, column: 1 } };
}

// Assign XML paths over the finished tree (iterative, preorder; deep trees
// included). Elements index their repeated child elements by qualified name
// and their repeated text/cdata/comment/processing-instruction children by
// kind; attributes are unique per element after the parser's checks.
function assignXmlPaths(doc) {
  const stack = [doc];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node.kind === XML_DOC_KIND) {
      let comments = 0;
      let instructions = 0;
      for (const child of node.children) {
        if (child.kind === "comment") comments++;
        else if (child.kind === "processing-instruction") instructions++;
      }
      let commentIndex = 0;
      let instructionIndex = 0;
      for (const child of node.children) {
        if (child.kind === "element") {
          child.path = node.path + "/" + child.name;
          stack.push(child);
        } else if (child.kind === "declaration") {
          child.path = node.path + "/declaration()";
        } else if (child.kind === "doctype") {
          child.path = node.path + "/doctype()";
        } else if (child.kind === "comment") {
          commentIndex++;
          child.path = node.path + "/comment()" + (comments > 1 ? "[" + commentIndex + "]" : "");
        } else if (child.kind === "processing-instruction") {
          instructionIndex++;
          child.path = node.path + "/processing-instruction()" + (instructions > 1 ? "[" + instructionIndex + "]" : "");
        }
      }
    } else if (node.kind === "element") {
      for (const attribute of node.attributes) {
        attribute.path = node.path + "/@" + attribute.key;
      }
      const kids = node.children;
      if (kids.length === 1) {
        const child = kids[0];
        if (child.kind === "element") {
          child.path = node.path + "/" + child.name;
          stack.push(child);
        } else {
          child.path = node.path + "/" + XML_KIND_PATH_NAMES[child.kind];
        }
      } else if (kids.length > 1) {
        const nameCounts = new Map();
        const kindCounts = new Map();
        for (const child of kids) {
          if (child.kind === "element") nameCounts.set(child.name, (nameCounts.get(child.name) || 0) + 1);
          else kindCounts.set(child.kind, (kindCounts.get(child.kind) || 0) + 1);
        }
        const nameNext = new Map();
        const kindNext = new Map();
        for (const child of kids) {
          if (child.kind === "element") {
            const occurrence = (nameNext.get(child.name) || 0) + 1;
            nameNext.set(child.name, occurrence);
            child.path = node.path + "/" + child.name + (nameCounts.get(child.name) > 1 ? "[" + occurrence + "]" : "");
            stack.push(child);
          } else {
            const occurrence = (kindNext.get(child.kind) || 0) + 1;
            kindNext.set(child.kind, occurrence);
            child.path = node.path + "/" + XML_KIND_PATH_NAMES[child.kind] + (kindCounts.get(child.kind) > 1 ? "[" + occurrence + "]" : "");
          }
        }
      }
    }
  }
}

// Parse an XML path (as built by assignXmlPaths) into segments:
// { attribute, name } for attribute segments, { kind, index } for reserved
// kind segments, or { name, index } for element segments; null when
// malformed. Iterative, so very deep paths resolve without overflow.
function parseXmlPath(path) {
  if (typeof path !== "string" || path === "" || path.charCodeAt(0) !== 0x24) return null;
  const segments = [];
  let i = 1;
  const n = path.length;
  while (i < n) {
    if (path.charCodeAt(i) !== 0x2f) return null;
    i++;
    const start = i;
    while (i < n && path.charCodeAt(i) !== 0x2f) i++;
    let token = path.slice(start, i);
    if (token === "") return null;
    let attribute = false;
    if (token.charCodeAt(0) === 0x40) {
      attribute = true;
      token = token.slice(1);
      if (token === "") return null;
    }
    let index = null;
    if (token.charCodeAt(token.length - 1) === 0x5d) {
      const open = token.lastIndexOf("[");
      if (open === -1) return null;
      const digits = token.slice(open + 1, token.length - 1);
      if (!/^[0-9]+$/.test(digits)) return null;
      index = Number(digits);
      token = token.slice(0, open);
      if (token === "") return null;
    }
    if (attribute) {
      if (index !== null) return null;
      segments.push({ attribute: true, name: token });
    } else if (Object.prototype.hasOwnProperty.call(XML_PATH_KIND_SEGMENTS, token)) {
      segments.push({ kind: XML_PATH_KIND_SEGMENTS[token], index });
    } else {
      segments.push({ name: token, index });
    }
  }
  return segments;
}

/**
 * Resolve an exact XML path (see contract item 6) against an XML tree. A
 * segment without an index resolves only when the qualified name or child
 * kind is unique among its siblings; an indexed segment resolves the k-th
 * of at least two such siblings. "$" resolves the tree root; unknown,
 * malformed or out-of-range paths return null.
 *
 * @param {object} doc XML tree root node.
 * @param {string} path
 * @returns {object | null}
 */
function xmlGetNode(doc, path) {
  const segments = parseXmlPath(path);
  if (segments === null) return null;
  let node = doc;
  for (let s = 0; s < segments.length; s++) {
    const segment = segments[s];
    if (segment.attribute) {
      if (node.kind !== "element") return null;
      let found = null;
      for (const a of node.attributes) {
        if (a.key === segment.name) { found = a; break; }
      }
      if (found === null) return null;
      node = found;
      continue;
    }
    if (node.kind !== "element" && node.kind !== XML_DOC_KIND) return null;
    const hits = [];
    for (const child of node.children) {
      if (segment.kind !== undefined) {
        if (child.kind === segment.kind) hits.push(child);
      } else if (child.kind === "element" && child.name === segment.name) {
        hits.push(child);
      }
    }
    if (segment.index === null) {
      if (hits.length !== 1) return null;
      node = hits[0];
    } else {
      if (hits.length < 2 || segment.index < 1 || segment.index > hits.length) return null;
      node = hits[segment.index - 1];
    }
  }
  return node;
}

// Flatten an XML tree into one row per node in preorder: for the root kind
// its children in order; for an element the element row, then its
// attributes (depth + 1), then its children (depth + 1), recursing.
function flattenXmlNodes(doc) {
  const rows = [];
  const stack = [{ node: doc, depth: 0 }];
  while (stack.length > 0) {
    const entry = stack.pop();
    const node = entry.node;
    const isContainer = node.kind === "element" || node.kind === XML_DOC_KIND;
    rows.push({
      path: node.path,
      name: node.name,
      type: node.kind,
      value: isContainer ? "" : node.value,
      depth: entry.depth,
      childCount: node.childCount,
      start: node.start,
      end: node.end,
      line: node.line,
      column: node.column,
      duplicate: node.duplicate,
    });
    if (node.kind === XML_DOC_KIND) {
      for (let k = node.children.length - 1; k >= 0; k--) stack.push({ node: node.children[k], depth: entry.depth + 1 });
    } else if (node.kind === "element") {
      for (let k = node.children.length - 1; k >= 0; k--) stack.push({ node: node.children[k], depth: entry.depth + 1 });
      for (let k = node.attributes.length - 1; k >= 0; k--) stack.push({ node: node.attributes[k], depth: entry.depth + 1 });
    }
  }
  return rows;
}

// Find matching paths over an XML tree in the same preorder as
// flattenXmlNodes. Keys are element and attribute qualified names and a
// processing instruction's target; values belong to non-container kinds
// only (the root kind and elements never match by value).
function findXmlMatches(doc, needle, wantKey, wantValue, caseSensitive) {
  const matches = [];
  const stack = [doc];
  while (stack.length > 0) {
    const node = stack.pop();
    let hit = false;
    if (wantKey && node.key !== null) {
      const key = caseSensitive ? node.key : node.key.toLowerCase();
      if (key.indexOf(needle) !== -1) hit = true;
    }
    if (!hit && wantValue && node.kind !== "element" && node.kind !== XML_DOC_KIND) {
      const value = caseSensitive ? node.value : node.value.toLowerCase();
      if (value.indexOf(needle) !== -1) hit = true;
    }
    if (hit) matches.push(node.path);
    if (node.kind === XML_DOC_KIND) {
      for (let k = node.children.length - 1; k >= 0; k--) stack.push(node.children[k]);
    } else if (node.kind === "element") {
      for (let k = node.children.length - 1; k >= 0; k--) stack.push(node.children[k]);
      for (let k = node.attributes.length - 1; k >= 0; k--) stack.push(node.attributes[k]);
    }
  }
  return matches;
}

// ---------- JSON source-splice tree edits ----------
function jsonEditFailure(message) {
  return { ok: false, error: { message } };
}
function jsonEditTarget(source, path) {
  if (typeof source !== "string") return jsonEditFailure("Input must be a string.");
  const parsed = parseJson(source);
  if (!parsed.ok) return jsonEditFailure("Document is not valid JSON.");
  const node = getNode(parsed.root, path);
  if (!node) return jsonEditFailure("No node at path " + String(path) + ".");
  return { ok: true, root: parsed.root, node };
}
function jsonEditValue(valueText) {
  if (typeof valueText !== "string") return jsonEditFailure("Value must be a JSON value string.");
  const value = valueText.trim();
  if (!value) return jsonEditFailure("Value must be valid JSON.");
  if (!parseJson(value).ok) return jsonEditFailure("Value must be valid JSON.");
  return { ok: true, value };
}
function jsonEditFinish(source) {
  if (!parseJson(source).ok) return jsonEditFailure("Edited source is not valid JSON.");
  return { ok: true, source };
}
export function jsonSetValue(source, path, valueText) {
  const target = jsonEditTarget(source, path);
  if (!target.ok) return target;
  const value = jsonEditValue(valueText);
  if (!value.ok) return value;
  const node = target.node;
  if (typeof node.start !== "number" || typeof node.end !== "number") return jsonEditFailure("Selected node cannot be edited.");
  return jsonEditFinish(source.slice(0, node.start) + value.value + source.slice(node.end));
}
export function jsonRenameKey(source, path, newKey) {
  const target = jsonEditTarget(source, path);
  if (!target.ok) return target;
  if (typeof newKey !== "string") return jsonEditFailure("New key must be a string.");
  const node = target.node;
  if (typeof node.key !== "string" || typeof node.keyStart !== "number" || typeof node.keyEnd !== "number") {
    return jsonEditFailure("Only object member keys can be renamed.");
  }
  return jsonEditFinish(source.slice(0, node.keyStart) + JSON.stringify(newKey) + source.slice(node.keyEnd));
}
export function jsonAddMember(source, path, key, valueText) {
  const target = jsonEditTarget(source, path);
  if (!target.ok) return target;
  if (typeof key !== "string") return jsonEditFailure("Member key must be a string.");
  if (target.node.kind !== "object") return jsonEditFailure("Selected node is not an object.");
  const value = jsonEditValue(valueText);
  if (!value.ok) return value;
  const node = target.node;
  const pos = node.members.length === 0 ? node.start + 1 : node.members[node.members.length - 1].end;
  const text = node.members.length === 0
    ? JSON.stringify(key) + ": " + value.value
    : ", " + JSON.stringify(key) + ": " + value.value;
  return jsonEditFinish(source.slice(0, pos) + text + source.slice(pos));
}
export function jsonAddItem(source, path, index, valueText) {
  const target = jsonEditTarget(source, path);
  if (!target.ok) return target;
  if (target.node.kind !== "array") return jsonEditFailure("Selected node is not an array.");
  if (!Number.isInteger(index) || index < 0 || index > target.node.items.length) {
    return jsonEditFailure("Index must be an integer between 0 and " + target.node.items.length + ".");
  }
  const value = jsonEditValue(valueText);
  if (!value.ok) return value;
  const node = target.node;
  let pos, text;
  if (node.items.length === 0) {
    pos = node.start + 1;
    text = value.value;
  } else if (index === node.items.length) {
    pos = node.items[node.items.length - 1].end;
    text = ", " + value.value;
  } else {
    pos = node.items[index].start;
    text = value.value + ", ";
  }
  return jsonEditFinish(source.slice(0, pos) + text + source.slice(pos));
}
export function jsonRemoveNode(source, path) {
  const target = jsonEditTarget(source, path);
  if (!target.ok) return target;
  if (path === "$") return jsonEditFailure("The root value cannot be removed.");
  const parentInfo = { parent: null, list: null, index: -1 };
  const stack = [target.root];
  while (stack.length > 0 && parentInfo.parent === null) {
    const current = stack.pop();
    if (current.kind === "object") {
      for (let i = 0; i < current.members.length; i++) {
        if (current.members[i].path === path) {
          parentInfo.parent = current;
          parentInfo.list = current.members;
          parentInfo.index = i;
          break;
        }
      }
      if (parentInfo.parent === null) {
        for (let i = current.members.length - 1; i >= 0; i--) stack.push(current.members[i]);
      }
    } else if (current.kind === "array") {
      for (let i = 0; i < current.items.length; i++) {
        if (current.items[i].path === path) {
          parentInfo.parent = current;
          parentInfo.list = current.items;
          parentInfo.index = i;
          break;
        }
      }
      if (parentInfo.parent === null) {
        for (let i = current.items.length - 1; i >= 0; i--) stack.push(current.items[i]);
      }
    }
  }
  if (parentInfo.parent === null || parentInfo.index < 0) return jsonEditFailure("Node has no parent container.");
  const node = parentInfo.list[parentInfo.index];
  const list = parentInfo.list;
  let from, to;
  if (parentInfo.parent.kind === "object") {
    if (list.length === 1) { from = node.keyStart; to = node.end; }
    else if (parentInfo.index < list.length - 1) { from = node.keyStart; to = list[parentInfo.index + 1].keyStart; }
    else { from = list[parentInfo.index - 1].end; to = node.end; }
  } else {
    if (list.length === 1) { from = node.start; to = node.end; }
    else if (parentInfo.index < list.length - 1) { from = node.start; to = list[parentInfo.index + 1].start; }
    else { from = list[parentInfo.index - 1].end; to = node.end; }
  }
  return jsonEditFinish(source.slice(0, from) + source.slice(to));
}

// ---------- XML source-splice tree edits ----------
function xmlEditFailure(message) {
  return { ok: false, error: { message } };
}
function xmlEditFinish(source) {
  if (!parseXml(source).ok) return xmlEditFailure("Edited source is not valid XML.");
  return { ok: true, source };
}
function xmlSplice(source, from, to, replacement) {
  return source.slice(0, from) + replacement + source.slice(to);
}

// Locate a node and its parent by exact path over the parsed XML tree,
// iteratively (an explicit stack, so deep trees never overflow). The
// document root's parent is null; an attribute's parent is its element;
// document and element children's parent is the containing container.
function xmlNodeWithParent(root, path) {
  const stack = [{ node: root, parent: null }];
  while (stack.length > 0) {
    const entry = stack.pop();
    const current = entry.node;
    if (current.path === path) return { node: current, parent: entry.parent };
    if (current.kind === "element") {
      for (let i = current.attributes.length - 1; i >= 0; i--) {
        stack.push({ node: current.attributes[i], parent: current });
      }
    }
    if (current.kind === "element" || current.kind === XML_DOC_KIND) {
      for (let i = current.children.length - 1; i >= 0; i--) {
        stack.push({ node: current.children[i], parent: current });
      }
    }
  }
  return null;
}

function xmlEditTarget(source, path) {
  if (typeof source !== "string") return xmlEditFailure("Input must be a string.");
  const parsed = parseXml(source);
  if (!parsed.ok) return xmlEditFailure("Document is not valid XML.");
  const found = xmlNodeWithParent(parsed.root, path);
  if (!found) return xmlEditFailure("No node at path " + String(path) + ".");
  return { ok: true, node: found.node, parent: found.parent };
}

// Same lexical qualified-name rule as the parser's scanQName: start with an
// ASCII letter, "_", ":" or any code unit >= 0xA0; continue with those plus
// ASCII digits, "." and "-"; at most one colon, never leading or trailing.
function xmlIsQName(name) {
  if (typeof name !== "string" || name.length === 0) return false;
  if (!isXmlNameStartCode(name.charCodeAt(0))) return false;
  let colons = 0;
  for (let i = 0; i < name.length; i++) {
    const code = name.charCodeAt(i);
    if (!isXmlNameCode(code)) return false;
    if (code === 0x3a) colons++;
  }
  if (colons !== 1) return colons === 0;
  // Exactly one colon: it must be interior.
  return name.charCodeAt(0) !== 0x3a && name.charCodeAt(name.length - 1) !== 0x3a;
}

// Attribute value escape: both quote characters are always escaped, tab and
// line breaks become character references, everything else stays literal.
function xmlEscapeAttribute(value) {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === "&") out += "&amp;";
    else if (c === "<") out += "&lt;";
    else if (c === ">") out += "&gt;";
    else if (c === '"') out += "&quot;";
    else if (c === "'") out += "&apos;";
    else if (c === "\t") out += "&#9;";
    else if (c === "\n") out += "&#10;";
    else if (c === "\r") out += "&#13;";
    else out += c;
  }
  return out;
}

// Text escape: escaping every ">" also prevents an accidental "]]>".
function xmlEscapeText(value) {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === "&") out += "&amp;";
    else if (c === "<") out += "&lt;";
    else if (c === ">") out += "&gt;";
    else if (c === "\r") out += "&#13;";
    else out += c;
  }
  return out;
}

export function xmlSetValue(source, path, valueText) {
  const target = xmlEditTarget(source, path);
  if (!target.ok) return target;
  if (typeof valueText !== "string") return xmlEditFailure("Value must be a string.");
  const node = target.node;
  let edited;
  if (node.kind === "attribute") {
    if (typeof node.valueStart !== "number" || typeof node.valueEnd !== "number" ||
        node.valueEnd - node.valueStart < 2) {
      return xmlEditFailure("Selected node cannot be edited.");
    }
    // The opening and closing quotes at valueStart/valueEnd - 1 are left in
    // place, so the attribute's original quote style is preserved.
    edited = xmlSplice(source, node.valueStart + 1, node.valueEnd - 1, xmlEscapeAttribute(valueText));
  } else if (node.kind === "text") {
    edited = xmlSplice(source, node.start, node.end, xmlEscapeText(valueText));
  } else if (node.kind === "cdata") {
    if (valueText.indexOf("]]>") !== -1) {
      return xmlEditFailure('CDATA value must not contain "]]>".');
    }
    edited = xmlSplice(source, node.start + 9, node.end - 3, valueText);
  } else if (node.kind === "comment") {
    if (valueText.indexOf("--") !== -1 || valueText.charCodeAt(valueText.length - 1) === 0x2d) {
      return xmlEditFailure('Comment value must not contain "--" or end with "-".');
    }
    edited = xmlSplice(source, node.start + 4, node.end - 3, valueText);
  } else if (node.kind === "processing-instruction") {
    if (valueText.indexOf("?>") !== -1) {
      return xmlEditFailure('Processing-instruction value must not contain "?>".');
    }
    const replacement = "<?" + node.key + (valueText === "" ? "" : " " + valueText) + "?>";
    edited = xmlSplice(source, node.start, node.end, replacement);
  } else {
    return xmlEditFailure("Only attribute, text, CDATA, comment, and processing-instruction values can be edited.");
  }
  return xmlEditFinish(edited);
}

export function xmlRenameName(source, path, newName) {
  const target = xmlEditTarget(source, path);
  if (!target.ok) return target;
  if (typeof newName !== "string") return xmlEditFailure("New name must be a string.");
  const node = target.node;
  if (node.kind !== "element" && node.kind !== "attribute") {
    return xmlEditFailure("Only element and attribute names can be renamed.");
  }
  if (!xmlIsQName(newName)) return xmlEditFailure("New name must be a valid XML qualified name.");
  let edited;
  if (node.kind === "attribute") {
    if (typeof node.keyStart !== "number" || typeof node.keyEnd !== "number") {
      return xmlEditFailure("Selected node cannot be edited.");
    }
    edited = xmlSplice(source, node.keyStart, node.keyEnd, newName);
  } else {
    const nameStart = node.start + 1;
    const nameEnd = nameStart + node.name.length;
    if (source.slice(nameStart, nameEnd) !== node.name) {
      return xmlEditFailure("Selected element cannot be renamed.");
    }
    if (source.slice(node.end - 2, node.end) === "/>") {
      // Self-closing: only the opening name token is spliced.
      edited = xmlSplice(source, nameStart, nameEnd, newName);
    } else {
      const closeLt = source.lastIndexOf("<", node.end - 1);
      const closeStart = closeLt + 2;
      if (closeLt < 0 || source.slice(closeLt, closeLt + 2) !== "</" ||
          source.slice(closeStart, closeStart + node.name.length) !== node.name) {
        return xmlEditFailure("Selected element cannot be renamed.");
      }
      const closeEnd = closeStart + node.name.length;
      // One splice over both name tokens, preserving every byte between them.
      edited = source.slice(0, nameStart) + newName + source.slice(nameEnd, closeStart) +
        newName + source.slice(closeEnd);
    }
  }
  return xmlEditFinish(edited);
}

export function xmlAddAttribute(source, path, name, valueText) {
  const target = xmlEditTarget(source, path);
  if (!target.ok) return target;
  if (typeof name !== "string") return xmlEditFailure("Attribute name must be a string.");
  if (typeof valueText !== "string") return xmlEditFailure("Value must be a string.");
  const node = target.node;
  if (node.kind !== "element") return xmlEditFailure("Selected node is not an element.");
  if (!xmlIsQName(name)) return xmlEditFailure("Attribute name must be a valid XML qualified name.");
  // Quote-aware scan for the start tag's closing ">": a ">" inside a quoted
  // attribute value never ends the tag.
  let gtIndex = -1;
  let quote = 0;
  for (let i = node.start + 1; i < source.length; i++) {
    const code = source.charCodeAt(i);
    if (quote !== 0) {
      if (code === quote) quote = 0;
      continue;
    }
    if (code === 0x22 || code === 0x27) {
      quote = code;
      continue;
    }
    if (code === 0x3e) {
      gtIndex = i;
      break;
    }
  }
  if (gtIndex < 0) return xmlEditFailure("Selected node cannot be edited.");
  // For a self-closing tag insert before the "/" so the tag stays well formed.
  const at = source.charCodeAt(gtIndex - 1) === 0x2f ? gtIndex - 1 : gtIndex;
  const inserted = " " + name + "=\"" + xmlEscapeAttribute(valueText) + "\"";
  return xmlEditFinish(xmlSplice(source, at, at, inserted));
}

export function xmlRemoveAttribute(source, path) {
  const target = xmlEditTarget(source, path);
  if (!target.ok) return target;
  const node = target.node;
  const parent = target.parent;
  const index = node.kind === "attribute" && parent !== null && parent.kind === "element"
    ? parent.attributes.indexOf(node)
    : -1;
  if (index < 0) {
    return xmlEditFailure("Only attribute nodes can be removed with xmlRemoveAttribute.");
  }
  // Remove from the end of the preceding token (the element name for the
  // first attribute, the previous attribute's closing quote otherwise) so the
  // whitespace between attributes is consumed and all other bytes stay.
  const previousEnd = index === 0
    ? parent.start + 1 + parent.name.length
    : parent.attributes[index - 1].valueEnd;
  return xmlEditFinish(xmlSplice(source, previousEnd, node.valueEnd, ""));
}

export function xmlRemoveNode(source, path) {
  const target = xmlEditTarget(source, path);
  if (!target.ok) return target;
  if (path === "$") return xmlEditFailure("The document root cannot be removed.");
  const node = target.node;
  const parent = target.parent;
  if (node.kind === "attribute") {
    return xmlEditFailure("Attributes are removed with xmlRemoveAttribute.");
  }
  if (node.kind === "element") {
    if (parent === null || parent.kind === XML_DOC_KIND) {
      return xmlEditFailure("The root element cannot be removed.");
    }
    // An element is removable only when it has no child nodes; any child
    // element, text, CDATA, comment, or processing-instruction blocks removal.
    if (node.children.length > 0) {
      return xmlEditFailure("Only elements without children can be removed.");
    }
  } else if (node.kind !== "text" && node.kind !== "cdata" &&
      node.kind !== "comment" && node.kind !== "processing-instruction") {
    return xmlEditFailure("Only elements without children, text, CDATA, comments, and processing instructions can be removed.");
  }
  return xmlEditFinish(xmlSplice(source, node.start, node.end, ""));
}

// ---------- HTML source-splice tree edits ----------
// HTML tree editing follows the same inert source-span model as JSON and
// XML: every edit is an exact splice over the raw source, untouched bytes
// (BOM, line endings, whitespace, attribute order and quote style, entity
// spelling, raw tag/attribute casing) are preserved, and only the edited
// span is canonically re-encoded. HTML markup is only ever data; nothing is
// rendered, executed, fetched, or resolved, and no serializer is used.

function htmlEditFailure(message) {
  return { ok: false, error: { message } };
}
function htmlEditFinish(source) {
  if (!parseHtml(source).ok) return htmlEditFailure("Edited source is not valid HTML.");
  return { ok: true, source };
}

// Locate a node and its parent by exact path over the parsed HTML tree,
// iteratively (an explicit stack, so deep trees never overflow). The HTML
// tree reuses the XML node shape, so the same parent-aware walk applies:
// the document root's parent is null, an attribute's parent is its element,
// and document/element children's parent is the containing container.
function htmlNodeWithParent(root, path) {
  return xmlNodeWithParent(root, path);
}

function htmlEditTarget(source, path) {
  if (typeof source !== "string") return htmlEditFailure("Input must be a string.");
  const parsed = parseHtml(source);
  if (!parsed.ok) return htmlEditFailure("Document is not valid HTML.");
  const found = htmlNodeWithParent(parsed.root, path);
  if (!found) return htmlEditFailure("No node at path " + String(path) + ".");
  return { ok: true, node: found.node, parent: found.parent };
}

// Same lexical tag-name rule as the parser: a leading ASCII letter, then
// ASCII letters, digits, "-", "_" and ":".
function htmlIsTagName(name) {
  if (typeof name !== "string" || name.length === 0) return false;
  if (!isHtmlAsciiLetter(name.charCodeAt(0))) return false;
  for (let i = 1; i < name.length; i++) {
    if (!isHtmlTagNameCode(name.charCodeAt(i))) return false;
  }
  return true;
}

// Same lexical attribute-name rule as the parser: the first code unit is an
// ASCII letter, "_" or ":"; the rest are anything but whitespace, "=",
// "/", ">", "<", "\"", and "'".
function htmlIsAttributeName(name) {
  if (typeof name !== "string" || name.length === 0) return false;
  if (!isHtmlAttributeNameStartCode(name.charCodeAt(0))) return false;
  for (let i = 1; i < name.length; i++) {
    if (!isHtmlAttributeNameCode(name.charCodeAt(i))) return false;
  }
  return true;
}

// True when `value` contains a case-insensitive closing sequence "</" +
// `name` + optional HTML whitespace + ">" — a value that would close the
// enclosing raw-text element early.
function htmlRawTextHasClosingTag(value, name) {
  let search = 0;
  while (true) {
    const lt = value.indexOf("</", search);
    if (lt === -1) return false;
    let k = 0;
    while (k < name.length && lt + 2 + k < value.length &&
        (value.charCodeAt(lt + 2 + k) | 0x20) === name.charCodeAt(k)) k++;
    if (k === name.length) {
      let j = lt + 2 + k;
      while (j < value.length && isHtmlWhitespace(value.charCodeAt(j))) j++;
      if (j < value.length && value.charCodeAt(j) === 0x3e) return true;
    }
    search = lt + 1;
  }
}

export function htmlSetValue(source, path, valueText) {
  const target = htmlEditTarget(source, path);
  if (!target.ok) return target;
  if (typeof valueText !== "string") return htmlEditFailure("Value must be a string.");
  const node = target.node;
  let edited;
  if (node.kind === "attribute") {
    // Quoted iff the value span carries a matching opening/closing quote;
    // only the inner span is spliced, so the delimiter is preserved.
    const quoted = node.valueEnd - node.valueStart >= 2 &&
      (source.charCodeAt(node.valueStart) === 0x22 || source.charCodeAt(node.valueStart) === 0x27) &&
      source.charCodeAt(node.valueEnd - 1) === source.charCodeAt(node.valueStart);
    if (quoted) {
      edited = xmlSplice(source, node.valueStart + 1, node.valueEnd - 1, xmlEscapeAttribute(valueText));
    } else {
      // Unquoted (`c=3`) or valueless (`disabled`): rewrite the exact span
      // from the raw name through the value end as a quoted attribute,
      // keeping the attribute's original source name casing.
      const rawName = source.slice(node.keyStart, node.keyEnd);
      edited = xmlSplice(source, node.keyStart, node.valueEnd,
        rawName + "=\"" + xmlEscapeAttribute(valueText) + "\"");
    }
  } else if (node.kind === "text") {
    const parent = target.parent;
    if (parent !== null && parent.kind === "element" &&
        (parent.name === "script" || parent.name === "style")) {
      if (htmlRawTextHasClosingTag(valueText, parent.name)) {
        return htmlEditFailure("Raw-text value must not contain a closing script or style end tag.");
      }
      // Raw text: literal value, no entity escaping.
      edited = xmlSplice(source, node.start, node.end, valueText);
    } else {
      edited = xmlSplice(source, node.start, node.end, xmlEscapeText(valueText));
    }
  } else if (node.kind === "comment") {
    if (valueText.indexOf("-->") !== -1) {
      return htmlEditFailure('HTML comment value must not contain "-->".');
    }
    // Only the inner span between "<!--" and "-->" is spliced; "--" inside
    // the value and a trailing "-" are allowed in HTML comments.
    edited = xmlSplice(source, node.start + 4, node.end - 3, valueText);
  } else {
    return htmlEditFailure("Only attribute, text, and comment values can be edited in HTML.");
  }
  return htmlEditFinish(edited);
}

export function htmlRenameName(source, path, newName) {
  const target = htmlEditTarget(source, path);
  if (!target.ok) return target;
  if (typeof newName !== "string") return htmlEditFailure("New name must be a string.");
  const node = target.node;
  if (node.kind !== "element" && node.kind !== "attribute") {
    return htmlEditFailure("Only element and attribute names can be renamed.");
  }
  let edited;
  if (node.kind === "attribute") {
    if (!htmlIsAttributeName(newName)) {
      return htmlEditFailure("New name must be a valid HTML attribute name.");
    }
    edited = xmlSplice(source, node.keyStart, node.keyEnd, newName);
  } else {
    if (!htmlIsTagName(newName)) {
      return htmlEditFailure("New name must be a valid HTML tag name.");
    }
    const nameStart = node.start + 1;
    const nameEnd = nameStart + node.name.length;
    if (source.slice(nameStart, nameEnd).toLowerCase() !== node.name) {
      return htmlEditFailure("Selected element cannot be renamed.");
    }
    // Quote-aware scan for the start tag's closing ">": a ">" inside a
    // quoted attribute value never ends the tag.
    let gtIndex = -1;
    let quote = 0;
    for (let i = node.start + 1; i < source.length; i++) {
      const code = source.charCodeAt(i);
      if (quote !== 0) {
        if (code === quote) quote = 0;
        continue;
      }
      if (code === 0x22 || code === 0x27) {
        quote = code;
        continue;
      }
      if (code === 0x3e) {
        gtIndex = i;
        break;
      }
    }
    if (gtIndex < 0) return htmlEditFailure("Selected element cannot be renamed.");
    const selfClosing = source.charCodeAt(gtIndex - 1) === 0x2f;
    if (selfClosing || HTML_VOID_ELEMENTS.has(node.name)) {
      // Void and explicit self-closing elements have no closing tag.
      edited = xmlSplice(source, nameStart, nameEnd, newName);
    } else {
      const closeLt = source.lastIndexOf("</", node.end - 1);
      const closeStart = closeLt + 2;
      if (closeLt < node.start || source.slice(closeLt, closeLt + 2) !== "</" ||
          source.slice(closeStart, closeStart + node.name.length).toLowerCase() !== node.name) {
        return htmlEditFailure("Selected element cannot be renamed.");
      }
      const closeEnd = closeStart + node.name.length;
      let after = closeEnd;
      while (after < source.length && isHtmlWhitespace(source.charCodeAt(after))) after++;
      if (after >= source.length || source.charCodeAt(after) !== 0x3e) {
        return htmlEditFailure("Selected element cannot be renamed.");
      }
      // One splice over both name tokens, preserving every byte between them.
      edited = source.slice(0, nameStart) + newName + source.slice(nameEnd, closeStart) +
        newName + source.slice(closeEnd);
    }
  }
  return htmlEditFinish(edited);
}

export function htmlAddAttribute(source, path, name, valueText) {
  const target = htmlEditTarget(source, path);
  if (!target.ok) return target;
  if (typeof name !== "string") return htmlEditFailure("Attribute name must be a string.");
  if (typeof valueText !== "string") return htmlEditFailure("Value must be a string.");
  const node = target.node;
  if (node.kind !== "element") return htmlEditFailure("Selected node is not an element.");
  if (!htmlIsAttributeName(name)) {
    return htmlEditFailure("Attribute name must be a valid HTML attribute name.");
  }
  // Quote-aware scan for the start tag's closing ">": a ">" inside a quoted
  // attribute value never ends the tag.
  let gtIndex = -1;
  let quote = 0;
  for (let i = node.start + 1; i < source.length; i++) {
    const code = source.charCodeAt(i);
    if (quote !== 0) {
      if (code === quote) quote = 0;
      continue;
    }
    if (code === 0x22 || code === 0x27) {
      quote = code;
      continue;
    }
    if (code === 0x3e) {
      gtIndex = i;
      break;
    }
  }
  if (gtIndex < 0) return htmlEditFailure("Selected node cannot be edited.");
  // For an explicit self-closing tag insert before the "/" so the tag stays
  // well formed; void elements receive the attribute before their ">".
  const at = source.charCodeAt(gtIndex - 1) === 0x2f ? gtIndex - 1 : gtIndex;
  const inserted = " " + name + "=\"" + xmlEscapeAttribute(valueText) + "\"";
  return htmlEditFinish(xmlSplice(source, at, at, inserted));
}

export function htmlRemoveAttribute(source, path) {
  const target = htmlEditTarget(source, path);
  if (!target.ok) return target;
  const node = target.node;
  const parent = target.parent;
  const index = node.kind === "attribute" && parent !== null && parent.kind === "element"
    ? parent.attributes.indexOf(node)
    : -1;
  if (index < 0) {
    return htmlEditFailure("Only attribute nodes can be removed with htmlRemoveAttribute.");
  }
  // Remove from the end of the preceding token (the element name for the
  // first attribute, the previous attribute's value end otherwise) so the
  // whitespace between attributes is consumed and all other bytes stay.
  const previousEnd = index === 0
    ? parent.start + 1 + parent.name.length
    : parent.attributes[index - 1].valueEnd;
  return htmlEditFinish(xmlSplice(source, previousEnd, node.valueEnd, ""));
}

export function htmlRemoveNode(source, path) {
  const target = htmlEditTarget(source, path);
  if (!target.ok) return target;
  if (path === "$") return htmlEditFailure("The document root cannot be removed.");
  const node = target.node;
  const parent = target.parent;
  if (node.kind === "attribute") {
    return htmlEditFailure("Attributes are removed with htmlRemoveAttribute.");
  }
  if (node.kind === "element") {
    if (parent === null || parent.kind === XML_DOC_KIND) {
      return htmlEditFailure("The root element cannot be removed.");
    }
    // An element is removable only when it has no child nodes; any child
    // element, text, or comment blocks removal. Void, explicit
    // self-closing, and empty paired elements all have zero children.
    if (node.children.length > 0) {
      return htmlEditFailure("Only elements without children can be removed.");
    }
  } else if (node.kind !== "text" && node.kind !== "comment") {
    return htmlEditFailure("Only elements without children, text, and comments can be removed.");
  }
  return htmlEditFinish(xmlSplice(source, node.start, node.end, ""));
}

// ---------- canonical serializers (explicit normalization, not splices) ----------
//
// These serializers rebuild deterministic canonical source from the parsed
// tree. They are never used by the source-splice tree edits above, which
// remain the lossless editing mechanism; serialization is an explicit
// canonical normalization and is not a lossless round-trip. Output is
// BOM-free, LF-only, and ends with exactly one trailing newline. They never
// fetch, render, execute, or save anything.

const SERIALIZER_WS_TEXT_RE = /^[ \t\n\r]*$/;

function serializerIndent(level) {
  return "  ".repeat(level);
}

function jsonValueText(node, level) {
  if (node.kind === "object") {
    if (node.members.length === 0) return "{}";
    const lines = node.members.map((m) =>
      serializerIndent(level + 1) + JSON.stringify(m.key) + ": " + jsonValueText(m, level + 1));
    return "{\n" + lines.join(",\n") + "\n" + serializerIndent(level) + "}";
  }
  if (node.kind === "array") {
    if (node.items.length === 0) return "[]";
    const lines = node.items.map((item) =>
      serializerIndent(level + 1) + jsonValueText(item, level + 1));
    return "[\n" + lines.join(",\n") + "\n" + serializerIndent(level) + "]";
  }
  if (node.kind === "string") return JSON.stringify(node.value);
  return node.raw;
}

export function serializeJson(source) {
  if (typeof source !== "string") {
    return { ok: false, error: { message: "Input must be a string." } };
  }
  const parsed = parseJson(source);
  if (!parsed.ok) return { ok: false, error: { message: "Document is not valid JSON." } };
  return { ok: true, text: jsonValueText(parsed.root, 0) + "\n" };
}

function serializerElementOpen(node) {
  let out = "<" + node.name;
  for (const a of node.attributes) {
    out += " " + a.key + "=\"" + xmlEscapeAttribute(a.value) + "\"";
  }
  return out;
}

function serializerValueSuffix(value) {
  return value ? " " + value : "";
}

function serializeXmlNode(node, level, inline) {
  if (node.kind === "element") {
    const open = serializerElementOpen(node);
    const children = node.children;
    if (children.length === 0) return open + "/>";
    const structural = children.some((c) =>
      c.kind === "element" || c.kind === "comment" || c.kind === "processing-instruction");
    const significant = children.some((c) =>
      (c.kind === "text" && !SERIALIZER_WS_TEXT_RE.test(c.value)) || c.kind === "cdata");
    const anyText = children.some((c) => c.kind === "text" || c.kind === "cdata");
    if (inline || significant || (!structural && anyText)) {
      return open + ">" + children.map((c) => serializeXmlNode(c, level, true)).join("") +
        "</" + node.name + ">";
    }
    const kept = children.filter((c) => !(c.kind === "text" && SERIALIZER_WS_TEXT_RE.test(c.value)));
    if (kept.length === 0) return open + "/>";
    return open + ">\n" +
      kept.map((c) => serializerIndent(level + 1) + serializeXmlNode(c, level + 1, false)).join("\n") +
      "\n" + serializerIndent(level) + "</" + node.name + ">";
  }
  if (node.kind === "text") return xmlEscapeText(node.value);
  if (node.kind === "cdata") return "<![CDATA[" + node.value + "]]>";
  if (node.kind === "comment") return "<!--" + node.value + "-->";
  if (node.kind === "processing-instruction") {
    return "<?" + node.key + serializerValueSuffix(node.value) + "?>";
  }
  if (node.kind === "declaration") return "<?xml" + serializerValueSuffix(node.value) + "?>";
  if (node.kind === "doctype") return "<!DOCTYPE" + serializerValueSuffix(node.value) + ">";
  return "";
}

export function serializeXml(source) {
  if (typeof source !== "string") {
    return { ok: false, error: { message: "Input must be a string." } };
  }
  const parsed = parseXml(source);
  if (!parsed.ok) return { ok: false, error: { message: "Document is not valid XML." } };
  return { ok: true, text: parsed.root.children.map((c) => serializeXmlNode(c, 0, false)).join("\n") + "\n" };
}

function serializeHtmlNode(node, level, inline) {
  if (node.kind === "element") {
    const open = serializerElementOpen(node);
    if (HTML_VOID_ELEMENTS.has(node.name)) return open + ">";
    if (node.name === "script" || node.name === "style") {
      // Raw-text bodies stay literal: no escaping, no added whitespace.
      return open + ">" +
        node.children.map((c) => (c.kind === "text" ? c.value : "")).join("") +
        "</" + node.name + ">";
    }
    const children = node.children;
    if (children.length === 0) return open + "></" + node.name + ">";
    const structural = children.some((c) => c.kind === "element" || c.kind === "comment");
    const significant = children.some((c) =>
      c.kind === "text" && !SERIALIZER_WS_TEXT_RE.test(c.value));
    const anyText = children.some((c) => c.kind === "text");
    if (inline || significant || (!structural && anyText)) {
      return open + ">" + children.map((c) => serializeHtmlNode(c, level, true)).join("") +
        "</" + node.name + ">";
    }
    const kept = children.filter((c) => !(c.kind === "text" && SERIALIZER_WS_TEXT_RE.test(c.value)));
    if (kept.length === 0) return open + "></" + node.name + ">";
    return open + ">\n" +
      kept.map((c) => serializerIndent(level + 1) + serializeHtmlNode(c, level + 1, false)).join("\n") +
      "\n" + serializerIndent(level) + "</" + node.name + ">";
  }
  if (node.kind === "text") return xmlEscapeText(node.value);
  if (node.kind === "comment") return "<!--" + node.value + "-->";
  if (node.kind === "doctype") return "<!DOCTYPE" + serializerValueSuffix(node.value) + ">";
  return "";
}

export function serializeHtml(source) {
  if (typeof source !== "string") {
    return { ok: false, error: { message: "Input must be a string." } };
  }
  const parsed = parseHtml(source);
  if (!parsed.ok) return { ok: false, error: { message: "Document is not valid HTML." } };
  return { ok: true, text: parsed.root.children.map((c) => serializeHtmlNode(c, 0, false)).join("\n") + "\n" };
}

// ---------- JSON Schema validation (local subset, read-only inspection) ----------
//
// validateJsonSchema inspects a parsed JSON instance against a local JSON
// Schema text restricted to a defined subset. It is pure: no DOM, no
// imports, no network, no storage, and no mutation of the instance or the
// schema. The schema is prechecked (compiled) in full first — including
// absent branches, definitions, and reference targets — so unsupported
// keywords, malformed keyword values, invalid patterns, and remote,
// unresolved, or recursive local references fail closed before any
// instance validation runs. Only local `#` / `#/...` JSON Pointer
// references are supported and recursive reference cycles are rejected.

const SCHEMA_ANNOTATION_KEYWORDS = new Set([
  "$schema", "$id", "$comment", "title", "description", "default", "examples",
  "readOnly", "writeOnly", "deprecated",
]);
const SCHEMA_DEFINITIONS_KEYWORDS = new Set(["$defs", "definitions"]);
const SCHEMA_CONSTRAINT_KEYWORDS = new Set([
  "$ref", "type", "const", "enum", "minimum", "maximum", "exclusiveMinimum",
  "exclusiveMaximum", "minLength", "maxLength", "pattern", "items", "minItems",
  "maxItems", "properties", "required", "additionalProperties", "allOf",
  "anyOf", "oneOf", "not",
]);
const SCHEMA_TYPE_NAMES = new Set([
  "null", "boolean", "number", "integer", "string", "array", "object",
]);

function schemaFailure(message) {
  return { ok: false, error: { message } };
}

function isPlainJsonObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBooleanOrSchema(value) {
  return value === true || value === false || isPlainJsonObject(value);
}

function hasOwnKey(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

// Marker for instance objects with duplicate member keys: they can never be
// deeply equal to any schema const/enum value, which is a plain JSON value.
class SchemaDuplicateKeyObject {}

// Build the plain JSON value of an instance node for const/enum deep
// equality. Numbers convert with Number(raw) (double precision); objects
// with duplicate member keys become a marker that never compares equal.
function schemaInstanceValue(node) {
  if (node.kind === "object") {
    const out = {};
    let duplicated = false;
    for (const member of node.members) {
      if (hasOwnKey(out, member.key)) duplicated = true;
      out[member.key] = schemaInstanceValue(member);
    }
    if (duplicated) return new SchemaDuplicateKeyObject();
    return out;
  }
  if (node.kind === "array") return node.items.map(schemaInstanceValue);
  if (node.kind === "string") return node.value;
  if (node.kind === "number") return Number(node.raw);
  if (node.kind === "boolean") return node.value === "true";
  return null;
}

// Deep JSON equality: null/boolean/number/string by strict identity after
// conversion, arrays element-wise, plain objects by key count and members.
function schemaDeepEqual(a, b) {
  if (a instanceof SchemaDuplicateKeyObject || b instanceof SchemaDuplicateKeyObject) return false;
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!schemaDeepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!hasOwnKey(b, key) || !schemaDeepEqual(a[key], b[key])) return false;
  }
  return true;
}

// Decode one JSON Pointer reference token: "~1" escapes "/" and "~0" "~".
function schemaDecodePointerToken(token) {
  return token.split("~1").join("/").split("~0").join("~");
}

// Resolve a local pointer ("", or "/a/b" with tokens decoded) against the
// schema root; traversal goes through plain objects only and the final
// target must be a boolean or plain object (a schema).
function resolveSchemaPointer(root, pointer) {
  let target = root;
  if (pointer !== "") {
    const tokens = pointer.slice(1).split("/");
    for (const token of tokens) {
      if (!isPlainJsonObject(target)) return { ok: false };
      const key = schemaDecodePointerToken(token);
      if (!hasOwnKey(target, key)) return { ok: false };
      target = target[key];
    }
  }
  if (!isBooleanOrSchema(target)) return { ok: false };
  return { ok: true, target };
}

// Precheck (compile) one schema value. `chain` holds the pointers of the
// schemas currently entered through `$ref` resolution, so a reference that
// resolves to an active pointer is a rejected cycle. Every reachable
// subschema is compiled, including definitions and absent branches.
function compileSchema(schema, chain, root) {
  for (const key of Object.keys(schema)) {
    const value = schema[key];
    if (!SCHEMA_ANNOTATION_KEYWORDS.has(key) &&
        !SCHEMA_DEFINITIONS_KEYWORDS.has(key) &&
        !SCHEMA_CONSTRAINT_KEYWORDS.has(key)) {
      return schemaFailure("Unsupported schema keyword: " + key + ".");
    }
    if (SCHEMA_ANNOTATION_KEYWORDS.has(key)) continue;
    if (key === "$defs" || key === "definitions") {
      if (!isPlainJsonObject(value)) return schemaFailure("Invalid schema keyword: " + key + ".");
      for (const name of Object.keys(value)) {
        const definition = value[name];
        if (!isBooleanOrSchema(definition)) {
          return schemaFailure("Invalid schema keyword: " + key + ".");
        }
        const result = compileSchema(definition, chain, root);
        if (!result.ok) return result;
      }
      continue;
    }
    if (key === "$ref") {
      if (typeof value !== "string") return schemaFailure("Invalid schema keyword: $ref.");
      if (value !== "#" && !value.startsWith("#/")) {
        return schemaFailure("Only local #/ schema references are supported.");
      }
      const pointer = value === "#" ? "" : value.slice(1);
      if (chain.indexOf(pointer) !== -1) {
        return schemaFailure("Recursive schema references are not supported.");
      }
      const resolved = resolveSchemaPointer(root, pointer);
      if (!resolved.ok) return schemaFailure("Unresolved schema reference: " + value + ".");
      const result = compileSchema(resolved.target, chain.concat([pointer]), root);
      if (!result.ok) return result;
      continue;
    }
    if (key === "type") {
      if (typeof value === "string") {
        if (!SCHEMA_TYPE_NAMES.has(value)) {
          return schemaFailure("Unsupported schema type: " + value + ".");
        }
      } else if (Array.isArray(value)) {
        if (value.length === 0) return schemaFailure("Invalid schema keyword: type.");
        for (const name of value) {
          if (typeof name !== "string") return schemaFailure("Invalid schema keyword: type.");
          if (!SCHEMA_TYPE_NAMES.has(name)) {
            return schemaFailure("Unsupported schema type: " + name + ".");
          }
        }
      } else {
        return schemaFailure("Invalid schema keyword: type.");
      }
      continue;
    }
    if (key === "enum") {
      if (!Array.isArray(value) || value.length === 0) {
        return schemaFailure("Invalid schema keyword: enum.");
      }
      continue;
    }
    if (key === "minimum" || key === "maximum" || key === "exclusiveMinimum" ||
        key === "exclusiveMaximum") {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return schemaFailure("Invalid schema keyword: " + key + ".");
      }
      continue;
    }
    if (key === "minLength" || key === "maxLength" || key === "minItems" ||
        key === "maxItems") {
      if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
        return schemaFailure("Invalid schema keyword: " + key + ".");
      }
      continue;
    }
    if (key === "pattern") {
      if (typeof value !== "string") return schemaFailure("Invalid schema keyword: pattern.");
      try {
        new RegExp(value);
      } catch (error) {
        return schemaFailure("Invalid schema pattern: " + value + ".");
      }
      continue;
    }
    if (key === "items") {
      if (!isBooleanOrSchema(value)) return schemaFailure("Invalid schema keyword: items.");
      if (isPlainJsonObject(value)) {
        const result = compileSchema(value, chain, root);
        if (!result.ok) return result;
      }
      continue;
    }
    if (key === "properties") {
      if (!isPlainJsonObject(value)) return schemaFailure("Invalid schema keyword: properties.");
      for (const name of Object.keys(value)) {
        const property = value[name];
        if (!isBooleanOrSchema(property)) {
          return schemaFailure("Invalid schema keyword: properties.");
        }
        const result = compileSchema(property, chain, root);
        if (!result.ok) return result;
      }
      continue;
    }
    if (key === "required") {
      if (!Array.isArray(value)) return schemaFailure("Invalid schema keyword: required.");
      for (const name of value) {
        if (typeof name !== "string") return schemaFailure("Invalid schema keyword: required.");
      }
      continue;
    }
    if (key === "additionalProperties") {
      if (!isBooleanOrSchema(value)) {
        return schemaFailure("Invalid schema keyword: additionalProperties.");
      }
      if (isPlainJsonObject(value)) {
        const result = compileSchema(value, chain, root);
        if (!result.ok) return result;
      }
      continue;
    }
    if (key === "allOf" || key === "anyOf" || key === "oneOf") {
      if (!Array.isArray(value) || value.length === 0) {
        return schemaFailure("Invalid schema keyword: " + key + ".");
      }
      for (const sub of value) {
        if (!isBooleanOrSchema(sub)) return schemaFailure("Invalid schema keyword: " + key + ".");
        const result = compileSchema(sub, chain, root);
        if (!result.ok) return result;
      }
      continue;
    }
    if (key === "not") {
      if (!isBooleanOrSchema(value)) return schemaFailure("Invalid schema keyword: not.");
      const result = compileSchema(value, chain, root);
      if (!result.ok) return result;
      continue;
    }
  }
  return { ok: true };
}

function schemaAddIssue(issues, node, keyword, message) {
  issues.push({
    path: node.path,
    line: node.line,
    column: node.column,
    keyword,
    message,
  });
}

function schemaTypeMatches(node, typeName) {
  if (typeName === "integer") {
    return node.kind === "number" && Number.isInteger(Number(node.raw));
  }
  if (typeName === "number") return node.kind === "number";
  return node.kind === typeName;
}

// Apply one `type` keyword to the instance node itself: when no listed
// type matches, add exactly one `type` issue at this node (the message
// lists the expected types joined by " | " and the node's kind) and stop
// evaluating this schema for this node. Container children are never
// inspected here; `properties`/`items` handle them.
function schemaApplyType(issues, node, expected) {
  const list = Array.isArray(expected) ? expected : [expected];
  if (list.some((name) => schemaTypeMatches(node, name))) return true;
  const expectedText = list.join(" | ");
  schemaAddIssue(issues, node, "type",
    "Expected type " + expectedText + " but found " + node.kind + ".");
  return false;
}

// Validate one instance node against one schema, appending issues in the
// documented deterministic order. A `type` mismatch stops evaluation of
// this schema for this node (no cascading issues); a `$ref` applies only
// the referenced schema (siblings stay syntax-checked but ignored).
function schemaValidateNode(node, schema, issues, root) {
  if (schema === true) return;
  if (schema === false) {
    schemaAddIssue(issues, node, "false", "Value is rejected by the false schema.");
    return;
  }
  if (hasOwnKey(schema, "$ref")) {
    const pointer = schema.$ref === "#" ? "" : schema.$ref.slice(1);
    const resolved = resolveSchemaPointer(root, pointer);
    if (resolved.ok) schemaValidateNode(node, resolved.target, issues, root);
    return;
  }
  if (hasOwnKey(schema, "type")) {
    if (!schemaApplyType(issues, node, schema.type)) return;
  }
  if (hasOwnKey(schema, "const") && !schemaDeepEqual(schemaInstanceValue(node), schema.const)) {
    schemaAddIssue(issues, node, "const", "Value does not equal the const value.");
  }
  if (hasOwnKey(schema, "enum")) {
    const instanceValue = schemaInstanceValue(node);
    let matched = false;
    for (const candidate of schema.enum) {
      if (schemaDeepEqual(instanceValue, candidate)) {
        matched = true;
        break;
      }
    }
    if (!matched) {
      schemaAddIssue(issues, node, "enum", "Value is not one of the allowed enum values.");
    }
  }
  if (node.kind === "number") {
    const number = Number(node.raw);
    if (hasOwnKey(schema, "minimum") && !(number >= schema.minimum)) {
      schemaAddIssue(issues, node, "minimum", "Value must be >= " + schema.minimum + ".");
    }
    if (hasOwnKey(schema, "maximum") && !(number <= schema.maximum)) {
      schemaAddIssue(issues, node, "maximum", "Value must be <= " + schema.maximum + ".");
    }
    if (hasOwnKey(schema, "exclusiveMinimum") && !(number > schema.exclusiveMinimum)) {
      schemaAddIssue(issues, node, "exclusiveMinimum",
        "Value must be > " + schema.exclusiveMinimum + ".");
    }
    if (hasOwnKey(schema, "exclusiveMaximum") && !(number < schema.exclusiveMaximum)) {
      schemaAddIssue(issues, node, "exclusiveMaximum",
        "Value must be < " + schema.exclusiveMaximum + ".");
    }
  }
  if (node.kind === "string") {
    const length = Array.from(node.value).length;
    if (hasOwnKey(schema, "minLength") && length < schema.minLength) {
      schemaAddIssue(issues, node, "minLength",
        "String length must be >= " + schema.minLength + ".");
    }
    if (hasOwnKey(schema, "maxLength") && length > schema.maxLength) {
      schemaAddIssue(issues, node, "maxLength",
        "String length must be <= " + schema.maxLength + ".");
    }
    if (hasOwnKey(schema, "pattern")) {
      let regex = null;
      try {
        regex = new RegExp(schema.pattern);
      } catch (error) {
        regex = null;
      }
      if (regex !== null && !regex.test(node.value)) {
        schemaAddIssue(issues, node, "pattern",
          "String does not match pattern \"" + schema.pattern + "\".");
      }
    }
  }
  if (node.kind === "array") {
    if (hasOwnKey(schema, "minItems") && node.items.length < schema.minItems) {
      schemaAddIssue(issues, node, "minItems",
        "Array must contain at least " + schema.minItems + " items.");
    }
    if (hasOwnKey(schema, "maxItems") && node.items.length > schema.maxItems) {
      schemaAddIssue(issues, node, "maxItems",
        "Array must contain at most " + schema.maxItems + " items.");
    }
    if (hasOwnKey(schema, "items")) {
      for (const item of node.items) {
        schemaValidateNode(item, schema.items, issues, root);
      }
    }
  }
  if (node.kind === "object") {
    const hasProperties = hasOwnKey(schema, "properties");
    const hasAdditional = hasOwnKey(schema, "additionalProperties");
    for (const member of node.members) {
      if (hasProperties && hasOwnKey(schema.properties, member.key)) {
        schemaValidateNode(member, schema.properties[member.key], issues, root);
      } else if (hasAdditional && schema.additionalProperties === false) {
        schemaAddIssue(issues, member, "additionalProperties",
          "Additional property \"" + member.key + "\" is not allowed.");
      } else if (hasAdditional && schema.additionalProperties !== true) {
        schemaValidateNode(member, schema.additionalProperties, issues, root);
      }
    }
    if (hasOwnKey(schema, "required")) {
      for (const name of schema.required) {
        let present = false;
        for (const member of node.members) {
          if (member.key === name) {
            present = true;
            break;
          }
        }
        if (!present) {
          schemaAddIssue(issues, node, "required",
            "Missing required property \"" + name + "\".");
        }
      }
    }
  }
  if (hasOwnKey(schema, "allOf")) {
    for (const sub of schema.allOf) schemaValidateNode(node, sub, issues, root);
  }
  if (hasOwnKey(schema, "anyOf")) {
    let matched = false;
    for (const sub of schema.anyOf) {
      const subIssues = [];
      schemaValidateNode(node, sub, subIssues, root);
      if (subIssues.length === 0) {
        matched = true;
        break;
      }
    }
    if (!matched) {
      schemaAddIssue(issues, node, "anyOf", "Value does not match any schema in anyOf.");
    }
  }
  if (hasOwnKey(schema, "oneOf")) {
    let matches = 0;
    for (const sub of schema.oneOf) {
      const subIssues = [];
      schemaValidateNode(node, sub, subIssues, root);
      if (subIssues.length === 0) matches++;
    }
    if (matches !== 1) {
      schemaAddIssue(issues, node, "oneOf", "Value must match exactly one schema in oneOf.");
    }
  }
  if (hasOwnKey(schema, "not")) {
    const subIssues = [];
    schemaValidateNode(node, schema.not, subIssues, root);
    if (subIssues.length === 0) {
      schemaAddIssue(issues, node, "not", "Value must not match the not schema.");
    }
  }
}

/**
 * Validate a JSON document against a local JSON Schema (restricted subset).
 *
 * Pure inspection: nothing is fetched, executed, stored, or mutated. The
 * schema must be local JSON text; only `#` / `#/...` JSON Pointer `$ref`
 * references are supported and reference cycles are rejected. On success
 * the result carries `valid` and the deterministic issue list, where every
 * issue is `{ path, line, column, keyword, message }` taken from the parsed
 * instance node (for `required`, the containing object node; otherwise the
 * offending value node).
 *
 * @param {string} source Exact JSON document text.
 * @param {string} schemaText Exact JSON Schema text.
 * @returns {{ ok: true, valid: boolean, issues: Array } |
 *   { ok: false, error: { message: string } }}
 */
export function validateJsonSchema(source, schemaText) {
  if (typeof source !== "string") return schemaFailure("Input must be a string.");
  if (typeof schemaText !== "string") return schemaFailure("Schema must be a string.");
  const parsed = parseJson(source);
  if (!parsed.ok) return schemaFailure("Document is not valid JSON.");
  const schemaCheck = parseJson(schemaText);
  if (!schemaCheck.ok) return schemaFailure("Schema is not valid JSON.");
  let root;
  try {
    root = JSON.parse(schemaText);
  } catch (error) {
    return schemaFailure("Schema is not valid JSON.");
  }
  if (!isBooleanOrSchema(root)) {
    return schemaFailure("Schema must be a JSON object or boolean.");
  }
  const compiled = compileSchema(root, [], root);
  if (!compiled.ok) return compiled;
  const issues = [];
  schemaValidateNode(parsed.root, root, issues, root);
  return { ok: true, valid: issues.length === 0, issues };
}

// ---------- XML Schema (XSD) validation (local subset, read-only inspection) ----------
//
// validateXmlSchema inspects a parsed XML instance against a local XML
// Schema (XSD) subset. It is pure: no DOM, no imports, no network, no
// storage, and no mutation of the instance or the schema. The schema is
// prechecked (compiled) in full first — structure, attributes, duplicates,
// named types including unused ones, type resolution, reference cycles and
// facets — so any unsupported or malformed construct fails closed with a
// schema error before instance validation runs. The supported subset:
// xs:schema with targetNamespace/elementFormDefault/attributeFormDefault,
// global and local element declarations, named and inline simple/complex
// types, sequence/choice particles with minOccurs/maxOccurs, attribute use
// optional/required/prohibited, the string/integer/decimal/boolean builtin
// lexical types, and length/minLength/maxLength/pattern/enumeration plus
// numeric bound facets over derived restriction chains. No DTD, no remote
// imports or includes, no fetches; schema element names are resolved with
// the schema document's own namespace declarations.

const XMLSCHEMA_NAMESPACE_URI = "http://www.w3.org/2001/XMLSchema";
const XSD_BUILTIN_NAMES = new Set(["string", "integer", "decimal", "boolean"]);
const XSD_FACET_NAMES = new Set([
  "length", "minLength", "maxLength", "pattern", "enumeration",
  "minInclusive", "maxInclusive", "minExclusive", "maxExclusive",
]);
const XSD_FACET_EVALUATION_ORDER = [
  "length", "minLength", "maxLength", "pattern", "enumeration",
  "minInclusive", "maxInclusive", "minExclusive", "maxExclusive",
];
const XSD_NON_WHITESPACE_RE = /[^ \t\r\n]/;
const XSD_WHITESPACE_ONLY_RE = /^[ \t\r\n]*$/;
const XSD_NON_NEGATIVE_INTEGER_RE = /^\d+$/;
const XSD_INTEGER_LEXICAL_RE = /^[+-]?\d+$/;
const XSD_DECIMAL_LEXICAL_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const XSD_BOOLEAN_LEXICAL_RE = /^(?:true|false|1|0)$/;

const XSD_BUILTIN_TYPES = {
  string: { simple: true, primitive: "string", chain: [] },
  integer: { simple: true, primitive: "integer", chain: [] },
  decimal: { simple: true, primitive: "decimal", chain: [] },
  boolean: { simple: true, primitive: "boolean", chain: [] },
};

class XsdSchemaError extends Error {}

function xsdFailure(message) {
  return { ok: false, error: { message } };
}

function xsdFail(message) {
  throw new XsdSchemaError(message);
}

function xsdElementKids(node) {
  return node.children.filter((kid) => kid.kind === "element");
}

// Non-whitespace text or CDATA content is never allowed inside a schema
// element; comments and processing instructions are ignored.
function xsdCheckNoText(node) {
  for (const kid of node.children) {
    if ((kid.kind === "text" || kid.kind === "cdata") && !XSD_WHITESPACE_ONLY_RE.test(kid.value)) {
      xsdFail("Invalid schema text.");
    }
  }
}

// Schema attributes are unprefixed only; xmlns declarations are ignored and
// any other prefixed attribute is unsupported.
function xsdCheckAttributeNamespace(attribute) {
  if (attribute.prefix !== null) {
    xsdFail("Unsupported schema attribute: " + attribute.key + ".");
  }
}

// One schema element's namespace declarations over the enclosing scope.
// Only prefixed declarations matter: attribute-value QNames never take the
// default namespace, and unprefixed names are builtin or local references.
function xsdChildScope(parent, node) {
  let declares = false;
  for (const attribute of node.attributes) {
    if (attribute.prefix === "xmlns") {
      declares = true;
      break;
    }
  }
  if (!declares) return parent;
  const scope = new Map(parent);
  for (const attribute of node.attributes) {
    if (attribute.prefix === "xmlns") scope.set(attribute.localName, attribute.value);
  }
  return scope;
}

// Classify one type reference value: a builtin written unprefixed or with a
// prefix bound to the XSD namespace, or an unprefixed named-type reference.
// Any other shape (unknown prefix, other XSD names) is unsupported.
function xsdTypeReference(value, scope) {
  const colon = value.indexOf(":");
  if (colon === -1) {
    if (XSD_BUILTIN_NAMES.has(value)) return { builtin: value };
    return { named: value };
  }
  const local = value.slice(colon + 1);
  if (scope.get(value.slice(0, colon)) === XMLSCHEMA_NAMESPACE_URI && XSD_BUILTIN_NAMES.has(local)) {
    return { builtin: local };
  }
  return null;
}

// Resolve one type/base attribute value: empty values are malformed
// attribute values, unsupported shapes are unsupported types, builtins
// resolve immediately, and named references defer to the resolution pass.
function xsdTypeRefFromAttribute(value, scope, attributeName) {
  if (value === "") xsdFail("Invalid schema attribute: " + attributeName + ".");
  const reference = xsdTypeReference(value, scope);
  if (reference === null) xsdFail("Unsupported schema type: " + value + ".");
  if (reference.builtin !== undefined) return XSD_BUILTIN_TYPES[reference.builtin];
  return { named: reference.named };
}

// NCName-shaped attribute value: XML name characters with no colon.
function xsdIsName(value) {
  if (typeof value !== "string" || value.length === 0) return false;
  if (!isXmlNameStartCode(value.charCodeAt(0))) return false;
  for (let i = 1; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (!isXmlNameCode(code)) return false;
    if (code === 0x3a) return false;
  }
  return true;
}

// Shared element tail: no text, only an inline simpleType/complexType child,
// and exactly one of a type attribute or an inline type. Returns the type
// reference (builtin and inline types resolved, named ones deferred).
function xsdCompileElementType(node, parentScope, compiled, hasType, typeRef) {
  xsdCheckNoText(node);
  const kids = xsdElementKids(node);
  for (const kid of kids) {
    if (kid.namespaceUri !== XMLSCHEMA_NAMESPACE_URI ||
        (kid.localName !== "simpleType" && kid.localName !== "complexType")) {
      xsdFail("Unsupported schema element: " + kid.localName + ".");
    }
  }
  if (kids.length > 1 || (kids.length === 1 && hasType)) {
    xsdFail("Invalid schema element: element.");
  }
  if (kids.length === 1) {
    return kids[0].localName === "simpleType"
      ? xsdCompileInlineSimpleType(kids[0], parentScope, compiled)
      : xsdCompileInlineComplexType(kids[0], parentScope, compiled);
  }
  if (!hasType) xsdFail("Invalid schema element: element.");
  return typeRef;
}

function xsdCompileGlobalElement(node, parentScope, compiled) {
  const scope = xsdChildScope(parentScope, node);
  let name = null;
  let hasType = false;
  let typeRef = null;
  for (const attribute of node.attributes) {
    if (attribute.isNamespaceDeclaration) continue;
    xsdCheckAttributeNamespace(attribute);
    if (attribute.localName === "name") {
      if (!xsdIsName(attribute.value)) xsdFail("Invalid schema attribute: name.");
      name = attribute.value;
    } else if (attribute.localName === "type") {
      typeRef = xsdTypeRefFromAttribute(attribute.value, scope, "type");
      hasType = true;
    } else {
      xsdFail("Unsupported schema attribute: " + attribute.key + ".");
    }
  }
  if (name === null) xsdFail("Invalid schema element: element.");
  if (compiled.elementNames.has(name)) xsdFail("Duplicate schema element: " + name + ".");
  compiled.elementNames.add(name);
  const type = xsdCompileElementType(node, scope, compiled, hasType, typeRef);
  const compiledElement = {
    name,
    namespace: compiled.settings.targetNamespace,
    type,
  };
  if (type !== null && type.named !== undefined) {
    compiled.refTasks.push({ kind: "element-type", holder: compiledElement, property: "type", name: type.named });
  }
  compiled.globalElements.push(compiledElement);
  return compiledElement;
}

function xsdCompileLocalElement(node, parentScope, compiled, particleKind) {
  const scope = xsdChildScope(parentScope, node);
  let name = null;
  let hasType = false;
  let typeRef = null;
  let minOccurs = 1;
  let maxOccurs = 1;
  for (const attribute of node.attributes) {
    if (attribute.isNamespaceDeclaration) continue;
    xsdCheckAttributeNamespace(attribute);
    if (attribute.localName === "name") {
      if (!xsdIsName(attribute.value)) xsdFail("Invalid schema attribute: name.");
      name = attribute.value;
    } else if (attribute.localName === "type") {
      typeRef = xsdTypeRefFromAttribute(attribute.value, scope, "type");
      hasType = true;
    } else if (attribute.localName === "minOccurs" || attribute.localName === "maxOccurs") {
      if (particleKind !== "sequence") {
        xsdFail("Unsupported schema attribute: " + attribute.key + ".");
      }
      if (attribute.localName === "minOccurs") {
        if (!XSD_NON_NEGATIVE_INTEGER_RE.test(attribute.value)) {
          xsdFail("Invalid schema attribute: minOccurs.");
        }
        minOccurs = Number(attribute.value);
      } else if (attribute.value === "unbounded") {
        maxOccurs = "unbounded";
      } else if (XSD_NON_NEGATIVE_INTEGER_RE.test(attribute.value)) {
        maxOccurs = Number(attribute.value);
      } else {
        xsdFail("Invalid schema attribute: maxOccurs.");
      }
    } else {
      xsdFail("Unsupported schema attribute: " + attribute.key + ".");
    }
  }
  if (name === null) xsdFail("Invalid schema element: element.");
  if (maxOccurs !== "unbounded" && minOccurs > maxOccurs) {
    xsdFail("Invalid schema attribute: minOccurs.");
  }
  const type = xsdCompileElementType(node, scope, compiled, hasType, typeRef);
  const compiledElement = {
    name,
    namespace: compiled.settings.elementFormDefault === "qualified"
      ? compiled.settings.targetNamespace
      : null,
    minOccurs,
    maxOccurs,
    type,
  };
  if (type !== null && type.named !== undefined) {
    compiled.refTasks.push({ kind: "element-type", holder: compiledElement, property: "type", name: type.named });
  }
  return compiledElement;
}

// Inline simple/complex types carry no attributes: a name is a malformed
// attribute in that position and anything else is unsupported.
function xsdCheckInlineTypeAttributes(node) {
  for (const attribute of node.attributes) {
    if (attribute.isNamespaceDeclaration) continue;
    xsdCheckAttributeNamespace(attribute);
    if (attribute.localName === "name") xsdFail("Invalid schema attribute: name.");
    xsdFail("Unsupported schema attribute: " + attribute.key + ".");
  }
}

function xsdCompileInlineSimpleType(node, parentScope, compiled) {
  xsdCheckInlineTypeAttributes(node);
  const scope = xsdChildScope(parentScope, node);
  xsdCheckNoText(node);
  const kids = xsdElementKids(node);
  for (const kid of kids) {
    if (kid.namespaceUri !== XMLSCHEMA_NAMESPACE_URI || kid.localName !== "restriction") {
      xsdFail("Unsupported schema element: " + kid.localName + ".");
    }
  }
  if (kids.length !== 1) xsdFail("Invalid schema element: simpleType.");
  const compiledType = { simple: true, primitive: null, chain: null, restriction: null };
  compiledType.restriction = xsdCompileRestriction(kids[0], scope, compiled);
  compiled.simpleTypes.push(compiledType);
  return compiledType;
}

function xsdCompileNamedSimpleType(node, parentScope, compiled) {
  let name = null;
  for (const attribute of node.attributes) {
    if (attribute.isNamespaceDeclaration) continue;
    xsdCheckAttributeNamespace(attribute);
    if (attribute.localName === "name") {
      if (!xsdIsName(attribute.value) || XSD_BUILTIN_NAMES.has(attribute.value)) {
        xsdFail("Invalid schema attribute: name.");
      }
      name = attribute.value;
    } else {
      xsdFail("Unsupported schema attribute: " + attribute.key + ".");
    }
  }
  if (name === null) xsdFail("Invalid schema element: simpleType.");
  if (compiled.namedTypes.has(name)) xsdFail("Duplicate schema type: " + name + ".");
  xsdCheckNoText(node);
  const kids = xsdElementKids(node);
  for (const kid of kids) {
    if (kid.namespaceUri !== XMLSCHEMA_NAMESPACE_URI || kid.localName !== "restriction") {
      xsdFail("Unsupported schema element: " + kid.localName + ".");
    }
  }
  if (kids.length !== 1) xsdFail("Invalid schema element: simpleType.");
  const compiledType = { simple: true, primitive: null, chain: null, restriction: null };
  compiledType.restriction = xsdCompileRestriction(kids[0], xsdChildScope(parentScope, node), compiled);
  compiledType.name = name;
  compiled.namedTypes.set(name, { kind: "simple", compiled: compiledType });
  compiled.simpleTypes.push(compiledType);
  return compiledType;
}

function xsdCompileInlineComplexType(node, parentScope, compiled) {
  xsdCheckInlineTypeAttributes(node);
  return xsdCompileComplexTypeBody(node, parentScope, compiled);
}

function xsdCompileNamedComplexType(node, parentScope, compiled) {
  let name = null;
  for (const attribute of node.attributes) {
    if (attribute.isNamespaceDeclaration) continue;
    xsdCheckAttributeNamespace(attribute);
    if (attribute.localName === "name") {
      if (!xsdIsName(attribute.value)) xsdFail("Invalid schema attribute: name.");
      name = attribute.value;
    } else {
      xsdFail("Unsupported schema attribute: " + attribute.key + ".");
    }
  }
  if (name === null) xsdFail("Invalid schema element: complexType.");
  if (compiled.namedTypes.has(name)) xsdFail("Duplicate schema type: " + name + ".");
  const compiledType = xsdCompileComplexTypeBody(node, parentScope, compiled);
  compiledType.name = name;
  compiled.namedTypes.set(name, { kind: "complex", compiled: compiledType });
  return compiledType;
}

function xsdCompileComplexTypeBody(node, parentScope, compiled) {
  const scope = xsdChildScope(parentScope, node);
  xsdCheckNoText(node);
  const attributes = [];
  const attributeNames = new Set();
  let particle = null;
  for (const kid of xsdElementKids(node)) {
    if (kid.namespaceUri !== XMLSCHEMA_NAMESPACE_URI) {
      xsdFail("Unsupported schema element: " + kid.localName + ".");
    }
    if (kid.localName === "attribute") {
      const attribute = xsdCompileAttribute(kid, scope, compiled);
      if (attributeNames.has(attribute.name)) {
        xsdFail("Duplicate schema attribute: " + attribute.name + ".");
      }
      attributeNames.add(attribute.name);
      attributes.push(attribute);
    } else if (kid.localName === "sequence" || kid.localName === "choice") {
      if (particle !== null) xsdFail("Invalid schema element: complexType.");
      particle = { kind: kid.localName, elements: xsdCompileParticle(kid, scope, compiled) };
    } else {
      xsdFail("Unsupported schema element: " + kid.localName + ".");
    }
  }
  return { complex: true, attributes, particle };
}

function xsdCompileParticle(node, parentScope, compiled) {
  const scope = xsdChildScope(parentScope, node);
  for (const attribute of node.attributes) {
    if (attribute.isNamespaceDeclaration) continue;
    xsdFail("Unsupported schema attribute: " + attribute.key + ".");
  }
  xsdCheckNoText(node);
  const kids = xsdElementKids(node);
  if (kids.length === 0) xsdFail("Invalid schema element: " + node.localName + ".");
  const elements = [];
  const names = new Set();
  for (const kid of kids) {
    if (kid.namespaceUri !== XMLSCHEMA_NAMESPACE_URI || kid.localName !== "element") {
      xsdFail("Unsupported schema element: " + kid.localName + ".");
    }
    const element = xsdCompileLocalElement(kid, scope, compiled, node.localName);
    const key = (element.namespace === null ? "" : element.namespace) + "|" + element.name;
    if (names.has(key)) xsdFail("Duplicate schema element: " + element.name + ".");
    names.add(key);
    elements.push(element);
  }
  return elements;
}

function xsdCompileAttribute(node, parentScope, compiled) {
  const scope = xsdChildScope(parentScope, node);
  let name = null;
  let hasType = false;
  let typeRef = null;
  let use = "optional";
  for (const attribute of node.attributes) {
    if (attribute.isNamespaceDeclaration) continue;
    xsdCheckAttributeNamespace(attribute);
    if (attribute.localName === "name") {
      if (!xsdIsName(attribute.value)) xsdFail("Invalid schema attribute: name.");
      name = attribute.value;
    } else if (attribute.localName === "type") {
      typeRef = xsdTypeRefFromAttribute(attribute.value, scope, "type");
      hasType = true;
    } else if (attribute.localName === "use") {
      if (attribute.value !== "optional" && attribute.value !== "required" && attribute.value !== "prohibited") {
        xsdFail("Invalid schema attribute: use.");
      }
      use = attribute.value;
    } else {
      xsdFail("Unsupported schema attribute: " + attribute.key + ".");
    }
  }
  if (name === null) xsdFail("Invalid schema element: attribute.");
  xsdCheckNoText(node);
  const kids = xsdElementKids(node);
  for (const kid of kids) {
    if (kid.namespaceUri !== XMLSCHEMA_NAMESPACE_URI || kid.localName !== "simpleType") {
      xsdFail("Unsupported schema element: " + kid.localName + ".");
    }
  }
  if (kids.length + (hasType ? 1 : 0) !== 1) xsdFail("Invalid schema element: attribute.");
  const type = kids.length === 1
    ? xsdCompileInlineSimpleType(kids[0], scope, compiled)
    : typeRef;
  const compiledAttribute = {
    name,
    namespace: compiled.settings.attributeFormDefault === "qualified"
      ? compiled.settings.targetNamespace
      : null,
    use,
    type,
  };
  if (type !== null && type.named !== undefined) {
    compiled.refTasks.push({ kind: "attribute-type", holder: compiledAttribute, property: "type", name: type.named });
  }
  return compiledAttribute;
}

function xsdCompileRestriction(node, parentScope, compiled) {
  const scope = xsdChildScope(parentScope, node);
  let base = null;
  for (const attribute of node.attributes) {
    if (attribute.isNamespaceDeclaration) continue;
    xsdCheckAttributeNamespace(attribute);
    if (attribute.localName === "base") {
      base = xsdTypeRefFromAttribute(attribute.value, scope, "base");
    } else {
      xsdFail("Unsupported schema attribute: " + attribute.key + ".");
    }
  }
  if (base === null) xsdFail("Invalid schema element: restriction.");
  xsdCheckNoText(node);
  const restriction = { base, facetList: [], enumerations: [], parsed: null };
  const seen = new Set();
  for (const kid of xsdElementKids(node)) {
    if (kid.namespaceUri !== XMLSCHEMA_NAMESPACE_URI) {
      xsdFail("Unsupported schema element: " + kid.localName + ".");
    }
    if (!XSD_FACET_NAMES.has(kid.localName)) {
      xsdFail("Unsupported schema facet: " + kid.localName + ".");
    }
    const name = kid.localName;
    let value = null;
    let hasValue = false;
    for (const attribute of kid.attributes) {
      if (attribute.isNamespaceDeclaration) continue;
      xsdCheckAttributeNamespace(attribute);
      if (attribute.localName === "value") {
        hasValue = true;
        value = attribute.value;
      } else {
        xsdFail("Unsupported schema attribute: " + attribute.key + ".");
      }
    }
    if (!hasValue) xsdFail("Invalid schema facet: " + name + ".");
    if (name === "enumeration") {
      restriction.enumerations.push(value);
    } else {
      if (seen.has(name)) xsdFail("Duplicate schema facet: " + name + ".");
      seen.add(name);
      restriction.facetList.push({ name, value });
    }
    for (const grandKid of xsdElementKids(kid)) {
      xsdFail("Unsupported schema element: " + grandKid.localName + ".");
    }
    xsdCheckNoText(kid);
  }
  if (base.named !== undefined) {
    compiled.refTasks.push({ kind: "restriction-base", holder: restriction, property: "base", name: base.named });
  }
  return restriction;
}

function xsdCompileSchemaElement(schemaElement) {
  const settings = {
    targetNamespace: null,
    elementFormDefault: "unqualified",
    attributeFormDefault: "unqualified",
  };
  for (const attribute of schemaElement.attributes) {
    if (attribute.isNamespaceDeclaration) continue;
    xsdCheckAttributeNamespace(attribute);
    if (attribute.localName === "targetNamespace") {
      if (attribute.value === "") xsdFail("Invalid schema attribute: targetNamespace.");
      settings.targetNamespace = attribute.value;
    } else if (attribute.localName === "elementFormDefault") {
      if (attribute.value !== "qualified" && attribute.value !== "unqualified") {
        xsdFail("Invalid schema attribute: elementFormDefault.");
      }
      settings.elementFormDefault = attribute.value;
    } else if (attribute.localName === "attributeFormDefault") {
      if (attribute.value !== "qualified" && attribute.value !== "unqualified") {
        xsdFail("Invalid schema attribute: attributeFormDefault.");
      }
      settings.attributeFormDefault = attribute.value;
    } else {
      xsdFail("Unsupported schema attribute: " + attribute.key + ".");
    }
  }
  const compiled = {
    settings,
    globalElements: [],
    elementNames: new Set(),
    namedTypes: new Map(),
    simpleTypes: [],
    refTasks: [],
  };
  const kids = xsdElementKids(schemaElement);
  let hasGlobalElement = false;
  for (const kid of kids) {
    if (kid.namespaceUri === XMLSCHEMA_NAMESPACE_URI && kid.localName === "element") {
      hasGlobalElement = true;
      break;
    }
  }
  if (!hasGlobalElement) xsdFail("Schema must declare at least one global element.");
  xsdCheckNoText(schemaElement);
  const scope = xsdChildScope(null, schemaElement);
  for (const kid of kids) {
    if (kid.namespaceUri !== XMLSCHEMA_NAMESPACE_URI) {
      xsdFail("Unsupported schema element: " + kid.localName + ".");
    }
    if (kid.localName === "element") {
      compiled.globalElements.push(xsdCompileGlobalElement(kid, scope, compiled));
    } else if (kid.localName === "simpleType") {
      xsdCompileNamedSimpleType(kid, scope, compiled);
    } else if (kid.localName === "complexType") {
      xsdCompileNamedComplexType(kid, scope, compiled);
    } else {
      xsdFail("Unsupported schema element: " + kid.localName + ".");
    }
  }
  xsdResolveTypeReferences(compiled);
  xsdRejectTypeCycles(compiled);
  for (const compiledType of compiled.simpleTypes) {
    xsdCompileSimpleChain(compiledType);
    xsdValidateRestrictionFacets(compiledType);
  }
  return compiled;
}

function xsdCompileSchemaDocument(schemaText) {
  const parsed = parseXml(schemaText);
  if (!parsed.ok) return xsdFailure("Schema is not valid XML.");
  if (/<!doctype/i.test(schemaText) ||
      parsed.root.children.some((child) => child.kind === "doctype")) {
    return xsdFailure("DTD declarations are not supported in schemas.");
  }
  const schemaElement = parsed.root.children.find((child) => child.kind === "element");
  if (!schemaElement || schemaElement.localName !== "schema" ||
      schemaElement.namespaceUri !== XMLSCHEMA_NAMESPACE_URI) {
    return xsdFailure("Schema root must be an xs:schema element.");
  }
  try {
    return { ok: true, compiled: xsdCompileSchemaElement(schemaElement) };
  } catch (error) {
    if (error instanceof XsdSchemaError) return xsdFailure(error.message);
    throw error;
  }
}

// Resolve every named type reference in document order: element types may
// name simple or complex types, attribute types and restriction bases must
// name simple types.
function xsdResolveTypeReferences(compiled) {
  for (const task of compiled.refTasks) {
    const named = compiled.namedTypes.get(task.name);
    if (!named) xsdFail("Unresolved schema type: " + task.name + ".");
    if (task.kind === "attribute-type" && named.kind !== "simple") {
      xsdFail("Invalid schema attribute type: " + task.name + ".");
    }
    if (task.kind === "restriction-base" && named.kind !== "simple") {
      xsdFail("Invalid schema attribute: base.");
    }
    task.holder[task.property] = named.compiled;
  }
}

function xsdCollectTypeRefs(type, out) {
  if (type.simple) {
    if (type.restriction) out.push(type.restriction.base);
  } else {
    for (const attribute of type.attributes) out.push(attribute.type);
    if (type.particle) {
      for (const element of type.particle.elements) out.push(element.type);
    }
  }
}

// Named-type dependency cycles (through element/attribute type references
// and restriction bases) are rejected; builtin and inline types terminate
// every path, so every cycle passes through a named type.
function xsdRejectTypeCycles(compiled) {
  const marks = new Map();
  const visit = (type) => {
    const mark = marks.get(type);
    if (mark === 1) xsdFail("Recursive schema type references are not supported.");
    if (mark === 2) return;
    marks.set(type, 1);
    const refs = [];
    xsdCollectTypeRefs(type, refs);
    for (const ref of refs) visit(ref);
    marks.set(type, 2);
  };
  for (const entry of compiled.namedTypes.values()) visit(entry.compiled);
}

// Derive the restriction chain (base-most first) and the primitive of the
// chain's base-most builtin; cycles are already excluded.
function xsdCompileSimpleChain(compiledType) {
  if (compiledType.chain !== null) return;
  const base = compiledType.restriction.base;
  if (base.chain === null) xsdCompileSimpleChain(base);
  compiledType.primitive = base.primitive;
  compiledType.chain = base.chain.concat([compiledType.restriction]);
}

// Validate one restriction's facets against its primitive and precompute
// the parsed values used at instance-validation time.
function xsdValidateRestrictionFacets(compiledType) {
  const primitive = compiledType.primitive;
  const restriction = compiledType.restriction;
  const parsed = { enumerations: restriction.enumerations.slice() };
  for (const facet of restriction.facetList) {
    const name = facet.name;
    const value = facet.value;
    if (name === "length" || name === "minLength" || name === "maxLength") {
      if (primitive !== "string" || !XSD_NON_NEGATIVE_INTEGER_RE.test(value)) {
        xsdFail("Invalid schema facet: " + name + ".");
      }
      parsed[name] = Number(value);
    } else if (name === "pattern") {
      if (primitive !== "string") xsdFail("Invalid schema facet: pattern.");
      let regex = null;
      try {
        regex = new RegExp(value);
      } catch (error) {
        xsdFail("Invalid schema pattern: " + value + ".");
      }
      parsed.pattern = { text: value, regex };
    } else if (name === "enumeration") {
      // Values were collected in document order; validated below.
    } else {
      if (primitive !== "integer" && primitive !== "decimal") {
        xsdFail("Invalid schema facet: " + name + ".");
      }
      const valid = primitive === "integer"
        ? XSD_INTEGER_LEXICAL_RE.test(value)
        : XSD_DECIMAL_LEXICAL_RE.test(value);
      if (!valid) xsdFail("Invalid schema facet: " + name + ".");
      parsed[name] = { text: value, value: Number(value) };
    }
  }
  for (const value of parsed.enumerations) {
    const valid = primitive === "string" ||
      (primitive === "integer" && XSD_INTEGER_LEXICAL_RE.test(value)) ||
      (primitive === "decimal" && XSD_DECIMAL_LEXICAL_RE.test(value)) ||
      (primitive === "boolean" && XSD_BOOLEAN_LEXICAL_RE.test(value));
    if (!valid) xsdFail("Invalid schema facet: enumeration.");
  }
  restriction.parsed = parsed;
}

function xsdAddIssue(issues, node, keyword, message) {
  issues.push({ path: node.path, line: node.line, column: node.column, keyword, message });
}

function xsdTrimXmlWhitespace(value) {
  return value.replace(/^[ \t\r\n]+/, "").replace(/[ \t\r\n]+$/, "");
}

function xsdEnumerationMatches(raw, candidate, primitive) {
  if (primitive === "string") return raw === candidate;
  if (primitive === "boolean") {
    const left = xsdTrimXmlWhitespace(raw);
    const right = xsdTrimXmlWhitespace(candidate);
    return (left === "true" || left === "1") === (right === "true" || right === "1");
  }
  return Number(raw) === Number(candidate);
}

// Validate one value against a simple type: the primitive lexical check
// first (one `type` issue and stop on failure), then every restriction of
// the chain from the base-most to the most derived, each in the fixed
// facet order, reporting every failure.
function xsdValidateSimpleValue(raw, type, node, issues) {
  const primitive = type.primitive;
  const trimmed = xsdTrimXmlWhitespace(raw);
  let lexicalOk = true;
  if (primitive === "integer") lexicalOk = XSD_INTEGER_LEXICAL_RE.test(trimmed);
  else if (primitive === "decimal") lexicalOk = XSD_DECIMAL_LEXICAL_RE.test(trimmed);
  else if (primitive === "boolean") lexicalOk = XSD_BOOLEAN_LEXICAL_RE.test(trimmed);
  if (!lexicalOk) {
    xsdAddIssue(issues, node, "type",
      "Value " + JSON.stringify(raw) + " is not a valid " + primitive + ".");
    return;
  }
  for (const restriction of type.chain) {
    const parsed = restriction.parsed;
    for (const name of XSD_FACET_EVALUATION_ORDER) {
      if (name === "enumeration") {
        if (parsed.enumerations.length === 0) continue;
        let matched = false;
        for (const candidate of parsed.enumerations) {
          if (xsdEnumerationMatches(raw, candidate, primitive)) {
            matched = true;
            break;
          }
        }
        if (!matched) {
          xsdAddIssue(issues, node, "enumeration",
            "Value is not one of the allowed enumeration values.");
        }
        continue;
      }
      const value = parsed[name];
      if (value === undefined) continue;
      if (name === "length") {
        if (Array.from(raw).length !== value) {
          xsdAddIssue(issues, node, "length", "Value length must equal " + value + ".");
        }
      } else if (name === "minLength") {
        if (Array.from(raw).length < value) {
          xsdAddIssue(issues, node, "minLength", "String length must be >= " + value + ".");
        }
      } else if (name === "maxLength") {
        if (Array.from(raw).length > value) {
          xsdAddIssue(issues, node, "maxLength", "String length must be <= " + value + ".");
        }
      } else if (name === "pattern") {
        if (!value.regex.test(raw)) {
          xsdAddIssue(issues, node, "pattern",
            "String does not match pattern \"" + value.text + "\".");
        }
      } else if (name === "minInclusive") {
        if (!(Number(raw) >= value.value)) {
          xsdAddIssue(issues, node, "minInclusive", "Value must be >= " + value.text + ".");
        }
      } else if (name === "maxInclusive") {
        if (!(Number(raw) <= value.value)) {
          xsdAddIssue(issues, node, "maxInclusive", "Value must be <= " + value.text + ".");
        }
      } else if (name === "minExclusive") {
        if (!(Number(raw) > value.value)) {
          xsdAddIssue(issues, node, "minExclusive", "Value must be > " + value.text + ".");
        }
      } else if (name === "maxExclusive") {
        if (!(Number(raw) < value.value)) {
          xsdAddIssue(issues, node, "maxExclusive", "Value must be < " + value.text + ".");
        }
      }
    }
  }
}

function xsdMatchesDeclaration(element, declaration) {
  return element.localName === declaration.name &&
    element.namespaceUri === declaration.namespace;
}

function xsdValidateElementNode(node, type, issues) {
  if (type.simple) {
    const childElements = xsdElementKids(node);
    if (childElements.length > 0) {
      for (const child of childElements) {
        xsdAddIssue(issues, child, "element", "Unexpected child element " + child.name + ".");
      }
      return;
    }
    let raw = "";
    for (const child of node.children) {
      if (child.kind === "text" || child.kind === "cdata") raw += child.value;
    }
    xsdValidateSimpleValue(raw, type, node, issues);
    return;
  }
  // Attributes in document order; namespace declarations are ignored.
  for (const attribute of node.attributes) {
    if (attribute.isNamespaceDeclaration) continue;
    const declaration = type.attributes.find((candidate) =>
      candidate.name === attribute.localName && candidate.namespace === attribute.namespaceUri);
    if (declaration === undefined) {
      xsdAddIssue(issues, attribute, "attribute", "Unexpected attribute " + attribute.key + ".");
    } else if (declaration.use === "prohibited") {
      xsdAddIssue(issues, attribute, "prohibited",
        "Attribute " + declaration.name + " is prohibited.");
    } else {
      xsdValidateSimpleValue(attribute.value, declaration.type, attribute, issues);
    }
  }
  // Required attribute declarations in schema order.
  for (const declaration of type.attributes) {
    if (declaration.use !== "required") continue;
    const present = node.attributes.some((attribute) =>
      !attribute.isNamespaceDeclaration &&
      attribute.localName === declaration.name &&
      attribute.namespaceUri === declaration.namespace);
    if (!present) {
      xsdAddIssue(issues, node, "required", "Missing required attribute " + declaration.name + ".");
    }
  }
  const childElements = xsdElementKids(node);
  if (type.particle === null) {
    for (const child of childElements) {
      xsdAddIssue(issues, child, "element", "Unexpected element " + child.name + ".");
    }
  } else if (type.particle.kind === "sequence") {
    let index = 0;
    for (const declaration of type.particle.elements) {
      let consumed = 0;
      while (index < childElements.length &&
          (declaration.maxOccurs === "unbounded" || consumed < declaration.maxOccurs) &&
          xsdMatchesDeclaration(childElements[index], declaration)) {
        xsdValidateElementNode(childElements[index], declaration.type, issues);
        index++;
        consumed++;
      }
      if (childElements.length > 0 && consumed < declaration.minOccurs) {
        xsdAddIssue(issues, node, "minOccurs", "Missing required element " + declaration.name + ".");
      }
    }
    for (; index < childElements.length; index++) {
      xsdAddIssue(issues, childElements[index], "element",
        "Unexpected element " + childElements[index].name + ".");
    }
  } else {
    if (childElements.length === 0) {
      xsdAddIssue(issues, node, "choice", "Missing required choice element.");
    } else {
      const first = childElements[0];
      const branch = type.particle.elements.find((candidate) => xsdMatchesDeclaration(first, candidate));
      if (branch === undefined) {
        xsdAddIssue(issues, first, "element", "Unexpected element " + first.name + ".");
      } else {
        xsdValidateElementNode(first, branch.type, issues);
      }
      for (let index = 1; index < childElements.length; index++) {
        xsdAddIssue(issues, childElements[index], "element",
          "Unexpected element " + childElements[index].name + ".");
      }
    }
  }
  // Direct text/CDATA content: whitespace-only is ignored.
  for (const child of node.children) {
    if ((child.kind === "text" || child.kind === "cdata") && XSD_NON_WHITESPACE_RE.test(child.value)) {
      xsdAddIssue(issues, child, "text", "Unexpected text content.");
    }
  }
}

function xsdValidateInstance(rootElement, compiled) {
  const issues = [];
  const declaration = compiled.globalElements.find((candidate) =>
    candidate.name === rootElement.localName && candidate.namespace === rootElement.namespaceUri);
  if (declaration === undefined) {
    xsdAddIssue(issues, rootElement, "element",
      "Unexpected root element " + rootElement.name + ".");
    return issues;
  }
  xsdValidateElementNode(rootElement, declaration.type, issues);
  return issues;
}

/**
 * Validate an XML document against a local XML Schema (XSD) subset.
 *
 * Pure inspection: nothing is fetched, executed, stored, or mutated, and no
 * DTD is read. The schema is prechecked in full first (structure, attribute
 * values, duplicates, named types including unused ones, type resolution
 * and cycles, facets); any unsupported or malformed construct fails with a
 * schema error before instance validation runs. On success the result
 * carries `valid` and the deterministic issue list, where every issue is
 * `{ path, line, column, keyword, message }` taken from the parsed instance
 * node (element, attribute, or text/CDATA as specified).
 *
 * @param {string} source Exact XML document text.
 * @param {string} schemaText Exact XSD schema text.
 * @returns {{ ok: true, valid: boolean, issues: Array } |
 *   { ok: false, error: { message: string } }}
 */
export function validateXmlSchema(source, schemaText) {
  if (typeof source !== "string") return xsdFailure("Input must be a string.");
  if (typeof schemaText !== "string") return xsdFailure("Schema must be a string.");
  const parsed = parseXml(source);
  if (!parsed.ok) return xsdFailure("Document is not valid XML.");
  const rootElement = parsed.root.children.find((child) => child.kind === "element");
  if (!rootElement) return xsdFailure("Document is not valid XML.");
  const compiled = xsdCompileSchemaDocument(schemaText);
  if (!compiled.ok) return compiled;
  const issues = xsdValidateInstance(rootElement, compiled.compiled);
  return { ok: true, valid: issues.length === 0, issues };
}
