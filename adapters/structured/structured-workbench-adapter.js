// Unified Studio US-007 Structured workbench adapter (suite-owned, read-only,
// served by the launcher from the peer origin at /structured-workbench-adapter.js).
//
// It carries no session token and no workspace authority. Its only job is to
// bridge the suite-owned Structured Studio page and the suite shell with
// postMessage, and it is strictly a read-only inspector bridge:
//   - It waits for the page's own module script to expose
//     window.structuredStudio, then says studio:hello on a bounded interval
//     until the shell answers studio:welcome.
//   - Open: the shell reads the workspace bytes and hands them over; this
//     adapter decodes them and calls window.structuredStudio.loadBytes with
//     no options, so the page's own #st-format select (default auto), parse,
//     and source-linking stay authoritative. The inspector never writes the
//     workspace: there is no save, save-as, or new command here at all.
//   - State: the adapter polls window.structuredStudio.getState() every
//     250 ms and posts studio:state whenever a reported value changes. The
//     inspector cannot modify a document, so dirty is always false.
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
      // The inspector cannot modify a document, so the pane is never dirty.
      dirty: false,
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
        var timeoutError = new Error('No response from the Unified Studio shell within the time limit.');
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

  function runCommand(data) {
    switch (data.command) {
      case 'open':
        runOpen();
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

  // The inspector never writes: no save, save-as, or new command exists, and
  // currentPath is bookkeeping only (never used to write anywhere).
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
        typeof window.structuredStudio.loadBytes === 'function') {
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
