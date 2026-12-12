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
import { ReportBuilder, type FidelityReport } from "../fidelity";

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

export interface ScheduleXmlImportOptions {
  parser?: XmlParser;
  /** Overrides the calendar's hours-per-day when the file does not state one. */
  hoursPerDay?: number;
}

export function importScheduleXml(
  xml: string,
  options: ScheduleXmlImportOptions = {},
): { sheet: Sheet; report: FidelityReport } {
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
  const levels: number[] = [];
  /**
   * The running sibling key (`plan.md` D14) — see `csv.ts` for the reasoning. It
   * survives the OutlineLevel pass below for the same reason: re-parenting never
   * changes the relative array order of two rows, so keys that increase across the
   * flat list increase within every group it becomes.
   */
  let prevOrder: string | null = null;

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

  // What Schedule XML carries and we do not — named, not silently discarded (§17.3).
  const dropped: [string, string, string][] = [
    ["Resource", "resource", "resources are not built yet"],
    ["Assignment", "assignment", "needs resources, which are not built yet"],
    ["ExtendedAttribute", "custom field", "no equivalent yet; re-create as a column"],
  ];
  for (const [tag, what, why] of dropped) {
    const n = children(root, tag).length;
    if (n) rb.dropped(what, why, n);
  }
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
    sheet: {
      ...sheet,
      columns: usedNotes ? [...sheet.columns, notesCol] : sheet.columns,
      rows,
    },
    report: rb.build(rows.length),
  };
}
