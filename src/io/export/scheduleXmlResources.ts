/**
 * Schedule XML's resources, their calendars and their assignments — §4.1's resource calendars
 * leaving the product (0.6.5).
 *
 * Written only when the sheet ASSIGNS somebody: a programme with no assignments exports exactly as
 * it always has, byte for byte. When it does:
 *
 * - `<Calendars>` holds the project calendar (UID 1), any calendar a person's is based on, and one
 *   calendar per person with a calendar of their own — `IsBaseCalendar 0`, `BaseCalendarUID` naming
 *   what it starts from, their own `WeekDays` only where they differ, and their leave and extra days
 *   as `Exceptions`. That is the format's own model of a resource calendar, so the reading scheduler
 *   shows it as theirs.
 * - `<Resources>` holds every resource the sheet assigns, named from the pool where it can be, with
 *   `CalendarUID` pointing at their calendar.
 * - `<Assignments>` holds every assignment, units as a fraction (`1` is 100%).
 *
 * ⚠ The format's weekday numbers run **1 = Sunday … 7 = Saturday**, and its `Units` is a fraction —
 * both read back by `import/scheduleXmlResources.ts`, which owns the inverse.
 */

import type { Sheet } from "../../model/sheet";
import type { Resource } from "../../model/resource";
import type { ProjectCalendar } from "../../model/scheduleSettings";
import { WEEKDAY_NAMES } from "../../model/dates";
import { calendarHours, exceptionRuns, MONDAY_TO_FRIDAY } from "../../model/resourceCalendar";

/**
 * XML text escaping. ⚠ Restated rather than imported from `scheduleXml.ts`, which imports THIS
 * module — the two would otherwise be a cycle, and a cycle is one `undefined` at load away from a
 * blank export.
 */
const xmlEscape = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Schedule XML's resource `Type`: 0 material, 1 work. ⚠ Exported so the importer inverts it. */
export const RESOURCE_TYPE_WORK = "1";
export const RESOURCE_TYPE_MATERIAL = "0";

/** The sheet's calendars, project first — `bridge.calendarsFor`'s order, rebuilt where io may reach. */
export function sheetCalendarsOf(sheet: Sheet): ProjectCalendar[] {
  const project = sheet.schedule.projectCalendar ?? MONDAY_TO_FRIDAY;
  const out: ProjectCalendar[] = [project];
  for (const c of sheet.schedule.calendars ?? []) if (!out.some((x) => x.id === c.id)) out.push(c);
  return out;
}

/** `HH:MM` → `HH:MM:SS`, the format's time of day. */
const clock = (hhmm: string) => (hhmm.length === 5 ? `${hhmm}:00` : hhmm);
const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/**
 * A working day as `WorkingTime` windows: the calendar's shifts where it has them, otherwise its
 * hours laid from 08:00 with an hour at noon — the shape a reader expects of an eight-hour day.
 */
export function workingTimes(def: { shifts?: { start: string; end: string }[]; hoursPerDay?: number }): { from: string; to: string }[] {
  if (def.shifts && def.shifts.length > 0) return def.shifts.map((s) => ({ from: clock(s.start), to: clock(s.end) }));
  const minutes = Math.round((def.hoursPerDay ?? 8) * 60);
  if (minutes <= 4 * 60) return [{ from: "08:00:00", to: clock(hhmm(8 * 60 + minutes)) }];
  if (minutes <= 15 * 60) {
    return [
      { from: "08:00:00", to: "12:00:00" },
      { from: "13:00:00", to: clock(hhmm(13 * 60 + minutes - 4 * 60)) },
    ];
  }
  return [{ from: "00:00:00", to: clock(hhmm(minutes)) }];
}

function weekDaysXml(def: ProjectCalendar, indent: string): string[] {
  const out = [`${indent}<WeekDays>`];
  WEEKDAY_NAMES.forEach((day, i) => {
    const working = def.workdays.includes(day);
    out.push(`${indent}  <WeekDay>`);
    out.push(`${indent}    <DayType>${i + 1}</DayType>`);
    out.push(`${indent}    <DayWorking>${working ? 1 : 0}</DayWorking>`);
    if (working) {
      out.push(`${indent}    <WorkingTimes>`);
      for (const w of workingTimes(def)) {
        out.push(`${indent}      <WorkingTime><FromTime>${w.from}</FromTime><ToTime>${w.to}</ToTime></WorkingTime>`);
      }
      out.push(`${indent}    </WorkingTimes>`);
    }
    out.push(`${indent}  </WeekDay>`);
  });
  out.push(`${indent}</WeekDays>`);
  return out;
}

function exceptionsXml(
  exceptions: readonly { date: string; working: boolean; note?: string }[],
  def: ProjectCalendar,
  indent: string,
): string[] {
  const runs = exceptionRuns(exceptions);
  if (runs.length === 0) return [];
  const out = [`${indent}<Exceptions>`];
  for (const r of runs) {
    out.push(`${indent}  <Exception>`);
    out.push(`${indent}    <EnteredByOccurrences>0</EnteredByOccurrences>`);
    out.push(`${indent}    <TimePeriod><FromDate>${r.from}T00:00:00</FromDate><ToDate>${r.to}T23:59:00</ToDate></TimePeriod>`);
    out.push(`${indent}    <Occurrences>1</Occurrences>`);
    out.push(`${indent}    <Name>${xmlEscape(r.note ?? (r.working ? "Working" : "Leave"))}</Name>`);
    out.push(`${indent}    <Type>1</Type>`);
    out.push(`${indent}    <DayWorking>${r.working ? 1 : 0}</DayWorking>`);
    if (r.working) {
      out.push(`${indent}    <WorkingTimes>`);
      for (const w of workingTimes(def)) {
        out.push(`${indent}      <WorkingTime><FromTime>${w.from}</FromTime><ToTime>${w.to}</ToTime></WorkingTime>`);
      }
      out.push(`${indent}    </WorkingTimes>`);
    }
    out.push(`${indent}  </Exception>`);
  }
  out.push(`${indent}</Exceptions>`);
  return out;
}

export interface ScheduleXmlResourceBlocks {
  /** The project calendar's UID, for the project's own `<CalendarUID>`. */
  projectCalendarUid: number;
  calendars: string[];
  resources: string[];
  assignments: string[];
  counts: { resources: number; assignments: number; personCalendars: number; leaveDays: number };
}

/**
 * The three blocks, or `null` when the sheet assigns nobody — and the export is then unchanged.
 *
 * @param uidOf a row's task UID, as the task list numbered it.
 */
export function scheduleXmlResourceBlocks(
  sheet: Sheet,
  uidOf: ReadonlyMap<string, number>,
  pool: readonly Resource[] = [],
  calendars: readonly ProjectCalendar[] = sheetCalendarsOf(sheet),
): ScheduleXmlResourceBlocks | null {
  const rows = Object.entries(sheet.assignments).filter(([rowId, list]) => list.length > 0 && uidOf.has(rowId));
  if (rows.length === 0) return null;

  // Resources in first-assigned order, so the numbering follows the programme.
  const resourceIds: string[] = [];
  for (const row of sheet.rows) {
    for (const a of sheet.assignments[String(row.id)] ?? []) if (!resourceIds.includes(a.resourceId)) resourceIds.push(a.resourceId);
  }
  const resourceUid = new Map(resourceIds.map((id, i) => [id, i + 1]));

  const project = calendars[0] ?? MONDAY_TO_FRIDAY;
  const calendarUid = new Map<string, number>([[project.id, 1]]);
  const bases: ProjectCalendar[] = [project];
  for (const id of resourceIds) {
    const entry = sheet.resourceCalendars[id];
    if (!entry || entry.baseCalendarId === null) continue;
    const base = calendars.find((c) => c.id === entry.baseCalendarId);
    if (base && !calendarUid.has(base.id)) {
      calendarUid.set(base.id, bases.length + 1);
      bases.push(base);
    }
  }

  const calendarsOut: string[] = [`  <Calendars>`];
  bases.forEach((c, i) => {
    calendarsOut.push(`    <Calendar>`);
    calendarsOut.push(`      <UID>${i + 1}</UID>`);
    calendarsOut.push(`      <Name>${xmlEscape(c.name)}</Name>`);
    calendarsOut.push(`      <IsBaseCalendar>1</IsBaseCalendar>`);
    calendarsOut.push(...weekDaysXml(c, "      "));
    calendarsOut.push(...exceptionsXml(c.exceptions ?? [], c, "      "));
    calendarsOut.push(`    </Calendar>`);
  });

  const nameOf = (id: string) => pool.find((r) => r.id === id)?.name ?? id;
  const personUid = new Map<string, number>();
  let leaveDays = 0;
  for (const id of resourceIds) {
    const entry = sheet.resourceCalendars[id];
    if (!entry) continue;
    const uid = bases.length + personUid.size + 1;
    personUid.set(id, uid);
    const base = entry.baseCalendarId === null ? project : (calendars.find((c) => c.id === entry.baseCalendarId) ?? project);
    // The person's own day: their hours where they state them, else the base's shape.
    const own: ProjectCalendar = {
      id: `person-${uid}`,
      name: nameOf(id),
      workdays: entry.workdays ?? base.workdays,
      ...(entry.hoursPerDay !== undefined
        ? { hoursPerDay: entry.hoursPerDay }
        : base.shifts
          ? { shifts: base.shifts }
          : { hoursPerDay: calendarHours(base) }),
    };
    calendarsOut.push(`    <Calendar>`);
    calendarsOut.push(`      <UID>${uid}</UID>`);
    calendarsOut.push(`      <Name>${xmlEscape(nameOf(id))}</Name>`);
    calendarsOut.push(`      <IsBaseCalendar>0</IsBaseCalendar>`);
    calendarsOut.push(`      <BaseCalendarUID>${calendarUid.get(base.id) ?? 1}</BaseCalendarUID>`);
    // ⚠ Only where they DIFFER from the base — a derived calendar inherits every day it leaves out.
    if (entry.workdays !== undefined || entry.hoursPerDay !== undefined) calendarsOut.push(...weekDaysXml(own, "      "));
    calendarsOut.push(...exceptionsXml(entry.exceptions, own, "      "));
    calendarsOut.push(`    </Calendar>`);
    leaveDays += entry.exceptions.filter((e) => !e.working).length;
  }
  calendarsOut.push(`  </Calendars>`);

  const resourcesOut: string[] = [`  <Resources>`];
  for (const id of resourceIds) {
    const r = pool.find((p) => p.id === id);
    resourcesOut.push(`    <Resource>`);
    resourcesOut.push(`      <UID>${resourceUid.get(id)}</UID>`);
    resourcesOut.push(`      <ID>${resourceUid.get(id)}</ID>`);
    resourcesOut.push(`      <Name>${xmlEscape(nameOf(id))}</Name>`);
    resourcesOut.push(`      <Type>${r?.kind === "material" ? RESOURCE_TYPE_MATERIAL : RESOURCE_TYPE_WORK}</Type>`);
    resourcesOut.push(`      <CalendarUID>${personUid.get(id) ?? 1}</CalendarUID>`);
    resourcesOut.push(`    </Resource>`);
  }
  resourcesOut.push(`  </Resources>`);

  /** ⚠ The inner lines only — `scheduleXml.ts` wraps them with any split tasks' work in one block. */
  const assignmentsOut: string[] = [];
  let n = 0;
  for (const row of sheet.rows) {
    const taskUid = uidOf.get(String(row.id));
    if (taskUid === undefined) continue;
    for (const a of sheet.assignments[String(row.id)] ?? []) {
      n++;
      assignmentsOut.push(`    <Assignment>`);
      assignmentsOut.push(`      <UID>${n}</UID>`);
      assignmentsOut.push(`      <TaskUID>${taskUid}</TaskUID>`);
      assignmentsOut.push(`      <ResourceUID>${resourceUid.get(a.resourceId)}</ResourceUID>`);
      // ⚠ A fraction of one full-time unit. A headcount is that many units; hours are not a rate
      // the format's Units can hold, so they go as one unit and the report says so.
      const units = a.unitKind === "percent" ? a.units / 100 : a.unitKind === "headcount" ? a.units : 1;
      assignmentsOut.push(`      <Units>${Math.round(units * 10000) / 10000}</Units>`);
      assignmentsOut.push(`    </Assignment>`);
    }
  }

  return {
    projectCalendarUid: 1,
    calendars: calendarsOut,
    resources: resourcesOut,
    assignments: assignmentsOut,
    counts: { resources: resourceIds.length, assignments: n, personCalendars: personUid.size, leaveDays },
  };
}
