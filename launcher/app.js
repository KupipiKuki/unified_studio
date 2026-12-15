const byId = id => document.getElementById(id);
let session;
let loadedDocument;
let loadedPath;
let displayedSnapshot;
let newFileMode = false;
let busy = false;

function decodeBase64(value) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

function showDocumentMetadata(documentRecord, note = "") {
  const source = documentRecord.source.kind === "bytes"
    ? { ...documentRecord.source, bytesBase64: `[${decodeBase64(documentRecord.source.bytesBase64).length} bytes]` }
    : documentRecord.source;
  const metadata = JSON.stringify({ ...documentRecord, source }, null, 2);
  byId("result").textContent = note ? `${note}\n${metadata}` : metadata;
}

function updateButtons() {
  byId("read").disabled = busy;
  byId("new-file").disabled = busy;
  byId("save").disabled = busy || !(newFileMode || (loadedDocument && loadedPath === byId("path").value));
  byId("path").disabled = busy;
  byId("content").disabled = busy;
}

async function requestJson(url, payload, headers = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Studio-Session": session.sessionToken,
      ...headers,
    },
    body: JSON.stringify(payload),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message ?? result.code ?? `HTTP ${response.status}`);
  return result;
}

function setLoadedDocument(documentRecord, documentPath) {
  loadedDocument = documentRecord;
  loadedPath = documentPath;
  newFileMode = false;
}

function prepareEditor(documentRecord) {
  const editor = byId("content");
  const source = documentRecord.source;
  editor.readOnly = source.kind === "bytes" || source.lineEndings === "mixed";
  editor.value = source.kind === "text" ? source.text : "";
  displayedSnapshot = editor.value;
  if (source.kind === "bytes") {
    return `Loaded ${decodeBase64(source.bytesBase64).length} raw bytes. Exact bytes remain available for untouched save; use New file for new text.`;
  }
  if (source.lineEndings === "mixed") {
    return "Mixed or bare-CR source is preserved exactly; editing is disabled to prevent normalization.";
  }
  return "";
}

function lineEndings(text) {
  if (!text.includes("\n") && !text.includes("\r")) return "none";
  if (/\r(?!\n)/.test(text)) return "mixed";
  const crlf = text.includes("\r\n");
  const lf = /(^|[^\r])\n/.test(text);
  if (crlf && lf) return "mixed";
  return crlf ? "crlf" : "lf";
}

function documentForSave(pathSnapshot, textSnapshot) {
  if (newFileMode) {
    const extension = pathSnapshot.split("/").pop().split(".").pop().toLowerCase();
    const format = /^[a-z0-9._+-]{1,32}$/.test(extension) ? extension : "txt";
    const endings = lineEndings(textSnapshot);
    if (endings === "mixed") throw new Error("New text must use uniform LF or CRLF line endings.");
    return {
      schemaVersion: 1,
      kind: "document",
      id: "studio-document",
      revision: 1,
      dirty: true,
      format,
      source: { kind: "text", text: textSnapshot, encoding: "utf-8", lineEndings: endings },
    };
  }
  if (!loadedDocument || loadedPath !== pathSnapshot) {
    throw new Error("Read the selected path or choose New file before saving.");
  }
  const snapshot = structuredClone(loadedDocument);
  if (snapshot.source.kind === "bytes" || snapshot.source.lineEndings === "mixed" ||
      textSnapshot === displayedSnapshot) {
    snapshot.dirty = true;
    return snapshot;
  }
  let text = textSnapshot;
  if (loadedDocument.source.lineEndings === "crlf") text = text.replace(/\r?\n/g, "\r\n");
  const endings = lineEndings(text);
  if (endings === "mixed") throw new Error("Edited text must use uniform LF or CRLF line endings.");
  if (snapshot.revision >= Number.MAX_SAFE_INTEGER) throw new Error("Document revision cannot be incremented safely.");
  snapshot.revision += 1;
  snapshot.dirty = true;
  snapshot.source.text = text;
  snapshot.source.lineEndings = endings;
  return snapshot;
}

async function initialize() {
  session = await (await fetch("/session.json", { cache: "no-store" })).json();
  for (const [id, page] of [
    ["notepad", "notepad.html"],
    ["markdown", "markdown.html"],
    ["notebook", "notebook.html"],
  ]) {
    byId(id).href = new URL(page, session.peerOrigin).href;
  }
  byId("status").textContent = session.workspace.status === "approved"
    ? "Workspace approved for this run."
    : "No workspace authority. Restart with --workspace <absolute-directory>.";
  byId("path").addEventListener("input", updateButtons);

  byId("read").addEventListener("click", async () => {
    if (busy) return;
    const pathSnapshot = byId("path").value;
    busy = true;
    updateButtons();
    try {
      const documentRecord = await requestJson("/api/v1/read", {
        schemaVersion: 1,
        kind: "workspace",
        status: "approved",
        workspaceId: "local-workspace",
        relativePath: pathSnapshot,
      });
      setLoadedDocument(documentRecord, pathSnapshot);
      const note = prepareEditor(documentRecord);
      showDocumentMetadata(documentRecord, note);
    } catch (error) {
      byId("result").textContent = `Read failed: ${error.message}`;
    } finally {
      busy = false;
      updateButtons();
    }
  });

  byId("new-file").addEventListener("click", () => {
    if (busy) return;
    loadedDocument = undefined;
    loadedPath = undefined;
    newFileMode = true;
    displayedSnapshot = "";
    byId("content").readOnly = false;
    byId("content").value = "";
    byId("result").textContent = "New-file mode: save uses If-None-Match: * and will not replace an existing target.";
    updateButtons();
  });

  byId("save").addEventListener("click", async () => {
    if (busy) return;
    const pathSnapshot = byId("path").value;
    const textSnapshot = byId("content").value;
    let documentSnapshot;
    try {
      documentSnapshot = documentForSave(pathSnapshot, textSnapshot);
    } catch (error) {
      byId("result").textContent = `Save not started: ${error.message}`;
      return;
    }
    const createOnly = newFileMode;
    busy = true;
    updateButtons();
    try {
      const saved = await requestJson("/api/v1/save", {
        workspace: {
          schemaVersion: 1,
          kind: "workspace",
          status: "approved",
          workspaceId: "local-workspace",
          relativePath: pathSnapshot,
        },
        document: documentSnapshot,
      }, createOnly ? { "If-None-Match": "*" } : {});
      setLoadedDocument(saved, pathSnapshot);
      displayedSnapshot = textSnapshot;
      byId("result").textContent = `Saved ${pathSnapshot}; dirty=${saved.dirty}. Reopening infers file metadata from bytes.`;
    } catch (error) {
      byId("result").textContent = `Save failed: ${error.message}`;
    } finally {
      busy = false;
      updateButtons();
    }
  });
  updateButtons();
  initWorkbenches();
  initTransferSection();
  initExecSection();
}

// ---- MG4 workbench bridge (suite shell side; shared by Notepad + Markdown +
// Notebook) --------------------------------
// Each workbench runs on the peer origin and never receives file authority or
// the session token. This side validates every inbound message against the
// exact peer origin AND the embedded frame's window, always replies with the
// peer origin pinned as targetOrigin, and performs the authorized
// POST /api/v1/read and POST /api/v1/save calls itself. New file uses
// If-None-Match: * so a create cannot overwrite an existing document. The
// Notepad pilot's element ids ("wb-*"), channel, and every status string are
// unchanged; the Markdown increment reuses this bridge with "md-*" ids and the
// Notebook increment with "nb-*" ids, each on its own channel.
const WORKBENCHES = [
  {
    app: "notepad",
    label: "Notepad",
    prefix: "wb",
    channel: "unified-studio-notepad-workbench-v1",
    workbenchPath: "/notepad-workbench.html",
    standalonePage: "notepad.html",
    frameTitle: "Notepad workbench (peer origin)",
    stateKey: "exportEnding",
    stateLabel: (value) => `app export ending: ${value || "?"}`,
    denialTail: "The workbench keeps the document dirty and may offer its own download fallback; nothing was claimed saved.",
  },
  {
    app: "markdown",
    label: "Markdown",
    prefix: "md",
    channel: "unified-studio-markdown-workbench-v1",
    workbenchPath: "/markdown-workbench.html",
    standalonePage: "markdown.html",
    frameTitle: "Markdown workbench (peer origin)",
    stateKey: "saveStatus",
    stateLabel: (value) => `app save status: ${value || "?"}`,
    denialTail: "The workbench keeps the document dirty; the denial reaches the pinned app as a cancel so its download fallback never runs, and nothing was claimed saved.",
  },
  {
    app: "notebook",
    label: "Notebook",
    prefix: "nb",
    channel: "unified-studio-notebook-workbench-v1",
    workbenchPath: "/notebook-workbench.html",
    standalonePage: "notebook.html",
    frameTitle: "Notebook workbench (peer origin)",
    stateKey: "saveStatus",
    stateLabel: (value) => `app save status: ${value || "?"}`,
    denialTail: "The denial reaches the pinned app as a cancel before its snapshot download, so the notebook keeps its unsaved-to-file flag (closing the tab still prompts) and nothing was claimed saved.",
  },
  {
    app: "csv",
    label: "CSV",
    prefix: "csv",
    channel: "unified-studio-csv-workbench-v1",
    workbenchPath: "/csv-workbench.html",
    standalonePage: "csv.html",
    frameTitle: "CSV workbench (peer origin)",
    stateKey: "saveStatus",
    stateLabel: (value) => "save status: " + (value || "?"),
    denialTail: "The CSV workbench keeps the document dirty and wrote nothing; the refused export bytes never left the peer origin.",
  },
  {
    app: "structured",
    label: "Structured",
    prefix: "sst",
    channel: "unified-studio-structured-workbench-v1",
    workbenchPath: "/structured-workbench.html",
    standalonePage: "structured.html",
    frameTitle: "Structured workbench (peer origin)",
    stateKey: "format",
    stateLabel: (value) => "format: " + (value || "?"),
    readOnly: true,
    denialTail: "The read-only inspector keeps the loaded document and never writes the workspace; open the file again after an external change, or use the standalone page.",
  },
];

function wbBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  }
  return btoa(binary);
}

function wbBytesFromDocument(documentRecord) {
  if (documentRecord.source.kind === "text") return new TextEncoder().encode(documentRecord.source.text);
  return decodeBase64(documentRecord.source.bytesBase64);
}

function wbValidatePath(value) {
  if (!value) return "Enter a workspace-relative path in the workbench path box first.";
  if (/[\x00-\x1f\x7f]/.test(value)) return "Path must not contain control characters.";
  if (value.startsWith("/") || value.includes("\\")) return "Path must be workspace-relative: no leading slash, no backslashes.";
  for (const part of value.split("/")) {
    if (!part || part === "." || part === ".." || /[<>:"|?*]/.test(part) || /[ .]$/.test(part)) return `Invalid path segment: ${JSON.stringify(part)}.`;
    const stem = part.split(".", 1)[0].replace(/[ .]+$/, "");
    if (/^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])$/i.test(stem)) return `Windows-reserved path segment: ${part}.`;
  }
  return "";
}

function wbWorkspace(relativePath) {
  return {
    schemaVersion: 1,
    kind: "workspace",
    status: "approved",
    workspaceId: (session.workspace && session.workspace.workspaceId) || "local-workspace",
    relativePath,
  };
}

function wbFormatFor(relativePath) {
  const name = relativePath.split("/").pop();
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  return /^[a-z0-9._+-]{1,32}$/.test(extension) ? extension : "txt";
}

// Mirrors the MG1 contract's actualEndings(); null means "bytes source only".
function wbEndings(text) {
  let lf = false, crlf = false, cr = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\r") { if (text[i + 1] === "\n") { crlf = true; i++; } else cr = true; }
    else if (text[i] === "\n") lf = true;
  }
  const count = Number(lf) + Number(crlf) + Number(cr);
  if (count === 0) return "none";
  if (cr && !lf && !crlf) return null;
  if (count > 1) return "mixed";
  return crlf ? "crlf" : "lf";
}

function wbHasLoneSurrogate(text) {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function wbDocumentForSave(relativePath, text) {
  const base = {
    schemaVersion: 1,
    kind: "document",
    id: "workbench-document",
    revision: 1,
    dirty: true,
    format: wbFormatFor(relativePath),
  };
  const endings = wbEndings(text);
  if (endings && !wbHasLoneSurrogate(text)) {
    return { ...base, source: { kind: "text", text, encoding: "utf-8", lineEndings: endings } };
  }
  // Exactly what a browser UTF-8 encodes for the app's write payload.
  return { ...base, source: { kind: "bytes", bytesBase64: wbBase64(new TextEncoder().encode(text)) } };
}

function createWorkbenchBridge(cfg) {
  const id = (suffix) => byId(`${cfg.prefix}-${suffix}`);
  let frame = null;
  let ready = false;
  let helloTimer = null;
  let saveBusy = false;
  let state = { tabName: null, dirty: false, tabCount: 0 };

  function status(text) {
    id("status").textContent = text;
  }

  function post(payload) {
    if (frame && frame.contentWindow) frame.contentWindow.postMessage({ channel: cfg.channel, ...payload }, session.peerOrigin);
  }

  function abort(idValue, reason) {
    status(`${reason} The picker was cancelled inside the workbench; no content was lost.`);
    post({ type: "studio:reply", id: idValue, outcome: "abort" });
  }

  async function api(pathname, payload, headers = {}) {
    const response = await fetch(pathname, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Studio-Session": session.sessionToken,
        ...headers,
      },
      body: JSON.stringify(payload),
    });
    const record = await response.json().catch(() => null);
    if (!response.ok) {
      const code = record && record.code ? record.code : `HTTP ${response.status}`;
      const message = record && record.message ? record.message : "the service rejected the request";
      const error = new Error(`${code}: ${message}`);
      error.code = code;
      throw error;
    }
    return record;
  }

  async function handleOpen(idValue) {
    const relativePath = id("path").value;
    if (session.workspace.status !== "approved") {
      abort(idValue, "No workspace authority: relaunch the launcher with --workspace <absolute-directory>.");
      return;
    }
    const invalid = wbValidatePath(relativePath);
    if (invalid) { abort(idValue, invalid); return; }
    try {
      const documentRecord = await api("/api/v1/read", wbWorkspace(relativePath));
      const bytes = wbBytesFromDocument(documentRecord);
      post({
        type: "studio:reply", id: idValue, outcome: "ok",
        files: [{ relativePath, name: relativePath.split("/").pop(), base64: wbBase64(bytes), createOnly: false }],
      });
      status(`Read ${relativePath} through the service (${bytes.length} bytes); the pinned app applies its own decode/BOM/size policy on these bytes.`);
    } catch (error) {
      abort(idValue, `Read failed for ${relativePath}: ${error.message}. Nothing was opened or changed.`);
    }
  }

  function handleSaveAs(idValue) {
    const relativePath = id("path").value;
    const invalid = wbValidatePath(relativePath);
    if (invalid) { abort(idValue, `Save As needs a target path: ${invalid}`); return; }
    post({ type: "studio:reply", id: idValue, outcome: "ok", relativePath, name: relativePath.split("/").pop() });
    status(`Save As will target ${relativePath} through the suite service after the app writes.`);
  }

  function documentForBytes(relativePath, bytesBase64) {
    return {
      schemaVersion: 1,
      kind: "document",
      id: "workbench-document",
      revision: 1,
      dirty: true,
      format: wbFormatFor(relativePath),
      source: { kind: "bytes", bytesBase64 },
    };
  }

  async function handleSave(data) {
    const { id: idValue, relativePath, createOnly, text, bytesBase64, byteLength } = data;
    const fail = (message) => {
      post({ type: "studio:reply", id: idValue, outcome: "error", message });
      status(`Save rejected for ${relativePath}: ${message}. ${cfg.denialTail} Use "Open standalone" if you need the app without the bridge.`);
    };
    if (session.workspace.status !== "approved") { fail("No workspace authority for this run."); return; }
    const invalid = wbValidatePath(relativePath);
    if (invalid) { fail(invalid); return; }
    if (saveBusy) { fail("Another save is already in flight."); return; }
    saveBusy = true;
    try {
      const documentRecord = typeof text === "string"
        ? wbDocumentForSave(relativePath, text)
        : documentForBytes(relativePath, bytesBase64 || "");
      const saved = await api("/api/v1/save", { workspace: wbWorkspace(relativePath), document: documentRecord },
        createOnly ? { "If-None-Match": "*" } : {});
      post({ type: "studio:reply", id: idValue, outcome: "ok", relativePath, revision: saved.revision });
      status(`Saved ${relativePath}: service confirmed ${byteLength} bytes on disk${createOnly ? " (create-only, If-None-Match: *)" : ""}. Dirty state is cleared by the app itself.`);
    } catch (error) {
      fail(error.message);
    } finally {
      saveBusy = false;
    }
  }

  async function message(event) {
    if (!frame || event.origin !== session.peerOrigin || event.source !== frame.contentWindow) return;
    const data = event.data;
    if (!data || data.channel !== cfg.channel) return;
    if (data.type === "studio:hello") {
      ready = true;
      clearTimeout(helloTimer);
      post({ type: "studio:welcome", protocol: 1, workspaceApproved: session.workspace.status === "approved" });
      // Enable only the controls the section actually has; a read-only bridge
      // (the Structured inspector) gains Open only, never New/Save/Save As.
      for (const suffix of cfg.readOnly ? ["open"] : ["open", "new", "save", "save-as"]) {
        const el = id(suffix);
        if (el) el.disabled = false;
      }
      status("Workbench connected (peer origin holds no session token and no file authority).");
      return;
    }
    if (data.type === "studio:state") {
      if (data.error) status(`Workbench reported: ${data.error}`);
      state = {
        tabName: data.tabName === undefined ? state.tabName : data.tabName,
        dirty: Boolean(data.dirty),
        tabCount: data.tabCount === undefined ? state.tabCount : data.tabCount,
        [cfg.stateKey]: data[cfg.stateKey] === undefined ? state[cfg.stateKey] : data[cfg.stateKey],
      };
      id("dirty").textContent = state.tabName
        ? `Active tab "${state.tabName}" — ${state.dirty ? "DIRTY (unsaved in the workbench)" : "clean"}; ${cfg.stateLabel(state[cfg.stateKey])}; tabs open: ${state.tabCount}.`
        : "App dirty state: waiting for the workbench to report.";
      return;
    }
    if (data.type === "studio:open-request") { await handleOpen(data.id); return; }
    if (cfg.readOnly) {
      // A read-only bridge (Structured inspector) refuses save/save-as from the
      // shell side too, so write authority never depends on absent controls.
      if (data.type === "studio:saveas-request" || data.type === "studio:save-request") {
        post({ type: "studio:reply", id: data.id, outcome: "error", message: "read-only workbench" });
        status("The read-only workbench refused a write request; nothing was saved.");
      }
      return;
    }
    if (data.type === "studio:saveas-request") { handleSaveAs(data.id); return; }
    if (data.type === "studio:save-request") { await handleSave(data); return; }
  }

  function command(commandName) {
    if (!ready) { status("Workbench is not connected yet — click Attach workbench. Nothing was sent."); return; }
    if (cfg.readOnly && commandName !== "open") {
      status(`The read-only workbench has no ${commandName} command; nothing was sent.`);
      return;
    }
    if (commandName === "new") {
      const relativePath = id("path").value;
      const invalid = wbValidatePath(relativePath);
      if (invalid) { status(invalid); return; }
      if (session.workspace.status !== "approved") { status("No workspace authority: relaunch the launcher with --workspace <absolute-directory>."); return; }
      post({ type: "studio:command", command: commandName, relativePath });
      status(`New file staged for ${relativePath}: the create-only save (If-None-Match: *) refuses to overwrite an existing target.`);
      return;
    }
    post({ type: "studio:command", command: commandName });
  }

  function init() {
    id("standalone").href = new URL(cfg.standalonePage, session.peerOrigin).href;
    id("load").addEventListener("click", () => {
      if (frame) return;
      const url = new URL(session.peerOrigin);
      url.pathname = cfg.workbenchPath;
      url.searchParams.set("suite", location.origin);
      frame = document.createElement("iframe");
      // Deliberately no sandbox attribute: sandboxing gives the frame an opaque
      // (null) origin, which would defeat the exact origin+source validation the
      // handoff requires on both bridge directions. Isolation instead comes from
      // the distinct loopback peer origin, no token there, and no API routes.
      frame.id = `${cfg.prefix}-frame`;
      frame.title = cfg.frameTitle;
      frame.setAttribute("src", url.href);
      frame.style.width = "100%";
      frame.style.height = "640px";
      frame.style.border = "1px solid #777";
      id("frame-host").appendChild(frame);
      id("load").disabled = true;
      status("Attaching the derived workbench frame; waiting for the adapter handshake…");
      helloTimer = setTimeout(() => {
        if (!ready) {
          status("Adapter handshake timed out — the bridge is unavailable (for example CDN assets missing offline). The document in the frame is unaffected and nothing was lost; use \"Open standalone\" for the unchanged pinned page.");
        }
      }, 12000);
    });
    id("open").addEventListener("click", () => command("open"));
    // A read-only section (Structured) has no New/Save/Save As elements; guard
    // every lookup so a section without a control never throws.
    for (const suffix of ["new", "save", "save-as"]) {
      const el = id(suffix);
      if (el) el.addEventListener("click", () => command(suffix));
    }
    window.addEventListener("message", (event) => { void message(event).catch(() => undefined); });
  }

  return {
    app: cfg.app,
    label: cfg.label,
    isReady: () => ready,
    getState: () => ({ tabName: state.tabName, dirty: state.dirty, tabCount: state.tabCount }),
    setPath: (value) => {
      const box = id("path");
      box.value = value;
      box.dispatchEvent(new Event("input", { bubbles: true }));
    },
    getPath: () => id("path").value,
    sendOpen: () => command("open"),
    init,
  };
}

const workbenchBridges = new Map();

function initWorkbenches() {
  for (const cfg of WORKBENCHES) {
    const bridge = createWorkbenchBridge(cfg);
    bridge.init();
    workbenchBridges.set(cfg.app, bridge);
  }
}

// ---- MG5 durable transfers (suite shell side) --------------------------------
// Transfers move a source document's SAVED workspace bytes; the accepted
// adapters are frozen and carry no transfer-specific commands. Flow:
//   1. Refuse when the source workbench reports its active tab dirty
//      ("save the source first") so an older revision is never sent silently.
//   2. Read the source path with POST /api/v1/read — the exact saved bytes
//      with the record's declared format, encoding and line endings.
//   3. Commit with POST /api/v1/transfer to the target workspace-relative
//      path, declaring the receiver's language.
//   4. Open the committed path in the target workbench through the EXISTING
//      adapter `open` command: the suite sets the target path box to the
//      committed path and sends open; the frozen adapter requests the bytes
//      through its existing open request and receives the committed bytes the
//      service just wrote. If the target already shows the committed basename
//      with that path in its box, no open is sent, so a replayed transfer
//      cannot insert a second tab.
//   5. Read the committed path back with /api/v1/read and require it to equal
//      the transferred bytes exactly. Three honest end states:
//        a) CLEAN COMMIT — bytes verified and the target shows the tab (or the
//           existing tab was reused): exactly
//           "Transfer committed: <path> (revision N)".
//        b) COMMITTED-WITH-WARNING — the service committed and a receipt
//           exists, but the target tab did not appear in 15 s, the re-read
//           differs, or a later call threw: the status names the receipt AND
//           the exact problem, e.g. "Transfer committed: <path> (revision N),
//           but the <Workbench> workbench did not report the opened tab
//           within 15 s; open the path manually." A committed transfer with an
//           unopened/ unverifiable target can NEVER show the clean string.
//        c) FAILED-BEFORE-COMMIT — nothing durable happened; the status shows
//           "Transfer failed: <exact error>" and claims no success.
const TRANSFER_LANGUAGES = { notepad: "text", markdown: "markdown", notebook: "json" };
let transferBusy = false;

function transferStatus(text) {
  byId("tr-status").textContent = text;
}

function transferDetail(text) {
  byId("tr-detail").textContent = text;
}

function transferValidatePath(value, label) {
  if (!value) return `${label} must be a workspace-relative path.`;
  const invalid = wbValidatePath(value);
  if (invalid) return invalid;
  if (value === ".studio-state" || value.startsWith(".studio-state/") || value.startsWith(".studio-state\\")) {
    return "The .studio-state prefix is reserved for the transfer journal; choose another workspace-relative path.";
  }
  return "";
}

function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

async function waitFor(predicate, timeoutMs, stepMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, stepMs || 250));
  }
  return predicate();
}

async function transferCommit(payload) {
  const response = await fetch("/api/v1/transfer", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Studio-Session": session.sessionToken },
    body: JSON.stringify(payload),
  });
  const record = await response.json().catch(() => null);
  if (!response.ok) {
    const code = record && record.code ? record.code : `HTTP ${response.status}`;
    const message = record && record.message ? record.message : "the service rejected the request";
    throw new Error(`${code}: ${message}`);
  }
  return record;
}

async function runTransfer() {
  if (transferBusy) return;
  transferDetail("");
  const sourceApp = byId("tr-source").value;
  const targetApp = byId("tr-target").value;
  const sourcePath = byId("tr-src-path").value;
  const relativePath = byId("tr-path").value;
  const source = workbenchBridges.get(sourceApp);
  const target = workbenchBridges.get(targetApp);
  if (sourceApp === targetApp) {
    transferStatus("Transfer failed: source and target workbench must be different apps.");
    return;
  }
  if (session.workspace.status !== "approved") {
    transferStatus("Transfer failed: workspace-denied: no workspace was approved at launch.");
    return;
  }
  const sourceInvalid = transferValidatePath(sourcePath, "The source path");
  const targetInvalid = transferValidatePath(relativePath, "The target path");
  if (sourceInvalid || targetInvalid) {
    transferStatus(`Transfer failed: ${sourceInvalid || targetInvalid}`);
    return;
  }
  if (!source.isReady() || !target.isReady()) {
    const missing = [source, target].filter((bridge) => !bridge.isReady()).map((bridge) => bridge.label);
    transferStatus(`Transfer failed: attach the ${missing.join(" and ")} workbench first.`);
    return;
  }
  if (source.getState().dirty) {
    transferStatus(`Source is dirty; save it in ${source.label} before transferring, because transfers carry saved bytes.`);
    return;
  }
  transferBusy = true;
  byId("tr-run").disabled = true;
  // The receipt, once it exists, must appear in EVERY later status message —
  // open/verify problems after a durable commit are committed-with-warning,
  // never a plain failure, and never the clean success string.
  let receipt = null;
  try {
    transferStatus("Transfer pending: reading the source document's saved bytes…");
    const sourceRecord = await requestJson("/api/v1/read", wbWorkspace(sourcePath));
    const transferred = wbBytesFromDocument(sourceRecord);
    const documentRecord = {
      schemaVersion: 1, kind: "document",
      id: sourceRecord.id, revision: sourceRecord.revision, dirty: false,
      format: sourceRecord.format, language: TRANSFER_LANGUAGES[targetApp],
      source: sourceRecord.source,
    };
    transferStatus(`Transfer pending: committing ${relativePath} through the service…`);
    const transferId = `tr-${crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`}`;
    const committed = await transferCommit({
      workspace: wbWorkspace(relativePath),
      transfer: {
        schemaVersion: 1,
        kind: "transfer",
        transferId,
        sourceApp,
        targetApp,
        document: documentRecord,
        status: "pending",
      },
    });
    receipt = committed.transfer.receipt;
    const basename = relativePath.split("/").pop();
    let openOk = true;
    let openNote;
    if (target.getState().tabName === basename && target.getPath() === relativePath) {
      openNote = `target already shows "${basename}" bound to ${relativePath}; no second open`;
    } else {
      transferStatus(`Transfer pending: service committed revision ${receipt.revision}; opening ${relativePath} in the ${target.label} workbench…`);
      const tabsBefore = target.getState().tabCount;
      target.setPath(relativePath);
      target.sendOpen();
      const appeared = await waitFor(() => {
        const st = target.getState();
        return st.tabName === basename || st.tabCount > tabsBefore;
      }, 15000);
      openOk = appeared;
      openNote = appeared
        ? `target active tab "${target.getState().tabName}" (tabs: ${target.getState().tabCount})`
        : "the workbench did not report the tab within 15 s";
    }
    transferStatus(`Transfer pending: verifying the committed bytes of ${relativePath}…`);
    const readBack = await requestJson("/api/v1/read", wbWorkspace(relativePath));
    const diskBytes = wbBytesFromDocument(readBack);
    transferDetail(JSON.stringify({ transferId, sourcePath, relativePath, receipt, sourceFormat: sourceRecord.format, language: TRANSFER_LANGUAGES[targetApp], bytes: transferred.length, target: openNote }, null, 2));
    if (!bytesEqual(diskBytes, transferred)) {
      transferStatus(`Transfer committed: ${relativePath} (revision ${receipt.revision}), but the re-read bytes (${diskBytes.length}) do not equal the transferred bytes (${transferred.length}); the durable receipt stands — inspect ${relativePath} before using it.`);
      return;
    }
    if (!openOk) {
      transferStatus(`Transfer committed: ${relativePath} (revision ${receipt.revision}), but the ${target.label} workbench did not report the opened tab within 15 s; open the path manually.`);
      return;
    }
    transferStatus(`Transfer committed: ${relativePath} (revision ${receipt.revision})`);
  } catch (error) {
    if (receipt) {
      transferStatus(`Transfer committed: ${relativePath} (revision ${receipt.revision}), but ${error.message} — the durable receipt stands; the target was not verified.`);
    } else {
      transferStatus(`Transfer failed: ${error.message}`);
    }
  } finally {
    transferBusy = false;
    byId("tr-run").disabled = false;
  }
}

function initTransferSection() {
  byId("tr-run").addEventListener("click", () => { void runTransfer(); });
}

// ---- MG6 explicit Notebook execution (suite shell side) ----------------------
// Only the Run button below starts a run: open/save/transfer/attach/restore
// never post to the execution host and never request the runtime. The target
// is the path currently in the Notebook workbench box (#nb-path); the suite
// reads the SAVED workspace bytes via POST /api/v1/read (a workbench tab it
// reports dirty is refused with EXEC_MESSAGES.dirty before anything is read
// or posted), parses the saved notebook-studio envelope, and sends ONLY the
// concatenated Python cell source, a runId, the single-use run ticket, and
// the fixed limits to the host iframe. The host (launcher/exec.js on the
// separate exec origin) receives no session token, no workspace path, and no
// journal access, and returns only data. Results are display-only: the output
// pane is never saved anywhere.
//
// Fixed protocol type strings (must equal launcher/exec.ts / launcher/exec.js):
const EXEC_PROTOCOL = {
  run: "studio:exec-run",
  output: "studio:exec-output",
  done: "studio:exec-done",
  cancel: "studio:exec-cancel",
};
// Enforced limit values (recorded as enforced in the MG6 battery):
const EXEC_LIMITS = Object.freeze({
  timeoutMs: 30000,            // suite wall clock, authoritative — on expiry the host is removed and "timed out" is reported
  maxOutputBytes: 1024 * 1024, // host truncates at this and marks truncated:true
  maxSourceBytes: 256 * 1024,  // refused here BEFORE posting anything to the host
  ticketTtlMs: 60000,          // ticket lifetime; the host rejects a run after this (and consumes it on first run)
  concurrency: 1,              // one run at a time
});
// Exact refusal strings (asserted verbatim by the MG6 battery):
const EXEC_MESSAGES = Object.freeze({
  dirty: "Notebook is dirty; save it before running, because execution reads saved bytes.",
  busy: "A run is already in progress; cancel it or wait for the current run to finish first.",
  sourceTooLarge: "Notebook source exceeds the 256 KiB run limit; nothing was executed.",
});
// Pyodide pin (inherited from the standalone app; fetched by the host worker
// from the CDN at run time — never requested on open/save/transfer):
const EXEC_PYODIDE_BASE = "https://cdn.jsdelivr.net/pyodide/v0.25.1/full/";

let execState = null; // { runId, capability, relativePath, frame, timer, outputBytes, truncated, done }

function execStatus(text) {
  byId("exec-status").textContent = text;
}

function execAppend(text) {
  const pane = byId("exec-output");
  const paneCap = EXEC_LIMITS.maxOutputBytes + 64 * 1024; // display guard, mirrors the data cap
  if (pane.textContent.length >= paneCap) return;
  pane.textContent += text;
}

function execHex(bytes) {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

function execByteLength(text) {
  return new TextEncoder().encode(text).length;
}

// Language normalization mirrors the pinned Notebook Studio parser exactly:
// py/python3→python, js/node/nodejs→javascript, yml→yaml, md→markdown;
// unknown/missing language on a code cell → python; markdown type → markdown.
function execCellLanguage(cell) {
  const raw = cell && typeof cell.language === "string" ? cell.language.toLowerCase() : "";
  const alias = { py: "python", python3: "python", js: "javascript", node: "javascript", nodejs: "javascript", yml: "yaml", md: "markdown" };
  const mapped = alias[raw] || raw;
  if (cell && cell.type === "markdown") return "markdown";
  return ["python", "javascript", "html", "css", "json", "yaml", "markdown", "sql"].includes(mapped) ? mapped : "python";
}

function execParseEnvelope(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { error: `saved bytes are not valid JSON (${error.message})` };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { error: "the notebook root is not an object" };
  if (parsed.format !== "notebook-studio") return { error: `format is ${JSON.stringify(parsed.format)}; expected "notebook-studio"` };
  if (parsed.formatVersion !== 1) return { error: `unsupported formatVersion ${JSON.stringify(parsed.formatVersion)}` };
  if (!Array.isArray(parsed.cells)) return { error: "cells is missing or not an array" };
  const pythonCells = [];
  const skipped = [];
  for (let i = 0; i < parsed.cells.length; i++) {
    const cell = parsed.cells[i];
    const language = execCellLanguage(cell);
    if (cell && cell.type === "code" && language === "python") {
      if (typeof cell.content !== "string") return { error: `cell ${i + 1} content is not text` };
      pythonCells.push({ number: i + 1, content: cell.content });
    } else {
      skipped.push({ number: i + 1, reason: cell && cell.type === "markdown" ? "markdown cell" : `${language} cell` });
    }
  }
  return { pythonCells, skipped, cellCount: parsed.cells.length };
}

function execJoinSource(pythonCells) {
  return pythonCells
    .map((cell) => `# ---- python cell ${cell.number} ----\n${cell.content}`)
    .join("\n");
}

function execTeardown(state, removeNow) {
  if (!state || !state.frame) return;
  const frame = state.frame;
  state.frame = null;
  if (removeNow) frame.remove();
  else setTimeout(() => frame.remove(), 250); // grace so the host's terminal reply can arrive first
}

function execSettle(state) {
  state.done = true;
  clearTimeout(state.timer);
  execState = null;
  byId("exec-cancel").disabled = true;
}

function execFinishFromHost(data) {
  const state = execState;
  if (!state || state.done || data.runId !== state.runId) return;
  if (typeof data.output === "string" && data.output.length > state.outputBytes) {
    // The done message repeats the full (already capped) output; the pane
    // only needs the tail that streaming did not already display.
    execAppend(data.output.slice(state.outputBytes));
  }
  if (data.truncated && !state.truncated) {
    state.truncated = true;
    execAppend("\n[output truncated at the 1 MiB cap]\n");
  }
  const pathText = state.relativePath;
  switch (data.status) {
    case "completed":
      execStatus(`completed: ${pathText} in ${Number(data.elapsedMs) || 0} ms — Python cells ran in one Pyodide session on the isolated host; results are display-only data and nothing was written.`);
      break;
    case "timed-out":
      execStatus(`timed out: ${pathText} — ${data.error || "the host backstop terminated the run"} Nothing was written.`);
      execAppend(`\n[error] ${data.error || "the host backstop terminated the run"}\n`);
      break;
    case "cancelled":
      execStatus(`cancelled: ${pathText} — the worker was terminated and the host removed. Partial output above is display-only; nothing was written.`);
      break;
    default:
      execStatus(`failed: ${pathText} — ${data.error || "the execution host reported a failure without details"}`);
      execAppend(`\n[error] ${data.error || "the execution host reported a failure without details"}\n`);
  }
  execSettle(state);
  execTeardown(state, true);
}

function execOnTimeout() {
  const state = execState;
  if (!state || state.done) return;
  execStatus(`timed out: ${state.relativePath} exceeded the 30 s wall-clock limit. The execution host was removed (its worker dies with it); the document and workspace bytes are unchanged and a clean re-run is available.`);
  execSettle(state);
  execTeardown(state, true);
}

function execPostToHost(message) {
  const state = execState;
  if (!state || !state.frame || !state.frame.contentWindow) return;
  try { state.frame.contentWindow.postMessage(message, session.execOrigin); } catch { /* frame detached */ }
}

function execRelease() {
  // Release the slot on pre-start refusals (read/envelope/size problems).
  const state = execState;
  if (state && !state.done) {
    state.done = true;
    clearTimeout(state.timer);
  }
  execState = null;
  byId("exec-cancel").disabled = true;
}

function execStartRun(state, source, headerLines) {
  // The suite mints the single-use ticket here: 32 random bytes, hex, bound
  // to the host origin by delivery through the iframe URL FRAGMENT (never a
  // query string, so it is not sent to any server), valid for one run/60 s,
  // held only in this page's memory. No session token ever goes to the host.
  state.capability = execHex(crypto.getRandomValues(new Uint8Array(32)));
  state.runId = `run-${Date.now().toString(36)}-${state.capability.slice(0, 8)}`;
  byId("exec-output").textContent = "";
  execAppend(headerLines.join("\n") + "\n");
  const frame = document.createElement("iframe");
  frame.id = "exec-frame";
  frame.title = "Execution host (isolated loopback origin)";
  frame.style.display = "none";
  frame.setAttribute("src", `${session.execOrigin}/exec.html#cap=${state.capability}&suite=${encodeURIComponent(location.origin)}`);
  byId("exec-frame-host").appendChild(frame);
  state.frame = frame;
  frame.addEventListener("load", () => {
    if (execState !== state || state.done) return;
    execPostToHost({
      type: EXEC_PROTOCOL.run,
      runId: state.runId,
      capability: state.capability,
      source,
      limits: { timeoutMs: EXEC_LIMITS.timeoutMs, maxOutputBytes: EXEC_LIMITS.maxOutputBytes },
    });
  }, { once: true });
  execStatus(`running: ${state.relativePath} — Python cells queued in one isolated Pyodide session (30 s wall clock, 1 MiB output cap, one concurrent run).`);
  byId("exec-cancel").disabled = false;
}

async function runSavedNotebook() {
  if (execState && !execState.done) { execStatus(EXEC_MESSAGES.busy); return; }
  if (!session) { execStatus("Run refused: the shell is still starting; try again in a moment."); return; }
  const relativePath = byId("nb-path").value;
  const invalid = wbValidatePath(relativePath);
  if (invalid) { execStatus(`Run refused: ${invalid}`); return; }
  if (session.workspace.status !== "approved") {
    execStatus("Run refused: workspace-denied — no workspace was approved at launch. Relaunch with --workspace <absolute-directory>.");
    return;
  }
  const notebook = workbenchBridges.get("notebook");
  if (notebook && notebook.getState().dirty) { execStatus(EXEC_MESSAGES.dirty); return; } // refused; nothing read or posted
  // Reserve the single concurrent-run slot BEFORE the first await, so a
  // double click cannot interleave two runs (concurrency limit = 1).
  const state = {
    runId: null, capability: null, relativePath, frame: null,
    outputBytes: 0, truncated: false, done: false,
    timer: setTimeout(execOnTimeout, EXEC_LIMITS.timeoutMs), // wall clock starts at the explicit run request
  };
  execState = state;
  let documentRecord;
  try {
    documentRecord = await requestJson("/api/v1/read", wbWorkspace(relativePath));
  } catch (error) {
    execRelease();
    execStatus(`Run refused: reading the saved bytes of ${relativePath} failed: ${error.message}`);
    return;
  }
  const bytes = wbBytesFromDocument(documentRecord);
  let text = new TextDecoder("utf-8").decode(bytes);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const envelope = execParseEnvelope(text);
  if (envelope.error) {
    execRelease();
    execStatus(`Run refused: ${envelope.error}. The saved file is not a valid notebook-studio notebook; nothing was executed and no host was started.`);
    return;
  }
  const header = [
    `Notebook: ${relativePath} (saved bytes, ${bytes.length} B, revision ${documentRecord.revision})`,
    `Cells: ${envelope.cellCount} total; ${envelope.pythonCells.length} Python cell(s) queued in one Pyodide session (${EXEC_PYODIDE_BASE}).`,
  ];
  for (const cell of envelope.skipped) header.push(`  skipped cell ${cell.number}: ${cell.reason} — only Python cells run.`);
  if (envelope.pythonCells.length === 0) {
    execRelease();
    byId("exec-output").textContent = header.join("\n") + "\n";
    execStatus(`completed: ${relativePath} had no Python cells; nothing was executed and no host was started.`);
    return;
  }
  const source = execJoinSource(envelope.pythonCells);
  const sourceBytes = execByteLength(source);
  if (sourceBytes > EXEC_LIMITS.maxSourceBytes) {
    // Refused HERE, before any postMessage; the host is never started.
    execRelease();
    execStatus(`${EXEC_MESSAGES.sourceTooLarge} (Python cell source is ${sourceBytes} bytes, over the 256 KiB limit; the host was not started.)`);
    return;
  }
  header.push(`Python source: ${sourceBytes} B (limit ${EXEC_LIMITS.maxSourceBytes} B).`);
  execStartRun(state, source, header);
}

function initExecSection() {
  byId("exec-run").addEventListener("click", () => { void runSavedNotebook(); });
  byId("exec-cancel").addEventListener("click", () => {
    const state = execState;
    if (!state || state.done) { execStatus("Nothing to cancel: no run is in progress."); return; }
    execPostToHost({ type: EXEC_PROTOCOL.cancel, runId: state.runId });
    execStatus(`cancelled: ${state.relativePath} — the cancel was posted to the execution host (its worker terminates) and the host is being removed. Partial output above is display-only; the document and workspace bytes are unchanged.`);
    execSettle(state);
    execTeardown(state, false);
  });
  window.addEventListener("message", (event) => {
    const state = execState;
    if (!state || state.done) return;
    // The host is the ONLY accepted sender here: exact exec origin AND the
    // exact iframe window we created; foreign windows/origins are ignored.
    if (event.origin !== session.execOrigin) return;
    if (!state.frame || event.source !== state.frame.contentWindow) return;
    const data = event.data;
    if (!data || typeof data !== "object" || data.runId !== state.runId) return;
    if (data.type === EXEC_PROTOCOL.output) {
      const chunk = typeof data.chunk === "string" ? data.chunk : "";
      if (!chunk) return;
      const bytes = execByteLength(chunk);
      if (state.outputBytes >= EXEC_LIMITS.maxOutputBytes) {
        if (!state.truncated) { state.truncated = true; execAppend("\n[output truncated at the 1 MiB cap]\n"); }
        return;
      }
      let kept = chunk;
      if (state.outputBytes + bytes > EXEC_LIMITS.maxOutputBytes) {
        kept = kept.slice(0, EXEC_LIMITS.maxOutputBytes - state.outputBytes);
        state.truncated = true;
      }
      state.outputBytes += execByteLength(kept);
      execAppend(kept);
      return;
    }
    if (data.type === EXEC_PROTOCOL.done) { execFinishFromHost(data); }
  });
}

initialize().catch(error => {
  byId("status").textContent = `Startup failed: ${error.message}`;
});
