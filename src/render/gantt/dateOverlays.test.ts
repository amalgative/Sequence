/**
 * The data-date line in the screen Gantt (2026-10-03): it sat UNDER §4.7's progress line, and
 * on a programme on plan the progress line runs exactly along the data date — so the data date read
 * as the blue progress line. These read back what was stroked, in order, from a recording context.
 *
 * ⚠ Asserted by ORDER and STYLE together. "The data date is red" alone passed with the line still
 * drawn first and painted over; "it is drawn last" alone would pass in the progress line's colour.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DATA_DATE_LINE,
  PROGRESS_LINE_WIDTH,
  drawDataDateMarker,
  drawDateOverlays,
  type OverlayContext,
} from "./dateOverlays";

interface Stroke {
  style: string;
  width: number;
  dash: number[];
  alpha: number;
  path: [number, number][];
}

function recorder() {
  const strokes: Stroke[] = [];
  const fills: { style: string; path: [number, number][] }[] = [];
  let path: [number, number][] = [];
  let dash: number[] = [];
  const c: OverlayContext = {
    strokeStyle: "#000",
    fillStyle: "#000",
    lineWidth: 1,
    globalAlpha: 1,
    setLineDash: (d) => void (dash = [...d]),
    beginPath: () => void (path = []),
    moveTo: (x, y) => void path.push([x, y]),
    lineTo: (x, y) => void path.push([x, y]),
    closePath: () => {},
    stroke: () => void strokes.push({ style: String(c.strokeStyle), width: c.lineWidth, dash: [...dash], alpha: c.globalAlpha, path: [...path] }),
    fill: () => void fills.push({ style: String(c.fillStyle), path: [...path] }),
  };
  return { c, strokes, fills };
}

const colors = { accent: "#00a2ff", danger: "#ff5c5c" };

test("the data date is drawn LAST — over the progress line — dashed, heavier, in the danger colour", () => {
  const { c, strokes } = recorder();
  // A programme ON PLAN: every progress point sits on the data date, the case that hid it.
  drawDateOverlays(c, { height: 300, todayX: 120, dataX: 200, progress: [[200, 30], [200, 60], [200, 90]], colors });
  assert.equal(strokes.length, 3, "today, the progress line and the data date");
  const [today, progress, dataDate] = strokes;

  // The control: the progress line is there, unchanged — accent, solid, its own weight, through the points.
  assert.equal(progress.style, colors.accent);
  assert.deepEqual(progress.dash, [], "the progress line is solid");
  assert.equal(progress.width, PROGRESS_LINE_WIDTH);
  assert.deepEqual(progress.path, [[200.5, 0], [200.5, 30], [200.5, 60], [200.5, 90], [200.5, 300]]);

  // The data date: after it, in its own style, on the same x.
  assert.equal(dataDate.style, colors.danger, "the data date must not share the progress line's colour");
  assert.ok(dataDate.dash.length > 0, "the data date is dashed");
  assert.deepEqual(dataDate.dash, [...DATA_DATE_LINE.dash]);
  assert.ok(dataDate.width > progress.width, `the data date (${dataDate.width}px) must be heavier than the progress line (${progress.width}px) it sits on`);
  assert.deepEqual(dataDate.path, [[200, 0], [200, 300]], "on the pixel boundary, so a 2px line is two whole pixels");
  assert.equal(dataDate.alpha, 1, "the data date is drawn at full strength");

  // Today first, faint, in the accent — orientation.
  assert.equal(today.style, colors.accent);
  assert.ok(today.alpha < 1);
  assert.deepEqual(today.dash, [], "today is not dashed like the data date");
});

test("no progress points: the data date is still drawn; no data date: neither it nor the progress line is", () => {
  const a = recorder();
  drawDateOverlays(a.c, { height: 100, todayX: null, dataX: 50, progress: [], colors });
  assert.deepEqual(a.strokes.map((s) => s.style), [colors.danger]);
  const b = recorder();
  drawDateOverlays(b.c, { height: 100, todayX: 10, dataX: null, progress: [[40, 20]], colors });
  assert.deepEqual(b.strokes.map((s) => s.style), [colors.accent], "only today");
});

test("the dash is cleared after the data date, so the next thing drawn is not dashed by accident", () => {
  const { c, strokes } = recorder();
  drawDateOverlays(c, { height: 100, todayX: null, dataX: 50, progress: [], colors });
  c.beginPath();
  c.stroke();
  assert.deepEqual(strokes.at(-1)!.dash, []);
  assert.equal(strokes.at(-1)!.width, 1);
});

test("the timescale marker: a danger-coloured triangle pointing down at the data date, at the band's foot", () => {
  const { c, fills } = recorder();
  drawDataDateMarker(c, 200, 40, colors.danger);
  assert.equal(fills.length, 1);
  assert.equal(fills[0].style, colors.danger);
  const ys = fills[0].path.map(([, y]) => y);
  const tip = fills[0].path.find(([, y]) => y === Math.max(...ys))!;
  assert.deepEqual(tip, [200, 40], "the tip sits on the data date's line at the foot of the band");
  assert.ok(Math.min(...ys) < 40, "it has height");
});
