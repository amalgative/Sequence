/**
 * A working-day date series follows the SHEET's own calendar — `spec.md` §3.2's fill.
 *
 * ⚠⚠ Found in 0.6.5: the fill's working-day test compiled the built-in Monday-to-Friday whatever the
 * sheet said, from when a sheet could hold no calendar. On a four-day week, dragging Mon 2, Tue 3
 * November down wrote Friday the 6th — a day the programme does not work — and walked straight
 * through a shutdown the schedule itself steps over.
 *
 * ⚠ Through `planFillSeries`, the one function both the drag preview and the commit call, and
 * through the store's `fillSeriesAcross` for the sideways fill, which reads the same predicate.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { planFillSeries, useSheetStore } from "./sheetStore";
import { createColumn, createRow, createScheduleSheet } from "../model/factory";
import { orderBetween } from "../model/order";
import type { ProjectCalendar } from "../model/scheduleSettings";
import type { ColumnId, RowId, Sheet } from "../model";

const FOUR_DAY_WITH_SHUTDOWN: ProjectCalendar = {
  id: "cal_four",
  name: "Four-day week",
  workdays: ["monday", "tuesday", "wednesday", "thursday"],
  hoursPerDay: 10,
  exceptions: [{ date: "2026-11-10", working: false }],
};

/** A Visit date column holding Mon 2, Tue 3 November 2026 down two rows, and four empty rows below. */
function seeded(projectCalendar: ProjectCalendar | null): { sheet: Sheet; visit: ColumnId; rows: RowId[] } {
  const base = createScheduleSheet("Fill");
  const visit = createColumn("Visit", "date");
  let order: string | null = null;
  const values = ["2026-11-02", "2026-11-03", null, null, null, null];
  const rows = values.map((v) => createRow(v ? { [visit.id]: v } : {}, null, (order = orderBetween(order, null))));
  return {
    sheet: { ...base, columns: [...base.columns, visit], rows, schedule: { ...base.schedule, projectCalendar } },
    visit: visit.id,
    rows: rows.map((r) => r.id),
  };
}

const down = (projectCalendar: ProjectCalendar | null) => {
  const { sheet, visit, rows } = seeded(projectCalendar);
  return planFillSeries(sheet, [visit], rows.slice(0, 2), rows.slice(2), false).get(visit);
};

test("control: on the built-in week the series runs Wed, Thu, Fri, Mon", () => {
  assert.deepEqual(down(null), ["2026-11-04", "2026-11-05", "2026-11-06", "2026-11-09"]);
});

test("⛔ on the project's four-day week the series skips Friday — and the shutdown on Tuesday the 10th", () => {
  assert.deepEqual(down(FOUR_DAY_WITH_SHUTDOWN), ["2026-11-04", "2026-11-05", "2026-11-09", "2026-11-11"]);
});

test("control: calendar days still mean calendar days — the project calendar changes only the working-day series", () => {
  const { sheet, visit, rows } = seeded(FOUR_DAY_WITH_SHUTDOWN);
  assert.deepEqual(
    planFillSeries(sheet, [visit], rows.slice(0, 2), rows.slice(2), true).get(visit),
    ["2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07"],
  );
});

test("⛔ the sideways fill reads the same calendar", () => {
  const base = createScheduleSheet("Across");
  const cols = ["A", "B", "C", "D"].map((n) => createColumn(n, "date"));
  const row = createRow({ [cols[0]!.id]: "2026-11-04", [cols[1]!.id]: "2026-11-05" }, null, orderBetween(null, null));
  useSheetStore.getState().setSheet({
    ...base,
    columns: [...base.columns, ...cols],
    rows: [row],
    schedule: { ...base.schedule, projectCalendar: FOUR_DAY_WITH_SHUTDOWN },
  });
  useSheetStore.getState().fillSeriesAcross([row.id], [cols[0]!.id, cols[1]!.id], [cols[2]!.id, cols[3]!.id], false);
  const cells = useSheetStore.getState().sheet.rows.find((r) => r.id === row.id)!.cells;
  // Thursday 5th, then Monday 9th — not Friday — then Wednesday 11th over the shutdown on the 10th.
  assert.deepEqual([cells[cols[2]!.id], cells[cols[3]!.id]], ["2026-11-09", "2026-11-11"]);
});
