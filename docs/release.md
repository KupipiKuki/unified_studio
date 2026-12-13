# MG7 release record — Unified Studio `0.1.0`

This is the release record for the migration program's final gate (MG7). It turns the
accepted MG3–MG6 behavior into a documented, verifiable, upgradeable, and reversible
private setup. It makes no new product-behavior claim; every gate before it stays valid
and its evidence is retained. The binding handoff is [MG7](handoffs/mg7.md).

**Version:** `0.1.0` (recorded in [VERSION](../VERSION), carried into every package's
`release-manifest.json` and the package README banner).

## Release form

Unified Studio is a **private, documented setup**, not a public distribution. The project
is `"private": true` and carries no license grant. The package contains suite-owned files
only: the [launcher](../launcher/main.ts) and its shell, the shared
[contracts](../contracts/v1/index.ts), and the three MG4 adapter directories with their
derivation builders and manifests. **The three legacy peer repositories are never
bundled**: the launcher serves their pinned, unmodified blobs from a user-provided peer
root at run time, and Pyodide is fetched from its pinned CDN at run time.

## Prerequisites

- **Node.js 24.20.0** (the pinned runtime; the launcher runs TypeScript directly).
- **Git** (used to read the pinned peer blobs; the suite never writes to peer checkouts).
- A Chromium- and Firefox-capable web browser for the workbench panes (verification uses
  Playwright from the Notebook peer checkout; that is a development input, never a
  package input).

## Obtaining the three peers at their pins

Clone each peer repository to a peer root of your choice (below, `C:\Git`), then check
out the exact pinned commit. The suite launcher requires each peer's `HEAD` at these
commits when the release check runs:

```powershell
git clone https://github.com/KupipiKuki/notepad_studio   C:\Git\notepad_studio
git clone https://github.com/KupipiKuki/markdown_studio  C:\Git\markdown_studio
git clone https://github.com/KupipiKuki/notebook_studio  C:\Git\notebook_studio
git -C C:\Git\notepad_studio   checkout f9e0dedc13b3902e617e8df8307acccbfcc91a49
git -C C:\Git\markdown_studio  checkout cc35dcf872af4d696f65c2b342e33a9cd6dedd4f
git -C C:\Git\notebook_studio  checkout c5b76606cab0744fb2116a77a10fe8ae6b855b45
```

| Peer | Pinned commit | Pinned blob | Raw bytes | SHA-256 (when recorded) |
| --- | --- | --- | --- | --- |
| notepad_studio | `f9e0dedc13b3902e617e8df8307acccbfcc91a49` | `3d4bda0f04634bf5feffa1876316a9f0e1084018` | 175828 | not recorded |
| markdown_studio | `cc35dcf872af4d696f65c2b342e33a9cd6dedd4f` | `567402aac4d087dd1695309fd2a561c8d033de9d` | 237594 | not recorded |
| notebook_studio | `c5b76606cab0744fb2116a77a10fe8ae6b855b45` | `84342be6cd84f3ad312ac747aeb2d1c70e76a33c` | 250240 | `85db8df95468aa246934c894a25e2e8907b7a2cd7b22dbf79d8db276730e1440` |

The pins and their verification data come from the three
[`workbench-derivation.json`](../adapters/notepad/workbench-derivation.json) manifests in
[adapters/](../adapters/).

## Verifying the pins before launch

```powershell
node scripts/verify-pins.mjs --peer-root C:\Git
```

The check reads the three manifests, requires each peer's `HEAD` to equal the recorded
`sourceCommits.launcherPin`, and verifies that `git show <pin>:<file>` reproduces the
recorded git blob OID, raw byte length, and — where the manifest records one — the
SHA-256. It prints one JSON line per peer plus a summary line, exits 0 only when all
three match, and otherwise exits non-zero with the exact `field / expected / observed`
mismatch for each failure. It needs no workspace, starts nothing, and writes nothing.

## Building the package

```powershell
node scripts/package-mg3.mjs C:\new\output\directory
```

The build copies the allowlisted suite runtime files, writes the package README banner,
and generates `release-manifest.json` (see [Release manifest](#release-manifest-fields)
below). Two builds from the same revision produce byte-identical manifests and file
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
node launcher/main.ts --peer-root C:\Git [--workspace C:\path\to\approved-directory] [--close-on-stdin-end]
```

- `--peer-root` is required and must be the absolute directory holding the three pinned
  peer checkouts verified above.
- **Workspace authority is absent unless an existing ordinary directory is explicitly
  supplied with `--workspace`.** Without it the shell runs with an `unapproved` workspace
  and every read/save/transfer request is denied before touching the filesystem. The
  workspace is the only location the suite ever writes; the journal lives inside it at
  `.studio-state/transfers/` and is reserved (read/save/transfer refuse that prefix).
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

The suite does not bundle those CDN assets. A network-restricted deployment should be
treated as an unsupported mode for the Notepad, Markdown, and Notebook editors until a
distribution decision provides local assets; Markdown mounts its editor but loses
preview, highlighting, fonts, and initial content. This replaces the earlier blanket
statement that the standalone pages work offline.

## Upgrade and rollback

The rehearsal command exercises exactly this sequence outside the checkout:

```powershell
node scripts/release-rehearse.mjs --peer-root C:\Git [--out C:\new\evidence-directory]
```

It builds the current package and the previous-baseline package (the accepted MG4
revision `b256d75ecf2001a9c51ce68ead5063b6d4847c34`, exported read-only with
`git archive`), installs the current package, rolls back to the baseline, and upgrades
back to current against one workspace fixture, asserting that workspace bytes, journal
files, and the three served pin hashes are unchanged at every step. It records the
baseline honestly: its `POST /api/v1/transfer` is 404 and it advertises no execution
origin.

Manual procedure (the release route this rehearsal proves):

1. **Install / upgrade.** Stop the running launcher (Ctrl+C). Copy the new package
   directory over its own files into a fresh directory (packages are self-contained;
   never edit an installed package in place). Start it with the same `--peer-root` and
   `--workspace`. The workspace and its `.studio-state/transfers/` journal are untouched
   by install, upgrade, or rollback; a `pending` journal record reconciles deterministically
   at startup, and replaying a committed `transferId` returns the stored receipt without
   writing.
2. **Rollback (suite-level).** Stop the launcher. Start the **previous package directory**
   the same way. Workspace documents survive; standalone pages and adapter behavior are
   byte-identical at the same pins. Rolling back past MG5 means the transfer route and
   the journal's suite-side handling disappear (records stay on disk inert); the
   documented upgrade path restores them.
3. **Rollback (standalone, the permanent escape hatch).** Stop the launcher and open the
   unchanged pinned standalone page from its own checkout, exactly as before the suite
   existed (for example `git -C C:\Git\notepad_studio cat-file blob
   3d4bda0f04634bf5feffa1876316a9f0e1084018` reproduces `/notepad.html`). Each accepted
   gate kept this path; it never depends on the suite.

## Licenses and notices

- The suite itself is a **private, unlicensed project** (`"private": true`); this release
  grants no license to the suite.
- The three peers — Notepad Studio, Markdown Studio, and Notebook Studio — are **GPLv3**
  and stay in their own repositories at their pinned commits. **Peer bytes are not
  distributed** in any package; the launcher serves the user's own pinned checkout blobs
  at run time. No peer license text is copied into the package.
- **Pyodide** (0.25.1) and other CDN assets are fetched at run time from their pinned
  origins and are **not distributed**.
- The package README records the same facts; this section is the release notice.

## Limitations

- No installer, no auto-update, no telemetry, and no public distribution channel. Setup
  is documented manual steps against a peer root the user provides.
- Verified platform scope: Windows (this environment) and WSL2 per the gate evidence
  rows; other platforms are untested.
- Execution requires the pinned CDN at run time; offline execution fails honestly, and
  the Notepad and Notebook editors are not offline-ready (see the measured table above).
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
- Workspace writes are capped (32 MiB files, 2 MiB JSON requests); the service trusts the
  local filesystem namespace and is not a hostile-filesystem or same-user TOCTOU barrier
  (see the [MG3 handoff](handoffs/mg3.md)). Keep ordinary backups for valuable data.

## Planned workbenches

CSV Studio (US-006) and Structured Studio (US-007) are **planned**, not delivered. Their
proposal handoffs and acceptance fixtures are in
[the workbenches handoff](handoffs/workbenches.md); they require an explicit scope
decision before implementation and are not part of this release.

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
| `version` | The checkout's `VERSION` (`0.1.0`) |
| `node` | Node version used at build time |
| `suite.revision`, `suite.tree` | The suite checkout's `git rev-parse HEAD` / `HEAD^{tree}` |
| `peers.<app>` | `sourceRepo`, `sourceFile`, `commit` (launcherPin), `blob` (git blob OID), `bytes` (raw length), `sha256` (or `null` when the manifest records none) for `markdown`, `notepad`, `notebook` |
| `files` | Path → SHA-256 for every packaged file (slash-delimited, sorted), excluding the manifest itself |

Determinism: two builds from the same revision produce identical manifest bytes and
identical file hashes.

## Verification history

Pin verification, the rehearsal, two-build determinism, the documented-setup smoke
launch, and the six accepted regression batteries are recorded with the MG7 gate
evidence alongside [docs/handoffs/mg7.md](handoffs/mg7.md).
