#!/usr/bin/env node
// Independent battery for CSV Studio Frictionless Table Schema validation
// inspection (US-006 increment 6). Authored by the Architect. Browser rows run
// only with --browser and a local Playwright module; every row that cannot run
// is recorded unrun.
import { createHash } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir, release } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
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
const usage = "node scripts/check-csv-schema-validation.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser --playwright-module <path>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out || out === root ||
    out.startsWith(root + path.sep) || !opt["peer-root"] || !path.isAbsolute(opt["peer-root"])) {
  console.error(usage);
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const BASE = "31e0a98167b039bf56a95efee89170c78bfc6c4c";
const RELEASE_VERSION = "0.4.1";
const RELEASE_TAG_COMMIT = "e08c0b6cf6929b1c487d99c62031c1114f216af5";
const AUTHORIZED = new Set([
  "workbenches/csv/csv-core.js", "workbenches/csv/csv-ui.js", "workbenches/csv/index.html",
  "adapters/csv/workbench-derivation.json",
  "VERSION", "README.md", "docs/release.md", "docs/architecture.md", "model/README.md", "docs/handoffs/release-0.4.0.md", "docs/handoffs/release-0.4.1.md", "scripts/check-release-0.4.0.mjs", "scripts/check-release-0.4.1.mjs", "scripts/release-rehearse-0.4.0.mjs", "scripts/release-rehearse-0.4.1.mjs", "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs", "LICENSE", "NOTICE",
  "docs/architecture.md",
  "docs/handoffs/csv-schema-validation.md", "scripts/check-csv-schema-validation.mjs",
  "scripts/check-csv-launcher.mjs", "scripts/check-csv-transfers.mjs",
  "scripts/check-release-0.2.0.mjs", "scripts/check-release-0.3.0.mjs",
  "scripts/check-structured-editing.mjs", "scripts/check-structured-launcher.mjs",
  "scripts/check-structured-xml.mjs", "scripts/check-structured-html.mjs",
  "scripts/check-structured-tree-edit.mjs", "scripts/check-structured-xml-tree-edit.mjs",
  "scripts/check-structured-html-tree-edit.mjs", "scripts/check-structured-serializers.mjs",
  "scripts/check-structured-json-schema.mjs", "scripts/check-structured-xml-schema.mjs",
]);
const FROZEN = [
  "launcher", "contracts", "model/unified-studio.sysml", "scripts/fixtures",
  "adapters/notepad", "adapters/markdown", "adapters/notebook",
  "adapters/csv/csv-workbench-adapter.js", "adapters/csv/derive.mjs",
  "adapters/structured/structured-workbench-adapter.js", "adapters/structured/derive.mjs",
  "workbenches/structured", "workbenches/csv/csv-calc.js",
  "scripts/package-mg3.mjs", "scripts/verify-pins.mjs", "scripts/release-rehearse.mjs",
  "scripts/check-structured.mjs", "scripts/check-csv.mjs", "scripts/check-csv-calc.mjs",
  "scripts/check-mg3.mjs", "scripts/check-mg4.mjs", "scripts/check-mg4-markdown.mjs",
  "scripts/check-mg4-notebook.mjs", "scripts/check-mg5.mjs", "scripts/check-mg6.mjs",
  "docs/handoffs/release-0.2.0.md", "docs/handoffs/release-0.3.0.md",
  "docs/handoffs/csv-last-workspace.md", "docs/handoffs/structured-json-tree-edit.md",
  "docs/handoffs/structured-xml-tree-edit.md", "docs/handoffs/structured-html-tree-edit.md",
  "docs/handoffs/structured-serializers.md", "docs/handoffs/structured-json-schema.md",
  "docs/handoffs/structured-xml-schema.md",
  "opencode.json", "package.json", ".gitattributes",
];

await mkdir(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));

const report = {
  kind: "CSV Studio Frictionless Table Schema validation inspection independent verification battery",
  candidate: { root, head: null, tree: null, clean: null },
  requirements: ["US-001", "US-004", "US-005", "US-006"],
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
  catch (e) { row(id, name, req, "fail", { reason: String(e && e.stack || e).slice(0, 2800) }); }
}
function skip(id, name, req, reason) { row(id, name, req, "unrun", { reason }); }
function assert(cond, message) { if (!cond) throw new Error(message); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

try {
  report.candidate.head = git(["rev-parse", "HEAD"]);
  report.candidate.tree = git(["rev-parse", "HEAD^{tree}"]);
  if (opt["expect-head"]) assert(report.candidate.head === opt["expect-head"], `HEAD ${report.candidate.head} != expected ${opt["expect-head"]}`);
} catch (e) { report.candidate.error = String(e.message || e); }

// ---------- identity, scope, frozen paths ----------
await run("CSV-SCHEMA-SELF-01", "Frozen identity, clean tree, exact scope, route and frozen-path boundary", "US-001, US-006", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean at start:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-csv-schema-validation.mjs"]) === "scripts/check-csv-schema-validation.mjs",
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
  for (const p of ["workbenches/csv/csv-core.js", "workbenches/csv/csv-ui.js", "workbenches/csv/index.html",
    "adapters/csv/workbench-derivation.json", "README.md", "docs/architecture.md",
    "docs/handoffs/csv-schema-validation.md", "scripts/check-csv-schema-validation.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, changedPaths: changed, files };
});

// ---------- pure CSV Table Schema validator ----------
await run("CSV-SCHEMA-CORE-01", "Pure Frictionless Table Schema validator exact semantics, issues, types, constraints, keys, errors, and no mutation", "US-004, US-006", async () => {
  const c = await import(pathToFileURL(path.join(root, "workbenches/csv/csv-core.js")).href);
  for (const name of ["validateCsvSchema", "parseDelimited", "serializeDelimited", "displayHeaders", "filterRows", "sortRows", "viewRows", "buildExport"]) {
    assert(typeof c[name] === "function", `csv-core.js must export ${name}`);
  }
  let cases = 0;
  const tableOf = (rows, header = null) => ({ header, rows });
  const expectIssues = (table, schemaText, expected, label) => {
    const snapshot = table ? JSON.stringify(table) : table;
    const res = c.validateCsvSchema(table, schemaText);
    assert(table === null || JSON.stringify(table) === snapshot, `${label}: table was mutated`);
    assert(res && res.ok === true, `${label}: expected ok, got ${JSON.stringify(res)}`);
    assert(res.valid === (expected.length === 0), `${label}: valid ${res.valid} expected ${expected.length === 0}`);
    assert(Array.isArray(res.issues) && res.issues.length === expected.length,
      `${label}: issue count ${res.issues && res.issues.length} != ${expected.length}: ${JSON.stringify(res.issues)}`);
    const want = expected.map(([row, column, field, keyword, message]) => ({ row, column, field, keyword, message }));
    assert(eq(res.issues, want), `${label}: issues ${JSON.stringify(res.issues)} != expected ${JSON.stringify(want)}`);
    for (const issue of res.issues) assert(eq(Object.keys(issue), ["row", "column", "field", "keyword", "message"]), `${label}: issue keys ${JSON.stringify(Object.keys(issue))}`);
    cases++;
  };
  const expectValid = (table, schemaText, label) => expectIssues(table, schemaText, [], label);
  const expectError = (table, schemaText, message, label) => {
    const res = c.validateCsvSchema(table, schemaText);
    assert(res && res.ok === false && res.error && res.error.message === message,
      `${label}: expected error ${JSON.stringify(message)}, got ${JSON.stringify(res)}`);
    assert(!("issues" in res), `${label}: error result must not include issues`);
    cases++;
  };

  const comprehensive = JSON.stringify({
    $schema: "https://frictionlessdata.io/schemas/table-schema.json",
    title: "Orders",
    description: "Example table schema",
    fields: [
      { name: "id", type: "integer", title: "ID", description: "Primary key", constraints: { required: true, unique: true, minimum: 1 } },
      { name: "sku", type: "string", constraints: { required: true, minLength: 2, maxLength: 4, pattern: "^[A-Z]+$", enum: ["AB", "ABCD"] } },
      { name: "price", type: "number", constraints: { minimum: 0.5, maximum: 99.5 } },
      { name: "active", type: "boolean", constraints: { enum: ["true", "false"] } },
      { name: "date", type: "date", constraints: { required: false } },
    ],
    primaryKey: "id",
    missingValues: ["", "NA"],
  });
  expectValid(tableOf([
    ["1", "AB", "1.5", "true", "2024-02-29"],
    ["2", "ABCD", " 2e1 ", "false", "NA"],
  ], ["id", "sku", "price", "active", "date"]), comprehensive, "comprehensive valid table with missing value");
  expectValid(tableOf([], ["id", "sku"]), comprehensive, "empty table is valid");
  expectIssues(tableOf([
    ["x", "A", "0.4", "maybe", "2023-02-29"],
    ["1", "ABCD", "99.5", "false", "2024-12-31"],
    ["1", "AB", "100", "true", ""],
  ], ["id", "sku", "price", "active", "date"]), comprehensive, [
    [1, 0, "id", "type", 'Value "x" is not a valid integer.'],
    [1, 1, "sku", "minLength", "String length must be >= 2."],
    [1, 1, "sku", "enum", "Value is not one of the allowed enum values."],
    [1, 2, "price", "minimum", "Value must be >= 0.5."],
    [1, 3, "active", "type", 'Value "maybe" is not a valid boolean.'],
    [1, 4, "date", "type", 'Value "2023-02-29" is not a valid date.'],
    [3, 0, "id", "unique", 'Value "1" is not unique.'],
    [3, 2, "price", "maximum", "Value must be <= 99.5."],
    [3, 0, "id", "primaryKey", "Duplicate primary key value."],
  ], "comprehensive invalid issue order/paths/messages");

  // Missing values, defaults, short rows, extra columns.
  const basicRequired = JSON.stringify({
    fields: [
      { name: "name", type: "string", constraints: { required: true } },
      { name: "age", type: "integer", constraints: { required: true } },
      { name: "note", type: "string" },
    ],
  });
  expectIssues(tableOf([["", "x", ""], ["Ada"], ["Ada", "7", ""]], ["name", "age", "note"]), basicRequired, [
    [1, 0, "name", "required", 'Missing required value in field "name".'],
    [1, 1, "age", "type", 'Value "x" is not a valid integer.'],
    [2, 1, "age", "required", 'Missing required value in field "age".'],
  ], "required, default missingValues, short rows, optional missing skipped");
  const customMissing = JSON.stringify({ fields: [{ name: "a", type: "integer", constraints: { required: true } }], missingValues: ["NA", ""] });
  expectIssues(tableOf([["NA", "x"], [""]]), customMissing, [
    [1, 0, "a", "required", 'Missing required value in field "a".'],
    [2, 0, "a", "required", 'Missing required value in field "a".'],
  ], "custom missingValues exact raw match");
  const noMissing = JSON.stringify({ fields: [{ name: "a", type: "integer", constraints: { required: true } }], missingValues: [] });
  expectIssues(tableOf([[""]]), noMissing, [
    [1, 0, "a", "type", 'Value "" is not a valid integer.'],
  ], "empty missingValues makes empty cell present");
  const shortAndExtra = JSON.stringify({ fields: [{ name: "a", type: "string", constraints: { required: true } }] });
  expectValid(tableOf([["x", "extra"], ["y"]]), shortAndExtra, "extra columns unconstrained and short row field present");
  expectIssues(tableOf([[]]), shortAndExtra, [
    [1, 0, "a", "required", 'Missing required value in field "a".'],
  ], "empty row treated as missing required");
  expectValid(tableOf([[""]]), JSON.stringify({ fields: [{ name: "s", type: "string" }], missingValues: [] }), "string empty cell valid when not missing");

  // Type lexicals.
  const integerSchema = JSON.stringify({ fields: [{ name: "n", type: "integer" }] });
  const numberSchema = JSON.stringify({ fields: [{ name: "n", type: "number" }] });
  const booleanSchema = JSON.stringify({ fields: [{ name: "n", type: "boolean" }] });
  const dateSchema = JSON.stringify({ fields: [{ name: "n", type: "date" }] });
  const stringSchema = JSON.stringify({ fields: [{ name: "n", type: "string" }] });
  expectValid(tableOf([[" +007 "], ["-3"], ["0"]]), integerSchema, "integer lexical sign, leading zeros, whitespace");
  expectIssues(tableOf([["1.0"], ["-"], ["1e2"]]), integerSchema, [
    [1, 0, "n", "type", 'Value "1.0" is not a valid integer.'],
    [2, 0, "n", "type", 'Value "-" is not a valid integer.'],
    [3, 0, "n", "type", 'Value "1e2" is not a valid integer.'],
  ], "integer lexical failures");
  expectValid(tableOf([["1"], ["-2"]]), integerSchema, "integer plain values");
  expectValid(tableOf([[".5"], ["1."], [" +2.5e-1 "], ["1E3"]]), numberSchema, "number lexical forms");
  expectIssues(tableOf([["1e"], ["NaN"], ["Infinity"], ["0x10"]]), numberSchema, [
    [1, 0, "n", "type", 'Value "1e" is not a valid number.'],
    [2, 0, "n", "type", 'Value "NaN" is not a valid number.'],
    [3, 0, "n", "type", 'Value "Infinity" is not a valid number.'],
    [4, 0, "n", "type", 'Value "0x10" is not a valid number.'],
  ], "number lexical failures");
  expectValid(tableOf([[" true "], ["false"], ["1"], ["0"]]), booleanSchema, "boolean lexical forms");
  expectIssues(tableOf([["True"], ["yes"], ["2"]]), booleanSchema, [
    [1, 0, "n", "type", 'Value "True" is not a valid boolean.'],
    [2, 0, "n", "type", 'Value "yes" is not a valid boolean.'],
    [3, 0, "n", "type", 'Value "2" is not a valid boolean.'],
  ], "boolean lexical failures");
  expectValid(tableOf([["2024-02-29"], ["2000-02-29"], ["1900-02-28"], [" 2024-12-31 "]]), dateSchema, "date valid leap/Gregorian");
  expectIssues(tableOf([["2023-02-29"], ["1900-02-29"], ["2024-13-01"], ["2024-00-10"], ["2024-04-31"], ["0000-01-01"], ["2024-2-3"]]), dateSchema, [
    [1, 0, "n", "type", 'Value "2023-02-29" is not a valid date.'],
    [2, 0, "n", "type", 'Value "1900-02-29" is not a valid date.'],
    [3, 0, "n", "type", 'Value "2024-13-01" is not a valid date.'],
    [4, 0, "n", "type", 'Value "2024-00-10" is not a valid date.'],
    [5, 0, "n", "type", 'Value "2024-04-31" is not a valid date.'],
    [6, 0, "n", "type", 'Value "0000-01-01" is not a valid date.'],
    [7, 0, "n", "type", 'Value "2024-2-3" is not a valid date.'],
  ], "date lexical/calendar failures");
  expectValid(tableOf([["a"], [" a "], [""]]), JSON.stringify({ fields: [{ name: "n", type: "string" }], missingValues: [] }), "string is never trimmed and accepts any text");

  // Constraint order/messages and Unicode length.
  expectIssues(tableOf([["a"]]), JSON.stringify({ fields: [{ name: "s", constraints: { minLength: 2, maxLength: 0, pattern: "^[A-Z]+$", enum: ["AB"] } }] }), [
    [1, 0, "s", "minLength", "String length must be >= 2."],
    [1, 0, "s", "maxLength", "String length must be <= 0."],
    [1, 0, "s", "pattern", 'String does not match pattern "^[A-Z]+$".'],
    [1, 0, "s", "enum", "Value is not one of the allowed enum values."],
  ], "string constraints fixed order");
  expectIssues(tableOf([["😀"]]), JSON.stringify({ fields: [{ name: "s", constraints: { minLength: 2 } }] }), [
    [1, 0, "s", "minLength", "String length must be >= 2."],
  ], "minLength counts code points");
  expectValid(tableOf([["😀"]]), JSON.stringify({ fields: [{ name: "s", constraints: { maxLength: 1 } }] }), "maxLength counts code points");
  expectIssues(tableOf([[" a"]]), JSON.stringify({ fields: [{ name: "s", constraints: { enum: ["a"] } }] }), [
    [1, 0, "s", "enum", "Value is not one of the allowed enum values."],
  ], "enum raw text exact");
  const boundsSchema = JSON.stringify({ fields: [{ name: "n", type: "number", constraints: { minimum: 0, maximum: 10 } }] });
  expectValid(tableOf([["0"], ["10"], [" 10 "]]), boundsSchema, "inclusive numeric bounds");
  expectIssues(tableOf([["-0.1"], ["10.1"]]), boundsSchema, [
    [1, 0, "n", "minimum", "Value must be >= 0."],
    [2, 0, "n", "maximum", "Value must be <= 10."],
  ], "numeric bounds failures inclusive");
  expectIssues(tableOf([["x"]]), JSON.stringify({ fields: [{ name: "n", type: "integer", constraints: { minimum: 1, enum: ["1"] } }] }), [
    [1, 0, "n", "type", 'Value "x" is not a valid integer.'],
  ], "type failure suppresses constraints");

  // Unique semantics.
  const uniqueSchema = JSON.stringify({ fields: [{ name: "code", type: "string", constraints: { unique: true } }] });
  expectIssues(tableOf([["A"], ["A"], [""], ["A"]]), uniqueSchema, [
    [2, 0, "code", "unique", 'Value "A" is not unique.'],
    [4, 0, "code", "unique", 'Value "A" is not unique.'],
  ], "unique tracks raw non-missing values and skips missing");
  const uniqueInt = JSON.stringify({ fields: [{ name: "n", type: "integer", constraints: { unique: true } }] });
  expectIssues(tableOf([["1"], ["01"], ["x"], ["1"], ["x"]]), uniqueInt, [
    [3, 0, "n", "type", 'Value "x" is not a valid integer.'],
    [4, 0, "n", "unique", 'Value "1" is not unique.'],
    [5, 0, "n", "type", 'Value "x" is not a valid integer.'],
  ], "unique ignores type-invalid and compares raw valid values");

  // Primary keys single, composite, missing, duplicate, and combined with field issues.
  const pkSingle = JSON.stringify({ fields: [{ name: "a", type: "string" }, { name: "b", type: "string" }], primaryKey: ["a"] });
  expectIssues(tableOf([["x", "1"], ["x", "2"], ["", "3"], ["z", "4"]]), pkSingle, [
    [2, 0, "a", "primaryKey", "Duplicate primary key value."],
    [3, 0, "a", "primaryKey", 'Missing primary key value in field "a".'],
  ], "single primary key duplicate then missing");
  const pkComposite = JSON.stringify({ fields: [{ name: "a", type: "string" }, { name: "b", type: "string" }], primaryKey: ["a", "b"] });
  expectIssues(tableOf([["x", "1"], ["x", "1"], ["x", "2"], ["", "1"], ["y", ""]]), pkComposite, [
    [2, 0, "a", "primaryKey", "Duplicate primary key value."],
    [4, 0, "a", "primaryKey", 'Missing primary key value in field "a".'],
    [5, 1, "b", "primaryKey", 'Missing primary key value in field "b".'],
  ], "composite primary key duplicate and missing components");
  expectIssues(tableOf([[""], ["x"], ["x"]]), JSON.stringify({ fields: [{ name: "a", constraints: { required: true, unique: true } }], primaryKey: "a" }), [
    [1, 0, "a", "required", 'Missing required value in field "a".'],
    [1, 0, "a", "primaryKey", 'Missing primary key value in field "a".'],
    [3, 0, "a", "unique", 'Value "x" is not unique.'],
    [3, 0, "a", "primaryKey", "Duplicate primary key value."],
  ], "primary key string normalization and ordering after field issues");

  // Schema errors.
  const okSchema = JSON.stringify({ fields: [{ name: "a" }] });
  expectError(null, okSchema, "Table must have a rows array.", "null table");
  expectError({ rows: "x" }, okSchema, "Table must have a rows array.", "rows not array");
  expectError({ header: [1], rows: [] }, okSchema, "Table header must be an array of strings.", "malformed header");
  expectError({ header: null, rows: [["x"], ["y", 2]] }, okSchema, "Table rows must be arrays of strings.", "non-string cell");
  expectError({ header: null, rows: [["x"], "bad"] }, okSchema, "Table rows must be arrays of strings.", "row not array");
  expectError(tableOf([["x"]]), 5, "Schema must be a string.", "schema non-string");
  expectError(tableOf([["x"]]), "{bad", "Schema is not valid JSON.", "schema invalid JSON");
  expectError(tableOf([["x"]]), "   ", "Schema is not valid JSON.", "schema empty");
  expectError(tableOf([["x"]]), "[]", "Schema must be a JSON object.", "schema root array");
  expectError(tableOf([["x"]]), '"x"', "Schema must be a JSON object.", "schema root string");
  expectError(tableOf([["x"]]), "null", "Schema must be a JSON object.", "schema root null");
  expectError(tableOf([["x"]]), "5", "Schema must be a JSON object.", "schema root number");
  expectError(tableOf([["x"]]), "{}", "Invalid schema keyword: fields.", "fields missing");
  expectError(tableOf([["x"]]), '{"fields":[]}', "Invalid schema keyword: fields.", "fields empty");
  expectError(tableOf([["x"]]), '{"fields":"a"}', "Invalid schema keyword: fields.", "fields not array");
  expectError(tableOf([["x"]]), '{"fields":[null]}', "Invalid schema keyword: fields.", "field descriptor null");
  expectError(tableOf([["x"]]), '{"fields":[[]]}', "Invalid schema keyword: fields.", "field descriptor array");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a"}],"foreignKeys":[]}', "Unsupported schema keyword: foreignKeys.", "unsupported top-level keyword");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","format":"email"}]}', "Unsupported schema keyword: format.", "unsupported field keyword");
  expectError(tableOf([["x"]]), '{"fields":[{"type":"string"}]}', "Invalid schema keyword: name.", "field name missing");
  expectError(tableOf([["x"]]), '{"fields":[{"name":""}]}', "Invalid schema keyword: name.", "field name empty");
  expectError(tableOf([["x"]]), '{"fields":[{"name":5}]}', "Invalid schema keyword: name.", "field name non-string");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a"},{"name":"a"}]}', "Duplicate schema field: a.", "duplicate field name");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","type":5}]}', "Invalid schema keyword: type.", "type non-string");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","type":"object"}]}', "Unsupported schema type: object.", "unsupported type");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","type":"any"}]}', "Unsupported schema type: any.", "unsupported type any");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","constraints":[]}]}', "Invalid schema keyword: constraints.", "constraints non-object");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","constraints":{"format":"x"}}]}', "Unsupported schema constraint: format.", "unsupported constraint keyword");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","constraints":{"required":"yes"}}]}', "Invalid schema constraint: required.", "required non-boolean");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","constraints":{"unique":1}}]}', "Invalid schema constraint: unique.", "unique non-boolean");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","constraints":{"minLength":-1}}]}', "Invalid schema constraint: minLength.", "negative minLength");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","constraints":{"minLength":1.5}}]}', "Invalid schema constraint: minLength.", "fractional minLength");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","constraints":{"maxLength":"2"}}]}', "Invalid schema constraint: maxLength.", "maxLength non-number");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","constraints":{"pattern":5}}]}', "Invalid schema constraint: pattern.", "pattern non-string");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","constraints":{"pattern":"["}}]}', "Invalid schema pattern: [.", "invalid regex pattern");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","constraints":{"enum":[]}}]}', "Invalid schema constraint: enum.", "empty enum");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","constraints":{"enum":[1]}}]}', "Invalid schema constraint: enum.", "enum non-string item");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","constraints":{"enum":"a"}}]}', "Invalid schema constraint: enum.", "enum not array");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","type":"number","constraints":{"minimum":"1"}}]}', "Invalid schema constraint: minimum.", "minimum non-number");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","type":"number","constraints":{"minimum":1e999}}]}', "Invalid schema constraint: minimum.", "minimum non-finite");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","type":"number","constraints":{"maximum":null}}]}', "Invalid schema constraint: maximum.", "maximum non-number");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","type":"integer","constraints":{"minLength":1}}]}', "Invalid schema constraint: minLength.", "minLength not applicable to integer");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","type":"boolean","constraints":{"pattern":"x"}}]}', "Invalid schema constraint: pattern.", "pattern not applicable to boolean");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","type":"string","constraints":{"minimum":1}}]}', "Invalid schema constraint: minimum.", "minimum not applicable to string");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a","type":"date","constraints":{"maximum":1}}]}', "Invalid schema constraint: maximum.", "maximum not applicable to date");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a"}],"primaryKey":[]}', "Invalid schema keyword: primaryKey.", "empty primaryKey array");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a"}],"primaryKey":""}', "Invalid schema keyword: primaryKey.", "empty primaryKey string");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a"}],"primaryKey":5}', "Invalid schema keyword: primaryKey.", "primaryKey non-string");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a"}],"primaryKey":["a","a"]}', "Invalid schema keyword: primaryKey.", "duplicate primaryKey names");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a"}],"primaryKey":"b"}', "Unknown primary key field: b.", "unknown primaryKey field");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a"}],"primaryKey":["a","c"]}', "Unknown primary key field: c.", "unknown composite primaryKey field");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a"}],"missingValues":"x"}', "Invalid schema keyword: missingValues.", "missingValues non-array");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a"}],"missingValues":[1]}', "Invalid schema keyword: missingValues.", "missingValues non-string entry");
  expectError(tableOf([["x"]]), '{"fields":[{"name":"a"}],"missingValues":null}', "Invalid schema keyword: missingValues.", "missingValues null");
  expectValid(tableOf([["x"]]), '{"$schema":"x","title":"t","description":"d","fields":[{"name":"a","title":"A","description":"D"}]}', "annotations ignored");

  // Existing CSV behavior remains intact.
  const parsed = c.parseDelimited("a,b\n1,2\n", { delimiter: ",", header: true });
  assert(parsed.ok === true && eq(parsed.table.rows, [["1", "2"]]) && eq(parsed.table.header, ["a", "b"]), "parseDelimited changed");
  const serialized = c.serializeDelimited(parsed.table, { delimiter: ",", eol: "\n", header: true });
  assert(serialized.ok === true && serialized.text === "a,b\n1,2\n", "serializeDelimited changed");
  assert(eq(c.displayHeaders(parsed.table), ["a", "b"]), "displayHeaders changed");
  assert(eq(c.filterRows(parsed.table, { query: "1" }), [0]), "filterRows changed");
  assert(eq(c.viewRows(parsed.table, {}), [0]), "viewRows changed");
  assert(c.buildExport(parsed.table, { scope: "all", encoding: "utf-8" }).ok === true, "buildExport changed");
  return { cases, subset: ["fields/types/constraints", "missingValues/defaults", "required", "unique", "primaryKey single/composite", "string/integer/number/boolean/date", "length/pattern/enum/bounds", "row/column/field issues", "schema errors", "no mutation"] };
});

// ---------- static page/automation/docs wiring ----------
await run("CSV-SCHEMA-STATIC-01", "Page ids, automation exports, manifest binding, docs wiring, and release snapshot", "US-004, US-005, US-006", async () => {
  const html = (await read("workbenches/csv/index.html")).toString("utf8");
  const ui = (await read("workbenches/csv/csv-ui.js")).toString("utf8");
  const coreSrc = (await read("workbenches/csv/csv-core.js")).toString("utf8");
  const required = ["csv-file", "csv-delimiter", "csv-header", "csv-import-encoding", "csv-filter",
    "csv-sort-mode", "csv-export-encoding", "csv-export-bom", "csv-eol", "csv-export-scope", "csv-export",
    "csv-add-row", "csv-add-col", "csv-delete-row", "csv-delete-col", "csv-undo", "csv-status", "csv-error",
    "csv-table", "csv-summary-column", "csv-summary-scope", "csv-summary", "csv-calc-name",
    "csv-calc-expression", "csv-calc-add", "csv-calc-list", "csv-calc-status", "csv-chart-type",
    "csv-chart-y", "csv-chart-label", "csv-chart-scope", "csv-chart", "csv-chart-status", "csv-chart-table",
    "csv-export-calc-label", "csv-export-calc", "csv-source", "csv-apply-source",
    "csv-schema", "csv-schema-file", "csv-validate", "csv-validation-status", "csv-validation"];
  for (const id of required) {
    const count = (html.match(new RegExp(`id="${id}"`, "g")) || []).length;
    assert(count === 1, `page id ${id} appears ${count} times`);
  }
  assert(/id="csv-validation-status"[^>]*>Not validated\.</.test(html), "csv-validation-status must start as Not validated.");
  assert(/<input[^>]*type="file"[^>]*id="csv-schema-file"|<input[^>]*id="csv-schema-file"[^>]*type="file"/.test(html), "csv-schema-file must be a file input");
  assert(/id="csv-validation"[^>]*role="list"|role="list"[^>]*id="csv-validation"/.test(html), "csv-validation must have role list");
  assert(!/\beval\s*\(/.test(ui + coreSrc + html), "eval is forbidden");
  assert(!/\bnew\s+Function\s*\(/.test(ui + coreSrc + html), "new Function is forbidden");
  assert(!/innerHTML|insertAdjacentHTML|document\.write|outerHTML\s*=/.test(ui + coreSrc + html), "HTML injection API is forbidden");
  assert(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(ui + coreSrc + html), "storage is forbidden");
  assert(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/.test(ui + coreSrc + html), "network access is forbidden");
  const withoutNamespaces = (ui + coreSrc + html).replace(/["']http:\/\/www\.w3\.org\/[^"']*["']/g, '""');
  assert(!/https?:\/\//.test(withoutNamespaces), "remote URL is forbidden");
  assert(!/^\s*import\s/m.test(coreSrc) && !/\brequire\s*\(/.test(coreSrc), "csv-core.js must stay import-free/DOM-free");
  for (const name of ["loadText", "loadBytes", "saveBytes", "markSaved", "getState", "buildExport", "selectCell",
    "serializeSource", "addCalculatedColumn", "setCalculatedColumnName", "removeCalculatedColumn", "setSummary", "setChart",
    "validateCsvSchema", "getValidation"]) {
    assert(new RegExp(`\\b${name}\\b`).test(ui), `csv-ui.js missing ${name}`);
  }
  assert(/export\s+function\s+validateCsvSchema\b/.test(coreSrc), "csv-core.js missing export validateCsvSchema");
  const readme = (await read("README.md")).toString("utf8");
  assert(/Frictionless Table Schema/i.test(readme) && /Table Schema validation/i.test(readme) && /read-only/i.test(readme) && /row/i.test(readme),
    "README does not describe CSV Table Schema validation inspection");
  assert(/increment 6/i.test(readme) || /increments? 1-6/i.test(readme), "README roadmap does not record increment 6");
  for (const n of ["increment 4", "increment 5"]) assert(new RegExp(n, "i").test(readme), `README roadmap lost ${n} wording`);
  assert(/CSV execution (?:is |remains )?closed as data-only|closed as data-only/i.test(readme), "README lost CSV data-only execution decision");
  assert(/Apache-2\.0/i.test(readme) && /LICENSE/.test(readme) && /GitHub/.test(readme), "README does not record Apache-2.0 source license and GitHub publication");
  const arch = (await read("docs/architecture.md")).toString("utf8");
  assert(arch.includes("csv-schema-validation.md#gate-evidence"), "architecture roadmap does not link the CSV schema validation gate");
  assert(/increments? 1-6/i.test(arch), "architecture roadmap does not record CSV increments 1-6");
  assert(arch.includes("csv-last-workspace.md#gate-evidence") && arch.includes("csv-transfers.md#gate-evidence") &&
    arch.includes("csv-calculations-charts.md#gate-evidence") && arch.includes("csv-data-foundation.md#gate-evidence"),
    "architecture lost prior CSV increment links");
  assert(/Apache-2\.0/i.test(arch) && /LICENSE/.test(arch) && /GitHub/.test(arch), "architecture does not record Apache-2.0 source license and GitHub publication");
  const manifest = JSON.parse((await read("adapters/csv/workbench-derivation.json")).toString("utf8"));
  const sourceBytes = await read("workbenches/csv/index.html");
  const adapterBytes = await read("adapters/csv/csv-workbench-adapter.js");
  const derive = await import(pathToFileURL(path.join(root, "adapters/csv/derive.mjs")).href);
  const anchor = '<script type="module" src="./csv-ui.js"></script>';
  const insertIndex = sourceBytes.toString("utf8").indexOf(anchor);
  const inserted = Buffer.from(manifest.insertedLine + "\n");
  const derivedBytes = Buffer.concat([sourceBytes.subarray(0, insertIndex), inserted, sourceBytes.subarray(insertIndex)]);
  assert(manifest.sourceFile === "workbenches/csv/index.html", `manifest sourceFile ${manifest.sourceFile}`);
  assert(manifest.insertIndex === insertIndex, `manifest insertIndex ${manifest.insertIndex} != ${insertIndex}`);
  assert(manifest.sourceBytes === sourceBytes.length && manifest.sourceSha256 === sha(sourceBytes), "manifest source binding mismatch");
  assert(manifest.adapterSha256 === sha(adapterBytes), "manifest adapterSha256 mismatch");
  assert(manifest.derivedBytes === derivedBytes.length && manifest.derivedSha256 === sha(derivedBytes), "manifest derived binding mismatch");
  const derived = derive.deriveCsvWorkbench(sourceBytes, manifest.insertedLine);
  assert(Buffer.from(derived.bytes).equals(derivedBytes) && derived.insertIndex === insertIndex, "derive.mjs output differs");
  assert((await read("VERSION")).toString("utf8") === `${RELEASE_VERSION}\n`, `VERSION is not ${RELEASE_VERSION}`);
  assert(git(["cat-file", "-t", "refs/tags/v0.3.0"]) === "tag", "v0.3.0 is not an annotated tag");
  assert(git(["rev-parse", "v0.3.0^{commit}"]) === RELEASE_TAG_COMMIT, "v0.3.0 tag no longer peels to its release commit");
  try { execFileSync("git", ["merge-base", "--is-ancestor", "v0.3.0^{commit}", "HEAD"], { cwd: root }); }
  catch { throw Error("v0.3.0 release commit is not an ancestor of HEAD"); }
  const releaseUnchanged = git(["diff", "--name-only", `${BASE}..HEAD`, "--", "docs/handoffs/release-0.2.0.md", "docs/handoffs/release-0.3.0.md", "launcher", "scripts/package-mg3.mjs", "contracts"]).split(/\r?\n/).filter(Boolean);
  assert(releaseUnchanged.length === 0, `frozen release/launcher/contracts changed: ${JSON.stringify(releaseUnchanged)}`);
  return { requiredIds: required.length, manifestBound: true, adapterSha256: manifest.adapterSha256,
    sourceBytes: sourceBytes.length, derivedBytes: derivedBytes.length, releaseVersion: RELEASE_VERSION, releaseTagAncestor: true };
});

// ---------- live browser stage ----------
const csvSchemaFixture = JSON.stringify({
  $schema: "https://frictionlessdata.io/schemas/table-schema.json",
  fields: [
    { name: "id", type: "integer", constraints: { required: true, unique: true, minimum: 1 } },
    { name: "sku", type: "string", constraints: { required: true, minLength: 2, pattern: "^[A-Z]+$" } },
    { name: "note", type: "string" },
  ],
  primaryKey: "id",
});
const fixtures = {
  "invalid.csv": Buffer.from("id,sku,note\n1,AB,ok\n2,x,hi\n2,CD,yo\n", "utf8"),
  "valid.csv": Buffer.from("id,sku,note\n1,AB,ok\n", "utf8"),
  "page.csv": Buffer.from("id,sku,note\n1,AB,ok\n2,x,hi\n2,CD,yo\n", "utf8"),
  "schema.json": Buffer.from(csvSchemaFixture, "utf8"),
};
const resetWorkspace = async (ws) => {
  for (const entry of await readdir(ws)) await rm(path.join(ws, entry), { recursive: true, force: true });
  for (const [name, bytes] of Object.entries(fixtures)) await writeFile(path.join(ws, name), bytes);
};

let live = { status: "unrun", reason: "browser battery not requested" };
if (opt.browser) {
  const allResults = { engines: {} };
  let activeEngine = null, activeStage = "setup";
  let browser = null, child = null, lines = null, baseDir = null;
  try {
    if (!opt["playwright-module"]) throw Error("--browser requires --playwright-module");
    const pw = await import(pathToFileURL(path.resolve(opt["playwright-module"])).href);
    baseDir = await mkdtemp(path.join(tmpdir(), "csv-schema-validation-"));
    const ws = path.join(baseDir, "workspace");
    await mkdir(ws, { recursive: true });
    await resetWorkspace(ws);
    child = spawn(process.execPath, [path.join(root, "launcher/main.ts"), "--peer-root", peerRoot, "--workspace", ws, "--close-on-stdin-end"],
      { cwd: root, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    lines = createInterface({ input: child.stdout });
    let stderr = "";
    child.stderr.on("data", (b) => { if (stderr.length < 5000) stderr += b.toString(); });
    const exited = new Promise((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
    const ready = await Promise.race([
      new Promise((resolve, reject) => { lines.once("line", resolve); child.once("error", reject); }),
      delay(30000).then(() => { throw Error("launcher readiness timeout " + stderr); }),
      exited.then((x) => { throw Error(`launcher exited ${JSON.stringify(x)} ${stderr}`); }),
    ]);
    const app = JSON.parse(ready);

    for (const [ename, engine] of [["chromium", pw.chromium], ["firefox", pw.firefox]]) {
      activeEngine = ename;
      await resetWorkspace(ws);
      browser = await engine.launch({ headless: true, timeout: 60000 });
      const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block" });
      const page = await context.newPage();
      page.setDefaultTimeout(25000);
      page.setDefaultNavigationTimeout(30000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
      const downloads = [];
      page.on("download", async (d) => { const p = await d.path().catch(() => null); downloads.push(p ? await readFile(p) : null); });
      const outcomes = {};
      const check = (eng, name, ok, detail) => { if (!ok) throw new Error(`${eng}: ${name}${detail !== undefined ? ": " + JSON.stringify(detail) : ""}`); };

      // --- standalone page: validation controls, issues, linking, clearing, errors, regression ---
      activeStage = "page";
      const externalRequests = [];
      const standalone = await context.newPage();
      standalone.setDefaultTimeout(25000);
      standalone.on("pageerror", (e) => errors.push("standalone: " + String(e).slice(0, 300)));
      standalone.on("request", (req) => { const u = req.url(); if (!u.startsWith(app.peerOrigin) && !u.startsWith("data:") && !u.startsWith("blob:")) externalRequests.push(u); });
      await standalone.goto(app.peerOrigin + "/csv.html", { waitUntil: "load", timeout: 30000 });
      await standalone.waitForFunction(() => window.csvStudio && typeof window.csvStudio.validateCsvSchema === "function" &&
        typeof window.csvStudio.getValidation === "function" && typeof window.csvStudio.loadText === "function" &&
        typeof window.csvStudio.selectCell === "function" && typeof window.csvStudio.getState === "function", null, { timeout: 15000 });
      const initialStatus = await standalone.locator("#csv-validation-status").textContent();
      check(ename, "standalone initial validation status is Not validated.", initialStatus === "Not validated.", initialStatus);
      const initialList = await standalone.locator("#csv-validation").textContent();
      check(ename, "standalone initial validation list is empty", initialList === "", initialList);

      await standalone.evaluate((t) => window.csvStudio.loadText(t, { delimiter: ",", header: true }), fixtures["valid.csv"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.csvStudio.getState(); return s.table && s.table.rows.length === 1 && s.dirty === false; }, null, { timeout: 10000 });
      await standalone.locator("#csv-schema").fill(csvSchemaFixture);
      await standalone.locator("#csv-validate").click();
      await standalone.waitForFunction(() => document.querySelector("#csv-validation-status")?.textContent === "Valid.", null, { timeout: 10000 });
      const validOutcome = await standalone.evaluate(() => {
        const st = window.csvStudio.getState();
        const val = window.csvStudio.getValidation();
        return { st, val, status: document.querySelector("#csv-status")?.textContent, vstatus: document.querySelector("#csv-validation-status")?.textContent,
          list: document.querySelector("#csv-validation")?.textContent, error: document.querySelector("#csv-error")?.textContent };
      });
      check(ename, "standalone valid CSV passes without modifying table, dirty state, or source",
        validOutcome.status === "Table Schema validation passed: 0 issues." && validOutcome.vstatus === "Valid." &&
        validOutcome.list === "" && validOutcome.error === "" && validOutcome.val?.valid === true && validOutcome.val.issues.length === 0 &&
        validOutcome.st.dirty === false && eq(validOutcome.st.table.rows, [["1", "AB", "ok"]]) && validOutcome.st.selected === null, validOutcome);

      await standalone.evaluate((t) => window.csvStudio.loadText(t, { delimiter: ",", header: true }), fixtures["invalid.csv"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.csvStudio.getState(); return s.table && s.table.rows.length === 3 && s.dirty === false; }, null, { timeout: 10000 });
      check(ename, "loading another CSV clears validation display",
        (await standalone.locator("#csv-validation-status").textContent()) === "Not validated." &&
        (await standalone.locator("#csv-validation").textContent()) === "", await standalone.locator("#csv-validation-status").textContent());
      await standalone.locator("#csv-validate").click();
      await standalone.waitForFunction(() => document.querySelector("#csv-validation-status")?.textContent === "Invalid: 4 issues.", null, { timeout: 10000 });
      const invalidOutcome = await standalone.evaluate(() => {
        const st = window.csvStudio.getState();
        const val = window.csvStudio.getValidation();
        const buttons = [...document.querySelectorAll("#csv-validation button")].map((b) => ({ text: b.textContent, rowIndex: b.dataset.rowIndex, columnIndex: b.dataset.columnIndex, keyword: b.dataset.keyword, cls: b.className, type: b.type }));
        return { st, val, status: document.querySelector("#csv-status")?.textContent, vstatus: document.querySelector("#csv-validation-status")?.textContent, buttons };
      });
      check(ename, "standalone invalid CSV renders exact 4 issues/buttons with source locations and leaves table state unchanged",
        invalidOutcome.status === "Table Schema validation found 4 issues." && invalidOutcome.vstatus === "Invalid: 4 issues." &&
        invalidOutcome.val?.valid === false && invalidOutcome.val.issues.length === 4 && invalidOutcome.buttons.length === 4 &&
        invalidOutcome.buttons.every((b) => b.cls.includes("csv-issue") && b.type === "button") &&
        invalidOutcome.buttons[0].rowIndex === "1" && invalidOutcome.buttons[0].columnIndex === "1" && invalidOutcome.buttons[0].keyword === "minLength" &&
        invalidOutcome.buttons[0].text === 'Row 2, field "sku" (3:3) minLength: String length must be >= 2.' &&
        invalidOutcome.buttons[1].text === 'Row 2, field "sku" (3:3) pattern: String does not match pattern "^[A-Z]+$".' &&
        invalidOutcome.buttons[2].text === 'Row 3, field "id" (4:1) unique: Value "2" is not unique.' &&
        invalidOutcome.buttons[3].text === 'Row 3, field "id" (4:1) primaryKey: Duplicate primary key value.' &&
        invalidOutcome.st.dirty === false && eq(invalidOutcome.st.table.rows, [["1", "AB", "ok"], ["2", "x", "hi"], ["2", "CD", "yo"]]) &&
        invalidOutcome.st.parseError === null, invalidOutcome);
      await standalone.locator("#csv-validation button").nth(1).click();
      await standalone.waitForFunction(() => { const s = window.csvStudio.getState(); return s.selected?.rowIndex === 1 && s.selected?.columnIndex === 1; }, null, { timeout: 10000 });
      const linked = await standalone.evaluate(() => {
        const src = document.querySelector("#csv-source");
        return {
          st: window.csvStudio.getState(),
          cellSelected: Boolean(document.querySelector('td.selected textarea[data-row-index="1"][data-column-index="1"]')),
          sourceSelection: src ? src.value.slice(src.selectionStart, src.selectionEnd) : null,
          selectionStart: src?.selectionStart ?? null,
          vstatus: document.querySelector("#csv-validation-status")?.textContent,
          issueCount: document.querySelectorAll("#csv-validation button").length,
        };
      });
      check(ename, "clicking CSV issue selects exact grid cell and source field, preserving validation list",
        linked.st.selected?.rowIndex === 1 && linked.st.selected?.columnIndex === 1 && linked.cellSelected === true &&
        linked.sourceSelection === "x" && linked.selectionStart === 22 && linked.vstatus === "Invalid: 4 issues." &&
        linked.issueCount === 4 && linked.st.dirty === false, linked);

      // Local schema file input loads text without auto-validation or table change.
      await standalone.locator("#csv-schema-file").setInputFiles({ name: "schema.json", type: "application/json", buffer: Buffer.from(csvSchemaFixture, "utf8") });
      await standalone.waitForFunction(() => document.querySelector("#csv-status")?.textContent === "Schema loaded from schema.json.", null, { timeout: 10000 });
      const loadedSchema = await standalone.evaluate(() => ({
        schema: document.querySelector("#csv-schema")?.value,
        vstatus: document.querySelector("#csv-validation-status")?.textContent,
        issues: document.querySelectorAll("#csv-validation button").length,
        val: window.csvStudio.getValidation(),
        st: window.csvStudio.getState(),
      }));
      check(ename, "local schema file loads textarea, clears validation, no auto-validate/table change",
        loadedSchema.schema === csvSchemaFixture && loadedSchema.vstatus === "Not validated." &&
        loadedSchema.issues === 0 && loadedSchema.val === null &&
        eq(loadedSchema.st.table.rows, [["1", "AB", "ok"], ["2", "x", "hi"], ["2", "CD", "yo"]]) &&
        loadedSchema.st.dirty === false && loadedSchema.st.selected?.rowIndex === 1, loadedSchema);

      await standalone.locator("#csv-validate").click();
      await standalone.waitForFunction(() => document.querySelector("#csv-validation-status")?.textContent === "Invalid: 4 issues.", null, { timeout: 10000 });
      await standalone.locator("#csv-schema").fill('{"fields":[{"name":"id"}]}');
      const clearedBySchemaEdit = await standalone.evaluate(() => ({
        vstatus: document.querySelector("#csv-validation-status")?.textContent,
        issues: document.querySelectorAll("#csv-validation button").length,
        val: window.csvStudio.getValidation(),
        rows: window.csvStudio.getState().table.rows,
      }));
      check(ename, "editing schema text clears validation without changing table",
        clearedBySchemaEdit.vstatus === "Not validated." && clearedBySchemaEdit.issues === 0 &&
        clearedBySchemaEdit.val === null && eq(clearedBySchemaEdit.rows, [["1", "AB", "ok"], ["2", "x", "hi"], ["2", "CD", "yo"]]), clearedBySchemaEdit);

      // Fresh page: no data failure.
      const fresh = await context.newPage();
      fresh.setDefaultTimeout(25000);
      fresh.on("pageerror", (e) => errors.push("fresh: " + String(e).slice(0, 300)));
      await fresh.goto(app.peerOrigin + "/csv.html", { waitUntil: "load", timeout: 30000 });
      await fresh.waitForFunction(() => window.csvStudio && typeof window.csvStudio.validateCsvSchema === "function", null, { timeout: 15000 });
      const freshNoDoc = await fresh.evaluate((schema) => {
        const res = window.csvStudio.validateCsvSchema(schema);
        return { res, status: document.querySelector("#csv-status")?.textContent, vstatus: document.querySelector("#csv-validation-status")?.textContent,
          error: document.querySelector("#csv-error")?.textContent, st: window.csvStudio.getState() };
      }, csvSchemaFixture);
      check(ename, "standalone validateCsvSchema with no data fails cleanly unchanged",
        freshNoDoc.res?.ok === false && freshNoDoc.res.error?.message === "No data loaded." &&
        freshNoDoc.status === "Schema validation failed; the table is unchanged." && freshNoDoc.vstatus === "Validation failed." &&
        freshNoDoc.error === "No data loaded." && freshNoDoc.st.table === null, freshNoDoc);
      await fresh.close();

      // Schema failures leave the table/source unchanged.
      await standalone.evaluate((t) => window.csvStudio.loadText(t, { delimiter: ",", header: true }), fixtures["valid.csv"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.csvStudio.getState(); return s.table && s.table.rows.length === 1; }, null, { timeout: 10000 });
      const errorCases = await standalone.evaluate((schemas) => {
        const mk = (schema) => {
          const res = window.csvStudio.validateCsvSchema(schema);
          return { res, status: document.querySelector("#csv-status")?.textContent, vstatus: document.querySelector("#csv-validation-status")?.textContent,
            error: document.querySelector("#csv-error")?.textContent, rows: window.csvStudio.getState().table.rows, dirty: window.csvStudio.getState().dirty };
        };
        return {
          badJson: mk("{bad"),
          foreignKeys: mk(schemas.foreignKeys),
          objectType: mk(schemas.objectType),
          minLengthInt: mk(schemas.minLengthInt),
          badPattern: mk(schemas.badPattern),
          unknownPk: mk(schemas.unknownPk),
          missingValues: mk(schemas.missingValues),
          nonString: mk(5),
        };
      }, {
        foreignKeys: '{"fields":[{"name":"id"}],"foreignKeys":[]}',
        objectType: '{"fields":[{"name":"id","type":"object"}]}',
        minLengthInt: '{"fields":[{"name":"id","type":"integer","constraints":{"minLength":1}}]}',
        badPattern: '{"fields":[{"name":"id","constraints":{"pattern":"["}}]}',
        unknownPk: '{"fields":[{"name":"id"}],"primaryKey":"nope"}',
        missingValues: '{"fields":[{"name":"id"}],"missingValues":"x"}',
      });
      const silentCheck = (key, message) => {
        const x = errorCases[key];
        if (!(x.res?.ok === false && x.res.error?.message === message && x.error === message &&
          x.status === "Schema validation failed; the table is unchanged." && x.vstatus === "Validation failed." &&
          eq(x.rows, [["1", "AB", "ok"]]) && x.dirty === false)) {
          throw new Error(`${ename}: schema failure ${key} exact error/status unchanged: ${JSON.stringify(x)}`);
        }
      };
      silentCheck("badJson", "Schema is not valid JSON.");
      silentCheck("foreignKeys", "Unsupported schema keyword: foreignKeys.");
      silentCheck("objectType", "Unsupported schema type: object.");
      silentCheck("minLengthInt", "Invalid schema constraint: minLength.");
      silentCheck("badPattern", "Invalid schema pattern: [.");
      silentCheck("unknownPk", "Unknown primary key field: nope.");
      silentCheck("missingValues", "Invalid schema keyword: missingValues.");
      silentCheck("nonString", "Schema must be a string.");
      check(ename, "no external requests during standalone validation", externalRequests.length === 0, externalRequests);

      // Valid validation, filter/sort/summary/calc regression; table edit clears validation; schema inert.
      await standalone.locator("#csv-schema").fill(csvSchemaFixture);
      await standalone.locator("#csv-validate").click();
      await standalone.waitForFunction(() => document.querySelector("#csv-validation-status")?.textContent === "Valid.", null, { timeout: 10000 });
      await standalone.locator("#csv-filter").fill("1");
      const filteredState = await standalone.evaluate(() => ({
        visible: window.csvStudio.getState().visibleRowIndexes,
        vstatus: document.querySelector("#csv-validation-status")?.textContent,
        list: document.querySelectorAll("#csv-validation button").length,
      }));
      await standalone.locator("#csv-filter").fill("");
      check(ename, "filtering does not clear validation or alter table",
        filteredState.vstatus === "Valid." && filteredState.list === 0 && filteredState.visible.length === 1, filteredState);
      await standalone.locator("#csv-sort-0").click();
      await standalone.locator("#csv-calc-name").fill("Double");
      await standalone.locator("#csv-calc-expression").fill("[id] * 2");
      await standalone.locator("#csv-calc-add").click();
      const derived = await standalone.evaluate(() => {
        const st = window.csvStudio.getState();
        return { calc: st.calculatedColumns.map((c) => c.name), summary: st.summary !== null, chart: st.chart !== null,
          vstatus: document.querySelector("#csv-validation-status")?.textContent };
      });
      check(ename, "sort/summary/chart/calculated column still work and preserve validation",
        eq(derived.calc, ["Double"]) && derived.vstatus === "Valid." && derived.summary === true && derived.chart === true, derived);
      await standalone.locator("#csv-schema").fill("<script>window.__csvPwned = 1;</script>");
      const inert = await standalone.evaluate(() => window.__csvPwned === undefined);
      check(ename, "schema textarea content stays inert", inert === true, inert);

      // Source apply changes the table, clears validation, and persists exact source serialization.
      await standalone.locator("#csv-source").fill("id,sku,note\n3,CD,yo\n");
      await standalone.locator("#csv-apply-source").click();
      await standalone.waitForFunction(() => { const s = window.csvStudio.getState(); return s.table && s.table.rows.length === 1 && s.table.rows[0][0] === "3"; }, null, { timeout: 10000 });
      const afterApply = await standalone.evaluate(() => ({
        rows: window.csvStudio.getState().table.rows,
        dirty: window.csvStudio.getState().dirty,
        vstatus: document.querySelector("#csv-validation-status")?.textContent,
        issues: document.querySelectorAll("#csv-validation button").length,
        val: window.csvStudio.getValidation(),
      }));
      check(ename, "source apply changes table, clears validation, leaves source serialization working",
        eq(afterApply.rows, [["3", "CD", "yo"]]) && afterApply.dirty === true &&
        afterApply.vstatus === "Not validated." && afterApply.issues === 0 && afterApply.val === null, afterApply);
      await standalone.close();
      outcomes.page = { valid: true, invalid: true, issueLinking: true, schemaFile: true, schemaEditClears: true,
        formatErrors: true, filtering: true, derivedRegression: true, inert: true, sourceApplyClears: true };
      outcomes.pageNoExternalRequests = externalRequests.length === 0;

      // --- launcher: CSV validation is read-only; existing source edit/Save remain ---
      activeStage = "launch";
      await page.goto(app.origin, { waitUntil: "domcontentloaded" });
      const frame = () => {
        const f = page.frames().find((x) => x.url().startsWith(app.peerOrigin + "/csv-workbench.html"));
        if (!f) throw Error(`${ename}: CSV workbench frame not found`);
        return f;
      };
      const tableRows = async () => await frame().evaluate(() => { const st = window.csvStudio.getState(); return st.table ? st.table.rows : null; });
      const open = async (name, expectedRows) => {
        await page.locator("#csv-path").fill(name);
        await page.locator("#csv-open").click();
        await page.waitForFunction((n) => (document.querySelector("#csv-status")?.textContent || "").startsWith(`Read ${n} through the service`), name, { timeout: 20000 });
        await page.waitForFunction((n) => (document.querySelector("#csv-dirty")?.textContent || "").includes(`"${n}"`), name, { timeout: 20000 });
        const end = Date.now() + 15000;
        let observed = null;
        while (Date.now() < end) {
          try { observed = await tableRows(); } catch { observed = null; }
          if (observed && eq(observed, expectedRows)) return;
          await delay(100);
        }
        throw Error(`${ename} open ${name}: observed ${JSON.stringify(observed)}`);
      };
      await page.locator("#csv-load").click();
      await page.waitForFunction(() => (document.querySelector("#csv-status")?.textContent || "").includes("Workbench connected"), null, { timeout: 25000 });
      const expectedRows = [["1", "AB", "ok"], ["2", "x", "hi"], ["2", "CD", "yo"]];
      await open("page.csv", expectedRows);
      const beforeDisk = await readFile(path.join(ws, "page.csv"));
      await frame().locator("#csv-schema").fill(csvSchemaFixture);
      await frame().locator("#csv-validate").click();
      await frame().waitForFunction(() => document.querySelector("#csv-validation-status")?.textContent === "Invalid: 4 issues.", null, { timeout: 15000 });
      await frame().locator("#csv-validation button").nth(1).click();
      await frame().waitForFunction(() => { const s = window.csvStudio.getState(); return s.selected?.rowIndex === 1 && s.selected?.columnIndex === 1; }, null, { timeout: 10000 });
      const launcherValidate = await frame().evaluate(() => {
        const src = document.querySelector("#csv-source");
        return {
          st: window.csvStudio.getState(), vstatus: document.querySelector("#csv-validation-status")?.textContent,
          issueText: document.querySelector("#csv-validation button")?.textContent,
          sourceSelection: src ? src.value.slice(src.selectionStart, src.selectionEnd) : null,
          val: window.csvStudio.getValidation(),
        };
      });
      const shellDirtyAfterValidate = await page.locator("#csv-dirty").textContent();
      check(ename, "launcher validation shows issues/links cell and source, leaves dirty clean and disk unchanged",
        launcherValidate.st.dirty === false && launcherValidate.vstatus === "Invalid: 4 issues." &&
        launcherValidate.issueText.includes('Row 2, field "sku" (3:3) minLength:') && launcherValidate.sourceSelection === "x" &&
        launcherValidate.val?.issues?.length === 4 && eq(launcherValidate.st.table.rows, expectedRows) &&
        (await readFile(path.join(ws, "page.csv"))).equals(beforeDisk) &&
        !shellDirtyAfterValidate.includes("DIRTY"), { launcherValidate, shellDirtyAfterValidate, downloads: downloads.length });
      // Source edit/Apply clears validation, marks dirty, Save writes exact bytes.
      await frame().locator("#csv-source").fill("id,sku,note\n1,AB,ok\n");
      await frame().locator("#csv-apply-source").click();
      await frame().waitForFunction(() => { const s = window.csvStudio.getState(); return s.table && s.table.rows.length === 1 && s.dirty === true; }, null, { timeout: 15000 });
      await frame().waitForFunction(() => document.querySelector("#csv-validation-status")?.textContent === "Not validated.", null, { timeout: 10000 });
      await page.waitForFunction(() => (document.querySelector("#csv-dirty")?.textContent || "").includes("DIRTY"), null, { timeout: 15000 });
      const beforeSave = await page.locator("#csv-status").textContent();
      await page.locator("#csv-save").click();
      await page.waitForFunction((prev) => { const s = document.querySelector("#csv-status")?.textContent || ""; return s !== prev && /^Saved page\.csv:/.test(s); }, beforeSave, { timeout: 25000 });
      const diskAfter = await readFile(path.join(ws, "page.csv"), "utf8");
      check(ename, "source editing/Save still writes exact bytes after CSV validation",
        diskAfter === "id,sku,note\n1,AB,ok\n" && !(await frame().evaluate(() => window.csvStudio.getState().dirty)), diskAfter);
      check(ename, "no downloads/page errors in launcher stages", downloads.length === 0 && errors.length === 0, { downloads: downloads.length, errors });
      outcomes.launch = { validationReadOnly: true, issueLinked: true, sourceEditCleared: true, saveExact: true };
      outcomes.noPageErrors = errors.length === 0;
      allResults.engines[ename] = outcomes;
      await context.close();
      await browser.close();
      browser = null;
    }
    live = { status: "pass", results: allResults, launcher: { origin: app.origin, peerOrigin: app.peerOrigin } };
  } catch (e) {
    live = { status: "fail", reason: String(e && e.stack || e).slice(0, 2200), failedStage: activeStage, failedEngine: activeEngine, results: allResults };
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (child) { try { child.stdin.end(); } catch {} if (baseDir) await rm(baseDir, { recursive: true, force: true }).catch(() => undefined); }
    if (lines) lines.close();
  }
}

const browserRows = [
  ["CSV-SCHEMA-PAGE-01", "Standalone CSV Table Schema validation UI: schema paste/file, issues, cell/source linking, clearing, errors, regression", "US-004, US-005, US-006", "page"],
  ["CSV-SCHEMA-LAUNCH-01", "Launcher CSV validation read-only, issue linking, source edit/Save preserved", "US-004, US-006", "launch"],
];
function browserRowStatus(failedHere, engineResults) {
  if (engineResults.length === 0) return "unrun";
  if (failedHere) return "fail";
  if (engineResults.length !== 2 || engineResults.some((v) => !v.detail)) return "unrun";
  return "pass";
}
const zeroControl = browserRowStatus(false, []);
if (zeroControl !== "unrun") throw Error(`zero-engine status control failed: expected unrun, observed ${zeroControl}`);
report.controls = [{ name: "zero-browser-engine row classification", expected: "unrun", observed: zeroControl, passed: true }];

if (!opt.browser) {
  for (const [id, name, req] of browserRows) skip(id, name, req, "browser battery not run (--browser omitted)");
  skip("CSV-SCHEMA-BRW-01", "Chromium live behavior", "US-006", "browser battery not run (--browser omitted)");
  skip("CSV-SCHEMA-BRW-02", "Firefox live behavior", "US-006", "browser battery not run (--browser omitted)");
} else {
  for (const [id, name, req, key] of browserRows) {
    const values = Object.entries(live.results?.engines || {}).map(([engine, result]) => ({ engine, detail: result[key] }));
    const failedHere = live.status === "fail" && live.failedStage === key;
    const status = browserRowStatus(failedHere, values);
    row(id, name, req, status, status === "pass"
      ? Object.fromEntries(values.map((v) => [v.engine, v.detail]))
      : { reason: values.length === 0 ? (live.reason || "no browser engine produced a result") : failedHere ? live.reason : "required browser assertion not completed in both engines", failedEngine: live.failedEngine, completed: Object.fromEntries(values.filter((v) => v.detail).map((v) => [v.engine, v.detail])) });
  }
  for (const [id, name, key] of [["CSV-SCHEMA-BRW-01", "Chromium live behavior", "chromium"], ["CSV-SCHEMA-BRW-02", "Firefox live behavior", "firefox"]]) {
    const detail = live.results?.engines?.[key];
    const failedHere = live.status === "fail" && live.failedEngine === key;
    const status = detail ? "pass" : failedHere ? "fail" : "unrun";
    row(id, name, "US-006", status, status === "pass" ? { stages: Object.keys(detail), noPageErrors: detail.noPageErrors === true }
      : { reason: failedHere ? live.reason : (live.reason || "this engine did not complete"), failedStage: failedHere ? live.failedStage : undefined });
  }
}
report.live = live.status === "pass" ? { status: "pass" } : { status: live.status, reason: live.reason, failedStage: live.failedStage, failedEngine: live.failedEngine };

// ---------- package ----------
await run("CSV-SCHEMA-PKG-01", "Deterministic package and packaged CSV derivation/routes", "US-008", async () => {
  const build = async (label) => {
    const dir = path.join(out, `package-${label}`);
    await rm(dir, { recursive: true, force: true });
    const r = spawnSync(process.execPath, [path.join(root, "scripts/package-mg3.mjs"), dir], { cwd: root, encoding: "utf8", timeout: 120000 });
    assert(r.status === 0, `package build ${label} failed: ${(r.stderr || r.stdout).slice(-700)}`);
    const files = [];
    const walk = async (d) => {
      for (const e of await readdir(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) await walk(p); else files.push(path.relative(dir, p).replaceAll("\\", "/"));
      }
    };
    await walk(dir);
    files.sort();
    const manifestBytes = await readFile(path.join(dir, "release-manifest.json"));
    return { dir, files, manifestBytes, manifest: JSON.parse(manifestBytes.toString("utf8")) };
  };
  const a = await build("a"), b = await build("b");
  assert(a.manifestBytes.equals(b.manifestBytes), "release manifest differs between two builds");
  assert(eq(a.files, b.files), "package file list differs between builds");
  assert(a.files.length === 32 && Object.keys(a.manifest.files || {}).length === 31, `package counts ${a.files.length}/${Object.keys(a.manifest.files || {}).length}`);
  assert(a.manifest.version === RELEASE_VERSION, `manifest version ${a.manifest.version}`);
  assert(a.manifest.suite.revision === report.candidate.head && a.manifest.suite.tree === report.candidate.tree, "manifest suite identity mismatch");
  for (const name of ["workbenches/csv/index.html", "workbenches/csv/csv-ui.js",
    "workbenches/csv/csv-core.js", "workbenches/csv/csv-calc.js", "adapters/csv/workbench-derivation.json"]) {
    assert(a.files.includes(name), `package omits ${name}`);
    assert(sha(await readFile(path.join(a.dir, name))) === sha(await read(name)), `package ${name} differs from repo`);
    assert(a.manifest.files[name] === sha(await readFile(path.join(a.dir, name))), `manifest hash mismatch for ${name}`);
  }
  const ws = path.join(out, "package-ws");
  await rm(ws, { recursive: true, force: true }); await mkdir(ws, { recursive: true });
  await writeFile(path.join(ws, "seed.txt"), "seed\n");
  const child = spawn(process.execPath, [path.join(a.dir, "launcher/main.ts"), "--peer-root", peerRoot,
    "--workspace", ws, "--close-on-stdin-end"], { cwd: a.dir, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const lines = createInterface({ input: child.stdout });
  let stderr = "";
  child.stderr.on("data", (b) => { if (stderr.length < 8000) stderr += b.toString(); });
  const closed = new Promise((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
  try {
    const readyLine = await Promise.race([
      new Promise((resolve, reject) => { lines.once("line", resolve); child.once("error", reject); }),
      delay(30000).then(() => { throw Error(`packaged readiness timeout ${stderr}`); }),
      closed.then((x) => { throw Error(`packaged exited ${JSON.stringify(x)} ${stderr}`); }),
    ]);
    const app = JSON.parse(readyLine);
    const routes = {};
    for (const [route, file, type] of [
      ["/csv.html", "workbenches/csv/index.html", "text/html"],
      ["/csv-ui.js", "workbenches/csv/csv-ui.js", "text/javascript"],
      ["/csv-core.js", "workbenches/csv/csv-core.js", "text/javascript"],
      ["/csv-calc.js", "workbenches/csv/csv-calc.js", "text/javascript"],
      ["/csv-workbench-adapter.js", "adapters/csv/csv-workbench-adapter.js", "text/javascript"],
    ]) {
      const res = await fetch(app.peerOrigin + route);
      const bytes = Buffer.from(await res.arrayBuffer());
      assert(res.status === 200 && bytes.equals(await read(file)), `packaged ${route} bytes/status differ (${res.status})`);
      assert((res.headers.get("content-type") || "").includes(type), `packaged ${route} content-type ${res.headers.get("content-type")}`);
      assert(!res.headers.get("content-security-policy"), `packaged ${route} unexpectedly carries CSP`);
      routes[route] = { bytes: bytes.length, sha256: sha(bytes) };
    }
    const derivedRes = await fetch(app.peerOrigin + "/csv-workbench.html");
    const derivedText = await derivedRes.text();
    assert(derivedRes.status === 200 && derivedText.includes('<script src="/csv-workbench-adapter.js"></script>'), "packaged derived CSV page missing");
    assert(derivedRes.headers.get("content-security-policy") === `frame-ancestors ${app.origin}`, `packaged derived CSP ${derivedRes.headers.get("content-security-policy")}`);
    const shellText = await (await fetch(app.origin + "/")).text();
    assert(shellText.includes("csv-load"), "packaged shell missing CSV section");
    const csvText = await (await fetch(app.peerOrigin + "/csv.html")).text();
    for (const id of ["csv-validate", "csv-schema", "csv-schema-file", "csv-validation-status", "csv-validation", "csv-export", "csv-apply-source", "csv-calc-add"]) {
      assert(csvText.includes(`id="${id}"`), `packaged CSV page missing ${id}`);
    }
    return { entries: a.files.length, hashedFiles: Object.keys(a.manifest.files).length, manifestSha256: sha(a.manifestBytes),
      deterministic: true, version: a.manifest.version, suite: a.manifest.suite, routes, derivedCsp: derivedRes.headers.get("content-security-policy") };
  } finally {
    try { child.stdin.end(); } catch {}
    await Promise.race([closed, delay(5000)]);
    try { child.kill(); } catch {}
    lines.close();
  }
});

// ---------- accepted CSV battery regression ----------
await run("CSV-SCHEMA-REG-01", "Accepted CSV launcher/calc/base batteries pass at this head with both browsers", "US-006", async () => {
  const target = path.join(out, "reg-csv-launcher");
  await rm(target, { recursive: true, force: true });
  const args = [path.join(root, "scripts/check-csv-launcher.mjs"), target, "--peer-root", peerRoot];
  if (opt.browser) args.push("--browser", "--playwright-module", path.resolve(opt["playwright-module"]));
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 1800000 });
  const reportPath = path.join(target, "csv-launcher-report.json");
  let bytes, rep;
  try { bytes = await readFile(reportPath); rep = JSON.parse(bytes.toString("utf8")); }
  catch { throw Error(`CSV launcher battery produced no report (exit ${r.status}): ${(r.stderr || "").slice(-700)}`); }
  const c = rep.summary;
  const total = rep.checks.length;
  assert(r.status === 0 && total === 16 && (c.fail || 0) === 0 && (c.blocked || 0) === 0 && (c.info || 0) === 0,
    `CSV launcher battery failed: total=${total} ${JSON.stringify(c)} ${(r.stderr || "").slice(-500)}`);
  if (opt.browser) assert((c.pass || 0) === 16 && (c.unrun || 0) === 0, `CSV launcher counts unexpected: ${JSON.stringify(c)}`);
  else assert((c.pass || 0) + (c.unrun || 0) === 16, `CSV launcher counts unexpected: ${JSON.stringify(c)}`);
  const nested = {};
  for (const [label, rel, expected] of [
    ["csv-base", "reg-csv/csv-report.json", 17],
    ["csv-calc", "reg-csv-calc/csv-calc-report.json", 13],
  ]) {
    const nb = await readFile(path.join(target, rel));
    const nr = JSON.parse(nb.toString("utf8"));
    assert(Array.isArray(nr.checks) && nr.checks.length === expected, `${label} nested row count ${nr.checks && nr.checks.length} != ${expected}`);
    assert((nr.summary.total || nr.checks.length) === expected && (nr.summary.fail || 0) === 0, `${label} nested summary unexpected: ${JSON.stringify(nr.summary)}`);
    if (opt.browser) assert((nr.summary.pass || 0) === expected && (nr.summary.unrun || 0) === 0, `${label} browser summary unexpected: ${JSON.stringify(nr.summary)}`);
    else assert((nr.summary.pass || 0) + (nr.summary.unrun || 0) === expected, `${label} nested summary unexpected: ${JSON.stringify(nr.summary)}`);
    nested[label] = { summary: nr.summary, reportSha256: sha(nb) };
  }
  return { total, summary: c, reportSha256: sha(bytes), nested };
});

// ---------- final self ----------
await run("CSV-SCHEMA-SELF-02", "Worktree still clean; battery bytes tracked and unchanged", "US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  assert(status === "", `worktree became dirty during verification:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-csv-schema-validation.mjs"]) === "scripts/check-csv-schema-validation.mjs", "battery is not tracked");
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, batterySha256: sha(await read("scripts/check-csv-schema-validation.mjs")) };
});

// ---------- report ----------
report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
const reportPath = path.join(out, "csv-schema-validation-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.blocked} blocked / ${report.summary.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(await readFile(reportPath))}`);
process.exit(hasFail ? 1 : 0);
