# SysML model and verification trace

[Unified Studio](unified-studio.sysml) is the textual SysML v2 project model. The Architect maintains part boundaries and requirement IDs. The Auditor compares each candidate against this model and the applicable work handoff. Changed requirements need a model diff or an explicit conformance finding.

| Requirement | Verification handoff | Planned evidence |
| --- | --- | --- |
| US-001 | [AG0](../docs/handoffs/ag0.md) | Local workspace scope, path denial, save and reopen |
| US-002 | [Cross-Studio](../docs/handoffs/cross-studio.md) | Pinned standalone launch, regression cases, rollback rehearsal |
| US-003 | [Cross-Studio](../docs/handoffs/cross-studio.md) | Failure, retry, replay, durable acknowledgment, duplicate prevention |
| US-004 | [Cross-Studio](../docs/handoffs/cross-studio.md) | Exact source, expected receiver language, and file round-trip |
| US-005 | [AG0](../docs/handoffs/ag0.md) | Inert opening, explicit execution and trust-boundary design |
| US-006 | [Workbench](../docs/handoffs/workbenches.md) | Delimited-file fixtures, view controls, formulas, charts and export |
| US-007 | [Workbench](../docs/handoffs/workbenches.md) | Parsed paths, source ranges, value inspection and malformed files |
| US-008 | [Cross-Studio](../docs/handoffs/cross-studio.md) | Windows/Linux and Chromium/Firefox evidence tied to exact revisions |

Use `node scripts/check-foundation.mjs` to check requirement trace coverage and relative links. Use a SysML v2 parser or modeler for syntax and semantic validation. Record the validator and version in the phase evidence. The trace lists verification intent until QA records actual results.

[OMG SysML 2.0 specification](https://www.omg.org/spec/SysML/2.0/About-SysML/)
