# Structured Studio read-only JSON inspection (US-007, increment 1)

**Status:** accepted by the Architect on 2026-12-14 at candidate `2abacbcd0bdb74ac56b23d2e2ea63b9cea7f48c9` (tree `c9d82b0b22e8e765eca0e0b431ba246235890e4e`). Base revision `71eda34f7c8c15d9a1f1c4e5eebb5e93bdd51047` (tree `d7aceb6846aaab5cb528c7d88afd5a21394be970`), the accepted CSV launcher-integration gate line.

Requirement: **US-007** - Structured Studio shall link tree, source, and typed values while preserving access to the original text. This first increment delivers **read-only JSON inspection** as a standalone workbench under `workbenches/structured/`, designed rather than ported: there is no owner prototype and no peer repository for Structured Studio. US-001, US-003, and US-005 remain unclaimed because the workbench is standalone; launcher integration, persistence, and editing are later increments.

The contract follows the proposal in [workbenches.md](workbenches.md#structured-studio--us-007): Tree (expand objects/arrays, child counts, find keys or values), Source (original text preserved, highlight the source range for a selected node, parse errors with location), and Inspector / Variables (path, name, type, value, metadata; a filterable flattened path/type/value table), with selection synchronized across the three views.

## Scope

Authorized paths:

- `workbenches/structured/structured-core.js` - new pure JSON parser, path builder, flattener, finder.
- `workbenches/structured/structured-ui.js` - new page logic and automation surface.
- `workbenches/structured/index.html` - new page markup and required ids.
- `scripts/check-structured.mjs` - new independent battery, authored by the Architect.
- `scripts/fixtures/structured/` - new synthetic fixtures (no real or personal data).
- Documentation updates at the gate: this handoff's gate record and the roadmap row.

Out of scope: XML and HTML parsing, any editing or write-back, save/export, persistence, launcher integration, transfer and execution, streaming, schema validation, search over raw source text, locale or number coercion, and any change to existing workbenches, `launcher/`, `adapters/`, `contracts/`, `model/`, peers, accepted batteries, or release packaging.

## Behavior contract

1. **Lossless source model.** The workbench never rewrites the original text. Every node records `start` and `end` as 0-based UTF-16 code-unit offsets into the exact source string with `start` inclusive and `end` exclusive, covering the value token with no surrounding whitespace; `raw` is `text.slice(start, end)`; `line` and `column` are 1-based at `start`. Line breaks are `\r\n`, `\n`, or a lone `\r`, each counting as one line break; column counts code units from the start of the line. The source view shows the original text verbatim, including CRLF and lone CR; a UTF-8 BOM is recorded, not silently merged into the text (see item 3).
2. **Strict JSON grammar (RFC 8259).** Whitespace is only space, tab, LF, and CR. Values are object, array, string, number, `true`, `false`, or `null`. Numbers match `-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?` exactly. Strings are double-quoted; escapes are `\" \\ \/ \b \f \n \r \t` and `\uXXXX` (four hex digits); unescaped code units U+0000..U+001F are errors. A trailing comma, a single-quoted string, a comment, `+` or leading zero in a number, `NaN`, `Infinity`, a bare `.5` or `1.`, trailing content after the root value, an unterminated string/array/object, or an empty document is an error. Exactly one root value is allowed. Duplicate object keys are **not** an error (item 5).
3. **Fail-closed parsing with position.** `parseJson(text)` returns `{ ok:true, root, hadBom, nodeCount }` or `{ ok:false, error:{ message, offset, line, column } }` with no partial tree. A leading U+FEFF is recorded as `hadBom: true` and skipped for parsing; offsets remain relative to the passed text. Syntax errors carry an offset at the offending code unit (for example the extra digit of `01`, the `e` of `1e`, or the quote of a single-quoted string), or at the start of the offending number token where the token as a whole is malformed (`1.` reports the start of the number), and at the end of input (`text.length`) for an unexpected end; `line`/`column` are computed by the same rule as item 1; the message is a short human-readable phrase. The exact offsets for the fixtures and inline cases are pinned by the battery. The parser uses an explicit stack, not recursion proportional to nesting depth, so a deeply nested document parses without a stack overflow.
4. **Node model.** Every node has `kind` (`"object" | "array" | "string" | "number" | "boolean" | "null"`), `path`, `name`, `key` (the decoded key for an object member, otherwise `null`), `index` (the array index for an array element, otherwise `null`), `start`, `end`, `line`, `column`, `raw`, `value`, `childCount`, and `duplicate` (boolean, see item 5). `name` is the decoded key for an object member, `"[" + index + "]"` for an array element, and `"(root)"` for the root. `value` is the decoded string value for `string`, the exact lexeme for `number`, `"true"`/`"false"` for `boolean`, `"null"` for `null`, and `null` for `object`/`array`. `childCount` is the number of members/items for containers and `0` for scalars. Object nodes carry `members` (the member value nodes in document order) and `duplicateKeys` (decoded keys that occur more than once among the members, in order of first occurrence); array nodes carry `items` in order. Object member nodes additionally carry `keyStart` and `keyEnd`, the span of the quoted key token including its quotes. Numbers are never converted to a JavaScript number in any value field.
5. **Duplicate keys.** Every member is a separate node, kept in document order, never merged or dropped. Among siblings sharing the same decoded key, `duplicate` is true for each and an occurrence suffix disambiguates the path (item 6). Metadata in the inspector names the occurrence.
6. **Unambiguous paths.** The root path is `$`. A child of an array at index `i` appends `[i]`. A child of an object with decoded key `k` appends:
   - `"." + k` when `k` matches `^[A-Za-z_][A-Za-z0-9_]*$` (which contains no `#`, `.`, `[`, `]`, or space);
   - `["<escaped>"]` otherwise, where `"` becomes `\"`, `\` becomes `\\`, and control code units U+0000..U+001F become `\n`, `\r`, `\t`, `\b`, `\f`, or `\u` followed by four lowercase hex digits; every other code unit, including non-ASCII, `#`, `.`, `[`, and `]`, is literal.
   When a key occurs more than once among its siblings, every occurrence appends `#` followed by its 1-based occurrence number after the member segment (for example `$.a#1`, `$["a.b"]#2`). Because a dot-form key never contains `#` and a quoted key keeps `#` inside the quotes, `$.a#1` (first `a`) and `$["a#1"]` (literal key `a#1`) are distinct and unambiguous. `getNode(root, path)` returns the node for an exact path.
7. **Flattened rows.** `flattenNodes(root)` returns one row per node in document preorder: `{ path, name, type, value, depth, childCount, start, end, line, column, duplicate }` where `type` is `kind`, `depth` is 0 at the root, and `value` is the scalar `value` or `""` for containers. `getNode(root, row.path)` returns a node whose span and location equal the row's.
8. **Find keys and values.** `findMatches(root, query, options)` returns `{ ok:true, matches: string[] }` with node paths in document preorder, or `{ ok:true, matches: [] }` for an empty query. `options` is `{ target?: "key" | "value" | "any", caseSensitive?: boolean }`, defaults `"any"` and `false`. `"key"` matches the decoded `key` of object members only; `"value"` matches the scalar `value` of non-container nodes (case folding applies to the compared strings); `"any"` matches either. Containers match through their key only, never through a value.
9. **Typed inspector metadata.** Selecting a node shows its path, name, type, value (exact string characters, exact number lexeme, or `true`/`false`/`null`; empty for containers), and metadata lines that always include `line L, column C`, `offsets S..E`, and `raw: <raw>`. Node-specific lines: containers show `children: N` (object also `duplicate keys: <comma-separated or none>`), arrays show `items: N`, strings show `characters: N` (Unicode code points), numbers show `lexeme: <raw>`, `integer: yes|no` (true when the lexeme has no fraction or exponent), and `safe integer: yes|no` (true only for an integer lexeme whose exact integer value lies within +/-9007199254740991), and a duplicate member adds `duplicate: occurrence K of M`.
10. **Three linked views.** The page shows the tree (expandable nodes with toggle buttons, child counts as `N keys` / `N items`, lazy children rendered only while expanded, exactly one row with `aria-selected="true"`), the source (verbatim original text with exactly the selected node's `raw` span wrapped in the highlight), and the Inspector and Variables table. Selecting a node anywhere (tree row click, Variables row click, or a source offset) synchronizes all views: the tree expands ancestors and marks the row selected, the source highlight is the node's exact span, the Inspector shows the node, and the matching Variables row is marked selected. A collapsed container's children are not present in the DOM until an ancestor is expanded; selecting a deep path expands every ancestor. The source view is a `<pre>` (not a textarea) so CRLF and lone CR are preserved byte-for-byte; changing source text happens only through loading a new document, never through in-place editing.
11. **Tree find and Variables filter.** The tree find box computes item 8 matches over keys and values, expands ancestors of matches, marks matching rows with `data-match="true"`, and reports the count. The Variables table lists every flattened row and filters by substring over the displayed path, type, and value cells (case-insensitive) and by an exact type selector, both combined. Hidden rows stay in the DOM with `hidden` set.
12. **Errors never replace a good document.** A failed load (parse or decode) leaves the previously loaded document unchanged in every view, reports the failure in `#st-error` - `line L, column C: <message>` for a parse failure and `Decode failed: <message>` for a decode failure (the byte offset stays on the error object) - and states in the status line that the previous document is unchanged. With no previous document, nothing is loaded. Loading a valid document clears the error.
13. **Dependencies and safety.** No third-party code, no CDN, no `eval` or `new Function`, no HTML-injection APIs (`innerHTML`, `insertAdjacentHTML`, `document.write`), no `localStorage`/`sessionStorage`/cookies, no network. Every value, key, path, and message enters the DOM through `textContent` or `.value`. Browser support is Chromium and Firefox on this host, as observed. Measured timings on representative inputs are recorded before any size claim.

## Module API (fixed by the Architect; the battery imports it directly)

`workbenches/structured/structured-core.js` is an ES module with no dependencies, no DOM, and no module-level mutable state, matching `workbenches/csv/csv-core.js` in style.

```js
export function parseJson(text)
// -> { ok:true, root, hadBom, nodeCount } | { ok:false, error:{ message, offset, line, column } }
export function flattenNodes(root)
// -> Row[]   Row = { path, name, type, value, depth, childCount, start, end, line, column, duplicate }
export function findMatches(root, query, options)
// options: { target?: "key" | "value" | "any", caseSensitive?: boolean }
// -> { ok:true, matches: string[] }
export function getNode(root, path)      // -> node | null
export function lineColumn(text, offset) // -> { line, column }
export function numberInfo(lexeme)
// -> { lexeme, integer: boolean, safeInteger: boolean }
// integer: true when the lexeme has no fraction part and no exponent part.
// safeInteger: true only for an integer lexeme whose exact integer value lies
// within +/-9007199254740991 (for example "-0" is an integer and safe).
export function decodeUtf8(bytes)
// -> { ok:true, text, hadBom } | { ok:false, error:{ message, offset } }
// Strict UTF-8 decode of a Uint8Array; a leading EF BB BF is recorded as hadBom
// and removed from text; invalid UTF-8 fails closed with the byte offset.
```

## Page ids and automation surface

Required ids in `workbenches/structured/index.html`, each present once: `st-file`, `st-input`, `st-load-text`, `st-source`, `st-locate-source`, `st-error`, `st-status`, `st-summary`, `st-tree`, `st-tree-find`, `st-tree-find-status`, `st-inspector`, `st-path`, `st-copy-path`, `st-name`, `st-type`, `st-value`, `st-meta`, `st-variables`, `st-var-filter`, `st-var-type`.

Tree contract: each rendered node row is `[data-path="<path>"]` with `role="treeitem"`, `data-kind="<kind>"`, `aria-selected="true"` only on the selected row, `data-duplicate="true"` on duplicate members, and `data-match="true"` on find matches. Containers have a `button[data-toggle="<path>"]` with `aria-expanded`; children live inside a group container that exists only while expanded. Clicking a row's toggle button toggles that container's expansion (and selects nothing); clicking anywhere else on the row selects the node, so the row element itself carries the select handler. The node name element carries class `node-name`, the scalar preview class `node-value`, the child count class `node-count` with text `N keys` or `N items`, and a duplicate marker class `node-dup` with text `duplicate #K` (1-based occurrence).

Variables contract: `#st-variables tbody tr[data-path="<path>"]` for every flattened row in document preorder, three cells (path, type, value); container value cells show `{N keys}` or `[N items]`; the selected row carries `aria-selected="true"`.

Inspector contract: `#st-path` is an `<input readonly>` holding the path; `#st-copy-path` copies it when the clipboard API exists and never throws; `#st-name`, `#st-type`, `#st-value` hold the item 9 text; `#st-meta` holds one child `<div>` per metadata line in item 9 order. `#st-var-type` options are `all`, `object`, `array`, `string`, `number`, `boolean`, `null`.

`window.structuredStudio` exposes:

```js
loadText(text)         // -> { ok:true } | { ok:false, error }
loadBytes(bytes)       // -> { ok:true, hadBom } | { ok:false, error }
getState()             // -> { loaded, source, selected, error, hadBom, nodeCount, rootKind, treeMatches }
selectNode(path)       // -> { ok:true } | { ok:false, error:{ code, message } }
selectAtOffset(offset)// -> { ok:true, path } | { ok:false, error:{ code, message } }
flatten()              // -> Row[]
getNode(path)          // -> deep copy of the node, or null
matches(query, options)// -> findMatches result
treeFind(query)        // sets the find box, applies it, returns the matches array
filterVariables(query, type) // sets both controls, applies them
```

`selectAtOffset(offset)` chooses the deepest node whose span contains the offset (`start <= offset < end`), expands ancestors, and selects it; an offset outside every node returns `{ ok:false, error:{ code:"#VALUE!", ... } }`. `#st-locate-source` performs the same selection for the current DOM selection inside `#st-source` (the start of the selection range), or reports `Select text in the source first.` in `#st-status` when the selection is not inside the source view. `selectNode(path)` for an unknown path returns `{ ok:false, error:{ code:"not-found", message } }` and changes nothing. `getState().treeMatches` is the current tree-find match list; `getState().selected` is the selected path or `null`; `getState().error` is the last load error or `null` (cleared by a successful load).

`#st-status` texts: `No document loaded.` initially and after a failed first load; `Loaded <N> nodes (root <kind>).` after a successful load; `Selected <path>.` after selecting; `Load failed; the previous document is unchanged.` after a failed load with a document present; `Path ready to copy.` immediately after the copy button and `Copied path.` when the clipboard write resolves (a rejection or a pending promise leaves `Path ready to copy.`); `Select text in the source first.` for the locate button; `No node at that offset.` when the locate offset maps to nothing. `#st-tree-find-status` shows `<N> matches`, `No matches` when a non-empty query matches nothing, and `No filter` when the query is empty. `#st-error` shows `line L, column C: <message>` or is empty. `#st-summary` shows `Nodes: <nodeCount> | Root: <kind> | Source: <source.length> chars` when a document is loaded and is empty otherwise. On a successful load the root row is expanded, every other container is collapsed, and the selection is cleared; `#st-input` is a plain textarea used with `#st-load-text` to load typed text through `loadText`, and it is not the source view.

## Roles

- **Architect** (`opencode/deepseek-v4.1-flash-free`): this handoff, fixtures, `scripts/check-structured.mjs`, and the gate record.
- **Primary coder** (Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`): `structured-core.js`, `structured-ui.js`, `index.html`.
- **QA/QC** (`opencode/gpt-6-luna`): independent battery run, hands-on browser checks in both engines on the frozen candidate.
- **Auditor** (Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`): scope, contract conformance, and evidence review.

## Acceptance evidence

| ID | Check | Expected evidence |
| --- | --- | --- |
| `ST-SELF-01` | Battery self-check | Battery tracked, clean tree, HEAD/tree/file/fixture SHA-256 recorded, `--expect-head` honored |
| `ST-PARSE-01` | Strict JSON grammar and offsets | Nested fixture parses with exact node count; every sampled span, line, and column equals the source slice; whitespace-only root; escaped and Unicode strings decode exactly; BOM parsed with `hadBom` and root offset 1 |
| `ST-PARSE-02` | Exact numeric lexemes and string raw/decoded | Numbers keep their exact lexeme (30-digit integer, `1e400`, `-0`, long decimal, `1e308`) with exact `integer` and `safe integer` metadata; strings keep decoded value and raw span |
| `ST-PATH-01` | Unambiguous path grammar | Escaped-key fixture yields the exact path list: dot identifiers, quoted keys for dot/space/quote/backslash/unicode/empty/numeric/`#`/bracket/newline keys, and array indices |
| `ST-DUP-01` | Duplicate keys preserved and disambiguated | Both/all duplicates in document order, `duplicateKeys` per object, `#1`/`#2`/`#3` suffix paths, `$["c#1"]` distinct from `$.a#1`, nested duplicate paths, `getNode` returns the right member |
| `ST-ERR-01` | Fail-closed errors with position | Every malformed fixture and inline input returns `ok:false` with `offset`/`line`/`column` at the offending code unit (or end of input), `lineColumn(text, offset)` agrees, and no partial tree is returned |
| `ST-DEEP-01` | Iterative robustness | 5,000-deep nested arrays parse, flatten, find, and resolve by path without throwing or overflowing |
| `ST-BOM-01` | UTF-8 decoding | `decodeUtf8` strips and records a BOM, preserves CRLF and lone CR, and rejects invalid UTF-8 with a byte offset |
| `ST-FLAT-01` | Flattened rows and path round trip | Preorder, depth, type, value, child count, and duplicate flags match the tree; `getNode(root, row.path)` matches every row span |
| `ST-FIND-01` | Key and value search | Target key/value/any, case sensitivity, preorder, empty query, containers matched only by key, duplicates matched individually |
| `ST-PERF-01` | Measured inspection cost | Parse, flatten, and find timings recorded on a small and a large generated document; claims use only measured numbers |
| `ST-UI-01` | Static page checks | Each required id once; no `eval`/`new Function`/HTML-injection API/storage/network; `<pre id="st-source">`; `structuredStudio` surface present |
| `ST-BRW-01` | Chromium page behavior | Load via file input and text input, tree expand/collapse with lazy children and counts, selection sync across tree/inspector/source/variables, source-range locate, tree find, variable filters and type filter, duplicate markers, big-number value, inert HTML, failed load leaves previous document, zero page errors |
| `ST-BRW-02` | Firefox page behavior | Same assertions in the second engine |

Rows that cannot run on a host are recorded `unrun` or `blocked` with the reason and are never upgraded later.

## Freeze and evidence

Freeze one candidate commit before QA. Evidence lives outside the checkout per run: report JSON with a SHA-256, stdout and stderr, browser versions, file and fixture hashes. QA and the Auditor review the same frozen candidate; a fix after review changes the candidate and re-runs the affected rows.

## Rollback

Every product path is new (`workbenches/structured/`, `scripts/fixtures/structured/`, `scripts/check-structured.mjs`); reverting the phase branch to `71eda34` removes the increment exactly. No existing workbench, launcher, adapter, contract, model, peer, accepted battery, or packaging byte changes. The rehearsal is `git diff --name-only 71eda34..HEAD`, which must list only the authorized paths plus this handoff.

## Gate evidence

**Decision: accepted** on candidate `2abacbcd0bdb74ac56b23d2e2ea63b9cea7f48c9` (tree `c9d82b0b22e8e765eca0e0b431ba246235890e4e`) on `phase/structured-increment1`, based on `71eda34` (tree `d7aceb6846aaab5cb528c7d88afd5a21394be970`). The candidate adds the standalone Structured Studio read-only JSON workbench (`structured-core.js`, `structured-ui.js`, `index.html`), twenty synthetic fixtures, and the independent battery. No existing file changes; `launcher/`, `adapters/`, `contracts/`, `model/`, the other workbenches, the peers, and the packaging are byte-identical to the base. This gate record is a docs-only child of the candidate and changes no verified byte.

**Role and model trace.** Architect `opencode/deepseek-v4.1-flash-free` against the configured `openai/gpt-6.2-sol` default; primary coder Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`; QA `opencode/gpt-6-luna`; Auditor Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`. Neither reviewer contributed to the workbench; the handoff, fixtures, and battery are Architect-authored. A secondary coder was not used.

**Environment.** Windows 11 native, Node `v24.20.0`, Playwright `1.65.1`; Chromium `159.0.8154.6`, Firefox `159.0`.

**Frozen evidence.** Architect battery at the accepted revision: 14 pass / 0 fail / 0 unrun, report SHA-256 `24557a0a90df800c15cdcf2e33d711c957cb4ea4ae349b3631148de187dc43c3` (`C:\Users\jmc53\AppData\Local\Temp\opencode\structured-probe4\structured-report.json`); 79 assertions per browser engine, zero page errors. QA independently reproduced 14/0/0 at the same head (report SHA-256 `88442ef4cbbcfb7c0e6ebcbd17bb47fdf7f50211a58a0ca094386a5728da4fc0`). Measured on 50,000 records (3,625,006 characters, 400,001 nodes): parse 313.3 ms, flatten 63.8 ms, find 21.9 ms (QA: 310.7 / 66.5 / 20.1 ms); on 1,000 records (63,506 characters, 8,001 nodes): parse 11.2 ms, flatten 2.4 ms, find 1.9 ms (QA: 10.1 / 2.9 / 1.7 ms). Release claims use only these measurements.

**Acceptance rows.** `ST-SELF-01`, `ST-PARSE-01`, `ST-PARSE-02`, `ST-PATH-01`, `ST-DUP-01`, `ST-ERR-01`, `ST-DEEP-01`, `ST-BOM-01`, `ST-FLAT-01`, `ST-FIND-01`, `ST-PERF-01`, `ST-UI-01`, `ST-BRW-01`, and `ST-BRW-02` all pass at the frozen revision. No row is `unrun`, blocked, or carried over.

**Defects found and fixed before freeze.** A tree row click on a nested node selected the root: child rows render inside the expanded parent row and the click bubbled to every ancestor row handler (fixed at `2cee6d2` with `event.stopPropagation()`; the coder bridge failed twice on this one-line change - schema errors, then deadline - so the Architect applied it and the battery verifies it). The copy button wrote its status only inside the clipboard promise callbacks, which can stay pending in headless Chromium (fixed at `2abacbc` by the coder bridge: `Path ready to copy.` synchronously, `Copied path.` on resolution). Two battery expectation corrections preceded them: the perf node-count formula is `1 + n*8` records-to-nodes (`2fbf3ef`), and the Variables filter expectation includes the container display value `[2 items]` so `$.tags` matches the query `items` (`d826f05`).

**Independent review.** QA (`opencode/gpt-6-luna`) returned PASS with no defects after reproducing the battery, running independent core probes (line/column mixes, escapes, `-0`/`0e0`/`1E+2`, empty containers, BOM, error offsets, path uniqueness under duplicates/exotic keys/array positions, 20,000-level nesting) and browser probes in both engines (deep row click selection, escaped-key selection, duplicate paths, precise 57-character lexeme, CRLF preservation, parse failures keeping the previous document, inert HTML), and confirming the rollback rehearsal lists 25 added paths only. The Auditor (`mistral-large-4-0`) returned PASS across all 13 contract items and 14 rows (reply SHA-256 `93FBC3ED49FE0C2310FC1190769725F3036A710975749206F191D33DBF7E3AE8`, `C:\Users\jmc53\AppData\Local\Temp\opencode\structured-audit-ev\mistral-audit-20261214-210010.md`). Its two low notes were contract-wording ambiguities - the decode-failure `#st-error` text (`Decode failed: ...` rather than `line L, column C: ...`) and the offset for a wholly malformed number token (`1.` reports the token start) - both clarified in this handoff at the docs-only gate child; no code changed. QA noted the `escaped-keys.json` fixture keeps the quote and dot keys separate and tested a combined key synthetically with no defect.

**Deferred items.** XML and HTML inspection, any editing or write-back, save/export, persistence, launcher integration, transfers, execution, schema validation, search over raw source text, and the request/file size caps remain out of this gate. Owner: Architect. Next decision point: the XML increment handoff. US-007 remains partial: the JSON inspection increment is delivered; US-001, US-003, and US-005 remain unclaimed because the workbench is standalone. `ST-BRW-01` and `ST-BRW-02` cover exactly Chromium and Firefox on this host and are not generalized.

**Rollback.** Revert the phase branch to `71eda34`; every product path of this increment is new, so the accepted line is restored exactly and the existing workbenches, launcher, and batteries are unaffected.
