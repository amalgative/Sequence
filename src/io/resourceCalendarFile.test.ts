/**
 * Resource calendars in the file — schema 9 (`amsq.ts`'s note says why it is a bump).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { AMSQ_SCHEMA_VERSION, AmsqError, deserialize, serialize } from "./amsq";
import { demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import { AssignmentSchema } from "../model/assignment";
import { newId } from "../model/ids";
import type { Sheet } from "../model";

const CALENDAR = {
  baseCalendarId: null,
  workdays: ["monday", "tuesday", "wednesday", "thursday"] as ("monday" | "tuesday" | "wednesday" | "thursday")[],
  hoursPerDay: 7.5,
  exceptions: [
    { date: "2026-01-07", working: false, note: "Annual leave" },
    { date: "2026-01-10", working: true },
  ],
};

function withPeople(): Sheet {
  const base = demoSheet();
  const first = String(base.rows.find((r) => !base.rows.some((c) => c.parentId === r.id))!.id);
  return {
    ...base,
    resourcingEnabled: true,
    assignments: { [first]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: "res_alice" })] },
    resourceCalendars: { res_alice: CALENDAR },
  };
}

const dates = (sheet: Sheet) =>
  JSON.stringify([...scheduleSheet(sheet)!.tasks.entries()].map(([id, t]) => [id, t.start, t.finish]));

test("⛔ a person's calendar survives a save and reopen, and schedules the same", () => {
  const sheet = withPeople();
  const back = deserialize(serialize(sheet));
  assert.deepEqual(back.resourceCalendars, { res_alice: CALENDAR });
  assert.equal(dates(back), dates(sheet));
  // Control: the calendar is what moves the dates, so losing it would show.
  assert.notEqual(dates({ ...back, resourceCalendars: {} }), dates(sheet));
});

test("⛔ a file from 0.6.4 (schema 8, no key) opens with nobody's calendar", () => {
  const sheet = demoSheet();
  const doc = JSON.parse(serialize(sheet));
  delete doc.sheet.resourceCalendars;
  doc.schemaVersion = 8;
  const back = deserialize(JSON.stringify(doc));
  assert.deepEqual(back.resourceCalendars, {});
  assert.equal(dates(back), dates(sheet));
});

test("⛔ a schema-9 file without resourceCalendars opens with nobody's calendar", () => {
  const sheet = demoSheet();
  const doc = JSON.parse(serialize(sheet));
  delete doc.sheet.resourceCalendars;
  doc.schemaVersion = 9;
  const back = deserialize(JSON.stringify(doc));
  assert.deepEqual(back.resourceCalendars, {});
  assert.equal(dates(back), dates(sheet));
});

test("⛔ the file says 10, so older builds (0.6.4 at 8, 0.8.2 at 9) refuse it with words rather than a key error", () => {
  const doc = JSON.parse(serialize(withPeople()));
  assert.equal(doc.schemaVersion, 10);
  assert.equal(AMSQ_SCHEMA_VERSION, 10);
  // What 0.6.4 (reads <= 8) and 0.8.2 (reads <= 9 without resourceCalendars) do with it: refuse as written by a newer version.
  assert.ok(doc.schemaVersion > 9);
  doc.schemaVersion = AMSQ_SCHEMA_VERSION + 1;
  assert.throws(() => deserialize(JSON.stringify(doc)), AmsqError);
});

test("⚠ a person's calendar that does not parse refuses the file by name, not silently", () => {
  const doc = JSON.parse(serialize(withPeople()));
  doc.sheet.resourceCalendars.res_alice.workdays = [];
  assert.throws(() => deserialize(JSON.stringify(doc)), AmsqError);
});
