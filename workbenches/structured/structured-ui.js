// structured-ui.js — Structured Studio JSON, XML and HTML inspection page
// logic with exact-byte source editing.
//
// Contract:
//   - Loads JSON or XML through core.parseDocument / core.decodeUtf8 only; the
//     source view always shows the exact loaded text (textContent, never
//     normalized), so CRLF and lone CR survive byte-for-byte.
//   - Three linked views (tree, source, inspector/variables) synchronize on
//     selection; a failed load never replaces a good document.
//   - Every value, key, path and message enters the DOM through textContent
//     or .value — never HTML.
//   - `window.structuredStudio` is the automation surface.

import * as core from "./structured-core.js";

const els = {
  file: document.getElementById("st-file"),
  input: document.getElementById("st-input"),
  loadText: document.getElementById("st-load-text"),
  source: document.getElementById("st-source"),
  locate: document.getElementById("st-locate-source"),
  error: document.getElementById("st-error"),
  status: document.getElementById("st-status"),
  summary: document.getElementById("st-summary"),
  tree: document.getElementById("st-tree"),
  treeFind: document.getElementById("st-tree-find"),
  treeFindStatus: document.getElementById("st-tree-find-status"),
  inspector: document.getElementById("st-inspector"),
  path: document.getElementById("st-path"),
  copyPath: document.getElementById("st-copy-path"),
  name: document.getElementById("st-name"),
  type: document.getElementById("st-type"),
  value: document.getElementById("st-value"),
  meta: document.getElementById("st-meta"),
  variables: document.getElementById("st-variables"),
  varFilter: document.getElementById("st-var-filter"),
  varType: document.getElementById("st-var-type"),
  format: document.getElementById("st-format"),
  edit: document.getElementById("st-edit"),
  applyEditButton: document.getElementById("st-apply-edit"),
  jsonValue: document.getElementById("st-json-value"),
  jsonKey: document.getElementById("st-json-key"),
  jsonIndex: document.getElementById("st-json-index"),
  jsonSetValue: document.getElementById("st-json-set-value"),
  jsonRenameKey: document.getElementById("st-json-rename-key"),
  jsonAddMember: document.getElementById("st-json-add-member"),
  jsonAddItem: document.getElementById("st-json-add-item"),
  jsonRemove: document.getElementById("st-json-remove"),
  xmlValue: document.getElementById("st-xml-value"),
  xmlName: document.getElementById("st-xml-name"),
  xmlSetValue: document.getElementById("st-xml-set-value"),
  xmlRenameNode: document.getElementById("st-xml-rename-node"),
  xmlAddAttribute: document.getElementById("st-xml-add-attribute"),
  xmlRemoveAttribute: document.getElementById("st-xml-remove-attribute"),
  xmlRemoveNode: document.getElementById("st-xml-remove-node"),
  htmlValue: document.getElementById("st-html-value"),
  htmlName: document.getElementById("st-html-name"),
  htmlSetValue: document.getElementById("st-html-set-value"),
  htmlRenameNode: document.getElementById("st-html-rename-node"),
  htmlAddAttribute: document.getElementById("st-html-add-attribute"),
  htmlRemoveAttribute: document.getElementById("st-html-remove-attribute"),
  htmlRemoveNode: document.getElementById("st-html-remove-node"),
  serializeButton: document.getElementById("st-serialize"),
  schema: document.getElementById("st-schema"),
  schemaFile: document.getElementById("st-schema-file"),
  validateButton: document.getElementById("st-validate"),
  validationStatus: document.getElementById("st-validation-status"),
  validation: document.getElementById("st-validation"),
  xsd: document.getElementById("st-xsd"),
  xsdFile: document.getElementById("st-xsd-file"),
  validateXsdButton: document.getElementById("st-validate-xsd"),
  xsdStatus: document.getElementById("st-xsd-status"),
  xsdValidation: document.getElementById("st-xsd-validation"),
};

const state = {
  loaded: false,
  source: "",
  root: null,
  format: null,         // "json" or "xml" once loaded
  selected: null,       // selected path or null
  error: null,          // last load error or null
  hadBom: false,
  savedSource: "",      // baseline of the clean document (dirty === false)
  dirty: false,         // true once the adopted source differs from savedSource
  nodeCount: 0,
  expanded: new Set(),  // paths of expanded containers
  treeMatches: [],      // current tree-find match paths
  treeMatchSet: new Set(),
  parentMap: new Map(), // child path -> parent container path (root -> null)
  dupInfo: new Map(),   // duplicate member path -> { occurrence, total }
  attrCount: new Map(), // XML element path -> attribute count
  validation: null,     // last successful JSON validation result { valid, issues } or null
  xmlValidation: null   // last successful XML Schema validation result { valid, issues } or null
};

const XML_LEAF_KINDS = new Set([
  "attribute", "text", "cdata", "comment", "processing-instruction", "declaration", "doctype",
]);

function isContainer(node) {
  return node.kind === "object" || node.kind === "array" ||
    node.kind === "document" || node.kind === "element";
}

function containerKids(node) {
  if (node.kind === "object") return node.members;
  if (node.kind === "array") return node.items;
  if (node.kind === "document") return node.children;
  // XML element: attributes render (and flatten) before children.
  return node.attributes.concat(node.children);
}

// JSON containers always show a toggle (an empty object/array keeps its
// accepted toggle); an XML container only when it has something to show.
function isExpandable(node) {
  if (node.kind === "object" || node.kind === "array") return true;
  if (node.kind === "document") return node.children.length > 0;
  if (node.kind === "element") return node.attributes.length + node.children.length > 0;
  return false;
}

// Occurrence number of a duplicate member, from the trailing "#K" of its
// path (a dot-form occurrence suffix; quoted keys never end a path with #K).
function pathOccurrence(path) {
  const m = /#([0-9]+)$/.exec(path);
  return m ? Number(m[1]) : 0;
}

function copyStateError() {
  return state.error ? Object.assign({}, state.error) : null;
}

// ---------- rendering ----------

function previewValue(node) {
  if (node.kind === "string") return JSON.stringify(node.value);
  if (node.kind === "number" || node.kind === "boolean" || node.kind === "null") return node.value;
  if (XML_LEAF_KINDS.has(node.kind)) return JSON.stringify(node.value);
  return "";
}

function buildRow(node) {
  const row = document.createElement("div");
  row.setAttribute("role", "treeitem");
  row.dataset.path = node.path;
  row.dataset.kind = node.kind;
  if (node.duplicate) row.dataset.duplicate = "true";
  if (state.treeMatchSet.has(node.path)) row.dataset.match = "true";
  if (state.selected === node.path) row.setAttribute("aria-selected", "true");

  if (isContainer(node) && isExpandable(node)) {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "st-toggle";
    toggle.dataset.toggle = node.path;
    const expanded = state.expanded.has(node.path);
    toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
    toggle.textContent = expanded ? "\u25be" : "\u25b8";
    toggle.addEventListener("click", (event) => {
      event.stopPropagation();
      if (state.expanded.has(node.path)) state.expanded.delete(node.path);
      else state.expanded.add(node.path);
      renderTree();
    });
    row.appendChild(toggle);
  } else {
    const spacer = document.createElement("span");
    spacer.className = "tree-spacer";
    row.appendChild(spacer);
  }

  const name = document.createElement("span");
  name.className = "node-name";
  name.textContent = node.name;
  row.appendChild(name);

  if (isContainer(node)) {
    const count = document.createElement("span");
    count.className = "node-count";
    if (node.kind === "object") count.textContent = node.childCount + " keys";
    else if (node.kind === "array") count.textContent = node.childCount + " items";
    else if (node.kind === "document") count.textContent = "children: " + node.childCount;
    else count.textContent = "children: " + node.childCount + ", attributes: " + node.attributes.length;
    row.appendChild(count);
  } else {
    const value = document.createElement("span");
    value.className = "node-value";
    value.textContent = previewValue(node);
    row.appendChild(value);
  }

  if (node.duplicate) {
    const dup = document.createElement("span");
    dup.className = "node-dup";
    const occurrence = pathOccurrence(node.path);
    dup.textContent = "duplicate #" + occurrence;
    row.appendChild(dup);
  }

  row.addEventListener("click", (event) => {
    // Child rows live inside the expanded group inside the parent row, so a
    // descendant click would otherwise bubble to every ancestor row handler and
    // select the last ancestor. Stop here so the clicked row is the selection.
    event.stopPropagation();
    selectNode(node.path);
  });

  if (isContainer(node) && state.expanded.has(node.path)) {
    const group = document.createElement("div");
    group.className = "tree-group";
    group.setAttribute("role", "group");
    for (const child of containerKids(node)) group.appendChild(buildRow(child));
    row.appendChild(group);
  }
  return row;
}

function renderTree() {
  els.tree.textContent = "";
  if (!state.loaded) return;
  els.tree.appendChild(buildRow(state.root));
}

function renderSource() {
  els.source.textContent = "";
  const fragment = document.createDocumentFragment();
  const node = state.loaded && state.selected ? core.getNode(state.root, state.selected) : null;
  let mark = null;
  if (node) {
    if (node.start > 0) {
      fragment.appendChild(document.createTextNode(state.source.slice(0, node.start)));
    }
    mark = document.createElement("mark");
    mark.id = "st-source-highlight";
    mark.textContent = state.source.slice(node.start, node.end);
    fragment.appendChild(mark);
    if (node.end < state.source.length) {
      fragment.appendChild(document.createTextNode(state.source.slice(node.end)));
    }
  } else {
    fragment.appendChild(document.createTextNode(state.source));
  }
  els.source.appendChild(fragment);
  if (mark) mark.scrollIntoView({ block: "nearest" });
}

function renderInspector() {
  const node = state.loaded && state.selected ? core.getNode(state.root, state.selected) : null;
  if (!node) {
    els.path.value = "";
    els.name.textContent = "";
    els.type.textContent = "";
    els.value.textContent = "";
    els.meta.textContent = "";
    return;
  }
  els.path.value = node.path;
  els.name.textContent = node.name;
  els.type.textContent = node.kind;
  els.value.textContent = isContainer(node) ? "" : node.value;
  els.meta.textContent = "";
  const addLine = (text) => {
    const div = document.createElement("div");
    div.textContent = text;
    els.meta.appendChild(div);
  };
  addLine("line " + node.line + ", column " + node.column);
  addLine("offsets " + node.start + ".." + node.end);
  addLine("raw: " + node.raw);
  if (node.kind === "object") {
    addLine("children: " + node.childCount);
    addLine("duplicate keys: " +
      (node.duplicateKeys.length > 0 ? node.duplicateKeys.join(", ") : "none"));
  } else if (node.kind === "array") {
    addLine("items: " + node.childCount);
  } else if (node.kind === "string") {
    addLine("characters: " + Array.from(node.value).length);
  } else if (node.kind === "number") {
    const info = core.numberInfo(node.value);
    addLine("lexeme: " + node.raw);
    addLine("integer: " + (info.integer ? "yes" : "no"));
    addLine("safe integer: " + (info.safeInteger ? "yes" : "no"));
  } else if (node.kind === "document") {
    addLine("children: " + node.childCount);
  } else if (node.kind === "element") {
    addLine("children: " + node.childCount);
    addLine("attributes: " + node.attributes.length);
    addLine("name: " + node.name);
    addLine("local name: " + node.localName);
    addLine("prefix: " + (node.prefix || "(none)"));
    addLine("namespace: " + (node.namespaceUri || "(none)"));
  } else if (node.kind === "attribute") {
    addLine("name: " + node.key);
    addLine("local name: " + node.localName);
    addLine("prefix: " + (node.prefix || "(none)"));
    addLine("namespace: " + (node.namespaceUri || "(none)"));
    addLine("namespace declaration: " + (node.isNamespaceDeclaration ? "yes" : "no"));
    addLine("characters: " + Array.from(node.value).length);
  } else if (node.kind === "processing-instruction") {
    addLine("target: " + node.key);
    addLine("characters: " + Array.from(node.value).length);
  } else if (XML_LEAF_KINDS.has(node.kind)) {
    addLine("characters: " + Array.from(node.value).length);
  }
  if (node.duplicate) {
    const info = state.dupInfo.get(node.path);
    if (info) addLine("duplicate: occurrence " + info.occurrence + " of " + info.total);
  }
}

function variableDisplayValue(row) {
  if (row.type === "object") return "{" + row.childCount + " keys}";
  if (row.type === "array") return "[" + row.childCount + " items]";
  if (row.type === "document") return "[" + row.childCount + " children]";
  if (row.type === "element") {
    return "{" + row.childCount + " children, " + (state.attrCount.get(row.path) || 0) + " attributes}";
  }
  return row.value;
}

function renderVariables() {
  const tbody = els.variables.tBodies[0];
  tbody.textContent = "";
  if (!state.loaded) return;
  const rows = core.flattenNodes(state.root);
  const fragment = document.createDocumentFragment();
  for (const row of rows) {
    const tr = document.createElement("tr");
    tr.dataset.path = row.path;
    const cells = [row.path, row.type, variableDisplayValue(row)];
    for (const cell of cells) {
      const td = document.createElement("td");
      td.textContent = cell;
      tr.appendChild(td);
    }
    tr.addEventListener("click", () => { selectNode(row.path); });
    fragment.appendChild(tr);
  }
  tbody.appendChild(fragment);
  applyVariableFilters();
  markVariableSelection();
}

function markVariableSelection() {
  for (const tr of els.variables.tBodies[0].rows) {
    if (tr.dataset.path === state.selected) tr.setAttribute("aria-selected", "true");
    else tr.removeAttribute("aria-selected");
  }
}

function applyVariableFilters() {
  if (!state.loaded) return;
  const query = els.varFilter.value.toLowerCase();
  const type = els.varType.value;
  for (const tr of els.variables.tBodies[0].rows) {
    const cells = tr.children;
    const hay = (cells[0].textContent + "\n" + cells[1].textContent + "\n" +
      cells[2].textContent).toLowerCase();
    const queryOk = query === "" || hay.indexOf(query) !== -1;
    const typeOk = type === "all" || cells[1].textContent === type;
    tr.hidden = !(queryOk && typeOk);
  }
}

function renderSummary() {
  els.summary.textContent = state.loaded
    ? "Nodes: " + state.nodeCount + " | Root: " + state.root.kind +
      " | Source: " + state.source.length + " chars" +
      (state.dirty ? " | Unsaved edits" : "")
    : "";
}

// ---------- tree find ----------

function expandAncestors(path) {
  let parent = state.parentMap.get(path);
  while (parent !== null && parent !== undefined) {
    state.expanded.add(parent);
    parent = state.parentMap.get(parent);
  }
}

function treeFind(query) {
  els.treeFind.value = query;
  state.treeMatches = state.loaded && query !== ""
    ? core.findMatches(state.root, query, { target: "any" }).matches
    : [];
  state.treeMatchSet = new Set(state.treeMatches);
  if (state.loaded) {
    state.expanded.add("$");
    for (const match of state.treeMatches) expandAncestors(match);
  }
  renderTree();
  els.treeFindStatus.textContent = query === ""
    ? "No filter"
    : (state.treeMatches.length === 0 ? "No matches" : state.treeMatches.length + " matches");
  return state.treeMatches.slice();
}

// ---------- selection ----------

function selectNode(path) {
  if (!state.loaded) {
    return { ok: false, error: { code: "not-found", message: "No document loaded." } };
  }
  const node = core.getNode(state.root, path);
  if (!node) {
    return { ok: false, error: { code: "not-found", message: "No node at path " + path + "." } };
  }
  expandAncestors(path);
  state.selected = path;
  renderTree();
  renderSource();
  renderInspector();
  markVariableSelection();
  els.status.textContent = "Selected " + path + ".";
  return { ok: true };
}

// Deepest node whose span (start inclusive, end exclusive) contains the
// offset, preferring greater depth; null when the offset is outside the root.
function deepestNodeAt(offset) {
  let node = state.root;
  if (offset < node.start || offset >= node.end) return null;
  while (isContainer(node)) {
    let next = null;
    for (const kid of containerKids(node)) {
      if (offset >= kid.start && offset < kid.end) {
        next = kid;
        break;
      }
    }
    if (!next) return node;
    node = next;
  }
  return node;
}

function selectAtOffset(offset) {
  if (!state.loaded) {
    return { ok: false, error: { code: "#VALUE!", message: "No document loaded." } };
  }
  const node = deepestNodeAt(offset);
  if (!node) {
    return { ok: false, error: { code: "#VALUE!", message: "No node at offset " + offset + "." } };
  }
  const result = selectNode(node.path);
  if (!result.ok) return result;
  return { ok: true, path: node.path };
}

function locateFromSource() {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 ||
      !els.source.contains(selection.getRangeAt(0).startContainer)) {
    els.status.textContent = "Select text in the source first.";
    return;
  }
  const range = selection.getRangeAt(0);
  const measure = document.createRange();
  measure.setStart(els.source, 0);
  measure.setEnd(range.startContainer, range.startOffset);
  const offset = measure.toString().length;
  if (!state.loaded || !deepestNodeAt(offset)) {
    els.status.textContent = "No node at that offset.";
    return;
  }
  selectAtOffset(offset);
}

// ---------- loading ----------

function buildAuxState() {
  state.parentMap = new Map([["$", null]]);
  state.dupInfo = new Map();
  state.attrCount = new Map();
  const stack = [state.root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!isContainer(node)) continue;
    if (node.kind === "object") {
      const counts = new Map();
      for (const m of node.members) counts.set(m.key, (counts.get(m.key) || 0) + 1);
      const seen = new Map();
      for (const m of node.members) {
        state.parentMap.set(m.path, node.path);
        const total = counts.get(m.key);
        if (total > 1) {
          const occurrence = (seen.get(m.key) || 0) + 1;
          seen.set(m.key, occurrence);
          state.dupInfo.set(m.path, { occurrence, total });
        }
      }
      for (const m of node.members) stack.push(m);
    } else if (node.kind === "array") {
      for (const m of node.items) {
        state.parentMap.set(m.path, node.path);
        stack.push(m);
      }
    } else if (node.kind === "document") {
      for (const m of node.children) {
        state.parentMap.set(m.path, node.path);
        stack.push(m);
      }
    } else if (node.kind === "element") {
      state.attrCount.set(node.path, node.attributes.length);
      for (const a of node.attributes) state.parentMap.set(a.path, node.path);
      for (const c of node.children) {
        state.parentMap.set(c.path, node.path);
        stack.push(c);
      }
    }
  }
}

function renderAll() {
  renderTree();
  renderSource();
  renderInspector();
  renderVariables();
  renderSummary();
}

function loadText(text, options = {}) {
  const format = (options && options.format) || (els.format && els.format.value) || "auto";
  const result = core.parseDocument(text, format);
  if (!result.ok) {
    const error = {
      message: result.error.message,
      offset: result.error.offset,
      line: result.error.line,
      column: result.error.column,
    };
    state.error = error;
    els.error.textContent = "line " + error.line + ", column " + error.column + ": " + error.message;
    els.status.textContent = state.loaded
      ? "Load failed; the previous document is unchanged."
      : "No document loaded.";
    return { ok: false, error: Object.assign({}, error) };
  }
  state.loaded = true;
  state.source = text;
  state.root = result.root;
  state.format = result.format;
  state.hadBom = result.hadBom;
  state.nodeCount = result.nodeCount;
  state.savedSource = text;
  state.dirty = false;
  state.selected = null;
  state.treeMatches = [];
  state.treeMatchSet = new Set();
  state.expanded = new Set(["$"]);
  state.error = null;
  els.error.textContent = "";
  els.treeFind.value = "";
  els.treeFindStatus.textContent = "No filter";
  els.varFilter.value = "";
  els.varType.value = "all";
  clearValidation();
  clearXmlValidation();
  els.edit.value = text;
  buildAuxState();
  renderAll();
  els.status.textContent = "Loaded " + result.nodeCount + " nodes (root " + state.root.kind + ").";
  return { ok: true };
}

function loadBytes(bytes, options = {}) {
  const decoded = core.decodeUtf8(bytes);
  if (!decoded.ok) {
    state.error = { message: decoded.error.message, offset: decoded.error.offset };
    els.error.textContent = "Decode failed: " + decoded.error.message;
    els.status.textContent = state.loaded
      ? "Load failed; the previous document is unchanged."
      : "No document loaded.";
    return { ok: false, error: Object.assign({}, decoded.error) };
  }
  const result = loadText(decoded.text, options);
  if (result.ok) {
    state.hadBom = decoded.hadBom;
    return { ok: true, hadBom: decoded.hadBom };
  }
  return result;
}

// ---------- source editing ----------

function applyEdit(text) {
  if (!state.loaded) {
    return { ok: false, error: { message: "No document loaded.", offset: 0, line: 1, column: 1 } };
  }
  const result = core.parseDocument(text, (els.format && els.format.value) || "auto");
  if (!result.ok) {
    const error = {
      message: result.error.message,
      offset: result.error.offset,
      line: result.error.line,
      column: result.error.column,
    };
    state.error = error;
    els.error.textContent = "line " + error.line + ", column " + error.column + ": " + error.message;
    els.status.textContent = "Edit failed; the previous document is unchanged.";
    return { ok: false, error: Object.assign({}, error) };
  }
  state.loaded = true;
  state.source = text;
  state.root = result.root;
  state.format = result.format;
  // hadBom is preserved from the loaded device; saveBytes keeps writing the
  // BOM the document was loaded with.
  state.nodeCount = result.nodeCount;
  state.selected = null;
  state.treeMatches = [];
  state.treeMatchSet = new Set();
  state.expanded = new Set(["$"]);
  state.error = null;
  els.error.textContent = "";
  els.treeFind.value = "";
  els.treeFindStatus.textContent = "No filter";
  els.varFilter.value = "";
  els.varType.value = "all";
  clearValidation();
  clearXmlValidation();
  // savedSource stays the clean baseline; dirty compares against it.
  state.dirty = text !== state.savedSource;
  els.edit.value = text;
  buildAuxState();
  renderAll();
  els.status.textContent = "Applied edit: " + result.nodeCount + " nodes (root " + state.root.kind + ").";
  return { ok: true };
}

// ---------- JSON tree editing (source-splice, JSON only) ----------

function treeEditFailure(message) {
  const error = { message };
  state.error = error;
  els.error.textContent = message;
  els.status.textContent = "Tree edit failed; the previous document is unchanged.";
  return { ok: false, error: { message } };
}

function treeEditPrecheck() {
  if (!state.loaded) return treeEditFailure("No document loaded.");
  if (state.format !== "json") {
    return treeEditFailure("JSON tree edits are only available for JSON documents; XML uses XML tree edits and HTML uses HTML tree edits.");
  }
  return null;
}

function executeTreeEdit(coreFunction, args) {
  const pre = treeEditPrecheck();
  if (pre) return pre;
  let result;
  try {
    result = coreFunction.apply(null, [state.source].concat(args));
  } catch (error) {
    return treeEditFailure((error && error.message) || "Tree edit failed.");
  }
  if (!result || !result.ok) {
    return treeEditFailure((result && result.error && result.error.message) || "Tree edit failed.");
  }
  const parsed = core.parseJson(result.source);
  if (!parsed.ok) return treeEditFailure("Edited source is not valid JSON.");
  state.loaded = true;
  state.source = result.source;
  state.root = parsed.root;
  state.format = "json";
  state.nodeCount = parsed.nodeCount;
  state.selected = null;
  state.treeMatches = [];
  state.treeMatchSet = new Set();
  state.expanded = new Set(["$"]);
  state.error = null;
  els.error.textContent = "";
  els.treeFind.value = "";
  els.treeFindStatus.textContent = "No filter";
  els.varFilter.value = "";
  els.varType.value = "all";
  clearValidation();
  clearXmlValidation();
  state.dirty = result.source !== state.savedSource;
  els.edit.value = result.source;
  buildAuxState();
  renderAll();
  els.status.textContent = "Tree edit applied: " + parsed.nodeCount + " nodes (root " + state.root.kind + ").";
  return { ok: true };
}

function setJsonValue(path, valueText) {
  return executeTreeEdit(core.jsonSetValue, [path, valueText]);
}

function renameJsonKey(path, newKey) {
  return executeTreeEdit(core.jsonRenameKey, [path, newKey]);
}

function addJsonMember(path, key, valueText) {
  return executeTreeEdit(core.jsonAddMember, [path, key, valueText]);
}

function addJsonItem(path, index, valueText) {
  const pre = treeEditPrecheck();
  if (pre) return pre;
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0) {
    return treeEditFailure("Index must be a non-negative integer.");
  }
  return executeTreeEdit(core.jsonAddItem, [path, index, valueText]);
}

function removeJsonNode(path) {
  return executeTreeEdit(core.jsonRemoveNode, [path]);
}

// ---------- XML tree editing (source-splice, XML only) ----------

function xmlTreeEditFailure(message) {
  state.error = { message };
  els.error.textContent = message;
  els.status.textContent = "XML tree edit failed; the previous document is unchanged.";
  return { ok: false, error: { message } };
}

function xmlTreeEditPrecheck() {
  if (!state.loaded) return xmlTreeEditFailure("No document loaded.");
  if (state.format !== "xml") {
    return xmlTreeEditFailure("XML tree edits are only available for XML documents; JSON uses JSON tree edits and HTML uses HTML tree edits.");
  }
  return null;
}

function executeXmlTreeEdit(coreFunction, args) {
  const pre = xmlTreeEditPrecheck();
  if (pre) return pre;
  let result;
  try {
    result = coreFunction.apply(null, [state.source].concat(args));
  } catch (error) {
    return xmlTreeEditFailure((error && error.message) || "XML tree edit failed.");
  }
  if (!result || !result.ok) {
    return xmlTreeEditFailure((result && result.error && result.error.message) || "XML tree edit failed.");
  }
  const parsed = core.parseXml(result.source);
  if (!parsed.ok) return xmlTreeEditFailure("Edited source is not valid XML.");
  state.loaded = true;
  state.source = result.source;
  state.root = parsed.root;
  state.format = "xml";
  state.nodeCount = parsed.nodeCount;
  // hadBom and savedSource are preserved: saveBytes keeps writing the BOM the
  // document was loaded with and dirty compares against the saved baseline.
  state.selected = null;
  state.treeMatches = [];
  state.treeMatchSet = new Set();
  state.expanded = new Set(["$"]);
  state.error = null;
  els.error.textContent = "";
  els.treeFind.value = "";
  els.treeFindStatus.textContent = "No filter";
  els.varFilter.value = "";
  els.varType.value = "all";
  clearValidation();
  clearXmlValidation();
  state.dirty = result.source !== state.savedSource;
  els.edit.value = result.source;
  buildAuxState();
  renderAll();
  els.status.textContent = "XML tree edit applied: " + parsed.nodeCount + " nodes (root " + state.root.kind + ").";
  return { ok: true };
}

function setXmlValue(path, valueText) {
  return executeXmlTreeEdit(core.xmlSetValue, [path, valueText]);
}

function renameXmlNode(path, newName) {
  return executeXmlTreeEdit(core.xmlRenameName, [path, newName]);
}

function addXmlAttribute(path, name, valueText) {
  return executeXmlTreeEdit(core.xmlAddAttribute, [path, name, valueText]);
}

function removeXmlAttribute(path) {
  return executeXmlTreeEdit(core.xmlRemoveAttribute, [path]);
}

function removeXmlNode(path) {
  return executeXmlTreeEdit(core.xmlRemoveNode, [path]);
}

// ---------- HTML tree editing (inert source-splice, HTML only) ----------

function htmlTreeEditFailure(message) {
  state.error = { message };
  els.error.textContent = message;
  els.status.textContent = "HTML tree edit failed; the previous document is unchanged.";
  return { ok: false, error: { message } };
}

function htmlTreeEditPrecheck() {
  if (!state.loaded) return htmlTreeEditFailure("No document loaded.");
  if (state.format !== "html") {
    return htmlTreeEditFailure("HTML tree edits are only available for HTML documents; JSON and XML use their own tree edits.");
  }
  return null;
}

function executeHtmlTreeEdit(coreFunction, args) {
  const pre = htmlTreeEditPrecheck();
  if (pre) return pre;
  let result;
  try {
    result = coreFunction.apply(null, [state.source].concat(args));
  } catch (error) {
    return htmlTreeEditFailure((error && error.message) || "HTML tree edit failed.");
  }
  if (!result || !result.ok) {
    return htmlTreeEditFailure((result && result.error && result.error.message) || "HTML tree edit failed.");
  }
  const parsed = core.parseHtml(result.source);
  if (!parsed.ok) return htmlTreeEditFailure("Edited source is not valid HTML.");
  state.loaded = true;
  state.source = result.source;
  state.root = parsed.root;
  state.format = "html";
  state.nodeCount = parsed.nodeCount;
  // hadBom and savedSource are preserved: saveBytes keeps writing the BOM the
  // document was loaded with and dirty compares against the saved baseline.
  state.selected = null;
  state.treeMatches = [];
  state.treeMatchSet = new Set();
  state.expanded = new Set(["$"]);
  state.error = null;
  els.error.textContent = "";
  els.treeFind.value = "";
  els.treeFindStatus.textContent = "No filter";
  els.varFilter.value = "";
  els.varType.value = "all";
  clearValidation();
  clearXmlValidation();
  state.dirty = result.source !== state.savedSource;
  els.edit.value = result.source;
  buildAuxState();
  renderAll();
  els.status.textContent = "HTML tree edit applied: " + parsed.nodeCount + " nodes (root " + state.root.kind + ").";
  return { ok: true };
}

function setHtmlValue(path, valueText) {
  return executeHtmlTreeEdit(core.htmlSetValue, [path, valueText]);
}

function renameHtmlNode(path, newName) {
  return executeHtmlTreeEdit(core.htmlRenameName, [path, newName]);
}

function addHtmlAttribute(path, name, valueText) {
  return executeHtmlTreeEdit(core.htmlAddAttribute, [path, name, valueText]);
}

function removeHtmlAttribute(path) {
  return executeHtmlTreeEdit(core.htmlRemoveAttribute, [path]);
}

function removeHtmlNode(path) {
  return executeHtmlTreeEdit(core.htmlRemoveNode, [path]);
}

// ---------- canonical serialization (explicit formatting action) ----------

function serializeFailure(message) {
  state.error = { message };
  els.error.textContent = message;
  els.status.textContent = "Serialization failed; the previous document is unchanged.";
  return { ok: false, error: { message } };
}

function serializeDocument() {
  if (!state.loaded) return serializeFailure("No document loaded.");
  let result = null;
  try {
    if (state.format === "json") result = core.serializeJson(state.source);
    else if (state.format === "xml") result = core.serializeXml(state.source);
    else if (state.format === "html") result = core.serializeHtml(state.source);
    else return serializeFailure("Unsupported document format for serialization.");
  } catch (error) {
    return serializeFailure((error && error.message) || "Serialization failed.");
  }
  if (!result || !result.ok) {
    return serializeFailure((result && result.error && result.error.message) || "Serialization failed.");
  }
  const parser = state.format === "json" ? core.parseJson
    : state.format === "xml" ? core.parseXml : core.parseHtml;
  const parsed = parser(result.text);
  if (!parsed || !parsed.ok) {
    return serializeFailure("Serialized source is not valid " +
      (state.format === "json" ? "JSON." : state.format === "xml" ? "XML." : "HTML."));
  }
  // The canonical text is adopted as a dirty source edit; savedSource and
  // hadBom are preserved, so dirty compares against the saved baseline and
  // saveBytes keeps writing the original BOM presence. No auto-save happens.
  state.loaded = true;
  state.source = result.text;
  state.root = parsed.root;
  state.nodeCount = parsed.nodeCount;
  state.selected = null;
  state.treeMatches = [];
  state.treeMatchSet = new Set();
  state.expanded = new Set(["$"]);
  state.error = null;
  els.error.textContent = "";
  els.treeFind.value = "";
  els.treeFindStatus.textContent = "No filter";
  els.varFilter.value = "";
  els.varType.value = "all";
  clearValidation();
  clearXmlValidation();
  state.dirty = result.text !== state.savedSource;
  els.edit.value = result.text;
  buildAuxState();
  renderAll();
  els.status.textContent = "Document serialized: " + parsed.nodeCount + " nodes (root " + state.root.kind + ").";
  return { ok: true };
}

// ---------- JSON Schema validation (read-only inspection, JSON only) ----------
//
// Validation never modifies, dirties, saves, or sends the document or the
// schema: it reads the loaded JSON source and the local schema text only.
// Any document change (load, source edit, tree edit, serialization) and any
// schema text/file change clears the previous validation result.

function cloneIssue(issue) {
  return {
    path: issue.path,
    line: issue.line,
    column: issue.column,
    keyword: issue.keyword,
    message: issue.message,
  };
}

function clearValidation() {
  state.validation = null;
  els.validation.textContent = "";
  els.validationStatus.textContent = "Not validated.";
}

function validationFailure(message) {
  state.error = { message };
  els.error.textContent = message;
  els.status.textContent = "Schema validation failed; the document is unchanged.";
  state.validation = null;
  els.validation.textContent = "";
  els.validationStatus.textContent = "Validation failed.";
  return { ok: false, error: { message } };
}

function renderValidation(issues) {
  els.validation.textContent = "";
  for (const issue of issues) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "st-issue";
    button.dataset.path = issue.path;
    button.dataset.keyword = issue.keyword;
    button.textContent = issue.path + " (" + issue.line + ":" + issue.column + ") " +
      issue.keyword + ": " + issue.message;
    button.addEventListener("click", () => { selectNode(issue.path); });
    els.validation.appendChild(button);
  }
}

function validateJsonSchema(schemaText) {
  const schema = schemaText === undefined ? els.schema.value : schemaText;
  if (!state.loaded) return validationFailure("No document loaded.");
  if (state.format !== "json") {
    return validationFailure(
      "JSON Schema validation is only available for JSON documents; XML and HTML are not validated.");
  }
  let result = null;
  try {
    result = core.validateJsonSchema(state.source, schema);
  } catch (error) {
    return validationFailure((error && error.message) || "Schema validation failed.");
  }
  if (!result || !result.ok) {
    return validationFailure(
      (result && result.error && result.error.message) || "Schema validation failed.");
  }
  const issues = result.issues.map(cloneIssue);
  state.error = null;
  els.error.textContent = "";
  state.validation = { valid: result.valid, issues };
  renderValidation(issues);
  const count = issues.length;
  els.validationStatus.textContent = result.valid
    ? "Valid."
    : "Invalid: " + count + (count === 1 ? " issue." : " issues.");
  els.status.textContent = result.valid
    ? "Schema validation passed: 0 issues."
    : "Schema validation found " + count + (count === 1 ? " issue." : " issues.");
  return { ok: true, valid: result.valid, issues: issues.map(cloneIssue) };
}

function getValidation() {
  if (!state.validation) return null;
  return {
    valid: state.validation.valid,
    issues: state.validation.issues.map(cloneIssue),
  };
}

// ---------- XML Schema (XSD) validation (read-only inspection, XML only) ----------
//
// Validation never modifies, dirties, saves, or sends the document or the
// schema: it reads the loaded XML source and the local XSD text only. The
// two validations are independent: document changes clear both, XSD
// input/file changes clear only the XML result, and JSON schema input/file
// changes clear only the JSON result.

function clearXmlValidation() {
  state.xmlValidation = null;
  els.xsdValidation.textContent = "";
  els.xsdStatus.textContent = "Not validated.";
}

function xmlValidationFailure(message) {
  state.error = { message };
  els.error.textContent = message;
  els.status.textContent = "Schema validation failed; the document is unchanged.";
  state.xmlValidation = null;
  els.xsdValidation.textContent = "";
  els.xsdStatus.textContent = "Validation failed.";
  return { ok: false, error: { message } };
}

function renderXmlValidation(issues) {
  els.xsdValidation.textContent = "";
  for (const issue of issues) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "st-issue";
    button.dataset.path = issue.path;
    button.dataset.keyword = issue.keyword;
    button.textContent = issue.path + " (" + issue.line + ":" + issue.column + ") " +
      issue.keyword + ": " + issue.message;
    button.addEventListener("click", () => { selectNode(issue.path); });
    els.xsdValidation.appendChild(button);
  }
}

function validateXmlSchema(schemaText) {
  const schema = schemaText === undefined ? els.xsd.value : schemaText;
  if (!state.loaded) return xmlValidationFailure("No document loaded.");
  if (state.format !== "xml") {
    return xmlValidationFailure(
      "XML Schema validation is only available for XML documents; JSON and HTML are not validated.");
  }
  let result = null;
  try {
    result = core.validateXmlSchema(state.source, schema);
  } catch (error) {
    return xmlValidationFailure((error && error.message) || "Schema validation failed.");
  }
  if (!result || !result.ok) {
    return xmlValidationFailure(
      (result && result.error && result.error.message) || "Schema validation failed.");
  }
  const issues = result.issues.map(cloneIssue);
  state.error = null;
  els.error.textContent = "";
  state.xmlValidation = { valid: result.valid, issues };
  renderXmlValidation(issues);
  const count = issues.length;
  els.xsdStatus.textContent = result.valid
    ? "Valid."
    : "Invalid: " + count + (count === 1 ? " issue." : " issues.");
  els.status.textContent = result.valid
    ? "XML Schema validation passed: 0 issues."
    : "XML Schema validation found " + count + (count === 1 ? " issue." : " issues.");
  return { ok: true, valid: result.valid, issues: issues.map(cloneIssue) };
}

function getXmlValidation() {
  if (!state.xmlValidation) return null;
  return {
    valid: state.xmlValidation.valid,
    issues: state.xmlValidation.issues.map(cloneIssue),
  };
}

function saveBytes() {
  if (!state.loaded) {
    return { ok: false, error: { message: "No document loaded." } };
  }
  return core.encodeUtf8(state.source, state.hadBom);
}

function markSaved() {
  if (!state.loaded) {
    return { ok: false, error: { message: "No document loaded." } };
  }
  state.savedSource = state.source;
  state.dirty = false;
  return { ok: true };
}

// Minimal valid template per format; the exact strings are the contract.
const NEW_TEMPLATES = {
  json: "{}\n",
  xml: '<?xml version="1.0"?>\n<root></root>\n',
  html: "<!DOCTYPE html>\n<html></html>\n",
};

function newDocument(relativePath) {
  let format = null;
  if (els.format && els.format.value && els.format.value !== "auto") {
    format = els.format.value;
  } else {
    const name = typeof relativePath === "string" ? relativePath.split("/").pop() : "";
    const dot = name.lastIndexOf(".");
    const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
    if (extension === "json") format = "json";
    else if (extension === "xml") format = "xml";
    else if (extension === "html" || extension === "htm") format = "html";
    if (!format) {
      return {
        ok: false,
        error: {
          message: "Choose JSON, XML, or HTML in the format selector or use a .json/.xml/.html path.",
          offset: 0,
          line: 1,
          column: 1,
        },
      };
    }
  }
  const template = NEW_TEMPLATES[format];
  const result = loadText(template, { format });
  if (!result.ok) return result;
  state.hadBom = false;
  els.edit.value = template;
  return { ok: true };
}

// ---------- automation surface ----------

function getState() {
  return {
    loaded: state.loaded,
    source: state.source,
    format: state.format,
    selected: state.selected,
    error: copyStateError(),
    hadBom: state.hadBom,
    dirty: state.dirty,
    nodeCount: state.nodeCount,
    rootKind: state.loaded && state.root ? state.root.kind : null,
    treeMatches: state.treeMatches.slice(),
  };
}

function flatten() {
  return state.loaded ? core.flattenNodes(state.root) : [];
}

function getNode(path) {
  if (!state.loaded) return null;
  const node = core.getNode(state.root, path);
  return node ? structuredClone(node) : null;
}

function matches(query, options) {
  if (!state.loaded) return { ok: true, matches: [] };
  return core.findMatches(state.root, query, options);
}

function filterVariables(query, type) {
  els.varFilter.value = query;
  if (Array.prototype.some.call(els.varType.options, (o) => o.value === type)) {
    els.varType.value = type;
  }
  applyVariableFilters();
}

const structuredStudio = {
  loadText,
  loadBytes,
  getState,
  selectNode,
  selectAtOffset,
  flatten,
  getNode,
  matches,
  treeFind,
  filterVariables,
  applyEdit,
  setJsonValue,
  renameJsonKey,
  addJsonMember,
  addJsonItem,
  removeJsonNode,
  setXmlValue,
  renameXmlNode,
  addXmlAttribute,
  removeXmlAttribute,
  removeXmlNode,
  setHtmlValue,
  renameHtmlNode,
  addHtmlAttribute,
  removeHtmlAttribute,
  removeHtmlNode,
  serializeDocument,
  validateJsonSchema,
  getValidation,
  validateXmlSchema,
  getXmlValidation,
  saveBytes,
  markSaved,
  newDocument,
};
window.structuredStudio = structuredStudio;

// ---------- wiring ----------

els.file.addEventListener("change", async () => {
  const file = els.file.files && els.file.files[0];
  if (!file) return;
  const bytes = new Uint8Array(await file.arrayBuffer());
  loadBytes(bytes);
});
els.loadText.addEventListener("click", () => { loadText(els.input.value); });
els.applyEditButton.addEventListener("click", () => { applyEdit(els.edit.value); });
els.jsonSetValue.addEventListener("click", () => { setJsonValue(state.selected, els.jsonValue.value); });
els.jsonRenameKey.addEventListener("click", () => { renameJsonKey(state.selected, els.jsonKey.value); });
els.jsonAddMember.addEventListener("click", () => { addJsonMember(state.selected, els.jsonKey.value, els.jsonValue.value); });
els.jsonAddItem.addEventListener("click", () => {
  const raw = els.jsonIndex.value.trim();
  const index = /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
  addJsonItem(state.selected, index, els.jsonValue.value);
});
els.jsonRemove.addEventListener("click", () => { removeJsonNode(state.selected); });
els.xmlSetValue.addEventListener("click", () => { setXmlValue(state.selected, els.xmlValue.value); });
els.xmlRenameNode.addEventListener("click", () => { renameXmlNode(state.selected, els.xmlName.value); });
els.xmlAddAttribute.addEventListener("click", () => { addXmlAttribute(state.selected, els.xmlName.value, els.xmlValue.value); });
els.xmlRemoveAttribute.addEventListener("click", () => { removeXmlAttribute(state.selected); });
els.xmlRemoveNode.addEventListener("click", () => { removeXmlNode(state.selected); });
els.htmlSetValue.addEventListener("click", () => { setHtmlValue(state.selected, els.htmlValue.value); });
els.htmlRenameNode.addEventListener("click", () => { renameHtmlNode(state.selected, els.htmlName.value); });
els.htmlAddAttribute.addEventListener("click", () => { addHtmlAttribute(state.selected, els.htmlName.value, els.htmlValue.value); });
els.htmlRemoveAttribute.addEventListener("click", () => { removeHtmlAttribute(state.selected); });
els.htmlRemoveNode.addEventListener("click", () => { removeHtmlNode(state.selected); });
els.serializeButton.addEventListener("click", () => { serializeDocument(); });
els.validateButton.addEventListener("click", () => { validateJsonSchema(els.schema.value); });
els.schema.addEventListener("input", () => { clearValidation(); });
els.validateXsdButton.addEventListener("click", () => { validateXmlSchema(els.xsd.value); });
els.xsd.addEventListener("input", () => { clearXmlValidation(); });
els.xsdFile.addEventListener("change", async () => {
  const file = els.xsdFile.files && els.xsdFile.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    els.xsd.value = text;
    clearXmlValidation();
    els.error.textContent = "";
    els.status.textContent = "Schema loaded from " + file.name + ".";
  } catch (error) {
    els.error.textContent = "Could not read schema file.";
    els.status.textContent = "Schema file load failed.";
  }
});
els.schemaFile.addEventListener("change", async () => {
  const file = els.schemaFile.files && els.schemaFile.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    els.schema.value = text;
    clearValidation();
    els.error.textContent = "";
    els.status.textContent = "Schema loaded from " + file.name + ".";
  } catch (error) {
    els.error.textContent = "Could not read schema file.";
    els.status.textContent = "Schema file load failed.";
  }
});
els.treeFind.addEventListener("input", () => { treeFind(els.treeFind.value); });
els.varFilter.addEventListener("input", applyVariableFilters);
els.varType.addEventListener("change", applyVariableFilters);
els.copyPath.addEventListener("click", () => {
  const path = els.path.value;
  els.status.textContent = "Path ready to copy.";
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    navigator.clipboard.writeText(path).then(
      () => { els.status.textContent = "Copied path."; },
      () => undefined);
  }
});
// Prevent the mousedown from collapsing the source selection before the
// click handler reads it.
els.locate.addEventListener("mousedown", (event) => { event.preventDefault(); });
els.locate.addEventListener("click", locateFromSource);

renderAll();
els.status.textContent = "No document loaded.";
