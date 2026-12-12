# MG7 release and rollback

**Status:** approved by the Architect on `phase/mg4-workbench-notebook`, based on the accepted MG6 gate `7baf516ebd4a1abb58fd8964fba11269745fe942` (tree `94a6ffd10600d6dd816df36f2afeade0e09f5ff1`). This is the final gate.

Requirements: US-002, US-008 (primary), with US-001, US-003, US-004, and US-005 retained. This gate makes no new product-behavior claim; it makes the existing gates installable, verifiable, upgradeable, and reversible.

## Scope

- **Release form:** a documented private setup, not a public distribution. The project is `"private": true` and carries no license grant. The three legacy peers are GPLv3 and are **never bundled**; the launcher serves their pinned unmodified blobs from a user-provided peer root at run time. The release record states this in plain terms and lists the peer licenses and pinned revisions.
- **Setup:** documented prerequisites (Node 24.20.0), how to obtain the three peers at their pinned commits, the launcher command, workspace approval, the execution CDN dependency, and the standalone rollback path.
- **Pin verification:** a suite-owned check that the supplied peer root matches the three recorded commits/blobs (HEAD, blob OID, byte length, SHA-256) before launch, failing closed with the exact mismatch.
- **Upgrade and rollback rehearsal:** build the current package and a previous-baseline package (the accepted MG4 revision `b256d75e`), install the current one, run it against a workspace, replace it with the previous package (rollback), run that, and restore the current package (upgrade), proving workspace documents, the journal, and the standalone pages survive every step. The rehearsal records each launcher's behavior honestly, including that the previous baseline has no transfer/exec features.
- **Release test evidence:** reproducible package bytes, setup-document accuracy, clean-directory launch, pin verification, the upgrade/rollback rehearsal, offline behavior (pins are local; execution needs the CDN), license/notice record, and the full accepted regression suite.
- **Version:** record the release as `0.1.0` in a version file used by the setup document and the package banner.

Out of scope: public distribution, a license grant for the suite, bundling peer bytes or CDN assets, installers, auto-update, telemetry, and any change to product behavior or the pinned peers.

## Design

1. **Version and pins.** Add `VERSION` (`0.1.0`) and a release manifest generated at build time that records the suite revision/tree, `VERSION`, the three peer commits/blobs/lengths/SHA-256, the Node version, and the package file hashes.
2. **`scripts/verify-pins.mjs`.** A standalone check (`node scripts/verify-pins.mjs --peer-root <dir>`) that reads the three derivation manifests and verifies each peer's HEAD commit, source blob OID, byte length, and SHA-256 via `git -C <peer> show <commit>:<file>`. Exit 0 with a one-line record per peer, or exit non-zero with the exact mismatch. It must not require a workspace and must not write anything.
3. **Release package.** `scripts/package-mg3.mjs` continues to build the allowlisted suite files (no peer bytes). The release document names the package output, the setup steps, and the peer acquisition command (`git clone` then `git checkout <pin>`).
4. **Rehearsal.** `scripts/release-rehearse.mjs` (or documented manual steps) builds the current package and a previous-baseline package from `b256d75e` into separate directories, copies a workspace fixture, runs each launcher once (read + save + a transfer where supported), and records file hashes before/after. It runs entirely outside the checkout and never mutates the peers.
5. **Licenses and notices.** `docs/release.md` records that the suite is a private, unlicensed project; the three peers are GPLv3; peer bytes are not distributed; the suite loads their pinned blobs at run time from the user's own checkout; Pyodide is fetched from the pinned CDN at run time and is not distributed. No license text is copied into the package.

## Deliverables

- `VERSION`, `docs/release.md` (setup, pins, licenses, upgrade, rollback, limitations, version).
- `scripts/verify-pins.mjs` and `scripts/release-rehearse.mjs` (or equivalent documented steps with a scripted rehearsal).
- `scripts/check-mg7.mjs`: independent battery.
- `scripts/package-mg3.mjs`: emit the release manifest described above; keep the allowlist and no peer/CDN bytes.
- `README.md`: point to the release document and the pin verification command.

## Acceptance evidence

| Check | Expected evidence |
| --- | --- |
| Version and manifest | `VERSION` is `0.1.0`; the built package carries a manifest with the suite revision/tree, peer pins, Node version, and file hashes; two builds from the same revision produce identical manifest content and file hashes. |
| Pin verification | A correct peer root passes with the three recorded pins; a wrong commit, blob, length, or hash fails closed with the exact mismatch; the check writes nothing. |
| Documented setup | A fresh directory containing only the package and a separate peer root starts with the documented command, serves the three pins byte-exactly, and performs a read and save. |
| Upgrade and rollback | Current install → previous-baseline rollback → current upgrade, with workspace bytes, journal state, and standalone pins unchanged at every step; the previous baseline's missing features are recorded, not hidden. |
| Licenses and notices | The release document states the suite's private/unlicensed status, the three GPLv3 peers, that peer bytes and Pyodide are not distributed, and the runtime acquisition paths. |
| Offline behavior | Pins and documents work offline; execution fails honestly without the CDN; the limitation is documented. |
| Regression and platforms | MG3 57/5/3/0, MG4-Notepad 11/0/1, MG4-Markdown 12/0/1, MG4-Notebook 15/0/1, MG5 15/0/1, MG6 14/0/1 unchanged; Windows and WSL2, every non-pass row retained. |

## Roles

Primary coder owns the version/manifest, `scripts/verify-pins.mjs`, the rehearsal, and the release document. Secondary coder owns `scripts/check-mg7.mjs` and must run it against a frozen head. Architect owns this handoff, the model trace, and the gate; QA and Auditor stay independent.

Freeze one candidate before QA and audit. Record failures, unavailable controls, and unrun checks. This closes the migration.
## Gate evidence

**Decision: accepted** on candidate commit `9ac6d3fa01a5bee8c8d2f2f9d2a760a5ac76e2f3` (tree `fd8120913b8855d3cf8f71e863669acc19ca7326`) on `phase/mg4-workbench-notebook`, based on the accepted MG6 gate `7baf516ebd4a1abb58fd8964fba11269745fe942` (tree `94a6ffd10600d6dd816df36f2afeade0e09f5ff1`). The MG7 product candidate is `cb6c23251f18964c09f022a736055872b92179e1`; every later commit touched only `scripts/check-mg7.mjs`. No product behavior changed in this gate. `model/unified-studio.sysml` and `contracts/` were not modified, the pinned peers stay at their accepted revisions, and the launcher, adapters, and six accepted batteries are byte-identical to their accepted commits.

This gate closes the migration: the suite is released as a documented private setup at version `0.1.0`.

### Frozen verification

`scripts/check-mg7.mjs` (28,354 bytes, SHA-256 `27a3706783e16469bcf8546f80a4bdf1ec491d1df9d701b40f8e871e2977b3e4`) ran against the frozen commit:

| Run | Result | Report SHA-256 |
| --- | --- | --- |
| Windows, fresh evidence directory | 10 pass / 0 fail / 1 unrun, exit 0 | `f162aa503730d164445e7b68ad336999d304fba664366ed564d2f501640c27c3` |
| WSL2 (bundle of the same commit, Linux-local clone) | 10 pass / 0 fail / 1 unrun, exit 0 | `ccc47a7033329b8b04aeaba63d17dccf14eb2cd38ec90bc49e47392b10ba3799` |
| Independent QA | `10 pass / 0 fail / 1 unrun, exit 0` | ``5bc7921d5fffa5e92d4486b1f6894bcaa52788aba5e7148798a43a4b588b7265`` |

Status vector SHA-256 is `0af122328a21bf77a9fe991d747612b83504d888cde0e46718260dad754ef35e` on Windows and `0402ff50ad10070837cc95c422d34ed1dab793902de0b6cc0f18bc458b144485` on WSL2; the vectors differ only by the platform-row swap.

### What the battery proves

- `MG7-ID-01`: frozen head/tree, clean tree, tracked battery, `VERSION` exactly `0.1.0`, and every one of the 18 packaged paths byte-equal to its committed blob (so a stale stat cache cannot mask a packaged-byte edit).
- `MG7-PINS-01`: `scripts/verify-pins.mjs --peer-root C:\Git` prints the three manifest pins and passes; an unrelated scratch peer root fails closed with an exact `FAIL <app> <field>: expected … observed …` on stderr; the check writes nothing and leaves the real peers unchanged.
- `MG7-PKG-01`: two builds from the same revision produce byte-identical `release-manifest.json` and identical file hashes; the manifest records `version`, suite revision/tree, the Node version, all three peer pins, and every packaged file hash; no peer bytes, runtime assets, or CDN content.
- `MG7-SETUP-01`: a fresh package starts with the documented command, serves the three pins byte-exactly, reads and saves, commits a transfer, and keeps the packaged execution boundary (exact CSP, API 404).
- `MG7-REH-01`: the upgrade/rollback rehearsal passes all 21 assertions; install-current → rollback-baseline → upgrade-current leaves workspace bytes, journal files, and pin hashes identical; the baseline honestly reports `transferProbeStatus: 404` and no `execOrigin`.
- `MG7-LIC-01`: the release document records the private/unlicensed suite, the three GPLv3 peers, and that neither peer bytes nor Pyodide are distributed; the package contains no license/notice files it must not.
- `MG7-OFF-01`: pins are served locally without a network fetch; the release document states the execution CDN dependency and offline limitation.
- `MG7-REG-01`: the MG6 chain at 14/0/1 with nested MG5 15/0/1, MG4-Notebook 15/0/1, MG4-Notepad 11/0/1, MG3 57/5/3/0, MG4-Markdown 12/0/1; all six accepted batteries are byte-identical to their accepted revisions.
- `MG7-PLAT-01/02`: Windows and WSL2, with the other host retained `unrun`.

### Release record

- Version `0.1.0` (`VERSION`), release manifest generated into the package, deterministic for the same revision.
- The suite is a **private, unlicensed project**, not a public distribution. The three peers are GPLv3 and are not bundled; users obtain them separately at the recorded commits (`f9e0dedc…`, `cc35dcf8…`, `c5b76606…`) and verify them with `scripts/verify-pins.mjs` before launch. Pyodide is fetched from the pinned CDN at run time and is not distributed.
- `docs/release.md` records prerequisites (Node 24.20.0), peer acquisition, pin verification, the launcher command, workspace approval, upgrade/rollback steps, licenses/notices, limitations, and the manifest fields.

### Recorded deviations

1. **Verifier role.** The secondary coder delivered skeletons for the three preceding gates; for MG7 the Architect assumed the verifier role from the outset, did not implement the product, and recorded it in the battery header. QA and the Auditor reviewed the instrument and product independently.
2. **Documented setup, not a public distribution.** The project is private and carries no license grant; publishing a package without a license would be a legal overreach. The release is therefore a setup plus a reproducible package, and the peer and Pyodide licenses are recorded rather than satisfied by redistribution.
3. **Pin check is stricter than the runtime need.** `verify-pins` requires each peer HEAD to equal the recorded commit, while the launcher only needs the pinned objects; recording the stricter check is deliberate.
4. **Checkout integrity (found by independent QA, fixed before the final run).** `git status` was masked by a stale index stat cache: `contracts/v1/index.ts` on disk held CRLF bytes (13,296 B) while the committed blob is LF (12,977 B), so the first Windows package attested bytes not in the frozen revision and the Windows and WSL2 manifests differed in that one file. The file was restored to the committed blob, all 18 packaged paths were verified byte-equal to `HEAD`, and the battery now asserts every packaged path against its committed blob instead of relying on `git status`. The final Windows and WSL2 manifests are identical. The release build still assumes a canonical checkout whose packaged bytes match the commit; the self-check enforces it.

### Verifier notes carried forward

The focused QA recheck closed the release-blocking findings and left three non-blocking notes: the packaged-byte assertion covers the 18 packaged files and the battery but not the three release scripts (`package-mg3.mjs`, `verify-pins.mjs`, `release-rehearse.mjs`), which would require both a masked `git status` and a tampered release script to escape (recorded as a verifier follow-up); the peer working trees themselves hold CRLF bytes while their committed blobs are LF, which does not affect the suite because pin verification and serving read the Git object store (recorded for the peer owners); and the rehearsal row trusts the rehearsal's own report, which QA independently cross-checked against the real bytes and pin hashes. None affects an acceptance claim.

### Retained non-gate runs

- Independent QA found the CRLF contract-file masking described in deviation 4 before closure; the pre-fix Windows run at `89b82376` (report `94ec6c78…`) is retained, and the release was re-run after restoring the file and hardening the identity row.
- The MG7 implementation worker's first regression chain stopped because `check-mg4.mjs` rejects URL literals in `scripts/package-mg3.mjs`; the generated banner was reworded. A second chain hit a nested Markdown editor-readiness flake. Both are retained in the worker's log and are not gate evidence.
- Architecture and deliverable checks during verifier authoring exposed three battery defects — the pin-failure text on stderr, the pretty-printed rehearsal report, and the baseline probe field name — all fixed in the battery; no product defect was found.

### Environment note

WSL2 uses the prepared toolchain under `~/.cache/unified-studio-ag0`; the revision is delivered as a Git bundle into a Linux-local clone, as at MG4–MG6. The rehearsal builds a baseline package from the accepted MG4 tree with `git archive`, leaving the pinned peers and the real worktree untouched.

Model trace for this gate: Architect session `opencode/deepseek-v4.1-flash-free` against the configured `openai/gpt-6.2-sol` default; primary coder `alibaba-token-plan/qwen3.8-flash`; secondary coder `openai/gpt-6-luna` (skeletons; verifier authored by the Architect); QA `opencode-go/minimax-m3.1-flash`; Auditor `opencode-go/gemini-4-argon`. QA verdict `PASS (initial and focused recheck)` and Auditor verdict `PASS` on the frozen revision. Evidence remains in OpenCode scratch under `mg7-verify/`, `mg7-gate-evidence.md`, and `~/.cache/unified-studio-ag0/mg7-evidence-wsl/`.