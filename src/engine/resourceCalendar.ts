/**
 * Which calendar a resourced task works to — `spec.md` §4.1's precedence, **row → resource →
 * project**, with its middle term built.
 *
 * ## The rule, decided 2026-10-18
 *
 * 1. **The row's own Calendar cell wins.** §4.1: "in construction the activity's working pattern
 *    is the fact, and the crew is substitutable."
 * 2. Otherwise, **the people DRIVING the task decide** (§7.3 — a non-driving assignment "never
 *    influences duration", so an inspector's leave does not move the wall):
 *    - nobody driving has a calendar of their own → the project calendar, exactly as before;
 *    - ONE person driving → that person's calendar;
 *    - SEVERAL → **the working time they share**: a day is worked only when every driving person
 *      works it, and a driving person with no calendar of their own counts as working the project
 *      calendar. A task the crew does together is done when they are all there.
 * 3. Otherwise the project calendar.
 *
 * ⚠ Established desktop schedulers lay each person's share of a multi-person task on that
 * person's own calendar and finish the task when the last share does. Sequence keeps ONE calendar
 * per task — float, splits, lags and §4.9's explanation are all stated against it — so it uses the
 * shared working time instead. The two agree for one person and for people on the same pattern;
 * where they differ, the shared time is the later finish, never the earlier.
 *
 * ⚠ Gated on `resourcingEnabled` (§7.2): a programme with resourcing switched off schedules as
 * though nobody were assigned, so turning resourcing off is a way back to the project calendar.
 *
 * ## ⚠⚠ Byte-identical when nobody has a calendar
 *
 * `resourceCalendarPlan` returns NOTHING — no extra calendar, no row mapped, no warning — for a
 * sheet whose `resourceCalendars` is empty, so the engine is handed exactly the input it was handed
 * before this existed. `resourceCalendarBaseline.test.ts` holds that against the demo programme.
 */

import { DEFAULT_CALENDAR, type CalendarDef } from "./calendar/calendar";
import { dayOfWeek, toDayIndex, WEEKDAY_NAMES, type WeekdayName } from "../model/dates";
import { assignmentsFor, type AssignmentsByRow } from "../model/assignment";
import {
  calendarHours as hoursOf,
  isResourceCalendarId,
  personCalendarDef as modelPersonCalendarDef,
  RESOURCE_CALENDAR_PREFIX,
  personCalendarId,
  sharedCalendarId,
  worksOn,
  type ResourceCalendar,
  type ResourceCalendarsByResource,
} from "../model/resourceCalendar";

export {
  RESOURCE_CALENDAR_PREFIX,
  personCalendarId,
  sharedCalendarId,
  isResourceCalendarId,
  worksOn,
  calendarHours,
} from "../model/resourceCalendar";

/**
 * A person's calendar as the engine compiles it — `model/resourceCalendar.ts`'s, which the file
 * formats share, with the built-in Monday-to-Friday standing in for a list with no project calendar.
 */
export function personCalendarDef(
  resourceId: string,
  entry: ResourceCalendar,
  calendars: readonly CalendarDef[],
  name?: string,
): CalendarDef {
  return modelPersonCalendarDef(resourceId, entry, calendars.length > 0 ? calendars : [DEFAULT_CALENDAR], name);
}

/**
 * The working time several calendars SHARE — a day is worked only when every one of them works it.
 *
 * ⚠ Exact, not sampled: the shared week is the weekdays every calendar works, and every date ANY of
 * them names as an exception is decided by asking all of them, then written as an exception only
 * where the answer differs from the shared week. So the result agrees with "all of them work this
 * day" on every date there is, with a list no longer than the inputs'.
 *
 * ⚠ The working DAY: identical shifts are kept (an hour-precision programme stays one); otherwise
 * the shortest day of them, day-grained — people on different shift patterns have no single window
 * this could truthfully state, and the engine says so if hour precision is asked for.
 */
export function sharedCalendarDef(defs: readonly CalendarDef[], id: string, name: string): CalendarDef {
  if (defs.length === 0) throw new Error("No calendars to share");
  const workdays = WEEKDAY_NAMES.filter((d) => defs.every((c) => c.workdays.includes(d))) as WeekdayName[];
  const dates = new Set<string>();
  for (const c of defs) for (const e of c.exceptions ?? []) dates.add(e.date);
  const exceptions: { date: string; working: boolean }[] = [];
  for (const date of [...dates].sort()) {
    const working = defs.every((c) => worksOn(c, date));
    const weekly = workdays.includes(WEEKDAY_NAMES[dayOfWeek(toDayIndex(date))]!);
    if (working !== weekly) exceptions.push({ date, working });
  }
  const first = defs[0]!;
  const sameShifts =
    first.shifts !== undefined &&
    first.shifts.length > 0 &&
    defs.every((c) => JSON.stringify(c.shifts) === JSON.stringify(first.shifts));
  return {
    id,
    name,
    workdays,
    ...(sameShifts
      ? { shifts: first.shifts!.map((s) => ({ ...s })) }
      : { hoursPerDay: Math.min(...defs.map(hoursOf)) }),
    exceptions,
  };
}

/** What `sheetToScheduleInput` needs to put the resource term of §4.1 in front of the engine. */
export interface ResourceCalendarPlan {
  /** Calendars to compile beside the sheet's own — one per person or shared set actually in use. */
  extra: CalendarDef[];
  /** Row id → the calendar it works to, for rows the resource term decides. */
  byRow: Map<string, string>;
  /** Anything the plan had to work around, in words. */
  warnings: string[];
}

const EMPTY_PLAN = (): ResourceCalendarPlan => ({ extra: [], byRow: new Map(), warnings: [] });

/**
 * The resource term of §4.1 for every row of a sheet.
 *
 * @param rowCalendarOf the row's own Calendar cell, or `undefined` — the first term, which wins.
 * @param names optional display names by resource id, for the calendars' names.
 */
export function resourceCalendarPlan<R extends { id: string }>(
  sheet: {
    rows: readonly R[];
    assignments: AssignmentsByRow;
    resourceCalendars?: ResourceCalendarsByResource;
    resourcingEnabled: boolean;
  },
  calendars: readonly CalendarDef[],
  rowCalendarOf: (row: R) => string | undefined,
  names: (resourceId: string) => string | undefined = () => undefined,
): ResourceCalendarPlan {
  const entries = sheet.resourceCalendars ?? {};
  // ⚠⚠ The early return that keeps every existing programme byte-identical. See the header.
  if (!sheet.resourcingEnabled || Object.keys(entries).length === 0) return EMPTY_PLAN();

  const plan = EMPTY_PLAN();
  const built = new Map<string, CalendarDef>();
  const disjoint = new Set<string>();
  const project = calendars[0] ?? DEFAULT_CALENDAR;
  const personDef = (resourceId: string): CalendarDef => {
    const id = personCalendarId(resourceId);
    let def = built.get(id);
    if (!def) {
      const entry = entries[resourceId]!;
      const who = names(resourceId);
      def = personCalendarDef(resourceId, entry, calendars, who ? `${who}'s calendar` : undefined);
      built.set(id, def);
    }
    return def;
  };

  // ⚠ Reported once per person, not once per row they are on.
  for (const [resourceId, entry] of Object.entries(entries)) {
    if (entry.baseCalendarId !== null && !calendars.some((c) => c.id === entry.baseCalendarId)) {
      plan.warnings.push(
        `${names(resourceId) ?? resourceId}'s calendar is based on "${entry.baseCalendarId}", which is not defined — ` +
          `it is based on the project calendar instead.`,
      );
    }
  }

  for (const row of sheet.rows) {
    if (rowCalendarOf(row) !== undefined) continue;
    const driving = [
      ...new Set(
        assignmentsFor(sheet.assignments, row.id)
          .filter((a) => a.driving)
          .map((a) => a.resourceId),
      ),
    ].sort();
    if (!driving.some((id) => entries[id] !== undefined)) continue;
    if (driving.length === 1) {
      plan.byRow.set(row.id, personDef(driving[0]!).id);
      continue;
    }
    const id = sharedCalendarId(driving);
    if (!built.has(id) && !disjoint.has(id)) {
      const members = driving.map((r) => (entries[r] ? personDef(r) : project));
      const who = driving.map((r) => names(r) ?? r).join(", ");
      const shared = sharedCalendarDef(members, id, `Shared by ${who}`);
      /**
       * ⚠⚠ People who share NO working weekday — one works Monday to Wednesday, the other Thursday
       * and Friday — have no time to do the task together. A calendar with no working day cannot
       * be compiled into a schedule (the engine throws and every date on the programme blanks), so
       * the rows they share stay on the project calendar and the reason is said, once per set.
       */
      if (shared.workdays.length === 0) {
        disjoint.add(id);
        plan.warnings.push(
          `${who} share no working weekday, so the tasks they drive together work to the project calendar.`,
        );
      } else built.set(id, shared);
    }
    if (disjoint.has(id)) continue;
    plan.byRow.set(row.id, id);
  }

  // ⚠ Only the calendars a row actually uses are compiled — every one is a full window's worth of
  // arrays — and in id order, so the input does not depend on the order rows happened to be read.
  const used = new Set(plan.byRow.values());
  plan.extra = [...built.values()].filter((d) => used.has(d.id)).sort((a, b) => a.id.localeCompare(b.id));
  return plan;
}


/**
 * Each person's own calendar, as the LOAD reads it — capacity for §7.6's levelling and §7.5's
 * "availability gaps (leave, a crew ending) are drawn on the same surface".
 *
 * ⚠ No compiled window: one map read and a weekday per question, so it answers for any day the load
 * chart or levelling asks about without a range to outgrow.
 */
export interface PeopleCalendars {
  /**
   * Does this person work this day, by their own calendar? `undefined` for a person with no calendar
   * of their own — saying "working" for them would be a claim about a calendar they do not have.
   */
  works: (resourceId: string, day: number) => boolean | undefined;
  /**
   * Is this person OFF on a day the PROGRAMME works — leave, in the chart's word? A weekend the
   * project does not work either is not leave; it is the week.
   */
  onLeave: (resourceId: string, day: number) => boolean;
  /** The hours of this person's working day, for a person with a calendar of their own. */
  hours: (resourceId: string) => number | undefined;
}

/** Compiled for quick per-day questions: a week mask and the dated overrides. */
function quick(def: CalendarDef): (day: number) => boolean {
  const mask = WEEKDAY_NAMES.map((d) => def.workdays.includes(d));
  const overrides = new Map<number, boolean>();
  for (const e of def.exceptions ?? []) {
    if (e.working === true || e.working === false) overrides.set(toDayIndex(e.date), e.working);
  }
  return (day) => overrides.get(day) ?? mask[dayOfWeek(day)]!;
}

/**
 * `null` when nobody on the sheet has a calendar of their own (or resourcing is off) — and the load
 * is then read exactly as it was before this existed.
 */
export function peopleCalendars(
  sheet: { resourceCalendars?: ResourceCalendarsByResource; resourcingEnabled: boolean },
  calendars: readonly CalendarDef[],
): PeopleCalendars | null {
  const entries = sheet.resourceCalendars ?? {};
  if (!sheet.resourcingEnabled || Object.keys(entries).length === 0) return null;
  const projectWorks = quick(calendars[0] ?? DEFAULT_CALENDAR);
  const people = new Map<string, { works: (day: number) => boolean; hours: number }>();
  for (const [resourceId, entry] of Object.entries(entries)) {
    const def = personCalendarDef(resourceId, entry, calendars);
    people.set(resourceId, { works: quick(def), hours: hoursOf(def) });
  }
  return {
    works: (resourceId, day) => people.get(resourceId)?.works(day),
    onLeave: (resourceId, day) => {
      const p = people.get(resourceId);
      return p !== undefined && !p.works(day) && projectWorks(day);
    },
    hours: (resourceId) => people.get(resourceId)?.hours,
  };
}

/**
 * §4.9's "Calendar" line, in words. A person's calendar is named by the PERSON, not by the id it
 * compiles under; every other calendar reads exactly as it always has.
 */
export function explainCalendar(
  calendar: { id: string; source: "row" | "resource" | "project" },
  nameOf: (resourceId: string) => string | undefined,
): string {
  if (calendar.source !== "resource" || !isResourceCalendarId(calendar.id)) {
    return `${calendar.id} (from the ${calendar.source})`;
  }
  const people = calendar.id.slice(RESOURCE_CALENDAR_PREFIX.length).split("+");
  const names = people.map((id) => nameOf(id) ?? id);
  if (names.length === 1) return `${names[0]}'s own calendar (the person driving this row)`;
  const list = `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `the days ${list} all work (the people driving this row)`;
}
