import http from 'node:http';
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { createReadStream, existsSync, lstatSync, readFileSync, writeFileSync, renameSync, unlinkSync,
  realpathSync, openSync, closeSync, fsyncSync, readSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shell = path.join(here, 'shell');
function arg(name) {
  const i = process.argv.indexOf(name);
  return i < 0 ? null : process.argv[i + 1] ?? null;
}
const requestedRoot = arg('--workspace'), peerOrigin = arg('--peer-origin');
if (!requestedRoot || !peerOrigin) { console.error('Usage: node prototypes/ag0/node/server.mjs --workspace <existing-scratch-dir> --peer-origin <loopback-url>'); process.exit(2); }
let peer;
try { peer = new URL(peerOrigin); } catch { throw new Error('Invalid --peer-origin'); }
if (!['127.0.0.1','localhost','[::1]'].includes(peer.hostname) || !['http:'].includes(peer.protocol) || peerOrigin !== peer.origin)
  throw new Error('--peer-origin must be an exact loopback HTTP origin');
const absoluteRoot = path.resolve(requestedRoot);
function samePath(a, b) {
  const left = path.normalize(a), right = path.normalize(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}
function assertRoot() {
  const parsed = path.parse(absoluteRoot);
  let current = parsed.root;
  for (const part of absoluteRoot.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const st = lstatSync(current);
    if (st.isSymbolicLink() || st.isBlockDevice() || st.isCharacterDevice()) throw new Error('Workspace path contains a link/reparse component');
  }
  const stat = lstatSync(absoluteRoot);
  if (!stat.isDirectory() || stat.isSymbolicLink() || !samePath(realpathSync(absoluteRoot), absoluteRoot))
    throw new Error('Workspace root changed or is not an ordinary directory');
}
assertRoot();
const root = absoluteRoot;
const token = randomBytes(32).toString('hex');
const stateName = '.ag0-transfers.json';
const maxBody = 128 * 1024;
const reservedIds = new Set(['__proto__', 'constructor', 'prototype']);
const server = http.createServer(async (req, res) => {
  try {
    const expectedHost = `127.0.0.1:${server.address()?.port}`;
    if (req.headers.host !== expectedHost) return send(res, 403, {error:'forbidden'});
    try { assertRoot(); } catch { return send(res,403,{error:'forbidden'}); }
    if (req.method === 'GET' && req.url === '/config.json') return send(res, 200, {version:1,mode:'node',peerOrigin,sessionToken:token});
    if (req.method === 'GET' && (req.url === '/' || req.url === '/app.js')) {
      const file = path.join(shell, req.url === '/' ? 'index.html' : 'app.js');
      if (!existsSync(file) || !lstatSync(file).isFile()) return send(res,404,{error:'not-found'});
      res.writeHead(200, {'Content-Type':req.url === '/' ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8','X-Content-Type-Options':'nosniff'});
      return createReadStream(file).on('error', () => res.destroy()).pipe(res);
    }
      if (req.method !== 'GET' && req.method !== 'POST') return send(res, 405, {error:'method-not-allowed'});
    const url = new URL(req.url, 'http://loopback.invalid');
    if (url.pathname.startsWith('/api/')) {
      const expectedOrigin = `http://${expectedHost}`;
      if (Object.hasOwn(req.headers,'origin') && req.headers.origin !== expectedOrigin) return send(res,403,{error:'forbidden'});
      if (req.method === 'POST' && req.headers.origin !== expectedOrigin) return send(res,403,{error:'forbidden'});
      const supplied = Buffer.from(String(req.headers['x-ag0-session'] || ''));
      const expected = Buffer.from(token);
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return send(res, 401, {error:'unauthorized'});
    }
    if (req.method === 'POST' && !/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type'] || '')))
      return send(res, 415, {error:'unsupported-media-type'});
    if (req.method === 'POST' && !['/api/v1/transfer','/api/v1/save'].includes(url.pathname)) return send(res,404,{error:'not-found'});
    if (['/api/v1/document','/api/v1/file','/api/v1/transfer','/api/v1/save'].includes(url.pathname) &&
        !(['GET'].includes(req.method) && ['/api/v1/document','/api/v1/file'].includes(url.pathname)) &&
        !(req.method==='POST' && ['/api/v1/transfer','/api/v1/save'].includes(url.pathname)))
      return send(res,405,{error:'method-not-allowed'});
    if (req.method === 'GET' && url.pathname === '/api/v1/document') return getDocument(url, res);
    if (req.method === 'GET' && url.pathname === '/api/v1/file') return getFile(url, res);
    if (req.method !== 'POST') return send(res,404,{error:'not-found'});
    const body = await readBody(req);
    if (url.pathname === '/api/v1/transfer') return transfer(body,res);
    if (url.pathname === '/api/v1/save') return save(body,res);
    send(res,404,{error:'not-found'});
  } catch (e) {
    if (!res.headersSent) {
      const forbidden = ['unsafe-target','unsafe-state'].includes(e.code);
      const status = e.status || (forbidden ? 403 : e.code === 'ENOENT' ? 404 :
        ['invalid-bytes','invalid-document','invalid-state','invalid-fault','invalid-transfer','invalid-save','invalid-name','bad-request'].includes(e.code) ? 400 : 500);
      send(res, status, {error:e.status===413?'too-large':status===403?'forbidden':status===404?'not-found':status===500?'internal':'bad-request'}, !!e.close);
    }
    else res.destroy();
  }
});
function send(res, status, body, close=false) { res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(close?{'Connection':'close'}:{})}); res.end(JSON.stringify(body)); }
async function readBody(req) {
  const chunks=[]; let size=0;
  if (Number(req.headers['content-length']) > maxBody) { req.resume(); throw Object.assign(new Error(),{status:413,code:'too-large',close:true}); }
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBody) { req.resume(); throw Object.assign(new Error(),{status:413,code:'too-large',close:true}); }
    chunks.push(chunk);
  }
  let parsed; try { parsed=JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { const e=new Error();e.code='bad-request';throw e; }
  return parsed;
}
function decodeBytes(value) {
  if (typeof value !== 'string' || value.length > maxBody*2 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw Object.assign(new Error(),{code:'invalid-bytes'});
  const b=Buffer.from(value,'base64');
  if (b.toString('base64') !== value) throw Object.assign(new Error(),{code:'invalid-bytes'});
  try { new TextDecoder('utf-8',{fatal:true}).decode(b); }
  catch { throw Object.assign(new Error(),{code:'bad-request'}); }
  return b;
}
function validateDoc(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d) ||
      Object.keys(d).sort().join(',') !== 'bytesBase64,dirty,encoding,format,id,lineEndings,revision' ||
      typeof d.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(d.id) ||
      typeof d.revision !== 'number' || !Number.isSafeInteger(d.revision) || d.revision < 1 ||
       typeof d.format !== 'string' || !/^[A-Za-z0-9._-]{1,32}$/.test(d.format) || d.encoding !== 'utf-8' ||
      !['lf','crlf','none'].includes(d.lineEndings) || typeof d.dirty !== 'boolean')
    throw Object.assign(new Error(),{code:'invalid-document'});
  decodeBytes(d.bytesBase64);
  return {
    id:d.id, revision:d.revision, format:d.format, encoding:d.encoding,
    lineEndings:d.lineEndings, dirty:d.dirty, bytesBase64:d.bytesBase64
  };
}
function safeFile(name) {
  if (typeof name !== 'string' || !/^ag0-[A-Za-z0-9_-]+\.(?:txt|md)$/.test(name) || path.basename(name)!==name)
    throw Object.assign(new Error(),{code:'bad-request'});
  const target=path.join(root,name);
  try {
    const st=lstatSync(target);
    if (st.isSymbolicLink() || !st.isFile()) throw Object.assign(new Error(),{code:'unsafe-target'});
    if (!samePath(realpathSync(target), target)) throw Object.assign(new Error(),{code:'unsafe-target'});
  } catch(e) { if(e.code!=='ENOENT') throw e; }
  return target;
}
function statePath() {
  const p=path.join(root,stateName);
  try { const st=lstatSync(p); if(st.isSymbolicLink()||!st.isFile()||!samePath(realpathSync(p),p)) throw Object.assign(new Error(),{code:'unsafe-state'}); }
  catch(e) { if(e.code!=='ENOENT') throw e; }
  return p;
}
function loadState() {
  const p=statePath();
  if(!existsSync(p)) return {};
  const fd=openSync(p,'r'), chunks=[];
  let total=0;
  try {
    while(total<=8*1024*1024) {
      const buf=Buffer.alloc(Math.min(64*1024,8*1024*1024+1-total));
      const count=readSync(fd,buf,0,buf.length,null);
      if(!count) break;
      chunks.push(buf.subarray(0,count)); total+=count;
    }
  } finally { closeSync(fd); }
  if(total>8*1024*1024) throw Object.assign(new Error(),{status:507,code:'storage-limit'});
  const raw=Buffer.concat(chunks,total);
  const value=JSON.parse(raw.toString('utf8'));
  if(!value || typeof value!=='object' || Array.isArray(value)) throw Object.assign(new Error(),{code:'invalid-state'});
  const safe = Object.create(null);
  for (const [key, record] of Object.entries(value)) {
    if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(key) ||
        !record || !['pending','committed'].includes(record.status) ||
        typeof record.fingerprint !== 'string' || !record.document) throw Object.assign(new Error(),{code:'invalid-state'});
    safe[key] = record;
  }
  return safe;
}
function writeState(state) {
  const target=statePath(), temp=path.join(root,`.ag0-state-${randomBytes(8).toString('hex')}.tmp`);
  assertRoot();
  const serialized=JSON.stringify(state);
  if(Buffer.byteLength(serialized,'utf8')>8*1024*1024) throw Object.assign(new Error(),{status:507,code:'storage-limit'});
  try {
    writeFileSync(temp,serialized,{flag:'wx',mode:0o600,flush:true});
    renameSync(temp,target);
    try { const fd=openSync(root,'r'); try { fsyncSync(fd); } finally { closeSync(fd); } }
    catch (e) {
      if (process.platform !== 'win32') throw e;
      // Windows does not support opening/syncing a directory handle through this Node API.
    }
  }
  finally { try{unlinkSync(temp);}catch{} }
}
function transfer(body,res) {
  if(!body || typeof body!=='object' || Array.isArray(body) || Object.keys(body).some(k=>!['version','transferId','document','fault'].includes(k)) || body?.version!==1 || typeof body.transferId !== 'string' || reservedIds.has(body.transferId) || !/^[A-Za-z0-9_-]{1,64}$/.test(body.transferId)) return send(res,400,{error:'bad-request'});
  const document = validateDoc(body.document);
  if(body.fault && !['defer','drop-ack'].includes(body.fault)) return send(res,400,{error:'bad-request'});
  const state=loadState(), id=body.transferId, existing=Object.hasOwn(state,id) ? state[id] : null;
  const fingerprint=createHash('sha256').update(JSON.stringify(document),'utf8').digest('hex');
  if(existing && existing.fingerprint!==fingerprint) return send(res,409,{error:'conflict'});
  if(existing?.status==='committed') return send(res,200,{version:1,status:'committed',transferId:id,document:existing.document});
  if(body.fault==='defer') {
    state[id]={status:'pending',fingerprint,document}; writeState(state);
    return send(res,202,{version:1,status:'pending',transferId:id});
  }
  state[id]={status:'committed',fingerprint,document}; writeState(state);
  if(body.fault==='drop-ack') { res.destroy(); return; }
  send(res,200,{version:1,status:'committed',transferId:id,document:body.document});
}
function getDocument(url,res) {
  if([...url.searchParams.keys()].some(k=>k!=='transferId') || url.searchParams.getAll('transferId').length!==1) return send(res,400,{error:'bad-request'});
  const id=url.searchParams.get('transferId');
  if(typeof id !== 'string' || reservedIds.has(id) || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return send(res,400,{error:'bad-request'});
  const r=loadState()[id];
  if(!r || r.status!=='committed') return send(res,404,{error:'not-found'});
  send(res,200,{version:1,status:'committed',transferId:id,document:r.document});
}
function save(body,res) {
  if(!body || typeof body!=='object' || Array.isArray(body) || Object.keys(body).some(k=>!['version','name','bytesBase64','fault'].includes(k)) || body?.version!==1) return send(res,400,{error:'bad-request'});
  const bytes=decodeBytes(body.bytesBase64), target=safeFile(body.name);
  if(body.fault==='fail-save') return send(res,503,{error:'save-failed'});
  if(body.fault) return send(res,400,{error:'bad-request'});
  const temp=path.join(root,`.ag0-save-${randomBytes(8).toString('hex')}.tmp`);
  try {
    writeFileSync(temp,bytes,{flag:'wx',mode:0o600,flush:true});
    assertRoot();
    safeFile(body.name);
    renameSync(temp,target);
    try { const fd=openSync(root,'r'); try { fsyncSync(fd); } finally { closeSync(fd); } }
    catch (e) {
      if (process.platform !== 'win32') throw e;
      // Windows does not support opening/syncing a directory handle through this Node API.
    }
  }
  finally { try{unlinkSync(temp);}catch{} }
  send(res,200,{version:1,status:'saved',name:body.name});
}
function getFile(url,res) {
  if([...url.searchParams.keys()].some(k=>k!=='name') || url.searchParams.getAll('name').length!==1) return send(res,400,{error:'bad-request'});
  const name=url.searchParams.get('name'), target=safeFile(name);
  let bytes; try { bytes=readFileSync(target); } catch(e) { if(e.code==='ENOENT') return send(res,404,{error:'not-found'}); throw e; }
  send(res,200,{version:1,name,bytesBase64:bytes.toString('base64')});
}
const socket=server.listen(0,'127.0.0.1',()=>console.log(JSON.stringify({origin:`http://127.0.0.1:${socket.address().port}`})));
function shutdown() { server.close(()=>process.exit(0)); }
process.on('SIGINT',shutdown); process.on('SIGTERM',shutdown);
if (process.env.AG0_EXIT_ON_STDIN_CLOSE === '1') {
  process.stdin.on('end', shutdown);
  process.stdin.resume();
}
