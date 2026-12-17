# Unified Studio architecture and roadmap

**Status** · [AG0](adr/ag0-architecture.md) approved. [MG1 shared contracts](handoffs/mg1.md#gate-decision) accepted. MG2 accepted for [Notepad](handoffs/mg2.md#notepad-pilot-gate-decision), [Markdown](handoffs/mg2.md#markdown-gate-decision), and [Notebook](handoffs/mg2.md#notebook-gate-decision). [MG3](handoffs/mg3.md#gate-evidence) accepted. [MG4](handoffs/mg4.md#gate-evidence) accepted for [Notepad](handoffs/mg4.md#gate-evidence), the [Markdown increment](handoffs/mg4-markdown.md#gate-evidence), and the [Notebook increment](handoffs/mg4-notebook.md#gate-evidence), closing workbench integration. [MG5 shared workspace and transfers](handoffs/mg5.md#gate-evidence) accepted; [MG6 execution and resilience](handoffs/mg6.md#gate-evidence) accepted; [MG7 release and rollback](handoffs/mg7.md#gate-evidence) accepted as a documented private setup at version `0.1.0`, closing the migration. The three legacy peers remain separate GPLv3 projects and are not distributed with the suite. [Release 0.2.0](handoffs/release-0.2.0.md#gate-evidence) is accepted on the verified release candidate at version `0.2.0` (annotated tag `v0.2.0`) and supersedes the release record at `docs/release.md` for the delivered CSV Studio and Structured Studio increments.

## Repository boundaries

This repository owns the suite launcher, integration adapters, contracts and shared services selected at AG0, multi-app verification, CSV Studio, and Structured Studio. Each existing Studio keeps its source, standalone releases, remediation evidence, and app-specific tests in its own repository. Integrate by pinned revision and an explicit adapter. Check the upstream license and required notices before importing code or distributing app artifacts.

The [SysML v2 model](../model/unified-studio.sysml) defines suite elements and requirement IDs. The [verification trace](../model/README.md) maps each requirement to its handoff and planned acceptance evidence. The model describes intended architecture and requirements. Evidence records establish which claims have been verified.

## Architecture decision under AG0

AG0 selected a local browser shell with a Node.js/TypeScript loopback service and an optional, separate Python execution worker disabled by default. The [AG0 decision](adr/ag0-architecture.md) compares this choice with the single-file workflow, a static modular shell, and a Python-first service. The [AG0 phase record](handoffs/ag0-prototype.md#architecture-gate-decision) identifies the exact candidate, acceptance evidence, and limits.

The launcher should route files by declared workbench capabilities and offer a user override for ambiguous files. Where a local service is selected, it owns workspace access, recoverable saves, and durable transfer state. A workbench owns its parser, editing model, and UI. Existing localStorage and BroadcastChannel behavior is a transitional compatibility surface. Execution remains a separately verified boundary for Notebook. The two new workbenches analyze input as data.

The shared contract must preserve source bytes or declared encoding and line endings, document identity, format/language, revision, and dirty state. A successful save or transfer status requires the corresponding durable write. Recovery and replay must cover interruption between receipt, write, and receipt acknowledgment. Route new work through the [cross-Studio verification handoff](handoffs/cross-studio.md).

## Migration gates

| Gate | Scope | Exit evidence |
| --- | --- | --- |
| AG0 | Architecture decision | Reproduced baselines, comparable prototype evidence, approved ADR, trust model, and rollback path |
| [MG1](handoffs/mg1.md) | Shared contracts | Versioned document, workspace, transfer, error, and capability contracts with fixtures across the three legacy apps |
| [MG2](handoffs/mg2.md) | Modular extraction | Pinned legacy behavior and standalone parity before and after extracting modules |
| [MG3](handoffs/mg3.md) | Launcher and chosen service | Startup/shutdown, local workspace access, permissions and origin checks, packaging and offline behavior measured |
| [MG4](handoffs/mg4.md#gate-evidence) | Workbench integration | One workbench at a time with known fallback and behavior parity evidence; Notepad pilot, Markdown, and Notebook accepted |
| [MG5](handoffs/mg5.md) | Shared workspace and transfers | Recoverable writes, durable acknowledgments, duplicate prevention, conflict handling, and legacy interoperability |
| [MG6](handoffs/mg6.md) | Execution and resilience | Notebook isolation, cancellation and resource bounds, recovery, and representative file-size tests |
| [MG7](handoffs/mg7.md) | Release and rollback | Packaged install or documented setup, upgrade and rollback rehearsal, release test evidence |

Start legacy integration with Notepad as the pilot. Proceed to Markdown and then Notebook after each preceding integration gate is met. CSV and Structured workbench prototypes can use synthetic fixtures while the shared contracts are being defined, with integration decisions tied to the architecture. Additional workbenches remain research candidates.

## Post-migration roadmap

All modeled gates are accepted and the migration is closed at the MG7 release record. The post-MG7 remediation branch reconciles the independent audit and changes no product behavior. The following items are explicitly **not** delivered and carry an owner and a next decision point:

| Item | Status | Owner | Next decision point |
| --- | --- | --- | --- |
| CSV Studio (US-006) | Increments 1-5 accepted 2026-12-13, 2026-12-14, and 2026-12-16: standalone workbench with raw-text inspection, filtering, stable sorting, explicit all/visible export, exact-decimal column summaries, calculated columns, and bar and line charts, now wired into the launcher shell with shared open/save/save-as persistence and the unchanged standalone page as rollback ([increment 1](handoffs/csv-data-foundation.md#gate-evidence), [increment 2](handoffs/csv-calculations-charts.md#gate-evidence), [increment 3](handoffs/csv-launcher-integration.md#gate-evidence)), plus transfers as a source and target through the existing MG5 Transfer pane ([increment 4](handoffs/csv-transfers.md#gate-evidence)), and closing CSV execution as not offered (data-only; Notebook remains the only execution host) plus opt-in last-workspace reopening through a user-scoped pointer with explicit `--remember-workspace`/`--reopen-last-workspace` flags and fail-closed validation ([increment 5](handoffs/csv-last-workspace.md#gate-evidence)) | Architect | Next increment or release gate |
| Structured Studio (US-007) | Increments 1-10 accepted 2026-12-14, 2026-12-15, and 2026-12-16: incremental read-only JSON, XML, and inert HTML inspection sharing the tree, verbatim source, typed inspector, and filterable variables views ([increment 1](handoffs/structured-json-inspection.md#gate-evidence), [increment 2](handoffs/structured-xml-inspection.md#gate-evidence), [increment 3](handoffs/structured-html-inspection.md#gate-evidence)), launcher integration as a read-only pane ([increment 4](handoffs/structured-launcher-integration.md#gate-evidence)), source-text editing with exact-byte launcher persistence (Open/Save/Save As/New) ([increment 5](handoffs/structured-editing.md#gate-evidence)), transfers as a source and target through the existing MG5 Transfer pane ([increment 6](handoffs/structured-transfers.md#gate-evidence)), and JSON-only tree editing through lossless source splices ([increment 7](handoffs/structured-json-tree-edit.md#gate-evidence)), and XML-only tree editing through lossless source splices (add/remove attributes, rename element/attribute names, set attribute/text/CDATA/comment/processing-instruction values, and remove empty/leaf nodes) ([increment 8](handoffs/structured-xml-tree-edit.md#gate-evidence)), and HTML-only tree editing through lossless source splices (set attribute/text/comment/raw-text values, rename element/attribute names, add/remove attributes, remove zero-child/void nodes) ([increment 9](handoffs/structured-html-tree-edit.md#gate-evidence)), and explicit canonical JSON/XML/HTML serializers and pretty-printers ([increment 10](handoffs/structured-serializers.md#gate-evidence)); execution remains planned | Architect | Next increment or release gate |
| XS-01 Notebook hosted Linux historical-ref workflow | Open; reproduced in [the AG0 baseline](../docs/handoffs/ag0-baseline.md) and tracked in [the cross-Studio findings](handoffs/cross-studio.md#findings-and-acceptance) | Notebook Studio maintainers | Peer repository gate |
| XS-02 bidirectional HTML editor-mode mismatch | Open; peer-owned | Notebook and Notepad Studio maintainers | Peer repository gate |
| XS-03 premature acknowledgment after a failed write | Open; peer-owned | Notebook Studio maintainers | Peer repository gate |
| `.ipynb` save-back | Out of scope; `.nb` envelope only | Notebook Studio maintainers | Peer repository decision |
| Public distribution and licensing | Out of scope; private, unlicensed setup | Architect | Before any public release |
| Installer, auto-update, offline assets/execution, heap cap | Undelivered; constraints recorded in [the release record](release.md#limitations) | Architect | After the distribution decision |

The suite does not own peer defects. Resolve XS-01 through XS-03 in the peer repository that owns the behavior, then re-pin and re-verify. Carried suite limitations (active-tab dirty scope, document-parent fsync, browser-scoped execution, filesystem hard links) are recorded in the [release record](release.md#limitations).

This plan carries forward the architecture addendum in the [Notebook Studio remediation plan](https://github.com/KupipiKuki/notebook_studio/blob/c5b76606cab0744fb2116a77a10fe8ae6b855b45/notebook_studio_remediation_plan.md) and the [Notepad Studio remediation plan](https://github.com/KupipiKuki/notepad_studio/blob/f9e0dedc13b3902e617e8df8307acccbfcc91a49/notepad_studio_remediation_plan.md). Standalone remediation gates stay with their originating projects.
