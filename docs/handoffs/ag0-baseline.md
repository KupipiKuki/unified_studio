# AG0 baseline preparation record

**Decision: AG0 remains open.** This record covers baseline preparation for [AG0](ag0.md), US-001, US-002, US-004, US-005, and US-008. No production architecture has been selected.

## Scope and reproducibility

- Suite: `KupipiKuki/unified_studio`, base `702930b31a6ac157bcf1ddef52f7cde430cd9c1b`. The [SysML model](../../model/unified-studio.sysml) last changed in `f2c64542de9b4366ae8bff7256e3e951ae76b27d` and is unchanged by this work. A reviewed prototype revision has not been recorded.
- Work is limited to synthetic baseline fixtures, suite verification tooling, and evidence. The three standalone repositories retain ownership of their implementations and releases. Rollback for preparation is to remove the suite-only additions and this record's link; no original app files, data, or standalone release paths need to be restored.
- Host: Windows 11 Home x64, build `10.0.26300`, AMD Ryzen AI 9 365, 20 logical processors, 33,412,730,880 bytes RAM. Git `2.55.0.windows.5`, Node `24.20.0`, npm `11.19.0`, Playwright `1.65.1` installed in each peer checkout. Playwright's Chromium build is `159.0.8154.6`; Firefox is `159.0`.
- All three peer checkouts were clean at their documented commits. `git cat-file -t <commit>` and `git ls-tree -r <commit>` confirmed the commit and HTML blob pairs in the [Cross-Studio pin table](cross-studio.md#baseline). The raw Windows working-tree hashes differ from the blob IDs, and a Notebook archive copy also differed. For suite measurements, write `git cat-file blob <oid>` as raw bytes and verify with `git hash-object --no-filters <file>`.
- All three pinned repositories contain GPL version 3 license text, while their package metadata says ISC. The ADR needs to resolve the applicable grant, required notices, and bundled dependency terms before distribution. No peer app is distributed by this baseline work.
- The npm registry responded to `npm ping --fetch-retries=0 --fetch-timeout=6000`. The raw HTML declares runtime CDN dependencies independently: Notebook and Notepad use remote CodeMirror; Markdown uses remote Marked, DOMPurify, and other preview libraries. There are also remote font requests. A successful registry ping does not establish CDN access or offline functionality.
- The Desktop-bundled OpenCode CLI passed `scripts/check-opencode.ps1 -OpenCode <desktop-cli>` for all five configured role IDs. The npm CLI failed with `Database is not empty and has no session table`. Architect: `openai/gpt-6.2-sol`; startup tooling: `openai/gpt-6-luna`; fixture preparation: `alibaba-token-plan/qwen3.8-flash`. QA (`opencode-go/minimax-m3.1-flash`) and audit (`opencode/deepseek-v4.1-flash-free`) are pending a frozen candidate.

## Observed controls

| Check | Status | Evidence |
| --- | --- | --- |
| Foundation trace and local links | Pass | `node scripts/check-foundation.mjs` checked eight trace rows and local links. SysML parser/modeler validation is unrun. |
| Notebook → Notepad JavaScript on Windows Chromium, same-origin loopback | Pass for this fixture | Ran `node tests/tools/bus-peer-probe.mjs <notebook-html> <notepad-html>` from the pinned Notebook repo against binary-extracted, hash-verified blobs. The real Notebook Send to Notepad button moved `console.log("BUS-PROBE");`. Notepad went from 3 to 4 tabs and stayed at 4 after focus. Sender status was `Queued for NOTEPAD (not yet acknowledged)`; the legacy queue then read `[]`. The probe exited 0. This control did not verify mode, reload durability, or a successful acknowledgment. |
| Notepad → Markdown, full tab | Passed in both Windows browsers | Opened `ag0-note.md` (`# AG0-Notepad-to-Markdown\n`), clicked **Send To → Markdown Studio**, focused the receiver, and reloaded it. One exact Markdown document appeared and remained after reload. `Sent` was the legacy sender toast; this route did not demonstrate an acknowledgment. |
| Notepad → Notebook, HTML | Failed mode in both Windows browsers | Opened `ag0-html.html` (`<p>AG0-HTML</p>\n`), clicked **Send To → Notebook Studio Cell**, focused the receiver, and reloaded it. One cell retained exact source after reload but used `markdown` mode. This reproduces one direction of XS-02. |
| Markdown → Notepad, full tab | Failed reload retention in both Windows browsers | Opened `ag0-markdown.md` (`# AG0-Markdown-to-Notepad\n`), clicked **To Notepad++**, and focused the receiver. The exact text arrived in Markdown mode while the sender displayed `Sent`. The tab was absent after immediate reload. A second run found the tab in the live editor but not in Notepad's stored workspace after about 3.5 seconds, and it was absent after reload again. Notepad Studio owns the receiver behavior; carry this forward as a baseline finding. |
| Markdown → Notebook, Python fence | Passed for the preview payload in both Windows browsers | Opened `ag0-fenced.md` containing a Python fence around `print("AG0-Python")`, clicked the fence's **Run in Notebook** transfer button, and focused and reloaded Notebook. One Python cell retained exactly the preview code and had no execution count. Markdown's preview had already removed the source line's terminal LF before transfer; comparing the cell to the raw fence body including that LF did not match. |
| Markdown → Notebook, forced workspace quota error | Failed durability in both Windows browsers | Sent a Python fence with `print("AG0-QUOTA")` through the same UI. A Notebook-page test double threw `QuotaExceededError` only for writes to `np_notebook_state`; a passive listener observed one protocol acknowledgment. There was one live cell, one denied write, no persisted cell, and no pending transfer item. After reload with denial enabled, then restoring writes and refocusing, there was no cell or pending item to replay. This reproduces XS-03. |
| Notebook → Notepad, HTML cell | Failed mode and reload retention in both Windows browsers | Seeded an inert Notebook cell with `<p>AG0-Notebook-HTML</p>\n` and used its **Send to Notepad** button. The live editor retained exact text. Its CodeMirror option was `html`, and the actual mode was `null` even though `htmlmixed` was registered. This reproduces the other direction of XS-02. No matching tab was in stored workspace after about 3.5 seconds or present after reload. The sender reported `Queued for NOTEPAD (not yet acknowledged)`. |
| Notebook native JSON format, S5-02 | 4 passed | `tests/phase4-a-format.spec.js`, grep `S5-02`. Byte-exact export/import/re-export from both `file://` and loopback HTTP in Chromium and Firefox. |
| Notebook standalone rollback control | 2 passed | `tests/phase1-rollback.spec.js`. On loopback in Chromium and Firefox, the older Notebook fixture at `8321e8c` read the workspace written by the pinned Notebook, preserving both the edit and the stored bytes. The prospective suite rollback is unrun. |
| Notebook duplicate and replay protocol controls | 8 passed | `tests/phase4-d-studio-bus.spec.js`, grep `S5-19\|S5-21`. In Chromium and Firefox, on `file://` and loopback, the synthetic sender control checked one insertion across two receiving Notebook tabs and restart deduplication, expiry, and retention limits. This does not cover the two-receiver matrix with unchanged live peers or close XS-03. |
| Notepad CRLF and UTF-8 BOM | 4 passed | `tests/phase1-(split-encoding\|save-recovery).spec.js`, grep `UTF-8 BOM survives\|exact CRLF bytes`. Real fallback download preserved CRLF and honest save state; UTF-8 BOM fixture returned exact bytes. Both cases ran over loopback in Chromium and Firefox. |
| Markdown standalone smoke, P1-01 | 2 passed | `tests/phase1.spec.js`, grep `P1-01 load and syntax smoke`. `file://` launch in Chromium and Firefox. |
| Markdown UTF-8 LF/CRLF export and reopen | 8 passed | Both fixtures reopened with expected editor text and downloaded byte-for-byte from `file://` and loopback HTTP in Chromium and Firefox. Open through `#fileInput`, click **Save / Export → Save as Markdown (.md)**, compare the actual download with the input, then reopen the download. This covers the browser download path. |
| Initial Linux run | Blocked at the time | `wsl.exe --list --verbose` originally reported WSL was not installed. After installation, the Ubuntu WSL2 results below superseded this blocker for the checks run there. |

To reproduce the upstream Playwright controls, extract each pinned commit with `git archive` to a scratch directory, then overwrite `scripts/<app>-studio.html` with the raw pinned blob and verify its hash. Make Playwright `1.65.1` available there, and from the scratch root run `node node_modules/@playwright/test/cli.js test <spec-pattern> --grep '<fixture-pattern>' --project chromium --project firefox --workers 1 --reporter list`.

For the Markdown download control, write `Buffer.from(['# AG0', '', 'Caf\u00e9 \u03bb', ''].join(eol), 'utf8')` to `AG0-MD-LF.md` with `eol = '\n'` and to `AG0-MD-CRLF.md` with `eol = '\r\n'`. Observed input and output SHA-256, respectively by fixture: `b5608c8c71510b490a960c3faf81bacfe6612cc0cb1c530f78384e5be5ef1798` (16 bytes), `3703d00eec5d2e5284d6fc1854af424f0544d8fbf132dd18939afb80ca3a3e1a` (19 bytes).

## Startup and browser-scoped network denial

Run `node scripts/ag0-baseline-startup.mjs` from the suite root. Use `--root <parent>` if the app checkouts are elsewhere, `--app` or `--engine` to repeat a subset, and `--network connected` to repeat timing without re-running the offline test. The probe verifies served blob bytes, then records connected cold/warm launches and a fresh externally denied launch in each browser and origin. Cold and warm refer to navigation in the same browser context, without an OS cache reset. Network denial intercepts browser-context requests and allows the test server's loopback origin; it is not a host firewall test. The probe exits nonzero if required readiness fails, and JSON stdout preserves the per-case results.

Timing ends at editor readiness; the subsequent memory sample is approximate page JavaScript heap where available. It does not measure process memory. Use a separate process-memory metric for the candidate evaluation.

**Full Windows startup matrix:** all 24 connected launches passed. All 12 externally denied launches failed to reach editor readiness within the 15-second budget; each intercepted external dependency requests. This includes Markdown's edit-and-preview readiness check. Chromium's heap samples were 10 MB for Notebook and Notepad and 26 MB for Markdown on that run. Firefox did not expose that metric. The probe exited `1` because the offline checks failed. The run used suite probe Git blob `e7b9871290f52615f0f69f7d26705d8fc2e17de4`; raw report `ag0-startup-6a4405ac-5f87-41a4-80db-9fd1773a53de.json` is in the local OpenCode scratch directory (SHA-256 `b6052f06b527704c62a00244f5c99474fb3515cedef0f05bac646b2cd89e5eb8`).

**Connected repeatability:** three separate `--network connected` runs passed all 72 launches. Times below are medians in milliseconds, rounded to the nearest millisecond, shown as cold / warm. These are same-host baseline navigation measurements, not scores. The three raw reports are files `1.json` through `3.json` in local OpenCode scratch directory `ag0-connected-e701d3ea-bbbb-49f9-ba53-7c2848f921e9`; the suite probe Git blob was `6cf6414d6407e7367a5448dee0069a651e8cae0d`.

| Windows browser | Origin | Notebook | Notepad | Markdown |
| --- | --- | ---: | ---: | ---: |
| Chromium | `file://` | 491 / 109 | 419 / 79 | 933 / 267 |
| Chromium | loopback | 379 / 103 | 363 / 74 | 816 / 167 |
| Firefox | `file://` | 987 / 266 | 595 / 302 | 971 / 580 |
| Firefox | loopback | 668 / 459 | 463 / 245 | 845 / 584 |

## Ubuntu WSL2 baseline

Ubuntu `26.04.1 LTS` x86-64, kernel `6.18.58.1-microsoft-standard-WSL2`, 20 logical processors, 16,301,010,944 bytes RAM visible to Linux. Git `2.53.0`, Node `24.20.0`, npm `11.19.0`, Playwright `1.65.1`, Chromium `159.0.8154.6`, and Firefox `159.0` (Playwright's Ubuntu 24.04 build). The Node archive matched its published SHA-256. Playwright and the missing browser libraries (`libnspr4`, `libnss3`, `libasound2t64`, `libdbus-glib-1-2`) were provisioned in the WSL user's cache. The first launch was blocked by missing Linux libraries; extracting them from Ubuntu packages resolved that prerequisite. No system packages or app checkouts needed modification.

Use the [same startup probe](../../scripts/ag0-baseline-startup.mjs) with `--root /mnt/c/Git --playwright-module "$HOME/.cache/unified-studio-ag0/node_modules/playwright/index.mjs"` and the Linux `PLAYWRIGHT_BROWSERS_PATH`. For this user-local setup, include the extracted Ubuntu library directory in `LD_LIBRARY_PATH`. The probe verified the same three Git blob IDs as on Windows; its content hash was `6cf6414d6407e7367a5448dee0069a651e8cae0d`.

All **72 connected launches passed** in three `--network connected` runs. Medians (milliseconds, cold / warm):

| WSL2 browser | Origin | Notebook | Notepad | Markdown |
| --- | --- | ---: | ---: | ---: |
| Chromium | `file://` | 373 / 131 | 304 / 92 | 696 / 257 |
| Chromium | loopback | 335 / 115 | 306 / 88 | 662 / 209 |
| Firefox | `file://` | 719 / 224 | 388 / 201 | 798 / 549 |
| Firefox | loopback | 414 / 231 | 343 / 205 | 692 / 571 |

Chromium again exposed approximate JavaScript heap (10 MB Notebook and Notepad, 26 MB Markdown); Firefox did not. The per-run reports are `1.json` through `3.json` under `~/.cache/unified-studio-ag0/connected.OvfuVS`. Treat these as WSL2 measurements on this host, not native Linux desktop, packaged install, or CI evidence.

All **12 network-denied launches failed** to reach editor readiness within 15 seconds, matching Windows for all apps, both browsers, and both origins. Each case intercepted external dependency requests; the probe exited `1`. Report: `~/.cache/unified-studio-ag0/denied.WPkPYM/1.json` (SHA-256 `85df921a5863df780a3393d4829a30c561da87fb0497ada65d8d8a29a71f1c51`).

The [fixture generator](ag0-fixtures.md) reproduced all 17 byte counts and SHA-256 values, including the same manifest hash as on Windows. This verifies the corpus, not each app's handling of every fixture.

| WSL2 control | Observed result |
| --- | --- |
| Pinned app fidelity and rollback | 4 Notebook JSON round-trip, 2 Notebook standalone rollback, 4 Notepad CRLF/BOM, and 2 Markdown standalone smoke tests passed across Chromium and Firefox. Same upstream test selectors as the Windows controls, using Linux scratch archives and raw, hash-verified pinned HTML. Logs: `~/.cache/unified-studio-ag0/controls.2BYBAH`. |
| Markdown LF/CRLF | All 8 download and reopen checks passed in Chromium and Firefox over `file://` and loopback. Both hashes matched the Windows fixtures. |
| Notebook → Notepad JavaScript | Existing Chromium real-peer probe passed: exact `console.log("BUS-PROBE");`, one tab added, no extra tab after focus, and a queued/unacknowledged sender status. |
| Full Markdown tab transfer, both directions | Exact source arrived in Chromium and Firefox. Notepad → Markdown persisted exactly one document and reopened it after reload. Markdown → Notepad again failed retention: no matching stored tab after the 3.5-second observation or after reload, despite the legacy sender toast `Sent`. Results: `~/.cache/unified-studio-ag0/markdown-notepad.vq0xsK/results.json`. |
| HTML transfer in both directions (XS-02) | Exact source arrived in both browsers. Notepad → Notebook still used a Markdown cell; Notebook → Notepad configured `html`, but the actual CodeMirror mode was `null`. These mode checks failed. Markdown/HTML results: `~/.cache/unified-studio-ag0/live-XvWypu/results.json`. |
| Markdown → Notebook, forced workspace quota error (XS-03) | Failed durability in both browsers. Both produced one acknowledgment, one live cell, one denied workspace write, no persisted cell, and no queued item. After reload and restoration of writes, the cell was gone. Same real UI and quota-double procedure as on Windows. Results: `~/.cache/unified-studio-ag0/xs03.hRArYK/results.json`. |
| Notebook historical-ref check (XS-01) | At the same pinned Notebook commit, Playwright `tests/phase6-final-package.spec.js --grep 'P5-close app diff' --project chromium` failed in a depth-1 checkout with `fatal: bad revision '847d743..HEAD'`. It passed in a full-history clone with the ref present. Logs: `~/.cache/unified-studio-ag0/xs01.h1JofJ/`. The full hosted Linux workflow on a fixed commit remains unrun. |

## Comparison protocol to agree before scoring

Run the same corpus and browser matrix for the existing single-file workflow, static modular shell, Python-first loopback service, and Node.js/TypeScript loopback service with optional isolated Python worker. Keep profiles, fixture bytes, start/end markers, dependency policy, and machine load comparable. Record failed, blocked, skipped, and unrun cases separately. Identify which work is inherent to each candidate and which prototype seams stand in for future functionality.

Proposed weights (100 total): fidelity and save/recovery safety **25**, local workspace and Notebook execution boundaries **20**, offline operation **15**, distribution and Windows portability **15**, startup and memory **15**, and maintenance and rollback **10**. Score each category from 0 (does not meet the requirement) to 4 (meets it with repeatable evidence); leave missing evidence unscored. Record practical startup and memory tolerances against the replicated same-host baseline before scoring.

Test dependency packaging as its own variable. The same pinned HTML failed offline under both `file://` and loopback; merely changing how it is served does not address the missing runtime libraries. Comparison runs need to distinguish unchanged-peer compatibility from any candidate-specific local asset packaging, and record the packaging and license implications in the ADR.

Approval requires separate behavioral checks for byte/metadata fidelity for the supported fixtures, no default access outside workspace scope, inert Notebook opening with an explicit separate execution control, honest write/transfer status under failure, and a rollback preserving originals and standalone launch. A weighted advantage cannot offset a failed or unobserved required check. The ADR must state any platform blockers, their impact on the decision, and the outstanding verification needed before a release claim.

## Carry-forward

Keep [XS-01 through XS-03](cross-studio.md#findings-and-acceptance) open: Notebook's Linux historical-ref failure needs a full Linux workflow with the required history; Notebook and Notepad own the bidirectional HTML mode mismatch; Notebook owns the premature acknowledgment after a failed write. The lost-acknowledgment and restart prototype probes are AG0 decision inputs; US-003 durable transfer is verified under Cross-Studio.

The observed controls cover selected fixtures and routes. The full generated corpus and second-receiver live-peer matrix are still outstanding. WSL2 runs do not close the hosted Linux workflow finding XS-01. The disposable prototype must reproduce save, reopen, and interruption behavior inside an approved workspace before an ADR can select a candidate. No prototype QA or audit has run.
