/**
 * `convertColumnType` — the column it converts, and the ones it must leave alone.
 *
 * ⚠⚠ **This store method had no test at all.** `model/convert.ts` covers what a
 * cell becomes; nothing asserted which COLUMN the new type is written to, and a
 * sweep found the `map` inverted and unnoticed:
 *
 *     columns: sheet.columns.map((c) => (c.id === columnId ? to : c))
 *
 * ⛔⛔ **Inverted, that is not an off-by-one — it replaces EVERY OTHER COLUMN
 * with a copy of the converted one, id included.** The sheet ends up with N
 * columns all claiming the same id, the named column keeps its OLD type, and the
 * converted cells land under an id that now belongs to everything. A test that
 * checks only "the column I named has the new type" passes under it, because the
 * mutant leaves that column present — as somebody else's clone.
 *
 * ▶▶ **So the assertions are on the WHOLE column list**: its length, its ids as
 * a set, and the types of the columns nobody touched. Asserting the subject
 * alone is what let this survive.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createColumn, createScheduleSheet, createRow } from "../model/factory";
import type { ColumnId } from "../model";

const columns = () => useSheetStore.getState().sheet.columns;

/** A sheet carrying two ordinary, non-system columns beside the shipped ones. */
function seeded(): { trade: ColumnId; note: ColumnId } {
  const base = createScheduleSheet("Programme");
  const trade = createColumn("Trade", "text");
  const note = createColumn("Note", "text");
  useSheetStore.getState().setSheet({
    ...base,
    columns: [...base.columns, trade, note],
    rows: [createRow({})],
  });
  return { trade: trade.id, note: note.id };
}

test("⚠⚠ converting a column retypes THAT column and leaves every other one standing", () => {
  const { trade, note } = seeded();
  const before = columns().map((c) => c.id);
  const otherTypes = columns().filter((c) => c.id !== trade).map((c) => [c.id, c.type]);

  useSheetStore.getState().convertColumnType(trade, "number");

  assert.equal(columns().find((c) => c.id === trade)!.type, "number", "the named column was not retyped");
  assert.deepEqual(columns().map((c) => c.id), before, "the column list changed shape");
  assert.equal(new Set(columns().map((c) => c.id)).size, before.length, "two columns now share an id");
  assert.deepEqual(
    columns().filter((c) => c.id !== trade).map((c) => [c.id, c.type]),
    otherTypes,
    "converting one column retyped the others",
  );
  assert.equal(columns().find((c) => c.id === note)!.name, "Note", "a bystanding column was overwritten");
});

test("⚠ converting to the type it already has does nothing at all", () => {
  const { trade } = seeded();
  const before = useSheetStore.getState().sheet;
  useSheetStore.getState().convertColumnType(trade, "text");
  assert.equal(useSheetStore.getState().sheet, before, "a no-op conversion still committed");
});

test("⚠ a SYSTEM column may not be retyped while the schedule is on (§2.3)", () => {
  /**
   * The engine reads these by type; letting Start become text would leave the
   * sheet holding dates nothing can schedule.
   */
  seeded();
  const start = columns().find((c) => c.system === "start")!;
  assert.equal(useSheetStore.getState().sheet.scheduleEnabled, true, "the fixture has the schedule off — the guard is vacuous");

  useSheetStore.getState().convertColumnType(start.id, "text");

  assert.equal(columns().find((c) => c.id === start.id)!.type, start.type, "a system column was retyped under a live schedule");
});
