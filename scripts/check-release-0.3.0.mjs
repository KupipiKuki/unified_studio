#!/usr/bin/env node
// Independent release-gate battery for Unified Studio 0.3.0 (US-002, US-004,
// US-006, US-007, US-008). Authored by the Architect; release metadata/docs and
// this battery are Architect-authored while all product bytes are frozen from
// the accepted gates. Every row that cannot run is recorded unrun/blocked with
// the reason rather than inferred.
import { createHash } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { release } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";

const { values: opt, positionals } = parseArgs({ options: {
  "peer-root": { type: "string" },
  "playwright-module": { type: "string" },
  "expect-head": { type: "string" },
  tag: { type: "string" },
}, allowPositionals: true, strict: true });

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = positionals[0] && path.resolve(positionals[0]);
const usage = "node scripts/check-release-0.3.0.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> --playwright-module <path> [--expect-head <sha>] [--tag v0.3.0]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out || out === root ||
    out.startsWith(root + path.sep) || !opt["peer-root"] || !path.isAbsolute(opt["peer-root"]) ||
    !opt["playwright-module"]) {
  console.error(usage);
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const TAG = opt.tag || "v0.3.0";
const BASE = "b700caf0ffcf7328f5a1f6be4ce228af663a139a";
const VERSION = "0.3.0";
const RUNTIME_INPUTS = [
  "launcher/main.ts", "launcher/transfer.ts", "launcher/exec.ts", "launcher/exec.html", "launcher/exec.js",
  "launcher/app.js", "launcher/index.html", "contracts/v1/index.ts",
  "adapters/notepad/studio-workbench-adapter.js", "adapters/notepad/derive.mjs", "adapters/notepad/workbench-derivation.json",
  "adapters/markdown/markdown-workbench-adapter.js", "adapters/markdown/derive.mjs", "adapters/markdown/workbench-derivation.json",
  "adapters/notebook/notebook-workbench-adapter.js", "adapters/notebook/derive.mjs", "adapters/notebook/workbench-derivation.json",
  "adapters/csv/csv-workbench-adapter.js", "adapters/csv/derive.mjs", "adapters/csv/workbench-derivation.json",
  "workbenches/csv/index.html", "workbenches/csv/csv-ui.js", "workbenches/csv/csv-core.js", "workbenches/csv/csv-calc.js",
  "adapters/structured/structured-workbench-adapter.js", "adapters/structured/derive.mjs", "adapters/structured/workbench-derivation.json",
  "workbenches/structured/index.html", "workbenches/structured/structured-ui.js", "workbenches/structured/structured-core.js",
];
const AUTHORIZED = new Set([
  "VERSION", "README.md", "docs/release.md", "docs/architecture.md", "docs/handoffs/release-0.3.0.md",
  "scripts/check-release-0.3.0.mjs", "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs",
  "workbenches/structured/index.html", "workbenches/structured/structured-ui.js", "workbenches/structured/structured-core.js",
  "adapters/structured/workbench-derivation.json", "docs/handoffs/structured-json-schema.md", "scripts/check-structured-json-schema.mjs",
  "docs/handoffs/structured-xml-schema.md", "scripts/check-structured-xml-schema.mjs",
  "workbenches/csv/csv-core.js", "workbenches/csv/csv-ui.js", "workbenches/csv/index.html", "adapters/csv/workbench-derivation.json", "docs/handoffs/csv-schema-validation.md", "scripts/check-csv-schema-validation.mjs",
  "scripts/check-csv-launcher.mjs", "scripts/check-csv-transfers.mjs", "scripts/check-release-0.2.0.mjs",
  "scripts/check-structured-editing.mjs", "scripts/check-structured-launcher.mjs", "scripts/check-structured-transfers.mjs",
  "scripts/check-structured-tree-edit.mjs", "scripts/check-structured-xml.mjs", "scripts/check-structured-html.mjs",
  "scripts/check-structured-xml-tree-edit.mjs", "scripts/check-structured-html-tree-edit.mjs", "scripts/check-structured-serializers.mjs",
]);
const FROZEN = [
  "launcher", "contracts", "model", "scripts/fixtures",
  "adapters/csv/csv-workbench-adapter.js", "adapters/csv/derive.mjs", "adapters/notepad", "adapters/markdown", "adapters/notebook",
  "adapters/structured/structured-workbench-adapter.js", "adapters/structured/derive.mjs",
  "workbenches/csv/csv-calc.js",
  "scripts/package-mg3.mjs", "scripts/verify-pins.mjs", "scripts/release-rehearse.mjs",
];

await mkdir(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));

const report = {
  kind: "Unified Studio 0.3.0 independent release-gate battery",
  candidate: { root, head: null, tree: null, clean: null },
  requirements: ["US-002", "US-004", "US-006", "US-007", "US-008"],
  environment: {
    platform: process.platform, release: release(), node: process.version, peerRoot,
    tag: TAG, playwrightModule: path.resolve(opt["playwright-module"]),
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
function assert(cond, message) { if (!cond) throw new Error(message); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
try {
  report.candidate.head = git(["rev-parse", "HEAD"]);
  report.candidate.tree = git(["rev-parse", "HEAD^{tree}"]);
  if (opt["expect-head"]) assert(report.candidate.head === opt["expect-head"], `HEAD ${report.candidate.head} != expected ${opt["expect-head"]}`);
} catch (e) { report.candidate.error = String(e.message || e); }
let builtPackage = null;
let rehearsalReport = null;

// ---------- identity, scope, frozen paths ----------
await run("REL-SELF-01", "Frozen identity, clean tree, scope, route and frozen-path boundary", "US-002, US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean at start:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-release-0.3.0.mjs"]) === "scripts/check-release-0.3.0.mjs", "battery file is not tracked");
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
  for (const p of ["VERSION", "docs/release.md", "README.md", "docs/architecture.md",
    "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs", "scripts/check-release-0.3.0.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, changedPaths: changed, files };
});

// ---------- version and tag ----------
await run("REL-VERSION-01", "Version 0.3.0, private package metadata, and annotated release tag", "US-002, US-008", async () => {
  const versionText = (await read("VERSION")).toString("utf8");
  assert(versionText === "0.3.0\n", `VERSION is ${JSON.stringify(versionText)}`);
  const pkg = JSON.parse((await read("package.json")).toString("utf8"));
  assert(pkg.private === true, `package.json is not private: ${JSON.stringify(pkg.private)}`);
  const tagType = git(["cat-file", "-t", `refs/tags/${TAG}`]);
  assert(tagType === "tag", `refs/tags/${TAG} is type ${tagType}, not annotated tag`);
  const tagCommit = git(["rev-parse", `${TAG}^{commit}`]);
  const tagTree = git(["rev-parse", `${TAG}^{tree}`]);
  assert(tagTree === git(["rev-parse", `${tagCommit}^{tree}`]), `${TAG} tree ${tagTree} does not match its commit tree`);
  let tagAncestor = false;
  try { execFileSync("git", ["merge-base", "--is-ancestor", tagCommit, report.candidate.head], { cwd: root }); tagAncestor = true; } catch { tagAncestor = false; }
  assert(tagAncestor, `${TAG} commit ${tagCommit} is not an ancestor of HEAD ${report.candidate.head}`);
  const tagVersion = execFileSync("git", ["show", `${tagCommit}:VERSION`], { cwd: root, encoding: "utf8" });
  assert(tagVersion === "0.3.0\n", `${TAG} commit VERSION is ${JSON.stringify(tagVersion)}`);
  const tagMessage = git(["for-each-ref", `refs/tags/${TAG}`, "--format=%(contents)"]);
  assert(/0\.3\.0/.test(tagMessage), `tag annotation does not name 0.3.0: ${JSON.stringify(tagMessage.slice(0, 120))}`);
  const releaseDoc = (await read("docs/release.md")).toString("utf8");
  assert(releaseDoc.includes(TAG), `release document does not name tag ${TAG}`);
  const priorTagCommit = git(["rev-parse", "v0.2.0^{commit}"]);
  assert(priorTagCommit === "8ce4016896d97a9e2cbcd24510f9736275d2060c", "historical v0.2.0 tag no longer peels to its release commit");
  let priorTagAncestor = false;
  try { execFileSync("git", ["merge-base", "--is-ancestor", priorTagCommit, report.candidate.head], { cwd: root }); priorTagAncestor = true; } catch { priorTagAncestor = false; }
  assert(priorTagAncestor, "historical v0.2.0 release commit is not an ancestor of HEAD");
  return { version: VERSION, tag: TAG, tagObjectType: tagType, tagCommit, tagTree, tagVersion, tagAncestor, priorTagCommit, priorTagAncestor, tagAnnotationSha256: sha(Buffer.from(tagMessage)), tagMessage: tagMessage.slice(0, 240) };
});

// ---------- release documents ----------
await run("REL-DOCS-01", "Release, README, and architecture documents describe delivered 0.3.0", "US-006, US-007, US-008", async () => {
  const releaseDoc = (await read("docs/release.md")).toString("utf8");
  const readme = (await read("README.md")).toString("utf8");
  const arch = (await read("docs/architecture.md")).toString("utf8");
  const lower = releaseDoc.toLowerCase();
  for (const needle of ["0.3.0", "v0.3.0", "gpl", "not distributed", "private", "cdn", "offline"]) {
    assert(lower.includes(needle), `release doc missing ${JSON.stringify(needle)}`);
  }
  for (const needle of ["Delivered workbenches (0.3.0)", "structured-editing.md#gate-evidence",
    "csv-launcher-integration.md#gate-evidence", "release-0.3.0.md", "tree edits", "CSV transfers",
    "30 allowlisted runtime files", "32 package entries", "0.1.0 (MG7)",
    "csv-transfers.md#gate-evidence", "csv-last-workspace.md#gate-evidence",
    "structured-transfers.md#gate-evidence", "structured-json-tree-edit.md#gate-evidence",
    "structured-xml-tree-edit.md#gate-evidence", "structured-html-tree-edit.md#gate-evidence",
    "structured-serializers.md#gate-evidence", "release-0.2.0.md",
    "canonical serializers and pretty-printers"]) {
    assert(releaseDoc.includes(needle), `release doc missing ${JSON.stringify(needle)}`);
  }
  assert(!/CSV execution[^.\n]*remain planned/i.test(releaseDoc), "release doc still says CSV execution remains planned");
  assert(!/reopening the last workspace remain planned/i.test(releaseDoc), "release doc still says last-workspace reopening remains planned");
  assert(!/CSV is neither a transfer source nor a transfer target/i.test(releaseDoc), "release doc still says CSV is not a transfer participant");
  assert(!/Structured transfers\/execution remain planned/i.test(releaseDoc), "release doc still says Structured transfers/execution remain planned");
  assert(!/Tree edits, serializers[^.\n]*remain planned/i.test(releaseDoc), "release doc still says tree edits/serializers remain planned");
  assert(!/serializers\/pretty-printers[^.\n]*remain out of scope/i.test(releaseDoc), "release doc still says serializers remain out of scope");
  assert(lower.includes("format conversion") && lower.includes("schema validation") && lower.includes("entity expansion") && lower.includes("rendering/preview"), "release doc missing deferred capability limitations");
  assert(!/planned[^.\n]*not delivered/i.test(releaseDoc), "release doc still says workbenches are planned/not delivered");
  assert(!/## Planned workbenches/.test(releaseDoc), "release doc still has the Planned workbenches section");
  assert(/CSV Studio \(US-006\) and Structured Studio \(US-007\) are \*\*delivered\*\*/.test(releaseDoc), "release doc does not mark both workbenches delivered");
  for (const needle of ["0.3.0", "v0.3.0", "CSV Studio (US-006, delivered)", "Structured Studio (US-007, delivered)",
    "source-text editing", "docs/release.md"]) {
    assert(readme.includes(needle), `README missing ${JSON.stringify(needle)}`);
  }
  assert(!/CSV Studio \(planned\)/.test(readme), "README still labels CSV Studio planned");
  assert(!/Structured Studio \(planned\)/.test(readme), "README still labels Structured Studio planned");
  assert(!/planned[^.\n]*not delivered/i.test(readme), "README still says workbenches planned/not delivered");
  assert(!/0\.2\.0/.test(readme), "README still references 0.2.0 as current");
  for (const needle of ["0.3.0", "v0.3.0", "release-0.3.0.md#gate-evidence"]) {
    assert(arch.includes(needle), `architecture doc missing ${JSON.stringify(needle)}`);
  }
  return { releaseBytes: Buffer.byteLength(releaseDoc), readmeVersion: "0.3.0", architectureRelease: true };
});

// ---------- package/manifest/tag binding and smoke ----------
const walkFiles = async (dir) => {
  const files = [];
  const walk = async (current) => {
    for (const e of await readdir(current, { withFileTypes: true })) {
      const full = path.join(current, e.name);
      if (e.isDirectory()) await walk(full); else files.push(path.relative(dir, full).split(path.sep).join("/"));
    }
  };
  await walk(dir);
  return files.sort();
};
await run("REL-PKG-01", "Deterministic package, 0.3.0 manifest, contents, boundaries, and packaged smoke", "US-002, US-008", async () => {
  const build = async (label) => {
    const dir = path.join(out, `package-${label}`);
    await rm(dir, { recursive: true, force: true });
    const r = spawnSync(process.execPath, [path.join(root, "scripts/package-mg3.mjs"), dir], { cwd: root, encoding: "utf8", timeout: 120000 });
    assert(r.status === 0, `package build ${label} failed: ${(r.stderr || r.stdout).slice(-700)}`);
    const files = await walkFiles(dir);
    const manifestBytes = await readFile(path.join(dir, "release-manifest.json"));
    return { dir, files, manifestBytes, manifest: JSON.parse(manifestBytes.toString("utf8")) };
  };
  const a = await build("a"), b = await build("b");
  assert(a.manifestBytes.equals(b.manifestBytes), "release manifest differs between two builds");
  assert(eq(a.files, b.files), "package file list differs between builds");
  for (const name of a.files.filter((n) => n !== "release-manifest.json")) {
    assert(sha(await readFile(path.join(a.dir, name))) === sha(await readFile(path.join(b.dir, name))), `package file differs between builds: ${name}`);
  }
  const expectedEntries = [...RUNTIME_INPUTS, "README.md", "release-manifest.json"].sort();
  assert(eq(a.files, expectedEntries), `package entries differ: ${JSON.stringify(a.files)}`);
  const m = a.manifest;
  assert(m.kind === "unified-studio-release-manifest" && m.schemaVersion === 1, `manifest kind/schema ${m.kind}/${m.schemaVersion}`);
  assert(m.version === VERSION, `manifest version ${m.version}`);
  assert(m.suite?.revision === report.candidate.head && m.suite?.tree === report.candidate.tree, `manifest suite identity mismatch: ${JSON.stringify(m.suite)}`);
  assert(m.inputsVerifiedAgainst === report.candidate.head, `inputsVerifiedAgainst ${m.inputsVerifiedAgainst} != HEAD`);
  assert(typeof m.node === "string" && m.node.length > 0, "manifest node missing");
  for (const app of ["notepad", "markdown", "notebook"]) {
    const manifest = JSON.parse((await read(`adapters/${app}/workbench-derivation.json`)).toString("utf8"));
    const peer = m.peers?.[app];
    assert(peer, `manifest missing peer ${app}`);
    assert(peer.sourceRepo === manifest.sourceRepo && peer.sourceFile === manifest.sourceFile &&
      peer.commit === manifest.sourceCommits.launcherPin && peer.blob === manifest.sourceBlob &&
      peer.bytes === manifest.sourceBytes && peer.sha256 === (typeof manifest.sourceSha256 === "string" ? manifest.sourceSha256 : null),
      `manifest peer pin mismatch for ${app}: ${JSON.stringify(peer)}`);
  }
  assert(eq(Object.keys(m.peers || {}).sort(), ["markdown", "notebook", "notepad"]), `manifest peers keys ${JSON.stringify(Object.keys(m.peers || {}))}`);
  const expectedFiles = [...RUNTIME_INPUTS, "README.md"].sort();
  assert(eq(Object.keys(m.files || {}).sort(), expectedFiles), `manifest files keys differ: ${JSON.stringify(Object.keys(m.files || {}).sort())}`);
  for (const name of expectedFiles) {
    assert(m.files[name] === sha(await readFile(path.join(a.dir, name))), `manifest file hash mismatch for ${name}`);
  }
  for (const name of a.files) {
    assert(!/(^|\/)(LICEN[CS]E|COPYING|NOTICE)$/i.test(name), `package contains license/notice file ${name}`);
    assert(!/\.(wasm|whl|zip)$/i.test(name), `package contains runtime asset ${name}`);
  }
  const generatedReadme = (await readFile(path.join(a.dir, "README.md"))).toString("utf8");
  for (const needle of ["Release 0.3.0", "docs/release.md", "CSV assets", "Structured assets", "not distributed"]) {
    assert(generatedReadme.includes(needle), `package README missing ${JSON.stringify(needle)}`);
  }
  const pinned = [];
  for (const app of ["notepad", "markdown", "notebook"]) {
    const manifest = JSON.parse((await read(`adapters/${app}/workbench-derivation.json`)).toString("utf8"));
    const expected = execFileSync("git", ["-C", path.join(peerRoot, manifest.sourceRepo), "show",
      `${manifest.sourceCommits.launcherPin}:${manifest.sourceFile}`], { maxBuffer: 1 << 28 });
    pinned.push({ app, bytes: expected, prefix: expected.subarray(0, 96), mid: expected.subarray(Math.floor(expected.length / 2), Math.floor(expected.length / 2) + 96) });
  }
  for (const name of a.files) {
    const bytes = await readFile(path.join(a.dir, name));
    for (const p of pinned) assert(!bytes.includes(p.prefix) && !bytes.includes(p.mid), `package ${name} contains ${p.app} peer bytes`);
  }
  // Smoke the packaged launcher.
  const ws = path.join(out, "package-ws");
  await rm(ws, { recursive: true, force: true });
  await mkdir(ws, { recursive: true });
  await writeFile(path.join(ws, "seed.txt"), "release smoke\n");
  const child = spawn(process.execPath, [path.join(a.dir, "launcher/main.ts"), "--peer-root", peerRoot, "--workspace", ws, "--close-on-stdin-end"],
    { cwd: a.dir, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const lines = createInterface({ input: child.stdout });
  let stderr = "";
  child.stderr.on("data", (b) => { if (stderr.length < 5000) stderr += b.toString(); });
  const closed = new Promise((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
  try {
    const readyLine = await Promise.race([
      new Promise((resolve, reject) => { lines.once("line", resolve); child.once("error", reject); }),
      delay(30000).then(() => { throw Error(`packaged readiness timeout ${stderr}`); }),
      closed.then((x) => { throw Error(`packaged launcher exited ${JSON.stringify(x)} ${stderr}`); }),
    ]);
    const app = JSON.parse(readyLine);
    assert(app.origin.startsWith("http://127.0.0.1:") && app.peerOrigin && app.peerOrigin !== app.origin, `packaged origins ${JSON.stringify(app)}`);
    const session = await fetch(app.origin + "/session.json").then((r) => r.json());
    assert(session.sessionToken && session.peerOrigin === app.peerOrigin && session.execOrigin && session.execOrigin !== app.origin && session.execOrigin !== app.peerOrigin,
      `session origins/token mismatch: ${JSON.stringify({ peerOrigin: session.peerOrigin, execOrigin: session.execOrigin, hasToken: Boolean(session.sessionToken) })}`);
    const routes = {};
    const get = async (base, route) => {
      const res = await fetch(base + route);
      const bytes = Buffer.from(await res.arrayBuffer());
      return { res, bytes };
    };
    for (const p of pinned) {
      const route = `/${p.app}.html`;
      const { res, bytes } = await get(app.peerOrigin, route);
      assert(res.status === 200 && bytes.equals(p.bytes), `packaged ${route} not byte-exact (${res.status}, ${bytes.length}/${p.bytes.length})`);
      routes[route] = { status: res.status, sha256: sha(bytes), bytes: bytes.length };
    }
    for (const [route, file, type] of [
      ["/csv.html", "workbenches/csv/index.html", "text/html"],
      ["/structured.html", "workbenches/structured/index.html", "text/html"],
      ["/csv-ui.js", "workbenches/csv/csv-ui.js", "text/javascript"],
      ["/csv-core.js", "workbenches/csv/csv-core.js", "text/javascript"],
      ["/csv-calc.js", "workbenches/csv/csv-calc.js", "text/javascript"],
      ["/structured-ui.js", "workbenches/structured/structured-ui.js", "text/javascript"],
      ["/structured-core.js", "workbenches/structured/structured-core.js", "text/javascript"],
      ["/csv-workbench-adapter.js", "adapters/csv/csv-workbench-adapter.js", "text/javascript"],
      ["/structured-workbench-adapter.js", "adapters/structured/structured-workbench-adapter.js", "text/javascript"],
    ]) {
      const { res, bytes } = await get(app.peerOrigin, route);
      const committed = await read(file);
      assert(res.status === 200 && bytes.equals(committed), `packaged ${route} bytes/status differ (${res.status})`);
      assert((res.headers.get("content-type") || "").includes(type), `packaged ${route} content-type ${res.headers.get("content-type")}`);
      assert(!res.headers.get("content-security-policy"), `packaged ${route} unexpectedly carries CSP`);
      routes[route] = { status: res.status, sha256: sha(bytes), bytes: bytes.length };
    }
    for (const [route, marker] of [
      ["/csv-workbench.html", '<script src="/csv-workbench-adapter.js"></script>'],
      ["/structured-workbench.html", '<script src="/structured-workbench-adapter.js"></script>'],
    ]) {
      const { res, bytes } = await get(app.peerOrigin, route);
      const csp = res.headers.get("content-security-policy");
      const text = bytes.toString("utf8");
      assert(res.status === 200 && (res.headers.get("content-type") || "").includes("text/html"), `packaged ${route} status/type ${res.status}`);
      assert(text.includes(marker), `packaged ${route} missing adapter marker`);
      assert(csp === `frame-ancestors ${app.origin}`, `packaged ${route} CSP ${JSON.stringify(csp)}`);
      routes[route] = { status: res.status, sha256: sha(bytes), bytes: bytes.length, csp };
    }
    const peerRead = await fetch(app.peerOrigin + "/api/v1/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert(peerRead.status === 404, `packaged peer API status ${peerRead.status}`);
    const peerSession = await fetch(app.peerOrigin + "/session.json");
    assert(peerSession.status >= 400, `packaged peer /session.json status ${peerSession.status}`);
    const suiteRead = await fetch(app.origin + "/api/v1/read", { method: "POST", headers: { "Content-Type": "application/json", Origin: app.origin, "X-Studio-Session": session.sessionToken },
      body: JSON.stringify({ schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace", relativePath: "seed.txt" }) });
    assert(suiteRead.status === 200, `packaged suite read status ${suiteRead.status}`);
    builtPackage = { dir: a.dir, manifest: m, manifestSha256: sha(a.manifestBytes), files: a.files };
    return { version: m.version, suite: m.suite, inputsVerifiedAgainst: m.inputsVerifiedAgainst, entries: a.files.length,
      manifestHashedFiles: Object.keys(m.files).length, runtimeInputs: RUNTIME_INPUTS.length, manifestSha256: sha(a.manifestBytes),
      deterministic: true, peers: m.peers, routes };
  } finally {
    try { child.stdin.end(); } catch {}
    await Promise.race([closed, delay(5000)]);
    try { child.kill(); } catch {}
    lines.close();
  }
});

// ---------- upgrade/rollback rehearsal ----------
await run("REL-REHEARSE-01", "Upgrade and rollback rehearsal passes with the 0.3.0 manifest", "US-002, US-008", async () => {
  const dir = path.join(out, "rehearsal");
  await rm(dir, { recursive: true, force: true });
  const r = spawnSync(process.execPath, [path.join(root, "scripts/release-rehearse.mjs"), "--peer-root", peerRoot, "--out", dir, "--expect-head", report.candidate.head],
    { cwd: root, encoding: "utf8", timeout: 600000 });
  assert(r.status === 0, `rehearsal failed exit ${r.status}: ${(r.stderr || r.stdout).slice(-700)}`);
  const reportPath = path.join(dir, "mg7-rehearsal-report.json");
  const bytes = await readFile(reportPath);
  const rr = JSON.parse(bytes.toString("utf8"));
  assert(rr.status === "pass", `rehearsal status ${rr.status}`);
  assert(Array.isArray(rr.assertions) && rr.assertions.length > 0 && rr.assertions.every((a) => a.pass), `rehearsal assertion failed: ${JSON.stringify((rr.assertions || []).filter((a) => !a.pass))}`);
  const steps = (rr.steps || []).map((s) => s.step || s.label);
  for (const needed of ["install-current", "rollback-baseline", "upgrade-current"]) assert(steps.includes(needed), `rehearsal step missing ${needed}: ${JSON.stringify(steps)}`);
  assert(rr.releaseManifest?.version === VERSION, `rehearsal manifest version ${rr.releaseManifest?.version}`);
  assert(rr.releaseManifest?.suite?.revision === report.candidate.head && rr.releaseManifest?.suite?.tree === report.candidate.tree, "rehearsal manifest suite identity mismatch");
  rehearsalReport = { status: rr.status, assertions: rr.assertions.length, steps, manifestSha256: sha(bytes) };
  return { exit: r.status, status: rr.status, assertions: rr.assertions.length, steps, manifestVersion: rr.releaseManifest.version,
    suite: rr.releaseManifest.suite, reportSha256: sha(bytes) };
});

// ---------- amended MG7 release battery ----------
const runChildReport = async (label, script, args, reportName, timeoutMs) => {
  const dir = path.join(out, label);
  await rm(dir, { recursive: true, force: true });
  const r = spawnSync(process.execPath, [path.join(root, script), dir, ...args], { cwd: root, encoding: "utf8", timeout: timeoutMs });
  const reportPath = path.join(dir, reportName);
  let bytes, parsed;
  try { bytes = await readFile(reportPath); parsed = JSON.parse(bytes.toString("utf8")); }
  catch { throw Error(`${script} produced no readable report (exit ${r.status}): ${(r.stderr || r.stdout || "").slice(-700)}`); }
  return { exit: r.status, dir, reportPath, bytes, parsed, stderr: r.stderr || "", stdout: r.stdout || "" };
};
await run("REL-MG7-01", "Amended MG7 release battery passes (service rows) at 0.3.0", "US-002, US-008", async () => {
  const r = await runChildReport("mg7", "scripts/check-mg7.mjs",
    ["--peer-root", peerRoot, "--expect-head", report.candidate.head], "mg7-report.json", 900000);
  const rep = r.parsed;
  const counts = rep.summary || {};
  assert(r.exit === 0 && counts.fail === 0 && (counts.blocked || 0) === 0, `MG7 battery failed exit=${r.exit} ${JSON.stringify(counts)}: ${r.stderr.slice(-500)}`);
  const required = ["MG7-ID-01", "MG7-PINS-01", "MG7-PKG-01", "MG7-SETUP-01", "MG7-REH-01", "MG7-LIC-01", "MG7-OFF-01"];
  for (const id of required) {
    const c = rep.checks.find((x) => x.id === id);
    assert(c && c.status === "pass", `${id} is not pass: ${JSON.stringify(c && c.status)}`);
  }
  for (const id of ["MG7-REG-01", "MG7-PLAT-01", "MG7-PLAT-02"]) {
    const c = rep.checks.find((x) => x.id === id);
    assert(c && c.status === "unrun", `${id} expected unrun without browser: ${JSON.stringify(c && c.status)}`);
  }
  return { summary: counts, required: required.length, unrun: ["MG7-REG-01", "MG7-PLAT-01", "MG7-PLAT-02"], reportSha256: sha(r.bytes), reportPath: r.reportPath };
});

// ---------- amended post-MG7 remediation battery (full host) ----------
await run("REL-MGRM-01", "Amended post-MG7 remediation battery passes with controls and both browsers", "US-002, US-008", async () => {
  const r = await runChildReport("mgrm", "scripts/check-mg7-remediation.mjs",
    ["--peer-root", peerRoot, "--browser", "--playwright-module", path.resolve(opt["playwright-module"]),
      "--controls", "--expect-head", report.candidate.head], "mg7-remediation-report.json", 2400000);
  const rep = r.parsed;
  const counts = rep.summary || {};
  assert(r.exit === 0 && counts.fail === 0 && (counts.blocked || 0) === 0, `remediation battery failed exit=${r.exit} ${JSON.stringify(counts)}: ${r.stderr.slice(-500)}`);
  const required = ["MGRM-ID-01", "MGRM-PKG-01", "MGRM-PKG-02", "MGRM-SEL-01", "MGRM-MD-01", "MGRM-REG-01", "MGRM-SELF-01"];
  for (const id of required) {
    const c = rep.checks.find((x) => x.id === id);
    assert(c && c.status === "pass", `${id} is not pass: ${JSON.stringify(c && c.status)}`);
  }
  const isWin = process.platform === "win32";
  const hostId = isWin ? "MGRM-PLAT-01" : "MGRM-PLAT-02";
  const otherId = isWin ? "MGRM-PLAT-02" : "MGRM-PLAT-01";
  const host = rep.checks.find((x) => x.id === hostId);
  const other = rep.checks.find((x) => x.id === otherId);
  assert(host && host.status === "pass", `${hostId} is not pass on this host: ${JSON.stringify(host && host.status)}`);
  assert(other && other.status === "unrun", `${otherId} expected unrun on this host: ${JSON.stringify(other && other.status)}`);
  return { summary: counts, host: { id: hostId, status: host.status }, other: { id: otherId, status: other.status },
    reportSha256: sha(r.bytes), reportPath: r.reportPath };
});

// ---------- final self ----------
await run("REL-SELF-02", "Worktree still clean; battery bytes match HEAD; tag still peels to candidate", "US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  assert(status === "", `worktree became dirty during verification:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-release-0.3.0.mjs"]) === "scripts/check-release-0.3.0.mjs", "battery is not tracked");
  const disk = await read("scripts/check-release-0.3.0.mjs");
  const committed = execFileSync("git", ["show", "HEAD:scripts/check-release-0.3.0.mjs"], { cwd: root });
  assert(disk.equals(committed), `battery bytes differ from HEAD (${sha(disk)} vs ${sha(committed)})`);
  const tagCommit = git(["rev-parse", `${TAG}^{commit}`]);
  assert(git(["rev-parse", `${TAG}^{tree}`]) === git(["rev-parse", `${tagCommit}^{tree}`]), "tag tree no longer matches its commit tree");
  const tagVersion = execFileSync("git", ["show", `${tagCommit}:VERSION`], { cwd: root, encoding: "utf8" });
  assert(tagVersion === "0.3.0\n", `tag commit VERSION changed: ${JSON.stringify(tagVersion)}`);
  let tagAncestor = false;
  try { execFileSync("git", ["merge-base", "--is-ancestor", tagCommit, report.candidate.head], { cwd: root }); tagAncestor = true; } catch { tagAncestor = false; }
  assert(tagAncestor, "tag commit is no longer an ancestor of HEAD");
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, batterySha256: sha(disk), tag: TAG };
});

// ---------- report ----------
report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
if (builtPackage) report.builtPackage = { manifestSha256: builtPackage.manifestSha256, version: builtPackage.manifest.version, suite: builtPackage.manifest.suite, entries: builtPackage.files.length };
if (rehearsalReport) report.rehearsal = rehearsalReport;
const reportPath = path.join(out, "release-0.3.0-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.blocked} blocked / ${report.summary.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(await readFile(reportPath))}`);
process.exit(hasFail ? 1 : 0);
