/**
 * Schedule XML export — `spec.md` §17.2, and the half of §0.1's interchange
 * promise that did not exist.
 *
 * §0.1 says `.xer`, Schedule XML, CSV and XLSX are imported **and** exported, and
 * §17.2 attaches a commercial promise to it: *"export is not a retention
 * hostage; a customer who wants to leave can take a working schedule with
 * them"*. Until this file, CSV was the only one of the four complete in both
 * directions — and a CSV is a table, not a programme. **This is the first
 * export that carries LOGIC**, so it is the first one a competitor can read as
 * a schedule rather than as a spreadsheet.
 *
 * Pure, like `export/csv.ts` and `output/plot.ts`, and for the same reason:
 * what a schedule exports as must be testable without a store, a file chooser
 * or a running app.
 *
 * ⚠⚠ **THE THREE ENCODINGS ARE THE WHOLE JOB, and `import/scheduleXml.ts` already
 * wrote them down.** Its header calls them traps *"each of which has cost
 * somebody a schedule"* — duration in ISO-8601 **hours**, lag in **tenths of a
 * minute**, and link `Type` codes that are neither alphabetical nor guessable.
 * This module does not restate any of them: it imports the importer's tables
 * and inverts them, and `scheduleXmlRoundTrip.test.ts` asserts each inversion is total.
 * **A second copy of a mapping nobody can derive from first principles is how
 * two halves of a round trip come to disagree**, which is the failure
 * `export/csv.ts`'s header describes about `rowDetailFields`.
 *
 * ⚠ **Values, not formulas, and dates come from the ENGINE.** `row.cells` never
 * holds a computed date (A5, invariant 2), so a task's Start and Finish are read
 * from the `ScheduleResult`. With no result the dates are omitted rather than
 * guessed — the scheduler reading the file recomputes from the logic, which is the correct outcome and the
 * one an invented date would prevent.
 */

import { cell, childrenIndex, depthIndex } from "../../model/row";
import { readLinks } from "../../model/predecessorCell";
import { parseDuration } from "../../model/duration";
import { activeBaseline } from "../../model/baseline";
import type { Sheet } from "../../model/sheet";
import type { ScheduleSystemColumn } from "../../model/column";
import type { ColumnId } from "../../model/ids";
import type { ScheduleResult, TaskResult } from "../../engine/schedule/types";
import { fromDayIndex } from "../../model/dates";
import { CONSTRAINTS, ELAPSED_DAYS_LAG_FORMAT, LINK_TYPES, NO_RESOURCE_UID } from "../import/scheduleXml";
import type { ReportBuilder } from "../fidelity";
import { headlinePercentOf } from "../../model/headlinePercent";
import { isMilestone } from "../../model/duration";
import type { Resource } from "../../model/resource";
import { scheduleXmlResourceBlocks } from "./scheduleXmlResources";

/**
 * The importer's tables, inverted once at module load.
 *
 * ⚠ Built by iteration rather than typed out, so adding a code to the importer
 * cannot leave the exporter behind. The `null` entry — the format's `0`, As Soon As
 * Possible — is deliberately skipped: it is our DEFAULT, so there is nothing to
 * write, and mapping it back would emit a constraint on every unconstrained row.
 */
const LINK_CODES = new Map<string, string>(
  Object.entries(LINK_TYPES).map(([code, type]) => [type, code]),
);

const CONSTRAINT_CODES = new Map<string, string>(
  Object.entries(CONSTRAINTS)
    .filter(([, type]) => type !== null)
    .map(([code, type]) => [type as string, code]),
);

/**
 * Days → `PT40H0M0S`.
 *
 * ⚠⚠ **The exact inverse of `parseIsoDurationHours`, and hours are the unit.**
 * Writing a day count into this field is the five-fold error the importer's
 * header warns about, seen from the writing side — and it still produces
 * plausible-looking dates, which is why it survives review.
 *
 * ⚠ Minutes and seconds are carried so a fractional day survives: `0.5d` on an
 * 8-hour calendar is `PT4H0M0S`, and rounding it to whole hours would silently
 * move a half-day task.
 */
export function hoursToIsoDuration(hours: number): string {
  const safe = Number.isFinite(hours) && hours > 0 ? hours : 0;
  const whole = Math.floor(safe);
  const minutesTotal = Math.round((safe - whole) * 60 * 60) / 60;
  const minutes = Math.floor(minutesTotal);
  const seconds = Math.round((minutesTotal - minutes) * 60);
  return `PT${whole}H${minutes}M${seconds}S`;
}

/**
 * Days → `LinkLag`, in TENTHS OF A MINUTE.
 *
 * ⚠⚠ **Always tenths of a minute, whatever `LagFormat` says.** `LagFormat`
 * controls how the reading scheduler *displays* the number, never what the number means — so a
 * two-day lag on an 8-hour calendar is written 9600, and writing 2 here is the
 * catastrophic version of the same mistake the importer guards against.
 */
export function daysToLinkLag(lagDays: number, hoursPerDay: number): number {
  if (!Number.isFinite(lagDays) || lagDays === 0) return 0;
  return Math.round(lagDays * hoursPerDay * 60 * 10);
}

/**
 * Calendar days → `LinkLag` for an ELAPSED lag: tenths of a CALENDAR minute, 14400 a day, with
 * `LagFormat` 8 (`ed`). The exact inverse of the importer's `elapsedLagToDays`.
 */
export function elapsedDaysToLinkLag(lagDays: number): number {
  if (!Number.isFinite(lagDays) || lagDays === 0) return 0;
  return Math.round(lagDays * 24 * 60 * 10);
}

/** `&`, `<`, `>`, `"` — the four that make XML invalid or ambiguous. */
export function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Schedule XML timestamps carry a time of day; ours are dates.
 *
 * ⚠ A start is written at the beginning of the working day and a finish at the
 * end of it, rather than both at midnight. `spec.md`'s dates are INCLUSIVE — a
 * one-day task starts and finishes on the same date — and a finish written
 * `T00:00:00` reads in the scheduler that opens it as a task ending before it began.
 */
const startAt = (date: string) => `${date}T08:00:00`;
const finishAt = (date: string) => `${date}T17:00:00`;

/**
 * §4.2's split tasks, in the format's own terms — the `<Assignments>` block.
 *
 * The format has no "pause" field. A task's work is laid out in its assignments' `TimephasedData`
 * (type `1`, remaining work: a start, a finish and the work in that stretch), and a split is a
 * stretch of working time with NO work in it. So each split task gets one assignment to the
 * format's "no resource" placeholder — what the writing scheduler gives an unresourced task — with
 * a stretch of work per piece and a zero stretch per pause, both read off the engine's pieces.
 * `import/scheduleXml.ts` reads the pauses back from the days worked, which is the round trip.
 *
 * ⚠ The work per piece comes from the Splits cell's own counts (`explanation.pauses[].after` is
 * the work done before each pause), so the pieces add up to the Duration exactly — not from the
 * pieces' calendar spans, which include weekends this module has no calendar to count out.
 * ⚠ Only split tasks get one: an assignment on every row would be a block of noise in every file
 * this product has ever written, and a task with none is read the same way without it.
 */
function splitAssignments(tasks: { uid: number; task: TaskResult; days: number }[], hoursPerDay: number, firstId = 1): string[] {
  const out: string[] = [];
  tasks.forEach(({ uid, task, days }, i) => {
    const segs = task.segments!;
    const pauses = task.explanation.pauses ?? [];
    const work = segs.map((_, k) => {
      const from = k === 0 ? 0 : (pauses[k - 1]?.after ?? 0);
      const to = k === segs.length - 1 ? days : (pauses[k]?.after ?? days);
      return Math.max(0, to - from);
    });
    const id = firstId + i;
    const stretch = (start: string, finish: string, hours: number) => [
      `      <TimephasedData>`,
      `        <Type>1</Type>`,
      `        <UID>${id}</UID>`,
      `        <Start>${start}</Start>`,
      `        <Finish>${finish}</Finish>`,
      `        <Unit>2</Unit>`,
      `        <Value>${hoursToIsoDuration(hours)}</Value>`,
      `      </TimephasedData>`,
    ];
    out.push(
      `    <Assignment>`,
      `      <UID>${id}</UID>`,
      `      <TaskUID>${uid}</TaskUID>`,
      `      <ResourceUID>${NO_RESOURCE_UID}</ResourceUID>`,
      `      <Finish>${finishAt(task.finish)}</Finish>`,
      `      <Start>${startAt(task.start)}</Start>`,
      `      <Units>1</Units>`,
      `      <Work>${hoursToIsoDuration(days * hoursPerDay)}</Work>`,
    );
    segs.forEach((seg, k) => {
      if (k > 0) {
        // The pause: from the day after the last piece ends to the day before this one starts.
        out.push(...stretch(startAt(fromDayIndex(segs[k - 1]!.finishDay + 1)), finishAt(fromDayIndex(seg.startDay - 1)), 0));
      }
      out.push(...stretch(startAt(seg.start), finishAt(seg.finish), work[k]! * hoursPerDay));
    });
    out.push(`    </Assignment>`);
  });
  return out;
}

export interface ScheduleXmlInput {
  sheet: Sheet;
  /** `null` when the sheet is unscheduled — dates are then omitted, not invented. */
  result: ScheduleResult | null;
  /**
   * ⚠⚠ **The same number the importer will assume**, and the one that makes the
   * round trip exact. It converts days to hours on the way out and hours back to
   * days on the way in; a mismatch rescales every duration and every lag in the
   * file at once, invisibly, because the result is still a valid schedule.
   */
  hoursPerDay?: number;
  /** Stamped into the file's `CreationDate`. Injected so the output is testable. */
  now: number;
  /** §5.1's on-demand comparison — named in the report, as CSV and XLSX name it. */
  compareBaselineId?: string | null;
  /**
   * §17.3's fidelity report, filled HERE rather than by the action — the same
   * reasoning `export/csv.ts` records: a report assembled outside the exporter
   * is a second copy of "what this format cannot carry", free to drift from what
   * the code does, and a drifted fidelity report is worse than none.
   */
  report?: ReportBuilder;
  /**
   * The workspace's resource pool — only to NAME the resources the sheet assigns. A resource it
   * cannot name is written under its id; the assignment and the person's calendar still travel.
   */
  pool?: readonly Resource[];
}

export function toScheduleXml(input: ScheduleXmlInput): string {
  const { sheet, result, now, report } = input;
  const hoursPerDay = input.hoursPerDay ?? 8;

  const sysId = (s: ScheduleSystemColumn) => sheet.columns.find((c) => c.system === s)?.id;
  const nameId = sheet.columns[0]?.id;
  const durId = sysId("duration");
  const predId = sysId("predecessors");
  const constraintId = sysId("constraint");
  const constraintDateId = sysId("constraintDate");
  const actualStartId = sysId("actualStart");
  const actualFinishId = sysId("actualFinish");
  const schedulingId = sysId("scheduling");

  /**
   * UIDs are 1-based positions, not row ids.
   *
   * ⚠ Schedule XML's UID space is numeric and ours is not, so the ids cannot travel.
   * That is also why `PredecessorUID` is resolved through this map rather than
   * written from `link.from` — a link naming a row id would import as a
   * dangling predecessor, which `import/scheduleXml.ts` drops by name.
   */
  const uidOf = new Map<string, number>();
  sheet.rows.forEach((row, i) => uidOf.set(String(row.id), i + 1));

  const str = (row: (typeof sheet.rows)[number], id: ColumnId | undefined): string | undefined => {
    if (!id) return undefined;
    const v = cell(row, id);
    if (v === null || v === undefined || v === "") return undefined;
    return String(v);
  };

  const out: string[] = [];
  out.push(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`);
  out.push(`<Project xmlns="http://schemas.microsoft.com/project">`);
  out.push(`  <Name>${xmlEscape(sheet.name || "schedule")}</Name>`);
  out.push(`  <Title>${xmlEscape(sheet.name || "schedule")}</Title>`);
  out.push(`  <CreationDate>${new Date(now).toISOString().replace(/\.\d+Z$/, "")}</CreationDate>`);
  /**
   * ⚠⚠ **Written into the file, not assumed by the reader.** The importer reads
   * `HoursPerDay` and falls back to 8 only when it is absent — so stating it is
   * what makes a round trip through a non-default calendar exact instead of
   * quietly rescaled.
   */
  out.push(`  <HoursPerDay>${hoursPerDay}</HoursPerDay>`);
  out.push(`  <ScheduleFromStart>1</ScheduleFromStart>`);
  /**
   * §4.1's resource calendars, with the resources and assignments they belong to (0.6.5). ⚠ `null`
   * when the sheet assigns nobody, and then not one byte of the document changes. The format orders
   * `Calendars` BEFORE `Tasks` and `Resources` / `Assignments` after, so it is split around them.
   */
  const people = scheduleXmlResourceBlocks(sheet, uidOf, input.pool ?? []);
  if (people) {
    out.push(`  <CalendarUID>${people.projectCalendarUid}</CalendarUID>`);
    out.push(...people.calendars);
  }
  out.push(`  <Tasks>`);

  let links = 0;
  let constraints = 0;
  let elapsed = 0;
  let notes = 0;
  let manual = 0;
  let hammocks = 0;
  let recurring = 0;
  /** Tasks whose work the engine laid in pieces — written as timephased work below. */
  const splitTasks: { uid: number; task: TaskResult; days: number }[] = [];

  // ⚠ The tree indexed ONCE — `childrenOf` and `depthOf` per row each scanned the whole sheet,
  // which made this export quadratic (6 s at 5,000 rows, 2026-10-02). Same children, same depths.
  const childrenByParent = childrenIndex(sheet.rows);
  const depths = depthIndex(sheet.rows);
  for (const row of sheet.rows) {
    const id = String(row.id);
    const uid = uidOf.get(id)!;
    const task = result?.tasks.get(id);
    const kids = childrenByParent.get(row.id) ?? [];
    const isSummary = kids.length > 0;

    out.push(`    <Task>`);
    out.push(`      <UID>${uid}</UID>`);
    out.push(`      <ID>${uid}</ID>`);
    out.push(`      <Name>${xmlEscape(str(row, nameId) ?? "")}</Name>`);
    out.push(`      <OutlineLevel>${(depths.get(row.id) ?? 0) + 1}</OutlineLevel>`);
    out.push(`      <Summary>${isSummary ? 1 : 0}</Summary>`);
    /**
     * A recurring task (0.6.5) — the format's own flag on the summary. ⚠ The PATTERN has no element
     * in the format, so only the flag travels; the occurrences are written as ordinary tasks with their
     * Start No Earlier Than dates, which is what the importer reads the pattern back from.
     */
    if (isSummary && (sheet.recurrences ?? {})[id]) {
      out.push(`      <Recurring>1</Recurring>`);
      recurring++;
    }

    /**
     * ⚠⚠ **A SUMMARY WRITES NO `<Duration>` AT ALL, and that is a correction.**
     * It first wrote the engine's span as `finishDay - startDay + 1`, which is a
     * count of CALENDAR days — and `<Duration>` is WORKING time. The demo sheet's
     * top summary went out as `PT240H0M0S`: thirty calendar days offered to a
     * reader that would take it as thirty WORKING days, six weeks, silently.
     *
     * ⚠⚠ **Found by reading the artefact, not by a test.** `scheduleXmlRoundTrip.test.ts`
     * compares durations on the LEAVES only — deliberately, because a summary's
     * duration is derived — so the round trip was green in both states. The same
     * shape as this repo's y-flip test, which was true before and after the bug.
     *
     * Omitting it is also the CORRECT thing rather than merely the safe one: a
     * summary's duration is derived from its children in both products, so the
     * reader computes it, and our own importer ignores the value on any row that
     * has children. Nothing has to guess a number that means two different
     * things on the two sides of the file.
     */
    let days: number | null = null;
    if (!isSummary && task?.role === "hammock") {
      days = task.spanDays ?? 0;
      hammocks++;
    } else if (!isSummary) {
      const raw = str(row, durId);
      if (raw !== undefined) {
        try {
          const parsed = parseDuration(raw, hoursPerDay);
          days = parsed.days;
          /**
           * ⚠⚠ **AN ELAPSED DURATION IS CALENDAR TIME AND `<Duration>` IS
           * WORKING TIME.** `7ed` is seven calendar days including its weekend;
           * `PT56H0M0S` tells the reader seven WORKING days, which is nine
           * calendar days, and the programme silently gets longer.
           *
           * ⚠ **This is the SAME defect the block below already records for
           * summaries** — *"a CALENDAR span written into a field that means
           * WORKING time"* — in a second place in the same file, and it shipped.
           * Found on 2026-08-31 by reading the XER artefact, where the identical
           * mistake was fresh enough to notice.
           *
           * ⛔ **There is no honest conversion.** Schedule XML expresses elapsed
           * durations through `DurationFormat` codes this exporter does not
           * write and cannot verify, and re-deriving working time from the
           * engine's span is the calendar arithmetic the importer's header warns
           * against. So it is DECLARED. ⚠ The DATES are correct either way —
           * the engine computed them under the elapsed rule and they are written
           * above — so a reader that trusts dates is fine and a reader that
           * reschedules is not.
           */
          if (parsed.elapsed) elapsed++;
        } catch {
          // ⚠ The ROW still exports — `io/fidelity.ts` records that losing a row
          // over one unreadable cell is the real data loss.
          report?.failed(uid, `Duration ${JSON.stringify(raw)} could not be read`);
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
    if (days !== null) out.push(`      <Duration>${hoursToIsoDuration(days * hoursPerDay)}</Duration>`);
    if (task && days !== null && !isSummary && (task.segments?.length ?? 0) > 1) splitTasks.push({ uid, task, days });
    out.push(`      <Milestone>${milestone ? 1 : 0}</Milestone>`);

    if (task) {
      out.push(`      <Start>${startAt(task.start)}</Start>`);
      out.push(`      <Finish>${finishAt(task.finish)}</Finish>`);
    }

    /**
     * §4.7's percent, and ⚠⚠ **the two-scale trap in `model/percentScale.test.ts`
     * seen from the writing side**: the authored cell is 0–1 and the engine's
     * result is 0–100. Schedule XML wants 0–100. Reading the authored cell and writing it
     * unscaled would export a 40%-complete task as 0% and lose every actual on
     * the sheet without a single error.
     */
    // §4.7's headline (§18.2.1, Scheduling ▸ Progress). ⚠⚠ This block used to
    // hold its own copy of the 0–1 / 0–100 conversion, with a comment
    // explaining it; the conversion is now in `headlinePercentOf`, which is the
    // only place in the product that does it. Schedule XML has exactly one
    // `<PercentComplete>`, so this file has always been choosing a basis.
    const pct = headlinePercentOf(sheet, row, task);
    out.push(`      <PercentComplete>${Math.round(pct)}</PercentComplete>`);

    const aStart = str(row, actualStartId);
    const aFinish = str(row, actualFinishId);
    if (aStart) out.push(`      <ActualStart>${startAt(aStart)}</ActualStart>`);
    if (aFinish) out.push(`      <ActualFinish>${finishAt(aFinish)}</ActualFinish>`);

    if (str(row, schedulingId) === "manual") {
      out.push(`      <Manual>1</Manual>`);
      manual++;
    }

    const constraint = str(row, constraintId);
    const code = constraint ? CONSTRAINT_CODES.get(constraint) : undefined;
    if (code) {
      out.push(`      <ConstraintType>${code}</ConstraintType>`);
      const cd = str(row, constraintDateId);
      if (cd) out.push(`      <ConstraintDate>${startAt(cd)}</ConstraintDate>`);
      constraints++;
    }

    /**
     * ⚠ The Notes COLUMN the importer creates, matched by name so a round trip
     * returns it to the same place. It is an ordinary text column here, not a
     * system one, so there is nothing else to recognise it by.
     */
    const notesCol = sheet.columns.find((c) => !c.system && c.name === "Notes");
    const note = notesCol ? str(row, notesCol.id) : undefined;
    if (note) {
      out.push(`      <Notes>${xmlEscape(note)}</Notes>`);
      notes++;
    }

    if (predId) {
      for (const link of readLinks(cell(row, predId))) {
        const fromUid = uidOf.get(String(link.from));
        if (!fromUid) {
          report?.dropped(
            "relationship",
            "a predecessor pointed at a row that is not in this sheet",
          );
          continue;
        }
        out.push(`      <PredecessorLink>`);
        out.push(`        <PredecessorUID>${fromUid}</PredecessorUID>`);
        out.push(`        <Type>${LINK_CODES.get(link.type) ?? "1"}</Type>`);
        // ⚠ 7 = days, 8 = elapsed days. `LinkLag` is in tenths of a minute either way; the
        // format says which minutes — working ones, or every minute of the clock.
        if (link.lagElapsed) {
          out.push(`        <LinkLag>${elapsedDaysToLinkLag(link.lagDays)}</LinkLag>`);
          out.push(`        <LagFormat>${ELAPSED_DAYS_LAG_FORMAT}</LagFormat>`);
        } else {
          out.push(`        <LinkLag>${daysToLinkLag(link.lagDays, hoursPerDay)}</LinkLag>`);
          out.push(`        <LagFormat>7</LagFormat>`);
        }
        out.push(`      </PredecessorLink>`);
        links++;
      }
    }

    out.push(`    </Task>`);
  }

  out.push(`  </Tasks>`);
  if (people) out.push(...people.resources);
  /**
   * ONE `<Assignments>` block for both kinds the format carries here: the people assigned to rows
   * (§7.3, with their calendars above) and the split tasks' timephased work (§4.2). The UIDs run on
   * from one to the other, so no two assignments share one.
   */
  const assignmentLines = [
    ...(people?.assignments ?? []),
    ...(splitTasks.length ? splitAssignments(splitTasks, hoursPerDay, (people?.counts.assignments ?? 0) + 1) : []),
  ];
  if (assignmentLines.length) out.push("  <Assignments>", ...assignmentLines, "  </Assignments>");
  out.push(`</Project>`);

  if (report) {
    report.carried("task", sheet.rows.length);
    if (links) report.carried("relationship", links);
    if (constraints) report.carried("constraint", constraints);
    if (notes) report.carried("notes", notes);
    if (manual) report.carried("manually scheduled task", manual);
    if (recurring) {
      report.approximated(
        "recurring task",
        "Each recurring task is flagged as recurring and its occurrences are written as ordinary tasks on their dates. The format has no place for the pattern itself, so it is worked out again from the occurrences' dates when the file is opened here; another scheduler shows the occurrences but not the pattern.",
        recurring,
      );
    }
    if (elapsed) {
    report.approximated(
        "elapsed duration",
        "An elapsed duration is calendar time; <Duration> is working time and Schedule XML carries no elapsed flag here. The DATES are written correctly, but a reader that reschedules will lengthen these tasks.",
        elapsed,
      );
    }
    /**
     * §4.2's split task — CARRIED since 2026-10-18: the pause is written as the format writes one,
     * a stretch of no work in the task's timephased work (`splitAssignments`). Until then it was
     * reported approximated, with only the dates holding the pause. Counted from the schedule, so
     * only a pause that actually moved a date is named — the same rows the block was written for.
     */
    if (splitTasks.length) report.carried("split task", splitTasks.length);

    /**
     * ⚠⚠ **The mirror of the importer's dropped list, and it must stay a
     * mirror.** Each of these is something the SHEET holds and this format is
     * not being asked to carry — said out loud, because §17.3 exists so that an
     * export can be trusted, and an export that quietly leaves things behind is
     * exactly what §17.2's promise is not.
     */
    if (!result) {
    report.approximated(
        "dates",
        "The sheet is not scheduled, so no dates are written. The reading application will compute them from the logic on open.",
      );
    }

    /**
     * ⚠⚠ **THE NAME COLUMN IS NOT A CUSTOM COLUMN, AND THIS COUNTED IT.**
     * `createScheduleSheet`'s first column — "Task name" — carries **no `system`
     * marker**, so `!c.system` was true of it and every export reported one more
     * dropped column than it dropped, blaming a column written as `<Name>` on
     * every single task.
     *
     * ⚠ Found while writing the mutation kill below, not by the mutation: the
     * fixture's true count was 1 where the test expected 0, and the extra one was
     * this. **A report that overstates a loss spends the only instrument the user
     * has for judging what a file cost them.**
     */
    const custom = sheet.columns.filter((c) => !c.system && c.id !== nameId && c.name !== "Notes").length;
    if (custom) {
      report.dropped(
        "custom column",
        "The format carries these as ExtendedAttribute definitions, which this export does not write yet. Export CSV or XLSX alongside if you need them.",
        custom,
      );
    }
    if (sheet.formatRules.length) {
      report.dropped(
        "conditional formatting rule",
        "Conditional formatting styles the grid and the bars. The format has its own formatting model and nothing maps onto it.",
        sheet.formatRules.length,
      );
    }
    if (sheet.baselines.length) {
      const used = activeBaseline(sheet, input.compareBaselineId);
      report.dropped(
        "baseline",
        used
          ? `The baselines themselves are not written, so "${used.name}" does not travel. Re-baseline after opening.`
          : "The baselines themselves are not written. Re-baseline after opening.",
        sheet.baselines.length,
      );
    }
    const assigned = Object.values(sheet.assignments).filter((a) => a.length > 0).length;
    if (people) {
      report.carried("resource", people.counts.resources);
      report.carried("resource assignment", people.counts.assignments);
      if (people.counts.personCalendars) report.carried("resource calendar", people.counts.personCalendars);
      const hours = Object.values(sheet.assignments).flat().filter((a) => a.unitKind === "hours").length;
      if (hours) {
        report.approximated(
          "assignment in hours",
          "An assignment stated as a number of hours is written as one full unit; the format's units are a rate, not a total.",
          hours,
        );
      }
    } else if (assigned) {
      report.dropped(
        "resource assignment",
        "People and plant assigned to rows are not written as assignments yet.",
        assigned,
      );
    }
    /**
     * ⚠ Calendars are APPROXIMATED, not dropped, and the distinction is the one
     * `export/csv.ts` draws about hierarchy: nothing is lost from the file, but
     * every task lands on the reader's default calendar rather than the one it
     * was scheduled against — so the dates are right and the durations may be
     * re-derived differently.
     */
    if (hammocks) {
      report.approximated(
        "hammock",
        "exported with computed duration and dates — Schedule XML has no native hammock type",
        hammocks,
      );
    }
    report.approximated(
      "calendar",
      people
        ? `The project calendar and people's own calendars are written; other named calendars on rows are not, and every task carries a ${hoursPerDay}-hour day. Dates are exported as scheduled, so they do not move.`
        : `No calendar definitions are written; every task carries a ${hoursPerDay}-hour day. Dates are exported as scheduled, so they do not move.`,
    );
  }

  // ⚠ Trailing newline: this is a text artefact, and a file that does not end in
  // one is the kind of thing a diff and a shell both complain about.
  return out.join("\n") + "\n";
}
