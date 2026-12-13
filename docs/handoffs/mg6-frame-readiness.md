# MG6 execution-host frame readiness

**Status:** scoped battery revision authored on 2026-12-13 under the follow-up recorded in the [post-MG7 gate](post-mg7-remediation.md#gate-evidence) ("Retained attempt and follow-up"). Base revision `fa782615e743031528dbceeb6d5278a96ed90ca3` (tree `98cc3f7e6f0e5c515bdb853c4c7ef8e1ac5243da`) on the accepted line `phase/mg4-workbench-notebook`; branch `fix/mg6-frame-readiness`; worktree `C:\Users\jmc53\AppData\Local\Temp\opencode\unified-studio-mg6fix`. The accepted branches, their worktrees, the pinned peers, the product, and the other six batteries stay in place.

**Requirements:** US-001 and US-005 for the execution boundary; US-008 for platform evidence.

## Scope decision

The post-MG7 gate retained a QA WSL2 failure of `MG6-ISO-01` on the accepted MG6 battery and recorded the next decision point as "a battery revision that waits for execution-host frame readiness". This handoff is that revision. The scope decision is limited to verifier readiness in `scripts/check-mg6.mjs`; no product behavior, contract, model, peer, adapter, manifest, or other battery changes.

## Defect

QA's retained first WSL2 full attempt (`aa1ab33dc84235bd3550aec0debb5733c5da5366d7dfeb1a33ae4aa51113d97a`) reported:

- `MG6-ISO-01` fail — `chromium: execution host frame not found`;
- `MG6-PLAT-02` fail — consequent, because the required browser rows did not all pass.

The battery was byte-identical to its accepted revision (`c3e1ff58`), the same row passed in four earlier WSL2 runs and two standalone re-runs, and the next full WSL2 pass succeeded. The failure is a verifier race, not an intermittent product defect.

## Root cause

`launcher/app.js` `execStartRun` appends the host iframe and immediately sets `#exec-status` to `running:` in the same task. An iframe's new document commits asynchronously: until `exec.html` commits, the child frame URL is still `about:blank`, and `exec.js` registers its `message` listener only when that document runs.

The battery waited for the `running` status and then sampled `page.frames()` exactly once:

```js
await until(async () => (await execStatus()).startsWith("running"), 60000, "run to start");
const frame = page.frames().find(f => f.url().startsWith(app.execOrigin));
if (!frame) throw Error(`${ename}: execution host frame not found`);
```

A host that commits the navigation after that sample fails the row. The same window has a second, narrower failure mode: if the frame URL is visible but `exec.js` has not run, the forged `studio:exec-run` is delivered before the listener exists, and the observer would resolve with the real run's `exec-done` (status `completed`) instead of the expected capability rejection.

## Change

Only the readiness step in the `isolation` stage of `scripts/check-mg6.mjs` changes:

1. poll, with the battery's existing bounded `until` helper, for a frame whose URL starts with the execution origin;
2. wait for that frame's `load` state before reading it or posting the forged run, so `exec.js` has registered its listener;
3. keep the 60 s budget: a host that never attaches still fails closed, now with the helper's timeout label instead of the old literal text.

The assertions, fixtures, limits, row IDs, and report shape are unchanged. The product is unchanged, including the synchronous `running` status: the suite is allowed to report a run as started before the host document finishes loading, because the launcher posts the real run from the iframe `load` event.

## Non-goals

- No change to the execution origin, CSP, capability protocol, worker, limits, or status strings.
- No change to the other seven MG6 rows, the other batteries, or the regression chain.
- No reclassification of the retained QA failure; it stays a failure in the gate record.
- No product mitigation for a slow host (for example an earlier frame handshake); only the verifier waits.

## Acceptance evidence

| Check | Expected |
| --- | --- |
| Binding | `MG6-SELF-01` passes: clean worktree before and after, and the battery bytes equal `HEAD:scripts/check-mg6.mjs`. |
| Isolation | `MG6-ISO-01` passes in Chromium and Firefox on Windows and WSL2 after the wait; the forged run is rejected for the capability. |
| Platform | The host row (`MG6-PLAT-01` on Windows, `MG6-PLAT-02` on WSL2) passes with all eight required browser rows. |
| Counts | The battery summary remains 14 pass / 0 fail / 1 unrun per host (the reciprocal platform row is `unrun`). |
| Repetition | At least two runs per host on the revision, since the defect was intermittent. |

## Rollback

Revert `scripts/check-mg6.mjs` to blob `e0c4f9828f71383d78d602b56e63e9496ac4632b` (accepted revision `c3e1ff58`). No product, package, or manifest byte is involved, so the accepted package and the three standalone pages remain available.

## Model trace

Architect `opencode/deepseek-v4.1-flash-free` (session) against the configured `openai/gpt-6.2-sol` default authored the verifier revision, as at MG6 where the battery was already Architect-authored after the secondary coder delivered a skeleton. Primary coder `opencode/glm-5.3-flash`, secondary coder `opencode-go/qwen3.8-flash`, QA `opencode/gpt-6-luna`, Auditor `mistral/mistral-large-4` (Vibe alias `mistral-large-4-0` through the read-only bridge when the Auditor runs through it). QA and the Auditor do not contribute to the battery.

## Gate evidence

**Decision: accepted** on candidate `58b4a5a62989c359a611bb56d0564653fda63b81` (tree `908f89b6b5afbe8e36f5cbacdf63c438829750b3`) on `fix/mg6-frame-readiness`, based on the accepted line `fa782615e743031528dbceeb6d5278a96ed90ca3` (tree `98cc3f7e6f0e5c515bdb853c4c7ef8e1ac5243da`). Only `scripts/check-mg6.mjs` (blob `e0c4f982…` to `e973d919…`) and this handoff differ; the product, contracts, SysML model, adapters, pinned peers, package inputs, and the other six accepted batteries are byte-identical. This evidence section is a docs-only child of the candidate and changes no verified byte.

**Retained failure.** QA's first WSL2 full attempt at the post-MG7 gate (`aa1ab33d…`) still stands as a failure of `MG6-ISO-01` and `MG6-PLAT-02` on the accepted battery `e0c4f982…`; it is not reclassified. This revision removes the verifier race that produced it and does not claim that old run passed.

**Invocations.** Each host ran the battery twice, sequentially, against an absolute evidence directory outside the checkout:

```text
node scripts/check-mg6.mjs <external-dir> --peer-root C:/Git --browser \
  --playwright-module C:/Git/notebook_studio/node_modules/playwright/index.mjs \
  --expect-head 58b4a5a62989c359a611bb56d0564653fda63b81
```

The WSL2 clone used the Git bundle and the prepared toolchain (`PATH`, `PLAYWRIGHT_BROWSERS_PATH`, `LD_LIBRARY_PATH`), `--peer-root /mnt/c/Git`, and `$HOME/.cache/unified-studio-ag0/node_modules/playwright/index.mjs`.

**Environment.** Windows `10.0.26300` and Ubuntu WSL2 (`6.18.58.1-microsoft-standard-WSL2`), Node `v24.20.0` on both hosts, Chromium and Firefox through the pinned Playwright module, peers at Notepad `f9e0dedc…`, Markdown `cc35dcf8…`, Notebook `c5b76606…`.

| Host / owner | Run | Rows (P/F/unrun) | Report SHA-256 |
| --- | --- | --- | --- |
| Windows (Architect, base `fa78261`, original battery) | baseline | 14 / 0 / 1 | `6c1b078b9456df74aeff3ddc721b0ace5190915b4f15d4ba666d48f6d18f8169` |
| Windows (Architect, candidate) | 1 | 14 / 0 / 1 | `b04ef205dfd12c17dd07701e102b5a1c3658a3f12d7bd2c7604594f7f09364bf` |
| Windows (Architect, candidate) | 2 | 14 / 0 / 1 | `3849287356e7141187b6c21ce5a15399a5f74dfade2983097de9ba441ffdaf18` |
| WSL2 (Architect, candidate) | 1 | 14 / 0 / 1 | `45d35d7e97022ca02e7ffc2ab76cb1f50d44dadf641e3d6dbaec6f516e1fdba0` |
| WSL2 (Architect, candidate) | 2 | 14 / 0 / 1 | `eaed16a5e3eec86e0ebbbeca659363580efac565db083f1059a460e9caf873dc` |
| Windows (QA, candidate) | 1 (retained, environment) | 2 / 5 / 8, exit 1 | `bc84261bae0f11050b7f2d9196422888c6bc04c221093ee9bded7a6f6ffa0d58` |
| Windows (QA, candidate) | 2 (canonical-LF retry) | 14 / 0 / 1 | `89287dd0676248fae47dc9e5a47789de1b4a622bc210ba1955fdc3fda1ef3e90` |
| WSL2 (QA, candidate) | 1 | 14 / 0 / 1 | `b83ff5558b209d3e8eedba7a8312311fcd30a73c4c6e4aa198d0418728786ffc` |
| WSL2 (QA, candidate) | 2 | 14 / 0 / 1 | `5c942f58e5d85fe34b77716608387df166d0a0d0a152d5652d15ee030fd0846c` |

The reciprocal platform row is `unrun` in each single-host report by design. The Architect Windows vector is `6f8a2228a904513abb9b3b290464ed74e3c9a3ae69b0efa68a37926b3ba01064` on both the pre-revision baseline and both candidate runs; the WSL2 vector is `0dbedb63d0c8cc6b3956e5442355b74061cd7394cb195070a297025c4a1a2647` in all four candidate runs (Architect and QA). No row changed status.

**Baseline control.** The unmodified battery on base `fa78261` passed on Windows with the same vector, so `MG6-ISO-01` was not deterministically failing on that host; the retained WSL2 failure was timing-dependent. The revision's four candidate runs on both hosts all pass the row.

**Isolation.** In every candidate run, Chromium and Firefox each: rejected the forged run for the capability; blocked the suite read, save, and transfer routes; blocked `/session.json`; blocked the peer origin; and showed no capability token in the host DOM, storage, or cookies. `MG6-EXPL-01`, `MG6-CANCEL-01`, `MG6-LIM-01`, `MG6-SIZE-01`, `MG6-OFFLINE-01`, `MG6-DIRTY-01`, `MG6-REC-01`, and the host platform row passed. `MG6-SELF-01` passed with a clean worktree before and after and battery bytes equal to `HEAD` (44,264 bytes, SHA-256 `7312d0b8…`).

**QA.** Independent verdict `PASS` after one retained environment failure. QA cloned the bundle into a separate canonical-LF checkout, confirmed the candidate commit and tree, and reran the battery: Windows `89287dd0…` and WSL2 `b83ff555…`, `5c942f58…`, all 14/0/1, with isolation and platform rows passing in both engines. The first Windows attempt (`bc84261b…`) failed because the system `core.autocrlf=true` produced non-canonical raw bytes and Firefox timed out on the large-output fixture under concurrent load; it is retained as an environment failure, not reclassified, and the canonical-LF retry passed. QA verified the rollback blob read-only and recorded that a rollback rehearsal was unrun because it would modify source or Git refs.

**Auditor.** Read-only verdict `PASS` for Scope, Root cause, Assertion integrity, Rollback, Evidence, and Record, with two minor record findings, both closed in this evidence commit. The Auditor confirmed the byte-level file-set equivalence and the single inserted block; that the synchronous `running:` status and the asynchronous child-document commit make the race real and that the wait closes both the "frame not found" and "forged message before listener" windows; that the forged-run rejection, authority probes, token checks, other rows, and the 60 s fail-closed budget are unchanged; that rollback is a one-file revert with release paths preserved; and that every report carries head `58b4a5a…`, tree `908f89b6…`, the expected counts, and the matching vectors, with both status-vector hashes recomputed. Finding 1 was the forward reference in this handoff before this section existed; finding 2 was the wording about the failure text, corrected above. The Auditor's session had no shell access, so git blob IDs and report file SHA-256s were cross-checked across the reports, run logs, and QA summary rather than recomputed from bytes; that limitation is recorded here rather than hidden.

**Residual risk.** The product still reports `running` before the execution-host document finishes loading (accepted and documented, not a defect this revision changes); the wait is verifier-side only and does not bound user-visible startup latency beyond the 60 s row budget. A rollback rehearsal is unrun; rollback is a single-file revert of `scripts/check-mg6.mjs`.
