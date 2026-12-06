# AG0 disposable prototype and comparison handoff

**State:** Disposable prototype implementation underway. AG0 remains open. MG1 starts after the architecture decision is recorded.

## Starting point and scope

- Candidate repository: `KupipiKuki/unified_studio`, branch `codex/studio-foundation`, parent commit `702930b31a6ac157bcf1ddef52f7cde430cd9c1b`. Start from that commit **plus the existing baseline preparation changes**; they are working-tree inputs, not present in the parent commit. Preserve them when creating an isolated checkout. Record the resulting exact candidate revision before review.
- Inputs: [Windows and WSL2 baseline](ag0-baseline.md), [fixture corpus](ag0-fixtures.md), and [cross-Studio app commit and blob pins](cross-studio.md#baseline). The prototype uses hash-verified app blobs from the three pinned repositories.
- Requirements: **US-001, US-002, US-004, US-005, US-008**. The [SysML model](../../model/unified-studio.sysml) last changed at `f2c64542de9b4366ae8bff7256e3e951ae76b27d`; use the [verification trace](../../model/README.md). Failure and restart probes inform the decision; US-003 remains a Cross-Studio verification obligation.
- Implementation boundary: `prototypes/ag0/` for the disposable comparison, shared fixtures, and runner; document results and the draft ADR under `docs/`. Use synthetic data and a user-approved scratch workspace. Legacy repos and standalone releases remain pinned inputs. Production migration, peer fixes, distribution, and the final shared contracts are outside this assignment.

Baseline input fingerprints (`git hash-object --no-filters`): `docs/handoffs/ag0-baseline.md` `6119d63baa911bb064e32c914a4425499081cac2`; `docs/handoffs/ag0-fixtures.md` `3293f43bf878289d7dfb0e9d02862afce08fdbaf`; `scripts/ag0-baseline-startup.mjs` `6cf6414d6407e7367a5448dee0069a651e8cae0d`.

## Build and comparison plan

Use one scripted scenario and fixture set across alternatives. Keep the pinned baseline as the control; prefer small interchangeable implementations of the same scenario over four integrations. The [versioned prototype interface](../../prototypes/ag0/contract.md) binds the common shell and both local services.

The [prototype run instructions](../../prototypes/ag0/README.md) cover local launch and the initial comparison checks.

| Alternative | Evidence to produce |
| --- | --- |
| Existing single-file workflow | Reuse the pinned standalone and real-UI transfer results. Measure any missing comparable startup/memory or workspace checks and report unavailable capabilities. |
| Static modular shell | Test the same browser UI using browser-owned storage and explicit file access or download. Treat a download separately from a verified workspace write. Record browser capability differences. |
| Python-first loopback service | Use the same browser UI and scenario with a minimal Python implementation of the workspace and transfer operations. Measure runtime setup, save/recovery, restart, and shutdown. |
| Node.js/TypeScript loopback service | Repeat using the same operations and UI with a Node/TypeScript implementation. Keep the optional isolated Python worker off by default and record its proposed authority and packaging. Worker execution is unnecessary for the comparison. |

Run two distinct checks: **unchanged peers** for compatibility on one peer origin, and the **suite prototype path** for its contract, workspace, and interruption behavior. A suite-owned transfer mock cannot substitute for the real-UI peer controls. Serve the peer views without giving their origin suite workspace authority. Test local dependency packaging separately from the unchanged CDN-dependent blobs; document asset provenance and notices, including the GPL text/ISC metadata discrepancy, before any distribution decision.

The primary coder owns `prototypes/ag0/shell/` and `prototypes/ag0/node/`: the common browser UI, static configuration, and Node counterpart. The secondary coder owns `prototypes/ag0/python/`: the equivalent Python implementation against the same minimal, versioned operations. Agree the request, response, and fixture shapes before concurrent edits. The Architect owns integration of the comparison runner and the ADR; coders record actual model and tested revisions. Review begins after the prototype is consolidated into one frozen revision.

Preparation checks: the Desktop-bundled OpenCode CLI found all five configured models in the active catalog ([role assignments](../opencode-workflow.md#role-assignments)). Node `24.20.0` is available on both platforms; Python `3.14.6` is available on Windows and `3.14.4` in WSL2. Record the actual runtimes and role models used in the candidate evidence.

## Acceptance and evidence

| Requirement | Expected evidence |
| --- | --- |
| US-001 — local workspace | Workspace selection is explicit. A supported save succeeds only inside the approved scratch root. An unapproved origin or workspace and paths resolving outside it, including via symlinks or Windows junctions, cannot write. Capture denial, a successful reopen, and clean shutdown. |
| US-002 — standalone compatibility | Launch each exact app blob through its supported standalone path and open all three app views in the prototype. Rehearse rollback: stop the prototype, restore standalone launch using the original pinned artifacts, and verify the original files' hashes are unchanged. |
| US-004 — fidelity | Send `AG0-TF-03` through the prototype, verify exact source and Markdown format in the receiver, reopen it, and save known bytes from `AG0-RT-02` (CRLF) inside the approved workspace. Compare SHA-256 and effective format/line endings, and record document identity, revision, and dirty state in the versioned contract. Exercise the pinned peers through the real UI separately. |
| US-005 — inert opening | An inert synthetic Notebook can be opened and transferred without running its cells or giving them workspace authority. Record the separate explicit execution control and proposed boundary. Leave isolation, cancellation, and resource-limit release claims to MG6. |
| US-008 — platform evidence | Run the same checks in Chromium and Firefox on Windows and Ubuntu WSL2. Include the OS, exact suite and peer revisions, dependency mode, fixture, command or UI action, and observed result. Keep native Linux packaging and hosted CI claims separate. |

Exercise three separate interruption points in the suite path: a failed save leaves the original bytes intact and reports failure; an acknowledgment lost **after** a successful durable write allows retry without a second insertion; a restart before a successful write leaves the transfer pending or reports a failure that can be retried. Record the expected and actual user-visible status for each. A candidate that cannot support a check keeps the corresponding failed, blocked, skipped, or unrun status.

Retain the [proposed weights](ag0-baseline.md#comparison-protocol-to-agree-before-scoring). For the comparison, propose three connected cold/warm pairs per app, browser, and origin; capture browser navigation-to-ready separately from full launcher start, and measure idle and peak summed process-tree RSS on each OS using the same definition for control and candidate (shared pages may be counted twice). Proposed tolerances, to confirm before scoring: median navigation overhead at most the greater of **250 ms or 25%** of the corresponding same-host baseline; idle process-tree RSS overhead at most the greater of **128 MiB or 25%** against a freshly measured matched baseline. These are comparison budgets, not release targets. Measure offline readiness with a fresh context and the same 15-second budget. Record missing measurements as unscored; a weighted score cannot compensate for a failed mandatory behavior.

## Follow-through and gate decision

| Finding | Disposition |
| --- | --- |
| XS-01 — shallow Linux checkout | Notebook Studio owns the checkout change and a green full hosted workflow at the fixed revision. WSL2 reproduced the static test failure in a shallow clone and its pass with full history; this does not close the finding. |
| XS-02 — HTML mode mismatch | Notebook and Notepad own their receiver mappings. Re-run both real-UI routes on fixed pins and require exact source and effective HTML mode. |
| XS-03 — premature acknowledgment | Notebook owns the save/acknowledgment ordering. Re-run the live quota-failure control and require retryable state, no premature success, and exactly one durable cell after retry and reload. |
| Notepad imported-tab reload loss | Notepad owns receiver persistence. Carry the Markdown → Notepad reproduction to Cross-Studio; require one exact retained tab after reload. Track separately from Notebook's acknowledgment defect. |

Freeze the exact suite candidate, app pins, fixture set, and run instructions. Independent QA reproduces behavioral checks; the Auditor receives the same candidate and QA evidence, reviews scope and SysML conformance, and records the validator/version or a validation blocker. The Architect records the ADR and the gate decision only after those reviews. The ADR covers the alternatives and scores, chosen workbench interface and trust boundaries, packaging and license implications, effort, and the rollback procedure. Keep future-gate claims and unresolved platform evidence explicit.

Rollback for this work: stop the disposable launcher and loopback services, keep any chosen evidence, and remove the prototype checkout and its scratch workspace. Original app files, standalone launch paths, and original workspace data stay outside the prototype write scope.

## Initial implementation evidence

- **Static shell, Windows and Ubuntu WSL2:** `node prototypes/ag0/verify.mjs --mode static` passed in Chromium and Firefox. With external requests denied for the shell, it transferred and reopened the Markdown fixture, downloaded the exact CRLF bytes, and displayed inert Notebook source. The prototype served all three verified app blobs on another origin and, in a separate connected run, the real Notebook button delivered one exact JavaScript tab to Notepad without reporting acknowledgment. The run did not exercise a static workspace write or give the pinned apps offline dependencies. Reports: Windows OpenCode scratch `ag0-prototype-win-static-7b433e6b-42c6-47bf-ba21-c9c0504eb02a.json`; WSL2 `~/.cache/unified-studio-ag0/prototype-static.AgJU1V.json`.
- The initial Windows probe read the legacy sender toast while it still said `Sending …`; that verifier check failed. The rerun waited for the final unacknowledged status and passed in both browsers. These are working-copy implementation checks, not a frozen-candidate QA or audit verdict.
- **Updated static shell and Node service, Windows and Ubuntu WSL2:** `node prototypes/ag0/verify.mjs --mode static --mode node` passed the browser flows in Chromium and Firefox, including the new inert Notebook transfer and reopen. The Node service passed the exact-byte workspace save, failed-save preservation, post-write acknowledgment loss and retry, pending transfer recovery after restart, and shutdown checks on both platforms. It rejected a linked workspace root on both platforms and rejected a linked file target on WSL2. The Windows linked-file control was **blocked** by `EPERM` when creating the fixture; the Windows run exited `1` for that blocker with no failed assertions. Reports with source fingerprints: Windows OpenCode scratch `ag0-prototype-win-node-228d8aee-27b3-4d85-8acc-2754c2f0f4d0.json`; WSL2 `~/.cache/unified-studio-ag0/prototype-node.4hh6QX.json`.
- **Python service implementation:** the secondary coder ran `python prototypes/ag0/python/selftest.py` twice on Windows (38 passed each run), including hard-kill/restart, six parallel transfers, and launcher shutdown. The initial integrated Python run passed the browser, file, and restart checks but failed the verifier's session-denial assertion: Python returned `401` and the verifier required Node's `403`. The verifier now accepts both denial statuses and continues to check the unchanged outside sentinel. The initial failed reports are Windows OpenCode scratch `ag0-prototype-win-python-1132ac27-cfd4-4b54-b4a6-cc6895a649ae.json` and WSL2 `~/.cache/unified-studio-ag0/prototype-python.LVEeAy.json`.
- **Consolidated rerun:** Windows recorded 29 passes, two blocked linked-file checks (`EPERM` creating the fixture), and one unrun static workspace-service case. Ubuntu WSL2 recorded 31 passes and the same one unrun static case. Both platforms had zero failed assertions. The corrected origin/session/path denial check passed for both services on both platforms. Raw `results.json` files include the suite parent, source hashes, and peer pins: Windows OpenCode scratch `ag0-prototype-win-integrated-18e8f79e-e9ee-418c-9ec1-32b4728dedb0/`; WSL2 `~/.cache/unified-studio-ag0/prototype-integrated.ArkyOX/`.
