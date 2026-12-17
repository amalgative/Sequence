import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../model/factory";
import { findSystemColumn, SCHEDULE_SYSTEM_COLUMNS } from "../model/column";
import { makeValueReader } from "../model/formatting";
import { fromDayIndex, toDayIndex } from "../model/dates";
import { AutomationRuleSchema, AutomationRunSchema, clockOf, trimRuns, type AutomationRule } from "../model/automation";
import type { Sheet } from "../model";
import { coerce } from "../model/coerce";
import { scheduleSheet } from "./bridge";
import {
  DATE_MOVING_SYSTEM_COLUMNS,
  conditionsMatch,
  dateReachedRows,
  dryRunAutomationRule,
  editEvent,
  findLoop,
  hasConditions,
  isEmptyEvent,
  LOCAL_CLOCK,
  placeholderValue,
  loopSentence,
  qualityTriggered,
  recurringOccurrences,
  ruleProblems,
  rowsTriggered,
  UTC_CLOCK,
  workingDayOf,
  writesOf,
  type EditEvent,
} from "./automation";
import type { ScheduleResult } from "./schedule/types";
import { createColumn } from "../model/factory";
import { ReportSchema } from "../model/report";
import { DashboardSchema } from "../model/dashboard";
import { PackSchema } from "../model/pack";

/**
 * §11's pure half — what an edit was, which rows each trigger names, conditions over DERIVED values,
 * when a time-based rule comes due, and loops. Against the real demo programme and the real engine,
 * so "dates moved" is the engine's answer and not a hand-built one.
 */

const demo = (): Sheet => demoSheet();
const colOf = (s: Sheet, system: string) => findSystemColumn(s.columns, system as never)!;
const nameCol = (s: Sheet) => s.columns[0]!;
const rowNamed = (s: Sheet, name: string) => s.rows.find((r) => r.cells[nameCol(s).id] === name)!;
const withCell = (s: Sheet, rowId: string, columnId: string, value: unknown): Sheet => ({
  ...s,
  rows: s.rows.map((r) => (r.id === rowId ? { ...r, cells: { ...r.cells, [columnId]: value as never } } : r)),
});
const rule = (r: Record<string, unknown>): AutomationRule => AutomationRuleSchema.parse({ id: "aut_x", name: "X", actions: [{ kind: "lockRow" }], ...r });

/* ───────────────────────── triggers ───────────────────────── */

test("rowAdded names the new row and nothing else", () => {
  const before = demo();
  const added = { id: "row_new1" as never, parentId: null, order: "zz", cells: {} };
  const after = { ...before, rows: [...before.rows, added] };
  const e = editEvent(before, after, null, null);
  assert.deepEqual(e.added, ["row_new1"]);
  assert.deepEqual(e.changes, [], "a new row is added, not changed");
  assert.deepEqual(rowsTriggered({ kind: "rowAdded" }, e, after).map((h) => h.rowId), ["row_new1"]);
  assert.deepEqual(rowsTriggered({ kind: "rowChanged", columnIds: [] }, e, after), [], "the control: an add is not a change");
});

test("rowChanged fires on any column, or only on the named ones", () => {
  const before = demo();
  const row = rowNamed(before, "Excavate");
  const budget = before.columns.find((c) => c.name === "Budget")!;
  const after = withCell(before, row.id, budget.id, 99);
  const e = editEvent(before, after, null, null);
  assert.deepEqual(rowsTriggered({ kind: "rowChanged", columnIds: [] }, e, after).map((h) => h.rowId), [row.id]);
  assert.deepEqual(rowsTriggered({ kind: "rowChanged", columnIds: [budget.id] }, e, after).map((h) => h.rowId), [row.id]);
  assert.deepEqual(rowsTriggered({ kind: "rowChanged", columnIds: [colOf(before, "owner").id] }, e, after), [], "a named column that did not change does not fire");
});

test("valueChanged honours TO and FROM, case-insensitively like the filter's `equals`", () => {
  const before = demo();
  const row = rowNamed(before, "Excavate");
  const owner = colOf(before, "owner");
  const mid = withCell(before, row.id, owner.id, "Ann");
  const after = withCell(mid, row.id, owner.id, "Bob");
  const e = editEvent(mid, after, null, null);
  const fire = (from: string | null, to: string | null) => rowsTriggered({ kind: "valueChanged", columnId: owner.id, from, to }, e, after).length;
  assert.equal(fire(null, "bob"), 1, "to Bob");
  assert.equal(fire("ANN", null), 1, "from Ann");
  assert.equal(fire("Ann", "Bob"), 1, "from Ann to Bob");
  assert.equal(fire(null, "Carol"), 0, "not to Carol");
  assert.equal(fire("Bob", null), 0, "not from Bob");
  assert.match(rowsTriggered({ kind: "valueChanged", columnId: owner.id, from: null, to: null }, e, after)[0]!.why, /Owner changed from Ann to Bob on Excavate/);
});

test("⛔ datesMoved reads the ENGINE's result before and after — more than N, not N", () => {
  const before = demo();
  const excavate = rowNamed(before, "Excavate");
  const after = withCell(before, excavate.id, colOf(before, "duration").id, "10d"); // 5d → 10d pushes successors
  const e = editEvent(before, after, scheduleSheet(before), scheduleSheet(after));
  const pour = rowNamed(after, "Pour slab");
  const moved = e.moves.find((m) => m.rowId === pour.id);
  assert.ok(moved && moved.finishDays > 0, "the successor's finish moved later");
  const days = moved!.finishDays;
  const hits = (n: number, measure: "start" | "finish" | "either") => rowsTriggered({ kind: "datesMoved", days: n, measure }, e, after).some((h) => h.rowId === pour.id);
  assert.equal(hits(days - 1, "finish"), true, "moved by more than days-1");
  assert.equal(hits(days, "finish"), false, "⚠ by EXACTLY N is not MORE than N");
  assert.equal(hits(days - 1, "either"), true);
  assert.deepEqual(e.changes.map((c) => c.rowId), [excavate.id], "only the edited cell is a CHANGE; the moves are moves");
});

test("qualityCheck: fires on a failing check and acts on the rows it names; not when it passes", () => {
  const checks = [
    { ref: "M3", status: "fail", rows: ["row_a", "row_b"] },
    { ref: "7", status: "pass", rows: [] },
  ];
  assert.deepEqual(qualityTriggered({ kind: "qualityCheck", check: "M3", onlyWhenFailing: true }, checks)?.rows, ["row_a", "row_b"]);
  assert.equal(qualityTriggered({ kind: "qualityCheck", check: "7", onlyWhenFailing: true }, checks), null, "a passing check does not fire");
  assert.deepEqual(qualityTriggered({ kind: "qualityCheck", check: "7", onlyWhenFailing: false }, checks)?.rows, [], "fires on completion, with no rows of its own");
});

/* ───────────────────────── time ───────────────────────── */

const at = (date: string, hhmm = "00:00") => UTC_CLOCK.fromLocal(toDayIndex(date), Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)));
const days = (ms: number[]) => ms.map((m) => `${fromDayIndex(UTC_CLOCK.toLocal(m).day)} ${UTC_CLOCK.toLocal(m).minute}`);

test("recurring daily: every occurrence in (since, now], at the rule's time", () => {
  const t = { kind: "recurring" as const, every: "day" as const, weekday: 1, dayOfMonth: 1, time: "08:00", workingDaysOnly: false };
  // 2026-03-02 is a Monday.
  const occ = recurringOccurrences(t, at("2026-03-02", "09:00"), at("2026-03-05", "08:00"), UTC_CLOCK);
  assert.deepEqual(days(occ), ["2026-03-03 480", "2026-03-04 480", "2026-03-05 480"], "⚠ the 2nd's 08:00 was before `since`; the 5th's is exactly `now` and counts");
  // ⚠ An occurrence AT `since` was handled by the check that set `since` — the timer ticked at 08:00.
  assert.deepEqual(days(recurringOccurrences(t, at("2026-03-02", "08:00"), at("2026-03-03", "08:00"), UTC_CLOCK)), ["2026-03-03 480"], "never twice");
});

test("⚠ working days only uses the SCHEDULE's calendar — daily skips, weekly and monthly move forward", () => {
  const cal = workingDayOf({ workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"], exceptions: [{ date: "2026-03-04", working: false }] });
  const daily = recurringOccurrences({ kind: "recurring", every: "day", weekday: 1, dayOfMonth: 1, time: "08:00", workingDaysOnly: true }, at("2026-03-02"), at("2026-03-09", "23:00"), UTC_CLOCK, cal);
  assert.deepEqual(days(daily).map((d) => d.slice(0, 10)), ["2026-03-02", "2026-03-03", "2026-03-05", "2026-03-06", "2026-03-09"], "the 4th is a shutdown and the weekend is not worked");
  // The 1st of March 2026 is a Sunday: a monthly rule on the 1st runs on Monday the 2nd.
  const monthly = recurringOccurrences({ kind: "recurring", every: "month", weekday: 1, dayOfMonth: 1, time: "08:00", workingDaysOnly: true }, at("2026-02-20"), at("2026-03-10"), UTC_CLOCK, cal);
  assert.deepEqual(days(monthly).map((d) => d.slice(0, 10)), ["2026-03-02"]);
  // The control: without working days only, it is the Sunday itself.
  const plain = recurringOccurrences({ kind: "recurring", every: "month", weekday: 1, dayOfMonth: 1, time: "08:00", workingDaysOnly: false }, at("2026-02-20"), at("2026-03-10"), UTC_CLOCK, cal);
  assert.deepEqual(days(plain).map((d) => d.slice(0, 10)), ["2026-03-01"]);
  // Weekly on a Wednesday, the shutdown week: moved to Thursday.
  const weekly = recurringOccurrences({ kind: "recurring", every: "week", weekday: 3, dayOfMonth: 1, time: "08:00", workingDaysOnly: true }, at("2026-03-01"), at("2026-03-12"), UTC_CLOCK, cal);
  assert.deepEqual(days(weekly).map((d) => d.slice(0, 10)), ["2026-03-05", "2026-03-11"]);
});

test("monthly on the 31st runs on a short month's last day", () => {
  const occ = recurringOccurrences({ kind: "recurring", every: "month", weekday: 1, dayOfMonth: 31, time: "08:00", workingDaysOnly: false }, at("2026-02-01"), at("2026-04-01"), UTC_CLOCK);
  assert.deepEqual(days(occ).map((d) => d.slice(0, 10)), ["2026-02-28", "2026-03-31"]);
});

test("dateReached: the rows whose date (± offset, at the time) falls in the window — and only those", () => {
  const s = demo();
  const derived = scheduleSheet(s)!;
  const read = makeValueReader(s.columns, s.rows, derived);
  const finish = colOf(s, "finish");
  const pour = rowNamed(s, "Pour slab");
  const pourFinish = derived.tasks.get(pour.id)!.finish;
  const t = { kind: "dateReached" as const, columnId: finish.id, offsetDays: -2, time: "08:00" };
  const due = fromDayIndex(toDayIndex(pourFinish) - 2);
  const hit = (since: number, now: number) => dateReachedRows(t, [pour.id], read, since, now, UTC_CLOCK).map((d) => d.rowId);
  assert.deepEqual(hit(at(due, "07:00"), at(due, "09:00")), [pour.id], "two days before the ENGINE's finish, at 08:00");
  assert.deepEqual(hit(at(due, "08:00"), at(due, "09:00")), [], "⚠ already handled at `since` — never twice");
  assert.deepEqual(hit(at(due, "06:00"), at(due, "07:59")), [], "not yet");
});

/* ───────────────────────── conditions over derived values ───────────────────────── */

test("⛔ conditions read DERIVED values — float, criticality and variance — not the empty cells", () => {
  const s = demo();
  const derived = scheduleSheet(s)!;
  const excavate = rowNamed(s, "Excavate");
  const res = derived.tasks.get(excavate.id)!;
  const float = colOf(s, "totalFloat");
  const critical = colOf(s, "critical");
  const variance = colOf(s, "finishVariance");
  assert.equal(excavate.cells[float.id], undefined, "the control: no float is STORED on the row (A5)");
  // A baseline three days earlier than today's finish: the row is 3 days late.
  const baseline = { id: "bl1", name: "B", takenAt: "", takenBy: "", partial: false, rows: { [excavate.id]: { start: res.start, finish: fromDayIndex(res.finishDay - 3), durationDays: 5, cost: null } } };
  const read = makeValueReader(s.columns, s.rows, derived, baseline);
  const when = (column: string, op: string, value?: unknown) => ({ groups: [{ combinator: "and" as const, conditions: [{ columnId: column as never, op: op as never, value }] }], combinator: "and" as const });
  assert.equal(conditionsMatch(when(float.id, "lessThan", res.totalFloat! + 1), excavate.id, read), true);
  assert.equal(conditionsMatch(when(float.id, "lessThan", res.totalFloat), excavate.id, read), false);
  assert.equal(conditionsMatch(when(critical.id, "equals", String(res.critical)), excavate.id, read), true);
  assert.equal(conditionsMatch(when(variance.id, "greaterThan", 2), excavate.id, read), true, "finish variance is 3");
  assert.equal(conditionsMatch(when(variance.id, "greaterThan", 3), excavate.id, read), false);
});

test("AND/OR grouping: the outer combinator joins groups, each group its own", () => {
  const s = demo();
  const read = makeValueReader(s.columns, s.rows, scheduleSheet(s));
  const row = rowNamed(s, "Excavate").id;
  const yes = { combinator: "and" as const, conditions: [{ columnId: nameCol(s).id, op: "equals" as const, value: "Excavate" }] };
  const no = { combinator: "and" as const, conditions: [{ columnId: nameCol(s).id, op: "equals" as const, value: "Nothing" }] };
  assert.equal(conditionsMatch({ combinator: "or", groups: [no, yes] }, row, read), true);
  assert.equal(conditionsMatch({ combinator: "and", groups: [no, yes] }, row, read), false);
  assert.equal(conditionsMatch({ combinator: "and", groups: [{ ...no, combinator: "or", conditions: [...no.conditions, ...yes.conditions] }] }, row, read), true);
  assert.equal(conditionsMatch({ combinator: "and", groups: [] }, row, read), true, "no conditions: every triggering row");
});

/* ───────────────────────── loops (§11.5) ───────────────────────── */

test("⛔ a rule that sets what it watches is a loop, and the loop is SHOWN", () => {
  const s = demo();
  const owner = colOf(s, "owner");
  const self = rule({ id: "aut_self", name: "Stamp", trigger: { kind: "rowChanged" }, actions: [{ kind: "assignOwner", owner: "Ann" }] });
  const loop = findLoop([self], self.id, s.columns);
  assert.ok(loop, "a row change that writes the row is refused");
  assert.equal(loopSentence(loop!, s.columns), "“Stamp” sets Owner, which triggers “Stamp” again");
  // Narrowed to another column, it is not a loop.
  const narrowed = rule({ ...self, trigger: { kind: "rowChanged", columnIds: [colOf(s, "duration").id] } });
  assert.equal(findLoop([narrowed], narrowed.id, s.columns), null);
  // ⚠ Setting the very value it fires on is a no-op against itself.
  const idempotent = rule({ id: "aut_i", name: "I", trigger: { kind: "valueChanged", columnId: owner.id, to: "Ann" }, actions: [{ kind: "assignOwner", owner: "Ann" }] });
  assert.equal(findLoop([idempotent], idempotent.id, s.columns), null);
});

test("⛔ a loop through ANOTHER rule is found, named in order — and a disabled partner is not a loop", () => {
  const s = demo();
  const owner = colOf(s, "owner");
  const budget = s.columns.find((c) => c.name === "Budget")!;
  const a = rule({ id: "aut_a", name: "A", trigger: { kind: "valueChanged", columnId: owner.id }, actions: [{ kind: "setCell", columnId: budget.id, value: "1" }] });
  const b = rule({ id: "aut_b", name: "B", trigger: { kind: "rowChanged", columnIds: [budget.id] }, actions: [{ kind: "assignOwner", owner: "Zed" }] });
  const loop = findLoop([a, b], "aut_a", s.columns);
  assert.equal(loopSentence(loop!, s.columns), "“A” sets Budget, which triggers “B”; “B” sets Owner, which triggers “A” again");
  assert.equal(findLoop([a, { ...b, enabled: false }], "aut_a", s.columns), null);
  // A set-cell on a SCHEDULE column may move dates, which a datesMoved rule hears.
  const c = rule({ id: "aut_c", name: "C", trigger: { kind: "datesMoved", days: 1 }, actions: [{ kind: "setCell", columnId: colOf(s, "duration").id, value: "3d" }] });
  assert.ok(findLoop([c], "aut_c", s.columns), "moving dates in response to moved dates");
});

test("⛔ only a write the schedule reads counts as moving dates — Owner does not, Duration does", () => {
  const s = demo();
  const datesMoved = { kind: "datesMoved", days: 5 };
  const loops = (actions: unknown[]) => findLoop([rule({ id: "aut_d", name: "D", trigger: datesMoved, actions })], "aut_d", s.columns) !== null;
  // The docs agent's rule: dates slipped by more than 5 days → give the row an owner. It cannot re-fire itself.
  assert.equal(loops([{ kind: "assignOwner", owner: "Ann" }]), false, "assigning an owner moves no date");
  for (const system of ["owner", "fixedCost", "percentCompletePhysical", "percentCompleteUnits", "actualCost", "deadline", "durationType"]) {
    assert.equal(loops([{ kind: "setCell", columnId: colOf(s, system).id, value: "1" }]), false, `setting ${system} moves no date`);
  }
  // ⚠ The refusal stays where the loop is real.
  for (const system of ["duration", "predecessors", "constraint", "constraintDate", "calendar", "scheduling", "actualStart", "actualFinish", "remainingDuration", "work"]) {
    assert.equal(loops([{ kind: "setCell", columnId: colOf(s, system).id, value: "1" }]), true, `setting ${system} may move dates`);
  }
  assert.equal(loops([{ kind: "assignResource", resourceId: "res_x", units: 100 }]), true, "an assignment may rewrite Duration (§7.4)");
});

test("⚠ DATE_MOVING_SYSTEM_COLUMNS is what the ENGINE reads: every other system column moves no date when written", () => {
  // Pinned against the real bridge and engine, so a column `sheetToScheduleInput` starts reading
  // without joining the set goes red here instead of letting a real loop through.
  const s = demo();
  const datesOf = (sheet: Sheet) => [...scheduleSheet(sheet)!.tasks].map(([id, t]) => `${id} ${t.start} ${t.finish}`).join("\n");
  const base = datesOf(s);
  for (const system of SCHEDULE_SYSTEM_COLUMNS) {
    if (DATE_MOVING_SYSTEM_COLUMNS.has(system)) continue;
    const col = findSystemColumn(s.columns, system);
    if (!col) continue;
    // ⚠ Only what the column's own coercion accepts — exactly what a rule's set-cell goes through.
    for (const text of ["2031-03-03", "20d", "manual", "MSO", "Night shift", "50%", "40"]) {
      const c = coerce(text, col);
      if (!c.ok) continue;
      const value = c.value;
      const written: Sheet = { ...s, rows: s.rows.map((r) => ({ ...r, cells: { ...r.cells, [col.id]: value as never } })) };
      assert.equal(datesOf(written), base, `writing ${JSON.stringify(text)} into ${system} moved dates`);
    }
  }
  // The control: the same sweep over a column in the set DOES move them, so the comparison can see a move.
  const duration = colOf(s, "duration");
  assert.notEqual(datesOf({ ...s, rows: s.rows.map((r) => ({ ...r, cells: { ...r.cells, [duration.id]: "20d" } })) }), base);
});

/* ───────────────────────── validity at save ───────────────────────── */

test("ruleProblems: names what is wrong, in words", () => {
  const s = demo();
  const problems = (r: Record<string, unknown>) => ruleProblems(rule(r), s, { resourceIds: new Set() });
  assert.deepEqual(problems({ trigger: { kind: "rowAdded" } }), []);
  assert.match(problems({ trigger: { kind: "rowAdded" }, actions: [] }).join(), /at least one action/);
  assert.match(problems({ trigger: { kind: "rowAdded" }, actions: [{ kind: "setCell", columnId: colOf(s, "totalFloat").id, value: "1" }] }).join(), /Total float” is calculated/);
  assert.match(problems({ trigger: { kind: "recurring" }, actions: [{ kind: "lockRow" }] }).join(), /add a condition saying which rows/);
  assert.deepEqual(problems({ trigger: { kind: "recurring" }, actions: [{ kind: "baseline", name: "Monthly {today}" }] }), [], "a sheet-level action needs no rows");
  assert.match(problems({ trigger: { kind: "rowAdded" }, actions: [{ kind: "alert", message: "{Task name} is {Stauts}" }] }).join(), /\{Stauts\} names no column/);
  assert.match(problems({ trigger: { kind: "dateReached", columnId: colOf(s, "owner").id } }).join(), /not a date column/);
});

/* ───────────────────────── the history's clock ───────────────────────── */

test("⚠ trimming the history never drops a rule's latest CLOCK — or a year would be owed again", () => {
  const run = (i: number, ruleId: string, through: number | null) => AutomationRunSchema.parse({ id: `arn_${i}`, ruleId, ruleName: ruleId, at: i, outcome: "ran", cause: "", through });
  const runs = [run(0, "aut_monthly", 1000), ...Array.from({ length: 10 }, (_, i) => run(i + 1, "aut_busy", null))];
  const kept = trimRuns(runs, 5);
  assert.ok(kept.some((r) => r.id === "arn_0"), "the monthly rule's only clocked run survives");
  assert.equal(kept.length, 6, "the newest five, plus the clock");
  assert.equal(clockOf({ id: "aut_monthly" as never, activeSince: 10 }, kept), 1000);
  assert.equal(clockOf({ id: "aut_monthly" as never, activeSince: 5000 }, kept), 5000, "activation later than the last run wins");
});

/* ───────────────────────── the 0.6.x sweep: each test sits ON the boundary a survivor moved ───────────────────────── */

/** A schedule result by hand — `editEvent` reads only `tasks`' start and finish days. */
const result = (days: Record<string, [number, number]>) =>
  ({ tasks: new Map(Object.entries(days).map(([id, [startDay, finishDay]]) => [id, { startDay, finishDay }])) }) as unknown as ScheduleResult;

test("⚠ editEvent: a move is a start OR a finish that moved, never a row that stayed put", () => {
  const s = demo();
  const [a, b, c] = s.rows.map((r) => r.id);
  const e = editEvent(s, s, result({ [a!]: [10, 20], [b!]: [10, 20], [c!]: [10, 20] }), result({ [a!]: [12, 20], [b!]: [10, 20], [c!]: [10, 23] }));
  assert.deepEqual(e.moves, [
    { rowId: a, startDays: 2, finishDays: 0 },
    { rowId: c, startDays: 0, finishDays: 3 },
  ]);
});

test("⚠ editEvent with a schedule on ONE side only — turned on or off — reports no moves, and does not throw", () => {
  const s = demo();
  const derived = scheduleSheet(s);
  assert.deepEqual(editEvent(s, s, null, derived).moves, []);
  assert.deepEqual(editEvent(s, s, derived, null).moves, []);
});

test("⚠ editEvent compares a LIST cell by its contents", () => {
  const s = demo();
  const tags = createColumn("Tags", "dropdown", { options: { multi: true } });
  const [a, b] = s.rows;
  const before: Sheet = { ...s, columns: [...s.columns, tags], rows: s.rows.map((r) => (r.id === a!.id || r.id === b!.id ? { ...r, cells: { ...r.cells, [tags.id]: ["x", "y"] } } : r)) };
  // Row a: the list changes. Row b: a new object whose list is equal, and another cell changes.
  const after: Sheet = {
    ...before,
    rows: before.rows.map((r) =>
      r.id === a!.id ? { ...r, cells: { ...r.cells, [tags.id]: ["x", "z"] } } : r.id === b!.id ? { ...r, cells: { ...r.cells, [tags.id]: ["x", "y"], [nameCol(s).id]: "Renamed" } } : r,
    ),
  };
  const e = editEvent(before, after, null, null);
  assert.deepEqual(e.changes.map((c) => [c.rowId, c.columnId]), [[a!.id, tags.id], [b!.id, nameCol(s).id]]);
});

test("⚠ isEmptyEvent: an add alone, or a move alone, is an event", () => {
  const none: EditEvent = { added: [], changes: [], moves: [] };
  assert.equal(isEmptyEvent(none), true);
  assert.equal(isEmptyEvent({ ...none, added: ["row_a"] }), false);
  assert.equal(isEmptyEvent({ ...none, moves: [{ rowId: "row_a", startDays: 1, finishDays: 1 }] }), false);
  assert.equal(isEmptyEvent({ ...none, changes: [{ rowId: "row_a", columnId: "col_a", before: null, after: 1 }] }), false);
});

test("⚠ a group with no conditions is not a condition — not for `hasConditions`, and not as a TRUE under OR", () => {
  const s = demo();
  const read = makeValueReader(s.columns, s.rows, scheduleSheet(s));
  const row = rowNamed(s, "Excavate").id;
  const empty = { combinator: "and" as const, conditions: [] };
  const no = { combinator: "and" as const, conditions: [{ columnId: nameCol(s).id, op: "equals" as const, value: "Nothing" }] };
  assert.equal(hasConditions({ combinator: "and", groups: [empty] }), false);
  assert.equal(hasConditions({ combinator: "and", groups: [empty, no] }), true);
  assert.equal(conditionsMatch({ combinator: "or", groups: [empty, no] }, row, read), false, "the empty group is dropped, not read as a match");
});

test("⛔ datesMoved measures what it says: the start, the finish, or the larger of the two — more than N", () => {
  const s = demo();
  const id = s.rows[0]!.id;
  const fires = (measure: "start" | "finish" | "either", days: number, startDays: number, finishDays: number) =>
    rowsTriggered({ kind: "datesMoved", days, measure }, { added: [], changes: [], moves: [{ rowId: id, startDays, finishDays }] }, s).length === 1;
  assert.equal(fires("start", 3, 3, 9), false, "the start moved by EXACTLY N");
  assert.equal(fires("start", 3, 4, 0), true);
  assert.equal(fires("finish", 2, 0, 5), true, "the finish alone");
  assert.equal(fires("finish", 2, 5, 0), false, "the start is not the finish");
  assert.equal(fires("either", 2, 5, 0), true, "either: the start alone");
  assert.equal(fires("either", 2, 0, 5), true, "either: the finish alone");
  assert.equal(fires("either", 3, 3, -3), false, "either: EXACTLY N both ways is not more than N");
});

test("⚠ datesMoved says how far and which way — by the measure, and by the finish when both moved as far", () => {
  const s = demo();
  const id = s.rows[0]!.id;
  const why = (measure: "start" | "finish" | "either", startDays: number, finishDays: number) =>
    rowsTriggered({ kind: "datesMoved", days: 0, measure }, { added: [], changes: [], moves: [{ rowId: id, startDays, finishDays }] }, s)[0]!.why.replace(/^.* moved /, "");
  assert.equal(why("start", 1, 5), "1 day later");
  assert.equal(why("finish", 1, 5), "5 days later");
  assert.equal(why("either", 5, 1), "5 days later", "either: the larger move");
  assert.equal(why("either", -3, 3), "3 days later", "either: a tie is told by the finish");
  assert.equal(why("finish", 0, -2), "2 days earlier");
});

test("⚠ a quality-check trigger that is not waiting for a failure says which check ran", () => {
  assert.equal(qualityTriggered({ kind: "qualityCheck", check: null, onlyWhenFailing: false }, [])?.why, "The quality check ran");
  assert.equal(qualityTriggered({ kind: "qualityCheck", check: "M3", onlyWhenFailing: false }, [])?.why, "The quality check ran check M3");
});

test("⚠ LOCAL_CLOCK reads and writes the machine's own calendar, and the two agree", () => {
  const day = toDayIndex("2026-03-05");
  assert.equal(LOCAL_CLOCK.fromLocal(day, 8 * 60 + 15), new Date(2026, 2, 5, 8, 15).getTime());
  assert.deepEqual(LOCAL_CLOCK.toLocal(new Date(2026, 2, 5, 8, 15).getTime()), { day, minute: 8 * 60 + 15 });
});

test("⚠ a catch-up over decades is CAPPED at ten years of occurrences", () => {
  const t = { kind: "recurring" as const, every: "day" as const, weekday: 1, dayOfMonth: 1, time: "08:00", workingDaysOnly: false };
  const occ = recurringOccurrences(t, 0, at("2026-03-05", "09:00"), UTC_CLOCK);
  assert.equal(occ.length, 3661, "the last 3660 days before today, and today");
  assert.equal(days([occ[0]!])[0], `${fromDayIndex(toDayIndex("2026-03-05") - 3660)} 480`);
});

/**
 * ⚠⚠ **Moved to the next working day HOWEVER LONG THE SHUTDOWN — never onto a shut day.**
 * The walk was capped at 31 days, so a weekly rule inside a six-week close fired ON shut days
 * (2 April, 9 April) — the cap's answer, not a working day. Now it fires once, on the first
 * working day after the close, and a check made DURING the close finds nothing due yet.
 */
test("⚠⚠ moved to the next working day however long the shutdown, and never onto a shut day", () => {
  const close: { date: string; working: boolean }[] = [];
  for (let d = toDayIndex("2026-03-02"); d <= toDayIndex("2026-04-10"); d++) close.push({ date: fromDayIndex(d), working: false });
  const cal = workingDayOf({ workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"], exceptions: close });
  const weekly = { kind: "recurring" as const, every: "week" as const, weekday: 1, dayOfMonth: 1, time: "08:00", workingDaysOnly: true };
  assert.deepEqual(
    days(recurringOccurrences(weekly, at("2026-03-01"), at("2026-04-20", "23:00"), UTC_CLOCK, cal)).map((d) => d.slice(0, 10)),
    ["2026-04-13", "2026-04-20"],
    "every Monday of the close lands on Monday 13 April, once; nothing fires inside it",
  );
  assert.deepEqual(recurringOccurrences(weekly, at("2026-03-01"), at("2026-03-31", "23:00"), UTC_CLOCK, cal), [], "mid-close: nothing is due yet");
});

/**
 * ⚠⚠ **An occurrence carried from MORE than two weeks before `since` still lands.** The scan
 * started at `since - 14`, which a normal calendar never outruns; a close does. A monthly rule on
 * the 2nd, inside an April close, moves to Friday 1 May — and a `since` of 25 April started the
 * scan on the 11th, past the 2nd, so the occurrence was never generated at all.
 */
test("⚠⚠ a moved occurrence from before `since - 14` still comes due", () => {
  const close: { date: string; working: boolean }[] = [];
  for (let d = toDayIndex("2026-04-01"); d <= toDayIndex("2026-04-30"); d++) close.push({ date: fromDayIndex(d), working: false });
  const cal = workingDayOf({ workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"], exceptions: close });
  const monthly = { kind: "recurring" as const, every: "month" as const, weekday: 1, dayOfMonth: 2, time: "08:00", workingDaysOnly: true };
  assert.deepEqual(
    days(recurringOccurrences(monthly, at("2026-04-25"), at("2026-05-01", "23:00"), UTC_CLOCK, cal)).map((d) => d.slice(0, 10)),
    ["2026-05-01"],
  );
});

/**
 * ⚠ A calendar with NO working day: a working-days-only weekly or monthly rule never comes due —
 * there is no working day to move it to. It fired 31 days on, on a day that was not worked.
 * `shutdownTermination.test.ts` runs this in a child to prove it also RETURNS.
 */
test("⚠ a calendar with no working day: a moved rule never comes due", () => {
  const never = () => false;
  for (const every of ["week", "month"] as const) {
    const occ = recurringOccurrences({ kind: "recurring", every, weekday: 1, dayOfMonth: 1, time: "08:00", workingDaysOnly: true }, 0, at("2026-05-01"), UTC_CLOCK, never);
    assert.deepEqual(occ, [], every);
  }
});

test("⚠ dateReached: a date reached at EXACTLY `now` is due now", () => {
  const s = demo();
  const derived = scheduleSheet(s)!;
  const read = makeValueReader(s.columns, s.rows, derived);
  const pour = rowNamed(s, "Pour slab");
  const finish = derived.tasks.get(pour.id)!.finish;
  const t = { kind: "dateReached" as const, columnId: colOf(s, "finish").id, offsetDays: 0, time: "08:00" };
  assert.deepEqual(dateReachedRows(t, [pour.id], read, at(finish, "07:00"), at(finish, "08:00"), UTC_CLOCK).map((d) => d.rowId), [pour.id]);
});

test("⚠ writesOf: two writes of one column are ONE value only when they agree; only assigning a resource moves dates", () => {
  const s = demo();
  const budget = s.columns.find((c) => c.name === "Budget")!;
  const set = (value: string) => ({ kind: "setCell" as const, columnId: budget.id, value });
  assert.equal(writesOf({ actions: [set("1"), set("2")] }, s.columns).columns.get(budget.id), null, "disagreeing: unknown");
  assert.equal(writesOf({ actions: [set("1"), set("1")] }, s.columns).columns.get(budget.id), "1", "agreeing: that value");
  const alert = writesOf({ actions: [{ kind: "alert", to: { owner: true, me: false, people: [] }, message: "x" }] }, s.columns);
  assert.equal(alert.columns.size, 0, "an alert writes no cell");
  assert.equal(alert.datesMayMove, false);
  assert.equal(writesOf({ actions: [{ kind: "assignResource", resourceId: "res_a", units: 100 }] }, s.columns).datesMayMove, true);
});

test("⚠ a loop through a LITERAL value: found only when the value written is the value listened for", () => {
  const s = demo();
  const owner = colOf(s, "owner");
  const budget = s.columns.find((c) => c.name === "Budget")!;
  const b = rule({ id: "aut_b", name: "B", trigger: { kind: "valueChanged", columnId: owner.id, to: "Delayed" }, actions: [{ kind: "setCell", columnId: budget.id, value: "1" }] });
  const a = (value: string) => rule({ id: "aut_a", name: "A", trigger: { kind: "rowChanged", columnIds: [budget.id] }, actions: [{ kind: "assignOwner", owner: value }] });
  assert.equal(loopSentence(findLoop([a("delayed"), b], "aut_a", s.columns)!, s.columns), "“A” sets Owner, which triggers “B”; “B” sets Budget, which triggers “A” again", "the same value, in another case");
  assert.equal(findLoop([a("Done"), b], "aut_a", s.columns), null, "a different value never fires B");
});

test("⚠ ruleProblems: datesMoved needs a schedule — and ONLY datesMoved does", () => {
  const s = demo();
  const off = { ...s, scheduleEnabled: false };
  const problems = (sheet: Sheet, r: Record<string, unknown>) => ruleProblems(rule(r), sheet, { resourceIds: new Set() });
  assert.deepEqual(problems(s, { trigger: { kind: "datesMoved", days: 1 } }), []);
  assert.match(problems(off, { trigger: { kind: "datesMoved", days: 1 } }).join(), /turn the schedule on/);
  assert.deepEqual(problems(off, { trigger: { kind: "rowAdded" } }), []);
});

test("⚠ ruleProblems: a failing check names its own rows; a check that merely RAN does not", () => {
  const s = demo();
  const problems = (onlyWhenFailing: boolean) => ruleProblems(rule({ trigger: { kind: "qualityCheck", check: null, onlyWhenFailing }, actions: [{ kind: "lockRow" }] }), s, { resourceIds: new Set() });
  assert.deepEqual(problems(true), []);
  assert.match(problems(false).join(), /add a condition saying which rows/);
});

test("⚠ ruleProblems: the Owner column is needed by assigning an owner, and by nothing else", () => {
  const s = demo();
  const noOwner = { ...s, columns: s.columns.filter((c) => c.system !== "owner") };
  const problems = (r: Record<string, unknown>) => ruleProblems(rule(r), noOwner, { resourceIds: new Set() });
  assert.match(problems({ trigger: { kind: "rowAdded" }, actions: [{ kind: "assignOwner", owner: "Ann" }] }).join(), /no Owner column/);
  assert.deepEqual(problems({ trigger: { kind: "rowAdded" }, actions: [{ kind: "lockRow" }] }), []);
});

test("⚠ ruleProblems: a snapshot or a pack that EXISTS is no problem, looked for in the right list", () => {
  const s = demo();
  const report = ReportSchema.parse({ id: "rpt_a", name: "Weekly" });
  const other = ReportSchema.parse({ id: "rpt_b", name: "Monthly" });
  const dashboard = DashboardSchema.parse({ id: "dsh_a", name: "Board" });
  const pack = PackSchema.parse({ id: "pck_a", name: "Monthly pack" });
  const sheet = { ...s, reports: [report, other], dashboards: [dashboard], packs: [pack] };
  const problems = (actions: unknown[]) => ruleProblems(rule({ trigger: { kind: "rowAdded" }, actions }), sheet, { resourceIds: new Set() });
  assert.deepEqual(problems([{ kind: "snapshot", source: "report", sourceId: "rpt_a" }]), []);
  assert.deepEqual(problems([{ kind: "snapshot", source: "dashboard", sourceId: "dsh_a" }]), []);
  assert.match(problems([{ kind: "snapshot", source: "report", sourceId: "rpt_gone" }]).join(), /names a report this schedule does not have/);
  assert.deepEqual(problems([{ kind: "producePack", packId: "pck_a" }]), []);
  assert.deepEqual(problems([{ kind: "producePack", packId: "pck_a" }]), [], "one pack, and it is the one named");
});

test("⚠ an alert needs SOMEONE: the owner, you, or a named person — and a named person alone is enough", () => {
  const s = demo();
  const problems = (to: Record<string, unknown>) => ruleProblems(rule({ trigger: { kind: "rowAdded" }, actions: [{ kind: "alert", to, message: "x" }] }), s, { resourceIds: new Set() });
  assert.match(problems({ owner: false, me: false, people: [] }).join(), /needs someone to tell/);
  assert.deepEqual(problems({ owner: false, me: false, people: ["Ann"] }), []);
});

test("⚠ placeholders: {row} is the row's name; a column's name is that COLUMN's value, not the row's", () => {
  const s = demo();
  const excavate = rowNamed(s, "Excavate");
  const owner = colOf(s, "owner");
  const sheet = withCell(s, excavate.id, owner.id, "Bob");
  const value = placeholderValue(sheet, makeValueReader(sheet.columns, sheet.rows, null), excavate.id, { rule: "R", today: "2026-03-05" });
  assert.equal(value("row"), "Excavate");
  assert.equal(value("Owner"), "Bob");
  assert.equal(value("rule"), "R");
  assert.equal(value("today"), "2026-03-05");
  assert.equal(value("No such column"), undefined, "left as typed");
});

test("⚠ trimming keeps a rule's LATEST clocked run — the later of two equal clocks, and never a later unclocked run in its place", () => {
  const run = (i: number, ruleId: string, through: number | null) => AutomationRunSchema.parse({ id: `arn_${i}`, ruleId, ruleName: ruleId, at: i, outcome: "ran", cause: "", through });
  const busy = (from: number) => Array.from({ length: 5 }, (_, i) => run(from + i, "aut_busy", null));
  // The same clock twice: the second is the latest record of it.
  const twice = trimRuns([run(0, "aut_m", 1000), run(1, "aut_m", 1000), ...busy(2)], 5);
  assert.deepEqual(twice.map((r) => r.id), ["arn_1", "arn_2", "arn_3", "arn_4", "arn_5", "arn_6"]);
  // "Run now" on the same rule records runs with NO clock; they must not displace the clock.
  const byHand = trimRuns([run(0, "aut_m", 1000), run(1, "aut_m", null), run(2, "aut_m", null), ...busy(3)], 5);
  assert.ok(byHand.some((r) => r.id === "arn_0"), "the clocked run survives the unclocked ones after it");
  // A rule that has never been clocked has no clock to keep: its old runs trim like any other.
  assert.deepEqual(trimRuns([run(0, "aut_edit", null), ...busy(1)], 5).map((r) => r.id), ["arn_1", "arn_2", "arn_3", "arn_4", "arn_5"]);
});

test("dryRunAutomationRule matches conditions without mutating and reports pause threshold", () => {
  const sheet = demoSheet();
  const derived = scheduleSheet(sheet);
  const nameCol = sheet.columns[0]!;
  const rule = AutomationRuleSchema.parse({
    id: "aut_dry",
    name: "Excavation alert",
    trigger: { kind: "rowChanged", columnIds: [] },
    conditions: {
      combinator: "and",
      groups: [{ combinator: "and", conditions: [{ columnId: String(nameCol.id), op: "contains", value: "Excavate" }] }],
    },
    actions: [{ kind: "lockRow", locked: true }],
  });
  const res = dryRunAutomationRule(rule, sheet, derived, { pauseThreshold: 0 });
  assert.equal(res.matchedRows.length, 1);
  assert.equal(res.matchedRows[0]!.label, "Excavate");
  assert.equal(res.wouldPause, true);
  assert.equal((sheet.lockedRows ?? []).length, 0, "dry-run must never lock or edit rows");
});
