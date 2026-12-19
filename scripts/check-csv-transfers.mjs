#!/usr/bin/env node
// Independent battery for CSV Studio transfers (US-006 increment 4). Authored
// by the Architect; the launcher option/language-map edits and README/docs
// updates are the coder's. Browser rows run only with --browser and a local
// Playwright module; every row that cannot run is recorded unrun rather than
// inferred.
import { createHash } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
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
const usage = "node scripts/check-csv-transfers.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser --playwright-module <path>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out || out === root ||
    out.startsWith(root + path.sep) || !opt["peer-root"] || !path.isAbsolute(opt["peer-root"])) {
  console.error(usage);
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const BASE = "63e1a13ad5e8783153f89b5097c6b48387a7cdd0";
const AUTHORIZED = new Set([
  "launcher/app.js", "launcher/index.html", "launcher/transfer.ts", "contracts/v1/index.ts", "README.md", "docs/architecture.md",
  "docs/handoffs/csv-transfers.md", "docs/handoffs/structured-transfers.md", "docs/handoffs/structured-json-tree-edit.md", "docs/handoffs/csv-last-workspace.md", "docs/handoffs/structured-xml-tree-edit.md", "docs/handoffs/structured-html-tree-edit.md", "docs/handoffs/structured-serializers.md", "docs/handoffs/structured-json-schema.md", "docs/handoffs/structured-xml-schema.md",
  "scripts/check-csv-transfers.mjs", "scripts/check-structured-transfers.mjs", "scripts/check-structured-tree-edit.mjs", "scripts/check-csv-last-workspace.mjs", "scripts/check-structured-xml-tree-edit.mjs", "scripts/check-structured-html-tree-edit.mjs", "scripts/check-structured-serializers.mjs", "scripts/check-structured-json-schema.mjs", "scripts/check-structured-xml-schema.mjs",
  "launcher/main.ts", "scripts/package-mg3.mjs",
  "workbenches/csv/csv-core.js", "workbenches/csv/csv-ui.js", "workbenches/csv/index.html", "adapters/csv/workbench-derivation.json", "docs/handoffs/csv-schema-validation.md", "scripts/check-csv-schema-validation.mjs",
  "workbenches/structured/index.html", "workbenches/structured/structured-ui.js", "workbenches/structured/structured-core.js",
  "adapters/structured/workbench-derivation.json",
  "scripts/check-structured-launcher.mjs", "scripts/check-structured-editing.mjs",
  "scripts/check-structured-xml.mjs", "scripts/check-structured-html.mjs",
  "scripts/check-csv-launcher.mjs", "scripts/check-release-0.2.0.mjs", "scripts/check-release-0.3.0.mjs",
]);
const FROZEN = [
  "launcher/exec.ts", "launcher/exec.html", "launcher/exec.js",
  "adapters/csv/csv-workbench-adapter.js", "adapters/csv/derive.mjs", "adapters/notepad", "adapters/markdown", "adapters/notebook",
  "adapters/structured/structured-workbench-adapter.js", "adapters/structured/derive.mjs",
  "workbenches/csv/csv-calc.js", "model", "scripts/fixtures",
  "scripts/verify-pins.mjs", "scripts/release-rehearse.mjs",
  "scripts/check-structured.mjs", "scripts/check-csv.mjs", "scripts/check-csv-calc.mjs",
  "scripts/check-mg3.mjs", "scripts/check-mg4.mjs", "scripts/check-mg4-markdown.mjs",
  "scripts/check-mg4-notebook.mjs", "scripts/check-mg5.mjs", "scripts/check-mg6.mjs",
  "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs",
  "VERSION", "docs/release.md", "docs/handoffs/release-0.2.0.md",
  "opencode.json", "package.json", ".gitattributes",
];

await mkdir(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));
const readAt = (p, absRoot) => readFile(path.join(absRoot, p));

const report = {
  kind: "CSV Studio transfers independent verification battery",
  candidate: { root, head: null, tree: null, clean: null },
  requirements: ["US-001", "US-003", "US-004", "US-006"],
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

try {
  report.candidate.head = git(["rev-parse", "HEAD"]);
  report.candidate.tree = git(["rev-parse", "HEAD^{tree}"]);
  if (opt["expect-head"]) assert(report.candidate.head === opt["expect-head"], `HEAD ${report.candidate.head} != expected ${opt["expect-head"]}`);
} catch (e) { report.candidate.error = String(e.message || e); }

// ---------- identity, scope, frozen paths ----------
await run("CT-SELF-01", "Frozen identity, clean tree, scope, route and frozen-path boundary", "US-001, US-006", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean at start:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-csv-transfers.mjs"]) === "scripts/check-csv-transfers.mjs", "battery file is not tracked");
  assert(!report.candidate.error, `candidate identity error: ${report.candidate.error}`);
  const main = (await read("launcher/main.ts")).toString();
  const routes = [...new Set([...main.matchAll(/["'](\/api\/v1\/[^"']+)["']/g)].map((m) => m[1]))].sort();
  assert(eq(routes, ["/api/v1/read", "/api/v1/save"]), `main.ts API route literals changed: ${JSON.stringify(routes)}`);
  const changed = git(["diff", "--name-only", `${BASE}..HEAD`]).split(/\r?\n/).filter(Boolean);
  const outside = changed.filter((p) => !AUTHORIZED.has(p));
  assert(outside.length === 0, `paths outside the authorized set since ${BASE}: ${JSON.stringify(outside)}`);
  const frozenChanged = git(["diff", "--name-only", `${BASE}..HEAD`, "--", ...FROZEN]).split(/\r?\n/).filter(Boolean);
  assert(frozenChanged.length === 0, `frozen paths changed since ${BASE}: ${JSON.stringify(frozenChanged)}`);
  const files = {};
  for (const p of ["launcher/app.js", "launcher/index.html", "README.md", "docs/architecture.md",
    "scripts/check-csv-transfers.mjs", "scripts/check-csv-launcher.mjs", "scripts/check-structured-launcher.mjs",
    "scripts/check-structured-editing.mjs", "scripts/check-structured-xml.mjs", "scripts/check-structured-html.mjs",
    "scripts/check-release-0.2.0.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, changedPaths: changed, files };
});

// ---------- static shell/docs wiring ----------
await run("CT-STATIC-01", "Transfer selects, language map, and docs wiring", "US-006", async () => {
  const html = (await read("launcher/index.html")).toString("utf8");
  const selectBlock = (id) => {
    const m = new RegExp(`<select[^>]*id="${id}"[\\s\\S]*?<\\/select>`).exec(html);
    assert(m, `missing select #${id}`);
    return m[0];
  };
  for (const id of ["tr-source", "tr-target"]) {
    const block = selectBlock(id);
    const values = [...block.matchAll(/<option[^>]*value="([^"]+)"/g)].map((m) => m[1]).sort();
    for (const required of ["csv", "markdown", "notebook", "notepad"]) {
      assert(values.includes(required), `#${id} missing required option ${required}: ${JSON.stringify(values)}`);
    }
    assert(values.length === new Set(values).size, `#${id} has duplicate options: ${JSON.stringify(values)}`);
    for (const [value, label] of [["notepad", "Notepad"], ["markdown", "Markdown"], ["notebook", "Notebook"], ["csv", "CSV"]]) {
      assert(block.includes(`<option value="${value}">${label}</option>`), `#${id} missing option ${value}/${label}`);
    }
  }
  const appJs = (await read("launcher/app.js")).toString("utf8");
  const lang = /const TRANSFER_LANGUAGES\s*=\s*\{([^}]*)\};/.exec(appJs);
  assert(lang, "TRANSFER_LANGUAGES declaration missing");
  for (const pair of [['notepad', 'text'], ['markdown', 'markdown'], ['notebook', 'json'], ['csv', 'csv']]) {
    assert(new RegExp(`\\b${pair[0]}\\s*:\\s*"${pair[1]}"`).test(lang[1]), `TRANSFER_LANGUAGES missing ${pair[0]}: ${pair[1]}`);
  }
  for (const keep of ["wb-load", "md-load", "nb-load", "csv-load", "tr-run", "exec-run"]) {
    assert(html.includes(`id="${keep}"`), `existing shell id ${keep} is missing`);
  }
  const readme = (await read("README.md")).toString("utf8");
  assert(!/CSV is neither a transfer source nor a transfer target/i.test(readme), "README still says CSV is neither transfer source nor target");
  assert(/CSV workbench/i.test(readme) && /transfer/i.test(readme), "README does not describe CSV transfers");
  assert(/increments? 1-4|increment 4/i.test(readme), "README roadmap does not record CSV increment 4");
  const arch = (await read("docs/architecture.md")).toString("utf8");
  assert(arch.includes("csv-transfers.md#gate-evidence"), "architecture roadmap does not link the CSV transfers gate");
  assert(/increment[s]? 1-4|increment 4/i.test(arch), "architecture roadmap does not record CSV increment 4");
  const pkg = (await read("scripts/package-mg3.mjs")).toString("utf8");
  for (const p of ["launcher/app.js", "launcher/index.html"]) assert(pkg.includes(p), `package allowlist omits ${p}`);
  return { selects: 2, languageMap: 4 };
});


// ---------- contract app identity ----------
await run("CT-CONTRACT-01", "Contract CSV app identity for transfer and capability records", "US-003, US-006", async () => {
  const mod = await import(pathToFileURL(path.join(root, "contracts/v1/index.ts")).href);
  assert(typeof mod.parseContract === "function", "contracts/v1/index.ts must export parseContract");
  const text = (await read("contracts/v1/index.ts")).toString("utf8");
  assert(/export type App = [^;]*"csv"[^;]*;/.test(text), "App union does not include csv");
  const document = { schemaVersion: 1, kind: "document", id: "csv-contract-doc", revision: 1, dirty: false,
    format: "csv", source: { kind: "text", text: "a,b\n1,2\n", encoding: "utf-8", lineEndings: "lf" } };
  const transfer = (sourceApp, targetApp) => ({ schemaVersion: 1, kind: "transfer", transferId: "tr-csv-contract",
    sourceApp, targetApp, document, status: "pending" });
  for (const [sourceApp, targetApp] of [["csv", "notepad"], ["notepad", "csv"], ["csv", "markdown"],
    ["markdown", "csv"], ["csv", "notebook"], ["notebook", "csv"]]) {
    const parsed = mod.parseContract(transfer(sourceApp, targetApp));
    assert(parsed.sourceApp === sourceApp && parsed.targetApp === targetApp && parsed.kind === "transfer",
      "contract rejected csv pair " + sourceApp + "->" + targetApp);
  }
  const rejects = (input, label, pathName) => {
    let threw = null;
    try { mod.parseContract(input); } catch (e) { threw = e; }
    assert(threw && threw.code === "invalid-contract" && (!pathName || threw.path === pathName),
      label + " did not reject with invalid-contract" + (pathName ? " at " + pathName : "") + ": " + JSON.stringify(threw && { code: threw.code, path: threw.path }));
  };
  rejects(transfer("csv", "csv"), "csv->csv", "$.targetApp");
  rejects(transfer("csv", "unknown"), "csv->unknown");
  rejects(transfer("unknown", "csv"), "unknown->csv");
  const capability = (app) => ({ schemaVersion: 1, kind: "capability", app, formats: ["csv"], canSend: true, canReceive: true,
    acknowledgment: "durable", execution: "disabled" });
  assert(mod.parseContract(capability("csv")).app === "csv", "capability csv app rejected");
  rejects(capability("unknown"), "capability unknown");
  return { appUnionCsv: true, acceptedPairs: 6, rejected: ["csv->csv", "csv->unknown", "unknown->csv", "capability unknown"] };
});

// ---------- live browser stage ----------
const nbEnvelope = (name, content) => Buffer.from(JSON.stringify({
  format: "notebook-studio", formatVersion: 1, id: "nb_csv_transfer", name,
  cells: [{ id: "cell_1", type: "code", language: "python", content, executionCount: null }],
}, null, 2) + "\n", "utf8");
const fixtures = {
  "src/table.csv": Buffer.from("name,value\nalpha,1\nbeta,2\n", "utf8"),
  "src/envelope.csv": nbEnvelope("csv-to-nb.nb", "print('csv to notebook')"),
  "src/notes.txt": Buffer.from("a,b\ngamma,3\n", "utf8"),
  "src/doc.md": Buffer.from("a,b\ndelta,4\n", "utf8"),
  "src/demo.nb": nbEnvelope("demo.nb", "print('notebook to csv')"),
  "src/dirty.csv": Buffer.from("name,value\nalpha,1\nbeta,2\n", "utf8"),
};
const resetWorkspace = async (ws) => {
  for (const entry of await readdir(ws)) await rm(path.join(ws, entry), { recursive: true, force: true });
  for (const dir of ["src", "out"]) await mkdir(path.join(ws, dir), { recursive: true });
  for (const [name, bytes] of Object.entries(fixtures)) await writeFile(path.join(ws, name), bytes);
};
const W = {
  notepad: { prefix: "wb", label: "Notepad" },
  markdown: { prefix: "md", label: "Markdown" },
  notebook: { prefix: "nb", label: "Notebook" },
  csv: { prefix: "csv", label: "CSV" },
};
const pairs = [
  { source: "csv", target: "notepad", srcPath: "src/table.csv", dstPath: "out/csv-to-np.txt", bytes: fixtures["src/table.csv"] },
  { source: "csv", target: "markdown", srcPath: "src/table.csv", dstPath: "out/csv-to-md.md", bytes: fixtures["src/table.csv"] },
  { source: "csv", target: "notebook", srcPath: "src/envelope.csv", dstPath: "out/csv-to-nb.nb", bytes: fixtures["src/envelope.csv"] },
  { source: "notepad", target: "csv", srcPath: "src/notes.txt", dstPath: "out/np-to-csv.csv", bytes: fixtures["src/notes.txt"] },
  { source: "markdown", target: "csv", srcPath: "src/doc.md", dstPath: "out/md-to-csv.csv", bytes: fixtures["src/doc.md"] },
  { source: "notebook", target: "csv", srcPath: "src/demo.nb", dstPath: "out/nb-to-csv.csv", bytes: fixtures["src/demo.nb"] },
];

let live = { status: "unrun", reason: "browser battery not requested" };
if (opt.browser) {
  const allResults = { engines: {} };
  let activeEngine = null, activeStage = "setup";
  let browser = null, child = null, lines = null, baseDir = null;
  try {
    if (!opt["playwright-module"]) throw Error("--browser requires --playwright-module");
    const pw = await import(pathToFileURL(path.resolve(opt["playwright-module"])).href);
    baseDir = await mkdtemp(path.join(tmpdir(), "csv-transfers-"));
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
      page.setDefaultTimeout(25000);
      page.setDefaultNavigationTimeout(30000);
      const downloads = [];
      page.on("download", async (d) => { const p = await d.path().catch(() => null); downloads.push(p ? await readFile(p) : null); });
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
      const outcomes = {};
      const assertions = [];
      const check = (eng, name, ok, detail) => {
        assertions.push({ name, ok: Boolean(ok), detail });
        if (!ok) throw new Error(`${eng}: ${name}${detail !== undefined ? ": " + JSON.stringify(detail) : ""}`);
      };
      await page.goto(app.origin, { waitUntil: "domcontentloaded" });
      const attached = new Set();
      const ensureAttached = async (key) => {
        const p = W[key].prefix;
        if (attached.has(key)) return;
        await page.locator(`#${p}-load`).click();
        await page.waitForFunction((prefix) => (document.querySelector(`#${prefix}-status`)?.textContent || "").includes("Workbench connected"), p, { timeout: 25000 });
        attached.add(key);
      };
      const dirtyText = (key) => page.locator(`#${W[key].prefix}-dirty`).textContent();
      const tabCount = async (key) => {
        const m = /tabs open: (\d+)/.exec(await dirtyText(key));
        return m ? Number(m[1]) : null;
      };
      const openIn = async (key, rel) => {
        const p = W[key].prefix;
        await page.locator(`#${p}-path`).fill(rel);
        await page.locator(`#${p}-open`).click();
        await page.waitForFunction(([prefix, target]) => {
          const status = document.querySelector(`#${prefix}-status`)?.textContent || "";
          return status.includes(`Read ${target} through the service`);
        }, [p, rel], { timeout: 30000 });
        const base = rel.split("/").pop();
        await page.waitForFunction(([prefix, name]) => {
          const text = document.querySelector(`#${prefix}-dirty`)?.textContent || "";
          return text.includes(`"${name}"`);
        }, [p, base], { timeout: 20000 });
      };
      const transfer = async (srcKey, srcPath, tgtKey, dstPath) => {
        await page.locator("#tr-source").selectOption(srcKey);
        await page.locator("#tr-target").selectOption(tgtKey);
        await page.locator("#tr-src-path").fill(srcPath);
        await page.locator("#tr-path").fill(dstPath);
        const before = await page.locator("#tr-status").textContent();
        await page.locator("#tr-run").click();
        await page.waitForFunction(() => document.querySelector("#tr-run")?.disabled === true, null, { timeout: 15000 }).catch(() => {});
        await page.waitForFunction(() => document.querySelector("#tr-run")?.disabled === false, null, { timeout: 120000 });
        const after = await page.locator("#tr-status").textContent();
        if (after === before && !after.startsWith("Transfer committed")) throw Error(`${ename}: transfer did not report a terminal state: ${JSON.stringify(after)}`);
        return after;
      };
      const waitTargetTab = async (key, rel) => {
        const p = W[key].prefix;
        const base = rel.split("/").pop();
        await page.waitForFunction(([prefix, name]) => {
          const text = document.querySelector(`#${prefix}-dirty`)?.textContent || "";
          return text.includes(`"${name}"`);
        }, [p, base], { timeout: 20000 });
        return dirtyText(key);
      };

      // --- six ordered CSV/peer pairs ---
      activeStage = "pairs";
      const pairResults = {};
      for (const pair of pairs) {
        await ensureAttached(pair.source);
        await ensureAttached(pair.target);
        await openIn(pair.source, pair.srcPath);
        const key = `${pair.source}-to-${pair.target}`;
        const clean = `Transfer committed: ${pair.dstPath} (revision 1)`;
        const status = await transfer(pair.source, pair.srcPath, pair.target, pair.dstPath);
        check(ename, `${key} commits cleanly`, status === clean, status);
        const disk = await readFile(path.join(ws, pair.dstPath));
        check(ename, `${key} writes exact bytes`, disk.equals(pair.bytes), { diskBytes: disk.length, expected: pair.bytes.length });
        const targetLine = await waitTargetTab(pair.target, pair.dstPath);
        const targetClean = pair.target !== "csv" || /clean/.test(targetLine);
        check(ename, `${key} target tab appears${pair.target === "csv" ? " and is clean" : ""}`,
          targetLine.includes(`"${pair.dstPath.split("/").pop()}"`) && targetClean, targetLine);
        const tabsBeforeReplay = await tabCount(pair.target);
        const again = await transfer(pair.source, pair.srcPath, pair.target, pair.dstPath);
        check(ename, `${key} replay is clean`, again === clean, again);
        const replayDisk = await readFile(path.join(ws, pair.dstPath));
        check(ename, `${key} replay leaves bytes identical`, replayDisk.equals(pair.bytes));
        const tabsAfterReplay = await tabCount(pair.target);
        check(ename, `${key} replay adds no target tab`, tabsAfterReplay === tabsBeforeReplay, { tabsBeforeReplay, tabsAfterReplay });
        pairResults[key] = { status, bytes: disk.length, sha256: sha(disk), targetTab: targetLine, tabsBeforeReplay, tabsAfterReplay };
      }
      check(ename, "no downloads during pair transfers", downloads.length === 0, downloads.length);
      outcomes.pairs = pairResults;

      // --- dirty CSV source guard and save-then-transfer ---
      activeStage = "dirty";
      await ensureAttached("csv");
      await ensureAttached("notepad");
      await openIn("csv", "src/dirty.csv");
      const csvFrame = () => {
        const f = page.frames().find((x) => x.url().startsWith(app.peerOrigin + "/csv-workbench.html"));
        if (!f) throw Error(`${ename}: CSV workbench frame not found`);
        return f;
      };
      const editedCsv = "name,value\nalpha,7\nbeta,8\n";
      await csvFrame().locator("#csv-source").waitFor({ timeout: 15000 });
      await csvFrame().locator("#csv-source").fill(editedCsv);
      await csvFrame().locator("#csv-apply-source").click();
      await page.waitForFunction(() => (document.querySelector("#csv-dirty")?.textContent || "").includes("DIRTY"), null, { timeout: 15000 });
      await page.locator("#tr-source").selectOption("csv");
      await page.locator("#tr-target").selectOption("notepad");
      await page.locator("#tr-src-path").fill("src/dirty.csv");
      await page.locator("#tr-path").fill("out/dirty-refused.txt");
      await page.locator("#tr-run").click();
      await page.waitForFunction(() => (document.querySelector("#tr-status")?.textContent || "").startsWith("Source is dirty; save it in CSV before transferring"), null, { timeout: 15000 });
      const dirtyStatus = await page.locator("#tr-status").textContent();
      let refusedWritten = true;
      try { await readFile(path.join(ws, "out/dirty-refused.txt")); } catch { refusedWritten = false; }
      check(ename, "dirty CSV source refuses transfer and writes nothing",
        dirtyStatus.includes("Source is dirty; save it in CSV before transferring, because transfers carry saved bytes.") && !refusedWritten,
        { dirtyStatus, refusedWritten });
      await page.locator("#csv-save").click();
      await page.waitForFunction(() => (document.querySelector("#csv-status")?.textContent || "").startsWith("Saved src/dirty.csv:"), null, { timeout: 30000 });
      await page.waitForFunction(() => /clean/.test(document.querySelector("#csv-dirty")?.textContent || ""), null, { timeout: 15000 });
      const afterSaveStatus = await transfer("csv", "src/dirty.csv", "notepad", "out/dirty-refused.txt");
      const dirtyDisk = await readFile(path.join(ws, "out/dirty-refused.txt"), "utf8");
      check(ename, "save clears dirty and retry transfers the edited bytes",
        afterSaveStatus === "Transfer committed: out/dirty-refused.txt (revision 1)" && dirtyDisk === editedCsv,
        { afterSaveStatus, dirtyDisk });
      await waitTargetTab("notepad", "out/dirty-refused.txt");
      outcomes.dirty = { refused: true, refusedWritten: false, savedTransfer: afterSaveStatus, bytesMatch: dirtyDisk === editedCsv };

      // --- same-app rejection ---
      activeStage = "same";
      await page.locator("#tr-source").selectOption("csv");
      await page.locator("#tr-target").selectOption("csv");
      await page.locator("#tr-src-path").fill("src/table.csv");
      await page.locator("#tr-path").fill("out/self.csv");
      await page.locator("#tr-run").click();
      await page.waitForFunction(() => document.querySelector("#tr-status")?.textContent === "Transfer failed: source and target workbench must be different apps.", null, { timeout: 15000 });
      const sameStatus = await page.locator("#tr-status").textContent();
      let selfWritten = true;
      try { await readFile(path.join(ws, "out/self.csv")); } catch { selfWritten = false; }
      check(ename, "CSV to CSV is rejected before writing", !selfWritten && sameStatus === "Transfer failed: source and target workbench must be different apps.", { sameStatus, selfWritten });
      outcomes.same = { rejected: true, written: false };
      check(ename, "no downloads during dirty/same stages", downloads.length === 0, downloads.length);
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
  ["CT-PAIRS-01", "Six ordered CSV/peer pairs transfer exact saved bytes, open target tabs, and replay cleanly", "US-003, US-004, US-006", "pairs"],
  ["CT-DIRTY-01", "Dirty CSV source refusal and save-then-transfer", "US-003, US-006", "dirty"],
  ["CT-SAME-01", "CSV to CSV same-app transfer rejection", "US-006", "same"],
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
  skip("CT-BRW-01", "Chromium live behavior", "US-006", "browser battery not run (--browser omitted)");
  skip("CT-BRW-02", "Firefox live behavior", "US-006", "browser battery not run (--browser omitted)");
} else {
  for (const [id, name, req, key] of browserRows) {
    const values = Object.entries(live.results?.engines || {}).map(([engine, result]) => ({ engine, detail: result[key] }));
    const failedHere = live.status === "fail" && live.failedStage === key;
    const status = browserRowStatus(failedHere, values);
    row(id, name, req, status, status === "pass"
      ? Object.fromEntries(values.map((v) => [v.engine, v.detail]))
      : { reason: values.length === 0 ? (live.reason || "no browser engine produced a result") : failedHere ? live.reason : "required browser assertion not completed in both engines", failedEngine: live.failedEngine, completed: Object.fromEntries(values.filter((v) => v.detail).map((v) => [v.engine, v.detail])) });
  }
  for (const [id, name, key] of [["CT-BRW-01", "Chromium live behavior", "chromium"], ["CT-BRW-02", "Firefox live behavior", "firefox"]]) {
    const detail = live.results?.engines?.[key];
    const failedHere = live.status === "fail" && live.failedEngine === key;
    const status = detail ? "pass" : failedHere ? "fail" : "unrun";
    row(id, name, "US-006", status, status === "pass" ? { stages: Object.keys(detail), noPageErrors: detail.noPageErrors === true }
      : { reason: failedHere ? live.reason : (live.reason || "this engine did not complete"), failedStage: failedHere ? live.failedStage : undefined });
  }
}
report.live = live.status === "pass" ? { status: "pass" } : { status: live.status, reason: live.reason, failedStage: live.failedStage, failedEngine: live.failedEngine };


// ---------- CSV journal records and recovery ----------
await run("CT-JOURNAL-01", "CSV journal record same-id replay and before-receipt crash recovery", "US-003, US-006", async () => {
  const startLauncher = async (ws, env) => {
    const c = spawn(process.execPath, [path.join(root, "launcher/main.ts"), "--peer-root", peerRoot, "--workspace", ws, "--close-on-stdin-end"],
      { cwd: root, env: { ...process.env, ...(env || {}) }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const l = createInterface({ input: c.stdout });
    let err = "";
    c.stderr.on("data", (b) => { if (err.length < 5000) err += b.toString(); });
    const closed = new Promise((resolve) => c.once("close", (code, signal) => resolve({ code, signal })));
    const readyLine = await Promise.race([
      new Promise((resolve, reject) => { l.once("line", resolve); c.once("error", reject); }),
      delay(30000).then(() => { throw Error("journal launcher readiness timeout " + err); }),
      closed.then((x) => { throw Error("journal launcher exited " + JSON.stringify(x) + " " + err); }),
    ]);
    const app = JSON.parse(readyLine);
    const session = await fetch(app.origin + "/session.json").then((r) => r.json());
    const stop = async () => { try { c.stdin.end(); } catch {} await Promise.race([closed, delay(5000)]); try { c.kill(); } catch {} l.close(); };
    return { origin: app.origin, token: session.sessionToken, closed, stop, stderr: () => err };
  };
  const post = async (app, body) => {
    let res;
    try { res = await fetch(app.origin + "/api/v1/transfer", { method: "POST", headers: { "Content-Type": "application/json", Origin: app.origin, "X-Studio-Session": app.token }, body: JSON.stringify(body) }); }
    catch { return null; }
    let parsed = null; try { parsed = await res.json(); } catch {}
    return { status: res.status, body: parsed };
  };
  const doc = (text) => ({ schemaVersion: 1, kind: "document", id: "csv-journal-doc", revision: 1, dirty: false, format: "csv", language: "csv",
    source: { kind: "text", text, encoding: "utf-8", lineEndings: "lf" } });
  const transferBody = (id, target, text) => ({
    workspace: { schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace", relativePath: target },
    transfer: { schemaVersion: 1, kind: "transfer", transferId: id, sourceApp: "csv", targetApp: "notepad", document: doc(text), status: "pending" },
  });
  const jbase = path.join(out, "journal");
  const ws1 = path.join(jbase, "replay", "ws");
  const ws2 = path.join(jbase, "crash", "ws");
  await rm(path.join(jbase), { recursive: true, force: true });
  await mkdir(path.join(ws1, "out"), { recursive: true });
  await mkdir(path.join(ws2, "out"), { recursive: true });
  // 1) Commit + strict same-transferId replay for a CSV journal record.
  const app1 = await startLauncher(ws1);
  let receipt1;
  try {
    const text1 = "name,value\nalpha,1\n";
    const body1 = transferBody("tr-csv-journal-1", "out/replay.txt", text1);
    const first = await post(app1, body1);
    assert(first && first.status === 200 && first.body?.transfer?.status === "committed", "initial CSV journal transfer did not commit: " + JSON.stringify(first && { status: first.status, body: first.body }));
    receipt1 = first.body.transfer.receipt;
    const replay = await post(app1, body1);
    assert(replay && replay.status === 200 && JSON.stringify(replay.body.transfer.receipt) === JSON.stringify(receipt1),
      "same-transferId CSV replay failed: " + JSON.stringify(replay && { status: replay.status, body: replay.body, receipt1 }));
    const disk = await readFile(path.join(ws1, "out/replay.txt"), "utf8");
    assert(disk === text1, "CSV journal target bytes differ");
    const record = JSON.parse(await readFile(path.join(ws1, ".studio-state/transfers/tr-csv-journal-1.json"), "utf8"));
    assert(record.sourceApp === "csv" && record.targetApp === "notepad" && record.status === "committed" && record.receipt?.revision === 1, "CSV journal record shape: " + JSON.stringify(record));
  } finally { await app1.stop(); }
  // 2) Crash at before-receipt; restart must recognize the pending CSV record and recover committed.
  const text2 = "name,value\nbeta,2\n";
  const fault = await startLauncher(ws2, { STUDIO_TRANSFER_FAULT: "before-receipt" });
  const pendingPost = post(fault, transferBody("tr-csv-crash", "out/crash.txt", text2)).catch(() => null);
  const exit = await Promise.race([fault.closed, delay(20000).then(() => ({ timeout: true }))]);
  await pendingPost;
  assert(exit.code === 70, "before-receipt CSV crash expected exit 70, observed " + JSON.stringify(exit));
  const pendingRecord = JSON.parse(await readFile(path.join(ws2, ".studio-state/transfers/tr-csv-crash.json"), "utf8"));
  assert(pendingRecord.status === "pending" && pendingRecord.sourceApp === "csv" && !pendingRecord.receipt, "pending CSV crash record: " + JSON.stringify(pendingRecord));
  const restarted = await startLauncher(ws2);
  try {
    const recovered = JSON.parse(await readFile(path.join(ws2, ".studio-state/transfers/tr-csv-crash.json"), "utf8"));
    assert(recovered.status === "committed" && recovered.receipt?.revision === 1, "CSV crash recovery did not commit: " + JSON.stringify(recovered));
    assert((await readFile(path.join(ws2, "out/crash.txt"), "utf8")) === text2, "CSV crash recovery target bytes differ");
    const replay = await post(restarted, transferBody("tr-csv-crash", "out/crash.txt", text2));
    assert(replay && replay.status === 200 && JSON.stringify(replay.body.transfer.receipt) === JSON.stringify(recovered.receipt),
      "post-recovery CSV replay failed: " + JSON.stringify(replay && { status: replay.status, body: replay.body }));
  } finally { await restarted.stop(); }
  return { sameIdReplay: receipt1, crashExit: exit.code, recovered: "committed", journalRecognizesCsv: true };
});

// ---------- package ----------
await run("CT-PKG-01", "Deterministic package build and packaged shell CSV transfer wiring", "US-008", async () => {
  const build = async (label) => {
    const dir = path.join(out, `package-${label}`);
    await rm(dir, { recursive: true, force: true });
    const r = spawnSync(process.execPath, [path.join(root, "scripts/package-mg3.mjs"), dir], { cwd: root, encoding: "utf8", timeout: 120000 });
    assert(r.status === 0, `package build ${label} failed: ${(r.stderr || r.stdout).slice(-700)}`);
    const files = [];
    const walk = async (d) => {
      for (const e of await readdir(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) await walk(p); else files.push(path.relative(dir, p).replaceAll("\\", "/"));
      }
    };
    await walk(dir);
    files.sort();
    const manifestBytes = await readFile(path.join(dir, "release-manifest.json"));
    return { dir, files, manifestBytes, manifest: JSON.parse(manifestBytes.toString("utf8")) };
  };
  const a = await build("a"), b = await build("b");
  assert(a.manifestBytes.equals(b.manifestBytes), "release manifest differs between two builds");
  assert(eq(a.files, b.files), "package file list differs between builds");
  assert(a.files.length === 32, `package entries ${a.files.length}`);
  assert(Object.keys(a.manifest.files || {}).length === 31, `manifest hashed files ${Object.keys(a.manifest.files || {}).length}`);
  assert(a.manifest.version === "0.2.0", `manifest version ${a.manifest.version}`);
  assert(a.manifest.suite.revision === report.candidate.head && a.manifest.suite.tree === report.candidate.tree, "manifest suite identity mismatch");
  for (const name of ["launcher/app.js", "launcher/index.html"]) {
    assert(a.files.includes(name), `package omits ${name}`);
    assert(sha(await readFile(path.join(a.dir, name))) === sha(await read(name)), `package ${name} differs from repo`);
    assert(a.manifest.files[name] === sha(await readFile(path.join(a.dir, name))), `manifest hash mismatch for ${name}`);
  }
  const ws = path.join(out, "package-ws");
  await rm(ws, { recursive: true, force: true });
  await mkdir(ws, { recursive: true });
  const child = spawn(process.execPath, [path.join(a.dir, "launcher/main.ts"), "--peer-root", peerRoot, "--workspace", ws, "--close-on-stdin-end"],
    { cwd: a.dir, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const lines = createInterface({ input: child.stdout });
  let stderr = "";
  child.stderr.on("data", (b) => { if (stderr.length < 4000) stderr += b.toString(); });
  const closed = new Promise((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
  try {
    const readyLine = await Promise.race([
      new Promise((resolve, reject) => { lines.once("line", resolve); child.once("error", reject); }),
      delay(30000).then(() => { throw Error(`packaged readiness timeout ${stderr}`); }),
      closed.then((x) => { throw Error(`packaged exited ${JSON.stringify(x)} ${stderr}`); }),
    ]);
    const app = JSON.parse(readyLine);
    assert(app.origin.startsWith("http://127.0.0.1:"), `packaged origin ${app.origin}`);
    const shellRes = await fetch(app.origin + "/");
    const shellBytes = Buffer.from(await shellRes.arrayBuffer());
    const jsRes = await fetch(app.origin + "/app.js");
    const jsBytes = Buffer.from(await jsRes.arrayBuffer());
    assert(shellRes.status === 200 && jsRes.status === 200, `packaged shell statuses ${shellRes.status}/${jsRes.status}`);
    assert(shellBytes.equals(await read("launcher/index.html")), "packaged shell HTML differs from repo");
    assert(jsBytes.equals(await read("launcher/app.js")), "packaged app.js differs from repo");
    const shellText = shellBytes.toString("utf8");
    assert((shellText.match(/<option value="csv">CSV<\/option>/g) || []).length === 2, "packaged shell does not expose two CSV options");
    assert(/\bcsv\s*:\s*"csv"/.test(jsBytes.toString("utf8")), "packaged app.js lacks csv language mapping");
    return { entries: a.files.length, hashedFiles: Object.keys(a.manifest.files).length, manifestSha256: sha(a.manifestBytes),
      deterministic: true, version: a.manifest.version, suite: a.manifest.suite, shellCsvOptions: 2 };
  } finally {
    try { child.stdin.end(); } catch {}
    await Promise.race([closed, delay(5000)]);
    try { child.kill(); } catch {}
    lines.close();
  }
});

// ---------- accepted battery regressions ----------
const runBattery = async (id, name, script, targetName, reportName, argsExtra, checkCounts) => {
  const target = path.join(out, targetName);
  await rm(target, { recursive: true, force: true });
  const args = [path.join(root, script), target, ...argsExtra];
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 2400000 });
  let rep, bytes;
  try {
    bytes = await readFile(path.join(target, reportName));
    rep = JSON.parse(bytes.toString("utf8"));
  } catch { throw Error(`${script} produced no report (exit ${r.status}): ${(r.stderr || "").slice(-600)}`); }
  checkCounts(rep, r.status);
  return { summary: rep.summary, reportSha256: sha(bytes) };
};

await run("CT-REG-01", "Accepted CSV launcher battery passes at this head", "US-006", async () => {
  const args = ["--peer-root", peerRoot];
  if (opt.browser) args.push("--browser", "--playwright-module", path.resolve(opt["playwright-module"]));
  return runBattery("CT-REG-01", "csv launcher regression", "scripts/check-csv-launcher.mjs", "reg-csv-launcher", "csv-launcher-report.json", args, (rep, status) => {
    const c = rep.summary;
    assert(status === 0 && c.fail === 0 && (c.blocked || 0) === 0, `CSV launcher battery failed: ${JSON.stringify(c)}`);
    if (opt.browser) assert(c.pass === 16 && (c.unrun || 0) === 0, `CSV launcher counts unexpected: ${JSON.stringify(c)}`);
    else assert((c.pass || 0) + (c.unrun || 0) === 16, `CSV launcher counts unexpected: ${JSON.stringify(c)}`);
  });
});

await run("CT-REG-02", "Accepted MG5 service battery passes at this head (browser rows unrun)", "US-003", async () => {
  return runBattery("CT-REG-02", "mg5 service regression", "scripts/check-mg5.mjs", "reg-mg5", "mg5-report.json", ["--peer-root", peerRoot], (rep, status) => {
    const c = rep.summary;
    assert(status === 0 && c.fail === 0 && (c.blocked || 0) === 0, `MG5 battery failed: ${JSON.stringify(c)}`);
    const required = ["MG5-ID-01", "MG5-JRN-01", "MG5-DUR-01", "MG5-DUP-01", "MG5-CON-01", "MG5-BND-01", "MG5-LEG-01", "MG5-PKG-01", "MG5-SELF-01"];
    for (const id of required) {
      const row = rep.checks.find((x) => x.id === id);
      assert(row && row.status === "pass", `${id} is not pass: ${JSON.stringify(row && row.status)}`);
    }
    const unplanned = (rep.checks || []).filter((x) => x.status === "fail" || x.status === "blocked");
    assert(unplanned.length === 0, `unexpected non-unrun rows: ${JSON.stringify(unplanned.map((x) => x.id))}`);
  });
});

await run("CT-REG-03", "Accepted structured HTML/XML/JSON battery passes scope at this head (Node rows)", "US-007", async () => {
  return runBattery("CT-REG-03", "structured regression", "scripts/check-structured-html.mjs", "reg-structured", "structured-html-report.json", [], (rep, status) => {
    const c = rep.summary;
    assert(status === 0 && c.fail === 0 && (c.blocked || 0) === 0, `structured HTML battery failed: ${JSON.stringify(c)}`);
    const total = (c.pass || 0) + (c.unrun || 0);
    assert(total === 19 && (c.fail || 0) === 0, `structured HTML counts unexpected: ${JSON.stringify(c)}`);
  });
});

await run("CT-REG-04", "Accepted contracts battery passes at this head", "US-003", async () => {
  const r = spawnSync(process.execPath, [path.join(root, "scripts/check-contracts.mjs"), "--peer-root", peerRoot], { cwd: root, encoding: "utf8", timeout: 120000 });
  let rep;
  try { rep = JSON.parse(r.stdout); } catch { throw Error("check-contracts produced no JSON (exit " + r.status + "): " + (r.stderr || r.stdout || "").slice(-500)); }
  const failed = (rep.checks || []).filter((c) => c.status !== "pass");
  assert(r.status === 0 && failed.length === 0, "check-contracts failed: " + JSON.stringify(failed.slice(0, 5)));
  return { checks: rep.checks.length, statuses: [...new Set(rep.checks.map((c) => c.status))], suiteRevision: rep.suiteRevision };
});

// ---------- final self ----------
await run("CT-SELF-02", "Worktree still clean; battery bytes tracked and unchanged", "US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  assert(status === "", `worktree became dirty during verification:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-csv-transfers.mjs"]) === "scripts/check-csv-transfers.mjs", "battery is not tracked");
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, batterySha256: sha(await read("scripts/check-csv-transfers.mjs")) };
});

// ---------- report ----------
report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
const reportPath = path.join(out, "csv-transfers-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.blocked} blocked / ${report.summary.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(await readFile(reportPath))}`);
process.exit(hasFail ? 1 : 0);
