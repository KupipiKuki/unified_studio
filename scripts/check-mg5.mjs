#!/usr/bin/env node
// Independent MG5 durable-transfer verification. All evidence goes to the
// caller-supplied directory; browser rows are never inferred from source scans.
// Authored by the Architect after the secondary coder delivered a skeleton for
// the second time. Independence from the implementer is preserved: the Architect
// did not implement the MG5 product. QA and audit review the same frozen revision.
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, readFile, readdir, rm, writeFile, stat } from "node:fs/promises";
import { tmpdir, release } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "node:http";

const { values: opt, positionals } = parseArgs({ options: {
  "peer-root": { type: "string" }, browser: { type: "boolean" },
  "playwright-module": { type: "string" }, "expect-head": { type: "string" },
}, allowPositionals: true, strict: true });
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = positionals[0] && path.resolve(positionals[0]);
if (positionals.length !== 1 || !path.isAbsolute(positionals[0]) || !opt["peer-root"] ||
    !path.isAbsolute(opt["peer-root"]) || !out || out === root || out.startsWith(root + path.sep)) {
  console.error("Usage: node scripts/check-mg5.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser] [--playwright-module <path>]");
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const sha = b => createHash("sha256").update(b).digest("hex");
const gitBlob = b => createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex");
const git = (args, cwd = root) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const BATTERY = "scripts/check-mg5.mjs";
const RESERVED = ".studio-state";
const ACCEPTED_MG4 = "b256d75ecf2001a9c51ce68ead5063b6d4847c34";
let regRetained = [];
const report = {
  kind: "MG5 independent verification battery",
  candidate: { root, head: git(["rev-parse", "HEAD"]), tree: git(["rev-parse", "HEAD^{tree}"]) },
  requirements: ["US-001", "US-003", "US-004", "US-008"],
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
  catch (e) { row(id, name, req, "fail", { reason: String(e.stack || e).slice(0, 2000) }); }
}
const file = p => readFile(path.join(root, p));
const sleep = ms => delay(ms);

const W = {
  notepad: { prefix: "wb" },
  markdown: { prefix: "md" },
  notebook: { prefix: "nb" },
};
const NB_ENVELOPE = (name, marker) => Buffer.from(JSON.stringify({
  format: "notebook-studio", formatVersion: 1, id: `nb_${name.replace(/\W/g, "_")}`, name,
  cells: [{ id: "cell_1", type: "code", language: "python", content: marker, executionCount: null }],
}, null, 2), "utf8");

async function start(ws, extraEnv = {}) {
  const args = [path.join(root, "launcher/main.ts"), "--peer-root", peerRoot, "--close-on-stdin-end"];
  if (ws) args.push("--workspace", ws);
  const child = spawn(process.execPath, args, { cwd: root, stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, ...extraEnv }, windowsHide: true });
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
  const stop = async () => {
    try { child.stdin.end(); } catch {}
    await Promise.race([closed, delay(5000)]);
    try { child.kill(); } catch {}
  };
  return { ...app, token: session.sessionToken, child, closed, stop, stderr: () => stderr };
}
function workspaceRecord(relativePath) {
  return { schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace", relativePath };
}
function documentRecord(bytes, format = "txt", language = "text") {
  return { schemaVersion: 1, kind: "document", id: "mg5-document", revision: 1, dirty: false,
    format, language, source: { kind: "text", text: bytes.toString("utf8"), encoding: "utf-8", lineEndings: "lf" } };
}
function transferBody(transferId, target, bytes, extra = {}) {
  return {
    workspace: workspaceRecord(target),
    transfer: { schemaVersion: 1, kind: "transfer", transferId,
      sourceApp: extra.sourceApp || "notepad", targetApp: extra.targetApp || "markdown",
      document: documentRecord(bytes, extra.format || "txt", extra.language || "text"), status: "pending" },
  };
}
async function post(app, route, body, { token, origin } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token !== null) headers["X-Studio-Session"] = token ?? app.token;
  if (origin !== null) headers.Origin = origin ?? app.origin;
  const response = await fetch(app.origin + route, { method: "POST", headers, body: JSON.stringify(body) });
  let parsed = null;
  try { parsed = await response.json(); } catch {}
  return { status: response.status, body: parsed };
}
const transfersDir = ws => path.join(ws, RESERVED, "transfers");
async function journalRecords(ws) {
  const dir = transfersDir(ws);
  const names = (await readdir(dir).catch(() => [])).filter(n => n.endsWith(".json") && n !== "documents.json");
  const records = {};
  for (const name of names) records[name.replace(/\.json$/, "")] = JSON.parse(await readFile(path.join(dir, name), "utf8"));
  return records;
}
async function documentIndex(ws) {
  return JSON.parse(await readFile(path.join(transfersDir(ws), "documents.json"), "utf8"));
}
async function freshWorkspace(label, fixtures = {}) {
  const base = path.join(out, "ws", label);
  await rm(base, { recursive: true, force: true });
  await mkdir(path.join(base, "out"), { recursive: true });
  await mkdir(path.join(base, "pair"), { recursive: true });
  for (const [name, bytes] of Object.entries(fixtures)) {
    await mkdir(path.dirname(path.join(base, name)), { recursive: true });
    await writeFile(path.join(base, name), bytes);
  }
  return base;
}

// ---------------------------------------------------------------- identity
await run("MG5-ID-01", "Frozen identity, clean start, route and contract boundary", "US-001, US-008", async () => {
  const problems = [];
  if (opt["expect-head"] && report.candidate.head !== opt["expect-head"])
    problems.push(`expected HEAD ${opt["expect-head"]}, observed ${report.candidate.head}`);
  const dirty = git(["status", "--porcelain"]).split(/\r?\n/).filter(Boolean);
  if (dirty.length) problems.push(`worktree is not clean at verifier start: ${JSON.stringify(dirty)}`);
  const tracked = git(["ls-files", "--error-unmatch", BATTERY]);
  if (tracked !== BATTERY) problems.push(`battery file is not tracked: ${tracked}`);
  const main = (await file("launcher/main.ts")).toString();
  const transfer = (await file("launcher/transfer.ts")).toString();
  const routes = [...new Set([...`${main}\n${transfer}`.matchAll(/["'](\/api\/v1\/[^"']+)["']/g)].map(m => m[1]))].sort();
  if (JSON.stringify(routes) !== JSON.stringify(["/api/v1/read", "/api/v1/save", "/api/v1/transfer"]))
    problems.push(`API route boundary mismatch: ${JSON.stringify(routes)}`);
  if (/\/api\/v1\/(execute|run|browse|approve|list|session-reset)/.test(`${main}\n${transfer}`))
    problems.push("execution, browse, listing, or approval route found");
  if (!/export const TRANSFER_PATH\s*=\s*"\/api\/v1\/transfer"/.test(transfer))
    problems.push("transfer route constant missing");
  if (problems.length) throw Error(problems.join("; "));
  return { head: report.candidate.head, tree: report.candidate.tree, expectedHead: opt["expect-head"] || null,
    clean: true, trackedBattery: tracked, apiRoutes: routes };
});

// ---------------------------------------------------------------- journal
await run("MG5-JRN-01", "Journal layout, revision index and reserved-prefix denial", "US-001, US-003", async () => {
  const ws = await freshWorkspace("journal", { "seed.txt": Buffer.from("journal seed\n") });
  const app = await start(ws);
  try {
    const bytes = Buffer.from("journal payload\n");
    const committed = await post(app, "/api/v1/transfer", transferBody("tr-journal-1", "out/journal.md", bytes));
    if (committed.status !== 200 || committed.body?.transfer?.status !== "committed")
      throw Error(`commit failed: ${JSON.stringify(committed)}`);
    const receipt = committed.body.transfer.receipt;
    if (!/^[0-9a-f]{16}$/.test(receipt.documentId) || receipt.revision !== 1)
      throw Error(`unexpected receipt ${JSON.stringify(receipt)}`);
    const target = await readFile(path.join(ws, "out/journal.md"));
    if (!target.equals(bytes)) throw Error("committed bytes differ on disk");
    const records = await journalRecords(ws);
    const record = records["tr-journal-1"];
    if (!record || record.status !== "committed" || record.revision !== 1 ||
        record.bytesSha256 !== sha(bytes) || record.receipt?.documentId !== receipt.documentId ||
        record.relativePath !== "out/journal.md" || record.sourceApp !== "notepad" || record.targetApp !== "markdown")
      throw Error(`journal record shape mismatch: ${JSON.stringify(record)}`);
    const index = await documentIndex(ws);
    if (index["out/journal.md"]?.revision !== 1 || index["out/journal.md"]?.bytesSha256 !== sha(bytes))
      throw Error(`documents.json mismatch: ${JSON.stringify(index)}`);
    const denials = {};
    for (const guarded of [".studio-state", ".studio-state/transfers/documents.json", ".studio-state\\transfers\\documents.json"]) {
      const read = await post(app, "/api/v1/read", workspaceRecord(guarded));
      const save = await post(app, "/api/v1/save", { workspace: workspaceRecord(guarded), document: documentRecord(Buffer.from("x")) });
      const transferTry = await post(app, "/api/v1/transfer", transferBody(`tr-reserved-${sha(Buffer.from(guarded)).slice(0, 6)}`, guarded, Buffer.from("y")));
      for (const [label, result] of [["read", read], ["save", save], ["transfer", transferTry]]) {
        const denied = result.status === 403 && result.body?.code === "workspace-denied";
        const rejectedEarlier = guarded.includes("\\") && result.status === 400 && result.body?.code === "invalid-contract";
        if (!denied && !rejectedEarlier)
          throw Error(`reserved ${label} not denied: ${guarded} ${JSON.stringify(result)}`);
        denials[`${guarded}:${label}`] = result.status === 403 ? "workspace-denied" : "invalid-contract (backslash path rule)";
      }
    }
    const before = Object.keys(await journalRecords(ws)).length;
    const unapproved = await start(undefined);
    try {
      const denied = await post(unapproved, "/api/v1/transfer", transferBody("tr-unapproved", "out/x.md", Buffer.from("x")));
      if (denied.status !== 403 || denied.body?.code !== "workspace-denied")
        throw Error(`unapproved workspace transfer not denied: ${JSON.stringify(denied)}`);
    } finally { await unapproved.stop(); }
    const after = Object.keys(await journalRecords(ws)).length;
    if (after !== before) throw Error("journal changed during a denied request");
    return { receipt, journalRecord: record, index: index["out/journal.md"], denials, unapprovedDenied: 403 };
  } finally { await app.stop(); }
});

// ---------------------------------------------------------------- durability
await run("MG5-DUR-01", "Durable acknowledgment and deterministic recovery at every crash boundary", "US-003", async () => {
  const observed = {};
  for (const stage of ["before-document", "after-document", "before-receipt"]) {
    const ws = await freshWorkspace(`dur-${stage}`);
    const bytes = Buffer.from(`durable ${stage}\n`);
    const crashed = await start(ws, { STUDIO_TRANSFER_FAULT: stage });
    const pending = post(crashed, "/api/v1/transfer", transferBody(`tr-${stage}`, "out/durable.md", bytes)).catch(() => null);
    const exit = await Promise.race([crashed.closed, delay(20000).then(() => ({ timeout: true }))]);
    await pending;
    if (exit.code !== 70) throw Error(`${stage}: expected exit 70, observed ${JSON.stringify(exit)} ${crashed.stderr()}`);
    const recordBefore = (await journalRecords(ws))[`tr-${stage}`];
    if (!recordBefore || recordBefore.status !== "pending") throw Error(`${stage}: journal is not pending before recovery: ${JSON.stringify(recordBefore)}`);
    if (Object.prototype.hasOwnProperty.call(recordBefore, "receipt"))
      throw Error(`${stage}: a receipt exists before the bytes are durable: ${JSON.stringify(recordBefore.receipt)}`);
    const targetExists = await stat(path.join(ws, "out/durable.md")).then(() => true).catch(() => false);
    const indexExists = await stat(path.join(transfersDir(ws), "documents.json")).then(() => true).catch(() => false);
    const restarted = await start(ws);
    try {
      const recordAfter = (await journalRecords(ws))[`tr-${stage}`];
      if (stage === "before-document") {
        if (targetExists) throw Error("before-document crash left a document");
        if (recordAfter.status !== "failed" || recordAfter.error?.code !== "transfer-failed" || recordAfter.error?.retryable !== true)
          throw Error(`before-document recovery should fail closed: ${JSON.stringify(recordAfter)}`);
        const retry = await post(restarted, "/api/v1/transfer", transferBody(`tr-${stage}`, "out/durable.md", bytes));
        if (retry.status !== 200 || retry.body?.transfer?.status !== "committed")
          throw Error(`explicit retry did not commit: ${JSON.stringify(retry)}`);
      } else {
        if (!targetExists) throw Error(`${stage}: document bytes were not durable`);
        if (recordAfter.status !== "committed" || recordAfter.receipt?.revision !== 1)
          throw Error(`${stage}: recovery did not commit with the stored revision: ${JSON.stringify(recordAfter)}`);
        const replay = await post(restarted, "/api/v1/transfer", transferBody(`tr-${stage}`, "out/durable.md", bytes));
        if (replay.status !== 200 || replay.body?.transfer?.receipt?.revision !== 1)
          throw Error(`${stage}: replay after recovery did not return the stored receipt`);
      }
      observed[stage] = { exit: 70, targetExists, indexExists, recovered: recordAfter.status,
        receiptAtCrash: false, error: recordAfter.error || null, receipt: recordAfter.receipt || null };
    } finally { await restarted.stop(); }
  }
  // Negative control: a pending record whose recorded hash does not match the
  // target must be failed, never committed. If recovery blindly committed, this
  // assertion fails.
  const ws = await freshWorkspace("dur-negative");
  const app = await start(ws);
  try {
    const bytes = Buffer.from("negative control\n");
    const committed = await post(app, "/api/v1/transfer", transferBody("tr-negative", "out/neg.md", bytes));
    if (committed.status !== 200) throw Error("negative-control commit failed");
  } finally { await app.stop(); }
  const recordPath = path.join(transfersDir(ws), "tr-negative.json");
  const tampered = JSON.parse(await readFile(recordPath, "utf8"));
  tampered.status = "pending"; delete tampered.receipt; tampered.bytesSha256 = "0".repeat(64);
  await writeFile(recordPath, JSON.stringify(tampered, null, 2) + "\n");
  const restarted = await start(ws);
  try {
    const after = (await journalRecords(ws))["tr-negative"];
    if (after.status !== "failed" || after.error?.code !== "transfer-failed")
      throw Error(`recovery committed or ignored a hash-mismatched pending record: ${JSON.stringify(after)}`);
    if ((await readFile(path.join(ws, "out/neg.md"))).toString() !== "negative control\n") throw Error("negative control rewrote the target");
    observed.negativeControl = { tamperedHash: "0".repeat(64), recovered: after.status, error: after.error };
  } finally { await restarted.stop(); }
  const valid = await start(await freshWorkspace("dur-control"));
  try {
    const ok = await post(valid, "/api/v1/transfer", transferBody("tr-control", "out/control.md", Buffer.from("control\n")));
    if (ok.status !== 200) throw Error("hook-unset control did not commit normally");
    observed.control = { hookUnset: true, status: ok.status };
    const injection = await post(valid, "/api/v1/transfer", { ...transferBody("tr-inject", "out/inject.md", Buffer.from("x")), STUDIO_TRANSFER_FAULT: "before-receipt" });
    if (injection.status !== 400) throw Error(`request field reached the fault hook: ${JSON.stringify(injection)}`);
    observed.injection = { status: injection.status, processAlive: valid.child.exitCode === null };
    if (valid.child.exitCode !== null) throw Error("process exited after an HTTP fault injection attempt");
  } finally { await valid.stop(); }
  return observed;
});

// ---------------------------------------------------------------- idempotency
await run("MG5-DUP-01", "transferId replay returns the stored receipt and inserts nothing twice", "US-003", async () => {
  const ws = await freshWorkspace("dup");
  const app = await start(ws);
  try {
    const bytes = Buffer.from("idempotent payload\n");
    const body = transferBody("tr-dup-1", "out/dup.md", bytes);
    const first = await post(app, "/api/v1/transfer", body);
    if (first.status !== 200) throw Error(`first commit failed: ${JSON.stringify(first)}`);
    const firstBytes = await readFile(path.join(ws, "out/dup.md"));
    const firstRecord = (await journalRecords(ws))["tr-dup-1"];
    await sleep(1100);
    const replay = await post(app, "/api/v1/transfer", body);
    if (replay.status !== 200 || JSON.stringify(replay.body.transfer.receipt) !== JSON.stringify(first.body.transfer.receipt))
      throw Error(`replay did not return the stored receipt: ${JSON.stringify(replay)}`);
    const replayRecord = (await journalRecords(ws))["tr-dup-1"];
    if (JSON.stringify(replayRecord) !== JSON.stringify(firstRecord)) throw Error("replay changed the journal record");
    if (!(await readFile(path.join(ws, "out/dup.md"))).equals(firstBytes)) throw Error("replay rewrote the target bytes");
    const files = (await readdir(path.join(ws, "out"))).filter(n => n !== RESERVED).sort();
    if (JSON.stringify(files) !== JSON.stringify(["dup.md"])) throw Error(`replay created files: ${JSON.stringify(files)}`);
    const rebound = await post(app, "/api/v1/transfer", transferBody("tr-dup-1", "out/dup.md", Buffer.from("different content\n")));
    if (rebound.status !== 400 || rebound.body?.code !== "invalid-contract")
      throw Error(`reusing a committed id for different content was not rejected: ${JSON.stringify(rebound)}`);
    const conflict = await post(app, "/api/v1/transfer", transferBody("tr-dup-failed", "out/dup.md", Buffer.from("conflicting\n")));
    if (conflict.status !== 409) throw Error(`expected conflict for the failed-id probe: ${JSON.stringify(conflict)}`);
    const failedRecord = (await journalRecords(ws))["tr-dup-failed"];
    if (failedRecord.status !== "failed" || failedRecord.error?.code !== "conflict") throw Error(`failed record mismatch: ${JSON.stringify(failedRecord)}`);
    await rm(path.join(ws, "out/dup.md"));
    const retried = await post(app, "/api/v1/transfer", transferBody("tr-dup-failed", "out/dup.md", Buffer.from("conflicting\n")));
    if (retried.status !== 200 || retried.body?.transfer?.status !== "committed")
      throw Error(`explicit retry of a failed id did not commit: ${JSON.stringify(retried)}`);
    return { receipt: first.body.transfer.receipt, replayIdentical: true, reboundRejected: 400,
      failedState: failedRecord.error, retriedAfterRemoval: retried.body.transfer.receipt };
  } finally { await app.stop(); }
});

// ---------------------------------------------------------------- conflict
await run("MG5-CON-01", "Create-only conflict handling and no-op on identical bytes", "US-003, US-004", async () => {
  const ws = await freshWorkspace("con", { "out/existing.md": Buffer.from("original bytes\n") });
  const app = await start(ws);
  try {
    const conflict = await post(app, "/api/v1/transfer", transferBody("tr-con-1", "out/existing.md", Buffer.from("replacement\n")));
    if (conflict.status !== 409 || conflict.body?.code !== "conflict" || conflict.body?.retryable !== true)
      throw Error(`conflict not reported honestly: ${JSON.stringify(conflict)}`);
    if ((await readFile(path.join(ws, "out/existing.md"))).toString() !== "original bytes\n") throw Error("conflict overwrote existing bytes");
    const conflictRecord = (await journalRecords(ws))["tr-con-1"];
    if (conflictRecord.status !== "failed" || conflictRecord.error?.code !== "conflict") throw Error("conflict journal state mismatch");
    const alternate = await post(app, "/api/v1/transfer", transferBody("tr-con-2", "out/alternate.md", Buffer.from("replacement\n")));
    if (alternate.status !== 200) throw Error(`alternate path did not commit: ${JSON.stringify(alternate)}`);
    const identical = await post(app, "/api/v1/transfer", transferBody("tr-con-3", "out/existing.md", Buffer.from("original bytes\n")));
    if (identical.status !== 200) throw Error(`identical-bytes transfer did not return a receipt: ${JSON.stringify(identical)}`);
    if (identical.body.transfer.receipt.revision !== 1) throw Error(`identical bytes bumped the revision: ${JSON.stringify(identical.body.transfer.receipt)}`);
    const index = await documentIndex(ws);
    if (index["out/existing.md"].revision !== 1) throw Error("identical bytes changed the revision index");
    return { conflict: { status: 409, code: "conflict", retryable: true, existingPreserved: true },
      alternate: alternate.body.transfer.receipt, identicalNoop: identical.body.transfer.receipt };
  } finally { await app.stop(); }
});

// ---------------------------------------------------------------- boundary
await run("MG5-BND-01", "Peer-origin, Origin, session, traversal and reserved-path denials", "US-001", async () => {
  const ws = await freshWorkspace("bnd", { "seed.txt": Buffer.from("boundary seed\n") });
  const app = await start(ws);
  try {
    const peerTransfer = await fetch(`${app.peerOrigin}/api/v1/transfer`, { method: "POST",
      headers: { "Content-Type": "application/json", "X-Studio-Session": app.token, Origin: app.origin },
      body: JSON.stringify(transferBody("tr-peer", "out/peer.md", Buffer.from("peer"))) });
    if (peerTransfer.status !== 404) throw Error(`peer origin exposes the transfer route: ${peerTransfer.status}`);
    const peerSave = await fetch(`${app.peerOrigin}/api/v1/save`, { method: "POST",
      headers: { "Content-Type": "application/json", "X-Studio-Session": app.token }, body: "{}" });
    if (peerSave.status !== 404) throw Error(`peer origin exposes save: ${peerSave.status}`);
    const peerSession = await fetch(`${app.peerOrigin}/session.json`);
    if (peerSession.status !== 404) throw Error(`peer origin exposes the session token: ${peerSession.status}`);
    const peerOriginProbe = await post(app, "/api/v1/transfer", transferBody("tr-origin", "out/origin.md", Buffer.from("x")), { origin: app.peerOrigin });
    if (peerOriginProbe.status !== 403) throw Error(`suite accepted a peer Origin: ${JSON.stringify(peerOriginProbe)}`);
    const noSession = await post(app, "/api/v1/transfer", transferBody("tr-nosession", "out/nosession.md", Buffer.from("x")), { token: null });
    if (noSession.status !== 403) throw Error(`transfer accepted without a session: ${JSON.stringify(noSession)}`);
    const wrongSession = await post(app, "/api/v1/transfer", transferBody("tr-wrongsession", "out/wrong.md", Buffer.from("x")), { token: "0".repeat(64) });
    if (wrongSession.status !== 403) throw Error(`transfer accepted a wrong session: ${JSON.stringify(wrongSession)}`);
    const traversal = await post(app, "/api/v1/transfer", transferBody("tr-traversal", "../escape.md", Buffer.from("x")));
    if (traversal.status !== 403 && traversal.status !== 400) throw Error(`traversal path accepted: ${JSON.stringify(traversal)}`);
    const absolute = await post(app, "/api/v1/transfer", transferBody("tr-absolute", path.join(tmpdir(), "mg5-escape.md"), Buffer.from("x")));
    if (absolute.status !== 400 && absolute.status !== 403) throw Error(`absolute path accepted: ${JSON.stringify(absolute)}`);
    const outside = await stat(path.join(ws, "..", "escape.md")).then(() => true).catch(() => false);
    if (outside) throw Error("traversal created a file outside the workspace");
    const journal = await journalRecords(ws);
    if (Object.keys(journal).length !== 0) throw Error(`denied requests wrote journal records: ${JSON.stringify(Object.keys(journal))}`);
    const peerPage = await fetch(`${app.peerOrigin}/notepad.html`).then(r => r.text());
    if (peerPage.includes(app.token)) throw Error("session token appears in the peer page");
    const self = await post(app, "/api/v1/transfer", transferBody("tr-self", "out/self.md", Buffer.from("x"), { targetApp: "notepad" }));
    if (self.status !== 400) throw Error(`same-app transfer was not rejected: ${JSON.stringify(self)}`);
    const extra = await post(app, "/api/v1/transfer", { ...transferBody("tr-extra", "out/extra.md", Buffer.from("x")), extra: true });
    if (extra.status !== 400) throw Error(`unknown request key was accepted: ${JSON.stringify(extra)}`);
    return { peer: { transfer: 404, save: 404, session: 404 }, peerOriginRejected: 403,
      missingSession: 403, wrongSession: 403, traversal: traversal.status, absolute: absolute.status,
      outsideCreated: false, journalUntouched: true, tokenInPeerPage: false, selfTransfer: 400, extraKey: 400 };
  } finally { await app.stop(); }
});

// ---------------------------------------------------------------- legacy interop
await run("MG5-LEG-01", "Legacy interop recorded as peer-owned, not a suite fix", "US-003, US-008", async () => {
  const contracts = (await file("contracts/v1/index.ts")).toString();
  if (!contracts.includes('"legacy-receipt"') || !contracts.includes('"durable"'))
    throw Error("capability contract no longer defines legacy-receipt and durable acknowledgment levels");
  const cross = (await file("docs/handoffs/cross-studio.md")).toString();
  const owners = {};
  for (const id of ["XS-01", "XS-02", "XS-03"]) {
    if (!cross.includes(id)) throw Error(`${id} missing from the cross-studio handoff`);
    const line = cross.split(/\r?\n/).find(l => l.includes(`| ${id} |`));
    if (!line) throw Error(`${id} row missing`);
    owners[id] = line.split("|")[2].trim();
  }
  const main = (await file("launcher/main.ts")).toString();
  const transfer = (await file("launcher/transfer.ts")).toString();
  if (/capability/i.test(`${main}\n${transfer}`)) throw Error("suite unexpectedly exposes a capability surface");
  return { acknowledgment: { pinnedBus: "legacy-receipt", suiteJournal: "durable" },
    suiteCapabilityRoute: "none (no capability route exists; recorded honestly)",
    findings: owners, suiteFixClaim: false };
});

// ---------------------------------------------------------------- regressions
if (opt.browser && opt["playwright-module"]) await run("MG5-REG-01", "Accepted MG3, MG4-Notepad, MG4-Markdown and MG4-Notebook regressions unchanged", "US-008", async () => {
  // The accepted Notebook battery already runs the Notepad, MG3, and Markdown
  // batteries inside its own clean snapshot (NBB-REG-01), so one fresh nested
  // chain proves all four accepted counts without four redundant browser runs.
  const runOnce = async label => {
    const attemptDir = path.join(out, "reg", `check-mg4-notebook-${label}`);
    await rm(attemptDir, { recursive: true, force: true }); await mkdir(attemptDir, { recursive: true });
    const result = spawn(process.execPath, [path.join(root, "scripts", "check-mg4-notebook.mjs"), attemptDir,
      "--peer-root", peerRoot, "--browser", "--playwright-module", path.resolve(opt["playwright-module"])], { cwd: root });
    let stderr = "";
    result.stderr.on("data", b => { if (stderr.length < 4000) stderr += b.toString(); });
    const exit = await new Promise(resolve => result.once("close", code => resolve(code)));
    const read = async name => JSON.parse(await readFile(path.join(attemptDir, name), "utf8"));
    return { label, dir: attemptDir, exit, stderr, notebook: await read("mg4-notebook-report.json"),
      notepad: await read(path.join("reg-notepad", "mg4-report.json")),
      mg3: await read(path.join("reg-mg3", "mg3-report.json")),
      markdown: await read(path.join("reg-markdown", "mg4-markdown-report.json")) };
  };
  const accepted = attempt => {
    const checks = attempt.notebook.checks;
    const counts = status => checks.filter(c => c.status === status).length;
    const nested = report => Object.fromEntries(["pass", "info", "unrun", "fail"].map(s => [s, report.checks.filter(c => c.status === s).length]));
    const problems = [];
    if (counts("pass") !== 15 || counts("fail") !== 0 || counts("unrun") !== 1) problems.push(`notebook ${counts("pass")}/${counts("fail")}/${counts("unrun")}`);
    const np = nested(attempt.notepad), m3 = nested(attempt.mg3), md = nested(attempt.markdown);
    if ((np.fail ?? 0) !== 0 || np.pass !== 11 || np.unrun !== 1) problems.push(`notepad ${JSON.stringify(np)}`);
    if ((m3.fail ?? 0) !== 0 || m3.pass !== 57 || m3.info !== 5 || m3.unrun !== 3) problems.push(`MG3 ${JSON.stringify(m3)}`);
    if ((md.fail ?? 0) !== 0 || md.pass !== 12 || md.unrun !== 1) problems.push(`markdown ${JSON.stringify(md)}`);
    return { problems, counts: { notebook: { pass: counts("pass"), fail: counts("fail"), unrun: counts("unrun") }, notepad: np, mg3: m3, markdown: md } };
  };
  let attempt = await runOnce("first");
  let verdict = accepted(attempt);
  const retained = regRetained;
  if (verdict.problems.length) {
    // One recorded retry, only for the accepted batteries' own UI timeout under
    // load. A nested browser failure also derives a platform row whose reason is
    // not a timeout, so the signature requires at least one explicit timeout and
    // permits only timeout rows or that derived platform row.
    const failing = report => report.checks.filter(c => c.status === "fail");
    const isTimeout = c => /Timeout \d+ms exceeded/.test(String(c.detail?.reason || ""));
    // Derive the platform row from its id, not its wording: each accepted battery
    // phrases this differently (MG4-PLAT-01, MGM-PLAT-01, NBB-PLAT-01).
    const isDerivedPlatform = c => ["MG4-PLAT-01", "MGM-PLAT-01", "NBB-PLAT-01"].includes(c.id);
    const timeoutSignature = report => {
      const rows = failing(report);
      return rows.length > 0 && rows.some(isTimeout) && rows.every(c => isTimeout(c) || isDerivedPlatform(c));
    };
    const nestedTimeout = timeoutSignature(attempt.markdown) || timeoutSignature(attempt.mg3) || timeoutSignature(attempt.notepad);
    const notebookFails = failing(attempt.notebook);
    const onlyTimeouts = notebookFails.every(c => isTimeout(c) ||
      (["NBB-REG-01", "NBB-PLAT-01"].includes(c.id) && nestedTimeout));
    retained.push({ attempt: "first", exit: attempt.exit, problems: verdict.problems,
      reportSha256: sha(await readFile(path.join(attempt.dir, "mg4-notebook-report.json"))),
      failingRows: notebookFails.map(c => c.id), nestedTimeout, onlyTimeouts });
    if (!onlyTimeouts) throw Error(`regressions failed: ${verdict.problems.join("; ")}`);
    await sleep(5000);
    attempt = await runOnce("retry");
    verdict = accepted(attempt);
  }
  if (verdict.problems.length) throw Error(`regressions failed after one recorded retry: ${verdict.problems.join("; ")}`);
  const frozen = {
    adapters: ["adapters/notepad/studio-workbench-adapter.js", "adapters/markdown/markdown-workbench-adapter.js", "adapters/notebook/notebook-workbench-adapter.js"],
    batteries: ["scripts/check-mg3.mjs", "scripts/check-mg4.mjs", "scripts/check-mg4-markdown.mjs", "scripts/check-mg4-notebook.mjs"],
  };
  const bytes = {};
  for (const p of [...frozen.adapters, ...frozen.batteries]) {
    const disk = await readFile(path.join(root, p));
    const accepted = execFileSync("git", ["show", `${ACCEPTED_MG4}:${p}`], { cwd: root });
    if (!disk.equals(accepted)) throw Error(`${p} differs from the accepted MG4 revision ${ACCEPTED_MG4}`);
    bytes[p] = sha(disk);
  }
  return { exit: attempt.exit, counts: verdict.counts, acceptedRevision: ACCEPTED_MG4,
    reportSha256: sha(await readFile(path.join(attempt.dir, "mg4-notebook-report.json"))),
    retainedAttempts: retained.length ? retained : undefined, frozenBytes: bytes };
});
else row("MG5-REG-01", "Accepted MG3, MG4-Notepad, MG4-Markdown and MG4-Notebook regressions unchanged", "US-008", "unrun",
  { reason: "browser batteries were not requested; the accepted counts include browser rows" });

// ---------------------------------------------------------------- package
await run("MG5-PKG-01", "Package outside the checkout serves only suite assets", "US-008", async () => {
  const pkgDir = path.join(out, "package");
  await rm(pkgDir, { recursive: true, force: true });
  execFileSync(process.execPath, [path.join(root, "scripts/package-mg3.mjs"), pkgDir], { cwd: root, encoding: "utf8" });
  const files = [];
  const walk = async dir => { for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full); else files.push(path.relative(pkgDir, full).split(path.sep).join("/"));
  } };
  await walk(pkgDir);
  files.sort();
  if (!files.includes("launcher/transfer.ts")) throw Error("package is missing launcher/transfer.ts");
  if (files.some(f => f.includes("notepad-studio") || f.includes("pyodide") || f.includes("cdn"))) throw Error(`package contains peer or CDN bytes: ${JSON.stringify(files)}`);
  const ws = await freshWorkspace("pkg");
  const child = spawn(process.execPath, [path.join(pkgDir, "launcher/main.ts"), "--peer-root", peerRoot, "--workspace", ws, "--close-on-stdin-end"], { cwd: pkgDir, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const lines = createInterface({ input: child.stdout });
  const app = await Promise.race([new Promise((resolve, reject) => { lines.once("line", resolve); child.once("error", reject); }),
    delay(30000).then(() => { throw Error("packaged launcher readiness timeout"); })]);
  const ready = JSON.parse(app);
  const pins = {};
  try {
    for (const [app, route] of [["notepad", "/notepad.html"], ["markdown", "/markdown.html"], ["notebook", "/notebook.html"]]) {
      const manifest = JSON.parse(await readFile(path.join(root, `adapters/${app}/workbench-derivation.json`), "utf8"));
      const expected = execFileSync("git", ["-C", path.join(peerRoot, manifest.sourceRepo), "show",
        `${manifest.sourceCommits.launcherPin}:${manifest.sourceFile}`], { maxBuffer: 1 << 28 });
      if (expected.length !== manifest.sourceBytes || gitBlob(expected) !== manifest.sourceBlob)
        throw Error(`${app}: pinned blob does not reproduce the manifest (${expected.length}/${gitBlob(expected)})`);
      if (manifest.sourceSha256 && sha(expected) !== manifest.sourceSha256)
        throw Error(`${app}: pinned blob SHA-256 does not reproduce the manifest (${sha(expected)})`);
      const response = await fetch(ready.peerOrigin + route);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (!response.ok || !bytes.equals(expected)) throw Error(`packaged ${route} does not serve the pinned blob (${bytes.length} vs ${expected.length})`);
      pins[route] = { bytes: bytes.length, sha256: sha(bytes) };
    }
  } finally { try { child.stdin.end(); } catch {} await Promise.race([new Promise(r => child.once("close", r)), delay(5000)]); child.kill(); }
  return { files, packagedLauncherStarted: true, served: pins };
});

// ---------------------------------------------------------------- browser
let live = { status: "unrun", reason: "browser battery not requested" };
if (opt.browser) {
  const results = { engines: {} };
  let activeEngine = null, activeStage = "exact";
  try {
    if (!opt["playwright-module"]) throw Error("--browser requires --playwright-module");
    const pw = await import(pathToFileURL(path.resolve(opt["playwright-module"])));
    const fs = await import("node:fs/promises");
    const base = await fs.mkdtemp(path.join(tmpdir(), "mg5-browser-"));
    const ws = path.join(base, "workspace"); await mkdir(ws, { recursive: true });
    const pairs = [
      { source: "notepad", target: "markdown", srcPath: "pair/src-np.txt", dstPath: "pair/np-to-md.md",
        bytes: Buffer.from("alpha\nbeta\n") },
      { source: "notepad", target: "notebook", srcPath: "pair/src-np-json.txt", dstPath: "pair/np-to-nb.nb",
        bytes: NB_ENVELOPE("np-to-nb.nb", 'print("from notepad")') },
      { source: "markdown", target: "notepad", srcPath: "pair/src-md.md", dstPath: "pair/md-to-np.txt",
        bytes: Buffer.from("# Title\n\nbody text\n") },
      { source: "markdown", target: "notebook", srcPath: "pair/src-md-json.md", dstPath: "pair/md-to-nb.nb",
        bytes: NB_ENVELOPE("md-to-nb.nb", 'print("from markdown")') },
      { source: "notebook", target: "notepad", srcPath: "pair/src-nb.nb", dstPath: "pair/nb-to-np.txt",
        bytes: NB_ENVELOPE("src-nb.nb", 'print("from notebook")') },
      { source: "notebook", target: "markdown", srcPath: "pair/src-nb-md.nb", dstPath: "pair/nb-to-md.md",
        bytes: NB_ENVELOPE("src-nb-md.nb", 'print("from notebook to markdown")') },
    ];
    for (const pair of pairs) {
      await mkdir(path.dirname(path.join(ws, pair.srcPath)), { recursive: true });
      await writeFile(path.join(ws, pair.srcPath), pair.bytes);
    }
    await writeFile(path.join(ws, "pair/dirty-src.txt"), Buffer.from("dirty source\n"));
    await writeFile(path.join(ws, "pair/warn-open-src.txt"), Buffer.from("not a notebook envelope\n"));
    const app = await start(ws);
    try {
      for (const [ename, engine] of [["chromium", pw.chromium], ["firefox", pw.firefox]]) {
        activeEngine = ename; activeStage = "exact";
        const browser = await engine.launch({ headless: true });
        const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block" });
        const page = await context.newPage();
        page.setDefaultTimeout(20000); page.setDefaultNavigationTimeout(30000);
        const downloads = [];
        page.on("download", async d => { const p = await d.path().catch(() => null); downloads.push(p); });
        await page.goto(app.origin, { waitUntil: "domcontentloaded" });
        const until = async (fn, timeout, label) => {
          const end = Date.now() + timeout; let last = "";
          while (Date.now() < end) { try { if (await fn()) return; } catch (e) { last = String(e); } await delay(120); }
          throw Error(`${ename}: timeout waiting for ${label}${last ? ` (${last})` : ""}`);
        };
        const attach = async key => {
          const p = W[key].prefix;
          const load = page.locator(`#${p}-load`);
          // The shell disables Attach once the frame is attached and never
          // re-enables it on success; the status line is reused by later
          // actions, so the button state is the reliable "already attached".
          if (await load.isDisabled()) return;
          await load.click();
          await page.waitForFunction(prefix => (document.querySelector(`#${prefix}-status`)?.textContent || "").includes("Workbench connected"), p, { timeout: 60000 });
        };
        const shellStatus = p => page.locator(`#${p}-status`).textContent();
        const shellTab = async p => {
          const text = await page.locator(`#${p}-dirty`).textContent();
          const m = text.match(/Active tab "([^"]*)"/); return m ? m[1] : null;
        };
        const tabCount = async p => {
          const text = await page.locator(`#${p}-dirty`).textContent();
          const m = text.match(/tabs open: (\d+)/);
          if (!m) throw Error(`${ename}: ${p} did not report a tab count in ${JSON.stringify(text)}`);
          return Number(m[1]);
        };
        const openIn = async (key, rel) => {
          const p = W[key].prefix;
          await page.locator(`#${p}-path`).fill(rel);
          await page.locator(`#${p}-open`).click();
          await page.waitForFunction(([prefix, target]) => (document.querySelector(`#${prefix}-status`)?.textContent || "").includes(`Read ${target} through the service`), [p, rel], { timeout: 60000 });
          await until(async () => (await shellTab(p)) === rel.split("/").pop(), 20000, `${key} tab ${rel}`);
        };
        const transfer = async (srcKey, srcPath, dstKey, dstPath) => {
          await page.locator("#tr-source").selectOption(srcKey);
          await page.locator("#tr-target").selectOption(dstKey);
          await page.locator("#tr-src-path").fill(srcPath);
          await page.locator("#tr-path").fill(dstPath);
          const before = await page.locator("#tr-status").textContent();
          await page.locator("#tr-run").click();
          // The handler disables the button synchronously and re-enables it only
          // after the final status is written. A replay legitimately returns the
          // same clean string, so the button lifecycle is the completion signal.
          await page.waitForFunction(() => document.querySelector("#tr-run")?.disabled === true, null, { timeout: 15000 }).catch(() => {});
          await page.waitForFunction(() => document.querySelector("#tr-run")?.disabled === false, null, { timeout: 120000 });
          const after = await page.locator("#tr-status").textContent();
          if (after === before && !after.startsWith("Transfer committed")) throw Error(`transfer did not report a terminal state: ${JSON.stringify(after)}`);
          return after;
        };
        const exact = {};
        for (const pair of pairs) {
          activeStage = `exact:${pair.source}->${pair.target}`;
          await attach(pair.source); await attach(pair.target);
          await openIn(pair.source, pair.srcPath);
          const key = `${pair.source}-to-${pair.target}`;
          const clean = `Transfer committed: ${pair.dstPath} (revision 1)`;
          const status = await transfer(pair.source, pair.srcPath, pair.target, pair.dstPath);
          if (status !== clean) throw Error(`${ename} ${key}: expected exactly ${JSON.stringify(clean)}, observed ${JSON.stringify(status)}`);
          const disk = await readFile(path.join(ws, pair.dstPath));
          if (!disk.equals(pair.bytes)) throw Error(`${ename} ${key}: committed bytes differ from the source bytes`);
          const expectedTab = pair.dstPath.split("/").pop();
          await until(async () => (await shellTab(W[pair.target].prefix)) === expectedTab, 20000, `${key} target tab`);
          const tabsBeforeReplay = await tabCount(W[pair.target].prefix);
          const again = await transfer(pair.source, pair.srcPath, pair.target, pair.dstPath);
          if (again !== clean) throw Error(`${ename} ${key}: replay changed the status: ${JSON.stringify(again)}`);
          if (!(await readFile(path.join(ws, pair.dstPath))).equals(pair.bytes)) throw Error(`${ename} ${key}: replay rewrote bytes`);
          const tabsAfterReplay = await tabCount(W[pair.target].prefix);
          if (tabsAfterReplay !== tabsBeforeReplay)
            throw Error(`${ename} ${key}: replay added a target tab (${tabsBeforeReplay} -> ${tabsAfterReplay})`);
          exact[key] = { status, bytes: disk.length, sha256: sha(disk), targetTab: expectedTab, replayedClean: true,
            tabsBeforeReplay, tabsAfterReplay, replayNoSecondTab: true };
        }
        if (downloads.length) throw Error(`${ename}: transfer produced ${downloads.length} download(s)`);
        results.engines[ename] = { exact };

        // Dirty-source refusal.
        activeStage = "dirty";
        await attach("notepad");
        await openIn("notepad", "pair/dirty-src.txt");
        const frame = page.frameLocator("#wb-frame");
        const editor = frame.locator(".CodeMirror:visible").first();
        await editor.click(); await page.keyboard.type("edited but unsaved", { delay: 5 });
        await until(async () => (await page.locator("#wb-dirty").textContent()).includes("DIRTY"), 15000, "dirty state");
        const before = await page.locator("#tr-status").textContent();
        await page.locator("#tr-source").selectOption("notepad");
        await page.locator("#tr-target").selectOption("markdown");
        await page.locator("#tr-src-path").fill("pair/dirty-src.txt");
        await page.locator("#tr-path").fill("pair/dirty-dst.md");
        await page.locator("#tr-run").click();
        await page.waitForFunction(previous => (document.querySelector("#tr-status")?.textContent || "") !== previous, before, { timeout: 15000 });
        const dirtyStatus = await page.locator("#tr-status").textContent();
        if (!dirtyStatus.includes("Source is dirty; save it in Notepad before transferring")) throw Error(`${ename}: dirty refusal message mismatch: ${JSON.stringify(dirtyStatus)}`);
        const dirtyTarget = await stat(path.join(ws, "pair/dirty-dst.md")).then(() => true).catch(() => false);
        if (dirtyTarget) throw Error(`${ename}: dirty-source transfer wrote a target`);
        results.engines[ename].dirty = { status: dirtyStatus, targetWritten: false };

        // Committed-with-warning: a plain-text source into a notebook target.
        activeStage = "warning";
        await attach("notepad"); await attach("notebook");
        await openIn("notepad", "pair/warn-open-src.txt");
        const warning = await transfer("notepad", "pair/warn-open-src.txt", "notebook", "pair/warn-open.nb");
        if (warning === "Transfer committed: pair/warn-open.nb (revision 1)") throw Error(`${ename}: open failure claimed a clean success`);
        if (!warning.includes("revision 1") || !warning.includes("did not report the opened tab")) throw Error(`${ename}: warning state is not explicit: ${JSON.stringify(warning)}`);
        if (!(await readFile(path.join(ws, "pair/warn-open.nb"))).equals(Buffer.from("not a notebook envelope\n"))) throw Error(`${ename}: warning state did not commit the exact bytes`);
        results.engines[ename].warning = { status: warning, cleanStringAbsent: true };

        // A genuinely distinct origin with a live opener must not be able to
        // drive the suite's save or transfer handlers.
        activeStage = "forge";
        const foreign = createServer((_request, response) => {
          response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          response.end(`<script>
            window.__sent = [];
            if (window.opener) {
              for (const payload of [
                { type: "studio:save-request", id: "forged-save", relativePath: "pair/forged.md", text: "forged" },
                { type: "studio:command", command: "save" },
                { type: "studio:transfer-in", transferId: "forged", relativePath: "pair/forged.md", text: "forged" }
              ]) { window.opener.postMessage(payload, "*"); window.__sent.push(payload.type); }
            }
          </script>`);
        });
        await new Promise((resolve, reject) => { foreign.once("error", reject); foreign.listen(0, "127.0.0.1", resolve); });
        const filesBefore = (await readdir(ws)).sort();
        const statusBefore = await page.locator("#tr-status").textContent();
        let foreignOrigin = null, foreignSent = 0;
        const popupWait = context.waitForEvent("page");
        try {
          await page.evaluate(port => {
            const button = document.createElement("button");
            button.id = "mg5-foreign-open"; button.textContent = "foreign";
            document.body.appendChild(button);
            button.addEventListener("click", () => window.open(`http://127.0.0.1:${port}/foreign.html`, "_blank"));
          }, foreign.address().port);
          await page.locator("#mg5-foreign-open").click();
          const popup = await popupWait;
          await popup.waitForLoadState("load");
          foreignOrigin = await popup.evaluate(() => location.origin);
          foreignSent = await popup.evaluate(() => window.__sent.length);
          if (foreignOrigin === app.origin || foreignOrigin === app.peerOrigin) throw Error(`${ename}: foreign sender origin was not distinct (${foreignOrigin})`);
          if (foreignSent !== 3) throw Error(`${ename}: foreign sender could not deliver through a live opener (${foreignSent})`);
          await popup.close();
        } finally { await new Promise(resolve => foreign.close(resolve)); }
        await delay(1500);
        const filesAfter = (await readdir(ws)).sort();
        if (JSON.stringify(filesBefore) !== JSON.stringify(filesAfter)) throw Error(`${ename}: foreign-origin message created a file`);
        if ((await page.locator("#tr-status").textContent()) !== statusBefore) throw Error(`${ename}: foreign-origin message changed the transfer status`);
        await page.screenshot({ path: path.join(out, `mg5-${ename}.png`), fullPage: false }).catch(() => {});
        results.engines[ename].forge = { origin: foreignOrigin, payloads: foreignSent, filesUnchanged: true, statusUnchanged: true };
        await browser.close();
      }
      live = { status: "pass", results };
    } finally { await app.stop(); }
  } catch (e) {
    live = { status: "fail", reason: String(e.stack || e).slice(0, 2500), failedStage: activeStage, failedEngine: activeEngine, results };
  }
}
function browserRow(id, name, key, detailKey) {
  const entries = Object.entries(live.results?.engines || {});
  const values = entries.map(([engine, detail]) => ({ engine, detail: detail[detailKey] }));
  const failedHere = live.status === "fail" && live.failedStage === key;
  const complete = values.length === 2 && values.every(v => v.detail);
  const status = complete && live.status === "pass" ? "pass" : failedHere ? "fail" : "unrun";
  row(id, name, "US-004, US-008", status, status === "pass" ? Object.fromEntries(values.map(v => [v.engine, v.detail]))
    : { reason: values.length === 0 && live.status === "fail"
        ? `browser run failed at stage ${live.failedStage || "?"} (${live.failedEngine || "?"}): ${String(live.reason || "").split("\n")[0]}`
        : values.length === 0 ? "no browser engine produced a result" : failedHere ? live.reason : "required browser assertion not completed in both engines",
      completed: Object.fromEntries(values.filter(v => v.detail).map(v => [v.engine, v.detail])) });
}
browserRow("MG5-EXACT-01", "Six ordered pairs transfer exact saved bytes and open one target tab", "exact", "exact");
browserRow("MG5-DIRTY-01", "A dirty source is refused with the save-first message and writes nothing", "dirty", "dirty");
browserRow("MG5-STATUS-01", "A committed transfer with a failed target open never claims a clean success", "warning", "warning");
browserRow("MG5-FORGE-01", "A forged bridge transfer message from the peer frame changes nothing", "forge", "forge");

// ---------------------------------------------------------------- platforms
const isWindows = process.platform === "win32";
const isWsl = process.platform === "linux" && /microsoft/i.test(release());
const requiredBrowser = ["MG5-EXACT-01", "MG5-DIRTY-01", "MG5-STATUS-01", "MG5-FORGE-01"];
const browserStatuses = Object.fromEntries(requiredBrowser.map(id => [id, report.checks.find(c => c.id === id)?.status || "unrun"]));
if (opt.browser && isWindows) {
  const allPass = live.status === "pass" && requiredBrowser.every(id => browserStatuses[id] === "pass");
  row("MG5-PLAT-01", "Windows Chromium/Firefox host matrix", "US-008", allPass ? "pass" : "fail",
    allPass ? { host: "win32", rows: browserStatuses, engines: ["chromium", "firefox"] }
      : { host: "win32", reason: "required browser rows did not all pass in both engines", rows: browserStatuses });
} else {
  row("MG5-PLAT-01", "Windows Chromium/Firefox host matrix", "US-008", "unrun",
    { host: process.platform, reason: isWindows ? "browser battery not requested" : "not run on this host", rows: browserStatuses });
}
if (opt.browser && isWsl) {
  const allPass = live.status === "pass" && requiredBrowser.every(id => browserStatuses[id] === "pass");
  row("MG5-PLAT-02", "WSL2 Chromium/Firefox host matrix", "US-008", allPass ? "pass" : "fail",
    allPass ? { host: "wsl2", rows: browserStatuses, engines: ["chromium", "firefox"] }
      : { host: "wsl2", reason: "required browser rows did not all pass in both engines", rows: browserStatuses });
} else {
  row("MG5-PLAT-02", "WSL2 Chromium/Firefox host matrix", "US-008", "unrun",
    { host: process.platform, reason: isWsl ? "browser battery not requested" : "not run on this host", rows: browserStatuses });
}

// ---------------------------------------------------------------- self
await run("MG5-SELF-01", "Frozen worktree stayed clean and verifier bytes match tracked commit", "US-008", async () => {
  const dirty = git(["status", "--porcelain"]).split(/\r?\n/).filter(Boolean);
  if (dirty.length) throw Error(`worktree changed during the run: ${JSON.stringify(dirty)}`);
  const disk = await file(BATTERY);
  const committed = execFileSync("git", ["show", `HEAD:${BATTERY}`], { cwd: root });
  if (!disk.equals(committed)) throw Error(`battery bytes differ from HEAD (${sha(disk)} vs ${sha(committed)})`);
  return { head: report.candidate.head, tree: report.candidate.tree, cleanBeforeAndAfter: true,
    batteryBytes: disk.length, batterySha256: sha(disk), committedBlob: gitBlob(disk) };
});

// ---------------------------------------------------------------- report
report.browserRun = live.status === "pass"
  ? { status: "pass", engines: Object.keys(live.results?.engines || {}) }
  : { status: live.status, reason: String(live.reason || "").slice(0, 2000), failedStage: live.failedStage || null,
      failedEngine: live.failedEngine || null, completedEngines: Object.keys(live.results?.engines || {}) };
report.retainedAttempts = regRetained;
report.summary = report.checks.reduce((acc, c) => { acc[c.status] = (acc[c.status] || 0) + 1; return acc; },
  { pass: 0, fail: 0, blocked: 0, unrun: 0, info: 0 });
const vector = report.checks.map(c => `${c.id}=${c.status}`).join("\n");
report.statusVector = vector;
report.statusVectorSha256 = sha(Buffer.from(vector));
await mkdir(out, { recursive: true });
const reportPath = path.join(out, "mg5-report.json");
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n");
const failed = report.summary.fail > 0;
console.log(`MG5 verification ${JSON.stringify(report.summary)} exit=${failed ? 1 : 0}`);
console.log(`Evidence: ${reportPath}`);
console.log(`SHA-256: ${sha(await readFile(reportPath))}`);
console.log("Status vector:");
console.log(vector);
console.log(`Status vector SHA-256: ${report.statusVectorSha256}`);
process.exit(failed ? 1 : 0);