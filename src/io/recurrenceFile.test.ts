/**
 * Recurring tasks in the file — `Sheet.recurrences`, in schema 9's list (`amsq.ts`).
 *
 * Both writers store everything outside rows and columns as sheet metadata verbatim, so the browser's
 * sqlite (here) and the desktop's (Rust, same table) carry the pattern without either side parsing it.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import initSqlJs from "sql.js";
import { AMSQ_SCHEMA_VERSION, AmsqError, deserialize, serialize } from "./amsq";
import { readAmsqSqlite, writeAmsqSqlite } from "./amsqSqlite";
import { createScheduleSheet } from "../model/factory";
import { planCreateRecurring, RecurrencePatternSchema } from "../model/recurrence";
import { scheduleSheet } from "../engine/bridge";
import type { Sheet } from "../model";

const SQL = await initSqlJs();

function withMeeting(): Sheet {
  const base = createScheduleSheet("Site");
  const sheet = { ...base, schedule: { ...base.schedule, projectStart: "2026-11-02" } };
  const made = planCreateRecurring(sheet, {
    name: "Site meeting",
    pattern: RecurrencePatternSchema.parse({ every: "week", weekdays: [1, 4], start: "2026-11-02", count: 4 }),
  });
  assert.ok(!("error" in made));
  return made.sheet;
}

const dates = (sheet: Sheet) => JSON.stringify([...scheduleSheet(sheet)!.tasks.entries()].map(([id, t]) => [id, t.start, t.finish]));

test("⛔ a recurring task survives a save and reopen — pattern, occurrence list and dates", () => {
  const sheet = withMeeting();
  const back = deserialize(serialize(sheet));
  assert.deepEqual(back.recurrences, sheet.recurrences);
  assert.equal(Object.values(back.recurrences)[0]!.occurrences.length, 4);
  assert.equal(dates(back), dates(sheet));
});

test("⛔ …and through the browser's sqlite file, which stores it as the desktop does", () => {
  const sheet = withMeeting();
  const bytes = writeAmsqSqlite(SQL, serialize(sheet));
  const back = deserialize(readAmsqSqlite(SQL, bytes));
  assert.deepEqual(back.recurrences, sheet.recurrences);
});

test("⛔ a file from before recurring tasks (no key) opens with nothing repeating", () => {
  const sheet = createScheduleSheet("Old");
  const doc = JSON.parse(serialize(sheet));
  delete doc.sheet.recurrences;
  doc.schemaVersion = 8;
  const back = deserialize(JSON.stringify(doc));
  assert.deepEqual(back.recurrences, {});
});

test("⛔ the file says 9, so 0.6.4 (which reads 8) refuses it with words, not a key error", () => {
  const doc = JSON.parse(serialize(withMeeting()));
  assert.equal(doc.schemaVersion, AMSQ_SCHEMA_VERSION);
  assert.ok(doc.schemaVersion > 8);
});

test("⚠ a pattern that does not parse refuses the file by name, not silently", () => {
  const doc = JSON.parse(serialize(withMeeting()));
  const id = Object.keys(doc.sheet.recurrences)[0]!;
  doc.sheet.recurrences[id].every = "fortnight";
  assert.throws(() => deserialize(JSON.stringify(doc)), AmsqError);
});
