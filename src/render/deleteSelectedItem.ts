/**
 * Shared Delete / Backspace item deletion for visual schedule surfaces
 * (Board, Calendar, and Gantt).
 *
 * Grid cells preserve their own rule (`src/keys/reserved.ts`): Delete and
 * Backspace clear a cell's contents on the grid and never remove a row.
 * On Board, Calendar, and Gantt there is no cell editor — pressing Delete or
 * Backspace with a card or bar selected deletes the selected row(s) cleanly
 * with an undoable notice.
 */

import { conductor } from "../conductor/actions";
import { descendantsOf, type RowId } from "../model";
import { useNoticeStore } from "../state/noticeStore";
import { useSheetStore } from "../store/sheetStore";
import { rowNameOf } from "./scheduleMove";

type DeleteKeyEventLike = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;

/** True when the bare Delete or Backspace key is pressed without modifiers. */
export function isDeleteItemKey(e: DeleteKeyEventLike): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
  return e.key === "Delete" || e.key === "Backspace";
}

/**
 * True when keyboard focus is inside an editable field, dialog/menu, or a
 * non-item interactive control (so Delete on a toolbar button or search box
 * never deletes a scheduled task).
 */
export function isEditableKeyTarget(target: EventTarget | null, allowedInteractiveSelector?: string): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  if (
    target.closest(
      'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"], [role="dialog"], [role="menu"], [role="listbox"]',
    )
  ) {
    return true;
  }
  const interactive = target.closest("button, a, summary");
  if (!interactive) return false;
  if (allowedInteractiveSelector && interactive.closest(allowedInteractiveSelector)) return false;
  return true;
}

/**
 * Delete the selected row(s) via `row.delete` and announce the result with
 * one-click Undo on the transient notice bar.
 */
export async function deleteSelectedRowsWithNotice(rowIds: readonly string[]): Promise<boolean> {
  const beforeStore = useSheetStore.getState();
  const before = beforeStore.sheet;
  const existingIds = new Set(before.rows.map((r) => String(r.id)));
  const uniqueIds: string[] = [];
  const seen = new Set<string>();
  for (const id of rowIds) {
    if (!id || seen.has(id) || !existingIds.has(id)) continue;
    seen.add(id);
    uniqueIds.push(id);
  }
  if (uniqueIds.length === 0) return false;

  const doomed = new Set<string>();
  for (const id of uniqueIds) {
    doomed.add(id);
    for (const d of descendantsOf(before.rows, id as RowId)) doomed.add(String(d.id));
  }
  const descendantCount = Math.max(0, doomed.size - uniqueIds.length);
  const firstName = rowNameOf(before)(uniqueIds[0]!) || "task";

  const res = await conductor.dispatch("row.delete", { rowIds: uniqueIds });
  if (!res.ok) {
    useNoticeStore.getState().show(res.error ?? "Could not delete selected item.", { tone: "refusal", undoAfter: null });
    return false;
  }

  const after = useSheetStore.getState().sheet;
  if (after === before || after.rows.length >= before.rows.length) {
    return false;
  }

  const message =
    uniqueIds.length === 1 && descendantCount === 0
      ? `Deleted "${firstName}".`
      : uniqueIds.length === 1
        ? `Deleted "${firstName}" and ${descendantCount} sub-task${descendantCount === 1 ? "" : "s"}.`
        : `Deleted ${doomed.size} items.`;

  useNoticeStore.getState().show(message, { tone: "info", undoAfter: after });
  return true;
}
