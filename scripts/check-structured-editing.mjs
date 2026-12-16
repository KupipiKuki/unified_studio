#!/usr/bin/env node
// Independent battery for Structured Studio source editing and launcher
// persistence (US-007 increment 5). Authored by the Architect; the core
// encoder, page editor surface, adapter persistence, launcher pane, and package
// edits are the coder's. Browser rows run only with --browser and a local
// Playwright module; every row that cannot run is recorded unrun rather than
// inferred.
import { createHash } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir, release } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";

const { values: opt, positionals } = parseArgs({ options: {
  "peer-root": { type: "string" },
  browser: { type: "boolean" },
  "playwright-module": { type: "string" },
  "expect-head": { type: "string" },
}, allowPositionals: true, strict: true });

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = positionals[0] && path.resolve(positionals[0]);
const usage = "node scripts/check-structured-editing.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser --playwright-module <path>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out || out === root ||
    out.startsWith(root + path.sep) || !opt["peer-root"] || !path.isAbsolute(opt["peer-root"])) {
  console.error(usage);
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const BASE = "4f3c29971f2cf7a569c084f4d4002e84f0d5b54d";
const AUTHORIZED = new Set([
  "workbenches/structured/index.html",
  "workbenches/structured/structured-ui.js",
  "workbenches/structured/structured-core.js",
  "adapters/structured/structured-workbench-adapter.js",
  "adapters/structured/derive.mjs",
  "adapters/structured/workbench-derivation.json",
  "launcher/app.js",
  "launcher/index.html",
  "scripts/package-mg3.mjs",
  "scripts/check-structured-editing.mjs",
  "scripts/check-structured-launcher.mjs",
  "scripts/check-csv-launcher.mjs",
  "scripts/check-structured-xml.mjs",
  "scripts/check-structured-html.mjs",
  "README.md",
]);
const FROZEN = [
  "launcher/main.ts", "launcher/transfer.ts", "launcher/exec.ts", "launcher/exec.html", "launcher/exec.js",
  "scripts/check-structured.mjs", "scripts/fixtures/structured", "scripts/fixtures/structured-xml",
  "scripts/fixtures/structured-html", "workbenches/csv", "adapters/csv", "adapters/notepad",
  "adapters/markdown", "adapters/notebook", "contracts", "model", "scripts/check-csv.mjs",
  "scripts/check-csv-calc.mjs", "scripts/check-mg3.mjs",
  "scripts/check-mg4.mjs", "scripts/check-mg4-markdown.mjs", "scripts/check-mg4-notebook.mjs",
  "scripts/check-mg5.mjs", "scripts/check-mg6.mjs", "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs",
  "opencode.json",
];

await mkdir(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));

const report = {
  kind: "Structured Studio editing and persistence independent verification battery",
  candidate: { root, head: null, tree: null, clean: null },
  requirements: ["US-001", "US-004", "US-005", "US-007"],
  environment: {
    platform: process.platform, release: release(), node: process.version, peerRoot,
    browserRequested: Boolean(opt.browser), playwrightModule: opt["playwright-module"] || null,
  },
  summary: {}, checks: [], limitations: [],
};
function row(id, name, requirement, status, detail) {
  report.checks.push({ id, name, requirement, status, detail });
  console.error(`[${id}] ${status} ${name}`);
  if (status !== "pass") report.limitations.push({ id, requirement, status, detail });
}
async function run(id, name, req, fn) {
  try { row(id, name, req, "pass", await fn()); }
  catch (e) { row(id, name, req, "fail", { reason: String(e && e.stack || e).slice(0, 2600) }); }
}
function skip(id, name, req, reason) { row(id, name, req, "unrun", { reason }); }
function assert(cond, message) { if (!cond) throw new Error(message); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let sourceBytes = null, adapterBytes = null, manifest = null, derivedBytes = null;
try {
  report.candidate.head = git(["rev-parse", "HEAD"]);
  report.candidate.tree = git(["rev-parse", "HEAD^{tree}"]);
  if (opt["expect-head"]) assert(report.candidate.head === opt["expect-head"], `HEAD ${report.candidate.head} != expected ${opt["expect-head"]}`);
} catch (e) { report.candidate.error = String(e.message || e); }

// ---------- identity, scope, frozen paths ----------
await run("SEL-SELF-01", "Frozen identity, clean tree, scope, route and frozen-path boundary", "US-001, US-005", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean at start:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-editing.mjs"]) === "scripts/check-structured-editing.mjs",
    "battery file is not tracked");
  assert(!report.candidate.error, `candidate identity error: ${report.candidate.error}`);
  const main = (await read("launcher/main.ts")).toString();
  const routes = [...new Set([...main.matchAll(/["'](\/api\/v1\/[^"']+)["']/g)].map((m) => m[1]))].sort();
  assert(eq(routes, ["/api/v1/read", "/api/v1/save"]), `main.ts API route literals changed: ${JSON.stringify(routes)}`);
  const changed = git(["diff", "--name-only", `${BASE}..HEAD`]).split(/\r?\n/).filter(Boolean);
  const outside = changed.filter((p) => !AUTHORIZED.has(p) && !p.startsWith("docs/") && !p.startsWith("adapters/structured/"));
  assert(outside.length === 0, `paths outside the authorized set since ${BASE}: ${JSON.stringify(outside)}`);
  const frozenChanged = git(["diff", "--name-only", `${BASE}..HEAD`, "--", ...FROZEN]).split(/\r?\n/).filter(Boolean);
  assert(frozenChanged.length === 0, `frozen paths changed since ${BASE}: ${JSON.stringify(frozenChanged)}`);
  const files = {};
  for (const p of ["workbenches/structured/index.html", "workbenches/structured/structured-ui.js",
    "workbenches/structured/structured-core.js", "adapters/structured/structured-workbench-adapter.js",
    "adapters/structured/derive.mjs", "adapters/structured/workbench-derivation.json", "launcher/app.js",
    "launcher/index.html", "scripts/package-mg3.mjs", "scripts/check-structured-editing.mjs",
    "scripts/check-structured-launcher.mjs", "scripts/check-structured-xml.mjs", "scripts/check-structured-html.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, changedPaths: changed.length, files };
});

// ---------- pure encoder ----------
await run("SEL-CORE-01", "Pure UTF-8 encoder", "US-004", async () => {
  const core = await import(pathToFileURL(path.join(root, "workbenches/structured/structured-core.js")).href);
  assert(typeof core.encodeUtf8 === "function", "structured-core.js must export encodeUtf8");
  const check = (text, hadBom, expected, label) => {
    const r = core.encodeUtf8(text, hadBom);
    assert(r && r.ok === true, `${label}: encode failed ${JSON.stringify(r && r.error)}`);
    const bytes = Buffer.from(r.bytes);
    assert(r.byteLength === expected.length, `${label}: byteLength ${r.byteLength} != ${expected.length}`);
    assert(bytes.equals(expected), `${label}: bytes differ: ${bytes.toString("hex")} != ${expected.toString("hex")}`);
  };
  const enc = (s) => Buffer.from(s, "utf8");
  check("", false, Buffer.alloc(0), "empty");
  check("abc", false, enc("abc"), "ascii");
  check("caf\u00e9 \u4e2d\u6587", false, enc("caf\u00e9 \u4e2d\u6587"), "multibyte");
  check("a\ud83d\ude00b", false, enc("a\ud83d\ude00b"), "astral");
  check("{\"a\":1}\r\n", false, enc("{\"a\":1}\r\n"), "crlf");
  check("a\rb", false, enc("a\rb"), "lone-cr");
  check("{\"a\":1}\r\n", true, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), enc("{\"a\":1}\r\n")]), "bom");
  check("", true, Buffer.from([0xef, 0xbb, 0xbf]), "bom-empty");
  const bad = core.encodeUtf8(123);
  assert(bad && bad.ok === false && bad.error && typeof bad.error.message === "string", "non-string must be rejected");
  const loneHigh = core.encodeUtf8("a\ud800b");
  assert(loneHigh && loneHigh.ok === false && loneHigh.error, "unpaired high surrogate must be rejected");
  assert(loneHigh.error.offset === 1, `unpaired high surrogate offset ${loneHigh.error.offset} != 1`);
  const loneLow = core.encodeUtf8("\udc00");
  assert(loneLow && loneLow.ok === false && loneLow.error && loneLow.error.offset === 0, "unpaired low surrogate must be rejected at offset 0");
  const coreSrc = (await read("workbenches/structured/structured-core.js")).toString();
  assert(!/\bdocument\s*[.[]|\bwindow\s*[.[]|\bglobalThis\b/.test(coreSrc), "structured-core.js must not touch the DOM");
  assert(!/\bimport\b|\brequire\s*\(/.test(coreSrc), "structured-core.js must not import anything");
  for (const name of ["parseJson", "parseXml", "parseHtml", "detectFormat", "parseDocument", "encodeUtf8"]) {
    assert(new RegExp(`export function ${name}\\s*\\(`).test(coreSrc), `structured-core.js must export ${name}`);
  }
  return { cases: 11, unpairedSurrogateRejected: true };
});

// ---------- static wiring and manifest binding ----------
await run("SEL-STATIC-01", "Page, adapter, shell, manifest, package, and README wiring", "US-004, US-005, US-007", async () => {
  sourceBytes = await read("workbenches/structured/index.html");
  adapterBytes = await read("adapters/structured/structured-workbench-adapter.js");
  manifest = JSON.parse((await read("adapters/structured/workbench-derivation.json")).toString());
  const html = sourceBytes.toString("utf8");
  const ui = (await read("workbenches/structured/structured-ui.js")).toString();
  const coreSrc = (await read("workbenches/structured/structured-core.js")).toString();
  const requiredIds = ["st-file", "st-input", "st-load-text", "st-source", "st-locate-source", "st-edit",
    "st-apply-edit", "st-error", "st-status", "st-summary", "st-tree", "st-tree-find", "st-tree-find-status",
    "st-inspector", "st-path", "st-copy-path", "st-name", "st-type", "st-value", "st-meta", "st-variables",
    "st-var-filter", "st-var-type", "st-format"];
  for (const id of requiredIds) {
    const count = (html.match(new RegExp(`id="${id}"`, "g")) || []).length;
    assert(count === 1, `page id ${id} appears ${count} times`);
  }
  assert(/<pre[^>]*id="st-source"/.test(html) && !/<textarea[^>]*id="st-source"/.test(html), "st-source must stay a <pre>");
  assert(/<textarea[^>]*id="st-edit"/.test(html), "st-edit must be a textarea");
  assert(/<button[^>]*id="st-apply-edit"/.test(html), "st-apply-edit must be a button");
  const combined = ui + "\n" + coreSrc + "\n" + html;
  assert(!/\beval\s*\(/.test(combined), "eval is forbidden");
  assert(!/\bnew\s+Function\s*\(/.test(combined), "new Function is forbidden");
  assert(!/innerHTML|insertAdjacentHTML|document\.write|outerHTML\s*=/.test(combined), "HTML injection API is forbidden");
  assert(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(combined), "storage is forbidden");
  assert(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/.test(combined), "network access is forbidden");
  const withoutNamespaces = combined.replace(/["']http:\/\/www\.w3\.org\/[^"']*["']/g, '""');
  assert(!/https?:\/\//.test(withoutNamespaces), "remote URL is forbidden");
  assert(/window\.structuredStudio\s*=/.test(ui), "automation surface missing");
  for (const name of ["applyEdit", "saveBytes", "markSaved", "newDocument"]) {
    assert(new RegExp(`\\b${name}\\b`).test(ui), `structured-ui.js is missing ${name}`);
  }
  const adapter = adapterBytes.toString("utf8");
  assert(adapter.includes("unified-studio-structured-workbench-v1"), "adapter channel missing");
  for (const need of ["studio:save-request", "studio:saveas-request", "saveBytes", "markSaved", "newDocument"]) {
    assert(adapter.includes(need), `adapter is missing ${need}`);
  }
  assert(!/\/api\//.test(adapter), "adapter source mentions an API route");
  assert(!/\bfetch\s*\(/.test(adapter), "adapter source calls fetch");
  assert(!/sessionToken|X-Studio-Session/.test(adapter), "adapter source mentions the session token");
  assert(adapter.includes("127\\.0\\.0\\.1"), "adapter does not validate the loopback suite origin");
  const shell = (await read("launcher/index.html")).toString();
  const shellIds = ["sst-path", "sst-load", "sst-open", "sst-new", "sst-save", "sst-save-as", "sst-standalone",
    "sst-status", "sst-dirty", "sst-frame-host"];
  for (const id of shellIds) {
    const count = (shell.match(new RegExp(`id="${id}"`, "g")) || []).length;
    assert(count === 1, `shell id ${id} appears ${count} times`);
  }
  assert(!/Structured workbench \(read-only\)/.test(shell), "shell heading still says read-only");
  assert(/only after the service confirms/i.test(shell), "shell does not state saves wait for service confirmation");
  assert(/never executed or rendered/i.test(shell), "shell does not state markup is never executed or rendered");
  const appJs = (await read("launcher/app.js")).toString();
  assert(/app:\s*"structured"/.test(appJs), "WORKBENCHES has no structured entry");
  assert(!appJs.includes("readOnly: true"), "app.js still marks a workbench readOnly");
  for (const needle of ['"structured"', "/structured-workbench.html", "structured.html", "unified-studio-structured-workbench-v1", 'prefix: "sst"', 'stateKey: "format"']) {
    assert(appJs.includes(needle), `app.js is missing ${needle}`);
  }
  for (const channel of ["unified-studio-notepad-workbench-v1", "unified-studio-markdown-workbench-v1", "unified-studio-notebook-workbench-v1", "unified-studio-csv-workbench-v1"]) {
    assert(appJs.includes(channel), `existing channel changed: ${channel}`);
  }
  const pkg = (await read("scripts/package-mg3.mjs")).toString();
  for (const p of ["adapters/structured/structured-workbench-adapter.js", "adapters/structured/derive.mjs",
    "adapters/structured/workbench-derivation.json", "workbenches/structured/index.html",
    "workbenches/structured/structured-ui.js", "workbenches/structured/structured-core.js"]) {
    assert(pkg.includes(p), `package allowlist omits ${p}`);
  }
  const readme = (await read("README.md")).toString();
  assert(/Structured/.test(readme) && /Save As/.test(readme), "README does not document Structured persistence");
  // Manifest binding and independent derivation.
  const derive = await import(pathToFileURL(path.join(root, "adapters/structured/derive.mjs")).href);
  const anchor = '<script type="module" src="./structured-ui.js"></script>';
  const insertIndex = sourceBytes.toString("utf8").indexOf(anchor);
  assert(insertIndex > 0 && sourceBytes.toString("utf8").split(anchor).length === 2, "anchor missing or duplicated");
  const inserted = Buffer.from(manifest.insertedLine + "\n");
  derivedBytes = Buffer.concat([sourceBytes.subarray(0, insertIndex), inserted, sourceBytes.subarray(insertIndex)]);
  assert(manifest.sourceFile === "workbenches/structured/index.html", `manifest sourceFile ${manifest.sourceFile}`);
  assert(manifest.insertIndex === insertIndex, `manifest insertIndex ${manifest.insertIndex} != ${insertIndex}`);
  assert(manifest.sourceBytes === sourceBytes.length && manifest.sourceSha256 === sha(sourceBytes), "manifest source binding mismatch");
  assert(manifest.adapterSha256 === sha(adapterBytes), `manifest adapterSha256 mismatch: ${manifest.adapterSha256}`);
  assert(manifest.derivedBytes === derivedBytes.length && manifest.derivedSha256 === sha(derivedBytes), "manifest derived binding mismatch");
  const fromModule = derive.deriveStructuredWorkbench(sourceBytes, manifest.insertedLine);
  assert(Buffer.from(fromModule.bytes).equals(derivedBytes), "derive.mjs output differs from independent derivation");
  return { pageIds: requiredIds.length, shellIds: shellIds.length, packageStructuredInputs: 6, manifestBound: true };
});

// ---------- live browser stage ----------
const fixtures = {
  "data.json": Buffer.from('{"a": [1, {"b": "x"}]}\n', "utf8"),
  "bom.json": Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{"bom":true}\r\n', "utf8")]),
  "data.xml": Buffer.from('<?xml version="1.0"?><r a="1"><c>t</c></r>\n', "utf8"),
  "page.html": Buffer.from('<!DOCTYPE html><html><body><h1 id="t">Hi</h1></body></html>\n', "utf8"),
};
const resetWorkspace = async (ws) => {
  for (const entry of await readdir(ws)) await rm(path.join(ws, entry), { recursive: true, force: true });
  for (const [name, bytes] of Object.entries(fixtures)) await writeFile(path.join(ws, name), bytes);
};

let live = { status: "unrun", reason: "browser battery not requested" };
if (opt.browser) {
  const allResults = { engines: {} };
  let activeEngine = null, activeStage = "setup";
  let browser = null, child = null, lines = null, baseDir = null;
  try {
    if (!opt["playwright-module"]) throw Error("--browser requires --playwright-module");
    const pw = await import(pathToFileURL(path.resolve(opt["playwright-module"])).href);
    baseDir = await mkdtemp(path.join(tmpdir(), "structured-editing-"));
    const ws = path.join(baseDir, "workspace");
    await mkdir(ws, { recursive: true });
    await resetWorkspace(ws);
    child = spawn(process.execPath, [path.join(root, "launcher/main.ts"), "--peer-root", peerRoot, "--workspace", ws, "--close-on-stdin-end"],
      { cwd: root, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    lines = createInterface({ input: child.stdout });
    let stderr = "";
    child.stderr.on("data", (b) => { if (stderr.length < 5000) stderr += b.toString(); });
    const exited = new Promise((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
    const ready = await Promise.race([
      new Promise((resolve, reject) => { lines.once("line", resolve); child.once("error", reject); }),
      delay(30000).then(() => { throw Error("launcher readiness timeout " + stderr); }),
      exited.then((x) => { throw Error(`launcher exited ${JSON.stringify(x)} ${stderr}`); }),
    ]);
    const app = JSON.parse(ready);

    for (const [ename, engine] of [["chromium", pw.chromium], ["firefox", pw.firefox]]) {
      activeEngine = ename;
      await resetWorkspace(ws);
      browser = await engine.launch({ headless: true, timeout: 60000 });
      const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block" });
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      page.setDefaultNavigationTimeout(30000);
      const downloads = [];
      page.on("download", async (d) => { const p = await d.path().catch(() => null); downloads.push(p ? await readFile(p) : null); });
      const reqs = [];
      page.on("request", (r) => { if (r.url().startsWith(app.peerOrigin)) reqs.push({ url: r.url(), headers: r.headers() }); });
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
      const outcomes = {};
      const assertions = [];
      const check = (eng, name, ok, detail) => {
        assertions.push({ name, ok: Boolean(ok), detail });
        if (!ok) throw new Error(`${eng}: ${name}${detail !== undefined ? ": " + JSON.stringify(detail) : ""}`);
      };
      const byteArray = async (p) => Buffer.from(await p.evaluate(() => {
        const r = window.structuredStudio.saveBytes();
        return r && r.ok ? Array.from(r.bytes) : null;
      }));
      const hashes = async () => Object.fromEntries(await Promise.all(Object.keys(fixtures).map(async (n) => [n, sha(await readFile(path.join(ws, n)))])));

      // --- standalone page: encoder round-trip, apply/edit/dirty/error, inert ---
      activeStage = "standalone";
      const standalone = await context.newPage();
      standalone.setDefaultTimeout(20000);
      standalone.on("pageerror", (e) => errors.push("standalone: " + String(e).slice(0, 300)));
      const standaloneRequests = [];
      standalone.on("request", (r) => standaloneRequests.push(r.url()));
      await standalone.goto(app.peerOrigin + "/structured.html", { waitUntil: "load", timeout: 30000 });
      await standalone.waitForFunction(() => window.structuredStudio && typeof window.structuredStudio.applyEdit === "function" &&
        typeof window.structuredStudio.saveBytes === "function" && typeof window.structuredStudio.markSaved === "function" &&
        typeof window.structuredStudio.newDocument === "function", null, { timeout: 15000 });
      const stState = () => standalone.evaluate(() => window.structuredStudio.getState());
      await standalone.locator("#st-file").setInputFiles({ name: "bom.json", mimeType: "application/json", buffer: fixtures["bom.json"] });
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.format === "json" && s.nodeCount === 2; }, null, { timeout: 15000 });
      let s = await stState();
      check(ename, "BOM+CRLF file loads clean and exact", s.source === '{"bom":true}\r\n' && s.hadBom === true && s.dirty === false, s);
      let bytes = await byteArray(standalone);
      check(ename, "saveBytes reproduces BOM+CRLF bytes exactly", bytes.equals(fixtures["bom.json"]), { bytes: bytes.toString("hex") });

      await standalone.locator("#st-file").setInputFiles({ name: "data.json", mimeType: "application/json", buffer: fixtures["data.json"] });
      await standalone.waitForFunction(() => { const x = window.structuredStudio.getState(); return x.loaded && x.format === "json" && x.nodeCount === 5; }, null, { timeout: 15000 });
      const initialEditor = await standalone.locator("#st-edit").inputValue();
      check(ename, "load mirrors source into the editor", initialEditor === fixtures["data.json"].toString("utf8"), initialEditor);
      const editedJson = '{"a": 2}\n';
      await standalone.locator("#st-edit").fill(editedJson);
      await standalone.locator("#st-apply-edit").click();
      await standalone.waitForFunction((t) => { const x = window.structuredStudio.getState(); return x.source === t && x.dirty === true; }, editedJson, { timeout: 15000 });
      s = await stState();
      const srcText = await standalone.locator("#st-source").evaluate((el) => el.textContent);
      check(ename, "UI Apply adopts edited JSON and marks dirty", s.format === "json" && s.nodeCount === 2 && s.rootKind === "object" && s.dirty === true && srcText === editedJson, { state: s, srcText });
      bytes = await byteArray(standalone);
      check(ename, "saveBytes reflects the adopted edit", bytes.equals(Buffer.from(editedJson, "utf8")), bytes.toString("hex"));
      await standalone.evaluate(() => window.structuredStudio.markSaved());
      s = await stState();
      check(ename, "markSaved clears dirty", s.dirty === false, s);

      const badJson = '{"a": }\n';
      await standalone.locator("#st-edit").fill(badJson);
      await standalone.locator("#st-apply-edit").click();
      await standalone.waitForFunction(() => document.querySelector("#st-status")?.textContent === "Edit failed; the previous document is unchanged.", null, { timeout: 15000 });
      s = await stState();
      const errText = await standalone.locator("#st-error").textContent();
      const prevSource = await standalone.locator("#st-source").evaluate((el) => el.textContent);
      check(ename, "invalid apply keeps previous document and shows positioned error",
        s.source === editedJson && s.dirty === false && prevSource === editedJson && /^line \d+, column \d+: /.test(errText) &&
        (await standalone.locator("#st-edit").inputValue()) === badJson, { state: s, errText, prevSource });
      const crlfEdit = await standalone.evaluate(() => {
        const r = window.structuredStudio.applyEdit('{"a": 2}\r\n');
        const st = window.structuredStudio.getState();
        const sb = window.structuredStudio.saveBytes();
        return { ok: r && r.ok, dirty: st.dirty, bytes: sb && sb.ok ? Array.from(sb.bytes) : null };
      });
      check(ename, "automation applyEdit preserves CRLF and marks dirty",
        crlfEdit.ok === true && crlfEdit.dirty === true && Buffer.from(crlfEdit.bytes || []).equals(Buffer.from('{"a": 2}\r\n', "utf8")), crlfEdit);
      await standalone.evaluate(() => window.structuredStudio.markSaved());

      await standalone.locator("#st-format").selectOption("html");
      await standalone.locator("#st-file").setInputFiles({ name: "page.html", mimeType: "text/html", buffer: fixtures["page.html"] });
      await standalone.waitForFunction(() => { const x = window.structuredStudio.getState(); return x.loaded && x.format === "html"; }, null, { timeout: 15000 });
      const inertHtml = '<!DOCTYPE html><html><body><script>window.pwned=1</script><img src="never-load"></body></html>\n';
      await standalone.locator("#st-edit").fill(inertHtml);
      await standalone.locator("#st-apply-edit").click();
      await standalone.waitForFunction((t) => { const x = window.structuredStudio.getState(); return x.source === t && x.dirty === true; }, inertHtml, { timeout: 15000 });
      const inertCheck = await standalone.evaluate(() => ({
        pwned: window.pwned,
        created: [...document.querySelectorAll("#st-tree,#st-source,#st-inspector,#st-variables")].flatMap((p) => [...p.querySelectorAll("script,img")].map((e) => e.tagName)),
      }));
      s = await stState();
      bytes = await byteArray(standalone);
      check(ename, "edited HTML stays inert and saves exact text",
        inertCheck.pwned === undefined && inertCheck.created.length === 0 && s.format === "html" &&
        bytes.equals(Buffer.from(inertHtml, "utf8")) && !standaloneRequests.some((u) => u.includes("never-load")),
        { inertCheck, format: s.format, matched: bytes.equals(Buffer.from(inertHtml, "utf8")) });
      await standalone.evaluate(() => window.structuredStudio.markSaved());

      await standalone.locator("#st-format").selectOption("xml");
      await standalone.locator("#st-file").setInputFiles({ name: "data.xml", mimeType: "application/xml", buffer: fixtures["data.xml"] });
      await standalone.waitForFunction(() => { const x = window.structuredStudio.getState(); return x.loaded && x.format === "xml"; }, null, { timeout: 15000 });
      const editedXml = '<r a="2"><c>u</c></r>\n';
      await standalone.locator("#st-edit").fill(editedXml);
      await standalone.locator("#st-apply-edit").click();
      await standalone.waitForFunction((t) => { const x = window.structuredStudio.getState(); return x.source === t && x.dirty === true; }, editedXml, { timeout: 15000 });
      s = await stState();
      bytes = await byteArray(standalone);
      check(ename, "XML edit applies and saves exact text", s.format === "xml" && bytes.equals(Buffer.from(editedXml, "utf8")), { format: s.format, source: s.source });

      const templates = await standalone.evaluate(() => {
        const select = document.querySelector("#st-format");
        select.value = "auto";
        const r1 = window.structuredStudio.newDocument("made.xml");
        const s1 = window.structuredStudio.getState();
        const r2 = window.structuredStudio.newDocument("made.html");
        const s2 = window.structuredStudio.getState();
        const r3 = window.structuredStudio.newDocument("made.unknown");
        const s3 = window.structuredStudio.getState();
        return {
          xml: { ok: r1 && r1.ok, format: s1.format, source: s1.source, dirty: s1.dirty },
          html: { ok: r2 && r2.ok, format: s2.format, source: s2.source, dirty: s2.dirty },
          unknown: { ok: r3 && r3.ok, format: s3.format, source: s3.source, hasMessage: Boolean(r3 && r3.error && r3.error.message) },
        };
      });
      check(ename, "newDocument selects extension templates and rejects unknown paths",
        templates.xml.ok && templates.xml.format === "xml" && templates.xml.source === '<?xml version="1.0"?>\n<root></root>\n' && templates.xml.dirty === false &&
        templates.html.ok && templates.html.format === "html" && templates.html.source === '<!DOCTYPE html>\n<html></html>\n' && templates.html.dirty === false &&
        templates.unknown.ok === false && templates.unknown.format === "html" && templates.unknown.hasMessage,
        templates);
      await standalone.close();
      outcomes.standalone = { jsonDirtyCycle: true, bomCrlfExact: true, invalidKeptPrevious: true, inertHtml: true, xmlEdit: true, templates: true };

      // --- shell: open/edit without save writes nothing ---
      await page.goto(app.origin, { waitUntil: "domcontentloaded" });
      const attach = async () => {
        await page.locator("#sst-load").click();
        await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").includes("Workbench connected"), null, { timeout: 25000 });
      };
      const frame = () => {
        const f = page.frames().find((x) => x.url().startsWith(app.peerOrigin + "/structured-workbench.html"));
        if (!f) throw Error(`${ename}: Structured workbench frame not found`);
        return f;
      };
      const frameState = () => frame().evaluate(() => window.structuredStudio.getState());
      const dirtyLine = () => page.locator("#sst-dirty").textContent();
      const open = async (name, expectedFormat, expectedNodes) => {
        await page.locator("#sst-path").fill(name);
        await page.locator("#sst-open").click();
        await page.waitForFunction((n) => (document.querySelector("#sst-dirty")?.textContent || "").includes(`"${n}"`), name, { timeout: 15000 });
        const deadline = Date.now() + 15000;
        let st = null;
        while (Date.now() < deadline) {
          try { st = await frameState(); } catch { st = null; }
          if (st && st.format === expectedFormat && st.loaded && (expectedNodes === undefined || st.nodeCount === expectedNodes)) return st;
          await delay(100);
        }
        throw Error(`${ename} open ${name}: expected ${expectedFormat}/${expectedNodes}, observed ${JSON.stringify(st)}`);
      };
      const waitStatusPrefix = async (prefix) => {
        await page.waitForFunction((p) => (document.querySelector("#sst-status")?.textContent || "").startsWith(p), prefix, { timeout: 15000 });
        return page.locator("#sst-status").textContent();
      };
      const waitStatusExact = async (exact) => {
        await page.waitForFunction((x) => document.querySelector("#sst-status")?.textContent === x, exact, { timeout: 15000 });
        return page.locator("#sst-status").textContent();
      };
      const waitDirty = async (pred, arg) => {
        await page.waitForFunction((p) => (document.querySelector("#sst-dirty")?.textContent || "").includes(p), pred, { timeout: 15000 });
        return dirtyLine();
      };
      await attach();
      for (const present of ["#sst-open", "#sst-new", "#sst-save", "#sst-save-as"]) {
        check(ename, `shell control ${present} is enabled after welcome`, !(await page.locator(present).isDisabled()), present);
      }

      activeStage = "nowrite";
      let sShell = await open("data.json", "json", 5);
      const beforeNoWrite = await hashes();
      const editedShellJson = '{"a": [1, 2]}\n';
      await frame().locator("#st-edit").fill(editedShellJson);
      await frame().locator("#st-apply-edit").click();
      await frame().waitForFunction((t) => { const x = window.structuredStudio.getState(); return x.source === t && x.dirty === true; }, editedShellJson, { timeout: 15000 });
      const dirtyAfterEdit = await waitDirty("DIRTY");
      const afterNoWrite = await hashes();
      check(ename, "edit without Save leaves workspace untouched and no download",
        eq(beforeNoWrite, afterNoWrite) && downloads.length === 0 && dirtyAfterEdit.includes("DIRTY"),
        { beforeNoWrite, afterNoWrite, downloads: downloads.length, dirtyAfterEdit });
      const sourceViewEdited = await frame().locator("#st-source").evaluate((el) => el.textContent);
      check(ename, "source view shows the applied edit", sourceViewEdited === editedShellJson, sourceViewEdited);
      outcomes.nowrite = { workspaceUnchanged: true, zeroDownloads: true, dirtyShown: true };

      activeStage = "save";
      await page.locator("#sst-save").click();
      const savedStatus = await waitStatusPrefix("Saved data.json:");
      await waitDirty("clean");
      const dataDisk = await readFile(path.join(ws, "data.json"), "utf8");
      check(ename, "Save writes exact edited JSON bytes through the service",
        dataDisk === editedShellJson && savedStatus.startsWith("Saved data.json:") && !(await frameState()).dirty,
        { dataDisk, savedStatus });
      sShell = await open("bom.json", "json", 2);
      check(ename, "BOM+CRLF fixture opens clean with BOM flag", sShell.hadBom === true && sShell.dirty === false && sShell.source === '{"bom":true}\r\n', sShell);
      const bomEdited = '{"bom":true,"n":1}\r\n';
      await frame().evaluate((t) => window.structuredStudio.applyEdit(t), bomEdited);
      await waitDirty("DIRTY");
      await page.locator("#sst-save").click();
      await waitStatusPrefix("Saved bom.json:");
      await waitDirty("clean");
      const bomDisk = await readFile(path.join(ws, "bom.json"));
      check(ename, "Save preserves BOM and CRLF bytes exactly",
        bomDisk.equals(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(bomEdited, "utf8")])), { hex: bomDisk.toString("hex") });
      const formatLine = await dirtyLine();
      check(ename, "dirty line reports clean json format", /"bom\.json"/.test(formatLine) && /format: json/.test(formatLine) && /clean/.test(formatLine), formatLine);
      outcomes.save = { savedJsonExact: true, savedBomCrlfExact: true, cleanReported: true };

      activeStage = "saveas";
      await open("data.json", "json", 4);
      const saveAsText = '{"a": 3}\n';
      await frame().locator("#st-edit").fill(saveAsText);
      await frame().locator("#st-apply-edit").click();
      await frame().waitForFunction((t) => { const x = window.structuredStudio.getState(); return x.source === t && x.dirty === true; }, saveAsText, { timeout: 15000 });
      await page.locator("#sst-path").fill("copy.json");
      await page.locator("#sst-save-as").click();
      await waitStatusPrefix("Saved copy.json:");
      await waitDirty("clean");
      const copyDisk = await readFile(path.join(ws, "copy.json"), "utf8");
      const dataAfterSaveAs = await readFile(path.join(ws, "data.json"), "utf8");
      const saveAsLine = await dirtyLine();
      check(ename, "Save As writes the new target, leaves original, updates tab",
        copyDisk === saveAsText && dataAfterSaveAs === editedShellJson && /"copy\.json"/.test(saveAsLine) && /clean/.test(saveAsLine),
        { copyDisk, dataAfterSaveAs, saveAsLine });
      outcomes.saveas = { copyExact: true, originalUnchanged: true, tabUpdated: true };

      activeStage = "new";
      await page.locator("#sst-path").fill("fresh.json");
      await page.locator("#sst-new").click();
      await frame().waitForFunction(() => { const x = window.structuredStudio.getState(); return x.loaded && x.format === "json" && x.source === "{}\n" && x.dirty === false; }, null, { timeout: 15000 });
      await waitDirty('"fresh.json"');
      await frame().locator("#st-edit").fill('{"fresh":true}\n');
      await frame().locator("#st-apply-edit").click();
      await frame().waitForFunction(() => { const x = window.structuredStudio.getState(); return x.source === '{"fresh":true}\n' && x.dirty === true; }, null, { timeout: 15000 });
      await page.locator("#sst-save").click();
      await waitStatusPrefix("Saved fresh.json:");
      const freshDisk = await readFile(path.join(ws, "fresh.json"), "utf8");
      check(ename, "New creates clean template and Save writes edited bytes", freshDisk === '{"fresh":true}\n', freshDisk);
      await page.locator("#sst-new").click();
      await frame().waitForFunction(() => { const x = window.structuredStudio.getState(); return x.loaded && x.source === "{}\n"; }, null, { timeout: 15000 });
      await page.locator("#sst-save").click();
      const conflictStatus = await waitStatusPrefix("Save rejected for fresh.json:");
      const freshAfterConflict = await readFile(path.join(ws, "fresh.json"), "utf8");
      check(ename, "create-only conflict is rejected without changing the target",
        freshAfterConflict === '{"fresh":true}\n' && !/Saved fresh\.json/.test(conflictStatus), { freshAfterConflict, conflictStatus });
      outcomes.new = { templateCreated: true, saved: true, conflictRejected: true };

      activeStage = "invalid";
      await open("data.xml", "xml", 6);
      const originalXml = fixtures["data.xml"].toString("utf8");
      await frame().locator("#st-edit").fill('<r><c></r>\n');
      await frame().locator("#st-apply-edit").click();
      await frame().waitForFunction(() => document.querySelector("#st-status")?.textContent === "Edit failed; the previous document is unchanged.", null, { timeout: 15000 });
      const invalidState = await frameState();
      const invalidErr = await frame().locator("#st-error").textContent();
      const invalidSourceView = await frame().locator("#st-source").evaluate((el) => el.textContent);
      check(ename, "invalid XML edit keeps previous document and shows positioned error",
        invalidState.source === originalXml && invalidState.dirty === false && invalidState.format === "xml" &&
        invalidSourceView === originalXml && /^line \d+, column \d+: /.test(invalidErr),
        { invalidState, invalidErr });
      await page.locator("#sst-save").click();
      await waitStatusPrefix("Saved data.xml:");
      const xmlDisk = await readFile(path.join(ws, "data.xml"), "utf8");
      check(ename, "Save after failed edit writes the previous valid source unchanged", xmlDisk === originalXml, xmlDisk);
      outcomes.invalid = { previousKept: true, positionedError: true, saveValidPrevious: true };

      activeStage = "inert";
      await open("page.html", "html");
      const pageRequestsBefore = reqs.length;
      const inertShellHtml = '<!DOCTYPE html><html><body><script>window.pwned=1</script><img src="never-load"></body></html>\n';
      await frame().locator("#st-edit").fill(inertShellHtml);
      await frame().locator("#st-apply-edit").click();
      await frame().waitForFunction((t) => { const x = window.structuredStudio.getState(); return x.source === t && x.dirty === true; }, inertShellHtml, { timeout: 15000 });
      const inertShellCheck = await frame().evaluate(() => ({
        pwned: window.pwned,
        created: [...document.querySelectorAll("#st-tree,#st-source,#st-inspector,#st-variables")].flatMap((p) => [...p.querySelectorAll("script,img")].map((e) => e.tagName)),
      }));
      check(ename, "edited HTML in the launcher frame stays inert",
        inertShellCheck.pwned === undefined && inertShellCheck.created.length === 0 &&
        !reqs.slice(pageRequestsBefore).some((r) => r.url.includes("never-load")), inertShellCheck);
      await page.locator("#sst-save").click();
      await waitStatusPrefix("Saved page.html:");
      const pageDisk = await readFile(path.join(ws, "page.html"), "utf8");
      check(ename, "saved HTML source matches the edited text exactly", pageDisk === inertShellHtml, pageDisk);
      outcomes.inert = { inert: true, savedExact: true };

      activeStage = "origin";
      const session = await page.evaluate(() => fetch("/session.json").then((r) => r.json()));
      const peerFrame = frame();
      const apiAttempts = await peerFrame.evaluate(async ({ suite, token }) => {
        const base = { schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace", relativePath: "data.json" };
        const result = {};
        for (const [route, method, body] of [
          ["/api/v1/read", "POST", base],
          ["/api/v1/save", "POST", { workspace: base, document: { schemaVersion: 1, kind: "document", id: "x", revision: 1, dirty: true, format: "json", source: { kind: "text", text: "{}", encoding: "utf-8", lineEndings: "none" } } }],
          ["/session.json", "GET", null],
        ]) {
          try {
            const r = await fetch(suite + route, { method, headers: method === "POST" ? { "Content-Type": "application/json", "X-Studio-Session": token } : {}, body: body ? JSON.stringify(body) : undefined });
            result[route] = { status: r.status };
          } catch (e) { result[route] = { rejected: true, error: String(e).slice(0, 140) }; }
        }
        return result;
      }, { suite: app.origin, token: session.sessionToken });
      for (const [route, x] of Object.entries(apiAttempts)) assert(x.rejected || x.status >= 400, `${ename}: peer frame reach ${route}: ${JSON.stringify(x)}`);
      const tokenLeaks = await peerFrame.evaluate((token) => {
        const dump = (s) => Array.from({ length: s.length }, (_, i) => [s.key(i), s.getItem(s.key(i))]);
        return {
          dom: document.documentElement.outerHTML.includes(token),
          local: JSON.stringify(dump(localStorage)).includes(token),
          session: JSON.stringify(dump(sessionStorage)).includes(token),
          cookie: document.cookie.includes(token),
        };
      }, session.sessionToken);
      assert(!Object.values(tokenLeaks).some(Boolean), `${ename}: token visible in peer state ${JSON.stringify(tokenLeaks)}`);
      assert(!reqs.some((r) => JSON.stringify(r.headers).includes(session.sessionToken)), `${ename}: token leaked in peer request headers`);
      const peerSession = await page.request.get(app.peerOrigin + "/session.json");
      assert(peerSession.status() >= 400, `${ename}: peer origin exposes /session.json (${peerSession.status()})`);
      const peerApi = {};
      for (const route of ["/api/v1/read", "/api/v1/save"]) {
        const r = await page.request.post(app.peerOrigin + route, { headers: { "X-Studio-Session": session.sessionToken, "Content-Type": "application/json" }, data: "{}" });
        peerApi[route] = r.status();
        assert(r.status() >= 400, `${ename}: peer route ${route} exists (${r.status()})`);
      }
      const unknownPeer = await page.request.get(app.peerOrigin + "/no-such-asset.js");
      assert(unknownPeer.status() === 404, `${ename}: unknown peer asset status ${unknownPeer.status()}`);
      const beforeForeign = await page.locator("#sst-status").textContent();
      const foreignServer = createServer((_request, response) => {
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        response.end(`<script>parent.postMessage({channel:"unified-studio-structured-workbench-v1",type:"studio:hello"},"*");parent.postMessage({channel:"unified-studio-structured-workbench-v1",type:"studio:state",tabName:"forged",dirty:false,format:"forged"},"*");</script>`);
      });
      await new Promise((resolve, reject) => { foreignServer.once("error", reject); foreignServer.listen(0, "127.0.0.1", resolve); });
      const foreignUrl = `http://127.0.0.1:${foreignServer.address().port}/foreign.html`;
      const foreignAttached = page.waitForEvent("frameattached");
      let foreignOrigin;
      try {
        await page.evaluate((url) => { const i = document.createElement("iframe"); i.id = "foreign-peer-frame"; i.src = url; document.body.appendChild(i); }, foreignUrl);
        const f = await foreignAttached;
        await f.waitForLoadState("load", { timeout: 15000 });
        foreignOrigin = await f.evaluate(() => location.origin);
        assert(foreignOrigin !== app.peerOrigin && foreignOrigin !== app.origin, `${ename}: foreign frame origin not distinct (${foreignOrigin})`);
      } finally { await new Promise((resolve) => foreignServer.close(resolve)); }
      await page.waitForTimeout(300);
      assert((await page.locator("#sst-status").textContent()) === beforeForeign, `${ename}: foreign postMessage changed suite status`);
      outcomes.origin = { apiAttempts, peerApi, tokenLeaks, peerSessionStatus: peerSession.status(), foreignOrigin, foreignMessageIgnored: true };

      activeStage = "fallback";
      const fbCtx = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block" });
      const fb = await fbCtx.newPage();
      fb.setDefaultTimeout(20000);
      const fbErrors = [];
      fb.on("pageerror", (e) => fbErrors.push(String(e).slice(0, 300)));
      await fb.route("**/structured-workbench-adapter.js", (r) => r.abort());
      await fb.goto(app.origin, { waitUntil: "domcontentloaded" });
      await fb.locator("#sst-load").click();
      await fb.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").includes("handshake timed out"), null, { timeout: 20000 });
      const fbStatus = await fb.locator("#sst-status").textContent();
      assert(!fbStatus.includes("Saved "), `${ename}: fallback falsely claimed success`);
      const fbFrame = fb.frames().find((x) => x.url().startsWith(app.peerOrigin + "/structured-workbench.html"));
      assert(fbFrame, `${ename}: fallback frame missing`);
      await fbFrame.locator("#st-input").waitFor({ timeout: 15000 });
      await fbFrame.locator("#st-input").fill('{"k":1}');
      await fbFrame.locator("#st-load-text").click();
      await fbFrame.waitForFunction(() => { const st = window.structuredStudio && window.structuredStudio.getState(); return !!(st && st.loaded && st.nodeCount === 2); }, null, { timeout: 10000 });
      await fbFrame.locator("#st-edit").fill('{"k":2}\n');
      await fbFrame.locator("#st-apply-edit").click();
      await fbFrame.waitForFunction(() => { const st = window.structuredStudio.getState(); return st.source === '{"k":2}\n' && st.dirty === true; }, null, { timeout: 10000 });
      const fbBytes = await fbFrame.evaluate(() => { const r = window.structuredStudio.saveBytes(); return r && r.ok ? Array.from(r.bytes) : null; });
      assert(Buffer.from(fbBytes || []).equals(Buffer.from('{"k":2}\n', "utf8")), `${ename}: fallback frame edit could not produce bytes`);
      const standaloneUrl = await fb.locator("#sst-standalone").getAttribute("href");
      const stand2 = await fbCtx.newPage();
      stand2.setDefaultTimeout(20000);
      await stand2.goto(standaloneUrl, { waitUntil: "load", timeout: 60000 });
      await stand2.waitForFunction(() => window.structuredStudio && typeof window.structuredStudio.loadBytes === "function", null, { timeout: 15000 });
      await stand2.locator("#st-file").setInputFiles({ name: "s.json", mimeType: "application/json", buffer: Buffer.from('{"z":5}\n', "utf8") });
      await stand2.waitForFunction(() => { const st = window.structuredStudio.getState(); return !!(st.loaded && st.nodeCount === 2 && st.format === "json"); }, null, { timeout: 15000 });
      const stand2Bytes = await stand2.evaluate(() => { const r = window.structuredStudio.saveBytes(); return r && r.ok ? Array.from(r.bytes) : null; });
      assert(Buffer.from(stand2Bytes || []).equals(Buffer.from('{"z":5}\n', "utf8")), `${ename}: fallback standalone could not produce bytes`);
      assert(fbErrors.length === 0, `${ename}: fallback page errors ${JSON.stringify(fbErrors)}`);
      outcomes.fallback = { timeout: fbStatus, frameUsableAndEditable: true, noSuccessClaim: true, standaloneLoadsBytes: true, standaloneUrl };
      await fbCtx.close();

      check(ename, "no page errors overall", errors.length === 0, errors);
      outcomes.assertions = assertions;
      outcomes.noPageErrors = true;
      allResults.engines[ename] = outcomes;
      await context.close();
      await browser.close();
      browser = null;
    }
    live = { status: "pass", results: allResults, launcher: { origin: app.origin, peerOrigin: app.peerOrigin } };
  } catch (e) {
    live = { status: "fail", reason: String(e && e.stack || e).slice(0, 2000), failedStage: activeStage, failedEngine: activeEngine, results: allResults };
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (child) { try { child.stdin.end(); } catch {} if (baseDir) await rm(baseDir, { recursive: true, force: true }).catch(() => undefined); }
    if (lines) lines.close();
  }
}

const browserRows = [
  ["SEL-PAGE-01", "Standalone page editing: exact bytes, dirty cycle, errors, inert HTML, templates", "US-004, US-005", "standalone"],
  ["SEL-NOWRITE-01", "Edit without Save leaves workspace untouched and zero downloads", "US-001, US-005", "nowrite"],
  ["SEL-SAVE-01", "Save writes exact edited bytes (JSON and BOM+CRLF) through the service", "US-004, US-007", "save"],
  ["SEL-SAVEAS-01", "Save As writes the new target and leaves the original", "US-004, US-007", "saveas"],
  ["SEL-NEW-01", "New creates template; Save writes; create-only conflict rejected", "US-004, US-007", "new"],
  ["SEL-INVALID-01", "Invalid edits keep the previous document; Save writes valid source", "US-004, US-005", "invalid"],
  ["SEL-INERT-01", "Edited HTML in the launcher stays inert and saves exact text", "US-005", "inert"],
  ["SEL-ORIGIN-01", "Origin separation and token non-disclosure", "US-001", "origin"],
  ["SEL-FALLBACK-01", "Fallback timeout, usable editable frame, working standalone", "US-004", "fallback"],
];
function browserRowStatus(failedHere, engineResults) {
  if (engineResults.length === 0) return "unrun";
  if (failedHere) return "fail";
  if (engineResults.length !== 2 || engineResults.some((v) => !v.detail)) return "unrun";
  return "pass";
}
const zeroControl = browserRowStatus(false, []);
if (zeroControl !== "unrun") throw Error(`zero-engine status control failed: expected unrun, observed ${zeroControl}`);
report.controls = [{ name: "zero-browser-engine row classification", expected: "unrun", observed: zeroControl, passed: true }];

if (!opt.browser) {
  for (const [id, name, req] of browserRows) skip(id, name, req, "browser battery not run (--browser omitted)");
  skip("SEL-BRW-01", "Chromium live behavior", "US-004", "browser battery not run (--browser omitted)");
  skip("SEL-BRW-02", "Firefox live behavior", "US-004", "browser battery not run (--browser omitted)");
} else {
  for (const [id, name, req, key] of browserRows) {
    const values = Object.entries(live.results?.engines || {}).map(([engine, result]) => ({ engine, detail: result[key] }));
    const failedHere = live.status === "fail" && live.failedStage === key;
    const status = browserRowStatus(failedHere, values);
    row(id, name, req, status, status === "pass"
      ? Object.fromEntries(values.map((v) => [v.engine, v.detail]))
      : { reason: values.length === 0 ? (live.reason || "no browser engine produced a result") : failedHere ? live.reason : "required browser assertion not completed in both engines", failedEngine: live.failedEngine, completed: Object.fromEntries(values.filter((v) => v.detail).map((v) => [v.engine, v.detail])) });
  }
  for (const [id, name, key] of [["SEL-BRW-01", "Chromium live behavior", "chromium"], ["SEL-BRW-02", "Firefox live behavior", "firefox"]]) {
    const detail = live.results?.engines?.[key];
    const failedHere = live.status === "fail" && live.failedEngine === key;
    const status = detail ? "pass" : failedHere ? "fail" : "unrun";
    row(id, name, "US-004", status, status === "pass" ? { stages: Object.keys(detail), noPageErrors: detail.noPageErrors === true }
      : { reason: failedHere ? live.reason : (live.reason || "this engine did not complete"), failedStage: failedHere ? live.failedStage : undefined });
  }
}
report.live = live.status === "pass" ? { status: "pass" } : { status: live.status, reason: live.reason, failedStage: live.failedStage, failedEngine: live.failedEngine };

// ---------- package ----------
await run("SEL-PKG-01", "Package build, contents, startup, and tampered-manifest refusal", "US-008", async () => {
  const pkg = path.join(out, "package");
  await rm(pkg, { recursive: true, force: true });
  const built = spawnSync(process.execPath, [path.join(root, "scripts/package-mg3.mjs"), pkg], { cwd: root, encoding: "utf8", timeout: 120000 });
  assert(built.status === 0, `package build failed: ${(built.stderr || built.stdout).slice(-800)}`);
  const entries = [];
  const walk = async (d) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p); else entries.push(path.relative(pkg, p).replaceAll("\\", "/"));
    }
  };
  await walk(pkg);
  for (const p of ["adapters/structured/structured-workbench-adapter.js", "adapters/structured/derive.mjs",
    "adapters/structured/workbench-derivation.json", "workbenches/structured/index.html",
    "workbenches/structured/structured-ui.js", "workbenches/structured/structured-core.js"]) {
    assert(entries.includes(p), `package omits ${p}`);
  }
  const releaseManifest = JSON.parse((await readFile(path.join(pkg, "release-manifest.json"), "utf8")));
  assert(eq(Object.keys(releaseManifest.peers || {}).sort(), ["markdown", "notebook", "notepad"]), `release peers changed: ${JSON.stringify(Object.keys(releaseManifest.peers || {}))}`);
  for (const p of entries) {
    if (p === "release-manifest.json") continue;
    assert(releaseManifest.files[p] === sha(await readFile(path.join(pkg, p))), `release manifest hash mismatch for ${p}`);
  }
  const launch = async (pkgDir, expectStart) => {
    const wsDir = path.join(out, "package-ws");
    if (expectStart) { await rm(wsDir, { recursive: true, force: true }); await mkdir(wsDir, { recursive: true }); }
    const c = spawn(process.execPath, [path.join(pkgDir, "launcher/main.ts"), "--peer-root", peerRoot, "--workspace", wsDir, "--close-on-stdin-end"],
      { cwd: pkgDir, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const l = createInterface({ input: c.stdout });
    let err = "";
    c.stderr.on("data", (b) => { if (err.length < 4000) err += b.toString(); });
    const done = new Promise((resolve) => c.once("close", (code) => resolve(code)));
    try {
      if (!expectStart) {
        const code = await Promise.race([done, delay(20000).then(() => { c.kill(); return "timeout"; })]);
        return { code, stderr: err };
      }
      const line = await Promise.race([
        new Promise((resolve, reject) => { l.once("line", resolve); c.once("error", reject); }),
        delay(30000).then(() => { throw Error(`packaged launcher readiness timeout ${err}`); }),
        done.then((code) => { throw Error(`packaged launcher exited ${code} ${err}`); }),
      ]);
      const ready = JSON.parse(line);
      const served = {};
      for (const [route, expected] of [["/structured.html", sourceBytes], ["/structured-workbench.html", derivedBytes], ["/structured-workbench-adapter.js", adapterBytes]]) {
        const res = await fetch(ready.peerOrigin + route);
        const bytes = Buffer.from(await res.arrayBuffer());
        assert(res.ok && bytes.equals(expected), `packaged ${route} bytes differ: ${res.status} ${bytes.length}/${sha(bytes)}`);
        served[route] = { bytes: bytes.length, sha256: sha(bytes) };
      }
      return { ready, served, stderr: err, close: () => { try { c.stdin.end(); } catch {} return done; } };
    } finally { l.close(); }
  };
  const started = await launch(pkg, true);
  try { assert(started.ready.origin.startsWith("http://127.0.0.1:"), `packaged launcher origin ${started.ready.origin}`); }
  finally { await Promise.race([started.close(), delay(5000)]); }
  const tamperCase = async (dirName, mutate, pattern) => {
    const target = path.join(out, dirName);
    await rm(target, { recursive: true, force: true });
    await cp(pkg, target, { recursive: true });
    const manifestPath = path.join(target, "adapters", "structured", "workbench-derivation.json");
    const copy = JSON.parse(await readFile(manifestPath, "utf8"));
    mutate(copy);
    await writeFile(manifestPath, JSON.stringify(copy, null, 2) + "\n");
    const refused = await launch(target, false);
    assert(refused.code !== 0 && refused.code !== "timeout", `${dirName}: launcher did not abort: exit ${refused.code} ${refused.stderr.slice(-300)}`);
    assert(pattern.test(refused.stderr), `${dirName}: error does not name the field: ${JSON.stringify(refused.stderr.slice(-400))}`);
    return refused.code;
  };
  const derivedExit = await tamperCase("package-tampered-derived", (m) => { m.derivedSha256 = "0".repeat(64); }, /structured.*derivedSha256|derivedSha256.*mismatch/i);
  const lineExit = await tamperCase("package-tampered-line", (m) => { m.insertedLine = '<script src="/other.js"></script>'; }, /insertedLine/i);
  return { files: entries.length, structuredAssets: 6, packagedServed: started.served, derivedExit, lineExit };
});

// ---------- accepted launcher battery regression ----------
const runBattery = async (id, name, script, targetName, reportName, checkCounts, needsPeerRoot) => {
  const target = path.join(out, targetName);
  await rm(target, { recursive: true, force: true });
  const args = [path.join(root, script), target];
  if (needsPeerRoot) args.push("--peer-root", peerRoot);
  if (opt.browser) args.push("--browser", "--playwright-module", path.resolve(opt["playwright-module"]));
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 2400000 });
  let rep;
  try { rep = JSON.parse(await readFile(path.join(target, reportName), "utf8")); }
  catch { throw Error(`${script} produced no report (exit ${r.status}): ${(r.stderr || "").slice(-600)}`); }
  checkCounts(rep, r.status);
  return { summary: rep.summary, reportSha256: sha(await readFile(path.join(target, reportName))) };
};

await run("SEL-REG-01", "Amended launcher battery passes at this head", "US-007", async () => {
  return runBattery("SEL-REG-01", "launcher regression", "scripts/check-structured-launcher.mjs", "reg-launcher", "structured-launcher-report.json", (rep, status) => {
    const c = rep.summary;
    assert(status === 0 && c.fail === 0 && (c.blocked || 0) === 0, `launcher battery failed: ${JSON.stringify(c)}`);
    if (opt.browser) assert(c.pass === 16 && (c.unrun || 0) === 0, `launcher counts unexpected: ${JSON.stringify(c)}`);
    else assert((c.pass || 0) + (c.unrun || 0) === 16, `launcher counts unexpected: ${JSON.stringify(c)}`);
  }, true);
});

// ---------- final self ----------
await run("SEL-SELF-02", "Worktree still clean; battery bytes tracked and unchanged", "US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  assert(status === "", `worktree became dirty during verification:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-editing.mjs"]) === "scripts/check-structured-editing.mjs", "battery is not tracked");
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, batterySha256: sha(await read("scripts/check-structured-editing.mjs")) };
});

// ---------- report ----------
report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
const reportPath = path.join(out, "structured-editing-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(await readFile(reportPath))}`);
process.exit(hasFail ? 1 : 0);
