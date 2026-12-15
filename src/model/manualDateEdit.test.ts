import { test } from "node:test";
import assert from "node:assert/strict";
import { createScheduleSheet } from "./factory";
import { findSystemColumn, isManualEditableDateCell } from "./column";

test("isManualEditableDateCell allows Start and Finish only on non-summary, non-hammock manual rows", () => {
  const sheet = createScheduleSheet("Manual Date Test");
  const startCol = findSystemColumn(sheet.columns, "start")!;
  const finishCol = findSystemColumn(sheet.columns, "finish")!;
  const schedCol = findSystemColumn(sheet.columns, "scheduling")!;
  const floatCol = findSystemColumn(sheet.columns, "totalFloat")!;

  const autoRow = { cells: { [schedCol.id]: "auto" } };
  const manualRow = { cells: { [schedCol.id]: "manual" } };

  assert.equal(isManualEditableDateCell(sheet.columns, manualRow, startCol, "task"), true);
  assert.equal(isManualEditableDateCell(sheet.columns, manualRow, finishCol, "task"), true);
  assert.equal(isManualEditableDateCell(sheet.columns, autoRow, startCol, "task"), false);
  assert.equal(isManualEditableDateCell(sheet.columns, manualRow, startCol, "summary"), false);
  assert.equal(isManualEditableDateCell(sheet.columns, manualRow, finishCol, "hammock"), false);
  assert.equal(isManualEditableDateCell(sheet.columns, manualRow, floatCol, "task"), false);
});
