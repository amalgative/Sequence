/**
 * §6.2's bar-label slots and §12.7's header style — two actions that RESOLVE A
 * COLUMN and then decide what to do with it, and ten survivors between them.
 *
 * ⚠⚠ **Both carry the id-or-name lookup this file writes out FOUR times**, and
 * `view.barLabel`'s copy at `:3168`/`:3169` is the one that proves a text-keyed
 * instrument cannot tell the four apart: the identical mutant is `closed` at
 * `:2289` and was a live survivor here. **A survivor key must name the site.**
 *
 * ⚠ Every fixture below has SEVERAL columns, because an inverted `find` returns
 * the first column whose id DIFFERS — with one column it returns undefined,
 * falls through, and gets the right answer by accident.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { NAME_COLUMN } from "../model/view";

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r as { error?: unknown }).error)}`);
  return r.result as T;
};
const errOf = (r: { ok: boolean; result?: unknown }) =>
  String((r.result as { error?: string } | undefined)?.error ?? "");

const reset = () => useSheetStore.getState().setSheet(demoSheet());
const slots = () => useSheetStore.getState().view.barLabels;

// ---------------------------------------------------------------------------
// §6.2 — the four bar-label slots.
// ---------------------------------------------------------------------------

test("⛔⛔ binding a slot to a COLUMN NAME binds that column, not the sheet's name column", async () => {
  // ⚠⚠ Three separate guards decide this: the "switch it off" test, the
  // `__name` special case, and the id-or-name lookup. Inverting ANY of them ends
  // with the slot cleared or bound to the wrong thing, and the action still
  // reports success.
  reset();
  const owner = useSheetStore.getState().sheet.columns.find((c) => c.name === "Owner")!;

  const r = ok<{ slot: string; column: string }>(
    await conductor.dispatch("view.barLabel", { slot: "right", column: "Owner" }),
  );
  assert.equal(r.column, "Owner", "the action reported binding a different column");
  assert.equal(slots().right, String(owner.id), "the slot holds a different column");
});

test("⛔⛔ and by COLUMN ID — the other half of the lookup twin", async () => {
  // ⚠ A lookup BY ID short-circuits on the first `find`, so it can never reach
  // the name lookup; only a by-NAME call exercises both. Both are dispatched
  // because by-id is the only thing pinning the id half to the id.
  reset();
  const owner = useSheetStore.getState().sheet.columns.find((c) => c.name === "Owner")!;
  const r = ok<{ column: string }>(
    await conductor.dispatch("view.barLabel", { slot: "right", column: String(owner.id) }),
  );
  assert.equal(r.column, "Owner", "binding by id landed on a different column");
  assert.equal(slots().right, String(owner.id));
});

test("⛔⛔ NO column and an EMPTY column both switch the slot OFF", async () => {
  // `column === undefined || column === ""`. Inverting either half sends a real
  // column name down the "switch it off" path — so binding a slot silently
  // clears it — or sends an empty string down the lookup, where it becomes
  // `No column ""`.
  reset();
  ok(await conductor.dispatch("view.barLabel", { slot: "above", column: "Owner" }));
  assert.ok(slots().above, "control: the slot must be bound before clearing proves anything");

  const byOmission = ok<{ column: string | null }>(
    await conductor.dispatch("view.barLabel", { slot: "above" }),
  );
  assert.equal(byOmission.column, null);
  assert.equal(slots().above, null, "omitting the column did not switch the slot off");

  ok(await conductor.dispatch("view.barLabel", { slot: "above", column: "Owner" }));
  const byEmpty = ok<{ column: string | null }>(
    await conductor.dispatch("view.barLabel", { slot: "above", column: "" }),
  );
  assert.equal(byEmpty.column, null);
  assert.equal(slots().above, null, "an empty column did not switch the slot off");
});

test("⛔⛔ `__name` binds the sheet's first column WHATEVER it is called", async () => {
  // The special case exists because the name column can be renamed; `column ===
  // NAME_COLUMN` inverted sends every ORDINARY column down this path instead, so
  // binding "Owner" would silently bind the name column.
  reset();
  const r = ok<{ column: string }>(
    await conductor.dispatch("view.barLabel", { slot: "left", column: NAME_COLUMN }),
  );
  assert.equal(r.column, NAME_COLUMN);
  assert.equal(slots().left, NAME_COLUMN, "`__name` was resolved to a concrete column id");
});

test("⚠ an unknown column is refused, and the refusal lists what would work", async () => {
  reset();
  const r = await conductor.dispatch("view.barLabel", { slot: "right", column: "Nonesuch" });
  assert.match(errOf(r), /No column/i);
  assert.match(errOf(r), /Owner/, "the refusal does not name the columns that exist");
});

// ---------------------------------------------------------------------------
// §12.7 — the header angle and alignment.
// ---------------------------------------------------------------------------

const headerOf = (id: string) => useSheetStore.getState().sheet.columns.find((c) => String(c.id) === id)!;

test("⛔⛔ the style lands on the column NAMED, and is read back from that column", async () => {
  // ⚠⚠ TWO lookups, both by id and both alive: one finds the column to check it
  // exists, the other re-reads it to report what landed. Inverted, either finds
  // the first column whose id DIFFERS — so the style is applied to, or reported
  // from, a neighbour. §12.7's angle is visible on the printed page.
  reset();
  const cols = useSheetStore.getState().sheet.columns;
  assert.ok(cols.length > 2, "control: several columns, or a wrong find has nothing to return");
  const target = String(cols[3].id);

  const r = ok<{ columnId: string; angle: number | null }>(
    await conductor.dispatch("column.setHeaderStyle", { columnId: target, angle: 45 }),
  );
  assert.equal(r.columnId, target);
  assert.equal(r.angle, 45, "the reported angle is not the one set — the read-back found another column");
  assert.equal(headerOf(target).headerAngle, 45, "the angle landed on a different column");
  assert.equal(headerOf(String(cols[0].id)).headerAngle ?? null, null, "a neighbouring column was styled too");
});

test("⛔⛔ an ANGLE alone and an ALIGNMENT alone are each enough; NEITHER is refused", async () => {
  // `angle === undefined && align === undefined` is the "nothing to set" guard.
  // Its three mutants each refuse a request that is complete, or accept one that
  // is empty and write `{ angle: undefined, align: undefined }` over the column.
  reset();
  const target = String(useSheetStore.getState().sheet.columns[2].id);

  const angleOnly = ok<{ angle: number | null }>(
    await conductor.dispatch("column.setHeaderStyle", { columnId: target, angle: 90 }),
  );
  assert.equal(angleOnly.angle, 90, "an angle on its own was refused");

  const alignOnly = ok<{ align: string | null }>(
    await conductor.dispatch("column.setHeaderStyle", { columnId: target, align: "middle" }),
  );
  assert.equal(alignOnly.align, "middle", "an alignment on its own was refused");

  const neither = await conductor.dispatch("column.setHeaderStyle", { columnId: target });
  assert.match(errOf(neither), /Nothing to set/i, "a request naming nothing was accepted");
});

test("⛔⛔ an UNKNOWN column id is REFUSED, not styled into a neighbour", async () => {
  // ⚠⚠ The existence check `columns.find((c) => c.id === id)` is the ONLY use of
  // its result — the write and the read-back both go through `id` separately. So
  // inverting it is invisible on every column that EXISTS: the find returns the
  // first column whose id differs, which is always something, the guard passes,
  // and the action behaves normally.
  // ⛔ It is visible only on an id that does NOT exist, where the guard is the
  // whole point: unmutated it refuses by name; inverted it finds a neighbour,
  // sails past, writes a style against nothing, and then throws on the read-back
  // — a dispatch error instead of the plain refusal invariant 8 asks for.
  reset();
  const before = useSheetStore.getState().sheet.columns.map((c) => c.headerAngle ?? null);

  const r = await conductor.dispatch("column.setHeaderStyle", { columnId: "col_nope", angle: 30 });
  assert.equal(r.ok, true, "an unknown column threw instead of being refused as a value");
  assert.match(errOf(r), /No such column/i, "the refusal does not name the problem");

  assert.deepEqual(
    useSheetStore.getState().sheet.columns.map((c) => c.headerAngle ?? null),
    before,
    "a refused request styled a column anyway",
  );
});
