/**
 * §3.8's SHADOW REPORTING — "which property is dead, and which rule won it".
 *
 * > §3.8: *"**Which rule won**, per property, for any row — the same question §4.9
 * > answers for dates. 'Why is this row amber' must have an answer that names a
 * > rule."*
 *
 * ⚠⚠ **The whole feature was unmeasured, and it is the one that answers a
 * question a person actually asks.** `rules.list` reports, per rule, every
 * property it sets that NEVER wins anywhere and what beat it; `rules.applySet`
 * reports how many arriving rules landed doing nothing at all. Slice 2 of the
 * `conductor/actions.ts` sweep left seven mutants alive across the two, and every
 * one of them needs the same thing to see it: **a sheet where one rule really is
 * shadowed by another.** A fixture of independent rules cannot fail any of them.
 *
 * ⛔⛔ **THE COUNT ALONE IS NOT ENOUGH, AND THAT DECIDES THE FIXTURE.** The
 * `fullyShadowed` filter is `props > 0 && shadowedCount === props`, and inverting
 * the second half counts the rules that are NOT shadowed. On a fixture with one
 * shadowed rule and one unshadowed one **both readings return 1** — the guard
 * passes while measuring the opposite of what it claims. So the fixture below has
 * **TWO shadowed, one unshadowed, and one that sets nothing at all**, which makes
 * the three readings 2, 1 and 3 respectively.
 *
 * ⚠ The rule that sets NOTHING is there for the other two mutants. `props > 0`
 * exists solely to exclude it: weaken it to `>= 0`, or change the `&&` to `||`,
 * and **a rule painting nothing counts as fully shadowed** — the standard reports
 * itself dead on arrival because one of its rules was empty.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useRuleSetsStore } from "../state/ruleSetsStore";
import { demoSheet } from "../model/factory";

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r as { error?: unknown }).error)}`);
  return r.result as T;
};

type Listed = {
  rules: { name: string; sets: string[]; shadowed: Record<string, string> }[];
};
const list = async () => ok<Listed>(await conductor.dispatch("rules.list", {}));

/**
 * A standard of four rules: two painting the SAME property, one painting a
 * different one, and one painting nothing.
 *
 * ⚠ A fresh rule has no conditions, which §3.5 makes match EVERY row — so every
 * rule here contends with every other and the shadowing is real rather than an
 * artefact of which rows happen to match.
 */
async function saveStandard(name: string) {
  useSheetStore.getState().setSheet(demoSheet());
  ok(await conductor.dispatch("rules.add", { name: "Dup one" }));
  ok(await conductor.dispatch("rules.setFormat", { rule: "Dup one", background: "#f5b301" }));
  ok(await conductor.dispatch("rules.add", { name: "Dup two" }));
  ok(await conductor.dispatch("rules.setFormat", { rule: "Dup two", background: "#b3f501" }));
  ok(await conductor.dispatch("rules.add", { name: "Bolder" }));
  ok(await conductor.dispatch("rules.setFormat", { rule: "Bolder", bold: true }));
  ok(await conductor.dispatch("rules.add", { name: "Paints nothing" }));
  return ok<{ id: string; rules: number }>(await conductor.dispatch("rules.saveSet", { name }));
}

/** A sheet carrying ONE rule that already paints `background` on every row. */
async function sheetWithBase() {
  useSheetStore.getState().setSheet(demoSheet());
  ok(await conductor.dispatch("rules.add", { name: "Base" }));
  ok(await conductor.dispatch("rules.setFormat", { rule: "Base", background: "#123456" }));
}

test("⚠ the standard really is four rules, one of which paints nothing", async () => {
  useRuleSetsStore.setState({ sets: [] });
  const saved = await saveStandard("Standard");
  assert.equal(saved.rules, 4, "the standard did not capture four rules");

  const l = await list();
  assert.deepEqual(l.rules.map((r) => r.name), ["Dup one", "Dup two", "Bolder", "Paints nothing"]);
  assert.deepEqual(l.rules.find((r) => r.name === "Paints nothing")!.sets, [],
    "the empty rule paints something — the `props > 0` guard below would then be blind");
});

// ---------------------------------------------------------------------------
// `rules.list` — WHICH RULE WON.
// ---------------------------------------------------------------------------

test("⚠⚠ a shadowed property NAMES the rule that beat it — §3.8's whole point", async () => {
  useRuleSetsStore.setState({ sets: [] });
  await saveStandard("Standard");
  await sheetWithBase();
  ok(await conductor.dispatch("rules.applySet", { set: "Standard" }));

  const l = await list();
  const dup = l.rules.find((r) => r.name === "Dup one")!;
  assert.ok(dup, "the standard's rules did not arrive");

  // ⚠⚠ The NAME of the winning rule, literally. Two mutants live on this line and
  // each produces a different wrong answer: one reports every winner as
  // "nothing — its columns are not on this sheet" (the UNSCOPED branch firing for
  // ordinary rule ids), and the other looks the winner up by inequality and comes
  // back with a DIFFERENT RULE'S NAME — a plausible sentence naming the wrong rule,
  // which is worse than no answer at all.
  assert.deepEqual(
    dup.shadowed,
    { background: "Base" },
    "the shadowed property did not name the sheet's own rule as the winner",
  );

  // ⚠ The unshadowed rule reports nothing shadowed — the other side of the same
  // report, so "names a winner" cannot be satisfied by naming one everywhere.
  const bolder = l.rules.find((r) => r.name === "Bolder")!;
  assert.deepEqual(bolder.shadowed, {}, "an unshadowed rule reported a winner");
});

// ---------------------------------------------------------------------------
// `rules.applySet` — how much of the standard landed doing nothing.
// ---------------------------------------------------------------------------

test("⚠⚠ `fullyShadowed` counts the SHADOWED rules, and a rule painting nothing is not one", async () => {
  // ⚠⚠ The three readings of this filter give 2, 1 and 3 on this fixture, which
  // is the only reason the assertion below can tell them apart:
  //   as written  — Dup one and Dup two          = 2
  //   `===`→`!==` — Bolder alone                 = 1
  //   `&&`→`||`   — everything, empty rule too   = 4
  //   `>0`→`>=0`  — the shadowed pair plus empty = 3
  useRuleSetsStore.setState({ sets: [] });
  await saveStandard("Standard");
  await sheetWithBase();

  const r = ok<{ applied: string; added: number; position: string; fullyShadowed: number; note?: string }>(
    await conductor.dispatch("rules.applySet", { set: "Standard" }),
  );

  assert.equal(r.applied, "Standard");
  assert.equal(r.added, 4);
  assert.equal(r.fullyShadowed, 2, "the count is not the two rules whose only property was already taken");
  assert.match(String(r.note), /2 of 4/, "the note does not report the shortfall it measured");
});

test("⚠⚠ the arrivals are numbered from where they LANDED — appended, lowest precedence", async () => {
  // §3.8: a standard is ADDED at the end rather than replacing the sheet's rules,
  // "a sheet that silently lost its own formatting on import would be the worst
  // possible outcome of a helpful act". So the range must start after the rules
  // that were already there — one, here — and an off-by-one sends a reader to the
  // wrong row of their own rule list.
  useRuleSetsStore.setState({ sets: [] });
  await saveStandard("Standard");
  await sheetWithBase();

  const r = ok<{ position: string }>(await conductor.dispatch("rules.applySet", { set: "Standard" }));
  assert.equal(r.position, "2–5", "the reported position is not where the arrivals actually landed");

  const l = await list();
  assert.equal(l.rules.length, 5);
  assert.equal(l.rules[1].name, "Dup one", "position 2 is not the first arrival");
  assert.equal(l.rules[4].name, "Paints nothing", "position 5 is not the last arrival");
});

test("⛔⛔ a standard that shadows NOTHING carries NO note — silence is the report", async () => {
  // ⚠⚠ `fullyShadowed.length > 0 ? note : undefined`. Weakened to `>= 0` the note
  // is ALWAYS present, so a standard that applied perfectly announces
  // "0 of 1 arrived with every property already set by an earlier rule — reorder
  // them to take effect." §3.8 surfaces the shortfall precisely so that a silent
  // result means there was none; a note that always fires makes every successful
  // apply look like a failed one.
  useRuleSetsStore.setState({ sets: [] });
  useSheetStore.getState().setSheet(demoSheet());
  ok(await conductor.dispatch("rules.add", { name: "Only rule" }));
  ok(await conductor.dispatch("rules.setFormat", { rule: "Only rule", bold: true }));
  ok(await conductor.dispatch("rules.saveSet", { name: "Minimal" }));

  // A sheet with NO rules of its own — nothing for the arrival to be shadowed by.
  useSheetStore.getState().setSheet(demoSheet());
  const r = ok<{ added: number; fullyShadowed: number; note?: string }>(
    await conductor.dispatch("rules.applySet", { set: "Minimal" }),
  );

  assert.equal(r.added, 1);
  assert.equal(r.fullyShadowed, 0, "control: nothing should be shadowed here, or the note test proves nothing");
  assert.equal(r.note, undefined, "a standard that shadowed nothing still reported a shortfall");
});
