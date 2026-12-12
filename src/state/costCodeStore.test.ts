/**
 * §8.3's chart of cost codes — **the writers, which nothing exercised.**
 *
 * ⚠⚠ **FIVE MUTANTS SURVIVED HERE IN SWEEP FOURTEEN AND ALL FIVE ARE THE SAME
 * OMISSION**: nothing asserted that a write touched the RIGHT ROW. `update`
 * mutated to patch every row EXCEPT its target, `remove` to delete everything
 * except the target, `find` to return the wrong code, and the self-parent guard
 * inverted so that the only cycle a person actually makes — dragging a code onto
 * itself — is the one case allowed. The whole suite stayed green for each.
 *
 * ⚠⚠ **`state/` HAS THE HIGHEST TEST-TO-SOURCE RATIO OF ANY UNSWEPT DIRECTORY
 * (0.93) AND RETURNED 39%, the second-worst rate in this record.** The ratio
 * measures how much test code exists, not what it asserts. **What this directory
 * tests is the pure parsing and the interesting event paths; what it does not
 * test is that a CRUD writer touched the row it was given.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useCostCodeStore } from "./costCodeStore";
import type { CostCode } from "../model/costCode";

function reset(): void {
  useCostCodeStore.setState({ codes: [] });
}
const codes = () => useCostCodeStore.getState().codes;
const byId = (id: string) => codes().find((c) => c.id === id);

/** Three siblings, so "the right one" is a question with a wrong answer. */
function three(): [CostCode, CostCode, CostCode] {
  reset();
  const s = useCostCodeStore.getState();
  return [s.add("01", "Preliminaries"), s.add("02", "Substructure"), s.add("03", "Frame")];
}

test("⚠ the fixture has THREE codes — with one, every wrong row is the right row", () => {
  // The trap that makes a CRUD test vacuous: `map(c => c.id !== id ? patch : c)`
  // over a single-element array patches nothing and reads as a no-op, which is
  // indistinguishable from a correct update that changed nothing visible.
  const [a, b, c] = three();
  assert.equal(codes().length, 3);
  assert.equal(new Set([a.id, b.id, c.id]).size, 3, "the fixture minted a duplicate id");
});

test("⛔⛔ UPDATE touches the named code and leaves its siblings alone", () => {
  const [a, b, c] = three();
  assert.equal(useCostCodeStore.getState().update({ ...b, name: "Groundworks" }), true);
  assert.equal(byId(b.id)?.name, "Groundworks", "the update did not land on its target");
  assert.equal(byId(a.id)?.name, "Preliminaries", "a sibling was rewritten");
  assert.equal(byId(c.id)?.name, "Frame", "a sibling was rewritten");
});

test("⛔⛔ REMOVE takes the named code and leaves its siblings alone", () => {
  const [a, b, c] = three();
  useCostCodeStore.getState().remove(b.id);
  assert.deepEqual(
    codes().map((x) => x.id).sort(),
    [a.id, c.id].sort(),
    "remove kept the wrong rows",
  );
});

test("⛔⛔ removing a heading RE-PARENTS its children rather than deleting them", () => {
  /**
   * ⚠ The store's own rule: *"Deleting a branch of a chart of accounts because
   * its heading went is the kind of data loss nobody expects from removing one
   * row."* Two mutants reach it — `find(c => c.id !== id)` picks the WRONG code
   * to inherit from, and `map(c => c.parentId !== id ...)` re-parents every
   * code that was NOT a child.
   */
  reset();
  const s = useCostCodeStore.getState();
  const top = s.add("01", "Substructure");
  const mid = s.add("01.1", "Excavation", top.id);
  const leaf = s.add("01.1.1", "Dig", mid.id);
  const other = s.add("02", "Frame");

  useCostCodeStore.getState().remove(mid.id);
  assert.equal(byId(mid.id), undefined, "the removed code is still there");
  assert.equal(byId(leaf.id)?.parentId, top.id, "the child was not re-parented to the removed code's parent");
  assert.equal(byId(other.id)?.parentId, null, "an unrelated code was re-parented");
  assert.equal(byId(top.id)?.parentId, null, "the surviving parent was re-parented");
});

test("⛔ a code may not be its OWN parent — the cycle a person actually makes", () => {
  // `parentId === id` inverted refuses every LEGITIMATE parent and allows the
  // single illegitimate one, which is the guard doing precisely the opposite of
  // its job while the suite stays green.
  const [a, b] = three();
  assert.equal(useCostCodeStore.getState().update({ ...a, parentId: a.id }), false, "a code became its own parent");
  assert.equal(byId(a.id)?.parentId, null, "the refused update was applied anyway");
  // The control: an ordinary re-parent is accepted.
  assert.equal(useCostCodeStore.getState().update({ ...a, parentId: b.id }), true);
  assert.equal(byId(a.id)?.parentId, b.id);
});
