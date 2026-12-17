/** Version 1 data-only contracts shared by the shell and loopback service. */

export type LineEndings = "lf" | "crlf" | "mixed" | "none";
export type App = "notepad" | "markdown" | "notebook" | "csv" | "structured";

export type TextSource = {
  kind: "text";
  text: string;
  encoding: "utf-8";
  lineEndings: LineEndings;
};
export type BytesSource = {
  kind: "bytes";
  bytesBase64: string;
  encoding?: string;
  lineEndings?: LineEndings;
};
export type DocumentContract = {
  schemaVersion: 1;
  kind: "document";
  id: string;
  revision: number;
  dirty: boolean;
  format: string;
  language?: string;
  source: TextSource | BytesSource;
};
export type WorkspaceContract =
  | { schemaVersion: 1; kind: "workspace"; status: "unapproved" }
  | {
      schemaVersion: 1;
      kind: "workspace";
      status: "approved";
      workspaceId: string;
      relativePath?: string;
    };
export type ErrorContract = {
  schemaVersion: 1;
  kind: "error";
  code:
    | "invalid-contract"
    | "unsupported-version"
    | "workspace-denied"
    | "not-found"
    | "conflict"
    | "save-failed"
    | "transfer-failed"
    | "unsupported-capability"
    | "internal";
  message: string;
  retryable: boolean;
};
export type TransferContract =
  | {
      schemaVersion: 1;
      kind: "transfer";
      transferId: string;
      sourceApp: App;
      targetApp: App;
      document: DocumentContract;
      status: "pending";
    }
  | {
      schemaVersion: 1;
      kind: "transfer";
      transferId: string;
      sourceApp: App;
      targetApp: App;
      document: DocumentContract;
      status: "committed";
      receipt: { documentId: string; revision: number };
    }
  | {
      schemaVersion: 1;
      kind: "transfer";
      transferId: string;
      sourceApp: App;
      targetApp: App;
      document: DocumentContract;
      status: "failed";
      error: ErrorContract;
    };
export type CapabilityContract = {
  schemaVersion: 1;
  kind: "capability";
  app: App;
  formats: string[];
  canSend: boolean;
  canReceive: boolean;
  acknowledgment: "none" | "legacy-receipt" | "durable";
  execution: "disabled" | "separate-boundary";
};
export type Contract =
  | DocumentContract
  | WorkspaceContract
  | TransferContract
  | ErrorContract
  | CapabilityContract;

export class ContractValidationError extends Error {
  readonly code: "invalid-contract" | "unsupported-version";
  readonly path: string;

  constructor(code: "invalid-contract" | "unsupported-version", path: string) {
    super(`${code} at ${path}`);
    this.name = "ContractValidationError";
    this.code = code;
    this.path = path;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

type RecordValue = Record<string, unknown>;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const IDENTIFIER = /^[A-Za-z0-9._+-]{1,32}$/;
const ENCODING = /^[A-Za-z0-9._-]{1,32}$/;
const APPS = ["notepad", "markdown", "notebook", "csv", "structured"] as const;
const ERROR_CODES = [
  "invalid-contract", "unsupported-version", "workspace-denied", "not-found",
  "conflict", "save-failed", "transfer-failed", "unsupported-capability", "internal",
] as const;
const ENDINGS = ["lf", "crlf", "mixed", "none"] as const;

function fail(path: string, code: "invalid-contract" | "unsupported-version" = "invalid-contract"): never {
  throw new ContractValidationError(code, path);
}
function object(value: unknown, path: string): RecordValue {
  if (value === null || typeof value !== "object" || Array.isArray(value)) fail(path);
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) fail(path);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") fail(path);
    const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
    if (!descriptor.enumerable || !("value" in descriptor)) fail(`${path}.${key}`);
  }
  return value as RecordValue;
}
function exact(value: RecordValue, required: string[], optional: string[], path: string): void {
  for (const key of required) if (!Object.prototype.hasOwnProperty.call(value, key)) fail(`${path}.${key}`);
  const allowed = new Set([...required, ...optional]);
  for (const key of Object.keys(value)) if (!allowed.has(key)) fail(`${path}.${key}`);
  for (const key of optional) {
    if (Object.prototype.hasOwnProperty.call(value, key) && value[key] === undefined) fail(`${path}.${key}`);
  }
}
function string(value: unknown, path: string): string {
  if (typeof value !== "string") fail(path);
  return value;
}
function boolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") fail(path);
  return value;
}
function id(value: unknown, path: string): string {
  const result = string(value, path);
  if (!ID.test(result) || ["__proto__", "constructor", "prototype"].includes(result)) fail(path);
  return result;
}
function identifier(value: unknown, path: string): string {
  const result = string(value, path);
  if (!IDENTIFIER.test(result)) fail(path);
  return result;
}
function checkEnvelope(o: RecordValue, kind: string, path: string): void {
  if (o.schemaVersion !== 1) {
    if (typeof o.schemaVersion === "number" && Number.isInteger(o.schemaVersion)) {
      fail(`${path}.schemaVersion`, "unsupported-version");
    }
    fail(`${path}.schemaVersion`);
  }
  if (o.kind !== kind) fail(`${path}.kind`);
}
function enumValue<T extends string>(value: unknown, values: readonly T[], path: string): T {
  if (typeof value !== "string" || !values.includes(value as T)) fail(path);
  return value as T;
}
function revision(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) fail(path);
  return value;
}
function noLoneSurrogates(text: string, path: string): void {
  for (let i = 0; i < text.length; i++) {
    const n = text.charCodeAt(i);
    if (n >= 0xd800 && n <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) fail(path);
      i++;
    } else if (n >= 0xdc00 && n <= 0xdfff) fail(path);
  }
}
function noControlsOrLoneSurrogates(text: string, path: string): void {
  if (/[\x00-\x1f\x7f]/.test(text)) fail(path);
  noLoneSurrogates(text, path);
}
function actualEndings(text: string): LineEndings | null {
  let lf = false, crlf = false, cr = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\r") {
      if (text[i + 1] === "\n") { crlf = true; i++; }
      else cr = true;
    } else if (text[i] === "\n") lf = true;
  }
  const count = Number(lf) + Number(crlf) + Number(cr);
  if (count === 0) return "none";
  if (cr && !lf && !crlf) return null;
  if (count > 1) return "mixed";
  return crlf ? "crlf" : lf ? "lf" : "mixed";
}
function canonicalBase64(value: unknown, path: string): void {
  const s = string(value, path);
  if (s === "") return;
  if (s.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(s)) fail(path);
  const last = s.charAt(s.length - (s.endsWith("==") ? 3 : s.endsWith("=") ? 2 : 1));
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const bits = alphabet.indexOf(last);
  if ((s.endsWith("==") && (bits & 15) !== 0) || (s.endsWith("=") && !s.endsWith("==") && (bits & 3) !== 0)) fail(path);
}
function safeRelativePath(value: unknown, path: string): void {
  const s = string(value, path);
  noControlsOrLoneSurrogates(s, path);
  if (!s || s.startsWith("/") || s.includes("\\")) fail(path);
  for (const part of s.split("/")) {
    if (!part || part === "." || part === ".." || /[<>:"|?*\x00-\x1f\x7f]/.test(part) || /[ .]$/.test(part)) fail(path);
    const stem = part.split(".", 1)[0].replace(/[ .]+$/, "");
    if (/^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])$/i.test(stem)) fail(path);
  }
}
function parseDocument(input: unknown, path: string): DocumentContract {
  const o = object(input, path);
  checkEnvelope(o, "document", path);
  exact(o, ["schemaVersion", "kind", "id", "revision", "dirty", "format", "source"], ["language"], path);
  id(o.id, `${path}.id`); revision(o.revision, `${path}.revision`); boolean(o.dirty, `${path}.dirty`);
  identifier(o.format, `${path}.format`);
  if (o.language !== undefined) identifier(o.language, `${path}.language`);
  const src = object(o.source, `${path}.source`);
  if (src.kind === "text") {
    exact(src, ["kind", "text", "encoding", "lineEndings"], [], `${path}.source`);
    const text = string(src.text, `${path}.source.text`);
    noLoneSurrogates(text, `${path}.source.text`);
    if (src.encoding !== "utf-8") fail(`${path}.source.encoding`);
    const declared = enumValue(src.lineEndings, ENDINGS, `${path}.source.lineEndings`);
    if (actualEndings(text) !== declared) fail(`${path}.source.lineEndings`);
  } else if (src.kind === "bytes") {
    exact(src, ["kind", "bytesBase64"], ["encoding", "lineEndings"], `${path}.source`);
    canonicalBase64(src.bytesBase64, `${path}.source.bytesBase64`);
    if (src.encoding !== undefined && !ENCODING.test(string(src.encoding, `${path}.source.encoding`))) fail(`${path}.source.encoding`);
    if (src.lineEndings !== undefined) enumValue(src.lineEndings, ENDINGS, `${path}.source.lineEndings`);
  } else fail(`${path}.source.kind`);
  return input as DocumentContract;
}
function parseError(input: unknown, path: string): ErrorContract {
  const o = object(input, path);
  checkEnvelope(o, "error", path);
  exact(o, ["schemaVersion", "kind", "code", "message", "retryable"], [], path);
  enumValue(o.code, ERROR_CODES, `${path}.code`); string(o.message, `${path}.message`); boolean(o.retryable, `${path}.retryable`);
  return input as ErrorContract;
}

export function parseContract(input: unknown): Contract {
  const o = object(input, "$");
  const kind = string(o.kind, "$.kind");
  checkEnvelope(o, kind, "$");
  if (kind === "document") return parseDocument(input, "$");
  if (kind === "error") return parseError(input, "$");
  if (kind === "workspace") {
    if (o.status === "unapproved") exact(o, ["schemaVersion", "kind", "status"], [], "$");
    else if (o.status === "approved") {
      exact(o, ["schemaVersion", "kind", "status", "workspaceId"], ["relativePath"], "$");
      id(o.workspaceId, "$.workspaceId");
      if (o.relativePath !== undefined) safeRelativePath(o.relativePath, "$.relativePath");
    } else fail("$.status");
    return input as WorkspaceContract;
  }
  if (kind === "transfer") {
    const status = enumValue(o.status, ["pending", "committed", "failed"] as const, "$.status");
    const common = ["schemaVersion", "kind", "transferId", "sourceApp", "targetApp", "document", "status"];
    exact(o, [...common, ...(status === "committed" ? ["receipt"] : status === "failed" ? ["error"] : [])], [], "$");
    id(o.transferId, "$.transferId");
    const source = enumValue(o.sourceApp, APPS, "$.sourceApp");
    const target = enumValue(o.targetApp, APPS, "$.targetApp");
    if (source === target) fail("$.targetApp");
    const doc = parseDocument(o.document, "$.document");
    if (status === "committed") {
      const receipt = object(o.receipt, "$.receipt");
      exact(receipt, ["documentId", "revision"], [], "$.receipt");
      if (id(receipt.documentId, "$.receipt.documentId") !== doc.id) fail("$.receipt.documentId");
      if (revision(receipt.revision, "$.receipt.revision") !== doc.revision) fail("$.receipt.revision");
    }
    if (status === "failed") parseError(o.error, "$.error");
    return input as TransferContract;
  }
  if (kind === "capability") {
    exact(o, ["schemaVersion", "kind", "app", "formats", "canSend", "canReceive", "acknowledgment", "execution"], [], "$");
    enumValue(o.app, APPS, "$.app");
    if (!Array.isArray(o.formats) || o.formats.length === 0) fail("$.formats");
    if (Object.getPrototypeOf(o.formats) !== Array.prototype) fail("$.formats");
    for (const key of Reflect.ownKeys(o.formats)) {
      if (key === "length") continue;
      if (typeof key !== "string" || !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= o.formats.length) fail("$.formats");
      const descriptor = Object.getOwnPropertyDescriptor(o.formats, key)!;
      if (!descriptor.enumerable || !("value" in descriptor)) fail(`$.formats[${key}]`);
    }
    const seen = new Set<string>();
    for (let i = 0; i < o.formats.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(o.formats, i)) fail(`$.formats[${i}]`);
      const f = o.formats[i];
      const format = identifier(f, `$.formats[${i}]`);
      if (seen.has(format)) fail(`$.formats[${i}]`);
      seen.add(format);
    }
    boolean(o.canSend, "$.canSend");
    const canReceive = boolean(o.canReceive, "$.canReceive");
    const ack = enumValue(o.acknowledgment, ["none", "legacy-receipt", "durable"] as const, "$.acknowledgment");
    if (ack !== "none" && !canReceive) fail("$.acknowledgment");
    enumValue(o.execution, ["disabled", "separate-boundary"] as const, "$.execution");
    return input as CapabilityContract;
  }
  fail("$.kind");
}
