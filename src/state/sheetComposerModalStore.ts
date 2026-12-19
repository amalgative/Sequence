import { create } from "zustand";

interface SheetComposerModalState {
  open: boolean;
  openModal: () => void;
  closeModal: () => void;
}

export const useSheetComposerModalStore = create<SheetComposerModalState>((set) => ({
  open: false,
  openModal: () => set({ open: true }),
  closeModal: () => set({ open: false }),
}));
