#!/usr/bin/env node
// Independent battery for the CSV Studio execution decision and opt-in
// last-workspace reopening (US-006 increment 5). Authored by the Architect;
// product/docs edits are coder-authored or recorded bridge-fallback edits.
// Browser rows run only with --browser and a local Playwright module; every
// row that cannot run is recorded unrun rather than inferred.
import { createHash } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { lstat, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { release } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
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
const usage = "node scripts/check-csv-last-workspace.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser --playwright-module <path>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out || out === root ||
    out.startsWith(root + path.sep) || !opt["peer-root"] || !path.isAbsolute(opt["peer-root"])) {
  console.error(usage);
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const BASE = "d35dc55517b94cac831fe9ac7bc2a09677866241";
const RELEASE_COMMIT = "8ce4016896d97a9e2cbcd24510f9736275d2060c";
const AUTHORIZED = new Set([
  "launcher/main.ts", "scripts/package-mg3.mjs", "README.md", "docs/architecture.md",
  "docs/handoffs/csv-last-workspace.md", "scripts/check-csv-last-workspace.mjs",
  "scripts/check-csv-launcher.mjs", "scripts/check-csv-transfers.mjs", "scripts/check-release-0.2.0.mjs",
  "scripts/check-structured-editing.mjs", "scripts/check-structured-launcher.mjs",
  "scripts/check-structured-transfers.mjs", "scripts/check-structured-tree-edit.mjs",
  "scripts/check-structured-xml.mjs", "scripts/check-structured-html.mjs",
]);
const FROZEN = [
  "launcher/exec.ts", "launcher/exec.html", "launcher/exec.js", "launcher/app.js", "launcher/index.html",
  "launcher/transfer.ts", "contracts", "adapters", "workbenches", "model", "scripts/fixtures",
  "VERSION", "docs/release.md", "docs/handoffs/release-0.2.0.md",
  "scripts/verify-pins.mjs", "scripts/release-rehearse.mjs",
  "scripts/check-structured.mjs", "scripts/check-csv.mjs", "scripts/check-csv-calc.mjs",
  "scripts/check-mg3.mjs", "scripts/check-mg4.mjs", "scripts/check-mg4-markdown.mjs",
  "scripts/check-mg4-notebook.mjs", "scripts/check-mg5.mjs", "scripts/check-mg6.mjs",
  "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs",
  "opencode.json", "package.json", ".gitattributes",
];
const USAGE = "Usage: node launcher/main.ts --peer-root <absolute-directory> [--workspace <absolute-existing-directory> [--remember-workspace] | --reopen-last-workspace] [--close-on-stdin-end]\n       node launcher/main.ts --help";

await mkdir(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));
const launcherTs = path.join(root, "launcher/main.ts");
const casesDir = path.join(out, "cases");
await rm(casesDir, { recursive: true, force: true });
await mkdir(casesDir, { recursive: true });

const report = {
  kind: "CSV Studio execution decision and opt-in last-workspace reopening independent verification battery",
  candidate: { root, head: null, tree: null, clean: null },
  requirements: ["US-001", "US-004", "US-006"],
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
const envWith = (stateDir) => {
  const env = { ...process.env };
  if (stateDir === undefined) delete env.STUDIO_LAUNCHER_STATE_DIR;
  else env.STUDIO_LAUNCHER_STATE_DIR = stateDir;
  return env;
};

try {
  report.candidate.head = git(["rev-parse", "HEAD"]);
  report.candidate.tree = git(["rev-parse", "HEAD^{tree}"]);
  if (opt["expect-head"]) assert(report.candidate.head === opt["expect-head"], `HEAD ${report.candidate.head} != expected ${opt["expect-head"]}`);
} catch (e) { report.candidate.error = String(e.message || e); }

// ---------- helpers ----------
async function writeFixture(ws, name, bytes) {
  await mkdir(ws, { recursive: true });
  await writeFile(path.join(ws, name), bytes);
}
async function listFiles(dir, base = dir) {
  const files = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) files.push(...await listFiles(full, base));
    else files.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return files.sort();
}
function workspaceRecord(relativePath) {
  return { schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace", relativePath };
}
async function postJson(origin, token, route, body) {
  const res = await fetch(origin + route, { method: "POST",
    headers: { "Content-Type": "application/json", "Origin": origin, "X-Studio-Session": token },
    body: JSON.stringify(body) });
  let parsed = null;
  try { parsed = await res.json(); } catch {}
  return { status: res.status, body: parsed };
}
async function apiRead(app, relativePath) {
  return postJson(app.origin, app.token, "/api/v1/read", workspaceRecord(relativePath));
}
async function apiSave(app, relativePath, text, lineEndings = "lf") {
  const document = {
    schemaVersion: 1, kind: "document", id: "clw-doc", revision: 1, dirty: false, format: "csv",
    source: { kind: "text", text, encoding: "utf-8", lineEndings },
  };
  return postJson(app.origin, app.token, "/api/v1/save", { workspace: workspaceRecord(relativePath), document });
}
async function pointerRecordFor(ws) {
  const stats = await lstat(ws, { bigint: true });
  return { schemaVersion: 1, workspace: path.resolve(ws), dev: stats.dev.toString(), ino: stats.ino.toString() };
}
function pointerText(record) {
  return JSON.stringify(record, null, 2) + "\n";
}
async function writePointer(stateDir, contents) {
  await mkdir(stateDir, { recursive: true });
  await writeFile(path.join(stateDir, "last-workspace.json"), contents);
}
function runLauncherSync(argv, env, cwd = root) {
  const r = spawnSync(process.execPath, [launcherTs, ...argv], {
    cwd, encoding: "utf8", timeout: 30000, env, windowsHide: true,
  });
  return { status: r.status, signal: r.signal, stdout: r.stdout || "", stderr: r.stderr || "", error: r.error };
}
async function startLauncher(argv, env, cwd = root) {
  const child = spawn(process.execPath, [launcherTs, "--peer-root", peerRoot, ...argv, "--close-on-stdin-end"], {
    cwd, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true,
  });
  const lines = createInterface({ input: child.stdout });
  let stderr = "";
  child.stderr.on("data", (b) => { if (stderr.length < 8000) stderr += b.toString(); });
  const closed = new Promise((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
  try {
    const line = await Promise.race([
      new Promise((resolve, reject) => { lines.once("line", resolve); child.once("error", reject); }),
      delay(30000).then(() => { throw Error(`launcher readiness timeout ${stderr}`); }),
      closed.then((x) => { throw Error(`launcher exited ${JSON.stringify(x)} ${stderr}`); }),
    ]);
    const app = JSON.parse(line);
    const sessionRes = await fetch(app.origin + "/session.json");
    assert(sessionRes.status === 200, `session.json status ${sessionRes.status}`);
    const session = await sessionRes.json();
    assert(typeof session.sessionToken === "string" && session.sessionToken.length === 64, "session token missing");
    let stopped = false;
    const stop = async () => {
      if (stopped) return; stopped = true;
      try { child.stdin.end(); } catch {}
      await Promise.race([closed, delay(5000)]);
      try { child.kill(); } catch {}
      lines.close();
    };
    return { ...app, session, token: session.sessionToken, stderr: () => stderr, stop };
  } catch (error) {
    try { child.kill(); } catch {}
    lines.close();
    throw error;
  }
}
function expectFailure(label, argv, env, expectedStderr, opts = {}) {
  const r = runLauncherSync(argv, env, opts.cwd || root);
  assert(r.error === undefined, `${label}: spawn error ${r.error}`);
  assert(typeof r.status === "number" && r.status !== 0, `${label}: expected non-zero exit, got status=${r.status} stderr=${JSON.stringify(r.stderr.slice(0, 300))}`);
  assert(r.stdout === "", `${label}: expected empty stdout/no readiness, got ${JSON.stringify(r.stdout.slice(0, 300))}`);
  assert(r.stderr.trim() === expectedStderr, `${label}: stderr ${JSON.stringify(r.stderr.slice(0, 400))} != ${JSON.stringify(expectedStderr.slice(0, 400))}`);
  return { status: r.status };
}

// ---------- identity, scope, frozen paths ----------
await run("CLW-SELF-01", "Frozen identity, clean tree, exact scope, route and frozen-path boundary", "US-001, US-006", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean at start:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-csv-last-workspace.mjs"]) === "scripts/check-csv-last-workspace.mjs",
    "battery file is not tracked");
  assert(!report.candidate.error, `candidate identity error: ${report.candidate.error}`);
  const main = (await read("launcher/main.ts")).toString("utf8");
  const routes = [...new Set([...main.matchAll(/["'](\/api\/v1\/[^"']+)["']/g)].map((m) => m[1]))].sort();
  assert(eq(routes, ["/api/v1/read", "/api/v1/save"]), `main.ts API route literals changed: ${JSON.stringify(routes)}`);
  const changed = git(["diff", "--name-only", `${BASE}..HEAD`]).split(/\r?\n/).filter(Boolean);
  const outside = changed.filter((p) => !AUTHORIZED.has(p));
  assert(outside.length === 0, `paths outside the authorized set since ${BASE}: ${JSON.stringify(outside)}`);
  const frozenChanged = git(["diff", "--name-only", `${BASE}..HEAD`, "--", ...FROZEN]).split(/\r?\n/).filter(Boolean);
  assert(frozenChanged.length === 0, `frozen paths changed since ${BASE}: ${JSON.stringify(frozenChanged)}`);
  const files = {};
  for (const p of ["launcher/main.ts", "scripts/package-mg3.mjs", "README.md", "docs/architecture.md",
    "docs/handoffs/csv-last-workspace.md", "scripts/check-csv-last-workspace.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, changedPaths: changed, files };
});

// ---------- usage, argument validation, backward-compatible defaults ----------
await run("CLW-CLI-01", "Usage, argument validation, and backward-compatible defaults", "US-001, US-006", async () => {
  const help = spawnSync(process.execPath, [launcherTs, "--help"], { cwd: root, encoding: "utf8", timeout: 20000, env: envWith(undefined), windowsHide: true });
  assert(help.status === 0, `--help exit ${help.status} ${help.stderr}`);
  assert(help.stdout.trim() === USAGE, `--help output ${JSON.stringify(help.stdout)} != ${JSON.stringify(USAGE)}`);
  assert(!/\{\s*"origin"/.test(help.stdout), "--help must not emit a readiness object");
  assert((help.stderr || "") === "", `--help stderr ${JSON.stringify(help.stderr)}`);

  const ws = path.join(casesDir, "cli-ws");
  await rm(ws, { recursive: true, force: true }); await mkdir(ws, { recursive: true });
  const fixtureText = "name,value\nalpha,1\n";
  let argumentFailures = 0;
  await writeFile(path.join(ws, "data.csv"), fixtureText);
  const stateCli = path.join(casesDir, "cli-state");
  await rm(stateCli, { recursive: true, force: true });
  const envCli = envWith(stateCli);

  for (const [label, argv] of [
    ["remember without workspace", ["--peer-root", peerRoot, "--remember-workspace", "--close-on-stdin-end"]],
    ["reopen with workspace", ["--peer-root", peerRoot, "--workspace", ws, "--reopen-last-workspace", "--close-on-stdin-end"]],
    ["reopen with remember", ["--peer-root", peerRoot, "--workspace", ws, "--remember-workspace", "--reopen-last-workspace", "--close-on-stdin-end"]],
    ["unknown flag", ["--peer-root", peerRoot, "--remember-workspaces", "--close-on-stdin-end"]],
    ["duplicate remember", ["--peer-root", peerRoot, "--workspace", ws, "--remember-workspace", "--remember-workspace", "--close-on-stdin-end"]],
    ["duplicate reopen", ["--peer-root", peerRoot, "--reopen-last-workspace", "--reopen-last-workspace", "--close-on-stdin-end"]],
    ["relative workspace", ["--peer-root", peerRoot, "--workspace", "relative-ws", "--remember-workspace", "--close-on-stdin-end"]],
    ["missing peer-root", ["--workspace", ws, "--remember-workspace", "--close-on-stdin-end"]],
  ]) { expectFailure(label, argv, envCli, USAGE); argumentFailures++; }
  assert(!(await listFilesOrNull(stateCli)), "usage failures must not create the state directory or pointer");

  // Plain --workspace preserves old behavior and never reads or writes the pointer.
  const app = await startLauncher(["--workspace", ws], envCli);
  try {
    assert(eq(app.session.workspace, { schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace" }),
      `plain workspace session ${JSON.stringify(app.session.workspace)}`);
    assert(!(await listFilesOrNull(stateCli)), "plain --workspace unexpectedly created the state path");
    assert(eq(await listFiles(ws), ["data.csv"]), `workspace files after plain launch ${JSON.stringify(await listFiles(ws))}`);
    const read1 = await apiRead(app, "data.csv");
    assert(read1.status === 200 && read1.body?.source?.kind === "text" && read1.body.source.text === fixtureText,
      `plain read failed: ${read1.status} ${JSON.stringify(read1.body).slice(0, 300)}`);
    const save1 = await apiSave(app, "saved.csv", "x,y\n1,2\n");
    assert(save1.status === 200, `plain save failed: ${save1.status} ${JSON.stringify(save1.body).slice(0, 300)}`);
    assert((await readFile(path.join(ws, "saved.csv"))).equals(Buffer.from("x,y\n1,2\n", "utf8")), "plain save bytes differ");
  } finally { await app.stop(); }

  // No-workspace launch remains unapproved and denies read/save.
  const noWs = await startLauncher([], envCli);
  try {
    assert(eq(noWs.session.workspace, { schemaVersion: 1, kind: "workspace", status: "unapproved" }),
      `no-workspace session ${JSON.stringify(noWs.session.workspace)}`);
    const deniedRead = await apiRead(noWs, "data.csv");
    assert(deniedRead.status === 403 && deniedRead.body?.code === "workspace-denied",
      `no-workspace read not denied: ${deniedRead.status} ${JSON.stringify(deniedRead.body)}`);
    const deniedSave = await apiSave(noWs, "denied.csv", "a\n");
    assert(deniedSave.status === 403 && deniedSave.body?.code === "workspace-denied",
      `no-workspace save not denied: ${deniedSave.status} ${JSON.stringify(deniedSave.body)}`);
    assert(!(await listFilesOrNull(stateCli)), "no-workspace launch unexpectedly created state");
  } finally { await noWs.stop(); }
  return { helpExit: help.status, usageLines: USAGE.split("\n").length, argumentFailures,
    plainRead: true, plainSave: true, unapprovedDenied: true };
});
async function listFilesOrNull(dir) {
  try { return await listFiles(dir); } catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

// ---------- remember then reopen round trip ----------
await run("CLW-REMEMBER-01", "Remember then reopen round trip and explicit opt-in boundary", "US-001, US-004, US-006", async () => {
  const ws = path.join(casesDir, "remember-ws");
  const wsOther = path.join(casesDir, "remember-other");
  await rm(ws, { recursive: true, force: true }); await rm(wsOther, { recursive: true, force: true });
  await writeFixture(ws, "data.csv", "name,value\nalpha,1\n");
  await writeFixture(wsOther, "other.csv", "k,v\nx,9\n");
  const stateDir = path.join(casesDir, "remember-state");
  await rm(stateDir, { recursive: true, force: true });
  const env = envWith(stateDir);
  const pointerPath = path.join(stateDir, "last-workspace.json");
  const expectedRecord = await pointerRecordFor(ws);

  const first = await startLauncher(["--workspace", ws, "--remember-workspace"], env);
  let pointerBytes;
  try {
    assert(eq(first.session.workspace, { schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace" }),
      `remember session ${JSON.stringify(first.session.workspace)}`);
    pointerBytes = await readFile(pointerPath);
    const pointer = JSON.parse(pointerBytes.toString("utf8"));
    assert(eq(pointer, expectedRecord), `pointer record ${JSON.stringify(pointer)} != expected ${JSON.stringify(expectedRecord)}`);
    assert(pointerBytes.toString("utf8") === pointerText(expectedRecord), "pointer is not the deterministic two-space JSON record + newline");
    if (process.platform !== "win32") {
      assert(((await stat(pointerPath)).mode & 0o777) === 0o600, "pointer mode is not 0600");
      assert(((await stat(stateDir)).mode & 0o777) === 0o700, "state directory mode is not 0700");
    }
    assert(eq(await listFiles(ws), ["data.csv"]), `workspace unexpectedly contains state: ${JSON.stringify(await listFiles(ws))}`);
    const read = await apiRead(first, "data.csv");
    assert(read.status === 200 && read.body.source.text === "name,value\nalpha,1\n", `remember read failed: ${read.status} ${JSON.stringify(read.body).slice(0, 300)}`);
    const save = await apiSave(first, "written.csv", "a,b\r\n1,2\r\n", "crlf");
    assert(save.status === 200, `remember save failed: ${save.status} ${JSON.stringify(save.body).slice(0, 300)}`);
    assert((await readFile(path.join(ws, "written.csv"))).equals(Buffer.from("a,b\r\n1,2\r\n", "utf8")), "remember save bytes differ");
  } finally { await first.stop(); }
  assert((await readFile(pointerPath)).equals(pointerBytes), "pointer changed after remember launch stopped");

  const reopened = await startLauncher(["--reopen-last-workspace"], env);
  try {
    assert(eq(reopened.session.workspace, { schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace" }),
      `reopen session ${JSON.stringify(reopened.session.workspace)}`);
    assert((await readFile(pointerPath)).equals(pointerBytes), "reopen modified the pointer");
    const read = await apiRead(reopened, "written.csv");
    assert(read.status === 200 && read.body.source.text === "a,b\r\n1,2\r\n" && read.body.format === "csv",
      `reopen read failed: ${read.status} ${JSON.stringify(read.body).slice(0, 300)}`);
    const save = await apiSave(reopened, "after-reopen.csv", "after\nreopen\n");
    assert(save.status === 200, `reopen save failed: ${save.status} ${JSON.stringify(save.body).slice(0, 300)}`);
    assert((await readFile(path.join(ws, "after-reopen.csv"))).equals(Buffer.from("after\nreopen\n", "utf8")), "reopen save bytes differ");
  } finally { await reopened.stop(); }
  assert((await readFile(pointerPath)).equals(pointerBytes), "pointer changed after reopen launch stopped");

  // A remembered write alone grants no authority: launching without the flag stays unapproved.
  const implicit = await startLauncher([], env);
  try {
    assert(eq(implicit.session.workspace, { schemaVersion: 1, kind: "workspace", status: "unapproved" }),
      `implicit session ${JSON.stringify(implicit.session.workspace)}`);
    const deniedRead = await apiRead(implicit, "data.csv");
    assert(deniedRead.status === 403 && deniedRead.body?.code === "workspace-denied",
      `implicit read not denied: ${deniedRead.status} ${JSON.stringify(deniedRead.body)}`);
    const deniedSave = await apiSave(implicit, "implicit.csv", "no\n");
    assert(deniedSave.status === 403 && deniedSave.body?.code === "workspace-denied",
      `implicit save not denied: ${deniedSave.status} ${JSON.stringify(deniedSave.body)}`);
  } finally { await implicit.stop(); }
  assert((await readFile(pointerPath)).equals(pointerBytes), "pointer changed after implicit launch stopped");

  // A plain explicit --workspace neither reads nor overwrites the pointer.
  const plain = await startLauncher(["--workspace", wsOther], env);
  try {
    assert(eq(plain.session.workspace.status, "approved"), "plain other workspace not approved");
    assert((await readFile(pointerPath)).equals(pointerBytes), "plain --workspace changed the pointer");
    const readOther = await apiRead(plain, "other.csv");
    assert(readOther.status === 200 && readOther.body.source.text === "k,v\nx,9\n", `plain other read failed: ${readOther.status}`);
  } finally { await plain.stop(); }
  return { pointerPath: "cases/remember-state/last-workspace.json", workspace: expectedRecord.workspace,
    pointerSha256: sha(pointerBytes), pointerUnchangedAcrossReopen: true, explicitOptInRequired: true,
    pointerMode: process.platform === "win32" ? "platform-default (POSIX 0600 not asserted)" : "0600" };
});

// ---------- re-remembering updates the pointer ----------
await run("CLW-UPDATE-01", "Re-remember replaces the pointer and reopens only the latest workspace", "US-001, US-006", async () => {
  const wsA = path.join(casesDir, "update-a");
  const wsB = path.join(casesDir, "update-b");
  await rm(wsA, { recursive: true, force: true }); await rm(wsB, { recursive: true, force: true });
  await writeFixture(wsA, "only-a.csv", "a\n1\n");
  await writeFixture(wsB, "only-b.csv", "b\n2\n");
  const stateDir = path.join(casesDir, "update-state");
  await rm(stateDir, { recursive: true, force: true });
  const env = envWith(stateDir);
  const pointerPath = path.join(stateDir, "last-workspace.json");

  const first = await startLauncher(["--workspace", wsA, "--remember-workspace"], env);
  try {
    const recordA = JSON.parse(await readFile(pointerPath, "utf8"));
    assert(recordA.workspace === path.resolve(wsA), "first pointer workspace mismatch");
  } finally { await first.stop(); }
  const second = await startLauncher(["--workspace", wsB, "--remember-workspace"], env);
  try {
    const recordB = JSON.parse(await readFile(pointerPath, "utf8"));
    assert(eq(recordB, await pointerRecordFor(wsB)), `updated pointer ${JSON.stringify(recordB)} != wsB record`);
    assert(recordB.workspace !== path.resolve(wsA), "pointer still names the earlier workspace");
  } finally { await second.stop(); }
  const pointerBytes = await readFile(pointerPath);
  const reopened = await startLauncher(["--reopen-last-workspace"], env);
  try {
    const readB = await apiRead(reopened, "only-b.csv");
    assert(readB.status === 200 && readB.body.source.text === "b\n2\n", `updated reopen read wsB failed: ${readB.status} ${JSON.stringify(readB.body).slice(0, 300)}`);
    const readA = await apiRead(reopened, "only-a.csv");
    assert(readA.status === 404 && readA.body?.code === "not-found", `updated reopen unexpectedly read wsA file: ${readA.status} ${JSON.stringify(readA.body)}`);
    assert((await readFile(pointerPath)).equals(pointerBytes), "reopen changed the updated pointer");
  } finally { await reopened.stop(); }
  return { firstWorkspace: path.resolve(wsA), updatedWorkspace: path.resolve(wsB), updatedRead: true, oldWorkspaceInactive: true };
});

// ---------- fail-closed pointer and directory failures ----------
await run("CLW-FAIL-01", "Fail-closed pointer, directory, identity, state-dir, and workspace failures", "US-001, US-006", async () => {
  const wsGood = path.join(casesDir, "fail-ws");
  await rm(wsGood, { recursive: true, force: true });
  await writeFixture(wsGood, "keep.csv", "k\nv\n");
  const goodRecord = await pointerRecordFor(wsGood);
  const beforeWorkspace = await listFiles(wsGood);
  let caseIndex = 0;
  const freshState = async (label) => {
    const dir = path.join(casesDir, `fail-state-${String(++caseIndex).padStart(2, "0")}-${label}`);
    await rm(dir, { recursive: true, force: true });
    return dir;
  };
  const invalidCases = [
    ["malformed-json", "{not json"],
    ["wrong-schema", pointerText({ ...goodRecord, schemaVersion: 2 })],
    ["extra-key", pointerText({ ...goodRecord, extra: true })],
    ["relative-workspace", pointerText({ ...goodRecord, workspace: "relative/ws" })],
    ["non-normalized-workspace", pointerText({ ...goodRecord, workspace: path.resolve(wsGood) + path.sep + "." })],
    ["non-decimal-dev", pointerText({ ...goodRecord, dev: "12x" })],
    ["negative-ino", pointerText({ ...goodRecord, ino: "-1" })],
    ["invalid-utf8", Buffer.from([0xff, 0xfe, 0xfd])],
    ["oversize", pointerText(goodRecord) + " ".repeat(5000)],
  ];
  const cases = {};
  for (const [label, contents] of invalidCases) {
    const stateDir = await freshState(label);
    await writePointer(stateDir, contents);
    const pointerPath = path.join(stateDir, "last-workspace.json");
    const before = await readFile(pointerPath);
    const result = expectFailure(label, ["--peer-root", peerRoot, "--reopen-last-workspace", "--close-on-stdin-end"], envWith(stateDir),
      "The remembered workspace record is invalid.");
    assert((await readFile(pointerPath)).equals(before), `${label}: pointer bytes changed on failure`);
    assert(eq(await listFiles(wsGood), beforeWorkspace), `${label}: workspace files changed`);
    cases[label] = result.status;
  }
  // A directory planted at the pointer path is not a readable pointer file.
  {
    const stateDir = await freshState("pointer-is-directory");
    await mkdir(path.join(stateDir, "last-workspace.json"), { recursive: true });
    cases["pointer-is-directory"] = expectFailure("pointer-is-directory", ["--peer-root", peerRoot, "--reopen-last-workspace", "--close-on-stdin-end"], envWith(stateDir),
      "The remembered workspace record is invalid.").status;
  }
  // Missing, non-directory, and identity-changed remembered workspaces.
  {
    const stateDir = await freshState("missing-pointer");
    await rm(stateDir, { recursive: true, force: true });
    const result = expectFailure("missing-pointer", ["--peer-root", peerRoot, "--reopen-last-workspace", "--close-on-stdin-end"], envWith(stateDir),
      "No remembered workspace is available.");
    assert(!(await listFilesOrNull(stateDir)), "missing-pointer failure created the state directory");
    cases["missing-pointer"] = result.status;
  }
  {
    const stateDir = await freshState("missing-workspace");
    const missingWs = path.join(casesDir, "fail-ws-missing");
    await rm(missingWs, { recursive: true, force: true });
    await writePointer(stateDir, pointerText({ ...goodRecord, workspace: path.resolve(missingWs), dev: "1", ino: "1" }));
    cases["missing-workspace"] = expectFailure("missing-workspace", ["--peer-root", peerRoot, "--reopen-last-workspace", "--close-on-stdin-end"], envWith(stateDir),
      "The remembered workspace is unavailable.").status;
  }
  {
    const stateDir = await freshState("file-as-workspace");
    const fileWs = path.join(casesDir, "fail-ws-file.txt");
    await writeFile(fileWs, "not a directory\n");
    await writePointer(stateDir, pointerText({ ...await pointerRecordFor(fileWs), workspace: path.resolve(fileWs) }));
    cases["file-as-workspace"] = expectFailure("file-as-workspace", ["--peer-root", peerRoot, "--reopen-last-workspace", "--close-on-stdin-end"], envWith(stateDir),
      "The remembered workspace is unavailable.").status;
  }
  for (const field of ["dev", "ino"]) {
    const stateDir = await freshState(`identity-${field}`);
    const tampered = { ...goodRecord, [field]: (BigInt(goodRecord[field]) + 1n).toString() };
    const before = pointerText(tampered);
    await writePointer(stateDir, before);
    cases[`identity-${field}`] = expectFailure(`identity-${field}`, ["--peer-root", peerRoot, "--reopen-last-workspace", "--close-on-stdin-end"], envWith(stateDir),
      "The remembered workspace identity changed.").status;
    assert((await readFile(path.join(stateDir, "last-workspace.json"), "utf8")) === before, `identity-${field}: pointer changed on failure`);
  }
  // Relative state-directory override fails closed for both remember and reopen.
  for (const [label, argv] of [
    ["relative-state-remember", ["--peer-root", peerRoot, "--workspace", wsGood, "--remember-workspace", "--close-on-stdin-end"]],
    ["relative-state-reopen", ["--peer-root", peerRoot, "--reopen-last-workspace", "--close-on-stdin-end"]],
  ]) {
    cases[label] = expectFailure(label, argv, envWith("relative-state-dir"),
      "The launcher state directory override must be an absolute path.").status;
  }
  // A blocked state directory (existing file) fails remember closed without writing.
  {
    const blocked = path.join(casesDir, "fail-state-blocked");
    await rm(blocked, { recursive: true, force: true });
    await writeFile(blocked, "block\n");
    const result = expectFailure("blocked-state-dir", ["--peer-root", peerRoot, "--workspace", wsGood, "--remember-workspace", "--close-on-stdin-end"], envWith(blocked),
      "The last workspace could not be remembered.");
    assert((await readFile(blocked, "utf8")) === "block\n", "blocked state path was modified");
    assert(eq(await listFiles(wsGood), beforeWorkspace), "blocked remember modified the workspace");
    cases["blocked-state-dir"] = result.status;
  }
  // Invalid workspace on remember keeps the existing error and writes no pointer.
  {
    const stateDir = await freshState("invalid-workspace-remember");
    const missingWs = path.join(casesDir, "fail-ws-missing-remember");
    await rm(missingWs, { recursive: true, force: true });
    const result = expectFailure("invalid-workspace-remember", ["--peer-root", peerRoot, "--workspace", missingWs, "--remember-workspace", "--close-on-stdin-end"], envWith(stateDir),
      "The requested workspace item does not exist.");
    assert(!(await listFilesOrNull(stateDir)), "invalid workspace remember created the state directory");
    cases["invalid-workspace-remember"] = result.status;
  }
  return { cases, invalidRecordCases: invalidCases.length + 1, allNoReadinessStdout: true,
    workspaceUnchanged: true };
});

// ---------- static decision and docs wiring ----------
await run("CLW-STATIC-01", "Execution decision, docs wiring, release snapshot, and frozen execution/shell assets", "US-001, US-006", async () => {
  const readme = (await read("README.md")).toString("utf8");
  const arch = (await read("docs/architecture.md")).toString("utf8");
  const main = (await read("launcher/main.ts")).toString("utf8");
  const pkgSource = (await read("scripts/package-mg3.mjs")).toString("utf8");
  const handoff = (await read("docs/handoffs/csv-last-workspace.md")).toString("utf8");
  assert(readme.includes("--remember-workspace") && readme.includes("--reopen-last-workspace"), "README missing new flags");
  assert(/CSV Studio is data-only: execution is not offered/i.test(readme), "README missing CSV execution decision");
  assert(/Notebook Studio remains the only execution host/i.test(readme), "README missing Notebook-only execution statement");
  assert(!/CSV execution[^.\n]*remain planned/i.test(readme), "README still says CSV execution remains planned");
  assert(!/last-workspace reopening remain planned/i.test(readme), "README still says last-workspace reopening remains planned");
  assert(/increments? 1-5|increment 5/i.test(readme), "README roadmap does not record CSV increment 5");
  assert(/user-scoped pointer/i.test(readme) && /fail closed/i.test(readme), "README does not describe pointer/fail-closed behavior");
  assert(/CSV Studio \(US-006\)/.test(arch) && /increments 1-5/i.test(arch), "architecture CSV row missing increment 5");
  assert(arch.includes("handoffs/csv-last-workspace.md#gate-evidence"), "architecture CSV row missing handoff link");
  assert(/execution closed as not offered|closing CSV execution as not offered/i.test(arch), "architecture row missing execution decision");
  assert(/opt-in last-workspace reopening/i.test(arch), "architecture row missing reopening wording");
  assert(handoff.includes("CSV execution decision") && /No remembered workspace is available\./.test(handoff) &&
    /The remembered workspace record is invalid\./.test(handoff) && /The remembered workspace is unavailable\./.test(handoff) &&
    /The remembered workspace identity changed\./.test(handoff) && /The last workspace could not be remembered\./.test(handoff),
    "handoff missing decision or exact error contract");
  for (const needle of ["--remember-workspace", "--reopen-last-workspace", "STUDIO_LAUNCHER_STATE_DIR",
    "last-workspace.json", "No remembered workspace is available.", "The remembered workspace record is invalid.",
    "The remembered workspace is unavailable.", "The remembered workspace identity changed.",
    "The last workspace could not be remembered.", "The launcher state directory override must be an absolute path."]) {
    assert(main.includes(needle), `launcher/main.ts missing ${JSON.stringify(needle)}`);
  }
  assert(main.includes("--workspace <absolute-existing-directory> [--remember-workspace] | --reopen-last-workspace] [--close-on-stdin-end]") &&
    main.includes("node launcher/main.ts --help"), "launcher/main.ts USAGE differs from the documented exact usage");
  assert(!/\/api\/v1\/exec/.test(main), "launcher/main.ts unexpectedly adds an execution API route");
  assert(!/\b(?:runCsv|executeCsv|csvExecute)\b/i.test(main), "launcher/main.ts unexpectedly adds CSV execution behavior");
  for (const needle of ["--remember-workspace", "--reopen-last-workspace", "CSV Studio is data-only: execution is not offered",
    "Notebook remains the only execution host", "explicitly reopened with --reopen-last-workspace"]) {
    assert(pkgSource.includes(needle), `package-mg3 README source missing ${JSON.stringify(needle)}`);
  }
  assert(git(["cat-file", "-t", "refs/tags/v0.2.0"]) === "tag", "v0.2.0 is not an annotated tag");
  assert(git(["rev-parse", "v0.2.0^{commit}"]) === RELEASE_COMMIT, "v0.2.0 tag no longer peels to the release commit");
  try { execFileSync("git", ["merge-base", "--is-ancestor", "v0.2.0^{commit}", "HEAD"], { cwd: root }); }
  catch { throw Error("v0.2.0 release commit is not an ancestor of HEAD"); }
  assert((await read("VERSION")).toString("utf8") === "0.2.0\n", "VERSION is not 0.2.0");
  const frozenUnchanged = git(["diff", "--name-only", `${BASE}..HEAD`, "--", ...FROZEN]).split(/\r?\n/).filter(Boolean);
  assert(frozenUnchanged.length === 0, `frozen assets changed: ${JSON.stringify(frozenUnchanged)}`);
  return { executionDecision: "data-only, Notebook only execution host", releaseCommit: RELEASE_COMMIT,
    releaseTagAncestor: true, docsWired: true, frozenPaths: FROZEN.length };
});

// ---------- deterministic package and packaged launcher flags ----------
await run("CLW-PKG-01", "Deterministic package, updated README, and packaged launcher flags", "US-002, US-006, US-008", async () => {
  const build = async (label) => {
    const dir = path.join(out, `package-${label}`);
    await rm(dir, { recursive: true, force: true });
    const r = spawnSync(process.execPath, [path.join(root, "scripts/package-mg3.mjs"), dir], { cwd: root, encoding: "utf8", timeout: 180000, windowsHide: true });
    assert(r.status === 0, `package build ${label} failed: ${(r.stderr || r.stdout).slice(-700)}`);
    const files = await listFiles(dir);
    const manifestBytes = await readFile(path.join(dir, "release-manifest.json"));
    return { dir, files, manifestBytes, manifest: JSON.parse(manifestBytes.toString("utf8")) };
  };
  const a = await build("a"), b = await build("b");
  assert(a.manifestBytes.equals(b.manifestBytes), "release manifest differs between two builds");
  assert(eq(a.files, b.files), "package file list differs between builds");
  assert(a.files.length === 32, `package entries ${a.files.length} != 32`);
  assert(Object.keys(a.manifest.files || {}).length === 31, `package hashed files ${Object.keys(a.manifest.files || {}).length} != 31`);
  assert(a.manifest.kind === "unified-studio-release-manifest" && a.manifest.schemaVersion === 1, "manifest kind/schema mismatch");
  assert(a.manifest.version === "0.2.0", `manifest version ${a.manifest.version}`);
  assert(a.manifest.suite?.revision === report.candidate.head && a.manifest.suite?.tree === report.candidate.tree, "manifest suite identity mismatch");
  assert(a.manifest.inputsVerifiedAgainst === report.candidate.head, "manifest inputsVerifiedAgainst mismatch");
  for (const name of a.files.filter((n) => n !== "release-manifest.json")) {
    assert(sha(await readFile(path.join(a.dir, name))) === sha(await readFile(path.join(b.dir, name))), `package file differs between builds: ${name}`);
    assert(a.manifest.files[name] === sha(await readFile(path.join(a.dir, name))), `manifest hash mismatch for ${name}`);
  }
  for (const name of ["launcher/main.ts", "README.md", "release-manifest.json"]) {
    assert(a.files.includes(name), `package omits ${name}`);
  }
  const packagedMain = await readFile(path.join(a.dir, "launcher/main.ts"));
  assert(packagedMain.equals(await read("launcher/main.ts")), "packaged launcher/main.ts differs from repo");
  const packagedReadme = (await readFile(path.join(a.dir, "README.md"))).toString("utf8");
  for (const needle of ["Release 0.2.0", "--remember-workspace", "--reopen-last-workspace", "CSV Studio is data-only: execution is not offered",
    "Notebook remains the only execution host", "never grants authority without --reopen-last-workspace", "not distributed"]) {
    assert(packagedReadme.includes(needle), `packaged README missing ${JSON.stringify(needle)}`);
  }
  const pkgHelp = spawnSync(process.execPath, [path.join(a.dir, "launcher/main.ts"), "--help"], {
    cwd: a.dir, encoding: "utf8", timeout: 20000, env: envWith(undefined), windowsHide: true,
  });
  assert(pkgHelp.status === 0 && pkgHelp.stdout.trim() === USAGE, `packaged --help failed: ${pkgHelp.status} ${JSON.stringify(pkgHelp.stdout)}`);
  assert(!/\{\s*"origin"/.test(pkgHelp.stdout), "packaged --help emitted readiness");

  const pkgWs = path.join(out, "pkg-ws");
  const pkgState = path.join(out, "pkg-state");
  await rm(pkgWs, { recursive: true, force: true }); await rm(pkgState, { recursive: true, force: true });
  await writeFixture(pkgWs, "pkg.csv", "h1,h2\nv1,v2\n");
  const env = envWith(pkgState);
  const spawnPkg = (argv) => {
    const child = spawn(process.execPath, [path.join(a.dir, "launcher/main.ts"), "--peer-root", peerRoot, ...argv, "--close-on-stdin-end"], {
      cwd: a.dir, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true,
    });
    const lines = createInterface({ input: child.stdout });
    let stderr = "";
    child.stderr.on("data", (buf) => { if (stderr.length < 8000) stderr += buf.toString(); });
    const closed = new Promise((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
    return { child, lines, stderr: () => stderr, closed };
  };
  const waitReady = async (proc) => {
    try {
      const line = await Promise.race([
        new Promise((resolve, reject) => { proc.lines.once("line", resolve); proc.child.once("error", reject); }),
        delay(30000).then(() => { throw Error(`packaged readiness timeout ${proc.stderr()}`); }),
        proc.closed.then((x) => { throw Error(`packaged exited ${JSON.stringify(x)} ${proc.stderr()}`); }),
      ]);
      const app = JSON.parse(line);
      const session = await (await fetch(app.origin + "/session.json")).json();
      return { ...app, session, token: session.sessionToken };
    } catch (error) { try { proc.child.kill(); } catch {} proc.lines.close(); throw error; }
  };
  const stopProc = async (proc) => {
    try { proc.child.stdin.end(); } catch {}
    await Promise.race([proc.closed, delay(5000)]);
    try { proc.child.kill(); } catch {}
    proc.lines.close();
  };
  const proc1 = spawnPkg(["--workspace", pkgWs, "--remember-workspace"]);
  try {
    const app1 = await waitReady(proc1);
    assert(eq(app1.session.workspace, { schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace" }),
      `packaged remember session ${JSON.stringify(app1.session.workspace)}`);
    const record = JSON.parse(await readFile(path.join(pkgState, "last-workspace.json"), "utf8"));
    assert(eq(record, await pointerRecordFor(pkgWs)), "packaged pointer record mismatch");
    const read1 = await apiRead(app1, "pkg.csv");
    assert(read1.status === 200 && read1.body.source.text === "h1,h2\nv1,v2\n", `packaged read failed: ${read1.status}`);
  } finally { await stopProc(proc1); }
  const pointerBytes = await readFile(path.join(pkgState, "last-workspace.json"));
  const proc2 = spawnPkg(["--reopen-last-workspace"]);
  try {
    const app2 = await waitReady(proc2);
    assert(eq(app2.session.workspace, { schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace" }),
      `packaged reopen session ${JSON.stringify(app2.session.workspace)}`);
    const read2 = await apiRead(app2, "pkg.csv");
    assert(read2.status === 200 && read2.body.source.text === "h1,h2\nv1,v2\n", `packaged reopen read failed: ${read2.status}`);
    const save2 = await apiSave(app2, "pkg-saved.csv", "saved,ok\n1,2\n");
    assert(save2.status === 200, `packaged reopen save failed: ${save2.status}`);
    assert((await readFile(path.join(pkgWs, "pkg-saved.csv"))).equals(Buffer.from("saved,ok\n1,2\n", "utf8")), "packaged saved bytes differ");
    assert((await readFile(path.join(pkgState, "last-workspace.json"))).equals(pointerBytes), "packaged reopen changed pointer");
  } finally { await stopProc(proc2); }
  const missingState = path.join(out, "pkg-state-missing");
  await rm(missingState, { recursive: true, force: true });
  const missingEnv = { ...envWith(missingState), NODE_NO_WARNINGS: "1" };
  const missing = spawnSync(process.execPath, [path.join(a.dir, "launcher/main.ts"), "--peer-root", peerRoot, "--reopen-last-workspace", "--close-on-stdin-end"], {
    cwd: a.dir, encoding: "utf8", timeout: 30000, env: missingEnv, windowsHide: true,
  });
  assert(missing.status !== 0 && (missing.stdout || "") === "" && (missing.stderr || "").trim() === "No remembered workspace is available.",
    `packaged missing-pointer failure unexpected: status=${missing.status} stdout=${JSON.stringify(missing.stdout)} stderr=${JSON.stringify(missing.stderr)}`);
  return { entries: a.files.length, hashedFiles: Object.keys(a.manifest.files).length,
    manifestSha256: sha(a.manifestBytes), deterministic: true, version: a.manifest.version,
    packagedHelpExit: pkgHelp.status, packagedRememberReopen: true, packagedSaveBytes: true };
});

// ---------- accepted CSV launcher regression ----------
await run("CLW-REG-01", "Accepted CSV launcher battery passes at this head", "US-001, US-004, US-006", async () => {
  const target = path.join(out, "reg-csv-launcher");
  await rm(target, { recursive: true, force: true });
  const args = [path.join(root, "scripts/check-csv-launcher.mjs"), target, "--peer-root", peerRoot];
  if (opt.browser) {
    assert(opt["playwright-module"], "--browser requires --playwright-module");
    args.push("--browser", "--playwright-module", path.resolve(opt["playwright-module"]));
  }
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 1800000, windowsHide: true });
  const reportPath = path.join(target, "csv-launcher-report.json");
  let bytes, rep;
  try { bytes = await readFile(reportPath); rep = JSON.parse(bytes.toString("utf8")); }
  catch { throw Error(`CSV launcher battery produced no report (exit ${r.status}): ${(r.stderr || "").slice(-700)}`); }
  const c = rep.summary;
  const total = rep.checks.length;
  assert(r.status === 0 && c.fail === 0 && (c.blocked || 0) === 0, `CSV launcher battery failed: ${JSON.stringify(c)} ${(r.stderr || "").slice(-500)}`);
  assert(total === 16, `CSV launcher battery total ${total} != 16`);
  if (opt.browser) assert(c.pass === 16 && (c.unrun || 0) === 0, `CSV launcher battery counts unexpected: ${JSON.stringify(c)}`);
  else assert((c.pass || 0) + (c.unrun || 0) === 16, `CSV launcher battery counts unexpected: ${JSON.stringify(c)}`);
  return { total, summary: c, reportSha256: sha(bytes), browserRun: Boolean(opt.browser) };
});

// ---------- final self ----------
await run("CLW-SELF-02", "Worktree still clean; battery bytes tracked and unchanged", "US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  assert(status === "", `worktree became dirty during verification:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-csv-last-workspace.mjs"]) === "scripts/check-csv-last-workspace.mjs",
    "battery is not tracked");
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true,
    batterySha256: sha(await read("scripts/check-csv-last-workspace.mjs")) };
});

// ---------- report ----------
report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
report.generatedAt = new Date().toISOString();
report.evidenceDir = out;
const reportPath = path.join(out, "csv-last-workspace-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.blocked} blocked / ${report.summary.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(await readFile(reportPath))}`);
process.exit(hasFail ? 1 : 0);
