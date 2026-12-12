/**
 * A fit keeps the fitted rows' right-hand LABELS on screen (2026-10-07): after *Zoom to
 * selection*, or double-clicking a summary, the summary's name hung off its bar's end and was cut
 * by the pane's edge — the fit was to the span alone.
 *
 * `labelReaches` (`./labelEdges.ts`) says where each label ends at any zoom, read off the one
 * placement rule; `fitView` (`./viewport.ts`) takes them and zooms out just far enough.
 *
 * ⚠ Every fit here is checked against the DRAWN label end — `labelRightEdges` at the fitted zoom,
 * the same pass that sizes the timeline — never against the reach the fit itself used, which would
 * only prove the fit agrees with itself.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { fitView, LABEL_END_MARGIN_PX, selectionPad } from "./viewport";
import { labelledBars, labelReaches, labelRightEdges, type LabelledBar } from "./labelEdges";
import { createScheduleSheet } from "../../model/factory";
import { BarLabelsSchema } from "../../model/view";
import { buildTimescale } from "./timescale";
import { MIN_PX_PER_DAY } from "./hitTest";
import { fromDayIndex, toDayIndex } from "../../model/dates";
import type { BarLabelTexts } from "./barLabels";

const D0 = toDayIndex("2026-03-02");
const FROM = fromDayIndex(D0 - 3);
const measure = (t: string) => t.length * 7;
const bar = (rowId: string, s: number, f: number, texts: Partial<BarLabelTexts>, at?: [number, number]): LabelledBar => ({
  rowId,
  startDay: s,
  finishDay: f,
  ...(at ? { startAt: { day: s, minute: at[0] }, finishAt: { day: f, minute: at[1] } } : {}),
  texts: { left: "", right: "", inside: "", above: "", ...texts },
});

const SUMMARY = bar("sum", D0 + 10, D0 + 19, { right: "Substructure complete" });
const BARS: LabelledBar[] = [
  SUMMARY,
  bar("ms", D0 + 5, D0 + 5, { above: "Kick-off meeting" }),
  bar("hours", D0 + 2, D0 + 2, { right: "Pour" }, [480, 719]),
  bar("bounded", D0 + 1, D0 + 3, { left: "Left label", inside: "Inside label" }),
];

/** The drawn right-hand end of `rowId`'s labels on screen, at a fit — `labelRightEdges`, less the scroll. */
function drawnEnd(rowId: string, fit: { pxPerDay: number; scrollLeft: number }): number {
  const ts = buildTimescale(FROM, fromDayIndex(D0 + 60), fit.pxPerDay);
  return Math.max(...labelRightEdges(BARS.filter((b) => b.rowId === rowId), ts, measure)) - fit.scrollLeft;
}

test("labelReaches: each reach IS the drawn label end, at every zoom — right, above, a sub-day bar", () => {
  const reach = labelReaches(BARS, null, measure);
  // The bounded slots (left, inside) are clipped to their room and never reach past the programme.
  assert.equal(reach.length, 3);
  for (const z of [MIN_PX_PER_DAY, 3.7, 14, 60, 240]) {
    const ts = buildTimescale(FROM, fromDayIndex(D0 + 60), z);
    const drawn = labelRightEdges(BARS, ts, measure);
    assert.equal(drawn.length, reach.length);
    reach.forEach((r, i) => {
      // ⚠ The one inexact case, stated: a sub-day bar narrower than a pixel is DRAWN a pixel wide
      // (`barRect`), so at the bottom of the zoom its label sits up to 1px further right than the
      // line says — inside the 12px margin the fit keeps. Everywhere else, exact.
      const tolerance = i === 2 && z * (240 / 1440) < 1 ? 1 : 1e-6;
      const got = (r.day - ts.from) * z + r.px;
      assert.ok(Math.abs(got - drawn[i]!) < tolerance, `label ${i} at ${z} px/day: ${got} vs ${drawn[i]}`);
    });
  }
});

test("labelReaches: only the rows asked for — a fit to one summary is not shrunk by another row's label", () => {
  assert.equal(labelReaches(BARS, new Set(["sum"]), measure).length, 1);
  assert.equal(labelReaches(BARS, new Set(["bounded"]), measure).length, 0);
});

test("labelledBars carries each bar's ROW — the Gantt's own pass, filtered by the rows a fit asks for", () => {
  const sheet = createScheduleSheet("Labels");
  const name = sheet.columns[0]!.id;
  const rows = [{ row: { id: "row_one" } }, { row: { id: "row_two" } }];
  const derived = { tasks: new Map([["row_one", { startDay: D0, finishDay: D0 + 4 }], ["row_two", { startDay: D0 + 2, finishDay: D0 + 9 }]]) };
  const bars = labelledBars({
    sheet,
    rows,
    derived,
    slots: BarLabelsSchema.parse({}),
    read: (rowId, columnId) => (columnId === name ? (rowId === "row_one" ? "One" : "Second row") : null),
    ruleLabelOf: () => undefined,
  });
  assert.deepEqual(bars.map((b) => b.rowId), ["row_one", "row_two"]);
  const two = labelReaches(bars, new Set(["row_two"]), measure);
  assert.equal(two.length, 1);
  // "Second row" (70px) off the end of row_two's bar, 6px clear of it: the end of day D0+9.
  assert.deepEqual(two[0], { day: D0 + 10, px: 6 + 70 });
});

test("⚠⚠ the fit keeps a summary's right-hand label on screen — and zooms out no further than it must", () => {
  const span = { startDay: SUMMARY.startDay, finishDay: SUMMARY.finishDay };
  const pad = selectionPad(span);
  const V = 1000;
  // Control: the span-only fit — what the toolbar did — runs the label off the pane.
  const spanOnly = fitView(span, pad, FROM, V, 14);
  assert.ok(drawnEnd("sum", spanOnly) > V, `the span-only fit cuts the label (${drawnEnd("sum", spanOnly).toFixed(1)} > ${V})`);
  const fit = fitView(span, pad, FROM, V, 14, labelReaches(BARS, new Set(["sum"]), measure));
  const end = drawnEnd("sum", fit);
  assert.ok(end <= V - LABEL_END_MARGIN_PX + 1e-6, `the label ends inside the pane, with its margin (${end.toFixed(2)})`);
  assert.ok(end >= V - LABEL_END_MARGIN_PX - 1e-6, `and exactly at it: the largest zoom that fits (${end.toFixed(2)})`);
  // The LEFT edge rule is unchanged: the padded start against the left, at the new zoom.
  assert.equal(fit.scrollLeft, (span.startDay - pad.before - toDayIndex(FROM)) * fit.pxPerDay);
});

test("a label that already fits changes nothing — the span decides, as before", () => {
  const span = { startDay: SUMMARY.startDay, finishDay: SUMMARY.finishDay };
  const wide = 4000;
  const plain = fitView(span, selectionPad(span), FROM, wide, 14);
  assert.deepEqual(fitView(span, selectionPad(span), FROM, wide, 14, labelReaches(BARS, new Set(["sum"]), measure)), plain);
});

test("⚠ a label wider than the pane at ANY zoom is left to run off — the work is not zoomed out to nothing for it", () => {
  const long = bar("long", D0 + 10, D0 + 19, { right: "x".repeat(200) });
  const span = { startDay: long.startDay, finishDay: long.finishDay };
  const plain = fitView(span, selectionPad(span), FROM, 1000, 14);
  assert.deepEqual(fitView(span, selectionPad(span), FROM, 1000, 14, labelReaches([long], null, measure)), plain);
});

test("⚠ never below the zoom floor, however long the label's rows run", () => {
  const huge = bar("huge", D0, D0 + 9000, { right: "Handover" });
  const span = { startDay: huge.startDay, finishDay: huge.finishDay };
  const fit = fitView(span, selectionPad(span), FROM, 1000, 14, labelReaches([huge], null, measure));
  assert.equal(fit.pxPerDay, MIN_PX_PER_DAY);
});
