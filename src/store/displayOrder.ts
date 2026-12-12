/**
 * The order the schedule SHOWS its rows in — published by the view, read by the actions that
 * need it (decided 2026-10-07: *Link selected* chains in display order).
 *
 * ⚠⚠ **Why a seam.** A sort is a view property (`model/arrange.ts`, rule 3): the sheet's own row
 * order is untouched while the grid shows Finish, descending. So "the selected rows in the order
 * you see them" is a fact only the view holds — `render/rowModel.ts`'s arranged rows — and the
 * conductor may not import `render/`. `render/ScheduleView.tsx` publishes a reader here as it
 * mounts; with no schedule on screen (an agent, a test) the answer is the sheet's own order.
 *
 * ⚠ A READER, not a copy: called at the moment it is needed, so a sort or a filter applied since
 * the last render cannot leave a stale order behind.
 *
 * Deliberately tiny and holding no state of its own beyond the reader.
 */

import type { Selection } from "./sheetStore";
import type { Sheet } from "../model";
import { selectedRowIds } from "./rowSelection";

let reader: (() => readonly string[]) | null = null;

/** Published by `render/ScheduleView.tsx` as it mounts; `null` withdraws it (unmount, tests). */
export function setDisplayOrderReader(fn: (() => readonly string[]) | null): void {
  reader = fn;
}

/** The rows as shown, top to bottom — the sheet's order when nothing is showing them. */
export function displayOrder(sheet: Sheet): readonly string[] {
  return reader ? reader() : sheet.rows.map((r) => r.id as string);
}

/** The selected rows — range and picked rows — in the order they are SHOWN. Hidden rows are left out. */
export function selectedInDisplayOrder(selection: Selection, sheet: Sheet): string[] {
  return selectedRowIds(selection, displayOrder(sheet));
}
