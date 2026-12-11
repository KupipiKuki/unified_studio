// MG4 Notepad workbench derivation (suite-owned). Produces the bytes served at
// GET /notepad-workbench.html on the peer origin from the pinned standalone
// blob by inserting exactly one same-origin script reference — before the
// application script and nothing else — so the adapter installs first.
//
// This module never modifies or redistributes the pinned artifact: the
// unmodified page stays byte-exact at GET /notepad.html. The recorded
// constants live in adapters/notepad/workbench-derivation.json and the
// launcher re-verifies the derivation at every start.
export const WORKBENCH_PATH = "/notepad-workbench.html";
export const WORKBENCH_ADAPTER_PATH = "/studio-workbench-adapter.js";
export const DERIVATION_ANCHOR = "<!-- Application Logic -->";
export const DERIVATION_INSERTED_LINE = '<script src="/studio-workbench-adapter.js"></script>';

/**
 * Insert the adapter reference before the first bare `<script>` tag after the
// application-logic anchor. Deterministic: same pinned bytes always derive the
// same document; any anchor drift throws instead of silently changing output.
 */
export function deriveNotepadWorkbench(pinnedBytes, insertedLine = DERIVATION_INSERTED_LINE) {
  const anchor = Buffer.from(DERIVATION_ANCHOR, "utf8");
  const open = pinnedBytes.indexOf(anchor);
  if (open < 0 || pinnedBytes.indexOf(anchor, open + 1) >= 0) {
    throw new Error("MG4 derivation failed: the application-logic anchor is missing or not unique in the pinned page.");
  }
  const script = Buffer.from("<script>", "utf8");
  const at = pinnedBytes.indexOf(script, open);
  if (at < 0) throw new Error("MG4 derivation failed: no <script> tag follows the application-logic anchor.");
  if (pinnedBytes[at + script.length] !== 0x0a) {
    throw new Error("MG4 derivation failed: the first script after the anchor is not a bare inline <script> tag.");
  }
  const derived = Buffer.concat([
    pinnedBytes.subarray(0, at),
    Buffer.from(`${insertedLine}\n`, "utf8"),
    pinnedBytes.subarray(at),
  ]);
  if (derived.length !== pinnedBytes.length + insertedLine.length + 1) {
    throw new Error("MG4 derivation failed: unexpected derived length.");
  }
  // Undo-the-insertion proof: removing exactly the inserted line restores the
  // pinned bytes, so the derived document differs from the pin by nothing else.
  const undo = Buffer.concat([derived.subarray(0, at), derived.subarray(at + insertedLine.length + 1)]);
  if (!undo.equals(pinnedBytes)) throw new Error("MG4 derivation failed: derived bytes are not a one-line superset of the pin.");
  return { bytes: derived, insertIndex: at, insertedLine, anchorIndex: open };
}
