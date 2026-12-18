#!/usr/bin/env node
// Independent battery for Structured Studio transfers (US-007 increment 6).
// Authored by the Architect; launcher/contract/docs edits are coder-authored.
// Browser rows run only with --browser and a local Playwright module; every row
// that cannot run is recorded unrun rather than inferred.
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
const usage = "node scripts/check-structured-transfers.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser --playwright-module <path>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out || out === root ||
    out.startsWith(root + path.sep) || !opt["peer-root"] || !path.isAbsolute(opt["peer-root"])) {
  console.error(usage);
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const BASE = "544feb44ce996aa936cc2ebe0aca19915886c648";
const AUTHORIZED = new Set([
  "launcher/app.js", "launcher/index.html", "launcher/transfer.ts", "contracts/v1/index.ts", "README.md", "docs/architecture.md",
  "docs/handoffs/structured-transfers.md", "docs/handoffs/structured-json-tree-edit.md", "docs/handoffs/csv-last-workspace.md", "docs/handoffs/structured-xml-tree-edit.md", "docs/handoffs/structured-html-tree-edit.md", "docs/handoffs/structured-serializers.md", "docs/handoffs/structured-json-schema.md", "docs/handoffs/structured-xml-schema.md",
  "scripts/check-structured-transfers.mjs", "scripts/check-structured-tree-edit.mjs", "scripts/check-csv-last-workspace.mjs", "scripts/check-structured-xml-tree-edit.mjs", "scripts/check-structured-html-tree-edit.mjs", "scripts/check-structured-serializers.mjs", "scripts/check-structured-json-schema.mjs", "scripts/check-structured-xml-schema.mjs",
  "launcher/main.ts", "scripts/package-mg3.mjs",
  "workbenches/structured/index.html", "workbenches/structured/structured-ui.js", "workbenches/structured/structured-core.js",
  "adapters/structured/workbench-derivation.json",
  "scripts/check-structured-launcher.mjs", "scripts/check-structured-editing.mjs",
  "scripts/check-structured-xml.mjs", "scripts/check-structured-html.mjs",
  "scripts/check-csv-launcher.mjs", "scripts/check-csv-transfers.mjs", "scripts/check-release-0.2.0.mjs", "scripts/check-release-0.3.0.mjs",
]);
const FROZEN = [
  "launcher/exec.ts", "launcher/exec.html", "launcher/exec.js",
  "adapters/csv", "adapters/notepad", "adapters/markdown", "adapters/notebook",
  "adapters/structured/structured-workbench-adapter.js", "adapters/structured/derive.mjs",
  "workbenches/csv", "model", "scripts/fixtures",
  "scripts/verify-pins.mjs", "scripts/release-rehearse.mjs",
  "scripts/check-structured.mjs", "scripts/check-csv.mjs", "scripts/check-csv-calc.mjs",
  "scripts/check-mg3.mjs", "scripts/check-mg4.mjs", "scripts/check-mg4-markdown.mjs",
  "scripts/check-mg4-notebook.mjs", "scripts/check-mg5.mjs", "scripts/check-mg6.mjs",
  "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs",
  "VERSION", "docs/release.md", "docs/handoffs/release-0.2.0.md", "docs/handoffs/csv-transfers.md",
  "opencode.json", "package.json", ".gitattributes",
];

await mkdir(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));

const report = {
  kind: "Structured Studio transfers independent verification battery",
  candidate: { root, head: null, tree: null, clean: null },
  requirements: ["US-001", "US-003", "US-004", "US-005", "US-007"],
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
await run("ST-SELF-01", "Frozen identity, clean tree, scope, route and frozen-path boundary", "US-001, US-007", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean at start:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-transfers.mjs"]) === "scripts/check-structured-transfers.mjs", "battery file is not tracked");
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
  for (const p of ["launcher/app.js", "launcher/index.html", "launcher/transfer.ts", "contracts/v1/index.ts",
    "README.md", "docs/architecture.md", "scripts/check-structured-transfers.mjs", "scripts/check-csv-transfers.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, changedPaths: changed, files };
});

// ---------- static shell/docs wiring ----------
await run("ST-STATIC-01", "Transfer selects, language map, and docs wiring", "US-007", async () => {
  const html = (await read("launcher/index.html")).toString("utf8");
  const selectBlock = (id) => {
    const m = new RegExp(`<select[^>]*id="${id}"[\\s\\S]*?<\\/select>`).exec(html);
    assert(m, `missing select #${id}`);
    return m[0];
  };
  for (const id of ["tr-source", "tr-target"]) {
    const block = selectBlock(id);
    const values = [...block.matchAll(/<option[^>]*value="([^"]+)"/g)].map((m) => m[1]).sort();
    assert(eq(values, ["csv", "markdown", "notebook", "notepad", "structured"]), `#${id} options changed: ${JSON.stringify(values)}`);
    for (const [value, label] of [["notepad", "Notepad"], ["markdown", "Markdown"], ["notebook", "Notebook"], ["csv", "CSV"], ["structured", "Structured"]]) {
      assert(block.includes(`<option value="${value}">${label}</option>`), `#${id} missing option ${value}/${label}`);
    }
  }
  const appJs = (await read("launcher/app.js")).toString("utf8");
  const lang = /const TRANSFER_LANGUAGES\s*=\s*\{([^}]*)\};/.exec(appJs);
  assert(lang, "TRANSFER_LANGUAGES declaration missing");
  for (const pair of [['notepad', 'text'], ['markdown', 'markdown'], ['notebook', 'json'], ['csv', 'csv'], ['structured', 'structured']]) {
    assert(new RegExp(`\\b${pair[0]}\\s*:\\s*"${pair[1]}"`).test(lang[1]), `TRANSFER_LANGUAGES missing ${pair[0]}: ${pair[1]}`);
  }
  for (const keep of ["wb-load", "md-load", "nb-load", "csv-load", "sst-load", "tr-run", "exec-run"]) {
    assert(html.includes(`id="${keep}"`), `existing shell id ${keep} is missing`);
  }
  const readme = (await read("README.md")).toString("utf8");
  assert(!/Structured is neither a transfer source nor a transfer target/i.test(readme), "README still says Structured is neither transfer source nor target");
  assert(/Structured workbench/i.test(readme) && /transfer/i.test(readme), "README does not describe Structured transfers");
  assert(/increments? 1-6|increment 6/i.test(readme), "README roadmap does not record Structured increment 6");
  const arch = (await read("docs/architecture.md")).toString("utf8");
  assert(arch.includes("structured-transfers.md#gate-evidence"), "architecture roadmap does not link the Structured transfers gate");
  assert(/increment[s]? 1-6|increment 6/i.test(arch), "architecture roadmap does not record Structured increment 6");
  const pkg = (await read("scripts/package-mg3.mjs")).toString("utf8");
  for (const p of ["launcher/app.js", "launcher/index.html", "launcher/transfer.ts", "contracts/v1/index.ts"]) assert(pkg.includes(p), `package allowlist omits ${p}`);
  return { selects: 2, options: 5, languageMap: 5 };
});

// ---------- contract app identity ----------
await run("ST-CONTRACT-01", "Contract Structured app identity for transfer and capability records", "US-003, US-007", async () => {
  const mod = await import(pathToFileURL(path.join(root, "contracts/v1/index.ts")).href);
  assert(typeof mod.parseContract === "function", "contracts/v1/index.ts must export parseContract");
  const text = (await read("contracts/v1/index.ts")).toString("utf8");
  assert(/export type App = "notepad" \| "markdown" \| "notebook" \| "csv" \| "structured";/.test(text), "App union does not include structured");
  const document = { schemaVersion: 1, kind: "document", id: "structured-contract-doc", revision: 1, dirty: false,
    format: "json", language: "structured", source: { kind: "text", text: "{\"name\":\"alpha\"}\n", encoding: "utf-8", lineEndings: "lf" } };
  const transfer = (sourceApp, targetApp) => ({ schemaVersion: 1, kind: "transfer", transferId: "tr-structured-contract",
    sourceApp, targetApp, document, status: "pending" });
  for (const [sourceApp, targetApp] of [["structured", "notepad"], ["notepad", "structured"], ["structured", "markdown"],
    ["markdown", "structured"], ["structured", "notebook"], ["notebook", "structured"], ["structured", "csv"], ["csv", "structured"]]) {
    const parsed = mod.parseContract(transfer(sourceApp, targetApp));
    assert(parsed.sourceApp === sourceApp && parsed.targetApp === targetApp && parsed.kind === "transfer",
      "contract rejected structured pair " + sourceApp + "->" + targetApp);
  }
  const rejects = (input, label, pathName) => {
    let threw = null;
    try { mod.parseContract(input); } catch (e) { threw = e; }
    assert(threw && threw.code === "invalid-contract" && (!pathName || threw.path === pathName),
      label + " did not reject with invalid-contract" + (pathName ? " at " + pathName : "") + ": " + JSON.stringify(threw && { code: threw.code, path: threw.path }));
  };
  rejects(transfer("structured", "structured"), "structured->structured", "$.targetApp");
  rejects(transfer("structured", "unknown"), "structured->unknown");
  rejects(transfer("unknown", "structured"), "unknown->structured");
  const capability = (app) => ({ schemaVersion: 1, kind: "capability", app, formats: ["json"], canSend: true, canReceive: true,
    acknowledgment: "durable", execution: "disabled" });
  assert(mod.parseContract(capability("structured")).app === "structured", "capability structured app rejected");
  rejects(capability("unknown"), "capability unknown");
  return { appUnionStructured: true, acceptedPairs: 8, rejected: ["structured->structured", "structured->unknown", "unknown->structured", "capability unknown"] };
});

// ---------- live browser stage ----------
const nbEnvelope = (name, content) => Buffer.from(JSON.stringify({
  format: "notebook-studio", formatVersion: 1, id: "nb_structured_transfer", name,
  cells: [{ id: "cell_1", type: "code", language: "python", content, executionCount: null }],
}, null, 2) + "\n", "utf8");
const fixtures = {
  "src/data.json": Buffer.from('{"name":"alpha"}\n', "utf8"),
  "src/data.xml": Buffer.from('<r a="1"><c>t</c></r>\n', "utf8"),
  "src/book.json": nbEnvelope("st-to-nb.nb", "print('structured to notebook')"),
  "src/note.txt": Buffer.from('{"name":"beta"}\n', "utf8"),
  "src/doc.md": Buffer.from('<r a="1"><c>t</c></r>\n', "utf8"),
  "src/demo.nb": nbEnvelope("demo.nb", "print('notebook to structured')"),
  "src/table.csv": Buffer.from('{"name":"gamma"}\n', "utf8"),
  "src/dirty.json": Buffer.from('{"name":"before"}\n', "utf8"),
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
  structured: { prefix: "sst", label: "Structured" },
};
const pairs = [
  { source: "structured", target: "notepad", srcPath: "src/data.json", dstPath: "out/st-to-np.txt", bytes: fixtures["src/data.json"] },
  { source: "structured", target: "markdown", srcPath: "src/data.xml", dstPath: "out/st-to-md.md", bytes: fixtures["src/data.xml"] },
  { source: "structured", target: "notebook", srcPath: "src/book.json", dstPath: "out/st-to-nb.nb", bytes: fixtures["src/book.json"] },
  { source: "structured", target: "csv", srcPath: "src/data.json", dstPath: "out/st-to-csv.csv", bytes: fixtures["src/data.json"] },
  { source: "notepad", target: "structured", srcPath: "src/note.txt", dstPath: "out/np-to-st.json", bytes: fixtures["src/note.txt"] },
  { source: "markdown", target: "structured", srcPath: "src/doc.md", dstPath: "out/md-to-st.xml", bytes: fixtures["src/doc.md"] },
  { source: "notebook", target: "structured", srcPath: "src/demo.nb", dstPath: "out/nb-to-st.json", bytes: fixtures["src/demo.nb"] },
  { source: "csv", target: "structured", srcPath: "src/table.csv", dstPath: "out/csv-to-st.json", bytes: fixtures["src/table.csv"] },
];

let live = { status: "unrun", reason: "browser battery not requested" };
if (opt.browser) {
  const allResults = { engines: {} };
  let activeEngine = null, activeStage = "setup";
  let browser = null, child = null, lines = null, baseDir = null;
  try {
    if (!opt["playwright-module"]) throw Error("--browser requires --playwright-module");
    const pw = await import(pathToFileURL(path.resolve(opt["playwright-module"])).href);
    baseDir = await mkdtemp(path.join(tmpdir(), "structured-transfers-"));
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

      // --- eight ordered Structured/other-app pairs ---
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
        const targetClean = !["csv", "structured"].includes(pair.target) || /clean/.test(targetLine);
        check(ename, `${key} target tab appears${["csv", "structured"].includes(pair.target) ? " and is clean" : ""}`,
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

      // --- dirty Structured source guard and save-then-transfer ---
      activeStage = "dirty";
      await ensureAttached("structured");
      await ensureAttached("notepad");
      await openIn("structured", "src/dirty.json");
      const structuredFrame = () => {
        const f = page.frames().find((x) => x.url().startsWith(app.peerOrigin + "/structured-workbench.html"));
        if (!f) throw Error(`${ename}: Structured workbench frame not found`);
        return f;
      };
      const editedJson = '{"name":"after"}\n';
      await structuredFrame().locator("#st-edit").waitFor({ timeout: 15000 });
      await structuredFrame().locator("#st-edit").fill(editedJson);
      await structuredFrame().locator("#st-apply-edit").click();
      await structuredFrame().waitForFunction((t) => { const s = window.structuredStudio.getState(); return s.source === t && s.dirty === true; }, editedJson, { timeout: 15000 });
      await page.waitForFunction(() => (document.querySelector("#sst-dirty")?.textContent || "").includes("DIRTY"), null, { timeout: 15000 });
      await page.locator("#tr-source").selectOption("structured");
      await page.locator("#tr-target").selectOption("notepad");
      await page.locator("#tr-src-path").fill("src/dirty.json");
      await page.locator("#tr-path").fill("out/dirty-refused.txt");
      await page.locator("#tr-run").click();
      await page.waitForFunction(() => (document.querySelector("#tr-status")?.textContent || "").startsWith("Source is dirty; save it in Structured before transferring"), null, { timeout: 15000 });
      const dirtyStatus = await page.locator("#tr-status").textContent();
      let refusedWritten = true;
      try { await readFile(path.join(ws, "out/dirty-refused.txt")); } catch { refusedWritten = false; }
      check(ename, "dirty Structured source refuses transfer and writes nothing",
        dirtyStatus.includes("Source is dirty; save it in Structured before transferring, because transfers carry saved bytes.") && !refusedWritten,
        { dirtyStatus, refusedWritten });
      await page.locator("#sst-save").click();
      await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").startsWith("Saved src/dirty.json:"), null, { timeout: 30000 });
      await page.waitForFunction(() => /clean/.test(document.querySelector("#sst-dirty")?.textContent || ""), null, { timeout: 20000 });
      const afterSaveStatus = await transfer("structured", "src/dirty.json", "notepad", "out/dirty-refused.txt");
      const dirtyDisk = await readFile(path.join(ws, "out/dirty-refused.txt"), "utf8");
      check(ename, "save clears dirty and retry transfers the edited bytes",
        afterSaveStatus === "Transfer committed: out/dirty-refused.txt (revision 1)" && dirtyDisk === editedJson,
        { afterSaveStatus, dirtyDisk });
      await waitTargetTab("notepad", "out/dirty-refused.txt");
      outcomes.dirty = { refused: true, refusedWritten: false, savedTransfer: afterSaveStatus, bytesMatch: dirtyDisk === editedJson };

      // --- same-app rejection ---
      activeStage = "same";
      await page.locator("#tr-source").selectOption("structured");
      await page.locator("#tr-target").selectOption("structured");
      await page.locator("#tr-src-path").fill("src/data.json");
      await page.locator("#tr-path").fill("out/self.json");
      await page.locator("#tr-run").click();
      await page.waitForFunction(() => document.querySelector("#tr-status")?.textContent === "Transfer failed: source and target workbench must be different apps.", null, { timeout: 15000 });
      const sameStatus = await page.locator("#tr-status").textContent();
      let selfWritten = true;
      try { await readFile(path.join(ws, "out/self.json")); } catch { selfWritten = false; }
      check(ename, "Structured to Structured is rejected before writing", !selfWritten && sameStatus === "Transfer failed: source and target workbench must be different apps.", { sameStatus, selfWritten });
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
  ["ST-PAIRS-01", "Eight ordered Structured/other-app pairs transfer exact saved bytes, open target tabs, and replay cleanly", "US-003, US-004, US-007", "pairs"],
  ["ST-DIRTY-01", "Dirty Structured source refusal and save-then-transfer", "US-003, US-007", "dirty"],
  ["ST-SAME-01", "Structured to Structured same-app transfer rejection", "US-007", "same"],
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
  skip("ST-BRW-01", "Chromium live behavior", "US-007", "browser battery not run (--browser omitted)");
  skip("ST-BRW-02", "Firefox live behavior", "US-007", "browser battery not run (--browser omitted)");
} else {
  for (const [id, name, req, key] of browserRows) {
    const values = Object.entries(live.results?.engines || {}).map(([engine, result]) => ({ engine, detail: result[key] }));
    const failedHere = live.status === "fail" && live.failedStage === key;
    const status = browserRowStatus(failedHere, values);
    row(id, name, req, status, status === "pass"
      ? Object.fromEntries(values.map((v) => [v.engine, v.detail]))
      : { reason: values.length === 0 ? (live.reason || "no browser engine produced a result") : failedHere ? live.reason : "required browser assertion not completed in both engines", failedEngine: live.failedEngine, completed: Object.fromEntries(values.filter((v) => v.detail).map((v) => [v.engine, v.detail])) });
  }
  for (const [id, name, key] of [["ST-BRW-01", "Chromium live behavior", "chromium"], ["ST-BRW-02", "Firefox live behavior", "firefox"]]) {
    const detail = live.results?.engines?.[key];
    const failedHere = live.status === "fail" && live.failedEngine === key;
    const status = detail ? "pass" : failedHere ? "fail" : "unrun";
    row(id, name, "US-007", status, status === "pass" ? { stages: Object.keys(detail), noPageErrors: detail.noPageErrors === true }
      : { reason: failedHere ? live.reason : (live.reason || "this engine did not complete"), failedStage: failedHere ? live.failedStage : undefined });
  }
}
report.live = live.status === "pass" ? { status: "pass" } : { status: live.status, reason: live.reason, failedStage: live.failedStage, failedEngine: live.failedEngine };

// ---------- Structured journal records and recovery ----------
await run("ST-JOURNAL-01", "Structured journal record same-id replay and before-receipt crash recovery", "US-003, US-007", async () => {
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
    return { origin: app.origin, token: session.sessionToken, closed, stop };
  };
  const post = async (app, body) => {
    let res;
    try { res = await fetch(app.origin + "/api/v1/transfer", { method: "POST", headers: { "Content-Type": "application/json", Origin: app.origin, "X-Studio-Session": app.token }, body: JSON.stringify(body) }); }
    catch { return null; }
    let parsed = null; try { parsed = await res.json(); } catch {}
    return { status: res.status, body: parsed };
  };
  const doc = (text) => ({ schemaVersion: 1, kind: "document", id: "structured-journal-doc", revision: 1, dirty: false, format: "json", language: "structured",
    source: { kind: "text", text, encoding: "utf-8", lineEndings: "lf" } });
  const transferBody = (id, target, text) => ({
    workspace: { schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace", relativePath: target },
    transfer: { schemaVersion: 1, kind: "transfer", transferId: id, sourceApp: "structured", targetApp: "notepad", document: doc(text), status: "pending" },
  });
  const jbase = path.join(out, "journal");
  const ws1 = path.join(jbase, "replay", "ws");
  const ws2 = path.join(jbase, "crash", "ws");
  await rm(jbase, { recursive: true, force: true });
  await mkdir(path.join(ws1, "out"), { recursive: true });
  await mkdir(path.join(ws2, "out"), { recursive: true });
  const app1 = await startLauncher(ws1);
  let receipt1;
  try {
    const text1 = '{"name":"alpha"}\n';
    const body1 = transferBody("tr-structured-journal-1", "out/replay.txt", text1);
    const first = await post(app1, body1);
    assert(first && first.status === 200 && first.body?.transfer?.status === "committed", "initial Structured journal transfer did not commit: " + JSON.stringify(first && { status: first.status, body: first.body }));
    receipt1 = first.body.transfer.receipt;
    const replay = await post(app1, body1);
    assert(replay && replay.status === 200 && JSON.stringify(replay.body.transfer.receipt) === JSON.stringify(receipt1),
      "same-transferId Structured replay failed: " + JSON.stringify(replay && { status: replay.status, body: replay.body, receipt1 }));
    const disk = await readFile(path.join(ws1, "out/replay.txt"), "utf8");
    assert(disk === text1, "Structured journal target bytes differ");
    const record = JSON.parse(await readFile(path.join(ws1, ".studio-state/transfers/tr-structured-journal-1.json"), "utf8"));
    assert(record.sourceApp === "structured" && record.targetApp === "notepad" && record.status === "committed" && record.receipt?.revision === 1, "Structured journal record shape: " + JSON.stringify(record));
  } finally { await app1.stop(); }
  const text2 = '{"name":"beta"}\n';
  const fault = await startLauncher(ws2, { STUDIO_TRANSFER_FAULT: "before-receipt" });
  const pendingPost = post(fault, transferBody("tr-structured-crash", "out/crash.txt", text2)).catch(() => null);
  const exit = await Promise.race([fault.closed, delay(20000).then(() => ({ timeout: true }))]);
  await pendingPost;
  assert(exit.code === 70, "before-receipt Structured crash expected exit 70, observed " + JSON.stringify(exit));
  const pendingRecord = JSON.parse(await readFile(path.join(ws2, ".studio-state/transfers/tr-structured-crash.json"), "utf8"));
  assert(pendingRecord.status === "pending" && pendingRecord.sourceApp === "structured" && !pendingRecord.receipt, "pending Structured crash record: " + JSON.stringify(pendingRecord));
  const restarted = await startLauncher(ws2);
  try {
    const recovered = JSON.parse(await readFile(path.join(ws2, ".studio-state/transfers/tr-structured-crash.json"), "utf8"));
    assert(recovered.status === "committed" && recovered.receipt?.revision === 1, "Structured crash recovery did not commit: " + JSON.stringify(recovered));
    assert((await readFile(path.join(ws2, "out/crash.txt"), "utf8")) === text2, "Structured crash recovery target bytes differ");
    const replay = await post(restarted, transferBody("tr-structured-crash", "out/crash.txt", text2));
    assert(replay && replay.status === 200 && JSON.stringify(replay.body.transfer.receipt) === JSON.stringify(recovered.receipt),
      "post-recovery Structured replay failed: " + JSON.stringify(replay && { status: replay.status, body: replay.body }));
  } finally { await restarted.stop(); }
  return { sameIdReplay: receipt1, crashExit: exit.code, recovered: "committed", journalRecognizesStructured: true };
});

// ---------- package ----------
await run("ST-PKG-01", "Deterministic package build and packaged shell Structured transfer wiring", "US-008", async () => {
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
  for (const name of ["launcher/app.js", "launcher/index.html", "launcher/transfer.ts", "contracts/v1/index.ts"]) {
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
    assert((shellText.match(/<option value="structured">Structured<\/option>/g) || []).length === 2, "packaged shell does not expose two Structured options");
    assert(/\bstructured\s*:\s*"structured"/.test(jsBytes.toString("utf8")), "packaged app.js lacks structured language mapping");
    return { entries: a.files.length, hashedFiles: Object.keys(a.manifest.files).length, manifestSha256: sha(a.manifestBytes),
      deterministic: true, version: a.manifest.version, suite: a.manifest.suite, shellStructuredOptions: 2 };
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

await run("ST-REG-01", "Accepted CSV transfers battery passes at this head (non-browser rows)", "US-006", async () => {
  return runBattery("ST-REG-01", "csv transfers regression", "scripts/check-csv-transfers.mjs", "reg-csv-transfers", "csv-transfers-report.json", ["--peer-root", peerRoot], (rep, status) => {
    const c = rep.summary;
    assert(status === 0 && c.fail === 0 && (c.blocked || 0) === 0, `CSV transfers battery failed: ${JSON.stringify(c)}`);
    for (const id of ["CT-SELF-01", "CT-STATIC-01", "CT-CONTRACT-01", "CT-JOURNAL-01", "CT-PKG-01", "CT-REG-01", "CT-REG-02", "CT-REG-03", "CT-REG-04", "CT-SELF-02"]) {
      const row = rep.checks.find((x) => x.id === id);
      assert(row && row.status === "pass", `${id} is not pass in CSV transfers regression: ${JSON.stringify(row && row.status)}`);
    }
    assert(Array.isArray(rep.checks) && rep.checks.length === 15, `CSV transfers rows ${rep.checks && rep.checks.length}`);
  });
});

await run("ST-REG-02", "Accepted contracts battery passes at this head", "US-003", async () => {
  const r = spawnSync(process.execPath, [path.join(root, "scripts/check-contracts.mjs"), "--peer-root", peerRoot], { cwd: root, encoding: "utf8", timeout: 120000 });
  let rep;
  try { rep = JSON.parse(r.stdout); } catch { throw Error("check-contracts produced no JSON (exit " + r.status + "): " + (r.stderr || r.stdout || "").slice(-500)); }
  const failed = (rep.checks || []).filter((c) => c.status !== "pass");
  assert(r.status === 0 && failed.length === 0, "check-contracts failed: " + JSON.stringify(failed.slice(0, 5)));
  return { checks: rep.checks.length, statuses: [...new Set(rep.checks.map((c) => c.status))], suiteRevision: rep.suiteRevision };
});

// ---------- final self ----------
await run("ST-SELF-02", "Worktree still clean; battery bytes tracked and unchanged", "US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  assert(status === "", `worktree became dirty during verification:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-transfers.mjs"]) === "scripts/check-structured-transfers.mjs", "battery is not tracked");
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, batterySha256: sha(await read("scripts/check-structured-transfers.mjs")) };
});

// ---------- report ----------
report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
const reportPath = path.join(out, "structured-transfers-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.blocked} blocked / ${report.summary.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(await readFile(reportPath))}`);
process.exit(hasFail ? 1 : 0);
