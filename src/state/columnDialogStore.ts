/**
 * Which add-a-column dialog is open, and where its column will go.
 *
 * ⚠ ONE dialog, four doors: Insert ▸ Column…, the toolbar's Insert column button,
 * the column header's "Insert column left… / right…", and the "+" after the last
 * header. Each opens the same `ColumnDialog` with a placement, so the type list,
 * the symbol-set picker and the duplicate-name check cannot drift between them.
 * The dialog is mounted once, in `App.tsx`, because two of the doors (the grid and
 * the toolbar) live nowhere near the menu bar that used to own it.
 */

import { create } from "zustand";

/**
 * - `selected` — after the selected column, else last (what Insert ▸ Column… has always done).
 * - `left` / `right` — beside the column that was right-clicked.
 * - `end` — after every column.
 */
export type ColumnPlacementRequest =
  | { at: "selected" }
  | { at: "left"; of: string }
  | { at: "right"; of: string }
  | { at: "end" };

interface ColumnDialogState {
  request: ColumnPlacementRequest | null;
  open: (request: ColumnPlacementRequest) => void;
  close: () => void;
}

export const useColumnDialogStore = create<ColumnDialogState>((set) => ({
  request: null,
  open: (request) => set({ request }),
  close: () => set({ request: null }),
}));

/** The `after` / `before` a request turns into for `column.insert`. */
export function placementParams(
  request: ColumnPlacementRequest,
  selectedColumnId: string | null,
): { after?: string; before?: string } {
  switch (request.at) {
    case "left":
      return { before: request.of };
    case "right":
      return { after: request.of };
    case "end":
      return {};
    case "selected":
      return selectedColumnId ? { after: selectedColumnId } : {};
  }
}
