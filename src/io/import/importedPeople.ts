/**
 * The people an imported schedule brings with it — resources, their assignments and their own
 * calendars (§4.1, §7) — in the one shape both importers hand back.
 *
 * ⚠ The resources are NEW pool entries with freshly minted ids; the sheet's assignments and
 * resource calendars name those ids. The pool is the workspace's, so whoever runs the import decides
 * whether a name already in the pool is the same person — `adoptImportedPeople` is that decision,
 * made by name and kind, and it renames the sheet's references to match.
 */

import { ResourceSchema, type Resource, type ResourceKind } from "../../model/resource";
import { AssignmentSchema, type AssignmentsByRow } from "../../model/assignment";
import type { ResourceCalendarsByResource } from "../../model/resourceCalendar";
import { newId } from "../../model/ids";
import { WEEKDAY_NAMES, type WeekdayName } from "../../model/dates";
import type { Sheet } from "../../model/sheet";

export interface ImportedPeople {
  resources: Resource[];
  assignments: AssignmentsByRow;
  resourceCalendars: ResourceCalendarsByResource;
}

/** A resource for the pool, by the name and kind the file gives. */
export function importedResource(name: string, kind: ResourceKind): Resource {
  return ResourceSchema.parse({ id: newId("resource"), kind, name: name.trim() || "Unnamed resource" });
}

/** One assignment, units in percent of one full-time unit. */
export function importedAssignment(resourceId: string, percent: number) {
  return AssignmentSchema.parse({
    id: newId("assignment"),
    resourceId,
    units: Number.isFinite(percent) && percent >= 0 ? Math.round(percent * 100) / 100 : 100,
  });
}

/** A day's hours from `HH:MM[:SS]` windows; an end at or before its start runs past midnight. */
export function windowHours(windows: readonly { from: string; to: string }[]): number {
  let minutes = 0;
  for (const w of windows) {
    const a = /^(\d{1,2}):(\d{2})/.exec(w.from);
    const b = /^(\d{1,2}):(\d{2})/.exec(w.to);
    if (!a || !b) continue;
    const s = Number(a[1]) * 60 + Number(a[2]);
    const e = Number(b[1]) * 60 + Number(b[2]);
    minutes += e > s ? e - s : e + 1440 - s;
  }
  return minutes / 60;
}

/** The commonest working day's hours — a five-day week with a short Friday is still an 8-hour week. */
export function typicalHours(hoursByDay: ReadonlyMap<WeekdayName, number>): number | null {
  const counts = new Map<number, number>();
  for (const h of hoursByDay.values()) if (h > 0) counts.set(h, (counts.get(h) ?? 0) + 1);
  let best: number | null = null;
  let n = 0;
  for (const [h, c] of counts) if (c > n || (c === n && best !== null && h > best)) [best, n] = [h, c];
  return best;
}

/** The weekdays a calendar works, in our order. */
export const workingWeekdays = (hoursByDay: ReadonlyMap<WeekdayName, number>): WeekdayName[] =>
  WEEKDAY_NAMES.filter((d) => (hoursByDay.get(d) ?? 0) > 0);

/** Same weekdays, whatever the order. */
export const sameWeek = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((d) => b.includes(d));

/** Lay an import's people onto its sheet — assignments, their calendars, and resourcing switched on. */
export function withPeople(sheet: Sheet, people: ImportedPeople): Sheet {
  if (people.resources.length === 0) return sheet;
  return {
    ...sheet,
    assignments: { ...sheet.assignments, ...people.assignments },
    resourceCalendars: { ...sheet.resourceCalendars, ...people.resourceCalendars },
    // §7.2 — a programme that arrives resourced is resourced.
    resourcingEnabled: sheet.resourcingEnabled || Object.keys(people.assignments).length > 0,
  };
}

/**
 * Put an import's people into the pool — a pool entry with the same NAME and KIND is taken to be
 * the same person, and the sheet's assignments and calendars are renamed to its id; anyone else is
 * added. Returns the sheet to open and how many were matched and added.
 *
 * ⚠ Matching by name is the only key two products share; an id from another scheduler means nothing
 * here. A pool with two people of one name matches the FIRST — the same rule the actions use when a
 * person is named rather than given by id.
 */
export function adoptImportedPeople(
  sheet: Sheet,
  resources: readonly Resource[],
  pool: readonly Resource[],
  add: (kind: ResourceKind, name: string) => Resource,
): { sheet: Sheet; matched: number; added: number } {
  if (resources.length === 0) return { sheet, matched: 0, added: 0 };
  const rename = new Map<string, string>();
  let matched = 0;
  let added = 0;
  for (const r of resources) {
    const same = pool.find((p) => p.name === r.name && p.kind === r.kind);
    if (same) {
      rename.set(r.id, same.id);
      matched++;
    } else {
      rename.set(r.id, add(r.kind, r.name).id);
      added++;
    }
  }
  const id = (x: string) => rename.get(x) ?? x;
  const assignments: AssignmentsByRow = {};
  for (const [rowId, list] of Object.entries(sheet.assignments)) {
    assignments[rowId] = list.map((a) => ({ ...a, resourceId: id(a.resourceId) }));
  }
  const resourceCalendars: ResourceCalendarsByResource = {};
  for (const [rid, c] of Object.entries(sheet.resourceCalendars)) resourceCalendars[id(rid)] = c;
  return { sheet: { ...sheet, assignments, resourceCalendars }, matched, added };
}
