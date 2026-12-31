import { test } from "node:test";
import assert from "node:assert/strict";
import { compareCondition, FormatRuleSchema } from "./formatting";
import { BUILTIN_NAMED_STYLES, mergeNamedStyles, NamedStyleSchema } from "./namedStyle";
import { RULE_RECIPES, buildRulePatchFromRecipe, formatRuleSentence } from "./formattingRecipes";
import { createColumn } from "./factory";

test("compareCondition evaluates numeric >= and <=", () => {
  assert.equal(compareCondition(10, "greaterOrEqual", 10, "number"), true);
  assert.equal(compareCondition(9, "greaterOrEqual", 10, "number"), false);
  assert.equal(compareCondition(10, "lessOrEqual", 10, "number"), true);
  assert.equal(compareCondition(11, "lessOrEqual", 10, "number"), false);
  assert.equal(compareCondition(15, "between", [10, 20], "number"), true);
  assert.equal(compareCondition(25, "between", [10, 20], "number"), false);
});

test("compareCondition evaluates date & time-relative operators using todayIso", () => {
  const today = "2026-06-10"; // Wednesday
  assert.equal(compareCondition("2026-06-08", "isBefore", "2026-06-10", "date", today), true);
  assert.equal(compareCondition("2026-06-12", "isAfter", "2026-06-10", "date", today), true);
  assert.equal(compareCondition("2026-06-10", "isToday", undefined, "date", today), true);
  assert.equal(compareCondition("2026-06-09", "isToday", undefined, "date", today), false);

  assert.equal(compareCondition("2026-06-09", "isInPast", undefined, "date", today), true);
  assert.equal(compareCondition("2026-06-10", "isInPast", undefined, "date", today), false);
  assert.equal(compareCondition("2026-06-11", "isInFuture", undefined, "date", today), true);

  assert.equal(compareCondition("2026-06-17", "isInNextDays", 7, "date", today), true);
  assert.equal(compareCondition("2026-06-18", "isInNextDays", 7, "date", today), false);
  assert.equal(compareCondition("2026-06-03", "isInLastDays", 7, "date", today), true);
  assert.equal(compareCondition("2026-06-02", "isInLastDays", 7, "date", today), false);

  // ISO Monday..Sunday week containing Wednesday 2026-06-10 is 2026-06-08..2026-06-14
  assert.equal(compareCondition("2026-06-07", "isThisWeek", undefined, "date", today), false);
  assert.equal(compareCondition("2026-06-08", "isThisWeek", undefined, "date", today), true);
  assert.equal(compareCondition("2026-06-14", "isThisWeek", undefined, "date", today), true);
  assert.equal(compareCondition("2026-06-15", "isThisWeek", undefined, "date", today), false);

  assert.equal(compareCondition("2026-06-12", "between", ["2026-06-01", "2026-06-30"], "date", today), true);
  assert.equal(compareCondition("2026-07-01", "between", ["2026-06-01", "2026-06-30"], "date", today), false);
});

test("BUILTIN_NAMED_STYLES validate and mergeNamedStyles lets sheet styles override", () => {
  assert.ok(BUILTIN_NAMED_STYLES.length >= 6);
  for (const s of BUILTIN_NAMED_STYLES) {
    assert.doesNotThrow(() => NamedStyleSchema.parse(s));
  }
  const merged = mergeNamedStyles([
    { ...BUILTIN_NAMED_STYLES[0]!, name: "Custom Override", category: "Custom" },
    { id: "style_user_1", name: "User One", description: "", category: "Custom", format: { bold: true } },
  ]);
  assert.equal(merged.length, BUILTIN_NAMED_STYLES.length + 1);
  assert.equal(merged[0]!.name, "Custom Override");
  assert.equal(merged[1]!.id, "style_user_1");
});

test("RULE_RECIPES build valid rule patches and readable formatRuleSentence descriptions", () => {
  const cols = [
    { ...createColumn("Start", "date"), system: "start" as const },
    { ...createColumn("Finish", "date"), system: "finish" as const },
    { ...createColumn("% Complete", "percent"), system: "percentCompleteDuration" as const },
    { ...createColumn("Critical", "checkbox"), system: "critical" as const },
  ];
  const colNames = new Map(cols.map((c) => [String(c.id), c.name]));

  const overdue = RULE_RECIPES.find((r) => r.id === "overdue")!;
  const patch = buildRulePatchFromRecipe(overdue, cols);
  assert.equal(patch.name, "Overdue tasks");
  assert.equal(patch.condition.conditions.length, 2);

  const rule = FormatRuleSchema.parse({
    id: "rul_test_1",
    name: patch.name,
    condition: patch.condition,
    format: patch.format,
  });
  const sentence = formatRuleSentence(rule, (id) => colNames.get(id));
  assert.match(sentence, /When Finish is in the past AND % Complete < 100 → apply to whole row & bar/);

  const workbookCols = [
    createColumn("Description", "text"),
    createColumn("Drift Status", "text"),
    createColumn("Drift %", "percent"),
    createColumn("% Complete", "percent"),
    createColumn("Reconciled Qty", "number"),
  ];
  const driftRecipe = RULE_RECIPES.find((r) => r.id === "quantity_drifted")!;
  const driftPatch = buildRulePatchFromRecipe(driftRecipe, workbookCols);
  assert.equal(driftPatch.condition.combinator, "or");
  assert.equal(driftPatch.condition.conditions.length, 2);

  const billedRecipe = RULE_RECIPES.find((r) => r.id === "fully_billed")!;
  const billedPatch = buildRulePatchFromRecipe(billedRecipe, workbookCols);
  assert.equal(billedPatch.name, "100% billed lines");
  assert.equal(billedPatch.condition.conditions[0]?.value, 100);
});
