# Unified Studio project instructions

Use the `studio-architect` primary agent and the `studio-phase` skill for gated project phases. Start from [the roadmap](docs/architecture.md), [the SysML model](model/unified-studio.sysml), and the active handoff. Use [the workflow](docs/opencode-workflow.md) for role ownership, model assignments, and phase evidence.

The project architect maintains the SysML model and phase decisions. Workers implement the assigned handoff. QA independently verifies behavior. The Auditor checks scope, model adherence, and gate evidence. Research candidates are proposals until the architect approves a scope change.

Use pinned source revisions and synthetic fixtures. Record the repository, candidate commit, requirement IDs, and outcomes with evidence. A failed, blocked, skipped, or unrun check retains that status. Resolve integration defects in the repository that owns the behavior. Keep the existing release paths available during migration.
