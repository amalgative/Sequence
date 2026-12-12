/**
 * §3.2's sideways fill — WHICH column decides what kind of series this is.
 *
 * ⚠⚠ **`fillSeriesAcross` passes `colById.get(sourceColumnIds[length - 1])` into
 * `fillValues`, and that argument does exactly one thing**: `detectSeries` uses
 * it to refuse a series on a **checkbox or dropdown** column — *"`true, false` is
 * not a step of −1, and 'In progress' following 'Not started' is a guess about
 * workflow that this module has no business making."*
 *
 * ⛔ Read as `sourceColumnIds[length]` the lookup is `undefined`, the column is
 * gone, and that refusal never happens: a dropdown reading `Zone 1, Zone 2` is
 * treated as a text series and continued into `Zone 3, Zone 4` — **values that
 * are not in the dropdown's own option list.** Every existing sideways-fill
 * fixture uses text and number columns, where the argument changes nothing at
 * all, so the whole parameter was unmeasured.
 *
 * ⚠ The TARGETS are text columns deliberately. A dropdown target would refuse
 * `Zone 3` at `coerce` and leave the cell alone, so the mutant's wrong value
 * would be swallowed by a second guard and the test would pass for the wrong
 * reason.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import { createColumn, createScheduleSheet, createRow } from "../model/factory";
import type { ColumnId, RowId } from "../model";

const s = () => useSheetStore.getState();

function seeded(sourceType: "dropdown" | "text"): { row: RowId; src: ColumnId[]; tgt: ColumnId[] } {
  const base = createScheduleSheet("Programme");
  const opts = { options: { values: ["Zone 1", "Zone 2", "Zone 3", "Zone 4"] } };
  const s1 = createColumn("Zone A", sourceType, sourceType === "dropdown" ? opts : {});
  const s2 = createColumn("Zone B", sourceType, sourceType === "dropdown" ? opts : {});
  const t1 = createColumn("Out 1", "text");
  const t2 = createColumn("Out 2", "text");
  const row = createRow({ [s1.id]: "Zone 1", [s2.id]: "Zone 2" }, null, "n");
  useSheetStore.getState().setSheet({
    ...base,
    columns: [...base.columns, s1, s2, t1, t2],
    rows: [row],
  });
  return { row: row.id, src: [s1.id, s2.id], tgt: [t1.id, t2.id] };
}

const out = (row: RowId, tgt: ColumnId[]) => {
  const r = s().sheet.rows.find((x) => x.id === row)!;
  return tgt.map((c) => r.cells[c] ?? null);
};

test("⚠⚠ a DROPDOWN source repeats — it is never continued into options it does not have", () => {
  const { row, src, tgt } = seeded("dropdown");
  s().fillSeriesAcross([row], src, tgt, false);
  assert.deepEqual(
    out(row, tgt),
    ["Zone 1", "Zone 2"],
    "a dropdown source was extrapolated into values outside its own option list",
  );
});

test("⚠ the control — the same values in a TEXT source DO continue as a series", () => {
  /**
   * Without this, the assertion above would pass against a fill that never
   * produces a series at all. The two fixtures differ only in the source
   * column's TYPE, which is the whole of what the argument under test carries.
   */
  const { row, src, tgt } = seeded("text");
  s().fillSeriesAcross([row], src, tgt, false);
  assert.deepEqual(out(row, tgt), ["Zone 3", "Zone 4"], "a text source did not continue as a series");
});
