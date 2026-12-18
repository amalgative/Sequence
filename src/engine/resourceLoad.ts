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
import type { Sheet } from "../model";
import type { AssignmentsByRow } from "../model/assignment";
import { resolveResource, type Resource } from "../model/resource";
import { fromDayIndex, toDayIndex, type DateStr } from "../model/dates";
import { startOfWeek, type WeekStart } from "../model/displayFormat";
import { RESOURCE_LOAD_SCOPES, RESOURCE_LOAD_UNITS, type ResourceLoadScope } from "../model/dashboard";
import { availableOn, overAllocations, scheduleLoad, type DayLoad } from "./allocation";
import type { PeopleCalendars } from "./resourceCalendar";

/**
 * The three granularities §7.5 names: "at day, week or month granularity". ⚠ The list lives
 * beside the dashboard widget's schema, which must validate it without importing the engine.
 */
export const LOAD_UNITS = RESOURCE_LOAD_UNITS;
export type LoadUnit = (typeof LOAD_UNITS)[number];
export const LOAD_SCOPES = RESOURCE_LOAD_SCOPES;
export type LoadScope = ResourceLoadScope;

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
  /**
   * §7.5's "availability gaps (leave…) are drawn on the same surface": the days in the bucket this
   * person is off by their own calendar while the programme works. Empty for anyone without one.
   */
  leaveDays: DateStr[];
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
  /** Leave over the range as runs of consecutive days — drawn as a band, listed in the tooltip. */
  leave: LeaveRun[];
}

/** A stretch of consecutive leave days, inclusive. */
export interface LeaveRun {
  start: DateStr;
  end: DateStr;
  startDay: number;
  endDay: number;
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
  /** Each person's own calendar — `bridge.peopleCalendarsOf(sheet)`. See `scheduleLoad`. */
  people?: PeopleCalendars | null;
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
  people: PeopleCalendars | null = null,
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
    const leaveDays: DateStr[] = [];
    for (let d = start; d <= end; d++) {
      /**
       * ⚠ A LEAVE day is listed, not folded into the bucket's capacity. The capacity is the lowest
       * day's, so one day off would draw the whole week at nothing — and the week's other four days
       * are as available as ever. A day bucket that is all leave has capacity 0, which is the truth.
       */
      if (people?.onLeave(resourceId, d)) {
        leaveDays.push(fromDayIndex(d));
      } else {
        capacity = Math.min(capacity, availableOn(resource, fromDayIndex(d)));
      }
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
      capacity: capacity === Infinity ? 0 : capacity,
      personDays,
      overDays: flagged,
      over: flagged.length > 0,
      indeterminateDays,
      rows: [...rowDays]
        .map(([rowId, pd]) => ({ rowId, personDays: pd, atPeak: atPeak[rowId] ?? 0 }))
        .sort((a, b) => b.personDays - a.personDays || a.rowId.localeCompare(b.rowId)),
      leaveDays,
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

/**
 * Capacity across the range as runs of one value — the capacity line.
 *
 * ⚠ The line DROPS TO NOTHING on a leave day (`people.onLeave`), at day resolution whatever the
 * bucket, so a fortnight off reads as a gap in the line under the Gantt's own dates.
 */
export function capacityRuns(
  resource: Resource | null,
  range: { from: DateStr; to: DateStr },
  people: PeopleCalendars | null = null,
  resourceId: string | null = resource?.id ?? null,
): CapacityRun[] {
  const out: CapacityRun[] = [];
  const last = toDayIndex(range.to);
  for (let d = toDayIndex(range.from); d <= last; d++) {
    const date = fromDayIndex(d);
    const c = people && resourceId !== null && people.onLeave(resourceId, d) ? 0 : availableOn(resource, date);
    const tail = out[out.length - 1];
    if (tail && tail.capacity === c) {
      tail.end = date;
      tail.endDay = d;
    } else out.push({ start: date, end: date, startDay: d, endDay: d, capacity: c });
  }
  return out;
}

/** A person's leave across the range as runs of consecutive days. */
export function leaveRuns(
  resourceId: string,
  range: { from: DateStr; to: DateStr },
  people: PeopleCalendars | null,
): LeaveRun[] {
  const out: LeaveRun[] = [];
  if (!people) return out;
  const last = toDayIndex(range.to);
  for (let d = toDayIndex(range.from); d <= last; d++) {
    if (!people.onLeave(resourceId, d)) continue;
    const tail = out[out.length - 1];
    if (tail && tail.endDay === d - 1) {
      tail.end = fromDayIndex(d);
      tail.endDay = d;
    } else out.push({ start: fromDayIndex(d), end: fromDayIndex(d), startDay: d, endDay: d });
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
  const people = options.people ?? null;
  const loads = scheduleLoad(result, assignments, pool, people);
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
      const buckets = bucketLoads(loads, over, id, resource, unit, range, weekStart, people);
      return {
        resourceId: id,
        name: resource?.name ?? null,
        buckets,
        peak: Math.max(0, ...buckets.map((b) => b.peak)),
        overDays: buckets.reduce((n, b) => n + b.overDays.length, 0),
        indeterminateDays: buckets.reduce((n, b) => n + b.indeterminateDays, 0),
        personDays: buckets.reduce((n, b) => n + b.personDays, 0),
        capacity: capacityRuns(resource, range, people, id),
        leave: leaveRuns(id, range, people),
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
  /** Each person's own calendar — the same reading the chart draws, so "nothing to do" agrees with it. */
  people: PeopleCalendars | null = null,
): string | null {
  if (!sheet.resourcingEnabled) return LOAD_BLOCKERS.resourcingOff;
  if (!result) return LOAD_BLOCKERS.noSchedule;
  const anyAssignment = Object.values(sheet.assignments).some((l) => l.length > 0);
  if (!anyAssignment) return pool.length === 0 ? LOAD_BLOCKERS.noResources : LOAD_BLOCKERS.noAssignments;
  if (scheduleLoad(result, sheet.assignments, pool, people).length === 0) return LOAD_BLOCKERS.nothingToDo;
  return null;
}

export interface ProjectLoadRowMeta {
  readonly sheetId: string;
  readonly sheetName: string;
  readonly rowName: string;
}

export interface ProjectResourceLoadResult extends ResourceLoadResult {
  readonly sheetCount: number;
  readonly rowMeta: ReadonlyMap<string, ProjectLoadRowMeta>;
}

/**
 * Aggregate resource daily load across every scheduled sheet in a project so shared
 * people/equipment over-allocations across sibling schedules are flagged together.
 */
export function projectResourceLoad(
  sheets: readonly Sheet[],
  resultsBySheetId: ReadonlyMap<string, ScheduleResult | null>,
  pool: Resource[],
  options: ResourceLoadOptions & { peopleBySheet?: ReadonlyMap<string, PeopleCalendars | null> } = {},
): ProjectResourceLoadResult {
  const unit = options.unit ?? "week";
  const weekStart = options.weekStart ?? "monday";
  const mergedMap = new Map<string, DayLoad>();
  const rowMeta = new Map<string, ProjectLoadRowMeta>();
  const assigned = new Set<string>();
  let mergedPeople: PeopleCalendars | null = options.people ?? null;
  let sheetCount = 0;

  for (const sheet of sheets) {
    if (!sheet.scheduleEnabled || !sheet.resourcingEnabled) continue;
    const result = resultsBySheetId.get(String(sheet.id));
    if (!result) continue;
    sheetCount += 1;

    const people = options.peopleBySheet?.get(String(sheet.id)) ?? options.people ?? null;
    if (!mergedPeople && people) mergedPeople = people;

    const nameCol = sheet.columns[0]?.id ?? "";
    for (const r of sheet.rows) {
      rowMeta.set(String(r.id), {
        sheetId: String(sheet.id),
        sheetName: sheet.name,
        rowName: String(r.cells[nameCol] ?? "") || "Untitled",
      });
    }
    for (const list of Object.values(sheet.assignments ?? {})) {
      for (const a of list) assigned.add(a.resourceId);
    }

    const loads = scheduleLoad(result, sheet.assignments, pool, people);
    for (const day of loads) {
      const key = `${day.resourceId}|${day.date}`;
      const existing = mergedMap.get(key);
      if (!existing) {
        mergedMap.set(key, {
          resourceId: day.resourceId,
          date: day.date,
          allocated: day.allocated,
          available: day.available,
          rowIds: [...day.rowIds],
          byRow: { ...day.byRow },
          indeterminate: day.indeterminate,
        });
      } else {
        existing.allocated += day.allocated;
        existing.available = Math.min(existing.available, day.available);
        existing.indeterminate = existing.indeterminate || day.indeterminate;
        for (const id of day.rowIds) {
          if (!existing.rowIds.includes(id)) existing.rowIds.push(id);
          existing.byRow[id] = (existing.byRow[id] ?? 0) + (day.byRow[id] ?? 0);
        }
      }
    }
  }

  const loads = [...mergedMap.values()].sort((a, b) => a.date.localeCompare(b.date) || a.resourceId.localeCompare(b.resourceId));
  const over = overAllocations(loads);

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
            from: options.from ?? mine.reduce((a, l) => (l.date < a ? l.date : a), mine[0]!.date),
            to: options.to ?? mine.reduce((a, l) => (l.date > a ? l.date : a), mine[0]!.date),
          }
        : null;

  if (!range || range.to < range.from) {
    return { unit, range: null, series: [], sheetCount, rowMeta };
  }

  return {
    unit,
    range,
    sheetCount,
    rowMeta,
    series: ids.map((id) => {
      const resource = resolveResource(pool, id);
      const buckets = bucketLoads(loads, over, id, resource, unit, range, weekStart, mergedPeople);
      return {
        resourceId: id,
        name: resource?.name ?? null,
        buckets,
        peak: Math.max(0, ...buckets.map((b) => b.peak)),
        overDays: buckets.reduce((n, b) => n + b.overDays.length, 0),
        indeterminateDays: buckets.reduce((n, b) => n + b.indeterminateDays, 0),
        personDays: buckets.reduce((n, b) => n + b.personDays, 0),
        capacity: capacityRuns(resource, range, mergedPeople, id),
        leave: leaveRuns(id, range, mergedPeople),
      };
    }),
  };
}

export function projectLoadBlocker(
  sheets: readonly Sheet[],
  pool: Resource[],
  resultsBySheetId: ReadonlyMap<string, ScheduleResult | null>,
  peopleBySheet?: ReadonlyMap<string, PeopleCalendars | null>,
): string | null {
  const scheduled = sheets.filter((s) => s.scheduleEnabled && resultsBySheetId.get(String(s.id)));
  if (scheduled.length === 0) return LOAD_BLOCKERS.noSchedule;
  const resourced = scheduled.filter((s) => s.resourcingEnabled);
  if (resourced.length === 0) return LOAD_BLOCKERS.resourcingOff;
  const anyAssignment = resourced.some((s) => Object.values(s.assignments).some((l) => l.length > 0));
  if (!anyAssignment) return pool.length === 0 ? LOAD_BLOCKERS.noResources : LOAD_BLOCKERS.noAssignments;
  const hasLoad = resourced.some((s) => {
    const res = resultsBySheetId.get(String(s.id));
    if (!res) return false;
    const people = peopleBySheet?.get(String(s.id)) ?? null;
    return scheduleLoad(res, s.assignments, pool, people).length > 0;
  });
  if (!hasLoad) return LOAD_BLOCKERS.nothingToDo;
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

function csvCell(v: string | number): string {
  const raw = String(v);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Serialize one resource's bucketed load series to CSV (formula-injection safe). */
export function resourceLoadToCsv(series: ResourceLoadSeries, resourceName?: string | null): string {
  const name = resourceName ?? series.name ?? series.resourceId;
  const header = ["Resource", "BucketStart", "BucketEnd", "PeakPercent", "CapacityPercent", "PersonDays", "OverAllocated", "OverDays", "LeaveDays", "TaskCount"];
  const rows = series.buckets.map((b) =>
    [
      csvCell(name),
      csvCell(b.start),
      csvCell(b.end),
      csvCell(Math.round(b.peak)),
      csvCell(Math.round(b.capacity)),
      csvCell(Math.round(b.personDays * 10) / 10),
      csvCell(b.over ? "yes" : "no"),
      csvCell(b.overDays.length),
      csvCell(b.leaveDays.length),
      csvCell(b.rows.length),
    ].join(","),
  );
  return [header.join(","), ...rows].join("\n");
}
