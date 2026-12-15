# Structured Studio launcher integration (US-007, increment 4)

**Status:** authorized by the Architect on 2026-12-15, open. Base revision `aa07063a1f9087f46f2ab81603ddf68143c1574c` (tree `6a00f4810502e93e07482b88a52042fc9149e34b`), the accepted HTML-inspection gate line.

Requirement: **US-007**, wiring the standalone Structured Studio inspector (JSON, XML, inert HTML) into the Unified Studio shell as a first-party workbench, with the US-001 boundary retained (the peer origin holds no session token and no file authority) and US-005 retained (opening a document is inert; the inspector never executes, fetches, or renders markup). The workbench is **read-only**: it has no Save, Save As, or New control, never writes to the workspace, and exposes no editing surface. US-001, US-003, and US-005 remain unclaimed by the inspector itself. Editing and persistence remain later increments.

Like CSV Studio, Structured Studio is suite-owned: there is no pinned peer blob. The standalone page `workbenches/structured/index.html` stays byte-exact as the rollback, and the launcher serves a derived page with the bridge adapter injected.

## Scope

Authorized paths:

- `adapters/structured/structured-workbench-adapter.js` - new suite-owned peer-origin bridge (open + state only).
- `adapters/structured/derive.mjs` - new deterministic derivation and path constants.
- `adapters/structured/workbench-derivation.json` - new recorded manifest.
- `launcher/main.ts` - serve the Structured assets and derived page on the peer origin; no new API route.
- `launcher/app.js`, `launcher/index.html` - Structured shell section and `WORKBENCHES` entry (read-only chrome).
- `scripts/package-mg3.mjs` - allowlist the Structured adapter, derivation, and workbench files.
- `scripts/check-structured-launcher.mjs` - new independent battery, authored by the Architect.
- `README.md` - short Structured usage, read-only statement, fallback, and rollback paragraph.
- `scripts/check-structured-xml.mjs` and `scripts/check-structured-html.mjs` - one narrow change-controlled scope allowance each (recorded below); no behavioral row changes.
- `opencode.json` and `docs/opencode-workflow.md` - QA/QC role model corrected to `openai/gpt-6-luna` (OpenAI provider route) instead of `opencode/gpt-6-luna`.
- Documentation updates at the gate: this handoff's gate record and the roadmap row.

**Frozen, do not modify:** the three structure workbench files (`structured-core.js`, `structured-ui.js`, `index.html`), `scripts/check-structured.mjs`, all JSON/XML/HTML fixtures, the CSV workbench and its adapter/battery/fixtures, the three peer adapters, `launcher/transfer.ts`, `launcher/exec.*`, `contracts/`, `model/`, and every other accepted battery. If a frozen file appears to need a change, stop and raise change control instead of editing it.

Out of scope: editing or write-back, save/export, persistence, transfers involving Structured, execution, HTML rendering/preview, DTD or entity expansion, schema validation, file-size caps, offline packaging of the workbench or any CDN asset, and any change to the peer workbenches.

## Behavior contract

1. **Peer route map.** The peer origin serves the existing routes plus:
   - `GET /structured.html` - byte-exact `workbenches/structured/index.html`, `text/html; charset=utf-8`, no CSP header.
   - `GET /structured-ui.js`, `GET /structured-core.js` - byte-exact files from `workbenches/structured/`, `text/javascript; charset=utf-8`.
   - `GET /structured-workbench.html` - the derived page, `text/html; charset=utf-8`, `Content-Security-Policy: frame-ancestors <suiteOrigin>` and nothing else.
   - `GET /structured-workbench-adapter.js` - byte-exact `adapters/structured/structured-workbench-adapter.js`, `text/javascript; charset=utf-8`.
   No `POST` route, no `/api/*` path, and no session or workspace path exists on the peer origin; unknown peer paths still 404.
2. **Derivation and startup verification.** `derive.mjs` inserts exactly one line, `<script src="/structured-workbench-adapter.js"></script>\n`, immediately before the unique `<script type="module" src="./structured-ui.js"></script>` tag in `workbenches/structured/index.html`; every other byte is unchanged. It exports `deriveStructuredWorkbench(sourceBytes, insertedLine)` returning `{ bytes, insertIndex }` and throws when the anchor is missing or appears more than once; it also exports `STRUCTURED_WORKBENCH_PATH = "/structured-workbench.html"`, `STRUCTURED_WORKBENCH_ADAPTER_PATH = "/structured-workbench-adapter.js"`, `STRUCTURED_STANDALONE_PATH = "/structured.html"`, and `STRUCTURED_DERIVATION_INSERTED_LINE`. `workbench-derivation.json` records `sourceFile`, `insertedLine`, `insertIndex`, `sourceBytes`, `sourceSha256`, `adapterSha256`, `derivedBytes`, `derivedSha256`. At startup `launcher/main.ts` (helper `addStructuredWorkbench(pages)`) recomputes and verifies every field, aborting with `Structured derivation failed: <field> mismatch (got ...).` on any difference, and registers the five routes from item 1. `STRUCTURED_WORKBENCH_PATH` joins the `frame-ancestors` condition.
3. **Adapter protocol.** Channel `unified-studio-structured-workbench-v1`, protocol `1`; `?suite=` must match `^http://127\.0\.0\.1:[0-9]{1,5}$` else inert; outbound messages only to `window.parent` with the suite origin as `targetOrigin`; inbound accepted only with matching origin, `event.source === window.parent`, and channel. The adapter waits for `window.structuredStudio`, sends `studio:hello`, retries until `studio:welcome`, then polls the page state every 250 ms and posts `studio:state` when values change. It never calls `/api/...`, never uses `fetch`, and holds no token.
4. **State reporting.** `studio:state` carries `tabName` (the loaded file's name or `untitled` before any open), `dirty: false` always (the inspector cannot modify a document), `tabCount: 1`, `format` (the page's `getState().format`: `"json"`, `"xml"`, `"html"`, or `null`), and `error` for a peer-side failure. A shell denial (failed read) is not echoed as an error; the shell's own `Read failed ...` status stays visible.
5. **Open and read-only behavior.** The shell command `open` triggers `studio:open-request`; on reply the adapter decodes `files[0].base64` and calls `window.structuredStudio.loadBytes(bytes)` (the page's own `#st-format` selection applies, default `auto`). On `ok:true` it records the path/name and posts state; on `ok:false` the previous document stays untouched and the state carries `Open failed: <message>`. There is no save/save-as/new command; the shell section has no Save, New, or Save As control, and the adapter never writes bytes anywhere. Reloading a file after an external change re-reads it through the service; the workspace bytes are never modified by the workbench.
6. **Shell UI (read-only chrome).** `launcher/index.html` gains a section after the CSV section, before Transfer, with exactly these ids once each: `sst-path`, `sst-load`, `sst-open`, `sst-standalone`, `sst-status`, `sst-dirty`, `sst-frame-host`, plus a statement that the pane is read-only and never writes the workspace. `launcher/app.js` gains a `WORKBENCHES` entry `{ app: "structured", label: "Structured", prefix: "sst", channel: "unified-studio-structured-workbench-v1", workbenchPath: "/structured-workbench.html", standalonePage: "structured.html", frameTitle: "Structured workbench (peer origin)", stateKey: "format", stateLabel: (value) => "format: " + (value || "?"), readOnly: true, denialTail: ... }`. `createWorkbenchBridge` gains read-only handling: on `studio:welcome` it enables only the Open control for a read-only bridge (`readOnly: true`), leaves Save/New/Save As absent or disabled, and tolerates a section that has no such elements (guard each `id(suffix)` lookup). Existing workbench sections, channels, ids, and strings are unchanged.
7. **Package allowlist.** `scripts/package-mg3.mjs` adds `adapters/structured/structured-workbench-adapter.js`, `adapters/structured/derive.mjs`, `adapters/structured/workbench-derivation.json`, `workbenches/structured/index.html`, `workbenches/structured/structured-ui.js`, `workbenches/structured/structured-core.js`, and names the Structured assets in the generated package README. The release manifest's `peers` keeps its three peer entries.
8. **Dependencies and inertness.** No third-party code, no CDN, no `eval`/`new Function`, no HTML injection, no storage, no network in the workbench or the adapter; parsed HTML is data only (never executed, rendered, or fetched). All values enter the DOM through `textContent`/`.value`. Measured timings are recorded before any size claim.
9. **Regression.** The accepted JSON, XML, and inert HTML structured batteries pass unchanged at this head (barring the two recorded scope allowances), the accepted CSV launcher battery passes at this head (all three peer workbenches and the CSV workbench are unaffected), and the historical chain `scripts/check-mg7-remediation.mjs` passes.

## Change-control record

Running the accepted batteries at this head requires three narrow allowances because their `CSV-LAUNCH-01`/`STX-SELF-01`/`STH-SELF-01` scope rows assert that only their phase's paths changed since their base. The launcher-integration phase legitimately adds `adapters/structured/**`, `scripts/check-structured-launcher.mjs`, `launcher/main.ts`, `launcher/app.js`, `launcher/index.html`, `scripts/package-mg3.mjs`, and `README.md`. First, both Structured scope rows gain exactly those entries; second, the accepted CSV launcher battery's scope row gains the Structured Studio path family (`workbenches/structured/**`, `scripts/fixtures/structured*`, the four `scripts/check-structured*.mjs` batteries, and `adapters/structured/**`) since that workstream postdates its base; third, the two Structured scope rows in turn allow the one-line `scripts/check-csv-launcher.mjs` amendment. No behavioral assertion changes in any battery, and every other row runs untouched. Fourth, after the Auditor's review, `opencode.json` is allowed in all four scope rows for the QA/QC provider correction (`studio-qaqc` model `openai/gpt-6-luna`, with `docs/opencode-workflow.md` already covered by `docs/`); the two Auditor hardening notes are applied in the same change set (shell-side refusal of save/save-as on a read-only bridge, and `SLL-REG-03` pins the historical chain's two `unrun` rows `MGRM-PKG-02`/`MGRM-PLAT-02`). The new battery's own `SLL-SELF-01` asserts the same authorized set since `aa07063`.

## Roles

- **Architect** (`opencode/deepseek-v4.1-flash-free`): this handoff, `scripts/check-structured-launcher.mjs`, and the gate record.
- **Primary coder** (Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`): adapter, derivation, manifest, launcher changes, package allowlist, README.
- **QA/QC** (`openai/gpt-6-luna`): independent battery run and hands-on browser checks in both engines on the frozen candidate.
- **Auditor** (Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`): scope, contract conformance, and evidence review.

## Acceptance evidence

| ID | Check | Expected evidence |
| --- | --- | --- |
| `SLL-SELF-01` | Frozen identity, clean tree, scope and route boundary | `--expect-head` matches, clean tree, battery tracked, `main.ts` API literals still only `/api/v1/read` and `/api/v1/save`, the diff since `aa07063` limited to authorized paths, recorded file/fixture hashes |
| `SLL-DERIVE-01` | Derivation and manifest binding | Independent re-derivation matches insertIndex/source/adapter/derived hashes and lengths, undo restores the source, `derive.mjs` throws on missing/duplicated anchor, constants exact |
| `SLL-STATIC-01` | Shell, adapter, and package wiring | Required `sst-*` ids unique, `WORKBENCHES` entry with the exact channel/paths/readOnly, existing sections/channels unchanged, `createWorkbenchBridge` read-only handling present, package lists the six Structured inputs, adapter has no `/api/`, `fetch`, token, or write path |
| `SLL-SERVED-01` | Served bytes and CSP | Every Structured route returns exact committed bytes with the right content type; standalone has no CSP; derived carries `frame-ancestors <suite>` only; peer `/session.json` and `/api/v1/*` 404; unknown peer path 404 |
| `SLL-OPEN-01` | Open through the service | JSON, XML, and HTML-with-doctype workspace files open through the shell; format reported (`json`/`xml`/`html`); tab name shown; dirty line clean; the page tree renders the expected root kind and node count |
| `SLL-READONLY-01` | Read-only enforcement | No Save/New/Save As control is enabled or present in the Structured pane; no download fires; the workspace file bytes are unchanged after opening it, and the page source view is a non-editable `<pre>` (no textarea); the adapter exposes no save path |
| `SLL-FORMAT-01` | Format handling and failures | An HTML fragment without doctype fails under `auto` with a positioned error and keeps the previous document; selecting `html` in the workbench and opening again succeeds; a nonexistent path read fails with the shell's own status and no page error |
| `SLL-ORIGIN-01` | Origin separation | The peer frame cannot reach `/api/v1/read`, `/api/v1/save`, or `/session.json` even with the token; no token appears in peer request headers or peer state; a foreign-origin frame posting the channel is ignored |
| `SLL-FALLBACK-01` | Fallback | With the adapter blocked the shell reports the handshake timeout, the frame stays usable (its own text box loads a document), nothing claims success, and `/structured.html` standalone still loads a file through its own controls |
| `SLL-BRW-01` | Chromium live behavior | All live stages pass in Chromium; stage results recorded |
| `SLL-BRW-02` | Firefox live behavior | All live stages pass in Firefox; stage results recorded |
| `SLL-PKG-01` | Package | The package builds outside the checkout with the six Structured files and valid hashes, starts and reports its origins, and a copy with a tampered Structured manifest (derived sha and `insertedLine`) refuses to start naming the field |
| `SLL-REG-01` | Structured regressions | `scripts/check-structured-html.mjs` passes at this head (which runs the XML and JSON batteries) |
| `SLL-REG-02` | CSV launcher regression | `scripts/check-csv-launcher.mjs` passes at this head with `--peer-root` (16 rows) |
| `SLL-REG-03` | Historical chain | `scripts/check-mg7-remediation.mjs` passes at this head with `--peer-root` (7 pass / 0 fail / 2 unrun) |
| `SLL-SELF-02` | Final self-check | Worktree still clean after the batteries, battery bytes tracked and unchanged |

Rows that cannot run on a host are recorded `unrun` or `blocked` with the reason and are never upgraded later.

## Rollback

The integration is additive. Reverting the phase branch to `aa07063` removes the Structured adapter, derivation, manifest, shell section, and package entries, reverts the two recorded scope allowances, and restores the accepted standalone inspector and batteries exactly; `/structured.html` is the standalone rollback while the integration is present. The rehearsal is `git diff --name-only aa07063..HEAD`, which must list only the authorized paths plus this handoff.
