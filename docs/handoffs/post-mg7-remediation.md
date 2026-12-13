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