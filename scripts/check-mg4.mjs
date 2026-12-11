#!/usr/bin/env node
/**
 * Independent MG4 candidate verifier. Writes evidence only outside this checkout.
 * Browser-dependent behavior is explicitly unrun unless a concrete browser battery
 * can be exercised; static/source inspection is not represented as browser proof.
 */
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { release as osRelease } from "node:os";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const { values: o, positionals } = parseArgs({
  options: { "peer-root": { type: "string" }, browser: { type: "boolean" }, "playwright-module": { type: "string" } },
  allowPositionals: true, strict: true,
});
const failUsage = () => { console.error("Usage: node scripts/check-mg4.mjs <absolute-external-evidence-dir> --peer-root <absolute-directory> [--browser] [--playwright-module <path>]"); process.exit(2); };
if (positionals.length !== 1 || !path.isAbsolute(positionals[0]) || !o["peer-root"] || !path.isAbsolute(o["peer-root"])) failUsage();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.resolve(positionals[0]), peerRoot = path.resolve(o["peer-root"]);
if (out === root || out.startsWith(root + path.sep)) failUsage();
const sha = b => createHash("sha256").update(b).digest("hex");
const blob = b => createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex");
const report = { kind:"MG4 independent workbench verification", candidate:{root,head:"",tree:""}, requirements:["US-002","US-004","US-008"], environment:{platform:process.platform,node:process.version}, checks:[], limitations:[] };
let seq=0;
function add(name, requirement, status, detail) {
  report.checks.push({seq:++seq,name,requirement,status,detail});
  console.error(`[mg4 ${seq}] ${status} ${name}`);
  if (status==="unrun"||status==="blocked") report.limitations.push({name,requirement,reason:typeof detail==="string"?detail:detail?.reason});
}
async function check(name, req, fn) {
  try { add(name,req,"pass",await fn()); }
  catch(e) { add(name,req,"fail",{reason:String(e.message).slice(0,800)}); }
}
const read = p => readFile(path.join(root,p));
function git(args,cwd=root) { return execFileSync("git",args,{cwd,encoding:"utf8"}).trim(); }
try { report.candidate.head=git(["rev-parse","HEAD"]); report.candidate.tree=git(["rev-parse","HEAD^{tree}"]); } catch {}

await check("MG4-ID-01 candidate components and scope boundary","US-008",async()=>{
  for (const p of ["launcher/main.ts","launcher/app.js","launcher/index.html","adapters/notepad/studio-workbench-adapter.js","adapters/notepad/derive.mjs","adapters/notepad/workbench-derivation.json","scripts/package-mg3.mjs"]) if(!existsSync(path.join(root,p))) throw Error(`missing ${p}`);
  const main=(await read("launcher/main.ts")).toString();
  if (/\/api\/v1\/(?:exec|transfer|approve|browse)\b/i.test(main)) throw Error("forbidden API route string found");
  return {requiredFiles:"present", forbiddenRouteScan:"none", apiAllowlist:["/api/v1/read","/api/v1/save"]};
});

let pinned;
await check("MG4-PIN-01 pinned peer source and derivation manifest exactness","US-002",async()=>{
  pinned=execFileSync("git",["-C",path.join(peerRoot,"notepad_studio"),"show","5e87ab9f2be1c1aeccc2c58cf9530194b2b4357d:scripts/notepad-studio.html"]);
  const expected="3d4bda0f04634bf5feffa1876316a9f0e1084018";
  if(blob(pinned)!==expected) throw Error(`pin blob mismatch ${blob(pinned)}`);
  const manifest=JSON.parse((await read("adapters/notepad/workbench-derivation.json")).toString());
  const {deriveNotepadWorkbench}=await import(pathToFileURL(path.join(root,"adapters/notepad/derive.mjs")));
  const derived=deriveNotepadWorkbench(pinned,manifest.insertedLine).bytes;
  if(manifest.sourceBlob!==expected || sha(derived)!==manifest.derivedSha256 || derived.length!==manifest.derivedBytes) throw Error("manifest/derived byte integrity mismatch");
  const adapter=await read("adapters/notepad/studio-workbench-adapter.js");
  if(sha(adapter)!==manifest.adapterSha256) throw Error("adapter hash differs from manifest");
  return {pinnedBlob:blob(pinned),pinnedSha256:sha(pinned),derivedSha256:sha(derived),derivedBytes:derived.length,adapterSha256:sha(adapter)};
});

await check("MG4-SCOPE-02 adapter authority and peer asset static inspection","US-001",async()=>{
  const adapter=(await read("adapters/notepad/studio-workbench-adapter.js")).toString();
  if(/sessionToken|X-Studio-Session/i.test(adapter)) throw Error("adapter contains session authority");
  const executable=adapter.replace(/\/\*[\s\S]*?\*\//g,"").replace(/(^|\s)\/\/.*$/gm,"");
  if(/\bfetch\s*\(|\bXMLHttpRequest\b|\/api\/v1\//.test(executable)) throw Error("adapter makes/contains API calls");
  const main=(await read("launcher/main.ts")).toString();
  if(!main.includes("text/javascript; charset=utf-8") || !main.includes("WORKBENCH_ADAPTER_PATH")) throw Error("adapter serving/MIME allowlist missing");
  return {tokenReferences:0,adapterApiCalls:0,sourceInspectionOnly:true};
});

await check("MG4-PKG-01 package includes suite adapter without peer/CDN assets","US-008",async()=>{
  const script=(await read("scripts/package-mg3.mjs")).toString();
  if(!/adapter|adapters/i.test(script)) throw Error("package script does not reference adapter");
  if(/https?:\/\/[^"'`\s]+/.test(script)) throw Error("package script contains external URL asset");
  return {packageScript:"adapter reference present",runtimePackageLaunch:"not performed by this static row"};
});

await check("MG4-DERIVE-02 candidate identity and manifest recorded","US-008",async()=>{
  if(!report.candidate.head) throw Error("git identity unavailable");
  return {head:report.candidate.head,tree:report.candidate.tree};
});

async function browserBattery() {
  if (!o.browser) return null;
  if (!o["playwright-module"]) throw Error("--browser requires --playwright-module");
  const { chromium, firefox } = await import(pathToFileURL(path.resolve(o["playwright-module"])));
  const { spawn } = await import("node:child_process");
  const { createInterface } = await import("node:readline");
  const { setTimeout: delay } = await import("node:timers/promises");
  const base = await mkdtemp(path.join(tmpdir(),"mg4-browser-"));
  const engines = {};
  async function run(engineName, engine) {
    const ws=path.join(base,engineName); await mkdir(ws,{recursive:true});
    const fixtures={
      "lf.txt":Buffer.from("alpha\nbeta\n","utf8"),
      "crlf.txt":Buffer.from("alpha\r\nbeta\r\n","utf8"),
      "bom.txt":Buffer.from([0xef,0xbb,0xbf,...Buffer.from("bom line\n","utf8")]),
      "existing.txt":Buffer.from("protected-existing\n","utf8"),
      "parity.txt":Buffer.from("parity line\n","utf8"),
    };
    for(const [n,b] of Object.entries(fixtures)) await writeFile(path.join(ws,n),b);
    const child=spawn(process.execPath,[path.join(root,"launcher/main.ts"),"--peer-root",peerRoot,"--workspace",ws,"--close-on-stdin-end"],{cwd:root,stdio:["pipe","pipe","pipe"],windowsHide:true});
    let stderr=""; child.stderr.on("data",b=>{if(stderr.length<4000)stderr+=b});
    const lines=createInterface({input:child.stdout});
    let app, browser;
    const exited=new Promise(resolve=>child.once("close",(code,signal)=>resolve({code,signal})));
    try {
      const first=await Promise.race([new Promise((resolve,reject)=>{lines.once("line",resolve);child.once("error",reject)}),delay(20000).then(()=>{throw Error("launcher readiness timeout")}),exited.then(x=>{throw Error(`launcher exited before readiness ${JSON.stringify(x)} ${stderr}`)})]);
      app=JSON.parse(first);
      browser=await engine.launch({headless:true});
      const page=await browser.newPage();
      page.setDefaultTimeout(7000); page.setDefaultNavigationTimeout(12000);
      const peerRequests=[], suiteOrigin=app.origin, peerOrigin=app.peerOrigin;
      page.on("request",r=>{if(r.url().startsWith(peerOrigin))peerRequests.push({url:r.url(),headers:r.headers()})});
      await page.goto(suiteOrigin,{waitUntil:"domcontentloaded"});
      await page.locator("#wb-path").fill("lf.txt");
      await page.locator("#wb-load").click();
      await page.waitForFunction(()=>document.querySelector("#wb-status")?.textContent.includes("Workbench connected"),null,{timeout:15000});
      const frame=page.frameLocator("#wb-frame");
      const edit=async(text)=>{
        const cm=frame.locator("#editorMount .CodeMirror");
        await cm.waitFor();
        await cm.click();
        await page.keyboard.press("Control+A");
        // insertText avoids CodeMirror's keyboard auto-indent altering fixture
        // content; Ctrl+A still performs an actual editor selection.
        await page.keyboard.insertText(text);
        await page.waitForTimeout(100);
      };
      const clickOpen=async()=>{await page.locator("#wb-open").click();await frame.locator("#editorMount .CodeMirror").waitFor()};
      const save=async()=>{await page.locator("#wb-save").click();await page.waitForFunction(()=>{const s=document.querySelector("#wb-status")?.textContent||"";return s.startsWith("Saved ")||s.includes("Save rejected")},null,{timeout:10000})};
      const engineResult={};
      // Open/edit/save/reopen each encoding case, preserving Notepad's own open/save behavior.
      for(const [name,edited] of [["lf.txt","edited LF\nsecond\n"],["crlf.txt","edited CRLF\nsecond\n"],["bom.txt","\uFEFFedited BOM\nsecond\n"]]){
        await page.locator("#wb-path").fill(name); await clickOpen();
        await frame.locator(".tab-item.active .tab-title").filter({hasText:name}).waitFor({timeout:7000});
        await edit(edited);
        if(name==="lf.txt") { await frame.locator("#editorMount .CodeMirror").click(); await page.keyboard.press("Control+S"); await page.waitForFunction(()=>document.querySelector("#wb-status")?.textContent.startsWith("Saved "),null,{timeout:10000}); }
        else await save();
        await page.waitForFunction(async n=>true,name);
        const actual=await readFile(path.join(ws,name));
        // Pinned Notepad's default export policy is CRLF (lineEnding starts
        // at CRLF in the pinned source), including files initially detected LF.
        const expected=Buffer.from(edited.replace(/\r?\n/g,"\r\n"),"utf8");
        if(!actual.equals(expected)) throw Error(`${engineName} ${name} save bytes mismatch expected=${expected.toString("hex")} actual=${actual.toString("hex")}`);
        await page.locator("#wb-path").fill(name); await clickOpen();
        await frame.locator(".tab-item.active .tab-title").filter({hasText:name}).waitFor({timeout:7000});
        const tabName=await frame.locator(".tab-item.active .tab-title").textContent();
        await page.waitForFunction(n=>{const s=document.querySelector("#wb-dirty")?.textContent||"";return s.includes(`Active tab "${n}"`)&&s.includes("— clean")},name,{timeout:6000});
        const appMetadata=await page.locator("#wb-dirty").textContent();
        engineResult[name]={tabName,bytes:actual.length,sha256:sha(actual),reopened:true,format:path.extname(name).slice(1),appMetadata};
      }
      // Save As targets the suite path currently entered in chrome.
      try {
        await page.locator("#wb-path").fill("lf.txt"); await clickOpen(); await edit("save as payload\n");
        await page.locator("#wb-path").fill("save-as.txt"); await page.locator("#wb-save-as").click();
        await page.waitForFunction(()=>document.querySelector("#wb-status")?.textContent.includes("Saved save-as.txt"),null,{timeout:6000});
        const asBytes=await readFile(path.join(ws,"save-as.txt"));
        if(!asBytes.equals(Buffer.from("save as payload\r\n"))) throw Error(`Save As bytes mismatch expected=${Buffer.from("save as payload\r\n").toString("hex")} actual=${asBytes.toString("hex")}`);
        engineResult.saveAs={path:"save-as.txt",sha256:sha(asBytes),status:"pass"};
      } catch(error) {
        engineResult.saveAs={status:"fail",reason:String(error.stack||error).slice(0,700),shellStatus:await page.locator("#wb-status").textContent().catch(()=>null)};
      }
      // New existing target must conflict without changing original bytes.
      await page.locator("#wb-path").fill("existing.txt"); await page.locator("#wb-new").click(); await edit("must not overwrite\n"); await save();
      const conflict=await page.locator("#wb-status").textContent();
      if(!conflict.includes("conflict")) throw Error(`${engineName} create-only existing target did not report conflict: ${conflict}`);
      if(!(await readFile(path.join(ws,"existing.txt"))).equals(fixtures["existing.txt"])) throw Error(`${engineName} conflict modified existing bytes`);
      engineResult.conflict={status:conflict,unchanged:true};
      await page.locator("#wb-path").fill("fresh.txt"); await page.locator("#wb-new").click(); await edit("fresh content\n"); await save();
      if(!(await readFile(path.join(ws,"fresh.txt"))).equals(Buffer.from("fresh content\r\n"))) throw Error(`${engineName} create-only fresh path did not persist`);
      engineResult.createOnly={path:"fresh.txt",persisted:true};

      // Cross-origin authority: valid token must not authorize a peer-origin API request.
      const session=await page.evaluate(()=>fetch("/session.json").then(r=>r.json()));
      const denial=await page.frames().find(f=>f.url().startsWith(peerOrigin)).evaluate(async ({suiteOrigin,token})=>{
        try { const r=await fetch(`${suiteOrigin}/api/v1/read`,{method:"POST",headers:{"Content-Type":"application/json","X-Studio-Session":token},body:JSON.stringify({schemaVersion:1,kind:"workspace",status:"approved",workspaceId:"local-workspace",relativePath:"lf.txt"})}); return {status:r.status,body:await r.text()}; } catch(e) { return {error:String(e)}; }
      },{suiteOrigin,token:session.sessionToken});
      if(!denial.error && denial.status<400) throw Error(`${engineName} peer-origin API call succeeded: ${JSON.stringify(denial)}`);
      // Wrong-origin handshake source/origin cannot change suite state.
      const before=await page.locator("#wb-status").textContent();
      const foreign=await page.evaluate(({url})=>new Promise(resolve=>{
        const iframe=document.createElement("iframe");iframe.src=url;iframe.onload=()=>resolve(iframe);document.body.appendChild(iframe);
      }),{url:`${peerOrigin}/notepad.html`});
      const foreignFrame=page.frames().find(f=>f.url().startsWith(`${peerOrigin}/notepad.html`));
      await foreignFrame.evaluate(()=>parent.postMessage({channel:"unified-studio-notepad-workbench-v1",type:"studio:hello"},"*"));
      await delay(150);
      const after=await page.locator("#wb-status").textContent();
      if(before!==after) throw Error(`${engineName} foreign message changed suite workbench state`);
      if(peerRequests.some(r=>JSON.stringify(r.headers).includes(session.sessionToken))) throw Error(`${engineName} session token leaked in peer request`);
      engineResult.origin={peerApiDenied:denial.error?"CORS/network denial":denial.status,foreignMessageIgnored:before===after,peerRequestCount:peerRequests.length,tokenLeaked:false};

      // Standalone parity: use the pinned page's hidden input seam and inspect its app metadata.
      const standalone=await browser.newPage(); standalone.setDefaultTimeout(7000);
      await standalone.goto(`${peerOrigin}/notepad.html`,{waitUntil:"domcontentloaded"});
      const parity=fixtures["parity.txt"];
      await standalone.locator("#fileInput").evaluate((input,b64)=>{
        const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
        const dt=new DataTransfer();dt.items.add(new File([bytes],"parity.txt",{type:"text/plain"}));input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));
      },parity.toString("base64"));
      await standalone.locator("#editorMount .CodeMirror").waitFor({timeout:10000});
      await page.locator("#wb-path").fill("parity.txt"); await clickOpen();
      await frame.locator(".tab-item.active .tab-title").filter({hasText:"parity.txt"}).waitFor({timeout:7000});
      const workTab=await frame.locator(".tab-item.active .tab-title").textContent().catch(()=>null);
      const standaloneTab=await standalone.locator(".tab-item.active .tab-title").textContent().catch(()=>null);
      const content=loc=>loc.evaluate(el=>Array.from(el.querySelectorAll(".CodeMirror-line")).map(n=>n.textContent.replace(/\u00a0/g," ")).join("\n").trim());
      const workText=await content(frame.locator("#editorMount .CodeMirror"));
      const standText=await content(standalone.locator("#editorMount .CodeMirror"));
      if(workText!==standText||workTab!==standaloneTab) throw Error(`${engineName} parity mismatch: ${JSON.stringify({workTab,standaloneTab,workText,standText})}`);
      // Compare service persistence against the pinned app's own save policy,
      // captured via an in-page synthetic File System Access handle.
      const parityEdited="parity edited\n";
      await standalone.locator("#editorMount .CodeMirror").click();
      await standalone.keyboard.press("Control+A");
      await standalone.keyboard.insertText(parityEdited);
      const downloadEvent=standalone.waitForEvent("download",{timeout:7000});
      await standalone.locator("#btnSaveFile").click();
      const download=await downloadEvent;
      const downloadPath=await download.path();
      if(!downloadPath) throw Error(`${engineName} standalone save did not produce a file`);
      const standaloneBytes=await readFile(downloadPath);
      const standaloneDigest=sha(standaloneBytes);
      await page.locator("#wb-path").fill("parity.txt"); await clickOpen(); await edit(parityEdited); await save();
      const workbenchBytes=await readFile(path.join(ws,"parity.txt"));
      if(!workbenchBytes.equals(standaloneBytes)) throw Error(`${engineName} save normalization differs: workbench=${workbenchBytes.toString("hex")} standalone=${standaloneBytes.toString("hex")}`);
      engineResult.parity={tabName:workTab,contentEqual:true,format:"txt",standaloneSaveSha256:standaloneDigest,workbenchSaveSha256:sha(workbenchBytes),status:"pass"};
      await standalone.close();

      // Adapter failure fallback in a fresh shell page: block adapter URL before frame attach.
      const fallback=await browser.newPage(); fallback.setDefaultTimeout(7000);
      await fallback.route("**/studio-workbench-adapter.js",route=>route.abort());
      await fallback.goto(suiteOrigin,{waitUntil:"domcontentloaded"});
      await fallback.locator("#wb-path").fill("lf.txt"); await fallback.locator("#wb-load").click();
      await fallback.frameLocator("#wb-frame").locator("#editorMount .CodeMirror").waitFor();
      const fbFrame=fallback.frameLocator("#wb-frame");
      await fbFrame.locator("#editorMount .CodeMirror").click(); await fallback.keyboard.type("editable fallback");
      // shell timeout is bounded by the product's 12s handshake timeout
      await fallback.waitForFunction(()=>document.querySelector("#wb-status")?.textContent.includes("handshake timed out"),null,{timeout:14000});
      const fallbackStatus=await fallback.locator("#wb-status").textContent();
      if(!fallbackStatus.includes("standalone")) throw Error(`${engineName} fallback did not direct user to standalone: ${fallbackStatus}`);
      const standaloneLink=await fallback.locator("#wb-standalone").getAttribute("href");
      const standFallback=await browser.newPage(); await standFallback.goto(standaloneLink,{waitUntil:"domcontentloaded"});
      await standFallback.locator("#fileInput").waitFor({state:"attached"});
      engineResult.fallback={handshakeReported:true,editableFrame:true,standaloneAvailable:true,noSaveClaim:!fallbackStatus.includes("Saved ")};
      await Promise.all([fallback.close(),standFallback.close(),page.close()]);
      await browser.close();
      return engineResult;
    } finally {
      if(browser) await Promise.race([browser.close().catch(()=>undefined),delay(5000)]);
      try { child.stdin.end(); } catch {}
      const stop=await Promise.race([exited,delay(6000).then(()=>null)]);
      if(!stop) { child.kill(); await Promise.race([exited,delay(2000)]); }
      lines.close();
    }
  }
  try {
    for(const [name,engine] of [["chromium",chromium],["firefox",firefox]]) {
      try { const detail=await run(name,engine); engines[name]={status:"pass",detail}; }
      catch(e) { engines[name]={status:"fail",reason:String(e.stack||e).slice(0,1100)}; }
    }
  } finally { await rm(base,{recursive:true,force:true}); }
  return engines;
}

let browsers;
try { browsers=await browserBattery(); }
catch(e) { browsers={setup:{status:"blocked",reason:String(e.message)}}; }
const browserStatus=engine=>browsers?.[engine]?.status;
for(const [name,req,field] of [
  ["MG4-BRW-01 open/save/reopen UTF-8 LF, CRLF, BOM, Save As, create-only conflict","US-004","brw01"],
  ["MG4-BRW-02 standalone/workbench editor and byte parity","US-004","brw02"],
  ["MG4-ORIGIN-01 session denial, foreign postMessage, token non-disclosure on live traffic","US-001","origin"],
  ["MG4-FALLBACK-01 blocked adapter handshake preserves editable document and standalone fallback","US-004","fallback"],
]) {
  if(!o.browser) add(name,req,"unrun",{reason:"CLI omitted --browser."});
  else {
    const detail=Object.fromEntries(["chromium","firefox"].map(e=>{
      const result=browsers?.[e];
      if(!result || result.status!=="pass") return [e,{status:result?.status??"blocked",reason:result?.reason??browsers?.setup?.reason??"engine did not run"}];
      const d=result.detail;
      if(field==="brw01") {
        const ok=Boolean(d["lf.txt"]&&d["crlf.txt"]&&d["bom.txt"]&&d.conflict?.unchanged&&d.createOnly?.persisted&&d.saveAs?.status==="pass");
        return [e,{status:ok?"pass":"fail",detail:{fixtures:{lf:d["lf.txt"],crlf:d["crlf.txt"],bom:d["bom.txt"]},saveAs:d.saveAs,conflict:d.conflict,createOnly:d.createOnly}}];
      }
      const key=field==="brw02"?"parity":field==="origin"?"origin":"fallback";
      return [e,{status:d[key]?"pass":"fail",detail:d[key]??"sub-check not reached"}];
    }));
    const statuses=Object.values(detail).map(x=>x.status);
    add(name,req,statuses.includes("fail")?"fail":statuses.every(s=>s==="pass")?"pass":"blocked",detail);
  }
}

await check("MG4-REG-01 MG3 regression battery","US-008",async()=>{
  if(!o.browser) throw Error("required regression command requires --browser");
  const cleanRoot=path.join(out,"mg3-clean-candidate");
  await cp(root,cleanRoot,{recursive:true,filter:(src)=>!src.split(path.sep).includes(".git")&&!src.split(path.sep).includes("node_modules")});
  const gitRun=(args)=>execFileSync("git",args,{cwd:cleanRoot,stdio:"pipe"});
  gitRun(["init","-q"]);
  gitRun(["add","-A"]);
  gitRun(["-c","user.name=MG4 verifier","-c","user.email=mg4-verifier@example.invalid","commit","-qm","content-identical MG3 verification snapshot"]);
  const args=[path.join(cleanRoot,"scripts/check-mg3.mjs"),out, "--peer-root",peerRoot,"--browser"];
  if(o["playwright-module"]) args.push("--playwright-module",path.resolve(o["playwright-module"]));
  const r=spawnSync(process.execPath,args,{cwd:cleanRoot,encoding:"utf8",timeout:300000});
  const reportPath=path.join(out,"mg3-report.json");
  let old; try { old=JSON.parse(await readFile(reportPath,"utf8")); } catch { throw Error(`MG3 report unavailable (exit ${r.status}): ${(r.stderr||r.stdout||"").slice(-500)}`); }
  const counts=Object.fromEntries(["pass","info","unrun","fail","blocked"].map(s=>[s,old.checks.filter(c=>c.status===s).length]));
  const integrity=old.checks.find(c=>c.name.includes("worktree remained unmodified"));
  const behavior=old.checks.filter(c=>!c.name.includes("worktree remained unmodified"));
  const behaviorCounts=Object.fromEntries(["pass","info","unrun","fail","blocked"].map(s=>[s,behavior.filter(c=>c.status===s).length]));
  if(r.status!==0||counts.pass!==57||counts.info!==5||counts.unrun!==3||counts.fail!==0||counts.blocked!==0||integrity?.status!=="pass")
    throw Error(`unexpected MG3 clean-copy status counts ${JSON.stringify(counts)} (runner exit ${r.status})`);
  const bytes=await readFile(reportPath);
  return {counts,cleanContentIdenticalCopy:cleanRoot,integrityStatus:integrity?.status,reportSha256:sha(bytes),runnerExit:r.status};
});

const browserEnginesPassed = Boolean(o.browser && browsers?.chromium?.status==="pass" && browsers?.firefox?.status==="pass");
const onWindows = process.platform==="win32";
const onWsl2 = process.platform==="linux" && /microsoft/i.test(osRelease());
const notRunHost = "not run on this host";
const notRunBrowser = "browser battery not run (--browser not supplied)";
add("MG4-PLAT-01 Windows / WSL2 browser matrix","US-008",
  onWindows ? (browserEnginesPassed?"pass":o.browser?"fail":"unrun")
    : "unrun",
  onWindows ? (browserEnginesPassed?{host:"Windows",browserRowsExecuted:true}:{reason:o.browser?"Windows browser rows did not all pass.":notRunBrowser})
    : {reason:notRunHost,host:process.platform});
add("MG4-PLAT-02 WSL2 Chromium and Firefox","US-008",
  onWsl2 ? (browserEnginesPassed?"pass":o.browser?"fail":"unrun")
    : "unrun",
  onWsl2 ? (browserEnginesPassed?{host:"WSL2",kernelRelease:osRelease(),browserRowsExecuted:true}:{reason:o.browser?"WSL2 browser rows did not all pass.":notRunBrowser,kernelRelease:osRelease()})
    : {reason:notRunHost,host:process.platform,kernelRelease:osRelease()});
await mkdir(out,{recursive:true});
report.summary=Object.fromEntries(["pass","info","fail","blocked","unrun"].map(s=>[s,report.checks.filter(c=>c.status===s).length]));
report.statusVector=report.checks.map(c=>`${c.seq}:${c.status}`);
const reportPath=path.join(out,"mg4-report.json");
await writeFile(reportPath,JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify({reportPath,sha256:sha(await readFile(reportPath)),summary:report.summary,statusVector:report.statusVector}));
if(report.summary.fail||report.summary.blocked) process.exitCode=1;
