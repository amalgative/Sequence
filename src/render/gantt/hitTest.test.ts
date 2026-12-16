import { test } from "node:test";
import assert from "node:assert/strict";
import { EDGE, LINK_HANDLE, MAX_PX_PER_DAY, MIN_PX_PER_DAY, ZOOM_STEP, zoomIn, zoomOut, zoneAt, cursorFor, type BarBox } from "./hitTest";
import { buildTimescale } from "./timescale";

const bar = (over: Partial<BarBox> = {}): BarBox => ({
  x: 100,
  width: 200,
  y: 50,
  height: 16,
  role: "task",
  ...over,
});

test("the body moves, the edges resize", () => {
  const b = bar();
  assert.equal(zoneAt(b, 200, 58, 0), "move");
  assert.equal(zoneAt(b, 101, 58, 0), "resize-start");
  assert.equal(zoneAt(b, 299, 58, 0), "resize-finish");
});

test("narrow bars (including unset / 1-day bars at 14px/day) scale inner edge grips while keeping center movable", () => {
  // Default zoom (14px/day) produces a 14px bar for 1d / unset duration (under EDGE * 3 = 15px).
  const oneDayDefault = bar({ width: 14 });
  assert.equal(zoneAt(oneDayDefault, oneDayDefault.x + 1, 58, 0), "resize-start");
  assert.equal(zoneAt(oneDayDefault, oneDayDefault.x + 7, 58, 0), "move");
  assert.equal(zoneAt(oneDayDefault, oneDayDefault.x + oneDayDefault.width - 1, 58, 0), "resize-finish");

  const tenPx = bar({ width: 10 });
  assert.equal(zoneAt(tenPx, tenPx.x + 1, 58, 0), "resize-start");
  assert.equal(zoneAt(tenPx, tenPx.x + 5, 58, 0), "move");
  assert.equal(zoneAt(tenPx, tenPx.x + tenPx.width - 1, 58, 0), "resize-finish");

  // Ultra-narrow 2px bar keeps middle as move and outer right/left edges resizable
  const twoPx = bar({ width: 2 });
  assert.equal(zoneAt(twoPx, twoPx.x - 1, 58, 0), "resize-start");
  assert.equal(zoneAt(twoPx, twoPx.x + 1, 58, 0), "move");
  assert.equal(zoneAt(twoPx, twoPx.x + twoPx.width, 58, 0), "resize-finish");
});

test("the progress handle is only grabbable where it actually is", () => {
  const b = bar();
  // Half done: the handle sits at x=200. The middle of an unstarted bar must
  // still move rather than becoming a progress drag.
  assert.equal(zoneAt(b, 200, 58, 0.5), "progress");
  assert.equal(zoneAt(b, 200, 58, 0), "move", "no progress yet, so no handle");
  assert.equal(zoneAt(b, 160, 58, 0.5), "move", "away from the handle");
});

test("a summary offers nothing to drag", () => {
  // It derives its span from its children (§4.8). Accepting the drag and
  // silently doing nothing is worse than refusing it.
  const s = bar({ role: "summary" });
  assert.equal(zoneAt(s, 200, 58, 0), "none");
  assert.equal(zoneAt(s, 101, 58, 0), "none");
});

test("a milestone can only move — it has no duration to resize", () => {
  const m = bar({ role: "milestone", width: 14 });
  assert.equal(zoneAt(m, m.x + 2, 58, 0), "move");
  assert.equal(zoneAt(m, m.x + 12, 58, 0), "move");
});

test("the link handle sits just past the right end", () => {
  const b = bar();
  assert.equal(zoneAt(b, 304, 58, 0), "link");
  assert.equal(zoneAt(b, 320, 58, 0), "none", "and does not extend forever");
});

test("vertical misses are misses", () => {
  const b = bar();
  assert.equal(zoneAt(b, 200, 40, 0), "none");
  assert.equal(zoneAt(b, 200, 90, 0), "none");
});

test("every zone names a cursor, so intent is visible before committing", () => {
  for (const z of ["move", "resize-start", "resize-finish", "progress", "link"] as const) {
    assert.notEqual(cursorFor(z), "default", z);
  }
  assert.equal(cursorFor("none"), "default");
});

test("⚠⚠ the zoom ceiling clears BOTH thresholds §4.2 needs, with room", () => {
  /**
   * ⚠⚠ **The ceiling was 60, and 60 was set when every bar was a whole day.**
   * That made two §4.2 things unreachable, and both are arithmetic:
   *
   *  - a four-hour bar spans 4 of a day's 24 wall-clock hours, so at 60 it is
   *    10px — under `EDGE * 3`, below which the WHOLE bar is a move target;
   *  - the hour tier needs about 8px an hour before the density heuristic will
   *    pick it, which is 192 a day.
   *
   * ⚠ This asserts the RELATIONSHIP, not the number. If `EDGE` grows or the hour
   * tier's threshold moves, the ceiling stops clearing them and this fails —
   * rather than a four-hour bar quietly becoming ungrabbable again.
   */
  const wallClockHoursOfA4hTask = 4; // 08:00–12:00 is four hours of the 24
  const subDayBarWidth = (MAX_PX_PER_DAY * wallClockHoursOfA4hTask) / 24;
  assert.ok(
    subDayBarWidth >= EDGE * 3,
    `a 4h bar is ${subDayBarWidth}px at the ceiling, under the ${EDGE * 3}px a bar needs for edge zones`,
  );
  // ⚠ And with room, not bare: 15px of bar split into three zones is a target
  // nobody can hit. Roughly double is the difference between possible and usable.
  assert.ok(subDayBarWidth >= EDGE * 6, `a 4h bar is only ${subDayBarWidth}px — grabbable but fiddly`);

  // The hour tier must be reachable by the DENSITY HEURISTIC, not only by
  // choosing the pair by hand.
  const ts = buildTimescale("2026-03-02", "2026-03-04", MAX_PX_PER_DAY);
  assert.equal(ts.lower.unit, "hour", "the ceiling does not reach the hour tier");

  /**
   * ⚠⚠ **The control, and it is the point of the test.** At the OLD ceiling both
   * fail — so these thresholds are really being measured, and a future change
   * that lowers the ceiling cannot pass this quietly.
   */
  const OLD = 60;
  assert.ok((OLD * wallClockHoursOfA4hTask) / 24 < EDGE * 3, "the old ceiling would have been fine — check the arithmetic");
  assert.notEqual(buildTimescale("2026-03-02", "2026-03-04", OLD).lower.unit, "hour", "the old ceiling reached hours");
});

// ---------------------------------------------------------------------------
// THE BOUNDARIES THE ZONES ARE MADE OF — sweep twenty, `render/`.
//
// ⚠⚠ **Every test above picks a point comfortably inside a zone**, which is the
// right way to say what a zone IS and says nothing about where it ENDS. The
// sweep duly left the ends alive: `px <= right + LINK_HANDLE` and
// `px <= bar.x + EDGE` both survived weakening to `<`.
// ⛔ These decide whether a drag resizes a bar or creates a dependency — the two
// most consequential things a mouse can do to a programme, one pixel apart.
// ---------------------------------------------------------------------------

test("⛔⛔ the link handle INCLUDES its far edge, and stops one pixel later", () => {
  const bar: BarBox = { x: 100, width: 200, y: 0, height: 20, role: "task" };
  const right = bar.x + bar.width;
  // ⚠ The boundary itself, which is the only point that separates `<=` from `<`.
  assert.equal(zoneAt(bar, right + LINK_HANDLE, 10, 0), "link", "the handle's last pixel is not grabbable");
  assert.equal(zoneAt(bar, right + LINK_HANDLE + 1, 10, 0), "none", "the handle extends past its own width");
});

test("⛔⛔ the start-resize grip INCLUDES its inner edge", () => {
  // ⚠ `bar.x + EDGE` is the last pixel of the grip. Weakened to `<`, that pixel
  // becomes a MOVE — so a drag a user aimed at the bar's start silently shifts
  // the whole task instead of resizing it, which changes a date they did not
  // mean to change.
  const bar: BarBox = { x: 100, width: 200, y: 0, height: 20, role: "task" };
  assert.equal(zoneAt(bar, bar.x + EDGE, 10, 0), "resize-start", "the grip's inner pixel does not resize");
  assert.equal(zoneAt(bar, bar.x + EDGE + 1, 10, 0), "move", "the grip reaches further in than EDGE");
});

test("⚠⚠ zoomIn multiplies and CLAMPS — it is a min, and a max would pin it to the ceiling", () => {
  // ⚠ Both halves. `Math.min` → `Math.max` is invisible at the ceiling, where
  // both return MAX_PX_PER_DAY; only a zoom with room left to travel can see it.
  assert.equal(zoomIn(1), ZOOM_STEP, "an ordinary zoom did not step by ZOOM_STEP");
  assert.equal(zoomIn(MAX_PX_PER_DAY), MAX_PX_PER_DAY, "zooming in past the ceiling was not clamped");
  assert.ok(zoomIn(MAX_PX_PER_DAY / 2) < MAX_PX_PER_DAY, "a zoom with room left was pinned to the ceiling");
});

/**
 * ⚠⚠ **EQUIVALENT, and recorded rather than retried.** `zoneAt`'s
 * `px > right + EDGE` can be weakened to `>=` and NOTHING changes, because the
 * two differ only at `px === right + EDGE` — and `EDGE` is 5 while
 * `LINK_HANDLE` is 9, so that point always falls inside `px > right && px <=
 * right + LINK_HANDLE` and returns `"link"` on the line above. The comparison is
 * unreachable at its own boundary.
 * ✅ Proved two ways: by case analysis over the three intervals (`px <= right`,
 * `right < px <= right + LINK_HANDLE`, `px > right + LINK_HANDLE`), and
 * empirically over 4,907 positions across seven bar widths — zero differences.
 * ⛔ It is NOT dead code and must not be "simplified": it is what makes a point
 * to the LEFT of the bar a miss, and it would become reachable the moment
 * `LINK_HANDLE` dropped below `EDGE`.
 */
test("⚠ the left-hand miss still works — the half of that guard which IS reachable", () => {
  const bar: BarBox = { x: 100, width: 200, y: 0, height: 20, role: "task" };
  assert.equal(zoneAt(bar, bar.x - EDGE - 1, 10, 0), "none", "a point left of the bar was not a miss");
  assert.equal(zoneAt(bar, bar.x - EDGE, 10, 0), "resize-start", "the grip does not reach EDGE to the left");
});

// ---------------------------------------------------------------------------
// SWEEP TWENTY-ONE — the rest of the zone boundaries, and zoomOut's clamp.
//
// ⚠⚠ Sweep twenty closed three of these and the full re-derivation found seven
// more in the same function. **Sweeping a file you have just tested finds the
// gaps your own tests left** — each of these is an edge the earlier round
// approached and did not land on.
// ---------------------------------------------------------------------------

const BAR: BarBox = { x: 100, width: 200, y: 10, height: 20, role: "task" };
const RIGHT = BAR.x + BAR.width;

test("⛔⛔ the bar's TOP and BOTTOM edges are inside it, not outside", () => {
  // `py < bar.y || py > bar.y + bar.height`. Weakening either end makes the
  // outermost pixel row of the bar unclickable — a target you can see and cannot
  // grab, which reads as the app ignoring you rather than as an off-by-one.
  assert.notEqual(zoneAt(BAR, 200, BAR.y, 0), "none", "the bar's top edge is not grabbable");
  assert.notEqual(zoneAt(BAR, 200, BAR.y + BAR.height, 0), "none", "the bar's bottom edge is not grabbable");
  // ⚠ And one pixel beyond each really is a miss, so the bound is not simply gone.
  assert.equal(zoneAt(BAR, 200, BAR.y - 1, 0), "none", "a point above the bar was a hit");
  assert.equal(zoneAt(BAR, 200, BAR.y + BAR.height + 1, 0), "none", "a point below the bar was a hit");
});

test("⛔⛔ the bar's right END resizes; the link handle starts one pixel LATER", () => {
  // `px > right` is what keeps the end pixel a RESIZE rather than a link. At
  // exactly `right`, weakening to `>=` hands the pixel to the link handle — so a
  // drag meant to shorten a task creates a dependency instead. Two entirely
  // different edits, one pixel apart.
  assert.equal(zoneAt(BAR, RIGHT, 20, 0), "resize-finish", "the bar's last pixel is not a resize");
  assert.equal(zoneAt(BAR, RIGHT + 1, 20, 0), "link", "the link handle does not start just past the end");
});

test("⛔⛔ the finish grip INCLUDES its inner edge", () => {
  // `px >= right - EDGE`. Weakened to `>`, the grip's innermost pixel becomes a
  // MOVE — the mirror of the start grip closed in sweep twenty.
  assert.equal(zoneAt(BAR, RIGHT - EDGE, 20, 0), "resize-finish", "the grip's inner pixel does not resize");
  assert.equal(zoneAt(BAR, RIGHT - EDGE - 1, 20, 0), "move", "the grip reaches further in than EDGE");
});

test("⛔⛔ a bar exactly three grips wide keeps full EDGE grips, and 1px narrower scales inner grips to 3px", () => {
  // At `bar.width >= EDGE * 3` (15px) the full 5px EDGE grip applies; 1px narrower (14px, matching 1d at default zoom)
  // scales inner grip to Math.floor(14 / 4) = 3px so edges remain resizable while the center stays movable.
  const narrow: BarBox = { x: 100, width: EDGE * 3, y: 10, height: 20, role: "task" };
  assert.equal(zoneAt(narrow, narrow.x, 20, 0), "resize-start", "a 3-grip bar lost its start handle");
  assert.equal(zoneAt(narrow, narrow.x + EDGE, 20, 0), "resize-start");
  assert.equal(zoneAt(narrow, narrow.x + narrow.width, 20, 0), "resize-finish", "a 3-grip bar lost its finish handle");

  const narrower: BarBox = { ...narrow, width: EDGE * 3 - 1 };
  assert.equal(zoneAt(narrower, narrower.x + 3, 20, 0), "resize-start");
  assert.equal(zoneAt(narrower, narrower.x + 4, 20, 0), "move");
  assert.equal(zoneAt(narrower, narrower.x + narrower.width - 3, 20, 0), "resize-finish");
  assert.equal(zoneAt(narrower, narrower.x + narrower.width - 4, 20, 0), "move");
});

test("⛔⛔ the progress handle's grab radius INCLUDES its edge", () => {
  // `Math.abs(px - handleX) <= EDGE`. Weakened to `<`, the outermost pixel of the
  // grab radius moves the bar instead of dragging progress — so a drag aimed at
  // the progress handle shifts the task's DATES.
  const handleX = BAR.x + BAR.width * 0.5; // 200
  assert.equal(zoneAt(BAR, handleX + EDGE, 20, 0.5), "progress", "the handle's outer pixel does not drag progress");
  assert.equal(zoneAt(BAR, handleX + EDGE + 1, 20, 0.5), "move", "the grab radius reaches further than EDGE");
});

test("⚠⚠ zoomOut divides and CLAMPS — it is a max, and a min would pin it to the floor", () => {
  // The mirror of zoomIn, and invisible at the floor where both agree.
  assert.equal(zoomOut(3), 3 / ZOOM_STEP, "an ordinary zoom out did not divide by ZOOM_STEP");
  assert.equal(zoomOut(MIN_PX_PER_DAY), MIN_PX_PER_DAY, "zooming out past the floor was not clamped");
  assert.ok(zoomOut(MIN_PX_PER_DAY * 4) > MIN_PX_PER_DAY, "a zoom with room left was pinned to the floor");
});
