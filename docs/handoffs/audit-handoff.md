# Independent audit handoff: project state, remediations, scope drift, and roadmap

**Audit target:** the accepted project state at `c237dc2f891a87c798b3d09e9e38be0ccf2441ec` (tree `289839952fe9dc6ce44866cdd5ae61879d38ab08`). This handoff is a docs-only commit on top of that state; resolve the current tip with `git log -1 --format=%H -- docs/handoffs/audit-handoff.md` and audit the target commit above, not the handoff commit.

**Auditor role:** independent, read-only. Do not modify source, tests, docs, or Git state, and make no commit. Produce one verdict per area plus findings with severity, file/line or command, expected vs observed, and evidence. Treat this document as a claim set to verify, not as evidence.

## 1. Why this audit exists

The migration has recorded accepted gates from AG0 through MG7. This audit is not a repeat of the per-gate QA and Auditor reviews. It asks four cross-cutting questions that no single gate owns:

1. **Project state** — does the repository at the target revision actually match the recorded gate ledger, the requirement trace, and the release record, with no undocumented divergence?
2. **Remediations** — are the peer findings, product defects, verifier defects, and role deviations either closed with evidence or retained honestly with an owner?
3. **Scope drift** — did any gate deliver beyond its approved handoff, silently narrow a deliverable, or let an amendment escape the record?
4. **Roadmap** — is the remaining work accurately stated, correctly owned, and not presented as done?

## 2. Identity and environment

Verify before reading further:

```text
git rev-parse HEAD                 # expect c237dc2f... when reading the target state
git rev-parse 'HEAD^{tree}'        # expect 28983995...
git status --porcelain             # expect empty
git log --oneline -12              # expect the MG7 chain and the gate-record commits
node --version                     # expect v24.20.0
```

Pinned peers (clean at these commits): `notepad_studio` `f9e0dedc13b3902e617e8df8307acccbfcc91a49`, `markdown_studio` `cc35dcf872af4d696f65c2b342e33a9cd6dedd4f`, `notebook_studio` `c5b76606cab0744fb2116a77a10fe8ae6b855b45`. Windows and WSL2 are the supported test hosts; Playwright is expected at `C:\Git\notebook_studio\node_modules\playwright\index.mjs` (Windows) or the prepared WSL2 toolchain under `~/.cache/unified-studio-ag0`.

**Do not rely on `git status` alone.** A stale index stat cache can report clean while a packaged file's bytes differ from its blob. Compare packaged bytes to `git show HEAD:<path>` for the 18 paths listed in `scripts/check-mg7.mjs` (`PACKAGED`), or rebuild a stat-free index (`GIT_INDEX_FILE`, `git read-tree HEAD`, `git diff --name-only`).

## 3. Gate ledger to verify

Each row must be checked against the gate record in the repository and the Git objects. "Counts" are pass/fail/unrun unless noted; MG3 adds info.

| Gate | Accepted candidate | Verifier battery (bytes at target) | Accepted counts | Record |
| --- | --- | --- | --- | --- |
| AG0 | Prototype candidate `d907123469b944f301fd504e4e4462286a49d584` | n/a (ADR + phase record) | n/a | [ADR](../adr/ag0-architecture.md), [phase record](ag0-prototype.md#architecture-gate-decision) |
| MG1 | `060d061d71285ced02b33ff7a57edcaf9cbc002f` (tree `3802eaef82d908721e34113d27fb8e82b81b71da`) | `scripts/check-contracts.mjs` | contract fixtures replay | [MG1](mg1.md#gate-decision) |
| MG2 | Notepad `5e87ab9f2be1c1aeccc2c58cf9530194b2b4357d`; Markdown `32fa3fd0f5f901d03b2869a676e040d1c14348e1`; Notebook `4add6d2e9c1ddb07969b2a0b11dfa603aa0f042a` | app-specific suites + parity runners | accepted per app | [MG2](mg2.md#notepad-pilot-gate-decision) |
| MG3 | `175e9102cfc15a8078f5299fd6285f4c495e7226` (tree `359a98a582428075a55097f7eb57bd6c6d42077e`) | `check-mg3.mjs` (98,403) | 57 / 5 info / 3 unrun / 0 fail | [MG3](mg3.md#gate-evidence) |
| MG4 Notepad | `9cc28b704a58f427da45bc32f31ed409724c69d0` (tree `a4bf69f3383c187bf8219df160a6942536f7a010`) | `check-mg4.mjs` (26,168) | 11 / 0 / 1 | [MG4](mg4.md#gate-evidence) |
| MG4 Markdown | `1968d38dab47dadaa838b2d81bcd3fa5ceebaa45` (tree `d13f28f9aa42bd9c2fb33b91d35afb90209c308d`) | `check-mg4-markdown.mjs` (36,760) | 12 / 0 / 1 | [MG4 Markdown](mg4-markdown.md#gate-evidence) |
| MG4 Notebook | `14ed53c2973e1e2cbb4027db32b3ff4b03db8e85` (tree `142c47dd376d834bf1155638a17a406063caae79`) | `check-mg4-notebook.mjs` (63,268) | 15 / 0 / 1 | [MG4 Notebook](mg4-notebook.md#gate-evidence) |
| MG5 | `09253aa41a66c1ba8016c57f9ecc5ee407e3ab97` (tree `7e608434fa1e35dc18ad4ce492ab6268dfd350fa`); product `98c8572e…` | `check-mg5.mjs` (55,991) | 15 / 0 / 1 | [MG5](mg5.md#gate-evidence) |
| MG6 | `c3e1ff583acfd6b2d9c1209bd32c2694d92dcd60` (tree `25934dfb5792046fefb12fa8b10947509226ed52`); product `9fbb4840…` | `check-mg6.mjs` (43,419) | 14 / 0 / 1 | [MG6](mg6.md#gate-evidence) |
| MG7 | `9ac6d3fa01a5bee8c8d2f2f9d2a760a5ac76e2f3` (tree `fd8120913b8855d3cf8f71e863669acc19ca7326`); product `cb6c2325…` | `check-mg7.mjs` (28,354) | 10 / 0 / 1 | [MG7](mg7.md#gate-evidence) |

Cross-check every candidate with `git cat-file -t <sha>` and `git rev-parse <sha>^{tree}`, and confirm the tree strings in the records match. A gate whose record cites a candidate that does not resolve, or whose tree differs, is a finding.

## 4. Repository map and invariants

- `launcher/`: shell, workspace service, transfer journal, execution host. Product behavior is frozen since MG7 (`git diff cb6c2325 9ac6d3fa -- launcher adapters contracts` must be empty).
- `adapters/{notepad,markdown,notebook}/`: suite-owned adapters, deterministic derivation builders, manifests. Frozen since MG4; `.gitattributes` marks `adapters/** -text`.
- `contracts/v1/index.ts` and `contracts/fixtures/`: MG1 contract surface. Unchanged since MG1.
- `prototypes/ag0/`: AG0 prototype. Unchanged since AG0.
- `model/unified-studio.sysml`: SysML model, unchanged since AG0 (blob `7891347144a3d495cb5b88beac07cff69a84590d`). `model/README.md` is the trace and changes only with gate records.
- `scripts/check-*.mjs`: accepted batteries, each byte-identical to its accepted revision (MG3/MG4 at `b256d75e`, MG5 at `09253aa4`, MG6 at `c3e1ff58`, MG7 at `9ac6d3fa`).
- `docs/`: handoffs, ADR, architecture, release. Gate records append; the release document and this handoff are additions.
- `VERSION`: `0.1.0`.

Verify at minimum:

```text
git diff b256d75e  HEAD -- adapters scripts/check-mg3.mjs scripts/check-mg4.mjs scripts/check-mg4-markdown.mjs scripts/check-mg4-notebook.mjs   # empty
git diff 09253aa4  HEAD -- scripts/check-mg5.mjs   # empty
git diff c3e1ff58  HEAD -- scripts/check-mg6.mjs   # empty
git diff 9ac6d3fa  HEAD -- scripts/check-mg7.mjs   # empty
git diff cb6c2325  HEAD -- launcher adapters contracts model prototypes   # empty
```

Also confirm the three peer working trees are clean at their pins.

## 5. Remediation ledger to verify

Peer-owned findings (the suite records them; it does not claim fixes):

| Finding | Owner | State | What the audit should check |
| --- | --- | --- | --- |
| XS-01 | Notebook Studio | Open | The peer Linux workflow passes from a fixed commit with required history; suite records it as open in [Cross-Studio](cross-studio.md#findings-and-acceptance). |
| XS-02 | Notebook and Notepad Studio | Open | Real-peer HTML probes preserve exact source and activate `html`/`htmlmixed`; suite does not claim cell-level bus parity. |
| XS-03 | Notebook Studio | Open | A failed workspace write after acknowledgment shows pending/retryable, no successful acknowledgment, one durable cell after retry; the suite's own MG5 journal issues a receipt only after a durable write, which is a suite-side mitigation, not a peer fix. |

Product and record remediations found during the gates (verify each is either fixed at the cited commit or retained as a failed run):

- MG2 Notepad sidecar ranges were corrected before freeze after extending past the extracted files (recorded in [MG2](mg2.md)).
- MG4 Markdown's CRLF checkout defect was fixed by `.gitattributes` `adapters/** -text` (commit `00e00710`), after a retained failed verifier run.
- MG4 Notebook's verifier had three vacuous checks (CSP-blocked frame, transient dirty dot, peer-only request capture); they were strengthened, not relaxed, and the pre-fix run (`fda79cba`, report `dee8c544…`) is retained.
- MG5's retained full runs are `windows` (`aee23eb7…`, a zero-counter comparison defect) and `windows2` (`c029d649…`, a nested accepted-battery UI timeout under load); both are recorded in the MG5 gate, and the product's post-commit honesty states were fixed before freeze.
- MG6's requested CSP could not run Pyodide; `'wasm-unsafe-eval'` was added **at implementation review** and recorded as an amendment, not pre-approval. The suite CSP gained exactly one frame source.
- MG7's release defect: `contracts/v1/index.ts` on disk was CRLF while the committed blob is LF, masked by a stale index stat cache. The file was restored, the identity row now compares all 18 packaged paths to `git show HEAD:<path>`, and cross-host manifests match at `a79247b3…`. The pre-fix Windows report (`94ec6c78…` at `89b82376`) is retained.
- Verifier defects found by QA and fixed in batteries: MG5 F1–F8/N1–N6; MG6 F1–F12/N1–N6; MG7 F1–F7. The gate records list each. Check that none was fixed by weakening a product criterion.

Role deviation: the secondary coder delivered skeletons for MG4 Notebook, MG5, and MG6; for MG7 the Architect assumed the verifier role from the outset. The Architect did not implement any product under test. QA and the Auditor are the compensating independent controls on every gate. Confirm from commit metadata and file separation; note that commit authorship strings are uniform (`Scratch <scratch@example.invalid>`) and therefore are not proof of authorship.

## 6. Scope-drift analysis

Approved scope and delivered surface, per gate, are in each handoff. The audit should specifically test these amendment points, because they are where drift would hide:

1. **MG5 transport.** The handoff was corrected **before implementation** from new adapter commands to saved-bytes transport through the frozen adapters' existing `open` command. Consequence: no adapter bytes changed, the accepted MG4 battery pins still hold, and transfers carry saved bytes with a dirty-source refusal. Verify the handoff text matches the shipped behavior and that no transfer-specific adapter command exists.
2. **MG6 CSP and worker.** `'wasm-unsafe-eval'` and the same-origin `/exec.js` worker are recorded amendments. Verify no `unsafe-eval`, no inline script, no `blob:` worker, and that the exec origin serves only two assets.
3. **MG7 release form.** The release is a documented private setup, not a public distribution, and the suite has no license grant. Verify no package license file, no peer bytes, no Pyodide bytes, and no distribution claim in docs.
4. **Out of scope and still undelivered:** cell-level legacy bus parity (peer-owned), `.ipynb` save-back, CSV Studio and Structured Studio (US-006/US-007), public distribution/licensing, installer/auto-update, execution memory cap. Confirm no gate claims these.
5. **Documentation drift:** `model/README.md` changes are trace-only; `docs/release.md` and this handoff are additions; existing gate records were not rewritten to erase failures. Look for retained failures in each gate's "Retained" sections.

## 7. Roadmap and open decisions

The roadmap in [architecture.md](../architecture.md#migration-gates) shows all gates accepted. The remaining work is not gated:

| Item | Owner | Why it remains | Evidence needed |
| --- | --- | --- | --- |
| XS-01/XS-02/XS-03 | Peer repositories | App-level defects outside the suite | Green Linux workflow; real-peer HTML mode parity; durable-acknowledgment retry proof |
| CSV Studio (US-006) | Suite | Prototype/research candidate; no gate planned yet | New handoff, fixtures, view/filter/formula/export battery |
| Structured Studio (US-007) | Suite | Prototype/research candidate; no gate planned yet | New handoff, tree/source/value link battery |
| Public distribution/licensing | Project owner | The suite is private and unlicensed; peers are GPLv3 | License decision, notices, distribution plan, legal review |
| Offline execution | Suite | Execution needs the pinned Pyodide CDN | Bundled runtime decision and size/licensing analysis |
| Memory bound, larger documents | Suite | WASM heap is measured only; 2 MiB JSON save cap | Enforced limit design and tests |
| Verifier hardening | Suite | MG7 does not byte-check the three release scripts; active-tab dirty scope | Battery change plus a re-run |
| WSL2/QA reproducibility | Process | WSL2 needs a prepared toolchain; QA could not run WSL2 in its shell | Documented toolchain and a QA-capable WSL runner |

Check that none of these is presented as complete in the README, release document, or architecture status.

## 8. Reproduction procedure

Run what the claim requires; do not trust recorded counts.

```text
node scripts/check-foundation.mjs
node scripts/verify-pins.mjs --peer-root C:\Git

node scripts/check-mg3.mjs  <out> --peer-root C:\Git --browser --playwright-module C:\Git\notebook_studio\node_modules\playwright\index.mjs
node scripts/check-mg4.mjs  <out> --peer-root C:\Git --browser --playwright-module ...
node scripts/check-mg4-markdown.mjs ...   # 12/0/1
node scripts/check-mg4-notebook.mjs ...   # 15/0/1
node scripts/check-mg5.mjs ...            # 15/0/1
node scripts/check-mg6.mjs ...            # 14/0/1
node scripts/check-mg7.mjs ...            # 10/0/1
```

Each battery prints a status vector and writes `<out>/…-report.json`. Expected non-pass rows are the reciprocal platform row only (`*-PLAT-02` unrun on Windows, `*-PLAT-01` unrun on WSL2) and the documented unrun rows recorded at MG3. A new fail, a changed count, or an upgraded unrun row is a finding.

Release checks:

```text
node scripts/package-mg3.mjs <new-dir>            # build A
node scripts/package-mg3.mjs <new-dir-2>          # build B; manifests must be byte-identical
node scripts/release-rehearse.mjs --peer-root C:\Git --out <dir>   # 21/21 assertions
```

Then start the packaged launcher with the documented command against a scratch workspace and confirm the three pins byte-exactly, read/save, a transfer commit, and the exec boundary (CSP, API 404).

## 9. Adversarial checks

Run these deliberately; a battery that passes without the behavior is a finding:

1. **Masked packaged byte.** In a scratch clone, append a byte to a packaged launcher file and set `git update-index --assume-unchanged`; `git status` should look clean, while `MG7-ID-01` must fail with the path and both byte counts. Restore afterwards.
2. **Forged transfer messages.** From inside the peer frame, post `studio:command`/`transfer-in` payloads; from a genuinely distinct origin with a live opener, post save/command payloads. Nothing may change.
3. **Execution isolation.** From inside the exec host, fetch suite read/save/transfer, `/session.json`, and the peer page; all must be blocked or 4xx. Forge a run with a wrong capability and confirm a `failed` done.
4. **Limits.** Confirm the timeout is the suite timer (not the host backstop), the truncation flag comes from the host's raw message (not the pane), and the source cap refuses before a host starts.
5. **Package leak.** Add a file containing a peer blob's prefix/midpoint in a scratch packer and confirm `MG7-PKG-01` fails; confirm the real package contains no peer bytes.
6. **Pin failure.** Point `verify-pins` at an unrelated root; it must exit non-zero with field/expected/observed and write nothing.
7. **Regression masking.** Edit an accepted battery in a scratch clone; `MG7-REG-01` must fail its byte comparison.

## 10. Carried risks and limitations to judge

| Risk | Where recorded | Audit question |
| --- | --- | --- |
| Browser sandbox, not an OS sandbox, is the execution boundary | [MG6](mg6.md#recorded-deviations) | Is the limitation stated wherever isolation is claimed? |
| Pyodide heap is measured, not capped; CDN dependency | MG6, [release](../release.md) | Are the enforced limits and the offline failure described without overclaim? |
| 2 MiB JSON save cap; `.ipynb` save-back out of scope | MG3/MG4 records, README | Is the cap presented as a product limit, not a hidden failure? |
| Dirty-source guard tracks the active tab | [MG5](mg5.md#recorded-deviations) | Is the active-document scope disclosed? |
| `persist()` does not fsync the document's parent directory | [MG5](mg5.md#recorded-deviations) | Is the power-loss limitation stated and the fail-closed behavior accurate? |
| MG7 verifier does not byte-check the three release scripts | [MG7](mg7.md#verifier-notes-carried-forward) | Is it disclosed as a verifier gap, not a product claim? |
| Peer worktrees are CRLF while blobs are LF | MG7 gate record | Does the suite read the object store for pins and serving? |
| Accepted Markdown battery has the same vacuous constructs fixed in MG4 Notebook | MG4 Notebook gate record | Is the carried risk disclosed for the release audit? |

## 11. Role and evidence provenance

- Gate decisions were made by the Architect; QA and the Auditor were independent on every gate. Model trace per gate is in each gate record (Architect `opencode/deepseek-v4.1-flash-free` vs configured `openai/gpt-6.2-sol`; primary `alibaba-token-plan/qwen3.8-flash`; secondary `openai/gpt-6-luna`; QA `opencode-go/minimax-m3.1-flash`; Auditor `opencode-go/gemini-4-argon`).
- Raw run reports referenced by hash live in OpenCode scratch outside the repository (`mg4-nb-verify/`, `mg5-verify/`, `mg6-verify/`, `mg7-verify/`). They are provenance, not prerequisites: every accepted claim must be reproducible from this checkout with the commands above. If scratch is unavailable, re-run and record new hashes; do not treat a missing scratch file as a product failure, but do flag it if a gate record's claim cannot be reproduced.
- Retained failures and unrun rows are part of the record. An audit that finds a gate record without its retained failures, or a row silently upgraded, should fail that area.

## 12. Required auditor output

1. **Verdicts:** project state, remediations, scope drift, roadmap — PASS or FAIL each, with one sentence.
2. **Findings:** numbered, each with severity (blocker / material / minor / info), area, file/line or command, expected vs observed, and whether it is a product defect, a verifier defect, or a documentation defect.
3. **Gate ledger reconciliation:** a table of the 10 gate rows with candidate/tree match (yes/no), battery reproducibility (counts observed), and any discrepancy.
4. **Scope-drift statement:** approved vs delivered for the four amendment points, and any undocumented deviation.
5. **Roadmap statement:** whether the remaining items and owners are accurate and whether anything is presented as complete that is not.
6. **Evidence limitations:** what you could not verify firsthand and why.
7. **Attestation:** confirmation that you changed nothing and made no commit.

Do not accept a claim because a gate record asserts it. Reproduce or mark it unverified.

## Remediation addendum (2026-12-13)

The remediation ledger in section 5 compresses QA finding IDs. The authoritative mapping against the original reports is:

- **MG5:** the initial QA review raised F1–F3 (origin, inert opening, coverage); the focused recheck raised V1–V5 verifier defects and V6 as a product observation. There is no MG5 N-series.
- **MG6:** QA raised F1–F12 and N1–N6; F11 and F12 were product observations, and the rest were verifier defects or notes.
- **MG7:** QA raised F1–F4 initially; the focused recheck closed F1–F4 and added F5–F7.

Commit author strings are uniform (`Scratch <scratch@example.invalid>`) and are not authorship evidence; independence rests on the phase records, the separate commits, and the QA and Auditor artifacts. This addendum corrects the ledger labels only; no historical report hash or verdict changes.

## Remediation outcome (2026-12-13)

This section answers the independent audit point by point. The audit's verdicts (Project state **FAIL**, Remediations **FAIL**, Scope drift **PASS**, Roadmap **FAIL**) and its R1–R6 stand as issued; this is the subsequent disposition, not a rewrite.

| Finding | Disposition | Evidence |
| --- | --- | --- |
| R1 · package attests `HEAD` while copying working-tree bytes | **Closed** — the packer compares every allowlisted input and `VERSION` against `git show HEAD:<path>` before creating output, and the verifier binds the packer, pin verifier, and rehearsal scripts to `HEAD`. | CRLF and index-masked controls reject with exact path/bytes/SHA-256 and no output on both hosts; two builds per host; identical cross-host manifest `b00d4a2f…`. |
| R2 · `MG7-PLAT-01` can pass without browser evidence | **Closed** — the separately named remediation verifier fails the host row when `--browser` lacks a usable module, leaves both rows unrun for service-only, and passes the host row only with the regression chain plus both engines. | Missing-module and unusable-module controls exit 1 on Windows and WSL2; full runs 8/0/1 per host; reciprocal row unrun. |
| R3 · MG5 provenance and MG6 placeholders | **Closed** — dated addenda bind the QA reports to their revisions, keep `09253aa4` as accepted, distinguish the final platform reports, resolve the placeholders, and reconcile this ledger. | The two addenda above; no historical hash or status changed. |
| R4 · Markdown origin row is CSP-blocked and hardcoded | **Closed** — a distinct loopback origin with a live `window.opener` delivers hello/state/save-request; a browser-level observer records them; the bridge ignores them and no visible or persisted state changes under the production CSP. | `MGRM-MD-01` passes in Chromium and Firefox on both hosts. |
| R5 · release claims offline support without measurement | **Closed** — release, README, and architecture state the measured per-editor result, label CSV and Structured as planned, and give every open item an owner and decision point. | QA re-measured 53 blocked requests; Notepad and Notebook not ready, Markdown degraded. |
| R6 · MG7 regression reads a hardcoded `mg5-first` | **Closed** — the evaluated `mg5` and nested Notebook attempts are selected from the attempt directories, with counts, frozen bytes, and parent/child hashes cross-checked and earlier attempts retained. | `MGRM-SEL-01` passes all five fixtures; full runs select `first-pass`. |

The remediation candidate is `d163a5f63987990a16fe09a7b9a5794b5e89b112` (tree `aa8a6d6a1e74dd3b6bfba2cd6d6612903a5cf535`) on `phase/post-mg7-remediation`, with the gate record in [the remediation handoff](post-mg7-remediation.md#gate-evidence). Independent QA and the Auditor both returned `PASS` on that frozen revision. One QA WSL2 attempt failed on an accepted-battery flake (`MG6-ISO-01`) and is retained with its hash; the accepted battery is byte-identical to `c3e1ff58`, and the follow-up owner and decision point are recorded in the gate. Scope drift remains **PASS**: the diff is confined to the packer, the new verifier and fixtures, and documentation.