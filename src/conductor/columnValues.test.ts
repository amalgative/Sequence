/**
 * §2.1's authored list of dropdown values — `column.setValues`.
 *
 * ⚠⚠ **`options.values` had FOUR readers and no writer**: validation in
 * `coerce`, the grid's grouping order, the board's lanes, and (as of the same
 * day) the cell picker. So the column rules dialog had been offering "Restrict
 * to list values" beside a list nobody could author — the flag could be ticked
 * and, on a user's own dropdown, restricted nothing at all.
 *
 * ⚠ Found by sweeping all 367 zod schema fields for a code reference; this one
 * had readers, so it did not show as dead. It took reading them to see that
 * every one was a READ.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { valuesFor, dropdownColorsOf, dropdownColorFor, isMultiSelectDropdown, parseMultiDropdown } from "../model/dropdownValues";
import { coerce } from "../model/coerce";

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
}
const col = (name: string) => useSheetStore.getState().sheet.columns.find((c) => c.name === name)!;

async function addDropdown(name: string) {
  const r = await conductor.dispatch("column.insert", { name, type: "dropdown" });
  assert.equal(r.ok, true);
  return col(name);
}

test("⚠⚠ a user's dropdown can be given a list at all — it could not before", async () => {
  reset();
  const c = await addDropdown("Trade");
  assert.deepEqual(valuesFor(col("Trade")), [], "a new dropdown starts with nothing");
  const r = await conductor.dispatch("column.setValues", {
    columnId: c.id,
    values: ["Steel", "Concrete", "Groundworks"],
  });
  assert.equal(r.ok, true);
  assert.deepEqual(valuesFor(col("Trade")), ["Steel", "Concrete", "Groundworks"]);
});

test("⚠ the ORDER is kept — it is the board's lane order and the group order", async () => {
  reset();
  const c = await addDropdown("Stage");
  await conductor.dispatch("column.setValues", { columnId: c.id, values: ["To do", "Doing", "Done"] });
  assert.deepEqual(valuesFor(col("Stage")), ["To do", "Doing", "Done"], "sorted, when the author's order IS the meaning");
});

test("⚠⚠ blanks and case-insensitive duplicates are dropped", async () => {
  // A list holding "" offers an invisible option that `coerce` matches an empty
  // cell against; "Steel" and "steel" as two entries gives a board two lanes for
  // one thing.
  reset();
  const c = await addDropdown("Trade");
  await conductor.dispatch("column.setValues", {
    columnId: c.id,
    values: ["Steel", "  ", "steel", "Concrete", ""],
  });
  assert.deepEqual(valuesFor(col("Trade")), ["Steel", "Concrete"]);
});

test("⚠⚠ an empty list CLEARS, and a system dropdown falls back to its own vocabulary", async () => {
  // Storing `[]` rather than removing the key would leave a system column
  // offering nothing — the state this whole area was in — with the fallback
  // silently disabled by an author who only meant "never mind".
  reset();
  const constraint = useSheetStore.getState().sheet.columns.find((c) => c.system === "constraint")!;
  await conductor.dispatch("column.setValues", { columnId: constraint.id, values: ["asap", "alap"] });
  const narrowed = useSheetStore.getState().sheet.columns.find((c) => c.id === constraint.id)!;
  assert.deepEqual(valuesFor(narrowed), ["asap", "alap"]);

  await conductor.dispatch("column.setValues", { columnId: constraint.id, values: [] });
  const cleared = useSheetStore.getState().sheet.columns.find((c) => c.id === constraint.id)!;
  assert.equal(cleared.options.values, undefined, "an empty list stored `[]` instead of clearing");
  assert.equal(valuesFor(cleared).length, 8, "the system vocabulary did not come back");
});

test("⚠⚠ the list is what `restrictToListValues` refuses against", async () => {
  // The whole reason this had to exist: the flag was authorable and, on a user
  // column, had nothing to check.
  reset();
  const c = await addDropdown("Trade");
  await conductor.dispatch("column.setValues", { columnId: c.id, values: ["Steel", "Concrete"] });
  await conductor.dispatch("column.setValidation", { columnId: c.id, restrictToListValues: true });
  const after = col("Trade");
  assert.equal(coerce("Steel", after).ok, true);
  assert.equal(coerce("Timber", after).ok, false, "a value outside the authored list was accepted");
});

test("⚠ a NON-dropdown column is refused, not stored and ignored", async () => {
  // Three of the four readers key on the column being a dropdown, so a list on
  // a text column would be data nothing ever reads.
  reset();
  const text = useSheetStore.getState().sheet.columns[0]!;
  const r = await conductor.dispatch("column.setValues", { columnId: text.id, values: ["a", "b"] });
  assert.equal(r.ok, true);
  assert.match(String((r.ok === true && (r.result as { error?: string }).error) ?? ""), /only a dropdown/);
  assert.equal(useSheetStore.getState().sheet.columns[0]!.options.values, undefined);
});

test("⚠ an unknown column is refused", async () => {
  reset();
  const r = await conductor.dispatch("column.setValues", { columnId: "col_nope", values: ["a"] });
  assert.match(String((r.ok === true && (r.result as { error?: string }).error) ?? ""), /No column/);
});

test("⚠ setting a list is undoable, like any other edit", async () => {
  reset();
  const c = await addDropdown("Trade");
  await conductor.dispatch("column.setValues", { columnId: c.id, values: ["Steel"] });
  assert.deepEqual(valuesFor(col("Trade")), ["Steel"]);
  useSheetStore.getState().undo();
  assert.deepEqual(valuesFor(col("Trade")), [], "authoring a list was not undoable");
});

test("column.insert accepts initial dropdown values and restrictToListValues, and refuses them on non-dropdowns", async () => {
  reset();
  const created = await conductor.dispatch("column.insert", {
    name: "Phase",
    type: "dropdown",
    values: [" Concept ", "Concept", "", "Design", "Delivery"],
    restrictToListValues: true,
  });
  assert.equal(created.ok, true);
  const phase = col("Phase");
  assert.deepEqual(valuesFor(phase), ["Concept", "Design", "Delivery"]);
  assert.equal(phase.validation?.restrictToListValues, true);
  assert.equal(coerce("Design", phase).ok, true);
  assert.equal(coerce("Other", phase).ok, false);

  const rejected = await conductor.dispatch("column.insert", {
    name: "BadText",
    type: "text",
    values: ["A", "B"],
  });
  assert.equal(rejected.ok, true);
  assert.match(String((rejected.result as { error?: string }).error ?? ""), /dropdown/);
});

test("convertColumnType to dropdown preserves distinct cell values as initial choices", async () => {
  reset();
  const created = await conductor.dispatch("column.insert", { name: "Category", type: "text" });
  assert.equal(created.ok, true);
  const cat = col("Category");
  const rows = useSheetStore.getState().sheet.rows;
  useSheetStore.getState().setCell(rows[0]!.id, cat.id, "Structural");
  useSheetStore.getState().setCell(rows[1]!.id, cat.id, "MEP");
  useSheetStore.getState().setCell(rows[2]!.id, cat.id, "structural");

  useSheetStore.getState().convertColumnType(cat.id, "dropdown");
  const converted = col("Category");
  assert.equal(converted.type, "dropdown");
  assert.deepEqual(valuesFor(converted), ["Structural", "MEP"]);
});

test("dropdown columns support pill colors and multi-select coercion/validation", async () => {
  reset();
  const res = await conductor.dispatch("column.insert", {
    name: "Tags",
    type: "dropdown",
    values: ["Design", "Review", "Blocked"],
    colors: { Design: "#2563eb", Blocked: "#dc2626" },
    multiSelect: true,
    restrictToListValues: true,
  });
  assert.equal(res.ok, true);
  const tags = col("Tags");
  assert.equal(isMultiSelectDropdown(tags), true);
  assert.deepEqual(dropdownColorsOf(tags), { Design: "#2563eb", Blocked: "#dc2626" });
  assert.equal(dropdownColorFor(tags, "design"), "#2563eb");

  // Multi-select normalization & deduplication
  assert.deepEqual(parseMultiDropdown("design, REVIEW, Design"), ["design", "REVIEW"]);
  const good = coerce("design, blocked", tags);
  assert.equal(good.ok, true);
  assert.equal(good.value, "Design, Blocked");

  // Invalid token rejected under restrictToListValues
  const bad = coerce("Design, InvalidTag", tags);
  assert.equal(bad.ok, false);

  // column.setValues updates colors & multiSelect cleanly
  await conductor.dispatch("column.setValues", {
    columnId: tags.id,
    values: ["Design", "Approved"],
    colors: { Approved: "#16a34a" },
    multiSelect: false,
  });
  const after = col("Tags");
  assert.equal(isMultiSelectDropdown(after), false);
  assert.deepEqual(dropdownColorsOf(after), { Approved: "#16a34a" });
});
