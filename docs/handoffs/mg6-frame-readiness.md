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
3. keep the existing failure text and timeout budget (60 s) for a host that never attaches.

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

Recorded after the revision runs on both hosts and independent review; see the section appended below.
