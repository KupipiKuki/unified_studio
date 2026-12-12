# MG6 explicit Notebook execution and resilience

**Status:** approved by the Architect on `phase/mg4-workbench-notebook`, based on the accepted MG5 gate `7b4e16a074184ab04c5034273ddfb271680ec652` (tree `65ea9b4f1a78e90b18cb6a20edd105b040427a6a`). This is the last requirement gate before release.

Requirements: US-005 (primary), US-001, US-004, US-008. US-002 is retained (the pinned app's own execution is unchanged); US-003 is retained (the transfer journal does not gate execution).

## Scope

- Explicit run only: execution starts from a per-run user action that names the saved notebook; nothing runs on open, save, transfer, attach, or restore. The suite's Run control reads the notebook's **saved** workspace bytes, and refuses a dirty notebook with the same save-first rule as MG5.
- Isolation from workspace authority: the execution worker receives only source text and returns only output and errors as data. It holds no suite session token, no workspace path, no path resolver, no journal access, and no peer messaging.
- Resource bounds: an enforced wall-clock timeout, output cap, input cap, and one concurrent run. Memory is measured and recorded where the platform exposes it, not claimed as enforced.
- Cancellation terminates the worker; it does not ask user code to cooperate.
- Recovery: a timeout, crash, or cancellation leaves the document and workspace bytes byte-identical, reports an honest failed or cancelled state, and allows a clean re-run.
- Representative file sizes: a notebook near the 2 MiB save cap runs; one over the cap is refused before execution with the exact cap message; a run producing large output is truncated and marked.

Out of scope: OS-level sandboxing or containers, a native Python runtime or installer (MG7), package installation beyond the pinned Pyodide runtime, background or scheduled execution, remote or multi-user execution, and changes to the pinned peer repos, `model/unified-studio.sysml`, `contracts/`, `prototypes/ag0/`, the accepted adapters, or the accepted batteries.

## Design

1. **Execution host.** The launcher adds a third loopback listener with a distinct origin and serves one document, `/exec.html`, plus `/exec.js`, from suite assets. Its CSP is `default-src 'none'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; connect-src https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; frame-ancestors <suite origin>`; `'wasm-unsafe-eval'` was added at implementation review because Pyodide's WebAssembly compilation fails without it (recorded amendment), and the suite CSP adds exactly the exec origin to its `frame-src`. The host sets no cookies and serves no workspace, session, journal, or API route. The suite embeds it only while a run is requested and removes it on completion, cancellation, or failure.
2. **Worker boundary.** `/exec.js` loads Pyodide inside a Web Worker served from the same host origin (not a `blob:` URL, which `script-src 'self'` rejects). The host posts source, a run id, and limits to the worker; the worker posts output chunks and a terminal message back. The worker never receives the suite session token, the workspace path, or a file handle, and the host never proxies a suite route. Cancellation is `worker.terminate()` plus host removal.
3. **Per-run capability.** The suite mints a single-use, short-lived run id and a random capability bound to the host origin; the host accepts one run per capability and rejects any message whose source is not the suite window or whose origin is not the suite origin. The capability grants submission only and is void after the run. There is no execution route on the peer origin, and the pinned app's own Run control stays the app's own.
4. **Limits.** Wall-clock 30 s enforced by the suite, which removes the host and reports `timed out`; output 1 MiB with an explicit `truncated: true`; source 256 KiB; one concurrent run. The values are recorded as enforced in the battery.
5. **Honest state.** The suite shows `running`, `completed`, `cancelled`, `timed out`, or `failed` with the worker's error text, and never claims success without output. Results are display-only and are not written into the notebook or any workspace file.
6. **Offline behavior is measured, not promised.** Pyodide comes from the pinned CDN as in the standalone app; a run with the CDN blocked fails honestly with the fetch error and leaves the document untouched. MG7 owns distribution and any offline story.

Recorded allowable deviations: browser sandbox plus a distinct origin and a terminated worker is the isolation boundary, not an OS sandbox; Pyodide's WASM heap is not hard-capped, so memory is measured where available; the CDN dependency is inherited from the pinned app.

## Deliverables

- `launcher/exec.ts` (or equivalent) plus `launcher/main.ts` wiring: execution-host serving, capability issuance and validation, run orchestration, cancellation, limits. No new peer-reachable route.
- `launcher/index.html`, `launcher/app.js`: an explicit Run control for the saved notebook, a run-state line, an output pane, and a Cancel control; existing workbench and transfer behavior unchanged.
- `scripts/package-mg3.mjs`: include the execution host assets; still no peer bytes.
- `scripts/check-mg6.mjs`: independent battery owned by the secondary coder.
- `README.md`: execution usage, boundary, limits, cancellation, failure behavior, offline behavior, and rollback.

## Acceptance evidence

| Check | Expected evidence |
| --- | --- |
| Explicit only | Opening, saving, transferring, attaching, and restoring never start a run or request the runtime; a run starts only from the explicit action; the peer origin exposes no execute route. |
| Isolation | The host and worker hold no session token, workspace path, or journal access; a hostile program cannot read workspace bytes, call `/api/v1/*`, reach the journal, or message the suite outside the capability; foreign origins and forged messages are rejected. |
| Bounds | Wall-clock, output, input, and concurrency limits are demonstrated with a run that exceeds each; output truncation is explicit. |
| Cancellation | A long or infinite loop is cancelled, the worker is terminated, and the suite reports `cancelled` with the document unchanged. |
| Recovery | A timeout or worker crash leaves document and workspace bytes byte-identical, reports an honest state, and a clean re-run succeeds. |
| File sizes | A near-cap notebook runs; an over-cap notebook is refused before execution with the exact cap message; large output is truncated and marked. |
| Offline | With the CDN blocked the run fails honestly and writes nothing. |
| Regression and platforms | MG3 57/5/3/0, MG4-Notepad 11/0/1, MG4-Markdown 12/0/1, MG4-Notebook 15/0/1, and MG5 15/0/1 unchanged; Windows and WSL2, Chromium and Firefox, every non-pass row retained. |

## Roles

Primary coder owns `launcher/`, the package change, and README. Secondary coder owns `scripts/check-mg6.mjs` in a separate worktree and must run it against a frozen head, not deliver a skeleton. Architect owns this handoff, the model trace, and the gate; QA and Auditor stay independent.

Freeze one candidate before QA and audit. Record failures, unavailable controls, and unrun checks. After this gate: MG7 release and rollback.