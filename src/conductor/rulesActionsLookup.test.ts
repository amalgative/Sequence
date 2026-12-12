/**
 * §3.5 / §3.8's RULE ACTIONS — the id-or-name lookup, the positions, and the scope.
 *
 * ⚠⚠ **`find(x => x.id === ref) ?? find(x => x.name === ref)` IS A TWIN, AND IT
 * APPEARS SIX TIMES IN THIS FILE.** Rules, rule sets and columns are each looked
 * up that way — "names are what a person says", ids are what an agent holds — and
 * slice 2 of the `conductor/actions.ts` sweep left BOTH HALVES of several of them
 * alive. Inverting either half silently resolves to **a different object of the
 * same kind**, so the action succeeds, reports a plausible name, and edits the
 * wrong thing.
 *
 * ⛔⛔ **EVERY FIXTURE HERE HAS TWO OF WHATEVER IT LOOKS UP, AND THAT IS THE WHOLE
 * POINT.** With ONE rule in the sheet, `find(r => r.id !== ref)` returns
 * `undefined`, falls through to the name lookup, and gets the right answer
 * anyway — so a one-rule fixture passes under the mutant and proves nothing. The
 * inverted find has to have something WRONG to return.
 *
 * ⚠ And every lookup is exercised BY NAME AND BY ID, because the two halves are
 * independent: covering only one leaves the other free to be wrong, which is how
 * five of §7.3's optional-field spreads stayed unmeasured behind a sixth.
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
const errOf = (r: { ok: boolean; result?: unknown }) =>
  String((r.result as { error?: string } | undefined)?.error ?? "");

type Listed = { rules: { position: number; id: string; name: string; scope: unknown }[] };
const list = async () => ok<Listed>(await conductor.dispatch("rules.list", {}));

/** ⚠ TWO rules with distinct names and ids — a one-rule sheet cannot see an inverted find. */
async function twoRules() {
  useSheetStore.getState().setSheet(demoSheet());
  useRuleSetsStore.setState({ sets: [] });
  const a = ok<{ added: string }>(await conductor.dispatch("rules.add", { name: "Slipping" }));
  const b = ok<{ added: string }>(await conductor.dispatch("rules.add", { name: "Critical" }));
  assert.notEqual(a.added, b.added, "control: the two rules must be distinct");
  return { a: a.added, b: b.added };
}

test("⚠ the fixture really has two rules, in the order they were added", async () => {
  const { a, b } = await twoRules();
  const l = await list();
  assert.deepEqual(l.rules.map((r) => r.id), [a, b]);
  assert.deepEqual(l.rules.map((r) => r.name), ["Slipping", "Critical"]);
});

// ---------------------------------------------------------------------------
// `rules.list` — position and scope.
// ---------------------------------------------------------------------------

test("⚠⚠ positions are numbered from ONE — order IS the semantics in §3.5", async () => {
  // First match wins per property, so a position that is off by one is a rule
  // list that describes a precedence the sheet does not have.
  await twoRules();
  const l = await list();
  assert.deepEqual(l.rules.map((r) => r.position), [1, 2]);
});

test("⚠⚠ an unscoped rule reports `whole row`; a scoped one reports its COLUMN NAMES", async () => {
  // ⚠ Both sides. `columnIds.length === 0` inverted swaps them, and a test that
  // only ever looked at one kind of rule cannot tell.
  const { a } = await twoRules();
  const before = await list();
  assert.equal(before.rules[0].scope, "whole row", "a fresh rule is not scoped to the whole row");

  ok(await conductor.dispatch("rules.scope", { rule: a, columns: ["Owner"] }));
  const after = await list();
  // ⚠⚠ The NAME, not the id. `columns.find(c => c.id === id)` inverted returns a
  // DIFFERENT column of this sheet — demoSheet has eight, so there is plenty for
  // it to be wrong with — and the rule would report scoping nobody asked for.
  assert.deepEqual(after.rules[0].scope, ["Owner"], "the scope names the wrong column");
});

// ---------------------------------------------------------------------------
// `rules.scope` — the column lookup twin, and what it reports back.
// ---------------------------------------------------------------------------

test("⚠⚠ a column resolves BY NAME and BY ID to the SAME column — both halves of the twin", async () => {
  const { a, b } = await twoRules();
  const cols = useSheetStore.getState().sheet.columns;
  const owner = cols.find((c) => c.name === "Owner")!;
  assert.ok(cols.length > 2, "control: several columns, or an inverted find has nothing wrong to return");

  ok(await conductor.dispatch("rules.scope", { rule: a, columns: [owner.name] }));
  ok(await conductor.dispatch("rules.scope", { rule: b, columns: [String(owner.id)] }));

  const l = await list();
  assert.deepEqual(l.rules[0].scope, ["Owner"], "lookup by NAME landed on the wrong column");
  assert.deepEqual(l.rules[1].scope, ["Owner"], "lookup by ID landed on the wrong column");
});

test("⚠ `scopedTo` reports `whole row` for none and a COUNT for some", async () => {
  const { a } = await twoRules();
  const some = ok<{ scopedTo: unknown }>(
    await conductor.dispatch("rules.scope", { rule: a, columns: ["Owner", "Duration"] }),
  );
  assert.equal(some.scopedTo, 2);

  const none = ok<{ scopedTo: unknown }>(
    await conductor.dispatch("rules.scope", { rule: a, columns: [] }),
  );
  assert.equal(none.scopedTo, "whole row");
});

test("⚠ an unknown column is refused WHOLE, not applied in part", async () => {
  // invariant 8 — scoping to three of four named columns silently is how a rule
  // ends up styling less than the author asked for with nothing to say so.
  const { a } = await twoRules();
  const r = await conductor.dispatch("rules.scope", { rule: a, columns: ["Owner", "Nonesuch"] });
  assert.match(errOf(r), /No such column/i);
  const l = await list();
  assert.equal(l.rules[0].scope, "whole row", "the good half of a refused scope was applied anyway");
});

// ---------------------------------------------------------------------------
// `rules.move` — the direction, and the position it reports.
// ---------------------------------------------------------------------------

test("⚠⚠ `up` moves a rule UP, and the reported position is where it actually landed", async () => {
  // ⚠ Asserted against the LIST as well as the return, because the return
  // computes the position itself: a direction that moved the wrong way and a
  // position that was reported wrongly would agree with each other.
  const { a, b } = await twoRules();
  const moved = ok<{ rule: string; position: number }>(
    await conductor.dispatch("rules.move", { rule: "Critical", direction: "up" }),
  );
  assert.equal(moved.rule, "Critical");
  assert.equal(moved.position, 1, "moving up did not report position 1");

  const l = await list();
  assert.deepEqual(l.rules.map((r) => r.id), [b, a], "`up` did not actually move the rule up");
  assert.equal(l.rules[0].name, "Critical");
});

test("⚠ and `down` is the other half of the twin", async () => {
  const { a, b } = await twoRules();
  const moved = ok<{ position: number }>(
    await conductor.dispatch("rules.move", { rule: "Slipping", direction: "down" }),
  );
  assert.equal(moved.position, 2, "moving down did not report position 2");
  const l = await list();
  assert.deepEqual(l.rules.map((r) => r.id), [b, a], "`down` did not actually move the rule down");
});

// ---------------------------------------------------------------------------
// §18.4's rule SETS — the same twin again, on a different store.
// ---------------------------------------------------------------------------

test("⚠⚠ saving with no rules is refused; with rules it saves — both sides of the guard", async () => {
  useSheetStore.getState().setSheet(demoSheet());
  useRuleSetsStore.setState({ sets: [] });
  const empty = await conductor.dispatch("rules.saveSet", { name: "House style" });
  assert.match(errOf(empty), /no rules/i, "an empty rule list was saved as a standard");

  await twoRules();
  const saved = ok<{ saved: string; rules: number }>(
    await conductor.dispatch("rules.saveSet", { name: "House style" }),
  );
  assert.equal(saved.saved, "House style");
  assert.equal(saved.rules, 2, "the standard did not capture both rules");
});

test("⚠⚠ a STANDARD resolves by name and by id to the same one — two sets, so a wrong find is visible", async () => {
  await twoRules();
  const one = ok<{ id: string }>(await conductor.dispatch("rules.saveSet", { name: "House style" }));
  const two = ok<{ id: string }>(await conductor.dispatch("rules.saveSet", { name: "Client style" }));
  assert.notEqual(one.id, two.id, "control: two distinct standards");

  // By NAME.
  const byName = ok<{ deleted: string }>(await conductor.dispatch("rules.deleteSet", { set: "Client style" }));
  assert.equal(byName.deleted, "Client style", "deleting by name removed the wrong standard");
  let sets = ok<{ sets: { id: string }[] }>(await conductor.dispatch("rules.listSets", {}));
  assert.deepEqual(sets.sets.map((s) => s.id), [one.id], "the wrong standard was removed");

  // By ID — restore a second one first so there is again something wrong to find.
  const three = ok<{ id: string }>(await conductor.dispatch("rules.saveSet", { name: "Client style" }));
  const byId = ok<{ deleted: string }>(await conductor.dispatch("rules.deleteSet", { set: three.id }));
  assert.equal(byId.deleted, "Client style", "deleting by id removed the wrong standard");
  sets = ok<{ sets: { id: string }[] }>(await conductor.dispatch("rules.listSets", {}));
  assert.deepEqual(sets.sets.map((s) => s.id), [one.id], "the wrong standard was removed");
});
