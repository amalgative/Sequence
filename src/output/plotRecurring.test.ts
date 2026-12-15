/**
 * A RECURRING task on the PAGE (0.6.5) — the printed / plotted Gantt draws it as the screen does: a
 * hairline across the task's span and a mark on each occurrence, a diamond for a milestone one
 * (`model/recurringMarks.ts`, the rule the screen draws with).
 *
 * ⚠⚠ **Until then the plotter drew the ordinary summary spine**, so every PDF, SVG, PNG and Gantt
 * image printed a weekly meeting as one long activity. Everything here is asserted on the op list,
 * which is what every backend draws from.
 *
 * ⚠ Each case has a CONTROL that would read the same if the rule were missing:
 *  - the marks are matched to the ENGINE'S dates for each occurrence by x, not counted;
 *  - the same sheet with the pattern taken off (Stop repeating) draws the summary spine with its end
 *    caps and no marks, and every op on every OTHER row is byte-for-byte the same in both plots.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { plot } from "./plot";
import { createTemplate } from "./template";
import { demoSheet } from "../model/factory";
import type { Sheet } from "../model";
import { planCreateRecurring, planStopRecurrence, RecurrencePatternSchema } from "../model/recurrence";
import { RECURRING_LINE } from "../model/recurringMarks";
import { scheduleSheet } from "../engine/bridge";
import type { DrawOp } from "./draw";

function seriesSheet(duration: string): { sheet: Sheet; summary: string; occurrences: string[] } {
  const base = demoSheet() as Sheet;
  const made = planCreateRecurring(base, {
    name: "Site meeting",
    pattern: RecurrencePatternSchema.parse({ every: "week", weekdays: [2], start: "2026-01-05", count: 4, duration }),
  });
  assert.ok(!("error" in made));
  return { sheet: made.sheet, summary: String(made.summaryId), occurrences: made.occurrences.map((o) => String(o.rowId)) };
}

const template = createTemplate("Recurring");
const dataDate = "2026-01-05";
const draw = (sheet: Sheet) => plot({ template, sheet, result: scheduleSheet(sheet)!, dataDate });
const opsOf = (out: ReturnType<typeof plot>): DrawOp[] => out.pages[0]!.ops;
const near = (a: number, b: number, why: string) => assert.ok(Math.abs(a - b) < 0.01, `${why} — expected ≈${b}, got ${a}`);

type RectOp = Extract<DrawOp, { op: "rect" }>;
type PolyOp = Extract<DrawOp, { op: "polygon" }>;

/** The ops drawn inside one row's band — the band is the bar box's centre ± half a row. */
function inRow(out: ReturnType<typeof plot>, rowId: string) {
  const a = out.anchors[0]!;
  const mid = a.rowAt(rowId)!.y;
  const half = 6;
  const yOf = (o: DrawOp): number[] =>
    o.op === "rect" ? [o.y, o.y + o.h] : o.op === "polygon" ? o.points.map((p) => p[1]) : [];
  const within = (o: DrawOp) => {
    const ys = yOf(o);
    return ys.length > 0 && ys.every((y) => Math.abs(y - mid) <= half * 2);
  };
  return { mid, ops: opsOf(out).filter(within), a };
}

test("⛔ the page draws a recurring task as a hairline with one mark per occurrence, each where the engine put it", () => {
  const { sheet, summary, occurrences } = seriesSheet("1d");
  const result = scheduleSheet(sheet)!;
  const out = draw(sheet);
  const { mid, a } = inRow(out, summary);
  const x = (day: number) => a.xOfDay(day as never)!;
  const s = result.tasks.get(summary)!;
  const ops = opsOf(out);

  // The hairline: one thin rect from the task's start to its finish, centred on the line.
  const hair = ops.filter(
    (o): o is RectOp => o.op === "rect" && !!o.fill && Math.abs(o.x - x(s.startDay)) < 0.01 && Math.abs(o.x + o.w - x(s.finishDay + 1)) < 0.01 && Math.abs(o.y + o.h / 2 - mid) < 0.01,
  );
  assert.equal(hair.length, 1, "one line across the task's span");
  const fill = hair[0]!.fill!;

  // One mark per occurrence, from its start to the end of its finish day, centred on the line.
  const marks = ops
    .filter((o): o is RectOp => o.op === "rect" && o.fill === fill && o !== hair[0] && Math.abs(o.y + o.h / 2 - mid) < 0.01)
    .sort((p, q) => p.x - q.x);
  assert.equal(marks.length, occurrences.length, `a mark per occurrence (${marks.map((m) => `${m.x}+${m.w}`).join(", ")})`);
  occurrences.forEach((id, i) => {
    const t = result.tasks.get(id)!;
    near(marks[i]!.x, x(t.startDay), `occurrence ${i + 1} starts on its day`);
    near(marks[i]!.x + marks[i]!.w, x(t.finishDay + 1), `occurrence ${i + 1} ends with its day`);
  });
  // ⚠ The marks stand proud of the hairline — the screen's 8px on a 1px line, in proportion.
  near(marks[0]!.h / hair[0]!.h, RECURRING_LINE.mark / RECURRING_LINE.hairline, "a mark is eight hairlines tall");
  // Nothing between two occurrences but the hairline.
  const gapFrom = marks[0]!.x + marks[0]!.w;
  const gapTo = marks[1]!.x;
  assert.deepEqual(
    ops.filter((o): o is RectOp => o.op === "rect" && o.fill === fill && o !== hair[0] && o.x >= gapFrom + 0.01 && o.x + o.w <= gapTo - 0.01 && Math.abs(o.y + o.h / 2 - mid) < 2),
    [],
    "no summary spine between the meetings",
  );
});

test("⛔ the summary spine and its end caps are NOT drawn for a recurring task — and are, once it stops repeating", () => {
  const { sheet, summary } = seriesSheet("1d");
  const result = scheduleSheet(sheet)!;
  const s = result.tasks.get(summary)!;
  const caps = (out: ReturnType<typeof plot>) => {
    const { a, ops } = inRow(out, summary);
    const x0 = a.xOfDay(s.startDay as never)!;
    const x1 = a.xOfDay((s.finishDay + 1) as never)!;
    // The spine's two end caps are triangles anchored on the span's ends.
    return ops.filter((o): o is PolyOp => o.op === "polygon" && o.points.length === 3 && o.points.some((p) => Math.abs(p[0] - x0) < 0.01 || Math.abs(p[0] - x1) < 0.01));
  };
  assert.equal(caps(draw(sheet)).length, 0, "no end caps on the recurring task's line");
  assert.equal(caps(draw(planStopRecurrence(sheet, summary))).length, 2, "the control: an ordinary summary has both caps");
});

test("⛔ a milestone occurrence prints as a diamond on its day, not a block", () => {
  const { sheet, summary, occurrences } = seriesSheet("0d");
  const result = scheduleSheet(sheet)!;
  const out = draw(sheet);
  const { mid, a, ops } = inRow(out, summary);
  const pxPerDay = a.xOfDay((result.tasks.get(occurrences[0]!)!.startDay + 1) as never)! - a.xOfDay(result.tasks.get(occurrences[0]!)!.startDay as never)!;
  const diamonds = ops.filter((o): o is PolyOp => o.op === "polygon" && o.points.length === 4).sort((p, q) => p.points[0]![0] - q.points[0]![0]);
  assert.equal(diamonds.length, occurrences.length, "a diamond per occurrence");
  occurrences.forEach((id, i) => {
    const t = result.tasks.get(id)!;
    const cx = a.xOfDay(t.startDay as never)! + pxPerDay / 2;
    const d = diamonds[i]!;
    near(d.points[0]![0], cx, `diamond ${i + 1} sits on the middle of its day`);
    near(d.points[0]![1], mid - (d.points[1]![0] - cx), `diamond ${i + 1} is centred on the line`);
    near(d.points[1]![1], mid, "its side points sit on the line");
  });
});

test("⛔ every other row prints byte-for-byte as it did — only the recurring task's line changed", () => {
  const { sheet, summary, occurrences } = seriesSheet("1d");
  const out = draw(sheet);
  const control = draw(planStopRecurrence(sheet, summary));
  // The task's own row band: half a row either side of its line (a row is the step to the next one).
  const band = (o: ReturnType<typeof plot>) => {
    const { mid, a } = inRow(o, summary);
    const pitch = a.rowAt(occurrences[0]!)!.y - mid;
    assert.ok(pitch > 0, "the first occurrence is drawn on the row below");
    return (op: DrawOp) => {
      const ys = op.op === "rect" ? [op.y, op.y + op.h] : op.op === "polygon" ? op.points.map((p) => p[1]) : op.op === "text" ? [op.y] : null;
      return ys !== null && ys.every((y) => Math.abs(y - mid) < pitch / 2);
    };
  };
  const outside = (o: ReturnType<typeof plot>) => {
    const inBand = band(o);
    return opsOf(o).filter((op) => !inBand(op)).map((op) => JSON.stringify(op));
  };
  assert.deepEqual(outside(out), outside(control));
  assert.notDeepEqual(opsOf(out).map((op) => JSON.stringify(op)), opsOf(control).map((op) => JSON.stringify(op)), "and the line itself did change");
});
