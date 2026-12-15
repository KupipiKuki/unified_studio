# OpenCode workflow

The repo's default primary agent is `studio-architect`. OpenCode discovers five agent profiles, the `studio-phase` skill, and the `/studio-phase` command under `.opencode/`. The project uses OpenCode V2 configuration.

## Role assignments

| Role | Project agent | Default | Eligible alternatives |
| --- | --- | --- | --- |
| Architect | `studio-architect` | `openai/gpt-6.2-sol` | Another connected OpenAI Sol release |
| Auditor | `studio-auditor` | Vibe bridge `scripts/mistral-audit.ps1` with alias `mistral-large-4-0` (the `mistral/*` API is depleted) | Another connected Mistral model with quota |
| Primary coder and preparer | `studio-coder` | `opencode/glm-5.3-flash` (OpenCode credit path) or the Vibe CLI adapter `scripts/vibe-coder.ps1` with alias `zai-glm-5-3-flash` | GLM 5.3 Flash through another provider that has quota |
| Secondary coder | `studio-secondary-coder` | `opencode-go/qwen3.8-flash` | An unused model from the coding pool |
| QA/QC | `studio-qaqc` | `openai/gpt-6-luna` | A coding model that did not contribute to the candidate |

The assignment above reflects the 2026-12-13 credit-based run, revised on 2026-12-15: the OpenCode subscription quota was exhausted while credits remained, so the coder role moved to the `opencode/` credit model and the secondary coder to `opencode-go/`; QA/QC now runs `openai/gpt-6-luna` from the OpenAI provider route rather than `opencode/gpt-6-luna`. The Vibe bridge in `scripts/mistral-audit.ps1` drives `ncm-mistral` with the Vibe alias `mistral-large-4-0`, requires a clean checkout, and writes its receipt and scope check outside the repository.

The Mistral API was depleted later on 2026-12-13 while the Vibe CLI subscription still held quota, so the `mistral/*` OpenCode provider is no longer an option for review or coding work. The Auditor therefore runs through the read-only NCM Vibe bridge, which keeps its receipt and scope check outside the repository; the `mistral/mistral-large-4` entry stays in `opencode.json` as the recorded assignment but cannot dispatch until the API is restored. Use one path per review and record which produced the verdict. The primary coder therefore has two quota-backed paths: the OpenCode credit entry in `opencode.json`, and the write-capable `scripts/vibe-coder.ps1` adapter that runs a headless Vibe session on the Mistral-hosted GLM 5.3 Flash alias `zai-glm-5-3-flash`. The adapter keeps the bridge's read-only guarantees on the write side: it refuses a dirty checkout, requires the prompt file and evidence directory to stay outside the repository, enforces a path allowlist against per-file `git status --porcelain -uall` output, verifies the observed model alias and `finished` outcome, and fails closed on a violation or an empty change set. The adapter never edits files itself, so the recorded model and the changed paths come from the same run. Record which path produced each candidate.

```powershell
# Auditor through the bridge (brief is a Markdown file outside the checkout):
powershell -NoProfile -File scripts/mistral-audit.ps1 -PromptFile C:\path\to\audit-brief.md

# Primary coder through the quota-backed Vibe adapter (clean checkout, scoped paths):
powershell -NoProfile -File scripts/vibe-coder.ps1 -Repo C:\path\to\worktree `
    -PromptFile C:\path\to\coder-brief.md -AllowPath 'src/**','docs/**' `
    -EvidenceDir C:\path\to\evidence
```

The shared `mistral-cli` user-level skill documents the full Vibe contract: model ids and aliases, thinking levels, headless limits, tool gating, approval policy, export evidence, resume, and Windows/WSL invocation. The two scripts above are the project's tested adapters; the skill is the general reference for other tasks.


The Architect owns technical direction, phase reviews, and the SysML project model. The Auditor owns the scope and model conformance review. The coders own the implementation handoff. QA owns independent behavioral evidence. Use distinct model families for independent roles, even if multiple providers package the same model. Record the actual provider/model in the evidence. Catalog visibility can vary by connection and entitlement. Use `/models` to resolve an eligible alternative and change the affected entry in `opencode.json` for your run.

## Start a phase

1. Open the checkout in OpenCode. Run `pwsh -File scripts/check-opencode.ps1` to confirm that the configured model IDs are in the active catalog. On Windows, pass `-OpenCode <path to opencode-cli.exe>` if the npm CLI on PATH is V1 and the Desktop app has bundled V2.
2. Select `studio-architect` if resuming a session with another primary agent. For the first planning run, enter:

   ```text
   /studio-phase Assess AG0 readiness from docs/handoffs/ag0.md and report the baseline and prototype evidence still needed.
   ```

3. For an authorized implementation phase, give the same command the handoff path and requested outcome. The Architect assigns work, freezes the candidate, collects QA and audit, and records the resulting gate decision. Workbench research candidates require an explicit scope decision before implementation.
4. Use the OpenCode version that matches your project session environment. A V1 npm CLI can fail to open a V2 session database. The Desktop-bundled V2 CLI can inspect the matching profile. [OpenCode CLI database issue](https://github.com/anomalyco/opencode/issues/61106)

## Phase record

Keep the record with the applicable handoff or link its evidence location. Include the phase and candidate revision, scoped repositories and paths, requirement IDs, role/model assignments, and model revision. For each check capture the fixture, environment, command or UI action, expected and actual outcome, status, and evidence link. Preserve failures, blocked checks, and unrun checks in the record. Include QA verdict, audit recommendation, Architect decision, and any follow-up owner. If the candidate changes, bind subsequent verdicts to the new revision.

[OpenCode agents](https://opencode.ai/docs/agents/) · [Skills](https://opencode.ai/docs/skills/) · [Commands](https://opencode.ai/docs/commands/) · [Models](https://opencode.ai/docs/models/)
