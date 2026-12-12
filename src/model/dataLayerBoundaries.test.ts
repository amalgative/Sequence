/**
 * **Sweep twelve's survivors** — `model/dates.ts`, `duration.ts`, `coerce.ts`
 * and `predecessorCell.ts`, 18 of 65 mutants that the whole suite did not
 * notice.
 *
 * ⚠⚠ **NEARLY EVERY ONE IS A BOUNDARY THE EXISTING TESTS APPROACHED AND NEVER
 * LANDED ON.** `coerce.test.ts` asserts `validate(0, {min: 1})` fails and
 * `validate(5, …)` passes — **it never asserts `validate(1, {min: 1})`**, so
 * `value < v.min` and `value <= v.min` were the same test suite. The same shape
 * killed three published DCMA `≥` criteria on 2026-09-01 and `pdf.ts:103`
 * rendering `≥` as `>` one layer out. **A range test that stops either side of
 * the threshold measures the middle of the range, not the rule.**
 *
 * ⚠⚠ **AND THE DATE READER'S TWO BOUNDARIES ARE THE DANGEROUS ONES.**
 * `parseDate` is *"the single most dangerous coercion in the product"* by its
 * own docblock — `3/4` and `4/3` are both valid and only one is right. Its
 * ambiguity test is `day <= 12 && month <= 12`, and **nothing tested a 12**.
 * A build that read `3/12/2026` as 12 March rather than 3 December would move
 * a date nine months and report it as read correctly.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  coerce,
  parseDate,
  validate,
  type CoerceResult,
} from "./coerce";
import { createColumn } from "./factory";
import { compareInstants, fromDayIndex, instant, MINUTES_PER_DAY } from "./dates";
import { parseDuration } from "./duration";
import { formatPredecessorCell } from "./predecessorCell";

const val = (r: CoerceResult) => (r.ok ? r.value : false);
const note = (r: CoerceResult) => (r.ok ? r.note : undefined);

// ---------------------------------------------------------------- parseDate

test("⚠⚠ TWELVE is the boundary of ambiguity, and it was never tested", () => {
  /**
   * ⚠ `3/12/2026` is the case that matters commercially. Both numbers are
   * ≤ 12, so the product's day-first ruling applies: **3 December**. A reader
   * that treated `month >= 12` as unambiguous would answer 12 March — nine
   * months out, with a note saying it had read it correctly.
   */
  const dec = parseDate("3/12/2026");
  assert.equal(val(dec), "2026-12-03");
  assert.match(String(note(dec)), /day-first/);

  // And the other side of the same comparison: 12 as the DAY.
  const twelfth = parseDate("12/3/2026");
  assert.equal(val(twelfth), "2026-03-12");
  assert.match(String(note(twelfth)), /day-first/, "a 12th of the month lost its ambiguity note");
});

test("⚠ 12/13 is month-first, which is the boundary of the month-first escape", () => {
  // `month > 12 && day <= 12` — day is exactly 12 here. Narrowing that to
  // `day < 12` rejects the date outright as "not real", because 13 is no month.
  const r = parseDate("12/13/2026");
  assert.equal(val(r), "2026-12-13");
  assert.match(String(note(r)), /month-first/);
});

test("⛔ an UNAMBIGUOUS slash date carries NO note — a note there would be noise", () => {
  /**
   * ⚠ `25/3/2026` has one possible reading: 25 is no month. The note exists to
   * flag a guess, and flagging a certainty teaches people to ignore it — the
   * same reason the status bar says nothing in AUTOMATIC calculation mode.
   */
  const r = parseDate("25/3/2026");
  assert.equal(val(r), "2026-03-25");
  assert.equal(note(r), undefined, "a date with only one reading was reported as a guess");
});

test("⚠ the note names the RIGHT month — an off-by-one here is a note that lies", () => {
  // `MONTHS[month - 1]`. The note is the only thing telling a person how their
  // date was read, so a note naming the wrong month is worse than no note.
  assert.match(String(note(parseDate("3/4/2026"))), /apr/i);
  assert.match(String(note(parseDate("3/1/2026"))), /jan/i, "the first month is the off-by-one's blind spot");
});

test("⛔ JANUARY survives the named-month reader — index 0 is not 'not a month'", () => {
  // `MONTHS.indexOf` returns 0 for "jan", and `m < 0` is the only correct test.
  // `m <= 0` rejects every January date anybody types by name.
  assert.equal(val(parseDate("5 Jan 2026")), "2026-01-05");
  assert.equal(val(parseDate("5 January 2026")), "2026-01-05");
  assert.equal(parseDate("5 Xxx 2026").ok, false, "the control — a real non-month is still refused");
});

test("⛔ the FIRST of JANUARY is a real date, and it is the range check's blind spot", () => {
  // `m < 1 || m > 12 || d < 1 || d > 31`. Both lower bounds are exactly 1, and
  // no test in this repo used either of them.
  assert.equal(val(parseDate("2026-01-01")), "2026-01-01");
  assert.equal(val(parseDate("1/1/2026")), "2026-01-01");
  // The control: one below each bound is still refused.
  assert.equal(parseDate("2026-00-15").ok, false);
  assert.equal(parseDate("2026-01-00").ok, false);
});

// ---------------------------------------------------------------- dropdown

test("⚠⚠ restrictToListValues with NO list restricts NOTHING, deliberately", () => {
  /**
   * ⚠ The `values.length > 0` guard. A column whose list is empty has nothing
   * to restrict TO, and treating it as "restrict to the empty set" makes every
   * value in the column invalid — including the ones already stored in the
   * file. **A validation rule that rejects a document's own contents is a data
   * loss dressed as a setting.**
   */
  const col = createColumn("Trade", "dropdown", {
    options: { values: [] },
    validation: { restrictToListValues: true },
  });
  assert.equal(val(coerce("Groundworks", col)), "Groundworks");
});

test("⚠ a list WITHOUT the restriction accepts anything — the flag is the rule", () => {
  // The other half of the same `&&`. Values are a convenience list until
  // somebody ticks the box; an `||` here restricts columns nobody restricted.
  const col = createColumn("Trade", "dropdown", {
    options: { values: ["Groundworks", "Frame"] },
  });
  assert.equal(val(coerce("Roofing", col)), "Roofing");
});

// ---------------------------------------------------------------- validate

test("⛔⛔ a value sitting exactly ON the minimum or maximum is ACCEPTED", () => {
  /**
   * ⚠⚠ **The failure this file exists for.** `coerce.test.ts` asserts 0 fails
   * against `min: 1` and 11 fails against `max: 10`, and that 5 passes. **It
   * never asserts 1 or 10**, so `<` and `<=` were indistinguishable — a person
   * reading *"must be at least 5"* and typing 5 would have been refused, and
   * the message would have repeated the number they had just entered.
   */
  const range = createColumn("Qty", "number", { validation: { min: 5, max: 10 } });
  assert.equal(validate(5, range), null, "the stated minimum was refused");
  assert.equal(validate(10, range), null, "the stated maximum was refused");
  // The controls, one step outside each bound.
  assert.match(String(validate(4, range)), /at least 5/);
  assert.match(String(validate(11, range)), /at most 10/);
});

test("⚠ `unique` is only checked when the column ASKS for it", () => {
  // `v.unique && others.some(...)`. An `||` reports a duplicate on every column
  // that has a validation rule of any kind and a neighbour with the same value
  // — which on a Status column is most of the programme.
  const col = createColumn("Qty", "number", { validation: { min: 0 } });
  assert.equal(validate(5, col, { others: [5, 5] }), null);
});

test("⚠ a PATTERN is only applied to strings — a number is not tested against it", () => {
  /**
   * ⚠ `v.pattern && typeof value === "string"`. An `||` runs the pattern over a
   * NUMBER's string form, so a numeric column that happens to carry a pattern
   * would reject its own values. The guard is about what a pattern MEANS, not
   * about avoiding a crash.
   */
  const col = createColumn("Code", "number", { validation: { pattern: "^[A-Z]{2}-\\d+$" } });
  assert.equal(validate(12, col), null);
  // The control: the same pattern on a string column still bites.
  const text = createColumn("Code", "text", { validation: { pattern: "^[A-Z]{2}-\\d+$" } });
  assert.match(String(validate("nope", text)), /required format/);
});

// ---------------------------------------------------------------- dates.ts

test("⚠ YEAR ZERO is not a negative year — the sign is only for years below it", () => {
  /**
   * ⚠ `y < 0 ? "-" : ""`. Year 0 exists in the proleptic ISO calendar this file
   * uses and is 1 BC; rendering it `-0000-01-01` is a date no parser reads back.
   * ⚠ Unreachable from a programme and reachable from a corrupt file, which is
   * exactly when a date formatter must not invent syntax.
   */
  const yearZero = new Date(0);
  yearZero.setUTCFullYear(0, 0, 1);
  const day = Math.round(yearZero.getTime() / 86_400_000);
  assert.equal(fromDayIndex(day), "0000-01-01");
  // The control: a year genuinely below zero keeps its sign.
  const bc = new Date(0);
  bc.setUTCFullYear(-1, 0, 1);
  assert.match(fromDayIndex(Math.round(bc.getTime() / 86_400_000)), /^-0001-01-01$/);
});

test("⚠⚠ comparing Instants orders by DAY first, then by minute", () => {
  /**
   * ⚠ `a.day !== b.day ? a.day - b.day : a.minute - b.minute`. The existing
   * test in `instant.test.ts` compares two points that NORMALISE to the same
   * instant, so it reads 0 under both readings of this line and could not
   * separate them. **Two assertions are needed and neither existed:** one where
   * the days differ, and one where they do not.
   */
  assert.ok(compareInstants(instant(1, 60), instant(2, 60)) < 0, "a later DAY did not sort later");
  assert.ok(compareInstants(instant(2, 60), instant(2, 120)) < 0, "a later MINUTE did not sort later");
  assert.equal(compareInstants(instant(2, 60), instant(2, 60)), 0);
  // ⚠ And the day must WIN: an earlier day with a later minute is still earlier.
  assert.ok(
    compareInstants(instant(1, MINUTES_PER_DAY - 1), instant(2, 0)) < 0,
    "the minute overruled the day",
  );
});

// ---------------------------------------------------------------- duration

test("⛔ a duration of ZERO is valid — it is what a milestone is made of", () => {
  // `input < 0` throws, `input <= 0` would throw on every milestone built from
  // a number. See `milestoneRule.test.ts` for what zero means.
  assert.deepEqual(parseDuration(0), { days: 0, elapsed: false });
  // The control: negative really is refused.
  assert.throws(() => parseDuration(-1), /Bad duration/);
});

// ------------------------------------------------------- predecessorCell

test("⚠⚠ the lag sign is EQUIVALENT under `> 0` and `>= 0` — proved, not assumed", () => {
  /**
   * ⚠⚠ **The one survivor of the eighteen that is not a missing test.**
   * `formatPredecessorCell` renders a lag as
   * `lagDays === 0 ? "" : \`${lagDays > 0 ? "+" : ""}${lagDays}d\``. **The outer
   * ternary has already returned for zero**, so the inner comparison is only
   * ever evaluated on a non-zero lag — and `> 0` and `>= 0` agree on every
   * non-zero number. A mutation to `>= 0` survives the whole suite because
   * there is no input that separates them.
   *
   * ⚠ **An equivalent mutant is a fact about the code, and a fact needs a
   * proof rather than a note.** This repo has 29 of them recorded and the
   * standard is that each was shown un-killable, not assumed to be. The proof
   * is exhaustive over the only thing that varies: the sign of the lag.
   *
   * ⛔ **Do NOT "simplify" the outer ternary away.** It is what makes the inner
   * one safe, and collapsing them would turn an equivalent mutant into a live
   * one that renders a zero lag as `+0d`.
   */
  const rows = ["r1", "r2"];
  const cell = (lagDays: number) =>
    formatPredecessorCell([{ from: "r1", type: "FS", lagDays }], rows);

  assert.equal(cell(0), "1", "a zero lag is rendered as nothing at all");
  assert.equal(cell(3), "1+3d");
  assert.equal(cell(-3), "1-3d");

  // The exhaustive half: across the whole reachable range, the two readings of
  // the inner comparison produce identical output because zero never reaches it.
  for (let lag = -20; lag <= 20; lag++) {
    const underGt = lag === 0 ? "" : `${lag > 0 ? "+" : ""}${lag}d`;
    const underGte = lag === 0 ? "" : `${lag >= 0 ? "+" : ""}${lag}d`;
    assert.equal(underGt, underGte, `lag ${lag} separates > 0 from >= 0`);
    assert.equal(cell(lag), `1${underGt}`);
  }
});
