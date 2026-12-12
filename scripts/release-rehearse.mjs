#!/usr/bin/env node
// MG7 upgrade/rollback rehearsal (US-002, US-008). Builds the current package and
// a previous-baseline package (the accepted MG4 revision) OUTSIDE the checkout,
// then installs the current package, rolls back to the baseline, and upgrades
// back to current against one workspace fixture. Workspace bytes, journal
// files, and the three served standalone pin hashes must be unchanged at every
// step; the baseline's missing transfer/exec features are recorded honestly
// (its /api/v1/transfer is 404 and its session carries no exec origin).
// Uses only Node built-ins, Git, and this repository's own scripts. No network
// beyond loopback launchers, no npm installs, no writes into the checkout, and
// no changes to the pinned peers. Prints a JSON summary and writes it under
// its artifact directory; exits non-zero on any mismatch.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir, release } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE_REV = "b256d75ecf2001a9c51ce68ead5063b6d4847c34"; // accepted MG4 gate
const PIN_ROUTES = [["notepad", "/notepad.html"], ["markdown", "/markdown.html"], ["notebook", "/notebook.html"]];
const PEER_REPOS = ["notepad_studio", "markdown_studio", "notebook_studio"];
const FIXTURES = {
  "docs/notes.txt": Buffer.from("MG7 rehearsal notes\nsecond line\n", "utf8"),
  "docs/sample.md": Buffer.from("# Rehearsal\n\nbody text\n", "utf8"),
  "docs/demo.nb": Buffer.from(JSON.stringify({
    format: "notebook-studio", formatVersion: 1, id: "nb_mg7_rehearsal", name: "demo.nb",
    cells: [{ id: "cell_1", type: "code", language: "python", content: 'print("mg7")', executionCount: null }],
  }, null, 2), "utf8"),
};
const TRANSFER_TARGET = "transferred/rehearsal.md";
const TRANSFER_ID = "mg7-rehearsal-t1";

const sha256 = b => createHash("sha256").update(b).digest("hex");
const gitBlobOid = b => createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex");
const canon = m => JSON.stringify(Object.fromEntries(Object.entries(m).sort(([a], [b]) => (a < b ? -1 : 1))));

const argv = process.argv.slice(2);
if (argv.includes("--help")) {
  console.log("Usage: node scripts/release-rehearse.mjs --peer-root <absolute-dir> [--out <new-absolute-dir>] [--expect-head <sha>]");
  process.exit(0);
}
const opts = {};
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i];
  if (!["--peer-root", "--out", "--expect-head"].includes(a)) { console.error(`Unexpected argument: ${a}`); process.exit(2); }
  if (opts[a.slice(2)] !== undefined) { console.error(`Duplicate ${a}`); process.exit(2); }
  opts[a.slice(2)] = argv[i + 1];
  if (opts[a.slice(2)] === undefined || opts[a.slice(2)].startsWith("--")) { console.error(`${a} requires an argument`); process.exit(2); }
  i += 1;
}
if (!opts["peer-root"] || !path.isAbsolute(opts["peer-root"])) {
  console.error("--peer-root must be provided as an absolute directory");
  process.exit(2);
}
const peerRoot = path.resolve(opts["peer-root"]);
try { if (!(await stat(peerRoot)).isDirectory()) throw new Error(); } catch { console.error(`Peer root does not exist or is not a directory: ${peerRoot}`); process.exit(2); }
if (opts.out && (!path.isAbsolute(opts.out) || opts.out === root || opts.out.startsWith(root + path.sep))) {
  console.error("--out must be a new absolute directory outside the checkout");
  process.exit(2);
}

const report = {
  kind: "MG7 release rehearsal",
  requirements: ["US-002", "US-008"],
  environment: { platform: process.platform, release: release(), node: process.version, peerRoot },
  suite: { root },
  baselineRevision: BASE_REV,
  gitSteps: [],
  steps: [],
  assertions: [],
  honestRecords: [],
  status: "fail",
};
function verify(name, ok, detail) {
  report.assertions.push({ name, pass: Boolean(ok), detail });
  if (!ok) report.limitations = (report.limitations || []).concat([{ name, detail }]);
}

const base = opts.out ? path.resolve(opts.out) : await mkdtemp(path.join(tmpdir(), "mg7-rehearse-"));
await rm(base, { recursive: true, force: true });
await mkdir(base, { recursive: true });

// ------------------------------------------------------------------ identity
const gitOut = args => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
function gitStep(desc, fn) {
  const before = gitOut(["rev-parse", "HEAD"]);
  const statusBefore = gitOut(["status", "--porcelain"]);
  const result = fn();
  const after = gitOut(["rev-parse", "HEAD"]);
  const statusAfter = gitOut(["status", "--porcelain"]);
  if (before !== after) throw new Error(`git step "${desc}" moved the checkout HEAD: ${before} -> ${after}`);
  if (statusBefore !== statusAfter) throw new Error(`git step "${desc}" changed the checkout status`);
  if (opts["expect-head"] && after !== opts["expect-head"]) {
    throw new Error(`checkout HEAD ${after} does not equal --expect-head ${opts["expect-head"]}`);
  }
  report.gitSteps.push({ desc, head: after, statusUnchanged: true });
  return result;
}
const headAtStart = gitStep("read identity", () => gitOut(["rev-parse", "HEAD"]));
const treeAtStart = gitStep("read tree", () => gitOut(["rev-parse", "HEAD^{tree}"]));
report.suite.revision = headAtStart;
report.suite.tree = treeAtStart;
const initialStatus = gitOut(["status", "--porcelain"]).split(/\r?\n/).filter(Boolean);
report.suite.worktreeStatus = initialStatus;
let trackedClean = true;
try { execFileSync("git", ["diff", "--quiet", "HEAD"], { cwd: root }); } catch { trackedClean = false; }
report.suite.trackedCleanAtStart = trackedClean;
// The MG7 deliverables themselves are uncommitted working changes; the invariant the
// rehearsal must preserve is that it does not CHANGE any tracked file or status line.
const initialTrackedDiff = gitOut(["diff", "HEAD"]);

// ------------------------------------------------------------------ helpers
async function listDir(dir) {
  const out = [];
  async function walk(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else out.push(path.relative(dir, full).split(path.sep).join("/"));
    }
  }
  await walk(dir);
  return out.sort();
}
async function hashTree(dir) {
  const out = {};
  async function walk(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else out[path.relative(dir, full).split(path.sep).join("/")] = sha256(await readFile(full));
    }
  }
  try { await walk(dir); } catch (error) { if (error.code !== "ENOENT") throw error; return null; }
  return out;
}
const journalOnly = files => (files ? canon(Object.fromEntries(Object.entries(files).filter(([rel]) => rel.startsWith(".studio-state/")))) : "null");
const wsRecord = rel => ({ schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace", relativePath: rel });
function docRecord(rel, bytes, id) {
  return { schemaVersion: 1, kind: "document", id, revision: 1, dirty: false,
    format: path.extname(rel).slice(1).toLowerCase() || "bin", language: "text",
    source: { kind: "text", text: bytes.toString("utf8"), encoding: "utf-8", lineEndings: "lf" } };
}
const transferRecord = bytes => ({ workspace: wsRecord(TRANSFER_TARGET),
  transfer: { schemaVersion: 1, kind: "transfer", transferId: TRANSFER_ID,
    sourceApp: "notepad", targetApp: "markdown", document: docRecord(TRANSFER_TARGET, bytes, "mg7-rehearsal-document"), status: "pending" } });

async function launcherSession(label, dir, ws, body) {
  const child = spawn(process.execPath, [path.join(dir, "launcher", "main.ts"), "--peer-root", peerRoot,
    "--workspace", ws, "--close-on-stdin-end"], { cwd: dir, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const lines = createInterface({ input: child.stdout });
  let stderr = "";
  child.stderr.on("data", b => { if (stderr.length < 8000) stderr += b.toString(); });
  const closed = new Promise(resolve => child.once("close", (code, signal) => resolve({ code, signal })));
  let session = null;
  try {
    const first = await Promise.race([
      new Promise((resolve, reject) => { lines.once("line", resolve); child.once("error", reject); }),
      delay(30000).then(() => { throw new Error(`${label}: launcher readiness timeout; stderr: ${stderr}`); }),
      closed.then(x => { throw new Error(`${label}: launcher exited before readiness ${JSON.stringify(x)}; stderr: ${stderr}`); }),
    ]);
    const ready = JSON.parse(first);
    const sess = await fetch(`${ready.origin}/session.json`).then(r => r.json());
    session = { label, installDir: dir, readiness: { origin: ready.origin, peerOrigin: ready.peerOrigin },
      sessionFields: Object.keys(sess).sort(), workspaceStatus: sess.workspace && sess.workspace.status,
      execOrigin: typeof sess.execOrigin === "string" ? sess.execOrigin : null, token: sess.sessionToken };
    session.api = {
      post: async (route, payload) => {
        const response = await fetch(ready.origin + route, { method: "POST",
          headers: { "Content-Type": "application/json", Origin: ready.origin, "X-Studio-Session": session.token },
          body: JSON.stringify(payload) });
        let parsed = null;
        try { parsed = await response.json(); } catch { /* non-JSON error body */ }
        return { status: response.status, body: parsed };
      },
      get: async url => {
        const response = await fetch(url);
        return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()),
          headers: Object.fromEntries(response.headers.entries()) };
      },
    };
    session.result = await body(session);
    return session;
  } finally {
    try { child.stdin.end(); } catch { /* already closed */ }
    let exit = await Promise.race([closed, delay(5000).then(() => "timeout")]);
    if (exit === "timeout") {
      try { child.kill(); } catch { /* gone */ }
      await Promise.race([closed, delay(2000)]);
      exit = { code: null, signal: "killed-after-timeout" };
    }
    if (session) { session.exit = exit; session.stderrTail = stderr.slice(-1200); }
    lines.close();
  }
}

async function servedPins(session) {
  const pins = {};
  for (const [app, route] of PIN_ROUTES) {
    const response = await session.api.get(session.readiness.peerOrigin + route);
    if (response.status !== 200) throw new Error(`${session.label}: ${route} served ${response.status}`);
    pins[route] = { app, bytes: response.bytes.length, sha256: sha256(response.bytes), blob: gitBlobOid(response.bytes) };
  }
  return pins;
}
async function readSaveRoundTrips(session, paths) {
  const results = {};
  for (const rel of paths) {
    const expected = FIXTURES[rel];
    const read = await session.api.post("/api/v1/read", wsRecord(rel));
    const text = read.body && read.body.source && read.body.source.text;
    const bytes = Buffer.from(text ?? "", "utf8");
    const save = await session.api.post("/api/v1/save", { workspace: wsRecord(rel), document: docRecord(rel, expected, "mg7-rehearsal-document") });
    results[rel] = { readStatus: read.status, readSha256: sha256(bytes), readMatchesFixture: bytes.equals(expected),
      saveStatus: save.status, savedDirty: save.body && save.body.dirty };
    if (read.status !== 200 || !bytes.equals(expected) || save.status !== 200 || (save.body || {}).dirty !== false) {
      throw new Error(`${session.label}: read/save round-trip failed for ${rel}: ${JSON.stringify(results[rel])}`);
    }
  }
  return results;
}
async function execHostProbe(session) {
  const execOrigin = session.execOrigin;
  if (!execOrigin) throw new Error(`${session.label}: current session.json carries no execOrigin`);
  const boundary = { execOrigin,
    distinctOrigins: new Set([session.readiness.origin, session.readiness.peerOrigin, execOrigin]).size === 3,
    assets: {}, denied: {}, setCookieSeen: false };
  const expectedCsp = `default-src 'none'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; connect-src https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; frame-ancestors ${session.readiness.origin}`;
  for (const route of ["/exec.html", "/exec.js"]) {
    const served = await session.api.get(execOrigin + route);
    const packaged = await readFile(path.join(session.installDir, "launcher", route.slice(1)));
    boundary.assets[route] = { status: served.status, sha256: sha256(served.bytes),
      matchesPackagedFile: served.bytes.equals(packaged),
      cspMatches: served.headers["content-security-policy"] === expectedCsp };
    if (served.headers["set-cookie"]) boundary.setCookieSeen = true;
    if (served.status !== 200 || !served.bytes.equals(packaged) || served.headers["content-security-policy"] !== expectedCsp) {
      throw new Error(`${session.label}: exec asset ${route} boundary violated: ${JSON.stringify(boundary.assets[route])}`);
    }
  }
  for (const route of ["/", "/session.json", "/notepad.html", "/.studio-state/transfers/documents.json", "/api/v1/save"]) {
    const served = await session.api.get(execOrigin + route);
    boundary.denied["GET " + route] = served.status;
    if (served.status !== 404) throw new Error(`${session.label}: exec origin served GET ${route} with ${served.status}`);
  }
  for (const route of ["/api/v1/read", "/api/v1/transfer"]) {
    const response = await fetch(execOrigin + route, { method: "POST",
      headers: { "Content-Type": "application/json", Origin: session.readiness.origin, "X-Studio-Session": session.token }, body: "{}" });
    boundary.denied["POST " + route] = response.status;
    if (response.status !== 404) throw new Error(`${session.label}: exec origin exposed POST ${route} (${response.status})`);
  }
  return boundary;
}

// ------------------------------------------------------------------ builds
const currentPkg = path.join(base, "package-current");
const baselineSrc = path.join(base, "baseline-src");
const baselinePkg = path.join(base, "package-baseline");
const workspace = path.join(base, "workspace");
const installDir = path.join(base, "install");
report.artifacts = { base, currentPkg, baselineSrc, baselinePkg, workspace, installDir };

gitStep("git archive baseline revision", () => {
  execFileSync("git", ["-C", root, "archive", "--format=tar", "-o", path.join(base, "baseline.tar"), BASE_REV]);
});
await mkdir(baselineSrc, { recursive: true });
execFileSync("tar", ["-xf", path.join(base, "baseline.tar"), "-C", baselineSrc]);
verify("baseline-tree-has-package-script", await stat(path.join(baselineSrc, "scripts", "package-mg3.mjs")).then(() => true, () => false),
  "the accepted MG4 tree must carry scripts/package-mg3.mjs for the baseline build");
gitStep("baseline export left the checkout alone", () => gitOut(["rev-parse", "HEAD"]));

const buildLog = {};
buildLog.current = execFileSync(process.execPath, [path.join(root, "scripts", "package-mg3.mjs"), currentPkg], { encoding: "utf8" }).trim();
buildLog.baseline = execFileSync(process.execPath, [path.join(baselineSrc, "scripts", "package-mg3.mjs"), baselinePkg], { encoding: "utf8" }).trim();
const currentFiles = await listDir(currentPkg);
const baselineFiles = await listDir(baselinePkg);
report.builds = { current: { files: currentFiles, stdout: buildLog.current }, baseline: { files: baselineFiles, stdout: buildLog.baseline } };
verify("current-package-has-release-manifest", currentFiles.includes("release-manifest.json"), currentFiles);
report.honestRecords.push({ topic: "baseline-feature-parity",
  record: "The accepted MG4 baseline package predates MG5/MG6: no launcher/transfer.ts, no exec listener assets, and no release-manifest.json. Its launcher answers POST /api/v1/transfer with 404 and its session.json carries no execOrigin." });

const releaseManifest = JSON.parse(await readFile(path.join(currentPkg, "release-manifest.json"), "utf8"));
report.releaseManifest = releaseManifest;
verify("manifest-records-suite-identity", releaseManifest.suite.revision === headAtStart && releaseManifest.suite.tree === treeAtStart,
  { expected: [headAtStart, treeAtStart], observed: [releaseManifest.suite.revision, releaseManifest.suite.tree] });

// ------------------------------------------------------------------ fixture + peers baseline
await mkdir(path.join(workspace, "docs"), { recursive: true });
await mkdir(path.join(workspace, "transferred"), { recursive: true });
for (const [rel, bytes] of Object.entries(FIXTURES)) await writeFile(path.join(workspace, ...rel.split("/")), bytes);
const preInstall = await hashTree(workspace);
report.steps.push({ step: "fixture", workspaceFiles: Object.keys(preInstall).sort(), journalPresentBeforeInstall: false });

const peerHeads = async () => Object.fromEntries(PEER_REPOS.map(r => [r, gitOut(["-C", path.join(peerRoot, r), "rev-parse", "HEAD"])]));
const peerHeadsBefore = await peerHeads();

async function install(pkgDir) {
  await rm(installDir, { recursive: true, force: true });
  await cp(pkgDir, installDir, { recursive: true });
}
function summarizeSession(session) {
  const { result, ...rest } = session;
  return { ...rest, api: undefined, token: undefined, observations: result && result.observations,
    readSave: result && result.reads, execBoundary: result && result.execBoundary &&
      { denied: result.execBoundary.denied, assets: Object.fromEntries(Object.entries(result.execBoundary.assets).map(([k, v]) => [k, { status: v.status, sha256: v.sha256, matchesPackagedFile: v.matchesPackagedFile }])) } };
}

// ---------------------------------------------------------- S1: install current
await install(currentPkg);
let installReceipt = null;
const S1 = await launcherSession("install-current", installDir, workspace, async (session) => {
  const pinsBefore = await servedPins(session);
  const reads = await readSaveRoundTrips(session, Object.keys(FIXTURES));
  const transfer = await session.api.post("/api/v1/transfer", transferRecord(FIXTURES["docs/notes.txt"]));
  const committedTarget = await readFile(path.join(workspace, ...TRANSFER_TARGET.split("/"))).catch(() => null);
  const observations = { transferStatus: transfer.status,
    transferState: transfer.body && transfer.body.transfer && transfer.body.transfer.status,
    receipt: transfer.body && transfer.body.transfer && transfer.body.transfer.receipt,
    targetBytesMatch: Boolean(committedTarget) && committedTarget.equals(FIXTURES["docs/notes.txt"]) };
  const execBoundary = await execHostProbe(session);
  const pinsAfter = await servedPins(session);
  return { pinsBefore, pinsAfter, reads, observations, execBoundary };
});
report.steps.push(summarizeSession(S1));
verify("install-transfer-committed", S1.result.observations.transferStatus === 200
  && S1.result.observations.transferState === "committed" && S1.result.observations.targetBytesMatch === true
  && Boolean(S1.result.observations.receipt) && S1.result.observations.receipt.revision === 1, S1.result.observations);
installReceipt = S1.result.observations.receipt;
verify("install-exec-host-boundary", S1.result.execBoundary.assets["/exec.html"].matchesPackagedFile
  && S1.result.execBoundary.assets["/exec.js"].matchesPackagedFile && S1.result.execBoundary.setCookieSeen === false
  && S1.result.execBoundary.distinctOrigins === true
  && Object.values(S1.result.execBoundary.denied).every(s => s === 404), S1.result.execBoundary.denied);
const stateAfterInstall = { workspace: await hashTree(workspace), pins: S1.result.pinsAfter };
verify("install-created-journal", journalOnly(stateAfterInstall.workspace) !== journalOnly(preInstall)
  && Object.keys(JSON.parse(journalOnly(stateAfterInstall.workspace))).includes(".studio-state/transfers/" + TRANSFER_ID + ".json"),
  { before: journalOnly(preInstall), after: journalOnly(stateAfterInstall.workspace) });

// ---------------------------------------------------------- S2: rollback to baseline
await install(baselinePkg);
const S2 = await launcherSession("rollback-baseline", installDir, workspace, async (session) => {
  const pinsBefore = await servedPins(session);
  const reads = await readSaveRoundTrips(session, Object.keys(FIXTURES));
  const transferProbe = await session.api.post("/api/v1/transfer", transferRecord(FIXTURES["docs/notes.txt"]));
  const observations = { transferProbeStatus: transferProbe.status, transferProbeCode: transferProbe.body && transferProbe.body.code,
    execOriginAdvertised: session.execOrigin !== null };
  const pinsAfter = await servedPins(session);
  return { pinsBefore, pinsAfter, reads, observations };
});
report.steps.push(summarizeSession(S2));
verify("baseline-lacks-transfer", S2.result.observations.transferProbeStatus === 404 && S2.result.observations.execOriginAdvertised === false,
  { transferStatus: S2.result.observations.transferProbeStatus, code: S2.result.observations.transferProbeCode,
    execOriginAdvertised: S2.result.observations.execOriginAdvertised, sessionFields: S2.sessionFields });
const stateAfterBaseline = { workspace: await hashTree(workspace), pins: S2.result.pinsAfter };
verify("rollback-left-workspace-unchanged", canon(stateAfterBaseline.workspace) === canon(stateAfterInstall.workspace),
  { install: canon(stateAfterInstall.workspace), baseline: canon(stateAfterBaseline.workspace) });
verify("rollback-left-journal-unchanged", journalOnly(stateAfterBaseline.workspace) === journalOnly(stateAfterInstall.workspace),
  { install: journalOnly(stateAfterInstall.workspace), baseline: journalOnly(stateAfterBaseline.workspace) });
verify("rollback-left-pins-unchanged", canon(stateAfterBaseline.pins) === canon(stateAfterInstall.pins),
  { install: stateAfterInstall.pins, baseline: stateAfterBaseline.pins });

// ---------------------------------------------------------- S3: upgrade back to current
await install(currentPkg);
const S3 = await launcherSession("upgrade-current", installDir, workspace, async (session) => {
  const pinsBefore = await servedPins(session);
  const reads = await readSaveRoundTrips(session, Object.keys(FIXTURES));
  const replay = await session.api.post("/api/v1/transfer", transferRecord(FIXTURES["docs/notes.txt"]));
  const observations = { replayStatus: replay.status,
    replayState: replay.body && replay.body.transfer && replay.body.transfer.status,
    replayReceipt: replay.body && replay.body.transfer && replay.body.transfer.receipt,
    receiptIdentical: JSON.stringify(replay.body && replay.body.transfer && replay.body.transfer.receipt) === JSON.stringify(installReceipt) };
  const execBoundary = await execHostProbe(session);
  const pinsAfter = await servedPins(session);
  return { pinsBefore, pinsAfter, reads, observations, execBoundary };
});
report.steps.push(summarizeSession(S3));
verify("upgrade-replay-idempotent", S3.result.observations.replayStatus === 200 && S3.result.observations.receiptIdentical === true,
  S3.result.observations);
verify("upgrade-exec-host-boundary", Object.values(S3.result.execBoundary.denied).every(s => s === 404)
  && S3.result.execBoundary.assets["/exec.html"].matchesPackagedFile, S3.result.execBoundary.denied);
const stateAfterUpgrade = { workspace: await hashTree(workspace), pins: S3.result.pinsAfter };
verify("upgrade-left-workspace-unchanged", canon(stateAfterUpgrade.workspace) === canon(stateAfterInstall.workspace),
  { install: canon(stateAfterInstall.workspace), upgrade: canon(stateAfterUpgrade.workspace) });
verify("upgrade-left-journal-unchanged", journalOnly(stateAfterUpgrade.workspace) === journalOnly(stateAfterInstall.workspace),
  { install: journalOnly(stateAfterInstall.workspace), upgrade: journalOnly(stateAfterUpgrade.workspace) });
verify("upgrade-left-pins-unchanged", canon(stateAfterUpgrade.pins) === canon(stateAfterInstall.pins),
  { install: stateAfterInstall.pins, upgrade: stateAfterUpgrade.pins });
verify("pins-match-recorded-manifests", PIN_ROUTES.every(([app, route]) => {
  const recorded = releaseManifest.peers[app];
  const served = stateAfterInstall.pins[route];
  return served.blob === recorded.blob && served.bytes === recorded.bytes && (!recorded.sha256 || served.sha256 === recorded.sha256);
}), PIN_ROUTES.map(([app, route]) => ({ app, served: stateAfterInstall.pins[route], recorded: releaseManifest.peers[app] })));

// ------------------------------------------------------------------ final identity
const peerHeadsAfter = await peerHeads();
verify("peers-untouched", JSON.stringify(peerHeadsBefore) === JSON.stringify(peerHeadsAfter), { peerHeadsBefore, peerHeadsAfter });
const finalStatus = gitOut(["status", "--porcelain"]).split(/\r?\n/).filter(Boolean);
verify("checkout-untouched", JSON.stringify(finalStatus) === JSON.stringify(initialStatus), { initialStatus, finalStatus });
verify("no-tracked-file-modified-by-rehearsal", gitOut(["diff", "HEAD"]) === initialTrackedDiff,
  "the tracked diff before and after the rehearsal is byte-identical (MG7 deliverable changes are pre-existing)");
verify("head-unchanged-at-end", gitOut(["rev-parse", "HEAD"]) === headAtStart, { headAtStart, headEnd: gitOut(["rev-parse", "HEAD"]) });
verify("launchers-exited-cleanly", [S1, S2, S3].every(s => s.exit && s.exit.code === 0 && !s.exit.signal),
  [S1, S2, S3].map(s => ({ label: s.label, exit: s.exit, stderr: (s.stderrTail || "").slice(-400) })));
report.peerHeads = { before: peerHeadsBefore, after: peerHeadsAfter };
report.stateInvariants = {
  workspaceSha: canon(stateAfterInstall.workspace), journalSha: journalOnly(stateAfterInstall.workspace),
  pinsSha: canon(stateAfterInstall.pins),
  afterBaseline: { workspace: canon(stateAfterBaseline.workspace), journal: journalOnly(stateAfterBaseline.workspace), pins: canon(stateAfterBaseline.pins) },
  afterUpgrade: { workspace: canon(stateAfterUpgrade.workspace), journal: journalOnly(stateAfterUpgrade.workspace), pins: canon(stateAfterUpgrade.pins) },
};

report.status = report.assertions.every(a => a.pass) ? "pass" : "fail";
const json = JSON.stringify(report, null, 2) + "\n";
await writeFile(path.join(base, "mg7-rehearsal-report.json"), json);
console.log(json);
if (report.status !== "pass") process.exitCode = 1;
