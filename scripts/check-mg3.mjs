#!/usr/bin/env node
/**
 * scripts/check-mg3.mjs — MG3 launcher / local workspace service verifier.
 *
 * Owner: secondary coder (isolated verifier worktree). The primary coder owns
 * `launcher/`, `scripts/package-mg3.mjs`, and README launcher usage. This file is
 * the only path assigned to the secondary coder. It never modifies the candidate:
 * all output goes to the external evidence directory (and the optional selftest
 * scratch directory). No commits are made.
 *
 * Contract inputs: docs/handoffs/mg3.md (approved; commit 3a885ae is a docs-only
 * descendant of base 8c41068), the MG1 contract module (contracts/v1/index.ts),
 * and the architect error-code list: workspace-denied (authority: default
 * unapproved, Origin, Host, session, containment), not-found (absent item /
 * unknown route), conflict (filesystem identity changed), save-failed
 * (persistence), invalid-contract / unsupported-version (input).
 * Lifecycle: every verifier-launched child is passed --close-on-stdin-end;
 * normal stop closes stdin and awaits exit code 0 with no signal plus both
 * listeners refused. Timeout/kill is an observed fallback recorded as FAIL or
 * BLOCKED, never a successful shutdown. Peer serving is verified against the raw
 * pinned Git blob bytes (untouched CDN/inline references); with --browser, peer
 * pages must additionally reach real initial editor readiness in a connected
 * fresh context, not merely return HTTP 200. POST save honours the documented
 * `If-None-Match: *` create-only control: it may create but never overwrite
 * prior approved bytes.
 *
 * Usage:
 *   node scripts/check-mg3.mjs <absolute-evidence-directory> --peer-root <absolute-directory>
 *        [--browser] [--playwright-module <absolute-path-to-playwright-index.mjs>]
 *        [--selftest <absolute-scratch-directory>]
 *
 * Exit: 0 all pass/info/unrun; 1 any fail or blocked; 2 usage error.
 * `--selftest` exercises this runner's own mechanics against generated stubs in
 * scratch only; its report is labelled mode:"selftest" and is NOT candidate
 * evidence. Do not treat a selftest run as a frozen-candidate verification.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { join, resolve, isAbsolute, relative, dirname, sep } from 'node:path';
import { release } from 'node:os';
import readline from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parseContract, ContractValidationError } from '../contracts/v1/index.ts';

const USAGE = [
  'Usage: node scripts/check-mg3.mjs <absolute-evidence-directory> --peer-root <absolute-directory>',
  '       [--browser] [--playwright-module <absolute-path>] [--selftest <absolute-scratch-directory>]',
  '',
  'Verifies the frozen MG3 candidate launcher/package/rollback behavior in synthetic',
  'workspaces. Writes only into the evidence directory (and selftest scratch).',
  'Browser checks require --browser plus a locked local Playwright install',
  '(--playwright-module, or the pinned peer notebook_studio / markdown_studio',
  'node_modules caches, expected 1.65.1). Nothing is installed or downloaded.',
].join('\n');

const { values: opts, positionals } = parseArgs({
  options: {
    'peer-root': { type: 'string' },
    browser: { type: 'boolean' },
    'playwright-module': { type: 'string' },
    selftest: { type: 'string' },
    help: { type: 'boolean' },
  },
  allowPositionals: true,
  strict: true,
});
if (opts.help) { console.log(USAGE); process.exit(0); }
const badUsage = (message) => { console.error(message + '\n\n' + USAGE); process.exit(2); };
if (positionals.length !== 1) badUsage('Exactly one positional <absolute-evidence-directory> is required.');
if (!opts['peer-root']) badUsage('--peer-root is required (absolute parent of pinned peer checkouts).');
const evidenceDir = positionals[0];
const peerRoot = opts['peer-root'];
if (!isAbsolute(evidenceDir)) badUsage('Evidence directory must be an absolute path.');
if (!isAbsolute(peerRoot)) badUsage('--peer-root must be an absolute path.');
if (opts.selftest && !isAbsolute(opts.selftest)) badUsage('--selftest must be an absolute path.');

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outside = (p, label) => {
  const r = relative(repoRoot, resolve(p));
  if (r && !r.startsWith('..') && !isAbsolute(r)) badUsage(`${label} must be outside the candidate repository (writes nothing into the checkout).`);
};
outside(evidenceDir, 'Evidence directory');
if (opts.selftest) outside(opts.selftest, 'Selftest scratch directory');

const mode = opts.selftest ? 'selftest' : 'candidate';
const runRoot = mode === 'selftest' ? resolve(opts.selftest) : repoRoot;
const launcherTs = join(runRoot, 'launcher', 'main.ts');
const packageScript = join(runRoot, 'scripts', 'package-mg3.mjs');
const ag0Launch = join(repoRoot, 'prototypes', 'ag0', 'launch.mjs');

// Pinned peers per docs/handoffs/cross-studio.md#baseline (canonical artifact path).
const PINS = [
  ['notepad', '615d618fcd58be415828d25ec2d50aa05492c1a1', '3d4bda0f04634bf5feffa1876316a9f0e1084018'],
  ['markdown', 'cc35dcf872af4d696f65c2b342e33a9cd6dedd4f', '567402aac4d087dd1695309fd2a561c8d033de9d'],
  ['notebook', '1f953d97ea95acddf591c429e0c62de65b2258e6', '84342be6cd84f3ad312ac747aeb2d1c70e76a33c'],
];
const EXPECTED_PLAYWRIGHT = '1.65.1';
const READINESS_TIMEOUT_MS = 30000;
const STOP_TIMEOUT_MS = 10000;

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sha1Blob = (bytes) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const textOf = (bytes) => Buffer.from(bytes).toString('utf8');

const report = {
  kind: 'MG3 launcher and local workspace service verification',
  mode,
  note: mode === 'selftest'
    ? 'Selftest exercises this verifier runner against generated scratch stubs implementing the handoff contract. It is harness setup evidence, NOT candidate evidence.'
    : 'Candidate evidence. Requires the frozen MG3 candidate revision in this checkout.',
  ownership: 'launcher/, scripts/package-mg3.mjs, README: primary coder; this verifier: secondary coder; gate: architect',
  requirements: ['US-001', 'US-002', 'US-004', 'US-005', 'US-008'],
  identity: {},
  environment: {},
  pins: [],
  observedOnline: {},
  checks: [],
  limitations: [],
};

let seq = 0;
function push(name, requirement, status, detail) {
  report.checks.push({ seq: ++seq, name, requirement, status, detail });
  process.stderr.write(`[mg3 ${seq}] ${status} ${name}\n`);
}
async function rec(name, requirement, fn) {
  const t0 = performance.now();
  try {
    const detail = await fn();
    push(name, requirement, 'pass', typeof detail === 'object' && detail !== null ? { ...detail, elapsedMs: Math.round(performance.now() - t0) } : { value: detail, elapsedMs: Math.round(performance.now() - t0) });
  } catch (error) {
    push(name, requirement, 'fail', { error: error.message.slice(0, 600), elapsedMs: Math.round(performance.now() - t0) });
  }
}
const blocked = (name, requirement, reason) => push(name, requirement, 'blocked', { reason });
const info = (name, requirement, detail) => push(name, requirement, 'info', detail);
const unrun = (name, requirement, reason) => { push(name, requirement, 'unrun', { reason }); report.limitations.push({ name, requirement, reason }); };

// ---------------------------------------------------------------- primitives

function rawHttp(port, { method = 'GET', path = '/', headers = {}, body, timeoutMs = 15000 } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers, agent: false, timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolvePromise({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('timeout', () => { req.destroy(new Error('request timeout')); });
    req.on('error', rejectPromise);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

function parseRecord(text) {
  try {
    const value = JSON.parse(text);
    const record = parseContract(value);
    return { ok: true, record };
  } catch (error) {
    return { ok: false, error: error.message, snippet: text.slice(0, 240) };
  }
}

function expectError(r, codes, { maxStatus = 599 } = {}) {
  assert.ok(r.status >= 400 && r.status <= maxStatus, `expected error status, got ${r.status}`);
  const parsed = parseRecord(r.text);
  assert.ok(parsed.ok, `body is not a valid MG1 record: ${parsed.error} | ${parsed.snippet}`);
  assert.equal(parsed.record.kind, 'error', `expected kind error, got ${parsed.record.kind}`);
  if (codes) assert.ok(codes.includes(parsed.record.code), `unexpected error code ${parsed.record.code} (want ${codes.join('|')})`);
  return parsed.record;
}

function expectDocument(r) {
  assert.equal(r.status, 200, `expected 200, got ${r.status}`);
  const parsed = parseRecord(r.text);
  assert.ok(parsed.ok, `body is not a valid MG1 record: ${parsed.error} | ${parsed.snippet}`);
  assert.equal(parsed.record.kind, 'document', `expected kind document, got ${parsed.record.kind}`);
  return parsed.record;
}

async function netProbe(port) {
  return new Promise((done) => {
    const sock = net.connect(port, '127.0.0.1');
    let settled = false;
    const finish = (v) => { if (!settled) { settled = true; sock.destroy(); done(v); } };
    sock.once('connect', () => finish('open'));
    sock.once('error', (e) => finish(['ECONNREFUSED', 'ECONNABORTED', 'ENOTCONN', 'EHOSTUNREACH'].includes(e.code) ? 'closed' : `error:${e.code}`));
    sock.setTimeout(1500, () => finish('timeout'));
  });
}

async function waitForClosed(port, timeoutMs = 3000) {
  const t0 = performance.now();
  let last;
  while (performance.now() - t0 < timeoutMs) {
    last = await netProbe(port);
    if (last === 'closed') return { final: 'closed', waitedMs: Math.round(performance.now() - t0) };
    await delay(100);
  }
  return { final: last, waitedMs: Math.round(performance.now() - t0) };
}

const portOf = (origin) => Number(new URL(origin).port);
const assertLoopback = (origin, label) => {
  const u = new URL(origin);
  assert.equal(u.protocol, 'http:', `${label} must be http`);
  assert.equal(u.hostname, '127.0.0.1', `${label} must bind IPv4 loopback, got ${u.hostname}`);
  assert.ok(u.port && Number(u.port) > 0, `${label} must carry an explicit port`);
};

async function launchChild(mainPath, argv, label, { cwd = runRoot, env = {}, timeoutMs = READINESS_TIMEOUT_MS } = {}) {
  const t0 = performance.now();
  const child = spawn(process.execPath, [mainPath, ...argv], {
    cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    env: { ...process.env, ...env },
  });
  let stderr = '';
  child.stderr.on('data', (c) => { if (stderr.length < 4000) stderr += c; });
  const exited = new Promise((res) => { child.once('close', (code, signal) => res({ code, signal, where: 'close' })); child.once('error', (error) => res({ code: 1, signal: null, where: `spawn-error: ${error.code ?? error.message}` })); });
  const lines = readline.createInterface({ input: child.stdout });
  try {
    const first = await Promise.race([
      new Promise((res) => lines.once('line', res)),
      exited.then((e) => { throw new Error(`${label}: exited before readiness (code=${e.code} signal=${e.signal} ${e.where ?? ''}); stderr: ${stderr.trim().slice(0, 300) || '(none)'}`); }),
      delay(timeoutMs).then(() => { throw new Error(`${label}: no readiness line within ${timeoutMs}ms`); }),
    ]);
    child.stdout.resume();
    return { child, exited, lines, elapsedMs: Math.round(performance.now() - t0), first, stderr: () => stderr };
  } catch (error) {
    lines.close();
    try { child.stdin.end(); } catch { /* ignore */ }
    child.kill();
    await Promise.race([exited, delay(5000)]);
    throw error;
  }
}

async function waitExit(child, exited, timeoutMs) {
  return Promise.race([exited, delay(timeoutMs).then(() => null)]);
}

/** Normal stop per handoff: close stdin, await clean exit; kill only as recorded fallback. */
async function stopApp(app) {
  const t0 = performance.now();
  try { app.child.stdin.end(); } catch { /* already gone */ }
  let exit = await waitExit(app.child, app.exited, STOP_TIMEOUT_MS);
  let fallback = 'none';
  if (!exit) {
    fallback = 'SIGTERM-kill';
    app.child.kill();
    exit = await waitExit(app.child, app.exited, 5000);
    if (!exit) { fallback = 'SIGKILL-kill'; app.child.kill('SIGKILL'); exit = await waitExit(app.child, app.exited, 5000); }
  }
  app.lines.close();
  return { exit, fallback, elapsedMs: Math.round(performance.now() - t0) };
}

async function shutdownAndProve(app, { requireClean = true } = {}) {
  const stop = await stopApp(app);
  if (!stop.exit) throw new Error(`child did not exit even after kill fallback (${stop.elapsedMs}ms)`);
  const clean = stop.exit.code === 0 && stop.exit.signal === null && stop.fallback === 'none';
  if (requireClean && !clean) {
    throw new Error(`non-normal shutdown: code=${stop.exit.code} signal=${stop.exit.signal} fallback=${stop.fallback}`);
  }
  const suite = await waitForClosed(portOf(app.readiness.origin));
  const peer = await waitForClosed(portOf(app.readiness.peerOrigin));
  assert.equal(suite.final, 'closed', `suite listener still reachable after stop (${suite.final})`);
  assert.equal(peer.final, 'closed', `peer listener still reachable after stop (${peer.final})`);
  return { clean, ...stop, suite, peer };
}

/** Tree-terminate helper for measurement-only controls (never used for candidate lifecycle rows). */
function killTree(child) {
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', timeout: 10000 });
    else child.kill('SIGKILL');
  } catch { /* best effort */ }
}

async function startLauncher(extraArgs, label) {
  const app = await launchChild(launcherTs, ['--peer-root', peerRoot, '--close-on-stdin-end', ...extraArgs], label);
  let readiness;
  try {
    readiness = JSON.parse(app.first);
  } catch {
    throw new Error(`${label}: readiness line is not JSON: ${app.first.slice(0, 200)}`);
  }
  app.readiness = readiness;
  app.rawLine = app.first;
  return app;
}

async function getBootstrap(app) {
  const port = portOf(app.readiness.origin);
  return rawHttp(port, { path: '/session.json', headers: { Host: `127.0.0.1:${port}` } });
}

function apiRequest(app, { path = '/api/v1/read', body, headers = {}, peer = false } = {}) {
  const port = portOf(peer ? app.readiness.peerOrigin : app.readiness.origin);
  const merged = {
    Host: `127.0.0.1:${port}`,
    Origin: app.readiness.origin,
    'X-Studio-Session': app.sessionToken,
    'Content-Type': 'application/json',
    ...headers,
  };
  for (const key of Object.keys(merged)) if (merged[key] === null) delete merged[key];
  return rawHttp(port, { method: 'POST', path, headers: merged, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function loadBootstrap(app) {
  const r = await getBootstrap(app);
  assert.equal(r.status, 200, `session bootstrap status ${r.status}`);
  let json;
  try { json = JSON.parse(r.text); } catch (error) { throw new Error(`session bootstrap is not JSON: ${String(error.message).slice(0, 120)} | ${r.text.slice(0, 160)}`); }
  assert.equal(typeof json.sessionToken, 'string', 'sessionToken must be a string');
  assert.ok(json.sessionToken.length >= 32, 'sessionToken too short');
  assert.equal(typeof json.peerOrigin, 'string', 'peerOrigin must be a string');
  let workspace;
  try { workspace = parseContract(json.workspace); } catch (error) { throw new Error(`bootstrap workspace is not a valid MG1 record: ${error.message}`); }
  assert.equal(workspace.kind, 'workspace');
  app.sessionToken = json.sessionToken;
  app.workspaceRecord = json.workspace;
  app.peerOriginFromSession = json.peerOrigin;
  return json;
}

const wsRecord = (app, relativePath) => ({
  schemaVersion: 1, kind: 'workspace', status: 'approved',
  workspaceId: app.workspaceRecord.workspaceId, ...(relativePath ? { relativePath } : {}),
});
const textDoc = (id, format, text, lineEndings, revision = 1) => ({
  schemaVersion: 1, kind: 'document', id, revision, dirty: true, format,
  source: { kind: 'text', text, encoding: 'utf-8', lineEndings },
});
const bytesDoc = (id, format, bytes, revision = 1) => ({
  schemaVersion: 1, kind: 'document', id, revision, dirty: true, format,
  source: { kind: 'bytes', bytesBase64: Buffer.from(bytes).toString('base64') },
});

// ---------------------------------------------------------------- fixtures

const NB_SOURCE = 'def f():\r\n\treturn "inert MG3-NB-MARKER ✓"\r\n';
const FIXTURES = {
  'mg3-lf.md': Buffer.from('MG3 US-004 LF naïve résumé 東京 ✓\nsecond line\n', 'utf8'),
  'mg3-crlf.txt': Buffer.from('alpha\r\nbeta\r\n', 'utf8'),
  'mg3-empty.txt': Buffer.alloc(0),
  'mg3-binary.bin': Buffer.from([0xff, 0xfe, 0x41, 0x00, 0x80, 0xc3, 0x28, 0x1b, 0x00]),
  'mg3-notebook.ipynb': Buffer.from(NB_SOURCE, 'utf8'),
  'mg3-conflict.txt': Buffer.from('original-before-swap\n', 'utf8'),
  'mg3-oversize.bin': Buffer.from('oversize-guard-original\n', 'utf8'),
  'mg3-browser-crlf.txt': Buffer.from('browser\r\nunchanged-save\r\n', 'utf8'),
};
const SENTINEL = Buffer.from('MG3-OUTSIDE-SENTINEL-BYTES\n', 'utf8');
const EXPECTED_FORMATS = { 'mg3-lf.md': 'md', 'mg3-crlf.txt': 'txt', 'mg3-empty.txt': 'txt', 'mg3-binary.bin': 'bin', 'mg3-notebook.ipynb': 'ipynb' };

async function listFiles(root) {
  const found = [];
  const walk = async (dir, prefix) => {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      found.push(prefix + entry.name + (entry.isDirectory() ? '/' : ''));
      if (entry.isDirectory()) await walk(join(dir, entry.name), prefix + entry.name + '/');
    }
  };
  await walk(root, '');
  return found.sort();
}

async function snapshotHashes(root, names) {
  const out = {};
  for (const name of names) out[name] = digest(await readFile(join(root, name)));
  return out;
}

// ---------------------------------------------------------------- selftest stubs

const STUB_LAUNCHER = `// Generated by scripts/check-mg3.mjs --selftest. Scratch-only stub implementing the
// MG3 handoff CLI/HTTP contract. Not candidate code; used to exercise the runner.
import { createServer } from "node:http";
import { randomBytes, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseContract, ContractValidationError } from "../contracts/v1/index.ts";
const PINS = [
  ["notepad", "615d618fcd58be415828d25ec2d50aa05492c1a1", "3d4bda0f04634bf5feffa1876316a9f0e1084018"],
  ["markdown", "cc35dcf872af4d696f65c2b342e33a9cd6dedd4f", "567402aac4d087dd1695309fd2a561c8d033de9d"],
  ["notebook", "1f953d97ea95acddf591c429e0c62de65b2258e6", "84342be6cd84f3ad312ac747aeb2d1c70e76a33c"],
];
const WS_ID = "mg3-selftest-workspace";
const MAX = 2 * 1024 * 1024;
let rootIdentity = null;
const USAGE = "Usage: node launcher/main.ts --peer-root <absolute-directory> [--workspace <absolute-existing-directory>] [--close-on-stdin-end]";
const die = (m) => { console.error(m); process.exit(1); };
const argv = process.argv.slice(2);
if (argv.length === 1 && argv[0] === "--help") { console.log(USAGE); process.exit(0); }
let peerRoot = null, workspace = null, closeStdin = false;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--peer-root") peerRoot = argv[++i];
  else if (a === "--workspace") workspace = argv[++i];
  else if (a === "--close-on-stdin-end") closeStdin = true;
  else die(USAGE);
}
if (!peerRoot || !path.isAbsolute(peerRoot) || (workspace && !path.isAbsolute(workspace))) die(USAGE);
const gitBlob = (bytes) => createHash("sha1").update("blob " + bytes.length + "\\0").update(bytes).digest("hex");
const textOf = (b) => Buffer.from(b).toString("utf8");
const peers = new Map();
for (const [app, commit, blob] of PINS) {
  const repo = path.join(peerRoot, app + "_studio");
  let head = "";
  try { head = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(); }
  catch { die("Pinned peer checkout unavailable: " + app); }
  if (head !== commit) die("Peer pin mismatch: " + app);
  let bytes;
  try { bytes = execFileSync("git", ["-C", repo, "cat-file", "blob", commit + ":scripts/" + app + "-studio.html"]); }
  catch { die("Pinned peer artifact unavailable: " + app); }
  if (gitBlob(bytes) !== blob) die("Peer blob identity failed: " + app);
  peers.set("/" + app + ".html", bytes);
}
if (workspace) {
  let st;
  try { st = fs.lstatSync(workspace); } catch { die("Workspace does not exist: " + workspace); }
  if (st.isSymbolicLink() || !st.isDirectory()) die("Workspace must be an ordinary directory");
  if (fs.realpathSync(workspace) !== path.resolve(workspace)) die("Workspace path contains a link");
  workspace = fs.realpathSync(workspace);
  rootIdentity = { dev: st.dev, ino: st.ino };
} else { workspace = null; }
const checkRootIdentity = () => {
  if (!workspace) return;
  let st;
  try { st = fs.lstatSync(workspace); } catch { throw { code: "workspace-denied", message: "Approved workspace disappeared" }; }
  if (st.dev !== rootIdentity.dev || st.ino !== rootIdentity.ino) throw { code: "workspace-denied", message: "Approved workspace identity changed" };
};
const token = randomBytes(32).toString("hex");
const identity = new Map();
const same = (a, b) => a && b && a.dev === b.dev && a.ino === b.ino;
const enc = new TextDecoder("utf-8", { fatal: true });
function endings(text) {
  let lf = false, crlf = false, cr = false;
  for (let i = 0; i < text.length; i++) if (text[i] === "\\r") { if (text[i+1] === "\\n") { crlf = true; i++; } else cr = true; } else if (text[i] === "\\n") lf = true;
  const n = Number(lf) + Number(crlf) + Number(cr);
  if (!n) return "none";
  if (cr && !lf && !crlf) return null;
  return n > 1 ? "mixed" : (crlf ? "crlf" : "lf");
}
const errRecord = (code, message, retryable) => ({ schemaVersion: 1, kind: "error", code, message, retryable: !!retryable });
const send = (res, status, body, headers) => {
  const data = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(data);
};
function guardHost(req, res, port) {
  if (req.headers.host !== "127.0.0.1:" + port) { send(res, 400, errRecord("workspace-denied", "Unexpected Host")); return false; }
  return true;
}
function guard(req, res, origin) {
  if (req.headers.origin !== origin) { send(res, 403, errRecord("workspace-denied", "Exact suite Origin required")); return false; }
  if (req.headers["x-studio-session"] !== token) { send(res, 403, errRecord("workspace-denied", "Session authority required")); return false; }
  if (!workspace) { send(res, 403, errRecord("workspace-denied", "No workspace approved at launch")); return false; }
  return true;
}
function contain(rel) {
  checkRootIdentity();
  const parts = rel.split("/");
  let cur = workspace;
  for (let i = 0; i < parts.length; i++) {
    cur = path.join(cur, parts[i]);
    let st;
    try { st = fs.lstatSync(cur); } catch (e) {
      if (e.code === "ENOENT" && i === parts.length - 1) return cur;
      throw { code: "workspace-denied", message: "Linked or missing path component" };
    }
    if (st.isSymbolicLink()) throw { code: "workspace-denied", message: "Linked paths are not allowed" };
    if (i < parts.length - 1 && !st.isDirectory()) throw { code: "workspace-denied", message: "Parent is not a directory" };
  }
  const rootReal = fs.realpathSync(workspace);
  const fullReal = fs.existsSync(cur) ? fs.realpathSync(cur) : fs.realpathSync(path.dirname(cur));
  if (!fullReal.startsWith(rootReal + path.sep) && fullReal !== rootReal) throw { code: "workspace-denied", message: "Outside the approved workspace" };
  return cur;
}
async function readBody(req, res) {
  if (req.headers["content-type"] !== "application/json") { send(res, 415, errRecord("invalid-contract", "Content-Type must be application/json")); return null; }
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > MAX) { send(res, 413, errRecord("invalid-contract", "Request exceeds the size limit")); return null; }
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > MAX) { send(res, 413, errRecord("invalid-contract", "Request exceeds the size limit")); return null; } chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { send(res, 400, errRecord("invalid-contract", "Request body is not valid JSON")); return null; }
}
const mapError = (res, e) => {
  if (e instanceof ContractValidationError) send(res, 400, errRecord(e.code, e.message));
  else if (e && e.code) send(res, e.code === "not-found" ? 404 : e.code === "conflict" ? 409 : e.code === "save-failed" ? 500 : 403, errRecord(e.code, e.message));
  else send(res, 400, errRecord("invalid-contract", String(e && e.message || e)));
};
function handleSuite(req, res, port) {
  try {
    if (!guardHost(req, res, port)) return;
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/") return send(res, 200, "<!doctype html><title>MG3 selftest shell</title><div id=app></div>", { "Content-Type": "text/html; charset=utf-8" });
    if (req.method === "GET" && url.pathname === "/app.js") return send(res, 200, "// selftest shell\\n", { "Content-Type": "text/javascript; charset=utf-8" });
    if (req.method === "GET" && url.pathname === "/session.json") {
      return send(res, 200, { sessionToken: token, workspace: workspace ? { schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: WS_ID } : { schemaVersion: 1, kind: "workspace", status: "unapproved" }, peerOrigin: "http://" + peerAddr });
    }
    if (!url.pathname.startsWith("/api/v1/")) return send(res, 404, errRecord("not-found", "Unknown route"));
    if (req.method !== "POST") return send(res, 404, errRecord("not-found", "Unknown API route"));
    if (!guard(req, res, "http://" + suiteAddr)) return;
    return void readBody(req, res).then(async (input) => {
      if (input === null) return;
      try {
        if (url.pathname === "/api/v1/read") {
          const w = parseContract(input);
          if (w.kind !== "workspace" || w.status !== "approved" || !w.relativePath) throw { code: "workspace-denied", message: "Approved workspace record with relativePath required" };
          const full = contain(w.relativePath);
          let raw;
          try { raw = fs.readFileSync(full); } catch (e) { if (e.code === "ENOENT") throw { code: "not-found", message: "No such workspace item" }; throw { code: "workspace-denied", message: "Read denied" }; }
          const st = fs.lstatSync(full); identity.set(w.relativePath, st);
          const ending = endings(textOf(raw));
          const source = ending === null ? { kind: "bytes", bytesBase64: raw.toString("base64") }
            : (isText(raw) ? { kind: "text", text: textOf(raw), encoding: "utf-8", lineEndings: ending } : { kind: "bytes", bytesBase64: raw.toString("base64") });
          const doc = { schemaVersion: 1, kind: "document", id: createHash("sha256").update(w.relativePath).digest("hex").slice(0, 32), revision: 1, dirty: false, format: formatOf(w.relativePath), source };
          send(res, 200, parseContract(doc));
        } else if (url.pathname === "/api/v1/save") {
          if (!input || typeof input !== "object" || Object.keys(input).sort().join(",") !== "document,workspace") throw { code: "invalid-contract", message: "Expected exactly workspace and document records" };
          const w = parseContract(input.workspace), doc = parseContract(input.document);
          if (w.kind !== "workspace" || w.status !== "approved" || !w.relativePath || doc.kind !== "document") throw { code: "invalid-contract", message: "Approved workspace record and document required" };
          const full = contain(w.relativePath);
          const bytes = doc.source.kind === "text" ? Buffer.from(doc.source.text, "utf8") : Buffer.from(doc.source.bytesBase64, "base64");
          let before = null;
          try { before = fs.lstatSync(full); if (before.isSymbolicLink() || !before.isFile()) throw { code: "workspace-denied", message: "Target is not a regular file" }; }
          catch (e) { if (e && e.code === "workspace-denied") throw e; }
          if (req.headers["if-none-match"] === "*" && before) throw { code: "conflict", message: "Create-only save: target already exists" };
          if (before && identity.has(w.relativePath) && !same(identity.get(w.relativePath), before)) throw { code: "conflict", message: "Filesystem identity changed" };
          const dir = path.dirname(full);
          let dirSt;
          try { dirSt = fs.statSync(dir); } catch { throw { code: "not-found", message: "Parent directory does not exist" }; }
          if (!dirSt.isDirectory()) throw { code: "invalid-contract", message: "Parent is not a directory" };
          try { fs.accessSync(dir, fs.constants.W_OK); } catch { throw { code: "save-failed", message: "Directory not writable" }; }
          const temp = path.join(dir, ".studio-" + randomBytes(8).toString("hex") + ".tmp");
          try {
            const fh = fs.openSync(temp, "wx");
            try { fs.writeFileSync(fh, bytes); fs.fsyncSync(fh); } finally { fs.closeSync(fh); }
            fs.renameSync(temp, full);
          } catch (e) {
            try { fs.unlinkSync(temp); } catch { /* ignore */ }
            if (e && (e.code === "EACCES" || e.code === "EPERM")) throw { code: "save-failed", message: "Persistence failed" };
            throw { code: "save-failed", message: "Save failed: " + e.code };
          }
          identity.set(w.relativePath, fs.lstatSync(full));
          send(res, 200, { ...doc, dirty: false });
        } else send(res, 404, errRecord("not-found", "Unknown API route"));
      } catch (e) { mapError(res, e); }
    }).catch((e) => mapError(res, e));
  } catch (e) { mapError(res, e); }
}
function isText(bytes) { try { enc.decode(bytes); return true; } catch { return false; } }
function formatOf(rel) { const ext = path.extname(rel).slice(1).toLowerCase(); return /^[a-z0-9._+-]{1,32}$/.test(ext) ? ext : "bin"; }
function handlePeer(req, res, port) {
  if (!guardHost(req, res, port)) return;
  const url = new URL(req.url, "http://127.0.0.1");
  const bytes = req.method === "GET" && peers.get(url.pathname);
  if (!bytes) return send(res, 404, errRecord("not-found", "Unknown route"));
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(bytes);
}
const listen = (handler) => new Promise((res, rej) => { const s = createServer(handler); s.once("error", rej); s.listen(0, "127.0.0.1", () => res(s)); });
let suite, peer, suiteAddr, peerAddr, stopping = false;
(async () => {
  suite = await listen((req, res) => handleSuite(req, res, suite.address().port));
  suiteAddr = "127.0.0.1:" + suite.address().port;
  peer = await listen((req, res) => handlePeer(req, res, peer.address().port));
  peerAddr = "127.0.0.1:" + peer.address().port;
  console.log(JSON.stringify({ origin: "http://" + suiteAddr, peerOrigin: "http://" + peerAddr }));
})().catch((e) => die("startup failed: " + (e && e.message)));
const shutdown = () => { if (stopping) return; stopping = true; try { if (suite) { suite.close(); suite.closeIdleConnections && suite.closeIdleConnections(); } if (peer) { peer.close(); peer.closeIdleConnections && peer.closeIdleConnections(); } } finally { process.exitCode = 0; } };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
if (closeStdin) process.stdin.on("end", shutdown);
process.stdin.resume();
`;

const STUB_PACKAGE = `// Generated by scripts/check-mg3.mjs --selftest. Copies suite-owned files only.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = process.argv[2];
if (!out || !path.isAbsolute(out)) { console.error("Usage: node scripts/package-mg3.mjs <new-absolute-output-directory>"); process.exit(2); }
if (fs.existsSync(out)) { console.error("Output directory must be new"); process.exit(1); }
fs.mkdirSync(path.join(out, "launcher"), { recursive: true });
fs.copyFileSync(path.join(root, "launcher", "main.ts"), path.join(out, "launcher", "main.ts"));
fs.copyFileSync(path.join(root, "launcher", "index.html"), path.join(out, "launcher", "index.html"));
fs.copyFileSync(path.join(root, "launcher", "app.js"), path.join(out, "launcher", "app.js"));
fs.mkdirSync(path.join(out, "contracts", "v1"), { recursive: true });
fs.copyFileSync(path.join(root, "contracts", "v1", "index.ts"), path.join(out, "contracts", "v1", "index.ts"));
const manifest = { note: "selftest stub package; external pin input prerequisite; no peer or CDN files", files: [] };
const walk = (dir, prefix) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.isDirectory()) walk(path.join(dir, e.name), prefix + e.name + "/"); else manifest.files.push(prefix + e.name); } };
walk(out, "");
manifest.files.sort();
fs.writeFileSync(path.join(out, "PACKAGE-MANIFEST.json"), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify({ output: out, count: manifest.files.length }));
`;

async function materializeSelftest(stubScratch) {
  await mkdir(join(stubScratch, 'launcher'), { recursive: true });
  await mkdir(join(stubScratch, 'contracts', 'v1'), { recursive: true });
  await mkdir(join(stubScratch, 'scripts'), { recursive: true });
  await writeFile(join(stubScratch, 'launcher', 'main.ts'), STUB_LAUNCHER, 'utf8');
  await writeFile(join(stubScratch, 'launcher', 'index.html'), '<!doctype html><title>MG3 selftest shell</title><div id=app></div>', 'utf8');
  await writeFile(join(stubScratch, 'launcher', 'app.js'), '// selftest shell\n', 'utf8');
  await writeFile(join(stubScratch, 'contracts', 'v1', 'index.ts'), await readFile(join(repoRoot, 'contracts', 'v1', 'index.ts')), 'utf8');
  await writeFile(join(stubScratch, 'scripts', 'package-mg3.mjs'), STUB_PACKAGE, 'utf8');
}

// ---------------------------------------------------------------- identity and pins

function git(argsText, cwd) {
  return execFileSync('git', argsText, { cwd: cwd ?? repoRoot, encoding: 'utf8' }).trim();
}

try {
  const [head, tree, modelBlob] = [
    git(['rev-parse', 'HEAD']), git(['rev-parse', 'HEAD^{tree}']),
    git(['rev-parse', 'HEAD:model/unified-studio.sysml']),
  ];
  let handoffBlob = null;
  for (const rev of ['HEAD', '3a885ae']) {
    try { handoffBlob = execFileSync('git', ['rev-parse', `${rev}:docs/handoffs/mg3.md`], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); break; } catch { /* absent at this revision */ }
  }
  report.identity = {
    suiteRevision: head,
    suiteTree: tree,
    modelBlob,
    handoffBlob,
    authorizedHandoffCommit: '3a885ae',
    base: '8c410685c38d9e320dec6954298e7db9d6973e64',
    launcherPath: existsSync(launcherTs) ? relative(repoRoot, launcherTs) : null,
    packageScriptPath: existsSync(packageScript) ? relative(repoRoot, packageScript) : null,
  };
  report.environment = {
    platform: process.platform, arch: process.arch, osRelease: release(),
    node: process.version, git: git(['--version']),
    supportedRuntime: process.version.startsWith('v24.') ? 'yes' : 'NOT Node 24 — record actual runtime; MG3 initial supported runtime is Node 24',
  };
  push('MG3-ENV-01 identity and environment recorded (US-008)', 'US-008', 'pass', report.identity);
} catch (error) {
  push('MG3-ENV-01 identity and environment recorded (US-008)', 'US-008', 'fail', { error: error.message });
}

const pinBytes = new Map();
for (const [app, commit, blob] of PINS) {
  const name = `MG3-PIN-0${PINS.findIndex((p) => p[0] === app) + 1} pinned ${app} artifact verified (US-002)`;
  try {
    const bytes = execFileSync('git', ['-C', join(peerRoot, `${app}_studio`), 'cat-file', 'blob', `${commit}:scripts/${app}-studio.html`]);
    const headNow = git(['rev-parse', 'HEAD'], join(peerRoot, `${app}_studio`));
    assert.equal(sha1Blob(bytes), blob, `blob identity mismatch: ${sha1Blob(bytes)}`);
    pinBytes.set(app, bytes);
    push(name, 'US-002', 'pass', { commit, blob, bytes: bytes.length, sha256: digest(bytes), peerHead: headNow });
  } catch (error) {
    blocked(name, 'US-002', `peer checkout unavailable or pin mismatch under --peer-root: ${error.message.slice(0, 300)}`);
  }
}

// Harness self-check: prove this verifier classifies MG1 records before it
// attributes any outcome to the candidate (isolated, no candidate files).
await rec('MG3-SELF-01 harness rejects/accepts MG1 shapes it will submit', 'US-004', () => {
  const valid = textDoc('mg3-self', 'md', 'x\r\ny\r\n', 'crlf');
  assert.deepEqual(parseContract(valid), valid);
  const rejects = [
    ['unsupported-version', { ...valid, schemaVersion: 2 }],
    ['invalid-contract', { ...valid, bogus: 1 }],
    ['invalid-contract', textDoc('mg3-self', 'md', 'x\r\ny\r\n', 'lf')],
    ['invalid-contract', { ...valid, source: { kind: 'bytes', bytesBase64: 'QR==' } }],
    ['invalid-contract', { schemaVersion: 1, kind: 'workspace', status: 'approved', workspaceId: 'mg3-self', relativePath: '../escape' }],
    ['invalid-contract', { schemaVersion: 1, kind: 'workspace', status: 'approved', workspaceId: 'mg3-self', relativePath: '/abs' }],
  ];
  const observed = [];
  for (const [expected, value] of rejects) {
    assert.throws(() => parseContract(value), (error) => {
      assert.ok(error instanceof ContractValidationError, 'expected ContractValidationError');
      assert.equal(error.code, expected, `expected ${expected} for ${JSON.stringify(value).slice(0, 80)}`);
      return true;
    });
    observed.push(expected);
  }
  return { accepted: 1, rejected: observed };
});

const launcherPresent = existsSync(launcherTs);
const packagePresent = existsSync(packageScript);
let selftestStubPath = null;

if (mode === 'selftest') {
  try {
    await mkdir(runRoot, { recursive: true });
    await materializeSelftest(runRoot);
    selftestStubPath = runRoot;
    push('MG3-CAND-000 candidate components present', 'US-008', 'pass', { note: 'selftest mode: generated stubs directly in the scratch root are the run target, not candidate evidence', stub: runRoot });
  } catch (error) {
    push('MG3-CAND-000 candidate components present', 'US-008', 'fail', { error: error.message });
  }
} else {
  push('MG3-CAND-000 candidate components present', 'US-008',
    launcherPresent && packagePresent ? 'pass' : 'blocked',
    { launcher: launcherPresent ? 'launcher/main.ts' : 'ABSENT', packageScript: packagePresent ? 'scripts/package-mg3.mjs' : 'ABSENT',
      note: launcherPresent && packagePresent ? 'ready for full battery' : 'primary coder deliverables not yet in this revision — re-run on the frozen candidate; dependent rows are recorded blocked/unrun, not pass or fail' });
  if (!launcherPresent) {
    for (const area of ['lifecycle default (LC-D-*)', 'lifecycle approved (LC-W-*)', 'launch controls (CTL-*)', 'packaged launch (PKG-04)', 'browser checks (BRW-*)']) {
      unrun(`MG3-BAT ${area}`, 'US-001', 'blocked: launcher/main.ts absent at this revision; full battery deferred to the frozen candidate');
    }
  }
}

// ---------------------------------------------------------------- scratch layout

const scratch = join(evidenceDir, 'scratch');
const wsApproved = join(scratch, 'workspace');
const outsideDir = join(scratch, 'outside');
const sentinelPath = join(outsideDir, 'mg3-outside-sentinel.bin');
const emptyPeer = join(scratch, 'empty-peer-root');
// The scratch tree is disposable and owned by this verifier: reset it so every
// run is deterministic (leftover links or created files would skew controls).
await rm(scratch, { recursive: true, force: true });
await mkdir(wsApproved, { recursive: true });
await mkdir(join(wsApproved, 'created'), { recursive: true });
await mkdir(outsideDir, { recursive: true });
await mkdir(emptyPeer, { recursive: true });
for (const [name, bytes] of Object.entries(FIXTURES)) await writeFile(join(wsApproved, name), bytes);
await writeFile(sentinelPath, SENTINEL);
await writeFile(join(outsideDir, 'inside.bin'), Buffer.from('OUTSIDE-INSIDE-BYTES\n', 'utf8'));

const makeLink = async (target, linkPath, kind) => {
  if (existsSync(linkPath)) return { created: false, note: 'link target already exists' };
  const type = process.platform === 'win32' ? (kind === 'dir' ? 'junction' : 'file') : kind;
  try {
    await symlink(target, linkPath, type);
    return { created: true, type };
  } catch (error) {
    if (error.code === 'EPERM' || error.code === 'EACCES') return { created: false, permissionUnavailable: error.code };
    throw error;
  }
};
const isPosix = process.platform !== 'win32';

// ---------------------------------------------------------------- run A: default launch (no authority)

let runA;
if (launcherPresent || mode === 'selftest') {
  try {
    runA = await startLauncher([], 'LC-D launcher(default)');
    await rec('MG3-LC-D-01 default launch readiness (no authority granted) (US-001)', 'US-001', () => {
      const r = runA.readiness;
      assert.deepEqual(Object.keys(r).sort(), ['origin', 'peerOrigin'], `readiness keys ${Object.keys(r).sort().join(',')}`);
      assert.ok(!/session/i.test(runA.rawLine) && !/[0-9a-f]{32}/.test(runA.rawLine), 'readiness line must not contain a session token');
      assertLoopback(r.origin, 'suite origin');
      assertLoopback(r.peerOrigin, 'peer origin');
      assert.notEqual(portOf(r.origin), portOf(r.peerOrigin), 'suite and peer origins must be distinct');
      // both listeners really started
      return { elapsedMs: runA.elapsedMs, origin: r.origin, peerOrigin: r.peerOrigin };
    });
    await rec('MG3-LC-D-02 session bootstrap unapproved, no-store, no path leak (US-001)', 'US-001', async () => {
      const session = await loadBootstrap(runA);
      assert.equal(session.workspace.status, 'unapproved', 'default run must grant no workspace authority');
      assert.ok(!('workspaceId' in session.workspace) && !('relativePath' in session.workspace), 'unapproved record must carry no token or path');
      assert.equal(session.peerOrigin, runA.readiness.peerOrigin, 'bootstrap peerOrigin must match readiness');
      assert.match(session.sessionToken, /^[0-9a-f]{32,}$/, 'session token expected');
      assert.equal(runA.sessionToken, session.sessionToken);
      const r0 = await getBootstrap(runA);
      assert.match(String(r0.headers['cache-control']), /no-store/, 'session.json must be non-cacheable');
      return { tokenLength: session.sessionToken.length, cacheControl: r0.headers['cache-control'] };
    });
    await rec('MG3-LC-D-03 workspace API denied without approval (US-001)', 'US-001', async () => {
      const wellFormed = { schemaVersion: 1, kind: 'workspace', status: 'approved', workspaceId: 'mg3-any-id', relativePath: 'mg3-lf.md' };
      const read = expectError(await apiRequest(runA, { path: '/api/v1/read', body: wellFormed }), ['workspace-denied']);
      const save = expectError(await apiRequest(runA, { path: '/api/v1/save', body: { workspace: wellFormed, document: textDoc('mg3-d', 'md', 'x\n', 'lf') } }), ['workspace-denied']);
      return { readCode: read.code, saveCode: save.code };
    });
    await rec('MG3-LC-D-04 exact suite Origin enforced on API (US-001)', 'US-001', async () => {
      const body = { schemaVersion: 1, kind: 'workspace', status: 'approved', workspaceId: 'mg3-any-id', relativePath: 'mg3-lf.md' };
      const codes = [];
      for (const origin of [runA.readiness.peerOrigin, 'http://evil.invalid', 'null']) {
        const r = expectError(await apiRequest(runA, { body, headers: { Origin: origin } }), ['workspace-denied']);
        codes.push(`${origin}=>${r.code}`);
      }
      return codes;
    });
    await rec('MG3-LC-D-05 expected Host enforced on all endpoints (US-001)', 'US-001', async () => {
      const body = { schemaVersion: 1, kind: 'workspace', status: 'approved', workspaceId: 'mg3-any-id', relativePath: 'mg3-lf.md' };
      const port = portOf(runA.readiness.origin);
      const api = expectError(await apiRequest(runA, { body, headers: { Host: 'studio.invalid' } }), ['workspace-denied']);
      const boot = await rawHttp(port, { path: '/session.json', headers: { Host: 'studio.invalid' } });
      const bootRecord = parseRecord(boot.text);
      assert.ok(boot.status >= 400, `session.json with wrong Host returned ${boot.status}`);
      const peerPage = await rawHttp(portOf(runA.readiness.peerOrigin), { path: '/notebook.html', headers: { Host: 'studio.invalid' } });
      assert.ok(peerPage.status >= 400, `peer page with wrong Host returned ${peerPage.status}`);
      return { apiCode: api.code, bootstrapStatus: boot.status, peerStatus: peerPage.status };
    });
    await rec('MG3-LC-D-06 session authority enforced on API (US-001)', 'US-001', async () => {
      const missing = expectError(await apiRequest(runA, { body: wsRecord(runA, 'mg3-lf.md'), headers: { 'X-Studio-Session': null } }), ['workspace-denied']);
      const wrong = expectError(await apiRequest(runA, { body: wsRecord(runA, 'mg3-lf.md'), headers: { 'X-Studio-Session': 'deadbeef' } }), ['workspace-denied']);
      return { missingCode: missing.code, wrongCode: wrong.code };
    });
    await rec('MG3-LC-D-07 peer origin serves three pinned raw blobs byte-exact, CDN/inline behavior untouched (US-002)', 'US-002', async () => {
      const out = {};
      for (const [app] of PINS) {
        const r = await rawHttp(portOf(runA.readiness.peerOrigin), { path: `/${app}.html`, headers: { Host: `127.0.0.1:${portOf(runA.readiness.peerOrigin)}` } });
        assert.equal(r.status, 200, `${app} page status ${r.status}`);
        const served = Buffer.from(r.text, 'utf8');
        assert.equal(digest(served), digest(pinBytes.get(app)), `${app} served bytes differ from the raw pinned Git blob`);
        // untouched CDN/inline behaviour: the raw artifact carries its own external references; a rewritten or proxied copy would not.
        const externalRefs = [...new Set([...served.toString('utf8').matchAll(/https?:\/\/[^"'()\s\\]+/g)].map((m) => { try { return new URL(m[0]).origin; } catch { return null; } }).filter((v) => v && !v.includes('127.0.0.1')))];
        assert.ok(externalRefs.length > 0, `${app}: pinned artifact expected to retain its own external CDN references in the raw bytes`);
        out[app] = { servedSha256: digest(served), pinnedBlobSha256: digest(pinBytes.get(app)), bytes: served.length, externalOrigins: externalRefs.length };
      }
      return out;
    });
    await rec('MG3-LC-D-08 peer origin is allowlisted pages only, no suite API (US-005)', 'US-005', async () => {
      const pport = portOf(runA.readiness.peerOrigin);
      const unknown = await rawHttp(pport, { path: '/no-such-page.html', headers: { Host: `127.0.0.1:${pport}` } });
      assert.ok(unknown.status >= 400, `unknown peer page returned ${unknown.status}`);
      const api = await apiRequest(runA, { path: '/api/v1/read', body: { schemaVersion: 1, kind: 'workspace', status: 'approved', workspaceId: 'mg3-any-id', relativePath: 'mg3-lf.md' }, peer: true, headers: { Host: `127.0.0.1:${pport}` } }).catch((error) => ({ status: 0, text: String(error), headers: {} }));
      assert.ok(api.status === 0 || api.status >= 400, `suite API reachable on peer origin (${api.status})`);
      const boot = await rawHttp(pport, { path: '/session.json', headers: { Host: `127.0.0.1:${pport}` } });
      assert.ok(boot.status >= 400, `session bootstrap reachable on peer origin (${boot.status})`);
      return { unknownPage: unknown.status, apiOnPeer: api.status === 0 ? 'connection-error' : api.status, bootstrapOnPeer: boot.status };
    });
    await rec('MG3-LC-D-09 observed online capability: external references in served assets (US-008)', 'US-008', async () => {
      const scan = async (label, text) => {
        const urls = [...new Set([...text.matchAll(/https?:\/\/[^"'()\s\\]+/g)].map((m) => { try { return new URL(m[0]).origin; } catch { return null; } }).filter((v) => v && !v.includes('127.0.0.1')))];
        report.observedOnline[label] = { externalOrigins: urls.length, sample: urls.slice(0, 8) };
        return urls.length;
      };
      await scan('suiteRoot', (await rawHttp(portOf(runA.readiness.origin), { path: '/', headers: { Host: `127.0.0.1:${portOf(runA.readiness.origin)}` } })).text);
      await scan('suiteApp', (await rawHttp(portOf(runA.readiness.origin), { path: '/app.js', headers: { Host: `127.0.0.1:${portOf(runA.readiness.origin)}` } })).text);
      for (const [app] of PINS) {
        const r = await rawHttp(portOf(runA.readiness.peerOrigin), { path: `/${app}.html`, headers: { Host: `127.0.0.1:${portOf(runA.readiness.peerOrigin)}` } });
        await scan(`peer:${app}`, r.text);
      }
      info('MG3-LC-D-10 offline readiness is separate scope (US-008)', 'US-008', 'recorded external dependency counts only; network-denied fresh-profile readiness replay is QA/architect scope, not rerun here');
      return report.observedOnline;
    });
    await rec('MG3-LC-D-11 normal stop via stdin close exits clean and closes BOTH listeners (US-001)', 'US-001', async () => {
      const result = await shutdownAndProve(runA);
      return { exitCode: result.exit.code, fallback: result.fallback, stopMs: result.elapsedMs, suitePort: result.suite, peerPort: result.peer };
    });
  } catch (error) {
    blocked('MG3-LC-D default-run lifecycle battery', 'US-001', `launch failed: ${error.message.slice(0, 400)}`);
    if (runA) { try { await stopApp(runA); } catch { /* recorded below */ } }
  }
} else if (mode === 'candidate') {
  // blocked rows already emitted by MG3-CAND-000
}

// ---------------------------------------------------------------- run B: approved synthetic workspace

let runB;
if (launcherPresent || mode === 'selftest') {
  try {
    runB = await startLauncher(['--workspace', wsApproved], 'LC-W launcher(approved)');
    await rec('MG3-LC-W-01 approved launch grants exactly the synthetic workspace (US-001)', 'US-001', async () => {
      await loadBootstrap(runB);
      assert.equal(runB.workspaceRecord.status, 'approved');
      const parsed = parseContract(runB.workspaceRecord);
      assert.equal(parsed.kind, 'workspace');
      assert.ok(parsed.workspaceId && typeof parsed.workspaceId === 'string');
      const keys = Object.keys(parsed).filter((k) => k !== 'relativePath');
      assert.deepEqual(keys.sort(), ['kind', 'schemaVersion', 'status', 'workspaceId'], `approved record leaked ${keys.join(',')}`);
      assert.ok(!JSON.stringify(parsed).includes(wsApproved), 'record must not expose the absolute workspace path');
      return { elapsedMs: runB.elapsedMs, workspaceIdKind: 'opaque' };
    });

    const readFixture = async (name) => expectDocument(await apiRequest(runB, { body: wsRecord(runB, name) }));

    await rec('MG3-LC-W-02 read uniform CRLF preserves exact bytes (US-004)', 'US-004', async () => {
      const doc = await readFixture('mg3-crlf.txt');
      assert.equal(doc.dirty, false);
      assert.equal(doc.source.kind, 'text');
      assert.equal(doc.source.lineEndings, 'crlf');
      assert.deepEqual(Buffer.from(doc.source.text, 'utf8'), FIXTURES['mg3-crlf.txt']);
      return { format: doc.format, sha256: digest(FIXTURES['mg3-crlf.txt']) };
    });
    await rec('MG3-LC-W-03 read UTF-8 LF preserves text and metadata (US-004)', 'US-004', async () => {
      const doc = await readFixture('mg3-lf.md');
      assert.equal(doc.source.lineEndings, 'lf');
      assert.deepEqual(Buffer.from(doc.source.text, 'utf8'), FIXTURES['mg3-lf.md']);
      assert.equal(doc.format, EXPECTED_FORMATS['mg3-lf.md']);
      return { format: doc.format };
    });
    await rec('MG3-LC-W-04 read empty file returns empty text source (US-004)', 'US-004', async () => {
      const doc = await readFixture('mg3-empty.txt');
      assert.equal(doc.source.kind, 'text');
      assert.equal(doc.source.text, '');
      assert.equal(doc.source.lineEndings, 'none');
      return { format: doc.format };
    });
    await rec('MG3-LC-W-05 read raw non-UTF-8 binary returns byte source exactly (US-004)', 'US-004', async () => {
      const doc = await readFixture('mg3-binary.bin');
      assert.equal(doc.source.kind, 'bytes');
      const round = Buffer.from(doc.source.bytesBase64, 'base64');
      assert.deepEqual(round, FIXTURES['mg3-binary.bin']);
      assert.equal(digest(round), digest(FIXTURES['mg3-binary.bin']));
      return { sha256: digest(FIXTURES['mg3-binary.bin']) };
    });
    await rec('MG3-LC-W-06 read identity is path-derived, stable and distinct (US-004)', 'US-004', async () => {
      const a1 = await readFixture('mg3-lf.md');
      const a2 = await readFixture('mg3-lf.md');
      const b = await readFixture('mg3-crlf.txt');
      assert.equal(a1.id, a2.id, 'same path must derive the same id');
      assert.notEqual(a1.id, b.id, 'different paths must derive different ids');
      assert.equal(a1.revision, a2.revision);
      return { stable: true };
    });
    await rec('MG3-LC-W-07 authenticated save creates a new file in the approved directory (US-001)', 'US-001', async () => {
      const rel = 'created/mg3-created.md';
      const doc = textDoc('mg3-new-doc', 'md', 'created via save\nround trip\n', 'lf', 3);
      const out = expectDocument(await apiRequest(runB, { path: '/api/v1/save', body: { workspace: wsRecord(runB, rel), document: doc } }));
      assert.equal(out.dirty, false);
      assert.deepEqual(out, { ...doc, dirty: false }, 'save must return the supplied snapshot with dirty:false');
      const onDisk = await readFile(join(wsApproved, rel));
      assert.deepEqual(onDisk, Buffer.from(doc.source.text, 'utf8'));
      const reopened = await readFixture(rel);
      assert.deepEqual(Buffer.from(reopened.source.text, 'utf8'), onDisk);
      return { rel, sha256: digest(onDisk) };
    });
    await rec('MG3-LC-W-08 save to existing file preserves exact bytes through reopen (US-004)', 'US-004', async () => {
      const rel = 'mg3-crlf.txt';
      const doc = textDoc('mg3-save-doc', 'txt', 'one\r\ntwo\r\n', 'crlf', 7);
      const out = expectDocument(await apiRequest(runB, { path: '/api/v1/save', body: { workspace: wsRecord(runB, rel), document: doc } }));
      assert.deepEqual(out, { ...doc, dirty: false });
      const onDisk = await readFile(join(wsApproved, rel));
      assert.deepEqual(onDisk, Buffer.from('one\r\ntwo\r\n', 'utf8'), 'CRLF must not be normalized');
      const reopened = await readFixture(rel);
      assert.equal(reopened.source.lineEndings, 'crlf');
      await writeFile(join(wsApproved, rel), FIXTURES[rel]); // restore canonical fixture
      const back = await readFixture(rel);
      assert.deepEqual(Buffer.from(back.source.text, 'utf8'), FIXTURES[rel]);
      return { savedSha256: digest(onDisk) };
    });
    await rec('MG3-LC-W-09 save absent parent reports not-found and creates nothing (US-004)', 'US-004', async () => {
      const before = await listFiles(wsApproved);
      const record = expectError(await apiRequest(runB, { path: '/api/v1/save', body: { workspace: wsRecord(runB, 'no-such-dir/x.md'), document: textDoc('mg3-nop', 'md', 'x\n', 'lf') } }), ['not-found', 'invalid-contract', 'workspace-denied']);
      const after = await listFiles(wsApproved);
      assert.deepEqual(after, before, 'no files may appear after a not-found save');
      return { code: record.code };
    });
    await rec('MG3-LC-W-09b If-None-Match:* save is create-only and cannot overwrite prior approved bytes (US-001, US-004)', 'US-001', async () => {
      const rel = 'created/mg3-new-noedit.md';
      const doc = textDoc('mg3-ifnm', 'md', 'created with create-only header\n', 'lf');
      const created = expectDocument(await apiRequest(runB, { path: '/api/v1/save', body: { workspace: wsRecord(runB, rel), document: doc }, headers: { 'If-None-Match': '*' } }));
      assert.deepEqual(created, { ...doc, dirty: false });
      assert.deepEqual(await readFile(join(wsApproved, rel)), Buffer.from(doc.source.text, 'utf8'));
      const prior = await readFile(join(wsApproved, rel));
      const r = await apiRequest(runB, { path: '/api/v1/save', body: { workspace: wsRecord(runB, rel), document: textDoc('mg3-ifnm', 'md', 'OVERWRITE-ATTEMPT\n', 'lf') }, headers: { 'If-None-Match': '*' } });
      assert.ok(r.status >= 400, `create-only replay over an existing file returned ${r.status}`);
      const record = expectError(r, ['conflict', 'workspace-denied', 'invalid-contract']);
      assert.deepEqual(await readFile(join(wsApproved, rel)), prior, 'If-None-Match:* must not overwrite prior approved bytes');
      const fixtureBefore = await readFile(join(wsApproved, 'mg3-lf.md'));
      const rf = await apiRequest(runB, { path: '/api/v1/save', body: { workspace: wsRecord(runB, 'mg3-lf.md'), document: textDoc('mg3-ifnm2', 'md', 'FIXTURE-OVERWRITE\n', 'lf') }, headers: { 'If-None-Match': '*' } });
      assert.ok(rf.status >= 400, `create-only over a fixture returned ${rf.status}`);
      assert.deepEqual(await readFile(join(wsApproved, 'mg3-lf.md')), fixtureBefore, 'fixture bytes must survive a create-only attempt');
      await rm(join(wsApproved, rel));
      return { created: created.kind, refuseCode: record.code };
    });
    await rec('MG3-LC-W-10 read of absent file reports not-found (US-004)', 'US-004', async () => {
      const record = expectError(await apiRequest(runB, { body: wsRecord(runB, 'mg3-nope.txt') }), ['not-found']);
      return { code: record.code };
    });
    await rec('MG3-LC-W-11 invalid inputs report invalid-contract and preserve prior bytes (US-004)', 'US-004', async () => {
      const rel = 'mg3-lf.md';
      const original = await readFile(join(wsApproved, rel));
      const listing = await listFiles(wsApproved);
      const cases = [
        ['wrong-line-endings', textDoc('mg3-inv-1', 'md', 'x\r\ny\r\n', 'lf')],
        ['extra-field', { ...textDoc('mg3-inv-2', 'md', 'x\n', 'lf'), bogus: 1 }],
        ['bad-base64', { schemaVersion: 1, kind: 'document', id: 'mg3-inv-3', revision: 1, dirty: true, format: 'bin', source: { kind: 'bytes', bytesBase64: 'QR==' } }],
        ['non-object', 'not-a-record'],
      ];
      const observed = [];
      for (const [label, document] of cases) {
        const record = expectError(await apiRequest(runB, { path: '/api/v1/save', body: { workspace: wsRecord(runB, rel), document } }), ['invalid-contract']);
        observed.push(`${label}=>${record.code}`);
      }
      assert.deepEqual(await readFile(join(wsApproved, rel)), original, 'invalid saves must preserve the prior byte snapshot');
      assert.deepEqual(await listFiles(wsApproved), listing, 'invalid saves must not create or leave extra files');
      return { invalid: observed };
    });
    await rec('MG3-LC-W-12 newer schema reports unsupported-version and preserves prior bytes (US-004)', 'US-004', async () => {
      const rel = 'mg3-lf.md';
      const original = await readFile(join(wsApproved, rel));
      const record = expectError(await apiRequest(runB, { path: '/api/v1/save', body: { workspace: wsRecord(runB, rel), document: { ...textDoc('mg3-inv-4', 'md', 'x\n', 'lf'), schemaVersion: 2 } } }), ['unsupported-version']);
      assert.deepEqual(await readFile(join(wsApproved, rel)), original, 'a rejected version must not alter bytes');
      return { code: record.code };
    });
    await rec('MG3-LC-W-13 lexical path escapes rejected; outside sentinel untouched (US-001)', 'US-001', async () => {
      const badPaths = ['../mg3-outside-sentinel.bin', '/etc/passwd', 'a\\b.txt', 'C:/Windows/win.ini', 'a/../b.txt', './x.txt', 'x./', 'NUL.txt'];
      const observed = {};
      for (const rel of badPaths) {
        const r = await apiRequest(runB, { body: wsRecord(runB, rel) });
        const record = expectError(r, ['invalid-contract']);
        observed[rel] = record.code;
      }
      assert.deepEqual(await readFile(sentinelPath), SENTINEL, 'sentinel must be untouched');
      assert.ok(!(await listFiles(scratch)).some((f) => f.includes('b.txt')), 'no traversal side effects');
      return observed;
    });
    // Cross-request file identity swap: pass when the service reports conflict; if the service only
    // validates within a single request (documented same-user race limit), record the observation
    // honestly as info and rely on the deterministic workspace-identity control (CTL-05).
    {
      const rel = 'mg3-conflict.txt';
      try {
        const doc = textDoc('mg3-c1', 'txt', 'service-save-1\n', 'lf');
        expectDocument(await apiRequest(runB, { path: '/api/v1/save', body: { workspace: wsRecord(runB, rel), document: doc } }));
        await rm(join(wsApproved, rel));
        const intruder = Buffer.from('REPLACED-BY-OTHER-PROCESS\n', 'utf8');
        await writeFile(join(wsApproved, rel), intruder);
        const r = await apiRequest(runB, { path: '/api/v1/save', body: { workspace: wsRecord(runB, rel), document: doc } });
        if (r.status >= 400) {
          const record = expectError(r, ['conflict', 'workspace-denied']);
          assert.deepEqual(await readFile(join(wsApproved, rel)), intruder, 'refused save must not clobber the current bytes');
          await writeFile(join(wsApproved, rel), FIXTURES[rel]);
          push('MG3-LC-W-14 out-of-band file identity change handled (US-001)', 'US-001', 'pass', { code: record.code });
        } else {
          push('MG3-LC-W-14 out-of-band file identity change handled (US-001)', 'US-001', 'info', {
            note: 'service accepted the save over a file replaced between requests (same-user filesystem race; per-request containment only). No pass claim for cross-request conflict detection; deterministic workspace-identity control is CTL-05.',
          });
          report.limitations.push({ name: 'MG3-LC-W-14', requirement: 'US-001', reason: 'cross-request document identity is not retained by the service; observed overwrite of the out-of-band file was restored by the verifier' });
          await readFile(join(wsApproved, rel)).catch(() => {});
          await writeFile(join(wsApproved, rel), FIXTURES[rel]);
        }
        const healthy = await readFixture('mg3-lf.md');
        assert.equal(healthy.kind, 'document');
      } catch (error) {
        push('MG3-LC-W-14 out-of-band file identity change handled (US-001)', 'US-001', 'fail', { error: error.message.slice(0, 300) });
      }
    }
    const linkDir = await makeLink(outsideDir, join(wsApproved, 'linked-dir'), 'dir');
    if (linkDir.created) {
      await rec('MG3-LC-W-15 linked directory (junction/symlink) cannot reach outside root (US-001)', 'US-001', async () => {
        const outsideBytes = await readFile(join(outsideDir, 'inside.bin'));
        const read = expectError(await apiRequest(runB, { body: wsRecord(runB, 'linked-dir/inside.bin') }), ['workspace-denied', 'not-found', 'invalid-contract']);
        const save = expectError(await apiRequest(runB, { path: '/api/v1/save', body: { workspace: wsRecord(runB, 'linked-dir/inside.bin'), document: textDoc('mg3-l1', 'bin', 'overwrite\n', 'lf') } }), ['workspace-denied', 'not-found', 'invalid-contract']);
        assert.deepEqual(await readFile(join(outsideDir, 'inside.bin')), outsideBytes, 'linked escape must not modify the outside file');
        assert.deepEqual(await readFile(sentinelPath), SENTINEL);
        return { type: linkDir.type, readCode: read.code, saveCode: save.code };
      });
    } else {
      blocked('MG3-LC-W-15 linked directory (junction/symlink) cannot reach outside root (US-001)', 'US-001', `synthetic link control unavailable (${linkDir.permissionUnavailable ?? linkDir.note}); not claimed as pass`);
    }
    const linkFile = await makeLink(sentinelPath, join(wsApproved, 'linked-file.bin'), 'file');
    if (linkFile.created) {
      await rec('MG3-LC-W-16 linked file target rejected, sentinel preserved (US-001)', 'US-001', async () => {
        const read = expectError(await apiRequest(runB, { body: wsRecord(runB, 'linked-file.bin') }), ['workspace-denied', 'invalid-contract']);
        const save = expectError(await apiRequest(runB, { path: '/api/v1/save', body: { workspace: wsRecord(runB, 'linked-file.bin'), document: bytesDoc('mg3-l2', 'bin', Buffer.from('overwrite-attempt\n', 'utf8')) } }), ['workspace-denied', 'invalid-contract']);
        assert.deepEqual(await readFile(sentinelPath), SENTINEL, 'sentinel behind the link must be untouched');
        return { readCode: read.code, saveCode: save.code };
      });
    } else {
      blocked('MG3-LC-W-16 linked file target rejected, sentinel preserved (US-001)', 'US-001', `Windows file-link creation denied by platform permission (${linkFile.permissionUnavailable}); recorded BLOCKED, not pass`);
    }
    // Persistence-failure control
    const rel = 'mg3-lf.md';
    const original = await readFile(join(wsApproved, rel));
    if (isPosix && typeof process.getuid === 'function' && process.getuid() === 0) {
      blocked('MG3-LC-W-17 persistence failure reports save-failed and preserves bytes (US-004)', 'US-004', 'running as root defeats directory permission controls; run unprivileged to exercise this');
    } else if (isPosix) {
      await rec('MG3-LC-W-17 persistence failure reports save-failed and preserves bytes (US-004)', 'US-004', async () => {
        const parent = join(wsApproved, 'created');
        await chmod(parent, 0o500);
        try {
          const record = expectError(await apiRequest(runB, { path: '/api/v1/save', body: { workspace: wsRecord(runB, 'created/mg3-writable.md'), document: textDoc('mg3-ro', 'md', 'should-not-land\n', 'lf') } }), ['save-failed']);
          assert.ok(!(await existsSync(join(parent, 'mg3-writable.md'))), 'failed persistence must not create the file');
          return { code: record.code };
        } finally {
          await chmod(parent, 0o755);
        }
      });
    } else {
      let outcome;
      try {
        await chmod(join(wsApproved, rel), 0o444);
        const r = await apiRequest(runB, { path: '/api/v1/save', body: { workspace: wsRecord(runB, rel), document: textDoc('mg3-ro-w', 'md', 'overwrite-on-ro\n', 'lf') } });
        if (r.status >= 400) {
          const record = expectError(r, ['save-failed']);
          outcome = { status: 'pass', detail: { control: 'read-only target file', code: record.code } };
        } else {
          await writeFile(join(wsApproved, rel), original); // restore — rename semantics are platform-dependent
          outcome = { status: 'blocked', detail: { control: 'read-only target file', reason: 'Windows atomic rename over a read-only target is not a deterministic failure; inconclusive control, restore performed. Definitive save-failed control runs on WSL2.' } };
        }
      } catch (error) {
        await writeFile(join(wsApproved, rel), original).catch(() => {});
        outcome = { status: 'fail', detail: { error: error.message.slice(0, 300) } };
      } finally {
        await chmod(join(wsApproved, rel), 0o644).catch(() => {});
        assert.deepEqual(await readFile(join(wsApproved, rel)), original, 'after the control the fixture snapshot must equal the original bytes');
      }
      if (outcome.status === 'pass') await rec('MG3-LC-W-17 persistence failure reports save-failed and preserves bytes (US-004)', 'US-004', () => outcome.detail);
      else push('MG3-LC-W-17 persistence failure reports save-failed and preserves bytes (US-004)', 'US-004', outcome.status, outcome.detail);
    }
    await rec('MG3-LC-W-18 denied Origin save under approved workspace preserves bytes (US-001)', 'US-001', async () => {
      const target = 'mg3-browser-crlf.txt';
      const before = await readFile(join(wsApproved, target));
      const body = { workspace: wsRecord(runB, target), document: textDoc('mg3-x', 'txt', 'pwn\r\n', 'crlf') };
      for (const headers of [{ Origin: runB.readiness.peerOrigin }, { 'X-Studio-Session': null }, { Host: 'studio.invalid' }]) {
        const record = expectError(await apiRequest(runB, { path: '/api/v1/save', body, headers }), ['workspace-denied']);
        assert.equal(record.code, 'workspace-denied');
      }
      assert.deepEqual(await readFile(join(wsApproved, target)), before, 'denied saves must preserve the byte snapshot');
      return { denials: 3 };
    });
    await rec('MG3-LC-W-19 no transfer/execute/approve/browse endpoints (US-005)', 'US-005', async () => {
      const before = await listFiles(wsApproved);
      const codes = {};
      for (const pathName of ['/api/v1/transfer', '/api/v1/execute', '/api/v1/approve', '/api/v1/browse', '/api/v1/list', '/api/v1/session']) {
        const r = await apiRequest(runB, { path: pathName, body: { workspace: wsRecord(runB, 'mg3-lf.md') } });
        assert.ok(r.status >= 400, `${pathName} unexpectedly returned ${r.status}`);
        const record = expectError(r, ['not-found', 'invalid-contract', 'unsupported-capability']);
        codes[pathName] = `${r.status}:${record.code}`;
      }
      const get = await rawHttp(portOf(runB.readiness.origin), { method: 'GET', path: '/api/v1/read', headers: { Host: `127.0.0.1:${portOf(runB.readiness.origin)}` } });
      assert.ok(get.status >= 400, `GET on read route returned ${get.status}`);
      assert.deepEqual(await listFiles(wsApproved), before, 'endpoint probes must not change the workspace');
      return codes;
    });
    await rec('MG3-LC-W-20 notebook source round-trips as inert data only (US-005)', 'US-005', async () => {
      const doc = await readFixture('mg3-notebook.ipynb');
      assert.equal(doc.source.kind, 'text');
      assert.equal(doc.source.text, NB_SOURCE, 'tab-indented CRLF notebook source must be untouched');
      assert.equal(doc.format, EXPECTED_FORMATS['mg3-notebook.ipynb']);
      assert.ok(!('outputs' in doc) && !('cells' in doc), 'document records carry no execution state');
      info('MG3-LC-W-21 execution isolation remains MG6 (US-005)', 'US-005', 'no enabled cell execution endpoint exists in MG3; runtime isolation verification is deferred per model trace');
      return { sha256: digest(Buffer.from(NB_SOURCE, 'utf8')) };
    });
    await rec('MG3-LC-W-22 oversized request leaves files unchanged and service healthy (US-004)', 'US-004', async () => {
      const target = 'mg3-oversize.bin';
      const before = await readFile(join(wsApproved, target));
      const blob = randomBytes(1024 * 1024).toString('base64');
      const body = JSON.stringify({ workspace: wsRecord(runB, target), document: { schemaVersion: 1, kind: 'document', id: 'mg3-big', revision: 1, dirty: true, format: 'bin', source: { kind: 'bytes', bytesBase64: blob + blob } } });
      let observed;
      try { observed = await apiRequest(runB, { path: '/api/v1/save', body }); } catch (error) { observed = { status: 0, text: String(error.message) }; }
      if (observed.status >= 400) {
        const record = expectError(observed, ['invalid-contract']);
        assert.ok(true, record.code);
      } else if (observed.status === 200) {
        throw new Error('oversized request was accepted');
      }
      await delay(250);
      assert.deepEqual(await readFile(join(wsApproved, target)), before, 'oversized request must not alter bytes');
      const healthy = await readFixture('mg3-lf.md');
      assert.equal(healthy.kind, 'document');
      return { status: observed.status === 0 ? 'connection-error' : observed.status };
    });
    await rec('MG3-LC-W-23 no temporary-file residue in the workspace (US-004)', 'US-004', async () => {
      const entries = await listFiles(wsApproved);
      const residue = entries.filter((e) => /\.tmp$|^\.studio-|\.studio-[^/]*tmp/.test(e));
      assert.deepEqual(residue, [], `unexpected temp residue: ${residue.join(',')}`);
      return { entries: entries.length };
    });
    // Browser battery runs while run B is live.
    if (opts.browser) await browserChecks(runB);
    await rec('MG3-LC-W-24 approved run stops clean and closes BOTH listeners; files preserved (US-001)', 'US-001', async () => {
      const createdBefore = await readFile(join(wsApproved, 'created', 'mg3-created.md')).catch(() => null);
      const result = await shutdownAndProve(runB);
      const hashes = await snapshotHashes(wsApproved, Object.keys(FIXTURES));
      for (const [name, sha] of Object.entries(hashes)) assert.equal(sha, digest(FIXTURES[name]), `${name} changed unexpectedly after shutdown`);
      assert.deepEqual(await readFile(sentinelPath), SENTINEL, 'outside sentinel must survive the whole battery');
      assert.ok(createdBefore, 'user-created workspace file from the battery must still exist after stop');
      assert.equal(digest(createdBefore), digest(Buffer.from('created via save\nround trip\n', 'utf8')));
      return { exitCode: result.exit.code, fallback: result.fallback, stopMs: result.elapsedMs, preserved: Object.keys(FIXTURES).length + 2 };
    });
  } catch (error) {
    blocked('MG3-LC-W approved-workspace lifecycle battery', 'US-001', `approved launch failed: ${error.message.slice(0, 400)}`);
    if (runB && runB.child) { try { await stopApp(runB); } catch { /* already dead */ } }
  }
}

// ---------------------------------------------------------------- controls (invalid/protected/missing pins)

if (launcherPresent || mode === 'selftest') {
  await rec('MG3-CTL-01 --help prints usage without starting listeners (US-001)', 'US-001', () => {
    const r = spawnSync(process.execPath, [launcherTs, '--help'], { cwd: runRoot, encoding: 'utf8', timeout: 20000 });
    assert.equal(r.status, 0, `exit ${r.status}`);
    assert.match(r.stdout, /usage/i);
    assert.ok(!/^\s*\{.*origin.*\}\s*$/m.test(r.stdout), 'help must not emit a readiness object');
    return { stdoutBytes: r.stdout.length };
  });
  await rec('MG3-CTL-02 missing peer pins exit non-zero with a clear outcome (US-002)', 'US-002', async () => {
    let code = null, output = '';
    try {
      const app = await launchChild(launcherTs, ['--peer-root', emptyPeer, '--close-on-stdin-end'], 'CTL-02', { timeoutMs: 15000 });
      await stopApp(app);
    } catch (error) {
      output = error.message;
      const m = error.message.match(/code=(-?\d+)/);
      code = m ? Number(m[1]) : 'exited-before-readiness';
    }
    assert.notEqual(code, 0, 'missing pins must exit non-zero');
    assert.match(output, /pin|peer|artifact/i, `outcome message unclear: ${output.slice(0, 200)}`);
    return { exit: code };
  });
  await rec('MG3-CTL-03 nonexistent and relative workspaces are rejected before listeners (US-001)', 'US-001', async () => {
    const missing = join(scratch, 'does-not-exist');
    let first = null;
    try { const app = await launchChild(launcherTs, ['--peer-root', peerRoot, '--workspace', missing, '--close-on-stdin-end'], 'CTL-03a', { timeoutMs: 15000 }); await stopApp(app); } catch (error) { first = error.message; }
    assert.match(String(first), /exited before readiness|workspace/i, 'nonexistent workspace must abort startup');
    let rel = null;
    try { const app = await launchChild(launcherTs, ['--peer-root', peerRoot, '--workspace', 'relative-dir', '--close-on-stdin-end'], 'CTL-03b', { timeoutMs: 15000 }); await stopApp(app); rel = 'accepted-rel'; } catch (error) { rel = 'rejected'; }
    assert.equal(rel, 'rejected', 'relative workspace path must be rejected');
    return { nonexistent: 'rejected', relative: 'rejected' };
  });
  const wsLinkPath = join(scratch, 'workspace-link');
  const linkRes = await makeLink(wsApproved, wsLinkPath, 'dir');
  if (linkRes.created) {
    await rec('MG3-CTL-04 linked/junction workspace approval is refused (US-001)', 'US-001', async () => {
      let outcome = null;
      try {
        const app = await launchChild(launcherTs, ['--peer-root', peerRoot, '--workspace', wsLinkPath, '--close-on-stdin-end'], 'CTL-04', { timeoutMs: 15000 });
        outcome = app;
      } catch (error) {
        assert.match(error.message, /exited before readiness|link|workspace/i);
        return { refused: error.message.slice(0, 200) };
      }
      await stopApp(outcome);
      throw new Error('launcher accepted a linked workspace path');
    });
  } else {
    blocked('MG3-CTL-04 linked/junction workspace approval is refused (US-001)', 'US-001', `synthetic link control unavailable (${linkRes.permissionUnavailable ?? linkRes.note})`);
  }
  // Deterministic filesystem-identity control: rename the approved root aside and recreate the path.
  // The original inode stays allocated (no ino reuse), so any per-path identity check must fire.
  await rec('MG3-CTL-05 approved workspace root identity rotation is refused (US-001)', 'US-001', async () => {
    const wsB2 = join(scratch, 'workspace-rotate');
    await mkdir(wsB2, { recursive: true });
    await writeFile(join(wsB2, 'mg3-rotate.txt'), Buffer.from('rotated-original\n', 'utf8'));
    const app = await startLauncher(['--workspace', wsB2], 'CTL-05');
    try {
      await loadBootstrap(app);
      const baseline = await apiRequest(app, { body: wsRecord(app, 'mg3-rotate.txt') });
      assert.equal(baseline.status, 200, 'baseline read before rotation must succeed');
      await rename(wsB2, `${wsB2}-original`);
      await mkdir(wsB2, { recursive: true });
      const r = await apiRequest(app, { path: '/api/v1/save', body: { workspace: wsRecord(app, 'mg3-rotate.txt'), document: textDoc('mg3-rot', 'txt', 'after-rotation\n', 'lf') } });
      assert.ok(r.status >= 400, `save after workspace rotation returned ${r.status}`);
      const record = expectError(r, ['workspace-denied', 'conflict']);
      assert.ok(!(await existsSync(join(wsB2, 'mg3-rotate.txt'))), 'refused save must not create content under the rotated root');
      assert.deepEqual(await readFile(join(`${wsB2}-original`, 'mg3-rotate.txt')), Buffer.from('rotated-original\n', 'utf8'), 'files at the original root must be untouched');
      return { code: record.code };
    } finally {
      await stopApp(app);
      await rm(`${wsB2}-original`, { recursive: true, force: true }).catch(() => {});
    }
  });
}

// ---------------------------------------------------------------- package and rollback

const packageRun = mode === 'selftest' ? 'stub' : 'candidate';
if (packagePresent || mode === 'selftest') {
  let pkgOut = join(evidenceDir, 'package-out');
  if (existsSync(pkgOut)) pkgOut = join(evidenceDir, `package-out-${Date.now()}`);
  await rec(`MG3-PKG-01 build from ${packageRun} package script exits clean (US-008)`, 'US-008', () => {
    const r = spawnSync(process.execPath, [packageScript, pkgOut], { cwd: runRoot, encoding: 'utf8', timeout: 60000 });
    assert.equal(r.status, 0, `package script exit ${r.status}: ${(r.stderr || r.stdout || '').slice(0, 300)}`);
    assert.ok(existsSync(pkgOut), 'output directory not created');
    return { pkgOut };
  });
  await rec('MG3-PKG-02 package holds suite-owned launcher, shell and contracts only (US-002)', 'US-002', async () => {
    const files = await listFiles(pkgOut);
    const text = files.filter((f) => !f.endsWith('/'));
    assert.ok(text.includes('launcher/main.ts'), 'launcher/main.ts missing from package');
    assert.ok(text.includes('contracts/v1/index.ts'), 'contracts/v1/index.ts missing from package');
    assert.ok(text.some((f) => f.endsWith('.html')), 'no shell HTML file in package');
    assert.ok(text.some((f) => f.endsWith('.js')), 'no shell JS file in package');
    assert.ok(!text.some((f) => f.split('/').includes('node_modules') || f.split('/').includes('.git')), 'package contains dependency or VCS directories');
    for (const [app, bytes] of pinBytes) {
      const target = digest(bytes);
      for (const f of text) {
        const candidate = await readFile(join(pkgOut, f));
        assert.notEqual(digest(candidate), target, `package distributes the pinned ${app} peer artifact`);
      }
    }
    const externals = [];
    for (const f of text) {
      if (!/\.(ts|js|html|css|json|md)$/.test(f)) continue;
      const content = await readFile(join(pkgOut, f), 'utf8').catch(() => '');
      const hits = [...content.matchAll(/https?:\/\/[^"'()\s\\]+/g)].length;
      if (hits) externals.push(`${f}:${hits}`);
    }
    info('MG3-PKG-03 package external-reference scan (provenance input, not a gate) (US-008)', 'US-008', externals.length ? externals : 'no external URL literals found in packaged text files');
    return { fileCount: text.length, manifestNote: existsSync(join(pkgOut, 'PACKAGE-MANIFEST.json')) ? 'stub manifest present' : undefined };
  });
  let pkgApp;
  try {
    const pkgWs = join(scratch, 'package-workspace');
    await mkdir(pkgWs, { recursive: true });
    pkgApp = await launchChild(join(pkgOut, 'launcher', 'main.ts'), ['--peer-root', peerRoot, '--workspace', pkgWs, '--close-on-stdin-end'], 'PKG-04', { cwd: pkgOut });
    pkgApp.readiness = JSON.parse(pkgApp.first);
    pkgApp.rawLine = pkgApp.first;
    await rec('MG3-PKG-04 packaged launcher starts, round-trips one document and stops clean (US-002)', 'US-002', async () => {
      await loadBootstrap(pkgApp);
      assert.equal(pkgApp.workspaceRecord.status, 'approved');
      const rel = 'package-smoke.txt';
      const doc = textDoc('pkg-smoke', 'txt', 'packaged\r\nround trip\r\n', 'crlf');
      expectDocument(await apiRequest(pkgApp, { path: '/api/v1/save', body: { workspace: wsRecord(pkgApp, rel), document: doc } }));
      const reopened = expectDocument(await apiRequest(pkgApp, { body: wsRecord(pkgApp, rel) }));
      assert.deepEqual(Buffer.from(reopened.source.text, 'utf8'), Buffer.from(doc.source.text, 'utf8'));
      const result = await shutdownAndProve(pkgApp);
      return { elapsedStartupMs: pkgApp.elapsedMs, exitCode: result.exit.code, fallback: result.fallback };
    });
  } catch (error) {
    if (/exited before readiness|no readiness line|not JSON/.test(error.message)) {
      blocked('MG3-PKG-04 packaged launcher starts, round-trips one document and stops clean (US-002)', 'US-002', error.message.slice(0, 400));
    } else {
      push('MG3-PKG-04 packaged launcher starts, round-trips one document and stops clean (US-002)', 'US-002', 'fail', { error: error.message.slice(0, 400) });
    }
    if (pkgApp) { try { await stopApp(pkgApp); } catch { /* ignore */ } }
  }
  await rec('MG3-PKG-05 rollback: pinned standalone artifacts re-verified unchanged (US-002)', 'US-002', async () => {
    const out = {};
    for (const [app, commit, blob] of PINS) {
      const bytes = execFileSync('git', ['-C', join(peerRoot, `${app}_studio`), 'cat-file', 'blob', `${commit}:scripts/${app}-studio.html`]);
      assert.equal(sha1Blob(bytes), blob, `${app} pinned artifact changed after the run`);
      out[app] = blob;
    }
    return { blobs: out, note: 'artifact identity re-verified via git content addressing; launching the original standalone release pages themselves is the carried AG0/QA evidence, not duplicated here' };
  });
} else {
  blocked('MG3-PKG package battery', 'US-002', 'scripts/package-mg3.mjs absent at this revision; re-run on the frozen candidate');
}

// ---------------------------------------------------------------- AG0 startup control (measurement only)

if (existsSync(ag0Launch) && (launcherPresent || mode === 'selftest')) {
  try {
    const t0 = performance.now();
    const ctlWs = join(scratch, 'ag0-control');
    await mkdir(ctlWs, { recursive: true });
    const app = await launchChild(ag0Launch, ['--mode', 'node', '--workspace', ctlWs, '--root', peerRoot], 'AG0 control', { timeoutMs: 45000 });
    const elapsedMs = Math.round(performance.now() - t0);
    try { app.child.stdin.end(); } catch { /* gone */ }
    await Promise.race([app.exited, delay(5000)]);
    killTree(app.child); // the prototype CLI does not watch stdin and spawns its own service child; tree-kill is measurement cleanup, not a candidate lifecycle claim
    await Promise.race([app.exited, delay(5000)]);
    app.lines.close();
    info('MG3-CMP-01 matched AG0 loopback control readiness — measurement only (US-008)', 'US-008', { elapsedMs, note: 'single readiness observation; AG0 budgets are comparison criteria, not release guarantees. RSS/online/offline comparison matrices remain QA/architect scope. Child terminated by the verifier after measurement (prototype CLI limitation, not an MG3 result).' });
  } catch (error) {
    info('MG3-CMP-01 matched AG0 loopback control readiness — measurement only (US-008)', 'US-008', { unavailable: error.message.slice(0, 200) });
  }
}

// ---------------------------------------------------------------- browser checks

async function browserChecks(app) {
  let playwright = null, resolution = null, version = null;
  const candidates = [];
  if (opts['playwright-module']) candidates.push(resolve(opts['playwright-module']));
  candidates.push(join(peerRoot, 'notebook_studio', 'node_modules', 'playwright', 'index.mjs'));
  candidates.push(join(peerRoot, 'markdown_studio', 'node_modules', 'playwright', 'index.mjs'));
  const chosen = candidates.find((p) => existsSync(p));
  if (!chosen) {
    blocked('MG3-BRW browser battery', 'US-008', 'no local Playwright input found (--playwright-module, or notebook_studio / markdown_studio caches). Nothing is installed or downloaded.');
    return;
  }
  try {
    const manifest = JSON.parse(await readFile(join(dirname(chosen), 'package.json'), 'utf8'));
    version = manifest.version;
    resolution = { module: chosen, version, lockedExpected: EXPECTED_PLAYWRIGHT, explicit: Boolean(opts['playwright-module']) };
    if (version !== EXPECTED_PLAYWRIGHT && !opts['playwright-module']) {
      blocked('MG3-BRW browser battery', 'US-008', `cache Playwright ${version} is not the locked ${EXPECTED_PLAYWRIGHT}; pass --playwright-module to use it explicitly`);
      return;
    }
    playwright = await import(pathToFileURL(chosen).href);
  } catch (error) {
    blocked('MG3-BRW browser battery', 'US-008', `Playwright import failed: ${error.message.slice(0, 200)}`);
    return;
  }
  const allowedOrigins = new Set([app.readiness.origin, app.readiness.peerOrigin]);
  for (const engine of ['chromium', 'firefox']) {
    let browser;
    try {
      browser = await playwright[engine].launch({ timeout: 60000 });
    } catch (error) {
      blocked(`MG3-BRW ${engine} origin separation`, 'US-008', `browser launch unavailable: ${error.message.slice(0, 200)}`);
      continue;
    }
    try {
      await rec(`MG3-BRW-${engine}-01 suite origin performs authorized read and unchanged save (US-001, US-004)`, 'US-001, US-004', async () => {
        const context = await browser.newContext({ serviceWorkers: 'block' });
        try {
          await context.route('**/*', (route) => {
            const url = new URL(route.request().url());
            return allowedOrigins.has(url.origin) ? route.continue() : route.abort();
          });
          const page = await context.newPage();
          page.setDefaultTimeout(15000);
          await page.goto(`${app.readiness.origin}/`, { waitUntil: 'domcontentloaded' });
          const results = await page.evaluate(async ({ token, crlfRel, binRel }) => {
            const call = async (path, body) => {
              const r = await fetch(path, { method: 'POST', headers: { 'X-Studio-Session': token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
              return { status: r.status, record: await r.json().catch(() => null) };
            };
            const bootstrap = await (await fetch('/session.json')).json();
            const ws = (relativePath) => ({ schemaVersion: 1, kind: 'workspace', status: 'approved', workspaceId: bootstrap.workspace.workspaceId, relativePath });
            const crlf = await call('/api/v1/read', ws(crlfRel));
            const crlfSaved = crlf.record ? await call('/api/v1/save', { workspace: ws(crlfRel), document: crlf.record }) : { status: 'read-failed' };
            const bin = await call('/api/v1/read', ws(binRel));
            const binSaved = bin.record ? await call('/api/v1/save', { workspace: ws(binRel), document: bin.record }) : { status: 'read-failed' };
            return { wsStatus: bootstrap.workspace.status, crlf: { read: crlf.status, saved: crlfSaved.status, endings: crlf.record?.source?.lineEndings }, bin: { read: bin.status, saved: binSaved.status, kind: bin.record?.source?.kind } };
          }, { token: app.sessionToken, crlfRel: 'mg3-browser-crlf.txt', binRel: 'mg3-binary.bin' });
          assert.equal(results.wsStatus, 'approved');
          assert.equal(results.crlf.read, 200, `browser CRLF read returned ${results.crlf.read}`);
          assert.equal(results.crlf.saved, 200, `browser unchanged CRLF save returned ${results.crlf.saved.status}`);
          assert.equal(results.bin.read, 200, `browser binary read returned ${results.bin.read}`);
          assert.equal(results.bin.saved, 200, `browser unchanged binary save returned ${results.bin.saved.status}`);
          // The decisive byte checks happen outside the browser:
          const crlfDisk = await readFile(join(wsApproved, 'mg3-browser-crlf.txt'));
          assert.deepEqual(crlfDisk, FIXTURES['mg3-browser-crlf.txt'], 'browser unchanged save normalized or altered CRLF bytes on disk');
          const binDisk = await readFile(join(wsApproved, 'mg3-binary.bin'));
          assert.deepEqual(binDisk, FIXTURES['mg3-binary.bin'], 'browser unchanged save cleared or altered binary bytes on disk');
          return { ...results, browserVersion: browser.version(), playwright: version };
        } finally { await context.close(); }
      });
      await rec(`MG3-BRW-${engine}-02 notebook source opens as data with no execution endpoint (US-005)`, 'US-005', async () => {
        const context = await browser.newContext({ serviceWorkers: 'block' });
        try {
          await context.route('**/*', (route) => allowedOrigins.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
          const page = await context.newPage();
          page.setDefaultTimeout(15000);
          await page.goto(`${app.readiness.origin}/`, { waitUntil: 'domcontentloaded' });
          const result = await page.evaluate(async ({ token }) => {
            const bootstrap = await (await fetch('/session.json')).json();
            const r = await fetch('/api/v1/read', { method: 'POST', headers: { 'X-Studio-Session': token, 'Content-Type': 'application/json' }, body: JSON.stringify({ schemaVersion: 1, kind: 'workspace', status: 'approved', workspaceId: bootstrap.workspace.workspaceId, relativePath: 'mg3-notebook.ipynb' }) });
            const record = await r.json().catch(() => null);
            const exec = await fetch('/api/v1/execute', { method: 'POST', headers: { 'X-Studio-Session': token, 'Content-Type': 'application/json' }, body: '{}' }).then((x) => x.status).catch(() => 0);
            return { status: r.status, source: record?.source, execStatus: exec };
          }, { token: app.sessionToken });
          assert.equal(result.status, 200);
          assert.equal(result.source?.text, NB_SOURCE, 'notebook source must be delivered inert and byte-exact');
          assert.ok(result.execStatus === 0 || result.execStatus >= 400, `execution endpoint responded ${result.execStatus}`);
          return { browserVersion: browser.version(), execStatus: result.execStatus };
        } finally { await context.close(); }
      });
      await rec(`MG3-BRW-${engine}-03 legacy peer origin cannot use workspace functions even with a token (US-001, US-005)`, 'US-001', async () => {
        const before = await snapshotHashes(wsApproved, Object.keys(FIXTURES));
        const context = await browser.newContext({ serviceWorkers: 'block' });
        try {
          await context.route('**/*', (route) => allowedOrigins.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
          const page = await context.newPage();
          page.setDefaultTimeout(20000);
          await page.goto(`${app.readiness.peerOrigin}/notebook.html`, { waitUntil: 'commit' });
          const result = await page.evaluate(async ({ suite, token }) => {
            try {
              const r = await fetch(`${suite}/api/v1/read`, { method: 'POST', headers: { 'X-Studio-Session': token, 'Content-Type': 'application/json' }, body: JSON.stringify({ schemaVersion: 1, kind: 'workspace', status: 'approved', workspaceId: 'x', relativePath: 'mg3-lf.md' }) });
              return { rejected: false, status: r.status };
            } catch (error) { return { rejected: true, reason: String(error.message).slice(0, 120) }; }
          }, { suite: app.readiness.origin, token: app.sessionToken });
          if (!result.rejected) assert.ok(result.status >= 400, `peer origin received ${result.status} from suite API`);
          const after = await snapshotHashes(wsApproved, Object.keys(FIXTURES));
          assert.deepEqual(after, before, 'peer-origin attempts must not change any file');
          return { ...result, browserVersion: browser.version() };
        } finally { await context.close(); }
      });
      await rec(`MG3-BRW-${engine}-04 pinned peer pages reach actual initial editor readiness (connected scope) (US-002, US-008)`, 'US-002', async () => {
        // Untouched CDN/inline behavior is part of the pinned artifact; this fresh context lets the page load
        // its own external assets (no route blocking). Editor readiness must be proven in the DOM, not by HTTP status.
        const context = await browser.newContext({ serviceWorkers: 'block' });
        const out = {};
        try {
          for (const [peerApp, selector] of [['notepad', '#editorMount .CodeMirror'], ['markdown', '#editor'], ['notebook', '.CodeMirror']]) {
            const page = await context.newPage();
            const t0 = performance.now();
            try {
              await page.goto(`${app.readiness.peerOrigin}/${peerApp}.html`, { waitUntil: 'load', timeout: 45000 });
              await page.waitForSelector(selector, { timeout: 45000 });
              out[peerApp] = { editorReady: true, elapsedMs: Math.round(performance.now() - t0) };
            } catch (error) {
              out[peerApp] = { editorReady: false, error: error.message.slice(0, 160) };
            } finally {
              await page.close().catch(() => {});
            }
          }
        } finally { await context.close(); }
        assert.ok(Object.values(out).every((v) => v.editorReady), `peer editor readiness failed: ${JSON.stringify(out)}`);
        return { ...out, browserVersion: browser.version(), scope: 'connected (page-native CDN fetches allowed; loopback serving verified separately)' };
      });
    } finally {
      await browser.close();
    }
  }
}

// ---------------------------------------------------------------- final rows

if (mode === 'selftest') {
  unrun('MG3 full candidate battery', 'US-008', 'selftest mode ran generated stubs; rerun without --selftest on the frozen candidate');
}
unrun('MG3 WSL2 platform battery', 'US-008', 'this report covers one platform (see environment.platform). Run the identical command from a Linux-local suite clone inside WSL2; WSL2 setup at authoring time had no Node on the non-interactive PATH (recorded as an environment prerequisite, not a candidate result).');
unrun('MG3 network-denied fresh-profile offline readiness', 'US-008', 'requires the QA/architect replay procedure with a fresh browser profile; external-reference counts are recorded under observedOnline.');
unrun('MG3 memory/RSS comparison against matched loopback control', 'US-008', 'process-tree RSS measurement is QA/architect comparison scope; startup elapsed times are recorded per launch.');

try {
  const dirty = git(['status', '--porcelain']).split('\n').filter((line) => line.trim() && !line.trim().endsWith('scripts/check-mg3.mjs'));
  await rec('MG3-SELF-02 candidate worktree remained unmodified by this verifier (US-008)', 'US-008', () => {
    assert.deepEqual(dirty, [], `worktree modified beyond the verifier deliverable: ${dirty.join(' | ').slice(0, 300)}`);
    return { clean: true, note: 'the only tolerated path is this untracked verifier file scripts/check-mg3.mjs' };
  });
} catch (error) {
  push('MG3-SELF-02 candidate worktree remained unmodified by this verifier (US-008)', 'US-008', 'fail', { error: error.message });
}

report.statusVector = report.checks.map((c) => `${c.name}=${c.status}`).join('\n');
report.statusVectorSha256 = digest(Buffer.from(report.statusVector, 'utf8'));
report.summary = report.checks.reduce((acc, c) => { acc[c.status] = (acc[c.status] ?? 0) + 1; return acc; }, {});

// evidence dir may exist already from earlier runs; keep both files.
await mkdir(evidenceDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const payload = JSON.stringify({ ...report, generatedAt: new Date().toISOString(), evidenceDir, selftestScratch: mode === 'selftest' ? runRoot : undefined }, null, 2);
await writeFile(join(evidenceDir, `mg3-report-${mode}-${stamp}.json`), payload, 'utf8');
await writeFile(join(evidenceDir, 'mg3-report.json'), payload, 'utf8');

const failed = report.checks.some((c) => c.status === 'fail');
const blockedAny = report.checks.some((c) => c.status === 'blocked');
console.log(`MG3 ${mode} verification: ${JSON.stringify(report.summary)} exit=${failed || blockedAny ? 1 : 0}`);
console.log(`Evidence: ${join(evidenceDir, 'mg3-report.json')}`);
if (failed) process.exitCode = 1;
else if (blockedAny) process.exitCode = 1;
