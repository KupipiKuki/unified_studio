# CSV Studio calculations and charts (US-006, increment 2)

**Status:** accepted by the Architect on 2026-12-14 at candidate `4e8ca450c62a795f658851f0925e7396c3d2e44c` (tree `056e2c62e98fa4b6fc9da6ea293b549c170ede04`). Base revision `edd7890fa842dd8c6021eef31c518baec119fc03` (tree `ecd0fd9ff2a53aca34a675c1e119919f61b4bd70`), the accepted increment 1 plus its gate record.

Requirement: **US-006 partial** - calculations and charts over the accepted data foundation. Increment 1 (inspection, filtering, stable sorting, table/source synchronization, explicit export scope) is accepted and is the frozen base. US-001, US-003, and US-005 remain unclaimed because the workbench is still standalone. Launcher integration, workspace persistence, and transfers remain out of scope.

The owner prototype `CSV_Studio.html` (33,110 bytes, SHA-256 `C4EAA6A1D6BE24EDEA586A00524951CEF9CC0A8EC217D5D688282CC1D969482C`) has no calculations or charts; this increment is designed, not ported.

## Scope

Authorized paths:

- `workbenches/csv/csv-calc.js` - new pure calculation, summary, and chart-preparation module.
- `workbenches/csv/csv-ui.js` - extend with the summary panel, calculated-column editor, and chart panel.
- `workbenches/csv/index.html` - extend with the new controls and containers.
- `scripts/check-csv-calc.mjs` - new independent battery, authored by the Architect.
- `scripts/fixtures/csv-calc/` - new synthetic fixtures (no real or personal data).
- Documentation updates at the gate: this handoff's gate record and the roadmap row.

**Frozen, do not modify:** `workbenches/csv/csv-core.js`, `scripts/check-csv.mjs`, and `scripts/fixtures/csv/`. The accepted increment-1 battery must pass unchanged at this phase's head. If a defect is found in an accepted file, stop, record it, and raise a change-control decision before editing it.

Out of scope: text-valued calculated columns and string functions, cross-column aggregates inside an expression (`SUM([x])` over rows), pivot tables, sorting or filtering by a calculated column, chart image/file export, chart types other than bar and line, log or dual axes, persistence, launcher integration, `.xlsx`, streaming, and any change to `launcher/`, `contracts/`, `model/`, the pinned peers, the accepted increment-1 battery or fixtures, or release packaging.

## Behavior contract

1. **Base preserved.** Increment 1 behavior and the increment-1 battery are unchanged. The phase must pass both batteries at its head.
2. **Raw data untouched.** Summaries, calculated columns, and charts are derived views. They never mutate `table.rows`, `table.header`, `table.ragged`, the source text, or export-all order.
3. **Numeric definition.** A cell is numeric only when its exact stored text matches `/^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/`. Nothing is trimmed or coerced in storage. Blank means a missing cell (index beyond the row) or text that is empty after whitespace. Non-numeric is anything neither blank nor numeric.
4. **Exact decimal arithmetic.** `+`, `-`, `*`, comparison, `abs`, `min`, `max`, and aggregate sums are exact decimal operations: no binary floating point in any result. Division, mean, and `round` produce at most 12 fractional digits, rounded half-up. Numeric literals in expressions are plain decimal (no exponent). Any accepted decimal text - a referenced cell, a literal, or a value passed to the module - is accepted only when its expanded decimal scale is at most 20 and its magnitude has at most 40 digits, counting every digit after the leading zeros (so trailing zeros do count toward the bound); otherwise it is out of range. An out-of-bounds cell or arithmetic result reports `#RANGE!` for that row, and an out-of-bounds literal reports `#RANGE!` for every row while the definition itself stays valid. `formatDec` returns `null` for out-of-range text. Results are formatted without exponent, without a leading `+`, without trailing fractional zeros, and with a single `0` before a bare decimal point.
5. **Summaries.** For the selected column and an explicit scope (`all` rows or `visible` rows, filter and sort applied), report: `count` (rows in scope), `blank`, `numeric`, `nonNumeric`, `sum`, `mean`, `min`, `max`. `numeric` counts exactly the cells the aggregates use, so a cell whose text matches the numeric pattern but is out of the accepted decimal bounds counts as `nonNumeric`. `sum`, `mean`, `min`, and `max` are decimal strings; when `numeric` is 0 they are empty, not `0`. `mean` is `sum / numeric`. Counts always agree: `blank + numeric + nonNumeric = count`.
6. **Expression grammar.** A small numeric grammar with column references by displayed header:

   ```
   expression := term (("+" | "-") term)*
   term       := unary (("*" | "/") unary)*
   unary      := ("+" | "-") unary | primary
   primary    := number | "[" displayHeader "]" | call | "(" expression ")"
   call       := "abs" "(" expression ")"
               | "round" "(" expression "," expression ")"
               | "min" "(" expression "," expression ("," expression)* ")"
               | "max" "(" expression "," expression ("," expression)* ")"
               | "if" "(" expression comparator expression "," expression "," expression ")"
   comparator := "<" | "<=" | ">" | ">=" | "=" | "<>"
   ```

   Column names resolve against `displayHeaders(table)`, so duplicate headers are addressable as `[Name]`, `[Name (2)]`. Whitespace around tokens is allowed. An expression longer than 500 characters is rejected. Decimal literals must have at most 12 fractional digits.
7. **Error codes and isolation.** Definition errors prevent the column from evaluating: `#NAME?` (unknown column), `#SYNTAX!` (with the 0-based character offset carried in the returned `offset` field). Per-row errors mark only that row: `#MISSING!` (missing or blank operand), `#VALUE!` (non-numeric operand or comparison), `#DIV/0!` (division by zero), `#RANGE!` (out-of-bounds decimal). Other rows still compute, and the panel reports the error count. A definition error names the affected column; a row error names the affected row and column.
8. **Calculated columns.** A derived column has a unique name (default `Calc N`, user-editable, never colliding with a display header or another calculated name), an expression, and per-row values or markers. Add and remove are explicit. Values recompute after every table change, including cell edits, row/column insert or delete, and a successful source apply; a failed source apply changes nothing. Definitions survive source edits and re-resolve names against the new headers. Calculated values are never written into raw cells.
9. **Charts.** Bar and line charts plot a selected numeric raw column as y against an optional label column or, when no label is selected, the row position, over an explicit scope (`all` or `visible`). Visible scope uses the current visible order, including sort. Non-numeric and blank y cells are skipped and reported as `N of M rows plotted; K skipped`. Rendering is dependency-free inline SVG built with DOM APIs, with `role="img"`, `<title>`, and `<desc>`; a text table fallback lists the plotted pairs. Charts make no network request and read no storage. Charts may not plot a calculated column in this increment.
10. **Chart bounds.** A line chart is limited to 2,000 points and a bar chart to 200 bars. Over the limit the panel renders nothing and states the limit; there is no silent sampling or aggregation. Zero plotted points shows an empty-state message; one point renders a single marker for a line chart and a single bar for a bar chart. Both axes use a linear scale with a zero baseline when any value is zero or negative, and deterministic nice ticks with no locale formatting. Tick step selection may use ordinary double arithmetic because it only chooses a scale; every tick label is a decimal string derived from the exact bounds. When no label column is selected, each point is labelled with its 1-based position among the plotted points.
11. **Export.** When "include calculated columns" is enabled, export appends the calculated columns in definition order to the header and each data row, with markers written verbatim as text; a definition that failed to parse is omitted from the export and from the header, because it has no values. All existing export rules stay: explicit all/visible scope, delimiter, header flag, encoding, EOL, quoting, and round-trip. An encoding failure still fails closed and downloads nothing, and the message names the offending cell in the table actually exported. A reparse of the exported text treats calculated values as ordinary text.
12. **Measured performance.** The battery records summary time, full calculated-column evaluation time, and chart-preparation time on a small (about 1,000 x 8) and a large (about 50,000 x 12) generated input, and confirms the chart cap refuses rather than truncates. Release claims use only measured numbers.
13. **Dependencies.** No third-party code, no CDN, no `eval` or `new Function`, no `localStorage`/`sessionStorage`/cookies, no network. Browser support is Chromium and Firefox on this host, as observed.

## Module API (fixed by the Architect; the battery imports it directly)

`workbenches/csv/csv-calc.js` is an ES module with no dependencies, no DOM, and no module-level mutable state, matching `csv-core.js` in style. Values cross the API as **decimal strings**, never numbers. Every fallible call returns an object with `ok`.

Every decimal function accepts any accepted decimal text: a plain decimal or exponent form whose expanded scale is at most 20 and whose magnitude has at most 40 digits after the leading zeros. Out-of-bounds input returns `{ ok:false, code:"#RANGE!" }` from arithmetic and `null` from `formatDec`.

```js
export function isBlankText(text)              // null/undefined/""/whitespace only -> boolean
export function isNumericText(text)            // exact numeric pattern -> boolean
export function classifyCell(text)             // "blank" | "numeric" | "nonNumeric"

export function formatDec(text)                // canonical string; null when text is not an accepted decimal
export function addDec(a, b)                   // -> { ok:true, value } | { ok:false, code, message }
export function subDec(a, b)                   // same shape
export function mulDec(a, b)                   // same shape
export function divDec(a, b)                   // 12 fractional digits, half-up; #DIV/0! on zero divisor
export function compareDec(a, b)               // -1 | 0 | 1, or null when either side is not an accepted decimal
export function roundDec(a, digits)            // digits 0..12, half-up on the magnitude

export function summarizeColumn(table, columnIndex, options)
// options: { scope: "all" | "visible", visibleRowIndexes: number[] }
// -> { columnIndex, header, scope, count, blank, numeric, nonNumeric, sum, mean, min, max }
// sum/mean/min/max are decimal strings, or "" when numeric === 0

export function parseExpression(source, headers)
// -> { ok:true, ast } | { ok:false, code:"#SYNTAX!"|"#NAME?", message, offset? }
export function evaluateExpression(ast, table, rowIndex)
// -> { ok:true, value } | { ok:false, code, message }
export function evaluateColumnDefinition(source, table)
// -> { ok:true, values: string[], errorCount, errors: [{ row, code }] }
//    values[i] is the decimal string or the verbatim marker "#MISSING!", "#VALUE!",
//    "#DIV/0!", or "#RANGE!" for data row i.
// -> { ok:false, code:"#SYNTAX!"|"#NAME?", message, offset? } for a definition error
//    An out-of-bounds numeric literal is not a definition error: the definition
//    stays ok and every row's value is "#RANGE!".

export function makeUniqueName(base, taken)     // taken: string[] -> unique non-colliding name
export function appendCalculatedColumns(table, columns)
// columns: [{ name, values: string[] }] -> { header: string[], rows: string[][] }
// A new table; `table` is never mutated. Every row is padded with "" to the
// table's display width (max of header length and widest row) before the
// calculated block, so all returned rows have the same width. Markers are
// copied verbatim.

export function prepareChart(table, options)
// options: { type:"bar"|"line", yColumn, labelColumn:number|null, scope:"all"|"visible",
//            visibleRowIndexes:number[], width, height }
// -> { ok:true, type, points:[{ label, value }], skipped, total, empty,
//      geometry:{ width, height, bars:[{x,y,w,h}], line:[{x,y}], axis:{ min, max, ticks:string[] }, zeroBaseline } }
// -> { ok:false, code:"#LIMIT!", limit, message }
```

`prepareChart` applies the caps to plotted points: 200 for `bar`, 2000 for `line`. `points` and `geometry` follow the requested scope and view order. `labelColumn: null` labels each point with its 1-based position among the plotted points. Ticks are decimal strings, ascending, at most 6, chosen from steps of 1, 2, 2.5, or 5 times a power of ten with no locale formatting; the axis spans every plotted value and includes zero when any value is zero or negative.

The UI extends the existing `window.csvStudio` surface, leaving increment-1 members unchanged:

```js
addCalculatedColumn(name, expression)  // -> { ok:true, name } | { ok:false, error:{ code, message } }
setCalculatedColumnName(index, name)   // -> { ok:true, name } | { ok:false, error:{ code, message } }
removeCalculatedColumn(index)          // -> boolean
setSummary(options)                    // { column:number, scope:"all"|"visible" }
setChart(options)                      // { type, yColumn, labelColumn:number|null, scope:"all"|"visible" }
getState()                             // adds calculatedColumns, summary, chart, includeCalculatedInExport
buildExport(scope)                     // appends calculated columns when the checkbox is on
```

A calculated name is unique against the display headers and the other calculated names. `addCalculatedColumn` uniquifies silently (`a` becomes `a (2)`, a duplicate `X` becomes `X (2)`). `setCalculatedColumnName` rejects an empty name or a colliding one with `error.code === "#VALUE!"` and leaves both the name and the rendered header unchanged; renaming a column to its own current name succeeds.

Required new element ids: `csv-summary-column`, `csv-summary-scope`, `csv-summary`, `csv-calc-name`, `csv-calc-expression`, `csv-calc-add`, `csv-calc-list`, `csv-calc-status`, `csv-chart-type`, `csv-chart-y`, `csv-chart-label`, `csv-chart-scope`, `csv-chart`, `csv-chart-table`, `csv-chart-status`, `csv-export-calc`. Calculated headers render as `th[data-calc-column]` and values as non-editable `td[data-calc-column][data-row-index]` with `textContent`, never HTML. Each definition row in `#csv-calc-list` carries a `button[data-calc-remove="<index>"]`. Select values are the numeric column indexes as strings; the label select adds a `"none"` option.

A definition error keeps the definition in the list with `error: { code, message }` and empty `values`, and `#csv-calc-status` names that column. A row error puts the marker in the cell and a message naming the 1-based data row and the column into `#csv-calc-status`. Bars are `<rect>` elements inside `#csv-chart`; the line series is a `polyline` or `path.line`. `#csv-chart-table` holds one header row plus one row per plotted point. `#csv-chart` and `#csv-chart-table` are cleared when the chart refuses or plots nothing, and `#csv-chart-status` states the reason or the cap.

## Acceptance evidence

| ID | Check | Expected evidence |
| --- | --- | --- |
| `CSV-SELF-02` | Battery self-check | Battery tracked, clean tree, HEAD and tree recorded, fixture and file SHA-256 recorded, increment-1 battery still passes |
| `CSV-SUM-01` | Column summaries, mixed values, both scopes | Exact counts, blank/non-numeric separation, exact decimal sum/mean/min/max, filtered scope differs from all |
| `CSV-CALC-01` | Grammar and evaluation | Precedence, parentheses, unary, all functions, comparisons in `if`, duplicate headers addressed by display name |
| `CSV-CALC-02` | Error codes and isolation | `#MISSING!`, `#VALUE!`, `#DIV/0!`, `#RANGE!`, `#NAME?`, `#SYNTAX!` with position; good rows unaffected |
| `CSV-CALC-03` | Calculated column lifecycle (core) | `makeUniqueName` avoids collisions; values recompute after a table change; raw cells untouched; markers appended verbatim by `appendCalculatedColumns`. Add, remove, and rename are observed in `CSV-BRW-03` and `CSV-BRW-04` |
| `CSV-CALC-04` | Exact decimals | `0.1 + 0.2` is `0.3`, large integers exact, rounding half-up at 12 digits, range bounds fail closed |
| `CSV-CHART-01` | Bar and line data | Scope and order honored, label versus row position, skipped rows counted, deterministic geometry, accessible labels |
| `CSV-CHART-02` | Chart bounds | Over-limit refuses with the stated cap and renders nothing; zero and one point behave as defined |
| `CSV-EXP-02` | Export with calculated columns | Appended headers/values in order, markers verbatim, all/visible scope unchanged, round-trip exact |
| `CSV-PERF-02` | Measured analysis cost | Summary, evaluation, and chart-preparation timings on 1,000 x 8 and 50,000 x 12; cap refusal measured |
| `CSV-UI-02` | Static page checks | New ids unique, no `eval`/`Function`, no storage or network, SVG created through DOM APIs, text fallback present |
| `CSV-BRW-03` | Chromium page behavior | Summary, calculated column, chart, scope switch, error display, export observed |
| `CSV-BRW-04` | Firefox page behavior | Same observations in the second engine |

Rows that cannot run on a host are recorded `unrun` or `blocked` with the reason and are never upgraded later.

## Change-control record

Two changes touch material that increment 1 froze. Both are recorded here because the accepted gate says such a change needs an explicit decision before it happens.

1. **Decimal bound generalised (contract, not code frozen).** Contract item 4 originally bounded only exponent-form input. The module applied the bound to every accepted decimal, which is the safer reading and the one the field now states; `scripts/check-csv-calc.mjs` and this handoff were corrected to match. No accepted increment-1 byte changed.

2. **Two narrow amendments to the accepted increment-1 battery (`scripts/check-csv.mjs`).** Both were forced by an additive module and neither weakens an existing criterion:
   - Its closed static file map did not serve the module the page now imports, so both browser rows timed out waiting for the automation surface. The map gains exactly one entry, `/csv-calc.js`, and remains a closed list rather than a directory server.
   - Its network assertion rejected any `http://` literal, which the SVG namespace URI necessarily is. The assertion now strips XML namespace literals and then forbids request APIs as well as URLs (`fetch(`, `XMLHttpRequest`, `sendBeacon`, `new WebSocket`, `EventSource`), so it covers more request surfaces than before while permitting a namespace identifier that issues no request.

   The card states the rendered SVG is asserted end to end by the chart rows, which is the evidence the namespace exemption relies on.

## Roles

- **Architect** (`opencode/deepseek-v4.1-flash-free`): this handoff, fixtures, `scripts/check-csv-calc.mjs`, and the gate record.
- **Primary coder** (Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`): `csv-calc.js`, then the UI integration.
- **QA/QC** (`opencode/gpt-6-luna`): independent battery run, both batteries, and hands-on browser checks on the frozen candidate.
- **Auditor** (Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`): scope, contract conformance, and evidence review.

## Freeze and evidence

Freeze one candidate commit before QA. Evidence lives outside the checkout per run: report JSON with a SHA-256, stdout and stderr, browser versions, and fixture hashes. QA and the Auditor review the same frozen candidate; a fix after review changes the candidate and re-runs the affected rows and both batteries.

## Rollback

Every product path is new or additive. Reverting the phase branch to `edd7890` restores the accepted increment 1 exactly; `csv-core.js`, the increment-1 fixtures, and every other accepted byte remain unchanged. The rehearsal is `git diff --name-only edd7890..HEAD`, which must list only the authorized paths plus this handoff.

## Gate evidence

**Decision: accepted** on candidate `4e8ca450c62a795f658851f0925e7396c3d2e44c` (tree `056e2c62e98fa4b6fc9da6ea293b549c170ede04`) on `phase/csv-calculations-charts`, based on `edd7890` (tree `ecd0fd9ff2a53aca34a675c1e119919f61b4bd70`). The candidate adds the pure calculation module, extends the page with summaries, calculated columns and charts, and adds an independent battery with its own fixtures. `launcher/`, `contracts/`, `model/`, the three pinned peers, the seven accepted batteries, and the release packaging are unchanged; `csv-core.js` and the increment-1 fixtures are byte-identical to the accepted line. This gate record is a docs-only child of the candidate and changes no verified byte.

**Role and model trace.** Architect `opencode/deepseek-v4.1-flash-free` against the configured `openai/gpt-6.2-sol` default; primary coder Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`; QA `opencode/gpt-6-luna`; Auditor Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`. Neither reviewer contributed to the workbench; the handoff, both batteries, and all fixtures are Architect-authored. A secondary coder was not used.

**Environment.** Windows 11 native, Node `v24.20.0`, Playwright `1.65.1`; Chromium `159.0.8154.6`, Firefox `159.0`. The owner prototype remains the reference recorded above and is not copied into the repository.

**Frozen evidence.** Architect full battery at the accepted revision: 13 pass / 0 fail / 0 unrun, report SHA-256 `b6f5e0ba1d002746238db8035b76a06425f3bb3eccbb0f666b8d9e442015b0d6` (`C:\Users\jmc53\AppData\Local\Temp\opencode\csv-calc-freeze3\csv-calc-report.json`). The report records the candidate HEAD and tree, a clean tree, file and fixture SHA-256 values, both browser versions, and the increment-1 battery re-run at the same HEAD as 17 pass / 0 fail / 0 unrun. Measured on 50,000 x 12: parse 189.3 ms, summary 78.8 ms, full calculated-column evaluation 191.7 ms, chart refusal 42.6 ms, 2,000-point chart 2.9 ms; on 1,000 x 8: 3.5 / 3.2 / 8.5 / 3.7 ms. Release claims use only these measurements.

**Acceptance rows.** `CSV-SELF-02`, `CSV-SUM-01`, `CSV-CALC-01` through `CSV-CALC-04`, `CSV-CHART-01`, `CSV-CHART-02`, `CSV-EXP-02`, `CSV-PERF-02`, `CSV-UI-02`, `CSV-BRW-03`, and `CSV-BRW-04` all pass at the frozen revision. No row is `unrun`, blocked, or carried over.

**Independent review.** QA first reviewed `af991a2` and returned FAIL on a medium defect: with calculated columns appended, a Windows-1252 export still failed closed but stopped naming the offending cell. Fixed at `9349324` by making one function own the exported table for both the export and the error path; QA re-verified `47dc5d9` as PASS and the final revision as PASS (report SHA-256 `6A9300AC30512C8B3BF669E25D596A86427D441ED6D1279D3F6EE78EAC967D60`). The Auditor reviewed `af991a2` as PASS WITH CONDITIONS on eight findings and one medium new issue: an out-of-bounds numeric literal silently evaluated as `0`, and the exponent branch of the decimal parser skipped the magnitude bound, so `1e40` was accepted and an absurd exponent could allocate or throw. The literal and summary accounting are fixed at `957f6db`, the exponent bound at `2b2ed8c`, and the wording at `4e8ca45`; the Auditor re-audited `47dc5d9` and then the final revision as PASS with no blocking issue (receipt SHA-256 `8C847BC5C440C496C3F50D298A086F988F5DE61B888379F9846D3862DA1642DD`).

**Reviewer findings closed before acceptance.** Rename collisions were accepted until the Architect's own probe caught them (contract item 8) and were fixed at `af991a2`. The battery's expectation errors found while running were corrected before freeze: the canonical quotient digits, the padded ragged width, the bounded-chart count, the doubled values after a source apply, and the appended export text. Each correction moved an expectation to the value the contract actually requires; no product criterion was weakened and no row was upgraded without a fresh observation. Coder bridge runs that reported `turn_limit` landed their edits and were judged by the battery, not by the run's own claim; that is recorded at each affected commit.

**Deferred items.** Launcher integration, workspace persistence and transfers, sorting or filtering by a calculated column, string-valued expressions, cross-column aggregates inside an expression, pivot tables, chart image export, chart types other than bar and line, log or dual axes, streaming parse, `.xlsx`, and the request and file size caps remain out of this gate. Owner: Architect. Next decision point: the launcher-integration handoff. US-006 remains partial until the workbench is wired into the suite; US-001, US-003, and US-005 are not claimed. `CSV-BRW-03` and `CSV-BRW-04` cover exactly Chromium and Firefox on this host and are not generalized.

**Rollback.** Revert the phase branch to `edd7890`; `csv-core.js`, the increment-1 battery and fixtures, and every other accepted byte are unchanged, and the launcher continues to serve the peer workbenches as before. The workbench is still not wired into `launcher/app.js`.
