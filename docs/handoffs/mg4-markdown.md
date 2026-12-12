# MG4 Markdown workbench increment

**Status:** approved by the Architect on `phase/mg4-workbench-markdown`, based on the accepted Notepad gate `63eb66a3bcec482b1156826eb2390aa66ba4ca88` (tree `a025f28833bff600afe9dc0528b99cb56e9f6789`), and accepted at the [gate evidence](#gate-evidence) below. This increment adds the second workbench, one at a time, as the roadmap requires. Notebook remains later.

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

## Gate evidence

**Decision: accepted** on candidate commit `1968d38dab47dadaa838b2d81bcd3fa5ceebaa45` (tree `d13f28f9aa42bd9c2fb33b91d35afb90209c308d`) on `phase/mg4-workbench-markdown`, based on the accepted Notepad gate `63eb66a3bcec482b1156826eb2390aa66ba4ca88` (tree `a025f28833bff600afe9dc0528b99cb56e9f6789`). SysML model blob `7891347144a3d495cb5b88beac07cff69a84590d` was not modified by the phase. Pinned Markdown stays at `cc35dcf872af4d696f65c2b342e33a9cd6dedd4f` / blob `567402aac4d087dd1695309fd2a561c8d033de9d`; the accepted MG2 Markdown candidate `32fa3fd0f5f901d03b2869a676e040d1c14348e1` and the peer repositories are untouched.

### Frozen verification

`scripts/check-mg4-markdown.mjs` ran against the frozen commit with the pinned peers under `C:\Git` and `/mnt/c/Git`:

| Run | Result | Report SHA-256 |
| --- | --- | --- |
| Windows, fresh evidence directory | 12 pass / 0 fail / 1 unrun, exit 0 | `83db4ec3c3fc7269a0779adb0b2991d8715b51b04f47947c942baa59c19e3478` |
| WSL2 (Linux-local clone of the same commit) | 12 pass / 0 fail / 1 unrun, exit 0 | `7802ff67fe3a41d7868f7d0d0851106649671707c332d08a20b02b365858a3f3` |
| Independent QA recheck, Windows run A | 12 pass / 0 fail / 1 unrun, exit 0 | `3204147b04098712e8ca08cb1bac1dfbfe60760fc545bfea233b4562699b0d24` |
| Independent QA recheck, Windows run B | 12 pass / 0 fail / 1 unrun, exit 0 | `35e0341bf40e03d6e1240d20007d5a19da5e2309744038f5deb1e292448013c6` |

All reports carry head `1968d38d…` and tree `d13f28f9…`. Windows runs have every Markdown row `pass` and `MGM-PLAT-02` (WSL2 Chromium and Firefox) `unrun`; the WSL2 run is the reciprocal, with `MGM-PLAT-01` (Windows host) `unrun` and `MGM-PLAT-02` `pass`. Neither `unrun` row was upgraded. The battery source SHA-256 is `76209f302d9f20a7a14a0a8bb0eabdee4571b750180e87ccd461824c2ce7a3d8`, and its embedded control records `zero-browser-engine row classification: expected unrun / observed unrun / passed true` in every accepted run.

The Notepad regression row (`MGM-REG-01`) passed in every run with 11 pass / 0 fail / 1 unrun (sub-reports `c6e15caf…` Windows, `eff4e398…` WSL2, QA runs included), and the MG3 regression stayed 57 pass / 5 info / 3 unrun / 0 fail / 0 blocked (`be0efee6…` Windows, `e2fe808d…` WSL2). The earlier candidate `99be5781…` (reports `f52404b8…` Windows, `e04aa2fe…` WSL2, same 12/0/1) carried identical product bytes; the delta to `1968d38d` is verifier-only (12 insertions, 3 deletions) and closes the instrument defect described below.

`/markdown.html` serves the pinned blob exactly (237594 raw bytes, SHA-256 `759c2a95f27d576bd2d0979a8aa05ae471fb21bcc57113e0d70f529261c13139`) with no added CSP. `/markdown-workbench.html` is 237649 bytes, SHA-256 `ae57f51860cfd52ffb29b277be0f1e97551795f0849b6a71471d88fb917c059c`, differing from the pin only by the recorded 55-byte adapter reference (54 characters plus LF) at insert index 79444, with `frame-ancestors` pinned to the suite origin; removing that line restores the pin byte-for-byte. The adapter is `adapters/markdown/markdown-workbench-adapter.js`, 17213 bytes, SHA-256 `9f178b00a4ec2c4951d97a1fa91785835773321ce80e55eaace66f1f17249783`. The handoff's earlier `243992 bytes` figure is the CRLF working-tree size of the pinned file (237594 raw bytes plus 6398 line endings); the manifest and this record use the raw blob. Standalone and workbench saves produced identical bytes for the LF, CRLF, and BOM parity fixtures (LF fixture SHA-256 `7b59571a…`).

### Reproducibility defect found by independent verification

The first verifier run at `5711ec60` refused launcher startup on a fresh Windows checkout: `core.autocrlf=true` rewrote the LF adapter blobs to CRLF, so the Notepad adapter failed first with SHA-256 `25d68877…` against manifest `3504c84b…`, and the Markdown adapter would have failed with `15cfc4c6…` against `9f178b00…`. This was a real fresh-checkout defect for hash-bound assets. Commit `00e00710` adds `.gitattributes` with `adapters/** -text`, and a fresh detached checkout now reproduces both manifest hashes on Windows. No product bytes changed.

### Recorded deviations

1. Save As runs through the pinned command palette because the Markdown page exposes no direct Save As control; the adapter verifies the palette label before clicking.
2. Save and picker denials surface as `AbortError` after the suite chrome records the exact service message, so the pinned app keeps the tab dirty and never runs its download-and-mark-saved fallback. The 2 MiB JSON request cap remains the practical save ceiling.
3. The frame intentionally omits the `sandbox` attribute for the same opaque-origin reason as Notepad; isolation comes from the distinct loopback peer origin, the absence of a token or API route there, Origin/session enforcement on `/api/v1/*`, and `frame-ancestors` pinning.
4. The derived page inherits the pinned CDN dependencies, the pinned app restores tabs from `localStorage` (tests need a fresh profile), its `file.text()` decode strips a leading BOM on open and its textarea normalizes edited line endings to LF, and adapter handles are tracked by displayed tab name, so a manual rename may require an explicit Save As. These are the pinned app's own behaviors, not new suite policy.

### Retained non-gate runs

- `mg4-md-verifier-selftest` (`1cba493d…`, 2 pass / 10 fail / 1 unrun at `5711ec60`): exposed the CRLF checkout defect above.
- `mg4-md-verifier-selftest-final` (`6f8b55f5…`, 5 pass / 8 unrun at `00e00710`): verifier authoring pass with stubbed browser rows; not evidence.
- `mg4-md-frozen-win` (`160c7984…`) and `mg4-md-frozen-recheck-final` (`726ed69f…`, 10 pass / 2 fail at `83658d25`): all product rows passed; the two metadata rows failed only because the battery hard-coded the authoring HEAD or because the verifier fix was uncommitted in its worktree.
- `mg4-md-zero-engine-control` (`1a2d1fa1…`, 4 pass / 4 fail / 5 unrun at `83658d25` in the dirty verifier worktree): authoring control whose browser row hit a 15-second wait under concurrent load. The same run exposed instrument defect D1: with no engine results, browser rows could be recorded `pass` with empty evidence. QA confirmed no accepted report used that path; `1968d38d` classifies zero-engine results as `unrun`, and QA's stand-in-module controls (Variant A `9001accc…`, Variant B `0febbb92…`) now fail closed with `MGM-PLAT-01=fail` and exit 1.

### Environment note

An independent WSL2 clone without the Chromium system libraries (`libnspr4`, `libnss3`, `libnssutil3`, `libasound2`) cannot start the headless browser; the unchanged Notepad battery fails there identically. This is a host prerequisite, not a candidate defect. The accepted WSL2 run used the prepared library path and produced Chromium and Firefox evidence for every Markdown row.

Model trace for this gate: primary coder `alibaba-token-plan/qwen3.8-flash`, secondary coder and verifier `openai/gpt-6-luna`, QA `opencode-go/minimax-m3.1-flash`, Auditor `opencode-go/gemini-4-argon`, Architect session `opencode/deepseek-v4.1-flash-free` against the configured `openai/gpt-6.2-sol` default. QA verdict PASS (initial and focused recheck) and Auditor verdict CLEAR on the frozen revision. Evidence remains in OpenCode scratch under `mg4-md-frozen-win3/`, `mg4-md-wsl-report2.json`, `mg4-md-qa-minimax/`, `mg4-md-qa-run1/`, `mg4-md-qa-run2/`, `mg4-md-qa-spot/`, `mg4-md-qa-recheck-1968d38/`, the retained verifier-authoring runs above, and `mg4-markdown-gate-evidence.md`.
