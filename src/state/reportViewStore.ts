import { create } from "zustand";

/**
 * Which §12.1 report is open in the report view, if any. The report itself lives on the sheet;
 * this holds only the reader's choice of which one to look at.
 */
interface ReportViewState {
  openId: string | null;
  open: (reportId: string) => void;
  close: () => void;
}

export const useReportViewStore = create<ReportViewState>((set) => ({
  openId: null,
  open: (reportId) => set({ openId: reportId }),
  close: () => set({ openId: null }),
}));

// ⚠ A probe handle, dev builds only, like `__sqHistory`: importing this module from a page gives a
//   SECOND instance, whose writes go nowhere.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqReportView?: unknown }).__sqReportView = useReportViewStore;
}
