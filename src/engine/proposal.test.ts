/**
 * Invariant 4's proposal mechanism.
 *
 * ⚠ The control that matters most here is that proposing APPLIES NOTHING. A
 * "proposal" that quietly mutated would satisfy every other assertion in this
 * file and defeat the entire point of the guard, so it is asserted directly
 * rather than assumed from the function being called pure.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRow, createScheduleSheet, demoSheet } from "../model/factory";
import { proposeDataDate } from "./proposal";
import { scheduleSheet } from "./bridge";

/** The demo programme starts 2026-01-05 and finishes 2026-02-03. */
const sheet = () => demoSheet();

test("⚠ proposing APPLIES NOTHING — the sheet is untouched", () => {
  // The whole point of the guard. Everything else here could pass while the
  // mechanism silently mutated.
  const s = sheet();
  const before = JSON.stringify(s);
  proposeDataDate(s, "2026-01-20");
  assert.equal(JSON.stringify(s), before, "proposing mutated the sheet");
});

test("a proposal echoes what was asked for, so an accepted diff is self-describing", () => {
  const p = proposeDataDate(sheet(), "2026-01-20");
  assert.equal(p.change.dataDate, "2026-01-20");
});

test("moving the data date into the programme re-forecasts, and the diff says which rows", () => {
  // §4.7 — the data date re-forecasts every in-progress row's remainder. This is
  // the movement `schedule.setDataDate` used to make with nothing shown.
  const p = proposeDataDate(sheet(), "2026-01-20");
  assert.equal(p.blocked, undefined);
  assert.ok(p.changes.length > 0, "moving the data date two weeks in moved nothing");
  for (const c of p.changes) {
    assert.ok(c.name && c.name !== "(unnamed)", "every change names its row");
    assert.notDeepEqual(c.before, c.after, "a change that changes nothing is not a change");
  }
});

test("⚠ the diff is ordered by how far a row moves, largest first", () => {
  // A forty-row diff is read from the top. The row that moved three weeks
  // matters more than the one that moved a day.
  const p = proposeDataDate(sheet(), "2026-01-20");
  const deltas = p.changes.map((c) => Math.abs(c.finishDeltaDays));
  assert.deepEqual(deltas, [...deltas].sort((a, b) => b - a));
});

test("the project finish is reported before and after — the number a programme is judged on", () => {
  const p = proposeDataDate(sheet(), "2026-01-20");
  assert.match(p.projectFinish.before, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(p.projectFinish.after, /^\d{4}-\d{2}-\d{2}$/);
  // The delta must agree with the two dates it claims to describe.
  const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
  assert.equal(p.projectFinish.deltaDays, days(p.projectFinish.before, p.projectFinish.after));
});

test("⚠ a proposal that moves nothing returns an EMPTY diff, not a failure", () => {
  // "Nothing moves" is a real answer, and a caller that got nothing back could
  // not tell it apart from an error.
  const s = sheet();
  const current = scheduleSheet(s)!;
  // The project's own start: before any work, so no remainder is re-forecast.
  // ⚠ `projectStart` is nullable on the model; this fixture always sets one.
  const p = proposeDataDate(s, s.schedule.projectStart!);
  assert.equal(p.blocked, undefined);
  assert.equal(p.changes.length, 0);
  assert.equal(p.unchangedCount, current.tasks.size, "every scheduled row accounted for");
});

test("⚠ every scheduled row is either changed or counted as unchanged", () => {
  // Invariant 8's habit: a diff that quietly dropped rows would understate what
  // accepting it does.
  const s = sheet();
  const p = proposeDataDate(s, "2026-01-20");
  const total = scheduleSheet({ ...s, schedule: { ...s.schedule, dataDate: "2026-01-20" } })!.tasks.size;
  assert.equal(p.changes.length + p.unchangedCount, total);
});

test("⚠ a cycle BLOCKS the proposal rather than returning an empty one", () => {
  // An empty change list reads as "nothing moves". A sheet whose logic cannot be
  // scheduled has to say so, or accepting a no-op diff looks safe.
  const s = sheet();
  const pred = s.columns.find((c) => c.system === "predecessors")!.id;
  // Point the first task back at the last one — a loop through the chain.
  const first = s.rows[1];
  const last = s.rows[s.rows.length - 1];
  first.cells[pred] = [`${last.id}:FS:0`];

  const p = proposeDataDate(s, "2026-01-20");
  assert.ok(p.blocked, "a cyclic sheet produced an unblocked proposal");
  assert.match(p.blocked!, /cycle/i);
  assert.equal(p.changes.length, 0);
});

/* -- three surviving mutants, 2026-09-17 ----------------------------------- */

/**
 * ⛔⛔ THE SWEEP RETURNED **3 OF 5** HERE — the richest yield of any file today.
 *
 * ```
 * :66  rows.find((r) => r.id === rowId)          → !==    the wrong row's name
 * :67  (nameCol && row?.cells[nameCol])          → ||     the COLUMN ID as a name
 * :78  b.start === a.start && b.finish === …     → ||     changes silently dropped
 * ```
 *
 * The tests above assert that the diff EXISTS, is ordered, and counts rows. None
 * asked what a row is CALLED, or whether a row that moved one end only appears at
 * all — and this is a proposal somebody accepts or rejects on what it says.
 */

test("⛔⛔ A CHANGED ROW IS NAMED, and named from its own row", () => {
  /*
   * `find(r => r.id !== rowId)` returns the FIRST row that is not this one, so
   * every entry in the diff gets the same wrong name — plausible, consistent and
   * wrong, which is the worst way for a proposal to be wrong.
   * ⚠ And `nameCol || row?.cells[nameCol]` short-circuits on the column ID, which
   * is truthy, so every row would be named `col_…`.
   */
  const s = sheet();
  const nameId = s.columns[0].id;
  const namesInSheet = new Set(s.rows.map((r) => String(r.cells[nameId] ?? "")));

  const p = proposeDataDate(s, "2026-01-20");
  assert.ok(p.changes.length > 1, "the control: more than one row moves, or 'each name differs' is free");

  for (const c of p.changes) {
    assert.ok(namesInSheet.has(c.name), `"${c.name}" is not a row name in this sheet`);
    assert.ok(!/^col_/.test(c.name), "⛔ a column id is not a name");
    assert.notEqual(c.name, "(unnamed)", "the demo rows all have names");
  }

  /*
   * ⛔⛔ THE DISCRIMINATOR: each name must belong to ITS OWN `rowId`.
   * ⚠ My first attempt asserted only that the names were not all identical, and
   * `find(r => r.id !== rowId)` survived it — it returns a DIFFERENT wrong row
   * each time, so the names vary while every one of them is somebody else's.
   * A test that checks the shape of an answer instead of the answer passes.
   */
  const nameById = new Map(s.rows.map((r) => [String(r.id), String(r.cells[nameId] ?? "")]));
  for (const c of p.changes) {
    assert.equal(
      c.name,
      nameById.get(String(c.rowId)),
      `⛔ the diff calls row ${c.rowId} "${c.name}", but that row is "${nameById.get(String(c.rowId))}"`,
    );
  }
});

test("⛔⛔ A ROW THAT MOVED AT ONE END ONLY IS STILL A CHANGE", () => {
  /*
   * `b.start === a.start && b.finish === a.finish` skips a row only when BOTH
   * ends held. With `||` it skips when EITHER held — so a row whose finish slipped
   * a week while its start stayed put vanishes from the diff, and the proposal
   * under-reports what accepting it would do.
   *
   * ⚠⚠ That is the dangerous direction for an accept/reject mechanism: somebody
   * approves a change believing fewer rows move than actually will.
   */
  /*
   * ⚠⚠ NOT the demo sheet. Measured: across three data dates it produces **zero**
   * one-end-only moves — every row shifts both ends together, which is exactly
   * the shape this mutation survives. A started activity is the real case: its
   * ACTUAL start is pinned while its remaining work re-forecasts.
   */
  const base = createScheduleSheet("pinned");
  const col = (sys: string) => base.columns.find((c) => c.system === sys)?.id ?? "";
  const n = base.columns[0].id;
  const s = {
    ...base,
    schedule: { ...base.schedule, dataDate: "2026-01-05" },
    rows: [
      createRow(
        { [n]: "Started", [col("duration")]: "10d", [col("actualStart")]: "2026-01-05", [col("percentCompleteDuration")]: 0.2 },
        null,
        "a0",
      ),
      createRow({ [n]: "Follows", [col("duration")]: "5d" }, null, "a1"),
    ],
  };
  const p = proposeDataDate(s, "2026-01-19");

  /*
   * ⚠ `DateChange` carries `before`/`after` for BOTH ends, so "one end only" is
   * read off those rather than from a delta field that does not exist.
   */
  const oneEndOnly = p.changes.filter(
    (c) => (c.before.start === c.after.start) !== (c.before.finish === c.after.finish),
  );
  assert.ok(
    oneEndOnly.length > 0,
    `the fixture must contain a row that moved at one end only — found ${oneEndOnly.length} of ${p.changes.length}`,
  );

  // ⚠ And the totals must still add up, or a dropped row hides in the arithmetic.
  const scheduled = scheduleSheet(s)!.tasks.size;
  assert.equal(
    p.changes.length + p.unchangedCount,
    scheduled,
    "every scheduled row is either in the diff or counted as unchanged",
  );
});
