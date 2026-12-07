# AG0 disposable prototype and comparison handoff

**State:** AG0 architecture approved. Independent QA and audit passed for the covered scope of `d907123`. MG1 implementation has not started.

## Starting point and scope

- Candidate repository: `KupipiKuki/unified_studio`, branch `codex/studio-foundation`, parent commit `702930b31a6ac157bcf1ddef52f7cde430cd9c1b`. Start from that commit **plus the existing baseline preparation changes**; they are working-tree inputs, not present in the parent commit. Preserve them when creating an isolated checkout. Record the resulting exact candidate revision before review.
- Inputs: [Windows and WSL2 baseline](ag0-baseline.md), [fixture corpus](ag0-fixtures.md), and [cross-Studio app commit and blob pins](cross-studio.md#baseline). The prototype uses hash-verified app blobs from the three pinned repositories.
- Requirements: **US-001, US-002, US-004, US-005, US-008**. The [SysML model](../../model/unified-studio.sysml) last changed at `f2c64542de9b4366ae8bff7256e3e951ae76b27d`; use the [verification trace](../../model/README.md). Failure and restart probes inform the decision; US-003 remains a Cross-Studio verification obligation.
- Implementation boundary: `prototypes/ag0/` for the disposable comparison, shared fixtures, and runner; document results and the draft ADR under `docs/`. Use synthetic data and a user-approved scratch workspace. Legacy repos and standalone releases remain pinned inputs. Production migration, peer fixes, distribution, and the final shared contracts are outside this assignment.

Original baseline input fingerprints (`git hash-object --no-filters`, before the prototype-only inert fixture note): `docs/handoffs/ag0-baseline.md` `6119d63baa911bb064e32c914a4425499081cac2`; `docs/handoffs/ag0-fixtures.md` `3293f43bf878289d7dfb0e9d02862afce08fdbaf`; `scripts/ag0-baseline-startup.mjs` `6cf6414d6407e7367a5448dee0069a651e8cae0d`.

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

## Independent review

- Frozen suite candidate: `cb2ba6bea87b19ea7ee35de9e2dc4579445ac8b8` (`review/ag0-prototype-1`), parent `702930b31a6ac157bcf1ddef52f7cde430cd9c1b`. The local review branch was created without switching or staging the working branch. The candidate includes the pinned scope and fixtures, but no later review observations.
- QA (`studio-qaqc`, configured `opencode-go/minimax-m3.1-flash`) was commissioned to verify this revision on Windows and Ubuntu WSL2, including the linked-target blocker and standalone rollback. The Auditor (`studio-auditor`, configured `opencode/deepseek-v4.1-flash-free`) receives the same revision after QA reports. The Architect remains responsible for comparison and the gate decision.
- Before scoring, the Architect adopts the handoff's proposed weights and tolerances above. Do not infer process-memory suitability from the baseline's page JavaScript heap. Missing comparisons remain unscored, and both the Windows link control and offline peer packaging retain their actual evidence status.
- **Independent QA on `cb2ba6b`: changes required.** The common verifier returned Windows 29 pass / 2 blocked / 1 unrun and WSL2 31 pass / 1 unrun. Independent standalone rollback passed 22 checks. The Python self-test independently reproduced a Windows reset instead of HTTP `413` (37 pass / 1 fail, despite the earlier coder's 38-pass run; WSL2 38 pass). QA also found that Python errors close a keep-alive connection without declaring it, and that Python and Node disagree on reserved transfer IDs and dotted filenames. These are distinct from the Windows fixture creation limit. Evidence: OpenCode scratch `ag0-qa-2026-12-06/QA-REPORT-ag0-prototype-cb2ba6b.md`, SHA-256 `98498561648f91dc98d69a93d3f698727481bcd0622db4dda5eec1d38a93b580`.
- The Auditor was commissioned on `cb2ba6b` with that QA report. The Python changes proceed in the working copy and will be frozen as a new revision for independent retest. Full real-peer routes, packaged peer offline readiness, native Linux packaging, and scored comparison remain outstanding. QA's rollback and suite results are not evidence for those checks.
- **Independent audit on `cb2ba6b`: changes required.** Actual Auditor model: `opencode/deepseek-v4.1-flash-free`. It confirmed QA's HTTP findings and identified additional parity, Python workspace-path revalidation, and transfer-journal restart gaps. It classified US-001/002/004/005/008 as partial for the gate. The 22 rollback outcomes apply to Windows/Node launch, reopen, and pinned hash preservation; editor text was LF-normalized and WSL2/Python rollback was not run. SysML v2 syntax and semantic validation remain **blocked**; no usable validator was available for this review. The foundation check is only a trace and link check.
- Primary coder `openai/gpt-6-luna` tested the shell and Node implementation in the working copy based on `702930b` before the `cb2ba6b` freeze; the independent browser runs bind to `cb2ba6b`. Secondary coder `alibaba-token-plan/qwen3.8-flash` implemented Python. Architect `openai/gpt-6.2-sol` owns the runner, scope, and decision. Both service owners have been assigned behavior alignment; Python also owns the audited workspace and journal fixes. The [draft ADR](../adr/ag0-architecture.md) records proposed boundaries and outstanding evidence. The gate decision is **keep AG0 open**.
- **Model validator follow-up:** The Auditor was blocked at review time. The Architect subsequently ran [MontiCore SysMLv2Tool](https://github.com/MontiCore/sysmlv2) `7.10.0-SNAPSHOT` (Java Temurin `25.0.5.1`, JAR SHA-256 `c495de1da16c16eefd707be8270119a5a92e085f435d8f767bc88dd0490386b3`) with `java -jar MCSysMLv2.jar -i unified-studio.sysml -ex` on the exact `cb2ba6b` model blob `7891347144a3d495cb5b88beac07cff69a84590d`. It exited `0` with no errors and warnings about abstract parts without ports or explicit behavior. A control referring to a nonexistent part definition produced semantic error `0xCOCO002` and exited `-1`. The working model still has the same blob hash. Logs: OpenCode scratch `ag0-sysml-85cf49e5-b9cd-4479-a8a5-ac82bf9eb086/model.log` and `negative-control.log`. The validation evidence is available for the next audit; it does not resolve the prototype behavior findings.
- **Node correction preflight (working copy):** Windows returned 13 passes and one blocked file-link fixture (`EPERM`); WSL2 returned 14 passes. This includes the shared error, oversized `413` response before closure, linked-workspace-ancestor denial, browser, and restart checks with a transfer journal larger than a single request. Evidence: OpenCode scratch `ag0-parity-win-node-3aa6b9d8-aead-472f-a04e-2c6d549b429d/results.json` and `ag0-parity-wsl-node-0526bf2c-135a-455e-8a93-17406ee130c5/results.json`. This is not an independent QA verdict.
- **Python correction preflight (working copy):** The secondary coder addressed HTTP framing, shared input rules, workspace-path revalidation and the bounded journal. The updated self-test reported 47 passes on both platforms. The shared verifier returned Windows 33 pass / 2 blocked / 1 unrun and WSL2 35 pass / 1 unrun, with no failed assertions. The coder's runs of the existing QA probes also passed, but remain implementation evidence. Raw results: OpenCode scratch `ag0-fix-2026-12-06/`. The original independent D7 failure at `cb2ba6b` stays in the earlier candidate's record.
- **Corrected candidate:** `72fbad06458fea348214cfd459fe3d30f15dce56` (`review/ag0-prototype-2`, tree `a882d8406bebdf4c1a300c5512249bf2bba2ed42`, parent `cb2ba6bea87b19ea7ee35de9e2dc4579445ac8b8`). Independent QA is assigned the same baseline pins and acceptance requirements, with additional checks for the original findings and rollback coverage. The Auditor will review `72fbad0` and its QA report. The shell, launcher, and SysML model blobs are unchanged between the two candidates; both loopback implementations changed.
- **Independent QA on `72fbad0`: changes required.** Actual model `opencode-go/minimax-m3.1-flash`. The original oversized `413`/connection-close, keep-alive, reserved-ID, and filename findings passed retest. The common verifier counted Windows 33 pass / 2 blocked / 1 unrun and WSL2 35 pass / 1 unrun; Python's self-test passed 47 on each platform. Additional probes found Node's wrong journal-overflow error label and wrong method status on known read routes, and Python's method/authentication ordering and missing UTF-8 validation before save. The original unchanged peers' CRLF-to-LF editor normalization was observed independently; saved suite bytes were compared separately with the fixture. QA exercised standalone rollback for both service modes on both platforms and five unchanged-peer routes on both browsers. XS-02 HTML mode and XS-03 quota/durable acknowledgment were not rerun; carry them forward. Raw QA evidence: OpenCode scratch `ag0-qa2-2026-12-06/QA-REPORT-ag0-prototype-72fbad0.md` (SHA-256 `60b0e56d1304fb2b0e40be8b805b9160477f47ffe7a051671a696d7853acd29f`).
- The Auditor has the frozen `72fbad0` candidate and its QA report. Both coders have scoped assignments for the remaining service discrepancies. The working phase record links each candidate and later evidence; the frozen snapshot does not embed its own commit hash.
- **Independent audit on `72fbad0`: changes required.** Actual model `opencode/deepseek-v4.1-flash-free`. The audit confirmed the first round's fixes, wider standalone rollback coverage, and the AG0-only inert execution boundary in the draft ADR. It confirmed the four remaining service defects, and identified early-response framing as an independent retest item. Dual-error status precedence and chunked-body parity are outside the prototype's fixed-length JSON comparison and remain unspecified, not demonstrated parity. The known method response did not execute unauthorized operations; it was an error-classification defect. The audit also upheld the remaining release and decision-evidence gaps.
- **Third implementation pass:** Node's journal-limit and method responses now match the contract; the Architect also moved the method check after the session guard. The Windows journal probe crossed the 8 MiB limit, returned `507 storage-limit`, left the journal unchanged, and restarted successfully. Evidence: OpenCode scratch `ag0-round3-journal-fb1f6d21-9ead-4bcd-9214-734b9a132394/results.json`. Python now checks sessions before rejecting unsupported methods and validates UTF-8 before save. The coder's self-test passed 49 checks on each platform; evidence is in `ag0-fix-2026-12-06/r3-*.{json,log}`. These checks precede a new freeze and independent review.
- **Third candidate:** `d907123469b944f301fd504e4e4462286a49d584` (`review/ag0-prototype-3`, tree `6d32a068ecd321e8df7bfd9c747574f3e236224c`, parent `72fbad06458fea348214cfd459fe3d30f15dce56`). Working-copy preflight: 35 pass / 2 blocked / 1 unrun on Windows and 37 pass / 1 unrun on WSL2, with no failed assertions. Reports in OpenCode scratch `ag0-round3-win-a7b273f1-99ad-42a2-8da1-e5328cd37ea2/` and `ag0-round3-wsl-0e111d8b-fd3b-4dfb-81ea-f7635a7c3a73/`. Independent QA is assigned the four corrections and early-response tests on this frozen revision.
- **Candidate-bound model validation:** The same MontiCore JAR validated the exact `d907123` model blob `7891347144a3d495cb5b88beac07cff69a84590d` (exit `0`, same extended-modeling warnings). A scratch copy differing only by a missing workspace type failed with `0xCOCO002` (exit `-1`). Both exit codes and logs are in OpenCode scratch `ag0-sysml-85cf49e5-b9cd-4479-a8a5-ac82bf9eb086/d907123-validation.json` and `d907123-model*.log`. No SysML model changes were made.
- **Independent QA on `d907123`: pass for covered behavior.** Actual model `opencode-go/minimax-m3.1-flash`. QA recorded 570 assertion/check entries and 240 observation-only parity rows, with no failed assertions, two blocked Windows linked-file fixtures (`EPERM`), and two unrun static workspace-service checks. It closed the four outstanding service defects and did not reproduce the early-error framing issue. Differing responses to simultaneous body errors and chunked requests remain outside the defined comparison contract. QA retested affected service saves and shutdown on both platforms and carried forward the `72fbad0` standalone and real-UI peer evidence only where the launcher, shell, peers, and fixture inputs were unchanged. QA report: OpenCode scratch `ag0-qa3-2026-12-06/QA-REPORT-ag0-prototype-d907123.md` (SHA-256 `b349c6f0a5af086a9410b9f0edc821b8861a091d0552fea199b9ddd15606f264`).
- **Independent audit on `d907123`: pass for covered AG0 scope; no candidate change required.** Actual model `opencode/deepseek-v4.1-flash-free`. The audit verified service fix evidence, the split rollback binding, the model validation, and the comparison thresholds. The Architect independently confirmed the candidate tree and parent and recomputed the QA report SHA-256. Method behavior on non-API paths, chunked-body support, and dual-error precedence are unspecified prototype differences; resolve policy and trace coverage in MG1 rather than inferring full parity.

## Comparison measurement preparation

The Windows and WSL2 loopback controls each completed three cold/warm pairs per browser. Summed process-tree RSS medians (idle / observed peak, MiB):

| Platform and control | Chromium | Firefox |
| --- | ---: | ---: |
| Windows standalone (`file://`) | 686.4 / 722.9 | 924.8 / 924.8 |
| Windows loopback | 727.5 / 754.9 | 1147.9 / 1157.6 |
| WSL2 standalone (`file://`) | 918.0 / 959.3 | 1100.8 / 1117.8 |
| WSL2 loopback | 972.1 / 991.4 | 1431.4 / 1448.1 |

The harness samples the browser and loopback launcher trees, excluding the verifier. Shared pages can be counted twice, so these are same-platform control measurements, not totals for system memory. The observed peak is limited by sampling frequency, which is lower on Windows. Idle is sampled one second after the last view is ready. Candidate overhead and architecture scores are not established by these controls.

Measurement source and control reports are in OpenCode scratch `ag0-architect-99b93129-e356-47e5-9819-f57b610e76f7/`: `measure.mjs` (SHA-256 `9e0146f8b2dcadffe07ee148bd7ab6d354df9e53bc6a5b55d907ccdebb1e9d91`), `win-loopback-control.json` (`941a6e11910f2a323ef623df512532f8b341e410957977343fb728c4203dfa3c`), and `wsl-loopback-control.json` (`70ee05317dd2650401f2542a88618592055df65d47f221ec184c260f2ecfcd31`). The source takes the frozen candidate's archive as input. Run the same browser, origin, and fixture protocol against the revised candidate before scoring.

All twelve standalone (`file://`) control runs passed. Reports in the same directory are `win-standalone.json` (SHA-256 `7a23d292655f468b218fe9da95978da05febaccca867aad2badcd9e8cd945599e`) and `wsl-standalone.json` (`d877cc65f69a93e1bfb4c075baa12449590d91638c33d699fcd42078bb665dcc`).

Static and Node results on `cb2ba6b` (three repetitions per row; milliseconds except RSS in MiB). All 24 runs passed. Peer navigation and idle RSS remained within the adopted budgets in every row against the same-platform loopback control. The largest navigation overhead is the worst median difference across the three peers and cold/warm launches. Launcher readiness includes process startup and pin extraction; shell navigation is measured separately.

| Platform/browser | Mode | Launcher | Shell cold / warm | Largest peer overhead | Idle / observed peak RSS | Idle RSS overhead |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Windows Chromium | Static | 242 | 138 / 25 | +17 | 816 / 836 | +89 |
| Windows Chromium | Node | 298 | 123 / 29 | +6 | 875 / 903 | +147 |
| Windows Firefox | Static | 204 | 498 / 116 | +110 | 1247 / 1263 | +99 |
| Windows Firefox | Node | 302 | 549 / 94 | +202 | 1312 / 1328 | +164 |
| WSL2 Chromium | Static | 489 | 93 / 43 | +16 | 1089 / 1106 | +117 |
| WSL2 Chromium | Node | 728 | 104 / 91 | +7 | 1151 / 1170 | +179 |
| WSL2 Firefox | Static | 480 | 240 / 142 | +12 | 1578 / 1595 | +146 |
| WSL2 Firefox | Node | 709 | 324 / 159 | +52 | 1642 / 1661 | +211 |

Raw reports in the same scratch directory: `win-static.json`, `win-node.json`, `wsl-static.json`, and `wsl-node.json`. The static-mode launcher and shell are unchanged in `72fbad0`, so the static measurements carry forward. The loopback implementations changed and were remeasured.

Corrected Node and Python results on `72fbad0` (same units and three repetitions per row). All 24 runs passed; both modes met the peer-navigation and idle-RSS budgets in all four platform/browser combinations **against the matched loopback control on the same platform and browser**. This does not imply the same budget against `file://` standalone memory. Launcher readiness varied separately from in-browser readiness.

| Platform/browser | Mode | Launcher | Shell cold / warm | Largest peer overhead | Idle / observed peak RSS | Idle RSS overhead |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Windows Chromium | Node | 302 | 136 / 28 | +9 | 873 / 901 | +145 |
| Windows Chromium | Python | 605 | 140 / 27 | +7 | 867 / 894 | +139 |
| Windows Firefox | Node | 293 | 548 / 117 | +110 | 1318 / 1325 | +170 |
| Windows Firefox | Python | 641 | 508 / 123 | +77 | 1309 / 1322 | +161 |
| WSL2 Chromium | Node | 711 | 103 / 94 | +7 | 1150 / 1169 | +178 |
| WSL2 Chromium | Python | 1307 | 188 / 217 | +70 | 1115 / 1135 | +143 |
| WSL2 Firefox | Node | 765 | 393 / 182 | +77 | 1640 / 1663 | +209 |
| WSL2 Firefox | Python | 1309 | 347 / 333 | +90 | 1620 / 1637 | +189 |

The corrected raw reports are `win-node-72fbad0.json`, `wsl-node-72fbad0.json`, `win-python-72fbad0.json`, and `wsl-python-72fbad0.json` in the same scratch directory. The run sequence was serial; the shared workstation was also available for review work. Treat small differences as descriptive rather than a demonstrated performance advantage.

Third candidate `d907123`: all 24 Node and Python repetitions passed. Each row stayed within the adopted peer-navigation and idle-RSS budgets against the earlier same-platform, same-browser loopback control, reused because its harness and pins were unchanged. Medians are in milliseconds and MiB as above. Static-mode source was unchanged and its earlier results carry forward.

| Platform/browser | Mode | Launcher | Shell cold / warm | Largest peer overhead | Idle / observed peak RSS | Idle RSS overhead |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Windows Chromium | Node | 344 | 164 / 33 | +10 | 868 / 897 | +140 |
| Windows Chromium | Python | 662 | 126 / 27 | +73 | 866 / 893 | +138 |
| Windows Firefox | Node | 374 | 680 / 133 | +100 | 1303 / 1333 | +155 |
| Windows Firefox | Python | 640 | 524 / 124 | +128 | 1309 / 1318 | +161 |
| WSL2 Chromium | Node | 835 | 134 / 115 | +118 | 1151 / 1170 | +179 |
| WSL2 Chromium | Python | 1275 | 186 / 213 | +32 | 1112 / 1131 | +140 |
| WSL2 Firefox | Node | 740 | 365 / 176 | +135 | 1633 / 1659 | +202 |
| WSL2 Firefox | Python | 1257 | 315 / 339 | +50 | 1611 / 1628 | +180 |

Raw reports are `{win,wsl}-{node,python}-d907123.json` in the same scratch directory. Node's launcher readiness was faster in every measured combination, while neither mode consistently won on browser shell readiness. Treat small RSS differences as descriptive.

## Offline dependency feasibility

Against the peer origin of `72fbad0`, an Architect probe captured initial HTTPS response bytes into memory, then opened each unchanged peer in a fresh context that could contact only the loopback origin. The browser test fulfilled recorded asset URLs from memory and aborted all other external requests. All twelve Windows/WSL2 × Chromium/Firefox × app checks reached editor readiness; each replay served 31 Notepad, 9 Markdown, or 20 Notebook responses, with no unmatched startup requests. The Markdown check required input to update the preview. This shows startup feasibility with local assets. It does not establish a packaged install, licensing/notice clearance, or offline access to Notebook runtimes and other on-demand assets. The original network-denied baseline failures remain valid for the unchanged apps without replay.

In the measurement scratch directory, `offline-replay.mjs` (SHA-256 `1d0b851cc3a9bd1ec0cf440bd8f4c4a69e6648c6cc7cb6b6817325660dd80500`) and `win-offline-replay.json` / `wsl-offline-replay.json` record the run and per-asset URL, type, byte count, and SHA-256. Asset bytes were not kept or distributed.

## Architecture gate decision

**2026-12-06 · AG0 approved by the Architect (`openai/gpt-6.2-sol`).** The [approved ADR](../adr/ag0-architecture.md) selects the Node.js/TypeScript loopback service with optional Notebook execution kept separate and disabled by default. The decision binds to `d907123469b944f301fd504e4e4462286a49d584`, tree `6d32a068ecd321e8df7bfd9c747574f3e236224c`, the three pinned peers, and the independent QA and audit above. The Architect's final Node method-ordering edit was part of that independently reviewed source.

| Requirement | AG0 evidence accepted | Limits and owner |
| --- | --- | --- |
| US-001 | Explicit scratch root, origin/session and outside-path denial, linked ancestor rejection, save/reopen and clean shutdown | Windows file-link fixture blocked by `EPERM`. WSL2 linked-file denial passed. Suite service owner retains the Windows control before making that release claim. |
| US-002 | Save and shutdown reverified on `d907123`; standalone launch/reopen and original hash preservation carried forward from `72fbad0` on unchanged inputs | Keep original pinned launch paths through migration; rollback exercise does not establish exact CRLF editor display. |
| US-004 | Exact suite bytes and metadata, failed-save preservation and no duplicate after acknowledgment loss; five legacy routes exercised on unchanged input | Peer route evidence is scoped. Notebook/Notepad retain XS-02 and other peer fidelity obligations. US-003 is not closed here. |
| US-005 | Inert opening and transfer, no execution API, proposed separate worker without workspace authority | Runtime isolation, cancellation, and limits remain MG6 verification. `AG0-NB-INERT` is a documented prototype-only fixture, separate from the baseline manifest. |
| US-008 | Same-revision Windows/WSL2 Chromium and Firefox results, same-model validation, and comparative startup/RSS evidence | Hosted CI, native Linux, Windows packaging, offline install and licensing claims remain open. |

The blocked Windows linked-file case is accepted as an architecture evidence limitation; it is not a release exception. The ownership and closure evidence for XS-01 through XS-03 and Notepad reload retention remain as listed above. MG1 should trace the shared error and status contract, add a bounded-journal label regression to the common suite, and remove stale Python `501` documentation when carrying prototype material forward. Independent QA covered the journal label, and the frozen verifier already asserts invalid UTF-8 save denial. These follow-ups do not change the reviewed prototype or this decision.

### Windows linked-file follow-up

After Windows allowed creation of the fixture, the Architect reran `node prototypes/ag0/verify.mjs --mode node --mode python --root C:\Git` from an isolated checkout of `d907123469b944f301fd504e4e4462286a49d584`. The JSON `suiteParent` matched that commit. All 30 checks passed. In both service modes, `US-001 reject a linked save target` confirmed that the save was denied and the outside sentinel bytes were unchanged. This resolves the two fixture-permission blockers on the frozen prototype. The earlier blocked runs remain in the record; production release verification still applies to successor implementations.

Raw JSON: OpenCode scratch `ag0-win-link-retest-e2e2c439-047c-47bc-a3d2-eefef38ed5a3/results.json`, SHA-256 `b25cc927a8a5062dfeef4af9f212d96f5fc6cc8859f2783f4fa61983594f9716`.
