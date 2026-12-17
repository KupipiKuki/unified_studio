# Structured Studio canonical serializers and pretty-printer (US-007, increment 10)

**Status:** authorized by the Architect on 2026-12-17, open. Base revision `3d47bd44f8a95b11d4adf3cda30a14c94386c4bf` (tree `e74105923f14a3a84eb9ae5cd1d9d4a8a8d095c0`), the post-0.2.0 line.

Requirement: **US-007** (Structured Studio remaining serializer/pretty-printer capability), retaining **US-001** workspace/origin authority, **US-004** exact-byte source editing/persistence, and **US-005** inert HTML. This increment adds explicit, pure DOM-free canonical JSON/XML/HTML serializers/pretty-printers and one explicit workbench action/automation that formats the parsed document into deterministic canonical source. Serialization is an explicit normalization, not a lossless round-trip; the accepted source-splice tree edits (JSON/XML/HTML increments 7-9) remain the lossless-untouched-bytes editing mechanism. Serialized output is adopted into the source as a dirty source edit, is never auto-saved, and HTML remains never rendered or executed.

## Scope

Authorized product/docs paths:

- `workbenches/structured/structured-core.js` - append pure DOM-free/import-free canonical serializer exports `serializeJson(source)`, `serializeXml(source)`, `serializeHtml(source)`, each returning `{ ok: true, text }` with deterministic canonical text (LF line endings, no BOM, single trailing `\n`) or `{ ok: false, error: { message } }`. Existing parsing/tree-edit exports/behavior unchanged; no DOM/Window/global storage/network/import/require in the new code.
- `workbenches/structured/index.html` - inside `#st-inspector` after the HTML tree-edit controls add exactly one new control id `st-serialize` (a button labeled for canonical document formatting/serialization; heading/label clear that it produces canonical non-lossless output). Preserve `#st-source` as `<pre>` and every existing id exactly once; existing controls unchanged.
- `workbenches/structured/structured-ui.js` - add `els.serializeButton`, `serializeDocument()` wrapper, click wiring, and automation export `serializeDocument`; preserve every existing JSON/XML/HTML tree-edit and source-edit/persistence behavior/string/export. Serializer success/failure status/state transitions below.
- `adapters/structured/workbench-derivation.json` - regenerate deterministically from the new `workbenches/structured/index.html` and unchanged adapter using `derive.mjs`; recompute `sourceSha256`, `sourceBytes`, `insertIndex`, `derivedBytes`, `derivedSha256`; `adapterSha256` and `insertedLine` unchanged.
- `README.md` - Structured workbench paragraph and roadmap row: canonical serializers/pretty-printers delivered as explicit formatting actions (JSON two-space indentation preserving duplicate members/order/number lexemes + LF newline; XML/HTML two-space indentation, canonical escapes/double-quoted attrs, XML self-closing empty tags, HTML lowercase names/void tags without slash/paired explicit empty tags, preserved comments/PI/doctype); output is a dirty source edit never auto-saved; HTML never rendered/executed; serialization is canonical normalization not lossless round-trip; execution remains planned. Roadmap row: `Delivered increments 1-10 (standalone, launcher, source editing/persistence, transfers, JSON tree edits as increment 7, XML tree edits as increment 8, HTML tree edits as increment 9, and canonical serializers/pretty-printers); execution remains planned` (keep increment 7/8/9 wording; remove `serializers and execution remain planned`).
- `docs/architecture.md` - Structured Studio roadmap row: `Increments 1-9` -> `Increments 1-10`, append `, and explicit canonical JSON/XML/HTML serializers and pretty-printers ([increment 10](handoffs/structured-serializers.md#gate-evidence))` after the increment 9 link, change trailing `serializers and execution remain planned` -> `execution remains planned`; keep prior links/increments and frozen 0.2.0 snapshot/tag unchanged.
- `scripts/check-structured-serializers.mjs` - new independent battery authored by the Architect.
- `docs/handoffs/structured-serializers.md` - this handoff and gate record.

Change-controlled accepted-battery amendments (scope/change-control only; no behavioral assertion changed or weakened):

- `scripts/check-csv-launcher.mjs` - structured-family scope predicate adds `scripts/check-structured-serializers.mjs` (and the duplicate `scripts/check-structured-html-tree-edit.mjs` disjunct noted by the prior Auditor low finding may be deduplicated).
- `scripts/check-csv-transfers.mjs` - `AUTHORIZED` adds `docs/handoffs/structured-serializers.md` and `scripts/check-structured-serializers.mjs`.
- `scripts/check-release-0.2.0.mjs` - `AUTHORIZED` adds `docs/handoffs/structured-serializers.md` and `scripts/check-structured-serializers.mjs`; release snapshot/tag/package/rehearsal/nested assertions unchanged.
- `scripts/check-structured-editing.mjs` - `AUTHORIZED` adds `scripts/check-structured-serializers.mjs`.
- `scripts/check-structured-launcher.mjs` - `AUTHORIZED` adds `scripts/check-structured-serializers.mjs`.
- `scripts/check-structured-transfers.mjs` - `AUTHORIZED` adds `docs/handoffs/structured-serializers.md` and `scripts/check-structured-serializers.mjs`.
- `scripts/check-structured-tree-edit.mjs` - `AUTHORIZED` adds `docs/handoffs/structured-serializers.md` and `scripts/check-structured-serializers.mjs`.
- `scripts/check-structured-xml.mjs` - `integrationPaths` adds `scripts/check-structured-serializers.mjs`.
- `scripts/check-structured-html.mjs` - `allowed` adds `scripts/check-structured-serializers.mjs`.
- `scripts/check-structured-xml-tree-edit.mjs` - `AUTHORIZED` adds `docs/handoffs/structured-serializers.md` and `scripts/check-structured-serializers.mjs`.
- `scripts/check-structured-html-tree-edit.mjs` - `AUTHORIZED` adds `docs/handoffs/structured-serializers.md` and `scripts/check-structured-serializers.mjs`.

**Frozen, do not modify:** `launcher/**`, `contracts/**`, `model/**`, `scripts/fixtures/**`, all other `adapters/**` (including `adapters/structured/structured-workbench-adapter.js` and `adapters/structured/derive.mjs`), `workbenches/csv/**`, `scripts/package-mg3.mjs`, `scripts/verify-pins.mjs`, `scripts/release-rehearse.mjs`, `scripts/check-structured.mjs`, `scripts/check-csv.mjs`, `scripts/check-csv-calc.mjs`, `scripts/check-csv-last-workspace.mjs`, `scripts/check-mg3.mjs` through `scripts/check-mg7-remediation.mjs`, `VERSION`, `docs/release.md`, `docs/handoffs/release-0.2.0.md`, `docs/handoffs/csv-last-workspace.md`, `docs/handoffs/structured-json-tree-edit.md`, `docs/handoffs/structured-xml-tree-edit.md`, `docs/handoffs/structured-html-tree-edit.md`, `opencode.json`, `package.json`, `.gitattributes`. If a frozen file appears to need a change, stop and raise change control.

Out of scope: format conversion between formats, schema validation, DTD/entity expansion, HTML rendering/preview/execution, changing source-splice tree-edit behavior, adding elements/children, file-size caps, offline assets, release-version bump, and any change to peer workbenches or CSV behavior.

## Canonical serialization specification

All serializers are explicit canonical normalization from the parsed tree; they are **not** lossless round-trip serializers and are never used by source-splice tree edits or automatic saves. Output is BOM-free, uses LF (`\n`) line endings only, and ends with exactly one trailing `\n`.

- **JSON canonical pretty-printer (`serializeJson`):**
  * Parse with `parseJson`; errors: non-string source -> `Input must be a string.`; invalid JSON -> `Document is not valid JSON.`.
  * Two-space indentation per nesting level. Empty object -> `{}`; empty array -> `[]`.
  * Non-empty object: `{\n` + each member line indented by `2 * (level + 1)` spaces as `JSON.stringify(key) + ": " + value(node, level + 1)` joined with `,\n` + `\n` + indent(level) + `}`. Preserve member order and duplicate keys exactly as parsed.
  * Non-empty array: `[\n` + each item line indented by `2 * (level + 1)` spaces as `value(item, level + 1)` joined with `,\n` + `\n` + indent(level) + `]`.
  * String value -> `JSON.stringify(node.value)` (decoded string canonical JSON escaping); number/boolean/null -> `node.raw` (preserves numeric lexeme, e.g. `9007199254740993`, exponents, `-0`, and literal spelling).
  * Root value serialized at level 0 with `\n` appended. E.g. `{"b":2,"a":[1,"x"],"big":9007199254740993}` -> `{` LF `  "b": 2,` LF `  "a": [` LF `    1,` LF `    "x"` LF `  ],` LF `  "big": 9007199254740993` LF `}` LF. Leading BOM/whitespace of input is dropped; output has no BOM.
- **XML canonical pretty-printer (`serializeXml`):**
  * Parse with `parseXml`; errors: non-string -> `Input must be a string.`; invalid XML -> `Document is not valid XML.`.
  * Indentation is two spaces per level. Element attribute serialization: each attribute in parsed order as `' ' + attr.key + '="' + escapeAttr(attr.value) + '"'` using the canonical XML attribute escape (`& < > " ' tab LF CR` -> `&amp; &lt; &gt; &quot; &apos; &#9; &#10; &#13;`; double quotes always; single quotes escaped as `&apos;`).
  * Text serialization: escape `&` -> `&amp;`, `<` -> `&lt;`, `>` -> `&gt;`, CR -> `&#13;` (tabs/LF literal). CDATA -> `<![CDATA[` + value + `]]>` literal. Comment -> `<!--` + value + `-->`. Processing instruction -> `<?` + target(key) + (value ? `" " + value` : `""`) + `?>`. Declaration -> `<?xml` + (value ? `" " + value` : `""`) + `?>`. DOCTYPE -> `<!DOCTYPE` + (value ? `" " + value` : `""`) + `>`.
  * Element with no children -> `<name attrs/>` (canonical empty-element/self-closing tag, e.g. `<empty></empty>` -> `<empty/>`).
  * Element content classification: a text child is formatting whitespace when its decoded value matches `/^[ \t\n\r]*$/`. `hasStructural` = any child of kind element/comment/processing-instruction; `hasSignificantText` = any child text with non-formatting value OR any cdata child; `hasAnyText` = any text/cdata child. Inline/mixed content if `inline` (serializing inside mixed content) OR `hasSignificantText` OR (`!hasStructural && hasAnyText`): start tag + children inline (text escaped; cdata literal wrapper; comment/PI canonical; elements serialized inline recursively with no added whitespace) + end tag. Otherwise block mode: drop formatting-whitespace text children; if none remain -> self-closing empty tag; else start tag + `\n` + remaining children each at level+1 (`indent(level+1) + serialize(child, level+1, false)`) joined with `\n` + `\n` + indent(level) + `</name>`. This preserves whitespace-only text in text-only elements (`<a>  </a>` stays `<a>  </a>`) while dropping inter-element formatting whitespace in element-only containers.
  * Document children (declaration/doctype/comment/PI/root element in parsed order) each serialized at level 0 joined with `\n`, plus trailing `\n`. Top-level formatting whitespace outside the root is not a tree node and is dropped.
- **HTML canonical pretty-printer (`serializeHtml`):**
  * Parse with `parseHtml`; errors: non-string -> `Input must be a string.`; invalid HTML -> `Document is not valid HTML.`.
  * Uses parsed tree lowercase tag/attribute names; attributes in parsed order as `' ' + attr.key + '="' + escapeAttr(attr.value) + '"'` (same canonical attribute escape map; valueless/boolean attributes parse with value `""` and serialize as `name=""`; unquoted values become double-quoted canonical).
  * Text serialization escapes `&` -> `&amp;`, `<` -> `&lt;`, `>` -> `&gt;`, CR -> `&#13;`; comment -> `<!--` + value + `-->`; DOCTYPE -> `<!DOCTYPE` + (value ? `" " + value` : `""`) + `>`.
  * HTML void elements (`area base br col embed hr img input link meta param source track wbr`): serialize `<name attrs>` only, never a closing tag or self-closing slash (`<br/>` -> `<br>`, `<img src="x"/>` -> `<img src="x">`).
  * Raw-text elements `script` and `style`: serialize start tag + concatenated text-child raw values literally (no entity escaping, no added indentation/newlines) + `</name>`; empty -> `<script></script>` / `<style></style>`.
  * Non-void normal element with no children -> explicit paired empty tag `<name attrs></name>` (even if source was explicit self-closing `<div/>` -> `<div></div>`).
  * Content classification same as XML (no cdata/PI in HTML): inline/mixed if `inline` OR `hasSignificantText` OR (`!hasStructural && hasAnyText`); children serialized inline with no added whitespace. Otherwise block mode drops formatting-whitespace text children; if none remain -> explicit paired empty tag; else start tag + `\n` + remaining children at level+1 joined with `\n` + `\n` + indent(level) + `</name>`.
  * Document children (doctype/comment/root element order) serialized at level 0 joined with `\n`, plus trailing `\n`.
- **Idempotence:** serializing a serializer's canonical output must return identical text (the canonical output re-parses to the same tree/format).

## Behavior contract

1. **Pure core serializer API.** `structured-core.js` exports `serializeJson(source)`, `serializeXml(source)`, `serializeHtml(source)`. Each returns `{ ok: true, text }` or `{ ok: false, error: { message } }`, never mutates inputs, is DOM/import-free, and validates source type/parse errors with the exact messages above. Serialization does not fetch, render, execute, or save anything.

2. **UI action and automation.** `index.html` contains exactly one new id `st-serialize` (button) with all existing ids once and `#st-source` `<pre>`. `structured-ui.js` wires `#st-serialize` click and exports `serializeDocument()` on `window.structuredStudio` alongside all existing exports. Wrapper behavior:
   - `!state.loaded` -> failure `No document loaded.` with status `Serialization failed; the previous document is unchanged.`;
   - dispatch by `state.format`: `"json"` -> `core.serializeJson(state.source)`, `"xml"` -> `core.serializeXml(state.source)`, `"html"` -> `core.serializeHtml(state.source)`, other -> failure `Unsupported document format for serialization.` with failure status;
   - exceptions/core failure -> failure with core message (or `Serialization failed.` if empty) and failure status; re-parse `result.text` with the matching parser, and if that unexpectedly fails -> failure `Serialized source is not valid JSON.` / `Serialized source is not valid XML.` / `Serialized source is not valid HTML.` with failure status.

3. **Serializer success behavior.** On success, adopt the canonical text as a dirty source edit (never auto-save): `state.loaded = true`, `state.source = result.text`, `state.root = parsed.root`, keep `state.format`, `state.nodeCount = parsed.nodeCount`, preserve `state.hadBom` and `state.savedSource`, set `state.selected = null`, clear `state.treeMatches`/`state.treeMatchSet`, reset `state.expanded = new Set(["$"])`, clear `state.error`/`els.error` and tree/variable filters, set `state.dirty = result.text !== state.savedSource`, update `els.edit.value = result.text`, call `buildAuxState()` and `renderAll()`, set `els.status.textContent = "Document serialized: " + parsed.nodeCount + " nodes (root " + state.root.kind + ")."`, and return `{ ok: true }`. `markSaved()` clears dirty; `saveBytes()` continues to encode exact source with original BOM presence; no disk write occurs until an explicit Save.

4. **Serializer failure behavior.** Any failure returns `{ ok:false, error:{ message } }`, sets `state.error = { message }`, `els.error.textContent = message`, `els.status.textContent = "Serialization failed; the previous document is unchanged."`, and leaves `state.source`, `state.root`, `state.format`, `state.nodeCount`, `state.selected`, `state.dirty`, `state.hadBom`, `state.savedSource`, and `els.edit.value` unchanged.

5. **Inert/backward compatibility.** Serialization never renders/executes HTML or fetches anything; script/style contents stay inert text; HTML output remains inert data. Existing JSON/XML/HTML tree-edit functions/buttons/exports/statuses/messages and source editing/persistence remain unchanged. Existing parser/tree/source views remain unchanged. `adapters/structured/workbench-derivation.json` binds the new page bytes; the launcher CSP/route behavior is unchanged.

6. **Release snapshot and package honesty.** `docs/release.md`, `docs/handoffs/release-0.2.0.md`, and annotated tag `v0.2.0` (peeling to `8ce4016896d97a9e2cbcd24510f9736275d2060c`) remain the frozen 0.2.0 snapshot unchanged. The package remains version 0.2.0 with 30 runtime inputs/32 entries/31 hashes, builds deterministically, and serves the updated Structured page/derivation with the packaged structured page exposing `st-serialize` plus the existing tree-edit ids.

## Roles

- **Architect** (`opencode/deepseek-v4.1-flash-free`, configured default `openai/gpt-6.2-sol`): this handoff, new battery, accepted-battery scope amendments, manifest verification, verification/acceptance record.
- **Primary coder** (Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`): `workbenches/structured/structured-core.js`, `workbenches/structured/structured-ui.js`, `workbenches/structured/index.html`, regenerated `adapters/structured/workbench-derivation.json`, `README.md`, and `docs/architecture.md`.
- **QA/QC** (`openai/gpt-6-luna` via OpenAI provider route): independent battery run and hands-on Chromium/Firefox serializer probes on the frozen candidate.
- **Auditor** (Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`): scope, contract, change-control, and evidence review.

## Acceptance evidence

| ID | Check | Expected evidence |
| --- | --- | --- |
| `SS-SELF-01` | Frozen identity, clean tree, exact scope, route and frozen-path boundary | `--expect-head` matches, clean, battery tracked, diff since `3d47bd4` only authorized paths, frozen launcher/contracts/other adapters/workbenches/release snapshot/batteries unchanged, `launcher/main.ts` routes still read/save only |
| `SS-CORE-01` | Pure canonical serializers exact output, idempotence, errors, no mutation | DOM-free import of `structured-core.js`: JSON canonical indentation/duplicates/raw number lexemes/string canonical escaping/empty containers/scalars/BOM drop/idempotence/errors; XML two-space pretty block/indent/mixed inline/CDATA/comment/PI/declaration/doctype/empty self-closing/attribute escapes/double quotes/whitespace-only text preservation/inter-element whitespace drop/idempotence/errors; HTML two-space pretty block/void tags without slash/paired explicit empty/self-closing non-void/raw script style literal/case-lowered names/attr quotes+boolean `=""`/mixed inline/comment/doctype/inert script content/idempotence/errors; existing JSON/XML/HTML tree edits still work |
| `SS-STATIC-01` | Page ids, automation exports, manifest binding, docs wiring, release snapshot | All existing ids + new `st-serialize` once; `st-source` `<pre>`; no forbidden APIs/storage/network/remote URLs; automation exports existing JSON/XML/HTML tree edits + `serializeDocument`; README/architecture record serializers/pretty-printers increment 10 + canonical/LF normalization details + preserved increment 7/8/9 wording + `execution remains planned`, no stale `serializers and execution remain planned`; manifest independent derivation recomputation matches new page/unchanged adapter; release snapshot/tag frozen |
| `SS-PAGE-01` | Standalone canonical serialization: JSON/XML/HTML exact output, dirty/BOM, no auto-save, no document failure, inertness | Both engines: standalone `/structured.html` fresh page `serializeDocument()` returns failure `No document loaded.` and unchanged status; load JSON (including BOM fixture) and click `#st-serialize` -> exact canonical JSON source/textarea/`<pre>`, dirty true, status `Document serialized: N nodes (root object).`, hadBom preserved, `markSaved` clears dirty, `saveBytes()` re-adds BOM; load XML/HTML compact fixtures and click -> exact canonical two-space text, dirty true, status root document, source/editor exact; selected cleared/filters/error cleared; serializer output is idempotent; script/style HTML remains inert with no execution; no page errors |
| `SS-LAUNCH-01` | Launcher serializer marks dirty, Save writes exact canonical bytes; tree edits/source editing preserved | Both engines: open compact XML/HTML via pane, click `#st-serialize` in frame, `#sst-dirty` DIRTY without disk write, Save reports `Saved <file>:` and writes exact canonical bytes/clean; open JSON/XML/HTML document and existing tree-edit/source-edit paths still work (e.g. source edit Apply/Save exact); zero downloads/page errors |
| `SS-BRW-01` | Chromium live behavior | All live stages pass in Chromium with recorded results and no page errors |
| `SS-BRW-02` | Firefox live behavior | All live stages pass in Firefox with recorded results and no page errors |
| `SS-PKG-01` | Deterministic package and packaged Structured derivation/routes | Two byte-identical package builds outside checkout, 0.2.0 manifest 32 entries/31 hashes, regenerated manifest/workbench hashes match repo, packaged launcher serves exact `/structured.html`/UI/core/adapter, exact `frame-ancestors` CSP on derived page only, packaged standalone exposes `st-serialize`, `st-html-set-value`, `st-xml-set-value`, `st-json-set-value` |
| `SS-REG-01` | Accepted structured HTML/XML/JSON battery | `scripts/check-structured-html.mjs` passes at this head with both browsers when requested (19 pass / 0 fail / 0 blocked / 0 unrun with browser; Node rows with expected unrun otherwise) |
| `SS-SELF-02` | Final self-check | Worktree clean after all batteries, battery bytes tracked and unchanged |

Rows that cannot run on a host are recorded `unrun` or `blocked` with the reason and are never upgraded later.

## Rollback

Revert the phase branch to `3d47bd4`: remove the three canonical serializer exports/helpers, remove the `st-serialize` control/els/wrapper/automation export and click wiring, regenerate `adapters/structured/workbench-derivation.json` to the prior page, restore README/architecture wording, remove the new handoff/battery, and revert the eleven recorded accepted-battery scope amendments (preserving any prior unrelated wording). `git diff --name-only 3d47bd4..HEAD` lists only the authorized paths plus this handoff; `SS-SELF-01` asserts it on every run.

## Gate evidence

Pending final gate acceptance; the verification evidence and decision are recorded here when the gate closes.
