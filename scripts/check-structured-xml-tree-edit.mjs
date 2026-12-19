#!/usr/bin/env node
// Independent battery for Structured Studio XML tree editing (US-007
// increment 8). Authored by the Architect; core/UI/index/manifest/docs edits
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
const usage = "node scripts/check-structured-xml-tree-edit.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser --playwright-module <path>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out || out === root ||
    out.startsWith(root + path.sep) || !opt["peer-root"] || !path.isAbsolute(opt["peer-root"])) {
  console.error(usage);
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const BASE = "f80d0f35179f01aff90dda516850395f33354256";
const RELEASE_COMMIT = "8ce4016896d97a9e2cbcd24510f9736275d2060c";
const AUTHORIZED = new Set([
  "workbenches/structured/index.html", "workbenches/structured/structured-ui.js",
  "workbenches/structured/structured-core.js", "adapters/structured/workbench-derivation.json",
  "workbenches/csv/csv-core.js", "workbenches/csv/csv-ui.js", "workbenches/csv/index.html", "adapters/csv/workbench-derivation.json",
  "README.md", "docs/architecture.md", "docs/handoffs/structured-xml-tree-edit.md", "docs/handoffs/structured-html-tree-edit.md", "docs/handoffs/structured-serializers.md", "docs/handoffs/structured-json-schema.md", "docs/handoffs/structured-xml-schema.md", "docs/handoffs/csv-schema-validation.md",
  "scripts/check-structured-xml-tree-edit.mjs", "scripts/check-structured-html-tree-edit.mjs", "scripts/check-structured-serializers.mjs", "scripts/check-structured-json-schema.mjs", "scripts/check-structured-xml-schema.mjs", "scripts/check-csv-schema-validation.mjs",
  "scripts/check-structured-launcher.mjs", "scripts/check-structured-editing.mjs",
  "scripts/check-structured-xml.mjs", "scripts/check-structured-html.mjs",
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
  "opencode.json", "package.json", ".gitattributes",
];

await mkdir(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));

const report = {
  kind: "Structured Studio XML tree editing independent verification battery",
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
await run("SX-SELF-01", "Frozen identity, clean tree, exact scope, route and frozen-path boundary", "US-001, US-007", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean at start:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-xml-tree-edit.mjs"]) === "scripts/check-structured-xml-tree-edit.mjs",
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
    "README.md", "docs/architecture.md", "scripts/check-structured-xml-tree-edit.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, changedPaths: changed, files };
});

// ---------- pure core XML edit functions ----------
await run("SX-CORE-01", "Pure XML source-splice core operations, exact byte preservation, validation, and fail-closed reparse", "US-004, US-007", async () => {
  const c = await import(pathToFileURL(path.join(root, "workbenches/structured/structured-core.js")).href);
  for (const name of ["xmlSetValue", "xmlRenameName", "xmlAddAttribute", "xmlRemoveAttribute", "xmlRemoveNode",
    "jsonSetValue", "jsonRenameKey", "jsonAddMember", "jsonAddItem", "jsonRemoveNode"]) {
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

  // Attribute set/rename/remove and element rename on a quote/attribute-rich fixture.
  const attrDoc = `<r a="1" b='two' c="3"/>`;
  expectOk(c.xmlSetValue(attrDoc, "$/r/@a", "x & < > \" ' \t\n\r"),
    `<r a="x &amp; &lt; &gt; &quot; &apos; &#9;&#10;&#13;" b='two' c="3"/>`, "set double-quoted attribute value");
  expectOk(c.xmlSetValue(attrDoc, "$/r/@b", "it's & \"q\""),
    `<r a="1" b='it&apos;s &amp; &quot;q&quot;' c="3"/>`, "set single-quoted attribute value preserving quote");
  expectOk(c.xmlRenameName(attrDoc, "$/r/@a", "alpha"), `<r alpha="1" b='two' c="3"/>`, "rename attribute");
  expectOk(c.xmlRenameName(attrDoc, "$/r", "x"), `<x a="1" b='two' c="3"/>`, "rename self-closing element");
  const paired = `<r a="1"><c>t</c></r>`;
  expectOk(c.xmlRenameName(paired, "$/r", "rooted"), `<rooted a="1"><c>t</c></rooted>`, "rename paired root element start and end tags");
  expectOk(c.xmlRenameName(paired, "$/r/c", "d"), `<r a="1"><d>t</d></r>`, "rename paired child element");
  expectOk(c.xmlRemoveAttribute(`<r a="1" b="2" c="3"/>`, "$/r/@a"), `<r b="2" c="3"/>`, "remove first attribute");
  expectOk(c.xmlRemoveAttribute(`<r a="1" b="2" c="3"/>`, "$/r/@b"), `<r a="1" c="3"/>`, "remove middle attribute");
  expectOk(c.xmlRemoveAttribute(`<r a="1" b="2" c="3"/>`, "$/r/@c"), `<r a="1" b="2"/>`, "remove last attribute");
  expectOk(c.xmlRemoveAttribute(`<r a="1"/>`, "$/r/@a"), `<r/>`, "remove only attribute");
  expectOk(c.xmlRemoveAttribute(`<r\r\n  a="1"\r\n  b="2"\r\n/>`, "$/r/@a"), `<r\r\n  b="2"\r\n/>`, "remove first attribute preserving CRLF spacing of remaining");
  expectOk(c.xmlRemoveAttribute(`<r\r\n  a="1"\r\n  b="2"\r\n/>`, "$/r/@b"), `<r\r\n  a="1"\r\n/>`, "remove later attribute preserving CRLF spacing");

  // Adding attributes: normal tag, empty/self-closing, whitespace self-closing, quoted ">".
  expectOk(c.xmlAddAttribute(attrDoc, "$/r", "d", `a & "b"`),
    `<r a="1" b='two' c="3" d="a &amp; &quot;b&quot;"/>`, "add attribute to self-closing element with quote-aware scan");
  expectOk(c.xmlAddAttribute(`<r/>`, "$/r", "n", "v"), `<r n="v"/>`, "add attribute to minimal self-closing element");
  expectOk(c.xmlAddAttribute(`<r />`, "$/r", "n", "v"), `<r  n="v"/>`, "add attribute before self-closing slash preserving existing space");
  expectOk(c.xmlAddAttribute(`<r a=">"/>`, "$/r", "b", "2"), `<r a=">" b="2"/>`, "add attribute with quoted > in existing attribute");
  expectOk(c.xmlAddAttribute(`<r a="1"></r>`, "$/r", "b", "2"), `<r a="1" b="2"></r>`, "add attribute to paired element");
  expectOk(c.xmlAddAttribute(`<r/>`, "$/r", "n", "1\n2"), `<r n="1&#10;2"/>`, "escape LF in added attribute value");
  expectFail(c.xmlAddAttribute(`<r a="1"/>`, "$/r", "a", "2"), "duplicate added attribute fails reparse", "Edited source is not valid XML.");
  expectFail(c.xmlAddAttribute(`<r/>`, "$/r", "1bad", "v"), "invalid attribute qname", "Attribute name must be a valid XML qualified name.");
  expectFail(c.xmlAddAttribute(attrDoc, "$/r/@a", "n", "v"), "add attribute to non-element", "Selected node is not an element.");
  expectFail(c.xmlAddAttribute(`<r/>`, "$/r", 5, "v"), "non-string attribute name", "Attribute name must be a string.");
  expectFail(c.xmlAddAttribute(`<r/>`, "$/r", "n", 5), "non-string attribute value", "Value must be a string.");
  expectFail(c.xmlAddAttribute(`<r/>`, "$/r", "n", "\u0001"), "forbidden control in added attribute fails reparse", "Edited source is not valid XML.");

  // Setting text, CDATA, comment, and processing-instruction values.
  expectOk(c.xmlSetValue(`<r>text &amp; old</r>\r\n`, "$/r/text()", "a < b & c > d"),
    `<r>a &lt; b &amp; c &gt; d</r>\r\n`, "set text value escaping & < > and preserving trailing CRLF");
  expectOk(c.xmlSetValue(`<r>text &amp; old</r>\r\n`, "$/r/text()", "x\ry"),
    `<r>x&#13;y</r>\r\n`, "set text value escaping CR as character reference");
  expectOk(c.xmlSetValue(`<r>text &amp; old</r>\r\n`, "$/r/text()", ""),
    `<r></r>\r\n`, "set text value empty");
  expectOk(c.xmlSetValue(`<r><![CDATA[old <tag> &]]></r>`, "$/r/cdata()", "new <ok> &"),
    `<r><![CDATA[new <ok> &]]></r>`, "set CDATA value literally");
  expectOk(c.xmlSetValue(`<r><![CDATA[old]]></r>`, "$/r/cdata()", ""),
    `<r><![CDATA[]]></r>`, "set CDATA value empty");
  expectFail(c.xmlSetValue(`<r><![CDATA[old]]></r>`, "$/r/cdata()", "a]]>b"), "CDATA closing sequence rejected", `CDATA value must not contain "]]>".`);
  const commentDoc = `<?xml version="1.0"?>\n<!-- old -->\n<r><!-- inner --></r>\n`;
  expectOk(c.xmlSetValue(commentDoc, "$/comment()", "top"),
    `<?xml version="1.0"?>\n<!--top-->\n<r><!-- inner --></r>\n`, "set top-level comment body");
  expectOk(c.xmlSetValue(commentDoc, "$/r/comment()", " x "),
    `<?xml version="1.0"?>\n<!-- old -->\n<r><!-- x --></r>\n`, "set inner comment body literally");
  expectFail(c.xmlSetValue(commentDoc, "$/r/comment()", "a--b"), "comment double hyphen rejected", `Comment value must not contain "--" or end with "-".`);
  expectFail(c.xmlSetValue(commentDoc, "$/r/comment()", "x-"), "comment trailing hyphen rejected", `Comment value must not contain "--" or end with "-".`);
  const piDoc = `<?xml version="1.0"?>\n<?pi old?>\n<r><?pi2 data?></r>\n`;
  expectOk(c.xmlSetValue(piDoc, "$/processing-instruction()", "next"),
    `<?xml version="1.0"?>\n<?pi next?>\n<r><?pi2 data?></r>\n`, "set top-level PI data");
  expectOk(c.xmlSetValue(piDoc, "$/r/processing-instruction()", ""),
    `<?xml version="1.0"?>\n<?pi old?>\n<r><?pi2?></r>\n`, "set inner PI data empty canonical");
  expectFail(c.xmlSetValue(piDoc, "$/r/processing-instruction()", "a?>b"), "PI closing sequence rejected", `Processing-instruction value must not contain "?>".`);

  // Removing text/CDATA/comment/PI/leaf elements and rejecting protected nodes.
  expectOk(c.xmlRemoveNode(`<r><leaf a="1"/><keep/></r>`, "$/r/leaf"), `<r><keep/></r>`, "remove leaf element with attribute");
  expectOk(c.xmlRemoveNode(`<r><leaf a="1"/><keep/></r>`, "$/r/keep"), `<r><leaf a="1"/></r>`, "remove trailing leaf element");
  expectOk(c.xmlRemoveNode(`<r>old</r>`, "$/r/text()"), `<r></r>`, "remove text node");
  expectOk(c.xmlRemoveNode(`<r><![CDATA[old]]></r>`, "$/r/cdata()"), `<r></r>`, "remove CDATA node");
  expectOk(c.xmlRemoveNode(`<!-- old --><r/>`, "$/comment()"), `<r/>`, "remove top-level comment");
  expectOk(c.xmlRemoveNode(`<?pi old?><r/>`, "$/processing-instruction()"), `<r/>`, "remove top-level processing instruction");
  expectFail(c.xmlRemoveNode(`<r><leaf/></r>`, "$/r"), "remove root element rejected", "The root element cannot be removed.");
  expectFail(c.xmlRemoveNode(`<r/>`, "$"), "remove document root rejected", "The document root cannot be removed.");
  expectFail(c.xmlRemoveNode(`<r><wrap><leaf/></wrap></r>`, "$/r/wrap"), "remove element with child rejected", "Only elements without children can be removed.");
  expectFail(c.xmlRemoveNode(`<r><p>text</p></r>`, "$/r/p"), "remove element with text child rejected", "Only elements without children can be removed.");
  expectFail(c.xmlRemoveNode(`<r><p><!--c--></p></r>`, "$/r/p"), "remove element with comment child rejected", "Only elements without children can be removed.");
  expectFail(c.xmlRemoveNode(attrDoc, "$/r/@a"), "remove attribute through removeXmlNode rejected", "Attributes are removed with xmlRemoveAttribute.");
  expectFail(c.xmlRemoveNode(`<?xml version="1.0"?><r/>`, "$/declaration()"), "remove declaration rejected", "Only elements without children, text, CDATA, comments, and processing instructions can be removed.");
  expectFail(c.xmlRemoveNode(`<!DOCTYPE r><r/>`, "$/doctype()"), "remove doctype rejected", "Only elements without children, text, CDATA, comments, and processing instructions can be removed.");

  // BOM + CRLF preservation outside the spliced span.
  const bomDoc = `\uFEFF<?xml version="1.0"?>\r\n<r a="1">\r\n  <c>old</c>\r\n</r>\r\n`;
  expectOk(c.xmlSetValue(bomDoc, "$/r/@a", "2"),
    `\uFEFF<?xml version="1.0"?>\r\n<r a="2">\r\n  <c>old</c>\r\n</r>\r\n`, "set value preserves BOM and CRLF");
  expectOk(c.xmlRenameName(bomDoc, "$/r/c", "d"),
    `\uFEFF<?xml version="1.0"?>\r\n<r a="1">\r\n  <d>old</d>\r\n</r>\r\n`, "rename preserves BOM and CRLF");
  expectOk(c.xmlSetValue(bomDoc, "$/r/c/text()", "new\nline"),
    `\uFEFF<?xml version="1.0"?>\r\n<r a="1">\r\n  <c>new\nline</c>\r\n</r>\r\n`, "set text preserves surrounding BOM/CRLF");

  // Source/path/kind validation and fail-closed reparse.
  expectFail(c.xmlSetValue(null, "$", "x"), "non-string source", "Input must be a string.");
  expectFail(c.xmlSetValue(`<r>`, "$", "x"), "invalid XML source", "Document is not valid XML.");
  expectFail(c.xmlSetValue(`<r/>`, "$/nope", "x"), "missing path", "No node at path $/nope.");
  expectFail(c.xmlSetValue(`<r/>`, 5, "x"), "non-string path", "No node at path 5.");
  expectFail(c.xmlSetValue(`<r/>`, "$/r", 5), "non-string value", "Value must be a string.");
  expectFail(c.xmlSetValue(`<r/>`, "$/r", "x"), "set element value rejected", "Only attribute, text, CDATA, comment, and processing-instruction values can be edited.");
  expectFail(c.xmlSetValue(`<r/>`, "$", "x"), "set document value rejected", "Only attribute, text, CDATA, comment, and processing-instruction values can be edited.");
  expectFail(c.xmlSetValue(`<r>x</r>`, "$/r/text()", "\u0001"), "forbidden control in text fails reparse", "Edited source is not valid XML.");
  expectFail(c.xmlRenameName(`<r>x</r>`, "$/r/text()", "z"), "rename non-element", "Only element and attribute names can be renamed.");
  expectFail(c.xmlRenameName(`<r/>`, "$/r", 5), "rename non-string", "New name must be a string.");
  for (const bad of ["", "1x", "a b", "a:b:c", ":a", "a:", "a/b"]) {
    expectFail(c.xmlRenameName(`<r/>`, "$/r", bad), `invalid qname ${JSON.stringify(bad)}`,
      "New name must be a valid XML qualified name.");
  }
  expectFail(c.xmlRenameName(`<r><c/></r>`, "$/r/c", "q:x"), "undeclared prefix rename fails reparse", "Edited source is not valid XML.");
  expectFail(c.xmlRemoveAttribute(`<r/>`, "$/r"), "remove attribute on element rejected", "Only attribute nodes can be removed with xmlRemoveAttribute.");
  expectFail(c.xmlSetValue(attrDoc, "$/r/@a", "\u0001"), "forbidden control in attribute fails reparse", "Edited source is not valid XML.");

  // Existing JSON core behavior remains independent and intact.
  expectOk(c.jsonSetValue(`{"a":1}`, "$.a", "2"), `{"a":2}`, "existing JSON set value still works");
  expectFail(c.jsonSetValue(`<r/>`, "$", "1"), "existing JSON core rejects XML source", "Document is not valid JSON.");
  return { cases,
    preserved: ["BOM", "CRLF", "attribute quote style", "attribute order", "entity spelling", "comment/CDATA/PI spelling"] };
});

// ---------- static page/automation/docs wiring ----------
await run("SX-STATIC-01", "Page ids, automation exports, manifest binding, docs wiring, and release snapshot", "US-004, US-005, US-007", async () => {
  const html = (await read("workbenches/structured/index.html")).toString("utf8");
  const ui = (await read("workbenches/structured/structured-ui.js")).toString("utf8");
  const coreSrc = (await read("workbenches/structured/structured-core.js")).toString("utf8");
  const required = ["st-file", "st-input", "st-load-text", "st-source", "st-locate-source", "st-edit",
    "st-apply-edit", "st-error", "st-status", "st-summary", "st-tree", "st-tree-find", "st-tree-find-status",
    "st-inspector", "st-path", "st-copy-path", "st-name", "st-type", "st-value", "st-meta", "st-variables",
    "st-var-filter", "st-var-type", "st-format", "st-json-value", "st-json-key", "st-json-index",
    "st-json-set-value", "st-json-rename-key", "st-json-add-member", "st-json-add-item", "st-json-remove",
    "st-xml-value", "st-xml-name", "st-xml-set-value", "st-xml-rename-node", "st-xml-add-attribute",
    "st-xml-remove-attribute", "st-xml-remove-node"];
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
    "applyEdit", "saveBytes", "markSaved", "newDocument"]) {
    assert(new RegExp(`\\b${name}\\b`).test(ui), `structured-ui.js missing ${name}`);
  }
  const readme = (await read("README.md")).toString("utf8");
  assert(/JSON tree edit/i.test(readme) && /XML tree edit/i.test(readme), "README does not describe JSON and XML tree edits");
  assert(/increments? 1-8|increment 8/i.test(readme), "README roadmap does not record increment 8");
  assert(/increment 7/i.test(readme), "README roadmap lost the JSON increment 7 wording");
  assert(/source-splice/i.test(readme), "README does not describe XML source-splice editing");
  assert(!/XML\/HTML tree editing and serializers remain planned/i.test(readme), "README still says XML/HTML tree editing is planned");
  assert(!/tree edits and serializers remain planned/i.test(readme), "README still says tree edits are wholly planned");
  const arch = (await read("docs/architecture.md")).toString("utf8");
  assert(arch.includes("structured-xml-tree-edit.md#gate-evidence"), "architecture roadmap does not link the XML tree-edit gate");
  assert(/increments? 1-8|increment 8/i.test(arch), "architecture roadmap does not record increment 8");
  assert(/HTML tree edits, serializers, and execution remain planned/i.test(arch), "architecture trailing planned clause not narrowed to HTML");
  assert(arch.includes("structured-json-tree-edit.md#gate-evidence"), "architecture lost the JSON tree-edit gate link");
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
  "bom.xml": Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('<?xml version="1.0"?>\r\n<r a="1">\r\n  <c>old &amp; x</c>\r\n</r>\r\n', "utf8")]),
  "page.html": Buffer.from('<!DOCTYPE html><html><body><h1 id="t">Hi</h1></body></html>\n', "utf8"),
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
    baseDir = await mkdtemp(path.join(tmpdir(), "xml-tree-edit-"));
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
      const expectedBomXml = '<?xml version="1.0"?>\r\n<r a="1">\r\n  <c>old &amp; x</c>\r\n</r>\r\n';
      const expectedBomSet = '<?xml version="1.0"?>\r\n<r a="2 &amp; &quot;q&quot;">\r\n  <c>old &amp; x</c>\r\n</r>\r\n';

      // --- standalone page: XML tree edits, errors, JSON/HTML guards, JSON regression ---
      activeStage = "page";
      const standalone = await context.newPage();
      standalone.setDefaultTimeout(25000);
      standalone.on("pageerror", (e) => errors.push("standalone: " + String(e).slice(0, 300)));
      await standalone.goto(app.peerOrigin + "/structured.html", { waitUntil: "load", timeout: 30000 });
      await standalone.waitForFunction(() => window.structuredStudio && typeof window.structuredStudio.setXmlValue === "function" &&
        typeof window.structuredStudio.renameXmlNode === "function" && typeof window.structuredStudio.addXmlAttribute === "function" &&
        typeof window.structuredStudio.removeXmlAttribute === "function" && typeof window.structuredStudio.removeXmlNode === "function" &&
        typeof window.structuredStudio.setJsonValue === "function", null, { timeout: 15000 });
      const stState = () => standalone.evaluate(() => window.structuredStudio.getState());
      await standalone.locator("#st-file").setInputFiles({ name: "bom.xml", type: "application/xml", buffer: fixtures["bom.xml"] });
      await standalone.waitForFunction(() => { const s = window.structuredStudio.getState(); return s.loaded && s.format === "xml" && s.hadBom === true; }, null, { timeout: 15000 });
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/r/@a"));
      await standalone.locator("#st-xml-value").fill('2 & "q"');
      await standalone.locator("#st-xml-set-value").click();
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, expectedBomSet, { timeout: 15000 });
      let s = await stState();
      const statusAfterSet = await standalone.locator("#st-status").textContent();
      const sourceViewAfterSet = await standalone.locator("#st-source").evaluate((el) => el.textContent);
      check(ename, "standalone XML set value preserves BOM/CRLF and untouched bytes; source view/status/dirty correct",
        s.source === expectedBomSet && s.hadBom === true && s.dirty === true &&
        /^XML tree edit applied: \d+ nodes \(root document\)\.$/.test(statusAfterSet) && sourceViewAfterSet === expectedBomSet,
        { statusAfterSet, dirty: s.dirty, hadBom: s.hadBom });
      await standalone.evaluate(() => window.structuredStudio.markSaved());
      s = await stState();
      check(ename, "markSaved clears dirty after XML tree edit", s.dirty === false, s.dirty);

      const xDoc = `<r a="1" b="2"><leaf/></r>`;
      const loadXml = async (text) => {
        await standalone.evaluate((t) => window.structuredStudio.loadText(t, { format: "xml" }), text);
        await standalone.waitForFunction(() => { const st = window.structuredStudio.getState(); return st.loaded && st.format === "xml" && st.dirty === false; }, null, { timeout: 10000 });
      };
      await loadXml(xDoc);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/r"));
      await standalone.locator("#st-xml-name").fill("rooted");
      await standalone.locator("#st-xml-rename-node").click();
      const renameExpected = `<rooted a="1" b="2"><leaf/></rooted>`;
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, renameExpected, { timeout: 10000 });
      const renameState = await stState();
      await loadXml(xDoc);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/r"));
      await standalone.locator("#st-xml-name").fill("c");
      await standalone.locator("#st-xml-value").fill("v");
      await standalone.locator("#st-xml-add-attribute").click();
      const addExpected = `<r a="1" b="2" c="v"><leaf/></r>`;
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, addExpected, { timeout: 10000 });
      const addState = await stState();
      await loadXml(xDoc);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/r/@b"));
      await standalone.locator("#st-xml-remove-attribute").click();
      const removeAttrExpected = `<r a="1"><leaf/></r>`;
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, removeAttrExpected, { timeout: 10000 });
      const removeAttrState = await stState();
      await loadXml(xDoc);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/r/leaf"));
      await standalone.locator("#st-xml-remove-node").click();
      const removeNodeExpected = `<r a="1" b="2"></r>`;
      await standalone.waitForFunction((t) => window.structuredStudio.getState().source === t, removeNodeExpected, { timeout: 10000 });
      const removeNodeState = await stState();
      check(ename, "XML rename/add-attribute/remove-attribute/remove-node buttons splice exact source and clear selection",
        renameState.source === renameExpected && renameState.selected === null && renameState.dirty === true &&
        addState.source === addExpected && addState.selected === null && addState.dirty === true &&
        removeAttrState.source === removeAttrExpected && removeAttrState.selected === null && removeAttrState.dirty === true &&
        removeNodeState.source === removeNodeExpected && removeNodeState.selected === null && removeNodeState.dirty === true,
        { renameState, addState, removeAttrState, removeNodeState });

      await loadXml(`<r><leaf/></r>`);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/r"));
      await standalone.locator("#st-xml-remove-node").click();
      await standalone.waitForFunction(() => document.querySelector("#st-status")?.textContent === "XML tree edit failed; the previous document is unchanged.", null, { timeout: 10000 });
      s = await stState();
      const rootErr = await standalone.locator("#st-error").textContent();
      check(ename, "XML remove root is rejected without changing source/dirty/selection",
        s.source === `<r><leaf/></r>` && s.dirty === false && s.selected === "$/r" && rootErr.length > 0, { s, rootErr });
      await loadXml(`<r><!--x--></r>`);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/r/comment()"));
      await standalone.locator("#st-xml-value").fill("a--b");
      await standalone.locator("#st-xml-set-value").click();
      await standalone.waitForFunction(() => document.querySelector("#st-status")?.textContent === "XML tree edit failed; the previous document is unchanged.", null, { timeout: 10000 });
      s = await stState();
      const commentErr = await standalone.locator("#st-error").textContent();
      check(ename, "invalid XML comment value leaves document/dirty/selection unchanged with error",
        s.source === `<r><!--x--></r>` && s.dirty === false && s.selected === "$/r/comment()" && commentErr.length > 0, { s, commentErr });
      await loadXml(xDoc);
      await standalone.evaluate(() => window.structuredStudio.selectNode("$/r"));
      await standalone.locator("#st-xml-name").fill("1bad");
      await standalone.locator("#st-xml-add-attribute").click();
      await standalone.waitForFunction(() => document.querySelector("#st-status")?.textContent === "XML tree edit failed; the previous document is unchanged.", null, { timeout: 10000 });
      s = await stState();
      const nameErr = await standalone.locator("#st-error").textContent();
      check(ename, "invalid XML attribute qname leaves document/dirty/selection unchanged with error",
        s.source === xDoc && s.dirty === false && s.selected === "$/r" && nameErr.length > 0, { s, nameErr });

      const guards = await standalone.evaluate(() => {
        const jsonText = '{"a":1}\n';
        window.structuredStudio.loadText(jsonText, { format: "json" });
        const xmlOnJson = window.structuredStudio.setXmlValue("$.a", "2");
        const afterGuard = window.structuredStudio.getState();
        const jsonEdit = window.structuredStudio.setJsonValue("$.a", "2");
        const afterJson = window.structuredStudio.getState();
        const htmlText = '<!DOCTYPE html><html></html>\n';
        window.structuredStudio.loadText(htmlText, { format: "html" });
        const xmlOnHtml = window.structuredStudio.setXmlValue("$", "x");
        const afterHtml = window.structuredStudio.getState();
        const xmlText = '<r>t</r>';
        window.structuredStudio.loadText(xmlText, { format: "xml" });
        const jsonOnXml = window.structuredStudio.setJsonValue("$", "2");
        const afterXml = window.structuredStudio.getState();
        return { jsonText, afterGuard, xmlOnJson, jsonEdit, afterJson, htmlText, xmlOnHtml, afterHtml,
          xmlText, jsonOnXml, afterXml };
      });
      check(ename, "XML-on-JSON and XML-on-HTML guards exact unchanged; existing JSON tree edit/guard still works",
        guards.xmlOnJson?.ok === false && /only available for XML/i.test(guards.xmlOnJson.error.message || "") &&
        guards.afterGuard.source === guards.jsonText && guards.afterGuard.format === "json" &&
        guards.jsonEdit?.ok === true && guards.afterJson.source === '{"a":2}\n' &&
        guards.xmlOnHtml?.ok === false && /only available for XML/i.test(guards.xmlOnHtml.error.message || "") &&
        guards.afterHtml.source === guards.htmlText &&
        guards.jsonOnXml?.ok === false && /only available for JSON/i.test(guards.jsonOnXml.error.message || "") &&
        guards.afterXml.source === guards.xmlText,
        guards);
      await standalone.close();
      outcomes.page = { bomCrlfPreserved: true, buttons: ["rename", "add-attribute", "remove-attribute", "remove-node", "set-value"],
        errorsUnchanged: true, jsonHtmlGuards: true, jsonRegression: true };

      // --- launcher edit + exact-byte save; JSON guard and source editing preserved ---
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
      await open("data.xml", "xml");
      const beforeDisk = await readFile(path.join(ws, "data.xml"));
      await frame().evaluate(() => window.structuredStudio.selectNode("$/r/@a"));
      await frame().locator("#st-xml-value").fill("2");
      await frame().locator("#st-xml-set-value").click();
      const editedExpected = '<?xml version="1.0"?><r a="2"><c>t</c></r>\n';
      await frame().waitForFunction((t) => window.structuredStudio.getState().source === t && window.structuredStudio.getState().dirty === true, editedExpected, { timeout: 15000 });
      await page.waitForFunction(() => (document.querySelector("#sst-dirty")?.textContent || "").includes("DIRTY"), null, { timeout: 15000 });
      check(ename, "XML tree edit marks launcher pane dirty without writing disk",
        (await readFile(path.join(ws, "data.xml"))).equals(beforeDisk) && downloads.length === 0, { downloads: downloads.length });
      await page.locator("#sst-save").click();
      await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").startsWith("Saved data.xml:"), null, { timeout: 20000 });
      await page.waitForFunction(() => /clean/.test(document.querySelector("#sst-dirty")?.textContent || ""), null, { timeout: 15000 });
      const diskAfter = await readFile(path.join(ws, "data.xml"));
      check(ename, "launcher Save writes exact spliced XML bytes and reports clean",
        diskAfter.toString("utf8") === editedExpected && !(await frameState()).dirty, diskAfter.toString("utf8"));
      await open("edit.json", "json");
      const jsonBefore = fixtures["edit.json"].toString("utf8");
      const jsonGuard = await frame().evaluate(() => ({ res: window.structuredStudio.setXmlValue("$.a", "2"), source: window.structuredStudio.getState().source }));
      check(ename, "launcher JSON document rejects XML tree edit unchanged",
        jsonGuard.res && jsonGuard.res.ok === false && /only available for XML/i.test(jsonGuard.res.error.message || "") && jsonGuard.source === jsonBefore, jsonGuard);
      await frame().locator("#st-edit").fill('{"changed":true}\n');
      await frame().locator("#st-apply-edit").click();
      await frame().waitForFunction(() => { const s = window.structuredStudio.getState(); return s.source === '{"changed":true}\n' && s.dirty === true; }, null, { timeout: 15000 });
      await page.locator("#sst-save").click();
      await page.waitForFunction(() => (document.querySelector("#sst-status")?.textContent || "").startsWith("Saved edit.json:"), null, { timeout: 20000 });
      const jsonDisk = await readFile(path.join(ws, "edit.json"), "utf8");
      check(ename, "JSON source editing remains available and saves exact text", jsonDisk === '{"changed":true}\n', jsonDisk);
      check(ename, "no downloads/page errors in launcher stages", downloads.length === 0 && errors.length === 0, { downloads: downloads.length, errors });
      outcomes.launch = { dirtyBeforeSave: true, savedExact: true, jsonSourceEdit: true, jsonTreeEditRejected: true };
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
  ["SX-PAGE-01", "Standalone XML tree editing: BOM/CRLF preserved, buttons, errors, JSON/HTML guards, JSON regression", "US-004, US-005, US-007", "page"],
  ["SX-LAUNCH-01", "Launcher XML tree edit marks dirty, Save writes exact spliced bytes; JSON guard/source editing preserved", "US-004, US-007", "launch"],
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
  skip("SX-BRW-01", "Chromium live behavior", "US-007", "browser battery not run (--browser omitted)");
  skip("SX-BRW-02", "Firefox live behavior", "US-007", "browser battery not run (--browser omitted)");
} else {
  for (const [id, name, req, key] of browserRows) {
    const values = Object.entries(live.results?.engines || {}).map(([engine, result]) => ({ engine, detail: result[key] }));
    const failedHere = live.status === "fail" && live.failedStage === key;
    const status = browserRowStatus(failedHere, values);
    row(id, name, req, status, status === "pass"
      ? Object.fromEntries(values.map((v) => [v.engine, v.detail]))
      : { reason: values.length === 0 ? (live.reason || "no browser engine produced a result") : failedHere ? live.reason : "required browser assertion not completed in both engines", failedEngine: live.failedEngine, completed: Object.fromEntries(values.filter((v) => v.detail).map((v) => [v.engine, v.detail])) });
  }
  for (const [id, name, key] of [["SX-BRW-01", "Chromium live behavior", "chromium"], ["SX-BRW-02", "Firefox live behavior", "firefox"]]) {
    const detail = live.results?.engines?.[key];
    const failedHere = live.status === "fail" && live.failedEngine === key;
    const status = detail ? "pass" : failedHere ? "fail" : "unrun";
    row(id, name, "US-007", status, status === "pass" ? { stages: Object.keys(detail), noPageErrors: detail.noPageErrors === true }
      : { reason: failedHere ? live.reason : (live.reason || "this engine did not complete"), failedStage: failedHere ? live.failedStage : undefined });
  }
}
report.live = live.status === "pass" ? { status: "pass" } : { status: live.status, reason: live.reason, failedStage: live.failedStage, failedEngine: live.failedEngine };

// ---------- package ----------
await run("SX-PKG-01", "Deterministic package and packaged Structured derivation/routes", "US-008", async () => {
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
    assert(structuredText.includes('id="st-xml-set-value"') && structuredText.includes('id="st-json-set-value"'), "packaged Structured page missing tree-edit controls");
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
await run("SX-REG-01", "Accepted structured HTML/XML/JSON battery passes at this head with both browsers", "US-007", async () => {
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
await run("SX-SELF-02", "Worktree still clean; battery bytes tracked and unchanged", "US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  assert(status === "", `worktree became dirty during verification:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-structured-xml-tree-edit.mjs"]) === "scripts/check-structured-xml-tree-edit.mjs", "battery is not tracked");
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, batterySha256: sha(await read("scripts/check-structured-xml-tree-edit.mjs")) };
});

// ---------- report ----------
report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
const reportPath = path.join(out, "structured-xml-tree-edit-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.blocked} blocked / ${report.summary.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(await readFile(reportPath))}`);
process.exit(hasFail ? 1 : 0);
