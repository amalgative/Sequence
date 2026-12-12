/**
 * The column header menu's STRUCTURE group — Insert column left…, Insert column
 * right…, Hide column, Show hidden columns… — as data, so which items grey and the
 * sentence each one gives is testable without rendering the grid.
 *
 * ⚠ Every refusal is the one the ACTION makes (`model/columnPlacement.ts`), so the
 * menu cannot offer something `column.insert` or `view.columnVisible` would then
 * refuse, and it cannot grey something they would allow.
 * ⚠ A greyed item carries its reason as hover text rather than vanishing: a menu
 * that drops "Hide column" on one header and shows it on the next reads as a bug.
 */

import type { Column } from "../../model/column";
import { hiddenColumnGroups, hideRefusal, resolveInsertAfter } from "../../model/columnPlacement";

export type ColumnMenuKey = "insertLeft" | "insertRight" | "hide" | "showHidden";

export interface ColumnMenuEntry {
  key: ColumnMenuKey;
  label: string;
  /** Present when the item is greyed — the reason, in a sentence. */
  disabledReason?: string;
}

export function columnStructureItems(columns: readonly Column[], columnId: string): ColumnMenuEntry[] {
  const left = resolveInsertAfter(columns, { before: columnId });
  const hide = hideRefusal(columns, columnId);
  const { yours, schedule } = hiddenColumnGroups(columns);
  const hidden = yours.length + schedule.length;
  return [
    { key: "insertLeft", label: "Insert column left…", ...("error" in left ? { disabledReason: left.error } : {}) },
    { key: "insertRight", label: "Insert column right…" },
    { key: "hide", label: "Hide column", ...(hide ? { disabledReason: hide } : {}) },
    {
      key: "showHidden",
      // ⚠ The count is on the label: a sheet ships with dozens of hidden schedule fields,
      // and "Show hidden columns…" alone does not say whether there is anything there.
      label: hidden > 0 ? `Show hidden columns… (${hidden})` : "Show hidden columns…",
      ...(hidden === 0 ? { disabledReason: "No column on this sheet is hidden." } : {}),
    },
  ];
}
