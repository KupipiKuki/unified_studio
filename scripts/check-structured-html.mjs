#!/usr/bin/env node
// Independent battery for Structured Studio HTML inspection (US-007 increment 3).
// Authored by the Architect; the workbench is the coder's. Browser rows run
// only with --browser and a local Playwright module, and every row that cannot
// run is recorded unrun rather than inferred.
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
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
const usage = "node scripts/check-structured-html.mjs <absolute-external-evidence-dir> [--browser --playwright-module <path>] [--expect-head <sha>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out ||
    out === root || out.startsWith(root + path.sep)) {
  console.error(usage);
  process.exit(2);
}
await mkdir(out, { recursive: true });

const BASE = "be22e3ec3e3e25d118a72f966bd3a31eb7458bee";
const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));
const fixtureNames = [
  "page.html", "mixed.html", "entities-attrs.html", "case.html", "void-self.html", "fragment.html", "crlf.html", "bom.html",
  "mismatched.html", "unclosed.html", "dup-attr.html", "html-dup-attr.html", "unquoted-bad.html", "missing-value.html",
  "unterminated-attr.html", "unterminated-comment.html", "two-roots.html", "text-outside.html", "empty.html",
  "script-unclosed.html", "bad-numeric-ref.html", "doctype-subset.html", "doctype-after.html", "pi.html", "bad-control.html",
  "lt-in-content.html", "unexpected-bang.html", "stray-end.html",
];
const fixtureBytes = {};
const fixtureText = {};
for (const name of fixtureNames) {
  try {
    fixtureBytes[name] = await read(`scripts/fixtures/structured-html/${name}`);
    fixtureText[name] = fixtureBytes[name].toString("utf8");
  } catch { fixtureBytes[name] = null; fixtureText[name] = null; }
}

const report = {
  kind: "Structured Studio HTML inspection independent verification battery",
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
  for (const name of ["parseJson", "parseXml", "parseHtml", "parseDocument", "detectFormat", "flattenNodes", "findMatches", "getNode", "lineColumn", "numberInfo", "decodeUtf8"]) {
    assert(typeof core[name] === "function", `structured-core.js must export ${name}`);
  }
  return core;
}
const parseFixture = (name) => {
  requireCore();
  assert(fixtureText[name] != null, `fixture missing: ${name}`);
  const r = core.parseHtml(fixtureText[name]);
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
await run("STH-SELF-01", "Battery self-check: tracked, clean tree, hashes, rollback scope", async () => {
  assert(!report.candidate.error, `candidate identity error: ${report.candidate.error}`);
  const tracked = git(["ls-files", "--error-unmatch", "scripts/check-structured-html.mjs"]);
  assert(tracked === "scripts/check-structured-html.mjs", "scripts/check-structured-html.mjs is not tracked");
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean:\n${status}`);
  for (const name of fixtureNames) {
    assert(fixtureBytes[name] != null, `fixture missing: ${name}`);
    report.fixtures[name] = sha(fixtureBytes[name]);
  }
  const files = {};
  for (const p of ["workbenches/structured/structured-core.js", "workbenches/structured/structured-ui.js",
    "workbenches/structured/index.html", "scripts/check-structured.mjs", "scripts/check-structured-xml.mjs",
    "scripts/check-structured-html.mjs"]) {
    files[p] = sha(await read(p));
  }
  const allowed = new Set([
    "scripts/check-structured-html.mjs", "scripts/check-structured-xml.mjs", "scripts/check-structured-launcher.mjs",
    "workbenches/structured/structured-core.js", "workbenches/structured/structured-ui.js", "workbenches/structured/index.html",
    "launcher/main.ts", "launcher/app.js", "launcher/index.html", "scripts/package-mg3.mjs", "README.md", "scripts/check-csv-launcher.mjs", "opencode.json", "scripts/check-structured-editing.mjs", "scripts/check-csv-transfers.mjs", "scripts/check-structured-transfers.mjs", "scripts/check-structured-tree-edit.mjs", "scripts/check-release-0.2.0.mjs", "scripts/check-release-0.3.0.mjs", "scripts/check-csv-last-workspace.mjs", "scripts/check-structured-xml-tree-edit.mjs", "scripts/check-structured-html-tree-edit.mjs", "scripts/check-structured-serializers.mjs", "scripts/check-structured-json-schema.mjs", "scripts/check-structured-xml-schema.mjs", "scripts/check-csv-schema-validation.mjs", "workbenches/csv/csv-core.js", "workbenches/csv/csv-ui.js", "workbenches/csv/index.html", "adapters/csv/workbench-derivation.json", "docs/handoffs/csv-schema-validation.md", "VERSION", "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs", "model/README.md", "scripts/check-release-0.4.0.mjs", "scripts/release-rehearse-0.4.0.mjs", "scripts/check-release-0.4.1.mjs", "scripts/release-rehearse-0.4.1.mjs", "LICENSE", "NOTICE", "launcher/transfer.ts", "contracts/v1/index.ts",
  ]);
  const changed = git(["diff", "--name-only", `${BASE}..HEAD`]).split(/\r?\n/).filter(Boolean);
  const outside = changed.filter((p) => !allowed.has(p) && !p.startsWith("docs/") &&
    !p.startsWith("scripts/fixtures/structured-html/") && !p.startsWith("adapters/structured/"));
  assert(outside.length === 0, `paths outside the authorized set since ${BASE}: ${JSON.stringify(outside)}`);
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, files, fixtures: report.fixtures, changedPaths: changed.length };
});

// ---------- dispatch ----------
await run("STH-DISPATCH-01", "Format detection and parseDocument dispatch for HTML", async () => {
  const c = requireCore();
  const detect = [
    ['<!DOCTYPE html><html></html>', "html"],
    ['<!doctype HTML><html></html>', "html"],
    ['  \n\t<!DOCTYPE   html >', "html"],
    ['\uFEFF<!DOCTYPE html>', "html"],
    ['<!-- x --><!DOCTYPE html><html></html>', "xml"],
    ['<?xml version="1.0"?><r/>', "xml"],
    ['<html><body>x</body></html>', "xml"],
    ['<div class=main>x</div>', "xml"],
    ['<!DOCTYPE note SYSTEM "x"><r/>', "xml"],
    ["<!doctypehtml><div/>", "xml"],
    ["<!doctype\thtml><div/>", "html"],
    ['{"a":1}', "json"], ['  42  ', "json"], ["", "json"], ['\uFEFF{"a":1}', "json"],
  ];
  for (const [text, expected] of detect) {
    assert(c.detectFormat(text) === expected, `detectFormat(${JSON.stringify(text)}) = ${c.detectFormat(text)} != ${expected}`);
  }
  const html = c.parseDocument('<!DOCTYPE html><html></html>');
  assert(html.ok && html.format === "html" && html.root.kind === "document" && html.nodeCount === 3, `auto HTML ${JSON.stringify(html).slice(0, 160)}`);
  assert(c.parseDocument('<?xml version="1.0"?><r/>').format === "xml", "auto XML still xml");
  assert(c.parseDocument('{"a":1}').format === "json", "auto JSON still json");
  const fragment = fixtureText["fragment.html"];
  const autoFrag = c.parseDocument(fragment);
  assert(autoFrag.ok === false && autoFrag.format === "xml", `fragment auto should attempt xml and fail: ${JSON.stringify(autoFrag).slice(0, 140)}`);
  const forcedHtml = c.parseDocument(fragment, "html");
  assert(forcedHtml.ok && forcedHtml.format === "html" && forcedHtml.nodeCount === 4, `fragment explicit html ${JSON.stringify(forcedHtml).slice(0, 140)}`);
  const forcedXml = c.parseDocument(fragment, "xml");
  assert(forcedXml.ok === false && forcedXml.format === "xml", "fragment explicit xml fails");
  const forcedJson = c.parseDocument(fragment, "json");
  assert(forcedJson.ok === false && forcedJson.format === "json", "fragment explicit json fails");
  const piAsHtml = c.parseDocument('<?xml version="1.0"?><r/>', "html");
  assert(piAsHtml.ok === false && piAsHtml.format === "html" && piAsHtml.error.offset === 0, `processing instruction rejected in HTML: ${JSON.stringify(piAsHtml).slice(0, 140)}`);
  const autoHtmlFail = c.parseDocument("<!DOCTYPE html><div>");
  assert(autoHtmlFail.ok === false && autoHtmlFail.format === "html" && typeof autoHtmlFail.error.offset === "number", "auto HTML failure keeps format html");
  const badFormat = c.parseDocument("<r/>", "yaml");
  assert(badFormat.ok === false && badFormat.error && badFormat.error.offset === 0 && badFormat.error.line === 1 && badFormat.error.column === 1 && !("format" in badFormat), `invalid format ${JSON.stringify(badFormat)}`);
  const plain = c.parseHtml("<!DOCTYPE html><html></html>");
  assert(plain.ok && plain.nodeCount === 3 && !("format" in plain), "parseHtml result has no format field");
  return { detectCases: detect.length };
});

// ---------- page.html: node model ----------
await run("STH-PARSE-01", "Page parse: node model, doctype, comment, void/boolean/unquoted attrs, spans", async () => {
  const c = requireCore();
  const text = fixtureText["page.html"];
  const r = parseFixture("page.html");
  assert(r.nodeCount === 37, `nodeCount ${r.nodeCount}`);
  assert(r.hadBom === false, "hadBom should be false");
  const doc = r.root;
  assert(doc.kind === "document" && doc.path === "$" && doc.name === "(document)" && doc.key === null && doc.value === null, "document base fields");
  assert(doc.start === 0 && doc.end === text.length && doc.line === 1 && doc.column === 1 && doc.childCount === 3, `document span/count ${doc.start}..${doc.end}/${doc.childCount}`);
  assert(eq(doc.children.map((n) => n.kind), ["doctype", "comment", "element"]), `document children kinds`);
  const dt = c.getNode(doc, "$/doctype()");
  assert(dt && dt.kind === "doctype" && dt.name === "#doctype" && dt.value === "html" && dt.raw === "<!DOCTYPE html>", `doctype ${JSON.stringify(dt && [dt.value, dt.raw])}`);
  assert(dt.start === 0 && dt.end === 15 && dt.line === 1 && dt.column === 1, `doctype span ${dt.start}..${dt.end}`);
  const cm = c.getNode(doc, "$/comment()");
  assert(cm && cm.kind === "comment" && cm.value === " sample page " && cm.raw === "<!-- sample page -->", `comment ${JSON.stringify(cm && [cm.value, cm.raw])}`);
  assert(cm.start === text.indexOf("<!-- sample") && cm.end === cm.start + 20 && cm.line === 2 && cm.column === 1, `comment span ${cm.start}..${cm.end}`);
  const html = c.getNode(doc, "$/html");
  assert(html && html.kind === "element" && html.name === "html" && html.key === "html" && html.prefix === null && html.localName === "html" && html.namespaceUri === null && html.value === null, "html element fields");
  assert(html.start === text.indexOf("<html") && html.end === text.indexOf("</html>") + 7 && html.line === 3 && html.column === 1, `html span ${html.start}..${html.end}`);
  assert(html.childCount === 2 && html.attributes.length === 1 && eq(html.children.map((n) => n.path), ["$/html/head", "$/html/body"]), "html children");
  const lang = c.getNode(doc, "$/html/@lang");
  assert(lang.kind === "attribute" && lang.name === "@lang" && lang.key === "lang" && lang.value === "en" && lang.prefix === null && lang.localName === "lang" && lang.namespaceUri === null && lang.isNamespaceDeclaration === false, "lang attr");
  const head = c.getNode(doc, "$/html/head"), body = c.getNode(doc, "$/html/body");
  assert(eq(head.children.map((n) => n.path), ["$/html/head/meta", "$/html/head/link", "$/html/head/title"]), "head children");
  assert(c.getNode(doc, "$/html/head/meta").childCount === 0 && c.getNode(doc, "$/html/head/meta/@charset").value === "utf-8", "meta");
  assert(c.getNode(doc, "$/html/head/link/@rel").value === "stylesheet" && c.getNode(doc, "$/html/head/link/@href").value === "style.css", "link attrs");
  const titleText = c.getNode(doc, "$/html/head/title/text()");
  assert(titleText && titleText.kind === "text" && titleText.value === "Demo & Test" && titleText.raw === "Demo &amp; Test", `title text ${JSON.stringify(titleText && [titleText.value, titleText.raw])}`);
  assert(eq(body.children.map((n) => n.path), ["$/html/body/h1", "$/html/body/p", "$/html/body/ul", "$/html/body/img", "$/html/body/input"]), "body children paths");
  assert(eq(body.attributes.map((a) => a.path), ["$/html/body/@class", "$/html/body/@data-id"]), "body attrs order");
  const cls = c.getNode(doc, "$/html/body/@class");
  const cStart = text.indexOf("class=main");
  assert(cls.name === "@class" && cls.key === "class" && cls.value === "main" && cls.start === cStart && cls.end === cStart + 10 && cls.raw === "class=main", "unquoted class attr span");
  assert(cls.keyStart === cStart && cls.keyEnd === cStart + 5 && cls.valueStart === cStart + 6 && cls.valueEnd === cStart + 10, "class attr key/value spans");
  const did = c.getNode(doc, "$/html/body/@data-id");
  const dStart = text.indexOf('data-id="42"');
  assert(did.value === "42" && did.start === dStart && did.end === dStart + 12 && did.raw === 'data-id="42"' && did.keyStart === dStart && did.keyEnd === dStart + 7 && did.valueStart === dStart + 8 && did.valueEnd === dStart + 12, "quoted data-id attr spans");
  assert(c.getNode(doc, "$/html/body/h1/@id").value === "title" && c.getNode(doc, "$/html/body/h1/text()").value === "Hello", "h1");
  const p = c.getNode(doc, "$/html/body/p");
  assert(eq(p.children.map((n) => n.path), ["$/html/body/p/text()[1]", "$/html/body/p/b", "$/html/body/p/text()[2]"]), "p children paths");
  assert(p.childCount === 3 && c.getNode(doc, "$/html/body/p/text()[1]").value === "First " && c.getNode(doc, "$/html/body/p/b/text()").value === "bold" && c.getNode(doc, "$/html/body/p/text()[2]").value === " line.", "p mixed content");
  const ul = c.getNode(doc, "$/html/body/ul");
  assert(eq(ul.children.map((n) => n.path), ["$/html/body/ul/li[1]", "$/html/body/ul/li[2]", "$/html/body/ul/li[3]"]), "li paths");
  assert(eq(ul.children.map((li) => c.getNode(doc, li.path + "/text()").value), ["one", "two", "three"]), "li texts");
  const img = c.getNode(doc, "$/html/body/img");
  assert(img.childCount === 0 && eq(img.attributes.map((a) => a.path), ["$/html/body/img/@src", "$/html/body/img/@alt"]), "img void attrs");
  assert(img.start === text.indexOf("<img") && img.end === text.indexOf("<img") + '<img src="a.png" alt="pic">'.length, "img span");
  const input = c.getNode(doc, "$/html/body/input");
  assert(input.childCount === 0 && input.attributes.length === 2 && c.getNode(doc, "$/html/body/input/@type").value === "checkbox", "input attrs");
  const dis = c.getNode(doc, "$/html/body/input/@disabled");
  const disStart = text.indexOf("disabled>");
  assert(dis && dis.kind === "attribute" && dis.name === "@disabled" && dis.key === "disabled" && dis.value === "" && dis.raw === "disabled", `boolean attr ${JSON.stringify(dis && [dis.name, dis.value, dis.raw])}`);
  assert(dis.start === disStart && dis.end === disStart + 8 && dis.keyStart === disStart && dis.keyEnd === disStart + 8 && dis.valueStart === disStart + 8 && dis.valueEnd === disStart + 8, "boolean attr spans");
  for (const node of preorder(doc)) {
    assert(node.raw === text.slice(node.start, node.end), `raw mismatch at ${node.path}`);
    const lc = c.lineColumn(text, node.start);
    assert(node.line === lc.line && node.column === lc.column, `line/column mismatch at ${node.path}`);
  }
  const expectedPaths = [
    "$", "$/doctype()", "$/comment()", "$/html", "$/html/@lang", "$/html/head", "$/html/head/meta", "$/html/head/meta/@charset",
    "$/html/head/link", "$/html/head/link/@rel", "$/html/head/link/@href", "$/html/head/title", "$/html/head/title/text()",
    "$/html/body", "$/html/body/@class", "$/html/body/@data-id", "$/html/body/h1", "$/html/body/h1/@id", "$/html/body/h1/text()",
    "$/html/body/p", "$/html/body/p/text()[1]", "$/html/body/p/b", "$/html/body/p/b/text()", "$/html/body/p/text()[2]",
    "$/html/body/ul", "$/html/body/ul/li[1]", "$/html/body/ul/li[1]/text()", "$/html/body/ul/li[2]", "$/html/body/ul/li[2]/text()",
    "$/html/body/ul/li[3]", "$/html/body/ul/li[3]/text()", "$/html/body/img", "$/html/body/img/@src", "$/html/body/img/@alt",
    "$/html/body/input", "$/html/body/input/@type", "$/html/body/input/@disabled",
  ];
  assert(eq(pathsOf(doc), expectedPaths), `page paths ${JSON.stringify(pathsOf(doc))}`);
  return { nodeCount: r.nodeCount };
});

await run("STH-CASE-01", "Case normalization for tags and attributes with case-insensitive closing", async () => {
  const c = requireCore();
  const text = fixtureText["case.html"];
  const r = parseFixture("case.html");
  assert(r.nodeCount === 10, `nodeCount ${r.nodeCount}`);
  const doc = r.root;
  const expectedPaths = ["$", "$/doctype()", "$/div", "$/div/@class", "$/div/@data-x", "$/div/span[1]", "$/div/span[1]/text()", "$/div/span[2]", "$/div/span[2]/text()", "$/div/br"];
  assert(eq(pathsOf(doc), expectedPaths), `case paths ${JSON.stringify(pathsOf(doc))}`);
  const div = c.getNode(doc, "$/div");
  assert(div.kind === "element" && div.name === "div" && div.key === "div" && div.localName === "div" && div.prefix === null && div.namespaceUri === null, "lowercased div");
  assert(div.raw === '<DIV CLASS="a" Data-X="1"><SPAN>Hi</SPAN><span>By</span><BR></DIV>', `div raw keeps original case: ${JSON.stringify(div.raw)}`);
  assert(div.end === text.length, "div closes at the uppercase end tag");
  const cls = c.getNode(doc, "$/div/@class");
  assert(cls.name === "@class" && cls.key === "class" && cls.localName === "class" && cls.value === "a" && cls.raw === 'CLASS="a"', `class attr ${JSON.stringify([cls.name, cls.raw])}`);
  const dx = c.getNode(doc, "$/div/@data-x");
  assert(dx.name === "@data-x" && dx.key === "data-x" && dx.value === "1" && dx.raw === 'Data-X="1"', `data-x attr ${JSON.stringify([dx.name, dx.raw])}`);
  const s1 = c.getNode(doc, "$/div/span[1]"), s2 = c.getNode(doc, "$/div/span[2]");
  assert(s1.raw === "<SPAN>Hi</SPAN>" && s1.name === "span" && c.getNode(doc, "$/div/span[1]/text()").value === "Hi", "upper span");
  assert(s2.raw === "<span>By</span>" && c.getNode(doc, "$/div/span[2]/text()").value === "By", "lower span");
  const br = c.getNode(doc, "$/div/br");
  assert(br.kind === "element" && br.name === "br" && br.raw === "<BR>" && br.childCount === 0 && br.children.length === 0, "void BR");
  for (const node of preorder(doc)) assert(node.raw === text.slice(node.start, node.end), `raw mismatch at ${node.path}`);
  return { nodeCount: r.nodeCount };
});

await run("STH-ATTR-01", "Entities, unknown references, attribute value forms, line-end normalization", async () => {
  const c = requireCore();
  const text = fixtureText["entities-attrs.html"];
  const r = parseFixture("entities-attrs.html");
  assert(r.nodeCount === 10, `nodeCount ${r.nodeCount}`);
  const doc = r.root;
  const p1 = c.getNode(doc, "$/html/body/p[1]");
  assert(p1, "p[1]");
  const title = c.getNode(doc, "$/html/body/p[1]/@title");
  assert(title.value === "a & b" && title.raw === 'title="a &amp; b"', `title ${JSON.stringify(title.value)}`);
  const dx = c.getNode(doc, "$/html/body/p[1]/@data-x");
  assert(dx.value === "Tom!" && dx.raw === "data-x=Tom&#33;", `unquoted entity attr ${JSON.stringify([dx.value, dx.raw])}`);
  assert(dx.start === text.indexOf("data-x=Tom&#33;") && dx.end === dx.start + 15 && dx.valueStart === dx.start + 7 && dx.valueEnd === dx.end, "unquoted entity attr spans");
  const t1 = c.getNode(doc, "$/html/body/p[1]/text()");
  assert(t1.value === "x < y \u{1F600} &nbsp; &unknown; ", `entities text ${JSON.stringify(t1.value)}`);
  assert(t1.raw === "x &lt; y &#x1F600; &nbsp; &unknown; ", `entities raw ${JSON.stringify(t1.raw)}`);
  const t2 = c.getNode(doc, "$/html/body/p[2]/text()");
  assert(t2.value === "line1\nline2" && t2.raw === "line1\r\nline2", `crlf text ${JSON.stringify([t2.value, t2.raw])}`);
  for (const node of preorder(doc)) assert(node.raw === text.slice(node.start, node.end), `raw mismatch at ${node.path}`);
  // Incomplete references stay literal; character references keep their character.
  const literal = c.parseHtml("<p>&amp &#38 ok</p>");
  assert(literal.ok && c.getNode(literal.root, "$/p/text()").value === "&amp &#38 ok", `incomplete refs literal: ${JSON.stringify(literal.ok ? c.getNode(literal.root, "$/p/text()").value : literal.error)}`);
  const tabbed = c.parseHtml('<p title="x&#9;y">z</p>');
  assert(tabbed.ok && c.getNode(tabbed.root, "$/p/@title").value === "x\ty", `char ref tab preserved: ${JSON.stringify(tabbed.ok && c.getNode(tabbed.root, "$/p/@title").value)}`);
  const crlfAttr = c.parseHtml('<p title="a\r\nb">x</p>');
  assert(crlfAttr.ok && c.getNode(crlfAttr.root, "$/p/@title").value === "a\nb" && c.getNode(crlfAttr.root, "$/p/@title").raw === 'title="a\r\nb"', "attribute line-end normalization");
  const spaced = c.parseHtml("<p title = ' single '>x</p>");
  assert(spaced.ok && c.getNode(spaced.root, "$/p/@title").value === " single ", "spaces around = and single quotes");
  const bracketEnd = c.parseHtml("<p>a]]>b</p>");
  assert(bracketEnd.ok && c.getNode(bracketEnd.root, "$/p/text()").value === "a]]>b", "]]> is ordinary text in HTML");
  return { nodeCount: r.nodeCount };
});

await run("STH-RAW-01", "Raw-text script/style elements, mixed content, HTML comments with --", async () => {
  const c = requireCore();
  const text = fixtureText["mixed.html"];
  const r = parseFixture("mixed.html");
  assert(r.nodeCount === 20, `nodeCount ${r.nodeCount}`);
  const doc = r.root;
  const expectedPaths = [
    "$", "$/doctype()", "$/html", "$/html/body", "$/html/body/comment()", "$/html/body/p[1]", "$/html/body/p[1]/text()[1]",
    "$/html/body/p[1]/comment()", "$/html/body/p[1]/b", "$/html/body/p[1]/b/text()", "$/html/body/p[1]/text()[2]",
    "$/html/body/script", "$/html/body/script/text()", "$/html/body/style", "$/html/body/style/text()",
    "$/html/body/img", "$/html/body/img/@src", "$/html/body/img/@onerror", "$/html/body/p[2]", "$/html/body/p[2]/text()",
  ];
  assert(eq(pathsOf(doc), expectedPaths), `mixed paths ${JSON.stringify(pathsOf(doc))}`);
  const body = c.getNode(doc, "$/html/body");
  assert(eq(body.children.map((n) => n.kind), ["comment", "element", "element", "element", "element", "element"]), `body child kinds`);
  assert(c.getNode(doc, "$/html/body/comment()").value === " a -- b ", "HTML comment may contain --");
  const p1 = c.getNode(doc, "$/html/body/p[1]");
  assert(eq(p1.children.map((n) => n.kind), ["text", "comment", "element", "text"]), "p[1] child kinds");
  assert(eq(p1.children.map((n) => n.value), ["a", "x", null, "d"]), "p[1] child values");
  assert(c.getNode(doc, "$/html/body/p[1]/b/text()").value === "c", "p[1] b text");
  const scriptText = c.getNode(doc, "$/html/body/script/text()");
  const scriptBody = 'if (a < b && c) { s = "</div>"; }';
  assert(scriptText && scriptText.kind === "text" && scriptText.value === scriptBody && scriptText.raw === scriptBody, `script raw text ${JSON.stringify(scriptText && scriptText.value)}`);
  const styleText = c.getNode(doc, "$/html/body/style/text()");
  assert(styleText && styleText.value === '.a > .b { content: "&amp;"; }' && styleText.value.includes("&amp;" ), `style raw text keeps literal entity ${JSON.stringify(styleText && styleText.value)}`);
  assert(c.getNode(doc, "$/html/body/img/@src").value === "x" && c.getNode(doc, "$/html/body/img/@onerror").value === "alert(1)", "img attrs");
  assert(c.getNode(doc, "$/html/body/p[2]/text()").value === "after", "p[2] text");
  for (const node of preorder(doc)) assert(node.raw === text.slice(node.start, node.end), `raw mismatch at ${node.path}`);
  // Case-insensitive raw-text close and empty raw-text body.
  const ci = c.parseHtml("<div><script>x</SCRIPT><b>y</b></div>");
  assert(ci.ok && c.getNode(ci.root, "$/div/script/text()").value === "x" && c.getNode(ci.root, "$/div/b/text()").value === "y", "raw-text close case-insensitive");
  const wsClose = c.parseHtml("<div><style>a{}</STYLE ><p>z</p></div>");
  assert(wsClose.ok && c.getNode(wsClose.root, "$/div/style/text()").value === "a{}" && c.getNode(wsClose.root, "$/div/p/text()").value === "z", "raw-text close whitespace");
  const emptyRaw = c.parseHtml("<div><script></script><p>z</p></div>");
  assert(emptyRaw.ok && c.getNode(emptyRaw.root, "$/div/script").childCount === 0 && c.getNode(emptyRaw.root, "$/div/script/text()") === null, "empty raw-text body has no text node");
  const commentTop = c.parseHtml("<!-- a -- b --><div/>");
  assert(commentTop.ok && c.getNode(commentTop.root, "$/comment()").value === " a -- b ", "top-level HTML comment with --");
  return { nodeCount: r.nodeCount };
});

await run("STH-VOID-01", "Void elements and explicit self-closing non-void elements", async () => {
  const c = requireCore();
  const text = fixtureText["void-self.html"];
  const r = parseFixture("void-self.html");
  assert(r.nodeCount === 15, `nodeCount ${r.nodeCount}`);
  const doc = r.root;
  const expectedPaths = [
    "$", "$/doctype()", "$/body", "$/body/br[1]", "$/body/br[2]", "$/body/img", "$/body/img/@src", "$/body/img/@alt",
    "$/body/hr", "$/body/input", "$/body/input/@disabled", "$/body/div", "$/body/text()", "$/body/span", "$/body/span/text()",
  ];
  assert(eq(pathsOf(doc), expectedPaths), `void paths ${JSON.stringify(pathsOf(doc))}`);
  const get = (p) => { const n = c.getNode(doc, p); assert(n, `missing ${p}`); return n; };
  const body = get("$/body");
  assert(body.kind === "element" && body.name === "body" && body.childCount === 8 && body.children.length === 8, "body child count");
  assert(get("$/body/br[1]").raw === "<br>" && get("$/body/br[2]").raw === "<br/>", "br forms");
  assert(get("$/body/br[1]").childCount === 0 && get("$/body/br[1]").children.length === 0 && get("$/body/br[2]").children.length === 0, "br has no children");
  assert(get("$/body/hr").raw === "<hr/>" && get("$/body/hr").childCount === 0, "hr void");
  assert(get("$/body/img").attributes.length === 2 && get("$/body/img").childCount === 0, "img void");
  assert(get("$/body/input/@disabled").value === "" && get("$/body/input/@disabled").raw === "disabled", "input boolean attr");
  const div = get("$/body/div");
  assert(div.raw === "<div/>" && div.childCount === 0 && div.children.length === 0 && div.end === div.start + 6, "explicit self-closing div");
  assert(get("$/body/text()").value === "tail" && get("$/body/text()").raw === "tail", "text after self-closed element");
  assert(get("$/body/span/text()").value === "end", "span after text");
  for (const node of preorder(doc)) assert(node.raw === text.slice(node.start, node.end), `raw mismatch at ${node.path}`);
  const inline = c.parseHtml("<div><br>x</div>");
  assert(inline.ok && eq(c.getNode(inline.root, "$/div").children.map((n) => n.kind), ["element", "text"]) && c.getNode(inline.root, "$/div/br").childCount === 0, "inline void sibling");
  return { nodeCount: r.nodeCount };
});

await run("STH-PATH-01", "HTML path grammar, indexing, and getNode round trip", async () => {
  const c = requireCore();
  const doc = parseFixture("page.html").root;
  const flat = c.flattenNodes(doc);
  assert(flat.length === 37, `flatten length ${flat.length}`);
  assert(new Set(flat.map((x) => x.path)).size === flat.length, "duplicate paths in flatten");
  for (const rrow of flat) {
    const n = c.getNode(doc, rrow.path);
    assert(n, `getNode failed for ${rrow.path}`);
    assert(n.start === rrow.start && n.end === rrow.end && n.kind === rrow.type && n.name === rrow.name && n.line === rrow.line && n.column === rrow.column, `row/node mismatch at ${rrow.path}`);
  }
  for (const bad of ["$/html/body/ul/li", "$/html/body/ul/li[4]", "$/html/body/ul/li[0]", "$/html/body/p/text()", "$/html/body/p/text()[3]",
    "$/html/body/ul/li[1]/text()[1]", "$/html/body/@nope", "$html", "$/html/body/ul/li[1]/@nope", "$/html/head/title/text()[1]"]) {
    assert(c.getNode(doc, bad) === null, `bad path resolved: ${bad}`);
  }
  assert(c.getNode(doc, "$") === doc, "$ resolves the document");
  const voidDoc = parseFixture("void-self.html").root;
  assert(c.getNode(voidDoc, "$/body/br[1]") !== null && c.getNode(voidDoc, "$/body/br[2]") !== null, "repeated void indexed");
  for (const bad of ["$/body/br[3]", "$/body/img[1]", "$/body/div[1]", "$/body/text()[1]", "$/body/span[1]", "$/body/br"]) {
    assert(c.getNode(voidDoc, bad) === null, `void bad path resolved: ${bad}`);
  }
  const mixed = parseFixture("mixed.html").root;
  assert(c.getNode(mixed, "$/html/body/p") === null, "bare repeated p must not resolve");
  assert(c.getNode(mixed, "$/html/body/script/text()") !== null, "single text child resolves without index");
  return { paths: flat.length };
});

await run("STH-ERR-01", "Fail-closed HTML errors with exact position", async () => {
  const c = requireCore();
  const cases = [
    ["mismatched.html", (t) => t.indexOf("</div>") + 2, 1, 14],
    ["unclosed.html", (t) => t.length, 1, 13],
    ["dup-attr.html", (t) => t.indexOf('ID="2"'), 1, 13],
    ["html-dup-attr.html", (t) => t.indexOf('ID="2"'), 1, 28],
    ["unquoted-bad.html", (t) => t.indexOf('"b'), 1, 13],
    ["missing-value.html", (t) => t.indexOf("=>") + 1, 1, 12],
    ["unterminated-attr.html", (t) => t.length, 1, 15],
    ["unterminated-comment.html", (t) => t.length, 1, 21],
    ["two-roots.html", (t) => t.indexOf("<span/>"), 1, 12],
    ["text-outside.html", (t) => t.indexOf("junk"), 1, 8],
    ["empty.html", () => 0, 1, 1],
    ["script-unclosed.html", (t) => t.length, 1, 24],
    ["bad-numeric-ref.html", (t) => t.indexOf("&"), 1, 4],
    ["doctype-subset.html", (t) => t.indexOf("["), 1, 16],
    ["doctype-after.html", (t) => t.indexOf("<!DOCTYPE"), 1, 14],
    ["pi.html", () => 0, 1, 1],
    ["bad-control.html", (t) => t.indexOf("\u0001"), 1, 5],
    ["lt-in-content.html", (t) => t.indexOf("< b"), 1, 6],
    ["unexpected-bang.html", (t) => t.indexOf("<!foo>"), 1, 6],
    ["stray-end.html", (t) => t.lastIndexOf("</div>"), 1, 12],
  ];
  for (const [name, offsetOf, line, column] of cases) {
    const text = fixtureText[name];
    const res = c.parseHtml(text);
    assert(res.ok === false, `${name}: expected failure, got ok`);
    assert(res.root === undefined, `${name}: a failed parse must not return a tree`);
    const e = res.error;
    assert(e && typeof e.message === "string" && e.message.length > 0, `${name}: missing message`);
    const expected = offsetOf(text);
    assert(e.offset === expected, `${name}: offset ${e.offset} != expected ${expected}`);
    const lc = c.lineColumn(text, expected);
    assert(e.line === lc.line && e.column === lc.column, `${name}: line/column ${e.line}:${e.column} != lineColumn ${lc.line}:${lc.column}`);
    assert(e.line === line && e.column === column, `${name}: position ${e.line}:${e.column} != ${line}:${column}`);
  }
  const inline = [
    ['<div a="1"b="2">x</div>', (t) => t.indexOf('b="2"')],
    ['<div a=b"c>', (t) => t.indexOf('"c')],
    ["<div a= >x</div>", (t) => t.indexOf(">x")],
    ["<div></ span>", (t) => t.indexOf("</") + 2],
    ["<br></br>", (t) => t.indexOf("</br>")],
    ["<p>&#xD800;</p>", (t) => t.indexOf("&")],
    ["<p>&#x110000;</p>", (t) => t.indexOf("&")],
    ["<div/><div/>", (t) => t.indexOf("<div/>", 1)],
    ["<p>x</p", (t) => t.length],
    ["<", () => 0],
    ["<div", (t) => t.length],
    ["<div attr", (t) => t.length],
    ["<div><!-- x", (t) => t.length],
    ["<div><span></span>", (t) => t.length],
    ['<div a="1">x</div></div>', (t) => t.lastIndexOf("</div>")],
    ["<div =x>", (t) => t.indexOf("=x")],
    ["<div a/b>", (t) => t.indexOf("/")],
    ['<div a="1" / >', (t) => t.indexOf("/")],
    ["<div a='1'b='2'></div>", (t) => t.indexOf("b='2'")],
    ["<div><?pi?></div>", (t) => t.indexOf("<?")],
    ["<div><![CDATA[x]]></div>", (t) => t.indexOf("<![" )],
    ["<div><script>x</script>", (t) => t.length],
    ["<div><script>a\u0001b</script></div>", (t) => t.indexOf("\u0001")],
    ["<div><style>a\u0002b</style></div>", (t) => t.indexOf("\u0002")],
  ];
  for (const [text, offsetOf] of inline) {
    const res = c.parseHtml(text);
    assert(res.ok === false && res.root === undefined, `${JSON.stringify(text)}: expected failure`);
    assert(res.error.offset === offsetOf(text), `${JSON.stringify(text)}: offset ${res.error.offset} != ${offsetOf(text)}`);
  }
  return { rejectedFixtures: cases.length, rejectedInline: inline.length };
});

await run("STH-DEEP-01", "Deeply nested HTML elements parse iteratively without overflow", async () => {
  const c = requireCore();
  const depth = 3000;
  const text = "<div>".repeat(depth) + "x" + "</div>".repeat(depth);
  const r = c.parseHtml(text);
  assert(r.ok, `deep HTML parse failed: ${JSON.stringify(r.error)}`);
  assert(r.nodeCount === depth + 2, `deep nodeCount ${r.nodeCount}`);
  const elemPath = "$" + "/div".repeat(depth);
  const textPath = elemPath + "/text()";
  const el = c.getNode(r.root, elemPath);
  assert(el && el.kind === "element" && el.childCount === 1, "deep element lookup");
  const t = c.getNode(r.root, textPath);
  assert(t && t.kind === "text" && t.value === "x", "deep text lookup");
  assert(t.start === depth * 5 && t.end === depth * 5 + 1, `deep text span ${t && t.start}..${t && t.end}`);
  const flat = c.flattenNodes(r.root);
  assert(flat.length === depth + 2 && flat[flat.length - 1].path === textPath && flat[flat.length - 1].depth === depth + 1, "deep flatten");
  const found = c.findMatches(r.root, "x", { target: "value" });
  assert(found.ok && eq(found.matches, [textPath]), `deep find ${JSON.stringify(found.matches && found.matches[0] && found.matches[0].slice(0, 40))}`);
  return { depth, nodeCount: r.nodeCount };
});

await run("STH-FLAT-01", "Flattened HTML rows: preorder, attributes first, depths, child counts", async () => {
  const c = requireCore();
  const r = parseFixture("page.html");
  const flat = c.flattenNodes(r.root);
  const expectedPaths = [
    "$", "$/doctype()", "$/comment()", "$/html", "$/html/@lang", "$/html/head", "$/html/head/meta", "$/html/head/meta/@charset",
    "$/html/head/link", "$/html/head/link/@rel", "$/html/head/link/@href", "$/html/head/title", "$/html/head/title/text()",
    "$/html/body", "$/html/body/@class", "$/html/body/@data-id", "$/html/body/h1", "$/html/body/h1/@id", "$/html/body/h1/text()",
    "$/html/body/p", "$/html/body/p/text()[1]", "$/html/body/p/b", "$/html/body/p/b/text()", "$/html/body/p/text()[2]",
    "$/html/body/ul", "$/html/body/ul/li[1]", "$/html/body/ul/li[1]/text()", "$/html/body/ul/li[2]", "$/html/body/ul/li[2]/text()",
    "$/html/body/ul/li[3]", "$/html/body/ul/li[3]/text()", "$/html/body/img", "$/html/body/img/@src", "$/html/body/img/@alt",
    "$/html/body/input", "$/html/body/input/@type", "$/html/body/input/@disabled",
  ];
  assert(eq(flat.map((x) => x.path), expectedPaths), `page flatten paths ${JSON.stringify(flat.map((x) => x.path))}`);
  const by = Object.fromEntries(flat.map((x) => [x.path, x]));
  assert(by["$"].depth === 0 && by["$"].type === "document" && by["$"].value === "" && by["$"].childCount === 3, "document row");
  assert(by["$/html"].depth === 1 && by["$/html"].type === "element" && by["$/html"].value === "" && by["$/html"].childCount === 2, "html row");
  assert(by["$/html/@lang"].depth === 2 && by["$/html/@lang"].type === "attribute" && by["$/html/@lang"].value === "en" && by["$/html/@lang"].childCount === 0, "html attr row");
  assert(by["$/html/head/meta"].depth === 3 && by["$/html/head/meta"].childCount === 0 && by["$/html/head/meta"].value === "", "meta row");
  assert(by["$/html/head/meta/@charset"].depth === 4 && by["$/html/head/meta/@charset"].value === "utf-8", "meta attr depth");
  assert(by["$/html/head/title"].depth === 3 && by["$/html/head/title/text()"].depth === 4 && by["$/html/head/title/text()"].value === "Demo & Test", "title rows");
  assert(by["$/html/body"].depth === 2 && by["$/html/body"].childCount === 5, "body row childCount excludes attributes");
  assert(by["$/html/body/p"].depth === 3 && by["$/html/body/p"].childCount === 3, "p row");
  assert(by["$/html/body/p/b/text()"].depth === 5 && by["$/html/body/p/b/text()"].value === "bold", "b text depth");
  assert(by["$/html/body/ul/li[2]/text()"].depth === 5 && by["$/html/body/ul/li[2]/text()"].value === "two", "li text depth");
  assert(by["$/html/body/img"].depth === 3 && by["$/html/body/img"].childCount === 0 && by["$/html/body/img"].type === "element", "img row");
  assert(by["$/html/body/input/@disabled"].value === "" && by["$/html/body/input/@disabled"].type === "attribute", "boolean attr row");
  assert(flat.every((x) => x.duplicate === false), "HTML rows never duplicate");
  for (const rrow of flat) {
    const n = c.getNode(r.root, rrow.path);
    assert(n, `getNode failed for ${rrow.path}`);
    assert(n.start === rrow.start && n.end === rrow.end && n.line === rrow.line && n.column === rrow.column && n.kind === rrow.type && n.name === rrow.name, `row/node mismatch at ${rrow.path}`);
  }
  // Whitespace-only text runs inside elements are kept as nodes, as in XML.
  const spaced = c.parseHtml("<div>\n  <span>x</span>\n</div>");
  assert(spaced.ok && spaced.nodeCount === 6, `whitespace-only runs node count ${spaced.ok && spaced.nodeCount}`);
  const spacedDiv = c.getNode(spaced.root, "$/div");
  assert(eq(spacedDiv.children.map((n) => n.path), ["$/div/text()[1]", "$/div/span", "$/div/text()[2]"]), `whitespace child paths ${JSON.stringify(spacedDiv.children.map((n) => n.path))}`);
  assert(c.getNode(spaced.root, "$/div/text()[1]").value === "\n  " && c.getNode(spaced.root, "$/div/text()[2]").value === "\n", "whitespace run values");
  assert(c.getNode(spaced.root, "$/div/text()[1]").raw === "\n  " && c.getNode(spaced.root, "$/div/text()[1]").line === 1 && c.getNode(spaced.root, "$/div/text()[1]").column === 6, "whitespace run span");
  const pre = c.parseHtml("<pre>  </pre>");
  assert(pre.ok && pre.nodeCount === 3 && c.getNode(pre.root, "$/pre/text()").value === "  ", "whitespace-only text in pre is kept");
  return { rows: flat.length };
});

await run("STH-FIND-01", "findMatches over HTML keys and values", async () => {
  const c = requireCore();
  const page = parseFixture("page.html").root;
  const find = (rootNode, q, o) => { const x = c.findMatches(rootNode, q, o); assert(x.ok === true, `find failed ${JSON.stringify(x)}`); return x.matches; };
  assert(eq(find(page, "li", { target: "key" }), ["$/html/head/link", "$/html/body/ul/li[1]", "$/html/body/ul/li[2]", "$/html/body/ul/li[3]"]), "key li includes link");
  assert(eq(find(page, "id", { target: "key" }), ["$/html/body/@data-id", "$/html/body/h1/@id"]), "key id preorder");
  assert(eq(find(page, "html", { target: "key" }), ["$/html"]), "key html");
  assert(eq(find(page, "bold"), ["$/html/body/p/b/text()"]), "value bold");
  assert(eq(find(page, "HELLO", { caseSensitive: true }), []), "case sensitive miss");
  assert(eq(find(page, "hello"), ["$/html/body/h1/text()"]), "value hello case-insensitive");
  assert(eq(find(page, "stylesheet", { target: "value" }), ["$/html/head/link/@rel"]), "value stylesheet attr");
  assert(eq(find(page, "checkbox", { target: "value" }), ["$/html/body/input/@type"]), "value checkbox");
  assert(eq(find(page, "img", { target: "value" }), []), "containers never match by value");
  assert(eq(find(page, "img", { target: "key" }), ["$/html/body/img"]), "key img");
  const mixed = parseFixture("mixed.html").root;
  assert(eq(find(mixed, "script", { target: "key" }), ["$/html/body/script"]), "key script");
  assert(eq(find(mixed, "onerror", { target: "key" }), ["$/html/body/img/@onerror"]), "key onerror");
  assert(eq(find(mixed, "&amp;", { target: "value" }), ["$/html/body/style/text()"]), "literal raw-text entity search");
  assert(eq(find(mixed, "</div>", { target: "value" }), ["$/html/body/script/text()"]), "raw script text search");
  assert(eq(find(mixed, "after"), ["$/html/body/p[2]/text()"]), "value after");
  assert(eq(find(page, ""), []), "empty query");
  return { queries: 17 };
});

await run("STH-BOM-01", "BOM handling and UTF-8 decoding for HTML", async () => {
  const c = requireCore();
  const textBom = fixtureText["bom.html"];
  assert(textBom.charCodeAt(0) === 0xfeff, "fixture should start with BOM");
  const r = c.parseHtml(textBom);
  assert(r.ok && r.hadBom === true && r.nodeCount === 5, `parseHtml BOM ${JSON.stringify({ ok: r.ok, hadBom: r.hadBom, nodeCount: r.nodeCount })}`);
  assert(r.root.start === 0 && r.root.end === textBom.length, "document spans whole text including BOM");
  const dt = c.getNode(r.root, "$/doctype()");
  assert(dt && dt.start === 1 && dt.raw === "<!DOCTYPE html>", `doctype after BOM ${dt && dt.start}`);
  assert(c.getNode(r.root, "$/html/body/text()").value === "hi", "BOM text");
  const decoded = c.decodeUtf8(new Uint8Array(fixtureBytes["bom.html"]));
  assert(decoded.ok && decoded.hadBom === true && decoded.text === '<!DOCTYPE html><html><body>hi</body></html>\n', `decodeUtf8 BOM ${JSON.stringify(decoded).slice(0, 160)}`);
  const fromDecoded = c.parseHtml(decoded.text);
  assert(fromDecoded.ok && fromDecoded.hadBom === false && c.getNode(fromDecoded.root, "$/doctype()").start === 0, "parsed decoded BOM text starts at 0");
  const decodedCrlf = c.decodeUtf8(new Uint8Array(fixtureBytes["crlf.html"]));
  assert(decodedCrlf.ok && decodedCrlf.text === fixtureText["crlf.html"] && decodedCrlf.text.includes("\r\n"), "decodeUtf8 keeps CRLF");
  return { hadBom: true };
});

await run("STH-CRLF-01", "CRLF line and column accounting and normalization for HTML", async () => {
  const c = requireCore();
  const text = fixtureText["crlf.html"];
  const r = parseFixture("crlf.html");
  assert(r.nodeCount === 8, `nodeCount ${r.nodeCount}`);
  const doc = r.root;
  const dt = c.getNode(doc, "$/doctype()");
  assert(dt.line === 1 && dt.column === 1 && dt.value === "html", "doctype position");
  const html = c.getNode(doc, "$/html");
  assert(html.start === text.indexOf("<html>") && html.line === 2 && html.column === 1, `html position ${html.line}:${html.column}`);
  assert(html.childCount === 3 && eq(html.children.map((n) => n.kind), ["text", "element", "text"]), `inter-tag whitespace text nodes ${JSON.stringify(html.children.map((n) => n.kind))}`);
  assert(c.getNode(doc, "$/html/text()[1]").value === "\n" && c.getNode(doc, "$/html/text()[2]").value === "\n", "inter-tag whitespace values");
  assert(c.getNode(doc, "$/html/text()[1]").raw === "\r\n", "inter-tag whitespace raw keeps CRLF");
  const body = c.getNode(doc, "$/html/body");
  assert(body.start === text.indexOf("<body") && body.line === 3 && body.column === 1, `body position ${body.line}:${body.column}`);
  const title = c.getNode(doc, "$/html/body/@title");
  assert(title.start === text.indexOf('title="a') && title.line === 3 && title.column === 7, `attr position ${title.line}:${title.column}`);
  assert(title.value === "a\nb" && title.raw === 'title="a\r\nb"', `attr value/raw ${JSON.stringify([title.value, title.raw])}`);
  const t = c.getNode(doc, "$/html/body/text()");
  assert(t.value === "\nx\ny\n" && t.raw === "\r\nx\r\ny\r\n", `text value/raw ${JSON.stringify([t.value, t.raw])}`);
  assert(t.start === text.indexOf('b">') + 3 && t.line === 4 && t.column === 4, `text position ${t.line}:${t.column} start ${t.start}`);
  const lc = c.lineColumn(text, t.start);
  assert(lc.line === 4 && lc.column === 4, `lineColumn crlf ${JSON.stringify(lc)}`);
  return { textValue: t.value };
});

await run("STH-PERF-01", "Measured HTML parse, flatten, and find timings", async () => {
  const c = requireCore();
  const make = (n) => "<!DOCTYPE html><ul>" + Array.from({ length: n }, (_, i) => `<li class="i${i}" data-n="${i}">item ${i}</li>`).join("") + "</ul>";
  const measure = (label, n) => {
    const text = make(n);
    const t0 = performance.now();
    const r = c.parseHtml(text);
    const t1 = performance.now();
    assert(r.ok, `${label} parse failed: ${JSON.stringify(r.error)}`);
    assert(r.nodeCount === 3 + n * 4, `${label} nodeCount ${r.nodeCount}`);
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

await run("STH-UI-01", "Static page checks: ids, html format option, type options, no forbidden APIs", async () => {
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
  for (const value of ["auto", "json", "xml", "html"]) {
    assert(new RegExp(`<option[^>]*value="${value}"`).test(formatSelect[0]), `st-format missing option ${value}`);
  }
  const typeSelect = /<select[^>]*id="st-var-type"[\s\S]*?<\/select>/.exec(html);
  assert(typeSelect, "missing st-var-type select");
  for (const kind of ["all", "object", "array", "string", "number", "boolean", "null", "document", "element", "attribute", "text", "cdata", "comment", "processing-instruction", "declaration", "doctype"]) {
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
  assert(!/\bimport\b|\brequire\s*\(/.test(coreSrc), "structured-core.js must not import anything");
  for (const name of ["parseXml", "parseHtml", "detectFormat", "parseDocument"]) {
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
    const metaLines = () => text("#st-meta");

    // --- initial state ---
    let s = await state();
    check("initial state is unloaded", s.loaded === false && s.format === null && s.selected === null && s.nodeCount === 0, s);

    // --- load page.html via file input with auto format ---
    const pageText = fixtureText["page.html"];
    const pageParsed = core.parseHtml(pageText);
    await page.locator("#st-file").setInputFiles({ name: "page.html", mimeType: "text/html", buffer: fixtureBytes["page.html"] });
    await waitLoaded(37);
    s = await state();
    check("page loaded as HTML via doctype auto-detection", s.loaded === true && s.format === "html" && s.nodeCount === 37 && s.rootKind === "document" && s.source === pageText,
      { loaded: s.loaded, format: s.format, nodeCount: s.nodeCount, rootKind: s.rootKind });
    check("source view exact for page", (await text("#st-source")) === pageText);
    check("summary reports HTML document", /Nodes: 37/.test(await text("#st-summary")) && /Root: document/.test(await text("#st-summary")), await text("#st-summary"));
    check("status reports loaded HTML", (await text("#st-status")) === "Loaded 37 nodes (root document).", await text("#st-status"));

    const rootRow = await rowInfo("$");
    check("document row expanded with child count", rootRow && rootRow.kind === "document" && rootRow.expanded === "true" && rootRow.countText === "children: 3", rootRow);
    const dtRow = await rowInfo("$/doctype()");
    check("doctype row rendered", dtRow && dtRow.kind === "doctype" && dtRow.valueText === JSON.stringify("html"), dtRow);
    const cmRow = await rowInfo("$/comment()");
    check("comment row rendered", cmRow && cmRow.kind === "comment" && cmRow.valueText === JSON.stringify(" sample page "), cmRow);
    const htmlRow = await rowInfo("$/html");
    check("html row collapsed with count text", htmlRow && htmlRow.kind === "element" && htmlRow.countText === "children: 2, attributes: 1" && htmlRow.expanded === "false" && htmlRow.nameText === "html", htmlRow);
    check("collapsed html hides children", (await rowInfo("$/html/head")) === null && (await rowInfo("$/html/@lang")) === null);

    check("toggle expands html", await clickToggle("$/html"));
    const pathsAfterHtml = await treePaths();
    check("html attribute renders before element children", pathsAfterHtml.indexOf("$/html/@lang") >= 0 && pathsAfterHtml.indexOf("$/html/@lang") < pathsAfterHtml.indexOf("$/html/head"), pathsAfterHtml);
    check("toggle expands body", await clickToggle("$/html/body"));
    const bodyRow = await rowInfo("$/html/body");
    check("body counts and attributes first", bodyRow && bodyRow.countText === "children: 5, attributes: 2", bodyRow);
    const bodyChildren = await treePaths();
    const idxClass = bodyChildren.indexOf("$/html/body/@class");
    const idxH1 = bodyChildren.indexOf("$/html/body/h1");
    check("body attributes before children", idxClass >= 0 && idxClass < idxH1, bodyChildren.filter((p) => p.startsWith("$/html/body")));
    const imgRow = await rowInfo("$/html/body/img");
    check("void img row has zero children count and attrs", imgRow && imgRow.countText === "children: 0, attributes: 2" && imgRow.expanded === "false", imgRow);
    check("toggle expands ul", await clickToggle("$/html/body/ul"));
    check("toggle expands li[2]", await clickToggle("$/html/body/ul/li[2]"));

    // --- select via tree row click ---
    const twoPath = "$/html/body/ul/li[2]/text()";
    const twoNode = core.getNode(pageParsed.root, twoPath);
    check("row click selects the text node", await clickTreeRow(twoPath));
    s = await state();
    check("state selected text node", s.selected === twoPath, s.selected);
    check("tree row marked selected uniquely", (await rowInfo(twoPath)).selected === "true" && (await rowInfo("$/html/body")).selected === null && (await rowInfo("$/html")).selected === null);
    check("inspector text fields", (await inputValue("#st-path")) === twoPath && (await text("#st-name")) === "#text" && (await text("#st-type")) === "text" && (await text("#st-value")) === "two",
      [await inputValue("#st-path"), await text("#st-name"), await text("#st-type"), await text("#st-value")]);
    const twoMeta = await metaLines();
    check("text metadata", twoMeta.includes(`line ${twoNode.line}, column ${twoNode.column}`) && twoMeta.includes(`offsets ${twoNode.start}..${twoNode.end}`) && twoMeta.includes("raw: two") && twoMeta.includes("characters: 3"), twoMeta);
    const twoHi = await highlight();
    check("source highlight exact span", twoHi && twoHi.start === twoNode.start && twoHi.end === twoNode.end && twoHi.text === "two" && twoHi.preTextLength === pageText.length, twoHi);
    check("variables row selected for text", (await varRowSelected(twoPath)) === "true");
    check("variables table lists every HTML node", (await page.locator("#st-variables tbody tr").count()) === 37);
    check("variables container display values", (await varCell("$/html/body", 2)) === "{5 children, 2 attributes}" && (await varCell("$", 2)) === "[3 children]" && (await varCell("$/html/body/h1", 2)) === "{1 children, 1 attributes}",
      [await varCell("$/html/body", 2), await varCell("$", 2), await varCell("$/html/body/h1", 2)]);

    // --- element, attribute, boolean attribute inspectors ---
    await selectNode("$/html/body/p");
    const pMeta = await metaLines();
    check("element inspector", (await text("#st-name")) === "p" && (await text("#st-type")) === "element" && (await text("#st-value")) === "" && pMeta.includes("children: 3") && pMeta.includes("attributes: 0") && pMeta.includes("name: p") && pMeta.includes("local name: p") && pMeta.includes("prefix: (none)") && pMeta.includes("namespace: (none)"), pMeta);
    check("element highlight covers the element", (await highlight()).text === "<p>First <b>bold</b> line.</p>", await highlight());
    await selectNode("$/html/body/@class");
    const clsMeta = await metaLines();
    check("unquoted attribute inspector", (await text("#st-name")) === "@class" && (await text("#st-type")) === "attribute" && (await text("#st-value")) === "main" && clsMeta.includes("name: class") && clsMeta.includes("local name: class") && clsMeta.includes("prefix: (none)") && clsMeta.includes("namespace: (none)") && clsMeta.includes("namespace declaration: no") && clsMeta.includes("characters: 4"), clsMeta);
    check("attribute highlight covers whole token", (await highlight()).text === "class=main", await highlight());
    await selectNode("$/html/body/input/@disabled");
    const disMeta = await metaLines();
    check("boolean attribute inspector", (await text("#st-name")) === "@disabled" && (await text("#st-value")) === "" && disMeta.includes("characters: 0") && (await highlight()).text === "disabled", disMeta);

    // --- selectAtOffset ---
    const offText = await page.evaluate((o) => window.structuredStudio.selectAtOffset(o), pageText.indexOf("First ") + 2);
    check("offset inside text selects text node", offText.ok === true && offText.path === "$/html/body/p/text()[1]", offText);
    const offAttr = await page.evaluate((o) => window.structuredStudio.selectAtOffset(o), pageText.indexOf("style.css") + 2);
    check("offset inside attribute value selects attribute", offAttr.ok === true && offAttr.path === "$/html/head/link/@href", offAttr);
    const offDt = await page.evaluate(() => window.structuredStudio.selectAtOffset(0));
    check("offset at 0 selects doctype", offDt.ok === true && offDt.path === "$/doctype()", offDt);
    const offNone = await page.evaluate((o) => window.structuredStudio.selectAtOffset(o), pageText.length + 5);
    check("offset outside document fails", offNone.ok === false, offNone);

    // --- variables filters ---
    await page.evaluate(() => window.structuredStudio.filterVariables("", "attribute"));
    const attrVisible = await visibleVarPaths();
    check("attribute type filter yields 11 rows", attrVisible.length === 11 && attrVisible.includes("$/html/body/input/@disabled") && !attrVisible.includes("$/html/body/h1"), attrVisible);
    await page.evaluate(() => window.structuredStudio.filterVariables("href", "all"));
    const hrefVisible = await visibleVarPaths();
    check("filter matches attribute path and value", hrefVisible.length === 1 && hrefVisible[0] === "$/html/head/link/@href", hrefVisible);
    await page.evaluate(() => window.structuredStudio.filterVariables("", "comment"));
    const commentVisible = await visibleVarPaths();
    check("comment type filter yields one row", commentVisible.length === 1 && commentVisible[0] === "$/comment()", commentVisible);
    await page.evaluate(() => window.structuredStudio.filterVariables("", "all"));
    check("cleared filters restore 37 rows", (await visibleVarPaths()).length === 37);

    // --- tree find ---
    const liMatches = await page.evaluate(() => window.structuredStudio.treeFind("li"));
    check("treeFind li returns keys and values in preorder", Array.isArray(liMatches) && eqJs(liMatches, ["$/html/head/link", "$/html/body/p/text()[2]", "$/html/body/ul/li[1]", "$/html/body/ul/li[2]", "$/html/body/ul/li[3]"]), liMatches);
    check("tree find status", (await text("#st-tree-find-status")) === "5 matches", await text("#st-tree-find-status"));
    check("matched rows marked", (await rowInfo("$/html/body/ul/li[1]")).match === "true" && (await rowInfo("$/html/body/h1")).match === null, await rowInfo("$/html/body/ul/li[1]"));
    await page.fill("#st-tree-find", "Hello");
    await page.waitForFunction(() => document.querySelector("#st-tree-find-status")?.textContent === "1 matches" || document.querySelector("#st-tree-find-status")?.textContent === "1 match", null, { timeout: 5000 });
    check("value find marks text row", (await rowInfo("$/html/body/h1/text()")).match === "true", await rowInfo("$/html/body/h1/text()"));
    await page.fill("#st-tree-find", "zzz");
    await page.waitForFunction(() => document.querySelector("#st-tree-find-status")?.textContent === "No matches", null, { timeout: 5000 });
    check("no matches clears marks", (await rowInfo("$/html/body/h1/text()")).match === null);
    await page.fill("#st-tree-find", "");
    await page.waitForFunction(() => document.querySelector("#st-tree-find-status")?.textContent === "No filter", null, { timeout: 5000 });

    // --- click a variables row ---
    await page.evaluate(() => window.structuredStudio.selectNode("$/html/body/h1"));
    check("variables row click selects attribute", await clickVarRow("$/html/body/h1/@id"));
    check("attribute selected via variables", (await state()).selected === "$/html/body/h1/@id" && (await text("#st-value")) === "title" && (await highlight()).text === 'id="title"', await highlight());

    // --- mixed/raw-text fixture via loadText: inert content ---
    const mixedText = fixtureText["mixed.html"];
    const mixedLoad = await page.evaluate((t) => window.structuredStudio.loadText(t), mixedText);
    check("mixed HTML loads as HTML", mixedLoad.ok === true && (await state()).format === "html" && (await state()).nodeCount === 20 && (await state()).selected === null, mixedLoad);
    await selectNode("$/html/body/script/text()");
    check("script body shown as literal text", (await text("#st-type")) === "text" && (await text("#st-value")) === 'if (a < b && c) { s = "</div>"; }' && (await metaLines()).includes("characters: 33"), await text("#st-value"));
    await selectNode("$/html/body/style/text()");
    check("style body keeps literal entity text", (await text("#st-value")) === '.a > .b { content: "&amp;"; }', await text("#st-value"));
    await selectNode("$/html/body/comment()");
    check("HTML comment with double hyphen shown", (await text("#st-value")) === " a -- b ", await text("#st-value"));
    await selectNode("$/html/body/img/@onerror");
    check("event-handler attribute is data only", (await text("#st-name")) === "@onerror" && (await text("#st-value")) === "alert(1)", await text("#st-value"));
    const inert = await page.evaluate(() => ({
      pwned: window.pwned === undefined ? null : window.pwned,
      elements: document.querySelectorAll("#st-tree script, #st-tree img, #st-tree style, #st-tree link, #st-variables script, #st-variables img, #st-variables style, #st-inspector script, #st-inspector img, #st-source script, #st-source img").length,
    }));
    check("HTML content is fully inert", inert.pwned === null && inert.elements === 0, inert);
    check("no page errors after mixed HTML", errors.length === 0, errors);

    // --- case.html via loadText ---
    const caseLoad = await page.evaluate((t) => window.structuredStudio.loadText(t), fixtureText["case.html"]);
    check("case fixture loads", caseLoad.ok === true && (await state()).format === "html" && (await state()).nodeCount === 10, caseLoad);
    await selectNode("$/div/span[1]");
    check("uppercase tag normalized in tree and inspector", (await text("#st-name")) === "span" && (await text("#st-type")) === "element" && (await highlight()).text === "<SPAN>Hi</SPAN>", await highlight());
    await selectNode("$/div/@data-x");
    check("uppercase attribute normalized with raw preserved", (await text("#st-name")) === "@data-x" && (await text("#st-value")) === "1" && (await highlight()).text === 'Data-X="1"', await highlight());

    // --- fragment: auto xml fails, explicit html succeeds, select html option ---
    const fragmentText = fixtureText["fragment.html"];
    const fragAuto = await page.evaluate((t) => window.structuredStudio.loadText(t), fragmentText);
    check("HTML fragment under auto is attempted as XML and fails", fragAuto.ok === false && (await state()).format === "html" && (await text("#st-source")) === fixtureText["case.html"], fragAuto);
    const fragHtml = await page.evaluate((t) => window.structuredStudio.loadText(t, { format: "html" }), fragmentText);
    check("fragment loads with explicit html format", fragHtml.ok === true && (await state()).format === "html" && (await state()).nodeCount === 4 && (await state()).source === fragmentText, fragHtml);
    await selectNode("$/div/@class");
    check("fragment unquoted attribute visible", (await text("#st-value")) === "main" && (await highlight()).text === "class=main", await highlight());
    await page.selectOption("#st-format", "html");
    await page.fill("#st-input", fragmentText);
    await page.locator("#st-load-text").click();
    await waitLoaded(4);
    check("format select html loads the fragment through the text box", (await state()).format === "html" && (await text("#st-error")) === "", await text("#st-error"));

    // --- forced json on HTML text fails and keeps the document ---
    await page.selectOption("#st-format", "json");
    const beforeForced = await text("#st-source");
    await page.locator("#st-load-text").click();
    await page.waitForFunction(() => document.querySelector("#st-error")?.textContent.startsWith("line 1, column 1:"), null, { timeout: 10000 });
    check("forced JSON rejects HTML text and keeps document", (await text("#st-source")) === beforeForced && (await state()).format === "html", await text("#st-error"));
    await page.selectOption("#st-format", "auto");

    // --- failed HTML load keeps the previous document ---
    await page.evaluate((t) => window.structuredStudio.loadText(t), pageText);
    await selectNode("$/html/body/@class");
    const prevSource = await text("#st-source");
    const badHtml = "<!DOCTYPE html><div><span></div>";
    const bad = await page.evaluate((t) => window.structuredStudio.loadText(t), badHtml);
    check("malformed HTML rejected with position", bad.ok === false && bad.error.offset === badHtml.indexOf("</div>") + 2 && bad.error.line === 1 && bad.error.column === 29, bad);
    check("error line shows position", /^line 1, column 29: .+/.test(await text("#st-error")), await text("#st-error"));
    check("previous HTML document kept", (await text("#st-source")) === prevSource && (await state()).selected === "$/html/body/@class" && (await state()).format === "html" && (await rowInfo("$/html/body/@class")) !== null);
    check("status says previous document unchanged", (await text("#st-status")) === "Load failed; the previous document is unchanged.", await text("#st-status"));
    await page.locator("#st-file").setInputFiles({ name: "html-dup-attr.html", mimeType: "text/html", buffer: fixtureBytes["html-dup-attr.html"] });
    await page.waitForFunction(() => document.querySelector("#st-error")?.textContent.startsWith("line 1, column 28:"), null, { timeout: 10000 });
    check("failed HTML file load keeps the previous document", (await text("#st-source")) === prevSource && /^line 1, column 28:/.test(await text("#st-error")), await text("#st-error"));

    // --- inert markup text ---
    const xssLoad = await page.evaluate(() => window.structuredStudio.loadText('<!DOCTYPE html><p>&lt;img src=x onerror=window.pwned=1&gt;&lt;script&gt;window.pwned=1&lt;/script&gt;</p>'));
    check("escaped markup text loads as HTML", xssLoad.ok === true && (await state()).format === "html" && (await state()).nodeCount === 4, xssLoad);
    const xss = await page.evaluate(() => ({ pwned: window.pwned === undefined ? null : window.pwned, injected: document.querySelectorAll("#st-tree img, #st-tree script, #st-variables img, #st-variables script, #st-inspector img, #st-inspector script").length }));
    check("escaped markup stays text", xss.pwned === null && xss.injected === 0, xss);
    await selectNode("$/p/text()");
    check("decoded text shown literally", (await text("#st-value")) === "<img src=x onerror=window.pwned=1><script>window.pwned=1</script>", await text("#st-value"));

    // --- JSON and XML still work after HTML ---
    await page.locator("#st-file").setInputFiles({ name: "nested.json", mimeType: "application/json", buffer: await read("scripts/fixtures/structured/nested.json") });
    await waitLoaded(20);
    s = await state();
    check("JSON loads after HTML with auto detection", s.format === "json" && s.rootKind === "object" && s.nodeCount === 20, { format: s.format, rootKind: s.rootKind, nodeCount: s.nodeCount });
    check("JSON tree count text unchanged", (await rowInfo("$")).countText === "3 keys", await rowInfo("$"));
    const xmlCrlf = (await read("scripts/fixtures/structured-xml/crlf.xml")).toString("utf8");
    const xmlLoad = await page.evaluate((t) => window.structuredStudio.loadText(t), xmlCrlf);
    check("XML loads after HTML with auto detection", xmlLoad.ok === true && (await state()).format === "xml" && (await state()).nodeCount === 5 && (await state()).rootKind === "document", { ok: xmlLoad.ok, format: (await state()).format });
    const htmlReload = await page.evaluate((t) => window.structuredStudio.loadText(t), pageText);
    check("HTML loads again after JSON/XML", htmlReload.ok === true && (await state()).format === "html" && (await state()).nodeCount === 37, htmlReload);

    check("no page errors", errors.length === 0, errors);
    return result;
  } finally {
    await browser.close();
  }
}

function eqJs(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

if (!opt.browser) {
  skip("STH-BRW-01", "Chromium page behavior", "browser battery not run (--browser omitted)");
  skip("STH-BRW-02", "Firefox page behavior", "browser battery not run (--browser omitted)");
} else {
  let playwright = null;
  try {
    const modulePath = opt["playwright-module"];
    assert(modulePath, "--playwright-module is required with --browser");
    playwright = await import(pathToFileURL(path.resolve(modulePath)).href);
  } catch (e) {
    skip("STH-BRW-01", "Chromium page behavior", `Playwright unavailable: ${e.message}`);
    skip("STH-BRW-02", "Firefox page behavior", `Playwright unavailable: ${e.message}`);
  }
  if (playwright && core) {
    await withServer(async (base) => {
      for (const [id, engine] of [["STH-BRW-01", "chromium"], ["STH-BRW-02", "firefox"]]) {
        await run(id, `${engine} page behavior: HTML load, tree, inspector, source, variables, inert content`, async () => {
          const r = await browserEngine(engine, playwright, base);
          assert(r.assertions.every((a) => a.ok), "assertion failed");
          return r;
        });
      }
    });
  } else if (playwright && !core) {
    skip("STH-BRW-01", "Chromium page behavior", "structured-core.js is not importable: " + coreError);
    skip("STH-BRW-02", "Firefox page behavior", "structured-core.js is not importable: " + coreError);
  }
}

// ---------- JSON and XML regressions ----------
await run("STH-REG-01", "Accepted JSON and XML batteries pass at this head", async () => {
  const target = path.join(out, "reg-xml");
  await rm(target, { recursive: true, force: true });
  const args = [path.join(root, "scripts/check-structured-xml.mjs"), target];
  if (opt.browser) args.push("--browser", "--playwright-module", path.resolve(opt["playwright-module"]));
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 900000 });
  let rep;
  try { rep = JSON.parse(await readFile(path.join(target, "structured-xml-report.json"), "utf8")); }
  catch { throw Error(`XML battery produced no report (exit ${r.status}): ${(r.stderr || "").slice(-500)}`); }
  const counts = { total: rep.summary.total, pass: rep.summary.pass, fail: rep.summary.fail, unrun: rep.summary.unrun };
  assert(r.status === 0 && counts.fail === 0, `XML battery failed: ${JSON.stringify(counts)}`);
  const expectedPass = opt.browser ? 19 : 17;
  const expectedUnrun = opt.browser ? 0 : 2;
  assert(counts.total === 19 && counts.pass === expectedPass && counts.unrun === expectedUnrun, `XML battery counts unexpected: ${JSON.stringify(counts)}`);
  return { counts, reportSha256: sha(await readFile(path.join(target, "structured-xml-report.json"))) };
});

// ---------- report ----------
const counts = { pass: 0, fail: 0, unrun: 0 };
for (const c of report.checks) counts[c.status] = (counts[c.status] || 0) + 1;
report.summary = { total: report.checks.length, ...counts };
const reportPath = path.join(out, "structured-html-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
console.error(`\n${counts.pass} pass / ${counts.fail} fail / ${counts.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(Buffer.from(body))}`);
process.exit(counts.fail === 0 ? 0 : 1);
