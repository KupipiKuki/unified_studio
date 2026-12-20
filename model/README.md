# SysML model and verification trace

[Unified Studio](unified-studio.sysml) is the textual SysML v2 project model. The Architect maintains part boundaries and requirement IDs. The Auditor compares each candidate against this model and the applicable work handoff. Changed requirements need a model diff or an explicit conformance finding.

| Requirement | Verification handoff | Planned evidence |
| --- | --- | --- |
| US-001 | [AG0](../docs/handoffs/ag0.md) | Local workspace scope, path denial, save and reopen |
| US-002 | [Cross-Studio](../docs/handoffs/cross-studio.md) | Pinned standalone launch, regression cases, rollback rehearsal |
| US-003 | [MG5](../docs/handoffs/mg5.md) | Durable journal, receipt after write, retry and replay without duplicate insertion, conflict handling |
| US-004 | [Cross-Studio](../docs/handoffs/cross-studio.md) | Exact source, expected receiver language, and file round-trip |
| US-005 | [AG0](../docs/handoffs/ag0.md) | Inert opening, explicit execution and trust-boundary design |
| US-006 | [Workbench](../docs/handoffs/workbenches.md) | Delimited-file fixtures, view controls, formulas, charts, explicit export, and local Frictionless Table Schema validation |
| US-007 | [Workbench](../docs/handoffs/workbenches.md) | Parsed paths, source ranges, value inspection, malformed files, inert HTML, and local JSON/XML Schema validation |
| US-008 | [Cross-Studio](../docs/handoffs/cross-studio.md) | Windows/Linux and Chromium/Firefox evidence tied to exact revisions |

Active release wording: Structured Studio execution is closed as data-only (not offered), matching CSV Studio; Notebook remains the only execution host under US-005. Local JSON Schema, XML Schema (XSD), and Frictionless Table Schema validation inspection are delivered read-only capabilities; HTML stays inert and is never rendered or executed, and remote schema resolution/entity expansion remain unsupported. Release 0.4.1 (2026-12-20) adds the Apache-2.0 source license (LICENSE/NOTICE) and GitHub publication decision while carrying the 0.4.0 product increments unchanged; `package.json` keeps `"private": true` to prevent npm publication.

Use `node scripts/check-foundation.mjs` to check requirement trace coverage and relative links. Use a SysML v2 parser or modeler for syntax and semantic validation. Record the validator and version in the phase evidence. The trace lists verification intent until QA records actual results.

The table identifies each requirement's primary verification handoff. [AG0](../docs/handoffs/ag0.md) also uses US-002, US-004, and US-008 for the architecture comparison; the primary Cross-Studio checks still govern their release claims. US-005 requires evidence of inert opening and a proposed execution boundary at AG0. The [roadmap](../docs/architecture.md#migration-gates) assigns runtime isolation, cancellation, and resource-limit verification to MG6. AG0's transfer interruption probes inform the design without closing US-003.

[OMG SysML 2.0 specification](https://www.omg.org/spec/SysML/2.0/About-SysML/)

## MG1 contract verification

[MG1](../docs/handoffs/mg1.md) covers the contract aspects of US-001 (approved workspace reference and relative path), US-002 (pinned legacy fixtures), US-003 (transfer states and receipt shape), US-004 (document bytes and metadata), US-005 (Notebook data without execution authority), and US-008 (platform and revision evidence). The shared error and capability contracts describe validation and negotiation under these requirements; they grant no access. MG5 owns persistence across restarts, duplicate prevention, cross-record retry conflicts, and enforcement that receipts follow durable writes. Reproducible contract validation does not close later filesystem, compatibility, isolation, or release checks.

## MG2 extraction verification

[MG2](../docs/handoffs/mg2.md) compares pinned Notepad, Markdown, and Notebook with their extracted forms for the app-specific aspects of US-002, US-004, and US-008. Notebook also covers [US-005 inert opening](../docs/handoffs/mg2.md#notebook-audit-addendum), with execution isolation remaining at MG6. Each app retains its existing release path. MG2 does not close the full suite requirements, cross-Studio transfer findings, runtime integration, or release verification.

## MG3 launcher and workspace verification

[MG3](../docs/handoffs/mg3.md) verifies local workspace authority and origin separation (US-001), launch and rollback (US-002), file byte fidelity (US-004), data-only handling of Notebook source (US-005), and revision-bound platform evidence (US-008). Legacy adapters, durable transfer behavior, execution isolation, and distribution retain their later gates.

## MG4 workbench integration verification

[MG4](../docs/handoffs/mg4.md) integrates the pinned Notepad workbench into the suite shell for the adapter aspects of US-002, US-004, and US-008, with US-001 authority and the US-005 boundaries retained. It covers opening by workspace-relative path, saving through the MG3 service, parity with the pinned standalone page, and the standalone fallback. The [Markdown increment](../docs/handoffs/mg4-markdown.md#gate-evidence) adds the second workbench on the same authority and fidelity terms, serving the pinned `/markdown.html` byte-exact and a derived `/markdown-workbench.html`, and is accepted. The [Notebook increment](../docs/handoffs/mg4-notebook.md#gate-evidence) adds the third and final workbench on the same terms, serving the pinned `/notebook.html` byte-exact and a derived `/notebook-workbench.html`, and is accepted. MG4 is closed; cross-workbench transfer and durable acknowledgment (US-003, US-004 durability), execution isolation (the US-005 execution boundary), and distribution remain with MG5, MG6, and release.

## MG5 durable transfer verification

[MG5](../docs/handoffs/mg5.md#gate-evidence) accepted US-003 for the suite: a workspace-scoped journal with pending, committed, and failed states, a receipt issued only after the document write is durable, deterministic recovery of a pending record after restart, `transferId` idempotency so a replay never inserts twice, and create-only conflict handling. It covers the document-level transfer aspects of US-004 across all six ordered workbench pairs and keeps US-001 path authority, US-002 standalone paths, and the US-005 data-only boundary; the accepted adapters, manifests, and batteries are unchanged, and transfers carry saved bytes through the adapters' existing open command. Cell-level legacy bus behavior and the XS-01/XS-02/XS-03 findings stay with the peer repositories; execution isolation and distribution remain with MG6 and release.

## MG6 execution verification

[MG6](../docs/handoffs/mg6.md#gate-evidence) is accepted for the explicit-execution and isolation aspects of US-005 and the revision-bound evidence of US-008: a saved notebook runs only from an explicit action, in a separately served execution host with a distinct origin and a terminated worker that holds no session token, workspace path, or journal access; wall-clock, output, input, and concurrency bounds are enforced; cancellation, timeout, crash, offline failure, and representative file sizes are recorded. US-001 authority and US-004 document fidelity are retained, and the pinned app's own execution stays unchanged. Distribution, installation, and the offline story remain with release.

## MG7 release verification

[MG7](../docs/handoffs/mg7.md#gate-evidence) is accepted for the release aspects of US-002 and US-008: a documented private setup with a versioned release manifest, peer pin verification before launch, a reproducible package without peer or CDN bytes, and an upgrade/rollback rehearsal that preserves workspace bytes, journal state, and the standalone pages. It records the three GPLv3 peer licenses and that neither peer bytes nor Pyodide are distributed, and it retains every prior gate's evidence. All modeled gates are now accepted; the release is version `0.1.0`, a documented private setup rather than a public distribution.
