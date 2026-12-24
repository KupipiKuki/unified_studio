# MG1 shared-contract fixtures

Synthetic, deterministic input corpus for the version 1 contract shapes defined in
[MG1](../../docs/handoffs/mg1.md). The [verification runner](../../scripts/check-contracts.mjs)
reads `manifest.json` and validates it using the shared contract module. Requirement aspects:
US-001, US-002, US-003, US-004, US-005, US-008.

The manifest represents text as JSON strings with Unicode and newline escapes, and exact
bytes as canonical padded Base64. A CRLF copy of the LF-authored manifest parsed to identical
records, so checkout newline conversion cannot change the payloads.

- Authored manifest bytes: 19,552 · SHA-256 `0E64D50FEE5091A827C0DE83A48BC07E325B6A5081A74F475AFF2CEE9803EC5F`
  (content-derived; recompute per [ag0-fixtures.md §3](../../docs/handoffs/ag0-fixtures.md) practice).
- Authoring environment: Windows 10.0.26300, Node v24.20.0. Compare the verifier's
  `fixtureRecords` hash across Windows and WSL2; byte hashes of the manifest itself depend
  on checkout newlines.

## Manifest format

`manifest.json` is a JSON array of entries with exactly these keys, in this order:

- `id` — stable fixture identifier (`MG1-…`).
- `app` — the pinned legacy app the entry profiles: `notepad`, `markdown`, or `notebook`.
- `expect` — `"valid"`, `"invalid-contract"`, or `"unsupported-version"`.
- `record` — the synthetic JSON input handed unmodified to `parseContract(input: unknown)`.

Expected-error mapping: `unsupported-version` applies when `schemaVersion` is present as an
integer other than `1`; every other violation — missing or malformed version, unknown
`kind`, missing/extra fields, malformed values, invalid cross-field combinations — is
`invalid-contract`. Records in this corpus violate exactly one rule each so a runner can
attribute each rejection.

## Pinned sources (read-only references)

App files are read from each repository's `main` branch, matching
[cross-studio.md §Baseline](../../docs/handoffs/cross-studio.md), and were re-pinned to
main on 2026-12-24 (app blobs unchanged from the 2026-12-06 verification):

| App | Recorded commit (on `main`) | App blob |
| --- | --- | --- |
| notebook | `1f953d97ea95acddf591c429e0c62de65b2258e6` | `84342be6cd84f3ad312ac747aeb2d1c70e76a33c` |
| notepad | `615d618fcd58be415828d25ec2d50aa05492c1a1` | `3d4bda0f04634bf5feffa1876316a9f0e1084018` |
| markdown | `cc35dcf872af4d696f65c2b342e33a9cd6dedd4f` | `567402aac4d087dd1695309fd2a561c8d033de9d` |

Legacy capability statements below cite the pinned
[Phase 4 cross-studio protocol](https://github.com/KupipiKuki/notebook_studio/blob/c5b76606cab0744fb2116a77a10fe8ae6b855b45/docs/remediation/Notebook_Studio_Phase4_Cross_Studio_Protocol.md)
(§2 v1 wire shape, §4 v2 compatibility rules) and the recorded results in
[ag0-baseline.md](../../docs/handoffs/ag0-baseline.md). No application code or repo data was
copied into this corpus; fixture payloads reuse only the published synthetic AG0 content
markers/bytes as byte-identity anchors.

## Coverage (46 entries: 21 valid, 24 invalid-contract, 1 unsupported-version)

Valid entries cover all five kinds, all three apps, Notepad CRLF/BOM byte preservation,
Markdown Unicode and line endings, and inert Notebook content. Invalid entries cover unknown
and malformed versions, workspace traversal and ambiguous Windows paths, three Base64
defects, and four false-receipt patterns.

| Fixture | App | Kind | Expect | Rule exercised |
| --- | --- | --- | --- | --- |
| MG1-DOC-NP-01 | notepad | document | valid | Byte source preserves exact UTF-8-BOM + CRLF bytes; `encoding`/`lineEndings` are metadata, no transcoding |
| MG1-DOC-NP-02 | notepad | document | valid | Byte source keeps non-UTF-8-decodable bytes (`0xE9`) under an `iso-8859-1` token |
| MG1-DOC-NP-03 | notepad | document | valid | Empty Base64 payload is valid; optional source metadata absent |
| MG1-DOC-MD-01 | markdown | document | valid | Text, `lf`; UTF-8 bytes identical to the Markdown LF download control |
| MG1-DOC-MD-02 | markdown | document | valid | Text, `crlf`; identical to the Markdown CRLF download control |
| MG1-DOC-MD-03 | markdown | document | valid | Text declaring `mixed` (LF + CRLF + bare CR present) |
| MG1-DOC-MD-04 | markdown | document | valid | Unicode text: Latin-1-range letter, Greek, astral emoji pairs, RTL Arabic |
| MG1-DOC-NB-01 | notebook | document | valid | `format:"notebook"` inert source text; no execution/acknowledgment field anywhere |
| MG1-DOC-NB-02 | notebook | document | valid | Same inert payload as byte source; byte-identical to AG0-NB-INERT |
| MG1-WS-01 | notepad | workspace | valid | `unapproved` carries no token and no path |
| MG1-WS-02 | markdown | workspace | valid | `approved` with opaque `workspaceId` only |
| MG1-WS-03 | markdown | workspace | valid | `approved` + safe `relativePath`; path confers no authority |
| MG1-TF-01 | notepad | transfer | valid | `pending` with nested document; no receipt, no error |
| MG1-TF-02 | notebook | transfer | valid | `committed` with receipt matching nested `documentId`/`revision`; CRLF payload preserved |
| MG1-TF-03 | markdown | transfer | valid | `failed` carries nested error, no receipt — the honest recording of the XS-03 quota case |
| MG1-TF-04 | notepad | transfer | valid | Retry pair of MG1-TF-01: same `transferId`, same document id and revision |
| MG1-ER-01 | notebook | error | valid | Domain code `transfer-failed`, `retryable:true` (no HTTP status reliance) |
| MG1-ER-02 | notepad | error | valid | `workspace-denied`, `retryable:false` |
| MG1-CAP-NP-01 | notepad | capability | valid | Pinned reality: `acknowledgment:"none"` (v1 peer never acks) |
| MG1-CAP-MD-01 | markdown | capability | valid | `acknowledgment:"none"`; declares behavior only, grants no authority |
| MG1-CAP-NB-01 | notebook | capability | valid | `legacy-receipt` and the suite's separate-execution design; neither establishes durable receipt or runtime isolation |
| MG1-BAD-VER-NUM | notepad | document | unsupported-version | `schemaVersion:2` (numeric unknown version) |
| MG1-BAD-VER-STR | markdown | document | invalid-contract | `schemaVersion:"1"` non-numeric |
| MG1-BAD-VER-MISS | notepad | workspace | invalid-contract | `schemaVersion` absent |
| MG1-BAD-WS-TILT | notepad | workspace | invalid-contract | `..` traversal segment |
| MG1-BAD-WS-BS | notepad | workspace | invalid-contract | Backslash separator (ambiguous Windows path) |
| MG1-BAD-WS-DRV | markdown | workspace | invalid-contract | Drive-colon path `C:/…` |
| MG1-BAD-WS-DEV | markdown | workspace | invalid-contract | Windows device name with extension (`CON.txt`) |
| MG1-BAD-WS-TRAIL | notepad | workspace | invalid-contract | Trailing period in component |
| MG1-BAD-WS-ABS | notebook | workspace | invalid-contract | Absolute POSIX path |
| MG1-BAD-B64-PAD | notepad | document | invalid-contract | Unpadded Base64 (`YWJjZA`) |
| MG1-BAD-B64-CHR | notepad | document | invalid-contract | Character outside the alphabet (`$`) |
| MG1-BAD-B64-TAIL | notepad | document | invalid-contract | Non-canonical leftover bits (`ab==`) |
| MG1-BAD-RCP-MISS | notebook | transfer | invalid-contract | `committed` without `receipt` |
| MG1-BAD-RCP-DIFF | notebook | transfer | invalid-contract | `receipt.documentId` ≠ nested document id |
| MG1-BAD-RCP-REV | notebook | transfer | invalid-contract | `receipt.revision` ≠ nested document revision |
| MG1-BAD-RCP-PENDING | markdown | transfer | invalid-contract | `pending` carrying a receipt |
| MG1-BAD-RCP-FAILED | markdown | transfer | invalid-contract | `failed` carrying a receipt alongside its error |
| MG1-BAD-CAP-ACK | notepad | capability | invalid-contract | Acknowledgment ≠ `none` while `canReceive:false` |
| MG1-BAD-CAP-FMTS | notebook | capability | invalid-contract | Empty `formats` array |
| MG1-BAD-ID-PROTO | notebook | document | invalid-contract | `__proto__` as document id |
| MG1-BAD-SURROGATE | markdown | document | invalid-contract | Lone UTF-16 surrogate inside UTF-8 text source |
| MG1-BAD-ENDINGS | markdown | document | invalid-contract | Declares `lf` but text contains CRLF (cross-field) |
| MG1-BAD-XAPP | notebook | transfer | invalid-contract | `sourceApp` equals `targetApp` |
| MG1-BAD-EXTRA | notepad | document | invalid-contract | Unknown extra field `owner` |
| MG1-BAD-KIND | markdown | note | invalid-contract | Unknown `kind` discriminator |

Requirement mapping: workspace records → US-001; version/kind/shape strictness and
capability records → US-002; receipt, retry and failure semantics → US-003; byte, ending and
Unicode fidelity → US-004; inert Notebook data → US-005; pinned byte-identity anchors below →
US-008. The lexical path checks in `MG1-BAD-WS-*` do not replace filesystem containment
([mg1.md](../../docs/handoffs/mg1.md) §paths); runtime enforcement is MG3.

## Byte identity anchors (US-008)

Derive each value from the checked-in file with, e.g.:

```text
node -e "const m=JSON.parse(require('fs').readFileSync('contracts/fixtures/manifest.json','ascii'));const b=Buffer.from(m.find(x=>x.id==='MG1-DOC-NP-01').record.source.bytesBase64,'base64');console.log(b.length,require('crypto').createHash('sha256').update(b).digest('hex'))"
```

| Fixture | Payload (decoded bytes) | Len | SHA-256 (lowercase) | Pinned control |
| --- | --- | ---: | --- | --- |
| MG1-DOC-NP-01 | `77u/YWxwaGENCmJldGENCg==` → EF BB BF + `alpha\r\nbeta\r\n` | 16 | `c3660080e3eee0ef1c03dd97ef4bb91bb952cf45f1ac2d52b2360e05fb201968` | Notepad BOM (RT-04 class) + CRLF (RT-02) combined control |
| MG1-DOC-NP-02 | `Y2Fm6Qo=` → `63 61 66 E9 0A` | 5 | `9e4efed0ff1dbcf37240f82e1aad6c763eb9331434d2b394a6441abbbe3634eb` | = [AG0-RT-05](../../docs/handoffs/ag0-fixtures.md) exactly |
| MG1-DOC-NP-03 | `""` | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | empty-data constant |
| MG1-DOC-MD-01 | UTF-8 of `# AG0\n\nCafé λ\n` | 16 | `b5608c8c71510b490a960c3faf81bacfe6612cc0cb1c530f78384e5be5ef1798` | = Markdown LF download control ([ag0-baseline.md](../../docs/handoffs/ag0-baseline.md)) |
| MG1-DOC-MD-02 | UTF-8 of `# AG0\r\n\r\nCafé λ\r\n` | 19 | `3703d00eec5d2e5284d6fc1854af424f0544d8fbf132dd18939afb80ca3a3e1a` | = Markdown CRLF download control (same record) |
| MG1-DOC-MD-03 | UTF-8 of `# AG0 mixed\nLF line\r\nCRLF line\rCR line\n` | 39 | `e9c77de8752ae841fb2c90d964633ea67b7e1ffdb1a748a5e1aad4d48ee9c2b3` | corpus-internal mixed-endings control |
| MG1-DOC-MD-04 | UTF-8 of `# AG0\n\nCafé λ 😀 مرحبا 🚀\n` | 37 | `0f39004c2358822d62042c9986404dd458877557fe867a8d69035bfd9e76cd49` | extends [AG0-RT-07](../../docs/handoffs/ag0-fixtures.md) marker set |
| MG1-DOC-NB-01 / -02 | UTF-8 of `print('inert AG0 notebook source')` | 34 | `ffcad56c7f48475c8f6cc7ac5bf65f488df8b0ad91701dd790312f68cabc2769` | = [AG0-NB-INERT](../../docs/handoffs/ag0-fixtures.md) §6 exactly |
| MG1-TF-01 (nested doc) | UTF-8 of `# AG0\n\nAG0-MD-MARKER body` | 25 | `214bb759bf0be554752865cfdeaa389af5fd539fd0c216acc7ca533ee8c6a192` | = [AG0-TF-03](../../docs/handoffs/ag0-fixtures.md) content |
| MG1-TF-02 (nested doc) | UTF-8 of `console.log(1);\r\nconsole.log(2);` | 32 | `12ee1c1b7d611d57ed278b27c344a9146f1ba46c76d9ef17302a3fdcec75edb5` | = [AG0-TF-05](../../docs/handoffs/ag0-fixtures.md) content |
| MG1-TF-03 (nested doc) | UTF-8 of `print('AG0-QUOTA')` | 18 | `c1b8a61c3c32c4682bbe06d7cc363417c69827a0a2ede337df1f651961a5df5a` | XS-03 quota repro marker ([ag0-baseline.md](../../docs/handoffs/ag0-baseline.md)) |

Identity is claimed **at content-byte level only**. Legacy wire envelopes are not part of
these fixtures (note 1), and matching a content hash does not mean a pinned app produces or
consumes the suite record shown.

## Known v1/v2 limitations described by this corpus

The records above are shaped by the suite contract, *not* by what the pinned apps exchange.
Observed legacy behavior, with the evidence a reviewer can re-open:

1. **Legacy wire versions are separate from suite versions.** The legacy v1 shape is a flat
   `{id,targetApp,title,language,content,timestamp}` envelope on channel
   `gemini_studio_bus` / key `gemini_studio_transfer_queue_v1` (protocol §2); there is no
   nested document, revision, or receipt, and legacy v1 has no `schemaVersion`. Notebook's v2
   addendum fields (`schemaVersion:2,senderApp,contentLength,expiresAt,ackRequested`) are a
   *different* version number than the suite's v1 records — MG1-BAD-VER-NUM demonstrates the
   suite rejects them rather than glossing the two versionings over.
2. **v1 success claims are unverified.** The v1 sender toasts `Sent "<title>" to <TARGET>
   Studio!` unconditionally, before any acknowledgment (protocol §2; confirmed again in the
   Notepad→Markdown baseline row, [ag0-baseline.md](../../docs/handoffs/ag0-baseline.md)).
   A legacy toast alone never justifies `committed` — one reason the receipt fixtures
   (`MG1-BAD-RCP-*`) must be rejected on shape.
3. **v1 peers never acknowledge.** Receiver handlers have no ack path (protocol §2/§4.2; the
   live probe recorded the truthful v2 sender saying `Queued for NOTEPAD (not yet
   acknowledged)` against the pinned Notepad peer). The positive capability records for
   notepad and markdown therefore declare `acknowledgment:"none"` — the corpus makes no
   native-receipt claim for them.
4. **The pinned notebook `legacy-receipt` is not durable.** The P4-D receiver acks v2
   transfers, yet queue removal precedes the insert guard (protocol §2.1) and the forced
   quota case lost the cell *after* one acknowledgment was observed
   ([XS-03](../../docs/handoffs/cross-studio.md), reproduced on Windows and Linux in
   [ag0-baseline.md](../../docs/handoffs/ag0-baseline.md)). MG1-CAP-NB-01 therefore uses
   `legacy-receipt`, never `durable`; `committed` is reserved for a durable receiver write
   (ADR: service acknowledges "only after successful persistence",
   [ag0-architecture.md](../../docs/adr/ag0-architecture.md); enforcement belongs to MG5).
   Note that a shape validator cannot detect a *lying* well-formed receipt; the corpus pins
   the definitional rule plus every inconsistent variant.
5. **Mode/language fidelity gaps are app behaviors, not contract conversions.** XS-02
   (`html` vs `htmlmixed`) and the Markdown receiver ignoring `language`
   (protocol §2.2, [cross-studio.md](../../docs/handoffs/cross-studio.md) matrix) persist in
   the pinned peers; suite records preserve declared `format`/`language` case-sensitively and
   the validator never rewrites them ("returns the original validated data").
6. **Queue cap and replay limits are legacy-runtime facts.** v1 `slice(-10)` truncation, no
   expiry, no dedupe set (protocol §2, §4.6) are why MG1 fixtures only declare contract
   semantics; durable storage/replay is MG5, isolation is MG6.

## What this corpus is not

- Not evidence of a deployed adapter, of pinned-app conformance to v1 records, or of any
  legacy fix; XS-01–XS-03 remain open in
  [cross-studio.md](../../docs/handoffs/cross-studio.md).
- Not captured wire traffic: every record is synthetic suite-shaped JSON.
- Not a replacement for the AG0 real-UI procedures in
  [ag0-fixtures.md](../../docs/handoffs/ag0-fixtures.md).
- No claim that any pinned app issues a durable acknowledgment; MG1 asserts only that a
  `committed` record *stands for* a durable receiver write, which MG3/MG5 must earn.
