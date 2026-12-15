/**
 * §4.2's SPLIT task on the PAGE — the printed / plotted Gantt draws a paused task as its pieces,
 * joined by a thin solid line through each pause, as the screen Gantt does (2026-10-19).
 *
 * ⚠⚠ **Until then the plotter never read `TaskResult.segments`**, so every PDF, SVG, PNG and Gantt
 * image showed a split task's work running straight through its pause. Everything here is asserted
 * on the op list, which is what every backend draws from.
 *
 * ⚠ Each case has a CONTROL that would read the same if the rule were missing:
 *  - the pieces are matched to the ENGINE'S segments by x, not counted — "two rects" passes on a bar
 *    split anywhere;
 *  - the same sheet with the segments taken off the result draws ONE whole bar and no joint, and
 *    every op outside the split bar's body is byte-for-byte what that whole-bar plot draws.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { plot } from "./plot";
import { createTemplate } from "./template";
import { demoSheet } from "../model/factory";
import { findSystemColumn, type Sheet } from "../model";
import { scheduleSheet } from "../engine/bridge";
import type { ScheduleResult } from "../engine/schedule/types";
import type { DrawOp } from "./draw";
import { imageTemplate, rangedResult } from "./ganttImage";
import { fromDayIndex } from "../model/dates";

/** The worked example with Excavate (5d) paused: two days' work, a two-day pause, the rest. */
function splitSheet(): { sheet: Sheet; id: string } {
  const s = demoSheet() as Sheet;
  const name = s.columns[0].id;
  const col = findSystemColumn(s.columns, "splits")!.id;
  const row = s.rows.find((r) => r.cells[name] === "Excavate")!;
  return {
    sheet: { ...s, rows: s.rows.map((r) => (r === row ? { ...r, cells: { ...r.cells, [col]: "2d after 2d" } } : r)) as Sheet["rows"] },
    id: String(row.id),
  };
}

/** The same result with this task's segments taken off — what the plotter drew before it read them. */
function withoutSegments(result: ScheduleResult, id: string): ScheduleResult {
  const tasks = new Map(result.tasks);
  const t = { ...tasks.get(id)! };
  delete t.segments;
  tasks.set(id, t);
  return { ...result, tasks };
}

const { sheet, id } = splitSheet();
const result = scheduleSheet(sheet)!;
const task = result.tasks.get(id)!;
const template = createTemplate("Split");
const dataDate = "2026-01-12";

const draw = (r: ScheduleResult, t = template) => plot({ template: t, sheet, result: r, dataDate });
const opsOf = (out: ReturnType<typeof plot>): DrawOp[] => out.pages[0]!.ops;
const near = (a: number, b: number, why: string) => assert.ok(Math.abs(a - b) < 0.01, `${why} — expected ≈${b}, got ${a}`);

/** Page geometry for the split task: each piece's expected x span, and the bar's centre line. */
function geometry(out: ReturnType<typeof plot>) {
  const a = out.anchors[0]!;
  const x = (day: number) => a.xOfDay(day as never)!;
  const pieces = task.segments!.map((s) => ({ x0: x(s.startDay), x1: x(s.finishDay + 1) }));
  return { pieces, start: x(task.startDay), end: x(task.finishDay + 1), mid: a.rowAt(id)!.y };
}

/** The bar's own fill rects: the colour the WHOLE bar is drawn in, at the bar's height. */
function barRects(ops: DrawOp[], fill: string, mid: number, from: number, to: number) {
  return ops.filter(
    (o): o is Extract<DrawOp, { op: "rect" }> =>
      o.op === "rect" && o.fill === fill && Math.abs(o.y + o.h / 2 - mid) < 0.01 && o.x >= from - 0.01 && o.x + o.w <= to + 0.01,
  );
}

const joints = (ops: DrawOp[], mid: number) =>
  ops.filter((o): o is Extract<DrawOp, { op: "line" }> => o.op === "line" && Math.abs(o.y1 - mid) < 0.01 && Math.abs(o.y2 - mid) < 0.01);

/** The whole bar on the whole-bar plot, so its fill colour can be looked for on the split one. */
function wholeBar() {
  const out = draw(withoutSegments(result, id));
  const g = geometry(out);
  const whole = opsOf(out).find(
    (o): o is Extract<DrawOp, { op: "rect" }> =>
      o.op === "rect" && !!o.fill && Math.abs(o.x - g.start) < 0.01 && Math.abs(o.x + o.w - g.end) < 0.01 && Math.abs(o.y + o.h / 2 - g.mid) < 0.01,
  );
  assert.ok(whole, "the whole-bar plot draws Excavate as one rect from its start to its finish");
  return { out, g, whole };
}

test("the fixture really is split: two segments with a pause between", () => {
  assert.equal(task.segments?.length, 2, "Excavate has two pieces of work");
  assert.ok(task.segments![1]!.startDay > task.segments![0]!.finishDay + 1, "and a gap of at least a day between them");
});

test("a split task prints as its PIECES, each where the engine put it — not one whole bar", () => {
  const { whole } = wholeBar();
  const out = draw(result);
  const g = geometry(out);
  const rects = barRects(opsOf(out), whole.fill!, g.mid, g.start, g.end).sort((p, q) => p.x - q.x);
  assert.equal(rects.length, g.pieces.length, `one fill rect per piece (${rects.map((r) => `${r.x}+${r.w}`).join(", ")})`);
  rects.forEach((r, i) => {
    near(r.x, g.pieces[i]!.x0, `piece ${i + 1} starts where its segment starts`);
    near(r.x + r.w, g.pieces[i]!.x1, `piece ${i + 1} ends where its segment ends`);
  });
  // ⚠ Nothing of the bar's fill is drawn in the pause.
  const [p1, p2] = g.pieces;
  assert.deepEqual(
    barRects(opsOf(out), whole.fill!, g.mid, p1!.x1 + 0.5, p2!.x0 - 0.5),
    [],
    "no bar fill inside the pause",
  );
});

test("the pause is joined by ONE thin SOLID line through the bar's middle, from piece to piece", () => {
  const out = draw(result);
  const g = geometry(out);
  const js = joints(opsOf(out), g.mid).filter((l) => l.x1 >= g.start - 0.01 && l.x2 <= g.end + 0.01);
  assert.equal(js.length, 1, "one joining line for one pause");
  const j = js[0]!;
  near(j.x1, g.pieces[0]!.x1, "it starts where the first piece ends");
  near(j.x2, g.pieces[1]!.x0, "and ends where the second begins");
  assert.equal(j.dash, undefined, "solid — dash means a hidden dependency end on the Gantt");
  assert.ok((j.strokeWidth ?? 1) > 0 && (j.strokeWidth ?? 1) < g.pieces[0]!.x1 - g.pieces[0]!.x0, "thin");
  // Pinned by the 0.6.5 mutation sweep: a tenth of the bar's height — and never under one unit, a
  // hairline below that vanishes in print. This bar is tall enough for the tenth to be the answer.
  const barH = wholeBar().whole.h;
  assert.ok(barH * 0.1 > 1, `control: a tenth of this bar (${barH}) is over the floor`);
  near(j.strokeWidth ?? 0, Math.max(1, barH * 0.1), "the joint is a tenth of the bar's height");
});

test("control: with the segments taken off, the same task prints as ONE whole bar and no joint", () => {
  const { out, g, whole } = wholeBar();
  assert.equal(barRects(opsOf(out), whole.fill!, g.mid, g.start, g.end).length, 1);
  assert.deepEqual(joints(opsOf(out), g.mid).filter((l) => l.x1 >= g.start - 0.01 && l.x2 <= g.end + 0.01), []);
});

test("⚠ every op OUTSIDE the split bar's body is byte-for-byte what the whole-bar plot draws", () => {
  const { out: plain, g, whole } = wholeBar();
  const split = draw(result);
  // The bar's body: anything but text inside its box (x within the task's span, y within the bar). Labels are drawn from the whole bar's box on
  // both, so they stay in the comparison.
  const inBar = (o: DrawOp) => {
    if (o.op === "text") return false;
    const xs: number[] =
      o.op === "rect" || o.op === "image" ? [o.x, o.x + o.w]
      : o.op === "line" ? [o.x1, o.x2]
      : o.op === "circle" ? [o.cx]
      : o.points.map((p) => p[0]);
    const ys: number[] =
      o.op === "rect" || o.op === "image" ? [o.y + o.h / 2]
      : o.op === "line" ? [o.y1, o.y2]
      : o.op === "circle" ? [o.cy]
      : o.points.map((p) => p[1]);
    return xs.every((x) => x >= g.start - 0.01 && x <= g.end + 0.01) && ys.every((y) => Math.abs(y - g.mid) <= whole.h / 2 + 0.01);
  };
  const rest = (ops: DrawOp[]) => JSON.stringify(ops.filter((o) => !inBar(o)));
  assert.equal(rest(opsOf(split)), rest(opsOf(plain)));
  // ⚠ And the comparison is not vacuous: the two plots DO differ, inside the bar.
  assert.notEqual(JSON.stringify(opsOf(split)), JSON.stringify(opsOf(plain)));
});

test("the Gantt IMAGE export draws the pieces and the joint too — it goes through the plotter", () => {
  const from = fromDayIndex(task.startDay - 2 as never);
  const to = fromDayIndex(task.finishDay + 2 as never);
  const t = imageTemplate(createTemplate("Image"), {
    widthPx: 1200,
    days: task.finishDay - task.startDay + 5,
    includeGrid: true,
    splitRatio: 0.3,
    titleBlock: false,
    title: "",
    subtitle: "",
  });
  const out = plot({ template: t, sheet, result: rangedResult(result, from, to), dataDate });
  const a = out.anchors[0]!;
  const mid = a.rowAt(id)!.y;
  const end1 = a.xOfDay((task.segments![0]!.finishDay + 1) as never)!;
  const start2 = a.xOfDay(task.segments![1]!.startDay as never)!;
  const js = joints(out.pages[0]!.ops, mid).filter((l) => Math.abs(l.x1 - end1) < 0.01 && Math.abs(l.x2 - start2) < 0.01);
  assert.equal(js.length, 1, "the image's split bar is joined across its pause");
});
