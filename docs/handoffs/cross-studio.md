# Cross-Studio verification handoff

**State** · Baseline pinned. Three open integration findings.

**Requirements** · US-002, US-003, US-004, US-008.

## Baseline

| Application | Source (read from `main`) | App blob |
| --- | --- | --- |
| [Notebook Studio](https://github.com/KupipiKuki/notebook_studio) | `main` · recorded `1f953d97ea95acddf591c429e0c62de65b2258e6` | `84342be6cd84f3ad312ac747aeb2d1c70e76a33c` |
| [Notepad Studio](https://github.com/KupipiKuki/notepad_studio) | `main` · recorded `615d618fcd58be415828d25ec2d50aa05492c1a1` | `3d4bda0f04634bf5feffa1876316a9f0e1084018` |
| [Markdown Studio](https://github.com/KupipiKuki/markdown_studio) | `main` · recorded `cc35dcf872af4d696f65c2b342e33a9cd6dedd4f` | `567402aac4d087dd1695309fd2a561c8d033de9d` |

Each app file is read from its repository's `main` branch (`origin/main`); no branch or
commit checkout is required. The recorded commit is the provenance anchor used by
`scripts/verify-pins.mjs`. Blobs were unchanged by the 2026-12-24 re-pin.

The prior Notebook review reran 26 targeted rollback and Studio Bus tests and 90 stability checks. Its live peer probes used Chromium on Windows and same-origin loopback HTTP. The final Notebook G6 report covers that project's remediation scope. [Notebook cross-Studio protocol](https://github.com/KupipiKuki/notebook_studio/blob/c5b76606cab0744fb2116a77a10fe8ae6b855b45/docs/remediation/Notebook_Studio_Phase4_Cross_Studio_Protocol.md)

## Matrix and controls

Serve all three pinned files on the same loopback HTTP origin. Use fresh Chromium and Firefox contexts on Windows and Linux. Validate standalone launch on `file://` separately. For every route, check destination, exact content, language/mode, number of inserts, sender status, and replay after focus and reload. Record which peers support acknowledgments. Keep timing-sensitive retry and failure scenarios separate from the happy path.

| Real UI route | Fixture | Prior real-peer result |
| --- | --- | --- |
| Notebook cell → Notepad | JavaScript and HTML | Earlier pinned JavaScript probe passed. HTML content arrived with no HTML editor mode. |
| Notepad tab or selection → Notebook | Plain text, JavaScript, HTML | HTML content arrived in a Markdown cell. |
| Notepad tab or selection → Markdown | Markdown text and selection | Unrun in final Notebook review. |
| Markdown tab or fenced snippet → Notepad | Markdown tab and JavaScript snippet | Unrun in final Notebook review. |
| Markdown fenced snippet → Notebook | Python fence and save-failure case | Python arrived in a Python cell. The quota case lost the cell on reload after an acknowledgment. |

Use v1/v2 fixtures for queue and acknowledgment behavior, one actual peer per UI test, and a second receiving tab for duplicate handling. Include both legacy peers in the mixed-version matrix. Record disabled storage or unsupported browser capabilities as blocked when they prevent observing the expected behavior.

## Findings and acceptance

| ID | Repository owner | Baseline finding | Closure evidence |
| --- | --- | --- | --- |
| XS-01 | Notebook Studio | [Linux Playwright job failed](https://github.com/KupipiKuki/notebook_studio/actions/runs/47574753021/job/145845418379). A one-commit checkout independently reproduced the Phase 6 historical-ref failure. | Run the full Linux workflow from the fixed commit with the required history and show a green result. Record other failures separately if present. |
| XS-02 | Notebook and Notepad Studio | HTML mode mismatches between `html` and `htmlmixed` in both directions. | Real-peer HTML probes in both directions preserve exact source and activate HTML mode. Capture the tested peer versions. |
| XS-03 | Notebook Studio | A failed workspace write can follow an acknowledgment and queue removal. | Simulate a quota failure, show pending/retryable state and no successful acknowledgment, restore storage, then demonstrate one durable cell after retry and reload. |

For each run record candidate and peer revisions, browser/OS, route, fixture ID, action or command, expected and observed results, and evidence. QA reproduces behavior. The Auditor checks scope and requirement coverage. The Architect records dispositions and the gate decision.
