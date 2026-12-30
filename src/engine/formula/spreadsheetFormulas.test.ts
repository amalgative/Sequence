import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, createPlainSheet, createRow } from "../../model/factory";
import { newId, SheetSummaryFieldSchema, type Sheet } from "../../model";
import { evaluateSheet, formulaValue, summaryFormulaError, summaryFormulaValue } from "./evaluate";
import { parse } from "./parse";
import { FORMULA_FUNCTIONS } from "./catalog";

function makeSummary(name: string, type: "number" | "currency" | "percent" | "checkbox" | "text", value: string | number | boolean | null) {
  return SheetSummaryFieldSchema.parse({ id: newId("summaryField"), name, type, value });
}

test("all 13 new spreadsheet functions are registered in FORMULA_FUNCTIONS catalog", () => {
  const names = new Set(FORMULA_FUNCTIONS.map((f) => f.name));
  for (const fn of [
    "XLOOKUP",
    "INDEX",
    "MATCH",
    "SUMIFS",
    "COUNTIFS",
    "AVERAGEIFS",
    "ROUNDUP",
    "ROUNDDOWN",
    "CEILING",
    "FLOOR",
    "MOD",
    "CLAMP",
    "RANK",
  ]) {
    assert.ok(names.has(fn), `missing ${fn} in FORMULA_FUNCTIONS`);
  }
});

test("XLOOKUP supports exact, cross-sheet Rate Book, wildcard, approximate (-1/1), reverse (-1), and fallback", () => {
  const cCode = createColumn("CSI Code", "text");
  const cRate = createColumn("Unit Cost", "currency");
  const cTier = createColumn("Threshold", "number");
  const rateBook = {
    ...createPlainSheet("Rate Book", [cCode, cRate, cTier]),
    rows: [
      createRow({ [cCode.id]: "03 30 00", [cRate.id]: 14.5, [cTier.id]: 100 }),
      createRow({ [cCode.id]: "05 12 00", [cRate.id]: 210.0, [cTier.id]: 500 }),
      createRow({ [cCode.id]: "09 29 00", [cRate.id]: 48.0, [cTier.id]: 1000 }),
      createRow({ [cCode.id]: "03 30 00", [cRate.id]: 16.0, [cTier.id]: 2000 }),
    ],
  };

  const tCode = createColumn("Code", "text");
  const tExact = createColumn("Exact", "number");
  const tRev = createColumn("Reverse", "number");
  const tWild = createColumn("Wild", "number");
  const tSmall = createColumn("NextSmaller", "number");
  const tLarge = createColumn("NextLarger", "number");
  const tMiss = createColumn("Fallback", "number");

  const r1 = createRow({
    [tCode.id]: "03 30 00",
    [tExact.id]: "=XLOOKUP([Code]@row, 'Rate Book'![CSI Code], 'Rate Book'![Unit Cost], -1)",
    [tRev.id]: "=XLOOKUP([Code]@row, 'Rate Book'![CSI Code], 'Rate Book'![Unit Cost], -1, 0, -1)",
    [tWild.id]: "=XLOOKUP(\"05*\", 'Rate Book'![CSI Code], 'Rate Book'![Unit Cost], -1, 2)",
    [tSmall.id]: "=XLOOKUP(750, 'Rate Book'![Threshold], 'Rate Book'![Unit Cost], -1, -1)",
    [tLarge.id]: "=XLOOKUP(750, 'Rate Book'![Threshold], 'Rate Book'![Unit Cost], -1, 1)",
    [tMiss.id]: "=XLOOKUP(\"99 99 99\", 'Rate Book'![CSI Code], 'Rate Book'![Unit Cost], 0)",
  });

  const main: Sheet = {
    ...createPlainSheet("Takeoff", [tCode, tExact, tRev, tWild, tSmall, tLarge, tMiss]),
    rows: [r1],
  };

  const res = evaluateSheet(main, [main, rateBook]);
  assert.equal(formulaValue(res, r1.id, tExact.id), 14.5);
  assert.equal(formulaValue(res, r1.id, tRev.id), 16.0);
  assert.equal(formulaValue(res, r1.id, tWild.id), 210.0);
  assert.equal(formulaValue(res, r1.id, tSmall.id), 210.0);
  assert.equal(formulaValue(res, r1.id, tLarge.id), 48.0);
  assert.equal(formulaValue(res, r1.id, tMiss.id), 0);
});

test("INDEX, MATCH, SUMIFS, COUNTIFS, AVERAGEIFS, and RANK evaluate across same-sheet ALL() and [Col]:[Col]", () => {
  const cDiv = createColumn("Division", "text");
  const cStatus = createColumn("Status", "text");
  const cAmt = createColumn("Amount", "currency");
  const cRankAsc = createColumn("RankAsc", "number", { formula: "=RANK([Amount]@row, ALL([Amount]), 1)" });
  const cRankDesc = createColumn("RankDesc", "number", { formula: "=RANK([Amount]@row, [Amount]:[Amount], 0)" });
  const cProbe = createColumn("Probe", "number");

  const r1 = createRow({ [cDiv.id]: "03", [cStatus.id]: "Approved", [cAmt.id]: 100 });
  const r2 = createRow({ [cDiv.id]: "03", [cStatus.id]: "Approved", [cAmt.id]: 300 });
  const r3 = createRow({ [cDiv.id]: "03", [cStatus.id]: "Pending", [cAmt.id]: 500 });
  const r4 = createRow({ [cDiv.id]: "05", [cStatus.id]: "Approved", [cAmt.id]: 200 });

  r1.cells[cProbe.id] = '=SUMIFS(ALL([Amount]), ALL([Division]), "03", ALL([Status]), "Approved")';
  r2.cells[cProbe.id] = '=COUNTIFS(ALL([Division]), "03", ALL([Amount]), ">=200")';
  r3.cells[cProbe.id] = '=AVERAGEIFS(ALL([Amount]), ALL([Division]), "03", ALL([Status]), "Approved")';
  r4.cells[cProbe.id] = '=INDEX(ALL([Amount]), MATCH("Pending", ALL([Status]), 0))';

  const sheet: Sheet = {
    ...createPlainSheet("Estimate", [cDiv, cStatus, cAmt, cRankAsc, cRankDesc, cProbe]),
    rows: [r1, r2, r3, r4],
  };

  const res = evaluateSheet(sheet);
  assert.equal(formulaValue(res, r1.id, cProbe.id), 400);
  assert.equal(formulaValue(res, r2.id, cProbe.id), 2);
  assert.equal(formulaValue(res, r3.id, cProbe.id), 200);
  assert.equal(formulaValue(res, r4.id, cProbe.id), 500);
  assert.equal(formulaValue(res, r1.id, cRankAsc.id), 1);
  assert.equal(formulaValue(res, r3.id, cRankAsc.id), 4);
  assert.equal(formulaValue(res, r3.id, cRankDesc.id), 1);
  assert.equal(formulaValue(res, r1.id, cRankDesc.id), 4);
});

test("ROUNDUP, ROUNDDOWN, CEILING, FLOOR, MOD, and CLAMP handle IEEE-754 precision and negative cases", () => {
  const cExpr = createColumn("Expr", "number");
  const cases: [string, number][] = [
    ["=ROUNDUP(1.1, 1)", 1.1],
    ["=ROUNDUP(1.12, 1)", 1.2],
    ["=ROUNDUP(-1.12, 1)", -1.2],
    ["=ROUNDUP(1234, -2)", 1300],
    ["=ROUNDDOWN(1.99, 1)", 1.9],
    ["=ROUNDDOWN(-1.99, 1)", -1.9],
    ["=CEILING(12.1, 5)", 15],
    ["=FLOOR(14.9, 5)", 10],
    ["=MOD(10, 3)", 1],
    ["=MOD(-3, 2)", 1],
    ["=CLAMP(150, 0, 100)", 100],
    ["=CLAMP(-5, 0, 100)", 0],
    ["=CLAMP(42, 0, 100)", 42],
  ];

  const rows = cases.map(([expr]) => createRow({ [cExpr.id]: expr }));
  const sheet: Sheet = { ...createPlainSheet("Math", [cExpr]), rows };
  const res = evaluateSheet(sheet);

  cases.forEach(([expr, want], idx) => {
    assert.equal(formulaValue(res, rows[idx]!.id, cExpr.id), want, `failed for ${expr}`);
  });
});

test("Sheet Summary [Var]# and cross-sheet 'Sheet'![Var]# evaluate, compose with grid cells, and detect cycles", () => {
  const cBase = createColumn("Direct", "currency");
  const cTotal = createColumn("Bid", "currency", {
    formula: "=ROUND([Direct]@row * (1 + [OH&P %]#), 2)",
  });
  const r1 = createRow({ [cBase.id]: 1000 });
  const r2 = createRow({ [cBase.id]: 2000 });
  const rTot = createRow({
    [cBase.id]: "=SUM(SLICE(ALL([Direct]), 1, 2))",
    [cTotal.id]: "=SUM(SLICE(ALL([Bid]), 1, 2))",
  });

  const fOhp = makeSummary("OH&P %", "percent", 0.15);
  const fAlt = makeSummary("Include Alt 1", "checkbox", true);
  const fGrand = makeSummary("Grand Total", "currency", "=INDEX(ALL([Bid]), 3) + IF([Include Alt 1]#, 500, 0)");

  const sheet: Sheet = {
    ...createPlainSheet("Bid", [cBase, cTotal]),
    rows: [r1, r2, rTot],
    summaryFields: [fOhp, fAlt, fGrand],
  };

  const res = evaluateSheet(sheet);
  assert.equal(res.cycles.length, 0, "SLICE on TOTAL row must not self-cycle");
  assert.equal(formulaValue(res, rTot.id, cBase.id), 3000);
  assert.equal(formulaValue(res, rTot.id, cTotal.id), 3450);
  assert.equal(summaryFormulaValue(res, fGrand.id), 3950);

  // Cycle between summary fields is detected and named cleanly.
  const cycA = makeSummary("Loop A", "number", "=[Loop B]# + 1");
  const cycB = makeSummary("Loop B", "number", "=[Loop A]# + 1");
  const cycSheet: Sheet = { ...sheet, summaryFields: [cycA, cycB] };
  const cycRes = evaluateSheet(cycSheet);
  assert.ok(cycRes.cycles.length >= 1);
  assert.match(String(summaryFormulaError(cycRes, cycA.id)), /Circular reference/);

  // Guard: bare [Cost] outside ALL/CHILDREN still throws @row reminder.
  assert.throws(() => parse("=[Direct] * 2"), /must be written \[Direct\]@row/);
});
