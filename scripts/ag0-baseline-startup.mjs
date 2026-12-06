#!/usr/bin/env node
// Disposable, synthetic-only startup probe for the three AG0 pinned app blobs.
// No app files or evidence artifacts are written into this repository.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { release, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';

const pins = [
  { name: 'notebook', repo: 'notebook_studio', commit: 'c5b76606cab0744fb2116a77a10fe8ae6b855b45', blob: '84342be6cd84f3ad312ac747aeb2d1c70e76a33c', file: 'scripts/notebook-studio.html', ready: 'notebook' },
  { name: 'notepad', repo: 'notepad_studio', commit: 'f9e0dedc13b3902e617e8df8307acccbfcc91a49', blob: '3d4bda0f04634bf5feffa1876316a9f0e1084018', file: 'scripts/notepad-studio.html', ready: 'notepad' },
  { name: 'markdown', repo: 'markdown_studio', commit: 'cc35dcf872af4d696f65c2b342e33a9cd6dedd4f', blob: '567402aac4d087dd1695309fd2a561c8d033de9d', file: 'scripts/markdown-studio.html', ready: 'markdown' },
];
const args = process.argv.slice(2);
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!['--root', '--playwright-module', '--app', '--engine', '--network', '--help'].includes(argv[i])) throw new Error(`Unknown argument: ${argv[i]}`);
    if (argv[i] === '--help') continue;
    if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`Missing value for ${argv[i]}`);
    if (out[argv[i]]) throw new Error(`Duplicate argument: ${argv[i]}`);
    out[argv[i]] = argv[++i];
  }
  if (out['--app'] && !['notebook', 'notepad', 'markdown'].includes(out['--app'])) throw new Error('--app must be notebook, notepad, or markdown');
  if (out['--engine'] && !['chromium', 'firefox'].includes(out['--engine'])) throw new Error('--engine must be chromium or firefox');
  if (out['--network'] && !['connected', 'denied'].includes(out['--network'])) throw new Error('--network must be connected or denied');
  return out;
}
let options;
try { options = parseArgs(args); } catch (e) { console.error(String(e)); process.exit(2); }
if (args.includes('--help')) {
  console.log(`Usage: node scripts/ag0-baseline-startup.mjs [--root PATH] [--playwright-module PATH] [--app notebook|notepad|markdown] [--engine chromium|firefox] [--network connected|denied]\n\nDefault sibling root is resolved adjacent to this suite checkout. Exact pinned blobs are verified and copied to temporary storage. Connected cold/warm runs share one isolated browser context per mode so normal browser HTTP cache is retained; a separate fresh context performs one externally-denied cold run. Omit --network to run both. Cold/warm are navigation measurements, not OS-cold or cache-cleared startup. Denial is browser-context scoped (service workers blocked), external requests blocked, loopback origin/file/about allowed. Readiness is app-specific operational editor initialization. Memory is page JS heap where exposed, otherwise unavailable. JSON stdout only.`);
  process.exit(0);
}
const scriptDir = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(options['--root'] || resolve(scriptDir, '..', '..'));
const moduleArg = options['--playwright-module'];
const selectedPins = pins.filter(p => !options['--app'] || p.name === options['--app']);
const networks = options['--network'] ? [options['--network']] : ['connected', 'denied'];
let pw;
let playwrightVersion;
try {
  const modulePath = resolve(moduleArg || join(root, 'notebook_studio/node_modules/playwright/index.mjs'));
  pw = await import(pathToFileURL(modulePath).href);
  playwrightVersion = JSON.parse(await readFile(resolve(modulePath, '..', 'package.json'), 'utf8')).version;
} catch (e) {
  console.error(JSON.stringify({ status: 'blocked', reason: 'Playwright module unavailable; pass --playwright-module', detail: String(e) }));
  process.exit(2);
}
const report = {
  protocol: 'AG0 standalone baseline v2',
  status: 'passed',
  statuses: { connected: 'unrun', denied: 'unrun' },
  environment: { platform: process.platform, osRelease: release(), nodeVersion: process.version, playwrightVersion },
  protocolNotes: {
    profiles: 'Connected cold and warm share one browser context per app and launch mode. Denied cold is a fresh context. Not OS-cold.',
    readinessTimeoutMs: { connected: 45000, denied: 15000 },
    memory: 'Approximate page JavaScript heap where exposed; excludes browser and service processes.',
  },
  cases: [],
};
let temp;
const servers = [];
const browsers = [];
try {
  const preferredTemp = process.platform === 'win32' && process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, 'Temp', 'opencode')
    : null;
  const scratchRoot = preferredTemp && existsSync(preferredTemp) ? preferredTemp : tmpdir();
  temp = await mkdtemp(join(scratchRoot, 'ag0-baseline-'));
  for (const pin of selectedPins) {
    const repo = resolve(root, pin.repo);
    const actualCommit = execFileSync('git', ['-C', repo, 'rev-parse', pin.commit], { encoding: 'utf8' }).trim();
    if (actualCommit !== pin.commit) throw new Error(`${pin.name}: commit resolution mismatch`);
    const bytes = execFileSync('git', ['-C', repo, 'show', `${pin.commit}:${pin.file}`]);
    const hash = execFileSync('git', ['-C', repo, 'hash-object', '--stdin'], { input: bytes, encoding: 'utf8' }).trim();
    if (hash !== pin.blob) throw new Error(`${pin.name}: blob mismatch expected ${pin.blob}, got ${hash}`);
    const dir = join(temp, pin.name); await mkdir(dir);
    const appPath = join(dir, 'index.html'); await writeFile(appPath, bytes);
    pin.localPath = appPath; pin.bytes = bytes;
  }
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const pin = pins.find(x => `/${x.name}/` === u.pathname);
    if (!pin) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'max-age=3600' });
    res.end(pin.bytes);
  });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
  servers.push(server);
  const port = server.address().port;
  for (const engine of (options['--engine'] ? [options['--engine']] : ['chromium', 'firefox'])) {
    const browserType = pw[engine];
    let browser;
    try {
      browser = await browserType.launch({ headless: true }); browsers.push(browser);
    } catch (e) {
      report.cases.push({ engine, status: 'blocked', reason: `Browser launch failed: ${String(e)}` });
      report.status = 'blocked'; continue;
    }
    report.environment[engine] = browser.version();
    for (const pin of selectedPins) for (const mode of ['file', 'loopback']) {
      const target = mode === 'file' ? pathToFileURL(pin.localPath).href : `http://127.0.0.1:${port}/${pin.name}/`;
      const loopOrigin = `http://127.0.0.1:${port}`;
      for (const network of networks) {
        const isDenied = network === 'denied';
        const scenario = isDenied ? 'denied-cold' : 'connected-pair';
        const denied = [];
        const context = await browser.newContext({ serviceWorkers: 'block' });
        if (isDenied) await context.route('**/*', async route => {
          const u = new URL(route.request().url());
          if (u.origin === loopOrigin || u.protocol === 'file:' || u.protocol === 'about:') return route.continue();
          denied.push({ url: u.href, resourceType: route.request().resourceType() });
          return route.abort('blockedbyclient');
        });
        const page = await context.newPage();
        const c = {
          engine, app: pin.name, mode, scenario, commit: pin.commit, blob: pin.blob,
          artifactBytes: pin.bytes.length,
          artifactSha256: createHash('sha256').update(pin.bytes).digest('hex'),
          status: 'passed', launches: [],
          denialScope: isDenied ? 'browser context; service workers blocked' : undefined,
          dependencyRequestsDenied: denied,
        };
        const runs = isDenied ? ['cold'] : ['cold', 'warm'];
        for (const warmth of runs) {
          const start = performance.now();
          try {
            const timeout = isDenied ? report.protocolNotes.readinessTimeoutMs.denied : report.protocolNotes.readinessTimeoutMs.connected;
            const deadline = start + timeout;
            await page.goto(target, { waitUntil: 'domcontentloaded', timeout });
            const ready = await page.waitForFunction(app => {
              if (app === 'notebook') { const e = document.querySelector('.notebook-cell .CodeMirror'); return !!(e && e.CodeMirror && typeof e.CodeMirror.getValue === 'function'); }
              if (app === 'notepad') { const e = document.querySelector('#editorMount .CodeMirror'); return !!(e && e.CodeMirror && typeof e.CodeMirror.getValue === 'function'); }
              const e = document.querySelector('#editor');
              if (!e || !e.isConnected || e.disabled || !document.querySelector('#paneEditor')) return false;
              // Validate the app's input handler updates its rendered preview, then restore initial text/state.
              const original = e.value;
              const marker = 'AG0 startup readiness probe';
              const preview = document.querySelector('#preview, #previewContent, #panePreview');
              if (!preview) return false;
              e.value = marker; e.dispatchEvent(new Event('input', { bubbles: true }));
              const reacted = preview.textContent.includes(marker);
              e.value = original; e.dispatchEvent(new Event('input', { bubbles: true }));
              return reacted && typeof e.selectionStart === 'number';
            }, pin.name, { timeout: Math.max(1, deadline - performance.now()) });
            const elapsedMs = +(performance.now() - start).toFixed(2);
            await ready.dispose();
            const unavailableMemory = { name: 'usedJSHeapSize', available: false, scope: 'page JS heap' };
            const memory = await Promise.race([
              page.evaluate(() => {
                const m = performance.memory;
                return m && Number.isFinite(m.usedJSHeapSize) ? m.usedJSHeapSize : null;
              }).then(bytes => bytes === null ? unavailableMemory : { ...unavailableMemory, available: true, bytes })
                .catch(() => unavailableMemory),
              delay(5000, unavailableMemory, { ref: false }),
            ]);
            c.launches.push({ warmth, status: 'passed', operationalReady: true, elapsedMs, memory });
          } catch (e) {
            c.launches.push({ warmth, status: 'failed', operationalReady: false, elapsedMs: +(performance.now() - start).toFixed(2), error: String(e) });
            c.status = 'failed';
            if (isDenied) report.statuses.denied = 'failed'; else report.statuses.connected = 'failed';
          }
        }
        if (isDenied) {
          c.externalDenialObserved = denied.length > 0;
          if (c.status === 'passed') report.statuses.denied = report.statuses.denied === 'failed' ? 'failed' : 'passed';
        } else if (c.status === 'passed') report.statuses.connected = report.statuses.connected === 'failed' ? 'failed' : 'passed';
        report.cases.push(c);
        await context.close();
      }
    }
  }
} catch (e) {
  report.status = 'blocked';
  report.error = String(e);
} finally {
  await Promise.allSettled(browsers.map(b => b.close()));
  await Promise.allSettled(servers.map(s => new Promise(resolveClose => s.close(resolveClose))));
  if (temp) await rm(temp, { recursive: true, force: true });
}
if (report.statuses.connected === 'failed' || report.statuses.denied === 'failed') report.status = 'failed';
console.log(JSON.stringify(report, null, 2));
if (report.status !== 'passed') process.exitCode = 1;
