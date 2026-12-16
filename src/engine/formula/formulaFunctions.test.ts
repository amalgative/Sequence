import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, createRow, createScheduleSheet } from "../../model/factory";
import { FORMULA_FUNCTIONS } from "./catalog";
import { evaluateSheet, formulaValue } from "./evaluate";

test("FORMULA_FUNCTIONS catalog lists every supported category", () => {
  const names = new Set(FORMULA_FUNCTIONS.map((f) => f.name));
  for (const req of ["SUM", "IF", "IFERROR", "COALESCE", "TODAY", "DAYS", "WORKDAY", "LEFT", "RIGHT", "MID", "TRIM", "CHILDREN"]) {
    assert.ok(names.has(req), `expected catalog to include ${req}`);
  }
});

test("TODAY, DAYS, IFERROR, COALESCE, LEFT, RIGHT, MID, and TRIM evaluate cleanly", () => {
  const base = createScheduleSheet("Formulas");
  const textCol = createColumn("Code", "text");
  const startCol = createColumn("StartD", "date");
  const endCol = createColumn("EndD", "date");
  const formulaCol = createColumn("Out", "text");
  const errCol = createColumn("Safe", "number");
  const coalCol = createColumn("Coal", "text");
  const todayCol = createColumn("Now", "text");
  const daysCol = createColumn("Span", "number");
  const trimCol = createColumn("Cleaned", "text");

  const r1 = createRow({
    [base.columns[0]!.id]: "Item 1",
    [textCol.id]: "AB-1234-XY",
    [startCol.id]: "2026-06-01",
    [endCol.id]: "2026-06-11",
    [formulaCol.id]: "=LEFT([Code]@row, 2) + MID([Code]@row, 4, 4) + RIGHT([Code]@row, 2)",
    [errCol.id]: "=IFERROR(10 / 0, 99)",
    [coalCol.id]: '=COALESCE("", [MissingOrEmpty]@row, "Fallback")',
    [todayCol.id]: "=TODAY()",
    [daysCol.id]: "=DAYS([EndD]@row, [StartD]@row)",
    [trimCol.id]: '=TRIM("  hello world  ")',
  });
  // Fix coalCol formula so columns all exist:
  const emptyCol = createColumn("MissingOrEmpty", "text");
  const sheet = {
    ...base,
    columns: [...base.columns, textCol, startCol, endCol, emptyCol, formulaCol, errCol, coalCol, todayCol, daysCol, trimCol],
    rows: [r1],
  };

  const res = evaluateSheet(sheet, undefined, { todayIso: "2026-12-16" });
  assert.equal(formulaValue(res, r1.id, formulaCol.id), "AB1234XY");
  assert.equal(formulaValue(res, r1.id, errCol.id), 99);
  assert.equal(formulaValue(res, r1.id, coalCol.id), "Fallback");
  assert.equal(formulaValue(res, r1.id, todayCol.id), "2026-12-16");
  assert.equal(formulaValue(res, r1.id, daysCol.id), 10);
  assert.equal(formulaValue(res, r1.id, trimCol.id), "hello world");
});
