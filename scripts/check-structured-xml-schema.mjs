#!/usr/bin/env node
// Independent battery for Structured Studio XML Schema (XSD) validation
// inspection (US-007 increment 12). Authored by the Architect. Browser rows run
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
const usage = "node scripts/check-structured-xml-schema.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser --playwright-module <path>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out || out === root ||
    out.startsWith(root + path.sep) || !opt["peer-root"] || !path.isAbsolute(opt["peer-root"])) {
  console.error(usage);
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const BASE = "6b8430dc95895c3484bee2c8a5023cd03be6cdc8";
const RELEASE_VERSION = "0.4.1";
const RELEASE_TAG_COMMIT = "e08c0b6cf6929b1c487d99c62031c1114f216af5";
const AUTHORIZED = new Set([
  "workbenches/structured/index.html", "workbenches/structured/structured-ui.js",
  "workbenches/structured/structured-core.js", "adapters/structured/workbench-derivation.json",
  "workbenches/csv/csv-core.js", "workbenches/csv/csv-ui.js", "workbenches/csv/index.html", "adapters/csv/workbench-derivation.json",
  "VERSION", "README.md", "docs/release.md", "docs/architecture.md", "model/README.md", "docs/handoffs/release-0.4.0.md", "docs/handoffs/release-0.4.1.md", "scripts/check-release-0.4.0.mjs", "scripts/check-release-0.4.1.mjs", "scripts/release-rehearse-0.4.0.mjs", "scripts/release-rehearse-0.4.1.mjs", "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs", "LICENSE", "NOTICE",
  "docs/handoffs/structured-xml-schema.md",
  "docs/handoffs/csv-schema-validation.md", "scripts/check-csv-schema-validation.mjs",
  "scripts/check-structured-xml-schema.mjs",
  "scripts/check-structured-json-schema.mjs", "scripts/check-structured-serializers.mjs",
  "scripts/check-structured-html-tree-edit.mjs", "scripts/check-structured-xml-tree-edit.mjs",
  "scripts/check-structured-html.mjs", "scripts/check-structured-xml.mjs",
  "scripts/check-structured-tree-edit.mjs", "scripts/check-structured-transfers.mjs",
  "scripts/check-structured-launcher.mjs", "scripts/check-structured-editing.mjs",
  "scripts/check-release-0.2.0.mjs", "scripts/check-release-0.3.0.mjs",
  "scripts/check-csv-transfers.mjs", "scripts/check-csv-launcher.mjs",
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
  "docs/handoffs/structured-serializers.md", "docs/handoffs/structured-json-schema.md",
  "opencode.json", "package.json", ".gitattributes",
];

await mkdir(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));

const report = {
  kind: "Structured Studio XML Schema validation inspection independent verification battery",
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
await run("SXS-SELF-01", "Frozen identity, clean tree, exact scope, route and frozen-path boundary", "US-001, US-007", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean at start:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-xml-schema.mjs"]) === "scripts/check-structured-xml-schema.mjs",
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
    "VERSION", "README.md", "docs/release.md", "docs/architecture.md", "model/README.md", "docs/handoffs/release-0.4.0.md", "docs/handoffs/release-0.4.1.md", "scripts/check-release-0.4.0.mjs", "scripts/check-release-0.4.1.mjs", "scripts/release-rehearse-0.4.0.mjs", "scripts/release-rehearse-0.4.1.mjs", "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs", "LICENSE", "NOTICE",
  "docs/handoffs/structured-xml-schema.md",
    "scripts/check-structured-xml-schema.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, changedPaths: changed, files };
});

// ---------- pure XML Schema validator ----------
await run("SXS-CORE-01", "Pure XML Schema validator exact semantics, issues, namespaces, local types, errors, and no mutation", "US-004, US-007", async () => {
  const c = await import(pathToFileURL(path.join(root, "workbenches/structured/structured-core.js")).href);
  for (const name of ["validateXmlSchema", "validateJsonSchema", "serializeJson", "serializeXml", "serializeHtml",
    "jsonSetValue", "xmlSetValue", "htmlSetValue", "parseXml", "parseJson", "getNode"]) {
    assert(typeof c[name] === "function", `structured-core.js must export ${name}`);
  }
  let cases = 0;
  const NS = "http://www.w3.org/2001/XMLSchema";
  const xsd = (body, attrs = "") =>
    `<xs:schema xmlns:xs="${NS}"${attrs}>${body}</xs:schema>`;
  const expectIssues = (source, schemaText, expected, label) => {
    const res = c.validateXmlSchema(source, schemaText);
    assert(res && res.ok === true, `${label}: expected ok, got ${JSON.stringify(res)}`);
    assert(res.valid === (expected.length === 0), `${label}: valid ${res.valid} expected ${expected.length === 0}`);
    assert(Array.isArray(res.issues) && res.issues.length === expected.length,
      `${label}: issue count ${res.issues && res.issues.length} != ${expected.length}: ${JSON.stringify(res.issues)}`);
    const parsed = c.parseXml(source);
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
    const res = c.validateXmlSchema(source, schemaText);
    assert(res && res.ok === false && res.error && res.error.message === message,
      `${label}: expected error ${JSON.stringify(message)}, got ${JSON.stringify(res)}`);
    assert(!("issues" in res), `${label}: error result must not include issues`);
    cases++;
  };

  const bigSchema = xsd(`
    <xs:element name="order" type="orderType"/>
    <xs:complexType name="orderType">
      <xs:sequence>
        <xs:element name="item" type="itemType" minOccurs="1" maxOccurs="2"/>
        <xs:element name="note" type="xs:string" minOccurs="0"/>
      </xs:sequence>
      <xs:attribute name="id" type="xs:string" use="required"/>
      <xs:attribute name="priority" type="priorityType" use="optional"/>
    </xs:complexType>
    <xs:complexType name="itemType">
      <xs:sequence>
        <xs:element name="sku" type="skuType"/>
        <xs:element name="qty" type="xs:integer" minOccurs="0"/>
      </xs:sequence>
      <xs:attribute name="flag" type="xs:boolean"/>
    </xs:complexType>
    <xs:simpleType name="skuType">
      <xs:restriction base="xs:string">
        <xs:minLength value="2"/>
        <xs:maxLength value="4"/>
        <xs:pattern value="^[A-Z]+$"/>
        <xs:enumeration value="AB"/>
        <xs:enumeration value="ABCD"/>
      </xs:restriction>
    </xs:simpleType>
    <xs:simpleType name="priorityType">
      <xs:restriction base="xs:integer">
        <xs:minInclusive value="1"/>
        <xs:maxInclusive value="5"/>
      </xs:restriction>
    </xs:simpleType>`);
  expectValid('<order id="A1" priority="3"><item flag="true"><sku>AB</sku><qty>+02</qty></item><item flag="0"><sku>ABCD</sku></item><note> hi </note></order>',
    bigSchema, "comprehensive valid XML");
  expectIssues('<order priority="9" extra="x"><item flag="maybe"><sku>A</sku><qty>1.5</qty></item><item><sku>ZZ</sku></item><note> hi <b>x</b></note><item><sku>AB</sku></item></order>',
    bigSchema, [
      ["$/order/@priority", "maxInclusive", "Value must be <= 5."],
      ["$/order/@extra", "attribute", "Unexpected attribute extra."],
      ["$/order", "required", "Missing required attribute id."],
      ["$/order/item[1]/@flag", "type", 'Value "maybe" is not a valid boolean.'],
      ["$/order/item[1]/sku", "minLength", "String length must be >= 2."],
      ["$/order/item[1]/sku", "enumeration", "Value is not one of the allowed enumeration values."],
      ["$/order/item[1]/qty", "type", 'Value "1.5" is not a valid integer.'],
      ["$/order/item[2]/sku", "enumeration", "Value is not one of the allowed enumeration values."],
      ["$/order/note/b", "element", "Unexpected child element b."],
      ["$/order/item[3]", "element", "Unexpected element item."],
    ], "comprehensive invalid XML issue order/paths/messages");

  // Namespaces, targetNamespace, elementFormDefault, attributeFormDefault.
  const nsSchema = xsd(`<xs:element name="n" type="xs:string"/>`, ' targetNamespace="urn:t"');
  expectValid('<n xmlns="urn:t">ok</n>', nsSchema, "default namespace matches targetNamespace");
  expectIssues('<n>ok</n>', nsSchema, [
    ["$/n", "element", "Unexpected root element n."],
  ], "missing targetNamespace is root mismatch");
  const defaultSchema = `<schema xmlns="${NS}"><element name="n" type="string"/></schema>`;
  expectValid('<n>ok</n>', defaultSchema, "default XSD namespace and unprefixed builtin");
  const prefixedSchema = `<xsd:schema xmlns:xsd="${NS}"><xsd:element name="n" type="xsd:string"/></xsd:schema>`;
  expectValid('<n>ok</n>', prefixedSchema, "xsd prefix bound to XSD namespace");

  const qualifiedSchema = xsd(`
    <xs:element name="root" type="rootType"/>
    <xs:complexType name="rootType">
      <xs:sequence><xs:element name="child" type="xs:string"/></xs:sequence>
      <xs:attribute name="a" type="xs:integer" use="required"/>
    </xs:complexType>`, ' targetNamespace="urn:t" elementFormDefault="qualified" attributeFormDefault="qualified"');
  expectValid('<root xmlns="urn:t" xmlns:t="urn:t" t:a="5"><child>ok</child></root>', qualifiedSchema,
    "qualified local element and attribute via default/prefix");
  expectValid('<t:root xmlns:t="urn:t" t:a="1"><t:child>x</t:child></t:root>', qualifiedSchema,
    "qualified local element and attribute via prefix");
  expectIssues('<root xmlns="urn:t" a="5"><child>ok</child></root>', qualifiedSchema, [
    ["$/root/@a", "attribute", "Unexpected attribute a."],
    ["$/root", "required", "Missing required attribute a."],
  ], "qualified attribute mismatch");

  const unqualifiedLocalSchema = xsd(`
    <xs:element name="root" type="rootType"/>
    <xs:complexType name="rootType">
      <xs:sequence><xs:element name="child" type="xs:string"/></xs:sequence>
    </xs:complexType>`, ' targetNamespace="urn:t"');
  expectIssues('<root xmlns="urn:t"><child>x</child></root>', unqualifiedLocalSchema, [
    ["$/root", "minOccurs", "Missing required element child."],
    ["$/root/child", "element", "Unexpected element child."],
  ], "elementFormDefault unqualified rejects default-namespaced local element");
  expectValid('<root xmlns="urn:t"><child xmlns="">x</child></root>', unqualifiedLocalSchema,
    "unqualified local element with empty namespace override");

  const attrQualifiedSchema = xsd(`
    <xs:element name="root" type="rootType"/>
    <xs:complexType name="rootType">
      <xs:attribute name="id" type="xs:string" use="required"/>
    </xs:complexType>`, ' targetNamespace="urn:t" attributeFormDefault="qualified"');
  expectValid('<t:root xmlns:t="urn:t" t:id="a"/>', attrQualifiedSchema, "qualified attribute valid");
  expectIssues('<t:root xmlns:t="urn:t" id="a"/>', attrQualifiedSchema, [
    ["$/t:root/@id", "attribute", "Unexpected attribute id."],
    ["$/t:root", "required", "Missing required attribute id."],
  ], "qualified attribute requires namespace");

  const attrUnqualifiedSchema = xsd(`
    <xs:element name="root" type="rootType"/>
    <xs:complexType name="rootType">
      <xs:attribute name="id" type="xs:string" use="required"/>
    </xs:complexType>`, ' targetNamespace="urn:t"');
  expectValid('<root xmlns="urn:t" id="a" xmlns:q="urn:q"/>', attrUnqualifiedSchema,
    "default attributeFormDefault unqualified ignores xmlns declarations");
  expectIssues('<root xmlns="urn:t" q:id="a" xmlns:q="urn:q"/>', attrUnqualifiedSchema, [
    ["$/root/@q:id", "attribute", "Unexpected attribute q:id."],
    ["$/root", "required", "Missing required attribute id."],
  ], "prefixed attribute is different namespace");

  // Multiple global elements.
  const multiSchema = xsd(`<xs:element name="a" type="xs:string"/><xs:element name="b" type="xs:integer"/>`);
  expectValid('<a>x</a>', multiSchema, "first global root");
  expectIssues('<b>notint</b>', multiSchema, [
    ["$/b", "type", 'Value "notint" is not a valid integer.'],
  ], "second global root with typed issue");
  expectIssues('<c/>', multiSchema, [
    ["$/c", "element", "Unexpected root element c."],
  ], "unknown root");

  // Simple types lexical.
  const intSchema = xsd(`<xs:element name="n" type="xs:integer"/>`);
  const decSchema = xsd(`<xs:element name="n" type="xs:decimal"/>`);
  const boolSchema = xsd(`<xs:element name="n" type="xs:boolean"/>`);
  const strSchema = xsd(`<xs:element name="n" type="xs:string"/>`);
  expectValid('<n> +007 </n>', intSchema, "integer allows sign, leading zeros, surrounding whitespace");
  expectValid('<n>-3</n>', intSchema, "negative integer");
  expectIssues('<n>1.0</n>', intSchema, [
    ["$/n", "type", 'Value "1.0" is not a valid integer.'],
  ], "integer rejects decimal lexeme");
  expectIssues('<n/>', intSchema, [
    ["$/n", "type", 'Value "" is not a valid integer.'],
  ], "integer rejects empty text");
  expectValid('<n>.5</n>', decSchema, "decimal allows leading dot");
  expectValid('<n>1.</n>', decSchema, "decimal allows trailing dot");
  expectValid('<n> -0.25 </n>', decSchema, "decimal allows whitespace and sign");
  expectIssues('<n>1e3</n>', decSchema, [
    ["$/n", "type", 'Value "1e3" is not a valid decimal.'],
  ], "decimal rejects exponent lexeme");
  expectValid('<n> true </n>', boolSchema, "boolean true with whitespace");
  expectValid('<n>0</n>', boolSchema, "boolean lexical 0");
  expectIssues('<n>yes</n>', boolSchema, [
    ["$/n", "type", 'Value "yes" is not a valid boolean.'],
  ], "boolean rejects yes");
  expectValid('<n/>', strSchema, "string empty valid");

  // String facets and derived restrictions.
  const stringFacets = xsd(`
    <xs:simpleType name="base">
      <xs:restriction base="xs:string">
        <xs:minLength value="2"/>
        <xs:pattern value="^[a-z]+$"/>
      </xs:restriction>
    </xs:simpleType>
    <xs:simpleType name="derived">
      <xs:restriction base="base">
        <xs:maxLength value="4"/>
        <xs:enumeration value="abc"/>
        <xs:enumeration value="abcd"/>
      </xs:restriction>
    </xs:simpleType>
    <xs:element name="n" type="derived"/>`);
  expectValid('<n>abc</n>', stringFacets, "derived string facets valid");
  expectIssues('<n>ABCDE</n>', stringFacets, [
    ["$/n", "pattern", 'String does not match pattern "^[a-z]+$".'],
    ["$/n", "maxLength", "String length must be <= 4."],
    ["$/n", "enumeration", "Value is not one of the allowed enumeration values."],
  ], "derived string facets order");
  const lengthSchema = xsd(`<xs:element name="n"><xs:simpleType><xs:restriction base="xs:string"><xs:length value="3"/></xs:restriction></xs:simpleType></xs:element>`);
  expectValid('<n>a<![CDATA[bc]]></n>', lengthSchema, "length counts text plus CDATA");
  expectIssues('<n>ab</n>', lengthSchema, [
    ["$/n", "length", "Value length must equal 3."],
  ], "length mismatch");
  const emojiSchema = xsd(`<xs:element name="n"><xs:simpleType><xs:restriction base="xs:string"><xs:length value="1"/></xs:restriction></xs:simpleType></xs:element>`);
  expectValid('<n>😀</n>', emojiSchema, "string length counts Unicode code points");
  expectIssues('<n>😀</n>', xsd(`<xs:element name="n"><xs:simpleType><xs:restriction base="xs:string"><xs:minLength value="2"/></xs:restriction></xs:simpleType></xs:element>`), [
    ["$/n", "minLength", "String length must be >= 2."],
  ], "minLength counts code points not UTF-16 units");
  expectIssues('<n> a</n>', xsd(`<xs:element name="n"><xs:simpleType><xs:restriction base="xs:string"><xs:enumeration value="a"/></xs:restriction></xs:simpleType></xs:element>`), [
    ["$/n", "enumeration", "Value is not one of the allowed enumeration values."],
  ], "string enumeration is exact raw value");

  // Numeric bounds and enumeration.
  const boundsSchema = xsd(`<xs:element name="n"><xs:simpleType><xs:restriction base="xs:decimal">
    <xs:minInclusive value="0"/><xs:maxInclusive value="10"/><xs:minExclusive value="0"/><xs:maxExclusive value="10"/>
  </xs:restriction></xs:simpleType></xs:element>`);
  expectValid('<n>5</n>', boundsSchema, "numeric bounds valid");
  expectIssues('<n>0</n>', boundsSchema, [
    ["$/n", "minExclusive", "Value must be > 0."],
  ], "minExclusive strict");
  expectIssues('<n>10</n>', boundsSchema, [
    ["$/n", "maxExclusive", "Value must be < 10."],
  ], "maxExclusive strict");
  expectIssues('<n>20</n>', boundsSchema, [
    ["$/n", "maxInclusive", "Value must be <= 10."],
    ["$/n", "maxExclusive", "Value must be < 10."],
  ], "inclusive and exclusive upper bounds both fail in order");
  const intEnumSchema = xsd(`<xs:element name="n"><xs:simpleType><xs:restriction base="xs:integer"><xs:enumeration value="1"/><xs:enumeration value="2"/></xs:restriction></xs:simpleType></xs:element>`);
  expectValid('<n>+01</n>', intEnumSchema, "integer enumeration numeric equality");
  expectIssues('<n>3</n>', intEnumSchema, [
    ["$/n", "enumeration", "Value is not one of the allowed enumeration values."],
  ], "integer enumeration failure");
  const boolEnumSchema = xsd(`<xs:element name="n"><xs:simpleType><xs:restriction base="xs:boolean"><xs:enumeration value="true"/></xs:restriction></xs:simpleType></xs:element>`);
  expectValid('<n>1</n>', boolEnumSchema, "boolean enumeration canonical equality");
  expectIssues('<n>0</n>', boolEnumSchema, [
    ["$/n", "enumeration", "Value is not one of the allowed enumeration values."],
  ], "boolean enumeration failure");

  // Inline local element simple type, minOccurs/maxOccurs.
  const inlineSchema = xsd(`<xs:element name="root"><xs:complexType><xs:sequence>
    <xs:element name="code" minOccurs="2" maxOccurs="3"><xs:simpleType><xs:restriction base="xs:string"><xs:length value="2"/></xs:restriction></xs:simpleType></xs:element>
  </xs:sequence></xs:complexType></xs:element>`);
  expectValid('<root><code>ab</code><code>cd</code></root>', inlineSchema, "inline local simple type with min 2");
  expectValid('<root><code>ab</code><code>cd</code><code>ef</code></root>', inlineSchema, "inline local simple type with max 3");
  expectIssues('<root><code>a</code></root>', inlineSchema, [
    ["$/root/code", "length", "Value length must equal 2."],
    ["$/root", "minOccurs", "Missing required element code."],
  ], "child issue then minOccurs issue");
  expectIssues('<root><code>ab</code><code>cd</code><code>ef</code><code>gh</code></root>', inlineSchema, [
    ["$/root/code[4]", "element", "Unexpected element code."],
  ], "maxOccurs extra element unexpected");

  // Empty parent with a required sequence child must still report minOccurs.
  const sequenceRequiredSchema = xsd(`<xs:element name="root"><xs:complexType><xs:sequence>
    <xs:element name="x" type="xs:string"/>
  </xs:sequence></xs:complexType></xs:element>`);
  expectValid('<root><x>ok</x></root>', sequenceRequiredSchema, "sequence required child present");
  expectIssues('<root/>', sequenceRequiredSchema, [
    ["$/root", "minOccurs", "Missing required element x."],
  ], "sequence required child missing on empty parent");
  expectIssues('<root><y/></root>', sequenceRequiredSchema, [
    ["$/root", "minOccurs", "Missing required element x."],
    ["$/root/y", "element", "Unexpected element y."],
  ], "sequence required child missing with unexpected child");
  const sequenceOptionalSchema = xsd(`<xs:element name="root"><xs:complexType><xs:sequence>
    <xs:element name="x" type="xs:string" minOccurs="0"/>
  </xs:sequence></xs:complexType></xs:element>`);
  expectValid('<root/>', sequenceOptionalSchema, "optional sequence child empty parent valid");

  // Choice.
  const choiceSchema = xsd(`<xs:element name="root"><xs:complexType><xs:choice>
    <xs:element name="a" type="xs:integer"/><xs:element name="b" type="xs:string"/>
  </xs:choice></xs:complexType></xs:element>`);
  expectValid('<root><a>1</a></root>', choiceSchema, "choice first branch valid");
  expectValid('<root><b>ok</b></root>', choiceSchema, "choice second branch valid");
  expectIssues('<root/>', choiceSchema, [
    ["$/root", "choice", "Missing required choice element."],
  ], "choice missing element");
  expectIssues('<root><c/></root>', choiceSchema, [
    ["$/root/c", "element", "Unexpected element c."],
  ], "choice unknown branch");
  expectIssues('<root><a>x</a><b>y</b></root>', choiceSchema, [
    ["$/root/a", "type", 'Value "x" is not a valid integer.'],
    ["$/root/b", "element", "Unexpected element b."],
  ], "choice validates first branch then reports extra");

  // Attributes use required/optional/prohibited, inline simpleType, unexpected.
  const attrSchema = xsd(`<xs:element name="root"><xs:complexType>
    <xs:attribute name="req" type="xs:integer" use="required"/>
    <xs:attribute name="opt" use="optional"><xs:simpleType><xs:restriction base="xs:string"><xs:minLength value="2"/></xs:restriction></xs:simpleType></xs:attribute>
    <xs:attribute name="no" type="xs:string" use="prohibited"/>
  </xs:complexType></xs:element>`);
  expectValid('<root req="1" opt="ok"/>', attrSchema, "attributes valid");
  expectIssues('<root req="1" opt="a" no="x" extra="y" xmlns:p="urn:p" p:z="1"/>', attrSchema, [
    ["$/root/@opt", "minLength", "String length must be >= 2."],
    ["$/root/@no", "prohibited", "Attribute no is prohibited."],
    ["$/root/@extra", "attribute", "Unexpected attribute extra."],
    ["$/root/@p:z", "attribute", "Unexpected attribute p:z."],
  ], "attribute validation issues in document order");
  expectIssues('<root no="x" opt="ok"/>', attrSchema, [
    ["$/root/@no", "prohibited", "Attribute no is prohibited."],
    ["$/root", "required", "Missing required attribute req."],
  ], "required attribute missing after attribute issues");
  expectIssues('<root req="abc"/>', attrSchema, [
    ["$/root/@req", "type", 'Value "abc" is not a valid integer.'],
  ], "attribute type issue located on attribute node");
  expectValid('<root req="1" xmlns:q="urn:q"/>', attrSchema, "xmlns declaration ignored on complex element");

  // Unexpected text, CDATA, child element on simple type.
  const textSchema = xsd(`<xs:element name="root" type="rootType"/>
    <xs:complexType name="rootType"><xs:sequence><xs:element name="child" type="xs:string"/></xs:sequence></xs:complexType>`);
  expectIssues('<root>bad<child>x</child>more</root>', textSchema, [
    ["$/root/text()[1]", "text", "Unexpected text content."],
    ["$/root/text()[2]", "text", "Unexpected text content."],
  ], "complex type rejects non-whitespace text nodes");
  expectValid('<root>\n  <child>x</child>\n</root>', textSchema, "complex type ignores whitespace text");
  expectIssues('<root><![CDATA[bad]]></root>', textSchema, [
    ["$/root", "minOccurs", "Missing required element child."],
    ["$/root/cdata()", "text", "Unexpected text content."],
  ], "complex type rejects non-whitespace CDATA and reports required child");
  expectIssues('<n>a<b/>c</n>', strSchema, [
    ["$/n/b", "element", "Unexpected child element b."],
  ], "simple type rejects child element and skips facets");
  const minLens = xsd(`<xs:element name="n"><xs:simpleType><xs:restriction base="xs:string"><xs:minLength value="5"/></xs:restriction></xs:simpleType></xs:element>`);
  expectIssues('<n>a<b/></n>', minLens, [
    ["$/n/b", "element", "Unexpected child element b."],
  ], "simple type child element skip facet issue");

  // Forward reference and valid unused named types accepted.
  const forwardSchema = xsd(`<xs:element name="root" type="late"/>
    <xs:complexType name="late"><xs:sequence><xs:element name="v" type="lateSimple"/></xs:sequence></xs:complexType>
    <xs:simpleType name="lateSimple"><xs:restriction base="xs:string"><xs:maxLength value="3"/></xs:restriction></xs:simpleType>`);
  expectValid('<root><v>abc</v></root>', forwardSchema, "forward named type reference");
  expectIssues('<root><v>abcd</v></root>', forwardSchema, [
    ["$/root/v", "maxLength", "String length must be <= 3."],
  ], "forward named type facet failure");

  // Schema errors.
  expectError(null, bigSchema, "Input must be a string.", "source non-string");
  expectError('<n/>', 5, "Schema must be a string.", "schema non-string");
  expectError('<n>', strSchema, "Document is not valid XML.", "instance invalid XML");
  expectError('<n/>', '<xs:schema', "Schema is not valid XML.", "schema invalid XML");
  expectError('<n/>', `<!DOCTYPE xs:schema><xs:schema xmlns:xs="${NS}"><xs:element name="n" type="xs:string"/></xs:schema>`,
    "DTD declarations are not supported in schemas.", "schema DOCTYPE rejected");
  expectError('<n/>', `<not-schema/>`, "Schema root must be an xs:schema element.", "schema root wrong element");
  expectError('<n/>', `<xs:schema xmlns:xs="urn:notxsd"><xs:element name="n" type="xs:string"/></xs:schema>`,
    "Schema root must be an xs:schema element.", "schema root wrong namespace");
  expectError('<n/>', xsd(""), "Schema must declare at least one global element.", "schema no global elements");
  expectError('<n/>', xsd(`<xs:include schemaLocation="other.xsd"/><xs:element name="n" type="xs:string"/>`),
    "Unsupported schema element: include.", "unsupported schema element include");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:sequence><xs:element name="x" type="xs:string"/></xs:sequence>`),
    "Unsupported schema element: sequence.", "top-level sequence unsupported");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string" nillable="false"/>`),
    "Unsupported schema attribute: nillable.", "unsupported schema attribute");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/>`, ' version="1.0"'),
    "Unsupported schema attribute: version.", "unsupported root attribute");
  expectError('<n/>', xsd(`oops<xs:element name="n" type="xs:string"/>`),
    "Invalid schema text.", "non-whitespace schema text");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:complexType/>`),
    "Invalid schema element: complexType.", "complexType missing name");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"><xs:complexType><xs:sequence><xs:element name="x" type="xs:string"/></xs:sequence></xs:complexType></xs:element>`),
    "Invalid schema element: element.", "element with both type and inline type");
  expectError('<n/>', xsd(`<xs:element/>`), "Invalid schema element: element.", "element missing name and type");
  expectError('<n/>', xsd(`<xs:element name="n"><xs:complexType name="c"/></xs:element>`),
    "Invalid schema attribute: name.", "inline complexType name attribute invalid");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:element name="1bad" type="xs:string"/>`),
    "Invalid schema attribute: name.", "invalid element name");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:simpleType name="string"><xs:restriction base="xs:string"/></xs:simpleType>`),
    "Invalid schema attribute: name.", "reserved builtin type name");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:simpleType name="t"/>`),
    "Invalid schema element: simpleType.", "simpleType missing restriction");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:simpleType name="t"><xs:restriction base="xs:string"><xs:length value="1"/><xs:length value="2"/></xs:restriction></xs:simpleType>`),
    "Duplicate schema facet: length.", "duplicate facet");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:complexType name="c"><xs:sequence><xs:element name="x" type="xs:string"/><xs:element name="x" type="xs:string"/></xs:sequence></xs:complexType>`),
    "Duplicate schema element: x.", "duplicate local element in sequence");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:complexType name="c"><xs:attribute name="a" type="xs:string"/><xs:attribute name="a" type="xs:string"/></xs:complexType>`),
    "Duplicate schema attribute: a.", "duplicate attribute declaration");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:element name="n" type="xs:integer"/>`),
    "Duplicate schema element: n.", "duplicate global element");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:simpleType name="t"><xs:restriction base="xs:string"/></xs:simpleType><xs:complexType name="t"/>`),
    "Duplicate schema type: t.", "duplicate named type across simple and complex");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:simpleType name="t"><xs:restriction base="xs:string"><xs:totalDigits value="2"/></xs:restriction></xs:simpleType>`),
    "Unsupported schema facet: totalDigits.", "unsupported facet element");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:simpleType name="t"><xs:restriction base="xs:string"><xs:minLength value="-1"/></xs:restriction></xs:simpleType>`),
    "Invalid schema facet: minLength.", "negative minLength facet");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:simpleType name="t"><xs:restriction base="xs:integer"><xs:minLength value="1"/></xs:restriction></xs:simpleType>`),
    "Invalid schema facet: minLength.", "non-applicable string facet on integer");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:simpleType name="t"><xs:restriction base="xs:string"><xs:minInclusive value="1"/></xs:restriction></xs:simpleType>`),
    "Invalid schema facet: minInclusive.", "non-applicable numeric facet on string");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:simpleType name="t"><xs:restriction base="xs:integer"><xs:enumeration value="x"/></xs:restriction></xs:simpleType>`),
    "Invalid schema facet: enumeration.", "non-numeric integer enumeration");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:simpleType name="t"><xs:restriction base="xs:integer"><xs:minInclusive value="x"/></xs:restriction></xs:simpleType>`),
    "Invalid schema facet: minInclusive.", "non-numeric integer bound");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:simpleType name="t"><xs:restriction base="xs:string"><xs:pattern value="["/></xs:restriction></xs:simpleType>`),
    "Invalid schema pattern: [.", "invalid regex pattern");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:date"/>`),
    "Unsupported schema type: xs:date.", "unsupported built-in type");
  expectError('<n/>', xsd(`<xs:element name="n" type="missing"/>`),
    "Unresolved schema type: missing.", "unresolved named type");
  expectError('<n/>', xsd(`<xs:element name="n" type="t:foo"/>`, ' xmlns:t="urn:t"'),
    "Unsupported schema type: t:foo.", "unknown type prefix");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:complexType name="c"><xs:attribute name="a" type="c"/></xs:complexType>`),
    "Invalid schema attribute type: c.", "complex type used for attribute");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:simpleType name="a"><xs:restriction base="b"/></xs:simpleType><xs:simpleType name="b"><xs:restriction base="a"/></xs:simpleType>`),
    "Recursive schema type references are not supported.", "simple type recursion rejected");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:complexType name="t"><xs:sequence><xs:element name="x" type="t"/></xs:sequence></xs:complexType>`),
    "Recursive schema type references are not supported.", "complex type recursion rejected");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:simpleType name="t"><xs:restriction base="leaf"/></xs:simpleType><xs:complexType name="leaf"><xs:sequence><xs:element name="x" type="xs:string"/></xs:sequence></xs:complexType>`),
    "Invalid schema attribute: base.", "restriction base complex type");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:complexType name="c"><xs:attribute name="a"><xs:complexType/></xs:attribute></xs:complexType>`),
    "Unsupported schema element: complexType.", "inline complexType under attribute");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:complexType name="c"><xs:choice><xs:sequence><xs:element name="x" type="xs:string"/></xs:sequence></xs:choice></xs:complexType>`),
    "Unsupported schema element: sequence.", "nested particle");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:complexType name="c"><xs:sequence><xs:element name="x" type="xs:string" minOccurs="2" maxOccurs="1"/></xs:sequence></xs:complexType>`),
    "Invalid schema attribute: minOccurs.", "minOccurs greater than maxOccurs");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:complexType name="c"><xs:sequence><xs:element name="x" type="xs:string" minOccurs="x"/></xs:sequence></xs:complexType>`),
    "Invalid schema attribute: minOccurs.", "malformed minOccurs");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:complexType name="c"><xs:choice><xs:element name="x" type="xs:string" minOccurs="0"/></xs:choice></xs:complexType>`),
    "Unsupported schema attribute: minOccurs.", "choice element occurrence unsupported");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:complexType name="c"><xs:attribute name="a" type="xs:string" use="bogus"/></xs:complexType>`),
    "Invalid schema attribute: use.", "invalid attribute use");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/>`, ' elementFormDefault="bogus"'),
    "Invalid schema attribute: elementFormDefault.", "invalid elementFormDefault");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/>`, ' targetNamespace=""'),
    "Invalid schema attribute: targetNamespace.", "empty targetNamespace");
  expectError('<n/>', xsd(`<xs:element name="n" type="xs:string"/><xs:simpleType name="t"><xs:restriction base="xs:string"><xs:enumeration/></xs:restriction></xs:simpleType>`),
    "Invalid schema facet: enumeration.", "facet missing value");

  // Existing core behavior remains intact.
  assert(c.validateJsonSchema('{"a":1}', '{"type":"object","required":["a"]}').ok === true &&
    c.validateJsonSchema('{"a":1}', '{"type":"object","required":["a"]}').valid === true, "JSON Schema validator changed");
  assert(c.serializeJson('{"a":1}').ok === true && c.serializeJson('{"a":1}').text === '{\n  "a": 1\n}\n', "JSON serializer changed");
  assert(c.jsonSetValue('{"a":1}', "$.a", "2").ok === true && c.jsonSetValue('{"a":1}', "$.a", "2").source === '{"a":2}', "JSON tree edit changed");
  assert(c.xmlSetValue('<r a="1"/>', "$/r/@a", "2").ok === true, "XML tree edit changed");
  assert(c.htmlSetValue('<div a="1"></div>', "$/div/@a", "2").ok === true, "HTML tree edit changed");
  return { cases, subset: ["xs:schema", "global/local elements", "targetNamespace", "elementFormDefault/attributeFormDefault", "named/inline simple and complex types", "sequence/choice/occurrence", "attributes use required/optional/prohibited", "string/integer/decimal/boolean", "length/min/max/pattern/enumeration/bounds", "text/CDATA/child rejection", "derived restrictions", "schema error precheck", "no mutation"] };
});

// ---------- static page/automation/docs wiring ----------
await run("SXS-STATIC-01", "Page ids, automation exports, manifest binding, docs wiring, and release snapshot", "US-004, US-005, US-007", async () => {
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
    "st-schema", "st-schema-file", "st-validate", "st-validation-status", "st-validation",
    "st-xsd", "st-xsd-file", "st-validate-xsd", "st-xsd-status", "st-xsd-validation"];
  for (const id of required) {
    const count = (html.match(new RegExp(`id="${id}"`, "g")) || []).length;
    assert(count === 1, `page id ${id} appears ${count} times`);
  }
  assert(/<pre[^>]*id="st-source"/.test(html) && !/<textarea[^>]*id="st-source"/.test(html), "st-source must stay a <pre>");
  assert(/id="st-validation-status"[^>]*>Not validated\.</.test(html), "st-validation-status must start as Not validated.");
  assert(/id="st-xsd-status"[^>]*>Not validated\.</.test(html), "st-xsd-status must start as Not validated.");
  assert(/<input[^>]*type="file"[^>]*id="st-xsd-file"|<input[^>]*id="st-xsd-file"[^>]*type="file"/.test(html), "st-xsd-file must be a file input");
  assert(/id="st-xsd-validation"[^>]*role="list"|role="list"[^>]*id="st-xsd-validation"/.test(html), "st-xsd-validation must have role list");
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
    "serializeDocument", "validateJsonSchema", "getValidation", "validateXmlSchema", "getXmlValidation",
    "applyEdit", "saveBytes", "markSaved", "newDocument"]) {
    assert(new RegExp(`\\b${name}\\b`).test(ui), `structured-ui.js missing ${name}`);
  }
  assert(/export\s+function\s+validateXmlSchema\b/.test(coreSrc), "structured-core.js missing export validateXmlSchema");
  const readme = (await read("README.md")).toString("utf8");
  assert(/JSON tree edit/i.test(readme) && /XML tree edit/i.test(readme) && /HTML tree edit/i.test(readme),
    "README lost JSON/XML/HTML tree-edit wording");
  assert(/serializ/i.test(readme) && /pretty-print/i.test(readme) && /canonical/i.test(readme),
    "README lost serializer wording");
  assert(/JSON Schema validation/i.test(readme), "README lost JSON Schema validation wording");
  assert(/XML Schema/i.test(readme) && /XSD/i.test(readme) && /local/i.test(readme) && /path|line\/column|line,? column/i.test(readme),
    "README does not describe XML Schema validation inspection");
  assert(/increments? 1-12|increment 12/i.test(readme), "README roadmap does not record increment 12");
  for (const n of ["increment 7", "increment 8", "increment 9", "increment 10", "increment 11"]) {
    assert(new RegExp(n, "i").test(readme), `README roadmap lost ${n} wording`);
  }
  assert(/structured execution is closed as data-only \(not offered\)/i.test(readme), "README does not record closed data-only structured execution");
  assert(!/execution remains planned/i.test(readme), "README still says execution remains planned");
  assert(!/serializers and execution remain planned/i.test(readme), "README still says serializers are planned");
  assert(/Apache-2\.0/i.test(readme) && /LICENSE/.test(readme) && /GitHub/.test(readme), "README does not record Apache-2.0 source license and GitHub publication");
  const arch = (await read("docs/architecture.md")).toString("utf8");
  assert(arch.includes("structured-xml-schema.md#gate-evidence"), "architecture roadmap does not link the XML Schema gate");
  assert(arch.includes("structured-json-schema.md#gate-evidence"), "architecture lost JSON Schema gate link");
  assert(/increments? 1-12|increment 12/i.test(arch), "architecture roadmap does not record increment 12");
  assert(/structured execution is closed as data-only \(not offered\)/i.test(arch), "architecture does not record closed data-only structured execution");
  assert(!/execution remains planned/i.test(arch), "architecture still says execution remains planned");
  assert(arch.includes("structured-serializers.md#gate-evidence") && arch.includes("structured-html-tree-edit.md#gate-evidence") &&
    arch.includes("structured-xml-tree-edit.md#gate-evidence") && arch.includes("structured-json-tree-edit.md#gate-evidence"),
    "architecture lost prior tree-edit/serializer gate links");
  assert(/Apache-2\.0/i.test(arch) && /LICENSE/.test(arch) && /GitHub/.test(arch), "architecture does not record Apache-2.0 source license and GitHub publication");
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
const NS = "http://www.w3.org/2001/XMLSchema";
const xsdFixture = `<xs:schema xmlns:xs="${NS}">
  <xs:element name="order" type="orderType"/>
  <xs:complexType name="orderType">
    <xs:sequence>
      <xs:element name="item" type="itemType" minOccurs="1" maxOccurs="2"/>
    </xs:sequence>
    <xs:attribute name="id" type="xs:string" use="required"/>
  </xs:complexType>
  <xs:complexType name="itemType">
    <xs:sequence>
      <xs:element name="sku" type="skuType"/>
    </xs:sequence>
  </xs:complexType>
  <xs:simpleType name="skuType">
    <xs:restriction base="xs:string">
      <xs:minLength value="2"/>
      <xs:pattern value="^[A-Z]+$"/>
    </xs:restriction>
  </xs:simpleType>
</xs:schema>`;
const badSchemaFixture = `<xs:schema xmlns:xs="${NS}"><xs:element name="order" type="xs:string" format="x"/></xs:schema>`;
const remoteImportSchema = `<xs:schema xmlns:xs="${NS}"><xs:import namespace="urn:x" schemaLocation="https://example.com/x.xsd"/><xs:element name="order" type="xs:string"/></xs:schema>`;
const recursionSchema = `<xs:schema xmlns:xs="${NS}"><xs:element name="order" type="node"/><xs:complexType name="node"><xs:sequence><xs:element name="child" type="node" minOccurs="0"/></xs:sequence></xs:complexType></xs:schema>`;
const doctypeSchema = `<!DOCTYPE xs:schema><xs:schema xmlns:xs="${NS}"><xs:element name="order" type="xs:string"/></xs:schema>`;
const fixtures = {
  "edit.xml": Buffer.from('<?xml version="1.0"?><r a="1"><c>t</c></r>\n', "utf8"),
  "valid.json": Buffer.from('{"name":"Ada","age":36}', "utf8"),
  "data.json": Buffer.from('{"a":1}', "utf8"),
  "data.html": Buffer.from('<!DOCTYPE html><html><body><p>Hi</p></body></html>\n', "utf8"),
  "valid.xml": Buffer.from('<order id="A1"><item><sku>AB</sku></item></order>', "utf8"),
  "invalid.xml": Buffer.from('<order><item><sku>x</sku></item></order>', "utf8"),
  "page.xml": Buffer.from('<order><item><sku>x</sku></item></order>', "utf8"),
  "schema.xsd": Buffer.from(xsdFixture, "utf8"),
  "bad-schema.xsd": Buffer.from(badSchemaFixture, "utf8"),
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
    baseDir = await mkdtemp(path.join(tmpdir(), "structured-xml-schema-"));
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

      // --- standalone page: XSD validation controls, issues, linking, clearing, errors, regression ---
      activeStage = "page";
      const externalRequests = [];
      const standalone = await context.newPage();
      standalone.setDefaultTimeout(25000);
      standalone.on("pageerror", (e) => errors.push("standalone: " + String(e).slice(0, 300)));
      standalone.on("request", (req) => { const u = req.url(); if (!u.startsWith(app.peerOrigin) && !u.startsWith("data:") && !u.startsWith("blob:")) externalRequests.push(u); });
      await standalone.goto(app.peerOrigin + "/structured.html", { waitUntil: "load", timeout: 30000 });
      await standalone.waitForFunction(() => window.structuredStudio && typeof window.structuredStudio.validateXmlSchema === "function" &&
        typeof window.structuredStudio.getXmlValidation === "function" && typeof window.structuredStudio.validateJsonSchema === "function" &&
        typeof window.structuredStudio.serializeDocument === "function" && typeof window.structuredStudio.setJsonValue === "function", null, { timeout: 15000 });
      const initialXsdStatus = await standalone.locator("#st-xsd-status").textContent();
      check(ename, "standalone initial XML validation status is Not validated.", initialXsdStatus === "Not validated.", initialXsdStatus);
      const initialXsdList = await standalone.locator("#st-xsd-validation").textContent();
      check(ename, "standalone initial XML validation list is empty", initialXsdList === "", initialXsdList);

      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "xml" }), fixtures["valid.xml"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.format === "xml" && s.dirty === false; }, null, { timeout: 10000 });
      await standalone.locator("#st-xsd").fill(xsdFixture);
      await standalone.locator("#st-validate-xsd").click();
      await standalone.waitForFunction(() => document.querySelector("#st-xsd-status")?.textContent === "Valid.", null, { timeout: 10000 });
      const validOutcome = await standalone.evaluate(() => {
        const st = window.structuredStudio.getState();
        const val = window.structuredStudio.getXmlValidation();
        return { st, val, jval: window.structuredStudio.getValidation(), status: document.querySelector("#st-status")?.textContent,
          xstatus: document.querySelector("#st-xsd-status")?.textContent, jstatus: document.querySelector("#st-validation-status")?.textContent,
          list: document.querySelector("#st-xsd-validation")?.textContent };
      });
      check(ename, "standalone valid XML passes without modifying document, dirty state, or JSON validation display",
        validOutcome.status === "XML Schema validation passed: 0 issues." && validOutcome.xstatus === "Valid." &&
        validOutcome.list === "" && validOutcome.val?.valid === true && validOutcome.val.issues.length === 0 &&
        validOutcome.jval === null && validOutcome.jstatus === "Not validated." &&
        validOutcome.st.dirty === false && validOutcome.st.source === '<order id="A1"><item><sku>AB</sku></item></order>' &&
        validOutcome.st.selected === null && validOutcome.st.error === null, validOutcome);

      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "xml" }), fixtures["invalid.xml"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.dirty === false; }, null, { timeout: 10000 });
      check(ename, "loading another document resets XML validation display",
        (await standalone.locator("#st-xsd-status").textContent()) === "Not validated." &&
        (await standalone.locator("#st-xsd-validation").textContent()) === "", await standalone.locator("#st-xsd-status").textContent());
      await standalone.locator("#st-validate-xsd").click();
      await standalone.waitForFunction(() => document.querySelector("#st-xsd-status")?.textContent === "Invalid: 3 issues.", null, { timeout: 10000 });
      const invalidOutcome = await standalone.evaluate(() => {
        const st = window.structuredStudio.getState();
        const val = window.structuredStudio.getXmlValidation();
        const buttons = [...document.querySelectorAll("#st-xsd-validation button")].map((b) => ({ text: b.textContent, path: b.dataset.path, keyword: b.dataset.keyword, cls: b.className, type: b.type }));
        return { st, val, status: document.querySelector("#st-status")?.textContent, xstatus: document.querySelector("#st-xsd-status")?.textContent,
          jstatus: document.querySelector("#st-validation-status")?.textContent, buttons };
      });
      check(ename, "standalone invalid XML renders exact 3 issues/buttons and leaves document state unchanged",
        invalidOutcome.status === "XML Schema validation found 3 issues." && invalidOutcome.xstatus === "Invalid: 3 issues." &&
        invalidOutcome.jstatus === "Not validated." && invalidOutcome.val?.valid === false && invalidOutcome.val.issues.length === 3 &&
        invalidOutcome.buttons.length === 3 && invalidOutcome.buttons.every((b) => b.cls.includes("st-issue") && b.type === "button") &&
        invalidOutcome.buttons[0].path === "$/order" && invalidOutcome.buttons[0].keyword === "required" &&
        invalidOutcome.buttons[0].text === "$/order (1:1) required: Missing required attribute id." &&
        invalidOutcome.buttons[1].path === "$/order/item/sku" && invalidOutcome.buttons[1].keyword === "minLength" &&
        invalidOutcome.buttons[1].text.includes("minLength") && invalidOutcome.buttons[2].keyword === "pattern" &&
        invalidOutcome.st.dirty === false && invalidOutcome.st.source === '<order><item><sku>x</sku></item></order>' &&
        invalidOutcome.st.error === null, invalidOutcome);
      await standalone.locator("#st-xsd-validation button").nth(1).click();
      await standalone.waitForFunction(() => window.structuredStudio.getState().selected === "$/order/item/sku", null, { timeout: 10000 });
      const linked = await standalone.evaluate(() => ({
        st: window.structuredStudio.getState(),
        treeSelected: document.querySelector('#st-tree [aria-selected="true"]')?.dataset.path || null,
        status: document.querySelector("#st-status")?.textContent,
        xstatus: document.querySelector("#st-xsd-status")?.textContent,
        issueCount: document.querySelectorAll("#st-xsd-validation button").length,
      }));
      check(ename, "clicking XML issue selects path in tree/source and preserves validation list",
        linked.st.selected === "$/order/item/sku" && linked.treeSelected === "$/order/item/sku" &&
        linked.status === "Selected $/order/item/sku." && linked.xstatus === "Invalid: 3 issues." &&
        linked.issueCount === 3 && linked.st.dirty === false, linked);

      // Local XSD file input loads text without auto-validation or document change.
      await standalone.locator("#st-xsd-file").setInputFiles({ name: "schema.xsd", type: "application/xml", buffer: Buffer.from(xsdFixture, "utf8") });
      await standalone.waitForFunction(() => document.querySelector("#st-status")?.textContent === "Schema loaded from schema.xsd.", null, { timeout: 10000 });
      const loadedSchema = await standalone.evaluate(() => ({
        xsd: document.querySelector("#st-xsd")?.value,
        xstatus: document.querySelector("#st-xsd-status")?.textContent,
        issues: document.querySelectorAll("#st-xsd-validation button").length,
        val: window.structuredStudio.getXmlValidation(),
        st: window.structuredStudio.getState(),
      }));
      check(ename, "local XSD file loads textarea, clears XML validation, no auto-validate/document change",
        loadedSchema.xsd === xsdFixture && loadedSchema.xstatus === "Not validated." && loadedSchema.val === null &&
        loadedSchema.issues === 0 && loadedSchema.st.source === '<order><item><sku>x</sku></item></order>' &&
        loadedSchema.st.dirty === false && loadedSchema.st.selected === "$/order/item/sku", loadedSchema);

      await standalone.locator("#st-validate-xsd").click();
      await standalone.waitForFunction(() => document.querySelector("#st-xsd-status")?.textContent === "Invalid: 3 issues.", null, { timeout: 10000 });
      await standalone.locator("#st-xsd").fill(`<xs:schema xmlns:xs="${NS}"><xs:element name="order" type="xs:string"/></xs:schema>`);
      const clearedBySchemaEdit = await standalone.evaluate(() => ({
        xstatus: document.querySelector("#st-xsd-status")?.textContent,
        issues: document.querySelectorAll("#st-xsd-validation button").length,
        val: window.structuredStudio.getXmlValidation(),
        source: window.structuredStudio.getState().source,
      }));
      check(ename, "editing XSD text clears XML validation without changing document",
        clearedBySchemaEdit.xstatus === "Not validated." && clearedBySchemaEdit.issues === 0 &&
        clearedBySchemaEdit.val === null && clearedBySchemaEdit.source === '<order><item><sku>x</sku></item></order>', clearedBySchemaEdit);

      // Failure paths: no document, format guards, invalid/unsupported/remote/recursive schema, non-string schema.
      const fresh = await context.newPage();
      fresh.setDefaultTimeout(25000);
      fresh.on("pageerror", (e) => errors.push("fresh: " + String(e).slice(0, 300)));
      await fresh.goto(app.peerOrigin + "/structured.html", { waitUntil: "load", timeout: 30000 });
      await fresh.waitForFunction(() => window.structuredStudio && typeof window.structuredStudio.validateXmlSchema === "function", null, { timeout: 15000 });
      const freshNoDoc = await fresh.evaluate((schema) => {
        const res = window.structuredStudio.validateXmlSchema(schema);
        return { res, status: document.querySelector("#st-status")?.textContent, xstatus: document.querySelector("#st-xsd-status")?.textContent, st: window.structuredStudio.getState() };
      }, `<xs:schema xmlns:xs="${NS}"><xs:element name="n" type="xs:string"/></xs:schema>`);
      check(ename, "standalone validateXmlSchema with no document fails cleanly unchanged",
        freshNoDoc.res?.ok === false && freshNoDoc.res.error?.message === "No document loaded." &&
        freshNoDoc.status === "Schema validation failed; the document is unchanged." &&
        freshNoDoc.xstatus === "Validation failed." && freshNoDoc.st.loaded === false && freshNoDoc.st.source === "", freshNoDoc);
      await fresh.close();

      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "json" }), fixtures["data.json"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.format === "json"; }, null, { timeout: 10000 });
      const wrongFormat = await standalone.evaluate((schema) => {
        const before = window.structuredStudio.getState();
        const res = window.structuredStudio.validateXmlSchema(schema);
        const after = window.structuredStudio.getState();
        return { res, before, after, status: document.querySelector("#st-status")?.textContent, xstatus: document.querySelector("#st-xsd-status")?.textContent };
      }, xsdFixture);
      check(ename, "JSON document rejects XML Schema validation with exact error and unchanged state",
        wrongFormat.res?.ok === false && wrongFormat.res.error?.message === "XML Schema validation is only available for XML documents; JSON and HTML are not validated." &&
        wrongFormat.status === "Schema validation failed; the document is unchanged." && wrongFormat.xstatus === "Validation failed." &&
        wrongFormat.before.source === wrongFormat.after.source && wrongFormat.after.format === "json" && wrongFormat.after.dirty === false, wrongFormat);
      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "html" }), fixtures["data.html"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.format === "html"; }, null, { timeout: 10000 });
      const wrongFormatHtml = await standalone.evaluate((schema) => ({
        res: window.structuredStudio.validateXmlSchema(schema), status: document.querySelector("#st-status")?.textContent,
        xstatus: document.querySelector("#st-xsd-status")?.textContent, source: window.structuredStudio.getState().source,
      }), xsdFixture);
      check(ename, "HTML document rejects XML Schema validation unchanged",
        wrongFormatHtml.res?.ok === false && /only available for XML/i.test(wrongFormatHtml.res.error.message || "") &&
        wrongFormatHtml.status === "Schema validation failed; the document is unchanged." &&
        wrongFormatHtml.xstatus === "Validation failed." && wrongFormatHtml.source === fixtures["data.html"].toString("utf8"), wrongFormatHtml);

      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "xml" }), fixtures["invalid.xml"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.format === "xml"; }, null, { timeout: 10000 });
      const errorCases = await standalone.evaluate(([badJson, doctype, badAttr, remote, recursive, nonString]) => {
        const mk = (schema) => {
          const res = window.structuredStudio.validateXmlSchema(schema);
          return { res, status: document.querySelector("#st-status")?.textContent, xstatus: document.querySelector("#st-xsd-status")?.textContent,
            error: document.querySelector("#st-error")?.textContent, source: window.structuredStudio.getState().source, dirty: window.structuredStudio.getState().dirty };
        };
        const badXml = mk("<xs:schema");
        const doc = mk(doctype);
        const attr = mk(badAttr);
        const imp = mk(remote);
        const rec = mk(recursive);
        const nonStr = mk(nonString);
        const wrongRoot = mk("<not-schema/>");
        return { badXml, doc, attr, imp, rec, nonStr, wrongRoot };
      }, ["<xs:schema", doctypeSchema, badSchemaFixture, remoteImportSchema, recursionSchema, 5]);
      const silentCheck = (key, message) => {
        const x = errorCases[key];
        if (!(x.res?.ok === false && x.res.error?.message === message && x.error === message &&
          x.status === "Schema validation failed; the document is unchanged." && x.xstatus === "Validation failed." &&
          x.source === '<order><item><sku>x</sku></item></order>' && x.dirty === false)) {
          throw new Error(`${ename}: XML schema failure ${key} exact error/status unchanged: ${JSON.stringify(x)}`);
        }
      };
      silentCheck("badXml", "Schema is not valid XML.");
      silentCheck("doc", "DTD declarations are not supported in schemas.");
      silentCheck("attr", "Unsupported schema attribute: format.");
      silentCheck("imp", "Unsupported schema element: import.");
      silentCheck("rec", "Recursive schema type references are not supported.");
      silentCheck("nonStr", "Schema must be a string.");
      silentCheck("wrongRoot", "Schema root must be an xs:schema element.");
      check(ename, "no external requests during standalone validation", externalRequests.length === 0, externalRequests);

      // JSON Schema validation still works on a JSON document and its display stays independent of XML validation.
      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "json" }), fixtures["data.json"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.format === "json"; }, null, { timeout: 10000 });
      await standalone.locator("#st-schema").fill('{"type":"object","required":["a"]}');
      await standalone.locator("#st-validate").click();
      await standalone.waitForFunction(() => document.querySelector("#st-validation-status")?.textContent === "Valid.", null, { timeout: 10000 });
      const jsonStillWorks = await standalone.evaluate(() => ({
        jstatus: document.querySelector("#st-validation-status")?.textContent,
        xstatus: document.querySelector("#st-xsd-status")?.textContent,
        jval: window.structuredStudio.getValidation(),
        xval: window.structuredStudio.getXmlValidation(),
        status: document.querySelector("#st-status")?.textContent,
      }));
      check(ename, "JSON Schema validation still works on JSON documents and leaves XML validation display untouched",
        jsonStillWorks.jstatus === "Valid." && jsonStillWorks.xstatus === "Not validated." &&
        jsonStillWorks.jval?.valid === true && jsonStillWorks.xval === null, jsonStillWorks);

      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "xml" }), fixtures["invalid.xml"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.format === "xml"; }, null, { timeout: 10000 });
      await standalone.locator("#st-xsd").fill(xsdFixture);
      await standalone.locator("#st-validate-xsd").click();
      await standalone.waitForFunction(() => document.querySelector("#st-xsd-status")?.textContent === "Invalid: 3 issues.", null, { timeout: 10000 });
      const regression = await standalone.evaluate(() => {
        const before = window.structuredStudio.getState();
        const ser = window.structuredStudio.serializeDocument();
        const afterSer = window.structuredStudio.getState();
        return { before, ser, afterSer, jstatus: document.querySelector("#st-validation-status")?.textContent,
          xstatus: document.querySelector("#st-xsd-status")?.textContent,
          jval: window.structuredStudio.getValidation(), xval: window.structuredStudio.getXmlValidation() };
      });
      check(ename, "serialization still works and clears both JSON and XML validation",
        regression.ser?.ok === true && regression.afterSer.dirty === true &&
        regression.afterSer.source === '<order>\n  <item>\n    <sku>x</sku>\n  </item>\n</order>\n' &&
        regression.jstatus === "Not validated." && regression.xstatus === "Not validated." &&
        regression.jval === null && regression.xval === null, regression);
      await standalone.locator("#st-xsd").fill("<script>window.__xmlPwned = 1;</script>");
      const inert = await standalone.evaluate(() => window.__xmlPwned === undefined);
      check(ename, "schema textarea content stays inert", inert === true, inert);
      await standalone.close();
      outcomes.page = { noDocFailure: true, valid: true, invalid: true, issueLinking: true, schemaFile: true,
        schemaEditClears: true, formatGuards: true, errorCases: true, independentDisplays: true, regression: true, inert: true };
      outcomes.pageNoExternalRequests = externalRequests.length === 0;

      // --- launcher: XML validation is read-only; existing edits/save remain ---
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
      await open("page.xml", "xml");
      const beforeDisk = await readFile(path.join(ws, "page.xml"));
      await frame().locator("#st-xsd").fill(xsdFixture);
      await frame().locator("#st-validate-xsd").click();
      await frame().waitForFunction(() => document.querySelector("#st-xsd-status")?.textContent === "Invalid: 3 issues.", null, { timeout: 15000 });
      await frame().locator("#st-xsd-validation button").nth(1).click();
      await frame().waitForFunction(() => window.structuredStudio.getState().selected === "$/order/item/sku", null, { timeout: 10000 });
      const launcherValidate = await frame().evaluate(() => ({
        st: window.structuredStudio.getState(),
        xstatus: document.querySelector("#st-xsd-status")?.textContent,
        status: document.querySelector("#st-status")?.textContent,
        issueText: document.querySelector("#st-xsd-validation button")?.textContent,
        val: window.structuredStudio.getXmlValidation(),
      }));
      const shellDirtyAfterValidate = await page.locator("#sst-dirty").textContent();
      check(ename, "launcher XML validation shows issues/links selection, leaves dirty clean and disk unchanged",
        launcherValidate.st.dirty === false && launcherValidate.xstatus === "Invalid: 3 issues." &&
        launcherValidate.issueText.includes("$/order") && launcherValidate.st.source === fixtures["page.xml"].toString("utf8") &&
        launcherValidate.val?.issues?.length === 3 &&
        (await readFile(path.join(ws, "page.xml"))).equals(beforeDisk) &&
        !shellDirtyAfterValidate.includes("DIRTY"), { launcherValidate, shellDirtyAfterValidate, downloads: downloads.length });
      await frame().locator("#st-edit").fill('<order id="B2"><item><sku>AB</sku></item></order>\n');
      await frame().locator("#st-apply-edit").click();
      await frame().waitForFunction(() => { const s = window.structuredStudio.getState(); return s.source === '<order id="B2"><item><sku>AB</sku></item></order>\n' && s.dirty === true && s.format === "xml"; }, null, { timeout: 15000 });
      await frame().waitForFunction(() => document.querySelector("#st-xsd-status")?.textContent === "Not validated.", null, { timeout: 10000 });
      await page.waitForFunction(() => (document.querySelector("#sst-dirty")?.textContent || "").includes("DIRTY"), null, { timeout: 15000 });
      await page.locator("#sst-save").click();
      await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").startsWith("Saved page.xml:"), null, { timeout: 20000 });
      const diskAfter = await readFile(path.join(ws, "page.xml"), "utf8");
      check(ename, "source editing/Save still writes exact bytes after XML validation",
        diskAfter === '<order id="B2"><item><sku>AB</sku></item></order>\n' && !(await frameState()).dirty, diskAfter);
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
  ["SXS-PAGE-01", "Standalone XML Schema validation UI: XSD paste/file, valid/invalid issues, linking, clearing, errors, regression", "US-004, US-005, US-007", "page"],
  ["SXS-LAUNCH-01", "Launcher XML validation read-only, issue linking, source edit/Save preserved", "US-004, US-007", "launch"],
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
  skip("SXS-BRW-01", "Chromium live behavior", "US-007", "browser battery not run (--browser omitted)");
  skip("SXS-BRW-02", "Firefox live behavior", "US-007", "browser battery not run (--browser omitted)");
} else {
  for (const [id, name, req, key] of browserRows) {
    const values = Object.entries(live.results?.engines || {}).map(([engine, result]) => ({ engine, detail: result[key] }));
    const failedHere = live.status === "fail" && live.failedStage === key;
    const status = browserRowStatus(failedHere, values);
    row(id, name, req, status, status === "pass"
      ? Object.fromEntries(values.map((v) => [v.engine, v.detail]))
      : { reason: values.length === 0 ? (live.reason || "no browser engine produced a result") : failedHere ? live.reason : "required browser assertion not completed in both engines", failedEngine: live.failedEngine, completed: Object.fromEntries(values.filter((v) => v.detail).map((v) => [v.engine, v.detail])) });
  }
  for (const [id, name, key] of [["SXS-BRW-01", "Chromium live behavior", "chromium"], ["SXS-BRW-02", "Firefox live behavior", "firefox"]]) {
    const detail = live.results?.engines?.[key];
    const failedHere = live.status === "fail" && live.failedEngine === key;
    const status = detail ? "pass" : failedHere ? "fail" : "unrun";
    row(id, name, "US-007", status, status === "pass" ? { stages: Object.keys(detail), noPageErrors: detail.noPageErrors === true }
      : { reason: failedHere ? live.reason : (live.reason || "this engine did not complete"), failedStage: failedHere ? live.failedStage : undefined });
  }
}
report.live = live.status === "pass" ? { status: "pass" } : { status: live.status, reason: live.reason, failedStage: live.failedStage, failedEngine: live.failedEngine };

// ---------- package ----------
await run("SXS-PKG-01", "Deterministic package and packaged Structured derivation/routes", "US-008", async () => {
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
    for (const id of ["st-validate-xsd", "st-xsd", "st-validate", "st-serialize", "st-html-set-value", "st-xml-set-value", "st-json-set-value"]) {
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

// ---------- accepted structured regression batteries ----------
await run("SXS-REG-01", "Accepted structured HTML/XML/JSON battery and JSON Schema battery pass at this head with both browsers", "US-007", async () => {
  const results = {};
  for (const [label, script, reportName] of [
    ["structured-html", "scripts/check-structured-html.mjs", "structured-html-report.json"],
    ["structured-json-schema", "scripts/check-structured-json-schema.mjs", "structured-json-schema-report.json"],
  ]) {
    const target = path.join(out, `reg-${label}`);
    await rm(target, { recursive: true, force: true });
    const args = [path.join(root, script), target];
    if (label !== "structured-html") args.push("--peer-root", peerRoot);
    if (opt.browser) args.push("--browser", "--playwright-module", path.resolve(opt["playwright-module"]));
    const r = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 1800000 });
    const reportPath = path.join(target, reportName);
    let bytes, rep;
    try { bytes = await readFile(reportPath); rep = JSON.parse(bytes.toString("utf8")); }
    catch { throw Error(`${label} battery produced no report (exit ${r.status}): ${(r.stderr || "").slice(-600)}`); }
    const c = rep.summary;
    assert(r.status === 0 && c.fail === 0 && (c.blocked || 0) === 0, `${label} battery failed: ${JSON.stringify(c)}`);
    const expectedTotal = label === "structured-html" ? 19 : 10;
    if (opt.browser) assert((c.pass || 0) === expectedTotal && (c.fail || 0) === 0 && (c.blocked || 0) === 0 && (c.unrun || 0) === 0, `${label} counts unexpected: ${JSON.stringify(c)}`);
    else assert((c.pass || 0) + (c.unrun || 0) === expectedTotal && (c.fail || 0) === 0 && (c.blocked || 0) === 0, `${label} counts unexpected: ${JSON.stringify(c)}`);
    results[label] = { summary: c, reportSha256: sha(bytes) };
  }
  return results;
});

// ---------- final self ----------
await run("SXS-SELF-02", "Worktree still clean; battery bytes tracked and unchanged", "US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  assert(status === "", `worktree became dirty during verification:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-xml-schema.mjs"]) === "scripts/check-structured-xml-schema.mjs", "battery is not tracked");
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, batterySha256: sha(await read("scripts/check-structured-xml-schema.mjs")) };
});

// ---------- report ----------
report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
const reportPath = path.join(out, "structured-xml-schema-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.blocked} blocked / ${report.summary.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(await readFile(reportPath))}`);
process.exit(hasFail ? 1 : 0);
