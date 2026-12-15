/**
 * Levelling you approve (0.6.6) — the engine half: what the review reads.
 *
 * The claims: a proposal and a selection change nothing; each move can be taken or left and the
 * figures follow; the delay is in WORKING days on the row's own calendar (leave included); the
 * finish impact is per move and per selection; occurrences of a recurring task and rows with a
 * constraint somebody set keep their dates; one conflict nothing can fix does not stop the rest,
 * and every unresolved day says why; "Level selected tasks" moves only those.
 *
 * ⚠ Every fixture asserts it really over-allocates (or really would have moved the wrong row)
 * before the claim is checked — `levelling.test.ts`'s vacuous-fixture rule.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyLevelling,
  evaluateLevellingSelection,
  heldRows,
  levellingBasis,
  proposeLevelling,
  rankRowsToMove,
} from "./levelling";
import { scheduleSheet } from "./bridge";
import { overAllocations, scheduleLoad } from "./allocation";
import { createScheduleSheet, appendRow } from "../model/factory";
import { ResourceSchema, type Resource } from "../model/resource";
import { AssignmentSchema, type AssignmentsByRow } from "../model/assignment";
import { ResourceCalendarSchema } from "../model/resourceCalendar";
import { planCreateRecurring, RecurrencePatternSchema } from "../model/recurrence";
import { newId } from "../model/ids";
import type { Row, Sheet } from "../model";

const mason: Resource = ResourceSchema.parse({ id: "res_mason", kind: "person", name: "A. Mason" });
const POOL = [mason];
const assign = (units?: number) =>
  AssignmentSchema.parse({ id: newId("assignment"), resourceId: mason.id, ...(units !== undefined ? { units } : {}) });

type Spec = { name: string; dur: string; assigned?: boolean; units?: number; after?: string; constraint?: [string, string] };

/** Rows by name, in order; `after` is an FS predecessor by name. Starts Mon 5 Jan 2026. */
function programme(specs: Spec[], extra: Partial<Sheet> = {}) {
  const base = createScheduleSheet("Programme");
  const col = (sys: string) => base.columns.find((c) => c.system === sys)!.id;
  const rows: Row[] = [];
  const ids: Record<string, string> = {};
  const assignments: AssignmentsByRow = {};
  for (const s of specs) {
    const cells: Record<string, unknown> = { [base.columns[0].id]: s.name, [col("duration")]: s.dur };
    if (s.constraint) {
      cells[col("constraint")] = s.constraint[0];
      cells[col("constraintDate")] = s.constraint[1];
    }
    const r = appendRow(rows, cells);
    rows.push(r);
    ids[s.name] = String(r.id);
    if (s.assigned) assignments[String(r.id)] = [assign(s.units)];
  }
  for (const s of specs) {
    if (s.after) rows.find((r) => String(r.id) === ids[s.name])!.cells[col("predecessors")] = [`${ids[s.after]}:FS:0`];
  }
  const sheet: Sheet = { ...base, rows, resourcingEnabled: true, assignments, ...extra };
  return { sheet, ids, assignments };
}

function assertOver(sheet: Sheet, assignments: AssignmentsByRow = sheet.assignments) {
  const over = overAllocations(scheduleLoad(scheduleSheet(sheet)!, assignments, POOL));
  assert.ok(over.length > 0, "fixture does not over-allocate, so the test cannot fail");
  return over;
}

// ── nothing changes until applied ────────────────────────────────────────────

test("⛔ proposing, and evaluating a selection, change nothing — the sheet is byte-identical", () => {
  const { sheet, assignments } = programme([
    { name: "A", dur: "5d", assigned: true },
    { name: "B", dur: "5d", assigned: true },
    { name: "C", dur: "5d", assigned: true },
  ]);
  assertOver(sheet);
  const before = JSON.stringify(sheet);
  const p = proposeLevelling(sheet, assignments, POOL, { withinFloatOnly: false });
  assert.ok(p.moves.length >= 2, "fixture: there is something to accept");
  evaluateLevellingSelection(sheet, assignments, POOL, p, [p.moves[0].rowId]);
  evaluateLevellingSelection(sheet, assignments, POOL, p, p.moves.map((m) => m.rowId));
  assert.equal(JSON.stringify(sheet), before, "the proposal or the selection wrote into the sheet");
});

// ── accept or reject, move by move ───────────────────────────────────────────

test("⛔ accepting ONE move: only it (and what it pushes) changes, the finish follows, and the left-out move is named", () => {
  const { sheet, assignments } = programme([
    { name: "A", dur: "5d", assigned: true },
    { name: "B", dur: "5d", assigned: true },
    { name: "C", dur: "5d", assigned: true },
  ]);
  assertOver(sheet);
  const p = proposeLevelling(sheet, assignments, POOL, { withinFloatOnly: false });
  assert.equal(p.moves.length, 2, "two of the three give");
  assert.deepEqual(p.unresolved, [], "and the whole proposal clears it");
  const [first, second] = p.moves;

  const all = evaluateLevellingSelection(sheet, assignments, POOL, p, p.moves.map((m) => m.rowId));
  assert.deepEqual(all.projectFinish, p.projectFinish, "everything ticked is the proposal's own finish");
  assert.deepEqual(all.remaining, []);

  const none = evaluateLevellingSelection(sheet, assignments, POOL, p, []);
  assert.equal(none.projectFinish.deltaWorkingDays, 0, "nothing ticked moves nothing");
  assert.deepEqual(none.changed, []);
  assert.ok(none.remaining.length > 0, "and leaves the clash");

  const one = evaluateLevellingSelection(sheet, assignments, POOL, p, [second.rowId]);
  assert.deepEqual(one.accepted, [second.rowId]);
  assert.deepEqual(one.changed.map((c) => c.rowId), [second.rowId], "only the ticked row moves");
  assert.equal(one.changed[0].after.start, second.after.start, "to where the proposal put it");
  assert.ok(
    one.projectFinish.deltaWorkingDays < p.projectFinish.deltaWorkingDays,
    `leaving a move out pulls the finish back (${one.projectFinish.deltaWorkingDays} vs ${p.projectFinish.deltaWorkingDays})`,
  );
  assert.ok(one.remaining.length > 0, "the clash the left-out move resolves is still there");
  assert.ok(one.remaining.every((d) => d.reason === "rejected"), "and is put down to the person's choice, not to levelling");
  assert.match(one.remaining[0].why, new RegExp(`“${first.name}”`), "naming the move that was left out");
});

test("⛔ a left-out move is named on ITS OWN clash — not on another week's that a different move resolves", () => {
  const { sheet, assignments, ids } = programme([
    { name: "Dig", dur: "5d", assigned: true },
    { name: "Drain", dur: "5d", assigned: true },
    { name: "Wait", dur: "10d" },
    { name: "Frame", dur: "5d", assigned: true, after: "Wait" },
    { name: "Clad", dur: "5d", assigned: true, after: "Wait" },
  ]);
  const p = proposeLevelling(sheet, assignments, POOL, { withinFloatOnly: false });
  assert.equal(p.moves.length, 2, "fixture: one move in week 1, one in week 3");
  const early = p.moves.find((m) => [ids.Dig, ids.Drain].includes(m.rowId))!;
  const late = p.moves.find((m) => [ids.Frame, ids.Clad].includes(m.rowId))!;
  assert.ok(early && late);
  const none = evaluateLevellingSelection(sheet, assignments, POOL, p, []);
  const week1 = none.remaining.filter((d) => d.date < "2026-01-12");
  const week3 = none.remaining.filter((d) => d.date >= "2026-01-19");
  assert.ok(week1.length > 0 && week3.length > 0, "fixture: both clashes are left");
  for (const d of week1) assert.match(d.why, new RegExp(`“${early.name}”`));
  for (const d of week3) assert.match(d.why, new RegExp(`“${late.name}”`), "week 3 names week 3's move");
});

// ── finish impact ────────────────────────────────────────────────────────────

test("⛔ finish impact: a move inside float costs the finish nothing; one past it says how much, per move and in working days", () => {
  // Row 1 carries exactly five days of float; the move costs exactly five.
  const inside = programme([
    { name: "A", dur: "5d", assigned: true },
    { name: "B", dur: "5d", assigned: true },
    { name: "C", dur: "5d", after: "A" },
  ]);
  assertOver(inside.sheet);
  const p1 = proposeLevelling(inside.sheet, inside.assignments, POOL, {});
  assert.equal(p1.moves.length, 1);
  assert.equal(p1.moves[0].withinFloat, true);
  assert.equal(p1.moves[0].floatBefore, 5, "its float before, in working days");
  assert.equal(p1.moves[0].finishImpactDays, 0, "inside float, the finish does not move");
  assert.equal(p1.projectFinish.deltaWorkingDays, 0);

  const past = programme([
    { name: "A", dur: "5d", assigned: true },
    { name: "B", dur: "5d", assigned: true },
  ]);
  const p2 = proposeLevelling(past.sheet, past.assignments, POOL, { withinFloatOnly: false });
  assert.equal(p2.moves.length, 1);
  assert.equal(p2.moves[0].withinFloat, false);
  assert.equal(p2.moves[0].finishImpactDays, 5, "on its own it moves the finish a working week");
  assert.equal(p2.projectFinish.deltaWorkingDays, 5, "five WORKING days");
  assert.equal(p2.projectFinish.deltaDays, 7, "which is seven calendar days — the two are different numbers");
});

// ── the delay a person reads ─────────────────────────────────────────────────

test("⛔ the delay is in WORKING days: a move across a weekend says 8, not the 10 calendar days", () => {
  const { sheet, assignments, ids } = programme([
    { name: "Blockwork", dur: "8d", assigned: true },
    { name: "Render", dur: "8d", assigned: true },
  ]);
  assertOver(sheet);
  const p = proposeLevelling(sheet, assignments, POOL, { withinFloatOnly: false });
  assert.equal(p.moves.length, 1);
  const m = p.moves[0];
  assert.ok([ids.Blockwork, ids.Render].includes(m.rowId));
  assert.deepEqual([m.before.start, m.after.start], ["2026-01-05", "2026-01-15"], "fixture: Mon 5 to Thu 15 January");
  assert.equal(m.delayWorkingDays, 8, "eight working days later");
  assert.equal(m.delayDays, 10, "the calendar-day figure is the other number");
});

test("⛔ calendars and leave: a person's leave is skipped by the move, and the delay is counted on THEIR calendar", () => {
  const alice = ResourceSchema.parse({ id: "res_alice", kind: "person", name: "Alice" });
  const base = createScheduleSheet("Leave");
  const col = (sys: string) => base.columns.find((c) => c.system === sys)!.id;
  const rows: Row[] = [];
  const a = appendRow(rows, { [base.columns[0].id]: "Survey", [col("duration")]: "2d" });
  rows.push(a);
  const b = appendRow(rows, { [base.columns[0].id]: "Setting out", [col("duration")]: "2d" });
  rows.push(b);
  const sheet: Sheet = {
    ...base,
    schedule: { ...base.schedule, projectStart: "2026-03-02" },
    rows,
    resourcingEnabled: true,
    assignments: {
      [String(a.id)]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: alice.id })],
      [String(b.id)]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: alice.id })],
    },
    // Wednesday and Thursday off.
    resourceCalendars: {
      [alice.id]: ResourceCalendarSchema.parse({
        exceptions: [
          { date: "2026-03-04", working: false },
          { date: "2026-03-05", working: false },
        ],
      }),
    },
  };
  const p = proposeLevelling(sheet, sheet.assignments, [alice], { withinFloatOnly: false });
  assert.equal(p.blocked, undefined, String(p.blocked));
  assert.equal(p.moves.length, 1, "one of the two gives");
  const m = p.moves[0];
  assert.equal(m.before.start, "2026-03-02");
  assert.equal(m.after.start, "2026-03-06", "lands on the Friday — her Wednesday and Thursday are leave");
  assert.equal(m.delayWorkingDays, 2, "two of HER working days later; on the project's calendar it would be four");
  assert.deepEqual(p.unresolved, [], "and nothing is left booked on her leave");
});

// ── what levelling never moves ───────────────────────────────────────────────

/** A 5-day task and a weekly recurring task on Mondays, both on the same person. */
function withOccurrences(secondSeries: boolean) {
  const { sheet } = programme([{ name: "Pour", dur: "5d", assigned: !secondSeries }]);
  let s = sheet;
  const series: string[][] = [];
  for (const name of secondSeries ? ["Site meeting", "Safety walk"] : ["Site meeting"]) {
    const made = planCreateRecurring(s, {
      name,
      pattern: RecurrencePatternSchema.parse({ every: "week", weekdays: [1], start: "2026-01-05", count: 4 }),
    });
    assert.ok(!("error" in made), "fixture: the recurring task is created");
    s = made.sheet;
    series.push(made.occurrences.map((o) => String(o.rowId)));
  }
  const assignments: AssignmentsByRow = { ...s.assignments };
  for (const list of series) for (const id of list) assignments[id] = [assign()];
  return { sheet: { ...s, assignments }, assignments, series };
}

test("⛔ an occurrence of a recurring task keeps its date — the other task moves round it, even where float would pick the occurrence", () => {
  const { sheet, assignments, series } = withOccurrences(false);
  const pour = sheet.rows.find((r) => r.cells[sheet.columns[0].id] === "Pour")!;
  const result = scheduleSheet(sheet)!;
  const over = assertOver(sheet, assignments);
  const monday = over.find((o) => o.date === "2026-01-05");
  assert.ok(monday, "fixture: Monday 5 January is over-booked");
  // The control: by float ALONE the occurrence would give — it has more float than the task.
  const plain = rankRowsToMove(sheet, result, monday.rowIds);
  assert.equal(plain.ranked[0], series[0][0], "fixture: without the rule, the occurrence is the one float would move");

  const p = proposeLevelling(sheet, assignments, POOL, { withinFloatOnly: false });
  assert.ok(p.moves.length >= 1);
  assert.deepEqual(p.moves.map((m) => m.rowId), [String(pour.id)], "the task moved, and no occurrence did");
  assert.ok(heldRows(sheet).get(series[0][0])?.reason === "occurrence");
});

test("⛔ a day booked only by occurrences is left as it is — and says the occurrences keep their dates", () => {
  const { sheet, assignments } = withOccurrences(true);
  assertOver(sheet, assignments);
  const p = proposeLevelling(sheet, assignments, POOL, { withinFloatOnly: false });
  assert.deepEqual(p.moves, [], "an occurrence was moved");
  assert.ok(p.unresolved.length > 0, "and the clash is named, not dropped");
  for (const d of p.unresolved) {
    assert.equal(d.reason, "occurrence");
    assert.match(d.why, /occurrence of a recurring task, which keeps its date/);
  }
});

test("⛔ a row with a constraint somebody set (finish no earlier than) is not moved — levelling would overwrite it", () => {
  const { sheet, assignments, ids } = programme([
    { name: "Crane lift", dur: "5d", assigned: true, constraint: ["finishNoEarlierThan", "2026-01-09"] },
    { name: "Scaffold", dur: "5d", assigned: true },
    { name: "Snag", dur: "5d", after: "Scaffold" },
  ]);
  const result = scheduleSheet(sheet)!;
  const monday = assertOver(sheet).find((o) => o.date === "2026-01-05")!;
  // The control: by float alone the constrained row is the one that gives.
  assert.equal(rankRowsToMove(sheet, result, monday.rowIds).ranked[0], ids["Crane lift"], "fixture: float would move the constrained row");
  const held = rankRowsToMove(sheet, result, monday.rowIds, undefined, heldRows(sheet));
  assert.deepEqual(held.excluded, [{ rowId: ids["Crane lift"], reason: "constrained", detail: "Finish no earlier than" }]);

  const p = proposeLevelling(sheet, assignments, POOL, { withinFloatOnly: false });
  assert.deepEqual(p.moves.map((m) => m.rowId), [ids.Scaffold], "the unconstrained row gave");
});

// ── one conflict nothing can fix does not stop the rest ──────────────────────

test("⛔ a day nothing can fix is set aside WITH ITS REASON, and the clash after it is still levelled", () => {
  const { sheet, assignments, ids } = programme([
    // Week 1: one task asking 150% of the person on its own — no move helps.
    { name: "Heavy lift", dur: "3d", assigned: true, units: 150 },
    { name: "Wait", dur: "10d" },
    // Week 3: two tasks clashing — one move clears it.
    { name: "Fit out", dur: "3d", assigned: true, after: "Wait" },
    { name: "Decorate", dur: "3d", assigned: true, after: "Wait" },
  ]);
  const over = assertOver(sheet);
  assert.equal(over[0].date, "2026-01-05", "fixture: the FIRST over-booked day is the one nothing can fix");
  const p = proposeLevelling(sheet, assignments, POOL, { withinFloatOnly: false });
  assert.equal(p.moves.length, 1, "the later clash was still levelled");
  assert.ok([ids["Fit out"], ids.Decorate].includes(p.moves[0].rowId));
  assert.equal(p.unresolved.length, 3, "Heavy lift's three days are left");
  for (const d of p.unresolved) {
    assert.equal(d.reason, "alone");
    assert.match(d.why, /Only “Heavy lift” needs A\. Mason that day, and it asks for 150% of 100% on its own/);
  }
});

test("⛔ within float only (the default): a clash only the finish could pay for is left, saying so and how to choose otherwise", () => {
  const { sheet, assignments } = programme([
    { name: "Pour slab", dur: "5d", assigned: true },
    { name: "Strip formwork", dur: "5d", assigned: true },
  ]);
  assertOver(sheet);
  const p = proposeLevelling(sheet, assignments, POOL, {});
  assert.deepEqual(p.moves, []);
  assert.ok(p.unresolved.length > 0);
  for (const d of p.unresolved) {
    assert.equal(d.reason, "float");
    assert.match(d.why, /would take 5 working days, and it has no float — so the finish would move/);
    assert.match(d.why, /Let the finish date move/);
  }
});

test("⛔ within float: when the row that should give cannot fit its float, the next that CAN is moved instead of giving up", () => {
  /**
   * "Pour" (Mon–Fri, 3 days of float, blank priority — so it gives first) and "Inspect" (Friday
   * only, priority 1) clash on the Friday. Pour clearing it would take five working days, past its
   * float; Inspect clearing it takes one, inside its own. ⚠ Until 0.6.6 the first row's refusal
   * ended the run, so nothing moved.
   */
  const base = createScheduleSheet("Programme");
  const col = (sys: string) => base.columns.find((c) => c.system === sys)!.id;
  const priority = { ...base.columns[0], id: "col_priority" as never, name: "Priority", type: "number" as const, system: undefined };
  const rows: Row[] = [];
  const add = (cells: Record<string, unknown>) => {
    const r = appendRow(rows, cells);
    rows.push(r);
    return String(r.id);
  };
  add({ [base.columns[0].id]: "Long", [col("duration")]: "8d" });
  const pour = add({ [base.columns[0].id]: "Pour", [col("duration")]: "5d" });
  const inspect = add({
    [base.columns[0].id]: "Inspect",
    [col("duration")]: "1d",
    [col("constraint")]: "startNoEarlierThan",
    [col("constraintDate")]: "2026-01-09",
    col_priority: 1,
  });
  const sheet: Sheet = {
    ...base,
    columns: [...base.columns, priority as never],
    rows,
    resourcingEnabled: true,
    assignments: { [pour]: [assign()], [inspect]: [assign()] },
  };
  const result = scheduleSheet(sheet)!;
  assert.equal(result.tasks.get(pour)!.totalFloat, 3, "fixture: Pour has three days of float");
  const friday = assertOver(sheet).find((o) => o.date === "2026-01-09")!;
  assert.ok(friday, "fixture: Friday 9 January is over-booked");
  assert.equal(rankRowsToMove(sheet, result, friday.rowIds, "col_priority").ranked[0], pour, "fixture: Pour is the row that gives first");

  const p = proposeLevelling(sheet, sheet.assignments, POOL, { priorityColumnId: "col_priority" });
  assert.deepEqual(p.moves.map((m) => m.rowId), [inspect], "Inspect, whose move fits, was moved");
  assert.equal(p.moves[0].delayWorkingDays, 1);
  assert.equal(p.projectFinish.deltaWorkingDays, 0, "inside float: the finish holds");
  assert.deepEqual(p.unresolved, []);
});

test("⛔ within float counts WORKING days: a clash run across a weekend fits four days of float, though it spans six calendar days", () => {
  // Both rows run Thu 8 – Tue 13 January (four working days over a weekend), and each has exactly
  // four days of float to "Long", which finishes Mon 19 January.
  const { sheet, assignments } = programme([
    { name: "Long", dur: "11d" },
    { name: "Frame", dur: "4d", assigned: true, constraint: ["startNoEarlierThan", "2026-01-08"] },
    { name: "Clad", dur: "4d", assigned: true, constraint: ["startNoEarlierThan", "2026-01-08"] },
  ]);
  const result = scheduleSheet(sheet)!;
  const ids = [...result.tasks.keys()].filter((id) => sheet.assignments[id]);
  for (const id of ids) {
    const t = result.tasks.get(id)!;
    assert.deepEqual([t.start, t.finish, t.totalFloat], ["2026-01-08", "2026-01-13", 4], "fixture: Thu to Tue with four days of float");
  }
  assertOver(sheet);
  const p = proposeLevelling(sheet, assignments, POOL, {});
  assert.equal(p.moves.length, 1, "four working days fit four days of float — six calendar days would not");
  assert.equal(p.moves[0].delayWorkingDays, 4);
  assert.equal(p.moves[0].withinFloat, true);
  assert.equal(p.projectFinish.deltaWorkingDays, 0, "and the finish holds");
  assert.deepEqual(p.unresolved, []);
});

// ── Level selected tasks ─────────────────────────────────────────────────────

test("⛔ rowIds: only the chosen tasks may move — and a choice that touches no clash proposes nothing", () => {
  const { sheet, assignments, ids } = programme([
    { name: "A", dur: "5d", assigned: true },
    { name: "B", dur: "5d", assigned: true },
    { name: "Elsewhere", dur: "5d" },
  ]);
  assertOver(sheet);
  const free = proposeLevelling(sheet, assignments, POOL, { withinFloatOnly: false });
  assert.equal(free.moves.length, 1);
  const picked = free.moves[0].rowId;
  const other = picked === ids.A ? ids.B : ids.A;

  const only = proposeLevelling(sheet, assignments, POOL, { withinFloatOnly: false, rowIds: [other] });
  assert.deepEqual(only.moves.map((m) => m.rowId), [other], "the chosen task gave, not the one levelling would have picked");

  const away = proposeLevelling(sheet, assignments, POOL, { withinFloatOnly: false, rowIds: [ids.Elsewhere] });
  assert.deepEqual(away.moves, []);
  assert.deepEqual(away.unresolved, [], "a clash the chosen tasks are not on is not this request's to report");
});

// ── basis ────────────────────────────────────────────────────────────────────

test("⚠ the basis fingerprints the moves: the same moves agree, a different date does not", () => {
  const m = { rowId: "r1", before: { start: "2026-01-05", finish: "2026-01-09" }, after: { start: "2026-01-12", finish: "2026-01-16" } };
  assert.equal(levellingBasis([m]), levellingBasis([{ ...m }]));
  assert.notEqual(levellingBasis([m]), levellingBasis([{ ...m, after: { ...m.after, start: "2026-01-13" } }]));
  assert.notEqual(levellingBasis([m]), levellingBasis([]));
  assert.match(levellingBasis([m]), /^[0-9a-f]{8}$/);
});

test("⚠ applying a proposal's moves leaves the sheet level — the selection's figures are the applied sheet's", () => {
  const { sheet, assignments } = programme([
    { name: "A", dur: "5d", assigned: true },
    { name: "B", dur: "5d", assigned: true },
    { name: "C", dur: "5d", assigned: true },
  ]);
  const p = proposeLevelling(sheet, assignments, POOL, { withinFloatOnly: false });
  const ids = p.moves.map((m) => m.rowId);
  const applied = scheduleSheet(applyLevelling(sheet, p.moves, ids))!;
  assert.equal(applied.projectFinish, evaluateLevellingSelection(sheet, assignments, POOL, p, ids).projectFinish.after);
  assert.deepEqual(overAllocations(scheduleLoad(applied, assignments, POOL)), []);
});
