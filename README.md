# Unified Studio

Unified Studio is the integration project for five local-first workbenches. It owns the launcher, shared document and workspace contracts, cross-Studio verification, and the two new workbenches. The existing editor repositories remain the source for their standalone applications.

| Workbench | Responsibility |
| --- | --- |
| [Notepad Studio](https://github.com/KupipiKuki/notepad_studio) | Text editing, search, diff, and macros |
| [Markdown Studio](https://github.com/KupipiKuki/markdown_studio) | Markdown editing and preview |
| [Notebook Studio](https://github.com/KupipiKuki/notebook_studio) | Polyglot notebook editing and controlled execution |
| CSV Studio | Delimited-file editing, filtering, sorting, charts, and calculations |
| Structured Studio | Source-linked tree and variable inspection for JSON, XML, and HTML |

AG0 selected a browser workbench shell with a Node.js/TypeScript loopback service. The [approved architecture decision](docs/adr/ag0-architecture.md) records the prototype comparison and release limits. MG1 shared contracts are the next migration phase.

## Start here

- [Architecture and roadmap](docs/architecture.md)
- [AG0 work handoff](docs/handoffs/ag0.md)
- [Cross-Studio verification handoff](docs/handoffs/cross-studio.md)
- [CSV and Structured Studio handoffs](docs/handoffs/workbenches.md)
- [Additional workbench research](docs/workbench-research.md)
- [SysML model and verification trace](model/README.md)
- [OpenCode workflow and model setup](docs/opencode-workflow.md)

Run `node scripts/check-foundation.mjs` to check local documentation links and the model-to-handoff trace.
