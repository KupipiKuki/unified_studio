#!/usr/bin/env node
// Independent battery for Structured Studio read-only JSON inspection
// (US-007 increment 1). Authored by the Architect; the workbench is the coder's.
// Browser rows run only with --browser and a local Playwright module, and every
// row that cannot run is recorded unrun rather than inferred.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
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
const usage = "node scripts/check-structured.mjs <absolute-external-evidence-dir> [--browser --playwright-module <path>] [--expect-head <sha>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out ||
    out === root || out.startsWith(root + path.sep)) {
  console.error(usage);
  process.exit(2);
}
await mkdir(out, { recursive: true });

const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));
const fixtureNames = ["nested.json", "escaped-keys.json", "duplicates.json", "numbers.json", "strings.json",
  "scalar.json", "bom.json", "crlf.json", "trailing-comma.json", "truncated.json", "trailing-garbage.json",
  "bad-escape.json", "control-char.json", "nan.json", "comment.json", "leading-plus.json", "leading-zero.json",
  "unterminated-string.json", "empty.json", "single-quotes.json"];
const fixtureBytes = {};
const fixtureText = {};
for (const name of fixtureNames) {
  try {
    fixtureBytes[name] = await read(`scripts/fixtures/structured/${name}`);
    fixtureText[name] = fixtureBytes[name].toString("utf8");
  } catch { fixtureBytes[name] = null; fixtureText[name] = null; }
}

const report = {
  kind: "Structured Studio read-only JSON inspection independent verification battery",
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
  for (const name of ["parseJson", "flattenNodes", "findMatches", "getNode", "lineColumn", "numberInfo", "decodeUtf8"]) {
    assert(typeof core[name] === "function", `structured-core.js must export ${name}`);
  }
  return core;
}
const parseFixture = (name) => {
  requireCore();
  assert(fixtureText[name] != null, `fixture missing: ${name}`);
  const r = core.parseJson(fixtureText[name]);
  assert(r.ok, `${name}: ${JSON.stringify(r.error)}`);
  return r;
};
const preorder = (rootNode, into = []) => {
  into.push(rootNode);
  if (rootNode.kind === "object") for (const m of rootNode.members) preorder(m, into);
  else if (rootNode.kind === "array") for (const m of rootNode.items) preorder(m, into);
  return into;
};
const pathsOf = (rootNode) => preorder(rootNode).map((n) => n.path);

// ---------- self ----------
await run("ST-SELF-01", "Battery self-check: tracked, clean tree, recorded hashes", async () => {
  assert(!report.candidate.error, `candidate identity error: ${report.candidate.error}`);
  const tracked = git(["ls-files", "--error-unmatch", "scripts/check-structured.mjs"]);
  assert(tracked === "scripts/check-structured.mjs", "scripts/check-structured.mjs is not tracked");
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean:\n${status}`);
  for (const name of fixtureNames) {
    assert(fixtureBytes[name] != null, `fixture missing: ${name}`);
    report.fixtures[name] = sha(fixtureBytes[name]);
  }
  const files = {};
  for (const p of ["workbenches/structured/structured-core.js", "workbenches/structured/structured-ui.js",
    "workbenches/structured/index.html", "scripts/check-structured.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, files, fixtures: report.fixtures };
});

// ---------- parsing ----------
await run("ST-PARSE-01", "Strict JSON grammar, exact spans, lines and columns", async () => {
  const c = requireCore();
  const text = fixtureText["nested.json"];
  const r = parseFixture("nested.json");
  assert(r.nodeCount === 20, `nodeCount ${r.nodeCount}`);
  assert(r.hadBom === false, "hadBom should be false");
  const rootNode = r.root;
  assert(rootNode.kind === "object" && rootNode.path === "$" && rootNode.name === "(root)", `root ${JSON.stringify([rootNode.kind, rootNode.path, rootNode.name])}`);
  assert(rootNode.start === text.indexOf("{") && rootNode.end === text.lastIndexOf("}") + 1, `root span ${rootNode.start}..${rootNode.end}`);
  assert(rootNode.line === 1 && rootNode.column === 1 && rootNode.childCount === 3, `root position ${rootNode.line}:${rootNode.column} childCount ${rootNode.childCount}`);
  const expect = (p, kind, value, raw) => {
    const n = c.getNode(rootNode, p);
    assert(n, `missing node ${p}`);
    assert(n.kind === kind, `${p} kind ${n.kind}`);
    assert(n.value === value, `${p} value ${JSON.stringify(n.value)}`);
    if (raw !== undefined) assert(n.raw === raw, `${p} raw ${JSON.stringify(n.raw)}`);
    return n;
  };
  const nameNode = expect("$.order.customer.name", "string", "Ada", '"Ada"');
  assert(nameNode.start === text.indexOf('"Ada"') && nameNode.end === text.indexOf('"Ada"') + 5, `name span ${nameNode.start}..${nameNode.end}`);
  const lc = c.lineColumn(text, nameNode.start);
  assert(nameNode.line === lc.line && nameNode.column === lc.column, `name line/column ${nameNode.line}:${nameNode.column} vs ${lc.line}:${lc.column}`);
  assert(nameNode.line === 4, `name line ${nameNode.line}`);
  const price = expect("$.order.items[1].price", "number", "3.25", "3.25");
  assert(price.start === text.indexOf("3.25"), `price start ${price.start}`);
  expect("$.order.customer.active", "boolean", "true", "true");
  expect("$.note", "null", "null", "null");
  expect("$.tags[1]", "string", "b", '"b"');
  const item0 = c.getNode(rootNode, "$.order.items[0]");
  assert(item0.kind === "object" && item0.name === "[0]" && item0.index === 0 && item0.key === null && item0.childCount === 3, `item0 ${JSON.stringify([item0.name, item0.index, item0.key, item0.childCount])}`);
  const nameKey = c.getNode(rootNode, "$.order.customer");
  assert(nameKey.keyStart === text.indexOf('"customer"') && nameKey.keyEnd === text.indexOf('"customer"') + 10, `keyStart/keyEnd ${nameKey.keyStart}..${nameKey.keyEnd}`);

  // root scalar with surrounding whitespace
  const scalar = parseFixture("scalar.json");
  assert(scalar.nodeCount === 1 && scalar.root.kind === "number" && scalar.root.value === "42" && scalar.root.raw === "42", `scalar ${JSON.stringify(scalar.root)}`);
  assert(scalar.root.start === 2 && scalar.root.end === 4 && scalar.root.line === 1 && scalar.root.column === 3, `scalar span ${scalar.root.start}..${scalar.root.end} @${scalar.root.line}:${scalar.root.column}`);
  assert(scalar.root.name === "(root)" && scalar.root.path === "$", "scalar root path/name");

  // strings: decoded values and raw spans
  const s = parseFixture("strings.json").root;
  const plain = c.getNode(s, "$.plain"), escapes = c.getNode(s, "$.escapes"), unicode = c.getNode(s, "$.unicode"), empty = c.getNode(s, "$.empty");
  assert(plain.value === "hello" && plain.raw === '"hello"', "plain string");
  assert(escapes.value === 'quote: " slash: \\ solidus: / b: \b f: \f n: \n r: \r t: \t', `escapes decoded ${JSON.stringify(escapes.value)}`);
  assert(escapes.raw === '"quote: \\" slash: \\\\ solidus: \\/ b: \\b f: \\f n: \\n r: \\r t: \\t"', `escapes raw ${escapes.raw}`);
  assert(unicode.value === "\u00e9 \u{1F600} A", `unicode decoded ${JSON.stringify(unicode.value)}`);
  assert(unicode.raw === '"\\u00e9 \\uD83D\\uDE00 \\u0041"', `unicode raw ${unicode.raw}`);
  assert(empty.value === "" && empty.raw === '""', "empty string");

  // BOM inside the text is recorded and skipped
  const bom = c.parseJson('\uFEFF{"a":1}');
  assert(bom.ok && bom.hadBom === true && bom.root.start === 1 && bom.root.kind === "object" && bom.nodeCount === 2, `inline BOM ${JSON.stringify({ ok: bom.ok, hadBom: bom.hadBom, start: bom.root && bom.root.start })}`);

  // CRLF line/column accounting
  const crlf = parseFixture("crlf.json");
  const a = c.getNode(crlf.root, "$.a"), b0 = c.getNode(crlf.root, "$.b[0]");
  assert(a.start === fixtureText["crlf.json"].indexOf("1") && a.line === 2 && a.column === 8, `crlf $.a ${a.start} @${a.line}:${a.column}`);
  assert(b0.start === fixtureText["crlf.json"].indexOf("2") && b0.line === 4 && b0.column === 5, `crlf $.b[0] ${b0.start} @${b0.line}:${b0.column}`);
  return { nodeCount: r.nodeCount, nameLine: nameNode.line, strings: 4 };
});

await run("ST-PARSE-02", "Exact numeric lexemes and number metadata", async () => {
  const c = requireCore();
  const r = parseFixture("numbers.json");
  assert(r.nodeCount === 12, `nodeCount ${r.nodeCount}`);
  const expected = {
    int: "42", zero: "0", negzero: "-0", big: "123456789012345678901234567890",
    safe: "9007199254740991", unsafe: "9007199254740993", exp: "1e400", negexp: "-1.5E-7",
    precise: "0.1000000000000000055511151231257827021181583404541015625", huge: "1e308", tiny: "0.000000000000000000001",
  };
  for (const [key, lexeme] of Object.entries(expected)) {
    const n = c.getNode(r.root, "$." + key);
    assert(n && n.kind === "number", `missing number $.${key}`);
    assert(typeof n.value === "string" && n.value === lexeme, `$.${key} value ${JSON.stringify(n.value)}`);
    assert(n.raw === lexeme, `$.${key} raw ${JSON.stringify(n.raw)}`);
  }
  const info = (lexeme) => c.numberInfo(lexeme);
  assert(eq(info("42"), { lexeme: "42", integer: true, safeInteger: true }), `numberInfo(42) ${JSON.stringify(info("42"))}`);
  assert(eq(info("-0"), { lexeme: "-0", integer: true, safeInteger: true }), "numberInfo(-0)");
  assert(eq(info("9007199254740991"), { lexeme: "9007199254740991", integer: true, safeInteger: true }), "numberInfo(MAX_SAFE)");
  assert(eq(info("9007199254740993"), { lexeme: "9007199254740993", integer: true, safeInteger: false }), "numberInfo(unsafe)");
  assert(info("123456789012345678901234567890").integer === true && info("123456789012345678901234567890").safeInteger === false, "big integer info");
  assert(eq(info("1e400"), { lexeme: "1e400", integer: false, safeInteger: false }), "numberInfo(1e400)");
  assert(eq(info("-1.5E-7"), { lexeme: "-1.5E-7", integer: false, safeInteger: false }), "numberInfo(-1.5E-7)");
  assert(info("0.1000000000000000055511151231257827021181583404541015625").integer === false, "precise is not integer");
  return { lexemes: Object.keys(expected).length };
});

await run("ST-PATH-01", "Unambiguous path grammar for escaped and exotic keys", async () => {
  const c = requireCore();
  const r = parseFixture("escaped-keys.json");
  const paths = pathsOf(r.root);
  const expected = [
    "$",
    "$.simple",
    '$["a.b"]',
    '$["with space"]',
    '$["quote\\"key"]',
    '$["back\\\\slash"]',
    '$["uni-é"]',
    '$[""]',
    '$["0"]',
    '$["a#1"]',
    '$["bracket[0]"]',
    '$["line\\nbreak"]',
    "$._underscore",
  ];
  assert(eq(paths, expected), `paths ${JSON.stringify(paths)}`);
  const flat = c.flattenNodes(r.root);
  assert(eq(flat.map((x) => x.path), expected), "flatten paths differ");
  const keys = { '$.simple': "simple", '$["a.b"]': "a.b", '$["quote\\"key"]': 'quote"key', '$["back\\\\slash"]': "back\\slash",
    '$["uni-é"]': "uni-é", '$[""]': "", '$["0"]': "0", '$["a#1"]': "a#1", '$["bracket[0]"]': "bracket[0]",
    '$["line\\nbreak"]': "line\nbreak", "$._underscore": "_underscore" };
  for (const [p, key] of Object.entries(keys)) {
    const n = c.getNode(r.root, p);
    assert(n && n.key === key && n.name === key, `key for ${p}: ${JSON.stringify(n && [n.key, n.name])}`);
  }
  for (let i = 1; i <= 12; i++) {
    const flatRow = flat[i];
    assert(flatRow.value === String(i), `value order at ${i}: ${flatRow.path} = ${JSON.stringify(flatRow.value)}`);
  }
  assert(r.root.duplicateKeys.length === 0, "no duplicate keys expected");
  return { paths: paths.length };
});

await run("ST-DUP-01", "Duplicate keys preserved, flagged, and disambiguated", async () => {
  const c = requireCore();
  const r = parseFixture("duplicates.json");
  assert(r.nodeCount === 15, `nodeCount ${r.nodeCount}`);
  const expected = [
    "$", "$.a#1", "$.b", "$.b.x#1", "$.b.x#2", "$.a#2", "$.a#3", '$["c#1"]', "$.c#1", "$.c#2",
    "$.nested", "$.nested.k#1", "$.nested.k#1.k", "$.nested.k#2", "$.nested.k#2.k",
  ];
  const paths = pathsOf(r.root);
  assert(eq(paths, expected), `paths ${JSON.stringify(paths)}`);
  const val = (p) => { const n = c.getNode(r.root, p); assert(n, `missing ${p}`); return n; };
  assert(val("$.a#1").value === "1" && val("$.a#2").value === "2" && val("$.a#3").value === "3", "a occurrences in order");
  assert(val("$.b.x#1").value === "10" && val("$.b.x#2").value === "11", "nested duplicates x");
  assert(val('$["c#1"]').value === "4" && val('$["c#1"]').key === "c#1", "literal c#1 key");
  assert(val("$.c#1").value === "5" && val("$.c#2").value === "6", "c occurrences");
  assert(val("$.nested.k#1.k").value === "1" && val("$.nested.k#2.k").value === "2", "nested k duplicates");
  assert(c.getNode(r.root, "$.a") === null, "$.a must not resolve when a is duplicated");
  assert(eq(r.root.duplicateKeys, ["a", "c"]), `root duplicateKeys ${JSON.stringify(r.root.duplicateKeys)}`);
  assert(eq(val("$.b").duplicateKeys, ["x"]), "b duplicateKeys");
  assert(eq(val("$.nested").duplicateKeys, ["k"]), "nested duplicateKeys");
  assert(val("$.a#2").duplicate === true && val("$.b.x#1").duplicate === true && val('$["c#1"]').duplicate === false && val("$.b").duplicate === false, "duplicate flags");
  assert(val("$.a#2").name === "a" && val('$["c#1"]').name === "c#1", "names preserved");
  const flat = c.flattenNodes(r.root);
  assert(flat.filter((x) => x.duplicate).length === 9, `duplicate rows ${flat.filter((x) => x.duplicate).length}`);
  return { paths: paths.length, duplicateKeys: 2 };
});

await run("ST-ERR-01", "Fail-closed errors with exact position", async () => {
  const c = requireCore();
  const cases = [
    ["trailing-comma.json", (t) => t.indexOf("}"), 3, 1],
    ["truncated.json", (t) => t.length, 1, null],
    ["trailing-garbage.json", (t) => t.indexOf("extra"), 1, 9],
    ["bad-escape.json", (t) => t.indexOf("\\q") + 1, 1, null],
    ["control-char.json", (t) => t.indexOf("\n"), 1, null],
    ["nan.json", (t) => t.indexOf("NaN"), 1, null],
    ["comment.json", (t) => t.indexOf("//"), 1, null],
    ["leading-plus.json", (t) => t.indexOf("+"), 1, null],
    ["leading-zero.json", (t) => t.indexOf("01") + 1, 1, null],
    ["unterminated-string.json", (t) => t.length, 1, null],
    ["empty.json", () => 0, 1, 1],
    ["single-quotes.json", () => 1, 1, 2],
  ];
  for (const [name, offsetOf, line, column] of cases) {
    const text = fixtureText[name];
    const res = c.parseJson(text);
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
  const inlineInvalid = [
    ["   \n\t", (t) => t.length],
    ['{"a":1} {"b":2}', (t) => t.indexOf('{"b"')],
    ['{"a": .5}', (t) => t.indexOf(".5")],
    ['{"a": 1.}', (t) => t.indexOf("1.")],
    ['{"a": Infinity}', (t) => t.indexOf("Infinity")],
    ['{"a": 1,}', (t) => t.indexOf("}")],
    ['{"a": "x\u0000y"}', (t) => t.indexOf("\u0000")],
    ['{"a" 1}', (t) => t.indexOf("1")],
    ['{"a": "\\u12G4"}', (t) => t.indexOf("G4")],
    ['{"a": tru}', (t) => t.length],
  ];
  for (const [text, offsetOf] of inlineInvalid) {
    const res = c.parseJson(text);
    assert(res.ok === false && res.root === undefined, `${JSON.stringify(text)}: expected failure`);
    assert(res.error.offset === offsetOf(text), `${JSON.stringify(text)}: offset ${res.error.offset} != ${offsetOf(text)}`);
  }
  // lineColumn rules: LF, CRLF, and lone CR each break a line
  const lcText = "a\nb\r\nc\rd";
  assert(eq(c.lineColumn(lcText, 0), { line: 1, column: 1 }), "lineColumn 0");
  assert(eq(c.lineColumn(lcText, 2), { line: 2, column: 1 }), "lineColumn after LF");
  assert(eq(c.lineColumn(lcText, 5), { line: 3, column: 1 }), "lineColumn after CRLF");
  assert(eq(c.lineColumn(lcText, 7), { line: 4, column: 1 }), "lineColumn after lone CR");
  return { rejectedFixtures: cases.length, rejectedInline: inlineInvalid.length };
});

await run("ST-DEEP-01", "Deeply nested documents parse iteratively without overflow", async () => {
  const c = requireCore();
  const depth = 5000;
  const text = "[".repeat(depth) + "0" + "]".repeat(depth);
  const r = c.parseJson(text);
  assert(r.ok, `deep parse failed: ${JSON.stringify(r.error)}`);
  assert(r.nodeCount === depth + 1, `deep nodeCount ${r.nodeCount}`);
  const deepPath = "$" + "[0]".repeat(depth);
  const node = c.getNode(r.root, deepPath);
  assert(node && node.kind === "number" && node.value === "0", "deep node lookup");
  assert(node.start === depth && node.end === depth + 1, `deep node span ${node.start}..${node.end}`);
  const flat = c.flattenNodes(r.root);
  assert(flat.length === depth + 1 && flat[depth].path === deepPath && flat[depth].depth === depth, "deep flatten");
  const found = c.findMatches(r.root, "0", { target: "value" });
  assert(found.ok && eq(found.matches, [deepPath]), `deep find ${JSON.stringify(found).slice(0, 120)}`);
  return { depth, nodeCount: r.nodeCount };
});

await run("ST-BOM-01", "UTF-8 decoding: BOM recorded and stripped, CRLF preserved, invalid rejected", async () => {
  const c = requireCore();
  const decodedBom = c.decodeUtf8(new Uint8Array(fixtureBytes["bom.json"]));
  assert(decodedBom.ok && decodedBom.hadBom === true, `bom decode ${JSON.stringify(decodedBom).slice(0, 200)}`);
  assert(decodedBom.text === '{"name": "bom", "n": 1}\n', `bom text ${JSON.stringify(decodedBom.text)}`);
  const parsedBom = c.parseJson(decodedBom.text);
  assert(parsedBom.ok && parsedBom.hadBom === false && parsedBom.nodeCount === 3, "parsed decoded BOM document");
  const decodedCrlf = c.decodeUtf8(new Uint8Array(fixtureBytes["crlf.json"]));
  assert(decodedCrlf.ok && decodedCrlf.hadBom === false && decodedCrlf.text === fixtureText["crlf.json"], "CRLF preserved through decodeUtf8");
  for (const [bytes, offset] of [[[0x22, 0xc3, 0x28, 0x22], 1], [[0x80], 0], [[0x22, 0xe2, 0x82, 0x22], 1]]) {
    const bad = c.decodeUtf8(new Uint8Array(bytes));
    assert(bad.ok === false && bad.error && bad.error.offset === offset, `invalid utf8 ${JSON.stringify(bytes)} -> ${JSON.stringify(bad)}`);
  }
  return { bomStripped: true, crlfPreserved: true };
});

// ---------- flatten and find ----------
await run("ST-FLAT-01", "Flattened rows, depths, child counts, and path round trip", async () => {
  const c = requireCore();
  const r = parseFixture("nested.json");
  const flat = c.flattenNodes(r.root);
  const expectedPaths = [
    "$", "$.order", "$.order.id", "$.order.customer", "$.order.customer.name", "$.order.customer.active",
    "$.order.items", "$.order.items[0]", "$.order.items[0].sku", "$.order.items[0].qty", "$.order.items[0].price",
    "$.order.items[1]", "$.order.items[1].sku", "$.order.items[1].qty", "$.order.items[1].price",
    "$.order.total", "$.tags", "$.tags[0]", "$.tags[1]", "$.note",
  ];
  assert(eq(flat.map((x) => x.path), expectedPaths), `flatten paths ${JSON.stringify(flat.map((x) => x.path))}`);
  assert(flat.length === 20, `flatten length ${flat.length}`);
  const byPath = Object.fromEntries(flat.map((x) => [x.path, x]));
  assert(byPath["$"].depth === 0 && byPath["$.order"].depth === 1 && byPath["$.order.customer.name"].depth === 3 && byPath["$.tags[0]"].depth === 2 && byPath["$.order.items[1].price"].depth === 4, "depths");
  assert(byPath["$"].type === "object" && byPath["$"].value === "" && byPath["$"].childCount === 3, "root row");
  assert(byPath["$.order"].childCount === 4 && byPath["$.order.items"].childCount === 2 && byPath["$.order.items[0]"].childCount === 3 && byPath["$.tags"].childCount === 2, "container child counts");
  assert(byPath["$.order.items[0].sku"].value === "A-1" && byPath["$.order.items[0].sku"].type === "string" && byPath["$.order.items[0].sku"].childCount === 0, "string row");
  assert(byPath["$.tags[1]"].value === "b", "tags[1] value");
  assert(byPath["$.note"].type === "null" && byPath["$.note"].value === "null", "null row");
  assert(byPath["$.order.customer.name"].name === "name" && byPath["$.order.items[0]"].name === "[0]" && byPath["$"].name === "(root)", "names");
  assert(flat.every((x) => x.duplicate === false), "nested has no duplicates");
  for (const rrow of flat) {
    const n = c.getNode(r.root, rrow.path);
    assert(n, `getNode failed for ${rrow.path}`);
    assert(n.start === rrow.start && n.end === rrow.end && n.line === rrow.line && n.column === rrow.column, `row/node span mismatch at ${rrow.path}`);
    assert(n.kind === rrow.type && n.name === rrow.name, `row/node identity mismatch at ${rrow.path}`);
  }
  const dup = parseFixture("duplicates.json");
  const dupFlat = c.flattenNodes(dup.root);
  assert(dupFlat.length === 15, `duplicates flatten ${dupFlat.length}`);
  const dupByPath = Object.fromEntries(dupFlat.map((x) => [x.path, x]));
  assert(dupByPath["$.a#1"].duplicate === true && dupByPath["$[\"c#1\"]"].duplicate === false && dupByPath["$.b"].duplicate === false, "flatten duplicate flags");
  return { rows: flat.length, duplicateRows: dupFlat.filter((x) => x.duplicate).length };
});

await run("ST-FIND-01", "Key and value search with targets and case sensitivity", async () => {
  const c = requireCore();
  const r = parseFixture("nested.json");
  const find = (rootNode, q, o) => { const x = c.findMatches(rootNode, q, o); assert(x.ok === true, `find failed ${JSON.stringify(x)}`); return x.matches; };
  assert(eq(find(r.root, "sku", { target: "key" }), ["$.order.items[0].sku", "$.order.items[1].sku"]), "key sku");
  assert(eq(find(r.root, "Ada"), ["$.order.customer.name"]), "any Ada");
  assert(eq(find(r.root, "ada", { caseSensitive: true }), []), "case sensitive miss");
  assert(eq(find(r.root, "ada"), ["$.order.customer.name"]), "case insensitive hit");
  assert(eq(find(r.root, "22.25", { target: "value" }), ["$.order.total"]), "value 22.25");
  assert(eq(find(r.root, "order", { target: "value" }), []), "containers never match by value");
  assert(eq(find(r.root, "order", { target: "key" }), ["$.order"]), "key order");
  assert(eq(find(r.root, "true", { target: "value" }), ["$.order.customer.active"]), "boolean value");
  assert(eq(find(r.root, ""), []), "empty query");
  const dup = parseFixture("duplicates.json");
  assert(eq(find(dup.root, "a", { target: "key" }), ["$.a#1", "$.a#2", "$.a#3"]), "duplicate key search");
  assert(eq(find(dup.root, "c", { target: "key" }), ['$["c#1"]', "$.c#1", "$.c#2"]), "duplicate c search including literal c#1");
  const esc = parseFixture("escaped-keys.json");
  assert(eq(find(esc.root, "a.b", { target: "key" }), ['$["a.b"]']), "escaped key search");
  assert(eq(find(esc.root, "line", { target: "key" }), ['$["line\\nbreak"]']), "newline key search");
  return { queries: 13 };
});

// ---------- measured cost ----------
await run("ST-PERF-01", "Measured parse, flatten, and find timings on small and large documents", async () => {
  const c = requireCore();
  const make = (n) => "[" + Array.from({ length: n }, (_, i) =>
    `{"id":${i},"name":"item-${i}","ok":${i % 2 === 0},"vals":[${i},${i * 2},"x${i}"]}`).join(",") + "]";
  const measure = (label, n) => {
    const text = make(n);
    const t0 = performance.now();
    const r = c.parseJson(text);
    const t1 = performance.now();
    assert(r.ok, `${label} parse failed`);
    const flat = c.flattenNodes(r.root);
    const t2 = performance.now();
    const found = c.findMatches(r.root, String(n - 1), { target: "value" });
    const t3 = performance.now();
    assert(flat.length === r.nodeCount && r.nodeCount === 1 + n * 8, `${label} nodeCount ${r.nodeCount}`);
    assert(found.ok && found.matches.length >= 1, `${label} find`);
    return { records: n, bytes: text.length, nodes: r.nodeCount, parse_ms: +(t1 - t0).toFixed(1), flatten_ms: +(t2 - t1).toFixed(1), find_ms: +(t3 - t2).toFixed(1) };
  };
  const small = measure("small", 1000);
  const large = measure("large", 50000);
  for (const m of [small, large]) {
    for (const key of ["parse_ms", "flatten_ms", "find_ms"]) assert(m[key] >= 0 && m[key] < 30000, `${key} out of range ${m[key]}`);
  }
  return { small, large };
});

// ---------- static page ----------
await run("ST-UI-01", "Static page checks: ids, pre source view, no injection, storage, or network", async () => {
  const html = (await read("workbenches/structured/index.html")).toString();
  const ui = (await read("workbenches/structured/structured-ui.js")).toString();
  const coreSrc = (await read("workbenches/structured/structured-core.js")).toString();
  const ids = ["st-file", "st-input", "st-load-text", "st-source", "st-locate-source", "st-error", "st-status", "st-summary",
    "st-tree", "st-tree-find", "st-tree-find-status", "st-inspector", "st-path", "st-copy-path", "st-name", "st-type",
    "st-value", "st-meta", "st-variables", "st-var-filter", "st-var-type"];
  for (const id of ids) {
    const count = (html.match(new RegExp(`id="${id}"`, "g")) || []).length;
    assert(count === 1, `id ${id} appears ${count} times`);
  }
  assert(/<pre[^>]*id="st-source"/.test(html), "the source view must be a <pre id=\"st-source\">");
  assert(!/<textarea[^>]*id="st-source"/.test(html), "the source view must not be a textarea");
  const combined = ui + "\n" + coreSrc + "\n" + html;
  assert(!/\beval\s*\(/.test(combined), "eval is forbidden");
  assert(!/\bnew\s+Function\s*\(/.test(combined), "new Function is forbidden");
  assert(!/innerHTML|insertAdjacentHTML|document\.write|outerHTML\s*=/.test(combined), "HTML injection API is forbidden");
  assert(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(combined), "storage is forbidden");
  assert(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/.test(combined), "network access is forbidden");
  // Change control (US-007 increment 2): the XML namespace names are literal
  // identifiers in the pure core, not requests. Strip those two namespace
  // literals, then forbid any remote URL; request APIs remain forbidden above.
  const withoutNamespaces = combined.replace(/["']http:\/\/www\.w3\.org\/[^"']*["']/g, '""');
  assert(!/https?:\/\//.test(withoutNamespaces), "remote URL is forbidden");
  assert(/window\.structuredStudio\s*=/.test(ui), "automation surface missing");
  // The core may name the XML node kind "document"; forbid DOM API access.
  assert(!/\bdocument\s*[.[]|\bwindow\s*[.[]|\bglobalThis\b/.test(coreSrc), "structured-core.js must not touch the DOM");
  assert(!/\bimport\b|\brequire\s*\(/.test(coreSrc), "structured-core.js must not import anything");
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
      return s.loaded === true && (n === null || s.source.length > 0 && window.structuredStudio.flatten().length === n);
    }, count, { timeout: 15000 });
    const rowInfo = (p) => page.evaluate((path) => {
      const row = [...document.querySelectorAll('#st-tree [role="treeitem"]')].find((el) => el.getAttribute("data-path") === path);
      if (!row) return null;
      const toggle = row.querySelector("button[data-toggle]");
      const dup = row.querySelector(".node-dup");
      const count = row.querySelector(".node-count");
      return {
        selected: row.getAttribute("aria-selected"), kind: row.getAttribute("data-kind"),
        duplicate: row.getAttribute("data-duplicate"), match: row.getAttribute("data-match"),
        expanded: toggle ? toggle.getAttribute("aria-expanded") : null,
        dupText: dup ? dup.textContent : null, countText: count ? count.textContent : null,
        text: row.textContent,
      };
    }, p);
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
    const setSourceSelection = (offset) => page.evaluate((target) => {
      const pre = document.querySelector("#st-source");
      if (pre.textContent.length <= target) return false;
      let remaining = target;
      const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
      let node = null;
      while ((node = walker.nextNode())) {
        if (remaining <= node.length) break;
        remaining -= node.length;
        node = null;
      }
      if (!node) return false;
      const range = document.createRange();
      range.setStart(node, remaining);
      range.setEnd(node, Math.min(remaining + 1, node.length));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return true;
    }, offset);

    // --- initial state ---
    let s = await state();
    check("initial state is unloaded", s.loaded === false && s.selected === null && s.nodeCount === 0, s);
    check("initial status text", (await text("#st-status")) === "No document loaded.", await text("#st-status"));
    check("initial tree empty", (await page.locator("#st-tree [role=treeitem]").count()) === 0);
    check("initial error empty", (await text("#st-error")).length === 0);

    // --- load nested.json through the file input ---
    const nestedText = fixtureText["nested.json"];
    await page.locator("#st-file").setInputFiles({ name: "nested.json", mimeType: "application/json", buffer: fixtureBytes["nested.json"] });
    await waitLoaded(20);
    s = await state();
    check("file load adopted nested.json", s.loaded === true && s.nodeCount === 20 && s.rootKind === "object" && s.source === nestedText, { nodeCount: s.nodeCount, rootKind: s.rootKind, len: s.source.length });
    check("source view shows the exact text", (await text("#st-source")) === nestedText);
    check("summary reports nodes and root", /Nodes: 20/.test(await text("#st-summary")) && /Root: object/.test(await text("#st-summary")), await text("#st-summary"));
    check("status reports loaded", /^Loaded 20 nodes \(root object\)\.$/.test(await text("#st-status")), await text("#st-status"));

    const rootRow = await rowInfo("$");
    check("root row expanded with key count", rootRow && rootRow.kind === "object" && rootRow.expanded === "true" && rootRow.countText === "3 keys", rootRow);
    check("root children rendered", (await rowInfo("$.order")) !== null && (await rowInfo("$.tags")) !== null && (await rowInfo("$.note")) !== null);
    check("collapsed container has no rendered children", (await rowInfo("$.order.id")) === null, "order.id should not exist yet");

    // --- expand through toggle ---
    check("toggle expands $.order", await clickToggle("$.order"));
    check("order children rendered after expand", (await rowInfo("$.order.id")) !== null && (await rowInfo("$.order.customer")) !== null && (await rowInfo("$.order.items")) !== null && (await rowInfo("$.order.total")) !== null);
    check("order row aria-expanded true", (await rowInfo("$.order")).expanded === "true");
    check("items stays collapsed", (await rowInfo("$.order.items[0]")) === null);

    // --- select via tree row click ---
    const nestedParsed = core.parseJson(nestedText);
    const idNode = core.getNode(nestedParsed.root, "$.order.id");
    check("row click selects $.order.id", await clickTreeRow("$.order.id"));
    s = await state();
    check("state selected $.order.id", s.selected === "$.order.id", s.selected);
    const idRow = await rowInfo("$.order.id");
    check("tree row marked selected uniquely", idRow.selected === "true" && (await rowInfo("$.order")).selected === null && (await rowInfo("$")).selected === null, idRow);
    check("inspector path/name/type/value", (await inputValue("#st-path")) === "$.order.id" && (await text("#st-name")) === "id" && (await text("#st-type")) === "number" && (await text("#st-value")) === "1042",
      [await inputValue("#st-path"), await text("#st-name"), await text("#st-type"), await text("#st-value")]);
    const idMeta = await text("#st-meta");
    check("inspector metadata for the number", idMeta.includes(`line ${idNode.line}, column ${idNode.column}`) && idMeta.includes(`offsets ${idNode.start}..${idNode.end}`) && idMeta.includes("raw: 1042") && idMeta.includes("lexeme: 1042") && idMeta.includes("integer: yes") && idMeta.includes("safe integer: yes"), idMeta);
    const idHi = await highlight();
    check("source highlight is the exact span", idHi && idHi.start === idNode.start && idHi.end === idNode.end && idHi.text === "1042" && idHi.preTextLength === nestedText.length, idHi);
    check("variables row selected", (await varRowSelected("$.order.id")) === "true");
    check("status names the selected path", (await text("#st-status")) === "Selected $.order.id.", await text("#st-status"));
    check("variables table lists every node", (await page.locator("#st-variables tbody tr").count()) === 20);

    // --- selectNode expands ancestors ---
    const deep = await page.evaluate(() => window.structuredStudio.selectNode("$.order.items[1].price"));
    check("selectNode deep path succeeds", deep.ok === true, deep);
    const priceNode = core.getNode(nestedParsed.root, "$.order.items[1].price");
    check("ancestors expanded by selection", (await rowInfo("$.order.items")) !== null && (await rowInfo("$.order.items[1]")) !== null && (await rowInfo("$.order.items")).expanded === "true", "items ancestors");
    const priceHi = await highlight();
    check("deep highlight span", priceHi && priceHi.start === priceNode.start && priceHi.end === priceNode.end && priceHi.text === "3.25", priceHi);
    check("deep inspector value", (await text("#st-value")) === "3.25" && (await text("#st-type")) === "number", await text("#st-value"));
    const missing = await page.evaluate(() => window.structuredStudio.selectNode("$.does.not.exist"));
    check("unknown path rejected", missing.ok === false && (await state()).selected === "$.order.items[1].price", missing);

    // --- source selection locate ---
    const b2Offset = nestedText.indexOf('"B-2"') + 2;
    check("source selection set", await setSourceSelection(b2Offset));
    await page.locator("#st-locate-source").click();
    s = await state();
    check("locate selected the containing node", s.selected === "$.order.items[1].sku", s.selected);
    const skuNode = core.getNode(nestedParsed.root, "$.order.items[1].sku");
    const skuHi = await highlight();
    check("locate highlight is the whole string token", skuHi && skuHi.start === skuNode.start && skuHi.end === skuNode.end && skuHi.text === '"B-2"', skuHi);
    await page.evaluate(() => window.getSelection().removeAllRanges());
    await page.locator("#st-locate-source").click();
    check("locate without source selection reports", (await text("#st-status")) === "Select text in the source first.", await text("#st-status"));
    const off = await page.evaluate((o) => window.structuredStudio.selectAtOffset(o), b2Offset);
    check("selectAtOffset maps into the same node", off.ok === true && off.path === "$.order.items[1].sku" && (await state()).selected === "$.order.items[1].sku", off);
    const offNone = await page.evaluate((o) => window.structuredStudio.selectAtOffset(o), nestedText.length - 1);
    check("selectAtOffset outside every node fails", offNone.ok === false, offNone);

    // --- tree find ---
    const matchesSku = await page.evaluate(() => window.structuredStudio.treeFind("sku"));
    check("treeFind returns the sku paths", Array.isArray(matchesSku) && eqJs(matchesSku, ["$.order.items[0].sku", "$.order.items[1].sku"]), matchesSku);
    check("find status counts matches", (await text("#st-tree-find-status")) === "2 matches", await text("#st-tree-find-status"));
    check("matched rows marked and ancestors expanded", (await rowInfo("$.order.items[0].sku")).match === "true" && (await rowInfo("$.order.items[1].sku")).match === "true" && (await rowInfo("$.order.id")).match === null, await rowInfo("$.order.items[0].sku"));
    await page.fill("#st-tree-find", "zzz");
    await page.waitForFunction(() => document.querySelector("#st-tree-find-status")?.textContent === "No matches", null, { timeout: 5000 });
    check("empty find reports No matches and clears marks", (await rowInfo("$.order.items[0].sku")).match === null);
    await page.fill("#st-tree-find", "");
    await page.waitForFunction(() => document.querySelector("#st-tree-find-status")?.textContent === "No filter", null, { timeout: 5000 });
    check("cleared find reports No filter", true);

    // --- variables filter and type filter ---
    await page.evaluate(() => window.structuredStudio.filterVariables("items", "all"));
    const itemsVisible = await visibleVarPaths();
    check("variables filter matches path, type, and displayed value", itemsVisible.length === 10 && itemsVisible.includes("$.order.items[1].price") && itemsVisible.includes("$.tags") && !itemsVisible.includes("$.tags[0]") && !itemsVisible.includes("$.order"), itemsVisible);
    await page.evaluate(() => window.structuredStudio.filterVariables("", "number"));
    const numberVisible = await visibleVarPaths();
    check("variables type filter yields 6 number rows", numberVisible.length === 6 && numberVisible.includes("$.order.total") && !numberVisible.includes("$.order.customer.name"), numberVisible);
    await page.evaluate(() => window.structuredStudio.filterVariables("price", "number"));
    const priceVisible = await visibleVarPaths();
    check("combined filters yield 2 price rows", priceVisible.length === 2 && eqJs(priceVisible, ["$.order.items[0].price", "$.order.items[1].price"]), priceVisible);
    await page.evaluate(() => window.structuredStudio.filterVariables("", "all"));
    check("cleared filters restore 20 visible rows", (await visibleVarPaths()).length === 20);

    // --- select from the variables table ---
    check("variables row clicks", await clickVarRow("$.tags[1]"));
    s = await state();
    check("variables row selects and syncs", s.selected === "$.tags[1]" && (await inputValue("#st-path")) === "$.tags[1]" && (await text("#st-type")) === "string" && (await text("#st-value")) === "b" && (await text("#st-meta")).includes("characters: 1"),
      { selected: s.selected, value: await text("#st-value") });
    const tagsHi = await highlight();
    check("variables selection highlights source", tagsHi && tagsHi.text === '"b"', tagsHi);
    check("variables selected row marked", (await varRowSelected("$.tags[1]")) === "true");

    // --- copy button ---
    await page.locator("#st-copy-path").click();
    await page.waitForFunction(() => {
      const s = document.querySelector("#st-status")?.textContent;
      return s === "Copied path." || s === "Path ready to copy.";
    }, null, { timeout: 5000 });
    const copyStatus = await text("#st-status");
    check("copy button reports without throwing", copyStatus === "Copied path." || copyStatus === "Path ready to copy.", copyStatus);
    check("copy keeps the path field", (await inputValue("#st-path")) === "$.tags[1]");

    // --- duplicates ---
    const dupText = fixtureText["duplicates.json"];
    const dupLoad = await page.evaluate((t) => window.structuredStudio.loadText(t), dupText);
    check("duplicates load ok", dupLoad.ok === true, dupLoad);
    s = await state();
    check("duplicates load clears selection and sets summary", s.nodeCount === 15 && s.selected === null && /Nodes: 15/.test(await text("#st-summary")), { nodeCount: s.nodeCount, selected: s.selected });
    const dupExpected = ["$", "$.a#1", "$.b", "$.b.x#1", "$.b.x#2", "$.a#2", "$.a#3", '$["c#1"]', "$.c#1", "$.c#2", "$.nested", "$.nested.k#1", "$.nested.k#1.k", "$.nested.k#2", "$.nested.k#2.k"];
    const tabPaths = await page.evaluate(() => [...document.querySelectorAll("#st-variables tbody tr")].map((tr) => tr.getAttribute("data-path")));
    check("duplicates table paths exact", eqJs(tabPaths, dupExpected), tabPaths);
    const dupRow = await rowInfo("$.a#2");
    check("duplicate row flagged with marker", dupRow && dupRow.duplicate === "true" && dupRow.dupText === "duplicate #2", dupRow);
    const literalRow = await rowInfo('$["c#1"]');
    check("literal hash key is not a duplicate", literalRow !== null && literalRow.duplicate === null, literalRow);
    await page.evaluate(() => window.structuredStudio.selectNode("$.a#2"));
    check("duplicate occurrence metadata", (await text("#st-value")) === "2" && (await text("#st-meta")).includes("duplicate: occurrence 2 of 3"), await text("#st-meta"));
    await page.evaluate(() => window.structuredStudio.selectNode('$["c#1"]'));
    check("literal c#1 value and no duplicate meta", (await text("#st-value")) === "4" && !(await text("#st-meta")).includes("duplicate: occurrence"), await text("#st-meta"));
    const dupNodes = await page.evaluate(() => ({ second: window.structuredStudio.getNode("$.a#2"), literal: window.structuredStudio.getNode('$["c#1"]'), missing: window.structuredStudio.getNode("$.a") }));
    check("getNode resolves duplicates and refuses bare duplicated key", dupNodes.second && dupNodes.second.value === "2" && dupNodes.literal && dupNodes.literal.value === "4" && dupNodes.missing === null, { second: dupNodes.second && dupNodes.second.value, literal: dupNodes.literal && dupNodes.literal.value, missing: dupNodes.missing });

    // --- numbers ---
    await page.evaluate((t) => window.structuredStudio.loadText(t), fixtureText["numbers.json"]);
    const selNum = async (p) => { await page.evaluate((x) => window.structuredStudio.selectNode(x), p); return { value: await text("#st-value"), meta: await text("#st-meta") }; };
    const big = await selNum("$.big");
    check("big integer lexeme preserved verbatim", big.value === "123456789012345678901234567890" && big.meta.includes("lexeme: 123456789012345678901234567890") && big.meta.includes("integer: yes") && big.meta.includes("safe integer: no"), big);
    const safe = await selNum("$.safe");
    check("safe integer flagged yes", safe.value === "9007199254740991" && safe.meta.includes("safe integer: yes"), safe);
    const precise = await selNum("$.precise");
    check("high precision decimal preserved", precise.value === "0.1000000000000000055511151231257827021181583404541015625" && precise.meta.includes("integer: no") && precise.meta.includes("safe integer: no"), precise);
    const exp = await selNum("$.exp");
    check("exponent lexeme preserved", exp.value === "1e400" && exp.meta.includes("integer: no"), exp);
    const negzero = await selNum("$.negzero");
    check("negative zero lexeme is integer and safe", negzero.value === "-0" && negzero.meta.includes("integer: yes") && negzero.meta.includes("safe integer: yes"), negzero);

    // --- strings meta ---
    await page.evaluate((t) => window.structuredStudio.loadText(t), fixtureText["strings.json"]);
    await page.evaluate(() => window.structuredStudio.selectNode("$.unicode"));
    check("unicode string decoded for value", (await text("#st-value")) === "\u00e9 \u{1F600} A", await text("#st-value"));
    const uniMeta = await text("#st-meta");
    check("string metadata counts code points and keeps raw", uniMeta.includes("characters: 5") && uniMeta.includes("raw: \"\\u00e9 \\uD83D\\uDE00 \\u0041\""), uniMeta);

    // --- CRLF source preserved verbatim ---
    const crlfText = fixtureText["crlf.json"];
    const crlfLoad = await page.evaluate((t) => window.structuredStudio.loadText(t), crlfText);
    check("crlf load ok", crlfLoad.ok === true, crlfLoad);
    check("source view preserves CRLF", (await text("#st-source")) === crlfText && (await text("#st-source")).includes("\r\n"));
    await page.evaluate(() => window.structuredStudio.selectNode("$.b[0]"));
    const crlfNode = core.parseJson(crlfText).root;
    const crlfB0 = core.getNode(crlfNode, "$.b[0]");
    const crlfHi = await highlight();
    check("crlf highlight offsets exact", crlfHi && crlfHi.start === crlfB0.start && crlfHi.end === crlfB0.end && crlfHi.text === "2", crlfHi);

    // --- failed load keeps the previous document ---
    const bad = await page.evaluate((t) => window.structuredStudio.loadText(t), fixtureText["trailing-comma.json"]);
    check("failed load reports error", bad.ok === false && bad.error.line === 3 && bad.error.column === 1, bad);
    const errText = await text("#st-error");
    check("error line shows line and column", /^line 3, column 1: .+/.test(errText), errText);
    check("previous source unchanged", (await text("#st-source")) === crlfText);
    check("previous tree unchanged", (await rowInfo("$.b[0]")) !== null && (await state()).selected === "$.b[0]");
    check("status says previous document unchanged", (await text("#st-status")) === "Load failed; the previous document is unchanged.", await text("#st-status"));

    // --- inert HTML ---
    const xss = await page.evaluate(() => window.structuredStudio.loadText('{"x": "<img src=x onerror=window.pwned=1>", "y": "&lt;script&gt;"}'));
    check("html-bearing text loads", xss.ok === true, xss);
    const pwned = await page.evaluate(() => ({ pwned: window.pwned === undefined ? null : window.pwned, injected: document.querySelectorAll("#st-tree img, #st-tree script, #st-variables img, #st-variables script, #st-inspector img, #st-inspector script").length }));
    check("html is inert", pwned.pwned === null && pwned.injected === 0, pwned);
    await page.evaluate(() => window.structuredStudio.selectNode("$.x"));
    check("html shown as literal text", (await text("#st-value")) === "<img src=x onerror=window.pwned=1>" && (await state()).selected === "$.x", await text("#st-value"));

    // --- text input path ---
    await page.fill("#st-input", '{"k": [1,2,3]}');
    await page.locator("#st-load-text").click();
    await waitLoaded(5);
    s = await state();
    check("text input loads", s.loaded === true && s.nodeCount === 5 && s.selected === null && (await rowInfo("$.k")) !== null && (await rowInfo("$.k")).countText === "3 items", { nodeCount: s.nodeCount, selected: s.selected });
    check("load clears the previous error", (await text("#st-error")).length === 0, await text("#st-error"));

    check("no page errors", errors.length === 0, errors);
    return result;
  } finally {
    await browser.close();
  }
}

function eqJs(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

if (!opt.browser) {
  skip("ST-BRW-01", "Chromium page behavior", "browser battery not run (--browser omitted)");
  skip("ST-BRW-02", "Firefox page behavior", "browser battery not run (--browser omitted)");
} else {
  let playwright = null;
  try {
    const modulePath = opt["playwright-module"];
    assert(modulePath, "--playwright-module is required with --browser");
    playwright = await import(pathToFileURL(path.resolve(modulePath)).href);
  } catch (e) {
    skip("ST-BRW-01", "Chromium page behavior", `Playwright unavailable: ${e.message}`);
    skip("ST-BRW-02", "Firefox page behavior", `Playwright unavailable: ${e.message}`);
  }
  if (playwright && core) {
    await withServer(async (base) => {
      for (const [id, engine] of [["ST-BRW-01", "chromium"], ["ST-BRW-02", "firefox"]]) {
        await run(id, `${engine} page behavior: load, tree, inspector, source, variables`, async () => {
          const r = await browserEngine(engine, playwright, base);
          assert(r.assertions.every((a) => a.ok), "assertion failed");
          return r;
        });
      }
    });
  } else if (playwright && !core) {
    skip("ST-BRW-01", "Chromium page behavior", "structured-core.js is not importable: " + coreError);
    skip("ST-BRW-02", "Firefox page behavior", "structured-core.js is not importable: " + coreError);
  }
}

// ---------- report ----------
const counts = { pass: 0, fail: 0, unrun: 0 };
for (const c of report.checks) counts[c.status] = (counts[c.status] || 0) + 1;
report.summary = { total: report.checks.length, ...counts };
const reportPath = path.join(out, "structured-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
console.error(`\n${counts.pass} pass / ${counts.fail} fail / ${counts.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(Buffer.from(body))}`);
process.exit(counts.fail === 0 ? 0 : 1);
