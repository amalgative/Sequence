/**
 * The sheet → engine bridge.
 *
 * ⚠ **These exist because three columns were wired at one end only.**
 * `bridge.ts` has always read `actualStart`, `actualFinish` and
 * `remainingDuration`, and `SCHEDULE_SYSTEM_COLUMNS` has always named them — but
 * `factory.ts` never created the columns, so §4.7's whole update loop had no
 * cell to be typed into. Every unit test passed throughout: the engine's own
 * tests build a `ScheduleInput` directly and never go through a sheet, so
 * nothing ever asked whether the sheet could express the input.
 *
 * The tests below close the loop the only way that catches this class of bug —
 * from a CELL to a scheduled date.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { scheduleSheet, sheetToScheduleInput } from "./bridge";
import { parseDuration } from "../model/duration";
import { parseDurationCell } from "../model/coerce";
import { createRow, createScheduleSheet, demoSheet } from "../model/factory";
import type { CellValue } from "../model";
import { findSystemColumn, type Sheet } from "../model";
import { fromDayIndex } from "../model/dates";

function programme(): { sheet: Sheet; ids: string[] } {
  const base = createScheduleSheet();
  const name = base.columns[0].id;
  const dur = findSystemColumn(base.columns, "duration")!.id;
  const pred = findSystemColumn(base.columns, "predecessors")!.id;

  const a = createRow({ [name]: "Excavate", [dur]: "5d" });
  const b = createRow({ [name]: "Blinding", [dur]: "2d", [pred]: [`${a.id}:FS:0`] });
  return {
    sheet: { ...base, rows: [a, b], schedule: { ...base.schedule, dataDate: "2026-01-12" } },
    ids: [a.id, b.id],
  };
}

const col = (sheet: Sheet, system: string) => findSystemColumn(sheet.columns, system as never)!.id;

const set = (sheet: Sheet, rowId: string, columnId: string, value: CellValue): Sheet => ({
  ...sheet,
  rows: sheet.rows.map((r) => (r.id === rowId ? { ...r, cells: { ...r.cells, [columnId]: value } } : r)),
});

test("§4.7's progress columns EXIST on a scheduled sheet", () => {
  // The plain reachability check. They were absent entirely, which no amount of
  // engine testing could have surfaced.
  const { sheet } = programme();
  for (const system of ["actualStart", "actualFinish", "remainingDuration"]) {
    const c = findSystemColumn(sheet.columns, system as never);
    assert.ok(c, `no ${system} column — §4.7 cannot be entered`);
    // Hidden is fine and deliberate; absent is not. The Views panel's column
    // list is what makes a hidden column reachable (invariant 9).
    assert.equal(c.hidden, true, `${system} should ship hidden, like the constraint block`);
  }
});

test("an Actual Start moves the row's start (§4.7)", () => {
  const { sheet, ids } = programme();

  // The control: without an actual, the engine schedules from the data date.
  const before = scheduleSheet(sheet)!;
  assert.equal(before.tasks.get(ids[0])!.start, "2026-01-12");
  assert.equal(before.tasks.get(ids[0])!.status, "notStarted");

  const after = scheduleSheet(set(sheet, ids[0], col(sheet, "actualStart"), "2026-01-05"))!;
  assert.equal(after.tasks.get(ids[0])!.start, "2026-01-05", "the actual did not move the start");
  assert.equal(after.tasks.get(ids[0])!.status, "inProgress");
});

test("an Actual Finish closes the row out (§4.7)", () => {
  const { sheet, ids } = programme();
  let s = set(sheet, ids[0], col(sheet, "actualStart"), "2026-01-05");
  s = set(s, ids[0], col(sheet, "actualFinish"), "2026-01-09");

  const result = scheduleSheet(s)!;
  const task = result.tasks.get(ids[0])!;
  assert.equal(task.status, "complete");
  assert.equal(task.finish, "2026-01-09");
  assert.equal(task.remainingDays, 0, "a closed row has nothing left");
});

test("Remaining Duration drives the forecast, not the original duration", () => {
  // §4.7: "Remaining Duration is the forward-looking number and drives the
  // forecast." ⚠ The control is the pair: a 5d task started on the data date
  // with 2d remaining must finish EARLIER than the same task without the
  // override, or the column is being read and thrown away.
  const { sheet, ids } = programme();
  const started = set(sheet, ids[0], col(sheet, "actualStart"), "2026-01-12");

  const plain = scheduleSheet(started)!;
  const overridden = scheduleSheet(set(started, ids[0], col(sheet, "remainingDuration"), "2d"))!;

  assert.equal(plain.tasks.get(ids[0])!.remainingDays, 5);
  assert.equal(overridden.tasks.get(ids[0])!.remainingDays, 2);
  assert.ok(
    overridden.tasks.get(ids[0])!.finish < plain.tasks.get(ids[0])!.finish,
    "remaining duration did not shorten the forecast",
  );
});

test("progress on a predecessor pulls its successor forward", () => {
  // The end-to-end point of the whole loop: updating one row re-forecasts the
  // chain. If this passes while the columns are unreachable from the grid, the
  // product still cannot be kept current — which is exactly what had happened.
  const { sheet, ids } = programme();
  let s = set(sheet, ids[0], col(sheet, "actualStart"), "2026-01-12");
  const before = scheduleSheet(s)!.tasks.get(ids[1])!.start;

  s = set(s, ids[0], col(sheet, "remainingDuration"), "1d");
  const after = scheduleSheet(s)!.tasks.get(ids[1])!.start;

  // ⚠ EXACT dates, not `after < before`. The loose version passed while the
  // bridge was handing the engine the string "1d": that produced a NaN which
  // collapsed the predecessor's finish and still pulled the successor forward —
  // the right direction for entirely the wrong reason. A direction-only
  // assertion cannot tell a working forecast from a broken one.
  assert.equal(before, "2026-01-19", "5 days remaining from Mon 12th finishes Fri 16th");
  assert.equal(after, "2026-01-13", "1 day remaining finishes Mon 12th, so Blinding starts Tue");
});

// ---------------------------------------------------------------------------
// §4.2 — the engine reads duration UNITS, not just the leading number
// ---------------------------------------------------------------------------

/** One leaf row's scheduled span for a given duration cell. */
function spanFor(raw: string): string {
  const sheet = demoSheet();
  const dur = sheet.columns.find((c) => c.system === "duration")!;
  const parents = new Set(sheet.rows.map((r) => r.parentId).filter(Boolean));
  // ⚠ A LEAF. `demoSheet`'s first row is the summary, whose duration is derived
  // from its children — writing its duration cell changes nothing at all.
  const leaf = sheet.rows.find((r) => !parents.has(r.id))!;
  const s = {
    ...sheet,
    rows: sheet.rows.map((r) => (r.id === leaf.id ? { ...r, cells: { ...r.cells, [dur.id]: raw } } : r)),
  };
  const t = scheduleSheet(s)!.tasks.get(leaf.id)!;
  return `${t.start}→${t.finish}`;
}

test("the fixture can tell two durations apart, or nothing below means anything", () => {
  // The control. Every test here is "these two agree" or "these two differ", which
  // is worth nothing from a probe that returns the same span whatever it is given.
  assert.notEqual(spanFor("2d"), spanFor("10d"));
});

test("⚠ §4.2 — `40h` is FIVE days, not forty", () => {
  // ⚠ This was `parseFloat`, so `40h` scheduled as 40 days: a task meant to take a
  // week ran for two months. `model/duration.ts` has parsed it correctly
  // since ROADMAP 1.2 and had NO production caller — the engine's own duration
  // parser was not being used by the engine.
  assert.equal(spanFor("40h"), spanFor("5d"));
});

test("⚠ §4.2 — `2w` is ten WORKING days and `1mo` is twenty", () => {
  // Weeks and months are working weeks and months (§4.2), which is why `2w` is not
  // fourteen. Before the fix both were read as their leading digit.
  assert.equal(spanFor("2w"), spanFor("10d"));
  assert.equal(spanFor("1mo"), spanFor("20d"));
});

test("⚠ `7ed` still bypasses the calendar — the case the units exist for", () => {
  // §4.2: elapsed duration ignores every calendar. "Getting that distinction wrong
  // is how a 28-day concrete cure silently becomes 28 working days." ⚠ `elapsed`
  // used to come from a SEPARATE `/ed$/` regex over the raw cell while the number
  // came from `parseFloat`, so the two could disagree about one string.
  //
  // ⚠ **SEVEN, not three, and the fixture is why.** The project starts Monday
  // 2026-01-05, so a 3-day span ends Wednesday whether or not it counts weekends —
  // `3ed` and `3d` are the same date, and the first version of this test asserted
  // they differed and failed for a reason that had nothing to do with the code. A
  // duration has to CROSS a weekend before elapsed and working can disagree.
  assert.notEqual(spanFor("7ed"), spanFor("7d"));
  assert.equal(spanFor("7ed"), spanFor("7 edays"));
  assert.equal(spanFor("3ed"), spanFor("3d"), "…and inside one week they legitimately agree");
});

test("⚠ unreadable duration falls back to one day — it must NOT blank the programme", () => {
  // `parseDuration` throws; a throw here is caught by `scheduleSheet` and blanks
  // every date on the sheet, which is far worse than falling back on one row.
  assert.equal(spanFor("not a duration"), spanFor("1d"));
});

test("⚠ a NEGATIVE duration is refused rather than scheduled", () => {
  // `parseFloat("-3d")` returned -3 and the engine took it. `plan.md` §4.4 lists
  // "no negative durations" as a property the engine must hold.
  assert.equal(spanFor("-3d"), spanFor("1d"));
});

test("⚠ the grid's parser and the engine's parser agree on every unit", () => {
  // Two implementations of §4.2 exist — `model/coerce.ts`'s `parseDurationCell`
  // (which normalises what a person types) and `model/duration.ts`'s
  // `parseDuration` (which the engine now reads with). `coerce.ts`'s comment claims
  // it matches the engine's, and until this test NOTHING checked that. If they ever
  // drift, the grid stores one number and the engine schedules another — and both
  // look right on their own.
  for (const raw of ["5d", "2w", "40h", "1mo", "7ed", "0d", "2.5d", "3 days", "2 weeks"]) {
    const coerced = parseDurationCell(raw);
    assert.equal(coerced.ok, true, `coerce refused ${raw}`);
    const engine = parseDuration(raw);
    assert.equal(
      coerced.value,
      `${engine.days}${engine.elapsed ? "ed" : "d"}`,
      `the grid and the engine disagree about "${raw}"`,
    );
  }
});

test("§4.8 — the primary baseline's cost becomes the rollup weight, gated on costing", () => {
  // ⚠ The bridge is where the weight gets its MEANING. `TaskInput.rollupWeight`
  // is deliberately ignorant of money (see its note), so this seam is the only
  // place that can be wrong about *which* number is the budget — and it is
  // exactly the class of seam `bridge.test.ts` exists for: three columns were
  // once wired at one end only and every unit test still passed.
  const { sheet, ids } = programme();
  const [a, b] = ids;
  const withBaseline = (costingEnabled: boolean): Sheet => ({
    ...sheet,
    costingEnabled,
    schedule: { ...sheet.schedule, primaryBaselineId: "bl_1" },
    baselines: [
      {
        id: "bl_1",
        name: "Tender",
        takenAt: "2026-01-05T00:00:00.000Z",
        takenBy: "tester",
        partial: false,
        rows: {
          [a]: { start: "2026-01-05", finish: "2026-01-09", cost: 900, durationDays: 5 },
          // ⚠ Uncosted, NOT free — `Baseline.cost` is nullable precisely so these
          // two stay distinguishable, and this must reach the engine as absent.
          [b]: { start: "2026-01-12", finish: "2026-01-13", cost: null, durationDays: 2 },
        },
      },
    ],
  });

  const on = sheetToScheduleInput(withBaseline(true));
  assert.equal(on.tasks.find((t) => t.id === a)!.rollupWeight, 900);
  assert.equal(
    on.tasks.find((t) => t.id === b)!.rollupWeight,
    undefined,
    "a null baseline cost must not arrive as 0 — uncosted is not free",
  );

  // ⚠ §8.1's toggle gates it. A programme nobody has priced keeps duration
  // weighting rather than silently changing basis under the reader.
  const off = sheetToScheduleInput(withBaseline(false));
  assert.equal(off.tasks.find((t) => t.id === a)!.rollupWeight, undefined, "costing is off");
});

test("§4.8 — no primary baseline means no cost weighting, even with costing on", () => {
  // A programme can enable costing and never take a baseline. There is then no
  // BUDGET to weight by — §4.8 says budget cost, and an unbaselined figure is a
  // current estimate, not a budget.
  const { sheet } = programme();
  const input = sheetToScheduleInput({ ...sheet, costingEnabled: true });
  assert.ok(
    input.tasks.every((t) => t.rollupWeight === undefined),
    "weights appeared with no baseline to take them from",
  );
});

test("⚠⚠ `40h` reads on the CALENDAR's hours, not a hardcoded 8", () => {
  /**
   * §4.2: *"`d`/`h`/`w`/`mo` consume **working time on the applicable
   * calendar**"*. `parseDuration` has taken an `hoursPerDay` since it was
   * written and **not one of its four callers ever passed one**, so every sheet
   * read `40h` as five days whatever its calendar said.
   *
   * ⚠⚠ **The wiring was DESCRIBED and not done.** `duration.ts`'s own header
   * reads *"pass the row's calendar value so a 10-hour-day calendar reads `40h`
   * as 4 days, not 5"*, and `ProjectCalendarSchema.hoursPerDay` carried a note
   * saying it was *"carried, not consumed"* because hour precision was unbuilt
   * — **conflating two clauses.** Unit conversion is unconditional in §4.2;
   * hour precision is the separate gated one about sub-day SCHEDULING.
   * **A doc comment is not a consumer.**
   *
   * ⚠ This goes through `scheduleSheet`, not `parseDuration`, because the
   * parser was never wrong — every one of its callers was. A unit test on the
   * parser passed throughout and proved nothing, which is this file's whole
   * reason for existing.
   */
  const run = (hoursPerDay: number | null) => {
    const sheet = demoSheet();
    const duration = sheet.columns.find((c) => c.system === "duration")!;
    const row = sheet.rows[1]!;
    row.cells[duration.id] = "40h";
    if (hoursPerDay !== null) {
      sheet.schedule.projectCalendar = {
        id: "cal_t",
        name: "Ten-hour",
        workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
        hoursPerDay,
      };
    }
    return scheduleSheet(sheet)!.tasks.get(String(row.id))!;
  };

  // ⚠ CONTROL: the default is unchanged, so a stored programme does not re-plan
  // the day this was wired. `projectCalendar: null` means DEFAULT_CALENDAR,
  // which is 8 — keeping the fallback equal to it is what makes that true.
  assert.equal(run(null).remainingDays, 5, "the 8-hour default moved");

  assert.equal(run(10).remainingDays, 4, "40h on a ten-hour day is four days");
  assert.equal(run(5).remainingDays, 8, "40h on a five-hour day is eight days");
});

test("⚠⚠ a TaskResult's `startDay` and `start` are the SAME MOMENT, always", () => {
  /**
   * ⚠⚠ **Two representations of one value is a place they can disagree**, and
   * this is the guard that stops it. `schedule.ts` sets `startDay: w.es` beside
   * `start: fromDayIndex(w.es)` — the same number, converted once — and nothing
   * but this test says they must stay that way.
   *
   * Why they exist at all: the engine was RE-PARSING ITS OWN OUTPUT.
   * `cost.ts`, `lookahead.ts` and `progressLine.ts` each called `toDayIndex`
   * back on the strings the scheduler had just produced from indices it was
   * holding — a round trip through a string, per task, for a number it already
   * had.
   *
   * ⚠ The strings STAY: they are the display and interchange form. This removes
   * a conversion, not a representation.
   */
  const sheet = demoSheet();
  const result = scheduleSheet(sheet)!;
  assert.ok(result.tasks.size > 0, "no tasks — this test would prove nothing");

  for (const [id, task] of result.tasks) {
    assert.equal(fromDayIndex(task.startDay), task.start, `startDay disagrees with start on ${id}`);
    assert.equal(fromDayIndex(task.finishDay), task.finish, `finishDay disagrees with finish on ${id}`);
  }
});

test("⚠⚠ PINNED: a sub-day duration reads '0.5d remaining' while occupying a WHOLE day", () => {
  /**
   * ⚠⚠ **Two surfaces disagree about the same task, and both are on screen.**
   * `parseDuration("4h")` is `{ days: 0.5 }`, the engine CARRIES that into
   * `remainingDays`, and `ui/App.tsx` renders it verbatim — *"notStarted, 0.5d
   * remaining"* in §4.9's "Why is this date?" panel. But the DATES are
   * whole-day: `4h` and `1d` both run `2026-01-05..2026-01-05`, two `4h` tasks
   * in series still take two days, and the project finish is identical for
   * `1d`, `4h` and `2h`.
   *
   * **So the fraction is carried, shown to the user, and ignored by the
   * schedule.** A reader seeing "0.5d remaining" reasonably infers the plan
   * accounts for it. It does not.
   *
   * ⚠ This is the honest face of *"hour precision is off by default"* (§4.2) —
   * but nothing on that panel SAYS so, which is what makes it a disagreement
   * rather than a documented limit.
   *
   * ⚠⚠ **PINNED, NOT FIXED**, and deliberately: the fix is either `plan.md`
   * §7.9 item 4 (make the schedule honour the fraction) or a wording change on
   * the panel (say the day is whole while `hourPrecision` is false). **The
   * second is a product decision about user-facing text, not a tidy-up.** When
   * this test fails, one of them has landed — say which.
   */
  const sub = (duration: string) => {
    const sheet = demoSheet();
    const col = sheet.columns.find((c) => c.system === "duration")!;
    sheet.rows[1]!.cells[col.id] = duration;
    const result = scheduleSheet(sheet)!;
    return result.tasks.get(String(sheet.rows[1]!.id))!;
  };

  const half = sub("4h");
  const whole = sub("1d");

  // The engine really does carry the fraction — this is not a rounding bug.
  assert.equal(half.remainingDays, 0.5, "the fraction stopped being carried");

  // ⚠ And the dates do not reflect it: identical to a whole-day task.
  assert.equal(half.start, whole.start, "FIXED? — see the note above");
  assert.equal(half.finish, whole.finish, "FIXED? — see the note above");
  assert.equal(half.finish, half.start, "a 4h task no longer fits inside one day");

  // ⚠ The control: a fraction OVER a day does move the finish, so the engine is
  // not simply discarding fractions — it is the sub-day part that is inert.
  assert.notEqual(sub("12h").finish, whole.finish, "1.5 days no longer spans two days");
});

test("⚠⚠ a FRACTIONAL ELAPSED duration must not blank the whole programme", () => {
  /**
   * ⚠⚠ **One cell wiped every date on the sheet.** Typing `0.5ed` into a
   * duration cell left all 8 rows with no dates and `projectStart`/
   * `projectFinish` empty — and the only warning named the CALENDAR, not the
   * cell that caused it.
   *
   * ## The mechanism
   *
   * `finishFor`/`startFor` take a shortcut for elapsed durations, which ignore
   * every calendar: `start + durationDays - 1`. That is bare arithmetic on a
   * `DayIndex`, and it is only safe while the duration is a whole number.
   * `parseDuration` has returned a FLOAT since `40h` landed — `RE` accepts
   * decimals deliberately — so `0.5ed` produced the day index `20457.5`.
   *
   * `snapForward` then walked `for (let d = 20457.5; ...; d++)`, so every probe
   * was `working[<fraction>]`, which on a typed array is `undefined` and never
   * `=== 1`. It ran to the end of the window and threw, `scheduleSheet` caught
   * it, and blanking the programme is what that catch does.
   *
   * ⚠⚠ **The error accused the wrong thing.** *"No working day at or after
   * 2026-01-04"* describes a calendar with no working days in it. The calendar
   * was fine; the index was fractional.
   *
   * ## Why CEIL, and why here rather than at the bridge
   *
   * The non-elapsed path already ceils, and not by accident: `finishOf` is
   * `addWorkingDays(s, days - 1)`, which binary-searches an INTEGER cumulative
   * array for `cum >= c + n`, and `cum >= c + 0.5` is `cum >= c + 1`. So `4h`
   * occupies one whole day. This makes the elapsed path agree with it.
   *
   * ⚠ Ceiling at the BRIDGE instead would also have stopped the crash and
   * would have been wrong: `remainingDays` would read `1` for `0.5ed` while a
   * `4h` row reads `0.5`. The fraction is still carried and still shown — see
   * the pin above — and this changes only the DATES.
   */
  const sub = (duration: string) => {
    const sheet = demoSheet();
    const col = sheet.columns.find((c) => c.system === "duration")!;
    sheet.rows[1]!.cells[col.id] = duration;
    const result = scheduleSheet(sheet)!;
    assert.ok(result, `${duration} blanked the programme outright`);
    return { result, task: result.tasks.get(String(sheet.rows[1]!.id)) };
  };

  // ⚠ The instrument first: a whole elapsed duration must already work, or a
  // pass below would mean the harness never reached the engine.
  const control = sub("2ed");
  assert.equal(control.result.tasks.size, 8, "the control blanked — this test would prove nothing");

  for (const d of ["0.5ed", "1.5ed", "0.25ed"]) {
    const { result, task } = sub(d);
    assert.equal(result.tasks.size, 8, `${d} blanked the programme — every row lost its dates`);
    assert.ok(task, `${d} lost the row it was typed into`);
    assert.ok(
      Number.isInteger(task!.finishDay),
      `${d} produced the fractional day index ${task!.finishDay}`,
    );
  }

  // A sub-day elapsed duration occupies ONE whole day — exactly like `4h`.
  const half = sub("0.5ed").task!;
  assert.equal(half.finish, half.start, "0.5ed no longer fits inside one day");
  assert.equal(half.finish, sub("1ed").task!.finish, "0.5ed disagrees with 1ed about the finish");

  // ⚠ And the fraction is still CARRIED, as it is for `4h` — this fixed the
  // dates, not the disagreement pinned above.
  assert.equal(half.remainingDays, 0.5, "the fraction stopped being carried");

  // ⚠ The other control: rounding up must not swallow a duration that spans two
  // days already, or the fix would have flattened every elapsed duration to one.
  assert.notEqual(sub("1.5ed").task!.finish, half.finish, "1.5ed no longer spans two days");
});

test("⚠⚠ REACHABLE: a stored sheet's shifts and hourPrecision reach the dates", () => {
  /**
   * ⚠⚠ **The question this repo asks that a unit test cannot: can a user get
   * here?** `hourPrecision` and `shifts` are both stored on the sheet, and every
   * piece of the minute axis is worthless if `sheetToScheduleInput` drops either
   * on the way through. `bridge.test.ts` exists because three columns were once
   * wired at one end only — the engine read them and the sheet could not express
   * them — and this is the same loop closed for §4.2.
   *
   * ⚠ It goes from STORED SETTINGS to a scheduled date, not from a
   * `ScheduleInput`. Building the input by hand would prove the engine works and
   * say nothing about whether a saved programme can ask for it.
   */
  const build = (hourPrecision: boolean) => {
    const sheet = demoSheet();
    const col = sheet.columns.find((c) => c.system === "duration")!;
    // Two 4h tasks, the second following the first.
    sheet.rows[1]!.cells[col.id] = "4h";
    sheet.rows[2]!.cells[col.id] = "4h";
    const pred = sheet.columns.find((c) => c.system === "predecessors")!;
    /**
     * ⚠⚠ An ARRAY, not a string. The predecessor cell stores a LIST, and a bare
     * string is dropped in silence — `sheetToScheduleInput` produced
     * `predecessors: []` and the two rows simply had no link between them, so
     * the control passed for the wrong reason and looked like a failing feature.
     */
    sheet.rows[2]!.cells[pred.id] = [`${sheet.rows[1]!.id}:FS:0`];
    sheet.schedule = {
      ...sheet.schedule,
      hourPrecision,
      projectCalendar: {
        id: "cal_project",
        name: "Project calendar",
        workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
        shifts: [
          { start: "08:00", end: "12:00" },
          { start: "13:00", end: "17:00" },
        ],
      },
    };
    const r = scheduleSheet(sheet)!;
    assert.ok(r, "the programme blanked");
    return {
      first: r.tasks.get(String(sheet.rows[1]!.id))!,
      second: r.tasks.get(String(sheet.rows[2]!.id))!,
      warnings: r.warnings,
    };
  };

  // ⚠ The control: with the setting off the two tasks take a day each, so the
  // comparison below is measuring the setting and not the fixture.
  const off = build(false);
  assert.notEqual(off.first.finish, off.second.finish, "the control is not day-grained");

  const on = build(true);
  assert.deepEqual(on.warnings, [], "the stored shifts did not reach the engine");
  assert.equal(on.first.start, on.second.start, "two 4h tasks did not share a day");
  assert.equal(on.first.finish, on.second.finish);
  // ⚠ And they really are sequential, not stacked: the fraction still adds up.
  assert.equal(on.first.remainingDays, 0.5);
  assert.equal(on.second.remainingDays, 0.5);
});
