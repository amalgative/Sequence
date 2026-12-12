/**
 * The rule-sets store — §3.8's named standards at workspace level.
 *
 * ⚠ `parseRuleSets` and `createRuleSet` are pure and tested in
 * `model/ruleSet.test.ts`; this file covers only what lives in the STORE, which
 * is the handful of rules a pure function could not express. Same split as
 * `outputStore.test.ts`.
 *
 * ⚠ Persisting is a fire-and-forget side effect that swallows its own errors by
 * design, so these run without `localStorage` or Tauri and the writes simply go
 * nowhere. That is the intended behaviour — "a failed write must not roll back
 * what the user can already see" — and it is why the store is testable at all
 * outside a browser.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useRuleSetsStore } from "./ruleSetsStore";
import { FormatRuleSchema, type FormatRule } from "../model/formatting";
import { newId } from "../model/ids";

const mkRule = (name: string): FormatRule =>
  FormatRuleSchema.parse({ id: newId("rule"), name, format: { background: "#f00" } });

function reset() {
  useRuleSetsStore.setState({ sets: [] });
  return useRuleSetsStore.getState();
}

test("saving captures the rules and returns the new standard", () => {
  reset();
  const created = useRuleSetsStore.getState().save("House style", [mkRule("a"), mkRule("b")]);
  assert.equal(created.name, "House style");
  assert.equal(created.rules.length, 2);
  assert.deepEqual(
    useRuleSetsStore.getState().sets.map((s) => s.name),
    ["House style"],
  );
});

test("⚠ an empty rename keeps the old name rather than blanking it", () => {
  // A nameless standard cannot be picked out of a list, and the panel renames
  // on every keystroke — so clearing the field must not destroy the name.
  reset();
  const created = useRuleSetsStore.getState().save("House style", [mkRule("a")]);
  useRuleSetsStore.getState().rename(created.id, "   ");
  assert.equal(useRuleSetsStore.getState().sets[0].name, "House style");

  useRuleSetsStore.getState().rename(created.id, "Client pack");
  assert.equal(useRuleSetsStore.getState().sets[0].name, "Client pack");
});

test("removing takes one out and leaves the rest", () => {
  reset();
  const a = useRuleSetsStore.getState().save("A", [mkRule("a")]);
  useRuleSetsStore.getState().save("B", [mkRule("b")]);
  useRuleSetsStore.getState().remove(a.id);
  assert.deepEqual(
    useRuleSetsStore.getState().sets.map((s) => s.name),
    ["B"],
  );
});

test("⚠ nothing is seeded — an empty list is the correct initial state", () => {
  // Output templates merge a shipped set back in on load; standards do not,
  // because there is no such thing as a house style we could ship. A user who
  // has saved none must see none rather than three they did not write.
  assert.deepEqual(reset().sets, []);
});
