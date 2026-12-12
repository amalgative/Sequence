/**
 * §3.7's `schedule.rowDetail` — the selected-row lookup and the 1-based row
 * number it reports. Sweep twenty-three left all three alive.
 *
 * ⚠⚠ **THE SELECTION MUST NOT BE THE FIRST ROW, AND THAT IS THE WHOLE FIXTURE.**
 * All three mutants collapse onto row 1:
 *
 * | mutant | what it does | answer on row 1 | answer on row 3 |
 * |---|---|---|---|
 * | `r.id !== selection.rowId` in the `find` | details the WRONG row — the first one that is not selected | row 1's detail | row 1's detail |
 * | `findIndex(...) + 2` | off-by-one on the number | 2 | 4 |
 * | `findIndex(r => r.id !== row.id) + 1` | the index of the first OTHER row | 2 | 1 |
 *
 * ⛔ **Selecting row 1 makes two of the three invisible.** With `rows[0]`
 * selected, the inverted `find` returns `rows[1]` — a wrong row, but the
 * assertion most people write is on the row NUMBER, and `findIndex` of the
 * returned row is still computed from the returned row, so it stays
 * self-consistent. **The fixture selects `rows[2]` so the correct answer is 3
 * and every mutant produces something else** — 1, 4 and 1 respectively.
 *
 * ⚠ And the row NAME is asserted separately from the row NUMBER, because they
 * fail to different mutants: the number catches the two arithmetic/index rows,
 * and only the name catches the lookup detailing a different row's fields.
 *
 * ⚠ `demoSheet()` has 8 rows with distinct names, which is what makes "the wrong
 * row" a visible answer rather than a coincidence.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

type Detail = { row: number; fields: { name: string; value: string | null }[]; error?: string };

const ok = <T,>(r: { ok: boolean; result?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r.result as { error?: unknown })?.error)}`);
  return r.result as T;
};
const errOf = (r: { ok: boolean; result?: unknown }) =>
  String((r.result as { error?: string } | undefined)?.error ?? "");

/** ⚠ The THIRD row, never the first — see the header. */
const SELECTED = 2;

const reset = () => {
  useSheetStore.getState().setSheet(demoSheet());
  const st = useSheetStore.getState();
  st.select(st.sheet.rows[SELECTED].id, st.sheet.columns[0].id);
};
const nameOf = (i: number) => {
  const st = useSheetStore.getState();
  return String(st.sheet.rows[i].cells[st.sheet.columns[0].id] ?? "");
};

test("⚠ the fixture selects the THIRD row and every row name is distinct", () => {
  reset();
  const st = useSheetStore.getState();
  assert.ok(st.sheet.rows.length >= 4, "the fixture needs enough rows for row 3 to be unremarkable");
  assert.equal(st.selection.rowId, st.sheet.rows[SELECTED].id);
  const names = st.sheet.rows.map((_, i) => nameOf(i));
  assert.equal(new Set(names).size, names.length, "duplicate row names would hide a wrong lookup");
});

test("⚠⚠ the row NUMBER is the 1-based index of the SELECTED row", async () => {
  reset();
  const d = ok<Detail>(await conductor.dispatch("schedule.rowDetail", {}));
  assert.equal(d.row, SELECTED + 1, "the reported row number is not the selected row's position");
});

test("⚠⚠ and the FIELDS are the selected row's — the half the number cannot catch", async () => {
  reset();
  const d = ok<Detail>(await conductor.dispatch("schedule.rowDetail", {}));
  const taskName = d.fields.find((f) => f.name === "Task name");
  assert.ok(taskName, "the detail carries no Task name field");
  assert.equal(
    taskName.value,
    nameOf(SELECTED),
    "the panel is showing a different row than the one selected",
  );
  assert.notEqual(taskName.value, nameOf(0), "it fell through to the first row");
});

test("⚠ selecting a DIFFERENT row moves both answers together", async () => {
  reset();
  const st = useSheetStore.getState();
  st.select(st.sheet.rows[1].id, st.sheet.columns[0].id);
  const d = ok<Detail>(await conductor.dispatch("schedule.rowDetail", {}));
  assert.equal(d.row, 2);
  assert.equal(d.fields.find((f) => f.name === "Task name")?.value, nameOf(1));
});

test("⛔ KNOWN NEGATIVE: with nothing selected it refuses in a sentence", async () => {
  useSheetStore.getState().setSheet(demoSheet());
  useSheetStore.getState().select(null, null);
  const r = await conductor.dispatch("schedule.rowDetail", {});
  assert.match(errOf(r), /Select a row first/);
});
