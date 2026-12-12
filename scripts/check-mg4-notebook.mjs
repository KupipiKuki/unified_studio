#!/usr/bin/env node
// Independent MG4 Notebook verification. All generated evidence belongs in the
// caller-supplied directory; browser rows are never inferred from source scans.
// This battery is authored by the Architect after the secondary coder delivered
// only a skeleton; independence from the implementer is preserved because the
// Architect did not implement the product. QA and audit review the same frozen
// revision.
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { cp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir, release } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "node:http";

const { values: opt, positionals } = parseArgs({ options: {
  "peer-root": { type: "string" }, browser: { type: "boolean" },
  "playwright-module": { type: "string" }, "expect-head": { type: "string" },
}, allowPositionals: true, strict: true });
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = positionals[0] && path.resolve(positionals[0]);
if (positionals.length !== 1 || !path.isAbsolute(positionals[0]) || !opt["peer-root"] ||
    !path.isAbsolute(opt["peer-root"]) || !out || out === root || out.startsWith(root + path.sep)) {
  console.error("Usage: node scripts/check-mg4-notebook.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser] [--playwright-module <path>]");
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const sha = b => createHash("sha256").update(b).digest("hex");
const gitBlob = b => createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex");
const git = (args, cwd=root) => execFileSync("git", args, { cwd, encoding:"utf8" }).trim();
const NB_PIN_COMMIT = "c5b76606cab0744fb2116a77a10fe8ae6b855b45";
const NB_PIN_BLOB = "84342be6cd84f3ad312ac747aeb2d1c70e76a33c";
const NB_PIN_BYTES = 250240;
const NB_PIN_SHA256 = "85db8df95468aa246934c894a25e2e8907b7a2cd7b22dbf79d8db276730e1440";
const NB_INSERT_INDEX = 46630;
const NB_DERIVED_BYTES = 250295;
const NB_DERIVED_SHA256 = "5e3f760c1d561ebe8c4adaade1eee7fce0bf97353112bad7a5523c775ba2da0b";
const NB_ADAPTER_SHA256 = "b7b83220b4c98dec9f6d5b776583d2a80908d30e5612e190327a90cfa7c01c53";
const NB_ADAPTER_LINE = '<script src="/notebook-workbench-adapter.js"></script>';

const report = { kind:"MG4 Notebook independent verification battery",
  candidate:{root,head:git(["rev-parse","HEAD"]),tree:git(["rev-parse","HEAD^{tree}"])},
  requirements:["US-001","US-002","US-004","US-005","US-008"],
  environment:{platform:process.platform,release:release(),node:process.version,
    peerRoot,browserRequested:Boolean(opt.browser),playwrightModule:opt["playwright-module"]||null},
  summary:{},checks:[],limitations:[] };
function row(id,name,requirement,status,detail) {
  report.checks.push({id,name,requirement,status,detail});
  console.error(`[${id}] ${status} ${name}`);
  if(status!=="pass") report.limitations.push({id,requirement,status,detail});
}
async function run(id,name,req,fn) {
  try { row(id,name,req,"pass",await fn()); }
  catch(e) { row(id,name,req,"fail",{reason:String(e.stack||e).slice(0,1800)}); }
}
const file = p => readFile(path.join(root,p));
let pin, manifest, derived;

await run("NBB-ID-01","Frozen identity, clean start, scope/API route boundary","US-001, US-008",async()=>{
  const problems=[];
  if(opt["expect-head"]&&report.candidate.head!==opt["expect-head"]) problems.push(`expected HEAD ${opt["expect-head"]}, observed ${report.candidate.head}`);
  const dirty=git(["status","--porcelain"]).split(/\r?\n/).filter(Boolean);
  if(dirty.length) problems.push(`worktree is not clean at verifier start: ${JSON.stringify(dirty)}`);
  const tracked=git(["ls-files","--error-unmatch","scripts/check-mg4-notebook.mjs"]);
  if(tracked!=="scripts/check-mg4-notebook.mjs") problems.push(`battery file is not tracked: ${tracked}`);
  const main=(await file("launcher/main.ts")).toString();
  const routes=[...main.matchAll(/["'](\/api\/v1\/[^"']+)["']/g)].map(x=>x[1]);
  if(!routes.includes("/api/v1/read")||!routes.includes("/api/v1/save")||routes.some(x=>!["/api/v1/read","/api/v1/save"].includes(x)))
    problems.push(`API route boundary mismatch: ${JSON.stringify([...new Set(routes)])}`);
  if(/\/api\/v1\/(transfer|execute|run|browse|approve)/.test(main)) problems.push("execution/transfer/approval route found in launcher");
  if(problems.length) throw Error(problems.join("; "));
  return {head:report.candidate.head,tree:report.candidate.tree,expectedHead:opt["expect-head"]||null,clean:true,trackedBattery:tracked,apiRoutes:[...new Set(routes)]};
});

await run("NBB-PIN-01","Pinned raw Notebook blob and launcher source binding","US-002",async()=>{
  pin=execFileSync("git",["-C",path.join(peerRoot,"notebook_studio"),"show",`${NB_PIN_COMMIT}:scripts/notebook-studio.html`]);
  if(gitBlob(pin)!==NB_PIN_BLOB||pin.length!==NB_PIN_BYTES||sha(pin)!==NB_PIN_SHA256)
    throw Error(`pinned blob mismatch: ${gitBlob(pin)} ${pin.length} ${sha(pin)}`);
  manifest=JSON.parse((await file("adapters/notebook/workbench-derivation.json")).toString());
  if(manifest.sourceBlob!==gitBlob(pin)||manifest.sourceBytes!==pin.length||manifest.sourceSha256!==sha(pin))
    throw Error("manifest source binding mismatch");
  if(manifest.sourceCommits?.launcherPin!==NB_PIN_COMMIT) throw Error("manifest launcher pin mismatch");
  return {blob:gitBlob(pin),bytes:pin.length,sha256:sha(pin),commit:NB_PIN_COMMIT,manifestSourceBound:true};
});

await run("NBB-DERIVE-01","Independent byte anchor derivation, exact digest/length, undo line, CSP and adapter binding","US-002",async()=>{
  if(!pin||!manifest) throw Error("pin prerequisites did not pass");
  const anchor=Buffer.from("<script>","utf8");
  let counts=0,index=-1,lineStart=0;
  for(let i=0;i<=pin.length;i++){
    if(i<pin.length&&pin[i]!==0x0a) continue;
    let lineEnd=i; if(lineEnd>lineStart&&pin[lineEnd-1]===0x0d) lineEnd-=1;
    if(lineEnd-lineStart===anchor.length&&pin.subarray(lineStart,lineEnd).equals(anchor)){counts+=1;index=lineStart;}
    lineStart=i+1;
  }
  if(counts!==1) throw Error(`independent anchor scan expected one bare <script> line, found ${counts}`);
  if(index!==NB_INSERT_INDEX||index!==manifest.insertIndex) throw Error(`independent byte insert index mismatch (found ${index})`);
  if(pin[index-1]!==0x0a||pin[index-2]!==0x0a) throw Error("anchor is not preceded by a blank line");
  const line=Buffer.from(manifest.insertedLine+"\n","utf8");
  if(manifest.insertedLine!==NB_ADAPTER_LINE) throw Error("manifest inserted line mismatch");
  derived=Buffer.concat([pin.subarray(0,index),line,pin.subarray(index)]);
  const adapter=await file("adapters/notebook/notebook-workbench-adapter.js");
  if(sha(derived)!==NB_DERIVED_SHA256||derived.length!==NB_DERIVED_BYTES||
     sha(derived)!==manifest.derivedSha256||derived.length!==manifest.derivedBytes||
     sha(adapter)!==NB_ADAPTER_SHA256||sha(adapter)!==manifest.adapterSha256)
    throw Error("independent derived/adapter manifest check failed");
  if(!Buffer.concat([derived.subarray(0,index),derived.subarray(index+line.length)]).equals(pin)) throw Error("removing inserted line does not restore pin");
  // The pinned page embeds CSP meta strings inside its own script templates
  // (for its preview iframes); only a real <meta> in the head would be a
  // page-level policy. Record that distinction instead of regex-matching the
  // escaped script text, and assert the one-line derivation.
  const html=derived.toString("utf8");
  const headEnd=html.indexOf("</head>");
  const ownCspMeta=headEnd>0&&/<meta\s+http-equiv\s*=\s*["']Content-Security-Policy["']/i.test(html.slice(0,headEnd));
  if(!html.includes(manifest.insertedLine)) throw Error("derived document does not contain the adapter line");
  return {insertIndex:index,insertedBytes:line.length,derivedBytes:derived.length,derivedSha256:sha(derived),adapterSha256:sha(adapter),undoRestoresPin:true,byteVsChar:"byte index 46630; UTF-16 char index 46578",pinOwnCspMeta:ownCspMeta,servedHeaderCsp:"live check in NBB-BRW-01"};
});

await run("NBB-PIN-02","Fresh detached clone under core.autocrlf=true reproduces every manifest adapter hash","US-002",async()=>{
  // Closes the handoff's pinned-integrity clause that no battery automated: the
  // adapters must survive a fresh checkout on a CRLF-conversion machine because
  // .gitattributes marks adapters/** as -text.
  const { readdir } = await import("node:fs/promises");
  await mkdir(out,{recursive:true});
  const cloneDir=path.join(out,"fresh-clone-autocrlf");
  await rm(cloneDir,{recursive:true,force:true});
  execFileSync("git",["clone","-q","--no-hardlinks","-c","core.autocrlf=true","-c","core.eol=crlf",root,cloneDir],{encoding:"utf8"});
  const cloneHead=execFileSync("git",["-C",cloneDir,"rev-parse","HEAD"],{encoding:"utf8"}).trim();
  const cloneTree=execFileSync("git",["-C",cloneDir,"rev-parse","HEAD^{tree}"],{encoding:"utf8"}).trim();
  if(cloneHead!==report.candidate.head||cloneTree!==report.candidate.tree)
    throw Error(`fresh clone identity differs: ${cloneHead}/${cloneTree} vs ${report.candidate.head}/${report.candidate.tree}`);
  const attrs=execFileSync("git",["-C",cloneDir,"check-attr","text","--","adapters/notepad/studio-workbench-adapter.js"],{encoding:"utf8"}).trim();
  if(!/text:\s*unset/.test(attrs)) throw Error(`fresh clone does not honor adapters/** -text: ${attrs}`);
  const reproduced={};
  for(const wb of ["notepad","markdown","notebook"]) {
    const dir=path.join(cloneDir,"adapters",wb);
    const entry=JSON.parse(await readFile(path.join(dir,"workbench-derivation.json"),"utf8"));
    const onDisk=(await readdir(dir)).find(name=>name.endsWith("adapter.js"));
    if(onDisk!==entry.adapterFile) throw Error(`${wb}: fresh clone adapter file is ${onDisk}, manifest says ${entry.adapterFile}`);
    const bytes=await readFile(path.join(dir,onDisk));
    if(sha(bytes)!==entry.adapterSha256) throw Error(`${wb}: fresh-clone adapter hash ${sha(bytes)} != manifest ${entry.adapterSha256}`);
    if(bytes.includes(0x0d)) throw Error(`${wb}: fresh-clone adapter bytes contain CR (autocrlf converted a protected file)`);
    reproduced[wb]={adapterFile:onDisk,bytes:bytes.length,sha256:sha(bytes),crlfFree:true};
  }
  if(reproduced.notebook.sha256!==NB_ADAPTER_SHA256||reproduced.notebook.sha256!==manifest.adapterSha256)
    throw Error("notebook adapter hash did not reproduce from the fresh clone");
  return {cloneHead,cloneTree,gitattributes:"adapters/** -text (text: unset)",reproduced};
});

await run("NBB-FAIL-01","Startup fails closed on adapter hash, derived hash and derived length drift","US-002, US-008",async()=>{
  if(!manifest) throw Error("manifest prerequisite did not pass");
  const modes=[
    ["adapterSha256", m=>{m.adapterSha256="0".repeat(64)}, "adapter content mismatch"],
    ["derivedSha256", m=>{m.derivedSha256="0".repeat(64)}, "derived document mismatch"],
    ["derivedBytes", m=>{m.derivedBytes=m.derivedBytes+1}, "derived document mismatch"],
  ];
  const observed={};
  for(const [mode,mutate,needle] of modes) {
    const dir=path.join(out,`failclosed-${mode}`);
    await rm(dir,{recursive:true,force:true});
    await cp(root,dir,{recursive:true,filter:s=>!s.split(path.sep).includes(".git")&&!s.split(path.sep).includes("node_modules")});
    const manifestPath=path.join(dir,"adapters/notebook/workbench-derivation.json");
    const copy=JSON.parse(await readFile(manifestPath,"utf8")); mutate(copy);
    await writeFile(manifestPath,JSON.stringify(copy,null,2));
    const result=spawnSync(process.execPath,[path.join(dir,"launcher/main.ts"),"--peer-root",peerRoot,"--close-on-stdin-end"],{cwd:dir,input:"",encoding:"utf8",timeout:120000});
    const combined=`${result.stdout||""}${result.stderr||""}`;
    if(result.status===0) throw Error(`${mode}: launcher started despite manifest drift`);
    if(/"peerOrigin"\s*:/.test(result.stdout||"")) throw Error(`${mode}: launcher printed a ready record despite drift`);
    if(!combined.includes("MG4 notebook derivation failed")||!combined.includes(needle))
      throw Error(`${mode}: expected fail-closed message missing: ${combined.slice(-400)}`);
    observed[mode]={exit:result.status,message:combined.split(/\r?\n/).find(l=>l.includes("MG4 notebook derivation failed"))?.trim().slice(0,240)};
  }
  return {modes:observed,failClosed:true};
});

// A real launcher plus isolated scratch workspace is used for live checks.
let live={status:"unrun",reason:"browser battery not requested"};
await mkdir(out,{recursive:true});
if(opt.browser) {
  const allResults={engines:{}};
  let activeEngine=null,activeStage="brw";
  try {
    if(!opt["playwright-module"]) throw Error("--browser requires --playwright-module");
    const pw=await import(pathToFileURL(path.resolve(opt["playwright-module"])));
    const fs=await import("node:fs/promises");
    const base=await fs.mkdtemp(path.join(tmpdir(),"mg4-nb-"));
    const ws=path.join(base,"workspace"); await mkdir(ws,{recursive:true});
    const nbDoc=(id,name,cellId,content,language="python")=>({format:"notebook-studio",formatVersion:1,id,name,cells:[{id:cellId,type:"code",language,content,executionCount:null}]});
    const nbBytes=doc=>Buffer.from(JSON.stringify(doc,null,2),"utf8");
    const docs={
      "lf.nb":nbDoc("nb_lf","lf.nb","cell_lf",'print("lf")'),
      "crlf.nb":nbDoc("nb_crlf","crlf.nb","cell_crlf",'print("crlf")'),
      "bom.nb":nbDoc("nb_bom","bom.nb","cell_bom",'print("bom")'),
      "save-src.nb":nbDoc("nb_save","save-src.nb","cell_save",'print("save-src")'),
      "parity.nb":nbDoc("nb_par","parity.nb","cell_par",'print("parity")'),
      "deny.nb":nbDoc("nb_deny","deny.nb","cell_deny",'print("deny")'),
    };
    const fixtures={
      "lf.nb":nbBytes(docs["lf.nb"]),
      "crlf.nb":Buffer.from(JSON.stringify(docs["crlf.nb"],null,2).replaceAll("\n","\r\n")),
      "bom.nb":Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),nbBytes(docs["bom.nb"])]),
      "save-src.nb":nbBytes(docs["save-src.nb"]),
      "parity.nb":nbBytes(docs["parity.nb"]),
      "deny.nb":nbBytes(docs["deny.nb"]),
      "locked.nb":Buffer.from("locked original bytes\n"),
    };
    const withContent=(doc,content)=>({...doc,cells:[{...doc.cells[0],content}]});
    for(const [n,b] of Object.entries(fixtures)) await writeFile(path.join(ws,n),b);
    const child=spawn(process.execPath,[path.join(root,"launcher/main.ts"),"--peer-root",peerRoot,"--workspace",ws,"--close-on-stdin-end"],{cwd:root,stdio:["pipe","pipe","pipe"],windowsHide:true});
    const lines=createInterface({input:child.stdout}); let stderr="";
    child.stderr.on("data",b=>{if(stderr.length<5000)stderr+=b.toString()});
    const exited=new Promise(resolve=>child.once("close",(code,signal)=>resolve({code,signal})));
    let app, browser;
    try {
      const ready=await Promise.race([new Promise((resolve,reject)=>{lines.once("line",resolve);child.once("error",reject)}),
        delay(30000).then(()=>{throw Error("launcher readiness timeout "+stderr)}),exited.then(x=>{throw Error(`launcher exited ${JSON.stringify(x)} ${stderr}`)})]);
      app=JSON.parse(ready);
    const results=allResults;
    for(const [ename,engine] of [["chromium",pw.chromium],["firefox",pw.firefox]]) {
      activeEngine=ename; activeStage="brw";
      // Restore the byte fixtures between engines so one engine's saves cannot
      // become the other's input; each engine still gets a fresh browser
      // context and a real launcher session.
      for(const entry of await fs.readdir(ws)) await rm(path.join(ws,entry),{recursive:true,force:true});
      for(const [name,bytes] of Object.entries(fixtures)) await writeFile(path.join(ws,name),bytes);
      browser=await engine.launch({headless:true});
      const context=await browser.newContext({acceptDownloads:true,serviceWorkers:"block"}); const page=await context.newPage();
      page.setDefaultTimeout(20000); page.setDefaultNavigationTimeout(30000);
      const downloads=[],dialogs=[],reqs=[],allReqs=[];
      page.on("download",async d=>{const p=await d.path().catch(()=>null); downloads.push(p?await readFile(p):null);});
      page.on("dialog",async d=>{dialogs.push({message:d.message()}); await d.dismiss().catch(()=>{});});
      page.on("request",r=>{allReqs.push(r.url()); if(r.url().startsWith(app.peerOrigin))reqs.push({url:r.url(),headers:r.headers()});});
      await page.goto(app.origin,{waitUntil:"domcontentloaded"});
      const initialPin=await page.request.get(app.peerOrigin+"/notebook.html").then(r=>r.body());
      const served=await page.request.get(app.peerOrigin+"/notebook-workbench.html").then(r=>r.body());
      if(!initialPin.equals(pin)||!served.equals(derived)) throw Error(`${ename} launcher served bytes differ from independently computed files`);
      const attach=async()=>{
        await page.locator("#nb-load").click();
        await page.waitForFunction(()=>document.querySelector("#nb-status")?.textContent.includes("Workbench connected"),null,{timeout:30000});
      };
      const frame=()=>page.frameLocator("#nb-frame");
      const activeTab=()=>frame().locator('#tabsList .tab-item[aria-selected="true"]');
      const tabName=async()=>activeTab().locator(".tab-name").textContent();
      const tabCount=()=>frame().locator("#tabsList .tab-item").count();
      // #saveStatusDot is NOT a file-persistence signal: the pinned app autosaves
      // to browser storage within ~500 ms and the dot returns to "Saved to
      // browser". The durable, user-observable unsaved-to-file signal is the
      // app's own close-confirmation prompt (see unsavedToFile below).
      // #nb-dirty embeds the volatile "app save status" text, so only its
      // "Active tab" label is a stable discriminator for forged state messages.
      const shellDirty=()=>page.locator("#nb-dirty").textContent();
      const shellTabLabel=async()=>{const text=await shellDirty();const match=text.match(/Active tab "([^"]*)"/);return match?match[1]:null;};
      // The runtime loads from a CDN (cdn.jsdelivr.net/pyodide/...), so the
      // detector must consider every request, not only peer-origin ones. This
      // pattern deliberately does not match the CodeMirror `mode/python` asset.
      const runtimeHit=u=>/pyodide|python_stdlib|\.wasm/i.test(u);
      const status=()=>page.locator("#nb-status").textContent();
      const waitStatus=async(needle,timeout=60000)=>{
        await page.waitForFunction(n=>(document.querySelector("#nb-status")?.textContent||"").includes(n),needle,{timeout});
        return page.locator("#nb-status").textContent();
      };
      const until=async(fn,timeout,label)=>{
        const end=Date.now()+timeout; let last="";
        while(Date.now()<end){ try{ if(await fn()) return; }catch(e){last=String(e)} await delay(120); }
        throw Error(`${ename}: timeout waiting for ${label}${last?` (${last})`:""}`);
      };
      const editor=()=>frame().locator(".CodeMirror:visible").first();
      const editorValue=()=>editor().evaluate(el=>el.CodeMirror.getValue());
      const lastEditor=()=>frame().locator(".CodeMirror:visible").last();
      const waitEditor=async expected=>{ await until(async()=>await editorValue()===expected,15000,`editor content ${JSON.stringify(expected)}; observed ${JSON.stringify(await editorValue().catch(()=>null))}`); };
      const open=async rel=>{
        const before=await tabCount();
        await page.locator("#nb-path").fill(rel);
        await page.locator("#nb-open").click();
        await waitStatus(`Read ${rel} through the service`);
        const name=rel.split("/").pop();
        await until(async()=>(await tabCount())>before&&await tabName()===name,20000,`open ${rel} as ${name}`);
        await editor().waitFor({timeout:20000});
      };
      const save=async()=>{
        const before=await status();
        await page.locator("#nb-save").click();
        await page.waitForFunction(previous=>{const s=document.querySelector("#nb-status")?.textContent||"";return s!==previous&&/^(Saved |Save rejected )/.test(s);},before,{timeout:90000});
        return status();
      };
      const append=async(line,loc=editor())=>{
        await loc.click();
        await page.keyboard.press("Control+End");
        await page.keyboard.press("Enter");
        await page.keyboard.type(line,{delay:5});
      };
      const typeOnly=async(line,loc=editor())=>{ await loc.click(); await page.keyboard.type(line,{delay:5}); };
      const addPythonCell=async()=>{
        await frame().locator("#btnCommandPalette").click();
        await frame().locator("#cmdPaletteInput").fill("Add Python Cell");
        await until(async()=>(await frame().locator("#cmdPaletteList .cmd-item").count())>0,8000,"palette Add Python Cell");
        await frame().locator("#cmdPaletteList .cmd-item").first().click();
        await lastEditor().waitFor({timeout:15000});
      };
      const closeActive=async()=>{ await activeTab().locator(".tab-close").click(); };
      // Durable unsaved-to-file probe. The dialog handler above dismisses the
      // prompt, which cancels the close, so the tab and its edits remain.
      const unsavedToFile=async()=>{
        const before=dialogs.length;
        await activeTab().locator(".tab-close").click();
        await until(async()=>dialogs.length>before,8000,`unsaved-to-file prompt for ${await tabName().catch(()=>"?")}`);
        const message=dialogs[dialogs.length-1].message;
        if(!message.includes("not saved to a file")) throw Error(`${ename}: close prompt is not the unsaved-to-file signal: ${message.slice(0,220)}`);
        return true;
      };

      await attach();
      const workHeaders=await page.request.get(app.peerOrigin+"/notebook-workbench.html").then(r=>r.headers());
      if(!String(workHeaders["content-security-policy"]||"").includes(`frame-ancestors ${app.origin}`)) throw Error(`${ename}: derived page frame-ancestors header missing: ${workHeaders["content-security-policy"]}`);
      if((await page.request.get(app.peerOrigin+"/notebook.html")).headers()["content-security-policy"]) throw Error(`${ename}: standalone pin unexpectedly has CSP`);
      if(await page.locator("#nb-frame").getAttribute("sandbox")!==null) throw Error(`${ename}: workbench frame unexpectedly sandboxed`);
      const outcomes={servedPin:true,servedDerived:true,frameAncestors:true,noSandbox:true};

      // (1) LF open, real CodeMirror typing, exact bytes, clean reopen.
      await open("lf.nb");
      await waitEditor('print("lf")');
      await append('print("lf2")');
      await until(async()=>await editorValue()==='print("lf")\nprint("lf2")',10000,"LF edit applied");
      const lfSaved=await save();
      if(!lfSaved.startsWith("Saved lf.nb: service confirmed")) throw Error(`${ename}: LF save status unexpected: ${lfSaved}`);
      const lfExpected=nbBytes(withContent(docs["lf.nb"],'print("lf")\nprint("lf2")'));
      const lfActual=await readFile(path.join(ws,"lf.nb"));
      if(!lfActual.equals(lfExpected)) throw Error(`${ename}: LF saved bytes mismatch expected=${sha(lfExpected)} observed=${sha(lfActual)}`);
      await open("lf.nb"); await waitEditor('print("lf")\nprint("lf2")');
      outcomes.lf={sha256:sha(lfActual),bytes:lfActual.length,reopenedContent:await editorValue()};

      // (2) CRLF notebook JSON accepted, app re-serializes with LF.
      await open("crlf.nb"); await waitEditor('print("crlf")');
      const crlfSaved=await save();
      if(!crlfSaved.startsWith("Saved crlf.nb: service confirmed")) throw Error(`${ename}: CRLF save status unexpected: ${crlfSaved}`);
      const crlfExpected=nbBytes(docs["crlf.nb"]);
      const crlfActual=await readFile(path.join(ws,"crlf.nb"));
      if(!crlfActual.equals(crlfExpected)) throw Error(`${ename}: CRLF re-serialization mismatch ${crlfActual.toString("utf8").slice(0,160)}`);
      outcomes.crlf={sourceHadCRLF:fixtures["crlf.nb"].includes(0x0d),savedHasCRLF:crlfActual.includes(0x0d),sha256:sha(crlfActual),bytes:crlfActual.length};

      // (3) BOM stripped by the pinned app's own parser; saved bytes carry none.
      await open("bom.nb"); await waitEditor('print("bom")');
      const bomSaved=await save();
      if(!bomSaved.startsWith("Saved bom.nb: service confirmed")) throw Error(`${ename}: BOM save status unexpected: ${bomSaved}`);
      const bomActual=await readFile(path.join(ws,"bom.nb"));
      if(bomActual[0]===0xef) throw Error(`${ename}: saved bytes kept a BOM`);
      if(!bomActual.equals(nbBytes(docs["bom.nb"]))) throw Error(`${ename}: BOM save bytes mismatch`);
      outcomes.bom={bomStripped:true,sha256:sha(bomActual),bytes:bomActual.length};

      // (4) Save As: source unchanged, target bytes from the pre-rename
      // snapshot, tab rebinds (pinned app behavior, recorded honestly).
      await open("save-src.nb"); const sourceBefore=await readFile(path.join(ws,"save-src.nb"));
      await append('print("saved-as")');
      await page.locator("#nb-path").fill("save-as.nb");
      await page.locator("#nb-save-as").click();
      await waitStatus("Saved save-as.nb: service confirmed");
      if(!(await readFile(path.join(ws,"save-src.nb"))).equals(sourceBefore)) throw Error(`${ename}: Save As changed the source`);
      const saveAsExpected=nbBytes(withContent(docs["save-src.nb"],'print("save-src")\nprint("saved-as")'));
      const saveAsActual=await readFile(path.join(ws,"save-as.nb"));
      if(!saveAsActual.equals(saveAsExpected)) throw Error(`${ename}: Save As bytes mismatch ${saveAsActual.toString("utf8").slice(0,200)}`);
      await until(async()=>await tabName()==="save-as.nb",15000,"Save As tab rebind");
      outcomes.saveAs={sourceUnchanged:true,tabRebound:true,snapshotFirstName:JSON.parse(saveAsActual.toString("utf8")).name,sha256:sha(saveAsActual)};
      const dialogsBeforeSaveAsClose=dialogs.length;
      await closeActive(); await delay(300); // clean tab: no prompt
      if(dialogs.length!==dialogsBeforeSaveAsClose) throw Error(`${ename}: clean tab close prompted`);

      // (5) New file create-only to a fresh path: empty notebook envelope.
      await page.locator("#nb-path").fill("fresh.nb");
      await page.locator("#nb-new").click();
      await waitStatus("New file staged for fresh.nb");
      await until(async()=>await tabName()==="fresh.nb",15000,"fresh.nb tab");
      const freshSaved=await save();
      if(!freshSaved.startsWith("Saved fresh.nb: service confirmed")||!freshSaved.includes("create-only, If-None-Match: *"))
        throw Error(`${ename}: create-only new save status unexpected: ${freshSaved}`);
      const freshObj=JSON.parse((await readFile(path.join(ws,"fresh.nb"))).toString("utf8"));
      if(freshObj.format!=="notebook-studio"||freshObj.formatVersion!==1||freshObj.name!=="fresh.nb"||
         !Array.isArray(freshObj.cells)||freshObj.cells.length!==0||!/^id_[a-z0-9]+$/.test(freshObj.id))
        throw Error(`${ename}: create-only file is not the expected empty envelope`);
      outcomes.createOnlyNew={name:freshObj.name,cells:freshObj.cells.length,idPattern:true};
      const dialogsBeforeFreshClose=dialogs.length;
      await closeActive(); await delay(300);
      if(dialogs.length!==dialogsBeforeFreshClose) throw Error(`${ename}: clean create-only tab close prompted`);

      // (6) Create-only over an existing path: conflict keeps bytes and the
      // unsaved flag, downloads nothing, and Save As rescues.
      const beforeConflictDownloads=downloads.length;
      await page.locator("#nb-path").fill("locked.nb");
      await page.locator("#nb-new").click();
      await waitStatus("New file staged for locked.nb");
      await until(async()=>await tabName()==="locked.nb",15000,"locked.nb tab");
      await addPythonCell(); await typeOnly("flagged = 1");
      const conflictStatus=await save();
      if(!conflictStatus.startsWith("Save rejected for locked.nb: ")||
         !conflictStatus.includes("conflict: New-file save requires a path that does not exist.")||
         !conflictStatus.includes("closing the tab still prompts"))
        throw Error(`${ename}: conflict denial wording unexpected: ${conflictStatus}`);
      if(!(await readFile(path.join(ws,"locked.nb"))).equals(fixtures["locked.nb"])) throw Error(`${ename}: existing bytes changed on conflict`);
      const dialogsBefore=dialogs.length;
      await closeActive();
      await until(async()=>dialogs.length>dialogsBefore,8000,"close confirmation after conflict");
      if(!dialogs[dialogs.length-1].message.includes("unsaved changes")) throw Error(`${ename}: conflict did not keep the unsaved-to-file flag: ${dialogs[dialogs.length-1].message}`);
      await delay(500);
      if(downloads.length!==beforeConflictDownloads) throw Error(`${ename}: conflict triggered a download`);
      await page.locator("#nb-path").fill("rescued.nb");
      await page.locator("#nb-save-as").click();
      await waitStatus("Saved rescued.nb: service confirmed");
      const rescued1=JSON.parse((await readFile(path.join(ws,"rescued.nb"))).toString("utf8"));
      if(!rescued1.cells.some(c=>c.content.includes("flagged = 1"))) throw Error(`${ename}: rescued cells missing the edit`);
      if(rescued1.name!=="locked.nb") throw Error(`${ename}: expected the pinned pre-rename snapshot name, observed ${rescued1.name}`);
      await until(async()=>await tabName()==="rescued.nb",15000,"rescued tab rebind");
      await page.locator("#nb-save").click();
      await until(async()=>JSON.parse((await readFile(path.join(ws,"rescued.nb"))).toString("utf8")).name==="rescued.nb",20000,"post-rename save persists name");
      const dialogsBeforeClean=dialogs.length;
      await closeActive(); await delay(700);
      if(dialogs.length!==dialogsBeforeClean) throw Error(`${ename}: rescued clean tab close prompted`);
      outcomes.createOnlyConflict={dirty:true,serviceStatus:conflictStatus,existingUnchanged:true,zeroDownloads:true,rescued:true,preRenameName:rescued1.name};
      outcomes.brw={fixtures:{lf:outcomes.lf,crlf:outcomes.crlf,bom:outcomes.bom,saveAs:outcomes.saveAs,createOnlyNew:outcomes.createOnlyNew,createOnlyConflict:outcomes.createOnlyConflict},servedPin:true,servedDerived:true,frameAncestors:true};

      // (7) Denial through the real service request cap; the pinned app must
      // keep the unsaved flag, never claim success, never download, and a later
      // valid save must succeed. This runs last in the engine because the
      // injected payload is large.
      activeStage="denial";
      await open("deny.nb"); await waitEditor('print("deny")');
      const denyBefore=await readFile(path.join(ws,"deny.nb"));
      const downloadsBeforeDenial=downloads.length;
      await editor().evaluate((el,text)=>{el.CodeMirror.setValue(text);},"x".repeat(2*1024*1024));
      const denied=await save();
      if(!denied.startsWith("Save rejected for deny.nb: ")||!denied.includes("invalid-contract: Request exceeds the size limit."))
        throw Error(`${ename}: denial honesty expected the exact request-cap message, observed ${denied}`);
      if(denied.startsWith("Saved ")) throw Error(`${ename}: denied save claimed success`);
      if(!(await readFile(path.join(ws,"deny.nb"))).equals(denyBefore)) throw Error(`${ename}: denied save altered the file`);
      const denyDialogs=dialogs.length;
      await closeActive();
      await until(async()=>dialogs.length>denyDialogs,8000,"close confirmation after denial");
      if(!dialogs[dialogs.length-1].message.includes("unsaved changes")) throw Error(`${ename}: denied save lost the unsaved-to-file flag`);
      await delay(400);
      if(downloads.length!==downloadsBeforeDenial) throw Error(`${ename}: denied save triggered a download`);
      await editor().evaluate((el)=>{el.CodeMirror.setValue("valid after denial");});
      const recovered=await save();
      if(!recovered.startsWith("Saved deny.nb: service confirmed")) throw Error(`${ename}: valid save after denial failed: ${recovered}`);
      const denyObj=JSON.parse((await readFile(path.join(ws,"deny.nb"))).toString("utf8"));
      if(!denyObj.cells.some(c=>c.content==="valid after denial")) throw Error(`${ename}: valid save after denial wrote unexpected content`);
      outcomes.denial={dirty:true,message:denied,zeroDownloads:true,subsequentSave:true};

      // (8) Parity: same fixture and same real edit through the workbench and
      // the pinned standalone page; compare raw saved/downloaded bytes.
      activeStage="parity";
      await open("parity.nb"); await waitEditor('print("parity")');
      const workName=await tabName(),workInitial=await editorValue();
      await append('print("parity-edit")');
      const workUnsaved=await unsavedToFile();
      await save();
      const workBytes=await readFile(path.join(ws,"parity.nb"));
      const standaloneContext=await browser.newContext({acceptDownloads:true,serviceWorkers:"block"});
      const standalone=await standaloneContext.newPage(); standalone.setDefaultTimeout(30000);
      const standDialogs=[];
      standalone.on("dialog",async d=>{standDialogs.push(d.message()); await d.dismiss().catch(()=>{});});
      await standalone.goto(`${app.peerOrigin}/notebook.html`,{waitUntil:"load",timeout:90000});
      await standalone.locator("#tabsList .tab-item").first().waitFor({timeout:60000});
      await standalone.setInputFiles("#fileInput",{name:"parity.nb",mimeType:"application/json",buffer:fixtures["parity.nb"]});
      await until(async()=>(await standalone.locator('#tabsList .tab-item[aria-selected="true"] .tab-name').textContent())==="parity.nb",20000,"standalone parity tab");
      const standEditor=standalone.locator(".CodeMirror:visible").first();
      const standInitial=await standEditor.evaluate(el=>el.CodeMirror.getValue());
      const standName=await standalone.locator('#tabsList .tab-item[aria-selected="true"] .tab-name').textContent();
      await standEditor.click(); await standalone.keyboard.press("Control+End"); await standalone.keyboard.press("Enter");
      await standalone.keyboard.type('print("parity-edit")',{delay:5});
      // Same durable signal as the workbench: the pinned app's own close prompt.
      const standActive=standalone.locator('#tabsList .tab-item[aria-selected="true"]');
      await standActive.locator(".tab-close").click();
      await until(async()=>standDialogs.length>0,8000,"standalone unsaved-to-file prompt");
      const standUnsaved=standDialogs[standDialogs.length-1].includes("not saved to a file");
      if(!standUnsaved) throw Error(`${ename}: standalone close prompt is not the unsaved-to-file signal: ${standDialogs[standDialogs.length-1].slice(0,220)}`);
      await standActive.waitFor({timeout:10000}); // dismissing the prompt cancels the close
      await standEditor.click();
      const downloadWait=standalone.waitForEvent("download",{timeout:45000}).catch(error=>({downloadError:error}));
      await standalone.keyboard.press("Control+s");
      const dl=await downloadWait; if(dl.downloadError) throw dl.downloadError;
      const standaloneBytes=await readFile(await dl.path());
      if(standName!==workName||standInitial!==workInitial||!standUnsaved||!workUnsaved||!standaloneBytes.equals(workBytes))
        throw Error(`${ename}: parity mismatch ${JSON.stringify({standName,workName,standInitial,workInitial,standUnsaved,workUnsaved,standaloneSha:sha(standaloneBytes),workSha:sha(workBytes)})}`);
      outcomes.parity={tabName:workName,content:workInitial,dirtySignal:"close prompt: not saved to a file",dirtyTransitionEqual:standUnsaved===workUnsaved,standaloneSha256:sha(standaloneBytes),workbenchSha256:sha(workBytes)};
      await standaloneContext.close();

      // (9) Inert opening: no execution and no runtime request. Every request is
      // observed (the runtime comes from a CDN, so a peer-origin-only filter
      // could never see it). A positive control on the pinned standalone page
      // proves the detector fires when execution is actually requested.
      activeStage="inert";
      const bannerCount=await frame().locator("#pyodideBanner").count();
      if(bannerCount!==1) throw Error(`${ename}: the Python banner element is absent, so the inert banner check would be vacuous`);
      const runtimeOnLoad=allReqs.filter(runtimeHit);
      if(runtimeOnLoad.length) throw Error(`${ename}: attach/open requested the Python runtime: ${JSON.stringify(runtimeOnLoad)}`);
      await delay(5000);
      const runtimeAfterIdle=allReqs.filter(runtimeHit);
      if(runtimeAfterIdle.length) throw Error(`${ename}: the Python runtime was requested while the notebook sat idle: ${JSON.stringify(runtimeAfterIdle)}`);
      const bannerShown=await frame().locator("#pyodideBanner").evaluate(e=>e.classList.contains("show"));
      if(bannerShown) throw Error(`${ename}: inert opening showed the Python banner`);
      const controlContext=await browser.newContext({acceptDownloads:true,serviceWorkers:"block"});
      const control=await controlContext.newPage(); const controlReqs=[];
      control.on("request",r=>controlReqs.push(r.url()));
      await control.goto(`${app.peerOrigin}/notebook.html`,{waitUntil:"load",timeout:90000});
      await control.locator("#btnRunAll").click().catch(()=>{});
      await until(async()=>controlReqs.some(u=>/pyodide\.asm\.wasm/i.test(u)),60000,"positive control: Pyodide wasm request after Run All");
      const controlHits=controlReqs.filter(runtimeHit);
      if(controlHits.length<3) throw Error(`${ename}: the runtime detector is not discriminating (control hits: ${JSON.stringify(controlHits)})`);
      const controlRuntimeStatus=await control.locator("#statusPythonRuntime").textContent().catch(()=>null);
      await controlContext.close();
      outcomes.inert={pyodideRequests:0,runtimeHitsOnOpen:0,requestsObserved:allReqs.length,bannerShown:false,
        detectorPositiveControl:{urls:controlHits.slice(0,5),count:controlHits.length,runtimeStatus:controlRuntimeStatus}};

      // (10) Origin confinement, with the actual suite token deliberately
      // supplied to peer-origin requests to prove origin checks.
      activeStage="origin";
      const session=await page.evaluate(()=>fetch("/session.json").then(r=>r.json()));
      const peerFrame=page.frames().find(f=>f.url().startsWith(app.peerOrigin+"/notebook-workbench.html"));
      if(!peerFrame) throw Error(`${ename}: peer frame not found`);
      const apiAttempts=await peerFrame.evaluate(async({suite,token})=>{
        const base={schemaVersion:1,kind:"workspace",status:"approved",workspaceId:"local-workspace",relativePath:"lf.nb"};
        const result={};
        for(const [route,method,body] of [["/api/v1/read","POST",base],["/api/v1/save","POST",{workspace:base,document:{schemaVersion:1,kind:"document",id:"x",revision:1,dirty:true,format:{},source:{kind:"text",text:"x"}}}],["/session.json","GET",null]]) {
          try {const r=await fetch(suite+route,{method,headers:method==="POST"?{"Content-Type":"application/json","X-Studio-Session":token}:{},body:body?JSON.stringify(body):undefined});result[route]={status:r.status};}
          catch(e){result[route]={rejected:true,error:String(e).slice(0,140)};}
        }
        return result;
      },{suite:app.origin,token:session.sessionToken});
      for(const x of Object.values(apiAttempts)) if(!x.rejected&&x.status<400) throw Error(`${ename}: peer request unexpectedly succeeded ${JSON.stringify(apiAttempts)}`);
      const tokenLeaks=await peerFrame.evaluate(token=>{
        const dump=s=>Array.from({length:s.length},(_,i)=>[s.key(i),s.getItem(s.key(i))]);
        return {dom:document.documentElement.outerHTML.includes(token),local:JSON.stringify(dump(localStorage)).includes(token),session:JSON.stringify(dump(sessionStorage)).includes(token),cookie:document.cookie.includes(token)};
      },session.sessionToken);
      if(Object.values(tokenLeaks).some(Boolean)) throw Error(`${ename}: token visible in peer state ${JSON.stringify(tokenLeaks)}`);
      if(reqs.some(h=>JSON.stringify(h.headers).includes(session.sessionToken))) throw Error(`${ename}: token leaked in peer request headers`);
      const peerSessionStatus=await page.request.get(app.peerOrigin+"/session.json").then(r=>r.status());
      if(peerSessionStatus<400) throw Error(`${ename}: peer origin exposes session endpoint (${peerSessionStatus})`);
      const peerApiRoutes={};
      for(const route of ["/api/v1/read","/api/v1/save"]) {
        const r=await page.request.post(app.peerOrigin+route,{headers:{"X-Studio-Session":session.sessionToken,"Content-Type":"application/json"},data:"{}"});
        peerApiRoutes[route]=r.status(); if(r.status()<400) throw Error(`${ename}: peer route ${route} unexpectedly exists (${r.status()})`);
      }
      const originProbe=await page.request.post(app.origin+"/api/v1/read",{headers:{"X-Studio-Session":session.sessionToken,"Origin":app.peerOrigin,"Content-Type":"application/json"},data:JSON.stringify({schemaVersion:1,kind:"workspace",status:"approved",workspaceId:"local-workspace",relativePath:"lf.nb"})});
      if(originProbe.status()<400) throw Error(`${ename}: suite accepted a peer Origin (${originProbe.status()})`);
      // (10a) Layered control, not a message test: the shell CSP confines frames
      // to the peer origin, so a foreign iframe is blocked before its script can
      // run. Record that honestly and test the message guards directly in (10b)
      // and (10c) instead of claiming a blocked frame proves message filtering.
      const shellCsp=await page.request.get(app.origin).then(r=>r.headers()["content-security-policy"]);
      if(!String(shellCsp||"").includes(`frame-src ${app.peerOrigin}`)) throw Error(`${ename}: shell CSP does not confine frames to the peer origin: ${shellCsp}`);

      // (10b) Forgery from inside the peer frame: correct channel, wrong origin
      // and wrong source. A dirty, unsaved bound tab makes a real save
      // observable, so "ignored" is not inferred from a status string alone.
      await open("lf.nb"); await waitEditor('print("lf")\nprint("lf2")');
      await append('print("forged-probe")');
      await until(async()=>await editorValue()==='print("lf")\nprint("lf2")\nprint("forged-probe")',10000,"forgery probe edit");
      await until(async()=>await shellTabLabel()==="lf.nb",10000,"suite reports lf.nb as the active tab");
      const beforeStatus=await status(),beforeTabLabel=await shellTabLabel(),beforeDownloads=downloads.length;
      const beforeBytes=await readFile(path.join(ws,"lf.nb"));
      const forgery=await peerFrame.evaluate(()=>{
        const sent=[];
        const payloads=[
          {type:"studio:command",command:"save"},{type:"studio:command",command:"new",relativePath:"forged.nb"},
          {type:"studio:command",command:"save-as"},{type:"studio:welcome"},
          {type:"studio:save-response",id:"forged",outcome:"ok",relativePath:"forged.nb"},
          {type:"studio:state",tabName:"forged",dirty:false},
        ];
        for(const payload of payloads){ window.postMessage(Object.assign({channel:"unified-studio-notebook-workbench-v1"},payload),"*"); sent.push(payload.type+(payload.command?":"+payload.command:"")); }
        return {sent,origin:location.origin,isParent:window.parent===window};
      });
      await delay(2500);
      if(await status()!==beforeStatus) throw Error(`${ename}: peer-frame forgery changed suite status: ${await status()}`);
      if(await shellTabLabel()!==beforeTabLabel) throw Error(`${ename}: peer-frame forgery changed the suite active tab: ${await shellDirty()}`);
      if((await status()).includes("forged")||(await shellDirty()).includes("forged")) throw Error(`${ename}: peer-frame forgery reached the suite UI: ${await shellDirty()}`);
      if(!(await readFile(path.join(ws,"lf.nb"))).equals(beforeBytes)) throw Error(`${ename}: peer-frame forgery persisted bytes`);
      if(downloads.length!==beforeDownloads) throw Error(`${ename}: peer-frame forgery triggered a download`);
      if(!(await fs.readdir(ws)).includes("lf.nb")||(await fs.readdir(ws)).includes("forged.nb")) throw Error(`${ename}: peer-frame forgery created a file`);
      if(!(await unsavedToFile())||await tabName()!=="lf.nb") throw Error(`${ename}: peer-frame forgery cleared the unsaved-to-file flag`);

      // (10c) Genuine foreign origin with a real opener: payloads are delivered
      // by a truly distinct origin, so the suite's origin/source checks are what
      // reject them.
      const foreignServer=createServer((_request,response)=>{
        response.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});
        response.end(`<script>
          window.__sent=[];
          if(window.opener){
            for(const payload of [
              {channel:"unified-studio-notebook-workbench-v1",type:"studio:hello"},
              {channel:"unified-studio-notebook-workbench-v1",type:"studio:save-request",id:"forged-save",relativePath:"lf.nb",text:"forged"},
              {channel:"unified-studio-notebook-workbench-v1",type:"studio:state",tabName:"forged",dirty:false}
            ]){ window.opener.postMessage(payload,"*"); window.__sent.push(payload.type); }
          }
        </script>`);
      });
      await new Promise((resolve,reject)=>{foreignServer.once("error",reject);foreignServer.listen(0,"127.0.0.1",resolve);});
      const foreignUrl=`http://127.0.0.1:${foreignServer.address().port}/foreign.html`;
      let foreignOrigin=null,foreignSent=0,foreignOpener=false;
      const popupWait=context.waitForEvent("page");
      try {
        await page.evaluate(()=>{const b=document.createElement("button");b.id="origin-foreign-open";b.textContent="foreign";document.body.appendChild(b);
          b.addEventListener("click",()=>window.open("about:blank","_blank"));});
        await page.locator("#origin-foreign-open").click();
        const popup=await popupWait;
        await popup.goto(foreignUrl,{waitUntil:"load",timeout:30000});
        foreignOrigin=await popup.evaluate(()=>location.origin);
        foreignOpener=await popup.evaluate(()=>Boolean(window.opener));
        foreignSent=await popup.evaluate(()=>window.__sent.length);
        if(foreignOrigin===app.origin||foreignOrigin===app.peerOrigin) throw Error(`${ename}: foreign sender origin was not distinct (${foreignOrigin})`);
        if(!foreignOpener||foreignSent!==3) throw Error(`${ename}: foreign sender could not deliver through a real opener (opener=${foreignOpener}, sent=${foreignSent})`);
        await popup.close();
      } finally { await new Promise(resolve=>foreignServer.close(resolve)); }
      await delay(2500);
      if(await status()!==beforeStatus) throw Error(`${ename}: foreign-origin postMessage changed suite status: ${await status()}`);
      if(await shellTabLabel()!==beforeTabLabel) throw Error(`${ename}: foreign-origin postMessage changed the suite active tab: ${await shellDirty()}`);
      if((await status()).includes("forged")||(await shellDirty()).includes("forged")) throw Error(`${ename}: foreign-origin postMessage reached the suite UI: ${await shellDirty()}`);
      if(!(await readFile(path.join(ws,"lf.nb"))).equals(beforeBytes)) throw Error(`${ename}: foreign-origin postMessage persisted bytes`);
      if(downloads.length!==beforeDownloads) throw Error(`${ename}: foreign-origin postMessage triggered a download`);

      // The session must still work after both forgery attempts.
      const afterForgerySave=await save();
      if(!afterForgerySave.startsWith("Saved lf.nb: service confirmed")) throw Error(`${ename}: save after forgery attempts failed: ${afterForgerySave}`);
      const afterForgeryBytes=await readFile(path.join(ws,"lf.nb"));
      if(!afterForgeryBytes.includes(Buffer.from("forged-probe"))) throw Error(`${ename}: the legitimate save after forgery did not write the edit`);
      outcomes.origin={peerApiDenied:apiAttempts,peerApiRoutes,tokenLeaks,peerSessionStatus,
        peerOriginRejected:originProbe.status(),shellCspConfinesFramesToPeer:true,
        peerFrameForgery:{sent:forgery.sent,origin:forgery.origin,sourceWasParent:forgery.isParent,
          statusUnchanged:true,activeTabUnchanged:true,bytesUnchanged:true,zeroDownloads:true,unsavedFlagRetained:true},
        foreignOrigin:{origin:foreignOrigin,opener:foreignOpener,payloads:foreignSent,
          statusUnchanged:true,activeTabUnchanged:true,bytesUnchanged:true,zeroDownloads:true},
        sessionSurvivedForgery:true};

      // (11) Blocked adapter: honest timeout, editable frame, standalone works.
      activeStage="fallback";
      const fbCtx=await browser.newContext({acceptDownloads:true,serviceWorkers:"block"}); const fb=await fbCtx.newPage();
      await fb.route("**/notebook-workbench-adapter.js",r=>r.abort());
      await fb.goto(app.origin,{waitUntil:"domcontentloaded"}); await fb.locator("#nb-load").click();
      await fb.waitForFunction(()=>document.querySelector("#nb-status")?.textContent.includes("handshake timed out"),null,{timeout:30000});
      const fbStatus=await fb.locator("#nb-status").textContent();
      const fbFrame=fb.frameLocator("#nb-frame"); await fbFrame.locator(".CodeMirror:visible").first().waitFor({timeout:90000});
      await fbFrame.locator(".CodeMirror:visible").first().click(); await fb.keyboard.press("Control+End"); await fb.keyboard.press("Enter"); await fb.keyboard.type("editable after adapter failure",{delay:5});
      if(!(await fbFrame.locator(".CodeMirror:visible").first().evaluate(el=>el.CodeMirror.getValue())).includes("editable after adapter failure")) throw Error(`${ename}: fallback frame not editable`);
      if(fbStatus.includes("Saved ")) throw Error(`${ename}: fallback falsely claimed success`);
      const standUrl=await fb.locator("#nb-standalone").getAttribute("href");
      if(standUrl!==`${app.peerOrigin}/notebook.html`) throw Error(`${ename}: rollback link is not the pinned standalone page (${standUrl})`);
      const fallbackStandalone=await fbCtx.newPage(); await fallbackStandalone.goto(standUrl,{waitUntil:"load",timeout:90000});
      const fbStandEditor=fallbackStandalone.locator(".CodeMirror:visible").first();
      await fbStandEditor.waitFor({timeout:60000});
      await fbStandEditor.click();
      await fallbackStandalone.keyboard.type("standalone still works",{delay:5});
      await until(async()=>(await fbStandEditor.evaluate(el=>el.CodeMirror.getValue())).includes("standalone still works"),15000,"pinned standalone remains editable after adapter failure");
      outcomes.fallback={timeout:fbStatus,editable:true,noSuccessClaim:true,standaloneMounted:true,standaloneEditable:true};
      await fbCtx.close();

      results.engines[ename]=outcomes;
      await context.close(); await browser.close(); browser=null;
      }
      live={status:"pass",results};
    } finally {
      if(browser) await browser.close().catch(()=>{});
      try{child.stdin.end()}catch{}
      if(!(await Promise.race([exited.then(()=>true),delay(5000).then(()=>false)]))) {child.kill(); await Promise.race([exited,delay(2000)])}
      lines.close(); await rm(base,{recursive:true,force:true});
    }
  } catch(e) { live={status:"fail",reason:String(e.stack||e).slice(0,2000),failedStage:activeStage,failedEngine:activeEngine,results:allResults}; }
}

const browserRows=[
  ["NBB-BRW-01","Real launcher byte serving and LF/CRLF/BOM, reopen, Save As, create-only New/conflict","US-004","brw"],
  ["NBB-DENY-01","Rejected save stays dirty/no-download and subsequent valid save succeeds","US-004","denial"],
  ["NBB-PARITY-01","Pinned standalone/workbench content, dirty transition and raw bytes parity","US-004","parity"],
  ["NBB-INERT-01","Opening a notebook starts no execution and requests no runtime","US-005","inert"],
  ["NBB-ORIGIN-01","Peer API/session denial, foreign message rejection, token non-disclosure","US-001","origin"],
  ["NBB-FALLBACK-01","Blocked adapter timeout, editable frame and standalone rollback","US-002, US-004","fallback"],
];
function browserRowStatus(failedHere,engineResults) {
  if(engineResults.length===0) return "unrun";
  if(failedHere) return "fail";
  if(engineResults.length!==2||engineResults.some(value=>!value.detail)) return "unrun";
  return "pass";
}
const zeroEngineControl=browserRowStatus(false,[]);
if(zeroEngineControl!=="unrun") throw Error(`zero-engine status control failed: expected unrun, observed ${zeroEngineControl}`);
report.controls=[{name:"zero-browser-engine row classification",expected:"unrun",observed:zeroEngineControl,passed:true}];
console.error(`[control] zero-browser-engine row classification: ${zeroEngineControl}`);
for(const [id,name,req,key] of browserRows) {
  const values=Object.entries(live.results?.engines||{}).map(([engine,result])=>({engine,detail:result[key]}));
  const failedHere=live.status==="fail"&&live.failedStage===key;
  const status=browserRowStatus(failedHere,values);
  row(id,name,req,status,status==="pass"?Object.fromEntries(values.map(v=>[v.engine,v.detail])):{
    reason:values.length===0&&live.status==="fail"?`browser run failed at stage ${live.failedStage||"?"} (${live.failedEngine||"?"}): ${String(live.reason||"").split("\n")[0]}`
      :values.length===0?"no browser engine produced a result":failedHere?live.reason:"required browser assertion not completed in both engines",
    completed:Object.fromEntries(values.filter(v=>v.detail).map(v=>[v.engine,v.detail]))});
}
await run("NBB-PKG-01","Build outside checkout and launch package with only suite assets","US-008",async()=>{
  if(!opt.browser) throw Error("package runtime check not run without --browser");
  const pkg=path.join(out,"package"); const r=spawnSync(process.execPath,[path.join(root,"scripts/package-mg3.mjs"),pkg],{encoding:"utf8",timeout:120000});
  if(r.status!==0) throw Error(`package build failed: ${(r.stderr||r.stdout).slice(-1000)}`);
  const entries=[]; async function walk(d){for(const e of await (await import("node:fs/promises")).readdir(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())await walk(p);else entries.push(path.relative(pkg,p))}}
  await walk(pkg);
  const normalized=entries.map(p=>p.replaceAll("\\","/"));
  if(!normalized.some(p=>p.includes("adapters/notebook/"))) throw Error("package omits the Notebook adapter");
  if(normalized.some(p=>/notebook_studio|markdown_studio|https?:/.test(p))) throw Error("package includes peer/CDN content");
  const child=spawn(process.execPath,[path.join(pkg,"launcher/main.ts"),"--peer-root",peerRoot,"--close-on-stdin-end"],{cwd:pkg,stdio:["pipe","pipe","pipe"],windowsHide:true});
  const lines=createInterface({input:child.stdout}); let stderr="";
  child.stderr.on("data",b=>{if(stderr.length<5000)stderr+=b.toString()});
  const exited=new Promise(resolve=>child.once("close",(code,signal)=>resolve({code,signal})));
  try {
    const line=await Promise.race([new Promise((resolve,reject)=>{lines.once("line",resolve);child.once("error",reject)}),delay(30000).then(()=>{throw Error(`packaged launcher readiness timeout ${stderr}`)}),exited.then(x=>{throw Error(`packaged launcher exited ${JSON.stringify(x)} ${stderr}`)})]);
    const ready=JSON.parse(line), served={};
    for(const [route,expected] of [["/notebook.html",pin],["/notebook-workbench.html",derived],["/notebook-workbench-adapter.js",await file("adapters/notebook/notebook-workbench-adapter.js")]]) {
      const response=await fetch(ready.peerOrigin+route); const bytes=Buffer.from(await response.arrayBuffer());
      if(!response.ok||!bytes.equals(expected)) throw Error(`packaged ${route} expected ${expected.length}/${sha(expected)}, observed ${response.status} ${bytes.length}/${sha(bytes)}`);
      served[route]={bytes:bytes.length,sha256:sha(bytes)};
    }
    return {files:normalized,packagedLauncherStarted:true,served};
  } finally {
    try{child.stdin.end()}catch{}
    if(!(await Promise.race([exited.then(()=>true),delay(5000).then(()=>false)]))){child.kill();await Promise.race([exited,delay(2000)])}
    lines.close();
  }
});

// Regressions run against the exact candidate content in a clean temporary Git
// snapshot; this preserves the frozen checkout and lets each accepted verifier
// perform its own immutability check.
await run("NBB-REG-01","Accepted MG3 57/5/3/0, Notepad 11/0/1 and Markdown 12/0/1 regressions","US-008",async()=>{
  if(!opt.browser) throw Error("regressions require --browser");
  const clean=path.join(out,"mg4-regression-candidate");
  await cp(root,clean,{recursive:true,filter:s=>!s.split(path.sep).includes(".git")&&!s.split(path.sep).includes("node_modules")});
  execFileSync("git",["init","-q"],{cwd:clean});execFileSync("git",["add","-A"],{cwd:clean});
  execFileSync("git",["-c","user.name=Verifier","-c","user.email=verifier@example.invalid","commit","-qm","frozen candidate snapshot"],{cwd:clean});
  const pwModule=path.resolve(opt["playwright-module"]);
  const n=spawnSync(process.execPath,[path.join(clean,"scripts/check-mg4.mjs"),path.join(out,"reg-notepad"),"--peer-root",peerRoot,"--browser","--playwright-module",pwModule],{cwd:clean,encoding:"utf8",timeout:900000});
  let nr;try{nr=JSON.parse(await readFile(path.join(out,"reg-notepad","mg4-report.json"),"utf8"))}catch{throw Error(`Notepad report missing exit=${n.status} ${(n.stderr||"").slice(-600)}`)}
  const counts=Object.fromEntries(["pass","fail","unrun"].map(s=>[s,nr.checks.filter(c=>c.status===s).length]));
  if(n.status!==0||counts.pass!==11||counts.fail!==0||counts.unrun!==1) throw Error(`Notepad counts unexpected ${JSON.stringify(counts)}`);
  const m=spawnSync(process.execPath,[path.join(clean,"scripts/check-mg3.mjs"),path.join(out,"reg-mg3"),"--peer-root",peerRoot,"--browser","--playwright-module",pwModule],{cwd:clean,encoding:"utf8",timeout:900000});
  let mr;try{mr=JSON.parse(await readFile(path.join(out,"reg-mg3","mg3-report.json"),"utf8"))}catch{throw Error(`MG3 report missing exit=${m.status} ${(m.stderr||"").slice(-600)}`)}
  const mc=Object.fromEntries(["pass","info","unrun","fail"].map(s=>[s,mr.checks.filter(c=>c.status===s).length]));
  if(m.status!==0||mc.pass!==57||mc.info!==5||mc.unrun!==3||mc.fail!==0) throw Error(`MG3 counts unexpected ${JSON.stringify(mc)}`);
  const d=spawnSync(process.execPath,[path.join(clean,"scripts/check-mg4-markdown.mjs"),path.join(out,"reg-markdown"),"--peer-root",peerRoot,"--browser","--playwright-module",pwModule],{cwd:clean,encoding:"utf8",timeout:900000});
  let dr;try{dr=JSON.parse(await readFile(path.join(out,"reg-markdown","mg4-markdown-report.json"),"utf8"))}catch{throw Error(`Markdown report missing exit=${d.status} ${(d.stderr||"").slice(-600)}`)}
  const dc=Object.fromEntries(["pass","fail","unrun"].map(s=>[s,dr.checks.filter(c=>c.status===s).length]));
  if(d.status!==0||dc.pass!==12||dc.fail!==0||dc.unrun!==1) throw Error(`Markdown counts unexpected ${JSON.stringify(dc)}; failing=${JSON.stringify(dr.checks.filter(c=>c.status!=="pass").map(c=>c.id))}`);
  return {
    notepad:{counts,reportSha256:sha(await readFile(path.join(out,"reg-notepad","mg4-report.json")))},
    mg3:{counts:mc,reportSha256:sha(await readFile(path.join(out,"reg-mg3","mg3-report.json")))},
    markdown:{counts:dc,reportSha256:sha(await readFile(path.join(out,"reg-markdown","mg4-markdown-report.json")))},
  };
});

const windows=process.platform==="win32",wsl=process.platform==="linux"&&/microsoft/i.test(release());
for(const [id,name,isHost,reciprocal] of [
  ["NBB-PLAT-01","Windows Chromium/Firefox host matrix",windows,false],
  ["NBB-PLAT-02","WSL2 Chromium/Firefox host matrix",wsl,true],
]) {
  const required=["NBB-BRW-01","NBB-DENY-01","NBB-PARITY-01","NBB-INERT-01","NBB-ORIGIN-01","NBB-FALLBACK-01","NBB-PKG-01"];
  const states=required.map(key=>report.checks.find(c=>c.id===key)?.status);
  const allPass=states.length===required.length&&states.every(s=>s==="pass")&&live.status==="pass";
  const status=!opt.browser||!isHost?"unrun":allPass?"pass":"fail";
  row(id,name,"US-008",status,status==="pass"?{host:reciprocal?"WSL2":"Windows",browsers:["Chromium","Firefox"],requiredRows:required}:
    {reason:!opt.browser?"browser battery not run (--browser omitted)":!isHost?"not run on this host":"required Notebook rows did not all execute and pass in both browsers",host:process.platform,requiredRows:Object.fromEntries(required.map((k,i)=>[k,states[i]]))});
}

await run("NBB-SELF-01","Frozen worktree stayed clean and verifier bytes match tracked commit","US-008",async()=>{
  const head=git(["rev-parse","HEAD"]),tree=git(["rev-parse","HEAD^{tree}"]);
  const problems=[];
  const dirty=git(["status","--porcelain"]).split(/\r?\n/).filter(Boolean);
  if(dirty.length) problems.push(`worktree is not clean before verifier finalization: ${JSON.stringify(dirty)}`);
  const tracked=git(["ls-files","--error-unmatch","scripts/check-mg4-notebook.mjs"]);
  if(tracked!=="scripts/check-mg4-notebook.mjs") problems.push(`battery file is not tracked: ${tracked}`);
  const working=await file("scripts/check-mg4-notebook.mjs");
  const committed=execFileSync("git",["show","HEAD:scripts/check-mg4-notebook.mjs"],{cwd:root});
  if(!working.equals(committed)) problems.push(`working verifier bytes differ from committed blob: workingSha256=${sha(working)} committedBlob=${gitBlob(committed)}`);
  const after=git(["status","--porcelain"]).split(/\r?\n/).filter(Boolean);
  if(after.length) problems.push(`worktree became dirty during verification: ${JSON.stringify(after)}`);
  if(problems.length) throw Error(JSON.stringify({problems,head,tree,trackedBattery:tracked,batterySha256:sha(working),committedBlob:gitBlob(committed),dirtyBefore:dirty,dirtyAfter:after}));
  return {head,tree,trackedBattery:tracked,batterySha256:sha(working),committedBlob:gitBlob(committed),cleanBeforeAndAfter:true};
});

report.browserRun=live.status==="pass"
  ?{status:"pass",engines:Object.keys(live.results?.engines||{})}
  :{status:live.status,reason:String(live.reason||"").slice(0,2000),failedStage:live.failedStage||null,failedEngine:live.failedEngine||null,completedEngines:Object.keys(live.results?.engines||{})};
report.statusVector=report.checks.map(c=>`${c.id}=${c.status}`).join("\n");
report.statusVectorSha256=sha(Buffer.from(report.statusVector));
report.summary=Object.fromEntries(["pass","fail","blocked","unrun","info"].map(s=>[s,report.checks.filter(c=>c.status===s).length]));
await mkdir(out,{recursive:true});
report.generatedAt=new Date().toISOString(); report.evidenceDir=out;
const reportPath=path.join(out,"mg4-notebook-report.json");
await writeFile(reportPath,JSON.stringify(report,null,2));
const reportHash=sha(await readFile(reportPath));
console.log(`MG4 Notebook verification ${JSON.stringify(report.summary)} exit=${report.checks.some(c=>["fail","blocked"].includes(c.status))?1:0}`);
console.log(`Evidence: ${reportPath}\nSHA-256: ${reportHash}\nStatus vector:\n${report.statusVector}`);
if(report.checks.some(c=>["fail","blocked"].includes(c.status))) process.exitCode=1;
