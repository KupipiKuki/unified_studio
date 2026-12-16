# Structured Studio source editing and launcher persistence (US-007, increment 5)

**Status:** authorized by the Architect on 2026-12-15, open. Base revision `4f3c29971f2cf7a569c084f4d4002e84f0d5b54d` (tree `5fe9ffd52e5ed350aec10eafe340292260e17479`), the accepted Structured launcher-integration post-merge line.

Requirement: **US-007**, adding explicit source-text editing and exact-byte persistence to Structured Studio for JSON, XML, and inert HTML, in the standalone page and in the launcher pane. US-001 and US-004 boundaries remain: the peer origin holds no session token and no file authority; all reads and writes go through the suite service; the workbench persists the edited source text verbatim (UTF-8, original BOM presence preserved, CRLF/LF untouched by automation edits). US-005 remains: HTML is never rendered, executed, or fetched in any view or edit path. **No tree edits and no serializer are added:** tree edits remain out of scope until each format has a specified lossless round-trip; source editing preserves the author's original formatting, whitespace, key order, duplicate keys, and numeric lexemes because the saved bytes are the edited source itself.

## Scope

Authorized paths:

- `workbenches/structured/structured-core.js` - add pure `encodeUtf8(text, hadBom)` (no DOM, no imports); keep every existing parse/flatten/find behavior and export unchanged.
- `workbenches/structured/structured-ui.js` - add the source editor automation surface (`applyEdit`, `saveBytes`, `markSaved`, `newDocument`), `dirty` state, editor wiring, and preserved existing surface.
- `workbenches/structured/index.html` - add the editor textarea (id `st-edit`) and Apply button (id `st-apply-edit`); keep `#st-source` a read-only `<pre>` and keep all existing required ids once each.
- `adapters/structured/structured-workbench-adapter.js` - extend the bridge to `open`, `new`, `save`, `save-as`, `status`; keep open/state behavior and the origin/channel/token rules; no fetch/API/token in the adapter.
- `adapters/structured/workbench-derivation.json` - regenerate after the adapter changes (new `adapterSha256`; source and derived page bytes are unchanged).
- `launcher/app.js` - make the Structured `WORKBENCHES` entry writable (remove `readOnly: true`, update `denialTail`); existing workbench entries, channels, ids, and behavior unchanged.
- `launcher/index.html` - replace the read-only Structured pane with the writable pane: add `sst-new`, `sst-save`, `sst-save-as` (disabled until welcome) beside `sst-load`/`sst-open`; update the heading and explanatory text.
- `scripts/package-mg3.mjs` - update the generated README line describing Structured assets (no new package inputs; the six Structured files stay in the allowlist).
- `scripts/check-structured-editing.mjs` - new independent battery authored by the Architect.
- `scripts/check-structured-launcher.mjs`, `scripts/check-structured-xml.mjs`, `scripts/check-structured-html.mjs` - change-controlled amendments recorded below.
- `README.md` - update the Structured pane paragraph to describe source editing, Save/Save As/New, exact-byte persistence, inert HTML, and rollback.
- Documentation updates at the gate: this handoff's gate record and the roadmap row.

**Frozen, do not modify:** `launcher/main.ts`, `launcher/transfer.ts`, `launcher/exec.*`, the CSV workbench/adapters/battery behavior, the three peer adapters, `contracts/`, `model/`, the JSON/XML/HTML fixtures and `scripts/check-structured.mjs`, and every battery's JSON/XML/HTML behavioral rows. If a frozen file appears to need a change, stop and raise change control.

Out of scope: tree edits, serializers/pretty-printers, format conversion, schema validation, DTD/entity expansion, HTML rendering/preview/execution, Structured transfers, file-size caps beyond the existing service request caps, and any change to the peer workbenches.

## Behavior contract

1. **Pure UTF-8 encoder.** `structured-core.js` exports `encodeUtf8(text, hadBom = false)`. It returns `{ ok: true, bytes: Uint8Array, byteLength: number }` for a string, UTF-8 encoding all code points, prepending `EF BB BF` when `hadBom` is true, preserving lone CR and CRLF exactly. Non-string input returns `{ ok: false, error: { message, offset: 0 } }`; an unpaired surrogate returns `{ ok: false, error: { message, offset } }` naming the UTF-16 offset rather than silently replacing it. The core stays DOM-free and import-free.
2. **Source editor surface.** `workbenches/structured/index.html` keeps `<pre id="st-source">` non-editable and adds `<textarea id="st-edit">` plus `<button id="st-apply-edit">` in the Source panel. Every successful `loadText`/`loadBytes` sets the editor value to the loaded source and marks the document clean (`savedSource = source`, `dirty = false`). Existing required ids each appear once; no eval/Function/innerHTML/insertAdjacentHTML/write/outerHTML/storage/network APIs are added to the page or core.
3. **Apply edit.** `window.structuredStudio.applyEdit(text)` parses `text` with the page's current `#st-format` selection (`auto` or explicit format) through `core.parseDocument`. On failure it returns `{ ok: false, error: { message, offset, line, column } }`, shows `line L, column C: message` in `#st-error`, sets `#st-status` to `Edit failed; the previous document is unchanged.`, keeps the previous source/root/tree/inspector/format/dirty state untouched, and leaves the draft text in `#st-edit`. On success it adopts the parsed document (format, root, nodeCount, selected null, filters reset, `hadBom` preserved from the loaded device), keeps the clean baseline `savedSource`, sets `dirty = (text !== savedSource)`, writes the adopted source into `#st-edit`, re-renders all views, and returns `{ ok: true }`. The `st-apply-edit` button calls `applyEdit` with the textarea value. `getState()` adds `dirty` (boolean) and keeps every existing field.
4. **Save bytes and clean marking.** `window.structuredStudio.saveBytes()` returns `{ ok: true, bytes, byteLength }` from `core.encodeUtf8(state.source, state.hadBom)` for a loaded document (or `{ ok: false, error: { message: "No document loaded." } }` before any load); it never mutates state. `window.structuredStudio.markSaved()` records `savedSource = state.source` and `dirty = false` (returns `{ ok: true }`, or `{ ok: false, error }` when unloaded). Unchanged bytes round-trip exactly, including a leading UTF-8 BOM and CRLF/lone CR; invalid drafts cannot be saved because `applyEdit` never adopts them.
5. **New document.** `window.structuredStudio.newDocument(relativePath)` chooses the format from the explicit `#st-format` selection or, under `auto`, from the path extension (`.json`, `.xml`, `.html`/`.htm`; anything else returns `{ ok: false, error: { message } }` naming the need for an explicit format or a known extension). It loads a clean (dirty false) minimal valid template with no BOM: JSON `{}\n`; XML `<?xml version="1.0"?>\n<root></root>\n`; HTML `<!DOCTYPE html>\n<html></html>\n`. The page reports the chosen format; the adapter records the path and create-only flag.
6. **Read-write adapter.** The Structured adapter keeps channel `unified-studio-structured-workbench-v1`, protocol `1`, `?suite=` loopback regex, pinned `targetOrigin`, origin+`window.parent`+channel validation, hello/welcome retry, and 250 ms state polling. It now supports commands `open`, `new` (with `relativePath`), `save`, `save-as`, `status`. `studio:state` reports `{ tabName, dirty: Boolean(getState().dirty), tabCount: 1, format: getState().format }` plus `error` only while a local failure/timeout is active. A shell denial (failed read or save) is not echoed as a peer error; the shell displays its own status. On Save it asks `window.structuredStudio.saveBytes()`, sends `studio:save-request` with `relativePath`, `createOnly`, `bytesBase64`, and `byteLength`, and calls `markSaved()` only after the shell confirms. Save As asks `studio:saveas-request` then saves to the returned path; New calls `newDocument(relativePath)` and marks the next save create-only. No `/api/`, `fetch`, or token appears in the adapter.
7. **Shell writable pane.** `launcher/index.html`'s Structured section gains `sst-new`, `sst-save`, `sst-save-as` (each id once, disabled initially, enabled on `studio:welcome` with `sst-open`), the heading drops `(read-only)`, and the pane states that source edits are written only after the service confirms and that markup is never executed or rendered. No Structured transfer option is added. `launcher/app.js`'s Structured `WORKBENCHES` entry is no longer `readOnly`; `stateKey` remains `format`, `prefix` `sst`, `standalonePage` `structured.html`, and `denialTail` explains the edited document stays dirty and nothing was saved. Existing four workbench entries are unchanged.
8. **Exact-byte persistence.** Open, Save, Save As, and New all use the existing suite service (`POST /api/v1/read` / `POST /api/v1/save`) through the generic shell bridge; no API route is added or changed. Save writes the exact bytes returned by `saveBytes()`; Save As writes to the shell path box and updates tab name; New uses create-only (`If-None-Match: *`) and a conflict leaves the existing target and the document unchanged with the shell's own rejection status. Opening or applying an edit without clicking Save never changes workspace bytes and downloads nothing.
9. **Inert HTML and origin boundary.** Editing HTML source never executes or renders it: no `script`/`img`/`iframe` elements are created from the edited markup, `window.pwned` stays undefined, and no network request is made by the page/adapter. The peer origin remains token-free and has no POST/API/session route; a foreign-origin frame posting the channel is ignored; the peer frame cannot reach `/api/v1/read`, `/api/v1/save`, or `/session.json`.
10. **Regressions and package.** The accepted JSON, XML, and inert HTML structured batteries, the amended launcher battery, the CSV launcher battery, and the historical chain pass at this head. `scripts/package-mg3.mjs` builds the same six Structured assets with verified hashes and the updated README line; tampered manifest copies still refuse startup.

## Change-control record

The editing increment legitimately changes `workbenches/structured/**`, `adapters/structured/structured-workbench-adapter.js`, `adapters/structured/workbench-derivation.json`, `launcher/app.js`, `launcher/index.html`, `scripts/package-mg3.mjs`, and `README.md`, and adds `scripts/check-structured-editing.mjs`. Four amendments to accepted batteries are recorded here:

1. `scripts/check-structured-launcher.mjs`:
   - `SLL-SELF-01`: add `scripts/check-structured-editing.mjs` to `AUTHORIZED`; remove `workbenches/structured` from `FROZEN` (the editing increment intentionally changes those files); keep every other frozen path.
   - `SLL-STATIC-01`: update from read-only to writable wiring (require `sst-new`/`sst-save`/`sst-save-as` ids once each; remove absence/read-only/`readOnly: true` requirements; require adapter save/new/save-as markers and the existing no-fetch/no-API/no-token checks; package six inputs unchanged).
   - `SLL-READONLY-01` becomes `SLL-NOWRITE-01`: opening a document and using the pane never writes the workspace and fires no download; the source view remains a non-editable `<pre>`; forged-save-refusal assertion is removed because the bridge is now intentionally writable; write controls are present and enabled. Its browser stage key becomes `nowrite`; other browser stages and rows keep their assertions.
2. `scripts/check-structured-xml.mjs`: `STX-SELF-01` `integrationPaths` adds `scripts/check-structured-editing.mjs`; no behavioral row changes.
3. `scripts/check-structured-html.mjs`: `STH-SELF-01` `allowed` adds `scripts/check-structured-editing.mjs`; no behavioral row changes.
4. `scripts/check-structured.mjs` needs no amendment (its `ST-SELF-01` records file hashes without a hard-coded allowlist; required ids/`<pre id="st-source">` remain valid).

No JSON/XML/HTML behavioral assertions or fixtures change. The new battery's `SEL-SELF-01` asserts the authorized set since `4f3c299` and the frozen paths.

## Roles

- **Architect** (`opencode/deepseek-v4.1-flash-free`): this handoff, `scripts/check-structured-editing.mjs`, the change-controlled accepted-battery amendments, and the gate record.
- **Primary coder** (Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`): core encoder, page editor surface, adapter persistence, manifest regeneration, shell pane, package README line, README.
- **QA/QC** (`openai/gpt-6-luna`): independent battery run and hands-on Chromium/Firefox probes on the frozen candidate.
- **Auditor** (Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`): scope, contract conformance, and evidence review.

## Acceptance evidence

| ID | Check | Expected evidence |
| --- | --- | --- |
| `SEL-SELF-01` | Frozen identity, clean tree, scope, route and frozen-path boundary | `--expect-head` matches, clean, battery tracked, diff since `4f3c299` only authorized paths, frozen paths unchanged, API literals still only `/api/v1/read` and `/api/v1/save` |
| `SEL-CORE-01` | Pure UTF-8 encoder | ASCII/multibyte/astral round-trip, BOM prefix, CRLF/lone CR preserved, empty string, non-string rejected, unpaired surrogate rejected with offset; core remains DOM/import free |
| `SEL-STATIC-01` | Page, adapter, shell, package wiring | Required ids once including `st-edit`/`st-apply-edit` and `sst-new`/`sst-save`/`sst-save-as`; `st-source` stays a `<pre>`; automation exports saveBytes/applyEdit/markSaved/newDocument; forbidden APIs absent from page/core; adapter has save/new/save-as markers and no fetch/API/token; Structured entry not `readOnly`; package six inputs; README documents writing |
| `SEL-PAGE-01` | Standalone page editing and exact bytes | File load sets editor value and clean state; `saveBytes()` equals original bytes (including BOM+CRLF fixture); UI Apply adopts valid LF edit, marks dirty, updates views; invalid apply keeps previous document and shows positioned error; `applyEdit` preserves CRLF and BOM bytes; `markSaved` clears dirty; XML and HTML explicit format edits work; inert edited HTML creates no script/img and `window.pwned` undefined; zero page errors (both engines) |
| `SEL-NOWRITE-01` | Open/edit does not write before Save | Launcher open and applied edit leave workspace hashes unchanged, zero downloads; dirty line shows DIRTY after apply; source view changed; both engines |
| `SEL-SAVE-01` | Save through the service | Edited JSON is saved via `sst-save`; disk bytes equal editor text exactly (including CRLF/BOM fixture); shell reports `Saved ...`; dirty line returns clean with `format: json`; prior disk content was unchanged before the click; both engines |
| `SEL-SAVEAS-01` | Save As | Editing then `sst-save-as` to a new path writes exact bytes there, leaves the original path unchanged, updates tab name/dirty line to the new name, and reports saved; both engines |
| `SEL-NEW-01` | New file create-only | `sst-new` on a new `.json` path creates a clean `{}\n` document, edits/save writes the exact edited bytes; `sst-new` then Save on an existing path is rejected with the shell's own rejection, target unchanged, no false success; both engines |
| `SEL-INVALID-01` | Invalid drafts cannot corrupt files | Invalid XML in the editor shows positioned error and keeps the previous document/dirty state; Save still writes the previous valid source unchanged; missing/deleted state is fail-closed; both engines |
| `SEL-INERT-01` | Edited HTML stays inert | Editing HTML to contain `<script>window.pwned=1</script><img src=...>` and applying/saving creates no script/img elements in panels, never sets `window.pwned`, makes no network request, and saves exact text; both engines |
| `SEL-ORIGIN-01` | Origin separation | Peer frame cannot reach `/api/v1/read`, `/api/v1/save`, `/session.json` even with token; no token in peer DOM/storage/cookies/headers; peer POSTs/unknown paths 404; foreign-origin frame ignored; both engines |
| `SEL-FALLBACK-01` | Fallback | With adapter blocked the shell reports the handshake timeout, frame remains usable via its own text input/edit surface, nothing claims saved, and `/structured.html` standalone still loads a file and saves bytes; both engines |
| `SEL-BRW-01` | Chromium live behavior | All live stages pass in Chromium with recorded results |
| `SEL-BRW-02` | Firefox live behavior | All live stages pass in Firefox with recorded results |
| `SEL-PKG-01` | Package | Package builds outside checkout with six Structured assets and verified manifest hashes, starts and serves exact derived/standalone/adapter bytes, and tampered `derivedSha256`/`insertedLine` copies refuse startup naming the field |
| `SEL-REG-01` | Accepted launcher regression | Amended `scripts/check-structured-launcher.mjs` passes at this head with `--peer-root`, including nested structured/CSV/historical regressions (16 rows) |
| `SEL-SELF-02` | Final self-check | Worktree clean after batteries, battery tracked and bytes unchanged |

Rows that cannot run on a host are recorded `unrun` or `blocked` with the reason and are never upgraded later.

## Rollback

Revert the phase branch to `4f3c299`: this removes `scripts/check-structured-editing.mjs`, restores `workbenches/structured/**`, adapter/manifest, launcher pane, package README line, README paragraph, and the three accepted-battery amendments exactly. `git diff --name-only 4f3c299..HEAD` lists only the authorized paths plus this handoff; `SEL-SELF-01` asserts it.
