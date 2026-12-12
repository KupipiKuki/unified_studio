# MG5 shared workspace and durable transfers

**Status:** approved by the Architect on `phase/mg5-transfers`, based on the accepted MG4 Notebook gate `b256d75ecf2001a9c51ce68ead5063b6d4847c34` (tree `250ee68d5a01abff6e77cc086fab2a425c9abe1a`), which closes workbench integration. This gate implements US-003 for the suite and records the legacy interoperability findings without claiming fixes in the peer repositories.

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