/**
 * §16.2's binding key — **(row, column), and BOTH halves of it.**
 *
 * ⚠⚠ **`b.rowId === rowId && b.columnId === columnId` is written at THREE sites**
 * — `bindQuantity`'s replace-rather-than-add filter, `unbindQuantity`, and
 * `acceptQuantity`'s map — and every existing fixture holds exactly ONE binding.
 * With one binding there is nothing for the wrong half of the key to match, so
 * inverting either term, or loosening the `&&` to `||`, reads identically. All
 * six mutants of the three sites survived the suite.
 *
 * ▶▶ **The fixture therefore holds FOUR bindings over two rows and two columns** —
 * the target, one sharing only its row, one sharing only its column, and one
 * sharing neither. That is the smallest set in which each term is the only thing
 * distinguishing a binding from the target.
 *
 * ⚠⚠ **AND THE ASSERTIONS ARE ON THE SET, NEVER THE COUNT.** Unbinding (R1,C1)
 * correctly leaves three; inverting the ROW term also leaves three — it removes
 * (R2,C1) instead. The count agrees under the mutant and the set does not.
 * `unbindQuantity` had no test at all.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createColumn, createScheduleSheet, createRow } from "../model/factory";
import type { ColumnId, RowId } from "../model";

const QTY_LINK = {
  id: "bld-5",
  name: "Blockwork to sub-contract",
  measure: "volume" as const,
  value: 12.5,
  unit: "m³",
  basisText: "measured on the wall's CENTRE LINE, gross — no deduction for openings",
  elementCount: 3,
  phase: "Existing" as const,
};

/** The bindings on the sheet, as `row/column` pairs, sorted so order cannot matter. */
const keys = () =>
  useSheetStore
    .getState()
    .sheet.quantityBindings.map((b) => `${String(b.rowId)}/${String(b.columnId)}`)
    .sort();

interface Fixture {
  r1: RowId;
  r2: RowId;
  c1: ColumnId;
  c2: ColumnId;
  key: (r: RowId, c: ColumnId) => string;
}

/** Two rows × two quantity columns, all four bound. */
function seeded(): Fixture {
  const base = createScheduleSheet("Programme");
  const c1 = createColumn("Quantity A", "quantity");
  const c2 = createColumn("Quantity B", "quantity");
  useSheetStore.getState().setSheet({
    ...base,
    columns: [...base.columns, c1, c2],
    rows: [createRow({}, null, "n"), createRow({}, null, "t")],
  });
  const [r1, r2] = useSheetStore.getState().sheet.rows.map((r) => r.id);
  const s = useSheetStore.getState();
  s.bindQuantity(r1, c1.id, QTY_LINK);
  s.bindQuantity(r1, c2.id, QTY_LINK);
  s.bindQuantity(r2, c1.id, QTY_LINK);
  s.bindQuantity(r2, c2.id, QTY_LINK);
  const key = (r: RowId, c: ColumnId) => `${String(r)}/${String(c)}`;
  return { r1, r2, c1: c1.id, c2: c2.id, key };
}

test("⚠⚠ four distinct (row, column) pairs are four distinct bindings", () => {
  /**
   * The instrument. Under `&&` → `||`, `bindQuantity`'s own replace-filter drops
   * every binding sharing a row OR a column with the one arriving, so the sheet
   * would end with ONE. A fixture that cannot hold four cannot test the rest.
   */
  const { r1, r2, c1, c2, key } = seeded();
  assert.deepEqual(keys(), [key(r1, c1), key(r1, c2), key(r2, c1), key(r2, c2)].sort());
});

test("⚠⚠ re-binding the SAME pair replaces; it never touches a neighbour", () => {
  const { r1, r2, c1, c2, key } = seeded();
  useSheetStore.getState().bindQuantity(r1, c1, { ...QTY_LINK, id: "bld-9", value: 99 });

  assert.deepEqual(keys(), [key(r1, c1), key(r1, c2), key(r2, c1), key(r2, c2)].sort(), "re-binding added or removed a binding");
  const at = (r: RowId, c: ColumnId) =>
    useSheetStore.getState().sheet.quantityBindings.find((b) => b.rowId === r && b.columnId === c)!;
  assert.equal(at(r1, c1).accepted.value, 99, "the re-bind did not replace");
  assert.equal(at(r1, c2).accepted.value, 12.5, "a binding on the same ROW was replaced too");
  assert.equal(at(r2, c1).accepted.value, 12.5, "a binding in the same COLUMN was replaced too");
});

test("⚠⚠ unbinding removes exactly the pair named — the SET, not the count", () => {
  /**
   * ⚠ Three bindings remain whichever term is inverted. **Which** three is the
   * whole assertion.
   */
  const { r1, r2, c1, c2, key } = seeded();
  useSheetStore.getState().unbindQuantity(r1, c1);
  assert.deepEqual(keys(), [key(r1, c2), key(r2, c1), key(r2, c2)].sort());
});

test("⚠ unbinding a pair that is not bound leaves the sheet alone", () => {
  const { r1, c1 } = seeded();
  useSheetStore.getState().unbindQuantity(r1, c1);
  const before = keys();
  useSheetStore.getState().unbindQuantity(r1, c1);
  assert.deepEqual(keys(), before);
});

test("⚠⚠ accepting a flagged quantity accepts exactly one binding", () => {
  /**
   * ⚠ `acceptQuantity` MAPS rather than filters, so a loose key does not change
   * the count at all — every binding is still there, and the wrong ones have
   * quietly accepted an incoming value nobody looked at. Only the per-binding
   * state can see it.
   */
  const { r1, r2, c1, c2 } = seeded();
  const withIncoming = useSheetStore
    .getState()
    .sheet.quantityBindings.map((b) => ({ ...b, incoming: { ...QTY_LINK, id: "bld-5", value: 31.75 } }));
  useSheetStore.getState().setSheet({ ...useSheetStore.getState().sheet, quantityBindings: withIncoming });

  useSheetStore.getState().acceptQuantity(r1, c1);

  const at = (r: RowId, c: ColumnId) =>
    useSheetStore.getState().sheet.quantityBindings.find((b) => b.rowId === r && b.columnId === c)!;
  assert.equal(at(r1, c1).accepted.value, 31.75, "the named binding did not accept");
  assert.equal(at(r1, c2).accepted.value, 12.5, "a binding on the same ROW accepted as well");
  assert.equal(at(r2, c1).accepted.value, 12.5, "a binding in the same COLUMN accepted as well");
  assert.equal(at(r2, c2).accepted.value, 12.5, "an unrelated binding accepted as well");
});
