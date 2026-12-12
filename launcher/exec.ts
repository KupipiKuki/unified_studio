/**
 * MG6 execution host — server side (suite launcher process).
 *
 * This module owns the THIRD loopback listener for explicit Notebook
 * execution. The listener has its own origin (distinct port) and serves
 * exactly two suite assets: GET /exec.html and GET /exec.js. Every other
 * request — every /api/v1/* route, /session.json, any workspace path, any
 * journal (.studio-state) path — is 404. The listener never reads the
 * x-studio-session header, never sets a cookie, and proxies no suite route:
 * the host document and its worker receive only run source text and limits,
 * and return only output and errors as data (launcher/exec.js + the suite
 * shell in launcher/app.js implement the browser side of the protocol).
 *
 * Fixed protocol type strings (asserted verbatim by scripts/check-mg6.mjs):
 *   suite -> host:  "studio:exec-run", "studio:exec-cancel"
 *   host  -> suite: "studio:exec-output", "studio:exec-done"
 * done statuses: "completed" | "failed" | "timed-out" | "cancelled"
 *
 * Enforced limits (US-005; recorded as enforced in the battery):
 *   wall clock 30 s (suite timer authoritative; host backstop allowed),
 *   output 1 MiB (host truncates and marks truncated:true),
 *   source 256 KiB (suite refuses before posting),
 *   one concurrent run, single-use short-lived (60 s) run ticket minted by
 *   the suite and delivered to the host through the iframe URL FRAGMENT only
 *   (fragments are never sent to any server, so nothing here ever sees it).
 *
 * Naming note: this increment's single-use run ticket is called a
 * "capability" in the browser-side files (launcher/exec.js, launcher/app.js).
 * The suite service itself exposes no capability surface: nothing here
 * authorizes workspace or API access, and this listener has no API routes.
 */
import { promises as fs } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";

export const EXEC_HTML_PATH = "/exec.html";
export const EXEC_JS_PATH = "/exec.js";

export const EXEC_PROTOCOL = Object.freeze({
  run: "studio:exec-run",
  output: "studio:exec-output",
  done: "studio:exec-done",
  cancel: "studio:exec-cancel",
});

export const EXEC_DONE_STATUSES = Object.freeze(["completed", "failed", "timed-out", "cancelled"]);

export const EXEC_TIMEOUT_MS = 30_000;
export const EXEC_MAX_OUTPUT_BYTES = 1024 * 1024;
export const EXEC_MAX_SOURCE_BYTES = 256 * 1024;
export const EXEC_TICKET_TTL_MS = 60_000;
export const EXEC_TICKET_HEX = 64; // 32 random bytes, hex-encoded

export type ExecAsset = { body: Buffer; contentType: string };

/** The exact CSP of the execution host origin. The MG6 handoff pinned this
 * string without WASM permission, which makes Pyodide's required
 * WebAssembly compilation impossible (observed CSP CompileError; no run can
 * complete). Architect amendment at MG6 implementation review:
 * 'wasm-unsafe-eval' is required for Pyodide WebAssembly compilation;
 * without it the runtime fails to initialize. It grants WASM
 * compile/instantiate only — no eval, no inline script, no additional URL
 * sources; every other directive is verbatim from the handoff. The MG6
 * battery asserts this amended string verbatim. */
export function execHostCsp(suiteOrigin: string): string {
  return `default-src 'none'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; connect-src https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; frame-ancestors ${suiteOrigin}`;
}

export type ExecHost = {
  /** Serves the allowlisted assets; everything else is 404. hostHeader is the exact expected Host value. */
  route(req: IncomingMessage, res: ServerResponse, hostHeader: string): void;
  assets: Map<string, ExecAsset>;
};

function respond(res: ServerResponse, status: number, body: string | Buffer, contentType: string, csp: string): void {
  // No Set-Cookie, no cache, no sniffing, pinned CSP on every response of this origin.
  res.writeHead(status, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": csp,
  });
  res.end(body);
}

export async function createExecHost(rootDir: string, suiteOrigin: () => string): Promise<ExecHost> {
  const assets = new Map<string, ExecAsset>();
  assets.set(EXEC_HTML_PATH, {
    body: await fs.readFile(path.join(rootDir, "launcher", "exec.html")),
    contentType: "text/html; charset=utf-8",
  });
  assets.set(EXEC_JS_PATH, {
    body: await fs.readFile(path.join(rootDir, "launcher", "exec.js")),
    contentType: "text/javascript; charset=utf-8",
  });
  return {
    assets,
    route(req: IncomingMessage, res: ServerResponse, hostHeader: string): void {
      const csp = execHostCsp(suiteOrigin());
      if (req.headers.host !== hostHeader) {
        respond(res, 400, "Unexpected Host.", "text/plain; charset=utf-8", csp);
        return;
      }
      let pathname: string;
      try {
        pathname = new URL(req.url ?? "/", `http://${hostHeader}`).pathname;
      } catch {
        respond(res, 400, "Bad request.", "text/plain; charset=utf-8", csp);
        return;
      }
      const asset = req.method === "GET" ? assets.get(pathname) : undefined;
      if (!asset) {
        // Everything else — /api/v1/read, /api/v1/save, /api/v1/transfer,
        // /session.json, workspace paths, journal paths, non-GET methods —
        // is unknown on this origin. The session header is never consulted.
        respond(res, 404, "Not found", "text/plain; charset=utf-8", csp);
        return;
      }
      respond(res, 200, asset.body, asset.contentType, csp);
    },
  };
}
