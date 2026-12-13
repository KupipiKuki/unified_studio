# Post-MG7 remediation

**Status:** approved by the Architect on 2026-12-13, based on the accepted state `c237dc2f891a87c798b3d09e9e38be0ccf2441ec` (tree `289839952fe9dc6ce44866cdd5ae61879d38ab08`) and the independent audit handoff at `eeb0b3c5a404ca36cd31b6f94bd9a3382be0d086`. Branch `phase/post-mg7-remediation`; worktree `C:\Git\unified_studio-remediation`. The accepted branch, the original worktree, the audit handoff commit, all historical reports, and the pinned peers stay in place.

**Requirements:** US-002 and US-008 for release and evidence; US-001 for the Markdown message-boundary row. US-003, US-004, and US-005 are retained through the regression chain. No new product behavior is authorized.

## Approved corrections

The audit report's verdicts (Project state FAIL, Remediations FAIL, Scope drift PASS, Roadmap FAIL) and its R1–R6 are accepted as findings. Each finding was reproduced before approval:

- the packer copies working-tree bytes while the manifest attests `HEAD`;
- `MG7-PLAT-01` can pass with `--browser` and no usable Playwright module because the regression row is skipped and no row fails;
- the MG5 gate table lists QA reports without their revisions, and MG6 retains `<qa model>`/`<auditor model>` placeholders;
- the accepted Markdown origin row is CSP-blocked and hardcodes `foreignMessageIgnored:true`;
- the release document claims standalone pages work offline without a measured fresh-profile result;
- the MG7 regression row reads `reg/mg5-first` even when a retry supplied the evaluated counts.

### R1 · Bind release inputs to Git identity (owner: primary coder)

`scripts/package-mg3.mjs` must verify every tracked input against the committed blob before publishing. On any mismatch it must name the path and expected/observed byte length and SHA-256, exit nonzero, and leave no output directory, manifest, or partial package. A clean `git status` is not sufficient. The build prerequisite is a checkout whose tracked package bytes equal `HEAD`; a CRLF or index-masked mismatch is rejected, not silently normalized.

The remediation verifier must also compare `scripts/package-mg3.mjs`, `scripts/verify-pins.mjs`, and `scripts/release-rehearse.mjs` against their committed bytes, closing the MG7 verifier gap. Two builds per host must produce identical manifests; the LF manifests must match across Windows and WSL2.

### R2 · Require positive platform evidence (owner: secondary coder; see deviation)

A separately named `scripts/check-mg7-remediation.mjs` carries the release-verifier policy. The accepted batteries are not edited.

- `--browser` with no usable Playwright module: the host platform row is `fail`, the missing prerequisite is captured, and the process exits nonzero.
- Service-only (no browser flags): both platform rows are `unrun` and the process may exit 0 if every service row passes.
- Full run: the host row is `pass` only when the regression chain passes and both Chromium and Firefox produce positive evidence. A failed, blocked, skipped, or unrun required result cannot satisfy the row. The other host stays `unrun` in a single-host report.

### R3 · Correct the provenance record (owner: Architect)

Dated addenda, not rewrites:

- `docs/handoffs/mg5.md`: bind QA report `ae96c95a…` to `b3113624` and `5c924c32…` to `3403dd69`; keep `09253aa4` as the accepted candidate; distinguish the matching final platform reports (Windows `7c2d3444…`, WSL2 `3e7a3208…`) from those earlier QA runs; identify the final verifier-only delta in retry classification and report retention.
- `docs/handoffs/mg6.md`: replace the `<qa model>`/`<auditor model>` placeholders with the actual models (`opencode-go/minimax-m3.1-flash`, `opencode-go/gemini-4-argon`) and state that the placeholders were a record defect corrected by this addendum.
- `docs/handoffs/audit-handoff.md`: append a dated addendum reconciling the finding IDs and closure statuses with the original QA artifacts (MG5 F1–F3/V1–V6, MG6 F1–F12/N1–N6, MG7 F1–F7), and noting that commit author strings are not authorship evidence.

Historical report hashes and statuses stay unchanged.

### R4 · Verify Markdown origin handling (owner: secondary coder; see deviation)

In `scripts/check-mg7-remediation.mjs`, in Chromium and Firefox: start the launcher and attach the Markdown workbench; serve a benign page from a genuinely distinct loopback origin; open it with a live `window.opener`; install a browser-level observer in the suite page; deliver `studio:hello`, `studio:state`, and `studio:save-request`; require the observer to record at least one message with the foreign origin (positive control); then require the suite status, parsed active-tab label, workspace bytes, tab count, and downloads to be unchanged. The production CSP stays in force. A pass requires an actual sender origin and delivery, not a blocked frame. Keep the peer API/session denial and active-tab dirty checks separate.

### R5 · Correct the release and roadmap (owner: Architect, with primary coder for build guidance)

- Measure fresh-profile offline behavior for all three standalone pages (pins, editor readiness, Pyodide) and state exactly which operations were demonstrated offline. Pin verification and byte-exact local pin serving are measured separately from editor readiness.
- Label CSV Studio and Structured Studio as planned and link `docs/handoffs/workbenches.md`.
- Retain and correctly own XS-01/XS-02/XS-03, `.ipynb` save-back, public distribution/licensing, installer/auto-update, offline execution, the memory cap, and large-document limits.
- Carry the active-tab dirty scope, the document-parent fsync limitation, the browser-scoped execution boundary, and the filesystem hard-link requirement into setup or limitations.
- Document WSL2 setup per gate and where QA saves raw reports.

### R6 · Select the evaluated nested attempt (owner: secondary coder; see deviation)

The remediation verifier identifies the selected child attempt and its report, verifies counts and frozen bytes from that attempt, and records the hashes and outcomes of every earlier attempt. Deterministic fixtures cover: first-pass; timeout then successful retry; timeout then failed retry; functional failure; and a selected report that is missing. A functional failure may not trigger a timeout retry. The historical MG7 hardcoded-path behavior is retained in its original report and is replaced only for remediation evidence.

## Role deviation

The audit assigns R2, R4, and R6 to the secondary coder. That coder delivered unimplemented skeletons at MG4 Notebook, MG5, and MG6, and a skeleton for MG7. To avoid a fourth non-delivery, the Architect authors `scripts/check-mg7-remediation.mjs` and its fixtures, and does not implement the R1 packer change. Independent QA and the Auditor review the same frozen revision. If the secondary coder delivers any part, it is attributed and reviewed; otherwise this reassignment is recorded in the gate.

## Deliverables

- `scripts/package-mg3.mjs`: fail-closed input binding to `HEAD`.
- `scripts/check-mg7-remediation.mjs`: R2/R4/R6 verifier, separately named and revision-bound.
- `scripts/fixtures/mg7-remediation/` (or equivalent): deterministic selection fixtures.
- Dated addenda in `docs/handoffs/mg5.md`, `docs/handoffs/mg6.md`, and `docs/handoffs/audit-handoff.md`.
- `docs/release.md` and `README.md`: corrected offline, roadmap, ownership, and limitation statements.
- Gate record appended to this handoff after QA and audit.

## Acceptance evidence

| Check | Expected |
| --- | --- |
| R1 canonical build | LF checkout builds twice with identical manifests; package inputs equal `HEAD`; the manifest cites the frozen commit/tree. |
| R1 rejection controls | A clean CRLF copy and an index-masked edit each fail closed with path, expected and observed length/SHA-256, nonzero exit, and no output/manifest; no usable partial package remains. |
| R1 cross-host | Windows and WSL2 LF manifests and file entries are identical; peer and CDN assets absent. |
| R2 platform policy | Missing module fails the host row and exits nonzero; service-only marks both platform rows unrun; a full run passes the host row only with the regression chain and both engines, other host unrun. |
| R3 provenance | Addenda bind the reports to their revisions and resolve the placeholders; no historical hash or status changes. |
| R4 Markdown | Foreign-origin messages are observed at the browser level and then ignored by the bridge; suite status, active tab, bytes, tab count, and downloads unchanged in both engines. |
| R5 documentation | Offline claims match measured fresh-profile results; roadmap, ownership, limitations, WSL2 setup, and report locations are accurate. |
| R6 selection | Fixtures select the evaluated attempt correctly; retained earlier attempts are recorded; a missing selected report fails. |
| Regression | Historical chain unchanged: MG3 57/5/3/0, Notepad 11/0/1, Markdown 12/0/1, Notebook 15/0/1, MG5 15/0/1, MG6 14/0/1. |

## Verification hosts

Windows and WSL2, Chromium and Firefox, with the prepared WSL2 toolchain under `~/.cache/unified-studio-ag0`. Raw reports go to a persistent evidence directory outside the checkout; QA records the absolute path and report SHA-256. Pinned peers: Notepad `f9e0dedc…`, Markdown `cc35dcf8…`, Notebook `c5b76606…`.

## Rollback

The accepted package at `9ac6d3fa` and the three standalone pages remain the rollback. This branch can be abandoned without touching the accepted branch, its worktree, or the peer repositories.

## Verifier invocation (documented before the frozen evidence run)

The remediation policy lives in the separately named, revision-bound `scripts/check-mg7-remediation.mjs`; the accepted batteries are unchanged. All invocations require an absolute evidence directory outside the checkout.

Service-only pass plus the R1 rejection controls, per host:

```text
node scripts/check-mg7-remediation.mjs <evidence-dir> --peer-root <peer-root> --controls --expect-head <candidate>
```

Full run (Windows example; the WSL2 command uses the toolchain exports below and `--peer-root /mnt/c/Git`):

```text
node scripts/check-mg7-remediation.mjs <evidence-dir> --peer-root C:/Git --browser --playwright-module C:/Git/notebook_studio/node_modules/playwright/index.mjs --controls --expect-head <candidate>
```

R2 prerequisite controls: repeat the full-run command with `--browser` and no `--playwright-module` (the host row must fail and the process must exit nonzero), and without any browser argument (both platform rows `unrun`; the process exits 0 when every service row passes). Pass `--expect-manifest <Windows manifest SHA-256>` on the second host to enforce identical LF manifests across hosts.

R4 is `MGRM-MD-01` inside the full run: Chromium and Firefox each open a benign page from a distinct loopback origin with a live `window.opener`, deliver `studio:hello`, `studio:state`, and `studio:save-request`, require the browser-level observer to record every message with that origin, then require the suite status, active-tab label, tab count, editor value, workspace bytes, downloads, and save-request count to be unchanged under the production CSP. The peer API/session denial, active-tab dirty, and saved-byte parity assertions remain in the retained accepted Markdown battery.

R6 is automatic in the full run and in `MGRM-SEL-01`: the evaluated mg5 and nested Notebook attempts are selected from the attempt directories, their counts and frozen bytes are verified, and every earlier attempt under `reg/` is recorded with its report SHA-256 and outcome.

WSL2 setup: clone the frozen bundle on the Linux filesystem and set the prepared toolchain:

```bash
export PATH="$HOME/.cache/unified-studio-ag0/node-v24.20.0-linux-x64/bin:$PATH"
export PLAYWRIGHT_BROWSERS_PATH="$HOME/.cache/unified-studio-ag0/browsers"
export LD_LIBRARY_PATH="$HOME/.cache/unified-studio-ag0/local-libs/usr/lib/x86_64-linux-gnu"
playwright_module="$HOME/.cache/unified-studio-ag0/node_modules/playwright/index.mjs"
```

Record the absolute report path and its SHA-256; copy the raw reports, package manifests, and the `--controls` messages to the shared evidence location before the WSL2 process exits.

## Gate

Freeze one candidate, run the remediation verifier and the historical chain on both hosts, then independent QA and Auditor review. Record the exact revision, model trace, every retained attempt, and any deferred item. Deferred items require an owner and a next decision point.

## Gate evidence

**Decision: accepted** on candidate `d163a5f63987990a16fe09a7b9a5794b5e89b112` (tree `aa8a6d6a1e74dd3b6bfba2cd6d6612903a5cf535`) on `phase/post-mg7-remediation`, based on the accepted baseline `c237dc2f891a87c798b3d09e9e38be0ccf2441ec` (tree `289839952fe9dc6ce44866cdd5ae61879d38ab08`). The candidate changes the release packer, adds a separately named verifier with deterministic selection fixtures, and corrects the documentation; no product behavior changed. `model/unified-studio.sysml` (blob `7891347144a3d495cb5b88beac07cff69a84590d`), `contracts/v1/index.ts` (12,977 bytes, `a3e6b7ae…`), the launcher, all nine adapters, the three pinned peers, and the seven accepted batteries are byte-identical to their accepted revisions. This gate record is a docs-only child of the candidate and changes no verified byte.

**Role and model trace.** Architect `opencode/deepseek-v4.1-flash-free` against the configured `openai/gpt-6.2-sol` default; primary coder `alibaba-token-plan/qwen3.8-flash` (R1 packer); secondary coder `openai/gpt-6-luna`, reassigned for R2/R4/R6 after delivering skeletons at MG4-Notebook, MG5, MG6, and MG7, so the Architect authored the remediation verifier and did not author the packer change; QA `opencode-go/minimax-m3.1-flash`; Auditor `opencode-go/gemini-4-argon`. Neither reviewer contributed to the candidate.

**Environment.** Windows 11 native and Ubuntu WSL2 (`6.18.58.1-microsoft-standard-WSL2`), Node `v24.20.0` on both hosts, Playwright `1.65.1`. Architect Windows: Chromium `159.0.8154.6`, Firefox `159.0`; QA Windows: Chromium `158.0.8127.18`, Firefox `159.0`; WSL2: Chromium `159.0.8154.6`, Firefox `159.0`. Peers at Notepad `f9e0dedc…`, Markdown `cc35dcf8…`, Notebook `c5b76606…`.

**Invocations.** The exact commands are in [Verifier invocation](#verifier-invocation-documented-before-the-frozen-evidence-run). Each host ran a full pass with `--controls --expect-head d163a5f6…`, a service-only pass with `--controls`, and prerequisite controls with `--browser` and no module and with an unusable module. WSL2 additionally ran with `--expect-manifest b00d4a2f6406d581bbf71a16b6d306cb481bd7bd7bbd3a922a81e8220625baee`.

| Host | Run | Rows (P/F/unrun) | Report SHA-256 |
| --- | --- | --- | --- |
| Windows (Architect) | full + controls | 8 / 0 / 1 | `7b0a21c59174eb7912eb83d507fabf8bbfce871eb7798be9d8c9db07400a4af3` |
| Windows (Architect) | no module | 5 / 1 / 3, exit 1 | `74b565c282fd8521a2fd5a35224092f6d65cf5d3cabe290b7fdd4841c2765681` |
| Windows (Architect) | unusable module | 5 / 1 / 3, exit 1 | `08a0920737b80f7e5089883e527b817ff2946ef743b45bd0388d95fd33bf33be` |
| Windows (Architect) | service-only | 5 / 0 / 4, exit 0 | `c701ac597dc1f1b579d4339d2a44495305a6859e514405cdda1cc4dc6a09a6cb` |
| Windows (QA) | full + controls | 8 / 0 / 1 | `8912e48a72955ecfb96f6130ebc4a8966f58793f76d9c12f3d9f0f30e1037c1c` |
| Windows (QA) | controls | 5 / 1 / 3, exit 1 | `6675b79c…`, `4037b444…` |
| WSL2 (Architect) | full + controls, `--expect-manifest` | 8 / 0 / 1 | `562f00c2db1030371f821ec4ff3917b13779ebd293f6aafd396476799252384f` |
| WSL2 (Architect) | service-only | 5 / 0 / 4, exit 0 | `ad20eab6369768a22379680af0faa5105319016c9e026b23d032c7abdd63aad8` |
| WSL2 (Architect) | no module | 5 / 1 / 3, exit 1 | `e7fb5fb354f21b49f8717c443c5af517a2e8852ef22082fb2a88b8703ffe5128` |
| WSL2 (QA) | full + controls, `--expect-manifest` | 8 / 0 / 1 | `cd3ffd8d95a9c1059675d63d40dfbd62becf4d512a38a4fa4733b0dc45adb1c6` |
| WSL2 (QA) | first full attempt (retained) | 6 / 2 / 1, exit 1 | `aa1ab33dc84235bd3550aec0debb5733c5da5366d7dfeb1a33ae4aa51113d97a` |
| WSL2 (QA) | no module | 5 / 1 / 3, exit 1 | `7f1a11ea596212860a375f6d482313480eddf2e7c6b45d29e996b1358d7bd5c8` |

The reciprocal platform row is `unrun` in each single-host report by design. Four builds across two hosts produced the same manifest, `b00d4a2f6406d581bbf71a16b6d306cb481bd7bd7bbd3a922a81e8220625baee`, with 57 LF and zero CRLF entries; the WSL2 run enforced it with `--expect-manifest`.

**R1.** Both hosts reject a clean CRLF `contracts/v1/index.ts` (expected 12,977 B `a3e6b7ae…`, observed 13,296 B `19c705a5…`) and a status-masked `launcher/app.js` edit (expected 45,622 B `c31ff01a…`, observed 45,623 B `580e9e90…`), each with exit 1 and no output directory; an archive without Git fails closed. The verifier binds the packer, pin verifier, and rehearsal scripts to `HEAD`.

**R2.** With `--browser` and no module, and with an unusable module, the current host row is `fail` and the process exits 1 on both hosts; service-only leaves both platform rows `unrun` and exits 0; the full run passes the host row only with `MGRM-REG-01` and both engines passing, and the other host stays `unrun`.

**R3.** The dated addenda bind `ae96c95a…` to `b3113624` and `5c924c32…` to `3403dd69`, keep `09253aa4` as the accepted candidate, distinguish Windows `7c2d3444…` and WSL2 `3e7a3208…`, identify the verifier-only retry/report-retention delta, resolve the MG6 placeholders, and reconcile the audit finding IDs. No historical hash or status changed.

**R4.** In Chromium and Firefox on both hosts a distinct loopback origin with a live `window.opener` delivered `studio:hello`, `studio:state`, and `studio:save-request`; the browser-level observer recorded them, the bridge ignored them, and status, active tab (`notes.md`), tab count (2), editor value, workspace SHA-256 `4d2a6369…`, downloads, and save-request count were unchanged under the production CSP.

**R5.** The release, README, and architecture documents report the measured result: pin verification, byte-exact pin serving, and local workspace operations work offline; the Notepad and Notebook editors are not offline-ready and the Markdown editor is degraded. QA re-measured 53 blocked external requests and confirmed the documents. CSV and Structured are labeled planned, and every open item has an owner and decision point.

**R6.** `MGRM-SEL-01` passes all five fixtures (first pass, timeout then success, timeout then failure, functional failure without retry, missing selected report); the evaluated `mg5` and nested Notebook attempts are selected from the attempt directories, with counts, frozen bytes, and parent/child report hashes cross-checked and every attempt recorded.

**Historical chain.** Unchanged on both hosts: MG3 57 pass / 5 info / 3 unrun / 0 fail, Notepad 11/0/1, Markdown 12/0/1, Notebook 15/0/1, MG5 15/0/1, MG6 14/0/1; selection reason `first-pass`.

**Retained attempt and follow-up.** QA's first WSL2 full attempt (`aa1ab33d…`) failed `MGRM-REG-01` because the accepted MG6 battery reported `MG6-ISO-01` — `chromium: execution host frame not found` — and `MG6-PLAT-02`, leaving `MGRM-PLAT-02` failed. The battery is byte-identical to its accepted `c3e1ff58` revision, the same row passed in four earlier WSL2 runs, and two standalone MG6 re-runs on that host passed (`wsl-mg6-retry1`, `wsl-mg6-retry2`), after which the recorded QA WSL2 full pass `cd3ffd8d…` succeeded. The failure is retained, not reclassified, and no accepted battery was modified here. Follow-up owner: Architect (the battery is under change control); next decision point: a battery revision that waits for execution-host frame readiness, which needs its own scope decision.

**Independent review.** QA verdict `PASS` on Windows and WSL2 at `d163a5f6…` (report `0b671e6845da223ecf4130d112e17940b0bd57382b39942ff63457f7c05d330b`, `C:\Users\jmc53\AppData\Local\Temp\opencode\qa-freeze\qa-report.md`). Auditor verdict `PASS` for Project state, Remediations (R1–R6 individually), Scope drift, and Roadmap (report `C:\Users\jmc53\AppData\Local\Temp\opencode\qa-freeze\auditor-report.md`); the Auditor confirmed the diff is confined to `README.md`, `docs/**`, `scripts/package-mg3.mjs`, `scripts/check-mg7-remediation.mjs`, and `scripts/fixtures/mg7-remediation/**`.

**Deferred items.** CSV Studio (US-006) and Structured Studio (US-007) remain planned with the Architect as owner pending an explicit scope decision against [the workbenches handoff](workbenches.md); XS-01, XS-02, and XS-03 remain peer-owned; public distribution and licensing, the installer, auto-update, offline assets and execution, the Pyodide heap cap, and the size caps remain owned by the Architect with the decision points recorded in the [release record](../release.md#limitations). The rollback remains the accepted MG7 package at `9ac6d3fa` and the three standalone pages.