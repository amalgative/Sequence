/**
 * §2.1's add-a-column — `column.insert`.
 *
 * ⚠⚠ **Nothing in this product added a column until 2026-08-20.**
 * `createColumn`'s only callers were sheet creation and the two importers, so a
 * sheet's shape was fixed when it was made unless you imported one.
 * `menuActions.test.ts` had recorded the item as "a genuine product gap rather
 * than a dead door" since the 2026-08-14 audit, and it stayed one.
 *
 * ⚠ It is also what blocked §4.1's per-ROW calendars: a row names its calendar
 * through a `calendar` COLUMN, and there was no way to make one.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { CREATABLE_COLUMN_TYPES, DERIVED_COLUMN_TYPES } from "../model/column";

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
}
const columns = () => useSheetStore.getState().sheet.columns;
const names = () => columns().map((c) => c.name);

test("⚠⚠ a column can be added at all, which it could not before", async () => {
  reset();
  const before = columns().length;
  const r = await conductor.dispatch("column.insert", { name: "Trade", type: "dropdown" });
  assert.equal(r.ok, true);
  assert.equal(columns().length, before + 1);
  const added = columns().find((c) => c.name === "Trade")!;
  assert.equal(added.type, "dropdown");
});

test("⚠ it defaults to text, so the type is optional rather than a trap", async () => {
  reset();
  await conductor.dispatch("column.insert", { name: "Notes" });
  assert.equal(columns().find((c) => c.name === "Notes")!.type, "text");
});

test("⚠⚠ a DERIVED type is REFUSED, not quietly turned into text", async () => {
  // A column named "Created at" that nothing ever fills is the exact defect
  // this whole day has been about. §2.1 marks these read-only and `plan.md` A5
  // says a derived value must never travel as an edit — so there is nobody to
  // author one.
  reset();
  const before = columns().length;
  for (const type of [...DERIVED_COLUMN_TYPES]) {
    const r = await conductor.dispatch("column.insert", { name: `Bad ${type}`, type });
    assert.equal(r.ok, false, `${type} was accepted as a creatable column type`);
  }
  assert.equal(columns().length, before, "a refused type still added a column");
});

test("⚠⚠ `predecessors` and `resourceAssignment` are refused — they are SINGLETONS", async () => {
  // The engine finds its predecessors column by `column.system`, not by type.
  // A second column of the same TYPE would render a full predecessors editor
  // that nothing reads — a control that looks like it works and moves no date.
  reset();
  for (const type of ["predecessors", "resourceAssignment", "linkToSheet"]) {
    const r = await conductor.dispatch("column.insert", { name: `Second ${type}`, type });
    assert.equal(r.ok, false, `${type} was creatable`);
  }
});

test("⚠⚠ the STORE refuses a derived type too, not only the action's schema", () => {
  /**
   * ⚠ Found by breaking the store's `isCreatable` check and watching NOTHING
   * fail: `column.insert`'s param is `z.enum(CREATABLE_COLUMN_TYPES)`, so a
   * derived type is rejected before the handler runs and the action tests pass
   * whatever the store does. The store branch was a guard that could not fire.
   *
   * ⚠ It matters because the conductor is not the only caller — `addColumn` is
   * a public store method, and the dialog calls it directly.
   */
  reset();
  const before = columns().length;
  assert.equal(useSheetStore.getState().addColumn("Created at", "createdAt"), null);
  assert.equal(useSheetStore.getState().addColumn("Second logic", "predecessors"), null);
  assert.equal(columns().length, before, "the store added a column of a type nobody may author");
  // And the control: a creatable type still goes in, or this passes for the
  // wrong reason.
  assert.ok(useSheetStore.getState().addColumn("Fine", "text"));
  assert.equal(columns().length, before + 1);
});

test("⚠ the creatable list is DERIVED from the derived set, not written out twice", () => {
  // Two hand-kept lists of one thing is how they come apart. A type added to
  // DERIVED_COLUMN_TYPES must drop out of the creatable set with nobody
  // remembering to edit a second place.
  for (const t of DERIVED_COLUMN_TYPES) {
    assert.ok(!CREATABLE_COLUMN_TYPES.includes(t), `${t} is both derived and creatable`);
  }
  assert.ok(CREATABLE_COLUMN_TYPES.includes("text"));
  assert.ok(CREATABLE_COLUMN_TYPES.length >= 8, "the creatable set collapsed");
});

test("⚠ a blank or whitespace name is refused", async () => {
  reset();
  const before = columns().length;
  const r = await conductor.dispatch("column.insert", { name: "   " });
  assert.equal(r.ok, true, "the dispatch reports the refusal rather than throwing");
  assert.match(String((r.ok === true && (r.result as { error?: string }).error) ?? ""), /Refused/);
  assert.equal(columns().length, before);
});

test("⚠⚠ `after` places it THERE, and never at index 0", async () => {
  // §2.1's first column is the row's own name and the grid treats it as the
  // label, so inserting before it would leave a sheet whose rows have no
  // apparent name.
  reset();
  const first = columns()[0]!;
  await conductor.dispatch("column.insert", { name: "Right after the name", after: first.id });
  assert.equal(names()[1], "Right after the name");
  assert.equal(columns()[0]!.id, first.id, "the name column stopped being first");
});

test("⚠ with no `after` it goes last, rather than somewhere surprising", async () => {
  reset();
  await conductor.dispatch("column.insert", { name: "At the end" });
  assert.equal(names()[names().length - 1], "At the end");
});

test("⚠ the result says WHERE it landed, not just that it was added", async () => {
  reset();
  const r = await conductor.dispatch("column.insert", { name: "Placed", type: "date" });
  const value = r.ok === true ? (r.result as { index: number; columns: number }) : null;
  assert.equal(typeof value?.index, "number");
  assert.equal(value?.columns, columns().length);
});

test("⚠⚠ a `calendar` column can now exist — §4.1's per-row half is unblocked", async () => {
  // The reason this was worth building today. `bridge.ts` reads a row's calendar
  // from a column with `system: "calendar"`, and §4.1's precedence is row →
  // resource → project. This does NOT finish per-row calendars — the column
  // added here is an ordinary text column, not the system one — but the door
  // that was bolted is open: a sheet's shape is no longer fixed at birth.
  reset();
  const r = await conductor.dispatch("column.insert", { name: "Calendar", type: "text" });
  assert.equal(r.ok, true);
  assert.ok(names().includes("Calendar"));
});

test("⚠ undo puts the sheet back — adding a column is a normal edit", async () => {
  // It goes through `commit`, so it joins the undo stack like any other change.
  // A structural edit that could not be undone would be the one people are most
  // afraid to try.
  reset();
  const before = columns().length;
  await conductor.dispatch("column.insert", { name: "Temporary" });
  assert.equal(columns().length, before + 1);
  useSheetStore.getState().undo();
  assert.equal(columns().length, before, "adding a column was not undoable");
});
