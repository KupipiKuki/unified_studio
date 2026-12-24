# Unified Studio release record - 0.4.1

This is the 0.4.1 release record (2026-12-20), prepared at the frozen 0.4.1 candidate and
superseding the MG7 0.1.0, 0.2.0, 0.3.0, and 0.4.0 release records while retaining their
evidence; the 0.4.1 release gate records acceptance after pre-tag verification and
independent review. It records the documented, verifiable, upgradeable, and reversible
local setup at version `0.4.1`: the post-0.3.0 product increments delivered in 0.4.0 are
carried unchanged (Structured Studio (US-007) increments 11-12: JSON Schema validation
inspection and XML Schema / XSD validation inspection; CSV Studio (US-006) increment 6:
Frictionless Table Schema validation inspection), together with the recorded backlog
decisions: Structured Studio execution closed as data-only (not offered), format
conversion deferred, HTML and broader schema safety kept fail-closed, runtime size limits
documented separately, peer-owned items recorded, and the 2026-12-20 license/publication
decision (7A): the suite source is licensed under Apache-2.0 (LICENSE/NOTICE) and the
publication target is the GitHub repository's main branch and version tags (publication
occurs after the release gate), while `package.json` keeps `"private": true` to prevent
accidental npm publication and
installer/auto-update/telemetry/offline assets/execution/heap cap remain out of scope.
Binding handoffs: [MG7](handoffs/mg7.md),
[post-MG7 remediation](handoffs/post-mg7-remediation.md),
[0.2.0 release gate](handoffs/release-0.2.0.md),
[0.3.0 release gate](handoffs/release-0.3.0.md),
[0.4.0 release gate](handoffs/release-0.4.0.md), and the
[0.4.1 release gate](handoffs/release-0.4.1.md).

**Version:** `0.4.1` (recorded in [VERSION](../VERSION), carried into every package's
`release-manifest.json` and the package README banner; the annotated tag `v0.4.1` is
applied to the exact reviewed commit (the frozen 0.4.1 candidate) only after pre-tag gate
verification and independent review, as recorded in the [0.4.1 release gate](handoffs/release-0.4.1.md)).

## Release form

Unified Studio is a documented local setup whose source is licensed under the
[Apache License, Version 2.0](../LICENSE) (see [NOTICE](../NOTICE)); the 2026-12-20
publication decision (7A) targets the GitHub repository's main branch and version tags
after the release gate (repository visibility remains as configured by the owner). The
repository `package.json` keeps `"private": true` only to prevent accidental npm
publication; the source license grant is Apache-2.0. The package contains suite-owned files only: the
[launcher](../launcher/main.ts) and its shell, the shared
[contracts](../contracts/v1/index.ts), the three pinned-peer adapter directories with
their derivation builders and manifests, the suite-owned CSV Studio assets
(`adapters/csv`, `workbenches/csv`), and the suite-owned Structured Studio assets
(`adapters/structured`, `workbenches/structured`). **The three legacy peer repositories
are never bundled**: the launcher serves their pinned, unmodified blobs from a
user-provided peer root at run time, and Pyodide is fetched from its pinned CDN at run
time.

## Prerequisites

- **Node.js 24.20.0** (the pinned runtime; the launcher runs TypeScript directly).
- **Git** (used to read the pinned peer blobs; the suite never writes to peer checkouts).
- A Chromium- and Firefox-capable web browser for the workbench panes (verification uses
  Playwright from the Notebook peer checkout; that is a development input, never a
  package input).

## Obtaining the three legacy peers from their main branches

Clone each peer repository to a peer root of your choice (below, `C:\Git`). No branch or
commit checkout is required: the suite reads each app file from the repository's `main`
branch (`origin/main`) and verifies it against the recorded blob, raw byte length, and
SHA-256. A plain `git clone` of `main` is enough, and each peer's `HEAD` may be any commit
on main:

```powershell
git clone https://github.com/KupipiKuki/notepad_studio   C:\Git\notepad_studio
git clone https://github.com/KupipiKuki/markdown_studio  C:\Git\markdown_studio
git clone https://github.com/KupipiKuki/notebook_studio  C:\Git\notebook_studio
```

| Peer | App file on `main` | Expected blob | Raw bytes | SHA-256 (when recorded) |
| --- | --- | --- | --- | --- |
| notepad_studio | `scripts/notepad-studio.html` | `3d4bda0f04634bf5feffa1876316a9f0e1084018` | 175828 | not recorded |
| markdown_studio | `scripts/markdown-studio.html` | `567402aac4d087dd1695309fd2a561c8d033de9d` | 237594 | not recorded |
| notebook_studio | `scripts/notebook-studio.html` | `84342be6cd84f3ad312ac747aeb2d1c70e76a33c` | 250240 | `85db8df95468aa246934c894a25e2e8907b7a2cd7b22dbf79d8db276730e1440` |

The expected values come from the three
[`workbench-derivation.json`](../adapters/notepad/workbench-derivation.json) manifests in
[adapters/](../adapters/). Each manifest also records `sourceCommits.launcherPin`, a commit
on that repository's `main`, used as the provenance anchor. If a peer's `main` later
changes the app file, the verification below fails closed until the manifests are re-pinned
to the new bytes.

## Verifying the pins before launch

```powershell
node scripts/verify-pins.mjs --peer-root C:\Git
```

The check reads the three manifests and, for each peer, reads the app file from the
repository's `main` branch (`origin/main`, falling back to `main`). It verifies that the
file reproduces the recorded git blob OID, raw byte length, and — where the manifest
records one — the SHA-256, and that the recorded `sourceCommits.launcherPin` is reachable
from that main history. No branch or commit checkout is required, and a peer's `HEAD` may
be any commit on main. It prints one JSON line per peer plus a summary line, exits 0 only
when all three match, and otherwise exits non-zero with the exact
`field / expected / observed` mismatch for each failure. It needs no workspace, starts
nothing, and writes nothing.

## Building the package

```powershell
node scripts/package-mg3.mjs C:\new\output\directory
```

The build copies the allowlisted suite runtime files, writes the package README banner,
and generates `release-manifest.json` (see [Release manifest](#release-manifest-fields)
below). For 0.4.1 the package contains 30 allowlisted runtime files (launcher/shell,
contracts, the three pinned-peer adapter triples, seven CSV Studio assets, and six
Structured Studio assets), the generated `README.md`, and `release-manifest.json` -
32 package entries in total (31 hashed files plus the manifest). Two builds from the same revision produce byte-identical manifests and file
hashes: no timestamps, no absolute paths, sorted keys. The package contains no peer
bytes and no CDN assets.

**Build prerequisite (enforced by the packer).** The checkout's tracked package inputs
(the allowlisted runtime sources and `VERSION`) must be byte-identical to their committed
blobs at `HEAD`. The packer verifies every input against `git show HEAD:<path>` before it
creates the output directory. A CRLF checkout or an index-masked working-tree edit is
rejected, not normalized: the build exits non-zero, names each mismatching path with its
expected and observed byte length and SHA-256, and leaves no package or manifest behind.
A clean `git status` alone is not sufficient. Use a checkout with LF working-tree bytes
for the tracked package inputs.

## Launching and workspace approval

From the package directory:

```powershell
node launcher/main.ts --peer-root C:\Git [--workspace C:\path\to\approved-directory [--remember-workspace] | --reopen-last-workspace] [--close-on-stdin-end]
```

- `--peer-root` is required and must be the absolute directory holding the three pinned
  peer checkouts verified above.
- **Workspace authority is absent unless an existing ordinary directory is explicitly
  supplied with `--workspace`, or explicitly reopened with `--reopen-last-workspace` from
  a user-scoped remembered-workspace pointer written by
  `--workspace ... --remember-workspace`.** Without explicit approval the shell runs
  with an `unapproved` workspace and every read/save/transfer request is denied before
  touching the filesystem. `--remember-workspace` writes only the user-scoped pointer
  outside the workspace; `--reopen-last-workspace` re-approves only that recorded
  directory after validating its record and directory identity and fails closed on
  missing, malformed, stale, or changed records. A remembered pointer never grants
  authority without `--reopen-last-workspace`; plain `--workspace` launches neither read
  nor write it. The workspace is the only location the suite ever writes; the journal
  lives inside it at `.studio-state/transfers/` and is reserved (read/save/transfer refuse
  that prefix).
- Readiness on stdout is one JSON line containing `origin` and `peerOrigin`; open
  `origin` in a browser. Peer links open the pinned standalone pages on the separate
  loopback `peerOrigin`; execution uses a third loopback origin serving only the two
  exec-host assets.
- Normal interactive use exits on Ctrl+C/SIGTERM.

## Execution and the CDN dependency

Notebook execution (explicit **Run saved notebook** only) loads Pyodide 0.25.1 from
`https://cdn.jsdelivr.net/pyodide/v0.25.1/full/` at run time — the same pin the
standalone Notebook app carries. Pyodide is **not distributed** with anything here.
A run without the CDN fails honestly (`failed: … Failed to fetch the pinned Pyodide runtime …`)
and writes nothing. See the MG6 [handoff](handoffs/mg6.md) for the full isolation model.

### Offline behavior, measured (2026-12-13, fresh profiles, Chromium, all external requests blocked)

The three standalone pages and the workbench frames they provide are **not uniformly offline**:

| Operation | Offline result |
| --- | --- |
| Pin verification (`scripts/verify-pins.mjs`) | Works; it reads the local Git object store. |
| Byte-exact serving of `/notepad.html`, `/markdown.html`, `/notebook.html` | Works; the launcher serves the pinned blobs from the local peer checkouts. |
| Workspace read, save, and transfer | Work; they are local service operations. |
| Markdown workbench **editor** | Degraded, not a verified offline mode: the workbench attaches and the editor textarea mounts, but preview/highlight libraries and fonts fail to load and the fresh-profile editor value was empty. |
| Notepad workbench **editor** | **Not ready**: CodeMirror and fonts are loaded from CDNs, so the editor does not initialize with the network blocked. |
| Notebook workbench **editor** | **Not ready**: CodeMirror, fonts, and the app's other CDN assets do not load. |
| Notebook execution | Requires the pinned Pyodide CDN; fails honestly offline. |
| CSV workbench in the launcher | Suite-owned assets served locally; inspection, filtering, sorting, calculations, charts, raw export, Save/Save As/New, transfers, and opt-in last-workspace pointer operations use only loopback service requests and make no external network requests, while the read-only local Frictionless Table Schema validation inspection makes no network requests at all (no loopback, external, or XHR/fetch requests during validation) (accepted battery static and browser checks). Not part of the 2026-12-13 fresh-profile peer measurement. |
| Structured workbench in the launcher | Suite-owned assets served locally; inspection, source editing, Save/Save As/New, transfers, JSON/XML/HTML tree edits, canonical serializers/pretty-printers, and inert HTML use only loopback service requests and make no external network requests, while the read-only local JSON Schema and XML Schema (XSD) validation inspections make no network requests at all (no loopback, external, or XHR/fetch requests during validation) (accepted battery static and browser checks). Not part of the 2026-12-13 fresh-profile peer measurement. |

The suite does not bundle those CDN assets. A network-restricted deployment should be
treated as an unsupported mode for the Notepad, Markdown, and Notebook editors until a
distribution decision provides local assets; Markdown mounts its editor but loses
preview, highlighting, fonts, and initial content. This replaces the earlier blanket
statement that the standalone pages work offline. The two suite-owned workbenches make no
external requests (integrated saves and transfers use loopback service requests only;
validation makes no requests at all) and their assets are served locally; they were not part of that
fresh-profile peer measurement and no fresh-profile offline matrix claim is made for them
beyond the accepted battery checks. The 0.4.0 local validation inspections are read-only
and local-only, so they preserve this distinction between local pin serving, editor
readiness, and Notebook execution.

## Upgrade and rollback

The 0.4.1 rehearsal command exercises the immediate upgrade and rollback sequence
outside the checkout:

```powershell
node scripts/release-rehearse-0.4.1.mjs --peer-root C:\Git --out C:\new\evidence-directory [--expect-head <sha>]
```

It builds the current 0.4.1 package and the immediate previous-baseline package at
annotated tag `v0.4.0` (commit `940aeb4e3e547b87fe5d9f74502c6968b23bc158`, tree
`43df4515a1221b2172bfc2fe566ca80affd1f5ef`, cloned read-only into the external evidence
directory), installs the current package, rolls back to the `v0.4.0` baseline, and
upgrades back to current against one workspace fixture, asserting that workspace bytes,
journal files, and the three served pin hashes are unchanged at every step. The `v0.4.0`
baseline supports the validation panels and workspace contract, so it is a full
feature-parity rollback for the exercised capabilities; only release metadata and the
source license changed in 0.4.1. The historical 0.4.0 rehearsal
`scripts/release-rehearse-0.4.0.mjs` and MG4-baseline rehearsal
`scripts/release-rehearse.mjs` remain available for prior release records.

Manual procedure (the release route this rehearsal proves):

1. **Install / upgrade.** Stop the running launcher (Ctrl+C). Copy the new package
   directory over its own files into a fresh directory (packages are self-contained;
   never edit an installed package in place). Start it with the same `--peer-root` and
   `--workspace`. The workspace and its `.studio-state/transfers/` journal are untouched
   by install, upgrade, or rollback; a `pending` journal record reconciles deterministically
   at startup, and replaying a committed `transferId` returns the stored receipt without
   writing.
2. **Rollback (suite-level).** Stop the launcher. Start the **previous `v0.4.0` package
   directory** the same way. Workspace documents, journal records, and standalone pages
   survive; `v0.4.0` reads and writes the same workspace contract, serves the same
   pinned peer pages at the same pins, and includes the 0.4.0 validation panels. The
   documented upgrade path restores the 0.4.1 package metadata and source license without
   migrating workspace data.
3. **Rollback (standalone, the permanent escape hatch).** Stop the launcher and open the
   unchanged pinned standalone page from its own checkout, exactly as before the suite
   existed (for example `git -C C:\Git\notepad_studio cat-file blob
   3d4bda0f04634bf5feffa1876316a9f0e1084018` reproduces `/notepad.html`). Each accepted
   gate kept this path; it never depends on the suite.

## Licenses and notices

- The suite source is licensed under the **Apache License, Version 2.0**
  ([LICENSE](../LICENSE)); copyright and attribution are recorded in [NOTICE](../NOTICE)
  (Copyright 2026 KupipiKuki). `package.json` keeps `"private": true` to prevent
  accidental npm publication; this does not limit the source license.
- The three peers — Notepad Studio, Markdown Studio, and Notebook Studio — are **GPLv3**
  and stay in their own repositories at their pinned commits. **Peer bytes are not
  distributed** in any package; the launcher serves the user's own pinned checkout blobs
  at run time. No peer license text is copied into the package.
- **Pyodide** (0.25.1) and other CDN assets are fetched at run time from their pinned
  origins and are **not distributed**.
- The package README records that peers and CDN assets are not distributed; the source
  LICENSE and NOTICE live at the repository root. If a built package is redistributed,
  include the repository LICENSE and NOTICE with it.

## Limitations

- **License and publication posture:** source is licensed under Apache-2.0 (2026-12-20;
  see LICENSE and NOTICE) and prepared for publication through the GitHub repository's
  main branch and version tags (decision 7A; publication occurs after the release gate);
  repository visibility remains as configured by the owner. No installer,
  no auto-update, and no telemetry are implemented. Setup is documented manual steps
  against a peer root the user provides. `package.json` keeps `"private": true` to
  prevent accidental npm publication; GPLv3 peer repositories and CDN assets (including
  Pyodide) are never bundled or distributed. The earlier stay private/unlicensed posture
  (2026-12-17) is superseded for licensing by decision 7A.
- Verified platform scope: Windows (this environment) and WSL2 per the gate evidence
  rows; other platforms are untested.
- Execution requires the pinned CDN at run time; offline execution fails honestly, and
  the Notepad and Notebook editors are not offline-ready (see the measured table above).
  Offline editor assets/execution and the Pyodide WASM heap cap (measured only where the
  browser exposes it, never capped) remain out of scope/undelivered under the documented
  local setup.
- **Filesystem:** create-only saves install the target with a hard link, so the workspace
  filesystem must permit hard links (and the launcher refuses linked or multiply-linked
  targets). A filesystem or sandbox that returns `EPERM` for `link(2)` cannot complete a
  create-only transfer or save.
- **Dirty-source scope:** the transfer dirty guard observes the source workbench's active
  tab; the pane treats the active document as the source, so save the intended source
  before transferring.
- **Durability:** the journal directory is fsynced where the platform allows, but the
  reused document save fsyncs file data without the document's parent directory. A power
  loss (not the process-crash hook) can therefore leave a journal record without the
  directory entry; a later replay fails closed with a `409 conflict`. Keep ordinary
  backups.
- **Execution boundary:** isolation is a browser origin plus a terminated Web Worker, not
  an OS sandbox; the Pyodide heap is measured where the platform exposes it, not capped.
- **Runtime size limits (separate):** workspace files are capped at 32 MiB per file;
  JSON API request bodies are capped at 2 MiB including request framing and encoded
  document text, so the effective saved document payload can be smaller than 2 MiB.
  Changing either limit requires a contract revision; the service trusts the local
  filesystem namespace and is not a hostile-filesystem or same-user TOCTOU barrier (see
  the [MG3 handoff](handoffs/mg3.md)). Keep ordinary backups for valuable data.
- **Format conversion and batch transform:** deferred; JSON/XML/HTML serializers remain
  same-format canonical normalization (not cross-format conversion). The Batch Transform
  research candidate remains a proposal until a recurring multi-file use case exists.
- **HTML and broader schema safety:** the delivered validation subsets are read-only
  local JSON Schema (JSON), XML Schema / XSD (XML), and Frictionless Table Schema (CSV)
  inspections; validation never modifies, dirties, saves, or sends the document or
  schema, and unsupported schema features fail closed with explicit errors. HTML stays
  inert and is never rendered or executed; HTML rendering/preview/execution, HTML,
  RelaxNG, and XSD 1.1 schema validation, remote schema resolution/import/fetch, DTD
  entity expansion, and per-workbench streaming size caps remain out of scope. The XSD
  validator rejects schema DTD declarations; the document inspector preserves supported
  `DOCTYPE` text as inert source; remote schema resolution and entity expansion are
  unsupported.
- **Peer-owned backlog:** XS-01, XS-02, and XS-03 remain open and peer-owned; `.ipynb`
  save-back is out of scope (documents use the `.nb` envelope). The suite does not
  modify peer repositories or resolve peer defects.
- **CSV Studio (US-006):** raw-text inspection, filtering, stable sorting, exact-decimal
  summaries, calculated columns, bar/line charts, explicit raw export, shared
  open/save/save-as persistence, transfers as a source and target, opt-in last-workspace
  reopening, the closed data-only execution decision (CSV execution is not offered;
  Notebook remains the only execution host), and the read-only local Frictionless Table
  Schema validation inspection are delivered. A remembered workspace pointer lives
  outside the workspace and grants no authority without `--reopen-last-workspace`.
- **Structured Studio (US-007):** read-only JSON/XML/inert HTML inspection, launcher
  integration, source-text editing/persistence (Open/Save/Save As/New with exact UTF-8
  source bytes, original BOM presence, and CRLF/LF line endings), transfers as a source
  and target, JSON/XML/HTML source-splice tree edits, explicit canonical JSON/XML/HTML
  serializers/pretty-printers (output adopted as a dirty unsaved source edit; canonical
  normalization, not a lossless round-trip), and local JSON Schema and XML Schema (XSD)
  validation inspections are delivered. Structured execution is closed as data-only
  (not offered); Notebook Studio remains the only execution host. HTML remains inert
  and is never rendered or executed. Known low edge notes: applying an edit that inserts a literal U+FEFF at the start of an already-BOM'd document can serialize both BOM byte sequences; a failed adapter `new` leaves the prior path/create-only state so a later Save fails closed on conflict; the XSD schema precheck conservatively rejects the literal `<!DOCTYPE` anywhere in schema text, including inside an otherwise ignored schema comment, as a conservative fail-closed check (actual schema DTD declarations remain rejected; this limitation is recorded as accepted rather than a product change in this release gate).

## Delivered workbenches (0.4.0, carried in 0.4.1)

CSV Studio (US-006) and Structured Studio (US-007) are **delivered** in 0.4.0 and carried
unchanged in 0.4.1 as suite-owned workbenches integrated into the launcher, with their
standalone pages as the rollback paths.

- **CSV Studio (US-006):** increments 1-6 accepted 2026-12-13, 2026-12-14, 2026-12-16,
  and 2026-12-19: standalone raw-text inspection, filtering, stable sorting, exact-decimal
  summaries, calculated columns, bar/line charts, and explicit all/visible raw export
  ([increment 1](handoffs/csv-data-foundation.md#gate-evidence),
  [increment 2](handoffs/csv-calculations-charts.md#gate-evidence),
  [increment 3](handoffs/csv-launcher-integration.md#gate-evidence)); launcher-integrated
  with shared open/save/save-as persistence and create-only New; CSV transfers as a
  source and target through the durable MG5 Transfer pane
  ([increment 4](handoffs/csv-transfers.md#gate-evidence)); opt-in last-workspace
  reopening through a user-scoped pointer with explicit flags
  ([increment 5](handoffs/csv-last-workspace.md#gate-evidence)); and the read-only local
  Frictionless Table Schema validation inspection
  ([increment 6](handoffs/csv-schema-validation.md#gate-evidence)). CSV execution is
  closed as data-only (not offered); Notebook Studio remains the only execution host.
- **Structured Studio (US-007):** increments 1-12 accepted 2026-12-14, 2026-12-15,
  2026-12-16, 2026-12-17, 2026-12-18, and 2026-12-19: read-only JSON, XML, and inert HTML
  inspection sharing the tree, verbatim source, typed inspector, and filterable variables
  views ([increment 1](handoffs/structured-json-inspection.md#gate-evidence),
  [increment 2](handoffs/structured-xml-inspection.md#gate-evidence),
  [increment 3](handoffs/structured-html-inspection.md#gate-evidence)), launcher
  integration ([increment 4](handoffs/structured-launcher-integration.md#gate-evidence)),
  source-text editing with exact-byte persistence
  ([increment 5](handoffs/structured-editing.md#gate-evidence)), transfers as a source
  and target ([increment 6](handoffs/structured-transfers.md#gate-evidence)),
  JSON-only tree editing through lossless source splices
  ([increment 7](handoffs/structured-json-tree-edit.md#gate-evidence)), XML-only tree
  editing through lossless source splices
  ([increment 8](handoffs/structured-xml-tree-edit.md#gate-evidence)), HTML-only tree
  editing through inert lossless source splices
  ([increment 9](handoffs/structured-html-tree-edit.md#gate-evidence)), explicit
  canonical serializers and pretty-printers for JSON, XML, and HTML (canonical
  normalization, not a lossless round-trip; dirty unsaved source output)
  ([increment 10](handoffs/structured-serializers.md#gate-evidence)), the read-only local
  JSON Schema validation inspection
  ([increment 11](handoffs/structured-json-schema.md#gate-evidence)), and the read-only
  local XML Schema (XSD) validation inspection
  ([increment 12](handoffs/structured-xml-schema.md#gate-evidence)). Structured execution
  is closed as data-only (not offered); Notebook Studio remains the only execution host.
  HTML is never rendered or executed and no HTML rendering or preview is offered; format
  conversion remains deferred.

## Verification hosts and where reports live

Windows and WSL2 are the supported verification hosts, with Chromium and Firefox.

- **Windows:** native checkout, Node 24.20.0, peers under a local absolute root (for the
  gates, `C:\Git`), Playwright entry point supplied explicitly (for the gates,
  `C:\Git\notebook_studio\node_modules\playwright\index.mjs`). Use an external persistent
  evidence directory; the gate batteries refuse to write inside the checkout.
- **WSL2:** transfer the frozen revision as a Git bundle and clone it on the Linux
  filesystem. The prepared toolchain used by the gates lives under
  `~/.cache/unified-studio-ag0` (Node 24.20.0, Playwright and browsers, and the Chromium
  system libraries: set `PATH`, `PLAYWRIGHT_BROWSERS_PATH`, and `LD_LIBRARY_PATH` as the
  gate runners do). Use `/mnt/c/Git` as the peer root after confirming the pins.
- **Reports:** each battery writes a JSON report to the directory passed on the command
  line and prints its SHA-256 and status vector. QA copies the raw reports (and package
  manifests) to the shared evidence location before the WSL2 command exits; the exact
  path and report SHA-256 belong in the phase record. Never write reports into the
  repository.

## Release manifest fields

`release-manifest.json`, generated inside every package by `scripts/package-mg3.mjs`:

| Field | Content |
| --- | --- |
| `kind`, `schemaVersion` | `unified-studio-release-manifest`, `1` |
| `version` | The checkout's `VERSION` (`0.4.1` for this release) |
| `node` | Node version used at build time |
| `suite.revision`, `suite.tree` | The suite checkout's `git rev-parse HEAD` / `HEAD^{tree}` |
| `inputsVerifiedAgainst` | The build checkout's `git rev-parse HEAD`; records that every allowlisted input was compared byte-for-byte against that same commit before packaging |
| `peers.<app>` | `sourceRepo`, `sourceFile`, `commit` (launcherPin), `blob` (git blob OID), `bytes` (raw length), `sha256` (or `null` when the manifest records none) for `markdown`, `notepad`, `notebook` |
| `files` | Path → SHA-256 for every packaged file (slash-delimited, sorted), excluding the manifest itself |

Determinism: two builds from the same revision produce identical manifest bytes and
identical file hashes.

## Verification history

0.4.1 release gate (2026-12-20): [docs/handoffs/release-0.4.1.md](handoffs/release-0.4.1.md#gate-evidence)
records VERSION `0.4.1`, the release gate for applying the annotated `v0.4.1` tag to the
exact reviewed release candidate only after separate pre-tag verification and
independent review, the Apache-2.0 source license (`LICENSE`/`NOTICE`) and GitHub
publication decision 7A (publication occurs after the release gate), two deterministic
package builds with the 0.4.1 release manifest bound to the suite revision and tree, the
immediate `v0.4.0` upgrade and rollback rehearsal, and the carried 0.4.0 validator
regressions and backlog decisions with no product byte changes.

0.4.0 release gate (2026-12-19): [docs/handoffs/release-0.4.0.md](handoffs/release-0.4.0.md#gate-evidence)
records VERSION `0.4.0`, the annotated `v0.4.0` tag on the exact reviewed release
candidate after separate pre-tag verification, two deterministic package builds with the
0.4.0 release manifest bound to the suite revision and tree, the immediate `v0.3.0`
upgrade and rollback rehearsal, the delivered post-0.3.0 validation increments
(Structured increments 11-12 and CSV increment 6), the validator regressions with
Chromium and Firefox on Windows and WSL2, and the recorded backlog decisions (closed
data-only Structured execution, deferred format conversion, fail-closed HTML/schema
safety, separate runtime size limits, private/unlicensed posture, and peer-owned
items).

0.3.0 release gate (2026-12-17): [docs/handoffs/release-0.3.0.md](handoffs/release-0.3.0.md#gate-evidence)
records VERSION `0.3.0`, the annotated `v0.3.0` tag on the verified candidate, two
deterministic package builds with the 0.3.0 release manifest bound to the suite revision
and tree, the release rehearsal (install/rollback/upgrade), the amended MG7 and
post-MG7 remediation regression batteries at the 0.3.0 version, and the delivered
post-0.2.0 increments (CSV increments 4-5 and Structured increments 6-10).

0.2.0 release gate (2026-12-16): [docs/handoffs/release-0.2.0.md](handoffs/release-0.2.0.md#gate-evidence)
records VERSION `0.2.0`, the annotated `v0.2.0` tag on the verified candidate, two
deterministic package builds with the 0.2.0 release manifest bound to the suite revision
and tree, the release rehearsal (install/rollback/upgrade), and the amended MG7 and
post-MG7 remediation regression batteries at the 0.2.0 version.

0.1.0 (MG7): Pin verification, the rehearsal, two-build determinism, the
documented-setup smoke launch, and the six accepted regression batteries are recorded
with the MG7 gate evidence alongside [docs/handoffs/mg7.md](handoffs/mg7.md).
