# MG2 modular extraction handoff

**State:** Notepad pilot in progress. Suite base: `09068948fc4b6f91b85e94aedb06131a53b2b51d` on `phase/mg2-modular-extraction`. Pilot repository: `KupipiKuki/notepad_studio`, branch `phase/mg2-notepad-extraction`, base `f9e0dedc13b3902e617e8df8307acccbfcc91a49`, standalone HTML blob `3d4bda0f04634bf5feffa1876316a9f0e1084018`. The [cross-Studio baseline](cross-studio.md#baseline) supplies the Markdown and Notebook pins. The [roadmap](../architecture.md#migration-gates) sets the order: Notepad, then Markdown, then Notebook. Each app needs independent extraction and parity evidence before proceeding to the next.

## Scope and ownership

MG2 traces US-002 (standalone compatibility and rollback), US-004 (document fidelity), and US-008 (revision-bound platform evidence). When Notebook is reached, US-005 also requires an inert-open parity check; runtime isolation remains MG6. The [MG1 gate](mg1.md#gate-decision) supplies the approved contracts for later integration; extraction alone does not wire them in.

For the Notepad pilot, the primary coder owns the extracted HTML template, CSS, classic JavaScript and any extraction-specific assets under `src/`, a dependency-free Node build script under `scripts/`, and app-local build instructions. Preserve classic-script globals and execution order, DOM IDs, style cascade, storage keys and formats, CDN URLs, and all existing user flows. Keep `scripts/notepad-studio.html`, GPL-3.0 `LICENSE`, and the existing package lock and release path intact. Work stays in the app repository; no app source is copied into Unified Studio. Preserve the pinned CodeMirror URLs; record other existing external resources and offline limitations.

The build produces a self-contained application HTML shell with local CSS and JS inlined exactly as in the pinned artifact (existing external dependencies still apply), and a modular HTTP variant from the same source. Use external, inspectable source files directly in the modular variant. Supply standalone line mapping as a sidecar (without changing or annotating the HTML bytes) and document how to use it. Build in an explicit output directory distinct from the legacy release; two clean builds must agree. Use no new runtime dependencies. The secondary coder owns the app-local parity harness/tests, separate from implementation files. The Architect owns this phase record and suite trace.

## Acceptance and rollback

- **US-002:** Independently launch the pinned baseline, rebuilt standalone HTML, and modular HTTP form in fresh contexts. Exercise pinned and rebuilt standalone on native `file://`; compare all three on loopback where applicable. Check editor startup, tab edit/switch, save and reload retention, open/import, and existing storage behavior. Run relevant existing app regression suites against baseline and candidate; record pre-existing failures and unavailable controls explicitly. Preserve the exact legacy release blob and test the fallback from a clean checkout.
- **US-004:** Use identical synthetic inputs before and after extraction, comparing exact downloaded bytes, encoding/line-ending behavior, filename and editor mode. Include Unicode/CRLF and binary/encoding paths supported by the pinned app. Existing legacy peer limitations remain in the [cross-Studio handoff](cross-studio.md); no fixes are claimed by extraction.
- **US-008:** Freeze the exact app candidate, record the Git identities of suite and model, app parent/tree/commit, tool versions, dependencies and artifact hashes. Use Chromium and Firefox on Windows and Linux (WSL2 qualifies); compare commands, observed results, and evidence. Preserve blocked, failed, and unrun results. Candidate must pass deterministic build and source mapping checks. QA verifies behavior and the Auditor independently reviews scope, model trace and gate evidence on the same revisions.
- **Rollback:** Use the unchanged `scripts/notepad-studio.html` immediately, or return to the exact pinned app revision in a fresh checkout. The suite has no runtime dependency on the pilot candidate. Keep changes isolated to local review branches.

## Notepad baseline preflight

- **Windows, pinned standalone:** Node `24.20.0`, Playwright `1.65.1`, Chromium and Firefox. From a detached checkout of the Notepad base, ran `playwright test phase1-save-recovery phase1-split-encoding phase2-search-replace phase2-textfx-macro-errors --project chromium --project firefox --workers 2 --reporter line,json`. Expected the existing application suites to pass before extraction; **134 passed**, with zero failures, skips, or flaky tests. OpenCode scratch `mg2-notepad-win-baseline.json`, SHA-256 `24440fc61bd51b659f2344ccce0f0cc86cc40b5839ef16b7806973d2eaa8eb83`. This result covers the baseline only.
- **WSL2, pinned standalone:** Same four suites, browser projects, and tool versions, run from a Linux-local clone detached at the same base: **134 passed**, with no failures or skips. Report `~/.cache/unified-studio-ag0/mg2-notepad-baseline.5gUC2w/wsl-baseline.json`, SHA-256 `01dd7816e498e656ba717548940b71dc43f61a43b24b8271c21b90c493840d5f`. This result covers the baseline only.

## Rebuilt standalone regression preflight

The primary coder's first build failed the byte-exact reconstruction requirement and was not accepted. The corrected builder extracts CSS and JavaScript from the pinned template and generates both forms from those sources. Two clean builds were identical; the standalone output matched Git blob `3d4bda0f04634bf5feffa1876316a9f0e1084018`. Re-expanding the modular CSS/JS markers reproduced that blob exactly. Subsequent inspection found that the sidecar ranges included the `<style>`/`<script>` wrappers and extended one source line past the extracted files. This is a known implementation defect; the correct ranges and regression check are being applied. Do not count sidecar mapping as passed until the corrected builder and its check are rerun.

Before freezing the app candidate, the four existing app suites above were run against the rebuilt standalone substituted into an isolated copy of the pinned checkout:

- Windows Node `24.20.0`, Playwright `1.65.1`, Chromium and Firefox: **134 passed**, zero failed/skipped/flaky. JSON report `mg2-notepad-preflight/win-rebuilt-standalone.json`.
- WSL2 Node `24.20.0`, Playwright `1.65.1`, Chromium and Firefox: **134 passed**. JSON report `~/.cache/unified-studio-ag0/mg2-notepad-rebuilt.DxqRRr/wsl-rebuilt-standalone.json`, SHA-256 `d6ec60e136482efe38e99d84e1cd653a6749318a71857d4c1e904ca360664742`.

These are standalone-regression preflight results. The modular HTTP parity battery remains separately required, followed by candidate freeze and independent QA/audit.
