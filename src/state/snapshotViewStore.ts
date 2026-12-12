import { create } from "zustand";

/** Which §12.3 snapshot is open, or which two are being compared. */
interface SnapshotViewState {
  openId: string | null;
  compare: { earlierId: string; laterId: string } | null;
  open: (snapshotId: string) => void;
  openCompare: (earlierId: string, laterId: string) => void;
  close: () => void;
}

export const useSnapshotViewStore = create<SnapshotViewState>((set) => ({
  openId: null,
  compare: null,
  open: (snapshotId) => set({ openId: snapshotId, compare: null }),
  openCompare: (earlierId, laterId) => set({ openId: null, compare: { earlierId, laterId } }),
  close: () => set({ openId: null, compare: null }),
}));

// ⚠ A probe handle, dev builds only — see `reportViewStore.ts`.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqSnapshotView?: unknown }).__sqSnapshotView = useSnapshotViewStore;
}
