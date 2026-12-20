#!/usr/bin/env node
// Independent battery for Structured Studio JSON Schema validation inspection
// (US-007 increment 11). Authored by the Architect; core/UI/index/manifest/
// docs edits are coder-authored. Browser rows run only with --browser and a
// local Playwright module; every row that cannot run is recorded unrun.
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
const usage = "node scripts/check-structured-json-schema.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser --playwright-module <path>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out || out === root ||
    out.startsWith(root + path.sep) || !opt["peer-root"] || !path.isAbsolute(opt["peer-root"])) {
  console.error(usage);
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const BASE = "ce0aa4988f22ce8c5314ec5b61695fb41f030a2c";
const RELEASE_VERSION = "0.4.1";
const RELEASE_TAG_COMMIT = "e08c0b6cf6929b1c487d99c62031c1114f216af5";
const AUTHORIZED = new Set([
  "workbenches/structured/index.html", "workbenches/structured/structured-ui.js",
  "workbenches/structured/structured-core.js", "adapters/structured/workbench-derivation.json",
  "workbenches/csv/csv-core.js", "workbenches/csv/csv-ui.js", "workbenches/csv/index.html", "adapters/csv/workbench-derivation.json",
  "VERSION", "README.md", "docs/release.md", "docs/architecture.md", "model/README.md", "docs/handoffs/release-0.4.0.md", "docs/handoffs/release-0.4.1.md", "scripts/check-release-0.4.0.mjs", "scripts/check-release-0.4.1.mjs", "scripts/release-rehearse-0.4.0.mjs", "scripts/release-rehearse-0.4.1.mjs", "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs", "LICENSE", "NOTICE",
  "docs/handoffs/structured-json-schema.md",
  "scripts/check-structured-json-schema.mjs",
  "docs/handoffs/structured-xml-schema.md", "scripts/check-structured-xml-schema.mjs",
  "docs/handoffs/csv-schema-validation.md", "scripts/check-csv-schema-validation.mjs",
  "scripts/check-structured-launcher.mjs", "scripts/check-structured-editing.mjs",
  "scripts/check-structured-xml.mjs", "scripts/check-structured-html.mjs",
  "scripts/check-structured-xml-tree-edit.mjs", "scripts/check-structured-html-tree-edit.mjs",
  "scripts/check-structured-serializers.mjs",
  "scripts/check-csv-launcher.mjs", "scripts/check-csv-transfers.mjs",
  "scripts/check-structured-transfers.mjs", "scripts/check-structured-tree-edit.mjs",
  "scripts/check-release-0.2.0.mjs", "scripts/check-release-0.3.0.mjs",
]);
const FROZEN = [
  "launcher", "contracts", "model/unified-studio.sysml", "scripts/fixtures",
  "adapters/csv/csv-workbench-adapter.js", "adapters/csv/derive.mjs", "adapters/notepad", "adapters/markdown", "adapters/notebook",
  "adapters/structured/structured-workbench-adapter.js", "adapters/structured/derive.mjs",
  "workbenches/csv/csv-calc.js", "scripts/package-mg3.mjs", "scripts/verify-pins.mjs", "scripts/release-rehearse.mjs",
  "scripts/check-structured.mjs", "scripts/check-csv.mjs", "scripts/check-csv-calc.mjs",
  "scripts/check-csv-last-workspace.mjs",
  "scripts/check-mg3.mjs", "scripts/check-mg4.mjs", "scripts/check-mg4-markdown.mjs",
  "scripts/check-mg4-notebook.mjs", "scripts/check-mg5.mjs", "scripts/check-mg6.mjs",
  "docs/handoffs/release-0.2.0.md", "docs/handoffs/release-0.3.0.md",
  "docs/handoffs/csv-last-workspace.md", "docs/handoffs/structured-json-tree-edit.md",
  "docs/handoffs/structured-xml-tree-edit.md", "docs/handoffs/structured-html-tree-edit.md",
  "docs/handoffs/structured-serializers.md",
  "opencode.json", "package.json", ".gitattributes",
];

await mkdir(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));

const report = {
  kind: "Structured Studio JSON Schema validation inspection independent verification battery",
  candidate: { root, head: null, tree: null, clean: null },
  requirements: ["US-001", "US-004", "US-005", "US-007"],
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
await run("SJ-SELF-01", "Frozen identity, clean tree, exact scope, route and frozen-path boundary", "US-001, US-007", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean at start:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-json-schema.mjs"]) === "scripts/check-structured-json-schema.mjs",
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
  for (const p of ["workbenches/structured/index.html", "workbenches/structured/structured-ui.js",
    "workbenches/structured/structured-core.js", "adapters/structured/workbench-derivation.json",
    "README.md", "docs/architecture.md", "scripts/check-structured-json-schema.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, changedPaths: changed, files };
});

// ---------- pure JSON Schema validator ----------
await run("SJ-CORE-01", "Pure JSON Schema validator exact semantics, issues, local refs, errors, and no mutation", "US-004, US-007", async () => {
  const c = await import(pathToFileURL(path.join(root, "workbenches/structured/structured-core.js")).href);
  for (const name of ["validateJsonSchema", "serializeJson", "serializeXml", "serializeHtml",
    "jsonSetValue", "xmlSetValue", "htmlSetValue"]) {
    assert(typeof c[name] === "function", `structured-core.js must export ${name}`);
  }
  let cases = 0;
  const expectIssues = (source, schemaText, expected, label) => {
    const res = c.validateJsonSchema(source, schemaText);
    assert(res && res.ok === true, `${label}: expected ok, got ${JSON.stringify(res)}`);
    assert(res.valid === (expected.length === 0), `${label}: valid ${res.valid} expected ${expected.length === 0}`);
    assert(Array.isArray(res.issues) && res.issues.length === expected.length,
      `${label}: issue count ${res.issues && res.issues.length} != ${expected.length}: ${JSON.stringify(res.issues)}`);
    const parsed = c.parseJson(source);
    assert(parsed.ok, `${label}: test instance must parse`);
    const want = expected.map(([issuePath, keyword, message]) => {
      const node = c.getNode(parsed.root, issuePath);
      assert(node, `${label}: expected issue path ${issuePath} does not resolve`);
      return { path: issuePath, line: node.line, column: node.column, keyword, message };
    });
    assert(eq(res.issues, want), `${label}: issues ${JSON.stringify(res.issues)} != expected ${JSON.stringify(want)}`);
    cases++;
  };
  const expectValid = (source, schemaText, label) => expectIssues(source, schemaText, [], label);
  const expectError = (source, schemaText, message, label) => {
    const res = c.validateJsonSchema(source, schemaText);
    assert(res && res.ok === false && res.error && res.error.message === message,
      `${label}: expected error ${JSON.stringify(message)}, got ${JSON.stringify(res)}`);
    assert(!("issues" in res), `${label}: error result must not include issues`);
    cases++;
  };

  const bigSchema = JSON.stringify({
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "Example",
    type: "object",
    required: ["name", "age"],
    additionalProperties: false,
    properties: {
      name: { type: "string", minLength: 2, maxLength: 5, pattern: "^[A-Z]" },
      age: { type: "integer", minimum: 0, maximum: 130 },
      tags: { type: "array", minItems: 1, maxItems: 2, items: { type: "string", enum: ["a", "b"] } },
      role: { enum: ["user", "admin", null] },
      meta: { type: ["object", "null"], properties: { note: { const: "ok" } }, additionalProperties: true },
      bounded: { type: "number", exclusiveMinimum: 0, exclusiveMaximum: 10 },
    },
    $defs: { alias: { type: "string", minLength: 1 } },
  });
  expectValid('{"name":"Ada","age":36,"tags":["a"],"role":null,"meta":{"note":"ok","extra":1},"bounded":5}', bigSchema, "comprehensive valid object");
  expectIssues('{"name":"x","age":200,"tags":[],"role":"guest","meta":{"note":"bad"},"bounded":10,"extra":true}', bigSchema, [
    ["$.name", "minLength", "String length must be >= 2."],
    ["$.name", "pattern", 'String does not match pattern "^[A-Z]".'],
    ["$.age", "maximum", "Value must be <= 130."],
    ["$.tags", "minItems", "Array must contain at least 1 items."],
    ["$.role", "enum", "Value is not one of the allowed enum values."],
    ["$.meta.note", "const", "Value does not equal the const value."],
    ["$.bounded", "exclusiveMaximum", "Value must be < 10."],
    ["$.extra", "additionalProperties", 'Additional property "extra" is not allowed.'],
  ], "comprehensive invalid object issue order/messages/paths");

  const requiredSchema = JSON.stringify({
    type: "object", required: ["a", "c", "d"],
    properties: { a: { type: "string" } }, additionalProperties: { type: "number" },
  });
  expectIssues('{"a":1,"b":"x"}', requiredSchema, [
    ["$.a", "type", "Expected type string but found number."],
    ["$.b", "type", "Expected type number but found string."],
    ["$", "required", 'Missing required property "c".'],
    ["$", "required", 'Missing required property "d".'],
  ], "properties/additionalProperties schema/required order");

  expectIssues('"x"', '{"type":"integer"}', [
    ["$", "type", "Expected type integer but found string."],
  ], "type failure single");
  expectIssues('{"a":1}', '{"type":["string","null"]}', [
    ["$", "type", "Expected type string | null but found object."],
  ], "type failure union");
  expectIssues('1', '{"type":"string","minLength":5}', [
    ["$", "type", "Expected type string but found number."],
  ], "type failure stops further schema evaluation");
  expectIssues('{"a":1}', '{"type":"array","properties":{"a":{"type":"string"}}}', [
    ["$", "type", "Expected type array but found object."],
  ], "type failure on container stops further schema evaluation without cascading");
  expectValid('1.0', '{"type":"integer"}', "integer accepts integral 1.0");
  expectValid('{"a":1.0}', '{"type":"object","properties":{"a":{"type":"integer"}}}', "integer property accepts integral 1.0");
  expectIssues('1.5', '{"type":"integer"}', [
    ["$", "type", "Expected type integer but found number."],
  ], "integer rejects fractional 1.5");

  expectValid('{"b":[true,null],"a":1}', '{"const":{"a":1,"b":[true,null]}}', "const deep equality order-insensitive");
  expectIssues('{"a":1,"a":1}', '{"const":{"a":1}}', [
    ["$", "const", "Value does not equal the const value."],
  ], "const rejects duplicate-key object mismatch");
  expectIssues('2', '{"enum":[1,"x",null,[1,2],{"k":true}]}', [
    ["$", "enum", "Value is not one of the allowed enum values."],
  ], "enum rejects value outside list");
  expectValid('[1,2]', '{"enum":[1,"x",null,[1,2],{"k":true}]}', "enum deep equality array");

  const boundSchema = '{"type":"number","minimum":1,"maximum":5,"exclusiveMinimum":1,"exclusiveMaximum":5}';
  expectIssues('1', boundSchema, [["$", "exclusiveMinimum", "Value must be > 1."]], "exclusiveMinimum strict");
  expectIssues('5', boundSchema, [["$", "exclusiveMaximum", "Value must be < 5."]], "exclusiveMaximum strict");
  expectValid('2', boundSchema, "bounds inclusive/exclusive valid");
  expectValid('"😀"', '{"type":"string","minLength":1,"maxLength":1}', "Unicode code point string length");
  expectIssues('"😀"', '{"type":"string","minLength":2}', [
    ["$", "minLength", "String length must be >= 2."],
  ], "minLength counts code points not UTF-16 units");
  expectIssues('"abc"', '{"type":"string","maxLength":2,"pattern":"^[A-Z]"}', [
    ["$", "maxLength", "String length must be <= 2."],
    ["$", "pattern", 'String does not match pattern "^[A-Z]".'],
  ], "maxLength and pattern issues in order");
  expectValid('"Abc"', '{"type":"string","pattern":"^[A-Z]"}', "pattern matches");

  const arraySchema = '{"type":"array","minItems":2,"maxItems":3,"items":{"type":"number","minimum":1}}';
  expectIssues('[1,"x",0]', arraySchema, [
    ["$[1]", "type", "Expected type number but found string."],
    ["$[2]", "minimum", "Value must be >= 1."],
  ], "array items validated in order");
  expectIssues('[]', arraySchema, [["$", "minItems", "Array must contain at least 2 items."]], "minItems");
  expectIssues('[1,2,3,4]', arraySchema, [["$", "maxItems", "Array must contain at most 3 items."]], "maxItems");
  expectIssues('[1]', '{"items":false}', [["$[0]", "false", "Value is rejected by the false schema."]], "false items schema");

  expectIssues('{}', '{"allOf":[{"type":"object","required":["a"]},{"type":"object","required":["b"]}]}', [
    ["$", "required", 'Missing required property "a".'],
    ["$", "required", 'Missing required property "b".'],
  ], "allOf appends subschema issues");
  const anySchema = '{"anyOf":[{"type":"string"},{"type":"number","minimum":5}]}';
  expectValid('"x"', anySchema, "anyOf string");
  expectValid('6', anySchema, "anyOf number");
  expectIssues('true', anySchema, [["$", "anyOf", "Value does not match any schema in anyOf."]], "anyOf none");
  const oneSchema = '{"oneOf":[{"type":"number"},{"type":"integer"}]}';
  expectValid('1.5', oneSchema, "oneOf exactly one");
  expectIssues('1', oneSchema, [["$", "oneOf", "Value must match exactly one schema in oneOf."]], "oneOf multiple");
  expectIssues('"x"', oneSchema, [["$", "oneOf", "Value must match exactly one schema in oneOf."]], "oneOf none");
  expectValid('1', '{"not":{"type":"string"}}', "not passes non-match");
  expectIssues('"x"', '{"not":{"type":"string"}}', [
    ["$", "not", "Value must not match the not schema."],
  ], "not rejects match");

  const refSchema = JSON.stringify({
    $defs: { positive: { type: "integer", minimum: 1 }, name: { type: "string", minLength: 2 } },
    type: "object", properties: { n: { $ref: "#/$defs/positive" }, label: { $ref: "#/$defs/name" } },
  });
  expectIssues('{"n":0,"label":"a"}', refSchema, [
    ["$.n", "minimum", "Value must be >= 1."],
    ["$.label", "minLength", "String length must be >= 2."],
  ], "local $defs refs");
  expectValid('"x"', '{"$defs":{"s":{"type":"string"}},"$ref":"#/$defs/s","minLength":10}', "$ref ignores sibling keywords");
  expectIssues('{"x":1,"y":"z"}',
    '{"$defs":{"a/b":{"type":"string"},"c~d":{"type":"number"}},"properties":{"x":{"$ref":"#/$defs/a~1b"},"y":{"$ref":"#/$defs/c~0d"}}}', [
      ["$.x", "type", "Expected type string but found number."],
      ["$.y", "type", "Expected type number but found string."],
    ], "local ref JSON Pointer escaping");
  expectValid('1', 'true', "boolean true schema");
  expectIssues('1', 'false', [["$", "false", "Value is rejected by the false schema."]], "boolean false schema");
  expectValid('1', '{"$schema":"https://json-schema.org/draft/2020-12/schema","$id":"urn:test","$comment":"c","title":"t","description":"d","default":1,"examples":[1],"readOnly":true,"writeOnly":false,"deprecated":true}', "annotation keywords ignored");
  expectValid('1', '{"$defs":{"unused":{"type":"string"}},"definitions":{"also":{"type":"number"}}}', "unreferenced definitions accepted");
  expectIssues('{"a":1,"a":"x"}', '{"type":"object","properties":{"a":{"type":"number"}}}', [
    ["$.a#2", "type", "Expected type number but found string."],
  ], "duplicate members validated individually with occurrence path");
  expectValid('{"a":1,"a":2}', '{"type":"object","properties":{"a":{"type":"number"}}}', "duplicate members both valid");

  expectError(null, '{}', "Input must be a string.", "source non-string");
  expectError('1', 5, "Schema must be a string.", "schema non-string");
  expectError('{bad', '{}', "Document is not valid JSON.", "instance invalid JSON");
  expectError('{}', '{bad', "Schema is not valid JSON.", "schema invalid JSON");
  expectError('{}', '  ', "Schema is not valid JSON.", "schema empty");
  expectError('{}', '[]', "Schema must be a JSON object or boolean.", "schema root array");
  expectError('{}', '"x"', "Schema must be a JSON object or boolean.", "schema root string");
  expectError('{}', 'null', "Schema must be a JSON object or boolean.", "schema root null");
  expectError('{}', '{"format":"email"}', "Unsupported schema keyword: format.", "unsupported keyword format");
  expectError('{}', '{"patternProperties":{}}', "Unsupported schema keyword: patternProperties.", "unsupported keyword patternProperties");
  expectError('{}', '{"type":"funky"}', "Unsupported schema type: funky.", "unsupported type");
  expectError('{}', '{"type":5}', "Invalid schema keyword: type.", "malformed type");
  expectError('{}', '{"type":[]}', "Invalid schema keyword: type.", "empty type array");
  expectError('{}', '{"enum":[]}', "Invalid schema keyword: enum.", "empty enum");
  expectError('{}', '{"required":"x"}', "Invalid schema keyword: required.", "malformed required");
  expectError('{}', '{"properties":[]}', "Invalid schema keyword: properties.", "malformed properties");
  expectError('{}', '{"items":[]}', "Invalid schema keyword: items.", "malformed items");
  expectError('{}', '{"additionalProperties":5}', "Invalid schema keyword: additionalProperties.", "malformed additionalProperties");
  expectError('{}', '{"allOf":[]}', "Invalid schema keyword: allOf.", "empty allOf");
  expectError('{}', '{"not":5}', "Invalid schema keyword: not.", "malformed not");
  expectError('1', '{"minimum":"x"}', "Invalid schema keyword: minimum.", "malformed numeric bound");
  expectError('"x"', '{"minLength":-1}', "Invalid schema keyword: minLength.", "negative minLength");
  expectError('"x"', '{"pattern":"["}', "Invalid schema pattern: [.", "invalid regex pattern");
  expectError('"x"', '{"pattern":5}', "Invalid schema keyword: pattern.", "malformed pattern");
  expectError('{}', '{"$defs":{"bad":{"format":"x"}}}', "Unsupported schema keyword: format.", "nested definition schema prechecked");
  expectError('{}', '{"properties":{"a":{"type":"nope"}}}', "Unsupported schema type: nope.", "nested property schema prechecked");
  expectError('1', '{"$ref":"https://example.com/schema.json"}', "Only local #/ schema references are supported.", "remote ref rejected");
  expectError('1', '{"$ref":"#/$defs/nope"}', "Unresolved schema reference: #/$defs/nope.", "unresolved local ref");
  expectError('1', '{"$ref":5}', "Invalid schema keyword: $ref.", "malformed ref");
  expectError('1', '{"$ref":"#"}', "Recursive schema references are not supported.", "recursive root ref rejected");
  expectError('1', '{"$defs":{"a":{"$ref":"#/$defs/b"},"b":{"$ref":"#/$defs/a"}},"$ref":"#/$defs/a"}', "Recursive schema references are not supported.", "recursive definition cycle rejected");

  // Existing core behavior remains intact.
  assert(c.serializeJson('{"a":1}').ok === true && c.serializeJson('{"a":1}').text === '{\n  "a": 1\n}\n', "JSON serializer changed");
  assert(c.jsonSetValue('{"a":1}', "$.a", "2").ok === true && c.jsonSetValue('{"a":1}', "$.a", "2").source === '{"a":2}', "JSON tree edit changed");
  assert(c.xmlSetValue('<r a="1"/>', "$/r/@a", "2").ok === true, "XML tree edit changed");
  assert(c.htmlSetValue('<div a="1"></div>', "$/div/@a", "2").ok === true, "HTML tree edit changed");
  return { cases, subset: ["type","const","enum","bounds","length","pattern","items","min/maxItems","properties","required","additionalProperties","allOf/anyOf/oneOf/not","local $ref","boolean schema","annotations"] };
});

// ---------- static page/automation/docs wiring ----------
await run("SJ-STATIC-01", "Page ids, automation exports, manifest binding, docs wiring, distribution posture, and release snapshot", "US-004, US-005, US-007", async () => {
  const html = (await read("workbenches/structured/index.html")).toString("utf8");
  const ui = (await read("workbenches/structured/structured-ui.js")).toString("utf8");
  const coreSrc = (await read("workbenches/structured/structured-core.js")).toString("utf8");
  const required = ["st-file", "st-input", "st-load-text", "st-source", "st-locate-source", "st-edit",
    "st-apply-edit", "st-error", "st-status", "st-summary", "st-tree", "st-tree-find", "st-tree-find-status",
    "st-inspector", "st-path", "st-copy-path", "st-name", "st-type", "st-value", "st-meta", "st-variables",
    "st-var-filter", "st-var-type", "st-format", "st-json-value", "st-json-key", "st-json-index",
    "st-json-set-value", "st-json-rename-key", "st-json-add-member", "st-json-add-item", "st-json-remove",
    "st-xml-value", "st-xml-name", "st-xml-set-value", "st-xml-rename-node", "st-xml-add-attribute",
    "st-xml-remove-attribute", "st-xml-remove-node",
    "st-html-value", "st-html-name", "st-html-set-value", "st-html-rename-node", "st-html-add-attribute",
    "st-html-remove-attribute", "st-html-remove-node", "st-serialize",
    "st-schema", "st-schema-file", "st-validate", "st-validation-status", "st-validation"];
  for (const id of required) {
    const count = (html.match(new RegExp(`id="${id}"`, "g")) || []).length;
    assert(count === 1, `page id ${id} appears ${count} times`);
  }
  assert(/<pre[^>]*id="st-source"/.test(html) && !/<textarea[^>]*id="st-source"/.test(html), "st-source must stay a <pre>");
  assert(/id="st-validation-status"[^>]*>Not validated\.</.test(html), "st-validation-status must start as Not validated.");
  assert(/<input[^>]*type="file"[^>]*id="st-schema-file"|<input[^>]*id="st-schema-file"[^>]*type="file"/.test(html), "st-schema-file must be a file input");
  assert(!/\beval\s*\(/.test(ui + coreSrc + html), "eval is forbidden");
  assert(!/\bnew\s+Function\s*\(/.test(ui + coreSrc + html), "new Function is forbidden");
  assert(!/innerHTML|insertAdjacentHTML|document\.write|outerHTML\s*=/.test(ui + coreSrc + html), "HTML injection API is forbidden");
  assert(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(ui + coreSrc + html), "storage is forbidden");
  assert(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/.test(ui + coreSrc + html), "network access is forbidden");
  const withoutNamespaces = (ui + coreSrc + html).replace(/["']http:\/\/www\.w3\.org\/[^"']*["']/g, '""');
  assert(!/https?:\/\//.test(withoutNamespaces), "remote URL is forbidden");
  assert(!/^\s*import\s/m.test(coreSrc) && !/\brequire\s*\(/.test(coreSrc), "structured-core.js must stay import-free/DOM-free");
  for (const name of ["setJsonValue", "renameJsonKey", "addJsonMember", "addJsonItem", "removeJsonNode",
    "setXmlValue", "renameXmlNode", "addXmlAttribute", "removeXmlAttribute", "removeXmlNode",
    "setHtmlValue", "renameHtmlNode", "addHtmlAttribute", "removeHtmlAttribute", "removeHtmlNode",
    "serializeDocument", "validateJsonSchema", "getValidation", "applyEdit", "saveBytes", "markSaved", "newDocument"]) {
    assert(new RegExp(`\\b${name}\\b`).test(ui), `structured-ui.js missing ${name}`);
  }
  assert(/export\s+function\s+validateJsonSchema\b/.test(coreSrc), "structured-core.js missing export validateJsonSchema");
  const readme = (await read("README.md")).toString("utf8");
  assert(/JSON tree edit/i.test(readme) && /XML tree edit/i.test(readme) && /HTML tree edit/i.test(readme),
    "README lost JSON/XML/HTML tree-edit wording");
  assert(/serializ/i.test(readme) && /pretty-print/i.test(readme) && /canonical/i.test(readme),
    "README lost serializer wording");
  assert(/JSON Schema validation/i.test(readme) && /local/i.test(readme) && /line\/column|line,? column|path/i.test(readme),
    "README does not describe JSON Schema validation inspection");
  assert(/increments? 1-11|increment 11/i.test(readme), "README roadmap does not record increment 11");
  for (const n of ["increment 7", "increment 8", "increment 9", "increment 10"]) {
    assert(new RegExp(n, "i").test(readme), `README roadmap lost ${n} wording`);
  }
  assert(/structured execution is closed as data-only \(not offered\)/i.test(readme), "README does not record closed data-only structured execution");
  assert(!/execution remains planned/i.test(readme), "README still says execution remains planned");
  assert(!/serializers and execution remain planned/i.test(readme), "README still says serializers are planned");
  assert(/Apache-2\.0/i.test(readme) && /LICENSE/.test(readme) && /GitHub/.test(readme), "README does not record Apache-2.0 source license and GitHub publication");
  assert(!/Public distribution and licensing \| Out of scope/i.test(readme), "README still has old public-distribution status");
  const arch = (await read("docs/architecture.md")).toString("utf8");
  assert(arch.includes("structured-json-schema.md#gate-evidence"), "architecture roadmap does not link the JSON Schema gate");
  assert(/increments? 1-11|increment 11/i.test(arch), "architecture roadmap does not record increment 11");
  assert(/structured execution is closed as data-only \(not offered\)/i.test(arch), "architecture does not record closed data-only structured execution");
  assert(!/execution remains planned/i.test(arch), "architecture still says execution remains planned");
  assert(arch.includes("structured-serializers.md#gate-evidence") && arch.includes("structured-html-tree-edit.md#gate-evidence") &&
    arch.includes("structured-xml-tree-edit.md#gate-evidence") && arch.includes("structured-json-tree-edit.md#gate-evidence"),
    "architecture lost prior tree-edit/serializer gate links");
  assert(/Apache-2\.0/i.test(arch) && /LICENSE/.test(arch) && /GitHub/.test(arch), "architecture does not record Apache-2.0 source license and GitHub publication");
  assert(!/Public distribution and licensing \| Out of scope/i.test(arch), "architecture still has old public-distribution status");
  const manifest = JSON.parse((await read("adapters/structured/workbench-derivation.json")).toString("utf8"));
  const sourceBytes = await read("workbenches/structured/index.html");
  const adapterBytes = await read("adapters/structured/structured-workbench-adapter.js");
  const derive = await import(pathToFileURL(path.join(root, "adapters/structured/derive.mjs")).href);
  const anchor = '<script type="module" src="./structured-ui.js"></script>';
  const insertIndex = sourceBytes.toString("utf8").indexOf(anchor);
  const inserted = Buffer.from(manifest.insertedLine + "\n");
  const derivedBytes = Buffer.concat([sourceBytes.subarray(0, insertIndex), inserted, sourceBytes.subarray(insertIndex)]);
  assert(manifest.sourceFile === "workbenches/structured/index.html", `manifest sourceFile ${manifest.sourceFile}`);
  assert(manifest.insertIndex === insertIndex, `manifest insertIndex ${manifest.insertIndex} != ${insertIndex}`);
  assert(manifest.sourceBytes === sourceBytes.length && manifest.sourceSha256 === sha(sourceBytes), "manifest source binding mismatch");
  assert(manifest.adapterSha256 === sha(adapterBytes), "manifest adapterSha256 mismatch");
  assert(manifest.derivedBytes === derivedBytes.length && manifest.derivedSha256 === sha(derivedBytes), "manifest derived binding mismatch");
  assert(Buffer.from(derive.deriveStructuredWorkbench(sourceBytes, manifest.insertedLine).bytes).equals(derivedBytes), "derive.mjs output differs");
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
const schemaFixture = JSON.stringify({
  type: "object", required: ["name", "age"], additionalProperties: false,
  properties: { name: { type: "string", minLength: 2 }, age: { type: "integer", maximum: 130 } },
});
const fixtures = {
  "edit.json": Buffer.from('{\n  "a": 1,\n  "b": [2, 3],\n  "s": "old"\n}\n', "utf8"),
  "data.xml": Buffer.from('<?xml version="1.0"?><r a="1"><c>t</c></r>\n', "utf8"),
  "valid.json": Buffer.from('{"name":"Ada","age":36}', "utf8"),
  "invalid.json": Buffer.from('{"name":"x","age":200}', "utf8"),
  "data.html": Buffer.from('<!DOCTYPE html><html><body><p>Hi</p></body></html>\n', "utf8"),
  "page.json": Buffer.from('{"name":"Ada","age":36,"extra":true}', "utf8"),
  "bad-schema.json": Buffer.from('{"type":"object","format":"email"}', "utf8"),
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
    baseDir = await mkdtemp(path.join(tmpdir(), "structured-json-schema-"));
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
      const standalone = await context.newPage();
      standalone.setDefaultTimeout(25000);
      standalone.on("pageerror", (e) => errors.push("standalone: " + String(e).slice(0, 300)));
      await standalone.goto(app.peerOrigin + "/structured.html", { waitUntil: "load", timeout: 30000 });
      await standalone.waitForFunction(() => window.structuredStudio && typeof window.structuredStudio.validateJsonSchema === "function" &&
        typeof window.structuredStudio.getValidation === "function" && typeof window.structuredStudio.serializeDocument === "function" &&
        typeof window.structuredStudio.setJsonValue === "function", null, { timeout: 15000 });
      const stState = () => standalone.evaluate(() => window.structuredStudio.getState());
      const initialStatus = await standalone.locator("#st-validation-status").textContent();
      check(ename, "standalone initial validation status is Not validated.", initialStatus === "Not validated.", initialStatus);
      const initialValidation = await standalone.locator("#st-validation").textContent();
      check(ename, "standalone initial validation list is empty", initialValidation === "", initialValidation);

      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "json" }), fixtures["valid.json"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.format === "json" && s.dirty === false; }, null, { timeout: 10000 });
      await standalone.locator("#st-schema").fill(schemaFixture);
      await standalone.locator("#st-validate").click();
      await standalone.waitForFunction(() => document.querySelector("#st-validation-status")?.textContent === "Valid.", null, { timeout: 10000 });
      const validOutcome = await standalone.evaluate(() => {
        const st = window.structuredStudio.getState();
        const val = window.structuredStudio.getValidation();
        return { st, val, status: document.querySelector("#st-status")?.textContent, vstatus: document.querySelector("#st-validation-status")?.textContent, list: document.querySelector("#st-validation")?.textContent };
      });
      check(ename, "standalone valid JSON passes without modifying document or dirty state",
        validOutcome.status === "Schema validation passed: 0 issues." && validOutcome.vstatus === "Valid." &&
        validOutcome.list === "" && validOutcome.val?.valid === true && validOutcome.val.issues.length === 0 &&
        validOutcome.st.dirty === false && validOutcome.st.source === '{"name":"Ada","age":36}' &&
        validOutcome.st.selected === null && validOutcome.st.error === null, validOutcome);

      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "json" }), fixtures["invalid.json"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.dirty === false; }, null, { timeout: 10000 });
      check(ename, "loading another document resets validation display",
        (await standalone.locator("#st-validation-status").textContent()) === "Not validated." &&
        (await standalone.locator("#st-validation").textContent()) === "", await standalone.locator("#st-validation-status").textContent());
      await standalone.locator("#st-validate").click();
      await standalone.waitForFunction(() => document.querySelector("#st-validation-status")?.textContent === "Invalid: 2 issues.", null, { timeout: 10000 });
      const invalidOutcome = await standalone.evaluate(() => {
        const st = window.structuredStudio.getState();
        const val = window.structuredStudio.getValidation();
        const buttons = [...document.querySelectorAll("#st-validation button")].map((b) => ({ text: b.textContent, path: b.dataset.path, keyword: b.dataset.keyword, cls: b.className, type: b.type }));
        return { st, val, status: document.querySelector("#st-status")?.textContent, vstatus: document.querySelector("#st-validation-status")?.textContent, buttons };
      });
      check(ename, "standalone invalid JSON renders exact 2 issues/buttons and leaves document state unchanged",
        invalidOutcome.status === "Schema validation found 2 issues." && invalidOutcome.vstatus === "Invalid: 2 issues." &&
        invalidOutcome.val?.valid === false && invalidOutcome.val.issues.length === 2 &&
        invalidOutcome.buttons.length === 2 && invalidOutcome.buttons.every((b) => b.cls.includes("st-issue") && b.type === "button") &&
        invalidOutcome.buttons[0].path === "$.name" && invalidOutcome.buttons[0].keyword === "minLength" &&
        invalidOutcome.buttons[0].text.includes("$.name") && invalidOutcome.buttons[0].text.includes("minLength") &&
        invalidOutcome.buttons[1].path === "$.age" && invalidOutcome.buttons[1].keyword === "maximum" &&
        invalidOutcome.st.dirty === false && invalidOutcome.st.source === '{"name":"x","age":200}' &&
        invalidOutcome.st.error === null,
        invalidOutcome);
      await standalone.locator("#st-validation button").nth(0).click();
      await standalone.waitForFunction(() => window.structuredStudio.getState().selected === "$.name", null, { timeout: 10000 });
      const linked = await standalone.evaluate(() => ({
        st: window.structuredStudio.getState(),
        treeSelected: document.querySelector('#st-tree [aria-selected="true"]')?.dataset.path || null,
        status: document.querySelector("#st-status")?.textContent,
        vstatus: document.querySelector("#st-validation-status")?.textContent,
        issueCount: document.querySelectorAll("#st-validation button").length,
      }));
      check(ename, "clicking issue selects path in tree/source and preserves validation list",
        linked.st.selected === "$.name" && linked.treeSelected === "$.name" &&
        linked.status === "Selected $.name." && linked.vstatus === "Invalid: 2 issues." &&
        linked.issueCount === 2 && linked.st.dirty === false, linked);

      // Local schema file input loads text without auto-validation or document change.
      await standalone.locator("#st-schema-file").setInputFiles({ name: "schema.json", type: "application/json", buffer: Buffer.from(schemaFixture, "utf8") });
      await standalone.waitForFunction(() => document.querySelector("#st-status")?.textContent === "Schema loaded from schema.json.", null, { timeout: 10000 });
      const loadedSchema = await standalone.evaluate(() => ({
        schema: document.querySelector("#st-schema")?.value,
        vstatus: document.querySelector("#st-validation-status")?.textContent,
        issues: document.querySelectorAll("#st-validation button").length,
        st: window.structuredStudio.getState(),
      }));
      check(ename, "local schema file loads textarea, clears validation, no auto-validate/document change",
        loadedSchema.schema === schemaFixture && loadedSchema.vstatus === "Not validated." &&
        loadedSchema.issues === 0 && loadedSchema.st.source === '{"name":"x","age":200}' &&
        loadedSchema.st.dirty === false && loadedSchema.st.selected === "$.name", loadedSchema);

      await standalone.locator("#st-validate").click();
      await standalone.waitForFunction(() => document.querySelector("#st-validation-status")?.textContent === "Invalid: 2 issues.", null, { timeout: 10000 });
      await standalone.locator("#st-schema").fill('{"type":"string"}');
      const clearedBySchemaEdit = await standalone.evaluate(() => ({
        vstatus: document.querySelector("#st-validation-status")?.textContent,
        issues: document.querySelectorAll("#st-validation button").length,
        val: window.structuredStudio.getValidation(),
        source: window.structuredStudio.getState().source,
      }));
      check(ename, "editing schema text clears validation without changing document",
        clearedBySchemaEdit.vstatus === "Not validated." && clearedBySchemaEdit.issues === 0 &&
        clearedBySchemaEdit.val === null && clearedBySchemaEdit.source === '{"name":"x","age":200}', clearedBySchemaEdit);

      // Failure paths: no document, wrong format, invalid schema, unsupported keyword/remote ref; unchanged document.
      // No-document failure must be tested on a fresh page; loaded document here rejects via wrong-format only.
      const fresh = await context.newPage();
      fresh.setDefaultTimeout(25000);
      fresh.on("pageerror", (e) => errors.push("fresh: " + String(e).slice(0, 300)));
      await fresh.goto(app.peerOrigin + "/structured.html", { waitUntil: "load", timeout: 30000 });
      await fresh.waitForFunction(() => window.structuredStudio && typeof window.structuredStudio.validateJsonSchema === "function", null, { timeout: 15000 });
      const freshNoDoc = await fresh.evaluate(() => {
        const res = window.structuredStudio.validateJsonSchema('{"type":"object"}');
        return { res, status: document.querySelector("#st-status")?.textContent, vstatus: document.querySelector("#st-validation-status")?.textContent, st: window.structuredStudio.getState() };
      });
      check(ename, "standalone validateJsonSchema with no document fails cleanly unchanged",
        freshNoDoc.res?.ok === false && freshNoDoc.res.error?.message === "No document loaded." &&
        freshNoDoc.status === "Schema validation failed; the document is unchanged." &&
        freshNoDoc.vstatus === "Validation failed." && freshNoDoc.st.loaded === false && freshNoDoc.st.source === "", freshNoDoc);
      await fresh.close();

      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "xml" }), fixtures["data.xml"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.format === "xml"; }, null, { timeout: 10000 });
      const wrongFormat = await standalone.evaluate((schema) => {
        const before = window.structuredStudio.getState();
        const res = window.structuredStudio.validateJsonSchema(schema);
        const after = window.structuredStudio.getState();
        return { res, before, after, status: document.querySelector("#st-status")?.textContent, vstatus: document.querySelector("#st-validation-status")?.textContent };
      }, schemaFixture);
      check(ename, "XML document rejects JSON Schema validation with exact error and unchanged state",
        wrongFormat.res?.ok === false && wrongFormat.res.error?.message === "JSON Schema validation is only available for JSON documents; XML and HTML are not validated." &&
        wrongFormat.status === "Schema validation failed; the document is unchanged." && wrongFormat.vstatus === "Validation failed." &&
        wrongFormat.before.source === wrongFormat.after.source && wrongFormat.after.format === "xml" && wrongFormat.after.dirty === false, wrongFormat.default ?? wrongFormat);
      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "html" }), fixtures["data.html"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.format === "html"; }, null, { timeout: 10000 });
      const wrongFormatHtml = await standalone.evaluate((schema) => ({ res: window.structuredStudio.validateJsonSchema(schema), status: document.querySelector("#st-status")?.textContent, source: window.structuredStudio.getState().source }), schemaFixture);
      check(ename, "HTML document rejects JSON Schema validation unchanged",
        wrongFormatHtml.res?.ok === false && /only available for JSON/i.test(wrongFormatHtml.res.error.message || "") &&
        wrongFormatHtml.status === "Schema validation failed; the document is unchanged." &&
        wrongFormatHtml.source === fixtures["data.html"].toString("utf8"), wrongFormatHtml);

      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "json" }), fixtures["invalid.json"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.format === "json"; }, null, { timeout: 10000 });
      await standalone.locator("#st-schema").fill('{"type":"object","format":"email"}');
      await standalone.locator("#st-validate").click();
      await standalone.waitForFunction(() => document.querySelector("#st-validation-status")?.textContent === "Validation failed.", null, { timeout: 10000 });
      const badSchemaOutcome = await standalone.evaluate(() => ({
        status: document.querySelector("#st-status")?.textContent,
        error: document.querySelector("#st-error")?.textContent,
        vstatus: document.querySelector("#st-validation-status")?.textContent,
        source: window.structuredStudio.getState().source,
        dirty: window.structuredStudio.getState().dirty,
      }));
      check(ename, "unsupported schema keyword fails with exact status/error and unchanged document",
        badSchemaOutcome.status === "Schema validation failed; the document is unchanged." &&
        badSchemaOutcome.error === "Unsupported schema keyword: format." &&
        badSchemaOutcome.vstatus === "Validation failed." &&
        badSchemaOutcome.source === '{"name":"x","age":200}' && badSchemaOutcome.dirty === false, badSchemaOutcome);

      const errorCases = await standalone.evaluate(() => {
        const mk = (schema) => {
          const res = window.structuredStudio.validateJsonSchema(schema);
          return { res, status: document.querySelector("#st-status")?.textContent, source: window.structuredStudio.getState().source, dirty: window.structuredStudio.getState().dirty };
        };
        const badJson = mk("{bad");
        const remote = mk('{"$ref":"https://example.com/schema.json"}');
        const recursive = mk('{"$ref":"#"}');
        return { badJson, remote, recursive };
      });
      check(ename, "invalid schema/remote ref/recursive ref fail closed with exact messages",
        errorCases.badJson.res?.ok === false && errorCases.badJson.res.error?.message === "Schema is not valid JSON." &&
        errorCases.remote.res?.ok === false && errorCases.remote.res.error?.message === "Only local #/ schema references are supported." &&
        errorCases.recursive.res?.ok === false && errorCases.recursive.res.error?.message === "Recursive schema references are not supported." &&
        [errorCases.badJson, errorCases.remote, errorCases.recursive].every((x) => x.status === "Schema validation failed; the document is unchanged." && x.source === '{"name":"x","age":200}' && x.dirty === false), errorCases);

      // Regression: serialization and JSON tree edit still work and clear/ignore validation appropriately.
      await standalone.evaluate((schema) => { document.querySelector("#st-schema").value = schema; window.structuredStudio.validateJsonSchema(schema); }, schemaFixture);
      const regression = await standalone.evaluate(() => {
        const before = window.structuredStudio.getState();
        const ser = window.structuredStudio.serializeDocument();
        const afterSer = window.structuredStudio.getState();
        const edit = window.structuredStudio.setJsonValue("$.name", '"Bob"');
        const afterEdit = window.structuredStudio.getState();
        return { before, ser, afterSer, edit, afterEdit, vstatus: document.querySelector("#st-validation-status")?.textContent, issues: document.querySelectorAll("#st-validation button").length };
      });
      check(ename, "serialization and JSON tree edit still work and clear validation",
        regression.ser?.ok === true && regression.afterSer.source === '{\n  "name": "x",\n  "age": 200\n}\n' &&
        regression.edit?.ok === true && regression.afterEdit.source === '{\n  "name": "Bob",\n  "age": 200\n}\n' &&
        regression.afterEdit.dirty === true && regression.vstatus === "Not validated." && regression.issues === 0,
        regression);
      await standalone.close();
      outcomes.page = { noDocFailure: true, valid: true, invalid: true, issueLinking: true, schemaFile: true,
        schemaEditClears: true, formatGuards: true, errorCases: true, regression: true };

      // --- launcher: validation is read-only; existing edits/save remain ---
      activeStage = "launch";
      await page.goto(app.origin, { waitUntil: "domcontentloaded" });
      const frame = () => {
        const f = page.frames().find((x) => x.url().startsWith(app.peerOrigin + "/structured-workbench.html"));
        if (!f) throw Error(`${ename}: Structured workbench frame not found`);
        return f;
      };
      const frameState = () => frame().evaluate(() => window.structuredStudio.getState());
      const open = async (name, expectedFormat) => {
        await page.locator("#sst-path").fill(name);
        await page.locator("#sst-open").click();
        await page.waitForFunction(([n]) => (document.querySelector("#sst-dirty")?.textContent || "").includes(`"${n}"`), [name], { timeout: 20000 });
        const deadline = Date.now() + 15000;
        let st = null;
        while (Date.now() < deadline) {
          try { st = await frameState(); } catch { st = null; }
          if (st && st.format === expectedFormat && st.loaded) return st;
          await delay(100);
        }
        throw Error(`${ename} open ${name}: expected ${expectedFormat}, observed ${JSON.stringify(st)}`);
      };
      await page.locator("#sst-load").click();
      await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").includes("Workbench connected"), null, { timeout: 25000 });
      await open("page.json", "json");
      const beforeDisk = await readFile(path.join(ws, "page.json"));
      await frame().locator("#st-schema").fill(schemaFixture);
      await frame().locator("#st-validate").click();
      await frame().waitForFunction(() => document.querySelector("#st-validation-status")?.textContent === "Invalid: 1 issue.", null, { timeout: 15000 });
      await frame().locator("#st-validation button").first().click();
      await frame().waitForFunction(() => window.structuredStudio.getState().selected === "$.extra", null, { timeout: 10000 });
      const launcherValidate = await frame().evaluate(() => ({
        st: window.structuredStudio.getState(),
        vstatus: document.querySelector("#st-validation-status")?.textContent,
        status: document.querySelector("#st-status")?.textContent,
        issueText: document.querySelector("#st-validation button")?.textContent,
      }));
      const shellDirtyAfterValidate = await page.locator("#sst-dirty").textContent();
      check(ename, "launcher validation shows issue/links selection, leaves dirty clean and disk unchanged",
        launcherValidate.st.dirty === false && launcherValidate.vstatus === "Invalid: 1 issue." &&
        launcherValidate.issueText.includes("$.extra") && launcherValidate.st.source === fixtures["page.json"].toString("utf8") &&
        (await readFile(path.join(ws, "page.json"))).equals(beforeDisk) &&
        !shellDirtyAfterValidate.includes("DIRTY"), { launcherValidate, shellDirtyAfterValidate, downloads: downloads.length });
      // Existing source editing/save and tree-edit path remain.
      await frame().locator("#st-edit").fill('{"edited":true}\n');
      await frame().locator("#st-apply-edit").click();
      await frame().waitForFunction(() => { const s = window.structuredStudio.getState(); return s.source === '{"edited":true}\n' && s.dirty === true; }, null, { timeout: 15000 });
      await page.waitForFunction(() => (document.querySelector("#sst-dirty")?.textContent || "").includes("DIRTY"), null, { timeout: 15000 });
      await page.locator("#sst-save").click();
      await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").startsWith("Saved page.json:"), null, { timeout: 20000 });
      const diskAfter = await readFile(path.join(ws, "page.json"), "utf8");
      check(ename, "source editing/Save still writes exact bytes after validation", diskAfter === '{"edited":true}\n' && !(await frameState()).dirty, diskAfter);
      check(ename, "no downloads/page errors in launcher stages", downloads.length === 0 && errors.length === 0, { downloads: downloads.length, errors });
      outcomes.launch = { validationReadOnly: true, issueLinked: true, sourceEditPreserved: true, saveExact: true };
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
  ["SJ-PAGE-01", "Standalone JSON Schema validation UI: schema paste/file, valid/invalid issues, linking, clearing, errors, regression", "US-004, US-005, US-007", "page"],
  ["SJ-LAUNCH-01", "Launcher validation read-only, issue linking, SOURCE edit/Save preserved", "US-004, US-007", "launch"],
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
  skip("SJ-BRW-01", "Chromium live behavior", "US-007", "browser battery not run (--browser omitted)");
  skip("SJ-BRW-02", "Firefox live behavior", "US-007", "browser battery not run (--browser omitted)");
} else {
  for (const [id, name, req, key] of browserRows) {
    const values = Object.entries(live.results?.engines || {}).map(([engine, result]) => ({ engine, detail: result[key] }));
    const failedHere = live.status === "fail" && live.failedStage === key;
    const status = browserRowStatus(failedHere, values);
    row(id, name, req, status, status === "pass"
      ? Object.fromEntries(values.map((v) => [v.engine, v.detail]))
      : { reason: values.length === 0 ? (live.reason || "no browser engine produced a result") : failedHere ? live.reason : "required browser assertion not completed in both engines", failedEngine: live.failedEngine, completed: Object.fromEntries(values.filter((v) => v.detail).map((v) => [v.engine, v.detail])) });
  }
  for (const [id, name, key] of [["SJ-BRW-01", "Chromium live behavior", "chromium"], ["SJ-BRW-02", "Firefox live behavior", "firefox"]]) {
    const detail = live.results?.engines?.[key];
    const failedHere = live.status === "fail" && live.failedEngine === key;
    const status = detail ? "pass" : failedHere ? "fail" : "unrun";
    row(id, name, "US-007", status, status === "pass" ? { stages: Object.keys(detail), noPageErrors: detail.noPageErrors === true }
      : { reason: failedHere ? live.reason : (live.reason || "this engine did not complete"), failedStage: failedHere ? live.failedStage : undefined });
  }
}
report.live = live.status === "pass" ? { status: "pass" } : { status: live.status, reason: live.reason, failedStage: live.failedStage, failedEngine: live.failedEngine };

// ---------- package ----------
await run("SJ-PKG-01", "Deterministic package and packaged Structured derivation/routes", "US-008", async () => {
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
  for (const name of ["workbenches/structured/index.html", "workbenches/structured/structured-ui.js",
    "workbenches/structured/structured-core.js", "adapters/structured/workbench-derivation.json"]) {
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
      ["/structured.html", "workbenches/structured/index.html", "text/html"],
      ["/structured-ui.js", "workbenches/structured/structured-ui.js", "text/javascript"],
      ["/structured-core.js", "workbenches/structured/structured-core.js", "text/javascript"],
      ["/structured-workbench-adapter.js", "adapters/structured/structured-workbench-adapter.js", "text/javascript"],
    ]) {
      const res = await fetch(app.peerOrigin + route);
      const bytes = Buffer.from(await res.arrayBuffer());
      assert(res.status === 200 && bytes.equals(await read(file)), `packaged ${route} bytes/status differ (${res.status})`);
      assert((res.headers.get("content-type") || "").includes(type), `packaged ${route} content-type ${res.headers.get("content-type")}`);
      assert(!res.headers.get("content-security-policy"), `packaged ${route} unexpectedly carries CSP`);
      routes[route] = { bytes: bytes.length, sha256: sha(bytes) };
    }
    const derivedRes = await fetch(app.peerOrigin + "/structured-workbench.html");
    const derivedText = await derivedRes.text();
    assert(derivedRes.status === 200 && derivedText.includes('<script src="/structured-workbench-adapter.js"></script>'), "packaged derived Structured page missing");
    assert(derivedRes.headers.get("content-security-policy") === `frame-ancestors ${app.origin}`, `packaged derived CSP ${derivedRes.headers.get("content-security-policy")}`);
    const shellText = await (await fetch(app.origin + "/")).text();
    assert(shellText.includes("sst-load"), "packaged shell missing Structured section");
    const structuredText = await (await fetch(app.peerOrigin + "/structured.html")).text();
    for (const id of ["st-validate", "st-schema", "st-serialize", "st-html-set-value", "st-xml-set-value", "st-json-set-value"]) {
      assert(structuredText.includes(`id="${id}"`), `packaged Structured page missing ${id}`);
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

// ---------- accepted structured HTML/XML/JSON regression ----------
await run("SJ-REG-01", "Accepted structured HTML/XML/JSON battery passes at this head with both browsers", "US-007", async () => {
  const target = path.join(out, "reg-structured");
  await rm(target, { recursive: true, force: true });
  const args = [path.join(root, "scripts/check-structured-html.mjs"), target];
  if (opt.browser) args.push("--browser", "--playwright-module", path.resolve(opt["playwright-module"]));
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 1800000 });
  const reportPath = path.join(target, "structured-html-report.json");
  let bytes, rep;
  try { bytes = await readFile(reportPath); rep = JSON.parse(bytes.toString("utf8")); }
  catch { throw Error(`structured HTML battery produced no report (exit ${r.status}): ${(r.stderr || "").slice(-600)}`); }
  const c = rep.summary;
  assert(r.status === 0 && c.fail === 0 && (c.blocked || 0) === 0, `structured HTML battery failed: ${JSON.stringify(c)}`);
  if (opt.browser) assert(c.total === 19 && c.pass === 19 && (c.unrun || 0) === 0, `structured HTML counts unexpected: ${JSON.stringify(c)}`);
  else assert(c.total === 19 && (c.pass || 0) + (c.unrun || 0) === 19, `structured HTML counts unexpected: ${JSON.stringify(c)}`);
  return { summary: c, reportSha256: sha(bytes) };
});

// ---------- final self ----------
await run("SJ-SELF-02", "Worktree still clean; battery bytes tracked and unchanged", "US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  assert(status === "", `worktree became dirty during verification:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-json-schema.mjs"]) === "scripts/check-structured-json-schema.mjs", "battery is not tracked");
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, batterySha256: sha(await read("scripts/check-structured-json-schema.mjs")) };
});

// ---------- report ----------
report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
const reportPath = path.join(out, "structured-json-schema-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.blocked} blocked / ${report.summary.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(await readFile(reportPath))}`);
process.exit(hasFail ? 1 : 0);
