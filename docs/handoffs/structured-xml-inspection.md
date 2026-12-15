# Structured Studio XML inspection (US-007, increment 2)

**Status:** authorized by the Architect on 2026-12-14, open. Base revision `73ce1af7f018ddafc5d246a80ff08731ee07c947` (tree `2272ebfab840de3e1e08f513602f22c1de9c996e`), the accepted JSON-inspection gate line.

Requirement: **US-007** - Structured Studio shall link tree, source, and typed values while preserving access to the original text. This increment adds **read-only XML inspection** to the same standalone workbench under `workbenches/structured/`, "against the same source-location and path contract" as JSON (see [workbenches.md](workbenches.md#structured-studio--us-007)). It defines attributes, text nodes, namespaces, CDATA, comments, processing instructions, and mixed content explicitly. HTML is a later increment; editing, persistence, and launcher integration remain out of scope.

The accepted JSON increment-1 battery (`scripts/check-structured.mjs`) must pass unchanged at this phase's head. Any change to the accepted workbench files is additive for JSON: JSON node fields, paths, error offsets, metadata lines, status strings, tree count texts, and variables display values stay exactly as accepted.

## Scope

Authorized paths:

- `workbenches/structured/structured-core.js` - additive: `parseXml`, `detectFormat`, `parseDocument`; `getNode`, `flattenNodes`, `findMatches` extended to XML trees.
- `workbenches/structured/structured-ui.js` - additive: format detection/selection, XML tree/inspector/variables rendering.
- `workbenches/structured/index.html` - additive: `#st-format` select and XML type-filter options.
- `scripts/check-structured-xml.mjs` - new independent battery, authored by the Architect.
- `scripts/fixtures/structured-xml/` - new synthetic fixtures.
- Documentation updates at the gate: this handoff's gate record and the roadmap row.

**Frozen, do not modify:** `scripts/check-structured.mjs`, `scripts/fixtures/structured/**`, `docs/handoffs/structured-json-inspection.md`, and every other file outside the paths above (`launcher/`, `adapters/`, `contracts/`, `model/`, the other workbenches, peers, accepted batteries, packaging).

Out of scope: HTML parsing, DTDs and entity declarations (DOCTYPE internal subsets are refused), external entity or network resolution, XPath queries, schema validation, editing or write-back, save/export, persistence, launcher integration, streaming, and size caps.

## Behavior contract

1. **Format detection and dispatch.** `detectFormat(text)` skips a leading U+FEFF and XML whitespace (space, tab, LF, CR); it returns `"xml"` when the next code unit is `<` and `"json"` otherwise (including empty text and JSON scalar roots). `parseDocument(text, format)` accepts `format` `"auto" | "json" | "xml"` (default `"auto"`); `"auto"` calls `detectFormat`. A successful result is `{ ok:true, root, hadBom, nodeCount, format }` where `format` is `"json"` or `"xml"`. A failed result is `{ ok:false, error, format }` where `format` is the attempted format (for `"auto"`, the detected one), and an unknown format argument returns `{ ok:false, error:{ message, offset:0, line:1, column:1 } }`. `parseXml` and `parseJson` keep their individual results (`parseXml` has no `format` field).
2. **Lossless source model (same as JSON).** Every XML node records `start` and `end` as 0-based UTF-16 code-unit offsets into the exact source string (`start` inclusive, `end` exclusive), `raw` as `text.slice(start, end)`, and 1-based `line`/`column` at `start` using the same line-break rule (CRLF, LF, and a lone CR each break a line). A leading U+FEFF sets `hadBom` and is skipped for parsing; the document node spans offset 0 to `text.length`. The source view shows the original text verbatim (including CRLF and lone CR) in the `<pre>` and highlights the selected node's raw span exactly.
3. **XML grammar (namespaces 1.0, well-formed, namespace-well-formed subset).** The input must contain exactly one root element, optionally preceded by an XML declaration `<?xml ...?>` (only at the very start after an optional BOM, with no preceding whitespace, at most once), one `<!DOCTYPE ...>` without an internal subset, comments `<!-- ... -->`, and processing instructions `<?target ...?>`; only XML whitespace, comments, and processing instructions may follow the root element. Whitespace outside the root element is not a node. Inside elements the content is character data, child elements, CDATA sections `<![CDATA[ ... ]]>`, comments, and processing instructions, in any mixed order.
   - Names use the pragmatic rule: a name starts with an ASCII letter, `_`, `:`, or any code unit >= 0xA0, and continues with those plus ASCII digits, `.`, and `-`. A qualified name (element or attribute) must contain at most one `:` and must not start or end with `:`.
   - Character data and attribute values expand the five predefined entities (`&lt; &gt; &amp; &apos; &quot;`) and character references `&#digits;` and `&#xhex;` (decimal/hex, any case for `x`/hex digits). A numeric reference must resolve to a valid XML character (U+0009, U+000A, U+000D, U+0020..U+D7FF, U+E000..U+FFFD, U+10000..U+10FFFF); any other named entity, a malformed or unterminated reference, or an invalid character reference is an error. Literal C0 control characters other than tab, LF, and CR (U+0000..U+0008, U+000B, U+000C, U+000E..U+001F) are errors anywhere in the document. The literal sequence `]]>` is not allowed in character data.
   - Decoded values (`value` of text, CDATA, comment, processing instruction, declaration, doctype, and attribute) normalize literal line ends: each `\r\n` and each lone `\r` becomes `\n`; `raw` is never normalized. Attribute values additionally apply CDATA attribute-value normalization: each literal tab, LF, or CR (and CRLF pair) becomes one space, while character references such as `&#10;` produce the referenced character unchanged. Single-quoted and double-quoted attribute values are both accepted; an unserialized `<` in an attribute value is an error.
   - Attribute values may use either quote; `=` with optional surrounding whitespace separates name and value; attributes are separated from the element name and each other by whitespace; duplicate raw qualified attribute names are errors, and two attributes that resolve to the same namespace URI and local name are errors.
   - An element's namespace declarations (`xmlns` for the default namespace, `xmlns:prefix` for a prefix) apply to that element and its attributes and children. `xmlns=""` un-declares the default namespace (no namespace). The prefix `xml` is implicitly bound to `http://www.w3.org/XML/1998/namespace`; the prefix `xmlns` is bound to `http://www.w3.org/2000/xmlns/`. An undeclared prefix on an element or attribute name is an error.
   - End tag names must match the matching open element's qualified name exactly. Comments may not contain `--` and may not end with `-`; processing instruction targets may not equal `xml` in any case (the only legal `xml` declaration form is the leading declaration); a DOCTYPE with an internal subset `[` is refused with an error; any other `<!` markup (including a DOCTYPE inside an element) is an error reported at its `<`. DOCTYPE content (name and optional external identifier) is recorded, not resolved; no DTD is loaded and no external resource is ever fetched.
4. **Fail-closed parsing with position.** `parseXml(text)` returns `{ ok:true, root, hadBom, nodeCount }` or `{ ok:false, error:{ message, offset, line, column } }` with no partial tree. The parser uses an explicit stack (no recursion proportional to nesting depth). Error offsets: unexpected end of input, an unclosed element, an unclosed comment/CDATA/PI/attribute/element tag, `<?xml` without `?>`, and a malformed DOCTYPE at end of input are reported at `text.length`; a mismatched end tag at the start of the closing tag's name; duplicate attribute and duplicate expanded attribute name at the later attribute's name start; undeclared prefix and invalid qualified name at the offending element/attribute name start; unknown or malformed entity and character reference at the `&`; invalid comment (`--` in the body) at the first `--` in the comment body; an invalid character at that code unit; `]]>` in character data at its first `]`; `<` in an attribute value at that `<`; unquoted attribute value at the offending value start; missing `=` at the offending code unit; a DOCTYPE internal subset at the `[`; an XML declaration or `xml` PI target not at the document start at its `<`; non-whitespace text outside the root element at the first such code unit; a second root element at its `<`; a stray end tag or an unexpected `<` (followed by neither a name start, `/`, `!`, nor `?`) at its `<`; no root element (empty or only prolog constructions/whitespace) at `text.length`. The exact reference offsets for the fixtures and inline cases are pinned by the battery.
5. **Node model (XML).** Every node has the common fields `kind`, `path`, `name`, `key`, `index` (`null`), `start`, `end`, `line`, `column`, `raw`, `value`, `childCount`, `duplicate` (`false`). Kinds and extra fields:
   - `document`: `name` `"(document)"`, `key` `null`, `value` `null`, `start` 0, `end` `text.length`, `childCount` = `children.length`, `children` in document order (declaration, doctype, comments, processing instructions, the root element, trailing comments/processing instructions). Path `$`.
   - `element`: `name` = `key` = qualified name as written; `value` `null`; `prefix` (string or `null`), `localName`, `namespaceUri` (string or `null`); `attributes` (in document order) and `children` (in document order); `childCount` = `children.length` (attributes are not counted in `childCount`); span covers `<` of the start tag through `>` of the end tag (or `/>`). Attributes are not part of `children`.
   - `attribute`: `name` `"@" + qname`; `key` = qname; `value` = normalized decoded value; `prefix`, `localName`, `namespaceUri`, `isNamespaceDeclaration` (boolean); `keyStart`/`keyEnd` = the attribute name token, `valueStart`/`valueEnd` = the quoted value literal including quotes; `start`/`end` cover the whole attribute from the first name code unit through the closing quote; `childCount` 0. Namespace declaration attributes have `namespaceUri` `http://www.w3.org/2000/xmlns/`, `isNamespaceDeclaration: true`; `xmlns` has `prefix: null`, `localName: "xmlns"`; `xmlns:p` has `prefix: "xmlns"`, `localName: "p"`. A prefix declared as an attribute is in scope for that same element's name and attributes.
   - `text`: `name` `"#text"`, `key` `null`, `value` = decoded text; span covers the maximal character-data run between markup, including the raw entities it contains; adjacent character data split by an entity is one node. `childCount` 0.
   - `cdata`: `name` `"#cdata"`, `key` `null`, `value` = literal content of the section (line ends normalized, no entity expansion); span covers `<![CDATA[` through `]]>`; `childCount` 0.
   - `comment`: `name` `"#comment"`, `key` `null`, `value` = body between `<!--` and `-->` (line ends normalized); span covers the whole comment; `childCount` 0.
   - `processing-instruction`: `name` `"?" + target`, `key` = target, `value` = data after the target (empty string when none, line ends normalized); span covers `<?` through `?>`; `childCount` 0.
   - `declaration`: `name` `"#declaration"`, `key` `null`, `value` = trimmed declaration body after `<?xml` up to `?>` (line ends normalized); span covers `<?xml` through `?>`; `childCount` 0.
   - `doctype`: `name` `"#doctype"`, `key` `null`, `value` = trimmed body after `<!DOCTYPE` up to `>` (line ends normalized); span covers `<!DOCTYPE` through `>`; `childCount` 0.
6. **Unambiguous XML paths.** The document node is `$`. Each child appends a segment to its parent path:
   - element: `/` + qualified name, followed by `[k]` (1-based, document order) when the parent has more than one child element with that exact qualified name; the index is omitted when the name is unique among the parent's child elements;
   - attribute: `/@` + qualified name (attributes are unique per element after item 3's checks);
   - text: `/text()`, followed by `[k]` when the parent has more than one text child;
   - cdata: `/cdata()` with `[k]` when there is more than one cdata child; comment: `/comment()` with `[k]` when more than one comment child; processing-instruction: `/processing-instruction()` with `[k]` (1-based among processing-instruction children regardless of target) when there is more than one;
   - declaration: `/declaration()`; doctype: `/doctype()` (document children only).
   XML names cannot contain `/`, `@`, `(`, or `)`, so element and attribute segments are unambiguous; the reserved `text()`/`cdata()`/`comment()`/`processing-instruction()`/`declaration()`/`doctype()` segments contain parentheses that cannot appear in an element name. `getNode(root, path)` resolves exact XML paths: a segment without `[k]` resolves only when that element name or child kind is unique among its siblings; `[k]` resolves the k-th such sibling; out-of-range, malformed, or unknown paths return `null`.
7. **Flattened rows (XML).** `flattenNodes(root)` returns one row per node in preorder: for `document`, its `children` in order; for an `element`, the element row, then its `attributes` in order (depth +1), then its `children` in order (depth +1), recursing. Rows keep the JSON shape `{ path, name, type, value, depth, childCount, start, end, line, column, duplicate }` where `type` is `kind`, `value` is the string value for non-containers and `""` for `document`/`element`, `depth` is 0 at the document, and `childCount` equals the node's `childCount` (children only, not attributes). `getNode(root, row.path)` returns a node with the same span, line, column, kind, and name for every row.
8. **Find (XML).** `findMatches` traverses in the same preorder as item 7. Target `"key"` matches nodes whose `key` is not `null` (element and attribute qualified names, and a processing instruction's target); `"value"` matches non-container nodes (`attribute`, `text`, `cdata`, `comment`, `processing-instruction`, `declaration`, `doctype`) by their `value` string; `"any"` matches either; case-insensitive substring by default, case-sensitive when requested; containers (`document`, `element`) never match by value; an empty query matches nothing.
9. **Inspector metadata (XML).** `#st-path` holds the path, `#st-name` the node `name`, `#st-type` the `kind`, `#st-value` the `value` for non-containers and empty for `document`/`element`. `#st-meta` keeps the three common lines (`line L, column C`, `offsets S..E`, `raw: <raw>`) and then:
   - `document`: `children: N`;
   - `element`: `children: N`, `attributes: M`, `name: <qname>`, `local name: <localName>`, `prefix: <prefix or (none)>`, `namespace: <uri or (none)>`;
   - `attribute`: `name: <qname>`, `local name: <localName>`, `prefix: <prefix or (none)>`, `namespace: <uri or (none)>`, `namespace declaration: yes|no`, `characters: N`;
   - `text`, `cdata`, `comment`, `declaration`, `doctype`: `characters: N` (Unicode code points of `value`);
   - `processing-instruction`: `target: <target>`, `characters: N`.
   JSON inspector lines are unchanged.
10. **Three linked views (XML additions).** Existing selection, source highlight, locate, tree find, and variables filtering behavior applies to XML trees unchanged. Additions:
   - Toolbar `#st-format` `<select>` with options `auto` (default), `json`, `xml`; `#st-file`, `#st-load-text`, and the automation `loadText`/`loadBytes` accept `options.format` (default: the select's current value, `"auto"`). A loaded document records `state.format` (`"json"` or `"xml"`), exposed as `getState().format` (`null` before any load). `getState()` otherwise keeps its accepted shape.
   - Tree: `document` and `element` are containers when they have any attributes or children; the document row expands on load (as the JSON root does) and every other container is collapsed. `.node-count` text for XML containers is `children: N` for the document and `children: N, attributes: M` for an element (both numbers always shown on elements). Leaf rows show `.node-value` as `JSON.stringify(value)`. Attributes are rendered as the first child rows of their element (in document order), before the element's `children`. XML rows never carry `data-duplicate`.
   - Variables: one row per flattened node; container display value is `[N children]` for `document` and `{N children, M attributes}` for `element`; leaf display value is `value`. `#st-var-type` gains the options `document`, `element`, `attribute`, `text`, `cdata`, `comment`, `processing-instruction`, `declaration`, `doctype`.
   - Everything else (`#st-summary` text `Nodes: N | Root: <kind> | Source: L chars` with root kind `document`; status strings; `#st-error` line/column format; failed load keeps the previous document) is unchanged.
11. **Dependencies and safety.** No third-party code, no CDN, no `eval`/`new Function`, no HTML-injection APIs, no storage, no network (the XML parser never resolves external entities or DTDs). Every value, name, path, and message enters the DOM through `textContent` or `.value`. Measured timings are recorded before any size claim.

## Module API additions (fixed by the Architect)

`workbenches/structured/structured-core.js` keeps every accepted export and adds:

```js
export function parseXml(text)
// -> { ok:true, root, hadBom, nodeCount } | { ok:false, error:{ message, offset, line, column } }
export function detectFormat(text)        // -> "json" | "xml"
export function parseDocument(text, format = "auto")
// -> { ok:true, root, hadBom, nodeCount, format } | { ok:false, error:{ message, offset, line, column }, format }
```

`flattenNodes(root)`, `findMatches(root, query, options)` and `getNode(root, path)` accept a JSON root (accepted behavior unchanged) or an XML document node (items 6-8).

## Automation surface additions

`window.structuredStudio` keeps every accepted member; `loadText(text, options = {})` and `loadBytes(bytes, options = {})` accept `options.format` (`"auto"`, `"json"`, `"xml"`; default the `#st-format` select value); `getState()` adds `format` (`"json"`, `"xml"`, or `null`). No other member changes.

## Roles

- **Architect** (`opencode/deepseek-v4.1-flash-free`): this handoff, XML fixtures, `scripts/check-structured-xml.mjs`, and the gate record.
- **Primary coder** (Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`): the additive changes in `structured-core.js`, `structured-ui.js`, `index.html`.
- **QA/QC** (`opencode/gpt-6-luna`): independent battery run, hands-on XML and JSON regression checks in both engines on the frozen candidate.
- **Auditor** (Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`): scope, contract conformance, and evidence review.

## Acceptance evidence

| ID | Check | Expected evidence |
| --- | --- | --- |
| `STX-SELF-01` | Battery self-check | Battery tracked, clean tree, HEAD/tree and file/fixture SHA-256 recorded, `--expect-head` honored |
| `STX-DISPATCH-01` | Format detection and dispatch | `detectFormat` for XML/JSON/BOM/whitespace/empty; `parseDocument` auto returns the detected format and result; explicit json/xml override; invalid format rejected |
| `STX-PARSE-01` | Catalog parse and node model | 29 nodes; declaration, comment, catalog element, namespaces, attributes, children, empty element; exact spans/lines/columns; `raw` slices; values |
| `STX-MIXED-01` | Mixed content | Text, element, CDATA, comment, processing instruction and text children in document order; exact values, spans, and single/multi occurrence paths; CDATA literal content; PI target and data |
| `STX-ENT-01` | Entities and normalization | Predefined entities, decimal/hex/astral character references, single and double quoted attributes, attribute-value whitespace normalization with character-reference LF preserved, literal line-end normalization with CRLF/lone CR, raw kept exact |
| `STX-NS-01` | Namespaces | Default, prefixed, redeclared, un-declared default namespace; unprefixed attribute has no namespace; `xml` prefix implicit; `xmlns` declaration nodes with flags and URI; undeclared prefix rejected |
| `STX-PROLOG-01` | Prolog and epilog | Declaration, doctype, PI, comment before root; comment, PI after root; document children order and paths; declaration/doctype/PI values; trailing whitespace ignored |
| `STX-PATH-01` | Path grammar and round trip | Repeated sibling elements indexed `[k]`; single vs multiple text node paths `text()` / `text()[k]`; attributes `/@name`; `getNode` resolves every flattened path and rejects the bare duplicated name and malformed paths; no two nodes share a path |
| `STX-BOM-01` | BOM and decoding | `parseXml` on BOM-prefixed text sets `hadBom` and starts the document at 0 with the root after the BOM; `decodeUtf8` strips a BOM from BOM bytes and keeps CRLF; invalid UTF-8 rejected |
| `STX-CRLF-01` | CRLF line and column accounting | CRLF fixture line/column for root, attribute, and text; decoded line endings normalized to LF; raw spans keep CRLF |
| `STX-ERR-01` | Fail-closed errors with position | Every invalid fixture and inline case returns `ok:false` with the pinned offset and matching `lineColumn`; no partial tree; messages non-empty |
| `STX-DEEP-01` | Iterative depth | 3,000-deep nested elements parse, flatten, find, and resolve by path without overflow |
| `STX-FLAT-01` | Flattened rows | Preorder runs document, element, attributes, children; depths; `childCount` excludes attributes; container rows have empty value; `getNode` matches every row |
| `STX-FIND-01` | XML search | Key target matches element, attribute, and PI keys; value target matches leaf values only; case sensitivity; preorder; empty query; containers never match by value |
| `STX-PERF-01` | Measured cost | Parse, flatten, and find timings on small and large generated XML recorded; bounds generous |
| `STX-UI-01` | Static page checks | All 22 required ids once including `st-format`; `#st-format` options; `#st-var-type` XML options; no forbidden APIs; core exports present |
| `STX-BRW-01` | Chromium page behavior | Format select; load catalog/mixed/ns fixtures by file and text; tree counts, attribute-first children, expand/collapse, row click selects only that node; inspector fields and XML metadata; source highlight and offset locate; variables table, XML type filter, filters; tree find; sibling index paths; failed XML load keeps the prior document; JSON still loads and works afterwards; zero page errors |
| `STX-BRW-02` | Firefox page behavior | Same assertions in the second engine |
| `STX-REG-01` | JSON regression | `scripts/check-structured.mjs` passes unchanged at this head: 14 pass / 0 fail / 0 unrun in browser mode, or 12 pass / 0 fail / 2 unrun without browser |

Rows that cannot run on a host are recorded `unrun` or `blocked` with the reason and are never upgraded later.

## Rollback

The change is additive. Reverting the phase branch to `73ce1af` restores the accepted JSON workbench exactly; the accepted JSON battery and fixtures were not modified. The rehearsal is `git diff --name-only 73ce1af..HEAD`, which must list only the authorized paths plus this handoff.
