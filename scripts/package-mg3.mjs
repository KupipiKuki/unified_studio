import { copyFile, mkdir, readFile, readdir, realpath, lstat, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const out=process.argv[2];
if(!out||!path.isAbsolute(out)){console.error("Usage: node scripts/package-mg3.mjs <new-absolute-output-directory>");process.exit(2);}
const output=path.resolve(out);
let createdOutput=false;
try {
  try { await lstat(output); throw new Error("Output must be a new directory."); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  const parent=path.dirname(output);
  if (await realpath(parent) !== parent) throw new Error("Output parent must be an existing real directory, not a link.");
  const files=[
    ["launcher/main.ts","launcher/main.ts"],
    ["launcher/transfer.ts","launcher/transfer.ts"],
    ["launcher/exec.ts","launcher/exec.ts"],
    ["launcher/exec.html","launcher/exec.html"],
    ["launcher/exec.js","launcher/exec.js"],
    ["launcher/app.js","launcher/app.js"],
    ["launcher/index.html","launcher/index.html"],
    ["contracts/v1/index.ts","contracts/v1/index.ts"],
    ["adapters/notepad/studio-workbench-adapter.js","adapters/notepad/studio-workbench-adapter.js"],
    ["adapters/notepad/derive.mjs","adapters/notepad/derive.mjs"],
    ["adapters/notepad/workbench-derivation.json","adapters/notepad/workbench-derivation.json"],
    ["adapters/markdown/markdown-workbench-adapter.js","adapters/markdown/markdown-workbench-adapter.js"],
    ["adapters/markdown/derive.mjs","adapters/markdown/derive.mjs"],
    ["adapters/markdown/workbench-derivation.json","adapters/markdown/workbench-derivation.json"],
    ["adapters/notebook/notebook-workbench-adapter.js","adapters/notebook/notebook-workbench-adapter.js"],
    ["adapters/notebook/derive.mjs","adapters/notebook/derive.mjs"],
    ["adapters/notebook/workbench-derivation.json","adapters/notebook/workbench-derivation.json"],
    ["adapters/csv/csv-workbench-adapter.js","adapters/csv/csv-workbench-adapter.js"],
    ["adapters/csv/derive.mjs","adapters/csv/derive.mjs"],
    ["adapters/csv/workbench-derivation.json","adapters/csv/workbench-derivation.json"],
    ["workbenches/csv/index.html","workbenches/csv/index.html"],
    ["workbenches/csv/csv-ui.js","workbenches/csv/csv-ui.js"],
    ["workbenches/csv/csv-core.js","workbenches/csv/csv-core.js"],
    ["workbenches/csv/csv-calc.js","workbenches/csv/csv-calc.js"],
    ["adapters/structured/structured-workbench-adapter.js","adapters/structured/structured-workbench-adapter.js"],
    ["adapters/structured/derive.mjs","adapters/structured/derive.mjs"],
    ["adapters/structured/workbench-derivation.json","adapters/structured/workbench-derivation.json"],
    ["workbenches/structured/index.html","workbenches/structured/index.html"],
    ["workbenches/structured/structured-ui.js","workbenches/structured/structured-ui.js"],
    ["workbenches/structured/structured-core.js","workbenches/structured/structured-core.js"],
  ];
  for (const [source] of files) {
    const full=path.join(root,source);
    const info=await lstat(full);
    if (!info.isFile() || info.isSymbolicLink() || await realpath(full)!==full) throw new Error(`Unsafe package input: ${source}`);
  }
  const gitAt=args=>execFileSync("git",args,{cwd:root,encoding:"utf8"}).trim();
  const gitBytes=args=>execFileSync("git",args,{cwd:root,maxBuffer:1<<28});
  let suite;
  try { suite={revision:gitAt(["rev-parse","HEAD"]),tree:gitAt(["rev-parse","HEAD^{tree}"])}; }
  catch { throw new Error("Release manifest requires the suite Git checkout: git rev-parse failed in "+root); }
  for (const source of [...files.map(([source])=>source),"VERSION"]) {
    let expected;
    try { expected=gitBytes(["show","HEAD:"+source]); }
    catch { throw new Error(`Package input ${source} is not readable from HEAD: git show HEAD:${source} failed in ${root}. The build checkout must be a Git repository whose HEAD carries every allowlisted input.`); }
    const observed=await readFile(path.join(root,source));
    if(!expected.equals(observed)) throw new Error(`Package input ${source} differs from HEAD: expected ${expected.length} bytes sha256 ${sha256(expected)}, observed ${observed.length} bytes sha256 ${sha256(observed)}`);
  }
  await mkdir(output);
  createdOutput=true;
  for (const [source,destination] of files) {
    const target=path.join(output,destination);
    await mkdir(path.dirname(target),{recursive:true});
    await copyFile(path.join(root,source),target);
  }
  const versionText=await readFile(path.join(root,"VERSION"),"utf8");
  const versionMatch=versionText.match(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\r?\n$/);
  if(!versionMatch) throw new Error("VERSION must contain exactly one semantic version line plus a trailing newline.");
  const version=versionText.trim();
  await writeFile(path.join(output,"README.md"),[
    "# Unified Studio local launcher package",
    "",
    "Requires Node.js 24 and the exact pinned peer Git checkouts as an external input.",
    "",
    "Build prerequisite: this package is only produced from a Git checkout whose tracked package inputs (the allowlisted runtime sources and VERSION) are byte-identical to their committed blobs at HEAD; the packer verifies every input before creating the output directory or writing any file. A CRLF checkout or an index-masked working-tree edit is rejected, not normalized: the build fails, names each mismatching path with its expected and observed byte length and SHA-256, and leaves no package behind.",
    "",
    `Release ${version}: release-manifest.json records the suite revision and tree, the three peer pins (commit, blob, byte length, SHA-256 when recorded), the Node version used at build time, and the SHA-256 of every packaged file except the manifest itself. See docs/release.md in the suite repository for setup, pin verification, upgrade, and rollback.`,
    "",
    "Run `node launcher/main.ts --peer-root <absolute-directory> [--workspace <absolute-existing-directory> [--remember-workspace] | --reopen-last-workspace] [--close-on-stdin-end]`.",
    "The workspace is unapproved unless explicitly supplied with --workspace or explicitly reopened with --reopen-last-workspace from the user-scoped remembered-workspace pointer written by --remember-workspace; a remembered pointer never grants authority without --reopen-last-workspace. CSV Studio is data-only: execution is not offered, and Notebook remains the only execution host. Peers and CDN assets are not distributed.",
    "MG4 assets: adapters/notepad, adapters/markdown, and adapters/notebook carry the suite-owned workbench adapters, the deterministic derivation builders, and their recorded manifests; the launcher derives GET /notepad-workbench.html, GET /markdown-workbench.html, and GET /notebook-workbench.html from the pinned blobs at start and serves no peer bytes.",
    "MG5 assets: launcher/transfer.ts adds the durable transfer journal (.studio-state/transfers/ inside the approved workspace), the POST transfer route on the suite origin, startup recovery, and the reserved-prefix denial; the Transfer UI drives the frozen MG4 adapters' existing open flow. Peers and CDN assets are not distributed.",
    "MG6 assets: launcher/exec.ts, launcher/exec.html, and launcher/exec.js add the isolated execution-host listener (a third loopback origin serving only /exec.html and /exec.js, no API/session/workspace/journal routes, no cookies) for explicit Run of a saved notebook inside a same-origin Pyodide Web Worker (the worker script is /exec.js itself, selected by scope at load). Protocol: studio:exec-run/output/done/cancel with a single-use 60 s capability delivered via the iframe URL fragment only. Limits: 30 s wall clock, 1 MiB output, 256 KiB source, one concurrent run; results are display-only data and are never written to the workspace. The host CSP is pinned verbatim by execHostCsp in launcher/exec.ts: default-src 'none'; script-src 'self' plus the pinned Pyodide CDN origin plus 'wasm-unsafe-eval'; connect-src the CDN origin only; style-src 'self' 'unsafe-inline'; frame-ancestors the suite origin only. ('wasm-unsafe-eval' is an Architect amendment at MG6 implementation review: it is required for Pyodide WebAssembly compilation; without it the runtime fails to initialize; it grants WASM compile/instantiate only.) The Pyodide runtime stays a CDN dependency and is not distributed.",
    "CSV assets: adapters/csv and workbenches/csv are suite-owned (no peer pin) — the launcher derives GET /csv-workbench.html from workbenches/csv/index.html at start and serves the standalone page and the csv-ui/csv-core/csv-calc scripts byte-exact from workbenches/csv.",
    "Structured assets: adapters/structured and workbenches/structured are suite-owned (no peer pin) and support source editing and launcher persistence (Open/Save/Save As/New) — the launcher derives GET /structured-workbench.html from workbenches/structured/index.html at start, serves the standalone page and the structured-ui/structured-core scripts byte-exact, and the workbench opens, edits, and saves documents (JSON, XML, inert HTML) through the suite service; saved bytes are the exact edited source (UTF-8, original BOM presence preserved), while HTML markup stays inert and is never executed or rendered.",
    "",
  ].join("\n"),{flag:"wx"});
  const fileHashes={};
  const walk=async dir=>{ for (const entry of await readdir(dir,{withFileTypes:true})) {
    const full=path.join(dir,entry.name);
    if(entry.isDirectory()) await walk(full);
    else fileHashes[path.relative(output,full).split(path.sep).join("/")]=sha256(await readFile(full));
  } };
  await walk(output);
  const peers={};
  for (const app of ["markdown","notepad","notebook"]) {
    const manifest=JSON.parse(await readFile(path.join(root,"adapters",app,"workbench-derivation.json"),"utf8"));
    peers[app]={sourceRepo:manifest.sourceRepo,sourceFile:manifest.sourceFile,
      commit:manifest.sourceCommits.launcherPin,blob:manifest.sourceBlob,
      bytes:manifest.sourceBytes,sha256:typeof manifest.sourceSha256==="string"?manifest.sourceSha256:null};
  }
  const releaseManifest={kind:"unified-studio-release-manifest",schemaVersion:1,version,node:process.version,suite,inputsVerifiedAgainst:suite.revision,peers,
    files:Object.fromEntries(Object.entries(fileHashes).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0))};
  await writeFile(path.join(output,"release-manifest.json"),JSON.stringify(releaseManifest,null,2)+"\n",{flag:"wx"});
  console.log(`Package created with allowlisted suite runtime files only plus release-manifest.json (release ${version}). Peer repositories remain external inputs.`);
} catch(error) {
  if (createdOutput) await rm(output,{recursive:true,force:true}).catch(()=>undefined);
  console.error(`Package failed: ${error.message}`);
  process.exitCode=1;
}
