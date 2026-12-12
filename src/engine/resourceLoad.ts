/**
 * Resource load over time, bucketed — the histogram under the Gantt, the dashboard's
 * resource-load widget and the `resource.load` action all draw THIS.
 *
 * ⚠⚠ **This is §7.5's heatmap for ONE schedule, not the workspace's.** §7.5 is
 * "cross-project by default", and cross-project needs the server (§1.2, *Beyond*).
 * What is buildable is one programme's resources over time, which is also what
 * §7.6's levelling acts on. Every surface that draws this says "this schedule only".
 *
 * ⛔ **No second reading of load.** Every number here is folded from
 * `scheduleLoad` — the same `DayLoad[]` levelling resolves and the Resources panel
 * lists — and a bucket is over-allocated exactly when it contains one of
 * `overAllocations`' days. A chart that recomputed demand, or that judged a bucket
 * by its own rule (an average over the week, say), would show red where levelling
 * sees nothing to do, or the reverse; and the reader would trust neither.
 *
 * ## ⚠ What a bucket's bar MEANS at week and month
 *
 * The bar is the **peak** day's load — the busiest working day in the bucket, and
 * the rows on that day. Not the average: a week with one 200% Monday and four idle
 * days averages 40%, which draws a comfortable bar over a real clash. The person-days
 * in the bucket are reported beside it as a second figure, and every row that loads
 * the bucket at all is listed, so the rows NOT on the peak day are not lost.
 *
 * ⚠ The capacity of a bucket is its LOWEST day — a crew shrinking mid-week has the
 * smaller figure for that week. So a red bucket's peak is always above its capacity
 * (a red day has load above that day's capacity, which is at least the lowest); the
 * converse can fail only when capacity steps inside the bucket, and the daily step
 * line drawn under the Gantt shows exactly where.
 *
 * ⚠ Pure (A3): the schedule result, assignments and pool come in; no store is read.
 */

import type { ScheduleResult } from "./schedule/types";
import type { AssignmentsByRow } from "../model/assignment";
import { resolveResource, type Resource } from "../model/resource";
import { fromDayIndex, toDayIndex, type DateStr } from "../model/dates";
import { startOfWeek, type WeekStart } from "../model/displayFormat";
import { RESOURCE_LOAD_UNITS } from "../model/dashboard";
import { availableOn, overAllocations, scheduleLoad, type DayLoad } from "./allocation";

/**
 * The three granularities §7.5 names: "at day, week or month granularity". ⚠ The list lives
 * beside the dashboard widget's schema, which must validate it without importing the engine.
 */
export const LOAD_UNITS = RESOURCE_LOAD_UNITS;
export type LoadUnit = (typeof LOAD_UNITS)[number];

/** One row's part in a bucket. */
export interface LoadRowShare {
  rowId: string;
  /** Person-days the row demands in the bucket — percent-days ÷ 100. */
  personDays: number;
  /** The row's load on the bucket's peak day, in percent; 0 when it is not on that day. */
  atPeak: number;
}

export interface LoadBucket {
  /** First and last day, inclusive. */
  start: DateStr;
  end: DateStr;
  startDay: number;
  endDay: number;
  /** The busiest day's load, in percent of one full-time unit. 0 for an idle bucket. */
  peak: number;
  /** The day that peak falls on, or null when nothing loads the bucket. */
  peakDate: DateStr | null;
  /** The lowest capacity on any day of the bucket, in percent. */
  capacity: number;
  /** Total demand in person-days. */
  personDays: number;
  /** ⛔ Levelling's over-allocated days that fall in this bucket — the same list, filtered. */
  overDays: DateStr[];
  /** Whether any day in the bucket is over-allocated. Exactly `overDays.length > 0`. */
  over: boolean;
  /**
   * Days whose load is a floor because an hours-based assignment has no hours-per-day
   * to convert with. Never over-allocated, by `overAllocations`' own rule.
   */
  indeterminateDays: number;
  /** Every row loading the bucket, most person-days first. */
  rows: LoadRowShare[];
}

export interface ResourceLoadSeries {
  resourceId: string;
  /** The pool's name, or null when this workspace cannot see the resource. */
  name: string | null;
  buckets: LoadBucket[];
  /** Highest daily load anywhere in the range. */
  peak: number;
  /** Over-allocated days in the range. */
  overDays: number;
  indeterminateDays: number;
  personDays: number;
  /** Capacity over the range as runs of equal value — what the capacity line draws. */
  capacity: CapacityRun[];
}

export interface ResourceLoadOptions {
  unit?: LoadUnit;
  /** The person's first day of the week (Settings ▸ Grid). Monday when absent. */
  weekStart?: WeekStart;
  /** Only these resources. Absent or empty: every resource with an assignment. */
  resourceIds?: string[];
  /** The days to cover, inclusive. Absent: from the first loaded day to the last. */
  from?: DateStr;
  to?: DateStr;
}

export interface ResourceLoadResult {
  unit: LoadUnit;
  /** The days the buckets cover, or null when there is nothing to cover. */
  range: { from: DateStr; to: DateStr } | null;
  series: ResourceLoadSeries[];
}

/** The first day of the bucket holding `day`. */
export function bucketStart(unit: LoadUnit, day: number, weekStart: WeekStart = "monday"): number {
  if (unit === "day") return day;
  if (unit === "week") return startOfWeek(day, weekStart);
  return toDayIndex(`${fromDayIndex(day).slice(0, 7)}-01`);
}

/** The last day (inclusive) of the bucket starting on `start`. */
export function bucketEnd(unit: LoadUnit, start: number): number {
  if (unit === "day") return start;
  if (unit === "week") return start + 6;
  const [y, m] = fromDayIndex(start).split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return toDayIndex(next) - 1;
}

/**
 * Fold one resource's days into buckets over `[from, to]`.
 *
 * ⚠ Takes the WHOLE schedule's loads and its over-allocated days, and filters them
 * itself, so a caller cannot hand it a list levelling never saw.
 */
export function bucketLoads(
  loads: DayLoad[],
  over: DayLoad[],
  resourceId: string,
  resource: Resource | null,
  unit: LoadUnit,
  range: { from: DateStr; to: DateStr },
  weekStart: WeekStart = "monday",
): LoadBucket[] {
  const byDay = new Map<number, DayLoad>();
  for (const l of loads) if (l.resourceId === resourceId) byDay.set(toDayIndex(l.date), l);
  const overDays = new Set(over.filter((o) => o.resourceId === resourceId).map((o) => toDayIndex(o.date)));

  const out: LoadBucket[] = [];
  const last = toDayIndex(range.to);
  for (let start = bucketStart(unit, toDayIndex(range.from), weekStart); start <= last; ) {
    const end = bucketEnd(unit, start);
    let peak = 0;
    let peakDay: number | null = null;
    let capacity = Infinity;
    let personDays = 0;
    let indeterminateDays = 0;
    const flagged: DateStr[] = [];
    const rowDays = new Map<string, number>();
    for (let d = start; d <= end; d++) {
      capacity = Math.min(capacity, availableOn(resource, fromDayIndex(d)));
      const l = byDay.get(d);
      if (!l) continue;
      if (l.allocated > peak || (peakDay === null && l.rowIds.length > 0)) {
        peak = l.allocated;
        peakDay = d;
      }
      personDays += l.allocated / 100;
      if (l.indeterminate) indeterminateDays++;
      if (overDays.has(d)) flagged.push(l.date);
      for (const id of l.rowIds) rowDays.set(id, (rowDays.get(id) ?? 0) + (l.byRow[id] ?? 0) / 100);
    }
    const atPeak = peakDay === null ? {} : byDay.get(peakDay)!.byRow;
    out.push({
      start: fromDayIndex(start),
      end: fromDayIndex(end),
      startDay: start,
      endDay: end,
      peak,
      peakDate: peakDay === null ? null : fromDayIndex(peakDay),
      capacity,
      personDays,
      overDays: flagged,
      over: flagged.length > 0,
      indeterminateDays,
      rows: [...rowDays]
        .map(([rowId, pd]) => ({ rowId, personDays: pd, atPeak: atPeak[rowId] ?? 0 }))
        .sort((a, b) => b.personDays - a.personDays || a.rowId.localeCompare(b.rowId)),
    });
    start = end + 1;
  }
  return out;
}

/** A stretch of days with one capacity. Inclusive; the day indices beside the dates, so a drawer need not re-parse them. */
export interface CapacityRun {
  start: DateStr;
  end: DateStr;
  startDay: number;
  endDay: number;
  capacity: number;
}

/** Capacity across the range as runs of one value — the capacity line. */
export function capacityRuns(resource: Resource | null, range: { from: DateStr; to: DateStr }): CapacityRun[] {
  const out: CapacityRun[] = [];
  const last = toDayIndex(range.to);
  for (let d = toDayIndex(range.from); d <= last; d++) {
    const date = fromDayIndex(d);
    const c = availableOn(resource, date);
    const tail = out[out.length - 1];
    if (tail && tail.capacity === c) {
      tail.end = date;
      tail.endDay = d;
    } else out.push({ start: date, end: date, startDay: d, endDay: d, capacity: c });
  }
  return out;
}

/**
 * Every resource's load over the schedule, bucketed.
 *
 * ⚠ The resources shown are the ones the SHEET assigns, in pool order, then any the
 * workspace cannot name — an assignment to a resource from somebody else's pool is
 * load all the same, and dropping it would hide the clash it causes.
 */
export function resourceLoad(
  result: ScheduleResult,
  assignments: AssignmentsByRow,
  pool: Resource[],
  options: ResourceLoadOptions = {},
): ResourceLoadResult {
  const unit = options.unit ?? "week";
  const weekStart = options.weekStart ?? "monday";
  const loads = scheduleLoad(result, assignments, pool);
  const over = overAllocations(loads);

  const assigned = new Set(Object.values(assignments).flatMap((list) => list.map((a) => a.resourceId)));
  const wanted = options.resourceIds?.length ? options.resourceIds : null;
  const ids = [
    ...pool.map((r) => r.id).filter((id) => (wanted ? wanted.includes(id) : assigned.has(id))),
    ...[...assigned].filter((id) => !pool.some((r) => r.id === id) && (!wanted || wanted.includes(id))),
  ];

  const mine = loads.filter((l) => ids.includes(l.resourceId));
  const range =
    options.from && options.to
      ? { from: options.from, to: options.to }
      : mine.length
        ? {
            from: options.from ?? mine.reduce((a, l) => (l.date < a ? l.date : a), mine[0].date),
            to: options.to ?? mine.reduce((a, l) => (l.date > a ? l.date : a), mine[0].date),
          }
        : null;
  if (!range || range.to < range.from) return { unit, range: null, series: [] };

  return {
    unit,
    range,
    series: ids.map((id) => {
      const resource = resolveResource(pool, id);
      const buckets = bucketLoads(loads, over, id, resource, unit, range, weekStart);
      return {
        resourceId: id,
        name: resource?.name ?? null,
        buckets,
        peak: Math.max(0, ...buckets.map((b) => b.peak)),
        overDays: buckets.reduce((n, b) => n + b.overDays.length, 0),
        indeterminateDays: buckets.reduce((n, b) => n + b.indeterminateDays, 0),
        personDays: buckets.reduce((n, b) => n + b.personDays, 0),
        capacity: capacityRuns(resource, range),
      };
    }),
  };
}

/**
 * The programme's own span — first start to last finish over the work rows — for a surface
 * that lays load across the whole job rather than only the loaded days. ⚠ From the engine's
 * day indices, never by re-reading its date strings.
 */
export function programmeSpan(result: ScheduleResult): { from: DateStr; to: DateStr } | null {
  let from = Infinity;
  let to = -Infinity;
  for (const [, t] of result.tasks) {
    if (t.role === "summary") continue;
    from = Math.min(from, t.startDay);
    to = Math.max(to, t.finishDay);
  }
  return from <= to ? { from: fromDayIndex(from), to: fromDayIndex(to) } : null;
}

/**
 * Why there is no load to show — or null when there is. The words every surface
 * uses, so the chart, the widget, the panel and the action agree, and each says how
 * to get from here to a chart rather than drawing an empty one.
 */
export const LOAD_BLOCKERS = {
  resourcingOff:
    "Resourcing is off for this schedule, so there is no load to show. Turn it on in the Resources panel — tick “Resourcing on this project” — then assign people to rows.",
  noSchedule: "This sheet does not schedule, so there are no dates to load resources against.",
  noResources: "No resources yet. Add one in the Resources panel (Add resource), then assign it to rows.",
  noAssignments:
    "Nothing is assigned yet. Select a row, then press “Assign to row” beside a resource in the Resources panel — or type a resource's name in the Resource assignment column.",
  nothingToDo:
    "Nothing assigned is still to do. Assignments on summary rows and on finished rows carry no load — assign the rows underneath, or the work still to come.",
} as const;

export function loadBlocker(
  sheet: { resourcingEnabled: boolean; assignments: AssignmentsByRow },
  pool: Resource[],
  result: ScheduleResult | null,
): string | null {
  if (!sheet.resourcingEnabled) return LOAD_BLOCKERS.resourcingOff;
  if (!result) return LOAD_BLOCKERS.noSchedule;
  const anyAssignment = Object.values(sheet.assignments).some((l) => l.length > 0);
  if (!anyAssignment) return pool.length === 0 ? LOAD_BLOCKERS.noResources : LOAD_BLOCKERS.noAssignments;
  if (scheduleLoad(result, sheet.assignments, pool).length === 0) return LOAD_BLOCKERS.nothingToDo;
  return null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A bucket's label: "5 Jan", "w/c 5 Jan", "Jan 2026". */
export function bucketLabel(unit: LoadUnit, start: DateStr): string {
  const [y, m, d] = start.split("-").map(Number);
  if (unit === "month") return `${MONTHS[m - 1]} ${y}`;
  return `${unit === "week" ? "w/c " : ""}${d} ${MONTHS[m - 1]}`;
}

/** A percentage as the chart writes it — whole numbers, since a load is never read to a decimal. */
export const pct = (n: number) => `${Math.round(n)}%`;
