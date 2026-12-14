/**
 * What it means to drag a row to a new date — `spec.md` §6.2, §6.4.
 *
 * ⚠ **One flow, two surfaces.** §6.4 asks the calendar to "drag to reschedule
 * with the same auto/manual flow as §6.2" — the same flow, not a second one.
 * This module owns the semantics; the Gantt and the calendar both dispatch
 * through it and neither decides anything itself. `CalendarView`'s header note
 * spelled the requirement out before there was anywhere to put it:
 *
 *   "The Gantt owns that flow, and bolting a parallel copy onto the calendar is
 *    how two surfaces end up disagreeing about what a drag means."
 *
 * The decision that makes this worth isolating is §4.5's: **on an auto-scheduled
 * row the engine owns the dates**, so a drag cannot simply write a start. It
 * writes a Start No Earlier Than constraint, and what follows the row moves with
 * it by logic.
 *
 * ⚠⚠ **NO PROMPT ANY MORE — ruled 2026-10-03.** This used to ask first
 * (`window.confirm`, suppressible per session) on the reasoning that silently
 * turning drags into constraints is how a programme acquires forty hard dates
 * nobody agreed to. The answer to that is now a NOTICE, not a question: the drag
 * commits at once as one undo step, and an in-app notice says exactly what was
 * written with an **Undo** beside it. Nothing is silent — it is stated after the
 * fact instead of asked before it, which is what a direct-manipulation gesture
 * needs. ⛔ Do not reintroduce a confirm here; `scheduleMove.test.ts` fails on one.
 *
 * ⚠⚠ **A drag cannot pull a row earlier than its logic allows** (same ruling). A
 * Start No Earlier Than before the logic's own earliest start is a constraint
 * that binds nothing — the bar would spring back and the user would be left with
 * a dead date in the constraint column. So the move STOPS at the earliest date
 * logic permits (`logicEarliest`) and the notice says what it is waiting on.
 *
 * ⚠⚠ **A STARTED OR FINISHED row moves its ACTUAL dates — ruled 2026-10-03:
 * edit the actual start.** Actuals are facts and the engine lets nothing move them
 * (§4.7), so the Start No Earlier Than this used to write on a started row changed
 * nothing at all — a drag that wrote a cell and left the bar where it was. Now
 * (`proposeActualMove`):
 *
 * - **Started** (actual start, no actual finish): a move — or a START-edge drag — shifts
 *   the Actual start by the drag's days; the remaining work follows from the engine.
 *   A FINISH-edge drag keeps its old meaning (duration) and never writes an actual finish.
 * - **Finished**: a move shifts Actual start AND Actual finish by the same days. The
 *   START edge moves the actual start alone (never past the actual finish); the FINISH
 *   edge moves the actual finish alone (never before the actual start).
 * - **Neither actual goes past the as-of date** — the data date, or today without one —
 *   because an actual cannot be in the future and the engine flags one after the data
 *   date as DCMA check 9's invalid date (`engine/progressMark.ts` holds the same rule).
 *   The drag STOPS there and the notice says why, exactly as the logic limit does.
 * - Calendar days, as every drag here: the day under the pointer is the day meant.
 * - No earlier bound: logic does not hold an actual (work can start out of sequence).
 */

import { findSystemColumn, type Sheet } from "../model";
import { fromDayIndex, toDayIndex, type DateStr, type DayIndex } from "../model/dates";
import type { ScheduleResult, TaskResult } from "../engine/schedule/types";
import { scheduleSheet } from "../engine/bridge";
import { useSettingsStore } from "../state/settingsStore";
import { todayLocal } from "./gantt/viewport";

/**
 * §18.2.1's Scheduling ▸ Defaults — *"default constraint behaviour"*.
 *
 * ⚠⚠ **READ HERE, NOT INJECTED THROUGH `ApplyMoveDeps`, AND THAT IS THE POINT
 * OF THIS MODULE.** `setCells` is injected because it is a side effect a test has
 * to hold; a default is not. Handing it in would give the Gantt and the calendar
 * one call site each to pass it at — which is exactly the "two surfaces
 * disagreeing about what a drag means" this file was extracted to prevent.
 *
 * ⚠ The NOTICE reads it too (`moveNoticeText`). A notice that says "Start No
 * Earlier Than" while the write says `mustStartOn` would misreport the act.
 */
export function dragConstraint(): "startNoEarlierThan" | "mustStartOn" {
  return useSettingsStore.getState().settings.scheduling.dragConstraint;
}

/** §4.5's own words for each, for the notice. */
export const CONSTRAINT_LABEL = {
  startNoEarlierThan: "Start No Earlier Than",
  mustStartOn: "Must Start On",
} as const;

/**
 * The earliest a row may start by LOGIC alone — its own constraint set aside — and what holds it
 * there.
 *
 * `cause` says which: a driving predecessor (`byRowId`), the data date (nothing unfinished is
 * planned before it, §4.7), or the project start.
 */
export interface MoveLimit {
  day: DayIndex;
  date: DateStr;
  cause: "predecessor" | "dataDate" | "projectStart";
  /** The driving predecessor, when `cause` is "predecessor". */
  byRowId: string | null;
}

/**
 * The earliest start logic permits for `rowId` — the schedule re-run with the row's OWN
 * constraint cleared, so a constraint the row already carries (from an earlier drag, say) is not
 * mistaken for logic.
 *
 * ⚠ One engine run. The Gantt asks once per drag, at the first frame that needs it, never per
 * pointer move — the answer does not depend on how far the pointer has gone.
 */
export function logicEarliest(sheet: Sheet, rowId: string): MoveLimit | null {
  const constraintCol = findSystemColumn(sheet.columns, "constraint");
  const dateCol = findSystemColumn(sheet.columns, "constraintDate");
  const free: Sheet =
    constraintCol && dateCol
      ? {
          ...sheet,
          rows: sheet.rows.map((r) =>
            r.id === rowId ? { ...r, cells: { ...r.cells, [constraintCol.id]: "", [dateCol.id]: "" } } : r,
          ),
        }
      : sheet;
  const result = scheduleSheet(free);
  const task = result?.tasks.get(rowId);
  if (!task) return null;
  return limitOf(sheet, task);
}

/**
 * Where a row sits in a run with its own constraint set aside, read as a limit — and what holds it
 * there. One reading for `logicEarliest` and for the group move's `logicEarliestOfGroup`.
 */
function limitOf(sheet: Sheet, task: TaskResult): MoveLimit {
  const driver = task.explanation.drivingPredecessor?.id ?? null;
  const dataDate = sheet.schedule.dataDate;
  const cause: MoveLimit["cause"] = driver
    ? "predecessor"
    : dataDate && toDayIndex(dataDate) === task.startDay
      ? "dataDate"
      : "projectStart";
  return { day: task.startDay, date: task.start, cause, byRowId: driver };
}

/**
 * The earliest start logic permits for EACH of `rowIds` when they move TOGETHER (several bars
 * dragged or nudged at once) — ONE engine run on the sheet with `alsoWritten` applied (the group's
 * other moves: a started row's actuals, a manual row's start) and every listed row's own
 * constraint cleared.
 *
 * ⚠ Why not `logicEarliest` per row: with a selected predecessor still at its OLD place, a selected
 * successor would be stopped by a row that is itself moving — "waiting on Excavate" while Excavate
 * moves earlier by the same days. Clearing the group's constraints together lets each sit at its
 * own logic. That is enough because every row in a group shifts by the SAME days: against a
 * selected predecessor its target keeps the gap it already had, so only what does NOT move with it
 * (an unselected predecessor, the data date, the project start) can stop it — and that this run
 * answers exactly. A calendar's own rounding is the remainder, and the ghost (the engine re-run on
 * the combined writes) shows that as it is.
 */
export function logicEarliestOfGroup(
  sheet: Sheet,
  rowIds: readonly string[],
  alsoWritten: readonly MoveWrite[] = [],
): Map<string, MoveLimit> {
  const out = new Map<string, MoveLimit>();
  if (rowIds.length === 0) return out;
  const constraintCol = findSystemColumn(sheet.columns, "constraint");
  const dateCol = findSystemColumn(sheet.columns, "constraintDate");
  const ids = new Set(rowIds);
  const written = new Map<string, MoveWrite[]>();
  for (const w of alsoWritten) written.set(w.rowId, [...(written.get(w.rowId) ?? []), w]);
  const free: Sheet = {
    ...sheet,
    rows: sheet.rows.map((r) => {
      const ws = written.get(r.id);
      const clear = ids.has(r.id) && !!constraintCol && !!dateCol;
      if (!ws && !clear) return r;
      const cells: Record<string, unknown> = { ...r.cells };
      for (const w of ws ?? []) cells[w.columnId] = w.value;
      if (clear) {
        cells[constraintCol!.id] = "";
        cells[dateCol!.id] = "";
      }
      return { ...r, cells: cells as typeof r.cells };
    }),
  };
  const result = scheduleSheet(free);
  if (!result) return out;
  for (const id of rowIds) {
    const task = result.tasks.get(id);
    if (task) out.set(id, limitOf(sheet, task));
  }
  return out;
}

/**
 * Where an ACTUAL date drag was stopped — the as-of date (an actual cannot be in the future), or
 * the row's other actual (a start after its finish, or a finish before its start).
 */
export interface ActualLimit {
  /** Which actual was stopped. */
  field: "start" | "finish";
  day: DayIndex;
  date: DateStr;
  cause: "dataDate" | "today" | "actualFinish" | "actualStart";
}

/** Which part of a bar a drag holds: the whole bar, or one edge. */
export type MoveEdge = "move" | "start" | "finish";

export type MoveProposal =
  | { kind: "noop"; reason: string; limit?: MoveLimit; actualLimit?: ActualLimit }
  /** A manual row: the user owns the dates, so the start is written directly. */
  | { kind: "manual"; rowId: string; columnId: string; date: string }
  /** An auto row: §4.5 — a constraint, committed at once and announced with Undo. */
  | {
      kind: "constraint";
      rowId: string;
      constraintColumnId: string;
      dateColumnId: string;
      date: string;
      /** Set when the drag asked for earlier than logic allows and was stopped at `limit.date`. */
      limit?: MoveLimit;
    }
  /**
   * A started or finished row: its ACTUAL dates move (ruled 2026-10-03). `start` /
   * `finish` are the new values, `null` where that actual is left alone.
   */
  | {
      kind: "actual";
      rowId: string;
      startColumnId: string;
      finishColumnId: string;
      start: DateStr | null;
      finish: DateStr | null;
      /** Set when the drag asked for more than an actual may go and was stopped at `actualLimit.date`. */
      actualLimit?: ActualLimit;
    };

/**
 * What dragging `rowId` by `days` would do. Pure — writes nothing.
 *
 * `earliest` is `logicEarliest`'s answer, when the caller has it. With it, an auto row dragged
 * earlier than its logic allows is STOPPED at the limit (and a drag that cannot move it at all is a
 * noop carrying the limit, so the caller can say why). Without it, the date is taken as asked —
 * which is only ever right for a drag later.
 */
export function proposeMove(
  sheet: Sheet,
  result: ScheduleResult,
  rowId: string,
  days: number,
  earliest?: MoveLimit | null,
  today: DateStr = todayLocal(),
): MoveProposal {
  if (days === 0) return { kind: "noop", reason: "It did not move." };

  const task = result.tasks.get(rowId);
  if (!task) return { kind: "noop", reason: "That row is not scheduled." };
  // A summary's dates are its children's (§4.8); moving one would have to move
  // the subtree, which is a different operation and not what a drag means here.
  if (task.role === "summary") {
    return { kind: "noop", reason: SUMMARY_REFUSAL };
  }
  if (task.role === "hammock") {
    return { kind: "noop", reason: HAMMOCK_MOVE_REFUSAL };
  }
  // ⚠ Before the manual/auto split: the engine lets actuals win over BOTH (a manual row's typed
  // start is ignored once it has an actual start), so either way the actual is what moves.
  if (task.status !== "notStarted") return proposeActualMove(sheet, result, rowId, days, "move", today)!;

  const schedulingCol = findSystemColumn(sheet.columns, "scheduling");
  const row = sheet.rows.find((r) => r.id === rowId);
  const manual =
    String(row?.cells[schedulingCol?.id ?? ""] ?? "") === "manual";

  if (manual) {
    // ⚠ The engine's own index, not a re-parse of its own output.
    const date = fromDayIndex(task.startDay + days);
    const startCol = findSystemColumn(sheet.columns, "start");
    if (!startCol) return { kind: "noop", reason: "This sheet has no Start column." };
    return { kind: "manual", rowId, columnId: startCol.id, date };
  }

  const constraintCol = findSystemColumn(sheet.columns, "constraint");
  const dateCol = findSystemColumn(sheet.columns, "constraintDate");
  if (!constraintCol || !dateCol) {
    return { kind: "noop", reason: "This sheet has no constraint columns." };
  }

  let target = task.startDay + days;
  let limit: MoveLimit | undefined;
  if (earliest && target < earliest.day) {
    target = earliest.day;
    limit = earliest;
    // Already as early as logic allows: nothing to write, and the caller says why.
    if (target === task.startDay) return { kind: "noop", reason: "It is already as early as its logic allows.", limit };
  }
  return {
    kind: "constraint",
    rowId,
    constraintColumnId: constraintCol.id,
    dateColumnId: dateCol.id,
    date: fromDayIndex(target),
    ...(limit ? { limit } : {}),
  };
}

/** The date actuals are stated as of: the data date, else today (the caller's — the engine never reads the clock). */
export function asOfFor(sheet: Sheet, today: DateStr): { date: DateStr; day: DayIndex; cause: "dataDate" | "today" } {
  const date = sheet.schedule.dataDate ?? today;
  return { date, day: toDayIndex(date), cause: sheet.schedule.dataDate ? "dataDate" : "today" };
}

/**
 * What dragging a STARTED or FINISHED row by `days` does to its actual dates — or `null` when the
 * drag is not an actual-date drag at all (an unstarted row, a summary, or the finish edge of a
 * started row, which still changes the duration). The rules are in this file's header.
 *
 * ⚠ The current actual days are read off the ENGINE's result, not re-parsed from the cells: for a
 * started or finished row the engine places `startDay` on the actual start and (finished)
 * `finishDay` on the actual finish, so the bar the user grabbed and the date moved are one thing.
 * A finished row with no actual start shows its logic start, and a move writes that, shifted.
 */
export function proposeActualMove(
  sheet: Sheet,
  result: ScheduleResult,
  rowId: string,
  days: number,
  edge: MoveEdge,
  today: DateStr = todayLocal(),
): MoveProposal | null {
  const task = result.tasks.get(rowId);
  if (!task || task.role === "summary" || task.role === "hammock" || task.status === "notStarted") return null;
  if (task.status === "inProgress" && edge === "finish") return null;
  if (days === 0) return { kind: "noop", reason: "It did not move." };

  const startCol = findSystemColumn(sheet.columns, "actualStart");
  const finishCol = findSystemColumn(sheet.columns, "actualFinish");
  if (!startCol || !finishCol) return { kind: "noop", reason: "This sheet has no actual date columns." };

  const asOf = asOfFor(sheet, today);
  const atAsOf = (field: ActualLimit["field"]): ActualLimit => ({ field, day: asOf.day, date: asOf.date, cause: asOf.cause });
  const out = (start: number | null, finish: number | null, actualLimit?: ActualLimit): MoveProposal => ({
    kind: "actual",
    rowId,
    startColumnId: startCol.id,
    finishColumnId: finishCol.id,
    start: start === null ? null : fromDayIndex(start as DayIndex),
    finish: finish === null ? null : fromDayIndex(finish as DayIndex),
    ...(actualLimit ? { actualLimit } : {}),
  });
  const stuck = (actualLimit: ActualLimit): MoveProposal => ({ kind: "noop", reason: "It is already as far as it can go.", actualLimit });

  const s: number = task.startDay;
  const f: number = task.finishDay;

  // ONE actual start, moved alone, never later than `upper`: a started row (move or start edge), or
  // a finished row's start edge — bounded by its own actual finish where that comes first.
  if (task.status === "inProgress" || edge === "start") {
    const upper: ActualLimit =
      task.status === "complete" && f < asOf.day
        ? { field: "start", day: task.finishDay, date: fromDayIndex(task.finishDay), cause: "actualFinish" }
        : atAsOf("start");
    const target = s + days;
    if (days > 0 && target > upper.day) {
      const stopped = Math.max(s, upper.day);
      return stopped === s ? stuck(upper) : out(stopped, null, upper);
    }
    return out(target, null);
  }

  // A finished row's finish edge: the actual finish alone, between its actual start and the as-of date.
  if (edge === "finish") {
    const target = f + days;
    if (days > 0 && target > asOf.day) {
      const stopped = Math.max(f, asOf.day);
      return stopped === f ? stuck(atAsOf("finish")) : out(null, stopped, atAsOf("finish"));
    }
    if (days < 0 && target < s) {
      const lim: ActualLimit = { field: "finish", day: task.startDay, date: fromDayIndex(task.startDay), cause: "actualStart" };
      const stopped = Math.min(f, s);
      return stopped === f ? stuck(lim) : out(null, stopped, lim);
    }
    return out(null, target);
  }

  // A finished row's move: both actuals by the same days — the FINISH meets the as-of date first.
  if (days > 0 && f + days > asOf.day) {
    const d = Math.max(0, asOf.day - f);
    return d === 0 ? stuck(atAsOf("finish")) : out(s + d, f + d, atAsOf("finish"));
  }
  return out(s + days, f + days);
}

/** Why a summary cannot be dragged — one wording for the refusal, the hover and the notice. */
export const SUMMARY_REFUSAL = "A summary's dates come from its children — drag one of them instead.";
export const HAMMOCK_MOVE_REFUSAL = "A hammock's dates come from its endpoints — move its start or finish row instead.";

/** A cell write, as `setCells` takes it. */
export interface MoveWrite {
  rowId: string;
  columnId: string;
  value: string;
}

/**
 * The cells a proposal writes. Empty for a noop.
 *
 * ⚠ Read ONCE for the constraint type, so the notice and the write come from the same read.
 */
export function moveWrites(proposal: MoveProposal, constraint = dragConstraint()): MoveWrite[] {
  if (proposal.kind === "noop") return [];
  if (proposal.kind === "manual") {
    return [{ rowId: proposal.rowId, columnId: proposal.columnId, value: proposal.date }];
  }
  if (proposal.kind === "actual") {
    // ⚠ Both actuals of a finished row in ONE batch — one undo step (§2.2).
    const out: MoveWrite[] = [];
    if (proposal.start !== null) out.push({ rowId: proposal.rowId, columnId: proposal.startColumnId, value: proposal.start });
    if (proposal.finish !== null) out.push({ rowId: proposal.rowId, columnId: proposal.finishColumnId, value: proposal.finish });
    return out;
  }
  return [
    { rowId: proposal.rowId, columnId: proposal.constraintColumnId, value: constraint },
    { rowId: proposal.rowId, columnId: proposal.dateColumnId, value: proposal.date },
  ];
}

/**
 * "Can't start before 12 Jan — waiting on Excavate." — the move limit, in words.
 *
 * `nameOf` turns a row id into the name a person knows it by; `fmt` formats a date for display.
 */
export function limitText(limit: MoveLimit, nameOf: (rowId: string) => string, fmt: (d: DateStr) => string = (d) => d): string {
  const when = fmt(limit.date);
  if (limit.cause === "predecessor" && limit.byRowId) {
    return `Can't start before ${when} — waiting on ${nameOf(limit.byRowId) || "its predecessor"}.`;
  }
  if (limit.cause === "dataDate") {
    return `Can't start before ${when} — that is the data date, and unfinished work is not planned before it.`;
  }
  return `Can't start before ${when} — the project starts then.`;
}

/** "The actual finish can't be later than 20 Jan — that is the data date, …" — an actual-date limit, in words. */
export function actualLimitText(limit: ActualLimit, fmt: (d: DateStr) => string = (d) => d): string {
  const when = fmt(limit.date);
  const which = limit.field === "start" ? "The actual start" : "The actual finish";
  switch (limit.cause) {
    case "dataDate":
      return `${which} can't be later than ${when} — that is the data date, and an actual date can't be after it.`;
    case "today":
      return `${which} can't be later than ${when} — that is today, and an actual date can't be in the future.`;
    case "actualFinish":
      return `${which} can't be later than ${when} — that is its actual finish.`;
    case "actualStart":
      return `${which} can't be earlier than ${when} — that is its actual start.`;
  }
}

/**
 * What the notice says after a move — what was written, and the limit when one stopped it.
 */
export function moveNoticeText(
  proposal: MoveProposal,
  nameOf: (rowId: string) => string,
  fmt: (d: DateStr) => string = (d) => d,
  constraint = dragConstraint(),
): string {
  if (proposal.kind === "noop") {
    if (proposal.actualLimit) return actualLimitText(proposal.actualLimit, fmt);
    return proposal.limit ? limitText(proposal.limit, nameOf, fmt) : proposal.reason;
  }
  const name = nameOf(proposal.rowId) || "The row";
  if (proposal.kind === "manual") return `${name} now starts ${fmt(proposal.date)}.`;
  if (proposal.kind === "actual") {
    const said =
      proposal.start !== null && proposal.finish !== null
        ? `${name}: Actual start moved to ${fmt(proposal.start)}, actual finish to ${fmt(proposal.finish)}.`
        : proposal.start !== null
          ? `${name}: Actual start moved to ${fmt(proposal.start)}.`
          : `${name}: Actual finish moved to ${fmt(proposal.finish ?? "")}.`;
    return proposal.actualLimit ? `${actualLimitText(proposal.actualLimit, fmt)} ${said}` : said;
  }
  const said = `${name}: ${CONSTRAINT_LABEL[constraint]} ${fmt(proposal.date)} — what follows it moves with it.`;
  return proposal.limit ? `${limitText(proposal.limit, nameOf, fmt)} ${said}` : said;
}

export interface ApplyMoveDeps {
  /**
   * ⚠ Writes are handed over as a BATCH, and the caller must apply them in one
   * commit. §2.2's one-undo-step rule: an auto row acquires a constraint AND a
   * constraint date, and two separate writes made one drag take two undo
   * presses — the first of which leaves a row pinned by a constraint with no
   * date, a state nobody asked for and nothing shows.
   */
  setCells: (writes: MoveWrite[]) => void;
}

/**
 * Apply a proposal — at once, as one batch. Returns whether anything was written, so the caller
 * knows whether to offer Undo.
 */
export function applyMove(proposal: MoveProposal, deps: ApplyMoveDeps): boolean {
  const writes = moveWrites(proposal);
  if (writes.length === 0) return false;
  deps.setCells(writes);
  return true;
}

/** A row's name as the grid shows it — what every drag sentence calls a row. */
export function rowNameOf(sheet: Sheet): (rowId: string) => string {
  // The first column is the name column — the grid's own rule (`calendar`, the bar menu and the
  // look-ahead all read it the same way).
  const nameCol = sheet.columns[0];
  return (rowId) => {
    const v = sheet.rows.find((r) => r.id === rowId)?.cells[nameCol?.id ?? ""];
    return v === undefined || v === null ? "" : String(v);
  };
}
