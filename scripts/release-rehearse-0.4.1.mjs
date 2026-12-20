#!/usr/bin/env node
// Immediate upgrade/rollback rehearsal for Unified Studio 0.4.1 (US-002, US-008).
// Builds the current 0.4.1 package and the immediate previous baseline package at
// annotated tag v0.4.0 (commit 940aeb4e3e547b87fe5d9f74502c6968b23bc158) outside
// the checkout, then installs current, rolls back to v0.4.0, and upgrades back to
// current against one workspace fixture. Workspace bytes, journal files, and the
// three served standalone pin hashes must be unchanged at every step. The v0.4.0
// baseline supports transfers, the execution host, and the validation panels; only
// release metadata and the source license changed in 0.4.1. Uses only Node built-ins, Git,
// and this repository's own scripts; no network beyond loopback launchers and no
// writes into the checkout.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { tmpdir, release } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE_TAG = "v0.4.0";
const BASELINE_COMMIT = "940aeb4e3e547b87fe5d9f74502c6968b23bc158";
const BASELINE_TREE = "43df4515a1221b2172bfc2fe566ca80affd1f5ef";
const BASELINE_VERSION = "0.4.0";
const CURRENT_VERSION = "0.4.1";
const PIN_ROUTES = [["notepad", "/notepad.html"], ["markdown", "/markdown.html"], ["notebook", "/notebook.html"]];
const PEER_REPOS = ["notepad_studio", "markdown_studio", "notebook_studio"];
const FIXTURES = {
  "docs/notes.txt": Buffer.from("0.4.1 upgrade rehearsal\nnotes line\n", "utf8"),
  "docs/sample.csv": Buffer.from("name,value\nalpha,1\n", "utf8"),
};
const TRANSFER_TARGET = "transferred/rehearsal.md";
const TRANSFER_ID = "upgrade-041-t1";

const sha256 = (b) => createHash("sha256").update(b).digest("hex");
const gitBlobOid = (b) => createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex");
const canon = (m) => JSON.stringify(Object.fromEntries(Object.entries(m).sort(([a], [b]) => (a < b ? -1 : 1))));

const argv = process.argv.slice(2);
if (argv.includes("--help")) {
  console.log("Usage: node scripts/release-rehearse-0.4.1.mjs --peer-root <absolute-dir> [--out <new-absolute-dir>] [--expect-head <sha>]");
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
if (!opts["peer-root"] || !path.isAbsolute(opts["peer-root"])) { console.error("--peer-root must be provided as an absolute directory"); process.exit(2); }
const peerRoot = path.resolve(opts["peer-root"]);
try { if (!(await stat(peerRoot)).isDirectory()) throw new Error(); } catch { console.error(`Peer root does not exist or is not a directory: ${peerRoot}`); process.exit(2); }
if (opts.out && (!path.isAbsolute(opts.out) || path.resolve(opts.out) === root || path.resolve(opts.out).startsWith(root + path.sep))) {
  console.error("--out must be a new absolute directory outside the checkout"); process.exit(2);
}

const report = {
  kind: "Unified Studio 0.4.1 immediate upgrade/rollback rehearsal",
  requirements: ["US-002", "US-008"],
  environment: { platform: process.platform, release: release(), node: process.version, peerRoot },
  suite: { root },
  baseline: { tag: BASELINE_TAG, commit: BASELINE_COMMIT, tree: BASELINE_TREE, version: BASELINE_VERSION },
  currentVersion: CURRENT_VERSION,
  gitSteps: [], steps: [], assertions: [], honestRecords: [], status: "fail",
};
function verify(name, ok, detail) {
  report.assertions.push({ name, pass: Boolean(ok), detail });
  if (!ok) report.limitations = (report.limitations || []).concat([{ name, detail }]);
}

const gitOut = (args, cwd = root) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
function gitStep(desc, fn) {
  const before = gitOut(["rev-parse", "HEAD"]);
  const statusBefore = gitOut(["status", "--porcelain"]);
  const result = fn();
  const after = gitOut(["rev-parse", "HEAD"]);
  const statusAfter = gitOut(["status", "--porcelain"]);
  if (before !== after) throw new Error(`git step "${desc}" moved the checkout HEAD: ${before} -> ${after}`);
  if (statusBefore !== statusAfter) throw new Error(`git step "${desc}" changed the checkout status`);
  report.gitSteps.push({ desc, head: after, statusUnchanged: true });
  return result;
}
const headAtStart = gitStep("read identity", () => gitOut(["rev-parse", "HEAD"]));
const treeAtStart = gitStep("read tree", () => gitOut(["rev-parse", "HEAD^{tree}"]));
if (opts["expect-head"] && headAtStart !== opts["expect-head"]) {
  throw new Error(`checkout HEAD ${headAtStart} does not equal --expect-head ${opts["expect-head"]}`);
}
report.suite.revision = headAtStart;
report.suite.tree = treeAtStart;
const initialStatus = gitOut(["status", "--porcelain"]).split(/\r?\n/).filter(Boolean);
report.suite.worktreeStatus = initialStatus;
const initialTrackedDiff = gitOut(["diff", "HEAD"]);
const requestedOut = opts.out ? path.resolve(opts.out) : null;
let base;
if (requestedOut) {
  try {
    await mkdir(requestedOut);
  } catch (error) {
    if (error.code === "EEXIST") { console.error(`--out must be a new directory that does not already exist: ${requestedOut}`); process.exit(2); }
    console.error(`Cannot create --out destination ${requestedOut}: ${error.message}`); process.exit(2);
  }
  base = requestedOut;
} else {
  base = await mkdtemp(path.join(tmpdir(), "release-rehearse-041-"));
}

// ---------------------------------------------------------------- utilities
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
const journalOnly = (files) => (files ? canon(Object.fromEntries(Object.entries(files).filter(([rel]) => rel.startsWith(".studio-state/")))) : "null");
const wsRecord = (rel) => ({ schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace", relativePath: rel });
function docRecord(rel, bytes, id) {
  return {
    schemaVersion: 1, kind: "document", id, revision: 1, dirty: false,
    format: path.extname(rel).slice(1).toLowerCase() || "txt", language: "text",
    source: { kind: "text", text: bytes.toString("utf8"), encoding: "utf-8", lineEndings: "lf" },
  };
}
const transferRecord = (bytes) => ({
  workspace: wsRecord(TRANSFER_TARGET),
  transfer: {
    schemaVersion: 1, kind: "transfer", transferId: TRANSFER_ID,
    sourceApp: "notepad", targetApp: "markdown", document: docRecord(TRANSFER_TARGET, bytes, "upgrade-041-document"), status: "pending",
  },
});

async function launcherSession(label, dir, ws, body) {
  const child = spawn(process.execPath, [path.join(dir, "launcher", "main.ts"), "--peer-root", peerRoot, "--workspace", ws, "--close-on-stdin-end"], {
    cwd: dir, stdio: ["pipe", "pipe", "pipe"], windowsHide: true,
  });
  const lines = createInterface({ input: child.stdout });
  let stderr = "";
  child.stderr.on("data", (b) => { if (stderr.length < 8000) stderr += b.toString(); });
  const closed = new Promise((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
  let session = null;
  try {
    const first = await Promise.race([
      new Promise((resolve, reject) => { lines.once("line", resolve); child.once("error", reject); }),
      delay(30000).then(() => { throw new Error(`${label}: launcher readiness timeout; stderr: ${stderr}`); }),
      closed.then((x) => { throw new Error(`${label}: launcher exited before readiness ${JSON.stringify(x)}; stderr: ${stderr}`); }),
    ]);
    const ready = JSON.parse(first);
    const sess = await fetch(`${ready.origin}/session.json`).then((r) => r.json());
    session = {
      label, installDir: dir, readiness: { origin: ready.origin, peerOrigin: ready.peerOrigin },
      sessionFields: Object.keys(sess).sort(), token: sess.sessionToken,
      execOrigin: typeof sess.execOrigin === "string" ? sess.execOrigin : null,
    };
    session.api = {
      post: async (route, payload) => {
        const response = await fetch(ready.origin + route, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: ready.origin, "X-Studio-Session": session.token },
          body: JSON.stringify(payload),
        });
        let parsed = null;
        try { parsed = await response.json(); } catch { /* non-JSON error body */ }
        return { status: response.status, body: parsed };
      },
      get: async (url) => {
        const response = await fetch(url);
        return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()) };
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
async function readFileThroughService(session, rel, expected) {
  const read = await session.api.post("/api/v1/read", wsRecord(rel));
  const text = read.body && read.body.source && read.body.source.text;
  const bytes = Buffer.from(text ?? "", "utf8");
  return { readStatus: read.status, readMatches: bytes.equals(expected), bytes: bytes.length, sha256: sha256(bytes) };
}
async function validationPanels(session) {
  const csv = await session.api.get(session.readiness.peerOrigin + "/csv.html");
  const structured = await session.api.get(session.readiness.peerOrigin + "/structured.html");
  const csvText = csv.bytes.toString("utf8");
  const structuredText = structured.bytes.toString("utf8");
  return {
    csvStatus: csv.status, structuredStatus: structured.status,
    hasCsvValidate: csvText.includes('id="csv-validate"') && csvText.includes('id="csv-validation"'),
    hasStructuredValidate: structuredText.includes('id="st-validate"') && structuredText.includes('id="st-validation"'),
    hasStructuredXsd: structuredText.includes('id="st-validate-xsd"') && structuredText.includes('id="st-xsd-validation"'),
  };
}

// ---------------------------------------------------------------- builds
const currentPkg = path.join(base, "package-current");
const baselineRepo = path.join(base, "baseline-repo");
const baselinePkg = path.join(base, "package-baseline");
const workspace = path.join(base, "workspace");
report.artifacts = { base, currentPkg, baselineRepo, baselinePkg, workspace };

gitStep("verify v0.4.0 baseline tag identity", () => {
  const type = gitOut(["cat-file", "-t", `refs/tags/${BASELINE_TAG}`]);
  const commit = gitOut(["rev-parse", `${BASELINE_TAG}^{commit}`]);
  const tree = gitOut(["rev-parse", `${BASELINE_TAG}^{tree}`]);
  const version = gitOut(["show", `${commit}:VERSION`]);
  if (type !== "tag" || commit !== BASELINE_COMMIT || tree !== BASELINE_TREE || version !== BASELINE_VERSION) {
    throw new Error(`v0.4.0 baseline mismatch: ${JSON.stringify({ type, commit, tree, version })}`);
  }
  return { type, commit, tree };
});
const clone = spawnSyncGit(["clone", "--quiet", "--no-checkout", "--config", "core.autocrlf=false", root, baselineRepo]);
if (clone.status !== 0) throw new Error(`baseline clone failed: ${clone.stderr}`);
let checkout = spawnSyncGit(["-C", baselineRepo, "config", "core.autocrlf", "false"]);
if (checkout.status !== 0) throw new Error(`baseline config failed: ${checkout.stderr}`);
checkout = spawnSyncGit(["-C", baselineRepo, "checkout", "--quiet", "--detach", BASELINE_COMMIT]);
if (checkout.status !== 0) throw new Error(`baseline checkout failed: ${checkout.stderr}`);
if (gitOut(["rev-parse", "HEAD"], baselineRepo) !== BASELINE_COMMIT || gitOut(["rev-parse", "HEAD^{tree}"], baselineRepo) !== BASELINE_TREE) {
  throw new Error("baseline clone did not check out v0.4.0 commit/tree");
}
function spawnSyncGit(args) {
  try { return { status: 0, stdout: execFileSync("git", args, { cwd: root, encoding: "utf8" }) }; }
  catch (error) { return { status: typeof error.status === "number" ? error.status : 1, stdout: "", stderr: String((error.stderr || error.message || error)).slice(-800) }; }
}
const build = (scriptRoot, pkgDir, label) => {
  const r = spawnSyncNode(path.join(scriptRoot, "scripts", "package-mg3.mjs"), [pkgDir], scriptRoot);
  if (r.status !== 0) throw new Error(`${label} package build failed: ${(r.stderr || r.stdout).slice(-700)}`);
};
function spawnSyncNode(script, args, cwd) {
  try { return { status: 0, stdout: execFileSync(process.execPath, [script, ...args], { cwd, encoding: "utf8", timeout: 180000 }), stderr: "" }; }
  catch (error) { return { status: typeof error.status === "number" ? error.status : 1, stdout: String(error.stdout || ""), stderr: String(error.stderr || error.message || error).slice(-1200) }; }
}
build(root, currentPkg, "current");
build(baselineRepo, baselinePkg, "v0.4.0 baseline");
const currentManifest = JSON.parse(await readFile(path.join(currentPkg, "release-manifest.json"), "utf8"));
const baselineManifest = JSON.parse(await readFile(path.join(baselinePkg, "release-manifest.json"), "utf8"));
report.packages = {
  current: { version: currentManifest.version, suite: currentManifest.suite, inputsVerifiedAgainst: currentManifest.inputsVerifiedAgainst, files: Object.keys(currentManifest.files || {}).length, manifestSha256: sha256(await readFile(path.join(currentPkg, "release-manifest.json"))) },
  baseline: { version: baselineManifest.version, suite: baselineManifest.suite, inputsVerifiedAgainst: baselineManifest.inputsVerifiedAgainst, files: Object.keys(baselineManifest.files || {}).length, manifestSha256: sha256(await readFile(path.join(baselinePkg, "release-manifest.json"))) },
};
verify("current-package-version-and-identity", currentManifest.version === CURRENT_VERSION && currentManifest.suite?.revision === headAtStart && currentManifest.suite?.tree === treeAtStart, report.packages.current);
verify("baseline-package-version-and-identity", baselineManifest.version === BASELINE_VERSION && baselineManifest.suite?.revision === BASELINE_COMMIT && baselineManifest.suite?.tree === BASELINE_TREE, report.packages.baseline);
report.honestRecords.push({
  topic: "baseline-feature-parity",
  record: "The v0.4.0 baseline package supports durable transfers, the execution host, and the csv-validate/st-validate/st-validate-xsd validation panels; 0.4.1 changes release metadata and the source license without product behavior changes.",
});

// ---------------------------------------------------------------- workspace fixture
await mkdir(path.join(workspace, "docs"), { recursive: true });
await mkdir(path.join(workspace, "transferred"), { recursive: true });
for (const [rel, bytes] of Object.entries(FIXTURES)) await writeFile(path.join(workspace, ...rel.split("/")), bytes);
const preInstall = await hashTree(workspace);
report.steps.push({ step: "fixture", workspaceFiles: Object.keys(preInstall).sort(), journalPresentBeforeInstall: Boolean(preInstall && Object.keys(preInstall).some((p) => p.startsWith(".studio-state/"))) });
const peerHeads = async () => Object.fromEntries(PEER_REPOS.map((r) => [r, gitOut(["-C", path.join(peerRoot, r), "rev-parse", "HEAD"])]));
const peerHeadsBefore = await peerHeads();

// ---------------------------------------------------------------- S1 install current
const S1 = await launcherSession("install-current", currentPkg, workspace, async (session) => {
  const pinsBefore = await servedPins(session);
  const reads = {};
  for (const rel of ["docs/notes.txt", "docs/sample.csv"]) reads[rel] = await readFileThroughService(session, rel, FIXTURES[rel]);
  const transfer = await session.api.post("/api/v1/transfer", transferRecord(FIXTURES["docs/notes.txt"]));
  const targetBytes = await readFile(path.join(workspace, ...TRANSFER_TARGET.split("/"))).catch(() => null);
  const panels = await validationPanels(session);
  const pinsAfter = await servedPins(session);
  return {
    reads, panels, pinsBefore, pinsAfter,
    observations: {
      transferStatus: transfer.status, transferState: transfer.body && transfer.body.transfer && transfer.body.transfer.status,
      receipt: transfer.body && transfer.body.transfer && transfer.body.transfer.receipt,
      targetBytesMatch: Boolean(targetBytes) && targetBytes.equals(FIXTURES["docs/notes.txt"]),
    },
  };
});
report.steps.push({
  step: "install-current", sessionFields: S1.sessionFields, observations: S1.result.observations,
  panels: S1.result.panels, reads: S1.result.reads, exit: S1.exit,
});
verify("install-reads-fixtures", Object.values(S1.result.reads).every((r) => r.readStatus === 200 && r.readMatches), S1.result.reads);
verify("install-transfer-committed", S1.result.observations.transferStatus === 200 && S1.result.observations.transferState === "committed" && S1.result.observations.targetBytesMatch === true && Boolean(S1.result.observations.receipt), S1.result.observations);
verify("current-serves-validation-panels", S1.result.panels.csvStatus === 200 && S1.result.panels.structuredStatus === 200 && S1.result.panels.hasCsvValidate && S1.result.panels.hasStructuredValidate && S1.result.panels.hasStructuredXsd, S1.result.panels);
verify("install-pins-match-before-after", canon(S1.result.pinsBefore) === canon(S1.result.pinsAfter), { before: S1.result.pinsBefore, after: S1.result.pinsAfter });
verify("install-launcher-exited-cleanly", S1.exit && S1.exit.code === 0 && !S1.exit.signal, S1.exit);
const installReceipt = S1.result.observations.receipt;
const stateAfterInstall = { workspace: await hashTree(workspace), pins: S1.result.pinsAfter };
verify("install-created-journal", journalOnly(stateAfterInstall.workspace) !== journalOnly(preInstall) && journalOnly(stateAfterInstall.workspace).includes(`.studio-state/transfers/${TRANSFER_ID}.json`), { before: journalOnly(preInstall), after: journalOnly(stateAfterInstall.workspace) });

// ---------------------------------------------------------------- S2 rollback to v0.4.0 baseline
const S2 = await launcherSession("rollback-v0.4.0", baselinePkg, workspace, async (session) => {
  const pinsBefore = await servedPins(session);
  const reads = {};
  for (const [rel, bytes] of [["docs/notes.txt", FIXTURES["docs/notes.txt"]], ["docs/sample.csv", FIXTURES["docs/sample.csv"]], [TRANSFER_TARGET, FIXTURES["docs/notes.txt"]]]) {
    reads[rel] = await readFileThroughService(session, rel, bytes);
  }
  const panels = await validationPanels(session);
  const replay = await session.api.post("/api/v1/transfer", transferRecord(FIXTURES["docs/notes.txt"]));
  const pinsAfter = await servedPins(session);
  return {
    reads, panels, pinsBefore, pinsAfter,
    observations: { replayStatus: replay.status, replayState: replay.body && replay.body.transfer && replay.body.transfer.status,
      replayReceiptIdentical: JSON.stringify(replay.body && replay.body.transfer && replay.body.transfer.receipt) === JSON.stringify(installReceipt) },
  };
});
report.steps.push({
  step: "rollback-v0.4.0", sessionFields: S2.sessionFields, reads: S2.result.reads, panels: S2.result.panels,
  observations: S2.result.observations, exit: S2.exit,
});
verify("rollback-reads-workspace-and-transfer-target", Object.values(S2.result.reads).every((r) => r.readStatus === 200 && r.readMatches), S2.result.reads);
verify("baseline-serves-validation-panels", S2.result.panels.csvStatus === 200 && S2.result.panels.structuredStatus === 200 && S2.result.panels.hasCsvValidate && S2.result.panels.hasStructuredValidate && S2.result.panels.hasStructuredXsd, S2.result.panels);
verify("rollback-transfer-replay-idempotent", S2.result.observations.replayStatus === 200 && S2.result.observations.replayState === "committed" && S2.result.observations.replayReceiptIdentical === true, S2.result.observations);
verify("rollback-pins-match-before-after", canon(S2.result.pinsBefore) === canon(S2.result.pinsAfter), { before: S2.result.pinsBefore, after: S2.result.pinsAfter });
verify("rollback-launcher-exited-cleanly", S2.exit && S2.exit.code === 0 && !S2.exit.signal, S2.exit);
const stateAfterBaseline = { workspace: await hashTree(workspace), pins: S2.result.pinsAfter };
verify("rollback-left-workspace-unchanged", canon(stateAfterBaseline.workspace) === canon(stateAfterInstall.workspace), { install: canon(stateAfterInstall.workspace), baseline: canon(stateAfterBaseline.workspace) });
verify("rollback-left-journal-unchanged", journalOnly(stateAfterBaseline.workspace) === journalOnly(stateAfterInstall.workspace), { install: journalOnly(stateAfterInstall.workspace), baseline: journalOnly(stateAfterBaseline.workspace) });
verify("rollback-left-pins-unchanged", canon(stateAfterBaseline.pins) === canon(stateAfterInstall.pins), { install: stateAfterInstall.pins, baseline: stateAfterBaseline.pins });

// ---------------------------------------------------------------- S3 upgrade back to current
const S3 = await launcherSession("upgrade-current", currentPkg, workspace, async (session) => {
  const pinsBefore = await servedPins(session);
  const reads = {};
  for (const [rel, bytes] of [["docs/notes.txt", FIXTURES["docs/notes.txt"]], ["docs/sample.csv", FIXTURES["docs/sample.csv"]], [TRANSFER_TARGET, FIXTURES["docs/notes.txt"]]]) {
    reads[rel] = await readFileThroughService(session, rel, bytes);
  }
  const panels = await validationPanels(session);
  const replay = await session.api.post("/api/v1/transfer", transferRecord(FIXTURES["docs/notes.txt"]));
  const pinsAfter = await servedPins(session);
  return {
    reads, panels, pinsBefore, pinsAfter,
    observations: { replayStatus: replay.status, replayState: replay.body && replay.body.transfer && replay.body.transfer.status,
      replayReceiptIdentical: JSON.stringify(replay.body && replay.body.transfer && replay.body.transfer.receipt) === JSON.stringify(installReceipt) },
  };
});
report.steps.push({
  step: "upgrade-current", sessionFields: S3.sessionFields, reads: S3.result.reads, panels: S3.result.panels,
  observations: S3.result.observations, exit: S3.exit,
});
verify("upgrade-reads-workspace-and-transfer-target", Object.values(S3.result.reads).every((r) => r.readStatus === 200 && r.readMatches), S3.result.reads);
verify("upgrade-serves-validation-panels-again", S3.result.panels.hasCsvValidate && S3.result.panels.hasStructuredValidate && S3.result.panels.hasStructuredXsd, S3.result.panels);
verify("upgrade-transfer-replay-idempotent", S3.result.observations.replayStatus === 200 && S3.result.observations.replayState === "committed" && S3.result.observations.replayReceiptIdentical === true, S3.result.observations);
verify("upgrade-pins-match-before-after", canon(S3.result.pinsBefore) === canon(S3.result.pinsAfter), { before: S3.result.pinsBefore, after: S3.result.pinsAfter });
verify("upgrade-launcher-exited-cleanly", S3.exit && S3.exit.code === 0 && !S3.exit.signal, S3.exit);
const stateAfterUpgrade = { workspace: await hashTree(workspace), pins: S3.result.pinsAfter };
verify("upgrade-left-workspace-unchanged", canon(stateAfterUpgrade.workspace) === canon(stateAfterInstall.workspace), { install: canon(stateAfterInstall.workspace), upgrade: canon(stateAfterUpgrade.workspace) });
verify("upgrade-left-journal-unchanged", journalOnly(stateAfterUpgrade.workspace) === journalOnly(stateAfterInstall.workspace), { install: journalOnly(stateAfterInstall.workspace), upgrade: journalOnly(stateAfterUpgrade.workspace) });
verify("upgrade-left-pins-unchanged", canon(stateAfterUpgrade.pins) === canon(stateAfterInstall.pins), { install: stateAfterInstall.pins, upgrade: stateAfterUpgrade.pins });
verify("pins-match-current-manifest", PIN_ROUTES.every(([app, route]) => {
  const recorded = currentManifest.peers[app];
  const served = stateAfterInstall.pins[route];
  return served.blob === recorded.blob && served.bytes === recorded.bytes && (!recorded.sha256 || served.sha256 === recorded.sha256);
}), PIN_ROUTES.map(([app, route]) => ({ app, served: stateAfterInstall.pins[route], recorded: currentManifest.peers[app] })));

// ---------------------------------------------------------------- final identity
const peerHeadsAfter = await peerHeads();
verify("peers-untouched", JSON.stringify(peerHeadsBefore) === JSON.stringify(peerHeadsAfter), { peerHeadsBefore, peerHeadsAfter });
verify("checkout-untouched", JSON.stringify(initialStatus) === JSON.stringify(gitOut(["status", "--porcelain"]).split(/\r?\n/).filter(Boolean)), { initialStatus });
verify("no-tracked-file-modified-by-rehearsal", gitOut(["diff", "HEAD"]) === initialTrackedDiff, "tracked diff byte-identical before/after");
verify("head-unchanged-at-end", gitOut(["rev-parse", "HEAD"]) === headAtStart, { headAtStart, headEnd: gitOut(["rev-parse", "HEAD"]) });
report.peerHeads = { before: peerHeadsBefore, after: peerHeadsAfter };
report.stateInvariants = {
  workspaceSha: canon(stateAfterInstall.workspace), journalSha: journalOnly(stateAfterInstall.workspace), pinsSha: canon(stateAfterInstall.pins),
  afterBaseline: { workspace: canon(stateAfterBaseline.workspace), journal: journalOnly(stateAfterBaseline.workspace), pins: canon(stateAfterBaseline.pins) },
  afterUpgrade: { workspace: canon(stateAfterUpgrade.workspace), journal: journalOnly(stateAfterUpgrade.workspace), pins: canon(stateAfterUpgrade.pins) },
};
report.status = report.assertions.every((a) => a.pass) ? "pass" : "fail";
const reportPath = path.join(base, "release-rehearse-0.4.1-report.json");
const json = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, json);
console.log(json);
if (report.status !== "pass") process.exitCode = 1;
