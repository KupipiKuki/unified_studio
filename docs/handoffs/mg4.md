# MG4 workbench integration handoff — Notepad pilot

**State:** Authorized for implementation on `phase/mg4-workbench-notepad`, based on [MG3](mg3.md#gate-evidence) closeout `ca9a5b2ea62f82653f54894109919ade7554539f` (accepted candidate `175e9102cfc15a8078f5299fd6285f4c495e7226`, tree `359a98a582428075a55097f7eb57bd6c6d42077e`, SysML blob `7891347144a3d495cb5b88beac07cff69a84590d`). The [Notepad MG2 candidate](mg2.md#notepad-pilot-gate-decision) is `5e87ab9f2be1c1aeccc2c58cf9530194b2b4357d` with pinned blob `3d4bda0f04634bf5feffa1876316a9f0e1084018`.

## Scope

- **US-002, US-004:** Integrate one workbench, Notepad, into the suite shell. With an approved MG3 workspace, open a workspace document by relative path, edit it in the real pinned Notepad UI, and save it back through the MG3 service with exact-byte and encoding-policy parity. The pinned standalone page remains the rollback and fallback.
- **US-008:** Bind workbench behavior, parity, and fallback evidence to one frozen suite revision, the Notepad pin, the toolchain, and both Windows and WSL2.
- **US-001 boundary retained:** The workbench runs on the peer origin and never receives suite file authority directly. All workspace reads and saves are performed by the suite origin after its own Origin, Host, and session checks.
- **US-005 retained:** No execution, transfer, dynamic approval, or directory-browsing endpoint is added. Notebook work stays inert and out of this pilot.

Markdown and Notebook integration are not part of this gate; each needs its own increment and evidence. Do not modify the pinned app repositories, `model/unified-studio.sysml`, `contracts/`, `prototypes/ag0/`, or the accepted MG2 candidates.

## Design

1. Keep `GET /notepad.html` on the peer origin byte-exact (the MG3 pinned-artifact check must keep passing). Add a suite-owned derived document, `GET /notepad-workbench.html`, produced deterministically from the pinned standalone blob by inserting exactly one `<script src="/studio-workbench-adapter.js">` reference before any application script (with `defer` only if the application's own scripts are deferred, so the adapter always installs first) and nothing else. Record the source blob, the inserted line, and the derived document SHA-256. Serving a derived document is not a claim that the pinned artifact changed.
2. Serve `studio-workbench-adapter.js` from the peer origin. It has no session token and no workspace authority; its only job is to bridge the workbench UI and the suite shell with `postMessage`. Both sides validate the exact expected peer/suite origin and the expected source window, and ignore anything else. The suite never posts the session token to the peer origin.
3. Open uses the application's own fallback seam: the adapter assigns a `File` built from the bytes the suite already read into the page's existing file input and dispatches `change`, so tab creation, decode policy, BOM handling, size guard, and format detection remain the pinned app's. Do not reimplement them in the adapter.
4. Save and Save As override the page's `showSaveFilePicker` with a synthetic handle whose `createWritable()` forwards the requested bytes to the suite shell; the shell performs `POST /api/v1/save` for the current workspace-relative path, or a new path chosen in suite chrome. The adapter reports success only after the service confirms persistence and preserves the app's dirty-state semantics.
5. Suite chrome supplies the workspace-relative path (no directory browsing endpoint) and exposes Open, Save, Save As, a dirty indicator, and an explicit "Open standalone" fallback link to the unchanged pinned page. If the adapter handshake does not complete in a bounded time, or a save is denied, the shell shows the failure, keeps the document in the workbench, and points at the standalone page instead of claiming success.
6. The derived workbench document inherits the pinned page's CDN dependencies. Offline behavior is measured, not promised: the MG3 offline limitation for legacy pages still applies.

Feasibility is checked before the full build: a browser spike must confirm that assigning `input.files` and dispatching `change` opens a tab, that a synthetic save handle reaches the service, and that both work in Chromium and Firefox. If any seam fails, stop and return the design to the Architect; do not modify the pinned app.

## Deliverables

- `launcher/main.ts`: peer-origin serving of the derived workbench document and adapter, with deterministic derivation and no new API routes.
- `launcher/index.html`, `launcher/app.js`: workbench chrome, bridge client, path entry, dirty and error states, standalone fallback.
- `adapters/notepad/`: the adapter script and the derivation/validation logic, suite-owned and packaged only as suite assets.
- `scripts/package-mg4.mjs` or an extension of the MG3 package script: include the adapter and derived-document builder or recorded artifact. Do not distribute pinned peer bytes or CDN assets.
- `scripts/check-mg4.mjs`: independent battery owned by the secondary coder in a separate worktree.
- `README.md`: workbench usage, fallback, and rollback.

## Acceptance evidence

| Check | Expected evidence |
| --- | --- |
| Pinned integrity | `/notepad.html` still serves the exact pinned bytes; the derived document differs only by the recorded adapter reference; MG3 pinned and browser rows still pass. |
| Open and save | Representative UTF-8 LF, uniform CRLF, and BOM fixtures open with the app's own metadata, save exact bytes through the service, and reopen unchanged. Create-only New file still refuses overwrite with `conflict`. |
| Parity | The same fixture opened in the suite-hosted workbench and the pinned standalone page yields the same tab name, content, format, and save bytes; editor behavior is otherwise the pinned app's. |
| Origin separation | The workbench cannot call the workspace API even when given a token; foreign-origin messages are ignored; no token appears in peer-origin state or traffic. |
| Fallback | With the adapter blocked or failing to handshake, the shell reports the condition, nothing is lost, and the unchanged standalone page still opens and works. |
| Regression and platforms | The full MG3 battery still passes; MG4 runs pass on Windows and WSL2 in Chromium and Firefox, with any blocked, failed, or unrun checks retained. |

Primary coder owns `launcher/`, `adapters/`, and launcher usage in `README.md`. Secondary coder owns `scripts/check-mg4.mjs` in a separate worktree. Architect owns this handoff, the model trace, and the gate; independent QA and audit review the same frozen revision. Configured roles: Architect `openai/gpt-6.2-sol`, primary `alibaba-token-plan/qwen3.8-flash`, secondary `openai/gpt-6-luna`, QA `opencode-go/minimax-m3.1-flash`, Auditor `opencode-go/gemini-4-argon`. The Architect session records its actual model with the gate, as in MG3.

Freeze one candidate before independent QA and audit. Record failures, unavailable controls, and unrun checks. Do not start the Markdown workbench until this decision is recorded.

## Gate evidence

**Decision: accepted** on candidate commit `9cc28b704a58f427da45bc32f31ed409724c69d0` (tree `a4bf69f3383c187bf8219df160a6942536f7a010`) on `phase/mg4-workbench-notepad`, based on MG3 closeout `ca9a5b2ea62f82653f54894109919ade7554539f` (tree `aa44b182700832363b66b01283a7a7a284155910`). SysML model blob `7891347144a3d495cb5b88beac07cff69a84590d` and this handoff at blob `7f2c151720585519464108280af9fe41f797c884` were not modified by the phase. Pinned Notepad stays at `5e87ab9f2be1c1aeccc2c58cf9530194b2b4357d` / launcher pin `f9e0dedc13b3902e617e8df8307acccbfcc91a49` / blob `3d4bda0f04634bf5feffa1876316a9f0e1084018`.

### Frozen verification

`scripts/check-mg4.mjs` ran against the frozen commit with the pinned peers under `C:\Git` and `/mnt/c/Git`:

| Run | Result | Report SHA-256 |
| --- | --- | --- |
| Windows, fresh evidence directory | 11 pass / 0 fail / 1 unrun, exit 0 | `9d31b676d66f61fd234f992922b4f8a9f6cab6488dddbb2341486c9a89c82d65` |
| WSL2 (Linux-local clone of the same commit) | 11 pass / 0 fail / 1 unrun, exit 0 | `2784fffff648f26aedb4a08ac2afd8d6d2441135b235f77e82d868b48b734b96` |
| Independent QA, Windows run 1 | 11 pass / 0 fail / 1 unrun, exit 0 | `d04c96624cbf417c202694987296e0b7e1c0130c73b962e09186d48f331ea17f` |
| Independent QA, Windows run 2 | 11 pass / 0 fail / 1 unrun, exit 0 | `adeea6cdde2dfc7fd9e4f34c133ee1cacd6cff50500e0b28c7844c23e0c85f50` |

All reports carry head `9cc28b70…` and tree `a4bf69f3…`. Windows runs have rows 1–11 `pass` and row 12 (`MG4-PLAT-02`, WSL2 Chromium and Firefox) `unrun`; the WSL2 run is the reciprocal, with row 11 (`MG4-PLAT-01`, Windows host) `unrun` and row 12 `pass`. Neither `unrun` row was upgraded. The MG3 regression row (`MG4-REG-01`) passed in every run with identical counts 57 pass / 5 info / 3 unrun / 0 fail / 0 blocked and sub-report SHA-256 `87322909…` (Windows), `331679f0…` (WSL2), `afc02466…` (QA run 1), `71324318…` (QA run 2).

Derived `/notepad-workbench.html` is 175881 bytes, SHA-256 `965673f84b782ccce9035b0f9f3540601b58a22fe1527d3e06de480c668fca5c`, differing from the pinned blob only by the recorded 53-byte adapter reference at insert index 50543; adapter SHA-256 `3504c84bd926d72b1f8d39919752e18b085c7aef3d4fdbb774ce9f74e5f7633f`. Standalone and workbench saves produced identical bytes (parity fixture SHA-256 `a8d905d0f8dd01a6f6d9d1d75407972548a91114260c15b68433f22ce77c3cd1`).

### Recorded deviations

1. Open uses a `window.showOpenFilePicker` shim rather than assigning `input.files` as the design wording suggested, so the pinned app retains a file handle and `Ctrl+S` saves through the service while its own decode, BOM, size, tab, and dirty logic stay authoritative.
2. The frame intentionally omits the `sandbox` attribute: a sandboxed document without `allow-same-origin` gets an opaque origin, which defeats the exact origin/source checks. Isolation is carried by the distinct loopback peer origin, no token or API route on the peer listener, Origin/CORS enforcement on `/api/v1/*`, and `frame-ancestors` pinning.
3. Saves are bounded by the 2 MiB JSON request cap; denials keep the document and never claim success. Larger-file resilience stays with MG5/MG6.
4. Root `package.json` (`{"private":true,"type":"module"}`) was added after a retained pre-freeze failure: a stray typeless `package.json` in the parent directory made Node emit a module-type warning that pushed the launcher's real missing-pin message past the `check-mg3` stderr capture. The failed run (`3c48cfe9…`) is retained; the pre-freeze rerun (`b89b82ac…`) and verifier self-test (`b188d841…`) preceded the host-row classification fix at `9cc28b7`.

### Independent review

- QA (`opencode-go/minimax-m3.1-flash`): **PASS**. Reproduced the battery twice with matching counts, then independently re-derived the pinned and derived hashes, exercised open/edit/save/reopen/Save As/create-only conflict with LF, CRLF, and BOM fixtures, proved standalone byte parity, probed cross-origin denial and foreign-message rejection, blocked the adapter to confirm fallback without false success, and built and started the package outside the repository. It found no candidate-blocking defect and did not modify the repository.
- Auditor (`opencode-go/gemini-4-argon`): **CLEAR**. The diff from MG3 contains only the launcher, `adapters/notepad/`, the MG4 verifier, package-script additions, `README.md`, the module-type fix, and architect docs. `model/unified-studio.sysml`, `contracts/`, `prototypes/ag0/`, and the three peer checkouts and accepted MG2 candidates were unchanged. Role and model assignments are independent and the evidence artifacts support every gate claim.

### Carried limits

Markdown and Notebook workbenches stay with later MG4 increments. Cross-workbench transfer, durable acknowledgment and replay, cross-request file identity, and out-of-band conflict recovery stay with MG5. Execution isolation and representative large-file resilience stay with MG6. The packaged launcher omits the root `package.json`, so an unpacked copy can re-emit Node's module-type warning; adding it to the package allowlist and rehearsing upgrade/rollback remain MG7 release work. The derived page inherits the pinned CDN dependencies, so the MG3 offline limitation applies to the workbench as well. Rollback is demonstrated by the byte-exact `/notepad.html` pin, the `MG3-PKG-05` content-address re-verification, and the working standalone fallback. Cross-Studio `XS-01`, `XS-02`, and `XS-03` remain open in their owning repositories.

Model trace for this gate: primary coder `alibaba-token-plan/qwen3.8-flash`, secondary coder `openai/gpt-6-luna`, QA `opencode-go/minimax-m3.1-flash`, Auditor `opencode-go/gemini-4-argon`, Architect session `opencode/deepseek-v4.1-flash-free` against the configured `openai/gpt-6.2-sol` default. Evidence remains in OpenCode scratch under `mg4-frozen-win/`, `mg4-wsl-report.json`, `mg4-qa-minimax/`, `mg4-qa-minimax-run2/`, the retained pre-freeze runs, and `mg4-gate-evidence.md`.

The [Markdown workbench increment](mg4-markdown.md) is authorized separately on `phase/mg4-workbench-markdown`; Notebook remains later. This gate record is unchanged by that increment.
