import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn } from "../../model/factory";
import { analyzeFormulaDraft, applyFormulaCompletion } from "./FormulaAutocomplete";

test("analyzeFormulaDraft suggests function names, column names, and active signature hints", () => {
  const cols = [createColumn("Task Name", "text"), createColumn("Duration", "duration"), createColumn("Finish", "date")];

  const fn = analyzeFormulaDraft("=TO", cols);
  assert.equal(fn?.mode, "fn");
  if (fn?.mode === "fn") {
    assert.ok(fn.items.some((f) => f.name === "TODAY"));
    assert.equal(applyFormulaCompletion("=TO", "fn", fn.prefix, "TODAY"), "=TODAY(");
  }

  const col = analyzeFormulaDraft("=SUM([Dur", cols);
  assert.equal(col?.mode, "col");
  if (col?.mode === "col") {
    assert.equal(col.items[0]!.name, "Duration");
    assert.equal(applyFormulaCompletion("=SUM([Dur", "col", col.prefix, "Duration"), "=SUM([Duration]");
  }

  const hint = analyzeFormulaDraft("=WORKDAY(", cols);
  assert.equal(hint?.mode, "hint");
  if (hint?.mode === "hint") {
    assert.equal(hint.activeFn.name, "WORKDAY");
  }
});
