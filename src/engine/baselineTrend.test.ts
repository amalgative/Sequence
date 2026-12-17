import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../model/factory";
import { scheduleSheet } from "./bridge";
import { computeBaselineTrend } from "./baselineTrend";
import { BaselineSchema } from "../model/baseline";

test("computeBaselineTrend returns empty list when no baselines exist", () => {
  const sheet = demoSheet();
  const derived = scheduleSheet(sheet);
  assert.deepEqual(computeBaselineTrend(sheet, derived), []);
});

test("computeBaselineTrend orders baselines chronologically and computes finish drift, slips, criticals, and avg float", () => {
  const sheet = demoSheet();
  const derived0 = scheduleSheet(sheet);
  assert.ok(derived0);
  const firstLeaf = sheet.rows.find((r) => !sheet.rows.some((c) => c.parentId === r.id))!;
  const task0 = derived0.tasks.get(firstLeaf.id)!;

  sheet.baselines = [
    BaselineSchema.parse({
      id: "bl_rev2",
      name: "Rev 2",
      takenAt: "2026-04-02T10:00:00Z",
      rows: {
        [String(firstLeaf.id)]: { start: task0.start, finish: "2026-03-01", durationDays: 5, cost: null },
      },
    }),
    BaselineSchema.parse({
      id: "bl_orig",
      name: "Contract",
      takenAt: "2026-03-01T10:00:00Z",
      rows: {
        [String(firstLeaf.id)]: { start: task0.start, finish: "2026-02-25", durationDays: 5, cost: null },
      },
    }),
  ];

  const trend = computeBaselineTrend(sheet, derived0);
  assert.equal(trend.length, 3);
  assert.equal(trend[0]?.label, "Contract");
  assert.equal(trend[0]?.finishDriftDays, 0);
  assert.equal(trend[1]?.label, "Rev 2");
  assert.equal(trend[1]?.finishDriftDays, 4);
  assert.equal(trend[1]?.slippedRows, 1);
  assert.equal(trend[2]?.isCurrent, true);
  assert.ok(typeof trend[2]?.criticalCount === "number");
  assert.ok(typeof trend[2]?.avgFloatDays === "number");
});
