/**
 * Recurring tasks (0.6.5) — one row that repeats, expanded into occurrences that are each a real row.
 *
 * ## The shape, and why
 *
 * A recurring task is a **summary row whose children are its occurrences** — the shape the established
 * schedulers use, and the one this product already understands: the summary's dates roll up from its
 * occurrences (§4.8), and each occurrence is an ordinary task with its own duration, links, progress,
 * comments and Notes. Nothing in the engine knows a row repeats.
 *
 * Each occurrence is held on its date by a **Start No Earlier Than** constraint on that date. Soft, so a
 * predecessor can still push it later; the engine then treats it like any other task. That is what lets
 * a weekly site meeting be linked, progressed and slipped one occurrence at a time.
 *
 * ⚠⚠ **The pattern lives on the SHEET, keyed by the summary's row id** (`Sheet.recurrences`), for
 * `barOverrides`' reason: the Rust writer splits `Row` into real sqlite columns and a pattern is none of
 * them. It also lists which children are GENERATED occurrences — a row someone indents under the summary
 * is a child, not an occurrence, and editing the pattern leaves it alone.
 *
 * ## Non-working days — the automation rule, not a second one
 *
 * ⚠ The same rule as a recurring automation's working-days-only trigger (`engine/automation.ts`'s
 * `recurringOccurrences`): a **daily** pattern SKIPS a non-working day ("every working day"); a
 * **weekly or monthly** one MOVES to the next working day — "the inspection on the 1st" on a Sunday
 * wants Monday, not nothing. A moved occurrence that lands on or before the previous one is dropped,
 * so a series never holds two occurrences on one day. The calendar is the summary row's own if it
 * names one, else the project's.
 *
 * ## Editing a pattern
 *
 * ⚠ Occurrences that have **started or finished** (an actual date, or any % complete) stay exactly as
 * they are and count toward an end-by-count total. The not-started ones are re-dated from the new
 * pattern, in order, AFTER the last started one — keeping their row, links, comments and notes; any
 * left over are removed and any extra dates get new rows. One commit, so one undo step.
 *
 * ⚠ `model` imports nothing above it: the working-day test is passed IN (`WorkingDay`), so the store,
 * the importer and the tests all expand the same way without reaching the engine.
 */

import { z } from "zod";
import { RECURRENCES } from "./automation";
import { fromDayIndex, toDayIndex, dayOfWeek, type DayIndex } from "./dates";
import { parseDuration, formatDuration, isMilestone } from "./duration";
import { newId, type ColumnId, type RowId } from "./ids";
import { findSystemColumn, type Column } from "./column";
import { childrenIndex, descendantsOf, type Row } from "./row";
import { orderAfter, orderAtEnd } from "./rowOrder";
import { orderBetween } from "./order";
import { percentToEngine } from "./percentScale";
import { MONDAY_TO_FRIDAY, worksOn } from "./resourceCalendar";
import type { Sheet } from "./sheet";

const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date like 2026-11-02");

/** The most occurrences one recurring task may hold — a working-day series for about two years. */
export const MAX_OCCURRENCES = 500;

/** How far a pattern is scanned for dates, in days — twenty years. */
const SCAN_DAYS = 366 * 20;

/** How far a weekly or monthly occurrence on a non-working day looks for the next working day. */
const MOVE_LIMIT_DAYS = 366;

export const MONTH_BY = ["day", "weekday"] as const;
export const END_BY = ["count", "date"] as const;
/** The nth weekday of a month: first … fourth, or −1 for the last. */
export const NTHS = [1, 2, 3, 4, -1] as const;
/** `NTHS` in words, index for index — what the actions and the dialog say. */
export const NTH_NAMES = ["first", "second", "third", "fourth", "last"] as const;

/**
 * How a task repeats. ⚠ `every` is the automation trigger's own vocabulary (`RECURRENCES`), so a
 * recurring task and a recurring rule say "week" the same way.
 */
export const RecurrencePatternSchema = z
  .object({
    every: z.enum(RECURRENCES),
    /** Every 1st, 2nd, 3rd… day, week or month. */
    interval: z.number().int().min(1).max(52).default(1),
    /** For `week`: the days it falls on, 0 Sunday … 6 Saturday. */
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).default([1]),
    /** For `month`: on a day of the month, or on the nth weekday. */
    monthBy: z.enum(MONTH_BY).default("day"),
    /** For `month` by day: 1–31; a shorter month uses its last day. */
    dayOfMonth: z.number().int().min(1).max(31).default(1),
    /** For `month` by weekday: first … fourth, or −1 for the last. */
    nth: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(-1)]).default(1),
    /** For `month` by weekday: 0 Sunday … 6 Saturday. */
    weekday: z.number().int().min(0).max(6).default(1),
    /** The first day the pattern may fall on. */
    start: IsoDateSchema,
    endBy: z.enum(END_BY).default("count"),
    /** For `count`: how many occurrences in all, started ones included. */
    count: z.number().int().min(1).max(MAX_OCCURRENCES).default(10),
    /** For `date`: the last day an occurrence may fall on. */
    until: IsoDateSchema.nullable().default(null),
    /** Each occurrence's duration, as a Duration cell holds it — `1d`, `2h`, `0d` for a milestone. */
    duration: z.string().min(1).default("1d"),
  })
  .strict();

export type RecurrencePattern = z.infer<typeof RecurrencePatternSchema>;
export type RecurrencePatternInput = z.input<typeof RecurrencePatternSchema>;

/** A pattern as stored: the pattern and the rows it generated, in date order. */
export const RecurrenceSchema = RecurrencePatternSchema.extend({
  occurrences: z.array(z.string().min(1)).default([]),
}).strict();

export type Recurrence = z.infer<typeof RecurrenceSchema>;

/** Is this day a working day? ISO date in. */
export type WorkingDay = (date: string) => boolean;

export const EVERY_DAY: WorkingDay = () => true;

const WEEKDAY_WORDS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const NTH_WORDS: Readonly<Record<number, string>> = { 1: "first", 2: "second", 3: "third", 4: "fourth", [-1]: "last" };

function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

function dayIndexOf(year: number, month1: number, day: number): DayIndex {
  return toDayIndex(`${String(year).padStart(4, "0")}-${String(month1).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
}

/** The pattern's target day in one month, before any move for a non-working day. */
function monthTarget(p: RecurrencePattern, year: number, month1: number): DayIndex {
  const last = daysInMonth(year, month1);
  if (p.monthBy === "day") return dayIndexOf(year, month1, Math.min(p.dayOfMonth, last));
  if (p.nth === -1) {
    const end = dayIndexOf(year, month1, last);
    return end - ((dayOfWeek(end) - p.weekday + 7) % 7);
  }
  const first = dayIndexOf(year, month1, 1);
  return first + ((p.weekday - dayOfWeek(first) + 7) % 7) + 7 * (p.nth - 1);
}

/**
 * Every date the pattern falls on, oldest first — after the non-working-day rule (the header).
 *
 * `limit` caps how many are produced; it defaults to the pattern's own count, or to
 * `MAX_OCCURRENCES + 1` for an end-by-date pattern so a caller can tell "too many" from "exactly the
 * maximum".
 */
export function occurrenceDates(p: RecurrencePattern, isWorking: WorkingDay = EVERY_DAY, limit?: number): string[] {
  const start = toDayIndex(p.start);
  const until = p.endBy === "date" && p.until ? toDayIndex(p.until) : Infinity;
  const want = limit ?? (p.endBy === "count" ? p.count : MAX_OCCURRENCES + 1);
  const horizon = start + SCAN_DAYS;
  const out: DayIndex[] = [];
  const working = (d: DayIndex) => isWorking(fromDayIndex(d));

  /** False once the series is over. */
  const take = (target: DayIndex): boolean => {
    if (target > until || target > horizon) return false;
    let d = target;
    if (!working(d)) {
      // ⚠ The automation rule: a daily pattern skips the day; a weekly or monthly one moves.
      if (p.every === "day") return true;
      let steps = 0;
      while (!working(d) && steps < MOVE_LIMIT_DAYS) {
        d++;
        steps++;
      }
      if (!working(d)) return true;
      if (d > until) return true;
    }
    // ⚠ A moved occurrence that lands on or before the last one is dropped — never two on one day.
    if (out.length > 0 && d <= out[out.length - 1]!) return true;
    out.push(d);
    return out.length < want;
  };

  if (want <= 0) return [];
  if (p.every === "day") {
    for (let d = start; take(d); d += p.interval);
  } else if (p.every === "week") {
    const days = [...new Set(p.weekdays)].sort((a, b) => a - b);
    const weekStart = start - dayOfWeek(start);
    outer: for (let w = 0; weekStart + 7 * w <= horizon; w += p.interval) {
      for (const wd of days) {
        const d = weekStart + 7 * w + wd;
        if (d < start) continue;
        if (!take(d)) break outer;
      }
    }
  } else {
    const [y0, m0] = p.start.split("-").map(Number) as [number, number];
    for (let k = 0; ; k += p.interval) {
      const year = y0 + Math.floor((m0 - 1 + k) / 12);
      const month1 = ((m0 - 1 + k) % 12) + 1;
      if (dayIndexOf(year, month1, 1) > horizon) break;
      const d = monthTarget(p, year, month1);
      if (d < start) continue;
      if (!take(d)) break;
    }
  }
  return out.map(fromDayIndex);
}

/**
 * What is wrong with a pattern, in words — or null. ⚠ The dialog and the actions refuse with the
 * same sentence, so a person and an agent are told the same thing.
 */
export function patternProblem(p: RecurrencePattern, isWorking: WorkingDay = EVERY_DAY): string | null {
  if (p.endBy === "date") {
    if (!p.until) return "Choose the date it ends by, or end it after a number of times.";
    if (p.until < p.start) return "It ends before it starts — choose an end date on or after the start.";
  }
  try {
    parseDuration(p.duration);
  } catch {
    return `Each occurrence's duration "${p.duration}" cannot be read — try 1d, 2h or 0d for a milestone.`;
  }
  const dates = occurrenceDates(p, isWorking);
  if (dates.length === 0) return "That pattern falls on no working day before it ends — move the end or the start.";
  if (dates.length > MAX_OCCURRENCES) {
    return `That makes more than ${MAX_OCCURRENCES} occurrences — end it sooner or repeat less often.`;
  }
  return null;
}

function andList(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
}

/** "1 day", "half a day", "a milestone". */
export function durationWords(duration: string): string {
  try {
    const d = parseDuration(duration);
    if (isMilestone(d)) return "a milestone";
    const unit = d.elapsed ? "calendar day" : "day";
    return `${d.days} ${unit}${d.days === 1 ? "" : "s"}`;
  } catch {
    return duration;
  }
}

/** The rhythm alone — "Weekly on Monday and Wednesday", "Every 2 months on the last Friday". */
export function rhythmWords(p: RecurrencePattern): string {
  if (p.every === "day") return p.interval === 1 ? "Every working day" : `Every ${ordinal(p.interval)} day`;
  if (p.every === "week") {
    const days = andList([...new Set(p.weekdays)].sort((a, b) => a - b).map((d) => WEEKDAY_WORDS[d]!));
    return p.interval === 1 ? `Weekly on ${days}` : `Every ${p.interval} weeks on ${days}`;
  }
  const on = p.monthBy === "day" ? `day ${p.dayOfMonth}` : `the ${NTH_WORDS[p.nth]} ${WEEKDAY_WORDS[p.weekday]}`;
  return p.interval === 1 ? `Monthly on ${on}` : `Every ${p.interval} months on ${on}`;
}

/**
 * The whole pattern as a sentence — "Weekly on Monday, from 2026-11-02, 10 times, 1 day each".
 * ⚠ Plain words for a person: the grid's tooltip, the dialog's preview and the actions' answers.
 */
export function describePattern(p: RecurrencePattern): string {
  const end = p.endBy === "count" ? `${p.count} time${p.count === 1 ? "" : "s"}` : `until ${p.until ?? "?"}`;
  const each = durationWords(p.duration);
  return `${rhythmWords(p)}, from ${p.start}, ${end}, ${each === "a milestone" ? "each a milestone" : `${each} each`}`;
}

// ---------------------------------------------------------------------------
// The sheet side
// ---------------------------------------------------------------------------

interface Cols {
  name: ColumnId | undefined;
  duration: ColumnId | undefined;
  constraint: ColumnId | undefined;
  constraintDate: ColumnId | undefined;
  actualStart: ColumnId | undefined;
  actualFinish: ColumnId | undefined;
  pct: ColumnId | undefined;
  calendar: ColumnId | undefined;
}

function colsOf(columns: Column[]): Cols {
  const c = (k: Parameters<typeof findSystemColumn>[1]) => findSystemColumn(columns, k)?.id;
  return {
    name: columns[0]?.id,
    duration: c("duration"),
    constraint: c("constraint"),
    constraintDate: c("constraintDate"),
    actualStart: c("actualStart"),
    actualFinish: c("actualFinish"),
    pct: c("percentCompleteDuration"),
    calendar: c("calendar"),
  };
}

const text = (row: Row, id: ColumnId | undefined): string | null => {
  if (!id) return null;
  const v = row.cells[id];
  return typeof v === "string" && v.length > 0 ? v : null;
};

export type OccurrenceStatus = "notStarted" | "started" | "finished";

/** Where an occurrence stands. ⚠ Any actual date or any % complete counts as started. */
export function occurrenceStatus(row: Row, columns: Column[]): OccurrenceStatus {
  return statusWith(row, colsOf(columns));
}

/** `occurrenceStatus` with the columns already looked up — a list reads them once, not once a row. */
function statusWith(row: Row, c: Cols): OccurrenceStatus {
  if (text(row, c.actualFinish)) return "finished";
  if (text(row, c.actualStart)) return "started";
  const pct = c.pct ? percentToEngine(row.cells[c.pct]) : undefined;
  if (pct !== undefined && pct >= 100) return "finished";
  if (pct !== undefined && pct > 0) return "started";
  return "notStarted";
}

export interface OccurrenceView {
  rowId: string;
  /** The day the pattern put it on — its Start No Earlier Than date, or its actual start. */
  date: string | null;
  name: string;
  status: OccurrenceStatus;
}

/**
 * A recurring task's occurrences that still exist under it, in sheet order. ⚠ A listed row that was
 * deleted, or moved out from under the summary, is not an occurrence any more and is left out.
 */
export function occurrencesOf(sheet: Pick<Sheet, "rows" | "columns" | "recurrences">, summaryId: string): OccurrenceView[] {
  // ⚠ `?? {}`: a sheet built in code without the key (an older fixture, a cast) reads as "nothing repeats".
  const rec = (sheet.recurrences ?? {})[summaryId];
  if (!rec) return [];
  const listed = new Set(rec.occurrences);
  const c = colsOf(sheet.columns);
  return sheet.rows
    .filter((r) => listed.has(String(r.id)) && String(r.parentId) === summaryId)
    .map((r) => ({
      rowId: String(r.id),
      date: text(r, c.constraintDate) ?? text(r, c.actualStart),
      name: text(r, c.name) ?? "",
      status: statusWith(r, c),
    }));
}

/**
 * Every recurring task's occurrence ROWS, by the task's row id (in `sheet.recurrences`' key order),
 * each list in sheet order — `occurrencesOf`' rule (listed, and still directly under the task) for
 * every series in ONE pass over the rows.
 *
 * ⚠ Why it exists (0.6.5 performance pass): asking `occurrencesOf` per series walked every row once
 * per series, and the screen Gantt asked on every frame. A task with every occurrence gone has an
 * empty list here rather than no entry.
 */
export function occurrenceRowsBySeries(sheet: Pick<Sheet, "rows" | "recurrences">): Map<string, Row[]> {
  const out = new Map<string, Row[]>();
  const listedBy = new Map<string, Set<string>>();
  for (const [summaryId, rec] of Object.entries(sheet.recurrences ?? {})) {
    listedBy.set(summaryId, new Set(rec.occurrences));
    out.set(summaryId, []);
  }
  if (listedBy.size === 0) return out;
  for (const r of sheet.rows) {
    const parent = String(r.parentId);
    if (listedBy.get(parent)?.has(String(r.id))) out.get(parent)!.push(r);
  }
  return out;
}

/**
 * Every row that is an occurrence of some recurring task — `occurrencesOf`' rule, so a listed row
 * that was deleted or moved out from under its summary is not one. Empty when nothing repeats.
 */
export function occurrenceRowIds(sheet: Pick<Sheet, "rows" | "columns" | "recurrences">): Set<string> {
  const out = new Set<string>();
  for (const rows of occurrenceRowsBySeries(sheet).values()) {
    for (const r of rows) out.add(String(r.id));
  }
  return out;
}

/**
 * Recurring tasks that still have at least one occurrence under them — what an export's report
 * counts, since a series with every occurrence deleted writes nothing that repeats.
 */
export function recurringTaskIds(sheet: Pick<Sheet, "rows" | "columns" | "recurrences">): string[] {
  return Object.keys(sheet.recurrences ?? {}).filter(
    (id) => sheet.rows.some((r) => String(r.id) === id) && occurrencesOf(sheet, id).length > 0,
  );
}

/**
 * The recurring task a row belongs to — itself if it is one, its parent if it is one of the
 * occurrences — or null.
 */
export function recurringTaskOf(sheet: Pick<Sheet, "rows" | "recurrences">, rowId: string | null | undefined): string | null {
  if (!rowId) return null;
  const all = sheet.recurrences ?? {};
  if (all[rowId]) return rowId;
  const row = sheet.rows.find((r) => String(r.id) === rowId);
  const parent = row?.parentId ? String(row.parentId) : null;
  if (parent && all[parent]?.occurrences.includes(rowId)) return parent;
  return null;
}

/**
 * `recurringTaskOf` for MANY rows of one sheet — the same answer, with the rows indexed once.
 *
 * ⚠ Why it exists (0.6.5 performance pass): the calendar export and Duplicate asked
 * `recurringTaskOf` once per row, and each ask scanned the rows for that one — quadratic, about
 * 130 ms of a 180 ms calendar export on a 6,700-row programme. ⚠ Same rule, line for line: the
 * first row with the id decides its parent, and an occurrence counts only while its task lists it.
 */
export function recurringTaskReader(sheet: Pick<Sheet, "rows" | "recurrences">): (rowId: string | null | undefined) => string | null {
  const all = sheet.recurrences ?? {};
  const parentOf = new Map<string, string | null>();
  for (const r of sheet.rows) {
    const id = String(r.id);
    if (!parentOf.has(id)) parentOf.set(id, r.parentId ? String(r.parentId) : null);
  }
  const listed = new Map<string, Set<string>>();
  const listOf = (summaryId: string): Set<string> => {
    let set = listed.get(summaryId);
    if (!set) listed.set(summaryId, (set = new Set(all[summaryId]!.occurrences)));
    return set;
  };
  return (rowId) => {
    if (!rowId) return null;
    if (all[rowId]) return rowId;
    const parent = parentOf.get(rowId) ?? null;
    if (parent && all[parent]?.occurrences && listOf(parent).has(rowId)) return parent;
    return null;
  };
}

/**
 * The working-day test a recurring task expands against — the calendar its row names, else the
 * project's. ⚠ Model-only (`worksOn`), the same reading the engine's calendar gives a day.
 */
export function recurrenceWorkingDay(sheet: Pick<Sheet, "rows" | "columns" | "schedule">, summaryId?: string | null): WorkingDay {
  const project = sheet.schedule.projectCalendar ?? MONDAY_TO_FRIDAY;
  let def = project;
  if (summaryId) {
    const calCol = findSystemColumn(sheet.columns, "calendar")?.id;
    const row = sheet.rows.find((r) => String(r.id) === summaryId);
    const named = row && calCol ? row.cells[calCol] : null;
    if (typeof named === "string" && named) {
      def = (sheet.schedule.calendars ?? []).find((c) => c.id === named) ?? project;
    }
  }
  return (date) => worksOn(def, date);
}

/** The canonical Duration cell for a pattern's duration — `formatDuration(parseDuration(…))`. */
function durationCell(duration: string): string {
  try {
    return formatDuration(parseDuration(duration));
  } catch {
    return duration;
  }
}

function occurrenceCells(c: Cols, name: string, date: string, p: RecurrencePattern, calendar: string | null): Row["cells"] {
  const cells: Row["cells"] = {};
  if (c.name) cells[c.name] = name;
  if (c.duration) cells[c.duration] = durationCell(p.duration);
  if (c.constraint) cells[c.constraint] = "startNoEarlierThan";
  if (c.constraintDate) cells[c.constraintDate] = date;
  if (calendar && c.calendar) cells[c.calendar] = calendar;
  return cells;
}

/** "Site meeting 3" — the name an occurrence is given, numbered within its series. */
export const occurrenceName = (taskName: string, n: number): string => `${taskName.trim() || "Occurrence"} ${n}`;

/** Did we name this row, rather than a person? Only those are renumbered when the pattern changes. */
function generatedName(name: string, taskName: string): boolean {
  const base = (taskName.trim() || "Occurrence").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${base} \\d+$`).test(name);
}

export interface RecurrenceIds {
  row: () => RowId;
}
const DEFAULT_IDS: RecurrenceIds = { row: () => newId("row") };

export interface CreatedRecurring {
  sheet: Sheet;
  summaryId: RowId;
  occurrences: { rowId: RowId; date: string }[];
}

/**
 * Insert a recurring task: the summary row and one row per occurrence, as ONE new sheet (one commit,
 * one undo step). Placed as a sibling after `after` and its subtree, else at the end.
 */
export function planCreateRecurring(
  sheet: Sheet,
  input: { name: string; pattern: RecurrencePattern; after?: string | null },
  ids: RecurrenceIds = DEFAULT_IDS,
): CreatedRecurring | { error: string } {
  const name = input.name.trim();
  if (!name) return { error: "Give the recurring task a name." };
  const p = input.pattern;
  const isWorking = recurrenceWorkingDay(sheet);
  const problem = patternProblem(p, isWorking);
  if (problem) return { error: problem };
  const dates = occurrenceDates(p, isWorking);

  const c = colsOf(sheet.columns);
  const anchor = input.after ? sheet.rows.find((r) => String(r.id) === input.after) : undefined;
  const summaryId = ids.row();
  const summary: Row = {
    id: summaryId,
    parentId: anchor ? anchor.parentId : null,
    order: anchor ? orderAfter(sheet.rows, anchor.id) : orderAtEnd(sheet.rows, null),
    cells: c.name ? { [c.name]: name } : {},
  };
  let prev: string | null = null;
  const occurrences: Row[] = dates.map((date, i) => {
    prev = orderBetween(prev, null);
    return { id: ids.row(), parentId: summaryId, order: prev, cells: occurrenceCells(c, occurrenceName(name, i + 1), date, p, null) };
  });

  const rows = [...sheet.rows];
  const at = anchor ? rows.indexOf(anchor) + 1 + descendantsOf(sheet.rows, anchor.id).length : rows.length;
  rows.splice(at, 0, summary, ...occurrences);
  return {
    sheet: {
      ...sheet,
      rows,
      recurrences: { ...(sheet.recurrences ?? {}), [summaryId]: { ...p, occurrences: occurrences.map((o) => String(o.id)) } },
    },
    summaryId,
    occurrences: occurrences.map((o, i) => ({ rowId: o.id, date: dates[i]! })),
  };
}

export interface RecurrenceEdit {
  sheet: Sheet;
  /** Started or finished — left exactly as they were. */
  kept: number;
  /** Not started — moved to a date of the new pattern, keeping their row. */
  redated: number;
  added: number;
  removed: number;
  /** The not-started occurrences' new dates, oldest first. */
  dates: string[];
}

/**
 * Change how a recurring task repeats — the header's rule: started and finished occurrences stay;
 * the not-started ones are re-dated from the new pattern after the last started one; leftovers are
 * removed and extra dates added. Returns the SAME sheet object when nothing would change.
 */
export function planEditRecurrence(
  sheet: Sheet,
  summaryId: string,
  pattern: RecurrencePattern,
  ids: RecurrenceIds = DEFAULT_IDS,
): RecurrenceEdit | { error: string } {
  const rec = (sheet.recurrences ?? {})[summaryId];
  const summary = sheet.rows.find((r) => String(r.id) === summaryId);
  if (!rec || !summary) return { error: "That row is not a recurring task." };
  const isWorking = recurrenceWorkingDay(sheet, summaryId);
  const problem = patternProblem(pattern, isWorking);
  if (problem) return { error: problem };

  const c = colsOf(sheet.columns);
  const kids = childrenIndex(sheet.rows);
  const current = occurrencesOf(sheet, summaryId);
  // ⚠ An occurrence with rows indented under it is a summary of its own now — kept, like a started one.
  const kept = current.filter((o) => o.status !== "notStarted" || (kids.get(o.rowId as RowId)?.length ?? 0) > 0);
  const keptIds = new Set(kept.map((o) => o.rowId));
  const open = current.filter((o) => !keptIds.has(o.rowId));
  const lastKept = kept.reduce<string | null>((m, o) => (o.date && (m === null || o.date > m) ? o.date : m), null);
  const keptDates = new Set(kept.map((o) => o.date));

  const room = pattern.endBy === "count" ? Math.max(0, pattern.count - kept.length) : MAX_OCCURRENCES + 1;
  const all = occurrenceDates(pattern, isWorking, pattern.endBy === "count" ? pattern.count + kept.length : undefined);
  const dates = all.filter((d) => (lastKept === null || d > lastKept) && !keptDates.has(d)).slice(0, room);
  if (kept.length + dates.length > MAX_OCCURRENCES) {
    return { error: `That makes more than ${MAX_OCCURRENCES} occurrences — end it sooner or repeat less often.` };
  }

  const taskName = text(summary, c.name) ?? "";
  const calendar = text(summary, c.calendar);
  const redatedIds = new Set(open.slice(0, dates.length).map((o) => o.rowId));
  const removedIds = new Set(open.slice(dates.length).map((o) => o.rowId));
  let changed = false;
  const rows: Row[] = [];
  let redated = 0;
  for (const row of sheet.rows) {
    const id = String(row.id);
    if (removedIds.has(id)) {
      changed = true;
      continue;
    }
    if (redatedIds.has(id)) {
      const k = open.findIndex((o) => o.rowId === id);
      const date = dates[k]!;
      const n = kept.length + k + 1;
      const name = text(row, c.name) ?? "";
      const cells = { ...row.cells, ...occurrenceCells(c, generatedName(name, taskName) ? occurrenceName(taskName, n) : name, date, pattern, calendar) };
      const same = Object.keys(cells).length === Object.keys(row.cells).length && Object.keys(cells).every((key) => cells[key] === row.cells[key]);
      if (!same) {
        changed = true;
        redated++;
        rows.push({ ...row, cells });
        continue;
      }
    }
    rows.push(row);
  }

  // Extra dates: new rows after the summary's subtree.
  const extra = dates.slice(open.length);
  const newRows: Row[] = [];
  if (extra.length > 0) {
    changed = true;
    let prev: string | null = null;
    for (const r of sheet.rows) if (String(r.parentId) === summaryId && !removedIds.has(String(r.id)) && (prev === null || r.order > prev)) prev = r.order;
    extra.forEach((date, i) => {
      prev = orderBetween(prev, null);
      const n = kept.length + open.length + i + 1;
      newRows.push({ id: ids.row(), parentId: summary.id, order: prev, cells: occurrenceCells(c, occurrenceName(taskName, n), date, pattern, calendar) });
    });
    const summaryAt = rows.indexOf(rows.find((r) => String(r.id) === summaryId)!);
    const at = summaryAt + 1 + descendantsOf(rows, summary.id).length;
    rows.splice(at, 0, ...newRows);
  }

  const occurrenceIds = [
    ...current.filter((o) => !removedIds.has(o.rowId)).map((o) => o.rowId),
    ...newRows.map((r) => String(r.id)),
  ];
  const nextRec: Recurrence = { ...pattern, occurrences: occurrenceIds };
  const patternChanged = !samePattern(rec, pattern) || rec.occurrences.join("\n") !== occurrenceIds.join("\n");
  if (!changed && !patternChanged) {
    return { sheet, kept: kept.length, redated: 0, added: 0, removed: 0, dates };
  }
  return {
    sheet: { ...sheet, rows, recurrences: { ...sheet.recurrences, [summaryId]: nextRec } },
    kept: kept.length,
    redated,
    added: newRows.length,
    removed: removedIds.size,
    dates,
  };
}

/** The same pattern, field by field — key order is not a difference. */
export function samePattern(a: RecurrencePattern, b: RecurrencePattern): boolean {
  return (Object.keys(RecurrencePatternSchema.shape) as (keyof RecurrencePattern)[]).every(
    (k) => JSON.stringify(a[k]) === JSON.stringify(b[k]),
  );
}

/**
 * Stop a task repeating: the pattern goes, every occurrence stays as an ordinary task on its date
 * under the summary. Returns the same sheet when the row does not repeat.
 */
export function planStopRecurrence(sheet: Sheet, summaryId: string): Sheet {
  if (!(sheet.recurrences ?? {})[summaryId]) return sheet;
  const rest = { ...sheet.recurrences };
  delete rest[summaryId];
  return { ...sheet, recurrences: rest };
}

/**
 * The pattern that produces exactly these dates, or null — how an imported recurring summary gets its
 * pattern back from its occurrences' dates. The candidates are the ones a pattern can be: every Nth
 * day; weekly (or every 2–4 weeks) on the days the dates fall on; monthly on a day or on the nth
 * weekday. A series that matches none is not given a guessed pattern.
 */
export function inferPattern(dates: readonly string[], duration: string, isWorking: WorkingDay = EVERY_DAY): RecurrencePattern | null {
  const sorted = [...new Set(dates)].sort();
  if (sorted.length < 2 || sorted.length > MAX_OCCURRENCES) return null;
  const base = { start: sorted[0]!, endBy: "count" as const, count: sorted.length, until: null, duration };
  const days = sorted.map(toDayIndex);
  const weekdays = days.map(dayOfWeek);
  const tally = new Map<number, number>();
  for (const w of weekdays) tally.set(w, (tally.get(w) ?? 0) + 1);
  const firstDom = days.slice(0, 3).map((d) => Number(fromDayIndex(d).slice(8)));
  const d0 = days[0]!;
  const nth0 = Math.ceil(Number(sorted[0]!.slice(8)) / 7);
  // ⚠ In order of how a person would say it: "every working day", then weekly, then monthly, and
  // "every Nth day" last — every two weeks on Monday is also every 14th day, and reads better as the first.
  const candidates: RecurrencePatternInput[] = [{ ...base, every: "day", interval: 1 }];
  const weekSets = [[...tally.keys()], [...tally.entries()].filter(([, n]) => n > 1).map(([w]) => w)];
  for (const set of weekSets) {
    if (set.length === 0) continue;
    for (const interval of [1, 2, 3, 4]) candidates.push({ ...base, every: "week", interval, weekdays: set });
  }
  for (const interval of [1, 2, 3, 6, 12]) {
    for (const dom of new Set([...firstDom, 31])) candidates.push({ ...base, every: "month", interval, monthBy: "day", dayOfMonth: dom });
    for (const nth of new Set([nth0 <= 4 ? nth0 : -1, -1])) {
      candidates.push({ ...base, every: "month", interval, monthBy: "weekday", nth: nth as 1, weekday: dayOfWeek(d0) });
    }
  }
  candidates.push({ ...base, every: "day", interval: Math.max(1, Math.min(52, days[1]! - d0)) });
  for (const raw of candidates) {
    const p = RecurrencePatternSchema.safeParse(raw);
    if (!p.success) continue;
    const got = occurrenceDates(p.data, isWorking);
    if (got.length === sorted.length && got.every((d, i) => d === sorted[i])) return p.data;
  }
  return null;
}
