import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const siblingRoot = fileURLToPath(new URL('../../../', import.meta.url));
export const pins = [
  ['notepad', 'f9e0dedc13b3902e617e8df8307acccbfcc91a49', '3d4bda0f04634bf5feffa1876316a9f0e1084018'],
  ['markdown', 'cc35dcf872af4d696f65c2b342e33a9cd6dedd4f', '567402aac4d087dd1695309fd2a561c8d033de9d'],
  ['notebook', 'c5b76606cab0744fb2116a77a10fe8ae6b855b45', '84342be6cd84f3ad312ac747aeb2d1c70e76a33c'],
];

export function pinnedPeers(root) {
  return pins.map(([app, commit, blob]) => {
    const repo = resolve(root, `${app}_studio`);
    const bytes = execFileSync('git', ['-C', repo, 'cat-file', 'blob', `${commit}:scripts/${app}-studio.html`]);
    const hash = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    if (hash !== blob) throw new Error(`${app}: expected pinned blob ${blob}, got ${hash}`);
    return { app, commit, blob, bytes };
  });
}

async function startHttp(routes) {
  const server = createServer((request, response) => {
    if (request.headers.host !== `127.0.0.1:${server.address().port}`) {
      response.writeHead(403).end();
      return;
    }
    const asset = request.method === 'GET' && routes.get(request.url);
    if (!asset) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': asset.type, 'X-Content-Type-Options': 'nosniff' }).end(asset.bytes);
  });
  await new Promise((ready, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', ready);
  });
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((ready, reject) => {
      server.close(error => error ? reject(error) : ready());
      server.closeIdleConnections();
    }),
  };
}

async function startStatic(peerOrigin) {
  const [html, script] = await Promise.all([
    readFile(new URL('./shell/index.html', import.meta.url)),
    readFile(new URL('./shell/app.js', import.meta.url)),
  ]);
  return startHttp(new Map([
    ['/', { bytes: html, type: 'text/html; charset=utf-8' }],
    ['/app.js', { bytes: script, type: 'text/javascript; charset=utf-8' }],
    ['/config.json', {
      bytes: JSON.stringify({ version: 1, mode: 'static', peerOrigin }),
      type: 'application/json; charset=utf-8',
    }],
  ]));
}

async function startService(mode, workspace, peerOrigin, python) {
  const script = mode === 'node' ? './node/server.mjs' : './python/server.py';
  const child = spawn(mode === 'node' ? process.execPath : python, [
    fileURLToPath(new URL(script, import.meta.url)),
    '--workspace', resolve(workspace), '--peer-origin', peerOrigin,
  ], {
    env: { ...process.env, AG0_EXIT_ON_STDIN_CLOSE: '1', PYTHONDONTWRITEBYTECODE: '1' },
    stdio: ['pipe', 'pipe', 'inherit'],
    windowsHide: true,
  });
  let spawnError;
  child.on('error', error => { spawnError = error; });
  child.stdin.on('error', () => {});
  const exited = new Promise(ready => child.once('close', (code, signal) => ready({ code, signal })));
  const lines = createInterface({ input: child.stdout });
  try {
    const first = await Promise.race([
      new Promise(ready => lines.once('line', ready)),
      exited.then(() => { throw spawnError ?? new Error(`${mode} exited before readiness`); }),
      delay(10000, null, { ref: false }).then(() => { throw new Error(`${mode} readiness timed out`); }),
    ]);
    const { origin } = JSON.parse(first);
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw new Error(`${mode} returned an invalid readiness origin`);
    let closing;
    return {
      origin,
      close() {
        closing ??= (async () => {
          child.stdin.end();
          const result = await Promise.race([exited, delay(5000, null, { ref: false })]);
          if (!result) {
            child.kill();
            await exited;
            throw new Error(`${mode} did not shut down after stdin closed`);
          }
          if (result.code !== 0) throw new Error(`${mode} stopped with ${result.signal ?? result.code}`);
        })();
        return closing;
      },
    };
  } catch (error) {
    child.kill();
    await exited;
    throw error;
  } finally {
    lines.close();
    child.stdout.resume();
  }
}

export async function startPrototype({ mode, workspace, root = siblingRoot, python = 'python' }) {
  if (!['static', 'node', 'python'].includes(mode)) throw new Error('Mode must be static, node, or python');
  if (mode !== 'static' && !workspace) throw new Error('A service requires --workspace with an existing scratch directory');

  const peers = pinnedPeers(root);
  const peerServer = await startHttp(new Map(peers.map(({ app, bytes }) => [
    `/${app}.html`, { bytes, type: 'text/html; charset=utf-8' },
  ])));
  try {
    const shell = await (mode === 'static'
      ? startStatic(peerServer.origin)
      : startService(mode, workspace, peerServer.origin, python));
    return {
      origin: shell.origin,
      peerOrigin: peerServer.origin,
      async close() {
        try {
          await shell.close();
        } finally {
          await peerServer.close();
        }
      },
    };
  } catch (error) {
    await peerServer.close();
    throw error;
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      mode: { type: 'string', default: 'static' },
      workspace: { type: 'string' },
      root: { type: 'string' },
      python: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log('Usage: node prototypes/ag0/launch.mjs [--mode static|node|python] [--workspace <existing-scratch-directory>] [--root <sibling-checkouts>] [--python <executable>]');
    return;
  }

  const app = await startPrototype(values);
  console.log(JSON.stringify({ mode: values.mode, origin: app.origin, peerOrigin: app.peerOrigin }));
  let closing = false;
  const stop = async () => {
    if (closing) return;
    closing = true;
    try {
      await app.close();
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
