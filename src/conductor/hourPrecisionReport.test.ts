/**
 * §4.2's `schedule.setHourPrecision` — the two things it REPORTS, not the thing
 * it sets. Sweep twenty-three left both alive.
 *
 * ```ts
 * inEffect: on && !!shifts,
 * note: on && !shifts ? "The project calendar defines no shifts…" : undefined,
 * ```
 *
 * ⚠⚠ **BOTH ROWS ARE `&&` → `||`, AND `&&` AND `||` AGREE WHENEVER THE TWO TERMS
 * AGREE.** So each is visible only on the combinations where `on` and `shifts`
 * DISAGREE — and the two rows need DIFFERENT disagreements, because one reads
 * `!shifts` and the other `!!shifts`:
 *
 * | `on` | shifts | `inEffect` orig / mutant | `note` orig / mutant |
 * |---|---|---|---|
 * | true | none | false / **true** | set / set |
 * | false | present | false / **true** | none / none |
 * | true | present | true / true | none / **set** |
 * | false | none | false / false | none / **set** |
 *
 * ▶▶ **So the fixture is the full 2×2 and nothing less.** Any single combination
 * leaves at least one row untouched, and the two combinations that catch
 * `inEffect` are exactly the two that cannot catch `note`.
 *
 * ⛔⛔ **AND `hourPrecision: on` — the field a test naturally asserts — IS THE ONE
 * FIELD NEITHER MUTANT TOUCHES.** It echoes the parameter, so it is identical
 * under every reading. A test that turns hour precision on and checks
 * `hourPrecision === true` passes under both mutants and reads as coverage of the
 * action. **The value of this action is invariant 8's answer — what it DID, not
 * what was set — and that is precisely the part that was unmeasured.**
 *
 * ⚠ The quiet direction matters here. Under the `inEffect` mutant, turning hour
 * precision on with no shifts reports `inEffect: true` — the caller is told the
 * programme was re-planned by the hour when it is still day-grained, which is the
 * exact misreading the field was added to prevent.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

type Report = { hourPrecision: boolean; was: boolean; inEffect: boolean; note?: string };

const ok = <T,>(r: { ok: boolean; result?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r.result as { error?: unknown })?.error)}`);
  return r.result as T;
};

const SHIFTS = [
  { start: "08:00", end: "12:00" },
  { start: "13:00", end: "17:00" },
]; // eight hours

const WORKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday"];

/** No project calendar at all, so `schedule.projectCalendar?.shifts` is undefined. */
const withoutShifts = () => {
  useSheetStore.getState().setSheet(demoSheet());
  useSheetStore.getState().setProjectCalendar(null);
};

/** A calendar that defines §4.1's working day as shift windows. */
const withShifts = async () => {
  useSheetStore.getState().setSheet(demoSheet());
  const r = await conductor.dispatch("schedule.setCalendar", { workdays: WORKDAYS, shifts: SHIFTS });
  assert.equal(r.ok, true, `the shifts fixture was refused: ${String(r.ok === false && r.error)}`);
};

const set = async (on: boolean) => ok<Report>(await conductor.dispatch("schedule.setHourPrecision", { on }));

const shiftsPresent = () => !!useSheetStore.getState().sheet.schedule.projectCalendar?.shifts;

// ── the fixture's two halves, asserted before anything depends on them ───────

test("⚠ the two halves of the fixture really do differ on `shifts`", async () => {
  withoutShifts();
  assert.equal(shiftsPresent(), false, "the no-shifts half has a calendar with shifts");
  await withShifts();
  assert.equal(shiftsPresent(), true, "the shifts half did not get any");
});

// ── `inEffect` — the two combinations where `on` and `shifts` disagree ───────

test("⚠⚠ ON with NO shifts is NOT in effect — the programme stays day-grained", async () => {
  withoutShifts();
  const r = await set(true);
  assert.equal(r.hourPrecision, true, "the setting itself did not take");
  assert.equal(r.inEffect, false, "it claims the programme was re-planned by the hour, and it was not");
});

test("⚠⚠ OFF with shifts present is NOT in effect either — `inEffect` needs BOTH", async () => {
  await withShifts();
  const r = await set(false);
  assert.equal(r.inEffect, false, "hour precision is off, so nothing is in effect by the hour");
});

test("⚠ ON with shifts present IS in effect — the one combination that is", async () => {
  await withShifts();
  const r = await set(true);
  assert.equal(r.inEffect, true);
});

// ── the note — the other two combinations ───────────────────────────────────

test("⚠⚠ ON with shifts present carries NO note — there is nothing to warn about", async () => {
  await withShifts();
  const r = await set(true);
  assert.equal(r.note, undefined, "it warns that no shifts are defined while shifts are defined");
});

test("⚠⚠ OFF with no shifts carries NO note either — the warning is about turning it ON", async () => {
  withoutShifts();
  const r = await set(false);
  assert.equal(
    r.note,
    undefined,
    "turning hour precision OFF warned that the calendar defines no shifts, which is not the caller's problem",
  );
});

test("⚠ ON with no shifts DOES carry the note, naming the way out", async () => {
  withoutShifts();
  const r = await set(true);
  assert.match(r.note ?? "", /defines no shifts/);
  assert.match(r.note ?? "", /schedule\.setCalendar/, "the warning must name the action that fixes it");
});

/**
 * ⛔ KNOWN NEGATIVE, LABELLED: `hourPrecision` echoes the parameter and is
 * identical under both mutants. It is asserted because it is the contract, NOT
 * because it discriminates — do not count it toward either row.
 */
test("⛔ KNOWN NEGATIVE (does not discriminate): `was` reports the previous value", async () => {
  withoutShifts();
  await set(true);
  const second = await set(false);
  assert.equal(second.was, true, "`was` must report what it was before this call");
  assert.equal(second.hourPrecision, false);
});
