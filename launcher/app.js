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
    prefix: "nb",
    channel: "unified-studio-notebook-workbench-v1",
    workbenchPath: "/notebook-workbench.html",
    standalonePage: "notebook.html",
    frameTitle: "Notebook workbench (peer origin)",
    stateKey: "saveStatus",
    stateLabel: (value) => `app save status: ${value || "?"}`,
    denialTail: "The denial reaches the pinned app as a cancel before its snapshot download, so the notebook keeps its unsaved-to-file flag (closing the tab still prompts) and nothing was claimed saved.",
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
      for (const suffix of ["open", "new", "save", "save-as"]) id(suffix).disabled = false;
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
    if (data.type === "studio:saveas-request") { handleSaveAs(data.id); return; }
    if (data.type === "studio:save-request") { await handleSave(data); return; }
  }

  function command(commandName) {
    if (!ready) { status("Workbench is not connected yet — click Attach workbench. Nothing was sent."); return; }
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
    id("new").addEventListener("click", () => command("new"));
    id("save").addEventListener("click", () => command("save"));
    id("save-as").addEventListener("click", () => command("save-as"));
    window.addEventListener("message", (event) => { void message(event).catch(() => undefined); });
  }

  return { init };
}

function initWorkbenches() {
  for (const cfg of WORKBENCHES) createWorkbenchBridge(cfg).init();
}

initialize().catch(error => {
  byId("status").textContent = `Startup failed: ${error.message}`;
});
