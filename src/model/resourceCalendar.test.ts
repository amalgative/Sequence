/**
 * A person's calendar as the model holds it — the leave-entry helpers the Resources panel uses
 * (`datesBetween`, `exceptionRuns`) and the resolver both file formats share (`personCalendarDef`).
 * Pinned by the 0.6.5 mutation sweep; each fixture sits on the boundary it tests.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_LEAVE_DAYS, MONDAY_TO_FRIDAY, ResourceCalendarSchema, datesBetween, exceptionRuns, personCalendarDef } from "./resourceCalendar";

test("datesBetween: a run of EXACTLY the maximum is allowed; one day more is refused", () => {
  const max = datesBetween("2026-01-01", "2027-07-04");
  assert.ok(Array.isArray(max), JSON.stringify(max));
  assert.equal(max.length, MAX_LEAVE_DAYS);
  assert.ok(!Array.isArray(datesBetween("2026-01-01", "2027-07-05")));
});

test("exceptionRuns: consecutive days with the same working state and note are ONE run — anything else starts another", () => {
  const off = (date: string, note?: string) => ({ date, working: false, ...(note ? { note } : {}) });
  const runs = exceptionRuns([
    off("2026-03-02", "Leave"),
    off("2026-03-03", "Leave"),
    off("2026-03-04", "Leave"),
    off("2026-03-05", "Course"), // a different note
    { date: "2026-03-06", working: true, note: "Course" }, // a different working state
    off("2026-03-09", "Course"), // not the next day
  ]);
  assert.deepEqual(
    runs.map((r) => [r.from, r.to, r.working, r.note ?? ""]),
    [
      ["2026-03-02", "2026-03-04", false, "Leave"],
      ["2026-03-05", "2026-03-05", false, "Course"],
      ["2026-03-06", "2026-03-06", true, "Course"],
      ["2026-03-09", "2026-03-09", false, "Course"],
    ],
  );
});

test("personCalendarDef: a base calendar stated in HOURS hands its hours to the person", () => {
  const sixHour = { ...MONDAY_TO_FRIDAY, id: "cal_six", name: "Six hours", hoursPerDay: 6 };
  const def = personCalendarDef("res_a", ResourceCalendarSchema.parse({ baseCalendarId: "cal_six" }), [MONDAY_TO_FRIDAY, sixHour]);
  assert.equal(def.hoursPerDay, 6);
  assert.equal(def.shifts, undefined);
});
