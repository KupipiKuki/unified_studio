# AG0 architecture decision handoff

**State** · AG0 architecture approved on 2026-12-06. See the [approved ADR](../adr/ag0-architecture.md) and [candidate-bound decision](ag0-prototype.md#architecture-gate-decision). MG1 implementation has not started.

**Requirements** · US-001, US-002, US-004, US-005, US-008.

**Inputs** · [Architecture](../architecture.md), [application pins and transfer fixtures](cross-studio.md), [SysML verification trace](../../model/README.md).

**Evidence** · [Baseline preparation record](ag0-baseline.md), [synthetic fixture corpus and procedures](ag0-fixtures.md).

**Next work** · [Disposable prototype and comparison handoff](ag0-prototype.md).

## Work

1. Confirm source pins and record the OS, browser, runtime, dependency access, and test commands. Capture cold and warm startup, memory, existing file round-trip fidelity, startup with network denied, and current transfer behavior. Use the same fixture corpus and conditions across candidates. Record blocked runs separately from failures.
2. Compare four candidates: the existing single-file workflow, a static modular shell, a Python-first loopback service, and a Node.js/TypeScript loopback service with an optional isolated Python worker. Record startup time, distribution and Windows portability, file access, data safety, execution isolation, offline behavior, and maintenance and rollback cost. Agree score weights and acceptable thresholds before scoring.
3. Build the minimal disposable integration prototype. Open the three pinned app views, send one synthetic document, reopen it, save a known fixture inside an approved workspace, and shut down. Compare the resulting bytes and record failed save, lost acknowledgment, and restart behavior. Exercise the cross-Studio controls on unchanged peers through their real UI.
4. Draft the decision record with the measured tradeoffs, selected architecture and workbench interface, trust boundaries, licensing and packaging implications, rollback procedure, and estimated migration effort. Record which claims remain future gate work.

## Exit criteria

- A pinned baseline and reproducible prototype result, including Windows and Linux results or a stated blocker with impact.
- An ADR with the alternatives, scores, selected architecture, and implementation boundaries.
- Evidence for local-only defaults, explicit workspace scope, versioned contracts, and separate Notebook execution control. Include a written rollback that preserves the original files and standalone release path.
- Assigned disposition for XS-01 through XS-03. Carry existing failures into follow-on handoffs with their observed outcomes and dependencies. Keep a release claim open while required evidence is blocked.
- QA records behavioral evidence. The Auditor records scope and SysML conformance. The Architect records the AG0 decision with the exact reviewed candidate and evidence.
