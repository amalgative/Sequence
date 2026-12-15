import { create } from "zustand";

/**
 * UI state for the §7.7 My Work & Cross-Sheet Person Workload view.
 * Holds only whether the overlay is open and which person filter is selected.
 */
interface MyWorkViewState {
  open: boolean;
  person: string;
  openView: (person?: string) => void;
  setPerson: (person: string) => void;
  close: () => void;
}

export const useMyWorkViewStore = create<MyWorkViewState>((set) => ({
  open: false,
  person: "",
  openView: (person) =>
    set((s) => ({
      open: true,
      person: person !== undefined ? person : s.person,
    })),
  setPerson: (person) => set({ person }),
  close: () => set({ open: false }),
}));
