/**
 * A recurring task's line on the Gantt — a mark per occurrence, where the schedule put it
 * (`recurringBar.ts`). The canvas draws no text an assertion can read, so the geometry is checked here.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { recurringMarks } from "./recurringBar";
import { buildTimescale, xOfDate } from "./timescale";
import { createScheduleSheet } from "../../model/factory";
import { planCreateRecurring, RecurrencePatternSchema } from "../../model/recurrence";
import { scheduleSheet } from "../../engine/bridge";
import type { Sheet } from "../../model";

function sheetWith(duration: string): { sheet: Sheet; summaryId: string; ids: string[] } {
  const base = createScheduleSheet();
  const made = planCreateRecurring(
    { ...base, schedule: { ...base.schedule, projectStart: "2026-11-02" } },
    { name: "Inspection", pattern: RecurrencePatternSchema.parse({ every: "week", weekdays: [2], start: "2026-11-02", count: 3, duration }) },
  );
  assert.ok(!("error" in made));
  return { sheet: made.sheet, summaryId: String(made.summaryId), ids: made.occurrences.map((o) => String(o.rowId)) };
}

const ts = buildTimescale("2026-11-01", "2026-12-31", 10, null, "monday");

test("⛔ one mark per occurrence, at its scheduled day and as wide as its duration", () => {
  const { sheet, summaryId, ids } = sheetWith("2d");
  const marks = recurringMarks(ts, sheet, scheduleSheet(sheet)!.tasks)!.get(summaryId)!;
  assert.deepEqual(marks.map((m) => m.rowId), ids);
  assert.deepEqual(
    marks.map((m) => m.x),
    ["2026-11-03", "2026-11-10", "2026-11-17"].map((d) => xOfDate(ts, d)),
  );
  // Two working days each — Tuesday and Wednesday.
  for (const m of marks) assert.equal(m.width, 2 * ts.pxPerDay);
  assert.ok(marks.every((m) => !m.milestone));
});

test("⛔ an occurrence moved later is drawn where the schedule put it", () => {
  const { sheet, summaryId, ids } = sheetWith("1d");
  const cd = sheet.columns.find((c) => c.system === "constraintDate")!.id;
  const moved: Sheet = { ...sheet, rows: sheet.rows.map((r) => (String(r.id) === ids[1] ? { ...r, cells: { ...r.cells, [cd]: "2026-11-12" } } : r)) };
  const marks = recurringMarks(ts, moved, scheduleSheet(moved)!.tasks)!.get(summaryId)!;
  assert.equal(marks[1]!.x, xOfDate(ts, "2026-11-12"));
});

test("⛔ the marks are in TIME order, not sheet order — an occurrence slipped past the next one", () => {
  const { sheet, summaryId, ids } = sheetWith("1d");
  const cd = sheet.columns.find((c) => c.system === "constraintDate")!.id;
  // The first inspection moved to after the second (the 10th) — still first on the sheet.
  const moved: Sheet = { ...sheet, rows: sheet.rows.map((r) => (String(r.id) === ids[0] ? { ...r, cells: { ...r.cells, [cd]: "2026-11-12" } } : r)) };
  const marks = recurringMarks(ts, moved, scheduleSheet(moved)!.tasks)!.get(summaryId)!;
  assert.deepEqual(marks.map((m) => m.rowId), [ids[1], ids[0], ids[2]]);
});

test("a milestone occurrence is a point, not a bar", () => {
  const { sheet, summaryId } = sheetWith("0d");
  const marks = recurringMarks(ts, sheet, scheduleSheet(sheet)!.tasks)!.get(summaryId)!;
  assert.ok(marks.every((m) => m.milestone && m.width === 0));
});

test("⛔ nothing repeating: no marks at all, so every other summary draws as before", () => {
  const { sheet } = sheetWith("1d");
  const plain = { ...sheet, recurrences: {} };
  assert.equal(recurringMarks(ts, plain, scheduleSheet(plain)!.tasks).size, 0);
});
