# Unified Studio

Unified Studio is the integration project for five local-first workbenches. It owns the launcher, shared document and workspace contracts, cross-Studio verification, and the two new workbenches. The existing editor repositories remain the source for their standalone applications.

| Workbench | Responsibility |
| --- | --- |
| [Notepad Studio](https://github.com/KupipiKuki/notepad_studio) | Text editing, search, diff, and macros |
| [Markdown Studio](https://github.com/KupipiKuki/markdown_studio) | Markdown editing and preview |
| [Notebook Studio](https://github.com/KupipiKuki/notebook_studio) | Polyglot notebook editing and controlled execution |
| CSV Studio | Delimited-file editing, filtering, sorting, charts, and calculations |
| Structured Studio | Source-linked tree and variable inspection for JSON, XML, and HTML |

AG0 selected a browser workbench shell with a Node.js/TypeScript loopback service. The [approved architecture decision](docs/adr/ag0-architecture.md) records the prototype comparison and release limits.

## Start here

- [Architecture and roadmap](docs/architecture.md)
- [AG0 work handoff](docs/handoffs/ag0.md)
- [Cross-Studio verification handoff](docs/handoffs/cross-studio.md)
- [CSV and Structured Studio handoffs](docs/handoffs/workbenches.md)
- [Additional workbench research](docs/workbench-research.md)
- [SysML model and verification trace](model/README.md)
- [OpenCode workflow and model setup](docs/opencode-workflow.md)

Run `node scripts/check-foundation.mjs` to check local documentation links and the model-to-handoff trace.

## MG3 launcher (Node.js 24)

Run `node launcher/main.ts --peer-root C:\Git [--workspace C:\path\to\approved-directory] [--close-on-stdin-end]`. `--help` prints usage without starting listeners. The peer Git checkouts must contain each exact pinned commit/blob; their current `HEAD` may differ. Workspace authority is absent unless an existing ordinary directory is explicitly supplied. Readiness on stdout is JSON containing `origin` and `peerOrigin` (no session token). Open the `origin` in a browser; the shell's buttons use the authorized read/save service and peer links open the pinned standalone pages on a separate loopback origin. Normal interactive use exits on Ctrl+C/SIGTERM; `--close-on-stdin-end` additionally exits gracefully when stdin reaches EOF, for supervised launchers and verification.

`node scripts/package-mg3.mjs C:\new\output\directory` creates a package of allowlisted suite runtime and contract files only. It does not bundle the three peer repositories or CDN assets. Supply the matching pinned checkouts separately with `--peer-root`. Rollback is to stop the launcher (Ctrl+C), leave workspace contents in place, and open the unchanged standalone application from its pinned checkout; verify the original peer blob hashes in Git. New-file mode sends `If-None-Match: *`; the save API rejects an existing target and atomically installs a missing file without clobbering a concurrent creation. Direct API saves without that precondition can update an approved ordinary file. New files require an existing parent; replacement uses a same-directory temporary file and atomic rename. Reads and writes reject linked paths, non-regular targets, and hard-linked files, but this is not comprehensive TOCTOU isolation: the service trusts the local filesystem namespace and cannot prevent another process with the same OS-user authority from racing filesystem changes. It also cannot protect against a hostile filesystem or make atomicity guarantees on every filesystem. Workspace files are capped at 32 MiB and JSON requests at 2 MiB. Reopening infers file metadata from its bytes and path; metadata not encoded in the file is not reconstructed. The browser preserves unchanged source bytes, retains uniform CRLF on edits, and disables edits for binary or mixed/bare-CR text. Keep ordinary backups for valuable data.
