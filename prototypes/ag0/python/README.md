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
| `POST /api/v1/transfer` `{version:1,transferId,document}` | `200 {version:1,status:"committed",transferId,document}` after durable commit; byte-stable replays | `409 {error:"conflict"}`, `400 {error:"bad-request",detail}`, `413`, `415`, `401`, `403` |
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
- Document validation per contract: `[A-Za-z0-9_-]{1,64}` ids, positive integer revisions, exact key
  set, `encoding:"utf-8"`, explicit `lf|crlf|none`, canonical padded base64 decoding to valid UTF-8.
  Original bytes/metadata are stored and replayed verbatim.
- Workspace: only the CLI scratch root is writable; names must be single components matching
  `ag0-*.txt` / `ag0-*.md` (no `..`, no separators, restricted charset); symlink/junction/reparse
  roots and targets are refused (Windows `st_file_attributes` + `os.path.isjunction` + `islink`);
  containment re-checked via normalized realpaths (case-folded on Windows).
- Hidden state files `.ag0-transfers.json` (and temp prefix `.ag0-tmp-`) are service-reserved and not
  reachable through the name API; the state file is verified to be an ordinary, non-reparse file
  before every load/rewrite; corrupt or tampered state fails startup (exit 2) rather than silently
  discarding evidence.
- JSON bodies capped at 128 KiB (`413`), POST bodies must be `application/json` (`415`).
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
durability. Exit code 0 ⇔ no FAIL. `--keep` retains scratch evidence.

Last full run (Windows): **38/38 PASS** — see evidence below.

## Evidence (this contribution)

- Repository: `C:\Git\unified_studio` @ base `702930b31a6ac157bcf1ddef52f7cde430cd9c1b` plus baseline
  working-tree inputs; my changes add files under `prototypes/ag0/python/` only.
- Runtime under test: CPython **3.14.6** (`pythoncore-3.14-64`) on Windows 10.0.26300, Node v24.20.0
  not required here. WSL2 (Python 3.14.4) runs of `selftest.py` are QA/architect follow-ups; the
  scripts avoid Windows-only APIs except guarded reparse checks (skip, not fail, if links cannot be
  created).
- Checks: `python prototypes/ag0/python/selftest.py` → `counts: PASS=38`, exit 0
  (scratch auto-cleaned; rerun any time). Shell cross-read only: `prototypes/ag0/shell/app.js` uses
  exactly this contract (`application/json` POSTs, `X-AG0-Session`, the four `/api/v1` operations).
- Model disclosure (role: secondary coder): provider `alibaba-token-plan`, model `qwen3.8-flash`
  (Qwen3.8 Flash); implementation and self-test above were produced in that session on 2026-12-05/06.
