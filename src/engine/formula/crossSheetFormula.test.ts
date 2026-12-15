import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, createRow, createScheduleSheet } from "../../model/factory";
import { createChangeControlSheet } from "../changeControl";
import { evaluateSheet, formulaError, formulaValue } from "./evaluate";
import { dependencies, formatCrossSheetFormulaRef, parse } from "./parse";
import { useSheetStore } from "../../store/sheetStore";

test("parse & dependencies handle unquoted and single-quoted cross-sheet references without disturbing strings", () => {
  const unquoted = parse("=SUM(Ledger![Amount]) + 10");
  assert.deepEqual(dependencies(unquoted), [{ column: "Amount", sheet: "Ledger", scope: "sheet" }]);

  const quoted = parse("=SUM('Change Control'![Budget delta])");
  assert.deepEqual(dependencies(quoted), [
    { column: "Budget delta", sheet: "Change Control", scope: "sheet" },
  ]);

  const mixed = parse(`=IF(COUNTIF('Change Control'![Status], "Approved") > 0, 'OK', 'None')`);
  assert.deepEqual(dependencies(mixed), [{ column: "Status", sheet: "Change Control", scope: "sheet" }]);
});

test("evaluateSheet evaluates cross-sheet SUM, SUMIF, COUNTIF, AVG, MIN, MAX and chained sheet formulas", () => {
  const main = createScheduleSheet("Main Programme");
  const ledger = createChangeControlSheet("Change Control");
  const ccCol = (n: string) => ledger.columns.find((c) => c.name === n)!.id;
  const lineTotalCol = createColumn("Weighted", "number", {
    formula: "=[Budget delta]@row * 2",
  });
  const ledgerWithFormula = {
    ...ledger,
    columns: [...ledger.columns, lineTotalCol],
    rows: [
      createRow({
        [ccCol("Title")]: "VO-1",
        [ccCol("Status")]: "Approved",
        [ccCol("Budget delta")]: 1000,
      }),
      createRow({
        [ccCol("Title")]: "VO-2",
        [ccCol("Status")]: "Approved",
        [ccCol("Budget delta")]: 500,
      }),
      createRow({
        [ccCol("Title")]: "VO-3",
        [ccCol("Status")]: "Pending",
        [ccCol("Budget delta")]: 300,
      }),
    ],
  };

  const sumCol = createColumn("CC Total", "number");
  const approvedCol = createColumn("CC Approved", "number");
  const statsCol = createColumn("CC Stats", "text");
  const chainCol = createColumn("Chained Sum", "number");
  const mainRow = createRow({
    [main.columns[0]!.id]: "Summary",
    [sumCol.id]: "=SUM('Change Control'![Budget delta])",
    [approvedCol.id]: "=SUMIF('Change Control'![Status], \"Approved\", 'Change Control'![Budget delta])",
    [statsCol.id]:
      "=CONCAT(COUNTIF('Change Control'![Status], \"Approved\"), '|', AVG('Change Control'![Budget delta]), '|', MIN('Change Control'![Budget delta]), '|', MAX('Change Control'![Budget delta]))",
    [chainCol.id]: "=SUM('Change Control'![Weighted])",
  });
  const mainPopulated = {
    ...main,
    columns: [...main.columns, sumCol, approvedCol, statsCol, chainCol],
    rows: [mainRow],
  };

  const res = evaluateSheet(mainPopulated, [mainPopulated, ledgerWithFormula]);
  assert.equal(formulaValue(res, mainRow.id, sumCol.id), 1800);
  assert.equal(formulaValue(res, mainRow.id, approvedCol.id), 1500);
  assert.equal(formulaValue(res, mainRow.id, statsCol.id), "2|600|300|1000");
  assert.equal(formulaValue(res, mainRow.id, chainCol.id), 3600);
});

test("evaluateSheet reports clear errors for missing sheets, missing target columns, duplicate sheet names, and cross-sheet cycles", () => {
  const sheetA = createScheduleSheet("Alpha");
  const valColA = createColumn("Val", "number");
  const badSheetCol = createColumn("BadSheet", "number");
  const badColCol = createColumn("BadCol", "number");
  const cycleColA = createColumn("LoopA", "number");
  const rowA = createRow({
    [sheetA.columns[0]!.id]: "A1",
    [badSheetCol.id]: "=SUM(Ghost![Val])",
    [badColCol.id]: "=SUM(Beta![NoSuchCol])",
    [cycleColA.id]: "=SUM(Beta![LoopB])",
  });
  const populatedA = {
    ...sheetA,
    columns: [...sheetA.columns, valColA, badSheetCol, badColCol, cycleColA],
    rows: [rowA],
  };

  const sheetB = createScheduleSheet("Beta");
  const cycleColB = createColumn("LoopB", "number");
  const rowB = createRow({
    [sheetB.columns[0]!.id]: "B1",
    [cycleColB.id]: "=SUM(Alpha![LoopA])",
  });
  const populatedB = {
    ...sheetB,
    columns: [...sheetB.columns, cycleColB],
    rows: [rowB],
  };

  const res = evaluateSheet(populatedA, [populatedA, populatedB]);
  assert.match(String(formulaError(res, rowA.id, badSheetCol.id)), /no sheet called "Ghost"/);
  assert.match(String(formulaError(res, rowA.id, badColCol.id)), /no column called "NoSuchCol" on sheet "Beta"/);
  assert.match(String(formulaError(res, rowA.id, cycleColA.id)), /Circular reference: Alpha: row 1 \[LoopA\] → Beta: row 1 \[LoopB\]/);

  const dupB = createScheduleSheet("Beta");
  const ambigRow = createRow({ [sheetA.columns[0]!.id]: "A2", [valColA.id]: "=SUM(Beta![LoopB])" });
  const ambigA = { ...populatedA, rows: [ambigRow] };
  const ambigRes = evaluateSheet(ambigA, [ambigA, populatedB, dupB]);
  assert.match(String(formulaError(ambigRes, ambigRow.id, valColA.id)), /matches 2 sheets/);
});

test("useSheetStore recomputes cross-sheet formulas when editing sibling sheet and switching back", () => {
  const s1 = createScheduleSheet("Programme");
  const metricCol = createColumn("Rollup", "number");
  const s1Row = createRow({
    [s1.columns[0]!.id]: "Total",
    [metricCol.id]: "=SUM(Costs![Amount])",
  });
  const progSheet = {
    ...s1,
    columns: [...s1.columns, metricCol],
    rows: [s1Row],
  };

  const s2 = createScheduleSheet("Costs");
  const amtCol = createColumn("Amount", "number");
  const cRow = createRow({
    [s2.columns[0]!.id]: "Permit",
    [amtCol.id]: 250,
  });
  const costsSheet = {
    ...s2,
    columns: [...s2.columns, amtCol],
    rows: [cRow],
  };

  useSheetStore.getState().openProject([progSheet, costsSheet], progSheet.id);
  assert.ok(useSheetStore.getState().formulas);
  assert.equal(formulaValue(useSheetStore.getState().formulas!, s1Row.id, metricCol.id), 250);

  useSheetStore.getState().switchSheet(costsSheet.id);
  useSheetStore.getState().setCell(cRow.id, amtCol.id, 775);
  useSheetStore.getState().switchSheet(progSheet.id);
  assert.equal(formulaValue(useSheetStore.getState().formulas!, s1Row.id, metricCol.id), 775);
});

test("formatCrossSheetFormulaRef formats identifier and quoted names and round-trips through parse()", () => {
  const unquoted = formatCrossSheetFormulaRef("Costs", "Amount");
  assert.equal(unquoted, "Costs![Amount]");
  assert.deepEqual(dependencies(parse(`=SUM(${unquoted})`)), [
    { column: "Amount", sheet: "Costs", scope: "sheet" },
  ]);

  const quoted = formatCrossSheetFormulaRef("Change Control", "Budget delta");
  assert.equal(quoted, "'Change Control'![Budget delta]");
  assert.deepEqual(dependencies(parse(`=SUM(${quoted})`)), [
    { column: "Budget delta", sheet: "Change Control", scope: "sheet" },
  ]);
});
