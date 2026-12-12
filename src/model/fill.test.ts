import { test } from "node:test";
import assert from "node:assert/strict";
import { detectSeries, fillDownExtent, fillValues } from "./fill";
import { createScheduleSheet } from "./factory";
import { toDayIndex } from "./dates";

/** Mon–Fri working, like the default calendar. 1970-01-01 was a Thursday. */
const mondayToFriday = (day: number) => {
  const dow = (((day + 4) % 7) + 7) % 7; // 0 = Sunday
  return dow !== 0 && dow !== 6;
};

const sheet = createScheduleSheet("P");
const col = (system: string) => sheet.columns.find((c) => c.system === system)!;

// ---------------------------------------------------------------------------
// What counts as a series
// ---------------------------------------------------------------------------

test("⚠ a single number COPIES — it does not start a count", () => {
  // The desktop spreadsheets' rule, and the right one: a lone number is far more often a quantity
  // being applied to a range than the start of 5,6,7,8. Guessing wrong silently
  // corrupts a column, and the user may not notice for a week.
  assert.deepEqual(fillValues([5], 3), [5, 5, 5]);
  assert.equal(detectSeries([5]).kind, "repeat");
});

test("two numbers establish the step, and it can be negative or fractional", () => {
  assert.deepEqual(fillValues([1, 2], 3), [3, 4, 5]);
  assert.deepEqual(fillValues([10, 8], 3), [6, 4, 2]);
  assert.deepEqual(fillValues([0, 0.5], 2), [1, 1.5]);
});

test("numbers that are not evenly spaced repeat rather than guessing", () => {
  // 1, 2, 4 could be doubling or could be three unrelated values. A fill that
  // invents an exponential series from three cells is worse than one that copies.
  assert.deepEqual(fillValues([1, 2, 4], 3), [1, 2, 4]);
});

test("⚠ a single DATE is a series — dates are the exception", () => {
  // §3.2 treats a dragged date as a series, and nobody drags a date meaning
  // "this same date twelve times".
  assert.equal(detectSeries(["2026-01-05"]).kind, "date");
});

test("a repeating pattern cycles rather than smearing the last value", () => {
  // Dragging an A/B pair down is how people stripe a column. Repeating only the
  // last value turns that into six Bs.
  assert.deepEqual(fillValues(["A", "B"], 5), ["A", "B", "A", "B", "A"]);
});

test("⚠ checkboxes and dropdowns are never a series", () => {
  // `true, false` is not a step of −1, and "In progress" after "Not started" is
  // a guess about someone's workflow that this module must not make.
  assert.deepEqual(fillValues([true, false], 2, {}, col("critical")), [true, false]);
  const dd = col("constraint");
  assert.deepEqual(fillValues(["As Soon As Possible"], 2, {}, dd), [
    "As Soon As Possible",
    "As Soon As Possible",
  ]);
});

// ---------------------------------------------------------------------------
// Dates — §3.2's actual requirement
// ---------------------------------------------------------------------------

test("⚠ a dragged date steps by WORKING days by default", () => {
  // The unusual default, and the whole point. 2026-01-09 is a Friday, so the
  // next three working days skip the weekend.
  const out = fillValues(["2026-01-09"], 3, { isWorkingDay: mondayToFriday });
  assert.deepEqual(out, ["2026-01-12", "2026-01-13", "2026-01-14"]);
});

test("Alt gives calendar days, weekend and all", () => {
  const out = fillValues(["2026-01-09"], 3, {
    calendarDays: true,
    isWorkingDay: mondayToFriday,
  });
  assert.deepEqual(out, ["2026-01-10", "2026-01-11", "2026-01-12"]);
});

test("two dates set the step, and the step is honoured in working days", () => {
  // A weekly series: Mon 5th, Mon 12th → step of 7 calendar days, which as a
  // WORKING step is 5. Both readings are defensible; the step is measured in the
  // same unit it will be applied in, so a Monday series stays on Mondays.
  const out = fillValues(["2026-01-05", "2026-01-12"], 2, { calendarDays: true });
  assert.deepEqual(out, ["2026-01-19", "2026-01-26"]);
});

test("a date series can run backwards", () => {
  const out = fillValues(["2026-01-14", "2026-01-13"], 2, { isWorkingDay: mondayToFriday });
  // Step −1 working day from the 13th: the 12th (Mon), then the 9th (Fri).
  assert.deepEqual(out, ["2026-01-12", "2026-01-09"]);
});

test("without a calendar predicate, dates fall back to calendar days", () => {
  // A caller that forgets to pass the calendar gets plain dates rather than a
  // crash or a silently wrong working-day count.
  assert.deepEqual(fillValues(["2026-01-09"], 1), ["2026-01-10"]);
});

test("⚠ a calendar with no working days cannot hang the app", () => {
  // A seven-day non-working week is legal and useless. The guard means it
  // produces a wrong date rather than freezing the UI mid-drag.
  const out = fillValues(["2026-01-09"], 1, { isWorkingDay: () => false });
  assert.equal(out.length, 1);
  assert.match(String(out[0]), /^\d{4}-\d{2}-\d{2}$/);
});

test("a malformed date is not treated as a date series", () => {
  assert.equal(detectSeries(["not a date"]).kind, "repeat");
  assert.equal(detectSeries(["2026-13-45"]).kind, "repeat");
});

// ---------------------------------------------------------------------------
// Text with a trailing number
// ---------------------------------------------------------------------------

test("Zone 1 becomes Zone 2", () => {
  assert.deepEqual(fillValues(["Zone 1", "Zone 2"], 3), ["Zone 3", "Zone 4", "Zone 5"]);
});

test("zero padding survives", () => {
  // `Zone 01` → `Zone 2` looks like a different naming scheme, and on a WBS it
  // breaks the sort order the padding existed to protect.
  assert.deepEqual(fillValues(["Zone 01", "Zone 02"], 2), ["Zone 03", "Zone 04"]);
});

test("⚠ different prefixes stay a repeating pattern", () => {
  // `Zone 1, Level 2` is two labels, not a series. Continuing it as `Zone 3`
  // would silently drop the `Level` rows.
  assert.deepEqual(fillValues(["Zone 1", "Level 2"], 2), ["Zone 1", "Level 2"]);
});

test("a single Zone 1 copies, like a single number", () => {
  assert.deepEqual(fillValues(["Zone 1"], 2), ["Zone 1", "Zone 1"]);
});

// ---------------------------------------------------------------------------
// Double-click extent
// ---------------------------------------------------------------------------

test("double-click fills to the extent of the LEFT neighbour", () => {
  // The desktop spreadsheets' rule: the left column is usually the name or WBS that defines how
  // far the table goes. The right may be empty and would stop the fill dead.
  const n = fillDownExtent(
    { left: ["a", "b", "c", "d", "", ""], right: ["x", "", "", "", "", ""] },
    0,
  );
  assert.equal(n, 3, "should fill rows 1..3");
});

test("it falls back to the right neighbour when the left is empty", () => {
  const n = fillDownExtent({ left: [], right: ["x", "y", "z", ""] }, 0);
  assert.equal(n, 2);
});

test("⚠ a double-click with no neighbouring content fills NOTHING", () => {
  // Not "fill to the bottom". On a 20,000-row sheet that is an accidental
  // rewrite of the whole column, and undo is the only way back.
  assert.equal(fillDownExtent({ left: ["a", "", ""], right: ["x", "", ""] }, 0), 0);
  assert.equal(fillDownExtent({ left: [], right: [] }, 0), 0);
});

test("the extent stops at the first gap, not the last filled row", () => {
  // A blank row is where the block ends. Jumping the gap would fill over a
  // section break the user put there on purpose.
  const n = fillDownExtent({ left: ["a", "b", "", "d", "e"], right: [] }, 0);
  assert.equal(n, 1);
});

// ---------------------------------------------------------------------------
// Shape
// ---------------------------------------------------------------------------

test("filling zero or negative cells produces nothing", () => {
  assert.deepEqual(fillValues([1, 2], 0), []);
  assert.deepEqual(fillValues([1, 2], -3), []);
});

test("an empty source produces nothing rather than throwing", () => {
  assert.deepEqual(fillValues([], 5), []);
});

test("the result is always exactly `count` long", () => {
  for (const src of [[1], [1, 2], ["A", "B", "C"], ["2026-01-05"]]) {
    for (const n of [1, 3, 7]) {
      assert.equal(fillValues(src, n, { isWorkingDay: mondayToFriday }).length, n);
    }
  }
});

test("dates produced are real dates the engine can read back", () => {
  const out = fillValues(["2026-01-30"], 5, { isWorkingDay: mondayToFriday });
  for (const v of out) {
    assert.doesNotThrow(() => toDayIndex(String(v)), `${v} is not a readable date`);
  }
});

/**
 * ⛔⛔ **EVERY NUMERIC FIXTURE IN THIS FILE PASSES ACTUAL `number` VALUES** —
 * `[5]`, `[1, 2]`, `[10, 8]`, `[0, 0.5]`, `[1, 2, 4]` — so `asNumber`'s FIRST
 * branch (`typeof v === "number"`) always fires and its STRING branch is never
 * reached. The 2026-09-08 sweep found the whole of that line surviving for
 * exactly that reason.
 *
 * ⚠⚠ A grid cell routinely holds `"1"` rather than `1` — a CSV import, a paste
 * from a spreadsheet, a hand-typed value — so the string branch is the ordinary
 * path, not an edge case. Its docstring already states the contract nothing
 * asserted: *"`\"\"` and `null` are not 0."*
 */
test("⚠⚠ numeric STRINGS are a series, and blank-ish strings are not numbers", () => {
  // The string branch reached at last: "1","2" must count like 1,2.
  assert.equal(detectSeries(["1", "2"]).kind, "number", "numeric strings were not read as numbers");
  assert.deepEqual(fillValues(["1", "2"], 3), [3, 4, 5]);

  /**
   * ⚠ WHITESPACE IS NOT A NUMBER, and this is the assertion that says so.
   * `Number("  ")` is **0**, not NaN — so without the `trim() !== ""` guard a
   * column of spaces would fill as a series of zeroes, silently replacing blank
   * cells with real data.
   */
  assert.equal(detectSeries(["  ", "2"]).kind, "repeat", "a whitespace cell was read as the number 0");
  assert.deepEqual(fillValues(["  ", "2"], 2), ["  ", "2"], "a whitespace source filled as numbers");

  // And a string that is not a number at all falls back rather than becoming NaN.
  assert.equal(detectSeries(["1", "abc"]).kind, "repeat", "a non-numeric string was read as a number");
});

/**
 * ⚠⚠ **AN UNEVEN TEXT-NUMBER RUN REPEATS, exactly as an uneven NUMBER run does.**
 * The file already asserts that `[1, 2, 4]` repeats rather than guessing an
 * exponential — this is the same rule one branch over, for `"Zone 1"`-style
 * values, and it was unasserted: the existing text-number fixtures are all
 * evenly spaced, so the `even` half of the guard never mattered.
 */
test("⚠ text-numbers that are not evenly spaced repeat rather than guessing", () => {
  assert.equal(detectSeries(["Zone 1", "Zone 3", "Zone 4"]).kind, "repeat", "an uneven text-number run invented a step");
  assert.deepEqual(fillValues(["Zone 1", "Zone 3", "Zone 4"], 2), ["Zone 1", "Zone 3"]);
  // The control: an EVEN run is still a series, or the assertion above would be
  // satisfied by a function that never detects text-numbers at all.
  assert.equal(detectSeries(["Zone 1", "Zone 2"]).kind, "textNumber");
});

/**
 * ⚠⚠ **THE DATE-STEP LOOP'S TWO CONDITIONS ARE NOT INTERCHANGEABLE.** Its guard
 * is `while (remaining > 0 && guard++ < 100_000)` — the first term does the
 * work, the second is the runaway stop. Joined with `||` instead, the loop keeps
 * running while the GUARD is unspent even after the work is done, and a
 * two-day fill walks to the year 2299. Measured 2026-09-08.
 * ⚠ Only the working-day path shows it; the calendar-day path steps arithmetically.
 */
test("⚠⚠ a working-day date fill stops when it has enough, not when the guard runs out", () => {
  const out = fillValues(["2026-01-05", "2026-01-06"], 3, { isWorkingDay: mondayToFriday });
  assert.deepEqual(out, ["2026-01-07", "2026-01-08", "2026-01-09"], "the date fill overran its count");
});

/**
 * ⛔⛔ **AN UNEVEN DATE RUN FALLS BACK TO A STEP OF ONE — it does not adopt the
 * first gap it saw.** The file already asserts this rule for NUMBERS (`[1, 2, 4]`
 * repeats rather than guessing); for dates the fallback is a one-day step rather
 * than a repeat, and it was unasserted. Every existing date fixture is evenly
 * spaced, so the `even` half of the guard never mattered.
 *
 * ⚠ Two distinct ways the guard can be wrong, so two fixtures: an UNEVEN run
 * (where `even` is false but the first gap is not 1), and a run of IDENTICAL
 * dates (where `even` is true but the step is 0 — dragging the same date twice
 * must not produce twelve copies of it).
 */
test("⚠⚠ an uneven date run steps by ONE, and identical dates do not step by zero", () => {
  assert.deepEqual(detectSeries(["2026-01-05", "2026-01-08", "2026-01-09"]), { kind: "date", step: 1 },
    "an uneven date run adopted a gap as its step");
  assert.deepEqual(detectSeries(["2026-01-05", "2026-01-05"]), { kind: "date", step: 1 },
    "two identical dates produced a ZERO step, which fills the same date forever");
  // The control: an EVENLY spaced run really does keep its own step, or the two
  // assertions above would be satisfied by a function that always returns 1.
  assert.deepEqual(detectSeries(["2026-01-05", "2026-01-08", "2026-01-11"]), { kind: "date", step: 3 });
});

/**
 * ⛔⛔ **THE GUARD'S LIMIT, ASSERTED AS A COUNT RATHER THAN AS A SHAPE.** The
 * existing `a calendar with no working days cannot hang the app` checks
 * `out.length` and that the result MATCHES A DATE PATTERN — and both readings of
 * `guard++ < 100_000` produce a well-formed date, so the pattern cannot tell them
 * apart. **The shape of an answer proves nothing; only the value does.**
 *
 * ▶▶ Expressed as the DISTANCE ADVANCED, which is what the guard actually bounds:
 * a seven-day non-working week means every step is refused, so the loop runs
 * exactly to its limit and the date lands exactly that many days out. Off by one
 * and it lands one day further.
 */
test("⚠⚠ the runaway guard stops after exactly its limit, not one past it", () => {
  const [out] = fillValues(["2026-01-09"], 1, { isWorkingDay: () => false });
  assert.equal(
    toDayIndex(String(out)) - toDayIndex("2026-01-09"),
    100_000,
    "the no-working-day guard ran a different number of steps than its limit",
  );
});

/**
 * ⛔⛔ **`fillDownExtent` HAD NO TEST AT ALL, AND IT DECIDES HOW FAR A
 * DOUBLE-CLICK FILLS.** It looks at the column to the LEFT, and failing that the
 * one to the RIGHT, and reports how far the neighbouring run continues — the
 * gesture every spreadsheet user knows. Three of `fill.ts`'s survivors were in
 * these four lines.
 *
 * ⚠⚠ A first probe of this function passed it an ARRAY. Its parameter is
 * `{ left, right }`, so every call threw, the harness swallowed the throw, and
 * three rows read as "no difference" while never being exercised at all. **A
 * measurement that never reached the function is not evidence about it** — the
 * assertions below are written against values confirmed by a probe that does.
 */
test("⚠⚠ fill-down reaches to the END of the neighbouring run", () => {
  // The whole run below `fromIndex`, not one short of it: four filled rows from
  // index 0 means three more can be filled.
  assert.equal(fillDownExtent({ left: ["a", "b", "c", "d"], right: [] }, 0), 3, "the extent stopped one row short");
  assert.equal(fillDownExtent({ left: ["a", "b", "c", "d"], right: [] }, 1), 2);
  // It stops at a gap rather than jumping it.
  assert.equal(fillDownExtent({ left: ["a", "b", null, "d"], right: [] }, 0), 1, "the extent jumped a blank cell");
});

test("⚠⚠ fill-down falls through to the RIGHT column when the left offers nothing", () => {
  /**
   * `if (end > fromIndex) return end - fromIndex` — STRICTLY greater. When the
   * left column has no run below `fromIndex`, `end` never moves and the loop must
   * carry on to the right column. Returning `end - fromIndex` there would answer
   * ZERO and never look right, so a double-click beside a filled column would do
   * nothing while the user watched a full column sitting next to it.
   */
  assert.equal(
    fillDownExtent({ left: ["a", "b", null, "d"], right: ["a", "b", "c", "d"] }, 1),
    2,
    "the left column's dead end stopped it from trying the right",
  );
  // The controls: the left IS used when it has a run, and a genuine nothing is 0.
  assert.equal(fillDownExtent({ left: ["a", "b", "c", "d"], right: ["a"] }, 1), 2, "the left column was skipped");
  assert.equal(fillDownExtent({ left: ["a", null], right: ["a", null] }, 0), 0, "a genuine dead end did not report zero");
});
