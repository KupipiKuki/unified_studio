// csv-ui.js — CSV workbench UI: toolbar, editable grid, source view.
// All state is in memory; every table change re-renders both views.
// All cell values are inserted as text (element.value / textContent), never HTML.

import * as core from "./csv-core.js";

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
  renderSource();
  updateUndoButton();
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
  }
  refreshAfterTableChange();
  renderError();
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
  adoptTable(parse.table, { reset: true });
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

function exportSelection(scopeValue) {
  // Mirrors the scope mapping passed to core.buildExport; used only to locate
  // an unmappable character in the error path.
  const c = currentControls();
  const includeHeader = c.header && state.table.header != null;
  return {
    headerRow: includeHeader ? state.table.header : null,
    rows: scopeValue === "filtered"
      ? state.visibleRowIndexes.map((i) => state.table.rows[i])
      : state.table.rows,
    delimiter: c.delimiter,
    eol: c.eol,
  };
}

function locateUnmappable(scopeValue, offset) {
  const selection = exportSelection(scopeValue);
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
  if (scopeValue === "all") {
    return core.buildExport(state.table, Object.assign({ scope: "all" }, base));
  }
  return core.buildExport(state.table, Object.assign({ scope: "view", rowIndexes: state.visibleRowIndexes.slice() }, base));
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
  };
}

function serializeSource() {
  const result = sourceSerialization();
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, text: result.text, offsets: result.offsets };
}

const csvStudio = { loadText, loadBytes, getState, buildExport, selectCell, serializeSource };
window.csvStudio = csvStudio;

// ---------- wiring ----------

els.file.addEventListener("change", () => { void onFileChange(); });
els.delimiter.addEventListener("change", () => { renderSource(); renderStatus(); });
els.header.addEventListener("change", () => { renderSource(); renderStatus(); });
els.importEncoding.addEventListener("change", renderStatus);
els.filter.addEventListener("input", () => {
  state.filter = els.filter.value;
  refreshView();
  renderStatus();
});
els.sortMode.addEventListener("change", refreshView);
els.exportEncoding.addEventListener("change", renderStatus);
els.exportBom.addEventListener("change", renderStatus);
els.eol.addEventListener("change", () => { renderSource(); renderStatus(); });
els.exportScope.addEventListener("change", renderStatus);
els.export.addEventListener("click", doExport);
els.addRow.addEventListener("click", addRow);
els.addCol.addEventListener("click", addColumn);
els.deleteRow.addEventListener("click", deleteRow);
els.deleteCol.addEventListener("click", deleteColumn);
els.undo.addEventListener("click", undo);
els.applySource.addEventListener("click", applySource);

renderSource();
renderStatus();
