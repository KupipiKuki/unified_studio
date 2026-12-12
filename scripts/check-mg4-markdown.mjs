#!/usr/bin/env node
// Independent MG4 Markdown verification. All generated evidence belongs in the
// caller-supplied directory; browser rows are never inferred from source scans.
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { cp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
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
  console.error("Usage: node scripts/check-mg4-markdown.mjs <absolute-external-evidence-dir> --peer-root <absolute-dir> [--expect-head <sha>] [--browser] [--playwright-module <path>]");
  process.exit(2);
}
const peerRoot = path.resolve(opt["peer-root"]);
const sha = b => createHash("sha256").update(b).digest("hex");
const gitBlob = b => createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex");
const git = (args, cwd=root) => execFileSync("git", args, { cwd, encoding:"utf8" }).trim();
const report = { kind:"MG4 Markdown independent verification battery",
  candidate:{root,head:git(["rev-parse","HEAD"]),tree:git(["rev-parse","HEAD^{tree}"])},
  requirements:["US-001","US-002","US-004","US-008"],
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
  catch(e) { row(id,name,req,"fail",{reason:String(e.stack||e).slice(0,1400)}); }
}
const file = p => readFile(path.join(root,p));
let pin, manifest, derived;

await run("MGM-ID-01","Frozen identity, clean start, scope/API route boundary","US-001, US-008",async()=>{
  const problems=[];
  if(opt["expect-head"]&&report.candidate.head!==opt["expect-head"]) problems.push(`expected HEAD ${opt["expect-head"]}, observed ${report.candidate.head}`);
  const dirty=git(["status","--porcelain"]).split(/\r?\n/).filter(Boolean);
  if(dirty.length) problems.push(`worktree is not clean at verifier start: ${JSON.stringify(dirty)}`);
  const tracked=git(["ls-files","--error-unmatch","scripts/check-mg4-markdown.mjs"]);
  if(tracked!=="scripts/check-mg4-markdown.mjs") problems.push(`battery file is not tracked: ${tracked}`);
  const main=(await file("launcher/main.ts")).toString();
  const routes=[...main.matchAll(/["'](\/api\/v1\/[^"']+)["']/g)].map(x=>x[1]);
  if(!routes.includes("/api/v1/read")||!routes.includes("/api/v1/save")||routes.some(x=>!["/api/v1/read","/api/v1/save"].includes(x)))
    problems.push(`API route boundary mismatch: ${JSON.stringify([...new Set(routes)])}`);
  if(problems.length) throw Error(problems.join("; "));
  return {head:report.candidate.head,tree:report.candidate.tree,expectedHead:opt["expect-head"]||null,clean:true,trackedBattery:tracked,apiRoutes:[...new Set(routes)]};
});

await run("MGM-PIN-01","Pinned raw blob and launcher source binding","US-002",async()=>{
  pin=execFileSync("git",["-C",path.join(peerRoot,"markdown_studio"),"show","cc35dcf872af4d696f65c2b342e33a9cd6dedd4f:scripts/markdown-studio.html"]);
  if(gitBlob(pin)!=="567402aac4d087dd1695309fd2a561c8d033de9d"||pin.length!==237594) throw Error(`pinned blob mismatch: ${gitBlob(pin)} ${pin.length}`);
  manifest=JSON.parse((await file("adapters/markdown/workbench-derivation.json")).toString());
  if(manifest.sourceBlob!==gitBlob(pin)||manifest.sourceBytes!==pin.length) throw Error("manifest source binding mismatch");
  return {blob:gitBlob(pin),bytes:pin.length,sha256:sha(pin),manifestSourceBound:true};
});

await run("MGM-DERIVE-01","Independent anchor derivation, exact digest/length, undo line, CSP and served bytes","US-002",async()=>{
  if(!pin||!manifest) throw Error("pin prerequisites did not pass");
  const marker=Buffer.from("Core Application Logic"), at=pin.indexOf(marker);
  const close=pin.indexOf(Buffer.from("-->"),at), script=pin.indexOf(Buffer.from("<script>"),close);
  if(at<0||close<0||script!==manifest.insertIndex) throw Error(`independent Core Application Logic anchor/index mismatch (found ${script})`);
  const line=Buffer.from(manifest.insertedLine+"\n");
  derived=Buffer.concat([pin.subarray(0,manifest.insertIndex),line,pin.subarray(manifest.insertIndex)]);
  const adapter=await file("adapters/markdown/markdown-workbench-adapter.js");
  if(manifest.insertIndex!==79444||sha(derived)!=="ae57f51860cfd52ffb29b277be0f1e97551795f0849b6a71471d88fb917c059c"||derived.length!==237649||
    sha(derived)!==manifest.derivedSha256||derived.length!==manifest.derivedBytes||sha(adapter)!=="9f178b00a4ec2c4951d97a1fa91785835773321ce80e55eaace66f1f17249783"||sha(adapter)!==manifest.adapterSha256)
    throw Error("independent derived/adapter manifest check failed");
  if(!Buffer.concat([derived.subarray(0,manifest.insertIndex),derived.subarray(manifest.insertIndex+line.length)]).equals(pin)) throw Error("removing inserted line does not restore pin");
  const html=derived.toString("utf8");
  if(/http-equiv\s*=\s*["']Content-Security-Policy/i.test(pin.toString("utf8"))||!html.includes(manifest.insertedLine)) throw Error("pinned page CSP meta or derived adapter line unexpected");
  return {insertIndex:manifest.insertIndex,insertedBytes:line.length,derivedBytes:derived.length,derivedSha256:sha(derived),adapterSha256:sha(adapter),undoRestoresPin:true,servedBytes:"live check in MGM-BRW-01"};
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
    const scratch=await import("node:fs/promises");
    const base=await scratch.mkdtemp(path.join(tmpdir(),"mg4-md-"));
    const ws=path.join(base,"workspace"); await mkdir(ws,{recursive:true});
    const fixtures={
      "lf.md":Buffer.from("alpha\nbeta\n"),
      "crlf.md":Buffer.from("alpha\r\nbeta\r\n"),
      "bom.md":Buffer.from([0xef,0xbb,0xbf,...Buffer.from("bom\n")]),
      "existing.md":Buffer.from("protected\n"),
      "parity.md":Buffer.from("parity\n"),
    };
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
      // The browser engines share the same launcher workspace. Restore the
      // byte fixtures between engines so Chromium's parity/save outputs cannot
      // become Firefox's input (each engine still receives a fresh browser
      // context and a real launcher session).
      const fs=await import("node:fs/promises");
      for(const entry of await fs.readdir(ws)) await rm(path.join(ws,entry),{recursive:true,force:true});
      for(const [name,bytes] of Object.entries(fixtures)) await writeFile(path.join(ws,name),bytes);
      browser=await engine.launch({headless:true});
      const context=await browser.newContext({acceptDownloads:true,serviceWorkers:"block"}); const page=await context.newPage();
      page.setDefaultTimeout(20000); page.setDefaultNavigationTimeout(30000);
      const downloads=[]; page.on("download",async d=>{const p=await d.path().catch(()=>null); downloads.push(p?await readFile(p):null)});
      const reqs=[]; page.on("request",r=>{if(r.url().startsWith(app.peerOrigin))reqs.push(r.headers())});
      await page.goto(app.origin,{waitUntil:"domcontentloaded"});
      const initialPin=await page.request.get(app.peerOrigin+"/markdown.html").then(r=>r.body());
      const served=await page.request.get(app.peerOrigin+"/markdown-workbench.html").then(r=>r.body());
      if(!initialPin.equals(pin)||!served.equals(derived)) throw Error(`${ename} launcher served bytes differ from independently computed files`);
      const attached=async()=>{
        await page.locator("#md-load").click();
        await page.waitForFunction(()=>document.querySelector("#md-status")?.textContent.includes("Workbench connected"),null,{timeout:25000});
      };
      const frame=()=>page.frameLocator("#md-frame");
      const activeTab=()=>frame().locator("#tabbar .tab.active");
      const tabName=async()=>activeTab().locator(".tab-title").textContent();
      const tabDirty=async()=>activeTab().evaluate(e=>e.classList.contains("dirty"));
      const open=async name=>{
        await page.locator("#md-path").fill(name);
        await page.locator("#md-open").click();
        await frame().locator("#editor").waitFor();
        await page.waitForFunction(n=>document.querySelector("#md-dirty")?.textContent.includes(`"${n}"`),name,{timeout:15000});
        await page.waitForFunction(n=>document.querySelector("#md-dirty")?.textContent.includes(`"${n}"`),name,{timeout:15000});
      };
      const save=async()=>{
        const before=await page.locator("#md-status").textContent();
        await page.locator("#md-save").click();
        await page.waitForFunction(previous=>{const s=document.querySelector("#md-status")?.textContent||"";return s!==previous&&/^(Saved |Save rejected )/.test(s);},before,{timeout:60000});
      };
      const edit=async value=>{await frame().locator("#editor").fill(value);await page.waitForTimeout(250);};
      const waitEditorContent=async expected=>{
        const editor=frame().locator("#editor");
        const end=Date.now()+15000;
        while(Date.now()<end) {
          if(await editor.inputValue()===expected) return;
          await delay(100);
        }
        throw Error(`${ename}: editor content did not converge to expected ${JSON.stringify(expected)}; observed ${JSON.stringify(await editor.inputValue())}`);
      };
      await attached();
      const workHeaders=await page.request.get(app.peerOrigin+"/markdown-workbench.html").then(r=>r.headers());
      if(!String(workHeaders["content-security-policy"]||"").includes(`frame-ancestors ${app.origin}`)) throw Error(`${ename}: derived page frame-ancestors header missing: ${workHeaders["content-security-policy"]}`);
      if((await page.request.get(app.peerOrigin+"/markdown.html")).headers()["content-security-policy"]) throw Error(`${ename}: standalone pin unexpectedly has CSP`);
      const outcomes={servedPin:true,servedDerived:true,frameAncestors:true};
      results.engines[ename]=outcomes;
      for(const [name,edited,expected,mode] of [
        ["lf.md","edited LF\nsecond\n",Buffer.from("edited LF\nsecond\n"),"edited"],
        ["crlf.md",null,fixtures["crlf.md"],"untouched"],
        ["bom.md",null,Buffer.from("bom\n"),"bom"],
      ]) {
        await open(name);
        if(mode==="bom") {
          const displayed=await frame().locator("#editor").inputValue();
          if(displayed.startsWith("\uFEFF")) throw Error(`${ename}: pinned file.text() did not strip BOM on open`);
          outcomes.bomOpenStripsBOM=true;
        }
        if(edited!==null) await edit(edited);
        await save();
        const actual=await readFile(path.join(ws,name));
        if(!actual.equals(expected)) throw Error(`${ename} ${name} bytes expected ${expected.toString("hex")} observed ${actual.toString("hex")}`);
        outcomes[name]={sha256:sha(actual),bytes:actual.length,opened:true,saved:true};
        await open(name);
        const reopened=await frame().locator("#editor").inputValue();
        if(mode==="untouched"&&reopened!=="alpha\nbeta\n") throw Error(`${ename}: CRLF reopen content mismatch ${JSON.stringify(reopened)}`);
      }
      await open("lf.md"); const sourceBefore=await readFile(path.join(ws,"lf.md"));
      await edit("save as payload\n");
      await page.locator("#md-path").fill("save-as.md"); await page.locator("#md-save-as").click();
      await page.waitForFunction(()=>document.querySelector("#md-status")?.textContent.includes("Saved save-as.md"),null,{timeout:30000});
      if(!(await readFile(path.join(ws,"lf.md"))).equals(sourceBefore)) throw Error(`${ename}: Save As changed source`);
      if(!(await readFile(path.join(ws,"save-as.md"))).equals(Buffer.from("save as payload\n"))) throw Error(`${ename}: Save As bytes mismatch`);
      if(await tabName()!=="save-as.md") throw Error(`${ename}: Save As did not rebind tab (${await tabName()})`);
      outcomes.saveAs={sourceUnchanged:true,tabRebound:true,sha256:sha(await readFile(path.join(ws,"save-as.md")))};
      await page.locator("#md-path").fill("fresh.md"); await page.locator("#md-new").click();
      await frame().locator("#tabbar .tab.active .tab-title").filter({hasText:"fresh.md"}).waitFor({timeout:15000});
      await edit("new content\n"); await save();
      const freshActual=await readFile(path.join(ws,"fresh.md")),freshExpected=Buffer.from("new content\n");
      if(!freshActual.equals(freshExpected)) throw Error(`${ename}: create-only new file bytes mismatch expected=${freshExpected.toString("hex")} observed=${freshActual.toString("hex")} editor=${JSON.stringify(await frame().locator("#editor").inputValue())} status=${await page.locator("#md-status").textContent()}`);
      outcomes.createOnlyNew=true;
      const beforeDownloads=downloads.length;
      await page.locator("#md-path").fill("existing.md"); await page.locator("#md-new").click();
      await frame().locator("#tabbar .tab.active .tab-title").filter({hasText:"existing.md"}).waitFor({timeout:15000});
      await edit("overwrite denied\n"); await save();
      const conflictStatus=await page.locator("#md-status").textContent();
      if(!conflictStatus.includes("conflict")||!await tabDirty()) throw Error(`${ename}: conflict did not preserve dirty tab/status: ${conflictStatus}`);
      if(!(await readFile(path.join(ws,"existing.md"))).equals(fixtures["existing.md"])) throw Error(`${ename}: existing bytes changed on conflict`);
      await page.waitForTimeout(400);
      if(downloads.length!==beforeDownloads) throw Error(`${ename}: conflict triggered download`);
      outcomes.createOnlyConflict={dirty:true,serviceStatus:conflictStatus,existingUnchanged:true,zeroDownloads:true};
      outcomes.brw={fixtures:Object.fromEntries(Object.entries(outcomes).filter(([k])=>["lf.md","crlf.md","bom.md","saveAs","createOnlyNew","createOnlyConflict","bomOpenStripsBOM"].includes(k))),servedPin:true,servedDerived:true};

      // Denial through the real service request cap. Keep this last: the pinned
      // textarea can hold the payload, while no download may mask the rejection.
      activeStage="denial";
      await open("lf.md"); await edit("x".repeat(2*1024*1024));
      const dlBefore=downloads.length; await save();
      const denied=await page.locator("#md-status").textContent();
      if(!denied.startsWith("Save rejected ")||!denied.includes("invalid-contract: Request exceeds the size limit.")||!await tabDirty()) throw Error(`${ename}: denial honesty expected dirty + exact request-cap message, observed ${denied}`);
      if(denied.startsWith("Saved ")) throw Error(`${ename}: denied save claimed success`);
      await page.waitForTimeout(500);
      if(downloads.length!==dlBefore) throw Error(`${ename}: denied save triggered download`);
      await edit("valid after denial\n"); await save();
      if(!(await readFile(path.join(ws,"lf.md"))).equals(Buffer.from("valid after denial\n"))) throw Error(`${ename}: valid save after denial failed`);
      outcomes.denial={dirty:true,message:denied,zeroDownloads:true,subsequentSave:true};

      // Load/edit/save the suite copy first, then load the same original bytes
      // through the standalone page's native input fallback. Separate browser
      // contexts keep the pinned app's localStorage restoration from coupling
      // the two observations.
      activeStage="parity";
      await open("parity.md"); await waitEditorContent("parity\n");
      const workName=await tabName(),workInitial=await frame().locator("#editor").inputValue();
      await edit("parity edited\n"); const workDirty=await tabDirty(); await save();
      const workBytes=await readFile(path.join(ws,"parity.md"));
      const standaloneContext=await browser.newContext({acceptDownloads:true,serviceWorkers:"block"});
      const standalone=await standaloneContext.newPage(); standalone.setDefaultTimeout(20000);
      await standalone.goto(`${app.peerOrigin}/markdown.html`,{waitUntil:"load",timeout:60000});
      await standalone.locator("#fileInput").setInputFiles({name:"parity.md",mimeType:"text/markdown",buffer:fixtures["parity.md"]});
      await standalone.locator("#editor").waitFor();
      const standName=await standalone.locator("#tabbar .tab.active .tab-title").textContent();
      const standInitial=await standalone.locator("#editor").inputValue();
      await standalone.locator("#editor").fill("parity edited\n");
      await standalone.waitForFunction(()=>document.querySelector("#tabbar .tab.active")?.classList.contains("dirty"));
      const standaloneDirty=await standalone.locator("#tabbar .tab.active").evaluate(e=>e.classList.contains("dirty"));
      const downloadWait=standalone.waitForEvent("download",{timeout:30000}).catch(error=>({downloadError:error}));
      await standalone.locator("#btnExportMenu").click();
      await standalone.locator("#btnSaveMd").click();
      const dl=await downloadWait;
      if(dl.downloadError) throw dl.downloadError;
      const dlPath=await dl.path(); const standaloneBytes=await readFile(dlPath);
      if(standName!==workName||standInitial!==workInitial||!standaloneDirty||!workDirty||!standaloneBytes.equals(workBytes))
        throw Error(`${ename}: parity mismatch ${JSON.stringify({standName,workName,standInitial,workInitial,standaloneDirty,workDirty,standaloneSha:sha(standaloneBytes),workSha:sha(workBytes)})}`);
      outcomes.parity={tabName:workName,content:workInitial,dirtyTransitionEqual:standaloneDirty===workDirty,standaloneSha256:sha(standaloneBytes),workbenchSha256:sha(workBytes)};
      await standaloneContext.close();

      // Origin confinement, with the actual suite token deliberately supplied
      // to peer-origin requests to prove origin checks, not token secrecy alone.
      activeStage="origin";
      const session=await page.evaluate(()=>fetch("/session.json").then(r=>r.json()));
      const peerFrame=page.frames().find(f=>f.url().startsWith(app.peerOrigin+"/markdown-workbench.html"));
      if(!peerFrame) throw Error(`${ename}: peer frame not found`);
      const apiAttempts=await peerFrame.evaluate(async({suite,token})=>{
        const base={schemaVersion:1,kind:"workspace",status:"approved",workspaceId:"local-workspace",relativePath:"lf.md"};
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
      if(reqs.some(h=>JSON.stringify(h).includes(session.sessionToken))) throw Error(`${ename}: token leaked in peer request headers`);
      const peerRoutes=await page.request.get(app.peerOrigin+"/session.json").then(r=>r.status());
      if(peerRoutes<400) throw Error(`${ename}: peer origin exposes session endpoint (${peerRoutes})`);
      const peerApiRoutes={};
      for(const route of ["/api/v1/read","/api/v1/save"]) {
        const r=await page.request.post(app.peerOrigin+route,{headers:{"X-Studio-Session":session.sessionToken,"Content-Type":"application/json"},data:"{}"});
        peerApiRoutes[route]=r.status();
        if(r.status()<400) throw Error(`${ename}: peer route ${route} unexpectedly exists (${r.status()})`);
      }
      const beforeForeign=await page.locator("#md-status").textContent();
      const foreignServer=createServer((_request,response)=>{
        response.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});
        response.end(`<script>parent.postMessage({channel:"unified-studio-markdown-workbench-v1",type:"studio:hello"},"*");parent.postMessage({channel:"unified-studio-markdown-workbench-v1",type:"studio:state",tabName:"forged",dirty:false},"*");</script>`);
      });
      await new Promise((resolve,reject)=>{foreignServer.once("error",reject);foreignServer.listen(0,"127.0.0.1",resolve);});
      const foreignAddress=foreignServer.address();
      const foreignUrl=`http://127.0.0.1:${foreignAddress.port}/foreign.html`;
      const foreignAttached=page.waitForEvent("frameattached");
      let foreignFrame,foreignOrigin;
      try {
        await page.evaluate(url=>{const i=document.createElement("iframe");i.id="foreign-peer-frame";i.src=url;document.body.appendChild(i);},foreignUrl);
        foreignFrame=await foreignAttached;
        await foreignFrame.waitForLoadState("load",{timeout:15000});
        foreignOrigin=await foreignFrame.evaluate(()=>location.origin);
        if(foreignOrigin===app.peerOrigin||foreignOrigin===app.origin) throw Error(`${ename}: foreign frame origin was not distinct (${foreignOrigin})`);
      } finally { await new Promise(resolve=>foreignServer.close(resolve)); }
      await page.waitForTimeout(250);
      if(await page.locator("#md-status").textContent()!==beforeForeign) throw Error(`${ename}: foreign postMessage changed suite status`);
      outcomes.origin={peerApiDenied:apiAttempts,peerApiRoutes,tokenLeaks,peerSessionStatus:peerRoutes,foreignOrigin,foreignMessageIgnored:true};

      // Isolated profile: block only the adapter and check timeout/fallback.
      activeStage="fallback";
      const fbCtx=await browser.newContext({acceptDownloads:true,serviceWorkers:"block"}); const fb=await fbCtx.newPage();
      await fb.route("**/markdown-workbench-adapter.js",r=>r.abort());
      await fb.goto(app.origin,{waitUntil:"domcontentloaded"}); await fb.locator("#md-load").click();
      await fb.waitForFunction(()=>document.querySelector("#md-status")?.textContent.includes("handshake timed out"),null,{timeout:20000});
      const fbStatus=await fb.locator("#md-status").textContent();
      const fbFrame=fb.frameLocator("#md-frame"); await fbFrame.locator("#editor").waitFor({timeout:60000});
      await fbFrame.locator("#editor").fill("editable after adapter failure");
      if(!(await fbFrame.locator("#editor").inputValue()).includes("editable after adapter failure")) throw Error(`${ename}: fallback frame not editable`);
      if(fbStatus.includes("Saved ")) throw Error(`${ename}: fallback falsely claimed success`);
      const standUrl=await fb.locator("#md-standalone").getAttribute("href");
      const fallbackStandalone=await fbCtx.newPage(); await fallbackStandalone.goto(standUrl,{waitUntil:"load",timeout:60000});
      await fallbackStandalone.locator("#editor").waitFor();
      outcomes.fallback={timeout:fbStatus,editable:true,noSuccessClaim:true,standaloneMounted:true};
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
  } catch(e) { live={status:"fail",reason:String(e.stack||e).slice(0,1800),failedStage:activeStage,failedEngine:activeEngine,results:allResults}; }
}

const browserRows=[
  ["MGM-BRW-01","Real launcher byte serving and LF/CRLF/BOM, reopen, Save As, create-only conflict","US-004","brw"],
  ["MGM-DENY-01","Rejected save stays dirty/no-download and subsequent valid save succeeds","US-004","denial"],
  ["MGM-PARITY-01","Pinned standalone/workbench content, dirty transition and bytes parity","US-004","parity"],
  ["MGM-ORIGIN-01","Peer API/session denial, foreign message rejection, token non-disclosure","US-001","origin"],
  ["MGM-FALLBACK-01","Blocked adapter timeout, editable frame and standalone rollback","US-002, US-004","fallback"],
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
    reason:values.length===0?"no browser engine produced a result":failedHere?live.reason:"required browser assertion not completed in both engines",
    completed:Object.fromEntries(values.filter(v=>v.detail).map(v=>[v.engine,v.detail]))});
}
await run("MGM-PKG-01","Build outside checkout and launch package with only suite assets","US-008",async()=>{
  if(!opt.browser) throw Error("package runtime check not run without --browser");
  const pkg=path.join(out,"package"); const r=spawnSync(process.execPath,[path.join(root,"scripts/package-mg3.mjs"),pkg],{encoding:"utf8",timeout:120000});
  if(r.status!==0) throw Error(`package build failed: ${(r.stderr||r.stdout).slice(-1000)}`);
  const entries=[]; async function walk(d){for(const e of await (await import("node:fs/promises")).readdir(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())await walk(p);else entries.push(path.relative(pkg,p))}}
  await walk(pkg);
  const normalized=entries.map(p=>p.replaceAll("\\","/"));
  if(!normalized.some(p=>p.includes("adapters/markdown/"))) throw Error("package omits Markdown adapter");
  if(normalized.some(p=>/markdown_studio|notebook_studio|https?:/.test(p))) throw Error("package includes peer/CDN content");
  const child=spawn(process.execPath,[path.join(pkg,"launcher/main.ts"),"--peer-root",peerRoot,"--close-on-stdin-end"],{cwd:pkg,stdio:["pipe","pipe","pipe"],windowsHide:true});
  const lines=createInterface({input:child.stdout}); let stderr="";
  child.stderr.on("data",b=>{if(stderr.length<5000)stderr+=b.toString()});
  const exited=new Promise(resolve=>child.once("close",(code,signal)=>resolve({code,signal})));
  try {
    const line=await Promise.race([new Promise((resolve,reject)=>{lines.once("line",resolve);child.once("error",reject)}),delay(30000).then(()=>{throw Error(`packaged launcher readiness timeout ${stderr}`)}),exited.then(x=>{throw Error(`packaged launcher exited ${JSON.stringify(x)} ${stderr}`)})]);
    const ready=JSON.parse(line), served={};
    for(const [route,expected] of [["/markdown.html",pin],["/markdown-workbench.html",derived],["/markdown-workbench-adapter.js",await file("adapters/markdown/markdown-workbench-adapter.js")]]) {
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
// snapshot; this preserves the frozen checkout and lets the historical verifier
// perform its own immutability check.
await run("MGM-REG-01","Accepted Notepad gate: 11 pass / 0 fail / 1 unrun; MG3 57/5/3/0","US-008",async()=>{
  if(!opt.browser) throw Error("regressions require --browser");
  const clean=path.join(out,"mg4-regression-candidate");
  await cp(root,clean,{recursive:true,filter:s=>!s.split(path.sep).includes(".git")&&!s.split(path.sep).includes("node_modules")});
  execFileSync("git",["init","-q"],{cwd:clean});execFileSync("git",["add","-A"],{cwd:clean});
  execFileSync("git",["-c","user.name=Verifier","-c","user.email=verifier@example.invalid","commit","-qm","frozen candidate snapshot"],{cwd:clean});
  const args=[path.join(clean,"scripts/check-mg4.mjs"),path.join(out,"reg-notepad"),"--peer-root",peerRoot,"--browser","--playwright-module",path.resolve(opt["playwright-module"])];
  const n=spawnSync(process.execPath,args,{cwd:clean,encoding:"utf8",timeout:600000});
  let nr;try{nr=JSON.parse(await readFile(path.join(out,"reg-notepad","mg4-report.json"),"utf8"))}catch{throw Error(`Notepad report missing exit=${n.status} ${(n.stderr||"").slice(-600)}`)}
  const counts=Object.fromEntries(["pass","fail","unrun"].map(s=>[s,nr.checks.filter(c=>c.status===s).length]));
  if(n.status!==0||counts.pass!==11||counts.fail!==0||counts.unrun!==1) throw Error(`Notepad counts unexpected ${JSON.stringify(counts)}`);
  const margs=[path.join(clean,"scripts/check-mg3.mjs"),path.join(out,"reg-mg3"),"--peer-root",peerRoot,"--browser","--playwright-module",path.resolve(opt["playwright-module"])];
  const m=spawnSync(process.execPath,margs,{cwd:clean,encoding:"utf8",timeout:600000});
  const mr=JSON.parse(await readFile(path.join(out,"reg-mg3","mg3-report.json"),"utf8"));
  const mc=Object.fromEntries(["pass","info","unrun","fail"].map(s=>[s,mr.checks.filter(c=>c.status===s).length]));
  if(m.status!==0||mc.pass!==57||mc.info!==5||mc.unrun!==3||mc.fail!==0) throw Error(`MG3 counts unexpected ${JSON.stringify(mc)}`);
  return {notepad:{counts,reportSha256:sha(await readFile(path.join(out,"reg-notepad","mg4-report.json")))},mg3:{counts:mc,reportSha256:sha(await readFile(path.join(out,"reg-mg3","mg3-report.json")))}};
});

const windows=process.platform==="win32",wsl=process.platform==="linux"&&/microsoft/i.test(release());
for(const [id,name,isHost,reciprocal] of [
  ["MGM-PLAT-01","Windows Chromium/Firefox host matrix",windows,false],
  ["MGM-PLAT-02","WSL2 Chromium/Firefox host matrix",wsl,true],
]) {
  const required=["MGM-BRW-01","MGM-DENY-01","MGM-PARITY-01","MGM-ORIGIN-01","MGM-FALLBACK-01","MGM-PKG-01"];
  const states=required.map(key=>report.checks.find(c=>c.id===key)?.status);
  const allPass=states.length===required.length&&states.every(s=>s==="pass")&&live.status==="pass";
  const status=!opt.browser||!isHost?"unrun":allPass?"pass":"fail";
  row(id,name,"US-008",status,status==="pass"?{host:reciprocal?"WSL2":"Windows",browsers:["Chromium","Firefox"],requiredRows:required}:
    {reason:!opt.browser?"browser battery not run (--browser omitted)":!isHost?"not run on this host":"required Markdown rows did not all execute and pass in both browsers",host:process.platform,requiredRows:Object.fromEntries(required.map((k,i)=>[k,states[i]]))});
}

await run("MGM-SELF-01","Frozen worktree stayed clean and verifier bytes match tracked commit","US-008",async()=>{
  const head=git(["rev-parse","HEAD"]),tree=git(["rev-parse","HEAD^{tree}"]);
  const problems=[];
  const dirty=git(["status","--porcelain"]).split(/\r?\n/).filter(Boolean);
  if(dirty.length) problems.push(`worktree is not clean before verifier finalization: ${JSON.stringify(dirty)}`);
  const tracked=git(["ls-files","--error-unmatch","scripts/check-mg4-markdown.mjs"]);
  if(tracked!=="scripts/check-mg4-markdown.mjs") problems.push(`battery file is not tracked: ${tracked}`);
  const working=await file("scripts/check-mg4-markdown.mjs");
  const committed=execFileSync("git",["show","HEAD:scripts/check-mg4-markdown.mjs"],{cwd:root});
  if(!working.equals(committed)) problems.push(`working verifier bytes differ from committed blob: workingSha256=${sha(working)} committedBlob=${gitBlob(committed)}`);
  const after=git(["status","--porcelain"]).split(/\r?\n/).filter(Boolean);
  if(after.length) problems.push(`worktree became dirty during verification: ${JSON.stringify(after)}`);
  if(problems.length) throw Error(JSON.stringify({problems,head,tree,trackedBattery:tracked,batterySha256:sha(working),committedBlob:gitBlob(committed),dirtyBefore:dirty,dirtyAfter:after}));
  return {head,tree,trackedBattery:tracked,batterySha256:sha(working),committedBlob:gitBlob(committed),cleanBeforeAndAfter:true};
});

report.statusVector=report.checks.map(c=>`${c.id}=${c.status}`).join("\n");
report.statusVectorSha256=sha(Buffer.from(report.statusVector));
report.summary=Object.fromEntries(["pass","fail","blocked","unrun","info"].map(s=>[s,report.checks.filter(c=>c.status===s).length]));
await mkdir(out,{recursive:true});
report.generatedAt=new Date().toISOString(); report.evidenceDir=out;
const reportPath=path.join(out,"mg4-markdown-report.json");
await writeFile(reportPath,JSON.stringify(report,null,2));
const reportHash=sha(await readFile(reportPath));
console.log(`MG4 Markdown verification ${JSON.stringify(report.summary)} exit=${report.checks.some(c=>["fail","blocked"].includes(c.status))?1:0}`);
console.log(`Evidence: ${reportPath}\nSHA-256: ${reportHash}\nStatus vector:\n${report.statusVector}`);
if(report.checks.some(c=>["fail","blocked"].includes(c.status))) process.exitCode=1;
