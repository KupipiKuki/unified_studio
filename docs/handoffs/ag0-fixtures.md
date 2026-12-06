# AG0 baseline fixture corpus and real-UI procedure

**State** · Baseline fixture and reproduction procedure. Results are recorded in the [baseline preparation record](ag0-baseline.md).
**Repository / base** · `unified_studio` @ `702930b31a6ac157bcf1ddef52f7cde430cd9c1b`.
**Requirements** · US-002, US-004, US-008 procedures (within AG0 scope US-001, US-002, US-004, US-005, US-008).
**Inputs** · [AG0 handoff](ag0.md), [Cross-Studio handoff](cross-studio.md), [architecture](../architecture.md), [SysML verification trace](../../model/README.md).
**Rollback** · Remove the suite's fixture procedure and its link. Generated fixture directories can be discarded after use.

## 1. Pinned baseline (read-only)

Peers are used exactly as pinned in [cross-studio.md](cross-studio.md) §Baseline. Verify before every run; never modify a peer tree. Extraction, if a temp copy is needed, goes through Node `execFileSync('git', ['cat-file','blob', <id>])` capturing a Buffer — never a shell redirect.

| App | Local path (read-only) | Branch · commit | App blob (git) |
| --- | --- | --- | --- |
| Notebook Studio | `C:\Git\notebook_studio` | `wp/phase1` · `c5b76606cab0744fb2116a77a10fe8ae6b855b45` | `84342be6cd84f3ad312ac747aeb2d1c70e76a33c` |
| Notepad Studio | `C:\Git\notepad_studio` | `wp/phase2` · `f9e0dedc13b3902e617e8df8307acccbfcc91a49` | `3d4bda0f04634bf5feffa1876316a9f0e1084018` |
| Markdown Studio | `C:\Git\markdown_studio` | `main` · `cc35dcf872af4d696f65c2b342e33a9cd6dedd4f` | `567402aac4d087dd1695309fd2a561c8d033de9d` |

For each peer, verify that the checkout is clean and that both the commit and the path's blob match the pin. For example:

```text
git -C C:\Git\notebook_studio status --short
git -C C:\Git\notebook_studio rev-parse HEAD HEAD:scripts/notebook-studio.html
```

Serve the pinned blob's exact bytes even when a checkout or archive normalizes line endings. Verify an extracted copy with `git hash-object --no-filters <file>` (must equal the blob ID) and record the SHA-256 and byte count of the bytes served.

## 2. Environment record (template — fill at run time)

Host snapshot at authoring time for reproducibility only; re-record every run. Failed, blocked, skipped, and unrun checks keep that status; blocked is recorded separately from failed ([ag0.md](ag0.md) work 1).

| Field | Authoring-time snapshot | Per-run value |
| --- | --- | --- |
| OS | Windows 10.0.26300 | ______ |
| Node runtime | v24.20.0 | ______ |
| Browsers | Chromium / Firefox via Playwright | ______ + ______ |
| Playwright | `@playwright/test` ^1.65.1 (1.65.1 installed in each peer's `node_modules`) | ______ |
| Dependency access | peers carry `node_modules`; no fresh install required | ______ |
| Git eol config | `core.autocrlf=true` on this host; `unified_studio` has no `.gitattributes` | ______ |
| Test commands | see §8 reuse map | ______ |

## 3. Byte-safe fixture policy

1. Canonical source of every fixture is the generator embedded in §4. Do not store fixture bytes in the repository, do not round-trip them through an editor, and do not hand-edit generated files — regenerate instead. Regeneration is deterministic.
2. Use Node `fs.writeFileSync` with a buffer. Avoid shell text redirection for fixture or extraction bytes; it can change encoding or line endings. `\r\n` appears as explicit escapes inside JS string literals.
3. This host has `core.autocrlf=true` and `unified_studio` ships no `.gitattributes`; therefore line endings of any file written by an editor or git checkout are environment-dependent, while generated fixture bytes are exact. Expectations below always compare SHA-256 of served/opened bytes, never of working-tree copies.
4. Output roots: corpus `%TEMP%\opencode\ag0-fixtures\` (`files/`, `content/`, `manifest.json`, `provenance.json`); run evidence `%TEMP%\opencode\ag0-baseline\<run-id>\`. POSIX hosts use `$TMPDIR/opencode/...`.
5. Corpus integrity self-check: `manifest.json` is byte-stable; its SHA-256 is `288132873213351E545C210D6D65D7C5DB3D874F24D985E658D7C00569219EDD` (a content-derived generator property, not a measured app result). A run that cannot reproduce this manifest hash must stop and record blocked.

## 4. Generator (canonical, deterministic)

Save once outside the repo (e.g. `%TEMP%\opencode\ag0-fixtures-gen\generate-ag0-fixtures.mjs`) or paste to `node -`; run `node generate-ag0-fixtures.mjs [outputDir]`. Every fixture below is `Buffer.from(<bytes>, ...)` — no file on disk feeds it.

```js
// AG0 baseline fixture generator (synthetic corpus, deterministic, byte-exact).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const out = process.argv[2]
  || path.join(process.env.TEMP || process.env.TMP || '/tmp', 'opencode', 'ag0-fixtures');
const filesDir = path.join(out, 'files');
mkdirSync(filesDir, { recursive: true });

const FIXTURES = [
  { id: 'AG0-RT-01', file: 'files/ag0-rt-01-lf.txt', kind: 'file',
    bytes: Buffer.from('alpha\nbeta\ngamma\n', 'utf8'),
    notes: 'LF-only text with final newline (canonical baseline).' },
  { id: 'AG0-RT-02', file: 'files/ag0-rt-02-crlf.txt', kind: 'file',
    bytes: Buffer.from('alpha\r\nbeta\r\n', 'utf8'),
    notes: 'CRLF-only text; probes line-ending preservation on save.' },
  { id: 'AG0-RT-03', file: 'files/ag0-rt-03-mixed.txt', kind: 'file',
    bytes: Buffer.from('a\nb\r\nc', 'utf8'),
    notes: 'Mixed endings, no final newline; normalization-policy probe.' },
  { id: 'AG0-RT-04', file: 'files/ag0-rt-04-utf8bom.txt', kind: 'file',
    bytes: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('café\n', 'utf8')]),
    notes: 'UTF-8 with BOM; mirrors Notepad P17 BOM handling control.' },
  { id: 'AG0-RT-05', file: 'files/ag0-rt-05-latin1.txt', kind: 'file',
    bytes: Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]),
    notes: 'Latin-1 byte 0xE9 is invalid UTF-8; U+FFFD policy probe (P17).' },
  { id: 'AG0-RT-06', file: 'files/ag0-rt-06-utf16le.txt', kind: 'file',
    bytes: Buffer.from([0xff, 0xfe, 0x61, 0x00, 0x62, 0x00, 0x63, 0x00, 0x64, 0x00, 0x65, 0x00]),
    notes: 'UTF-16LE BOM "abcde"; decode-per-mark policy probe (P17).' },
  { id: 'AG0-RT-07', file: 'files/ag0-rt-07-emoji.txt', kind: 'file',
    bytes: Buffer.from('😀 مرحبا 🚀\n', 'utf8'),
    notes: 'Non-BMP emoji plus RTL Arabic run; surrogate and bidi probe.' },
  { id: 'AG0-RT-08', file: 'files/ag0-rt-08-binary.bin', kind: 'file',
    bytes: Buffer.from([0x00, 0xff, 0xfe, 0x80, 0x00]),
    notes: 'Non-decodable binary; refusal-with-feedback probe (P17).' },
  { id: 'AG0-RT-09', file: 'files/ag0-rt-09-large.txt', kind: 'file',
    bytes: Buffer.alloc(1024 * 1024, 0x41),
    notes: '1 MiB of "A"; within legacy open limits; startup/perf payload.' },
  { id: 'AG0-RT-10', file: 'files/ag0-rt-10-oversized.txt', kind: 'file',
    bytes: Buffer.alloc(3 * 1024 * 1024, 0x41),
    notes: '3 MiB of "A"; over Notepad open limit; refusal probe (P17).' },
  { id: 'AG0-RT-11', file: 'files/ag0-rt-11-md-no-final-newline.md', kind: 'file',
    bytes: Buffer.from('# AG0\n\nfinal line without newline', 'utf8'),
    notes: 'Markdown source, no final newline; save-reopen fidelity probe.' },
  { id: 'AG0-TF-01', file: 'content/ag0-tf-01-js.txt', kind: 'transfer', language: 'javascript',
    bytes: Buffer.from('console.log("AG0-BUS-MARKER");', 'utf8'),
    notes: 'JavaScript one-liner; Notebook-to-Notepad happy route payload.' },
  { id: 'AG0-TF-02', file: 'content/ag0-tf-02-html.txt', kind: 'transfer', language: 'html',
    bytes: Buffer.from('<p>AG0-HTML-MARKER</p>', 'utf8'),
    notes: 'HTML payload; XS-02 html/htmlmixed mode-mismatch probe.' },
  { id: 'AG0-TF-03', file: 'content/ag0-tf-03-md.txt', kind: 'transfer', language: 'markdown',
    bytes: Buffer.from('# AG0\n\nAG0-MD-MARKER body', 'utf8'),
    notes: 'Markdown tab payload; Notepad-to-Markdown route.' },
  { id: 'AG0-TF-04', file: 'content/ag0-tf-04-py.txt', kind: 'transfer', language: 'python',
    bytes: Buffer.from("print('AG0-PY-MARKER')", 'utf8'),
    notes: 'Python payload; fenced-snippet-to-Notebook route content.' },
  { id: 'AG0-TF-05', file: 'content/ag0-tf-05-js-crlf.txt', kind: 'transfer', language: 'javascript',
    bytes: Buffer.from('console.log(1);\r\nconsole.log(2);', 'utf8'),
    notes: 'CRLF inside transfer content; wire line-ending fidelity probe.' },
  { id: 'AG0-TF-06', file: 'content/ag0-tf-06-fence-md.txt', kind: 'transfer', language: 'markdown',
    bytes: Buffer.from('```python\nprint(\'AG0-FENCE-MARKER\')\n```', 'utf8'),
    notes: 'Fenced Python snippet; Markdown-to-Notebook fence-extraction route.' },
];

const manifest = FIXTURES.map(function (f) {
  return {
    id: f.id,
    path: f.file,
    kind: f.kind,
    language: f.language || null,
    bytes: f.bytes.length,
    sha256: createHash('sha256').update(f.bytes).digest('hex').toUpperCase(),
    notes: f.notes,
  };
});

mkdirSync(path.join(out, 'content'), { recursive: true });
for (const f of FIXTURES) writeFileSync(path.join(out, f.file), f.bytes);
writeFileSync(path.join(out, 'manifest.json'),
  JSON.stringify(manifest, null, 2) + '\n', 'utf8');

// Provenance is separate so manifest.json stays byte-stable across runs.
writeFileSync(path.join(out, 'provenance.json'), JSON.stringify({
  generator: 'generate-ag0-fixtures.mjs',
  node: process.version,
  runAtUtc: new Date().toISOString(),
}, null, 2) + '\n', 'utf8');

console.log(JSON.stringify(manifest, null, 2));
console.log('manifest sha256: ' +
  createHash('sha256').update(readFileSync(path.join(out, 'manifest.json')))
    .digest('hex').toUpperCase());
```

## 5. Corpus table (stable IDs · expected content identity)

SHA-256 is of the exact fixture bytes (content-derived; stable across hosts). Expectations cite the behavior of the pinned peers as recorded in [cross-studio.md](cross-studio.md) and the peer suites — they are expected outcomes to verify, not results measured here.

### 5.1 File round-trip fixtures (US-004; legacy round-trip procedure §6.2)

| ID | File | Bytes | SHA-256 | Expected outcome on pinned peers |
| --- | --- | ---: | --- | --- |
| AG0-RT-01 | `ag0-rt-01-lf.txt` | 17 | `4FDBC441EA7B546100E086AC1E4FC5AE6749B7314311C99DB05BE450ECA12996` | Opens; save+reopen reproduces identical bytes on apps with an LF-preserving policy; record any normalization |
| AG0-RT-02 | `ag0-rt-02-crlf.txt` | 13 | `98AB4D3AEAB1E120560E942E2DF6A0DB1147BF94BAFCF1590000FFB3C2B6FC80` | Notepad selected-CRLF policy preserves CRLF on native write and on download fallback (P11, `phase1-save-recovery.spec.js` L128/L162) |
| AG0-RT-03 | `ag0-rt-03-mixed.txt` | 6 | `FB129FC5B78B4080D40235BFB262C2D82B390E034A0C58ADBC06E61CE1E717B9` | Per-app normalization documented; no silent loss of visible content; missing final newline preserved or recorded |
| AG0-RT-04 | `ag0-rt-04-utf8bom.txt` | 9 | `4A11F1D25609535D67A4BAE1B4212AAE53569B08CBAE632034CC7EF5F70F4464` | Notepad preserves the UTF-8 BOM in the document and downloaded bytes with LF selected (P17) |
| AG0-RT-05 | `ag0-rt-05-latin1.txt` | 5 | `9E4EFED0FF1DBCF37240F82E1AAD6C763EB9331434D2B394A6441ABBBE3634EB` | Notepad baseline decodes 0xE9 to U+FFFD (`caf\uFFFD\n`, P17 L202); other apps must at least not crash and must be recorded |
| AG0-RT-06 | `ag0-rt-06-utf16le.txt` | 12 | `3F8D5528C455B6B9F89450E6CF06FFAE31A36DABA57C4934C789EF58120BEA1A` | Notepad baseline decodes per BOM mark with explicit notice (P17); re-save emits UTF-8 — record conversion |
| AG0-RT-07 | `ag0-rt-07-emoji.txt` | 21 | `B9A50415F5702B56B7C364DFF1E86E68BB23E3D4EBD0F558F4560A67748A9446` | Round-trip byte-identical in UTF-8 apps; RTL/bidi rendering noted, not scored |
| AG0-RT-08 | `ag0-rt-08-binary.bin` | 5 | `241BFA47730E162040740BCAE64F654D087270FD412954BAAA863A856C6AB8CD` | Notepad opens with an explicit binary warning and replacement characters (P17); record other peers' handling separately |
| AG0-RT-09 | `ag0-rt-09-large.txt` | 1048576 | `4E29AD18AB9F42D7C233500771A39D7C852B200BAF328FD00FBBE3FECEA1EB56` | Record acceptance and file-open timing separately from empty-workspace startup |
| AG0-RT-10 | `ag0-rt-10-oversized.txt` | 3145728 | `A57493C037EB3A8A86FF87072EDDE226110455CD7FDAB2F87BB4DF072F67FFB0` | Refused with "open limit" toast, no tab created, state untouched (Notepad P17 L260–275) |
| AG0-RT-11 | `ag0-rt-11-md-no-final-newline.md` | 33 | `DE495D0A8DDA91758D54D9FD263E9F39A8D6FB0F094C853FC006BB9825B78111` | Markdown Studio tab content preserved exactly; any appended final newline recorded as a fidelity deviation |

### 5.2 Transfer fixtures (XS routes; envelopes added at send time)

Content SHA-256 is of the `content` string bytes. Envelopes reuse the frozen wire contract: channel `gemini_studio_bus`, queue key `gemini_studio_transfer_queue_v1` (JSON array ≤10), v1 shape `{id,targetApp,title,language,content,timestamp}`; v2 shape adds `schemaVersion:2, senderApp, contentLength, expiresAt, ackRequested` (and acks are `{type:'ack'}` — never inserted by v1 peers). Build both with the `v1Message()`/`v2Message()` helpers in `notebook_studio/tests/phase4-d-studio-bus.spec.js` (L29–L57, verbatim in `Notebook_Studio_Phase4_Cross_Studio_Protocol.md` §2/§4); `id`/`timestamp` are per-run, so manifest identity is the content only.

| ID | Content bytes | SHA-256 | Language | Expected outcome (route-relevant) |
| --- | ---: | --- | --- | --- |
| AG0-TF-01 | 30 | `8EC9859B340E1B38C8CC42E416EE01E371BFE7D102F994221E20A9D1F108144C` | javascript | Notebook→Notepad: one new tab, byte-exact content (matches Addendum A `BUS-PROBE` control) |
| AG0-TF-02 | 22 | `4ABCD5D8ECACF453D92B9AD6CBF5A054F8B6047D795E4EBCF063433D3B24DCEB` | html | XS-02 known baseline: HTML arrives but editor mode must be HTML — pinned peers show the mismatch; record mode actually activated in both directions |
| AG0-TF-03 | 25 | `214BB759BF0BE554752865CFDEAA389AF5FD539FD0C216ACC7CA533EE8C6A192` | markdown | Notepad→Markdown: one new tab named `<title>.md` (appends `.md` if absent), language ignored by receiver |
| AG0-TF-04 | 22 | `93F90BC61DD162E7B448470B38F50957D0193E16C055C2C6CBA436896738D094` | python | Notebook receives a Python code cell |
| AG0-TF-05 | 32 | `12EE1C1B7D611D57ED278B27C344A9146F1BA46C76D9EF17302A3FDCEC75EDB5` | javascript | CRLF inside wire content must survive byte-exact; if an editor normalizes, record deviation |
| AG0-TF-06 | 39 | `34233F603E72E00B9FC6D97DC55338F44501D2E4329D4515C83526545E1A0A5B` | markdown | Markdown→Notebook fenced Python snippet arrives and lands in a Python cell (prior pinned result); fence markers themselves preserved in the tab route |

## 6. Real-UI baseline procedures

Prototype-only US-005 fixture `AG0-NB-INERT`: UTF-8 bytes of `print('inert AG0 notebook source')` without a final newline (34 bytes, SHA-256 `ffcad56c7f48475c8f6cc7ac5bf65f488df8b0ad91701dd790312f68cabc2769`). Transfer with `format: "notebook"` and `lineEndings: "none"`. Reopen as literal text, with execution disabled. This additional fixture does not change the baseline generator or its manifest.

All runs: fresh Chromium and Firefox contexts; one actual peer per UI test; a second receiving tab for duplicates; all three pinned apps served from one loopback HTTP origin for bus routes (`file://` never hosts a cross-app route — opaque origins). Standalone `file://` launch is a separate scenario per app. Windows and Linux both run the matrix; a platform unavailable now is a recorded blocker with impact ([ag0.md](ag0.md) exit criteria).

### 6.1 Standalone launch and startup (US-002; feeds AG0 work 1)

Run `node scripts/ag0-baseline-startup.mjs --help` for the startup measurement and output options. The startup probe loads each peer's default workspace; the corpus is for the document-open, round-trip, and transfer procedures below. Keep browser-scoped network denial separate from connected startup. Use a disposable profile for standalone launch and rollback rehearsal; preserve any original workspace and standalone file.

### 6.2 Legacy file round-trip (US-004)

Use fixtures appropriate to the app's supported formats. Open the manifest bytes through the real import or file-open entry point, save without edits, close and reopen, then compare bytes against §5.1. Run an edit-and-save check separately and compare with an explicitly constructed edited fixture. For Notebook's native `.nb` format, use its pinned S5-02 export/import/re-export control instead of expecting plain text to round-trip as a native document.

**Native picker / blocker treatment.** The File System Access dialog is Chromium-only, needs a secure context and a real user gesture, and Playwright cannot drive the OS dialog:

- Chromium + loopback HTTP: exercise the app's writable path with the labeled API-boundary writable double exactly as the peer suites do (`notebook_studio/tests/helpers.js` header: "Native File System Access picker/writable doubles … All other interactions drive the real application UI"). Record control type `picker-double`.
- Download-fallback save (anchor/Blob): fully real-UI on both browsers; compare downloaded bytes to expected.
- Firefox anywhere, or any run demanding the observed native dialog: status **blocked** (unsupported capability), not failed ([cross-studio.md](cross-studio.md) §Matrix: record unsupported capabilities as blocked).
- localStorage quota-denial double drives the save-failure and lost-ack observations (§6.4, XS-03).

### 6.3 Cross-Studio route matrix (US-002/004/008; feeds XS findings)

Run each route on unchanged pinned peers through the real UI. The existing Chromium probe `node tests/tools/bus-peer-probe.mjs <notebook-studio.html> <notepad-studio.html>` from the pinned Notebook repo serves verified blob copies on one loopback origin and tests its own JavaScript fixture. For other directions, fixtures, or Firefox, drive the corresponding UI as listed below. For protocol-level queue, acknowledgment, duplicate, and replay controls without live peers, reuse `npx playwright test tests/phase4-d-studio-bus.spec.js` from the pinned Notebook repo.

| Real UI route (cross-studio.md §Matrix) | Fixture | Receiver controls |
| --- | --- | --- |
| Notebook cell → Notepad | AG0-TF-01, AG0-TF-02, AG0-TF-05 | Cell **Send to Notepad**; compare tab count, content, configured and actual editor mode, and queue |
| Notepad tab/selection → Notebook | AG0-TF-01, AG0-TF-02 | **Send To → Notebook Studio Cell**; compare cell source and language (XS-02) |
| Notepad tab/selection → Markdown | AG0-TF-03 | **Send To → Markdown Studio**; check one new tab, source, and `.md` name |
| Markdown tab/fenced snippet → Notepad | AG0-TF-03, AG0-TF-06 | **To Notepad++** for the full tab or the fence's own Notepad control; compare tab title, source, and mode |
| Markdown fenced snippet → Notebook | AG0-TF-06 (or AG0-TF-04 inside a Python fence) | Fence's **Run in Notebook** transfer button; compare source in the raw fence, preview, and received cell separately, then record language and execution count; repeat quota case for XS-03 |

Per-route observation checklist (record every field for each run):

1. destination app correct (no stray insertion in a third open view);
2. content byte-exact vs §5.2 SHA-256 (post-receiver editor normalization deviations recorded);
3. language/mode actually activated (XS-02: `html` vs `htmlmixed`, python cell vs markdown cell);
4. insert count = 1; second receiving tab → duplicates counted;
5. sender status string verbatim (`Sent …` unconditional on v1; `Queued for <TARGET> (not yet acknowledged)` for v2 sender vs v1 peer; never `Delivered` without ack);
6. focus replay → still 1 insert (probe already asserts; extend to each route);
7. reload receiver → still 1 insert, queue drained `[]` or entry pending-retryable (XS-03 divergence);
8. acknowledgment supported and observed? (pinned v1 peers cannot send protocol acknowledgments; record the actual behavior);
9. browser/OS/origin + all four repo revisions (unified base, app, peers).

### 6.4 Failure, replay, ack observations linked to XS controls

- **XS-01** is CI-side (Notebook Linux workflow); this corpus supplies its re-run fixtures unchanged — reference only.
- **XS-02**: run HTML transfers both directions with AG0-TF-02 on Chromium and Firefox; expect exact source preserved AND HTML mode activated to close; record the mismatch as the baseline failure.
- **XS-03**: with the quota-denial double, send a Notebook-cell payload (AG0-TF-04), force the workspace write to fail after queue removal; expect pending/retryable state, no successful ack toast, restore storage, retry → exactly one durable cell after reload. Prior pinned baseline lost the cell after an ack — record the replay outcome verbatim.
- Ack-loss and duplicate-broadcast observations use the S5-17…S5-22 shapes; timing-sensitive retry/failure scenarios stay separate from happy-path rows.

## 7. Result log schema (fill at run time; no results in this document)

`runId · reqId · fixtureId · scenario · candidateRepo+commit · appBlob+ servedSha256 · peerRepo+commit+blob · browser+version · os · origin(file|http) · controlKind(real-ui|picker-double|quota-double|probe) · commandOrAction · expected · observed · status(pass|fail|blocked|skipped|unrun) · evidencePath · notes`

Statuses are sticky: a failed, blocked, skipped, or unrun check keeps that status in the phase record; the Architect links evidence. Scores, weights, and thresholds are agreed separately before scoring ([ag0.md](ag0.md) work 2) and are out of scope here.

## 8. Existing peer control reuse map (all read-only)

| Control | Location | Reused for |
| --- | --- | --- |
| `node tests/tools/bus-peer-probe.mjs <nb> <notepad>` | `C:\Git\notebook_studio` | §6.3 JavaScript control, sender status, focus replay, queue drain |
| `npx playwright test tests/phase4-d-studio-bus.spec.js` | `C:\Git\notebook_studio` | v1/v2 queue, ack, duplicate, replay protocol rows S5-17…22 |
| `npx playwright test tests/phase1-split-encoding.spec.js` | `C:\Git\notepad_studio` | RT-04/05/06/08/10 expectations (P17) |
| `npx playwright test tests/phase1-save-recovery.spec.js` | `C:\Git\notepad_studio` | RT-02 CRLF save policy (P11) |
| `npx playwright test tests/phase1-rollback.spec.js` | `C:\Git\notebook_studio` | §6.1 rollback rehearsal, baseline blob `d0dddc01…` |
| SM-03 bus test, `tests/phase1.spec.js`; bus case in `tests/phase5.spec.js` | `C:\Git\markdown_studio` | Markdown receiver routes; documents `file://` skip rule |
| Helpers: `seedStorage`, HTTP app server, egress counter, picker doubles | `C:\Git\notebook_studio\tests\helpers.js` | Notebook test setup and §6.2 picker doubles |
| Wire contract + v2 compatibility rules | `docs/remediation/Notebook_Studio_Phase4_Cross_Studio_Protocol.md` (notebook repo) | envelope shapes, ack rules, drift rule |

Run `node scripts/check-foundation.mjs` to check the local documentation links and requirement trace.
