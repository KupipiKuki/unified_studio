# AG0 prototype — Python loopback service (mode `python`)

Secondary-coder deliverable for [the AG0 prototype handoff](../../../docs/handoffs/ag0-prototype.md),
implementing the fixed shared interface in [contract.md](../contract.md) against requirements
**US-001, US-004, US-005, US-008** (scope slice; US-002/peer launch and browser UI belong to the
launcher/shell owners). Disposable comparison code; the production contract is MG1 work.

Owned path: `prototypes/ag0/python/` only.

## Files

| File | Purpose |
| --- | --- |
| `server.py` | Stdlib-only CPython 3.14 service: version-1 operations, defenses, faults, persistence. |
| `selftest.py` | Stdlib-only behavioral self-test harness (HTTP subprocess drives, synthetic fixtures). |

## Run (fixed CLI, unchanged from the contract)

```text
python prototypes/ag0/python/server.py --workspace <existing-scratch-dir> --peer-origin <loopback-url>
```

- Binds IPv4 `127.0.0.1` on an ephemeral port; prints exactly one readiness line
  `{"origin":"http://127.0.0.1:<port>"}` to **stdout** after listening. All traffic logs go to **stderr**.
- Serves `../shell/index.html` at `/` and `../shell/app.js` at `/app.js` (byte pass-through, `no-store`).
- `GET /config.json` → `{"version":1,"mode":"python","peerOrigin":<echo>,"sessionToken":<per-run random>}`.
- Shutdown: Ctrl+C (SIGINT), SIGTERM (POSIX), SIGBREAK (Windows `CTRL_BREAK_EVENT`, used by
  harnesses with `CREATE_NEW_PROCESS_GROUP`), or stdin EOF when the launcher sets
  `AG0_EXIT_ON_STDIN_CLOSE=1` (operational contract addition; the stdin monitor calls
  `server.shutdown()` from its own thread, never from the `serve_forever` thread). Exit code 0.
- Exit code 2 with a stderr `fatal:` line (never a readiness line) for: missing/invalid CLI args,
  nonexistent/file/workspace-is-a-link roots, non-`http://127.0.0.1[:port]` peer origins,
  unwritable roots, and corrupt or non-ordinary `.ag0-transfers.json`.

Test-only hooks (not part of the shared CLI; never relax auth or write scope):
`AG0_SHELL_DIR` overrides the shell directory; `AG0_EXIT_ON_STDIN_CLOSE=1` enables stdin-EOF exit.

## Version-1 operations and statuses

| Operation | Success | Errors |
| --- | --- | --- |
| `POST /api/v1/transfer` `{version:1,transferId,document}` | `200 {version:1,status:"committed",transferId,document}` after durable commit; byte-stable replays | `409 {error:"conflict"}`, `400 {error:"bad-request",detail}`, `413`, `415`, `401`, `403`, `507 {error:"storage-limit"}` |
| `GET /api/v1/document?transferId=…` | `200` committed record (identical JSON to the POST result) | `404 {error:"not-found"}` absent **or pending**, `400` |
| `POST /api/v1/save` `{version:1,name,bytesBase64}` | `200 {version:1,status:"saved",name}` only after atomic replace | `503 {error:"save-failed"}` (fault), `400`, `403` (link/outside-root) |
| `GET /api/v1/file?name=…` | `200 {version:1,name,bytesBase64}` | `404 {error:"not-found"}`, `400`, `403` |
| `GET /config.json` | `200` config | `403` Host/Origin |
| `GET /`, `/app.js` | `200` shell bytes (missing shell files → `404 {error:"not-found"}`) | `403` Host/Origin |

Runner-only faults (transfer): `fault:"defer"` persists pending and returns
`202 {version:1,status:"pending",transferId}` (record hidden from `GET document`); `fault:"drop-ack"`
commits durably then closes the connection with **no response** — a retry without a fault replays the
same committed record and never creates a second entry. Save: `fault:"fail-save"` answers
`503 {error:"save-failed"}` **before any filesystem replacement** (original bytes intact, no partial
file, no temp leftovers). Once committed, a faulted replay returns the committed record (faults only
decide the first successful write path).

## Contract defenses implemented

- `Host` must equal the exact `127.0.0.1:<port>` (DNS-rebinding guard); any mismatched `Origin` → 403;
  POST requires the shell origin exactly; all `/api/` requests require the per-run `X-AG0-Session`
  token (constant-time compare); no CORS headers anywhere; unknown `/api/*` routes 404/405/501 with JSON.
- `POST`/`GET` version-1 operations only. Any other method is routed through the
  full Host/Origin/session guard instead of the `BaseHTTPRequestHandler` `501`
  short-circuit (QA round-2 correction F-C): known operation + valid session →
  `405 method-not-allowed`; missing/invalid session → `401 unauthorized` first;
  unknown path → `404 not-found`. A closing response on such a request discards a
  declared body with the same byte/time bound before answering; if any request body
  would remain unread at response time, the response declares `Connection: close`
  instead of risking keep-alive framing.
- Save payloads are validated as UTF-8 **before** any filesystem replacement
  (QA round-2 correction F-D, mirroring the service's transfer path and the Node
  service): non-UTF-8 `bytesBase64` → `400 bad-request` (detail `save-utf8`), no file
  created, existing workspace bytes untouched; valid UTF-8 (multi-byte, CRLF) saves
  and reloads verbatim.
- Document validation per contract v2: `[A-Za-z0-9_-]{1,64}` ids, revisions capped at
  `9007199254740991` (JS safe max), `format` matching `[A-Za-z0-9._-]{1,32}`, exact key set,
  `encoding:"utf-8"`, explicit `lf|crlf|none`, canonical padded base64 decoding to valid UTF-8.
  Original bytes/metadata are stored and replayed verbatim.
- `transferId` additionally rejects the reserved ids `__proto__`, `constructor`, `prototype`
  on POST and GET (same rule as the Node service; QA correction F3).
- Workspace: only the CLI scratch root is writable; names must match
  `^ag0-[A-Za-z0-9_-]+\.(txt|md)$` (no dots in the stem; QA correction F4, same charset as the Node
  service). No component of the root path may be a symlink/junction/reparse point (checked at start-up
  and re-validated per API request plus per state/save write/read; the resolved identity must still
  equal the approved path). **Disclosed limit:** these checks are check-then-use, so they fail closed
  against accidental or single-step link swaps, not against an actively racing local user who can
  mutate the approved tree between the check and the syscall (stdlib offers no handle-relative
  `O_NOFOLLOW` open on Windows). Link targets are refused; containment is re-checked via normalized
  realpaths (case-folded on Windows).
- The start-up writability probe uses an exclusive random name (`.ag0-probe-*`, removed immediately);
  it never creates, truncates, or deletes the legacy fixed `.ag0-write-probe` or any other pre-existing
  entry (auditor correction; the old probe clobbered such files).
- Hidden state files `.ag0-transfers.json` (and temp prefix `.ag0-tmp-`) are service-reserved and not
  reachable through the name API; the state file is verified to be an ordinary, non-reparse file
  before every load/rewrite; corrupt or tampered state fails startup (exit 2) rather than silently
  discarding evidence.
- JSON bodies capped at 128 KiB (`413`), POST bodies must be `application/json` (`415`). On every
  rejection that closes the connection, the still-unread body is discarded within a strict budget
  (≤ 256 KiB, ≤ 1.5 s per read, ≤ 5 s total) **before** the response is written, and any response that
  closes carries an explicit `Connection: close` header (QA corrections F1/F2). Without the bounded
  drain Windows resets the close with queued receive data and swallows the 413; without the header a
  keep-alive client reuses a dead socket. Ordinary successful requests keep working keep-alive.
- Serialized transfer journal capped at 8 MiB (contract v2): the size check runs before the atomic
  replacement and neither file nor memory state changes on overflow (`507 storage-limit`, previous
  state intact, including for `defer`). Restart reads the file with the same bound — a journal above
  8 MiB fails startup (exit 2) and a journal between 128 KiB and 8 MiB loads correctly (auditor
  correction of the old `MAX_BODY + 1` truncated read).
- Atomic durable replacement: temp file → `fsync` → `os.replace` (+ directory fsync on POSIX) for
  both workspace saves and the transfer journal; a failed/restarted write leaves the previous bytes
  intact and pending transfers retryable (three contract interruption points).
- Threading model: `ThreadingHTTPServer` with one store lock serializing all state/file mutations and
  replays. **No worker execution endpoint** (US-005): `/api/v1/execute` deliberately 404s and nothing
  runs stored Notebook sources.

## Self-test

```text
python prototypes/ag0/python/selftest.py [--keep]
```

Spawns real `server.py` subprocesses against scratch workspaces under
`%TEMP%\opencode\ag0-py-selftest\<stamp>\` (approved temp area), drives every endpoint over HTTP with
synthetic data reconstructed in memory (AG0-TF-03 transfer bytes, AG0-RT-02 CRLF save bytes, corpus
SHA-256 identities), and covers: fixed CLI validation, exact readiness line, stdout purity, shutdown
signals + stdin-EOF exit, shell serving (stub dir and the real neighboring shell), Host/Origin/session/
CORS defenses, full transfer/save/document/file semantics, the three runner faults, name and link
rejection, hidden-state protection, concurrency (6 parallel transfers), and hard-kill restart
durability. The QA-correction round added: **D10** staggered raw-socket oversized POST (declared just
over 128 KiB) must be answered with a clean `413` + `Connection: close` + FIN, never a reset; **D11**
error closes announce `Connection: close`, the raw stream ends in FIN, and the follow-up request on
the client succeeds; **D12** ordinary keep-alive success requests still reuse one socket; **D13**
reserved `transferId`s refused on POST+GET with nothing persisted; E4 now pins the contract-v2 name
rule (dotted stem refused, long plain stem accepted); D6 pins the revision ceiling. The audit round
added **H1** non-destructive start-up write probe (pre-existing files intact, no leftovers),
**H2** symlink/junction refusal in an intermediate `--workspace` component, **H3** runtime root
revalidation (link swapped over the approved root → API 403, decoy untouched, service alive),
**H4** journal > 128 KiB surviving restart, **H5** 8 MiB journal cap answering `507 storage-limit`
with the journal byte-identical. The round-2 correction added: **D14** unsupported methods
(PUT/DELETE/OPTIONS/PATCH/TRACE) pass the standard guards — `401` unauthenticated, `405` after
auth on known operations, `404` unknown paths, no `501`, raw PUT-with-body answered by a clean
close (F-C); **E10** non-UTF-8 save payloads refused `400` before replacement with existing files
intact and valid UTF-8 round-trips preserved (F-D); D-405 now pins `405` (previously `501`-tolerant).
Exit code 0 ⇔ no FAIL. `--keep` retains scratch evidence.

## Evidence (this contribution, corrections included)

- Repository: `C:\Git\unified_studio` @ base `702930b31a6ac157bcf1ddef52f7cde430cd9c1b`; all changes
  stay under `prototypes/ag0/python/` (working tree; uncommitted per phase instructions). Prototype
  sources were blob-identical to the reviewed candidate `cb2ba6b` before this revision.
- Original run (pre-correction): 38/38 PASS on Windows, 2026-12-05/06. Independent QA later observed
  the historical **D7 FAIL on Windows at `cb2ba6b`** (`ConnectionAbortedError WinError 10053`,
  QA artifact `win-selftest.log`, kept as-is); the race is host/timing-dependent and reproduced as
  **D10** deterministically (staggered sends).
- Correction runs at this revision (raw outcomes):
  - `selftest.py`: Windows (CPython 3.14.6) `counts: PASS=47`; WSL2 Ubuntu (CPython 3.14.4)
    `counts: PASS=47`.
  - Same extended selftest against the `cb2ba6b` worktree: `FAIL=10, PASS=37` on **both** platforms
    (D6, D10, D11, D13, E4, H1–H5) — the new checks discriminate exactly the QA/auditor findings.
  - Shared `verify.mjs`: Windows 33 pass / 0 fail / 2 blocked (`EPERM` linked-save-target, unchanged
    environment limit) / 1 unrun (static-mode by construction); WSL2 35 pass / 0 fail / 1 unrun.
  - QA-owned probes re-run against this tree: `probe-service.mjs` python 35/35 (was 23/35) and node
    35/35 on both platforms; `probe-http.mjs` python 5/5 (H3 was failing) and node 5/5 on both
    platforms; `probe-rollback.mjs` 22/22 (Windows). Targeted repro `ag0-repro.mjs`: 24/24 (Windows
    and WSL2). Artifacts: `C:\Users\jmc53\AppData\Local\Temp\opencode\ag0-fix-2026-12-06\`.
- Round-2 correction run (F-C unsupported methods / F-D save UTF-8, working copy over frozen
  candidate `72fbad0`):
  - `selftest.py` (now 49 checks incl. D14/E10 and a 501-free D-405): Windows `PASS=49`, WSL2
    `PASS=49`, exit 0. Against the frozen `72fbad0` sources the same suite gives `FAIL=3, PASS=46`
    on Windows (D-405, D14, E10 — with raw evidence of the old `501`, the timed-out raw PUT, and
    the non-UTF-8 file written plus existing bytes clobbered).
  - QA round-2 probes re-run (unmodified, outside the candidate): `qa2-utf8.mjs` python 4/4 both
    platforms (was 2/4); `qa2-parity.mjs` python: `method-put-on-save`/`method-put-on-transfer` →
    `405 method-not-allowed`, `method-put-on-save-nosession`/`trace` → `401 unauthorized` first,
    `b64-non-utf8` → `400 bad-request`, unknown ops → `404` (both platforms); `qa2-framing.mjs`
    python 11/11 both platforms; round-1 `probe-service.mjs` python 35/35 and `probe-http.mjs`
    python 5/5 both platforms retained; `ag0-repro.mjs` 24/24 (Windows) retained.
  - Shared `verify.mjs` at this tree: python and static modes fully pass on both platforms,
    including the new `Unsupported methods use the shared error after session validation` check and
    the non-UTF-8 save assertion inside `US-004 preserve CRLF and original file on failed save`;
    Windows python run = pass with 2 environment-blocked linked-file controls, 1 static unrun. The
    single remaining verifier failure on both platforms is the **node** mode unsupported-method row
    (frozen Node answers `405` before session validation; contract requires `401` first) — Node
    parity is the primary coder's lane, listed here as observation only.
  - Artifacts: `C:\Users\jmc53\AppData\Local\Temp\opencode\ag0-fix-2026-12-06\r3-*.{json,log}`.
- Model disclosure (role: coder on assigned paths): provider `alibaba-token-plan`, model
  `qwen3.8-flash` (Qwen3.8 Flash); original implementation 2026-12-05/06 and the F1–F4 + audit
  correction round 2026-12-06 were produced in that model's sessions.
