/**
 * **XER** export — `spec.md` §17.2, and the last unbuilt direction of
 * §0.1's interchange promise.
 *
 * ⚠⚠ **READ THIS BEFORE TRUSTING THE OUTPUT: NOTHING HERE HAS BEEN OPENED IN
 * THE XER SCHEDULER.** `reconciliation/xer-scoping.md` establishes that the export half needs
 * no FIXTURE — it can write hours from our days and declare its calendar
 * approximated. It also says, in the same breath, that **a fixture is not
 * required to WRITE the file and an installation of the XER scheduler IS required to VALIDATE it**,
 * and there is no the XER scheduler here. Every table and field name below comes from the
 * format's published description, **not from a real `.xer` read in this tree**.
 * ⛔ **They are what to CHECK against the first real file, not facts.** The
 * fidelity report says so to the user's face rather than only here.
 *
 * ## The three encodings, which are the whole job
 *
 * ⚠⚠ **1. DURATIONS ARE HOURS.** `target_drtn_hr_cnt`, not days. Writing a day
 * count is the same class of error `export/scheduleXml.ts` warns about from the same
 * side, and it fails the same way: the result is still a valid schedule, just
 * one eighth as long, and nothing reports it.
 *
 * ⚠⚠ **2. LAG IS HOURS TOO** — `lag_hr_cnt`. ⚠ Note this differs from Schedule XML,
 * where lag is *tenths of a minute*. Two interchange formats, two units, one
 * `days` value on our side; the conversion belongs at each boundary.
 *
 * ⚠ **3. A SUMMARY IS NOT A TASK.** XER models containment with **WBS nodes**,
 * not with parent activities, so a row with children becomes a `PROJWBS` row and
 * a leaf becomes a `TASK` under it. Writing summaries as tasks would produce a
 * file that opens and shows a flat list with duplicated names.
 *
 * ## The shape of the file
 *
 * Tab-delimited records: `%T` names a table, `%F` names its fields, each `%R`
 * is a row, `%E` ends the file. ⚠ **There is no escape mechanism**, so a tab or
 * newline inside a value would silently shift every later field on that row into
 * the wrong column. `field()` strips them rather than trusting no name contains
 * one — a pasted cell is a real input.
 *
 * ⚠ We write **UTF-8**. Real XER exports are commonly **cp1252**, which the
 * scoping note lists as one of the things only a real file can settle. A reader
 * that assumes cp1252 will mis-render any non-ASCII name we write.
 */

import { cell, childrenIndex, depthIndex } from "../../model/row";
import { readLinks } from "../../model/predecessorCell";
import { parseDuration } from "../../model/duration";
import type { Sheet } from "../../model/sheet";
import type { ScheduleSystemColumn } from "../../model/column";
import type { ColumnId } from "../../model/ids";
import type { ScheduleResult } from "../../engine/schedule/types";
import type { ReportBuilder } from "../fidelity";
import type { Resource } from "../../model/resource";
import { xerPeople } from "./xerResources";
import { headlinePercentOf, percentOf } from "../../model/headlinePercent";
import { isMilestone } from "../../model/duration";

/**
 * Our relationship names → XER's.
 *
 * ⚠ All four, because a schedule that keeps only `FS` is not the schedule. The
 * importer's `LINK_TYPES` is not reused here: those are Schedule XML's numeric codes and
 * these are XER's strings, and mapping one through the other would tie two
 * unrelated formats together.
 */
const PRED_TYPES: Record<string, string> = {
  FS: "PR_FS",
  SS: "PR_SS",
  FF: "PR_FF",
  SF: "PR_SF",
};

/** `2026-01-05` → `2026-01-05 08:00`. ⚠ XER dates carry a time; ours do not. */
const startAt = (date: string) => `${date} 08:00`;
const finishAt = (date: string) => `${date} 17:00`;

/**
 * ⚠⚠ **A tab or a newline here would corrupt the record silently** — XER has no
 * quoting at all, so the reader would take the rest of the name as the next
 * field and every column after it would be off by one. Replaced with a space
 * rather than dropped, so a name stays readable.
 */
function field(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "";
  return String(v).replace(/[\t\r\n]+/g, " ");
}

const record = (kind: string, values: (string | number | null | undefined)[]) =>
  `${kind}\t${values.map(field).join("\t")}`;

export interface ScheduleXerInput {
  sheet: Sheet;
  /** `null` when the sheet is unscheduled — dates are then omitted, not invented. */
  result: ScheduleResult | null;
  /**
   * ⚠⚠ **The number every duration and lag in the file is divided by**, and the
   * one XER cannot tell a reader. Schedule XML writes `HoursPerDay` as a plain
   * element; the XER scheduler keeps the equivalent inside `clndr_data`, which this export does
   * not write. **So the reader will assume its own default**, and if that
   * differs from this one every duration rescales. Declared in the report.
   */
  hoursPerDay?: number;
  /** Stamped into `ERMHDR`. Injected so the output is testable. */
  now: number;
  /** §5.1's comparison — named in the report, as the other exporters name it. */
  compareBaselineId?: string | null;
  /** §17.3's report, filled HERE so it cannot drift from what the code does. */
  report?: ReportBuilder;
  /** The workspace's pool — only to NAME the resources the sheet assigns. */
  pool?: readonly Resource[];
}

export function toScheduleXer(input: ScheduleXerInput): string {
  const { sheet, result, now, report } = input;
  const hoursPerDay = input.hoursPerDay ?? 8;

  const sysId = (s: ScheduleSystemColumn) => sheet.columns.find((c) => c.system === s)?.id;
  const nameId = sheet.columns[0]?.id;
  const durId = sysId("duration");
  const predId = sysId("predecessors");
  const actualStartId = sysId("actualStart");
  const actualFinishId = sysId("actualFinish");

  const str = (row: (typeof sheet.rows)[number], id: ColumnId | undefined): string | undefined => {
    if (!id) return undefined;
    const v = cell(row, id);
    if (v === null || v === undefined || v === "") return undefined;
    return String(v);
  };

  const PROJ_ID = 1;
  const CLNDR_ID = 1;
  const ROOT_WBS = 1;

  /**
   * ⚠ XER's id space is numeric and ours is not, so row ids cannot travel — the
   * same reason `export/scheduleXml.ts` maps to UIDs. Two maps because a row becomes
   * EITHER a WBS node or a task, never both, and a predecessor must resolve to a
   * task id.
   */
  const wbsOf = new Map<string, number>();
  const taskOf = new Map<string, number>();
  let nextWbs = ROOT_WBS + 1;
  let nextTask = 1;
  const kids = childrenIndex(sheet.rows);
  for (const row of sheet.rows) {
    const id = String(row.id);
    if ((kids.get(row.id)?.length ?? 0) > 0) wbsOf.set(id, nextWbs++);
    else taskOf.set(id, nextTask++);
  }

  /**
   * Each row's nearest PRECEDING row (in sheet order) that is shallower than it — what
   * `parentWbs` hangs the row from. ⚠ Not simply its parent: that is the rule this export has
   * always written, kept exactly.
   *
   * ⚠⚠ **Computed once, with a monotonic stack.** `parentWbs` used to scan backwards calling
   * `depthOf` — itself a map of the whole sheet — at every step, which is cubic: 90 s for 5,000
   * rows (2026-10-02). The stack holds the indices of strictly increasing depth still visible
   * from the current row; popping everything at or below its depth leaves the answer on top.
   */
  const depths = depthIndex(sheet.rows);
  const shallowerAbove: number[] = [];
  {
    const stack: number[] = [];
    sheet.rows.forEach((row, i) => {
      const d = depths.get(row.id) ?? 0;
      while (stack.length && (depths.get(sheet.rows[stack[stack.length - 1]!]!.id) ?? 0) >= d) stack.pop();
      shallowerAbove.push(stack.length ? stack[stack.length - 1]! : -1);
      stack.push(i);
    });
  }
  const indexOf = new Map<string, number>();
  sheet.rows.forEach((r, i) => {
    if (!indexOf.has(r.id)) indexOf.set(r.id, i);
  });

  const out: string[] = [];

  /**
   * ⚠⚠ **`ERMHDR`'s first field is the writing scheduler's VERSION and we are not that scheduler.** It is
   * declared in the report rather than hidden: a reader that refuses unknown
   * versions will refuse this file, and that is a thing to discover from the
   * report rather than from a silent failure in someone else's product.
   */
  out.push(
    ["ERMHDR", "19.12", new Date(now).toISOString().slice(0, 10), "Project", "Amalgative Sequence", "", "", "USD"]
      .map(field)
      .join("\t"),
  );

  out.push(record("%T", ["PROJECT"]));
  out.push(record("%F", ["proj_id", "proj_short_name", "plan_start_date", "last_recalc_date", "clndr_id"]));
  const projectStart = result ? startAt(earliest(result)) : "";
  out.push(record("%R", [PROJ_ID, sheet.name || "schedule", projectStart, projectStart, CLNDR_ID]));

  /**
   * ⚠⚠ **The calendar is a SHELL and the report says so.** Writing
   * `clndr_data` — XER's packed working-time blob — is the one part of this
   * format that cannot be written from its published description, so this
   * declares an eight-hour day and nothing else. A reader applies its own
   * working pattern, which is exactly the approximation being reported.
   */
  /**
   * §4.1's resource calendars (0.6.5) — `xerResources.ts`. ⚠ `null` when the sheet assigns nobody,
   * and then the CALENDAR table is written exactly as before. When people travel, the table gains
   * `clndr_type` and `clndr_data` so each person's own calendar can be a `CA_Rsrc` row.
   */
  const people = xerPeople(sheet, taskOf, PROJ_ID, CLNDR_ID, input.pool ?? []);
  out.push(record("%T", ["CALENDAR"]));
  if (people) {
    out.push(record("%F", ["clndr_id", "clndr_name", "day_hr_cnt", "week_hr_cnt", "default_flag", "clndr_type", "clndr_data"]));
    out.push(record("%R", [CLNDR_ID, "Sequence default", hoursPerDay, hoursPerDay * 5, "Y", "CA_Base", ""]));
    for (const r of people.calendarRows) out.push(record("%R", r));
  } else {
    out.push(record("%F", ["clndr_id", "clndr_name", "day_hr_cnt", "week_hr_cnt", "default_flag"]));
    out.push(record("%R", [CLNDR_ID, "Sequence default", hoursPerDay, hoursPerDay * 5, "Y"]));
  }

  out.push(record("%T", ["PROJWBS"]));
  out.push(record("%F", ["wbs_id", "proj_id", "wbs_short_name", "wbs_name", "parent_wbs_id", "proj_node_flag", "seq_num"]));
  // The project's own root node, which every task hangs from when its row has
  // no summary ancestor.
  out.push(record("%R", [ROOT_WBS, PROJ_ID, sheet.name || "schedule", sheet.name || "schedule", "", "Y", 0]));

  let wbsNodes = 0;
  sheet.rows.forEach((row, i) => {
    const id = String(row.id);
    const wbs = wbsOf.get(id);
    if (wbs === undefined) return;
    out.push(
      record("%R", [
        wbs,
        PROJ_ID,
        str(row, nameId) ?? "",
        str(row, nameId) ?? "",
        parentWbs(row.id),
        "N",
        i,
      ]),
    );
    wbsNodes++;
  });

  out.push(record("%T", ["TASK"]));
  out.push(
    record("%F", [
      "task_id", "proj_id", "wbs_id", "clndr_id", "task_code", "task_name", "task_type", "status_code",
      "target_drtn_hr_cnt", "remain_drtn_hr_cnt", "phys_complete_pct",
      "target_start_date", "target_end_date", "act_start_date", "act_end_date",
    ]),
  );

  let tasks = 0;
  let actuals = 0;
  let elapsed = 0;
  let hammocks = 0;
  for (const row of sheet.rows) {
    const id = String(row.id);
    const taskId = taskOf.get(id);
    if (taskId === undefined) continue; // a summary — written as a WBS node above

    const task = result?.tasks.get(id);
    const isHammock = task?.role === "hammock";
    let days: number | null = null;
    if (isHammock) {
      days = task.spanDays ?? 0;
      hammocks++;
    } else {
      const raw = str(row, durId);
      if (raw !== undefined) {
        try {
          const parsed = parseDuration(raw, hoursPerDay);
          days = parsed.days;
          /**
           * ⚠⚠ **AN ELAPSED DURATION IS CALENDAR TIME AND THIS FIELD MEANS
           * WORKING TIME.** `7ed` is seven calendar days including its weekend;
           * writing `7 * hoursPerDay` tells the reader seven WORKING days, which
           * is nine calendar days — the schedule silently gets longer.
           * ⚠ Found by READING THE ARTEFACT, not by a test: the demo sheet's
           * `Cure` is `7ed` and went out as 56 hours. It is the same shape the
           * record already names for Schedule XML, *"a CALENDAR span written into a
           * field that means WORKING time"*.
           * ⚠ The DATES are still correct — the engine computed them with the
           * elapsed rule and they are written above — so a reader that trusts
           * dates is fine and a reader that reschedules is not. Reported rather
           * than silently converted, because there is no honest conversion:
           * XER has no per-activity elapsed flag to carry it.
           */
          if (parsed.elapsed) elapsed++;
        } catch {
          // ⚠ The ROW still exports. `io/fidelity.ts` records that losing a row
          // over one unreadable cell is the real data loss.
          report?.failed(taskId, `Duration ${JSON.stringify(raw)} could not be read`);
        }
      }
    }
    /**
     * ⚠ Renamed off `isMilestone` because the RULE now has that name. The
     * engine's `role` is preferred where there is one; the fallback asks the
     * same question the engine asked, through the same function.
     *
     * ⛔⛔ **`days !== null &&`, NOT `days ?? 0`, AND THE FIRST DRAFT HAD THE
     * BUG.** `days` is `null` when the duration cell could not be READ — the
     * report says so one block up — and `null ?? 0` is `0`, which this function
     * calls a milestone. **An unreadable duration would have exported as a
     * diamond**, silently, on a row that has work in it. The original
     * `days === 0` was false for `null` and this has to stay false for it.
     * Caught by reading the diff, not by the suite.
     */
    const milestone = task ? task.role === "milestone" : days !== null && isMilestone(days);

    /**
     * ⚠ §4.7's percent is 0–1 on the authored cell and 0–100 from the engine —
     * the two-scale trap `model/percentScale.test.ts` pins. The XER scheduler wants 0–100.
     * The conversion is `model/percentScale.ts`'s alone now; it was written out
     * twice, here and in `export/scheduleXml.ts`.
     *
     * ⚠⚠ **TWO NUMBERS, AND CONFLATING THEM CHANGES THE SCHEDULE THIS FILE
     * EXPRESSES.** `pct` is §4.7's HEADLINE (§18.2.1, Scheduling ▸ Progress) and
     * goes in the one field the XER scheduler shows. `durationPct` is % Complete (Duration) and
     * is what `remain_drtn_hr_cnt` and `status_code` below are derived from —
     * remaining duration is about TIME, and a physical percentage is judgement
     * about work done. ⚠ On the shipped default the two are the same number, so
     * this split is invisible until somebody chooses otherwise: measured on a
     * fixture where the first wiring moved remaining from 48 hours to 8.
     */
    const pct = Math.round(headlinePercentOf(sheet, row, task));
    const durationPct = percentOf(sheet, row, task, "duration");

    const aStart = str(row, actualStartId);
    const aFinish = str(row, actualFinishId);
    if (aStart || aFinish) actuals++;

    /**
     * ⚠ `status_code` is DERIVED rather than stored: we have no status column,
     * and the XER scheduler refuses a file whose progress and status disagree. Complete when
     * the percent says so or a finish is recorded; active once started.
     */
    const status =
      durationPct >= 100 || aFinish ? "TK_Complete" : durationPct > 0 || aStart ? "TK_Active" : "TK_NotStart";

    const hours = days === null ? "" : Math.round(days * hoursPerDay * 100) / 100;
    const remaining =
      days === null ? "" : Math.round(days * hoursPerDay * (1 - durationPct / 100) * 100) / 100;

    out.push(
      record("%R", [
        taskId,
        PROJ_ID,
        parentWbs(row.id),
        CLNDR_ID,
        `A${String(taskId).padStart(4, "0")}`,
        str(row, nameId) ?? "",
        isHammock ? "TT_LOE" : milestone ? "TT_Mile" : "TT_Task",
        status,
        hours,
        remaining,
        pct,
        task ? startAt(task.start) : "",
        task ? finishAt(task.finish) : "",
        aStart ? startAt(aStart) : "",
        aFinish ? finishAt(aFinish) : "",
      ]),
    );
    tasks++;
  }

  out.push(record("%T", ["TASKPRED"]));
  out.push(record("%F", ["task_pred_id", "task_id", "pred_task_id", "proj_id", "pred_proj_id", "pred_type", "lag_hr_cnt"]));

  let links = 0;
  let nextPred = 1;
  if (predId) {
    for (const row of sheet.rows) {
      const succ = taskOf.get(String(row.id));
      for (const link of readLinks(cell(row, predId))) {
        const pred = taskOf.get(String(link.from));
        /**
         * ⚠⚠ **A link to or from a SUMMARY has nowhere to go**, because a
         * summary became a WBS node and XER relationships join activities. It is
         * dropped BY NAME rather than silently, which is the difference between
         * a reader seeing a shorter logic list and a reader seeing a wrong one.
         */
        if (succ === undefined || pred === undefined) {
          report?.dropped(
            "relationship",
            "A relationship on a summary row has no equivalent — XER joins activities, and a summary is a WBS node.",
          );
          continue;
        }
        const type = PRED_TYPES[link.type] ?? PRED_TYPES.FS;
        /**
         * ⚠ `lagDays`, and ⚠⚠ **`lagElapsed` has no equivalent here.** An XER
         * relationship has no elapsed flag: its lag is hours on whichever
         * calendar the project's one scheduling option names (the importer's
         * note). Writing `+3ed` as 72 hours would read as nine 8-hour days; it is
         * written as three working days instead, and reported, not guessed.
         */
        if (link.lagElapsed) {
          report?.approximated(
            "elapsed lag",
            "XER has no elapsed lag. Each one is written as the same number of working days, so in the scheduler that opens the file its successor may start later than it does here.",
          );
        }
        const lagHours = Math.round(link.lagDays * hoursPerDay * 100) / 100;
        out.push(record("%R", [nextPred++, succ, pred, PROJ_ID, PROJ_ID, type, lagHours]));
        links++;
      }
    }
  }

  if (people) {
    out.push(record("%T", ["RSRC"]));
    out.push(record("%F", ["rsrc_id", "rsrc_name", "rsrc_short_name", "rsrc_type", "clndr_id"]));
    for (const r of people.resourceRows) out.push(record("%R", r));
    out.push(record("%T", ["TASKRSRC"]));
    out.push(record("%F", ["taskrsrc_id", "task_id", "proj_id", "rsrc_id", "target_qty_per_hr", "remain_qty_per_hr"]));
    for (const r of people.assignmentRows) out.push(record("%R", r));
  }

  out.push("%E");

  if (report) {
    report.carried("activity", tasks);
    report.carried("WBS node", wbsNodes);
    if (links) report.carried("relationship", links);
    if (actuals) report.carried("row with actual dates", actuals);
    if (hammocks) {
      report.approximated(
        "hammock",
        "exported as TT_LOE with computed duration and dates — endpoint bindings are not written as XER links",
        hammocks,
      );
    }
    if (elapsed) {
      report.approximated(
        "elapsed duration",
        "An elapsed duration is calendar time; XER's duration field is working time and has no elapsed flag. The DATES are written correctly, but a reader that reschedules will lengthen these activities.",
        elapsed,
      );
    }
    /**
     * ⚠⚠ §4.2's split task — the pause is NOT written, and the report must say so. The duration is
     * the WORK and the start and finish are the engine's (they include the pause), so the file is
     * honest about the dates; but a reader that reschedules lays the work straight through and pulls
     * the finish in. Counted from the schedule, so only a pause that actually moved a date is named.
     * ⚠ Re-checked 2026-10-18, when Schedule XML began writing the pause: XER has no field for one.
     * Its suspend and resume dates are ONE dated interruption of work already under way, so they
     * cannot hold a pause in work not started, nor more than one — and a dated pause would be left
     * behind the moment the task moved, which is the thing the Splits cell is built to avoid.
     */
    const split = result ? sheet.rows.filter((r) => (result.tasks.get(String(r.id))?.segments?.length ?? 0) > 1).length : 0;
    if (split) {
      report.approximated(
        "split task",
        "A task paused part-way is written with its work as the duration and its start and finish as scheduled, so the dates include the pause. The pause itself is not written — XER has nowhere to put a pause in work — so a reader that reschedules runs the work straight through and brings the finish in. Export Schedule XML to keep the pauses.",
        split,
      );
    }

    /**
     * Recurring tasks (0.6.5) — FLATTENED: XER has no repeating activity, so the task is written as a
     * WBS node like any summary and each occurrence as its own activity. Said, because the pattern is
     * gone from the file and — with constraints not written either — so is what held each occurrence
     * on its date for a reader that reschedules.
     */
    const recurring = Object.keys(sheet.recurrences ?? {}).filter((id) => sheet.rows.some((r) => String(r.parentId) === id)).length;
    if (recurring) {
      report.approximated(
        "recurring task",
        "XER has no repeating activity, so each recurring task is written as a WBS node with every occurrence as its own activity on its scheduled dates. The repeat pattern is not carried, and neither is the start-no-earlier-than date holding each occurrence in place, so a reader that reschedules will pull the occurrences forward. Export Schedule XML to keep them on their dates.",
        recurring,
      );
    }

    /**
     * ⚠⚠ **THE ONE THE USER MOST NEEDS TO SEE.** Every other line in this report
     * is about their data; this one is about the file itself.
     */
    report.approximated(
      "the file itself",
      "Written from the published description of XER and NOT yet opened in a scheduler that reads it. Table and field names are unverified. Check the file loads before relying on it.",
    );
    report.approximated(
      "calendar",
      `No working-time calendar is written — XER stores it in a packed field this export cannot produce. Every activity carries a ${hoursPerDay}-hour day, and a reader applying a different one will rescale every duration.`,
    );
    report.dropped(
      "constraint",
      "XER's constraint codes are not verified against a real export, and a wrong code reschedules the programme rather than failing. Export Schedule XML alongside if constraints matter.",
    );
    if (people) {
      report.carried("resource", people.counts.resources);
      if (people.counts.assignments) report.carried("resource assignment", people.counts.assignments);
      if (people.counts.personCalendars) report.carried("resource calendar", people.counts.personCalendars);
      if (people.counts.onSummaries) {
        report.dropped(
          "resource assignment",
          "An assignment on a summary row has nowhere to go — XER assigns resources to activities, and a summary is a WBS node.",
          people.counts.onSummaries,
        );
      }
      report.dropped("cost", "Resource rates and costs are not written. Export CSV or XLSX alongside if you need them.");
    } else {
      report.dropped(
        "cost and resources",
        "RSRC and TASKRSRC are not written. Export CSV or XLSX alongside if you need them.",
      );
    }
    if (input.compareBaselineId) {
      report.approximated("baseline comparison", "Variance is not written; XER carries baselines as separate projects.");
    }
  }

  return out.join("\n") + "\n";

  /** The nearest ancestor that became a WBS node, or the project root. */
  function parentWbs(rowId: (typeof sheet.rows)[number]["id"]): number {
    const index = indexOf.get(rowId);
    if (index === undefined) return ROOT_WBS;
    const above = shallowerAbove[index]!;
    return above < 0 ? ROOT_WBS : (wbsOf.get(String(sheet.rows[above]!.id)) ?? ROOT_WBS);
  }
}

/** The earliest scheduled start, for the project header. */
function earliest(result: ScheduleResult): string {
  let min: string | null = null;
  for (const t of result.tasks.values()) {
    if (min === null || t.start < min) min = t.start;
  }
  return min ?? "";
}
