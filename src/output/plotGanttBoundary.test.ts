/**
 * Boundary tests for Gantt curtain/highlight emphasis rects (`src/output/plotGantt.ts`).
 *
 * Guards the two strict inequalities migrated from the former `src/output/plot.ts`
 * survivor rows (`:1979` highlight `x2 > x1`, `:1983` curtain `x1 > timelineX`):
 * zero-width emphasis wash rects (`opacity: 0.68`, `w === 0`) must never be emitted.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createTemplate } from "./template";
import { demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import { plot } from "./plot";
import type { DrawOp } from "./draw";

function washRects(ops: readonly DrawOp[]) {
  return ops.filter(
    (o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect" && o.opacity === 0.68,
  );
}

test("highlight mode omits zero-width wash rect when window lies completely before timeline start", () => {
  const sheet = demoSheet();
  const result = scheduleSheet(sheet)!;
  const template = createTemplate("Curtain highlight boundary");
  // Window entirely before the earliest task/timeline day clamps x2 === x1.
  template.curtain = { from: "2020-01-01", to: "2020-01-02", mode: "highlight" };

  const out = plot({ template, sheet, result, dataDate: "2026-01-12" });
  assert.ok(out.pages.length >= 1);
  const washes = out.pages.flatMap((p) => washRects(p.ops));
  assert.ok(
    washes.every((r) => r.w > 0),
    `expected no zero-width highlight wash rects, got ${JSON.stringify(washes)}`,
  );
});

test("curtain mode omits zero-width left wash rect when window starts on or before timeline start", () => {
  const sheet = demoSheet();
  const result = scheduleSheet(sheet)!;
  const template = createTemplate("Curtain boundary");
  // Window starts before timeline start so x1 === timelineX.
  template.curtain = { from: "2020-01-01", to: "2030-12-31", mode: "curtain" };

  const out = plot({ template, sheet, result, dataDate: "2026-01-12" });
  assert.ok(out.pages.length >= 1);
  const washes = out.pages.flatMap((p) => washRects(p.ops));
  assert.ok(
    washes.every((r) => r.w > 0),
    `expected no zero-width curtain wash rects, got ${JSON.stringify(washes)}`,
  );
});
