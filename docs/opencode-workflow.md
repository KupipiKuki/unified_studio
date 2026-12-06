# OpenCode workflow

The repo's default primary agent is `studio-architect`. OpenCode discovers five agent profiles, the `studio-phase` skill, and the `/studio-phase` command under `.opencode/`. The project uses OpenCode V2 configuration.

## Role assignments

| Role | Project agent | Default | Eligible alternatives |
| --- | --- | --- | --- |
| Architect | `studio-architect` | `openai/gpt-6.2-sol` | Another connected OpenAI Sol release |
| Auditor | `studio-auditor` | `opencode/deepseek-v4.1-flash-free` | DeepSeek V4.1 Flash or a connected Gemini model |
| Primary coder and preparer | `studio-coder` | `openai/gpt-6-luna` | Qwen 3.8 Flash or GLM 5.3 Flash |
| Secondary coder | `studio-secondary-coder` | `alibaba-token-plan/qwen3.8-flash` | An unused model from the coding pool |
| QA/QC | `studio-qaqc` | `opencode-go/minimax-m3.1-flash` | Tencent HY4 Flash, Mistral Large 4, or a coding model that did not contribute to the candidate |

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
