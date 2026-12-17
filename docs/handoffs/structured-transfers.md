# Structured Studio transfers (US-007, increment 6)

**Status:** authorized by the Architect on 2026-12-16, open. Base revision `544feb44ce996aa936cc2ebe0aca19915886c648` (tree `49050a0b8b546abf1b481e0b846e5fb595f29879`), the CSV transfers post-merge line.

Requirement: **US-007** (Structured Studio remaining increment), retaining **US-001** workspace/origin authority, **US-003** durable transfer journaling, **US-004** exact-byte document fidelity, and **US-005** inert HTML. This increment makes Structured Studio a transfer source and target alongside the three peer workbenches and CSV in the existing MG5 Transfer pane. Transfers continue to move the source document's saved workspace bytes through the existing durable journal and target adapters' existing open command; no transfer service, API route, adapter, workbench page, or peer change is made beyond the additive app-name allowlists and select/language wiring.

## Scope

Authorized product/docs paths:

- `launcher/index.html` - add `<option value="structured">Structured</option>` to both `#tr-source` and `#tr-target`; keep the four existing options (notepad/markdown/notebook/csv) and every other id/section unchanged.
- `launcher/app.js` - add `structured: "structured"` to `TRANSFER_LANGUAGES`; keep the existing transfer flow and other entries/strings unchanged.
- `launcher/transfer.ts` - add `"structured"` to the local `APPS` journal-record validation allowlist so pending/committed Structured transfer records are recognized by strict same-transferId reads and startup recovery; no other change.
- `contracts/v1/index.ts` - additive contract identity change: add `"structured"` to the exported `App` union and the `APPS` validation enum so transfer/capability records may name the suite-owned Structured app; no record shape, version, or other validation rule changes.
- `README.md` - update the Structured workbench paragraph and roadmap row to say Structured transfers are delivered (raw saved bytes through the durable journal), while tree edits and serializers remain planned. Keep the 0.2.0 release snapshot statement; `docs/release.md` stays unchanged.
- `docs/architecture.md` - update the Structured Studio roadmap row to record increment 6 accepted with the new handoff link; tree edits and serializers remain planned.
- `scripts/check-structured-transfers.mjs` - new independent battery authored by the Architect.
- `docs/handoffs/structured-transfers.md` - this handoff and gate record.

Change-controlled accepted-battery amendments (scope/regression only; no behavioral change):

- `scripts/check-structured-launcher.mjs` and `scripts/check-structured-editing.mjs` - `AUTHORIZED` adds `scripts/check-structured-transfers.mjs` and `docs/handoffs/structured-transfers.md`; no other change.
- `scripts/check-structured-xml.mjs` and `scripts/check-structured-html.mjs` - `integrationPaths` / `allowed` add `scripts/check-structured-transfers.mjs` and `docs/handoffs/structured-transfers.md`; no other change.
- `scripts/check-csv-launcher.mjs` - the structured-family scope predicate adds `scripts/check-structured-transfers.mjs` and `docs/handoffs/structured-transfers.md`; no behavioral row change.
- `scripts/check-csv-transfers.mjs` - `AUTHORIZED` adds `scripts/check-structured-transfers.mjs` and `docs/handoffs/structured-transfers.md` (its exact-allowlist scope check must admit this later Structured increment). Its static option check now requires the CSV-phase four options as a unique subset of the select options (so later additive apps remain valid), and its contract row asserts `csv` appears in the `App` union and rejects unknown apps rather than treating later additive app names as unknown; CSV transfer behavior assertions are unchanged.
- `scripts/check-release-0.2.0.mjs` - `AUTHORIZED` adds `scripts/check-structured-transfers.mjs` and `docs/handoffs/structured-transfers.md`; `FROZEN` keeps the unchanged launcher/contract/battery/platform files (launcher/transfer.ts, contracts/v1/index.ts, and amended structured/CSV batteries are already authorized from the CSV transfers increment); no behavioral row change; tag `v0.2.0` remains immutable ancestor.

**Frozen, do not modify:** `launcher/main.ts`, `launcher/exec.ts`, `launcher/exec.html`, `launcher/exec.js`, all `adapters/**`, all `workbenches/**`, `model/**`, fixtures, `VERSION`, `docs/release.md`, `docs/handoffs/release-0.2.0.md`, `docs/handoffs/csv-transfers.md`, `scripts/package-mg3.mjs`, `scripts/verify-pins.mjs`, `scripts/release-rehearse.mjs`, `scripts/check-structured.mjs`, `scripts/check-csv.mjs`, `scripts/check-csv-calc.mjs`, `scripts/check-mg3.mjs` through `scripts/check-mg7-remediation.mjs`, `opencode.json`, `package.json`, `.gitattributes`. If a frozen file appears to need a change, stop and raise change control.

Out of scope: CSV execution, last-workspace reopening, Structured tree edits/serializers/format conversion, schema validation, DTD/entity expansion, HTML rendering/preview, Structured execution, file-size caps, offline assets, release-version bump, and any change to the three peer workbenches, CSV Studio, or the Structured Standalone/parser behavior.

## Behavior contract

1. **Structured selectable as source and target.** The Transfer pane's `#tr-source` and `#tr-target` selects each show `Structured` (`value="structured"`) in addition to the existing Notepad/Markdown/Notebook/CSV options, and `TRANSFER_LANGUAGES` maps `structured` to the target language identifier `"structured"`. The existing labels/options for the other four apps are unchanged.
2. **Exact-byte Structured transfers.** All eight ordered Structured/other-app pairs work in Chromium and Firefox through the existing shell Transfer UI: Structured to Notepad/Markdown/Notebook/CSV and Notepad/Markdown/Notebook/CSV to Structured. Each commits with the exact clean status `Transfer committed: <path> (revision 1)`, writes the source document's saved bytes exactly, and the target workbench reports the opened target tab. Replaying the same transfer returns the same clean status, leaves bytes identical, and creates no second target tab/reopen side effect. Source bytes for clean pairs are valid for the target: Structured→Notebook uses a JSON file containing a valid notebook envelope named for the target basename; peer→Structured sources contain valid JSON or XML so the Structured target auto-detects and opens cleanly.
3. **Structured target open.** A transfer into a Structured target opens through the existing Structured adapter's `loadBytes` path with its default `auto` format selector; the shell dirty line shows the target basename and the Structured adapter reports clean state after load. No Structured parser, editor, or adapter change is made.
4. **Dirty Structured source guard.** Editing a Structured source so its dirty state is true (without saving) makes a Structured-source transfer refuse with the existing save-first message (`Source is dirty; save it in Structured before transferring, because transfers carry saved bytes.`) and write no target file. Saving the Structured document clears dirty and a subsequent transfer commits the saved edited bytes exactly.
5. **Same-app rejection, journal identity, and boundaries.** Selecting Structured as both source and target fails before any write with `Transfer failed: source and target workbench must be different apps.` `contracts/v1/index.ts` accepts `structured` as an `App` for transfer source/target and capability records (while still rejecting unknown apps and same-app transfers); `launcher/transfer.ts`'s journal-record validation allowlist also accepts `structured`, so Structured journal records survive strict same-transferId reads and startup recovery (a crash before-receipt Structured transfer reconciles committed on restart and replays the stored receipt). The record shape/version is unchanged; the transfer route/method/auth/origin/path/journal/reserved-prefix behavior is otherwise unchanged; no new API route or product dependency is introduced.
6. **Snapshot honesty.** The 0.2.0 release record/tag remains unchanged as the frozen release-gate snapshot; the increment is recorded in the architecture roadmap/README and will be incorporated into the next release gate. The package allowlist stays at 30 runtime inputs (launcher/app.js, launcher/index.html, launcher/transfer.ts, and contracts/v1/index.ts are already inputs), and the package builds deterministically with the updated shell/contracts.

## Roles

- **Architect** (`opencode/deepseek-v4.1-flash-free`): this handoff, accepted-battery scope amendments, new `scripts/check-structured-transfers.mjs`, and gate record.
- **Primary coder** (Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`): `launcher/index.html`, `launcher/app.js`, `launcher/transfer.ts`, `contracts/v1/index.ts`, `README.md`, `docs/architecture.md` edits.
- **QA/QC** (`openai/gpt-6-luna`): independent battery run and hands-on Chromium/Firefox Structured transfer probes on the frozen candidate.
- **Auditor** (Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`): scope, contract, change-control, and evidence review.

## Acceptance evidence

| ID | Check | Expected evidence |
| --- | --- | --- |
| `ST-SELF-01` | Frozen identity, clean tree, exact scope, route and frozen-path boundary | `--expect-head` matches, clean, battery tracked, diff since `544feb4` only authorized paths, frozen product/adapters/workbenches/release snapshot/other batteries unchanged, `launcher/main.ts` routes still read/save only |
| `ST-STATIC-01` | Static shell, language map, docs wiring | Both selects contain `structured` option once and retain the four existing options; `TRANSFER_LANGUAGES` maps all five including `structured:"structured"`; existing shell ids retained; README/architecture updated with no stale "Structured is neither a transfer source nor a transfer target" and with increment 6 links; docs/release.md unchanged |
| `ST-CONTRACT-01` | Contract Structured app identity | `contracts/v1/index.ts` exports `App` including `structured` and `APPS` accepts `structured`; transfer records for structured<->each other app parse unchanged; structured->structured, structured->unknown, and unknown->structured reject with `invalid-contract`; capability record with app `structured` parses and unknown app rejects |
| `ST-PAIRS-01` | Eight Structured/other-app transfer pairs | Both engines: all eight ordered pairs commit with exact `Transfer committed: <path> (revision 1)`, exact disk bytes, target tab appears (CSV/Structured targets clean), replay returns same status, bytes identical, no extra tab/reopen; zero downloads and page errors |
| `ST-DIRTY-01` | Dirty Structured source refusal and save-then-transfer | Both engines: dirty Structured edit refuses Structured→Notepad with the save-first message and writes nothing; Save clears dirty; retry commits exact edited bytes |
| `ST-SAME-01` | Same-app rejection | Both engines: Structured→Structured fails with the different-apps message and writes nothing |
| `ST-BRW-01` | Chromium live behavior | All live stages pass in Chromium with recorded results |
| `ST-BRW-02` | Firefox live behavior | All live stages pass in Firefox with recorded results |
| `ST-JOURNAL-01` | Structured journal record recovery | Structured→Notepad commit then same-transferId replay returns identical stored receipt and journal record sourceApp structured/targetApp notepad; before-receipt crash exits 70 leaving a pending record that restart recovers committed revision 1 with exact target bytes and replay after recovery returns the receipt |
| `ST-PKG-01` | Package build and packaged shell | Two deterministic builds outside checkout with version 0.2.0, 32 entries/31 hashes, updated launcher/contracts hashes matching committed bytes; packaged launcher starts and serves suite `/` containing both `structured` options and `/app.js` containing `structured: "structured"` |
| `ST-REG-01` | Accepted CSV transfers battery | `scripts/check-csv-transfers.mjs` without browser passes required non-browser rows (static/contract/journal/package/CSV launcher/contracts/structured Node/self) with 0 fail/0 blocked; its browser rows are recorded unrun with reasons |
| `ST-REG-02` | Accepted contracts battery | `scripts/check-contracts.mjs --peer-root <root>` passes with exit 0 and every check pass |
| `ST-SELF-02` | Final self-check | Worktree clean after all batteries, battery bytes tracked and unchanged |

Rows that cannot run on a host are recorded `unrun` or `blocked` with the reason and are never upgraded later.

## Gate evidence

Pending final gate acceptance; the verification evidence and decision are recorded here when the gate closes.

## Rollback

Revert the phase branch to `544feb4`: restore the four-app-only transfer selects/language map, revert the two additive `App`/journal allowlist structured entries, restore README/architecture wording, remove the new handoff/battery, and revert the seven recorded scope/regression battery amendments. `git diff --name-only 544feb4..HEAD` lists only the authorized paths plus this handoff; `ST-SELF-01` asserts it.
