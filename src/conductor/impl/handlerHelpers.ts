import { findSystemColumn, type Sheet } from "../../model";
import { nothingToDo } from "../../model/nothingToDo";
import { useWorkspaceStore } from "../../state/workspaceStore";
import { selectedRowIds } from "../../store/rowSelection";
import { useSheetStore } from "../../store/sheetStore";

/**
 * Pure store/date helpers shared by lazily-loaded action handler modules under
 * `src/conductor/impl/`. Kept free of any import from `../conductor` or
 * `../actions/*` so Rollup can split every `impl/` module into an on-demand
 * chunk with zero static cycles back into `conductor-core`.
 */
export const store = () => useSheetStore.getState();
export const ws = () => useWorkspaceStore.getState();

export const idleReason = (action: string, params?: Record<string, unknown>): string | null => {
  const s = store();
  return nothingToDo(action, params, { view: s.view, rows: s.sheet.rows, baselines: s.sheet.baselines.length });
};

export const durationCellOf = (sheet: Sheet, rowId: string): string | null => {
  const col = findSystemColumn(sheet.columns, "duration");
  const value = col ? sheet.rows.find((r) => r.id === rowId)?.cells[col.id] : undefined;
  return value === undefined || value === null ? null : String(value);
};

export function selectedRowRange(): string[] {
  const { selection, sheet } = store();
  return selectedRowIds(selection, sheet.rows.map((r) => r.id as string));
}

export function localToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
