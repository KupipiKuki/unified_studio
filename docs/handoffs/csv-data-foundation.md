# CSV Studio data foundation (US-006, increment 1)

**Status:** accepted by the Architect on 2026-12-13 at candidate `06fc4c65571fb4c8a8228bb6afdd55c19962c2a1` (tree `aefb135036386d42effe8ab6f1db6cc1103c90e4`). Base revision `3a93638` (tree `74f7d8f1cfa84efcaa1a80e0ebb2590ca63aef7d`); product paths are byte-equal to the accepted line `e8ef05e`, so this phase starts from the accepted migration state plus workflow tooling only.

Requirements: **US-006 partial** - tabular inspection, filtering, sorting, and explicit export scope. US-006's calculations and charts are **not** in this gate; they follow in increment 2. US-001, US-003, and US-005 are not claimed here because the workbench is standalone, not yet wired to the launcher's workspace and transfer services. US-008 browser rows are recorded for the engines actually run, and a row that was not run stays `unrun`.

This is the increment that fixes the prototype's known baseline facts: it sorts the underlying body, exports all rows regardless of filters, and always writes CRLF. The contract below replaces each of those behaviors deliberately.

## Scope

Authorized new paths only:

- `workbenches/csv/csv-core.js` - pure, importable parsing, serialization, filtering, sorting, and encoding core.
- `workbenches/csv/index.html` and `workbenches/csv/csv-ui.js` - the standalone workbench page.
- `scripts/fixtures/csv/` - synthetic fixtures (no real or personal data).
- `scripts/check-csv.mjs` - independent battery, authored by the Architect.
- Documentation updates at the gate: this handoff's gate record and the roadmap row.

The prototype reference is the owner-supplied `CSV_Studio.html`, 33,110 bytes, SHA-256 `C4EAA6A1D6BE24EDEA586A00524951CEF9CC0A8EC217D5D688282CC1D969482C`, verified against the owner's copy on 2026-12-13. It is **not** copied into the repository; the contract below is the specification and the battery is the evidence.

Out of scope: column summaries and calculated columns, typed expressions, charts, launcher integration, workspace persistence and transfers, `.xlsx`, statistical or heuristic encoding detection beyond the declared rule (a UTF-8 BOM means UTF-8; otherwise strict UTF-8, with a Windows-1252 fallback only when the bytes are not valid UTF-8), streaming parse beyond the measured sizes, and any change to `launcher/`, `contracts/`, `model/`, the pinned peers, the accepted batteries, or release packaging.

## Behavior contract

1. **Raw text model.** The parsed table holds the field text exactly as decoded. No numeric, date, or boolean coercion anywhere, and no whitespace trimming. Leading zeros and high-precision integers survive the table, the source view, and export.
2. **Parsing.** RFC 4180 quoting with doubled quotes, four delimiters (comma, semicolon, tab, pipe), an optional header row, quoted multiline cells, and CRLF, LF, or CR record endings. A trailing record terminator does not create an empty final row.
3. **Ragged rows.** A row shorter or longer than the header keeps every field. The table view pads to the widest row, and the parse result records the affected row indexes. No field is dropped and no row is dropped.
4. **Headers.** With headers on, duplicate names receive stable, visible display names (`Name`, `Name (2)`, ...). The exported header record keeps the original text; display disambiguation is view-only. With headers off, the first record is data.
5. **Malformed input.** An unterminated quoted field or a stray quote after a closing quote is a parse failure with line and column. The UI keeps the previously parsed table and source, reports that the edit was not applied, and exports only the prior state. A failed parse never replaces a good table with a partial one.
6. **Encoding.** Decode UTF-8 with or without a BOM byte order mark and Windows-1252. A UTF-8 BOM is stripped from the first header field only and is not treated as data. The declared auto rule is deterministic, not statistical: a UTF-8 BOM means UTF-8; otherwise strict UTF-8, falling back to Windows-1252 only when the bytes are not valid UTF-8. Export in UTF-8 (BOM optional) or Windows-1252 using a declared mapping; a character that cannot be represented in Windows-1252 fails closed with the cell and character.
7. **View order.** Filtering and sorting produce a permutation of row indexes. The underlying table, source text, and export-all order are never mutated by a view operation. Sorting is stable: equal keys keep their prior relative order. Sorting compares the declared field text, with numeric-aware comparison only when the user selects the numeric mode, and mixed or empty values sort deterministically.
8. **Export scope.** The user explicitly chooses **all rows** (table order) or **filtered view** (current view order including sort). Export applies the declared delimiter, header flag, encoding, and line ending: CRLF by default, LF optional.
9. **Round-trip.** Exporting all rows and re-parsing with the same delimiter and header flag yields the same field values, including quoted delimiters, embedded newlines, and doubled quotes.
10. **Table/source synchronization.** The current table serializes into the source view with per-field character offsets. Selecting a cell selects that exact source range. Editing the source text re-parses and replaces the table only on success. The source view is editable and the table view is editable; both edit the same table through the same commit path.
11. **Undo.** At least 20 steps of undo for cell edits and row/column insert or delete, restoring both the table and the view state the step had.
12. **Measured performance.** The battery records parse, filter, sort, and export timings for a small (about 1,000 x 8) and a large (about 50,000 x 12) generated input. The release note claims only the measured numbers and the declared supported size follows from them.

## Acceptance evidence

| ID | Check | Expected evidence |
| --- | --- | --- |
| `CSV-PARSE-01` | Quoted delimiters, multiline cells, doubled quotes | Field values exact; record count exact; CR/LF/CRLF inputs agree |
| `CSV-PARSE-02` | Ragged rows | Every field preserved; view padded; rows flagged |
| `CSV-PARSE-03` | Duplicate headers | Display names stable and unique; exported header text unchanged |
| `CSV-PARSE-04` | Leading-zero identifiers and high-precision integers | Exact text in table, source, and export |
| `CSV-PARSE-05` | Four delimiters and header toggle | Each parses correctly; header off treats the first record as data |
| `CSV-ENC-01` | UTF-8 BOM, Windows-1252 decode and encode | BOM stripped from header only; 1252 round-trip exact; unmappable character fails closed |
| `CSV-MAL-01` | Malformed source | Parse error with line/column; prior table and export retained; edit reported unapplied |
| `CSV-VIEW-01` | Global and column filters, filter plus sort | Correct visible rows; underlying order and export-all unchanged |
| `CSV-SORT-01` | Stable sort | Equal keys keep prior order; view only; source order unchanged |
| `CSV-EXP-01` | All versus filtered export, delimiter, encoding, EOL | Declared bytes; filtered export in view order; round-trip exact |
| `CSV-SYNC-01` | Cell selection and source edit | Exact source range selected; successful edit reparses; failed edit keeps the table |
| `CSV-UNDO-01` | Undo depth | Twenty steps restore previous table and view state |
| `CSV-PERF-01` | Small and large inputs | Measured timings recorded; support claim matches the measurement |
| `CSV-BRW-01` | Chromium, standalone page | Render, sort, filter, export scope, malformed retention observed in the browser |
| `CSV-BRW-02` | Firefox, standalone page | Same observations in the second engine |
| `CSV-SELF-01` | Battery self-check | Battery tracked, clean tree, HEAD and tree recorded, fixture SHA-256 recorded |

Rows that cannot run on a host (for example, no Playwright module) are recorded `unrun` or `blocked` with the reason and are **not** upgraded later.

## Roles

- **Architect** (`openai/gpt-6.2-sol`): this handoff, the fixture specification, the independent `scripts/check-csv.mjs`, and the gate record. Does not implement the workbench.
- **Primary coder and preparer** (Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`): `csv-core.js`, `index.html`, `csv-ui.js`.
- **QA/QC** (`opencode/gpt-6-luna`): independent battery run plus hands-on browser checks on the frozen candidate.
- **Auditor** (Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`): scope, contract conformance, and evidence review.

No secondary-coder contribution is planned; if a spike becomes necessary, it is scoped in this handoff before it starts. Reviewer models differ from the implementing model.

## Freeze and evidence

Freeze one candidate commit before QA. Evidence lives outside the checkout per run: report JSON with a SHA-256, stdout and stderr, browser versions, and the fixture hashes. QA and the Auditor review the same frozen candidate; a fix after review changes the candidate and re-runs the affected rows.

## Rollback

Every product path is new (`workbenches/csv/`, `scripts/fixtures/csv/`, `scripts/check-csv.mjs`). Reverting the phase branch restores the base `3a93638`, which is already byte-equal to the accepted line `e8ef05e` on every product path. The phase line additionally carries the workflow tooling commits (`docs/opencode-workflow.md`, `scripts/vibe-coder.ps1`) that predate this phase and are not part of the increment. The rehearsal is

```
git diff --name-only e8ef05e..HEAD -- . ':(exclude)docs/opencode-workflow.md' ':(exclude)scripts/vibe-coder.ps1'
```

and must list only the authorized new paths plus this handoff. No launcher, contract, model, peer, packaging, or accepted-battery byte changes.

## Gate evidence

**Decision: accepted** on candidate `06fc4c65571fb4c8a8228bb6afdd55c19962c2a1` (tree `aefb135036386d42effe8ab6f1db6cc1103c90e4`) on `phase/csv-data-foundation`, based on `3a93638` (tree `74f7d8f1cfa84efcaa1a80e0ebb2590ca63aef7d`). The candidate adds the standalone CSV workbench, its pure core, the synthetic fixtures, and the independent battery. `launcher/`, `contracts/`, `model/`, the three pinned peers, the seven accepted batteries, and the release packaging are byte-identical to their accepted revisions; the only non-CSV paths in the phase are the pre-phase workflow tooling named under Rollback. This gate record is a docs-only child of the candidate and changes no verified byte.

**Role and model trace.** Architect `opencode/deepseek-v4.1-flash-free` against the configured `openai/gpt-6.2-sol` default; primary coder Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`; QA `opencode/gpt-6-luna`; Auditor Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`. Neither reviewer contributed to the workbench; the battery and fixtures are Architect-authored. A secondary coder was not used.

**Environment.** Windows 11 native, Node `v24.20.0`, Playwright `1.65.1`; Chromium `159.0.8154.6`, Firefox `159.0`. The prototype reference remains the owner-supplied `CSV_Studio.html`, 33,110 bytes, SHA-256 `C4EAA6A1D6BE24EDEA586A00524951CEF9CC0A8EC217D5D688282CC1D969482C`; it is not copied into the repository.

**Frozen evidence.** Architect full battery at the accepted revision: 17 pass / 0 fail / 0 unrun, report SHA-256 `56c8b276647847a7b2e04940652474b6f52fd3a8b7361356fcd0e9061c29199a` (`C:\Users\jmc53\AppData\Local\Temp\opencode\csv-verify-freeze3\csv-report.json`). The report records the candidate HEAD and tree, a clean tree, file and fixture SHA-256 values, browser versions, and measured timings. Measured on 50,000 x 12: parse 274.5 ms, filter 47.8 ms, sort 21.4 ms, export 126.0 ms (5,216,718 bytes); on 1,000 x 8: 5.2 / 1.3 / 0.7 / 4.8 ms. The declared supported size follows from these measurements only.

**Acceptance rows.** `CSV-SELF-01`, `CSV-PARSE-01` through `CSV-PARSE-05`, `CSV-ENC-01`, `CSV-MAL-01`, `CSV-VIEW-01`, `CSV-SORT-01`, `CSV-EXP-01`, `CSV-SYNC-01`, `CSV-PERF-01`, `CSV-UI-01`, `CSV-BRW-01`, `CSV-BRW-02`, and `CSV-UNDO-01` all pass at the frozen revision. No row is `unrun`, blocked, or carried over.

**Independent review.** QA first reviewed `6e2d3cb5` and returned FAIL on a medium defect: a failed source edit retained the malformed draft in the textarea while the table was kept. The defect violates behavior contract item 5 and is fixed at `18b3545` (restore the last good source and selection on failure), with the malformed row now asserting the restore; QA re-verified `607d5d9` as PASS and the final revision as PASS (report SHA-256 `9ec66f1e732ba76ffb60e0889d157e43d5ea235e681db43dd4ee19e79971096b`, `C:\Users\jmc53\AppData\Local\Temp\opencode\qa-csv-final-20261213T020000\csv-report.json`). The Auditor reviewed `607d5d9` as PASS and returned four low observations: open-ended auto-decoding wording, a Chromium-only undo row, the empty and CRLF fixtures hashed but unparsed, and no assertion that a cell edit refreshes the source view. All four are closed at `06fc4c65` by an explicit deterministic decoding rule in this handoff, an undo row derived from both engines, direct parses of both fixtures, and a source-refresh assertion. The Auditor re-audited the final revision as PASS (receipt SHA-256 `A9FA7DDEA9BAFFB74B423F0E3A48A27050DFEC85B725A77207186B5ED253D568`, `C:\Users\jmc53\AppData\Local\Temp\opencode\csv-audit-ev3\mistral-audit-20261213-220755.json`). An earlier Auditor attempt at `6e2d3cb5` hit its turn limit without a verdict; it is retained as an attempt, not a review, and the bounded rerun is the recorded audit.

**Verifier defects corrected before freeze.** Running the battery exposed defects in the battery itself, not the product: a record-index expectation, CRLF preserved inside a quoted field, a ragged index, a missing fixture reload before the filter rows, and a misleading export-detail string. Each is corrected in its own commit; no product criterion was weakened, and the corrected rows are the ones recorded above. The Architect also found and had fixed a contract gap before freeze: the parse result did not record ragged row indexes (contract item 3), added at `a32128c` with the battery asserting the indexes.

**Deferred items.** Increment 2 (column calculations, typed expressions, and charts), launcher integration, workspace persistence and transfers, streaming parse, `.xlsx`, and the request/file size caps remain out of this gate. Owner: Architect. Next decision point: the increment 2 handoff. US-006 remains partial until calculations and charts are accepted; US-001, US-003, and US-005 are not claimed by a standalone workbench. `CSV-BRW-01` and `CSV-BRW-02` cover exactly Chromium and Firefox on this host and are not generalized to other engines.

**Rollback.** Revert the phase branch to `3a93638`; no accepted byte changes, and the launcher continues to serve the peer workbenches as before. The workbench was never wired into `launcher/app.js`.
