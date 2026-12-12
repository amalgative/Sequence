/**
 * The three rules actions invariant 9 was missing.
 *
 * ⚠ The Rules panel wrote `name`, `condition`, `format` and `enabled`, and only
 * `enabled` had an action. So `rules.add` produced a rule matching every row and
 * doing nothing, with no way for an agent, a keybinding, the palette or an
 * automation to give it a condition, a colour or a name — three quarters of
 * §3.5 reachable only by clicking.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
  const id = useSheetStore.getState().addRule();
  useSheetStore.getState().updateRule(id, { name: "Delayed" });
  return id;
}

const rules = () => useSheetStore.getState().sheet.formatRules;
const run = (name: string, params: unknown) => conductor.dispatch(name, params);

test("rules.rename gives a rule a name, and refuses a blank one", async () => {
  reset();
  assert.equal((await run("rules.rename", { rule: "Delayed", name: "Near critical" })).ok, true);
  assert.equal(rules()[0].name, "Near critical");

  const blank = await run("rules.rename", { rule: "Near critical", name: "   " });
  assert.equal(blank.ok, true, "returns a reason rather than throwing");
  assert.match(String((blank as { result: { error: string } }).result.error), /needs a name/i);
  assert.equal(rules()[0].name, "Near critical", "a blank rename changed the name");
});

test("§3.5's own worked example is now expressible: two conditions with `and`", async () => {
  // "Total Float < 5d AND Critical = false" — the example the spec leads with,
  // and which nothing outside the panel could build.
  reset();
  const r = await run("rules.setCondition", {
    rule: "Delayed",
    combinator: "and",
    conditions: [
      { column: "Total float", op: "lessThan", value: 5 },
      { column: "Critical", op: "equals", value: false },
    ],
  });
  assert.equal(r.ok, true);
  assert.equal(rules()[0].condition.conditions.length, 2);
  assert.equal(rules()[0].condition.combinator, "and");
});

test("⚠ setting conditions REPLACES rather than appends", async () => {
  // A rule's conditions are one expression, not a list you add to. Appending
  // would silently narrow a rule every time the action was called.
  reset();
  await run("rules.setCondition", {
    rule: "Delayed",
    conditions: [{ column: "Total float", op: "lessThan", value: 5 }],
  });
  await run("rules.setCondition", {
    rule: "Delayed",
    conditions: [{ column: "Critical", op: "equals", value: true }],
  });
  assert.equal(rules()[0].condition.conditions.length, 1);
});

test("⚠ an unknown column is refused WHOLE, not applied in part", async () => {
  // Invariant 8. A rule built from three of four named columns matches rows
  // nobody asked for, silently.
  reset();
  const r = await run("rules.setCondition", {
    rule: "Delayed",
    conditions: [
      { column: "Total float", op: "lessThan", value: 5 },
      { column: "Nonexistent", op: "equals", value: 1 },
    ],
  });
  assert.match(String((r as { result: { error: string } }).result.error), /No such column/);
  assert.equal(rules()[0].condition.conditions.length, 0, "a refused call applied part of itself");
});

test("an empty condition list means every row, and says so", async () => {
  reset();
  const r = await run("rules.setCondition", { rule: "Delayed", conditions: [] });
  assert.equal((r as { result: { matchesEveryRow: boolean } }).result.matchesEveryRow, true);
});

test("rules.setFormat MERGES, and null CLEARS", async () => {
  // ⚠ The distinction is load-bearing: §3.5 resolves first-match-per-property,
  // so an ABSENT property lets a later rule win it while a stored one blocks it
  // forever. `undefined` in JSON is indistinguishable from "absent", so null is
  // the only way to say "stop setting this".
  reset();
  await run("rules.setFormat", { rule: "Delayed", background: "#c0392b", bold: true });
  assert.deepEqual(rules()[0].format, { background: "#c0392b", bold: true });

  await run("rules.setFormat", { rule: "Delayed", barHeight: 1.4 });
  assert.deepEqual(rules()[0].format, { background: "#c0392b", bold: true, barHeight: 1.4 });

  await run("rules.setFormat", { rule: "Delayed", bold: null });
  assert.deepEqual(rules()[0].format, { background: "#c0392b", barHeight: 1.4 });
  assert.ok(!("bold" in rules()[0].format), "clearing left the key behind");
});

test("setting nothing is refused rather than being a silent no-op", async () => {
  reset();
  const r = await run("rules.setFormat", { rule: "Delayed" });
  assert.match(String((r as { result: { error: string } }).result.error), /at least one property/i);
});

test("every rules action refuses an unknown rule by name", async () => {
  reset();
  for (const [name, params] of [
    ["rules.rename", { rule: "ghost", name: "x" }],
    ["rules.setCondition", { rule: "ghost", conditions: [] }],
    ["rules.setFormat", { rule: "ghost", bold: true }],
  ] as const) {
    const r = await run(name, params);
    assert.match(String((r as { result: { error: string } }).result.error), /No rule/, name);
  }
});

test("the new actions carry no guard — they are single-rule edits", () => {
  // §3.1: `none` covers every read and every single-row mutate. Guarding these
  // would make every colour change ask permission, which trains people to click
  // through the prompts that matter.
  for (const n of ["rules.rename", "rules.setCondition", "rules.setFormat"]) {
    assert.equal(conductor.list().find((a) => a.name === n)?.guard, "none", n);
  }
});
