#!/usr/bin/env node
// Independent release-gate battery for Unified Studio 0.4.1 (US-002, US-004,
// US-006, US-007, US-008). Authored by the Architect; release metadata/docs,
// Apache-2.0 license files, and release verification scaffolding are
// Architect-authored while product bytes remain frozen from accepted gates. Two
// phases keep pre-tag verification separate from the final tag check:
//   --phase pre-tag (default): frozen candidate verification before v0.4.1 exists.
//   --phase final-tag --reviewed-head <sha>: annotated v0.4.1 must resolve exactly
//     to the reviewed frozen commit.
// Every row that cannot run is recorded unrun/blocked with the reason.
import { createHash } from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { release } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";

const { values: opt, positionals } = parseArgs({ options: {
  "peer-root": { type: "string" },
  "playwright-module": { type: "string" },
  "expect-head": { type: "string" },
  "reviewed-head": { type: "string" },
  phase: { type: "string", default: "pre-tag" },
}, allowPositionals: true, strict: true });

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = positionals[0] && path.resolve(positionals[0]);
const PHASE = opt.phase;
const usage = "node scripts/check-release-0.4.1.mjs <absolute-external-evidence-dir> --phase pre-tag --peer-root <absolute-dir> --playwright-module <path> [--expect-head <sha>] | --phase final-tag --reviewed-head <sha> [--expect-head <sha>]";
if (positionals.length !== 1 || !path.isAbsolute(positionals[0] || "") || !out || out === root ||
    out.startsWith(root + path.sep) || !["pre-tag", "final-tag"].includes(PHASE)) {
  console.error(usage);
  process.exit(2);
}
if (PHASE === "pre-tag" && (!opt["peer-root"] || !path.isAbsolute(opt["peer-root"]) || !opt["playwright-module"])) {
  console.error(usage);
  process.exit(2);
}
if (PHASE === "final-tag" && !/^[0-9a-f]{40}$/.test(opt["reviewed-head"] || "")) {
  console.error(usage);
  process.exit(2);
}
const peerRoot = opt["peer-root"] ? path.resolve(opt["peer-root"]) : null;
const TAG = "v0.4.1";
const BASE = "aef30802ab554ee12c52d4f61532c21919318be6";
const VERSION = "0.4.1";
const PRIOR_TAG = "v0.4.0";
const PRIOR_TAG_COMMIT = "940aeb4e3e547b87fe5d9f74502c6968b23bc158";
const PRIOR_TAG_TREE = "43df4515a1221b2172bfc2fe566ca80affd1f5ef";
const EARLIER_TAG = "v0.3.0";
const EARLIER_TAG_COMMIT = "e08c0b6cf6929b1c487d99c62031c1114f216af5";
const EARLIER_TAG_TREE = "caab3a60f76d6e21cd112f5899c35d40343decd9";
const EARLIEST_TAG = "v0.2.0";
const EARLIEST_TAG_COMMIT = "8ce4016896d97a9e2cbcd24510f9736275d2060c";
const RUNTIME_INPUTS = [
  "launcher/main.ts", "launcher/transfer.ts", "launcher/exec.ts", "launcher/exec.html", "launcher/exec.js",
  "launcher/app.js", "launcher/index.html", "contracts/v1/index.ts",
  "adapters/notepad/studio-workbench-adapter.js", "adapters/notepad/derive.mjs", "adapters/notepad/workbench-derivation.json",
  "adapters/markdown/markdown-workbench-adapter.js", "adapters/markdown/derive.mjs", "adapters/markdown/workbench-derivation.json",
  "adapters/notebook/notebook-workbench-adapter.js", "adapters/notebook/derive.mjs", "adapters/notebook/workbench-derivation.json",
  "adapters/csv/csv-workbench-adapter.js", "adapters/csv/derive.mjs", "adapters/csv/workbench-derivation.json",
  "workbenches/csv/index.html", "workbenches/csv/csv-ui.js", "workbenches/csv/csv-core.js", "workbenches/csv/csv-calc.js",
  "adapters/structured/structured-workbench-adapter.js", "adapters/structured/derive.mjs", "adapters/structured/workbench-derivation.json",
  "workbenches/structured/index.html", "workbenches/structured/structured-ui.js", "workbenches/structured/structured-core.js",
];
const AUTHORIZED = new Set([
  "VERSION", "LICENSE", "NOTICE", "README.md", "docs/release.md", "docs/architecture.md", "model/README.md",
  "docs/handoffs/release-0.4.1.md",
  "scripts/check-release-0.4.1.mjs", "scripts/release-rehearse-0.4.1.mjs",
  "scripts/check-mg7.mjs", "scripts/check-mg7-remediation.mjs",
  "scripts/check-structured-json-schema.mjs", "scripts/check-structured-xml-schema.mjs",
  "scripts/check-csv-schema-validation.mjs", "scripts/check-structured-html.mjs",
  "scripts/check-structured-xml.mjs", "scripts/check-csv-launcher.mjs",
]);
const FROZEN = [
  "launcher", "contracts", "scripts/fixtures", "adapters", "workbenches",
  "model/unified-studio.sysml",
  "scripts/package-mg3.mjs", "scripts/verify-pins.mjs", "scripts/release-rehearse.mjs",
  "scripts/check-structured.mjs", "scripts/check-csv.mjs", "scripts/check-csv-calc.mjs",
  "scripts/check-csv-transfers.mjs", "scripts/check-csv-last-workspace.mjs",
  "scripts/check-release-0.2.0.mjs", "scripts/check-release-0.3.0.mjs",
  "scripts/check-release-0.4.0.mjs", "scripts/release-rehearse-0.4.0.mjs",
  "scripts/check-structured-launcher.mjs", "scripts/check-structured-editing.mjs",
  "scripts/check-structured-transfers.mjs", "scripts/check-structured-tree-edit.mjs",
  "scripts/check-structured-xml-tree-edit.mjs", "scripts/check-structured-html-tree-edit.mjs",
  "scripts/check-structured-serializers.mjs",
  "docs/handoffs/release-0.2.0.md", "docs/handoffs/release-0.3.0.md", "docs/handoffs/release-0.4.0.md",
  "docs/handoffs/structured-json-schema.md", "docs/handoffs/structured-xml-schema.md",
  "docs/handoffs/csv-schema-validation.md",
  "scripts/check-mg3.mjs", "scripts/check-mg4.mjs", "scripts/check-mg4-markdown.mjs",
  "scripts/check-mg4-notebook.mjs", "scripts/check-mg5.mjs", "scripts/check-mg6.mjs",
  "opencode.json", "package.json", ".gitattributes",
];
// check-mg7* and check-structured-* scope/doc amendments for 0.4.1 are authorized,
// so they are not in FROZEN above; all product bytes and historical release records are.

await mkdir(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const gitTry = (args) => {
  try { return { ok: true, out: execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim() }; }
  catch { return { ok: false, out: "" }; }
};
const read = (p) => readFile(path.join(root, p));
const gitFile = (commit, p) => execFileSync("git", ["show", `${commit}:${p}`], { cwd: root, maxBuffer: 1 << 28 });
const releaseRecordMatches = (doc) => doc.includes(VERSION) && doc.includes(TAG) &&
  /This is the 0\.4\.1 release record \(2026-12-20\), prepared at the frozen 0\.4\.1 candidate/.test(doc) &&
  /\*\*Version:\*\* `0\.4\.1`/.test(doc);

const report = {
  kind: `Unified Studio ${VERSION} independent release-gate battery (${PHASE})`,
  phase: PHASE,
  candidate: { root, head: null, tree: null, clean: null },
  requirements: ["US-002", "US-004", "US-006", "US-007", "US-008"],
  environment: {
    platform: process.platform, release: release(), node: process.version, peerRoot,
    tag: TAG, playwrightModule: opt["playwright-module"] ? path.resolve(opt["playwright-module"]) : null,
    reviewedHead: opt["reviewed-head"] || null,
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
let builtPackage = null;
let rehearsalReport = null;

if (PHASE === "final-tag") {
  const reviewedHead = opt["reviewed-head"];
  report.reviewedHead = reviewedHead;
  await run("REL-TAG-01", "Annotated v0.4.1 tag resolves exactly to the reviewed frozen commit and historical tags remain intact", "US-002, US-008", async () => {
    assert(!report.candidate.error, `candidate identity error: ${report.candidate.error}`);
    const tagType = git(["cat-file", "-t", `refs/tags/${TAG}`]);
    assert(tagType === "tag", `refs/tags/${TAG} is type ${tagType}, not annotated tag`);
    const tagCommit = git(["rev-parse", `${TAG}^{commit}`]);
    assert(tagCommit === reviewedHead, `${TAG} commit ${tagCommit} != reviewed commit ${reviewedHead}`);
    const tagTree = git(["rev-parse", `${TAG}^{tree}`]);
    assert(tagTree === git(["rev-parse", `${tagCommit}^{tree}`]), `${TAG} tree ${tagTree} does not match its commit tree`);
    assert(tagTree === git(["rev-parse", `${reviewedHead}^{tree}`]), `${TAG} tree ${tagTree} != reviewed commit tree`);
    const tagVersion = gitFile(tagCommit, "VERSION").toString("utf8");
    assert(tagVersion === `${VERSION}\n`, `${TAG} commit VERSION is ${JSON.stringify(tagVersion)}`);
    const tagMessage = git(["for-each-ref", `refs/tags/${TAG}`, "--format=%(contents)"]);
    assert(/0\.4\.1/.test(tagMessage), `tag annotation does not name 0.4.1: ${JSON.stringify(tagMessage.slice(0, 160))}`);
    const tagReleaseDoc = gitFile(tagCommit, "docs/release.md").toString("utf8");
    assert(releaseRecordMatches(tagReleaseDoc), "tagged release record does not match the 0.4.1/tag release-record predicate");
    let reviewedAncestor = false;
    try { execFileSync("git", ["merge-base", "--is-ancestor", reviewedHead, report.candidate.head], { cwd: root }); reviewedAncestor = true; } catch { reviewedAncestor = false; }
    assert(reviewedAncestor, `reviewed commit ${reviewedHead} is not an ancestor of HEAD ${report.candidate.head}`);
    const changed = git(["diff", "--name-only", `${reviewedHead}..HEAD`]).split(/\r?\n/).filter(Boolean);
    assert(changed.length === 0 || eq(changed, ["docs/handoffs/release-0.4.1.md"]),
      `files changed after reviewed commit ${reviewedHead} other than the gate-record handoff: ${JSON.stringify(changed)}`);
    const packageChanged = git(["diff", "--name-only", `${reviewedHead}..HEAD`, "--", "VERSION", "LICENSE", "NOTICE", ...RUNTIME_INPUTS]).split(/\r?\n/).filter(Boolean);
    assert(packageChanged.length === 0, `package inputs changed after reviewed commit: ${JSON.stringify(packageChanged)}`);
    const priorType = git(["cat-file", "-t", `refs/tags/${PRIOR_TAG}`]);
    assert(priorType === "tag" && git(["rev-parse", `${PRIOR_TAG}^{commit}`]) === PRIOR_TAG_COMMIT &&
      git(["rev-parse", `${PRIOR_TAG}^{tree}`]) === PRIOR_TAG_TREE && gitFile(PRIOR_TAG_COMMIT, "VERSION").toString("utf8") === "0.4.0\n",
      "historical v0.4.0 tag no longer peels to its release commit/tree/version");
    let priorAncestor = false;
    try { execFileSync("git", ["merge-base", "--is-ancestor", PRIOR_TAG_COMMIT, report.candidate.head], { cwd: root }); priorAncestor = true; } catch { priorAncestor = false; }
    assert(priorAncestor, "historical v0.4.0 release commit is not an ancestor of HEAD");
    const earlierType = git(["cat-file", "-t", `refs/tags/${EARLIER_TAG}`]);
    assert(earlierType === "tag" && git(["rev-parse", `${EARLIER_TAG}^{commit}`]) === EARLIER_TAG_COMMIT &&
      git(["rev-parse", `${EARLIER_TAG}^{tree}`]) === EARLIER_TAG_TREE && gitFile(EARLIER_TAG_COMMIT, "VERSION").toString("utf8") === "0.3.0\n",
      "historical v0.3.0 tag no longer peels to its release commit/tree/version");
    let earlierAncestor = false;
    try { execFileSync("git", ["merge-base", "--is-ancestor", EARLIER_TAG_COMMIT, report.candidate.head], { cwd: root }); earlierAncestor = true; } catch { earlierAncestor = false; }
    assert(earlierAncestor, "historical v0.3.0 release commit is not an ancestor of HEAD");
    const earliestType = git(["cat-file", "-t", `refs/tags/${EARLIEST_TAG}`]);
    assert(earliestType === "tag" && git(["rev-parse", `${EARLIEST_TAG}^{commit}`]) === EARLIEST_TAG_COMMIT, "historical v0.2.0 tag no longer peels to its release commit");
    let earliestAncestor = false;
    try { execFileSync("git", ["merge-base", "--is-ancestor", EARLIEST_TAG_COMMIT, report.candidate.head], { cwd: root }); earliestAncestor = true; } catch { earliestAncestor = false; }
    assert(earliestAncestor, "historical v0.2.0 release commit is not an ancestor of HEAD");
    return { tag: TAG, tagObjectType: tagType, reviewedHead, tagCommit, tagTree, tagVersion, reviewedAncestor,
      changedSinceReviewed: changed, packageInputsUnchangedAfterReview: true,
      priorTag: PRIOR_TAG, priorTagCommit: PRIOR_TAG_COMMIT, priorTagTree: PRIOR_TAG_TREE, priorTagAncestor: priorAncestor,
      earlierTag: EARLIER_TAG, earlierTagCommit: EARLIER_TAG_COMMIT, earlierTagTree: EARLIER_TAG_TREE, earlierTagAncestor: earlierAncestor,
      earliestTag: EARLIEST_TAG, earliestTagCommit: EARLIEST_TAG_COMMIT, earliestTagAncestor: earliestAncestor,
      tagAnnotationSha256: sha(Buffer.from(tagMessage)), tagMessage: tagMessage.slice(0, 240) };
  });
  await run("REL-TAG-SELF-02", "Final tag check: clean worktree, battery bytes tracked and unchanged, tag still exactly reviewed commit", "US-008", async () => {
    assert(!report.candidate.error, `candidate identity error: ${report.candidate.error}`);
    const status = git(["status", "--porcelain", "-uall"]);
    assert(status === "", `worktree became dirty during final tag check:\n${status}`);
    assert(git(["ls-files", "--error-unmatch", "scripts/check-release-0.4.1.mjs"]) === "scripts/check-release-0.4.1.mjs", "battery is not tracked");
    const disk = await read("scripts/check-release-0.4.1.mjs");
    const committed = gitFile("HEAD", "scripts/check-release-0.4.1.mjs");
    assert(disk.equals(committed), `battery bytes differ from HEAD (${sha(disk)} vs ${sha(committed)})`);
    assert(git(["rev-parse", `${TAG}^{commit}`]) === reviewedHead, `${TAG} no longer resolves exactly to reviewed commit ${reviewedHead}`);
    const priorType = git(["cat-file", "-t", `refs/tags/${PRIOR_TAG}`]);
    assert(priorType === "tag" && git(["rev-parse", `${PRIOR_TAG}^{commit}`]) === PRIOR_TAG_COMMIT && git(["rev-parse", `${PRIOR_TAG}^{tree}`]) === PRIOR_TAG_TREE, "historical v0.4.0 tag changed during final tag check");
    const earlierType = git(["cat-file", "-t", `refs/tags/${EARLIER_TAG}`]);
    assert(earlierType === "tag" && git(["rev-parse", `${EARLIER_TAG}^{commit}`]) === EARLIER_TAG_COMMIT && git(["rev-parse", `${EARLIER_TAG}^{tree}`]) === EARLIER_TAG_TREE, "historical v0.3.0 tag changed during final tag check");
    const earliestType = git(["cat-file", "-t", `refs/tags/${EARLIEST_TAG}`]);
    assert(earliestType === "tag" && git(["rev-parse", `${EARLIEST_TAG}^{commit}`]) === EARLIEST_TAG_COMMIT, "historical v0.2.0 tag changed during final tag check");
    for (const [label, commit] of [[PRIOR_TAG, PRIOR_TAG_COMMIT], [EARLIER_TAG, EARLIER_TAG_COMMIT], [EARLIEST_TAG, EARLIEST_TAG_COMMIT]]) {
      let ancestor = false;
      try { execFileSync("git", ["merge-base", "--is-ancestor", commit, report.candidate.head], { cwd: root }); ancestor = true; } catch { ancestor = false; }
      assert(ancestor, `historical ${label} release commit is not an ancestor of HEAD`);
    }
    assert(git(["rev-parse", "HEAD^{commit}"]) === report.candidate.head, "HEAD moved during final tag check");
    return { head: report.candidate.head, tree: report.candidate.tree, clean: true, batterySha256: sha(disk), tag: TAG, reviewedHead, historicalTagsIntact: true };
  });
  report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
  report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
  report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
  const reportPath = path.join(out, `release-${VERSION}-tag-report.json`);
  const body = JSON.stringify(report, null, 2) + "\n";
  await writeFile(reportPath, body);
  const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
  console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.blocked} blocked / ${report.summary.unrun} unrun`);
  console.error(`report: ${reportPath}`);
  console.error(`report sha256: ${sha(await readFile(reportPath))}`);
  process.exit(hasFail ? 1 : 0);
}

// =============================== PRE-TAG VERIFICATION ===============================
const playwrightModule = path.resolve(opt["playwright-module"]);

await run("REL-SELF-01", "Frozen identity, clean tree, exact 0.4.1 release scope, route and frozen-path boundary", "US-002, US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  report.candidate.clean = status === "";
  assert(report.candidate.clean, `worktree is not clean at start:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-release-0.4.1.mjs"]) === "scripts/check-release-0.4.1.mjs", "battery file is not tracked");
  assert(!report.candidate.error, `candidate identity error: ${report.candidate.error}`);
  const main = (await read("launcher/main.ts")).toString("utf8");
  const transfer = (await read("launcher/transfer.ts")).toString("utf8");
  const routes = [...new Set([...main.matchAll(/["'](\/api\/v1\/[^"']+)["']/g)].map((m) => m[1]))].sort();
  assert(eq(routes, ["/api/v1/read", "/api/v1/save"]), `main.ts API route literals changed: ${JSON.stringify(routes)}`);
  const launcherRoutes = [...new Set([...(main + "\n" + transfer).matchAll(/["'](\/api\/v1\/[^"']+)["']/g)].map((m) => m[1]))].sort();
  assert(eq(launcherRoutes, ["/api/v1/read", "/api/v1/save", "/api/v1/transfer"]), `launcher API route literals changed: ${JSON.stringify(launcherRoutes)}`);
  const changed = git(["diff", "--name-only", `${BASE}..HEAD`]).split(/\r?\n/).filter(Boolean);
  const outside = changed.filter((p) => !AUTHORIZED.has(p));
  assert(outside.length === 0, `paths outside the authorized set since ${BASE}: ${JSON.stringify(outside)}`);
  const frozenChanged = git(["diff", "--name-only", `${BASE}..HEAD`, "--", ...FROZEN]).split(/\r?\n/).filter(Boolean);
  assert(frozenChanged.length === 0, `frozen paths changed since ${BASE}: ${JSON.stringify(frozenChanged)}`);
  const files = {};
  for (const p of [...AUTHORIZED].sort()) {
    try { files[p] = sha(await read(p)); } catch { files[p] = null; }
  }
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, changedPaths: changed, files };
});

await run("REL-VERSION-01", "Version 0.4.1, Apache-2.0 license and package metadata, historical tags intact, v0.4.1 tag pending until post-gate freeze", "US-002, US-008", async () => {
  const versionText = (await read("VERSION")).toString("utf8");
  assert(versionText === `${VERSION}\n`, `VERSION is ${JSON.stringify(versionText)}`);
  const pkg = JSON.parse((await read("package.json")).toString("utf8"));
  assert(pkg.private === true, `package.json is not private: ${JSON.stringify(pkg.private)}`);
  const license = (await read("LICENSE")).toString("utf8");
  assert(/Apache License/i.test(license) && /Version 2\.0/.test(license) && /Copyright 2026 KupipiKuki/.test(license), "LICENSE is not the Apache-2.0 text with the recorded copyright");
  const notice = (await read("NOTICE")).toString("utf8");
  assert(/Unified Studio/.test(notice) && /Copyright 2026 KupipiKuki/.test(notice), "NOTICE is missing the recorded copyright");
  const pending = gitTry(["rev-parse", "--verify", "--quiet", `refs/tags/${TAG}`]);
  assert(!pending.ok, `pre-tag verification requires ${TAG} to be absent before Sol review and gate closure; observed ${pending.out}`);
  const priorType = git(["cat-file", "-t", `refs/tags/${PRIOR_TAG}`]);
  assert(priorType === "tag", `refs/tags/${PRIOR_TAG} is type ${priorType}, not annotated tag`);
  const priorCommit = git(["rev-parse", `${PRIOR_TAG}^{commit}`]);
  const priorTree = git(["rev-parse", `${PRIOR_TAG}^{tree}`]);
  assert(priorCommit === PRIOR_TAG_COMMIT && priorTree === PRIOR_TAG_TREE, `historical ${PRIOR_TAG} tag changed: ${priorCommit}/${priorTree}`);
  assert(gitFile(PRIOR_TAG_COMMIT, "VERSION").toString("utf8") === "0.4.0\n", "v0.4.0 commit VERSION changed");
  let priorAncestor = false;
  try { execFileSync("git", ["merge-base", "--is-ancestor", PRIOR_TAG_COMMIT, report.candidate.head], { cwd: root }); priorAncestor = true; } catch { priorAncestor = false; }
  assert(priorAncestor, "historical v0.4.0 release commit is not an ancestor of HEAD");
  const earlierType = git(["cat-file", "-t", `refs/tags/${EARLIER_TAG}`]);
  assert(earlierType === "tag" && git(["rev-parse", `${EARLIER_TAG}^{commit}`]) === EARLIER_TAG_COMMIT &&
    git(["rev-parse", `${EARLIER_TAG}^{tree}`]) === EARLIER_TAG_TREE && gitFile(EARLIER_TAG_COMMIT, "VERSION").toString("utf8") === "0.3.0\n", "historical v0.3.0 tag changed");
  let earlierAncestor = false;
  try { execFileSync("git", ["merge-base", "--is-ancestor", EARLIER_TAG_COMMIT, report.candidate.head], { cwd: root }); earlierAncestor = true; } catch { earlierAncestor = false; }
  assert(earlierAncestor, "historical v0.3.0 release commit is not an ancestor of HEAD");
  const earliestType = git(["cat-file", "-t", `refs/tags/${EARLIEST_TAG}`]);
  assert(earliestType === "tag" && git(["rev-parse", `${EARLIEST_TAG}^{commit}`]) === EARLIEST_TAG_COMMIT, "historical v0.2.0 tag changed");
  let earliestAncestor = false;
  try { execFileSync("git", ["merge-base", "--is-ancestor", EARLIEST_TAG_COMMIT, report.candidate.head], { cwd: root }); earliestAncestor = true; } catch { earliestAncestor = false; }
  assert(earliestAncestor, "historical v0.2.0 release commit is not an ancestor of HEAD");
  return { version: VERSION, tag: TAG, tagPending: true, packagePrivate: true, license: "Apache-2.0",
    priorTag: PRIOR_TAG, priorTagObjectType: priorType, priorTagCommit: priorCommit, priorTagTree: priorTree, priorTagAncestor: priorAncestor,
    earlierTag: EARLIER_TAG, earlierTagCommit: EARLIER_TAG_COMMIT, earlierTagTree: EARLIER_TAG_TREE, earlierTagAncestor: earlierAncestor,
    earliestTag: EARLIEST_TAG, earliestTagCommit: EARLIEST_TAG_COMMIT, earliestTagAncestor: earliestAncestor };
});

await run("REL-DOCS-01", "Release record, README, architecture, and requirement trace describe 0.4.1, Apache-2.0 license, and carried backlog decisions", "US-004, US-006, US-007, US-008", async () => {
  const releaseDoc = (await read("docs/release.md")).toString("utf8");
  const readme = (await read("README.md")).toString("utf8");
  const arch = (await read("docs/architecture.md")).toString("utf8");
  const modelReadme = (await read("model/README.md")).toString("utf8");
  const lower = releaseDoc.toLowerCase();
  assert(releaseRecordMatches(releaseDoc), "release record does not match the shared 0.4.1/tag predicate (same check used in final-tag phase)");
  for (const needle of ["0.4.1", "v0.4.1", "apache-2.0", "license", "notice", "github", "gpl", "not distributed", "cdn", "offline"]) {
    assert(lower.includes(needle), `release doc missing ${JSON.stringify(needle)}`);
  }
  for (const needle of ["Delivered workbenches (0.4.0, carried in 0.4.1)", "structured-json-schema.md#gate-evidence",
    "structured-xml-schema.md#gate-evidence", "csv-schema-validation.md#gate-evidence",
    "release-0.4.0.md", "release-0.4.1.md", "30 allowlisted runtime files", "32 package entries", "0.1.0 (MG7)",
    "release-0.3.0.md", "release-0.2.0.md", "Frictionless Table Schema", "JSON Schema", "XML Schema (XSD)",
    "Format conversion and batch transform", "Runtime size limits (separate)", "HTML and broader schema safety",
    "Peer-owned backlog", "release-rehearse-0.4.1.mjs", "v0.4.0", "Apache-2.0", "LICENSE", "NOTICE", "7A"]) {
    assert(releaseDoc.includes(needle), `release doc missing ${JSON.stringify(needle)}`);
  }
  assert(/Structured execution\s+is closed as data-only\s+\(not offered\)/i.test(releaseDoc), "release doc missing closed data-only Structured execution decision");
  assert(/doctype/i.test(releaseDoc) && /entity expansion/i.test(releaseDoc) && /schema DTD/i.test(releaseDoc) && /never rendered or executed/i.test(releaseDoc), "release doc missing precise HTML/schema safety statement");
  assert(/2 MiB[^.\n]*(framing|framing and encoded)|framing[^.\n]*2 MiB/i.test(releaseDoc) && /32 MiB per file|32 MiB workspace file/i.test(releaseDoc), "release doc missing separate 2 MiB request / 32 MiB file limits");
  assert(/effective saved (document )?payload can be smaller/i.test(releaseDoc), "release doc missing effective save payload note");
  assert(/Apache-2\.0/i.test(releaseDoc) && /GitHub/.test(releaseDoc) && /out of scope|undelivered/i.test(releaseDoc), "release doc missing license/publication exclusions");
  assert(/XS-01/.test(releaseDoc) && /XS-02/.test(releaseDoc) && /XS-03/.test(releaseDoc) && /peer-owned/i.test(releaseDoc) && /\.ipynb/.test(releaseDoc), "release doc missing peer-owned/.ipynb statuses");
  assert(!/execution remains planned/i.test(releaseDoc), "release doc still says execution remains planned");
  for (const needle of ["0.4.1", "v0.4.1", "0.4.0", "Apache-2.0", "LICENSE", "NOTICE", "GitHub", "CSV Studio (US-006, delivered)", "Structured Studio (US-007, delivered)", "docs/release.md"]) {
    assert(readme.includes(needle), `README missing ${JSON.stringify(needle)}`);
  }
  assert(!/remaining planned work/i.test(readme), "README still says remaining planned work");
  assert(/structured execution is closed as data-only \(not offered\)/i.test(readme), "README missing closed data-only Structured execution wording");
  assert(/Format conversion and batch transform \| Deferred/i.test(readme) && /HTML rendering\/preview\/execution and broader schema safety \| Out of scope\/fail-closed/i.test(readme), "README missing backlog decision rows");
  assert(/records delivered workbench delivery status separately from the remaining backlog decisions/i.test(readme), "README roadmap intro does not separate delivered work and remaining decisions");
  assert(/Runtime size limits \| Documented and enforced separately: the JSON request cap is 2 MiB/i.test(readme) && /workspace file cap is 32 MiB/i.test(readme), "README limits not documented separately");
  assert(/Public distribution and licensing \| Decided \(7A, 2026-12-20\): Apache-2\.0 source license/i.test(readme), "README missing Apache-2.0/GitHub licensing decision");
  assert(readme.includes("scripts/release-rehearse-0.4.1.mjs") && /exact reviewed candidate only after the pre-tag gate and independent review/i.test(readme), "README does not direct users to the immediate v0.4.0 rehearsal and post-gate tagging wording");
  assert(/publication decision \(7A\) targets the GitHub remote's main branch and version tags after the release gate/i.test(readme), "README does not distinguish publication decision from completed publication");
  assert(/applied to the exact reviewed commit \(the frozen 0\.4\.1 candidate\) only after pre-tag gate\s+verification/i.test(releaseDoc) && /prepared at the frozen 0\.4\.1 candidate/i.test(releaseDoc), "release record claims tag/acceptance completed before pre-tag gate");
  assert(/publication target is the GitHub repository's main branch and version tags \(publication\s+occurs after the release gate\)/i.test(releaseDoc) && /prepared for publication through the GitHub repository's\s+main branch and version tags/i.test(releaseDoc), "release record does not distinguish publication decision from completed publication");
  assert(/the release gate for applying the annotated `v0\.4\.1` tag to the\s+exact reviewed release candidate only after separate pre-tag verification and\s+independent review/i.test(releaseDoc), "release record verification history does not keep v0.4.1 tag application pending/conditional");
  assert(/annotated tag `v0\.4\.1` is applied to the exact reviewed commit only after pre-tag verification and independent review/i.test(arch), "architecture status does not keep v0.4.1 tag application conditional");
  const preTagClaimDocs = [readme, releaseDoc, arch].join("\n");
  assert(!/are published to the GitHub remote/i.test(preTagClaimDocs) && !/is published through the GitHub repository's main branch/i.test(preTagClaimDocs), "pre-tag docs claim publication already occurred");
  assert(!/annotated tag `v0\.4\.1` applied to the exact reviewed commit/i.test(arch) && !/the annotated `v0\.4\.1` tag on the exact reviewed release\s+candidate/i.test(releaseDoc), "pre-tag docs claim v0.4.1 tag already applied");
  assert(/use only loopback service requests and make no external network requests/i.test(releaseDoc) && /no loopback, external, or XHR\/fetch requests during validation/i.test(releaseDoc), "release record does not distinguish loopback local operations from zero-request validation");
  assert(/literal `<!DOCTYPE` anywhere in schema text, including inside an otherwise ignored schema comment/i.test(releaseDoc) && /conservative fail-closed/i.test(releaseDoc), "release record does not record the accepted XSD comment precheck limitation");
  for (const needle of ["0.4.1", "v0.4.1", "release-0.4.1.md#gate-evidence", "delivered in 0.4.0",
    "Format conversion and batch transform | Deferred", "HTML rendering/preview/execution and broader schema safety | Out of scope/fail-closed",
    "Structured Studio execution | Closed as data-only/not offered in 0.4.0", "Runtime size limits | Documented and enforced separately",
    "Apache-2.0", "LICENSE", "NOTICE", "GitHub", "7A", "XS-01", "XS-02", "XS-03", ".ipynb"]) {
    assert(arch.includes(needle), `architecture doc missing ${JSON.stringify(needle)}`);
  }
  assert(/distinguishes delivered workbench increments/i.test(arch) && !/The following items are explicitly \*\*not\*\* delivered/i.test(arch), "architecture roadmap intro still says all rows are undelivered");
  assert(/structured execution is closed as data-only \(not offered\)/i.test(arch), "architecture missing closed data-only Structured execution wording");
  assert(/schema DTD declarations/i.test(arch) && /DOCTYPE text as inert source/i.test(arch) && /entity expansion are unsupported/i.test(arch), "architecture missing precise DTD/remote/entity wording");
  assert(!/execution remains planned/i.test(arch), "architecture still says execution remains planned");
  assert(modelReadme.includes("Active release wording: Structured Studio execution is closed as data-only (not offered)") &&
    modelReadme.includes("Release 0.4.1 (2026-12-20) adds the Apache-2.0 source license (LICENSE/NOTICE)"),
    "model README missing active release wording/license");
  return { releaseBytes: Buffer.byteLength(releaseDoc), readmeBytes: Buffer.byteLength(readme), archBytes: Buffer.byteLength(arch), modelReadmeBytes: Buffer.byteLength(modelReadme), version: VERSION, license: "Apache-2.0" };
});

const walkFiles = async (dir) => {
  const files = [];
  const walk = async (current) => {
    for (const e of await readdir(current, { withFileTypes: true })) {
      const full = path.join(current, e.name);
      if (e.isDirectory()) await walk(full); else files.push(path.relative(dir, full).split(path.sep).join("/"));
    }
  };
  await walk(dir);
  return files.sort();
};

await run("REL-PKG-01", "Deterministic 0.4.1 package, manifest, contents, boundaries, and packaged validator smoke", "US-002, US-008", async () => {
  const build = async (label) => {
    const dir = path.join(out, `package-${label}`);
    await rm(dir, { recursive: true, force: true });
    const r = spawnSync(process.execPath, [path.join(root, "scripts/package-mg3.mjs"), dir], { cwd: root, encoding: "utf8", timeout: 120000 });
    assert(r.status === 0, `package build ${label} failed: ${(r.stderr || r.stdout).slice(-700)}`);
    const files = await walkFiles(dir);
    const manifestBytes = await readFile(path.join(dir, "release-manifest.json"));
    return { dir, files, manifestBytes, manifest: JSON.parse(manifestBytes.toString("utf8")) };
  };
  const a = await build("a"), b = await build("b");
  assert(a.manifestBytes.equals(b.manifestBytes), "release manifest differs between two builds");
  assert(eq(a.files, b.files), "package file list differs between builds");
  for (const name of a.files.filter((n) => n !== "release-manifest.json")) {
    assert(sha(await readFile(path.join(a.dir, name))) === sha(await readFile(path.join(b.dir, name))), `package file differs between builds: ${name}`);
  }
  const expectedEntries = [...RUNTIME_INPUTS, "README.md", "release-manifest.json"].sort();
  assert(eq(a.files, expectedEntries), `package entries differ: ${JSON.stringify(a.files)}`);
  assert(a.files.length === 32 && Object.keys(a.manifest.files || {}).length === 31, `package counts ${a.files.length}/${Object.keys(a.manifest.files || {}).length}`);
  const m = a.manifest;
  assert(m.kind === "unified-studio-release-manifest" && m.schemaVersion === 1, `manifest kind/schema ${m.kind}/${m.schemaVersion}`);
  assert(m.version === VERSION, `manifest version ${m.version}`);
  assert(m.suite?.revision === report.candidate.head && m.suite?.tree === report.candidate.tree, `manifest suite identity mismatch: ${JSON.stringify(m.suite)}`);
  assert(m.inputsVerifiedAgainst === report.candidate.head, `inputsVerifiedAgainst ${m.inputsVerifiedAgainst} != HEAD`);
  assert(typeof m.node === "string" && m.node.length > 0, "manifest node missing");
  for (const app of ["notepad", "markdown", "notebook"]) {
    const manifest = JSON.parse((await read(`adapters/${app}/workbench-derivation.json`)).toString("utf8"));
    const peer = m.peers?.[app];
    assert(peer, `manifest missing peer ${app}`);
    assert(peer.sourceRepo === manifest.sourceRepo && peer.sourceFile === manifest.sourceFile &&
      peer.commit === manifest.sourceCommits.launcherPin && peer.blob === manifest.sourceBlob &&
      peer.bytes === manifest.sourceBytes && peer.sha256 === (typeof manifest.sourceSha256 === "string" ? manifest.sourceSha256 : null),
      `manifest peer pin mismatch for ${app}: ${JSON.stringify(peer)}`);
  }
  assert(eq(Object.keys(m.peers || {}).sort(), ["markdown", "notebook", "notepad"]), `manifest peers keys ${JSON.stringify(Object.keys(m.peers || {}))}`);
  const expectedFiles = [...RUNTIME_INPUTS, "README.md"].sort();
  assert(eq(Object.keys(m.files || {}).sort(), expectedFiles), `manifest files keys differ: ${JSON.stringify(Object.keys(m.files || {}).sort())}`);
  for (const name of expectedFiles) assert(m.files[name] === sha(await readFile(path.join(a.dir, name))), `manifest file hash mismatch for ${name}`);
  for (const name of a.files) {
    assert(!/(^|\/)(LICEN[CS]E|COPYING|NOTICE)$/i.test(name) || ["LICENSE", "NOTICE"].includes(name), `package contains unexpected license/notice file ${name}`);
    assert(!/\.(wasm|whl|zip)$/i.test(name), `package contains runtime asset ${name}`);
  }
  const generatedReadme = (await readFile(path.join(a.dir, "README.md"))).toString("utf8");
  for (const needle of ["Release 0.4.1", "docs/release.md", "CSV assets", "Structured assets", "not distributed"]) {
    assert(generatedReadme.includes(needle), `package README missing ${JSON.stringify(needle)}`);
  }
  const pinned = [];
  for (const app of ["notepad", "markdown", "notebook"]) {
    const manifest = JSON.parse((await read(`adapters/${app}/workbench-derivation.json`)).toString("utf8"));
    const expected = execFileSync("git", ["-C", path.join(peerRoot, manifest.sourceRepo), "show", `${manifest.sourceCommits.launcherPin}:${manifest.sourceFile}`], { maxBuffer: 1 << 28 });
    pinned.push({ app, bytes: expected, prefix: expected.subarray(0, 96), mid: expected.subarray(Math.floor(expected.length / 2), Math.floor(expected.length / 2) + 96) });
  }
  for (const name of a.files) {
    const bytes = await readFile(path.join(a.dir, name));
    for (const p of pinned) assert(!bytes.includes(p.prefix) && !bytes.includes(p.mid), `package ${name} contains ${p.app} peer bytes`);
  }
  const ws = path.join(out, "package-ws");
  await rm(ws, { recursive: true, force: true }); await mkdir(ws, { recursive: true });
  await writeFile(path.join(ws, "seed.txt"), "release smoke\n");
  const child = spawn(process.execPath, [path.join(a.dir, "launcher/main.ts"), "--peer-root", peerRoot, "--workspace", ws, "--close-on-stdin-end"],
    { cwd: a.dir, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const lines = createInterface({ input: child.stdout });
  let stderr = "";
  child.stderr.on("data", (b) => { if (stderr.length < 5000) stderr += b.toString(); });
  const closed = new Promise((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
  try {
    const readyLine = await Promise.race([
      new Promise((resolve, reject) => { lines.once("line", resolve); child.once("error", reject); }),
      delay(30000).then(() => { throw Error(`packaged readiness timeout ${stderr}`); }),
      closed.then((x) => { throw Error(`packaged launcher exited ${JSON.stringify(x)} ${stderr}`); }),
    ]);
    const app = JSON.parse(readyLine);
    assert(app.origin.startsWith("http://127.0.0.1:") && app.peerOrigin && app.peerOrigin !== app.origin, `packaged origins ${JSON.stringify(app)}`);
    const session = await fetch(app.origin + "/session.json").then((r) => r.json());
    assert(session.sessionToken && session.peerOrigin === app.peerOrigin && session.execOrigin && session.execOrigin !== app.origin && session.execOrigin !== app.peerOrigin,
      `session origins/token mismatch: ${JSON.stringify({ peerOrigin: session.peerOrigin, execOrigin: session.execOrigin, hasToken: Boolean(session.sessionToken) })}`);
    const routes = {};
    const get = async (base, route) => {
      const res = await fetch(base + route);
      const bytes = Buffer.from(await res.arrayBuffer());
      return { res, bytes };
    };
    for (const p of pinned) {
      const route = `/${p.app}.html`;
      const { res, bytes } = await get(app.peerOrigin, route);
      assert(res.status === 200 && bytes.equals(p.bytes), `packaged ${route} not byte-exact (${res.status}, ${bytes.length}/${p.bytes.length})`);
      routes[route] = { status: res.status, sha256: sha(bytes), bytes: bytes.length };
    }
    for (const [route, file, type] of [
      ["/csv.html", "workbenches/csv/index.html", "text/html"],
      ["/structured.html", "workbenches/structured/index.html", "text/html"],
      ["/csv-ui.js", "workbenches/csv/csv-ui.js", "text/javascript"],
      ["/csv-core.js", "workbenches/csv/csv-core.js", "text/javascript"],
      ["/csv-calc.js", "workbenches/csv/csv-calc.js", "text/javascript"],
      ["/structured-ui.js", "workbenches/structured/structured-ui.js", "text/javascript"],
      ["/structured-core.js", "workbenches/structured/structured-core.js", "text/javascript"],
      ["/csv-workbench-adapter.js", "adapters/csv/csv-workbench-adapter.js", "text/javascript"],
      ["/structured-workbench-adapter.js", "adapters/structured/structured-workbench-adapter.js", "text/javascript"],
    ]) {
      const { res, bytes } = await get(app.peerOrigin, route);
      const committed = await read(file);
      assert(res.status === 200 && bytes.equals(committed), `packaged ${route} bytes/status differ (${res.status})`);
      assert((res.headers.get("content-type") || "").includes(type), `packaged ${route} content-type ${res.headers.get("content-type")}`);
      assert(!res.headers.get("content-security-policy"), `packaged ${route} unexpectedly carries CSP`);
      routes[route] = { status: res.status, sha256: sha(bytes), bytes: bytes.length };
      if (route === "/csv.html") {
        const text = bytes.toString("utf8");
        for (const id of ["csv-validate", "csv-schema", "csv-schema-file", "csv-validation-status", "csv-validation"]) assert(text.includes(`id="${id}"`), `packaged /csv.html missing ${id}`);
      }
      if (route === "/structured.html") {
        const text = bytes.toString("utf8");
        for (const id of ["st-validate", "st-validate-xsd", "st-xsd", "st-xsd-status", "st-xsd-validation", "st-serialize"]) assert(text.includes(`id="${id}"`), `packaged /structured.html missing ${id}`);
      }
    }
    for (const [route, marker] of [
      ["/csv-workbench.html", '<script src="/csv-workbench-adapter.js"></script>'],
      ["/structured-workbench.html", '<script src="/structured-workbench-adapter.js"></script>'],
    ]) {
      const { res, bytes } = await get(app.peerOrigin, route);
      const csp = res.headers.get("content-security-policy");
      const text = bytes.toString("utf8");
      assert(res.status === 200 && (res.headers.get("content-type") || "").includes("text/html"), `packaged ${route} status/type ${res.status}`);
      assert(text.includes(marker), `packaged ${route} missing adapter marker`);
      assert(csp === `frame-ancestors ${app.origin}`, `packaged ${route} CSP ${JSON.stringify(csp)}`);
      routes[route] = { status: res.status, sha256: sha(bytes), bytes: bytes.length, csp };
    }
    const peerRead = await fetch(app.peerOrigin + "/api/v1/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert(peerRead.status === 404, `packaged peer API status ${peerRead.status}`);
    const peerSession = await fetch(app.peerOrigin + "/session.json");
    assert(peerSession.status >= 400, `packaged peer /session.json status ${peerSession.status}`);
    const suiteRead = await fetch(app.origin + "/api/v1/read", { method: "POST", headers: { "Content-Type": "application/json", Origin: app.origin, "X-Studio-Session": session.sessionToken },
      body: JSON.stringify({ schemaVersion: 1, kind: "workspace", status: "approved", workspaceId: "local-workspace", relativePath: "seed.txt" }) });
    assert(suiteRead.status === 200, `packaged suite read status ${suiteRead.status}`);
    builtPackage = { dir: a.dir, manifest: m, manifestSha256: sha(a.manifestBytes), files: a.files };
    return { version: m.version, suite: m.suite, inputsVerifiedAgainst: m.inputsVerifiedAgainst, entries: a.files.length,
      manifestHashedFiles: Object.keys(m.files).length, runtimeInputs: RUNTIME_INPUTS.length, manifestSha256: sha(a.manifestBytes),
      deterministic: true, peers: m.peers, routes };
  } finally {
    try { child.stdin.end(); } catch {}
    await Promise.race([closed, delay(5000)]);
    try { child.kill(); } catch {}
    lines.close();
  }
});

await run("REL-PINS-01", "Peer pin verification passes before launch", "US-002, US-008", async () => {
  const r = spawnSync(process.execPath, [path.join(root, "scripts/verify-pins.mjs"), "--peer-root", peerRoot], { cwd: root, encoding: "utf8", timeout: 120000 });
  const stdout = r.stdout || "";
  assert(r.status === 0, `verify-pins failed exit ${r.status}: ${(r.stderr || stdout).slice(-600)}`);
  assert((stdout.match(/"status":"match"/g) || []).length === 3, `verify-pins match count unexpected: ${stdout.slice(0, 500)}`);
  assert(stdout.includes('"kind":"verify-pins/summary"') && stdout.includes('"status":"pass"') && stdout.includes('"matched":3'), "verify-pins summary not pass/3");
  return { exit: r.status, stdoutSha256: sha(Buffer.from(stdout)), matched: 3 };
});

await run("REL-REHEARSE-01", "Immediate v0.4.0 upgrade and rollback rehearsal passes with the 0.4.1 package", "US-002, US-008", async () => {
  const dir = path.join(out, "rehearsal");
  await rm(dir, { recursive: true, force: true });
  const r = spawnSync(process.execPath, [path.join(root, "scripts/release-rehearse-0.4.1.mjs"),
    "--peer-root", peerRoot, "--out", dir, "--expect-head", report.candidate.head], { cwd: root, encoding: "utf8", timeout: 600000 });
  assert(r.status === 0, `0.4.1 rehearsal failed exit ${r.status}: ${(r.stderr || r.stdout).slice(-800)}`);
  const reportPath = path.join(dir, "release-rehearse-0.4.1-report.json");
  const bytes = await readFile(reportPath);
  const rr = JSON.parse(bytes.toString("utf8"));
  assert(rr.status === "pass", `rehearsal status ${rr.status}: ${JSON.stringify(rr.limitations || [])}`);
  assert(Array.isArray(rr.assertions) && rr.assertions.length > 0 && rr.assertions.every((a) => a.pass), `rehearsal assertion failed: ${JSON.stringify((rr.assertions || []).filter((a) => !a.pass))}`);
  assert(rr.baseline?.tag === "v0.4.0" && rr.baseline?.commit === PRIOR_TAG_COMMIT && rr.baseline?.tree === PRIOR_TAG_TREE && rr.baseline?.version === "0.4.0", `rehearsal baseline mismatch: ${JSON.stringify(rr.baseline)}`);
  assert(rr.currentVersion === VERSION, `rehearsal currentVersion ${rr.currentVersion}`);
  const steps = (rr.steps || []).map((s) => s.step || s.label);
  for (const needed of ["install-current", "rollback-v0.4.0", "upgrade-current"]) assert(steps.includes(needed), `rehearsal step missing ${needed}: ${JSON.stringify(steps)}`);
  rehearsalReport = { status: rr.status, assertions: rr.assertions.length, steps, baseline: rr.baseline, reportSha256: sha(bytes) };
  return { exit: r.status, status: rr.status, assertions: rr.assertions.length, steps, baseline: rr.baseline,
    currentVersion: rr.currentVersion, reportSha256: sha(bytes), packages: rr.packages };
});

const runChildReport = async (label, script, args, reportName, timeoutMs) => {
  const dir = path.join(out, label);
  await rm(dir, { recursive: true, force: true });
  const r = spawnSync(process.execPath, [path.join(root, script), dir, ...args], { cwd: root, encoding: "utf8", timeout: timeoutMs });
  const reportPath = path.join(dir, reportName);
  let bytes, parsed;
  try { bytes = await readFile(reportPath); parsed = JSON.parse(bytes.toString("utf8")); }
  catch { throw Error(`${script} produced no readable report (exit ${r.status}): ${(r.stderr || r.stdout || "").slice(-700)}`); }
  return { exit: r.status, dir, reportPath, bytes, parsed, stderr: r.stderr || "", stdout: r.stdout || "" };
};

await run("REL-MG7-01", "Version-amended MG7 release battery passes its service rows at 0.4.1", "US-002, US-008", async () => {
  const r = await runChildReport("mg7", "scripts/check-mg7.mjs",
    ["--peer-root", peerRoot, "--expect-head", report.candidate.head], "mg7-report.json", 900000);
  const rep = r.parsed;
  const counts = rep.summary || {};
  assert(r.exit === 0 && counts.fail === 0 && (counts.blocked || 0) === 0, `MG7 battery failed exit=${r.exit} ${JSON.stringify(counts)}: ${r.stderr.slice(-500)}`);
  const required = ["MG7-ID-01", "MG7-PINS-01", "MG7-PKG-01", "MG7-SETUP-01", "MG7-REH-01", "MG7-LIC-01", "MG7-OFF-01", "MG7-SELF-01"];
  for (const id of required) {
    const c = rep.checks.find((x) => x.id === id);
    assert(c && c.status === "pass", `${id} is not pass: ${JSON.stringify(c && c.status)}`);
  }
  for (const id of ["MG7-REG-01", "MG7-PLAT-01", "MG7-PLAT-02"]) {
    const c = rep.checks.find((x) => x.id === id);
    assert(c && c.status === "unrun", `${id} expected unrun without browser: ${JSON.stringify(c && c.status)}`);
  }
  assert((counts.pass || 0) === 8 && (counts.unrun || 0) === 3, `MG7 summary expected 8 pass / 3 unrun, observed ${JSON.stringify(counts)}`);
  return { summary: counts, required: required.length, unrun: ["MG7-REG-01", "MG7-PLAT-01", "MG7-PLAT-02"], reportSha256: sha(r.bytes) };
});

async function runValidator(label, script, reportName, expectedIdPrefix) {
  const r = await runChildReport(label, script,
    ["--peer-root", peerRoot, "--browser", "--playwright-module", playwrightModule, "--expect-head", report.candidate.head], reportName, 2400000);
  const rep = r.parsed;
  const checks = rep.checks || [];
  assert(r.exit === 0 && checks.length === 10 && checks.every((c) => c.status === "pass"), `${script} failed exit=${r.exit} checks=${JSON.stringify(checks.map((c) => `${c.id}=${c.status}`))} ${r.stderr.slice(-600)}`);
  assert(checks.every((c) => c.id.startsWith(expectedIdPrefix)), `${script} unexpected row ids: ${JSON.stringify(checks.map((c) => c.id))}`);
  const counts = rep.summary || {};
  assert((counts.pass || 0) === 10 && (counts.fail || 0) === 0 && (counts.blocked || 0) === 0 && (counts.unrun || 0) === 0, `${script} summary unexpected: ${JSON.stringify(counts)}`);
  return { rows: checks.map((c) => c.id), reportBytes: r.bytes.length, reportSha256: sha(r.bytes), summary: counts };
}
await run("REL-VAL-JSON-01", "Structured JSON Schema validator regressions pass with Chromium and Firefox at 0.4.1", "US-004, US-005, US-007", async () =>
  runValidator("val-json-schema", "scripts/check-structured-json-schema.mjs", "structured-json-schema-report.json", "SJ-"));
await run("REL-VAL-XML-01", "Structured XML/XSD validator regressions pass with Chromium and Firefox at 0.4.1", "US-004, US-005, US-007", async () =>
  runValidator("val-xml-schema", "scripts/check-structured-xml-schema.mjs", "structured-xml-schema-report.json", "SXS-"));
await run("REL-VAL-CSV-01", "CSV Table Schema validator regressions pass with Chromium and Firefox at 0.4.1", "US-004, US-006", async () =>
  runValidator("val-csv-schema", "scripts/check-csv-schema-validation.mjs", "csv-schema-validation-report.json", "CSV-SCHEMA-"));

await run("REL-SELF-02", "Final pre-tag self-check: clean worktree, battery bytes match HEAD, v0.4.1 tag still pending, historical tags intact", "US-008", async () => {
  const status = git(["status", "--porcelain", "-uall"]);
  assert(status === "", `worktree became dirty during verification:\n${status}`);
  assert(git(["ls-files", "--error-unmatch", "scripts/check-release-0.4.1.mjs"]) === "scripts/check-release-0.4.1.mjs", "battery is not tracked");
  const disk = await read("scripts/check-release-0.4.1.mjs");
  const committed = gitFile("HEAD", "scripts/check-release-0.4.1.mjs");
  assert(disk.equals(committed), `battery bytes differ from HEAD (${sha(disk)} vs ${sha(committed)})`);
  assert(!gitTry(["rev-parse", "--verify", "--quiet", `refs/tags/${TAG}`]).ok, `${TAG} was created before pre-tag gate completion`);
  assert(git(["cat-file", "-t", `refs/tags/${PRIOR_TAG}`]) === "tag" && git(["rev-parse", `${PRIOR_TAG}^{commit}`]) === PRIOR_TAG_COMMIT &&
    git(["rev-parse", `${PRIOR_TAG}^{tree}`]) === PRIOR_TAG_TREE, "historical v0.4.0 tag changed");
  assert(git(["cat-file", "-t", `refs/tags/${EARLIER_TAG}`]) === "tag" && git(["rev-parse", `${EARLIER_TAG}^{commit}`]) === EARLIER_TAG_COMMIT &&
    git(["rev-parse", `${EARLIER_TAG}^{tree}`]) === EARLIER_TAG_TREE, "historical v0.3.0 tag changed");
  assert(git(["cat-file", "-t", `refs/tags/${EARLIEST_TAG}`]) === "tag" && git(["rev-parse", `${EARLIEST_TAG}^{commit}`]) === EARLIEST_TAG_COMMIT, "historical v0.2.0 tag changed");
  assert(git(["rev-parse", "HEAD^{commit}"]) === report.candidate.head, "HEAD moved during verification");
  return { head: report.candidate.head, tree: report.candidate.tree, clean: true, batterySha256: sha(disk), tag: TAG, tagPending: true, historicalTagsIntact: true };
});

report.statusVector = report.checks.map((c) => `${c.id}=${c.status}`).join("\n");
report.statusVectorSha256 = sha(Buffer.from(report.statusVector));
report.summary = Object.fromEntries(["pass", "fail", "blocked", "unrun", "info"].map((s) => [s, report.checks.filter((c) => c.status === s).length]));
if (builtPackage) report.builtPackage = { manifestSha256: builtPackage.manifestSha256, version: builtPackage.manifest.version, suite: builtPackage.manifest.suite, entries: builtPackage.files.length };
if (rehearsalReport) report.rehearsal = rehearsalReport;
const reportPath = path.join(out, `release-${VERSION}-report.json`);
const body = JSON.stringify(report, null, 2) + "\n";
await writeFile(reportPath, body);
const hasFail = report.checks.some((c) => c.status === "fail" || c.status === "blocked");
console.error(`\n${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.blocked} blocked / ${report.summary.unrun} unrun`);
console.error(`report: ${reportPath}`);
console.error(`report sha256: ${sha(await readFile(reportPath))}`);
process.exit(hasFail ? 1 : 0);
