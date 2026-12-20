#!/usr/bin/env node
// Independent MG7 release verification. Evidence goes to the caller-supplied
// directory. Authored by the Architect; the secondary coder delivered skeletons
// for the three previous gates, so the Architect assumed the verifier role here
// from the outset. The Architect did not implement the MG7 product.
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, readFile, readdir, rm, writeFile, stat } from "node:fs/promises";
import { tmpdir, release } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

const { values: opt, positionals } = parseArgs({ options: {
  "peer-root": { type: "string" }, browser: { type: "boolean" },
  "playwright-module": { type: "string" }, "expect-head": { type: "string" },
}, allowPositionals: true, strict: true });
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = positionals[0] && path.resolve(positionals[0]);
if (positionals.length !== 1 || !path.isAbsolute(positionals[0]) || !opt["peer-root"] ||
    !path.isAbsolute(opt["peer-root"]) || !out || out === root || out.startsWith(root + path.sep)) {
  console.error("Usage: node scripts/check-mg7.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser] [--playwright-module <path>]");
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const sha = b => createHash("sha256").update(b).digest("hex");
const git = (args, cwd = root) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const BATTERY = "scripts/check-mg7.mjs";
const VERSION = "0.4.1";
const PACKAGED = [
  "launcher/main.ts", "launcher/transfer.ts",
  "launcher/exec.ts", "launcher/exec.html",
  "launcher/exec.js", "launcher/app.js",
  "launcher/index.html", "contracts/v1/index.ts",
  "adapters/notepad/studio-workbench-adapter.js", "adapters/notepad/derive.mjs",
  "adapters/notepad/workbench-derivation.json", "adapters/markdown/markdown-workbench-adapter.js",
  "adapters/markdown/derive.mjs", "adapters/markdown/workbench-derivation.json",
  "adapters/notebook/notebook-workbench-adapter.js", "adapters/notebook/derive.mjs",
  "adapters/notebook/workbench-derivation.json", "adapters/csv/csv-workbench-adapter.js",
  "adapters/csv/derive.mjs", "adapters/csv/workbench-derivation.json",
  "workbenches/csv/index.html", "workbenches/csv/csv-ui.js",
  "workbenches/csv/csv-core.js", "workbenches/csv/csv-calc.js",
  "adapters/structured/structured-workbench-adapter.js", "adapters/structured/derive.mjs",
  "adapters/structured/workbench-derivation.json", "workbenches/structured/index.html",
  "workbenches/structured/structured-ui.js", "workbenches/structured/structured-core.js"
];
const ACCEPTED_MG4 = "b256d75ecf2001a9c51ce68ead5063b6d4847c34";
const ACCEPTED_MG5 = "09253aa41a66c1ba8016c57f9ecc5ee407e3ab97";
const ACCEPTED_MG6 = "c3e1ff583acfd6b2d9c1209bd32c2694d92dcd60";

const report = {
  kind: "MG7 independent verification battery",
  candidate: { root, head: git(["rev-parse", "HEAD"]), tree: git(["rev-parse", "HEAD^{tree}"]) },
  requirements: ["US-002", "US-008"],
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

async function start(packageDir, ws) {
  const child = spawn(process.execPath, [path.join(packageDir, "launcher/main.ts"), "--peer-root", peerRoot,
    "--workspace", ws, "--close-on-stdin-end"], { cwd: packageDir, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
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
  return { ...app, token: session.sessionToken, execOrigin: session.execOrigin, stop };
}
function workspaceRecord(relativePath) {
  return { schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace", relativePath };
}
const transferBody = (id, target, text) => ({
  workspace: workspaceRecord(target),
  transfer: { schemaVersion: 1, kind: "transfer", transferId: id, sourceApp: "notepad", targetApp: "markdown",
    document: { schemaVersion: 1, kind: "document", id: "mg7-doc", revision: 1, dirty: false, format: "txt",
      language: "text", source: { kind: "text", text, encoding: "utf-8", lineEndings: "lf" } }, status: "pending" },
});
async function postJson(app, route, body) {
  const response = await fetch(app.origin + route, { method: "POST",
    headers: { "Content-Type": "application/json", "X-Studio-Session": app.token, Origin: app.origin },
    body: JSON.stringify(body) });
  let parsed = null; try { parsed = await response.json(); } catch {}
  return { status: response.status, body: parsed };
}
async function freshWorkspace(label) {
  const ws = path.join(out, "ws", label);
  await rm(ws, { recursive: true, force: true }); await mkdir(path.join(ws, "out"), { recursive: true });
  await writeFile(path.join(ws, "seed.txt"), "seed\n");
  return ws;
}
async function walkFiles(dir) {
  const files = [];
  const walk = async current => { for (const e of await readdir(current, { withFileTypes: true })) {
    const full = path.join(current, e.name);
    if (e.name === ".git") continue;
    if (e.isDirectory()) await walk(full); else files.push(path.relative(dir, full).split(path.sep).join("/"));
  } };
  await walk(dir); return files.sort();
}

// ---------------------------------------------------------------- identity
await run("MG7-ID-01", "Frozen identity, clean start, version and frozen assets", "US-008", async () => {
  const problems = [];
  if (opt["expect-head"] && report.candidate.head !== opt["expect-head"])
    problems.push(`expected HEAD ${opt["expect-head"]}, observed ${report.candidate.head}`);
  const dirty = git(["status", "--porcelain"]).split(/\r?\n/).filter(Boolean);
  if (dirty.length) problems.push(`worktree is not clean at verifier start: ${JSON.stringify(dirty)}`);
  if (git(["ls-files", "--error-unmatch", BATTERY]) !== BATTERY) problems.push("battery file is not tracked");
  const version = (await file("VERSION")).toString();
  if (version !== `${VERSION}\n`) problems.push(`VERSION is not ${VERSION}: ${JSON.stringify(version)}`);
  // git status alone can be masked by a stale stat cache; every packaged path
  // must equal its committed blob on disk, or the package would attest bytes
  // that are not in the frozen revision.
  const mismatched = [];
  for (const p of PACKAGED) {
    const disk = await readFile(path.join(root, p));
    const committed = execFileSync("git", ["show", `HEAD:${p}`], { cwd: root });
    if (!disk.equals(committed)) mismatched.push({ path: p, diskBytes: disk.length, committedBytes: committed.length });
  }
  if (mismatched.length) problems.push(`packaged paths differ from the committed revision: ${JSON.stringify(mismatched)}`);
  if (problems.length) throw Error(problems.join("; "));
  return { head: report.candidate.head, tree: report.candidate.tree, expectedHead: opt["expect-head"] || null,
    clean: true, version: VERSION, packagedPaths: PACKAGED.length, packagedBytesMatchCommit: true };
});

// ---------------------------------------------------------------- pins
await run("MG7-PINS-01", "Peer pin verification passes on the real root and fails closed on a wrong root", "US-002, US-008", async () => {
  const beforeStatus = {};
  for (const app of ["notepad", "markdown", "notebook"]) {
    const manifest = JSON.parse(await readFile(path.join(root, `adapters/${app}/workbench-derivation.json`), "utf8"));
    beforeStatus[app] = { head: git(["-C", path.join(peerRoot, manifest.sourceRepo), "rev-parse", "HEAD"]),
      clean: git(["-C", path.join(peerRoot, manifest.sourceRepo), "status", "--porcelain"]) === "" };
  }
  const good = spawn(process.execPath, [path.join(root, "scripts/verify-pins.mjs"), "--peer-root", peerRoot], { cwd: root });
  let goodOut = ""; good.stdout.on("data", b => { goodOut += b; });
  const goodExit = await new Promise(resolve => good.once("close", resolve));
  const lines = goodOut.trim().split(/\r?\n/).map(line => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
  const summary = lines.find(l => l.kind === "verify-pins/summary");
  const peers = lines.filter(l => l.kind === "verify-pins/peer");
  if (goodExit !== 0 || summary?.status !== "pass" || summary?.matched !== 3 || peers.length !== 3)
    throw Error(`verify-pins did not pass: exit=${goodExit} ${goodOut.slice(-500)}`);
  for (const app of ["notepad", "markdown", "notebook"]) {
    const manifest = JSON.parse(await readFile(path.join(root, `adapters/${app}/workbench-derivation.json`), "utf8"));
    const record = peers.find(p => p.app === app);
    if (!record || record.expectedCommit !== manifest.sourceCommits.launcherPin ||
        record.expectedBlob !== manifest.sourceBlob || record.expectedBytes !== manifest.sourceBytes)
      throw Error(`${app}: printed pins do not match the manifest`);
  }
  // A scratch root with unrelated repos must fail closed and write nothing.
  const fake = path.join(out, "fake-peer-root");
  await rm(fake, { recursive: true, force: true });
  for (const app of ["notepad", "markdown", "notebook"]) {
    const dir = path.join(fake, `${app}_studio`); await mkdir(dir, { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: dir });
    await writeFile(path.join(dir, "placeholder.html"), "not the pinned file\n");
    execFileSync("git", ["add", "-A"], { cwd: dir });
    execFileSync("git", ["-c", "user.name=Verifier", "-c", "user.email=v@example.invalid", "commit", "-qm", "fake"], { cwd: dir });
  }
  const filesBefore = await walkFiles(fake);
  const bad = spawn(process.execPath, [path.join(root, "scripts/verify-pins.mjs"), "--peer-root", fake], { cwd: root });
  let badOut = "", badErr = ""; bad.stdout.on("data", b => { badOut += b; }); bad.stderr.on("data", b => { badErr += b; });
  const badExit = await new Promise(resolve => bad.once("close", resolve));
  const filesAfter = await walkFiles(fake);
  if (badExit === 0) throw Error("verify-pins accepted an unrelated peer root");
  if (!/FAIL/.test(`${badOut}\n${badErr}`)) throw Error(`verify-pins did not print an exact failure: ${badOut.slice(-300)} ${badErr.slice(-300)}`);
  if (JSON.stringify(filesBefore) !== JSON.stringify(filesAfter)) throw Error("verify-pins wrote into the peer root");
  for (const app of ["notepad", "markdown", "notebook"]) {
    const manifest = JSON.parse(await readFile(path.join(root, `adapters/${app}/workbench-derivation.json`), "utf8"));
    const after = { head: git(["-C", path.join(peerRoot, manifest.sourceRepo), "rev-parse", "HEAD"]),
      clean: git(["-C", path.join(peerRoot, manifest.sourceRepo), "status", "--porcelain"]) === "" };
    if (JSON.stringify(after) !== JSON.stringify(beforeStatus[app])) throw Error(`${app}: real peer changed during verification`);
  }
  return { summary, peers: peers.map(p => ({ app: p.app, commit: p.expectedCommit, blob: p.expectedBlob, bytes: p.expectedBytes })),
    wrongRoot: { exit: badExit, wroteNothing: true }, peersUnchanged: true };
});

// ---------------------------------------------------------------- package
let built = null;
await run("MG7-PKG-01", "Deterministic package with a complete release manifest and no peer bytes", "US-008", async () => {
  const build = async label => {
    const dir = path.join(out, `package-${label}`);
    await rm(dir, { recursive: true, force: true });
    execFileSync(process.execPath, [path.join(root, "scripts/package-mg3.mjs"), dir], { cwd: root, encoding: "utf8" });
    const files = await walkFiles(dir);
    const manifestBytes = await readFile(path.join(dir, "release-manifest.json"));
    const manifest = JSON.parse(manifestBytes.toString("utf8"));
    return { dir, files, manifestBytes, manifest };
  };
  const a = await build("a"), b = await build("b");
  if (!a.manifestBytes.equals(b.manifestBytes)) throw Error("release manifest differs between two builds");
  const filesA = a.files.filter(f => f !== "release-manifest.json");
  const filesB = b.files.filter(f => f !== "release-manifest.json");
  if (JSON.stringify(filesA) !== JSON.stringify(filesB)) throw Error("package file list differs between builds");
  for (const name of filesA) {
    if (sha(await readFile(path.join(a.dir, name))) !== sha(await readFile(path.join(b.dir, name))))
      throw Error(`package file differs between builds: ${name}`);
  }
  const m = a.manifest;
  if (m.version !== VERSION) throw Error(`manifest version ${m.version}`);
  if (m.suite?.revision !== report.candidate.head || m.suite?.tree !== report.candidate.tree)
    throw Error(`manifest suite identity mismatch: ${JSON.stringify(m.suite)}`);
  for (const app of ["notepad", "markdown", "notebook"]) {
    const manifest = JSON.parse(await readFile(path.join(root, `adapters/${app}/workbench-derivation.json`), "utf8"));
    if (m.peers?.[app]?.commit !== manifest.sourceCommits.launcherPin ||
        m.peers?.[app]?.blob !== manifest.sourceBlob || m.peers?.[app]?.bytes !== manifest.sourceBytes)
      throw Error(`manifest peer pin mismatch: ${app}`);
  }
  for (const name of filesA) {
    if (m.files?.[name] !== sha(await readFile(path.join(a.dir, name))))
      throw Error(`manifest file hash mismatch: ${name}`);
  }
  if (filesA.some(f => f.endsWith(".wasm") || f.endsWith(".whl") || f.endsWith(".zip"))) throw Error("package contains runtime assets");
  const pinned = [];
  for (const app of ["notepad", "markdown", "notebook"]) {
    const manifest = JSON.parse(await readFile(path.join(root, `adapters/${app}/workbench-derivation.json`), "utf8"));
    const expected = execFileSync("git", ["-C", path.join(peerRoot, manifest.sourceRepo), "show",
      `${manifest.sourceCommits.launcherPin}:${manifest.sourceFile}`], { maxBuffer: 1 << 28 });
    pinned.push({ app, prefix: expected.subarray(0, 96), mid: expected.subarray(Math.floor(expected.length / 2), Math.floor(expected.length / 2) + 96) });
  }
  for (const name of filesA) {
    const bytes = await readFile(path.join(a.dir, name));
    for (const { app, prefix, mid } of pinned) {
      if (bytes.includes(prefix) || bytes.includes(mid)) throw Error(`package contains ${app} peer bytes in ${name}`);
    }
  }
  built = a;
  return { files: a.files, manifestSha256: sha(a.manifestBytes), deterministic: true,
    version: m.version, suite: m.suite, peers: m.peers, fileCount: filesA.length };
});

// ---------------------------------------------------------------- setup
await run("MG7-SETUP-01", "A fresh package starts with the documented command and preserves every boundary", "US-002, US-008", async () => {
  if (!built) throw Error("package build did not pass");
  const ws = await freshWorkspace("setup");
  const app = await start(built.dir, ws);
  try {
    const pins = {};
    for (const [appName, route] of [["notepad", "/notepad.html"], ["markdown", "/markdown.html"], ["notebook", "/notebook.html"]]) {
      const manifest = JSON.parse(await readFile(path.join(root, `adapters/${appName}/workbench-derivation.json`), "utf8"));
      const expected = execFileSync("git", ["-C", path.join(peerRoot, manifest.sourceRepo), "show",
        `${manifest.sourceCommits.launcherPin}:${manifest.sourceFile}`], { maxBuffer: 1 << 28 });
      const bytes = Buffer.from(await (await fetch(app.peerOrigin + route)).arrayBuffer());
      if (!bytes.equals(expected)) throw Error(`${route} is not byte-exact`);
      pins[route] = sha(bytes);
    }
    const read = await postJson(app, "/api/v1/read", workspaceRecord("seed.txt"));
    if (read.status !== 200) throw Error(`read failed: ${read.status}`);
    const committed = await postJson(app, "/api/v1/transfer", transferBody("tr-mg7-setup", "out/setup.md", "setup transfer\n"));
    if (committed.status !== 200 || committed.body?.transfer?.status !== "committed")
      throw Error(`packaged transfer failed: ${JSON.stringify(committed)}`);
    const csp = (await fetch(app.execOrigin + "/exec.html")).headers.get("content-security-policy") || "";
    if (!csp.startsWith("default-src 'none'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'"))
      throw Error(`exec CSP mismatch: ${csp}`);
    const execApi = await fetch(app.execOrigin + "/api/v1/read", { method: "POST", body: "{}" }).then(r => r.status);
    if (execApi !== 404) throw Error(`exec origin exposed the API (${execApi})`);
    return { pins, read: 200, transfer: committed.body.transfer.receipt, execBoundary: { api: execApi } };
  } finally { await app.stop(); }
});

// ---------------------------------------------------------------- rehearsal
await run("MG7-REH-01", "Upgrade and rollback rehearsal preserves workspace, journal and pins", "US-002", async () => {
  const dir = path.join(out, "rehearsal");
  await rm(dir, { recursive: true, force: true });
  const args = [path.join(root, "scripts/release-rehearse.mjs"), "--peer-root", peerRoot, "--out", dir];
  if (opt["expect-head"]) args.push("--expect-head", opt["expect-head"]);
  const child = spawn(process.execPath, args, { cwd: root });
  let stdout = "", stderr = "";
  child.stdout.on("data", b => { stdout += b; });
  child.stderr.on("data", b => { if (stderr.length < 6000) stderr += b; });
  const exit = await new Promise(resolve => child.once("close", resolve));
  if (exit !== 0) throw Error(`rehearsal failed (exit ${exit}): ${stdout.slice(-600)} ${stderr.slice(-600)}`);
  const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
  let summary = null;
  try { summary = JSON.parse(await readFile(path.join(dir, "mg7-rehearsal-report.json"), "utf8")); } catch {}
  for (let i = lines.length - 1; i >= 0 && !summary; i--) { try { const p = JSON.parse(lines[i]); if (p.assertions && p.steps) summary = p; } catch {} }
  if (!summary) {
    const start = stdout.indexOf("{\n");
    if (start >= 0) { try { summary = JSON.parse(stdout.slice(start)); } catch {} }
  }
  if (!summary) throw Error(`rehearsal summary not found: ${stdout.slice(-500)}`);
  if (summary.status !== "pass") throw Error(`rehearsal status ${summary.status}`);
  if (!summary.assertions.every(a => a.pass)) throw Error(`rehearsal assertion failed: ${JSON.stringify(summary.assertions.filter(a => !a.pass))}`);
  const steps = summary.steps.map(s => s.label || s.step).filter(Boolean);
  for (const needed of ["install-current", "rollback-baseline", "upgrade-current"]) {
    if (!steps.includes(needed)) throw Error(`rehearsal step missing: ${needed}`);
  }
  const baseline = summary.steps.find(s => s.label === "rollback-baseline");
  if (!baseline || baseline.observations?.transferProbeStatus !== 404 ||
      baseline.observations?.execOriginAdvertised !== false)
    throw Error(`rehearsal did not record the baseline's missing features honestly: ${JSON.stringify(baseline?.observations)}`);
  return { exit, status: summary.status, assertions: summary.assertions.length, steps,
    baselineMissingFeaturesRecorded: true, baselineProbe: baseline.observations };
});

// ---------------------------------------------------------------- licenses
await run("MG7-LIC-01", "Licenses and notices are recorded and no peer bytes are distributed", "US-008", async () => {
  const doc = (await file("docs/release.md")).toString();
  for (const needle of ["0.4.1", "GPL", "not distributed", "Apache-2.0"]) {
    if (!doc.toLowerCase().includes(needle.toLowerCase())) throw Error(`release doc missing ${JSON.stringify(needle)}`);
  }
  const licenseText = (await file("LICENSE")).toString("utf8");
  if (!/Apache License/i.test(licenseText) || !/Version 2\.0/.test(licenseText) || !/Copyright 2026 KupipiKuki/.test(licenseText)) throw Error("LICENSE is not the Apache-2.0 text with the recorded copyright");
  const noticeText = (await file("NOTICE")).toString("utf8");
  if (!/Unified Studio/.test(noticeText) || !/Copyright 2026 KupipiKuki/.test(noticeText)) throw Error("NOTICE is missing the recorded copyright");
  const licenses = {};
  for (const app of ["notepad", "markdown", "notebook"]) {
    const text = (await readFile(path.join(peerRoot, `${app}_studio`, "LICENSE"))).toString();
    if (!/GNU GENERAL PUBLIC LICENSE/i.test(text) || !/Version 3/i.test(text)) throw Error(`${app} is not GPLv3`);
    licenses[app] = "GPL-3.0";
  }
  if (built) {
    const bad = built.files.filter(f => /(^|\/)(LICEN[CS]E|COPYING|NOTICE)$/i.test(f) && !["LICENSE", "NOTICE"].includes(f));
    if (bad.length) throw Error(`package contains unexpected nested/peer license or notice files: ${JSON.stringify(bad)}`);
  }
  return { suite: "Apache-2.0", peers: licenses, peerBytesDistributed: false, pyodideDistributed: false };
});

// ---------------------------------------------------------------- offline
await run("MG7-OFF-01", "Offline behavior is documented and pins are served without a network fetch", "US-008", async () => {
  const doc = (await file("docs/release.md")).toString();
  if (!/CDN/i.test(doc) || !/offline|network/i.test(doc)) throw Error("release doc does not state the CDN/offline limitation");
  if (!built) throw Error("package build did not pass");
  const ws = await freshWorkspace("offline");
  const app = await start(built.dir, ws);
  try {
    const note = Buffer.from(await (await fetch(app.peerOrigin + "/notepad.html")).arrayBuffer());
    if (note.length !== 175828) throw Error(`pin length ${note.length}`);
    return { pinsServed: true, networkRequiredForPins: false, executionNeedsCdnDocumented: true };
  } finally { await app.stop(); }
});

// ---------------------------------------------------------------- regressions
if (opt.browser && opt["playwright-module"]) await run("MG7-REG-01", "All six accepted batteries unchanged", "US-008", async () => {
  const dir = path.join(out, "reg", "mg6");
  await rm(dir, { recursive: true, force: true }); await mkdir(dir, { recursive: true });
  const args = [path.join(root, "scripts", "check-mg6.mjs"), dir, "--peer-root", peerRoot,
    "--browser", "--playwright-module", path.resolve(opt["playwright-module"]), "--expect-head", report.candidate.head];
  const child = spawn(process.execPath, args, { cwd: root });
  let stderr = ""; child.stderr.on("data", b => { if (stderr.length < 6000) stderr += b; });
  const exit = await new Promise(resolve => child.once("close", resolve));
  const parsed = JSON.parse(await readFile(path.join(dir, "mg6-report.json"), "utf8"));
  const counts = Object.fromEntries(["pass", "fail", "unrun"].map(s => [s, parsed.checks.filter(c => c.status === s).length]));
  if (exit !== 0 || counts.pass !== 14 || counts.fail !== 0 || counts.unrun !== 1)
    throw Error(`MG6 chain unexpected: exit=${exit} ${JSON.stringify(counts)} ${stderr.slice(-400)}`);
  const nested = {
    mg5: JSON.parse(await readFile(path.join(dir, "reg", "mg5-first", "mg5-report.json"), "utf8")),
    notepad: JSON.parse(await readFile(path.join(dir, "reg", "mg5-first", "reg", "check-mg4-notebook-first", "reg-notepad", "mg4-report.json"), "utf8")),
    mg3: JSON.parse(await readFile(path.join(dir, "reg", "mg5-first", "reg", "check-mg4-notebook-first", "reg-mg3", "mg3-report.json"), "utf8")),
    markdown: JSON.parse(await readFile(path.join(dir, "reg", "mg5-first", "reg", "check-mg4-notebook-first", "reg-markdown", "mg4-markdown-report.json"), "utf8")),
    notebook: JSON.parse(await readFile(path.join(dir, "reg", "mg5-first", "reg", "check-mg4-notebook-first", "mg4-notebook-report.json"), "utf8")),
  };
  const count = r => Object.fromEntries(["pass", "info", "unrun", "fail"].map(s => [s, r.checks.filter(c => c.status === s).length]));
  const observed = { mg6: counts, mg5: count(nested.mg5), notepad: count(nested.notepad), mg3: count(nested.mg3),
    markdown: count(nested.markdown), notebook: count(nested.notebook) };
  const expected = { mg6: { pass: 14, fail: 0, unrun: 1 }, mg5: { pass: 15, fail: 0, unrun: 1 }, notepad: { pass: 11, fail: 0, unrun: 1 },
    mg3: { pass: 57, info: 5, unrun: 3, fail: 0 }, markdown: { pass: 12, fail: 0, unrun: 1 }, notebook: { pass: 15, fail: 0, unrun: 1 } };
  for (const key of Object.keys(expected)) {
    for (const [field, value] of Object.entries(expected[key])) {
      if ((observed[key][field] ?? 0) !== value) throw Error(`${key} ${field}: expected ${value}, observed ${JSON.stringify(observed[key])}`);
    }
  }
  const batteries = ["scripts/check-mg3.mjs", "scripts/check-mg4.mjs", "scripts/check-mg4-markdown.mjs", "scripts/check-mg4-notebook.mjs", "scripts/check-mg5.mjs", "scripts/check-mg6.mjs"];
  const frozen = {};
  for (const p of batteries) {
    const disk = await readFile(path.join(root, p));
    const rev = p.includes("mg6") ? ACCEPTED_MG6 : p.includes("mg5") ? ACCEPTED_MG5 : ACCEPTED_MG4;
    const accepted = execFileSync("git", ["show", `${rev}:${p}`], { cwd: root });
    if (!disk.equals(accepted)) throw Error(`${p} differs from its accepted revision`);
    frozen[p] = sha(disk);
  }
  return { exit, counts: observed, frozenBatteries: frozen, reportSha256: sha(await readFile(path.join(dir, "mg6-report.json"))) };
});
else row("MG7-REG-01", "All six accepted batteries unchanged", "US-008", "unrun", { reason: "browser batteries were not requested" });

// ---------------------------------------------------------------- platforms
const isWindows = process.platform === "win32";
const isWsl = process.platform === "linux" && /microsoft/i.test(release());
if (opt.browser && isWindows) {
  row("MG7-PLAT-01", "Windows host release rehearsal", "US-008", report.checks.every(c => c.status !== "fail") ? "pass" : "fail",
    { host: "win32", blockedBy: report.checks.filter(c => c.status === "fail").map(c => c.id) });
} else row("MG7-PLAT-01", "Windows host release rehearsal", "US-008", "unrun", { host: process.platform, reason: isWindows ? "browser battery not requested" : "not run on this host" });
if (opt.browser && isWsl) {
  row("MG7-PLAT-02", "WSL2 host release rehearsal", "US-008", report.checks.every(c => c.status !== "fail") ? "pass" : "fail",
    { host: "wsl2", blockedBy: report.checks.filter(c => c.status === "fail").map(c => c.id) });
} else row("MG7-PLAT-02", "WSL2 host release rehearsal", "US-008", "unrun", { host: process.platform, reason: isWsl ? "browser battery not requested" : "not run on this host" });

// ---------------------------------------------------------------- self
await run("MG7-SELF-01", "Frozen worktree stayed clean and verifier bytes match tracked commit", "US-008", async () => {
  const dirty = git(["status", "--porcelain"]).split(/\r?\n/).filter(Boolean);
  if (dirty.length) throw Error(`worktree changed during the run: ${JSON.stringify(dirty)}`);
  const disk = await file(BATTERY);
  const committed = execFileSync("git", ["show", `HEAD:${BATTERY}`], { cwd: root });
  if (!disk.equals(committed)) throw Error(`battery bytes differ from HEAD (${sha(disk)} vs ${sha(committed)})`);
  return { head: report.candidate.head, tree: report.candidate.tree, cleanBeforeAndAfter: true,
    batteryBytes: disk.length, batterySha256: sha(disk) };
});

report.summary = report.checks.reduce((acc, c) => { acc[c.status] = (acc[c.status] || 0) + 1; return acc; },
  { pass: 0, fail: 0, blocked: 0, unrun: 0, info: 0 });
const vector = report.checks.map(c => `${c.id}=${c.status}`).join("\n");
report.statusVector = vector;
report.statusVectorSha256 = sha(Buffer.from(vector));
await mkdir(out, { recursive: true });
const reportPath = path.join(out, "mg7-report.json");
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n");
const failed = report.summary.fail > 0;
console.log(`MG7 verification ${JSON.stringify(report.summary)} exit=${failed ? 1 : 0}`);
console.log(`Evidence: ${reportPath}`);
console.log(`SHA-256: ${sha(await readFile(reportPath))}`);
console.log("Status vector:");
console.log(vector);
console.log(`Status vector SHA-256: ${report.statusVectorSha256}`);
process.exit(failed ? 1 : 0);