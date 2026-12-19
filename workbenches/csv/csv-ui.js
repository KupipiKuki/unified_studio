// csv-ui.js — CSV workbench UI: toolbar, editable grid, source view.
// All state is in memory; every table change re-renders both views.
// All cell values are inserted as text (element.value / textContent), never HTML.

import * as core from "./csv-core.js";
import * as calc from "./csv-calc.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const EOL_LABELS = { "\r\n": "CRLF", "\n": "LF", "\r": "CR" };
const DELIMITERS = [",", ";", "\t", "|"];
const UNDO_LIMIT = 30; // contract requires at least 20

const els = {
  file: document.getElementById("csv-file"),
  delimiter: document.getElementById("csv-delimiter"),
  header: document.getElementById("csv-header"),
  importEncoding: document.getElementById("csv-import-encoding"),
  filter: document.getElementById("csv-filter"),
  sortMode: document.getElementById("csv-sort-mode"),
  exportEncoding: document.getElementById("csv-export-encoding"),
  exportBom: document.getElementById("csv-export-bom"),
  eol: document.getElementById("csv-eol"),
  exportScope: document.getElementById("csv-export-scope"),
  export: document.getElementById("csv-export"),
  addRow: document.getElementById("csv-add-row"),
  addCol: document.getElementById("csv-add-col"),
  deleteRow: document.getElementById("csv-delete-row"),
  deleteCol: document.getElementById("csv-delete-col"),
  undo: document.getElementById("csv-undo"),
  table: document.getElementById("csv-table"),
  source: document.getElementById("csv-source"),
  applySource: document.getElementById("csv-apply-source"),
  status: document.getElementById("csv-status"),
  error: document.getElementById("csv-error"),
  summaryColumn: document.getElementById("csv-summary-column"),
  summaryScope: document.getElementById("csv-summary-scope"),
  summary: document.getElementById("csv-summary"),
  calcName: document.getElementById("csv-calc-name"),
  calcExpression: document.getElementById("csv-calc-expression"),
  calcAdd: document.getElementById("csv-calc-add"),
  calcList: document.getElementById("csv-calc-list"),
  calcStatus: document.getElementById("csv-calc-status"),
  chartType: document.getElementById("csv-chart-type"),
  chartY: document.getElementById("csv-chart-y"),
  chartLabel: document.getElementById("csv-chart-label"),
  chartScope: document.getElementById("csv-chart-scope"),
  chart: document.getElementById("csv-chart"),
  chartStatus: document.getElementById("csv-chart-status"),
  chartTable: document.getElementById("csv-chart-table"),
  exportCalc: document.getElementById("csv-export-calc"),
  schema: document.getElementById("csv-schema"),
  schemaFile: document.getElementById("csv-schema-file"),
  validateButton: document.getElementById("csv-validate"),
  validationStatus: document.getElementById("csv-validation-status"),
  validation: document.getElementById("csv-validation"),
};

const state = {
  table: null,          // { header, rows, delimiter, eol, encoding } from core.parseDelimited
  visibleRowIndexes: [],// data-row indexes into table.rows, in current view order
  filter: "",           // global filter text
  columnFilters: {},    // column index -> substring
  sort: null,           // { column, direction } | null
  selected: null,       // { rowIndex, columnIndex } in data-row coordinates
  dirty: false,
  parseError: null,
  sourceText: "",
  sourceOffsets: [],    // from core.serializeDelimited, record 0 is the header when header is on
  undoStack: [],
  calculatedColumns: [],// [{ name, expression, error, values, errors, errorCount }]
  summary: null,        // summarizeColumn result
  chart: null,          // prepareChart result
  includeCalculatedInExport: false,
  validation: null,     // { valid, issues } from the last Table Schema validation
};

function currentControls() {
  return {
    delimiter: els.delimiter.value,
    header: els.header.checked,
    importEncoding: els.importEncoding.value,
    exportEncoding: els.exportEncoding.value,
    exportBom: els.exportBom.checked,
    eol: els.eol.value,
    viewScope: els.exportScope.value,
    sortMode: els.sortMode.value,
  };
}

// ---------- rendering ----------

function displayTable() {
  // With the header flag off, any stored header is not shown as a header.
  return state.table.header != null ? state.table : { header: null, rows: state.table.rows };
}

function displayWidth() {
  return state.table ? core.displayHeaders(displayTable()).length : 0;
}

function arrowText(column) {
  if (state.sort && state.sort.column === column) {
    return state.sort.direction === "asc" ? "\u2191" : "\u2193";
  }
  return "";
}

function sortAria(column) {
  if (state.sort && state.sort.column === column) {
    return state.sort.direction === "asc" ? "ascending" : "descending";
  }
  return null;
}

function isSelected(rowIndex, column) {
  return Boolean(state.selected &&
    state.selected.rowIndex === rowIndex && state.selected.columnIndex === column);
}

function buildHeaderRow(width) {
  const thead = document.createElement("thead");
  const headerTr = document.createElement("tr");
  const rawHeader = state.table.header;
  const displayNames = core.displayHeaders(displayTable());

  for (let c = 0; c < width; c++) {
    const th = document.createElement("th");
    th.scope = "col";
    const button = document.createElement("button");
    button.type = "button";
    button.id = "csv-sort-" + c;
    button.className = "sort-control";
    const label = document.createElement("span");
    label.textContent = displayNames[c];
    const arrow = document.createElement("span");
    arrow.className = "sort-arrow";
    arrow.textContent = arrowText(c);
    button.appendChild(label);
    button.appendChild(arrow);
    button.addEventListener("click", () => cycleSort(c));
    th.appendChild(button);

    if (rawHeader != null) {
      const raw = rawHeader[c];
      if (raw !== label.textContent) {
        const title = raw == null ? "(missing header field)" : raw;
        th.title = title;
        th.classList.add("adjusted");
        button.title = title;
      }
    }
    const aria = sortAria(c);
    if (aria) {
      th.setAttribute("aria-sort", aria);
      button.setAttribute("aria-sort", aria);
    } else {
      th.removeAttribute("aria-sort");
      button.removeAttribute("aria-sort");
    }
    headerTr.appendChild(th);
  }
  state.calculatedColumns.forEach((def, index) => {
    const th = document.createElement("th");
    th.dataset.calcColumn = String(index);
    th.scope = "col";
    th.className = "calc-cell";
    th.textContent = def.name;
    headerTr.appendChild(th);
  });
  thead.appendChild(headerTr);

  const filterTr = document.createElement("tr");
  filterTr.className = "filter-row";
  for (let c = 0; c < width; c++) {
    const th = document.createElement("th");
    const input = document.createElement("input");
    input.type = "text";
    input.id = "csv-col-filter-" + c;
    input.className = "col-filter";
    input.placeholder = "Filter column";
    input.setAttribute("aria-label", "Filter column " + (c + 1));
    input.value = state.columnFilters[c] != null ? state.columnFilters[c] : "";
    input.addEventListener("input", () => {
      state.columnFilters[c] = input.value;
      refreshView();
      renderStatus();
    });
    th.appendChild(input);
    filterTr.appendChild(th);
  }
  thead.appendChild(filterTr);
  return thead;
}

function buildBody(width) {
  const tbody = document.createElement("tbody");
  for (const rowIndex of state.visibleRowIndexes) {
    const row = state.table.rows[rowIndex];
    const tr = document.createElement("tr");
    tr.dataset.rowIndex = String(rowIndex);
    for (let c = 0; c < width; c++) {
      const td = document.createElement("td");
      const input = document.createElement("textarea");
      input.className = "cell-input";
      input.rows = 1;
      // Pad short rows for display only; stored records stay ragged.
      input.value = row[c] == null ? "" : row[c];
      input.dataset.rowIndex = String(rowIndex);
      input.dataset.columnIndex = String(c);
      input.setAttribute("aria-label", "Row " + (rowIndex + 1) + ", column " + (c + 1));
      attachCellListeners(input);
      td.appendChild(input);
      if (isSelected(rowIndex, c)) td.classList.add("selected");
      tr.appendChild(td);
    }
    state.calculatedColumns.forEach((def, index) => {
      const td = document.createElement("td");
      td.dataset.calcColumn = String(index);
      td.dataset.rowIndex = String(rowIndex);
      td.className = "calc-cell";
      const value = def.error || def.values[rowIndex] == null ? "" : def.values[rowIndex];
      td.textContent = value;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  }
  return tbody;
}

function renderTable() {
  els.table.textContent = "";
  if (!state.table) return;
  const width = displayWidth();
  els.table.appendChild(buildHeaderRow(width));
  els.table.appendChild(buildBody(width));
  for (const cell of els.table.querySelectorAll("textarea.cell-input")) growCell(cell);
}

function renderTableBody() {
  const oldBody = els.table.tBodies[0];
  const fresh = state.table ? buildBody(displayWidth()) : document.createElement("tbody");
  if (oldBody) {
    els.table.replaceChild(fresh, oldBody);
  } else if (state.table) {
    els.table.appendChild(fresh);
  }
  for (const cell of fresh.querySelectorAll("textarea.cell-input")) growCell(cell);
}

function growCell(cell) {
  cell.style.height = "auto";
  cell.style.height = cell.scrollHeight + "px";
}

function sourceSerialization() {
  const c = currentControls();
  // The textarea normalizes CRLF to LF, so the source view is LF-only and all
  // offsets are measured against the LF text. The export EOL control applies
  // to exported bytes only, not to this view.
  return core.serializeDelimited(
    state.table ? state.table : { header: null, rows: [], delimiter: c.delimiter, eol: "\n" },
    { delimiter: c.delimiter, eol: "\n", header: c.header });
}

function renderSource() {
  if (!state.table) {
    state.sourceText = "";
    state.sourceOffsets = [];
  } else {
    const result = sourceSerialization();
    if (result.ok) {
      state.sourceText = result.text;
      state.sourceOffsets = result.offsets;
    }
  }
  if (els.source.value !== state.sourceText) els.source.value = state.sourceText;
}

function renderError() {
  const e = state.parseError;
  if (!e) {
    els.error.textContent = "";
    return;
  }
  const where = e.line !== undefined ? " at line " + e.line + ", column " + e.column : "";
  els.error.textContent = "Error" + where + ": " + (e.message || "unknown error");
}

function renderStatus() {
  if (!state.table) {
    els.status.textContent = "No data loaded";
    return;
  }
  const c = currentControls();
  const delimLabel = c.delimiter === "\t" ? "Tab" : '"' + c.delimiter + '"';
  els.status.textContent =
    "Rows: " + state.table.rows.length +
    " | Visible: " + state.visibleRowIndexes.length +
    " | Delimiter: " + delimLabel +
    " | Header: " + (c.header ? "on" : "off") +
    " | Encoding: " + c.importEncoding +
    " | Line ending: " + (EOL_LABELS[c.eol] || c.eol) +
    " | Dirty: " + (state.dirty ? "yes" : "no");
}

function updateUndoButton() {
  els.undo.disabled = state.undoStack.length === 0;
}

// ---------- view pipeline ----------

function refreshView() {
  if (!state.table) {
    state.visibleRowIndexes = [];
    renderTable();
    renderStatus();
    return;
  }
  const columns = {};
  for (const key of Object.keys(state.columnFilters)) {
    if (String(state.columnFilters[key]) !== "") columns[key] = state.columnFilters[key];
  }
  const sort = state.sort
    ? { column: state.sort.column, direction: state.sort.direction, mode: currentControls().sortMode }
    : undefined;
  state.visibleRowIndexes = core.viewRows(state.table, { filter: { query: state.filter, columns }, sort });
  renderTable();
  renderStatus();
}

function clampSelection() {
  if (!state.table) {
    state.selected = null;
    return;
  }
  if (state.selected &&
      (state.selected.rowIndex >= state.table.rows.length || state.selected.columnIndex >= displayWidth())) {
    state.selected = null;
  }
}

function refreshAfterTableChange() {
  clampSelection();
  refreshView();
  rebuildColumnSelects();
  recomputeDerived();
  renderDerived();
  renderSource();
  updateUndoButton();
  clearValidation();
}

// ---------- derived state (summary, calculated columns, chart) ----------

// Re-run every derived computation against the current table and view.
// A calculated-column definition is never removed by an evaluation failure;
// it keeps its place in the list carrying the definition error.
function recomputeDerived() {
  if (!state.table) {
    state.summary = null;
    state.chart = null;
    return;
  }
  for (const def of state.calculatedColumns) {
    const result = calc.evaluateColumnDefinition(def.expression, state.table);
    if (result.ok) {
      def.values = result.values;
      def.errors = result.errors;
      def.errorCount = result.errorCount;
      def.error = null;
    } else {
      def.values = [];
      def.errors = [];
      def.errorCount = 0;
      def.error = { code: result.code, message: result.message };
    }
  }
  const columnIndex = Number(els.summaryColumn.value);
  state.summary = calc.summarizeColumn(
    state.table,
    Number.isInteger(columnIndex) ? columnIndex : 0,
    {
      scope: els.summaryScope.value === "visible" ? "visible" : "all",
      visibleRowIndexes: state.visibleRowIndexes.slice(),
    });
  const yColumn = Number(els.chartY.value);
  const labelValue = els.chartLabel.value;
  state.chart = calc.prepareChart(state.table, {
    type: els.chartType.value === "line" ? "line" : "bar",
    yColumn: Number.isInteger(yColumn) ? yColumn : 0,
    labelColumn: labelValue === "none" ? null : Number(labelValue),
    scope: els.chartScope.value === "visible" ? "visible" : "all",
    visibleRowIndexes: state.visibleRowIndexes.slice(),
    width: 640,
    height: 360,
  });
}

function renderDerived() {
  // The table carries calculated cells, so it is re-rendered here as well;
  // refreshView() may have run while the values were still stale.
  renderTable();
  renderSummaryPanel();
  renderCalcListPanel();
  renderChartPanel();
}

function renderSummaryPanel() {
  els.summary.textContent = "";
  const summary = state.summary;
  if (!summary) return;
  const dl = document.createElement("dl");
  const addRow = (term, value) => {
    const dt = document.createElement("dt");
    dt.textContent = term;
    const dd = document.createElement("dd");
    dd.textContent = value;
    dl.appendChild(dt);
    dl.appendChild(dd);
  };
  addRow("Column", summary.header);
  addRow("Rows in scope", String(summary.count));
  addRow("Blank", String(summary.blank));
  addRow("Numeric", String(summary.numeric));
  addRow("Non-numeric", String(summary.nonNumeric));
  addRow("Sum", summary.sum === "" ? "(none)" : summary.sum);
  addRow("Mean", summary.mean === "" ? "(none)" : summary.mean);
  addRow("Min", summary.min === "" ? "(none)" : summary.min);
  addRow("Max", summary.max === "" ? "(none)" : summary.max);
  els.summary.appendChild(dl);
}

function renderCalcListPanel() {
  els.calcList.textContent = "";
  state.calculatedColumns.forEach((def, index) => {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = def.name;
    li.appendChild(name);
    const expression = document.createElement("span");
    expression.textContent = " = " + def.expression;
    li.appendChild(expression);
    if (def.error) {
      const error = document.createElement("span");
      error.textContent = " " + def.error.code + " " + def.error.message;
      li.appendChild(error);
    } else if (def.errorCount > 0) {
      const errors = document.createElement("span");
      errors.textContent = " " + def.errorCount + " row error(s)";
      li.appendChild(errors);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.dataset.calcRemove = String(index);
    remove.addEventListener("click", () => removeCalculatedColumn(index));
    li.appendChild(remove);
    els.calcList.appendChild(li);
  });
}

function renderChartPanel() {
  els.chart.textContent = "";
  els.chartTable.textContent = "";
  const chart = state.chart;
  if (!chart || !chart.ok) {
    els.chartStatus.textContent = chart
      ? (chart.code === "#LIMIT!" ? chart.message : "No numeric values to plot")
      : "";
    return;
  }
  if (chart.empty) {
    els.chartStatus.textContent = "No numeric values to plot";
    return;
  }
  els.chartStatus.textContent =
    "Plotted " + chart.points.length + " of " + chart.total + " rows; " + chart.skipped + " skipped";
  renderChartSvg(chart);
  renderChartFallbackTable(chart);
}

function renderChartSvg(chart) {
  const svg = document.createElementNS(SVG_NS, "svg");
  const width = chart.geometry.width;
  const height = chart.geometry.height;
  svg.setAttribute("viewBox", "0 0 " + width + " " + height);
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("role", "img");
  const summary =
    (chart.type === "bar" ? "Bar chart" : "Line chart") + ": " +
    chart.points.length + " of " + chart.total + " rows plotted" +
    (chart.skipped > 0 ? ", " + chart.skipped + " skipped" : "");
  svg.setAttribute("aria-label", summary);
  const title = document.createElementNS(SVG_NS, "title");
  title.textContent = summary;
  const desc = document.createElementNS(SVG_NS, "desc");
  desc.textContent = summary;
  svg.appendChild(title);
  svg.appendChild(desc);

  const plotLeft = 48;
  const plotTop = 8;
  const plotBottom = height - 28;
  const plotRight = width - 8;
  const axisMin = Number(chart.geometry.axis.min);
  const axisMax = Number(chart.geometry.axis.max);
  const span = axisMax - axisMin > 0 ? axisMax - axisMin : 1;
  const yFor = (value) => plotTop + (plotBottom - plotTop) * (Number(value) - axisMin) / span;

  const makeLine = (x1, y1, x2, y2) => {
    const line = document.createElementNS(SVG_NS, "line");
    line.setAttribute("x1", String(x1));
    line.setAttribute("y1", String(y1));
    line.setAttribute("x2", String(x2));
    line.setAttribute("y2", String(y2));
    line.setAttribute("stroke", "#555");
    return line;
  };
  // The axis (vertical) and the zero baseline (horizontal, or the plot bottom
  // when every plotted value is positive).
  svg.appendChild(makeLine(plotLeft, plotTop, plotLeft, plotBottom));
  const baselineY = chart.geometry.zeroBaseline ? yFor(0) : plotBottom;
  svg.appendChild(makeLine(plotLeft, baselineY, plotRight, baselineY));

  for (const tick of chart.geometry.axis.ticks) {
    const y = yFor(tick);
    const mark = makeLine(plotLeft - 4, y, plotLeft, y);
    mark.setAttribute("stroke", "#999");
    svg.appendChild(mark);
    const label = document.createElementNS(SVG_NS, "text");
    label.setAttribute("x", String(plotLeft - 6));
    label.setAttribute("y", String(y + 4));
    label.setAttribute("text-anchor", "end");
    label.setAttribute("font-size", "11");
    label.textContent = tick;
    svg.appendChild(label);
  }

  if (chart.type === "bar") {
    for (const bar of chart.geometry.bars) {
      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", String(bar.x));
      rect.setAttribute("y", String(bar.y));
      rect.setAttribute("width", String(bar.w));
      rect.setAttribute("height", String(bar.h));
      rect.setAttribute("fill", "#0b57d0");
      svg.appendChild(rect);
    }
  } else {
    const points = chart.geometry.line
      .map((p) => p.x + "," + p.y)
      .join(" ");
    const polyline = document.createElementNS(SVG_NS, "polyline");
    polyline.setAttribute("points", points);
    polyline.setAttribute("fill", "none");
    polyline.setAttribute("stroke", "#0b57d0");
    svg.appendChild(polyline);
    for (const p of chart.geometry.line) {
      const circle = document.createElementNS(SVG_NS, "circle");
      circle.setAttribute("cx", String(p.x));
      circle.setAttribute("cy", String(p.y));
      circle.setAttribute("r", "3");
      circle.setAttribute("fill", "#0b57d0");
      svg.appendChild(circle);
    }
  }
  els.chart.appendChild(svg);
}

function renderChartFallbackTable(chart) {
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const name of ["Label", "Value"]) {
    const th = document.createElement("th");
    th.textContent = name;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  const tbody = document.createElement("tbody");
  for (const point of chart.points) {
    const tr = document.createElement("tr");
    const label = document.createElement("td");
    label.textContent = point.label;
    const value = document.createElement("td");
    value.textContent = point.value;
    tr.appendChild(label);
    tr.appendChild(value);
    tbody.appendChild(tr);
  }
  els.chartTable.appendChild(thead);
  els.chartTable.appendChild(tbody);
}

// ---------- calculated-column management ----------

function rebuildColumnSelects() {
  const names = state.table ? core.displayHeaders(displayTable()) : [];
  const entries = names.map((name, index) => ({ value: String(index), label: name }));
  rebuildSelect(els.summaryColumn, entries, entries.length > 0 ? entries[0].value : "");
  rebuildSelect(els.chartY, entries, entries.length > 0 ? entries[0].value : "");
  rebuildSelect(els.chartLabel, entries, "none");
}

function rebuildSelect(select, entries, fallback) {
  const previous = select.value;
  select.textContent = "";
  if (fallback === "none") {
    const none = document.createElement("option");
    none.value = "none";
    none.textContent = "Row position";
    select.appendChild(none);
  }
  for (const entry of entries) {
    const option = document.createElement("option");
    option.value = entry.value;
    option.textContent = entry.label;
    select.appendChild(option);
  }
  const values = Array.prototype.map.call(select.options, (o) => o.value);
  select.value = values.indexOf(previous) !== -1 ? previous : fallback;
}

function calculatedNames(excludeIndex) {
  return state.calculatedColumns
    .filter((_, index) => index !== excludeIndex)
    .map((def) => def.name);
}

// Shared by the Add button and the automation surface: unique name, definition
// error recorded on the definition instead of thrown.
function addCalculatedColumn(rawName, rawExpression) {
  if (!state.table) {
    return { ok: false, error: { code: "#VALUE!", message: "No data loaded." } };
  }
  const expression = typeof rawExpression === "string" ? rawExpression : String(rawExpression == null ? "" : rawExpression);
  if (expression.trim() === "") {
    return { ok: false, error: { code: "#SYNTAX!", message: "Enter an expression." } };
  }
  const typedName = rawName == null ? "" : String(rawName).trim();
  const base = typedName !== "" ? typedName : "Calc " + (state.calculatedColumns.length + 1);
  const taken = core.displayHeaders(displayTable()).concat(calculatedNames(-1));
  const def = {
    name: calc.makeUniqueName(base, taken),
    expression,
    error: null,
    values: [],
    errors: [],
    errorCount: 0,
  };
  const result = calc.evaluateColumnDefinition(def.expression, state.table);
  if (result.ok) {
    def.values = result.values;
    def.errors = result.errors;
    def.errorCount = result.errorCount;
  } else {
    def.error = { code: result.code, message: result.message };
  }
  state.calculatedColumns.push(def);
  recomputeDerived();
  renderDerived();
  renderCalcAddStatus(def);
  return { ok: true, name: def.name };
}

function renderCalcAddStatus(def) {
  if (def.error) {
    els.calcStatus.textContent = def.name + ": " + def.error.code + " " + def.error.message;
  } else if (def.errorCount > 0) {
    const firstRow = def.errors.length > 0 ? def.errors[0].row + 1 : "?";
    els.calcStatus.textContent =
      def.name + ": " + def.errorCount + " row error(s), first at row " + firstRow;
  } else {
    els.calcStatus.textContent = def.name + ": evaluated " + def.values.length + " rows";
  }
}

function removeCalculatedColumn(index) {
  if (index < 0 || index >= state.calculatedColumns.length) return false;
  state.calculatedColumns.splice(index, 1);
  recomputeDerived();
  renderDerived();
  return true;
}

function setCalculatedColumnName(index, rawName) {
  const def = state.calculatedColumns[index];
  if (!def) {
    return { ok: false, error: { code: "#RANGE!", message: "No calculated column at index " + index + "." } };
  }
  const name = rawName == null ? "" : String(rawName).trim();
  if (name === "") {
    return { ok: false, error: { code: "#VALUE!", message: "Name must not be empty." } };
  }
  const taken = core.displayHeaders(displayTable()).concat(calculatedNames(index));
  if (taken.indexOf(name) !== -1) {
    return { ok: false, error: { code: "#VALUE!", message: name + " is already used by a column." } };
  }
  def.name = name;
  recomputeDerived();
  renderDerived();
  return { ok: true, name: def.name };
}

function setSummary(options = {}) {
  if (options.column !== undefined) els.summaryColumn.value = String(options.column);
  if (options.scope !== undefined) els.summaryScope.value = options.scope === "visible" ? "visible" : "all";
  recomputeDerived();
  renderDerived();
  return state.summary ? structuredClone(state.summary) : null;
}

function setChart(options = {}) {
  if (options.type !== undefined) els.chartType.value = options.type === "line" ? "line" : "bar";
  if (options.yColumn !== undefined) els.chartY.value = String(options.yColumn);
  if (options.labelColumn !== undefined) {
    els.chartLabel.value = options.labelColumn == null ? "none" : String(options.labelColumn);
  }
  if (options.scope !== undefined) els.chartScope.value = options.scope === "visible" ? "visible" : "all";
  recomputeDerived();
  renderDerived();
  return state.chart ? structuredClone(state.chart) : null;
}

// ---------- undo ----------

function pushUndo() {
  state.undoStack.push({
    table: structuredClone(state.table),
    selected: state.selected ? { rowIndex: state.selected.rowIndex, columnIndex: state.selected.columnIndex } : null,
    dirty: state.dirty,
    sort: state.sort ? { column: state.sort.column, direction: state.sort.direction } : null,
  });
  if (state.undoStack.length > UNDO_LIMIT) state.undoStack.shift();
}

function undo() {
  const snapshot = state.undoStack.pop();
  if (!snapshot) return;
  state.table = snapshot.table;
  state.selected = snapshot.selected;
  state.dirty = snapshot.dirty;
  state.sort = snapshot.sort;
  refreshAfterTableChange();
  highlightSelection();
}

// ---------- selection and source offsets ----------

function findCellInput(rowIndex, columnIndex) {
  return els.table.querySelector(
    'td textarea.cell-input[data-row-index="' + rowIndex + '"][data-column-index="' + columnIndex + '"]');
}

function highlightSelection() {
  for (const td of els.table.querySelectorAll("td.selected")) td.classList.remove("selected");
  if (!state.selected) return;
  const input = findCellInput(state.selected.rowIndex, state.selected.columnIndex);
  if (input) input.closest("td").classList.add("selected");
}

function applySourceSelection(rowIndex, columnIndex) {
  if (!state.table) return;
  const headerOn = currentControls().header && state.table.header != null;
  const record = headerOn ? rowIndex + 1 : rowIndex;
  const recordOffsets = state.sourceOffsets[record];
  const fieldOffsets = recordOffsets ? recordOffsets[columnIndex] : undefined;
  if (!fieldOffsets) return;
  els.source.setSelectionRange(fieldOffsets.start, fieldOffsets.end);
  const before = state.sourceText.slice(0, fieldOffsets.start);
  const lineIndex = before.split("\n").length - 1;
  const lineHeight = parseFloat(getComputedStyle(els.source).lineHeight) || 18;
  els.source.scrollTop = Math.max(0, lineIndex * lineHeight - els.source.clientHeight / 2);
}

function selectCell(rowIndex, columnIndex) {
  if (!state.table) return;
  const width = displayWidth();
  if (state.table.rows.length === 0 || width === 0) {
    state.selected = null;
    highlightSelection();
    return;
  }
  const r = Math.max(0, Math.min(rowIndex, state.table.rows.length - 1));
  const c = Math.max(0, Math.min(columnIndex, width - 1));
  state.selected = { rowIndex: r, columnIndex: c };
  highlightSelection();
  applySourceSelection(r, c);
  const input = findCellInput(r, c);
  if (input) {
    input.focus({ preventScroll: true });
    input.closest("td").scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

function moveSelection(deltaRow, deltaColumn) {
  if (!state.table || !state.selected) return;
  const width = displayWidth();
  let rowIndex = state.selected.rowIndex;
  const columnIndex = state.selected.columnIndex + deltaColumn;
  if (deltaRow !== 0) {
    const position = state.visibleRowIndexes.indexOf(state.selected.rowIndex);
    if (position === -1 || state.visibleRowIndexes.length === 0) return;
    const next = Math.max(0, Math.min(position + deltaRow, state.visibleRowIndexes.length - 1));
    rowIndex = state.visibleRowIndexes[next];
  }
  if (columnIndex < 0 || columnIndex >= width) return;
  selectCell(rowIndex, columnIndex);
}

// ---------- cell editing ----------

function attachCellListeners(input) {
  input.addEventListener("focus", () => {
    const r = Number(input.dataset.rowIndex);
    const c = Number(input.dataset.columnIndex);
    if (!state.selected || state.selected.rowIndex !== r || state.selected.columnIndex !== c) {
      selectCell(r, c);
    }
  });
  input.addEventListener("change", () => commitCell(input));
  input.addEventListener("input", () => growCell(input));
  input.addEventListener("keydown", (event) => {
    if (!state.table) return;
    switch (event.key) {
      case "ArrowUp":
        event.preventDefault();
        moveSelection(-1, 0);
        break;
      case "ArrowDown":
        event.preventDefault();
        moveSelection(1, 0);
        break;
      case "ArrowLeft":
        if (input.selectionStart === 0 && input.selectionEnd === 0) {
          event.preventDefault();
          moveSelection(0, -1);
        }
        break;
      case "ArrowRight":
        if (input.selectionStart === input.value.length && input.selectionEnd === input.value.length) {
          event.preventDefault();
          moveSelection(0, 1);
        }
        break;
      case "Enter":
        if (event.shiftKey) {
          // Let the textarea insert the newline, then keep the cell visible.
          requestAnimationFrame(() => growCell(input));
        } else {
          event.preventDefault();
          commitCell(input);
          moveSelection(1, 0);
        }
        break;
      case "Tab":
        event.preventDefault();
        moveSelection(0, event.shiftKey ? -1 : 1);
        break;
      default:
        break;
    }
  });
}

function commitCell(input) {
  if (!state.table) return;
  const r = Number(input.dataset.rowIndex);
  const c = Number(input.dataset.columnIndex);
  const row = state.table.rows[r];
  if (!row) return;
  const previous = row[c] == null ? "" : row[c];
  if (input.value === previous) return;
  const wasFocused = document.activeElement === input;
  pushUndo();
  row[c] = input.value;
  state.dirty = true;
  refreshAfterTableChange();
  if (wasFocused) {
    const fresh = findCellInput(r, c);
    if (fresh) {
      fresh.focus({ preventScroll: true });
      fresh.setSelectionRange(fresh.value.length, fresh.value.length);
    }
  }
}

// ---------- structural edits ----------

function addRow() {
  if (!state.table) return;
  pushUndo();
  state.table.rows.push(new Array(displayWidth()).fill(""));
  state.dirty = true;
  refreshAfterTableChange();
}

function addColumn() {
  if (!state.table) return;
  pushUndo();
  if (state.table.header) state.table.header.push("");
  for (const row of state.table.rows) row.push("");
  state.dirty = true;
  refreshAfterTableChange();
}

function deleteRow() {
  if (!state.table || state.table.rows.length === 0) return;
  const target = state.selected && state.selected.rowIndex < state.table.rows.length
    ? state.selected.rowIndex
    : state.table.rows.length - 1;
  pushUndo();
  state.table.rows.splice(target, 1);
  if (state.selected && state.selected.rowIndex === target) state.selected = null;
  state.dirty = true;
  refreshAfterTableChange();
}

function deleteColumn() {
  if (!state.table) return;
  const width = displayWidth();
  if (width === 0) return;
  const target = state.selected && state.selected.columnIndex < width
    ? state.selected.columnIndex
    : width - 1;
  pushUndo();
  if (state.table.header) state.table.header.splice(target, 1);
  for (const row of state.table.rows) {
    if (row.length > target) row.splice(target, 1);
  }
  if (state.selected && state.selected.columnIndex === target) state.selected = null;
  state.dirty = true;
  refreshAfterTableChange();
}

// ---------- sort ----------

function cycleSort(column) {
  if (!state.table) return;
  if (!state.sort || state.sort.column !== column) {
    state.sort = { column, direction: "asc" };
  } else if (state.sort.direction === "asc") {
    state.sort = { column, direction: "desc" };
  } else {
    state.sort = null;
  }
  refreshView();
  const button = document.getElementById("csv-sort-" + column);
  if (button) button.focus();
}

// ---------- loading ----------

function statusNotApplied(label, error) {
  state.parseError = error;
  renderError();
  const where = error && error.line !== undefined
    ? " (parse error at line " + error.line + ", column " + error.column + ")"
    : "";
  els.status.textContent = label + " not applied" + where;
}

function adoptTable(table, options) {
  state.table = table;
  state.parseError = null;
  state.dirty = options.reset ? false : true;
  if (options.reset) {
    state.sort = null;
    state.selected = null;
    state.filter = "";
    els.filter.value = "";
    state.columnFilters = {};
    // A fresh table invalidates every calculated definition.
    state.calculatedColumns = [];
    syncSaveControlsFromLoad(options.saveFormat, table);
  }
  refreshAfterTableChange();
  renderError();
}

// Load-time save-format sync: opening a document aligns the export controls
// with the loaded file so an untouched save reproduces the input bytes. The
// encoding and BOM come from the decoded bytes when the load carried them;
// the EOL control follows the parsed table only when that EOL is exactly
// CRLF, LF, or CR, and the delimiter/header controls keep their existing
// syncControlsFromOptions behavior. Changing these controls never sets dirty.
function syncSaveControlsFromLoad(decoded, table) {
  if (decoded) {
    if (decoded.encoding !== undefined) {
      const match = Array.prototype.find.call(els.exportEncoding.options, (o) => o.value === decoded.encoding);
      if (match) els.exportEncoding.value = decoded.encoding;
    }
    if (decoded.bom !== undefined) els.exportBom.checked = Boolean(decoded.bom);
  }
  if (table && (table.eol === "\r\n" || table.eol === "\n" || table.eol === "\r")) {
    els.eol.value = table.eol;
  }
}

function syncControlsFromOptions(options) {
  if (options.delimiter !== undefined) {
    const match = Array.prototype.find.call(els.delimiter.options, (o) => o.value === options.delimiter);
    if (match) els.delimiter.value = options.delimiter;
  }
  if (options.header !== undefined) els.header.checked = Boolean(options.header);
  if (options.encoding !== undefined) {
    const match = Array.prototype.find.call(els.importEncoding.options, (o) => o.value === options.encoding);
    if (match) els.importEncoding.value = options.encoding;
  }
}

function parseWithControls(text, options) {
  const c = currentControls();
  const encoding = options.encoding !== undefined
    ? options.encoding
    : (c.importEncoding === "auto" ? "utf-8" : c.importEncoding);
  return core.parseDelimited(text, { delimiter: c.delimiter, header: c.header, encoding });
}

function loadText(text, options = {}) {
  syncControlsFromOptions(options);
  const parse = parseWithControls(text, options);
  if (!parse.ok) {
    statusNotApplied("load", parse.error);
    return { ok: false, error: parse.error };
  }
  adoptTable(parse.table, { reset: true });
  return { ok: true };
}

function loadBytes(bytes, options = {}) {
  syncControlsFromOptions(options);
  const c = currentControls();
  const decoded = core.decodeBytes(bytes, {
    encoding: options.encoding !== undefined ? options.encoding : c.importEncoding,
  });
  if (!decoded.ok) {
    statusNotApplied("load", decoded.error);
    return { ok: false, error: decoded.error };
  }
  const parse = core.parseDelimited(decoded.text, {
    delimiter: c.delimiter,
    header: c.header,
    encoding: decoded.encoding,
  });
  if (!parse.ok) {
    statusNotApplied("load", parse.error);
    return { ok: false, error: parse.error };
  }
  adoptTable(parse.table, { reset: true, saveFormat: { encoding: decoded.encoding, bom: decoded.bom } });
  return { ok: true };
}

async function onFileChange() {
  const file = els.file.files && els.file.files[0];
  if (!file) return;
  const bytes = new Uint8Array(await file.arrayBuffer());
  loadBytes(bytes);
  els.file.value = "";
}

function applySource() {
  const parse = parseWithControls(els.source.value, {});
  if (!parse.ok) {
    statusNotApplied("edit", parse.error);
    // Keep the retained table; restore the source view to the last good
    // serialization so the failed draft does not linger in the textarea.
    renderSource();
    if (state.selected) applySourceSelection(state.selected.rowIndex, state.selected.columnIndex);
    return;
  }
  adoptTable(parse.table, { reset: false });
}

// ---------- export ----------

// The table buildExport serializes: state.table plus, when the calculated-
// columns export checkbox is on and at least one definition is usable, the
// calculated columns appended exactly as buildExport does.
function exportTable() {
  if (!state.includeCalculatedInExport || !state.calculatedColumns) {
    return state.table;
  }
  const usable = state.calculatedColumns
    .filter((def) => !def.error)
    .map((def) => ({ name: def.name, values: def.values }));
  if (usable.length === 0) {
    return state.table;
  }
  return calc.appendCalculatedColumns(state.table, usable);
}

function exportLayout(scopeValue) {
  const table = exportTable();
  const c = currentControls();
  const includeHeader = c.header && table.header != null;
  return {
    headerRow: includeHeader ? table.header : null,
    rows: scopeValue === "filtered"
      ? state.visibleRowIndexes.map((i) => table.rows[i])
      : table.rows,
    delimiter: c.delimiter,
    eol: c.eol,
  };
}

function locateUnmappable(scopeValue, offset, layout) {
  const selection = layout || exportLayout(scopeValue);
  const serialized = core.serializeDelimited(
    { header: selection.headerRow, rows: selection.rows, delimiter: selection.delimiter, eol: selection.eol },
    { delimiter: selection.delimiter, eol: selection.eol, header: selection.headerRow !== null },
  );
  if (!serialized.ok) return null;
  for (let r = 0; r < serialized.offsets.length; r++) {
    const record = serialized.offsets[r];
    for (let f = 0; f < record.length; f++) {
      if (offset >= record[f].start && offset < record[f].end) {
        return { row: r, column: f, isHeader: selection.headerRow !== null && r === 0 };
      }
    }
  }
  return null;
}

function buildExport(scope) {
  const scopeValue = scope !== undefined ? scope : currentControls().viewScope;
  if (scopeValue !== "all" && scopeValue !== "filtered") {
    return { ok: false, error: { message: 'scope must be "all" or "filtered".' } };
  }
  if (!state.table) {
    return { ok: false, error: { message: "No data loaded." } };
  }
  const c = currentControls();
  const base = {
    delimiter: c.delimiter,
    header: c.header,
    eol: c.eol,
    encoding: c.exportEncoding,
    bom: c.exportBom,
  };
  const table = exportTable();
  if (scopeValue === "all") {
    return core.buildExport(table, Object.assign({ scope: "all" }, base));
  }
  return core.buildExport(table, Object.assign({ scope: "view", rowIndexes: state.visibleRowIndexes.slice() }, base));
}

function doExport() {
  const scopeValue = currentControls().viewScope;
  const result = buildExport(scopeValue);
  if (!result.ok) {
    const error = result.error;
    if (error && error.code === "unmappable") {
      const location = locateUnmappable(scopeValue, error.offset);
      const at = location
        ? (location.isHeader
          ? " in the header row, column " + (location.column + 1)
          : " in row " + (location.row + 1) + ", column " + (location.column + 1))
        : "";
      els.error.textContent = "Export failed: unmappable character " +
        JSON.stringify(error.char) + " for encoding " + currentControls().exportEncoding + at + ".";
    } else {
      els.error.textContent = "Export failed: " + ((error && error.message) || "unknown error");
    }
    els.status.textContent = "Export failed; nothing downloaded";
    return;
  }
  const c = currentControls();
  const filename = c.delimiter === "\t" ? "table.txt" : "table.csv";
  const url = URL.createObjectURL(new Blob([result.bytes], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  els.error.textContent = "";
  els.status.textContent = "Exported " + result.rows + " rows (scope: " + scopeValue + ") as " + filename;
}

// ---------- save to workspace (launcher bridge) ----------

// US-006 save path: serialize the raw table only — never the calculated
// columns, always every row in storage order — with the current delimiter,
// header, EOL, export encoding, and BOM controls, through the existing
// core.buildExport path. On an unmappable export encoding this returns the
// same message doExport shows, naming the row, column, and character.
function saveBytes() {
  if (!state.table) {
    return { ok: false, error: { message: "No data loaded." } };
  }
  const c = currentControls();
  const result = core.buildExport(state.table, {
    scope: "all",
    delimiter: c.delimiter,
    header: c.header,
    eol: c.eol,
    encoding: c.exportEncoding,
    bom: c.exportBom,
  });
  if (!result.ok) {
    const error = result.error;
    if (error && error.code === "unmappable") {
      // The offsets belong to the raw serialization saveBytes just built, not
      // to the calculated-columns layout exportLayout would produce.
      const layout = {
        headerRow: c.header && state.table.header != null ? state.table.header : null,
        rows: state.table.rows,
        delimiter: c.delimiter,
        eol: c.eol,
      };
      const location = locateUnmappable("all", error.offset, layout);
      const at = location
        ? (location.isHeader
          ? " in the header row, column " + (location.column + 1)
          : " in row " + (location.row + 1) + ", column " + (location.column + 1))
        : "";
      const message = "Export failed: unmappable character " +
        JSON.stringify(error.char) + " for encoding " + c.exportEncoding + at + ".";
      return { ok: false, error: Object.assign({}, error, { message }) };
    }
    return { ok: false, error };
  }
  return {
    ok: true,
    bytes: result.bytes,
    byteLength: result.bytes.length,
    encoding: result.encoding,
    bom: result.bom,
  };
}

function markSaved() {
  state.dirty = false;
  renderStatus();
}

// ---------- Table Schema validation (increment 6, read-only) ----------

// Validation failures write only the error display and never set
// state.parseError, so the shared error clearing is gated on parseError.
function clearValidation() {
  state.validation = null;
  els.validation.textContent = "";
  els.validationStatus.textContent = "Not validated.";
  if (state.parseError === null) els.error.textContent = "";
}

function validationFailure(message) {
  state.validation = null;
  els.validation.textContent = "";
  els.validationStatus.textContent = "Validation failed.";
  els.error.textContent = message;
  els.status.textContent = "Schema validation failed; the table is unchanged.";
  return { ok: false, error: { message } };
}

// Source line (1-based) and column (1-based) of a data-row field in the
// current serialized source view, from the serializeDelimited offsets.
function locateCsvIssue(issue) {
  const headerOn = currentControls().header && state.table.header != null;
  const dataRowIndex = issue.row - 1;
  const record = headerOn ? dataRowIndex + 1 : dataRowIndex;
  const recordOffsets = state.sourceOffsets[record];
  let fieldOffsets = recordOffsets ? recordOffsets[issue.column] : undefined;
  if (!fieldOffsets) {
    fieldOffsets = recordOffsets && recordOffsets.length ? recordOffsets[0] : null;
  }
  const offset = fieldOffsets ? fieldOffsets.start : 0;
  const before = state.sourceText.slice(0, offset);
  const line = before.split("\n").length;
  const sourceColumn = offset - before.lastIndexOf("\n");
  return { line, sourceColumn };
}

function renderValidation(issues) {
  els.validation.textContent = "";
  for (const issue of issues) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "csv-issue";
    button.dataset.rowIndex = String(issue.row - 1);
    button.dataset.columnIndex = String(issue.column);
    button.dataset.keyword = issue.keyword;
    button.textContent =
      "Row " + issue.row + ", field \"" + issue.field + "\" (" +
      issue.line + ":" + issue.sourceColumn + ") " + issue.keyword + ": " + issue.message;
    button.addEventListener("click", () => selectCell(issue.row - 1, issue.column));
    els.validation.appendChild(button);
  }
}

function validateCsvSchema(schemaText) {
  const schema = schemaText === undefined ? els.schema.value : schemaText;
  if (!state.table) {
    return validationFailure("No data loaded.");
  }
  let result;
  try {
    result = core.validateCsvSchema(state.table, schema);
  } catch (err) {
    return validationFailure(err && err.message ? err.message : "Schema validation failed.");
  }
  if (!result.ok) {
    return validationFailure(result.error.message);
  }
  const issues = result.issues.map((issue) => {
    const location = locateCsvIssue(issue);
    return {
      row: issue.row,
      column: issue.column,
      field: issue.field,
      keyword: issue.keyword,
      message: issue.message,
      line: location.line,
      sourceColumn: location.sourceColumn,
    };
  });
  state.validation = { valid: result.valid, issues };
  els.error.textContent = "";
  renderValidation(issues);
  const count = issues.length;
  els.validationStatus.textContent = result.valid
    ? "Valid."
    : "Invalid: " + count + (count === 1 ? " issue." : " issues.");
  els.status.textContent = result.valid
    ? "Table Schema validation passed: 0 issues."
    : "Table Schema validation found " + count + (count === 1 ? " issue." : " issues.");
  return {
    ok: true,
    valid: result.valid,
    issues: issues.map((issue) => ({
      row: issue.row,
      column: issue.column,
      field: issue.field,
      keyword: issue.keyword,
      message: issue.message,
      line: issue.line,
      sourceColumn: issue.sourceColumn,
    })),
  };
}

function getValidation() {
  if (!state.validation) return null;
  return {
    valid: state.validation.valid,
    issues: state.validation.issues.map((issue) => ({
      row: issue.row,
      column: issue.column,
      field: issue.field,
      keyword: issue.keyword,
      message: issue.message,
      line: issue.line,
      sourceColumn: issue.sourceColumn,
    })),
  };
}

async function onSchemaFileChange() {
  const file = els.schemaFile.files && els.schemaFile.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    els.schema.value = text;
    clearValidation();
    els.error.textContent = "";
    els.status.textContent = "Schema loaded from " + file.name + ".";
  } catch (err) {
    els.error.textContent = "Could not read schema file.";
    els.status.textContent = "Schema file load failed.";
  }
}

// ---------- automation surface ----------

function getState() {
  const c = currentControls();
  return {
    table: state.table ? structuredClone(state.table) : null,
    visibleRowIndexes: state.visibleRowIndexes.slice(),
    filter: state.filter,
    columnFilters: Object.assign({}, state.columnFilters),
    sort: state.sort ? { column: state.sort.column, direction: state.sort.direction } : null,
    delimiter: c.delimiter,
    header: c.header,
    importEncoding: c.importEncoding,
    exportEncoding: c.exportEncoding,
    exportBom: c.exportBom,
    eol: c.eol,
    viewScope: c.viewScope,
    selected: state.selected
      ? { rowIndex: state.selected.rowIndex, columnIndex: state.selected.columnIndex }
      : null,
    dirty: state.dirty,
    parseError: state.parseError ? structuredClone(state.parseError) : null,
    calculatedColumns: structuredClone(state.calculatedColumns),
    summary: state.summary ? structuredClone(state.summary) : null,
    chart: state.chart ? structuredClone(state.chart) : null,
    includeCalculatedInExport: state.includeCalculatedInExport,
  };
}

function serializeSource() {
  const result = sourceSerialization();
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, text: result.text, offsets: result.offsets };
}

const csvStudio = {
  loadText,
  loadBytes,
  saveBytes,
  markSaved,
  getState,
  buildExport,
  selectCell,
  serializeSource,
  addCalculatedColumn,
  setCalculatedColumnName,
  removeCalculatedColumn,
  setSummary,
  setChart,
  validateCsvSchema,
  getValidation,
};
window.csvStudio = csvStudio;

// ---------- wiring ----------

els.file.addEventListener("change", () => { void onFileChange(); });
els.delimiter.addEventListener("change", () => { clearValidation(); renderSource(); renderStatus(); });
els.header.addEventListener("change", () => { clearValidation(); renderSource(); renderStatus(); });
els.importEncoding.addEventListener("change", renderStatus);
els.filter.addEventListener("input", () => {
  state.filter = els.filter.value;
  refreshView();
  recomputeDerived();
  renderDerived();
  renderStatus();
});
els.sortMode.addEventListener("change", refreshView);
els.exportEncoding.addEventListener("change", renderStatus);
els.exportBom.addEventListener("change", renderStatus);
els.eol.addEventListener("change", () => { clearValidation(); renderSource(); renderStatus(); });
els.exportScope.addEventListener("change", renderStatus);
els.export.addEventListener("click", doExport);
els.addRow.addEventListener("click", addRow);
els.addCol.addEventListener("click", addColumn);
els.deleteRow.addEventListener("click", deleteRow);
els.deleteCol.addEventListener("click", deleteColumn);
els.undo.addEventListener("click", undo);
els.applySource.addEventListener("click", applySource);
els.exportCalc.addEventListener("change", () => {
  state.includeCalculatedInExport = els.exportCalc.checked;
  renderStatus();
});
els.summaryColumn.addEventListener("change", () => { recomputeDerived(); renderDerived(); });
els.summaryScope.addEventListener("change", () => { recomputeDerived(); renderDerived(); });
els.chartType.addEventListener("change", () => { recomputeDerived(); renderDerived(); });
els.chartY.addEventListener("change", () => { recomputeDerived(); renderDerived(); });
els.chartLabel.addEventListener("change", () => { recomputeDerived(); renderDerived(); });
els.chartScope.addEventListener("change", () => { recomputeDerived(); renderDerived(); });
els.calcAdd.addEventListener("click", () => {
  const result = addCalculatedColumn(els.calcName.value, els.calcExpression.value);
  if (!result.ok) els.calcStatus.textContent = result.error.message;
});
els.validateButton.addEventListener("click", () => { validateCsvSchema(els.schema.value); });
els.schema.addEventListener("input", () => { clearValidation(); });
els.schemaFile.addEventListener("change", () => { void onSchemaFileChange(); });

renderSource();
renderStatus();
renderDerived();
