import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { release, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { pinnedPeers, siblingRoot, startPrototype } from './launch.mjs';

const { values } = parseArgs({
  options: {
    mode: { type: 'string', multiple: true, default: ['static', 'node', 'python'] },
    root: { type: 'string', default: siblingRoot },
    python: { type: 'string', default: 'python' },
    'playwright-module': { type: 'string' },
    scratch: { type: 'string' },
    help: { type: 'boolean' },
  },
});
if (values.help) {
  console.log('Usage: node prototypes/ag0/verify.mjs [--mode static|node|python ...] [--root <sibling-checkouts>] [--python <executable>] [--playwright-module <index.mjs>] [--scratch <existing-directory>]');
  process.exit(0);
}

const hostScratch = process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Temp', 'opencode');
const peerPins = pinnedPeers(values.root);
const scratch = await mkdtemp(join(values.scratch ?? (hostScratch && existsSync(hostScratch) ? hostScratch : tmpdir()), 'ag0-verify-'));
const source = Buffer.from('# AG0\n\nAG0-MD-MARKER body', 'utf8');
const fileBytes = Buffer.from('alpha\r\nbeta\r\n', 'utf8');
const fileName = 'ag0-rt-02.txt';
const document = {
  id: 'ag0-document',
  revision: 1,
  format: 'markdown',
  encoding: 'utf-8',
  lineEndings: 'lf',
  dirty: false,
  bytesBase64: source.toString('base64'),
};
const report = {
  platform: process.platform,
  osRelease: release(),
  node: process.version,
  suiteParent: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: new URL('../../', import.meta.url), encoding: 'utf8' }).trim(),
  sourceSha256: Object.fromEntries(await Promise.all([
    'launch.mjs', 'verify.mjs', 'shell/index.html', 'shell/app.js',
    ...values.mode.flatMap(mode => mode === 'node' ? ['node/server.mjs'] : mode === 'python' ? ['python/server.py'] : []),
  ].map(async path => {
    const url = new URL(path, import.meta.url);
    const hash = existsSync(url) ? createHash('sha256').update(await readFile(url)).digest('hex') : null;
    return [path, hash];
  }))),
  pins: peerPins.map(({ app, commit, blob }) => ({ app, commit, blob })),
  checks: [],
};

async function check(mode, name, run) {
  try {
    report.checks.push({ mode, name, status: 'pass', detail: await run() });
  } catch (error) {
    report.checks.push({ mode, name, status: 'fail', detail: error.message });
  }
}

async function peerIsolation(app) {
  assert.notEqual(app.origin, app.peerOrigin);
  for (const peer of peerPins) {
    const response = await fetch(`${app.peerOrigin}/${peer.app}.html`);
    assert.equal(response.status, 200);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), peer.bytes, peer.app);
  }
  const response = await fetch(`${app.peerOrigin}/api/v1/save`, { method: 'POST' });
  assert.equal(response.status, 404);
}

async function serviceClient(app) {
  const config = await (await fetch(`${app.origin}/config.json`)).json();
  assert.equal(config.version, 1);
  assert.equal(config.peerOrigin, app.peerOrigin);
  assert.ok(config.sessionToken);
  return async (path, { body, method = body ? 'POST' : 'GET', headers = {}, observeConnection = false } = {}) => {
    const response = await fetch(`${app.origin}/api/v1/${path}`, {
      method,
      headers: {
        'X-AG0-Session': config.sessionToken,
        ...(method !== 'GET' && { Origin: app.origin }),
        ...(body && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body && JSON.stringify({ version: 1, ...body }),
    });
    const result = { code: response.status, result: await response.json() };
    if (observeConnection) result.connection = response.headers.get('connection');
    return result;
  };
}

async function serviceChecks(mode, workspace, start, current) {
  let request = await serviceClient(current);
  const transfer = (transferId, fields = {}) => ({
    body: { transferId, document, ...fields },
  });
  const save = (name, bytes, fields = {}) => ({
    body: { name, bytesBase64: bytes.toString('base64'), ...fields },
  });

  await check(mode, 'US-001 deny peer origin, missing session, and outside path', async () => {
    const outside = join(scratch, 'ag0-outside.txt');
    const original = Buffer.from('outside sentinel');
    await writeFile(outside, original);
    const overwrite = save(fileName, fileBytes);
    assert.equal((await request('save', { ...overwrite, headers: { Origin: current.peerOrigin } })).result.error, 'forbidden');
    const deniedSession = await request('save', { ...overwrite, headers: { 'X-AG0-Session': '' } });
    assert.equal(deniedSession.code, 401);
    assert.equal(deniedSession.result.error, 'unauthorized');
    assert.equal((await request('save', { ...overwrite, headers: { Origin: '' } })).result.error, 'forbidden');
    const deniedPath = await request('save', save('../ag0-outside.txt', fileBytes));
    assert.equal(deniedPath.code, 400);
    assert.equal(deniedPath.result.error, 'bad-request');
    assert.deepEqual(await readFile(outside), original);
  });

  await check(mode, 'Both services enforce version-1 names, IDs, formats, and errors', async () => {
    const invalid = [
      ['save', save('ag0-two.parts.txt', fileBytes)],
      ['transfer', transfer('constructor')],
      ['transfer', transfer('ag0-invalid-format', { document: { ...document, format: 'not a format' } })],
      ['transfer', transfer('ag0-invalid-revision', { document: { ...document, revision: 9007199254740992 } })],
      ['document?transferId=__proto__', {}],
    ];
    for (const [path, options] of invalid) {
      const response = await request(path, options);
      assert.equal(response.code, 400, path);
      assert.equal(response.result.error, 'bad-request', path);
    }
  });

  await check(mode, 'Unsupported methods use the shared error after session validation', async () => {
    for (const [path, options] of [
      ['document', { body: {} }],
      ['file', { body: {} }],
      ['save', { method: 'PUT' }],
    ]) {
      const response = await request(path, options);
      assert.equal(response.code, 405, path);
      assert.equal(response.result.error, 'method-not-allowed', path);
    }
    const unauthorized = await request('save', { method: 'PUT', headers: { 'X-AG0-Session': '' } });
    assert.equal(unauthorized.code, 401);
    assert.equal(unauthorized.result.error, 'unauthorized');
    assert.equal((await request('unknown')).code, 404);
  });

  await check(mode, 'Oversized POST returns the shared error before connection closure', async () => {
    const oversized = save(fileName, Buffer.alloc(99 * 1024, 97));
    const response = await request('save', { ...oversized, observeConnection: true });
    assert.equal(response.code, 413);
    assert.equal(response.result.error, 'too-large');
    assert.equal(response.connection, 'close');
    assert.equal((await request('document?transferId=ag0-missing')).code, 404);
  });

  await check(mode, 'US-001 reject a workspace root or ancestor link', async () => {
    const type = process.platform === 'win32' ? 'junction' : 'dir';
    const alias = `${workspace}-alias`;
    const parentAlias = `${workspace}-parent-alias`;
    await symlink(workspace, alias, type);
    await symlink(scratch, parentAlias, type);
    for (const path of [alias, join(parentAlias, mode)]) {
      await assert.rejects(async () => {
        const launched = await start(path);
        await launched.close();
      }, /exited before readiness/);
    }
  });

  const outside = join(scratch, 'ag0-outside.txt');
  const linkedFile = 'ag0-link.txt';
  let linked = false;
  try {
    await symlink(outside, join(workspace, linkedFile), 'file');
    linked = true;
  } catch (error) {
    if (error.code !== 'EPERM' && error.code !== 'EACCES') throw error;
    report.checks.push({ mode, name: 'US-001 reject a linked save target', status: 'blocked', detail: error.code });
  }
  if (linked) {
    await check(mode, 'US-001 reject a linked save target', async () => {
      const original = await readFile(outside);
      const response = await request('save', save(linkedFile, fileBytes));
      assert.equal(response.code, 403);
      assert.equal(response.result.error, 'forbidden');
      assert.deepEqual(await readFile(outside), original);
    });
  }

  await check(mode, 'US-004 preserve exact transfer bytes and reopen metadata', async () => {
    const received = await request('transfer', transfer('ag0-happy'));
    assert.equal(received.code, 200);
    assert.deepEqual(received.result.document, document);
    assert.deepEqual((await request('document?transferId=ag0-happy')).result, received.result);
    return { fixture: 'AG0-TF-03', sha256: createHash('sha256').update(source).digest('hex') };
  });

  await check(mode, 'US-004 preserve CRLF and original file on failed save', async () => {
    const fixture = save(fileName, fileBytes);
    assert.equal((await request('save', fixture)).code, 200);
    const persisted = await request(`file?name=${fileName}`);
    assert.deepEqual(Buffer.from(persisted.result.bytesBase64, 'base64'), fileBytes);
    const failed = await request('save', save(fileName, Buffer.from('replacement'), { fault: 'fail-save' }));
    assert.equal(failed.code, 503);
    assert.deepEqual(await readFile(join(workspace, fileName)), fileBytes);
    const invalidUtf8 = await request('save', save(fileName, Buffer.from([0xff])));
    assert.equal(invalidUtf8.code, 400);
    assert.equal(invalidUtf8.result.error, 'bad-request');
    assert.deepEqual(await readFile(join(workspace, fileName)), fileBytes);
    return { fixture: 'AG0-RT-02', sha256: createHash('sha256').update(fileBytes).digest('hex') };
  });

  await check(mode, 'Lost acknowledgment commits once; identical retry returns existing record', async () => {
    await assert.rejects(request('transfer', transfer('ag0-lost-ack', { fault: 'drop-ack' })), /fetch failed/);
    const stored = await request('document?transferId=ag0-lost-ack');
    assert.equal(stored.code, 200);
    const reordered = Object.fromEntries(Object.entries(document).reverse());
    const retries = await Promise.all([document, reordered].map(value =>
      request('transfer', transfer('ag0-lost-ack', { document: value }))));
    assert.deepEqual(retries, [stored, stored]);
    const conflict = await request('transfer', transfer('ag0-lost-ack', { document: { ...document, revision: 2 } }));
    assert.equal(conflict.code, 409);
  });

  await check(mode, 'Persist pending before restart; retry commits and reopens exact source', async () => {
    const large = { ...document, bytesBase64: Buffer.alloc(80 * 1024, 97).toString('base64'), lineEndings: 'none' };
    for (const id of ['ag0-journal-a', 'ag0-journal-b']) {
      assert.equal((await request('transfer', transfer(id, { document: large }))).code, 200);
    }
    const pending = await request('transfer', transfer('ag0-pending', { fault: 'defer' }));
    assert.deepEqual(pending, { code: 202, result: { version: 1, status: 'pending', transferId: 'ag0-pending' } });
    assert.equal((await request('document?transferId=ag0-pending')).code, 404);
    await current.close();
    await assert.rejects(fetch(current.origin));
    current = await start(workspace);
    request = await serviceClient(current);
    assert.deepEqual((await request('document?transferId=ag0-journal-b')).result.document, large);
    assert.equal((await request('document?transferId=ag0-pending')).code, 404);
    assert.deepEqual((await request('document?transferId=ag0-lost-ack')).result.document, document);
    const received = await request('transfer', transfer('ag0-pending'));
    assert.equal(received.code, 200);
    assert.deepEqual(received.result.document, document);
    assert.deepEqual(await request('document?transferId=ag0-pending'), received);
  });
  return current;
}

async function checkBrowser(mode, app, playwright) {
  for (const engine of ['chromium', 'firefox']) {
    let browser;
    try {
      browser = await playwright[engine].launch();
    } catch (error) {
      report.checks.push({ mode, name: `${engine} browser`, status: 'blocked', detail: error.message });
      continue;
    }
    try {
      await check(mode, `${engine}: shell transfer, reopen, save, and inert Notebook with external requests denied`, async () => {
        const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'block' });
        try {
          const denied = [];
          await context.route('**/*', route => {
            if (new URL(route.request().url()).origin === app.origin) return route.continue();
            denied.push(route.request().url());
            return route.abort();
          });
          const page = await context.newPage();
          page.setDefaultTimeout(10000);
          await page.goto(app.origin);
          await page.waitForFunction(origin => [...document.querySelectorAll('a')].filter(link =>
            link.href.startsWith(`${origin}/`)).length === 3, app.peerOrigin);
          await page.locator('#send').click();
          await page.locator('#transfer-status').filter({ hasText: 'Committed AG0-TF-03' }).waitFor();
          await page.reload();
          await page.waitForFunction(() => document.getElementById('reopen').onclick);
          await page.locator('#reopen').click();
          await page.locator('#transfer-status').filter({ hasText: 'Reopened committed source and metadata' }).waitFor();
          assert.equal(await page.locator('#source').textContent(), source.toString());
          const metadata = JSON.parse(await page.locator('#metadata').textContent());
          const { bytesBase64, ...expectedMetadata } = document;
          assert.deepEqual(metadata, expectedMetadata);
          await page.locator('#load-notebook').click();
          const inertSource = "print('inert AG0 notebook source')";
          assert.equal(await page.locator('#notebook-source').textContent(), inertSource);
          assert.ok(await page.locator('#execute').isDisabled());
          await page.locator('#fixture').selectOption('AG0-NB-INERT');
          await page.locator('#send').click();
          await page.locator('#transfer-status').filter({ hasText: 'Committed AG0-NB-INERT' }).waitFor();
          await page.locator('#reopen').click();
          await page.locator('#source').filter({ hasText: inertSource }).waitFor();
          assert.equal(await page.locator('#source').textContent(), inertSource);
          assert.equal(JSON.parse(await page.locator('#metadata').textContent()).format, 'notebook');
          assert.ok(await page.locator('#execute').isDisabled());
          if (mode === 'static') {
            const [download] = await Promise.all([
              page.waitForEvent('download'),
              page.locator('#save').click(),
            ]);
            assert.deepEqual(await readFile(await download.path()), fileBytes);
            await page.locator('#save-status').filter({ hasText: 'no workspace write claimed' }).waitFor();
          } else {
            await page.locator('#save').click();
            await page.locator('#save-status').filter({ hasText: `Saved ${fileName}` }).waitFor();
            await page.locator('#load-file').click();
            const expectedHash = createHash('sha256').update(fileBytes).digest('hex');
            await page.locator('#save-status').filter({ hasText: expectedHash }).waitFor();
          }
          assert.deepEqual(denied, []);
          return {
            browserVersion: browser.version(),
            fixtures: ['AG0-TF-03', 'AG0-NB-INERT', 'AG0-RT-02'],
            saveType: mode === 'static' ? 'download' : 'workspace',
          };
        } finally {
          await context.close();
        }
      });
      if (mode === 'static') {
        await check(mode, `${engine}: unchanged peers open and real Notebook button sends to Notepad`, async () => {
          const context = await browser.newContext();
          try {
            const notepad = await context.newPage();
            const markdown = await context.newPage();
            const notebook = await context.newPage();
            const text = 'console.log("AG0-BUS-MARKER");';
            await notebook.addInitScript(content => {
              if (location.pathname !== '/notebook.html') return;
              localStorage.setItem('np_notebook_state', JSON.stringify({
                activeId: 'ag0-notebook',
                notebooks: [{
                  id: 'ag0-notebook', name: 'ag0.nb',
                  cells: [{ id: 'ag0-cell', type: 'code', language: 'javascript', content, executionCount: null }],
                }],
              }));
            }, text);
            await notepad.goto(`${app.peerOrigin}/notepad.html`, { timeout: 30000 });
            await markdown.goto(`${app.peerOrigin}/markdown.html`, { timeout: 30000 });
            await notebook.goto(`${app.peerOrigin}/notebook.html`, { timeout: 30000 });
            await notepad.locator('#editorMount .CodeMirror').waitFor();
            await markdown.locator('#editor').waitFor();
            const tabs = notepad.locator('#tabsList .tab-item, #tabsList .tile');
            const before = await tabs.count();
            await notebook.locator('.notebook-cell [data-action="send-notepad"]').click();
            await notepad.waitForFunction(expected =>
              document.querySelector('#editorMount .CodeMirror')?.CodeMirror?.getValue() === expected, text);
            await notepad.bringToFront();
            const toast = notebook.locator('#toastMessage').filter({ hasText: 'Queued for NOTEPAD (not yet acknowledged)' });
            await toast.waitFor({ timeout: 15000 });
            const senderStatus = await toast.textContent();
            assert.match(senderStatus, /Queued for NOTEPAD \(not yet acknowledged\)/);
            assert.equal(await tabs.count(), before + 1);
            return { browserVersion: browser.version(), fixture: 'AG0-TF-01', source: text, senderStatus };
          } finally {
            await context.close();
          }
        });
      }
    } finally {
      await browser.close();
    }
  }
}

let playwright;
const playwrightModule = resolve(values['playwright-module']
  ?? join(values.root, 'notebook_studio/node_modules/playwright/index.mjs'));
try {
  playwright = await import(pathToFileURL(playwrightModule).href);
} catch (error) {
  report.checks.push({ name: 'browser checks', status: 'blocked', detail: error.message });
}

try {
  for (const mode of values.mode) {
    if (!['static', 'node', 'python'].includes(mode)) throw new Error(`Invalid mode: ${mode}`);
    const workspace = join(scratch, mode);
    await mkdir(workspace);
    const start = path => startPrototype({ ...values, mode, workspace: path });
    let app;
    await check(mode, 'Launch', async () => { app = await start(workspace); });
    if (!app) continue;
    try {
      await check(mode, 'US-002 verify three pinned peers on separate origin', () => peerIsolation(app));
      if (playwright) await checkBrowser(mode, app, playwright);
      if (mode !== 'static') app = await serviceChecks(mode, workspace, start, app);
      else report.checks.push({ mode, name: 'Service fault injection and workspace write', status: 'unrun', detail: 'Static browser storage/download has no workspace service' });
    } finally {
      await check(mode, 'Shutdown', async () => {
        await app.close();
        await assert.rejects(fetch(app.origin));
        await assert.rejects(fetch(app.peerOrigin));
      });
    }
  }
} finally {
  await rm(scratch, { recursive: true, force: true });
}
console.log(JSON.stringify(report, null, 2));
if (report.checks.some(({ status }) => status === 'fail' || status === 'blocked')) process.exitCode = 1;
