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
}

initialize().catch(error => {
  byId("status").textContent = `Startup failed: ${error.message}`;
});
