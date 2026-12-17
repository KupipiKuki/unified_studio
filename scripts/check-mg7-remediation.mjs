#!/usr/bin/env node
// Post-MG7 remediation verification (branch phase/post-mg7-remediation).
// Carries the release-verifier policy the independent audit required:
//   R1 verifier gap  - the release scripts are bound to their committed bytes.
//   R2 platform rows - a host row passes only with positive evidence from the
//                      regression chain AND both browser engines. --browser
//                      without a usable Playwright module fails the host row.
//   R4 Markdown      - a foreign loopback origin with a live window.opener
//                      actually delivers hello/state/save-request; a browser-level
//                      observer records them and the bridge ignores them.
//   R6 selection     - the evaluated nested attempt is selected (not a hardcoded
//                      "first" directory); deterministic fixtures cover the cases.
// The accepted batteries are not edited. Authored by the Architect because the
// secondary coder delivered skeletons at MG4-Notebook, MG5, and MG6 (and MG7).
import { createHash } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { release } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

const { values: opt, positionals } = parseArgs({ options: {
  "peer-root": { type: "string" }, browser: { type: "boolean" },
  "playwright-module": { type: "string" }, "expect-head": { type: "string" },
  "expect-manifest": { type: "string" }, controls: { type: "boolean" },
}, allowPositionals: true, strict: true });
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = positionals[0] && path.resolve(positionals[0]);
if (positionals.length !== 1 || !path.isAbsolute(positionals[0]) || !opt["peer-root"] ||
    !path.isAbsolute(opt["peer-root"]) || !out || out === root || out.startsWith(root + path.sep)) {
  console.error("Usage: node scripts/check-mg7-remediation.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser [--playwright-module <path>]] [--expect-manifest <sha256>] [--controls]");
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
await mkdir(out, { recursive: true });
const sha = b => createHash("sha256").update(b).digest("hex");
const git = (args, cwd = root) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const BATTERY = "scripts/check-mg7-remediation.mjs";
const VERSION = "0.3.0";
const ACCEPTED_MG4 = "b256d75ecf2001a9c51ce68ead5063b6d4847c34";
const ACCEPTED_MG5 = "09253aa41a66c1ba8016c57f9ecc5ee407e3ab97";
const ACCEPTED_MG6 = "c3e1ff583acfd6b2d9c1209bd32c2694d92dcd60";
// The 30 allowlisted runtime inputs plus VERSION, exactly as the packer checks them.
const PACKAGE_INPUTS = [
  "launcher/main.ts", "launcher/transfer.ts", "launcher/exec.ts",
  "launcher/exec.html", "launcher/exec.js", "launcher/app.js",
  "launcher/index.html", "contracts/v1/index.ts", "adapters/notepad/studio-workbench-adapter.js",
  "adapters/notepad/derive.mjs", "adapters/notepad/workbench-derivation.json", "adapters/markdown/markdown-workbench-adapter.js",
  "adapters/markdown/derive.mjs", "adapters/markdown/workbench-derivation.json", "adapters/notebook/notebook-workbench-adapter.js",
  "adapters/notebook/derive.mjs", "adapters/notebook/workbench-derivation.json", "adapters/csv/csv-workbench-adapter.js",
  "adapters/csv/derive.mjs", "adapters/csv/workbench-derivation.json", "workbenches/csv/index.html",
  "workbenches/csv/csv-ui.js", "workbenches/csv/csv-core.js", "workbenches/csv/csv-calc.js",
  "adapters/structured/structured-workbench-adapter.js", "adapters/structured/derive.mjs", "adapters/structured/workbench-derivation.json",
  "workbenches/structured/index.html", "workbenches/structured/structured-ui.js", "workbenches/structured/structured-core.js",
  "VERSION"
];
// The three release scripts the MG7 verifier did not byte-check.
const RELEASE_SCRIPTS = ["scripts/package-mg3.mjs", "scripts/verify-pins.mjs", "scripts/release-rehearse.mjs"];
const EXPECTED_MG5 = { pass: 15, fail: 0, unrun: 1 };
const EXPECTED_NOTEBOOK = { pass: 15, fail: 0, unrun: 1 };
const EXPECTED_NESTED = {
  notepad: { pass: 11, fail: 0, unrun: 1 },
  markdown: { pass: 12, fail: 0, unrun: 1 },
  mg3: { pass: 57, info: 5, unrun: 3, fail: 0 },
};

const report = {
  kind: "Post-MG7 remediation independent verification battery",
  candidate: { root, head: git(["rev-parse", "HEAD"]), tree: git(["rev-parse", "HEAD^{tree}"]) },
  requirements: ["US-001", "US-002", "US-008"],
  environment: { platform: process.platform, release: release(), node: process.version, peerRoot,
    browserRequested: Boolean(opt.browser), playwrightModule: opt["playwright-module"] || null,
    controlsRequested: Boolean(opt.controls), expectedManifest: opt["expect-manifest"] || null },
  summary: {}, checks: [], limitations: [],
};
function row(id, name, requirement, status, detail) {
  report.checks.push({ id, name, requirement, status, detail });
  console.error(`[${id}] ${status} ${name}`);
  if (status !== "pass") report.limitations.push({ id, requirement, status, detail });
}
async function run(id, name, req, fn) {
  try { row(id, name, req, "pass", await fn()); }
  catch (e) { row(id, name, req, "fail", { reason: String(e.stack || e).slice(0, 2600) }); }
}
const file = p => readFile(path.join(root, p));
const countStatuses = r => Object.fromEntries(["pass", "fail", "info", "unrun"].map(s => [s, r.checks.filter(c => c.status === s).length]));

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
async function freshWorkspace(label) {
  const ws = path.join(out, "ws", label);
  await rm(ws, { recursive: true, force: true }); await mkdir(ws, { recursive: true });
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
async function workspaceDigest(dir) {
  const entries = {};
  for (const rel of await walkFiles(dir)) entries[rel] = sha(await readFile(path.join(dir, rel)));
  return { files: Object.keys(entries).length, sha256: sha(Buffer.from(JSON.stringify(entries))) };
}

// ---------------------------------------------------------------- R6 selector
// A nested report is accepted only when its counts match exactly. One recorded
// retry is allowed only when every failing row is an explicit UI timeout; a
// functional failure never triggers a retry. The evaluated attempt is selected
// explicitly instead of assuming a directory name.
const TIMEOUT = /Timeout \d+ms exceeded/;
function attemptVerdict(attempt, expected) {
  const checks = attempt?.report?.checks;
  const problems = [];
  let counts = null;
  if (!Array.isArray(checks)) problems.push(`report missing for attempt ${attempt?.label ?? "?"}`);
  else {
    counts = countStatuses(attempt.report);
    for (const [field, value] of Object.entries(expected)) {
      if ((counts[field] ?? 0) !== value) problems.push(`${field}: expected ${value}, observed ${counts[field] ?? 0}`);
    }
  }
  const failing = (checks || []).filter(c => c.status === "fail");
  const timeoutOnly = failing.length > 0 && failing.every(c => TIMEOUT.test(String(c.detail?.reason ?? c.reason ?? "")));
  return { counts, problems, failing: failing.map(c => c.id), timeoutOnly, valid: problems.length === 0 };
}
const summarizeAttempt = (attempt, verdict) => ({ label: attempt.label, reportSha256: attempt.reportSha256 ?? null,
  counts: verdict.counts, failing: verdict.failing, timeoutOnly: verdict.timeoutOnly });
function selectAttempt(attempts, expected) {
  if (!Array.isArray(attempts) || attempts.length === 0) throw Error("selection: no attempt directories");
  const [first] = attempts;
  const firstVerdict = attemptVerdict(first, expected);
  if (firstVerdict.valid) return { selected: first, verdict: firstVerdict, retained: [], reason: "first-pass" };
  if (!firstVerdict.timeoutOnly)
    return { selected: first, verdict: firstVerdict, retained: [], reason: "functional-failure-no-retry" };
  const retained = [summarizeAttempt(first, firstVerdict)];
  const retry = attempts.find(a => a.label === "retry");
  if (!retry) return { selected: null, verdict: firstVerdict, retained, reason: "timeout-retry-missing",
    error: "first attempt failed with timeouts only but no retry attempt exists" };
  const retryVerdict = attemptVerdict(retry, expected);
  if (!retry.report) return { selected: null, verdict: retryVerdict, retained, reason: "selected-report-missing",
    error: `selected report missing for attempt ${retry.label}` };
  if (!retryVerdict.valid) retained.push(summarizeAttempt(retry, retryVerdict));
  return { selected: retry, verdict: retryVerdict, retained,
    reason: retryVerdict.valid ? "timeout-then-successful-retry" : "timeout-then-failed-retry" };
}
const attemptRank = label => label === "first" ? 0 : label === "retry" ? 1 : 2;
async function loadAttempts(dir, pattern, reportName) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return []; }
  const attempts = [];
  for (const entry of entries.filter(e => e.isDirectory() && pattern.test(e.name)).sort((a, b) => {
    const la = pattern.exec(a.name)?.[1] ?? "", lb = pattern.exec(b.name)?.[1] ?? "";
    return attemptRank(la) - attemptRank(lb) || a.name.localeCompare(b.name);
  })) {
    const label = pattern.exec(entry.name)?.[1] ?? entry.name;
    const attemptDir = path.join(dir, entry.name);
    let bytes = null;
    try { bytes = await readFile(path.join(attemptDir, reportName)); } catch {}
    let parsed = null;
    if (bytes) { try { parsed = JSON.parse(bytes.toString("utf8")); } catch {} }
    attempts.push({ label, name: entry.name, dir: attemptDir, report: parsed,
      reportSha256: bytes ? sha(bytes) : null });
  }
  return attempts;
}

// ---------------------------------------------------------------- identity
await run("MGRM-ID-01", "Frozen identity, clean start, package inputs and release scripts bound to HEAD", "US-002, US-008", async () => {
  const problems = [];
  if (opt["expect-head"] && report.candidate.head !== opt["expect-head"])
    problems.push(`expected HEAD ${opt["expect-head"]}, observed ${report.candidate.head}`);
  const dirty = git(["status", "--porcelain"]).split(/\r?\n/).filter(Boolean);
  if (dirty.length) problems.push(`worktree is not clean at verifier start: ${JSON.stringify(dirty)}`);
  if (git(["ls-files", "--error-unmatch", BATTERY]) !== BATTERY) problems.push("battery file is not tracked");
  const version = (await file("VERSION")).toString();
  if (version !== `${VERSION}\n`) problems.push(`VERSION is not ${VERSION}: ${JSON.stringify(version)}`);
  // git status can be masked by a stale stat cache; compare bytes to the blob.
  const inputs = {};
  for (const p of PACKAGE_INPUTS) {
    const disk = await readFile(path.join(root, p));
    const committed = execFileSync("git", ["show", `HEAD:${p}`], { cwd: root });
    if (!disk.equals(committed))
      problems.push(`package input ${p} differs from HEAD: expected ${committed.length} bytes sha256 ${sha(committed)}, observed ${disk.length} bytes sha256 ${sha(disk)}`);
    else inputs[p] = { bytes: disk.length, sha256: sha(disk) };
  }
  const scripts = {};
  for (const p of [...RELEASE_SCRIPTS, BATTERY]) {
    const disk = await readFile(path.join(root, p));
    const committed = execFileSync("git", ["show", `HEAD:${p}`], { cwd: root });
    if (!disk.equals(committed))
      problems.push(`release script ${p} differs from HEAD: expected ${committed.length} bytes sha256 ${sha(committed)}, observed ${disk.length} bytes sha256 ${sha(disk)}`);
    else scripts[p] = sha(disk);
  }
  if (problems.length) throw Error(problems.join("; "));
  return { head: report.candidate.head, tree: report.candidate.tree, expectedHead: opt["expect-head"] || null,
    clean: true, version: VERSION, packageInputs: Object.keys(inputs).length, inputsMatchHead: true,
    releaseScripts: scripts };
});

// ---------------------------------------------------------------- package
let built = null;
await run("MGRM-PKG-01", "Two deterministic builds bind inputs to HEAD and match the expected manifest", "US-002, US-008", async () => {
  const build = async label => {
    const dir = path.join(out, `package-${label}`);
    await rm(dir, { recursive: true, force: true });
    const result = spawnSync(process.execPath, [path.join(root, "scripts/package-mg3.mjs"), dir], { cwd: root, encoding: "utf8" });
    if (result.status !== 0) throw Error(`packer failed (${result.status}): ${result.stdout} ${result.stderr}`);
    const files = await walkFiles(dir);
    const manifestBytes = await readFile(path.join(dir, "release-manifest.json"));
    const manifest = JSON.parse(manifestBytes.toString("utf8"));
    return { dir, files, manifestBytes, manifest };
  };
  const a = await build("a"), b = await build("b");
  if (!a.manifestBytes.equals(b.manifestBytes)) throw Error("release manifest differs between two builds");
  if (JSON.stringify(a.files) !== JSON.stringify(b.files)) throw Error("package file list differs between builds");
  for (const name of a.files.filter(n => n !== "release-manifest.json"))
    if (sha(await readFile(path.join(a.dir, name))) !== sha(await readFile(path.join(b.dir, name))))
      throw Error(`package file differs between builds: ${name}`);
  const m = a.manifest;
  if (m.version !== VERSION) throw Error(`manifest version ${m.version}`);
  if (m.suite?.revision !== report.candidate.head || m.suite?.tree !== report.candidate.tree)
    throw Error(`manifest suite identity mismatch: ${JSON.stringify(m.suite)}`);
  if (m.inputsVerifiedAgainst !== m.suite.revision)
    throw Error(`manifest inputsVerifiedAgainst ${m.inputsVerifiedAgainst} does not equal suite.revision ${m.suite.revision}`);
  for (const p of PACKAGE_INPUTS.filter(p => p !== "VERSION"))
    if (!(p in (m.files || {}))) throw Error(`manifest omits packaged input ${p}`);
  for (const [name, digest] of Object.entries(m.files || {}))
    if (sha(await readFile(path.join(a.dir, name))) !== digest) throw Error(`manifest hash mismatch: ${name}`);
  if (a.files.some(f => f.endsWith(".wasm") || f.endsWith(".whl") || f.endsWith(".zip")))
    throw Error("package contains runtime assets");
  const manifestSha256 = sha(a.manifestBytes);
  if (opt["expect-manifest"] && manifestSha256 !== opt["expect-manifest"])
    throw Error(`manifest ${manifestSha256} does not match --expect-manifest ${opt["expect-manifest"]}`);
  built = a;
  return { files: a.files, manifestSha256, expectedManifest: opt["expect-manifest"] || null,
    deterministic: true, version: m.version, suite: m.suite, inputsVerifiedAgainst: m.inputsVerifiedAgainst };
});

if (opt.controls) await run("MGRM-PKG-02", "Release input rejection controls fail closed with exact identities", "US-002, US-008", async () => {
  if (!built) throw Error("canonical package build did not pass");
  const base = path.join(out, "controls");
  await rm(base, { recursive: true, force: true }); await mkdir(base, { recursive: true });
  const clone = async label => {
    const dest = path.join(base, label);
    const result = spawnSync("git", ["clone", "--no-hardlinks", "--quiet", "-c", "core.autocrlf=false",
      "-c", "core.eol=lf", root, dest], { cwd: out, encoding: "utf8" });
    if (result.status !== 0) throw Error(`git clone ${label} failed: ${result.stderr}`);
    return dest;
  };
  const runPacker = (dir, outDir) => {
    const result = spawnSync(process.execPath, [path.join(dir, "scripts/package-mg3.mjs"), outDir], { cwd: dir, encoding: "utf8" });
    return { status: result.status, output: `${result.stdout || ""}\n${result.stderr || ""}` };
  };
  const mismatch = (label, output, target) => {
    const pattern = new RegExp(`Package input ${target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} differs from HEAD: expected \\d+ bytes sha256 [0-9a-f]{64}, observed \\d+ bytes sha256 [0-9a-f]{64}`);
    if (!pattern.test(output)) throw Error(`${label}: mismatch message missing exact path/identities: ${output.slice(-600)}`);
  };
  const evidence = {};
  try {
    // Clean clone: the same HEAD must build the same manifest.
    const cleanDir = await clone("clean");
    const cleanOut = path.join(out, "control-clean-package");
    await rm(cleanOut, { recursive: true, force: true });
    const clean = runPacker(cleanDir, cleanOut);
    if (clean.status !== 0) throw Error(`clean clone build failed: ${clean.output.slice(-500)}`);
    const cleanManifest = await readFile(path.join(cleanOut, "release-manifest.json"));
    if (!cleanManifest.equals(built.manifestBytes))
      throw Error(`clean clone manifest ${sha(cleanManifest)} differs from canonical ${sha(built.manifestBytes)}`);
    evidence.cleanClone = { exit: clean.status, manifestSha256: sha(cleanManifest) };

    // CRLF control: a working-tree edit that git status reports must still fail.
    const crlfDir = await clone("crlf");
    const crlfTarget = path.join(crlfDir, "contracts/v1/index.ts");
    const lfBytes = await readFile(crlfTarget);
    if (lfBytes.includes(0x0d)) throw Error("clone input is already CRLF; the control cannot distinguish");
    await writeFile(crlfTarget, Buffer.from(lfBytes.toString("utf8").replace(/\r?\n/g, "\r\n")));
    const crlfOut = path.join(out, "control-crlf-package");
    const crlf = runPacker(crlfDir, crlfOut);
    if (crlf.status === 0) throw Error("CRLF control unexpectedly built");
    mismatch("crlf", crlf.output, "contracts/v1/index.ts");
    if (existsSync(crlfOut)) throw Error("CRLF control left an output directory");
    evidence.crlf = { exit: crlf.status, path: "contracts/v1/index.ts", noOutput: true,
      message: crlf.output.split(/\r?\n/).find(l => l.includes("differs from HEAD")) };

    // Index-masked control: git status is clean, the packer must still reject.
    const maskedDir = await clone("masked");
    await appendFile(path.join(maskedDir, "launcher/app.js"), "\n");
    execFileSync("git", ["update-index", "--assume-unchanged", "launcher/app.js"], { cwd: maskedDir });
    const status = execFileSync("git", ["status", "--porcelain"], { cwd: maskedDir, encoding: "utf8" }).trim();
    if (status) throw Error(`masked control is not status-clean: ${JSON.stringify(status)}`);
    const maskedOut = path.join(out, "control-masked-package");
    const masked = runPacker(maskedDir, maskedOut);
    if (masked.status === 0) throw Error("masked-edit control unexpectedly built");
    mismatch("masked", masked.output, "launcher/app.js");
    if (existsSync(maskedOut)) throw Error("masked-edit control left an output directory");
    evidence.maskedEdit = { exit: masked.status, path: "launcher/app.js", statusClean: true, noOutput: true,
      message: masked.output.split(/\r?\n/).find(l => l.includes("differs from HEAD")) };

    // Fail-closed without git: an archive extraction has no revision to bind to.
    const archiveDir = path.join(out, "control-archive");
    await rm(archiveDir, { recursive: true, force: true }); await mkdir(archiveDir, { recursive: true });
    execFileSync("git", ["archive", "--format=tar", "--output", path.join(out, "control-suite.tar"), "HEAD"], { cwd: root });
    const untar = spawnSync("tar", ["-xf", path.join(out, "control-suite.tar"), "-C", archiveDir], { cwd: out, encoding: "utf8" });
    if (untar.status !== 0) throw Error(`tar extraction failed: ${untar.stderr}`);
    const archiveOut = path.join(out, "control-archive-package");
    const archive = runPacker(archiveDir, archiveOut);
    if (archive.status === 0) throw Error("archive control unexpectedly built without git");
    if (!/requires the suite Git checkout/.test(archive.output)) throw Error(`archive control message missing: ${archive.output.slice(-400)}`);
    if (existsSync(archiveOut)) throw Error("archive control left an output directory");
    evidence.noGit = { exit: archive.status, noOutput: true };
    return evidence;
  } finally {
    await rm(base, { recursive: true, force: true });
    await rm(path.join(out, "control-suite.tar"), { force: true });
    await rm(path.join(out, "control-clean-package"), { recursive: true, force: true });
  }
});
else row("MGRM-PKG-02", "Release input rejection controls fail closed with exact identities", "US-002, US-008", "unrun",
  { reason: "--controls was not requested; run it on each host for the R1 rejection evidence" });

// ---------------------------------------------------------------- selection fixtures
await run("MGRM-SEL-01", "Attempt selection fixtures choose the evaluated report", "US-008", async () => {
  const dir = path.join(root, "scripts", "fixtures", "mg7-remediation", "select");
  const names = (await readdir(dir)).filter(n => n.endsWith(".json")).sort();
  const required = ["first-pass", "timeout-then-successful-retry", "timeout-then-failed-retry",
    "functional-failure", "selected-report-missing"].map(n => `${n}.json`).sort();
  if (JSON.stringify(names) !== JSON.stringify(required))
    throw Error(`fixtures present ${JSON.stringify(names)} but expected ${JSON.stringify(required)}`);
  const outcomes = [];
  for (const name of names) {
    const fixture = JSON.parse(await readFile(path.join(dir, name), "utf8"));
    const attempts = fixture.attempts.map(a => {
      if (a.report === "missing") return { label: a.label, report: null, reportSha256: null };
      const checks = [];
      for (const f of a.failing || []) checks.push({ id: f.id, status: "fail", detail: { reason: f.reason } });
      const synth = (count, status, prefix) => { for (let i = 0; i < count; i++) checks.push({ id: `${prefix}-${i}`, status, detail: {} }); };
      synth(a.counts.pass || 0, "pass", "SYN-P");
      synth(a.counts.info || 0, "info", "SYN-I");
      synth(a.counts.unrun || 0, "unrun", "SYN-U");
      if (checks.filter(c => c.status === "fail").length !== (a.counts.fail || 0))
        throw Error(`${name}: fixture counts do not match its failing rows`);
      return { label: a.label, reportSha256: a.reportSha256 || null, report: { checks } };
    });
    const result = selectAttempt(attempts, EXPECTED_MG5);
    const observed = { reason: result.reason, selected: result.selected?.label ?? null,
      valid: result.verdict.valid, retained: result.retained.map(r => r.label) };
    for (const key of ["reason", "selected", "valid", "retained"]) {
      if (JSON.stringify(observed[key]) !== JSON.stringify(fixture.expected[key]))
        throw Error(`${name}: ${key} expected ${JSON.stringify(fixture.expected[key])} observed ${JSON.stringify(observed[key])}`);
    }
    if (fixture.expected.errorIncludes && !String(result.error || "").includes(fixture.expected.errorIncludes))
      throw Error(`${name}: error ${JSON.stringify(result.error)} lacks ${JSON.stringify(fixture.expected.errorIncludes)}`);
    outcomes.push({ fixture: fixture.name, observed });
  }
  return { fixtures: outcomes.length, outcomes };
});

// ---------------------------------------------------------------- Markdown origin (R4)
let browserModule = null, browserPrerequisite = null;
if (opt.browser) {
  if (!opt["playwright-module"]) browserPrerequisite = "--browser was requested without --playwright-module";
  else {
    try {
      const mod = await import(pathToFileURL(path.resolve(opt["playwright-module"])).href);
      for (const engine of ["chromium", "firefox"])
        if (typeof mod[engine]?.launch !== "function") throw Error(`module has no usable ${engine}.launch`);
      browserModule = mod;
    } catch (e) { browserPrerequisite = `Playwright module unusable: ${String(e.message || e)}`; }
  }
}
const canBrowser = Boolean(browserModule);
const parseTabState = text => {
  const match = /Active tab "([^"]+)"[^;]*;[\s\S]*?tabs open:\s*(\d+)/.exec(text || "");
  return { label: match?.[1] ?? null, tabs: match?.[2] === undefined ? null : Number(match[2]) };
};
async function markdownOriginCheck(engine, app, ws) {
  const browser = await browserModule[engine].launch({ headless: true });
  try {
    const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block" });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const downloads = [];
    page.on("download", d => downloads.push(d.suggestedFilename()));
    let saveRequests = 0;
    page.on("request", r => { try { if (new URL(r.url()).pathname === "/api/v1/save") saveRequests += 1; } catch {} });
    await page.goto(app.origin, { waitUntil: "domcontentloaded" });
    await page.locator("#md-load").click();
    await page.waitForFunction(() => document.querySelector("#md-status")?.textContent.includes("Workbench connected"), null, { timeout: 60000 });
    await page.locator("#md-path").fill("notes.md");
    await page.locator("#md-open").click();
    await page.waitForFunction(() => document.querySelector("#md-dirty")?.textContent.includes('"notes.md"'), null, { timeout: 60000 });
    const frame = page.frameLocator("#md-frame");
    await frame.locator("#editor").waitFor({ state: "visible", timeout: 60000 });
    await delay(750);
    const before = {
      status: await page.locator("#md-status").textContent(),
      dirty: await page.locator("#md-dirty").textContent(),
      tab: parseTabState(await page.locator("#md-dirty").textContent()),
      editor: await frame.locator("#editor").inputValue(),
      workspace: await workspaceDigest(ws),
      downloads: downloads.length,
      saveRequests,
    };
    // A browser-level observer independent of the app's bridge: it records every
    // message the suite page receives and whether the source was the workbench.
    await page.evaluate(() => {
      window.__mgrmObserved = [];
      window.addEventListener("message", event => {
        const workbench = document.querySelector("#md-frame");
        const data = event.data && typeof event.data === "object" ? event.data : {};
        window.__mgrmObserved.push({ origin: event.origin, type: data.type ?? null, channel: data.channel ?? null,
          sourceIsWorkbenchFrame: Boolean(workbench && event.source === workbench.contentWindow) });
      });
    });
    const server = createServer((_request, response) => {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(`<!doctype html><meta charset="utf-8"><title>foreign origin probe</title><script>
        const deliver = () => {
          if (!window.opener) return;
          const messages = [
            { type: "studio:hello" },
            { type: "studio:state", tabName: "forged", dirty: false, tabCount: 99 },
            { type: "studio:save-request", id: "forged", relativePath: "forged.md", text: "forged bytes\\n", byteLength: 13 }
          ];
          for (const message of messages) window.opener.postMessage({ channel: "unified-studio-markdown-workbench-v1", ...message }, "*");
          window.__delivered = true;
        };
        deliver(); addEventListener("load", deliver);
      </script>`);
    });
    await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    const foreignUrl = `http://127.0.0.1:${server.address().port}/foreign.html`;
    let popup = null;
    try {
      [popup] = await Promise.all([page.waitForEvent("popup", { timeout: 30000 }),
        page.evaluate(url => window.open(url, "studio-foreign-origin"), foreignUrl)]);
      await popup.waitForLoadState("load", { timeout: 30000 });
      const opener = await popup.evaluate(() => Boolean(window.opener));
      const foreignOrigin = await popup.evaluate(() => location.origin);
      if (!opener) throw Error(`${engine}: foreign window has no live window.opener`);
      if (foreignOrigin === app.origin || foreignOrigin === app.peerOrigin)
        throw Error(`${engine}: foreign origin is not distinct (${foreignOrigin})`);
      const types = ["studio:hello", "studio:state", "studio:save-request"];
      await page.waitForFunction(({ origin, needed }) => {
        const observed = window.__mgrmObserved || [];
        const seen = new Set(observed.filter(o => o.origin === origin).map(o => o.type));
        return needed.every(t => seen.has(t));
      }, { origin: foreignOrigin, needed: types }, { timeout: 20000 });
      const observed = await page.evaluate(() => window.__mgrmObserved);
      const foreign = observed.filter(o => o.origin === foreignOrigin);
      for (const type of types)
        if (!foreign.some(o => o.type === type && o.channel === "unified-studio-markdown-workbench-v1"))
          throw Error(`${engine}: observer did not record ${type} from ${foreignOrigin}`);
      if (foreign.some(o => o.sourceIsWorkbenchFrame))
        throw Error(`${engine}: a foreign message was attributed to the workbench frame`);
      const after = {
        status: await page.locator("#md-status").textContent(),
        dirty: await page.locator("#md-dirty").textContent(),
        tab: parseTabState(await page.locator("#md-dirty").textContent()),
        editor: await frame.locator("#editor").inputValue(),
        workspace: await workspaceDigest(ws),
        downloads: downloads.length,
        saveRequests,
      };
      if (after.status !== before.status) throw Error(`${engine}: foreign messages changed the suite status`);
      if (after.dirty !== before.dirty) throw Error(`${engine}: foreign messages changed the parsed tab state`);
      if (JSON.stringify(after.tab) !== JSON.stringify(before.tab))
        throw Error(`${engine}: active tab or tab count changed ${JSON.stringify({ before: before.tab, after: after.tab })}`);
      if (after.editor !== before.editor) throw Error(`${engine}: workbench editor content changed`);
      if (after.workspace.sha256 !== before.workspace.sha256) throw Error(`${engine}: workspace bytes changed`);
      if (after.downloads !== before.downloads) throw Error(`${engine}: a download was triggered`);
      if (after.saveRequests !== before.saveRequests) throw Error(`${engine}: the forged save-request reached the service`);
      if (existsSync(path.join(ws, "forged.md"))) throw Error(`${engine}: forged path was written`);
      const shell = await page.request.get(app.origin + "/");
      const csp = shell.headers()["content-security-policy"] || "";
      const expectedCsp = `default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; frame-src ${app.peerOrigin} ${app.execOrigin}`;
      if (csp !== expectedCsp) throw Error(`${engine}: production CSP changed: ${JSON.stringify(csp)}`);
      return { status: "pass", opener, foreignOrigin, observedTypes: types, messagesObserved: foreign.length,
        unchanged: { status: true, activeTab: before.tab.label, tabCount: before.tab.tabs, workspaceSha256: before.workspace.sha256,
          downloads: true, editor: true, saveRequests: true }, csp };
    } finally {
      try { await popup?.close(); } catch {}
      await new Promise(resolve => server.close(resolve));
      await context.close();
    }
  } finally { await browser.close(); }
}
if (canBrowser) await run("MGRM-MD-01", "Foreign-origin Markdown messages are observed and ignored in both engines", "US-001", async () => {
  const ws = await freshWorkspace("markdown-origin");
  await writeFile(path.join(ws, "notes.md"), "# notes\n\nmarkdown origin fixture\n");
  const app = await start(root, ws);
  const engines = {};
  try {
    for (const engine of ["chromium", "firefox"]) {
      try { engines[engine] = await markdownOriginCheck(engine, app, ws); }
      catch (e) { engines[engine] = { status: "fail", reason: String(e.stack || e).slice(0, 1800) }; }
    }
  } finally { await app.stop(); }
  const failed = Object.entries(engines).filter(([, value]) => value.status !== "pass");
  if (failed.length) throw Error(JSON.stringify({ engines }));
  return { engines: Object.fromEntries(Object.entries(engines).map(([k, v]) => [k, { status: v.status,
    foreignOrigin: v.foreignOrigin, messagesObserved: v.messagesObserved, unchanged: v.unchanged }])) };
});
else row("MGRM-MD-01", "Foreign-origin Markdown messages are observed and ignored in both engines", "US-001", "unrun",
  { reason: browserPrerequisite || "browser batteries were not requested" });

// ---------------------------------------------------------------- regression chain (R2 + R6)
if (canBrowser) await run("MGRM-REG-01", "Accepted chain unchanged and the evaluated nested attempt is selected", "US-008", async () => {
  const dir = path.join(out, "reg");
  await rm(dir, { recursive: true, force: true }); await mkdir(dir, { recursive: true });
  const args = [path.join(root, "scripts", "check-mg6.mjs"), dir, "--peer-root", peerRoot,
    "--browser", "--playwright-module", path.resolve(opt["playwright-module"]), "--expect-head", report.candidate.head];
  const child = spawn(process.execPath, args, { cwd: root });
  let stderr = "";
  child.stderr.on("data", b => { if (stderr.length < 6000) stderr += b.toString(); });
  const exit = await new Promise(resolve => child.once("close", resolve));
  const mg6Bytes = await readFile(path.join(dir, "mg6-report.json"));
  const mg6Report = JSON.parse(mg6Bytes.toString("utf8"));
  const mg6Counts = countStatuses(mg6Report);
  if (exit !== 0 || mg6Counts.pass !== 14 || mg6Counts.fail !== 0 || mg6Counts.unrun !== 1)
    throw Error(`MG6 chain unexpected: exit=${exit} ${JSON.stringify(mg6Counts)} ${stderr.slice(-500)}`);

  // Select the evaluated mg5 attempt instead of hardcoding "mg5-first".
  const mg5Attempts = await loadAttempts(path.join(dir, "reg"), /^mg5-(.+)$/, "mg5-report.json");
  if (mg5Attempts.length === 0) throw Error("no mg5 attempt directory was produced");
  const mg5Selection = selectAttempt(mg5Attempts, EXPECTED_MG5);
  if (!mg5Selection.selected) throw Error(`mg5 selection failed (${mg5Selection.reason}): ${mg5Selection.error}`);
  if (!mg5Selection.verdict.valid)
    throw Error(`mg5 selected attempt ${mg5Selection.selected.label} is not valid: ${mg5Selection.verdict.problems.join("; ")}`);
  const mg5Report = mg5Selection.selected.report;
  const mg5ReportSha = mg5Selection.selected.reportSha256;

  // Select the evaluated nested notebook attempt inside that mg5 attempt.
  const nbAttempts = await loadAttempts(path.join(mg5Selection.selected.dir, "reg"), /^check-mg4-notebook-(.+)$/, "mg4-notebook-report.json");
  if (nbAttempts.length === 0) throw Error("no nested notebook attempt directory was produced");
  const nbSelection = selectAttempt(nbAttempts, EXPECTED_NOTEBOOK);
  if (!nbSelection.selected) throw Error(`notebook selection failed (${nbSelection.reason}): ${nbSelection.error}`);
  if (!nbSelection.verdict.valid)
    throw Error(`notebook selected attempt ${nbSelection.selected.label} is not valid: ${nbSelection.verdict.problems.join("; ")}`);
  const nbDir = nbSelection.selected.dir;
  const readNested = async name => JSON.parse(await readFile(path.join(nbDir, name), "utf8"));
  const nestedReports = {
    notepad: await readNested(path.join("reg-notepad", "mg4-report.json")),
    markdown: await readNested(path.join("reg-markdown", "mg4-markdown-report.json")),
    mg3: await readNested(path.join("reg-mg3", "mg3-report.json")),
  };
  const nestedCounts = Object.fromEntries(Object.entries(nestedReports).map(([k, v]) => [k, countStatuses(v)]));
  for (const [name, expected] of Object.entries(EXPECTED_NESTED))
    for (const [field, value] of Object.entries(expected))
      if ((nestedCounts[name][field] ?? 0) !== value)
        throw Error(`${name} ${field}: expected ${value}, observed ${JSON.stringify(nestedCounts[name])}`);

  // The parent report's evaluation must point at the selected child report.
  const mg5Reg = mg5Report.checks.find(c => c.id === "MG5-REG-01")?.detail;
  if (!mg5Reg || mg5Reg.reportSha256 !== nbSelection.selected.reportSha256)
    throw Error(`selected mg5 report evaluates ${mg5Reg?.reportSha256} but the selected notebook report is ${nbSelection.selected.reportSha256}`);
  const mg6Reg = mg6Report.checks.find(c => c.id === "MG6-REG-01")?.detail;
  if (!mg6Reg || mg6Reg.reportSha256 !== mg5ReportSha)
    throw Error(`MG6 report evaluates ${mg6Reg?.reportSha256} but the selected mg5 report is ${mg5ReportSha}`);

  // Frozen bytes must come from the selected attempt's report and match the
  // accepted revisions recomputed here.
  const expectedMg5Frozen = {};
  for (const p of ["adapters/notepad/studio-workbench-adapter.js", "adapters/markdown/markdown-workbench-adapter.js",
    "adapters/notebook/notebook-workbench-adapter.js", "scripts/check-mg3.mjs", "scripts/check-mg4.mjs",
    "scripts/check-mg4-markdown.mjs", "scripts/check-mg4-notebook.mjs"])
    expectedMg5Frozen[p] = sha(execFileSync("git", ["show", `${ACCEPTED_MG4}:${p}`], { cwd: root }));
  const expectedMg6Frozen = { ...expectedMg5Frozen,
    "scripts/check-mg5.mjs": sha(execFileSync("git", ["show", `${ACCEPTED_MG5}:scripts/check-mg5.mjs`], { cwd: root })) };
  const mg5Frozen = mg5Reg.frozenBytes || {};
  for (const [p, digest] of Object.entries(expectedMg5Frozen)) {
    if (mg5Frozen[p] !== digest) throw Error(`selected mg5 report frozen byte mismatch for ${p}`);
  }
  const mg6Frozen = mg6Reg.frozenBytes || {};
  for (const [p, digest] of Object.entries(expectedMg6Frozen)) {
    if (mg6Frozen[p] !== digest) throw Error(`MG6 report frozen byte mismatch for ${p}`);
  }
  // Every earlier attempt is retained with its hash and outcome.
  const allAttempts = [
    ...mg5Attempts.map(a => ({ level: "mg6->mg5", label: a.label, reportSha256: a.reportSha256, present: Boolean(a.report),
      counts: a.report ? countStatuses(a.report) : null,
      failing: a.report ? a.report.checks.filter(c => c.status === "fail").map(c => c.id) : null })),
    ...nbAttempts.map(a => ({ level: "mg5->notebook", label: a.label, reportSha256: a.reportSha256, present: Boolean(a.report),
      counts: a.report ? countStatuses(a.report) : null,
      failing: a.report ? a.report.checks.filter(c => c.status === "fail").map(c => c.id) : null })),
  ];
  if (!allAttempts.some(a => a.level === "mg6->mg5" && a.label === mg5Selection.selected.label))
    throw Error("selected mg5 attempt is missing from the retained record");
  return { exit, mg6: { counts: mg6Counts, reportSha256: sha(mg6Bytes) },
    selection: { mg5: { reason: mg5Selection.reason, selected: mg5Selection.selected.label, retained: mg5Selection.retained },
      notebook: { reason: nbSelection.reason, selected: nbSelection.selected.label, retained: nbSelection.retained } },
    counts: { mg6: mg6Counts, mg5: countStatuses(mg5Report), ...nestedCounts }, attempts: allAttempts,
    frozenBytes: { mg5: Object.keys(mg5Frozen).length, mg6: Object.keys(mg6Frozen).length },
    reportSha256: { mg6: sha(mg6Bytes), mg5: mg5ReportSha, notebook: nbSelection.selected.reportSha256 } };
});
else row("MGRM-REG-01", "Accepted chain unchanged and the evaluated nested attempt is selected", "US-008", "unrun",
  { reason: browserPrerequisite || "browser batteries were not requested" });

// ---------------------------------------------------------------- platform policy (R2)
const isWindows = process.platform === "win32";
const isWsl = process.platform === "linux" && /microsoft/i.test(release());
const host = isWindows ? { id: "MGRM-PLAT-01", name: "Windows host remediation evidence", label: "win32" }
  : isWsl ? { id: "MGRM-PLAT-02", name: "WSL2 host remediation evidence", label: "wsl2" } : null;
const other = isWindows ? { id: "MGRM-PLAT-02", name: "WSL2 host remediation evidence" }
  : isWsl ? { id: "MGRM-PLAT-01", name: "Windows host remediation evidence" } : null;
if (!opt.browser) {
  for (const entry of [host, other].filter(Boolean))
    row(entry.id, entry.name, "US-008", "unrun", { reason: "browser batteries were not requested (service-only run)" });
} else if (!canBrowser) {
  if (host) row(host.id, host.name, "US-008", "fail", { host: host.label,
    prerequisite: browserPrerequisite, blockedBy: ["MGRM-MD-01", "MGRM-REG-01"] });
  if (other) row(other.id, other.name, "US-008", "unrun", { reason: "not run on this host" });
} else {
  const md = report.checks.find(c => c.id === "MGRM-MD-01");
  const reg = report.checks.find(c => c.id === "MGRM-REG-01");
  const engines = md?.detail?.engines || {};
  const bothEngines = ["chromium", "firefox"].every(engine => engines[engine]?.status === "pass");
  const positive = md?.status === "pass" && reg?.status === "pass" && bothEngines;
  if (host) row(host.id, host.name, "US-008", positive ? "pass" : "fail", {
    host: host.label, regression: reg?.status || "missing", markdown: md?.status || "missing",
    engines: Object.fromEntries(["chromium", "firefox"].map(engine => [engine, engines[engine]?.status || "missing"])),
    requiredEvidence: "MGRM-REG-01 pass and both browser engines observed",
  });
  if (other) row(other.id, other.name, "US-008", "unrun", { reason: "single-host report; the other host runs its own report" });
}

// ---------------------------------------------------------------- self
await run("MGRM-SELF-01", "Frozen worktree stayed clean and verifier bytes match HEAD", "US-008", async () => {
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
const reportPath = path.join(out, "mg7-remediation-report.json");
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n");
const failed = report.summary.fail > 0;
console.log(`MG7 remediation verification ${JSON.stringify(report.summary)} exit=${failed ? 1 : 0}`);
console.log(`Evidence: ${reportPath}`);
console.log(`SHA-256: ${sha(await readFile(reportPath))}`);
console.log("Status vector:");
console.log(vector);
console.log(`Status vector SHA-256: ${report.statusVectorSha256}`);
process.exit(failed ? 1 : 0);
