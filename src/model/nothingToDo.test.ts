/**
 * `nothingToDo` — the rule that greys Data ▸ Clear all filters / Clear sort / Clear grouping,
 * View ▸ Collapse to level ▸ …, and the two baseline pickers, and that the actions report by.
 *
 * ⚠ Every "greyed" assertion here sits beside a CONTROL showing the same item live on a sheet where
 * it would do something. A rule that greys everything passes half of these and fails the other half.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { NOTHING, nothingToDo, type NothingToDoState } from "./nothingToDo";
import { collapsedForLevel, type Row } from "./row";
import { createRow } from "./factory";
import { FilterSchema, type Filter } from "./view";

/**
 * A ─ B ─ C   (A depth 0, B depth 1, C depth 2 — a leaf)
 * D           (depth 0, a leaf)
 * Parents — the rows whose collapse hides something — are A and B.
 */
function outline() {
  const a = createRow({}, null);
  const b = createRow({}, a.id);
  const c = createRow({}, b.id);
  const d = createRow({}, null);
  return { rows: [a, b, c, d] as Row[], a, b, c, d };
}

function state(over: Partial<NothingToDoState["view"]> = {}, rows: Row[] = outline().rows, baselines = 0): NothingToDoState {
  return {
    view: { search: "", filter: undefined, sort: [], groupBy: [], collapsed: new Set(), ...over },
    rows,
    baselines,
  };
}

const filter = (n: number): Filter => FilterSchema.parse({ conditions: Array.from({ length: n }, () => ({ columnId: "col_x", op: "equals", value: "A" })) });

test("Clear all filters: greyed with no search and no conditions; live with EITHER one", () => {
  assert.equal(nothingToDo("view.clearFilter", undefined, state()), NOTHING.filter);
  assert.equal(nothingToDo("view.clearFilter", undefined, state({ filter: filter(0) })), NOTHING.filter, "an empty filter hides nothing");
  // ⚠ Each half alone — an `&&` where the `||` is would grey both of these.
  assert.equal(nothingToDo("view.clearFilter", undefined, state({ search: "Excavate" })), null, "a search is something to clear");
  assert.equal(nothingToDo("view.clearFilter", undefined, state({ filter: filter(1) })), null, "a condition is something to clear");
  // ⚠ The action empties a search of spaces too, so the menu must not call that nothing.
  assert.equal(nothingToDo("view.clearFilter", undefined, state({ search: " " })), null);
});

test("Clear sort: greyed with no sort, live with one", () => {
  assert.equal(nothingToDo("view.clearSort", undefined, state()), NOTHING.sort);
  assert.equal(nothingToDo("view.clearSort", undefined, state({ sort: [{ columnId: "col_x", dir: "asc" }] })), null);
});

test("Clear grouping: greyed when ungrouped, live when grouped", () => {
  assert.equal(nothingToDo("view.clearGroupBy", undefined, state()), NOTHING.group);
  assert.equal(nothingToDo("view.clearGroupBy", undefined, state({ groupBy: ["col_x"] })), null);
});

test("Expand all (level 0): greyed when nothing is collapsed, live when something is", () => {
  const { rows, b } = outline();
  assert.equal(nothingToDo("view.collapseToLevel", { level: 0 }, state({}, rows)), NOTHING.expanded);
  assert.equal(nothingToDo("view.collapseToLevel", { level: 0 }, state({ collapsed: new Set([b.id]) }, rows)), null);
  // ⚠ No level at all is the action's "omit to expand everything".
  assert.equal(nothingToDo("view.collapseToLevel", undefined, state({}, rows)), NOTHING.expanded);
});

test("⚠ a collapsed LEAF hides nothing — Expand all stays greyed, Level N is compared on parents only", () => {
  const { rows, b, c, d } = outline();
  // C and D are leaves: "collapsing" them is stored but hides nothing.
  assert.equal(nothingToDo("view.collapseToLevel", { level: 0 }, state({ collapsed: new Set([c.id, d.id]) }, rows)), NOTHING.expanded);
  // Level 2 folds B (and lists leaf C, as the plot does). B alone already IS level 2 on screen.
  assert.equal(nothingToDo("view.collapseToLevel", { level: 2 }, state({ collapsed: new Set([b.id]) }, rows)), NOTHING.alreadyAt(2));
});

test("Level N: greyed when already exactly there; live when it would fold or unfold anything", () => {
  const { rows, a } = outline();
  const at2 = collapsedForLevel(rows, 2);
  assert.equal(nothingToDo("view.collapseToLevel", { level: 2 }, state({ collapsed: at2 }, rows)), NOTHING.alreadyAt(2));
  // Controls on the same sheet: every other level changes something from level 2.
  assert.equal(nothingToDo("view.collapseToLevel", { level: 1 }, state({ collapsed: at2 }, rows)), null, "level 1 folds A too");
  assert.equal(nothingToDo("view.collapseToLevel", { level: 0 }, state({ collapsed: at2 }, rows)), null, "Expand all unfolds B");
  assert.equal(nothingToDo("view.collapseToLevel", { level: 3 }, state({ collapsed: at2 }, rows)), null, "level 3 UNFOLDS B on this three-deep sheet");
  // ⚠ The same NUMBER of rows folded is not the same fold: A by hand is not level 2's B.
  const handA = state({ collapsed: new Set([a.id]) }, rows);
  assert.equal(nothingToDo("view.collapseToLevel", { level: 2 }, handA), null, "one row folded by hand reads as level 2 because the counts match");
});

test("Level N deeper than the outline: greyed on an expanded sheet with a sentence that says so", () => {
  const { rows } = outline();
  // Expanded: levels 1 and 2 fold something, level 3 and deeper fold nothing (C, at depth 2, is a leaf).
  assert.equal(nothingToDo("view.collapseToLevel", { level: 1 }, state({}, rows)), null);
  assert.equal(nothingToDo("view.collapseToLevel", { level: 2 }, state({}, rows)), null);
  assert.equal(nothingToDo("view.collapseToLevel", { level: 3 }, state({}, rows)), NOTHING.tooShallow(3));
  assert.equal(nothingToDo("view.collapseToLevel", { level: 9 }, state({}, rows)), NOTHING.tooShallow(9));
});

test("the baseline pickers: greyed with no baselines, live with one; an explicit null is always answerable", () => {
  for (const action of ["view.compareBaseline", "schedule.setPrimaryBaseline"]) {
    assert.equal(nothingToDo(action, undefined, state({}, undefined, 0)), NOTHING.noBaseline, action);
    assert.equal(nothingToDo(action, undefined, state({}, undefined, 1)), null, `${action} with a baseline`);
    assert.equal(nothingToDo(action, { baseline: "Rev C" }, state({}, undefined, 0)), NOTHING.noBaseline, `${action} by name, none taken`);
    // ⚠ null means "back to the primary" / "no primary" — clearing needs no baseline to exist.
    assert.equal(nothingToDo(action, { baseline: null }, state({}, undefined, 0)), null, `${action} with null`);
  }
});

test("an action it does not know about is never 'nothing to do'", () => {
  assert.equal(nothingToDo("edit.undo", undefined, state()), null);
  assert.equal(nothingToDo("view.sort", { column: "Finish" }, state()), null);
});

test("the sentences are a person's — no internal references, each says what is (or is not) there", () => {
  const all = [NOTHING.filter, NOTHING.sort, NOTHING.group, NOTHING.expanded, NOTHING.noBaseline, NOTHING.tooShallow(4), NOTHING.alreadyAt(2)];
  for (const s of all) assert.doesNotMatch(s, /§|spec\.md|plan\.md|\.ts\b|`/, s);
  assert.equal(NOTHING.noBaseline, "Take a baseline first.");
});
