import { create } from "zustand";

interface RowCommentsDialogState {
  rowId: string | null;
  openForRow: (rowId: string) => void;
  close: () => void;
}

/** Shared modal state for viewing and posting row/card comments from any view (Grid, Board, Calendar, Network). */
export const useRowCommentsDialogStore = create<RowCommentsDialogState>((set) => ({
  rowId: null,
  openForRow: (rowId) => set({ rowId }),
  close: () => set({ rowId: null }),
}));
