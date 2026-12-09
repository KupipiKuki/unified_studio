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
