/**
 * ⛔ A programme where nobody has a calendar of their own schedules EXACTLY as it did before
 * resource calendars existed — the engine is handed the same input, byte for byte.
 *
 * ⚠ The demo programme is given assignments on every row first: a sheet with no assignments would
 * never reach the resource term at all, and the claim worth pinning is that ASSIGNED people with no
 * calendar change nothing. The comparison is the engine input and result with resourcing ON and
 * assignments present, against the same sheet with every assignment removed — which is the input
 * every build before 0.6.5 produced, since assignments then reached no CPM pass (§7.4's default).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { calendarsFor, scheduleSheet, sheetToScheduleInput } from "./bridge";
import { demoSheet } from "../model/factory";
import { AssignmentSchema } from "../model/assignment";
import { newId } from "../model/ids";
import type { Sheet } from "../model";

function resourcedDemo(): Sheet {
  const base = demoSheet();
  return {
    ...base,
    resourcingEnabled: true,
    assignments: Object.fromEntries(
      base.rows.map((r, i) => [
        String(r.id),
        [AssignmentSchema.parse({ id: newId("assignment"), resourceId: i % 2 ? "res_a" : "res_b" })],
      ]),
    ),
  };
}

/** The result with its Map made comparable. */
const plain = (sheet: Sheet) => {
  const r = scheduleSheet(sheet)!;
  return JSON.stringify({ ...r, tasks: [...r.tasks.entries()] });
};

test("⛔ assigned people with NO calendar of their own: the engine input is byte-identical", () => {
  const sheet = resourcedDemo();
  const unassigned = { ...sheet, assignments: {} };
  assert.equal(
    JSON.stringify(sheetToScheduleInput(sheet, calendarsFor(sheet))),
    JSON.stringify(sheetToScheduleInput(unassigned, calendarsFor(unassigned))),
  );
  // ⚠ The SAME calendars array, not merely an equal one — nothing was added to it.
  const calendars = calendarsFor(sheet);
  assert.equal(sheetToScheduleInput(sheet, calendars).calendars, calendars);
});

/**
 * ⚠ The test above compares two inputs built by TODAY's bridge, so a key added to every input alike
 * is invisible to it. This one asks for the keys 0.6.5 introduced to be ABSENT when nothing uses them,
 * which is what an input from before 0.6.5 looked like. (Pinned by the 0.6.5 mutation sweep: `> 0` →
 * `>= 0` on either guard puts an empty `notes` on every input and an empty `splits` on every task.)
 */
test("⛔ a programme using neither: no `notes` on the input, no `splits` on any task", () => {
  for (const sheet of [resourcedDemo(), demoSheet()]) {
    const input = sheetToScheduleInput(sheet, calendarsFor(sheet));
    assert.equal("notes" in input, false, "nothing to say, so no notes key");
    const withSplits = input.tasks.filter((t) => "splits" in t).map((t) => t.id);
    assert.deepEqual(withSplits, [], "no row has a pause, so no task carries a splits key");
  }
});

test("⛔ …and so is every date, float and explanation the engine computes", () => {
  const sheet = resourcedDemo();
  assert.equal(plain(sheet), plain({ ...sheet, assignments: {} }));
});

test("control: ONE person's calendar does change the input — the pin above is not blind", () => {
  const sheet = resourcedDemo();
  const withLeave: Sheet = {
    ...sheet,
    resourceCalendars: { res_a: { baseCalendarId: null, exceptions: [{ date: "2026-01-07", working: false }] } },
  };
  assert.notEqual(
    JSON.stringify(sheetToScheduleInput(withLeave, calendarsFor(withLeave))),
    JSON.stringify(sheetToScheduleInput(sheet, calendarsFor(sheet))),
  );
});
