#!/usr/bin/env node
// Independent battery for Structured Studio JSON tree editing (US-007
// increment 7). Authored by the Architect; core/UI/index/manifest/docs edits
// are coder-authored. Browser rows run only with --browser and a local
// Playwright module; every row that cannot run is recorded unrun.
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
const usage = "node scripts/check-structured-tree-edit.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser --playwright-module <path>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out || out === root ||
    out.startsWith(root + path.sep) || !opt["peer-root"] || !path.isAbsolute(opt["peer-root"])) {
  console.error(usage);
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const BASE = "30abd9b1d1c17ec713435c94eb228d9f1aa2356b";
const AUTHORIZED = new Set([
  "workbenches/structured/index.html", "workbenches/structured/structured-ui.js",
  "workbenches/structured/structured-core.js", "adapters/structured/workbench-derivation.json",
  "workbenches/csv/csv-core.js", "workbenches/csv/csv-ui.js", "workbenches/csv/index.html", "adapters/csv/workbench-derivation.json",
  "README.md", "docs/architecture.md", "docs/handoffs/structured-json-tree-edit.md", "docs/handoffs/csv-last-workspace.md", "docs/handoffs/structured-xml-tree-edit.md", "docs/handoffs/structured-html-tree-edit.md", "docs/handoffs/structured-serializers.md", "docs/handoffs/structured-json-schema.md", "docs/handoffs/structured-xml-schema.md", "docs/handoffs/csv-schema-validation.md",
  "scripts/check-csv-schema-validation.mjs", "scripts/check-csv-last-workspace.mjs", "scripts/check-structured-xml-tree-edit.mjs", "scripts/check-structured-html-tree-edit.mjs", "scripts/check-structured-serializers.mjs", "scripts/check-structured-json-schema.mjs", "scripts/check-structured-xml-schema.mjs", "launcher/main.ts", "scripts/package-mg3.mjs",
  "scripts/check-structured-tree-edit.mjs",
  "scripts/check-structured-launcher.mjs", "scripts/check-structured-editing.mjs",
  "scripts/check-structured-xml.mjs", "scripts/check-structured-html.mjs",
  "scripts/check-csv-launcher.mjs", "scripts/check-csv-transfers.mjs",
  "scripts/check-structured-transfers.mjs", "scripts/check-release-0.2.0.mjs", "scripts/check-release-0.3.0.mjs",
]);
const FROZEN = [
  "launcher/exec.ts", "launcher/exec.html", "launcher/exec.js", "launcher/app.js", "launcher/index.html", "launcher/transfer.ts",
  "contracts", "model", "scripts/fixtures",
  "adapters/csv/csv-workbench-adapter.js", "adapters/csv/derive.mjs", "adapters/notepad", "adapters/markdown", "adapters/notebook",
  "adapters/structured/structured-workbench-adapter.js", "adapters/structured/derive.mjs",
  "workbenches/csv/csv-calc.js", "scripts/verify-pins.mjs", "scripts/release-rehearse.mjs",
  "scripts/check-structured.mjs", "scripts/check-csv.mjs", "scripts/check-csv-calc.mjs",
  "scripts/check-mg3.mjs", "scripts/check-mg4.mjs", "scripts/check-mg4-markdown.mjs",
  "scripts/check-mg4-notebook.mjs", "scripts/check-mg5.mjs", "scripts/check-mg6.mjs",
  "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs",
  "VERSION", "docs/release.md", "docs/handoffs/release-0.2.0.md",
  "docs/handoffs/csv-transfers.md", "docs/handoffs/structured-transfers.md",
  "opencode.json", "package.json", ".gitattributes",
];

await mkdir(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));

const report = {
  kind: "Structured Studio JSON tree editing independent verification battery",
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

try {
  report.candidate.head = git(["rev-parse", "HEAD"]);
  report.candidate.tree = git(["rev-parse", "HEAD^{tree}"]);
  if (opt["expect-head"]) assert(report.candidate.head === opt["expect-head"], `HEAD ${report.candidate.head} != expected ${opt["expect-head"]}`);
} catch (e) { report.candidate.error = String(e.message || e); }

// ---------- identity, scope, frozen paths ----------
await run("TE-SELF-01", "Frozen identity, clean tree, scope, route and frozen-path boundary", "US-001, US-007", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean at start:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-tree-edit.mjs"]) === "scripts/check-structured-tree-edit.mjs", "battery file is not tracked");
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
  for (const p of ["workbenches/structured/index.html", "workbenches/structured/structured-ui.js",
    "workbenches/structured/structured-core.js", "adapters/structured/workbench-derivation.json",
    "README.md", "docs/architecture.md", "scripts/check-structured-tree-edit.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, changedPaths: changed, files };
});

// ---------- pure core edit functions ----------
await run("TE-CORE-01", "Pure JSON source-splice core operations and exact byte preservation", "US-004, US-007", async () => {
  const c = await import(pathToFileURL(path.join(root, "workbenches/structured/structured-core.js")).href);
  for (const name of ["jsonSetValue", "jsonRenameKey", "jsonAddMember", "jsonAddItem", "jsonRemoveNode"]) {
    assert(typeof c[name] === "function", `structured-core.js must export ${name}`);
  }
  const coreSrc = (await read("workbenches/structured/structured-core.js")).toString();
  assert(!/\bdocument\s*[.[]|\bwindow\s*[.[]|\bglobalThis\b/.test(coreSrc), "structured-core.js must not touch the DOM");
  assert(!/\bimport\b|\brequire\s*\(/.test(coreSrc), "structured-core.js must not import anything");
  const ok = (r, expected, label) => {
    assert(r && r.ok === true, `${label}: expected ok, got ${JSON.stringify(r)}`);
    assert(r.source === expected, `${label}: source mismatch\nexp=${JSON.stringify(expected)}\ngot=${JSON.stringify(r.source)}`);
  };
  const fail = (r, label, includes) => {
    assert(r && r.ok === false && r.error && typeof r.error.message === "string" && r.error.message.length > 0, `${label}: expected error, got ${JSON.stringify(r)}`);
    if (includes) assert(r.error.message.toLowerCase().includes(includes.toLowerCase()), `${label}: error message ${JSON.stringify(r.error.message)} missing ${JSON.stringify(includes)}`);
  };
  const basic = '{\n  "a": 1,\n  "b": [2, 3],\n  "s": "old"\n}\n';
  ok(c.jsonSetValue(basic, "$.s", '"new"'), '{\n  "a": 1,\n  "b": [2, 3],\n  "s": "new"\n}\n', "set string");
  ok(c.jsonSetValue(basic, "$.a", "  10  "), '{\n  "a": 10,\n  "b": [2, 3],\n  "s": "old"\n}\n', "set number trimmed");
  ok(c.jsonSetValue(basic, "$", '{"x":1}'), '{"x":1}\n', "set root");
  ok(c.jsonSetValue(basic, "$.b", "[4,5]"), '{\n  "a": 1,\n  "b": [4,5],\n  "s": "old"\n}\n', "set container");
  ok(c.jsonRenameKey(basic, "$.a", 'a"b'), '{\n  "a\\"b": 1,\n  "b": [2, 3],\n  "s": "old"\n}\n', "rename key escape");
  ok(c.jsonAddMember(basic, "$", "c", "true"), '{\n  "a": 1,\n  "b": [2, 3],\n  "s": "old", "c": true\n}\n', "add member root");
  ok(c.jsonAddMember("{}", "$", "k", "1"), '{"k": 1}', "add member empty");
  ok(c.jsonAddItem(basic, "$.b", 2, "4"), '{\n  "a": 1,\n  "b": [2, 3, 4],\n  "s": "old"\n}\n', "add item end");
  ok(c.jsonAddItem(basic, "$.b", 0, "0"), '{\n  "a": 1,\n  "b": [0, 2, 3],\n  "s": "old"\n}\n', "add item begin");
  ok(c.jsonAddItem(basic, "$.b", 1, "9"), '{\n  "a": 1,\n  "b": [2, 9, 3],\n  "s": "old"\n}\n', "add item middle");
  ok(c.jsonAddItem("[]", "$", 0, "1"), '[1]', "add item empty");
  const obj = '{"a": 1, "b": 2, "c": 3}';
  ok(c.jsonRemoveNode(obj, "$.a"), '{"b": 2, "c": 3}', "remove object first");
  ok(c.jsonRemoveNode(obj, "$.b"), '{"a": 1, "c": 3}', "remove object middle");
  ok(c.jsonRemoveNode(obj, "$.c"), '{"a": 1, "b": 2}', "remove object last");
  ok(c.jsonRemoveNode('{"a": 1}', "$.a"), '{}', "remove object only");
  const arr = "[1, 2, 3]";
  ok(c.jsonRemoveNode(arr, "$[0]"), "[2, 3]", "remove array first");
  ok(c.jsonRemoveNode(arr, "$[1]"), "[1, 3]", "remove array middle");
  ok(c.jsonRemoveNode(arr, "$[2]"), "[1, 2]", "remove array last");
  ok(c.jsonRemoveNode("[1]", "$[0]"), "[]", "remove array only");
  const bomCrlf = '\uFEFF{\r\n  "dup": 1,\r\n  "dup": 2,\r\n  "big": 9007199254740993,\r\n  "t": "x"\r\n}\r\n';
  ok(c.jsonSetValue(bomCrlf, "$.t", '"y"'), '\uFEFF{\r\n  "dup": 1,\r\n  "dup": 2,\r\n  "big": 9007199254740993,\r\n  "t": "y"\r\n}\r\n', "BOM CRLF duplicates number");
  fail(c.jsonSetValue(basic, "$.missing", '"x"'), "missing path");
  fail(c.jsonSetValue(basic, "$.a", "not json"), "invalid value");
  fail(c.jsonSetValue(basic, "$.a", "  "), "empty value");
  fail(c.jsonSetValue("not json", "$", "1"), "non-json source");
  fail(c.jsonSetValue("<r/>", "$", "1"), "xml source");
  fail(c.jsonRenameKey(basic, "$.b[0]", "z"), "rename array item");
  fail(c.jsonRenameKey(basic, "$", "z"), "rename root");
  fail(c.jsonRenameKey(basic, "$.a", 5), "rename non-string");
  fail(c.jsonAddMember(basic, "$.b", "k", "1"), "add member non-object");
  fail(c.jsonAddMember(basic, "$", 5, "1"), "add member non-string key");
  fail(c.jsonAddItem(basic, "$", 0, "1"), "add item non-array");
  fail(c.jsonAddItem(basic, "$.b", 3, "4"), "add item index too large");
  fail(c.jsonAddItem(basic, "$.b", -1, "4"), "add item negative index");
  fail(c.jsonAddItem(basic, "$.b", 0.5, "4"), "add item fractional index");
  fail(c.jsonRemoveNode(basic, "$"), "remove root", "root");
  assert(basic === '{\n  "a": 1,\n  "b": [2, 3],\n  "s": "old"\n}\n', "core mutated caller source");
  return { setValue: 4, renameKey: 1, addMember: 2, addItem: 4, removeNode: 8, preserved: ["BOM", "CRLF", "duplicates", "high-precision lexeme"] };
});

// ---------- static page/automation/docs wiring ----------
await run("TE-STATIC-01", "Page ids, automation exports, manifest binding, and docs wiring", "US-004, US-005, US-007", async () => {
  const html = (await read("workbenches/structured/index.html")).toString("utf8");
  const ui = (await read("workbenches/structured/structured-ui.js")).toString("utf8");
  const coreSrc = (await read("workbenches/structured/structured-core.js")).toString("utf8");
  const required = ["st-file", "st-input", "st-load-text", "st-source", "st-locate-source", "st-edit",
    "st-apply-edit", "st-error", "st-status", "st-summary", "st-tree", "st-tree-find", "st-tree-find-status",
    "st-inspector", "st-path", "st-copy-path", "st-name", "st-type", "st-value", "st-meta", "st-variables",
    "st-var-filter", "st-var-type", "st-format", "st-json-value", "st-json-key", "st-json-index",
    "st-json-set-value", "st-json-rename-key", "st-json-add-member", "st-json-add-item", "st-json-remove"];
  for (const id of required) {
    const count = (html.match(new RegExp(`id="${id}"`, "g")) || []).length;
    assert(count === 1, `page id ${id} appears ${count} times`);
  }
  assert(/<pre[^>]*id="st-source"/.test(html) && !/<textarea[^>]*id="st-source"/.test(html), "st-source must stay a <pre>");
  assert(!/\beval\s*\(/.test(ui + coreSrc + html), "eval is forbidden");
  assert(!/\bnew\s+Function\s*\(/.test(ui + coreSrc + html), "new Function is forbidden");
  assert(!/innerHTML|insertAdjacentHTML|document\.write|outerHTML\s*=/.test(ui + coreSrc + html), "HTML injection API is forbidden");
  assert(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(ui + coreSrc + html), "storage is forbidden");
  assert(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/.test(ui + coreSrc + html), "network access is forbidden");
  const withoutNamespaces = (ui + coreSrc + html).replace(/["']http:\/\/www\.w3\.org\/[^"']*["']/g, '""');
  assert(!/https?:\/\//.test(withoutNamespaces), "remote URL is forbidden");
  for (const name of ["setJsonValue", "renameJsonKey", "addJsonMember", "addJsonItem", "removeJsonNode", "applyEdit", "saveBytes", "markSaved", "newDocument"]) {
    assert(new RegExp(`\\b${name}\\b`).test(ui), `structured-ui.js missing ${name}`);
  }
  const readme = (await read("README.md")).toString("utf8");
  assert(/JSON tree edit/i.test(readme) && /increments? 1-7|increment 7/i.test(readme), "README does not describe JSON tree edits/increment 7");
  assert(!/tree edits and serializers remain planned/i.test(readme), "README still says tree edits are wholly planned");
  const arch = (await read("docs/architecture.md")).toString("utf8");
  assert(arch.includes("structured-json-tree-edit.md#gate-evidence"), "architecture roadmap does not link the JSON tree-edit gate");
  assert(/increment[s]? 1-7|increment 7/i.test(arch), "architecture roadmap does not record increment 7");
  // Manifest binding and independent derivation.
  const manifest = JSON.parse((await read("adapters/structured/workbench-derivation.json")).toString("utf8"));
  const sourceBytes = await read("workbenches/structured/index.html");
  const adapterBytes = await read("adapters/structured/structured-workbench-adapter.js");
  const derive = await import(pathToFileURL(path.join(root, "adapters/structured/derive.mjs")).href);
  const anchor = '<script type="module" src="./structured-ui.js"></script>';
  const insertIndex = sourceBytes.toString("utf8").indexOf(anchor);
  const inserted = Buffer.from(manifest.insertedLine + "\n");
  const derivedBytes = Buffer.concat([sourceBytes.subarray(0, insertIndex), inserted, sourceBytes.subarray(insertIndex)]);
  assert(manifest.sourceFile === "workbenches/structured/index.html", `manifest sourceFile ${manifest.sourceFile}`);
  assert(manifest.insertIndex === insertIndex, `manifest insertIndex ${manifest.insertIndex} != ${insertIndex}`);
  assert(manifest.sourceBytes === sourceBytes.length && manifest.sourceSha256 === sha(sourceBytes), "manifest source binding mismatch");
  assert(manifest.adapterSha256 === sha(adapterBytes), "manifest adapterSha256 mismatch");
  assert(manifest.derivedBytes === derivedBytes.length && manifest.derivedSha256 === sha(derivedBytes), "manifest derived binding mismatch");
  assert(Buffer.from(derive.deriveStructuredWorkbench(sourceBytes, manifest.insertedLine).bytes).equals(derivedBytes), "derive.mjs output differs");
  return { requiredIds: required.length, manifestBound: true };
});

// ---------- live browser stage ----------
const nbEnvelope = (name, content) => Buffer.from(JSON.stringify({
  format: "notebook-studio", formatVersion: 1, id: "nb_json_tree_edit", name,
  cells: [{ id: "cell_1", type: "code", language: "python", content, executionCount: null }],
}, null, 2) + "\n", "utf8");
const fixtures = {
  "edit.json": Buffer.from('{\n  "a": 1,\n  "b": [2, 3],\n  "s": "old"\n}\n', "utf8"),
  "bom.json": Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{\r\n  "dup": 1,\r\n  "dup": 2,\r\n  "big": 9007199254740993,\r\n  "t": "x"\r\n}\r\n', "utf8")]),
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
    baseDir = await mkdtemp(path.join(tmpdir(), "json-tree-edit-"));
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
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
      const downloads = [];
      page.on("download", async (d) => { const p = await d.path().catch(() => null); downloads.push(p ? await readFile(p) : null); });
      const outcomes = {};
      const check = (eng, name, ok, detail) => { if (!ok) throw new Error(`${eng}: ${name}${detail !== undefined ? ": " + JSON.stringify(detail) : ""}`); };
      const expectedBom = '{\r\n  "dup": 1,\r\n  "dup": 2,\r\n  "big": 9007199254740993,\r\n  "t": "y"\r\n}\r\n';

      // --- standalone page: JSON tree edits, errors, XML/HTML guard ---
      activeStage = "page";
      const standalone = await context.newPage();
      standalone.setDefaultTimeout(25000);
      standalone.on("pageerror", (e) => errors.push("standalone: " + String(e).slice(0, 300)));
      await standalone.goto(app.peerOrigin + "/structured.html", { waitUntil: "load", timeout: 30000 });
      await standalone.waitForFunction(() => window.structuredStudio && typeof window.structuredStudio.setJsonValue === "function" &&
        typeof window.structuredStudio.renameJsonKey === "function" && typeof window.structuredStudio.addJsonMember === "function" &&
        typeof window.structuredStudio.addJsonItem === "function" && typeof window.structuredStudio.removeJsonNode === "function", null, { timeout: 15000 });
      const stState = () => standalone.evaluate(() => window.structuredStudio.getState());
      await standalone.locator("#st-file").setInputFiles({ name: "bom.json", type: "application/json", buffer: fixtures["bom.json"] });
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.format === "json" && s.hadBom === true; }, null, { timeout: 15000 });
      await standalone.evaluate(() => window.structuredStudio.selectNode("$.t"));
      await standalone.locator("#st-json-value").fill('"y"');
      await standalone.locator("#st-json-set-value").click();
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, expectedBom, { timeout: 15000 });
      let s = await stState();
      const statusAfterSet = await standalone.locator("#st-status").textContent();
      const sourceViewAfterSet = await standalone.locator("#st-source").evaluate((el) => el.textContent);
      check(ename, "standalone set value preserves BOM/CRLF/duplicates/high-precision lexeme and sets dirty",
        s.source === expectedBom && s.hadBom === true && s.dirty === true && /^Tree edit applied: \d+ nodes \(root object\)\.$/.test(statusAfterSet) && sourceViewAfterSet === expectedBom,
        { statusAfterSet, dirty: s.dirty, hadBom: s.hadBom });
      await standalone.evaluate(() => window.structuredStudio.markSaved());
      s = await stState();
      check(ename, "markSaved clears dirty after tree edit", s.dirty === false, s.dirty);

      const basic = '{\n  "a": 1,\n  "b": [2, 3],\n  "s": "old"\n}\n';
      const loadTextForButton = async (text) => {
        await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "json" }), text);
        await standalone.waitForFunction(() => window.structuredStudio.getState().loaded && window.structuredStudio.getState().dirty === false, null, { timeout: 10000 });
      };
      await loadTextForButton(basic);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$.a"));
      await standalone.locator("#st-json-key").fill('a"b');
      await standalone.locator("#st-json-rename-key").click();
      await standalone.waitForFunction(() => window.structuredStudio.getState().source.includes('"a\\"b": 1'), null, { timeout: 10000 });
      await loadTextForButton(basic);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$"));
      await standalone.locator("#st-json-key").fill("c");
      await standalone.locator("#st-json-value").fill("true");
      await standalone.locator("#st-json-add-member").click();
      await standalone.waitForFunction(() => window.structuredStudio.getState().source.includes('"s": "old", "c": true'), null, { timeout: 10000 });
      await loadTextForButton(basic);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$.b"));
      await standalone.locator("#st-json-index").fill("2");
      await standalone.locator("#st-json-value").fill("4");
      await standalone.locator("#st-json-add-item").click();
      await standalone.waitForFunction(() => window.structuredStudio.getState().source.includes("[2, 3, 4]"), null, { timeout: 10000 });
      await loadTextForButton(basic);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$.a"));
      await standalone.locator("#st-json-remove").click();
      await standalone.waitForFunction(() => !window.structuredStudio.getState().source.includes('"a": 1'), null, { timeout: 10000 });
      const afterRemove = await stState();
      check(ename, "standalone rename/add member/add item/remove buttons splice exact source and clear selection",
        afterRemove.source === '{\n  "b": [2, 3],\n  "s": "old"\n}\n' && afterRemove.selected === null && afterRemove.dirty === true, afterRemove);

      await loadTextForButton(basic);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$.a"));
      await standalone.locator("#st-json-value").fill("{bad");
      await standalone.locator("#st-json-set-value").click();
      await standalone.waitForFunction(() => document.querySelector("#st-status")?.textContent === "Tree edit failed; the previous document is unchanged.", null, { timeout: 10000 });
      s = await stState();
      const errBad = await standalone.locator("#st-error").textContent();
      check(ename, "invalid value tree edit leaves document/dirty/selection unchanged with positioned error",
        s.source === basic && s.dirty === false && s.selected === "$.a" && errBad.length > 0, { s, errBad });
      await standalone.evaluate(() => window.structuredStudio.selectNode("$"));
      await standalone.locator("#st-json-remove").click();
      await standalone.waitForFunction(() => document.querySelector("#st-status")?.textContent === "Tree edit failed; the previous document is unchanged.", null, { timeout: 10000 });
      s = await stState();
      check(ename, "root remove is rejected without changing the document", s.source === basic && s.selected === "$" && s.dirty === false, { source: s.source, selected: s.selected });
      await standalone.evaluate(() => window.structuredStudio.selectNode("$.b"));
      await standalone.locator("#st-json-index").fill("abc");
      await standalone.locator("#st-json-value").fill("4");
      await standalone.locator("#st-json-add-item").click();
      await standalone.waitForFunction(() => document.querySelector("#st-status")?.textContent === "Tree edit failed; the previous document is unchanged.", null, { timeout: 10000 });
      s = await stState();
      check(ename, "invalid index is rejected without changing the document", s.source === basic && s.dirty === false, s.source);

      const xmlText = fixtures["data.xml"].toString("utf8");
      await standalone.evaluate(() => { const sel = document.querySelector("#st-format"); sel.value = "xml"; });
      await standalone.locator("#st-json-value").fill("1");
      const xmlGuard = await standalone.evaluate((x) => {
        const loaded = window.structuredStudio.loadText(x, { format: "xml" });
        const res = window.structuredStudio.setJsonValue("$", "1");
        const st = window.structuredStudio.getState();
        return { loaded: loaded && loaded.ok, res, sourceSame: st.source === x, format: st.format };
      }, xmlText);
      check(ename, "XML documents reject tree-edit API with JSON-only error and stay unchanged",
        xmlGuard.loaded === true && xmlGuard.res && xmlGuard.res.ok === false && /only available for JSON/i.test(xmlGuard.res.error.message || "") && xmlGuard.sourceSame === true && xmlGuard.format === "xml", xmlGuard);
      await standalone.close();
      outcomes.page = { bomCrlfPreserved: true, buttons: ["set", "rename", "add-member", "add-item", "remove"], errorsUnchanged: true, xmlGuard: true };

      // --- launcher edit + exact-byte save + XML source edit preserved ---
      activeStage = "launch";
      await page.goto(app.origin, { waitUntil: "domcontentloaded" });
      const frame = () => {
        const f = page.frames().find((x) => x.url().startsWith(app.peerOrigin + "/structured-workbench.html"));
        if (!f) throw Error(`${ename}: Structured workbench frame not found`);
        return f;
      };
      const frameState = () => frame().evaluate(() => window.structuredStudio.getState());
      const open = async (name, expectedFormat) => {
        await page.locator("#sst-path").fill(name);
        await page.locator("#sst-open").click();
        await page.waitForFunction(([n]) => (document.querySelector("#sst-dirty")?.textContent || "").includes(`"${n}"`), [name], { timeout: 20000 });
        const deadline = Date.now() + 15000;
        let st = null;
        while (Date.now() < deadline) {
          try { st = await frameState(); } catch { st = null; }
          if (st && st.format === expectedFormat && st.loaded) return st;
          await delay(100);
        }
        throw Error(`${ename} open ${name}: expected ${expectedFormat}, observed ${JSON.stringify(st)}`);
      };
      await page.locator("#sst-load").click();
      await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").includes("Workbench connected"), null, { timeout: 25000 });
      await open("edit.json", "json");
      const beforeDisk = await readFile(path.join(ws, "edit.json"));
      await frame().evaluate(() => window.structuredStudio.selectNode("$.s"));
      await frame().locator("#st-json-value").fill('"launcher"');
      await frame().locator("#st-json-set-value").click();
      const editedExpected = '{\n  "a": 1,\n  "b": [2, 3],\n  "s": "launcher"\n}\n';
      await frame().waitForFunction((t) => window.structuredStudio.getState().source === t && window.structuredStudio.getState().dirty === true, editedExpected, { timeout: 15000 });
      await page.waitForFunction(() => (document.querySelector("#sst-dirty")?.textContent || "").includes("DIRTY"), null, { timeout: 15000 });
      check(ename, "tree edit marks launcher pane dirty without writing disk",
        (await readFile(path.join(ws, "edit.json"))).equals(beforeDisk) && downloads.length === 0, { downloads: downloads.length });
      await page.locator("#sst-save").click();
      await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").startsWith("Saved edit.json:"), null, { timeout: 20000 });
      await page.waitForFunction(() => /clean/.test(document.querySelector("#sst-dirty")?.textContent || ""), null, { timeout: 15000 });
      const diskAfter = await readFile(path.join(ws, "edit.json"));
      check(ename, "launcher Save writes exact spliced JSON bytes and reports clean",
        diskAfter.toString("utf8") === editedExpected && !(await frameState()).dirty, diskAfter.toString("utf8"));
      // XML tree-edit guard and source editing still works through launcher.
      await open("data.xml", "xml");
      const xmlBefore = fixtures["data.xml"].toString("utf8");
      const xmlEditGuard = await frame().evaluate(() => ({ res: window.structuredStudio.setJsonValue("$", "1"), source: window.structuredStudio.getState().source }));
      check(ename, "launcher XML document rejects tree edit unchanged",
        xmlEditGuard.res && xmlEditGuard.res.ok === false && /only available for JSON/i.test(xmlEditGuard.res.error.message || "") && xmlEditGuard.source === xmlBefore, xmlEditGuard);
      await frame().locator("#st-edit").fill('<r a="2"><c>u</c></r>\n');
      await frame().locator("#st-apply-edit").click();
      await frame().waitForFunction(() => { const s = window.structuredStudio.getState(); return s.source === '<r a="2"><c>u</c></r>\n' && s.dirty === true; }, null, { timeout: 15000 });
      await page.locator("#sst-save").click();
      await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").startsWith("Saved data.xml:"), null, { timeout: 20000 });
      const xmlDisk = await readFile(path.join(ws, "data.xml"), "utf8");
      check(ename, "XML source editing remains available and saves exact text", xmlDisk === '<r a="2"><c>u</c></r>\n', xmlDisk);
      check(ename, "no downloads/page errors in launcher stages", downloads.length === 0 && errors.length === 0, { downloads: downloads.length, errors });
      outcomes.launch = { dirtyBeforeSave: true, savedExact: true, xmlSourceEdit: true, xmlTreeEditRejected: true };
      outcomes.noPageErrors = errors.length === 0;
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
  ["TE-PAGE-01", "Standalone JSON tree editing: BOM/CRLF/duplicates preserved, buttons, errors, XML guard", "US-004, US-005, US-007", "page"],
  ["TE-LAUNCH-01", "Launcher JSON tree edit marks dirty, Save writes exact spliced bytes; XML source edit preserved", "US-004, US-007", "launch"],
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
  skip("TE-BRW-01", "Chromium live behavior", "US-007", "browser battery not run (--browser omitted)");
  skip("TE-BRW-02", "Firefox live behavior", "US-007", "browser battery not run (--browser omitted)");
} else {
  for (const [id, name, req, key] of browserRows) {
    const values = Object.entries(live.results?.engines || {}).map(([engine, result]) => ({ engine, detail: result[key] }));
    const failedHere = live.status === "fail" && live.failedStage === key;
    const status = browserRowStatus(failedHere, values);
    row(id, name, req, status, status === "pass"
      ? Object.fromEntries(values.map((v) => [v.engine, v.detail]))
      : { reason: values.length === 0 ? (live.reason || "no browser engine produced a result") : failedHere ? live.reason : "required browser assertion not completed in both engines", failedEngine: live.failedEngine, completed: Object.fromEntries(values.filter((v) => v.detail).map((v) => [v.engine, v.detail])) });
  }
  for (const [id, name, key] of [["TE-BRW-01", "Chromium live behavior", "chromium"], ["TE-BRW-02", "Firefox live behavior", "firefox"]]) {
    const detail = live.results?.engines?.[key];
    const failedHere = live.status === "fail" && live.failedEngine === key;
    const status = detail ? "pass" : failedHere ? "fail" : "unrun";
    row(id, name, "US-007", status, status === "pass" ? { stages: Object.keys(detail), noPageErrors: detail.noPageErrors === true }
      : { reason: failedHere ? live.reason : (live.reason || "this engine did not complete"), failedStage: failedHere ? live.failedStage : undefined });
  }
}
report.live = live.status === "pass" ? { status: "pass" } : { status: live.status, reason: live.reason, failedStage: live.failedStage, failedEngine: live.failedEngine };

// ---------- package ----------
await run("TE-PKG-01", "Deterministic package and packaged Structured derivation/routes", "US-008", async () => {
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
  assert(a.files.length === 32 && Object.keys(a.manifest.files || {}).length === 31, `package counts ${a.files.length}/${Object.keys(a.manifest.files || {}).length}`);
  assert(a.manifest.version === "0.2.0", `manifest version ${a.manifest.version}`);
  assert(a.manifest.suite.revision === report.candidate.head && a.manifest.suite.tree === report.candidate.tree, "manifest suite identity mismatch");
  for (const name of ["workbenches/structured/index.html", "workbenches/structured/structured-ui.js",
    "workbenches/structured/structured-core.js", "adapters/structured/workbench-derivation.json"]) {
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
    const routes = {};
    for (const [route, file, type] of [
      ["/structured.html", "workbenches/structured/index.html", "text/html"],
      ["/structured-ui.js", "workbenches/structured/structured-ui.js", "text/javascript"],
      ["/structured-core.js", "workbenches/structured/structured-core.js", "text/javascript"],
      ["/structured-workbench-adapter.js", "adapters/structured/structured-workbench-adapter.js", "text/javascript"],
    ]) {
      const res = await fetch(app.peerOrigin + route);
      const bytes = Buffer.from(await res.arrayBuffer());
      assert(res.status === 200 && bytes.equals(await read(file)), `packaged ${route} bytes/status differ (${res.status})`);
      assert((res.headers.get("content-type") || "").includes(type), `packaged ${route} content-type ${res.headers.get("content-type")}`);
      assert(!res.headers.get("content-security-policy"), `packaged ${route} unexpectedly carries CSP`);
      routes[route] = { bytes: bytes.length, sha256: sha(bytes) };
    }
    const derivedRes = await fetch(app.peerOrigin + "/structured-workbench.html");
    const derivedText = await derivedRes.text();
    assert(derivedRes.status === 200 && derivedText.includes('<script src="/structured-workbench-adapter.js"></script>'), "packaged derived Structured page missing");
    assert(derivedRes.headers.get("content-security-policy") === `frame-ancestors ${app.origin}`, `packaged derived CSP ${derivedRes.headers.get("content-security-policy")}`);
    const shellText = await (await fetch(app.origin + "/")).text();
    assert(shellText.includes("sst-load"), "packaged shell missing Structured section");
    const structuredText = await (await fetch(app.peerOrigin + "/structured.html")).text();
    assert(structuredText.includes('id="st-json-set-value"'), "packaged Structured page missing tree-edit control");
    return { entries: a.files.length, hashedFiles: Object.keys(a.manifest.files).length, manifestSha256: sha(a.manifestBytes),
      deterministic: true, version: a.manifest.version, suite: a.manifest.suite, routes, derivedCsp: derivedRes.headers.get("content-security-policy") };
  } finally {
    try { child.stdin.end(); } catch {}
    await Promise.race([closed, delay(5000)]);
    try { child.kill(); } catch {}
    lines.close();
  }
});

// ---------- accepted structured HTML/XML/JSON regression ----------
await run("TE-REG-01", "Accepted structured HTML/XML/JSON battery passes at this head with both browsers", "US-007", async () => {
  const target = path.join(out, "reg-structured");
  await rm(target, { recursive: true, force: true });
  const args = [path.join(root, "scripts/check-structured-html.mjs"), target];
  if (opt.browser) args.push("--browser", "--playwright-module", path.resolve(opt["playwright-module"]));
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 1800000 });
  const reportPath = path.join(target, "structured-html-report.json");
  let bytes, rep;
  try { bytes = await readFile(reportPath); rep = JSON.parse(bytes.toString("utf8")); }
  catch { throw Error(`structured HTML battery produced no report (exit ${r.status}): ${(r.stderr || "").slice(-600)}`); }
  const c = rep.summary;
  assert(r.status === 0 && c.fail === 0 && (c.blocked || 0) === 0, `structured HTML battery failed: ${JSON.stringify(c)}`);
  if (opt.browser) assert(c.total === 19 && c.pass === 19 && (c.unrun || 0) === 0, `structured HTML counts unexpected: ${JSON.stringify(c)}`);
  else assert(c.total === 19 && (c.pass || 0) + (c.unrun || 0) === 19, `structured HTML counts unexpected: ${JSON.stringify(c)}`);
  return { summary: c, reportSha256: sha(bytes) };
});

// ---------- final self ----------
await run("TE-SELF-02", "Worktree still clean; battery bytes tracked and unchanged", "US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  assert(status === "", `worktree became dirty during verification:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-tree-edit.mjs"]) === "scripts/check-structured-tree-edit.mjs", "battery is not tracked");
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, batterySha256: sha(await read("scripts/check-structured-tree-edit.mjs")) };
});

// ---------- report ----------
report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
const reportPath = path.join(out, "structured-tree-edit-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.blocked} blocked / ${report.summary.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(await readFile(reportPath))}`);
process.exit(hasFail ? 1 : 0);
