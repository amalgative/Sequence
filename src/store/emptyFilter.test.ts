/**
 * A filter with NO CONDITIONS is not a filter — the three sites that say so.
 *
 * ⚠⚠ **`model/arrange.ts` and `model/view.ts` both already treat it as nothing**
 * — `matches` returns `true` for every row when `filter.conditions.length === 0`,
 * and `isFiltering` reads `(view.filter?.conditions.length ?? 0) > 0`. The store
 * has to agree at three separate sites, and every one of them was unasserted:
 * `setFilter` normalises the empty object away, and `toggleFilter` refuses to
 * suspend or to restore one.
 *
 * ⛔⛔ **THIS IS NOT A HYPOTHETICAL VALUE.** `setFilter` is the door that
 * normalises, so it cannot itself produce one — but `applyView` assigns
 * `filter: v.filter` STRAIGHT off a saved view, with no normalisation, and
 * `ViewSchema.filter` is `FilterSchema.optional()` with no minimum on
 * `conditions`. **A file carrying a view saved with an empty condition list —
 * hand-edited, or written by a version that did not normalise — puts one into
 * `view.filter` the moment that view is applied.** The fixtures below go in
 * through that door rather than through `setState`, so the reachability is
 * demonstrated rather than asserted.
 *
 * ⚠ The consequence of each mutant is a lie told to the person, not a crash:
 * `Mod+Shift+L` reports *"filter suspended"* having suspended nothing, and the
 * next press reports *"filter restored"* and restores nothing — while every row
 * stays on screen throughout. ▶▶ **So the assertions are on what the store
 * RETURNS, not only on what it holds**: the outcome word is the part the person
 * sees.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createScheduleSheet, createRow } from "../model/factory";
import { ViewSchema } from "../model/view";
import { newId } from "../model/ids";

const view = () => useSheetStore.getState().view;

/** An `and` filter with no conditions — the value a saved view can carry. */
const EMPTY_FILTER = { combinator: "and" as const, conditions: [] };

/**
 * A sheet holding one saved view whose filter is `filter`, applied.
 *
 * ⚠ The view is put on the SHEET and applied through `applyView`, because that
 * is the only door an empty filter can come through — see the header.
 */
function viewCarrying(filter: unknown): void {
  const base = createScheduleSheet("Programme");
  const id = newId("view");
  useSheetStore.getState().setSheet({
    ...base,
    rows: [createRow({})],
    views: [
      ViewSchema.parse({ id, name: "Saved", type: "gantt", sheetId: base.id, filter }),
    ],
  });
  useSheetStore.getState().setSearch("");
  useSheetStore.getState().applyView(id);
}

test("⚠⚠ toggleFilter will not SUSPEND a filter with no conditions — there is nothing to set aside", () => {
  viewCarrying(EMPTY_FILTER);
  assert.deepEqual(view().filter, EMPTY_FILTER, "the fixture did not get an empty filter into the view");

  const outcome = useSheetStore.getState().toggleFilter();

  assert.equal(outcome, "nothing", "it reported suspending a filter that narrows nothing");
  assert.equal(view().suspendedFilter, undefined, "an empty filter was stashed as though it were one");
  assert.deepEqual(view().filter, EMPTY_FILTER, "the empty filter was moved out of the view");
});

test("⚠⚠ toggleFilter will not RESTORE a suspended filter with no conditions", () => {
  /**
   * ⚠ The suspended slot is reached the same way: a real filter is suspended
   * first so the field exists, then the empty one is put in its place through
   * the same saved-view door. `setFilter` cannot be used — it drops the
   * suspension by design.
   */
  viewCarrying(EMPTY_FILTER);
  useSheetStore.setState({ view: { ...view(), filter: undefined, suspendedFilter: EMPTY_FILTER } });

  const outcome = useSheetStore.getState().toggleFilter();

  assert.equal(outcome, "nothing", "it reported restoring a filter that narrows nothing");
  assert.equal(view().filter, undefined, "an empty filter was restored into the view");
});

test("⚠ the control — a filter WITH a condition still suspends and restores", () => {
  const base = createScheduleSheet("Programme");
  const col = base.columns[0].id;
  const real = { combinator: "and" as const, conditions: [{ columnId: col, op: "equals" as const, value: "Alpha" }] };
  viewCarrying(real);

  assert.equal(useSheetStore.getState().toggleFilter(), "suspended");
  assert.deepEqual(view().suspendedFilter, real);
  assert.equal(useSheetStore.getState().toggleFilter(), "restored");
  assert.deepEqual(view().filter, real);
});

test("⚠⚠ setFilter drops a condition-less filter rather than storing it", () => {
  /**
   * Storing it would leave `isFiltering` false while `view.filter` is set — the
   * toolbar saying the sheet is unfiltered beside a filter object nothing can
   * clear, because the Clear button sets the same `undefined` that is already
   * meant to be there.
   */
  const base = createScheduleSheet("Programme");
  useSheetStore.getState().setSheet({ ...base, rows: [createRow({})] });

  useSheetStore.getState().setFilter(EMPTY_FILTER);
  assert.equal(view().filter, undefined, "an empty condition list was stored as a filter");

  // The control: a filter with a condition IS stored.
  const col = base.columns[0].id;
  const real = { combinator: "and" as const, conditions: [{ columnId: col, op: "equals" as const, value: "Alpha" }] };
  useSheetStore.getState().setFilter(real);
  assert.deepEqual(view().filter, real, "a real filter was dropped as well");
});
