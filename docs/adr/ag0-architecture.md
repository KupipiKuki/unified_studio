# AG0 architecture decision

**Status:** Approved for architecture on 2026-12-06. Use a browser workbench shell with a **Node.js/TypeScript loopback service**. Any Python execution worker is optional and disabled by default. The decision is based on candidate `d907123469b944f301fd504e4e4462286a49d584`; [the phase record](../handoffs/ag0-prototype.md#architecture-gate-decision) binds the independent QA and audit results. This is an architecture selection. The disposable prototype is not a release, and MG1 implementation has not started.

## Alternatives and evidence

| Alternative | What the comparison has shown | Decision evidence still needed |
| --- | --- | --- |
| Existing single-file workflow | Exact standalone apps run when connected, and this is the rollback path. All three pinned apps failed readiness without their CDN dependencies. | No common approved-workspace service was observed. Keep the pinned transfer defects and unsupported operations visible. |
| Static modular shell | The shell reopens synthetic transfers in browser storage and downloads exact bytes. Its measured navigation and RSS were within budget on the first frozen revision. | It cannot claim a verified common workspace write with the implemented download path. Pinned peer assets were not packaged for offline operation. |
| Python-first loopback | Independent QA verified approved-workspace saves, interruption recovery, and the corrected contract for the covered scope. The latest revision met peer navigation and idle RSS budgets. | Windows linked-file creation blocked one control. Packaging and release evidence remain open. |
| Node.js/TypeScript loopback | Independent QA verified the same covered behavior. The latest revision met peer navigation and idle RSS budgets; launcher readiness was faster than Python in all four measured platform/browser combinations. | Windows linked-file creation blocked one control. The optional Python worker and production TypeScript integration have not been exercised. |

### Decision scoring

The [adopted weights and thresholds](../handoffs/ag0-prototype.md#acceptance-and-evidence) apply to this comparison. Scores are 0 (fails the criterion), 1 (limited), 2 (partial), 3 (meets the covered criterion with an outstanding control or identified cost), or 4 (meets the AG0 prototype criterion with repeatable evidence). `—` means unscored. Weighted points are `weight × score / 4`.

| Criterion | Weight | Existing single-file | Static modular shell | Python-first | Node/TypeScript |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fidelity and save/recovery safety | 25 | 2 | 2 | 4 | 4 |
| Local workspace and Notebook execution boundaries | 20 | 1 | 1 | 3 | 3 |
| Offline operation | 15 | 0 | 2 | 2 | 2 |
| Distribution and Windows portability | 15 | — | — | — | — |
| Startup and memory | 15 | 4 | 4 | 4 | 4 |
| Maintenance and rollback | 10 | 3 | 3 | 2 | 3 |
| **Weighted subtotal, out of 85 scored points** | | **40** | **47.5** | **67.5** | **70** |

The standalone apps have file round-trip and rollback evidence, but no common workspace service with the required save and recovery behavior. The static shell preserved download bytes and reopened browser-local transfers; a download did not satisfy the workspace requirement. The loopback services passed the covered suite save, retry, recovery, and execution-boundary checks. Both retain the Windows linked-file blocker, and the execution boundary remains a design for MG6. Offline replay earned partial credit for shell plus peer startup feasibility, not a bundled offline release. Portability is unscored beyond startup evidence because the installation and packaging comparison has not run.

The single-file startup measurements establish the control. The other three modes met their matched navigation and idle-RSS budgets. Standalone rollback is retained by the alternatives. The Node prototype uses one required runtime for its launcher and service, and the production Node/TypeScript proposal shares a language with the browser shell. The measured Python prototype uses the common Node launcher plus Python. This accounts for the modest maintenance score difference; a redesigned Python launcher could reduce the runtime cost. The speed tradeoff is chiefly launcher readiness, not an advantage in every browser view.

Both loopback options met the mandatory checks that could be exercised. Select Node because it reached launcher readiness faster in every measured browser/platform combination and lets the suite share a TypeScript contract across the browser and its required service without requiring a second runtime. The 2.5-point subtotal difference supports that choice; it is not evidence of a general performance advantage. The Windows linked-file save control remains blocked by permissions to create the fixture; Windows traversal and junction checks and the WSL2 linked-file check passed. This limitation is acceptable for selecting the architecture and must be resolved or explicitly dispositioned before a Windows file-link protection release claim.

Peer navigation and idle RSS budgets for a shell or service compare against the same-platform, same-browser **loopback control**, which opens all three pinned peer views. The single-file measurements use `file://` and are reported separately. Loopback budgets do not establish that a suite uses no more memory than the standalone workflow.

## Selected interface and trust boundaries

The suite shell owns workspace selection and calls versioned workspace and transfer operations. The Node service binds to loopback, owns access to the approved workspace, and acknowledges a write only after successful persistence. Keep the pinned legacy views' shared origin separate from the workspace API authority. Workbenches retain their editing and parsing responsibilities. MG1 defines the production document, workspace, transfer, error, and capability contracts and their compatibility fixtures. The prototype's data storage format and fault hooks do not define the production interface.

Opening, previewing, or transferring a Notebook displays its cells as data. A future **Run** action would explicitly identify the notebook or selected cells and submit source to a separate execution worker. The worker should receive only the execution input and a dedicated scratch area; it should not inherit workspace handles, the service session token, or access to the approved workspace. Results return as data for the shell to display. Process separation alone does not establish isolation. MG6 must verify the platform controls, resource limits, cancellation, and failure recovery. The AG0 prototype only demonstrates inert handling and no enabled execution path.

## Packaging, migration, and rollback

The unchanged peer blobs require CDN assets even when served from loopback. An [offline replay experiment](../handoffs/ag0-prototype.md#offline-dependency-feasibility) reached editor readiness using captured local response bytes in all twelve checks; it did not exercise a distributable bundle or assets loaded later. MG3 and MG7 need packaging and offline verification with locally pinned assets and recorded provenance and notices. The peers contain GPL v3 license text and ISC package metadata; resolve the applicable terms and required notices before distribution. Native Linux packaging, Windows install portability, and a green hosted Linux workflow are separate evidence from the current WSL2 and Windows test runs.

Initial planning estimate for Node through the Notepad pilot: **12–20 person-days**, assuming one engineer and reuse of the pinned browser UI. This allows 3–5 days for versioned contracts, 4–7 for launcher/workspace and packaging groundwork, and 5–8 for the Notepad integration, verification, and rollback. The measured Python alternative adds an estimated 3–4 days to package and verify a second required runtime with the common launcher. These estimates exclude peer defect remediation, final license clearance, later Markdown/Notebook integration, and MG6 execution isolation. Re-estimate as each app's owners scope the work.

Rollback is to stop the suite, preserve any evidence and outputs still needed, and reopen the original hash-verified standalone artifacts. Keep them available throughout migration. Independent QA exercised standalone rollback with both services on Windows and WSL2 on `72fbad0`; save and shutdown were reverified on `d907123`. The standalone half carries forward on identical launcher and peer blobs. File hashes and in-editor display were checked separately; legacy editors can display normalized LF.
