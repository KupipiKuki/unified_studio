# CSV Studio data foundation (US-006, increment 1)

**Status:** authorized by the Architect on 2026-12-13, open. Base revision `3a93638` (tree `74f7d8f1cfa84efcaa1a80e0ebb2590ca63aef7d`); product paths are byte-equal to the accepted line `e8ef05e`, so this phase starts from the accepted migration state plus workflow tooling only.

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
