import { test } from "node:test";
import assert from "node:assert/strict";
import { createScheduleSheet } from "../../model/factory";
import { findSystemColumn, RowSchema, type Sheet } from "../../model";
import { encodeLink } from "../../model/predecessorCell";
import { scheduleSheet } from "../../engine/bridge";
import { calendarMonthGrid } from "./DateCellPicker";
import { isEditableScheduleDateCell, planGridScheduleDateEdit } from "./dateCellEdit";

function seededSheet(): Sheet {
  const s = createScheduleSheet("Date Edit Test");
  const nameCol = s.columns[0]!;
  const durCol = findSystemColumn(s.columns, "duration")!;
  const predCol = findSystemColumn(s.columns, "predecessors")!;
  const r1 = RowSchema.parse({
    id: "row_1",
    parentId: null,
    order: "a",
    cells: { [nameCol.id]: "Excavate", [durCol.id]: "3d" },
  });
  const r2 = RowSchema.parse({
    id: "row_2",
    parentId: null,
    order: "b",
    cells: {
      [nameCol.id]: "Follow-up",
      [durCol.id]: "2d",
      [predCol.id]: [encodeLink({ from: r1.id, type: "FS", lagDays: 0 })],
    },
  });
  return { ...s, schedule: { ...s.schedule, projectStart: "2026-01-05" }, rows: [r1, r2] };
}

test("calendarMonthGrid produces 42 cells honoring monday vs sunday weekStart", () => {
  // 2026-03-01 is a Sunday
  const mon = calendarMonthGrid(2026, 2, "monday");
  assert.equal(mon.weekdays[0], "Mo");
  assert.equal(mon.cells.length, 42);
  assert.equal(mon.cells[0]?.date, "2026-02-23");
  assert.equal(mon.cells[0]?.inMonth, false);
  assert.equal(mon.cells[6]?.date, "2026-03-01");
  assert.equal(mon.cells[6]?.inMonth, true);

  const sun = calendarMonthGrid(2026, 2, "sunday");
  assert.equal(sun.weekdays[0], "Su");
  assert.equal(sun.cells.length, 42);
  assert.equal(sun.cells[0]?.date, "2026-03-01");
  assert.equal(sun.cells[0]?.inMonth, true);
});

test("isEditableScheduleDateCell allows task Start and Finish but rejects summaries, hammocks, and floats", () => {
  const s = createScheduleSheet("Columns");
  const startCol = findSystemColumn(s.columns, "start")!;
  const finishCol = findSystemColumn(s.columns, "finish")!;
  const floatCol = findSystemColumn(s.columns, "totalFloat")!;

  assert.equal(isEditableScheduleDateCell(startCol, "task"), true);
  assert.equal(isEditableScheduleDateCell(finishCol, "task"), true);
  assert.equal(isEditableScheduleDateCell(startCol, "summary"), false);
  assert.equal(isEditableScheduleDateCell(finishCol, "hammock"), false);
  assert.equal(isEditableScheduleDateCell(floatCol, "task"), false);
});

test("planGridScheduleDateEdit moves auto Start via constraint, clears it, and respects predecessor logicEarliest", () => {
  let sheet = seededSheet();
  let derived = scheduleSheet(sheet)!;
  const r2 = sheet.rows[1]!;
  const constraintCol = findSystemColumn(sheet.columns, "constraint")!;
  const constraintDateCol = findSystemColumn(sheet.columns, "constraintDate")!;
  const nameOf = (id: string) => String(sheet.rows.find((r) => String(r.id) === id)?.cells[sheet.columns[0]!.id] ?? "");

  // Push follow-up later via Start edit -> sets startNoEarlierThan constraint
  const laterPlan = planGridScheduleDateEdit({
    sheet,
    derived,
    rowId: r2.id,
    field: "start",
    targetDate: "2026-01-12",
    nameOf,
  });
  assert.deepEqual(
    laterPlan.writes,
    [
      { rowId: r2.id, columnId: constraintCol.id, value: "startNoEarlierThan" },
      { rowId: r2.id, columnId: constraintDateCol.id, value: "2026-01-12" },
    ],
  );
  assert.equal(laterPlan.tone, "info");

  // Apply constraint, then try pulling earlier than predecessor allows (2026-01-05)
  for (const w of laterPlan.writes) r2.cells[w.columnId as keyof typeof r2.cells] = w.value as never;
  derived = scheduleSheet(sheet)!;
  const clampedPlan = planGridScheduleDateEdit({
    sheet,
    derived,
    rowId: r2.id,
    field: "start",
    targetDate: "2026-01-05",
    nameOf,
  });
  assert.equal(clampedPlan.tone, "refusal");
  assert.equal(clampedPlan.writes[1]?.value, "2026-01-08");

  // Clear constraint by passing null targetDate
  const clearPlan = planGridScheduleDateEdit({
    sheet,
    derived,
    rowId: r2.id,
    field: "start",
    targetDate: null,
    nameOf,
  });
  assert.deepEqual(clearPlan.writes, [
    { rowId: r2.id, columnId: constraintCol.id, value: "" },
    { rowId: r2.id, columnId: constraintDateCol.id, value: "" },
  ]);
});

test("planGridScheduleDateEdit updates working-day and elapsed duration on Finish edit, and refuses Finish before Start", () => {
  const sheet = seededSheet();
  const r1 = sheet.rows[0]!;
  const durCol = findSystemColumn(sheet.columns, "duration")!;
  const nameOf = (id: string) => String(sheet.rows.find((r) => String(r.id) === id)?.cells[sheet.columns[0]!.id] ?? "");
  let derived = scheduleSheet(sheet)!;

  // Mon 2026-01-05 through Mon 2026-01-12 spans 6 working days (Mon..Fri = 5, Mon = 6)
  const workPlan = planGridScheduleDateEdit({
    sheet,
    derived,
    rowId: r1.id,
    field: "finish",
    targetDate: "2026-01-12",
    nameOf,
  });
  assert.deepEqual(workPlan.writes, [{ rowId: r1.id, columnId: durCol.id, value: "6d" }]);

  // Refuses Finish before Start
  const beforeStart = planGridScheduleDateEdit({
    sheet,
    derived,
    rowId: r1.id,
    field: "finish",
    targetDate: "2026-01-02",
    nameOf,
  });
  assert.equal(beforeStart.writes.length, 0);
  assert.match(beforeStart.error ?? "", /before Start/i);

  // Elapsed task counts calendar days inclusive
  r1.cells[durCol.id] = "2ed";
  derived = scheduleSheet(sheet)!;
  const elapsedPlan = planGridScheduleDateEdit({
    sheet,
    derived,
    rowId: r1.id,
    field: "finish",
    targetDate: "2026-01-09",
    nameOf,
  });
  assert.deepEqual(elapsedPlan.writes, [{ rowId: r1.id, columnId: durCol.id, value: "5ed" }]);
});

test("planGridScheduleDateEdit shifts actualFinish on completed rows", () => {
  const sheet = seededSheet();
  const r1 = sheet.rows[0]!;
  const actualStartCol = findSystemColumn(sheet.columns, "actualStart")!;
  const actualFinishCol = findSystemColumn(sheet.columns, "actualFinish")!;
  r1.cells[actualStartCol.id] = "2026-01-05";
  r1.cells[actualFinishCol.id] = "2026-01-07";
  const derived = scheduleSheet(sheet)!;
  const nameOf = (id: string) => String(sheet.rows.find((r) => String(r.id) === id)?.cells[sheet.columns[0]!.id] ?? "");

  const plan = planGridScheduleDateEdit({
    sheet,
    derived,
    rowId: r1.id,
    field: "finish",
    targetDate: "2026-01-09",
    nameOf,
    today: "2026-01-20",
  });
  assert.deepEqual(plan.writes, [{ rowId: r1.id, columnId: actualFinishCol.id, value: "2026-01-09" }]);
});
