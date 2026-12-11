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

`node scripts/package-mg3.mjs C:\new\output\directory` creates a package of allowlisted suite runtime, shell, contract, and MG4 adapter files only. It does not bundle the three peer repositories or CDN assets. Supply the matching pinned checkouts separately with `--peer-root`. Rollback is to stop the launcher (Ctrl+C), leave workspace contents in place, and open the unchanged standalone application from its pinned checkout; verify the original peer blob hashes in Git. New-file mode sends `If-None-Match: *`; the save API rejects an existing target and atomically installs a missing file without clobbering a concurrent creation. Direct API saves without that precondition can update an approved ordinary file. New files require an existing parent; replacement uses a same-directory temporary file and atomic rename. Reads and writes reject linked paths, non-regular targets, and hard-linked files, but this is not comprehensive TOCTOU isolation: the service trusts the local filesystem namespace and cannot prevent another process with the same OS-user authority from racing filesystem changes. It also cannot protect against a hostile filesystem or make atomicity guarantees on every filesystem. Workspace files are capped at 32 MiB and JSON requests at 2 MiB. Reopening infers file metadata from its bytes and path; metadata not encoded in the file is not reconstructed. The browser preserves unchanged source bytes, retains uniform CRLF on edits, and disables edits for binary or mixed/bare-CR text. Keep ordinary backups for valuable data.

## MG4 Notepad workbench (pilot)

With an approved workspace, the shell's **Notepad workbench** pane embeds the pinned Notepad app in a frame served by the peer origin. The launcher derives `GET /notepad-workbench.html` deterministically from the pinned standalone blob by inserting exactly one same-origin reference to `/studio-workbench-adapter.js` before the application script (recorded in `adapters/notepad/workbench-derivation.json` and re-verified every start); `GET /notepad.html` stays byte-exact as the rollback. The adapter carries no session token and no workspace authority: it installs synthetic open/save pickers so the pinned app's own decode, BOM, size-guard, tab, and dirty-state logic run, and it bridges Open/Save requests to the shell with `postMessage`. Both sides pin the exact peer/suite origin and the exact source window; the suite never posts its token to the peer origin, and all reads/saves go through `POST /api/v1/read` / `POST /api/v1/save` with the shell's own session.

Usage: enter a workspace-relative path, click **Attach workbench**, then **Open** (reads the path through the service; the app re-decodes the bytes itself), **New file (create-only)** (an empty workspace-linked tab whose first save sends `If-None-Match: *` and reports `conflict` instead of overwriting), **Save** (the app writes through its retained handle; the bridge confirms only after the service persists), and **Save As** (writes the chrome path as a new target and rebinds the tab). The status line shows the app-reported dirty state and every bridge outcome. The frame deliberately has no `sandbox` attribute — a sandboxed opaque origin would defeat the exact origin/source validation this bridge requires — while isolation comes from the distinct loopback peer origin, the absence of any token there, and no API routes on that origin (the workbench cannot call the workspace API even given a token).

Fallback and rollback: if the adapter handshake times out or a save is denied, the shell reports it, keeps the document in the workbench, and never claims success; **Open standalone** links to the unchanged pinned page at `/notepad.html`, which remains the rollback path (stop the launcher and open the pinned checkout as before). The derived page inherits the pinned app's CDN dependencies, so the MG3 offline limitation applies: offline, the frame's editor assets may not load and the bridge will not complete. Save requests pass through the 2 MiB JSON request cap (base64/text framing), so very large documents may be rejected at save time with the document kept intact in the app.
