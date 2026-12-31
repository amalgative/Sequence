import { create } from "zustand";

export const WORKBOOK_MATRIX_TABS = ["pivot", "bidLeveling", "reconcile", "scenarios", "goalSeek", "suiteSync"] as const;
export type WorkbookMatrixTab = (typeof WORKBOOK_MATRIX_TABS)[number];

export const WORKBOOK_PDF_KINDS = ["payApp", "bidLeveling", "pivot", "scenarios", "reconciliation"] as const;
export type WorkbookPdfKind = (typeof WORKBOOK_PDF_KINDS)[number];

interface WorkbookMatrixModalState {
  isOpen: boolean;
  activeTab: WorkbookMatrixTab;
  showFormulas: boolean;
  showDataBars: boolean;
  pendingPdfKind: WorkbookPdfKind | null;
  pendingRecordSovExport: boolean;
  pendingWorkbookXlsxExport: boolean;
  open: (tab?: WorkbookMatrixTab) => void;
  setTab: (tab: WorkbookMatrixTab) => void;
  close: () => void;
  toggleShowFormulas: () => void;
  setShowFormulas: (v: boolean) => void;
  toggleShowDataBars: () => void;
  requestPdfExport: (kind: WorkbookPdfKind) => void;
  clearPendingPdf: () => void;
  requestRecordSovExport: () => void;
  clearPendingRecordSovExport: () => void;
  requestWorkbookXlsxExport: () => void;
  clearPendingWorkbookXlsxExport: () => void;
}

export const useWorkbookMatrixModalStore = create<WorkbookMatrixModalState>((set) => ({
  isOpen: false,
  activeTab: "pivot",
  showFormulas: false,
  showDataBars: true,
  pendingPdfKind: null,
  pendingRecordSovExport: false,
  pendingWorkbookXlsxExport: false,
  open: (tab) => set((s) => ({ isOpen: true, activeTab: tab ?? s.activeTab })),
  setTab: (tab) => set({ activeTab: tab }),
  close: () => set({ isOpen: false }),
  toggleShowFormulas: () => set((s) => ({ showFormulas: !s.showFormulas })),
  setShowFormulas: (v) => set({ showFormulas: v }),
  toggleShowDataBars: () => set((s) => ({ showDataBars: !s.showDataBars })),
  requestPdfExport: (kind) => set({ pendingPdfKind: kind }),
  clearPendingPdf: () => set({ pendingPdfKind: null }),
  requestRecordSovExport: () => set({ pendingRecordSovExport: true }),
  clearPendingRecordSovExport: () => set({ pendingRecordSovExport: false }),
  requestWorkbookXlsxExport: () => set({ pendingWorkbookXlsxExport: true }),
  clearPendingWorkbookXlsxExport: () => set({ pendingWorkbookXlsxExport: false }),
}));
