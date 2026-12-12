/**
 * §18.2.1's Grid ▸ Dates and units.
 *
 * ⚠⚠ **NOTHING HERE ASSERTS A THOUSAND SEPARATOR CHARACTER.** `toLocaleString`
 * renders `1000000` as `1,000,000` here and `1 000 000` or `1.000.000`
 * elsewhere, so an assertion naming the comma is a test that passes on this
 * machine. The properties — that grouping CHANGES the output, that ungrouped
 * output is bare digits, that currency keeps two fraction digits — hold in every
 * locale and are what the setting actually promises.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_DISPLAY_FORMAT,
  formatDate,
  formatDurationDisplay,
  formatNumber,
  formatStoredDuration,
  startOfWeek,
  type DisplayFormat,
} from "./displayFormat";
import { formatCell } from "./coerce";
import { createColumn } from "./factory";
import { toDayIndex } from "./dates";

const fmt = (over: Partial<DisplayFormat> = {}): DisplayFormat => ({
  ...DEFAULT_DISPLAY_FORMAT,
  ...over,
});

test("every date format renders the same stored day", () => {
  assert.equal(formatDate("2026-01-05", "iso"), "2026-01-05");
  assert.equal(formatDate("2026-01-05", "dmy"), "05/01/2026");
  assert.equal(formatDate("2026-01-05", "mdy"), "01/05/2026");
  assert.equal(formatDate("2026-01-05", "medium"), "5 Jan 2026");
});

test("⚠⚠ dmy and mdy are DIFFERENT for a day that could be either — the control", () => {
  // 05/01 and 01/05 are the ambiguity the setting exists to resolve. A date
  // where day and month coincide would let a swapped implementation pass.
  assert.notEqual(formatDate("2026-01-05", "dmy"), formatDate("2026-01-05", "mdy"));
  assert.equal(formatDate("2026-11-30", "dmy"), "30/11/2026");
  assert.equal(formatDate("2026-11-30", "mdy"), "11/30/2026");
});

test("⚠ anything that is not an ISO date is returned unchanged, in every format", () => {
  // A date cell can hold text a user typed that has not been coerced. Rewriting
  // it would lose what they wrote, and the pass-through IS the old behaviour.
  for (const f of ["iso", "dmy", "mdy", "medium"] as const) {
    assert.equal(formatDate("next Tuesday", f), "next Tuesday", f);
    assert.equal(formatDate("", f), "", f);
  }
  // A month outside 1–12 cannot be named, so `medium` declines rather than
  // printing "undefined" beside a real day and year.
  assert.equal(formatDate("2026-13-05", "medium"), "2026-13-05");
});

test("duration display — short is the stored form, long spells it out", () => {
  assert.equal(formatDurationDisplay({ days: 5, elapsed: false }, "short"), "5d");
  assert.equal(formatDurationDisplay({ days: 3, elapsed: true }, "short"), "3ed");
  assert.equal(formatDurationDisplay({ days: 5, elapsed: false }, "long"), "5 days");
  assert.equal(formatDurationDisplay({ days: 3, elapsed: true }, "long"), "3 elapsed days");
});

test("⚠ one day is singular, and an elapsed day stays marked as elapsed", () => {
  assert.equal(formatDurationDisplay({ days: 1, elapsed: false }, "long"), "1 day");
  assert.equal(formatDurationDisplay({ days: 1, elapsed: true }, "long"), "1 elapsed day");
  // ⚠⚠ The long form must never drop `elapsed`: §4.2 says `ed` ignores every
  // calendar, so a 3-day cure reading "3 days" would be a different commitment.
  assert.notEqual(
    formatDurationDisplay({ days: 3, elapsed: true }, "long"),
    formatDurationDisplay({ days: 3, elapsed: false }, "long"),
  );
});

test("a stored duration cell renders, and anything else passes through", () => {
  assert.equal(formatStoredDuration("5d", "long"), "5 days");
  assert.equal(formatStoredDuration("7ed", "long"), "7 elapsed days");
  assert.equal(formatStoredDuration("2.5d", "short"), "2.5d");
  assert.equal(formatStoredDuration("about a fortnight", "long"), "about a fortnight");
});

test("⚠ grouping CHANGES the rendering, and ungrouped output is bare digits", () => {
  assert.match(formatNumber(1000000, false), /^1000000$/);
  assert.notEqual(formatNumber(1000000, true), "1000000");
  // Small enough to have nothing to group: both readings must agree, which is
  // what stops "grouping" being read as "reformat everything".
  assert.equal(formatNumber(42, true), formatNumber(42, false));
});

test("⚠ a stored value is not rounded away on screen", () => {
  // `toLocaleString` caps at three fraction digits by default and would show
  // 1.235 while the file kept 1.23456.
  assert.match(formatNumber(1.23456, false), /^1\D23/);
});

test("⚠⚠ startOfWeek — Monday and Sunday disagree exactly on a Sunday", () => {
  // 2026-01-04 is a Sunday; 2026-01-05 the Monday after.
  const sun = toDayIndex("2026-01-04");
  const mon = toDayIndex("2026-01-05");
  // ISO: Sunday closes the week that began six days earlier.
  assert.equal(startOfWeek(sun, "monday"), sun - 6);
  assert.equal(startOfWeek(mon, "monday"), mon);
  // Sunday-start: the Sunday opens its own week and the Monday joins it.
  assert.equal(startOfWeek(sun, "sunday"), sun);
  assert.equal(startOfWeek(mon, "sunday"), sun);
});

test("⚠ every day of one week maps to the same start, under either rule", () => {
  // The control for the arithmetic: a week start that drifted mid-week would
  // still satisfy the two boundary assertions above.
  for (const first of ["monday", "sunday"] as const) {
    const base = startOfWeek(toDayIndex("2026-01-07"), first);
    for (let i = 0; i < 7; i++) {
      assert.equal(startOfWeek(base + i, first), base, `${first} +${i}`);
    }
  }
});

/* ── what a cell actually shows ─────────────────────────────────────────── */

test("⚠⚠ formatCell honours the setting for dates and durations", () => {
  const date = createColumn("Start", "date");
  const dur = createColumn("Duration", "duration");
  assert.equal(formatCell("2026-01-05", date, fmt({ dateFormat: "medium" })), "5 Jan 2026");
  assert.equal(formatCell("5d", dur, fmt({ durationDisplay: "long" })), "5 days");
});

test("⚠⚠ THE CONTROL — the DEFAULT reproduces what the product did before", () => {
  /**
   * Every one of `formatCell`'s ~13 callers gained a parameter it does not pass.
   * If the default did not reproduce the old rendering, every one of them would
   * have changed behaviour silently. ⚠ `numberGrouping` is the stated exception
   * and is asserted separately below.
   */
  const date = createColumn("Start", "date");
  const dur = createColumn("Duration", "duration");
  assert.equal(formatCell("2026-01-05", date), "2026-01-05", "dates stayed ISO");
  assert.equal(formatCell("7ed", dur), "7ed", "durations stayed short");
  assert.equal(formatCell(true, createColumn("Done", "checkbox")), "✓");
  assert.equal(formatCell(0.5, createColumn("Pct", "percent")), "50%");
});

test("⚠⚠ the STATED behaviour change — a number column now groups thousands", () => {
  // Documented in `displayFormat.ts`: a currency column already grouped and a
  // number column did not, so one default cannot preserve both. This preserves
  // currency and moves number, deliberately.
  const num = createColumn("Budget", "number");
  assert.notEqual(formatCell(1000000, num), "1000000");
  assert.equal(formatCell(1000000, num, fmt({ numberGrouping: false })), "1000000");
});

test("⚠ currency keeps two fraction digits whatever the grouping says", () => {
  // Money rendering as "1,200" when the cell holds 1200.5 is wrong in a way a
  // separator preference has no business causing.
  const money = createColumn("Cost", "currency", { options: { symbol: "£" } });
  for (const grouping of [true, false]) {
    const out = formatCell(1200.5, money, fmt({ numberGrouping: grouping }));
    assert.ok(out.startsWith("£"), out);
    assert.match(out, /\D50$/, `two fraction digits: ${out}`);
  }
});
