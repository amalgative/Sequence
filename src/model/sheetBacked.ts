/**
 * Cells whose value lives on the SHEET rather than in `row.cells` — `plan.md`
 * D21's read side.
 *
 * ⚠⚠ **A third kind of value with a third home.** Sequence has authored values
 * (`row.cells`) and derived ones (the engine, via `model/derived.ts`). §16.2's
 * Build quantity is neither: nothing in this product authored it and nothing
 * here can recompute it — there is no model of a wall to count — so it is
 * stored per (row, column) on the sheet, in `quantityBindings`.
 *
 * ## Why this module exists
 *
 * ⚠⚠ **It was read in ONE of the three places that render a cell.** `Grid.tsx`
 * knew about quantities; `model/rowDetail.ts` (the detail panel, the CSV and the
 * XLSX) and `output/plot.ts` did not — so a quantity read `42.50 m3` on screen
 * and exported BLANK. `rowDetail.ts`'s own header says it exists "so the grid,
 * the panel and the page cannot disagree", and on this one column type they did.
 *
 * ⚠ The same shape as `cost` and `rowIds` in `rowDetailFields`, and for the same
 * stated reason: injected, so every surface reads ONE definition rather than
 * three copies free to drift.
 *
 * ## What this is NOT
 *
 * ⚠ **Read only, and deliberately.** D21 rules that a cell MAY write to
 * sheet-level state as a general pattern, and that half is unbuilt — it needs a
 * decision about how such a write reaches undo and the wire. Nothing here opens
 * that door; this makes the three READERS agree, which is the half that was
 * simply a defect.
 */

import { quantityCellText } from "./quantityBinding";
import { assignmentLabel } from "./assignment";
import { attachmentCountForRow } from "./attachment";
import type { Resource } from "./resource";
import type { Sheet } from "./sheet";

/** The text of a sheet-backed cell, or `null` when the column is not one. */
export type SheetBackedReader = (rowId: string, columnId: string) => string | null;

/**
 * Build the reader for a sheet.
 *
 * ⚠ Indexed once rather than scanned per cell: a 400-row programme with a
 * quantity column is 400 lookups per render, and `quantityBindings` is a flat
 * array. `model/scheduleStatusExport.ts` carries a note about the same shape
 * turning into 160,000 comparisons.
 *
 * ⚠ Returns `null` — not `""` — for a column that is not sheet-backed, so a
 * caller can tell "not my kind of column" from "bound to nothing", which render
 * differently: §16.2's blank means "no quantity here", and a caller must be able
 * to fall through to its own authored/derived handling instead.
 */
export function sheetBackedReader(
  sheet: Sheet,
  /**
   * §7.1's pool, for §7.3's Resources column.
   *
   * ⚠ Injected because the pool is WORKSPACE-level and this module is pure —
   * the same reason `cost` is injected into `rowDetailFields`, and the same
   * consequence if a caller forgets: the surfaces disagree.
   *
   * ⚠⚠ **Omitted, an assigned row reads "Unknown resource 100%" — NOT blank**,
   * and that is `assignmentLabel`'s deliberate choice: "a cell that empties
   * itself when you open the file elsewhere looks like data loss". So a missing
   * pool is LOUD rather than silent, which is the right way round and the
   * opposite of what this comment claimed until a test corrected it.
   *
   * ⚠ A row with no assignments still reads blank, because there is genuinely
   * nothing there. The two blanks mean different things.
   */
  pool: Resource[] = [],
): SheetBackedReader {
  const quantities = new Map<string, string>();
  for (const b of sheet.quantityBindings) {
    quantities.set(`${b.rowId}|${b.columnId}`, quantityCellText(b));
  }
  // ⚠ `string`, not `ColumnId`: the callers that matter hand this a plain id
  // read off a `Column`, and branding the set would make every call site cast.
  const quantityColumns = new Set<string>(
    sheet.columns.filter((c) => c.type === "quantity").map((c) => String(c.id)),
  );
  const assignmentColumns = new Set<string>(
    sheet.columns.filter((c) => c.type === "resourceAssignment").map((c) => String(c.id)),
  );
  const attachmentColumns = new Set<string>(
    sheet.columns.filter((c) => c.type === "attachmentCount").map((c) => String(c.id)),
  );
  return (rowId, columnId) => {
    if (attachmentColumns.has(columnId)) {
      const count = attachmentCountForRow(sheet.attachments, sheet.media, rowId);
      return count > 0 ? String(count) : "";
    }
    if (assignmentColumns.has(columnId)) {
      // ⚠ `assignmentLabel` renders an unresolved resource as "Unknown
      // resource", never as blank — a cell that empties itself when the file is
      // opened elsewhere looks like data loss.
      return assignmentLabel(sheet.assignments, rowId, pool);
    }
    if (!quantityColumns.has(columnId)) return null;
    // ⚠ BLANK when nothing is bound, not "0" and not a fall-through to
    // `row.cells`. A grid of noughts reads as data; an empty cell reads as "no
    // quantity here", which is the truth — and falling through would show
    // whatever text happened to be in the cell before the column was converted.
    return quantities.get(`${rowId}|${columnId}`) ?? "";
  };
}
