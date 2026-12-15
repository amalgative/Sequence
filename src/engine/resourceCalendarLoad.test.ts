/**
 * A person's own calendar as CAPACITY — §7.6's levelling and §7.5's load chart ("availability gaps
 * (leave, a crew ending) are drawn on the same surface").
 *
 * ⚠ The cases that matter are the ones where the TASK works a day the PERSON does not: a row whose
 * own Calendar cell overrides theirs (§4.1's first term). A task on the person's own calendar never
 * works their leave, so leave can only show as a conflict where something else booked them on it.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { scheduleSheet, peopleCalendarsOf } from "./bridge";
import { overAllocations, scheduleLoad } from "./allocation";
import { proposeLevelling } from "./levelling";
import { resourceLoad } from "./resourceLoad";
import { DEFAULT_CALENDAR } from "./calendar/calendar";
import { createRow, createScheduleSheet } from "../model/factory";
import { orderBetween } from "../model/order";
import { AssignmentSchema } from "../model/assignment";
import { ResourceSchema } from "../model/resource";
import { ResourceCalendarSchema } from "../model/resourceCalendar";
import { newId } from "../model/ids";
import type { Sheet } from "../model";

const alice = ResourceSchema.parse({ id: "res_alice", kind: "person", name: "Alice" });
const bob = ResourceSchema.parse({ id: "res_bob", kind: "person", name: "Bob" });
const POOL = [alice, bob];

/** Tasks starting Monday 2 March 2026, each `[name, days, resourceId, rowCalendar?, unitKind?, units?]`. */
function programme(
  tasks: [string, number, string, string?, ("percent" | "hours")?, number?][],
  calendars: Record<string, unknown> = {},
): { sheet: Sheet; id: (name: string) => string } {
  const base = createScheduleSheet("Load");
  const col = (s: string) => base.columns.find((c) => c.system === s)!.id;
  let order: string | null = null;
  const ids = new Map<string, string>();
  const rows = tasks.map(([name, days, , cal]) => {
    order = orderBetween(order, null);
    const row = createRow(
      { [base.columns[0].id]: name, [col("duration")]: `${days}d`, ...(cal ? { [col("calendar")]: cal } : {}) },
      null,
      order,
    );
    ids.set(name, String(row.id));
    return row;
  });
  const sheet: Sheet = {
    ...base,
    schedule: { ...base.schedule, projectStart: "2026-03-02" },
    rows,
    resourcingEnabled: true,
    assignments: Object.fromEntries(
      tasks.map(([name, , resourceId, , unitKind, units]) => [
        ids.get(name)!,
        [AssignmentSchema.parse({ id: newId("assignment"), resourceId, ...(unitKind ? { unitKind } : {}), ...(units !== undefined ? { units } : {}) })],
      ]),
    ),
    resourceCalendars: Object.fromEntries(Object.entries(calendars).map(([k, v]) => [k, ResourceCalendarSchema.parse(v)])),
  };
  return { sheet, id: (n) => ids.get(n)! };
}

const LEAVE_WED = { [alice.id]: { exceptions: [{ date: "2026-03-04", working: false }] } };

test("⛔ booked on a day OFF by their own calendar is over-allocated — capacity there is nothing", () => {
  // The row names the project calendar, so it works Wednesday whatever Alice's calendar says.
  const { sheet } = programme([["Pour", 5, alice.id, DEFAULT_CALENDAR.id]], LEAVE_WED);
  const result = scheduleSheet(sheet)!;
  const over = overAllocations(scheduleLoad(result, sheet.assignments, POOL, peopleCalendarsOf(sheet)));
  assert.deepEqual(over.map((o) => [o.date, o.allocated, o.available]), [["2026-03-04", 100, 0]]);
  // Control: the same reading without her calendar sees no conflict at all.
  assert.deepEqual(overAllocations(scheduleLoad(result, sheet.assignments, POOL)), []);
});

test("⛔ levelling's capacity respects leave — it moves the booking past the day off", () => {
  const { sheet, id } = programme([["Pour", 5, alice.id, DEFAULT_CALENDAR.id]], LEAVE_WED);
  const p = proposeLevelling(sheet, sheet.assignments, POOL, { withinFloatOnly: false });
  assert.equal(p.blocked, undefined, String(p.blocked));
  assert.equal(p.moves.length, 1);
  assert.equal(p.moves[0]!.rowId, id("Pour"));
  assert.equal(p.moves[0]!.after.start, "2026-03-05", "starts the day after the leave");
  assert.deepEqual(p.unresolved, []);
  // Control: no leave, nothing to level.
  const clear = proposeLevelling({ ...sheet, resourceCalendars: {} }, sheet.assignments, POOL, { withinFloatOnly: false });
  assert.deepEqual(clear.moves, []);
});

test("⛔ a task ON the person's calendar never books their leave — no conflict to find", () => {
  const { sheet } = programme([["Pour", 5, alice.id]], LEAVE_WED);
  const result = scheduleSheet(sheet)!;
  const loads = scheduleLoad(result, sheet.assignments, POOL, peopleCalendarsOf(sheet));
  assert.equal(loads.find((l) => l.date === "2026-03-04"), undefined, "no load on her day off");
  assert.deepEqual(overAllocations(loads), []);
});

test("⛔ one person's leave does not unload a COLLEAGUE working that day", () => {
  // Alice's task works her calendar (Wednesday off); Bob's works the project's (Wednesday on).
  const { sheet } = programme([["Pour", 5, alice.id], ["Strip", 5, bob.id]], LEAVE_WED);
  const result = scheduleSheet(sheet)!;
  const loads = scheduleLoad(result, sheet.assignments, POOL, peopleCalendarsOf(sheet));
  const bobWed = loads.find((l) => l.resourceId === bob.id && l.date === "2026-03-04");
  assert.equal(bobWed?.allocated, 100, "Bob is working Wednesday and must be loaded on it");
});

test("§7.5 — the load chart draws the leave: a gap in capacity, listed in its bucket", () => {
  const { sheet } = programme([["Pour", 5, alice.id, DEFAULT_CALENDAR.id]], LEAVE_WED);
  const result = scheduleSheet(sheet)!;
  const load = resourceLoad(result, sheet.assignments, POOL, {
    unit: "day",
    from: "2026-03-02",
    to: "2026-03-08",
    people: peopleCalendarsOf(sheet),
  });
  const series = load.series.find((s) => s.resourceId === alice.id)!;
  assert.deepEqual(series.leave.map((r) => [r.start, r.end]), [["2026-03-04", "2026-03-04"]]);
  const wed = series.buckets.find((b) => b.start === "2026-03-04")!;
  assert.deepEqual(wed.leaveDays, ["2026-03-04"]);
  assert.equal(wed.capacity, 0);
  assert.equal(wed.over, true);
  assert.equal(series.buckets.find((b) => b.start === "2026-03-03")!.capacity, 100, "the day before is untouched");
  // The capacity line steps to nothing across the leave and back.
  assert.deepEqual(
    series.capacity.map((r) => [r.start, r.end, r.capacity]),
    [["2026-03-02", "2026-03-03", 100], ["2026-03-04", "2026-03-04", 0], ["2026-03-05", "2026-03-08", 100]],
  );
  // A week bucket keeps the week's capacity and lists the day — one day off is not a week at nothing.
  const week = resourceLoad(result, sheet.assignments, POOL, { unit: "week", from: "2026-03-02", to: "2026-03-08", people: peopleCalendarsOf(sheet) })
    .series.find((s) => s.resourceId === alice.id)!.buckets[0]!;
  assert.equal(week.capacity, 100);
  assert.deepEqual(week.leaveDays, ["2026-03-04"]);
});

test("⚠ an hours assignment converts at the person's OWN hours where the capacity profile states none", () => {
  const { sheet } = programme([["Pour", 5, alice.id, undefined, "hours", 3]], { [alice.id]: { hoursPerDay: 6 } });
  const result = scheduleSheet(sheet)!;
  const loads = scheduleLoad(result, sheet.assignments, POOL, peopleCalendarsOf(sheet));
  assert.equal(loads[0]!.allocated, 50, "3 hours of a 6-hour day");
  assert.equal(loads[0]!.indeterminate, false);
  // Control: without her calendar the day cannot be measured, as before.
  assert.equal(scheduleLoad(result, sheet.assignments, POOL)[0]!.indeterminate, true);
});
