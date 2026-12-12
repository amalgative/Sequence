/**
 * §4.3's manual calculation mode.
 *
 * ⚠⚠ **`spec.md` §4.3: "Calculation runs on change by default; a per-sheet
 * manual calculation mode with an explicit Recalculate command exists for bulk
 * editing."** `sheet.schedule.autoCalculate` carried that flag from the day the
 * schema was written and was read by NOTHING and written by NOTHING — one of
 * three fields the 2026-08-20 schema sweep found referenced exactly once, at
 * their own declaration, and the only one with a spec behind it.
 *
 * ⚠⚠ **I nearly deleted the menu item instead.** `Schedule ▸ Recalculate` was
 * greyed, and I proposed removing it as an item promising something that "cannot
 * exist" because the engine recomputes on every edit. That is the DEFAULT, not
 * the whole of §4.3, and deleting it would have recorded a refusal from
 * silence — the 2026-08-18 failure that reached the published roadmap. The
 * assertions below are the behaviour that reasoning would have thrown away.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
}
const st = () => useSheetStore.getState();
const finish = () => st().derived?.projectFinish ?? null;
const durationCol = () => st().sheet.columns.find((c) => c.system === "duration")!.id;
/**
 * ⚠ The LAST row, not the first. `demoSheet()`'s row 0 is a SUMMARY whose
 * duration the engine derives — writing "40d" into its cell changes the cell
 * and moves no date, so the baseline test failed and the gate looked broken. A
 * fixture that cannot show the effect is not evidence about the code.
 */
const movingRow = () => st().sheet.rows[st().sheet.rows.length - 1]!.id;

test("automatic is the default, and an edit moves the dates at once", () => {
  reset();
  assert.equal(st().sheet.schedule.autoCalculate, true);
  const before = finish();
  useSheetStore.getState().setCell(movingRow(), durationCol(), "40d");
  assert.notEqual(finish(), before, "an edit in automatic mode did not re-plan");
  assert.equal(st().scheduleStale, false);
});

test("⚠⚠ in MANUAL mode an edit does NOT move the dates, and SAYS SO", async () => {
  // The whole feature, and the whole risk. Holding the schedule back is only
  // safe because the flag goes up with it: dates that no longer follow from the
  // rows, with nothing saying so, is the lie this product exists to refuse.
  reset();
  await conductor.dispatch("schedule.setAutoCalculate", { on: false });
  const held = finish();
  useSheetStore.getState().setCell(movingRow(), durationCol(), "40d");
  assert.equal(finish(), held, "manual mode recalculated anyway");
  assert.equal(st().scheduleStale, true, "the schedule was held back and nothing said so");
});

test("⚠⚠ Recalculate brings them up to date and clears the flag", async () => {
  reset();
  await conductor.dispatch("schedule.setAutoCalculate", { on: false });
  const held = finish();
  useSheetStore.getState().setCell(movingRow(), durationCol(), "40d");
  assert.equal(st().scheduleStale, true);

  const r = await conductor.dispatch("schedule.recalculate", {});
  assert.equal(r.ok, true);
  assert.notEqual(finish(), held, "Recalculate did not move the dates");
  assert.equal(st().scheduleStale, false);
});

test("⚠ turning automatic back ON recomputes immediately", async () => {
  // Leaving a held-back schedule showing under a mode that says "automatic" is
  // the one state that would be a straightforward lie.
  reset();
  await conductor.dispatch("schedule.setAutoCalculate", { on: false });
  const held = finish();
  useSheetStore.getState().setCell(movingRow(), durationCol(), "40d");
  assert.equal(finish(), held);

  await conductor.dispatch("schedule.setAutoCalculate", { on: true });
  assert.notEqual(finish(), held, "returning to automatic left the stale dates showing");
  assert.equal(st().scheduleStale, false);
});

test("⚠⚠ Recalculate is NOT an edit — no undo step, no dirty flag", async () => {
  // It changes no row. Entering the undo stack would make Ctrl+Z undo a
  // calculation, and marking the file dirty would offer to save a document
  // nothing in it changed.
  reset();
  await conductor.dispatch("schedule.setAutoCalculate", { on: false });
  useSheetStore.getState().setCell(movingRow(), durationCol(), "40d");
  const undoDepth = st().past.length;
  useSheetStore.setState({ dirty: false });

  await conductor.dispatch("schedule.recalculate", {});
  assert.equal(st().past.length, undoDepth, "Recalculate pushed an undo step");
  assert.equal(st().dirty, false, "Recalculate marked the file dirty");
});

test("⚠ Recalculate in AUTOMATIC mode is harmless and reports nothing was stale", async () => {
  reset();
  const before = finish();
  const r = await conductor.dispatch("schedule.recalculate", {});
  const value = r.ok === true ? (r.result as { wasOutOfDate: boolean }) : null;
  assert.equal(value?.wasOutOfDate, false);
  assert.equal(finish(), before);
});

test("⚠ a NEW sheet starts clean — and this guard is WEAKER than it looks", () => {
  // `gated` is passed `null` for a new or opened sheet. Passing the outgoing
  // sheet's result would put the PREVIOUS programme's dates on this one —
  // another project's schedule, silently, which is far worse than a stale one.
  reset();
  useSheetStore.getState().setAutoCalculate(false);
  const previousDerived = st().derived;
  assert.ok(previousDerived, "the outgoing sheet must have a schedule, or this guard proves nothing");

  useSheetStore.getState().newSheet();
  /**
   * ⚠ `null` is the RIGHT answer here and my first assertion said otherwise: a
   * new sheet has zero rows, so `scheduleSheet` returns null because there is
   * nothing to schedule.
   *
   * ⚠⚠ **And this cannot fail, which is worth saying rather than leaving it to
   * look like proof.** Breaking `newSheet`'s `gated(sheet, null)` to
   * `gated(sheet, get().derived)` changes NOTHING, because
   * `createScheduleSheet()` always carries `autoCalculate: true` and the gate
   * recomputes whatever it is passed. The reachable version of this risk is the
   * OPEN path — a stored `.ammg` in manual mode — and that goes through the
   * platform file layer, which a unit test here cannot reach without mocking it.
   * Recorded in `sheetStore.ts` beside both call sites.
   */
  assert.notStrictEqual(st().derived, previousDerived, "the new sheet inherited the old programme's schedule");
  assert.equal(st().derived, null, "an empty sheet reported a schedule");
  assert.equal(st().scheduleStale, false, "a sheet with nothing to compute was flagged stale");
});

test("⚠ the mode is per-SHEET and rides the undo stack, like any other setting", async () => {
  reset();
  await conductor.dispatch("schedule.setAutoCalculate", { on: false });
  assert.equal(st().sheet.schedule.autoCalculate, false);
  useSheetStore.getState().undo();
  assert.equal(st().sheet.schedule.autoCalculate, true, "switching mode was not undoable");
});

test("⚠ the action reports the mode AND whether the dates are behind", async () => {
  reset();
  const r = await conductor.dispatch("schedule.setAutoCalculate", { on: false });
  const value = r.ok === true ? (r.result as { autoCalculate: boolean; outOfDate: boolean }) : null;
  assert.equal(value?.autoCalculate, false);
  assert.equal(typeof value?.outOfDate, "boolean");
});
