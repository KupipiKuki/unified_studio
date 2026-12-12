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