import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const requirements = readFileSync(join(root, 'model/unified-studio.sysml'), 'utf8');
const trace = readFileSync(join(root, 'model/README.md'), 'utf8');
const modelIds = [...requirements.matchAll(/^\s*requirement <'(US-\d+)'>/gm)].map(match => match[1]);
const traceRows = [...trace.matchAll(/^\| (US-\d+) \| \[[^\]]+\]\(([^)]+)\)/gm)];
const traceIds = traceRows.map(match => match[1]);

if (
  modelIds.length === 0 ||
  new Set(modelIds).size !== modelIds.length ||
  new Set(traceIds).size !== traceIds.length ||
  modelIds.length !== traceIds.length ||
  modelIds.some(id => !traceIds.includes(id))
) {
  throw new Error('Each modeled requirement must have exactly one verification trace row.');
}

for (const [, id, handoff] of traceRows) {
  const contents = readFileSync(resolve(root, 'model', handoff), 'utf8');
  if (!new RegExp(`\\b${id}\\b`).test(contents)) {
    throw new Error(`${id} is missing from its verification handoff ${handoff}.`);
  }
}

const files = ['README.md', 'AGENTS.md', 'model/README.md'];
for (const directory of ['docs', '.opencode/agents', '.opencode/commands', '.opencode/skills']) {
  for (const entry of readdirSync(join(root, directory), { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(relative(root, join(entry.parentPath, entry.name)));
    }
  }
}

for (const file of files) {
  const from = join(root, file);
  const contents = readFileSync(from, 'utf8');
  for (const [, link] of contents.matchAll(/\[[^\]\n]+\]\(([^)\s]+)\)/g)) {
    if (/^(\w+:|#)/.test(link)) continue;
    const target = resolve(dirname(from), link.split('#', 1)[0]);
    const location = relative(root, target);
    if (location.startsWith('..') || !existsSync(target)) {
      throw new Error(`${file} links to a missing or external path: ${link}`);
    }
  }
}

console.log(`Verified ${modelIds.length} SysML requirement traces and local links in ${files.length} documents.`);
