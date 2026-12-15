import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../../model/factory";
import { findSystemColumn } from "../../model/column";
import { scheduleSheet } from "../../engine/bridge";
import { planProgressDrag } from "./progressDrag";

test("planProgressDrag updates remainingDuration and percentCompleteDuration so rescheduling reflects the drag", () => {
  const sheet = demoSheet();
  const durCol = findSystemColumn(sheet.columns, "duration")!.id;
  const remCol = findSystemColumn(sheet.columns, "remainingDuration")!.id;
  const pctCol = findSystemColumn(sheet.columns, "percentCompleteDuration")!.id;
  const row = sheet.rows[1]!;

  const s1 = {
    ...sheet,
    rows: sheet.rows.map((r) =>
      r.id === row.id ? { ...r, cells: { ...r.cells, [durCol]: "5d", [remCol]: "2d" } } : r,
    ),
  };
  const res1 = scheduleSheet(s1)!;
  assert.equal(res1.tasks.get(row.id)!.percentCompleteDuration, 60);

  const plan = planProgressDrag({
    sheet: s1,
    result: res1,
    rowId: row.id,
    pct: 0.4,
    nameOf: () => "Excavate",
  })!;
  assert.ok(plan);

  const s2 = {
    ...s1,
    rows: s1.rows.map((r) => {
      if (r.id !== row.id) return r;
      const cells = { ...r.cells };
      for (const w of plan.writes) cells[w.columnId] = w.value;
      return { ...r, cells };
    }),
  };
  const updated = s2.rows.find((r) => r.id === row.id)!;
  assert.equal(updated.cells[pctCol], 0.4);
  assert.equal(updated.cells[remCol], "3d");
  const res2 = scheduleSheet(s2)!;
  assert.equal(res2.tasks.get(row.id)!.percentCompleteDuration, 40);
});

test("planProgressDrag clears actualFinish when dragging a completed task below 100%, and resets at 0%", () => {
  const sheet = demoSheet();
  const durCol = findSystemColumn(sheet.columns, "duration")!.id;
  const remCol = findSystemColumn(sheet.columns, "remainingDuration")!.id;
  const asCol = findSystemColumn(sheet.columns, "actualStart")!.id;
  const afCol = findSystemColumn(sheet.columns, "actualFinish")!.id;
  const row = sheet.rows[1]!;

  const complete = {
    ...sheet,
    rows: sheet.rows.map((r) =>
      r.id === row.id
        ? {
            ...r,
            cells: {
              ...r.cells,
              [durCol]: "4d",
              [asCol]: "2026-01-05",
              [afCol]: "2026-01-08",
              [remCol]: "0d",
            },
          }
        : r,
    ),
  };
  const rComp = scheduleSheet(complete)!;
  const half = planProgressDrag({
    sheet: complete,
    result: rComp,
    rowId: row.id,
    pct: 0.5,
    nameOf: () => "Excavate",
  })!;
  assert.ok(half.writes.some((w) => w.columnId === afCol && w.value === ""));
  assert.ok(half.writes.some((w) => w.columnId === remCol && w.value === "2d"));

  const zero = planProgressDrag({
    sheet: complete,
    result: rComp,
    rowId: row.id,
    pct: 0,
    nameOf: () => "Excavate",
  })!;
  assert.ok(zero.writes.some((w) => w.columnId === asCol && w.value === ""));
  assert.ok(zero.writes.some((w) => w.columnId === afCol && w.value === ""));
  assert.ok(zero.writes.some((w) => w.columnId === remCol && w.value === ""));
});
