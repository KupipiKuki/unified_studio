const $ = (id) => document.getElementById(id);
const encoder = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });
const fixtureBytes = encoder.encode('# AG0\n\nAG0-MD-MARKER body');
const roundTripBytes = encoder.encode('alpha\r\nbeta\r\n');
const notebookBytes = encoder.encode("print('inert AG0 notebook source')");
function selectedTransfer() {
  if ($('fixture').value === 'AG0-NB-INERT') {
    return {
      fixture: 'AG0-NB-INERT',
      transferId: 'ag0-nb-inert-prototype',
      document: { id: 'ag0-notebook-inert', revision: 1, format: 'notebook', encoding: 'utf-8',
        lineEndings: 'none', dirty: false, bytesBase64: toBase64(notebookBytes) }
    };
  }
  return {
    fixture: 'AG0-TF-03',
    transferId: 'ag0-tf-03-prototype',
    document: { id: 'ag0-document', revision: 1, format: 'markdown', encoding: 'utf-8',
      lineEndings: 'lf', dirty: false, bytesBase64: toBase64(fixtureBytes) }
  };
}
let config;
function toBase64(bytes) {
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(s) {
  const binary = atob(s); return Uint8Array.from(binary, c => c.charCodeAt(0));
}
async function api(path, payload) {
  const headers = { 'Content-Type': 'application/json' };
  if (config.sessionToken) headers['X-AG0-Session'] = config.sessionToken;
  const response = await fetch(path, { method: 'POST', headers, body: JSON.stringify(payload) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
  return body;
}
async function getApi(path) {
  const headers = {};
  if (config.sessionToken) headers['X-AG0-Session'] = config.sessionToken;
  const response = await fetch(path, { headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
  return body;
}
function status(id, text) { $(id).textContent = text; }
async function init() {
  config = await (await fetch('/config.json')).json();
  $('mode').textContent = `Mode: ${config.mode}; workspace action: ${config.mode === 'static' ? 'download only' : 'service-backed'}`;
  for (const [id, file] of [['open-notepad','notepad.html'],['open-markdown','markdown.html'],['open-notebook','notebook.html']]) {
    $(id).href = new URL(file, config.peerOrigin).href;
  }
  $('send').onclick = async () => {
    try {
      const selected = selectedTransfer();
      if (config.mode === 'static') {
        localStorage.setItem(`ag0-transfer:${selected.transferId}`, JSON.stringify({
          version: 1, status: 'committed', transferId: selected.transferId, document: selected.document
        }));
      } else await api('/api/v1/transfer', {
        version: 1, transferId: selected.transferId, document: selected.document
      });
      status('transfer-status', `Committed ${selected.fixture}`);
    } catch (e) { status('transfer-status', `Failed: ${e.message}`); }
  };
  $('reopen').onclick = async () => {
    try {
      const selected = selectedTransfer();
      const record = config.mode === 'static'
        ? JSON.parse(localStorage.getItem(`ag0-transfer:${selected.transferId}`) || 'null')
        : await getApi(`/api/v1/document?transferId=${encodeURIComponent(selected.transferId)}`);
      if (!record?.document) throw new Error(record?.error || 'not-found');
      $('source').textContent = dec.decode(fromBase64(record.document.bytesBase64));
      $('metadata').textContent = JSON.stringify({ ...record.document, bytesBase64: undefined }, null, 2);
      status('transfer-status', 'Reopened committed source and metadata');
    } catch (e) { status('transfer-status', `Failed: ${e.message}`); }
  };
  $('save').onclick = async () => {
    const name = $('filename').value;
    try {
      if (config.mode === 'static') {
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([roundTripBytes], {type:'text/plain'}));
        a.download = name; a.click(); URL.revokeObjectURL(a.href);
        status('save-status', 'Downloaded exact AG0-RT-02 bytes; no workspace write claimed.');
      } else {
        const result = await api('/api/v1/save', { version: 1, name, bytesBase64: toBase64(roundTripBytes) });
        status('save-status', `Saved ${result.name} to selected workspace`);
      }
    } catch (e) { status('save-status', `Failed: ${e.message}`); }
  };
  $('load-file').onclick = async () => {
    try {
      if (config.mode === 'static') throw new Error('Static download mode cannot reopen a workspace file');
      const result = await getApi(`/api/v1/file?name=${encodeURIComponent($('filename').value)}`);
      if (!result.bytesBase64) throw new Error(result.error || 'not-found');
      const bytes = fromBase64(result.bytesBase64);
      status('save-status', `Loaded ${bytes.length} bytes; SHA-256 ${[...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x=>x.toString(16).padStart(2,'0')).join('')}`);
    } catch (e) { status('save-status', `Failed: ${e.message}`); }
  };
  $('load-notebook').onclick = () => { $('notebook-source').textContent = dec.decode(notebookBytes); };
}
init().catch(e => { $('errors').textContent = `Startup failed: ${e.message}`; });
