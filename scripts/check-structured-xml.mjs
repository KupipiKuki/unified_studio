#!/usr/bin/env node
// Independent battery for Structured Studio XML inspection (US-007 increment 2).
// Authored by the Architect; the workbench is the coder's. Browser rows run
// only with --browser and a local Playwright module, and every row that cannot
// run is recorded unrun rather than inferred.
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const { values: opt, positionals } = parseArgs({ options: {
  browser: { type: "boolean" },
  "playwright-module": { type: "string" },
  "expect-head": { type: "string" },
}, allowPositionals: true, strict: true });

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = positionals[0] && path.resolve(positionals[0]);
const usage = "node scripts/check-structured-xml.mjs <absolute-external-evidence-dir> [--browser --playwright-module <path>] [--expect-head <sha>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out ||
    out === root || out.startsWith(root + path.sep)) {
  console.error(usage);
  process.exit(2);
}
await mkdir(out, { recursive: true });

const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));
const fixtureNames = [
  "catalog.xml", "mixed.xml", "entities.xml", "namespaces.xml", "prolog.xml", "paths.xml", "bom.xml", "crlf.xml",
  "mismatched-tag.xml", "unclosed.xml", "dup-attr.xml", "dup-expanded-attr.xml", "undeclared-prefix.xml",
  "bad-entity.xml", "bad-charref.xml", "unterminated-comment.xml", "double-hyphen.xml", "unterminated-cdata.xml",
  "unterminated-pi.xml", "unterminated-attr.xml", "lt-in-attr.xml", "two-roots.xml", "text-outside.xml", "empty.xml",
  "doctype-subset.xml", "decl-not-first.xml", "xml-pi-elsewhere.xml", "cdata-end-in-text.xml", "bad-control.xml",
  "bad-root-name.xml", "unquoted-attr.xml", "unclosed-tag.xml",
  "ns-empty-prefix.xml", "ns-xml-wrong.xml", "ns-xmlns-prefix.xml", "ns-default-xmlns-uri.xml",
  "ns-other-xml-uri.xml", "ns-prefix-xmlns-uri.xml",
];
const fixtureBytes = {};
const fixtureText = {};
for (const name of fixtureNames) {
  try {
    fixtureBytes[name] = await read(`scripts/fixtures/structured-xml/${name}`);
    fixtureText[name] = fixtureBytes[name].toString("utf8");
  } catch { fixtureBytes[name] = null; fixtureText[name] = null; }
}

const report = {
  kind: "Structured Studio XML inspection independent verification battery",
  candidate: { root, head: null, tree: null, clean: null },
  requirements: ["US-007"],
  environment: {
    platform: process.platform, node: process.version,
    browserRequested: Boolean(opt.browser), playwrightModule: opt["playwright-module"] || null,
  },
  summary: {}, checks: [], fixtures: {},
};
function row(id, name, status, detail) {
  report.checks.push({ id, name, requirement: "US-007", status, detail });
  console.error(`[${id}] ${status} ${name}`);
}
async function run(id, name, fn) {
  try { row(id, name, "pass", await fn()); }
  catch (e) { row(id, name, "fail", { reason: String(e && e.stack || e).slice(0, 2400) }); }
}
function skip(id, name, reason) {
  row(id, name, "unrun", { reason });
}
function assert(cond, message) { if (!cond) throw new Error(message); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- candidate ----------
try {
  report.candidate.head = git(["rev-parse", "HEAD"]);
  report.candidate.tree = git(["rev-parse", "HEAD^{tree}"]);
  if (opt["expect-head"]) assert(report.candidate.head === opt["expect-head"], `HEAD ${report.candidate.head} != expected ${opt["expect-head"]}`);
} catch (e) { report.candidate.error = String(e.message || e); }

let core = null, coreError = null;
try {
  core = await import(pathToFileURL(path.join(root, "workbenches/structured/structured-core.js")).href);
} catch (e) { coreError = String(e && e.message || e); }
function requireCore() {
  if (!core) throw new Error("workbenches/structured/structured-core.js is not importable: " + coreError);
  for (const name of ["parseJson", "parseXml", "parseDocument", "detectFormat", "flattenNodes", "findMatches", "getNode", "lineColumn", "numberInfo", "decodeUtf8"]) {
    assert(typeof core[name] === "function", `structured-core.js must export ${name}`);
  }
  return core;
}
const parseFixture = (name) => {
  requireCore();
  assert(fixtureText[name] != null, `fixture missing: ${name}`);
  const r = core.parseXml(fixtureText[name]);
  assert(r.ok, `${name}: ${JSON.stringify(r.error)}`);
  return r;
};
const preorder = (node, into = []) => {
  into.push(node);
  if (node.kind === "element") {
    for (const a of node.attributes || []) into.push(a);
    for (const c of node.children || []) preorder(c, into);
  } else if (node.kind === "document") {
    for (const c of node.children || []) preorder(c, into);
  }
  return into;
};
const pathsOf = (rootNode) => preorder(rootNode).map((n) => n.path);

// ---------- self ----------
await run("STX-SELF-01", "Battery self-check: tracked, clean tree, recorded hashes", async () => {
  assert(!report.candidate.error, `candidate identity error: ${report.candidate.error}`);
  const tracked = git(["ls-files", "--error-unmatch", "scripts/check-structured-xml.mjs"]);
  assert(tracked === "scripts/check-structured-xml.mjs", "scripts/check-structured-xml.mjs is not tracked");
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean:\n${status}`);
  for (const name of fixtureNames) {
    assert(fixtureBytes[name] != null, `fixture missing: ${name}`);
    report.fixtures[name] = sha(fixtureBytes[name]);
  }
  const files = {};
  for (const p of ["workbenches/structured/structured-core.js", "workbenches/structured/structured-ui.js",
    "workbenches/structured/index.html", "scripts/check-structured.mjs", "scripts/check-structured-xml.mjs"]) {
    files[p] = sha(await read(p));
  }
  // Rollback rehearsal: since the phase base only authorized paths changed.
  const BASE = "73ce1af7f018ddafc5d246a80ff08731ee07c947";
  const allowed = new Set([
    "docs/handoffs/structured-xml-inspection.md", "scripts/check-structured.mjs", "scripts/check-structured-xml.mjs",
    "workbenches/structured/structured-core.js", "workbenches/structured/structured-ui.js", "workbenches/structured/index.html",
  ]);
  const changed = git(["diff", "--name-only", `${BASE}..HEAD`]).split(/\r?\n/).filter(Boolean);
  // Change control (US-007 increments 3 and 4): later structured-studio
  // increments add the HTML battery/fixtures and the launcher integration
  // surfaces (adapter, launcher routes, package allowlist, README). Allow only
  // those known paths since this phase base; anything else still fails.
  const integrationPaths = new Set([
    "scripts/check-structured-html.mjs", "scripts/check-structured-launcher.mjs", "scripts/check-csv-launcher.mjs",
    "launcher/main.ts", "launcher/app.js", "launcher/index.html",
    "scripts/package-mg3.mjs", "README.md", "opencode.json", "scripts/check-structured-editing.mjs",
    "scripts/check-csv-transfers.mjs", "scripts/check-structured-transfers.mjs", "scripts/check-structured-tree-edit.mjs", "scripts/check-release-0.2.0.mjs", "scripts/check-release-0.3.0.mjs", "scripts/check-csv-last-workspace.mjs", "scripts/check-structured-xml-tree-edit.mjs", "scripts/check-structured-html-tree-edit.mjs", "scripts/check-structured-serializers.mjs", "scripts/check-structured-json-schema.mjs", "scripts/check-structured-xml-schema.mjs", "scripts/check-csv-schema-validation.mjs",
    "workbenches/csv/csv-core.js", "workbenches/csv/csv-ui.js", "workbenches/csv/index.html", "adapters/csv/workbench-derivation.json", "docs/handoffs/csv-schema-validation.md",
    "VERSION", "model/README.md", "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs", "scripts/check-release-0.4.0.mjs", "scripts/release-rehearse-0.4.0.mjs", "scripts/check-release-0.4.1.mjs", "scripts/release-rehearse-0.4.1.mjs", "LICENSE", "NOTICE", "launcher/transfer.ts", "contracts/v1/index.ts",
  ]);
  const outside = changed.filter((p) => !allowed.has(p) && !integrationPaths.has(p) &&
    !p.startsWith("docs/") && !p.startsWith("scripts/fixtures/structured-xml/") &&
    !p.startsWith("scripts/fixtures/structured-html/") && !p.startsWith("adapters/structured/"));
  assert(outside.length === 0, `paths outside the authorized set since ${BASE}: ${JSON.stringify(outside)}`);
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, files, fixtures: report.fixtures, changedPaths: changed.length };
});

// ---------- dispatch ----------
await run("STX-DISPATCH-01", "Format detection and parseDocument dispatch", async () => {
  const c = requireCore();
  const cases = [
    ["<r/>", "xml"], ["   \n <r/>", "xml"], ["\uFEFF  <a/>", "xml"], ['<?xml version="1.0"?><r/>', "xml"],
    ['{"a":1}', "json"], ["  42  ", "json"], ["", "json"], ['\uFEFF{"a":1}', "json"], ['"str"', "json"], ["true", "json"],
  ];
  for (const [text, expected] of cases) {
    assert(c.detectFormat(text) === expected, `detectFormat(${JSON.stringify(text)}) = ${c.detectFormat(text)} != ${expected}`);
  }
  const xml = c.parseDocument("<r/>");
  assert(xml.ok && xml.format === "xml" && xml.root.kind === "document" && xml.nodeCount === 2, `parseDocument(<r/>): ${JSON.stringify(xml).slice(0, 160)}`);
  const json = c.parseDocument('{"a":1}');
  assert(json.ok && json.format === "json" && json.root.kind === "object" && json.nodeCount === 2, "parseDocument JSON");
  assert(c.parseDocument("  42  ").ok && c.parseDocument("  42  ").format === "json", "auto scalar is JSON");
  assert(c.parseDocument("  <r/>").format === "xml", "auto leading whitespace XML");
  const bomDoc = c.parseDocument("\uFEFF<r/>");
  assert(bomDoc.ok && bomDoc.format === "xml" && bomDoc.hadBom === true && bomDoc.root.kind === "document", "auto BOM XML");
  const forcedJson = c.parseDocument("<r/>", "json");
  assert(forcedJson.ok === false && forcedJson.format === "json", `forced JSON on XML should fail: ${JSON.stringify(forcedJson).slice(0, 120)}`);
  const forcedXml = c.parseDocument('{"a":1}', "xml");
  assert(forcedXml.ok === false && forcedXml.format === "xml", "forced XML on JSON should fail");
  const autoFailJson = c.parseDocument('{"a":');
  assert(autoFailJson.ok === false && autoFailJson.format === "json" && typeof autoFailJson.error.offset === "number", "auto failure keeps format json");
  const autoFailXml = c.parseDocument("<r>");
  assert(autoFailXml.ok === false && autoFailXml.format === "xml" && typeof autoFailXml.error.offset === "number", "auto failure keeps format xml");
  const badFormat = c.parseDocument("<r/>", "yaml");
  assert(badFormat.ok === false && badFormat.error && badFormat.error.offset === 0 && badFormat.error.line === 1 && badFormat.error.column === 1, "invalid format error");
  const plainXml = c.parseXml("<r/>");
  assert(plainXml.ok && plainXml.nodeCount === 2 && !("format" in plainXml), "parseXml result has no format field");
  const plainJson = c.parseJson('{"a":1}');
  assert(plainJson.ok && !("format" in plainJson), "parseJson result has no format field");
  return { detectCases: cases.length };
});

// ---------- catalog: node model ----------
await run("STX-PARSE-01", "Catalog parse: node model, spans, declaration, comment, namespaces, empty element", async () => {
  const c = requireCore();
  const text = fixtureText["catalog.xml"];
  const r = parseFixture("catalog.xml");
  assert(r.nodeCount === 29, `nodeCount ${r.nodeCount}`);
  assert(r.hadBom === false, "hadBom should be false");
  const doc = r.root;
  assert(doc.kind === "document" && doc.path === "$" && doc.name === "(document)" && doc.key === null && doc.value === null, "document base fields");
  assert(doc.start === 0 && doc.end === text.length && doc.line === 1 && doc.column === 1 && doc.childCount === 3, `document span/count ${doc.start}..${doc.end} count ${doc.childCount}`);
  assert(doc.index === null && doc.duplicate === false, "document index/duplicate");
  assert(eq(doc.children.map((n) => n.kind), ["declaration", "comment", "element"]), `document children ${JSON.stringify(doc.children.map((n) => n.kind))}`);

  const decl = c.getNode(doc, "$/declaration()");
  assert(decl && decl.kind === "declaration" && decl.name === "#declaration" && decl.key === null, "declaration node");
  assert(decl.value === 'version="1.0" encoding="UTF-8"', `declaration value ${JSON.stringify(decl.value)}`);
  assert(decl.start === text.indexOf("<?xml") && decl.end === text.indexOf("?>") + 2 && decl.raw === text.slice(decl.start, decl.end), "declaration span");
  assert(decl.line === 1 && decl.column === 1, `declaration line/column ${decl.line}:${decl.column}`);

  const cmt = c.getNode(doc, "$/comment()");
  assert(cmt && cmt.kind === "comment" && cmt.name === "#comment" && cmt.value === " catalog ", `comment ${JSON.stringify(cmt && cmt.value)}`);
  assert(cmt.start === text.indexOf("<!--") && cmt.end === text.indexOf("-->") + 3 && cmt.raw === "<!-- catalog -->", "comment span");
  assert(cmt.line === 2 && cmt.column === 1, `comment line/column ${cmt.line}:${cmt.column}`);

  const catalog = c.getNode(doc, "$/catalog");
  assert(catalog && catalog.kind === "element" && catalog.name === "catalog" && catalog.key === "catalog" && catalog.index === null && catalog.value === null, "catalog element base fields");
  assert(catalog.start === text.indexOf("<catalog") && catalog.end === text.indexOf("</catalog>") + 10, `catalog span ${catalog.start}..${catalog.end}`);
  assert(catalog.line === 3 && catalog.column === 1, `catalog line/column ${catalog.line}:${catalog.column}`);
  assert(catalog.prefix === null && catalog.localName === "catalog" && catalog.namespaceUri === "urn:example:catalog", "catalog namespace fields");
  assert(catalog.childCount === 2 && catalog.attributes.length === 3 && catalog.children.length === 2, "catalog child/attribute counts");
  assert(catalog.duplicate === false && catalog.raw === text.slice(catalog.start, catalog.end), "catalog dup/raw");

  const attrs = catalog.attributes;
  assert(eq(attrs.map((a) => a.path), ["$/catalog/@xmlns", "$/catalog/@xmlns:x", "$/catalog/@version"]), `catalog attr paths ${JSON.stringify(attrs.map((a) => a.path))}`);
  assert(attrs[0].kind === "attribute" && attrs[0].name === "@xmlns" && attrs[0].key === "xmlns" && attrs[0].value === "urn:example:catalog", "xmlns attr");
  assert(attrs[0].prefix === null && attrs[0].localName === "xmlns" && attrs[0].namespaceUri === "http://www.w3.org/2000/xmlns/" && attrs[0].isNamespaceDeclaration === true, "xmlns attr namespace fields");
  assert(attrs[1].name === "@xmlns:x" && attrs[1].key === "xmlns:x" && attrs[1].prefix === "xmlns" && attrs[1].localName === "x" && attrs[1].value === "urn:example:ext" && attrs[1].isNamespaceDeclaration === true, "xmlns:x attr");
  assert(attrs[2].name === "@version" && attrs[2].key === "version" && attrs[2].value === "2" && attrs[2].prefix === null && attrs[2].localName === "version" && attrs[2].namespaceUri === null && attrs[2].isNamespaceDeclaration === false, "version attr");
  const vStart = text.indexOf('version="2"');
  assert(attrs[2].start === vStart && attrs[2].end === vStart + 11 && attrs[2].raw === 'version="2"', `version attr span ${attrs[2].start}..${attrs[2].end}`);
  assert(attrs[2].keyStart === vStart && attrs[2].keyEnd === vStart + 7 && attrs[2].valueStart === vStart + 8 && attrs[2].valueEnd === vStart + 11, "version attr key/value spans");

  const items = catalog.children;
  assert(eq(items.map((n) => n.path), ["$/catalog/x:item[1]", "$/catalog/x:item[2]"]), "item paths");
  assert(items[0].kind === "element" && items[0].name === "x:item" && items[0].prefix === "x" && items[0].localName === "item" && items[0].namespaceUri === "urn:example:ext", "x:item[1] fields");
  assert(eq(items[0].attributes.map((a) => a.path), ["$/catalog/x:item[1]/@id", "$/catalog/x:item[1]/@x:rank"]), "item1 attrs");
  assert(items[0].attributes[0].value === "A-1" && items[0].attributes[0].namespaceUri === null, "item1 @id");
  assert(items[0].attributes[1].value === "1" && items[0].attributes[1].prefix === "x" && items[0].attributes[1].localName === "rank" && items[0].attributes[1].namespaceUri === "urn:example:ext", "item1 @x:rank");
  assert(eq(items[0].children.map((n) => n.path), ["$/catalog/x:item[1]/name", "$/catalog/x:item[1]/price", "$/catalog/x:item[1]/tags"]), "item1 children");
  const nameText = c.getNode(doc, "$/catalog/x:item[1]/name/text()");
  assert(nameText && nameText.kind === "text" && nameText.name === "#text" && nameText.value === "Widget & Co" && nameText.raw === "Widget &amp; Co", `name text ${JSON.stringify(nameText && [nameText.value, nameText.raw])}`);
  assert(nameText.start === text.indexOf("Widget &amp; Co") && nameText.end === nameText.start + 15, "name text span");
  const priceText = c.getNode(doc, "$/catalog/x:item[1]/price/text()");
  assert(priceText && priceText.value === "9.50" && priceText.raw === "9.50", "price text");
  const currency = c.getNode(doc, "$/catalog/x:item[1]/price/@currency");
  assert(currency && currency.kind === "attribute" && currency.value === "USD", "currency attr");
  assert(eq([c.getNode(doc, "$/catalog/x:item[1]/tags/tag[1]/text()").value, c.getNode(doc, "$/catalog/x:item[1]/tags/tag[2]/text()").value], ["alpha", "beta"]), "tag texts");
  const item2 = items[1];
  assert(eq(item2.children.map((n) => n.path), ["$/catalog/x:item[2]/name", "$/catalog/x:item[2]/price", "$/catalog/x:item[2]/empty"]), "item2 children");
  assert(c.getNode(doc, "$/catalog/x:item[2]/name/text()").value === "Gadget", "item2 name text");
  assert(c.getNode(doc, "$/catalog/x:item[2]/price/@currency").value === "EUR" && c.getNode(doc, "$/catalog/x:item[2]/price/text()").value === "12", "item2 price");
  const empty = c.getNode(doc, "$/catalog/x:item[2]/empty");
  assert(empty && empty.kind === "element" && empty.attributes.length === 0 && empty.children.length === 0 && empty.childCount === 0, "empty element");
  assert(empty.start === text.indexOf("<empty/>") && empty.end === empty.start + 8 && empty.raw === "<empty/>", "empty element span");
  for (const node of [catalog, items[0], nameText]) {
    const lc = c.lineColumn(text, node.start);
    assert(node.line === lc.line && node.column === lc.column, `line/column mismatch at ${node.path}`);
  }
  return { nodeCount: r.nodeCount };
});

await run("STX-MIXED-01", "Mixed content: text, element, CDATA, comment, PI in document order", async () => {
  const c = requireCore();
  const text = fixtureText["mixed.xml"];
  const r = parseFixture("mixed.xml");
  assert(r.nodeCount === 11, `nodeCount ${r.nodeCount}`);
  const doc = r.root;
  assert(doc.childCount === 1, `document childCount ${doc.childCount}`);
  const d = c.getNode(doc, "$/doc");
  assert(d && d.kind === "element" && eq(d.children.map((n) => n.kind), ["text", "element", "text", "cdata", "comment", "text", "processing-instruction", "text"]),
    `doc child kinds ${JSON.stringify(d && d.children.map((n) => n.kind))}`);
  const expectedPaths = [
    "$", "$/doc", "$/doc/text()[1]", "$/doc/b", "$/doc/b/text()", "$/doc/text()[2]", "$/doc/cdata()", "$/doc/comment()",
    "$/doc/text()[3]", "$/doc/processing-instruction()", "$/doc/text()[4]",
  ];
  assert(eq(pathsOf(doc), expectedPaths), `mixed paths ${JSON.stringify(pathsOf(doc))}`);
  assert(eq(d.children.map((n) => n.path), expectedPaths.slice(2).filter((p) => !p.startsWith("$/doc/b/"))), "child paths");
  const t1 = c.getNode(doc, "$/doc/text()[1]");
  assert(t1.value === "Hello " && t1.raw === "Hello " && t1.start === text.indexOf("Hello ") && t1.end === t1.start + 6, "text()[1]");
  const b = c.getNode(doc, "$/doc/b");
  assert(b.kind === "element" && b.name === "b" && b.childCount === 1 && b.start === text.indexOf("<b>") && b.end === text.indexOf("</b>") + 4, "b element");
  assert(c.getNode(doc, "$/doc/b/text()").value === "bold", "b text");
  assert(c.getNode(doc, "$/doc/text()[2]").value === " and ", "text()[2]");
  const cd = c.getNode(doc, "$/doc/cdata()");
  assert(cd.kind === "cdata" && cd.name === "#cdata" && cd.value === "<not & markup>" && cd.raw === "<![CDATA[<not & markup>]]>", `cdata ${JSON.stringify(cd && [cd.value, cd.raw])}`);
  assert(cd.start === text.indexOf("<![CDATA[") && cd.end === text.indexOf("]]>") + 3, "cdata span");
  const cm = c.getNode(doc, "$/doc/comment()");
  assert(cm.kind === "comment" && cm.value === " note " && cm.raw === "<!-- note -->" && cm.start === text.indexOf("<!-- note") && cm.end === cm.start + 13, "comment");
  assert(c.getNode(doc, "$/doc/text()[3]").value === "world", "text()[3]");
  const pi = c.getNode(doc, "$/doc/processing-instruction()");
  assert(pi.kind === "processing-instruction" && pi.name === "?pi" && pi.key === "pi" && pi.value === "data" && pi.raw === "<?pi data?>", `pi ${JSON.stringify(pi && [pi.name, pi.key, pi.value])}`);
  assert(pi.start === text.indexOf("<?pi") && pi.end === pi.start + 11, "pi span");
  assert(c.getNode(doc, "$/doc/text()[4]").value === "!" && c.getNode(doc, "$/doc/text()[4]").raw === "!", "text()[4]");
  for (const node of preorder(doc)) {
    assert(node.raw === text.slice(node.start, node.end), `raw mismatch at ${node.path}`);
    assert(node.line === c.lineColumn(text, node.start).line && node.column === c.lineColumn(text, node.start).column, `line/column mismatch at ${node.path}`);
  }
  return { nodeCount: r.nodeCount, paths: expectedPaths.length };
});

await run("STX-ENT-01", "Entities, character references, attribute normalization, line-end normalization", async () => {
  const c = requireCore();
  const text = fixtureText["entities.xml"];
  const r = parseFixture("entities.xml");
  assert(r.nodeCount === 9, `nodeCount ${r.nodeCount}`);
  const doc = r.root;
  const ent = c.getNode(doc, "$/ent");
  assert(ent && ent.kind === "element" && ent.attributes.length === 3, "ent root");
  const one = c.getNode(doc, "$/ent/@one"), two = c.getNode(doc, "$/ent/@two"), three = c.getNode(doc, "$/ent/@three");
  assert(one.value === "x < y" && one.raw === 'one="x &lt; y"', `one ${JSON.stringify(one.value)}`);
  assert(two.value === 'single "quoted"' && two.raw === `two='single "quoted"'`, `two ${JSON.stringify(two.value)}`);
  assert(three.value === "a b c \nd", `three normalized ${JSON.stringify(three.value)}`);
  assert(three.raw === 'three="a\tb\nc &#10;d"', `three raw ${JSON.stringify(three.raw)}`);
  const t = c.getNode(doc, "$/ent/t/text()");
  assert(t.value === "a&b!c \u{1F600} '\"<>", `t value ${JSON.stringify(t.value)}`);
  assert(t.raw === "a&amp;b&#33;c &#x1F600; &apos;&quot;&lt;&gt;", `t raw ${JSON.stringify(t.raw)}`);
  assert(Array.from(t.value).length === 12 && t.value.length === 13, `t code points ${Array.from(t.value).length} units ${t.value.length}`);
  const w = c.getNode(doc, "$/ent/w/text()");
  assert(w.value === "line1\nline2\nline3", `w value ${JSON.stringify(w.value)}`);
  assert(w.raw === "line1\r\nline2\rline3", `w raw ${JSON.stringify(w.raw)}`);
  for (const node of preorder(doc)) assert(node.raw === text.slice(node.start, node.end), `raw mismatch at ${node.path}`);
  return { value: t.value };
});

await run("STX-NS-01", "Namespaces: default, prefix, scope, un-declaration, xml prefix, declarations", async () => {
  const c = requireCore();
  const text = fixtureText["namespaces.xml"];
  const r = parseFixture("namespaces.xml");
  assert(r.nodeCount === 15, `nodeCount ${r.nodeCount}`);
  const doc = r.root;
  const expectedPaths = [
    "$", "$/root", "$/root/@xmlns", "$/root/@xmlns:p", "$/root/@xml:lang", "$/root/child", "$/root/child/@a",
    "$/root/child/@p:b", "$/root/child/@xmlns:q", "$/root/child/q:deep", "$/root/child/q:deep/@xmlns",
    "$/root/child/q:deep/leaf", "$/root/child/q:deep/leaf/@xmlns", "$/root/child/q:deep/leaf/@p:x", "$/root/p:child",
  ];
  assert(eq(pathsOf(doc), expectedPaths), `namespace paths ${JSON.stringify(pathsOf(doc))}`);
  const get = (p) => { const n = c.getNode(doc, p); assert(n, `missing ${p}`); return n; };
  const XMLNS = "http://www.w3.org/2000/xmlns/";
  const XML = "http://www.w3.org/XML/1998/namespace";
  const root = get("$/root");
  assert(root.prefix === null && root.localName === "root" && root.namespaceUri === "urn:a", "root ns");
  const a = get("$/root/@xmlns");
  assert(a.prefix === null && a.localName === "xmlns" && a.namespaceUri === XMLNS && a.isNamespaceDeclaration === true && a.value === "urn:a", "root @xmlns");
  const ap = get("$/root/@xmlns:p");
  assert(ap.prefix === "xmlns" && ap.localName === "p" && ap.namespaceUri === XMLNS && ap.isNamespaceDeclaration === true && ap.value === "urn:p", "root @xmlns:p");
  const lang = get("$/root/@xml:lang");
  assert(lang.prefix === "xml" && lang.localName === "lang" && lang.namespaceUri === XML && lang.isNamespaceDeclaration === false && lang.value === "en", "root @xml:lang");
  const child = get("$/root/child");
  assert(child.prefix === null && child.localName === "child" && child.namespaceUri === "urn:a", "child ns inherits default");
  const ca = get("$/root/child/@a");
  assert(ca.prefix === null && ca.localName === "a" && ca.namespaceUri === null && ca.isNamespaceDeclaration === false, "unprefixed attr has no namespace");
  const cpb = get("$/root/child/@p:b");
  assert(cpb.prefix === "p" && cpb.localName === "b" && cpb.namespaceUri === "urn:p", "prefixed attr ns");
  const cq = get("$/root/child/@xmlns:q");
  assert(cq.prefix === "xmlns" && cq.localName === "q" && cq.namespaceUri === XMLNS && cq.value === "urn:q" && cq.isNamespaceDeclaration === true, "xmlns:q on child");
  const deep = get("$/root/child/q:deep");
  assert(deep.prefix === "q" && deep.localName === "deep" && deep.namespaceUri === "urn:q", "q:deep ns");
  const undecl = get("$/root/child/q:deep/@xmlns");
  assert(undecl.prefix === null && undecl.localName === "xmlns" && undecl.value === "" && undecl.isNamespaceDeclaration === true && undecl.namespaceUri === XMLNS, "xmlns='' undeclaration");
  const leaf = get("$/root/child/q:deep/leaf");
  assert(leaf.prefix === null && leaf.localName === "leaf" && leaf.namespaceUri === "urn:inner", "leaf ns");
  assert(get("$/root/child/q:deep/leaf/@xmlns").value === "urn:inner", "leaf xmlns");
  const lpx = get("$/root/child/q:deep/leaf/@p:x");
  assert(lpx.prefix === "p" && lpx.localName === "x" && lpx.namespaceUri === "urn:p" && lpx.value === "y", "leaf p:x attr");
  const pc = get("$/root/p:child");
  assert(pc.prefix === "p" && pc.localName === "child" && pc.namespaceUri === "urn:p", "p:child ns");
  for (const node of preorder(doc)) assert(node.raw === text.slice(node.start, node.end), `raw mismatch at ${node.path}`);
  // Un-declared default namespace applies to unprefixed descendant elements.
  const undeclared = c.parseXml('<r xmlns="urn:a"><c xmlns=""><d/></c></r>');
  assert(undeclared.ok, `undeclared-default fixture failed: ${JSON.stringify(undeclared.error)}`);
  const cEl = c.getNode(undeclared.root, "$/r/c"), dEl = c.getNode(undeclared.root, "$/r/c/d");
  assert(cEl.namespaceUri === null && dEl.namespaceUri === null, `xmlns="" must clear the default namespace for unprefixed elements: ${JSON.stringify([cEl.namespaceUri, dEl.namespaceUri])}`);
  assert(c.getNode(undeclared.root, "$/r").namespaceUri === "urn:a", "root default namespace");
  // A prefix declared on the element applies to that element and its attributes.
  const selfDecl = c.parseXml('<p:r xmlns:p="urn:x" p:a="1"/>');
  assert(selfDecl.ok, `self-declaring prefix failed: ${JSON.stringify(selfDecl.error)}`);
  const selfEl = c.getNode(selfDecl.root, "$/p:r");
  assert(selfEl.namespaceUri === "urn:x" && selfEl.attributes[1].namespaceUri === "urn:x", "same-element prefix declaration scope");
  return { namespaceUri: root.namespaceUri, undeclaredDefault: null };
});

await run("STX-PROLOG-01", "Prolog and epilog: declaration, doctype, PIs, comments, paths", async () => {
  const c = requireCore();
  const text = fixtureText["prolog.xml"];
  const r = parseFixture("prolog.xml");
  assert(r.nodeCount === 11, `nodeCount ${r.nodeCount}`);
  const doc = r.root;
  assert(eq(doc.children.map((n) => n.kind), ["declaration", "doctype", "processing-instruction", "comment", "element", "comment", "processing-instruction"]),
    `document children ${JSON.stringify(doc.children.map((n) => n.kind))}`);
  const expectedPaths = [
    "$", "$/declaration()", "$/doctype()", "$/processing-instruction()[1]", "$/comment()[1]", "$/note",
    "$/note/comment()", "$/note/text()", "$/note/processing-instruction()", "$/comment()[2]", "$/processing-instruction()[2]",
  ];
  assert(eq(pathsOf(doc), expectedPaths), `prolog paths ${JSON.stringify(pathsOf(doc))}`);
  const get = (p) => { const n = c.getNode(doc, p); assert(n, `missing ${p}`); return n; };
  assert(get("$/declaration()").value === 'version="1.0"', "declaration value");
  const dt = get("$/doctype()");
  assert(dt.kind === "doctype" && dt.name === "#doctype" && dt.value === 'note SYSTEM "note.dtd"' && dt.raw === '<!DOCTYPE note SYSTEM "note.dtd">', `doctype ${JSON.stringify(dt && [dt.value, dt.raw])}`);
  assert(dt.start === text.indexOf("<!DOCTYPE") && dt.end === dt.start + dt.raw.length, "doctype span");
  const pi1 = get("$/processing-instruction()[1]");
  assert(pi1.kind === "processing-instruction" && pi1.name === "?xml-stylesheet" && pi1.key === "xml-stylesheet" && pi1.value === 'href="a.xsl"', "PI 1");
  assert(get("$/comment()[1]").value === " before ", "comment 1");
  const note = get("$/note");
  assert(note.kind === "element" && note.childCount === 3 && eq(note.children.map((n) => n.kind), ["comment", "text", "processing-instruction"]), "note children");
  assert(get("$/note/comment()").value === " inside ", "note comment");
  assert(get("$/note/text()").value === "text", "note text");
  const npi = get("$/note/processing-instruction()");
  assert(npi.key === "target" && npi.value === "data" && npi.raw === "<?target data?>", "note PI");
  assert(get("$/comment()[2]").value === " after ", "comment 2");
  const pi2 = get("$/processing-instruction()[2]");
  assert(pi2.key === "tail" && pi2.value === "" && pi2.raw === "<?tail?>", `PI 2 ${JSON.stringify(pi2 && [pi2.key, pi2.value, pi2.raw])}`);
  for (const node of preorder(doc)) assert(node.raw === text.slice(node.start, node.end), `raw mismatch at ${node.path}`);
  return { nodeCount: r.nodeCount };
});

await run("STX-PATH-01", "XML path grammar, indexing, and getNode round trip", async () => {
  const c = requireCore();
  const text = fixtureText["paths.xml"];
  const r = parseFixture("paths.xml");
  assert(r.nodeCount === 12, `nodeCount ${r.nodeCount}`);
  const doc = r.root;
  const expectedPaths = [
    "$", "$/p", "$/p/@a", "$/p/@b", "$/p/text()[1]", "$/p/x[1]", "$/p/x[1]/text()",
    "$/p/text()[2]", "$/p/x[2]", "$/p/x[2]/text()", "$/p/text()[3]", "$/p/x[3]",
  ];
  assert(eq(pathsOf(doc), expectedPaths), `paths ${JSON.stringify(pathsOf(doc))}`);
  const flat = c.flattenNodes(doc);
  assert(flat.length === 12, `flatten length ${flat.length}`);
  const unique = new Set(flat.map((x) => x.path));
  assert(unique.size === flat.length, "duplicate paths in flatten");
  for (const rrow of flat) {
    const n = c.getNode(doc, rrow.path);
    assert(n, `getNode failed for ${rrow.path}`);
    assert(n.start === rrow.start && n.end === rrow.end && n.kind === rrow.type && n.name === rrow.name && n.line === rrow.line && n.column === rrow.column, `row/node mismatch at ${rrow.path}`);
  }
  assert(c.getNode(doc, "$/p/x") === null, "bare duplicated element name must not resolve");
  assert(c.getNode(doc, "$/p/text()") === null, "bare text() with three text children must not resolve");
  const x2 = c.getNode(doc, "$/p/x[2]");
  assert(x2 && x2.start === text.indexOf("<x>two</x>") && x2.end === x2.start + 10, "x[2] span");
  assert(c.getNode(doc, "$/p/x[2]/text()").value === "two", "x[2] text");
  const x3 = c.getNode(doc, "$/p/x[3]");
  assert(x3 && x3.start === text.indexOf("<x/>") && x3.end === x3.start + 4 && x3.childCount === 0 && x3.attributes.length === 0, "x[3] empty");
  for (const bad of ["$/p/x[4]", "$/p/x[0]", "$/p/@c", "$/p/text()[4]", "$/p/x[1]/@z", "$p", "$/p/x[1]/text()[1]", "$/p/nope", "p"]) {
    assert(c.getNode(doc, bad) === null, `bad path resolved: ${bad}`);
  }
  assert(c.getNode(doc, "$") === doc, "$ resolves the document");
  return { paths: flat.length };
});

await run("STX-BOM-01", "BOM handling and UTF-8 decoding", async () => {
  const c = requireCore();
  const textBom = fixtureText["bom.xml"];
  assert(textBom.charCodeAt(0) === 0xfeff, "fixture should start with BOM");
  const r = c.parseXml(textBom);
  assert(r.ok && r.hadBom === true && r.nodeCount === 4, `parseXml BOM ${JSON.stringify({ ok: r.ok, hadBom: r.hadBom, nodeCount: r.nodeCount })}`);
  assert(r.root.start === 0 && r.root.end === textBom.length, "document spans whole text including BOM");
  const el = c.getNode(r.root, "$/r");
  assert(el && el.start === 1 && el.end === textBom.indexOf("</r>") + 4 && el.raw === '<r a="1">hi</r>', `BOM root element span ${el && el.start}..${el && el.end}`);
  assert(c.getNode(r.root, "$/r/text()").value === "hi", "BOM text");
  const decoded = c.decodeUtf8(new Uint8Array(fixtureBytes["bom.xml"]));
  assert(decoded.ok && decoded.hadBom === true && decoded.text === '<r a="1">hi</r>\n', `decodeUtf8 BOM ${JSON.stringify(decoded).slice(0, 200)}`);
  const fromDecoded = c.parseXml(decoded.text);
  assert(fromDecoded.ok && fromDecoded.hadBom === false && c.getNode(fromDecoded.root, "$/r").start === 0, "parsed decoded BOM text starts at 0");
  const decodedCrlf = c.decodeUtf8(new Uint8Array(fixtureBytes["crlf.xml"]));
  assert(decodedCrlf.ok && decodedCrlf.text === fixtureText["crlf.xml"] && decodedCrlf.text.includes("\r\n"), "decodeUtf8 keeps CRLF");
  const bad = c.decodeUtf8(new Uint8Array([0x3c, 0xc3, 0x28, 0x3e]));
  assert(bad.ok === false && bad.error.offset === 1, `invalid utf8 ${JSON.stringify(bad)}`);
  return { hadBom: true };
});

await run("STX-CRLF-01", "CRLF line and column accounting and line-end normalization", async () => {
  const c = requireCore();
  const text = fixtureText["crlf.xml"];
  const r = parseFixture("crlf.xml");
  assert(r.nodeCount === 5, `nodeCount ${r.nodeCount}`);
  const doc = r.root;
  const decl = c.getNode(doc, "$/declaration()");
  assert(decl.line === 1 && decl.column === 1, "declaration position");
  const el = c.getNode(doc, "$/r");
  assert(el.start === text.indexOf("<r ") && el.line === 2 && el.column === 1, `r position ${el.line}:${el.column}`);
  const attr = c.getNode(doc, "$/r/@a");
  assert(attr.line === 2 && attr.column === 4 && attr.value === "1", `attr position ${attr.line}:${attr.column}`);
  const t = c.getNode(doc, "$/r/text()");
  assert(t.value === "\n  hello\n  world\n", `crlf text value ${JSON.stringify(t.value)}`);
  assert(t.raw === "\r\n  hello\r\n  world\r\n", `crlf text raw ${JSON.stringify(t.raw)}`);
  assert(t.start === text.indexOf('<r a="1">') + 9 && t.line === 2 && t.column === 10, `text start ${t.line}:${t.column}`);
  assert(el.end === text.indexOf("</r>") + 4, "closing span");
  const lc = c.lineColumn(text, el.start);
  assert(lc.line === 2 && lc.column === 1, `lineColumn crlf ${JSON.stringify(lc)}`);
  return { textValue: t.value };
});

await run("STX-ERR-01", "Fail-closed XML errors with exact position", async () => {
  const c = requireCore();
  const cases = [
    ["mismatched-tag.xml", (t) => t.indexOf("</a>") + 2, 1, 9],
    ["unclosed.xml", (t) => t.length, 1, 14],
    ["dup-attr.xml", (t) => t.indexOf('a="2"'), 1, 10],
    ["dup-expanded-attr.xml", (t) => t.indexOf('q:a="2"'), 1, null],
    ["undeclared-prefix.xml", (t) => t.indexOf("p:x"), 1, 5],
    ["bad-entity.xml", (t) => t.indexOf("&nope;"), 1, 4],
    ["bad-charref.xml", (t) => t.indexOf("&#0;"), 1, 4],
    ["unterminated-comment.xml", (t) => t.length, 1, null],
    ["double-hyphen.xml", (t) => t.indexOf("--", 4), 1, 8],
    ["unterminated-cdata.xml", (t) => t.length, 1, null],
    ["unterminated-pi.xml", (t) => t.length, 1, null],
    ["unterminated-attr.xml", (t) => t.length, 1, null],
    ["lt-in-attr.xml", (t) => t.indexOf("x<y") + 1, 1, 8],
    ["two-roots.xml", () => 4, 1, 5],
    ["text-outside.xml", (t) => t.indexOf("junk"), 1, 6],
    ["empty.xml", () => 0, 1, 1],
    ["doctype-subset.xml", (t) => t.indexOf("["), 1, 13],
    ["decl-not-first.xml", (t) => t.indexOf("<?xml"), 1, 2],
    ["xml-pi-elsewhere.xml", (t) => t.indexOf("<?xml"), 1, 5],
    ["cdata-end-in-text.xml", (t) => t.indexOf("]]>"), 1, 5],
    ["bad-control.xml", (t) => t.indexOf("\u0001"), 1, 5],
    ["bad-root-name.xml", () => 0, 1, 1],
    ["unquoted-attr.xml", (t) => t.indexOf("a=1") + 2, 1, 6],
    ["unclosed-tag.xml", (t) => t.length, 1, 9],
    ["ns-empty-prefix.xml", (t) => t.indexOf("xmlns:p"), 1, 4],
    ["ns-xml-wrong.xml", (t) => t.indexOf("xmlns:xml"), 1, 4],
    ["ns-xmlns-prefix.xml", (t) => t.indexOf("xmlns:xmlns"), 1, 4],
    ["ns-default-xmlns-uri.xml", (t) => t.indexOf("xmlns="), 1, 4],
    ["ns-other-xml-uri.xml", (t) => t.indexOf("xmlns:x"), 1, 4],
    ["ns-prefix-xmlns-uri.xml", (t) => t.indexOf("xmlns:p"), 1, 4],
  ];
  for (const [name, offsetOf, line, column] of cases) {
    const text = fixtureText[name];
    const res = c.parseXml(text);
    assert(res.ok === false, `${name}: expected failure, got ok`);
    assert(res.root === undefined, `${name}: a failed parse must not return a tree`);
    const e = res.error;
    assert(e && typeof e.message === "string" && e.message.length > 0, `${name}: missing message`);
    const expected = offsetOf(text);
    assert(e.offset === expected, `${name}: offset ${e.offset} != expected ${expected}`);
    const lc = c.lineColumn(text, expected);
    assert(e.line === lc.line && e.column === lc.column, `${name}: line/column ${e.line}:${e.column} != lineColumn ${lc.line}:${lc.column}`);
    if (line !== null) assert(e.line === line, `${name}: line ${e.line} != ${line}`);
    if (column !== null) assert(e.column === column, `${name}: column ${e.column} != ${column}`);
  }
  const inline = [
    ["<r>a < b</r>", (t) => t.indexOf("< b")],
    ['<r a="1"b="2"/>', (t) => t.indexOf('b="2"')],
    ['<r a "1"/>', (t) => t.indexOf('"1"')],
    ["<r>&amp</r>", (t) => t.indexOf("&")],
    ["<r>&#xD800;</r>", (t) => t.indexOf("&")],
    ["<r>&#x110000;</r>", (t) => t.indexOf("&")],
    ["<a:b:c/>", (t) => t.indexOf("a:b:c")],
    ["<r><![CDATA[x]]</r>", (t) => t.length],
    ["<r><?pi", (t) => t.length],
    ['<r a="1"', (t) => t.length],
    ["<r></s>", (t) => t.indexOf("</s>") + 2],
    ["<r>", (t) => t.length],
    ["<r>text", (t) => t.length],
    ["<r/>text", (t) => t.indexOf("text")],
    ["<r><!x></r>", (t) => t.indexOf("<!x>")],
    ["<", () => 0],
    ["<r a='1' b=2/>", (t) => t.indexOf("b=2") + 2],
    ['<?XML version="1.0"?><r/>', () => 0],
    ["<r/><?XML x?>", (t) => t.indexOf("<?XML")],
    ["<r/><?Xml x?>", (t) => t.indexOf("<?Xml")],
    ["<r xmlns:xml=\"urn:wrong\"/>", (t) => t.indexOf("xmlns:xml")],
    ['<r xmlns:p=""><p:a/></r>', (t) => t.indexOf("xmlns:p")],
    ['<r xmlns="http://www.w3.org/XML/1998/namespace"/>', (t) => t.indexOf("xmlns=")],
  ];
  for (const [text, offsetOf] of inline) {
    const res = c.parseXml(text);
    assert(res.ok === false && res.root === undefined, `${JSON.stringify(text)}: expected failure`);
    assert(res.error.offset === offsetOf(text), `${JSON.stringify(text)}: offset ${res.error.offset} != ${offsetOf(text)}`);
  }
  return { rejectedFixtures: cases.length, rejectedInline: inline.length };
});

await run("STX-DEEP-01", "Deeply nested elements parse iteratively without overflow", async () => {
  const c = requireCore();
  const depth = 3000;
  const text = "<a>".repeat(depth) + "x" + "</a>".repeat(depth);
  const r = c.parseXml(text);
  assert(r.ok, `deep XML parse failed: ${JSON.stringify(r.error)}`);
  assert(r.nodeCount === depth + 2, `deep nodeCount ${r.nodeCount}`);
  const elemPath = "$" + "/a".repeat(depth);
  const textPath = elemPath + "/text()";
  const el = c.getNode(r.root, elemPath);
  assert(el && el.kind === "element" && el.childCount === 1, "deep element lookup");
  const t = c.getNode(r.root, textPath);
  assert(t && t.kind === "text" && t.value === "x", "deep text lookup");
  assert(t.start === depth * 3 && t.end === depth * 3 + 1, `deep text span ${t && t.start}..${t && t.end}`);
  const flat = c.flattenNodes(r.root);
  assert(flat.length === depth + 2 && flat[flat.length - 1].path === textPath && flat[flat.length - 1].depth === depth + 1, "deep flatten");
  const found = c.findMatches(r.root, "x", { target: "value" });
  assert(found.ok && eq(found.matches, [textPath]), `deep find ${JSON.stringify(found.matches && found.matches[0] && found.matches[0].slice(0, 40))}`);
  return { depth, nodeCount: r.nodeCount };
});

await run("STX-FLAT-01", "Flattened XML rows: preorder, attributes first, depths, child counts", async () => {
  const c = requireCore();
  const r = parseFixture("catalog.xml");
  const flat = c.flattenNodes(r.root);
  const expectedPaths = [
    "$", "$/declaration()", "$/comment()", "$/catalog",
    "$/catalog/@xmlns", "$/catalog/@xmlns:x", "$/catalog/@version",
    "$/catalog/x:item[1]", "$/catalog/x:item[1]/@id", "$/catalog/x:item[1]/@x:rank",
    "$/catalog/x:item[1]/name", "$/catalog/x:item[1]/name/text()",
    "$/catalog/x:item[1]/price", "$/catalog/x:item[1]/price/@currency", "$/catalog/x:item[1]/price/text()",
    "$/catalog/x:item[1]/tags", "$/catalog/x:item[1]/tags/tag[1]", "$/catalog/x:item[1]/tags/tag[1]/text()",
    "$/catalog/x:item[1]/tags/tag[2]", "$/catalog/x:item[1]/tags/tag[2]/text()",
    "$/catalog/x:item[2]", "$/catalog/x:item[2]/@id", "$/catalog/x:item[2]/@x:rank",
    "$/catalog/x:item[2]/name", "$/catalog/x:item[2]/name/text()",
    "$/catalog/x:item[2]/price", "$/catalog/x:item[2]/price/@currency", "$/catalog/x:item[2]/price/text()",
    "$/catalog/x:item[2]/empty",
  ];
  assert(eq(flat.map((x) => x.path), expectedPaths), `catalog flatten paths ${JSON.stringify(flat.map((x) => x.path))}`);
  const by = Object.fromEntries(flat.map((x) => [x.path, x]));
  assert(by["$"].depth === 0 && by["$"].type === "document" && by["$"].value === "" && by["$"].childCount === 3, "document row");
  assert(by["$/catalog"].depth === 1 && by["$/catalog"].type === "element" && by["$/catalog"].value === "" && by["$/catalog"].childCount === 2, "catalog row excludes attributes from childCount");
  assert(by["$/catalog/@xmlns"].depth === 2 && by["$/catalog/@xmlns"].type === "attribute" && by["$/catalog/@xmlns"].value === "urn:example:catalog" && by["$/catalog/@xmlns"].childCount === 0, "catalog attr row");
  assert(by["$/catalog/x:item[1]"].depth === 2 && by["$/catalog/x:item[1]"].childCount === 3, "item row");
  assert(by["$/catalog/x:item[1]/@id"].depth === 3 && by["$/catalog/x:item[1]/@id"].value === "A-1", "item attr row");
  assert(by["$/catalog/x:item[1]/name"].depth === 3 && by["$/catalog/x:item[1]/name/text()"].depth === 4 && by["$/catalog/x:item[1]/name/text()"].value === "Widget & Co", "name rows");
  assert(by["$/catalog/x:item[1]/tags/tag[1]/text()"].depth === 5 && by["$/catalog/x:item[1]/tags/tag[1]/text()"].value === "alpha", "tag text depth");
  assert(by["$/catalog/x:item[2]/empty"].depth === 3 && by["$/catalog/x:item[2]/empty"].type === "element" && by["$/catalog/x:item[2]/empty"].childCount === 0, "empty row");
  assert(by["$/declaration()"].type === "declaration" && by["$/declaration()"].value === 'version="1.0" encoding="UTF-8"', "declaration row value");
  assert(flat.every((x) => x.duplicate === false), "XML rows never duplicate");
  for (const rrow of flat) {
    const n = c.getNode(r.root, rrow.path);
    assert(n, `getNode failed for ${rrow.path}`);
    assert(n.start === rrow.start && n.end === rrow.end && n.line === rrow.line && n.column === rrow.column && n.kind === rrow.type && n.name === rrow.name, `row/node mismatch at ${rrow.path}`);
  }
  const mixed = c.flattenNodes(parseFixture("mixed.xml").root);
  assert(eq(mixed.slice(0, 5).map((x) => x.path), ["$", "$/doc", "$/doc/text()[1]", "$/doc/b", "$/doc/b/text()"]), "mixed preorder");
  return { rows: flat.length };
});

await run("STX-FIND-01", "findMatches over XML keys and values", async () => {
  const c = requireCore();
  const r = parseFixture("catalog.xml");
  const find = (rootNode, q, o) => { const x = c.findMatches(rootNode, q, o); assert(x.ok === true, `find failed ${JSON.stringify(x)}`); return x.matches; };
  assert(eq(find(r.root, "item", { target: "key" }), ["$/catalog/x:item[1]", "$/catalog/x:item[2]"]), "key item");
  assert(eq(find(r.root, "rank", { target: "key" }), ["$/catalog/x:item[1]/@x:rank", "$/catalog/x:item[2]/@x:rank"]), "key rank");
  assert(eq(find(r.root, "widget"), ["$/catalog/x:item[1]/name/text()"]), "value widget case-insensitive");
  assert(eq(find(r.root, "WIDGET", { caseSensitive: true }), []), "case sensitive miss");
  assert(eq(find(r.root, "USD", { target: "value" }), ["$/catalog/x:item[1]/price/@currency"]), "attribute value match");
  assert(eq(find(r.root, "catalog", { target: "key" }), ["$/catalog"]), "key catalog");
  assert(eq(find(r.root, "catalog", { target: "value" }), ["$/comment()", "$/catalog/@xmlns"]), "value catalog preorder");
  assert(eq(find(r.root, "Hello", { target: "value" }), []), "catalog has no Hello value");
  const mixed = parseFixture("mixed.xml");
  assert(eq(find(mixed.root, "Hello", { target: "value" }), ["$/doc/text()[1]"]), "mixed value Hello");
  assert(eq(find(mixed.root, "markup", { target: "value" }), ["$/doc/cdata()"]), "cdata value");
  assert(eq(find(mixed.root, "note", { target: "value" }), ["$/doc/comment()"]), "comment value");
  assert(eq(find(mixed.root, "pi", { target: "key" }), ["$/doc/processing-instruction()"]), "PI target key");
  assert(eq(find(mixed.root, "data", { target: "value" }), ["$/doc/processing-instruction()"]), "PI data value");
  assert(eq(find(mixed.root, "doc", { target: "value" }), []), "containers never match by value");
  assert(eq(find(r.root, ""), []), "empty query");
  return { queries: 14 };
});

await run("STX-PERF-01", "Measured XML parse, flatten, and find timings", async () => {
  const c = requireCore();
  const make = (n) => "<root>" + Array.from({ length: n }, (_, i) => `<item id="i${i}" n="${i}">value ${i}</item>`).join("") + "</root>";
  const measure = (label, n) => {
    const text = make(n);
    const t0 = performance.now();
    const r = c.parseXml(text);
    const t1 = performance.now();
    assert(r.ok, `${label} parse failed: ${JSON.stringify(r.error)}`);
    assert(r.nodeCount === 2 + n * 4, `${label} nodeCount ${r.nodeCount}`);
    const flat = c.flattenNodes(r.root);
    const t2 = performance.now();
    assert(flat.length === r.nodeCount, `${label} flatten ${flat.length}`);
    const found = c.findMatches(r.root, String(n - 1), { target: "value" });
    const t3 = performance.now();
    assert(found.ok && found.matches.length >= 1, `${label} find`);
    return { items: n, bytes: text.length, nodes: r.nodeCount, parse_ms: +(t1 - t0).toFixed(1), flatten_ms: +(t2 - t1).toFixed(1), find_ms: +(t3 - t2).toFixed(1) };
  };
  const small = measure("small", 1000);
  const large = measure("large", 50000);
  for (const m of [small, large]) {
    for (const key of ["parse_ms", "flatten_ms", "find_ms"]) assert(m[key] >= 0 && m[key] < 30000, `${key} out of range ${m[key]}`);
  }
  return { small, large };
});

await run("STX-UI-01", "Static page checks: ids, format select, XML type options, no forbidden APIs", async () => {
  const html = (await read("workbenches/structured/index.html")).toString();
  const ui = (await read("workbenches/structured/structured-ui.js")).toString();
  const coreSrc = (await read("workbenches/structured/structured-core.js")).toString();
  const ids = ["st-file", "st-input", "st-load-text", "st-source", "st-locate-source", "st-error", "st-status", "st-summary",
    "st-tree", "st-tree-find", "st-tree-find-status", "st-inspector", "st-path", "st-copy-path", "st-name", "st-type",
    "st-value", "st-meta", "st-variables", "st-var-filter", "st-var-type", "st-format"];
  for (const id of ids) {
    const count = (html.match(new RegExp(`id="${id}"`, "g")) || []).length;
    assert(count === 1, `id ${id} appears ${count} times`);
  }
  const formatSelect = /<select[^>]*id="st-format"[\s\S]*?<\/select>/.exec(html);
  assert(formatSelect, "missing <select id=\"st-format\">");
  for (const value of ["auto", "json", "xml"]) {
    assert(new RegExp(`<option[^>]*value="${value}"`).test(formatSelect[0]), `st-format missing option ${value}`);
  }
  const typeSelect = /<select[^>]*id="st-var-type"[\s\S]*?<\/select>/.exec(html);
  assert(typeSelect, "missing st-var-type select");
  for (const kind of ["object", "array", "string", "number", "boolean", "null", "document", "element", "attribute", "text", "cdata", "comment", "processing-instruction", "declaration", "doctype"]) {
    assert(new RegExp(`<option[^>]*value="${kind}"`).test(typeSelect[0]), `st-var-type missing option ${kind}`);
  }
  assert(/<pre[^>]*id="st-source"/.test(html) && !/<textarea[^>]*id="st-source"/.test(html), "source view must stay a <pre>");
  const combined = ui + "\n" + coreSrc + "\n" + html;
  assert(!/\beval\s*\(/.test(combined), "eval is forbidden");
  assert(!/\bnew\s+Function\s*\(/.test(combined), "new Function is forbidden");
  assert(!/innerHTML|insertAdjacentHTML|document\.write|outerHTML\s*=/.test(combined), "HTML injection API is forbidden");
  assert(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(combined), "storage is forbidden");
  assert(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/.test(combined), "network access is forbidden");
  const withoutNamespaces = combined.replace(/["']http:\/\/www\.w3\.org\/[^"']*["']/g, '""');
  assert(!/https?:\/\//.test(withoutNamespaces), "remote URL is forbidden");
  assert(/window\.structuredStudio\s*=/.test(ui), "automation surface missing");
  assert(!/\bdocument\s*[.[]|\bwindow\s*[.[]|\bglobalThis\b/.test(coreSrc), "structured-core.js must not touch the DOM");
  assert(coreSrc.includes("http://www.w3.org/2000/xmlns/") && coreSrc.includes("http://www.w3.org/XML/1998/namespace"), "namespace names must be plain literals in the core");
  assert(coreSrc.includes('"document"'), "the document kind must be a plain literal in the core");
  assert(!/\bimport\b|\brequire\s*\(/.test(coreSrc), "structured-core.js must not import anything");
  for (const name of ["parseXml", "detectFormat", "parseDocument"]) {
    assert(new RegExp(`export function ${name}\\s*\\(`).test(coreSrc), `structured-core.js must export ${name}`);
  }
  return { ids: ids.length };
});

// ---------- browser ----------
const serverFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/structured-ui.js", ["structured-ui.js", "text/javascript; charset=utf-8"]],
  ["/structured-core.js", ["structured-core.js", "text/javascript; charset=utf-8"]],
]);

async function withServer(fn) {
  const server = createServer(async (req, res) => {
    const entry = serverFiles.get(new URL(req.url, "http://127.0.0.1").pathname);
    if (!entry) { res.writeHead(404); res.end("not found"); return; }
    try {
      const body = await readFile(path.join(root, "workbenches/structured", entry[0]));
      res.writeHead(200, { "content-type": entry[1], "cache-control": "no-store" });
      res.end(body);
    } catch (e) { res.writeHead(500); res.end(String(e.message)); }
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  try { return await fn(`http://127.0.0.1:${port}`); }
  finally { await new Promise((r) => server.close(r)); }
}

async function browserEngine(engine, playwright, base) {
  const browser = await playwright[engine].launch({ timeout: 60000 });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
    await page.goto(`${base}/index.html`, { waitUntil: "load", timeout: 30000 });
    await page.waitForFunction(() => window.structuredStudio && typeof window.structuredStudio.loadText === "function", null, { timeout: 15000 });

    const result = { engine, browserVersion: browser.version(), assertions: [] };
    const check = (name, ok, detail) => {
      result.assertions.push({ name, ok: Boolean(ok), detail });
      if (!ok) throw new Error(`${name}${detail !== undefined ? ": " + JSON.stringify(detail) : ""}`);
    };
    const state = () => page.evaluate(() => window.structuredStudio.getState());
    const text = (sel) => page.locator(sel).evaluate((el) => el.textContent);
    const inputValue = (sel) => page.locator(sel).inputValue();
    const waitLoaded = (count) => page.waitForFunction((n) => {
      const s = window.structuredStudio.getState();
      return s.loaded === true && window.structuredStudio.flatten().length === n;
    }, count, { timeout: 15000 });
    const rowInfo = (p) => page.evaluate((path) => {
      const row = [...document.querySelectorAll('#st-tree [role="treeitem"]')].find((el) => el.getAttribute("data-path") === path);
      if (!row) return null;
      const toggle = row.querySelector("button[data-toggle]");
      const val = row.querySelector(".node-value");
      const count = row.querySelector(".node-count");
      const name = row.querySelector(".node-name");
      return {
        selected: row.getAttribute("aria-selected"), kind: row.getAttribute("data-kind"),
        duplicate: row.getAttribute("data-duplicate"), match: row.getAttribute("data-match"),
        expanded: toggle ? toggle.getAttribute("aria-expanded") : null,
        valueText: val ? val.textContent : null, countText: count ? count.textContent : null,
        nameText: name ? name.textContent : null,
      };
    }, p);
    const treePaths = () => page.evaluate(() => [...document.querySelectorAll('#st-tree [role="treeitem"]')].map((el) => el.getAttribute("data-path")));
    const clickTreeRow = (p) => page.evaluate((path) => {
      const row = [...document.querySelectorAll('#st-tree [role="treeitem"]')].find((el) => el.getAttribute("data-path") === path);
      if (!row) return false;
      row.click();
      return true;
    }, p);
    const clickToggle = (p) => page.evaluate((path) => {
      const btn = [...document.querySelectorAll("#st-tree button[data-toggle]")].find((el) => el.getAttribute("data-toggle") === path);
      if (!btn) return false;
      btn.click();
      return true;
    }, p);
    const clickVarRow = (p) => page.evaluate((path) => {
      const tr = [...document.querySelectorAll("#st-variables tbody tr")].find((el) => el.getAttribute("data-path") === path);
      if (!tr) return false;
      tr.click();
      return true;
    }, p);
    const varCell = (p, index) => page.evaluate(({ path, idx }) => {
      const tr = [...document.querySelectorAll("#st-variables tbody tr")].find((el) => el.getAttribute("data-path") === path);
      return tr ? tr.children[idx].textContent : null;
    }, { path: p, idx: index });
    const visibleVarPaths = () => page.evaluate(() => [...document.querySelectorAll("#st-variables tbody tr")]
      .filter((tr) => !tr.hidden).map((tr) => tr.getAttribute("data-path")));
    const varRowSelected = (p) => page.evaluate((path) => {
      const tr = [...document.querySelectorAll("#st-variables tbody tr")].find((el) => el.getAttribute("data-path") === path);
      return tr ? tr.getAttribute("aria-selected") : null;
    }, p);
    const highlight = () => page.evaluate(() => {
      const pre = document.querySelector("#st-source");
      const mark = document.querySelector("#st-source-highlight");
      if (!mark) return null;
      const range = document.createRange();
      range.setStart(pre, 0);
      range.setEndBefore(mark);
      const start = range.toString().length;
      const value = mark.textContent;
      return { start, end: start + value.length, text: value, preTextLength: pre.textContent.length };
    });
    const selectNode = (p) => page.evaluate((path) => window.structuredStudio.selectNode(path), p);
    const metaLines = async () => (await text("#st-meta"));

    // --- initial state ---
    let s = await state();
    check("initial state is unloaded", s.loaded === false && s.format === null && s.selected === null && s.nodeCount === 0, s);

    // --- load catalog.xml via file input with auto format ---
    const catalogText = fixtureText["catalog.xml"];
    const catalogParsed = core.parseXml(catalogText);
    await page.locator("#st-file").setInputFiles({ name: "catalog.xml", mimeType: "application/xml", buffer: fixtureBytes["catalog.xml"] });
    await waitLoaded(29);
    s = await state();
    check("catalog loaded as XML", s.loaded === true && s.format === "xml" && s.nodeCount === 29 && s.rootKind === "document" && s.source === catalogText,
      { loaded: s.loaded, format: s.format, nodeCount: s.nodeCount, rootKind: s.rootKind });
    check("source view exact for catalog", (await text("#st-source")) === catalogText);
    check("summary reports XML document", /Nodes: 29/.test(await text("#st-summary")) && /Root: document/.test(await text("#st-summary")), await text("#st-summary"));
    check("status reports loaded XML", (await text("#st-status")) === "Loaded 29 nodes (root document).", await text("#st-status"));

    const rootRow = await rowInfo("$");
    check("document row expanded with child count", rootRow && rootRow.kind === "document" && rootRow.expanded === "true" && rootRow.countText === "children: 3", rootRow);
    const declRow = await rowInfo("$/declaration()");
    check("declaration row rendered", declRow && declRow.kind === "declaration" && declRow.valueText === JSON.stringify('version="1.0" encoding="UTF-8"'), declRow);
    const commentRow = await rowInfo("$/comment()");
    check("comment row rendered", commentRow && commentRow.kind === "comment" && commentRow.valueText === JSON.stringify(" catalog "), commentRow);
    const catRow = await rowInfo("$/catalog");
    check("catalog row collapsed with count text", catRow && catRow.kind === "element" && catRow.countText === "children: 2, attributes: 3" && catRow.expanded === "false" && catRow.nameText === "catalog", catRow);
    check("collapsed element hides children", (await rowInfo("$/catalog/x:item[1]")) === null && (await rowInfo("$/catalog/@xmlns")) === null);

    check("toggle expands catalog", await clickToggle("$/catalog"));
    const pathsAfterCatalog = await treePaths();
    const idxAttr = pathsAfterCatalog.indexOf("$/catalog/@version");
    const idxItem = pathsAfterCatalog.indexOf("$/catalog/x:item[1]");
    check("attributes render before element children", idxAttr >= 0 && idxItem > idxAttr && pathsAfterCatalog.filter((p) => p.startsWith("$/catalog/@")).join(",") === "$/catalog/@xmlns,$/catalog/@xmlns:x,$/catalog/@version", pathsAfterCatalog.filter((p) => p.startsWith("$/catalog")));
    const itemRow = await rowInfo("$/catalog/x:item[1]");
    check("x:item[1] row rendered with counts", itemRow && itemRow.countText === "children: 3, attributes: 2" && itemRow.expanded === "false", itemRow);

    check("toggle expands x:item[1]", await clickToggle("$/catalog/x:item[1]"));
    check("x:item[1] children rendered", (await rowInfo("$/catalog/x:item[1]/@id")) !== null && (await rowInfo("$/catalog/x:item[1]/name")) !== null && (await rowInfo("$/catalog/x:item[1]/name")).countText === "children: 1, attributes: 0", await rowInfo("$/catalog/x:item[1]/name"));
    check("toggle expands tags", await clickToggle("$/catalog/x:item[1]/tags"));
    check("toggle expands tag[1]", await clickToggle("$/catalog/x:item[1]/tags/tag[1]"));

    // --- select via tree row click ---
    const alphaPath = "$/catalog/x:item[1]/tags/tag[1]/text()";
    const alphaNode = core.getNode(catalogParsed.root, alphaPath);
    check("row click selects the text node", await clickTreeRow(alphaPath));
    s = await state();
    check("state selected text node", s.selected === alphaPath, s.selected);
    const alphaRow = await rowInfo(alphaPath);
    check("tree row marked selected uniquely", alphaRow.selected === "true" && (await rowInfo("$/catalog")) .selected === null && (await rowInfo("$/catalog/x:item[1]")).selected === null, alphaRow);
    check("inspector path/name/type/value", (await inputValue("#st-path")) === alphaPath && (await text("#st-name")) === "#text" && (await text("#st-type")) === "text" && (await text("#st-value")) === "alpha",
      [await inputValue("#st-path"), await text("#st-name"), await text("#st-type"), await text("#st-value")]);
    const alphaMeta = await metaLines();
    check("text metadata", alphaMeta.includes(`line ${alphaNode.line}, column ${alphaNode.column}`) && alphaMeta.includes(`offsets ${alphaNode.start}..${alphaNode.end}`) && alphaMeta.includes("raw: alpha") && alphaMeta.includes("characters: 5"), alphaMeta);
    const alphaHi = await highlight();
    check("source highlight exact span", alphaHi && alphaHi.start === alphaNode.start && alphaHi.end === alphaNode.end && alphaHi.text === "alpha" && alphaHi.preTextLength === catalogText.length, alphaHi);
    check("variables row selected for text", (await varRowSelected(alphaPath)) === "true");
    check("variables table lists every XML node", (await page.locator("#st-variables tbody tr").count()) === 29);
    check("variables container display values", (await varCell("$/catalog", 2)) === "{2 children, 3 attributes}" && (await varCell("$", 2)) === "[3 children]" && (await varCell("$/catalog/@version", 2)) === "2",
      [await varCell("$/catalog", 2), await varCell("$", 2), await varCell("$/catalog/@version", 2)]);

    // --- select element via API, ancestors expand ---
    check("selectNode element succeeds", (await selectNode("$/catalog/x:item[1]")).ok === true);
    check("element inspector fields", (await text("#st-name")) === "x:item" && (await text("#st-type")) === "element" && (await text("#st-value")) === "", [await text("#st-name"), await text("#st-type"), await text("#st-value")]);
    const itemMeta = await metaLines();
    check("element metadata lines", itemMeta.includes("children: 3") && itemMeta.includes("attributes: 2") && itemMeta.includes("name: x:item") && itemMeta.includes("local name: item") && itemMeta.includes("prefix: x") && itemMeta.includes("namespace: urn:example:ext"), itemMeta);
    const itemNode = core.getNode(catalogParsed.root, "$/catalog/x:item[1]");
    const itemHi = await highlight();
    check("element highlight covers whole element", itemHi && itemHi.start === itemNode.start && itemHi.end === itemNode.end && itemHi.text === itemNode.raw, { start: itemHi && itemHi.start, end: itemHi && itemHi.end });
    check("collapsed sibling subtree hidden after deep select", (await rowInfo("$/catalog/x:item[2]/name")) === null);

    // --- namespace declaration attribute inspector ---
    await selectNode("$/catalog/@xmlns:x");
    const nxMeta = await metaLines();
    check("namespace declaration attribute metadata", (await text("#st-name")) === "@xmlns:x" && (await text("#st-type")) === "attribute" && (await text("#st-value")) === "urn:example:ext" &&
      nxMeta.includes("name: xmlns:x") && nxMeta.includes("local name: x") && nxMeta.includes("prefix: xmlns") && nxMeta.includes("namespace: http://www.w3.org/2000/xmlns/") && nxMeta.includes("namespace declaration: yes") && nxMeta.includes("characters: 15"), nxMeta);
    const nxNode = core.getNode(catalogParsed.root, "$/catalog/@xmlns:x");
    const nxHi = await highlight();
    check("attribute highlight covers whole token", nxHi && nxHi.start === nxNode.start && nxHi.end === nxNode.end && nxHi.text === 'xmlns:x="urn:example:ext"', nxHi);
    await selectNode("$/catalog/@version");
    const verMeta = await metaLines();
    check("plain attribute metadata", verMeta.includes("namespace declaration: no") && verMeta.includes("namespace: (none)") && verMeta.includes("prefix: (none)") && verMeta.includes("characters: 1"), verMeta);

    // --- selectAtOffset in attribute value, text, tags ---
    const offAttr = await page.evaluate((o) => window.structuredStudio.selectAtOffset(o), catalogText.indexOf("A-1") + 1);
    check("offset inside attribute selects attribute", offAttr.ok === true && offAttr.path === "$/catalog/x:item[1]/@id" && (await state()).selected === "$/catalog/x:item[1]/@id", offAttr);
    const offText = await page.evaluate((o) => window.structuredStudio.selectAtOffset(o), catalogText.indexOf("Gadget") + 2);
    check("offset inside text selects text node", offText.ok === true && offText.path === "$/catalog/x:item[2]/name/text()", offText);
    const offTag = await page.evaluate((o) => window.structuredStudio.selectAtOffset(o), catalogText.indexOf("<catalog"));
    check("offset at element start selects element", offTag.ok === true && offTag.path === "$/catalog", offTag);
    const offDecl = await page.evaluate(() => window.structuredStudio.selectAtOffset(0));
    check("offset at declaration selects declaration", offDecl.ok === true && offDecl.path === "$/declaration()", offDecl);
    const offNone = await page.evaluate((o) => window.structuredStudio.selectAtOffset(o), catalogText.length + 5);
    check("offset outside document fails", offNone.ok === false, offNone);

    // --- mixed content via loadText ---
    const mixedText = fixtureText["mixed.xml"];
    const mixedParsed = core.parseXml(mixedText);
    const mixedLoad = await page.evaluate((t) => window.structuredStudio.loadText(t), mixedText);
    check("mixed XML loads", mixedLoad.ok === true && (await state()).format === "xml" && (await state()).nodeCount === 11 && (await state()).selected === null, mixedLoad);
    await selectNode("$/doc/cdata()");
    const cdataMeta = await metaLines();
    check("cdata inspector", (await text("#st-type")) === "cdata" && (await text("#st-value")) === "<not & markup>" && cdataMeta.includes("characters: 14"), cdataMeta);
    const cdataHi = await highlight();
    check("cdata highlight includes markers", cdataHi && cdataHi.text === "<![CDATA[<not & markup>]]>", cdataHi);
    await selectNode("$/doc/processing-instruction()");
    const piMeta = await metaLines();
    check("PI inspector", (await text("#st-name")) === "?pi" && (await text("#st-type")) === "processing-instruction" && (await text("#st-value")) === "data" && piMeta.includes("target: pi") && piMeta.includes("characters: 4"), piMeta);
    await selectNode("$/doc/comment()");
    check("comment inspector", (await text("#st-type")) === "comment" && (await text("#st-value")) === " note " && (await metaLines()).includes("characters: 6"), await metaLines());
    await selectNode("$/doc/text()[2]");
    check("mixed text node value and highlight", (await text("#st-value")) === " and " && (await highlight()).text === " and ", await highlight());
    check("selectNode unknown path rejected", (await selectNode("$/doc/nope")).ok === false && (await state()).selected === "$/doc/text()[2]");

    // --- namespaces fixture ---
    const nsLoad = await page.evaluate((t) => window.structuredStudio.loadText(t), fixtureText["namespaces.xml"]);
    check("namespaces fixture loads", nsLoad.ok === true && (await state()).nodeCount === 15, nsLoad);
    await selectNode("$/root/child/q:deep/leaf");
    const leafMeta = await metaLines();
    check("leaf namespace metadata", leafMeta.includes("local name: leaf") && leafMeta.includes("prefix: (none)") && leafMeta.includes("namespace: urn:inner"), leafMeta);
    await selectNode("$/root/child/@a");
    check("unprefixed attr has no namespace", (await metaLines()).includes("namespace: (none)") && (await metaLines()).includes("namespace declaration: no"), await metaLines());
    await selectNode("$/root/child/@p:b");
    check("prefixed attr namespace", (await metaLines()).includes("prefix: p") && (await metaLines()).includes("namespace: urn:p"), await metaLines());
    await selectNode("$/root/child/q:deep/@xmlns");
    check("undeclared default namespace attribute", (await text("#st-value")) === "" && (await metaLines()).includes("namespace declaration: yes") && (await metaLines()).includes("namespace: http://www.w3.org/2000/xmlns/"), await metaLines());

    // --- variables filters on catalog ---
    const catReload = await page.evaluate((t) => window.structuredStudio.loadText(t), catalogText);
    check("catalog reloaded for filters", catReload.ok === true);
    await page.evaluate(() => window.structuredStudio.filterVariables("", "attribute"));
    const attrVisible = await visibleVarPaths();
    check("attribute type filter yields 9 rows", attrVisible.length === 9 && attrVisible.includes("$/catalog/x:item[1]/@x:rank") && !attrVisible.includes("$/catalog/x:item[1]/name"), attrVisible);
    await page.evaluate(() => window.structuredStudio.filterVariables("name", "all"));
    const nameVisible = await visibleVarPaths();
    check("path filter yields 4 name rows", nameVisible.length === 4 && nameVisible.includes("$/catalog/x:item[2]/name/text()") && !nameVisible.includes("$/catalog"), nameVisible);
    await page.evaluate(() => window.structuredStudio.filterVariables("name", "text"));
    const nameTextVisible = await visibleVarPaths();
    check("combined filter yields 2 text rows", nameTextVisible.length === 2 && eqJs(nameTextVisible, ["$/catalog/x:item[1]/name/text()", "$/catalog/x:item[2]/name/text()"]), nameTextVisible);
    await page.evaluate(() => window.structuredStudio.filterVariables("", "all"));
    check("cleared filters restore 29 rows", (await visibleVarPaths()).length === 29);

    // --- tree find ---
    const tagMatches = await page.evaluate(() => window.structuredStudio.treeFind("tag"));
    check("treeFind tag returns 3 matches", Array.isArray(tagMatches) && eqJs(tagMatches, ["$/catalog/x:item[1]/tags", "$/catalog/x:item[1]/tags/tag[1]", "$/catalog/x:item[1]/tags/tag[2]"]), tagMatches);
    check("tree find status", (await text("#st-tree-find-status")) === "3 matches", await text("#st-tree-find-status"));
    check("matched rows marked and ancestors expanded", (await rowInfo("$/catalog/x:item[1]/tags/tag[1]")).match === "true" && (await rowInfo("$/catalog/x:item[1]/tags/tag[2]")).match === "true" && (await rowInfo("$/catalog/x:item[1]/name")).match === null, await rowInfo("$/catalog/x:item[1]/tags/tag[1]"));
    await page.fill("#st-tree-find", "Gadget");
    await page.waitForFunction(() => document.querySelector("#st-tree-find-status")?.textContent === "1 matches" || document.querySelector("#st-tree-find-status")?.textContent === "1 match", null, { timeout: 5000 });
    check("value find marks text row", (await rowInfo("$/catalog/x:item[2]/name/text()")).match === "true", await rowInfo("$/catalog/x:item[2]/name/text()"));
    await page.fill("#st-tree-find", "zzz");
    await page.waitForFunction(() => document.querySelector("#st-tree-find-status")?.textContent === "No matches", null, { timeout: 5000 });
    check("no matches clears marks", (await rowInfo("$/catalog/x:item[2]/name/text()")).match === null);
    await page.fill("#st-tree-find", "");
    await page.waitForFunction(() => document.querySelector("#st-tree-find-status")?.textContent === "No filter", null, { timeout: 5000 });

    // --- failed XML load keeps the previous document ---
    await selectNode("$/catalog/@version");
    const prevSource = await text("#st-source");
    const badXml = await page.evaluate(() => window.structuredStudio.loadText("<a><b></a>"));
    check("malformed XML rejected with position", badXml.ok === false && badXml.error.offset === 8 && badXml.error.line === 1 && badXml.error.column === 9, badXml);
    check("error line shows position", /^line 1, column 9: .+/.test(await text("#st-error")), await text("#st-error"));
    check("previous XML document kept", (await text("#st-source")) === prevSource && (await state()).selected === "$/catalog/@version" && (await state()).format === "xml" && (await rowInfo("$/catalog/@version")) !== null);
    check("status says previous document unchanged", (await text("#st-status")) === "Load failed; the previous document is unchanged.", await text("#st-status"));
    await page.locator("#st-file").setInputFiles({ name: "two-roots.xml", mimeType: "application/xml", buffer: fixtureBytes["two-roots.xml"] });
    await page.waitForFunction(() => document.querySelector("#st-error")?.textContent.startsWith("line 1, column 5:"), null, { timeout: 10000 });
    check("failed file load keeps the previous document", (await text("#st-source")) === prevSource && /^line 1, column 5:/.test(await text("#st-error")), await text("#st-error"));

    // --- explicit format select and API override ---
    await page.selectOption("#st-format", "json");
    await page.fill("#st-input", "<ok>yes</ok>");
    await page.locator("#st-load-text").click();
    await page.waitForFunction(() => document.querySelector("#st-error")?.textContent.startsWith("line 1, column 1:"), null, { timeout: 10000 });
    check("forced JSON rejects XML text", /^line 1, column 1:/.test(await text("#st-error")) && (await text("#st-source")) === prevSource, await text("#st-error"));
    await page.selectOption("#st-format", "auto");
    await page.locator("#st-load-text").click();
    await waitLoaded(3);
    check("auto reload after forced JSON parses the XML text", (await state()).format === "xml" && (await state()).rootKind === "document" && (await rowInfo("$/ok")) !== null && (await text("#st-error")) === "", { format: (await state()).format, error: await text("#st-error") });
    await page.selectOption("#st-format", "xml");
    const override = await page.evaluate(() => window.structuredStudio.loadText('{"a":1}', { format: "json" }));
    check("explicit API format overrides the select", override.ok === true && (await state()).format === "json" && (await state()).nodeCount === 2, override);
    await page.selectOption("#st-format", "auto");

    // --- JSON still works after XML ---
    await page.locator("#st-file").setInputFiles({ name: "nested.json", mimeType: "application/json", buffer: await read("scripts/fixtures/structured/nested.json") });
    await waitLoaded(20);
    s = await state();
    check("JSON loads after XML with auto detection", s.format === "json" && s.rootKind === "object" && s.nodeCount === 20, { format: s.format, rootKind: s.rootKind, nodeCount: s.nodeCount });
    check("JSON tree count text unchanged", (await rowInfo("$")).countText === "3 keys", await rowInfo("$"));
    await selectNode("$.order.id");
    check("JSON selection still works", (await inputValue("#st-path")) === "$.order.id" && (await text("#st-name")) === "id" && (await text("#st-meta")).includes("lexeme: 1042"), await text("#st-meta"));

    // --- XML via file input again (bom + crlf) ---
    const bomLoad = await page.evaluate((t) => window.structuredStudio.loadText(t), fixtureText["bom.xml"]);
    check("BOM XML text loads with hadBom", bomLoad.ok === true && (await state()).hadBom === true && (await state()).format === "xml" && (await state()).nodeCount === 4, bomLoad);
    await selectNode("$/r/text()");
    check("BOM XML selection after BOM offset", (await text("#st-value")) === "hi" && (await highlight()).start === fixtureText["bom.xml"].indexOf("hi"), await highlight());
    const crlfLoad = await page.evaluate((t) => window.structuredStudio.loadText(t), fixtureText["crlf.xml"]);
    check("CRLF XML loads and source keeps CRLF", crlfLoad.ok === true && (await text("#st-source")) === fixtureText["crlf.xml"] && (await text("#st-source")).includes("\r\n"), crlfLoad);
    const crlfParser = core.parseXml(fixtureText["crlf.xml"]);
    const crlfTextNode = core.getNode(crlfParser.root, "$/r/text()");
    await selectNode("$/r/text()");
    const crlfHi = await highlight();
    check("CRLF highlight offsets exact", crlfHi && crlfHi.start === crlfTextNode.start && crlfHi.end === crlfTextNode.end && crlfHi.text === crlfTextNode.raw, crlfHi);
    check("CRLF value normalized in inspector", (await text("#st-value")) === "\n  hello\n  world\n", await text("#st-value"));

    // --- inert markup text ---
    const xss = await page.evaluate(() => window.structuredStudio.loadText('<r a="&lt;img src=x onerror=window.pwned=1&gt;">&lt;script&gt;x&lt;/script&gt;</r>'));
    check("markup-bearing text loads as XML", xss.ok === true && (await state()).format === "xml", xss);
    const pwned = await page.evaluate(() => ({ pwned: window.pwned === undefined ? null : window.pwned, injected: document.querySelectorAll("#st-tree img, #st-tree script, #st-variables img, #st-variables script, #st-inspector img, #st-inspector script").length }));
    check("XML values are inert", pwned.pwned === null && pwned.injected === 0, pwned);
    await selectNode("$/r/text()");
    check("decoded text shown literally", (await text("#st-value")) === "<script>x</script>", await text("#st-value"));

    check("no page errors", errors.length === 0, errors);
    return result;
  } finally {
    await browser.close();
  }
}

function eqJs(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

if (!opt.browser) {
  skip("STX-BRW-01", "Chromium page behavior", "browser battery not run (--browser omitted)");
  skip("STX-BRW-02", "Firefox page behavior", "browser battery not run (--browser omitted)");
} else {
  let playwright = null;
  try {
    const modulePath = opt["playwright-module"];
    assert(modulePath, "--playwright-module is required with --browser");
    playwright = await import(pathToFileURL(path.resolve(modulePath)).href);
  } catch (e) {
    skip("STX-BRW-01", "Chromium page behavior", `Playwright unavailable: ${e.message}`);
    skip("STX-BRW-02", "Firefox page behavior", `Playwright unavailable: ${e.message}`);
  }
  if (playwright && core) {
    await withServer(async (base) => {
      for (const [id, engine] of [["STX-BRW-01", "chromium"], ["STX-BRW-02", "firefox"]]) {
        await run(id, `${engine} page behavior: XML load, tree, inspector, source, variables`, async () => {
          const r = await browserEngine(engine, playwright, base);
          assert(r.assertions.every((a) => a.ok), "assertion failed");
          return r;
        });
      }
    });
  } else if (playwright && !core) {
    skip("STX-BRW-01", "Chromium page behavior", "structured-core.js is not importable: " + coreError);
    skip("STX-BRW-02", "Firefox page behavior", "structured-core.js is not importable: " + coreError);
  }
}

// ---------- JSON regression ----------
await run("STX-REG-01", "JSON battery passes at this head (documented ST-UI-01 static-scan amendment only)", async () => {
  const target = path.join(out, "reg-json");
  await rm(target, { recursive: true, force: true });
  const args = [path.join(root, "scripts/check-structured.mjs"), target];
  if (opt.browser) args.push("--browser", "--playwright-module", path.resolve(opt["playwright-module"]));
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 900000 });
  let rep;
  try { rep = JSON.parse(await readFile(path.join(target, "structured-report.json"), "utf8")); }
  catch { throw Error(`JSON battery produced no report (exit ${r.status}): ${(r.stderr || "").slice(-500)}`); }
  const counts = { total: rep.summary.total, pass: rep.summary.pass, fail: rep.summary.fail, unrun: rep.summary.unrun };
  assert(r.status === 0 && counts.fail === 0, `JSON battery failed: ${JSON.stringify(counts)}`);
  assert(counts.total === 14 && counts.pass === (opt.browser ? 14 : 12) && counts.unrun === (opt.browser ? 0 : 2), `JSON battery counts unexpected: ${JSON.stringify(counts)}`);
  return { counts, reportSha256: sha(await readFile(path.join(target, "structured-report.json"))) };
});

// ---------- report ----------
const counts = { pass: 0, fail: 0, unrun: 0 };
for (const c of report.checks) counts[c.status] = (counts[c.status] || 0) + 1;
report.summary = { total: report.checks.length, ...counts };
const reportPath = path.join(out, "structured-xml-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
console.error(`\n${counts.pass} pass / ${counts.fail} fail / ${counts.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(Buffer.from(body))}`);
process.exit(counts.fail === 0 ? 0 : 1);
