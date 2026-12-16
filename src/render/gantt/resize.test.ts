import { test } from "node:test";
import assert from "node:assert/strict";
import { resizedDuration } from "./resize";

const req = (over: Partial<Parameters<typeof resizedDuration>[0]> = {}) =>
  resizedDuration({ cell: "1d", dxDays: 0, hoursPerDay: 8, edge: "finish", hourPrecision: false, ...over });

test("⚠⚠ a drag no longer destroys a sub-day duration", () => {
  /**
   * ⚠⚠ **What it used to do.** `Gantt.tsx` measured the row as
   * `finishDay - startDay + 1` — whole DAYS — so a `4h` task counted as 1 and
   * any drag that moved at all rewrote it `1d` or `2d`. Dragging is the first
   * thing anyone tries on a Gantt, and it silently threw away the sub-day
   * duration they had just typed.
   */
  // Half a day column to the right, at hour precision: 4h becomes 8h → a day.
  assert.equal(req({ cell: "4h", dxDays: 0.5, hourPrecision: true }), "1d");
  // A quarter column: 4h + 2h = 6h, which is not a whole day, so it stays hours.
  assert.equal(req({ cell: "4h", dxDays: 0.25, hourPrecision: true }), "6h");
  // Dragging the START edge left LENGTHENS the task by the same amount.
  assert.equal(req({ cell: "4h", dxDays: -0.25, edge: "start", hourPrecision: true }), "6h");
  // …and dragging it right shortens it.
  assert.equal(req({ cell: "4h", dxDays: 0.25, edge: "start", hourPrecision: true }), "2h");
});

test("⚠ a sub-day drag used to round to nothing, and now registers", () => {
  // A quarter of a day column is 0 whole days — the old code returned early and
  // the gesture did nothing at all, which reads as a broken handle.
  assert.equal(req({ cell: "1d", dxDays: 0.25, hourPrecision: false }), null, "day-grained still ignores it");
  assert.equal(req({ cell: "1d", dxDays: 0.25, hourPrecision: true }), "10h", "hour precision now hears it");
});

test("⚠ null when the drag means nothing — never a write of the same value", () => {
  /**
   * Writing the cell to what it already holds would put an entry on the undo
   * stack for a gesture that changed nothing (§2.2: a drag is ONE gesture).
   */
  assert.equal(req({ cell: "5d", dxDays: 0.1, hourPrecision: false }), null);
  assert.equal(req({ cell: "5d", dxDays: 0.01, hourPrecision: true }), null);
});

test("⚠⚠ an ELAPSED duration stays elapsed", () => {
  /**
   * `3ed` is a cure or a lead time — deliberately off every calendar (§4.2).
   * Turning it into working days because somebody nudged its edge would move
   * the task onto the calendar it was specifically kept away from, and nothing
   * on screen would say so.
   */
  assert.equal(req({ cell: "3ed", dxDays: 1 }), "4ed");
  // ⚠ Dragging the START edge LEFT extends the bar leftwards, so it lengthens;
  // dragging it right is what shortens the task.
  assert.equal(req({ cell: "3ed", dxDays: -1, edge: "start" }), "4ed");
  assert.equal(req({ cell: "3ed", dxDays: 1, edge: "start" }), "2ed");
});

test("⚠ a task never shrinks into a milestone", () => {
  // A zero-day row is a MILESTONE (§4.2) — a different kind of thing, and not
  // something a resize should be able to turn a task into by accident.
  assert.equal(req({ cell: "1d", dxDays: -5, hourPrecision: false }), "1d");
  assert.equal(req({ cell: "2h", dxDays: -5, hourPrecision: true }), "1h");
});

test("⚠ the working day's length is the calendar's, not eight", () => {
  // §4.2: `40h` is four days on a ten-hour calendar. A drag has to agree.
  assert.equal(req({ cell: "1d", dxDays: 1, hoursPerDay: 10, hourPrecision: true }), "2d");
  assert.equal(req({ cell: "1d", dxDays: 0.5, hoursPerDay: 10, hourPrecision: true }), "15h");
});

test("unset, null, or blank duration cells treat the starting duration as 1d and resize cleanly", () => {
  assert.equal(req({ cell: undefined, dxDays: 3 }), "4d");
  assert.equal(req({ cell: null, dxDays: 1 }), "2d");
  assert.equal(req({ cell: "", dxDays: 2 }), "3d");
  assert.equal(req({ cell: "   ", dxDays: 1, edge: "start" }), "1d");
  assert.equal(req({ cell: "", dxDays: -1, edge: "start" }), "2d");
  assert.equal(req({ cell: "1d", dxDays: 3 }), "4d");
});
