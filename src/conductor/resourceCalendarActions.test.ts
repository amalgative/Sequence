/**
 * The doors to a person's own calendar — `resource.calendar`, `resource.setCalendar`,
 * `resource.addLeave`, `resource.removeLeave` (the Resources panel's Calendar section uses these).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { createScheduleSheet } from "../model/factory";
import { ResourceSchema } from "../model/resource";
import { newId } from "../model/ids";

/** One 5-day task from Mon 2 March 2026, A. Mason driving it, resourcing on. */
async function reset() {
  const sheet = createScheduleSheet();
  useSheetStore.getState().setSheet({ ...sheet, schedule: { ...sheet.schedule, projectStart: "2026-03-02" } });
  useSheetStore.getState().addRow();
  useSheetStore.getState().setResourcingEnabled(true);
  const rowId = String(useSheetStore.getState().sheet.rows[0]!.id);
  const dur = useSheetStore.getState().sheet.columns.find((c) => c.system === "duration")!.id;
  useSheetStore.getState().setCell(rowId as never, dur, "5d");
  const mason = ResourceSchema.parse({ id: newId("resource"), kind: "person", name: "A. Mason" });
  useResourcePoolStore.setState({ pool: [mason] });
  const r = await conductor.dispatch("resource.assign", { rowId, resourceId: mason.id });
  assert.equal(r.ok, true, r.ok ? "" : String(r.error));
  return { rowId, mason };
}

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String(r.error)}`);
  return r.result as T;
};
const finish = (rowId: string) => useSheetStore.getState().derived!.tasks.get(rowId)!.finish;

test("⛔ resource.addLeave: the task the person drives finishes later, and the answer says by how much", async () => {
  const { rowId } = await reset();
  assert.equal(finish(rowId), "2026-03-06");
  const r = ok<{ added: number; leave: unknown[]; projectFinish: { before: string; after: string } }>(
    await conductor.dispatch("resource.addLeave", { resource: "A. Mason", from: "2026-03-04", to: "2026-03-05", note: "Annual leave" }),
  );
  assert.equal(r.added, 2);
  assert.deepEqual(r.leave, [{ from: "2026-03-04", to: "2026-03-05", days: 2, kind: "leave", note: "Annual leave" }]);
  assert.deepEqual(r.projectFinish, { before: "2026-03-06", after: "2026-03-10" });
  assert.equal(finish(rowId), "2026-03-10");
  // ONE undo step takes it all back.
  useSheetStore.getState().undo();
  assert.equal(finish(rowId), "2026-03-06");
});

test("⛔ resource.removeLeave counts what it removed and the dates come back", async () => {
  const { rowId } = await reset();
  ok(await conductor.dispatch("resource.addLeave", { resource: "A. Mason", from: "2026-03-04", to: "2026-03-05" }));
  const r = ok<{ removed: number }>(await conductor.dispatch("resource.removeLeave", { resource: "A. Mason", from: "2026-03-05", to: "2026-03-09" }));
  assert.equal(r.removed, 1);
  assert.equal(finish(rowId), "2026-03-09");
});

test("⛔ resource.setCalendar: own week and hours; null returns to the base's; clear removes it", async () => {
  const { rowId, mason } = await reset();
  const r = ok<{ workdays: string[]; hoursPerDay: number; ownWorkdays: boolean }>(
    await conductor.dispatch("resource.setCalendar", { resource: mason.id, workdays: ["monday", "tuesday", "wednesday", "thursday"], hoursPerDay: 10 }),
  );
  assert.deepEqual(r.workdays, ["monday", "tuesday", "wednesday", "thursday"]);
  assert.equal(r.hoursPerDay, 10);
  assert.equal(r.ownWorkdays, true);
  assert.equal(finish(rowId), "2026-03-09");
  ok(await conductor.dispatch("resource.setCalendar", { resource: mason.id, workdays: null }));
  assert.equal(finish(rowId), "2026-03-06");
  ok(await conductor.dispatch("resource.setCalendar", { resource: mason.id, clear: true }));
  assert.deepEqual(useSheetStore.getState().sheet.resourceCalendars, {});
});

test("⚠ refusals, in words: an unknown base, hours on a shift calendar, a reversed range, nobody", async () => {
  await reset();
  const base = ok<{ error?: string }>(await conductor.dispatch("resource.setCalendar", { resource: "A. Mason", base: "cal_nope" }));
  assert.match(base.error ?? "", /No calendar cal_nope/);
  useSheetStore.getState().setCalendars([
    { id: "cal_shift", name: "Shift", workdays: ["monday"], shifts: [{ start: "08:00", end: "16:00" }] },
  ]);
  const hours = ok<{ error?: string }>(
    await conductor.dispatch("resource.setCalendar", { resource: "A. Mason", base: "cal_shift", hoursPerDay: 6 }),
  );
  assert.match(hours.error ?? "", /shifts/);
  const reversed = ok<{ error?: string }>(await conductor.dispatch("resource.addLeave", { resource: "A. Mason", from: "2026-03-05", to: "2026-03-04" }));
  assert.match(reversed.error ?? "", /before it starts/);
  const nobody = ok<{ error?: string }>(await conductor.dispatch("resource.calendar", { resource: "Nobody" }));
  assert.match(nobody.error ?? "", /No resource Nobody/);
  assert.deepEqual(useSheetStore.getState().sheet.resourceCalendars, {}, "no refusal stored anything");
});

// ── pinned by the 0.6.5 mutation sweep ──────────────────────────────────────────────────────────

interface CalendarAnswer {
  hasOwnCalendar: boolean;
  basedOn: { id: string; name: string; isProjectCalendar: boolean };
  rowsWorkedToIt: number;
  note: string;
}

test("resource.calendar: what it is based on, whether it is their own, how many rows work to it — and the note to match", async () => {
  const { rowId } = await reset();
  const none = ok<CalendarAnswer>(await conductor.dispatch("resource.calendar", { resource: "A. Mason" }));
  assert.equal(none.hasOwnCalendar, false);
  assert.equal(none.basedOn.isProjectCalendar, true);
  assert.equal(none.rowsWorkedToIt, 0);
  assert.match(none.note, /^No calendar of their own/);
  // A second person with their own row, so a count of "everyone's resource rows" would read 2.
  const bob = ResourceSchema.parse({ id: newId("resource"), kind: "person", name: "B. Fixer" });
  useResourcePoolStore.setState({ pool: [...useResourcePoolStore.getState().pool, bob] });
  const second = String(useSheetStore.getState().addRow());
  const dur = useSheetStore.getState().sheet.columns.find((c) => c.system === "duration")!.id;
  useSheetStore.getState().setCell(second as never, dur, "2d");
  ok(await conductor.dispatch("resource.assign", { rowId: second, resourceId: bob.id }));
  useSheetStore.getState().setCalendars([{ id: "cal_six", name: "Six-day", workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] }]);
  ok(await conductor.dispatch("resource.setCalendar", { resource: "B. Fixer", base: "cal_six" }));
  ok(await conductor.dispatch("resource.addLeave", { resource: "A. Mason", from: "2026-03-04" }));
  const own = ok<CalendarAnswer>(await conductor.dispatch("resource.calendar", { resource: "A. Mason" }));
  assert.equal(own.hasOwnCalendar, true);
  assert.equal(own.rowsWorkedToIt, 1, "Mason's one row — not Fixer's as well");
  assert.match(own.note, /^Rows this person drives/);
  const based = ok<CalendarAnswer>(await conductor.dispatch("resource.calendar", { resource: "B. Fixer" }));
  assert.deepEqual(based.basedOn, { id: "cal_six", name: "Six-day", isProjectCalendar: false });
  void rowId;
});

test("resource.removeLeave on a day with no leave changes nothing — not even an Undo step", async () => {
  await reset();
  ok(await conductor.dispatch("resource.addLeave", { resource: "A. Mason", from: "2026-03-04" }));
  const past = useSheetStore.getState().past.length;
  const before = useSheetStore.getState().sheet;
  const r = ok<{ removed: number }>(await conductor.dispatch("resource.removeLeave", { resource: "A. Mason", from: "2026-03-10" }));
  assert.equal(r.removed, 0);
  assert.equal(useSheetStore.getState().past.length, past);
  assert.equal(useSheetStore.getState().sheet, before);
});

test("resource.setCalendar: own hours on a base whose shift list is EMPTY are allowed — no shifts fix nothing", async () => {
  await reset();
  useSheetStore.getState().setCalendars([{ id: "cal_noshift", name: "No shifts", workdays: ["monday", "tuesday"], shifts: [], hoursPerDay: 8 }]);
  const r = ok<{ error?: string; hoursPerDay: number }>(
    await conductor.dispatch("resource.setCalendar", { resource: "A. Mason", base: "cal_noshift", hoursPerDay: 6 }),
  );
  assert.equal(r.error, undefined);
  assert.equal(r.hoursPerDay, 6);
});

test("⚠ a named calendar may not take the prefix people's calendars compile under", async () => {
  await reset();
  const r = ok<{ error?: string }>(
    await conductor.dispatch("schedule.defineCalendar", { id: "resource:x", workdays: ["monday"] }),
  );
  assert.match(r.error ?? "", /resource:/);
});
