/**
 * *Zoom to fit* and *Zoom to selection* — the fit's arithmetic (2026-10-06).
 *
 * `fitView` is the ONE fit: the toolbar buttons, the View menu, `Mod+0` / `Mod+Shift+0`, a
 * double-clicked summary bar and the look-ahead's fitted timescale all reach it. So the numbers are
 * pinned here — span to zoom, zoom to scroll, the clamps, a single milestone — and the selection's
 * rows are read by the one helper the grid, the timeline and the conductor share
 * (`store/rowSelection.ts`): a range, and bars picked one at a time.
 *
 * ⚠ Proved red by breaking the source, not by first-write green — see the report.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { fitView, programmeSpan, selectionPad, spanOfRows, timelineWindow, WINDOW_PAD, FIT_MARGIN_FRACTION, type DerivedLike } from "./viewport";
import { MAX_PX_PER_DAY, MIN_PX_PER_DAY } from "./hitTest";
import { fromDayIndex, toDayIndex } from "../../model/dates";
import { selectedRowIds } from "../../store/rowSelection";
import type { Selection } from "../../store/sheetStore";

const derived = (spans: Record<string, [number, number]>): DerivedLike => ({
  tasks: new Map(Object.entries(spans).map(([id, [s, f]]) => [id, { startDay: s, finishDay: f }])),
});
const D0 = toDayIndex("2026-03-02");

/* -- span → zoom and scroll ------------------------------------------------ */

test("fitView: the padded span fills the pane, and the padded START sits at the left edge", () => {
  // 10 days (D0+10..D0+19) with a day either side is 12 days; in 1200px that is 100px a day.
  const fit = fitView({ startDay: D0 + 10, finishDay: D0 + 19 }, { before: 1, after: 1 }, fromDayIndex(D0 + 5), 1200, 14);
  assert.equal(fit.pxPerDay, 100);
  // The padded start is D0+9, four days after the window's first day: 400px in.
  assert.equal(fit.scrollLeft, 400);
});

test("⚠⚠ the scroll is computed at the NEW zoom — the old zoom would put the span somewhere else", () => {
  const fit = fitView({ startDay: D0 + 10, finishDay: D0 + 19 }, { before: 1, after: 1 }, fromDayIndex(D0 + 5), 1200, 14);
  // The control: at the OLD 14px a day the same four days are 56px — the 615-instead-of-2145 defect.
  assert.notEqual(4 * 14, fit.scrollLeft);
  assert.equal(fit.scrollLeft, 4 * fit.pxPerDay);
});

test("⚠ the pad is ASYMMETRIC when asked — before moves the scroll, after only the zoom", () => {
  const from = fromDayIndex(D0);
  const fit = fitView({ startDay: D0 + 10, finishDay: D0 + 19 }, { before: 2, after: 8 }, from, 2000, 14);
  // 2 + 10 + 8 = 20 days in 2000px.
  assert.equal(fit.pxPerDay, 100);
  assert.equal(fit.scrollLeft, (10 - 2) * 100);
});

test("⚠⚠ clamped at the CEILING: a single milestone zooms in as far as the buttons go, and sits at the left", () => {
  const ms = { startDay: D0 + 10, finishDay: D0 + 10 };
  const fit = fitView(ms, selectionPad(ms), fromDayIndex(D0), 1200, 14);
  // One day plus a day either side is 3 days — 400px a day asked for, 240 allowed.
  assert.equal(fit.pxPerDay, MAX_PX_PER_DAY);
  assert.equal(fit.scrollLeft, 9 * MAX_PX_PER_DAY, "the padded start, a day before the milestone, is at the left edge");
});

test("⚠⚠ a ZERO-length span (finish before start) still fits — a finite zoom, never Infinity or NaN", () => {
  const zero = { startDay: D0 + 10, finishDay: D0 + 9 };
  const fit = fitView(zero, selectionPad(zero), fromDayIndex(D0), 1200, 14);
  assert.ok(Number.isFinite(fit.pxPerDay) && Number.isFinite(fit.scrollLeft));
  // The pad keeps a day either side, so there are two days to fit: 600 asked, the ceiling given.
  assert.equal(fit.pxPerDay, MAX_PX_PER_DAY);
});

test("⚠⚠ clamped at the FLOOR: a programme too long to fit starts at the left edge and runs on", () => {
  const fit = fitView({ startDay: D0, finishDay: D0 + 9999 }, { before: 3, after: 7 }, fromDayIndex(D0 - 3), 1000, 14);
  assert.equal(fit.pxPerDay, MIN_PX_PER_DAY);
  assert.equal(fit.scrollLeft, 0);
});

test("⚠ a pane of no width keeps the current zoom — nothing to fit into", () => {
  assert.equal(fitView({ startDay: D0, finishDay: D0 + 9 }, { before: 1, after: 1 }, fromDayIndex(D0), 0, 14).pxPerDay, 14);
});

/** ⚠ Pinned by the 0.6.5 mutation sweep: a label with NO room left is not fitted by zooming out to nothing. */
test("a label whose end leaves exactly NO room does not zoom the work out to the floor", () => {
  const span = { startDay: D0 + 10, finishDay: D0 + 19 };
  const plain = fitView(span, { before: 1, after: 1 }, fromDayIndex(D0 + 5), 1200, 14);
  // 1200 px of pane, a 12 px end margin and a label 1188 px wide: the room is exactly 0.
  const full = fitView(span, { before: 1, after: 1 }, fromDayIndex(D0 + 5), 1200, 14, [{ day: D0 + 15, px: 1188 }]);
  assert.equal(full.pxPerDay, plain.pxPerDay);
  assert.ok(plain.pxPerDay > MIN_PX_PER_DAY, "control: the fit is above the floor, so a fall to it would show");
});

/* -- the margins ------------------------------------------------------------ */

test("selectionPad: a twentieth of the span a side, rounded", () => {
  assert.equal(FIT_MARGIN_FRACTION, 0.05);
  assert.deepEqual(selectionPad({ startDay: 0, finishDay: 99 }), { before: 5, after: 5 });
  assert.deepEqual(selectionPad({ startDay: 0, finishDay: 39 }), { before: 2, after: 2 });
  // The span counts BOTH ends: day 0…28 is 29 days, 1.45 → 1 a side; 0…29 is 30 days, 1.5 → 2.
  assert.deepEqual(selectionPad({ startDay: 0, finishDay: 28 }), { before: 1, after: 1 });
  assert.deepEqual(selectionPad({ startDay: 0, finishDay: 29 }), { before: 2, after: 2 });
});

test("⚠⚠ selectionPad never drops below ONE day — a short task is not flush against the edges", () => {
  assert.deepEqual(selectionPad({ startDay: 0, finishDay: 2 }), { before: 1, after: 1 });
  assert.deepEqual(selectionPad({ startDay: 5, finishDay: 5 }), { before: 1, after: 1 });
});

test("⚠⚠ Zoom to fit IS the drawn window: the programme plus WINDOW_PAD starts at the window's first day and fills the pane", () => {
  const d = derived({ a: [D0 + 4, D0 + 9], b: [D0 + 20, D0 + 41], c: [D0 + 12, D0 + 13] });
  const win = timelineWindow(d)!;
  const fit = fitView(programmeSpan(d)!, WINDOW_PAD, win.from, 1000, 14);
  assert.equal(fit.scrollLeft, 0, "the fit starts at the window's first day");
  const windowDays = toDayIndex(win.to) - toDayIndex(win.from) + 1;
  assert.equal(fit.pxPerDay, 1000 / windowDays, "the fit spans exactly the window");
  assert.deepEqual(WINDOW_PAD, { before: 3, after: 7 });
});

test("programmeSpan: the earliest start and the latest finish of EVERY bar, whichever row holds them", () => {
  const d = derived({ mid: [D0 + 12, D0 + 13], late: [D0 + 20, D0 + 41], early: [D0 + 4, D0 + 9] });
  assert.deepEqual(programmeSpan(d), { startDay: D0 + 4, finishDay: D0 + 41 });
  // A bar that STARTS last but finishes before another — the finish is the max, not the last row's.
  assert.deepEqual(programmeSpan(derived({ long: [D0, D0 + 50], late: [D0 + 30, D0 + 31] })), { startDay: D0, finishDay: D0 + 50 });
  assert.equal(programmeSpan(derived({})), null);
  assert.equal(programmeSpan(null), null);
});

/* -- the selection's rows ---------------------------------------------------- */

const ORDER = ["a", "b", "c", "d", "e"];
const sel = (rowId: string | null, more: { anchorRowId?: string; rows?: string[] } = {}) =>
  ({ rowId, columnId: null, ...more }) as unknown as Selection;

test("the selection's rows: one row, or every row between the anchor and the active row — in either direction", () => {
  assert.deepEqual(selectedRowIds(sel("c"), ORDER), ["c"]);
  assert.deepEqual(selectedRowIds(sel("b", { anchorRowId: "d" }), ORDER), ["b", "c", "d"], "dragged UP");
  assert.deepEqual(selectedRowIds(sel("e", { anchorRowId: "b" }), ORDER), ["b", "c", "d", "e"], "dragged DOWN");
  assert.deepEqual(selectedRowIds(sel(null), ORDER), [], "nothing selected");
});

test("⚠⚠ a MULTI-ROW selection fits the outer span of all its rows, not just the active one", () => {
  const d = derived({ a: [D0, D0 + 2], b: [D0 + 10, D0 + 14], c: [D0 + 3, D0 + 30], d: [D0 + 16, D0 + 19], e: [D0 + 40, D0 + 41] });
  const ids = selectedRowIds(sel("b", { anchorRowId: "d" }), ORDER);
  const span = spanOfRows(d, ids)!;
  assert.deepEqual(span, { startDay: D0 + 3, finishDay: D0 + 30 }, "c's span inside the range is the outer bound");
  const fit = fitView(span, selectionPad(span), fromDayIndex(D0 - 3), 1000, 14);
  // 28 days, a day of pad either side (round(28 × 0.05) = 1): 30 days in 1000px.
  assert.equal(fit.pxPerDay, 1000 / 30);
  assert.equal(fit.scrollLeft, (D0 + 2 - (D0 - 3)) * fit.pxPerDay);
});

test("⚠⚠ bars PICKED one at a time (Ctrl/Cmd-click, a rubber band) fit their outer span, the gap between included", () => {
  const d = derived({ a: [D0, D0 + 2], b: [D0 + 10, D0 + 14], c: [D0 + 3, D0 + 30], d: [D0 + 16, D0 + 19], e: [D0 + 40, D0 + 41] });
  // a and e picked; b, c and d are not selected, and a's start to e's finish is the span.
  const ids = selectedRowIds(sel("e", { anchorRowId: "e", rows: ["a", "e"] }), ORDER);
  assert.deepEqual(ids, ["a", "e"]);
  assert.deepEqual(spanOfRows(d, ids), { startDay: D0, finishDay: D0 + 41 });
});
