/**
 * §6.2's `view.timescale` — the TIER PAIR, and the guard over its two identities.
 *
 * ⚠⚠ **Six mutants survived here, and they are one guard read three ways.** The
 * action decides between three outcomes from two independently optional params:
 * neither given is AUTO, one given is a REFUSAL, both given is a pair — and then
 * the pair itself must be coarse-over-fine. The sweep of `conductor/actions.ts`
 * left every branch of that alive.
 *
 * ⚠⚠ **A guard over N identities needs a fixture PER TERM** — one matching that
 * term and missing the others. `{}` alone cannot see a term inverted inside the
 * `&&`, and `{ upper, lower }` alone cannot see one inverted inside the `||`.
 * So there are six dispatches below and not two.
 *
 * ⛔⛔ **AND THE EQUAL CASE IS THE ONE NOBODY WRITES.** `TIER_UNITS.indexOf(upper)
 * <= TIER_UNITS.indexOf(lower)` refuses a pair that is not strictly
 * coarse-over-fine. Every obvious test approaches that boundary from one side or
 * the other — `month / day` passes, `day / month` fails — and **neither lands on
 * it**. Weaken the `<=` to `<` and `day / day` becomes a legal timescale: a
 * header reading `day / day`, which §6.2 calls nonsense, with both bands
 * rendering the same thing.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { TIER_UNITS } from "../model/view";
import { demoSheet } from "../model/factory";

const reset = () => {
  useSheetStore.getState().setSheet(demoSheet());
  useSheetStore.getState().setTimescale(null);
};

const timescale = () => useSheetStore.getState().view.timescale;

/** The dispatched result, or "" — read before `assert.equal` narrows the union. */
const res = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r as { error?: unknown }).error)}`);
  return r.result as T;
};
const errOf = (r: { ok: boolean; result?: unknown }) =>
  String((r.result as { error?: string } | undefined)?.error ?? "");

test("⚠ the tiers run FINE to COARSE, which is the whole basis of the comparison", () => {
  // Control on the fixture's own assumption. If this array is ever reordered,
  // every "coarser than" assertion below silently reverses its meaning.
  assert.deepEqual([...TIER_UNITS], ["hour", "day", "week", "month", "quarter", "year"]);
  assert.ok(TIER_UNITS.indexOf("month") > TIER_UNITS.indexOf("day"), "month must outrank day");
});

test("⚠⚠ NEITHER tier given is AUTO — the default, and the first term of the guard", async () => {
  reset();
  await conductor.dispatch("view.timescale", { upper: "month", lower: "day" });
  assert.notEqual(timescale(), null, "control: the fixture must start with a pair set, or auto proves nothing");

  const r = res<{ timescale: string }>(await conductor.dispatch("view.timescale", {}));
  assert.equal(r.timescale, "auto");
  assert.equal(timescale(), null, "auto did not clear the fixed pair");
});

test("⚠⚠ ONE tier alone is REFUSED — once per side, because one term can be inverted alone", async () => {
  // ⚠ Both sides, deliberately. Inverting either term of `upper === undefined ||
  // lower === undefined` leaves the OTHER side still refusing, so a test that
  // only ever passed `upper` would read as covering a rule it half-touched.
  reset();
  const onlyUpper = await conductor.dispatch("view.timescale", { upper: "month" });
  assert.match(errOf(onlyUpper), /BOTH/i, "an upper with no lower was accepted");
  assert.equal(timescale(), null, "a refused pair was still written");

  const onlyLower = await conductor.dispatch("view.timescale", { lower: "day" });
  assert.match(errOf(onlyLower), /BOTH/i, "a lower with no upper was accepted");
  assert.equal(timescale(), null, "a refused pair was still written");
});

test("⚠⚠ BOTH tiers, coarse over fine, is the one case that LANDS", async () => {
  // The known positive. Without it, a guard that refused everything would pass
  // every refusal test above and nothing would say the action works at all.
  reset();
  const r = res<{ timescale: unknown }>(
    await conductor.dispatch("view.timescale", { upper: "month", lower: "day" }),
  );
  assert.deepEqual(r.timescale, { upper: "month", lower: "day" });
  assert.deepEqual(timescale(), { upper: "month", lower: "day" });
});

test("⛔⛔ an EQUAL pair is refused — the boundary every other test steps over", async () => {
  // ⚠⚠ `day / day` is the only input that separates `<=` from `<`. `month / day`
  // passes under both and `day / month` fails under both, so a suite that tests
  // only those two says nothing about the comparison it thinks it is testing.
  // §6.2: a header reading `day / day` is nonsense.
  reset();
  const r = await conductor.dispatch("view.timescale", { upper: "day", lower: "day" });
  assert.match(errOf(r), /coarser/i, "`day / day` was accepted as a timescale");
  assert.equal(timescale(), null, "an equal pair was written anyway");
});

test("⚠ an INVERTED pair is refused rather than silently swapped", async () => {
  // §6.2's stated reason: an agent that asked for `day / month` has a bug, and
  // quietly reversing it hides the bug rather than the nonsense.
  reset();
  const r = await conductor.dispatch("view.timescale", { upper: "day", lower: "month" });
  assert.match(errOf(r), /coarser/i, "an inverted pair was accepted");
  assert.equal(timescale(), null, "an inverted pair was written anyway");
});
