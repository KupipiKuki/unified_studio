// Unified Studio MG4 Notebook workbench adapter (suite-owned, served by the
// launcher from the PEER origin at /notebook-workbench-adapter.js).
//
// It carries no session token and no workspace authority. Its only job is to
// bridge the pinned Notebook Studio page and the suite shell with postMessage:
//   - It installs same-origin picker shims (window.showOpenFilePicker /
//     window.showSaveFilePicker) BEFORE the pinned application script runs, so
//     the app's own native open/save paths (openNotebookNativeOrFallback /
//     saveNotebookNativeOrFallback) execute against synthetic handles. Notebook
//     parsing, the per-notebook-id handle map, the unsaved-to-file flag set
//     (unsavedNotebookIds), the browser-persistence state, and the download
//     fallback all remain the pinned app's own.
//   - Synthetic handle.getFile() yields the bytes the suite shell read through
//     the authorized MG3 service as a File-like {name, text()}; the app decodes
//     and parses them itself (its parser strips a leading BOM and accepts the
//     notebook-studio envelope). createWritable() buffers write() chunks and
//     forwards them to the shell on close(), resolving only after the service
//     confirms persistence.
//   - EVERY picker/writable rejection here is surfaced as an AbortError. The
//     pinned app returns quietly on AbortError in all four relevant branches:
//     the open picker (line 5197: no hidden #fileInput click), the bound-handle
//     save (line 5662) and the Save-As picker and writable (lines 5674/5684) —
//     in every case BEFORE deliverSaveSnapshot(), which would run an OS
//     download, clear the unsaved-to-file flag, and toast a success claim. So
//     a denied save keeps the notebook flagged unsaved-to-file (closing the
//     tab still prompts) while the shell already displays the service's exact
//     failure message in its own chrome.
//   - Save command routing: the pinned page binds handles to notebook ids,
//     which this adapter cannot see, so adapter-issued tabs are tracked by the
//     tab name the app displays (#tabsList .tab-item[aria-selected="true"]
//     .tab-name; names live in memory only — a reload or a storage-restored
//     tab has no handle and must Save As). When the active tab carries an
//     adapter-issued workspace handle the pinned document keydown Ctrl+S path
//     is dispatched (the app's own saveState() + saveNotebookNativeOrFallback
//     (false)). Otherwise the command-palette "Save Notebook As…" path runs
//     instead, so an unbound tab never silently falls through to the app's
//     download fallback (line 5714).
//   - Save As always uses the palette: the pinned page exposes
//     saveNotebookNativeOrFallback(true) only through the "Save Notebook As…"
//     command (line 6128; its title carries the U+2026 ellipsis, so the
//     filter below omits the trailing punctuation — an ASCII "." suffix
//     matches nothing under the page's own fuzzyMatch). The chosen handle is
//     rebound by the app to the active notebook id under the handle's name.
//
// Security posture: the peer/suite origins are distinct loopback ports. This
// script only trusts messages whose origin equals the exact suite origin the
// launcher embedded in the ?suite= parameter AND whose source window is
// window.parent. Replies always pin targetOrigin to that suite origin. The
// suite never posts its session token here and this script never asks for it.
'use strict';
(function () {
  if (window.__STUDIO_NB_WORKBENCH_ADAPTER__) return;
  window.__STUDIO_NB_WORKBENCH_ADAPTER__ = true;

  var CHANNEL = 'unified-studio-notebook-workbench-v1';
  var PROTOCOL = 1;
  var params = new URLSearchParams(location.search);
  var suiteOrigin = params.get('suite') || '';
  // The suite shell binds on an explicit loopback port; refuse anything else.
  if (!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(suiteOrigin)) {
    console.info('studio notebook adapter inert: missing or invalid ?suite= origin; picker shims not installed.');
    return;
  }

  var welcomed = false;
  var helloAttempts = 0;
  var helloTimer = null;
  var nextId = 1;
  var pending = new Map();
  var pendingNew = null; // {relativePath, name, at} set by a shell "new" command
  var issuedNames = new Set(); // tab names whose tabs hold adapter-issued handles

  function postToShell(payload) {
    // targetOrigin pinned to the exact suite origin; never '*'.
    parent.postMessage(Object.assign({ channel: CHANNEL }, payload), suiteOrigin);
  }

  function abortError(message) {
    // The pinned app's native paths return quietly on AbortError: no OS file
    // dialog, no download fallback, no unsaved-to-file flag clearing.
    var error = new Error(message || 'Cancelled by the Unified Studio shell.');
    error.name = 'AbortError';
    return error;
  }

  function ask(type, payload, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (!welcomed) {
        reject(abortError('Unified Studio shell is not connected.'));
        return;
      }
      var id = nextId++;
      var timer = setTimeout(function () {
        pending.delete(id);
        // Surface the timeout to the shell so it can report the uncertain
        // outcome, and reject as AbortError so the pinned app never falls
        // through to its download fallback on a timeout.
        postToShell({ type: 'studio:state', error: 'No response from the Unified Studio shell within the time limit; nothing was claimed saved.' });
        reject(abortError('No response from the Unified Studio shell.'));
      }, timeoutMs || 20000);
      pending.set(id, { resolve: resolve, reject: reject, timer: timer });
      var message = Object.assign({ type: type, id: id }, payload || {});
      postToShell(message);
    });
  }

  function settle(message) {
    var entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    clearTimeout(entry.timer);
    if (message.outcome === 'ok') entry.resolve(message);
    // Both shell denials ('abort', e.g. an invalid path) and service failures
    // ('error', e.g. conflict or save-failed) reach the pinned app as
    // AbortError; the shell has already recorded and displayed the exact
    // service message before replying.
    else entry.reject(abortError(message.message || 'The Unified Studio shell refused the request.'));
  }

  window.addEventListener('message', function (event) {
    if (event.origin !== suiteOrigin) return;
    if (event.source !== window.parent) return;
    var data = event.data;
    if (!data || data.channel !== CHANNEL) return;
    if (data.type === 'studio:welcome') {
      welcomed = true;
      if (helloTimer) { clearInterval(helloTimer); helloTimer = null; }
      reportState();
      return;
    }
    if (data.type === 'studio:reply' || data.type === 'studio:save-response' ||
        data.type === 'studio:open-response' || data.type === 'studio:saveas-response') {
      settle(data);
      return;
    }
    if (data.type === 'studio:command') {
      runCommand(data);
      return;
    }
  });

  function clickOpen() {
    // The pinned #btnOpenNotebook handler calls openNotebookNativeOrFallback(),
    // which prefers window.showOpenFilePicker when present (the shim below) and
    // binds the returned handle to the imported notebook id.
    var button = document.getElementById('btnOpenNotebook');
    if (!button) {
      postToShell({ type: 'studio:state', error: 'The Open notebook control is missing from the pinned page.' });
      return false;
    }
    button.click();
    return true;
  }

  function runCommand(data) {
    switch (data.command) {
      case 'open':
        clickOpen();
        break;
      case 'new':
        if (typeof data.relativePath === 'string' && data.relativePath) {
          pendingNew = {
            relativePath: data.relativePath,
            name: data.relativePath.split('/').pop(),
            at: Date.now(),
          };
        }
        clickOpen();
        break;
      case 'save':
        runSave();
        break;
      case 'save-as':
        runSaveAsViaPalette();
        break;
      case 'status':
        reportState();
        break;
    }
  }

  function runSave() {
    var view = activeTabView();
    if (view.tabName && issuedNames.has(view.tabName)) {
      // Adapter-issued workspace handle: drive the pinned app's own Ctrl+S
      // document keydown path (saveState() then saveNotebookNativeOrFallback
      // (false)). Unlike the Markdown page, the Notebook keydown handler has no
      // activeElement guard, so no editor focus step is needed here.
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, bubbles: true, cancelable: true }));
      return;
    }
    // Unbound tab (never opened through this adapter, manually renamed, or
    // restored from localStorage after a reload): the pinned Save path would
    // reach the download fallback at line 5714. Route through the command
    // palette Save As so the bytes always travel via the service.
    runSaveAsViaPalette();
  }

  function runSaveAsViaPalette() {
    // The pinned page exposes saveNotebookNativeOrFallback(true) only through
    // the command palette, so drive the palette itself.
    var button = document.getElementById('btnCommandPalette');
    var input = document.getElementById('cmdPaletteInput');
    if (!button || !input) {
      postToShell({ type: 'studio:state', error: 'The command palette controls are missing from the pinned page.' });
      return;
    }
    button.click(); // openCommandPalette(): clears the input and renders the list
    // The palette command is titled "Save Notebook As…" with a U+2026
    // ellipsis; the page's fuzzyMatch would find no command for an ASCII "."
    // suffix, so the filter stops at "Save Notebook As". Only the exact
    // matching item is ever clicked (verified below).
    input.value = 'Save Notebook As';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    var first = document.querySelector('#cmdPaletteList .cmd-item');
    if (!first) {
      postToShell({ type: 'studio:state', error: 'No palette command matched "Save Notebook As"; nothing was executed.' });
      return;
    }
    var labelNode = first.querySelector('.cmd-item-label');
    var label = labelNode ? labelNode.textContent.trim() : '';
    if (label.indexOf('Save Notebook As') !== 0) {
      // Never execute a mis-targeted command: fail honestly instead.
      postToShell({ type: 'studio:state', error: 'The first palette item is "' + label + '", not the Save As command; nothing was executed.' });
      return;
    }
    first.click(); // executePaletteCommand -> saveNotebookNativeOrFallback(true)
  }

  function bytesToFile(name, uint8) {
    return new File([uint8], name, { type: 'application/json', lastModified: 0 });
  }

  function fromBase64(value) {
    var binary = atob(value);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  // The pinned parser names the imported tab from the document's own "name"
  // field when present, otherwise from the file name. Track both candidate
  // display names so Save routing stays honest; this never changes what the
  // app renders, it only mirrors it.
  function trackIssuedNames(name, uint8) {
    issuedNames.add(name);
    try {
      var text = new TextDecoder('utf-8').decode(uint8);
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      var parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && typeof parsed.name === 'string' && parsed.name.trim()) {
        issuedNames.add(parsed.name.trim());
      }
    } catch (ignored) {
      // Not parseable JSON: the app's own parser will report the failure.
    }
  }

  function makeHandle(name, file, relativePath, createOnly) {
    return {
      name: name,
      kind: 'file',
      getFile: function () { return Promise.resolve(file); },
      createWritable: function () { return makeWritable(this, relativePath, createOnly); },
    };
  }

  function makeWritable(handle, relativePath, createOnly) {
    var chunks = [];
    var stringOnly = true;
    var textParts = [];
    var closed = false;
    function pushChunk(bytes) { chunks.push(bytes); }
    return {
      write: function (data) {
        if (closed) return Promise.reject(abortError('studio notebook adapter: writable already closed.'));
        if (typeof data === 'string') { textParts.push(data); pushChunk(new TextEncoder().encode(data)); return Promise.resolve(); }
        stringOnly = false;
        if (typeof Blob !== 'undefined' && data instanceof Blob) {
          return data.arrayBuffer().then(function (buffer) { pushChunk(new Uint8Array(buffer)); });
        }
        if (ArrayBuffer.isView(data)) {
          pushChunk(new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)));
          return Promise.resolve();
        }
        if (data instanceof ArrayBuffer) { pushChunk(new Uint8Array(data)); return Promise.resolve(); }
        if (data && typeof data === 'object' && 'data' in data) return this.write(data.data);
        return Promise.reject(new TypeError('studio notebook adapter: unsupported writable chunk.'));
      },
      close: function () {
        if (closed) return Promise.reject(abortError('studio notebook adapter: writable already closed.'));
        closed = true;
        var total = 0;
        for (var i = 0; i < chunks.length; i++) total += chunks[i].length;
        var payload;
        if (stringOnly) {
          // The pinned app writes persistedNotebookJson(nb) as one string.
          // Forward it verbatim; the shell's TextEncoder reproduces exactly
          // what a browser UTF-8-encodes for FileSystemWritableFileStream.
          payload = { text: textParts.join(''), byteLength: total };
        } else {
          var merged = new Uint8Array(total);
          var offset = 0;
          for (var j = 0; j < chunks.length; j++) { merged.set(chunks[j], offset); offset += chunks[j].length; }
          var binary = '';
          for (var k = 0; k < merged.length; k += 0x8000) {
            binary += String.fromCharCode.apply(null, Array.from(merged.subarray(k, k + 0x8000)));
          }
          payload = { text: null, bytesBase64: btoa(binary), byteLength: total };
        }
        // The suite shell performs POST /api/v1/save with its own session and
        // confirms durable persistence; close() resolves only after that. On
        // any denial close() rejects with AbortError (see settle), so the
        // pinned app returns before deliverSaveSnapshot(): the notebook keeps
        // its unsaved-to-file flag and nothing is downloaded.
        return ask('studio:save-request', Object.assign({
          relativePath: relativePath,
          name: handle.name || relativePath.split('/').pop(),
          createOnly: Boolean(createOnly),
        }, payload), 45000).then(function () { reportState(); });
      },
      abort: function () {
        closed = true;
        return Promise.reject(abortError('studio notebook adapter: write aborted.'));
      },
    };
  }

  // The minimal valid empty notebook envelope for New file: the pinned parser
  // accepts it as an envelope (.nb: format/formatVersion 1 + cells array, an
  // empty array is valid) and names the tab from the file name because the
  // envelope carries no "name".
  var NB_EMPTY_ENVELOPE = '{"format":"notebook-studio","formatVersion":1,"cells":[]}';

  // Installed before the application script: the app's
  // openNotebookNativeOrFallback()/saveNotebookNativeOrFallback() take the
  // native File System Access path against these synthetic handles in every
  // browser.
  window.showOpenFilePicker = function (options) {
    if (pendingNew && Date.now() - pendingNew.at < 15000) {
      var intent = pendingNew;
      pendingNew = null;
      trackIssuedNames(intent.name, new TextEncoder().encode(NB_EMPTY_ENVELOPE));
      var empty = bytesToFile(intent.name, new TextEncoder().encode(NB_EMPTY_ENVELOPE));
      return Promise.resolve([makeHandle(intent.name, empty, intent.relativePath, true)]);
    }
    return ask('studio:open-request', {}, 20000).then(function (reply) {
      var files = Array.isArray(reply.files) ? reply.files : [];
      if (!files.length) throw abortError('No workspace file was selected.');
      return files.map(function (entry) {
        var bytes = fromBase64(entry.base64 || '');
        var name = entry.name || entry.relativePath.split('/').pop() || 'untitled.nb';
        trackIssuedNames(name, bytes);
        return makeHandle(name, bytesToFile(name, bytes), entry.relativePath, Boolean(entry.createOnly));
      });
    });
  };

  window.showSaveFilePicker = function (options) {
    var suggested = (options && options.suggestedName) || 'untitled.nb';
    return ask('studio:saveas-request', { suggestedName: suggested }, 20000).then(function (reply) {
      if (typeof reply.relativePath !== 'string' || !reply.relativePath) {
        throw abortError('No workspace target path was chosen.');
      }
      var name = reply.name || reply.relativePath.split('/').pop() || suggested;
      issuedNames.add(name);
      // showSaveFilePicker resolves to a single handle (unlike showOpenFilePicker).
      return makeHandle(name, bytesToFile(name, new Uint8Array(0)), reply.relativePath, false);
    });
  };

  // Mirror the pinned app's own state so the shell can display it; the app is
  // the truth. #saveStatusText is reported verbatim; "dirty" mirrors the app's
  // own status dot (its browser-persistence indicator), not a suite model.
  // The per-notebook unsaved-to-file flag lives in the app's closure and is
  // observed through its own close-confirmation prompt, never re-implemented.
  function activeTabView() {
    var active = document.querySelector('#tabsList .tab-item[aria-selected="true"]');
    var nameEl = active ? active.querySelector('.tab-name') : null;
    var status = document.getElementById('saveStatusText');
    var dot = document.getElementById('saveStatusDot');
    return {
      tabName: nameEl ? nameEl.textContent : null,
      dirty: Boolean(dot && dot.classList.contains('dirty')),
      tabCount: document.querySelectorAll('#tabsList .tab-item').length,
      saveStatus: status ? status.textContent : null,
    };
  }

  var lastStateKey = null;
  var stateDebounce = null;
  function reportState() {
    var view = activeTabView();
    var key = JSON.stringify(view);
    if (key === lastStateKey) return;
    lastStateKey = key;
    postToShell(Object.assign({ type: 'studio:state' }, view));
  }
  function scheduleState() {
    if (stateDebounce) clearTimeout(stateDebounce);
    stateDebounce = setTimeout(function () { stateDebounce = null; reportState(); }, 200);
  }

  function startObserver() {
    var tabs = document.getElementById('tabsList');
    if (!tabs) { setTimeout(startObserver, 300); return; }
    try {
      new MutationObserver(scheduleState).observe(tabs, { childList: true, subtree: true, attributes: true, characterData: true });
      var status = document.getElementById('saveStatusText');
      if (status) new MutationObserver(scheduleState).observe(status, { childList: true, characterData: true, subtree: true });
      var dot = document.getElementById('saveStatusDot');
      if (dot) new MutationObserver(scheduleState).observe(dot, { attributes: true, attributeFilter: ['class'] });
    } catch (error) {
      setInterval(scheduleState, 1000);
    }
  }
  startObserver();

  function hello() {
    helloAttempts += 1;
    postToShell({ type: 'studio:hello', protocol: PROTOCOL });
    if (welcomed || helloAttempts >= 75) {
      if (helloTimer) { clearInterval(helloTimer); helloTimer = null; }
    }
  }
  hello();
  helloTimer = setInterval(hello, 400);
})();
