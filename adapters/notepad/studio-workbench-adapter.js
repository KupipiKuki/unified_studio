// Unified Studio MG4 Notepad workbench adapter (suite-owned, served by the
// launcher from the PEER origin at /studio-workbench-adapter.js).
//
// It carries no session token and no workspace authority. Its only job is to
// bridge the pinned Notepad page and the suite shell with postMessage:
//   - It installs same-origin picker shims (window.showOpenFilePicker /
//     window.showSaveFilePicker) BEFORE the pinned application script runs, so
//     the app's own native open/save path executes against synthetic handles.
//     Tab creation, decode policy, BOM handling, the 2 MiB size guard, format
//     detection, and dirty-state bookkeeping all remain the pinned app's own.
//   - Synthetic handle.getFile() yields the bytes the suite shell read through
//     the authorized MG3 service; createWritable() forwards the app's save
//     payload to the shell and close() resolves only after the service
//     confirms persistence (it rejects on denial so the app's own error path
//     runs, keeping the document dirty and never claiming success).
//   - It mirrors the app's active-tab dirty/name state to the shell by reading
//     the rendered tab bar DOM; it never reimplements editing.
//
// Security posture: the peer/suite origins are distinct loopback ports. This
// script only trusts messages whose origin equals the exact suite origin the
// launcher embedded in the ?suite= parameter AND whose source window is
// window.parent. Replies always pin targetOrigin to that suite origin. The
// suite never posts its session token here and this script never asks for it.
'use strict';
(function () {
  if (window.__STUDIO_WORKBENCH_ADAPTER__) return;
  window.__STUDIO_WORKBENCH_ADAPTER__ = true;

  var CHANNEL = 'unified-studio-notepad-workbench-v1';
  var PROTOCOL = 1;
  var params = new URLSearchParams(location.search);
  var suiteOrigin = params.get('suite') || '';
  // The suite shell binds on an explicit loopback port; refuse anything else.
  if (!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(suiteOrigin)) {
    console.info('studio adapter inert: missing or invalid ?suite= origin; picker shims not installed.');
    return;
  }

  var welcomed = false;
  var helloAttempts = 0;
  var helloTimer = null;
  var nextId = 1;
  var pending = new Map();
  var pendingNew = null; // {relativePath, name, at} set by a shell "new" command

  function postToShell(payload) {
    // targetOrigin pinned to the exact suite origin; never '*'.
    parent.postMessage(Object.assign({ channel: CHANNEL }, payload), suiteOrigin);
  }

  function ask(type, payload, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (!welcomed) {
        var silent = new Error('Unified Studio shell is not connected.');
        silent.name = 'AbortError';
        reject(silent);
        return;
      }
      var id = nextId++;
      var timer = setTimeout(function () {
        pending.delete(id);
        var error = new Error('No response from the Unified Studio shell.');
        error.name = 'TimeoutError';
        reject(error);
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
    else if (message.outcome === 'abort') {
      var abort = new Error(message.message || 'Cancelled by the Unified Studio shell.');
      abort.name = 'AbortError'; // the pinned app treats this as a user cancel
      entry.reject(abort);
    } else entry.reject(new Error(message.message || 'The Unified Studio shell reported a failure.'));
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

  function clickIfPresent(id) {
    var node = document.getElementById(id);
    if (!node) return false;
    node.click();
    return true;
  }

  function runCommand(data) {
    switch (data.command) {
      case 'open':
        if (!clickIfPresent('btnOpenFile')) postToShell({ type: 'studio:state', error: 'Application Open button is missing.' });
        break;
      case 'save':
        if (!clickIfPresent('btnSaveFile')) postToShell({ type: 'studio:state', error: 'Application Save button is missing.' });
        break;
      case 'save-as':
        if (!clickIfPresent('btnSaveAs')) postToShell({ type: 'studio:state', error: 'Application Save As button is missing.' });
        break;
      case 'new':
        if (typeof data.relativePath === 'string' && data.relativePath) {
          pendingNew = {
            relativePath: data.relativePath,
            name: data.relativePath.split('/').pop(),
            at: Date.now(),
          };
        }
        if (!clickIfPresent('btnOpenFile')) postToShell({ type: 'studio:state', error: 'Application Open button is missing.' });
        break;
      case 'status':
        reportState();
        break;
    }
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
        if (closed) return Promise.reject(new Error('studio adapter: writable already closed.'));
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
        return Promise.reject(new TypeError('studio adapter: unsupported writable chunk.'));
      },
      close: function () {
        if (closed) return Promise.reject(new Error('studio adapter: writable already closed.'));
        closed = true;
        var total = 0;
        for (var i = 0; i < chunks.length; i++) total += chunks[i].length;
        var payload;
        if (stringOnly) {
          // Forward the app's exact string. Re-decoding the merged bytes with
          // TextDecoder would strip a leading U+FEFF (BOM), which the pinned app
          // deliberately keeps in the document; FileSystemWritableFileStream
          // UTF-8-encodes the string, so the shell's TextEncoder reproduces the
          // identical bytes the app would have written.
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
        // confirms durable persistence; close() resolves only after that.
        return ask('studio:save-request', Object.assign({
          relativePath: relativePath,
          name: handle.name || relativePath.split('/').pop(),
          createOnly: Boolean(createOnly),
        }, payload), 45000).then(function () { reportState(); });
      },
      abort: function () {
        closed = true;
        var error = new Error('studio adapter: write aborted.');
        error.name = 'AbortError';
        return Promise.reject(error);
      },
    };
  }

  // Installed before the application script: the app's
  // openFileNativeOrFallback()/saveFileNativeOrFallback() take the native
  // File System Access path against these synthetic handles in every browser.
  window.showOpenFilePicker = function (options) {
    if (pendingNew && Date.now() - pendingNew.at < 15000) {
      var intent = pendingNew;
      pendingNew = null;
      var empty = bytesToFile(intent.name, new Uint8Array(0));
      return Promise.resolve([makeHandle(intent.name, empty, intent.relativePath, true)]);
    }
    return ask('studio:open-request', {}, 20000).then(function (reply) {
      var files = Array.isArray(reply.files) ? reply.files : [];
      if (!files.length) {
        var abort = new Error('No workspace file was selected.');
        abort.name = 'AbortError';
        throw abort;
      }
      return files.map(function (entry) {
        var bytes = fromBase64(entry.base64 || '');
        return makeHandle(entry.name || entry.relativePath, bytesToFile(entry.name || 'untitled.txt', bytes),
          entry.relativePath, Boolean(entry.createOnly));
      });
    });
  };

  window.showSaveFilePicker = function (options) {
    var suggested = (options && options.suggestedName) || 'untitled.txt';
    return ask('studio:saveas-request', { suggestedName: suggested }, 20000).then(function (reply) {
      if (typeof reply.relativePath !== 'string' || !reply.relativePath) {
        var abort = new Error('No workspace target path was chosen.');
        abort.name = 'AbortError';
        throw abort;
      }
      var name = reply.name || reply.relativePath.split('/').pop() || suggested;
      // showSaveFilePicker resolves to a single handle (unlike showOpenFilePicker).
      return makeHandle(name, bytesToFile(name, new Uint8Array(0)), reply.relativePath, false);
    });
  };

  // Mirror the pinned app's own dirty state (rendered tab classes) so the
  // shell can display it; the app remains the source of truth.
  function activeTabView() {
    var active = document.querySelector('#tabsList .tab-item.active');
    var title = active ? active.querySelector('.tab-title') : null;
    var endings = document.getElementById('statusLineEndings');
    return {
      tabName: title ? title.textContent : null,
      dirty: Boolean(active && active.classList.contains('dirty')),
      tabCount: document.querySelectorAll('#tabsList .tab-item').length,
      exportEnding: endings ? endings.textContent : null,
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
    var list = document.getElementById('tabsList');
    if (!list) { setTimeout(startObserver, 300); return; }
    try {
      new MutationObserver(scheduleState).observe(list, { childList: true, subtree: true, attributes: true, characterData: true });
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
