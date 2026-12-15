/**
 * XER's resources, their calendars and their assignments — §4.1's resource calendars in the other
 * interchange format (0.6.5). The inverse is `import/xerResources.ts`.
 *
 * Written only when the sheet ASSIGNS somebody; otherwise the export is unchanged byte for byte.
 * When it does:
 *
 * - each person with a calendar of their own gets a `CALENDAR` row of type `CA_Rsrc` — XER's
 *   resource calendar — with the whole of it in `clndr_data`: their week, and every exception they
 *   are subject to (their base calendar's and their own; an XER resource calendar stands alone);
 * - `RSRC` holds every resource the sheet assigns, `clndr_id` naming their calendar (the project's
 *   when they have none);
 * - `TASKRSRC` holds every assignment on an activity, units per hour as a fraction (`1` is 100%).
 *
 * ⚠⚠ `clndr_data`'s grammar is the one `import/xerCalendar.ts` reads (`(0||CalendarData()(…))`),
 * with day numbers **1 = Sunday … 7 = Saturday** and exception dates as whole days since
 * **1899-12-30**, the scheduler's date epoch. Neither has been checked by opening this file in that
 * scheduler — the export's report already says so of the whole file.
 */

import type { Sheet } from "../../model/sheet";
import type { Resource } from "../../model/resource";
import type { ProjectCalendar } from "../../model/scheduleSettings";
import { toDayIndex, WEEKDAY_NAMES } from "../../model/dates";
import { calendarHours, personCalendarDef } from "../../model/resourceCalendar";
import { sheetCalendarsOf, workingTimes } from "./scheduleXmlResources";

/** Day 0 of XER's exception serials — 1899-12-30, as days since 1970-01-01. */
export const XER_DATE_EPOCH = toDayIndex("1899-12-30");

/** A date as an XER exception serial. */
export const xerSerial = (date: string): number => toDayIndex(date) - XER_DATE_EPOCH;

const hm = (t: string) => t.slice(0, 5);

/** One calendar as `clndr_data`. */
export function clndrData(def: ProjectCalendar): string {
  const shifts = (indent: string) =>
    workingTimes(def)
      .map((w, i) => `${indent}(0||${i}(s|${hm(w.from)}|f|${hm(w.to)})())`)
      .join("");
  const days = WEEKDAY_NAMES.map((d, i) =>
    def.workdays.includes(d) ? `(0||${i + 1}()(${shifts("")}))` : `(0||${i + 1}()())`,
  ).join("");
  const exceptions = (def.exceptions ?? [])
    .map((e, i) => (e.working ? `(0||${i}(d|${xerSerial(e.date)})(${shifts("")}))` : `(0||${i}(d|${xerSerial(e.date)})())`))
    .join("");
  return `(0||CalendarData()((0||DaysOfWeek()(${days}))(0||VIEW(ShowTotal|Y)())(0||Exceptions()(${exceptions}))))`;
}

export interface XerPeople {
  /** Extra `%R` value lists for the CALENDAR table, after the project's own. */
  calendarRows: (string | number)[][];
  /** RSRC rows: rsrc_id, rsrc_name, rsrc_short_name, rsrc_type, clndr_id. */
  resourceRows: (string | number)[][];
  /** TASKRSRC rows: taskrsrc_id, task_id, proj_id, rsrc_id, target_qty_per_hr, remain_qty_per_hr. */
  assignmentRows: (string | number)[][];
  counts: { resources: number; assignments: number; personCalendars: number; onSummaries: number };
}

/**
 * The people blocks, or `null` when the sheet assigns nobody.
 *
 * @param taskOf a row's activity id — summaries have none (they became WBS nodes).
 */
export function xerPeople(
  sheet: Sheet,
  taskOf: ReadonlyMap<string, number>,
  projectId: number,
  projectCalendarId: number,
  pool: readonly Resource[] = [],
): XerPeople | null {
  const resourceIds: string[] = [];
  for (const row of sheet.rows) {
    for (const a of sheet.assignments[String(row.id)] ?? []) if (!resourceIds.includes(a.resourceId)) resourceIds.push(a.resourceId);
  }
  if (resourceIds.length === 0) return null;

  const calendars = sheetCalendarsOf(sheet);
  const nameOf = (id: string) => pool.find((r) => r.id === id)?.name ?? id;
  const calendarRows: (string | number)[][] = [];
  const clndrOf = new Map<string, number>();
  for (const id of resourceIds) {
    const entry = sheet.resourceCalendars[id];
    if (!entry) continue;
    const def = personCalendarDef(id, entry, calendars, nameOf(id));
    const clndrId = projectCalendarId + calendarRows.length + 1;
    clndrOf.set(id, clndrId);
    const hours = calendarHours(def);
    calendarRows.push([clndrId, def.name, hours, hours * def.workdays.length, "N", "CA_Rsrc", clndrData(def)]);
  }

  const rsrcId = new Map(resourceIds.map((id, i) => [id, i + 1]));
  const resourceRows = resourceIds.map((id) => {
    const r = pool.find((p) => p.id === id);
    const type = r?.kind === "material" ? "RT_Mat" : r?.kind === "equipment" ? "RT_Equip" : "RT_Labor";
    return [rsrcId.get(id)!, nameOf(id), nameOf(id).slice(0, 20), type, clndrOf.get(id) ?? projectCalendarId];
  });

  const assignmentRows: (string | number)[][] = [];
  let onSummaries = 0;
  for (const row of sheet.rows) {
    const list = sheet.assignments[String(row.id)] ?? [];
    const task = taskOf.get(String(row.id));
    if (task === undefined) {
      onSummaries += list.length;
      continue;
    }
    for (const a of list) {
      const units = a.unitKind === "percent" ? a.units / 100 : a.unitKind === "headcount" ? a.units : 1;
      const q = Math.round(units * 10000) / 10000;
      assignmentRows.push([assignmentRows.length + 1, task, projectId, rsrcId.get(a.resourceId)!, q, q]);
    }
  }

  return {
    calendarRows,
    resourceRows,
    assignmentRows,
    counts: { resources: resourceIds.length, assignments: assignmentRows.length, personCalendars: calendarRows.length, onSummaries },
  };
}
