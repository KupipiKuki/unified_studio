#!/usr/bin/env node
// Independent battery for the CSV Studio data-foundation phase (US-006 increment 1).
// Authored by the Architect; the workbench implementation is the coder's. Browser
// rows run only with --browser and a local Playwright module, and every row that
// cannot run is recorded unrun rather than inferred.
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
const usage = "node scripts/check-csv.mjs <absolute-external-evidence-dir> [--browser --playwright-module <path>] [--expect-head <sha>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out ||
    out === root || out.startsWith(root + path.sep)) {
  console.error(usage);
  process.exit(2);
}

const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));

const report = {
  kind: "CSV data-foundation independent verification battery",
  candidate: { root, head: null, tree: null, clean: null },
  requirements: ["US-006"],
  environment: {
    platform: process.platform, node: process.version,
    browserRequested: Boolean(opt.browser),
    playwrightModule: opt["playwright-module"] || null,
  },
  summary: {}, checks: [], fixtures: {},
};
function row(id, name, status, detail) {
  report.checks.push({ id, name, requirement: "US-006", status, detail });
  console.error(`[${id}] ${status} ${name}`);
}
async function run(id, name, fn) {
  try { row(id, name, "pass", await fn()); }
  catch (e) { row(id, name, "fail", { reason: String(e && e.stack || e).slice(0, 2400) }); }
}
function skip(id, name, reason) {
  row(id, name, "unrun", { reason });
}
function assert(cond, message) {
  if (!cond) throw new Error(message);
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- candidate ----------
try {
  report.candidate.head = git(["rev-parse", "HEAD"]);
  report.candidate.tree = git(["rev-parse", "HEAD^{tree}"]);
  if (opt["expect-head"]) assert(report.candidate.head === opt["expect-head"], `HEAD ${report.candidate.head} != expected ${opt["expect-head"]}`);
} catch (e) {
  report.candidate.error = String(e.message || e);
}

const corePath = path.join(root, "workbenches/csv/csv-core.js");
const core = await import(pathToFileURL(corePath).href);
const fixtureText = async (name, encoding = "utf-8") => new TextDecoder(encoding).decode(await read(`scripts/fixtures/csv/${name}`));
const fixtureBytes = async (name) => new Uint8Array(await read(`scripts/fixtures/csv/${name}`));

// ---------- self ----------
await run("CSV-SELF-01", "Battery self-check: tracked, clean tree, recorded hashes", async () => {
  const tracked = git(["ls-files", "scripts/check-csv.mjs"]).length > 0;
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(tracked, "scripts/check-csv.mjs is not tracked");
  assert(report.candidate.clean, `worktree is not clean:\n${status}`);
  const fixtures = (await readdir(path.join(root, "scripts/fixtures/csv"))).sort();
  for (const f of fixtures) report.fixtures[f] = sha(await read(`scripts/fixtures/csv/${f}`));
  const files = {};
  for (const p of ["workbenches/csv/csv-core.js", "workbenches/csv/csv-ui.js", "workbenches/csv/index.html", "scripts/check-csv.mjs"]) {
    files[p] = sha(await read(p));
  }
  return { head: report.candidate.head, tree: report.candidate.tree, files, fixtures: report.fixtures };
});

// ---------- parsing ----------
await run("CSV-PARSE-01", "Quoted delimiters, multiline cells, doubled quotes, all endings", async () => {
  const t = await fixtureText("quoted-multiline.csv");
  for (const [label, text, inner] of [["LF", t, "line one\nline two"], ["CRLF", t.replace(/\n/g, "\r\n"), "line one\r\nline two"], ["CR", t.replace(/\n/g, "\r"), "line one\rline two"]]) {
    const r = core.parseDelimited(text);
    assert(r.ok, `${label}: ${JSON.stringify(r.error)}`);
    assert(eq(r.table.rows[1], ["2", "two, with comma", "20"]), `${label}: comma field ${JSON.stringify(r.table.rows[1])}`);
    assert(eq(r.table.rows[2], ["3", inner, "30"]), `${label}: multiline field ${JSON.stringify(r.table.rows[2])}`);
    assert(r.table.rows[0][1] === 'He said "hi"', `${label}: doubled quote ${JSON.stringify(r.table.rows[0])}`);
  }
  const crlfFixture = core.parseDelimited(await fixtureText("crlf.csv"));
  assert(crlfFixture.ok && crlfFixture.table.eol === "\r\n", JSON.stringify(crlfFixture.error || crlfFixture.table.eol));
  assert(eq(crlfFixture.table.rows, [["1", "ann"], ["2", "bob"]]) && crlfFixture.table.rows.length === 2, JSON.stringify(crlfFixture.table.rows));
});

await run("CSV-PARSE-02", "Ragged rows preserve every field, are flagged, and round-trip", async () => {
  const r = core.parseDelimited(await fixtureText("ragged.csv"));
  assert(r.ok, JSON.stringify(r.error));
  assert(eq(r.table.rows, [["1", "2"], ["3", "4", "5", "6"], ["7", "8", "9"]]), JSON.stringify(r.table.rows));
  assert(eq(r.table.ragged, [0, 1]), `ragged indexes ${JSON.stringify(r.table.ragged)}`);
  const noHeader = core.parseDelimited("1,2\n3,4,5\n6,7", { header: false });
  assert(noHeader.ok && eq(noHeader.table.ragged, [1]), `header-off ragged ${JSON.stringify(noHeader.table && noHeader.table.ragged)}`);
  const uniform = core.parseDelimited("a,b\n1,2\n3,4");
  assert(uniform.ok && eq(uniform.table.ragged, []), "uniform table flagged ragged");
  const s = core.serializeDelimited(r.table);
  assert(s.ok, JSON.stringify(s.error));
  const back = core.parseDelimited(s.text);
  assert(back.ok && eq(back.table.rows, r.table.rows), "round-trip changed the ragged rows");
  const before = JSON.stringify(r.table.ragged);
  core.sortRows(r.table, { column: 0, direction: "desc" });
  core.filterRows(r.table, { query: "3" });
  assert(JSON.stringify(r.table.ragged) === before, "a view operation changed ragged");
  return { rows: r.table.rows.map((x) => x.length), ragged: r.table.ragged };
});

await run("CSV-PARSE-03", "Duplicate headers display uniquely, original text intact", async () => {
  const r = core.parseDelimited(await fixtureText("duplicate-headers.csv"));
  assert(r.ok, JSON.stringify(r.error));
  assert(eq(core.displayHeaders(r.table), ["Name", "Name (2)", "Name (3)"]), JSON.stringify(core.displayHeaders(r.table)));
  assert(eq(r.table.header, ["Name", "Name", "Name"]), "original header mutated");
  const s = core.serializeDelimited(r.table);
  assert(s.ok && s.text.split(/\r?\n/)[0] === "Name,Name,Name", `exported header ${JSON.stringify(s.text.split(/\r?\n/)[0])}`);
});

await run("CSV-PARSE-04", "Leading zeros and long integers stay exact", async () => {
  const r = core.parseDelimited(await fixtureText("leading-zeros.csv"));
  assert(r.ok, JSON.stringify(r.error));
  assert(r.table.rows[0][0] === "00123" && r.table.rows[0][1] === "12345678901234567890" && r.table.rows[0][2] === "007", JSON.stringify(r.table.rows[0]));
  const e = core.buildExport(r.table, { scope: "all", encoding: "utf-8" });
  assert(e.ok && e.text.includes("00123") && e.text.includes("12345678901234567890"), "export changed the text");
  const s = core.serializeDelimited(r.table);
  assert(s.ok && s.text.includes("007"), "serialize changed the text");
});

await run("CSV-PARSE-05", "Four delimiters, header on and off", async () => {
  const semicolon = core.parseDelimited(await fixtureText("semicolon.csv"), { delimiter: ";" });
  assert(semicolon.ok && eq(semicolon.table.rows[0], ["1", "ann", "10"]), JSON.stringify(semicolon));
  const tab = core.parseDelimited("a\tb\n1\t2", { delimiter: "\t" });
  const pipe = core.parseDelimited("a|b\n1|2", { delimiter: "|" });
  const comma = core.parseDelimited("a,b\n1,2", { delimiter: "," });
  for (const r of [tab, pipe, comma]) assert(r.ok && eq(r.table.header, ["a", "b"]), JSON.stringify(r));
  const noHeader = core.parseDelimited(await fixtureText("headerless.csv"), { header: false });
  assert(noHeader.ok && noHeader.table.header === null && eq(noHeader.table.rows, [["1", "2"], ["3", "4"]]), JSON.stringify(noHeader));
  const empty = await fixtureText("empty.csv");
  const emptyOn = core.parseDelimited(empty);
  const emptyOff = core.parseDelimited(empty, { header: false });
  assert(emptyOn.ok && eq(emptyOn.table.header, []) && emptyOn.table.rows.length === 0 && eq(emptyOn.table.ragged, []), JSON.stringify(emptyOn));
  assert(emptyOff.ok && emptyOff.table.header === null && emptyOff.table.rows.length === 0, JSON.stringify(emptyOff));
});

// ---------- encoding ----------
await run("CSV-ENC-01", "UTF-8 BOM, Windows-1252 decode and encode, unmappable fails closed", async () => {
  const bom = core.decodeBytes(await fixtureBytes("bom-utf8.csv"), {});
  assert(bom.ok && bom.bom === true && bom.text.startsWith("name"), JSON.stringify(bom));
  const parsed = core.parseDelimited(bom.text);
  assert(parsed.ok && parsed.table.header[0] === "name", `BOM leaked into the header: ${JSON.stringify(parsed.table.header)}`);
  const legacy = core.decodeBytes(await fixtureBytes("windows-1252.csv"), {});
  assert(legacy.ok && legacy.encoding === "windows-1252", JSON.stringify(legacy));
  assert(legacy.text.includes("café") && legacy.text.includes("€ 5 “quoted”"), JSON.stringify(legacy.text));
  const re = core.encodeText(legacy.text, { encoding: "windows-1252" });
  assert(re.ok && eq([...re.bytes], [...(await fixtureBytes("windows-1252.csv"))]), "1252 re-encode differs from the fixture bytes");
  const utf8 = core.encodeText("plain", { encoding: "utf-8", bom: true });
  assert(utf8.ok && [...utf8.bytes.slice(0, 3)].join(",") === "239,187,191", "UTF-8 BOM prefix missing");
  const bad = core.encodeText("漢", { encoding: "windows-1252" });
  assert(bad.ok === false && bad.error.code === "unmappable", JSON.stringify(bad));
});

// ---------- malformed ----------
await run("CSV-MAL-01", "Malformed input is an error with a position, never a partial table", async () => {
  const r = core.parseDelimited(await fixtureText("malformed.csv"));
  assert(r.ok === false, "malformed fixture parsed");
  assert(!("table" in r), "malformed parse returned a table");
  assert(Number.isInteger(r.error.line) && Number.isInteger(r.error.column), JSON.stringify(r.error));
  const stray = core.parseDelimited('a,"b"x,c');
  assert(stray.ok === false && /stray/i.test(stray.error.message), JSON.stringify(stray.error));
  return { error: r.error };
});

// ---------- view ----------
await run("CSV-VIEW-01", "Global and column filters compose with sort; storage order untouched", async () => {
  const r = core.parseDelimited(await fixtureText("duplicate-headers.csv"));
  assert(r.ok, JSON.stringify(r.error));
  assert(eq(core.filterRows(r.table, { query: "bob" }), [1]), "global filter");
  assert(eq(core.filterRows(r.table, { columns: { 1: "paris" } }), [0, 1]), "column filter");
  assert(eq(core.filterRows(r.table, { query: "paris", columns: { 1: "paris" } }), [0, 1]), "combined filter");
  assert(eq(core.filterRows(r.table, { query: "zzz" }), []), "empty result");
  const view = core.viewRows(r.table, { filter: { query: "paris" }, sort: { column: 0, direction: "desc" } });
  assert(eq(view, [1, 0]), `filter+sort ${JSON.stringify(view)}`);
  assert(eq(r.table.rows.map((x) => x[0]), ["ann", "bob"]), "view mutated storage");
});

// ---------- sort ----------
await run("CSV-SORT-01", "Stable sort, numeric blanks last, view only", async () => {
  const r = core.parseDelimited("k,v\na,2\nb,1\nc,2\nd,\ne,1");
  assert(r.ok, JSON.stringify(r.error));
  const asc = core.sortRows(r.table, { column: 1, direction: "asc", mode: "number" });
  assert(eq(asc, [1, 4, 0, 2, 3]), `numeric asc ${JSON.stringify(asc)}`);
  const desc = core.sortRows(r.table, { column: 1, direction: "desc", mode: "number" });
  assert(eq(desc, [0, 2, 1, 4, 3]), `numeric desc ${JSON.stringify(desc)}`);
  const text = core.sortRows(r.table, { column: 0, direction: "asc", mode: "text" });
  assert(eq(text, [0, 1, 2, 3, 4]), "text order");
  assert(eq(r.table.rows.map((x) => x[0]), ["a", "b", "c", "d", "e"]), "sort mutated storage");
});

// ---------- export ----------
await run("CSV-EXP-01", "All versus filtered export, declared bytes, round-trip", async () => {
  const r = core.parseDelimited(await fixtureText("duplicate-headers.csv"));
  assert(r.ok, JSON.stringify(r.error));
  const all = core.buildExport(r.table, { scope: "all", encoding: "utf-8", eol: "\r\n" });
  assert(all.ok && all.text === "Name,Name,Name\r\nann,paris,10\r\nbob,paris,20\r\n", JSON.stringify(all.text));
  const view = core.buildExport(r.table, { scope: "view", rowIndexes: [1], encoding: "utf-8", eol: "\n" });
  assert(view.ok && view.text === "Name,Name,Name\nbob,paris,20\n" && view.rows === 1, JSON.stringify(view.text));
  const semicolon = core.buildExport(r.table, { scope: "all", delimiter: ";", encoding: "utf-8", eol: "\n" });
  assert(semicolon.ok && semicolon.text.split("\n")[1] === "ann;paris;10", JSON.stringify(semicolon.text));
  const noHeader = core.buildExport(r.table, { scope: "all", header: false, encoding: "utf-8", eol: "\n" });
  assert(noHeader.ok && noHeader.text.split("\n")[0] === "ann,paris,10", JSON.stringify(noHeader.text));
  const legacy = core.buildExport(r.table, { scope: "all", encoding: "windows-1252", eol: "\n" });
  assert(legacy.ok && legacy.text.includes("é") === false && legacy.text.includes("ann"), "1252 export of ASCII should pass");
  const round = core.parseDelimited(all.text, { header: true });
  assert(round.ok && eq(round.table.rows, r.table.rows), "round-trip changed the fields");
  return { allBytes: all.bytes.length, viewRows: view.rows };
});

// ---------- synchronization ----------
await run("CSV-SYNC-01", "Serialized source offsets point at the exact field text", async () => {
  const r = core.parseDelimited(await fixtureText("quoted-multiline.csv"));
  assert(r.ok, JSON.stringify(r.error));
  const s = core.serializeDelimited(r.table);
  assert(s.ok, JSON.stringify(s.error));
  assert(s.text.slice(s.offsets[3][1].start, s.offsets[3][1].end) === '"line one\nline two"', JSON.stringify(s.text.slice(s.offsets[3][1].start, s.offsets[3][1].end)));
  assert(s.text.slice(s.offsets[2][1].start, s.offsets[2][1].end) === '"two, with comma"', JSON.stringify(s.text.slice(s.offsets[2][1].start, s.offsets[2][1].end)));
  assert(s.text.slice(s.offsets[2][2].start, s.offsets[2][2].end) === "20", "plain field offset");
  const mutable = core.parseDelimited("a,b\n1,2");
  mutable.table.rows[0][1] = "x,\"y\"";
  const s2 = core.serializeDelimited(mutable.table);
  assert(s2.ok && s2.text.includes('"x,""y"""'), JSON.stringify(s2.text));
});

// ---------- performance ----------
await run("CSV-PERF-01", "Measured parse, filter, sort, and export on small and large inputs", async () => {
  const make = (rows, cols) => {
    const head = Array.from({ length: cols }, (_, c) => `c${c}`).join(",");
    const body = Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, c) => (c === 0 ? String(r) : `v${r}-${c}`)).join(","));
    return [head, ...body].join("\n");
  };
  const measure = (label, text) => {
    const t0 = performance.now();
    const r = core.parseDelimited(text);
    const t1 = performance.now();
    assert(r.ok, `${label} parse failed`);
    const filtered = core.filterRows(r.table, { query: "v1-" });
    const t2 = performance.now();
    const sorted = core.sortRows(r.table, { column: 0, direction: "asc", mode: "number" });
    const t3 = performance.now();
    const e = core.buildExport(r.table, { scope: "all", encoding: "utf-8" });
    const t4 = performance.now();
    assert(e.ok, `${label} export failed`);
    assert(filtered.length > 0 && sorted.length === r.table.rows.length, `${label} row counts`);
    return { rows: r.table.rows.length, parse_ms: +(t1 - t0).toFixed(1), filter_ms: +(t2 - t1).toFixed(1), sort_ms: +(t3 - t2).toFixed(1), export_ms: +(t4 - t3).toFixed(1), bytes: e.bytes.length };
  };
  const small = measure("small", make(1000, 8));
  const large = measure("large", make(50000, 12));
  assert(large.parse_ms < 60000 && large.export_ms < 60000, "large input exceeded the generous bound");
  return { small, large };
});

// ---------- static UI ----------
await run("CSV-UI-01", "Page ids, no HTML injection, no storage or network", async () => {
  const html = (await read("workbenches/csv/index.html")).toString();
  const ui = (await read("workbenches/csv/csv-ui.js")).toString();
  const ids = [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
  const required = ["csv-file", "csv-delimiter", "csv-header", "csv-import-encoding", "csv-filter", "csv-sort-mode",
    "csv-export-encoding", "csv-export-bom", "csv-eol", "csv-export-scope", "csv-export", "csv-add-row",
    "csv-add-col", "csv-delete-row", "csv-delete-col", "csv-undo", "csv-table", "csv-source",
    "csv-apply-source", "csv-status", "csv-error"];
  for (const id of required) assert(ids.filter((x) => x === id).length === 1, `id ${id} missing or duplicated`);
  assert(new Set(ids).size === ids.length, "duplicate ids");
  assert(!/innerHTML|insertAdjacentHTML|document\.write/.test(ui), "HTML injection API used");
  assert(!/localStorage|sessionStorage|indexedDB/.test(ui), "storage used");
  // A network reference is an HTTP(S) URL other than the XML namespace literals
  // that DOM APIs require, or a request API. The SVG namespace URI is an
  // identifier, not a request; the chart rows assert the rendered SVG end to end.
  const withoutNamespace = ui.replace(/["']http:\/\/www\.w3\.org\/[^"']*["']/g, '""');
  assert(!/https?:\/\//.test(withoutNamespace), "network access in the UI");
  assert(!/fetch\(|XMLHttpRequest|sendBeacon|new WebSocket|EventSource/.test(ui), "network request API in the UI");
  assert(/window\.csvStudio\s*=/.test(ui), "automation surface missing");
  return { ids: ids.length, required: required.length };
});

// ---------- browser ----------
const serverFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/csv-ui.js", ["csv-ui.js", "text/javascript; charset=utf-8"]],
  ["/csv-core.js", ["csv-core.js", "text/javascript; charset=utf-8"]],
  // Modules the page imports; an unknown path is still a 404, so the map stays a
  // closed list rather than a directory server.
  ["/csv-calc.js", ["csv-calc.js", "text/javascript; charset=utf-8"]],
]);

async function withServer(fn) {
  const server = createServer(async (req, res) => {
    const entry = serverFiles.get(new URL(req.url, "http://127.0.0.1").pathname);
    if (!entry) { res.writeHead(404); res.end("not found"); return; }
    try {
      const body = await readFile(path.join(root, "workbenches/csv", entry[0]));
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
    const context = await browser.newContext({ acceptDownloads: true });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
    await page.goto(`${base}/index.html`, { waitUntil: "load", timeout: 30000 });
    await page.waitForFunction(() => window.csvStudio && typeof window.csvStudio.loadText === "function", null, { timeout: 15000 });

    const quoted = await fixtureText("quoted-multiline.csv");
    const duplicates = await fixtureText("duplicate-headers.csv");
    const ragged = await fixtureText("ragged.csv");
    const xss = await fixtureText("xss.csv");
    const result = { engine, browserVersion: browser.version(), assertions: [] };
    const check = (name, ok, detail) => { result.assertions.push({ name, ok: Boolean(ok), detail }); if (!ok) throw new Error(`${name}${detail ? ": " + JSON.stringify(detail) : ""}`); };

    // load + DOM text
    const loaded = await page.evaluate((t) => {
      const r = window.csvStudio.loadText(t, { delimiter: ",", header: true });
      return { r, state: window.csvStudio.getState() };
    }, quoted);
    check("quoted load", loaded.r.ok && loaded.state.table.rows[2][1] === "line one\nline two", loaded.r.error);
    const cellValue = await page.locator('[data-row-index="2"][data-column-index="1"]').inputValue();
    check("multiline cell displays the exact value", cellValue === "line one\nline two", cellValue);
    const source = await page.locator("#csv-source").inputValue();
    check("source shows the quoted field", source.includes('"line one\nline two"'), source.slice(0, 120));

    // cell selection -> source range
    const sel = await page.evaluate(() => {
      window.csvStudio.selectCell(2, 1);
      const ta = document.querySelector("#csv-source");
      const s = window.csvStudio.serializeSource();
      return { start: ta.selectionStart, end: ta.selectionEnd, off: s.offsets[3][1], text: ta.value.slice(ta.selectionStart, ta.selectionEnd) };
    });
    check("cell selection selects its source range", sel.start === sel.off.start && sel.end === sel.off.end && sel.text === '"line one\nline two"', sel);

    // duplicate headers
    const dup = await page.evaluate((t) => { window.csvStudio.loadText(t, { delimiter: ",", header: true }); return window.csvStudio.getState(); }, duplicates);
    check("duplicate header state intact", JSON.stringify(dup.table.header) === JSON.stringify(["Name", "Name", "Name"]), dup.table.header);
    const thTexts = await page.locator("#csv-table thead tr:first-child th .sort-control > span:first-child").allInnerTexts();
    check("duplicate headers display uniquely", JSON.stringify(thTexts) === JSON.stringify(["Name", "Name (2)", "Name (3)"]), thTexts);
    const titles = await page.locator("#csv-table thead tr:first-child th").evaluateAll((els) => els.map((e) => e.getAttribute("title") || ""));
    check("adjusted headers keep the original in title", titles[1].includes("Name") && titles[2].includes("Name"), titles);

    // ragged padding vs storage
    const rag = await page.evaluate((t) => { window.csvStudio.loadText(t, { delimiter: ",", header: true }); return window.csvStudio.getState(); }, ragged);
    check("ragged storage stays ragged", JSON.stringify(rag.table.rows.map((r) => r.length)) === JSON.stringify([2, 4, 3]), rag.table.rows.map((r) => r.length));
    const padded = await page.locator('tr[data-row-index="0"] textarea').count();
    check("ragged view pads to the widest row", padded === 4, padded);

    // filter (reload the fixture the filter expectations describe)
    await page.evaluate((t) => { window.csvStudio.loadText(t, { delimiter: ",", header: true }); }, duplicates);
    await page.fill("#csv-filter", "bob");
    const filtered = await page.evaluate(() => window.csvStudio.getState());
    check("global filter", JSON.stringify(filtered.visibleRowIndexes) === "[1]", filtered.visibleRowIndexes);
    const rowsVisible = await page.locator("#csv-table tbody tr").count();
    check("global filter renders one row", rowsVisible === 1, rowsVisible);
    await page.fill("#csv-filter", "");
    await page.fill("#csv-col-filter-1", "paris");
    const byCol = await page.evaluate(() => window.csvStudio.getState());
    check("column filter", JSON.stringify(byCol.visibleRowIndexes) === "[0,1]", byCol.visibleRowIndexes);
    await page.fill("#csv-col-filter-1", "");
    await page.fill("#csv-filter", "bob");

    // export scope
    await page.selectOption("#csv-export-scope", "filtered");
    await page.selectOption("#csv-eol", "\n");
    const expFiltered = await page.evaluate(() => window.csvStudio.buildExport("filtered"));
    check("filtered export bytes", expFiltered.ok && expFiltered.text === "Name,Name,Name\nbob,paris,20\n", expFiltered.text);
    const download = await Promise.all([
      page.waitForEvent("download", { timeout: 10000 }).catch(() => null),
      page.click("#csv-export"),
    ]).then(([d]) => d);
    check("export control downloads", download !== null, download ? download.suggestedFilename() : "no download event");
    check("export control names the file", download !== null && download.suggestedFilename() === "table.csv", download && download.suggestedFilename());
    const status = await page.locator("#csv-status").innerText();
    check("export status names rows and scope", /1/.test(status) && /filtered|visible/i.test(status), status);

    // tab-delimited export names the file table.txt
    await page.selectOption("#csv-delimiter", "\t");
    const tabDownload = await Promise.all([
      page.waitForEvent("download", { timeout: 10000 }).catch(() => null),
      page.click("#csv-export"),
    ]).then(([d]) => d);
    check("tab export names the file table.txt", tabDownload !== null && tabDownload.suggestedFilename() === "table.txt", tabDownload && tabDownload.suggestedFilename());
    await page.selectOption("#csv-delimiter", ",");

    // sort view only
    await page.fill("#csv-filter", "");
    await page.click("#csv-sort-0");
    const asc = await page.evaluate(() => window.csvStudio.getState());
    check("sort ascending", JSON.stringify(asc.visibleRowIndexes) === "[0,1]", asc.visibleRowIndexes);
    await page.click("#csv-sort-0");
    const desc = await page.evaluate(() => window.csvStudio.getState());
    check("sort descending", JSON.stringify(desc.visibleRowIndexes) === "[1,0]", desc.visibleRowIndexes);
    check("sort leaves storage order", JSON.stringify(desc.table.rows.map((r) => r[0])) === JSON.stringify(["ann", "bob"]), desc.table.rows.map((r) => r[0]));

    // malformed retention
    const before = await page.evaluate(() => window.csvStudio.getState().table.rows);
    const beforeSource = await page.locator("#csv-source").inputValue();
    await page.fill("#csv-source", 'a,b\n1,"open\n2,3\n');
    await page.click("#csv-apply-source");
    const after = await page.evaluate(() => window.csvStudio.getState());
    const errText = await page.locator("#csv-error").innerText();
    const statusText = await page.locator("#csv-status").innerText();
    const sourceAfter = await page.locator("#csv-source").inputValue();
    check("malformed keeps the prior table", JSON.stringify(after.table.rows) === JSON.stringify(before), after.table.rows);
    check("malformed restores the prior source", sourceAfter === beforeSource, sourceAfter);
    check("malformed reports a position", /\d/.test(errText) && /line|column/i.test(errText), errText);
    check("malformed reports unapplied", /not applied/i.test(statusText), statusText);

    // successful source edit replaces the table
    await page.fill("#csv-source", "Name,Name,Name\ncat,paris,30\n");
    await page.click("#csv-apply-source");
    const applied = await page.evaluate(() => window.csvStudio.getState());
    const appliedStatus = await page.locator("#csv-status").innerText();
    check("source apply replaces the table", JSON.stringify(applied.table.rows) === JSON.stringify([["cat", "paris", "30"]]), applied.table.rows);
    check("source apply is not reported unapplied", !/not applied/i.test(appliedStatus), appliedStatus);

    // undo depth: twenty-one cell edits, then twenty-one undos
    await page.evaluate((t) => { window.csvStudio.loadText(t, { delimiter: ",", header: true }); }, duplicates);
    for (let n = 1; n <= 21; n++) {
      await page.locator('[data-row-index="0"][data-column-index="0"]').fill(`u${n}`);
      await page.keyboard.press("Tab");
    }
    const edited21 = await page.evaluate(() => window.csvStudio.getState());
    check("twenty-one edits committed", edited21.table.rows[0][0] === "u21", edited21.table.rows[0][0]);
    const sourceAfterEdit = await page.locator("#csv-source").inputValue();
    check("cell edit refreshes the source view", sourceAfterEdit.includes("u21"), sourceAfterEdit.split("\n")[1]);
    for (let n = 0; n < 21; n++) await page.click("#csv-undo");
    const undone = await page.evaluate(() => window.csvStudio.getState());
    check("twenty-one undos restore the original cell", undone.table.rows[0][0] === "ann", undone.table.rows[0][0]);
    check("undo empties the stack", await page.locator("#csv-undo").isDisabled(), null);

    // structural edits and their undo
    await page.click("#csv-add-row");
    const addRow = await page.evaluate(() => window.csvStudio.getState().table.rows.length);
    check("add row appends", addRow === 3, addRow);
    await page.click("#csv-undo");
    const undoRow = await page.evaluate(() => window.csvStudio.getState().table.rows.length);
    check("undo removes the added row", undoRow === 2, undoRow);

    await page.click("#csv-add-col");
    const addCol = await page.evaluate(() => window.csvStudio.getState().table.header.length);
    check("add column appends", addCol === 4, addCol);
    await page.click("#csv-undo");
    const undoCol = await page.evaluate(() => window.csvStudio.getState().table.header.length);
    check("undo removes the added column", undoCol === 3, undoCol);

    await page.evaluate(() => window.csvStudio.selectCell(1, 0));
    await page.click("#csv-delete-row");
    const delRow = await page.evaluate(() => window.csvStudio.getState().table.rows.length);
    check("delete row removes the selected row", delRow === 1, delRow);
    await page.click("#csv-undo");
    const undoDelRow = await page.evaluate(() => window.csvStudio.getState().table.rows.length);
    check("undo restores the deleted row", undoDelRow === 2, undoDelRow);

    await page.evaluate(() => window.csvStudio.selectCell(0, 2));
    await page.click("#csv-delete-col");
    const delCol = await page.evaluate(() => window.csvStudio.getState().table.header.length);
    check("delete column removes the selected column", delCol === 2, delCol);
    await page.click("#csv-undo");
    const undoDelCol = await page.evaluate(() => window.csvStudio.getState().table.header.length);
    check("undo restores the deleted column", undoDelCol === 3, undoDelCol);

    // undo recomputes the filtered view
    await page.fill("#csv-filter", "bob");
    const beforeEdit = await page.evaluate(() => window.csvStudio.getState().visibleRowIndexes.slice());
    await page.locator('[data-row-index="1"][data-column-index="0"]').fill("zzz");
    await page.keyboard.press("Tab");
    const afterEdit = await page.evaluate(() => window.csvStudio.getState().visibleRowIndexes.slice());
    await page.click("#csv-undo");
    const afterUndo = await page.evaluate(() => window.csvStudio.getState());
    check("filtered edit hides the row", JSON.stringify(afterEdit) === "[]", afterEdit);
    check("undo restores the filtered view", JSON.stringify(afterUndo.visibleRowIndexes) === JSON.stringify(beforeEdit) && afterUndo.table.rows[1][0] === "bob", { visible: afterUndo.visibleRowIndexes, cell: afterUndo.table.rows[1][0] });
    await page.fill("#csv-filter", "");

    // inert HTML
    const xssState = await page.evaluate((t) => { window.csvStudio.loadText(t, { delimiter: ",", header: true }); return { pwned: Boolean(window.pwned), state: window.csvStudio.getState() }; }, xss);
    const injected = await page.locator("#csv-table img, #csv-table script").count();
    check("cell HTML is inert", injected === 0 && xssState.pwned === false, { injected, pwned: xssState.pwned });
    check("cell HTML stays literal text", xssState.state.table.rows[0][1].includes("<img"), xssState.state.table.rows[0][1]);

    // encoding through the page: decode the legacy bytes, then parse them
    const legacyBytes = [...(await fixtureBytes("windows-1252.csv"))];
    const legacy = await page.evaluate((bytes) => {
      const r = window.csvStudio.loadBytes(new Uint8Array(bytes), { encoding: "windows-1252", delimiter: ",", header: true });
      return { r, state: window.csvStudio.getState() };
    }, legacyBytes);
    check("page decodes Windows-1252 bytes", legacy.r.ok && legacy.state.table.rows[0][0] === "café" && legacy.state.table.rows[0][1].includes("€ 5"), legacy.r.error || legacy.state.table.rows);

    check("no page errors", errors.length === 0, errors);
    return result;
  } finally {
    await browser.close();
  }
}

if (!opt.browser) {
  skip("CSV-BRW-01", "Chromium page behavior", "run with --browser and --playwright-module");
  skip("CSV-BRW-02", "Firefox page behavior", "run with --browser and --playwright-module");
  skip("CSV-UNDO-01", "Undo through the page", "browser row; run with --browser");
} else {
  let playwright = null;
  try {
    const modulePath = opt["playwright-module"];
    assert(modulePath, "--playwright-module is required with --browser");
    playwright = await import(pathToFileURL(path.resolve(modulePath)).href);
  } catch (e) {
    skip("CSV-BRW-01", "Chromium page behavior", `Playwright unavailable: ${e.message}`);
    skip("CSV-BRW-02", "Firefox page behavior", `Playwright unavailable: ${e.message}`);
    skip("CSV-UNDO-01", "Undo through the page", `Playwright unavailable: ${e.message}`);
  }
  if (playwright) {
    await withServer(async (base) => {
      for (const [id, engine] of [["CSV-BRW-01", "chromium"], ["CSV-BRW-02", "firefox"]]) {
        await run(id, `${engine} page behavior: load, sync, filter, sort, export, malformed, inert HTML`, async () => {
          const r = await browserEngine(engine, playwright, base);
          assert(r.assertions.every((a) => a.ok), "assertion failed");
          return r;
        });
      }
      // Undo depth and structural undo are proven inside each engine run; require both engines.
      const rowsToUndo = ["CSV-BRW-01", "CSV-BRW-02"].map((id) => report.checks.find((c) => c.id === id));
      const undoRuns = rowsToUndo.map((c) => c && c.status === "pass"
        ? (c.detail.assertions || []).filter((a) => /undo/i.test(a.name))
        : null);
      const allOk = undoRuns.every((r) => r && r.length >= 6 && r.every((a) => a.ok));
      if (allOk) {
        row("CSV-UNDO-01", "Twenty-one edits, structural edits, and a filtered view all undo in both engines", "pass",
          { chromium: undoRuns[0], firefox: undoRuns[1] });
      } else if (rowsToUndo.some((c) => c && c.status === "fail")) {
        row("CSV-UNDO-01", "Twenty-one edits, structural edits, and a filtered view all undo in both engines", "fail",
          { chromium: undoRuns[0], firefox: undoRuns[1] });
      } else {
        skip("CSV-UNDO-01", "Twenty-one edits, structural edits, and a filtered view all undo in both engines",
          "an engine did not run");
      }
    });
  }
}

// ---------- report ----------
const counts = { pass: 0, fail: 0, unrun: 0 };
for (const c of report.checks) counts[c.status] = (counts[c.status] || 0) + 1;
report.summary = { total: report.checks.length, ...counts };
await mkdir(out, { recursive: true });
const reportPath = path.join(out, "csv-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
console.error(`\n${counts.pass} pass / ${counts.fail} fail / ${counts.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(body)}`);
process.exit(counts.fail === 0 ? 0 : 1);
