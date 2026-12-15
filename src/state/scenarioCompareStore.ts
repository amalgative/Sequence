import { create } from "zustand";

/**
 * Whether the Compare scenarios view is open, and which versions it shows — `"current"` for the
 * current schedule, otherwise scenario ids, the first being the one the others are measured against.
 */
interface ScenarioCompareViewState {
  open: boolean;
  versions: string[];
  show: (versions: string[]) => void;
  setVersions: (versions: string[]) => void;
  close: () => void;
}

export const useScenarioCompareStore = create<ScenarioCompareViewState>((set) => ({
  open: false,
  versions: [],
  show: (versions) => set({ open: true, versions }),
  setVersions: (versions) => set({ versions }),
  close: () => set({ open: false }),
}));

// ⚠ A probe handle, dev builds only — see `reportViewStore.ts`.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqScenarioCompare?: unknown }).__sqScenarioCompare = useScenarioCompareStore;
}
