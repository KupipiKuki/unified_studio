#!/usr/bin/env node
// MG7 pin verification (US-002, US-008). Standalone, read-only pre-launch check:
// `node scripts/verify-pins.mjs --peer-root <absolute-dir>` reads the three
// adapters/<app>/workbench-derivation.json manifests and, for each peer, reads
// the app file from the repository's `main` branch (`origin/main`, falling back
// to `main`) and verifies that `git show <mainRef>:<sourceFile>` reproduces the
// recorded sourceBlob (git blob OID), sourceBytes (raw blob length), and
// sourceSha256 when the manifest records one. It also proves provenance: the
// recorded sourceCommits.launcherPin must be reachable from that main ref. No
// exact branch or commit checkout is required; a plain clone of main is enough.
// Prints one JSON line per peer and a final summary line; exits 0 only when all
// three peers match, non-zero otherwise with the exact expected/observed
// mismatch recorded per field. Requires no workspace, starts no listener, and
// writes nothing.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const suiteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APPS = ["notepad", "markdown", "notebook"];
const USAGE = "Usage: node scripts/verify-pins.mjs --peer-root <absolute-directory>";

const argv = process.argv.slice(2);
if (argv.includes("--help")) { console.log(USAGE); process.exit(0); }
let peerRootArg;
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i];
  if (a === "--peer-root") {
    if (peerRootArg !== undefined) { console.error(`Duplicate --peer-root. ${USAGE}`); process.exit(2); }
    peerRootArg = argv[i + 1];
    if (peerRootArg === undefined || peerRootArg.startsWith("--")) {
      console.error(`--peer-root requires a directory argument. ${USAGE}`);
      process.exit(2);
    }
    i += 1;
    continue;
  }
  console.error(`Unexpected argument: ${a}. ${USAGE}`);
  process.exit(2);
}
if (peerRootArg === undefined) { console.error(`Missing --peer-root. ${USAGE}`); process.exit(2); }
if (!path.isAbsolute(peerRootArg)) {
  console.error(`Peer root must be an absolute directory, got: ${peerRootArg}`);
  process.exit(2);
}
const peerRoot = path.resolve(peerRootArg);
let rootInfo;
try { rootInfo = statSync(peerRoot); }
catch { console.error(`Peer root does not exist: ${peerRoot}`); process.exit(2); }
if (!rootInfo.isDirectory()) { console.error(`Peer root is not a directory: ${peerRoot}`); process.exit(2); }

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const gitBlobOid = bytes => createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
function git(args, encoding) {
  return execFileSync("git", args, { encoding, maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
}

let suiteRevision = null;
try { suiteRevision = git(["-C", suiteRoot, "rev-parse", "HEAD"], "utf8").trim(); } catch { /* not a git checkout */ }

const records = [];
let matched = 0;
for (const app of APPS) {
  const record = { kind: "verify-pins/peer", app, peerRoot, status: "mismatch", mismatches: [] };
  const add = (field, expected, observed) => record.mismatches.push({ field, expected, observed });
  try {
    const manifestPath = path.join(suiteRoot, "adapters", app, "workbench-derivation.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    Object.assign(record, {
      sourceRepo: manifest.sourceRepo, sourceFile: manifest.sourceFile,
      expectedCommit: manifest.sourceCommits.launcherPin, expectedBlob: manifest.sourceBlob,
      expectedBytes: manifest.sourceBytes,
      expectedSha256: typeof manifest.sourceSha256 === "string" ? manifest.sourceSha256 : null,
    });
    const repoDir = path.join(peerRoot, manifest.sourceRepo);
    let repoOk = false;
    try { repoOk = statSync(repoDir).isDirectory(); } catch { /* missing */ }
    if (!repoOk) {
      add("repo", `existing git repository at ${repoDir}`, "missing or not a directory");
    } else {
      let mainRef = null;
      for (const candidate of ["origin/main", "main"]) {
        try { git(["-C", repoDir, "rev-parse", "--verify", candidate], "utf8"); mainRef = candidate; break; }
        catch { /* try the next main ref */ }
      }
      record.mainRef = mainRef;
      if (!mainRef) add("main", "a resolvable origin/main or main ref", "missing");
      let head = null;
      if (mainRef) {
        try { head = git(["-C", repoDir, "rev-parse", mainRef], "utf8").trim(); }
        catch (error) { head = `error: ${String(error.message).trim().slice(0, 160)}`; }
      }
      record.observedHead = head;
      let reachable = false;
      if (mainRef) {
        try { git(["-C", repoDir, "merge-base", "--is-ancestor", record.expectedCommit, mainRef], "utf8"); reachable = true; }
        catch { reachable = false; }
      }
      if (mainRef && !reachable) {
        add("launcherPin", `${record.expectedCommit} reachable from ${mainRef}`, "not reachable from main history");
      }
      let bytes = null;
      if (mainRef) {
        try { bytes = git(["-C", repoDir, "show", `${mainRef}:${record.sourceFile}`]); }
        catch (error) {
          const message = String(error.message).trim().split("\n").slice(0, 2).join(" ").slice(0, 200);
          add("blob", `${record.expectedBlob} at ${mainRef}:${record.sourceFile}`, `git show failed: ${message}`);
        }
      }
      if (bytes) {
        record.observedBlob = gitBlobOid(bytes);
        record.observedBytes = bytes.length;
        record.observedSha256 = sha256(bytes);
        if (record.observedBlob !== record.expectedBlob) add("blob", record.expectedBlob, record.observedBlob);
        if (record.observedBytes !== record.expectedBytes) add("bytes", record.expectedBytes, record.observedBytes);
        if (record.expectedSha256 && record.observedSha256 !== record.expectedSha256) {
          add("sha256", record.expectedSha256, record.observedSha256);
        }
      }
    }
  } catch (error) {
    add("manifest", "readable adapters/<app>/workbench-derivation.json", `error: ${String(error.message).slice(0, 200)}`);
  }
  record.status = record.mismatches.length === 0 ? "match" : "mismatch";
  if (record.status === "match") matched += 1;
  records.push(record);
  console.log(JSON.stringify(record));
}

const passed = matched === APPS.length;
const summary = {
  kind: "verify-pins/summary", peerRoot, suiteRevision,
  peers: APPS.length, matched, status: passed ? "pass" : "fail",
  mismatches: records.flatMap(r => r.mismatches.map(m => ({ app: r.app, ...m }))),
};
console.log(JSON.stringify(summary));
if (!passed) {
  for (const r of records.filter(x => x.status !== "match")) {
    for (const m of r.mismatches) {
      console.error(`FAIL ${r.app} ${m.field}: expected ${JSON.stringify(m.expected)}, observed ${JSON.stringify(m.observed)}`);
    }
  }
}
process.exitCode = passed ? 0 : 1;
