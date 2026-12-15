import { test } from "node:test";
import assert from "node:assert/strict";
import { derivedCellText } from "./derived";
import type { TaskResult } from "../engine/schedule/types";

const result = {
  start: "2026-01-05",
  finish: "2026-01-09",
  totalFloat: 3,
  freeFloat: 1,
  critical: false,
  percentCompleteDuration: 40,
} as unknown as TaskResult;

const baseline = {
  id: "bl_1",
  name: "Rev A",
  takenAt: "2026-01-01T00:00:00Z",
  takenBy: "",
  partial: true,
  rows: { row_1: { start: "2026-01-01", finish: "2026-01-05", durationDays: 5, cost: null } },
};

test("the engine-owned columns render exactly as the grid and the plotter used to", () => {
  // ⚠ This function replaced TWO identical copies (Grid.tsx and output/plot.ts).
  // These assertions are the ones both of them relied on, written down once so
  // the merge cannot quietly change what a column says.
  assert.equal(derivedCellText({ system: "start" }, result, "row_1", undefined), "2026-01-05");
  assert.equal(derivedCellText({ system: "finish" }, result, "row_1", undefined), "2026-01-09");
  assert.equal(derivedCellText({ system: "totalFloat" }, result, "row_1", undefined), "3");
  assert.equal(derivedCellText({ system: "percentCompleteDuration" }, result, "row_1", undefined), "40%");
});

test("Critical is a mark, and NOT critical is blank rather than a second mark", () => {
  assert.equal(derivedCellText({ system: "critical" }, result, "row_1", undefined), "");
  const crit = { ...result, critical: true } as TaskResult;
  assert.equal(derivedCellText({ system: "critical" }, crit, "row_1", undefined), "●");
});

test("⚠ an UNBASELINED variance is null — blank, never zero", () => {
  // "An unbaselined row is not zero variance." Zero means on plan; blank means
  // we never said. On a deliverable that is the difference a client asks about.
  assert.equal(derivedCellText({ system: "startVariance" }, result, "row_1", undefined), null);
  assert.equal(derivedCellText({ system: "finishVariance" }, result, "row_9", baseline), null);
});

test("a variance is SIGNED, because a bare number sends the reader looking for a legend", () => {
  // Baselined 2026-01-01 → live 2026-01-05 is four days late.
  const v = derivedCellText({ system: "startVariance" }, result, "row_1", baseline);
  assert.equal(v, "+4");
});

test("a column the engine does not own returns null, so the caller reads the cell", () => {
  // The control that keeps authored columns working: `null` is "not mine",
  // and every caller falls through to `row.cells` on it.
  assert.equal(derivedCellText({ system: null }, result, "row_1", undefined), null);
  assert.equal(derivedCellText({}, result, "row_1", undefined), null);
  assert.equal(derivedCellText({ system: "duration" }, result, "row_1", undefined), null);
});

test("no schedule result yet means no derived text, rather than a crash", () => {
  assert.equal(derivedCellText({ system: "start" }, undefined, "row_1", undefined), null);
  // ⚠ And a BASELINE column reads blank too, which surprised me until I read
  // `varianceFor`: with no current dates there is nothing to compare, so the row
  // is reported UNBASELINED rather than half-answered. Blank is the honest
  // reading — a Baseline start printed beside an empty Start would invite the
  // comparison the engine has not made. My first assertion here expected the
  // stored date; the code is right and the assertion was not.
  assert.equal(derivedCellText({ system: "baselineStart" }, undefined, "row_1", baseline), null);
  // With a result, it answers.
  assert.equal(derivedCellText({ system: "baselineStart" }, result, "row_1", baseline), "2026-01-01");
});

test("§8.2's cost renders from the engine, and blank is not zero", () => {
  assert.equal(derivedCellText({ system: "cost" }, result, "row_1", undefined, 1250), "1250");
  // ⚠ Uncosted is BLANK, not £0 — §5.1's blank-is-not-zero rule applied to money.
  // A confident zero on a programme nobody has priced is the worse answer.
  assert.equal(derivedCellText({ system: "cost" }, result, "row_1", undefined, null), null);
  assert.equal(derivedCellText({ system: "cost" }, result, "row_1", undefined), null);
  // ⚠ And zero itself still renders, because "priced at nothing" is a real answer.
  assert.equal(derivedCellText({ system: "cost" }, result, "row_1", undefined, 0), "0");
});

test("⚠ a cost renders even with no schedule result — §8.1 allows fixed-cost-only", () => {
  // §8.1: "a project may cost-load rows with fixed amounts and no resources at
  // all." A fixed cost is real on a row the engine never scheduled, so the cost
  // case must be checked before the `!result` guard.
  assert.equal(derivedCellText({ system: "cost" }, undefined, "row_1", undefined, 400), "400");
});

test("derivedCellText rounds IEEE-754 float tails on cost, baselineCost, and costVariance", () => {
  assert.equal(derivedCellText({ system: "cost" }, result, "row_1", undefined, 495.00000000000006), "495");
  assert.equal(derivedCellText({ system: "cost" }, result, "row_1", undefined, 3960.0000000000005), "3960");
  assert.equal(derivedCellText({ system: "cost" }, result, "row_1", undefined, 123.45000000000001), "123.45");
  const costBaseline = {
    ...baseline,
    rows: { row_1: { start: "2026-01-01", finish: "2026-01-05", durationDays: 5, cost: 100.1 } },
  };
  assert.equal(derivedCellText({ system: "costVariance" }, result, "row_1", costBaseline, 150.2), "+50.1");
});
