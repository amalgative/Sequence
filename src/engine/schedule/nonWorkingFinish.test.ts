/**
 * ⛔ A predecessor that FINISHES ON A NON-WORKING DAY — its FS successor starts on the next
 * working day, not the one after.
 *
 * ## Found 2026-10-03, building Mark complete
 *
 * On the worked example with a data date, Cure (7ed) ran Mon 19 – Sun 25 Jan and Strip formwork
 * started **Tue 27** instead of Mon 26, leaving a phantom day of total float on every row upstream.
 * An elapsed duration ignores the calendar (§4.2), so it can legitimately end on a weekend; so can
 * an actual finish someone typed. The day axis computed the successor's start as "one working day
 * after the finish" — `addWorkingDays(finish, 1)` — and `addWorkingDays` first SNAPS a non-working
 * day forward to Monday, then adds the day: Tuesday. The hour-precision axis already did it right
 * ("the next working moment after the finish": snap forward from finish + 1).
 *
 * ⚠ The backward pass needed the mirror for an ELAPSED predecessor: it works every calendar day,
 * so its latest finish is the day before its successor's late start (Sunday), not the last
 * working day (Friday). With only the forward fix, the cure's late finish snapped to Friday and
 * the chain read NEGATIVE phantom float instead of positive.
 *
 * Every case is beside a CONTROL whose predecessor finishes on a working day and so reads the
 * same before and after the fix.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule";
import { DEFAULT_CALENDAR } from "../calendar/calendar";
import type { ScheduleInput, TaskInput } from "./types";

const base = (tasks: TaskInput[]): ScheduleInput => ({
  tasks,
  calendars: [DEFAULT_CALENDAR],
  projectCalendarId: DEFAULT_CALENDAR.id,
  projectStart: "2026-03-02", // a Monday; Mon–Fri calendar
});
const fs = (from: string, lagDays = 0) => [{ from, type: "FS" as const, lagDays }];

/**
 * Pour 5d Mon 2 – Fri 6 → Cure 7ed Mon 9 – SUN 15 → Strip 1d (and Strip+1, FS+1d).
 * Control: Form 5d Mon 2 – Fri 6 → Set 1d FS, and SetLead FS-1d.
 */
const run = () =>
  schedule(
    base([
      { id: "Pour", durationDays: 5 },
      { id: "Cure", durationDays: 7, elapsed: true, predecessors: fs("Pour") },
      { id: "Strip", durationDays: 1, predecessors: fs("Cure") },
      { id: "StripLag", durationDays: 1, predecessors: fs("Cure", 1) },
      { id: "Form", durationDays: 5 },
      { id: "Set", durationDays: 1, predecessors: fs("Form") },
      { id: "SetLead", durationDays: 1, predecessors: fs("Form", -1) },
    ]),
  );

test("the fixture: the cure ends on a Sunday, the control's predecessor on a Friday", () => {
  const r = run();
  assert.equal(r.tasks.get("Cure")!.start, "2026-03-09");
  assert.equal(r.tasks.get("Cure")!.finish, "2026-03-15", "Sun 15 Mar — weekend included, as §4.2 says");
  assert.equal(r.tasks.get("Form")!.finish, "2026-03-06");
});

test("⛔ the successor of a Sunday finish starts MONDAY — the control's successor is unchanged", () => {
  const r = run();
  assert.equal(r.tasks.get("Strip")!.start, "2026-03-16", "Mon 16 — the next working day, not Tue 17");
  assert.equal(r.tasks.get("Set")!.start, "2026-03-09", "control: Fri finish → Mon start, as always");
});

test("⛔ a working-day lag counts from that Monday — and a lead on a working-day finish is unchanged", () => {
  const r = run();
  assert.equal(r.tasks.get("StripLag")!.start, "2026-03-17", "FS+1d: Tue 17, not Wed 18");
  assert.equal(r.tasks.get("SetLead")!.start, "2026-03-06", "control: FS-1d from a Fri finish starts that Fri");
});

test("⛔ no phantom float upstream — the cure may finish on the Sunday, not only the Friday", () => {
  // Strip is the last row here, so the whole chain is the longest path.
  const r = schedule(
    base([
      { id: "Pour", durationDays: 5 },
      { id: "Cure", durationDays: 7, elapsed: true, predecessors: fs("Pour") },
      { id: "Strip", durationDays: 1, predecessors: fs("Cure") },
    ]),
  );
  for (const id of ["Pour", "Cure", "Strip"]) {
    assert.ok(Object.is(r.tasks.get(id)!.totalFloat, 0), `${id} is on the longest path: float 0, read ${r.tasks.get(id)!.totalFloat}`);
  }
  assert.equal(r.tasks.get("Cure")!.lateFinish, "2026-03-15", "an elapsed row may finish on Sunday");
  assert.equal(r.tasks.get("Pour")!.lateFinish, "2026-03-06", "Pour may finish no later than Fri 6");
  assert.equal(r.tasks.get("Cure")!.freeFloat, 0, "Strip follows the cure immediately");
});

test("⛔ a cure starting midweek and ending Saturday has exactly the Sunday as float", () => {
  // Pour 2d Mon 2 – Tue 3 → Cure 4ed Wed 4 – SAT 7 → Strip Mon 9. The cure could start a day
  // later (Thu 5 – Sun 8) and Strip would still start Monday: one working day of float, upstream too.
  const r = schedule(
    base([
      { id: "Pour", durationDays: 2 },
      { id: "Cure", durationDays: 4, elapsed: true, predecessors: fs("Pour") },
      { id: "Strip", durationDays: 1, predecessors: fs("Cure") },
    ]),
  );
  assert.equal(r.tasks.get("Cure")!.finish, "2026-03-07");
  assert.equal(r.tasks.get("Strip")!.start, "2026-03-09");
  assert.equal(r.tasks.get("Cure")!.lateStart, "2026-03-05");
  assert.equal(r.tasks.get("Cure")!.totalFloat, 1);
  assert.equal(r.tasks.get("Pour")!.totalFloat, 1, "Pour finishing Wed 4 still lands Strip on Mon 9");
  assert.equal(r.tasks.get("Strip")!.totalFloat, 0);
});

test("⚠ but an elapsed row cannot START on a weekend, so a 1ed row before a Monday still finishes by Friday", () => {
  // Prep 4d Mon 2 – Thu 5 → Check 1ed Fri 6 → Strip Mon 9. Check could only finish on the Sunday by
  // starting on it, which the forward pass never does (it snaps an elapsed start forward).
  const r = schedule(
    base([
      { id: "Prep", durationDays: 4 },
      { id: "Check", durationDays: 1, elapsed: true, predecessors: fs("Prep") },
      { id: "Strip", durationDays: 1, predecessors: fs("Check") },
    ]),
  );
  assert.equal(r.tasks.get("Check")!.start, "2026-03-06");
  assert.equal(r.tasks.get("Check")!.lateFinish, "2026-03-06", "Fri 6, not Sun 8");
  assert.equal(r.tasks.get("Check")!.lateStart, "2026-03-06");
  assert.equal(r.tasks.get("Prep")!.lateFinish, "2026-03-05");
});

test("⚠ an elapsed predecessor's lag is counted back from its successor's late start", () => {
  // Cure 7ed Mon 9 – Sun 15 → Strip FS+1d Tue 17, the last row. Cure may finish Sun 15 and no later.
  const r = schedule(
    base([
      { id: "Pour", durationDays: 5 },
      { id: "Cure", durationDays: 7, elapsed: true, predecessors: fs("Pour") },
      { id: "Strip", durationDays: 1, predecessors: fs("Cure", 1) },
    ]),
  );
  assert.equal(r.tasks.get("Strip")!.start, "2026-03-17");
  assert.equal(r.tasks.get("Cure")!.lateFinish, "2026-03-15");
  assert.equal(r.tasks.get("Cure")!.totalFloat, 0);
  assert.equal(r.tasks.get("Pour")!.totalFloat, 0);
});

test("⚠ a successor whose late start is a SUNDAY really starts the Friday — its elapsed predecessor finishes before that", () => {
  // A 1ed Mon 2 → B 3ed Tue 3 – Thu 5; C 7d sets the finish at Tue 10. B's late start reads Sun 8,
  // but B can only start on a working day: Fri 6 (Fri – Sun 8). So A must finish by Thu 5.
  const r = schedule(
    base([
      { id: "A", durationDays: 1, elapsed: true },
      { id: "B", durationDays: 3, elapsed: true, predecessors: fs("A") },
      { id: "C", durationDays: 7 },
    ]),
  );
  assert.equal(r.tasks.get("B")!.lateStart, "2026-03-08", "control: B's late start is the Sunday");
  assert.equal(r.tasks.get("A")!.lateFinish, "2026-03-05", "Thu 5, not Fri 6");
});

test("⛔ an ACTUAL finish on a Saturday: the successor starts Monday", () => {
  const r = schedule(
    base([
      { id: "A", durationDays: 5, actualStart: "2026-03-02", actualFinish: "2026-03-07" },
      { id: "B", durationDays: 1, predecessors: fs("A") },
      { id: "C", durationDays: 5, actualStart: "2026-03-02", actualFinish: "2026-03-06" },
      { id: "D", durationDays: 1, predecessors: fs("C") },
    ]),
  );
  assert.equal(r.tasks.get("B")!.start, "2026-03-09", "Sat finish → Mon 9, not Tue 10");
  assert.equal(r.tasks.get("D")!.start, "2026-03-09", "control: Fri finish → Mon 9");
});
