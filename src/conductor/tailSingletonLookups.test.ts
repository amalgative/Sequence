/**
 * Four singleton rows from the tail of `conductor/actions.ts`, each a lookup or a
 * ternary that decides WHAT THE ANSWER SAYS rather than what the action does.
 *
 * | action | row | inverted, the answer says |
 * |---|---|---|
 * | `view.splitRatio` | `ratio === undefined ? "default" : ratio` | `"default"` for a ratio you gave, `undefined` for one you did not |
 * | `schedule.setPrimaryBaseline` | the ID half of the id-or-name twin | a DIFFERENT baseline is made primary |
 * | `history.restoreRow` | `rows.find((r) => r.id === rowId)` | a row that does not exist is accepted, and another row's cells are the base |
 * | `column.setValues` | the re-read AFTER the write | the list belonging to a DIFFERENT column |
 *
 * ⚠⚠ **THREE OF THE FOUR NEED TWO OF SOMETHING**, and with one they are invisible:
 * an inverted `find` over a single-element list returns `undefined`, which the
 * guard beside it turns into an ordinary refusal — **so the mutant looks like a
 * bug report rather than like the wrong object being used.** The sheet here
 * carries two baselines and many columns for exactly that reason.
 *
 * ⛔⛔ **`column.setValues`'s ROW IS THE RE-READ, NOT THE WRITE.** `setColumnValues`
 * has already run correctly by the time the mutated line executes; only the
 * ANSWER is wrong. So the store is the wrong place to assert — the list must be
 * read out of what the action RETURNS, or the row cannot be seen at all. **A test
 * that checks the store and calls it coverage is the trap here.**
 *
 * ⚠ `view.splitRatio`'s ternary is asserted in BOTH directions, because inverting
 * it swaps them: a named ratio comes back as `"default"`, and an omitted one comes
 * back as `undefined` rather than the word. §6.2 distinguishes "parked at the
 * default value" from "back to the default", so the word is the answer.
 *
 * ⚠ `takeBaseline` is given a fixed `takenAt` — the model never reads a clock, and
 * a test that passed `new Date()` would be asserting against today.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

const ok = <T,>(r: { ok: boolean; result?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r.result as { error?: unknown })?.error)}`);
  return r.result as T;
};
const errOf = (r: { ok: boolean; result?: unknown }) =>
  String((r.result as { error?: string } | undefined)?.error ?? "");

const sheet = () => useSheetStore.getState().sheet;
const reset = () => useSheetStore.getState().setSheet(demoSheet());

// ── view.splitRatio — the ternary, both ways ────────────────────────────────

test("⚠⚠ a NAMED ratio comes back as the number, not as the word `default`", async () => {
  reset();
  const r = ok<{ splitRatio: unknown }>(await conductor.dispatch("view.splitRatio", { ratio: 0.3 }));
  assert.equal(r.splitRatio, 0.3, "a ratio that was given was reported as the default");
});

test("⚠⚠ and an OMITTED ratio comes back as the word, not as undefined", async () => {
  reset();
  const r = ok<{ splitRatio: unknown }>(await conductor.dispatch("view.splitRatio", {}));
  assert.equal(r.splitRatio, "default", "omitting the ratio reported something other than `default`");
});

test("⚠ the extremes are reported as themselves — §6.2's one-pane layouts", async () => {
  reset();
  assert.equal(ok<{ splitRatio: unknown }>(await conductor.dispatch("view.splitRatio", { ratio: 0 })).splitRatio, 0);
  assert.equal(ok<{ splitRatio: unknown }>(await conductor.dispatch("view.splitRatio", { ratio: 1 })).splitRatio, 1);
});

// ── schedule.setPrimaryBaseline — the ID half of the twin ───────────────────

const twoBaselines = () => {
  reset();
  const st = useSheetStore.getState();
  st.takeBaseline("Rev A", "2026-01-05T00:00:00Z");
  useSheetStore.getState().takeBaseline("Rev B", "2026-02-05T00:00:00Z");
  const bs = sheet().baselines;
  assert.equal(bs.length, 2, "two baselines, or an inverted find cannot land on the wrong one");
  assert.notEqual(bs[0].id, bs[1].id);
  assert.notEqual(bs[0].name, bs[1].name);
  return bs;
};

test("⚠⚠ setting a baseline BY ID makes THAT baseline primary", async () => {
  const bs = twoBaselines();
  const r = ok<{ primaryBaseline: string; id: string }>(
    await conductor.dispatch("schedule.setPrimaryBaseline", { baseline: bs[1].id }),
  );
  assert.equal(r.id, bs[1].id, "a different baseline was made primary");
  assert.equal(r.primaryBaseline, "Rev B");
});

test("⚠ and the other one by id is symmetric — neither is right by position", async () => {
  const bs = twoBaselines();
  const r = ok<{ id: string }>(
    await conductor.dispatch("schedule.setPrimaryBaseline", { baseline: bs[0].id }),
  );
  assert.equal(r.id, bs[0].id);
});

test("⚠ setting BY NAME still works — the `??` half the id mutant short-circuits past", async () => {
  twoBaselines();
  const r = ok<{ primaryBaseline: string }>(
    await conductor.dispatch("schedule.setPrimaryBaseline", { baseline: "Rev B" }),
  );
  assert.equal(r.primaryBaseline, "Rev B");
});

test("⛔ KNOWN NEGATIVE: a baseline matching nothing is refused", async () => {
  twoBaselines();
  const r = await conductor.dispatch("schedule.setPrimaryBaseline", { baseline: "Rev Z" });
  assert.match(errOf(r), /No baseline/);
});

// ── history.restoreRow — the row lookup guard ───────────────────────────────

test("⚠⚠ restoring a row id that is NOT on the sheet is refused", async () => {
  reset();
  const r = await conductor.dispatch("history.restoreRow", {
    rowId: "row_that_does_not_exist",
    at: 1_760_000_000_000,
  });
  assert.match(
    errOf(r),
    /No row .* on this sheet/,
    "a row that is not on the sheet was accepted, and another row's cells used as the base",
  );
});

test("⚠ a real row id gets past the lookup and is judged on its history instead", async () => {
  reset();
  const real = String(sheet().rows[2].id);
  const r = await conductor.dispatch("history.restoreRow", { rowId: real, at: 1_760_000_000_000 });
  assert.doesNotMatch(errOf(r), /No row/, "a row that IS on the sheet was reported missing");
});

// ── column.setValues — the re-read AFTER the write ──────────────────────────

test("⚠⚠ the ANSWER carries the list just set, not another column's", async () => {
  reset();
  const dropdown = sheet().columns.find((c) => c.type === "dropdown")!;
  const others = sheet().columns.filter((c) => c.id !== dropdown.id);
  assert.ok(others.length > 1, "the sheet needs other columns for a wrong re-read to land somewhere");

  const values = ["Alpha", "Bravo", "Charlie"];
  const r = ok<{ columnId: string; stored: string[] | null }>(
    await conductor.dispatch("column.setValues", { columnId: String(dropdown.id), values }),
  );
  // ⚠ Read from the ANSWER. The store was written correctly before the mutated
  // line ran, so asserting the store cannot see this row at all.
  assert.deepEqual(r.stored, values, "the answer reported a different column's list");
});

test("⛔ KNOWN NEGATIVE: a non-dropdown column is refused before the re-read", async () => {
  reset();
  const text = sheet().columns.find((c) => c.type === "text")!;
  const r = await conductor.dispatch("column.setValues", {
    columnId: String(text.id),
    values: ["x"],
  });
  assert.match(errOf(r), /only a dropdown offers a list of values/);
});
