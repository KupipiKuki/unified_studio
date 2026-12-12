"use strict";
/*
 * MG6 execution host runtime (browser side of the isolated exec origin).
 *
 * This single file is served from the host origin at /exec.js and plays TWO
 * scopes, selected at load:
 *   - window scope (the /exec.html document): the run host that validates the
 *     single studio:exec-run message and manages one dedicated worker.
 *   - worker scope (same-origin new Worker("/exec.js")): the Pyodide engine.
 * The worker is created from this same-origin script URL — NOT a blob: URL —
 * because Chromium reports blob: worker creation as violating
 * script-src 'self' (blob: has a different scheme and is not covered), and
 * the CSP string below is asserted verbatim by the MG6 battery. CSP:
 * `default-src 'none'; script-src 'self' https://cdn.jsdelivr.net
 * 'wasm-unsafe-eval'; connect-src https://cdn.jsdelivr.net; style-src 'self'
 * 'unsafe-inline'; frame-ancestors <suite origin>`. The
 * 'wasm-unsafe-eval' token is an Architect amendment at MG6 implementation
 * review: it is required for Pyodide WebAssembly compilation; without it the
 * runtime fails to initialize. There is deliberately no blob:, no
 * unsafe-eval, and no inline script. Only /exec.html and /exec.js are served
 * from this origin, so the worker reuses /exec.js; no third path exists.
 *
 * Isolation boundary (US-005): this origin serves nothing else — no
 * /api/v1/*, no /session.json, no workspace path, no journal path — and the
 * document receives NOTHING from the suite except the run message below: no
 * session token, no workspace path, no path resolver, no journal access, no
 * peer messaging. The worker has no DOM access by construction (Dedicated
 * Worker scope). Cancellation is worker.terminate() plus host removal.
 *
 * Protocol (fixed type strings; the suite is the ONLY accepted sender):
 *   in:  {type:"studio:exec-run",   runId, capability, source, limits:{timeoutMs, maxOutputBytes}}
 *        {type:"studio:exec-cancel", runId}
 *   out: {type:"studio:exec-output", runId, chunk}
 *        {type:"studio:exec-done",   runId, status:"completed"|"failed"|"timed-out"|"cancelled", output, truncated, error, elapsedMs}
 *
 * Acceptance rules, all enforced here: the document must be embedded
 * (a top-level load is inert), event.origin === the suite origin bound in the
 * URL fragment, event.source === window.parent, and `capability` must equal
 * the 64-hex run ticket from the fragment (#cap=<64 hex>&suite=<origin>) and
 * still be unused. The ticket is single-use (a second run on it is rejected)
 * and short-lived (rejected after 60 s). Every rejection is a
 * studio:exec-done message with status "failed" and a clear error.
 * Limits: output capped at maxOutputBytes (<= 1 MiB) with truncated:true;
 * source <= 256 KiB; a host-side backstop (suite timeoutMs + 1 s) reports
 * "timed-out", although the suite's 30 s wall clock is authoritative.
 *
 * Worker side: loads Pyodide 0.25.1 (the pinned runtime, same CDN pin as the
 * standalone app), captures stdout/stderr as text, returns tracebacks as
 * text, and posts back only {worker:output, worker:done} messages.
 */
const PYODIDE_BASE = "https://cdn.jsdelivr.net/pyodide/v0.25.1/full/";

if (typeof WorkerGlobalScope !== "undefined" && typeof self !== "undefined" && self instanceof WorkerGlobalScope) {
  /* ------------------------------------------------------------------ worker
   * No DOM, no fetch to any origin except the pinned CDN through Pyodide's
   * own loader (connect-src https://cdn.jsdelivr.net). Runs exactly one
   * source, then posts a terminal message. terminate() is the kill switch. */
  let claimed = false;
  const post = (message) => { try { self.postMessage(message); } catch { /* host gone: run cancelled */ } };
  self.onmessage = (event) => {
    const data = event.data || {};
    if (data.type !== "worker:run" || claimed) return;
    claimed = true;
    void execute(data.source);
  };
  async function execute(source) {
    const started = Date.now();
    try {
      try {
        importScripts(PYODIDE_BASE + "pyodide.js");
      } catch (loadError) {
        throw new Error(`Failed to fetch the pinned Pyodide runtime from ${PYODIDE_BASE}pyodide.js: ${String((loadError && loadError.message) || loadError)}`);
      }
      if (typeof self.loadPyodide !== "function") throw new Error("Pyodide script loaded but loadPyodide is unavailable in the worker");
      const pyodide = await self.loadPyodide({ indexURL: PYODIDE_BASE });
      pyodide.setStdout({ batched: (line) => post({ type: "worker:output", chunk: line + "\n" }) });
      pyodide.setStderr({ batched: (line) => post({ type: "worker:output", chunk: line + "\n" }) });
      await pyodide.runPythonAsync(source);
      post({ type: "worker:done", status: "completed", error: "", elapsedMs: Date.now() - started });
    } catch (error) {
      // Python exceptions arrive as Pyodide PythonError whose .message carries
      // the traceback as text; the host returns it verbatim (data only).
      post({ type: "worker:done", status: "failed", error: String((error && error.message) || error || "Unknown worker failure"), elapsedMs: Date.now() - started });
    }
  }
  self.addEventListener("unhandledrejection", (event) => {
    post({ type: "worker:done", status: "failed", error: `Unhandled worker rejection: ${String((event.reason && event.reason.message) || event.reason || "unknown")}`, elapsedMs: 0 });
  });
} else {
  /* -------------------------------------------------------------------- host
   * Window scope of /exec.html: inert until the suite posts its one run. */
  const PROTOCOL = {
    RUN: "studio:exec-run",
    OUTPUT: "studio:exec-output",
    DONE: "studio:exec-done",
    CANCEL: "studio:exec-cancel",
  };
  const HARD_MAX_TIMEOUT_MS = 30000;
  const HARD_MAX_OUTPUT_BYTES = 1024 * 1024;
  const HARD_MAX_SOURCE_BYTES = 256 * 1024;
  const TICKET_TTL_MS = 60000;
  const encoder = new TextEncoder();

  const params = new URLSearchParams(location.hash.replace(/^#/, ""));
  const capParam = params.get("cap") || "";
  const suiteParam = params.get("suite") || "";
  const bound = {
    capability: /^[0-9a-f]{64}$/.test(capParam) ? capParam : null,
    suiteOrigin: /^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(suiteParam) ? suiteParam : null,
    issuedAt: Date.now(),
    consumed: false,
    activeRunId: null,
  };
  let runState = null; // { runId, worker, output, outputBytes, maxOutputBytes, truncated, startedAt, backstop }

  function reply(message) {
    // Rejections and results go only to the parent, pinned to the bound
    // suite origin when one was issued; an unbound host stays silent unless
    // a refusal needs a terminal reply (targetOrigin "*" — never authority).
    if (!window.parent || window.parent === window) return;
    const targetOrigin = bound.suiteOrigin || "*";
    try { window.parent.postMessage(message, targetOrigin); } catch { /* target gone */ }
  }

  function refuseRun(message, claimedRunId) {
    reply({
      type: PROTOCOL.DONE,
      runId: typeof claimedRunId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(claimedRunId) ? claimedRunId : "",
      status: "failed",
      output: "",
      truncated: false,
      error: message,
      elapsedMs: 0,
    });
  }

  function finishRun(status, error) {
    const run = runState;
    if (!run) return;
    runState = null;
    clearTimeout(run.backstop);
    if (run.worker) { try { run.worker.terminate(); } catch { /* already gone */ } }
    reply({
      type: PROTOCOL.DONE,
      runId: run.runId,
      status,
      output: run.output,
      truncated: run.truncated,
      error: error || "",
      elapsedMs: Date.now() - run.startedAt,
    });
  }

  function acceptOutput(chunk) {
    const run = runState;
    if (!run || typeof chunk !== "string" || chunk.length === 0) return;
    if (run.outputBytes >= run.maxOutputBytes) { run.truncated = true; return; }
    const bytes = encoder.encode(chunk);
    let text = chunk;
    if (run.outputBytes + bytes.length > run.maxOutputBytes) {
      run.truncated = true;
      // Slice at the byte cap; a split multi-byte tail is dropped, then the
      // kept prefix is re-encoded for exact byte accounting.
      text = new TextDecoder("utf-8").decode(bytes.subarray(0, run.maxOutputBytes - run.outputBytes)).replace(/\uFFFD+$/, "");
    }
    const kept = encoder.encode(text).length;
    if (kept === 0) return;
    run.output += text;
    run.outputBytes += kept;
    reply({ type: PROTOCOL.OUTPUT, runId: run.runId, chunk: text });
  }

  function startRun(data) {
    let worker;
    try {
      worker = new Worker("exec.js"); // same-origin dedicated worker (see header note)
    } catch (error) {
      refuseRun(`Execution host refused the run: the worker could not be created: ${String((error && error.message) || error)}`, data.runId);
      return;
    }
    runState = {
      runId: data.runId,
      worker,
      output: "",
      outputBytes: 0,
      maxOutputBytes: data.limits.maxOutputBytes,
      truncated: false,
      startedAt: Date.now(),
      backstop: setTimeout(() => {
        finishRun("timed-out", `Execution host backstop: the run exceeded ${data.limits.timeoutMs} ms and the worker was terminated.`);
      }, data.limits.timeoutMs + 1000),
    };
    worker.onmessage = (event) => {
      const run = runState;
      const message = event.data || {};
      if (!run || run.runId !== data.runId) return;
      if (message.type === "worker:output") { acceptOutput(message.chunk); return; }
      if (message.type === "worker:done") {
        const status = message.status === "completed" ? "completed" : "failed";
        finishRun(status, status === "failed" ? String(message.error || "the worker reported a failure without details") : "");
      }
    };
    worker.onerror = (event) => {
      if (!runState || runState.runId !== data.runId) return;
      finishRun("failed", `Execution worker error: ${String((event && event.message) || "the worker script failed to load or run")}`);
    };
    try { worker.postMessage({ type: "worker:run", source: data.source }); }
    catch (error) { finishRun("failed", `Execution host could not hand the source to the worker: ${String((error && error.message) || error)}`); }
  }

  function validateRunShape(data) {
    if (typeof data.runId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(data.runId)) return "runId must be a 1-64 character token of [A-Za-z0-9_-]";
    if (typeof data.source !== "string") return "source must be a string";
    if (encoder.encode(data.source).length > HARD_MAX_SOURCE_BYTES) return "source exceeds the 256 KiB run limit";
    const limits = data.limits;
    if (!limits || typeof limits !== "object") return "limits must be an object with timeoutMs and maxOutputBytes";
    if (!Number.isInteger(limits.timeoutMs) || limits.timeoutMs < 1000 || limits.timeoutMs > HARD_MAX_TIMEOUT_MS) return "limits.timeoutMs must be an integer <= 30000 ms";
    if (!Number.isInteger(limits.maxOutputBytes) || limits.maxOutputBytes < 1024 || limits.maxOutputBytes > HARD_MAX_OUTPUT_BYTES) return "limits.maxOutputBytes must be an integer <= 1048576 bytes";
    return "";
  }

  window.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || typeof data !== "object") return;
    const type = data.type;

    if (type === PROTOCOL.CANCEL) {
      // Honour cancel only from the exact bound suite window, only for the
      // active run: terminate the worker and report "cancelled" before the
      // suite removes this frame.
      if (!bound.suiteOrigin || event.origin !== bound.suiteOrigin || event.source !== window.parent) return;
      if (!runState || data.runId !== runState.runId) return;
      finishRun("cancelled", "");
      return;
    }
    if (type !== PROTOCOL.RUN) return;

    if (window.parent === window) {
      refuseRun("Execution host refused the run: the document is not embedded in the suite frame; it stays inert.", data.runId);
      return;
    }
    if (!bound.suiteOrigin || !bound.capability) {
      refuseRun("Execution host refused the run: no run capability was issued in this host URL fragment, so the page is inert and no execution started.", data.runId);
      return;
    }
    if (event.origin !== bound.suiteOrigin) {
      refuseRun(`Execution host refused the run: sender origin ${JSON.stringify(event.origin)} is not the suite origin bound at issue time.`, data.runId);
      return;
    }
    if (event.source !== window.parent) {
      refuseRun("Execution host refused the run: the sender window is not the parent suite frame.", data.runId);
      return;
    }
    if (typeof data.capability !== "string" || data.capability !== bound.capability) {
      refuseRun("Execution host refused the run: the supplied run capability does not match the one bound to this host at issue time.", data.runId);
      return;
    }
    if (bound.consumed) {
      refuseRun(`Execution host refused the run: the capability was already consumed by run ${bound.activeRunId}; one run per capability.`, data.runId);
      return;
    }
    if (Date.now() - bound.issuedAt > TICKET_TTL_MS) {
      refuseRun("Execution host refused the run: the capability expired (60 s lifetime).", data.runId);
      return;
    }
    const shape = validateRunShape(data);
    if (shape) {
      refuseRun(`Execution host refused the run: ${shape}.`, data.runId);
      return;
    }
    bound.consumed = true;
    bound.activeRunId = data.runId;
    startRun(data);
  });

  /* Inert until a run arrives: the message listener above is the only
     surface, the capability is void once the run is terminal, and nothing on
     this origin can reach the suite API (no routes here, and the page makes
     no requests at all on its own). */
}
