import { create } from "zustand";

interface UiDockState {
  detailOpen: boolean;
  setDetailOpen: (open: boolean) => void;
}

/** Tracks whether the dock's Row Detail pane is currently open so rail/toolbar buttons stay synced. */
export const useUiDockStore = create<UiDockState>((set) => ({
  detailOpen: false,
  setDetailOpen: (detailOpen) => set((s) => (s.detailOpen === detailOpen ? s : { detailOpen })),
}));
