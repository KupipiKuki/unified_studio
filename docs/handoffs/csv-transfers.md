# CSV Studio transfers (US-006, increment 4)

**Status:** authorized by the Architect on 2026-12-16, open. Base revision `63e1a13ad5e8783153f89b5097c6b48387a7cdd0` (tree `0c88b89ace39ed5e9cec5b8ff6db49dca77d9d81`), the post-release 0.2.0 line.

Requirement: **US-006** (CSV Studio remaining increment), retaining **US-001** workspace/origin authority, **US-003** durable transfer journaling, and **US-004** exact-byte document fidelity. This increment makes CSV Studio a transfer source and target alongside the three peer workbenches in the existing MG5 Transfer pane. Transfers continue to move the source document's saved workspace bytes through the existing durable journal and target adapters' existing open command; no transfer service, adapter, workbench page, API route, or peer change is made.

## Scope

Authorized product/docs paths:

- `launcher/index.html` - add `<option value="csv">CSV</option>` to both `#tr-source` and `#tr-target`; retain the three existing options and every other id/section unchanged.
- `launcher/app.js` - add `csv: "csv"` to `TRANSFER_LANGUAGES`; keep the existing transfer flow and other entries/strings unchanged.
- `launcher/transfer.ts` - add `"csv"` to the local `APPS` journal-record validation allowlist so pending/committed CSV transfer records are recognized by strict same-transferId reads and startup recovery; no other change.
- `contracts/v1/index.ts` - additive contract identity change: add `"csv"` to the exported `App` union and the `APPS` validation enum so transfer/capability records may name the suite-owned CSV app; no record shape, version, or other validation rule changes.
- `README.md` - update the CSV workbench paragraph and roadmap row to say CSV transfers are delivered (raw saved bytes through the durable journal; CSV execution and last-workspace reopening remain planned).
- `docs/architecture.md` - update the CSV Studio roadmap row to record increment 4 accepted with the new handoff link; document the 0.2.0 release record remains a frozen snapshot until the next release gate.
- `scripts/check-csv-transfers.mjs` - new independent battery authored by the Architect.
- `docs/handoffs/csv-transfers.md` - this handoff and gate record.

Change-controlled accepted-battery amendments (scope/version regression only; no behavioral weakening of those gates):

- `scripts/check-structured-launcher.mjs` - `AUTHORIZED` adds `scripts/check-csv-transfers.mjs`, `scripts/check-release-0.2.0.mjs`, `VERSION`, `scripts/check-mg7.mjs`, `scripts/check-mg7-remediation.mjs`, `launcher/transfer.ts`, and `contracts/v1/index.ts`; `FROZEN` removes `scripts/check-mg7.mjs` (amended by the 0.2.0 release gate), `scripts/check-mg7-remediation.mjs`, `launcher/transfer.ts`, and `contracts` (its `v1/index.ts` is now authorized). No other change.
- `scripts/check-structured-editing.mjs` - `AUTHORIZED` adds the same paths as the previous item; `FROZEN` removes `scripts/check-mg7.mjs`, `scripts/check-mg7-remediation.mjs`, `launcher/transfer.ts`, and `contracts`. No other change.
- `scripts/check-structured-xml.mjs` - `integrationPaths` adds the same paths plus `launcher/transfer.ts` and `contracts/v1/index.ts`. No other change.
- `scripts/check-structured-html.mjs` - `allowed` adds the same paths plus `launcher/transfer.ts` and `contracts/v1/index.ts`. No other change.
- `scripts/check-csv-launcher.mjs` - `AUTHORIZED` adds `scripts/check-csv-transfers.mjs`, `VERSION`, `scripts/check-mg7.mjs`, `scripts/check-mg7-remediation.mjs`, `launcher/transfer.ts`, and `contracts/v1/index.ts`; the structured-family scope predicate adds `scripts/check-mg7.mjs`, `scripts/check-mg7-remediation.mjs`, and `scripts/check-release-0.2.0.mjs`; `FROZEN_PATHS` removes the changed `scripts/check-mg7*.mjs` entries, `launcher/transfer.ts`, and `contracts`. No behavioral row change.
- `scripts/check-release-0.2.0.mjs` - `AUTHORIZED` adds the paths this increment legitimately changes (`launcher/app.js`, `launcher/index.html`, `launcher/transfer.ts`, `contracts/v1/index.ts`, `docs/handoffs/csv-transfers.md`, `scripts/check-csv-transfers.mjs`, `scripts/check-csv-launcher.mjs`, `scripts/check-structured-launcher.mjs`, `scripts/check-structured-editing.mjs`, `scripts/check-structured-xml.mjs`, `scripts/check-structured-html.mjs`); `FROZEN` removes `contracts` (its `v1/index.ts` is now authorized) and `launcher/transfer.ts`, and replaces the broad `"launcher"` entry with the unchanged individual launcher files (`launcher/main.ts`, `launcher/exec.ts`, `launcher/exec.html`, `launcher/exec.js`); `FROZEN` removes the five amended battery files; `REL-VERSION-01`/`REL-SELF-02` keep the annotated `v0.2.0` tag immutable by requiring it to peel to the commit whose `VERSION` is `0.2.0\n`, with tag tree equal to that commit's tree and that commit an ancestor of current HEAD (the release gate ran with tag == HEAD; later increments descend from it). No package, rehearsal, docs, or other release assertion changes.

**Frozen, do not modify:** `launcher/main.ts`, `launcher/exec.ts`, `launcher/exec.html`, `launcher/exec.js`, all `adapters/**`, all `workbenches/**`, `model/**`, fixtures, `VERSION`, `docs/release.md`, `docs/handoffs/release-0.2.0.md`, `scripts/package-mg3.mjs`, `scripts/verify-pins.mjs`, `scripts/release-rehearse.mjs`, `scripts/check-structured.mjs`, `scripts/check-csv.mjs`, `scripts/check-csv-calc.mjs`, `scripts/check-mg3.mjs` through `scripts/check-mg7-remediation.mjs`, `opencode.json`, `package.json`, `.gitattributes`. If a frozen file appears to need a change, stop and raise change control.

Out of scope: CSV execution, reopening the last workspace, Structured transfers/execution, tree edits/serializers, file-size caps, offline assets, release-version bump, and any change to the three peer workbenches or CSV Standalone/parser behavior.

## Behavior contract

1. **CSV selectable as source and target.** The Transfer pane's `#tr-source` and `#tr-target` selects each show `CSV` (`value="csv"`) in addition to the existing Notepad/Markdown/Notebook options, and `TRANSFER_LANGUAGES` maps `csv` to the target language identifier `"csv"`. The existing labels/options for the three peers are unchanged.
2. **Exact-byte CSV transfers.** All six ordered CSV/peer pairs work in Chromium and Firefox through the existing shell Transfer UI: CSV to Notepad/Markdown/Notebook and Notepad/Markdown/Notebook to CSV. Each commits with the exact clean status `Transfer committed: <path> (revision 1)`, writes the source document's saved bytes exactly, and the target workbench reports the opened target tab. Replaying the same transfer returns the same clean status, leaves bytes identical, and creates no second target tab/reopen side effect.
3. **CSV target open.** A transfer into a `.csv` target opens through the existing CSV adapter's `loadBytes` path with its default CSV controls; the shell dirty line shows the target basename and the CSV adapter reports clean state after load. No CSV parser or adapter change is made.
4. **Dirty CSV source guard.** Editing the CSV workbench so its dirty state is true (without saving) makes a CSV-source transfer refuse with the existing save-first message (`Source is dirty; save it in CSV before transferring, because transfers carry saved bytes.`) and write no target file. Saving the CSV document clears dirty and a subsequent transfer commits the saved edited bytes exactly.
5. **Same-app rejection, journal identity, and boundaries.** Selecting CSV as both source and target fails before any write with `Transfer failed: source and target workbench must be different apps.` `contracts/v1/index.ts` accepts `csv` as an `App` for transfer source/target and capability records (while still rejecting unknown apps and same-app transfers); `launcher/transfer.ts`'s journal-record validation allowlist also accepts `csv`, so CSV journal records survive strict same-transferId reads and startup recovery (a crash before-receipt CSV transfer reconciles committed on restart and replays the stored receipt). The record shape/version is unchanged; the transfer route/method/auth/origin/path/journal/reserved-prefix behavior is otherwise unchanged; no new API route or product dependency is introduced.
6. **Release snapshot honesty.** The 0.2.0 release record/tag remains unchanged as the frozen release-gate snapshot; the increment is recorded in the architecture roadmap/README and will be incorporated into the next release gate. The package allowlist stays at 30 runtime inputs (launcher/app.js and launcher/index.html are already inputs), and the package builds deterministically with the updated shell.

## Roles

- **Architect** (`opencode/deepseek-v4.1-flash-free`): this handoff, release battery/scope change-control amendments, new `scripts/check-csv-transfers.mjs`, and gate record.
- **Primary coder** (Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`): `launcher/app.js`, `launcher/index.html`, `README.md`, `docs/architecture.md` edits.
- **QA/QC** (`openai/gpt-6-luna`): independent battery run and hands-on Chromium/Firefox CSV transfer probes on the frozen candidate.
- **Auditor** (Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`): scope, contract, change-control, and evidence review.

## Acceptance evidence

| ID | Check | Expected evidence |
| --- | --- | --- |
| `CT-SELF-01` | Frozen identity, clean tree, exact scope, route and frozen-path boundary | `--expect-head` matches, clean, battery tracked, diff since `63e1a13` only authorized paths, frozen product/adapters/workbenches/release snapshot/tag battery inputs unchanged, `launcher/main.ts` routes still read/save only |
| `CT-STATIC-01` | Static shell, language map, docs wiring | Both selects contain `csv` option once and retain notepad/markdown/notebook; `TRANSFER_LANGUAGES` maps all four including `csv:"csv"`; existing shell ids retained; README/architecture updated with no stale "CSV is neither a transfer source nor a transfer target"; docs/release.md unchanged |
| `CT-CONTRACT-01` | Contract CSV app identity | `contracts/v1/index.ts` exports `App` including `csv` and `APPS` accepts `csv`; transfer records for csv<->each peer parse unchanged; csv->csv, csv->unknown, and unknown->csv reject with `invalid-contract`; capability record with app `csv` parses and unknown app rejects |
| `CT-JOURNAL-01` | CSV journal record recovery | A CSV→Notepad transfer commits and replays with the same transferId returning the identical stored receipt; a before-receipt crash leaves a pending record that restart recovers committed with the stored revision and exact target bytes; replay after recovery returns the receipt; journal record carries sourceApp csv/targetApp notepad |
| `CT-PAIRS-01` | Six CSV/peer transfer pairs | Both engines: all six ordered pairs commit with exact `Transfer committed: <path> (revision 1)`, exact disk bytes, target tab appears, dirty line names target; replay returns same status, bytes identical, no extra tab/reopen; zero downloads and page errors |
| `CT-DIRTY-01` | Dirty CSV source refusal and save-then-transfer | Both engines: dirty CSV edit refuses CSV→Notepad with the save-first message and writes nothing; Save clears dirty; retry commits exact edited bytes |
| `CT-SAME-01` | Same-app rejection | Both engines: CSV→CSV fails with the different-apps message and writes nothing |
| `CT-BRW-01` | Chromium live behavior | All live stages pass in Chromium with recorded results |
| `CT-BRW-02` | Firefox live behavior | All live stages pass in Firefox with recorded results |
| `CT-PKG-01` | Package build and packaged shell | Two deterministic builds outside checkout with version 0.2.0, 32 entries/31 hashes, updated `launcher/index.html` and `launcher/app.js` matching committed bytes; packaged launcher starts and serves suite `/` containing both `csv` options and `/app.js` containing `csv: "csv"` |
| `CT-REG-01` | Accepted CSV launcher battery | `scripts/check-csv-launcher.mjs` passes at this head with `--peer-root` and browser (16 pass / 0 fail / 0 blocked / 0 unrun) |
| `CT-REG-02` | Accepted MG5 service battery | `scripts/check-mg5.mjs` without browser passes required service/package/self rows with 0 fail/0 blocked; browser/platform rows recorded unrun with reasons |
| `CT-REG-03` | Accepted structured HTML/XML/JSON battery | `scripts/check-structured-html.mjs` without browser passes its Node rows and nested XML/JSON checks with scope allowances |
| `CT-REG-04` | Accepted contracts battery | `scripts/check-contracts.mjs --peer-root <root>` passes with exit 0 and every check pass |
| `CT-SELF-02` | Final self-check | Worktree clean after all batteries, battery bytes tracked and unchanged |

Rows that cannot run on a host are recorded `unrun` or `blocked` with the reason and are never upgraded later.

## Rollback

Revert the phase branch to `63e1a13`: restore the three peer-only transfer options/language map and the README/architecture wording, remove the new handoff/battery, and revert the six recorded scope/regression battery amendments. `git diff --name-only 63e1a13..HEAD` lists only the authorized paths plus this handoff; `CT-SELF-01` asserts it.

## Gate evidence

Pending final gate acceptance; the verification evidence and decision are recorded here when the gate closes.
