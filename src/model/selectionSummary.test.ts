import { test } from "node:test";
import assert from "node:assert/strict";
import { formatSelectionSummary, summarizeSelection } from "./selectionSummary";
import { createColumn, createRow } from "./factory";

test("summarizeSelection returns null for single-cell selections", () => {
  const numCol = createColumn("Count", "number");
  const r1 = createRow({ [numCol.id]: 10 });
  assert.equal(
    summarizeSelection({ rows: [r1], columns: [numCol], rowIndices: [0], colIndices: [0] }),
    null,
  );
});

test("summarizeSelection computes count, sum, avg, min, max across numeric/currency/percent/duration columns", () => {
  const nameCol = createColumn("Task", "text");
  const budgetCol = createColumn("Budget", "currency");
  const durCol = createColumn("Duration", "duration");
  const r1 = createRow({ [nameCol.id]: "A", [budgetCol.id]: 1200, [durCol.id]: "2d" });
  const r2 = createRow({ [nameCol.id]: "B", [budgetCol.id]: 800, [durCol.id]: "4d" });
  const r3 = createRow({ [nameCol.id]: "C", [budgetCol.id]: "", [durCol.id]: "6d" });

  const cur = summarizeSelection({
    rows: [r1, r2, r3],
    columns: [nameCol, budgetCol, durCol],
    rowIndices: [0, 1, 2],
    colIndices: [1],
  });
  assert.ok(cur);
  assert.equal(cur.count, 3);
  assert.equal(cur.numericCount, 2);
  assert.equal(cur.sum, 2000);
  assert.equal(cur.avg, 1000);
  assert.equal(cur.min, 800);
  assert.equal(cur.max, 1200);
  assert.equal(cur.kind, "currency");

  const formattedCur = formatSelectionSummary(cur);
  assert.equal(formattedCur.countLabel, "Cells: 3");
  assert.equal(formattedCur.sumLabel, "Sum: $2,000");

  const dur = summarizeSelection({
    rows: [r1, r2, r3],
    columns: [nameCol, budgetCol, durCol],
    rowIndices: [0, 1, 2],
    colIndices: [2],
  });
  assert.ok(dur);
  assert.equal(dur.kind, "duration");
  assert.equal(dur.sum, 12);
  assert.equal(dur.avg, 4);
  assert.equal(formatSelectionSummary(dur).sumLabel, "Sum: 12d");
});
