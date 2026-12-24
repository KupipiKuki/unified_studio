import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { constants as fsConstants, promises as fs, type BigIntStats } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseContract, ContractValidationError } from "../contracts/v1/index.ts";
import { deriveNotepadWorkbench, WORKBENCH_PATH, WORKBENCH_ADAPTER_PATH } from "../adapters/notepad/derive.mjs";
import { deriveMarkdownWorkbench, MD_WORKBENCH_PATH, MD_WORKBENCH_ADAPTER_PATH } from "../adapters/markdown/derive.mjs";
import { deriveNotebookWorkbench, NB_WORKBENCH_PATH, NB_WORKBENCH_ADAPTER_PATH } from "../adapters/notebook/derive.mjs";
import { deriveCsvWorkbench, CSV_WORKBENCH_PATH, CSV_WORKBENCH_ADAPTER_PATH, CSV_STANDALONE_PATH, CSV_DERIVATION_INSERTED_LINE } from "../adapters/csv/derive.mjs";
import { deriveStructuredWorkbench, STRUCTURED_WORKBENCH_PATH, STRUCTURED_WORKBENCH_ADAPTER_PATH, STRUCTURED_STANDALONE_PATH, STRUCTURED_DERIVATION_INSERTED_LINE } from "../adapters/structured/derive.mjs";
import { createTransferService, isReservedRequestBody } from "./transfer.ts";
import { createExecHost } from "./exec.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAX_REQUEST = 2 * 1024 * 1024;
const MAX_FILE = 32 * 1024 * 1024;
const PINS = [
  { id: "notebook", repo: "notebook_studio", commit: "1f953d97ea95acddf591c429e0c62de65b2258e6", blob: "84342be6cd84f3ad312ac747aeb2d1c70e76a33c", source: "scripts/notebook-studio.html" },
  { id: "notepad", repo: "notepad_studio", commit: "615d618fcd58be415828d25ec2d50aa05492c1a1", blob: "3d4bda0f04634bf5feffa1876316a9f0e1084018", source: "scripts/notepad-studio.html" },
  { id: "markdown", repo: "markdown_studio", commit: "cc35dcf872af4d696f65c2b342e33a9cd6dedd4f", blob: "567402aac4d087dd1695309fd2a561c8d033de9d", source: "scripts/markdown-studio.html" },
];
const USAGE = "Usage: node launcher/main.ts --peer-root <absolute-directory> [--workspace <absolute-existing-directory> [--remember-workspace] | --reopen-last-workspace] [--close-on-stdin-end]\n       node launcher/main.ts --help";
type ErrorCode = "invalid-contract" | "unsupported-version" | "workspace-denied" | "not-found" | "conflict" | "save-failed" | "internal";
type Options = { peerRoot: string; workspace?: string; closeOnStdinEnd: boolean; rememberWorkspace: boolean; reopenLastWorkspace: boolean };
type WorkspaceIdentity = { dev: bigint; ino: bigint };
type FileIdentity = { dev: bigint; ino: bigint; nlink: bigint; size: bigint };

class ServiceError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function parseArgs(argv: string[]): Options | null {
  if (argv.length === 1 && argv[0] === "--help") return null;
  const values = new Map<string, string>();
  let closeOnStdinEnd = false;
  let rememberWorkspace = false;
  let reopenLastWorkspace = false;
  for (let i = 0; i < argv.length;) {
    const key = argv[i++];
    if (key === "--close-on-stdin-end" && !closeOnStdinEnd) { closeOnStdinEnd = true; continue; }
    if (key === "--remember-workspace" && !rememberWorkspace) { rememberWorkspace = true; continue; }
    if (key === "--reopen-last-workspace" && !reopenLastWorkspace) { reopenLastWorkspace = true; continue; }
    if (!["--peer-root", "--workspace"].includes(key) || !argv[i] || values.has(key)) throw new Error(USAGE);
    const value = argv[i++];
    values.set(key, value);
  }
  const peerRoot = values.get("--peer-root");
  const workspace = values.get("--workspace");
  if (!peerRoot || !path.isAbsolute(peerRoot) || (workspace && !path.isAbsolute(workspace))) throw new Error(USAGE);
  if (rememberWorkspace && !workspace) throw new Error(USAGE);
  if (reopenLastWorkspace && (workspace || rememberWorkspace)) throw new Error(USAGE);
  return { peerRoot, ...(workspace ? { workspace } : {}), closeOnStdinEnd, rememberWorkspace, reopenLastWorkspace };
}

function errorRecord(code: ErrorCode, message: string) {
  return { schemaVersion: 1, kind: "error", code, message, retryable: false };
}

// US-006 increment 5: opt-in last-workspace reopening. The pointer lives in a
// user-scoped state directory outside any workspace and is only written by
// --remember-workspace and only read by --reopen-last-workspace; plain
// --workspace and no-workspace launches never touch it.
const LAST_WORKSPACE_FILE = "last-workspace.json";
const MAX_POINTER_BYTES = 4096;
const POINTER_INVALID = "The remembered workspace record is invalid.";

class PointerError extends Error {}

function launcherStateDirectory(): string {
  const override = process.env.STUDIO_LAUNCHER_STATE_DIR;
  if (override !== undefined) {
    if (!path.isAbsolute(override)) throw new Error("The launcher state directory override must be an absolute path.");
    return path.resolve(override);
  }
  if (process.platform === "win32") {
    return path.join(process.env.LOCALAPPDATA || path.join(homedir(), "AppData", "Local"), "UnifiedStudio", "launcher-state");
  }
  const xdg = process.env.XDG_STATE_HOME;
  const base = xdg && path.isAbsolute(xdg) ? xdg : path.join(homedir(), ".local", "state");
  return path.join(base, "unified-studio", "launcher-state");
}

async function rememberWorkspace(directory: string, workspaceIdentity: WorkspaceIdentity): Promise<void> {
  const stateDir = launcherStateDirectory();
  const pointer = path.join(stateDir, LAST_WORKSPACE_FILE);
  const record = {
    schemaVersion: 1,
    workspace: directory,
    dev: workspaceIdentity.dev.toString(),
    ino: workspaceIdentity.ino.toString(),
  };
  const bytes = Buffer.from(JSON.stringify(record, null, 2) + "\n", "utf8");
  let temp: string | undefined;
  try {
    await fs.mkdir(stateDir, { recursive: true, mode: 0o700 });
    const stats = await fs.lstat(stateDir, { bigint: true });
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      throw new PointerError("The launcher state directory is not an ordinary local directory.");
    }
    temp = path.join(stateDir, `.last-workspace-${randomBytes(16).toString("hex")}.tmp`);
    const handle = await fs.open(temp, "wx", 0o600);
    try { await handle.writeFile(bytes); await handle.sync(); }
    finally { await handle.close(); }
    await fs.rename(temp, pointer);
  } catch (error) {
    if (temp) await fs.unlink(temp).catch(() => undefined);
    if (error instanceof PointerError) throw new Error(error.message);
    throw new Error("The last workspace could not be remembered.");
  }
}

async function readRememberedWorkspace(): Promise<{ workspace: string; identity: WorkspaceIdentity }> {
  const pointer = path.join(launcherStateDirectory(), LAST_WORKSPACE_FILE);
  let handle;
  try {
    try {
      handle = await fs.open(pointer, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new PointerError("No remembered workspace is available.");
      throw new PointerError(POINTER_INVALID);
    }
    try {
      const stats = await handle.stat({ bigint: true });
      if (!stats.isFile() || stats.nlink !== 1n || stats.size > BigInt(MAX_POINTER_BYTES)) throw new PointerError(POINTER_INVALID);
      const size = Number(stats.size);
      const chunks: Buffer[] = [];
      let consumed = 0;
      while (consumed < size) {
        const chunk = Buffer.allocUnsafe(size - consumed);
        const { bytesRead } = await handle.read(chunk, 0, chunk.length, consumed);
        if (bytesRead === 0) throw new PointerError(POINTER_INVALID);
        chunks.push(chunk.subarray(0, bytesRead));
        consumed += bytesRead;
      }
      let record: Record<string, unknown>;
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, consumed));
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
        record = parsed as Record<string, unknown>;
      } catch { throw new PointerError(POINTER_INVALID); }
      if (Object.keys(record).sort().join(",") !== "dev,ino,schemaVersion,workspace") throw new PointerError(POINTER_INVALID);
      if (record.schemaVersion !== 1) throw new PointerError(POINTER_INVALID);
      const workspace = record.workspace;
      if (typeof workspace !== "string" || !path.isAbsolute(workspace) || path.resolve(workspace) !== workspace) {
        throw new PointerError(POINTER_INVALID);
      }
      const decimal = (value: unknown): boolean => typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value);
      if (!decimal(record.dev) || !decimal(record.ino)) throw new PointerError(POINTER_INVALID);
      return { workspace, identity: { dev: BigInt(record.dev as string), ino: BigInt(record.ino as string) } };
    } finally { await handle.close(); }
  } catch (error) {
    if (error instanceof PointerError) throw new Error(error.message);
    throw new Error(POINTER_INVALID);
  }
}

function send(
  res: ServerResponse,
  status: number,
  body: unknown,
  contentType = "application/json; charset=utf-8",
  strictCsp = true,
  extraHeaders: Record<string, string> = {},
) {
  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (strictCsp) {
    headers["Content-Security-Policy"] =
      "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
  }
  Object.assign(headers, extraHeaders);
  res.writeHead(status, headers);
  if (Buffer.isBuffer(body) || typeof body === "string") res.end(body);
  else res.end(JSON.stringify(body));
}

function formatFor(relativePath: string): string {
  const extension = path.extname(relativePath).slice(1).toLowerCase();
  return /^[a-z0-9._+-]{1,32}$/.test(extension) ? extension : "txt";
}

function textEndings(text: string): "lf" | "crlf" | "mixed" | "none" {
  let lf = false, crlf = false, cr = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\r") {
      if (text[i + 1] === "\n") { crlf = true; i++; } else cr = true;
    } else if (text[i] === "\n") lf = true;
  }
  const kinds = Number(lf) + Number(crlf) + Number(cr);
  if (!kinds) return "none";
  if (kinds > 1 || cr) return "mixed";
  return crlf ? "crlf" : "lf";
}

function sourceFromBytes(bytes: Buffer) {
  const text = bytes.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(bytes)) return { kind: "bytes" as const, bytesBase64: bytes.toString("base64") };
  const endings = textEndings(text);
  if (endings === "mixed") return { kind: "bytes" as const, bytesBase64: bytes.toString("base64") };
  return { kind: "text" as const, text, encoding: "utf-8" as const, lineEndings: endings };
}

type PeerAsset = { body: Buffer; contentType: string };

function loadPeers(peerRoot: string): Map<string, PeerAsset> {
  const pages = new Map<string, PeerAsset>();
  for (const pin of PINS) {
    const repo = path.join(peerRoot, pin.repo);
    let blob: string;
    let bytes: Buffer;
    try {
      blob = execFileSync("git", ["-C", repo, "rev-parse", `${pin.commit}:${pin.source}`], { encoding: "utf8" }).trim();
      bytes = execFileSync("git", ["-C", repo, "show", `${pin.commit}:${pin.source}`]);
    } catch {
      throw new Error(`Pinned peer object unavailable: ${pin.repo} requires commit ${pin.commit} and blob ${pin.blob}. Fetch that history; checkout HEAD may differ.`);
    }
    if (blob !== pin.blob) throw new Error(`Pinned peer blob mismatch: ${pin.repo} ${pin.source} at ${pin.commit} expected ${pin.blob}, got ${blob}.`);
    const actual = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
    if (actual !== pin.blob) throw new Error(`Pinned peer artifact content mismatch: ${pin.id}`);
    pages.set(`/${pin.id}.html`, { body: bytes, contentType: "text/html; charset=utf-8" });
  }
  return pages;
}

// MG4: add the suite-owned derived workbench document and adapter script to
// the peer-origin allowlist. The derivation is deterministic from the pinned
// blob (one inserted same-origin <script> reference, nothing else) and is
// re-verified against the recorded manifest on every start; any mismatch
// aborts startup with a clear error. GET /notepad.html stays byte-exact.
async function addNotepadWorkbench(pages: Map<string, PeerAsset>): Promise<void> {
  const pinned = pages.get("/notepad.html");
  if (!pinned) throw new Error("MG4 derivation failed: the pinned Notepad page was not loaded.");
  const adapterBody = await fs.readFile(path.join(ROOT, "adapters", "notepad", "studio-workbench-adapter.js"));
  const manifest = JSON.parse(await fs.readFile(path.join(ROOT, "adapters", "notepad", "workbench-derivation.json"), "utf8")) as
    { insertedLine: string; adapterSha256: string; derivedSha256: string; derivedBytes: number; sourceBlob: string };
  const notepadPin = PINS.find((pin) => pin.id === "notepad");
  if (!notepadPin || manifest.sourceBlob !== notepadPin.blob) {
    throw new Error("MG4 derivation failed: the manifest does not bind the launcher's pinned Notepad blob.");
  }
  const { bytes } = deriveNotepadWorkbench(pinned.body, manifest.insertedLine);
  const adapterSha256 = createHash("sha256").update(adapterBody).digest("hex");
  const derivedSha256 = createHash("sha256").update(bytes).digest("hex");
  if (adapterSha256 !== manifest.adapterSha256) throw new Error(`MG4 derivation failed: adapter content mismatch (got ${adapterSha256}).`);
  if (derivedSha256 !== manifest.derivedSha256 || bytes.length !== manifest.derivedBytes) {
    throw new Error(`MG4 derivation failed: derived document mismatch (got ${derivedSha256} / ${bytes.length} bytes).`);
  }
  pages.set(WORKBENCH_PATH, { body: bytes, contentType: "text/html; charset=utf-8" });
  pages.set(WORKBENCH_ADAPTER_PATH, { body: adapterBody, contentType: "text/javascript; charset=utf-8" });
}

// MG4 Markdown increment: identical pattern for the second workbench. The
// derivation is deterministic from the pinned Markdown blob (one inserted
// same-origin <script> reference before the Core Application Logic script,
// nothing else) and is re-verified against adapters/markdown/
// workbench-derivation.json on every start; any mismatch aborts startup.
// GET /markdown.html stays byte-exact.
async function addMarkdownWorkbench(pages: Map<string, PeerAsset>): Promise<void> {
  const pinned = pages.get("/markdown.html");
  if (!pinned) throw new Error("MG4 markdown derivation failed: the pinned Markdown page was not loaded.");
  const adapterBody = await fs.readFile(path.join(ROOT, "adapters", "markdown", "markdown-workbench-adapter.js"));
  const manifest = JSON.parse(await fs.readFile(path.join(ROOT, "adapters", "markdown", "workbench-derivation.json"), "utf8")) as
    { insertedLine: string; adapterSha256: string; derivedSha256: string; derivedBytes: number; sourceBlob: string };
  const markdownPin = PINS.find((pin) => pin.id === "markdown");
  if (!markdownPin || manifest.sourceBlob !== markdownPin.blob) {
    throw new Error("MG4 markdown derivation failed: the manifest does not bind the launcher's pinned Markdown blob.");
  }
  const { bytes } = deriveMarkdownWorkbench(pinned.body, manifest.insertedLine);
  const adapterSha256 = createHash("sha256").update(adapterBody).digest("hex");
  const derivedSha256 = createHash("sha256").update(bytes).digest("hex");
  if (adapterSha256 !== manifest.adapterSha256) throw new Error(`MG4 markdown derivation failed: adapter content mismatch (got ${adapterSha256}).`);
  if (derivedSha256 !== manifest.derivedSha256 || bytes.length !== manifest.derivedBytes) {
    throw new Error(`MG4 markdown derivation failed: derived document mismatch (got ${derivedSha256} / ${bytes.length} bytes).`);
  }
  pages.set(MD_WORKBENCH_PATH, { body: bytes, contentType: "text/html; charset=utf-8" });
  pages.set(MD_WORKBENCH_ADAPTER_PATH, { body: adapterBody, contentType: "text/javascript; charset=utf-8" });
}

// MG4 Notebook increment: identical pattern for the third and final workbench.
// The derivation is deterministic from the pinned Notebook blob (one inserted
// same-origin <script> reference immediately before the unique bare <script>
// line that opens the app's main script block, nothing else) and is
// re-verified against adapters/notebook/workbench-derivation.json on every
// start; any mismatch aborts startup. GET /notebook.html stays byte-exact.
async function addNotebookWorkbench(pages: Map<string, PeerAsset>): Promise<void> {
  const pinned = pages.get("/notebook.html");
  if (!pinned) throw new Error("MG4 notebook derivation failed: the pinned Notebook page was not loaded.");
  const adapterBody = await fs.readFile(path.join(ROOT, "adapters", "notebook", "notebook-workbench-adapter.js"));
  const manifest = JSON.parse(await fs.readFile(path.join(ROOT, "adapters", "notebook", "workbench-derivation.json"), "utf8")) as
    { insertedLine: string; adapterSha256: string; derivedSha256: string; derivedBytes: number; sourceBlob: string };
  const notebookPin = PINS.find((pin) => pin.id === "notebook");
  if (!notebookPin || manifest.sourceBlob !== notebookPin.blob) {
    throw new Error("MG4 notebook derivation failed: the manifest does not bind the launcher's pinned Notebook blob.");
  }
  const { bytes } = deriveNotebookWorkbench(pinned.body, manifest.insertedLine);
  const adapterSha256 = createHash("sha256").update(adapterBody).digest("hex");
  const derivedSha256 = createHash("sha256").update(bytes).digest("hex");
  if (adapterSha256 !== manifest.adapterSha256) throw new Error(`MG4 notebook derivation failed: adapter content mismatch (got ${adapterSha256}).`);
  if (derivedSha256 !== manifest.derivedSha256 || bytes.length !== manifest.derivedBytes) {
    throw new Error(`MG4 notebook derivation failed: derived document mismatch (got ${derivedSha256} / ${bytes.length} bytes).`);
  }
  pages.set(NB_WORKBENCH_PATH, { body: bytes, contentType: "text/html; charset=utf-8" });
  pages.set(NB_WORKBENCH_ADAPTER_PATH, { body: adapterBody, contentType: "text/javascript; charset=utf-8" });
}

// US-006 CSV increment: CSV Studio is suite-owned — there is no pinned peer
// blob. The standalone page is served byte-exact at GET /csv.html as the
// rollback, and the derived workbench document (one inserted same-origin
// adapter reference before the csv-ui.js module script, nothing else) is
// re-verified against adapters/csv/workbench-derivation.json on every start;
// any mismatch aborts startup. The workbench scripts are served byte-exact.
async function addCsvWorkbench(pages: Map<string, PeerAsset>): Promise<void> {
  const sourceBody = await fs.readFile(path.join(ROOT, "workbenches", "csv", "index.html"));
  const adapterBody = await fs.readFile(path.join(ROOT, "adapters", "csv", "csv-workbench-adapter.js"));
  const manifest = JSON.parse(await fs.readFile(path.join(ROOT, "adapters", "csv", "workbench-derivation.json"), "utf8")) as
    { sourceFile: string; insertedLine: string; insertIndex: number; sourceBytes: number; sourceSha256: string; adapterSha256: string; derivedBytes: number; derivedSha256: string };
  const sourceSha256 = createHash("sha256").update(sourceBody).digest("hex");
  if (manifest.sourceFile !== "workbenches/csv/index.html") {
    throw new Error(`CSV derivation failed: sourceFile mismatch (got ${manifest.sourceFile}).`);
  }
  if (manifest.sourceSha256 !== sourceSha256 || manifest.sourceBytes !== sourceBody.length) {
    throw new Error(`CSV derivation failed: sourceSha256 mismatch (got ${sourceSha256} / ${sourceBody.length} bytes).`);
  }
  if (manifest.insertedLine !== CSV_DERIVATION_INSERTED_LINE) {
    throw new Error(`CSV derivation failed: insertedLine mismatch (got ${JSON.stringify(manifest.insertedLine)}).`);
  }
  const adapterSha256 = createHash("sha256").update(adapterBody).digest("hex");
  if (adapterSha256 !== manifest.adapterSha256) throw new Error(`CSV derivation failed: adapterSha256 mismatch (got ${adapterSha256}).`);
  const { bytes, insertIndex } = deriveCsvWorkbench(sourceBody, manifest.insertedLine);
  if (insertIndex !== manifest.insertIndex) throw new Error(`CSV derivation failed: insertIndex mismatch (got ${insertIndex}).`);
  const derivedSha256 = createHash("sha256").update(bytes).digest("hex");
  if (derivedSha256 !== manifest.derivedSha256) throw new Error(`CSV derivation failed: derivedSha256 mismatch (got ${derivedSha256}).`);
  if (bytes.length !== manifest.derivedBytes) throw new Error(`CSV derivation failed: derivedBytes mismatch (got ${bytes.length}).`);
  pages.set(CSV_STANDALONE_PATH, { body: sourceBody, contentType: "text/html; charset=utf-8" });
  pages.set(CSV_WORKBENCH_PATH, { body: bytes, contentType: "text/html; charset=utf-8" });
  pages.set(CSV_WORKBENCH_ADAPTER_PATH, { body: adapterBody, contentType: "text/javascript; charset=utf-8" });
  for (const name of ["csv-ui.js", "csv-core.js", "csv-calc.js"]) {
    pages.set(`/${name}`, { body: await fs.readFile(path.join(ROOT, "workbenches", "csv", name)), contentType: "text/javascript; charset=utf-8" });
  }
}

// US-007 Structured increment: Structured Studio is suite-owned and read-only —
// there is no pinned peer blob. The standalone page is served byte-exact at
// GET /structured.html as the rollback, and the derived workbench document
// (one inserted same-origin adapter reference before the structured-ui.js
// module script, nothing else) is re-verified against the
// structured-workbench-derivation manifest at adapters/structured/
// workbench-derivation.json on every start; any mismatch aborts startup. The
// adapter is an open + state-only read-only bridge: no save path exists.
async function addStructuredWorkbench(pages: Map<string, PeerAsset>): Promise<void> {
  const sourceBody = await fs.readFile(path.join(ROOT, "workbenches", "structured", "index.html"));
  const adapterBody = await fs.readFile(path.join(ROOT, "adapters", "structured", "structured-workbench-adapter.js"));
  const manifest = JSON.parse(await fs.readFile(path.join(ROOT, "adapters", "structured", "workbench-derivation.json"), "utf8")) as
    { sourceFile: string; insertedLine: string; insertIndex: number; sourceBytes: number; sourceSha256: string; adapterSha256: string; derivedBytes: number; derivedSha256: string };
  const sourceSha256 = createHash("sha256").update(sourceBody).digest("hex");
  if (manifest.sourceFile !== "workbenches/structured/index.html") {
    throw new Error(`Structured derivation failed: sourceFile mismatch (got ${manifest.sourceFile}).`);
  }
  if (manifest.sourceSha256 !== sourceSha256 || manifest.sourceBytes !== sourceBody.length) {
    throw new Error(`Structured derivation failed: sourceSha256 mismatch (got ${sourceSha256} / ${sourceBody.length} bytes).`);
  }
  if (manifest.insertedLine !== STRUCTURED_DERIVATION_INSERTED_LINE) {
    throw new Error(`Structured derivation failed: insertedLine mismatch (got ${JSON.stringify(manifest.insertedLine)}).`);
  }
  const adapterSha256 = createHash("sha256").update(adapterBody).digest("hex");
  if (adapterSha256 !== manifest.adapterSha256) throw new Error(`Structured derivation failed: adapterSha256 mismatch (got ${adapterSha256}).`);
  const { bytes, insertIndex } = deriveStructuredWorkbench(sourceBody, manifest.insertedLine);
  if (insertIndex !== manifest.insertIndex) throw new Error(`Structured derivation failed: insertIndex mismatch (got ${insertIndex}).`);
  const derivedSha256 = createHash("sha256").update(bytes).digest("hex");
  if (derivedSha256 !== manifest.derivedSha256) throw new Error(`Structured derivation failed: derivedSha256 mismatch (got ${derivedSha256}).`);
  if (bytes.length !== manifest.derivedBytes) throw new Error(`Structured derivation failed: derivedBytes mismatch (got ${bytes.length}).`);
  pages.set(STRUCTURED_STANDALONE_PATH, { body: sourceBody, contentType: "text/html; charset=utf-8" });
  pages.set(STRUCTURED_WORKBENCH_PATH, { body: bytes, contentType: "text/html; charset=utf-8" });
  pages.set(STRUCTURED_WORKBENCH_ADAPTER_PATH, { body: adapterBody, contentType: "text/javascript; charset=utf-8" });
  for (const name of ["structured-ui.js", "structured-core.js"]) {
    pages.set(`/${name}`, { body: await fs.readFile(path.join(ROOT, "workbenches", "structured", name)), contentType: "text/javascript; charset=utf-8" });
  }
}

function sameIdentity(a: { dev: bigint; ino: bigint }, b: { dev: bigint; ino: bigint }): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

function identity(stats: BigIntStats): FileIdentity {
  return { dev: stats.dev, ino: stats.ino, nlink: stats.nlink, size: stats.size };
}

function sameFile(a: FileIdentity, b: FileIdentity): boolean {
  return a.dev === b.dev && a.ino === b.ino && a.nlink === b.nlink && a.size === b.size;
}

function filesystemError(error: unknown, operation: "read" | "save" | "workspace" | "target"): ServiceError {
  const code = (error as NodeJS.ErrnoException)?.code;
  if (error instanceof ServiceError) return error;
  if (error instanceof ContractValidationError) {
    return new ServiceError(error.code, "The supplied MG1 record is invalid.", 400);
  }
  if (code === "ENOENT" || code === "ENOTDIR") {
    return new ServiceError("not-found", "The requested workspace item does not exist.", 404);
  }
  if (code === "ELOOP" || code === "EACCES" || code === "EPERM") {
    return new ServiceError("workspace-denied", "Workspace authority or path validation failed.", 403);
  }
  if (code === "EEXIST") return new ServiceError("conflict", "A file appeared at the target path.", 409);
  if (operation === "save") return new ServiceError("save-failed", "The file could not be persisted.", 500);
  if (operation === "target") return new ServiceError("conflict", "The target changed during the operation.", 409);
  if (operation === "workspace") return new ServiceError("workspace-denied", "The workspace is not an ordinary local directory.", 403);
  return new ServiceError("internal", "The workspace operation failed.", 500);
}

// Persistence-time mapping (MG3-LC-W-17): a failed write to an already-approved target is a save
// failure, never an authority denial. filesystemError() maps EACCES/EPERM/ELOOP before consulting the
// operation, so it cannot be used here. Authority denials still surface because every containment /
// validateRoot / link check inside persist() throws ServiceError, which is preserved verbatim below.
// The read path and the launch-time workspace path keep their filesystemError() semantics unchanged.
function persistenceError(error: unknown): ServiceError {
  if (error instanceof ServiceError) return error;
  const code = (error as NodeJS.ErrnoException)?.code;
  // "wx" temp creation and hard-link installation surface EEXIST when a file appeared at the target.
  if (code === "EEXIST") return new ServiceError("conflict", "A file appeared at the target path.", 409);
  // Parent/root vanished or became a non-directory mid-save: not-found, not a denial.
  if (code === "ENOENT" || code === "ENOTDIR") return new ServiceError("not-found", "The workspace path disappeared during the save.", 404);
  // Every other raw failure (EACCES, EPERM, ENOSPC, EIO, EROFS, EDQUOT, ...) means the bytes did not persist.
  return new ServiceError("save-failed", "The file could not be persisted.", 500);
}

async function getDirectoryIdentity(directory: string): Promise<WorkspaceIdentity> {
  const absolute = path.resolve(directory);
  const parsed = path.parse(absolute);
  let current = parsed.root;
  for (const part of absolute.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const stats = await fs.lstat(current, { bigint: true });
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      throw new ServiceError("workspace-denied", "Workspace path contains a linked or non-directory component.", 403);
    }
  }
  const real = await fs.realpath(absolute);
  if (path.resolve(real) !== absolute) throw new ServiceError("workspace-denied", "Workspace path is not a direct local directory.", 403);
  const stats = await fs.lstat(absolute, { bigint: true });
  return { dev: stats.dev, ino: stats.ino };
}

async function validateRoot(root: string, expected: WorkspaceIdentity): Promise<void> {
  const current = await getDirectoryIdentity(root);
  if (!sameIdentity(current, expected)) throw new ServiceError("workspace-denied", "Approved workspace identity changed.", 403);
}

async function resolvePath(root: string, expected: WorkspaceIdentity, relative: string, allowMissing: boolean) {
  await validateRoot(root, expected);
  const target = path.resolve(root, ...relative.split("/"));
  if (!target.startsWith(root + path.sep)) throw new ServiceError("workspace-denied", "Path is outside the approved workspace.", 403);
  let current = root;
  const parts = relative.split("/");
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]);
    try {
      const stats = await fs.lstat(current, { bigint: true });
      if (stats.isSymbolicLink()) throw new ServiceError("workspace-denied", "Linked workspace paths are not allowed.", 403);
      if (i < parts.length - 1 && !stats.isDirectory()) throw new ServiceError("workspace-denied", "A workspace parent is not a directory.", 403);
      if (i === parts.length - 1 && !stats.isFile()) throw new ServiceError("workspace-denied", "Target is not a regular file.", 403);
    } catch (error) {
      if (error instanceof ServiceError) throw error;
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT") throw error;
      if (i < parts.length - 1 || !allowMissing) throw error;
    }
  }
  const rootNow = await fs.realpath(root);
  const parentNow = await fs.realpath(path.dirname(target));
  if (rootNow !== root || (parentNow !== root && !parentNow.startsWith(root + path.sep))) {
    throw new ServiceError("workspace-denied", "Resolved path is outside the approved workspace.", 403);
  }
  return target;
}

async function readBounded(req: IncomingMessage): Promise<unknown> {
  const type = req.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase();
  if (type !== "application/json") throw new ServiceError("invalid-contract", "Content-Type must be application/json.", 415);
  const declared = Number(req.headers["content-length"] ?? 0);
  if (Number.isFinite(declared) && declared > MAX_REQUEST) {
    req.resume();
    throw new ServiceError("invalid-contract", "Request exceeds the size limit.", 413);
  }
  const chunks: Buffer[] = [];
  let size = 0;
  let overflow = false;
  await new Promise<void>((resolve, reject) => {
    req.on("data", (chunk: Buffer | string) => {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      if (size > MAX_REQUEST) {
        overflow = true;
        chunks.length = 0;
      } else if (!overflow) {
        chunks.push(bytes);
      }
    });
    req.once("end", resolve);
    req.once("aborted", () => reject(new Error("Request body was interrupted.")));
    req.once("error", reject);
  });
  if (overflow) throw new ServiceError("invalid-contract", "Request exceeds the size limit.", 413);
  try {
    const jsonText = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
    return JSON.parse(jsonText);
  }
  catch { throw new ServiceError("invalid-contract", "Request body is not valid JSON.", 400); }
}

function listen(server: Server): Promise<{ address: string; port: number }> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    server.once("error", onError);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", onError);
      const address = server.address();
      if (!address || typeof address === "string") return reject(new Error("Loopback listener did not return a TCP address."));
      resolve({ address: "127.0.0.1", port: address.port });
    });
  });
}

function close(server: Server): Promise<void> {
  if (!server.listening) return Promise.resolve();
  return new Promise(resolve => server.close(() => resolve()));
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (!options) { console.log(USAGE); return; }

  const shellHtml = await fs.readFile(path.join(ROOT, "launcher", "index.html"), "utf8");
  const shellJs = await fs.readFile(path.join(ROOT, "launcher", "app.js"), "utf8");
  const peers = loadPeers(options.peerRoot);
  await addNotepadWorkbench(peers);
  await addMarkdownWorkbench(peers);
  await addNotebookWorkbench(peers);
  await addCsvWorkbench(peers);
  await addStructuredWorkbench(peers);
  let workspaceRoot: string | undefined;
  let workspaceIdentity: WorkspaceIdentity | undefined;
  if (options.reopenLastWorkspace) {
    const remembered = await readRememberedWorkspace();
    let current: WorkspaceIdentity;
    try {
      current = await getDirectoryIdentity(remembered.workspace);
    } catch { throw new Error("The remembered workspace is unavailable."); }
    if (!sameIdentity(current, remembered.identity)) throw new Error("The remembered workspace identity changed.");
    workspaceRoot = remembered.workspace;
    workspaceIdentity = current;
  } else if (options.workspace) {
    try {
      workspaceRoot = path.resolve(options.workspace);
      workspaceIdentity = await getDirectoryIdentity(workspaceRoot);
    } catch (error) { throw filesystemError(error, "workspace"); }
  }
  if (options.rememberWorkspace && workspaceRoot && workspaceIdentity) {
    await rememberWorkspace(workspaceRoot, workspaceIdentity);
  }

  const sessionToken = randomBytes(32).toString("hex");
  // MG5: durable transfer journal on the suite origin. The route constant and
  // all journal logic live in launcher/transfer.ts; this file only wires it in
  // behind the same Host, exact-Origin, and session enforcement as read/save.
  const transfers = createTransferService({
    getRoot: () => workspaceRoot,
    getIdentity: () => workspaceIdentity,
    sessionToken,
    suiteOrigin: () => suiteOrigin(),
    resolvePath,
    validateRoot,
    persist,
    readBounded,
    send,
    formatFor,
    sourceFromBytes,
  });
  // MG6: execution host on a THIRD loopback origin. It serves only
  // /exec.html and /exec.js from suite assets (launcher/exec.ts); every other
  // route on that origin is 404, no session authority exists there, and no
  // peer route is added. All run orchestration, limits, and the single-use
  // run ticket live in the browser suite shell (launcher/app.js) and the
  // host document (launcher/exec.js); this process only serves the assets.
  const execHost = await createExecHost(ROOT, () => suiteOrigin());
  let suiteAddress: { address: string; port: number } | undefined;
  let peerAddress: { address: string; port: number } | undefined;
  let execAddress: { address: string; port: number } | undefined;
  const suite = createServer();
  const peer = createServer();
  const exec = createServer();
  let closed = false;
  let writeChain = Promise.resolve();
  const suiteOrigin = () => `http://127.0.0.1:${suiteAddress!.port}`;
  const peerOrigin = () => `http://127.0.0.1:${peerAddress!.port}`;
  const execOrigin = () => `http://127.0.0.1:${execAddress!.port}`;

  async function workspaceRecord(input: unknown) {
    const record = parseContract(input);
    if (record.kind !== "workspace" || record.status !== "approved" ||
        record.workspaceId !== "local-workspace" || !record.relativePath || !workspaceRoot) {
      throw new ServiceError("workspace-denied", "An explicitly approved workspace and relative path are required.", 403);
    }
    return record;
  }

  async function handleApi(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
    if (req.headers.origin !== suiteOrigin()) throw new ServiceError("workspace-denied", "Exact suite Origin required.", 403);
    if (req.headers["x-studio-session"] !== sessionToken) throw new ServiceError("workspace-denied", "Session authority required.", 403);
    if (!workspaceRoot || !workspaceIdentity) throw new ServiceError("workspace-denied", "No workspace was approved at launch.", 403);
    const input = await readBounded(req);
    // MG5: the reserved suite-state prefix is journal territory; deny it on
    // read and save before any filesystem access, for either separator.
    if (isReservedRequestBody(input)) {
      throw new ServiceError("workspace-denied", "The reserved .studio-state prefix is suite state, not a workspace document.", 403);
    }
    if (pathname === "/api/v1/read") {
      const record = await workspaceRecord(input);
      const file = await resolvePath(workspaceRoot, workspaceIdentity, record.relativePath!, false);
      await validateRoot(workspaceRoot, workspaceIdentity);
      let handle;
      try {
        const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
        handle = await fs.open(file, flags);
        const before = await handle.stat({ bigint: true });
        if (!before.isFile() || before.nlink !== 1n) throw new ServiceError("workspace-denied", "Target must be an unlinked regular file.", 403);
        if (before.size > BigInt(MAX_FILE)) throw new ServiceError("invalid-contract", "File exceeds the read limit.", 413);
        await validateRoot(workspaceRoot, workspaceIdentity);
        const pathBefore = await fs.lstat(file, { bigint: true });
        if (pathBefore.isSymbolicLink() || !pathBefore.isFile() || pathBefore.nlink !== 1n ||
            !sameFile(identity(before), identity(pathBefore))) {
          throw new ServiceError("conflict", "Target changed before it could be read.", 409);
        }
        const chunks: Buffer[] = [];
        let consumed = 0;
        while (consumed <= MAX_FILE) {
          const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, MAX_FILE + 1 - consumed));
          const { bytesRead } = await handle.read(chunk, 0, chunk.length, consumed);
          if (bytesRead === 0) break;
          chunks.push(chunk.subarray(0, bytesRead));
          consumed += bytesRead;
        }
        if (consumed > MAX_FILE) throw new ServiceError("invalid-contract", "File exceeds the read limit.", 413);
        const bytes = Buffer.concat(chunks, consumed);
        const after = await handle.stat({ bigint: true });
        const pathStats = await fs.lstat(file, { bigint: true });
        const opened = identity(before), finished = identity(after), current = identity(pathStats);
        if (!sameFile(opened, finished) || !sameFile(opened, current)) throw new ServiceError("conflict", "Target changed while being read.", 409);
        const source = sourceFromBytes(bytes);
        const document = {
          schemaVersion: 1 as const, kind: "document" as const,
          id: createHash("sha256").update(record.relativePath).digest("hex").slice(0, 32),
          revision: 1, dirty: false, format: formatFor(record.relativePath), source,
        };
        send(res, 200, parseContract(document));
      } finally { await handle?.close(); }
      return;
    }
    if (pathname === "/api/v1/save") {
      if (!input || typeof input !== "object" || Array.isArray(input) ||
          Object.keys(input).sort().join(",") !== "document,workspace") {
        throw new ServiceError("invalid-contract", "Expected exactly workspace and document records.", 400);
      }
      const value = input as { workspace: unknown; document: unknown };
      const record = await workspaceRecord(value.workspace);
      const document = parseContract(value.document);
      if (document.kind !== "document") throw new ServiceError("invalid-contract", "Expected an MG1 document.", 400);
      const ifNoneMatch = req.headers["if-none-match"];
      if (ifNoneMatch !== undefined && ifNoneMatch !== "*") {
        throw new ServiceError("invalid-contract", "If-None-Match must be * when supplied.", 400);
      }
      const data = document.source.kind === "text"
        ? Buffer.from(document.source.text, "utf8")
        : Buffer.from(document.source.bytesBase64, "base64");
      if (data.length > MAX_FILE) throw new ServiceError("invalid-contract", "File exceeds the save limit.", 413);
      const file = await resolvePath(workspaceRoot, workspaceIdentity, record.relativePath!, true);
      const prior = writeChain;
      let release!: () => void;
      writeChain = new Promise<void>(resolve => { release = resolve; });
      await prior;
      try {
          await persist(file, workspaceRoot, workspaceIdentity, data, ifNoneMatch === "*");
      } finally { release(); }
      send(res, 200, { ...document, dirty: false });
      return;
    }
    throw new ServiceError("not-found", "Unknown API route.", 404);
  }

  async function persist(file: string, root: string, rootIdentity: WorkspaceIdentity, data: Buffer, createOnly: boolean) {
    const parent = path.dirname(file);
    const temp = path.join(parent, `.studio-${randomBytes(16).toString("hex")}.tmp`);
    let tempExists = false;
    try {
      await validateRoot(root, rootIdentity);
      const initialParent = await fs.realpath(parent);
      if (initialParent !== parent) throw new ServiceError("workspace-denied", "Workspace parent identity changed.", 403);
      let initial: FileIdentity | undefined;
      try {
        const st = await fs.lstat(file, { bigint: true });
        if (createOnly) throw new ServiceError("conflict", "New-file save requires a path that does not exist.", 409);
        if (st.isSymbolicLink() || !st.isFile() || st.nlink !== 1n) throw new ServiceError("workspace-denied", "Target must be an unlinked regular file.", 403);
        initial = identity(st);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      const tempHandle = await fs.open(temp, "wx", 0o600);
      tempExists = true;
      try { await tempHandle.writeFile(data); await tempHandle.sync(); }
      finally { await tempHandle.close(); }
      await validateRoot(root, rootIdentity);
      if (await fs.realpath(parent) !== initialParent) throw new ServiceError("conflict", "Workspace parent changed before commit.", 409);
      if (initial) {
        const currentStats = await fs.lstat(file, { bigint: true });
        if (currentStats.isSymbolicLink() || !currentStats.isFile() || currentStats.nlink !== 1n ||
            !sameFile(initial, identity(currentStats))) throw new ServiceError("conflict", "Target changed before commit.", 409);
        await fs.rename(temp, file);
        tempExists = false;
      } else {
        // Hard-link installation is atomic and fails with EEXIST; never overwrites a newly-created file.
        await fs.link(temp, file);
        await fs.unlink(temp);
        tempExists = false;
      }
    } catch (error) {
      throw persistenceError(error);
    } finally {
      if (tempExists) await fs.unlink(temp).catch(() => undefined);
    }
  }

  function route(req: IncomingMessage, res: ServerResponse, isPeer: boolean): void {
    void (async () => {
      const address = isPeer ? peerAddress : suiteAddress;
      if (!address || req.headers.host !== `127.0.0.1:${address.port}`) {
        send(res, 400, errorRecord("workspace-denied", "Unexpected Host."));
        return;
      }
      const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
      if (isPeer) {
        const asset = req.method === "GET" ? peers.get(url.pathname) : undefined;
        if (!asset) { send(res, 404, "Not found", "text/plain; charset=utf-8"); return; }
        const extraHeaders: Record<string, string> = {};
        // The derived workbench documents may only be framed by the suite shell;
        // the pinned /notepad.html, /markdown.html, and /notebook.html responses
        // keep their original (absent) CSP, as do the standalone /csv.html and
        // /structured.html pages and every script asset.
        if (url.pathname === WORKBENCH_PATH || url.pathname === MD_WORKBENCH_PATH || url.pathname === NB_WORKBENCH_PATH || url.pathname === CSV_WORKBENCH_PATH || url.pathname === STRUCTURED_WORKBENCH_PATH) extraHeaders["Content-Security-Policy"] = `frame-ancestors ${suiteOrigin()}`;
        send(res, 200, asset.body, asset.contentType, false, extraHeaders);
        return;
      }
      if (req.method === "GET" && url.pathname === "/") {
        send(res, 200, shellHtml, "text/html; charset=utf-8", true, {
          "Content-Security-Policy":
            `default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; frame-src ${peerOrigin()} ${execOrigin()}`,
        });
        return;
      }
      if (req.method === "GET" && url.pathname === "/app.js") { send(res, 200, shellJs, "text/javascript; charset=utf-8"); return; }
      if (req.method === "GET" && url.pathname === "/session.json") {
        send(res, 200, {
          sessionToken,
          workspace: workspaceRoot
            ? { schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace" }
            : { schemaVersion: 1, kind: "workspace", status: "unapproved" },
          peerOrigin: peerOrigin(),
          execOrigin: execOrigin(),
        });
        return;
      }
      if (url.pathname !== "/api/v1/read" && url.pathname !== "/api/v1/save" && !transfers.ownsPath(url.pathname)) {
        send(res, 404, errorRecord("not-found", "Unknown route."));
        return;
      }
      if (req.method !== "POST") { send(res, 405, errorRecord("not-found", "Method not allowed.")); return; }
      if (transfers.ownsPath(url.pathname)) { await transfers.handle(req, res); return; }
      await handleApi(req, res, url.pathname);
    })().catch(error => {
      if (res.headersSent) { res.destroy(); return; }
      const known = error instanceof ServiceError ? error : filesystemError(error, "read");
      send(res, known.status, errorRecord(known.code, known.message));
    });
  }

  suite.on("request", (req, res) => route(req, res, false));
  peer.on("request", (req, res) => route(req, res, true));
  exec.on("request", (req, res) => {
    void (async () => {
      if (!execAddress) { send(res, 400, errorRecord("workspace-denied", "Unexpected Host.")); return; }
      execHost.route(req, res, `127.0.0.1:${execAddress.port}`);
    })().catch(() => { if (!res.headersSent) send(res, 500, errorRecord("internal", "The execution host request failed.")); });
  });
  // MG5: reconcile every pending journal record before the listeners accept work.
  await transfers.recover();
  try {
    suiteAddress = await listen(suite);
    peerAddress = await listen(peer);
    execAddress = await listen(exec);
  } catch (error) {
    await Promise.all([close(suite), close(peer), close(exec)]);
    throw error;
  }
  const shutdown = () => {
    if (closed) return;
    closed = true;
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
    void Promise.all([close(suite), close(peer), close(exec)]);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  if (options.closeOnStdinEnd) {
    process.stdin.resume();
    process.stdin.once("end", shutdown);
  }
  if (!closed) console.log(JSON.stringify({ origin: suiteOrigin(), peerOrigin: peerOrigin() }));
}

main().catch(error => {
  const known = error instanceof ServiceError ? error.message : error instanceof Error ? error.message : "Launcher failed.";
  console.error(known);
  process.exitCode = 1;
});
