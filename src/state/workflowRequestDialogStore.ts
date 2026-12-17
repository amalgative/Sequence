import { create } from "zustand";
import type { WorkflowRequestKind } from "../model/workflowRequest";

interface WorkflowRequestDialogState {
  kind: WorkflowRequestKind | null;
  rowId: string | null;
  open: (kind: WorkflowRequestKind, rowId?: string | null) => void;
  close: () => void;
}

export const useWorkflowRequestDialogStore = create<WorkflowRequestDialogState>((set) => ({
  kind: null,
  rowId: null,
  open: (kind, rowId = null) => set({ kind, rowId }),
  close: () => set({ kind: null, rowId: null }),
}));
