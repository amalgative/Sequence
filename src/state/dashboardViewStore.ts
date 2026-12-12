import { create } from "zustand";

/**
 * Which §12.2 dashboard is open on screen, if any. The dashboard itself lives on the sheet;
 * this holds only the reader's choice of which one to look at.
 */
interface DashboardViewState {
  openId: string | null;
  open: (dashboardId: string) => void;
  close: () => void;
}

export const useDashboardViewStore = create<DashboardViewState>((set) => ({
  openId: null,
  open: (dashboardId) => set({ openId: dashboardId }),
  close: () => set({ openId: null }),
}));

// ⚠ A probe handle, dev builds only, like `__sqHistory`: importing this module from a page gives a
//   SECOND instance, whose writes go nowhere.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqDashboardView?: unknown }).__sqDashboardView = useDashboardViewStore;
}
