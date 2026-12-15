/**
 * A person's own working calendar — `spec.md` §4.1's middle term and §7.1's "Availability is a
 * calendar plus a capacity profile over time — part-time, leave…".
 *
 * ## ⚠⚠ On the SHEET, keyed by resource id — not on the pool's `Resource`
 *
 * The pool is workspace-level (`model/resource.ts`) and NEVER travels in the file, while a
 * person's calendar MOVES DATES: §4.1's precedence is row → resource → project, so a task with
 * Alice on it finishes later across Alice's leave. A date-moving fact that lived in the pool would
 * make the same file schedule differently on two machines — the sender's dates on theirs, the
 * project calendar's on the recipient's, with nothing on either screen saying why. The engine is
 * deterministic from what is in the file (§4's opening line), so this is in the file, beside
 * `assignments`, keyed by the same `resourceId` the assignments carry. A file from another
 * workspace therefore keeps its people's leave even where the pool cannot name them.
 *
 * ⚠ `Resource.calendarId` (the pool's) is untouched and still unread by the engine. It is a
 * workspace default nothing has ever consumed; this is the programme's statement.
 *
 * ## The shape
 *
 * A BASE calendar — one of this programme's calendars, or the project calendar — and the person's
 * own differences laid over it: their working weekdays, their hours, and dated exceptions in both
 * directions (leave removes a day, an extra Saturday adds one). The base's own exceptions still
 * apply underneath, so a site shutdown on the project calendar is a shutdown for everybody on it.
 */

import { z } from "zod";
import { dayOfWeek, toDayIndex, WEEKDAY_NAMES, type WeekdayName } from "./dates";
import { CalendarExceptionSchema, type ProjectCalendar } from "./scheduleSettings";
import { shiftHours } from "./shifts";

export const ResourceCalendarSchema = z
  .object({
    /**
     * The calendar this person's week starts from — the id of one of this programme's calendars.
     * `null` is the project calendar, and follows it when it changes.
     */
    baseCalendarId: z.string().nullable().default(null),
    /** Their own working weekdays, replacing the base's. Absent means the base's. */
    workdays: z.array(z.enum(WEEKDAY_NAMES)).min(1).optional(),
    /**
     * Their own working hours a day. Absent means the base's.
     *
     * ⚠ Stating this on a base that has SHIFTS makes this person's calendar day-grained — the
     * base's windows describe a different day. The action refuses the pair rather than letting it
     * happen quietly; the engine drops the shifts rather than throwing if a file holds it anyway.
     */
    hoursPerDay: z.number().positive().optional(),
    /**
     * Dated exceptions, both directions — `working: false` is leave, `working: true` is an extra day.
     * Laid OVER the base's, so on a date both name, the person's wins.
     */
    exceptions: z.array(CalendarExceptionSchema).default([]),
  })
  .strict();
export type ResourceCalendar = z.infer<typeof ResourceCalendarSchema>;

/** Resource calendars by resource id, as they sit on the sheet. */
export type ResourceCalendarsByResource = Record<string, ResourceCalendar>;

/** `YYYY-MM-DD`, strictly — what a date box must hold before it becomes an exception. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Every date from `from` to `to`, inclusive — one leave entry per day.
 *
 * ⚠ Exceptions are per DATE (the calendar compiler's unit and the one both file formats use), so a
 * fortnight's leave is fourteen entries. A range type of its own would be a second way to say the
 * same thing that every reader — the engine, the load chart, both exporters — would have to learn.
 *
 * ⚠ Refuses a reversed range and caps the span, rather than silently producing nothing or a
 * million entries from a mistyped year.
 */
export function datesBetween(from: string, to: string): string[] | { error: string } {
  if (!ISO_DATE.test(from) || !ISO_DATE.test(to)) return { error: "Dates must be written YYYY-MM-DD." };
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return { error: "That is not a real date." };
  if (b < a) return { error: `The leave ends (${to}) before it starts (${from}).` };
  const days = Math.round((b - a) / 86_400_000) + 1;
  if (days > MAX_LEAVE_DAYS) {
    return { error: `That is ${days} days. A run of leave is at most ${MAX_LEAVE_DAYS} days — split it.` };
  }
  const out: string[] = [];
  for (let i = 0; i < days; i++) out.push(new Date(a + i * 86_400_000).toISOString().slice(0, 10));
  return out;
}

/** The longest run of dated exceptions one request may add. A year and a half. */
export const MAX_LEAVE_DAYS = 550;

/**
 * Lay new dated exceptions over a person's list — a later statement about a date replaces an
 * earlier one, so the list never holds two answers for one day. Sorted by date, so the stored
 * order does not depend on the order things were typed.
 */
export function mergeExceptions(
  existing: readonly { date: string; working: boolean; note?: string }[],
  added: readonly { date: string; working: boolean; note?: string }[],
): { date: string; working: boolean; note?: string }[] {
  const byDate = new Map<string, { date: string; working: boolean; note?: string }>();
  for (const e of existing) byDate.set(e.date, e);
  for (const e of added) byDate.set(e.date, e);
  return [...byDate.values()].sort((x, y) => x.date.localeCompare(y.date));
}

/** Remove the exceptions on these dates. */
export function removeExceptions(
  existing: readonly { date: string; working: boolean; note?: string }[],
  dates: readonly string[],
): { date: string; working: boolean; note?: string }[] {
  const gone = new Set(dates);
  return existing.filter((e) => !gone.has(e.date));
}

/**
 * Consecutive dates with the same direction and note, as runs — how the panel lists a fortnight's
 * leave as one line rather than fourteen.
 */
export function exceptionRuns(
  exceptions: readonly { date: string; working: boolean; note?: string }[],
): { from: string; to: string; working: boolean; note?: string; dates: string[] }[] {
  const sorted = [...exceptions].sort((a, b) => a.date.localeCompare(b.date));
  const out: { from: string; to: string; working: boolean; note?: string; dates: string[] }[] = [];
  for (const e of sorted) {
    const last = out[out.length - 1];
    const next = last ? new Date(Date.parse(`${last.to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : null;
    if (last && next === e.date && last.working === e.working && (last.note ?? "") === (e.note ?? "")) {
      last.to = e.date;
      last.dates.push(e.date);
    } else {
      out.push({ from: e.date, to: e.date, working: e.working, ...(e.note ? { note: e.note } : {}), dates: [e.date] });
    }
  }
  return out;
}

/** The weekdays in Monday-first order, for a person-facing picker. */
export const WEEK_ORDER: readonly WeekdayName[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

/* ── Resolving a person's calendar — shared by the engine and both file formats ── */

/** The id a person's calendar compiles under. ⚠ A prefix no authored calendar may use. */
export const RESOURCE_CALENDAR_PREFIX = "resource:";

export const personCalendarId = (resourceId: string): string => `${RESOURCE_CALENDAR_PREFIX}${resourceId}`;

/** The id the shared working time of several people compiles under — sorted, so one set has one id. */
export const sharedCalendarId = (resourceIds: readonly string[]): string =>
  `${RESOURCE_CALENDAR_PREFIX}${[...resourceIds].sort().join("+")}`;

/** Is this one of the calendars this module made, rather than one somebody authored? */
export const isResourceCalendarId = (id: string): boolean => id.startsWith(RESOURCE_CALENDAR_PREFIX);

/**
 * A person's calendar as the engine compiles it: the base, with their own differences laid over.
 *
 * ⚠ `calendars[0]` IS the project calendar (`bridge.calendarsFor`'s load-bearing order), so a
 * `null` base — and a base naming a calendar that no longer exists — resolve to it. The second is
 * reported by `resourceCalendarPlan`, never silently absorbed.
 *
 * ⚠ The base's exceptions come FIRST and the person's after: `WorkingCalendar` keeps the LAST
 * entry for a date, so on a date both name the person's wins — their extra Saturday inside a
 * shutdown is theirs to state.
 */
export function personCalendarDef(
  resourceId: string,
  entry: ResourceCalendar,
  calendars: readonly ProjectCalendar[],
  name?: string,
): ProjectCalendar {
  const base = baseOf(entry, calendars);
  const ownHours = entry.hoursPerDay !== undefined;
  return {
    id: personCalendarId(resourceId),
    name: name ?? `${base.name} (personal)`,
    workdays: entry.workdays ? [...entry.workdays] : [...base.workdays],
    // ⚠ The person's own hours make the day a different SHAPE from the base's shifts, so the shifts
    // go — keeping both would be the `hoursPerDay` / `shifts` disagreement `WorkingCalendar` throws on.
    ...(ownHours
      ? { hoursPerDay: entry.hoursPerDay }
      : base.shifts
        ? { shifts: base.shifts.map((s) => ({ ...s })) }
        : base.hoursPerDay !== undefined
          ? { hoursPerDay: base.hoursPerDay }
          : {}),
    exceptions: [...(base.exceptions ?? []), ...entry.exceptions].map((e) => ({ ...e })),
  };
}

function baseOf(entry: ResourceCalendar, calendars: readonly ProjectCalendar[]): ProjectCalendar {
  const project = calendars[0];
  if (!project) throw new Error("A person's calendar needs the project calendar to start from");
  if (entry.baseCalendarId === null) return project;
  return calendars.find((c) => c.id === entry.baseCalendarId) ?? project;
}

/** Whether a calendar works `date`: its exception for the date if it has one, else its week. */
export function worksOn(def: ProjectCalendar, date: string): boolean {
  let answer: boolean | undefined;
  // ⚠ The LAST entry for a date, as `WorkingCalendar` reads it.
  for (const e of def.exceptions ?? []) {
    if (e.date === date && (e.working === true || e.working === false)) answer = e.working;
  }
  if (answer !== undefined) return answer;
  return def.workdays.includes(WEEKDAY_NAMES[dayOfWeek(toDayIndex(date))]!);
}

/**
 * A day-grained calendar's hours, or the hours its shifts work — `shiftHours`, the one computation
 * `hoursPerDayOf` and the engine's `WorkingCalendar` already share, so this cannot answer differently from them.
 */
export function calendarHours(def: ProjectCalendar): number {
  if (def.shifts && def.shifts.length > 0) {
    try {
      return shiftHours(def.shifts);
    } catch {
      return def.hoursPerDay ?? 8;
    }
  }
  return def.hoursPerDay ?? 8;
}

/**
 * The built-in Monday-to-Friday, eight hours — what `projectCalendar: null` means. ⚠ The same values as
 * the engine's `DEFAULT_CALENDAR` (`resourceCalendar.test.ts` holds them equal); restated here because
 * `io/` may not reach the engine.
 */
export const MONDAY_TO_FRIDAY: ProjectCalendar = {
  id: "cal_default",
  name: "Standard 5-day",
  workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
  hoursPerDay: 8,
};
