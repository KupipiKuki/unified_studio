# AG0 architecture decision — draft

**Status:** Open. No architecture is selected and MG1 has not started. The [AG0 handoff](../handoffs/ag0-prototype.md) records the frozen revision, requirements, and review dispositions. This draft is an architecture comparison, not a release decision.

## Alternatives and evidence

| Alternative | What the comparison has shown | Decision evidence still needed |
| --- | --- | --- |
| Existing single-file workflow | Exact standalone apps run when connected, and this is the rollback path. All three pinned apps failed readiness without their CDN dependencies. | No common approved-workspace service was observed. Keep the pinned transfer defects and unsupported operations visible. |
| Static modular shell | The shell reopens synthetic transfers in browser storage and downloads exact bytes. Its measured navigation and RSS were within budget on the first frozen revision. | It cannot claim a verified common workspace write with the implemented download path. Pinned peer assets were not packaged for offline operation. |
| Python-first loopback | Demonstrated approved-workspace save/reopen and the prototype interruption cases. The corrected revision met peer navigation and idle RSS budgets. | Independently retest the contract, workspace, and restart defects found on the first frozen revision. |
| Node.js/TypeScript loopback | Demonstrated workspace and transfer behavior; the corrected revision met peer navigation and idle RSS budgets. Launcher readiness was faster than Python in all four measured platform/browser combinations. | Independently retest shared API corrections. The optional Python worker and production TypeScript integration have not been exercised. |

Use the [adopted weights and thresholds](../handoffs/ag0-prototype.md#acceptance-and-evidence) and [measured startup and RSS comparison](../handoffs/ag0-prototype.md#comparison-measurement-preparation). Keep incomplete categories unscored and report mandatory checks separately. No combined scores are recorded while independent retest and packaging evidence are outstanding.

## Proposed interface and trust boundaries

The suite shell owns the workspace selection and calls versioned workspace and transfer operations. A selected local service, if any, is responsible for workspace containment and successful persistence before it acknowledges a write. Pinned legacy views share a separate origin for their existing transfer controls. That origin has no workspace API authority. Compatibility adapters and production document, workspace, transfer, error, and capability contracts belong to MG1 after AG0 selection.

Opening, previewing, or transferring a Notebook displays its cells as data. A future **Run** action would explicitly identify the notebook or selected cells and submit source to a separate execution worker. The worker should receive only the execution input and a dedicated scratch area; it should not inherit workspace handles, the service session token, or access to the approved workspace. Results return as data for the shell to display. Process separation alone does not establish isolation. MG6 must verify the platform controls, resource limits, cancellation, and failure recovery. The AG0 prototype only demonstrates inert handling and no enabled execution path.

## Packaging, migration, and rollback

The unchanged peer blobs require CDN assets even when served from loopback. An [offline replay experiment](../handoffs/ag0-prototype.md#offline-dependency-feasibility) reached editor readiness using captured local response bytes in all twelve checks; it did not exercise a distributable bundle or assets loaded later. An offline candidate needs a packaging test with locally pinned assets and recorded provenance and notices. The peers contain GPL v3 license text and ISC package metadata; resolve the applicable terms and required notices before distribution. Native Linux packaging, Windows install portability, and a green hosted Linux workflow are separate evidence from the current WSL2 and Windows test runs.

After a decision, estimate migration by workbench and gate: contract work first, then the Notepad pilot, followed by Markdown and Notebook. Quantify the launcher/service, packaging, peer-compatibility, and rollback work once the chosen option and owners are known. No effort estimate is approved in this draft.

Rollback is to stop the suite, preserve any evidence and scratch outputs still needed, and reopen the original hash-verified standalone artifacts. Keep them available throughout migration. The first independent rollback confirmed Windows/Node launch and reopen; it did not establish CRLF editor-display fidelity or WSL2/Python rollback.
