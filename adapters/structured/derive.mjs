// US-007 Structured Studio workbench derivation (suite-owned). Produces the
// bytes served at GET /structured-workbench.html on the peer origin from the
// suite-owned standalone page by inserting exactly one same-origin script
// reference — immediately before the unique <script type="module"
// src="./structured-ui.js"> tag and nothing else — so the bridge adapter
// installs before the application module runs.
//
// Like CSV Studio there is no pinned peer blob: Structured Studio is
// suite-owned. The unmodified page stays byte-exact at GET /structured.html
// as the rollback. The recorded constants live in
// adapters/structured/workbench-derivation.json and the launcher re-verifies
// the derivation at every start.
export const STRUCTURED_WORKBENCH_PATH = "/structured-workbench.html";
export const STRUCTURED_WORKBENCH_ADAPTER_PATH = "/structured-workbench-adapter.js";
export const STRUCTURED_STANDALONE_PATH = "/structured.html";
export const STRUCTURED_DERIVATION_ANCHOR = '<script type="module" src="./structured-ui.js"></script>';
export const STRUCTURED_DERIVATION_INSERTED_LINE = '<script src="/structured-workbench-adapter.js"></script>';

/**
 * Insert the adapter reference immediately before the unique structured-ui.js
 * module script tag. Deterministic: the same source bytes always derive the
 * same document; any anchor drift throws instead of silently changing output.
 * The anchor is pure ASCII and the standalone page is ASCII up to it, so the
 * byte index equals the character index at the insertion point.
 */
export function deriveStructuredWorkbench(sourceBytes, insertedLine = STRUCTURED_DERIVATION_INSERTED_LINE) {
  const source = Buffer.isBuffer(sourceBytes) ? sourceBytes : Buffer.from(sourceBytes);
  const anchor = Buffer.from(STRUCTURED_DERIVATION_ANCHOR, "utf8");
  const at = source.indexOf(anchor);
  if (at < 0 || source.indexOf(anchor, at + 1) >= 0) {
    throw new Error("Structured derivation failed: the structured-ui.js module-script anchor is missing or not unique in the standalone page.");
  }
  const derived = Buffer.concat([
    source.subarray(0, at),
    Buffer.from(`${insertedLine}\n`, "utf8"),
    source.subarray(at),
  ]);
  if (derived.length !== source.length + insertedLine.length + 1) {
    throw new Error("Structured derivation failed: unexpected derived length.");
  }
  // Undo-the-insertion proof: removing exactly the inserted line restores the
  // standalone bytes, so the derived document differs from the source by
  // nothing else.
  const undo = Buffer.concat([derived.subarray(0, at), derived.subarray(at + insertedLine.length + 1)]);
  if (!undo.equals(source)) throw new Error("Structured derivation failed: derived bytes are not a one-line superset of the standalone page.");
  return { bytes: derived, insertIndex: at, insertedLine };
}
