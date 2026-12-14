import { z } from "zod";
import { findSystemColumn, type Sheet } from "../../model";
import { nothingToDo } from "../../model/nothingToDo";
import { useWorkspaceStore } from "../../state/workspaceStore";
import { selectedRowIds } from "../../store/rowSelection";
import { useSheetStore } from "../../store/sheetStore";
import { conductor } from "../conductor";

/**
 * ⚠ **This module cannot be hot-updated, and the failure is silent.**
 *
 * Every registration below writes into a module-level registry that rejects
 * duplicate names — deliberately, because two actions answering to one name is a
 * real bug. On HMR Vite re-executes this file, the first registration throws
 * `Duplicate action: app.info`, Vite abandons the update, and the page keeps
 * running the OLD code while the editor shows the new. That is exactly the
 * "landed fix looks inert" trap.
 *
 * ⚠ `import.meta.hot.accept` does NOT fix it — Vite re-imports the module, which
 * throws, before any accept callback can run. The re-execution has to be made
 * harmless instead: detect that we have been here before, skip the registrations
 * (the old handlers are stale anyway) and force a full reload.
 */
const HOT_REEXECUTION = Boolean(import.meta.hot) && conductor.has("app.info");
if (HOT_REEXECUTION) window.location.reload();

/** `conductor.register`, but a no-op on the doomed re-execution above. */
export function register(def: Parameters<typeof conductor.register>[0]): void {
  if (!HOT_REEXECUTION) conductor.register(def);
}

/** `conductor.alias`, under the same rule as `register`. */
export function alias(oldName: string, target: string): void {
  if (!HOT_REEXECUTION) conductor.alias(oldName, target);
}

export const store = () => useSheetStore.getState();

/**
 * Why this call would change nothing on the sheet as it stands, or null — `model/nothingToDo.ts`, the
 * SAME rule the menu bar greys by. ⚠ Asked BEFORE the action runs: afterwards there is always nothing.
 */
export const idleReason = (action: string, params?: Record<string, unknown>): string | null => {
  const s = store();
  return nothingToDo(action, params, { view: s.view, rows: s.sheet.rows, baselines: s.sheet.baselines.length });
};

/**
 * A row's duration cell as it stands, so an action can report a change §7.4's
 * triangle made as a consequence of assigning.
 *
 * ⚠ Read from the CELL rather than from the schedule result: the triangle
 * rewrites the cell, and the result is downstream of it. Reading the result
 * would report the change one recalculation late.
 */
export const durationCellOf = (sheet: Sheet, rowId: string): string | null => {
  const col = findSystemColumn(sheet.columns, "duration");
  const value = col ? sheet.rows.find((r) => r.id === rowId)?.cells[col.id] : undefined;
  return value === undefined || value === null ? null : String(value);
};

export const NO_ARGS = z.object({});

/**
 * The rows the selection covers, in sheet order — a single row, the range between the anchor and
 * the active row, and any rows picked one at a time (Ctrl/Cmd-click, the timeline's rubber band).
 * ⚠ `selectedRowIds` is the one reading of that union (`store/rowSelection.ts`).
 */
export function selectedRowRange(): string[] {
  const { selection, sheet } = store();
  return selectedRowIds(selection, sheet.rows.map((r) => r.id as string));
}

/** Today as a LOCAL calendar date — the UTC form is tomorrow for anyone west of Greenwich after dark. */
export function localToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const ws = () => useWorkspaceStore.getState();

export { conductor };
