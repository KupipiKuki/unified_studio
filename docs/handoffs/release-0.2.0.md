# Release gate - Unified Studio 0.2.0

**Status:** authorized by the Architect on 2026-12-16, open. Base revision `1d2bdc6209aef339035008f093371caf962e1f75` (tree `37c640b6e9d54c9d972eafe569398b77063d5c73`), the accepted Structured editing post-merge line.

Requirement: **US-002, US-004, US-006, US-007, US-008** release verification. The release gate advances the private documented setup from the MG7 `0.1.0` record to **`0.2.0`**, bringing the post-MG7 product gates (CSV Studio US-006 increments 1-3 and Structured Studio US-007 increments 1-5) into the version, release record, roadmap, package manifest, and annotated tag. It adds no product behavior; every product byte and accepted workbench battery is frozen.

## Scope

Authorized paths:

- `VERSION` - advance from `0.1.0` to `0.2.0` (one semantic version line plus newline).
- `docs/release.md` - advance the release record to 0.2.0: private setup at 0.2.0, 0.2.0 package contents (30 runtime files + generated README + manifest = 32 entries), offline statements for the suite-owned workbenches, delivered workbench sections with deferred work, limitations, version field, and verification history.
- `README.md` - mark CSV Studio (US-006, delivered) and Structured Studio (US-007, delivered), update the release section to `0.2.0` / tag `v0.2.0`, and update the roadmap rows and open-items context.
- `docs/architecture.md` - status records the accepted 0.2.0 release gate and tag.
- `scripts/check-mg7.mjs` - change-controlled amendment only: `VERSION` -> `0.2.0`, `PACKAGED` list -> the exact 30 current package runtime inputs, release-document needle -> `0.2.0`. Every behavioral assertion and expected regression count is unchanged.
- `scripts/check-mg7-remediation.mjs` - change-controlled amendment only: `VERSION` -> `0.2.0`, `PACKAGE_INPUTS` -> the exact 30 runtime inputs plus `VERSION`. Every behavioral assertion, selection expectation, release-script byte check, and expected nested count is unchanged.
- `scripts/check-release-0.2.0.mjs` - new independent release-gate battery authored by the Architect.
- `docs/handoffs/release-0.2.0.md` - this handoff and gate record.

**Tag:** annotated tag `v0.2.0` on the frozen candidate commit. The Architect creates/moves the tag only when the candidate is frozen; the battery asserts the tag is annotated and peels to the candidate HEAD/tree. If the candidate changes, the Architect deletes and recreates the tag at the new frozen candidate.

**Frozen, do not modify:** all product code (`launcher/`, `adapters/`, `workbenches/`, `contracts/`), `model/`, fixtures, `scripts/package-mg3.mjs`, `scripts/verify-pins.mjs`, `scripts/release-rehearse.mjs`, every other accepted battery (`scripts/check-csv*.mjs`, `scripts/check-structured*.mjs`, `scripts/check-mg3.mjs` through `scripts/check-mg6.mjs`), `opencode.json`, and the prior handoff gate records. If a frozen file appears to need a change, stop and raise change control.

Out of scope: product behavior changes, tree edits/serializers, CSV transfers/execution/last-workspace reopening, offline peer/CDN assets, distribution/licensing decisions, installer/auto-update/telemetry, Pyodide heap cap, and size caps.

## Behavior contract

1. **Version.** `VERSION` is exactly `0.2.0\n`; `package.json` stays private/unlicensed (`"private": true`). `docs/release.md`, `README.md`, and `docs/architecture.md` report `0.2.0`; the release document carries the standard `GPL`, `not distributed`, `private`, `CDN`/offline, limitations, delivered-workbenches, manifest-fields, and history statements. No working document still describes CSV Studio or Structured Studio as planned/not delivered.
2. **Tag.** `refs/tags/v0.2.0` is an annotated tag (`git cat-file -t` = `tag`) whose peeled commit is the frozen candidate HEAD and whose peeled tree equals `HEAD^{tree}`; the release record names the tag.
3. **Package manifest.** `node scripts/package-mg3.mjs <new-external-dir>` builds the 32-entry package (30 allowlisted runtime inputs, generated `README.md`, `release-manifest.json`). Two builds from the candidate are byte-identical in manifest and file hashes. `release-manifest.json` records `kind` `unified-studio-release-manifest`, `schemaVersion` 1, `version` `0.2.0`, `node`, `suite.revision` = candidate HEAD, `suite.tree` = candidate tree, `inputsVerifiedAgainst` = candidate HEAD, the three peer pins (commit/blob/bytes/sha256 from their derivation manifests), and `files` hashing all 31 non-manifest files. The packer's fail-closed HEAD-byte verification remains intact.
4. **Package contents and boundaries.** The package contains exactly the 30 runtime inputs (launcher/shell, contracts, three peer adapters with derivation builders/manifests, seven CSV Studio assets, six Structured Studio assets), generated README, and manifest. It contains no peer bytes, no `.wasm`/`.whl`/`.zip`, and no license/notice files. The generated package README names release `0.2.0`, `docs/release.md`, CSV and Structured assets, and the private/GPL/no-distribution position.
5. **Packaged smoke.** The packaged launcher starts with a workspace and serves the three pinned standalone pages byte-exact, the suite-owned CSV and Structured standalone pages/scripts/adapters and derived workbench pages (derived pages carry `frame-ancestors <suite>` only; standalone pages carry no CSP), and keeps peer `/api/v1/*` unavailable. Suite `/session.json` exposes the three origins.
6. **Upgrade/rollback rehearsal.** `scripts/release-rehearse.mjs --peer-root <root> --out <dir> --expect-head <candidate>` passes: current package install, rollback to the MG4 baseline, and upgrade back to current preserve workspace bytes, journal state, and pin hashes; the current package manifest embedded in the rehearsal records version `0.2.0` and candidate identity; baseline missing features are recorded honestly.
7. **Amended release batteries at 0.2.0.** `scripts/check-mg7.mjs` (service rows, no browser) and `scripts/check-mg7-remediation.mjs` (`--browser --playwright-module` and `--controls`, full Windows host) pass at the candidate head. `check-mg7` verifies version/package/pins/setup/rehearsal/licenses/offline; the remediation battery verifies keys/HEAD-bound package inputs, deterministic builds, fail-closed controls (`MGRM-PKG-02`), Markdown foreign-origin behavior, the evaluated historical chain, host platform policy, and its own frozen self-check. Existing expected nested counts and frozen accepted batteries remain unchanged.
8. **Tag/manifest binding.** The package built at the candidate has `releaseManifest.suite.revision` equal to the commit peeled from `v0.2.0`, `suite.tree` equal to its tree, and `version` `0.2.0`; the rehearsal report's embedded current manifest agrees.
9. **Rollback.** Reverting `phase/release-0.2.0` to `1d2bdc6` restores `VERSION` `0.1.0`, the 0.1.0 release/README/architecture text, the two MG7 battery constants/lists, and removes the new battery and handoff; the tag `v0.2.0` is a release annotation and must be deleted when the candidate is withdrawn.

## Change-control record

The release gate changes only release metadata and release-verification scaffolding. The two accepted MG7 batteries pin `0.1.0` and the 0.1.0 package input lists. Their amendments are recorded here:

1. `scripts/check-mg7.mjs`: `VERSION` `0.1.0` -> `0.2.0`; `PACKAGED` becomes the exact 30 current runtime package inputs (the historical 18-entry list predates CSV and Structured assets and the root `README.md` entry was not a package input copy); `MG7-LIC-01` document needle `0.1.0` -> `0.2.0`. Behavioral assertions, expected counts, and frozen battery checks unchanged.
2. `scripts/check-mg7-remediation.mjs`: `VERSION` `0.1.0` -> `0.2.0`; `PACKAGE_INPUTS` becomes the exact 30 runtime package inputs plus `VERSION` (historically 17 plus `VERSION`). Checks, thresholds, selection expectations, release-script byte checks, and expected counts unchanged.
3. No other accepted battery or fixture is modified.

## Roles

- **Architect** (`opencode/deepseek-v4.1-flash-free`): VERSION, release/README/roadmap documents, release battery, MG7 battery change-control amendments, tag, gate record.
- **Primary coder** (Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`): not required unless a release-script/doc defect requires an authorized code change; otherwise recorded as not used.
- **QA/QC** (`openai/gpt-6-luna`): independent release battery run, tag/package/manifest verification, and hands-on smoke/package checks.
- **Auditor** (Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`): scope, version/tag/manifest conformance, change control, and evidence review.

## Acceptance evidence

| ID | Check | Expected evidence |
| --- | --- | --- |
| `REL-SELF-01` | Frozen identity, clean tree, scope, route and frozen-path boundary | `--expect-head` matches, clean, battery tracked, diff since `1d2bdc6` only authorized paths (plus docs/), frozen product/adapters/workbenches/contracts/model/package script/release scripts/other batteries unchanged, `launcher/main.ts` API literals still only `/api/v1/read` and `/api/v1/save` |
| `REL-VERSION-01` | Version and annotated tag | `VERSION` exactly `0.2.0\n`; `package.json` private; `refs/tags/v0.2.0` type `tag`, peeled commit = HEAD, peeled tree = HEAD tree; release record names tag |
| `REL-DOCS-01` | Release, README, and architecture documents | `0.2.0`, `v0.2.0`, GPL/private/not-distributed/CDN/offline, delivered CSV/Structured sections and links, no stale planned/not-delivered claims, limitations for tree edits/serializers/transfers/execution, 30 inputs/32 entries, verification history |
| `REL-PKG-01` | Package determinism, manifest, contents, boundaries, smoke | Two byte-identical builds; manifest version 0.2.0, candidate suite revision/tree, inputsVerifiedAgainst, three peer pins, hashes for all 31 files, 32 entries, exact 30 runtime inputs; no peer/runtime/license artifacts; packaged launcher serves pinned pages and suite CSV/Structured routes, CSPs, and session; peer API closed |
| `REL-REHEARSE-01` | Upgrade and rollback rehearsal | `release-rehearse.mjs --expect-head` exit 0, report status pass, all assertions pass, steps install-current/rollback-baseline/upgrade-current, embedded current manifest version 0.2.0 and candidate identity |
| `REL-MG7-01` | Amended MG7 battery | `check-mg7.mjs` without browser passes all service rows (ID/PINS/PKG/SETUP/REH/LIC/OFF), no failures; browser/platform rows stay recorded unrun with reasons |
| `REL-MGRM-01` | Amended post-MG7 remediation battery | `check-mg7-remediation.mjs` with browser/Playwright/controls passes ID/PKG-01/PKG-02/SEL-01/MD-01/REG-01/host platform/SELF-01; no fail/blocked; non-host platform unrun; nested counts unchanged |
| `REL-SELF-02` | Final self-check | Worktree clean after all batteries, battery bytes equal committed HEAD, tag still peels to candidate HEAD |

Rows that cannot run on a host are recorded `unrun` or `blocked` with the reason and are never upgraded later.

## Rollback

Revert the phase branch to `1d2bdc6`; restore the 0.1.0 VERSION/docs/README/architecture text, revert the two MG7 battery amendments, and delete the `v0.2.0` tag if the candidate is withdrawn. The release battery's `REL-SELF-01` asserts the candidate changed paths since `1d2bdc6` stay in the authorized set.
