/**
 * Schedule XML's resources, their calendars and their assignments, read in — the inverse of
 * `export/scheduleXmlResources.ts` (§4.1's resource calendars, 0.6.5).
 *
 * - A resource's `CalendarUID` names its calendar. A calendar that is NOT a base calendar is that
 *   person's own: its `WeekDays` (where it states them) and its `Exceptions` become their calendar
 *   here, laid over the calendar it is based on.
 * - When it is based on the PROJECT's calendar, the person's calendar is stored as based on the
 *   project calendar, carrying only their own differences — as it was written. When it is based on
 *   another calendar, that calendar's week and exceptions are folded in, so what they work is what
 *   the file says (that other calendar is not otherwise brought across).
 * - `Units` is a fraction of one full-time unit; `1` is 100%.
 *
 * ⚠ The format's weekday numbers run 1 = Sunday … 7 = Saturday. A `WeekDay` with `DayType 0` and a
 * `TimePeriod` is the older way of writing an exception, and is read as one.
 */

import type { WeekdayName } from "../../model/dates";
import { WEEKDAY_NAMES } from "../../model/dates";
import type { ResourceKind } from "../../model/resource";
import type { ResourceCalendar } from "../../model/resourceCalendar";
import { datesBetween, mergeExceptions } from "../../model/resourceCalendar";
import type { ReportBuilder } from "../fidelity";
import {
  importedAssignment,
  importedResource,
  sameWeek,
  typicalHours,
  windowHours,
  workingWeekdays,
  type ImportedPeople,
} from "./importedPeople";

const localName = (n: string) => n.slice(n.lastIndexOf(":") + 1);

function kids(node: Element, tag: string): Element[] {
  const out: Element[] = [];
  const all = node.childNodes;
  for (let i = 0; i < all.length; i++) {
    const el = all[i] as Element;
    if (el.nodeType === 1 && localName(el.nodeName) === tag) out.push(el);
  }
  return out;
}
const kid = (node: Element | undefined, tag: string): Element | undefined => (node ? kids(node, tag)[0] : undefined);
const txt = (node: Element | undefined, tag: string): string | undefined => {
  const t = (kid(node, tag)?.textContent ?? "").trim();
  return t === "" ? undefined : t;
};

interface XmlCalendar {
  uid: string;
  isBase: boolean;
  baseUid: string | undefined;
  /** Hours by weekday, for the days this calendar STATES. */
  week: Map<WeekdayName, number>;
  exceptions: { date: string; working: boolean; note?: string }[];
}

/** The format's default exception names, written when a person gave none — not a note of theirs. */
const DEFAULT_NAMES = new Set(["Leave", "Working"]);

function readExceptionPeriod(
  from: string | undefined,
  to: string | undefined,
  working: boolean,
  name: string | undefined,
): { date: string; working: boolean; note?: string }[] {
  const a = /^(\d{4}-\d{2}-\d{2})/.exec(from ?? "")?.[1];
  const b = /^(\d{4}-\d{2}-\d{2})/.exec(to ?? "")?.[1] ?? a;
  if (!a || !b) return [];
  const dates = datesBetween(a, b);
  if (!Array.isArray(dates)) return [];
  const note = name && !(DEFAULT_NAMES.has(name) && (name === "Leave") !== working) ? name : undefined;
  return dates.map((date) => ({ date, working, ...(note ? { note } : {}) }));
}

function readCalendar(el: Element): XmlCalendar {
  const week = new Map<WeekdayName, number>();
  let exceptions: { date: string; working: boolean; note?: string }[] = [];
  for (const wd of kids(kid(el, "WeekDays") ?? el, "WeekDay")) {
    const type = Number(txt(wd, "DayType") ?? "-1");
    const working = txt(wd, "DayWorking") === "1";
    const windows = kids(kid(wd, "WorkingTimes") ?? wd, "WorkingTime").map((w) => ({
      from: txt(w, "FromTime") ?? "",
      to: txt(w, "ToTime") ?? "",
    }));
    if (type >= 1 && type <= 7) {
      week.set(WEEKDAY_NAMES[type - 1]!, working ? windowHours(windows) || 8 : 0);
    } else if (type === 0) {
      const tp = kid(wd, "TimePeriod");
      exceptions = mergeExceptions(exceptions, readExceptionPeriod(txt(tp, "FromDate"), txt(tp, "ToDate"), working, undefined));
    }
  }
  for (const ex of kids(kid(el, "Exceptions") ?? el, "Exception")) {
    const tp = kid(ex, "TimePeriod");
    exceptions = mergeExceptions(
      exceptions,
      readExceptionPeriod(txt(tp, "FromDate"), txt(tp, "ToDate"), txt(ex, "DayWorking") === "1", txt(ex, "Name")),
    );
  }
  return {
    uid: txt(el, "UID") ?? "",
    isBase: txt(el, "IsBaseCalendar") === "1",
    baseUid: txt(el, "BaseCalendarUID"),
    week,
    exceptions,
  };
}

/** The format's resource `Type` → ours. `2` (a cost resource) has no equivalent and is `null`. */
function kindOf(type: string | undefined): ResourceKind | null {
  if (type === "0") return "material";
  if (type === "2") return null;
  return "person";
}

/**
 * The people in a Schedule XML document.
 *
 * @param taskRow a task UID → the row id it became.
 * @param noResourceUid the format's "no resource" placeholder, whose assignments assign nobody.
 */
export function readScheduleXmlPeople(
  root: Element,
  taskRow: (taskUid: string) => string | undefined,
  noResourceUid: string,
  rb: ReportBuilder,
): ImportedPeople {
  const people: ImportedPeople = { resources: [], assignments: {}, resourceCalendars: {} };
  // ⚠ No early return when the file lists no resources: its assignments may still name some, and
  // each of those is a loss to report, not a silence.
  const resourcesEl = kid(root, "Resources");

  const calendars = new Map<string, XmlCalendar>();
  for (const el of kids(kid(root, "Calendars") ?? root, "Calendar")) {
    const c = readCalendar(el);
    if (c.uid) calendars.set(c.uid, c);
  }
  const projectUid = txt(root, "CalendarUID");
  const project = projectUid ? calendars.get(projectUid) : undefined;
  /**
   * ⚠ Two different "project weeks". The FILE's project calendar fills in the days a person's own
   * calendar does not state — that is what the file says they work. But the imported schedule runs
   * on the built-in Monday-to-Friday, eight hours (the project calendar is reported as not carried),
   * so a person's week and hours are stored wherever they differ from THAT.
   */
  const MON_FRI: WeekdayName[] = ["monday", "tuesday", "wednesday", "thursday", "friday"];
  const fileWeek: ReadonlyMap<WeekdayName, number> =
    project && project.week.size > 0 ? project.week : new Map(WEEKDAY_NAMES.map((d) => [d, MON_FRI.includes(d) ? 8 : 0]));

  const byUid = new Map<string, string>();
  const costUids = new Set<string>();
  let costResources = 0;
  for (const el of resourcesEl ? kids(resourcesEl, "Resource") : []) {
    const uid = txt(el, "UID");
    if (!uid || uid === "0" || uid === noResourceUid) continue;
    const kind = kindOf(txt(el, "Type"));
    if (!kind) {
      costResources++;
      costUids.add(uid);
      continue;
    }
    const resource = importedResource(txt(el, "Name") ?? `Resource ${uid}`, kind);
    people.resources.push(resource);
    byUid.set(uid, resource.id);

    const own = calendars.get(txt(el, "CalendarUID") ?? "");
    if (!own || own.isBase || kind === "material") continue;
    const base = own.baseUid ? calendars.get(own.baseUid) : undefined;
    const onProject = !base || base.uid === projectUid;
    // The week: the person's own days where stated, else their base's, else the file's project's.
    const week = new Map<WeekdayName, number>(fileWeek);
    if (!onProject) for (const [d, h] of base!.week) week.set(d, h);
    for (const [d, h] of own.week) week.set(d, h);
    const entry: ResourceCalendar = {
      baseCalendarId: null,
      exceptions: onProject ? own.exceptions : mergeExceptions(base!.exceptions, own.exceptions),
    };
    const days = workingWeekdays(week);
    if (days.length > 0 && !sameWeek(days, MON_FRI)) entry.workdays = days;
    const hours = typicalHours(week);
    if (hours !== null && hours !== 8) entry.hoursPerDay = hours;
    if (entry.exceptions.length === 0 && entry.workdays === undefined && entry.hoursPerDay === undefined) continue;
    people.resourceCalendars[resource.id] = entry;
  }

  let assignments = 0;
  let unplaced = 0;
  let unknown = 0;
  for (const el of kids(kid(root, "Assignments") ?? root, "Assignment")) {
    const uid = txt(el, "ResourceUID") ?? "";
    const resourceId = byUid.get(uid);
    if (!resourceId) {
      // The placeholder assigns nobody and a cost resource is already reported; anything else names
      // a resource the file does not list, and is a loss.
      if (uid !== "" && uid !== "0" && uid !== noResourceUid && !costUids.has(uid)) unknown++;
      continue;
    }
    const rowId = taskRow(txt(el, "TaskUID") ?? "");
    if (!rowId) {
      unplaced++;
      continue;
    }
    const units = Number(txt(el, "Units") ?? "1");
    (people.assignments[rowId] ??= []).push(importedAssignment(resourceId, (Number.isFinite(units) ? units : 1) * 100));
    assignments++;
  }

  if (people.resources.length) rb.carried("resource", people.resources.length);
  if (assignments) rb.carried("assignment", assignments);
  const calendarsCarried = Object.keys(people.resourceCalendars).length;
  if (calendarsCarried) rb.carried("resource calendar", calendarsCarried);
  if (costResources) rb.dropped("cost resource", "a resource that is only a cost has no equivalent", costResources);
  if (unplaced + unknown) {
    rb.dropped("assignment", "names a task or a resource that is not in this file", unplaced + unknown);
  }
  return people;
}
