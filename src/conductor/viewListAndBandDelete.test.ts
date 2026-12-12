/**
 * §6.8's `view.list` and §6.2's `view.deletePeriodBand` — four rows sweep
 * twenty-three left alive, all four of them in the ANSWER rather than the act.
 *
 * ⚠⚠ **THREE OF THE FOUR ARE REPORTING FLAGS, AND A FLAG IS ONLY TESTED BY A
 * FIXTURE THAT MAKES IT FALSE SOMEWHERE.** `isDefault`, `sorted` and the
 * `is`/`are` in the refusal are each computed per item, so a fixture where every
 * item answers the same way cannot see the computation at all — the mutant simply
 * returns the other constant and every assertion still passes.
 *
 * | row | fixture that makes it visible |
 * |---|---|
 * | `isDefault: v.id === sheet.defaultViewId` | TWO saved views, exactly ONE of them the default |
 * | `sorted: v.sort.length > 0` | one view WITH a sort and one WITHOUT — the boundary is at zero |
 * | `bands.length === 1 ? "is" : "are"` | the refusal read at ONE band and again at TWO |
 * | `index >= bands.length` | the index EQUAL to the count, and nothing else |
 *
 * ⛔⛔ **`sorted` IS A BOUNDARY AT ZERO AND `>= 0` IS ALWAYS TRUE.** Inverted, every
 * view in the list reports `sorted: true` — including one that has never been
 * sorted. A fixture of only-sorted views agrees with the mutant on every row.
 *
 * ⛔ **`index >= bands.length` differs from `index > bands.length` on ONE input**:
 * the index equal to the count — the first index past the end, which is exactly
 * what a caller iterating `view.listPeriodBands` off by one would send. Under the
 * mutant that index is accepted, `bands[index]` is `undefined`, and the handler
 * reads `.label` off it.
 *
 * ⚠ The `is`/`are` row is grammar, and it is worth a test for the reason invariant
 * 8 gives about refusals: the sentence is the whole product of a refused call. It
 * is asserted in BOTH directions because the mutant swaps them — a fixture with
 * only one band would let `!== 1` look right half the time.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

type ViewRow = { id: string; name: string; isDefault: boolean; sorted: boolean };
type List = { defaultViewId: string | null; views: ViewRow[] };

const ok = <T,>(r: { ok: boolean; result?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r.result as { error?: unknown })?.error)}`);
  return r.result as T;
};
const errOf = (r: { ok: boolean; result?: unknown }) =>
  String((r.result as { error?: string } | undefined)?.error ?? "");

const reset = () => useSheetStore.getState().setSheet(demoSheet());

// ── view.list — `isDefault` and `sorted` ─────────────────────────────────────

/**
 * Two saved views: one SORTED and made the default, one UNSORTED and not.
 *
 * ⚠ Both distinctions are carried by the same pair on purpose — each view is the
 * other's counter-example, so neither flag can be right by accident.
 */
const twoViews = () => {
  reset();
  const st = useSheetStore.getState();
  st.setSort([{ columnId: st.sheet.columns[0].id, dir: "asc" }]);
  const sortedId = st.saveView("Sorted and default");
  useSheetStore.getState().setSort([]);
  const plainId = useSheetStore.getState().saveView("Plain");
  useSheetStore.getState().setDefaultView(sortedId);
  return { sortedId, plainId };
};

test("⚠ the fixture holds two views that DISAGREE on both flags", async () => {
  const { sortedId, plainId } = twoViews();
  const l = ok<List>(await conductor.dispatch("view.list", {}));
  assert.equal(l.views.length, 2, "two views, or neither flag has a counter-example");
  assert.equal(l.defaultViewId, sortedId);
  assert.notEqual(sortedId, plainId);
});

test("⚠⚠ exactly ONE view is the default, and it is the one that was set", async () => {
  const { sortedId } = twoViews();
  const l = ok<List>(await conductor.dispatch("view.list", {}));
  const flagged = l.views.filter((v) => v.isDefault);
  assert.equal(flagged.length, 1, "the default flag is on the wrong number of views");
  assert.equal(flagged[0].id, sortedId, "the default flag is on the wrong view");
  assert.equal(l.views.find((v) => v.id !== sortedId)!.isDefault, false);
});

test("⚠⚠ `sorted` is FALSE for a view with no sort — the boundary `>= 0` erases", async () => {
  const { sortedId, plainId } = twoViews();
  const l = ok<List>(await conductor.dispatch("view.list", {}));
  assert.equal(l.views.find((v) => v.id === plainId)!.sorted, false, "an unsorted view reports as sorted");
  assert.equal(l.views.find((v) => v.id === sortedId)!.sorted, true, "a sorted view reports as unsorted");
});

// ── view.deletePeriodBand — the index guard and its sentence ─────────────────

const withBands = async (n: number) => {
  reset();
  for (let i = 0; i < n; i++) {
    await conductor.dispatch("view.addPeriodBand", {
      from: `2026-0${i + 1}-01`,
      to: `2026-0${i + 1}-28`,
      label: `Band ${i + 1}`,
    });
  }
};
const bandCount = () => useSheetStore.getState().sheet.periodBands.length;

test("⚠⚠ the index EQUAL to the count is refused — the one input `>=` and `>` differ on", async () => {
  await withBands(2);
  const r = await conductor.dispatch("view.deletePeriodBand", { index: 2 });
  assert.match(errOf(r), /No band at index 2/, "the first index past the end was accepted");
  assert.equal(bandCount(), 2, "a refused delete must not remove anything");
});

test("⚠ the last valid index still deletes — the guard rejects one shape only", async () => {
  await withBands(2);
  const r = ok<{ removed: string }>(await conductor.dispatch("view.deletePeriodBand", { index: 1 }));
  assert.equal(r.removed, "Band 2");
  assert.equal(bandCount(), 1);
});

test("⚠⚠ the refusal says `there is 1` with one band", async () => {
  await withBands(1);
  const r = await conductor.dispatch("view.deletePeriodBand", { index: 1 });
  assert.match(errOf(r), /there is 1\./, `singular grammar wrong: ${errOf(r)}`);
});

test("⚠⚠ and `there are 2` with two — the mutant swaps them, so both are asserted", async () => {
  await withBands(2);
  const r = await conductor.dispatch("view.deletePeriodBand", { index: 5 });
  assert.match(errOf(r), /there are 2\./, `plural grammar wrong: ${errOf(r)}`);
});

test("⛔ KNOWN NEGATIVE: with no bands at all it still refuses, in the plural", async () => {
  reset();
  const r = await conductor.dispatch("view.deletePeriodBand", { index: 0 });
  assert.match(errOf(r), /No band at index 0/);
  assert.match(errOf(r), /there are 0\./, "zero takes the plural");
});
