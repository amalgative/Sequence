/**
 * How many hours a `.xer` means by a day.
 *
 * ## ⚠⚠ THE SAMPLES BELOW ARE WRITTEN OUT, AND THE GRAMMAR THEY USE IS NOT GUESSED
 *
 * Every shape here was read off a real XER export from version **5.0** first — four calendars,
 * a genuine five-day week (days 2–6 working, 1 and 7 idle), a seven-day week, and
 * two six-day weeks carrying 4 and 93 exception days. The file itself is not in
 * this repository and these tests do not depend on one; what it settled was the
 * SHAPE, which is the thing a hand-written sample cannot invent.
 *
 * ⚠ That distinction is the scoping note's own: a hand-made fixture is worthless
 * for SEMANTICS — what a duration means, how many hours a day holds — and
 * perfectly sound for mechanics once the grammar is known.
 *
 * ## ⛔ WHY THIS FILE IS WORTH MORE THAN ITS SIZE
 *
 * Every duration and every lag in an imported programme passes through this one
 * number. A wrong answer does not fail: it rescales the whole schedule at once,
 * invisibly, and what comes out is still a valid programme.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseClndrData, typicalDayHours, hoursPerDayOf } from "./xerCalendar";

/** A day block in the XER scheduler's own shape: `(0||<n>()( <shifts> ))`. */
const day = (n: number, ...shifts: string[]) =>
  shifts.length === 0
    ? `(0||${n}()())`
    : `(0||${n}()(${shifts.map((s, i) => `(0||${i}(${s})())`).join("")}))`;
const shift = (from: string, to: string) => `s|${from}|f|${to}`;
const calendar = (days: string[], exceptions: number[] = []) =>
  `(0||CalendarData()(    (0||DaysOfWeek()(${days.join("")}))    ` +
  `(0||Exceptions()(${exceptions.map((d, i) => `(0||${i}(d|${d})())`).join("")}))))`;

/** The real five-day week: 08:00–12:00 and 13:00–17:00, Monday to Friday. */
const FIVE_DAY = calendar([
  day(1),
  day(2, shift("08:00", "12:00"), shift("13:00", "17:00")),
  day(3, shift("08:00", "12:00"), shift("13:00", "17:00")),
  day(4, shift("08:00", "12:00"), shift("13:00", "17:00")),
  day(5, shift("08:00", "12:00"), shift("13:00", "17:00")),
  day(6, shift("08:00", "12:00"), shift("13:00", "17:00")),
  day(7),
]);

test("⛔⛔ THE SHIFTS ARE READ, AND A NON-WORKING DAY IS ZERO — not absent", () => {
  const cal = parseClndrData(FIVE_DAY);
  assert.ok(cal);
  assert.deepEqual(
    [...cal!.hoursByDay.entries()].sort((a, b) => a[0] - b[0]),
    [[1, 0], [2, 8], [3, 8], [4, 8], [5, 8], [6, 8], [7, 0]],
    "two four-hour shifts make an eight-hour day; days 1 and 7 hold none",
  );
});

test("⛔⛔ THE TYPICAL DAY IS THE MODE, NEVER THE MEAN", () => {
  /*
   * A five-day week with a half-day Friday AVERAGES 7.2 hours, and the calendar
   * contains no such day. Every duration would then convert against a day that
   * does not exist — 40h reading as 5.56 days instead of 5.
   */
  const halfFriday = calendar([
    day(1),
    ...[2, 3, 4, 5].map((n) => day(n, shift("08:00", "12:00"), shift("13:00", "17:00"))),
    day(6, shift("08:00", "12:00")),
    day(7),
  ]);
  const cal = parseClndrData(halfFriday);
  assert.equal(typicalDayHours(cal), 8, "the mode — a day the calendar actually has");
  const mean = [...cal!.hoursByDay.values()].filter((h) => h > 0).reduce((a, b) => a + b, 0) / 5;
  assert.equal(Math.round(mean * 10) / 10, 7.2, "⚠ the control: the mean really is 7.2, and really is wrong");
});

test("⛔⛔ NON-WORKING DAYS ARE EXCLUDED BEFORE THE COUNT — including them inverts the answer", () => {
  /*
   * A five-day week has two empty days. Counted, zero is the most common value in
   * it — so the typical day becomes 0 hours and every duration divides by nothing.
   */
  assert.equal(typicalDayHours(parseClndrData(FIVE_DAY)), 8);

  // ⛔ THE DISCRIMINATOR: a week with MORE idle days than working ones.
  const twoDay = calendar([day(1), day(2), day(3), day(4), day(5), day(6, shift("09:00", "17:00")), day(7, shift("09:00", "17:00"))]);
  assert.equal(typicalDayHours(parseClndrData(twoDay)), 8, "five empty days must not outvote two working ones");
});

test("⚠ A SHIFT THROUGH MIDNIGHT IS NOT A NEGATIVE DAY", () => {
  // Read literally, 22:00→06:00 is minus sixteen hours, and a negative day
  // silently shortens every duration on that calendar.
  const nights = calendar([day(1), ...[2, 3, 4, 5, 6].map((n) => day(n, shift("22:00", "06:00"))), day(7)]);
  assert.equal(typicalDayHours(parseClndrData(nights)), 8);

  const toMidnight = calendar([day(2, shift("16:00", "00:00"))]);
  assert.equal(typicalDayHours(parseClndrData(toMidnight)), 8, "00:00 finish means the end of the day");
});

test("⚠ MINUTES COUNT — a 07:30 start is not eight o'clock", () => {
  const halfHours = calendar([day(2, shift("07:30", "12:00"), shift("12:30", "16:00"))]);
  assert.equal(typicalDayHours(parseClndrData(halfHours)), 8, "4.5 + 3.5");
});

test("⛔⛔ AN UNREADABLE BLOB IS `null`, NEVER ZERO", () => {
  /*
   * A scheduler version writing something this reader does not know must read as "no
   * second opinion available". Zero would divide every duration by nothing, and
   * the failure would arrive as Infinity days rather than as a question.
   */
  for (const bad of [undefined, "", "not a calendar at all", "(0||CalendarData()(    ))"]) {
    assert.equal(parseClndrData(bad), null, `${JSON.stringify(bad)} must not parse`);
  }
  assert.equal(typicalDayHours(null), null);

  // ⚠ Unbalanced parentheses — a truncated blob — must not hang or half-read.
  assert.equal(parseClndrData("(0||CalendarData()(  (0||DaysOfWeek()(  (0||2()("), null);

  /*
   * ⛔ A `DaysOfWeek` section that EXISTS and holds no days. Found by mutation:
   * every other unreadable shape returns early on the missing section, so the
   * empty-but-present case was the one path nothing exercised. It reads as
   * unreadable rather than as a calendar of no days — which would otherwise be a
   * week with no working time in it, and no way to tell the two apart.
   */
  assert.equal(parseClndrData("(0||CalendarData()(  (0||DaysOfWeek()())  ))"), null);
});

test("⛔⛔ `day_hr_cnt` WINS, AND A DISAGREEMENT IS REPORTED RATHER THAN RESOLVED", () => {
  /*
   * `day_hr_cnt` is what the XER scheduler itself states and what our own exporter writes; the
   * shifts are the CHECK, not the authority. A calendar can hold patterns this
   * reader does not model, and preferring the derived number there substitutes
   * our arithmetic for the XER scheduler's own answer.
   *
   * ⚠ But a silent disagreement is exactly the failure this is guarding: one file
   * settled that these agree, and one file is not a proof.
   */
  const agreeing = hoursPerDayOf({ day_hr_cnt: "8", clndr_data: FIVE_DAY, clndr_name: "Standard" });
  assert.equal(agreeing.hours, 8);
  assert.equal(agreeing.source, "day_hr_cnt");
  assert.equal(agreeing.disagreement, undefined, "the control: agreement says nothing");

  const arguing = hoursPerDayOf({ day_hr_cnt: "6", clndr_data: FIVE_DAY, clndr_name: "Site" });
  assert.equal(arguing.hours, 6, "⚠ the STATED number is still used");
  assert.match(String(arguing.disagreement), /states 6h per day/);
  assert.match(String(arguing.disagreement), /shift pattern totals 8h/);
  assert.match(String(arguing.disagreement), /converted at 6h/, "and says which one won");
});

test("⛔⛔ THE 8 IS A LAST RESORT AND SAYS SO", () => {
  /*
   * A silent 8 is precisely what the scoping note warned about: it rescales the
   * file invisibly and the tests pass. It is still the right fallback — it is what
   * scheduleXml.ts uses — but the report has to be able to say the number was invented.
   */
  const nothing = hoursPerDayOf({});
  assert.equal(nothing.hours, 8);
  assert.equal(nothing.source, "default", "⛔ and it is labelled, so the report can say so");

  // ⚠ Each source in turn, so "default" cannot be what every path returns.
  assert.equal(hoursPerDayOf({ clndr_data: FIVE_DAY }).source, "clndr_data", "shifts alone are usable");
  assert.equal(hoursPerDayOf({ day_hr_cnt: "7.5" }).hours, 7.5, "a stated non-integer is honoured");
  assert.equal(hoursPerDayOf({ day_hr_cnt: "0" }).source, "default", "zero is not a day length");
  assert.equal(hoursPerDayOf({ day_hr_cnt: "rubbish", clndr_data: FIVE_DAY }).source, "clndr_data");
});

test("⚠ EXCEPTION DAYS ARE COUNTED, not decoded", () => {
  /*
   * They are day serials in the XER scheduler's own epoch and turning them into dates is a guess
   * nothing here can check. They are carried so the fidelity report can say how
   * many working-time exceptions were dropped — a number nobody can act on still
   * beats a silence that implies there were none. The real file carried 41 and 93.
   */
  const withHolidays = parseClndrData(calendar([day(2, shift("08:00", "16:00"))], [39267, 39441, 39448]));
  assert.deepEqual(withHolidays!.exceptions, [39267, 39441, 39448]);
  assert.deepEqual(parseClndrData(FIVE_DAY)!.exceptions, [], "a calendar with none reports none");
});
