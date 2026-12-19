#!/usr/bin/env node
// Independent battery for Structured Studio HTML tree editing (US-007
// increment 9). Authored by the Architect; core/UI/index/manifest/docs edits
// are coder-authored. Browser rows run only with --browser and a local
// Playwright module; every row that cannot run is recorded unrun.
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
const usage = "node scripts/check-structured-html-tree-edit.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser --playwright-module <path>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out || out === root ||
    out.startsWith(root + path.sep) || !opt["peer-root"] || !path.isAbsolute(opt["peer-root"])) {
  console.error(usage);
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const BASE = "d53dbdb8f6190aae1630bbe93dec56f79168412b";
const RELEASE_COMMIT = "8ce4016896d97a9e2cbcd24510f9736275d2060c";
const AUTHORIZED = new Set([
  "workbenches/structured/index.html", "workbenches/structured/structured-ui.js",
  "workbenches/structured/structured-core.js", "adapters/structured/workbench-derivation.json",
  "workbenches/csv/csv-core.js", "workbenches/csv/csv-ui.js", "workbenches/csv/index.html", "adapters/csv/workbench-derivation.json",
  "README.md", "docs/architecture.md", "docs/handoffs/structured-html-tree-edit.md", "docs/handoffs/structured-serializers.md", "docs/handoffs/structured-json-schema.md", "docs/handoffs/structured-xml-schema.md", "docs/handoffs/csv-schema-validation.md",
  "scripts/check-structured-html-tree-edit.mjs", "scripts/check-structured-serializers.mjs", "scripts/check-structured-json-schema.mjs", "scripts/check-structured-xml-schema.mjs", "scripts/check-csv-schema-validation.mjs",
  "scripts/check-structured-launcher.mjs", "scripts/check-structured-editing.mjs",
  "scripts/check-structured-xml.mjs", "scripts/check-structured-html.mjs",
  "scripts/check-structured-xml-tree-edit.mjs",
  "scripts/check-csv-launcher.mjs", "scripts/check-csv-transfers.mjs",
  "scripts/check-structured-transfers.mjs", "scripts/check-structured-tree-edit.mjs",
  "scripts/check-release-0.2.0.mjs", "scripts/check-release-0.3.0.mjs",
]);
const FROZEN = [
  "launcher", "contracts", "model", "scripts/fixtures",
  "adapters/csv/csv-workbench-adapter.js", "adapters/csv/derive.mjs", "adapters/notepad", "adapters/markdown", "adapters/notebook",
  "adapters/structured/structured-workbench-adapter.js", "adapters/structured/derive.mjs",
  "workbenches/csv/csv-calc.js", "scripts/package-mg3.mjs", "scripts/verify-pins.mjs", "scripts/release-rehearse.mjs",
  "scripts/check-structured.mjs", "scripts/check-csv.mjs", "scripts/check-csv-calc.mjs",
  "scripts/check-csv-last-workspace.mjs",
  "scripts/check-mg3.mjs", "scripts/check-mg4.mjs", "scripts/check-mg4-markdown.mjs",
  "scripts/check-mg4-notebook.mjs", "scripts/check-mg5.mjs", "scripts/check-mg6.mjs",
  "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs",
  "VERSION", "docs/release.md", "docs/handoffs/release-0.2.0.md",
  "docs/handoffs/csv-last-workspace.md", "docs/handoffs/structured-json-tree-edit.md",
  "docs/handoffs/structured-xml-tree-edit.md",
  "opencode.json", "package.json", ".gitattributes",
];

await mkdir(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));

const report = {
  kind: "Structured Studio HTML tree editing independent verification battery",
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
  catch (e) { row(id, name, req, "fail", { reason: String(e && e.stack || e).slice(0, 2600) }); }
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
await run("SH-SELF-01", "Frozen identity, clean tree, exact scope, route and frozen-path boundary", "US-001, US-007", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean at start:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-html-tree-edit.mjs"]) === "scripts/check-structured-html-tree-edit.mjs",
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
    "README.md", "docs/architecture.md", "scripts/check-structured-html-tree-edit.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, changedPaths: changed, files };
});

// ---------- pure core HTML edit functions ----------
await run("SH-CORE-01", "Pure HTML source-splice core operations, exact byte preservation, validation, and fail-closed reparse", "US-004, US-007", async () => {
  const c = await import(pathToFileURL(path.join(root, "workbenches/structured/structured-core.js")).href);
  for (const name of ["htmlSetValue", "htmlRenameName", "htmlAddAttribute", "htmlRemoveAttribute", "htmlRemoveNode",
    "jsonSetValue", "xmlSetValue"]) {
    assert(typeof c[name] === "function", `structured-core.js must export ${name}`);
  }
  const ok = (res, expected, label) => {
    assert(res && res.ok === true, `${label}: expected ok, got ${JSON.stringify(res)}`);
    assert(res.source === expected, `${label}: source ${JSON.stringify(res.source)} != ${JSON.stringify(expected)}`);
  };
  const fail = (res, label, messageContains) => {
    assert(res && res.ok === false && res.error && typeof res.error.message === "string" && res.error.message.length > 0,
      `${label}: expected failure, got ${JSON.stringify(res)}`);
    if (messageContains) assert(res.error.message.includes(messageContains), `${label}: message ${JSON.stringify(res.error.message)} does not include ${JSON.stringify(messageContains)}`);
  };
  let cases = 0;
  const expectOk = (res, expected, label) => { ok(res, expected, label); cases++; };
  const expectFail = (res, label, messageContains) => { fail(res, label, messageContains); cases++; };

  // Attribute set (quoted/unquoted/valueless), rename, add, remove.
  const attrDoc = `<div a="1" b='two' c=3 disabled></div>`;
  expectOk(c.htmlSetValue(attrDoc, "$/div/@a", "x & < > \" ' \t\n\r"),
    `<div a="x &amp; &lt; &gt; &quot; &apos; &#9;&#10;&#13;" b='two' c=3 disabled></div>`, "set double-quoted attribute value");
  expectOk(c.htmlSetValue(attrDoc, "$/div/@b", "it's & \"q\""),
    `<div a="1" b='it&apos;s &amp; &quot;q&quot;' c=3 disabled></div>`, "set single-quoted attribute preserving quote");
  expectOk(c.htmlSetValue(attrDoc, "$/div/@c", "4 5"),
    `<div a="1" b='two' c="4 5" disabled></div>`, "set unquoted attribute canonicalizes to quoted span");
  expectOk(c.htmlSetValue(attrDoc, "$/div/@disabled", "true"),
    `<div a="1" b='two' c=3 disabled="true"></div>`, "set valueless attribute canonicalizes to quoted span");
  expectOk(c.htmlRenameName(attrDoc, "$/div/@a", "title"), `<div title="1" b='two' c=3 disabled></div>`, "rename attribute");
  expectOk(c.htmlRenameName(`<DIV DATA-X="1">t</DIV>`, "$/div/@data-x", "title"), `<DIV title="1">t</DIV>`, "rename uppercase raw attribute preserving other case");
  expectOk(c.htmlAddAttribute(attrDoc, "$/div", "title", `a & "b"`),
    `<div a="1" b='two' c=3 disabled title="a &amp; &quot;b&quot;"></div>`, "add attribute with canonical escapes");
  expectOk(c.htmlAddAttribute(`<div></div>`, "$/div", "title", "v"), `<div title="v"></div>`, "add attribute to paired element");
  expectOk(c.htmlAddAttribute(`<br>`, "$/br", "title", "v"), `<br title="v">`, "add attribute to void element");
  expectOk(c.htmlAddAttribute(`<img/>`, "$/img", "title", "v"), `<img title="v"/>`, "add attribute to explicit self-closing element");
  expectOk(c.htmlAddAttribute(`<img />`, "$/img", "title", "v"), `<img  title="v"/>`, "add attribute before self-closing slash preserving existing space");
  expectOk(c.htmlAddAttribute(`<div a=">"></div>`, "$/div", "b", "2"), `<div a=">" b="2"></div>`, "add attribute with quoted > in existing attribute");
  expectOk(c.htmlAddAttribute(`<div></div>`, "$/div", "title", "1\n2"), `<div title="1&#10;2"></div>`, "escape LF in added attribute value");
  expectFail(c.htmlAddAttribute(`<div title="x"></div>`, "$/div", "TITLE", "v"), "duplicate added attribute case-insensitive fails reparse", "Edited source is not valid HTML.");
  expectFail(c.htmlAddAttribute(`<div></div>`, "$/div", "1bad", "v"), "invalid added attribute name", "Attribute name must be a valid HTML attribute name.");
  expectFail(c.htmlAddAttribute(attrDoc, "$/div/@a", "title", "v"), "add attribute to non-element", "Selected node is not an element.");
  expectFail(c.htmlAddAttribute(`<div></div>`, "$/div", 5, "v"), "non-string attribute name", "Attribute name must be a string.");
  expectFail(c.htmlAddAttribute(`<div></div>`, "$/div", "title", 5), "non-string attribute value", "Value must be a string.");
  expectOk(c.htmlRemoveAttribute(`<div a="1" b="2" c="3"></div>`, "$/div/@a"), `<div b="2" c="3"></div>`, "remove first attribute");
  expectOk(c.htmlRemoveAttribute(`<div a="1" b="2" c="3"></div>`, "$/div/@b"), `<div a="1" c="3"></div>`, "remove middle attribute");
  expectOk(c.htmlRemoveAttribute(`<div a="1" b="2" c="3"></div>`, "$/div/@c"), `<div a="1" b="2"></div>`, "remove last attribute");
  expectOk(c.htmlRemoveAttribute(`<div a="1"></div>`, "$/div/@a"), `<div></div>`, "remove only attribute");
  expectOk(c.htmlRemoveAttribute(`<input disabled checked>`, "$/input/@disabled"), `<input checked>`, "remove valueless attribute");
  expectOk(c.htmlRemoveAttribute(`<div\r\n  a="1"\r\n  b="2"\r\n></div>`, "$/div/@a"), `<div\r\n  b="2"\r\n></div>`, "remove first attribute preserving CRLF spacing of remaining");
  expectOk(c.htmlRemoveAttribute(`<div\r\n  a="1"\r\n  b="2"\r\n></div>`, "$/div/@b"), `<div\r\n  a="1"\r\n></div>`, "remove later attribute preserving CRLF spacing");
  expectFail(c.htmlRemoveAttribute(`<div></div>`, "$/div"), "remove attribute on element rejected", "Only attribute nodes can be removed with htmlRemoveAttribute.");

  // Element rename: paired case-insensitive, void, self-closing, raw-text, invalid transitions.
  expectOk(c.htmlRenameName(`<DIV id="1">t</DIV>`, "$/div", "section"), `<section id="1">t</section>`, "rename paired element updating both raw tags");
  expectOk(c.htmlRenameName(`<br>`, "$/br", "hr"), `<hr>`, "rename void element");
  expectOk(c.htmlRenameName(`<img/>`, "$/img", "input"), `<input/>`, "rename self-closing element");
  expectOk(c.htmlRenameName(`<script>var x = 1;</script>`, "$/script", "style"), `<style>var x = 1;</style>`, "rename raw-text element updating both end tags");
  expectOk(c.htmlRenameName(`<div>t</div>`, "$/div", "DIV2"), `<DIV2>t</DIV2>`, "rename preserves supplied name spelling");
  expectFail(c.htmlRenameName(`<span></span>`, "$/span", "br"), "rename paired element to void fails reparse", "Edited source is not valid HTML.");
  expectFail(c.htmlRenameName(`<br>`, "$/br", "span"), "rename void to paired element fails reparse", "Edited source is not valid HTML.");
  for (const bad of ["", "1div", "di v", "a>b", "a/b"]) {
    expectFail(c.htmlRenameName(`<div></div>`, "$/div", bad), `invalid tag name ${JSON.stringify(bad)}`,
      "New name must be a valid HTML tag name.");
  }
  for (const bad of ["", "1a", "a=b", "a b", 'a"b']) {
    expectFail(c.htmlRenameName(attrDoc, "$/div/@a", bad), `invalid attribute name ${JSON.stringify(bad)}`,
      "New name must be a valid HTML attribute name.");
  }
  expectFail(c.htmlRenameName(`<p>x</p>`, "$/p/text()", "span"), "rename non-element", "Only element and attribute names can be renamed.");
  expectFail(c.htmlRenameName(`<div></div>`, "$/div", 5), "rename non-string", "New name must be a string.");

  // Normal text, raw-text script/style, comments.
  expectOk(c.htmlSetValue(`<p>text &amp; old</p>`, "$/p/text()", "a < b & c > d"),
    `<p>a &lt; b &amp; c &gt; d</p>`, "set normal text escaping & < >");
  expectOk(c.htmlSetValue(`<p>text &amp; old</p>`, "$/p/text()", "x\ry"),
    `<p>x&#13;y</p>`, "set text escaping CR as character reference");
  expectOk(c.htmlSetValue(`<p>text &amp; old</p>`, "$/p/text()", ""), `<p></p>`, "set text empty");
  expectOk(c.htmlSetValue(`<script>var a = 1 < 2 && 3;</script>`, "$/script/text()", `if (a < 2 && b > 0) { x = "&"; }`),
    `<script>if (a < 2 && b > 0) { x = "&"; }</script>`, "set raw-text script value literally");
  expectOk(c.htmlSetValue(`<script>x</script>`, "$/script/text()", "a</scriptx>b"),
    `<script>a</scriptx>b</script>`, "raw-text value with non-closing </scriptx allowed");
  expectOk(c.htmlSetValue(`<style>body { color: red; }</style>`, "$/style/text()", "body > p { color: blue; }"),
    `<style>body > p { color: blue; }</style>`, "set raw-text style value literally");
  expectFail(c.htmlSetValue(`<script>x</script>`, "$/script/text()", "a</script>b"),
    "raw-text script closing tag rejected", "Raw-text value must not contain a closing script or style end tag.");
  expectFail(c.htmlSetValue(`<style>x</style>`, "$/style/text()", "a</STYLE >"),
    "raw-text style closing tag case/whitespace rejected", "Raw-text value must not contain a closing script or style end tag.");
  const commentDoc = `<div><!-- old --></div>`;
  expectOk(c.htmlSetValue(commentDoc, "$/div/comment()", "two"), `<div><!--two--></div>`, "set comment body");
  expectOk(c.htmlSetValue(commentDoc, "$/div/comment()", "a--b"), `<div><!--a--b--></div>`, "HTML comment may contain double hyphen");
  expectOk(c.htmlSetValue(commentDoc, "$/div/comment()", "x-"), `<div><!--x---></div>`, "HTML comment may end with hyphen");
  expectOk(c.htmlSetValue(`<!-- old --><html></html>`, "$/comment()", "top"), `<!--top--><html></html>`, "set top-level comment");
  expectFail(c.htmlSetValue(commentDoc, "$/div/comment()", "x-->y"),
    "HTML comment closing sequence rejected", `HTML comment value must not contain "-->".`);

  // Remove nodes: zero-child elements (paired/void/self-closing), text, raw text, comment.
  const kids = `<div><p></p><br><img/><!--c--></div>`;
  expectOk(c.htmlRemoveNode(kids, "$/div/p"), `<div><br><img/><!--c--></div>`, "remove empty paired element");
  expectOk(c.htmlRemoveNode(kids, "$/div/br"), `<div><p></p><img/><!--c--></div>`, "remove void element");
  expectOk(c.htmlRemoveNode(kids, "$/div/img"), `<div><p></p><br><!--c--></div>`, "remove self-closing element");
  expectOk(c.htmlRemoveNode(kids, "$/div/comment()"), `<div><p></p><br><img/></div>`, "remove inner comment");
  expectOk(c.htmlRemoveNode(`<!-- old --><html></html>`, "$/comment()"), `<html></html>`, "remove top-level comment");
  expectOk(c.htmlRemoveNode(`<p>old</p>`, "$/p/text()"), `<p></p>`, "remove normal text node");
  expectOk(c.htmlRemoveNode(`<script>x</script>`, "$/script/text()"), `<script></script>`, "remove raw-text text node");
  expectFail(c.htmlRemoveNode(`<html></html>`, "$/html"), "remove root element rejected", "The root element cannot be removed.");
  expectFail(c.htmlRemoveNode(`<div></div>`, "$"), "remove document root rejected", "The document root cannot be removed.");
  expectFail(c.htmlRemoveNode(`<div><p>x</p></div>`, "$/div/p"), "remove element with text child rejected", "Only elements without children can be removed.");
  expectFail(c.htmlRemoveNode(`<div><p><!--c--></p></div>`, "$/div/p"), "remove element with comment child rejected", "Only elements without children can be removed.");
  expectFail(c.htmlRemoveNode(attrDoc, "$/div/@a"), "remove attribute via removeNode rejected", "Attributes are removed with htmlRemoveAttribute.");
  expectFail(c.htmlRemoveNode(`<!DOCTYPE html><html></html>`, "$/doctype()"), "remove doctype rejected", "Only elements without children, text, and comments can be removed.");

  // BOM + CRLF + raw casing/doctype preservation outside the spliced span.
  const bomHtml = `\uFEFF<!DOCTYPE html>\r\n<html lang="en">\r\n  <body><p title="a">old</p></body>\r\n</html>\r\n`;
  expectOk(c.htmlSetValue(bomHtml, "$/html/@lang", "fr"),
    `\uFEFF<!DOCTYPE html>\r\n<html lang="fr">\r\n  <body><p title="a">old</p></body>\r\n</html>\r\n`, "set attribute preserves BOM/CRLF/doctype");
  expectOk(c.htmlRenameName(bomHtml, "$/html/body/p", "section"),
    `\uFEFF<!DOCTYPE html>\r\n<html lang="en">\r\n  <body><section title="a">old</section></body>\r\n</html>\r\n`, "rename element preserves BOM/CRLF");
  expectOk(c.htmlSetValue(bomHtml, "$/html/body/p/text()", "new & < >"),
    `\uFEFF<!DOCTYPE html>\r\n<html lang="en">\r\n  <body><p title="a">new &amp; &lt; &gt;</p></body>\r\n</html>\r\n`, "set text preserves BOM/CRLF");
  expectOk(c.htmlRemoveAttribute(bomHtml, "$/html/body/p/@title"),
    `\uFEFF<!DOCTYPE html>\r\n<html lang="en">\r\n  <body><p>old</p></body>\r\n</html>\r\n`, "remove attribute preserves BOM/CRLF");

  // Source/path/kind validation and fail-closed reparse.
  expectFail(c.htmlSetValue(null, "$", "x"), "non-string source", "Input must be a string.");
  expectFail(c.htmlSetValue(`{"a":1}`, "$", "x"), "invalid HTML source", "Document is not valid HTML.");
  expectFail(c.htmlSetValue(`<div></div>`, "$/nope", "x"), "missing path", "No node at path $/nope.");
  expectFail(c.htmlSetValue(`<div></div>`, 5, "x"), "non-string path", "No node at path 5.");
  expectFail(c.htmlSetValue(`<div></div>`, "$/div", 5), "non-string value", "Value must be a string.");
  expectFail(c.htmlSetValue(`<div></div>`, "$/div", "x"), "set element value rejected", "Only attribute, text, and comment values can be edited in HTML.");
  expectFail(c.htmlSetValue(`<!DOCTYPE html><html></html>`, "$/doctype()", "x"), "set doctype value rejected", "Only attribute, text, and comment values can be edited in HTML.");
  expectFail(c.htmlSetValue(`<p>x</p>`, "$/p/text()", "\u0001"), "forbidden control in text fails reparse", "Edited source is not valid HTML.");
  expectFail(c.htmlSetValue(attrDoc, "$/div/@a", "\u0001"), "forbidden control in attribute fails reparse", "Edited source is not valid HTML.");
  expectFail(c.htmlRemoveNode(`<div></div>`, "$/div/@missing"), "missing attribute path", "No node at path $/div/@missing.");

  // Existing JSON and XML core behavior remains independent and intact.
  expectOk(c.jsonSetValue(`{"a":1}`, "$.a", "2"), `{"a":2}`, "existing JSON set value still works");
  expectOk(c.xmlSetValue(`<r a="1"/>`, "$/r/@a", "2"), `<r a="2"/>`, "existing XML set value still works");
  expectFail(c.xmlSetValue(`<r/>`, "$/r", "x"), "existing XML core rejects element value", "Only attribute, text, CDATA, comment, and processing-instruction values can be edited.");
  return { cases, preserved: ["BOM", "CRLF", "attribute quote style", "attribute order", "raw tag/attribute case", "entity spelling", "comment/doctype spelling", "raw-text spelling"] };
});

// ---------- static page/automation/docs wiring ----------
await run("SH-STATIC-01", "Page ids, automation exports, manifest binding, docs wiring, and release snapshot", "US-004, US-005, US-007", async () => {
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
    "st-html-remove-attribute", "st-html-remove-node"];
  for (const id of required) {
    const count = (html.match(new RegExp(`id="${id}"`, "g")) || []).length;
    assert(count === 1, `page id ${id} appears ${count} times`);
  }
  assert(/<pre[^>]*id="st-source"/.test(html) && !/<textarea[^>]*id="st-source"/.test(html), "st-source must stay a <pre>");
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
    "applyEdit", "saveBytes", "markSaved", "newDocument"]) {
    assert(new RegExp(`\\b${name}\\b`).test(ui), `structured-ui.js missing ${name}`);
  }
  const readme = (await read("README.md")).toString("utf8");
  assert(/JSON tree edit/i.test(readme) && /XML tree edit/i.test(readme) && /HTML tree edit/i.test(readme),
    "README does not describe JSON/XML/HTML tree edits");
  assert(/increments? 1-9|increment 9/i.test(readme), "README roadmap does not record increment 9");
  assert(/increment 8/i.test(readme), "README roadmap lost the XML increment 8 wording");
  assert(/increment 7/i.test(readme), "README roadmap lost the JSON increment 7 wording");
  assert(/source-splice/i.test(readme), "README does not describe source-splice editing");
  assert(/inert/i.test(readme), "README does not describe inert HTML");
  assert(/serializers and execution remain planned/i.test(readme), "README planned clause not narrowed to serializers/execution");
  assert(!/HTML remains source-edit only/i.test(readme), "README still says HTML remains source-edit only");
  assert(!/XML\/HTML tree editing and serializers remain planned/i.test(readme), "README still says XML/HTML tree editing is planned");
  assert(!/HTML tree edits, serializers, and execution remain planned/i.test(readme), "README still says HTML tree edits are planned");
  assert(!/Next release gate or Structured XML tree edits/i.test(readme), "README CSV decision point still points at delivered XML tree edits");
  const arch = (await read("docs/architecture.md")).toString("utf8");
  assert(arch.includes("structured-html-tree-edit.md#gate-evidence"), "architecture roadmap does not link the HTML tree-edit gate");
  assert(/increments? 1-9|increment 9/i.test(arch), "architecture roadmap does not record increment 9");
  assert(/serializers and execution remain planned/i.test(arch), "architecture trailing planned clause not narrowed to serializers/execution");
  assert(!/HTML tree edits, serializers, and execution remain planned/i.test(arch), "architecture still says HTML tree edits are planned");
  assert(arch.includes("structured-json-tree-edit.md#gate-evidence") && arch.includes("structured-xml-tree-edit.md#gate-evidence"),
    "architecture lost JSON or XML tree-edit gate links");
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
  assert(git(["cat-file", "-t", "refs/tags/v0.2.0"]) === "tag", "v0.2.0 is not an annotated tag");
  assert(git(["rev-parse", "v0.2.0^{commit}"]) === RELEASE_COMMIT, "v0.2.0 tag no longer peels to the release commit");
  try { execFileSync("git", ["merge-base", "--is-ancestor", "v0.2.0^{commit}", "HEAD"], { cwd: root }); }
  catch { throw Error("v0.2.0 release commit is not an ancestor of HEAD"); }
  assert((await read("VERSION")).toString("utf8") === "0.2.0\n", "VERSION is not 0.2.0");
  const releaseUnchanged = git(["diff", "--name-only", `${BASE}..HEAD`, "--", "docs/release.md", "docs/handoffs/release-0.2.0.md", "launcher", "scripts/package-mg3.mjs", "contracts"]).split(/\r?\n/).filter(Boolean);
  assert(releaseUnchanged.length === 0, `frozen release/launcher/contracts changed: ${JSON.stringify(releaseUnchanged)}`);
  return { requiredIds: required.length, manifestBound: true, adapterSha256: manifest.adapterSha256,
    sourceBytes: sourceBytes.length, derivedBytes: derivedBytes.length, releaseTagAncestor: true };
});

// ---------- live browser stage ----------
const fixtures = {
  "edit.json": Buffer.from('{\n  "a": 1,\n  "b": [2, 3],\n  "s": "old"\n}\n', "utf8"),
  "data.xml": Buffer.from('<?xml version="1.0"?><r a="1"><c>t</c></r>\n', "utf8"),
  "page.html": Buffer.from('<!DOCTYPE html>\n<html lang="en">\n<body><p title="a">old</p></body>\n</html>\n', "utf8"),
  "bom.html": Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('<!DOCTYPE html>\r\n<html lang="en">\r\n  <body><p title="a">old</p></body>\r\n</html>\r\n', "utf8")]),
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
    baseDir = await mkdtemp(path.join(tmpdir(), "html-tree-edit-"));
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
      const expectedBomHtml = '<!DOCTYPE html>\r\n<html lang="en">\r\n  <body><p title="a">old</p></body>\r\n</html>\r\n';
      const expectedBomSet = '<!DOCTYPE html>\r\n<html lang="en &amp; &quot;q&quot;">\r\n  <body><p title="a">old</p></body>\r\n</html>\r\n';

      // --- standalone page: HTML tree edits, errors, JSON/XML guards, inertness, regression ---
      activeStage = "page";
      const standalone = await context.newPage();
      standalone.setDefaultTimeout(25000);
      standalone.on("pageerror", (e) => errors.push("standalone: " + String(e).slice(0, 300)));
      await standalone.goto(app.peerOrigin + "/structured.html", { waitUntil: "load", timeout: 30000 });
      await standalone.waitForFunction(() => window.structuredStudio && typeof window.structuredStudio.setHtmlValue === "function" &&
        typeof window.structuredStudio.renameHtmlNode === "function" && typeof window.structuredStudio.addHtmlAttribute === "function" &&
        typeof window.structuredStudio.removeHtmlAttribute === "function" && typeof window.structuredStudio.removeHtmlNode === "function" &&
        typeof window.structuredStudio.setXmlValue === "function" && typeof window.structuredStudio.setJsonValue === "function", null, { timeout: 15000 });
      const stState = () => standalone.evaluate(() => window.structuredStudio.getState());
      await standalone.locator("#st-file").setInputFiles({ name: "bom.html", type: "text/html", buffer: fixtures["bom.html"] });
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.format === "html" && s.hadBom === true; }, null, { timeout: 15000 });
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/html/@lang"));
      await standalone.locator("#st-html-value").fill('en & "q"');
      await standalone.locator("#st-html-set-value").click();
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, expectedBomSet, { timeout: 15000 });
      let s = await stState();
      const statusAfterSet = await standalone.locator("#st-status").textContent();
      const sourceViewAfterSet = await standalone.locator("#st-source").evaluate((el) => el.textContent);
      check(ename, "standalone HTML set attribute preserves BOM/CRLF and untouched bytes; source view/status/dirty correct",
        s.source === expectedBomSet && s.hadBom === true && s.dirty === true &&
        /^HTML tree edit applied: \d+ nodes \(root document\)\.$/.test(statusAfterSet) && sourceViewAfterSet === expectedBomSet,
        { statusAfterSet, dirty: s.dirty, hadBom: s.hadBom });
      await standalone.evaluate(() => window.structuredStudio.markSaved());
      s = await stState();
      check(ename, "markSaved clears dirty after HTML tree edit", s.dirty === false, s.dirty);

      const hDoc = `<div title="1"><p>x</p><br><!--c--></div>`;
      const loadHtml = async (text) => {
        await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "html" }), text);
        await standalone.waitForFunction(() => { const st = window.structuredStudio.getState(); return st.loaded && st.format === "html" && st.dirty === false; }, null, { timeout: 10000 });
      };
      await loadHtml(hDoc);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/div"));
      await standalone.locator("#st-html-name").fill("section");
      await standalone.locator("#st-html-rename-node").click();
      const renameExpected = `<section title="1"><p>x</p><br><!--c--></section>`;
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, renameExpected, { timeout: 10000 });
      const renameState = await stState();
      await loadHtml(hDoc);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/div"));
      await standalone.locator("#st-html-name").fill("data-k");
      await standalone.locator("#st-html-value").fill("v");
      await standalone.locator("#st-html-add-attribute").click();
      const addExpected = `<div title="1" data-k="v"><p>x</p><br><!--c--></div>`;
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, addExpected, { timeout: 10000 });
      const addState = await stState();
      await loadHtml(hDoc);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/div/@title"));
      await standalone.locator("#st-html-remove-attribute").click();
      const removeAttrExpected = `<div><p>x</p><br><!--c--></div>`;
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, removeAttrExpected, { timeout: 10000 });
      const removeAttrState = await stState();
      await loadHtml(hDoc);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/div/br"));
      await standalone.locator("#st-html-remove-node").click();
      const removeNodeExpected = `<div title="1"><p>x</p><!--c--></div>`;
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, removeNodeExpected, { timeout: 10000 });
      const removeNodeState = await stState();
      await loadHtml(hDoc);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/div/comment()"));
      await standalone.locator("#st-html-value").fill("updated");
      await standalone.locator("#st-html-set-value").click();
      const commentExpected = `<div title="1"><p>x</p><br><!--updated--></div>`;
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, commentExpected, { timeout: 10000 });
      const commentState = await stState();
      check(ename, "HTML rename/add-attribute/remove-attribute/remove-node/comment-set buttons splice exact source and clear selection",
        renameState.source === renameExpected && renameState.selected === null && renameState.dirty === true &&
        addState.source === addExpected && addState.selected === null && addState.dirty === true &&
        removeAttrState.source === removeAttrExpected && removeAttrState.selected === null && removeAttrState.dirty === true &&
        removeNodeState.source === removeNodeExpected && removeNodeState.selected === null && removeNodeState.dirty === true &&
        commentState.source === commentExpected && commentState.selected === null && commentState.dirty === true,
        { renameState, addState, removeAttrState, removeNodeState, commentState });

      await loadHtml(`<html></html>`);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/html"));
      await standalone.locator("#st-html-remove-node").click();
      await standalone.waitForFunction(() => document.querySelector("#st-status")?.textContent === "HTML tree edit failed; the previous document is unchanged.", null, { timeout: 10000 });
      s = await stState();
      const rootErr = await standalone.locator("#st-error").textContent();
      check(ename, "HTML remove root is rejected without changing source/dirty/selection",
        s.source === `<html></html>` && s.dirty === false && s.selected === "$/html" && rootErr.length > 0, { s, rootErr });
      await loadHtml(`<div><p>x</p></div>`);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/div/p"));
      await standalone.locator("#st-html-remove-node").click();
      await standalone.waitForFunction(() => document.querySelector("#st-status")?.textContent === "HTML tree edit failed; the previous document is unchanged.", null, { timeout: 10000 });
      s = await stState();
      check(ename, "HTML remove element with text child is rejected unchanged",
        s.source === `<div><p>x</p></div>` && s.dirty === false && s.selected === "$/div/p", { s });
      await loadHtml(`<div><!--x--></div>`);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/div/comment()"));
      await standalone.locator("#st-html-value").fill("a-->b");
      await standalone.locator("#st-html-set-value").click();
      await standalone.waitForFunction(() => document.querySelector("#st-status")?.textContent === "HTML tree edit failed; the previous document is unchanged.", null, { timeout: 10000 });
      s = await stState();
      const commentErr = await standalone.locator("#st-error").textContent();
      check(ename, "invalid HTML comment value leaves document/dirty/selection unchanged with error",
        s.source === `<div><!--x--></div>` && s.dirty === false && s.selected === "$/div/comment()" && commentErr.length > 0, { s, commentErr });
      await loadHtml(hDoc);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/div"));
      await standalone.locator("#st-html-name").fill("1bad");
      await standalone.locator("#st-html-add-attribute").click();
      await standalone.waitForFunction(() => document.querySelector("#st-status")?.textContent === "HTML tree edit failed; the previous document is unchanged.", null, { timeout: 10000 });
      s = await stState();
      const nameErr = await standalone.locator("#st-error").textContent();
      check(ename, "invalid HTML attribute name leaves document/dirty/selection unchanged with error",
        s.source === hDoc && s.dirty === false && s.selected === "$/div" && nameErr.length > 0, { s, nameErr });

      // Inert HTML: script content stays data and never executes in the editor page.
      const inert = await standalone.evaluate(() => {
        const scriptHtml = '<div><script>window.__htmlTreeEditPwned = 1; document.body.appendChild(document.createElement("img")).src = "http://127.0.0.1:1/x.png";</script><style>body{color:red}</style></div>';
        window.structuredStudio.loadText(scriptHtml, { format: "html" });
        const scriptEdit = window.structuredStudio.setHtmlValue("$/div/script/text()", "window.__htmlTreeEditPwned = 2;");
        const styleEdit = window.structuredStudio.setHtmlValue("$/div/style/text()", "body{color:blue}");
        const st = window.structuredStudio.getState();
        return { scriptEdit, styleEdit, source: st.source, pwned: window.__htmlTreeEditPwned };
      });
      check(ename, "HTML script/style tree edits stay inert data and never execute",
        inert.scriptEdit?.ok === true && inert.styleEdit?.ok === true &&
        inert.source === `<div><script>window.__htmlTreeEditPwned = 2;</script><style>body{color:blue}</style></div>` &&
        inert.pwned === undefined, inert);

      const guards = await standalone.evaluate(() => {
        const jsonText = '{"a":1}\n';
        window.structuredStudio.loadText(jsonText, { format: "json" });
        const htmlOnJson = window.structuredStudio.setHtmlValue("$.a", "2");
        const afterJsonGuard = window.structuredStudio.getState();
        const jsonEdit = window.structuredStudio.setJsonValue("$.a", "2");
        const afterJson = window.structuredStudio.getState();
        const xmlText = '<r>t</r>';
        window.structuredStudio.loadText(xmlText, { format: "xml" });
        const htmlOnXml = window.structuredStudio.setHtmlValue("$/r", "x");
        const afterXmlGuard = window.structuredStudio.getState();
        const xmlEdit = window.structuredStudio.setXmlValue("$/r/text()", "u");
        const afterXml = window.structuredStudio.getState();
        const htmlText = '<!DOCTYPE html><html></html>\n';
        window.structuredStudio.loadText(htmlText, { format: "html" });
        const jsonOnHtml = window.structuredStudio.setJsonValue("$", "2");
        const xmlOnHtml = window.structuredStudio.setXmlValue("$", "2");
        const afterHtml = window.structuredStudio.getState();
        return { jsonText, htmlOnJson, afterJsonGuard, jsonEdit, afterJson, xmlText, htmlOnXml, afterXmlGuard,
          xmlEdit, afterXml, htmlText, jsonOnHtml, xmlOnHtml, afterHtml };
      });
      check(ename, "HTML-on-JSON/XML guards exact unchanged; JSON/XML tree edits still work and reject HTML",
        guards.htmlOnJson?.ok === false && /only available for HTML/i.test(guards.htmlOnJson.error.message || "") &&
        guards.afterJsonGuard.source === guards.jsonText && guards.jsonEdit?.ok === true && guards.afterJson.source === '{"a":2}\n' &&
        guards.htmlOnXml?.ok === false && /only available for HTML/i.test(guards.htmlOnXml.error.message || "") &&
        guards.afterXmlGuard.source === guards.xmlText && guards.xmlEdit?.ok === true && guards.afterXml.source === '<r>u</r>' &&
        guards.jsonOnHtml?.ok === false && /only available for JSON/i.test(guards.jsonOnHtml.error.message || "") &&
        guards.xmlOnHtml?.ok === false && /only available for XML/i.test(guards.xmlOnHtml.error.message || "") &&
        guards.afterHtml.source === guards.htmlText,
        guards);
      await standalone.close();
      outcomes.page = { bomCrlfPreserved: true, buttons: ["rename", "add-attribute", "remove-attribute", "remove-node", "set-value"],
        errorsUnchanged: true, jsonXmlGuards: true, inertHtml: true };

      // --- launcher edit + exact-byte save; XML/JSON guards and source editing preserved ---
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
      await open("page.html", "html");
      const beforeDisk = await readFile(path.join(ws, "page.html"));
      await frame().evaluate(() => window.structuredStudio.selectNode("$/html/@lang"));
      await frame().locator("#st-html-value").fill("fr");
      await frame().locator("#st-html-set-value").click();
      const editedExpected = '<!DOCTYPE html>\n<html lang="fr">\n<body><p title="a">old</p></body>\n</html>\n';
      await frame().waitForFunction((t) => window.structuredStudio.getState().source === t && window.structuredStudio.getState().dirty === true, editedExpected, { timeout: 15000 });
      await page.waitForFunction(() => (document.querySelector("#sst-dirty")?.textContent || "").includes("DIRTY"), null, { timeout: 15000 });
      check(ename, "HTML tree edit marks launcher pane dirty without writing disk",
        (await readFile(path.join(ws, "page.html"))).equals(beforeDisk) && downloads.length === 0, { downloads: downloads.length });
      await page.locator("#sst-save").click();
      await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").startsWith("Saved page.html:"), null, { timeout: 20000 });
      await page.waitForFunction(() => /clean/.test(document.querySelector("#sst-dirty")?.textContent || ""), null, { timeout: 15000 });
      const diskAfter = await readFile(path.join(ws, "page.html"));
      check(ename, "launcher Save writes exact spliced HTML bytes and reports clean",
        diskAfter.toString("utf8") === editedExpected && !(await frameState()).dirty, diskAfter.toString("utf8"));
      await open("data.xml", "xml");
      const xmlBefore = fixtures["data.xml"].toString("utf8");
      const xmlGuard = await frame().evaluate(() => ({ res: window.structuredStudio.setHtmlValue("$/r", "x"), source: window.structuredStudio.getState().source }));
      check(ename, "launcher XML document rejects HTML tree edit unchanged",
        xmlGuard.res && xmlGuard.res.ok === false && /only available for HTML/i.test(xmlGuard.res.error.message || "") && xmlGuard.source === xmlBefore, xmlGuard);
      await frame().locator("#st-edit").fill('<r a="2"><c>u</c></r>\n');
      await frame().locator("#st-apply-edit").click();
      await frame().waitForFunction(() => { const s = window.structuredStudio.getState(); return s.source === '<r a="2"><c>u</c></r>\n' && s.dirty === true; }, null, { timeout: 15000 });
      await page.locator("#sst-save").click();
      await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").startsWith("Saved data.xml:"), null, { timeout: 20000 });
      const xmlDisk = await readFile(path.join(ws, "data.xml"), "utf8");
      check(ename, "XML source editing remains available and saves exact text", xmlDisk === '<r a="2"><c>u</c></r>\n', xmlDisk);
      await open("edit.json", "json");
      const jsonBefore = fixtures["edit.json"].toString("utf8");
      const jsonGuard = await frame().evaluate(() => ({ res: window.structuredStudio.setHtmlValue("$.a", "2"), source: window.structuredStudio.getState().source }));
      check(ename, "launcher JSON document rejects HTML tree edit unchanged",
        jsonGuard.res && jsonGuard.res.ok === false && /only available for HTML/i.test(jsonGuard.res.error.message || "") && jsonGuard.source === jsonBefore, jsonGuard);
      await frame().locator("#st-edit").fill('{"changed":true}\n');
      await frame().locator("#st-apply-edit").click();
      await frame().waitForFunction(() => { const s = window.structuredStudio.getState(); return s.source === '{"changed":true}\n' && s.dirty === true; }, null, { timeout: 15000 });
      await page.locator("#sst-save").click();
      await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").startsWith("Saved edit.json:"), null, { timeout: 20000 });
      const jsonDisk = await readFile(path.join(ws, "edit.json"), "utf8");
      check(ename, "JSON source editing remains available and saves exact text", jsonDisk === '{"changed":true}\n', jsonDisk);
      check(ename, "no downloads/page errors in launcher stages", downloads.length === 0 && errors.length === 0, { downloads: downloads.length, errors });
      outcomes.launch = { dirtyBeforeSave: true, savedExact: true, xmlSourceEdit: true, jsonSourceEdit: true, xmlRejected: true, jsonRejected: true };
      outcomes.noPageErrors = errors.length === 0;
      allResults.engines[ename] = outcomes;
      await context.close();
      await browser.close();
      browser = null;
    }
    live = { status: "pass", results: allResults, launcher: { origin: app.origin, peerOrigin: app.peerOrigin } };
  } catch (e) {
    live = { status: "fail", reason: String(e && e.stack || e).slice(0, 2000), failedStage: activeStage, failedEngine: activeEngine, results: allResults };
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (child) { try { child.stdin.end(); } catch {} if (baseDir) await rm(baseDir, { recursive: true, force: true }).catch(() => undefined); }
    if (lines) lines.close();
  }
}

const browserRows = [
  ["SH-PAGE-01", "Standalone HTML tree editing: BOM/CRLF preserved, buttons, errors, JSON/XML guards, inertness, regression", "US-004, US-005, US-007", "page"],
  ["SH-LAUNCH-01", "Launcher HTML tree edit marks dirty, Save writes exact spliced bytes; XML/JSON guards/source editing preserved", "US-004, US-007", "launch"],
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
  skip("SH-BRW-01", "Chromium live behavior", "US-007", "browser battery not run (--browser omitted)");
  skip("SH-BRW-02", "Firefox live behavior", "US-007", "browser battery not run (--browser omitted)");
} else {
  for (const [id, name, req, key] of browserRows) {
    const values = Object.entries(live.results?.engines || {}).map(([engine, result]) => ({ engine, detail: result[key] }));
    const failedHere = live.status === "fail" && live.failedStage === key;
    const status = browserRowStatus(failedHere, values);
    row(id, name, req, status, status === "pass"
      ? Object.fromEntries(values.map((v) => [v.engine, v.detail]))
      : { reason: values.length === 0 ? (live.reason || "no browser engine produced a result") : failedHere ? live.reason : "required browser assertion not completed in both engines", failedEngine: live.failedEngine, completed: Object.fromEntries(values.filter((v) => v.detail).map((v) => [v.engine, v.detail])) });
  }
  for (const [id, name, key] of [["SH-BRW-01", "Chromium live behavior", "chromium"], ["SH-BRW-02", "Firefox live behavior", "firefox"]]) {
    const detail = live.results?.engines?.[key];
    const failedHere = live.status === "fail" && live.failedEngine === key;
    const status = detail ? "pass" : failedHere ? "fail" : "unrun";
    row(id, name, "US-007", status, status === "pass" ? { stages: Object.keys(detail), noPageErrors: detail.noPageErrors === true }
      : { reason: failedHere ? live.reason : (live.reason || "this engine did not complete"), failedStage: failedHere ? live.failedStage : undefined });
  }
}
report.live = live.status === "pass" ? { status: "pass" } : { status: live.status, reason: live.reason, failedStage: live.failedStage, failedEngine: live.failedEngine };

// ---------- package ----------
await run("SH-PKG-01", "Deterministic package and packaged Structured derivation/routes", "US-008", async () => {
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
  assert(a.manifest.version === "0.2.0", `manifest version ${a.manifest.version}`);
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
    assert(structuredText.includes('id="st-html-set-value"') && structuredText.includes('id="st-xml-set-value"') && structuredText.includes('id="st-json-set-value"'),
      "packaged Structured page missing tree-edit controls");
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
await run("SH-REG-01", "Accepted structured HTML/XML/JSON battery passes at this head with both browsers", "US-007", async () => {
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
await run("SH-SELF-02", "Worktree still clean; battery bytes tracked and unchanged", "US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  assert(status === "", `worktree became dirty during verification:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-html-tree-edit.mjs"]) === "scripts/check-structured-html-tree-edit.mjs", "battery is not tracked");
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, batterySha256: sha(await read("scripts/check-structured-html-tree-edit.mjs")) };
});

// ---------- report ----------
report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
const reportPath = path.join(out, "structured-html-tree-edit-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.blocked} blocked / ${report.summary.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(await readFile(reportPath))}`);
process.exit(hasFail ? 1 : 0);
