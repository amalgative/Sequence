/**
 * §4.3's critical-float threshold — `Total Float ≤ threshold is critical`.
 *
 * ⚠⚠ **This exists because the field had a READER AND NO WRITER.**
 * `bridge.ts` passed `criticalThresholdDays` to the engine, `schedule.ts` used
 * it, the schema defaulted it to 0 — and nothing in the product could change it,
 * while `spec.md` §4.3 says the threshold is "configurable per project". Found
 * by a menu audit on 2026-08-20, not by anything that was watching, which is
 * why the assertions below are about the WHOLE CHAIN reaching the engine rather
 * than about the setter storing a number. A test that only checked the store
 * would have passed throughout the period the field did nothing.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
}

const threshold = () => useSheetStore.getState().sheet.schedule.criticalThresholdDays;
const criticalCount = () =>
  [...(useSheetStore.getState().derived?.tasks.values() ?? [])].filter((t) => t.critical).length;

test("the threshold starts at §4.3's default of 0 days", () => {
  reset();
  assert.equal(threshold(), 0);
});

test("⚠⚠ setting it REACHES THE ENGINE — the whole point, and the part that was missing", async () => {
  // A setter that stored the number and never reached `schedule()` would look
  // identical from the store's side, and that is exactly the state this field
  // was in: stored, read by the engine's input builder, and never varied.
  //
  // ⚠⚠ **Asserted DOWNWARD, and the reason is an instrument failure worth
  // keeping.** This first read "raise it to 500 and expect more critical rows"
  // and failed — not because the value was stuck, but because every row of
  // `demoSheet()` has `totalFloat: 0`, so all 8 are critical at 0 and no
  // threshold above 0 can add a ninth. **The fixture already satisfied the
  // property**, which is this repo's most common way of writing a guard that
  // proves nothing. Downward is observable on this fixture; upward is not.
  reset();
  const atZero = criticalCount();
  assert.ok(atZero > 0, "the fixture must start with critical rows, or this guard proves nothing");
  const r = await conductor.dispatch("schedule.setCriticalThreshold", { days: -1 });
  assert.equal(r.ok, true);
  assert.equal(threshold(), -1);
  assert.ok(
    criticalCount() < atZero,
    `-1 left ${criticalCount()} rows critical, the same ${atZero} as at 0 — the value is not reaching the engine`,
  );
});

test("⚠⚠ a NEGATIVE threshold is accepted and is not clamped to zero", async () => {
  // §4.3: "negative float is permitted, displayed, and never clamped — negative
  // float is information, and hiding it is how programmes lie." A threshold of
  // -5 asks for "critical means already five days late", which is how a recovery
  // programme is run. A `Math.max(0, …)` anywhere in this chain refuses that
  // silently, and the refusal looks exactly like a value that was accepted.
  reset();
  const r = await conductor.dispatch("schedule.setCriticalThreshold", { days: -5 });
  assert.equal(r.ok, true);
  assert.equal(threshold(), -5, "a negative threshold was clamped away");
});

test("⚠ the comparison is `≤`, so the threshold's own value is still critical", async () => {
  // The boundary, which is where a `<` for a `≤` hides: every row of the
  // fixture has exactly 0 float, so at a threshold of 0 all of them are critical
  // and at -1 none is. That pair pins the operator as well as the direction —
  // a strict `<` would empty the set at 0 and the first assertion would fail.
  reset();
  await conductor.dispatch("schedule.setCriticalThreshold", { days: 0 });
  assert.ok(criticalCount() > 0, "rows with float exactly at the threshold must count as critical");
  await conductor.dispatch("schedule.setCriticalThreshold", { days: -1 });
  assert.equal(criticalCount(), 0, "a threshold below every row's float still reported critical rows");
});

test("⚠ a non-finite threshold is refused, because it would silently decriticalise everything", async () => {
  // `Total Float ≤ NaN` is false for every row, so the programme would quietly
  // report nothing critical at all — the most dangerous shape of wrong answer
  // this field can produce, and the one that looks most like a working schedule.
  reset();
  await conductor.dispatch("schedule.setCriticalThreshold", { days: 3 });
  const r = await conductor.dispatch("schedule.setCriticalThreshold", { days: Number.NaN });
  assert.equal(r.ok, false, "NaN was accepted");
  assert.equal(threshold(), 3, "a refused call still changed the threshold");
});

test("⚠⚠ the STORE refuses a non-finite threshold too, not only the action's schema", () => {
  // ⚠ Found by breaking the guard above and watching it NOT fail: `z.number()`
  // rejects NaN before the handler runs, so the action test passes whatever the
  // store does, and the store's own `Number.isFinite` branch was unreachable —
  // a guard that cannot fire. `setCriticalThreshold` is a public store method
  // and the conductor is not its only caller, so it is exercised directly here.
  reset();
  useSheetStore.getState().setCriticalThreshold(4);
  useSheetStore.getState().setCriticalThreshold(Number.NaN);
  assert.equal(threshold(), 4, "the store stored NaN — every row's `float ≤ NaN` is false, so nothing is critical");
  useSheetStore.getState().setCriticalThreshold(Number.POSITIVE_INFINITY);
  assert.equal(threshold(), 4, "the store stored Infinity");
});

test("⚠ the result says what the change DID, not just what was set", async () => {
  // Invariant 8's habit. "Set to 5" tells nobody anything; a threshold is only
  // meaningful against a programme, so the count is the answer that was wanted.
  reset();
  const r = await conductor.dispatch("schedule.setCriticalThreshold", { days: 7 });
  assert.equal(r.ok, true);
  const value = r.ok === true ? (r.result as { was: number; critical: number }) : null;
  assert.equal(value?.was, 0, "the previous value was not reported");
  assert.equal(typeof value?.critical, "number", "the resulting critical count was not reported");
});

test("⚠ it is on the MENU as well as in the registry — invariant 9 runs both ways", async () => {
  // The field's whole defect was being unreachable. Registering an action fixes
  // it for an agent; a person needs the menu item, and this repo has shipped
  // "an agent can and a person cannot" before (§2.2's min/max/pattern).
  const { MENUS } = await import("../ui/MenuBar");
  const found = JSON.stringify(MENUS).includes("schedule.setCriticalThreshold");
  assert.ok(found, "the threshold is registered but no menu item reaches it");
});
