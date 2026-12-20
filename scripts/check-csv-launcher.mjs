#!/usr/bin/env node
// Independent battery for the CSV Studio launcher integration (US-006 increment 3).
// Authored by the Architect; the workbench, adapter, and launcher wiring are the
// coder's. Browser rows run only with --browser and a local Playwright module,
// and every row that cannot run is recorded unrun rather than inferred.
import { createHash } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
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
const usage = "node scripts/check-csv-launcher.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser --playwright-module <path>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out || out === root ||
    out.startsWith(root + path.sep) || !opt["peer-root"] || !path.isAbsolute(opt["peer-root"])) {
  console.error(usage);
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
await mkdir(out, { recursive: true });
const BASE = "b837889ca1ec17be27e87d0a3709768e648eb339";
const AUTHORIZED = new Set([
  "adapters/csv/csv-workbench-adapter.js",
  "adapters/csv/derive.mjs",
  "adapters/csv/workbench-derivation.json",
  "workbenches/csv/csv-ui.js",
  "workbenches/csv/csv-core.js", "workbenches/csv/index.html",
  "docs/handoffs/csv-schema-validation.md", "scripts/check-csv-schema-validation.mjs",
  "launcher/main.ts",
  "launcher/transfer.ts",
  "launcher/app.js",
  "launcher/index.html",
  "scripts/package-mg3.mjs",
  "scripts/check-csv-launcher.mjs",
  "scripts/check-csv-transfers.mjs",
  "scripts/check-csv-last-workspace.mjs",
  "VERSION", "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs", "contracts/v1/index.ts",
  "model/README.md", "scripts/check-release-0.4.0.mjs", "scripts/release-rehearse-0.4.0.mjs", "scripts/check-release-0.4.1.mjs", "scripts/release-rehearse-0.4.1.mjs", "LICENSE", "NOTICE",
  ".gitattributes",
  "README.md",
]);
const FROZEN_PATHS = [
  "workbenches/csv/csv-calc.js",
  "scripts/check-csv.mjs", "scripts/check-csv-calc.mjs", "scripts/fixtures/csv", "scripts/fixtures/csv-calc",
  "model/unified-studio.sysml", "adapters/notepad", "adapters/markdown", "adapters/notebook",
  "launcher/exec.ts", "launcher/exec.html", "launcher/exec.js",
  "scripts/verify-pins.mjs", "scripts/release-rehearse.mjs", "scripts/check-mg3.mjs",
  "scripts/check-mg4.mjs", "scripts/check-mg4-markdown.mjs", "scripts/check-mg4-notebook.mjs",
  "scripts/check-mg5.mjs", "scripts/check-mg6.mjs", "scripts/check-foundation.mjs", "scripts/check-contracts.mjs",
];
const CSV_ASSETS = ["index.html", "csv-ui.js", "csv-core.js", "csv-calc.js"];

const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));
const fileAt = (p) => path.join(root, p);

const report = {
  kind: "CSV Studio launcher integration independent verification battery",
  candidate: { root, head: null, tree: null, clean: null },
  requirements: ["US-001", "US-004", "US-005", "US-006"],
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
  catch (e) { row(id, name, req, "fail", { reason: String(e && e.stack || e).slice(0, 1800) }); }
}
function skip(id, name, req, reason) {
  row(id, name, req, "unrun", { reason });
}
function assert(cond, message) { if (!cond) throw new Error(message); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- candidate ----------
try {
  report.candidate.head = git(["rev-parse", "HEAD"]);
  report.candidate.tree = git(["rev-parse", "HEAD^{tree}"]);
  if (opt["expect-head"]) assert(report.candidate.head === opt["expect-head"], `HEAD ${report.candidate.head} != expected ${opt["expect-head"]}`);
} catch (e) { report.candidate.error = String(e.message || e); }

// ---------- identity and scope ----------
await run("CSV-LAUNCH-01", "Frozen identity, clean tree, scope and API route boundary", "US-001, US-005", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean at start:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-csv-launcher.mjs"]) === "scripts/check-csv-launcher.mjs",
    "battery file is not tracked");
  assert(!report.candidate.error, `candidate identity error: ${report.candidate.error}`);
  const changed = git(["diff", "--name-only", `${BASE}..HEAD`]).split(/\r?\n/).filter(Boolean);
  // Change control (US-007 increments 1-4): the Structured Studio workstream
  // (workbench, batteries, fixtures, adapter, launcher integration) postdates
  // this battery's base; allow exactly that family, nothing else.
  const structuredPath = (p) => p.startsWith("workbenches/structured/") || p.startsWith("scripts/fixtures/structured") ||
    p === "scripts/check-structured.mjs" || p === "scripts/check-structured-xml.mjs" ||
    p === "scripts/check-structured-html.mjs" || p === "scripts/check-structured-launcher.mjs" || p === "scripts/check-structured-editing.mjs" || p === "scripts/check-structured-transfers.mjs" || p === "scripts/check-structured-tree-edit.mjs" || p === "scripts/check-structured-xml-tree-edit.mjs" || p === "scripts/check-structured-html-tree-edit.mjs" || p === "scripts/check-structured-serializers.mjs" || p === "scripts/check-structured-json-schema.mjs" || p === "scripts/check-structured-xml-schema.mjs" ||
    p === "scripts/check-release-0.2.0.mjs" || p === "scripts/check-release-0.3.0.mjs" || p === "scripts/check-mg7.mjs" || p === "scripts/check-mg7-remediation.mjs" ||
    p === "opencode.json" || p.startsWith("adapters/structured/");
  const outside = changed.filter((p) => !AUTHORIZED.has(p) && !p.startsWith("docs/") && !structuredPath(p));
  assert(outside.length === 0, `paths outside the authorized set since ${BASE}: ${JSON.stringify(outside)}`);
  const frozenChanged = git(["diff", "--name-only", `${BASE}..HEAD`, "--", ...FROZEN_PATHS]).split(/\r?\n/).filter(Boolean);
  assert(frozenChanged.length === 0, `frozen paths changed since ${BASE}: ${JSON.stringify(frozenChanged)}`);
  const main = (await read("launcher/main.ts")).toString();
  const routes = [...new Set([...main.matchAll(/["'](\/api\/v1\/[^"']+)["']/g)].map((m) => m[1]))].sort();
  assert(eq(routes, ["/api/v1/read", "/api/v1/save"]), `main.ts API route literals changed: ${JSON.stringify(routes)}`);
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, changed, apiRoutes: routes };
});

// ---------- derivation ----------
let sourceBytes = null, adapterBytes = null, manifest = null, derivedBytes = null;
await run("CSV-LAUNCH-02", "Derivation and manifest binding", "US-004", async () => {
  sourceBytes = await read("workbenches/csv/index.html");
  adapterBytes = await read("adapters/csv/csv-workbench-adapter.js");
  manifest = JSON.parse((await read("adapters/csv/workbench-derivation.json")).toString());
  const derive = await import(pathToFileURL(fileAt("adapters/csv/derive.mjs")).href);
  for (const name of ["CSV_WORKBENCH_PATH", "CSV_WORKBENCH_ADAPTER_PATH", "CSV_STANDALONE_PATH"]) {
    assert(typeof derive[name] === "string", `derive.mjs must export ${name}`);
  }
  assert(derive.CSV_WORKBENCH_PATH === "/csv-workbench.html", `CSV_WORKBENCH_PATH ${derive.CSV_WORKBENCH_PATH}`);
  assert(derive.CSV_WORKBENCH_ADAPTER_PATH === "/csv-workbench-adapter.js", `CSV_WORKBENCH_ADAPTER_PATH ${derive.CSV_WORKBENCH_ADAPTER_PATH}`);
  assert(derive.CSV_STANDALONE_PATH === "/csv.html", `CSV_STANDALONE_PATH ${derive.CSV_STANDALONE_PATH}`);

  const anchor = '<script type="module" src="./csv-ui.js"></script>';
  const text = sourceBytes.toString("utf8");
  assert(text.split(anchor).length === 2, "the module script anchor must appear exactly once in the standalone page");
  const insertIndex = text.indexOf(anchor);
  assert(manifest.sourceFile === "workbenches/csv/index.html", `manifest sourceFile ${manifest.sourceFile}`);
  assert(manifest.insertedLine === '<script src="/csv-workbench-adapter.js"></script>', `manifest insertedLine ${JSON.stringify(manifest.insertedLine)}`);
  assert(manifest.insertIndex === insertIndex, `manifest insertIndex ${manifest.insertIndex} != independent ${insertIndex}`);
  const inserted = Buffer.from(manifest.insertedLine + "\n");
  derivedBytes = Buffer.concat([sourceBytes.subarray(0, insertIndex), inserted, sourceBytes.subarray(insertIndex)]);
  assert(manifest.sourceBytes === sourceBytes.length && manifest.sourceSha256 === sha(sourceBytes), "manifest source binding mismatch");
  assert(manifest.adapterSha256 === sha(adapterBytes), `manifest adapterSha256 mismatch: ${manifest.adapterSha256}`);
  assert(manifest.derivedBytes === derivedBytes.length && manifest.derivedSha256 === sha(derivedBytes),
    `manifest derived mismatch: declared ${manifest.derivedBytes}/${manifest.derivedSha256}, independent ${derivedBytes.length}/${sha(derivedBytes)}`);
  const undone = Buffer.concat([derivedBytes.subarray(0, insertIndex), derivedBytes.subarray(insertIndex + inserted.length)]);
  assert(undone.equals(sourceBytes), "removing the inserted line must restore the standalone page byte for byte");
  const fromModule = derive.deriveCsvWorkbench(sourceBytes, manifest.insertedLine);
  assert(Buffer.from(fromModule.bytes).equals(derivedBytes) && fromModule.insertIndex === insertIndex, "derive.mjs output differs from the independent derivation");
  let threwMissing = false, threwDuplicate = false;
  try { derive.deriveCsvWorkbench(Buffer.from("<html></html>"), manifest.insertedLine); } catch { threwMissing = true; }
  try { derive.deriveCsvWorkbench(Buffer.from(anchor + "\n" + anchor), manifest.insertedLine); } catch { threwDuplicate = true; }
  assert(threwMissing, "derive.mjs must throw when the anchor is absent");
  assert(threwDuplicate, "derive.mjs must throw when the anchor is duplicated");
  return {
    insertIndex, insertedBytes: inserted.length, sourceBytes: sourceBytes.length, sourceSha256: sha(sourceBytes),
    adapterSha256: sha(adapterBytes), derivedBytes: derivedBytes.length, derivedSha256: sha(derivedBytes),
    undoRestoresSource: true, throwsOnMissingAnchor: true, throwsOnDuplicateAnchor: true,
  };
});

// ---------- static wiring ----------
await run("CSV-LAUNCH-03", "Static shell, adapter, and package wiring", "US-004", async () => {
  const html = (await read("launcher/index.html")).toString();
  const ids = ["csv-path", "csv-load", "csv-open", "csv-new", "csv-save", "csv-save-as", "csv-standalone", "csv-status", "csv-dirty", "csv-frame-host"];
  for (const id of ids) {
    const count = (html.match(new RegExp(`id="${id}"`, "g")) || []).length;
    assert(count === 1, `shell id ${id} appears ${count} times`);
  }
  for (const keep of ["wb-load", "md-load", "nb-load", "tr-source", "exec-run"]) {
    assert(html.includes(`id="${keep}"`), `existing shell id ${keep} is missing`);
  }
  const appJs = (await read("launcher/app.js")).toString();
  assert(/app:\s*"csv"/.test(appJs), "WORKBENCHES has no csv entry");
  for (const needle of ['"csv"', "/csv-workbench.html", "csv.html", "unified-studio-csv-workbench-v1", 'prefix: "csv"']) {
    assert(appJs.includes(needle), `app.js is missing ${needle}`);
  }
  assert(appJs.includes("unified-studio-notepad-workbench-v1") && appJs.includes("unified-studio-markdown-workbench-v1") &&
    appJs.includes("unified-studio-notebook-workbench-v1"), "an existing workbench channel changed");
  const adapter = adapterBytes.toString("utf8");
  assert(adapter.includes("unified-studio-csv-workbench-v1"), "adapter channel missing");
  assert(!/\/api\//.test(adapter), "adapter source mentions an API route");
  assert(!/\bfetch\s*\(/.test(adapter), "adapter source calls fetch");
  assert(!/sessionToken|X-Studio-Session/.test(adapter), "adapter source mentions the session token");
  assert(/127\\\.0\\\.0\\\.1/.test(adapter) || adapter.includes("127\\.0\\.0\\.1"), "adapter does not validate the loopback suite origin");
  const pkg = (await read("scripts/package-mg3.mjs")).toString();
  for (const p of ["adapters/csv/csv-workbench-adapter.js", "adapters/csv/derive.mjs", "adapters/csv/workbench-derivation.json",
    "workbenches/csv/index.html", "workbenches/csv/csv-ui.js", "workbenches/csv/csv-core.js", "workbenches/csv/csv-calc.js"]) {
    assert(pkg.includes(p), `package allowlist omits ${p}`);
  }
  const main = (await read("launcher/main.ts")).toString();
  for (const p of ["addCsvWorkbench", "workbenches", "workbench-derivation.json", "CSV_WORKBENCH_PATH", "sourceSha256"]) {
    assert(main.includes(p), `launcher/main.ts does not reference ${p}`);
  }
  return { shellIds: ids.length, packageCsvInputs: 7 };
});

// ---------- live browser stage ----------
const fixtures = {
  "lf.csv": Buffer.from("name,value\nalpha,1\nbeta,2\n", "utf8"),
  "crlf.csv": Buffer.from("name,value\r\nalpha,1\r\nbeta,2\r\n", "utf8"),
  "bom.csv": Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("name,value\nalpha,1\n", "utf8")]),
  "latin.csv": Buffer.from("name,value\ncaf\xe9,1\n", "latin1"),
  "editme.csv": Buffer.from("name,value\nalpha,1\nbeta,2\n", "utf8"),
  "derived.csv": Buffer.from("name,value\nalpha,1\nbeta,2\n", "utf8"),
  "bad.csv": Buffer.from("name,value\nraw,\u6f22\n", "utf8"),
  "existing.csv": Buffer.from("keep,me\nx,1\n", "utf8"),
};
const resetWorkspace = async (ws) => {
  for (const entry of await readdir(ws)) await rm(path.join(ws, entry), { recursive: true, force: true });
  for (const [name, bytes] of Object.entries(fixtures)) await writeFile(path.join(ws, name), bytes);
};

let live = { status: "unrun", reason: "browser battery not requested" };
if (opt.browser) {
  const allResults = { engines: {} };
  let activeEngine = null, activeStage = "setup";
  let browser = null, child = null, lines = null, fixturesBase = null;
  try {
    if (!opt["playwright-module"]) throw Error("--browser requires --playwright-module");
    const pw = await import(pathToFileURL(path.resolve(opt["playwright-module"])).href);
    fixturesBase = await mkdtemp(path.join(tmpdir(), "csv-launcher-"));
    const ws = path.join(fixturesBase, "workspace");
    await mkdir(ws, { recursive: true });
    await resetWorkspace(ws);
    child = spawn(process.execPath, [path.join(root, "launcher/main.ts"), "--peer-root", peerRoot, "--workspace", ws, "--close-on-stdin-end"],
      { cwd: root, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    lines = createInterface({ input: child.stdout });
    let stderr = "";
    child.stderr.on("data", (b) => { if (stderr.length < 5000) stderr += b.toString(); });
    const exited = new Promise((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
    let app;
    const ready = await Promise.race([
      new Promise((resolve, reject) => { lines.once("line", resolve); child.once("error", reject); }),
      delay(30000).then(() => { throw Error("launcher readiness timeout " + stderr); }),
      exited.then((x) => { throw Error(`launcher exited ${JSON.stringify(x)} ${stderr}`); }),
    ]);
    app = JSON.parse(ready);
    activeStage = "served";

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
      const frame = () => {
        const f = page.frames().find((x) => x.url().startsWith(app.peerOrigin + "/csv-workbench.html"));
        if (!f) throw Error(`${ename}: CSV workbench frame not found`);
        return f;
      };
      const attach = async () => {
        await page.locator("#csv-load").click();
        await page.waitForFunction(() => (document.querySelector("#csv-status")?.textContent || "").includes("Workbench connected"), null, { timeout: 25000 });
      };
      const tableRows = async () => {
        const f = frame();
        const s = await f.evaluate(() => {
          const st = window.csvStudio.getState();
          return st.table ? st.table.rows : null;
        });
        return s;
      };
      const waitTable = async (expected, label) => {
        const end = Date.now() + 15000;
        let observed = null;
        while (Date.now() < end) {
          try { observed = await tableRows(); } catch { observed = null; }
          if (observed && eq(observed, expected)) return;
          await delay(100);
        }
        throw Error(`${ename} ${label}: table did not converge to ${JSON.stringify(expected)}; observed ${JSON.stringify(observed)}`);
      };
      const open = async (name, expectedRows) => {
        await page.locator("#csv-path").fill(name);
        await page.locator("#csv-open").click();
        await page.waitForFunction((n) => (document.querySelector("#csv-status")?.textContent || "").startsWith(`Read ${n} through the service`), name, { timeout: 15000 });
        await page.waitForFunction((n) => (document.querySelector("#csv-dirty")?.textContent || "").includes(`"${n}"`), name, { timeout: 15000 });
        await waitTable(expectedRows, `open ${name}`);
      };
      const dirtyLine = () => page.locator("#csv-dirty").textContent();
      const waitDirty = async (wantDirty, label) => {
        const end = Date.now() + 8000;
        let text = "";
        while (Date.now() < end) {
          text = await dirtyLine();
          if (wantDirty ? text.includes("DIRTY") : (text.includes("clean") && !text.includes("DIRTY"))) return text;
          await delay(100);
        }
        throw Error(`${ename} ${label}: dirty indicator did not become ${wantDirty ? "DIRTY" : "clean"}: ${JSON.stringify(text)}`);
      };
      const save = async () => {
        const before = await page.locator("#csv-status").textContent();
        await page.locator("#csv-save").click();
        await page.waitForFunction((prev) => {
          const s = document.querySelector("#csv-status")?.textContent || "";
          return s !== prev && /^(Saved |Save rejected |Workbench reported: )/.test(s);
        }, before, { timeout: 30000 });
        return page.locator("#csv-status").textContent();
      };
      const editCell = async (r, c, value) => {
        const cell = frame().locator(`[data-row-index="${r}"][data-column-index="${c}"]`);
        await cell.fill(value);
        // The workbench commits a cell on Enter (Change also commits on blur);
        // Tab on the last column is a no-op move, so Enter is the reliable
        // commit for any column position.
        await cell.press("Enter");
      };

      // --- served bytes and CSP ---
      const served = {};
      for (const [route, expected, type] of [
        ["/csv.html", sourceBytes, "text/html"],
        ["/csv-workbench.html", derivedBytes, "text/html"],
        ["/csv-workbench-adapter.js", adapterBytes, "text/javascript"],
        ["/csv-ui.js", await read("workbenches/csv/csv-ui.js"), "text/javascript"],
        ["/csv-core.js", await read("workbenches/csv/csv-core.js"), "text/javascript"],
        ["/csv-calc.js", await read("workbenches/csv/csv-calc.js"), "text/javascript"],
      ]) {
        const res = await page.request.get(app.peerOrigin + route);
        const body = await res.body();
        assert(res.status() === 200, `${ename} GET ${route} returned ${res.status()}`);
        assert(body.equals(expected), `${ename} GET ${route} bytes differ from committed file (${body.length} vs ${expected.length})`);
        const ctype = res.headers()["content-type"] || "";
        assert(ctype.includes(type), `${ename} GET ${route} content-type ${JSON.stringify(ctype)}`);
        const csp = res.headers()["content-security-policy"];
        if (route === "/csv.html") assert(!csp, `${ename}: standalone /csv.html unexpectedly carries CSP: ${csp}`);
        if (route === "/csv-workbench.html") {
          assert(typeof csp === "string" && csp === `frame-ancestors ${app.origin}`, `${ename}: derived CSP is ${JSON.stringify(csp)}`);
        } else assert(!csp, `${ename}: ${route} unexpectedly carries CSP: ${csp}`);
        served[route] = { bytes: body.length, sha256: sha(body) };
      }
      outcomes.served = served;
      activeStage = "open";

      // --- attach and open ---
      await attach();
      await open("lf.csv", [["alpha", "1"], ["beta", "2"]]);
      const openText = await dirtyLine();
      assert(openText.includes(`"lf.csv"`) && openText.includes("clean"), `${ename}: dirty line after open: ${JSON.stringify(openText)}`);
      const headerCell = await frame().locator("#csv-table thead tr:first-child th .sort-control > span:first-child").evaluateAll((els) => els.map((e) => e.textContent));
      assert(eq(headerCell, ["name", "value"]), `${ename}: header cells after open ${JSON.stringify(headerCell)}`);
      outcomes.open = { tabName: "lf.csv", rows: 2, dirtyLine: openText };

      // --- edit, save, reopen, malformed source ---
      activeStage = "edit";
      await editCell(0, 1, "9");
      const dirtyText = await waitDirty(true, "after cell edit");
      const savedStatus = await save();
      assert(/^Saved lf\.csv: service confirmed \d+ bytes on disk/.test(savedStatus), `${ename}: save status ${JSON.stringify(savedStatus)}`);
      const editedBytes = await readFile(path.join(ws, "lf.csv"));
      assert(editedBytes.equals(Buffer.from("name,value\nalpha,9\nbeta,2\n", "utf8")),
        `${ename}: saved bytes after edit are ${JSON.stringify(editedBytes.toString("utf8"))}`);
      const cleanText = await waitDirty(false, "after save");
      await open("lf.csv", [["alpha", "9"], ["beta", "2"]]);
      // malformed source apply must not be saved
      const beforeMalformed = await readFile(path.join(ws, "lf.csv"));
      await frame().locator("#csv-source").fill('name,value\nalpha,"open\n');
      await frame().locator("#csv-apply-source").click();
      const malformedError = await frame().locator("#csv-error").textContent();
      assert(malformedError.length > 0, `${ename}: malformed source produced no error`);
      await waitTable([["alpha", "9"], ["beta", "2"]], "malformed apply keeps the table");
      await save();
      assert((await readFile(path.join(ws, "lf.csv"))).equals(beforeMalformed), `${ename}: a malformed draft reached disk`);
      outcomes.edit = { dirtyLineAfterEdit: dirtyText, saveStatus: savedStatus, cleanLine: cleanText,
        savedSha256: sha(editedBytes), reopened: true, malformedNotSaved: true };

      // --- save fidelity for CRLF, BOM, Windows-1252 ---
      activeStage = "fidelity";
      await open("crlf.csv", [["alpha", "1"], ["beta", "2"]]);
      const crlfClean = await dirtyLine();
      assert(crlfClean.includes("clean") && !crlfClean.includes("DIRTY"), `${ename}: untouched open is not clean: ${JSON.stringify(crlfClean)}`);
      const crlfEol = await frame().locator("#csv-eol").inputValue();
      assert(crlfEol === "\r\n", `${ename}: CRLF open did not sync the EOL control: ${JSON.stringify(crlfEol)}`);
      await save();
      assert((await readFile(path.join(ws, "crlf.csv"))).equals(fixtures["crlf.csv"]), `${ename}: crlf.csv bytes changed on untouched save`);

      await open("bom.csv", [["alpha", "1"]]);
      const bomClean = await dirtyLine();
      assert(bomClean.includes("clean") && !bomClean.includes("DIRTY"), `${ename}: untouched BOM open is not clean: ${JSON.stringify(bomClean)}`);
      const bomHeader = await frame().locator("#csv-table thead tr:first-child th .sort-control > span:first-child").evaluateAll((els) => els.map((e) => e.textContent));
      assert(eq(bomHeader, ["name", "value"]), `${ename}: BOM leaked into the header ${JSON.stringify(bomHeader)}`);
      const bomChecked = await frame().locator("#csv-export-bom").isChecked();
      assert(bomChecked === true, `${ename}: BOM open did not check the BOM control`);
      await save();
      assert((await readFile(path.join(ws, "bom.csv"))).equals(fixtures["bom.csv"]), `${ename}: bom.csv bytes changed on untouched save`);

      await open("latin.csv", [["café", "1"]]);
      const latinClean = await dirtyLine();
      assert(latinClean.includes("clean") && !latinClean.includes("DIRTY"), `${ename}: untouched windows-1252 open is not clean: ${JSON.stringify(latinClean)}`);
      const latinEncoding = await frame().locator("#csv-export-encoding").inputValue();
      assert(latinEncoding === "windows-1252", `${ename}: windows-1252 open did not sync export encoding: ${JSON.stringify(latinEncoding)}`);
      await save();
      assert((await readFile(path.join(ws, "latin.csv"))).equals(fixtures["latin.csv"]), `${ename}: latin.csv bytes changed on untouched save`);
      outcomes.fidelity = { crlf: sha(fixtures["crlf.csv"]), bom: sha(fixtures["bom.csv"]), windows1252: sha(fixtures["latin.csv"]), untouchedOpenClean: true };

      // --- Save As and create-only New ---
      activeStage = "saveas";
      await open("editme.csv", [["alpha", "1"], ["beta", "2"]]);
      await editCell(0, 1, "7");
      await waitDirty(true, "before save-as");
      await page.locator("#csv-path").fill("save-as.csv");
      await page.locator("#csv-save-as").click();
      await page.waitForFunction(() => /^Saved save-as\.csv/.test(document.querySelector("#csv-status")?.textContent || ""), null, { timeout: 30000 });
      assert((await readFile(path.join(ws, "editme.csv"))).equals(fixtures["editme.csv"]), `${ename}: Save As modified the source file`);
      const saveAsBytes = await readFile(path.join(ws, "save-as.csv"));
      assert(saveAsBytes.equals(Buffer.from("name,value\nalpha,7\nbeta,2\n")), `${ename}: Save As bytes ${JSON.stringify(saveAsBytes.toString("utf8"))}`);
      await page.waitForFunction(() => (document.querySelector("#csv-dirty")?.textContent || "").includes('"save-as.csv"'), null, { timeout: 5000 });

      // create-only new file
      await page.locator("#csv-path").fill("fresh.csv");
      await page.locator("#csv-new").click();
      await page.waitForFunction(() => (document.querySelector("#csv-dirty")?.textContent || "").includes('"fresh.csv"'), null, { timeout: 5000 });
      await frame().locator("#csv-source").fill("a,b\n1,2\n");
      await frame().locator("#csv-apply-source").click();
      await waitTable([["1", "2"]], "new file source apply");
      await frame().locator("#csv-eol").selectOption("\n");
      const freshStatus = await save();
      assert(/^Saved fresh\.csv: service confirmed \d+ bytes on disk \(create-only, If-None-Match: \*\)/.test(freshStatus), `${ename}: fresh save status ${JSON.stringify(freshStatus)}`);
      const freshBytes = await readFile(path.join(ws, "fresh.csv"));
      assert(freshBytes.equals(Buffer.from("a,b\n1,2\n")), `${ename}: fresh.csv bytes ${JSON.stringify(freshBytes.toString("utf8"))}`);

      // create-only conflict on an existing path
      const downloadsBeforeConflict = downloads.length;
      await page.locator("#csv-path").fill("existing.csv");
      await page.locator("#csv-new").click();
      await page.waitForFunction(() => (document.querySelector("#csv-dirty")?.textContent || "").includes('"existing.csv"'), null, { timeout: 5000 });
      await frame().locator("#csv-source").fill("x,y\n3,4\n");
      await frame().locator("#csv-apply-source").click();
      await waitTable([["3", "4"]], "conflict new file");
      const conflictStatus = await save();
      assert(/^Save rejected for existing\.csv: .*conflict/i.test(conflictStatus), `${ename}: conflict status ${JSON.stringify(conflictStatus)}`);
      assert((await readFile(path.join(ws, "existing.csv"))).equals(fixtures["existing.csv"]), `${ename}: existing.csv bytes changed on conflict`);
      const conflictDirty = await dirtyLine();
      assert(conflictDirty.includes("DIRTY"), `${ename}: conflict did not leave the document dirty: ${JSON.stringify(conflictDirty)}`);
      await page.waitForTimeout(400);
      assert(downloads.length === downloadsBeforeConflict, `${ename}: conflict triggered a download`);
      outcomes.saveas = { saveAsSha256: sha(saveAsBytes), freshSha256: sha(freshBytes), conflictStatus, conflictDirty: true, zeroDownloads: true };

      // --- derived views never saved; unmappable save fails closed ---
      activeStage = "derived";
      await open("derived.csv", [["alpha", "1"], ["beta", "2"]]);
      await frame().locator("#csv-calc-name").fill("Double");
      await frame().locator("#csv-calc-expression").fill("[value] * 2");
      await frame().locator("#csv-calc-add").click();
      const calcNames = await frame().evaluate(() => window.csvStudio.getState().calculatedColumns.map((c) => c.name));
      assert(eq(calcNames, ["Double"]), `${ename}: calculated column did not add: ${JSON.stringify(calcNames)}`);
      await frame().locator("#csv-filter").fill("alpha");
      await frame().locator("#csv-sort-1").click();
      await save();
      assert((await readFile(path.join(ws, "derived.csv"))).equals(fixtures["derived.csv"]),
        `${ename}: derived views or filter/sort changed saved bytes: ${JSON.stringify((await readFile(path.join(ws, "derived.csv"))).toString("utf8"))}`);

      await open("bad.csv", [["raw", "漢"]]);
      await editCell(0, 0, "raw2");
      await waitDirty(true, "before unmappable save");
      await frame().locator("#csv-export-encoding").selectOption("windows-1252");
      const downloadsBeforeFail = downloads.length;
      const failStatus = await save();
      assert(failStatus.startsWith("Workbench reported: "), `${ename}: fail-closed status ${JSON.stringify(failStatus)}`);
      assert(/row 2, column 2/.test(failStatus) && failStatus.includes("漢"),
        `${ename}: unmappable save must name row 2, column 2 and the character: ${JSON.stringify(failStatus)}`);
      assert((await readFile(path.join(ws, "bad.csv"))).equals(fixtures["bad.csv"]), `${ename}: unmappable save changed the file`);
      const failDirty = await dirtyLine();
      assert(failDirty.includes("DIRTY"), `${ename}: unmappable save did not keep the document dirty: ${JSON.stringify(failDirty)}`);
      await page.waitForTimeout(400);
      assert(downloads.length === downloadsBeforeFail, `${ename}: unmappable save triggered a download`);
      outcomes.derived = { calculatedIgnored: true, orderedIgnored: true, unmappableStatus: failStatus, unmappableDirty: true, zeroDownloads: true };

      // --- origin separation ---
      activeStage = "origin";
      const session = await page.evaluate(() => fetch("/session.json").then((r) => r.json()));
      const peerFrame = frame();
      const apiAttempts = await peerFrame.evaluate(async ({ suite, token }) => {
        const base = { schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace", relativePath: "lf.csv" };
        const result = {};
        for (const [route, method, body] of [
          ["/api/v1/read", "POST", base],
          ["/api/v1/save", "POST", { workspace: base, document: { schemaVersion: 1, kind: "document", id: "x", revision: 1, dirty: true, format: "csv", source: { kind: "text", text: "x", encoding: "utf-8", lineEndings: "none" } } }],
          ["/session.json", "GET", null],
        ]) {
          try {
            const r = await fetch(suite + route, { method, headers: method === "POST" ? { "Content-Type": "application/json", "X-Studio-Session": token } : {}, body: body ? JSON.stringify(body) : undefined });
            result[route] = { status: r.status };
          } catch (e) { result[route] = { rejected: true, error: String(e).slice(0, 140) }; }
        }
        return result;
      }, { suite: app.origin, token: session.sessionToken });
      for (const [route, x] of Object.entries(apiAttempts)) {
        assert(x.rejected || x.status >= 400, `${ename}: peer frame reach ${route}: ${JSON.stringify(x)}`);
      }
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
      const beforeForeign = await page.locator("#csv-status").textContent();
      const foreignServer = createServer((_request, response) => {
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        response.end(`<script>parent.postMessage({channel:"unified-studio-csv-workbench-v1",type:"studio:hello"},"*");parent.postMessage({channel:"unified-studio-csv-workbench-v1",type:"studio:state",tabName:"forged",dirty:false},"*");</script>`);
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
      assert((await page.locator("#csv-status").textContent()) === beforeForeign, `${ename}: foreign postMessage changed suite status`);
      outcomes.origin = { apiAttempts, peerApi, tokenLeaks, peerSessionStatus: peerSession.status(), foreignOrigin, foreignMessageIgnored: true };

      // --- fallback ---
      activeStage = "fallback";
      const fbCtx = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block" });
      const fb = await fbCtx.newPage();
      fb.setDefaultTimeout(20000);
      await fb.route("**/csv-workbench-adapter.js", (r) => r.abort());
      await fb.goto(app.origin, { waitUntil: "domcontentloaded" });
      await fb.locator("#csv-load").click();
      await fb.waitForFunction(() => (document.querySelector("#csv-status")?.textContent || "").includes("handshake timed out"), null, { timeout: 20000 });
      const fbStatus = await fb.locator("#csv-status").textContent();
      assert(!fbStatus.includes("Saved "), `${ename}: fallback falsely claimed success`);
      const fbFrame = fb.frames().find((x) => x.url().startsWith(app.peerOrigin + "/csv-workbench.html"));
      assert(fbFrame, `${ename}: fallback frame missing`);
      await fbFrame.locator("#csv-source").waitFor({ timeout: 15000 });
      await fbFrame.locator("#csv-source").fill("a,b\n1,2\n");
      await fbFrame.locator("#csv-apply-source").click();
      await fbFrame.waitForFunction(() => {
        const st = window.csvStudio && window.csvStudio.getState();
        return !!(st && st.table && st.table.rows.length === 1);
      }, null, { timeout: 10000 });
      const standaloneUrl = await fb.locator("#csv-standalone").getAttribute("href");
      const standalone = await fbCtx.newPage();
      standalone.setDefaultTimeout(20000);
      await standalone.goto(standaloneUrl, { waitUntil: "load", timeout: 60000 });
      await standalone.waitForFunction(() => window.csvStudio && typeof window.csvStudio.loadBytes === "function", null, { timeout: 15000 });
      await standalone.locator("#csv-file").setInputFiles({ name: "standalone.csv", mimeType: "text/csv", buffer: Buffer.from("k,v\nz,5\n", "utf8") });
      await standalone.waitForFunction(() => {
        const st = window.csvStudio.getState();
        return !!(st.table && st.table.rows.length === 1 && st.table.rows[0][0] === "z");
      }, null, { timeout: 15000 });
      outcomes.fallback = { timeout: fbStatus, frameUsableWithoutAdapter: true, noSuccessClaim: true, standaloneOpensFile: true, standaloneUrl };
      await fbCtx.close();

      assert(errors.length === 0, `${ename}: page errors ${JSON.stringify(errors)}`);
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
    if (child) {
      try { child.stdin.end(); } catch {}
      if (fixturesBase) await rm(fixturesBase, { recursive: true, force: true }).catch(() => undefined);
    }
    if (lines) lines.close();
  }
}

const browserRows = [
  ["CSV-LAUNCH-04", "Open through the service: UTF-8 LF fixture loads into the workbench", "US-004", "open"],
  ["CSV-LAUNCH-05", "Edit makes the shell dirty; Save writes exact bytes; malformed draft never saved", "US-004", "edit"],
  ["CSV-LAUNCH-06", "CRLF, BOM, and Windows-1252 fixtures round-trip byte-identical", "US-004", "fidelity"],
  ["CSV-LAUNCH-07", "Save As, create-only New, and conflict refusal", "US-004", "saveas"],
  ["CSV-LAUNCH-08", "Derived views excluded from save; unmappable save fails closed naming the cell", "US-004", "derived"],
  ["CSV-LAUNCH-09", "Origin separation: peer API/session denial, token non-disclosure, foreign message ignored", "US-001", "origin"],
  ["CSV-LAUNCH-10", "Fallback: blocked adapter timeout, usable frame, working standalone page", "US-004", "fallback"],
  ["CSV-LAUNCH-11", "Served CSV bytes, content types, and frame-ancestors CSP in both engines", "US-004", "served"],
];
function browserRowStatus(failedHere, engineResults) {
  if (engineResults.length === 0) return "unrun";
  if (failedHere) return "fail";
  if (engineResults.length !== 2 || engineResults.some((v) => !v.detail)) return "unrun";
  return "pass";
}
const zeroEngineControl = browserRowStatus(false, []);
if (zeroEngineControl !== "unrun") throw Error(`zero-engine status control failed: expected unrun, observed ${zeroEngineControl}`);
report.controls = [{ name: "zero-browser-engine row classification", expected: "unrun", observed: zeroEngineControl, passed: true }];

if (!opt.browser) {
  for (const [id, name, req] of browserRows) skip(id, name, req, "browser battery not run (--browser omitted)");
  skip("CSV-LAUNCH-12", "Chromium live behavior", "US-004", "browser battery not run (--browser omitted)");
  skip("CSV-LAUNCH-13", "Firefox live behavior", "US-004", "browser battery not run (--browser omitted)");
} else {
  for (const [id, name, req, key] of browserRows) {
    const values = Object.entries(live.results?.engines || {}).map(([engine, result]) => ({ engine, detail: result[key] }));
    const failedHere = live.status === "fail" && live.failedStage === key;
    const status = browserRowStatus(failedHere, values);
    row(id, name, req, status, status === "pass"
      ? Object.fromEntries(values.map((v) => [v.engine, v.detail]))
      : {
        reason: values.length === 0 ? (live.reason || "no browser engine produced a result") : failedHere ? live.reason : "required browser assertion not completed in both engines",
        failedEngine: live.failedEngine, completed: Object.fromEntries(values.filter((v) => v.detail).map((v) => [v.engine, v.detail])),
      });
  }
  for (const [id, name, key] of [["CSV-LAUNCH-12", "Chromium live behavior", "chromium"], ["CSV-LAUNCH-13", "Firefox live behavior", "firefox"]]) {
    const detail = live.results?.engines?.[key];
    const failedHere = live.status === "fail" && live.failedEngine === key;
    const status = detail ? "pass" : failedHere ? "fail" : "unrun";
    row(id, name, "US-004", status, status === "pass" ? { stages: Object.keys(detail), noPageErrors: detail.noPageErrors === true }
      : { reason: failedHere ? live.reason : (live.reason || "this engine did not complete"), failedStage: failedHere ? live.failedStage : undefined });
  }
}
report.live = live.status === "pass" ? { status: "pass" } : { status: live.status, reason: live.reason, failedStage: live.failedStage, failedEngine: live.failedEngine };

// ---------- package ----------
await run("CSV-LAUNCH-14", "Package build, contents, startup, and tampered-manifest refusal", "US-008", async () => {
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
  for (const p of ["adapters/csv/csv-workbench-adapter.js", "adapters/csv/derive.mjs", "adapters/csv/workbench-derivation.json",
    "workbenches/csv/index.html", "workbenches/csv/csv-ui.js", "workbenches/csv/csv-core.js", "workbenches/csv/csv-calc.js"]) {
    assert(entries.includes(p), `package omits ${p}`);
  }
  assert(!entries.some((p) => /notepad_studio|markdown_studio|notebook_studio/.test(p)), "package contains peer repository content");
  const releaseManifest = JSON.parse((await readFile(path.join(pkg, "release-manifest.json"), "utf8")));
  assert(eq(Object.keys(releaseManifest.peers || {}).sort(), ["markdown", "notebook", "notepad"]), `release peers changed: ${JSON.stringify(Object.keys(releaseManifest.peers || {}))}`);
  for (const p of entries) {
    if (p === "release-manifest.json") continue;
    assert(releaseManifest.files[p] === sha(await readFile(path.join(pkg, p))), `release manifest hash mismatch for ${p}`);
  }

  const launch = async (pkgDir, expectStart) => {
    const ws = path.join(out, "package-ws");
    if (expectStart) { await rm(ws, { recursive: true, force: true }); await mkdir(ws, { recursive: true }); }
    const c = spawn(process.execPath, [path.join(pkgDir, "launcher/main.ts"), "--peer-root", peerRoot, "--workspace", ws, "--close-on-stdin-end"],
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
      for (const [route, expected] of [["/csv.html", sourceBytes], ["/csv-workbench.html", derivedBytes], ["/csv-workbench-adapter.js", adapterBytes]]) {
        const res = await fetch(ready.peerOrigin + route);
        const bytes = Buffer.from(await res.arrayBuffer());
        assert(res.ok && bytes.equals(expected), `packaged ${route} bytes differ: ${res.status} ${bytes.length}/${sha(bytes)}`);
        served[route] = { bytes: bytes.length, sha256: sha(bytes) };
      }
      return { ready, served, stderr: err, close: () => { try { c.stdin.end(); } catch {} return done; } };
    } finally { l.close(); }
  };
  const started = await launch(pkg, true);
  try {
    assert(started.ready.origin.startsWith("http://127.0.0.1:"), `packaged launcher origin ${started.ready.origin}`);
  } finally { await Promise.race([started.close(), delay(5000)]); }

  const tampered = path.join(out, "package-tampered");
  await rm(tampered, { recursive: true, force: true });
  await cp(pkg, tampered, { recursive: true });
  const manifestPath = path.join(tampered, "adapters", "csv", "workbench-derivation.json");
  const manifestCopy = JSON.parse(await readFile(manifestPath, "utf8"));
  manifestCopy.derivedSha256 = "0".repeat(64);
  await writeFile(manifestPath, JSON.stringify(manifestCopy, null, 2) + "\n");
  const refused = await launch(tampered, false);
  const combined = `${refused.stderr}`;
  assert(refused.code !== 0 && refused.code !== "timeout", `tampered manifest launcher did not abort: exit ${refused.code} ${combined.slice(-300)}`);
  assert(/csv/i.test(combined) && /derivedSha256|mismatch/i.test(combined), `tampered manifest error does not name the field: ${JSON.stringify(combined.slice(-400))}`);

  // A tampered insertedLine is rejected as a broken manifest binding as well.
  const tamperedLine = path.join(out, "package-tampered-line");
  await rm(tamperedLine, { recursive: true, force: true });
  await cp(pkg, tamperedLine, { recursive: true });
  const manifestLinePath = path.join(tamperedLine, "adapters", "csv", "workbench-derivation.json");
  const manifestLineCopy = JSON.parse(await readFile(manifestLinePath, "utf8"));
  manifestLineCopy.insertedLine = '<script src="/other.js"></script>';
  await writeFile(manifestLinePath, JSON.stringify(manifestLineCopy, null, 2) + "\n");
  const refusedLine = await launch(tamperedLine, false);
  const combinedLine = `${refusedLine.stderr}`;
  assert(refusedLine.code !== 0 && refusedLine.code !== "timeout", `tampered insertedLine launcher did not abort: exit ${refusedLine.code} ${combinedLine.slice(-300)}`);
  assert(/insertedLine/i.test(combinedLine), `tampered insertedLine error does not name the field: ${JSON.stringify(combinedLine.slice(-400))}`);
  return { files: entries.length, csvAssets: 7, packagedServed: started.served, tamperedExit: refused.code, tamperedMessage: combined.trim().split(/\r?\n/).slice(-1)[0].slice(0, 300), tamperedLineExit: refusedLine.code };
});

// ---------- regressions ----------
await run("CSV-LAUNCH-15", "Increment-1 and increment-2 CSV batteries pass at this head", "US-006", async () => {
  const regBase = [
    ["scripts/check-csv.mjs", "reg-csv", "csv-report.json", 17],
    ["scripts/check-csv-calc.mjs", "reg-csv-calc", "csv-calc-report.json", 13],
  ];
  const results = {};
  for (const [script, dir, reportFile, expectedTotal] of regBase) {
    const target = path.join(out, dir);
    await rm(target, { recursive: true, force: true });
    const args = [path.join(root, script), target];
    if (opt.browser) args.push("--browser", "--playwright-module", path.resolve(opt["playwright-module"]));
    const r = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 900000 });
    let rep;
    try { rep = JSON.parse(await readFile(path.join(target, reportFile), "utf8")); }
    catch { throw Error(`${script} produced no report (exit ${r.status}): ${(r.stderr || "").slice(-500)}`); }
    const counts = { total: rep.summary.total, pass: rep.summary.pass, fail: rep.summary.fail, unrun: rep.summary.unrun };
    assert(r.status === 0 && counts.fail === 0, `${script} failed: ${JSON.stringify(counts)} ${(r.stderr || "").slice(-400)}`);
    assert(counts.total === expectedTotal, `${script} total ${counts.total} != ${expectedTotal}`);
    if (opt.browser) assert(counts.unrun === 0, `${script} reported ${counts.unrun} unrun row(s) in browser mode`);
    results[script] = { counts, reportSha256: sha(await readFile(path.join(target, reportFile))) };
  }
  return results;
});

// ---------- self-check ----------
await run("CSV-LAUNCH-16", "Self-check: battery tracked, clean tree, recorded hashes", "US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  assert(status === "", `worktree became dirty during verification:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-csv-launcher.mjs"]) === "scripts/check-csv-launcher.mjs", "battery is not tracked");
  const files = {};
  for (const p of ["adapters/csv/csv-workbench-adapter.js", "adapters/csv/derive.mjs", "adapters/csv/workbench-derivation.json",
    "workbenches/csv/csv-ui.js", "workbenches/csv/csv-core.js", "workbenches/csv/csv-calc.js", "workbenches/csv/index.html",
    "launcher/main.ts", "launcher/app.js", "launcher/index.html", "scripts/package-mg3.mjs", "scripts/check-csv-launcher.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, files };
});

// ---------- report ----------
report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
await mkdir(out, { recursive: true });
report.generatedAt = new Date().toISOString();
report.evidenceDir = out;
const reportPath = path.join(out, "csv-launcher-report.json");
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n");
const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(await readFile(reportPath))}`);
process.exit(hasFail ? 1 : 0);
