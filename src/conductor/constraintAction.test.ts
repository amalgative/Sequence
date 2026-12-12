/**
 * §4.5's `schedule.constraint`.
 *
 * ⚠⚠ **The eight constraints were greyed on every surface, and "authorable
 * through the constraint column" badly overstated what was there.** The column
 * is a `dropdown` whose `options.values` is EMPTY — no system dropdown in this
 * product carries values — and the grid has **no dropdown cell picker at all**,
 * so a `dropdown` cell is a text box that takes anything. The only way to set a
 * constraint was to type the identifier `startNoEarlierThan` into a hidden
 * column, with §4.5's vocabulary written down nowhere a user could reach.
 *
 * ⚠ So this action is an invariant 9 fix that is also the first DISCOVERABLE
 * route to §4.5 — the menu spells the eight in English, which is what the spec's
 * own table does.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { createScheduleSheet } from "../model/factory";
import { findSystemColumn, CONSTRAINT_TYPES } from "../model";

/**
 * ⚠ A refusal is `{ ok: true, result: { error } }`, not `ok: false` — `dispatch`
 * reserves `ok: false` for an unknown action, bad params or a throw.
 */
const err = (r: unknown) => String((r as { result?: { error?: string } }).result?.error ?? "");

function oneRow(): string {
  useSheetStore.getState().setSheet(createScheduleSheet());
  useSheetStore.getState().addRow();
  const s = useSheetStore.getState();
  const rowId = s.sheet.rows[0].id;
  s.select(rowId as never, s.selection.columnId);
  return rowId;
}

const cell = (rowId: string, system: "constraint" | "constraintDate") => {
  const s = useSheetStore.getState();
  const col = findSystemColumn(s.sheet.columns, system)!;
  return s.sheet.rows.find((r) => r.id === rowId)!.cells[col.id];
};

test("every one of §4.5's eight can be set, and the vocabulary is the model's", async () => {
  const rowId = oneRow();
  for (const type of CONSTRAINT_TYPES) {
    const dateless = type === "asap" || type === "alap";
    const r = await conductor.dispatch(
      "schedule.constraint",
      dateless ? { type } : { type, date: "2026-03-02" },
    );
    assert.equal(err(r), "", `${type} was refused`);
    assert.equal(cell(rowId, "constraint"), type);
  }
});

test("⚠ asap and alap CLEAR the constraint date rather than leaving it", async () => {
  const rowId = oneRow();
  await conductor.dispatch("schedule.constraint", { type: "mustStartOn", date: "2026-03-02" });
  assert.equal(cell(rowId, "constraintDate"), "2026-03-02");

  // A date with no constraint to use it is a value nothing reads — and one left
  // behind would reappear the moment somebody picked a dated constraint again.
  await conductor.dispatch("schedule.constraint", { type: "asap" });
  assert.equal(cell(rowId, "constraint"), "asap");
  assert.equal(cell(rowId, "constraintDate"), null);
});

test("⚠ a dated constraint with no date is REFUSED, not defaulted to today", async () => {
  const rowId = oneRow();
  const r = await conductor.dispatch("schedule.constraint", { type: "finishNoLaterThan" });
  assert.match(err(r), /needs a date/);
  // Nothing was written — a partial constraint is worse than none.
  assert.equal(cell(rowId, "constraint"), undefined);
  assert.equal(cell(rowId, "constraintDate"), undefined);
});

test("⚠ the type and its date land in ONE commit — §2.2's one undo press", async () => {
  const rowId = oneRow();
  await conductor.dispatch("schedule.constraint", { type: "mustFinishOn", date: "2026-04-01" });
  assert.equal(cell(rowId, "constraint"), "mustFinishOn");
  assert.equal(cell(rowId, "constraintDate"), "2026-04-01");

  // One undo returns BOTH. Two commits would leave a row pinned to nothing —
  // a constraint with no date — which is a state nothing on screen explains.
  useSheetStore.getState().undo();
  assert.equal(cell(rowId, "constraint"), undefined);
  assert.equal(cell(rowId, "constraintDate"), undefined);
});

test("a constraint needs a selected row, and says so", async () => {
  useSheetStore.getState().setSheet(createScheduleSheet());
  useSheetStore.getState().addRow();
  const s = useSheetStore.getState();
  s.select(null as never, s.selection.columnId);
  const r = await conductor.dispatch("schedule.constraint", { type: "asap" });
  assert.match(err(r), /Select a row/);
});
