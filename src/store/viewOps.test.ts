/**
 * §6.8's saved views — apply, duplicate, delete, and the default pointer.
 *
 * ⚠⚠ **Seven survivors across four methods, and the same two fixture faults
 * explain all of them**: a sheet holding ONE view, and a view whose column
 * selection already matches the sheet.
 *
 * ⛔⛔ **`deleteView`'s filter inverted keeps ONLY the view you deleted**, and
 * `duplicateView`'s `find` inverted copies a DIFFERENT one — neither is visible
 * with a single view on the sheet. **`setDefaultView`'s existence check inverted
 * accepts an id no view carries**, which is the dangling default the guard was
 * written to prevent, and it needs an id that is genuinely absent.
 *
 * ⛔⛔ **AND `applyView`'s COLUMN RESTORE IS THE DANGEROUS ONE.** It is the one
 * part of a view that is a COMMIT rather than a way of looking, and it is
 * guarded twice:
 *   - `v.columnIds.length > 0` skips the restore for a view recording no
 *     selection. Turned into `>= 0`, applying an OLDER view — one saved before
 *     column selection existed, whose `columnIds` defaults to `[]` — computes an
 *     empty wanted-set and **hides every column on the sheet.**
 *   - `Boolean(c.hidden) === wanted.has(c.id)` asks whether any column's
 *     visibility must CHANGE. Inverted it asks the opposite, so a view whose
 *     selection differs from the sheet is not applied at all, while one that
 *     already matches lands an undo step for nothing. **Both directions are
 *     asserted, because each mutant is invisible from the other side.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { setTimelineControl } from "../model/timelineSurface";
import { createScheduleSheet, createRow } from "../model/factory";
import { ViewSchema } from "../model/view";
import { newId } from "../model/ids";
import type { Sheet } from "../model";

const s = () => useSheetStore.getState();
const views = () => s().sheet.views;
const viewIds = () => views().map((v) => v.id);
const visible = () => s().sheet.columns.filter((c) => !c.hidden).map((c) => c.id);

/** A sheet carrying the given saved views. */
function seeded(make: (sheet: Sheet) => Record<string, unknown>[]): Sheet {
  const base = createScheduleSheet("Programme");
  const withRows = { ...base, rows: [createRow({})] };
  const parsed = make(withRows).map((v) =>
    ViewSchema.parse({ id: newId("view"), name: "Saved", type: "gantt", sheetId: base.id, ...v }),
  );
  useSheetStore.getState().setSheet({ ...withRows, views: parsed });
  return useSheetStore.getState().sheet;
}

test("⚠⚠ deleting one view leaves every OTHER view standing", () => {
  seeded(() => [{ name: "A" }, { name: "B" }, { name: "C" }]);
  const [a, b, c] = viewIds();
  s().deleteView(b);
  assert.deepEqual(viewIds(), [a, c], "deleting one view took the others with it");
});

test("⚠⚠ deleting a view that is NOT the default leaves the default alone", () => {
  seeded(() => [{ name: "A" }, { name: "B" }]);
  const [a, b] = viewIds();
  s().setDefaultView(a);
  assert.equal(s().sheet.defaultViewId, a, "the fixture set no default — the assertion below is vacuous");

  s().deleteView(b);
  assert.equal(s().sheet.defaultViewId, a, "deleting an unrelated view cleared the default");
});

test("⚠ deleting the view that IS the default clears it — no dangling pointer", () => {
  seeded(() => [{ name: "A" }, { name: "B" }]);
  const [a] = viewIds();
  s().setDefaultView(a);
  s().deleteView(a);
  assert.equal(s().sheet.defaultViewId, null, "the default still points at a deleted view");
});

test("⚠⚠ the default may only be set to a view the sheet actually has", () => {
  /**
   * ⚠ The discriminating call names an id NO view carries. With two views on the
   * sheet, `some((v) => v.id !== viewId)` is true for any id whatever — so the
   * check stops checking and a default pointing nowhere is stored, which does
   * nothing on the next open and says nothing about why.
   */
  seeded(() => [{ name: "A" }, { name: "B" }]);
  const [a] = viewIds();
  s().setDefaultView(a);

  s().setDefaultView(newId("view"));

  assert.equal(s().sheet.defaultViewId, null, "a default was set to a view that does not exist");
});

test("⚠ the control — a default naming a real view IS stored, and null clears it", () => {
  seeded(() => [{ name: "A" }, { name: "B" }]);
  const [, b] = viewIds();
  s().setDefaultView(b);
  assert.equal(s().sheet.defaultViewId, b, "a valid default was refused");
  s().setDefaultView(null);
  assert.equal(s().sheet.defaultViewId, null);
});

test("⚠⚠ a duplicate copies the view NAMED", () => {
  seeded(() => [
    { name: "A", search: "alpha" },
    { name: "B", search: "bravo" },
  ]);
  const [, b] = viewIds();

  const copy = s().duplicateView(b, "B copy");

  assert.ok(copy, "no copy was made");
  assert.equal(views().length, 3);
  const made = views().find((v) => v.id === copy)!;
  assert.equal(made.name, "B copy");
  assert.equal(made.search, "bravo", "the copy is of a different view");
});

test("⚠⚠ applying a view that records NO column selection hides nothing", () => {
  /**
   * ⛔ `columnIds` defaults to `[]`, so this is every view saved before column
   * selection existed — and one that means "every column". Under `>= 0` the
   * wanted-set is empty and the restore hides the entire sheet.
   */
  seeded(() => [{ name: "Old" }]);
  // ⚠ NOT "every column": a shipped sheet already hides some. The claim is that
  // applying the view CHANGES nothing, so the before-set is what it is compared
  // against — and it must be non-empty, or the mutant would hide nothing either.
  const before = visible();
  assert.ok(before.length > 0, "the fixture has no visible columns — the assertion below is vacuous");

  s().applyView(viewIds()[0]);

  assert.deepEqual(visible(), before, "applying a selection-less view hid columns");
});

test("⚠⚠ applying a view that DOES record a selection restores exactly it", () => {
  const sheet = seeded((sh) => [{ name: "Narrow", columnIds: [sh.columns[0].id, sh.columns[1].id] }]);
  const wanted = [sheet.columns[0].id, sheet.columns[1].id];
  assert.ok(sheet.columns.length > 2, "the fixture selects every column — nothing would need to change");

  s().applyView(viewIds()[0]);

  assert.deepEqual(visible(), wanted, "the view's column selection was not applied");
});

test("⚠⚠ applying the SAME selection twice costs one commit, not two", () => {
  /**
   * The other direction of the same guard. `changes` asks whether any column's
   * visibility must move; inverted it is true precisely when none must, so a
   * re-apply lands an undo step for a sheet that did not change.
   */
  const sheet = seeded((sh) => [{ name: "Narrow", columnIds: [sh.columns[0].id, sh.columns[1].id] }]);
  assert.ok(sheet.columns.length > 2);
  s().applyView(viewIds()[0]);

  const depth = s().past.length;
  s().applyView(viewIds()[0]);

  assert.equal(s().past.length, depth, "re-applying an already-applied selection landed an undo step");
});

/* -- 2026-10-03: a saved view could hide the name column ------------------- */

test("⛔⛔ a view that LEAVES OUT the name column still leaves it showing", () => {
  /**
   * The first column holds each row's name, and `view.columnVisible`, the column header menu and the
   * Views panel all refuse to hide it (`model/columnPlacement.ts`). Applying a saved view was the
   * door that still could: a view recording only Duration and Start hid "Task name", and the grid
   * then indented, labelled and named rows from whatever column came next.
   */
  const sheet = seeded((sh) => [{ name: "No names", columnIds: [sh.columns[1].id, sh.columns[2].id] }]);
  assert.ok(!sheet.columns[0].hidden, "the control: the name column starts visible");

  s().applyView(viewIds()[0]);

  assert.deepEqual(visible(), [sheet.columns[0].id, sheet.columns[1].id, sheet.columns[2].id], "the view's columns, and the name column kept");
});

test("⚠ …and a view whose selection already matches, but for the name column, is still one undo step at most", () => {
  const sheet = seeded((sh) => [{ name: "No names", columnIds: [sh.columns[1].id] }]);
  s().applyView(viewIds()[0]);
  assert.deepEqual(visible(), [sheet.columns[0].id, sheet.columns[1].id]);
  const depth = s().past.length;
  // Re-applying it: the name column is "not wanted" by the view and visible by the rule — that is
  // the settled state, not a change, so it must not land another commit.
  s().applyView(viewIds()[0]);
  assert.equal(s().past.length, depth, "re-applying landed an undo step for the kept name column");
});

test("⚠ a view hiding a column OTHER than the first still hides it — the rule is about the name only", () => {
  const sheet = seeded((sh) => [{ name: "Names only", columnIds: [sh.columns[0].id] }]);
  s().applyView(viewIds()[0]);
  assert.deepEqual(visible(), [sheet.columns[0].id]);
});

test("saveView and applyView round-trip zoomPxPerDay when a timeline control is attached", async () => {
  seeded(() => [{ name: "Initial" }]);
  let liveZoom = 28;
  setTimelineControl({
    zoom: () => ({ ok: true, pxPerDay: liveZoom }),
    today: () => ({ ok: true, pxPerDay: liveZoom }),
    getZoom: () => liveZoom,
    setZoom: (px) => {
      liveZoom = px;
      return { ok: true, pxPerDay: liveZoom };
    },
  });
  try {
    const savedId = s().saveView("Zoomed in");
    const saved = views().find((v) => v.id === savedId)!;
    assert.equal(saved.zoomPxPerDay, 28);
    liveZoom = 14;
    s().applyView(savedId);
    assert.equal(liveZoom, 28);

    // Update view in place captures live search and zoom while keeping name and metadata
    s().setSearch("critical wall");
    liveZoom = 36;
    const { conductor } = await import("../conductor/actions");
    const upd = await conductor.dispatch("view.update", { viewId: savedId });
    assert.equal(upd.ok, true);
    const updated = views().find((v) => v.id === savedId)!;
    assert.equal(updated.name, "Zoomed in");
    assert.equal(updated.search, "critical wall");
    assert.equal(updated.zoomPxPerDay, 36);
  } finally {
    setTimelineControl(null);
  }
});
