// US-006 CSV Studio workbench derivation (suite-owned). Produces the bytes
// served at GET /csv-workbench.html on the peer origin from the suite-owned
// standalone page by inserting exactly one same-origin script reference —
// immediately before the unique <script type="module" src="./csv-ui.js"> tag
// and nothing else — so the bridge adapter installs before the application
// module runs.
//
// Unlike the three peer workbenches there is no pinned peer blob: CSV Studio
// is suite-owned. The unmodified page stays byte-exact at GET /csv.html as
// the rollback. The recorded constants live in
// adapters/csv/workbench-derivation.json and the launcher re-verifies the
// derivation at every start.
export const CSV_WORKBENCH_PATH = "/csv-workbench.html";
export const CSV_WORKBENCH_ADAPTER_PATH = "/csv-workbench-adapter.js";
export const CSV_STANDALONE_PATH = "/csv.html";
export const CSV_DERIVATION_ANCHOR = '<script type="module" src="./csv-ui.js"></script>';
export const CSV_DERIVATION_INSERTED_LINE = '<script src="/csv-workbench-adapter.js"></script>';

/**
 * Insert the adapter reference immediately before the unique csv-ui.js module
 * script tag. Deterministic: the same source bytes always derive the same
 * document; any anchor drift throws instead of silently changing output.
 * The anchor is pure ASCII and the standalone page is ASCII up to it, so the
 * byte index equals the character index at the insertion point.
 */
export function deriveCsvWorkbench(sourceBytes, insertedLine = CSV_DERIVATION_INSERTED_LINE) {
  const source = Buffer.isBuffer(sourceBytes) ? sourceBytes : Buffer.from(sourceBytes);
  const anchor = Buffer.from(CSV_DERIVATION_ANCHOR, "utf8");
  const at = source.indexOf(anchor);
  if (at < 0 || source.indexOf(anchor, at + 1) >= 0) {
    throw new Error("CSV derivation failed: the csv-ui.js module-script anchor is missing or not unique in the standalone page.");
  }
  const derived = Buffer.concat([
    source.subarray(0, at),
    Buffer.from(`${insertedLine}\n`, "utf8"),
    source.subarray(at),
  ]);
  if (derived.length !== source.length + insertedLine.length + 1) {
    throw new Error("CSV derivation failed: unexpected derived length.");
  }
  // Undo-the-insertion proof: removing exactly the inserted line restores the
  // standalone bytes, so the derived document differs from the source by
  // nothing else.
  const undo = Buffer.concat([derived.subarray(0, at), derived.subarray(at + insertedLine.length + 1)]);
  if (!undo.equals(source)) throw new Error("CSV derivation failed: derived bytes are not a one-line superset of the standalone page.");
  return { bytes: derived, insertIndex: at, insertedLine };
}
