# CSV Studio launcher integration (US-006, increment 3)

**Status:** accepted by the Architect on 2026-12-14 at candidate `62d83f1d70d11c07e23c66ab8ca8da698c586a3b` (tree `989b06bfc8ab50801432dea92fe8cba2680b46bf`). Base revision `b837889ca1ec17be27e87d0a3709768e648eb339` (tree `2d93017d407337e96d7570797d3d9b711b7f5253`), the accepted increment 2 plus its gate record.

Requirement: **US-006**, wiring the standalone CSV workbench into the Unified Studio shell as a first-party workbench, with the US-001 boundary retained (the peer origin holds no session token and no file authority) and US-005 retained (opening, saving, and attaching are inert; no execution, transfer, or directory browsing is added). US-001, US-003, and US-005 remain unclaimed by the CSV workbench itself. Transfers and persistence beyond save are out of scope.

Unlike the three peer workbenches, CSV Studio is suite-owned: there is no pinned peer blob and no derivation from a peer will be undone. The standalone page `workbenches/csv/index.html` remains byte-exact as the rollback, and the launcher serves a derived page with the bridge adapter injected.

## Scope

Authorized paths:

- `adapters/csv/csv-workbench-adapter.js` - new suite-owned peer-origin bridge.
- `adapters/csv/derive.mjs` - new deterministic derivation and path constants.
- `adapters/csv/workbench-derivation.json` - new recorded manifest.
- `workbenches/csv/csv-ui.js` - additive only: `saveBytes()`, `markSaved()`, and control sync on load.
- `launcher/main.ts` - serve the CSV assets and derived page on the peer origin; no new API route.
- `launcher/app.js`, `launcher/index.html` - CSV shell section and `WORKBENCHES` entry.
- `scripts/package-mg3.mjs` - allowlist the CSV adapter, derived assets, and workbench files.
- `scripts/check-csv-launcher.mjs` - new independent battery, authored by the Architect.
- `.gitattributes` - pin `workbenches/**` and `scripts/fixtures/**` as `-text` so their bytes are never line-ending converted.
- `README.md` - short CSV usage, fallback, and rollback paragraph (additive).
- Documentation updates at the gate: this handoff's gate record and the roadmap row.

**Frozen, do not modify:** `workbenches/csv/csv-core.js`, `workbenches/csv/csv-calc.js`, `workbenches/csv/index.html`, `scripts/check-csv.mjs`, `scripts/check-csv-calc.mjs`, `scripts/fixtures/csv/**`, `scripts/fixtures/csv-calc/**`, `contracts/**`, `model/**`, `adapters/notepad/**`, `adapters/markdown/**`, `adapters/notebook/**`, `launcher/transfer.ts`, `launcher/exec.ts`, `launcher/exec.html`, `launcher/exec.js`, `scripts/verify-pins.mjs`, `scripts/release-rehearse.mjs`, and the accepted batteries `scripts/check-mg3.mjs`, `scripts/check-mg4*.mjs`, `scripts/check-mg5.mjs`, `scripts/check-mg6.mjs`, `scripts/check-mg7*.mjs`, `scripts/check-foundation.mjs`, `scripts/check-contracts.mjs`. If a frozen battery fails because it pins a fixed route list or a fixed packaged-file list that a fourth workbench necessarily extends, stop, record it, and raise change control instead of editing it.

Out of scope: transfers to or from CSV, CSV execution, reopening the last workspace, file-size caps, offline packaging of anything, and any change to the three peer workbenches or their sections.

## Behavior contract

1. **Peer route map.** The peer origin serves exactly the existing three pinned pages, derived pages, and adapters, plus:
   - `GET /csv.html` - byte-exact `workbenches/csv/index.html`, `text/html; charset=utf-8`, no CSP header.
   - `GET /csv-ui.js`, `GET /csv-core.js`, `GET /csv-calc.js` - byte-exact files from `workbenches/csv/`, `text/javascript; charset=utf-8`.
   - `GET /csv-workbench.html` - the derived page, `text/html; charset=utf-8`, `Content-Security-Policy: frame-ancestors <suiteOrigin>` and no other CSP directive.
   - `GET /csv-workbench-adapter.js` - byte-exact `adapters/csv/csv-workbench-adapter.js`, `text/javascript; charset=utf-8`.
   No `POST` route, no `/api/*` path, and no session or workspace path exists on the peer origin; unknown peer paths still return 404.

2. **Derivation and startup verification.** The derivation is one inserted line: the adapter reference `<script src="/csv-workbench-adapter.js"></script>\n` immediately before the unique `<script type="module" src="./csv-ui.js"></script>` tag in `workbenches/csv/index.html`, with every other byte unchanged. `adapters/csv/derive.mjs` exports `deriveCsvWorkbench(sourceBytes, insertedLine)` returning `{ bytes, insertIndex }`, and throws with a named error when the anchor is absent or appears more than once; it also exports `CSV_WORKBENCH_PATH = "/csv-workbench.html"`, `CSV_WORKBENCH_ADAPTER_PATH = "/csv-workbench-adapter.js"`, and `CSV_STANDALONE_PATH = "/csv.html"`. `adapters/csv/workbench-derivation.json` records `sourceFile`, `insertedLine`, `insertIndex`, `sourceBytes`, `sourceSha256`, `adapterSha256`, `derivedBytes`, `derivedSha256`. At startup `launcher/main.ts` recomputes each value from the committed files and aborts startup with an error whose text contains `CSV derivation failed:` and the mismatched field name (for example `CSV derivation failed: derivedSha256 mismatch (got ...).`) on any difference.

3. **Adapter protocol.** Channel `unified-studio-csv-workbench-v1`, protocol `1`. The adapter reads `?suite=`; unless it matches `^http://127\.0\.0\.1:[0-9]{1,5}$` the adapter is inert (no handshake, no listeners). Outbound messages go only to `window.parent` with the suite origin as `targetOrigin`. Inbound messages are accepted only when `event.origin` equals the suite origin, `event.source` equals `window.parent`, and `data.channel` matches. The adapter sends `studio:hello` once the workbench module has exposed `window.csvStudio`, retries the hello on a bounded interval until `studio:welcome`, and sends nothing else before the welcome. The adapter never calls `/api/...`, never uses `fetch`, and holds no session token. The `error` field in `studio:state` reports failures detected on the peer origin itself (a failed `saveBytes`, a rejected parse on open, a missing path); a shell denial that the shell has already written into its own status line (a failed read or a rejected save request) is not echoed back as an `error`, so the shell's authoritative message is not overwritten by a `Workbench reported:` line.

4. **State reporting.** On welcome and whenever a reported value changes, the adapter posts `studio:state` with `tabName` (the current file name, or `untitled.csv` before any open or new), `dirty` (the workbench's `getState().dirty`), `tabCount: 1`, `saveStatus` (`"idle"` before open/new, `"clean"` after open or new, `"dirty"` while the table is dirty, `"saved"` after a confirmed save), and `error` when the last operation failed. The adapter polls the workbench state at most every 250 ms so the shell dirty indicator follows edits without a command.

5. **Open.** The shell's Open command posts `studio:command` `{command:"open"}`; the adapter requests `studio:open-request` and, on `studio:reply` `outcome:"ok"`, decodes `files[0].base64` to bytes and calls `window.csvStudio.loadBytes(bytes, { encoding: "auto", delimiter: ",", header: true })`. On `ok:true` it records the file name and workspace-relative path, sets `createOnly` false and `saveStatus` `"clean"`, and posts state. On `ok:false` the previous document stays exactly as it was, nothing is partially loaded, and the state carries an `error` naming the decode or parse failure. An abort or error reply from the shell changes nothing and posts state without an `error`, leaving the shell's own failure message visible.

6. **New.** The shell's New command posts `{command:"new", relativePath}`; the adapter calls `window.csvStudio.loadText("", { delimiter: ",", header: true })`, records the path and file name with `createOnly = true`, sets `saveStatus` `"clean"`, and posts state. The create-only flag applies to the next save, which the shell sends with `If-None-Match: *`.

7. **Save bytes (workbench side).** `window.csvStudio.saveBytes()` is added to `workbenches/csv/csv-ui.js` and returns `{ ok:true, bytes, byteLength, encoding, bom }` or `{ ok:false, error }`. It serializes the **raw table only** - never calculated columns, always every row in storage order - using the current delimiter, header flag, export encoding, BOM checkbox, and EOL control, through the existing `core.buildExport` path. When the export encoding fails (Windows-1252 unmappable), it returns `ok:false` with the same message `doExport` shows, naming the row, column, and character. `window.csvStudio.markSaved()` sets the dirty flag false and refreshes the status line. `getState()` keeps its existing shape.

8. **Save flow.** The shell's Save command posts `{command:"save"}`. The adapter calls `saveBytes()`. If it fails, the adapter posts state with that `error` and sends no save request: nothing is written and the document stays dirty. If it succeeds, the adapter requests `studio:save-request` with `{ relativePath: currentPath, createOnly, bytesBase64, byteLength }`. On `studio:reply` `outcome:"ok"` it calls `markSaved()`, clears `createOnly`, sets `saveStatus` `"saved"`, and posts state. On `outcome:"error"` or `"abort"` the document is left untouched, `saveStatus` is `"dirty"` when dirty, and the adapter posts that state without an `error`, leaving the shell's own `Save rejected for ...` status visible. With no current path the adapter posts an `error` asking for Save As and sends no request.

9. **Save As.** The shell's Save As command posts `{command:"save-as"}`. The adapter requests `studio:saveas-request` with a suggested name (the current file name or `table.csv`); on `outcome:"ok"` it adopts the returned `relativePath` and name with `createOnly` false and then runs the save flow against that path. On abort or error nothing changes.

10. **Load carries the file format.** When `loadBytes` adopts a table it syncs the save-format controls to the loaded document: `#csv-export-encoding` to the decoded encoding, `#csv-export-bom` to whether the input carried a UTF-8 BOM, and `#csv-eol` to the loaded table's EOL when that EOL is exactly `\r\n`, `\n`, or `\r`; anything else leaves `#csv-eol` unchanged. `#csv-delimiter` and `#csv-header` are set from the load options as they already are. Opening a UTF-8 LF, UTF-8 CRLF, UTF-8 BOM, or Windows-1252 file and saving with no edits therefore writes bytes identical to the input. Changing delimiter, header, encoding, BOM, or EOL controls afterwards does not set `dirty`; the dirty flag continues to track table edits only.

11. **Document contract on save.** The shell bridge performs the persistence exactly as for the other workbenches: `POST /api/v1/save` on the suite origin with `X-Studio-Session`, a document record whose `source` is `{ kind: "bytes", bytesBase64 }` and whose `format` is the path extension via `wbFormatFor` (so `csv` for `x.csv`), and `If-None-Match: *` when `createOnly`. The launcher's existing `createWorkbenchBridge` and the existing save path are reused with the `csv-*` ids; no token crosses to the peer origin.

12. **Shell UI.** `launcher/index.html` gains one section after the Notebook section, before the Transfer section, with exactly these ids once each: `csv-path`, `csv-load`, `csv-open`, `csv-new`, `csv-save`, `csv-save-as`, `csv-standalone`, `csv-status`, `csv-dirty`, `csv-frame-host`, and the same wording pattern as the Notebook section (path placeholder `data/table.csv`, status text "Workbench not attached; the standalone CSV page remains the rollback."). `launcher/app.js` gains a `WORKBENCHES` entry `{ app: "csv", label: "CSV", prefix: "csv", channel: "unified-studio-csv-workbench-v1", workbenchPath: "/csv-workbench.html", standalonePage: "csv.html", frameTitle: "CSV workbench (peer origin)", stateKey: "saveStatus", stateLabel: (value) => "save status: " + (value || "?"), denialTail: ... }`. Every existing section, id, channel name, and status string is unchanged. The Transfer and Execute sections keep their three-app behaviour; CSV is neither a transfer source nor a transfer target in this increment.

13. **Package allowlist.** `scripts/package-mg3.mjs` adds the seven files `adapters/csv/csv-workbench-adapter.js`, `adapters/csv/derive.mjs`, `adapters/csv/workbench-derivation.json`, `workbenches/csv/index.html`, `workbenches/csv/csv-ui.js`, `workbenches/csv/csv-core.js`, `workbenches/csv/csv-calc.js` to its allowlisted input list and names the CSV assets in the generated package README. The release manifest's `peers` object keeps its three peer entries (CSV is suite-owned, not a peer); the generated `files` map includes the new suite assets. Packaged bytes are not pushed into the workspace.

14. **Regression and evidence.** Both accepted CSV batteries (`scripts/check-csv.mjs` and `scripts/check-csv-calc.mjs`) pass at the head, and the new battery records browser evidence for Chromium and Firefox and records any row it cannot run as `unrun`. No new route or behavior is added beyond the contract above.

## Required workbench and adapter surface (fixed)

`workbenches/csv/csv-ui.js` exports on `window.csvStudio` in addition to its existing members:

```js
saveBytes()   // -> { ok:true, bytes: Uint8Array, byteLength: number, encoding: "utf-8"|"windows-1252", bom: boolean }
              //  | { ok:false, error: { message, code?, ... } }
markSaved()   // -> void; clears dirty and re-renders the status line
```

`launcher/app.js` bridge wiring is the existing `createWorkbenchBridge(cfg)` unchanged; `launcher/main.ts` adds a startup helper named `addCsvWorkbench(pages)` (matching `addNotepadWorkbench`, `addMarkdownWorkbench`, `addNotebookWorkbench`) that registers the CSV peer assets and verifies `adapters/csv/workbench-derivation.json`, and adds `CSV_WORKBENCH_PATH` to the `frame-ancestors` condition for the peer origin.

Message direction summary (identical to the three peer workbenches except the adapter lives on a suite-owned page):

- peer -> suite: `studio:hello`, `studio:state`, `studio:open-request`, `studio:save-request`, `studio:saveas-request`
- suite -> peer: `studio:welcome`, `studio:command`, `studio:reply`

## Acceptance evidence

| ID | Check | Expected evidence |
| --- | --- | --- |
| `CSV-LAUNCH-01` | Frozen identity, clean tree, scope and route boundary | `--expect-head` matches, tree clean, battery tracked, `launcher/main.ts` exposes only `/api/v1/read` and `/api/v1/save` literals, frozen paths unchanged from the base |
| `CSV-LAUNCH-02` | Derivation and manifest binding | Independent re-derivation matches `insertIndex`, source/adapter/derived SHA-256 and byte lengths; removing the inserted line restores the source byte for byte; `derive.mjs` throws on a missing or duplicated anchor |
| `CSV-LAUNCH-03` | Static shell and package wiring | Required `csv-*` ids unique, `WORKBENCHES` entry present with the exact channel and paths, existing `wb-`/`md-`/`nb-` ids unchanged, package allowlist lists all seven CSV inputs, adapter source has no `/api/`, no `fetch`, no token handling |
| `CSV-LAUNCH-04` | Open through the service | UTF-8 LF fixture opens in the workbench table with the file name, `saveStatus` clean, shell dirty line names the tab |
| `CSV-LAUNCH-05` | Edit and Save | A cell edit makes the shell dirty; Save confirms and writes the exact expected bytes; reopening shows the saved value; a malformed source apply is not saved |
| `CSV-LAUNCH-06` | Save fidelity | UTF-8 CRLF, UTF-8 BOM, and Windows-1252 fixtures opened and saved without edits keep their bytes identical |
| `CSV-LAUNCH-07` | Save As and create-only New | Save As writes a new path without touching the source; New on an existing path is refused with `conflict`, leaves the file unchanged and the document dirty, and triggers no download |
| `CSV-LAUNCH-08` | Derived views and fail-closed save | A calculated column, filter, and sort never appear in saved bytes; a Windows-1252 save of a cell with `漢` is refused, names row and column, writes nothing, and leaves the document dirty |
| `CSV-LAUNCH-09` | Origin separation | The peer frame cannot reach `/api/v1/read`, `/api/v1/save`, or `/session.json` even when handed the token; no token appears in peer request headers or peer state; a foreign-origin frame posting the channel is ignored |
| `CSV-LAUNCH-10` | Fallback | With the adapter blocked the shell reports a handshake timeout, the frame stays usable, nothing claims success, and `/csv.html` standalone still loads and opens a file through its own input |
| `CSV-LAUNCH-11` | Served bytes and CSP | Every CSV route returns the exact committed bytes, the standalone page carries no CSP, and the derived page carries `frame-ancestors <suite>` only, in both engines |
| `CSV-LAUNCH-12` | Chromium live behavior | All live stages pass in Chromium; stage results recorded |
| `CSV-LAUNCH-13` | Firefox live behavior | All live stages pass in Firefox; stage results recorded |
| `CSV-LAUNCH-14` | Package | The package builds outside the checkout with the seven CSV files and valid file hashes, starts and reports its origins, and a package copy whose CSV manifest is tampered refuses to start |
| `CSV-LAUNCH-15` | Regression | `scripts/check-csv.mjs` (17/0/0) and `scripts/check-csv-calc.mjs` (13/0/0) pass at the head |
| `CSV-LAUNCH-16` | Self-check | Battery tracked, clean tree at start, HEAD and tree and file SHA-256 recorded; browser rows `unrun` with a reason when no browser was requested; zero-engine control classified `unrun` |

Rows that cannot run on a host are recorded `unrun` or `blocked` with the reason and are never upgraded later.

## Change-control record

Running the accepted historical chain against this phase exposed a pre-existing repository-hygiene defect introduced with the increment-1 and increment-2 CSV files, independent of this phase's code: the coder-written `workbenches/csv/*` files and `scripts/fixtures/csv/crlf.csv` were committed with CRLF bytes, while `.gitattributes` protected only `adapters/**` as `-text`. In the main checkout the local `core.autocrlf=false` kept working bytes equal to the stored blobs, so the package and derivation checks passed. The accepted batteries create temporary snapshot repositories with `git init` and `git add -A`, where the system `core.autocrlf=true` normalizes those blobs to LF, so `git show HEAD:<path>` no longer equals the working file and `MG3-PKG-01` fails inside `check-mg7-remediation`. The failure therefore exists at the accepted base as well as here.

Decision: add `.gitattributes` lines pinning `workbenches/**` and `scripts/fixtures/**` to `-text`. This changes no product byte and no accepted manifest hash; the CSV sources and synthetic fixtures (including the CRLF and Windows-1252 cases) remain byte-exact in every checkout and in snapshot repositories. The alternative of rewriting the accepted CSV files to LF would alter bytes accepted in increments 1 and 2 and their recorded SHA-256 values, so it is rejected.

## Roles

- **Architect** (`opencode/deepseek-v4.1-flash-free`): this handoff, `scripts/check-csv-launcher.mjs`, and the gate record.
- **Primary coder** (Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`): the adapter, derivation, manifest, `launcher/`, `workbenches/csv/csv-ui.js` additions, package allowlist, and README paragraph.
- **QA/QC** (`opencode/gpt-6-luna`): independent battery run, hands-on browser checks in both engines on the frozen candidate, regression check.
- **Auditor** (Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`): scope, contract conformance, and evidence review.

## Freeze and evidence

Freeze one candidate commit before QA. Evidence lives outside the checkout per run: report JSON with a SHA-256, stdout and stderr, browser versions, and file hashes. QA and the Auditor review the same frozen candidate; a fix after review changes the candidate and re-runs the affected rows and both CSV batteries.

## Rollback

The integration is additive. Reverting the phase branch to `b837889` removes the CSV adapter, generation, shell section, and package entries, and restores the accepted increment-2 line exactly; `workbenches/csv/index.html` at `/csv.html` is the standalone rollback while the integration is present. The rehearsal is `git diff --name-only b837889..HEAD`, which must list only the authorized paths plus this handoff. No launcher behavior for the three peer workbenches, transfer, or execution changes.

## Gate evidence

**Decision: accepted** on candidate `62d83f1d70d11c07e23c66ab8ca8da698c586a3b` (tree `989b06bfc8ab50801432dea92fe8cba2680b46bf`) on `phase/csv-launcher-integration`, based on `b837889` (tree `2d93017d407337e96d7570797d3d9b711b7f5253`). The candidate adds the suite-owned CSV bridge adapter, its deterministic derivation and recorded manifest, the peer-origin CSV routes, the shell section and `WORKBENCHES` entry, the additive `saveBytes`/`markSaved`/load-format sync, the package allowlist entries, the README paragraph, and the `.gitattributes` byte-preservation lines. `workbenches/csv/csv-core.js`, `csv-calc.js`, and `index.html`, both accepted CSV batteries and their fixtures, `contracts/`, `model/`, the three peer adapters, `launcher/transfer.ts`, `launcher/exec.*`, and every accepted MG battery are byte-identical to the base. This gate record is a docs-only child of the candidate and changes no verified byte.

**Role and model trace.** Architect `opencode/deepseek-v4.1-flash-free` against the configured `openai/gpt-6.2-sol` default; primary coder Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`; QA `opencode/gpt-6-luna`; Auditor Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`. Neither reviewer contributed to the adapter, derivation, UI additions, or launcher wiring; the handoff and battery are Architect-authored. A secondary coder was not used.

**Environment.** Windows 11 native, Node `v24.20.0`, Playwright `1.65.1`; Chromium `159.0.8154.6`, Firefox `159.0`. Pinned peers present under `C:\Git` at their accepted revisions.

**Frozen evidence.** Architect battery at the accepted revision: 16 pass / 0 fail / 0 blocked / 0 unrun, report SHA-256 `8d01af8eb575023a9e1454da524a54a20e63cedbf86cc73bce90c131c49efb69` (`C:\Users\jmc53\AppData\Local\Temp\opencode\csv-launcher-probe6\csv-launcher-report.json`), including the increment-1 sub-run 17/0/0 and increment-2 sub-run 13/0/0 at the same head. QA independently reproduced 16/0/0 at the same head (report SHA-256 `532167520c473ade993d2ae814030082da4c982e204ca610d2aede1efe279bb5`). Accepted historical chain `scripts/check-mg7-remediation.mjs` at the accepted head: 7 pass / 0 fail / 0 blocked / 2 unrun, report SHA-256 `a8d9f866d4a068338425f6696bf819fad24d5555881c07ee0289cd3b3fd5aeb6` (Architect) and `f0060fd1117010e0592c2f37b81fce001b19b2fae503b821c73df6a1026ab47e` (QA), status-vector SHA-256 `4f0df2b677ab4480e3be2629ce50d4f18db87d0cf6f8e1c191d5b24353209770`; the two `unrun` rows are `MGRM-PKG-02` (release-input controls not requested) and `MGRM-PLAT-02` (WSL2 host evidence, a separate host/session).

**Acceptance rows.** `CSV-LAUNCH-01` through `CSV-LAUNCH-16` all pass at the frozen revision in both engines, including the package build/start/tamper-refusal row and the in-battery regression row.

**Defects found and fixed before freeze.** The first battery runs exposed adapter and battery issues, all fixed before the accepted revision: the adapter echoed shell denials into `studio:state.error`, overwriting the shell's informative `Save rejected ...` line (fixed so only peer-side failures and timeouts carry an error); `saveBytes()` located unmappable cells through the calculated-column export layout instead of the raw layout it actually serialized; the derivation manifest needed regeneration after adapter edits; and the battery had three expectation/ordering slips (evidence directory not created before package build, a last-column Tab edit that is a no-op move so Enter commits instead, and sorted peer-name order). A `.gitattributes` change-control decision closed a pre-existing CRLF hazard in the accepted CSV source/fixture bytes without altering any accepted file or hash. The Auditor's first pass returned PASS with three low findings (`insertedLine` not checked at startup, timeouts falling into the denial-clearing catch, untouched-open clean indicator asserted only for one fixture); all three are closed at `62d83f1`, and the Auditor re-audited as PASS (reply SHA-256 `445E6F27F083AED001C3E5B11CCA56F7A67153C95F5CA268486A48A090F73AA5`, receipt `C:\Users\jmc53\AppData\Local\Temp\opencode\csv-launcher-audit-ev2\mistral-audit-20261214-200013.md`). Several coder bridge runs reported `turn_limit` after landing their edits; each was judged by the battery, not by the run's own claim, and the two small follow-up runs (`c3ae73f`, `f23620f`) finished with `outcome finished`.

**Deferred items and limits.** Transfers to or from CSV, CSV execution, reopening the last workspace, file-size caps, offline packaging of the workbench or CDN assets, and any change to the three peer workbenches, transfer, or execution stay out of this gate. Owner: Architect. Next decision point: the next planned increment or the release gate. US-006 remains partial: the workbench is now in the shell with shared persistence for open/save/save-as and the rollback standalone page, while transfers, execution, and the US-001/US-003/US-005 claims for other studios are unchanged. `CSV-LAUNCH-12` and `CSV-LAUNCH-13` cover exactly Chromium and Firefox on this host and are not generalized; WSL2 host evidence remains a separate run.

**Rollback.** Revert the phase branch to `b837889`; the standalone page at `/csv.html` and the unchanged `workbenches/csv/` files remain the rollback while the integration is present, and the three peer workbenches, transfer, and execution are unaffected.
