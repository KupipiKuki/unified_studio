// csv-core.js — pure CSV core: parse, serialize, display, filter, sort, encode, export.
//
// Contract:
//   - ES module, zero dependencies. No DOM, no network, no Node-only APIs;
//     `TextDecoder` / `TextEncoder` are assumed present (Chromium, Firefox, Node 24).
//   - Every field value is the exact decoded text: never coerced to number, never
//     trimmed, never normalized. All functions are pure; no module-level mutable state.
//   - Delimiters: "," ";" "\t" "|". EOLs: "\r\n" | "\n" | "\r".
//   - Encodings: "utf-8" and "windows-1252" (label + encode/decode support).
//   - Parse errors are fail-closed: no partial table is ever returned.
//   - A successful parseDelimited table records `ragged`: the ascending 0-based
//     indexes into `rows` whose field count differs from the reference width —
//     `header.length` with a header, otherwise the first record's field count.
//     `rows` is never padded; padding for display is the caller's job.

const NUMERIC_RE = /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/;

const KNOWN_EOLS = ["\r\n", "\n", "\r"];

// windows-1252 byte for code points in 0x80-0x9F that have a printable mapping.
const CP1252_HIGH_TO_BYTE = new Map([
  [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84], [0x2026, 0x85],
  [0x2020, 0x86], [0x2021, 0x87], [0x02c6, 0x88], [0x2030, 0x89], [0x0160, 0x8a],
  [0x2039, 0x8b], [0x0152, 0x8c], [0x017d, 0x8e], [0x2018, 0x91], [0x2019, 0x92],
  [0x201c, 0x93], [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
  [0x02dc, 0x98], [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b], [0x0153, 0x9c],
  [0x017e, 0x9e], [0x0178, 0x9f],
]);

function isValidDelimiter(d) {
  return typeof d === "string" && d.length === 1 && d !== '"' && d !== "\r" && d !== "\n";
}

function quoteField(value, delimiter) {
  const s = value == null ? "" : String(value);
  if (s.indexOf(delimiter) === -1 && s.indexOf('"') === -1 && s.indexOf("\r") === -1 && s.indexOf("\n") === -1) return s;
  return '"' + s.replace(/"/g, '""') + '"';
}

function cellAt(rows, rowIndex, column) {
  const row = rows[rowIndex];
  const value = row ? row[column] : undefined;
  return value == null ? "" : value;
}

// Shared sort core: stable (Array#sort is stable), text mode by Unicode code
// point, number mode with non-numeric keys always after numeric ones in both
// directions, missing cells treated as "".
function sortKeyedIndexes(indexes, rows, order) {
  const descending = order.direction === "desc";
  const numberMode = order.mode === "number";
  const items = indexes.map((i) => {
    const key = cellAt(rows, i, order.column);
    return { index: i, key, numeric: numberMode && NUMERIC_RE.test(key) };
  });
  items.sort((a, b) => {
    if (numberMode) {
      if (a.numeric && b.numeric) {
        const va = Number(a.key);
        const vb = Number(b.key);
        const cmp = va < vb ? -1 : va > vb ? 1 : 0;
        return descending ? -cmp : cmp;
      }
      if (a.numeric !== b.numeric) return a.numeric ? -1 : 1;
      return 0;
    }
    const cmp = a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    return descending ? -cmp : cmp;
  });
  return items.map((item) => item.index);
}

/**
 * Parse delimited text into a table.
 *
 * Quoting: `"` is special only as the first character of a field. Inside a
 * quoted field `""` is a literal quote and delimiters / CR / LF are content; a
 * quote mid-field is literal text. After a closing quote only a delimiter, CR,
 * LF or end of input may follow, else the parse fails. A final record
 * terminator never creates an empty trailing record; empty input yields
 * header [] (header on) or { header: null, rows: [] } (header off).
 *
 * The returned table also carries `ragged`: the ascending 0-based indexes into
 * `rows` whose field count differs from the reference width — `header.length`
 * with a header, otherwise the first record's field count. Uniform tables get
 * `ragged: []`. `rows` is never padded; padding for display is the caller's
 * job, and serialization, filtering and sorting do not change the field.
 *
 * @param {string} text Full input text.
 * @param {{ delimiter?: string, header?: boolean, encoding?: string }} [options]
 * @returns {{ ok: true, table: { header: string[] | null, rows: string[][],
 *   delimiter: string, eol: "\r\n" | "\n" | "\r", encoding: string,
 *   ragged: number[] } } |
 *   { ok: false, error: { line: number, column: number, message: string } }}
 *   Error line/column are 1-based at the offending character (for an
 *   unterminated quoted field, at its opening quote).
 */
export function parseDelimited(text, options = {}) {
  const { delimiter = ",", header: headerOption = true, encoding = "utf-8" } = options;
  const includeHeader = headerOption !== false;

  if (typeof text !== "string") {
    return { ok: false, error: { line: 1, column: 1, message: "Input must be a string." } };
  }
  if (!isValidDelimiter(delimiter)) {
    return { ok: false, error: { line: 1, column: 1, message: "Delimiter must be a single character other than a quote or newline." } };
  }

  const rows = [];
  let eol = null;
  let line = 1;
  let col = 1;
  let lastWasCR = false;

  // Advance line/column counters past one consumed character (\r\n counts once).
  function step(ch) {
    if (ch === "\r") {
      line++;
      col = 1;
      lastWasCR = true;
    } else if (ch === "\n") {
      if (!lastWasCR) line++;
      col = 1;
      lastWasCR = false;
    } else {
      col++;
      lastWasCR = false;
    }
  }

  const n = text.length;
  let i = 0;
  let pending = false; // current record has consumed at least one character
  let row = [];

  while (i < n) {
    const parts = [];
    if (text[i] === '"') {
      const quoteLine = line;
      const quoteCol = col;
      pending = true;
      i++;
      step('"');
      let closed = false;
      while (i < n) {
        const ch = text[i];
        if (ch === '"') {
          if (i + 1 < n && text[i + 1] === '"') {
            parts.push('"');
            i += 2;
            step('"');
            step('"');
          } else {
            closed = true;
            i++;
            step('"');
            break;
          }
        } else if (ch === delimiter) {
          parts.push(ch);
          i++;
          step(ch);
        } else if (ch === "\r" && i + 1 < n && text[i + 1] === "\n") {
          parts.push("\r\n");
          i += 2;
          step("\r");
          step("\n");
        } else {
          parts.push(ch);
          i++;
          step(ch);
        }
      }
      if (!closed) {
        return { ok: false, error: { line: quoteLine, column: quoteCol, message: "Unterminated quoted field." } };
      }
    } else {
      while (i < n) {
        const ch = text[i];
        if (ch === delimiter || ch === "\r" || ch === "\n") break;
        parts.push(ch);
        i++;
        step(ch);
        pending = true;
      }
    }

    if (i >= n) {
      row.push(parts.join(""));
      if (pending) rows.push(row);
      row = [];
      pending = false;
      break;
    }

    const ch = text[i];
    if (ch === delimiter) {
      row.push(parts.join(""));
      i++;
      step(ch);
      pending = true;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      row.push(parts.join(""));
      rows.push(row);
      row = [];
      pending = false;
      const twoChar = ch === "\r" && text[i + 1] === "\n";
      if (eol === null) eol = twoChar ? "\r\n" : ch;
      i += twoChar ? 2 : 1;
      step(ch);
      if (twoChar) step("\n");
      continue;
    }
    return { ok: false, error: { line, column: col, message: "Stray character after closing quote." } };
  }

  if (row.length > 0) {
    row.push("");
    rows.push(row);
  }

  if (eol === null) eol = "\r\n";

  let header = null;
  let dataRows = rows;
  if (includeHeader) {
    header = rows.length > 0 ? rows[0] : [];
    dataRows = rows.length > 0 ? rows.slice(1) : [];
  }

  const referenceWidth = header !== null ? header.length : dataRows.length > 0 ? dataRows[0].length : 0;
  const ragged = [];
  for (let r = header !== null ? 0 : 1; r < dataRows.length; r++) {
    if (dataRows[r].length !== referenceWidth) ragged.push(r);
  }

  return { ok: true, table: { header, rows: dataRows, delimiter, eol, encoding, ragged } };
}

/**
 * Serialize a table (or table-like value) back to delimited text.
 *
 * A field is quoted if and only if it contains the delimiter, `"`, CR or LF;
 * inner quotes are doubled. Records are joined with `eol` and the last record
 * is terminated with `eol` too — except the degenerate table whose only record
 * is empty (empty header, no rows), which serializes to "" so re-parsing
 * reproduces it.
 *
 * @param {{ header: string[] | null, rows: string[][], delimiter?: string, eol?: string }} table
 * @param {{ delimiter?: string, eol?: string, header?: boolean }} [options]
 * @returns {{ ok: true, text: string, offsets: { start: number, end: number }[][] } |
 *   { ok: false, error: { message: string } }}
 *   offsets[recordIndex][fieldIndex] covers the field exactly as serialized,
 *   quotes included, end exclusive; record 0 is the header when the header flag
 *   is on. Offsets are UTF-16 code-unit indices into `text`.
 */
export function serializeDelimited(table, options = {}) {
  if (!table || !Array.isArray(table.rows)) {
    return { ok: false, error: { message: "Table must have a rows array." } };
  }
  const delimiter = options.delimiter ?? table.delimiter ?? ",";
  const eol = options.eol ?? table.eol ?? "\r\n";
  const includeHeader = options.header ?? (table.header != null);

  if (!isValidDelimiter(delimiter)) {
    return { ok: false, error: { message: "Delimiter must be a single character other than a quote or newline." } };
  }
  if (!KNOWN_EOLS.includes(eol)) {
    return { ok: false, error: { message: 'EOL must be one of "\\r\\n", "\\n", "\\r".' } };
  }

  const records = [];
  if (includeHeader && table.header) records.push(table.header);
  for (const r of table.rows) records.push(r);

  if (records.length === 1 && records[0].length === 0) {
    return { ok: true, text: "", offsets: [[]] };
  }

  const chunks = [];
  const offsets = [];
  let pos = 0;
  for (const record of records) {
    const rec = record == null ? [] : record;
    const recordOffsets = [];
    for (let f = 0; f < rec.length; f++) {
      if (f > 0) {
        chunks.push(delimiter);
        pos += delimiter.length;
      }
      const fieldText = quoteField(rec[f], delimiter);
      recordOffsets.push({ start: pos, end: pos + fieldText.length });
      chunks.push(fieldText);
      pos += fieldText.length;
    }
    offsets.push(recordOffsets);
    chunks.push(eol);
    pos += eol.length;
  }

  return { ok: true, text: chunks.join(""), offsets };
}

/**
 * Build display names for the table's columns.
 *
 * Width is max(header length, widest row, 1). Missing header fields display as
 * "Column N" (1-based); with header null every name is "Column N". Duplicate
 * display names get stable suffixes " (2)", " (3)", ... in first-seen order.
 * `table.header` is never mutated.
 *
 * @param {{ header: string[] | null, rows: string[][] }} table
 * @returns {string[]}
 */
export function displayHeaders(table) {
  let widest = 0;
  for (const r of table.rows) {
    if (r.length > widest) widest = r.length;
  }
  const width = Math.max(table.header ? table.header.length : 0, widest, 1);

  const names = [];
  for (let c = 0; c < width; c++) {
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

/**
 * Return ascending data-row indexes (0-based into table.rows) of rows matching
 * the filter. `query` matches if it appears in any cell of the row; every entry
 * of `columns` (column index -> substring) must match that column's cell (AND).
 * Empty or absent constraints match everything. `columns` keys may be numbers
 * or numeric strings.
 *
 * @param {{ rows: string[][] }} table
 * @param {{ query?: string, columns?: Object, caseSensitive?: boolean }} [filter]
 * @returns {number[]}
 */
export function filterRows(table, filter = {}) {
  const { query = "", columns = {}, caseSensitive = false } = filter;

  const q = caseSensitive ? query : query.toLowerCase();
  const columnNeedles = [];
  for (const key of Object.keys(columns)) {
    const needle = String(columns[key] == null ? "" : columns[key]);
    columnNeedles.push([Number(key), caseSensitive ? needle : needle.toLowerCase()]);
  }

  const out = [];
  for (let r = 0; r < table.rows.length; r++) {
    const row = table.rows[r];
    if (q !== "") {
      let found = false;
      for (const cell of row) {
        const c = caseSensitive ? cell : cell.toLowerCase();
        if (c.indexOf(q) !== -1) {
          found = true;
          break;
        }
      }
      if (!found) continue;
    }
    let match = true;
    for (const [index, needle] of columnNeedles) {
      const cell = row[index] == null ? "" : row[index];
      const hay = caseSensitive ? cell : cell.toLowerCase();
      if (hay.indexOf(needle) === -1) {
        match = false;
        break;
      }
    }
    if (match) out.push(r);
  }
  return out;
}

/**
 * Sort data-row indexes by one column. mode "text" compares raw strings by
 * Unicode code point (no locale). mode "number" treats a field as numeric only
 * when it matches /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/; numeric
 * values compare numerically and non-numeric fields sort after all numeric
 * fields in both directions. A missing cell is treated as "". Stable: equal
 * keys keep their prior relative order.
 *
 * @param {{ rows: string[][] }} table
 * @param {{ column: number | string, direction?: "asc" | "desc", mode?: "text" | "number" }} order
 * @returns {number[]} Data-row indexes in sorted order.
 */
export function sortRows(table, order) {
  if (!order) return table.rows.map((_, i) => i);
  return sortKeyedIndexes(table.rows.map((_, i) => i), table.rows, order);
}

/**
 * Composed view: apply filterRows first, then sort over the filtered subset
 * (never over the full table). With no sort the filter order is kept; with no
 * filter the sort applies to every row.
 *
 * @param {{ rows: string[][] }} table
 * @param {{ filter?: object, sort?: object }} [view]
 * @returns {number[]}
 */
export function viewRows(table, view = {}) {
  let indexes = filterRows(table, view.filter ?? {});
  if (view.sort) indexes = sortKeyedIndexes(indexes, table.rows, view.sort);
  return indexes;
}

/**
 * Encode text to bytes. "utf-8" uses TextEncoder; bom: true prefixes EF BB BF.
 * "windows-1252" maps 0x00-0x7F and 0xA0-0xFF by identity plus the printable
 * 0x80-0x9F characters (euro, curly quotes, dashes, ellipsis, daggers,
 * per-mille, trademark, bullet, tilde, caret, florin, circumflex, caron,
 * breve, ogonek, double low-9 quote, guillemets, OE/oe, S/s caron, Z/z caron,
 * Y diaeresis). Any character without a mapping fails closed.
 *
 * @param {string} text
 * @param {{ encoding?: "utf-8" | "windows-1252", bom?: boolean }} [options]
 * @returns {{ ok: true, bytes: Uint8Array } | { ok: false, error: object }}
 *   For "unmappable", error.offset is the code-unit index in text and
 *   error.char the offending character.
 */
export function encodeText(text, options = {}) {
  const { encoding = "utf-8", bom = false } = options;

  if (typeof text !== "string") {
    return { ok: false, error: { code: "invalid-input", message: "text must be a string." } };
  }

  if (encoding === "utf-8") {
    const encoded = new TextEncoder().encode(text);
    if (!bom) return { ok: true, bytes: encoded };
    const bytes = new Uint8Array(encoded.length + 3);
    bytes[0] = 0xef;
    bytes[1] = 0xbb;
    bytes[2] = 0xbf;
    bytes.set(encoded, 3);
    return { ok: true, bytes };
  }

  if (encoding === "windows-1252") {
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      let byte;
      if (code <= 0x7f || (code >= 0xa0 && code <= 0xff)) byte = code;
      else byte = CP1252_HIGH_TO_BYTE.get(code);
      if (byte === undefined) {
        return { ok: false, error: { code: "unmappable", char: text[i], offset: i } };
      }
      bytes[i] = byte;
    }
    return { ok: true, bytes };
  }

  return { ok: false, error: { code: "unsupported-encoding", encoding, message: 'Encoding must be "utf-8" or "windows-1252".' } };
}

/**
 * Decode bytes to text. encoding "auto": an EF BB BF prefix means UTF-8 with
 * bom: true; otherwise strict UTF-8 is attempted, falling back to
 * windows-1252 on failure. Explicit "utf-8" is strict: invalid bytes are an
 * error, never replacement characters. The returned text never starts with a
 * BOM character.
 *
 * @param {Uint8Array} bytes
 * @param {{ encoding?: "auto" | "utf-8" | "windows-1252" }} [options]
 * @returns {{ ok: true, text: string, encoding: string, bom: boolean } |
 *   { ok: false, error: { message: string } }}
 */
export function decodeBytes(bytes, options = {}) {
  const { encoding = "auto" } = options;

  if (!(bytes instanceof Uint8Array)) {
    return { ok: false, error: { message: "bytes must be a Uint8Array." } };
  }
  const hasBom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;

  if (encoding === "auto") {
    if (hasBom) {
      return { ok: true, text: new TextDecoder("utf-8").decode(bytes), encoding: "utf-8", bom: true };
    }
    try {
      return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "utf-8", bom: false };
    } catch (err) {
      return { ok: true, text: new TextDecoder("windows-1252").decode(bytes), encoding: "windows-1252", bom: false };
    }
  }

  if (encoding === "utf-8") {
    try {
      return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "utf-8", bom: hasBom };
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      return { ok: false, error: { message: "Invalid UTF-8 data: " + message } };
    }
  }

  if (encoding === "windows-1252") {
    return { ok: true, text: new TextDecoder("windows-1252").decode(bytes), encoding: "windows-1252", bom: false };
  }

  return { ok: false, error: { message: 'Encoding must be "auto", "utf-8" or "windows-1252".' } };
}

/**
 * Build an export: serialize the requested rows and encode the result.
 * scope "all" serializes table.rows in order; scope "view" serializes the given
 * rowIndexes in that order (visible order, sort included) and rejects
 * out-of-range indexes. The header is included only when header: true and
 * table.header !== null.
 *
 * @param {{ header: string[] | null, rows: string[][], delimiter?: string, eol?: string }} table
 * @param {{ scope?: "all" | "view", rowIndexes?: number[] | null, delimiter?: string,
 *   header?: boolean, eol?: string, encoding?: "utf-8" | "windows-1252", bom?: boolean }} [options]
 * @returns {{ ok: true, text: string, offsets: { start: number, end: number }[][],
 *   bytes: Uint8Array, encoding: string, bom: boolean, rowIndexes: number[] | null,
 *   rows: number } | { ok: false, error: object }}
 */
export function buildExport(table, options = {}) {
  if (!table || !Array.isArray(table.rows)) {
    return { ok: false, error: { message: "Table must have a rows array." } };
  }

  const scope = options.scope ?? "all";
  const includeHeader = options.header ?? (table.header != null);

  let exportIndexes;
  let rowIndexes;
  if (scope === "all") {
    exportIndexes = null;
    rowIndexes = null;
  } else if (scope === "view") {
    const given = options.rowIndexes;
    if (!Array.isArray(given)) {
      return { ok: false, error: { message: 'scope "view" requires a rowIndexes array.' } };
    }
    for (const index of given) {
      if (!Number.isInteger(index) || index < 0 || index >= table.rows.length) {
        return { ok: false, error: { message: "Row index out of range: " + String(index) } };
      }
    }
    exportIndexes = given.slice();
    rowIndexes = exportIndexes;
  } else {
    return { ok: false, error: { message: 'scope must be "all" or "view".' } };
  }

  const headerRow = includeHeader && table.header ? table.header : null;
  const exportRows = exportIndexes !== null ? exportIndexes.map((i) => table.rows[i]) : table.rows;

  const serialized = serializeDelimited(
    { header: headerRow, rows: exportRows, delimiter: table.delimiter, eol: table.eol },
    { delimiter: options.delimiter, eol: options.eol, header: headerRow !== null },
  );
  if (!serialized.ok) return serialized;

  const encoded = encodeText(serialized.text, { encoding: options.encoding, bom: options.bom });
  if (!encoded.ok) return encoded;

  return {
    ok: true,
    text: serialized.text,
    offsets: serialized.offsets,
    bytes: encoded.bytes,
    encoding: options.encoding ?? "utf-8",
    bom: options.bom === true,
    rowIndexes,
    rows: exportRows.length,
  };
}

// ---------- Frictionless Table Schema validation (increment 6) ----------
//
// Pure validator over the parsed table shape { header, rows, ... }: no DOM,
// no Window, no storage, no network, no import/require, no eval. Inputs are
// never mutated; nothing is fetched, executed, stored, or rendered. The
// supported subset, exact messages, and issue semantics are specified in
// docs/handoffs/csv-schema-validation.md.

const SCHEMA_TOP_ANNOTATIONS = new Set(["$schema", "title", "description"]);
const SCHEMA_TOP_SUPPORTED = new Set(["fields", "primaryKey", "missingValues"]);
const SCHEMA_FIELD_ANNOTATIONS = new Set(["title", "description"]);
const SCHEMA_FIELD_SUPPORTED = new Set(["name", "type", "constraints"]);
const SCHEMA_CONSTRAINT_KEYWORDS = new Set([
  "required", "unique", "minLength", "maxLength", "pattern", "enum", "minimum", "maximum",
]);
const SCHEMA_TYPES = new Set(["string", "integer", "number", "boolean", "date"]);

function isPlainJsonObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Lexical trimming for integer/number/boolean/date: ASCII whitespace only.
// `string` values are never trimmed.
function trimSchemaAscii(text) {
  return text.replace(/^[ \t\r\n]+/, "").replace(/[ \t\r\n]+$/, "");
}

function isValidSchemaDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= monthDays[month - 1];
}

function matchesSchemaType(type, raw) {
  const trimmed = trimSchemaAscii(raw);
  switch (type) {
    case "string":
      return true;
    case "integer":
      return /^[+-]?\d+$/.test(trimmed);
    case "number":
      return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed);
    case "boolean":
      return /^(?:true|false|1|0)$/.test(trimmed);
    case "date":
      return isValidSchemaDate(trimmed);
    default:
      return false;
  }
}

function emptySchemaConstraints() {
  return {
    required: false,
    unique: false,
    minLength: null,
    maxLength: null,
    pattern: null,
    patternSource: null,
    enumValues: null,
    minimum: null,
    maximum: null,
  };
}

function compileSchemaConstraints(type, constraints) {
  const compiled = emptySchemaConstraints();
  for (const key of Object.keys(constraints)) {
    if (!SCHEMA_CONSTRAINT_KEYWORDS.has(key)) {
      return { error: "Unsupported schema constraint: " + key + "." };
    }
    const value = constraints[key];
    switch (key) {
      case "required":
      case "unique":
        if (typeof value !== "boolean") {
          return { error: "Invalid schema constraint: " + key + "." };
        }
        compiled[key] = value;
        break;
      case "minLength":
      case "maxLength":
        if (type !== "string" || !Number.isInteger(value) || value < 0) {
          return { error: "Invalid schema constraint: " + key + "." };
        }
        compiled[key] = value;
        break;
      case "pattern": {
        if (type !== "string" || typeof value !== "string") {
          return { error: "Invalid schema constraint: " + key + "." };
        }
        let regex = null;
        try {
          regex = new RegExp(value);
        } catch (err) {
          return { error: "Invalid schema pattern: " + value + "." };
        }
        compiled.pattern = regex;
        compiled.patternSource = value;
        break;
      }
      case "enum":
        if (!Array.isArray(value) || value.length === 0 ||
            !value.every((item) => typeof item === "string")) {
          return { error: "Invalid schema constraint: " + key + "." };
        }
        compiled.enumValues = value;
        break;
      case "minimum":
      case "maximum":
        if ((type !== "integer" && type !== "number") ||
            typeof value !== "number" || !Number.isFinite(value)) {
          return { error: "Invalid schema constraint: " + key + "." };
        }
        compiled[key] = value;
        break;
      default:
        return { error: "Unsupported schema constraint: " + key + "." };
    }
  }
  return { compiled };
}

function compileSchemaField(descriptor) {
  for (const key of Object.keys(descriptor)) {
    if (!SCHEMA_FIELD_ANNOTATIONS.has(key) && !SCHEMA_FIELD_SUPPORTED.has(key)) {
      return { error: "Unsupported schema keyword: " + key + "." };
    }
  }
  const name = descriptor.name;
  if (typeof name !== "string" || name === "") {
    return { error: "Invalid schema keyword: name." };
  }
  const type = descriptor.type === undefined ? "string" : descriptor.type;
  if (typeof type !== "string") {
    return { error: "Invalid schema keyword: type." };
  }
  if (!SCHEMA_TYPES.has(type)) {
    return { error: "Unsupported schema type: " + type + "." };
  }
  if (descriptor.constraints === undefined) {
    return { field: { name, type, constraints: emptySchemaConstraints() } };
  }
  if (!isPlainJsonObject(descriptor.constraints)) {
    return { error: "Invalid schema keyword: constraints." };
  }
  const compiled = compileSchemaConstraints(type, descriptor.constraints);
  if (compiled.error) return compiled;
  return { field: { name, type, constraints: compiled.compiled } };
}

function compileTableSchema(schemaText) {
  if (typeof schemaText !== "string") {
    return { error: "Schema must be a string." };
  }
  let root;
  try {
    root = JSON.parse(schemaText);
  } catch (err) {
    return { error: "Schema is not valid JSON." };
  }
  if (!isPlainJsonObject(root)) {
    return { error: "Schema must be a JSON object." };
  }
  for (const key of Object.keys(root)) {
    if (!SCHEMA_TOP_ANNOTATIONS.has(key) && !SCHEMA_TOP_SUPPORTED.has(key)) {
      return { error: "Unsupported schema keyword: " + key + "." };
    }
  }
  if (!Array.isArray(root.fields) || root.fields.length === 0 ||
      !root.fields.every((descriptor) => isPlainJsonObject(descriptor))) {
    return { error: "Invalid schema keyword: fields." };
  }
  const fields = [];
  const declared = new Set();
  for (const descriptor of root.fields) {
    const compiled = compileSchemaField(descriptor);
    if (compiled.error) return compiled;
    if (declared.has(compiled.field.name)) {
      return { error: "Duplicate schema field: " + compiled.field.name + "." };
    }
    declared.add(compiled.field.name);
    fields.push(compiled.field);
  }
  let missingValues = [""];
  if (root.missingValues !== undefined) {
    if (!Array.isArray(root.missingValues) ||
        !root.missingValues.every((item) => typeof item === "string")) {
      return { error: "Invalid schema keyword: missingValues." };
    }
    missingValues = root.missingValues;
  }
  let primaryKey = null;
  if (root.primaryKey !== undefined) {
    let names = null;
    if (typeof root.primaryKey === "string") {
      names = root.primaryKey === "" ? null : [root.primaryKey];
    } else if (Array.isArray(root.primaryKey) && root.primaryKey.length > 0) {
      names = root.primaryKey;
    }
    if (names === null ||
        !names.every((item) => typeof item === "string" && item !== "") ||
        new Set(names).size !== names.length) {
      return { error: "Invalid schema keyword: primaryKey." };
    }
    for (const pkName of names) {
      if (!declared.has(pkName)) {
        return { error: "Unknown primary key field: " + pkName + "." };
      }
    }
    primaryKey = names;
  }
  return { schema: { fields, missingValues, primaryKey } };
}

function checkTableSchemaShape(table) {
  if (!isPlainJsonObject(table) || !Array.isArray(table.rows)) {
    return "Table must have a rows array.";
  }
  if (table.header != null &&
      (!Array.isArray(table.header) || !table.header.every((h) => typeof h === "string"))) {
    return "Table header must be an array of strings.";
  }
  for (const row of table.rows) {
    if (!Array.isArray(row) || !row.every((cell) => typeof cell === "string")) {
      return "Table rows must be arrays of strings.";
    }
  }
  return null;
}

/**
 * Validate a parsed CSV table against a Frictionless Table Schema subset.
 *
 * See docs/handoffs/csv-schema-validation.md for the exact semantics. Rows are
 * visited in table order (1-based `row`), fields in schema order (0-based
 * `column`), and primary-key checks run after all field checks of a row.
 * Issues are `{ row, column, field, keyword, message }`; nothing is mutated.
 *
 * @param {{ header?: string[] | null, rows: string[][] }} table
 * @param {string} schemaText Local Table Schema JSON text.
 * @returns {{ ok: true, valid: boolean, issues: { row: number, column: number,
 *   field: string, keyword: string, message: string }[] } |
 *   { ok: false, error: { message: string } }}
 */
export function validateCsvSchema(table, schemaText) {
  const shapeError = checkTableSchemaShape(table);
  if (shapeError) {
    return { ok: false, error: { message: shapeError } };
  }
  const compiled = compileTableSchema(schemaText);
  if (compiled.error) {
    return { ok: false, error: { message: compiled.error } };
  }
  const { fields, missingValues, primaryKey } = compiled.schema;

  const issues = [];
  const uniqueSeen = fields.map(() => new Set());
  const primaryKeyIndexes = primaryKey === null
    ? []
    : primaryKey.map((pkName) => fields.findIndex((field) => field.name === pkName));
  const primaryKeySeen = new Set();

  const addIssue = (row, column, field, keyword, message) => {
    issues.push({ row, column, field, keyword, message });
  };
  const isMissing = (row, column) =>
    column >= row.length || missingValues.includes(row[column]);

  for (let r = 0; r < table.rows.length; r++) {
    const row = table.rows[r];
    const rowNumber = r + 1;

    for (let c = 0; c < fields.length; c++) {
      const field = fields[c];
      if (isMissing(row, c)) {
        if (field.constraints.required) {
          addIssue(rowNumber, c, field.name, "required",
            'Missing required value in field "' + field.name + '".');
        }
        continue;
      }
      const raw = row[c];
      if (!matchesSchemaType(field.type, raw)) {
        addIssue(rowNumber, c, field.name, "type",
          "Value " + JSON.stringify(raw) + " is not a valid " + field.type + ".");
        continue;
      }
      const constraints = field.constraints;
      if (constraints.minLength !== null && Array.from(raw).length < constraints.minLength) {
        addIssue(rowNumber, c, field.name, "minLength",
          "String length must be >= " + constraints.minLength + ".");
      }
      if (constraints.maxLength !== null && Array.from(raw).length > constraints.maxLength) {
        addIssue(rowNumber, c, field.name, "maxLength",
          "String length must be <= " + constraints.maxLength + ".");
      }
      if (constraints.pattern !== null && !constraints.pattern.test(raw)) {
        addIssue(rowNumber, c, field.name, "pattern",
          'String does not match pattern "' + constraints.patternSource + '".');
      }
      if (constraints.enumValues !== null && !constraints.enumValues.includes(raw)) {
        addIssue(rowNumber, c, field.name, "enum",
          "Value is not one of the allowed enum values.");
      }
      if (constraints.minimum !== null && Number(trimSchemaAscii(raw)) < constraints.minimum) {
        addIssue(rowNumber, c, field.name, "minimum",
          "Value must be >= " + String(constraints.minimum) + ".");
      }
      if (constraints.maximum !== null && Number(trimSchemaAscii(raw)) > constraints.maximum) {
        addIssue(rowNumber, c, field.name, "maximum",
          "Value must be <= " + String(constraints.maximum) + ".");
      }
      if (constraints.unique) {
        if (uniqueSeen[c].has(raw)) {
          addIssue(rowNumber, c, field.name, "unique",
            "Value " + JSON.stringify(raw) + " is not unique.");
        } else {
          uniqueSeen[c].add(raw);
        }
      }
    }

    if (primaryKeyIndexes.length > 0) {
      let anyMissing = false;
      for (const c of primaryKeyIndexes) {
        if (isMissing(row, c)) {
          addIssue(rowNumber, c, fields[c].name, "primaryKey",
            'Missing primary key value in field "' + fields[c].name + '".');
          anyMissing = true;
        }
      }
      if (!anyMissing) {
        const key = JSON.stringify(primaryKeyIndexes.map((c) => row[c]));
        if (primaryKeySeen.has(key)) {
          const first = primaryKeyIndexes[0];
          addIssue(rowNumber, first, fields[first].name, "primaryKey",
            "Duplicate primary key value.");
        } else {
          primaryKeySeen.add(key);
        }
      }
    }
  }

  return { ok: true, valid: issues.length === 0, issues };
}
