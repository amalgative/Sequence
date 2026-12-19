import { create } from "zustand";

export interface PendingPortfolioFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}

interface PortfolioModalState {
  open: boolean;
  pendingFiles: readonly PendingPortfolioFile[];
  openModal: () => void;
  openWithFiles: (files: readonly PendingPortfolioFile[]) => void;
  clearPendingFiles: () => void;
  closeModal: () => void;
}

export const usePortfolioModalStore = create<PortfolioModalState>((set) => ({
  open: false,
  pendingFiles: [],
  openModal: () => set({ open: true }),
  openWithFiles: (pendingFiles) => set({ open: true, pendingFiles }),
  clearPendingFiles: () => set({ pendingFiles: [] }),
  closeModal: () => set({ open: false, pendingFiles: [] }),
}));
