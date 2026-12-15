/**
 * **XER** import — `spec.md` §17.1, and the last direction of §0.1's
 * interchange promise.
 *
 * ## ✅ WHY THIS EXISTS NOW, WHEN THE SCOPING NOTE SAID NOT TO WRITE IT
 *
 * `reconciliation/xer-scoping.md` refused this on one ground: durations and lags
 * are HOURS, hours-per-day supposedly lived only inside an undecodable
 * `clndr_data` blob, and a hardcoded 8 would rescale every duration in the file
 * invisibly. **`day_hr_cnt` is an ordinary column on `CALENDAR`** — measured
 * against a real version-5.0 XER export — and `TASK` names its calendar through
 * `clndr_id`. The arithmetic has a source, per task. See `xerCalendar.ts`.
 *
 * ⚠ The note's *reasoning* stands and is honoured: `xerCalendar` cross-checks the
 * stated number against the shifts and reports a disagreement rather than
 * silently picking one.
 *
 * ## ⚠⚠ WHAT IS STILL UNVERIFIED, AND SAID OUT LOUD
 *
 * **Two real exports have been read**, and between them they settle most of it:
 *
 * | | Version **5.0** (2012) | Version **18.8** (2021) |
 * |---|---|---|
 * | result | 91 rows, depth 3, 84 links | 109 rows, 189 links |
 * | container problems | 0 | 0 |
 * | calendars | split shifts, 08:00–12:00 + 13:00–17:00 | ONE shift, 08:00–16:00 |
 * | statuses | `TK_NotStart` only | `TK_Complete`, `TK_Active`, `TK_NotStart` |
 * | relationships | `PR_FS`, `PR_SS` | `PR_FS`, `PR_SS`, **`PR_FF`** |
 *
 * ⚠⚠ **Two versions, nine years apart, and the field lists differ** — 18.8's
 * `CALENDAR` carries `rsrc_private`, which 5.0 does not. Keying rows by field
 * NAME rather than position was argued from the scoping note; this is the
 * measurement that makes it a fact.
 *
 * ## ✅ AND IT HAS BEEN DRIVEN, not only unit-tested
 *
 * 2026-09-17, through the real menu with the 5.0 file: **File ▸ Import ▸ XER…** (then
 * labelled with the vendor's name), the picker, and a programme on screen — 91 rows, WBS outline numbering
 * three deep, durations of 15d/30d/40d, predecessors reading `44SS+…` and `46+15`,
 * and **the engine scheduling it**: dates computed from the imported logic with a
 * critical path drawn. The fidelity report opened saying *"91 rows from [vendor]
 * XER · 1 approximated · 81 dropped"*.
 * ⚠ That last part is why driving matters here: unit tests prove the mapper
 * returns a `Sheet`, and only the app proves the sheet it returns is one the
 * ENGINE can schedule and the grid can draw.
 *
 * ⛔ **STILL UNREAD FROM THE XER SCHEDULER'S OWN OUTPUT: `PR_SF`, and any calendar whose day is
 * not eight hours.** Every calendar in both files says 8, so nothing has shown
 * `day_hr_cnt` TRACKING a shift pattern that means something else — a nominal 8
 * beside a six-hour day would look identical from here. **Those two are what to
 * check against the next real file, not facts.**
 *
 * ## The shape of the mapping
 *
 * - `PROJWBS` → summary rows, nested by `parent_wbs_id`. ⚠ A WBS node is NOT an
 *   activity: XER models containment with WBS, and importing them as tasks would
 *   produce a flat list with duplicated names.
 * - `TASK` → leaf rows under the WBS node named by `wbs_id`.
 * - `TASKPRED` → predecessor links, type and lag, hours converted per calendar.
 */

import { createRow, createScheduleSheet } from "../../model/factory";
import { orderBetween } from "../../model/order";
import { encodeLink } from "../../model/predecessorCell";
import { ReportBuilder, type FidelityReport } from "../fidelity";
import type { Row, Sheet } from "../../model";
import type { ScheduleSystemColumn } from "../../model/column";
import type { RelationshipType } from "../../model/sheet";
import { parseXer, rowsOf } from "./xerTokens";
import { hoursPerDayOf } from "./xerCalendar";
import type { Resource } from "../../model/resource";
import { readXerPeople } from "./xerResources";
import { withPeople } from "./importedPeople";

/**
 * XER's relationship names → ours.
 *
 * ⚠ All four, because a schedule that keeps only `FS` is not the schedule. ⚠ The
 * exporter's map is not reused in reverse: reading one direction through the
 * other's table ties two formats together through a third, and `export/xer.ts`
 * says the same thing from its side.
 */
const LINK_TYPES: Record<string, RelationshipType> = {
  PR_FS: "FS",
  PR_SS: "SS",
  PR_FF: "FF",
  PR_SF: "SF",
};

/** XER task types that mean "a moment, not a duration" — `spec.md` §4.3. */
const MILESTONES = new Set(["TT_Mile", "TT_FinMile"]);

export interface XerImportOptions {
  /**
   * Override hours-per-day for every calendar.
   *
   * ⚠ For the caller who KNOWS the file is wrong about itself — not a default.
   * Nothing here guesses: absent this, each task converts against its own
   * calendar's `day_hr_cnt`.
   */
  hoursPerDay?: number;
}

/** `2026-09-01 00:00` → `2026-09-01`. ⚠ The XER scheduler writes a time; §4.2 stores a day. */
function dateOnly(v: string | undefined): string | undefined {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec((v ?? "").trim());
  return m ? m[1] : undefined;
}

/** Hours → days at `perDay`, to two places. ⚠ `0` stays 0: a milestone is not 0.01d. */
const toDays = (hours: string | undefined, perDay: number): number | null => {
  const h = Number(hours);
  if (!Number.isFinite(h)) return null;
  return Math.round((h / perDay) * 100) / 100;
};

export function importXer(
  text: string,
  options: XerImportOptions = {},
): { sheet: Sheet; report: FidelityReport; resources: Resource[] } {
  /*
   * ⚠ "XER", not the vendor's name for it — that name is a watched mark (`tools/bundle-audit.mjs`),
   * and the export's report already reads "to XER". A fidelity report names the FORMAT; the vendor
   * appears only where naming it is the truthful way to find the feature, and
   * `tools/bundle-audit.config.json` records why that list is empty.
   */
  const rb = new ReportBuilder("XER");
  const doc = parseXer(text);

  /*
   * ⚠⚠ The container's own complaints are carried into the REPORT, not swallowed.
   * A row whose value count did not match its fields has every field after the
   * break in the wrong column — the format has no escaping — and that is the one
   * thing a reader cannot detect downstream.
   */
  for (const problem of doc.problems) rb.dropped("malformed record", problem);

  const tasks = rowsOf(doc, "TASK");
  if (tasks.length === 0) {
    throw new Error(
      doc.tables.TASK
        ? "This XER file contains no activities."
        : "That is not an XER file — it has no TASK table.",
    );
  }

  /* -- calendars: the arithmetic, per task ---------------------------------- */

  const perDay = new Map<string, number>();
  for (const cal of rowsOf(doc, "CALENDAR")) {
    const h = hoursPerDayOf(cal);
    perDay.set(cal.clndr_id, options.hoursPerDay ?? h.hours);
    if (h.disagreement) rb.approximated("calendar", h.disagreement);
    else if (h.source === "default") {
      rb.approximated(
        "calendar",
        `calendar "${cal.clndr_name ?? cal.clndr_id}" states no day length and none could be read ` +
          "from its shifts — durations on it are converted at 8 hours per day",
      );
    }
  }
  /**
   * ⚠⚠ A task naming a calendar the file does not contain is REPORTED, not
   * silently converted at 8. That is the exact failure the scoping note is about:
   * a wrong hours-per-day does not fail, it rescales the programme and the result
   * is still a valid schedule.
   */
  let orphanCalendars = 0;
  const hoursFor = (clndrId: string | undefined): number => {
    const known = clndrId ? perDay.get(clndrId) : undefined;
    if (known !== undefined) return known;
    orphanCalendars++;
    return options.hoursPerDay ?? 8;
  };

  /* -- the sheet ------------------------------------------------------------ */

  const project = rowsOf(doc, "PROJECT")[0];
  const sheet = createScheduleSheet(project?.proj_short_name || "Imported schedule");
  /*
   * ⛔ The PROJECT's planned start. Without it every imported schedule began on the app's default
   * (2026-01-05) — work with no predecessor and no actuals landed on a date the file never said.
   * Found 2026-09-23 by the support-site author comparing an import with its source.
   * ⚠ Said in the report either way, so a missing start is never silently the default.
   */
  const planStart = dateOnly(project?.plan_start_date);
  if (planStart) {
    sheet.schedule = { ...sheet.schedule, projectStart: planStart };
    rb.preserved("project start", `${planStart}, from the project's planned start`);
  } else {
    rb.approximated("project start", `the file gives none — the schedule starts on ${sheet.schedule.projectStart}`);
  }
  const sysId = (s: ScheduleSystemColumn) => sheet.columns.find((c) => c.system === s)?.id;
  const nameId = sheet.columns[0].id;

  const rows: Row[] = [];
  let prevOrder: string | null = null;
  const push = (cells: Record<string, unknown>): Row => {
    prevOrder = orderBetween(prevOrder, null);
    const row = createRow(cells, null, prevOrder);
    rows.push(row);
    return row;
  };

  /* -- PROJWBS → summary rows ----------------------------------------------- */

  /**
   * ⚠⚠ **A WBS NODE IS NOT AN ACTIVITY.** XER models containment with WBS rows and
   * puts activities underneath; importing them as tasks produces a flat list with
   * every heading duplicated as work. The export half says the same in reverse.
   *
   * ⚠ Emitted PARENTS FIRST, by walking down from the roots, so a child's parent
   * row always exists when it is reached. Relying on the file's order would work
   * on every file written depth-first and silently mis-nest any other.
   */
  const wbsRows = rowsOf(doc, "PROJWBS");
  const byWbs = new Map<string, Row>();
  const childrenOfWbs = new Map<string, Record<string, string>[]>();
  for (const w of wbsRows) {
    const parent = w.parent_wbs_id ?? "";
    const list = childrenOfWbs.get(parent);
    if (list) list.push(w);
    else childrenOfWbs.set(parent, [w]);
  }
  const known = new Set(wbsRows.map((w) => w.wbs_id));
  const emitWbs = (w: Record<string, string>, parentRowId: string | null): void => {
    /*
     * ⚠ `proj_node_flag === "Y"` is the PROJECT node — the file's own root, which
     * is the sheet itself here. Importing it would put every row one level deeper
     * than the XER scheduler shows them, under a heading named after the programme.
     */
    if (w.proj_node_flag === "Y") {
      for (const child of childrenOfWbs.get(w.wbs_id) ?? []) emitWbs(child, parentRowId);
      return;
    }
    const row = push({ [nameId]: w.wbs_name || w.wbs_short_name || "(unnamed)" });
    row.parentId = parentRowId as Row["parentId"];
    byWbs.set(w.wbs_id, row);
    for (const child of childrenOfWbs.get(w.wbs_id) ?? []) emitWbs(child, String(row.id));
  };
  // ⚠ A node whose parent is absent from the file is a ROOT here rather than lost.
  for (const w of wbsRows) {
    if (!w.parent_wbs_id || !known.has(w.parent_wbs_id)) emitWbs(w, null);
  }

  /* -- TASK → leaf rows ----------------------------------------------------- */

  const byTask = new Map<string, Row>();
  let milestones = 0;
  let constraints = 0;
  let loes = 0;
  for (const t of tasks) {
    const hours = hoursFor(t.clndr_id);
    const milestone = MILESTONES.has(t.task_type ?? "");
    if (t.task_type === "TT_LOE") loes++;
    const cells: Record<string, unknown> = { [nameId]: t.task_name || t.task_code || "(unnamed)" };

    const durId = sysId("duration");
    if (durId) {
      const days = milestone ? 0 : (toDays(t.target_drtn_hr_cnt, hours) ?? 1);
      cells[durId] = `${days}d`;
    }
    if (milestone) milestones++;

    /*
     * ⚠ ACTUAL dates only, never the XER scheduler's computed target dates. The engine
     * recalculates the schedule (A5); importing computed dates as authored values
     * would freeze the programme as the XER scheduler left it and hide every consequence of a
     * change. `import/scheduleXml.ts` makes the same choice for the same reason.
     */
    const aStart = dateOnly(t.act_start_date);
    const aFinish = dateOnly(t.act_end_date);
    if (aStart && sysId("actualStart")) cells[sysId("actualStart")!] = aStart;
    if (aFinish && sysId("actualFinish")) cells[sysId("actualFinish")!] = aFinish;

    const pct = Number(t.phys_complete_pct);
    if (Number.isFinite(pct) && pct > 0 && sysId("percentCompleteDuration")) {
      cells[sysId("percentCompleteDuration")!] = pct / 100;
    }

    if (t.cstr_type && sysId("constraintDate")) {
      /*
       * ⚠⚠ The DATE is carried and the TYPE is not. XER's constraint vocabulary is
       * larger than §4.5's and the mapping has never been checked against a real
       * file — the one available carried a single `CS_MSOB`. Carrying a date
       * without a type is honest and visible; guessing the type would quietly
       * change when the engine schedules the activity.
       */
      const cd = dateOnly(t.cstr_date);
      if (cd) {
        cells[sysId("constraintDate")!] = cd;
        constraints++;
      }
    }

    const row = push(cells);
    row.parentId = (byWbs.get(t.wbs_id ?? "")?.id ?? null) as Row["parentId"];
    byTask.set(t.task_id, row);
  }

  /* -- TASKPRED → links ------------------------------------------------------ */

  const predId = sysId("predecessors");
  let links = 0;
  let leads = 0;
  let elapsedLags = 0;
  /*
   * ⚠⚠ AN XER RELATIONSHIP HAS NO ELAPSED FLAG. Which calendar a lag runs on is one scheduling option
   * for the whole project, `sched_calendar_on_relationship_lag`: the predecessor's, the successor's,
   * the project default, or the 24-hour calendar. Only the last is an elapsed lag (§4.4's `+3ed`):
   * every hour of the clock counts, so `lag_hr_cnt / 24` is calendar days. ⛔ UNREAD FROM THE XER SCHEDULER'S OWN
   * OUTPUT, like `PR_SF` above: neither real export carries the field, so the name and its
   * `rcal_24Hour` value are XER's documented schema, not a measurement. A file without it reads as
   * before — working hours on the successor's calendar.
   */
  const lagsElapsed = project?.sched_calendar_on_relationship_lag === "rcal_24Hour";
  if (predId) {
    const encoded = new Map<string, string[]>();
    for (const p of rowsOf(doc, "TASKPRED")) {
      const succ = byTask.get(p.task_id);
      const pred = byTask.get(p.pred_task_id);
      if (!succ || !pred) {
        /*
         * ⚠ An EXTERNAL relationship — XER files reference activities in other
         * projects. Dropping it silently would remove logic the programme depends
         * on; §17.3 requires it be named.
         */
        rb.dropped("relationship", `${p.pred_task_id} → ${p.task_id} names an activity not in this file`);
        continue;
      }
      const type = LINK_TYPES[p.pred_type ?? ""] ?? "FS";
      if (p.pred_type && !LINK_TYPES[p.pred_type]) {
        rb.approximated("relationship", `${p.pred_type} has no equivalent and was carried as FS`);
      }
      // ⚠ Lag is HOURS here and days in ours — the successor's calendar decides, unless the
      // project lays every lag on the 24-hour calendar (above), where a day is 24 hours.
      const lagDays = lagsElapsed
        ? (toDays(p.lag_hr_cnt, 24) ?? 0)
        : (toDays(p.lag_hr_cnt, hoursFor(rowsOf(doc, "TASK").find((t) => t.task_id === p.task_id)?.clndr_id)) ?? 0);
      if (lagDays < 0) leads++;
      if (lagsElapsed && lagDays !== 0) elapsedLags++;
      const list = encoded.get(String(succ.id));
      const cell = encodeLink({ from: String(pred.id), type, lagDays, ...(lagsElapsed ? { lagElapsed: true } : {}) });
      if (list) list.push(cell);
      else encoded.set(String(succ.id), [cell]);
      links++;
    }
    for (const row of rows) {
      const cells = encoded.get(String(row.id));
      if (cells) row.cells[predId] = cells;
    }
  }

  /* -- what was carried, approximated and dropped --------------------------- */

  if (links) rb.carried("relationship", links);
  if (elapsedLags) rb.carried("elapsed lag", elapsedLags);
  if (milestones) rb.carried("milestone", milestones);
  if (loes) {
    rb.approximated(
      "level-of-effort activity",
      "imported as a task — assign hammock endpoints in Row detail if you want its span driven automatically",
      loes,
    );
  }
  if (constraints) {
    rb.approximated("constraint", "the date was carried; the XER constraint TYPE has no checked mapping", constraints);
  }
  if (leads) rb.approximated("lead (negative lag)", "carried as written; DCMA check 2 counts these", leads);
  if (orphanCalendars) {
    rb.approximated(
      "calendar",
      `${orphanCalendars} activity(ies) name a calendar this file does not contain — converted at ` +
        `${options.hoursPerDay ?? 8} hours per day`,
      orphanCalendars,
    );
  }

  /**
   * §7's resources, their assignments and §4.1's resource calendars (0.6.5) — `xerResources.ts`.
   * The resources come back BESIDE the sheet: the pool is the workspace's, and whoever opens the
   * import decides who is already in it (`adoptImportedPeople`).
   */
  const people = readXerPeople(doc, (taskId) => byTask.get(taskId)?.id, project?.clndr_id, rb);

  // §17.3: named, never silently discarded.
  for (const [table, what, why] of [
    ["UDFVALUE", "user-defined field", "no equivalent yet; re-create as a column"],
    ["ACTVCODE", "activity code", "no equivalent yet; re-create as a dropdown column"],
  ] as const) {
    const n = rowsOf(doc, table).length;
    if (n) rb.dropped(what, why, n);
  }

  return { sheet: withPeople({ ...sheet, rows }, people), report: rb.build(rows.length), resources: people.resources };
}
