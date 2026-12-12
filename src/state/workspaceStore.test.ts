/**
 * D11's LIVE workspace layout — the rail, the menus and the drawer's width.
 *
 * ⚠⚠ **FOUR MUTANTS SURVIVED HERE AND NO TEST FILE IMPORTED THIS MODULE AT
 * ALL.** It is what `workspace.railPanel` and `workspace.menu` write through,
 * and on 2026-09-01 it was cited — in `tools/command-register.mjs`'s
 * `interface-layout-panel-visibility` — as the reason §18.2.1's *"which panels
 * exist"* should NOT get a settings row: **a second door onto one piece of
 * state.** That reasoning holds, and the one door had nothing testing it.
 *
 * ⛔⛔ **THE UN-HIDE MUTANT IS THE ONE THAT MATTERS.** `hidden.filter(x => x !==
 * id)` flipped to `=== id` keeps ONLY the id being un-hidden, so **un-hiding one
 * panel makes every other hidden panel reappear.** Somebody who has pared the
 * rail down to the four panels they use gets all sixteen back, and the suite
 * stays green. A `state/` defect corrupts what is STORED and survives a reload,
 * which is the class this repository's own prompt calls worse than anything
 * found in the engine.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useWorkspaceStore } from "./workspaceStore";
import { defaultWorkspace, RAIL_MAX_WIDTH, RAIL_MIN_WIDTH } from "../model/workspace";

function reset(): void {
  useWorkspaceStore.getState().reset();
}
const rail = () => useWorkspaceStore.getState().workspace.rail;
const menus = () => useWorkspaceStore.getState().workspace.menus;

test("⚠ the shipped workspace hides nothing — the fixture every test below starts from", () => {
  reset();
  assert.deepEqual(rail().hidden, []);
  assert.deepEqual(menus().hidden, []);
  assert.deepEqual(useWorkspaceStore.getState().workspace, defaultWorkspace());
});

test("⛔⛔ un-hiding ONE rail panel leaves the others hidden", () => {
  /**
   * ⚠⚠ **THREE hidden, not one.** With a single hidden panel,
   * `filter(x => x === id)` and `filter(x => x !== id)` both end at a list
   * whose only member is gone or kept — and a test that started from one panel
   * would pass under both readings. **A fixture where the property already
   * holds turns a real guard into a green light**, which is the same trap
   * `quality.test.ts` records for DCMA check 4.
   */
  reset();
  const w = useWorkspaceStore.getState();
  w.setRailPanelHidden("cost", true);
  w.setRailPanelHidden("scenarios", true);
  w.setRailPanelHidden("automation", true);
  assert.deepEqual([...rail().hidden].sort(), ["automation", "cost", "scenarios"]);

  useWorkspaceStore.getState().setRailPanelHidden("cost", false);
  assert.deepEqual(
    [...rail().hidden].sort(),
    ["automation", "scenarios"],
    "un-hiding one panel changed which OTHERS are hidden",
  );
});

test("⛔⛔ the menu bar has the same rule, and its own copy of the code", () => {
  // Two functions, one rule, and a mutation of either survived independently —
  // so both need asserting. The rail's test passing says nothing about this.
  reset();
  const w = useWorkspaceStore.getState();
  w.setMenuHidden("insert", true);
  w.setMenuHidden("rules", true);
  w.setMenuHidden("report", true);
  useWorkspaceStore.getState().setMenuHidden("rules", false);
  assert.deepEqual([...menus().hidden].sort(), ["insert", "report"]);
});

test("⚠ hiding the same panel twice does not list it twice", () => {
  // The `new Set` half. A duplicate would survive a round trip through a
  // profile and read as a corrupt workspace to anybody looking at the JSON.
  reset();
  useWorkspaceStore.getState().setRailPanelHidden("cost", true);
  useWorkspaceStore.getState().setRailPanelHidden("cost", true);
  assert.deepEqual(rail().hidden, ["cost"]);
});

test("⛔⛔ the drawer width is CLAMPED to both bounds, and each bound is its own mutant", () => {
  /**
   * ⚠ `Math.min(MAX, Math.max(MIN, round(width)))`. Two survivors: `min` → `max`
   * lets a drag past the right-hand edge store a drawer wider than any window,
   * and the inner `max` → `min` stores one narrower than its own controls. The
   * store's comment says why it clamps HERE as well as in the schema — *"a drag
   * that ran off the edge of the window must not store a width the schema would
   * then have to correct on the way back in"* — and nothing checked it.
   */
  reset();
  const w = () => useWorkspaceStore.getState().workspace.rail.width;
  useWorkspaceStore.getState().setRailWidth(99_999);
  assert.equal(w(), RAIL_MAX_WIDTH, "a drag past the edge stored an unusable width");
  useWorkspaceStore.getState().setRailWidth(1);
  assert.equal(w(), RAIL_MIN_WIDTH, "a drag inwards stored a width narrower than the controls");
  // The control: a value between the bounds is stored as given, rounded.
  useWorkspaceStore.getState().setRailWidth(360.4);
  assert.equal(w(), 360);
});
