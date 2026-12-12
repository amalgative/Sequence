/**
 * §18.2.1's Grid ▸ Rows and columns — the DEFAULTS a new view starts from.
 *
 * ⚠⚠ **The clause scopes this row "User (view may override)"**, so the setting
 * is what a view BEGINS at and not what it is pinned to: dragging a row taller
 * afterwards is the override, and nothing writes it back. A test asserting the
 * live view always equals the setting would be testing the opposite feature.
 *
 * ⚠⚠ **THE WHOLE CHAIN, and only the whole chain proves anything here.** The
 * setting could be stored, resolved and rendered in the panel while
 * `freshView()` went on using the shipped constant — which is the exact state
 * `defaultSchedulingMode.test.ts` found §4.6 in, where every part existed except
 * the sentence that reads the value.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { useSettingsStore } from "../state/settingsStore";
import { DEFAULT_SETTINGS, type UserSettings } from "../engine/settings/schema";
import { DEFAULT_ROW_HEIGHT, ROW_HEIGHT_MAX } from "../model/view";

function reset() {
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  useSettingsStore.getState().applyWorkspace({});
}

const view = () => useSheetStore.getState().view;

/**
 * ⚠ Takes a PARTIAL and spreads the shipped defaults under it. Written out in
 * full, this had to be edited every time `GridSchema` grew a field — it broke
 * when §18.2.1's Dates and units landed — and a test that needs editing to keep
 * compiling is a test that will one day be edited into passing.
 */
const setGrid = (grid: Partial<UserSettings["grid"]>) =>
  useSettingsStore.getState().update((u) => ({ ...u, grid: { ...DEFAULT_SETTINGS.grid, ...grid } }));

test("⚠ THE CONTROL — a new sheet starts at the SHIPPED defaults when nobody has chosen", () => {
  reset();
  useSheetStore.getState().newSheet();
  // ⚠ Without this, "the setting changed the view" could pass with the default
  // path broken, because both readings would be the authored one.
  assert.equal(view().rowHeight, DEFAULT_ROW_HEIGHT);
  assert.equal(view().frozenColumnCount, 0);
});

test("⛔⛔ A NEW SHEET STARTS AT THE PERSON'S ROW HEIGHT AND FREEZE COUNT", () => {
  reset();
  setGrid({ rowHeight: 40, frozenColumnCount: 2 });
  useSheetStore.getState().newSheet();
  assert.equal(view().rowHeight, 40, "the authored row height never reached freshView()");
  assert.equal(view().frozenColumnCount, 2, "the authored freeze count never reached freshView()");
});

test("⚠⚠ AND A WORKSPACE STANDARD REACHES IT, without this store knowing §18.1 exists", () => {
  reset();
  setGrid({ rowHeight: 40, frozenColumnCount: 2 });
  // ⚠ `locked` — a policy must beat a value the person actually set, which is
  // the case §18.1 says must be visible rather than silent.
  useSettingsStore.getState().applyWorkspace({ "grid.rowHeight": { value: 32, locked: true } });
  useSheetStore.getState().newSheet();
  assert.equal(view().rowHeight, 32, "the workspace policy did not reach a new view");
  // ⚠ And the path the workspace said nothing about keeps the person's value.
  assert.equal(view().frozenColumnCount, 2, "a path the workspace never mentioned was overwritten");
});

test("⛔ A HEIGHT THE RENDERER CANNOT DRAW IS CLAMPED, not carried into the view", () => {
  reset();
  /**
   * ⚠ Written past the schema's own maximum on purpose. `.catch()` degrades a
   * BAD value, and this is a well-typed number that a later build's wider bounds
   * could legitimately produce — the store is the last place to refuse it, and
   * `clampRowHeight` is where the renderer's limits are already stated.
   */
  setGrid({ rowHeight: ROW_HEIGHT_MAX + 200, frozenColumnCount: 0 });
  useSheetStore.getState().newSheet();
  assert.equal(view().rowHeight, ROW_HEIGHT_MAX, "an out-of-range row height reached the view");
});
