/**
 * Recurring tasks — the pattern's dates (`occurrenceDates`), its words, and reading a pattern back
 * from dates (`inferPattern`). The sheet side is `store/recurrence.test.ts`.
 *
 * Calendar for every case: Monday to Friday, with Monday 2026-11-09 a shutdown day.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  describePattern,
  inferPattern,
  MAX_OCCURRENCES,
  occurrenceDates,
  occurrencesOf,
  patternProblem,
  planCreateRecurring,
  planEditRecurrence,
  RecurrencePatternSchema,
  recurrenceWorkingDay,
  recurringTaskIds,
  type RecurrencePatternInput,
} from "./recurrence";
import { MONDAY_TO_FRIDAY, worksOn } from "./resourceCalendar";
import { appendRow, createScheduleSheet } from "./factory";
import type { Row, Sheet } from "./index";

const SHUT = "2026-11-09";
const working = (d: string) => worksOn({ ...MONDAY_TO_FRIDAY, exceptions: [{ date: SHUT, working: false }] }, d);
const P = (raw: RecurrencePatternInput) => RecurrencePatternSchema.parse(raw);
const dates = (raw: RecurrencePatternInput) => occurrenceDates(P(raw), working);

test("⛔ weekly on several days: each named day, in order, from the start", () => {
  assert.deepEqual(dates({ every: "week", weekdays: [1, 3, 5], start: "2026-11-03", count: 5 }), [
    "2026-11-04", // the Monday before the start is not taken — Wed is the first day on or after it
    "2026-11-06",
    "2026-11-10", // Mon 9th is shut: it moves to Tuesday
    "2026-11-11",
    "2026-11-13",
  ]);
});

test("⛔ every 2 weeks: the off weeks hold nothing", () => {
  assert.deepEqual(dates({ every: "week", interval: 2, weekdays: [2], start: "2026-11-02", count: 3 }), [
    "2026-11-03",
    "2026-11-17",
    "2026-12-01",
  ]);
});

test("⛔ monthly on the nth weekday — second Tuesday, and the last Friday", () => {
  assert.deepEqual(dates({ every: "month", monthBy: "weekday", nth: 2, weekday: 2, start: "2026-11-01", count: 4 }), [
    "2026-11-10",
    "2026-12-08",
    "2027-01-12",
    "2027-02-09",
  ]);
  assert.deepEqual(dates({ every: "month", monthBy: "weekday", nth: -1, weekday: 5, start: "2026-11-01", count: 3 }), [
    "2026-11-27",
    "2026-12-25",
    "2027-01-29",
  ]);
  // The first Monday of November 2026 is the 2nd; of March 2027 the 1st.
  assert.deepEqual(dates({ every: "month", monthBy: "weekday", nth: 1, weekday: 1, start: "2026-11-01", count: 5, interval: 4 }), [
    "2026-11-02",
    "2027-03-01",
    "2027-07-05",
    "2027-11-01",
    "2028-03-06",
  ]);
});

test("⛔ monthly on a day: a short month uses its last day, and a weekend day moves to Monday", () => {
  assert.deepEqual(dates({ every: "month", dayOfMonth: 31, start: "2026-11-01", count: 4 }), [
    "2026-11-30", // November has 30 days
    "2026-12-31",
    "2027-02-01", // Sun 31 Jan → Mon 1 Feb
    "2027-03-01", // Sun 28 Feb (the last day) → Mon 1 Mar
  ]);
});

test("⛔ ends by count: exactly that many", () => {
  assert.equal(dates({ every: "day", start: "2026-11-02", count: 7 }).length, 7);
  assert.equal(dates({ every: "week", weekdays: [1], start: "2026-11-02", count: 1 }).length, 1);
});

test("⛔ ends by date: nothing after it, and the last one on it when it falls there", () => {
  const d = dates({ every: "week", weekdays: [4], start: "2026-11-01", endBy: "date", until: "2026-11-26" });
  assert.deepEqual(d, ["2026-11-05", "2026-11-12", "2026-11-19", "2026-11-26"]);
  const shorter = dates({ every: "week", weekdays: [4], start: "2026-11-01", endBy: "date", until: "2026-11-25" });
  assert.deepEqual(shorter, ["2026-11-05", "2026-11-12", "2026-11-19"]);
  // ⚠ The count is ignored when the end is a date.
  assert.equal(dates({ every: "week", weekdays: [4], start: "2026-11-01", endBy: "date", until: "2026-11-26", count: 2 }).length, 4);
});

test("⛔ a daily pattern SKIPS non-working days — weekend and shutdown alike", () => {
  assert.deepEqual(dates({ every: "day", start: "2026-11-05", count: 4 }), [
    "2026-11-05",
    "2026-11-06",
    "2026-11-10", // Sat, Sun and the shut Monday are skipped, not moved
    "2026-11-11",
  ]);
  // ⚠ Every other day is where skip and move differ: Saturday the 7th and the shut 9th are SKIPPED.
  // Moved, both would have landed on Tuesday the 10th — a day this pattern never falls on.
  assert.deepEqual(dates({ every: "day", interval: 2, start: "2026-11-05", count: 3 }), ["2026-11-05", "2026-11-11", "2026-11-13"]);
});

test("⛔ a weekly or monthly date on a non-working day MOVES to the next working day", () => {
  assert.deepEqual(dates({ every: "week", weekdays: [1], start: "2026-11-02", count: 3 }), ["2026-11-02", "2026-11-10", "2026-11-16"]);
  assert.deepEqual(dates({ every: "month", dayOfMonth: 9, start: "2026-11-01", count: 1 }), ["2026-11-10"]);
});

test("⛔ a moved occurrence never lands on (or before) the next one — never two on a day", () => {
  // Mon + Tue weekly: the shut Monday would move onto Tuesday, which already has one.
  assert.deepEqual(dates({ every: "week", weekdays: [1, 2], start: "2026-11-09", count: 3 }), ["2026-11-10", "2026-11-16", "2026-11-17"]);
});

test("⛔ the moved day still respects an end date", () => {
  // Saturday 2026-11-28 would move to Monday 30th, past the end.
  assert.deepEqual(dates({ every: "week", weekdays: [6], start: "2026-11-27", endBy: "date", until: "2026-11-29" }), []);
});

test("the pattern in words", () => {
  assert.equal(describePattern(P({ every: "week", weekdays: [3, 1], start: "2026-11-02", count: 10 })), "Weekly on Monday and Wednesday, from 2026-11-02, 10 times, 1 day each");
  assert.equal(
    describePattern(P({ every: "month", interval: 2, monthBy: "weekday", nth: -1, weekday: 5, start: "2026-11-01", endBy: "date", until: "2027-06-30", duration: "0d" })),
    "Every 2 months on the last Friday, from 2026-11-01, until 2027-06-30, each a milestone",
  );
  assert.equal(describePattern(P({ every: "day", start: "2026-11-02", count: 1, duration: "2d" })), "Every working day, from 2026-11-02, 1 time, 2 days each");
});

test("⛔ what is wrong with a pattern is said in words", () => {
  assert.match(patternProblem(P({ every: "week", start: "2026-11-02", endBy: "date", until: "2026-11-01" }), working) ?? "", /ends before it starts/);
  assert.match(patternProblem(P({ every: "week", start: "2026-11-02", endBy: "date", until: null }), working) ?? "", /date it ends by/);
  assert.match(patternProblem(P({ every: "week", start: "2026-11-02", duration: "soon" }), working) ?? "", /cannot be read/);
  assert.match(patternProblem(P({ every: "day", start: "2026-11-02", endBy: "date", until: "2030-01-01" }), working) ?? "", new RegExp(`more than ${MAX_OCCURRENCES}`));
  assert.equal(patternProblem(P({ every: "day", start: "2026-11-02", count: MAX_OCCURRENCES }), working), null);
  // A Saturday-only pattern on a weekday calendar ending that same weekend has nowhere to go.
  assert.match(patternProblem(P({ every: "day", start: "2026-11-07", endBy: "date", until: "2026-11-08" }), working) ?? "", /no working day/);
});

test("⛔ reading a pattern back from its dates — each rhythm comes back as itself", () => {
  const cases: RecurrencePatternInput[] = [
    { every: "day", start: "2026-11-05", count: 6 },
    { every: "week", weekdays: [1, 3], start: "2026-11-02", count: 6 },
    { every: "week", interval: 2, weekdays: [2], start: "2026-11-03", count: 4 },
    { every: "month", monthBy: "weekday", nth: 2, weekday: 2, start: "2026-11-10", count: 4 },
    { every: "month", monthBy: "weekday", nth: -1, weekday: 5, start: "2026-11-27", count: 4 },
    { every: "month", dayOfMonth: 15, start: "2026-11-16", count: 3 },
  ];
  for (const raw of cases) {
    const p = P(raw);
    const got = occurrenceDates(p, working);
    const back = inferPattern(got, p.duration, working);
    assert.ok(back, `no pattern read back for ${describePattern(p)}`);
    assert.deepEqual(occurrenceDates(back, working), got, describePattern(p));
    assert.equal(back.every, p.every, `${describePattern(p)} came back as ${describePattern(back)}`);
  }
  // Dates that fit no rhythm are not given one.
  assert.equal(inferPattern(["2026-11-02", "2026-11-03", "2026-11-20"], "1d", working), null);
});

// ── pinned by the 0.6.5 mutation sweep: each fixture sits ON the boundary it tests ───────────────

const plainWeek = (d: string) => worksOn(MONDAY_TO_FRIDAY, d);
const EVERY = () => true;

test("ends by COUNT: a leftover end date is ignored — the count alone ends it", () => {
  assert.deepEqual(dates({ every: "day", start: "2026-11-02", endBy: "count", count: 3, until: "2026-11-02" }), ["2026-11-02", "2026-11-03", "2026-11-04"]);
});

test("ends by date: an occurrence MOVED onto the end date is kept — the end date is the last day it may fall on", () => {
  // Saturday 7 Nov moves to Monday 9 Nov, which is the end date.
  assert.deepEqual(occurrenceDates(P({ every: "week", weekdays: [6], start: "2026-11-02", endBy: "date", until: "2026-11-09" }), plainWeek), ["2026-11-09"]);
});

test("an end-by-date series is cut at MAX + 1, so a caller can tell 'too many' from 'exactly the maximum'", () => {
  const p = P({ every: "day", start: "2026-01-01", endBy: "date", until: "2045-12-31" });
  assert.equal(occurrenceDates(p, EVERY).length, MAX_OCCURRENCES + 1);
});

test("a limit of 0 produces nothing — not one", () => {
  assert.deepEqual(occurrenceDates(P({ every: "day", start: "2026-11-02", count: 5 }), EVERY, 0), []);
});

test("the twenty-year scan INCLUDES its last day — daily, weekly and monthly alike", () => {
  // Daily: every 15th day, 7320 days (the scan) is exactly 488 steps, so the 489th lands ON the horizon.
  const daily = occurrenceDates(P({ every: "day", interval: 15, start: "2026-01-01", count: 500 }), EVERY);
  assert.equal(daily.length, 489);
  assert.equal(daily.at(-1), "2046-01-16", "1 Jan 2026 + 7320 days");
  // Weekly: from Tuesday 3 Nov 2026 the horizon is Sunday 18 Nov 2046 — the start of a scanned week.
  const weekly = occurrenceDates(P({ every: "week", weekdays: [0], start: "2026-11-03", endBy: "date", until: "2060-01-01" }), (d) => d >= "2046-11-17");
  assert.deepEqual(weekly, ["2046-11-17", "2046-11-18"]);
  // Monthly: from 17 Dec 2025 the horizon is 1 Jan 2046 — the first of a scanned month.
  const monthly = occurrenceDates(P({ every: "month", monthBy: "day", dayOfMonth: 1, start: "2025-12-17", endBy: "date", until: "2060-01-01" }), EVERY);
  assert.equal(monthly.length, 241);
  assert.equal(monthly.at(-1), "2046-01-01");
});

test("a move looks at most 366 days ahead — a working day on the 367th is NOT reached", () => {
  // Monthly on the 5th, every 13 months, from Monday 5 Jan 2026. The only working days: 7 Jan 2027
  // (367 days on) and everything from 20 Jan 2027. The first date finds nothing within 366 days and
  // is skipped; the next two land on working days.
  const isWorking = (d: string) => d === "2027-01-07" || d >= "2027-01-20";
  const got = occurrenceDates(P({ every: "month", interval: 13, monthBy: "day", dayOfMonth: 5, start: "2026-01-05", count: 2 }), isWorking);
  assert.deepEqual(got, ["2027-02-05", "2028-03-05"]);
});

test("the rhythm in words: one weekday alone, and the ordinals of 'every Nth day'", () => {
  assert.match(describePattern(P({ every: "week", weekdays: [1], start: "2026-11-02", count: 3 })), /^Weekly on Monday, /);
  const nth = (interval: number) => describePattern(P({ every: "day", interval, start: "2026-11-02", count: 3 })).split(",")[0];
  assert.deepEqual(
    [2, 3, 4, 11, 12, 13, 21, 22, 23, 52].map(nth),
    ["Every 2nd day", "Every 3rd day", "Every 4th day", "Every 11th day", "Every 12th day", "Every 13th day", "Every 21st day", "Every 22nd day", "Every 23rd day", "Every 52nd day"],
  );
});

test("reading a pattern back: TWO dates are enough, and exactly MAX are not too many", () => {
  const two = inferPattern(["2026-11-02", "2026-11-03"], "1d", plainWeek);
  assert.equal(two?.every, "day");
  assert.equal(two?.count, 2);
  const max = occurrenceDates(P({ every: "day", start: "2026-01-05", count: MAX_OCCURRENCES }), plainWeek);
  assert.equal(max.length, MAX_OCCURRENCES);
  assert.equal(inferPattern(max, "1d", plainWeek)?.count, MAX_OCCURRENCES);
});

/* ── the sheet side, pinned by the 0.6.5 mutation sweep ───────────────────────────────────────── */

/** A summary with occurrence rows under it, its pattern on the sheet. Cells are built from `col`. */
function seriesSheet(
  occurrenceCellsOf: (col: (system: string) => string) => Record<string, unknown>[],
  summaryCellsOf: (col: (system: string) => string) => Record<string, unknown> = () => ({}),
) {
  const base = createScheduleSheet("Series");
  const col = (k: string) => base.columns.find((c) => c.system === k)!.id as string;
  const name = base.columns[0]!.id as string;
  const rows: Row[] = [];
  const summary = appendRow(rows, { [name]: "Meeting", ...summaryCellsOf(col) });
  rows.push(summary);
  const occ = occurrenceCellsOf(col).map((cells, i) => {
    const r = appendRow(rows, { [name]: `Meeting ${i + 1}`, ...cells }, summary.id);
    rows.push(r);
    return String(r.id);
  });
  const pattern = P({ every: "week", weekdays: [1], start: "2026-11-02", count: occ.length });
  const sheet: Sheet = { ...base, rows, recurrences: { [String(summary.id)]: { ...pattern, occurrences: occ } } };
  return { sheet, col, summaryId: String(summary.id), occ };
}

test("an occurrence's date is its constraint date — or, when that cell is EMPTY, the actual start it was started on", () => {
  const { sheet, summaryId } = seriesSheet((c) => [
    { [c("constraintDate")]: "2026-11-02" },
    { [c("constraintDate")]: "", [c("actualStart")]: "2026-11-10" },
  ]);
  assert.deepEqual(occurrencesOf(sheet, summaryId).map((o) => o.date), ["2026-11-02", "2026-11-10"]);
});

test("an occurrence at 0% is NOT started; at 50% it is; at 100% it is finished", () => {
  const { sheet, summaryId } = seriesSheet((c) => [{ [c("percentCompleteDuration")]: 0 }, { [c("percentCompleteDuration")]: 0.5 }, { [c("percentCompleteDuration")]: 1 }]);
  assert.deepEqual(occurrencesOf(sheet, summaryId).map((o) => o.status), ["notStarted", "started", "finished"]);
});

test("a pattern whose task row has GONE is not a recurring task, even with its occurrence rows still about", () => {
  const { sheet, summaryId } = seriesSheet(() => [{}, {}]);
  assert.deepEqual(recurringTaskIds(sheet), [summaryId], "control: with its row, it is one");
  const orphaned = { ...sheet, rows: sheet.rows.filter((r) => String(r.id) !== summaryId) };
  assert.deepEqual(recurringTaskIds(orphaned), []);
});

test("the working days a series is laid on: the task row's OWN calendar when it names one; the project's otherwise", () => {
  const { sheet, summaryId } = seriesSheet(() => [{}], (c) => ({ [c("calendar")]: "cal_six" }));
  const withCalendars: Sheet = {
    ...sheet,
    schedule: {
      ...sheet.schedule,
      calendars: [
        { id: "cal_four", name: "Four-day", workdays: ["monday", "tuesday", "wednesday", "thursday"] },
        { id: "cal_six", name: "Six-day", workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] },
      ],
    },
  };
  const saturday = "2026-11-07";
  assert.equal(recurrenceWorkingDay(withCalendars, summaryId)(saturday), true, "the row's six-day week works Saturday");
  assert.equal(recurrenceWorkingDay(withCalendars)(saturday), false, "control: the project's week does not");
  assert.equal(recurrenceWorkingDay(withCalendars, "row_not_here")(saturday), false, "an unknown row is laid on the project's week");
});

/** The stored pattern without its occurrence list — what an edit is given. */
const patternOf = (sheet: Sheet, id: unknown): RecurrencePatternInput => {
  const { occurrences: _occ, ...p } = sheet.recurrences[String(id)]!;
  return p;
};

/** X, Y (with a child Y1), Z — a recurring "Meeting" inserted after Y; Mon–Fri, nothing shut. */
function created(pattern: RecurrencePatternInput = { every: "week", weekdays: [1], start: "2026-11-02", count: 3 }) {
  const base = createScheduleSheet("Plan");
  const name = base.columns[0]!.id as string;
  const rows: Row[] = [];
  const add = (n: string, parent: Row | null = null) => {
    const r = appendRow(rows, { [name]: n }, parent ? parent.id : null);
    rows.push(r);
    return r;
  };
  add("X");
  const y = add("Y");
  add("Y1", y);
  add("Z");
  let n = 0;
  const ids = { row: () => `row_new${n++}` as never };
  const made = planCreateRecurring({ ...base, rows } as Sheet, { name: "Meeting", pattern: P(pattern), after: String(y.id) }, ids);
  assert.ok(!("error" in made), "error" in made ? made.error : "");
  const names = (s: Sheet) => s.rows.map((r) => String(r.cells[name]));
  return { made, ids, name, names, col: (k: string) => base.columns.find((c) => c.system === k)!.id as string };
}

test("create: the series goes directly after the anchor's whole subtree, and its rows carry no empty Calendar cell", () => {
  const { made, names, col } = created();
  assert.deepEqual(names(made.sheet), ["X", "Y", "Y1", "Meeting", "Meeting 1", "Meeting 2", "Meeting 3", "Z"]);
  for (const o of made.occurrences) {
    const row = made.sheet.rows.find((r) => r.id === o.rowId)!;
    assert.equal(col("calendar") in row.cells, false, "an occurrence was given a Calendar cell of nothing");
  }
});

test("edit: the SAME pattern is no edit at all — the sheet comes back untouched", () => {
  const { made, ids } = created();
  const rec = patternOf(made.sheet, made.summaryId);
  const again = planEditRecurrence(made.sheet, String(made.summaryId), P({ ...rec }), ids);
  assert.ok(!("error" in again));
  assert.equal(again.sheet, made.sheet);
});

test("edit: a longer series adds its rows after the existing occurrences — in the rows AND in the order keys — moving none", () => {
  // Six occurrences: enough that their order keys run PAST the next top-level row's (Z), so a new
  // key taken after the wrong rows' keys would sort among the existing occurrences.
  const { made, ids, names } = created({ every: "week", weekdays: [1], start: "2026-11-02", count: 6 });
  const rec = patternOf(made.sheet, made.summaryId);
  const z = made.sheet.rows.find((r) => r.parentId === null && names(made.sheet)[made.sheet.rows.indexOf(r)] === "Z")!;
  const lastKid = made.sheet.rows.filter((r) => String(r.parentId) === String(made.summaryId)).at(-1)!;
  assert.ok(lastKid.order > z.order, "control: the series' keys run past Z's");
  const longer = planEditRecurrence(made.sheet, String(made.summaryId), P({ ...rec, count: 8 }), ids);
  assert.ok(!("error" in longer));
  assert.equal(longer.redated, 0, "the six already on their dates did not move");
  assert.equal(longer.added, 2);
  assert.deepEqual(names(longer.sheet), ["X", "Y", "Y1", "Meeting", ...Array.from({ length: 8 }, (_, i) => `Meeting ${i + 1}`), "Z"]);
  const kids = longer.sheet.rows.filter((r) => String(r.parentId) === String(made.summaryId));
  const byKey = [...kids].sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
  assert.deepEqual(byKey.map((r) => r.id), kids.map((r) => r.id), "the new rows' order keys sort after the existing ones");
  assert.equal(new Set(kids.map((r) => r.order)).size, kids.length, "no two occurrences share an order key");
});

test("edit: an end-by-DATE series is not cut at ten, and exactly 500 occurrences are allowed", () => {
  const { made, ids } = created();
  const rec = patternOf(made.sheet, made.summaryId);
  const byDate = planEditRecurrence(made.sheet, String(made.summaryId), P({ ...rec, endBy: "date", until: "2027-03-29" }), ids);
  assert.ok(!("error" in byDate));
  assert.equal(byDate.dates.length, 22, "every Monday from 2 Nov 2026 to 29 Mar 2027");
  const max = planEditRecurrence(made.sheet, String(made.summaryId), P({ ...rec, every: "day", count: MAX_OCCURRENCES }), ids);
  assert.ok(!("error" in max), "error" in max ? max.error : "");
  assert.equal(max.dates.length, MAX_OCCURRENCES);
});

test("edit: new dates come after the LATEST kept occurrence, whatever order the kept rows sit in", () => {
  const { made, ids, col } = created({ every: "week", weekdays: [1], start: "2026-11-02", count: 4 });
  const [o1, o2] = made.occurrences.map((o) => String(o.rowId));
  // Both started; then the second row is moved ABOVE the first, so sheet order is not date order.
  const started = made.sheet.rows.map((r) =>
    String(r.id) === o1 || String(r.id) === o2 ? { ...r, cells: { ...r.cells, [col("actualStart")]: String(r.cells[col("constraintDate")]) } } : r,
  );
  const i1 = started.findIndex((r) => String(r.id) === o1);
  const i2 = started.findIndex((r) => String(r.id) === o2);
  [started[i1], started[i2]] = [started[i2]!, started[i1]!];
  const sheet = { ...made.sheet, rows: started };
  const rec = patternOf(sheet, made.summaryId);
  const wednesdays = planEditRecurrence(sheet, String(made.summaryId), P({ ...rec, weekdays: [3] }), ids);
  assert.ok(!("error" in wednesdays));
  assert.equal(wednesdays.kept, 2);
  assert.deepEqual(wednesdays.dates, ["2026-11-11", "2026-11-18"], "after the latest kept (Mon 9 Nov), not the last in row order (Mon 2 Nov)");
});

test("reading a pattern back: the FOURTH weekday of the month, and every Nth day", () => {
  // The fourth Tuesday of Dec 2026, Jan and Mar 2027 — March has five Tuesdays, so the fourth is not the last.
  const fourth = inferPattern(["2026-12-22", "2027-01-26", "2027-02-23", "2027-03-23"], "1d", EVERY);
  assert.equal(fourth?.monthBy, "weekday");
  assert.equal(fourth?.nth, 4);
  // Every tenth day, any day of the week.
  const tenth = inferPattern(["2026-11-02", "2026-11-12", "2026-11-22", "2026-12-02"], "1d", EVERY);
  assert.equal(tenth?.every, "day");
  assert.equal(tenth?.interval, 10);
});
