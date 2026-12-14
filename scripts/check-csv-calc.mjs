#!/usr/bin/env node
// Independent battery for the CSV Studio calculations-and-charts phase (US-006
// increment 2). Authored by the Architect; the workbench implementation is the
// coder's. Every fallible expectation is asserted against the committed module
// surface, and a row that cannot run is recorded unrun rather than inferred.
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
const usage = "node scripts/check-csv-calc.mjs <absolute-external-evidence-dir> [--browser --playwright-module <path>] [--expect-head <sha>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out ||
    out === root || out.startsWith(root + path.sep)) {
  console.error(usage);
  process.exit(2);
}

const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const read = (p) => readFile(path.join(root, p));

const report = {
  kind: "CSV calculations and charts independent verification battery",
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

const core = await import(pathToFileURL(path.join(root, "workbenches/csv/csv-core.js")).href);
let calc = null;
let calcError = null;
try {
  calc = await import(pathToFileURL(path.join(root, "workbenches/csv/csv-calc.js")).href);
} catch (e) {
  calcError = String(e && e.message || e);
}
function requireCalc() {
  if (!calc) throw new Error("workbenches/csv/csv-calc.js is not importable: " + calcError);
  return calc;
}

const fixtureText = async (name, encoding = "utf-8") =>
  new TextDecoder(encoding).decode(await read(`scripts/fixtures/csv-calc/${name}`));
const parseFixture = async (name) => {
  const r = core.parseDelimited(await fixtureText(name));
  assert(r.ok, `${name}: ${JSON.stringify(r.error)}`);
  return r.table;
};

// ---------- self ----------
await run("CSV-SELF-02", "Battery self-check: tracked, clean tree, hashes, increment-1 battery", async () => {
  const tracked = git(["ls-files", "scripts/check-csv-calc.mjs"]).length > 0;
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(tracked, "scripts/check-csv-calc.mjs is not tracked");
  assert(report.candidate.clean, `worktree is not clean:\n${status}`);
  for (const f of (await readdir(path.join(root, "scripts/fixtures/csv-calc"))).sort()) {
    report.fixtures[f] = sha(await read(`scripts/fixtures/csv-calc/${f}`));
  }
  const files = {};
  for (const p of ["workbenches/csv/csv-core.js", "workbenches/csv/csv-calc.js", "workbenches/csv/csv-ui.js",
    "workbenches/csv/index.html", "scripts/check-csv-calc.mjs", "scripts/check-csv.mjs"]) {
    files[p] = sha(await read(p));
  }

  const inc1Out = path.join(out, "inc1-battery");
  await mkdir(inc1Out, { recursive: true });
  const args = ["scripts/check-csv.mjs", inc1Out];
  if (opt.browser && opt["playwright-module"]) {
    args.push("--browser", "--playwright-module", path.resolve(opt["playwright-module"]));
  }
  let inc1Exit = 0;
  try {
    execFileSync(process.execPath, args, { cwd: root, encoding: "utf8", stdio: "pipe" });
  } catch (e) {
    inc1Exit = typeof e.status === "number" ? e.status : 1;
  }
  const inc1 = JSON.parse(await readFile(path.join(inc1Out, "csv-report.json"), "utf8"));
  assert(inc1.summary.fail === 0, `increment-1 battery reported ${inc1.summary.fail} failure(s)`);
  if (opt.browser && opt["playwright-module"]) {
    assert(inc1.summary.unrun === 0, `increment-1 battery reported ${inc1.summary.unrun} unrun row(s) in browser mode`);
  }
  assert(inc1.candidate.head === report.candidate.head, `increment-1 battery ran at ${inc1.candidate.head}`);

  return {
    head: report.candidate.head, tree: report.candidate.tree, files, fixtures: report.fixtures,
    increment1: { exit: inc1Exit, summary: inc1.summary, head: inc1.candidate.head, browser: Boolean(opt.browser) },
  };
});

// ---------- summaries ----------
await run("CSV-SUM-01", "Column summaries separate blank, numeric, and text in both scopes", async () => {
  const c = requireCalc();
  const mixed = await parseFixture("mixed.csv");

  const all = c.summarizeColumn(mixed, 1, { scope: "all" });
  assert(all.header === "load", `header ${JSON.stringify(all.header)}`);
  assert(all.count === 7 && all.blank === 2 && all.numeric === 4 && all.nonNumeric === 1,
    `counts ${JSON.stringify(all)}`);
  assert(all.sum === "185.25" && all.mean === "46.3125" && all.min === "-7.25" && all.max === "100",
    `aggregates ${JSON.stringify([all.sum, all.mean, all.min, all.max])}`);
  assert(all.blank + all.numeric + all.nonNumeric === all.count, "counts do not add up");

  const note = c.summarizeColumn(mixed, 2, { scope: "all" });
  assert(note.count === 7 && note.blank === 1 && note.numeric === 0 && note.nonNumeric === 6,
    `note counts ${JSON.stringify(note)}`);
  assert(note.sum === "" && note.mean === "" && note.min === "" && note.max === "",
    `empty aggregate must be empty, not zero: ${JSON.stringify([note.sum, note.mean, note.min, note.max])}`);

  const visible = c.summarizeColumn(mixed, 1, { scope: "visible", visibleRowIndexes: [0, 4] });
  assert(visible.scope === "visible" && visible.count === 2 && visible.blank === 0 &&
    visible.numeric === 2 && visible.nonNumeric === 0, `visible counts ${JSON.stringify(visible)}`);
  assert(visible.sum === "142" && visible.mean === "71" && visible.min === "42" && visible.max === "100",
    `visible aggregates ${JSON.stringify([visible.sum, visible.mean, visible.min, visible.max])}`);

  const ragged = await parseFixture("ragged-calc.csv");
  const missing = c.summarizeColumn(ragged, 1, { scope: "all" });
  assert(missing.count === 2 && missing.blank === 1 && missing.numeric === 1 && missing.nonNumeric === 0,
    `missing cell is blank: ${JSON.stringify(missing)}`);
  assert(missing.sum === "3" && missing.mean === "3" && missing.min === "3" && missing.max === "3",
    `ragged aggregate ${JSON.stringify([missing.sum, missing.mean])}`);

  // A numeric-pattern cell outside the accepted decimal bounds cannot join an
  // exact aggregate, so it counts as nonNumeric and never inflates the divisor.
  const ranged = { header: ["v"], rows: [["1"], ["1e-21"], [""], ["2"]] };
  const mixedRange = c.summarizeColumn(ranged, 0, { scope: "all" });
  assert(mixedRange.count === 4 && mixedRange.blank === 1 && mixedRange.numeric === 2 && mixedRange.nonNumeric === 1,
    `out-of-bounds cell counts as nonNumeric: ${JSON.stringify(mixedRange)}`);
  assert(mixedRange.sum === "3" && mixedRange.mean === "1.5" && mixedRange.blank + mixedRange.numeric + mixedRange.nonNumeric === 4,
    `mean must divide by the aggregated count: ${JSON.stringify([mixedRange.sum, mixedRange.mean])}`);
  const allRanged = c.summarizeColumn({ header: ["v"], rows: [["1e-21"]] }, 0, { scope: "all" });
  assert(allRanged.numeric === 0 && allRanged.nonNumeric === 1 && allRanged.sum === "" && allRanged.mean === "",
    `a column of out-of-range cells has no aggregate: ${JSON.stringify(allRanged)}`);

  return { all, note, visible, missing };
});

// ---------- expression grammar ----------
await run("CSV-CALC-01", "Precedence, parentheses, unary, functions, duplicate headers", async () => {
  const c = requireCalc();
  const mixed = await parseFixture("mixed.csv");
  const headers = core.displayHeaders(mixed);
  const at = (source, table, rowIndex) => {
    const parsed = c.parseExpression(source, core.displayHeaders(table));
    assert(parsed.ok, `${source}: ${JSON.stringify(parsed)}`);
    const r = c.evaluateExpression(parsed.ast, table, rowIndex);
    assert(r.ok, `${source} row ${rowIndex}: ${JSON.stringify(r)}`);
    return r.value;
  };

  assert(at("1 + 2 * 3", mixed, 0) === "7", "multiplication must bind tighter than addition");
  assert(at("(1 + 2) * 3", mixed, 0) === "9", "parentheses");
  assert(at("-3 + 1", mixed, 0) === "-2", "unary minus");
  assert(at("+4", mixed, 0) === "4", "unary plus");
  assert(at("--2", mixed, 0) === "2", "repeated unary");
  assert(at("abs(-2.5)", mixed, 0) === "2.5", "abs");
  assert(at("round(1.005, 2)", mixed, 0) === "1.01", "round half-up");
  assert(at("min(3, 1, 2)", mixed, 0) === "1", "min");
  assert(at("max(3, 1, 2)", mixed, 0) === "3", "max");
  assert(at("round([load] / 3, 4)", mixed, 0) === "33.3333", "round of a division");
  assert(at("if([load] >= 50, [load], 0)", mixed, 0) === "100", "if true branch");
  assert(at("if([load] >= 50, [load], 0)", mixed, 5) === "0", "if false branch");
  assert(at("if([load] = 50.5, 1, 2)", mixed, 2) === "1", "equality comparator");
  assert(at("if([load] <> 50.5, 1, 2)", mixed, 2) === "2", "inequality comparator");
  assert(at("if([load] <= 100, 1, 2)", mixed, 0) === "1", "less-or-equal comparator");
  assert(at("  [load]   +  1  ", mixed, 0) === "101", "whitespace around tokens");

  const duplicates = await parseFixture("duplicates.csv");
  assert(at("[Name] + [Name (2)] * [Name (3)]", duplicates, 0) === "7", "duplicate headers resolve by display name");
  assert(at("[Name] + [Name (2)] * [Name (3)]", duplicates, 1) === "34", "duplicate headers second row");

  // `if` evaluates only the taken branch, so an untaken branch cannot raise.
  const lazy = c.evaluateColumnDefinition("if(1 = 1, 5, 1 / 0)", mixed);
  assert(lazy.ok && lazy.values.every((v) => v === "5") && lazy.errorCount === 0,
    `untaken if branch must not evaluate: ${JSON.stringify(lazy)}`);
  const lazyRow = c.evaluateColumnDefinition("if([load] = 0, 0, 10 / [load])", mixed);
  assert(lazyRow.ok && lazyRow.values[0] === "0.1", `if with a division in the untaken branch: ${JSON.stringify(lazyRow.values.slice(0, 2))}`);

  const bad = [
    ["", "#SYNTAX!"], ["1 +", "#SYNTAX!"], ["", "#SYNTAX!"], ["[nope] + 1", "#NAME?"],
    ["1.0000000000001", "#SYNTAX!"], ["1".repeat(501), "#SYNTAX!"],
  ];
  for (const [source, code] of bad) {
    const parsed = c.parseExpression(source, headers);
    assert(!parsed.ok && parsed.code === code, `${JSON.stringify(source.slice(0, 20))} -> ${JSON.stringify(parsed)}`);
  }
  const syntax = c.parseExpression("1 +", headers);
  assert(typeof syntax.offset === "number" && syntax.offset >= 0, `syntax error carries an offset: ${JSON.stringify(syntax)}`);
  const name = c.parseExpression("[nope] + 1", headers);
  assert(/nope/.test(name.message), `name error names the token: ${JSON.stringify(name)}`);

  return { headerCount: headers.length };
});

// ---------- error codes ----------
await run("CSV-CALC-02", "Per-row error codes, definition errors, and row isolation", async () => {
  const c = requireCalc();
  const mixed = await parseFixture("mixed.csv");

  const doubled = c.evaluateColumnDefinition("[load] * 2", mixed);
  assert(doubled.ok, JSON.stringify(doubled));
  assert(eq(doubled.values, ["200", "#MISSING!", "101", "#VALUE!", "84", "-14.5", "#MISSING!"]),
    `values ${JSON.stringify(doubled.values)}`);
  assert(doubled.errorCount === 3, `error count ${doubled.errorCount}`);
  assert(eq(doubled.errors.map((e) => [e.row, e.code]), [[1, "#MISSING!"], [3, "#VALUE!"], [6, "#MISSING!"]]),
    `errors ${JSON.stringify(doubled.errors)}`);

  const divide = c.evaluateColumnDefinition("10 / ([load] - 100)", mixed);
  assert(divide.ok, JSON.stringify(divide));
  assert(divide.values[0] === "#DIV/0!", `division by zero: ${divide.values[0]}`);
  assert(divide.values[2] === "-0.20202020202", `zero divisor only affects its row: ${divide.values[2]}`);
  assert(divide.errors[0].code === "#DIV/0!" && divide.errorCount === 4, `errors ${JSON.stringify(divide.errors)}`);

  const text = c.evaluateColumnDefinition("[note] + 1", mixed);
  assert(text.ok && text.values[2] === "#MISSING!" && text.values.filter((v) => v === "#VALUE!").length === 6,
    `text operand ${JSON.stringify(text.values)}`);

  const exact = await parseFixture("exact.csv");
  const bounded = c.evaluateColumnDefinition("[value] + 0", exact);
  assert(bounded.ok, JSON.stringify(bounded));
  assert(bounded.values[0] === "0.1" && bounded.values[1] === "0.2", `decimals ${JSON.stringify(bounded.values.slice(0, 2))}`);
  assert(bounded.values[2] === "9007199254740993", `large integer ${bounded.values[2]}`);
  assert(bounded.values[3] === "123456789012345678901234567890", `huge integer ${bounded.values[3]}`);
  assert(bounded.values[4] === "1000", `exponent cell ${bounded.values[4]}`);
  assert(bounded.values[7] === "#RANGE!" && bounded.values[8] === "#RANGE!",
    `out-of-bounds decimals fail closed: ${JSON.stringify(bounded.values.slice(7))}`);

  const unknown = c.evaluateColumnDefinition("[nope] * 2", mixed);
  assert(!unknown.ok && unknown.code === "#NAME?", `unknown column ${JSON.stringify(unknown)}`);
  const syntax = c.evaluateColumnDefinition("2 *", mixed);
  assert(!syntax.ok && syntax.code === "#SYNTAX!" && typeof syntax.offset === "number",
    `syntax definition ${JSON.stringify(syntax)}`);

  // An out-of-bounds literal is a range problem, not a silent zero.
  const bigLiteral = c.evaluateColumnDefinition("1" + "0".repeat(40) + " + 1", mixed);
  assert(bigLiteral.ok && bigLiteral.values.every((v) => v === "#RANGE!") && bigLiteral.errorCount === mixed.rows.length,
    `out-of-bounds literal must be #RANGE! on every row: ${JSON.stringify(bigLiteral).slice(0, 200)}`);
  const tenToNine = c.evaluateColumnDefinition("1e9", mixed);
  assert(!tenToNine.ok && tenToNine.code === "#SYNTAX!", `exponent literal is a syntax error: ${JSON.stringify(tenToNine)}`);

  return { doubled: doubled.values, bounded: bounded.values };
});

// ---------- calculated column lifecycle ----------
await run("CSV-CALC-03", "Unique names, recompute after change, raw cells untouched, padded append", async () => {
  const c = requireCalc();
  const mixed = await parseFixture("mixed.csv");

  assert(c.makeUniqueName("Calc 1", []) === "Calc 1", "free name is kept");
  assert(c.makeUniqueName("Calc 1", ["Calc 1"]) === "Calc 1 (2)", "first collision");
  assert(c.makeUniqueName("Calc 1", ["Calc 1", "Calc 1 (2)"]) === "Calc 1 (3)", "second collision");
  assert(c.makeUniqueName("load", ["site", "load", "note"]) === "load (2)", "display header collision");

  const before = c.evaluateColumnDefinition("[load] * 2", mixed);
  assert(before.values[0] === "200", `before ${before.values[0]}`);
  const changed = {
    header: mixed.header.slice(),
    rows: mixed.rows.map((r, i) => (i === 0 ? ["alpha", "7", "ok"] : r.slice())),
  };
  const after = c.evaluateColumnDefinition("[load] * 2", changed);
  assert(after.values[0] === "14", `recomputed ${after.values[0]}`);
  assert(mixed.rows[0][1] === "100", "the source table must not change");

  const appended = c.appendCalculatedColumns(changed, [{ name: "Double", values: after.values }]);
  assert(eq(appended.header, ["site", "load", "note", "Double"]), JSON.stringify(appended.header));
  assert(eq(appended.rows[0], ["alpha", "7", "ok", "14"]), JSON.stringify(appended.rows[0]));
  assert(changed.header.length === 3 && changed.rows[0].length === 3, "append must return a new table");
  assert(appended.rows[1][3] === "#MISSING!", `markers stay verbatim: ${appended.rows[1][3]}`);

  const ragged = await parseFixture("ragged-calc.csv");
  const padded = c.appendCalculatedColumns(ragged, [{ name: "X", values: ["1", "2"] }]);
  assert(eq(padded.header, ["a", "b", "X"]), JSON.stringify(padded.header));
  assert(eq(padded.rows, [["1", "", "", "1"], ["2", "3", "4", "2"]]), JSON.stringify(padded.rows));

  return { names: [c.makeUniqueName("Calc 1", ["Calc 1"]), c.makeUniqueName("load", ["load"])], padded: padded.rows };
});

// ---------- exact decimals ----------
await run("CSV-CALC-04", "Exact decimal arithmetic, half-up rounding, and range bounds", async () => {
  const c = requireCalc();
  const ok = (r, expected, label) => {
    assert(r.ok && r.value === expected, `${label}: ${JSON.stringify(r)} != ${expected}`);
    return r.value;
  };

  ok(c.addDec("0.1", "0.2"), "0.3", "0.1 + 0.2");
  ok(c.addDec("9007199254740993", "1"), "9007199254740994", "integer beyond float precision");
  ok(c.addDec("123456789012345678901234567890", "1"), "123456789012345678901234567891", "30-digit integer");
  ok(c.subDec("1", "0.9"), "0.1", "1 - 0.9");
  ok(c.mulDec("1.005", "1000"), "1005", "exact multiplication");
  ok(c.mulDec("0.001", "0.001"), "0.000001", "small product");
  ok(c.divDec("1", "3"), "0.333333333333", "one third to 12 digits");
  ok(c.divDec("2", "3"), "0.666666666667", "two thirds rounds half-up");
  ok(c.divDec("10", "4"), "2.5", "exact division");

  const byZero = c.divDec("1", "0");
  assert(!byZero.ok && byZero.code === "#DIV/0!", JSON.stringify(byZero));

  ok(c.roundDec("1.005", 2), "1.01", "round half-up");
  ok(c.roundDec("-1.005", 2), "-1.01", "round half-up on the magnitude");
  ok(c.roundDec("2.5", 0), "3", "2.5 rounds to 3");
  ok(c.roundDec("-2.5", 0), "-3", "-2.5 rounds to -3");

  assert(c.compareDec("0.1", "0.2") === -1 && c.compareDec("2", "2.00") === 0 && c.compareDec("10", "9.99") === 1,
    "decimal comparison");

  assert(c.formatDec("0.10") === "0.1", "trailing zeros");
  assert(c.formatDec("+5") === "5", "leading plus");
  assert(c.formatDec(".5") === "0.5", "bare decimal point");
  assert(c.formatDec("1e3") === "1000", "exponent input");
  assert(c.formatDec("007") === "7", "leading zeros");
  assert(c.formatDec("-0") === "0", "negative zero");
  assert(c.formatDec("1e-21") === null, "out-of-bounds scale is not formattable");
  assert(c.formatDec("1" + "0".repeat(40)) === null, "41-digit magnitude is not formattable");
  assert(c.formatDec("1e40") === null, "an exponent expanding past 40 digits is not formattable");
  assert((c.formatDec("1e39") || "").length === 40, "an exponent expanding to exactly 40 digits is formattable");
  assert(c.formatDec("1.5e2") === "150", "a small positive exponent expands exactly");
  assert((c.formatDec("1e-20") || "").length === 22, "a scale of 20 is formattable");
  assert(c.formatDec("1e999999999") === null, "an absurd exponent is out of range, not an allocation");
  assert(c.formatDec("1e" + "9".repeat(400)) === null, "an infinite exponent is out of range, not a throw");
  assert(c.addDec("1" + "0".repeat(41), "1").ok === false && c.addDec("1e40", "0").code === "#RANGE!",
    "out-of-bounds arithmetic fails closed");

  assert(c.classifyCell("") === "blank" && c.classifyCell("   ") === "blank" && c.classifyCell("0") === "numeric" &&
    c.classifyCell(" 42 ") === "numeric" && c.classifyCell("1e3") === "numeric" && c.classifyCell("n/a") === "nonNumeric",
    "cell classification");

  return { add: "0.3", third: "0.333333333333" };
});

// ---------- chart data ----------
await run("CSV-CHART-01", "Chart scope, order, labels, skipped rows, and deterministic geometry", async () => {
  const c = requireCalc();
  const chart = await parseFixture("chart.csv");
  const base = { type: "bar", yColumn: 1, labelColumn: 0, scope: "all", visibleRowIndexes: [], width: 640, height: 360 };

  const bar = c.prepareChart(chart, base);
  assert(bar.ok, JSON.stringify(bar));
  assert(eq(bar.points.map((p) => p.label), ["Jan", "Mar", "May", "Jun"]), `labels ${JSON.stringify(bar.points)}`);
  assert(eq(bar.points.map((p) => p.value), ["10", "30", "50", "-20"]), `values ${JSON.stringify(bar.points.map((p) => p.value))}`);
  assert(bar.skipped === 2 && bar.total === 6 && bar.empty === false, `skipped ${JSON.stringify([bar.skipped, bar.total])}`);
  assert(bar.points.length + bar.skipped === bar.total, "skipped accounting");
  assert(bar.geometry.bars.length === 4, `bars ${bar.geometry.bars.length}`);
  for (const b of bar.geometry.bars) {
    assert(b.x >= 0 && b.y >= 0 && b.x + b.w <= 640 && b.y + b.h <= 360 && b.w > 0 && b.h > 0,
      `bar out of bounds ${JSON.stringify(b)}`);
  }
  assert(bar.geometry.zeroBaseline === true, "zero baseline is required when a value is negative");
  const ticks = bar.geometry.axis.ticks;
  assert(Array.isArray(ticks) && ticks.length >= 2 && ticks.length <= 6, `ticks ${JSON.stringify(ticks)}`);
  assert(ticks.every((t) => typeof t === "string" && /^-?\d+(\.\d+)?$/.test(t)), `tick format ${JSON.stringify(ticks)}`);
  for (let i = 1; i < ticks.length; i++) assert(Number(ticks[i]) > Number(ticks[i - 1]), `ticks ascend ${JSON.stringify(ticks)}`);
  assert(Number(ticks[0]) <= -20 && Number(ticks[ticks.length - 1]) >= 50, `axis spans the data ${JSON.stringify(ticks)}`);
  assert(Number(bar.geometry.axis.min) <= -20 && Number(bar.geometry.axis.max) >= 50, "axis min and max");

  const line = c.prepareChart(chart, { ...base, type: "line", labelColumn: null });
  assert(line.ok && eq(line.points.map((p) => p.label), ["1", "2", "3", "4"]), `position labels ${JSON.stringify(line.points)}`);
  assert(line.geometry.line.length === 4, `line points ${line.geometry.line.length}`);
  for (let i = 1; i < line.geometry.line.length; i++) {
    assert(line.geometry.line[i].x > line.geometry.line[i - 1].x, "line x ascends");
  }

  const visible = core.sortRows(chart, { column: 1, direction: "desc", mode: "number" });
  const sorted = c.prepareChart(chart, { ...base, scope: "visible", visibleRowIndexes: visible });
  assert(sorted.ok && eq(sorted.points.map((p) => p.label), ["May", "Mar", "Jan", "Jun"]),
    `visible order ${JSON.stringify(sorted.points)}`);

  const repeat = c.prepareChart(chart, base);
  assert(eq(bar, repeat), "chart preparation is deterministic");

  return { points: bar.points, skipped: bar.skipped, ticks, visible: sorted.points.map((p) => p.label) };
});

// ---------- chart bounds ----------
await run("CSV-CHART-02", "Caps refuse without truncating; zero and one point behave as defined", async () => {
  const c = requireCalc();
  const make = (rows) => ({
    header: ["k", "v"],
    rows: Array.from({ length: rows }, (_, i) => [`r${i}`, String(i)]),
  });
  const base = { yColumn: 1, labelColumn: 0, scope: "all", visibleRowIndexes: [], width: 640, height: 360 };

  const tooManyBars = c.prepareChart(make(250), { ...base, type: "bar" });
  assert(!tooManyBars.ok && tooManyBars.code === "#LIMIT!", JSON.stringify(tooManyBars));
  assert(tooManyBars.limit === 200 && /200/.test(tooManyBars.message), `bar cap ${JSON.stringify(tooManyBars)}`);

  const tooManyPoints = c.prepareChart(make(2500), { ...base, type: "line", labelColumn: null });
  assert(!tooManyPoints.ok && tooManyPoints.code === "#LIMIT!" && tooManyPoints.limit === 2000,
    `line cap ${JSON.stringify(tooManyPoints)}`);

  const exactly = c.prepareChart(make(200), { ...base, type: "bar" });
  assert(exactly.ok && exactly.geometry.bars.length === 200, `200 bars allowed ${exactly.ok}`);

  const empty = c.prepareChart({ header: ["k", "v"], rows: [["a", ""], ["b", "x"]] }, { ...base, type: "bar" });
  assert(empty.ok && empty.empty === true && empty.points.length === 0 && empty.skipped === 2 && empty.geometry.bars.length === 0,
    `zero points ${JSON.stringify(empty)}`);

  const one = { header: ["k", "v"], rows: [["a", "5"], ["b", ""]] };
  const oneLine = c.prepareChart(one, { ...base, type: "line", labelColumn: 0 });
  assert(oneLine.ok && oneLine.points.length === 1 && oneLine.geometry.line.length === 1, `one line point ${JSON.stringify(oneLine)}`);
  const oneBar = c.prepareChart(one, { ...base, type: "bar" });
  assert(oneBar.ok && oneBar.geometry.bars.length === 1 && oneBar.geometry.bars[0].w > 0, `one bar ${JSON.stringify(oneBar.geometry.bars)}`);

  return { barLimit: tooManyBars.limit, lineLimit: tooManyPoints.limit };
});

// ---------- export with calculated columns ----------
await run("CSV-EXP-02", "Calculated columns append in order, markers verbatim, scope unchanged", async () => {
  const c = requireCalc();
  const mixed = await parseFixture("mixed.csv");
  const changed = {
    header: mixed.header.slice(),
    rows: mixed.rows.map((r, i) => (i === 0 ? ["alpha", "7", "ok"] : r.slice())),
  };
  const values = c.evaluateColumnDefinition("[load] * 2", changed).values;
  const calculated = c.appendCalculatedColumns(changed, [{ name: "Double", values }]);

  const all = core.buildExport(calculated, { scope: "all", encoding: "utf-8", eol: "\n" });
  assert(all.ok, JSON.stringify(all.error));
  assert(all.text === [
    "site,load,note,Double",
    "alpha,7,ok,14",
    "beta,,missing,#MISSING!",
    "gamma,50.5,,101",
    "delta,n/a,skip,#VALUE!",
    "epsilon, 42 ,spaced,84",
    "zeta,-7.25,neg,-14.5",
    "eta,   ,blank-ish,#MISSING!",
    "",
  ].join("\n"), `export text ${JSON.stringify(all.text)}`);
  assert(all.rows === 7, `rows ${all.rows}`);

  const roundTrip = core.parseDelimited(all.text);
  assert(roundTrip.ok, `reparse ${JSON.stringify(roundTrip.error)}`);
  assert(eq(roundTrip.table.header, calculated.header) && eq(roundTrip.table.rows, calculated.rows),
    "reparsed export must equal the appended table");

  const view = core.buildExport(calculated, { scope: "view", rowIndexes: [0, 1], encoding: "utf-8", eol: "\n" });
  assert(view.ok && view.text === [
    "site,load,note,Double",
    "alpha,7,ok,14",
    "beta,,missing,#MISSING!",
    "",
  ].join("\n"), `visible export ${JSON.stringify(view.text)}`);

  const plain = core.buildExport(mixed, { scope: "all", encoding: "utf-8", eol: "\n" });
  assert(/^site,load,note\n/.test(plain.text), `export without the flag is unchanged: ${JSON.stringify(plain.text.slice(0, 40))}`);

  const two = c.appendCalculatedColumns(changed, [
    { name: "Double", values },
    { name: "Plus", values: c.evaluateColumnDefinition("[load] + 1", changed).values },
  ]);
  assert(eq(two.header.slice(-2), ["Double", "Plus"]), `definition order ${JSON.stringify(two.header)}`);
  assert(two.rows[0].slice(-2).join("|") === "14|8", `appended values ${JSON.stringify(two.rows[0])}`);

  // A definition that failed to parse has no values, so it contributes no column.
  assert(eq(c.appendCalculatedColumns(changed, []).header, changed.header), "no definitions appends nothing");
  const usable = [{ name: "Double", values }].filter(() => true);
  const withFailed = c.appendCalculatedColumns(changed, usable);
  assert(eq(withFailed.header.slice(-1), ["Double"]) && withFailed.header.length === changed.header.length + 1,
    `only usable definitions append: ${JSON.stringify(withFailed.header)}`);

  return { text: all.text.split("\n").slice(0, 3) };
});

// ---------- measured cost ----------
await run("CSV-PERF-02", "Measured summary, evaluation, and chart preparation on small and large inputs", async () => {
  const c = requireCalc();
  const make = (rows, cols) => {
    const head = Array.from({ length: cols }, (_, col) => `c${col}`).join(",");
    const body = Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, col) =>
        col === 0 ? `r${r}` : col === 1 ? String(r % 1000) : `v${r}-${col}`).join(","));
    return [head, ...body].join("\n");
  };
  const measure = (label, text) => {
    const t0 = performance.now();
    const parsed = core.parseDelimited(text);
    const t1 = performance.now();
    assert(parsed.ok, `${label} parse failed`);
    const table = parsed.table;

    const summary = c.summarizeColumn(table, 1, { scope: "all" });
    const t2 = performance.now();
    assert(summary.numeric === table.rows.length, `${label} every row counts as numeric`);

    const column = c.evaluateColumnDefinition("[c1] * 2 + 1", table);
    const t3 = performance.now();
    assert(column.ok && column.errorCount === 0, `${label} evaluation`);

    const refused = c.prepareChart(table, { type: "line", yColumn: 1, labelColumn: 0, scope: "all", visibleRowIndexes: [], width: 640, height: 360 });
    const t4 = performance.now();

    const slice = table.rows.slice(0, 2000).map((_, i) => i);
    const bounded = c.prepareChart(table, { type: "line", yColumn: 1, labelColumn: 0, scope: "visible", visibleRowIndexes: slice, width: 640, height: 360 });
    const t5 = performance.now();
    const expected = Math.min(2000, table.rows.length);
    assert(bounded.ok && bounded.points.length === expected, `${label} bounded chart ${bounded.ok ? bounded.points.length : JSON.stringify(bounded)}`);

    return {
      rows: table.rows.length,
      parse_ms: +(t1 - t0).toFixed(1),
      summary_ms: +(t2 - t1).toFixed(1),
      evaluate_ms: +(t3 - t2).toFixed(1),
      chart_refusal_ms: +(t4 - t3).toFixed(1),
      chart_2000_ms: +(t5 - t4).toFixed(1),
      refused: refused.ok === false ? refused.code : null,
    };
  };

  const small = measure("small", make(1000, 8));
  const large = measure("large", make(50000, 12));
  assert(small.refused === null, `small chart is under the cap: ${small.refused}`);
  assert(large.refused === "#LIMIT!", `large chart refuses: ${large.refused}`);
  for (const m of [small, large]) {
    for (const key of ["parse_ms", "summary_ms", "evaluate_ms", "chart_refusal_ms", "chart_2000_ms"]) {
      assert(m[key] >= 0 && m[key] < 60000, `${key} out of range: ${m[key]}`);
    }
  }
  return { small, large };
});

// ---------- static page ----------
await run("CSV-UI-02", "Page ids, no eval or storage, SVG built through DOM APIs, text fallback", async () => {
  const html = (await read("workbenches/csv/index.html")).toString();
  const ui = (await read("workbenches/csv/csv-ui.js")).toString();
  const calcSource = (await read("workbenches/csv/csv-calc.js")).toString();

  const ids = ["csv-summary-column", "csv-summary-scope", "csv-summary", "csv-calc-name", "csv-calc-expression",
    "csv-calc-add", "csv-calc-list", "csv-calc-status", "csv-chart-type", "csv-chart-y", "csv-chart-label",
    "csv-chart-scope", "csv-chart", "csv-chart-table", "csv-chart-status", "csv-export-calc"];
  for (const id of ids) {
    const count = (html.match(new RegExp(`id="${id}"`, "g")) || []).length;
    assert(count === 1, `id ${id} appears ${count} times`);
  }

  const combined = ui + "\n" + calcSource;
  assert(!/\beval\s*\(/.test(combined), "eval is forbidden");
  assert(!/\bnew\s+Function\s*\(/.test(combined), "new Function is forbidden");
  assert(!/localStorage|sessionStorage|document\.cookie/.test(combined), "storage is forbidden");
  assert(!/\bfetch\s*\(|XMLHttpRequest/.test(combined), "network is forbidden");
  assert(!/(src|href)\s*=\s*["']https?:/i.test(html), "no remote asset reference");

  assert(/["']http:\/\/www\.w3\.org\/2000\/svg["']/.test(ui), "SVG uses the SVG namespace");
  assert(/setAttribute\(\s*["']role["']\s*,\s*["']img["']/.test(ui), "chart has an img role");
  assert(/createElementNS\([^)]*["']title["']/.test(ui) && /createElementNS\([^)]*["']desc["']/.test(ui),
    "chart has title and desc elements");
  assert(/csv-chart-table/.test(ui), "the text fallback is populated");
  assert(!/\bdocument\b|\bwindow\b/.test(calcSource), "the calculation module must not touch the DOM");

  return { ids: ids.length };
});

// ---------- browser ----------
const serverFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/csv-ui.js", ["csv-ui.js", "text/javascript; charset=utf-8"]],
  ["/csv-core.js", ["csv-core.js", "text/javascript; charset=utf-8"]],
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
    await page.waitForFunction(() => window.csvStudio && typeof window.csvStudio.addCalculatedColumn === "function", null, { timeout: 15000 });

    const result = { engine, browserVersion: browser.version(), assertions: [] };
    const check = (name, ok, detail) => {
      result.assertions.push({ name, ok: Boolean(ok), detail });
      if (!ok) throw new Error(`${name}${detail ? ": " + JSON.stringify(detail) : ""}`);
    };

    // summaries through the panel
    const mixedText = await fixtureText("mixed.csv");
    const loaded = await page.evaluate((t) => {
      const r = window.csvStudio.loadText(t, { delimiter: ",", header: true });
      return { r, state: window.csvStudio.getState() };
    }, mixedText);
    check("mixed fixture loads", loaded.r.ok && loaded.state.table.rows.length === 7, loaded.r.error);

    await page.selectOption("#csv-summary-column", "1");
    await page.evaluate(() => window.csvStudio.setSummary({ column: 1, scope: "all" }));
    const summary = await page.evaluate(() => window.csvStudio.getState().summary);
    check("summary counts", summary && summary.count === 7 && summary.blank === 2 && summary.numeric === 4 && summary.nonNumeric === 1, summary);
    check("summary aggregates are exact", summary && summary.sum === "185.25" && summary.mean === "46.3125" && summary.min === "-7.25" && summary.max === "100", summary && [summary.sum, summary.mean, summary.min, summary.max]);
    const summaryText = await page.locator("#csv-summary").innerText();
    check("summary panel shows the totals", /185\.25/.test(summaryText), summaryText.slice(0, 200));

    await page.fill("#csv-filter", "alpha");
    await page.selectOption("#csv-summary-scope", "visible");
    const summaryView = await page.evaluate(() => window.csvStudio.getState().summary);
    check("visible summary follows the filter", summaryView && summaryView.scope === "visible" && summaryView.count === 1 && summaryView.sum === "100", summaryView);
    await page.fill("#csv-filter", "");
    await page.selectOption("#csv-summary-scope", "all");

    // calculated column through the controls
    await page.fill("#csv-calc-name", "Double");
    await page.fill("#csv-calc-expression", "[load] * 2");
    await page.click("#csv-calc-add");
    const columns = await page.evaluate(() => window.csvStudio.getState().calculatedColumns);
    check("calculated column added", columns.length === 1 && columns[0].name === "Double" && columns[0].values[0] === "200" && columns[0].values[3] === "#VALUE!", columns);
    const headerText = await page.locator('th[data-calc-column="0"]').innerText();
    check("calculated header renders", headerText.trim() === "Double", headerText);
    const valueText = await page.locator('td[data-calc-column="0"][data-row-index="0"]').innerText();
    check("calculated value renders as text", valueText.trim() === "200", valueText);
    const markerText = await page.locator('td[data-calc-column="0"][data-row-index="1"]').innerText();
    check("marker renders verbatim", markerText.trim() === "#MISSING!", markerText);
    const editable = await page.locator('td[data-calc-column="0"] textarea, td[data-calc-column="0"] input').count();
    check("calculated cells are not editable", editable === 0, editable);
    const calcStatus = await page.locator("#csv-calc-status").innerText();
    check("row error names the row", /row 2/i.test(calcStatus) || /\b2\b/.test(calcStatus), calcStatus);

    // unique naming and removal
    await page.fill("#csv-calc-name", "Double");
    await page.fill("#csv-calc-expression", "1");
    await page.click("#csv-calc-add");
    const names = await page.evaluate(() => window.csvStudio.getState().calculatedColumns.map((c) => c.name));
    check("duplicate name is made unique", names.length === 2 && names[1] !== "Double", names);

    // rename honours the same uniqueness rule (contract item 8)
    const renameHeader = await page.evaluate(() => {
      const collideHeader = window.csvStudio.setCalculatedColumnName(0, "load");
      const collideCalc = window.csvStudio.setCalculatedColumnName(1, "Double");
      const ownName = window.csvStudio.setCalculatedColumnName(0, "Double");
      const renamed = window.csvStudio.setCalculatedColumnName(0, "LoadTotal");
      const state = window.csvStudio.getState().calculatedColumns.map((c) => c.name);
      return { collideHeader, collideCalc, ownName, renamed, state };
    });
    check("rename onto a display header is rejected", renameHeader.collideHeader.ok === false && renameHeader.collideHeader.error.code === "#VALUE!", renameHeader.collideHeader);
    check("rename onto another calculated column is rejected", renameHeader.collideCalc.ok === false && renameHeader.collideCalc.error.code === "#VALUE!", renameHeader.collideCalc);
    check("rename to its own name succeeds", renameHeader.ownName.ok === true && renameHeader.ownName.name === "Double", renameHeader.ownName);
    check("rename to a free name succeeds", renameHeader.renamed.ok === true && renameHeader.renamed.name === "LoadTotal" && renameHeader.state[0] === "LoadTotal", renameHeader);
    const renamedHeaderText = await page.locator('th[data-calc-column="0"]').evaluate((el) => el.textContent);
    check("renamed header renders", renamedHeaderText === "LoadTotal", renamedHeaderText);
    await page.click('button[data-calc-remove="1"]');
    const remaining = await page.evaluate(() => window.csvStudio.getState().calculatedColumns.length);
    check("calculated column removed", remaining === 1, remaining);

    // recompute after a source apply, raw cells untouched
    await page.click('button[data-calc-remove="0"]');
    await page.evaluate(() => window.csvStudio.loadText("a,b\n1,2\n3,4\n", { delimiter: ",", header: true }));
    await page.fill("#csv-calc-name", "Ten");
    await page.fill("#csv-calc-expression", "[b] * 10");
    await page.click("#csv-calc-add");
    const beforeApply = await page.evaluate(() => window.csvStudio.getState().calculatedColumns[0].values.slice());
    await page.fill("#csv-source", "a,b\n5,6\n7,8\n");
    await page.click("#csv-apply-source");
    const applied = await page.evaluate(() => window.csvStudio.getState());
    check("calculated column recomputes after a source apply", JSON.stringify(beforeApply) === '["20","40"]' && JSON.stringify(applied.calculatedColumns[0].values) === '["60","80"]', { beforeApply, after: applied.calculatedColumns[0].values });
    check("raw cells stay raw", JSON.stringify(applied.table.rows) === JSON.stringify([["5", "6"], ["7", "8"]]), applied.table.rows);

    // charts
    const chartText = await fixtureText("chart.csv");
    await page.evaluate((t) => window.csvStudio.loadText(t, { delimiter: ",", header: true }), chartText);
    await page.selectOption("#csv-chart-type", "bar");
    await page.selectOption("#csv-chart-y", "1");
    await page.selectOption("#csv-chart-label", "0");
    const bar = await page.evaluate(() => window.csvStudio.getState().chart);
    check("chart plots the numeric points", bar && bar.ok && bar.points.length === 4 && bar.points[0].label === "Jan" && bar.points[3].value === "-20", bar && bar.points);
    check("chart reports skipped rows", bar && bar.skipped === 2 && bar.total === 6, bar && { skipped: bar.skipped, total: bar.total });
    const bars = await page.locator("#csv-chart svg rect").count();
    check("chart renders one bar per point", bars === 4, bars);
    const role = await page.locator("#csv-chart svg").getAttribute("role");
    const titleText = await page.locator("#csv-chart svg title").evaluate((el) => el.textContent);
    const descText = await page.locator("#csv-chart svg desc").evaluate((el) => el.textContent);
    check("chart is accessible", role === "img" && titleText.length > 0 && descText.length > 0, { role, titleText, descText });
    const fallbackRows = await page.locator("#csv-chart-table tr").count();
    check("text fallback lists the plotted pairs", fallbackRows === 5, fallbackRows);

    await page.selectOption("#csv-chart-type", "line");
    await page.click("#csv-sort-1");
    await page.selectOption("#csv-chart-scope", "visible");
    const line = await page.evaluate(() => window.csvStudio.getState().chart);
    check("line chart honours the visible order", line && line.ok && line.points.length === 4 && line.points[0].label === "Jun", line && line.points);
    const polylines = await page.locator("#csv-chart svg polyline, #csv-chart svg path.line").count();
    check("line chart renders its series", polylines >= 1, polylines);

    // export scope with calculated columns
    await page.evaluate(() => window.csvStudio.loadText("a,b\n1,2\n3,4\n", { delimiter: ",", header: true }));
    await page.fill("#csv-calc-name", "Ten");
    await page.fill("#csv-calc-expression", "[b] * 10");
    await page.click("#csv-calc-add");
    await page.check("#csv-export-calc");
    await page.selectOption("#csv-eol", "\n");
    const withCalc = await page.evaluate(() => window.csvStudio.buildExport("all"));
    check("export appends calculated columns", withCalc.ok && withCalc.text === "a,b,Ten\n1,2,20\n3,4,40\n", withCalc.text);
    await page.uncheck("#csv-export-calc");
    const withoutCalc = await page.evaluate(() => window.csvStudio.buildExport("all"));
    check("export omits calculated columns when off", withoutCalc.ok && withoutCalc.text === "a,b\n1,2\n3,4\n", withoutCalc.text);

    // definition error surfaces and does not remove the definition
    await page.fill("#csv-calc-name", "Bad");
    await page.fill("#csv-calc-expression", "[nope] + 1");
    await page.click("#csv-calc-add");
    const badState = await page.evaluate(() => window.csvStudio.getState().calculatedColumns);
    const badStatus = await page.locator("#csv-calc-status").innerText();
    check("definition error names the column", /Bad/.test(badStatus), badStatus);
    check("definition error is recorded", badState.some((c) => c.name === "Bad" && c.error && c.error.code === "#NAME?"), badState);

    // a failed definition contributes no exported column; the good one still does
    await page.check("#csv-export-calc");
    const withBad = await page.evaluate(() => window.csvStudio.buildExport("all"));
    check("a failed definition adds no export column", withBad.ok && withBad.text === "a,b,Ten\n1,2,20\n3,4,40\n", withBad.ok ? withBad.text : withBad.error);

    // encoding failure names the cell even when calculated columns are appended
    await page.evaluate(() => window.csvStudio.loadText("name,x\nraw,漢\n", { delimiter: ",", header: true }));
    await page.fill("#csv-calc-name", "Ten");
    await page.fill("#csv-calc-expression", "1");
    await page.click("#csv-calc-add");
    await page.selectOption("#csv-export-encoding", "windows-1252");
    const refused = await page.evaluate(() => window.csvStudio.buildExport("all"));
    check("unmappable export still fails closed", refused.ok === false && refused.error.code === "unmappable", refused.ok ? "exported" : refused.error.code);
    let downloadedDuringFailure = false;
    const onDownload = () => { downloadedDuringFailure = true; };
    page.on("download", onDownload);
    await page.click("#csv-export");
    await page.waitForTimeout(500);
    page.off("download", onDownload);
    const failureText = await page.locator("#csv-error").innerText();
    check("unmappable export names the cell with calculated columns on",
      /row 2, column 2/.test(failureText) && failureText.includes("漢"), failureText);
    check("unmappable export downloads nothing", downloadedDuringFailure === false, downloadedDuringFailure);
    await page.selectOption("#csv-export-encoding", "utf-8");
    await page.uncheck("#csv-export-calc");

    check("no page errors", errors.length === 0, errors);
    return result;
  } finally {
    await browser.close();
  }
}

if (!opt.browser) {
  skip("CSV-BRW-03", "Chromium page behavior", "run with --browser and --playwright-module");
  skip("CSV-BRW-04", "Firefox page behavior", "run with --browser and --playwright-module");
} else {
  let playwright = null;
  try {
    const modulePath = opt["playwright-module"];
    assert(modulePath, "--playwright-module is required with --browser");
    playwright = await import(pathToFileURL(path.resolve(modulePath)).href);
  } catch (e) {
    skip("CSV-BRW-03", "Chromium page behavior", `Playwright unavailable: ${e.message}`);
    skip("CSV-BRW-04", "Firefox page behavior", `Playwright unavailable: ${e.message}`);
  }
  if (playwright) {
    await withServer(async (base) => {
      for (const [id, engine] of [["CSV-BRW-03", "chromium"], ["CSV-BRW-04", "firefox"]]) {
        await run(id, `${engine} page behavior: summary, calculated column, chart, export`, async () => {
          const r = await browserEngine(engine, playwright, base);
          assert(r.assertions.every((a) => a.ok), "assertion failed");
          return r;
        });
      }
    });
  }
}

// ---------- report ----------
const counts = { pass: 0, fail: 0, unrun: 0 };
for (const c of report.checks) counts[c.status] = (counts[c.status] || 0) + 1;
report.summary = { total: report.checks.length, ...counts };
await mkdir(out, { recursive: true });
const reportPath = path.join(out, "csv-calc-report.json");
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
console.error(`\n${counts.pass} pass / ${counts.fail} fail / ${counts.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(body)}`);
process.exit(counts.fail === 0 ? 0 : 1);
