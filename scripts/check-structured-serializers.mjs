#!/usr/bin/env node
// Independent battery for Structured Studio canonical serializers and
// pretty-printer (US-007 increment 10). Authored by the Architect; core/UI/
// index/manifest/docs edits are coder-authored. Browser rows run only with
// --browser and a local Playwright module; every row that cannot run is
// recorded unrun.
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
const usage = "node scripts/check-structured-serializers.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser --playwright-module <path>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out || out === root ||
    out.startsWith(root + path.sep) || !opt["peer-root"] || !path.isAbsolute(opt["peer-root"])) {
  console.error(usage);
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const BASE = "3d47bd44f8a95b11d4adf3cda30a14c94386c4bf";
const RELEASE_COMMIT = "8ce4016896d97a9e2cbcd24510f9736275d2060c";
const AUTHORIZED = new Set([
  "workbenches/structured/index.html", "workbenches/structured/structured-ui.js",
  "workbenches/structured/structured-core.js", "adapters/structured/workbench-derivation.json",
  "workbenches/csv/csv-core.js", "workbenches/csv/csv-ui.js", "workbenches/csv/index.html", "adapters/csv/workbench-derivation.json",
  "README.md", "docs/architecture.md", "docs/handoffs/structured-serializers.md", "docs/handoffs/structured-json-schema.md", "docs/handoffs/structured-xml-schema.md", "docs/handoffs/csv-schema-validation.md",
  "scripts/check-structured-serializers.mjs", "scripts/check-structured-json-schema.mjs", "scripts/check-structured-xml-schema.mjs", "scripts/check-csv-schema-validation.mjs",
  "scripts/check-structured-launcher.mjs", "scripts/check-structured-editing.mjs",
  "scripts/check-structured-xml.mjs", "scripts/check-structured-html.mjs",
  "scripts/check-structured-xml-tree-edit.mjs", "scripts/check-structured-html-tree-edit.mjs",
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
  "docs/handoffs/structured-xml-tree-edit.md", "docs/handoffs/structured-html-tree-edit.md",
  "opencode.json", "package.json", ".gitattributes",
];

await mkdir(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));

const report = {
  kind: "Structured Studio canonical serializers and pretty-printer independent verification battery",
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
await run("SS-SELF-01", "Frozen identity, clean tree, exact scope, route and frozen-path boundary", "US-001, US-007", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean at start:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-serializers.mjs"]) === "scripts/check-structured-serializers.mjs",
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
    "README.md", "docs/architecture.md", "scripts/check-structured-serializers.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, changedPaths: changed, files };
});

// ---------- pure core canonical serializers ----------
await run("SS-CORE-01", "Pure canonical serializers exact output, idempotence, errors, and no mutation", "US-004, US-007", async () => {
  const c = await import(pathToFileURL(path.join(root, "workbenches/structured/structured-core.js")).href);
  for (const name of ["serializeJson", "serializeXml", "serializeHtml",
    "jsonSetValue", "xmlSetValue", "htmlSetValue"]) {
    assert(typeof c[name] === "function", `structured-core.js must export ${name}`);
  }
  const ok = (res, expected, label) => {
    assert(res && res.ok === true && typeof res.text === "string", `${label}: expected ok text, got ${JSON.stringify(res)}`);
    assert(res.text === expected, `${label}: text ${JSON.stringify(res.text)} != ${JSON.stringify(expected)}`);
  };
  const fail = (res, label, message) => {
    assert(res && res.ok === false && res.error && res.error.message === message,
      `${label}: expected failure ${JSON.stringify(message)}, got ${JSON.stringify(res)}`);
  };
  let cases = 0;
  const expectOk = (fn, expected, label) => { ok(fn(), expected, label); cases++; };
  const expectFail = (fn, label, message) => { fail(fn(), label, message); cases++; };

  // JSON canonical pretty-printing.
  const jsonIn = '{"b":2,"a":[1,"x",true,null,{"k":"v"}],"dup":1,"dup":2,"big":9007199254740993,"exp":1e2}';
  const jsonExpected = '{\n  "b": 2,\n  "a": [\n    1,\n    "x",\n    true,\n    null,\n    {\n      "k": "v"\n    }\n  ],\n  "dup": 1,\n  "dup": 2,\n  "big": 9007199254740993,\n  "exp": 1e2\n}\n';
  expectOk(() => c.serializeJson(jsonIn), jsonExpected, "JSON pretty object/array/duplicates/raw number lexemes");
  expectOk(() => c.serializeJson(" {} "), "{}\n", "JSON empty object");
  expectOk(() => c.serializeJson("[]"), "[]\n", "JSON empty array");
  expectOk(() => c.serializeJson('"x"'), '"x"\n', "JSON string scalar");
  expectOk(() => c.serializeJson("42"), "42\n", "JSON number scalar");
  expectOk(() => c.serializeJson("true"), "true\n", "JSON boolean scalar");
  expectOk(() => c.serializeJson("null"), "null\n", "JSON null scalar");
  expectOk(() => c.serializeJson('[{"a":{}},[]]'), '[\n  {\n    "a": {}\n  },\n  []\n]\n', "JSON nested empty containers");
  expectOk(() => c.serializeJson('{"a":"\\u0041\\u00e9\\n"}'), '{\n  "a": "A\u00e9\\n"\n}\n', "JSON string canonical escaping");
  expectOk(() => c.serializeJson('{"q":"say \\"hi\\""}'), '{\n  "q": "say \\"hi\\""\n}\n', "JSON escaped quote canonical");
  expectOk(() => c.serializeJson('\uFEFF{"a":1}'), '{\n  "a": 1\n}\n', "JSON leading BOM dropped");
  expectOk(() => c.serializeJson(jsonExpected), jsonExpected, "JSON serialization idempotent");
  expectFail(() => c.serializeJson(null), "JSON non-string source", "Input must be a string.");
  expectFail(() => c.serializeJson("{bad"), "JSON invalid source", "Document is not valid JSON.");

  // XML canonical pretty-printing.
  const xmlBlockIn = `<?xml version="1.0"?><!--c--><root xmlns:p="urn:x" a="1" b='two'><p:item id="x">text &amp; more</p:item><empty/><wrap><child/></wrap><note>keep &lt; &amp; &gt;</note><?pi data?></root>`;
  const xmlBlockExpected = `<?xml version="1.0"?>\n<!--c-->\n<root xmlns:p="urn:x" a="1" b="two">\n  <p:item id="x">text &amp; more</p:item>\n  <empty/>\n  <wrap>\n    <child/>\n  </wrap>\n  <note>keep &lt; &amp; &gt;</note>\n  <?pi data?>\n</root>\n`;
  expectOk(() => c.serializeXml(xmlBlockIn), xmlBlockExpected, "XML block pretty/indent/quote/self-closing/mixed-text canon");
  expectOk(() => c.serializeXml(`<root>before <b>bold</b> after <![CDATA[raw <x> & y]]><!--c--><?pi d?></root>`),
    `<root>before <b>bold</b> after <![CDATA[raw <x> & y]]><!--c--><?pi d?></root>\n`, "XML mixed content stays inline with CDATA/comment/PI");
  expectOk(() => c.serializeXml(`<root>\n  <a>  </a>\n  <b/>\n</root>`),
    `<root>\n  <a>  </a>\n  <b/>\n</root>\n`, "XML drops inter-element whitespace but preserves text-only whitespace");
  expectOk(() => c.serializeXml(`<r a='x &amp; "q" &lt; &gt; &apos;s&apos; &#9;&#10;&#13;'/>`),
    `<r a="x &amp; &quot;q&quot; &lt; &gt; &apos;s&apos; &#9;&#10;&#13;"/>\n`, "XML attribute escapes and double quotes");
  expectOk(() => c.serializeXml(`<?xml version="1.0"?><!DOCTYPE note SYSTEM "x"><!--top--><?pi?><r/>`),
    `<?xml version="1.0"?>\n<!DOCTYPE note SYSTEM "x">\n<!--top-->\n<?pi?>\n<r/>\n`, "XML top-level declaration/doctype/comment/PI/root order");
  expectOk(() => c.serializeXml(`<a x="1"></a>`), `<a x="1"/>\n`, "XML empty paired element becomes self-closing");
  expectOk(() => c.serializeXml(xmlBlockExpected), xmlBlockExpected, "XML serialization idempotent");
  expectFail(() => c.serializeXml(null), "XML non-string source", "Input must be a string.");
  expectFail(() => c.serializeXml("<root>"), "XML invalid source", "Document is not valid XML.");

  // HTML canonical pretty-printing.
  const htmlIn = `<!DOCTYPE html><!--top--><HTML LANG="en"><body><h1 id="t">Hi &amp; bye</h1><p>a <b>bold</b> c</p><br/><img src="x"/><div></div><script>if (a < 2 && b > 0) { x = "&"; }</script><style>body{color:red}</style><!--c--></body></HTML>`;
  const htmlExpected = `<!DOCTYPE html>\n<!--top-->\n<html lang="en">\n  <body>\n    <h1 id="t">Hi &amp; bye</h1>\n    <p>a <b>bold</b> c</p>\n    <br>\n    <img src="x">\n    <div></div>\n    <script>if (a < 2 && b > 0) { x = "&"; }</script>\n    <style>body{color:red}</style>\n    <!--c-->\n  </body>\n</html>\n`;
  expectOk(() => c.serializeHtml(htmlIn), htmlExpected, "HTML block pretty/void/raw-text/paired empty/lowercase canon");
  expectOk(() => c.serializeHtml(`<div title='a &amp; "b"' data-x=1 disabled></div>`),
    `<div title="a &amp; &quot;b&quot;" data-x="1" disabled=""></div>\n`, "HTML attributes quotes/unquoted/boolean canonical");
  expectOk(() => c.serializeHtml(`<div/>`), `<div></div>\n`, "HTML non-void self-closing becomes paired empty");
  expectOk(() => c.serializeHtml(`<br/>`), `<br>\n`, "HTML void self-closing drops slash");
  expectOk(() => c.serializeHtml(`<img />`), `<img>\n`, "HTML void with space self-closing drops slash");
  expectOk(() => c.serializeHtml(`<script></script>`), `<script></script>\n`, "HTML empty raw-text paired");
  expectOk(() => c.serializeHtml(`<div>  <span>x</span>  </div>`),
    `<div>\n  <span>x</span>\n</div>\n`, "HTML drops inter-element whitespace in block mode");
  expectOk(() => c.serializeHtml(`<p>  </p>`), `<p>  </p>\n`, "HTML preserves whitespace-only text");
  expectOk(() => c.serializeHtml(`<p>a &amp; b &lt; c &gt; d &#13;</p>`),
    `<p>a &amp; b &lt; c &gt; d &#13;</p>\n`, "HTML text escapes and CR character reference");
  expectOk(() => c.serializeHtml(htmlExpected), htmlExpected, "HTML serialization idempotent");
  expectFail(() => c.serializeHtml(null), "HTML non-string source", "Input must be a string.");
  expectFail(() => c.serializeHtml(`{"a":1}`), "HTML invalid source", "Document is not valid HTML.");

  // Existing tree-edit core behavior remains intact.
  assert(c.jsonSetValue('{"a":1}', "$.a", "2").ok === true && c.jsonSetValue('{"a":1}', "$.a", "2").source === '{"a":2}', "JSON core edit changed");
  assert(c.xmlSetValue('<r a="1"/>', "$/r/@a", "2").ok === true && c.xmlSetValue('<r a="1"/>', "$/r/@a", "2").source === '<r a="2"/>', "XML core edit changed");
  assert(c.htmlSetValue('<div a="1"></div>', "$/div/@a", "2").ok === true && c.htmlSetValue('<div a="1"></div>', "$/div/@a", "2").source === '<div a="2"></div>', "HTML core edit changed");
  return { cases, json: { canonical: true, idempotent: true, duplicates: true, rawNumbers: true },
    xml: { canonical: true, idempotent: true, mixedInline: true, emptySelfClosing: true },
    html: { canonical: true, idempotent: true, voidNoSlash: true, pairedEmpty: true, inertRawText: true } };
});

// ---------- static page/automation/docs wiring ----------
await run("SS-STATIC-01", "Page ids, automation exports, manifest binding, docs wiring, and release snapshot", "US-004, US-005, US-007", async () => {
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
    "st-html-remove-attribute", "st-html-remove-node", "st-serialize"];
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
    "serializeDocument", "applyEdit", "saveBytes", "markSaved", "newDocument"]) {
    assert(new RegExp(`\\b${name}\\b`).test(ui), `structured-ui.js missing ${name}`);
  }
  for (const name of ["serializeJson", "serializeXml", "serializeHtml"]) {
    assert(new RegExp(`export\\s+function\\s+${name}\\b`).test(coreSrc), `structured-core.js missing export ${name}`);
  }
  const readme = (await read("README.md")).toString("utf8");
  assert(/JSON tree edit/i.test(readme) && /XML tree edit/i.test(readme) && /HTML tree edit/i.test(readme),
    "README lost JSON/XML/HTML tree-edit wording");
  assert(/serializ/i.test(readme) && /pretty-print/i.test(readme) && /canonical/i.test(readme),
    "README does not describe canonical serializers/pretty-printers");
  assert(/increments? 1-10|increment 10/i.test(readme), "README roadmap does not record increment 10");
  assert(/increment 9/i.test(readme) && /increment 8/i.test(readme) && /increment 7/i.test(readme),
    "README roadmap lost increment 7/8/9 wording");
  assert(/execution remains planned/i.test(readme), "README planned clause not narrowed to execution");
  assert(!/serializers and execution remain planned/i.test(readme), "README still says serializers are planned");
  assert(!/XML\/HTML serializers remain planned/i.test(readme), "README still says XML/HTML serializers are planned");
  const arch = (await read("docs/architecture.md")).toString("utf8");
  assert(arch.includes("structured-serializers.md#gate-evidence"), "architecture roadmap does not link the serializers gate");
  assert(/increments? 1-10|increment 10/i.test(arch), "architecture roadmap does not record increment 10");
  assert(/execution remains planned/i.test(arch), "architecture planned clause not narrowed to execution");
  assert(!/serializers and execution remain planned/i.test(arch), "architecture still says serializers are planned");
  assert(arch.includes("structured-json-tree-edit.md#gate-evidence") && arch.includes("structured-xml-tree-edit.md#gate-evidence") &&
    arch.includes("structured-html-tree-edit.md#gate-evidence"), "architecture lost JSON/XML/HTML tree-edit gate links");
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
  "compact.json": Buffer.from('{"b":2,"a":[1,"x"]}', "utf8"),
  "compact.xml": Buffer.from('<?xml version="1.0"?><root><a>1</a><empty></empty></root>', "utf8"),
  "compact.html": Buffer.from('<!DOCTYPE html><html><body><br/><p>Hi &amp; bye</p></body></html>', "utf8"),
  "bom.json": Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{"z":1}', "utf8")]),
  "page.html": Buffer.from('<!DOCTYPE html><html><body><br/><p>Hi &amp; bye</p></body></html>', "utf8"),
};
const resetWorkspace = async (ws) => {
  for (const entry of await readdir(ws)) await rm(path.join(ws, entry), { recursive: true, force: true });
  for (const [name, bytes] of Object.entries(fixtures)) await writeFile(path.join(ws, name), bytes);
};
const compactJsonExpected = '{\n  "b": 2,\n  "a": [\n    1,\n    "x"\n  ]\n}\n';
const compactXmlExpected = '<?xml version="1.0"?>\n<root>\n  <a>1</a>\n  <empty/>\n</root>\n';
const compactHtmlExpected = '<!DOCTYPE html>\n<html>\n  <body>\n    <br>\n    <p>Hi &amp; bye</p>\n  </body>\n</html>\n';

let live = { status: "unrun", reason: "browser battery not requested" };
if (opt.browser) {
  const allResults = { engines: {} };
  let activeEngine = null, activeStage = "setup";
  let browser = null, child = null, lines = null, baseDir = null;
  try {
    if (!opt["playwright-module"]) throw Error("--browser requires --playwright-module");
    const pw = await import(pathToFileURL(path.resolve(opt["playwright-module"])).href);
    baseDir = await mkdtemp(path.join(tmpdir(), "structured-serializers-"));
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

      // --- standalone page: serializer controls, states, BOM, failure, inertness ---
      activeStage = "page";
      const standalone = await context.newPage();
      standalone.setDefaultTimeout(25000);
      standalone.on("pageerror", (e) => errors.push("standalone: " + String(e).slice(0, 300)));
      await standalone.goto(app.peerOrigin + "/structured.html", { waitUntil: "load", timeout: 30000 });
      await standalone.waitForFunction(() => window.structuredStudio && typeof window.structuredStudio.serializeDocument === "function" &&
        typeof window.structuredStudio.setJsonValue === "function" && typeof window.structuredStudio.setXmlValue === "function" &&
        typeof window.structuredStudio.setHtmlValue === "function", null, { timeout: 15000 });
      const stState = () => standalone.evaluate(() => window.structuredStudio.getState());
      const noDoc = await standalone.evaluate(() => {
        const res = window.structuredStudio.serializeDocument();
        const st = window.structuredStudio.getState();
        return { res, st, status: document.querySelector("#st-status")?.textContent, error: document.querySelector("#st-error")?.textContent };
      });
      check(ename, "standalone serializeDocument with no document fails cleanly unchanged",
        noDoc.res?.ok === false && noDoc.res.error?.message === "No document loaded." &&
        noDoc.st?.loaded === false && noDoc.st.source === "" &&
        noDoc.status === "Serialization failed; the previous document is unchanged." &&
        noDoc.error === "No document loaded.", noDoc);

      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "json" }), fixtures["compact.json"].toString("utf8"));
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.format === "json" && s.dirty === false; }, null, { timeout: 10000 });
      await standalone.evaluate(() => { window.structuredStudio.selectNode("$.a"); window.structuredStudio.filterVariables("b", "all"); });
      await standalone.locator("#st-serialize").click();
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, compactJsonExpected, { timeout: 15000 });
      let s = await stState();
      const jsonStatus = await standalone.locator("#st-status").textContent();
      const jsonSourceView = await standalone.locator("#st-source").evaluate((el) => el.textContent);
      const jsonEditor = await standalone.locator("#st-edit").inputValue();
      check(ename, "standalone JSON serialize adopts exact canonical source, status/dirty/editor/selection/filters correct",
        s.source === compactJsonExpected && s.dirty === true && s.format === "json" && s.selected === null &&
        s.error === null && /^Document serialized: \d+ nodes \(root object\)\.$/.test(jsonStatus) &&
        jsonSourceView === compactJsonExpected && jsonEditor === compactJsonExpected, { s, jsonStatus });
      await standalone.evaluate(() => window.structuredStudio.markSaved());
      s = await stState();
      check(ename, "markSaved clears dirty after serialization", s.dirty === false, s.dirty);

      await standalone.locator("#st-file").setInputFiles({ name: "bom.json", type: "application/json", buffer: fixtures["bom.json"] });
      await standalone.waitForFunction(() => { const st = window.structuredStudio.getState(); return st.loaded && st.format === "json" && st.hadBom === true; }, null, { timeout: 15000 });
      await standalone.locator("#st-serialize").click();
      const bomExpected = '{\n  "z": 1\n}\n';
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, bomExpected, { timeout: 15000 });
      const bom = await standalone.evaluate(() => {
        const st = window.structuredStudio.getState();
        const bytes = window.structuredStudio.saveBytes();
        return { st, bytes: bytes && bytes.ok ? Array.from(bytes.bytes) : null };
      });
      check(ename, "standalone BOM JSON serialization preserves hadBom and saveBytes re-adds BOM",
        bom.st.source === bomExpected && bom.st.hadBom === true && bom.st.dirty === true &&
        bom.bytes && bom.bytes.slice(0, 3).join(",") === "239,187,191" &&
        Buffer.from(bom.bytes.slice(3)).toString("utf8") === bomExpected, { hadBom: bom.st.hadBom, first: bom.bytes && bom.bytes.slice(0, 3) });

      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "xml" }), fixtures["compact.xml"].toString("utf8"));
      await standalone.waitForFunction(() => { const st = window.structuredStudio.getState(); return st.loaded && st.format === "xml" && st.dirty === false; }, null, { timeout: 10000 });
      await standalone.locator("#st-serialize").click();
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, compactXmlExpected, { timeout: 15000 });
      s = await stState();
      const xmlStatus = await standalone.locator("#st-status").textContent();
      const xmlEditor = await standalone.locator("#st-edit").inputValue();
      const xmlView = await standalone.locator("#st-source").evaluate((el) => el.textContent);
      check(ename, "standalone XML serialize produces exact canonical two-space text and status",
        s.source === compactXmlExpected && s.dirty === true && s.format === "xml" && s.selected === null &&
        /^Document serialized: \d+ nodes \(root document\)\.$/.test(xmlStatus) &&
        xmlEditor === compactXmlExpected && xmlView === compactXmlExpected, { s, xmlStatus });
      const xmlAgain = await standalone.evaluate(() => window.structuredStudio.serializeDocument());
      s = await stState();
      check(ename, "standalone XML re-serialization is idempotent", xmlAgain?.ok === true && s.source === compactXmlExpected, { xmlAgain, s });

      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "html" }), fixtures["compact.html"].toString("utf8"));
      await standalone.waitForFunction(() => { const st = window.structuredStudio.getState(); return st.loaded && st.format === "html" && st.dirty === false; }, null, { timeout: 10000 });
      await standalone.locator("#st-serialize").click();
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, compactHtmlExpected, { timeout: 15000 });
      s = await stState();
      const htmlStatus = await standalone.locator("#st-status").textContent();
      check(ename, "standalone HTML serialize produces exact canonical two-space text and status",
        s.source === compactHtmlExpected && s.dirty === true && s.format === "html" && s.selected === null &&
        /^Document serialized: \d+ nodes \(root document\)\.$/.test(htmlStatus), { s, htmlStatus });

      const inertHtml = '<!DOCTYPE html><html><body><script>window.__serializerPwned=1;</script><style>body{color:red}</style></body></html>';
      await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "html" }), inertHtml);
      await standalone.waitForFunction(() => { const st = window.structuredStudio.getState(); return st.loaded && st.format === "html" && st.dirty === false; }, null, { timeout: 10000 });
      await standalone.locator("#st-serialize").click();
      const inertExpected = '<!DOCTYPE html>\n<html>\n  <body>\n    <script>window.__serializerPwned=1;</script>\n    <style>body{color:red}</style>\n  </body>\n</html>\n';
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, inertExpected, { timeout: 15000 });
      const inert = await standalone.evaluate(() => ({ source: window.structuredStudio.getState().source, pwned: window.__serializerPwned }));
      check(ename, "standalone HTML serialization keeps script/style inert and never executes",
        inert.source === inertExpected && inert.pwned === undefined, inert);
      await standalone.close();
      outcomes.page = { noDocFailure: true, json: true, xml: true, html: true, bomPreserved: true,
        idempotent: true, inertHtml: true };

      // --- launcher serialize -> dirty without disk write -> Save exact canonical bytes ---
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
      await open("compact.xml", "xml");
      const beforeDisk = await readFile(path.join(ws, "compact.xml"));
      await frame().locator("#st-serialize").click();
      await frame().waitForFunction((t) => window.structuredStudio.getState().source === t && window.structuredStudio.getState().dirty === true, compactXmlExpected, { timeout: 15000 });
      await page.waitForFunction(() => (document.querySelector("#sst-dirty")?.textContent || "").includes("DIRTY"), null, { timeout: 15000 });
      check(ename, "launcher serialize marks dirty without writing disk",
        (await readFile(path.join(ws, "compact.xml"))).equals(beforeDisk) && downloads.length === 0, { downloads: downloads.length });
      await page.locator("#sst-save").click();
      await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").startsWith("Saved compact.xml:"), null, { timeout: 20000 });
      await page.waitForFunction(() => /clean/.test(document.querySelector("#sst-dirty")?.textContent || ""), null, { timeout: 15000 });
      const diskAfter = await readFile(path.join(ws, "compact.xml"), "utf8");
      check(ename, "launcher Save writes exact canonical XML bytes and reports clean",
        diskAfter === compactXmlExpected && !(await frameState()).dirty, diskAfter);

      // Existing source editing/save still works after serialization.
      await open("edit.json", "json");
      await frame().locator("#st-edit").fill('{"changed":true}\n');
      await frame().locator("#st-apply-edit").click();
      await frame().waitForFunction(() => { const s = window.structuredStudio.getState(); return s.source === '{"changed":true}\n' && s.dirty === true; }, null, { timeout: 15000 });
      await page.locator("#sst-save").click();
      await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").startsWith("Saved edit.json:"), null, { timeout: 20000 });
      const jsonDisk = await readFile(path.join(ws, "edit.json"), "utf8");
      check(ename, "source editing remains available and saves exact text", jsonDisk === '{"changed":true}\n', jsonDisk);
      check(ename, "no downloads/page errors in launcher stages", downloads.length === 0 && errors.length === 0, { downloads: downloads.length, errors });
      outcomes.launch = { dirtyBeforeSave: true, savedExact: true, sourceEditPreserved: true };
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
  ["SS-PAGE-01", "Standalone canonical serialization: JSON/XML/HTML exact output, dirty/BOM, no document failure, inertness", "US-004, US-005, US-007", "page"],
  ["SS-LAUNCH-01", "Launcher serializer marks dirty, Save writes exact canonical bytes; source editing preserved", "US-004, US-007", "launch"],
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
  skip("SS-BRW-01", "Chromium live behavior", "US-007", "browser battery not run (--browser omitted)");
  skip("SS-BRW-02", "Firefox live behavior", "US-007", "browser battery not run (--browser omitted)");
} else {
  for (const [id, name, req, key] of browserRows) {
    const values = Object.entries(live.results?.engines || {}).map(([engine, result]) => ({ engine, detail: result[key] }));
    const failedHere = live.status === "fail" && live.failedStage === key;
    const status = browserRowStatus(failedHere, values);
    row(id, name, req, status, status === "pass"
      ? Object.fromEntries(values.map((v) => [v.engine, v.detail]))
      : { reason: values.length === 0 ? (live.reason || "no browser engine produced a result") : failedHere ? live.reason : "required browser assertion not completed in both engines", failedEngine: live.failedEngine, completed: Object.fromEntries(values.filter((v) => v.detail).map((v) => [v.engine, v.detail])) });
  }
  for (const [id, name, key] of [["SS-BRW-01", "Chromium live behavior", "chromium"], ["SS-BRW-02", "Firefox live behavior", "firefox"]]) {
    const detail = live.results?.engines?.[key];
    const failedHere = live.status === "fail" && live.failedEngine === key;
    const status = detail ? "pass" : failedHere ? "fail" : "unrun";
    row(id, name, "US-007", status, status === "pass" ? { stages: Object.keys(detail), noPageErrors: detail.noPageErrors === true }
      : { reason: failedHere ? live.reason : (live.reason || "this engine did not complete"), failedStage: failedHere ? live.failedStage : undefined });
  }
}
report.live = live.status === "pass" ? { status: "pass" } : { status: live.status, reason: live.reason, failedStage: live.failedStage, failedEngine: live.failedEngine };

// ---------- package ----------
await run("SS-PKG-01", "Deterministic package and packaged Structured derivation/routes", "US-008", async () => {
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
    for (const id of ["st-serialize", "st-html-set-value", "st-xml-set-value", "st-json-set-value"]) {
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
await run("SS-REG-01", "Accepted structured HTML/XML/JSON battery passes at this head with both browsers", "US-007", async () => {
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
await run("SS-SELF-02", "Worktree still clean; battery bytes tracked and unchanged", "US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  assert(status === "", `worktree became dirty during verification:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-serializers.mjs"]) === "scripts/check-structured-serializers.mjs", "battery is not tracked");
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, batterySha256: sha(await read("scripts/check-structured-serializers.mjs")) };
});

// ---------- report ----------
report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
const reportPath = path.join(out, "structured-serializers-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.blocked} blocked / ${report.summary.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(await readFile(reportPath))}`);
process.exit(hasFail ? 1 : 0);
