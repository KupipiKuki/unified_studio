---
name: studio-phase
description: Prepare, implement, verify, audit, or close a gated Unified Studio work phase in OpenCode using its handoff and SysML requirement trace.
---

Read [the workflow](../../../docs/opencode-workflow.md), [the model trace](../../../model/README.md), and the handoff named in the request. Use the matching role's responsibilities. A read-only review request stays a review.

1. The Architect establishes the candidate repository and base revision, requirement IDs, authorized scope, deliverables, acceptance checks, and rollback route. Resolve discrepancies between the handoff and model before implementation.
2. Confirm the assigned roles have distinct, available models. Delegate implementation to the primary coder and use the secondary coder for a defined contribution. Use separate paths or worktrees for concurrent edits. Consolidate the candidate before review and record its exact revision.
3. Send the frozen candidate and acceptance criteria to QA. Send the same candidate, scope, model trace, and QA evidence to the Auditor. Give each reviewer the material needed to reproduce their conclusions. Collect both reports against the same candidate.
4. If a fix changes the candidate, request verification on the new revision for the affected requirement and regression surface. Treat an unavailable role or uncovered required check as a blocker for that gate. The Architect records a gate decision and links the exact evidence in the phase record.

Use the existing linked remediation evidence for context. Preserve the distinction between an app's standalone gate and a suite-level gate.
