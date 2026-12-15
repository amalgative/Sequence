/**
 * XER's resources, their calendars and their assignments, read in — §4.1's resource calendars
 * (0.6.5). The inverse of `export/xerResources.ts`.
 *
 * - `RSRC` → resources: `RT_Mat` a material, `RT_Equip` equipment, anything else a person.
 * - A resource whose `clndr_id` names a calendar other than the project's gets a calendar of its
 *   own here: the week and exceptions read from that calendar's `clndr_data`, and its day length.
 *   An XER resource calendar stands alone, so the whole of it is carried, holidays included.
 * - `TASKRSRC` → assignments, `target_qty_per_hr` (else `remain_qty_per_hr`) as a fraction of one
 *   full-time unit.
 *
 * ⚠ Exception dates are whole days since 1899-12-30 (`XER_DATE_EPOCH`); an exception with a shift
 * inside it is a WORKING day, one without is a day off.
 */

import { fromDayIndex, WEEKDAY_NAMES, type WeekdayName } from "../../model/dates";
import type { ResourceKind } from "../../model/resource";
import type { ResourceCalendar } from "../../model/resourceCalendar";
import { mergeExceptions } from "../../model/resourceCalendar";
import type { ReportBuilder } from "../fidelity";
import { rowsOf, type XerDocument } from "./xerTokens";
import { balancedAfter, hoursPerDayOf, parseClndrData, topLevelBlocks } from "./xerCalendar";
import { importedAssignment, importedResource, sameWeek, workingWeekdays, type ImportedPeople } from "./importedPeople";

/** Day 0 of XER's exception serials, 1899-12-30, as days since 1970-01-01. ⚠ The exporter's constant. */
const EPOCH = -25569;

/** The exceptions in a `clndr_data` blob, decoded. */
export function clndrExceptions(data: string | undefined): { date: string; working: boolean }[] {
  if (!data) return [];
  const body = balancedAfter(data, "Exceptions");
  if (body === null) return [];
  const out: { date: string; working: boolean }[] = [];
  for (const [, block] of topLevelBlocks(body)) {
    const m = /d\|(\d+)/.exec(block);
    if (!m) continue;
    out.push({ date: fromDayIndex(EPOCH + Number(m[1])), working: /s\|\d{2}:\d{2}/.test(block) });
  }
  return out;
}

function kindOf(type: string | undefined): ResourceKind {
  if (type === "RT_Mat") return "material";
  if (type === "RT_Equip") return "equipment";
  return "person";
}

/**
 * @param taskRow an XER `task_id` → the row id it became (activities only).
 * @param projectClndrId the project's own calendar, which a resource on it does not need restated.
 */
export function readXerPeople(
  doc: XerDocument,
  taskRow: (taskId: string) => string | undefined,
  projectClndrId: string | undefined,
  rb: ReportBuilder,
): ImportedPeople {
  const people: ImportedPeople = { resources: [], assignments: {}, resourceCalendars: {} };
  const rsrc = rowsOf(doc, "RSRC");
  if (rsrc.length === 0) return people;
  const calendars = new Map(rowsOf(doc, "CALENDAR").map((c) => [c.clndr_id, c]));
  const projectWeek: WeekdayName[] = ["monday", "tuesday", "wednesday", "thursday", "friday"];

  const byId = new Map<string, string>();
  for (const r of rsrc) {
    if (!r.rsrc_id) continue;
    const kind = kindOf(r.rsrc_type);
    const resource = importedResource(r.rsrc_name || r.rsrc_short_name || `Resource ${r.rsrc_id}`, kind);
    people.resources.push(resource);
    byId.set(r.rsrc_id, resource.id);

    const cal = r.clndr_id && r.clndr_id !== projectClndrId ? calendars.get(r.clndr_id) : undefined;
    if (!cal || kind === "material") continue;
    const parsed = parseClndrData(cal.clndr_data);
    const entry: ResourceCalendar = {
      baseCalendarId: null,
      exceptions: mergeExceptions([], clndrExceptions(cal.clndr_data)),
    };
    if (parsed) {
      // XER's day numbers: 1 = Sunday … 7 = Saturday, our order exactly.
      const week = new Map<WeekdayName, number>(WEEKDAY_NAMES.map((d, i) => [d, parsed.hoursByDay.get(i + 1) ?? 0]));
      const days = workingWeekdays(week);
      if (days.length > 0 && !sameWeek(days, projectWeek)) entry.workdays = days;
    }
    const hours = hoursPerDayOf(cal).hours;
    if (Number.isFinite(hours) && hours > 0 && hours !== 8) entry.hoursPerDay = hours;
    if (entry.exceptions.length === 0 && entry.workdays === undefined && entry.hoursPerDay === undefined) continue;
    people.resourceCalendars[resource.id] = entry;
  }

  let assignments = 0;
  let unplaced = 0;
  for (const a of rowsOf(doc, "TASKRSRC")) {
    const resourceId = byId.get(a.rsrc_id ?? "");
    if (!resourceId) continue;
    const rowId = taskRow(a.task_id ?? "");
    if (!rowId) {
      unplaced++;
      continue;
    }
    const raw = a.target_qty_per_hr || a.remain_qty_per_hr;
    const q = raw ? Number(raw) : 1;
    (people.assignments[rowId] ??= []).push(importedAssignment(resourceId, (Number.isFinite(q) ? q : 1) * 100));
    assignments++;
  }

  rb.carried("resource", people.resources.length);
  if (assignments) rb.carried("assignment", assignments);
  const calendarsCarried = Object.keys(people.resourceCalendars).length;
  if (calendarsCarried) rb.carried("resource calendar", calendarsCarried);
  if (unplaced) rb.dropped("assignment", "names an activity that is not in this file", unplaced);
  return people;
}
