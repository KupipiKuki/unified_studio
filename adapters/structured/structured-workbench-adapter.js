// Unified Studio US-007 Structured workbench adapter (suite-owned, served by
// the launcher from the peer origin at /structured-workbench-adapter.js).
//
// It carries no session token and no workspace authority. Its only job is to
// bridge the suite-owned Structured Studio page and the suite shell with
// postMessage:
//   - It waits for the page's own module script to expose
//     window.structuredStudio, then says studio:hello on a bounded interval
//     until the shell answers studio:welcome.
//   - Open: the shell reads the workspace bytes and hands them over; this
//     adapter decodes them and calls window.structuredStudio.loadBytes with
//     no options, so the page's own #st-format select (default auto), parse,
//     and source-linking stay authoritative.
//   - New: the shell hands over the requested workspace-relative path; this
//     adapter calls window.structuredStudio.newDocument(relativePath), which
//     loads a minimal valid template; the next save is create-only.
//   - Save: this adapter asks the page for the exact edited source bytes via
//     window.structuredStudio.saveBytes (UTF-8, original BOM presence
//     preserved, CRLF/LF untouched) and forwards them to the shell; the shell
//     persists them. Only after the shell confirms does the adapter call
//     window.structuredStudio.markSaved().
//   - Save As: asks the shell for the target path, then saves to it.
//   - State: the adapter polls window.structuredStudio.getState() every
//     250 ms and posts studio:state whenever a reported value changes, so the
//     shell's dirty indicator follows edits without a command.
//
// Security posture: the peer/suite origins are distinct loopback ports. This
// script only trusts messages whose origin equals the exact suite origin the
// launcher embedded in the ?suite= parameter AND whose source window is
// window.parent; replies always pin targetOrigin to that suite origin. The
// shell never posts its session credential here and this script never asks
// for it, never reaches the network itself, and holds no file authority.
'use strict';
(function () {
  if (window.__STUDIO_STRUCTURED_WORKBENCH_ADAPTER__) return;
  window.__STUDIO_STRUCTURED_WORKBENCH_ADAPTER__ = true;

  var CHANNEL = 'unified-studio-structured-workbench-v1';
  var PROTOCOL = 1;
  var params = new URLSearchParams(location.search);
  var suiteOrigin = params.get('suite') || '';
  // The suite shell binds on an explicit loopback port; refuse anything else.
  if (!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(suiteOrigin)) {
    console.info('studio structured adapter inert: missing or invalid ?suite= origin; no handshake was started.');
    return;
  }

  var welcomed = false;
  var helloAttempts = 0;
  var helloTimer = null;
  var nextId = 1;
  var pending = new Map();

  var currentPath = null;
  var tabName = 'untitled';
  var createOnly = false;
  var lastError = null;
  var lastSnapshot = null;

  function postToShell(payload) {
    // targetOrigin pinned to the exact suite origin; never '*'.
    parent.postMessage(Object.assign({ channel: CHANNEL }, payload), suiteOrigin);
  }

  function basename(value) {
    return typeof value === 'string' && value ? value.split('/').pop() : 'untitled';
  }

  function report(sendAlways) {
    if (!window.structuredStudio || typeof window.structuredStudio.getState !== 'function') return;
    var st = window.structuredStudio.getState();
    var snapshot = {
      type: 'studio:state',
      tabName: tabName,
      dirty: Boolean(st.dirty),
      tabCount: 1,
      format: st.format === undefined ? null : st.format,
    };
    if (lastError !== null) snapshot.error = lastError;
    var key = JSON.stringify(snapshot);
    if (!sendAlways && key === lastSnapshot) return;
    lastSnapshot = key;
    postToShell(snapshot);
  }

  function ask(type, payload, timeoutMs) {
    return new Promise(function (resolve, reject) {
      if (!welcomed) {
        reject(new Error('Unified Studio shell is not connected.'));
        return;
      }
      var id = nextId++;
      var timer = setTimeout(function () {
        pending.delete(id);
        var timeoutError = new Error('No response from the Unified Studio shell within the time limit; nothing was claimed saved.');
        timeoutError.timeout = true;
        reject(timeoutError);
      }, timeoutMs || 20000);
      pending.set(id, { resolve: resolve, reject: reject, timer: timer });
      postToShell(Object.assign({ type: type, id: id }, payload || {}));
    });
  }

  function settle(message) {
    var entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    clearTimeout(entry.timer);
    if (message.outcome === 'ok') entry.resolve(message);
    // Both shell denials and service failures reach the caller with the
    // shell's exact message; the shell has already displayed it in its own
    // chrome, and the document here is never modified by a refusal.
    else entry.reject(new Error(message.message || 'The Unified Studio shell refused the request.'));
  }

  window.addEventListener('message', function (event) {
    if (event.origin !== suiteOrigin) return;
    if (event.source !== window.parent) return;
    var data = event.data;
    if (!data || data.channel !== CHANNEL) return;
    if (data.type === 'studio:welcome') {
      welcomed = true;
      if (helloTimer) { clearInterval(helloTimer); helloTimer = null; }
      setInterval(pollState, 250);
      report(true);
      return;
    }
    if (data.type === 'studio:reply') { settle(data); return; }
    if (data.type === 'studio:command') { runCommand(data); return; }
  });

  function fromBase64(value) {
    var binary = atob(value);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function toBase64(bytes) {
    var binary = '';
    for (var i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
    }
    return btoa(binary);
  }

  function runCommand(data) {
    switch (data.command) {
      case 'open':
        runOpen();
        break;
      case 'new':
        runNew(data);
        break;
      case 'save':
        runSave();
        break;
      case 'save-as':
        runSaveAs();
        break;
      case 'status':
        report(true);
        break;
    }
  }

  function runOpen() {
    lastError = null;
    ask('studio:open-request', {}).then(function (reply) {
      var files = Array.isArray(reply.files) ? reply.files : [];
      var file = files[0];
      if (!file) {
        lastError = 'Open failed: the shell returned no file.';
        report(true);
        return;
      }
      var bytes = fromBase64(file.base64 || '');
      // No options: the page's own #st-format select (default auto) applies.
      var result = window.structuredStudio.loadBytes(bytes);
      if (result && result.ok) {
        currentPath = file.relativePath;
        tabName = file.name || basename(file.relativePath);
        createOnly = false;
        lastError = null;
        report(true);
      } else {
        // The previous document stays exactly as it was: loadBytes either
        // adopted a parsed document or kept the old one untouched.
        lastError = 'Open failed: ' + ((result && result.error && result.error.message) || 'parse failed');
        report(true);
      }
    }).catch(function (error) {
      // A rejected shell reply is the shell's own read failure; it is already
      // displayed there, so no error is echoed here. A timeout is reported.
      lastError = error && error.timeout ? error.message : null;
      report(true);
    });
  }

  function runNew(data) {
    var result = window.structuredStudio.newDocument(data.relativePath);
    if (result && result.ok) {
      currentPath = data.relativePath;
      tabName = basename(data.relativePath);
      createOnly = true;
      lastError = null;
      report(true);
    } else {
      lastError = 'New failed: ' + ((result && result.error && result.error.message) || 'new failed');
      report(true);
    }
  }

  function runSaveAs() {
    lastError = null;
    ask('studio:saveas-request', { suggestedName: currentPath ? basename(currentPath) : 'document.json' }).then(function (reply) {
      if (typeof reply.relativePath !== 'string' || !reply.relativePath) {
        lastError = 'Save As failed: the shell returned no target path.';
        report(true);
        return;
      }
      currentPath = reply.relativePath;
      tabName = reply.name || basename(reply.relativePath);
      createOnly = false;
      runSave();
    }).catch(function (error) {
      lastError = error && error.timeout ? error.message : null;
      report(true);
    });
  }

  function runSave() {
    if (!currentPath) {
      lastError = 'No path: use Save As.';
      report(true);
      return;
    }
    var saved = window.structuredStudio.saveBytes();
    if (!saved || !saved.ok) {
      lastError = (saved && saved.error && saved.error.message) || 'Save failed';
      report(true);
      return;
    }
    ask('studio:save-request', {
      relativePath: currentPath,
      createOnly: createOnly,
      bytesBase64: toBase64(saved.bytes),
      byteLength: saved.byteLength,
    }, 45000).then(function () {
      // Only after the shell confirms are the bytes recorded as saved.
      window.structuredStudio.markSaved();
      createOnly = false;
      lastError = null;
      report(true);
    }).catch(function (error) {
      // The document stays dirty and the bytes are never claimed saved; the
      // shell has already displayed its own rejection status.
      lastError = error && error.timeout ? error.message : null;
      report(true);
    });
  }

  // Mirror the page's own dirty flag so the shell's dirty indicator follows
  // edits without a command.
  function pollState() {
    if (!welcomed || !window.structuredStudio) return;
    report(false);
  }

  // The module script runs after this classic script, so
  // window.structuredStudio does not exist yet: wait for it (about 10 s at
  // most), then start the bounded hello retry until the shell answers
  // studio:welcome.
  var studioAttempts = 0;
  function waitForStudio() {
    if (welcomed) return;
    if (window.structuredStudio && typeof window.structuredStudio.getState === 'function' &&
        typeof window.structuredStudio.loadBytes === 'function' &&
        typeof window.structuredStudio.newDocument === 'function' &&
        typeof window.structuredStudio.saveBytes === 'function' &&
        typeof window.structuredStudio.markSaved === 'function') {
      hello();
      helloTimer = setInterval(hello, 500);
      return;
    }
    studioAttempts += 1;
    if (studioAttempts >= 200) return; // stay inert; the shell reports the handshake timeout
    setTimeout(waitForStudio, 50);
  }

  function hello() {
    helloAttempts += 1;
    postToShell({ type: 'studio:hello', protocol: PROTOCOL });
    if (welcomed || helloAttempts >= 20) {
      if (helloTimer) { clearInterval(helloTimer); helloTimer = null; }
    }
  }

  waitForStudio();
})();
