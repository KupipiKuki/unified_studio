/**
 * MG5 durable transfer journal and service (suite-owned).
 *
 * The journal lives inside the approved workspace under the reserved directory
 * `.studio-state/transfers/`: one `<transferId>.json` record per transfer plus
 * a `documents.json` revision index. The reserved `.studio-state` prefix is
 * denied to /api/v1/read and /api/v1/save (workspace-denied), so journal state
 * is never addressable as a workbench document; this module is the only code
 * path that creates or writes the journal.
 *
 * Durability order per MG5 handoff D2: write the `pending` journal record
 * durably (temp file, fsync, rename, best-effort parent-directory fsync),
 * write the document bytes to the target with the launcher's existing
 * temp/fsync/rename persist sequence (create-only; never an overwrite), update
 * `documents.json`, write the `committed` record with the receipt, and only
 * then respond. `transferId` is the idempotency key; recovery is deterministic
 * and never depends on wall-clock ordering.
 *
 * Fault injection is environment-only (STUDIO_TRANSFER_FAULT) and unreachable
 * from HTTP input: when set to before-document, after-document, or
 * before-receipt the process exits with code 70 at that exact boundary so a
 * crash can be simulated against this checkout. Any other value is ignored.
 */
import { constants as fsConstants, promises as fs } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { parseContract, ContractValidationError, type DocumentContract } from "../contracts/v1/index.ts";

export const TRANSFER_PATH = "/api/v1/transfer";
export const RESERVED_PREFIX = ".studio-state";
export const MAX_TRANSFER_DOCUMENT = 2 * 1024 * 1024;
export const MAX_TRANSFER_TARGET = 32 * 1024 * 1024;

const FAULT_ENV = "STUDIO_TRANSFER_FAULT";
const FAULT_STAGES = ["before-document", "after-document", "before-receipt"];
const RECORD_NAME = /^[A-Za-z0-9_-]{1,64}\.json$/;
const HEX64 = /^[0-9a-f]{64}$/;
const SHORT_ID = /^[0-9a-f]{16}$/;
const APPS = ["notepad", "markdown", "notebook", "csv", "structured"];

type TransferErrorCode =
  | "invalid-contract" | "unsupported-version" | "workspace-denied" | "not-found"
  | "conflict" | "save-failed" | "transfer-failed" | "internal";
type WorkspaceIdentity = { dev: bigint; ino: bigint };
type IndexEntry = { documentId: string; revision: number; bytesSha256: string };
type JournalRecord = {
  schemaVersion: 1;
  transferId: string;
  sourceApp: string;
  targetApp: string;
  relativePath: string;
  documentId: string;
  revision: number;
  bytesSha256: string;
  status: "pending" | "committed" | "failed";
  receipt?: { documentId: string; revision: number };
  error?: { code: string; message: string; retryable: boolean };
  createdAt: string;
  updatedAt: string;
};
type TransferDeps = {
  getRoot: () => string | undefined;
  getIdentity: () => WorkspaceIdentity | undefined;
  sessionToken: string;
  suiteOrigin: () => string;
  resolvePath: (root: string, expected: WorkspaceIdentity, relative: string, allowMissing: boolean) => Promise<string>;
  validateRoot: (root: string, expected: WorkspaceIdentity) => Promise<void>;
  persist: (file: string, root: string, rootIdentity: WorkspaceIdentity, data: Buffer, createOnly: boolean) => Promise<void>;
  readBounded: (req: IncomingMessage) => Promise<unknown>;
  send: (res: ServerResponse, status: number, body: unknown) => void;
  formatFor: (relativePath: string) => string;
  sourceFromBytes: (bytes: Buffer) => unknown;
};
type TargetState =
  | { kind: "missing" }
  | { kind: "linked" }
  | { kind: "oversized" }
  | { kind: "bytes"; bytes: Buffer };

class TransferFailure extends Error {
  readonly code: TransferErrorCode;
  readonly status: number;
  readonly retryable: boolean;

  constructor(code: TransferErrorCode, message: string, status: number, retryable = false) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

function errorRecord(code: TransferErrorCode, message: string, retryable: boolean) {
  return { schemaVersion: 1, kind: "error", code, message, retryable };
}

const KNOWN_CODES: TransferErrorCode[] = [
  "invalid-contract", "unsupported-version", "workspace-denied", "not-found",
  "conflict", "save-failed", "transfer-failed", "internal",
];

/**
 * Pass launcher ServiceError-shaped failures (readBounded, resolvePath, persist)
 * through verbatim and raw ENOENT/ENOTDIR as not-found; everything else is an
 * internal failure. This keeps the transfer surface honest about which gate
 * rejected the request.
 */
function asFailure(error: unknown): TransferFailure {
  if (error instanceof TransferFailure) return error;
  if (error && typeof error === "object") {
    const shape = error as { code?: unknown; status?: unknown; message?: unknown };
    if (typeof shape.code === "string" && KNOWN_CODES.includes(shape.code as TransferErrorCode) &&
        typeof shape.status === "number") {
      const code = shape.code as TransferErrorCode;
      return new TransferFailure(code, typeof shape.message === "string" ? shape.message : "The transfer failed.",
        shape.status, code === "conflict" || code === "save-failed" || code === "transfer-failed");
    }
  }
  const errno = (error as NodeJS.ErrnoException)?.code;
  if (errno === "ENOENT" || errno === "ENOTDIR") {
    return new TransferFailure("not-found", "A workspace parent of the transfer target does not exist.", 404);
  }
  return new TransferFailure("internal", "The transfer failed.", 500, true);
}

function nowIso(): string {
  return new Date().toISOString();
}

function sha256hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Stable document id for one workspace-relative path: first 16 hex of sha256(path). */
export function documentIdFor(relativePath: string): string {
  return createHash("sha256").update(relativePath, "utf8").digest("hex").slice(0, 16);
}

/** True for the reserved suite-state prefix with either separator. */
export function isReservedRelativePath(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const normalized = value.split("\\").join("/");
  return normalized === RESERVED_PREFIX || normalized.startsWith(`${RESERVED_PREFIX}/`);
}

/**
 * True when a raw /api/v1/read or /api/v1/save body addresses the reserved
 * prefix (checked before any contract parsing or filesystem access so
 * `.studio-state\...` also surfaces as workspace-denied, never as a hit).
 */
export function isReservedRequestBody(input: unknown): boolean {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const record = input as { relativePath?: unknown; workspace?: { relativePath?: unknown } };
  return isReservedRelativePath(record.relativePath) || isReservedRelativePath(record.workspace?.relativePath);
}

function transfersDirectory(root: string): string {
  return path.join(root, RESERVED_PREFIX, "transfers");
}

async function fsyncDirectory(directory: string): Promise<void> {
  // Best effort: directory handles are fsync-able on POSIX (Linux/WSL2) but
  // not on Windows, where the open itself fails. Durability never depends on
  // this step succeeding; it is attempted wherever the platform allows it.
  let handle;
  try {
    handle = await fs.open(directory, fsConstants.O_RDONLY);
    await handle.sync();
  } catch {
    /* unsupported platform */
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

function validRecordShape(value: unknown, expectedTransferId: string): value is JournalRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (record.schemaVersion !== 1) return false;
  if (record.transferId !== expectedTransferId || !RECORD_NAME.test(`${expectedTransferId}.json`)) return false;
  if (typeof record.sourceApp !== "string" || !APPS.includes(record.sourceApp)) return false;
  if (typeof record.targetApp !== "string" || !APPS.includes(record.targetApp)) return false;
  if (record.sourceApp === record.targetApp) return false;
  if (typeof record.relativePath !== "string" || !record.relativePath || isReservedRelativePath(record.relativePath)) return false;
  if (typeof record.documentId !== "string" || !SHORT_ID.test(record.documentId)) return false;
  if (typeof record.revision !== "number" || !Number.isSafeInteger(record.revision) || record.revision < 1) return false;
  if (typeof record.bytesSha256 !== "string" || !HEX64.test(record.bytesSha256)) return false;
  if (record.status !== "pending" && record.status !== "committed" && record.status !== "failed") return false;
  if (typeof record.createdAt !== "string" || typeof record.updatedAt !== "string") return false;
  if (record.receipt !== undefined) {
    const receipt = record.receipt as { documentId?: unknown; revision?: unknown };
    if (!receipt || typeof receipt !== "object" || receipt.documentId !== record.documentId || receipt.revision !== record.revision) return false;
  }
  if (record.error !== undefined) {
    const failure = record.error as { code?: unknown; message?: unknown; retryable?: unknown };
    if (!failure || typeof failure !== "object" || typeof failure.code !== "string" ||
        typeof failure.message !== "string" || typeof failure.retryable !== "boolean") return false;
  }
  return true;
}

export function createTransferService(deps: TransferDeps) {
  const declaredFault = process.env[FAULT_ENV];
  const faultStage = typeof declaredFault === "string" && FAULT_STAGES.includes(declaredFault) ? declaredFault : null;
  let chain: Promise<void> = Promise.resolve();

  function hitFault(stage: string): void {
    if (faultStage === stage) process.exit(70);
  }

  async function durableWrite(file: string, text: string): Promise<void> {
    const directory = path.dirname(file);
    const temp = path.join(directory, `.journal-${randomBytes(12).toString("hex")}.tmp`);
    let tempExists = false;
    try {
      const handle = await fs.open(temp, "wx", 0o600);
      tempExists = true;
      try {
        await handle.writeFile(text, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      await fs.rename(temp, file);
      tempExists = false;
      await fsyncDirectory(directory);
    } finally {
      if (tempExists) await fs.unlink(temp).catch(() => undefined);
    }
  }

  async function ensureTransfersDirectory(root: string): Promise<string> {
    const stateDir = path.join(root, RESERVED_PREFIX);
    let stateStats;
    try {
      stateStats = await fs.lstat(stateDir, { bigint: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      await fs.mkdir(stateDir);
      await fsyncDirectory(root);
      stateStats = await fs.lstat(stateDir, { bigint: true });
    }
    if (stateStats.isSymbolicLink() || !stateStats.isDirectory()) {
      throw new TransferFailure("internal", "The reserved suite-state path is not a plain directory.", 500, true);
    }
    const transfersDir = path.join(stateDir, "transfers");
    try {
      const stats = await fs.lstat(transfersDir, { bigint: true });
      if (stats.isSymbolicLink() || !stats.isDirectory()) {
        throw new TransferFailure("internal", "The reserved suite-state path is not a plain directory.", 500, true);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      await fs.mkdir(transfersDir);
      await fsyncDirectory(stateDir);
    }
    return transfersDir;
  }

  async function readRecord(root: string, transferId: string, tolerant: boolean): Promise<JournalRecord | undefined> {
    let text: string;
    try {
      text = await fs.readFile(path.join(transfersDirectory(root), `${transferId}.json`), "utf8");
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") return undefined;
      if (tolerant) return undefined;
      throw new TransferFailure("internal", "The transfer journal record could not be read.", 500, true);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      if (tolerant) return undefined;
      throw new TransferFailure("internal", "The transfer journal record is not valid JSON.", 500, true);
    }
    if (!validRecordShape(parsed, transferId)) {
      if (tolerant) return undefined;
      throw new TransferFailure("internal", "The transfer journal record shape is invalid.", 500, true);
    }
    return parsed;
  }

  async function writeRecord(root: string, record: JournalRecord): Promise<void> {
    const transfersDir = await ensureTransfersDirectory(root);
    const ordered: JournalRecord = {
      schemaVersion: 1,
      transferId: record.transferId,
      sourceApp: record.sourceApp,
      targetApp: record.targetApp,
      relativePath: record.relativePath,
      documentId: record.documentId,
      revision: record.revision,
      bytesSha256: record.bytesSha256,
      status: record.status,
      ...(record.receipt ? { receipt: record.receipt } : {}),
      ...(record.error ? { error: record.error } : {}),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
    await durableWrite(path.join(transfersDir, `${record.transferId}.json`), `${JSON.stringify(ordered, null, 2)}\n`);
  }

  async function readIndex(root: string): Promise<Record<string, IndexEntry>> {
    let text: string;
    try {
      text = await fs.readFile(path.join(transfersDirectory(root), "documents.json"), "utf8");
    } catch {
      return {};
    }
    try {
      const parsed = JSON.parse(text) as Record<string, IndexEntry>;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
      const index: Record<string, IndexEntry> = {};
      for (const [key, entry] of Object.entries(parsed)) {
        if (!isReservedRelativePath(key) && typeof key === "string" && entry && typeof entry === "object" &&
            typeof entry.documentId === "string" && SHORT_ID.test(entry.documentId) &&
            typeof entry.revision === "number" && Number.isSafeInteger(entry.revision) && entry.revision >= 1 &&
            typeof entry.bytesSha256 === "string" && HEX64.test(entry.bytesSha256)) {
          index[key] = { documentId: entry.documentId, revision: entry.revision, bytesSha256: entry.bytesSha256 };
        }
      }
      return index;
    } catch {
      return {};
    }
  }

  async function writeIndex(root: string, index: Record<string, IndexEntry>): Promise<void> {
    const transfersDir = await ensureTransfersDirectory(root);
    const sorted: Record<string, IndexEntry> = {};
    for (const key of Object.keys(index).sort()) sorted[key] = index[key];
    await durableWrite(path.join(transfersDir, "documents.json"), `${JSON.stringify(sorted, null, 2)}\n`);
  }

  async function probeTarget(target: string): Promise<TargetState> {
    let handle;
    try {
      const stats = await fs.lstat(target, { bigint: true });
      if (stats.isSymbolicLink() || !stats.isFile() || stats.nlink !== 1n) return { kind: "linked" };
      if (stats.size > BigInt(MAX_TRANSFER_TARGET)) return { kind: "oversized" };
      handle = await fs.open(target, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
      return { kind: "bytes", bytes: await handle.readFile() };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") return { kind: "missing" };
      if (code === "ELOOP" || code === "EACCES" || code === "EPERM") return { kind: "linked" };
      throw error;
    } finally {
      await handle?.close().catch(() => undefined);
    }
  }

  function committedContract(record: JournalRecord, bytes: Buffer) {
    const document = {
      schemaVersion: 1 as const,
      kind: "document" as const,
      id: record.documentId,
      revision: record.revision,
      dirty: false,
      format: deps.formatFor(record.relativePath),
      source: deps.sourceFromBytes(bytes),
    };
    return {
      schemaVersion: 1 as const,
      kind: "transfer" as const,
      transferId: record.transferId,
      sourceApp: record.sourceApp,
      targetApp: record.targetApp,
      document,
      receipt: { documentId: record.documentId, revision: record.revision },
      status: "committed" as const,
    };
  }

  function isPlainObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  function toContract(value: unknown, pathLabel: string): ReturnType<typeof parseContract> {
    try {
      return parseContract(value);
    } catch (error) {
      if (error instanceof ContractValidationError) {
        throw new TransferFailure(error.code, `The ${pathLabel} MG1 record is invalid.`, 400);
      }
      throw error;
    }
  }

  function documentBytes(document: DocumentContract): Buffer {
    if (document.source.kind === "text") return Buffer.from(document.source.text, "utf8");
    return Buffer.from(document.source.bytesBase64, "base64");
  }

  async function runTransfer(res: ServerResponse, relativePath: string, sourceApp: string, targetApp: string,
                             transferId: string, bytes: Buffer): Promise<void> {
    const root = deps.getRoot()!;
    const identity = deps.getIdentity()!;
    await deps.validateRoot(root, identity);
    const documentId = documentIdFor(relativePath);
    const bytesSha256 = sha256hex(bytes);
    const existing = await readRecord(root, transferId, false);
    if (existing) {
      const identical = existing.sourceApp === sourceApp && existing.targetApp === targetApp &&
        existing.relativePath === relativePath && existing.documentId === documentId &&
        existing.bytesSha256 === bytesSha256;
      if (!identical) {
        throw new TransferFailure("invalid-contract", "This transferId is already bound to different transfer content.", 400);
      }
      if (existing.status === "committed") {
        let target: string;
        try {
          target = await deps.resolvePath(root, identity, existing.relativePath, false);
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === "ENOENT" || code === "ENOTDIR") {
            throw new TransferFailure("conflict", "The committed target no longer holds the journaled bytes; nothing was rewritten.", 409, true);
          }
          throw error;
        }
        const state = await probeTarget(target);
        if (state.kind !== "bytes" || sha256hex(state.bytes) !== existing.bytesSha256) {
          throw new TransferFailure("conflict", "The committed target no longer holds the journaled bytes; nothing was rewritten.", 409, true);
        }
        deps.send(res, 200, { transfer: committedContract(existing, state.bytes) });
        return;
      }
      if (existing.status === "pending") {
        const reconciled = await reconcilePending(root, identity, existing);
        if (reconciled.status === "committed") {
          const target = await deps.resolvePath(root, identity, reconciled.relativePath, false);
          const state = await probeTarget(target);
          const verified = state.kind === "bytes" ? state.bytes : bytes;
          deps.send(res, 200, { transfer: committedContract(reconciled, verified) });
          return;
        }
        // Reconciled to failed: this explicit new request retries below.
      }
    }
    const target = await deps.resolvePath(root, identity, relativePath, true);
    const state = await probeTarget(target);
    if (state.kind === "linked") {
      throw new TransferFailure("workspace-denied", "The transfer target is not an unlinked regular file.", 403);
    }
    const index = await readIndex(root);
    const entry = index[relativePath];
    let mode: "write" | "noop" | "conflict";
    let revision: number;
    if (state.kind === "oversized") {
      mode = "conflict";
      revision = (entry?.revision ?? 0) + 1;
    } else if (state.kind === "bytes" && sha256hex(state.bytes) === bytesSha256) {
      mode = "noop";
      revision = entry?.revision ?? 1;
    } else if (state.kind === "bytes") {
      mode = "conflict";
      revision = (entry?.revision ?? 0) + 1;
    } else {
      mode = "write";
      revision = entry && entry.bytesSha256 === bytesSha256 ? entry.revision : (entry?.revision ?? 0) + 1;
    }
    const createdAt = existing?.createdAt ?? nowIso();
    const record: JournalRecord = {
      schemaVersion: 1, transferId, sourceApp, targetApp, relativePath, documentId, revision, bytesSha256,
      status: "pending", createdAt, updatedAt: nowIso(),
    };
    await writeRecord(root, record);

    if (mode === "conflict") {
      const message = "A different document already exists at the target path; the transfer journal never overwrites existing bytes.";
      await writeRecord(root, { ...record, status: "failed", error: { code: "conflict", message, retryable: true }, updatedAt: nowIso() });
      deps.send(res, 409, errorRecord("conflict", message, true));
      return;
    }
    if (mode === "noop") {
      if (!entry) await writeIndex(root, { ...index, [relativePath]: { documentId, revision, bytesSha256 } });
      const committed: JournalRecord = {
        schemaVersion: 1, transferId, sourceApp, targetApp, relativePath, documentId, revision, bytesSha256,
        status: "committed", receipt: { documentId, revision }, createdAt, updatedAt: nowIso(),
      };
      await writeRecord(root, committed);
      const verified = state.kind === "bytes" ? state.bytes : bytes;
      deps.send(res, 200, { transfer: committedContract(committed, verified) });
      return;
    }

    hitFault("before-document");
    try {
      await deps.persist(target, root, identity, bytes, true);
    } catch (error) {
      const failure = asFailure(error);
      await writeRecord(root, { ...record, status: "failed", error: { code: failure.code, message: failure.message, retryable: failure.retryable }, updatedAt: nowIso() });
      deps.send(res, failure.status, errorRecord(failure.code, failure.message, failure.retryable));
      return;
    }
    const after = await probeTarget(target);
    if (after.kind !== "bytes" || sha256hex(after.bytes) !== bytesSha256) {
      const message = "The persisted target does not match the transferred bytes.";
      await writeRecord(root, { ...record, status: "failed", error: { code: "save-failed", message, retryable: true }, updatedAt: nowIso() });
      deps.send(res, 500, errorRecord("save-failed", message, true));
      return;
    }
    hitFault("after-document");
    await writeIndex(root, { ...index, [relativePath]: { documentId, revision, bytesSha256 } });
    hitFault("before-receipt");
    const committed: JournalRecord = {
      schemaVersion: 1, transferId, sourceApp, targetApp, relativePath, documentId, revision, bytesSha256,
      status: "committed", receipt: { documentId, revision }, createdAt, updatedAt: nowIso(),
    };
    await writeRecord(root, committed);
    deps.send(res, 200, { transfer: committedContract(committed, bytes) });
  }

  /** Reconcile one pending record against the filesystem: durable bytes win. */
  async function reconcilePending(root: string, identity: WorkspaceIdentity, record: JournalRecord): Promise<JournalRecord> {
    try {
      const target = await deps.resolvePath(root, identity, record.relativePath, true);
      const state = await probeTarget(target);
      if (state.kind === "bytes" && sha256hex(state.bytes) === record.bytesSha256) {
        const index = await readIndex(root);
        index[record.relativePath] = { documentId: record.documentId, revision: record.revision, bytesSha256: record.bytesSha256 };
        await writeIndex(root, index);
        const committed: JournalRecord = { ...record, status: "committed", receipt: { documentId: record.documentId, revision: record.revision }, updatedAt: nowIso() };
        await writeRecord(root, committed);
        return committed;
      }
    } catch {
      /* falls through to the failed transition below */
    }
    const failed: JournalRecord = {
      ...record,
      status: "failed",
      error: {
        code: "transfer-failed",
        message: "Recovery could not find durable target bytes matching the journaled hash; the transfer was not completed.",
        retryable: true,
      },
      updatedAt: nowIso(),
    };
    await writeRecord(root, failed);
    return failed;
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      if (req.headers.origin !== deps.suiteOrigin()) {
        throw new TransferFailure("workspace-denied", "Exact suite Origin required.", 403);
      }
      if (req.headers["x-studio-session"] !== deps.sessionToken) {
        throw new TransferFailure("workspace-denied", "Session authority required.", 403);
      }
      if (!deps.getRoot() || !deps.getIdentity()) {
        throw new TransferFailure("workspace-denied", "No workspace was approved at launch.", 403);
      }
      const input = await deps.readBounded(req);
      if (!isPlainObject(input) || Object.keys(input).sort().join(",") !== "transfer,workspace") {
        throw new TransferFailure("invalid-contract", "Expected exactly workspace and transfer records.", 400);
      }
      const workspace = toContract(input.workspace, "workspace");
      if (workspace.kind !== "workspace") {
        throw new TransferFailure("invalid-contract", "Expected an MG1 workspace record.", 400);
      }
      if (workspace.status !== "approved" || workspace.workspaceId !== "local-workspace") {
        throw new TransferFailure("workspace-denied", "An explicitly approved workspace and relative path are required.", 403);
      }
      const relativePath = workspace.relativePath;
      if (typeof relativePath !== "string" || !relativePath) {
        throw new TransferFailure("workspace-denied", "An explicitly approved workspace and relative path are required.", 403);
      }
      if (isReservedRelativePath(relativePath)) {
        throw new TransferFailure("workspace-denied", "The reserved suite-state prefix cannot receive transferred documents.", 403);
      }
      const transfer = toContract(input.transfer, "transfer");
      if (transfer.kind !== "transfer") {
        throw new TransferFailure("invalid-contract", "Expected an MG1 transfer record.", 400);
      }
      if (transfer.status !== "pending") {
        throw new TransferFailure("invalid-contract", "A transfer request must carry a pending record.", 400);
      }
      const bytes = documentBytes(transfer.document);
      if (bytes.length > MAX_TRANSFER_DOCUMENT) {
        throw new TransferFailure("invalid-contract", "The transferred document exceeds the 2 MiB transfer limit.", 400);
      }
      const { transferId, sourceApp, targetApp } = transfer;
      const prior = chain;
      let release!: () => void;
      chain = new Promise<void>((resolve) => { release = resolve; });
      await prior;
      try {
        await runTransfer(res, relativePath, sourceApp, targetApp, transferId, bytes);
      } finally {
        release();
      }
    } catch (error) {
      if (res.headersSent) { res.destroy(); return; }
      const known = asFailure(error);
      deps.send(res, known.status, errorRecord(known.code, known.message, known.retryable));
    }
  }

  /** Startup recovery: deterministic reconciliation of every pending record. */
  async function recover(): Promise<void> {
    const root = deps.getRoot();
    const identity = deps.getIdentity();
    if (!root || !identity) return;
    let names: string[];
    try {
      names = await fs.readdir(transfersDirectory(root));
    } catch {
      return;
    }
    for (const name of names.filter((candidate) => RECORD_NAME.test(candidate)).sort()) {
      const transferId = name.slice(0, -".json".length);
      let record: JournalRecord | undefined;
      try {
        record = await readRecord(root, transferId, true);
      } catch {
        continue;
      }
      if (!record || record.status !== "pending") continue;
      try {
        await reconcilePending(root, identity, record);
      } catch {
        /* keep the pending record for the next startup; recovery never deletes evidence */
      }
    }
  }

  return {
    ownsPath(pathname: string): boolean {
      return pathname === TRANSFER_PATH;
    },
    handle,
    recover,
  };
}