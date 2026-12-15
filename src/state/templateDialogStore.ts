/**
 * Which template dialog is open — File ▸ New…'s chooser or File ▸ Save as template….
 *
 * ⚠ A store rather than menu-bar state because the chooser has TWO doors that live far apart: the
 * File menu and the start screen's New schedule button. Both open the one dialog, mounted once in
 * `App.tsx` — the shape `columnDialogStore` set for the add-a-column dialog.
 */

import { create } from "zustand";

/** `saveTask` / `insertTask` are the task-template pair (Insert ▸ Save as task template… / From task template…). */
export type TemplateDialog = "new" | "save" | "saveTask" | "insertTask";

interface TemplateDialogState {
  open: TemplateDialog | null;
  show: (which: TemplateDialog) => void;
  close: () => void;
}

export const useTemplateDialogStore = create<TemplateDialogState>((set) => ({
  open: null,
  show: (which) => set({ open: which }),
  close: () => set({ open: null }),
}));
