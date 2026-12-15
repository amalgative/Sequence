/**
 * Schedule XML import — `spec.md` §17.1, ROADMAP 3.10.
 *
 * "Tasks, hierarchy, logic with lag, calendars, constraints, baselines,
 * resources, assignments, costs."
 *
 * This is the format that actually carries a *programme* rather than a table:
 * it has logic, so an imported file exercises the engine rather than the
 * importer. XML over `.mpp` because `.mpp` is a closed binary and the scheduler
 * that writes both has exported this schema since 2003.
 *
 * **Three Schedule XML encodings are traps**, and each has cost somebody a schedule:
 *
 * 1. `Duration` is ISO-8601 (`PT40H0M0S`) measured in **hours**, so it depends
 *    on the calendar's hours-per-day. Reading `40H` as 40 days is a five-fold
 *    error that still produces plausible-looking dates.
 * 2. `LinkLag` is in **tenths of a minute**, always — regardless of what
 *    `LagFormat` says it should be *displayed* as. A "2 day" lag arrives as
 *    9600. Reading it as 9600 of anything is catastrophic. ⚠ The one thing
 *    `LagFormat` DOES change is which minutes: an ELAPSED format (`8` = `ed`)
 *    counts calendar minutes, so `1ed` arrives as 14400 whatever the calendar.
 * 3. `Type` on a predecessor link is **0=FF, 1=FS, 2=SF, 3=SS**. It is not
 *    alphabetical and it is not the order anyone would guess.
 */

import { createColumn, createRow, createScheduleSheet } from "../../model/factory";
import { orderBetween } from "../../model/order";
import type { Row, ScheduleSystemColumn, Sheet } from "../../model";
import type { ConstraintType, RelationshipType } from "../../model";
import { encodeLink } from "../../model/predecessorCell";
import { formatSplits, type TaskSplit } from "../../model/splitCell";
import { dayOfWeek, toDayIndex, type DayIndex } from "../../model/dates";
import { ReportBuilder, type FidelityReport } from "../fidelity";
import type { Resource } from "../../model/resource";
import { readScheduleXmlPeople } from "./scheduleXmlResources";
import { withPeople } from "./importedPeople";
import { inferPattern } from "../../model/recurrence";
import { MONDAY_TO_FRIDAY, worksOn } from "../../model/resourceCalendar";

export type XmlParser = (source: string) => Document;

/**
 * Schedule XML's link `Type` codes. Not alphabetical, not guessable.
 *
 * ⚠⚠ **EXPORTED so `export/scheduleXml.ts` can INVERT it rather than re-declare it.**
 * A second copy of a mapping nobody can derive from first principles is how the
 * two halves of a round trip come to disagree — `export/csv.ts`'s header records
 * the same reasoning about `rowDetailFields`. `scheduleXmlRoundTrip.test.ts` asserts the
 * inversion is total in both directions.
 */
export const LINK_TYPES: Record<string, RelationshipType> = {
  "0": "FF",
  "1": "FS",
  "2": "SF",
  "3": "SS",
};

/** Schedule XML's `ConstraintType` codes. ⚠ Exported to be inverted — see `LINK_TYPES`. */
export const CONSTRAINTS: Record<string, ConstraintType | null> = {
  "0": null, // As Soon As Possible — our default, so nothing to write
  "1": "alap",
  "2": "mustStartOn",
  "3": "mustFinishOn",
  "4": "startNoEarlierThan",
  "5": "startNoLaterThan",
  "6": "finishNoEarlierThan",
  "7": "finishNoLaterThan",
};

/**
 * A node name without its namespace prefix — everything after the LAST colon.
 *
 * ⚠ It was `nodeName.replace(/^.*:/, "")` inline, which is the same answer (`.*` is greedy) at a
 * regex per element per lookup: on a 5,000-task file those two helpers were half the import
 * (2026-10-02). A node name cannot hold a newline, so `.` never stopped short.
 */
function localName(nodeName: string): string {
  const at = nodeName.lastIndexOf(":");
  return at < 0 ? nodeName : nodeName.slice(at + 1);
}

function text(node: Element | null | undefined, tag: string): string | undefined {
  if (!node) return undefined;
  const kids = node.childNodes;
  for (let i = 0, n = kids.length; i < n; i++) {
    const el = kids[i] as Element;
    if (el.nodeType === 1 && localName(el.nodeName) === tag) {
      return (el.textContent ?? "").trim() || undefined;
    }
  }
  return undefined;
}

function children(node: Element | Document, tag: string): Element[] {
  const all = node.getElementsByTagName("*");
  const out: Element[] = [];
  for (let i = 0, n = all.length; i < n; i++) {
    const el = all[i]!;
    if (localName(el.nodeName) === tag) out.push(el);
  }
  return out;
}

/** `PT40H0M0S` → hours. Schedule XML writes durations in hours regardless of display. */
export function parseIsoDurationHours(iso: string | undefined): number | null {
  if (!iso) return null;
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(iso.trim());
  if (!m) return null;
  const [, d, h, min, s] = m;
  return (Number(d ?? 0) * 24) + Number(h ?? 0) + Number(min ?? 0) / 60 + Number(s ?? 0) / 3600;
}

/** Schedule XML timestamps are `2026-01-05T08:00:00`; we keep the date only. */
function dateOnly(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(v.trim());
  return m ? m[1] : undefined;
}

/**
 * `LinkLag` is in TENTHS OF A MINUTE, always. `LagFormat` only says how the
 * writing scheduler shows it. A two-day lag on an 8-hour calendar arrives as 9600.
 */
export function lagToDays(linkLag: string | undefined, hoursPerDay: number): number {
  const tenths = Number(linkLag ?? 0);
  if (!Number.isFinite(tenths) || tenths === 0) return 0;
  const hours = tenths / 10 / 60;
  return Math.round((hours / hoursPerDay) * 100) / 100;
}

/**
 * Schedule XML `LagFormat` codes that count ELAPSED time — `em`, `eh`, `ed`, `ew`, `emo`, and the same five
 * marked estimated (`36`–`44`). A lag in one of these ignores calendars, which is exactly our
 * elapsed lag (`+3ed`, §4.4).
 *
 * ⚠ Elapsed PERCENT (`20`, `52`) is not here: a percentage lag is not read at all yet.
 */
export const ELAPSED_LAG_FORMATS: ReadonlySet<string> = new Set(["4", "6", "8", "10", "12", "36", "38", "40", "42", "44"]);

/** The elapsed `ed` format — what an elapsed lag is written as. */
export const ELAPSED_DAYS_LAG_FORMAT = "8";

/**
 * An ELAPSED `LinkLag` → calendar days: tenths of a CALENDAR minute, so 14400 is one day whatever
 * the calendar's hours. Reading it through hours-per-day would make `1ed` three working days on an
 * 8-hour calendar.
 */
export function elapsedLagToDays(linkLag: string | undefined): number {
  const tenths = Number(linkLag ?? 0);
  if (!Number.isFinite(tenths) || tenths === 0) return 0;
  return Math.round((tenths / 10 / 60 / 24) * 100) / 100;
}

/**
 * The format's placeholder resource — an assignment to it assigns nobody. The writing scheduler
 * gives every unresourced task one, and that assignment is where the task's timephased work lives.
 */
export const NO_RESOURCE_UID = "-65535";

/**
 * `TimephasedData` types that are WORK on the task as scheduled: `1` remaining work and `2` actual
 * work, on an assignment. ⚠ The baseline types (`4` and up) are an older plan of the same task, so
 * a gap in one of them is not a pause in this one.
 */
export const WORK_TIMEPHASED_TYPES: ReadonlySet<string> = new Set(["1", "2"]);

/** `08:00:00` → 480; anything unreadable → `fallback`. */
function minuteOfDayOr(v: string | undefined, fallback: number): number {
  const m = /^(\d{1,2}):(\d{2})/.exec((v ?? "").trim());
  if (!m) return fallback;
  const minute = Number(m[1]) * 60 + Number(m[2]);
  return minute < 1440 ? minute : fallback;
}

/** `2026-01-05T08:00:00` → minutes since the epoch (day and time together); `null` if unreadable. */
function minutesAt(v: string | undefined): number | null {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}))?/.exec((v ?? "").trim());
  if (!m) return null;
  return toDayIndex(m[1]!) * 1440 + (m[2] ? Number(m[2]) * 60 + Number(m[3]) : 0);
}

/** Saturday and Sunday — not working days on the calendar an imported task is scheduled on. */
const weekend = (d: DayIndex) => {
  const wd = dayOfWeek(d);
  return wd === 0 || wd === 6;
};

/**
 * The WORKING days one stretch of timephased work touches — a day counts when the stretch overlaps
 * its working hours (`dayStart`–`dayEnd`, the file's own default working day).
 *
 * ⚠⚠ **Overlap, not the dates' calendar days.** The writing scheduler ends a stretch at the START
 * of the next working day as often as at the end of its own last one (`…T08:00:00` rather than
 * `…T17:00:00` the day before), so reading a finish's DATE would add a day of work that is not
 * there — and close the pause that follows it by one.
 * ⚠ Monday to Friday: the calendar every imported task is scheduled on (the report's calendar
 * entry says so), so a pause is counted in the days the schedule will lay it in.
 */
export function daysWorked(start: string | undefined, finish: string | undefined, dayStart = 8 * 60, dayEnd = 17 * 60): DayIndex[] {
  const a = minutesAt(start);
  const b = minutesAt(finish);
  if (a === null || b === null || b <= a) return [];
  const out: DayIndex[] = [];
  for (let d = Math.floor(a / 1440); d <= Math.floor(b / 1440); d++) {
    if (weekend(d)) continue;
    if (a < d * 1440 + dayEnd && b > d * 1440 + dayStart) out.push(d);
  }
  return out;
}

/**
 * The pauses in a task's worked days: each run of WORKING days with no work, between two days that
 * have some, is one pause — `after` the days worked before it, lasting the run. A task worked
 * straight through has none.
 *
 * ⚠ The GAP is what is read, not a zero-valued record: the writing scheduler marks a pause with a
 * stretch of zero work, but a file that simply leaves the stretch out says the same thing.
 */
export function pausesIn(days: ReadonlySet<DayIndex>): TaskSplit[] {
  const sorted = [...days].sort((x, y) => x - y);
  if (sorted.length < 2) return [];
  const out: TaskSplit[] = [];
  let done = 0;
  let idle = 0;
  for (let d = sorted[0]!; d <= sorted[sorted.length - 1]!; d++) {
    if (weekend(d)) continue;
    if (days.has(d)) {
      if (idle > 0) out.push({ after: done, days: idle });
      idle = 0;
      done++;
    } else {
      idle++;
    }
  }
  return out;
}

export interface ScheduleXmlImportOptions {
  parser?: XmlParser;
  /** Overrides the calendar's hours-per-day when the file does not state one. */
  hoursPerDay?: number;
}

export function importScheduleXml(
  xml: string,
  options: ScheduleXmlImportOptions = {},
): { sheet: Sheet; report: FidelityReport; resources: Resource[] } {
  const rb = new ReportBuilder("Schedule XML");
  const parse: XmlParser =
    options.parser ??
    ((s) => new (globalThis as { DOMParser: new () => DOMParser }).DOMParser().parseFromString(s, "text/xml"));
  const doc = parse(xml);

  const root = doc.documentElement;
  if (!root || root.nodeName.replace(/^.*:/, "") !== "Project") {
    throw new Error("That is not a schedule XML file — the root element is not <Project>.");
  }

  const projectName = text(root, "Name") ?? "Imported schedule";
  const hoursPerDay = options.hoursPerDay ?? (Number(text(root, "HoursPerDay") ?? "") || 8);

  const sheet = createScheduleSheet(projectName);
  // ⛔ The project's own <StartDate> — without it every import began on the app's default
  //    (2026-01-05). Said in the report either way. See the same note in `xer.ts`.
  const startDate = /^(\d{4}-\d{2}-\d{2})/.exec(text(root, "StartDate") ?? "")?.[1];
  if (startDate) {
    sheet.schedule = { ...sheet.schedule, projectStart: startDate };
    rb.preserved("project start", `${startDate}, from the file's project start`);
  } else {
    rb.approximated("project start", `the file gives none — the schedule starts on ${sheet.schedule.projectStart}`);
  }
  const sysId = (s: ScheduleSystemColumn) => sheet.columns.find((c) => c.system === s)?.id;
  const nameId = sheet.columns[0].id;

  // Schedule XML task UID → our row, so links can be resolved after every row exists.
  const byUid = new Map<string, Row>();
  const rows: Row[] = [];
  const milestones = new Set<Row>();
  const levels: number[] = [];
  /**
   * The running sibling key (`plan.md` D14) — see `csv.ts` for the reasoning. It
   * survives the OutlineLevel pass below for the same reason: re-parenting never
   * changes the relative array order of two rows, so keys that increase across the
   * flat list increase within every group it becomes.
   */
  let prevOrder: string | null = null;

  /** Rows the file flags `<Recurring>1</Recurring>`, and each row's scheduled start as the file gives it. */
  const recurringRows = new Set<Row>();
  const fileStart = new Map<Row, string>();
  const notesCol = createColumn("Notes", "text", { width: 200 });
  let usedNotes = false;

  const taskEls = children(root, "Task");
  for (const el of taskEls) {
    const uid = text(el, "UID");
    const name = text(el, "Name");
    // The writing scheduler puts a UID 0 project-summary row with no name. It is not a task.
    if (!uid || uid === "0" || !name) continue;

    const cells: Record<string, unknown> = { [nameId]: name };

    const isMilestone = text(el, "Milestone") === "1";
    const hours = parseIsoDurationHours(text(el, "Duration"));
    const durId = sysId("duration");
    if (durId) {
      const days = isMilestone ? 0 : hours === null ? 1 : Math.round((hours / hoursPerDay) * 100) / 100;
      cells[durId] = `${days}d`;
    }

    // Dates are carried as ACTUALS or manual dates only where the file says so —
    // otherwise the engine recomputes them, which is the point (A5). Importing
    // the source scheduler's computed dates as authored values would freeze the schedule.
    const aStart = dateOnly(text(el, "ActualStart"));
    const aFinish = dateOnly(text(el, "ActualFinish"));
    if (aStart && sysId("actualStart")) cells[sysId("actualStart")!] = aStart;
    if (aFinish && sysId("actualFinish")) cells[sysId("actualFinish")!] = aFinish;

    const manual = text(el, "Manual") === "1";
    if (manual) {
      const s = dateOnly(text(el, "Start"));
      const f = dateOnly(text(el, "Finish"));
      if (s && sysId("start")) cells[sysId("start")!] = s;
      if (f && sysId("finish")) cells[sysId("finish")!] = f;
      if (sysId("scheduling")) cells[sysId("scheduling")!] = "manual";
      rb.carried("manually scheduled task");
    }

    const pct = Number(text(el, "PercentComplete") ?? "0");
    if (pct > 0 && sysId("percentCompleteDuration")) {
      cells[sysId("percentCompleteDuration")!] = pct / 100;
    }

    const ct = text(el, "ConstraintType");
    const mapped = ct ? CONSTRAINTS[ct] : null;
    if (mapped) {
      if (sysId("constraint")) cells[sysId("constraint")!] = mapped;
      const cd = dateOnly(text(el, "ConstraintDate"));
      if (cd && sysId("constraintDate")) cells[sysId("constraintDate")!] = cd;
      rb.carried("constraint");
    } else if (ct && ct !== "0" && !mapped) {
      rb.dropped("constraint", `Schedule XML constraint type ${ct} has no equivalent`);
    }

    const notes = text(el, "Notes");
    if (notes) {
      cells[notesCol.id] = notes;
      usedNotes = true;
    }

    prevOrder = orderBetween(prevOrder, null);
    const row = createRow(cells, null, prevOrder);
    if (isMilestone) milestones.add(row);
    if (text(el, "Recurring") === "1") recurringRows.add(row);
    const scheduledStart = dateOnly(text(el, "Start"));
    if (scheduledStart) fileStart.set(row, scheduledStart);
    rows.push(row);
    levels.push(Math.max(0, Number(text(el, "OutlineLevel") ?? "1") - 1));
    byUid.set(uid, row);
  }

  // Hierarchy from OutlineLevel, applied once every row exists.
  const stack: string[] = [];
  rows.forEach((row, i) => {
    const d = levels[i];
    stack.length = Math.min(stack.length, d);
    row.parentId = (d > 0 ? (stack[d - 1] ?? null) : null) as Row["parentId"];
    stack[d] = row.id;
  });

  /**
   * Recurring tasks (0.6.5). The format flags the summary and carries no pattern, so the pattern is
   * worked out from its occurrences' dates (`inferPattern`) — each one's Start No Earlier Than date,
   * else its scheduled start. A series that fits no pattern stays an ordinary summary with its tasks,
   * and the report says so rather than inventing a rhythm.
   */
  const recurrences: Sheet["recurrences"] = {};
  if (recurringRows.size > 0) {
    const constraintId = sysId("constraint");
    const constraintDateId = sysId("constraintDate");
    const durationId = sysId("duration");
    let unread = 0;
    for (const summary of recurringRows) {
      const kids = rows.filter((r) => r.parentId === summary.id);
      const dated = kids
        .map((k) => {
          const snet = constraintId && k.cells[constraintId] === "startNoEarlierThan" && constraintDateId ? k.cells[constraintDateId] : null;
          return { row: k, date: typeof snet === "string" ? snet : (fileStart.get(k) ?? null) };
        })
        .filter((k): k is { row: Row; date: string } => k.date !== null)
        .sort((a, b) => a.date.localeCompare(b.date));
      const duration = durationId && kids[0] ? String(kids[0].cells[durationId] ?? "1d") : "1d";
      const pattern = dated.length === kids.length ? inferPattern(dated.map((k) => k.date), duration, (d) => worksOn(MONDAY_TO_FRIDAY, d)) : null;
      if (!pattern) {
        unread++;
        continue;
      }
      recurrences[summary.id] = { ...pattern, occurrences: dated.map((k) => String(k.row.id)) };
    }
    if (Object.keys(recurrences).length) rb.carried("recurring task", Object.keys(recurrences).length);
    if (unread) {
      rb.approximated(
        "recurring task",
        "Its occurrences are imported as ordinary tasks under it, but their dates fit no daily, weekly or monthly pattern, so it does not repeat here.",
        unread,
      );
    }
  }

  // Logic, second pass — a link can point forwards in the file.
  const predId = sysId("predecessors");
  let links = 0;
  let leads = 0;
  let elapsedLags = 0;
  if (predId) {
    taskEls.forEach((el) => {
      const uid = text(el, "UID");
      const row = uid ? byUid.get(uid) : undefined;
      if (!row) return;
      const encoded: string[] = [];
      for (const link of children(el, "PredecessorLink")) {
        const fromUid = text(link, "PredecessorUID");
        const from = fromUid ? byUid.get(fromUid) : undefined;
        if (!from) {
          rb.dropped("relationship", `predecessor UID ${fromUid} is not a task in this file`);
          continue;
        }
        const type = LINK_TYPES[text(link, "Type") ?? "1"] ?? "FS";
        const elapsed = ELAPSED_LAG_FORMATS.has((text(link, "LagFormat") ?? "").trim());
        const lagDays = elapsed ? elapsedLagToDays(text(link, "LinkLag")) : lagToDays(text(link, "LinkLag"), hoursPerDay);
        if (lagDays < 0) leads++;
        if (elapsed && lagDays !== 0) elapsedLags++;
        encoded.push(encodeLink({ from: from.id, type, lagDays, ...(elapsed ? { lagElapsed: true } : {}) }));
        links++;
      }
      if (encoded.length) row.cells[predId] = encoded;
    });
  }
  if (links) rb.carried("relationship", links);
  if (elapsedLags) rb.carried("elapsed lag", elapsedLags);
  if (leads) {
    rb.approximated("lead (negative lag)", "carried as written; DCMA check 2 counts these", leads);
  }

  /**
   * Split tasks (§4.2). The format has no "pause" field: a task's work is laid out in its
   * assignments' `TimephasedData` — stretches of work, each with a start, a finish and an amount —
   * and a split is a stretch of WORKING time with no work in it. So the pauses are read back from
   * the days actually worked, into the row's Splits cell, counted in working days from the work
   * (the cell's own terms, so the pause travels with the task when its dates move).
   */
  const splitsId = sysId("splits");
  const assignmentEls = children(root, "Assignment");
  if (splitsId) {
    const dayStart = minuteOfDayOr(text(root, "DefaultStartTime"), 8 * 60);
    const dayEnd = minuteOfDayOr(text(root, "DefaultFinishTime"), 17 * 60);
    const worked = new Map<Row, Set<DayIndex>>();
    for (const a of assignmentEls) {
      const row = byUid.get(text(a, "TaskUID") ?? "");
      if (!row) continue;
      const days = worked.get(row) ?? new Set<DayIndex>();
      for (const td of children(a, "TimephasedData")) {
        if (!WORK_TIMEPHASED_TYPES.has(text(td, "Type") ?? "")) continue;
        if (!((parseIsoDurationHours(text(td, "Value")) ?? 0) > 0)) continue;
        for (const d of daysWorked(text(td, "Start"), text(td, "Finish"), dayStart, dayEnd)) days.add(d);
      }
      worked.set(row, days);
    }
    const parents = new Set(rows.map((r) => r.parentId).filter((p) => p !== null));
    let split = 0;
    for (const [row, days] of worked) {
      // A summary's dates are its tasks', and a milestone has no work to pause.
      if (parents.has(row.id) || milestones.has(row)) continue;
      const pauses = pausesIn(days);
      if (pauses.length === 0) continue;
      row.cells[splitsId] = formatSplits(pauses);
      split++;
    }
    if (split) rb.carried("split task", split);
  }

  /**
   * §7's resources, their assignments and §4.1's resource calendars (0.6.5) —
   * `scheduleXmlResources.ts`. The resources come back BESIDE the sheet: the pool is the
   * workspace's, and whoever opens the import decides who is already in it (`adoptImportedPeople`).
   */
  const people = readScheduleXmlPeople(root, (uid) => byUid.get(uid)?.id, NO_RESOURCE_UID, rb);

  // What Schedule XML carries and we do not — named, not silently discarded (§17.3).
  const dropped: [string, string, string][] = [
    ["ExtendedAttribute", "custom field", "no equivalent yet; re-create as a column"],
  ];
  for (const [tag, what, why] of dropped) {
    const n = children(root, tag).length;
    if (n) rb.dropped(what, why, n);
  }
  /**
   * ⚠ An assignment to the format's "no resource" placeholder assigns NOBODY: it is where the
   * writing scheduler keeps an unresourced task's timephased work, which is what the split reading
   * above came for. Counting it as a dropped assignment would report the loss of something the
   * file never held.
   */
  // ⚠ Real assignments are READ now (`readScheduleXmlPeople` above), and it reports any it could not place.
  const calendars = children(root, "Calendar").length;
  if (calendars) {
    rb.approximated(
      "calendar",
      `${calendars} found; every task uses the default 5-day calendar until calendar import is built`,
      calendars,
    );
  }
  if (children(root, "Baseline").length) {
    rb.dropped("baseline", "baselines are not imported yet — re-baseline after checking the dates");
  }
  if (usedNotes) rb.carried("notes");

  rb.carried("task", rows.length);
  return {
    sheet: withPeople(
      {
        ...sheet,
        columns: usedNotes ? [...sheet.columns, notesCol] : sheet.columns,
        rows,
        ...(Object.keys(recurrences).length ? { recurrences } : {}),
      },
      people,
    ),
    report: rb.build(rows.length),
    resources: people.resources,
  };
}
