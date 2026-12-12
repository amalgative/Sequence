/**
 * §5.5's look-ahead settings and the window they open (2026-10-03).
 *
 * ⚠ Every expectation is a literal date worked out by hand from a calendar, never recomputed with
 * the module's own helpers — a test that derived its expected window with `windowDays` would agree
 * with any bug in `windowDays`.
 *
 * Reference week: 2026-10-05 is a MONDAY (checked: 2026-10-03 is a Saturday).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  anchorLabel,
  anchorOf,
  bannerLabel,
  defaultLookaheadSettings,
  lengthLabel,
  LOOKAHEAD_PRESETS,
  LookaheadSettingsSchema,
  lookaheadWindow,
  nextMonday,
  parseLength,
  windowDays,
} from "./lookAheadSettings";

test("the decided presets, exactly: 1, 2, 3, 4, 6, 8 and 12 weeks", () => {
  assert.deepEqual([...LOOKAHEAD_PRESETS], [1, 2, 3, 4, 6, 8, 12]);
});

test("a schedule that never chose opens on the old panel's window — 3 weeks from the data date, predecessors on, ungrouped", () => {
  const d = defaultLookaheadSettings();
  assert.deepEqual(d, { length: 3, unit: "weeks", start: "dataDate", groupBy: null, includePredecessors: true, printSize: "a1" });
  // ⚠ And `.strict()`: an unknown key is refused rather than carried silently.
  assert.throws(() => LookaheadSettingsSchema.parse({ weeks: 3 }));
});

test("window length: weeks are seven days, days are days, and both are clamped to a usable range", () => {
  assert.equal(windowDays({ length: 3, unit: "weeks" }), 21);
  assert.equal(windowDays({ length: 1, unit: "weeks" }), 7);
  assert.equal(windowDays({ length: 10, unit: "days" }), 10);
  // The control for the unit: the same number in days is not the same window.
  assert.notEqual(windowDays({ length: 3, unit: "days" }), windowDays({ length: 3, unit: "weeks" }));
  assert.equal(windowDays({ length: 0, unit: "days" }), 1, "a zero-length window is never produced");
  assert.equal(windowDays({ length: 400, unit: "weeks" }), 366, "a year is the ceiling");
});

test("the custom field refuses what is not a whole length rather than coercing it", () => {
  assert.equal(parseLength("5", "weeks"), 5);
  assert.equal(parseLength(" 10 ", "days"), 10);
  assert.equal(parseLength("", "weeks"), null, "empty is not zero");
  assert.equal(parseLength("0", "weeks"), null);
  assert.equal(parseLength("2.5", "weeks"), null);
  assert.equal(parseLength("-3", "days"), null);
  assert.equal(parseLength("abc", "days"), null);
  assert.equal(parseLength("52", "weeks"), 52);
  // The bottom of the range is a length too (mutation sweep 2026-10-06).
  assert.equal(parseLength("1", "weeks"), 1);
  assert.equal(parseLength("1", "days"), 1);
  assert.equal(parseLength("53", "weeks"), null, "past a year in weeks");
  assert.equal(parseLength("366", "days"), 366);
  assert.equal(parseLength("367", "days"), null);
});

test("next Monday is strictly after the day — a Monday's next Monday is a week away", () => {
  assert.equal(nextMonday("2026-10-03"), "2026-10-05", "Saturday → the coming Monday");
  assert.equal(nextMonday("2026-10-04"), "2026-10-05", "Sunday → tomorrow");
  assert.equal(nextMonday("2026-10-05"), "2026-10-12", "Monday → a week on, not today");
  assert.equal(nextMonday("2026-10-06"), "2026-10-12", "Tuesday");
  assert.equal(nextMonday("2026-10-09"), "2026-10-12", "Friday");
});

test("each start choice anchors where it says, and the data date is never today", () => {
  const ctx = { dataDate: "2026-09-28", today: "2026-10-03" };
  assert.equal(anchorOf("dataDate", ctx), "2026-09-28");
  assert.equal(anchorOf("today", ctx), "2026-10-03");
  assert.equal(anchorOf("nextMonday", ctx), "2026-10-05");
});

test("the window: inclusive of its last day, and a step moves it by whole weeks", () => {
  const s = defaultLookaheadSettings(); // 3 weeks from the data date
  const ctx = { dataDate: "2026-10-05", today: "2026-10-03" };
  assert.deepEqual(lookaheadWindow(s, ctx), {
    from: "2026-10-05",
    to: "2026-10-25",
    days: 21,
    start: "dataDate",
    anchor: "2026-10-05",
    offsetWeeks: 0,
  });
  const later = lookaheadWindow(s, { ...ctx, offsetWeeks: 1 });
  assert.equal(later.from, "2026-10-12");
  assert.equal(later.to, "2026-11-01");
  assert.equal(later.anchor, "2026-10-05", "a step does not move the anchor it is measured from");
  const earlier = lookaheadWindow(s, { ...ctx, offsetWeeks: -2 });
  assert.equal(earlier.from, "2026-09-21");
  assert.equal(earlier.to, "2026-10-11");

  const days = lookaheadWindow({ ...s, length: 10, unit: "days", start: "nextMonday" }, ctx);
  assert.equal(days.from, "2026-10-05");
  assert.equal(days.to, "2026-10-14");
  const today = lookaheadWindow({ ...s, length: 1, start: "today" }, ctx);
  assert.equal(today.from, "2026-10-03");
  assert.equal(today.to, "2026-10-09");
});

test("the header names the anchor AND the step, so a stepped window never reads as the plain one", () => {
  assert.equal(anchorLabel({ start: "dataDate", anchor: "2026-10-05", offsetWeeks: 0 }), "the data date (2026-10-05)");
  assert.equal(
    anchorLabel({ start: "dataDate", anchor: "2026-10-05", offsetWeeks: 0 }, { dataDateIsFallback: true }),
    "the project start (2026-10-05) — no data date is set",
  );
  assert.equal(anchorLabel({ start: "today", anchor: "2026-10-03", offsetWeeks: 0 }), "today (2026-10-03)");
  assert.equal(
    anchorLabel({ start: "nextMonday", anchor: "2026-10-05", offsetWeeks: 1 }),
    "next Monday (2026-10-05), stepped 1 week later",
  );
  assert.equal(
    anchorLabel({ start: "dataDate", anchor: "2026-10-05", offsetWeeks: -2 }),
    "the data date (2026-10-05), stepped 2 weeks earlier",
  );
  assert.equal(lengthLabel({ length: 1, unit: "weeks" }), "1 week");
  assert.equal(lengthLabel({ length: 3, unit: "weeks" }), "3 weeks");
  assert.equal(lengthLabel({ length: 1, unit: "days" }), "1 day");
  assert.equal(lengthLabel({ length: 10, unit: "days" }), "10 days");
  assert.equal(bannerLabel({ length: 3, unit: "weeks" }, { from: "2026-10-05" }), "Look-ahead · 3 weeks from 2026-10-05");
});
