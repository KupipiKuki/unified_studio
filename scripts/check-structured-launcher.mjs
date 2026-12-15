#!/usr/bin/env node
// Independent battery for the Structured Studio launcher integration
// (US-007 increment 4). Authored by the Architect; the adapter, derivation,
// launcher wiring, and package edits are the coder's. Browser rows run only
// with --browser and a local Playwright module; every row that cannot run is
// recorded unrun rather than inferred.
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
const usage = "node scripts/check-structured-launcher.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser --playwright-module <path>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out || out === root ||
    out.startsWith(root + path.sep) || !opt["peer-root"] || !path.isAbsolute(opt["peer-root"])) {
  console.error(usage);
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const BASE = "aa07063a1f9087f46f2ab81603ddf68143c1574c";
const AUTHORIZED = new Set([
  "adapters/structured/structured-workbench-adapter.js",
  "adapters/structured/derive.mjs",
  "adapters/structured/workbench-derivation.json",
  "launcher/main.ts",
  "launcher/app.js",
  "launcher/index.html",
  "scripts/package-mg3.mjs",
  "scripts/check-structured-launcher.mjs",
  "scripts/check-structured-xml.mjs",
  "opencode.json",
  "scripts/check-structured-html.mjs",
  "scripts/check-csv-launcher.mjs",
  "README.md",
]);
const FROZEN = [
  "workbenches/structured", "scripts/check-structured.mjs", "scripts/fixtures/structured",
  "scripts/fixtures/structured-xml", "scripts/fixtures/structured-html", "workbenches/csv",
  "adapters/csv", "adapters/notepad", "adapters/markdown", "adapters/notebook",
  "contracts", "model", "launcher/transfer.ts", "launcher/exec.ts", "launcher/exec.html", "launcher/exec.js",
  "scripts/check-csv.mjs", "scripts/check-csv-calc.mjs",
  "scripts/check-mg3.mjs", "scripts/check-mg4.mjs", "scripts/check-mg4-markdown.mjs",
  "scripts/check-mg4-notebook.mjs", "scripts/check-mg5.mjs", "scripts/check-mg6.mjs",
  "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs",
];

await mkdir(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));

const report = {
  kind: "Structured Studio launcher integration independent verification battery",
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
  catch (e) { row(id, name, req, "fail", { reason: String(e && e.stack || e).slice(0, 2400) }); }
}
function skip(id, name, req, reason) { row(id, name, req, "unrun", { reason }); }
function assert(cond, message) { if (!cond) throw new Error(message); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

try {
  report.candidate.head = git(["rev-parse", "HEAD"]);
  report.candidate.tree = git(["rev-parse", "HEAD^{tree}"]);
  if (opt["expect-head"]) assert(report.candidate.head === opt["expect-head"], `HEAD ${report.candidate.head} != expected ${opt["expect-head"]}`);
} catch (e) { report.candidate.error = String(e.message || e); }

// ---------- identity, scope, route boundary ----------
await run("SLL-SELF-01", "Frozen identity, clean tree, scope and API route boundary", "US-001, US-005", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean at start:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-launcher.mjs"]) === "scripts/check-structured-launcher.mjs",
    "battery file is not tracked");
  assert(!report.candidate.error, `candidate identity error: ${report.candidate.error}`);
  const main = (await read("launcher/main.ts")).toString();
  const routes = [...new Set([...main.matchAll(/["'](\/api\/v1\/[^"']+)["']/g)].map((m) => m[1]))].sort();
  assert(eq(routes, ["/api/v1/read", "/api/v1/save"]), `main.ts API route literals changed: ${JSON.stringify(routes)}`);
  const changed = git(["diff", "--name-only", `${BASE}..HEAD`]).split(/\r?\n/).filter(Boolean);
  const outside = changed.filter((p) => !AUTHORIZED.has(p) && !p.startsWith("docs/") &&
    !p.startsWith("adapters/structured/"));
  assert(outside.length === 0, `paths outside the authorized set since ${BASE}: ${JSON.stringify(outside)}`);
  const frozenChanged = git(["diff", "--name-only", `${BASE}..HEAD`, "--", ...FROZEN]).split(/\r?\n/).filter(Boolean);
  assert(frozenChanged.length === 0, `frozen paths changed since ${BASE}: ${JSON.stringify(frozenChanged)}`);
  const files = {};
  for (const p of ["adapters/structured/structured-workbench-adapter.js", "adapters/structured/derive.mjs",
    "adapters/structured/workbench-derivation.json", "launcher/main.ts", "launcher/app.js", "launcher/index.html",
    "scripts/package-mg3.mjs", "scripts/check-structured-launcher.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, changedPaths: changed.length, files };
});

// ---------- derivation ----------
let sourceBytes = null, adapterBytes = null, manifest = null, derivedBytes = null;
await run("SLL-DERIVE-01", "Derivation and manifest binding", "US-004", async () => {
  sourceBytes = await read("workbenches/structured/index.html");
  adapterBytes = await read("adapters/structured/structured-workbench-adapter.js");
  manifest = JSON.parse((await read("adapters/structured/workbench-derivation.json")).toString());
  const derive = await import(pathToFileURL(path.join(root, "adapters/structured/derive.mjs")).href);
  for (const name of ["STRUCTURED_WORKBENCH_PATH", "STRUCTURED_WORKBENCH_ADAPTER_PATH", "STRUCTURED_STANDALONE_PATH"]) {
    assert(typeof derive[name] === "string", `derive.mjs must export ${name}`);
  }
  assert(derive.STRUCTURED_WORKBENCH_PATH === "/structured-workbench.html", `WORKBENCH_PATH ${derive.STRUCTURED_WORKBENCH_PATH}`);
  assert(derive.STRUCTURED_WORKBENCH_ADAPTER_PATH === "/structured-workbench-adapter.js", `ADAPTER_PATH ${derive.STRUCTURED_WORKBENCH_ADAPTER_PATH}`);
  assert(derive.STRUCTURED_STANDALONE_PATH === "/structured.html", `STANDALONE_PATH ${derive.STRUCTURED_STANDALONE_PATH}`);
  const anchor = '<script type="module" src="./structured-ui.js"></script>';
  const text = sourceBytes.toString("utf8");
  assert(text.split(anchor).length === 2, "the module script anchor must appear exactly once in the standalone page");
  const insertIndex = text.indexOf(anchor);
  assert(manifest.sourceFile === "workbenches/structured/index.html", `manifest sourceFile ${manifest.sourceFile}`);
  assert(manifest.insertedLine === '<script src="/structured-workbench-adapter.js"></script>', `manifest insertedLine ${JSON.stringify(manifest.insertedLine)}`);
  assert(manifest.insertIndex === insertIndex, `manifest insertIndex ${manifest.insertIndex} != independent ${insertIndex}`);
  const inserted = Buffer.from(manifest.insertedLine + "\n");
  derivedBytes = Buffer.concat([sourceBytes.subarray(0, insertIndex), inserted, sourceBytes.subarray(insertIndex)]);
  assert(manifest.sourceBytes === sourceBytes.length && manifest.sourceSha256 === sha(sourceBytes), "manifest source binding mismatch");
  assert(manifest.adapterSha256 === sha(adapterBytes), `manifest adapterSha256 mismatch: ${manifest.adapterSha256}`);
  assert(manifest.derivedBytes === derivedBytes.length && manifest.derivedSha256 === sha(derivedBytes),
    `manifest derived mismatch: declared ${manifest.derivedBytes}/${manifest.derivedSha256}, independent ${derivedBytes.length}/${sha(derivedBytes)}`);
  const undone = Buffer.concat([derivedBytes.subarray(0, insertIndex), derivedBytes.subarray(insertIndex + inserted.length)]);
  assert(undone.equals(sourceBytes), "removing the inserted line must restore the standalone page byte for byte");
  const fromModule = derive.deriveStructuredWorkbench(sourceBytes, manifest.insertedLine);
  assert(Buffer.from(fromModule.bytes).equals(derivedBytes) && fromModule.insertIndex === insertIndex, "derive.mjs output differs from the independent derivation");
  let threwMissing = false, threwDuplicate = false;
  try { derive.deriveStructuredWorkbench(Buffer.from("<html></html>"), manifest.insertedLine); } catch { threwMissing = true; }
  try { derive.deriveStructuredWorkbench(Buffer.from(anchor + "\n" + anchor), manifest.insertedLine); } catch { threwDuplicate = true; }
  assert(threwMissing, "derive.mjs must throw when the anchor is absent");
  assert(threwDuplicate, "derive.mjs must throw when the anchor is duplicated");
  return {
    insertIndex, insertedBytes: inserted.length, sourceBytes: sourceBytes.length, sourceSha256: sha(sourceBytes),
    adapterSha256: sha(adapterBytes), derivedBytes: derivedBytes.length, derivedSha256: sha(derivedBytes),
    undoRestoresSource: true,
  };
});

// ---------- static shell, adapter, package ----------
await run("SLL-STATIC-01", "Shell, adapter, and package wiring for a read-only workbench", "US-004, US-005", async () => {
  const html = (await read("launcher/index.html")).toString();
  const ids = ["sst-path", "sst-load", "sst-open", "sst-standalone", "sst-status", "sst-dirty", "sst-frame-host"];
  for (const id of ids) {
    const count = (html.match(new RegExp(`id="${id}"`, "g")) || []).length;
    assert(count === 1, `shell id ${id} appears ${count} times`);
  }
  for (const absent of ["sst-save", "sst-new", "sst-save-as"]) {
    assert(!html.includes(`id="${absent}"`), `read-only pane must not have ${absent}`);
  }
  assert(/read[- ]only/i.test(html), "the shell must state that the Structured pane is read-only");
  for (const keep of ["wb-load", "md-load", "nb-load", "csv-load", "tr-run", "exec-run"]) {
    assert(html.includes(`id="${keep}"`), `existing shell id ${keep} is missing`);
  }
  const appJs = (await read("launcher/app.js")).toString();
  assert(/app:\s*"structured"/.test(appJs), "WORKBENCHES has no structured entry");
  for (const needle of ['"structured"', "/structured-workbench.html", "structured.html", "unified-studio-structured-workbench-v1", 'prefix: "sst"', "readOnly: true", 'stateKey: "format"']) {
    assert(appJs.includes(needle), `app.js is missing ${needle}`);
  }
  assert(/cfg\.readOnly/.test(appJs), "createWorkbenchBridge does not honour readOnly");
  assert(appJs.includes("read-only workbench"), "app.js does not refuse save/save-as on a read-only bridge");
  for (const channel of ["unified-studio-notepad-workbench-v1", "unified-studio-markdown-workbench-v1", "unified-studio-notebook-workbench-v1", "unified-studio-csv-workbench-v1"]) {
    assert(appJs.includes(channel), `existing channel changed: ${channel}`);
  }
  const adapter = adapterBytes.toString("utf8");
  assert(adapter.includes("unified-studio-structured-workbench-v1"), "adapter channel missing");
  assert(!/\/api\//.test(adapter), "adapter source mentions an API route");
  assert(!/\bfetch\s*\(/.test(adapter), "adapter source calls fetch");
  assert(!/sessionToken|X-Studio-Session/.test(adapter), "adapter source mentions the session token");
  assert(!/studio:save-request|studio:saveas-request/.test(adapter), "adapter must not carry a save path");
  assert(/127\\\.0\\\.0\\\.1/.test(adapter) || adapter.includes("127\\.0\\.0\\.1"), "adapter does not validate the loopback suite origin");
  const pkg = (await read("scripts/package-mg3.mjs")).toString();
  for (const p of ["adapters/structured/structured-workbench-adapter.js", "adapters/structured/derive.mjs",
    "adapters/structured/workbench-derivation.json", "workbenches/structured/index.html",
    "workbenches/structured/structured-ui.js", "workbenches/structured/structured-core.js"]) {
    assert(pkg.includes(p), `package allowlist omits ${p}`);
  }
  const main = (await read("launcher/main.ts")).toString();
  for (const needle of ["addStructuredWorkbench", "workbenches", "structured", "workbench-derivation.json",
    "STRUCTURED_WORKBENCH_PATH", "STRUCTURED_STANDALONE_PATH", "deriveStructuredWorkbench"]) {
    assert(main.includes(needle), `launcher/main.ts does not reference ${needle}`);
  }
  return { shellIds: ids.length, packageStructuredInputs: 6 };
});

// ---------- live browser stage ----------
const fixtures = {
  "data.json": Buffer.from('{"a": [1, {"b": "x"}]}\n', "utf8"),
  "data.xml": Buffer.from('<?xml version="1.0"?><r a="1"><c>t</c></r>\n', "utf8"),
  "page.html": Buffer.from('<!DOCTYPE html><html><body><h1 id="t">Hi</h1><ul><li>one</li><li>two</li></ul></body></html>\n', "utf8"),
  "frag.html": Buffer.from("<div class=main>f</div>\n", "utf8"),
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
    baseDir = await mkdtemp(path.join(tmpdir(), "structured-launcher-"));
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
      page.on("request", (r) => { if (r.url().startsWith(app.peerOrigin)) reqs.push(r.headers()); });
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
      await page.goto(app.origin, { waitUntil: "domcontentloaded" });
      const outcomes = {};
      const assertions = [];
      const check = (eng, name, ok, detail) => {
        assertions.push({ name, ok: Boolean(ok), detail });
        if (!ok) throw new Error(`${eng}: ${name}${detail !== undefined ? ": " + JSON.stringify(detail) : ""}`);
      };
      const frame = () => {
        const f = page.frames().find((x) => x.url().startsWith(app.peerOrigin + "/structured-workbench.html"));
        if (!f) throw Error(`${ename}: Structured workbench frame not found`);
        return f;
      };
      const frameState = async () => frame().evaluate(() => window.structuredStudio.getState());
      const attach = async () => {
        await page.locator("#sst-load").click();
        await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").includes("Workbench connected"), null, { timeout: 25000 });
      };
      const dirtyLine = () => page.locator("#sst-dirty").textContent();
      const open = async (name, expectedFormat, expectedNodes) => {
        await page.locator("#sst-path").fill(name);
        await page.locator("#sst-open").click();
        await page.waitForFunction((n) => (document.querySelector("#sst-dirty")?.textContent || "").includes(`"${n}"`), name, { timeout: 15000 });
        const deadline = Date.now() + 15000;
        let st = null;
        while (Date.now() < deadline) {
          try { st = await frameState(); } catch { st = null; }
          if (st && st.format === expectedFormat && st.nodeCount === expectedNodes) return st;
          await delay(100);
        }
        throw Error(`${ename} open ${name}: expected ${expectedFormat}/${expectedNodes}, observed ${JSON.stringify(st)}`);
      };
      const rowInfo = (p) => frame().evaluate((pathVal) => {
        const row = [...document.querySelectorAll('#st-tree [role="treeitem"]')].find((el) => el.getAttribute("data-path") === pathVal);
        if (!row) return null;
        const count = row.querySelector(".node-count");
        return { kind: row.getAttribute("data-kind"), countText: count ? count.textContent : null, selected: row.getAttribute("aria-selected") };
      }, p);

      // --- served bytes and CSP ---
      activeStage = "served";
      const served = {};
      for (const [route, expected, type] of [
        ["/structured.html", sourceBytes, "text/html"],
        ["/structured-workbench.html", derivedBytes, "text/html"],
        ["/structured-workbench-adapter.js", adapterBytes, "text/javascript"],
        ["/structured-ui.js", await read("workbenches/structured/structured-ui.js"), "text/javascript"],
        ["/structured-core.js", await read("workbenches/structured/structured-core.js"), "text/javascript"],
      ]) {
        const res = await page.request.get(app.peerOrigin + route);
        const body = await res.body();
        assert(res.status() === 200, `${ename} GET ${route} returned ${res.status()}`);
        assert(body.equals(expected), `${ename} GET ${route} bytes differ from committed file (${body.length} vs ${expected.length})`);
        assert((res.headers()["content-type"] || "").includes(type), `${ename} GET ${route} content-type ${JSON.stringify(res.headers()["content-type"])}`);
        const csp = res.headers()["content-security-policy"];
        if (route === "/structured.html") assert(!csp, `${ename}: standalone /structured.html unexpectedly carries CSP: ${csp}`);
        if (route === "/structured-workbench.html") assert(csp === `frame-ancestors ${app.origin}`, `${ename}: derived CSP is ${JSON.stringify(csp)}`);
        else assert(!csp, `${ename}: ${route} unexpectedly carries CSP: ${csp}`);
        served[route] = { bytes: body.length, sha256: sha(body) };
      }
      outcomes.served = served;

      // --- attach, open JSON/XML/HTML through the service ---
      activeStage = "open";
      await attach();
      const jsonState = await open("data.json", "json", 5);
      check(ename, "JSON opens through the service", jsonState.rootKind === "object" && jsonState.selected === null, jsonState);
      let line = await dirtyLine();
      check(ename, "dirty line names the JSON tab and format", line.includes('"data.json"') && line.includes("clean") && line.includes("format: json"), line);
      check(ename, "JSON tree renders the root object", (await rowInfo("$")).kind === "object" && (await rowInfo("$")).countText === "1 keys", await rowInfo("$"));

      const xmlState = await open("data.xml", "xml", 6);
      check(ename, "XML opens with format xml", xmlState.rootKind === "document", xmlState);
      line = await dirtyLine();
      check(ename, "dirty line reports xml", line.includes("format: xml"), line);
      check(ename, "XML document row renders", (await rowInfo("$")).kind === "document" && (await rowInfo("$")).countText === "children: 2", await rowInfo("$"));

      const htmlState = await open("page.html", "html", 12);
      check(ename, "HTML with doctype opens as html", htmlState.rootKind === "document", htmlState);
      check(ename, "HTML document children counted", (await rowInfo("$")).countText === "children: 2", await rowInfo("$"));
      const pageFrameText = await frame().locator("#st-source").evaluate((el) => el.textContent);
      check(ename, "HTML source shown in the frame", pageFrameText === fixtures["page.html"].toString("utf8"), pageFrameText.slice(0, 40));
      outcomes.open = { json: jsonState, xml: xmlState, html: htmlState };

      // --- read-only: no write controls, no downloads, workspace unchanged ---
      activeStage = "readonly";
      for (const absent of ["#sst-save", "#sst-new", "#sst-save-as"]) {
        assert((await page.locator(absent).count()) === 0, `${ename}: read-only pane exposes ${absent}`);
      }
      const sourceTag = await frame().locator("#st-source").evaluate((el) => ({ tag: el.tagName, editable: el.isContentEditable }));
      check(ename, "source view is a non-editable pre", sourceTag.tag === "PRE" && sourceTag.editable === false, sourceTag);
      const wsBefore = {};
      for (const name of Object.keys(fixtures)) wsBefore[name] = sha(await readFile(path.join(ws, name)));
      await page.locator("#sst-path").fill("page.html");
      await page.locator("#sst-open").click();
      await page.waitForTimeout(800);
      let unchanged = true;
      for (const name of Object.keys(fixtures)) {
        if (sha(await readFile(path.join(ws, name))) !== wsBefore[name]) unchanged = false;
      }
      check(ename, "opening never writes the workspace", unchanged);
      check(ename, "no download fires from the read-only pane", downloads.length === 0, downloads.length);
      await frame().evaluate(({ channel, origin }) => {
        parent.postMessage({ channel, type: "studio:save-request", id: "forged-save", relativePath: "forged.json", text: "{}", byteLength: 2 }, origin);
        parent.postMessage({ channel, type: "studio:saveas-request", id: "forged-saveas", relativePath: "forged.json" }, origin);
      }, { channel: "unified-studio-structured-workbench-v1", origin: app.origin });
      await page.waitForTimeout(700);
      let forgedWritten = true;
      try { await readFile(path.join(ws, "forged.json")); } catch { forgedWritten = false; }
      const forgedStatus = await page.locator("#sst-status").textContent();
      check(ename, "forged save/save-as messages from the frame are refused", !forgedWritten && !/Saved /.test(forgedStatus), { forgedWritten, forgedStatus });
      let forgedUnchanged = true;
      for (const name of Object.keys(fixtures)) {
        if (sha(await readFile(path.join(ws, name))) !== wsBefore[name]) forgedUnchanged = false;
      }
      check(ename, "shell-side refusal left the workspace untouched", forgedUnchanged, forgedUnchanged);
      outcomes.readonly = { workspaceUnchanged: unchanged, zeroDownloads: true, sourceIsPre: true, forgedSaveRefused: !forgedWritten && !/Saved /.test(forgedStatus) && forgedUnchanged };

      // --- format handling and failures ---
      activeStage = "format";
      await page.locator("#sst-path").fill("frag.html");
      await page.locator("#sst-open").click();
      await page.waitForFunction(() => /^Workbench reported: Open failed:/.test(document.querySelector("#sst-status")?.textContent || ""), null, { timeout: 15000 });
      const failedStatus = await page.locator("#sst-status").textContent();
      const sourceAfterFail = await frame().locator("#st-source").evaluate((el) => el.textContent);
      check(ename, "HTML fragment under auto fails with an Open error", failedStatus.startsWith("Workbench reported: Open failed:") && failedStatus.length > "Workbench reported: Open failed:".length, failedStatus);
      check(ename, "failed open keeps the previous document", sourceAfterFail === fixtures["page.html"].toString("utf8"), sourceAfterFail.slice(0, 40));
      await frame().locator("#st-format").selectOption("html");
      await page.locator("#sst-open").click();
      const fragDeadline = Date.now() + 15000;
      let fragState = null;
      while (Date.now() < fragDeadline) {
        try { fragState = await frameState(); } catch { fragState = null; }
        if (fragState && fragState.format === "html" && fragState.nodeCount === 4) break;
        await delay(100);
      }
      check(ename, "explicit html format loads the fragment", fragState && fragState.format === "html" && fragState.nodeCount === 4, fragState);
      await page.locator("#sst-path").fill("nope.json");
      await page.locator("#sst-open").click();
      await page.waitForFunction(() => /^Read failed for nope\.json:/.test(document.querySelector("#sst-status")?.textContent || ""), null, { timeout: 15000 });
      const missingStatus = await page.locator("#sst-status").textContent();
      const sourceAfterMissing = await frame().locator("#st-source").evaluate((el) => el.textContent);
      check(ename, "missing path shows the shell's read failure", missingStatus.startsWith("Read failed for nope.json:"), missingStatus);
      check(ename, "missing path keeps the current document", sourceAfterMissing === fixtures["frag.html"].toString("utf8"), sourceAfterMissing.slice(0, 40));
      check(ename, "no page errors in the open/format stages", errors.length === 0, errors);
      outcomes.format = { failedStatus, fragment: fragState, missingStatus };

      // --- origin separation ---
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
      assert(!reqs.some((h) => JSON.stringify(h).includes(session.sessionToken)), `${ename}: token leaked in peer request headers`);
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

      // --- fallback ---
      activeStage = "fallback";
      const fbCtx = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block" });
      const fb = await fbCtx.newPage();
      fb.setDefaultTimeout(20000);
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
      await fbFrame.waitForFunction(() => {
        const st = window.structuredStudio && window.structuredStudio.getState();
        return !!(st && st.loaded && st.nodeCount === 2);
      }, null, { timeout: 10000 });
      const standaloneUrl = await fb.locator("#sst-standalone").getAttribute("href");
      const standalone = await fbCtx.newPage();
      standalone.setDefaultTimeout(20000);
      await standalone.goto(standaloneUrl, { waitUntil: "load", timeout: 60000 });
      await standalone.waitForFunction(() => window.structuredStudio && typeof window.structuredStudio.loadBytes === "function", null, { timeout: 15000 });
      await standalone.locator("#st-file").setInputFiles({ name: "s.json", mimeType: "application/json", buffer: Buffer.from('{"z":5}\n', "utf8") });
      await standalone.waitForFunction(() => {
        const st = window.structuredStudio.getState();
        return !!(st.loaded && st.nodeCount === 2 && st.format === "json");
      }, null, { timeout: 15000 });
      outcomes.fallback = { timeout: fbStatus, frameUsableWithoutAdapter: true, noSuccessClaim: true, standaloneOpensFile: true, standaloneUrl };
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
    live = { status: "fail", reason: String(e && e.stack || e).slice(0, 1800), failedStage: activeStage, failedEngine: activeEngine, results: allResults };
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (child) { try { child.stdin.end(); } catch {} if (baseDir) await rm(baseDir, { recursive: true, force: true }).catch(() => undefined); }
    if (lines) lines.close();
  }
}

const browserRows = [
  ["SLL-SERVED-01", "Served Structured bytes, content types, and frame-ancestors CSP", "US-004", "served"],
  ["SLL-OPEN-01", "Open JSON, XML, and HTML documents through the service", "US-004", "open"],
  ["SLL-READONLY-01", "Read-only pane: no write controls, no downloads, workspace untouched", "US-005", "readonly"],
  ["SLL-FORMAT-01", "Format handling: fragment failure, explicit html load, missing path", "US-004", "format"],
  ["SLL-ORIGIN-01", "Origin separation and token non-disclosure", "US-001", "origin"],
  ["SLL-FALLBACK-01", "Fallback: handshake timeout, usable frame, working standalone", "US-004", "fallback"],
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
  skip("SLL-BRW-01", "Chromium live behavior", "US-004", "browser battery not run (--browser omitted)");
  skip("SLL-BRW-02", "Firefox live behavior", "US-004", "browser battery not run (--browser omitted)");
} else {
  for (const [id, name, req, key] of browserRows) {
    const values = Object.entries(live.results?.engines || {}).map(([engine, result]) => ({ engine, detail: result[key] }));
    const failedHere = live.status === "fail" && live.failedStage === key;
    const status = browserRowStatus(failedHere, values);
    row(id, name, req, status, status === "pass"
      ? Object.fromEntries(values.map((v) => [v.engine, v.detail]))
      : { reason: values.length === 0 ? (live.reason || "no browser engine produced a result") : failedHere ? live.reason : "required browser assertion not completed in both engines", failedEngine: live.failedEngine, completed: Object.fromEntries(values.filter((v) => v.detail).map((v) => [v.engine, v.detail])) });
  }
  for (const [id, name, key] of [["SLL-BRW-01", "Chromium live behavior", "chromium"], ["SLL-BRW-02", "Firefox live behavior", "firefox"]]) {
    const detail = live.results?.engines?.[key];
    const failedHere = live.status === "fail" && live.failedEngine === key;
    const status = detail ? "pass" : failedHere ? "fail" : "unrun";
    row(id, name, "US-004", status, status === "pass" ? { stages: Object.keys(detail), noPageErrors: detail.noPageErrors === true }
      : { reason: failedHere ? live.reason : (live.reason || "this engine did not complete"), failedStage: failedHere ? live.failedStage : undefined });
  }
}
report.live = live.status === "pass" ? { status: "pass" } : { status: live.status, reason: live.reason, failedStage: live.failedStage, failedEngine: live.failedEngine };

// ---------- package ----------
await run("SLL-PKG-01", "Package build, contents, startup, and tampered-manifest refusal", "US-008", async () => {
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

// ---------- regressions ----------
const runBattery = async (id, name, script, targetName, reportName, checkCounts, needsPeerRoot) => {
  const target = path.join(out, targetName);
  await rm(target, { recursive: true, force: true });
  const args = [path.join(root, script), target];
  if (needsPeerRoot) args.push("--peer-root", peerRoot);
  if (opt.browser) args.push("--browser", "--playwright-module", path.resolve(opt["playwright-module"]));
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 1800000 });
  let rep;
  try { rep = JSON.parse(await readFile(path.join(target, reportName), "utf8")); }
  catch { throw Error(`${script} produced no report (exit ${r.status}): ${(r.stderr || "").slice(-600)}`); }
  checkCounts(rep, r.status);
  return { summary: rep.summary, reportSha256: sha(await readFile(path.join(target, reportName))) };
};

await run("SLL-REG-01", "Structured HTML battery (which runs the XML and JSON batteries) passes at this head", "US-007", async () => {
  return runBattery("SLL-REG-01", "structured regressions", "scripts/check-structured-html.mjs", "reg-structured", "structured-html-report.json", (rep, status) => {
    const c = rep.summary;
    assert(status === 0 && c.fail === 0, `structured HTML battery failed: ${JSON.stringify(c)}`);
    assert(c.total === 19 && c.pass === (opt.browser ? 19 : 17) && c.unrun === (opt.browser ? 0 : 2), `structured HTML counts unexpected: ${JSON.stringify(c)}`);
  });
});

await run("SLL-REG-02", "Accepted CSV launcher battery passes at this head", "US-006", async () => {
  return runBattery("SLL-REG-02", "csv launcher regression", "scripts/check-csv-launcher.mjs", "reg-csv-launcher", "csv-launcher-report.json", (rep, status) => {
    const c = rep.summary;
    assert(status === 0 && c.fail === 0 && (c.blocked || 0) === 0, `CSV launcher battery failed: ${JSON.stringify(c)}`);
    if (opt.browser) assert(c.pass === 16 && (c.unrun || 0) === 0, `CSV launcher counts unexpected: ${JSON.stringify(c)}`);
    else assert((c.pass || 0) + (c.unrun || 0) === 16, `CSV launcher counts unexpected: ${JSON.stringify(c)}`);
  }, true);
});

await run("SLL-REG-03", "Historical launcher chain passes at this head", "US-008", async () => {
  return runBattery("SLL-REG-03", "historical chain", "scripts/check-mg7-remediation.mjs", "reg-mg7", "mg7-remediation-report.json", (rep, status) => {
    const c = rep.summary;
    assert(status === 0 && c.fail === 0 && (c.blocked || 0) === 0, `historical chain failed: ${JSON.stringify(c)}`);
    if (opt.browser) assert(c.pass === 7, `historical chain pass count unexpected: ${JSON.stringify(c)}`);
    assert(c.unrun === 2, `historical chain unrun count unexpected: ${JSON.stringify(c)}`);
    const unpinned = (rep.checks || []).filter((x) => x.status === "unrun").map((x) => x.id).sort();
    assert(eq(unpinned, ["MGRM-PKG-02", "MGRM-PLAT-02"]), `historical chain unrun rows changed: ${JSON.stringify(unpinned)}`);
  }, true);
});

// ---------- final self ----------
await run("SLL-SELF-02", "Worktree still clean; battery bytes tracked and unchanged", "US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  assert(status === "", `worktree became dirty during verification:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-launcher.mjs"]) === "scripts/check-structured-launcher.mjs", "battery is not tracked");
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, batterySha256: sha(await read("scripts/check-structured-launcher.mjs")) };
});

// ---------- report ----------
report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
const reportPath = path.join(out, "structured-launcher-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(await readFile(reportPath))}`);
process.exit(hasFail ? 1 : 0);
