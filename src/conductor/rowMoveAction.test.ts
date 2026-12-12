/**
 * §3.3's `row.move` AS AN ACTION — the exclusivity refine and the three-way
 * target the handler builds from it.
 *
 * ⚠⚠ **This is the half of a twin that was never covered.** `moveRowTo` — the
 * STORE verb — has had ordering-shaped tests since §3.3 landed, and every one of
 * them calls `moveRowTo` DIRECTLY with a `RowMoveTarget` already built. Nothing
 * exercised the action that builds that target from three optional params, so
 * the whole translation layer was unmeasured: the sweep of `conductor/actions.ts`
 * left four mutants alive there, and they decide WHERE A ROW LANDS.
 *
 * ⚠⚠ **The refine is a guard over THREE identities, so there is a fixture PER
 * TERM.** Inverting any single term changes which calls are accepted, and a test
 * that only ever passed `beforeRowId` would read as covering a rule it never
 * touched on two of its three sides. Both halves are asserted: exactly one anchor
 * is ACCEPTED, and zero or two are REFUSED.
 *
 * ⚠ The landing assertions are about ORDER AND PARENT, never about the target
 * object. Asserting the shape handed to `moveRowTo` would restate the handler;
 * a row that ends up in the wrong place is the defect these mutants describe.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import type { DispatchResult } from "./conductor";
import { useSheetStore } from "../store/sheetStore";

/** A phase with two children, then two loose rows — `sheetStore.test.ts`'s shape. */
function phaseFixture() {
  useSheetStore.getState().newSheet();
  const s = () => useSheetStore.getState();
  const a = s().addRow(); //  phase A
  const b = s().addRow(a); //  becomes A's child
  s().indent(b);
  const c = s().addRow(b); //  joins b under A
  const d = s().addRow(a); //  loose row after A's subtree
  const e = s().addRow(d); //  another loose row
  return { a: String(a), b: String(b), c: String(c), d: String(d), e: String(e) };
}

/**
 * The dispatch error, if there was one.
 *
 * ⚠ Read through this rather than `r.error` inline: `assert.equal(r.ok, true, msg)`
 * evaluates `msg` as an ARGUMENT, before its own assertion signature has narrowed
 * `r` to a branch that has an `error` at all.
 */
const why = (r: DispatchResult) => (r.ok ? "" : r.error);

const order = (): string[] => useSheetStore.getState().sheet.rows.map((r) => String(r.id));
const parentOf = (id: string) =>
  useSheetStore.getState().sheet.rows.find((r) => String(r.id) === id)!.parentId;

// ---------------------------------------------------------------------------
// The refine — "exactly one of beforeRowId, afterRowId or endOfRowId".
// ---------------------------------------------------------------------------

test("⚠⚠ each anchor ALONE is accepted — one fixture per term of the refine", async () => {
  // ⚠ A single term inverted inside the refine turns a one-anchor call into a
  // two-anchor one and refuses it. Only a call naming THAT term alone can see it,
  // which is why this is four dispatches on four fresh fixtures and not one.
  const accepts = async (label: string, anchor: (f: ReturnType<typeof phaseFixture>) => Record<string, unknown>) => {
    const f = phaseFixture();
    const r = await conductor.dispatch("row.move", { rowId: f.e, ...anchor(f) });
    assert.equal(r.ok, true, `${label} alone was refused: ${why(r)}`);
  };

  await accepts("beforeRowId", (f) => ({ beforeRowId: f.b }));
  await accepts("afterRowId", (f) => ({ afterRowId: f.a }));
  await accepts("endOfRowId", (f) => ({ endOfRowId: f.a }));
  await accepts("endOfRowId: null", () => ({ endOfRowId: null }));
});

test("⚠⚠ ZERO anchors and TWO anchors are both refused — the other half of the rule", async () => {
  // ⚠ Without this half, inverting `.length === 1` to `!== 1` leaves the action
  // accepting exactly the calls it exists to reject and rejecting the rest, and
  // the accepted-side test above cannot tell.
  const f = phaseFixture();

  const none = await conductor.dispatch("row.move", { rowId: f.e });
  assert.equal(none.ok, false, "a move with no destination at all was accepted");
  assert.match(why(none), /exactly one/i);

  const two = await conductor.dispatch("row.move", { rowId: f.e, beforeRowId: f.b, afterRowId: f.a });
  assert.equal(two.ok, false, "two destinations at once were accepted");
  assert.match(why(two), /exactly one/i);

  const three = await conductor.dispatch("row.move", {
    rowId: f.e,
    beforeRowId: f.b,
    afterRowId: f.a,
    endOfRowId: f.a,
  });
  assert.equal(three.ok, false, "all three destinations at once were accepted");
});

test("⚠ a refused move MOVES NOTHING — the refusal is not advisory", async () => {
  const f = phaseFixture();
  const before = order();
  await conductor.dispatch("row.move", { rowId: f.e, beforeRowId: f.b, afterRowId: f.a });
  assert.deepEqual(order(), before, "a refused move still reordered the sheet");
});

// ---------------------------------------------------------------------------
// The handler's three-way target — WHERE THE ROW LANDS.
//
// ⚠⚠ Each case below is distinguishable from the `{ endOf: null }` fallthrough,
// which is what every one of these mutants collapses to. A fixture whose row was
// already at the end of the sheet would land identically either way and prove
// nothing.
// ---------------------------------------------------------------------------

test("⚠⚠ `beforeRowId` lands ABOVE that row, as a sibling of it", async () => {
  const f = phaseFixture();
  assert.equal(parentOf(f.e), null, "control: e starts top-level");
  assert.deepEqual(order(), [f.a, f.b, f.c, f.d, f.e], "fixture is not the shape assumed");

  const r = await conductor.dispatch("row.move", { rowId: f.e, beforeRowId: f.b });
  assert.equal(r.ok, true, why(r));

  // ⚠ Above b means INSIDE the phase, because b is A's child and `before` adopts
  // the anchor's parent. Landing at the end of the sheet instead is exactly what
  // the surviving mutant did.
  assert.deepEqual(order(), [f.a, f.e, f.b, f.c, f.d], "it did not land above the anchor");
  assert.equal(parentOf(f.e), f.a, "it did not adopt the anchor's parent");
});

test("⚠⚠ `afterRowId` lands past that row AND its whole subtree", async () => {
  const f = phaseFixture();
  const r = await conductor.dispatch("row.move", { rowId: f.e, afterRowId: f.a });
  assert.equal(r.ok, true, why(r));

  assert.deepEqual(order(), [f.a, f.b, f.c, f.e, f.d], "it landed inside the phase, or at the end");
  assert.equal(parentOf(f.e), null, "it should be a sibling of the phase, not a child");
});

test("⚠⚠ `endOfRowId` appends as that row's LAST CHILD", async () => {
  const f = phaseFixture();
  const r = await conductor.dispatch("row.move", { rowId: f.e, endOfRowId: f.a });
  assert.equal(r.ok, true, why(r));

  assert.deepEqual(order(), [f.a, f.b, f.c, f.e, f.d], "it is not last in the phase");
  assert.equal(parentOf(f.e), f.a, "it did not become a child");
});

test("⚠⚠ `endOfRowId: null` is the END OF THE SHEET, and is not the same as omitting it", async () => {
  // ⚠ The param is nullable AND optional and the two differ — `null` is a
  // destination, absent is no destination at all. The refine counts `null` as
  // given, which is the only reason this call is accepted at all.
  const f = phaseFixture();
  const r = await conductor.dispatch("row.move", { rowId: f.b, endOfRowId: null });
  assert.equal(r.ok, true, why(r));

  assert.deepEqual(order(), [f.a, f.c, f.d, f.e, f.b], "it did not go to the end of the sheet");
  assert.equal(parentOf(f.b), null, "the end of the SHEET is top-level, not a child of anything");
});
