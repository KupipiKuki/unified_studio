# CSV and Structured Studio handoffs

The new workbenches share file opening, identity, dirty status, and export contracts with the suite. Their analysis and presentation stay workbench-specific. Prototype with synthetic files and check workbench behavior directly before wiring in shared persistence.

## CSV Studio · US-006

**Starting reference** · `CSV_Studio.html`, 33,110 bytes, SHA-256 `C4EAA6A1D6BE24EDEA586A00524951CEF9CC0A8EC217D5D688282CC1D969482C`. The owner supplied the local attachment as the prototype reference. The repository records its identity and behavior inventory.

The starter implements editable table and source views, keyboard cell navigation, row and column additions, undo, general and column filters, column sorting, four delimiters, and import/export encoding options. It currently sorts the underlying body, exports all rows regardless of filters, and serializes CRLF. Treat those as baseline facts. Define any change in behavior explicitly.

**First increment**

1. Stabilize import, filtering, stable sort, table/source synchronization, and export. Preserve original field text and treat parse failures as an unapplied edit. Make header, delimiter, encoding, and export row scope visible. Use temporary copies for generated files.
2. Add column summaries and calculated columns with a small typed expression grammar. Define missing, invalid numeric, and divide-by-zero behavior. Display errors with the affected row and column. Keep original fields intact.
3. Add bar and line charts over user-selected columns. Show whether the chart and summary use filtered rows or the full data set. Let users export all rows or the filtered result as an explicit choice.

**Acceptance fixtures** · Quoted delimiters and multiline cells, UTF-8 BOM and a legacy encoding, ragged rows, duplicate headers, leading-zero identifiers, and mixed numeric/empty values. Verify malformed source leaves the prior parsed table available, charts reflect the selected row scope, and CSV export round-trips its declared values and encoding. Measure render and filter latency on representative small and large files before claiming the supported size.

## Structured Studio · US-007

**First increment** · Read-only JSON inspection. Add XML, then HTML, against the same source-location and path contract.

| View | Behavior |
| --- | --- |
| Tree | Expand objects/arrays or elements. Show child counts and find keys or values. |
| Source | Keep original text. Highlight the source range for a selected node and surface parse errors with location. |
| Inspector / Variables | Show copied path, name, type, value, and node-specific metadata. Offer a filterable, flattened path/type/value table. |

Selecting a variable such as `orders[0].total` should highlight the corresponding tree node and source range. Use unambiguous internal paths, including escaped keys and array positions. Preserve duplicate keys and large numeric lexemes in the source view and make their handling explicit in the inspector. Define attributes, text nodes, namespaces, and mixed content in the XML increment. Treat HTML as inert input during inspection.

**Acceptance fixtures** · Nested arrays, escaped keys, duplicate keys, high-precision integers, invalid JSON, XML attributes and namespaces, and inert HTML. Verify exact paths and source ranges, synchronization between views, understandable parse errors, and continued access to the original source. Before offering tree edits, specify which formats can round-trip without losing information.

[CSV format reference](https://www.rfc-editor.org/rfc/rfc4180) · [JSON Schema reference](https://json-schema.org/understanding-json-schema/reference)
