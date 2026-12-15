// Unified Studio US-006 CSV workbench adapter (suite-owned, served by the
// launcher from the peer origin at /csv-workbench-adapter.js).
//
// It carries no session token and no workspace authority. Its only job is to
// bridge the suite-owned CSV Studio page and the suite shell with postMessage:
//   - It waits for the page's own module script to expose window.csvStudio,
//     then says studio:hello on a bounded interval until the shell answers
//     studio:welcome.
//   - Open: the shell reads the workspace bytes and hands them over; this
//     adapter decodes them and calls window.csvStudio.loadBytes, so the
//     page's own parse, control sync, and dirty bookkeeping stay authoritative.
//   - Save: this adapter asks the page for export bytes via
//     window.csvStudio.saveBytes (raw table only, current format controls)
//     and forwards them to the shell; the shell persists them. Only after the
//     shell confirms does the adapter call window.csvStudio.markSaved().
//   - State: the adapter polls window.csvStudio.getState() every 250 ms and
//     posts studio:state whenever a reported value changes, so the shell's
//     dirty indicator follows edits without a command.
//
// Security posture: the peer/suite origins are distinct loopback ports. This
// script only trusts messages whose origin equals the exact suite origin the
// launcher embedded in the ?suite= parameter AND whose source window is
// window.parent; replies always pin targetOrigin to that suite origin. The
// shell never posts its session credential here and this script never asks
// for it, never reaches the network itself, and holds no file authority.
'use strict';
(function () {
  if (window.__STUDIO_CSV_WORKBENCH_ADAPTER__) return;
  window.__STUDIO_CSV_WORKBENCH_ADAPTER__ = true;

  var CHANNEL = 'unified-studio-csv-workbench-v1';
  var PROTOCOL = 1;
  var params = new URLSearchParams(location.search);
  var suiteOrigin = params.get('suite') || '';
  // The suite shell binds on an explicit loopback port; refuse anything else.
  if (!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(suiteOrigin)) {
    console.info('studio csv adapter inert: missing or invalid ?suite= origin; no handshake was started.');
    return;
  }

  var welcomed = false;
  var helloAttempts = 0;
  var helloTimer = null;
  var nextId = 1;
  var pending = new Map();

  var currentPath = null;
  var tabName = 'untitled.csv';
  var createOnly = false;
  var saveStatus = 'idle';
  var lastError = null;
  var lastSnapshot = null;

  function postToShell(payload) {
    // targetOrigin pinned to the exact suite origin; never '*'.
    parent.postMessage(Object.assign({ channel: CHANNEL }, payload), suiteOrigin);
  }

  function basename(value) {
    return typeof value === 'string' && value ? value.split('/').pop() : 'untitled.csv';
  }

  function report(sendAlways) {
    var st = window.csvStudio.getState();
    var snapshot = {
      type: 'studio:state',
      tabName: tabName,
      dirty: Boolean(st.dirty),
      tabCount: 1,
      saveStatus: saveStatus,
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
      var result = window.csvStudio.loadBytes(bytes, { encoding: 'auto', delimiter: ',', header: true });
      if (result && result.ok) {
        currentPath = file.relativePath;
        tabName = file.name || basename(file.relativePath);
        createOnly = false;
        saveStatus = 'clean';
        report(true);
      } else {
        // The previous document stays exactly as it was: loadBytes either
        // adopted a parsed table or kept the old one untouched.
        lastError = 'Open failed: ' + ((result && result.error && result.error.message) || 'parse failed');
        report(true);
      }
    }).catch(function (error) {
      lastError = error && error.timeout ? error.message : null;
      report(true);
    });
  }

  function runNew(data) {
    var result = window.csvStudio.loadText('', { delimiter: ',', header: true });
    if (!result || !result.ok) {
      lastError = 'New failed: ' + ((result && result.error && result.error.message) || 'empty document rejected');
      report(true);
      return;
    }
    currentPath = data.relativePath;
    tabName = basename(data.relativePath);
    createOnly = true;
    saveStatus = 'clean';
    lastError = null;
    report(true);
  }

  function runSaveAs() {
    lastError = null;
    ask('studio:saveas-request', { suggestedName: currentPath ? basename(currentPath) : 'table.csv' }).then(function (reply) {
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
    var bytes = window.csvStudio.saveBytes();
    if (!bytes || !bytes.ok) {
      lastError = (bytes && bytes.error && bytes.error.message) || 'Save failed';
      report(true);
      return;
    }
    ask('studio:save-request', {
      relativePath: currentPath,
      createOnly: createOnly,
      bytesBase64: toBase64(bytes.bytes),
      byteLength: bytes.byteLength,
    }, 45000).then(function () {
      window.csvStudio.markSaved();
      createOnly = false;
      saveStatus = 'saved';
      lastError = null;
      report(true);
    }).catch(function (error) {
      lastError = error && error.timeout ? error.message : null;
      if (window.csvStudio.getState().dirty) saveStatus = 'dirty';
      report(true);
    });
  }

  // Mirror the page's own dirty flag so the shell's dirty indicator follows
  // edits without a command. A dirty table marks the status "dirty" only from
  // "clean" or "saved"; a confirmed save is never silently demoted, and an
  // edit after a save marks it dirty again.
  function pollState() {
    if (!welcomed || !window.csvStudio) return;
    var st = window.csvStudio.getState();
    var dirty = Boolean(st.dirty);
    if (dirty) {
      if (saveStatus === 'clean' || saveStatus === 'saved') saveStatus = 'dirty';
    } else if (saveStatus === 'dirty') {
      saveStatus = 'clean';
    }
    report(false);
  }

  // The module script runs after this classic script, so window.csvStudio
  // does not exist yet: wait for it (about 10 s at most), then start the
  // bounded hello retry until the shell answers studio:welcome.
  var studioAttempts = 0;
  function waitForStudio() {
    if (welcomed) return;
    if (window.csvStudio && typeof window.csvStudio.getState === 'function' &&
        typeof window.csvStudio.loadBytes === 'function' &&
        typeof window.csvStudio.loadText === 'function' &&
        typeof window.csvStudio.saveBytes === 'function' &&
        typeof window.csvStudio.markSaved === 'function') {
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
