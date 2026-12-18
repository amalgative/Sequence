import { create } from "zustand";

interface ImportWizardState {
  isOpen: boolean;
  open: () => void;
  close: () => void;
}

export const useImportWizardStore = create<ImportWizardState>((set) => ({
  isOpen: false,
  open: () => set({ isOpen: true }),
  close: () => set({ isOpen: false }),
}));
