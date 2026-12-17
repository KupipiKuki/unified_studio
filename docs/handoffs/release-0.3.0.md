# Release gate - Unified Studio 0.3.0

**Status:** authorized by the Architect on 2026-12-17, open. Base revision `b700caf0ffcf7328f5a1f6be4ce228af663a139a` (tree `10776f9afd27c57a27580684df68545e0f9b6b27`), the accepted Structured serializers post-merge line.

Requirement: **US-002, US-004, US-006, US-007, US-008** release verification. The release gate advances the private documented setup from the MG7 `0.1.0` and 0.2.0 records to **`0.3.0`**, bringing the accepted post-0.2.0 product gates (CSV Studio US-006 increments 4-5 and Structured Studio US-007 increments 6-10) into the version, release record, roadmap, package manifest, and annotated tag. It adds no product behavior; every product byte and accepted workbench battery is frozen.

## Scope

Authorized paths:

- `VERSION` - advance from `0.2.0` to `0.3.0` (one semantic version line plus newline).
- `docs/release.md` - advance the release record to 0.3.0: private setup at 0.3.0, current launcher pointer/reopen flags and workspace approval, 0.3.0 package contents (30 runtime files + generated README + manifest = 32 entries), offline statements including current suite-owned workbench features, delivered CSV increments 1-5 and Structured increments 1-10 with handoff links, limitations, verifier history including 0.2.0 and 0.1.0, version field, and current release manifest fields.
- `README.md` - mark delivered in 0.3.0, update the release section to `0.3.0` / tag `v0.3.0`, and update the roadmap header/status to 0.3.0.
- `docs/architecture.md` - status records the accepted 0.3.0 release gate and tag while retaining 0.2.0 history; roadmap intro notes release 0.3.0 incorporates the post-0.2.0 increments.
- `scripts/check-mg7.mjs` - change-controlled amendment only: `VERSION` -> `"0.3.0"`, `MG7-LIC-01` document needle `"0.2.0"` -> `"0.3.0"`. `PACKAGED` remains the exact 30 current runtime package inputs; all behavioral assertions, expected counts, and frozen checks are unchanged.
- `scripts/check-mg7-remediation.mjs` - change-controlled amendment only: `VERSION` -> `"0.3.0"`. `PACKAGE_INPUTS` remains the exact 30 current runtime package inputs plus `VERSION`; all behavioral assertions, selection expectations, release-script byte checks, and expected nested counts are unchanged.
- `scripts/check-release-0.3.0.mjs` - new independent release-gate battery authored by the Architect (adapted from the accepted 0.2.0 release battery with the 0.3.0 version/base/scope, enhanced delivery/limitation docs checks, and historical `v0.2.0` tag-ancestry protection).
- `docs/handoffs/release-0.3.0.md` - this handoff and gate record.

**Tag:** annotated tag `v0.3.0` on the frozen candidate commit. The Architect creates/moves the tag only when the candidate is frozen; the battery asserts the tag is annotated, its peeled commit is an ancestor of HEAD, its commit `VERSION` is `0.3.0\n`, its tree matches its commit, its annotation names 0.3.0, and the historical `v0.2.0` tag still peels to `8ce4016896d97a9e2cbcd24510f9736275d2060c` and is an ancestor of HEAD. If the candidate changes before closure, the Architect deletes and recreates `v0.3.0` at the new frozen candidate.

**Frozen, do not modify:** all product code (`launcher/`, `adapters/`, `workbenches/`, `contracts/`), `model/`, fixtures, `scripts/package-mg3.mjs`, `scripts/verify-pins.mjs`, `scripts/release-rehearse.mjs`, every other accepted battery (including `scripts/check-release-0.2.0.mjs` and all CSV/Structured batteries), `opencode.json`, `package.json`, `.gitattributes`, and prior handoff gate records including `docs/handoffs/release-0.2.0.md`. If a frozen file appears to need a change, stop and raise change control.

Out of scope: product behavior changes, format conversion, schema validation, DTD/entity expansion, HTML rendering/preview/execution, offline peer/CDN assets, distribution/licensing decisions, installer/auto-update/telemetry, Pyodide heap cap, and size-cap changes.

## Behavior contract

1. **Version.** `VERSION` is exactly `0.3.0\n`; `package.json` stays private/unlicensed (`"private": true`). `docs/release.md`, `README.md`, and `docs/architecture.md` report `0.3.0`; the release document carries the standard `GPL`, `not distributed`, `private`, `CDN`/offline, limitations, delivered-workbenches-at-0.3.0, manifest-fields, and history statements. No working document still describes CSV or Structured as planned/not delivered, says CSV execution or last-workspace reopening remains planned, says CSV is neither a transfer source nor a target, says Structured transfers/tree edits/serializers remain planned/out of scope, or omits deferred format conversion/schema/DTD/rendering limitations. README no longer references 0.2.0 as current.
2. **Tag.** `refs/tags/v0.3.0` is an annotated tag (`git cat-file -t` = `tag`) whose peeled commit is an ancestor of candidate HEAD with peeled tree equal to its commit's tree, commit `VERSION` `0.3.0\n`, annotation naming `0.3.0`, and tag name `v0.3.0` named in `docs/release.md`. Historical `v0.2.0` remains annotated, peels to `8ce4016896d97a9e2cbcd24510f9736275d2060c`, and is an ancestor of HEAD.
3. **Package manifest.** `node scripts/package-mg3.mjs <new-external-dir>` builds the 32-entry package (30 allowlisted runtime inputs, generated `README.md`, `release-manifest.json`). Two builds from the candidate are byte-identical in manifest and file hashes. `release-manifest.json` records `kind` `unified-studio-release-manifest`, `schemaVersion` 1, `version` `0.3.0`, `node`, `suite.revision` = candidate HEAD, `suite.tree` = candidate tree, `inputsVerifiedAgainst` = candidate HEAD, the three peer pins (commit/blob/bytes/sha256 from their derivation manifests), and `files` hashing all 31 non-manifest files. The packer's fail-closed HEAD-byte verification remains intact.
4. **Package contents and boundaries.** The package contains exactly the 30 runtime inputs (launcher/shell, contracts, three peer adapters with derivation builders/manifests, seven CSV Studio assets, six Structured Studio assets), generated README, and manifest. It contains no peer bytes, no `.wasm`/`.whl`/`.zip`, and no license/notice files. The generated package README names release `0.3.0`, `docs/release.md`, CSV and Structured assets, and the private/not-distributed position.
5. **Packaged smoke.** The packaged launcher starts with a workspace and serves the three pinned standalone pages byte-exact, the suite-owned CSV and Structured standalone pages/scripts/adapters and derived workbench pages (derived pages carry `frame-ancestors <suite>` only; standalone pages carry no CSP), and keeps peer `/api/v1/*` unavailable. Suite `/session.json` exposes the three origins.
6. **Upgrade/rollback rehearsal.** `scripts/release-rehearse.mjs --peer-root <root> --out <dir> --expect-head <candidate>` passes: current package install, rollback to the MG4 baseline, and upgrade back to current preserve workspace bytes, journal state, and pin hashes; the current package manifest embedded in the rehearsal records version `0.3.0` and candidate identity; baseline missing features are recorded honestly.
7. **Amended release batteries at 0.3.0.** `scripts/check-mg7.mjs` (service rows, no browser) and `scripts/check-mg7-remediation.mjs` (`--browser --playwright-module` and `--controls`, full Windows host) pass at the candidate head. `check-mg7` verifies version/package/pins/setup/rehearsal/licenses/offline; the remediation battery verifies keys/HEAD-bound package inputs, deterministic builds, fail-closed controls (`MGRM-PKG-02`), Markdown foreign-origin behavior, the evaluated historical chain, host platform policy, and its own frozen self-check. Existing expected nested counts and frozen accepted batteries remain unchanged.
8. **Tag/manifest binding.** The package built at the candidate has `releaseManifest.suite.revision` equal to the commit peeled from `v0.3.0`, `suite.tree` equal to its tree, and `version` `0.3.0`; the rehearsal report's embedded current manifest agrees.
9. **Rollback.** Reverting `phase/release-0.3.0` to `b700caf` restores `VERSION` `0.2.0`, the 0.2.0 release/README/architecture text, the two MG7 battery constants, and removes the new release battery and handoff; tag `v0.3.0` is a release annotation and must be deleted when the candidate is withdrawn. The historical `v0.2.0` tag remains untouched.

## Change-control record

The release gate changes only release metadata and release-verification scaffolding:

1. `scripts/check-mg7.mjs`: `VERSION` `0.2.0` -> `0.3.0`; `MG7-LIC-01` document needle `0.2.0` -> `0.3.0`. `PACKAGED` remains the exact 30 current runtime package inputs. Behavioral assertions, expected counts, and frozen battery checks unchanged.
2. `scripts/check-mg7-remediation.mjs`: `VERSION` `0.2.0` -> `0.3.0`. `PACKAGE_INPUTS` remains the exact 30 runtime package inputs plus `VERSION`. Checks, thresholds, selection expectations, release-script byte checks, and expected counts unchanged.
3. No other accepted battery, fixture, package script, or historical release record is modified.

## Roles

- **Architect** (`opencode/deepseek-v4.1-flash-free`, configured default `openai/gpt-6.2-sol`): VERSION, release/README/roadmap documents, release battery, MG7 battery change-control amendments, tag, gate record.
- **Primary coder** (Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`): not used (no behavior change is authorized; recorded as not used).
- **QA/QC** (`openai/gpt-6-luna` via OpenAI provider route): independent release battery run, tag/package/manifest verification, and package/smoke checks.
- **Auditor** (Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`): scope, version/tag/manifest conformance, change control, and evidence review.

## Acceptance evidence

| ID | Check | Expected evidence |
| --- | --- | --- |
| `REL-SELF-01` | Frozen identity, clean tree, scope, route and frozen-path boundary | `--expect-head` matches, clean, battery tracked, diff since `b700caf` lists only the eight authorized paths, frozen product/adapters/workbenches/contracts/model/package script/release scripts/other batteries/historical release handoff unchanged, `launcher/main.ts` API literals still only `/api/v1/read` and `/api/v1/save` |
| `REL-VERSION-01` | Version `0.3.0`, private metadata, annotated `v0.3.0` tag, historical `v0.2.0` tag | `VERSION` exactly `0.3.0\n`; `package.json` private; `refs/tags/v0.3.0` type `tag`, peeled commit ancestor of HEAD, peeled tree = commit tree, commit `VERSION` `0.3.0\n`, annotation names `0.3.0`, release record names `v0.3.0`; `v0.2.0` still peels to `8ce4016896d97a9e2cbcd24510f9736275d2060c` and is an ancestor of HEAD |
| `REL-DOCS-01` | Release, README, and architecture documents describe delivered 0.3.0 | `0.3.0`, `v0.3.0`, GPL/private/not-distributed/CDN/offline, delivered CSV/Structured sections and all increment 1-10 links, no stale planned/not-delivered or deferred-feature claims, limitations naming deferred format conversion/schema/DTD/rendering, 30 inputs/32 entries, verification history; README marks both delivered and has no stale 0.2.0; architecture links `release-0.3.0.md#gate-evidence` |
| `REL-PKG-01` | Package determinism, manifest, contents, boundaries, smoke | Two byte-identical builds; manifest version 0.3.0, candidate suite revision/tree, inputsVerifiedAgainst, three peer pins, hashes for all 31 files, 32 entries, exact 30 runtime inputs; no peer/runtime/license artifacts; packaged launcher serves pinned pages and suite CSV/Structured routes, CSPs, and session; peer API closed |
| `REL-REHEARSE-01` | Upgrade and rollback rehearsal | `release-rehearse.mjs --expect-head` exit 0, report status pass, all assertions pass, steps install-current/rollback-baseline/upgrade-current, embedded current manifest version 0.3.0 and candidate identity |
| `REL-MG7-01` | Amended MG7 battery | `check-mg7.mjs` without browser passes all service rows (ID/PINS/PKG/SETUP/REH/LIC/OFF), no failures; browser/platform rows stay recorded unrun with reasons |
| `REL-MGRM-01` | Amended post-MG7 remediation battery | `check-mg7-remediation.mjs` with browser/Playwright/controls passes ID/PKG-01/PKG-02/SEL-01/MD-01/REG-01/host platform/SELF-01; no fail/blocked; non-host platform unrun; nested counts unchanged |
| `REL-SELF-02` | Final self-check | Worktree clean after all batteries, battery bytes equal committed HEAD, tag still peels to a 0.3.0 commit ancestor of HEAD, historical v0.2.0 remains intact |

Rows that cannot run on a host are recorded `unrun` or `blocked` with the reason and are never upgraded later.

## Rollback

Revert the phase branch to `b700caf`; restore the 0.2.0 VERSION/release/README/architecture text, revert the two MG7 battery amendments, remove the new release battery and handoff, and delete tag `v0.3.0` if the candidate is withdrawn (leave `v0.2.0` untouched). The release battery's `REL-SELF-01` asserts the exact authorized path set on every run.

## Gate evidence

Pending final gate acceptance; the verification evidence and decision are recorded here when the gate closes.
