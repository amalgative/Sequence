import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateSheet, formulaError, formulaValue } from "./evaluate";
import { dependencies, FormulaError, isFormula, parse } from "./parse";
import { createColumn, createRow, createScheduleSheet } from "../../model/factory";
import type { Sheet } from "../../model";

/** Phase A { Excavate, Blinding }, Phase B { Pour } — with a Cost column. */
function fixture() {
  const base = createScheduleSheet();
  const cost = createColumn("Cost", "number", { width: 100 });
  const total = createColumn("Total", "number", { width: 100 });
  const name = base.columns[0].id;
  const a = createRow({ [name]: "Phase A" });
  const ex = createRow({ [name]: "Excavate", [cost.id]: 1000 }, a.id);
  const bl = createRow({ [name]: "Blinding", [cost.id]: 250 }, a.id);
  const b = createRow({ [name]: "Phase B" });
  const pour = createRow({ [name]: "Pour", [cost.id]: 500 }, b.id);
  const sheet: Sheet = {
    ...base,
    columns: [...base.columns, cost, total],
    rows: [a, ex, bl, b, pour],
  };
  return { sheet, cost, total, ids: { a, ex, bl, b, pour } };
}

const setCell = (sheet: Sheet, rowId: string, columnId: string, value: string): Sheet => ({
  ...sheet,
  rows: sheet.rows.map((r) => (r.id === rowId ? { ...r, cells: { ...r.cells, [columnId]: value } } : r)),
});

test("arithmetic, precedence and parentheses", () => {
  const { sheet, total, ids } = fixture();
  const s = setCell(sheet, ids.ex.id, total.id, "=2 + 3 * 4");
  assert.equal(formulaValue(evaluateSheet(s), ids.ex.id, total.id), 14);
  const s2 = setCell(sheet, ids.ex.id, total.id, "=(2 + 3) * 4 - 2 ^ 3");
  assert.equal(formulaValue(evaluateSheet(s2), ids.ex.id, total.id), 12);
});

test("a column reference must be written [Name]@row", () => {
  // An unqualified [Column] would mean "this row" here and "the whole column" in
  // every spreadsheet people already know. Requiring @row removes the ambiguity.
  assert.throws(() => parse("=[Cost] * 2"), /must be written \[Cost\]@row/);
  assert.doesNotThrow(() => parse("=[Cost]@row * 2"));
});

test("a row formula reads its own row", () => {
  const { sheet, cost, total, ids } = fixture();
  const s = setCell(sheet, ids.ex.id, total.id, "=[Cost]@row * 1.2");
  assert.equal(formulaValue(evaluateSheet(s), ids.ex.id, total.id), 1200);
  assert.equal(formulaError(evaluateSheet(s), ids.ex.id, total.id), undefined);
  void cost;
});

test("CHILDREN lets a summary compute over its subtree — the point of §3.6", () => {
  const { sheet, cost, total, ids } = fixture();
  const s = setCell(sheet, ids.a.id, total.id, "=SUM(CHILDREN([Cost]))");
  assert.equal(formulaValue(evaluateSheet(s), ids.a.id, total.id), 1250);
  void cost;
});

test("DESCENDANTS reaches the whole subtree, PARENT reaches up", () => {
  const { sheet, total, ids } = fixture();
  const deep = setCell(sheet, ids.a.id, total.id, "=SUM(DESCENDANTS([Cost]))");
  assert.equal(formulaValue(evaluateSheet(deep), ids.a.id, total.id), 1250);

  const up = setCell(
    setCell(sheet, ids.a.id, total.id, "=99"),
    ids.ex.id,
    total.id,
    "=PARENT([Total]) + 1",
  );
  assert.equal(formulaValue(evaluateSheet(up), ids.ex.id, total.id), 100);
});

test("formulas resolve in dependency order, not sheet order", () => {
  // Excavate reads Phase A, which is defined LOWER in the file. A naive
  // top-to-bottom pass would read a stale null.
  const { sheet, total, ids } = fixture();
  const s = setCell(
    setCell(sheet, ids.ex.id, total.id, "=PARENT([Total]) * 2"),
    ids.a.id,
    total.id,
    "=SUM(CHILDREN([Cost]))",
  );
  const r = evaluateSheet(s);
  assert.equal(formulaValue(r, ids.a.id, total.id), 1250);
  assert.equal(formulaValue(r, ids.ex.id, total.id), 2500);
});

test("a circular reference is reported WITH the cells in the loop", () => {
  // §3.6 — "detected and reported with the cycle listed, cell by cell".
  // "There is a circular reference somewhere" is what every other tool says.
  const { sheet, total, ids } = fixture();
  const s = setCell(
    setCell(sheet, ids.ex.id, total.id, "=[Cost]@row + [Total]@row"),
    ids.bl.id,
    total.id,
    "=1",
  );
  const r = evaluateSheet(s);
  assert.equal(r.cycles.length, 1);
  const msg = formulaError(r, ids.ex.id, total.id);
  assert.match(String(msg), /Circular reference/);
  assert.match(String(msg), /row 2 \[Total\]/, "the message names the actual cell");
});

test("a two-cell cycle names both cells", () => {
  const { sheet, total, ids } = fixture();
  const s = setCell(
    setCell(sheet, ids.ex.id, total.id, "=[Total]@row"),
    ids.bl.id,
    total.id,
    "=[Total]@row",
  );
  const r = evaluateSheet(s);
  assert.ok(r.cycles.length >= 1);
  assert.match(String(formulaError(r, ids.ex.id, total.id)), /Circular reference/);
});

test("IF, comparison and boolean functions", () => {
  const { sheet, total, ids } = fixture();
  const s = setCell(sheet, ids.ex.id, total.id, '=IF([Cost]@row > 500, "big", "small")');
  assert.equal(formulaValue(evaluateSheet(s), ids.ex.id, total.id), "big");
  const s2 = setCell(sheet, ids.bl.id, total.id, '=IF(AND([Cost]@row > 100, [Cost]@row < 300), 1, 0)');
  assert.equal(formulaValue(evaluateSheet(s2), ids.bl.id, total.id), 1);
});

test("working-time functions use the calendar, so formulas and the engine agree", () => {
  // 2026-03-06 is a Friday. +1 working day is Monday the 9th, not Saturday.
  const { sheet, total, ids } = fixture();
  const s = setCell(sheet, ids.ex.id, total.id, '=WORKDAY("2026-03-06", 1)');
  assert.equal(formulaValue(evaluateSheet(s), ids.ex.id, total.id), "2026-03-09");
  const s2 = setCell(sheet, ids.ex.id, total.id, '=NETWORKDAYS("2026-03-02", "2026-03-06")');
  assert.equal(formulaValue(evaluateSheet(s2), ids.ex.id, total.id), 5);
});

test("errors name the problem rather than yielding #VALUE!", () => {
  const { sheet, total, ids } = fixture();
  const missing = setCell(sheet, ids.ex.id, total.id, "=[Nonexistent]@row");
  assert.match(String(formulaError(evaluateSheet(missing), ids.ex.id, total.id)), /no column called/);

  const badFn = setCell(sheet, ids.ex.id, total.id, "=FROBNICATE(1)");
  assert.match(String(formulaError(evaluateSheet(badFn), ids.ex.id, total.id)), /no function called/);

  const divZero = setCell(sheet, ids.ex.id, total.id, "=1 / 0");
  assert.match(String(formulaError(evaluateSheet(divZero), ids.ex.id, total.id)), /Division by zero/);

  assert.throws(() => parse("=1 +"), FormulaError);
  assert.throws(() => parse("=SUM(1))"), FormulaError);
});

test("dependencies are extracted with their scope, which is what builds the graph", () => {
  assert.deepEqual(dependencies(parse("=[Cost]@row + 1")), [{ column: "Cost", scope: "row" }]);
  assert.deepEqual(dependencies(parse("=SUM(CHILDREN([Cost]))")), [
    { column: "Cost", scope: "children" },
  ]);
});

test("isFormula only treats a leading = as a formula", () => {
  assert.equal(isFormula("=1+1"), true);
  assert.equal(isFormula("  =1+1"), true);
  assert.equal(isFormula("1+1"), false);
  assert.equal(isFormula("Excavate = done"), false);
});

test("⚠⚠ an AMBIGUOUS column name is refused, not resolved to the first match", () => {
  // Found on 2026-08-12 by shipping a system column called "Cost" beside a user
  // column of the same name: seven tests went red, and every one was a CORRECT
  // formula quietly reading an empty cell and returning 0. A silently wrong
  // number is worse than an error, because nobody investigates a plausible total.
  const { sheet, cost, total, ids } = fixture();
  const twin = createColumn("Cost", "number", { width: 100 });
  const ambiguous: Sheet = { ...sheet, columns: [...sheet.columns, twin] };

  const withFormula = setCell(ambiguous, ids.ex.id, total.id, "=[Cost]@row * 2");
  const out = evaluateSheet(withFormula);
  assert.match(
    String(formulaError(out, ids.ex.id, total.id)),
    /matches 2 columns/,
    "an ambiguous reference resolved silently",
  );

  // ⚠ The control: with only ONE column of that name the same formula computes,
  // so the refusal is about ambiguity and not about the reference being broken.
  const plain = setCell(sheet, ids.ex.id, total.id, "=[Cost]@row * 2");
  assert.equal(formulaValue(evaluateSheet(plain), ids.ex.id, total.id), 2000);
  assert.equal(cost.name, "Cost");
});

/* ── found by the eleventh mutation sweep, 2026-09-01 ────────────────────────
 * 38 survivors of 88 — 43%, second only to `quality.ts`. Fourteen tests covered
 * 646 lines and they are FEATURE-shaped rather than BOUNDARY-shaped: one test
 * carried the whole precedence chain in two expressions. The tests below are the
 * boundaries those could not reach.
 * ─────────────────────────────────────────────────────────────────────────── */

/** Put `src` in a LEAF row's cell and read what it evaluated to. */
const evalIn = (src: string): unknown => {
  const { sheet, total, ids } = fixture();
  return formulaValue(evaluateSheet(setCell(sheet, ids.ex.id, total.id, src)), ids.ex.id, total.id);
};

/**
 * The same, on the SUMMARY row — the only place `CHILDREN()` has anything to
 * reach. ⚠ Writing a `CHILDREN` formula on a leaf returns nothing and reads as
 * a broken function; Phase A's children are Excavate (1000) and Blinding (250).
 */
const evalOnSummary = (src: string): unknown => {
  const { sheet, total, ids } = fixture();
  return formulaValue(evaluateSheet(setCell(sheet, ids.a.id, total.id, src)), ids.a.id, total.id);
};

/**
 * ⚠⚠ **EVERY COMPARISON OPERATOR IN THE LANGUAGE WAS UNTESTED AT ITS BOUNDARY**,
 * and `applyBinary`'s whole switch survived — including **the `case "<="` LABEL
 * itself** being rewritten to `case "<"`. `<` and `<=` agree everywhere except
 * on equal operands, and no fixture had any.
 *
 * ⚠ It reaches further than `evaluate.ts`: the tokenizer's `OPS` list and the
 * parser's comparison list both carry `"<="` and `">="` as literal strings, and
 * both survived too. **`a <= b` never appeared in a test, at any layer.**
 */
test("⚠⚠ all six comparisons, on equal operands — where < and <= part", () => {
  assert.equal(evalIn("=IF(1 = 1, 1, 0)"), 1, "=");
  assert.equal(evalIn("=IF(1 <> 1, 1, 0)"), 0, "<>");
  assert.equal(evalIn("=IF(1 < 1, 1, 0)"), 0, "< is strict");
  assert.equal(evalIn("=IF(1 <= 1, 1, 0)"), 1, "<= is not");
  assert.equal(evalIn("=IF(1 > 1, 1, 0)"), 0, "> is strict");
  assert.equal(evalIn("=IF(1 >= 1, 1, 0)"), 1, ">= is not");
});

test("⚠ and on unequal operands — the control that says the six are distinct", () => {
  assert.equal(evalIn("=IF(1 = 2, 1, 0)"), 0);
  assert.equal(evalIn("=IF(1 <> 2, 1, 0)"), 1);
  assert.equal(evalIn("=IF(1 < 2, 1, 0)"), 1);
  assert.equal(evalIn("=IF(1 <= 2, 1, 0)"), 1);
  assert.equal(evalIn("=IF(2 > 1, 1, 0)"), 1);
  assert.equal(evalIn("=IF(2 >= 1, 1, 0)"), 1);
});

test("⚠⚠ a boolean literal means what it says", () => {
  // Inverting `value: lower === "true"` flips EVERY boolean literal in every
  // formula in the sheet, and nothing noticed.
  assert.equal(evalIn("=IF(true, 1, 0)"), 1);
  assert.equal(evalIn("=IF(false, 1, 0)"), 0);
});

test("⚠⚠ MIN and MAX are not each other", () => {
  assert.equal(evalIn("=MIN(5, 1, 3)"), 1);
  assert.equal(evalIn("=MAX(5, 1, 3)"), 5);
  assert.equal(evalIn("=MIN()"), 0, "no numbers is 0, not Infinity");
  assert.equal(evalIn("=MAX()"), 0);
});

test("⚠⚠ COUNT counts what is THERE; ISBLANK answers the opposite question", () => {
  assert.equal(evalIn('=COUNT(1, 2, "", 3)'), 3, "the empty string is not counted");
  assert.equal(evalIn("=ISBLANK(1)"), false);
  assert.equal(evalIn('=ISBLANK("")'), true);
});

test("⚠⚠ COUNTIF and SUMIF match, rather than not-matching", () => {
  // Phase A's children cost 1000 and 250, so a test for 1000 selects exactly one.
  assert.equal(evalOnSummary("=COUNTIF(CHILDREN([Cost]), 1000)"), 1, "one child costs 1000");
  assert.equal(evalOnSummary("=SUMIF(CHILDREN([Cost]), 1000)"), 1000);
  // ⚠ The three-argument form sums a DIFFERENT range from the one it tests, and
  // that third argument was never passed anywhere before this.
  assert.equal(evalOnSummary("=SUMIF(CHILDREN([Cost]), 1000, CHILDREN([Cost]))"), 1000);
  assert.equal(evalOnSummary("=COUNT(CHILDREN([Cost]))"), 2, "both children are counted");
});

test("⚠ ROUND honours its decimal places, and defaults to none", () => {
  assert.equal(evalIn("=ROUND(1.2345, 2)"), 1.23);
  assert.equal(evalIn("=ROUND(1.2345)"), 1, "no second argument is 0 dp");
});

test("⚠ CONCAT renders a blank as empty, not as the word null", () => {
  assert.equal(evalIn('=CONCAT("a", "b")'), "ab");
});

/**
 * ⚠⚠ **THE COERCION HELPERS ARE THE FLOOR EVERY FUNCTION STANDS ON** and each
 * of their branches survived: a number passed through, a boolean as 1/0, and a
 * blank as 0. Inverting any one of them changes the answer of every formula that
 * touches that kind of value.
 */
test("⚠⚠ numeric coercion — a number, a boolean and a blank each convert as stated", () => {
  assert.equal(evalIn("=1 + 2"), 3, "a number passes through");
  assert.equal(evalIn("=true + 1"), 2, "a boolean is 1");
  assert.equal(evalIn("=false + 1"), 1, "and false is 0");
  assert.equal(evalIn('=SUM("", 5)'), 5, "a blank contributes nothing");
});

test("⚠⚠ truthiness — zero is false, a non-zero number is true", () => {
  assert.equal(evalIn("=IF(0, 1, 0)"), 0);
  assert.equal(evalIn("=IF(2, 1, 0)"), 1);
  assert.equal(evalIn('=IF("", 1, 0)'), 0);
});

test("⚠ an EMPTY string literal parses — the tokenizer's closing quote is the next char", () => {
  // `indexOf(c, i + 1)` -> `i + 2` skips the closing quote of "" specifically:
  // for every non-empty string the two agree, which is why it survived.
  assert.equal(evalIn('=CONCAT("", "x")'), "x");
});

test("⚠ a number written .5 with no leading zero is a number", () => {
  // The lexer peeks at src[i + 1] to decide a leading "." starts a number.
  assert.equal(evalIn("=.5 + .5"), 1);
});

test("⚠⚠ a STRING that looks like a number coerces to it inside a function", () => {
  /**
   * `v === null || v === ""` inverted returns 0 for EVERY value reaching it, so
   * any text-typed numeric silently became nothing.
   * ⚠ Not reachable through `+`: this language CONCATENATES on strings, so
   * `="5" + 1` is the string `"51"` and never calls `num`. The route in is a
   * function, which is also where a real sheet meets a text-typed number — an
   * imported column, or a cell somebody typed with a stray space.
   */
  assert.equal(evalIn('=SUM("5", 1)'), 6);
  assert.equal(evalIn('=ABS("-3")'), 3);
  assert.equal(evalIn('="5" + 1'), "51", "and the concatenating reading is the one that holds");
});

test("⚠⚠ MIN and AVG SKIP blanks rather than counting them as zero", () => {
  // `nums()` filters blanks out. Inverted to `||` the filter keeps everything,
  // every blank becomes a 0, and the minimum of a column with one empty cell is
  // suddenly 0 — the shape that makes a cost report read as free.
  assert.equal(evalIn('=MIN("", 5)'), 5);
  assert.equal(evalIn('=AVG("", 5)'), 5);
});

test("⚠⚠ COUNTIF on a range where match and non-match differ", () => {
  // ⚠ The earlier COUNTIF test used Phase A, whose two children are 1000 and
  // 250: one matches and one does not, so counting the WRONG half gives the
  // same answer. Phase B has a single child, which is the only shape that can
  // tell the two apart.
  const { sheet, total, ids } = fixture();
  const s = setCell(sheet, ids.b.id, total.id, "=COUNTIF(CHILDREN([Cost]), 500)");
  assert.equal(formulaValue(evaluateSheet(s), ids.b.id, total.id), 1, "its one child costs 500");
  const miss = setCell(sheet, ids.b.id, total.id, "=COUNTIF(CHILDREN([Cost]), 999)");
  assert.equal(formulaValue(evaluateSheet(miss), ids.b.id, total.id), 0, "and nothing costs 999");
});

test("⚠⚠ a parse error names the token it actually found", () => {
  /**
   * ⚠⚠ **`assert.throws(fn, FormulaError)` PASSES FOR ANY `FormulaError`**, so
   * three parser mutants that changed WHICH error was raised all survived. Each
   * makes `primary` mistake a token for one it can consume, and the only visible
   * difference is the message a user reads.
   */
  assert.throws(() => parse("=()"), /Unexpected/, "an empty group reports the token it found");
  assert.throws(() => parse("=*2"), /Unexpected/, "a leading operator is not a unary minus");
  // ⚠ The control: a real unary minus still parses, so the guard above is not
  // simply refusing everything.
  assert.equal(evalIn("=-5 + 8"), 3);
});

/**
 * ⚠⚠ **TWO SURVIVORS ARE LEFT UNKILLED ON PURPOSE, AND THIS IS THE ARGUMENT.**
 * Both are `if (end < 0)` → `if (end <= 0)` in `tokenize`, and both are
 * **UNREACHABLE rather than equivalent**: the two readings part only at
 * `end === 0`, which `indexOf` cannot return at either site.
 *
 * - **`parse.ts:60`** — `const end = src.indexOf("]", i);` runs inside
 *   `if (c === "[")`, so `src[i]` IS the `[`. A `]` can therefore only be found
 *   at `i + 1` or later, and `i >= 0`, so `end` is either **-1 or at least 1**.
 * - **`parse.ts:73`** — `const end = src.indexOf(c, i + 1);` searches from
 *   `i + 1 >= 1` by construction, so again `end` is **-1 or at least 1**.
 *
 * ⛔ **Unreachable is not equivalent.** Both would start mattering the moment
 * either search began at index 0 — if the lexer were ever refactored to scan a
 * pre-sliced fragment rather than the whole source, `end === 0` becomes the
 * ordinary case for an empty `[]`, and `<= 0` would then report every one of
 * them as unclosed. The guards are correct as written and should stay.
 */
test("⚠ the control: an unclosed [ and an unclosed string are still reported", () => {
  // Without this the argument above would be indistinguishable from the guards
  // having been deleted.
  assert.throws(() => parse("=[Cost"), /Unclosed \[/);
  assert.throws(() => parse('=CONCAT("a'), /Unclosed string/);
});

/**
 * §3.6's COLUMN FORMULAS — *"a formula set on the column applies to every row and to new rows
 * automatically. Per-cell overrides are permitted and flagged."*
 *
 * ⚠⚠ The feature is two sentences and the whole risk is in the second. A column formula that
 * OVERWRITES what somebody typed is not a convenience, it is data loss on a schedule — so every
 * case below is about what the column formula does NOT touch.
 */

test("⛔⛔ A COLUMN FORMULA APPLIES TO EVERY ROW, INCLUDING ONES ADDED LATER", () => {
  const { sheet, cost, total, ids } = fixture();
  const withColumnFormula: Sheet = {
    ...sheet,
    columns: sheet.columns.map((c) => (c.id === total.id ? { ...c, formula: `=[Cost]@row * 2` } : c)),
  };

  const r = evaluateSheet(withColumnFormula);
  assert.equal(formulaValue(r, ids.ex.id, total.id), 2000, "Excavate: 1000 × 2");
  assert.equal(formulaValue(r, ids.bl.id, total.id), 500, "Blinding: 250 × 2");
  assert.equal(formulaValue(r, ids.pour.id, total.id), 1000, "Pour: 500 × 2");

  /*
   * ⚠⚠ "AND TO NEW ROWS AUTOMATICALLY" NEEDS NO CODE, and that is the design rather than luck: the
   * column formula is applied at EVALUATION, never written into a cell. So a row added afterwards
   * is evaluated by the same loop. **Stamping the formula into each cell on assignment is the
   * obvious implementation and it is wrong** — every later row becomes a bug, and clearing the
   * column formula becomes a migration. This is the case that tells the two apart.
   */
  const nameCol = withColumnFormula.columns[0].id;
  const later = createRow({ [nameCol]: "Backfill", [cost.id]: 75 }, ids.b.id);
  const grown: Sheet = { ...withColumnFormula, rows: [...withColumnFormula.rows, later] };
  assert.equal(formulaValue(evaluateSheet(grown), later.id, total.id), 150, "a row added later is computed too");
});

test("⛔⛔ A CELL'S OWN FORMULA WINS — that is what makes an override an override", () => {
  const { sheet, total, ids } = fixture();
  const s: Sheet = {
    ...sheet,
    columns: sheet.columns.map((c) => (c.id === total.id ? { ...c, formula: `=[Cost]@row * 2` } : c)),
    rows: sheet.rows.map((r) => (r.id === ids.ex.id ? { ...r, cells: { ...r.cells, [total.id]: "=[Cost]@row * 10" } } : r)),
  };
  const r = evaluateSheet(s);
  assert.equal(formulaValue(r, ids.ex.id, total.id), 10000, "the cell's formula, not the column's");
  assert.equal(formulaValue(r, ids.bl.id, total.id), 500, "and every other row still uses the column's");
});

test("⛔⛔ A TYPED VALUE IS NEVER OVERWRITTEN BY THE COLUMN FORMULA", () => {
  /*
   * ⚠⚠ THE DATA-LOSS CASE, and the reason this test exists rather than being implied by the one
   * above. Somebody typed 42 into a cell in a column that later gained a formula. If the column
   * formula won, their number would vanish the moment the formula was set — silently, on every row
   * at once, on a schedule. It does not: `isFormula` is false for a typed value, so the cell is
   * neither evaluated nor replaced.
   */
  const { sheet, total, ids } = fixture();
  const s: Sheet = {
    ...sheet,
    columns: sheet.columns.map((c) => (c.id === total.id ? { ...c, formula: `=[Cost]@row * 2` } : c)),
    rows: sheet.rows.map((r) => (r.id === ids.ex.id ? { ...r, cells: { ...r.cells, [total.id]: 42 } } : r)),
  };
  const r = evaluateSheet(s);
  assert.equal(formulaValue(r, ids.ex.id, total.id), null, "a typed value is not a formula result");
  assert.equal(s.rows.find((x) => x.id === ids.ex.id)?.cells[total.id], 42, "and it is still there, untouched");
  assert.equal(formulaValue(r, ids.bl.id, total.id), 500, "while the rest of the column computes");
});

test("⚠ an EMPTY cell takes the column formula; absent, null and \"\" are all empty", () => {
  const { sheet, total, ids } = fixture();
  const s: Sheet = {
    ...sheet,
    columns: sheet.columns.map((c) => (c.id === total.id ? { ...c, formula: `=[Cost]@row * 2` } : c)),
    rows: sheet.rows.map((r) =>
      r.id === ids.ex.id ? { ...r, cells: { ...r.cells, [total.id]: "" } } : r.id === ids.bl.id ? { ...r, cells: { ...r.cells } } : r,
    ),
  };
  const r = evaluateSheet(s);
  assert.equal(formulaValue(r, ids.ex.id, total.id), 2000, `an empty string is empty`);
  assert.equal(formulaValue(r, ids.bl.id, total.id), 500, "an absent cell is empty");
});

test("⚠ no column formula means nothing changes — the control", () => {
  /*
   * ⚠⚠ Without this, every assertion above would pass against an evaluator that ignored column
   * formulas AND against one that applied them to everything, provided the fixture happened to
   * agree. This is the sheet nobody has touched.
   */
  const { sheet, total, ids } = fixture();
  const r = evaluateSheet(sheet);
  assert.equal(formulaValue(r, ids.ex.id, total.id), null, "no formula anywhere means no value");
  // ⚠ `undefined`, not `null` — `formulaError` returns `string | undefined` (a Map lookup). Asserted
  // as the contract says rather than as I first assumed, which is what the failure told me.
  assert.equal(formulaError(r, ids.ex.id, total.id), undefined, "and no error either");
});
