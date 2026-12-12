/**
 * §3.8's rule list — add, move, delete, duplicate. Seven survivors in four
 * methods, and every one of them needs MORE THAN ONE RULE to be visible.
 *
 * ⚠⚠ **A list operation tested on a list of one is tested on the only input
 * where every wrong answer coincides with the right one.** That is what left
 * these alive, and the worst of them is not subtle:
 *
 * - **`deleteRule`'s filter inverted keeps ONLY the rule you deleted** and drops
 *   every other. On a one-rule sheet the result is an empty list either way.
 * - **`duplicateRule`'s `find` inverted copies a DIFFERENT rule.** With one rule
 *   there is no different rule to copy.
 * - **`moveRule`'s upper bound** differs from its mutant on exactly one input —
 *   the last rule moved DOWN — where the mutant swaps in an `undefined` and
 *   leaves a hole in the list.
 *
 * ⚠ Order is the semantics here (§3.5 resolves first-match-per-property), so the
 * assertions are on the ORDER of ids, never on the count.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createScheduleSheet } from "../model/factory";

const s = () => useSheetStore.getState();
const rules = () => s().sheet.formatRules;
const ids = () => rules().map((r) => r.id);
const names = () => rules().map((r) => r.name);

/** A sheet with `n` rules, in the order they were added. */
function seeded(n: number): string[] {
  useSheetStore.getState().setSheet({ ...createScheduleSheet("Programme"), formatRules: [] });
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(s().addRule());
  return out;
}

test("⚠ a new rule is named for the position it takes, counting from one", () => {
  seeded(0);
  s().addRule();
  assert.deepEqual(names(), ["Rule 1"], "the first rule is not Rule 1");
  s().addRule();
  assert.deepEqual(names(), ["Rule 1", "Rule 2"], "the second rule is not Rule 2");
});

test("⚠⚠ deleting one rule leaves every OTHER rule standing", () => {
  /**
   * ⚠ The assertion is the SURVIVORS, not the count. Inverted, the filter keeps
   * only the deleted rule — which on a one-rule fixture is the same empty list
   * the correct reading produces.
   */
  const [a, b, c] = seeded(3);
  s().deleteRule(b);
  assert.deepEqual(ids(), [a, c], "deleting one rule took the others with it");
});

test("⚠⚠ a duplicate copies the rule NAMED and lands directly below it", () => {
  /**
   * ⚠ Directly below, never at the end: order is the semantics, so a copy
   * appended to the bottom would be shadowed by the rule it came from and the
   * feature would appear to do nothing.
   */
  const [a, b, c] = seeded(3);
  s().updateRule(b, { name: "Delayed rows" });

  const copy = s().duplicateRule(b);
  assert.ok(copy, "no copy was made");
  assert.deepEqual(ids(), [a, b, copy, c], "the copy did not land directly below its original");
  assert.equal(rules()[2].name, "Delayed rows (copy)", "the copy is of a different rule");
  assert.equal(rules()[2].enabled, false, "the copy arrived enabled");
});

test("⚠⚠ the FIRST rule can be duplicated too", () => {
  /**
   * ⚠ `i < 0` and `i <= 0` differ on exactly one input: the rule at index 0.
   * Under the mutant `duplicateRule` still RETURNS an id, so a test that only
   * checks the return value passes while nothing was inserted.
   */
  const [a, b] = seeded(2);
  const copy = s().duplicateRule(a);
  assert.ok(copy);
  assert.deepEqual(ids(), [a, copy, b], "duplicating the first rule inserted nothing, or inserted it elsewhere");
});

test("⚠⚠ the LAST rule cannot be moved down — and the attempt leaves no hole", () => {
  /**
   * ⚠ `j >= length` and `j > length` differ on the index EQUAL to the count.
   * Past the bound the swap reads `next[j]`, which is `undefined`, and writes it
   * into the list — a rule list with a hole in it, which every consumer then
   * reads through.
   */
  const [a, b, c] = seeded(3);
  s().moveRule(c, 1);
  assert.deepEqual(ids(), [a, b, c], "moving the last rule down reordered or holed the list");
  assert.ok(rules().every(Boolean), "the list carries an undefined entry");
});

test("⚠ the control — a rule that CAN move does move, both ways", () => {
  const [a, b, c] = seeded(3);
  s().moveRule(b, 1);
  assert.deepEqual(ids(), [a, c, b], "a rule that could move down did not");
  s().moveRule(b, -1);
  assert.deepEqual(ids(), [a, b, c], "a rule that could move up did not");
});

test("⚠ the FIRST rule cannot be moved up", () => {
  const [a, b] = seeded(2);
  s().moveRule(a, -1);
  assert.deepEqual(ids(), [a, b]);
});
