import { test } from "node:test";
import assert from "node:assert/strict";
import { availableSummaryAggs, computeColumnSummary, defaultSummaryAggFor } from "./gridSummary";
import type { Column, Row } from "./index";

const col = (overrides: Omit<Partial<Column>, "id"> & { id: string; name: string; type: Column["type"] }): Column =>
  ({ width: 120, hidden: false, ...overrides }) as Column;

const row = (id: string, cells: Record<string, unknown>): Row =>
  ({ id, parentId: null, order: id, cells }) as unknown as Row;

test("defaultSummaryAggFor and availableSummaryAggs match column types", () => {
  const cText = col({ id: "c0", name: "Task", type: "text" });
  const cDur = col({ id: "c1", name: "Duration", type: "duration" });
  const cPct = col({ id: "c2", name: "% Complete", type: "percent" });
  const cStart = col({ id: "c3", name: "Start", type: "date", system: "start" });
  const cFin = col({ id: "c4", name: "Finish", type: "date", system: "finish" });
  const cChk = col({ id: "c5", name: "Done", type: "checkbox" });

  assert.equal(defaultSummaryAggFor(cText, 0), "count");
  assert.equal(defaultSummaryAggFor(col({ id: "c9", name: "Notes", type: "text" }), 2), "none");
  assert.equal(defaultSummaryAggFor(cDur, 1), "sum");
  assert.equal(defaultSummaryAggFor(cPct, 2), "avg");
  assert.equal(defaultSummaryAggFor(cStart, 3), "earliest");
  assert.equal(defaultSummaryAggFor(cFin, 4), "latest");
  assert.equal(defaultSummaryAggFor(cChk, 5), "count");

  assert.ok(availableSummaryAggs(cDur).includes("min"));
  assert.ok(availableSummaryAggs(cStart).includes("earliest"));
  assert.ok(!availableSummaryAggs(cText).includes("sum"));
});

test("computeColumnSummary aggregates durations, percents, currency, dates, checkboxes and avoids summary double-counting", () => {
  const cName = col({ id: "name", name: "Name", type: "text" });
  const cDur = col({ id: "dur", name: "Duration", type: "duration" });
  const cPct = col({ id: "pct", name: "%", type: "percent" });
  const cCost = col({ id: "cost", name: "Cost", type: "currency" });
  const cDate = col({ id: "start", name: "Start", type: "date", system: "start" });
  const cChk = col({ id: "chk", name: "Approved", type: "checkbox" });

  const rows = [
    row("p1", { name: "Phase 1", dur: "10d", pct: 50, cost: 300, start: "2026-03-02", chk: false }),
    row("t1", { name: "Excavate", dur: "4d", pct: 100, cost: 100, start: "2026-03-02", chk: true }),
    row("t2", { name: "Pour", dur: "6d", pct: 0, cost: 200, start: "2026-03-06", chk: true }),
  ];
  const summaryParents = new Set(["p1"]);

  assert.equal(computeColumnSummary({ col: cName, rows, agg: "count" }), "3");
  assert.equal(computeColumnSummary({ col: cChk, rows, agg: "count" }), "✓ 2");
  assert.equal(computeColumnSummary({ col: cDur, rows, agg: "sum", summaryParentIds: summaryParents }), "10d");
  assert.equal(computeColumnSummary({ col: cCost, rows, agg: "sum", summaryParentIds: summaryParents }), "$300");
  assert.equal(computeColumnSummary({ col: cPct, rows, agg: "avg", summaryParentIds: summaryParents }), "Avg 50%");
  assert.equal(computeColumnSummary({ col: cCost, rows, agg: "min", summaryParentIds: summaryParents }), "Min $100");
  assert.equal(computeColumnSummary({ col: cCost, rows, agg: "max", summaryParentIds: summaryParents }), "Max $200");
  assert.equal(computeColumnSummary({ col: cDate, rows, agg: "earliest", dateFormat: "iso" }), "2026-03-02");
  assert.equal(computeColumnSummary({ col: cDate, rows, agg: "latest", dateFormat: "iso" }), "2026-03-06");
  assert.equal(computeColumnSummary({ col: cName, rows, agg: "none" }), "");
});
