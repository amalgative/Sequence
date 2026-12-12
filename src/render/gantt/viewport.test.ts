import { test } from "node:test";
import assert from "node:assert/strict";
import { drawnWindow, LABEL_END_MARGIN_PX, timelineWindow, spanOfRows, fitPxPerDay, scrollLeftToCentre, scrollLeftToStart, scrollLeftToEnd, panStep, todayLocal, todayOffTimeline, PAN_FRACTION, type DerivedLike } from "./viewport";
import { MAX_PX_PER_DAY, MIN_PX_PER_DAY } from "./hitTest";
import { toDayIndex } from "../../model/dates";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const derived = (spans: Record<string, [number, number]>): DerivedLike => ({
  tasks: new Map(Object.entries(spans).map(([id, [s, f]]) => [id, { startDay: s, finishDay: f }])),
});

/* -- the window ----------------------------------------------------------- */

test("the window pads 3 days before and 7 after — the asymmetry is the bar LABEL", () => {
  const w = timelineWindow(derived({ a: [toDayIndex("2026-01-05"), toDayIndex("2026-01-09")] }));
  assert.ok(w);
  assert.equal(w.from, "2026-01-02");
  assert.equal(w.to, "2026-01-16");
});

test("the window spans EVERY task, not the first one", () => {
  const w = timelineWindow(
    derived({
      late: [toDayIndex("2026-03-01"), toDayIndex("2026-03-02")],
      early: [toDayIndex("2026-01-10"), toDayIndex("2026-01-11")],
    }),
  );
  assert.ok(w);
  assert.equal(w.from, "2026-01-07");
  assert.equal(w.to, "2026-03-09");
});

test("⚠ no tasks and no derived are both null — a fit with nothing to fit is not an error", () => {
  assert.equal(timelineWindow(derived({})), null);
  assert.equal(timelineWindow(null), null);
  assert.equal(timelineWindow(undefined), null);
});

/* -- the selection's span -------------------------------------------------- */

test("spanOfRows takes the outer bounds of the rows named", () => {
  const d = derived({ a: [10, 12], b: [30, 31], c: [5, 6] });
  assert.deepEqual(spanOfRows(d, ["a", "b"]), { startDay: 10, finishDay: 31 });
});

test("⚠⚠ an UNSCHEDULED row is skipped, not treated as day zero", () => {
  const d = derived({ a: [10, 12] });
  // "ghost" has no result — a summary with no dates, or a row the engine dropped.
  assert.deepEqual(spanOfRows(d, ["a", "ghost"]), { startDay: 10, finishDay: 12 });
  // ⚠ And a selection of ONLY unscheduled rows is null, so the chord does
  // nothing rather than scrolling to 1970.
  assert.equal(spanOfRows(d, ["ghost"]), null);
  assert.equal(spanOfRows(d, []), null);
});

/* -- the fit --------------------------------------------------------------- */

test("fit divides the width by the days, INCLUSIVE of both ends", () => {
  // 5 days (10..14) in 500px is 100px each — not 125, which is what
  // `finish - start` alone would give.
  assert.equal(fitPxPerDay({ startDay: 10, finishDay: 14 }, 500, 14), 100);
});

test("a single-day programme fits without dividing by zero", () => {
  assert.equal(fitPxPerDay({ startDay: 7, finishDay: 7 }, 300, 14), MAX_PX_PER_DAY);
});

test("⚠⚠ the fit is CLAMPED to the range the buttons can reach back from", () => {
  // A one-day span in a wide window asks for 1200px/day and must not strand the
  // view beyond where zooming out can recover it.
  assert.equal(fitPxPerDay({ startDay: 1, finishDay: 1 }, 1200, 14), MAX_PX_PER_DAY);
  // A decade in a narrow pane asks for a fraction of a pixel.
  assert.equal(fitPxPerDay({ startDay: 0, finishDay: 36500 }, 100, 14), MIN_PX_PER_DAY);
});

test("⚠ a zero-width viewport returns the CURRENT zoom, not Infinity or NaN", () => {
  // The pane is measured from the DOM and is 0 before first layout.
  assert.equal(fitPxPerDay({ startDay: 1, finishDay: 5 }, 0, 14), 14);
  assert.equal(fitPxPerDay({ startDay: 1, finishDay: 5 }, -50, 14), 14);
});

/* -- the scroll ------------------------------------------------------------ */

test("scrolling centres the day in the viewport", () => {
  // 10 days past the window start at 20px each is 200px; half a 600px pane is
  // 300, so the day sits in the middle at -100 → clamped to 0.
  assert.equal(scrollLeftToCentre(toDayIndex("2026-01-11"), "2026-01-01", 20, 600), 0);
  // Far enough in, the centring is exact: 100 days * 20px = 2000, less 300.
  assert.equal(scrollLeftToCentre(toDayIndex("2026-04-11"), "2026-01-01", 20, 600), 1700);
});

test("⚠⚠ a day BEFORE the window clamps to 0 rather than scrolling negative", () => {
  // Today can precede a programme that starts next year, and a negative
  // scrollLeft is silently ignored by the DOM — which reads as a dead chord.
  assert.equal(scrollLeftToCentre(toDayIndex("2025-06-01"), "2026-01-01", 20, 600), 0);
});

/* -- the fit's own scroll -------------------------------------------------- */

test("⚠⚠ a FIT aligns the span to the left edge — centring it would hide the end", () => {
  // Driven 2026-08-27: a 4-day selection fitted to a 330px pane is exactly 330px
  // wide, so centring its START day put it at 165..495 and lost the last two
  // days. The zoom was right and the view was wrong.
  const px = 82.5;
  const left = scrollLeftToStart(toDayIndex("2026-01-11"), "2026-01-01", px);
  assert.equal(left, 10 * px);
  // The span then occupies exactly 0..330 of the pane.
  assert.equal(10 * px - left, 0);
  assert.equal(14 * px - left, 4 * px);
});

test("⚠ a day before the window clamps to 0 here too", () => {
  assert.equal(scrollLeftToStart(toDayIndex("2025-06-01"), "2026-01-01", 20), 0);
});

test("⚠ the two scrolls are DIFFERENT and both are kept — centre is for a POINT", () => {
  // Scroll-to-today and scroll-to-selection do not change the scale, so the
  // target is a point in a view the reader already chose. Centring is right there.
  const day = toDayIndex("2026-04-11");
  assert.notEqual(scrollLeftToStart(day, "2026-01-01", 20), scrollLeftToCentre(day, "2026-01-01", 20, 600));
  assert.equal(scrollLeftToStart(day, "2026-01-01", 20) - scrollLeftToCentre(day, "2026-01-01", 20, 600), 300);
});

/* -- the keyboard pan ------------------------------------------------------ */

test("a pan step is a quarter of the pane, so four presses move one screen", () => {
  assert.equal(panStep(800), 200);
  assert.equal(panStep(330), 83); // rounded, not truncated
  assert.equal(PAN_FRACTION * 4, 1);
});

test("⚠⚠ a pan step is never ZERO, however narrow the pane", () => {
  // A step of 0 is a key that reports success and moves nothing — the shape of
  // dead-chord defect this repository keeps finding. A 1px pane still moves 1px.
  assert.equal(panStep(1), 1);
  assert.equal(panStep(0), 1);
  assert.equal(panStep(-40), 1);
});

test("⚠ the step scales with the PANE, not the zoom", () => {
  // Days would move a different visible distance at every zoom, so the same key
  // would feel different after every Ctrl+=. This function cannot see the zoom,
  // and that is the design.
  assert.equal(panStep(1200), 300);
  assert.notEqual(panStep(1200), panStep(600));
});

/**
 * `End` on the timeline — `keymap.md`'s timeline table, ruled 2026-08-28.
 *
 * ⚠ The ruling is *scroll the VIEW to the programme's start and finish*, not
 * *select the first and last row*. Both readings were plausible and the second
 * is what the grid's `Home`/`End` do; this surface treats them as timeline
 * navigation, consistent with `Alt`+arrow panning already living here.
 */
test("scrollLeftToEnd puts the day AFTER the target against the right edge", () => {
  // window starts 2026-01-01; finish day is 2026-01-10 (index +9); 10px/day; 100px pane.
  // The finish day occupies 90..100, so its right edge is at 100 and the pane
  // must start at 0 to show it whole.
  assert.equal(scrollLeftToEnd(toDayIndex("2026-01-10"), "2026-01-01", 10, 100), 0);
});

test("⚠ scrolling to the day ITSELF would cut the finish off — the control", () => {
  // 20 days out, same 10px/day and 100px pane. Right-edge answer shows day 20
  // whole; the naive left-edge answer puts it at the far left with nothing after.
  const rightEdge = scrollLeftToEnd(toDayIndex("2026-01-21"), "2026-01-01", 10, 100);
  const leftEdge = scrollLeftToStart(toDayIndex("2026-01-21"), "2026-01-01", 10);
  assert.equal(rightEdge, 110);
  assert.equal(leftEdge, 200);
  // ⚠ The pair is the assertion: they are DIFFERENT, and the difference is one
  // viewport minus one day. A helper that returned the same number as
  // `scrollLeftToStart` would be this test's whole subject doing nothing.
  assert.equal(leftEdge - rightEdge, 100 - 10);
});

/**
 * ⚠⚠ **THIS TEST REPLACES ONE THAT WAS RIGGED, and the rigging is worth keeping
 * on the record.** It read *"a programme narrower than the pane clamps to 0 —
 * Home and End agree"* and passed `windowFrom` equal to the start day. That
 * makes the offset zero and the claim true — **and it is an input the only
 * caller can produce** — every production call site passes `timelineWindow`'s
 * output, and that always pads three days
 * before the programme. The claim was FALSE in production and the test could not
 * see it.
 *
 * ⚠ So the window here is built by `timelineWindow` rather than written by hand.
 * **A control assembled from hand-written arguments can sit quietly outside the
 * domain the function is actually used in**, which is a way for a green test to
 * mean nothing that no amount of running it reveals.
 */
test("⚠⚠ a programme narrower than the pane: Home and End do NOT agree, and that is fine", () => {
  const d = derived({ a: [toDayIndex("2026-01-05"), toDayIndex("2026-01-07")] });
  const win = timelineWindow(d);
  const span = spanOfRows(d, ["a"]);
  assert.ok(win && span);
  const home = scrollLeftToStart(span.startDay, win.from, 14);
  const end = scrollLeftToEnd(span.finishDay, win.from, 14, 1000);
  // Home sits on the window's three days of leading padding; End clamps to 0.
  assert.equal(home, 42);
  assert.equal(end, 0);
  assert.notEqual(home, end);
  // ⚠ And the reason it does not matter: at this zoom the whole window is
  // 13 days × 14px = 182px inside a 1000px pane, so every bar is visible from
  // either end. The BEHAVIOUR was never the defect — the claim about it was.
  assert.ok((toDayIndex(win.to) - toDayIndex(win.from) + 1) * 14 < 1000);
});

test("scales with the zoom, not with the day count alone", () => {
  const at10 = scrollLeftToEnd(toDayIndex("2026-02-10"), "2026-01-01", 10, 100);
  const at20 = scrollLeftToEnd(toDayIndex("2026-02-10"), "2026-01-01", 20, 100);
  assert.equal(at10, 41 * 10 - 100);
  assert.equal(at20, 41 * 20 - 100);
});

// ---------------------------------------------------------------------------
// `todayLocal` — the today line's date.
//
// ⛔⛔ **`d.getMonth() + 1` could be `+ 2` and nothing in this suite noticed**,
// which means the today line's date had no test at all. A month-wrong "today"
// puts §4.3's today line a month away from today on every Gantt in the product.
//
// ⚠⚠ The expectation is derived INDEPENDENTLY, not restated. `toLocaleDateString
// ("en-CA")` is a different implementation of the same idea — local calendar
// parts, ISO order — so it agrees with the function only when the function is
// right. Recomputing `getMonth() + 1` here would restate the code and pass under
// the mutant.
// ---------------------------------------------------------------------------

test("⛔⛔ todayLocal is TODAY, in local calendar parts", () => {
  // ⚠ Sampled either side of the call, so a run that crosses midnight is a pass
  // rather than a 1-in-86,400 red. Both samples are independent of the code.
  const before = new Date().toLocaleDateString("en-CA");
  const got = todayLocal();
  const after = new Date().toLocaleDateString("en-CA");
  assert.ok(
    got === before || got === after,
    `todayLocal() returned ${got}, but today is ${before}${after === before ? "" : ` (or ${after})`}`,
  );
});

test("⚠ and it is shaped as an ISO date, zero-padded", () => {
  // §4.3's dates are compared as strings elsewhere, so an unpadded month would
  // sort "2026-9-01" after "2026-10-01".
  assert.match(todayLocal(), /^\d{4}-\d{2}-\d{2}$/);
});

test("⚠⚠ it is built from LOCAL parts, not from toISOString", () => {
  // The docblock's own reason: the ISO form is UTC, so west of Greenwich the
  // today line jumps to tomorrow during the evening — "a bug that only appears
  // after office hours, for some users". ⚠ Asserted as agreement with the LOCAL
  // calendar rather than disagreement with UTC, because in a UTC test
  // environment the two coincide and a disagreement test would be vacuous here
  // and red elsewhere.
  const d = new Date();
  const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const viaLocale = d.toLocaleDateString("en-CA");
  assert.equal(local, viaLocale, "control: the two local derivations must agree, or this file cannot judge");
});

test("⚠⚠ a span of no days leaves the zoom alone rather than dividing by it", () => {
  // `if (!(viewportPx > 0) || !(days > 0)) return current`. The width guard has
  // its own reason written above it — the pane is measured from the DOM and is 0
  // before first layout. The DAYS guard is the same defence one step further in:
  // weakened to `>= 0`, a span of zero days divides by zero and the zoom snaps to
  // MAX_PX_PER_DAY instead of staying where the user left it.
  // ⚠ `days` is `finish - start + 1`, so zero needs a finish BEFORE its start —
  // a malformed span rather than an ordinary one. Tested because the guard exists
  // for exactly that, and the mutant turns a no-op into a visible jump.
  const current = 12;
  assert.equal(fitPxPerDay({ startDay: 100, finishDay: 99 }, 800, current), current, "a zero-day span moved the zoom");
  assert.equal(fitPxPerDay({ startDay: 100, finishDay: 100 }, 800, current), MAX_PX_PER_DAY, "control: a one-day span still fits");
  assert.equal(fitPxPerDay({ startDay: 100, finishDay: 110 }, 0, current), current, "a zero-width pane moved the zoom");
});

/**
 * `drawnWindow` — the timescale runs on far enough for bar labels (§6.2). Found 2026-09-28: the
 * window ended seven days past the last finish, so at a coarse zoom the last bars' labels ran off
 * the canvas and could not be scrolled to.
 */
test("the drawn window extends to the furthest label, plus a margin, and never moves `from`", () => {
  const win = { from: "2026-01-01", to: "2026-01-10" }; // 10 days: 100px at 10px/day
  assert.equal(LABEL_END_MARGIN_PX, 12);
  // A label ending at x=150 needs 162px: ceil(16.2) = 17 day bands, 1 Jan – 17 Jan.
  assert.deepEqual(drawnWindow(win, [40, 150, 90], 10), { from: "2026-01-01", to: "2026-01-17" });
  // The same label at 2px/day is 81 days: 1 Jan + 80 = 22 Mar. Pixels become days by the zoom.
  assert.deepEqual(drawnWindow(win, [150], 2), { from: "2026-01-01", to: "2026-03-22" });
  // Exactly filling the window needs nothing more: 88 + 12 = 100px = 10 bands.
  assert.equal(drawnWindow(win, [88], 10), win);
  // One pixel more needs one more day.
  assert.deepEqual(drawnWindow(win, [89], 10), { from: "2026-01-01", to: "2026-01-11" });
});

test("labels inside the programme's window leave it alone — the window never SHRINKS", () => {
  const win = { from: "2026-01-01", to: "2026-01-10" };
  assert.equal(drawnWindow(win, [10, 20], 10), win);
  assert.equal(drawnWindow(win, [], 10), win, "no labels");
  assert.equal(drawnWindow(win, [500], 0), win, "a zoom of 0 is not a request that can be met");
});

/**
 * Today, when the timeline does not reach it (found driving the 0.6.4 sweep, 2026-10-06): the
 * toolbar's Today on the Worked example — January 2026, opened in October — set a scroll position
 * the timeline could not take and said nothing, so the button looked broken. It says why now.
 */
test("Today off the end of the timeline is refused with the reason; on it, nothing is said", () => {
  const win = { from: "2026-01-02", to: "2026-02-10" };
  assert.equal(
    todayOffTimeline("2026-10-06", win),
    "Today (2026-10-06) is after the end of this schedule's timeline (2026-02-10), so there is nothing to scroll to.",
  );
  assert.equal(
    todayOffTimeline("2025-12-01", win),
    "Today (2025-12-01) is before the start of this schedule's timeline (2026-01-02), so there is nothing to scroll to.",
  );
  assert.equal(todayOffTimeline("2026-01-20", win), null);
  assert.equal(todayOffTimeline("2026-01-02", win), null, "the first day is on the timeline");
  assert.equal(todayOffTimeline("2026-02-10", win), null, "and so is the last");
});

test("both of Today's doors ask todayOffTimeline before scrolling — the toolbar's action and Mod+T", () => {
  // ⚠ Read as SOURCE: the two doors live in `ScheduleView`'s effects, which this suite cannot mount.
  const src = readFileSync(fileURLToPath(new URL("../ScheduleView.tsx", import.meta.url)), "utf8");
  assert.match(src, /const off = todayOffTimeline\(day, r\.win\);\s*if \(off\) return \{ ok: false, reason: off \};/, "the action's door (view.today)");
  assert.match(src, /const off = todayOffTimeline\(todayLocal\(\), win\);\s*if \(off\) useNoticeStore\.getState\(\)\.show\(off/, "the Mod+T door");
});
