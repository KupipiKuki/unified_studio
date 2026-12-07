import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { release } from 'node:os';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { parseContract } from '../contracts/v1/index.ts';

const { values } = parseArgs({
  options: {
    'peer-root': { type: 'string' },
    help: { type: 'boolean' },
  },
});
if (values.help || !values['peer-root']) {
  console.log('Usage: node scripts/check-contracts.mjs --peer-root <parent-of-pinned-peer-checkouts>');
  process.exit(values.help ? 0 : 2);
}

const pins = {
  notepad: ['f9e0dedc13b3902e617e8df8307acccbfcc91a49', '3d4bda0f04634bf5feffa1876316a9f0e1084018'],
  markdown: ['cc35dcf872af4d696f65c2b342e33a9cd6dedd4f', '567402aac4d087dd1695309fd2a561c8d033de9d'],
  notebook: ['c5b76606cab0744fb2116a77a10fe8ae6b855b45', '84342be6cd84f3ad312ac747aeb2d1c70e76a33c'],
};
const types = ['document', 'workspace', 'transfer', 'error', 'capability'];
const fixturePath = new URL('../contracts/fixtures/manifest.json', import.meta.url);
const contractPath = new URL('../contracts/v1/index.ts', import.meta.url);
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fixtureFile = readFileSync(fixturePath);
const entries = JSON.parse(fixtureFile.toString('utf8'));
const report = {
  suiteRevision: execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: new URL('../', import.meta.url),
    encoding: 'utf8',
  }).trim(),
  environment: { platform: process.platform, osRelease: release(), node: process.version },
  sourceSha256: {
    contract: digest(readFileSync(contractPath)),
    fixtures: digest(fixtureFile),
    fixtureRecords: digest(JSON.stringify(entries)),
  },
  checks: [],
};

function check(name, run) {
  try {
    report.checks.push({ name, status: 'pass', detail: run() });
  } catch (error) {
    report.checks.push({ name, status: 'fail', detail: error.message });
  }
}

for (const [app, [commit, expectedBlob]] of Object.entries(pins)) {
  const name = `Pinned ${app} source`;
  const repo = resolve(values['peer-root'], `${app}_studio`);
  let bytes;
  try {
    bytes = execFileSync('git', ['-C', repo, 'cat-file', 'blob', `${commit}:scripts/${app}-studio.html`], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    report.checks.push({ name, status: 'blocked', detail: error.stderr?.toString().trim() || error.message });
    continue;
  }
  check(name, () => {
    const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    assert.equal(blob, expectedBlob);
    return { commit, blob };
  });
}

const fixtureIds = new Set();
const coverage = new Set();
assert.ok(Array.isArray(entries) && entries.length > 0, 'Fixture manifest must contain an array of entries');
for (const fixture of entries) {
  check(`Fixture ${fixture?.id ?? '(missing id)'}`, () => {
    assert.deepEqual(Object.keys(fixture).sort(), ['app', 'expect', 'id', 'record']);
    assert.match(fixture.id, /^[A-Za-z0-9_-]+$/);
    assert.ok(!fixtureIds.has(fixture.id), 'Duplicate fixture ID');
    fixtureIds.add(fixture.id);
    assert.ok(Object.hasOwn(pins, fixture.app), 'Expected a pinned legacy app profile');
    assert.ok(['valid', 'invalid-contract', 'unsupported-version'].includes(fixture.expect));
    const original = structuredClone(fixture.record);
    if (fixture.expect !== 'valid') {
      assert.throws(() => parseContract(fixture.record), { code: fixture.expect });
      assert.deepEqual(fixture.record, original, 'Rejected input was mutated');
      return { app: fixture.app, expected: fixture.expect };
    }
    const parsed = parseContract(fixture.record);
    assert.deepEqual(parsed, original, 'Validation changed the record');
    assert.deepEqual(JSON.parse(JSON.stringify(parsed)), original, 'JSON round trip changed the record');
    assert.deepEqual(fixture.record, original, 'Input was mutated');
    coverage.add(`${fixture.app}:${parsed.kind}`);
    const source = parsed.kind === 'document' ? parsed.source : parsed.document?.source;
    const bytes = source?.kind === 'text' ? Buffer.from(source.text, 'utf8') :
      source?.kind === 'bytes' ? Buffer.from(source.bytesBase64, 'base64') : undefined;
    return { app: fixture.app, kind: parsed.kind, bytes: bytes?.length, sha256: bytes && digest(bytes) };
  });
}

check('Coverage includes all contract kinds and pinned app profiles', () => {
  const pairs = [...coverage].map((pair) => pair.split(':'));
  assert.deepEqual([...new Set(pairs.map(([app]) => app))].sort(), Object.keys(pins).sort());
  assert.deepEqual([...new Set(pairs.map(([, kind]) => kind))].sort(), [...types].sort());
  return pairs.map(([app, kind]) => `${app}:${kind}`).sort();
});

check('Nested document and error records validate their own discriminator and version', () => {
  const document = {
    schemaVersion: 1,
    kind: 'document',
    id: 'mg1-envelope-probe',
    revision: 1,
    dirty: false,
    format: 'markdown',
    source: { kind: 'text', text: 'plain data', encoding: 'utf-8', lineEndings: 'none' },
  };
  const transfer = {
    schemaVersion: 1,
    kind: 'transfer',
    transferId: 'mg1-envelope-transfer',
    sourceApp: 'notepad',
    targetApp: 'markdown',
    document,
    status: 'pending',
  };
  assert.throws(() => parseContract({ ...transfer, document: { ...document, schemaVersion: 2 } }), {
    code: 'unsupported-version', path: '$.document.schemaVersion',
  });
  assert.throws(() => parseContract({ ...transfer, document: { ...document, kind: 'workspace' } }), {
    code: 'invalid-contract', path: '$.document.kind',
  });
  const failed = {
    ...transfer,
    status: 'failed',
    error: { schemaVersion: 2, kind: 'error', code: 'transfer-failed', message: 'Synthetic rejection', retryable: true },
  };
  assert.throws(() => parseContract(failed), { code: 'unsupported-version', path: '$.error.schemaVersion' });
});

check('Non-JSON optional values and sparse capabilities are rejected', () => {
  assert.throws(() => parseContract({
    schemaVersion: 1, kind: 'workspace', status: 'approved', workspaceId: 'mg1-scratch', relativePath: undefined,
  }), { code: 'invalid-contract' });
  assert.throws(() => parseContract({
    schemaVersion: 1, kind: 'capability', app: 'notepad', formats: Array(1), canSend: true,
    canReceive: true, acknowledgment: 'none', execution: 'disabled',
  }), { code: 'invalid-contract' });
});

check('Tab-indented CRLF Notebook source is preserved as data', () => {
  const input = {
    schemaVersion: 1,
    kind: 'document',
    id: 'mg1-indented-cell',
    revision: 1,
    dirty: false,
    format: 'notebook',
    language: 'python',
    source: { kind: 'text', text: 'if True:\r\n\tprint("résumé")\r\n', encoding: 'utf-8', lineEndings: 'crlf' },
  };
  const parsed = parseContract(input);
  assert.deepEqual(parsed, input);
  return { sha256: digest(Buffer.from(parsed.source.text, 'utf8')) };
});

console.log(JSON.stringify(report, null, 2));
if (report.checks.some(({ status }) => status !== 'pass')) process.exitCode = 1;
