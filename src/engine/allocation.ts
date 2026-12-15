/**
 * Per-resource daily load — what §7.6's levelling needs to see a conflict.
 *
 * ⚠⚠ **This is NOT §7.5's heatmap.** §7.5 is "cross-project by default" and
 * `sheetStore` holds one sheet, so the heatmap is blocked on §1.2 (in *Beyond*).
 * What is buildable, and what levelling actually needs, is the allocation of one
 * programme's resources over time. If the cross-project story ever lands, this is
 * the per-sheet term it will sum.
 *
 * ⚠ Pure, and injected rather than reading stores (A3). The schedule result comes
 * in, the assignments and pool come in, the working-day predicate comes in.
 *
 * ## ⚠⚠ The unit problem, and how it is resolved
 *
 * §7.3 lets an assignment state units as **a percentage, a headcount, or hours**.
 * Those do not add up, and a levelling engine that summed them anyway would
 * report conflicts that are arithmetic rather than real.
 *
 * Everything is normalised to **percent of one full-time unit**:
 *
 * | Assignment states | Demand |
 * |---|---|
 * | `percent` | the number as given |
 * | `headcount` | `units × 100` — one head is one full-time unit |
 * | `hours` | `units / hoursPerDay × 100`, and **indeterminate** without one |
 *
 * ⚠⚠ **`hours` with no `hoursPerDay` on the resource is reported as
 * INDETERMINATE, never guessed at 8.** A levelling proposal built on an invented
 * working day would move real dates on made-up arithmetic — invariant 8's "no
 * silent truncation" applied to a number rather than to a list. The day is
 * flagged and levelling refuses to act on it.
 *
 * Capacity is normalised the same way: `percent` as given, `count × 100` for a
 * crew or a fleet, and **100 when the resource states nothing** — one full-time
 * unit is the only defensible default, and it is the common case.
 */

import type { ScheduleResult } from "./schedule/types";
import { toDayIndex, fromDayIndex, type DateStr } from "../model/dates";
import { capacityAt, resolveResource, type Resource } from "../model/resource";
import { assignmentsFor, type AssignmentsByRow, type Assignment } from "../model/assignment";
import type { PeopleCalendars } from "./resourceCalendar";

/** One resource's load on one day. */
export interface DayLoad {
  resourceId: string;
  /** ISO date. */
  date: DateStr;
  /** Percent of one full-time unit demanded by every row active that day. */
  allocated: number;
  /** Percent available, from §7.1's capacity profile. */
  available: number;
  /** The rows contributing, so a conflict is clickable rather than a number. */
  rowIds: string[];
  /**
   * Each contributing row's OWN share of `allocated`, so a histogram can stack the
   * day by task without re-deriving demand. ⚠ Recorded by the same loop that sums
   * `allocated`, so the parts add up to the whole by construction rather than by a
   * second calculation agreeing with the first. A row whose demand is
   * indeterminate is listed in `rowIds` and carries no entry here.
   */
  byRow: Record<string, number>;
  /**
   * ⚠ Set when at least one contributing assignment could not be converted —
   * `hours` with no `hoursPerDay`. `allocated` then EXCLUDES it, so the figure is
   * a floor rather than a guess, and levelling refuses to act on the day.
   */
  indeterminate: boolean;
}

export interface AllocationOptions {
  /**
   * Whether a day is a working day. ⚠ Injected because the compiled calendars
   * live in the caller; defaults to every day working.
   *
   * ⚠ Asked with the ROW as well as the day, because a row worked to a person's own calendar
   * (§4.1's resource term) has working days of its own — see `workingDayReaderFor`.
   */
  isWorkingDay?: (day: number, rowId: string) => boolean;
  /**
   * Each person's OWN calendar (§4.1, §7.1's "Availability is a calendar plus a capacity profile"),
   * or absent when nobody has one. ⚠ Built 2026-10-18 — until then a person on a different pattern
   * loaded on the project's days and their leave was invisible here.
   *
   * A day the person does not work by their own calendar has NO capacity: work booked on it (a row
   * whose own Calendar cell overrides theirs, §4.1's first term) is over-allocation, the conflict
   * levelling then moves. Their calendar's hours also convert an hours-based assignment where the
   * capacity profile states none.
   */
  people?: PeopleCalendars | null;
}

/**
 * Demand in percent of one full-time unit, or `null` when it cannot be known.
 *
 * ⚠⚠ **Takes the DATE, and this is not decoration.** The first version resolved
 * `hoursPerDay` at `"9999-12-31"` — the latest step — which would convert March's
 * hours at July's shift pattern. §7.1 dates capacity for the same reason it dates
 * rates, and a converter that ignores the date reintroduces exactly the
 * retroactive restatement `rateAt` exists to prevent, one layer down.
 */
export function demandOf(
  assignment: Assignment,
  resource: Resource | null,
  date: DateStr,
  /** The person's own calendar's hours a day — used only where the capacity profile states none. */
  calendarHours?: number,
): number | null {
  switch (assignment.unitKind) {
    case "percent":
      return assignment.units;
    case "headcount":
      return assignment.units * 100;
    case "hours": {
      // ⚠ The resource's stated hours on THAT day, never a default. See the header.
      // ⚠ Then the hours of their OWN calendar, which is a stated working day too — never a default.
      const hours = (resource ? (capacityAt(resource, date)?.hoursPerDay ?? null) : null) ?? calendarHours ?? null;
      if (hours === null || hours <= 0) return null;
      return (assignment.units / hours) * 100;
    }
  }
}

/** Capacity in percent of one full-time unit on `date`. */
export function availableOn(resource: Resource | null, date: DateStr): number {
  if (!resource) {
    // ⚠ An unknown resource (a sheet from another workspace) is assumed
    // full-time rather than zero. Zero would report every row against it as
    // over-allocated, turning "I cannot see your pool" into "your plan is broken".
    return 100;
  }
  const step = capacityAt(resource, date);
  if (!step) return 100;
  if (step.percent !== null) return step.percent;
  if (step.count !== null) return step.count * 100;
  // ⚠ `hoursPerDay` alone does not set capacity: it is the conversion rate for an
  // hours-based assignment, not a statement that the person is part-time.
  return 100;
}

/**
 * A working-day predicate taken from the schedule's OWN reasoning.
 *
 * ⚠⚠ **Not a second calendar, and that is the whole point.** `dailyLoad` defaults
 * to every day working, which loads a resource across weekends — the same defect
 * driving found in `engine/cost.ts`, where the default charged 33% too much on a
 * five-day week. Recompiling a calendar to fix it would put a second opinion
 * about working days beside the engine's; invariant 3 has the passes emit
 * `nonWorkingDaysInSpan` precisely so callers can read the first one instead.
 *
 * ⚠ Days outside every task span are reported as working. Nothing is scheduled
 * there, so no assignment can load them, and claiming otherwise would be a
 * statement about a calendar this function deliberately does not have.
 */
export function workingDayReaderFor(result: ScheduleResult): (day: number, rowId?: string) => boolean {
  const nonWorking = nonWorkingDaysOf(result);
  /**
   * ⚠⚠ A row worked to a PERSON's calendar answers from its own span alone. Their leave is a
   * non-working day of that row and of nobody else's: pooled into the shared set, one person's
   * fortnight off would have unloaded every colleague's row across the same fortnight.
   */
  const own = new Map<string, Set<number>>();
  for (const [rowId, task] of result.tasks) {
    if (task.explanation?.calendar.source !== "resource") continue;
    own.set(rowId, new Set((task.explanation.nonWorkingDaysInSpan ?? []).map(toDayIndex)));
  }
  if (own.size === 0) return (day) => !nonWorking.has(day);
  return (day, rowId) => {
    const mine = rowId === undefined ? undefined : own.get(rowId);
    return mine ? !mine.has(day) : !nonWorking.has(day);
  };
}

/**
 * Every non-working day the schedule itself reports, as day indices — the set
 * `workingDayReaderFor` reads.
 *
 * ⚠ Exposed because it is FINITE, and its size is a bound a caller can use: a walk
 * over consecutive non-working days can never take more steps than there are
 * non-working days. `levelling.ts` hops a shutdown with it, however long the
 * shutdown is, where a fixed lookahead gave up inside one.
 */
export function nonWorkingDaysOf(result: ScheduleResult): ReadonlySet<number> {
  const nonWorking = new Set<number>();
  for (const [, task] of result.tasks) {
    // ⚠ Not a row on a person's own calendar: their leave is theirs — see `workingDayReaderFor`.
    if (task.explanation?.calendar.source === "resource") continue;
    for (const d of task.explanation?.nonWorkingDaysInSpan ?? []) nonWorking.add(toDayIndex(d));
  }
  return nonWorking;
}

/**
 * The span an assignment occupies, as inclusive day indices, or `null` if it
 * falls outside the row entirely.
 *
 * ⚠ §7.3's "optional date sub-range within the row" is CLAMPED to the row rather
 * than trusted: a sub-range left behind by a row that later moved would otherwise
 * load a resource on days the work is not happening.
 */
export function spanOf(
  assignment: Assignment,
  rowStart: DateStr,
  rowFinish: DateStr,
): { from: number; to: number } | null {
  const from = Math.max(
    toDayIndex(rowStart),
    assignment.from ? toDayIndex(assignment.from) : -Infinity,
  );
  const to = Math.min(
    toDayIndex(rowFinish),
    assignment.to ? toDayIndex(assignment.to) : Infinity,
  );
  return to < from ? null : { from, to };
}

/**
 * Every day on which some resource carries load.
 *
 * ⚠ **Summaries and completed rows are excluded.** A summary's dates are its
 * children's, so counting both double-books every assignment underneath it — the
 * rule the CPM passes, `progressLine` and §5.3's alerts all already follow.
 * Completed work is history and cannot be levelled.
 */
export function dailyLoad(
  result: ScheduleResult,
  assignments: AssignmentsByRow,
  pool: Resource[],
  options: AllocationOptions = {},
): DayLoad[] {
  const isWorkingDay = options.isWorkingDay ?? (() => true);
  const people = options.people ?? null;
  /** `resourceId` → day index → accumulating load. */
  const byResource = new Map<string, Map<number, DayLoad>>();

  for (const [rowId, task] of result.tasks) {
    if (task.role === "summary" || task.status === "complete") continue;
    for (const assignment of assignmentsFor(assignments, rowId)) {
      const span = spanOf(assignment, task.start, task.finish);
      if (!span) continue;
      const resource = resolveResource(pool, assignment.resourceId);

      let days = byResource.get(assignment.resourceId);
      if (!days) {
        days = new Map();
        byResource.set(assignment.resourceId, days);
      }
      for (let day = span.from; day <= span.to; day++) {
        if (!isWorkingDay(day, rowId)) continue;
        const date = fromDayIndex(day);
        let entry = days.get(day);
        if (!entry) {
          entry = {
            resourceId: assignment.resourceId,
            date,
            allocated: 0,
            // ⚠ A day off by their own calendar has no capacity at all — see `people`.
            available: people?.works(assignment.resourceId, day) === false ? 0 : availableOn(resource, date),
            rowIds: [],
            byRow: {},
            indeterminate: false,
          };
          days.set(day, entry);
        }
        // ⚠ Resolved per DAY, because `hoursPerDay` is effective-dated like
        // everything else in §7.1 — see `demandOf`.
        const demand = demandOf(assignment, resource, date, people?.hours(assignment.resourceId));
        // ⚠ The row is recorded even when its demand is indeterminate: it IS
        // contributing, and a conflict list that omitted it would send somebody
        // looking for a phantom.
        if (!entry.rowIds.includes(rowId)) entry.rowIds.push(rowId);
        if (demand === null) entry.indeterminate = true;
        else {
          entry.allocated += demand;
          entry.byRow[rowId] = (entry.byRow[rowId] ?? 0) + demand;
        }
      }
    }
  }

  const out: DayLoad[] = [];
  for (const days of byResource.values()) out.push(...days.values());
  // Chronological within a resource, so a caller can scan for the first breach.
  return out.sort((a, b) => a.resourceId.localeCompare(b.resourceId) || a.date.localeCompare(b.date));
}

/**
 * ⛔ **THE one reading of a schedule's resource load** — levelling's conflicts, the
 * Resources panel's over-allocation list, the load histogram under the Gantt, the
 * dashboard's resource-load widget and the `resource.load` action all call this.
 *
 * ⚠⚠ **Why it exists: there were two readings, and they disagreed.** Levelling
 * called `dailyLoad(…, {})` — every day working — while the panel passed
 * `workingDayReaderFor`. Two rows sharing a person across a weekend were "over" on
 * the Saturday and Sunday for levelling and not for the panel, so levelling's
 * "N over-allocated days this proposal cannot resolve" counted days the panel's
 * list never showed. One function, so a chart's red day IS levelling's red day.
 */
export function scheduleLoad(
  result: ScheduleResult,
  assignments: AssignmentsByRow,
  pool: Resource[],
  /**
   * Each person's own calendar — `bridge.peopleCalendarsOf(sheet)`. ⛔ Every PRODUCTION caller
   * passes it (`resourceCalendarCallers.test.ts` holds them to it): a reading without it is the
   * second opinion this function exists to prevent, with leave as the thing it disagrees about.
   */
  people: PeopleCalendars | null = null,
): DayLoad[] {
  return dailyLoad(result, assignments, pool, { isWorkingDay: workingDayReaderFor(result), people });
}

/**
 * The days where demand exceeds capacity — §7.6's "over-allocation being
 * resolved".
 *
 * ⚠ A day whose load is INDETERMINATE is never reported as over-allocated, even
 * if the determinable part already exceeds capacity. The figure is a floor, and
 * §7.6 requires naming the over-allocation being resolved — a number that might
 * be wrong is not a reason to move somebody's dates.
 */
export function overAllocations(loads: DayLoad[]): DayLoad[] {
  return loads.filter((l) => !l.indeterminate && l.allocated > l.available);
}
