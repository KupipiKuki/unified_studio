# AG0 prototype interface

This is a disposable comparison interface. The production contract is MG1 work.

## Launch and origins

- Node: `node prototypes/ag0/node/server.mjs --workspace <existing-scratch-dir> --peer-origin <loopback-url>`. Python: `python prototypes/ag0/python/server.py` with the same arguments. Bind IPv4 `127.0.0.1` on an ephemeral port. Serve `shell/index.html` and `shell/app.js` at `/` and `/app.js`. Print one JSON readiness line `{"origin":"http://127.0.0.1:<port>"}` to stdout after listening. Stop on Ctrl+C; normal traffic logs go to stderr.
- When the launcher sets `AG0_EXIT_ON_STDIN_CLOSE=1`, stop accepting requests and close the listener on stdin EOF. This is the cross-platform graceful shutdown signal for the comparison runner.
- The launcher serves all three pinned peers (`/notepad.html`, `/markdown.html`, `/notebook.html`) on a separate loopback origin without workspace endpoints. `GET /config.json` on the shell origin returns `{"version":1,"mode":"node|python|static","peerOrigin":"http://127.0.0.1:<port>","sessionToken":"..."}`. The static mode omits `sessionToken`.
- Service requests must use the expected loopback `Host`. API requests require the shell's per-run `X-AG0-Session` value. Reject a mismatched `Origin` and require the exact shell origin on POST. No cross-origin API permissions. Use `application/json` for POST and return JSON for ordinary API results and errors.
- Only a CLI-selected scratch root has write authority. Reject reparse-point/symlink roots or targets. Accept only single-component names matching `^ag0-[A-Za-z0-9_-]+\.(txt|md)$`. Reserve hidden state files for the service, verify they are ordinary files before use, and bound JSON bodies to 128 KiB. Do not write to the peer source trees.

## Version 1 operations

A document is `{"id":"ag0-document","revision":1,"format":"markdown","encoding":"utf-8","lineEndings":"lf","dirty":false,"bytesBase64":"..."}`. Accept unambiguous IDs (`[A-Za-z0-9_-]{1,64}`), positive integer revisions, UTF-8 bytes and explicit `lf`, `crlf`, or `none`. Preserve original bytes and metadata. The suite document view renders literal text, including Notebook source; no execution endpoint.

`transferId` uses the same pattern, except `__proto__`, `constructor`, and `prototype` are reserved. The versioned HTTP operations are shared; the scratch journal is service-specific. Do not reuse a workspace across service modes.

`format` matches `[A-Za-z0-9._-]{1,32}`. A revision is a positive integer no greater than `9007199254740991`. Limit the serialized transfer journal to 8 MiB and check size before replacing it. Read the same limit on restart; if the next record would exceed it, leave the previous state intact and return `507 storage-limit`.

These status/error pairs are shared across service modes. The response is a JSON object with `error`; an optional `detail` may describe the cause. Apply the workspace origin and session checks to API requests before classifying an unsupported method. An HTTP/1.1 response that closes its connection must declare `Connection: close`. A simulated dropped acknowledgment intentionally sends no response.

| Status and error | Condition |
| --- | --- |
| `400 bad-request` | Invalid JSON, fields, identifiers, query, or save name |
| `401 unauthorized` | Missing or invalid API session token |
| `403 forbidden` | Host, origin, or workspace boundary denial |
| `404 not-found` | Unknown operation, missing file, or absent/pending transfer |
| `405 method-not-allowed` | Unsupported method on a known operation |
| `409 conflict` | Same transfer ID with different document data |
| `413 too-large` | Request body exceeds 128 KiB |
| `415 unsupported-media-type` | POST is not JSON |
| `500 internal` | Unexpected service error |
| `503 save-failed` | Declared failed-save test fault |
| `507 storage-limit` | Next transfer would exceed the journal limit |

| Operation | Request and result |
| --- | --- |
| `POST /api/v1/transfer` | `{version:1,transferId,document}`; return `200 {version:1,status:"committed",transferId,document}` after persistent commit. A retry with identical data returns the same record; different data for the same ID returns `409 {error:"conflict"}`. |
| `GET /api/v1/document?transferId=...` | Return the same committed record, or `404 {error:"not-found"}` if absent or pending. |
| `POST /api/v1/save` | `{version:1,name,bytesBase64}`; require canonical Base64 that decodes to valid UTF-8, and write those bytes unchanged. Return `200 {version:1,status:"saved",name}` only after replacing the file successfully. |
| `GET /api/v1/file?name=...` | Return `200 {version:1,name,bytesBase64}` if present. |

For the comparison runner only, the transfer POST accepts `fault:"defer"` (persist pending and return `202 {version:1,status:"pending",transferId}` without exposing a committed record) and `fault:"drop-ack"` (commit then close the connection without a response). Retrying without a fault commits pending data or returns the original committed record. The save POST accepts `fault:"fail-save"` (return `503 {error:"save-failed"}` before replacement). Report operational errors without a success response.

Static mode uses origin-local browser storage for transfer and reopen. The save control downloads the requested bytes and reports a download; it does not claim a workspace write. Keep the browser shell, pinned peer launch controls, and source/metadata checks common across all three modes.
