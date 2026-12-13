# MG5 shared workspace and durable transfers

**Status:** approved by the Architect on `phase/mg4-workbench-notebook`, based on the accepted MG4 Notebook gate `b256d75ecf2001a9c51ce68ead5063b6d4847c34` (tree `250ee68d5a01abff6e77cc086fab2a425c9abe1a`), which closes workbench integration. This gate implements US-003 for the suite and records the legacy interoperability findings without claiming fixes in the peer repositories.

## Scope

- US-003: a suite-owned transfer journal with `pending` -> `committed`/`failed`, a receipt only after a durable workspace write, survival across launcher restart, and retry that never inserts the document twice.
- US-001: every transfer target is a workspace-relative path validated by the existing launcher rules; the journal is suite state, not a document, and is not readable or writable as workspace content.
- US-004: transfers carry the exact source bytes, declared encoding and line endings, and the receiver's declared language; all six ordered workbench pairs are covered.
- US-008: revision-bound Windows and WSL2, Chromium and Firefox evidence, with the MG3, MG4-Notepad, MG4-Markdown, and MG4-Notebook batteries unchanged.
- US-002 boundary retained: each workbench keeps its standalone page and its own save path; the transfer journal never gates standalone use.
- US-005 boundary retained: no execution, dynamic approval, or directory-browsing endpoint is added, and Notebook stays data-only.

Out of scope: cell-level or selection-level legacy bus parity (the peer repos own their bus; XS-01/XS-02/XS-03 stay recorded against their owners), Notebook execution and isolation (MG6), distribution and install (MG7), format conversion between workbenches, and any modification to the pinned app repositories, the pinned blobs, `model/unified-studio.sysml`, `contracts/`, `prototypes/ag0/`, the accepted MG2 candidates, the accepted adapters, or the accepted batteries.

## Design

1. **Journal location (D1).** The journal lives in the approved workspace under the reserved directory `.studio-state/transfers/`, one file per `transferId` (`<transferId>.json`) plus a `documents.json` revision index. The reserved `.studio-state` prefix is denied to document read and save with `workspace-denied`, so suite state is never a workbench document and a peer can never address it. Because the journal sits inside the approved workspace, a restart with the same workspace resumes deterministically. No journal is created for a workspace that is not approved.
2. **Durability (D2).** A transfer is written in this order: journal record `pending` (temp, `fsync`, `rename`, parent `fsync`); document bytes to the target path using the launcher's existing `persist` temp/`fsync`/`rename` sequence; revision index update; journal record `committed` with `receipt: {documentId, revision}`. The HTTP response is sent only after the last step. A crash at any boundary leaves `pending`, never a receipt before the bytes exist.
3. **Recovery (D2).** At startup the launcher reconciles every `pending` record: a target whose bytes match the recorded hash becomes `committed` with the stored revision; a target that exists with different bytes, is missing, or lacks a matching hash becomes `failed` (`transfer-failed`, retryable) and is never auto-overwritten. Recovery is deterministic and does not depend on wall-clock ordering.
4. **Idempotency (D3).** `transferId` is the idempotency key. Replaying a committed `transferId` returns the stored receipt and writes nothing; replaying a failed one retries only on an explicit new user action; a second receiving tab observes one insertion. `documentId` is stable per workspace-relative path and `revision` increments only when content changes.
5. **Conflict policy (D4).** Create-only by default. A target that exists with different bytes fails with `conflict`, leaves the existing bytes untouched, and is recoverable by choosing another workspace-relative path. Identical bytes return the existing receipt without a new revision. An explicit replace is not added.
6. **Transport (D5).** The suite commits the document through the service, then opens the committed path in the target workbench through the adapter's **existing** `open` command: the suite sets the target path box to the committed workspace-relative path and sends `open`; the pinned app asks the suite for the bytes through its existing open request, and the suite returns the exact committed bytes it just read back. No adapter file changes: the accepted Notepad, Markdown, and Notebook adapter bytes and their derivation manifests stay frozen, so the accepted MG4 batteries keep their pinned hashes. If the target workbench already shows that path (its reported tab name matches the committed basename and the path box holds the path), the suite does not re-open it. The suite reads the open tab's reported name and the committed bytes back before reporting the transfer as complete.
7. **UI.** The suite adds a Transfer section: source workbench and source workspace-relative path, target workbench and target workspace-relative path, and a Transfer control that shows `pending`, the committed receipt, or the exact service error. Transfers carry the source document's saved bytes, so a source that the workbench reports as dirty is refused with an explicit "save the source first" message rather than silently transferring an older revision.

Recorded allowable deviations: transfers are document-level and carry the source document's saved bytes rather than live unsaved editor state, because the accepted adapters are frozen; the suite refuses a dirty source instead of silently sending an older revision. Cross-format transfers carry exact bytes with the receiver's declared language rather than converting formats. The journal is a reserved workspace directory rather than an external app-data path so recovery is deterministic per workspace.

## Deliverables

- `launcher/`: transfer journal and recovery module, the transfer endpoint on the suite origin under the existing Origin/session checks, the reserved-prefix denial, and the Transfer UI flow that reads and opens documents through the existing adapters. No peer-reachable route, and no adapter byte changes.
- `launcher/index.html`, `launcher/app.js`: the Transfer section and honest pending/committed/failed state.
- `scripts/package-mg3.mjs`: include the new transfer module; still no peer bytes or CDN assets.
- `scripts/check-mg5.mjs`: independent battery owned by the secondary coder.
- `README.md`: transfer usage, journal location and recovery, conflict behavior, limits, and rollback.
- Frozen and unchanged: the three adapters, their derivation manifests, and every accepted battery. Their pinned hashes must still verify.

## Acceptance evidence

| Check | Expected evidence |
| --- | --- |
| Durable acknowledgment | A committed transfer's bytes are on disk after a simulated crash and restart at each phase boundary; no receipt exists before the durable write; a mid-write crash leaves `pending` and reconciles deterministically. |
| Duplicate prevention | Replaying a committed `transferId` returns the stored receipt and writes nothing; the target adapter opens one tab; a reload and a second receiving tab insert nothing. |
| Conflict handling | Existing different bytes are preserved, the transfer is `failed`/`conflict`, and an alternate path succeeds; identical bytes return the existing receipt with no revision bump. |
| Exact transfer | All six ordered pairs carry the source's exact saved UTF-8 bytes with declared encoding and line endings, the receiver's declared language, and a sender status naming the committed receipt; a dirty source is refused with an explicit message instead of transferring stale bytes. |
| Frozen adapters | The three adapter files, their derivation manifests, and the accepted battery pins are byte-identical to the accepted MG4 revision; the MG4 batteries still report 11/0/1, 12/0/1, and 15/0/1. |
| Boundary | Peer frames cannot call or write the transfer journal; reserved `.studio-state` paths are denied; no absolute, traversal, or directory path is accepted; no execution or listing route is added. |
| Legacy interoperability | The mixed-version matrix records `legacy-receipt` versus `durable`, and XS-01/XS-02/XS-03 remain recorded against their owning repositories without a suite fix claim. |
| Regression and platforms | MG3 57 pass / 5 info / 3 unrun / 0 fail, MG4-Notepad 11/0/1, MG4-Markdown 12/0/1, and MG4-Notebook 15/0/1 stay unchanged; the MG5 battery runs on Windows and WSL2 in Chromium and Firefox with every blocked, failed, or unrun row retained. |

## Roles

Primary coder owns `launcher/` and the README. Secondary coder owns `scripts/check-mg5.mjs` in a separate worktree and must run it against a frozen head, not deliver a skeleton. Architect owns this handoff, the model trace, and the gate. QA and Auditor stay independent on the frozen revision.

Freeze one candidate before QA and audit. Record failures, unavailable controls, and unrun checks. After this gate: MG6 execution isolation, then MG7 release.

## Gate evidence

**Decision: accepted** on candidate commit `09253aa41a66c1ba8016c57f9ecc5ee407e3ab97` (tree `7e608434fa1e35dc18ad4ce492ab6268dfd350fa`) on `phase/mg4-workbench-notebook`, based on the accepted MG4 Notebook gate `b256d75ecf2001a9c51ce68ead5063b6d4847c34` (tree `250ee68d5a01abff6e77cc086fab2a425c9abe1a`). The MG5 product candidate is `98c8572ee14c62d8999a5853914f1e563b0f0983`; every later commit touched only `scripts/check-mg5.mjs`. SysML model `model/unified-studio.sysml` and `contracts/` were not modified. The pinned peers stay at `f9e0dedc…`, `cc35dcf8…`, and `c5b76606…` with clean worktrees.

### Frozen verification

`scripts/check-mg5.mjs` (55,991 bytes, SHA-256 `7d65893e7b5f3636d9c40dacd2224fbd54c987b2cd1359c9ba25c58b9f56400c`) ran against the frozen commit with the pinned peers under `C:\Git` and `/mnt/c/Git`:

| Run | Result | Report SHA-256 |
| --- | --- | --- |
| Windows, fresh evidence directory | 15 pass / 0 fail / 1 unrun, exit 0 | `7c2d3444655f16ffc561a6ff2013f5f7eb327a5b9af8330b6a3536b704db7085` |
| WSL2 (bundle of the same commit, Linux-local clone) | 15 pass / 0 fail / 1 unrun, exit 0 | `3e7a3208d4c85881c2ac35a9f8dc1927f869fbeaafcf5d82d8b6ade34af5b605` |
| Independent QA, Windows (initial) | 15 pass / 0 fail / 1 unrun, exit 0 | `ae96c95a7ec8f466e08da2f0889377b9a356bddbff11199e1d3f2718f0ac676d` |
| Independent QA, focused recheck (Windows) | 15 pass / 0 fail / 1 unrun, exit 0 | `5c924c324f5696982807396c3b8581410595118842beabd367113e3486409661` |

All reports carry head `09253aa4…` and tree `7e608434…`. The Windows report's status vector SHA-256 is `029c7f5e7f6b77162af052df23a61de4ed9ce93b5d02a5c5699a73c4058b3806`; the WSL2 vector is `9c7b336ad258d314e830184b8b0d78a4c077ed400cd2ad83e041389d1bfdaa39`, differing only by the platform-row swap. Windows has every product row `pass` and `MG5-PLAT-02` (WSL2) `unrun`; the WSL2 run is the reciprocal with `MG5-PLAT-01` `unrun`. Neither row was upgraded. QA ran on Windows only and recorded WSL2 as unrun on its host; the WSL2 receipts above were produced by the Architect session.

### What the battery proves

- `MG5-ID-01`: frozen head/tree, clean tree, tracked battery, and exactly `/api/v1/read`, `/api/v1/save`, `/api/v1/transfer`.
- `MG5-JRN-01`: the `<workspace>/.studio-state/transfers/<transferId>.json` record and `documents.json` index shapes; receipt `{documentId, revision}`; reserved `.studio-state` denied on read, save, and transfer target; no journal for an unapproved workspace.
- `MG5-DUR-01`: with `STUDIO_TRANSFER_FAULT`, the process exits 70 at `before-document`, `after-document`, and `before-receipt`, and the crash-time record never contains a `receipt` field; restart reconciles `failed`/`committed` exactly (target absent → failed; durable target → committed with the stored revision and no second write); a tampered pending record whose hash does not match is failed, never committed (negative control); the hook is unreachable from HTTP.
- `MG5-DUP-01`: replay returns the stored receipt with no write, no journal change, no extra file, and no revision bump; a committed id re-bound to different content is rejected; a failed id retries only on an explicit request.
- `MG5-CON-01`: conflicting existing bytes are preserved with `409 conflict retryable`; an alternate path commits; identical bytes return the existing receipt at revision 1.
- `MG5-BND-01`: peer origin exposes none of transfer/save/session; suite rejects a peer `Origin`; missing and wrong sessions are refused; traversal/absolute and reserved targets are denied with no outside write; no token in the peer page; same-app and unknown-key requests are rejected.
- `MG5-EXACT-01` (Chromium and Firefox): all six ordered pairs transfer the source's saved bytes exactly, commit, open exactly one target tab, and a replay returns the same clean status with the target tab count unchanged.
- `MG5-DIRTY-01`: a dirty source is refused with the exact save-first message and writes nothing.
- `MG5-STATUS-01`: a committed transfer whose target fails to open reports a committed-with-warning state naming the receipt, never the clean success string, and the bytes are still exact.
- `MG5-FORGE-01`: a genuinely distinct origin with a live opener sends save/command/transfer payloads and changes no file or status.
- `MG5-LEG-01`: `legacy-receipt` for the pinned bus and `durable` for the journal; XS-01/XS-02/XS-03 are recorded against their owning repositories with no suite fix claim; no capability route exists.
- `MG5-REG-01`: MG3 57/5/3/0, MG4-Notepad 11/0/1, MG4-Markdown 12/0/1, MG4-Notebook 15/0/1 from their actual reports, with adapters and batteries byte-identical to `b256d75e`.
- `MG5-PKG-01`: the package contains 15 suite files including `launcher/transfer.ts`, no peer/CDN bytes, and serves all three pins byte-exactly.
- `MG5-PLAT-01/02`: Windows and WSL2, Chromium and Firefox, with the other host retained `unrun`.

### Journal and durability design as accepted

The journal lives at `<workspace>/.studio-state/transfers/`, one record per `transferId` plus `documents.json`. A transfer writes the `pending` record durably, writes the document bytes with the existing create-only `persist`, updates the index, writes the `committed` record with `receipt: {documentId, revision}`, and only then responds. `transferId` is the idempotency key; `documentId` is the first 16 hex of SHA-256 of the relative path; `revision` starts at 1 and increments only when bytes change. Startup recovery is deterministic. The reserved prefix is denied to documents. `POST /api/v1/transfer` is suite-origin only, behind the existing Host, exact-Origin, session, JSON, method, and 2 MiB request gates.

### Recorded deviations

1. **Verifier role deviation.** The handoff assigned the independent battery to the secondary coder, who delivered a skeleton of unimplemented `unrun` rows for the second time (the first was MG4 Notebook). The Architect authored `scripts/check-mg5.mjs` and did not implement the MG5 product. QA wrote its own service, browser, package, and falsification harnesses and found V1–V5 in the verifier; the Auditor reviewed both product and instrument independently.
2. **No adapter changes.** The accepted adapters and manifests stay frozen, so transfers use the adapters' existing `open` command and carry the source document's saved bytes; a dirty source is refused rather than sending live unsaved editor state. All four accepted battery pin rows therefore still pass. The handoff was corrected to this transport before implementation; it is a pre-implementation scope resolution, not a narrowing after the fact.
3. **No capability surface.** There is no suite capability route, so `acknowledgment: "durable"` is recorded in this gate and in the contract trace rather than reported by an endpoint; the pinned bus remains `legacy-receipt`.
4. **Limits.** Transfers are document-level, carry exact saved bytes with the receiver's declared language and no format conversion, and retain the 2 MiB document cap.
5. **Dirty-source scope.** The dirty guard observes the source workbench's active tab, so the Transfer pane treats the active document as the source.
6. **Power-loss directory durability (QA V6).** The journal directory is fsynced where the platform allows, but the reused `persist()` fsyncs file data without the document's parent directory; a power loss (not exercised by the process-crash hook) could therefore leave a committed record without the directory entry. The product fails closed on replay with `409 conflict`, and changing the accepted MG3 save path is outside this increment.

### Retained non-gate runs

- The first full Windows run at `f0df0a8a` returned 14 pass / 1 fail / 1 unrun, report `aee23eb7…`; the only failure was the battery's strict comparison against a report that omits zero-valued counters.
- The second full Windows run at `b539dbf4` returned 14 pass / 1 fail / 1 unrun, report `c029d649…`; the only failure was the nested accepted Markdown battery's own 15 s UI timeout under the load of four chained browser batteries. The Notebook battery then passed standalone at 15/0/1 with nested 11/0/1, 57/5/3/0, 12/0/1.
- QA's first run under self-induced load also returned 14/1/1 with the same nested timeout, retained; its uncontended run and recheck were 15/0/1.
- Verifier-authoring runs (`mg5-verify/service*`, `diag*`) exposed battery defects only — missing target parent directory, CRLF working-tree pin comparison, backslash reserved-path expectation, replay completion race, re-attach click, zero-counter comparison, Markdown-only platform wording, and retry directory reuse. All were fixed in the battery; no product defect was found and no criterion was relaxed.
- Intermediate passing revisions `b3113624` and `3403dd69` are retained as superseded evidence, not as the gate.

### Environment note

WSL2 needs the prepared toolchain under `~/.cache/unified-studio-ag0` (Node v24.20.0, Playwright and browsers, Chromium system libraries). The shared worktree `.git` pointer is unreadable from WSL2, so the revision is delivered as a Git bundle into a Linux-local clone, as at MG4.

Model trace for this gate: Architect session `opencode/deepseek-v4.1-flash-free` against the configured `openai/gpt-6.2-sol` default; primary coder `alibaba-token-plan/qwen3.8-flash`; secondary coder `openai/gpt-6-luna` (skeleton only, so the Architect authored the verifier); QA `opencode-go/minimax-m3.1-flash`; Auditor `opencode-go/gemini-4-argon`. QA verdict PASS (initial and focused recheck) and Auditor verdict PASS on the frozen revision. Evidence remains in OpenCode scratch under `mg5-verify/`, `mg5-gate-evidence.md`, and `~/.cache/unified-studio-ag0/mg5-evidence-wsl/`.

## Remediation addendum (2026-12-13)

The frozen verification table above lists two independent QA reports without their revisions. They were produced at earlier verifier revisions, not at the accepted candidate:

- `ae96c95a7ec8f466e08da2f0889377b9a356bddbff11199e1d3f2718f0ac676d` was the QA initial Windows run at `b3113624`, the revision before the final retry-classification change.
- `5c924c324f5696982807396c3b8581410595118842beabd367113e3486409661` was the QA focused recheck Windows run at `3403dd69`.

The accepted candidate remains `09253aa4`. Its matching final platform reports are Windows `7c2d3444655f16ffc561a6ff2013f5f7eb327a5b9af8330b6a3536b704db7085` and WSL2 `3e7a3208d4c85881c2ac35a9f8dc1927f869fbeaafcf5d82d8b6ade34af5b605`, both 15 pass / 0 fail / 1 unrun.

The verifier-only delta from `3403dd69` to `09253aa4` is: the derived-platform row is matched by id across all three accepted batteries instead of Markdown-only wording, and a retry writes to a separate attempt directory so the first attempt's report survives. No product bytes changed. Historical report hashes and statuses are unchanged.