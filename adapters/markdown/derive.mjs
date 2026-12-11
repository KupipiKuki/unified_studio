// MG4 Markdown workbench derivation (suite-owned). Produces the bytes served
// at GET /markdown-workbench.html on the peer origin from the pinned
// standalone blob by inserting exactly one same-origin script reference —
// immediately before the <script> that begins the Core Application Logic
// section and nothing else — so the adapter installs its picker shims before
// the application script runs.
//
// This module never modifies or redistributes the pinned artifact: the
// unmodified page stays byte-exact at GET /markdown.html. The recorded
// constants live in adapters/markdown/workbench-derivation.json and the
// launcher re-verifies the derivation at every start.
export const MD_WORKBENCH_PATH = "/markdown-workbench.html";
export const MD_WORKBENCH_ADAPTER_PATH = "/markdown-workbench-adapter.js";
export const MD_DERIVATION_ANCHOR = "Core Application Logic";
export const MD_DERIVATION_INSERTED_LINE = '<script src="/markdown-workbench-adapter.js"></script>';

/**
 * Insert the adapter reference before the first bare `<script>` tag after the
 * core-application-logic anchor. Deterministic: the same pinned bytes always
 * derive the same document; any anchor drift throws instead of silently
 * changing output.
 */
export function deriveMarkdownWorkbench(pinnedBytes, insertedLine = MD_DERIVATION_INSERTED_LINE) {
  const anchor = Buffer.from(MD_DERIVATION_ANCHOR, "utf8");
  const open = pinnedBytes.indexOf(anchor);
  if (open < 0 || pinnedBytes.indexOf(anchor, open + 1) >= 0) {
    throw new Error("MG4 markdown derivation failed: the core-application-logic anchor is missing or not unique in the pinned page.");
  }
  const closing = Buffer.from("-->", "utf8");
  const script = Buffer.from("<script>", "utf8");
  const at = pinnedBytes.indexOf(script, open);
  const end = pinnedBytes.indexOf(closing, open);
  if (end < 0 || at < 0 || end > at) {
    throw new Error("MG4 markdown derivation failed: the anchor comment does not close before the application script.");
  }
  if (at < 0) throw new Error("MG4 markdown derivation failed: no <script> tag follows the core-application-logic anchor.");
  if (pinnedBytes[at + script.length] !== 0x0a) {
    throw new Error("MG4 markdown derivation failed: the first script after the anchor is not a bare inline <script> tag.");
  }
  const derived = Buffer.concat([
    pinnedBytes.subarray(0, at),
    Buffer.from(`${insertedLine}\n`, "utf8"),
    pinnedBytes.subarray(at),
  ]);
  if (derived.length !== pinnedBytes.length + insertedLine.length + 1) {
    throw new Error("MG4 markdown derivation failed: unexpected derived length.");
  }
  // Undo-the-insertion proof: removing exactly the inserted line restores the
  // pinned bytes, so the derived document differs from the pin by nothing else.
  const undo = Buffer.concat([derived.subarray(0, at), derived.subarray(at + insertedLine.length + 1)]);
  if (!undo.equals(pinnedBytes)) throw new Error("MG4 markdown derivation failed: derived bytes are not a one-line superset of the pin.");
  return { bytes: derived, insertIndex: at, insertedLine, anchorIndex: open };
}
