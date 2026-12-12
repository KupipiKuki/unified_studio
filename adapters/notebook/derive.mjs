// MG4 Notebook workbench derivation (suite-owned). Produces the bytes served
// at GET /notebook-workbench.html on the peer origin from the pinned
// standalone blob by inserting exactly one same-origin script reference —
// immediately before the unique bare `<script>` line that opens the app's
// single main script block (every CDN tag carries a src attribute, so the
// only line equal to `<script>` is the application script opener) and nothing
// else — so the adapter installs its picker shims before the application
// script runs.
//
// This module never modifies or redistributes the pinned artifact: the
// unmodified page stays byte-exact at GET /notebook.html. The recorded
// constants live in adapters/notebook/workbench-derivation.json and the
// launcher re-verifies the derivation at every start.
//
// Byte-indexed on purpose: the pinned blob contains non-ASCII UTF-8 bytes, so
// JavaScript string (UTF-16 code unit) indices and byte offsets diverge. The
// raw blob's application-script line starts at byte index 46630 but at
// character index 46578; all scanning below runs on Buffer bytes only.
export const NB_WORKBENCH_PATH = "/notebook-workbench.html";
export const NB_WORKBENCH_ADAPTER_PATH = "/notebook-workbench-adapter.js";
export const NB_DERIVATION_ANCHOR = "<script>";
export const NB_DERIVATION_INSERTED_LINE = '<script src="/notebook-workbench-adapter.js"></script>';

/**
 * Insert the adapter reference before the unique bare `<script>` line.
 * Deterministic: the same pinned bytes always derive the same document; any
 * anchor drift throws instead of silently changing output.
 */
export function deriveNotebookWorkbench(pinnedBytes, insertedLine = NB_DERIVATION_INSERTED_LINE) {
  const script = Buffer.from(NB_DERIVATION_ANCHOR, "utf8");
  // Scan LF-delimited byte lines (tolerating a CR before the LF) for lines
  // that are exactly `<script>`. Never decode the whole blob to a string for
  // indexing: non-ASCII bytes shift UTF-16 positions relative to byte ones.
  let bareCount = 0;
  let insertIndex = -1;
  let lineStart = 0;
  for (let i = 0; i <= pinnedBytes.length; i++) {
    if (i < pinnedBytes.length && pinnedBytes[i] !== 0x0a) continue;
    let lineEnd = i;
    if (lineEnd > lineStart && pinnedBytes[lineEnd - 1] === 0x0d) lineEnd -= 1;
    if (lineEnd - lineStart === script.length && pinnedBytes.subarray(lineStart, lineEnd).equals(script)) {
      bareCount += 1;
      insertIndex = lineStart;
    }
    lineStart = i + 1;
  }
  if (bareCount !== 1) {
    throw new Error(`MG4 notebook derivation failed: expected exactly one bare <script> line in the pinned page, found ${bareCount}.`);
  }
  // The application script block opens after a blank line; assert the two
  // bytes preceding the insert index are LF LF so the insertion stands as its
  // own line and cannot splice into markup or another statement.
  if (insertIndex < 2 || pinnedBytes[insertIndex - 1] !== 0x0a || pinnedBytes[insertIndex - 2] !== 0x0a) {
    throw new Error("MG4 notebook derivation failed: the bare <script> line is not preceded by a blank line.");
  }
  const inserted = Buffer.from(`${insertedLine}\n`, "utf8");
  const derived = Buffer.concat([
    pinnedBytes.subarray(0, insertIndex),
    inserted,
    pinnedBytes.subarray(insertIndex),
  ]);
  if (derived.length !== pinnedBytes.length + inserted.length) {
    throw new Error("MG4 notebook derivation failed: unexpected derived length.");
  }
  // Undo-the-insertion proof: slicing out exactly the inserted bytes restores
  // the pinned blob, so the derived document differs from the pin by nothing
  // else than the recorded adapter reference.
  const undo = Buffer.concat([derived.subarray(0, insertIndex), derived.subarray(insertIndex + inserted.length)]);
  if (!undo.equals(pinnedBytes)) throw new Error("MG4 notebook derivation failed: derived bytes are not a one-line superset of the pin.");
  return { bytes: derived, insertIndex, insertedLine, insertedBytes: inserted.length };
}
