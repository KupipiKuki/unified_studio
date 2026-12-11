# MG4 Markdown workbench increment

**Status:** approved by the Architect on `phase/mg4-workbench-markdown`, based on the accepted Notepad gate `63eb66a3bcec482b1156826eb2390aa66ba4ca88` (tree `a025f28833bff600afe9dc0528b99cb56e9f6789`). This increment adds the second workbench, one at a time, as the roadmap requires. Notebook remains later.

Pinned Markdown Studio revision: base `cc35dcf872af4d696f65c2b342e33a9cd6dedd4f`, source `scripts/markdown-studio.html`, blob `567402aac4d087dd1695309fd2a561c8d033de9d`, 243992 bytes. The accepted MG2 Markdown candidate is `32fa3fd0f5f901d03b2869a676e040d1c14348e1`; this increment keeps serving the pinned release page and does not modify the app repository.

## Scope

- US-002: keep `GET /markdown.html` on the peer origin byte-exact against the pin, and prove the standalone page still opens and works.
- US-004: open a workspace-relative Markdown/text file, edit in the pinned app, save exact bytes through the MG3 service, Save As to a workspace-relative path, reopen, and refuse create-only overwrite. Cover at least UTF-8 LF, CRLF, and a BOM fixture, recording the pinned app's own BOM behavior rather than adding a new policy.
- US-008: bind the increment to one frozen suite revision, the Markdown pin, the tested toolchain, Windows and WSL2, Chromium and Firefox, and the full MG3 and MG4-Notepad regression batteries.
- US-001 boundary retained: the workbench runs on the peer origin with no session token and no workspace authority. The suite origin performs every read and save after its own origin, host, and session checks.
- US-005 boundary retained: add no execution, transfer, dynamic approval, or directory-browsing endpoint. The pinned app's existing export, Mermaid, presentation, and peer transfer controls stay the app's own and are not wired to the suite.

Out of scope: Notebook integration, cross-workbench transfer, durable acknowledgment or replay, execution isolation, distribution changes, and any modification to the pinned app repositories, `model/unified-studio.sysml`, `contracts/`, `prototypes/ag0/`, or the accepted MG2 candidates. Do not modify the existing Notepad adapter or the MG4 Notepad gate evidence.

## Design

1. Serve `GET /markdown-workbench.html` on the peer origin as a deterministic derivation of the pinned Markdown blob. Insert exactly one line, `<script src="/markdown-workbench-adapter.js"></script>`, immediately before the unique `<script>` that begins the `Core Application Logic` section (the anchor is the `<!-- ... Core Application Logic ... -->` comment followed by a bare `<script>`), and nothing else. The same one-line derivation and startup verification pattern as Notepad applies, with a Markdown derivation manifest recording source blob, insert index, inserted line, adapter SHA-256, derived SHA-256, and derived byte length. `GET /markdown.html` stays byte-exact.
2. Serve `markdown-workbench-adapter.js` from the peer origin. It carries no session token and no workspace authority. It validates the exact suite loopback origin from `?suite=` and `event.source === window.parent`, replies with `targetOrigin` pinned to that origin, and never asks for or forwards the token. The channel is `unified-studio-markdown-workbench-v1`.
3. Install `window.showOpenFilePicker` and `window.showSaveFilePicker` shims before the pinned app script runs. The pinned Markdown app already prefers `showOpenFilePicker` inside `openFileNativeOrFallback()` and `saveMarkdownNativeOrFallback()`; its tab creation, `file.text()` decode, dirty tracking, saved-content bookkeeping, and download fallback stay the app's own. Synthetic handles forward only bytes to the suite.
4. Open command: click the app's `label[for="fileInput"]`, whose listener calls the pinned native path when the shim exists. New file: stage a create-only empty handle, then click the same label. The suite supplies one workspace-relative path; multiple selection is not required for this pilot.
5. Save command: dispatch the pinned app's own `Ctrl+S` path (`document` keydown) when the active tab has a workspace handle issued by this adapter; otherwise use Save As so an untitled tab never silently falls through to the app's download-and-mark-saved behavior. Save As command: invoke the app's command palette (`#btnCommandPalette`, filter `Save Markdown As`, click the first `.cmd-item`) because the pinned page exposes Save As only there. Adapter handles are tracked by the tab name the app displays; a manual rename may require an explicit Save As, which is acceptable and must be recorded.
6. A save denial from the suite must reject the app's writable. To avoid the pinned Markdown fallback clearing `savedContent` after a remote download, surface the denial as an `AbortError` after the suite has recorded the failure, so the document stays dirty and the shell never claims success. Preserve and display the service's exact failure message in suite chrome.
7. Suite chrome adds an independent Markdown workbench section (path box, Attach, Open, New file, Save, Save As, dirty indicator, status line, standalone rollback) next to the Notepad section. Refactor the suite bridge into one parameterized implementation used by both workbenches, or duplicate it faithfully; either way the Notepad rows and MG3 regression must keep passing unchanged. The Markdown standalone link targets the pinned `/markdown.html`.
8. The derived page inherits the pinned page's CDN dependencies; offline behavior is measured, not promised. A fresh browser profile is required for deterministic tests because the pinned app restores tabs from `localStorage`.

Recorded allowable deviations: Save As runs through the command palette because there is no direct control; save denials use `AbortError` to prevent the pinned download fallback from clearing dirty state; the frame has no `sandbox` attribute for the same opaque-origin reason as Notepad; the practical save ceiling remains the 2 MiB JSON request cap. Do not add a new policy for BOM or line endings.

## Deliverables

- `adapters/markdown/`: adapter, deterministic derivation builder, and derivation manifest.
- `launcher/main.ts`: peer-origin serving of `/markdown-workbench.html` and `/markdown-workbench-adapter.js`, sharing the Notepad derivation/verification pattern, with no new API routes.
- `launcher/index.html`, `launcher/app.js`: Markdown workbench chrome and a shared or faithfully duplicated bridge; Notepad behavior unchanged.
- `scripts/package-mg3.mjs` (or its successor): include the Markdown adapter assets; still no peer bytes or CDN assets.
- `scripts/check-mg4.mjs` or `scripts/check-mg4-markdown.mjs`: independent battery owned by the secondary coder, including the Markdown rows, byte-exact pin and derivation, open/save/Save As/conflict, parity, origin separation, blocked-adapter fallback, packaging, and the MG3 and MG4-Notepad regressions.
- `README.md`: Markdown workbench usage, fallback, limits, and rollback.

## Acceptance evidence

| Check | Expected evidence |
| --- | --- |
| Pinned integrity | `/markdown.html` serves the exact pinned bytes; `/markdown-workbench.html` differs only by the recorded adapter line at the recorded index; derived and adapter SHA-256 match the manifest; startup fails closed on a mismatch. |
| Open and save | LF, CRLF, and BOM fixtures open with the app's own tab name and content; edit then save produces exact expected bytes through the service and reopens unchanged; Save As targets a different path without changing the source; create-only New over an existing file is rejected and the existing bytes are preserved. |
| Denial honesty | A rejected save leaves the document dirty in the workbench, shows the service message, performs no false success claim, and does not silently redirect to a download. |
| Parity | The same fixture opened in the workbench and the pinned standalone page yields the same tab name, content, dirty transition, and saved bytes. |
| Origin separation | The peer frame cannot call the suite API with a valid token; foreign-origin messages and frames are ignored; no token appears in peer state, storage, cookies, or traffic. |
| Fallback | With the adapter blocked or the handshake timed out, the shell reports it, the frame stays editable, nothing is lost, and the pinned standalone page still opens and works. |
| Regression and platforms | The MG3 battery stays 57 pass / 5 info / 3 unrun / 0 fail, the MG4 Notepad rows stay at their accepted statuses, and the Markdown battery runs on Windows and WSL2 in Chromium and Firefox with every blocked, failed, or unrun row retained. |

Primary coder owns `launcher/`, `adapters/markdown/`, the package script, and launcher usage in `README.md`. Secondary coder owns the Markdown verifier in a separate worktree. Architect owns this handoff, the model trace, and the gate; independent QA and audit review the same frozen revision. Configured roles: Architect `openai/gpt-6.2-sol`, primary `alibaba-token-plan/qwen3.8-flash`, secondary `openai/gpt-6-luna`, QA `opencode-go/minimax-m3.1-flash`, Auditor `opencode-go/gemini-4-argon`. The Architect session records its actual model with the gate.

Freeze one candidate before independent QA and audit. Record failures, unavailable controls, and unrun checks. Do not start the Notebook workbench until this decision is recorded.
