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
## Gate evidence

**Decision: accepted** on candidate commit `c3e1ff583acfd6b2d9c1209bd32c2694d92dcd60` (tree `25934dfb5792046fefb12fa8b10947509226ed52`) on `phase/mg4-workbench-notebook`, based on the accepted MG5 gate `7b4e16a074184ab04c5034273ddfb271680ec652` (tree `65ea9b4f1a78e90b18cb6a20edd105b040427a6a`). The MG6 product candidate is `9fbb4840050196fc684ccb368276d8729d5befd3`; every later commit touched only `scripts/check-mg6.mjs`. `model/unified-studio.sysml` and `contracts/` were not modified, and the pinned peers stay at their accepted revisions.

### Frozen verification

`scripts/check-mg6.mjs` (43,419 bytes, SHA-256 `1b649e874bc223c1a57eaa387c99c4373db6b85aea88914c5f5a19067bdfd10b`) ran against the frozen commit:

| Run | Result | Report SHA-256 |
| --- | --- | --- |
| Windows, fresh evidence directory | 14 pass / 0 fail / 1 unrun, exit 0 | `5f145dda3f58b5e92386e510be2028b50e7c8979a764cd90af105da91a7a875d` |
| WSL2 (bundle of the same commit, Linux-local clone) | 14 pass / 0 fail / 1 unrun, exit 0 | `d46ed47b6c187e28d0ff47e794065a87a9db6e9f2dfa7a39c902d310de576160` |
| Independent QA | 14 pass / 0 fail / 1 unrun, exit 0 | `7009d6c9222f33aea95360f5bf7d3ff764015934d3d6ee8492b577a8f8a58d61` |

Windows has every product row `pass` and `MG6-PLAT-02` (WSL2) `unrun`; the WSL2 run is the reciprocal. Status vector SHA-256 is `6f8a2228…` on Windows.

### What the battery proves

- `MG6-HOST-01`: the execution origin serves only `/exec.html` and `/exec.js`; every other path (including `/api/v1/*`, `/session.json`, a workspace file, the journal, a pin, and `/`) is 404; wrong Host is 400; the reviewed CSP and `frame-ancestors` are present; no cookies; no session token in the assets.
- `MG6-EXPL-01`: attaching, opening, saving, and transferring a notebook issue zero runtime (CDN) requests and create no execution host.
- `MG6-ISO-01`: from inside the host, suite read/save/transfer, `/session.json`, and the peer page are all blocked; the token is absent from the host DOM, storage, and cookies; a forged run with the wrong capability is rejected with a capability failure.
- `MG6-LIM-01`: a 30 s loop times out with the exact message and unchanged bytes; output is truncated at 1 MiB with the marker; a 300 KiB source is refused before the host starts; a second concurrent run is refused with the exact message.
- `MG6-CANCEL-01` / `MG6-REC-01`: cancellation reports `cancelled`, the host is removed, workspace bytes are unchanged, and a clean re-run completes.
- `MG6-SIZE-01`: a 200-markdown-cell notebook runs the Python cell with skips noted; a 3 MiB source is refused with the cap message.
- `MG6-OFFLINE-01`: with the CDN route blocked the run fails honestly and writes nothing.
- `MG6-DIRTY-01`: a dirty notebook is refused with the exact save-first message and zero runtime requests.
- `MG6-REG-01`: the MG5 battery at 15/0/1 with nested Notebook 15/0/1, Notepad 11/0/1, MG3 57/5/3/0, and Markdown 12/0/1; adapters and the five batteries are byte-identical to their accepted revisions.
- `MG6-PKG-01`: the package ships the execution assets and only suite bytes, serves the three pins byte-exactly, commits a packaged transfer, and keeps the packaged execution boundary (CSP and API 404).
- `MG6-PLAT-01/02`: Windows and WSL2, Chromium and Firefox, with the other host retained `unrun`.

### Design as accepted

The execution host is a third loopback origin serving only its two assets, with CSP `default-src 'none'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; connect-src https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; frame-ancestors <suite origin>`; the suite CSP adds exactly that origin to `frame-src`. `'wasm-unsafe-eval'` was added at implementation review because Pyodide's WebAssembly compilation fails without it. The worker is the same-origin `/exec.js` (a `blob:` worker is rejected by `script-src 'self'`). A 64-hex single-use capability with a 60 s TTL travels only in the iframe fragment; the host requires the embedded parent, the exact suite origin and source, and a matching unused ticket. Limits are 30 s wall clock, 1 MiB output, 256 KiB source, and one concurrent run. Execution reads the saved notebook, and output is display-only.

### Recorded deviations

1. **Verifier role deviation.** The secondary coder delivered a skeleton for the third time (MG4 Notebook, MG5, MG6). The Architect authored `scripts/check-mg6.mjs` and did not implement the product; QA and the Auditor reviewed the instrument independently.
2. **CSP amendment.** `'wasm-unsafe-eval'` was added at implementation review, not before it; all product surfaces record it that way. Without it, no run can complete. The suite CSP gained exactly one frame source.
3. **Isolation boundary.** Browser sandbox plus a distinct origin and a terminated worker is the isolation boundary, not an OS sandbox.
4. **Memory.** Pyodide's WASM heap is not hard-capped; memory is measured where the platform exposes it, and the enforced bounds are wall clock, output, input, and concurrency.
5. **CDN.** The runtime is the pinned CDN Pyodide, inherited from the standalone app; offline execution is not promised and is measured to fail honestly. MG7 owns distribution.

### Verifier notes carried forward

QA's focused recheck found no product defect and recorded six verifier-robustness notes, all non-blocking and disclosed here: the packaged exec CSP is checked by prefix rather than exact equality (the checkout host row checks exact equality, and QA verified the packaged value exactly); the package peer-byte scan uses a generic 96-byte HTML prefix (QA content-scanned all 18 packaged files and found no peer bytes); the recovery detail's booleans are literals but are transitively enforced by the hash assertions that precede them; a 1 s settle follows the committed target open; output length is measured in UTF-16 units for the ASCII fixture; and the self row compares raw disk bytes, so an `autocrlf=true` checkout would need the canonical LF checkout used by the gates. The product observations F11 (a display byte/char slice nuance on non-ASCII streaming output) and F12 (the run accepts only the v1 `notebook-studio` envelope, refusing legacy envelopes with an explicit message) are recorded with no gate impact.

### Retained non-gate runs

- The first full Windows run at `a7c9204e` returned 13 pass / 1 fail / 1 unrun, report `0d7d9550…`; the only failure was the battery comparing `scripts/check-mg5.mjs` against the MG4 revision where it did not yet exist. Every product row passed. Fixed at `0c8147b4` by pinning that battery to its own accepted revision.
- The implementing worker's earlier regression chains are retained: one stopped on `MG4-PKG-01` rejecting an `https://` literal in the package script (reworded), one on a nested Markdown editor-readiness flake.
- A first WSL2 attempt used the MG4 Notebook runner by mistake; it was stopped and is not evidence.

### Environment note

WSL2 uses the prepared toolchain under `~/.cache/unified-studio-ag0`; the revision is delivered as a Git bundle into a Linux-local clone, as at MG4 and MG5.

Model trace for this gate: Architect session `opencode/deepseek-v4.1-flash-free` against the configured `openai/gpt-6.2-sol` default; primary coder `alibaba-token-plan/qwen3.8-flash`; secondary coder `openai/gpt-6-luna` (skeleton only, so the Architect authored the verifier); QA `<qa model>`; Auditor `<auditor model>`. QA verdict `PASS (initial and focused recheck)` and Auditor verdict `PASS` on the frozen revision. Evidence remains in OpenCode scratch under `mg6-verify/`, `mg6-gate-evidence.md`, and `~/.cache/unified-studio-ag0/mg6-evidence-wsl/`.

## Remediation addendum (2026-12-13)

The model trace above contains record placeholders `<qa model>` and `<auditor model>`. The actual independent roles at the frozen revision were QA `opencode-go/minimax-m3.1-flash` and Auditor `opencode-go/gemini-4-argon`; both verdicts were PASS, and their report hashes are in the gate text. The placeholders were a documentation defect, not unavailable provenance; they are corrected here without altering the original trace line or the evidence.

Commit author strings in this repository are uniform (`Scratch <scratch@example.invalid>`) and are not authorship evidence. Role separation is established by the phase records and by file and commit separation, and independent QA and audit review the same frozen revision.