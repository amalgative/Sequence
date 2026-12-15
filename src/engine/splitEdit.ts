/**
 * Splitting a task — §4.2's pause and resume, as EDITS (2026-10-07).
 *
 * Every surface that makes, lengthens or removes a pause comes here: the bar's right-click
 * *Split task here* and *Remove split*, dragging a piece of a split bar, the row's details, and
 * the `row.split` / `row.unsplit` / `row.setSplit` actions an agent calls. Each answer is ONE cell
 * write (the row's Splits cell, `model/splitCell.ts`) or a refusal in plain words — nothing here
 * touches a store, so the menu, the drag and an agent cannot disagree about what a split means.
 *
 * ## The rules
 *
 * - A pause is placed by DATE but stored by WORK: "split here" on a day means "stop before this
 *   day's work", and is written as the days of work already done by then. So the pause travels
 *   with the bar when the row moves (`splitCell.ts` says why that is the representation).
 * - Only a task with work to pause: not a summary (its dates are its children's), not a
 *   milestone (no work), not a finished row (its dates are actuals).
 * - **A started row pauses only its REMAINING work** (§4.7: what is worked is history) — a date
 *   before the remaining work resumes is refused and the refusal names the first day that can be.
 * - A day already inside a pause is refused: the piece after it is what lengthens it.
 * - On the first day of a later piece, "split here" lengthens the pause before that piece (the
 *   work done by then is the same, so it is the same pause).
 */

import { findSystemColumn, type Sheet } from "../model";
import { fromDayIndex, toDayIndex, type DateStr, type DayIndex } from "../model/dates";
import { formatSplits, readSplits, describeSplit, type TaskSplit } from "../model/splitCell";
import { compileCalendars, DEFAULT_CALENDAR, type WorkingCalendar } from "./calendar/calendar";
import { calendarsFor, sheetToScheduleInput } from "./bridge";
import type { ScheduleResult, TaskInput, TaskResult } from "./schedule/types";

/** One cell write — the row's Splits cell — and what to say about it. */
export interface SplitWrite {
  rowId: string;
  columnId: string;
  value: string;
  text: string;
}

export type SplitPlan = SplitWrite | { error: string };

/** Why the sheet cannot hold a pause at all. */
export const NO_SPLITS_COLUMN = "This sheet has no schedule, so a task cannot be split.";

const nameOrRow = (name: string) => name || "The row";

interface RowContext {
  columnId: string;
  input: TaskInput;
  task: TaskResult;
  splits: TaskSplit[];
  name: string;
}

/** The row, its engine input and result, and its current pauses — or why it cannot be paused. */
function contextOf(sheet: Sheet, result: ScheduleResult | null, rowId: string, name: string): RowContext | { error: string } {
  const col = findSystemColumn(sheet.columns, "splits");
  if (!col || !sheet.scheduleEnabled) return { error: NO_SPLITS_COLUMN };
  const row = sheet.rows.find((r) => r.id === rowId);
  if (!row) return { error: `There is no row ${rowId} on this sheet.` };
  const who = nameOrRow(name);
  if (sheet.rows.some((r) => r.parentId === rowId)) {
    return { error: `${who} is a summary — its dates come from its tasks, so split one of them.` };
  }
  const task = result?.tasks.get(rowId);
  if (!task) return { error: `${who} has no computed dates yet, so there is nothing to split.` };
  if (task.role === "milestone") return { error: `${who} is a milestone — a moment with no work to pause.` };
  if (task.role === "hammock") return { error: `${who} is a hammock — its span comes from its endpoints, so it cannot be split.` };
  const read = readSplits(row.cells[col.id]);
  if ("error" in read) return { error: `${who}'s pauses could not be read (${read.error}). Clear the Splits cell first.` };
  const input = sheetToScheduleInput(sheet, calendarsFor(sheet)).tasks.find((t) => t.id === rowId)!;
  return { columnId: col.id, input, task, splits: read.splits, name: who };
}

/** The row's own calendar, compiled over a window that covers `days`. */
function calendarOf(sheet: Sheet, input: TaskInput, days: DayIndex[]): WorkingCalendar {
  // ⚠ The INPUT's calendars, not `calendarsFor(sheet)`: a row worked by a person with a calendar
  // of their own names one the bridge adds (§4.1's resource term), and looking it up among the
  // sheet's authored calendars alone would fall back to the project's and count the wrong days.
  const defs = sheetToScheduleInput(sheet, calendarsFor(sheet)).calendars;
  const from = Math.min(...days) - 800;
  const to = Math.max(...days) + 800;
  const compiled = compileCalendars(defs, from, to);
  return (input.calendarId ? compiled.get(input.calendarId) : undefined) ?? compiled.get(defs[0]?.id ?? DEFAULT_CALENDAR.id)!;
}

/** "1 day", "3 days". */
const dayCount = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/**
 * Pieces of the row's work as laid — each with the day work counting starts from and how much
 * work is already done there. A started row's first piece counts from where its remainder
 * resumes; its earlier days are history.
 */
function piecesOf(ctx: RowContext, cal: WorkingCalendar): { from: DayIndex; to: DayIndex; done: number; splitIndex?: number }[] {
  const { task, input, splits } = ctx;
  const started = task.status === "inProgress";
  const worked = started ? input.durationDays - task.remainingDays : 0;
  const segs = task.segments ?? [{ startDay: task.startDay, finishDay: task.finishDay }];
  return segs.map((s, i) => {
    const idx = "splitIndex" in s ? s.splitIndex : undefined;
    if (i === 0 && started) {
      // Where the remainder resumes: its span (work + pauses ahead) counted back from the first
      // piece's end is the remainder's own first piece, so walk back that piece's work.
      const firstWork = (task.segments ? (splits[task.segments[1]!.splitIndex!]!.after - worked) : task.remainingDays);
      const from = cal.subWorkingDays(cal.snapBackward(s.finishDay), Math.max(0, firstWork - 1));
      return { from, to: s.finishDay, done: worked };
    }
    return { from: s.startDay, to: s.finishDay, done: idx === undefined ? 0 : splits[idx]!.after, splitIndex: idx };
  });
}

/**
 * *Split task here* — a pause of `days` (default 1) starting on `at`.
 *
 * ⚠ `days` is in the row's own unit: working days, or calendar days on an elapsed row.
 */
export function planSplitAt(
  sheet: Sheet,
  result: ScheduleResult | null,
  rowId: string,
  at: DateStr,
  days: number,
  name: string,
): SplitPlan {
  const ctx = contextOf(sheet, result, rowId, name);
  if ("error" in ctx) return ctx;
  const { task, input, name: who } = ctx;
  if (!Number.isInteger(days) || days < 1) return { error: "A pause is a whole number of days, at least one." };
  if (task.status === "complete") return { error: `${who} is finished — its dates are actual dates, so there is nothing left to pause.` };
  if (task.status === "inProgress" && task.remainingDays <= 0) return { error: `${who} has no work left to pause.` };
  const day = toDayIndex(at);
  const cal = calendarOf(sheet, input, [day, task.startDay, task.finishDay]);
  // A started row's remainder is counted in working days; an unstarted elapsed row in calendar days.
  const elapsed = task.status === "notStarted" && !!input.elapsed;
  const pieces = piecesOf(ctx, cal);
  if (day < task.startDay || day > task.finishDay) {
    return { error: `${fromDayIndex(day)} is outside ${who}'s bar — split it on a day between its start and its finish.` };
  }
  const piece = pieces.find((p) => day >= p.from && day <= p.to);
  if (!piece) {
    const inHistory = task.status === "inProgress" && day < pieces[0]!.from;
    return {
      error: inHistory
        ? `That part of ${who} is already done — pause the work still to do, from ${fromDayIndex(pieces[0]!.from)} on.`
        : `${fromDayIndex(day)} is already in a pause. Drag the part after it to make the pause longer.`,
    };
  }
  const into = elapsed ? day - piece.from : day > piece.from ? cal.countWorkingDays(piece.from, day - 1) : 0;
  const after = piece.done + into;
  const total = task.status === "inProgress" ? (input.durationDays - task.remainingDays) + task.remainingDays : input.durationDays;
  if (after <= 0) {
    return { error: `Split ${who} after its first day — a pause before any work is just a later start.` };
  }
  if (after >= total) {
    return { error: `${fromDayIndex(day)} is past the last of ${who}'s work — split it on a day that has work after it.` };
  }
  const next = [...ctx.splits, { after, days }];
  const text = formatSplits(next, !!input.elapsed);
  const added = describeSplit({ after, days }, !!input.elapsed);
  const merged = ctx.splits.some((s) => s.after === after);
  return {
    rowId,
    columnId: ctx.columnId,
    value: text,
    text: merged ? `${who}: the pause after ${dayCount(after)} of work is now ${dayCount(days + ctx.splits.find((s) => s.after === after)!.days)}.` : `${who}: split — ${added}.`,
  };
}

/** *Remove split* — one pause by its index (the Splits cell's order), or every pause without one. */
export function planUnsplit(sheet: Sheet, result: ScheduleResult | null, rowId: string, index: number | undefined, name: string): SplitPlan {
  const ctx = contextOf(sheet, result, rowId, name);
  if ("error" in ctx) {
    // A pause on a row that is no longer a task (it gained children, became a milestone) is
    // still removable — removing is how that state gets cleaned up.
    const col = findSystemColumn(sheet.columns, "splits");
    const row = sheet.rows.find((r) => r.id === rowId);
    if (!col || !row || !row.cells[col.id]) return ctx;
    if (index !== undefined) return ctx;
    return { rowId, columnId: col.id, value: "", text: `${nameOrRow(name)}: every pause removed.` };
  }
  const { splits, name: who } = ctx;
  if (splits.length === 0) return { error: `${who} has no pause to remove.` };
  if (index !== undefined && (index < 0 || index >= splits.length || !Number.isInteger(index))) {
    return { error: `${who} has ${splits.length === 1 ? "one pause" : `${splits.length} pauses`} — there is no pause ${index + 1}.` };
  }
  const next = index === undefined ? [] : splits.filter((_, i) => i !== index);
  return {
    rowId,
    columnId: ctx.columnId,
    value: formatSplits(next, !!ctx.input.elapsed),
    text: index === undefined || splits.length === 1 ? `${who}: no longer split — the work runs straight through.` : `${who}: pause removed.`,
  };
}

/** Set one pause's length — the details panel's − / +, and the drag of a later piece. */
export function planSplitDays(sheet: Sheet, result: ScheduleResult | null, rowId: string, index: number, days: number, name: string): SplitPlan {
  const ctx = contextOf(sheet, result, rowId, name);
  if ("error" in ctx) return ctx;
  const { splits, name: who } = ctx;
  if (!Number.isInteger(index) || index < 0 || index >= splits.length) return { error: `${who} has no pause ${index + 1}.` };
  if (!Number.isInteger(days) || days < 1) return { error: "A pause is a whole number of days, at least one. Remove the split to close it." };
  if (splits[index]!.days === days) return { error: `That pause is already ${dayCount(days)}.` };
  const next = splits.map((s, i) => (i === index ? { ...s, days } : s));
  return {
    rowId,
    columnId: ctx.columnId,
    value: formatSplits(next, !!ctx.input.elapsed),
    text: `${who}: the pause after ${dayCount(splits[index]!.after)} of work is now ${dayCount(days)}.`,
  };
}

/**
 * How many of the row's own days a piece moves when it is dragged `dx` CALENDAR days — the
 * drag's unit (the day under the pointer is the day meant). Working days on the row's calendar,
 * counted over the days the piece's start crosses; calendar days on an unstarted elapsed row.
 */
export function pauseDelta(sheet: Sheet, result: ScheduleResult, rowId: string, fromDay: DayIndex, dx: number): number {
  if (dx === 0) return 0;
  const input = sheetToScheduleInput(sheet, calendarsFor(sheet)).tasks.find((t) => t.id === rowId);
  const task = result.tasks.get(rowId);
  if (!input || !task) return 0;
  if (task.status === "notStarted" && input.elapsed) return dx;
  const to = fromDay + dx;
  const cal = calendarOf(sheet, input, [fromDay, to]);
  return dx > 0 ? cal.countWorkingDays(fromDay, to - 1) : -cal.countWorkingDays(to, fromDay - 1);
}
