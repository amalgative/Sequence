/**
 * 10,000-row 5D Workbook performance regression gate.
 *
 * Ensures non-schedule 5D formula evaluation (`XLOOKUP`, `ROUND`, `IF`, `SUM`, `SUMIFS`),
 * 2D Pivot Matrix aggregation, 2D vs 3D BIM quantity reconciliation, and VE Scenario
 * evaluation stay linear (`O(N)`) and finish cleanly under strict time budgets at 10,000 rows.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, createPlainSheet, createRow } from "../model/factory";
import { newId, SheetSummaryFieldSchema, SheetSummaryScenarioSchema, type Sheet } from "../model";
import { evaluateSheet, summaryFormulaValue } from "./formula/evaluate";
import { computePivotMatrix } from "./pivotMatrix";
import { evaluateBimReconciliation } from "./bimReconciliation";
import { evaluateSummaryScenarios } from "./summaryScenarios";

test("10,000-row 5D workbook evaluates formulas, pivot matrix, 2D/3D reconciliation, and VE scenarios within budget", () => {
  const ROW_COUNT = 10_000;
  const cCode = createColumn("CSI Code", "text");
  const cAlt = createColumn("bidAlternate", "text");
  const cQty2d = createColumn("measuredQty", "number");
  const cQty3d = createColumn("bimQty", "number");
  const cRate = createColumn("Unit Rate", "currency");
  const cBid = createColumn("Bid Price", "currency", {
    formula: "=ROUND([measuredQty]@row * [Unit Rate]@row * (1 + [OH&P %]#), 2)",
  });

  const csiCodes = ["03 30 00", "05 12 00", "09 29 00", "09 51 00", "09 68 00", "23 00 00", "26 00 00"];
  const alts = ["Base", "Base", "Base", "Alt 1"];
  const rows = [];
  for (let i = 0; i < ROW_COUNT; i++) {
    const qty2d = 100 + (i % 500);
    const qty3d = i % 20 === 0 ? qty2d + 25 : qty2d;
    rows.push(
      createRow({
        [cCode.id]: csiCodes[i % csiCodes.length]!,
        [cAlt.id]: alts[i % alts.length]!,
        [cQty2d.id]: qty2d,
        [cQty3d.id]: qty3d,
        [cRate.id]: 12.5 + (i % 10),
      }),
    );
  }

  const ohp = SheetSummaryFieldSchema.parse({
    id: newId("summaryField"),
    name: "OH&P %",
    type: "percent",
    value: 0.15,
  });
  const totalBid = SheetSummaryFieldSchema.parse({
    id: newId("summaryField"),
    name: "Grand Total Bid",
    type: "currency",
    value: "=SUM(ALL([Bid Price]))",
  });
  const veScenario = SheetSummaryScenarioSchema.parse({
    id: newId("summaryScenario"),
    name: "VE 10% OH&P",
    createdAt: 1_767_139_200_000,
    values: { "OH&P %": 0.1 },
  });

  const sheet: Sheet = {
    ...createPlainSheet("10k 5D Takeoff", [cCode, cAlt, cQty2d, cQty3d, cRate, cBid]),
    rows,
    summaryFields: [ohp, totalBid],
    summaryScenarios: [veScenario],
  };

  // 1. Formula evaluation (10,000 row formulas + summary rollup)
  const t0 = performance.now();
  const ev = evaluateSheet(sheet, [sheet]);
  const evalMs = performance.now() - t0;
  const grand = Number(summaryFormulaValue(ev, totalBid.id));
  assert.ok(grand > 0 && Number.isFinite(grand));
  assert.ok(evalMs < 5000, `10k formula eval took ${Math.round(evalMs)}ms (budget < 5000ms)`);

  // 2. 2D Pivot Matrix (CSI Code x bidAlternate)
  const t1 = performance.now();
  const pivot = computePivotMatrix(sheet, ev, {
    rowField: cCode.id,
    colField: cAlt.id,
    valueField: cBid.id,
    agg: "sum",
  });
  const pivotMs = performance.now() - t1;
  assert.ok(!("error" in pivot));
  assert.equal(pivot.rowKeys.length, csiCodes.length);
  assert.ok(Math.abs(pivot.grandTotal - grand) < 1, "pivot grandTotal matches formula SUM");
  assert.ok(pivotMs < 2000, `10k pivot took ${Math.round(pivotMs)}ms (budget < 2000ms)`);

  // 3. 2D vs 3D BIM Reconciliation
  const t2 = performance.now();
  const rec = evaluateBimReconciliation(sheet, ev, {
    qty2dColumnId: cQty2d.id,
    qty3dColumnId: cQty3d.id,
    tolerancePct: 5,
    defaultStrategy: "max",
  });
  const recMs = performance.now() - t2;
  assert.ok(!("error" in rec));
  assert.equal(rec.rows.length, ROW_COUNT);
  assert.ok(rec.flaggedCount > 0);
  assert.ok(recMs < 2000, `10k reconciliation took ${Math.round(recMs)}ms (budget < 2000ms)`);

  // 4. VE Scenario comparison
  const t3 = performance.now();
  const cmp = evaluateSummaryScenarios(sheet, [sheet]);
  const cmpMs = performance.now() - t3;
  assert.equal(cmp.columns.length, 2);
  assert.ok((cmp.outputRows[0]?.deltas[1] ?? 0) < 0, "10% OH&P VE scenario is lower than 15% live");
  assert.ok(cmpMs < 8000, `10k VE scenario eval took ${Math.round(cmpMs)}ms (budget < 8000ms)`);
});
