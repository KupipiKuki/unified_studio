# MG4 Notebook workbench increment

**Status:** approved by the Architect on `phase/mg4-workbench-notebook`, based on the accepted Markdown gate `1e52f7fd0a0a2b33092934e701be4a9a02054e29` (tree `58d275c13cf38b8c4b7771115da09af6ea0c8fd4`), which closes on the accepted Markdown candidate `1968d38dab47dadaa838b2d81bcd3fa5ceebaa45`. This increment adds the third and final workbench, one at a time, as the roadmap requires.

Pinned Notebook Studio revision: base `c5b76606cab0744fb2116a77a10fe8ae6b855b45`, source `scripts/notebook-studio.html`, Git blob `84342be6cd84f3ad312ac747aeb2d1c70e76a33c`, 250240 raw LF bytes (SHA-256 `85db8df95468aa246934c894a25e2e8907b7a2cd7b22dbf79d8db276730e1440`). The audited physical checkout is CRLF (256613 bytes, SHA-256 `7220600bffac3beca24cbd15a2812cb11b9b54ee73475af50923794d8369a21c`) because the app repository pins `eol=crlf`; the launcher serves the raw blob. The accepted MG2 Notebook candidate is `4add6d2e9c1ddb07969b2a0b11dfa603aa0f042a`; this increment keeps serving the pinned release page and does not modify the app repository.

## Scope

- US-002: keep `GET /notebook.html` on the peer origin byte-exact against the pin, and prove the standalone page still opens and works.
- US-004: open a workspace-relative `.nb` notebook file, edit a cell in the pinned app, save exact bytes through the MG3 service, Save As to another workspace-relative path, reopen, and refuse create-only overwrite. Cover UTF-8 LF and CRLF notebook JSON, and record the pinned app's own BOM handling rather than adding a new policy.
- US-008: bind the increment to one frozen suite revision, the Notebook pin, the tested toolchain, Windows and WSL2, Chromium and Firefox, and the full MG3, MG4-Notepad, and MG4-Markdown regression batteries.
- US-001 boundary retained: the workbench runs on the peer origin with no session token and no workspace authority. The suite origin performs every read and save after its own origin, host, and session checks.
- US-005 boundary retained: add no execution, transfer, dynamic approval, or directory-browsing endpoint, and do not wire the pinned app's Python engine or cross-studio bus to the suite. Opening a notebook stays inert as accepted at MG2. Execution isolation remains MG6 and cross-workbench transfer remains MG5.

Out of scope: `.ipynb` save-back (the pinned app writes its own `notebook-studio` JSON envelope, so saving an imported `.ipynb` over its path would change the file format; `.ipynb` import stays available in the standalone pin but is not a workbench save target), Notebook execution, cross-workbench transfer, durable acknowledgment or replay, execution isolation, distribution changes, and any modification to the pinned app repositories, `model/unified-studio.sysml`, `contracts/`, `prototypes/ag0/`, the accepted MG2 candidates, the accepted Notepad adapter, or the accepted gates and their evidence.

## Design

1. Serve `GET /notebook-workbench.html` on the peer origin as a deterministic derivation of the pinned Notebook blob. Insert exactly one line, `<script src="/notebook-workbench-adapter.js"></script>`, immediately before the unique bare `<script>` that opens the app's single main script block (the only line that is exactly `<script>`; the CDN tags all carry `src`), and nothing else. Record source blob, byte insert index, inserted line, adapter SHA-256, derived SHA-256, and derived byte length in `adapters/notebook/workbench-derivation.json`. `GET /notebook.html` stays byte-exact and keeps no added CSP; the derived document pins `frame-ancestors` to the suite origin.
2. Serve `notebook-workbench-adapter.js` from the peer origin. It carries no session token and no workspace authority. It validates the exact suite loopback origin from `?suite=` and `event.source === window.parent`, replies with `targetOrigin` pinned to that origin, and never asks for or forwards the token. The channel is `unified-studio-notebook-workbench-v1`.
3. Install `window.showOpenFilePicker` and `window.showSaveFilePicker` shims before the app script runs. The pinned app already prefers these APIs in `openNotebookNativeOrFallback()` and `saveNotebookNativeOrFallback()`; its parse, per-notebook handle map, dirty-to-file flag, browser persistence, and download fallback stay the app's own. Synthetic handles forward only bytes to the suite; `getFile()` returns a `File`-like object with the workspace basename and text, and `createWritable()` buffers writes and forwards on `close()`.
4. Open command: call the pinned `#btnOpenNotebook` control, which reaches `openNotebookNativeOrFallback()` and the shim. New file: stage a create-only handle whose file content is a minimal valid empty notebook envelope (`{"format":"notebook-studio","formatVersion":1,"cells":[]}`) with the target basename, then call the same control, so the app creates one notebook tab named from the file and binds the handle to it. The first save sends `If-None-Match: *`.
5. Save command: dispatch the pinned app's own `Ctrl+S` path when the active tab name matches a handle this adapter issued; otherwise route through the command palette's `Save Notebook As.` item so an unbound or restored tab never silently falls through to the app's download fallback. Save As always uses that palette item (`#btnCommandPalette`, filter `Save Notebook As.`, click the matching `.cmd-item`) because the page exposes Save As only there. A manual tab rename may require an explicit Save As, which is acceptable and must be recorded.
6. A save denial from the suite must reject the app's writable with `AbortError` after the suite has recorded the failure. The app's native-save catch returns on `AbortError` without running `deliverSaveSnapshot()`, so the notebook's unsaved-to-file flag stays set and nothing is downloaded. Do the same for picker denials. Preserve and display the service's exact failure message in suite chrome.
7. Suite chrome adds an independent Notebook workbench section (path box, Attach, Open, New file, Save, Save As, status line, standalone rollback) next to Notepad and Markdown, and extends the shared bridge with a third configuration. The Notepad and Markdown rows must keep passing unchanged. The Notebook standalone link targets the pinned `/notebook.html`.
8. Report the app's own state honestly: the suite status line shows the pinned `#saveStatusText` verbatim, the active tab name from `#tabsList .tab-item[aria-selected="true"] .tab-name`, and the tab count. The shell claims a save only after the service confirms it; a denial shows the service message and never claims success. The app's unsaved-to-file flag is observed through its close-confirmation prompt, not through a new suite dirty model.
9. The derived page inherits the pinned page's CDN dependencies; offline behavior is measured, not promised. A fresh browser profile is required for deterministic tests because the app restores notebooks from `localStorage` (`np_notebook_state`, `np_notebook_state_recovery`).

Recorded allowable deviations: Save As runs through the command palette because there is no direct control; denials use `AbortError` to prevent the pinned download fallback from clearing the unsaved-to-file flag; the frame has no `sandbox` attribute for the same opaque-origin reason as Notepad and Markdown; the practical save ceiling remains the 2 MiB JSON request cap; the workbench pilot targets `.nb` notebooks and does not save back over `.ipynb`. Do not add a new policy for BOM or line endings.

## Deliverables

- `adapters/notebook/`: adapter, deterministic derivation builder, and derivation manifest.
- `launcher/main.ts`: peer-origin serving of `/notebook-workbench.html` and `/notebook-workbench-adapter.js`, sharing the derivation/verification pattern, with no new API routes.
- `launcher/index.html`, `launcher/app.js`: Notebook workbench chrome and the third shared-bridge configuration; Notepad and Markdown behavior unchanged.
- `scripts/package-mg3.mjs` (or its successor): include the Notebook adapter assets; still no peer bytes or CDN assets.
- `scripts/check-mg4-notebook.mjs`: independent battery owned by the secondary coder, including the Notebook rows, byte-exact pin and derivation, open/edit/save/Save As/conflict, denial honesty, parity, origin separation, blocked-adapter fallback, inert opening, packaging, and the MG3, MG4-Notepad, and MG4-Markdown regressions.
- `README.md`: Notebook workbench usage, fallback, limits, and rollback.

## Acceptance evidence

| Check | Expected evidence |
| --- | --- |
| Pinned integrity | `/notebook.html` serves the exact pinned blob; `/notebook-workbench.html` differs only by the recorded adapter line at the recorded byte index; derived and adapter SHA-256 match the manifest; startup fails closed on a mismatch; a fresh detached checkout reproduces the manifest adapter hashes under `core.autocrlf=true`. |
| Open and save | An LF `.nb` fixture opens as one tab with the app's own name and cells; an edit then Save produces exact expected bytes through the service and reopens unchanged; a CRLF fixture round-trips according to the app's own parser; BOM behavior matches the pinned app; Save As targets a different path, rebinds the tab, and leaves the source unchanged; create-only New writes a fresh path and is rejected over an existing path with the existing bytes preserved. |
| Denial honesty | A rejected save leaves the notebook's unsaved-to-file flag set (the close confirmation still warns), shows the service message, performs no false success claim, and triggers no download; a later valid save succeeds. |
| Inert opening (US-005) | Opening a synthetic notebook starts no cell execution, produces no output, and requests no runtime; the pinned app's own run control remains the app's own and is not wired to the suite. |
| Parity | The same `.nb` fixture opened in the workbench and the pinned standalone page yields the same tab name, content, and saved bytes. |
| Origin separation | The peer frame cannot call the suite API with a valid token; foreign-origin messages are ignored; no token appears in peer state, storage, cookies, or traffic; no transfer or execution route is added. |
| Fallback | With the adapter blocked or the handshake timed out, the shell reports it, the frame stays editable, nothing is lost, and the pinned standalone page still opens and works. |
| Regression and platforms | MG3 stays 57 pass / 5 info / 3 unrun / 0 fail, MG4-Notepad stays 11 pass / 0 fail / 1 unrun, MG4-Markdown stays 12 pass / 0 fail / 1 unrun on the same host convention, and the Notebook battery runs on Windows and WSL2 in Chromium and Firefox with every blocked, failed, or unrun row retained. |

Primary coder owns `launcher/`, `adapters/notebook/`, the package script, and launcher usage in `README.md`. Secondary coder owns the Notebook verifier in a separate worktree. Architect owns this handoff, the model trace, and the gate; independent QA and audit review the same frozen revision. Configured roles: Architect `openai/gpt-6.2-sol`, primary `alibaba-token-plan/qwen3.8-flash`, secondary `openai/gpt-6-luna`, QA `opencode-go/minimax-m3.1-flash`, Auditor `opencode-go/gemini-4-argon`. The Architect session records its actual model with the gate.

Freeze one candidate before independent QA and audit. Record failures, unavailable controls, and unrun checks. This is the last workbench increment; after the gate, close MG4 and move to the remaining MG5, MG6, and release work.

## Gate evidence

**Decision: accepted** on candidate commit `14ed53c2973e1e2cbb4027db32b3ff4b03db8e85` (tree `142c47dd376d834bf1155638a17a406063caae79`) on `phase/mg4-workbench-notebook`, based on the accepted Markdown gate `1e52f7fd0a0a2b33092934e701be4a9a02054e29` (tree `58d275c13cf38b8c4b7771115da09af6ea0c8fd4`). This closes MG4: all three workbenches are integrated. SysML model `model/unified-studio.sysml` and `contracts/` were not modified by the phase. Pinned Notebook stays at `c5b76606cab0744fb2116a77a10fe8ae6b855b45` / blob `84342be6cd84f3ad312ac747aeb2d1c70e76a33c`; the accepted MG2 Notebook candidate `4add6d2e…` and the peer repositories are untouched.

### Frozen verification

`scripts/check-mg4-notebook.mjs` (63,268 bytes, SHA-256 `a862f68cb5ad63bb816442fa93dfaef06e2f9e6ac2785012c4d8c7476f6c7699`) ran against the frozen commit with the pinned peers under `C:\Git` and `/mnt/c/Git`:

| Run | Result | Report SHA-256 |
| --- | --- | --- |
| Windows, fresh evidence directory | 15 pass / 0 fail / 1 unrun, exit 0 | `1d0443d2a205213d820f48c5321c104fd4a5f5d9e507938d902c7db67e405aa9` |
| WSL2 (bundle of the same commit, Linux-local clone) | 15 pass / 0 fail / 1 unrun, exit 0 | `f41d216d68c409416e21d389c1a26966c0a64abad86c4d38ab5a64291b14944d` |
| Independent QA, Windows run A | 15 pass / 0 fail / 1 unrun, exit 0 | `88334821017ced6ecb4b505a91e4887aeb1c91a0d45e5c4e66d8a76b90b09a51` |
| Independent QA, Windows run B (clean re-run) | 15 pass / 0 fail / 1 unrun, exit 0 | `788a9104c9b605967f109e55fde8674d227b44093573f6aa7aa10be19d9240b6` |
| Independent QA, WSL2 | 15 pass / 0 fail / 1 unrun, exit 0 | `077029bf1de7a8b2e4d4dffabe3c735c8ea37892d43e633aeb8ed1d69cb51de1` |

All reports carry head `14ed53c2…` and tree `142c47dd…`, and a top-level `browserRun` record with `{"status":"pass","engines":["chromium","firefox"]}`. Windows runs have every product row `pass` and `NBB-PLAT-02` (WSL2) `unrun`; the WSL2 run is the reciprocal, with `NBB-PLAT-01` (Windows host) `unrun` and `NBB-PLAT-02` `pass`. Neither `unrun` row was upgraded. Report files embed `generatedAt`/`evidenceDir`, so only the status vector is comparable across runs; QA's two Windows runs produced identical vectors (`statusVectorSha256 6d2c35df…`), and the WSL2 vector differs only by the platform swap.

Product paths are byte-identical from the product candidate `4ab24e91` to `14ed53c2`; `git diff --name-status 4ab24e91 14ed53c2` reports only `A scripts/check-mg4-notebook.mjs`, and every later commit touches only that file.

### Pinned integrity and parity

`/notebook.html` serves the pinned blob exactly (250,240 raw bytes, SHA-256 `85db8df95468aa246934c894a25e2e8907b7a2cd7b22dbf79d8db276730e1440`) with no added CSP. `/notebook-workbench.html` is 250,295 bytes, SHA-256 `5e3f760c1d561ebe8c4adaade1eee7fce0bf97353112bad7a5523c775ba2da0b`, differing from the pin only by the recorded 55-byte adapter reference at **byte** index 46630 (UTF-16 character index 46578, because the blob contains non-ASCII UTF-8 before the anchor), immediately before the unique bare `<script>`; slicing those 55 bytes back out restores the pin byte-for-byte. The adapter is `adapters/notebook/notebook-workbench-adapter.js`, 19,974 bytes, SHA-256 `b7b83220b4c98dec9f6d5b776583d2a80908d30e5612e190327a90cfa7c01c53`. Startup fails closed on adapter-hash, derived-hash, and derived-length drift. Row `NBB-PIN-02` clones the frozen revision with `core.autocrlf=true`/`core.eol=crlf`, asserts `adapters/** text: unset`, and reproduces all three manifest adapter hashes from CR-free bytes (notepad `3504c84b…` / 12,985 B, markdown `9f178b00…` / 17,213 B, notebook `b7b83220…` / 19,974 B).

The same `.nb` fixture opened in the workbench and the pinned standalone page yields the same tab name, content, durable unsaved-to-file signal (the app's close prompt "has unsaved changes that are not saved to a file") and saved bytes, `612083800348b05f6e8c057d5478a20e0e267770df2a5850b8eb18b2438e0b00`, identically on Windows and WSL2 in both engines.

### Open, save, denial, and inert evidence

LF fixture round-trips to `e57e96c9…` (273 B) and reopens as `print("lf")\nprint("lf2")`; the CRLF source (`sourceHadCRLF:true`) is re-serialized with LF by the pinned app's own JSON serializer (`persistedNotebookJson`, 265 B, `savedHasCRLF:false`, `dfd56a7b…`); the BOM source is stripped by the app's own document parser on open (`ae17810d…`, 261 B). Save As writes `0187b97a…`, rebinds the tab, and leaves the source unchanged; create-only New writes a fresh `fresh.nb` envelope and is rejected over an existing path with the existing bytes preserved. A rejected save keeps the unsaved-to-file flag set (`dirty:true`), shows the exact service message, claims no success, triggers zero downloads, and a later valid save succeeds.

Opening a notebook stays inert: with every request captured (not only peer-origin), 43 requests on Windows and 47 on WSL2 included zero matching `/pyodide|python_stdlib|\.wasm/i` on open and after a 5 s idle, the inert banner element was present and not shown, and a positive control on the pinned standalone page observed five runtime requests including `pyodide.asm.wasm` and `python_stdlib.zip`, so the detector demonstrably discriminates.

### Origin separation

Peer `/api/v1/read`, `/api/v1/save` and `/session.json` return 404 with a real token; the suite returns 403 "Exact suite Origin required." for a peer `Origin`; no token appears in peer DOM, `localStorage`, `sessionStorage`, or cookies. The shell CSP `frame-src <peerOrigin>` confines frames as a layered control, and the message guards were tested directly: with a dirty unsaved bound tab, six forged payloads (`studio:command` save/new/save-as, `studio:welcome`, `studio:save-response`, `studio:state`) posted from inside the peer frame left the suite status, parsed active-tab label, workspace bytes, file list, downloads and unsaved flag unchanged; a genuinely distinct loopback origin with a live `window.opener` delivered three payloads and changed nothing; a legitimate save afterwards still succeeded. No execution or transfer route was added.

### Recorded deviations

1. **Verifier role deviation.** The handoff assigned the independent Notebook battery to the secondary coder, who delivered only a skeleton twice (11 unimplemented `unrun` rows). The Architect authored `scripts/check-mg4-notebook.mjs` as the independent verifier and did not implement the product candidate; QA and the Auditor scrutinized the resulting instrument, and QA's three findings were fixed by strengthening it.
2. **Verifier strengthening, product unchanged.** The first strengthened run at `fda79cba` failed the browser stage at `origin` (retained: `dee8c544…`, 8 pass / 1 fail / 7 unrun) because the row compared the whole `#nb-dirty` text, which embeds the app's volatile "app save status"; commit `14ed53c2` compares only the parsed `Active tab "<name>"` label, adds a "forged" leak check, anchors the baseline, and makes a failed browser stage report its stage/engine/reason in `report.browserRun` instead of "no browser engine produced a result". No product criterion was relaxed.
3. Save As runs through the pinned command palette because the page exposes no direct control; save and picker denials surface as `AbortError` after the suite records the exact service message, so the app keeps the tab unsaved-to-file and never runs its download-and-mark-saved fallback. The 2 MiB JSON request cap remains the practical ceiling.
4. The frame omits `sandbox` for the same opaque-origin reason as Notepad and Markdown; the derived page inherits the pinned CDN dependencies, the pinned app restores tabs from `localStorage` (tests need a fresh profile), and adapter handles are tracked by displayed tab name, so a manual rename may require an explicit Save As.
5. `.ipynb` save-back is out of scope, as recorded in the handoff; `.ipynb` import stays available in the standalone pin.

### Retained non-gate runs

- `fda79cba` `windows2`: 8 pass / 1 fail / 7 unrun, exit 1, report `dee8c544…` — the pre-fix origin assertion described above.
- QA's fault-injection runs on independent scratch clones (not the candidate): corrupting the Notebook adapter bytes with the manifest unchanged makes `NBB-PIN-02` fail with `2a6ddd8a… != b7b83220…`; removing `adapters/** -text` makes it fail with `text: unspecified` while `NBB-DERIVE-01` still passes. QA also relaxed the suite origin check in a scratch copy, which made the browser stage fail with `report.browserRun` naming `origin`/`chromium` and drove `NBB-PLAT-01=fail` and exit 1.
- QA accidentally created two commits on the candidate branch (`899c871`, `f4fb6ee`) at 00:01:17 while duplicating the linked worktree with `robocopy`; it reset the branch to `14ed53c2` at 00:01:49. The branch ref, HEAD, tree, clean status, battery bytes, and adapter bytes were independently re-confirmed afterwards, no ref contains either commit, and the evidence run was repeated from scratch with an identical status vector.

### Environment note

WSL2 needs the prepared toolchain under `~/.cache/unified-studio-ag0` (Node v24.20.0, Playwright and browsers, and the Chromium system libraries); the shared worktree `.git` pointer is unreadable from WSL2, so the revision is delivered as a Git bundle into a Linux-local clone. Independent QA could not reproduce the WSL2 row on its first round because `node` was not on `PATH` there; it reproduced `NBB-PLAT-02=pass` at this revision once the explicit path was used.

QA raised one non-blocking instrument observation, recorded rather than changed: when a browser stage fails before any engine completes, that stage's row is classified `unrun` rather than `fail` because `browserRowStatus` checks for zero engine results first. The gate still fails closed (`NBB-PLAT-01=fail`, exit 1) and the reason is explicit in `report.browserRun` and in every affected row.

Model trace for this gate: Architect session `opencode/deepseek-v4.1-flash-free` against the configured `openai/gpt-6.2-sol` default; primary coder `alibaba-token-plan/qwen3.8-flash`; secondary coder `openai/gpt-6-luna` (delivered a skeleton only, so the Architect authored the verifier as recorded above); QA `opencode-go/minimax-m3.1-flash`; Auditor `opencode-go/gemini-4-argon`. QA verdict PASS and Auditor verdict PASS on the frozen revision. Evidence remains in OpenCode scratch under `mg4-nb-verify/windows3/`, `mg4-nb-verify/wsl-archive/`, `mg4-nb-verify/windows2/`, `qa-mg4-notebook-14ed53c2/`, `qa-mg4-notebook-14ed53c2-clean/`, `~/.cache/unified-studio-ag0/qa-mg4-notebook-14ed53c2-wsl/`, and `mg4-notebook-gate-evidence.md`.
