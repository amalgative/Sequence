/**
 * A bar drag's PLAN and its live PREVIEW — ruled 2026-10-03.
 *
 * While a bar is dragged (moved, or either edge resized) the Gantt re-runs the schedule on the
 * sheet AS IT WOULD BE if the pointer were released now, and draws every row whose dates would
 * change as a ghost at its new place, the original faded. Release commits exactly those writes as
 * ONE undo step; Escape throws the plan away and nothing was ever written.
 *
 * Pure — the plan is a list of cell writes and a sentence, the preview a schedule result and the
 * set of rows it moved. `Gantt.tsx` only throttles it to frames and paints it.
 *
 * ⚠⚠ **The preview and the commit are the SAME writes.** A preview computed one way and a commit
 * another would show successors following a drag that, on release, did something else. So the
 * plan is built once per frame and the commit replays the final frame's plan — never a second
 * calculation of what the drag "meant".
 *
 * ⚠ Measured 2026-10-03 (`scheduleSheet`, this machine): ~9 ms at 500 rows, ~20 ms at 2,000,
 * ~90 ms at 10,000. That is why the Gantt re-plans only when the WRITES change (a drag snaps to
 * whole days, so most pointer moves change nothing) and never more than once a frame.
 */

import { findSystemColumn, type Sheet } from "../../model";
import { toDayIndex, type DateStr } from "../../model/dates";
import { parseDuration } from "../../model/duration";
import { hoursPerDayOf } from "../../model/scheduleSettings";
import type { ScheduleResult, TaskResult } from "../../engine/schedule/types";
import { rowCalendarResolver, scheduleSheet } from "../../engine/bridge";
import { compileCalendars } from "../../engine/calendar/calendar";
import {
  actualLimitText,
  limitText,
  moveNoticeText,
  moveWrites,
  proposeActualMove,
  proposeMove,
  type ActualLimit,
  type MoveLimit,
  type MoveProposal,
  type MoveWrite,
} from "../scheduleMove";
import { resizedDuration } from "./resize";
import { startSnapSentence, type SnapSay } from "../dragSnap";

export type BarDragZone = "move" | "resize-start" | "resize-finish";

export interface BarDrag {
  rowId: string;
  zone: BarDragZone;
  /** How far the pointer has gone, in day COLUMNS. Fractional — the plan rounds. */
  dxDays: number;
}

export interface DragPlan {
  /** What release writes, in ONE `setCells` batch. Empty when the drag would change nothing. */
  writes: MoveWrite[];
  /** What the notice says on release. */
  text: string;
  /** "refusal" when the drag was stopped short (the move limit) or refused. */
  tone: "info" | "refusal";
  /** Set when a move was stopped at the earliest date logic permits. */
  limit?: MoveLimit;
  /** Set when an ACTUAL date was stopped — at the as-of date, or at the row's other actual. */
  actualLimit?: ActualLimit;
  /** The limit in words — "Can't start before … — waiting on …" — drawn beside the bar mid-drag. */
  limitNote?: string;
  /** Several bars moved together (`./groupMove.ts`): each stopped row's limit, drawn beside ITS bar. */
  limitNotes?: Map<string, string>;
}

export interface PlanInput {
  sheet: Sheet;
  result: ScheduleResult;
  drag: BarDrag;
  /** `logicEarliest` for the dragged row — only a MOVE uses it. */
  earliest?: MoveLimit | null;
  nameOf: (rowId: string) => string;
  fmt?: (d: DateStr) => string;
  /**
   * Today, `YYYY-MM-DD`, local — the as-of date for actuals on a sheet with no data date. Defaults
   * to the clock; a test passes it.
   */
  today?: DateStr;
}

/**
 * A proposal as a plan — the writes, the sentence, and the limit (logic's, or an actual's) when
 * one stopped it. ⚠ The calendar's drag goes through here too (`planBarDrag`), so the two surfaces
 * cannot word or tone the same move differently.
 */
function planOf(proposal: MoveProposal, nameOf: (rowId: string) => string, fmt: (d: DateStr) => string): DragPlan {
  const writes = moveWrites(proposal);
  const limit = proposal.kind === "noop" || proposal.kind === "constraint" ? proposal.limit : undefined;
  const actualLimit = proposal.kind === "noop" || proposal.kind === "actual" ? proposal.actualLimit : undefined;
  return {
    writes,
    text: moveNoticeText(proposal, nameOf, fmt),
    tone: writes.length === 0 || limit || actualLimit ? "refusal" : "info",
    ...(limit ? { limit, limitNote: limitText(limit, nameOf, fmt) } : {}),
    ...(actualLimit ? { actualLimit, limitNote: actualLimitText(actualLimit, fmt) } : {}),
  };
}

/**
 * What releasing the drag here would do, or `null` when it is too small to mean anything (under
 * half a day column for a move, under the resize threshold for an edge).
 *
 * ⚠⚠ A STARTED or FINISHED row's drag moves its ACTUAL dates (`proposeActualMove`, ruled
 * 2026-10-03) — a move, either edge of a finished row, the start edge of a started row. Only the
 * finish edge of a started row, and every edge of an unstarted one, still changes the duration.
 */
export function planBarDrag(input: PlanInput): DragPlan | null {
  const { sheet, result, drag, nameOf } = input;
  const fmt = input.fmt ?? ((d: DateStr) => d);
  if (drag.zone === "move") {
    const days = Math.round(drag.dxDays);
    if (days === 0) return null;
    return planOf(proposeMove(sheet, result, drag.rowId, days, input.earliest, input.today), nameOf, fmt);
  }

  const edge = drag.zone === "resize-finish" ? "finish" : "start";
  const days = Math.round(drag.dxDays);
  const actual = proposeActualMove(sheet, result, drag.rowId, days, edge, input.today);
  if (actual) return days === 0 ? null : planOf(actual, nameOf, fmt);

  const task = result.tasks.get(drag.rowId);
  const durCol = findSystemColumn(sheet.columns, "duration");
  if (!task || !durCol) return null;

  if (edge === "start" && !(task.startAt && task.finishAt && days === 0)) {
    const clampedDays = Math.min(days, task.finishDay - task.startDay);
    if (clampedDays === 0) return null;
    const move = proposeMove(
      sheet,
      result,
      drag.rowId,
      clampedDays,
      clampedDays < 0 ? input.earliest : null,
      input.today,
    );
    if (move.kind !== "manual" && move.kind !== "constraint") return planOf(move, nameOf, fmt);

    const row = sheet.rows.find((x) => String(x.id) === drag.rowId);
    const durCell = row?.cells[durCol.id];
    const hoursPerDay = hoursPerDayOf(sheet.schedule);
    let parsed = { days: 1, elapsed: false };
    if (typeof durCell === "number") {
      parsed = parseDuration(durCell, hoursPerDay);
    } else {
      const trimmed = String(durCell ?? "").trim();
      if (trimmed) {
        try {
          parsed = parseDuration(trimmed, hoursPerDay);
        } catch {
          parsed = { days: 1, elapsed: false };
        }
      }
    }

    const targetStartDay = toDayIndex(move.date);
    let nextDur: string;
    if (parsed.elapsed) {
      const nextDays = Math.max(1, task.finishDay - targetStartDay + 1);
      nextDur = `${nextDays}ed`;
    } else if (row) {
      const resolver = rowCalendarResolver(sheet);
      const calId = task.explanation.calendar.id || resolver.idOf(row);
      const def = resolver.defs.find((d) => d.id === calId) ?? resolver.defs[0]!;
      const cal = compileCalendars(
        [def],
        Math.min(targetStartDay, task.finishDay) - 7,
        Math.max(targetStartDay, task.finishDay) + 7,
      ).get(def.id)!;
      let effectiveStart = targetStartDay;
      while (!cal.isWorking(effectiveStart) && effectiveStart < task.finishDay) effectiveStart++;
      if (move.kind === "constraint" && effectiveStart === task.startDay) return null;
      const workingDays = Math.max(1, cal.countWorkingDays(effectiveStart, task.finishDay));
      nextDur = `${workingDays}d`;
    } else {
      return null;
    }

    const startWrites: MoveWrite[] =
      move.kind === "constraint" && input.earliest && targetStartDay === input.earliest.day && !move.limit && row?.cells[move.constraintColumnId]
        ? [
            { rowId: drag.rowId, columnId: move.constraintColumnId, value: "" },
            { rowId: drag.rowId, columnId: move.dateColumnId, value: "" },
          ]
        : moveWrites(move);

    const writes: MoveWrite[] = [
      ...startWrites,
      { rowId: drag.rowId, columnId: durCol.id, value: nextDur },
    ];
    const name = nameOf(drag.rowId) || "The row";
    const said = `${name}: start ${fmt(move.date)}, duration ${nextDur}.`;
    const limit = move.kind === "constraint" ? move.limit : undefined;
    return {
      writes,
      text: limit ? `${limitText(limit, nameOf, fmt)} ${said}` : said,
      tone: limit ? "refusal" : "info",
      ...(limit ? { limit, limitNote: limitText(limit, nameOf, fmt) } : {}),
    };
  }

  /**
   * ⚠⚠ The duration arithmetic is `resize.ts`'s — it once read whole days off the bar and turned
   * every `4h` into `1d` on any drag. ⚠ `hourPrecision` from the row's OWN moments: hour precision
   * only takes effect where the calendar supports it, and `startAt` is present exactly then.
   */
  const next = resizedDuration({
    cell: sheet.rows.find((x) => String(x.id) === drag.rowId)?.cells[durCol.id],
    dxDays: drag.dxDays,
    hoursPerDay: hoursPerDayOf(sheet.schedule),
    edge,
    hourPrecision: !!(task.startAt && task.finishAt),
  });
  if (next === null) return null;
  return {
    writes: [{ rowId: drag.rowId, columnId: durCol.id, value: next }],
    text: `${nameOf(drag.rowId) || "The row"}: duration ${next}.`,
    tone: "info",
  };
}

/** The sheet with `writes` applied — what the schedule is re-run on for the preview. */
export function withWrites(sheet: Sheet, writes: readonly MoveWrite[]): Sheet {
  if (writes.length === 0) return sheet;
  const byRow = new Map<string, MoveWrite[]>();
  for (const w of writes) byRow.set(w.rowId, [...(byRow.get(w.rowId) ?? []), w]);
  return {
    ...sheet,
    rows: sheet.rows.map((r) => {
      const ws = byRow.get(r.id);
      if (!ws) return r;
      const cells = { ...r.cells };
      for (const w of ws) cells[w.columnId as keyof typeof cells] = w.value as never;
      return { ...r, cells };
    }),
  };
}

const sameMoment = (a: TaskResult["startAt"], b: TaskResult["startAt"]) =>
  a === b || (!!a && !!b && a.day === b.day && a.minute === b.minute);

/**
 * The rows whose drawn span differs between two schedules, with their NEW result — the ghosts.
 *
 * ⚠ Start AND finish, and the sub-day moments where they exist: a resize moves only a finish, and
 * at hour precision two results can share a day and differ by an afternoon.
 */
export function changedTasks(before: ScheduleResult, after: ScheduleResult): Map<string, TaskResult> {
  const out = new Map<string, TaskResult>();
  for (const [id, a] of after.tasks) {
    const b = before.tasks.get(id);
    if (
      !b ||
      a.startDay !== b.startDay ||
      a.finishDay !== b.finishDay ||
      !sameMoment(a.startAt, b.startAt) ||
      !sameMoment(a.finishAt, b.finishAt)
    ) {
      out.set(id, a);
    }
  }
  return out;
}

export interface DragPreview {
  plan: DragPlan;
  /** Rows that would move, with where they would land. Empty when the plan writes nothing. */
  ghosts: Map<string, TaskResult>;
}

/**
 * The plan plus its ghosts — one engine run, on the sheet as release would leave it.
 *
 * With `say`, a ONE-row move whose new start landed later than the date written — because that
 * date is a day off on the row's own calendar (its Calendar cell, the person driving it, or the
 * project's) — has the reason appended to its sentence (`../dragSnap.ts`, 0.6.6). The Gantt and the
 * Calendar both pass it, so a snap is said in the same words on either.
 */
export function previewDrag(sheet: Sheet, result: ScheduleResult, plan: DragPlan, say?: SnapSay): DragPreview {
  if (plan.writes.length === 0) return { plan, ghosts: new Map() };
  const written = withWrites(sheet, plan.writes);
  const after = scheduleSheet(written);
  if (!after) return { plan, ghosts: new Map() };
  const snapped = say ? snapOf(written, after, plan, say) : null;
  return { plan: snapped ? { ...plan, text: `${plan.text} ${snapped}` } : plan, ghosts: changedTasks(result, after) };
}

/**
 * The start a one-row plan asks for — its constraint date, or a manual row's start — and the snap
 * sentence when the row landed later because that day is not worked. `null` for anything else
 * (several rows, an actual-date move, a duration).
 */
function snapOf(sheet: Sheet, after: ScheduleResult, plan: DragPlan, say: SnapSay): string | null {
  const rows = new Set(plan.writes.map((w) => w.rowId));
  if (rows.size !== 1) return null;
  const dateCols = new Set(
    [findSystemColumn(sheet.columns, "constraintDate")?.id, findSystemColumn(sheet.columns, "start")?.id].filter(Boolean) as string[],
  );
  const asked = plan.writes.find((w) => dateCols.has(w.columnId));
  if (!asked || !/^\d{4}-\d{2}-\d{2}$/.test(asked.value)) return null;
  return startSnapSentence(sheet, after, asked.rowId, asked.value, say);
}

export interface CommitDeps {
  getSheet: () => Sheet;
  /** ONE batch — one commit, one undo step (§2.2). */
  setCells: (writes: MoveWrite[]) => void;
  show: (text: string, opts: { tone: "info" | "refusal"; undoAfter: object | null }) => void;
}

/**
 * Release: write the plan in ONE batch, then say what happened — with Undo when something was
 * written. Returns whether the sheet changed.
 *
 * ⛔ No confirmation, by ruling (2026-10-03). The notice is the safeguard: it names the
 * constraint written and carries the way back. `dragPreview.test.ts` fails if a confirm is called.
 *
 * ⚠ "Changed" is measured, not assumed: `setCells` leaves a LOCKED row alone and returns the same
 * sheet, and announcing a constraint that was never written — with an Undo that would reverse
 * somebody's previous edit — would be two lies at once.
 */
export function commitDragPlan(plan: DragPlan, deps: CommitDeps): boolean {
  const before = deps.getSheet();
  if (plan.writes.length) deps.setCells(plan.writes);
  const after = deps.getSheet();
  const wrote = after !== before;
  if (plan.writes.length && !wrote) {
    const locked = new Set<string>((before.lockedRows ?? []) as string[]);
    const text = plan.writes.some((w) => locked.has(w.rowId))
      ? "Nothing was changed — that row is locked. Unlock it (Edit ▸ Unlock row) to move it."
      : "Nothing was changed.";
    deps.show(text, { tone: "refusal", undoAfter: null });
    return false;
  }
  deps.show(plan.text, { tone: plan.tone, undoAfter: wrote ? after : null });
  return wrote;
}

/** A key for "the same writes" — the Gantt re-runs the engine only when this changes. */
export function writesKey(writes: readonly MoveWrite[]): string {
  return writes.map((w) => `${w.rowId}\u0001${w.columnId}\u0001${w.value}`).join("\u0002");
}
