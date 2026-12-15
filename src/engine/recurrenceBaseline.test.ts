/**
 * ⛔ Recurring tasks reach the engine as ORDINARY ROWS and nothing else — so a programme with nothing
 * repeating schedules exactly as it did before 0.6.5, byte for byte, and the pattern itself is never
 * an engine input. (The engine's own snapshot, `test/baselines/engine-schedule.json`, is unchanged by
 * this feature; `schedule/baseline.test.ts` holds it.)
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { calendarsFor, scheduleSheet, sheetToScheduleInput } from "./bridge";
import { demoSheet } from "../model/factory";
import { planCreateRecurring, RecurrencePatternSchema } from "../model/recurrence";
import type { Sheet } from "../model";

const input = (sheet: Sheet) => JSON.stringify(sheetToScheduleInput(sheet, calendarsFor(sheet)));
const result = (sheet: Sheet) => {
  const r = scheduleSheet(sheet)!;
  return JSON.stringify({ ...r, tasks: [...r.tasks.entries()] });
};

function withSeries(): Sheet {
  const made = planCreateRecurring(demoSheet(), {
    name: "Site meeting",
    pattern: RecurrencePatternSchema.parse({ every: "week", weekdays: [1], start: "2026-01-05", count: 4 }),
  });
  assert.ok(!("error" in made));
  return made.sheet;
}

test("⛔ nothing repeating: the engine input and every result are byte-identical to a sheet without the key", () => {
  const sheet = demoSheet();
  assert.deepEqual(sheet.recurrences, {});
  const without = { ...sheet } as Partial<Sheet>;
  delete without.recurrences;
  assert.equal(input(sheet), input(without as Sheet));
  assert.equal(result(sheet), result(without as Sheet));
});

test("⛔ the PATTERN is never an engine input — only the occurrence rows are", () => {
  const sheet = withSeries();
  assert.equal(input(sheet), input({ ...sheet, recurrences: {} }));
  assert.equal(result(sheet), result({ ...sheet, recurrences: {} }));
});

test("control: the occurrence rows DO reach the engine — the pins above are not blind", () => {
  const sheet = withSeries();
  assert.notEqual(input(sheet), input(demoSheet()));
  const ids = Object.values(sheet.recurrences)[0]!.occurrences;
  const r = scheduleSheet(sheet)!;
  assert.deepEqual(ids.map((id) => r.tasks.get(id)!.start), ["2026-01-05", "2026-01-12", "2026-01-19", "2026-01-26"]);
});
