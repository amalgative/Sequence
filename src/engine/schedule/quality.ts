/**
 * Schedule quality — `spec.md` §5.4, ROADMAP 1.11.
 *
 * The DCMA 14-point assessment. AEC schedulers already know it and clients
 * already ask for it, and no mid-market tool ships it — that is the whole reason
 * it is in the spec.
 *
 * It is also **the engine's test oracle** (`plan.md` §4.4): the same rules that
 * grade a user's schedule grade ours. A programme the engine produces should be
 * able to state its own quality, and a check that disagrees with a hand-computed
 * fixture means one of the two is wrong.
 *
 * **Checks that cannot run say so.** Several DCMA points need data this engine
 * does not have yet — a baseline, resource assignments. They return
 * `notApplicable` with the reason, never a silent pass. A 14-point report where
 * four points quietly scored themselves is worse than one that admits to ten
 * (`plan.md` invariant 8: no silent truncation).
 *
 * **A check somebody has switched off says so too, and in its own words.**
 * §18.2.1 gives Scheduling ▸ Quality *"which DCMA checks run and their
 * thresholds"*, so `skipChecks` names the refs a person does not want graded.
 * Two rules follow from the paragraph above and neither is negotiable:
 *
 *   · **The row STAYS IN THE REPORT.** Dropping it would leave a seventeen-point
 *     assessment silently returning fourteen points, which is the truncation
 *     invariant 8 forbids, arrived at through the front door.
 *   · **It gets its OWN status, `deselected`, never `notApplicable`.** "You
 *     switched this off" and "this engine has no baseline to run it against" are
 *     different findings about different people, and this module already goes out
 *     of its way not to conflate two of those — see `ownerReaderFor` under
 *     `ownerOf` below, where an absent reader and a reader answering `null` are
 *     kept apart for exactly the same reason.
 */

import { schedule } from "./schedule";
import { toDayIndex } from "../../model/dates";
import { HARD_CONSTRAINTS, type Baseline, type ConstraintType } from "../../model";
import { varianceFor } from "../../model/baseline";
import type { ScheduleInput, ScheduleResult, TaskInput } from "./types";

/**
 * ⚠⚠ **`deselected` is NOT a fourth flavour of `notApplicable`.** It means the
 * person asked for this check to be left out; `notApplicable` means the check
 * asked for data nobody has. A reader who cannot tell those apart cannot tell
 * whether to go and find a baseline or to go and change a setting.
 */
export type CheckStatus = "pass" | "fail" | "notApplicable" | "deselected";

/**
 * How each status reads in a scorecard.
 *
 * ⚠⚠ **The four must be FOUR DIFFERENT WORDS, and `deselected` against
 * `notApplicable` is the pair that matters.** The statuses were split so that "we
 * could not grade this" and "you asked us not to" are distinguishable; a panel
 * that printed the same "n/a" for both would put the conflation back on the
 * screen, where it is the only place a person would ever have seen it.
 *
 * ⚠ Here rather than in the panel because this module already owns the report's
 * words — every check's name, threshold and note is written above — and a second
 * vocabulary in `ui/` would be a list to keep in step.
 */
export const CHECK_STATUS_TEXT: Record<CheckStatus, string> = {
  pass: "pass",
  fail: "fail",
  notApplicable: "n/a",
  deselected: "switched off",
};

export interface CheckResult {
  /** DCMA number, or `M#` for Sequence's own additions. */
  ref: string;
  name: string;
  status: CheckStatus;
  /** The measured value — a count, a percentage, or an index. */
  value: number | null;
  threshold: string;
  /** Rows that tripped it, so the result is clickable rather than a number. */
  rows: string[];
  note?: string;
}

export interface QualityOptions {
  /** DCMA's "high" cut-off, in working days. 44 is the standard. */
  highDays?: number;
  /** Tolerances, as a fraction. DCMA uses 5% for most. */
  tolerance?: number;
  /**
   * The refs a person has switched OFF — §18.2.1's *"which DCMA checks run"*,
   * authored as `quality.checksSkipped`.
   *
   * ⚠⚠ **A SKIP LIST, not a run list, and the default therefore RUNS
   * EVERYTHING.** Storing the checks that run would mean a saved list written
   * today silently excludes the check added tomorrow — every existing workspace
   * quietly dropping a point of the assessment on upgrade, which is the silent
   * truncation this module's header is about. Absent, empty and unknown refs all
   * mean the same thing here: grade it.
   *
   * ⚠ Unknown refs are ignored rather than rejected. A settings file from a
   * later build naming a check this one has not got is not an error worth
   * failing a schedule assessment over.
   */
  skipChecks?: readonly string[];
  /**
   * The primary baseline (§5.1). Checks 11 and 14 need it; without one they
   * report `notApplicable` with the reason rather than scoring themselves.
   */
  baseline?: Baseline;
  /**
   * §7.7's owner of a row, for M3. `model/owner.ts` builds one from a sheet.
   *
   * ⚠⚠ **Absent is NOT "everything is unowned".** A reader returning `null` for
   * every row and no reader at all are opposite findings — the first is a
   * programme with no accountability anywhere, the second is a sheet that has no
   * Owner column to check. `ownerReaderFor` returns `undefined` in the second
   * case precisely so this stays `notApplicable` instead of failing every row of
   * a sheet that was never asked the question.
   */
  ownerOf?: (rowId: string) => string | null;
  /**
   * Whether a row carries any §7.3 assignment — DCMA 10.
   *
   * ⚠ Injected for the reason the baseline is passed in: `TaskInput` is
   * scheduling inputs and an assignment changes no dates (§7.4's default is
   * Fixed Duration, non-effort-driven).
   *
   * ⚠⚠ **Absent means resourcing is not enabled on the project, and 10 reports
   * `notApplicable`.** §7.2 makes resourcing opt-in per project, so an
   * unresourced programme has not failed the check — it declined to take it.
   * Callers pass this only when `sheet.resourcingEnabled`.
   *
   * ⚠⚠ **`isResourced` and `ownerOf` are the same shape and DIFFERENT questions.**
   * 10 counts rows with no resource *assigned*; M3 counts rows with no *owner*.
   * A programme can be fully owned and entirely unresourced — the two arrived a
   * commit apart and a test asserts both statuses at once so they cannot be
   * quietly collapsed into one reader later.
   */
  isResourced?: (rowId: string) => boolean;
  /** Optional display label resolver for check notes (e.g., `Row 2 (Task Name)`). */
  labelOf?: (rowId: string) => string | undefined;
  /**
   * Whether a row is an OCCURRENCE of a recurring task (`model/recurrence.ts`).
   * Left out of DCMA check 1 (open ends) and unlinked check 6 (high float).
   */
  isOccurrence?: (rowId: string) => boolean;
}

const DEFAULTS = { highDays: 44, tolerance: 0.05 };

/**
 * The authored thresholds, in the units this module takes.
 *
 * ⚠⚠ **ONE PLACE FOR THE `/ 100`, and that is the whole reason this exists.**
 * There are TWO callers — `ui/panels/QualityPanel.tsx` and
 * `schedule.checkQuality` — and a percentage converted at each of them is two
 * lists kept in step: one caller updated and the other not means the panel and
 * the action grade the same programme differently, and both look right.
 *
 * ⚠ A structural parameter rather than `UserSettings`, so the engine does not
 * import the settings schema to convert two numbers.
 */
export function thresholdsFrom(quality: { highDays: number; tolerancePercent: number }): {
  highDays: number;
  tolerance: number;
} {
  return { highDays: quality.highDays, tolerance: quality.tolerancePercent / 100 };
}

/** Rows the checks ignore: summaries derive, and completed work is history. */
function eligible(tasks: TaskInput[], result: ScheduleResult): TaskInput[] {
  const parents = new Set(tasks.map((t) => t.parentId).filter(Boolean));
  return tasks.filter((t) => !parents.has(t.id) && result.tasks.get(t.id)?.status !== "complete");
}

export function checkQuality(
  input: ScheduleInput,
  result: ScheduleResult,
  options: QualityOptions = {},
): CheckResult[] {
  const { highDays, tolerance } = { ...DEFAULTS, ...options };
  const baseline = options.baseline;
  const rows = eligible(input.tasks, result);
  /**
   * Checks 11 and 14 are the two that must see COMPLETED work: a task that
   * finished late is exactly a missed task, and BEI is the count of what
   * actually got finished. Grading them over `rows` — which excludes completed
   * work, correctly, for every other check — made BEI read 0 on a project that
   * had genuinely delivered half of what it promised.
   */
  const parents = new Set(input.tasks.map((t) => t.parentId).filter(Boolean));
  const allTasks = input.tasks.filter((t) => !parents.has(t.id));
  const n = rows.length || 1;
  const pct = (count: number) => count / n;
  const within = (count: number) => (pct(count) <= tolerance ? "pass" : "fail");
  const out: CheckResult[] = [];

  const nonHammockRows = rows.filter((t) => !t.hammock);
  const nh = nonHammockRows.length || 1;
  const pctNh = (count: number) => count / nh;
  const withinNh = (count: number) => (pctNh(count) <= tolerance ? "pass" : "fail");

  // 1. Logic — every row should have a predecessor and a successor, EXCEPT the
  // project's own start and finish. Every acyclic schedule has exactly one row
  // with nothing before it and one with nothing after it; counting those two as
  // defects would fail every valid programme ever written, so DCMA excuses them.
  // One each, not all: five unrelated rows starting on day one are four dangling
  // rows and a start milestone.
  // ⚠ Hammocks (§4.11) and recurring occurrences (`isOccurrence`) are excluded: neither uses predecessor logic.
  const isOccurrence = options.isOccurrence ?? (() => false);
  const logicRows = nonHammockRows.filter((t) => !isOccurrence(t.id));
  const skippedOccurrences = nonHammockRows.length - logicRows.length;
  const noSuccessor = new Set(result.openEnds.noSuccessor);
  const noPredAll = logicRows.filter((t) => (t.predecessors ?? []).length === 0);
  const noSuccAll = logicRows.filter((t) => noSuccessor.has(t.id));
  const earliest = idOf(argMin(noPredAll, (t) => result.tasks.get(t.id)?.start ?? "9999"));
  const latest = idOf(argMax(noSuccAll, (t) => result.tasks.get(t.id)?.finish ?? "0000"));
  const openEnds = [
    ...new Set([
      ...noPredAll.filter((t) => t.id !== earliest).map((t) => t.id),
      ...noSuccAll.filter((t) => t.id !== latest).map((t) => t.id),
    ]),
  ];
  const openShare = openEnds.length / (logicRows.length || 1);
  out.push({
    ref: "1",
    name: "Logic (open ends)",
    status: openShare <= tolerance ? "pass" : "fail",
    value: round(openShare * 100),
    threshold: `≤ ${tolerance * 100}%`,
    rows: openEnds,
    note:
      "An open end is not an error, but a critical path built over them is fiction." +
      (skippedOccurrences > 0
        ? ` ${skippedOccurrences} ${skippedOccurrences === 1 ? "occurrence" : "occurrences"} of recurring tasks ${skippedOccurrences === 1 ? "is" : "are"} not counted: each is held on its date by its pattern, not by logic.`
        : ""),
  });

  // 2. Leads — negative lag. Usually a missing activity wearing a disguise.
  const leads = rows.filter((t) => (t.predecessors ?? []).some((l) => l.lagDays < 0)).map((t) => t.id);
  out.push({
    ref: "2",
    name: "Leads (negative lag)",
    status: leads.length === 0 ? "pass" : "fail",
    value: leads.length,
    threshold: "0",
    rows: leads,
  });

  // 3. Lags.
  const lags = rows.filter((t) => (t.predecessors ?? []).some((l) => l.lagDays > 0)).map((t) => t.id);
  out.push({
    ref: "3",
    name: "Lags",
    status: within(lags.length),
    value: round(pct(lags.length) * 100),
    threshold: `≤ ${tolerance * 100}%`,
    rows: lags,
  });

  // 4. Relationship types — FS should dominate.
  const links = rows.flatMap((t) => (t.predecessors ?? []).map((l) => ({ id: t.id, l })));
  const fs = links.filter((x) => x.l.type === "FS").length;
  const fsPct = links.length === 0 ? 100 : (fs / links.length) * 100;
  out.push({
    ref: "4",
    name: "Relationship types (FS share)",
    status: links.length === 0 ? "notApplicable" : fsPct >= 90 ? "pass" : "fail",
    value: links.length === 0 ? null : round(fsPct),
    threshold: "≥ 90%",
    rows: links.filter((x) => x.l.type !== "FS").map((x) => x.id),
    note: links.length === 0 ? "No relationships to assess." : undefined,
  });

  // 5. Hard constraints — the most common way a programme is made to look achievable.
  const hard = rows
    .filter((t) => t.constraint && HARD_CONSTRAINTS.has(t.constraint as ConstraintType))
    .map((t) => t.id);
  out.push({
    ref: "5",
    name: "Hard constraints",
    status: within(hard.length),
    value: round(pct(hard.length) * 100),
    threshold: `≤ ${tolerance * 100}%`,
    rows: hard,
  });

  // 6. High float.
  // ⚠ A row with no float (`null` — finished, 2026-10-02) is not high float and
  // not negative float: it is not applicable. `rows` already leaves finished work
  // out; the explicit null test keeps that true if `eligible` ever changes,
  // rather than leaning on `null ?? 0` reading blank as zero.
  //
  // ⚠ An occurrence of a recurring task with nothing after it is left out (`isOccurrence`): its float
  // is only the distance from a meeting to the project's finish, which is high by design. One that
  // something follows has a real path, and is graded like any task.
  const floatOf = (id: string): number | null => result.tasks.get(id)?.totalFloat ?? null;
  const floatRows = rows.filter((t) => !(isOccurrence(t.id) && noSuccessor.has(t.id)));
  const highFloat = floatRows
    .filter((t) => { const f = floatOf(t.id); return f !== null && f > highDays; })
    .map((t) => t.id);
  const floatShare = highFloat.length / (floatRows.length || 1);
  out.push({
    ref: "6",
    name: `High float (> ${highDays}d)`,
    status: floatShare <= tolerance ? "pass" : "fail",
    value: round(floatShare * 100),
    threshold: `≤ ${tolerance * 100}%`,
    rows: highFloat,
    ...(floatRows.length < rows.length
      ? { note: `${rows.length - floatRows.length} unlinked ${rows.length - floatRows.length === 1 ? "occurrence" : "occurrences"} of recurring tasks ${rows.length - floatRows.length === 1 ? "is" : "are"} not counted: with nothing after ${rows.length - floatRows.length === 1 ? "it" : "them"}, float only measures the distance to the project's finish.` }
      : {}),
  });

  // 7. Negative float — preserved by the engine precisely so it can be counted.
  const negFloat = rows
    .filter((t) => { const f = floatOf(t.id); return f !== null && f < 0; })
    .map((t) => t.id);
  out.push({
    ref: "7",
    name: "Negative float",
    status: negFloat.length === 0 ? "pass" : "fail",
    value: negFloat.length,
    threshold: "0",
    rows: negFloat,
  });

  // 8. High duration (§4.11: hammocks span support periods by design and are excluded).
  const highDur = nonHammockRows.filter((t) => t.durationDays > highDays).map((t) => t.id);
  out.push({
    ref: "8",
    name: `High duration (> ${highDays}d)`,
    status: withinNh(highDur.length),
    value: round(pctNh(highDur.length) * 100),
    threshold: `≤ ${tolerance * 100}%`,
    rows: highDur,
  });

  // 9. Invalid dates — actuals in the future, forecasts in the past.
  const invalid: string[] = [];
  if (input.dataDate) {
    for (const t of input.tasks) {
      if (t.actualStart && t.actualStart > input.dataDate) invalid.push(t.id);
      else if (t.actualFinish && t.actualFinish > input.dataDate) invalid.push(t.id);
      else {
        const r = result.tasks.get(t.id);
        if (r && r.status === "notStarted" && r.start < input.dataDate) invalid.push(t.id);
      }
    }
  }
  out.push({
    ref: "9",
    name: "Invalid dates",
    status: !input.dataDate ? "notApplicable" : invalid.length === 0 ? "pass" : "fail",
    value: input.dataDate ? invalid.length : null,
    threshold: "0",
    rows: [...new Set(invalid)],
    note: input.dataDate ? undefined : "No data date set — nothing to measure actuals against.",
  });

  /**
   * 10. Resources assigned — §7.3, and the first time this check has been able
   * to run since Phase 1.
   *
   * ⚠⚠ **`notApplicable` when resourcing is OFF, not `fail`.** §7.2 says "a
   * project can run scheduling without resourcing indefinitely; most first
   * programmes do", so an unresourced programme that never opted in has not
   * failed a check — it declined to take it. Scoring it as 100% unresourced
   * would fail every programme in existence the day this shipped, which is the
   * opposite of what invariant 8 asks for.
   *
   * ⚠ Distinct from M3's absent-reader case in the same way and for the same
   * reason: "was never asked" and "answered badly" are different findings.
   */
  if (!options.isResourced) {
    out.push({
      ref: "10",
      name: "Resources assigned",
      status: "notApplicable",
      value: null,
      threshold: `≤ ${tolerance * 100}% unresourced`,
      rows: [],
      note: "Resourcing is not enabled on this project.",
    });
  } else {
    const read = options.isResourced;
    const unresourced = rows.filter((t) => !read(t.id)).map((t) => t.id);
    out.push({
      ref: "10",
      name: "Resources assigned",
      status: within(unresourced.length),
      value: round(pct(unresourced.length) * 100),
      threshold: `≤ ${tolerance * 100}% unresourced`,
      rows: unresourced,
      note: "A row with no assignment cannot be levelled or costed.",
    });
  }
  // 11. Missed tasks — finished later than the baseline said, or should have
  // finished by the data date and has not.
  if (!baseline) {
    out.push({
      ref: "11",
      name: "Missed tasks vs baseline",
      status: "notApplicable",
      value: null,
      threshold: `≤ ${tolerance * 100}%`,
      rows: [],
      note: "No primary baseline set — nothing to measure against.",
    });
  } else {
    const missed = allTasks
      .filter((t) => {
        const r = result.tasks.get(t.id);
        if (!r) return false;
        const v = varianceFor(baseline, t.id, {
          start: r.start,
          finish: r.finish,
          durationDays: 0,
        });
        // Unbaselined rows are not "missed" — they were never promised (§5.1).
        return v.status === "late";
      })
      .map((t) => t.id);
    out.push({
      ref: "11",
      name: "Missed tasks vs baseline",
      status: missed.length / (allTasks.length || 1) <= tolerance ? "pass" : "fail",
      value: round((missed.length / (allTasks.length || 1)) * 100),
      threshold: `≤ ${tolerance * 100}%`,
      rows: missed,
      note: baseline.partial ? "This baseline is partial; uncovered rows are excluded." : undefined,
    });
  }

  // 12. Critical path test — the only check that is an experiment rather than a
  // count. Inject a large delay on a critical row and confirm the project finish
  // actually moves. A critical path that does not propagate is not a critical
  // path, and no amount of counting would reveal it.
  out.push(criticalPathTest(input, result, highDays, options.labelOf));

  // 13. CPLI — critical path length index, against an imposed finish.
  out.push(cpli(input, result));

  // 14. BEI — tasks actually completed, over tasks the baseline said would be
  // complete by the data date. Below 1.0 means the job is finishing work slower
  // than it promised to.
  if (!baseline || !input.dataDate) {
    out.push({
      ref: "14",
      name: "Baseline Execution Index (BEI)",
      status: "notApplicable",
      value: null,
      threshold: "≥ 0.95",
      rows: [],
      note: !baseline ? "No primary baseline set." : "No data date set — BEI is measured at one.",
    });
  } else {
    const dueByNow = allTasks.filter((t) => {
      const b = baseline.rows[t.id];
      return b && b.finish <= input.dataDate!;
    });
    const done = dueByNow.filter((t) => result.tasks.get(t.id)?.status === "complete");
    const bei = dueByNow.length === 0 ? 1 : done.length / dueByNow.length;
    out.push({
      ref: "14",
      name: "Baseline Execution Index (BEI)",
      status: bei >= 0.95 ? "pass" : "fail",
      value: round(bei, 3),
      threshold: "≥ 0.95",
      rows: dueByNow.filter((t) => !done.includes(t)).map((t) => t.id),
      note: `${done.length} of ${dueByNow.length} tasks the baseline had finishing by the data date are complete.`,
    });
  }

  // Sequence's own additions — §5.4's closing paragraph.
  const manual = rows.filter((t) => t.scheduling === "manual").map((t) => t.id);
  out.push({
    ref: "M1",
    name: "Manually scheduled rows",
    status: within(manual.length),
    value: round(pct(manual.length) * 100),
    threshold: `≤ ${tolerance * 100}%`,
    rows: manual,
    note: "A manual row does not obey its own logic.",
  });

  const conflicted = [...result.tasks.values()]
    .filter((r) => r.explanation.manualConflict)
    .map((r) => r.id);
  out.push({
    ref: "M2",
    name: "Manual rows contradicting their logic",
    status: conflicted.length === 0 ? "pass" : "fail",
    value: conflicted.length,
    threshold: "0",
    rows: conflicted,
  });

  /**
   * M3 — §5.4's "rows with no owner", and §7.7's reason for wanting it: "unowned
   * work is the most reliable predictor of late work".
   *
   * ⚠⚠ **This is NOT DCMA 10.** Ten counts rows with no *resource assigned*; M3
   * counts rows with no *owner*. An owner is accountability and an assignment is
   * capacity, and a programme can be fully owned and entirely unresourced — a
   * test asserts both statuses in one place so the two readers cannot be quietly
   * collapsed. Reading a green M3 as a resourced schedule is the misreading this
   * comment exists to stop. ⚠ It used to add "because §7.1's pool is unbuilt",
   * which stopped being true on 2026-08-12.
   */
  if (!options.ownerOf) {
    out.push({
      ref: "M3",
      name: "Rows with no owner",
      status: "notApplicable",
      value: null,
      threshold: `≤ ${tolerance * 100}%`,
      rows: [],
      note: "This sheet has no Owner column. Open it again to have one added.",
    });
  } else {
    const read = options.ownerOf;
    const unowned = rows.filter((t) => read(t.id) === null).map((t) => t.id);
    out.push({
      ref: "M3",
      name: "Rows with no owner",
      status: within(unowned.length),
      value: round(pct(unowned.length) * 100),
      threshold: `≤ ${tolerance * 100}%`,
      rows: unowned,
      note: "Unowned work is the most reliable predictor of late work. An owner is accountable, not assigned — this is not DCMA 10.",
    });
  }

  /**
   * §18.2.1's selection, applied in ONE place at the end.
   *
   * ⚠⚠ **`map`, never `filter`.** The count of rows this function returns is the
   * count of points the assessment has, and a person switching off DCMA 3 has
   * not made it a sixteen-point assessment — they have asked for one point not to
   * be graded. `filter` here would be the silent truncation the header forbids,
   * and it would look identical to a check that had crashed.
   *
   * ⚠ One site rather than seventeen guards: the seventeen `push` calls above
   * each carry a name and a threshold that the deselected row must keep, and a
   * guard at each one would need its own copy of both. The cost is that the
   * measurement is taken and then discarded — including check 12's perturbation,
   * which re-runs the scheduler. That is a real cost and a deliberate trade:
   * seventeen skeleton rows able to drift from the checks they stand in for is
   * a worse one.
   */
  const skipped = new Set(options.skipChecks ?? []);
  return out.map((c) => (skipped.has(c.ref) ? deselect(c) : c));
}

/**
 * The row a switched-off check leaves behind.
 *
 * ⚠ The ref, the name and the threshold SURVIVE — that is what makes it a
 * point of the report that was not graded rather than a hole in it. The value
 * and the rows do not: this check measured nothing, and a number beside it would
 * be a measurement nobody asked for and nobody would know not to trust.
 */
function deselect(check: CheckResult): CheckResult {
  return {
    ...check,
    status: "deselected",
    value: null,
    rows: [],
    note: "Switched off in Settings, under Scheduling and Quality. It is listed rather than dropped, so the report still has all of its points.",
  };
}

function criticalPathTest(
  input: ScheduleInput,
  result: ScheduleResult,
  highDays: number,
  labelOf?: (rowId: string) => string | undefined,
): CheckResult {
  const criticalRow = [...result.tasks.values()].find(
    (r) => r.critical && r.role !== "summary" && r.role !== "hammock" && r.status !== "complete",
  );
  if (!criticalRow) {
    return {
      ref: "12",
      name: "Critical path test",
      status: "notApplicable",
      value: null,
      threshold: "the finish must move",
      rows: [],
      note: "No critical, incomplete row to perturb.",
    };
  }
  const bump = highDays * 15;
  // Determinism (plan.md A3) is what makes this safe: re-running the engine on a
  // modified copy cannot disturb anything, so the experiment has no side effects.
  const perturbed = schedule({
    ...input,
    tasks: input.tasks.map((t) =>
      t.id === criticalRow.id ? { ...t, durationDays: t.durationDays + bump } : t,
    ),
  });
  const moved = perturbed.projectFinish > result.projectFinish;
  const label = labelOf?.(criticalRow.id) ?? criticalRow.id;
  return {
    ref: "12",
    name: "Critical path test",
    status: moved ? "pass" : "fail",
    value: moved ? 1 : 0,
    threshold: "the finish must move",
    rows: moved ? [] : [criticalRow.id],
    note: `Added ${bump}d to ${label}; project finish ${
      moved ? `moved to ${perturbed.projectFinish}` : "did not move — the path is broken"
    }.`,
  };
}

function cpli(input: ScheduleInput, result: ScheduleResult): CheckResult {
  if (!input.imposedFinish) {
    return {
      ref: "13",
      name: "Critical Path Length Index (CPLI)",
      status: "notApplicable",
      value: null,
      threshold: "≥ 0.95",
      rows: [],
      note: "Needs an imposed finish to measure the schedule against.",
    };
  }
  // CPLI = (critical path length + total float to the imposed finish) / length.
  // 1.0 means exactly on time; below 0.95 means the remaining path does not fit.
  // ⚠ Over the rows that HAVE float. A finished row's is `null` (2026-10-02) —
  // it is not on the remaining path — and `Math.min` would read a null as 0,
  // capping the index at 1.0 on the strength of work already done.
  const floats = [...result.tasks.values()]
    .map((r) => r.totalFloat)
    .filter((f): f is number => f !== null);
  if (floats.length === 0) {
    return {
      ref: "13",
      name: "Critical Path Length Index (CPLI)",
      status: "notApplicable",
      value: null,
      threshold: "≥ 0.95",
      rows: [],
      note: "Every row is finished — there is no remaining path to measure.",
    };
  }
  const worst = Math.min(...floats);
  const days = Math.max(
    1,
    daysBetween(input.dataDate ?? input.projectStart, result.projectFinish),
  );
  const value = (days + worst) / days;
  return {
    ref: "13",
    name: "Critical Path Length Index (CPLI)",
    status: value >= 0.95 ? "pass" : "fail",
    value: round(value, 3),
    threshold: "≥ 0.95",
    rows: [],
  };
}

function daysBetween(a: string, b: string): number {
  // dates.ts owns date arithmetic. A second implementation here is how two parts
  // of one engine end up disagreeing about what a day is.
  return toDayIndex(b) - toDayIndex(a);
}

/** First item with the smallest key. Ties go to input order, so it is stable. */
function idOf(t: TaskInput | undefined): string | undefined {
  return t?.id;
}

function argMin<T>(items: T[], key: (t: T) => string): T | undefined {
  let best: T | undefined;
  let bestKey = "\uffff";
  for (const it of items) {
    const k = key(it);
    if (k < bestKey) {
      bestKey = k;
      best = it;
    }
  }
  return best;
}

function argMax<T>(items: T[], key: (t: T) => string): T | undefined {
  let best: T | undefined;
  let bestKey = "";
  for (const it of items) {
    const k = key(it);
    if (k > bestKey) {
      bestKey = k;
      best = it;
    }
  }
  return best;
}

function round(n: number, dp = 1): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

/**
 * Overall verdict. `notApplicable` never counts against a schedule.
 *
 * ⚠ Neither does `deselected`, and it is counted SEPARATELY for the reason the
 * status exists at all: "four points could not run" and "four points you asked
 * us not to run" are different sentences, and a headline that added them
 * together would be the conflation the two statuses were split to avoid.
 */
export function qualityScore(checks: CheckResult[]): {
  passed: number;
  failed: number;
  notApplicable: number;
  deselected: number;
  ran: number;
} {
  const passed = checks.filter((c) => c.status === "pass").length;
  const failed = checks.filter((c) => c.status === "fail").length;
  const notApplicable = checks.filter((c) => c.status === "notApplicable").length;
  const deselected = checks.filter((c) => c.status === "deselected").length;
  return { passed, failed, notApplicable, deselected, ran: passed + failed };
}
