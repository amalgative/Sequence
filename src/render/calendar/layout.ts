/**
 * Calendar layout — `spec.md` §6.4, ROADMAP 3.7.
 *
 * "Month, week and agenda. Tasks render as spans, milestones as points."
 *
 * Pure: a date range and the scheduled rows in, a grid of weeks with every span
 * packed into lanes out. No React and no DOM, so the packing — the part that
 * goes subtly wrong and is invisible until two bars overlap on the 14th — is
 * testable directly.
 *
 * **Why DOM and not canvas here**, against `plan.md` A7's canvas Gantt: A7's
 * reasoning is thousands of bars, media and underlays. A month has thirty-odd
 * cells and a handful of spans per week. The Gantt earns canvas; a calendar
 * would pay canvas's costs — no text selection, no accessibility — for nothing.
 */

import {
  dayOfWeek,
  fromDayIndex,
  toDayIndex,
  type DateStr,
  type DayIndex,
} from "../../model/dates";
import { startOfWeek, type WeekStart } from "../../model/displayFormat";
import type { ScheduleResult } from "../../engine/schedule/types";
import type { CalendarDef } from "../../engine/calendar/calendar";

export type CalendarMode = "month" | "week" | "agenda";

export interface CalendarSegment {
  rowId: string;
  /** Column 0–6 within the week, from its first day. Inclusive. */
  fromCol: number;
  toCol: number;
  /** Which stacked row inside the week this sits on. */
  lane: number;
  /** The span carries on past this week's edge — draw a continuation, not an end. */
  continuesLeft: boolean;
  continuesRight: boolean;
  /** §6.4: "milestones as points". A zero-duration row is a point, not a span. */
  milestone: boolean;
  critical: boolean;
}

export interface CalendarWeek {
  /** The seven days, from the person's first day of the week. */
  days: DayIndex[];
  segments: CalendarSegment[];
  /** How many lanes this week needs — the row height follows it. */
  laneCount: number;
}

export interface CalendarGrid {
  mode: CalendarMode;
  /** The month or week this grid is *about*, even where it spills into others. */
  anchor: DateStr;
  from: DayIndex;
  to: DayIndex;
  weeks: CalendarWeek[];
}

/**
 * The first day of the week containing `day`.
 *
 * ⚠⚠ **This module had its OWN copy, hard-coded to ISO Monday**, while the
 * Gantt's timescale used `model/displayFormat.startOfWeek` — two answers to one
 * question, and Settings ▸ Grid ▸ Dates and units ▸ "First day of the week"
 * reached only one of them. Re-exported rather than restated, so the Gantt
 * header and the calendar's week rows cannot disagree about where a week begins.
 */
import { shortWeekdays } from "../../i18n/format";
export { startOfWeek };

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/**
 * The column headings, in column order.
 *
 * ⚠ Derived from the SAME helper the rows use. A heading list kept separately
 * (this view had a fixed `Mon…Sun` array) would label Sunday's column "Mon" the
 * day the rows moved and the headings did not.
 */
export function weekdayHeadings(weekStart: WeekStart = "monday", bcp47 = "en-US"): string[] {
  const first = dayOfWeek(startOfWeek(toDayIndex("2026-01-07"), weekStart));
  const names = bcp47.startsWith("en") ? WEEKDAY_NAMES : shortWeekdays(bcp47);
  return Array.from({ length: 7 }, (_, i) => names[(first + i) % 7]!);
}

/**
 * The full grid range for a mode.
 *
 * A month view shows whole weeks, so it spills into the previous and next month
 * — those cells are real days and get real spans, they are just dimmed. A
 * calendar that clipped them would hide the fortnight straddling a month end,
 * which is exactly where the interesting work sits.
 */
export function gridRange(
  anchor: DateStr,
  mode: CalendarMode,
  weekStart: WeekStart = "monday",
  range?: { from: DayIndex; to: DayIndex } | null,
): { from: DayIndex; to: DayIndex } {
  /*
   * §5.5's look-ahead window (decided 2026-10-03: the Calendar opens at the window's span): whole
   * weeks from the one holding its first day to the one holding its last, so a 3-week window
   * starting mid-week shows four rows rather than chopping its first and last weeks. The days
   * outside the window are real and drawn dimmed, as a month view dims its neighbours.
   */
  if (range) return { from: startOfWeek(range.from, weekStart), to: startOfWeek(range.to, weekStart) + 6 };
  const day = toDayIndex(anchor);
  if (mode === "week") {
    const from = startOfWeek(day, weekStart);
    return { from, to: from + 6 };
  }
  // Agenda runs from the anchor forward, not from the start of its week: it is
  // a list of what happens NEXT, and opening it on last Monday would bury today
  // under days already gone.
  if (mode === "agenda") return { from: day, to: day + 27 };
  const d = new Date(fromDayIndex(day) + "T00:00:00Z");
  const first = toDayIndex(
    `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`,
  );
  const lastOfMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  const last = toDayIndex(lastOfMonth.toISOString().slice(0, 10));
  return { from: startOfWeek(first, weekStart), to: startOfWeek(last, weekStart) + 6 };
}

export interface CalendarInput {
  anchor: DateStr;
  mode: CalendarMode;
  result: ScheduleResult;
  /** Rows to show, in the order they should be packed. Summaries usually excluded. */
  rowIds: string[];
  /**
   * Settings ▸ Grid ▸ Dates and units ▸ "First day of the week". ⚠ Defaults to
   * Monday, which is what this module drew before the setting reached it.
   */
  weekStart?: WeekStart;
  /** §5.5 — an explicit span (the look-ahead's window), overriding the mode's own range. */
  range?: { from: DayIndex; to: DayIndex } | null;
}

/**
 * Pack the spans into weeks.
 *
 * Lane assignment is greedy over rows sorted by start then by longest first:
 * the long span takes the top lane and the short ones fill in beneath, which is
 * how every calendar a person has used behaves. Packing shortest-first looks
 * tidier on one week and makes a multi-week span jump lanes between rows, which
 * reads as two different tasks.
 *
 * ⚠ **A row keeps ONE lane across the whole grid** where it can. A span that
 * changes height as it crosses a week boundary is the single ugliest thing a
 * calendar can do, and the reader stops trusting that it is the same bar.
 */
export function calendarGrid(input: CalendarInput): CalendarGrid {
  const { from, to } = gridRange(input.anchor, input.mode, input.weekStart, input.range);

  const spans = input.rowIds
    .map((id) => {
      const t = input.result.tasks.get(id);
      if (!t) return null;
      // ⚠ The engine's own indices, not a re-parse of its own output.
      const s = t.startDay;
      const f = t.finishDay;
      if (f < from || s > to) return null;
      return { id, s, f, milestone: t.role === "milestone", critical: t.critical };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    // Earliest first, then longest first — see the note above.
    .sort((a, b) => a.s - b.s || b.f - b.s - (a.f - a.s));

  // One lane per row for the whole grid, so a span never changes height.
  const laneOf = new Map<string, number>();
  const laneEnds: number[] = [];
  for (const sp of spans) {
    let lane = laneEnds.findIndex((end) => end < sp.s);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(sp.f);
    } else {
      laneEnds[lane] = sp.f;
    }
    laneOf.set(sp.id, lane);
  }

  const weeks: CalendarWeek[] = [];
  for (let weekStart = from; weekStart <= to; weekStart += 7) {
    const days: DayIndex[] = [];
    for (let i = 0; i < 7; i++) days.push(weekStart + i);
    const weekEnd = weekStart + 6;

    const segments: CalendarSegment[] = [];
    for (const sp of spans) {
      if (sp.f < weekStart || sp.s > weekEnd) continue;
      const segFrom = Math.max(sp.s, weekStart);
      const segTo = Math.min(sp.f, weekEnd);
      segments.push({
        rowId: sp.id,
        fromCol: segFrom - weekStart,
        toCol: segTo - weekStart,
        lane: laneOf.get(sp.id) ?? 0,
        continuesLeft: sp.s < weekStart,
        continuesRight: sp.f > weekEnd,
        milestone: sp.milestone,
        critical: sp.critical,
      });
    }
    weeks.push({
      days,
      segments,
      laneCount: segments.reduce((n, s) => Math.max(n, s.lane + 1), 0),
    });
  }

  return { mode: input.mode, anchor: input.anchor, from, to, weeks };
}

/**
 * One entry in the agenda — §6.4's third mode.
 *
 * A chronological list of what starts and what finishes, which is the mode a
 * site team reads on a phone. Derived from the same spans the grid uses, so it
 * cannot disagree with the month view about what is happening on the 14th.
 */
export interface AgendaEntry {
  day: DayIndex;
  starting: { rowId: string; milestone: boolean; critical: boolean }[];
  finishing: { rowId: string; milestone: boolean; critical: boolean }[];
}

export function agenda(input: CalendarInput): AgendaEntry[] {
  const grid = calendarGrid({ ...input, mode: "agenda" });
  const byDay = new Map<DayIndex, AgendaEntry>();
  const at = (day: DayIndex) => {
    if (!byDay.has(day)) byDay.set(day, { day, starting: [], finishing: [] });
    return byDay.get(day)!;
  };

  for (const week of grid.weeks) {
    for (const seg of week.segments) {
      const meta = { rowId: seg.rowId, milestone: seg.milestone, critical: seg.critical };
      // `continuesLeft/Right` is exactly "this is not where it really begins /
      // ends", so the agenda gets its events for free rather than re-deriving
      // dates and risking a different answer from the grid.
      if (!seg.continuesLeft) at(week.days[seg.fromCol]).starting.push(meta);
      if (!seg.continuesRight && !seg.milestone) at(week.days[seg.toCol]).finishing.push(meta);
    }
  }
  return [...byDay.values()]
    .filter((e) => e.starting.length > 0 || e.finishing.length > 0)
    .sort((a, b) => a.day - b.day);
}

/** Step a month or a week at a time, for the view's back/forward controls. */
export function shiftAnchor(anchor: DateStr, mode: CalendarMode, by: number): DateStr {
  if (mode === "week") return fromDayIndex(toDayIndex(anchor) + by * 7);
  // Agenda steps by its own window rather than by a month, so "next" means the
  // next four weeks of work and not a calendar boundary.
  if (mode === "agenda") return fromDayIndex(toDayIndex(anchor) + by * 28);
  const d = new Date(fromDayIndex(toDayIndex(anchor)) + "T00:00:00Z");
  // Clamp to the 1st before shifting: stepping from the 31st would otherwise
  // skip February entirely, which every naive month-stepper does once.
  const shifted = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + by, 1));
  return shifted.toISOString().slice(0, 10);
}

/** Index a project calendar's exceptions by ISO date (last entry wins for duplicate dates). */
export function calendarExceptionMap(
  def: CalendarDef | null | undefined,
): Map<string, { working: boolean; note?: string }> {
  const map = new Map<string, { working: boolean; note?: string }>();
  if (!def?.exceptions) return map;
  for (const ex of def.exceptions) {
    map.set(ex.date, { working: ex.working, ...(ex.note !== undefined ? { note: ex.note } : {}) });
  }
  return map;
}
