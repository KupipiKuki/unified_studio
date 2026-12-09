# MG3 launcher and local workspace service — draft

**State:** Approved for implementation on `phase/mg3-launcher-service`, based on [MG2](mg2.md) closeout `8c410685c38d9e320dec6954298e7db9d6973e64` (tree `ac9676f9cbfb5bc943e73eddc8650679b7151d79`, SysML blob `7891347144a3d495cb5b88beac07cff69a84590d`). The [approved AG0 decision](../adr/ag0-architecture.md) selects a Node.js/TypeScript loopback service; [MG1](mg1.md) supplies the versioned contracts.

## Scope

- **US-001:** The operator can start with no file authority or explicitly approve an existing workspace at launch. Workspace requests validate the MG1 records and resolve paths only within that workspace.
- **US-002, US-004:** Use pinned legacy artifacts as rollback and launch controls. With an approved synthetic workspace, save and reopen representative UTF-8, CRLF, and byte-source documents; compare bytes, metadata, and error states. A successful write response must follow successful file persistence. Shared workspace recovery and durable transfers belong to MG5.
- **US-005:** The suite may display or reopen Notebook source as data. It has no enabled cell execution endpoint or worker. Legacy pages retain their existing standalone behavior on a separate origin without suite file authority. MG6 owns execution isolation.
- **US-008:** Bind lifecycle, workspace, browser, and packaging evidence to one frozen suite revision, its SysML model, the peer pins, and the toolchain. The three [Cross-Studio findings](cross-studio.md#findings-and-acceptance) stay open unless independently addressed in their owning repositories.

The service and browser shell are suite-owned. MG4 owns the workbench adapters. The existing [AG0 prototype](ag0-prototype.md) is a reference for behavior and controls; its fault hooks, private record format, transfer journal, and scratch-only file conventions should not become production interfaces.

## Implementation outline

1. Add a TypeScript launcher and local service that start and stop together. Bind to loopback, keep the suite and legacy views on distinct origins, validate the request Host and exact applicable Origin, and require session authority for workspace operations. The legacy origin serves allowlisted, pinned app artifacts only. Missing pins and partial startup errors must have a clear outcome and release already acquired listeners.
2. Reuse `contracts/v1/index.ts`; represent errors and documents with the accepted records. Resolve approved paths only after lexical validation, then validate real filesystem containment and file type. Document the local threat model, including filesystem changes by other processes under the same user. Validate the bounded request before changing files; preserve prior bytes on failed writes and make unsupported filesystem capabilities explicit. Do not infer filesystem authority from path strings in browser state or capability records.
3. Supply a repeatable local build and launch package for suite-owned assets, with an explicit external input path for the pinned peers and a rollback procedure. Measure connected and network-denied behavior separately, with a fresh profile. Record missing CDN assets and which features need them. Redistribution of peer files or CDN assets needs resolved provenance, license terms, and notices; do not claim an offline app bundle on the basis of AG0 replay.

## Initial launch and service surface

- `node launcher/main.ts --peer-root <absolute-directory> [--workspace <absolute-existing-directory>]`; `--help` prints usage without starting listeners. Node 24 is the initial supported runtime. Read pinned peer blobs from the supplied local Git checkouts using exact commit/blob verification. The initial run grants no workspace authority unless the operator supplies `--workspace`. Emit machine-readable readiness `{origin, peerOrigin}` on stdout with no session token. Both origins bind only to IPv4 loopback and shut down together. Managed launches can opt in to `--close-on-stdin-end` to verify graceful shutdown on Windows and WSL2; interactive launches continue until interrupted. Keep the prototype runnable under its original command.
- The suite serves its UI and a non-cacheable same-origin `GET /session.json` bootstrap returning `{sessionToken, workspace, peerOrigin}`. API calls require the exact suite `Origin` and `X-Studio-Session`. All endpoints require the expected Host; the peer origin exposes the allowlisted pinned legacy bytes without applying the suite shell's script policy to the legacy pages. Use `POST /api/v1/read` with an approved MG1 workspace record including `relativePath`, and `POST /api/v1/save` with `{workspace, document}`. Both return a validated MG1 document or an MG1 error record. Read preserves raw bytes, including empty/non-UTF-8 files, with stable path-derived identity and only supported format metadata. Save returns the supplied document snapshot with `dirty:false` after persistence; metadata not encoded in the file is not reconstructed on reopen. `If-None-Match: *` makes a save create-only; the shell uses it for New file so that opening a new editor cannot overwrite an existing file. There is no transfer write, execution, server-side directory browser, or dynamic approval endpoint.
- Approve ordinary, user-controlled local directories only. Reject linked/junction paths and non-regular targets; validate filesystem identity and containment before and during file operations. Write via a same-directory temporary file and atomic replacement, preserving previous contents on pre-commit failure. Document the limits of defending against concurrent filesystem modification by another process with the same OS-user authority. Do not represent MG1 lexical validation as filesystem containment.
- `node scripts/package-mg3.mjs <new-absolute-output-directory>` creates a local launcher package containing only suite-owned launcher, shell and contract files, with an external pin input prerequisite. No peer/adaptor or CDN files are distributed. `node scripts/check-mg3.mjs <absolute-external-evidence-directory> --peer-root <absolute-directory> [--browser]` verifies the freeze in synthetic workspaces; browser verification uses a known locked or explicitly supplied Playwright install.

Primary coder owns `launcher/`, `scripts/package-mg3.mjs`, and launcher usage in `README.md`. Secondary coder owns `scripts/check-mg3.mjs` in a separate worktree. Architect owns this handoff, the model trace, and the gate; independent QA and audit review the same frozen revision. Configured roles: Architect `openai/gpt-6.2-sol`, primary `alibaba-token-plan/qwen3.8-flash`, secondary `openai/gpt-6-luna`, QA `opencode-go/minimax-m3.1-flash`, Auditor `opencode-go/gemini-4-argon`. The coder roles were swapped at operator request after the first correction round to conserve the OpenAI allowance; work completed before the swap keeps the model that produced it, and subsequent coder work records the swapped assignment. The Auditor was moved from `opencode/deepseek-v4.1-flash-free` to `opencode-go/gemini-4-argon` because the Architect session making this gate decision actually runs on `opencode/deepseek-v4.1-flash-free`; the audit must stay in a distinct model family. The configured Architect default remains `openai/gpt-6.2-sol` and the actual-model deviation is recorded with the gate.

Prerequisite check at the MG2 base: Node 24 `node scripts/check-contracts.mjs --peer-root <local-pinned-repository-root>` passed all 53 MG1 checks on Windows and WSL2, using `C:\Git` and `/mnt/c/Git` respectively. OpenCode scratch reports `mg3-mg1-contract-baseline-win.json` and `mg3-mg1-contract-baseline-wsl.json` retain the per-check outcomes. These are contract/pin controls, not service test results.

The first Windows loopback performance control retained four failed RSS samples in OpenCode scratch `mg3-win-loopback-control.json`: editor readiness was observed, but the Windows process-table sampler timed out. The retry serializes process-table queries and uses a longer bound; use the same sampler settings for the candidate and the comparison control.

Fresh loopback controls then passed all six runs on each platform with no sampling warnings (three Chromium and three Firefox runs, cold plus warm navigation for each app). OpenCode scratch reports: `mg3-win-loopback-control-rerun.json` (`7da386114d4cb40bc0bcaa8a13690edc4634f820358707aa35801768141b93cd`) and `mg3-wsl-loopback-control.json` (`701c57448cc07852a45196720cf89d2950ed02c7592b50e42a5e50d26d5a3dd9`). Median idle RSS: Windows Chromium 730.7 MiB, Firefox 1147.4 MiB; WSL2 Chromium 974.0 MiB, Firefox 1435.6 MiB. The Windows and WSL2 checkout revisions differ only by the approved handoff record; the AG0 loopback control and peer pins are unchanged.

## Acceptance evidence

| Check | Expected evidence |
| --- | --- |
| Startup and shutdown | Fresh Windows and WSL2 runs show readiness without opening file or execution authority by default; record invalid/protected workspace and missing-pin controls, then stop and prove listeners are closed. |
| Local workspace | Unapproved access is denied; representative supported documents reopen with exact bytes. Validate error and no-write outcomes with synthetic unavailable, invalid, or isolated out-of-root fixtures; include relevant symlink/junction controls and record unavailable controls. |
| Origin separation | Chromium and Firefox independently prove the suite UI can use authorized workspace functions while legacy and other unapproved origins cannot read or write. No Notebook source execution through the suite. |
| Package and offline behavior | Run build and local setup from a fresh directory, record prerequisites and provenance, measure online and offline readiness and limitations, and compare startup and memory with the matched AG0 loopback control. [AG0 budgets](ag0-prototype.md#acceptance-and-evidence) are comparison criteria, not release guarantees. |
| Rollback | Stop the launcher, preserve user workspace files, reopen the original pinned standalone artifacts, and verify the expected files and hashes. |

Freeze one candidate before independent QA and audit. Record failures, unavailable controls, and unrun individual checks. Do not start MG4 until the MG3 decision is recorded.

## Gate evidence

**Decision: accepted** on candidate commit `175e9102cfc15a8078f5299fd6285f4c495e7226` (tree `359a98a582428075a55097f7eb57bd6c6d42077e`) on `phase/mg3-launcher-service`, based on MG2 closeout `8c410685c38d9e320dec6954298e7db9d6973e64`. SysML model blob `7891347144a3d495cb5b88beac07cff69a84590d` and this handoff at blob `582274c1576784888e5de24b32c3f477ae3c19f7` were not modified by the phase.

### Frozen verification

`scripts/check-mg3.mjs` ran against the frozen commit with the pinned peers under `C:\Git` and `/mnt/c/Git`:

| Run | Result | Report SHA-256 |
| --- | --- | --- |
| Windows, fresh evidence directory | 57 pass / 5 info / 3 unrun / 0 fail, exit 0 | `e20bf96cd628a93ad69c516123a182346b0dd0705b6b68623cbd88670a11f0de` |
| WSL2 (Linux-local clone of the same commit) | 57 pass / 5 info / 3 unrun / 0 fail, exit 0 | `b5765a4ceb228477bb45e6b4209efe4e51ad26a78687bb617d33722bda4ac89c` |
| Independent QA, Windows | 57 pass / 5 info / 3 unrun / 0 fail, exit 0 | `5556ca6f4c48b57b656f065bb11010e16e9033fd1137ca8f6f338e96fc8b6166` |

All three reports carry the same candidate identity, and the check-level status vector hash `ae21b469eae06962971a9bbc4484c527e4f83481fe89d6be1788a8f06591b6f0` is identical across Windows, WSL2, and QA. The three `unrun` rows in every report are the WSL2 platform battery, network-denied offline readiness, and RSS comparison; they were not upgraded in the reports. `MG3-LC-W-14` remains `info`: cross-request file identity is not retained, as documented in `README.md` and carried to MG5. `MG3-SELF-02` passed on both platforms, confirming the battery did not modify the worktree.

### Controls run outside the verifier

The three `unrun` rows were executed separately as architect controls and recorded in OpenCode scratch `mg3-gate-evidence.md`:

- Memory/startup, six cases per platform, no sampling warnings. Median idle RSS, Windows: Chromium 826.5 MiB, Firefox 1274.3 MiB, launcher ready 375.7/370.55 ms (`mg3-win-candidate-rss.json`, `91b36559…`). WSL2: Chromium 1123.1 MiB, Firefox 1618.3 MiB, ready 765.7/757.07 ms (`mg3-wsl-candidate-rss.json`, `8596d10c…`). Matched AG0 loopback controls were 730.7/1147.4 MiB on Windows and 974.0/1435.6 MiB on WSL2 (`7da38611…`, `701c5744…`). The deltas are comparison observations, not budgets.
- Network-denied fresh profile, Chromium and Firefox on both platforms: the suite shell is ready with zero external references; the pinned Notepad, Markdown, and Notebook pages are not ready and block 29, 7, and 17 CDN references respectively (`mg3-win-offline.json`, `fdafc945…`; `mg3-wsl-offline.json`, `42c6ae7a…`). This confirms the US-008 limitation rather than an offline app bundle.

### Independent review

- QA (`opencode-go/minimax-m3.1-flash`): **PASS**. It reproduced the frozen battery, wrote its own 24-assertion probe harness against a scratch workspace, and re-derived every control claim and hash. It found no candidate-blocking defect and did not modify the repository.
- Auditor (`opencode-go/gemini-4-argon`): **CLEAR**. The diff from MG2 contains only the launcher, the two MG3 scripts, launcher usage in `README.md`, and architect-owned handoff, trace, workflow, and model-assignment records. `model/unified-studio.sysml`, `contracts/`, `prototypes/ag0/`, and the three peer checkouts and accepted MG2 candidates were unchanged. Role and model assignments match the configuration, and the evidence artifacts support every gate claim.

### Carried limits

Cross-request file identity and out-of-band replacement stay with MG5. Same-user TOCTOU limits are documented, not eliminated. Legacy pages still need CDN assets offline, and workbench adapters, durable transfers, and Notebook execution remain MG4, MG5, and MG6. Rollback is proven by content-addressed re-verification of the pinned blobs plus the connected peer-origin launch, and standalone relaunch is carried into MG4. Cross-Studio `XS-01`, `XS-02`, and `XS-03` remain open in their owning repositories.

Model trace for this gate: primary coder `alibaba-token-plan/qwen3.8-flash`, secondary coder `openai/gpt-6-luna`, QA `opencode-go/minimax-m3.1-flash`, Auditor `opencode-go/gemini-4-argon`, Architect session `opencode/deepseek-v4.1-flash-free` against the configured `openai/gpt-6.2-sol` default. Evidence remains in OpenCode scratch under `mg3-evidence-frozen-win/`, `mg3-evidence-wsl/`, `mg3-qa-minimax/`, and the control files listed above.
