import { copyFile, mkdir, realpath, lstat, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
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
  ];
  for (const [source] of files) {
    const full=path.join(root,source);
    const info=await lstat(full);
    if (!info.isFile() || info.isSymbolicLink() || await realpath(full)!==full) throw new Error(`Unsafe package input: ${source}`);
  }
  await mkdir(output);
  createdOutput=true;
  for (const [source,destination] of files) {
    const target=path.join(output,destination);
    await mkdir(path.dirname(target),{recursive:true});
    await copyFile(path.join(root,source),target);
  }
  await writeFile(path.join(output,"README.md"),[
    "# Unified Studio local launcher package",
    "",
    "Requires Node.js 24 and the exact pinned peer Git checkouts as an external input.",
    "",
    "Run `node launcher/main.ts --peer-root <absolute-directory> [--workspace <absolute-existing-directory>] [--close-on-stdin-end]`.",
    "The workspace is unapproved unless explicitly supplied. Peers and CDN assets are not distributed.",
    "MG4 assets: adapters/notepad, adapters/markdown, and adapters/notebook carry the suite-owned workbench adapters, the deterministic derivation builders, and their recorded manifests; the launcher derives GET /notepad-workbench.html, GET /markdown-workbench.html, and GET /notebook-workbench.html from the pinned blobs at start and serves no peer bytes.",
    "MG5 assets: launcher/transfer.ts adds the durable transfer journal (.studio-state/transfers/ inside the approved workspace), the POST transfer route on the suite origin, startup recovery, and the reserved-prefix denial; the Transfer UI drives the frozen MG4 adapters' existing open flow. Peers and CDN assets are not distributed.",
    "MG6 assets: launcher/exec.ts, launcher/exec.html, and launcher/exec.js add the isolated execution-host listener (a third loopback origin serving only /exec.html and /exec.js, no API/session/workspace/journal routes, no cookies) for explicit Run of a saved notebook inside a same-origin Pyodide Web Worker (the worker script is /exec.js itself, selected by scope at load). Protocol: studio:exec-run/output/done/cancel with a single-use 60 s capability delivered via the iframe URL fragment only. Limits: 30 s wall clock, 1 MiB output, 256 KiB source, one concurrent run; results are display-only data and are never written to the workspace. The host CSP is pinned verbatim by execHostCsp in launcher/exec.ts: default-src 'none'; script-src 'self' plus the pinned Pyodide CDN origin plus 'wasm-unsafe-eval'; connect-src the CDN origin only; style-src 'self' 'unsafe-inline'; frame-ancestors the suite origin only. ('wasm-unsafe-eval' is an Architect amendment at MG6 implementation review: it is required for Pyodide WebAssembly compilation; without it the runtime fails to initialize; it grants WASM compile/instantiate only.) The Pyodide runtime stays a CDN dependency and is not distributed.",
    "",
  ].join("\n"),{flag:"wx"});
  console.log("Package created with allowlisted suite runtime files only. Peer repositories remain external inputs.");
} catch(error) {
  if (createdOutput) await rm(output,{recursive:true,force:true}).catch(()=>undefined);
  console.error(`Package failed: ${error.message}`);
  process.exitCode=1;
}
