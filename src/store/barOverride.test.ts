/**
 * §12.7's per-row bar override — set, replaced, and CLEARED.
 *
 * ⚠⚠ **`setBarOverride` had no test at all**, and the line that decides between
 * writing and deleting survived a sweep:
 *
 *     if (format === null || Object.keys(format).length === 0) { … delete … }
 *
 * ⛔ Inverted (`length !== 0`), the two branches SWAP: a real override is
 * deleted, and an empty object is stored as though it were one. **Neither
 * direction throws and neither is visible from the other**, so both are asserted
 * — a test that only sets an override, or only clears one, passes under the
 * mutant half the time.
 *
 * ⚠ `null` is spelled separately from `{}` in the guard and both are exercised:
 * the panel clears with `null`, and a format whose last property was removed
 * arrives as `{}`. An override that survived as `{}` would keep the row out of
 * the shipped styling for ever while displaying no override at all.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createScheduleSheet, createRow } from "../model/factory";
import type { RowId } from "../model";

const overrides = () => useSheetStore.getState().sheet.barOverrides;

function seeded(): RowId {
  const base = createScheduleSheet("Programme");
  useSheetStore.getState().setSheet({ ...base, rows: [createRow({}, null, "n"), createRow({}, null, "t")] });
  return useSheetStore.getState().sheet.rows[0].id;
}

test("⚠⚠ an override with properties is STORED against the row", () => {
  const id = seeded();
  useSheetStore.getState().setBarOverride(id, { barStroke: "#ff0000", barStrokeWidth: 2 });
  assert.deepEqual(overrides()[id], { barStroke: "#ff0000", barStrokeWidth: 2 });
  assert.deepEqual(Object.keys(overrides()), [id], "the override landed against more rows than the one named");
});

test("⚠⚠ clearing with null REMOVES the key — it does not leave an empty object", () => {
  const id = seeded();
  useSheetStore.getState().setBarOverride(id, { barStroke: "#ff0000" });
  assert.ok(id in overrides(), "the fixture stored nothing — the clear below proves nothing");

  useSheetStore.getState().setBarOverride(id, null);

  assert.equal(id in overrides(), false, "the row keeps a dead key after being cleared");
});

test("⚠⚠ an override emptied of every property clears too — `{}` is not an override", () => {
  const id = seeded();
  useSheetStore.getState().setBarOverride(id, { barStroke: "#ff0000" });
  useSheetStore.getState().setBarOverride(id, {});
  assert.equal(id in overrides(), false, "an empty format was stored as an override");
});

test("⚠ clearing a row that has no override does nothing at all", () => {
  const id = seeded();
  const before = useSheetStore.getState().sheet;
  useSheetStore.getState().setBarOverride(id, null);
  assert.equal(useSheetStore.getState().sheet, before, "clearing nothing still committed");
});
