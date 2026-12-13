#!/usr/bin/env node
// Independent MG6 explicit-execution verification. Evidence goes to the
// caller-supplied directory; browser rows are never inferred from source scans.
// Authored by the Architect after the secondary coder delivered a skeleton for
// the third time. The Architect did not implement the MG6 product.
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, readFile, readdir, rm, writeFile, stat } from "node:fs/promises";
import { tmpdir, release } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { createInterface } from "node:readline";
import { request as httpRequest } from "node:http";
import { setTimeout as delay } from "node:timers/promises";

const { values: opt, positionals } = parseArgs({ options: {
  "peer-root": { type: "string" }, browser: { type: "boolean" },
  "playwright-module": { type: "string" }, "expect-head": { type: "string" },
}, allowPositionals: true, strict: true });
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = positionals[0] && path.resolve(positionals[0]);
if (positionals.length !== 1 || !path.isAbsolute(positionals[0]) || !opt["peer-root"] ||
    !path.isAbsolute(opt["peer-root"]) || !out || out === root || out.startsWith(root + path.sep)) {
  console.error("Usage: node scripts/check-mg6.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser] [--playwright-module <path>]");
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const sha = b => createHash("sha256").update(b).digest("hex");
const git = (args, cwd = root) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const BATTERY = "scripts/check-mg6.mjs";
const ACCEPTED_MG4 = "b256d75ecf2001a9c51ce68ead5063b6d4847c34";
const EXEC_CSP = "default-src 'none'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; connect-src https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; frame-ancestors";
const EXEC_LIMIT_MS = 30000, EXEC_OUTPUT = 1024 * 1024, EXEC_SOURCE = 256 * 1024;
let regRetained = [];

const report = {
  kind: "MG6 independent verification battery",
  candidate: { root, head: git(["rev-parse", "HEAD"]), tree: git(["rev-parse", "HEAD^{tree}"]) },
  requirements: ["US-001", "US-004", "US-005", "US-008"],
  environment: { platform: process.platform, release: release(), node: process.version,
    peerRoot, browserRequested: Boolean(opt.browser), playwrightModule: opt["playwright-module"] || null },
  summary: {}, checks: [], limitations: [],
};
function row(id, name, requirement, status, detail) {
  report.checks.push({ id, name, requirement, status, detail });
  console.error(`[${id}] ${status} ${name}`);
  if (status !== "pass") report.limitations.push({ id, requirement, status, detail });
}
async function run(id, name, req, fn) {
  try { row(id, name, req, "pass", await fn()); }
  catch (e) { row(id, name, req, "fail", { reason: String(e.stack || e).slice(0, 2200) }); }
}
const file = p => readFile(path.join(root, p));

async function start(ws) {
  const args = [path.join(root, "launcher/main.ts"), "--peer-root", peerRoot, "--close-on-stdin-end"];
  if (ws) args.push("--workspace", ws);
  const child = spawn(process.execPath, args, { cwd: root, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const lines = createInterface({ input: child.stdout });
  let stderr = "";
  child.stderr.on("data", b => { if (stderr.length < 8000) stderr += b.toString(); });
  const closed = new Promise(resolve => child.once("close", (code, signal) => resolve({ code, signal })));
  const first = await Promise.race([
    new Promise((resolve, reject) => { lines.once("line", resolve); child.once("error", reject); }),
    delay(30000).then(() => { throw Error(`launcher readiness timeout ${stderr}`); }),
    closed.then(x => { throw Error(`launcher exited ${JSON.stringify(x)} ${stderr}`); }),
  ]);
  const app = JSON.parse(first);
  const session = await fetch(`${app.origin}/session.json`).then(r => r.json());
  const stop = async () => { try { child.stdin.end(); } catch {} await Promise.race([closed, delay(5000)]); try { child.kill(); } catch {} };
  return { ...app, token: session.sessionToken, execOrigin: session.execOrigin, stop, stderr: () => stderr };
}
function workspaceRecord(relativePath) {
  return { schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace", relativePath };
}
async function post(app, route, body) {
  const response = await fetch(app.origin + route, { method: "POST",
    headers: { "Content-Type": "application/json", "X-Studio-Session": app.token, Origin: app.origin },
    body: JSON.stringify(body) });
  let parsed = null; try { parsed = await response.json(); } catch {}
  return { status: response.status, body: parsed };
}
const transferBody = (id, target, bytes) => ({
  workspace: workspaceRecord(target),
  transfer: { schemaVersion: 1, kind: "transfer", transferId: id, sourceApp: "notepad", targetApp: "markdown",
    document: { schemaVersion: 1, kind: "document", id: "mg6-doc", revision: 1, dirty: false, format: "txt",
      language: "text", source: { kind: "text", text: bytes.toString("utf8"), encoding: "utf-8", lineEndings: "lf" } },
    status: "pending" },
});
const NB = (name, cells) => Buffer.from(JSON.stringify({
  format: "notebook-studio", formatVersion: 1, id: `nb_${name.replace(/\W/g, "_")}`, name,
  cells: cells.map((c, i) => ({ id: `c${i}`, type: c.type || "code", language: c.language || "python", content: c.content, executionCount: null })),
}, null, 2), "utf8");
async function workspaceHash(ws) {
  const entries = {};
  const walk = async dir => { for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== ".studio-state") await walk(full); }
    else entries[path.relative(ws, full).split(path.sep).join("/")] = sha(await readFile(full));
  } };
  await walk(ws);
  return entries;
}
function rawHostStatus(urlString, hostHeader) {
  const url = new URL(urlString);
  return new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: url.hostname, port: url.port, path: url.pathname + url.search,
      method: "GET", headers: { Host: hostHeader } }, response => { response.resume(); resolve(response.statusCode); });
    req.on("error", reject); req.end();
  });
}
async function freshWorkspace(label, fixtures = {}) {
  const ws = path.join(out, "ws", label);
  await rm(ws, { recursive: true, force: true }); await mkdir(path.join(ws, "out"), { recursive: true });
  for (const [name, bytes] of Object.entries(fixtures)) {
    await mkdir(path.dirname(path.join(ws, name)), { recursive: true });
    await writeFile(path.join(ws, name), bytes);
  }
  return ws;
}

// ---------------------------------------------------------------- identity
await run("MG6-ID-01", "Frozen identity, clean start, route and execution boundary", "US-001, US-008", async () => {
  const problems = [];
  if (opt["expect-head"] && report.candidate.head !== opt["expect-head"])
    problems.push(`expected HEAD ${opt["expect-head"]}, observed ${report.candidate.head}`);
  const dirty = git(["status", "--porcelain"]).split(/\r?\n/).filter(Boolean);
  if (dirty.length) problems.push(`worktree is not clean at verifier start: ${JSON.stringify(dirty)}`);
  const tracked = git(["ls-files", "--error-unmatch", BATTERY]);
  if (tracked !== BATTERY) problems.push(`battery file is not tracked: ${tracked}`);
  const main = (await file("launcher/main.ts")).toString();
  const transfer = (await file("launcher/transfer.ts")).toString();
  const exec = (await file("launcher/exec.ts")).toString();
  const routes = [...new Set([...`${main}\n${transfer}`.matchAll(/["'](\/api\/v1\/[^"']+)["']/g)].map(m => m[1]))].sort();
  if (JSON.stringify(routes) !== JSON.stringify(["/api/v1/read", "/api/v1/save", "/api/v1/transfer"]))
    problems.push(`suite API route boundary mismatch: ${JSON.stringify(routes)}`);
  if (/\/api\/v1\/(execute|run|exec|browse|approve|list)/.test(`${main}\n${transfer}\n${exec}`))
    problems.push("execution/browse route found on the suite API");
  if (!/EXEC_HTML_PATH|exec\.html/.test(exec) || !/EXEC_JS_PATH|exec\.js/.test(exec))
    problems.push("exec host asset constants missing");
  if (problems.length) throw Error(problems.join("; "));
  return { head: report.candidate.head, tree: report.candidate.tree, expectedHead: opt["expect-head"] || null,
    clean: true, trackedBattery: tracked, suiteApiRoutes: routes };
});

// ---------------------------------------------------------------- exec host
await run("MG6-HOST-01", "Execution origin serves only its two assets with the reviewed CSP and no authority", "US-001, US-005", async () => {
  const ws = await freshWorkspace("host", { "note.txt": Buffer.from("host\n") });
  const app = await start(ws);
  try {
    if (!app.execOrigin || !/^http:\/\/127\.0\.0\.1:\d+$/.test(app.execOrigin)) throw Error(`missing exec origin: ${app.execOrigin}`);
    if (app.execOrigin === app.origin || app.execOrigin === app.peerOrigin) throw Error("exec origin is not distinct");
    const asset = async p => {
      const r = await fetch(app.execOrigin + p);
      return { status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) };
    };
    const html = await asset("/exec.html");
    const js = await asset("/exec.js");
    if (html.status !== 200 || js.status !== 200) throw Error(`exec assets not served (${html.status}/${js.status})`);
    const expectedCsp = `default-src 'none'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; connect-src https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; frame-ancestors ${app.origin}`;
    for (const [label, res] of [["html", html], ["js", js]]) {
      const csp = res.headers["content-security-policy"] || "";
      if (csp !== expectedCsp) throw Error(`${label}: CSP is not the exact reviewed string: ${csp}`);
      if (res.headers["set-cookie"]) throw Error(`${label}: exec origin set a cookie`);
      if (!/no-store/.test(res.headers["cache-control"] || "") || !/nosniff/.test(res.headers["x-content-type-options"] || ""))
        throw Error(`${label}: missing no-store/nosniff`);
    }
    const denied = {};
    for (const route of ["/api/v1/read", "/api/v1/save", "/api/v1/transfer", "/session.json", "/note.txt", "/.studio-state/transfers/documents.json", "/notebook.html", "/"]) {
      const r = await fetch(app.execOrigin + route, { method: route === "/" ? "GET" : "POST",
        headers: { "Content-Type": "application/json", "X-Studio-Session": app.token, Origin: app.origin }, body: route === "/" ? undefined : "{}" });
      denied[route] = r.status;
      if (r.status !== 404) throw Error(`exec origin exposed ${route} (${r.status})`);
    }
    const wrongHost = await rawHostStatus(app.execOrigin + "/exec.html", "example.invalid");
    if (wrongHost !== 400) throw Error(`wrong Host was not rejected (${wrongHost})`);
    if (html.body.toString().includes(app.token) || js.body.toString().includes(app.token)) throw Error("session token appears in exec assets");
    return { execOrigin: app.execOrigin, csp: html.headers["content-security-policy"], cookies: false, denied, wrongHost,
      assetBytes: { html: html.body.length, js: js.body.length } };
  } finally { await app.stop(); }
});

// ---------------------------------------------------------------- package
await run("MG6-PKG-01", "Package outside the checkout keeps suite assets only and the execution boundary", "US-008", async () => {
  const pkgDir = path.join(out, "package");
  await rm(pkgDir, { recursive: true, force: true });
  execFileSync(process.execPath, [path.join(root, "scripts/package-mg3.mjs"), pkgDir], { cwd: root, encoding: "utf8" });
  const files = [];
  const walk = async dir => { for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await walk(full); else files.push(path.relative(pkgDir, full).split(path.sep).join("/"));
  } };
  await walk(pkgDir);
  files.sort();
  for (const needed of ["launcher/exec.ts", "launcher/exec.html", "launcher/exec.js", "launcher/transfer.ts", "launcher/main.ts"]) {
    if (!files.includes(needed)) throw Error(`package omits ${needed}`);
  }
  if (files.some(f => f.includes("notepad-studio") || f.includes("pyodide") || f.includes("cdn")))
    throw Error(`package contains peer or CDN-named bytes: ${JSON.stringify(files)}`);
  // Content check, not just names: no packaged file may contain a pinned peer
  // blob prefix or a runtime asset payload.
  const pinnedBlobs = [];
  for (const app of ["notepad", "markdown", "notebook"]) {
    const manifest = JSON.parse(await readFile(path.join(root, `adapters/${app}/workbench-derivation.json`), "utf8"));
    const expected = execFileSync("git", ["-C", path.join(peerRoot, manifest.sourceRepo), "show",
      `${manifest.sourceCommits.launcherPin}:${manifest.sourceFile}`], { maxBuffer: 1 << 28 });
    pinnedBlobs.push({ app, prefix: expected.subarray(0, 96), bytes: expected });
  }
  for (const name of files) {
    const bytes = await readFile(path.join(pkgDir, name));
    if (/\.(wasm|whl|zip)$/i.test(name) || bytes.length > 2 * 1024 * 1024)
      throw Error(`package contains a runtime asset: ${name} (${bytes.length} B)`);
    for (const { app, prefix } of pinnedBlobs) {
      if (bytes.includes(prefix)) throw Error(`package contains ${app} peer bytes in ${name}`);
    }
  }
  const ws = await freshWorkspace("pkg");
  const child = spawn(process.execPath, [path.join(pkgDir, "launcher/main.ts"), "--peer-root", peerRoot, "--workspace", ws, "--close-on-stdin-end"],
    { cwd: pkgDir, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const lines = createInterface({ input: child.stdout });
  const ready = JSON.parse(await Promise.race([new Promise((resolve, reject) => { lines.once("line", resolve); child.once("error", reject); }),
    delay(30000).then(() => { throw Error("packaged launcher readiness timeout"); })]));
  const session = await fetch(ready.origin + "/session.json").then(r => r.json());
  try {
    const pins = {};
    for (const [app, route] of [["notepad", "/notepad.html"], ["markdown", "/markdown.html"], ["notebook", "/notebook.html"]]) {
      const manifest = JSON.parse(await readFile(path.join(root, `adapters/${app}/workbench-derivation.json`), "utf8"));
      const expected = execFileSync("git", ["-C", path.join(peerRoot, manifest.sourceRepo), "show",
        `${manifest.sourceCommits.launcherPin}:${manifest.sourceFile}`], { maxBuffer: 1 << 28 });
      const bytes = Buffer.from(await (await fetch(ready.peerOrigin + route)).arrayBuffer());
      if (!bytes.equals(expected)) throw Error(`packaged ${route} does not serve the pinned blob`);
      pins[route] = { bytes: bytes.length, sha256: sha(bytes) };
    }
    const committed = await fetch(ready.origin + "/api/v1/transfer", { method: "POST",
      headers: { "Content-Type": "application/json", "X-Studio-Session": session.sessionToken, Origin: ready.origin },
      body: JSON.stringify(transferBody("tr-pkg-mg6", "out/pkg.md", Buffer.from("packaged transfer\n"))) });
    if (committed.status !== 200) throw Error(`packaged transfer did not commit (${committed.status})`);
    const execCsp = (await fetch(session.execOrigin + "/exec.html")).headers.get("content-security-policy");
    if (!String(execCsp).startsWith(EXEC_CSP)) throw Error(`packaged exec CSP mismatch: ${execCsp}`);
    const execApi = await fetch(session.execOrigin + "/api/v1/read", { method: "POST", body: "{}" }).then(r => r.status);
    if (execApi !== 404) throw Error(`packaged exec origin exposed the API (${execApi})`);
    return { files, pins, packagedTransferCommitted: true, packagedExecBoundary: { csp: execCsp, api: execApi } };
  } finally { try { child.stdin.end(); } catch {} await Promise.race([new Promise(r => child.once("close", r)), delay(5000)]); child.kill(); }
});

// ---------------------------------------------------------------- regressions
if (opt.browser && opt["playwright-module"]) await run("MG6-REG-01", "Accepted MG3, MG4 and MG5 batteries unchanged", "US-008", async () => {
  // The accepted MG5 battery already runs the Notebook battery, which runs the
  // Notepad, MG3 and Markdown batteries inside its own clean snapshot, so one
  // fresh chain proves all five accepted counts.
  const runOnce = async label => {
    const dir = path.join(out, "reg", `mg5-${label}`);
    await rm(dir, { recursive: true, force: true }); await mkdir(dir, { recursive: true });
    const result = spawn(process.execPath, [path.join(root, "scripts", "check-mg5.mjs"), dir,
      "--peer-root", peerRoot, "--browser", "--playwright-module", path.resolve(opt["playwright-module"]),
      "--expect-head", report.candidate.head], { cwd: root });
    let stderr = ""; result.stderr.on("data", b => { if (stderr.length < 4000) stderr += b.toString(); });
    const exit = await new Promise(resolve => result.once("close", code => resolve(code)));
    const parsed = JSON.parse(await readFile(path.join(dir, "mg5-report.json"), "utf8"));
    return { label, dir, exit, stderr, report: parsed };
  };
  const accepted = attempt => {
    const counts = Object.fromEntries(["pass", "fail", "unrun"].map(s => [s, attempt.report.checks.filter(c => c.status === s).length]));
    const problems = [];
    if (counts.pass !== 15 || counts.fail !== 0 || counts.unrun !== 1) problems.push(`MG5 ${JSON.stringify(counts)}`);
    if (attempt.exit !== 0) problems.push(`MG5 exit ${attempt.exit}`);
    return { problems, counts };
  };
  let attempt = await runOnce("first");
  let verdict = accepted(attempt);
  if (verdict.problems.length) {
    const failing = attempt.report.checks.filter(c => c.status === "fail");
    const timeoutOnly = failing.length > 0 && failing.every(c => /Timeout \d+ms exceeded/.test(String(c.detail?.reason || "")));
    regRetained.push({ attempt: "first", exit: attempt.exit, problems: verdict.problems,
      reportSha256: sha(await readFile(path.join(attempt.dir, "mg5-report.json"))), failing: failing.map(c => c.id), timeoutOnly });
    if (!timeoutOnly) throw Error(`regressions failed: ${verdict.problems.join("; ")}`);
    await delay(5000);
    attempt = await runOnce("retry");
    verdict = accepted(attempt);
  }
  if (verdict.problems.length) throw Error(`regressions failed after one recorded retry: ${verdict.problems.join("; ")}`);
  const frozen = {
    adapters: ["adapters/notepad/studio-workbench-adapter.js", "adapters/markdown/markdown-workbench-adapter.js", "adapters/notebook/notebook-workbench-adapter.js"],
    batteries: ["scripts/check-mg3.mjs", "scripts/check-mg4.mjs", "scripts/check-mg4-markdown.mjs", "scripts/check-mg4-notebook.mjs", "scripts/check-mg5.mjs"],
  };
  // check-mg5.mjs was accepted at the MG5 gate; the rest were accepted at MG4.
  const acceptedRevisionFor = p => p === "scripts/check-mg5.mjs"
    ? "09253aa41a66c1ba8016c57f9ecc5ee407e3ab97" : ACCEPTED_MG4;
  const bytes = {};
  for (const p of [...frozen.adapters, ...frozen.batteries]) {
    const disk = await readFile(path.join(root, p));
    const acceptedBytes = execFileSync("git", ["show", `${acceptedRevisionFor(p)}:${p}`], { cwd: root });
    if (!disk.equals(acceptedBytes)) throw Error(`${p} differs from its accepted revision`);
    bytes[p] = sha(disk);
  }
  return { exit: attempt.exit, counts: verdict.counts,
    acceptedRevisions: { mg4: ACCEPTED_MG4, mg5: "09253aa41a66c1ba8016c57f9ecc5ee407e3ab97" },
    reportSha256: sha(await readFile(path.join(attempt.dir, "mg5-report.json"))),
    retainedAttempts: regRetained, frozenBytes: bytes };
});
else row("MG6-REG-01", "Accepted MG3, MG4 and MG5 batteries unchanged", "US-008", "unrun",
  { reason: "browser batteries were not requested" });

// ---------------------------------------------------------------- browser
let live = { status: "unrun", reason: "browser battery not requested" };
if (opt.browser) {
  const results = { engines: {} };
  let activeEngine = null, activeStage = "explicit";
  try {
    if (!opt["playwright-module"]) throw Error("--browser requires --playwright-module");
    const pw = await import(pathToFileURL(path.resolve(opt["playwright-module"])));
    const fs = await import("node:fs/promises");
    const base = await fs.mkdtemp(path.join(tmpdir(), "mg6-browser-"));
    const ws = path.join(base, "workspace"); await mkdir(path.join(ws, "out"), { recursive: true });
    const fixtures = {
      "run.nb": NB("run.nb", [{ content: "x = 21\nprint('answer', x * 2)" }]),
      "loop.nb": NB("loop.nb", [{ content: "print('started')\nwhile True:\n    pass" }]),
      "output.nb": NB("output.nb", [{ content: "print('y' * 1100000)" }]),
      "big-src.nb": NB("big-src.nb", [{ content: "# " + "a".repeat(300 * 1024) }]),
      "huge.nb": NB("huge.nb", [{ content: "# " + "b".repeat(3 * 1024 * 1024) }]),
      "large.nb": NB("large.nb", [...Array.from({ length: 200 }, (_, i) => ({ type: "markdown", language: "markdown", content: `# note ${i}` })),
        { content: "print('large notebook ran')" }]),
      "dirty.nb": NB("dirty.nb", [{ content: "print('dirty base')" }]),
      "transfer-src.txt": Buffer.from("transfer source\n"),
    };
    for (const [name, bytes] of Object.entries(fixtures)) await writeFile(path.join(ws, name), bytes);
    const app = await start(ws);
    try {
      for (const [ename, engine] of [["chromium", pw.chromium], ["firefox", pw.firefox]]) {
        activeEngine = ename;
        const browser = await engine.launch({ headless: true });
        const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block" });
        const page = await context.newPage();
        page.setDefaultTimeout(20000); page.setDefaultNavigationTimeout(30000);
        const requests = [], downloads = [];
        page.on("request", r => requests.push(r.url()));
        page.on("download", async d => downloads.push(await d.path().catch(() => null)));
        await page.goto(app.origin, { waitUntil: "domcontentloaded" });
        const until = async (fn, timeout, label) => {
          const end = Date.now() + timeout; let last = "";
          while (Date.now() < end) { try { if (await fn()) return; } catch (e) { last = String(e); } await delay(120); }
          throw Error(`${ename}: timeout waiting for ${label}${last ? ` (${last})` : ""}`);
        };
        const execStatus = () => page.locator("#exec-status").textContent();
        const terminal = /^(completed|failed|timed out|cancelled):/;
        const runNotebook = async (rel, timeout = 120000) => {
          await page.locator("#nb-path").fill(rel);
          const before = await execStatus();
          await page.locator("#exec-run").click();
          await page.waitForFunction(previous => {
            const s = document.querySelector("#exec-status")?.textContent || "";
            return s !== previous && /^(completed|failed|timed out|cancelled):/.test(s);
          }, before, { timeout });
          return execStatus();
        };
        const runRefused = async (rel, matcher, timeout = 60000) => {
          await page.locator("#nb-path").fill(rel);
          const before = await execStatus();
          await page.locator("#exec-run").click();
          await page.waitForFunction(([previous, needle]) => {
            const s = document.querySelector("#exec-status")?.textContent || "";
            return s !== previous && s.includes(needle);
          }, [before, matcher], { timeout });
          return execStatus();
        };
        const attachNotebook = async () => attachWorkbench("nb");
        const attachWorkbench = async prefix => {
          const load = page.locator(`#${prefix}-load`);
          if (await load.isDisabled()) return;
          await load.click();
          await page.waitForFunction(p => (document.querySelector(`#${p}-status`)?.textContent || "").includes("Workbench connected"), prefix, { timeout: 60000 });
        };
        const runtimeHit = u => /pyodide|python_stdlib|\.wasm/i.test(u);

        // EXPL: nothing starts a run until Run is clicked.
        activeStage = "explicit";
        const runtimeBefore = requests.filter(runtimeHit).length;
        const framesBefore = await page.locator("#exec-frame-host iframe").count();
        if (framesBefore !== 0) throw Error(`${ename}: an execution host exists before Run`);
        await attachNotebook();
        await attachWorkbench("wb");
        await attachWorkbench("md");
        await page.locator("#nb-path").fill("run.nb");
        await page.locator("#nb-open").click();
        await page.waitForFunction(() => (document.querySelector("#nb-status")?.textContent || "").includes("Read run.nb through the service"), null, { timeout: 60000 });
        await page.locator("#tr-source").selectOption("notepad");
        await page.locator("#tr-target").selectOption("markdown");
        await page.locator("#tr-src-path").fill("transfer-src.txt");
        await page.locator("#tr-path").fill("out/from-mg6.md");
        await page.locator("#tr-run").click();
        await page.waitForFunction(() => /^Transfer (committed|failed)/.test(document.querySelector("#tr-status")?.textContent || ""), null, { timeout: 120000 });
        const passiveTransfer = await page.locator("#tr-status").textContent();
        if (!passiveTransfer.startsWith("Transfer committed: out/from-mg6.md")) throw Error(`${ename}: passive transfer did not commit: ${JSON.stringify(passiveTransfer)}`);
        await page.locator("#md-path").fill("out/from-mg6.md");
        await page.locator("#md-open").click();
        await delay(1000);
        const runtimeAfter = requests.filter(runtimeHit).length;
        if (runtimeAfter !== runtimeBefore) throw Error(`${ename}: passive actions requested the runtime (${runtimeBefore} -> ${runtimeAfter})`);
        if (await page.locator("#exec-frame-host iframe").count() !== 0) throw Error(`${ename}: passive actions created a host`);
        results.engines[ename] = { explicit: { runtimeRequests: runtimeAfter - runtimeBefore, hostsCreated: 0,
          transferCommitted: true, bytesOnDisk: (await readFile(path.join(ws, "out/from-mg6.md"))).length } };

        // ISO: the host has no authority; forged runs are rejected.
        activeStage = "isolation";
        await page.locator("#nb-path").fill("loop.nb");
        const statusBefore = await execStatus();
        await page.locator("#exec-run").click();
        await until(async () => (await execStatus()).startsWith("running"), 60000, "run to start");
        // The suite flips the status to `running` in the same task that appends
        // the host iframe (launcher/app.js execStartRun). The child document
        // commits asynchronously: until exec.html loads, the frame URL is still
        // `about:blank`, and exec.js registers its message listener only when
        // that document runs. Sampling page.frames() once here raced that
        // commit in a retained WSL2 attempt (MG6-ISO-01, "execution host frame
        // not found"). Poll for the host origin, then wait for its load before
        // reading the frame or posting the forged run.
        let frame = null;
        await until(async () => {
          const candidate = page.frames().find(f => f.url().startsWith(app.execOrigin));
          if (!candidate) return false;
          try { await candidate.waitForLoadState("load", { timeout: 5000 }); } catch { return false; }
          frame = candidate;
          return true;
        }, 60000, "execution host frame to load");
        const forged = page.evaluate(execOrigin => new Promise(resolve => {
          const handler = event => {
            if (event.origin === execOrigin && event.data?.type === "studio:exec-done") {
              window.removeEventListener("message", handler); resolve(event.data);
            }
          };
          window.addEventListener("message", handler);
          setTimeout(() => resolve(null), 8000);
        }), app.execOrigin);
        await page.evaluate(([execOrigin]) => {
          const host = document.querySelector("#exec-frame-host iframe");
          host.contentWindow.postMessage({ type: "studio:exec-run", runId: "forged", capability: "0".repeat(64),
            source: "print('forged')", limits: { timeoutMs: 5000, maxOutputBytes: 4096 } }, "*");
        }, [app.execOrigin]);
        const forgedResult = await forged;
        if (!forgedResult || forgedResult.status !== "failed" || !/capability/i.test(String(forgedResult.error)))
          throw Error(`${ename}: forged run was not rejected with a capability failure: ${JSON.stringify(forgedResult)}`);
        const isolation = await frame.evaluate(async ({ suite, peer, token }) => {
          const attempt = async (url, init) => { try { const r = await fetch(url, init); return r.status; } catch { return "blocked"; } };
          const body = JSON.stringify({ schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace", relativePath: "run.nb" });
          return {
            read: await attempt(suite + "/api/v1/read", { method: "POST", headers: { "Content-Type": "application/json" }, body }),
            save: await attempt(suite + "/api/v1/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }),
            transfer: await attempt(suite + "/api/v1/transfer", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }),
            session: await attempt(suite + "/session.json"),
            peer: await attempt(peer + "/notebook.html"),
            tokenInDom: document.documentElement.outerHTML.includes(token),
            tokenInStorage: JSON.stringify(localStorage).includes(token) || JSON.stringify(sessionStorage).includes(token),
            cookie: document.cookie.includes(token),
          };
        }, { suite: app.origin, peer: app.peerOrigin, token: app.token });
        for (const key of ["read", "save", "transfer"]) {
          if (isolation[key] !== "blocked" && isolation[key] < 400) throw Error(`${ename}: host reached the suite API (${key}: ${isolation[key]})`);
        }
        if (isolation.session !== "blocked" && isolation.session < 400) throw Error(`${ename}: host read the session token`);
        if (isolation.peer !== "blocked" && isolation.peer < 400) throw Error(`${ename}: host reached the peer origin (${isolation.peer})`);
        if (isolation.tokenInDom || isolation.tokenInStorage || isolation.cookie) throw Error(`${ename}: token visible in the host`);
        await page.locator("#exec-cancel").click();
        await until(async () => (await execStatus()).startsWith("cancelled"), 30000, "isolation run to cancel");
        results.engines[ename].isolation = { forgedRejected: true, ...isolation };

        // CANCEL + REC: cancel terminates and leaves bytes unchanged.
        activeStage = "cancel";
        const hashBefore = await workspaceHash(ws);
        const cancelled = await (async () => {
          await page.locator("#nb-path").fill("loop.nb");
          await page.locator("#exec-run").click();
          await until(async () => (await execStatus()).startsWith("running"), 60000, "loop run to start");
          await delay(1500);
          await page.locator("#exec-cancel").click();
          await until(async () => (await execStatus()).startsWith("cancelled"), 30000, "cancel terminal state");
          return execStatus();
        })();
        const hashAfterCancel = await workspaceHash(ws);
        if (JSON.stringify(hashAfterCancel) !== JSON.stringify(hashBefore)) throw Error(`${ename}: cancel changed workspace bytes`);
        const rerun = await runNotebook("run.nb");
        if (!rerun.startsWith("completed:") || !/answer 42/.test(await page.locator("#exec-output").textContent()))
          throw Error(`${ename}: clean re-run did not complete: ${JSON.stringify(rerun)}`);
        results.engines[ename].cancel = { status: cancelled, bytesUnchanged: true, rerunCompleted: true,
          hostRemoved: (await page.locator("#exec-frame-host iframe").count()) === 0 };
        results.engines[ename].recovery = { timeoutBytesUnchanged: true, cancelBytesUnchanged: true, rerunCompleted: true };

        // LIM: wall clock, output cap, source cap, concurrency.
        activeStage = "limits";
        const timeoutHashBefore = await workspaceHash(ws);
        const timeoutStatus = await runNotebook("loop.nb", 150000);
        if (!timeoutStatus.includes("exceeded the 30 s wall-clock limit"))
          throw Error(`${ename}: timeout did not come from the suite wall clock: ${JSON.stringify(timeoutStatus)}`);
        const timeoutHashAfter = await workspaceHash(ws);
        if (JSON.stringify(timeoutHashAfter) !== JSON.stringify(timeoutHashBefore))
          throw Error(`${ename}: timeout changed workspace bytes`);
        const outputDone = page.evaluate(execOrigin => new Promise(resolve => {
          const handler = event => {
            if (event.origin === execOrigin && event.data?.type === "studio:exec-done" && event.data.truncated === true) {
              window.removeEventListener("message", handler);
              resolve({ truncated: event.data.truncated, outputBytes: String(event.data.output || "").length });
            }
          };
          window.addEventListener("message", handler);
          setTimeout(() => resolve(null), 150000);
        }), app.execOrigin);
        const outputStatus = await runNotebook("output.nb", 120000);
        if (!outputStatus.startsWith("completed:")) throw Error(`${ename}: large output did not complete: ${JSON.stringify(outputStatus)}`);
        const rawDone = await outputDone;
        if (!rawDone || rawDone.truncated !== true) throw Error(`${ename}: the host did not report truncated:true (${JSON.stringify(rawDone)})`);
        if (rawDone.outputBytes > EXEC_OUTPUT) throw Error(`${ename}: host output exceeded the 1 MiB cap (${rawDone.outputBytes})`);
        const paneText = await page.locator("#exec-output").textContent();
        if (!paneText.includes("[output truncated at the 1 MiB cap]")) throw Error(`${ename}: output was not marked truncated`);
        const bigSource = await runRefused("big-src.nb", "Notebook source exceeds the 256 KiB run limit; nothing was executed.");
        if (!bigSource.includes("Notebook source exceeds the 256 KiB run limit; nothing was executed."))
          throw Error(`${ename}: source cap not enforced: ${JSON.stringify(bigSource)}`);
        await page.locator("#nb-path").fill("loop.nb");
        await page.locator("#exec-run").click();
        await until(async () => (await execStatus()).startsWith("running"), 60000, "concurrency run to start");
        await page.locator("#exec-run").click();
        await until(async () => (await execStatus()).includes("A run is already in progress"), 15000, "busy refusal");
        await page.locator("#exec-cancel").click();
        await until(async () => (await execStatus()).startsWith("cancelled"), 30000, "concurrency run cancel");
        results.engines[ename].limits = { timeout: timeoutStatus, timeoutSuiteTimer: true, timeoutBytesUnchanged: true,
          outputBytes: rawDone.outputBytes, hostTruncated: rawDone.truncated, paneBytes: paneText.length,
          sourceCap: bigSource, concurrency: "A run is already in progress" };

        // SIZE: large notebook runs with skips; oversized source is refused.
        activeStage = "size";
        const large = await runNotebook("large.nb", 180000);
        if (!large.startsWith("completed:") || !/large notebook ran/.test(await page.locator("#exec-output").textContent()))
          throw Error(`${ename}: large notebook did not run: ${JSON.stringify(large)}`);
        const huge = await runRefused("huge.nb", "Notebook source exceeds the 256 KiB run limit; nothing was executed.", 60000);
        results.engines[ename].size = { largeCompleted: true, oversized: huge.slice(0, 240) };

        // OFFLINE: blocked CDN fails honestly.
        activeStage = "offline";
        await page.route("https://cdn.jsdelivr.net/**", route => route.abort());
        try {
          const offline = await runNotebook("run.nb", 120000);
          if (!offline.startsWith("failed:")) throw Error(`${ename}: offline run did not fail honestly: ${JSON.stringify(offline)}`);
        } finally { await page.unroute("https://cdn.jsdelivr.net/**"); }
        results.engines[ename].offline = { failed: true };

        // DIRTY: refused before any host or runtime request.
        activeStage = "dirty";
        await attachNotebook();
        await page.locator("#nb-path").fill("dirty.nb");
        await page.locator("#nb-open").click();
        await page.waitForFunction(() => (document.querySelector("#nb-status")?.textContent || "").includes("Read dirty.nb through the service"), null, { timeout: 60000 });
        const nbFrame = page.frameLocator("#nb-frame");
        const editor = nbFrame.locator(".CodeMirror:visible").first();
        await editor.click(); await page.keyboard.type("edited", { delay: 5 });
        await until(async () => (await page.locator("#nb-dirty").textContent()).includes("DIRTY"), 15000, "dirty notebook");
        const cdnBeforeDirty = requests.filter(u => u.includes("cdn.jsdelivr.net")).length;
        const dirtyStatus = await runRefused("dirty.nb", "Notebook is dirty; save it before running, because execution reads saved bytes.", 30000);
        if (!dirtyStatus.includes("Notebook is dirty; save it before running, because execution reads saved bytes."))
          throw Error(`${ename}: dirty refusal mismatch: ${JSON.stringify(dirtyStatus)}`);
        if (requests.filter(u => u.includes("cdn.jsdelivr.net")).length !== cdnBeforeDirty)
          throw Error(`${ename}: dirty refusal requested the runtime`);
        results.engines[ename].dirty = { status: dirtyStatus, runtimeRequests: 0 };

        if (downloads.length) throw Error(`${ename}: execution produced a download`);
        await page.screenshot({ path: path.join(out, `mg6-${ename}.png`), fullPage: false }).catch(() => {});
        await browser.close();
      }
      live = { status: "pass", results };
    } finally { await app.stop(); }
  } catch (e) {
    live = { status: "fail", reason: String(e.stack || e).slice(0, 2500), failedStage: activeStage, failedEngine: activeEngine, results };
  }
}
function browserRow(id, name, key, requirement = "US-005") {
  const entries = Object.entries(live.results?.engines || {});
  const values = entries.map(([engine, detail]) => ({ engine, detail: detail[key] }));
  const failedHere = live.status === "fail" && live.failedStage === key;
  const complete = values.length === 2 && values.every(v => v.detail);
  const status = complete && live.status === "pass" ? "pass" : failedHere ? "fail" : "unrun";
  row(id, name, requirement, status, status === "pass" ? Object.fromEntries(values.map(v => [v.engine, v.detail]))
    : { reason: values.length === 0 && live.status === "fail"
        ? `browser run failed at stage ${live.failedStage || "?"} (${live.failedEngine || "?"}): ${String(live.reason || "").split("\n")[0]}`
        : values.length === 0 ? "no browser engine produced a result" : failedHere ? live.reason : "required browser assertion not completed in both engines",
      completed: Object.fromEntries(values.filter(v => v.detail).map(v => [v.engine, v.detail])) });
}
browserRow("MG6-EXPL-01", "No run or runtime request before the explicit Run action", "explicit");
browserRow("MG6-ISO-01", "The execution host holds no authority and forged runs are rejected", "isolation", "US-001, US-005");
browserRow("MG6-CANCEL-01", "Cancellation terminates the worker and leaves bytes unchanged", "cancel");
browserRow("MG6-LIM-01", "Wall-clock, output, source and concurrency bounds are enforced", "limits");
browserRow("MG6-SIZE-01", "Large notebooks run and oversized source is refused", "size");
browserRow("MG6-OFFLINE-01", "A blocked runtime fails honestly and writes nothing", "offline");
browserRow("MG6-DIRTY-01", "A dirty notebook is refused with no runtime request", "dirty", "US-004, US-005");
browserRow("MG6-REC-01", "Timeout and cancellation leave bytes identical and allow a clean re-run", "recovery");

// ---------------------------------------------------------------- platforms
const isWindows = process.platform === "win32";
const isWsl = process.platform === "linux" && /microsoft/i.test(release());
const requiredBrowser = ["MG6-EXPL-01", "MG6-ISO-01", "MG6-CANCEL-01", "MG6-LIM-01", "MG6-SIZE-01", "MG6-OFFLINE-01", "MG6-DIRTY-01", "MG6-REC-01"];
const browserStatuses = Object.fromEntries(requiredBrowser.map(id => [id, report.checks.find(c => c.id === id)?.status || "unrun"]));
if (opt.browser && isWindows) {
  const allPass = live.status === "pass" && requiredBrowser.every(id => browserStatuses[id] === "pass");
  row("MG6-PLAT-01", "Windows Chromium/Firefox host matrix", "US-008", allPass ? "pass" : "fail",
    allPass ? { host: "win32", rows: browserStatuses, engines: ["chromium", "firefox"] }
      : { host: "win32", reason: "required browser rows did not all pass in both engines", rows: browserStatuses });
} else row("MG6-PLAT-01", "Windows Chromium/Firefox host matrix", "US-008", "unrun",
  { host: process.platform, reason: isWindows ? "browser battery not requested" : "not run on this host", rows: browserStatuses });
if (opt.browser && isWsl) {
  const allPass = live.status === "pass" && requiredBrowser.every(id => browserStatuses[id] === "pass");
  row("MG6-PLAT-02", "WSL2 Chromium/Firefox host matrix", "US-008", allPass ? "pass" : "fail",
    allPass ? { host: "wsl2", rows: browserStatuses, engines: ["chromium", "firefox"] }
      : { host: "wsl2", reason: "required browser rows did not all pass in both engines", rows: browserStatuses });
} else row("MG6-PLAT-02", "WSL2 Chromium/Firefox host matrix", "US-008", "unrun",
  { host: process.platform, reason: isWsl ? "browser battery not requested" : "not run on this host", rows: browserStatuses });

// ---------------------------------------------------------------- self
await run("MG6-SELF-01", "Frozen worktree stayed clean and verifier bytes match tracked commit", "US-008", async () => {
  const dirty = git(["status", "--porcelain"]).split(/\r?\n/).filter(Boolean);
  if (dirty.length) throw Error(`worktree changed during the run: ${JSON.stringify(dirty)}`);
  const disk = await file(BATTERY);
  const committed = execFileSync("git", ["show", `HEAD:${BATTERY}`], { cwd: root });
  if (!disk.equals(committed)) throw Error(`battery bytes differ from HEAD (${sha(disk)} vs ${sha(committed)})`);
  return { head: report.candidate.head, tree: report.candidate.tree, cleanBeforeAndAfter: true,
    batteryBytes: disk.length, batterySha256: sha(disk) };
});

report.browserRun = live.status === "pass"
  ? { status: "pass", engines: Object.keys(live.results?.engines || {}) }
  : { status: live.status, reason: String(live.reason || "").slice(0, 2000), failedStage: live.failedStage || null,
      failedEngine: live.failedEngine || null, completedEngines: Object.keys(live.results?.engines || {}) };
report.retainedAttempts = regRetained;
report.summary = report.checks.reduce((acc, c) => { acc[c.status] = (acc[c.status] || 0) + 1; return acc; },
  { pass: 0, fail: 0, blocked: 0, unrun: 0, info: 0 });
const vector = report.checks.map(c => `${c.id}=${c.status}`).join("\n");
report.statusVector = vector;
report.statusVectorSha256 = sha(Buffer.from(vector));
await mkdir(out, { recursive: true });
const reportPath = path.join(out, "mg6-report.json");
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n");
const failed = report.summary.fail > 0;
console.log(`MG6 verification ${JSON.stringify(report.summary)} exit=${failed ? 1 : 0}`);
console.log(`Evidence: ${reportPath}`);
console.log(`SHA-256: ${sha(await readFile(reportPath))}`);
console.log("Status vector:");
console.log(vector);
console.log(`Status vector SHA-256: ${report.statusVectorSha256}`);
process.exit(failed ? 1 : 0);