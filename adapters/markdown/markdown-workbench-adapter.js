// Unified Studio MG4 Markdown workbench adapter (suite-owned, served by the
// launcher from the PEER origin at /markdown-workbench-adapter.js).
//
// It carries no session token and no workspace authority. Its only job is to
// bridge the pinned Markdown Studio page and the suite shell with postMessage:
//   - It installs same-origin picker shims (window.showOpenFilePicker /
//     window.showSaveFilePicker) BEFORE the pinned application script runs, so
//     the app's own native open/save path (openFileNativeOrFallback /
//     saveMarkdownNativeOrFallback) executes against synthetic handles. Tab
//     creation, the app's file.text() decode (including its BOM stripping),
//     dirty-state/savedContent bookkeeping, tab rename, and the download
//     fallback all remain the pinned app's own.
//   - Synthetic handle.getFile() yields the bytes the suite shell read through
//     the authorized MG3 service; createWritable().close() forwards the app's
//     save payload to the shell and resolves only after the service confirms
//     persistence.
//   - Unlike the Notepad pilot, EVERY picker/writable rejection here is
//     surfaced as an AbortError. The pinned Markdown app treats a non-Abort
//     open failure as "click the hidden #fileInput" (an OS dialog) and a
//     non-Abort write failure as "fall back to btnSaveMd", which DOWNLOADS
//     and then clears savedContent — a false success claim. An AbortError
//     makes both paths return quietly, so a denied save keeps the document
//     dirty while the shell already displays the service's exact failure
//     message in its own chrome.
//   - Save command routing: the pinned page binds handles per tab id, which
//     this adapter cannot see, so adapter-issued tabs are tracked by the tab
//     name the app displays. When the active tab has an adapter-issued
//     workspace handle the pinned Ctrl+S document keydown path is dispatched
//     (the app's own save). Otherwise the command-palette "Save Markdown As"
//     path runs instead, so an untitled or manually renamed tab never silently
//     falls through to the download-and-mark-saved behavior. A manual tab
//     rename therefore requires an explicit Save As — a recorded deviation.
//
// Security posture: the peer/suite origins are distinct loopback ports. This
// script only trusts messages whose origin equals the exact suite origin the
// launcher embedded in the ?suite= parameter AND whose source window is
// window.parent. Replies always pin targetOrigin to that suite origin. The
// suite never posts its session token here and this script never asks for it.
'use strict';
(function () {
  if (window.__STUDIO_MD_WORKBENCH_ADAPTER__) return;
  window.__STUDIO_MD_WORKBENCH_ADAPTER__ = true;

  var CHANNEL = 'unified-studio-markdown-workbench-v1';
  var PROTOCOL = 1;
  var params = new URLSearchParams(location.search);
  var suiteOrigin = params.get('suite') || '';
  // The suite shell binds on an explicit loopback port; refuse anything else.
  if (!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(suiteOrigin)) {
    console.info('studio markdown adapter inert: missing or invalid ?suite= origin; picker shims not installed.');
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
    // dialog, no download fallback, no savedContent clearing.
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
        // through to its download-and-mark-saved behavior on a timeout.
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

  function openLabel() {
    // The pinned page binds label[for="fileInput"] to openFileNativeOrFallback()
    // when showOpenFilePicker exists (the shim below), so this click reaches the
    // native path against synthetic handles.
    var label = document.querySelector('label[for="fileInput"]');
    if (!label) {
      postToShell({ type: 'studio:state', error: 'The Open file control is missing from the pinned page.' });
      return false;
    }
    label.click();
    return true;
  }

  function runCommand(data) {
    switch (data.command) {
      case 'open':
        openLabel();
        break;
      case 'new':
        if (typeof data.relativePath === 'string' && data.relativePath) {
          pendingNew = {
            relativePath: data.relativePath,
            name: data.relativePath.split('/').pop(),
            at: Date.now(),
          };
        }
        openLabel();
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
      // document keydown path. Focus the app's editor first so the page's
      // own "typing in another control" shortcut guard behaves exactly as it
      // would when a user edits and presses Ctrl+S.
      var editor = document.getElementById('editor');
      if (editor && document.activeElement !== editor) {
        try { editor.focus({ preventScroll: true }); } catch (ignored) {}
      }
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, bubbles: true, cancelable: true }));
      return;
    }
    // Untitled / manually renamed / storage-restored tab: the pinned Save
    // path would hit btnSaveMd (download + mark-saved). Route through the
    // command palette Save As so the bytes always travel via the service.
    runSaveAsViaPalette();
  }

  function runSaveAsViaPalette() {
    // The pinned page exposes saveMarkdownNativeOrFallback(true) only through
    // the command palette, so drive the palette itself.
    var button = document.getElementById('btnCommandPalette');
    var input = document.getElementById('cmdPaletteInput');
    if (!button || !input) {
      postToShell({ type: 'studio:state', error: 'The command palette controls are missing from the pinned page.' });
      return;
    }
    button.click(); // openCommandPalette(): clears the input and renders the list
    input.value = 'Save Markdown As';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    var first = document.querySelector('#cmdPaletteList .cmd-item');
    if (!first) {
      postToShell({ type: 'studio:state', error: 'No palette command matched "Save Markdown As"; nothing was executed.' });
      return;
    }
    var labelNode = first.querySelector('.cmd-item-label');
    var label = labelNode ? labelNode.textContent.trim() : '';
    if (label.indexOf('Save Markdown As') !== 0) {
      // Never execute a mis-targeted command: fail honestly instead.
      postToShell({ type: 'studio:state', error: 'The first palette item is "' + label + '", not the Save As command; nothing was executed.' });
      return;
    }
    first.click(); // executePaletteCommand -> saveMarkdownNativeOrFallback(true)
  }

  function bytesToFile(name, uint8) {
    return new File([uint8], name, { type: 'text/plain', lastModified: 0 });
  }

  function fromBase64(value) {
    var binary = atob(value);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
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
        if (closed) return Promise.reject(abortError('studio markdown adapter: writable already closed.'));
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
        return Promise.reject(new TypeError('studio markdown adapter: unsupported writable chunk.'));
      },
      close: function () {
        if (closed) return Promise.reject(abortError('studio markdown adapter: writable already closed.'));
        closed = true;
        var total = 0;
        for (var i = 0; i < chunks.length; i++) total += chunks[i].length;
        var payload;
        if (stringOnly) {
          // The pinned app writes its tab content as one string. Forward it
          // verbatim; the shell's TextEncoder reproduces exactly what a
          // browser UTF-8-encodes for FileSystemWritableFileStream (so the
          // app's own BOM-stripped file.text() decode is preserved as-is).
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
        // pinned app keeps the tab dirty and never downloads-and-marks-saved.
        return ask('studio:save-request', Object.assign({
          relativePath: relativePath,
          name: handle.name || relativePath.split('/').pop(),
          createOnly: Boolean(createOnly),
        }, payload), 45000).then(function () { reportState(); });
      },
      abort: function () {
        closed = true;
        return Promise.reject(abortError('studio markdown adapter: write aborted.'));
      },
    };
  }

  // Installed before the application script: the app's
  // openFileNativeOrFallback()/saveMarkdownNativeOrFallback() take the native
  // File System Access path against these synthetic handles in every browser.
  window.showOpenFilePicker = function (options) {
    if (pendingNew && Date.now() - pendingNew.at < 15000) {
      var intent = pendingNew;
      pendingNew = null;
      issuedNames.add(intent.name);
      var empty = bytesToFile(intent.name, new Uint8Array(0));
      return Promise.resolve([makeHandle(intent.name, empty, intent.relativePath, true)]);
    }
    return ask('studio:open-request', {}, 20000).then(function (reply) {
      var files = Array.isArray(reply.files) ? reply.files : [];
      if (!files.length) throw abortError('No workspace file was selected.');
      return files.map(function (entry) {
        var bytes = fromBase64(entry.base64 || '');
        var name = entry.name || entry.relativePath.split('/').pop() || 'untitled.md';
        issuedNames.add(name);
        return makeHandle(name, bytesToFile(name, bytes), entry.relativePath, Boolean(entry.createOnly));
      });
    });
  };

  window.showSaveFilePicker = function (options) {
    var suggested = (options && options.suggestedName) || 'untitled.md';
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

  // Mirror the pinned app's own dirty state (rendered tab classes) and its
  // save-status text so the shell can display it; the app is the truth.
  function activeTabView() {
    var active = document.querySelector('#tabbar .tab.active');
    var title = active ? active.querySelector('.tab-title') : null;
    var status = document.getElementById('saveStatusText');
    return {
      tabName: title ? title.textContent : null,
      dirty: Boolean(active && active.classList.contains('dirty')),
      tabCount: document.querySelectorAll('#tabbar .tab').length,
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
    var bar = document.getElementById('tabbar');
    if (!bar) { setTimeout(startObserver, 300); return; }
    try {
      new MutationObserver(scheduleState).observe(bar, { childList: true, subtree: true, attributes: true, characterData: true });
      var status = document.getElementById('saveStatusText');
      if (status) new MutationObserver(scheduleState).observe(status, { childList: true, characterData: true, subtree: true });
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
