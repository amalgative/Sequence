/**
 * Recurring tasks through the doors a person and an agent use — `recurrence.create`, `.edit`, `.read`,
 * `.stop`, `.preview` — and what the store does underneath: the occurrences are real rows the engine
 * schedules on their dates, each linkable and progressable, and every create or edit is ONE undo step.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { createScheduleSheet } from "../model/factory";
import { encodeLink } from "../model/predecessorCell";
import type { Sheet } from "../model";

const col = (system: string) => useSheetStore.getState().sheet.columns.find((c) => c.system === system)!.id;
const nameCol = () => useSheetStore.getState().sheet.columns[0]!.id;
const sheet = () => useSheetStore.getState().sheet;

/** A scheduled sheet from Mon 2 Nov 2026 with one ordinary task, and Monday 9 Nov shut. */
function reset(): string {
  const base = createScheduleSheet();
  const s: Sheet = {
    ...base,
    schedule: {
      ...base.schedule,
      projectStart: "2026-11-02",
      projectCalendar: {
        id: "cal_site",
        name: "Site",
        workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
        exceptions: [{ date: "2026-11-09", working: false }],
      },
    },
  };
  useSheetStore.getState().setSheet(s);
  const id = useSheetStore.getState().addRow();
  useSheetStore.getState().setCell(id, nameCol(), "Pour slab");
  return String(id);
}

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String(r.error)}`);
  const res = r.result as { error?: string };
  assert.equal(res?.error, undefined, `refused: ${res?.error}`);
  return r.result as T;
};

interface View {
  rowId: string;
  name: string;
  description: string;
  occurrences: { rowId: string; date: string; name: string; status: string }[];
}

const start = (rowId: string) => useSheetStore.getState().derived!.tasks.get(rowId)!.start;

async function weeklyMeeting(count = 4): Promise<View> {
  return ok<View>(
    await conductor.dispatch("recurrence.create", { name: "Site meeting", every: "week", weekdays: ["monday"], start: "2026-11-02", count }),
  );
}

test("⛔ recurrence.create: a summary with one real row per occurrence, each scheduled on its date", async () => {
  reset();
  const v = await weeklyMeeting();
  assert.equal(v.name, "Site meeting");
  assert.equal(v.description, "Weekly on Monday, from 2026-11-02, 4 times, 1 day each");
  assert.deepEqual(v.occurrences.map((o) => o.date), ["2026-11-02", "2026-11-10", "2026-11-16", "2026-11-23"]);
  assert.deepEqual(v.occurrences.map((o) => o.name), ["Site meeting 1", "Site meeting 2", "Site meeting 3", "Site meeting 4"]);
  // Each is a child of the summary and the ENGINE puts it on its date (the shut Monday's on Tuesday).
  for (const o of v.occurrences) {
    const row = sheet().rows.find((r) => String(r.id) === o.rowId)!;
    assert.equal(String(row.parentId), v.rowId);
    assert.equal(start(o.rowId), o.date);
  }
  assert.equal(useSheetStore.getState().derived!.tasks.get(v.rowId)!.role, "summary");
  // Inserted folded, so the programme shows one line for the series.
  assert.ok(useSheetStore.getState().view.collapsed.has(v.rowId as never));
});

test("⛔ create is ONE undo step — the summary, every occurrence and the pattern go together", async () => {
  reset();
  const rowsBefore = sheet().rows.length;
  await weeklyMeeting();
  assert.equal(sheet().rows.length, rowsBefore + 5);
  useSheetStore.getState().undo();
  assert.equal(sheet().rows.length, rowsBefore);
  assert.deepEqual(sheet().recurrences, {});
  useSheetStore.getState().redo();
  assert.equal(sheet().rows.length, rowsBefore + 5);
  assert.equal(Object.keys(sheet().recurrences).length, 1);
});

test("⛔ each occurrence is its own task — it can be linked and progressed on its own", async () => {
  const slab = reset();
  const v = await weeklyMeeting();
  const second = v.occurrences[1]!.rowId;
  // A predecessor finishing late pushes ONE occurrence, not the series.
  useSheetStore.getState().setCell(slab as never, col("duration"), "8d");
  useSheetStore.getState().setCell(second as never, col("predecessors"), [encodeLink({ from: slab as never, type: "FS", lagDays: 0 })]);
  assert.equal(start(second), "2026-11-13");
  assert.equal(start(v.occurrences[2]!.rowId), "2026-11-16");
  useSheetStore.getState().setCell(v.occurrences[0]!.rowId as never, col("percentCompleteDuration"), 1);
  const read = ok<View>(await conductor.dispatch("recurrence.read", { row: second }));
  assert.deepEqual(read.occurrences.map((o) => o.status), ["finished", "notStarted", "notStarted", "notStarted"]);
});

test("⛔ recurrence.edit keeps started and finished occurrences and re-dates the rest after them", async () => {
  reset();
  const v = await weeklyMeeting(5);
  const [first, second, third] = v.occurrences.map((o) => o.rowId);
  useSheetStore.getState().setCell(first as never, col("actualFinish"), "2026-11-02");
  useSheetStore.getState().setCell(second as never, col("actualStart"), "2026-11-10");
  // Its note travels with the row.
  useSheetStore.getState().setCell(third as never, col("constraint"), "startNoEarlierThan");
  const edited = ok<View & { kept: number; moved: number; added: number; removed: number }>(
    await conductor.dispatch("recurrence.edit", { row: third, weekdays: ["thursday"] }),
  );
  assert.equal(edited.kept, 2);
  assert.deepEqual(edited.occurrences.map((o) => o.date), ["2026-11-02", "2026-11-10", "2026-11-12", "2026-11-19", "2026-11-26"]);
  // The started and finished ones are untouched rows on their old dates…
  assert.equal(edited.occurrences[0]!.rowId, first);
  assert.equal(edited.occurrences[1]!.rowId, second);
  // …and the not-started rows are the SAME rows, moved — no new ids for an end-by-count of 5.
  assert.deepEqual(edited.occurrences.slice(2).map((o) => o.rowId), v.occurrences.slice(2).map((o) => o.rowId));
  assert.equal(edited.moved, 3);
  assert.equal(edited.added, 0);
  assert.equal(edited.removed, 0);
  assert.equal(start(third!), "2026-11-12");
});

test("⛔ any % complete counts as started — a part-done occurrence is kept through an edit", async () => {
  reset();
  const v = await weeklyMeeting(3);
  useSheetStore.getState().setCell(v.occurrences[0]!.rowId as never, col("percentCompleteDuration"), 0.4);
  const read = ok<View>(await conductor.dispatch("recurrence.read", { row: v.rowId }));
  assert.equal(read.occurrences[0]!.status, "started");
  const edited = ok<View & { kept: number }>(await conductor.dispatch("recurrence.edit", { row: v.rowId, weekdays: ["tuesday"] }));
  assert.equal(edited.kept, 1);
  assert.deepEqual(edited.occurrences.map((o) => o.date), ["2026-11-02", "2026-11-03", "2026-11-10"]);
});

test("⛔ edit: a shorter series removes the leftover not-started rows; a longer one adds rows", async () => {
  reset();
  const v = await weeklyMeeting(4);
  useSheetStore.getState().setCell(v.occurrences[0]!.rowId as never, col("actualStart"), "2026-11-02");
  const shorter = ok<{ removed: number; occurrences: { rowId: string }[] }>(await conductor.dispatch("recurrence.edit", { count: 2 }));
  assert.equal(shorter.removed, 2);
  assert.equal(shorter.occurrences.length, 2);
  assert.ok(!sheet().rows.some((r) => String(r.id) === v.occurrences[3]!.rowId), "the leftover row is gone");
  const longer = ok<{ added: number; occurrences: { rowId: string; date: string; name: string }[] }>(
    await conductor.dispatch("recurrence.edit", { row: v.rowId, count: 6 }),
  );
  assert.equal(longer.added, 4);
  assert.deepEqual(longer.occurrences.map((o) => o.date), ["2026-11-02", "2026-11-10", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07"]);
  assert.equal(longer.occurrences[5]!.name, "Site meeting 6");
  // Every new row sits under the summary, after the others.
  const kids = sheet().rows.filter((r) => String(r.parentId) === v.rowId).map((r) => String(r.id));
  assert.deepEqual(kids, longer.occurrences.map((o) => o.rowId));
});

test("⛔ an edit is ONE undo step", async () => {
  reset();
  const v = await weeklyMeeting(4);
  const before = JSON.stringify(sheet());
  ok(await conductor.dispatch("recurrence.edit", { row: v.rowId, every: "month", monthBy: "weekday", nth: "first", weekday: "tuesday", count: 6 }));
  assert.notEqual(JSON.stringify(sheet()), before);
  useSheetStore.getState().undo();
  assert.equal(JSON.stringify(sheet()), before);
});

test("⛔ a renamed occurrence keeps its name through an edit; a generated one is renumbered", async () => {
  reset();
  const v = await weeklyMeeting(3);
  useSheetStore.getState().setCell(v.occurrences[1]!.rowId as never, nameCol(), "Meeting with the client");
  useSheetStore.getState().setCell(v.occurrences[0]!.rowId as never, col("actualStart"), "2026-11-02");
  ok(await conductor.dispatch("recurrence.edit", { row: v.rowId, count: 3, start: "2026-11-16" }));
  const names = ok<View>(await conductor.dispatch("recurrence.read", { row: v.rowId })).occurrences.map((o) => o.name);
  assert.deepEqual(names, ["Site meeting 1", "Meeting with the client", "Site meeting 3"]);
});

test("⛔ recurrence.stop keeps every occurrence as an ordinary task, on its date", async () => {
  reset();
  const v = await weeklyMeeting();
  const r = ok<{ kept: number }>(await conductor.dispatch("recurrence.stop", { row: v.rowId }));
  assert.equal(r.kept, 4);
  assert.deepEqual(sheet().recurrences, {});
  assert.equal(sheet().rows.filter((x) => String(x.parentId) === v.rowId).length, 4);
  assert.equal(start(v.occurrences[1]!.rowId), "2026-11-10");
  const read = await conductor.dispatch("recurrence.read", { row: v.rowId });
  assert.ok(read.ok);
  assert.match(String((read.result as { error?: string }).error), /does not repeat/);
});

test("⛔ deleting a recurring task takes its pattern with it", async () => {
  reset();
  const v = await weeklyMeeting();
  useSheetStore.getState().deleteRows([v.rowId as never]);
  assert.deepEqual(sheet().recurrences, {});
});

test("refusals are sentences, and nothing is inserted", async () => {
  reset();
  const rows = sheet().rows.length;
  for (const params of [
    { name: "X", every: "week", start: "2026-11-02" },
    { name: "X", every: "week", start: "2026-11-02", count: 2, until: "2026-12-01" },
    { name: "X", every: "week", start: "2026-11-02", until: "2026-10-01" },
  ]) {
    const r = await conductor.dispatch("recurrence.create", params);
    assert.equal(r.ok, true);
    assert.match(String((r.result as { error?: string }).error), /^[A-Z].+\.$/, JSON.stringify(params));
  }
  assert.equal(sheet().rows.length, rows);
});

test("⛔ rows.duplicate on a recurring task: the copy repeats, the notice and the answer say so, ONE undo step", async () => {
  reset();
  const v = await weeklyMeeting(3);
  const before = sheet();
  const r = ok<{ rows: string[]; recurringTasks: number; occurrencesAsOrdinaryTasks: number; said: string }>(
    await conductor.dispatch("rows.duplicate", { rows: [v.rowId] }),
  );
  assert.equal(r.recurringTasks, 1);
  assert.equal(r.occurrencesAsOrdinaryTasks, 0);
  assert.match(r.said, /repeats as the original does/);
  const copy = r.rows[0]!;
  assert.deepEqual(Object.keys(sheet().recurrences).sort(), [v.rowId, copy].sort());
  assert.deepEqual(sheet().recurrences[copy]!.occurrences, r.rows.slice(1));
  // The copies are scheduled on the original's dates.
  for (const [i, o] of v.occurrences.entries()) assert.equal(start(r.rows[i + 1]!), start(o.rowId));
  useSheetStore.getState().undo();
  assert.deepEqual(sheet().recurrences, before.recurrences);
  assert.equal(sheet().rows.length, before.rows.length);
});

// ── pinned by the 0.6.5 mutation sweep ──────────────────────────────────────────────────────────

interface Read {
  pattern: Record<string, unknown>;
  notStarted: number;
  started: number;
  finished: number;
}

test("recurrence.read answers in the actions' own terms — each rhythm's fields, how it ends, and how many at each state", async () => {
  reset();
  const weekly = await weeklyMeeting(4);
  useSheetStore.getState().setCell(weekly.occurrences[0]!.rowId as never, col("percentCompleteDuration"), 1);
  useSheetStore.getState().setCell(weekly.occurrences[1]!.rowId as never, col("percentCompleteDuration"), 0.5);
  const w = ok<Read>(await conductor.dispatch("recurrence.read", { row: weekly.rowId }));
  assert.deepEqual(w.pattern, { every: "week", interval: 1, weekdays: ["monday"], start: "2026-11-02", count: 4, duration: "1d" });
  assert.deepEqual([w.notStarted, w.started, w.finished], [2, 1, 1]);
  const byDay = ok<{ rowId: string }>(
    await conductor.dispatch("recurrence.create", { name: "Valuation", every: "month", monthBy: "day", dayOfMonth: 2, start: "2026-11-02", until: "2027-01-31" }),
  );
  assert.deepEqual(ok<Read>(await conductor.dispatch("recurrence.read", { row: byDay.rowId })).pattern, {
    every: "month", interval: 1, monthBy: "day", dayOfMonth: 2, start: "2026-11-02", until: "2027-01-31", duration: "1d",
  });
  const byWeekday = ok<{ rowId: string }>(
    await conductor.dispatch("recurrence.create", { name: "Board", every: "month", nth: "second", weekday: "tuesday", start: "2026-11-02", count: 2 }),
  );
  assert.deepEqual(ok<Read>(await conductor.dispatch("recurrence.read", { row: byWeekday.rowId })).pattern, {
    every: "month", interval: 1, monthBy: "weekday", nth: "second", weekday: "tuesday", start: "2026-11-02", count: 2, duration: "1d",
  });
});

test("recurrence.create's defaults: a week with no days falls on the start's weekday, a month on the start's date — or on its weekday when one is named", async () => {
  reset();
  const read = async (params: Record<string, unknown>) => {
    const made = ok<{ rowId: string }>(await conductor.dispatch("recurrence.create", { name: "R", count: 2, ...params }));
    return ok<Read>(await conductor.dispatch("recurrence.read", { row: made.rowId })).pattern;
  };
  assert.deepEqual((await read({ every: "week", start: "2026-11-04" })).weekdays, ["wednesday"], "Wednesday 4 Nov");
  const monthly = await read({ every: "month", start: "2026-11-17" });
  assert.equal(monthly.monthBy, "day");
  assert.equal(monthly.dayOfMonth, 17);
  const nthOnly = await read({ every: "month", nth: "second", start: "2026-11-17" });
  assert.equal(nthOnly.monthBy, "weekday", "naming an nth means the nth weekday");
  // Named fields are taken as given.
  const given = await read({ every: "month", dayOfMonth: 20, start: "2026-11-17", duration: "2d" });
  assert.equal(given.dayOfMonth, 20);
  assert.equal(given.duration, "2d");
});

test("recurrence.edit that moves only the START keeps the day of the month — defaults are for a NEW pattern", async () => {
  reset();
  const made = ok<{ rowId: string }>(
    await conductor.dispatch("recurrence.create", { name: "Valuation", every: "month", monthBy: "day", dayOfMonth: 2, start: "2026-11-02", count: 2 }),
  );
  await conductor.dispatch("recurrence.edit", { row: made.rowId, start: "2026-12-15" });
  const after = ok<Read>(await conductor.dispatch("recurrence.read", { row: made.rowId }));
  assert.equal(after.pattern.dayOfMonth, 2);
  assert.equal(after.pattern.start, "2026-12-15", "control: the start did move");
});

test("recurrence.preview gives the dates without inserting anything", async () => {
  reset();
  const rows = sheet().rows.length;
  const r = ok<{ dates: string[]; description: string }>(
    await conductor.dispatch("recurrence.preview", { every: "day", start: "2026-11-05", count: 3 }),
  );
  assert.deepEqual(r.dates, ["2026-11-05", "2026-11-06", "2026-11-10"]);
  assert.equal(sheet().rows.length, rows);
});

test("⛔ a duplicated recurring task opens folded, as a new one does — and no existing row's fold changes", async () => {
  const slab = reset();
  const v = await weeklyMeeting(3);
  // The person opened the original; an unrelated row is folded. Both must stay exactly so.
  useSheetStore.getState().setCollapsed(new Set([slab as never]));
  const depth = useSheetStore.getState().past.length;
  const r = ok<{ rows: string[] }>(await conductor.dispatch("rows.duplicate", { rows: [v.rowId] }));
  const copy = r.rows[0]!;
  const folded = useSheetStore.getState().view.collapsed;
  assert.ok(folded.has(copy as never), "the copy is folded");
  assert.ok(!folded.has(v.rowId as never), "the original stays open");
  assert.ok(folded.has(slab as never), "an unrelated fold is kept");
  assert.equal(folded.size, 2, "nothing else is folded — not the copied occurrences");
  assert.equal(useSheetStore.getState().past.length, depth + 1, "still one undo step");
});

test("duplicating an ordinary task folds nothing", async () => {
  const slab = reset();
  const before = useSheetStore.getState().view;
  ok(await conductor.dispatch("rows.duplicate", { rows: [slab] }));
  assert.equal(useSheetStore.getState().view.collapsed, before.collapsed);
});
