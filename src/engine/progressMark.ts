/**
 * **Mark complete** and **Mark not started** — §4.7's progress, as one gesture per row.
 *
 * ## Why this exists (the 0.6.4 drive sweep, 2026-10-03)
 *
 * The only way to finish a task was the HIDDEN Actual finish column: % Complete
 * (Duration) is engine-owned (`isDerivedColumn`), so the grid refuses to type into it,
 * and the Gantt's progress handle cannot be grabbed on a bar at 0%. A person with a
 * finished excavation had no visible way to say so.
 *
 * ## The rules, and why each is the one chosen
 *
 * The **as-of date** is the data date where the sheet has one, otherwise TODAY (which the
 * caller supplies — the engine never reads the clock). §4.7: "All progress is stated as of
 * the data date", and the engine flags an actual finish AFTER the data date as DCMA check
 * 9's invalid date — so an actual is never written later than the as-of date.
 *
 * - **Actual start**: an existing one is KEPT (it is a fact somebody entered). Otherwise the
 *   row's current start as the schedule shows it — or the as-of date, if that is EARLIER.
 *   ⚠ With a data date, the engine already places every unstarted auto row at or after the
 *   data date, so in practice an unstarted row gets the data date: we do not know when the
 *   work began, only that it was done by then, and a start in the future is DCMA 9 again.
 *   A manual row whose own start is in the past keeps that start.
 * - **Actual finish**: the as-of date — or the row's current finish, if that is EARLIER —
 *   and never before the actual start (only reachable when an existing actual start is
 *   later than the as-of date).
 *   ⚠ With a data date this IS the data date for every auto row, because the engine never
 *   plans unfinished work before it. The "if earlier" matters on a sheet with NO data date,
 *   where the as-of date is today: measured on the worked example (no data date, planned
 *   for January), stamping today on Excavate made a 5-day task nine months long and pushed
 *   every successor to October. A task whose planned finish has passed is recorded as
 *   finishing when it was planned to — the best evidence there is — and a task planned to
 *   finish later is recorded as finishing on the as-of date, because an actual cannot be in
 *   the future.
 * - **Milestones**: actual start = actual finish = the milestone's own date, clamped to the
 *   as-of date for the same DCMA 9 reason. A milestone occupies no time, so its two actuals
 *   are one moment.
 * - **% Complete (Physical)** → 100% where the column exists — it is the judgement column
 *   (§4.7) and a finished row at 30% physical would contradict itself in earned value.
 *   % Complete (Units) is NOT touched: it is actual-vs-planned units, a measured quantity.
 * - A STATED Remaining duration or % Complete (Duration) is set to 0d / 100%, so the cell
 *   does not keep saying "3d left" on a closed row. Empty cells stay empty.
 * - **Summary rows are applied to their unfinished LEAVES.** §4.8 derives a summary's dates
 *   and progress from its children, so an actual typed on the summary itself is not what
 *   finishes the package — finishing its work is. Refusing would make "the whole
 *   substructure is done" a row-by-row chore.
 * - **Already-finished rows are left exactly as they are** — their actuals are history, and
 *   re-stamping them with today's date would rewrite it.
 * - **Locked rows** are skipped and named (§2.2's lock refuses writes; reporting it beats a
 *   silent no-op).
 *
 * ## Mark not started
 *
 * The reverse: clears Actual start, Actual finish, a stated Remaining duration and
 * % Complete (Duration), and % Complete (Physical), on every leaf that has an actual. A row
 * with no actuals is already not started and is left alone.
 */

import { findSystemColumn, type Column } from "../model/column";
import type { CellValue } from "../model/row";
import type { Sheet } from "../model/sheet";
import type { ScheduleResult } from "./schedule/types";

export type ProgressWrite = { rowId: string; columnId: string; value: CellValue };

export type ProgressPlan = {
  writes: ProgressWrite[];
  /** Leaf rows whose cells this plan changes. */
  changed: string[];
  /** Leaf rows left alone because they were already in the target state. */
  unchanged: string[];
  /** Summary rows in the request, applied to their leaves instead. */
  summaries: string[];
  /** Rows refused because they are locked. */
  locked: string[];
  /** The date actuals are stated as of, and where it came from. */
  asOf: string;
  asOfSource: "dataDate" | "today";
};

export type ProgressRefusal = { error: string };

const empty = (v: CellValue | undefined): boolean =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

const minDate = (a: string, b: string): string => (a < b ? a : b);
const maxDate = (a: string, b: string): string => (a > b ? a : b);

type Cols = {
  actualStart: Column;
  actualFinish: Column;
  physical?: Column;
  remaining?: Column;
  pctDuration?: Column;
};

function progressColumns(sheet: Sheet): Cols | null {
  const actualStart = findSystemColumn(sheet.columns, "actualStart");
  const actualFinish = findSystemColumn(sheet.columns, "actualFinish");
  if (!actualStart || !actualFinish) return null;
  return {
    actualStart,
    actualFinish,
    physical: findSystemColumn(sheet.columns, "percentCompletePhysical"),
    remaining: findSystemColumn(sheet.columns, "remainingDuration"),
    pctDuration: findSystemColumn(sheet.columns, "percentCompleteDuration"),
  };
}

/**
 * The requested rows, with every summary replaced by its leaf descendants, in sheet order
 * and without duplicates (a range that covers a summary AND its children names each once).
 */
function leavesOf(sheet: Sheet, rowIds: readonly string[]): { leaves: string[]; summaries: string[] } {
  const children = new Map<string, string[]>();
  for (const r of sheet.rows) {
    if (r.parentId === null) continue;
    const list = children.get(r.parentId) ?? [];
    list.push(r.id);
    children.set(r.parentId, list);
  }
  const wanted = new Set<string>();
  const summaries: string[] = [];
  const visit = (id: string) => {
    const kids = children.get(id);
    if (!kids?.length) {
      wanted.add(id);
      return;
    }
    for (const k of kids) visit(k);
  };
  for (const id of rowIds) {
    if (children.get(id)?.length) summaries.push(id);
    visit(id);
  }
  return { leaves: sheet.rows.map((r) => r.id as string).filter((id) => wanted.has(id)), summaries };
}

function validate(sheet: Sheet, result: ScheduleResult | null, rowIds: readonly string[]): ProgressRefusal | Cols {
  if (rowIds.length === 0) return { error: "No row given and none selected." };
  const unknown = rowIds.find((id) => !sheet.rows.some((r) => r.id === id));
  if (unknown) return { error: `No row ${unknown} on this sheet.` };
  const cols = progressColumns(sheet);
  if (!sheet.scheduleEnabled || !cols || !result) {
    return { error: "This sheet has no schedule, so it has no progress to record." };
  }
  if (result.tasks.size === 0) {
    return { error: "The schedule could not be calculated, so there are no dates to record progress against. Fix the problem it reports first." };
  }
  return cols;
}

/**
 * What Mark complete would write. Pure: `today` is the caller's (YYYY-MM-DD), used only
 * when the sheet has no data date.
 */
export function planMarkComplete(
  sheet: Sheet,
  result: ScheduleResult | null,
  rowIds: readonly string[],
  today: string,
): ProgressPlan | ProgressRefusal {
  const v = validate(sheet, result, rowIds);
  if ("error" in v) return v;
  const cols = v;
  const dataDate = sheet.schedule.dataDate ?? null;
  const asOf = dataDate ?? today;
  const { leaves, summaries } = leavesOf(sheet, rowIds);
  const lockedSet = new Set(sheet.lockedRows ?? []);
  const byId = new Map(sheet.rows.map((r) => [r.id as string, r]));

  const plan: ProgressPlan = {
    writes: [],
    changed: [],
    unchanged: [],
    summaries,
    locked: [],
    asOf,
    asOfSource: dataDate ? "dataDate" : "today",
  };

  for (const id of leaves) {
    const row = byId.get(id)!;
    const cells = row.cells;
    if (!empty(cells[cols.actualFinish.id])) {
      plan.unchanged.push(id);
      continue;
    }
    if (lockedSet.has(id)) {
      plan.locked.push(id);
      continue;
    }
    const task = result!.tasks.get(id);
    if (!task) {
      plan.unchanged.push(id);
      continue;
    }
    const existingStart = empty(cells[cols.actualStart.id]) ? null : String(cells[cols.actualStart.id]);
    const start = existingStart ?? minDate(task.start, asOf);
    const finish = task.role === "milestone" ? start : maxDate(start, minDate(task.finish, asOf));

    const write = (col: Column | undefined, value: CellValue) => {
      if (col) plan.writes.push({ rowId: id, columnId: col.id, value });
    };
    if (!existingStart) write(cols.actualStart, start);
    write(cols.actualFinish, finish);
    if (cols.physical) write(cols.physical, 1);
    if (cols.remaining && !empty(cells[cols.remaining.id])) write(cols.remaining, "0d");
    if (cols.pctDuration && !empty(cells[cols.pctDuration.id])) write(cols.pctDuration, 1);
    plan.changed.push(id);
  }
  return plan;
}

/** What Mark not started would write — every progress cell on the leaf cleared. */
export function planMarkNotStarted(
  sheet: Sheet,
  result: ScheduleResult | null,
  rowIds: readonly string[],
  today: string,
): ProgressPlan | ProgressRefusal {
  const v = validate(sheet, result, rowIds);
  if ("error" in v) return v;
  const cols = v;
  const dataDate = sheet.schedule.dataDate ?? null;
  const { leaves, summaries } = leavesOf(sheet, rowIds);
  const lockedSet = new Set(sheet.lockedRows ?? []);
  const byId = new Map(sheet.rows.map((r) => [r.id as string, r]));
  const plan: ProgressPlan = {
    writes: [],
    changed: [],
    unchanged: [],
    summaries,
    locked: [],
    asOf: dataDate ?? today,
    asOfSource: dataDate ? "dataDate" : "today",
  };
  for (const id of leaves) {
    const cells = byId.get(id)!.cells;
    if (empty(cells[cols.actualStart.id]) && empty(cells[cols.actualFinish.id])) {
      plan.unchanged.push(id);
      continue;
    }
    if (lockedSet.has(id)) {
      plan.locked.push(id);
      continue;
    }
    for (const col of [cols.actualStart, cols.actualFinish, cols.remaining, cols.pctDuration, cols.physical]) {
      if (col && !empty(cells[col.id])) plan.writes.push({ rowId: id, columnId: col.id, value: null });
    }
    plan.changed.push(id);
  }
  return plan;
}
