import { test } from "node:test";
import assert from "node:assert/strict";
import { barRect, buildTimescale, dayAt, isInWindow, startOf, tickLabelPlace, WEEKDAY_MIN_PX, xOfDate } from "./timescale";
import { dayOfWeek, toDayIndex, fromDayIndex } from "../../model/dates";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// 2026-03-02 is a Monday; 2026-03-01 is the Sunday before it.
const MON = "2026-03-02";

test("a bar spans its start through its finish INCLUSIVE", () => {
  // The off-by-one every Gantt gets wrong once: a one-day task is one day wide,
  // not zero. Matches the engine's date convention exactly.
  const ts = buildTimescale(MON, "2026-04-30", 20);
  // ⚠ INDICES now, not date strings: `barRect` was re-parsing the engine's own
  // output — see the note on the function.
  const d = toDayIndex;
  assert.deepEqual(barRect(ts, d(MON), d(MON)), { x: 0, width: 20 });
  assert.deepEqual(barRect(ts, d(MON), d("2026-03-06")), { x: 0, width: 100 });
});

test("⚠⚠ §4.2: a sub-day bar is drawn to the MINUTE, not rounded to a day", () => {
  /**
   * With hour precision the task carries the moments it was actually scheduled
   * at, and the bar follows them. ⚠ The whole-day floor must NOT apply here: it
   * exists so a one-day task is a full day wide, and applying it to a four-hour
   * task would redraw exactly the full-day bar this feature removes.
   */
  const ts = buildTimescale(MON, "2026-04-30", 24); // 24px a day = 1px an hour
  const day = toDayIndex(MON);
  const at = (h: number, m = 0) => ({ day, minute: h * 60 + m });

  // 08:00 to 12:00 — a third of the way in, four hours wide.
  const morning = barRect(ts, day, day, at(8), at(11, 59));
  assert.equal(morning.x, 8, "08:00 is not a third of the way across the day");
  assert.equal(morning.width, 4, "a 4h bar is not four hours wide");

  // ⚠ The bar ends where work STOPS: `finishAt` is the last minute worked, so a
  // morning ending 11:59 draws through to 12:00 rather than stopping a minute short.
  assert.equal(morning.x + morning.width, 12, "the bar does not reach noon");

  // ⚠ The control: the same task WITHOUT moments is still a whole day wide, so
  // every day-grained programme draws exactly as it did.
  assert.deepEqual(barRect(ts, day, day), { x: 0, width: 24 });

  // ⚠ A very short task stays visible rather than collapsing to nothing.
  assert.ok(barRect(ts, day, day, at(8), at(8)).width >= 1, "a one-minute task vanished");
});

test("pixel positions are linear from the window start", () => {
  const ts = buildTimescale(MON, "2026-04-30", 10);
  assert.equal(xOfDate(ts, MON), 0);
  assert.equal(xOfDate(ts, "2026-03-12"), 100);
  assert.equal(fromDayIndex(dayAt(ts, 105)), "2026-03-12", "hit-testing is the inverse");
});

test("weeks start on Monday, and Sunday belongs to the week that began", () => {
  assert.equal(fromDayIndex(startOf("week", toDayIndex(MON))), MON);
  assert.equal(fromDayIndex(startOf("week", toDayIndex("2026-03-06"))), MON, "Friday → that Monday");
  assert.equal(
    fromDayIndex(startOf("week", toDayIndex("2026-03-08"))),
    MON,
    "Sunday belongs to the week that began six days earlier, not the next one",
  );
});

test("period starts land on real boundaries", () => {
  assert.equal(fromDayIndex(startOf("month", toDayIndex("2026-03-17"))), "2026-03-01");
  assert.equal(fromDayIndex(startOf("quarter", toDayIndex("2026-05-17"))), "2026-04-01");
  assert.equal(fromDayIndex(startOf("year", toDayIndex("2026-05-17"))), "2026-01-01");
});

test("the tier pair follows the zoom instead of stepping through fixed levels", () => {
  // A fixed ladder always has a step where labels collide or the header empties,
  // and the user finds it while showing the programme to a client.
  assert.deepEqual(pair(buildTimescale(MON, "2026-04-30", 30)), ["week", "day"]);
  assert.deepEqual(pair(buildTimescale(MON, "2026-12-31", 6)), ["month", "week"]);
  assert.deepEqual(pair(buildTimescale(MON, "2028-12-31", 1.6)), ["quarter", "month"]);
  assert.deepEqual(pair(buildTimescale(MON, "2032-12-31", 0.5)), ["year", "quarter"]);
});

const pair = (ts: ReturnType<typeof buildTimescale>) => [ts.upper.unit, ts.lower.unit];

test("day labels drop the weekday before they can clip", () => {
  const wide = buildTimescale(MON, "2026-03-31", 40);
  assert.match(wide.lower.ticks[0].label, /^M 2$/);
  const narrow = buildTimescale(MON, "2026-03-31", 20);
  assert.equal(narrow.lower.ticks[0].label, "2", "no room for the weekday");
});

test("ticks tile the window with no gaps and no overlaps", () => {
  const ts = buildTimescale("2026-01-01", "2026-12-31", 4);
  for (let i = 1; i < ts.upper.ticks.length; i++) {
    const prev = ts.upper.ticks[i - 1];
    assert.equal(
      Math.round(prev.x + prev.width),
      Math.round(ts.upper.ticks[i].x),
      `tick ${i} must start exactly where ${i - 1} ended`,
    );
  }
  // Month widths must follow the actual calendar, not a 30-day average.
  const feb = ts.lower.ticks.find((t) => t.label.startsWith("Feb"));
  assert.equal(feb!.width, 28 * 4, "February 2026 has 28 days");
});

test("the window width covers every day inclusively", () => {
  const ts = buildTimescale(MON, "2026-03-06", 10);
  assert.equal(ts.width, 50, "5 days at 10px");
});

test("an overlay outside the drawn window is refused, not clamped to the edge", () => {
  // §6.2's today line. ⚠ `xOfDate` extrapolates past either end quite happily,
  // so an unguarded overlay still draws — parked near an edge, looking exactly
  // like a line that is telling you where today is. On a programme that finished
  // last year that is a confident lie.
  const ts = buildTimescale(MON, "2026-04-30", 20);

  assert.equal(isInWindow(ts, "2026-03-15"), true, "inside");
  assert.equal(isInWindow(ts, MON), true, "the first day is inside");
  assert.equal(isInWindow(ts, "2026-04-30"), true, "and so is the last");
  assert.equal(isInWindow(ts, "2026-03-01"), false, "the day before the window");
  assert.equal(isInWindow(ts, "2027-01-01"), false, "well past the end");

  // ⚠ The control for the whole guard: prove `xOfDate` really does produce a
  // drawable-looking number for the dates above, or the test proves nothing
  // about why the guard has to exist.
  const outside = xOfDate(ts, "2027-01-01");
  assert.equal(Number.isFinite(outside), true);
  assert.equal(outside > 0, true, "it extrapolates rather than refusing");
});

test("§6.2 — a chosen tier pair overrides the density heuristic", () => {
  // The control first: at this zoom, auto picks something OTHER than year/quarter.
  const auto = buildTimescale("2026-01-01", "2026-06-30", 20);
  assert.notEqual(auto.upper.unit, "year", "the control — auto would not choose years here");

  const fixed = buildTimescale("2026-01-01", "2026-06-30", 20, { upper: "year", lower: "quarter" });
  assert.equal(fixed.upper.unit, "year");
  assert.equal(fixed.lower.unit, "quarter");
});

test("⚠ null and absent both mean AUTO — the behaviour every caller had", () => {
  const a = buildTimescale("2026-01-01", "2026-06-30", 20);
  const b = buildTimescale("2026-01-01", "2026-06-30", 20, null);
  assert.equal(a.upper.unit, b.upper.unit);
  assert.equal(a.lower.unit, b.lower.unit);
});

test("a fixed pair does NOT change as the zoom changes", () => {
  // The whole point: auto re-labels as you zoom, and someone reading a
  // year-long programme in weeks does not want that.
  const chosen = { upper: "month", lower: "week" } as const;
  const tight = buildTimescale("2026-01-01", "2026-12-31", 3, chosen);
  const wide = buildTimescale("2026-01-01", "2026-12-31", 40, chosen);
  assert.equal(tight.lower.unit, "week");
  assert.equal(wide.lower.unit, "week");
  // …while auto does change, which is the control that makes the above mean something.
  const autoTight = buildTimescale("2026-01-01", "2026-12-31", 3);
  const autoWide = buildTimescale("2026-01-01", "2026-12-31", 40);
  assert.notEqual(autoTight.lower.unit, autoWide.lower.unit);
});

test("the ticks follow the chosen unit, not just the label", () => {
  // A pair that changed the header text but kept the old tick geometry would
  // draw week columns under a month heading.
  const ts = buildTimescale("2026-01-01", "2026-03-31", 10, { upper: "quarter", lower: "month" });
  assert.equal(ts.lower.ticks.length, 3, "Jan, Feb, Mar");
  assert.equal(ts.upper.ticks.length, 1, "one quarter");
});

test("⚠⚠ §4.2's hour tier appears only when it can be read, and hands back below that", () => {
  /**
   * §4.2 is explicit that hour precision "only adds noise" on a day-grained
   * programme, so hours must not turn up on an ordinary zoom. They need a day
   * about 192px wide before an hour band is legible.
   */
  const wide = buildTimescale(MON, "2026-03-04", 240);
  assert.equal(wide.lower.unit, "hour");
  assert.equal(wide.upper.unit, "day", "the band above hours should be days");

  const normal = buildTimescale(MON, "2026-04-30", 20);
  assert.equal(normal.lower.unit, "day", "hours turned up at an everyday zoom");

  // ⚠ The boundary itself: just under, it must hand back rather than degrade.
  assert.equal(buildTimescale(MON, "2026-03-04", 168).lower.unit, "day");
});

test("⚠⚠ every hour tick carries a label the Gantt will actually PAINT", () => {
  /**
   * ⚠⚠ **The defect this pins.** The first version emitted a tick per HOUR and
   * thinned only the labels — but `Gantt.tsx` paints a label only when
   * `tick.width > 22`, so at 8px an hour every label was computed and SILENTLY
   * DISCARDED: a bare grid with no numbers and nothing saying why.
   *
   * ⚠ So this asserts the COUPLING, not just the labels: a tick that carries
   * one must be wide enough for the drawing to use it. If that gate ever moves,
   * this should fail rather than the header quietly going blank.
   */
  const LABEL_GATE = 22; // `Gantt.tsx`'s `if (tick.width > 22)`
  for (const pxPerDay of [1200, 624, 384, 240, 192]) {
    const ts = buildTimescale(MON, "2026-03-04", pxPerDay);
    assert.equal(ts.lower.unit, "hour", `${pxPerDay}px did not choose hours`);
    assert.ok(ts.lower.ticks.length > 0, `${pxPerDay}px produced no hour ticks`);
    for (const tick of ts.lower.ticks) {
      assert.notEqual(tick.label, "", `${pxPerDay}px: an hour tick has no label`);
      assert.ok(
        tick.width > LABEL_GATE,
        `${pxPerDay}px: a tick is ${tick.width}px, so its label "${tick.label}" would never be painted`,
      );
    }
  }
});

test("⚠ hour ticks land exactly on their hour, and thin as the zoom drops", () => {
  /**
   * ⚠ 50px an hour — a day 1200px wide. An hour needs 26px to get its own band
   * (the label gate plus padding) and 44px before the minutes are worth
   * printing, so 576px a day is NOT one band per hour: it is two-hour bands.
   */
  const ts = buildTimescale(MON, MON, 1200);
  assert.equal(ts.lower.ticks.length, 24, "a day did not divide into 24 hours");
  assert.equal(ts.lower.ticks[0]!.x, 0);
  assert.equal(ts.lower.ticks[6]!.x, 300, "06:00 is not a quarter of the way through the day");
  assert.equal(ts.lower.ticks[12]!.x, 600, "midday is not halfway");
  assert.equal(ts.lower.ticks[0]!.label, "00:00", "there was room for the full time");

  /**
   * ⚠⚠ And just under that the same day is twelve TWO-hour bands — still
   * labelled `00:00`, because the minutes are decided by the BAND's width
   * (2 × 24 = 48px) and not by the hour's. Two thresholds that look like one:
   * 26px decides how many bands, 44px decides how they are written.
   */
  const pairs = buildTimescale(MON, MON, 576);
  assert.equal(pairs.lower.ticks.length, 12, "24px an hour should band into pairs");
  assert.deepEqual(pairs.lower.ticks.slice(0, 3).map((t) => t.label), ["00:00", "02:00", "04:00"]);

  // Zoomed out, the bands widen and the labels drop their minutes.
  const tight = buildTimescale(MON, MON, 192);
  assert.deepEqual(tight.lower.ticks.map((t) => t.label), ["00", "04", "08", "12", "16", "20"]);
  // ⚠ Every tick still spans its whole band, so the grid has no gaps in it.
  assert.equal(tight.lower.ticks[0]!.width * tight.lower.ticks.length, 192);
});

// ---------------------------------------------------------------------------
// THE TWO THRESHOLDS IN THE HEADER — sweep twenty, `render/`.
// ---------------------------------------------------------------------------

test("⛔⛔ the weekday appears at EXACTLY 34px a day, and not below it", () => {
  // ⚠ `pxPerDay >= WEEKDAY_MIN_PX` decides whether a day column reads "M 2" or "2". ⚠⚠ It was 26,
  // and at 26–33px every two-digit day CLIPPED — "M 12" drew as "M 1", "W 14" as "W 1" — in the
  // look-ahead's fitted Gantt, which lands in exactly that band on a normal window (found driving
  // the 0.6.4 sweep, 2026-10-06). The header paints a label from `x + 4` inside a clip that ends at
  // `x + width - 3`, so a label has `width - 7` px; the widest, "W 28", is 25.7px in the header's
  // 11px system-ui (measured in Chromium), so it needs 33 — and 34 leaves a pixel for a wider face.
  // ⚠⚠ 34 is the ONLY input that separates `>=` from `>`; both sides are asserted.
  const at = (px: number) => buildTimescale(MON, "2026-03-20", px).lower.ticks.slice(9, 12).map((t) => t.label);

  assert.equal(WEEKDAY_MIN_PX, 34);
  assert.ok(WEEKDAY_MIN_PX - 7 >= 26, "the widest weekday label must fit the room the header gives it");
  assert.equal(buildTimescale(MON, "2026-03-20", 34).lower.unit, "day", "control: the lower tier must be days");
  assert.deepEqual(at(34), ["W 11", "T 12", "F 13"], "the weekday is missing at exactly the threshold");
  assert.deepEqual(at(33), ["11", "12", "13"], "the weekday survives below the threshold, where it would clip");
  assert.deepEqual(at(29), ["11", "12", "13"], "the look-ahead's fitted zoom on a normal window clipped these");
});

test("⚠⚠ a degenerate zoom falls back to a real tier pair rather than to nothing", () => {
  // ⛔ `PAIRS` ends with `{ year, year, minPxPerLower: 0 }`, so the search
  // succeeds for every zoom the product can produce — `MIN_PX_PER_DAY` is 0.4
  // and the zoom is clamped to it. The `?? PAIRS[PAIRS.length - 1]` beyond it is
  // DEFENSIVE, and it is reached only by a non-positive `pxPerDay`, where
  // `lowerDays * pxPerDay >= 0` finally fails.
  // ⚠ Tested rather than reasoned away, because the mutant that drops the
  // fallback turns a degenerate input into a crash — and "the plotter never
  // throws" is this repository's standing rule for exactly this shape.
  const degenerate = buildTimescale(MON, "2026-03-20", -1);
  assert.equal(degenerate.upper.unit, "year", "a non-positive zoom produced no upper tier");
  assert.equal(degenerate.lower.unit, "year", "a non-positive zoom produced no lower tier");

  // ⚠ And zero is NOT degenerate — `365 * 0 >= 0` holds, so it takes the normal
  // path. The two are different cases and only one reaches the fallback.
  const zero = buildTimescale(MON, "2026-03-20", 0);
  assert.equal(zero.lower.unit, "year");
});

// ---------------------------------------------------------------------------
// SWEEP TWENTY-ONE — the header's remaining thresholds and its date arithmetic.
//
// ⚠⚠ Four of these are gates of the form `a >= b`, and each has exactly ONE
// input that separates `>=` from `>`. Every value either side agrees, which is
// why each test names the boundary and its neighbour rather than a comfortable
// middle.
// ---------------------------------------------------------------------------

test("⛔⛔ a quarter is numbered from ONE — Q1 is January, not Q2", () => {
  // `Math.floor(month / 3) + 1`. Off by one and every quarter header in the
  // product names the wrong quarter, on a tier a client report is read from.
  const ts = buildTimescale("2026-01-01", "2027-06-30", 0.6);
  assert.equal(ts.lower.unit, "quarter", "control: the lower tier must be quarters");
  assert.deepEqual(
    ts.lower.ticks.slice(0, 4).map((t) => t.label),
    ["Q1 2026", "Q2 2026", "Q3 2026", "Q4 2026"],
    "the quarters are misnumbered",
  );
});

test("⛔⛔ a year tick is ONE year wide", () => {
  // `Date.UTC(year + 1, 0, 1)` measures the year; `+ 2` makes every year tick
  // two years wide, so the header's bands stop lining up with the bars beneath.
  const px = 0.05;
  const ts = buildTimescale("2026-01-01", "2027-06-30", px);
  assert.equal(ts.lower.unit, "year", "control: the lower tier must be years");
  assert.equal(Math.round(ts.lower.ticks[0].width / px), 365, "2026 is not 365 days wide");
});

test("⛔⛔ the month label keeps its YEAR at exactly 70px, and drops it below", () => {
  // `pxPerDay * 28 >= 70`. 28 × 2.5 is 70 exactly, and 2.5 is the only zoom that
  // separates `>=` from `>`.
  const at = (px: number) =>
    buildTimescale("2026-01-01", "2026-12-31", px, { upper: "quarter", lower: "month" })
      .lower.ticks.slice(0, 2).map((t) => t.label);
  assert.deepEqual(at(2.5), ["Jan 2026", "Feb 2026"], "the year is missing at exactly the threshold");
  assert.deepEqual(at(2.49), ["Jan", "Feb"], "the year survives below the threshold, where it would clip");
});

test("⛔⛔ the hour STEP widens at exactly 26px, and not a hair before", () => {
  // `[1,2,3,4,6,12].find((s) => s * pxPerHour >= 26)`. At pxPerDay 208 the
  // three-hour step measures exactly 26; weakened to `>`, it skips to four.
  const ticksPerDay = (px: number) => {
    const t = buildTimescale("2026-03-02", "2026-03-04", px, { upper: "day", lower: "hour" }).lower.ticks;
    return t.filter((x) => x.day === t[0].day).length;
  };
  assert.equal(ticksPerDay(208), 8, "a 3-hour step (8 a day) is not taken at exactly 26px");
  assert.equal(ticksPerDay(207.9), 6, "the step did not widen below the threshold");
});

test("⛔⛔ the hour LABEL keeps its minutes at exactly 44px", () => {
  // `width >= 44 ? "08:00" : "08"`. ⚠ Reached through the `?? 24` FALLBACK step,
  // not through the listed steps — at pxPerDay 44 no candidate reaches 26, so the
  // step is a whole day and the tick is 44px wide. I first reasoned this gate was
  // unreachable inside MAX_PX_PER_DAY and the measurement said otherwise.
  const label = (px: number) =>
    buildTimescale("2026-03-02", "2026-03-04", px, { upper: "day", lower: "hour" }).lower.ticks[0].label;
  assert.equal(label(44), "00:00", "the minutes are dropped at exactly the threshold");
  assert.equal(label(43.9), "00", "the minutes survive below the threshold, where they would clip");
});

test("⛔⛔ a tier tick starting exactly ON the last day is still emitted", () => {
  // `while (day <= to)`. 2026-04-01 is both the start of April and the end of the
  // window, so `<` would end the header a whole month early — the bars for April
  // would be drawn under no heading at all.
  const ts = buildTimescale("2026-03-02", "2026-04-01", 6, { upper: "year", lower: "month" });
  assert.deepEqual(ts.lower.ticks.map((t) => t.label), ["Mar 2026", "Apr 2026"], "the last month was dropped");
});

test("⛔⛔ a quarter counts 91 days when the pair is chosen, not 365", () => {
  // The `lowerDays` ladder feeds `lowerDays * pxPerDay >= p.minPxPerLower`, which
  // is what picks the tier pair. Reading "quarter" as a YEAR makes the
  // year/quarter pair look four times denser than it is, so it wins at zooms
  // where a quarter column would be 18px wide and unreadable.
  // ⚠ 0.2 px/day: 91 × 0.2 = 18.2, below the pair's 40px floor, so the header
  // must fall through to year/year.
  const ts = buildTimescale("2026-01-01", "2027-06-30", 0.2);
  assert.equal(ts.lower.unit, "year", "quarters were chosen at a zoom where a quarter is 18px wide");

  // ⚠ And the control: with room, the quarter pair IS chosen — so the assertion
  // above is a threshold rather than "quarters never win".
  assert.equal(buildTimescale("2026-01-01", "2027-06-30", 0.6).lower.unit, "quarter");
});

/**
 * §18.2.1's "First day of the week" reaches the header's week band.
 *
 * ⚠ The control is the Monday run in the SAME test: a fixture where both
 * settings happened to start on one day would pass with the argument ignored.
 * `model/settingsReaders.test.ts` pins that `Gantt.tsx` passes the setting in;
 * this pins that passing it moves the band.
 */
test("the week band starts on the chosen first day of the week", () => {
  const weeks = (first: "monday" | "sunday") =>
    buildTimescale(MON, "2026-04-30", 10, { upper: "month", lower: "week" }, first).lower.ticks;
  const sunday = weeks("sunday");
  const monday = weeks("monday");
  assert.ok(sunday.length >= 8 && monday.length >= 8, "the window holds weeks to check");
  assert.deepEqual(new Set(sunday.map((t) => dayOfWeek(t.day))), new Set([0]), "every week tick starts on a Sunday");
  assert.deepEqual(new Set(monday.map((t) => dayOfWeek(t.day))), new Set([1]), "every week tick starts on a Monday");
  // ⚠ The window opens on a Monday, so the Sunday band's first week began the
  // day before and is drawn one day off the left edge.
  assert.equal(fromDayIndex(sunday[0].day), "2026-03-01");
  assert.equal(sunday[0].x, -10);
  assert.equal(fromDayIndex(monday[0].day), MON);
  assert.equal(monday[0].x, 0);
});

/**
 * A header label whose period began LEFT of what is on screen (2026-10-06, the 0.6.4 sweep): the
 * Gantt opens a few days before the first task, so January's tick starts left of the timeline's
 * edge and its label was painted from there — every schedule opened reading "n 2026". The label
 * now starts at the visible edge and stays inside its own period.
 */
test("a tier label starts at the visible edge when its period began off screen", () => {
  const month = { x: -40, width: 300, label: "Jan 2026", day: 0 as never };
  assert.deepEqual(tickLabelPlace(month, 0), { x: 4, clipLeft: 3, clipWidth: 254 }, "January, opened at the timeline's start");
  assert.deepEqual(tickLabelPlace(month, 100), { x: 104, clipLeft: 103, clipWidth: 154 }, "scrolled: it rides the edge");
  assert.equal(tickLabelPlace(month, 250), null, "too little of the period is left to hold a label");
  // A label EXACTLY as wide as the room it needs (visible − 7) still fits (mutation sweep 2026-10-06).
  assert.deepEqual(tickLabelPlace(month, 100, 154 + 6 - 7), { x: 104, clipLeft: 103, clipWidth: 154 });
  assert.equal(tickLabelPlace(month, 100, 154 + 6 - 6), null, "control: one pixel wider does not");
  // A tick wholly on screen is drawn exactly where it always was.
  const day = { x: 60, width: 30, label: "12", day: 0 as never };
  assert.deepEqual(tickLabelPlace(day, 0), { x: 64, clipLeft: 63, clipWidth: 24 });
  assert.equal(tickLabelPlace({ ...day, width: 22 }, 0), null, "the 22 px gate is unchanged");
  // Riding the edge with too little of its period left to hold the WHOLE label: not drawn, not cut.
  const week = { x: -170, width: 196, label: "29 Dec", day: 0 as never };
  assert.equal(tickLabelPlace(week, 0, 34), null, '"29 D" was drawn here');
  assert.deepEqual(tickLabelPlace(week, 0, 18), { x: 4, clipLeft: 3, clipWidth: 20 }, "a label that fits is drawn");
  assert.deepEqual(tickLabelPlace(day, 0, 99), { x: 64, clipLeft: 63, clipWidth: 24 }, "on screen, the width changes nothing");
});

test("the Gantt header paints its tier labels where tickLabelPlace puts them", () => {
  // ⚠ Read as SOURCE: the header is a canvas this suite cannot mount or read back.
  const src = readFileSync(fileURLToPath(new URL("./Gantt.tsx", import.meta.url)), "utf8");
  assert.match(src, /const place = tickLabelPlace\(tick, vx, hc\.measureText\(tick\.label\)\.width\);/, "the header asks where to paint, from the visible edge, with the label's width");
  assert.match(src, /hc\.fillText\(tick\.label, place\.x,/, "and paints there");
  assert.doesNotMatch(src, /hc\.fillText\(tick\.label, tick\.x \+ 4/, "not from the tick's own left edge");
});
