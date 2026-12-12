/**
 * §18.2.1's Scheduling ▸ Defaults, end to end — the workspace setting, the new
 * sheet it seeds and the new row it writes.
 *
 * ⚠⚠ **THE WHOLE CHAIN, for `defaultSchedulingMode.test.ts`'s reason**, written
 * there in as many words: a test that stopped at the store *"would pass
 * throughout the period the field did nothing, which is precisely the state it
 * was found in"*. Both of these settings drive code somebody can see, so both
 * are asserted where it shows.
 *
 * ⚠⚠ **THE TWO BEHAVE DIFFERENTLY AND THAT IS THE POINT OF THE FILE.**
 * `newRowMode` is SEEDED onto the sheet at `File ▸ New`, because
 * `sheet.schedule.defaultSchedulingMode` is already authored per sheet by
 * `schedule.setDefaultMode` and a workspace standard resolving ahead of it
 * would silently overrule a choice made on this programme. `newRowDurationDays`
 * has nothing to overrule, so it is read live on every row. **A test that
 * asserted them the same way would be describing a product this is not.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { useSettingsStore } from "../state/settingsStore";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import { writeSetting } from "../model/settingsTree";
import { findSystemColumn } from "../model/column";
import { createScheduleSheet } from "../model/factory";

function reset() {
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  useSettingsStore.getState().applyWorkspace({});
  useSheetStore.getState().setSheet(createScheduleSheet());
}

/** Author a workspace setting the way the panel does — by path. */
function set(path: string, value: unknown) {
  useSettingsStore.getState().setSettings(writeSetting(useSettingsStore.getState().user, path, value));
}

const sheet = () => useSheetStore.getState().sheet;
const cellOf = (rowId: string, system: "scheduling" | "duration") => {
  const s = sheet();
  const col = findSystemColumn(s.columns, system);
  assert.ok(col, `the fixture has no ${system} column, so this test proves nothing`);
  return s.rows.find((r) => r.id === rowId)?.cells[col.id];
};

test("the shipped defaults are auto and one day — the behaviour that shipped", () => {
  reset();
  assert.equal(DEFAULT_SETTINGS.scheduling.newRowMode, "auto");
  assert.equal(DEFAULT_SETTINGS.scheduling.newRowDurationDays, 1);
});

test("⚠⚠ File ▸ New SEEDS the sheet from the workspace default", () => {
  reset();
  set("scheduling.newRowMode", "manual");
  useSheetStore.getState().newSheet();
  assert.equal(sheet().schedule.defaultSchedulingMode, "manual", "the new sheet did not take the standard");
  // And the row that follows is manual, which is the thing a person sees.
  const id = useSheetStore.getState().addRow();
  assert.equal(cellOf(id, "scheduling"), "manual");
});

test("⛔⛔ a SHEET ALREADY OPEN is not re-seeded — the workspace must not overrule it", () => {
  /**
   * ⚠⚠ **This is the ruling, asserted.** A workspace standard that resolved
   * ahead of the per-sheet field would rewrite a choice somebody made on this
   * programme the first time this firm's machine opened it. Seeding happens at
   * creation and nowhere else.
   */
  reset();
  useSheetStore.getState().setDefaultSchedulingMode("manual");
  set("scheduling.newRowMode", "auto");
  assert.equal(sheet().schedule.defaultSchedulingMode, "manual", "the workspace overruled the open sheet");
  const id = useSheetStore.getState().addRow();
  assert.equal(cellOf(id, "scheduling"), "manual", "the row followed the workspace rather than the sheet");
});

test("⚠⚠ a new row takes the default duration, and it is written as a CELL", () => {
  reset();
  set("scheduling.newRowDurationDays", 5);
  const id = useSheetStore.getState().addRow();
  assert.equal(cellOf(id, "duration"), "5d");
});

test("⛔⛔ the DEFAULT of 1 writes NO cell — the asymmetry that keeps stored files unchanged", () => {
  /**
   * ⚠⚠ `bridge.ts` reads a row with no duration cell as `duration?.days ?? 1`,
   * so an explicit `1d` on every new row would be the same schedule in a
   * different document — every stored programme growing cells it did not have.
   * The same asymmetry `defaultSchedulingMode` is held to, and the same rule the
   * worktree-at-previous-HEAD output sweep exists to prove.
   */
  reset();
  const id = useSheetStore.getState().addRow();
  assert.equal(cellOf(id, "duration"), undefined, "a 1-day default wrote a cell it did not need to");
});

test("⚠ ZERO is written, because a milestone cannot be inferred from an absent cell", () => {
  reset();
  set("scheduling.newRowDurationDays", 0);
  const id = useSheetStore.getState().addRow();
  assert.equal(cellOf(id, "duration"), "0d");
});

test("⚠ the duration default is read LIVE, not seeded — changing it moves the NEXT row only", () => {
  reset();
  const before = useSheetStore.getState().addRow();
  set("scheduling.newRowDurationDays", 7);
  const after = useSheetStore.getState().addRow();
  assert.equal(cellOf(before, "duration"), undefined, "an existing row was rewritten");
  assert.equal(cellOf(after, "duration"), "7d");
});

test("⚠⚠ File ▸ New seeds ALL THREE per-sheet fields, not only the one with a visible row", () => {
  /**
   * ⚠ Scheduling ▸ Progress's two are seeded by the same call and are easy to
   * lose: neither shows on the grid, so a regression in either is invisible
   * until an export or a forecast disagrees with the firm's convention.
   * `defaultSchedulingMode` writes a cell and would be noticed; these would not.
   */
  reset();
  set("scheduling.newRowMode", "manual");
  set("progress.statedProgressWins", "percentComplete");
  set("progress.headlinePercent", "physical");
  useSheetStore.getState().newSheet();
  assert.deepEqual(
    {
      mode: sheet().schedule.defaultSchedulingMode,
      basis: sheet().schedule.progressBasis,
      headline: sheet().schedule.headlinePercent,
    },
    { mode: "manual", basis: "percentComplete", headline: "physical" },
  );
});

test("⚠ and a sheet made with no standard set carries the shipped three", () => {
  // The control: without this, the test above would pass just as happily if
  // `createScheduleSheet` hard-coded the same values the fixture asks for.
  reset();
  useSheetStore.getState().newSheet();
  assert.deepEqual(
    {
      mode: sheet().schedule.defaultSchedulingMode,
      basis: sheet().schedule.progressBasis,
      headline: sheet().schedule.headlinePercent,
    },
    { mode: "auto", basis: "remainingDuration", headline: "duration" },
  );
});
