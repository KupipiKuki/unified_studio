# Structured Studio JSON Schema validation inspection (US-007, increment 11)

**Status:** authorized by the Architect on 2026-12-17, open. Base revision `ce0aa4988f22ce8c5314ec5b61695fb41f030a2c` (tree `5c9b794be708c9ef3565b471f7d7f207e0bd5685`), the accepted 0.3.0 release post-merge line.

Requirement: **US-007** (Structured Studio remaining validation capability), retaining **US-001** workspace/origin authority, **US-004** exact-byte document fidelity, and **US-005** inert content. This increment adds a read-only, local **JSON Schema validation inspection** to Structured Studio: an explicit local schema input and Validate action validate the currently loaded JSON document against a defined DOM-free schema subset, display issues with path/line/column, and link issue selection to the tree/source views. Validation never modifies, marks dirty, auto-saves, or sends/fetches the document or schema; remote schema references are rejected; XML and HTML are not validated. No external dependencies or network requests are added. The distribution posture is also recorded in README/architecture as decided: stay private/unlicensed (installer/auto-update/telemetry/offline assets/heap cap remain out of scope for this setup).

## Scope

Authorized product/docs paths:

- `workbenches/structured/structured-core.js` - append pure DOM-free/import-free `validateJsonSchema(source, schemaText)` plus private helpers for schema compile/precheck, local JSON Pointer `$ref` resolution, JSON value equality, type/const/enum/bounds/length/pattern/array/object/composition validation, and deterministic issue collection. Existing parser/tree-edit/serializer exports/behavior unchanged; no DOM/Window/global storage/network/import/require in the new code.
- `workbenches/structured/index.html` - inside `#st-inspector` after the Serialize control add exactly these new ids once each: textarea `st-schema`, input `st-schema-file` (type=file accept local `.json` schema files), button `st-validate`, status element `st-validation-status` (initial text `Not validated.`), issue list container `st-validation`. Preserve `#st-source` as `<pre>` and every existing id exactly once; existing JSON/XML/HTML tree-edit and serialize controls unchanged.
- `workbenches/structured/structured-ui.js` - add els/hooks/validation state/render/wrappers/exports; call validation clearing on successful document changes; preserve every existing JSON/XML/HTML tree-edit, serializer, and source-edit/persistence behavior/string/export.
- `adapters/structured/workbench-derivation.json` - regenerate deterministically from the new `workbenches/structured/index.html` and unchanged adapter using `derive.mjs`; recompute `sourceSha256`, `sourceBytes`, `insertIndex`, `derivedBytes`, `derivedSha256`; `adapterSha256` and `insertedLine` unchanged.
- `README.md` - Structured workbench paragraph and roadmap row: record JSON Schema validation inspection (local schema text/local file only, explicit Validate action, defined subset, path/line/column issues linked to tree/source, read-only/never saves or sends, remote refs rejected, XML/HTML not validated); roadmap row increments 1-11 preserving prior increment wording (`JSON tree edits as increment 7, XML tree edits as increment 8, HTML tree edits as increment 9, canonical serializers/pretty-printers as increment 10, and JSON Schema validation inspection`) and `execution remains planned`. Also update roadmap distribution/open-items rows to record the confirmed private/unlicensed posture (`stay private/unlicensed (2026-12-17)`; installer/auto-update/telemetry/offline assets/heap cap out of scope/undelivered for this private setup).
- `docs/architecture.md` - Structured Studio roadmap row: `Increments 1-10` -> `Increments 1-11`, append `, and JSON Schema validation inspection for local JSON documents ([increment 11](handoffs/structured-json-schema.md#gate-evidence))` after increment 10 link, keep trailing `execution remains planned`; update public-distribution/installer/offline-assets/heap-cap roadmap rows to record the confirmed private/unlicensed decision (2026-12-17). Keep 0.3.0 release record/tag unchanged snapshot.
- `scripts/check-structured-json-schema.mjs` - new independent battery authored by the Architect.
- `docs/handoffs/structured-json-schema.md` - this handoff and gate record.

Change-controlled accepted-battery amendments (scope/change-control only; no behavioral assertion changed or weakened):

- `scripts/check-csv-launcher.mjs` - structured-family scope predicate adds `scripts/check-structured-json-schema.mjs`.
- `scripts/check-csv-transfers.mjs` - `AUTHORIZED` adds `docs/handoffs/structured-json-schema.md` and `scripts/check-structured-json-schema.mjs`.
- `scripts/check-release-0.2.0.mjs` - `AUTHORIZED` adds `docs/handoffs/structured-json-schema.md`, `scripts/check-structured-json-schema.mjs`, and `scripts/check-structured-serializers.mjs` (historical scope allowance only).
- `scripts/check-release-0.3.0.mjs` - `AUTHORIZED` adds the Structured product page/UI/core/manifest paths, `docs/handoffs/structured-json-schema.md`, `scripts/check-structured-json-schema.mjs`, and the other amended accepted-battery paths (scope allowance for later increments; release assertions unchanged).
- `scripts/check-structured-editing.mjs` - `AUTHORIZED` adds `scripts/check-structured-json-schema.mjs`.
- `scripts/check-structured-launcher.mjs` - `AUTHORIZED` adds `scripts/check-structured-json-schema.mjs`.
- `scripts/check-structured-transfers.mjs` - `AUTHORIZED` adds `docs/handoffs/structured-json-schema.md` and `scripts/check-structured-json-schema.mjs`.
- `scripts/check-structured-tree-edit.mjs` - `AUTHORIZED` adds `docs/handoffs/structured-json-schema.md` and `scripts/check-structured-json-schema.mjs`.
- `scripts/check-structured-xml.mjs` - `integrationPaths` adds `scripts/check-structured-json-schema.mjs`.
- `scripts/check-structured-html.mjs` - `allowed` adds `scripts/check-structured-json-schema.mjs` and the other paths this phase changes (`scripts/check-release-0.3.0.mjs` if not already present).
- `scripts/check-structured-xml-tree-edit.mjs` - `AUTHORIZED` adds `docs/handoffs/structured-json-schema.md` and `scripts/check-structured-json-schema.mjs`.
- `scripts/check-structured-html-tree-edit.mjs` - `AUTHORIZED` adds `docs/handoffs/structured-json-schema.md` and `scripts/check-structured-json-schema.mjs`.
- `scripts/check-structured-serializers.mjs` - `AUTHORIZED` adds `docs/handoffs/structured-json-schema.md` and `scripts/check-structured-json-schema.mjs`.

**Frozen, do not modify:** `launcher/**`, `contracts/**`, `model/**`, `scripts/fixtures/**`, all other `adapters/**` (including `adapters/structured/structured-workbench-adapter.js` and `adapters/structured/derive.mjs`), `workbenches/csv/**`, `scripts/package-mg3.mjs`, `scripts/verify-pins.mjs`, `scripts/release-rehearse.mjs`, `scripts/check-structured.mjs`, `scripts/check-csv.mjs`, `scripts/check-csv-calc.mjs`, `scripts/check-csv-last-workspace.mjs`, `scripts/check-mg3.mjs` through `scripts/check-mg7-remediation.mjs`, `VERSION` (`0.3.0\n`), `docs/release.md`, `docs/handoffs/release-0.2.0.md`, `docs/handoffs/release-0.3.0.md`, `docs/handoffs/csv-last-workspace.md`, `docs/handoffs/structured-json-tree-edit.md`, `docs/handoffs/structured-xml-tree-edit.md`, `docs/handoffs/structured-html-tree-edit.md`, `docs/handoffs/structured-serializers.md`, `opencode.json`, `package.json`, `.gitattributes`. If a frozen file appears to need a change, stop and raise change control.

Out of scope: XML/XSD/DTD/HTML schema validation, remote schema fetch/registry/import, external dependencies, format conversion, DTD/entity expansion, HTML rendering/preview/execution, changing tree-edit/serializer behavior, file-size caps, offline assets, release-version bump, and any change to peer workbenches or CSV behavior.

## JSON Schema subset and validation semantics

`validateJsonSchema(source, schemaText)` is a pure DOM/import/network-free validator over the parsed JSON instance tree from `parseJson(source)` (preserving duplicate members, path occurrence suffixes, and source line/column). The schema is checked for JSON syntax with `parseJson(schemaText)` and parsed as a standard JSON value with `JSON.parse` (duplicate schema keys follow standard last-wins). The schema root must be a boolean or a plain JSON object.

- **Supported keywords:**
  * Annotations accepted and ignored: `$schema`, `$id`, `$comment`, `title`, `description`, `default`, `examples`, `readOnly`, `writeOnly`, `deprecated`.
  * Definitions: `$defs`, `definitions` (objects whose values must be valid schemas in this subset; they are only applied when referenced).
  * References: `$ref` string only local JSON Pointer `#` or `#/...` (decode `~1` -> `/`, `~0` -> `~`); remote/non-local/anchor refs rejected; unresolved refs rejected; recursive schema reference cycles rejected. If `$ref` is present on a schema object, only the referenced schema is applied for validation (sibling keywords are still syntax-checked but ignored for evaluation, draft-07 style).
  * Types: `type` is one of `null`, `boolean`, `number`, `integer`, `string`, `array`, `object` or a nonempty array of those strings. `integer` matches a number node whose JS `Number(raw)` is an integer (e.g. `1.0` qualifies; `1.5` does not); number bounds convert `node.raw` with JS `Number` (double precision; source lexeme is never altered).
  * Values: `const` (any JSON value), `enum` (nonempty array of JSON values); deep JSON equality against parsed instance node (object equality requires same plain-object keys and matching member count, so duplicate-key instances fail object const/enum).
  * Numbers: `minimum`, `maximum` (inclusive), `exclusiveMinimum`, `exclusiveMaximum` (strict) as finite JSON numbers.
  * Strings: `minLength`, `maxLength` (non-negative integers; Unicode code-point count via `Array.from`), `pattern` (ECMAScript RegExp string; invalid regex is a schema error).
  * Arrays: `minItems`, `maxItems` (non-negative integers), `items` (single schema boolean/object applied to every item in order).
  * Objects: `properties` (object mapping keys to schemas), `required` (array of strings; missing property check), `additionalProperties` (boolean or schema applied to members whose keys are not in `properties`; default true).
  * Composition: `allOf`, `anyOf`, `oneOf` (nonempty arrays of schemas), `not` (schema).
  * Boolean schemas: `true` always passes; `false` produces one issue.
  * Any other keyword is an unsupported-schema error (no silent ignoring; prevents users thinking unsupported constraints applied).

- **Schema errors (return `{ ok:false, error:{ message } }`, no issues):**
  * non-string source -> `Input must be a string.`;
  * non-string schemaText -> `Schema must be a string.`;
  * invalid instance JSON -> `Document is not valid JSON.`;
  * invalid schema JSON (including empty/whitespace) -> `Schema is not valid JSON.`;
  * schema root not boolean/plain object -> `Schema must be a JSON object or boolean.`;
  * unknown keyword -> `Unsupported schema keyword: <key>.`;
  * unknown type name -> `Unsupported schema type: <name>.`;
  * malformed keyword value (e.g. non-array enum, malformed type/required/properties/additionalProperties/items/allOf/anyOf/oneOf/not/$defs/definitions, nonnumber bounds, non-integer/nonnegative lengths/counts, non-string $ref/pattern) -> `Invalid schema keyword: <key>.`;
  * invalid regex pattern -> `Invalid schema pattern: <pattern>.`;
  * non-local `$ref` (anything other than `#` or `#/...`) -> `Only local #/ schema references are supported.`;
  * missing/non-schema local ref target -> `Unresolved schema reference: <ref>.`;
  * recursive local ref cycle -> `Recursive schema references are not supported.`.

- **Validation evaluation order and issues:**
  * Every issue is `{ path, line, column, keyword, message }`, where `path`, `line`, `column` come from the parsed instance node (for `required`, the containing object node; all other issues the offending value node). Issues are collected deterministically:
    1. boolean schema: `true` -> none; `false` -> `{ keyword:"false", message:"Value is rejected by the false schema." }`.
    2. `$ref`: resolve and validate target only.
    3. `type`: if no listed type matches -> add type issue and stop evaluating this schema for this node (no cascading issues). Message: `Expected type <expected> but found <actual>.` where `<expected>` is the single type or types joined by ` | `, and `<actual>` is the instance node kind (`null`/`boolean`/`number`/`string`/`array`/`object`).
    4. `const`: if not deep-equal -> issue keyword `const` message `Value does not equal the const value.`.
    5. `enum`: if not equal to any listed value -> issue keyword `enum` message `Value is not one of the allowed enum values.`.
    6. For number instances in order `minimum` (`Value must be >= <limit>.`), `maximum` (`Value must be <= <limit>.`), `exclusiveMinimum` (`Value must be > <limit>.`), `exclusiveMaximum` (`Value must be < <limit>.`).
    7. For string instances in order `minLength` (`String length must be >= <n>.`), `maxLength` (`String length must be <= <n>.`), `pattern` (`String does not match pattern "<pattern>".`).
    8. For array instances in order `minItems` (`Array must contain at least <n> items.`), `maxItems` (`Array must contain at most <n> items.`), then `items` recursively on each item in order.
    9. For object instances: iterate instance members in document order; if the key is an own key of `properties`, validate the member against that property schema; otherwise if `additionalProperties === false` add issue keyword `additionalProperties` message `Additional property "<key>" is not allowed.`; otherwise if `additionalProperties` is a boolean/object schema (and not `true`) validate the member against it. Then iterate `required` names in schema order; for each absent key add issue on the object node keyword `required` message `Missing required property "<name>".`.
    10. Composition in order: `allOf` validates each subschema appending its issues; `anyOf` tests all subschemas and if none yields zero issues adds one issue keyword `anyOf` message `Value does not match any schema in anyOf.`; `oneOf` counts subschemas with zero issues and if count != 1 adds one issue keyword `oneOf` message `Value must match exactly one schema in oneOf.`; `not` validates subschema and if it yields zero issues adds one issue keyword `not` message `Value must not match the not schema.`.
  * Return `{ ok:true, valid: issues.length === 0, issues }`; instance/source/schema are never mutated; validation never fetches/executes/saves anything.

## Behavior contract

1. **Pure core API.** `structured-core.js` exports `validateJsonSchema(source, schemaText)` with exact result/error/issue semantics above; it is DOM/import/network-free and existing parsers/edits/serializers unchanged.

2. **UI controls and local schema input.** `index.html` has exactly one each of `st-schema` (textarea), `st-schema-file` (file input), `st-validate` (button), `st-validation-status` (initial text `Not validated.`), and `st-validation` (issue container), plus all existing ids once and `#st-source` `<pre>`. `structured-ui.js` reads them in `els`; schema file change reads the local file text via `file.text()` into `els.schema.value` without network/auto-validation, clears validation (`Not validated.`), clears prior error, and sets status `Schema loaded from <file name>.`; read failure sets error/status `Schema file load failed.` and leaves the document unchanged. Editing `#st-schema` clears validation to `Not validated.`. No document content or schema is ever sent, fetched, saved, evaluated as code/HTML, or rendered.

3. **Explicit Validate behavior.** `#st-validate` click calls `validateJsonSchema(els.schema.value)`. `window.structuredStudio` additionally exports `validateJsonSchema(schemaText)` (if `schemaText === undefined`, uses `els.schema.value`; otherwise pass supplied value to core, so non-string produces the core error) and `getValidation()` (returns `{ valid, issues }` clone or `null`). Wrapper prechecks: `!state.loaded` -> failure `No document loaded.`; `state.format !== "json"` -> failure `JSON Schema validation is only available for JSON documents; XML and HTML are not validated.`; core errors -> failure with core message. On success (whether valid or invalid), clear `state.error`/`els.error`; set internal `state.validation = { valid, issues }`; render issue buttons in `#st-validation` (textContent only: each `<button type="button" class="st-issue" data-path="<path>" data-keyword="<keyword>">` with text `<path> (<line>:<column>) <keyword>: <message>` in issue order); set `els.validationStatus.textContent = valid ? "Valid." : "Invalid: " + n + (n === 1 ? " issue." : " issues.")`; set `els.status.textContent = valid ? "Schema validation passed: 0 issues." : "Schema validation found " + n + (n === 1 ? " issue." : " issues.")`; return `{ ok:true, valid, issues: clone }`. Success leaves all document state (`source`, `root`, `format`, `nodeCount`, `selected`, `dirty`, `hadBom`, `savedSource`, `els.edit.value`) unchanged (validation never marks dirty or saves).

4. **Validation failure behavior.** Any precheck/core failure clears validation (`state.validation = null`, empty `#st-validation`, `els.validationStatus.textContent = "Validation failed."`), sets `state.error = { message }`, `els.error.textContent = message`, `els.status.textContent = "Schema validation failed; the document is unchanged."`, and leaves `state.source`, `state.root`, `state.format`, `state.nodeCount`, `state.selected`, `state.dirty`, `state.hadBom`, `state.savedSource`, `els.edit.value`, and schema textarea unchanged; returns `{ ok:false, error:{ message } }`.

5. **Issue linking and validation clearing.** Issue button click calls `selectNode(issue.path)`, selecting the corresponding node in the tree/source (all issue paths resolve to an existing node; missing-required issues point to the containing object), expanding ancestors and highlighting source as existing selection does; validation list/results persist after issue selection (status becomes `Selected <path>.` as existing selectNode does). Successful document changes (load, source apply, JSON/XML/HTML tree edit, serialize) and schema text/file changes reset validation to `state.validation = null`, empty list, `Not validated.`; failed document/schema operations leave the previous document (and, for document failures, validation display) unchanged except validation failure above.

6. **Inert/backward compatibility.** Existing JSON/XML/HTML tree edits, canonical serializers, source editing/persistence, launcher/workspace behavior, and all status/error strings remain unchanged. No remote schema fetch/import; `$ref` remote rejected; schema/HTML/scripts inert. Distribution posture documentation updates record private/unlicensed decision only.

7. **Release snapshot and package honesty.** `VERSION` remains `0.3.0\n`; `docs/release.md`, `docs/handoffs/release-0.2.0.md`, and `docs/handoffs/release-0.3.0.md` remain the frozen 0.3.0 snapshot/tag records unchanged until the next release gate. The package remains version 0.3.0 with 30 runtime inputs/32 entries/31 hashes, builds deterministically, and serves the updated Structured page/derivation with the packaged structured page exposing `st-validate` plus existing ids.

## Roles

- **Architect** (`opencode/deepseek-v4.1-flash-free`, configured default `openai/gpt-6.2-sol`): this handoff, new battery, accepted-battery scope amendments, manifest verification, verification/acceptance record.
- **Primary coder** (Vibe CLI `zai-glm-5-3-flash` through `scripts/vibe-coder.ps1`): `workbenches/structured/structured-core.js`, `workbenches/structured/structured-ui.js`, `workbenches/structured/index.html`, regenerated `adapters/structured/workbench-derivation.json`, `README.md`, and `docs/architecture.md`.
- **QA/QC** (`openai/gpt-6-luna` via OpenAI provider route): independent battery run and hands-on Chromium/Firefox validation probes on the frozen candidate.
- **Auditor** (Vibe bridge `mistral-large-4-0` through `scripts/mistral-audit.ps1`): scope, contract, change-control, and evidence review.

## Acceptance evidence

| ID | Check | Expected evidence |
| --- | --- | --- |
| `SJ-SELF-01` | Frozen identity, clean tree, exact scope, route and frozen-path boundary | `--expect-head` matches, clean, battery tracked, diff since `ce0aa49` only authorized paths, frozen launcher/contracts/other adapters/workbenches/release snapshot/batteries unchanged, `launcher/main.ts` routes still read/save only |
| `SJ-CORE-01` | Pure JSON Schema validator exact semantics, issues, local refs, errors, no mutation | DOM-free import of `structured-core.js`: valid/invalid object/array/scalar cases, type single/array/integer (`1.0`), fail-fast type, const/enum deep equality, minimum/maximum/exclusive bounds, code-point minLength/maxLength/pattern, minItems/maxItems/items/boolean false items, properties/required/additionalProperties (false/schema/true), duplicate key paths, allOf/anyOf/oneOf/not, local `$defs`/`definitions` `$ref` including `#`/escaped pointer and `$ref` sibling ignore, annotations ignored, boolean true/false schemas, exact issue path/line/column/message/order, all schema errors (nonstring, invalid JSON, root, unsupported keyword/type, malformed keyword, pattern, remote/unresolved/recursive ref), no mutation, existing parsers/edits/serializers intact |
| `SJ-STATIC-01` | Page ids, automation exports, manifest binding, docs wiring, distribution posture, release snapshot | All existing ids + five new ids once; `st-source` `<pre>`; no forbidden APIs/storage/network/remote URLs; automation exports existing JSON/XML/HTML tree edits + `serializeDocument` + `validateJsonSchema`/`getValidation`; README/architecture record JSON Schema validation increment 11 + preserved increment 7/8/9/10 wording + local-only/inert rules + execution remains planned; distribution posture decision recorded (`stay private/unlicensed`, private setup out-of-scope statuses) and stale public-distribution rows updated; manifest independent derivation recomputation matches new page/unchanged adapter; `VERSION` 0.3.0 and release docs/tag frozen |
| `SJ-PAGE-01` | Standalone validation UI: schema paste/file, valid/invalid issues, linking, clearing, errors, inertness, regression | Both engines: portability fixture `/structured.html` initial `Not validated.`; valid JSON + schema -> click Validate exact status `Schema validation passed: 0 issues.`, `Valid.`, no issues, document source/dirty/savedSource unchanged, `getValidation` valid; invalid JSON issues render exact buttons/path/line/column/keyword/message and `Schema validation found N issues.`/`Invalid: N issues.`, document dirty unchanged; clicking issue node selects path in tree/source and source highlight/selection; local schema file input loads textarea without auto-validation/document change; schema edit clears -> `Not validated.`; wrong format JSON Schema validation on XML/HTML fails exact message/status unchanged; invalid schema JSON/unsupported keyword/remote ref failures show exact errors/`Validation failed.` and leave document unchanged; loading another document clears validation; serializers/tree edits still work after validation; script/schema inert/no page errors |
| `SJ-LAUNCH-01` | Launcher validation read-only, Save/source/tree edit preserved | Both engines: open JSON via service, paste schema, Validate -> issues/pass shown, shell DIRTY remains false/clean and disk bytes unchanged (no auto-save/dirty); clicking issue selects; existing JSON/XML/HTML tree edits and source editing/Save still work (e.g. source edit Apply/Save exact, validation clears on edit); zero downloads/page errors |
| `SJ-BRW-01` | Chromium live behavior | All live stages pass in Chromium with recorded results and no page errors |
| `SJ-BRW-02` | Firefox live behavior | All live stages pass in Firefox with recorded results and no page errors |
| `SJ-PKG-01` | Deterministic package and packaged Structured derivation/routes | Two byte-identical package builds outside checkout, 0.3.0 manifest 32 entries/31 hashes, regenerated manifest/workbench hashes match repo, packaged launcher serves exact `/structured.html`/UI/core/adapter, exact `frame-ancestors` CSP on derived page only, packaged standalone exposes `st-validate` plus existing tree-edit/serialize ids |
| `SJ-REG-01` | Accepted structured HTML/XML/JSON battery | `scripts/check-structured-html.mjs` passes at this head with both browsers when requested (19 pass / 0 fail / 0 blocked / 0 unrun with browser; Node rows with expected unrun otherwise) |
| `SJ-SELF-02` | Final self-check | Worktree clean after all batteries, battery bytes tracked and unchanged |

Rows that cannot run on a host are recorded `unrun` or `blocked` with the reason and are never upgraded later.

## Rollback

Revert the phase branch to `ce0aa49`: remove `validateJsonSchema` and private helpers, remove the five `st-schema*`/`st-validate`/`st-validation*` controls, els/state/render/handlers/wrappers/exports and the validation-clearing calls, regenerate `adapters/structured/workbench-derivation.json` to the prior page, restore README/architecture wording (increment 10/serializers planned clause and prior distribution-status rows), remove the new handoff/battery, and revert the recorded accepted-battery scope amendments. `git diff --name-only ce0aa49..HEAD` lists only the authorized paths plus this handoff; `SJ-SELF-01` asserts it on every run.

## Gate evidence

Pending final gate acceptance; the verification evidence and decision are recorded here when the gate closes.
