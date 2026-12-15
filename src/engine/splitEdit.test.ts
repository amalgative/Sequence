/**
 * Splitting a task, as EDITS — `./splitEdit.ts` (§4.2, 2026-10-07). Every surface (the bar
 * menu, a dragged piece, the details panel, `row.split`) comes through these plans, so the rules
 * are pinned here once: a date becomes days of WORK done; a started row pauses only its remainder;
 * a summary, a milestone and a finished row are refused in words.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../model/factory";
import { findSystemColumn, type Sheet } from "../model";
import { scheduleSheet } from "./bridge";
import { NO_SPLITS_COLUMN, pauseDelta, planSplitAt, planSplitDays, planUnsplit } from "./splitEdit";

function demo(mutate?: (s: Sheet, id: (n: string) => string) => Sheet) {
  let sheet = demoSheet() as Sheet;
  const name = sheet.columns[0].id;
  const id = (n: string) => sheet.rows.find((r) => r.cells[name] === n)!.id as string;
  if (mutate) sheet = mutate(sheet, id);
  return { sheet, id, result: scheduleSheet(sheet)!, col: findSystemColumn(sheet.columns, "splits")!.id };
}
const setCells = (s: Sheet, rowId: string, cells: Record<string, unknown>): Sheet => ({
  ...s,
  rows: s.rows.map((r) => (r.id === rowId ? { ...r, cells: { ...r.cells, ...cells } } : r)) as Sheet["rows"],
});
const sys = (s: Sheet, k: Parameters<typeof findSystemColumn>[1]) => findSystemColumn(s.columns, k)!.id;

// Worked example: Excavate 5d Mon 01-05 → Fri 01-09; Rebar 6d 01-14 → 01-21; Cure 7ed 01-23 → 01-29.
test("Split task here on a WEDNESDAY of a working-day task: the pause starts that day, after 2 days of work", () => {
  const { sheet, id, result } = demo();
  const p = planSplitAt(sheet, result, id("Excavate"), "2026-01-07", 1, "Excavate");
  assert.ok(!("error" in p), JSON.stringify(p));
  assert.equal(p.value, "1d after 2d");
  assert.equal(p.text, "Excavate: split — a 1-day pause after 2 days of work.");
  // A weekend between the start and the day clicked is not work.
  const r = planSplitAt(sheet, result, id("Rebar and formwork"), "2026-01-19", 2, "Rebar");
  assert.ok(!("error" in r));
  assert.equal(r.value, "2d after 3d", "Rebar starts Wed 01-14: Wed, Thu, Fri worked, the weekend is not work, Mon 01-19 pauses");
});

test("on an ELAPSED row a date counts calendar days — Cure split on its 4th day pauses after 3", () => {
  const { sheet, id, result } = demo();
  const p = planSplitAt(sheet, result, id("Cure"), "2026-01-26", 1, "Cure");
  assert.ok(!("error" in p));
  assert.equal(p.value, "1ed after 3ed", "Fri, Sat, Sun worked; Mon is the pause");
  assert.equal(p.text, "Cure: split — a 1-calendar-day pause after 3 days of work.");
});

test("refused in words: a summary, a milestone, the first day, outside the bar, the last day of work", () => {
  const { sheet, id, result } = demo();
  const err = (p: ReturnType<typeof planSplitAt>) => ("error" in p ? p.error : "(no error)");
  assert.match(err(planSplitAt(sheet, result, id("Substructure"), "2026-01-07", 1, "Substructure")), /is a summary/);
  assert.match(err(planSplitAt(sheet, result, id("Substructure complete"), "2026-02-03", 1, "Done")), /is a milestone/);
  assert.match(err(planSplitAt(sheet, result, id("Excavate"), "2026-01-05", 1, "Excavate")), /after its first day/);
  assert.match(err(planSplitAt(sheet, result, id("Excavate"), "2026-01-12", 1, "Excavate")), /outside Excavate's bar/);
  // A MANUAL row whose typed finish runs past its work: a day after the last day of work is refused.
  const manual = demo((s, id) => setCells(s, id("Excavate"), { [sys(s, "scheduling")]: "manual", [sys(s, "start")]: "2026-01-05", [sys(s, "finish")]: "2026-01-14" }));
  assert.match(err(planSplitAt(manual.sheet, manual.result, manual.id("Excavate"), "2026-01-12", 1, "Excavate")), /past the last of Excavate's work/);
  assert.ok(!("error" in planSplitAt(manual.sheet, manual.result, manual.id("Excavate"), "2026-01-09", 1, "Excavate")), "control: its 5th day still has work after the pause");
  assert.match(err(planSplitAt(sheet, result, id("Excavate"), "2026-01-07", 0, "Excavate")), /at least one/);
  // Controls: the neighbours of each refused date are accepted.
  assert.ok(!("error" in planSplitAt(sheet, result, id("Excavate"), "2026-01-06", 1, "Excavate")), "the second day");
  assert.ok(!("error" in planSplitAt(sheet, result, id("Excavate"), "2026-01-09", 1, "Excavate")), "the last day: a pause before the last day's work");
});

test("a FINISHED task is refused; a sheet with no schedule has no Splits column to write", () => {
  const { sheet, id, result } = demo((s, id) => setCells(s, id("Excavate"), { [sys(s, "actualStart")]: "2026-01-05", [sys(s, "actualFinish")]: "2026-01-09" }));
  const p = planSplitAt(sheet, result, id("Excavate"), "2026-01-07", 1, "Excavate");
  assert.ok("error" in p && /is finished/.test(p.error), JSON.stringify(p));
  const off = demoSheet() as Sheet;
  const plain: Sheet = { ...off, columns: off.columns.filter((c) => c.system !== "splits") };
  const q = planSplitAt(plain, scheduleSheet(plain), id("Excavate"), "2026-01-07", 1, "Excavate");
  assert.deepEqual(q, { error: NO_SPLITS_COLUMN });
});

test("⚠ a STARTED task pauses only its remaining work: a day already worked is refused and names the first day that can be", () => {
  // Excavate started Mon 01-05, data date Wed 01-07, 3 days left → remainder Wed–Fri.
  const { sheet, id, result } = demo((s, id) => ({
    ...setCells(s, id("Excavate"), { [sys(s, "actualStart")]: "2026-01-05", [sys(s, "remainingDuration")]: "3d" }),
    schedule: { ...s.schedule, dataDate: "2026-01-07" },
  }));
  const done = planSplitAt(sheet, result, id("Excavate"), "2026-01-06", 1, "Excavate");
  assert.ok("error" in done && /already done — pause the work still to do, from 2026-01-07 on/.test(done.error), JSON.stringify(done));
  const p = planSplitAt(sheet, result, id("Excavate"), "2026-01-08", 1, "Excavate");
  assert.ok(!("error" in p), JSON.stringify(p));
  assert.equal(p.value, "1d after 3d", "2 days worked + 1 day of the remainder");
  // And the engine agrees: the remainder runs Wed, pauses Thu, resumes Fri, finishes Mon.
  const after = scheduleSheet(setCells(sheet, id("Excavate"), { [findSystemColumn(sheet.columns, "splits")!.id]: p.value }))!;
  assert.equal(after.tasks.get(id("Excavate"))!.finish, "2026-01-12");
});

test("a day already in a pause is refused; the FIRST day of a later piece lengthens the pause before it", () => {
  const { sheet, id, col } = demo((s, id) => setCells(s, id("Excavate"), { [findSystemColumn(s.columns, "splits")!.id]: "2d after 2d" }));
  const result = scheduleSheet(sheet)!;
  // Mon–Tue worked, Wed–Thu paused, Fri + Mon + Tue worked.
  assert.equal(result.tasks.get(id("Excavate"))!.finish, "2026-01-13");
  const inPause = planSplitAt(sheet, result, id("Excavate"), "2026-01-08", 1, "Excavate");
  assert.ok("error" in inPause && /already in a pause/.test(inPause.error));
  const merge = planSplitAt(sheet, result, id("Excavate"), "2026-01-09", 1, "Excavate");
  assert.ok(!("error" in merge));
  assert.equal(merge.value, "3d after 2d");
  assert.equal(merge.text, "Excavate: the pause after 2 days of work is now 3 days.");
  // A day later in that piece is a NEW pause, counted from the work before it.
  const second = planSplitAt(sheet, result, id("Excavate"), "2026-01-12", 1, "Excavate");
  assert.ok(!("error" in second));
  assert.equal(second.value, "2d after 2d, 1d after 3d");
  void col;
});

test("Remove split: one pause by index, or every pause; refused with nothing to remove", () => {
  const { sheet, id } = demo((s, id) => setCells(s, id("Excavate"), { [findSystemColumn(s.columns, "splits")!.id]: "1d after 1d, 1d after 3d" }));
  const result = scheduleSheet(sheet)!;
  const one = planUnsplit(sheet, result, id("Excavate"), 1, "Excavate");
  assert.ok(!("error" in one));
  assert.equal(one.value, "1d after 1d");
  assert.equal(one.text, "Excavate: pause removed.");
  const all = planUnsplit(sheet, result, id("Excavate"), undefined, "Excavate");
  assert.ok(!("error" in all));
  assert.equal(all.value, "");
  assert.match(all.text, /no longer split/);
  const bad = planUnsplit(sheet, result, id("Excavate"), 2, "Excavate");
  assert.ok("error" in bad && /there is no pause 3/.test(bad.error));
  const none = planUnsplit(sheet, result, id("Blinding"), undefined, "Blinding");
  assert.ok("error" in none && /has no pause to remove/.test(none.error));
});

test("Change a pause's length: set, at least one day, and saying so when it is already that long", () => {
  const { sheet, id } = demo((s, id) => setCells(s, id("Excavate"), { [findSystemColumn(s.columns, "splits")!.id]: "1d after 2d" }));
  const result = scheduleSheet(sheet)!;
  const p = planSplitDays(sheet, result, id("Excavate"), 0, 4, "Excavate");
  assert.ok(!("error" in p));
  assert.equal(p.value, "4d after 2d");
  assert.ok("error" in planSplitDays(sheet, result, id("Excavate"), 0, 0, "Excavate"));
  assert.ok("error" in planSplitDays(sheet, result, id("Excavate"), 0, 1, "Excavate"));
  assert.ok("error" in planSplitDays(sheet, result, id("Excavate"), 1, 2, "Excavate"));
});

test("a dragged piece's days are the ROW's: working days crossed on a working-day row, calendar days on an elapsed one", () => {
  const { sheet, id, result } = demo();
  const fri = 20462; // 2026-01-09
  assert.equal(pauseDelta(sheet, result, id("Excavate"), fri, 3), 1, "Fri → Mon crosses one working day (Fri)");
  assert.equal(pauseDelta(sheet, result, id("Excavate"), fri + 3, -3), -1, "and back");
  assert.equal(pauseDelta(sheet, result, id("Excavate"), fri, 0), 0);
  assert.equal(pauseDelta(sheet, result, id("Cure"), fri, 3), 3, "an elapsed row counts the weekend");
});

// ── pinned by the 0.6.5 mutation sweep ──────────────────────────────────────────────────────────

test("a split near the END of a very long task counts its work over the whole bar — not a window cut short", () => {
  // Excavate 1000 working days from Mon 2026-01-05 runs nearly four years; Mon 2029-06-25 is near its
  // end. The calendar the plan counts on must span start to finish, wherever on the bar the day
  // clicked is — checked the way the person sees it: written back, the pause STARTS on that day.
  const { sheet, id, result } = demo((s, id) => setCells(s, id("Excavate"), { [sys(s, "duration")]: "1000d" }));
  const p = planSplitAt(sheet, result, id("Excavate"), "2029-06-25", 1, "Excavate");
  assert.ok(!("error" in p), JSON.stringify(p));
  const after = scheduleSheet(setCells(sheet, id("Excavate"), { [sys(sheet, "splits")]: p.value }))!;
  const pieces = after.tasks.get(id("Excavate"))!.segments!;
  assert.equal(pieces[0]!.finish, "2029-06-22", "the work before the pause ends the Friday before");
  assert.equal(pieces[1]!.start, "2029-06-26", "and resumes the day after the one-day pause");
});

test("a STARTED row with nothing left to do is refused — 0 remaining is not work to pause", () => {
  const { sheet, id, result } = demo((s, id) => ({
    ...setCells(s, id("Excavate"), { [sys(s, "actualStart")]: "2026-01-05", [sys(s, "remainingDuration")]: "0d" }),
    schedule: { ...s.schedule, dataDate: "2026-01-07" },
  }));
  assert.equal(result.tasks.get(id("Excavate"))!.status, "inProgress", "control: started, not finished");
  const p = planSplitAt(sheet, result, id("Excavate"), "2026-01-07", 1, "Excavate");
  assert.deepEqual(p, { error: "Excavate has no work left to pause." });
});

test("a STARTED row: a day inside a pause still AHEAD is 'already in a pause', not 'already done'", () => {
  // Started Mon, data date Wed, 3 days left, a pause after 3d: Wed worked, Thu paused, Fri + Mon worked.
  const { sheet, id } = demo((s, id) => ({
    ...setCells(s, id("Excavate"), {
      [sys(s, "actualStart")]: "2026-01-05",
      [sys(s, "remainingDuration")]: "3d",
      [sys(s, "splits")]: "1d after 3d",
    }),
    schedule: { ...s.schedule, dataDate: "2026-01-07" },
  }));
  const result = scheduleSheet(sheet)!;
  assert.equal(result.tasks.get(id("Excavate"))!.finish, "2026-01-12", "control: the pause is laid");
  const inPause = planSplitAt(sheet, result, id("Excavate"), "2026-01-08", 1, "Excavate");
  assert.ok("error" in inPause && /already in a pause/.test(inPause.error), JSON.stringify(inPause));
});

test("Remove split on a row that is no longer a task: every pause can go, but not one by index", () => {
  // Excavate (not the sheet's first row) carries a pause and then becomes a milestone.
  const { sheet, id, result } = demo((s, id) =>
    setCells(s, id("Excavate"), { [sys(s, "duration")]: "0d", [sys(s, "splits")]: "1d after 2d" }),
  );
  assert.notEqual(sheet.rows[0]!.id, id("Excavate"), "control: the row is not the first one");
  const all = planUnsplit(sheet, result, id("Excavate"), undefined, "Excavate");
  assert.deepEqual(all, { rowId: id("Excavate"), columnId: sys(sheet, "splits"), value: "", text: "Excavate: every pause removed." });
  const one = planUnsplit(sheet, result, id("Excavate"), 0, "Excavate");
  assert.ok("error" in one && /milestone/.test(one.error), JSON.stringify(one));
});

test("Remove split by index: the FIRST pause (index 0) can go; a missing one is named in words", () => {
  const two = demo((s, id) => setCells(s, id("Excavate"), { [sys(s, "splits")]: "1d after 1d, 1d after 3d" }));
  const first = planUnsplit(two.sheet, scheduleSheet(two.sheet)!, two.id("Excavate"), 0, "Excavate");
  assert.ok(!("error" in first), JSON.stringify(first));
  assert.equal(first.value, "1d after 3d");
  const missingOfTwo = planUnsplit(two.sheet, scheduleSheet(two.sheet)!, two.id("Excavate"), 2, "Excavate");
  assert.deepEqual(missingOfTwo, { error: "Excavate has 2 pauses — there is no pause 3." });
  const one = demo((s, id) => setCells(s, id("Excavate"), { [sys(s, "splits")]: "1d after 1d" }));
  const missingOfOne = planUnsplit(one.sheet, scheduleSheet(one.sheet)!, one.id("Excavate"), 2, "Excavate");
  assert.deepEqual(missingOfOne, { error: "Excavate has one pause — there is no pause 3." });
});

test("Change a pause's length: ONE day is allowed, and a missing pause is named by its number", () => {
  const { sheet, id } = demo((s, id) => setCells(s, id("Excavate"), { [sys(s, "splits")]: "2d after 2d" }));
  const result = scheduleSheet(sheet)!;
  const p = planSplitDays(sheet, result, id("Excavate"), 0, 1, "Excavate");
  assert.ok(!("error" in p), JSON.stringify(p));
  assert.equal(p.value, "1d after 2d");
  assert.deepEqual(planSplitDays(sheet, result, id("Excavate"), 2, 3, "Excavate"), { error: "Excavate has no pause 3." });
});
