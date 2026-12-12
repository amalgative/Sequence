/**
 * §5.6's windows analysis, window by window — `delayWindows`.
 *
 * ⚠⚠ Every baseline here is CAPTURED FROM THE ENGINE, never typed by hand. The
 * driving rows are traced from frozen dates with the forward pass's own link
 * arithmetic, and a hand-typed date one day off would test a schedule the engine
 * never produces — passing or failing for a reason that is not the code's.
 *
 * The fixture, on a Mon–Fri calendar from Monday 2026-03-02:
 *
 *   A 5d ─FS→ B 5d ─FS→ C 5d ─FS→ F (finish milestone)
 *   A ─FS→ D 3d ─FS→ F        D has 7 working days of float
 *   A ─FS→ E 8d ─FS→ F        E has 2 — near-critical
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { delayWindows, type WindowLogic } from "./delayWindows";
import { schedule } from "./schedule/schedule";
import type { TaskInput } from "./schedule/types";
import { DEFAULT_CALENDAR } from "./calendar/calendar";
import { captureBaseline, type Baseline } from "../model/baseline";

const NAMES: Record<string, string> = {
  A: "Excavate",
  B: "Pour slab",
  C: "Frame",
  D: "Landscaping",
  E: "Services",
  F: "Handover",
  X: "Extra dewatering",
  Z: "Long-lead order",
  B2: "Second crew",
};
const nameOf = (id: string) => NAMES[id] ?? id;

const fs = (from: string) => ({ from, type: "FS" as const, lagDays: 0 });

function tasks(d: Partial<Record<string, number>> = {}, extra: TaskInput[] = []): TaskInput[] {
  const dur = (id: string, n: number) => d[id] ?? n;
  return [
    { id: "A", durationDays: dur("A", 5) },
    { id: "B", durationDays: dur("B", 5), predecessors: [fs("A")] },
    { id: "C", durationDays: dur("C", 5), predecessors: [fs("B")] },
    { id: "D", durationDays: dur("D", 3), predecessors: [fs("A")] },
    { id: "E", durationDays: dur("E", 8), predecessors: [fs("A")] },
    { id: "F", durationDays: 0, predecessors: [fs("C"), fs("D"), fs("E")] },
    ...extra,
  ];
}

const logicOf = (t: TaskInput[]): WindowLogic => ({
  tasks: t,
  calendars: [DEFAULT_CALENDAR],
  projectCalendarId: DEFAULT_CALENDAR.id,
});

/** Schedule `t` with the real engine and freeze the result as a baseline. */
function take(id: string, takenAt: string, t: TaskInput[], partial = false): Baseline {
  const r = schedule({
    tasks: t,
    calendars: [DEFAULT_CALENDAR],
    projectCalendarId: DEFAULT_CALENDAR.id,
    projectStart: "2026-03-02",
  });
  assert.equal(r.cycles.length, 0);
  const rows: Record<string, { start: string; finish: string; durationDays: number }> = {};
  for (const [rid, task] of r.tasks) {
    if (partial && rid !== "A" && rid !== "B") continue;
    rows[rid] = { start: task.start, finish: task.finish, durationDays: 0 };
  }
  return captureBaseline({ id, name: id, takenAt, rows, partial });
}

const rev1 = take("Rev 1", "2026-03-01T09:00:00Z", tasks());

// ── the controls ─────────────────────────────────────────────────────────────

test("the fixture is what the header says: F on Monday 23 March, D with float, E near-critical", () => {
  assert.equal(rev1.rows.F.finish, "2026-03-23");
  assert.equal(rev1.rows.D.finish, "2026-03-11");
  assert.equal(rev1.rows.E.finish, "2026-03-18");
  assert.equal(rev1.rows.C.finish, "2026-03-20");
});

test("⚠⚠ a CRITICAL row slips 3 days → the window reports +3 and charges that row, alone", () => {
  const t = tasks({ B: 8 });
  const rev2 = take("Rev 2", "2026-03-08T09:00:00Z", t);
  const r = delayWindows([rev1, rev2], logicOf(t), nameOf);
  assert.equal(r.blocked, undefined);
  assert.equal(r.windows.length, 1);
  const w = r.windows[0];
  assert.equal(w.movementWorkingDays, 3);
  assert.equal(w.finishBefore?.date, "2026-03-23");
  assert.equal(w.finishAfter?.date, "2026-03-26");
  // ⚠ C and F moved +3 too — only because B did. They are charged nothing.
  assert.deepEqual(
    w.charges.map((c) => [c.names.join(","), c.days]),
    [["Pour slab", 3]],
  );
  assert.deepEqual(w.drivingPath.map((p) => p.rowId), ["A", "B", "C", "F"]);
  assert.equal(w.unchargedDays, 0);
  assert.equal(r.totalMovementWorkingDays, 3);
});

test("⚠⚠ a slip INSIDE its float → the window reports 0, charges nothing, and the row is not driving", () => {
  const t = tasks({ D: 6 }); // 3 days more, with 7 in hand
  const rev2 = take("Rev 2", "2026-03-08T09:00:00Z", t);
  const w = delayWindows([rev1, rev2], logicOf(t), nameOf).windows[0];
  assert.equal(w.movementWorkingDays, 0);
  assert.deepEqual(w.charges, []);
  assert.ok(!w.drivingPath.some((p) => p.rowId === "D"), "a floating row is not on the driving path");
  // The control for the control: D really did move in the baselines.
  assert.notEqual(rev2.rows.D.finish, rev1.rows.D.finish);
});

test("⚠ working days, not calendar days — a 5-day slip across a weekend reads +5 wd and +7 cd", () => {
  const t = tasks({ B: 10 });
  const rev2 = take("Rev 2", "2026-03-08T09:00:00Z", t);
  const w = delayWindows([rev1, rev2], logicOf(t), nameOf).windows[0];
  assert.equal(w.finishAfter?.date, "2026-03-30");
  assert.equal(w.movementWorkingDays, 5);
  assert.equal(w.movementCalendarDays, 7);
  assert.deepEqual(w.charges.map((c) => c.days), [5]);
});

test("⚠⚠ a NEAR-critical row slipping past its float is on the CLOSING path and carries the delay", () => {
  // E: 8d → 13d, five days later with two in hand. The finish moves three.
  const t = tasks({ E: 13 });
  const rev2 = take("Rev 2", "2026-03-08T09:00:00Z", t);
  const w = delayWindows([rev1, rev2], logicOf(t), nameOf).windows[0];
  assert.equal(w.movementWorkingDays, 3);
  assert.deepEqual(w.drivingPath.map((p) => p.rowId), ["A", "E", "F"]);
  // E is charged its slip; F the float E had in hand. They add up to the movement.
  assert.deepEqual(
    w.charges.map((c) => [c.rowIds.join(","), c.days]),
    [["E", 5], ["F", -2]],
  );
  assert.equal(w.charges.reduce((s, c) => s + c.days, 0), w.movementWorkingDays);
});

test("⚠ windows run in the order the baselines were TAKEN, not the order they are stored", () => {
  const t2 = tasks({ B: 7 });
  const t3 = tasks({ B: 7, E: 20 });
  const rev2 = take("Rev 2", "2026-03-08T09:00:00Z", t2);
  const rev3 = take("Rev 3", "2026-03-15T09:00:00Z", t3);
  const r = delayWindows([rev3, rev1, rev2], logicOf(t3), nameOf);
  assert.deepEqual(
    r.windows.map((w) => [w.from.name, w.to.name, w.movementWorkingDays]),
    [
      ["Rev 1", "Rev 2", 2],
      // E at 20d finishes Fri 3 April, so F moves from Wed 25 March to Mon 6 April.
      ["Rev 2", "Rev 3", 8],
    ],
  );
  assert.equal(r.windows[0].from.takenOn, "2026-03-01");
  assert.equal(r.totalMovementWorkingDays, 10);
  assert.equal(r.windows[1].finishAfter?.date, "2026-04-06");
  // An explicit order is honoured as given.
  const back = delayWindows([rev1, rev2], logicOf(t2), nameOf, { baselineIds: ["Rev 2", "Rev 1"] });
  assert.equal(back.windows[0].movementWorkingDays, -2);
});

test("⚠ a PARTIAL baseline is left out and named, not used as a window boundary", () => {
  const t = tasks({ B: 8 });
  const part = take("Rev 1b", "2026-03-04T09:00:00Z", tasks({ B: 30 }), true);
  const rev2 = take("Rev 2", "2026-03-08T09:00:00Z", t);
  const r = delayWindows([rev1, part, rev2], logicOf(t), nameOf);
  assert.deepEqual(r.skipped.map((s) => s.name), ["Rev 1b"]);
  assert.deepEqual(r.windows.map((w) => [w.from.name, w.to.name]), [["Rev 1", "Rev 2"]]);
});

test("fewer than two whole baselines → blocked, saying so", () => {
  const r = delayWindows([rev1], logicOf(tasks()), nameOf);
  assert.equal(r.windows.length, 0);
  assert.match(r.blocked ?? "", /two whole-schedule baselines/);
});

test("⚠ a chosen milestone changes what is measured: D's slip moves D's finish, not the project's", () => {
  const t = tasks({ D: 6 });
  const rev2 = take("Rev 2", "2026-03-08T09:00:00Z", t);
  const r = delayWindows([rev1, rev2], logicOf(t), nameOf, { milestoneRowId: "D" });
  assert.equal(r.measuredTo?.name, "Landscaping");
  const w = r.windows[0];
  assert.equal(w.movementWorkingDays, 3);
  assert.deepEqual(w.charges.map((c) => [c.rowIds.join(","), c.days]), [["D", 3]]);
});

test("⚠ rows NEW in the window are charged together as added scope, not hidden in the next row", () => {
  // X: 4d inserted between B and C.
  const t = tasks({}, []).map((x) => (x.id === "C" ? { ...x, predecessors: [fs("X")] } : x));
  t.push({ id: "X", durationDays: 4, predecessors: [fs("B")] });
  const rev2 = take("Rev 2", "2026-03-08T09:00:00Z", t);
  const w = delayWindows([rev1, rev2], logicOf(t), nameOf).windows[0];
  assert.equal(w.movementWorkingDays, 4);
  assert.deepEqual(w.drivingPath.map((p) => [p.rowId, p.added]), [
    ["A", false],
    ["B", false],
    ["X", true],
    ["C", false],
    ["F", false],
  ]);
  assert.deepEqual(w.charges.map((c) => [c.kind, c.rowIds.join(","), c.days]), [["addedScope", "X", 4]]);
});

test("⚠ when a different row held the finish at the start, the difference is UNCHARGED, not spread", () => {
  // Rev 1b: Z, a 20-day order, holds the finish (Fri 27 March, later than F).
  const withZ = (d: Partial<Record<string, number>>) => tasks(d, [{ id: "Z", durationDays: d.Z ?? 20 }]);
  const r1 = take("Rev 1", "2026-03-01T09:00:00Z", withZ({}));
  const t2 = withZ({ Z: 5, B: 8 }); // Z shrinks out of the way; B slips 3
  const r2 = take("Rev 2", "2026-03-08T09:00:00Z", t2);
  const w = delayWindows([r1, r2], logicOf(t2), nameOf).windows[0];
  assert.equal(w.finishBefore?.rowId, "Z");
  assert.equal(w.finishAfter?.rowId, "F");
  assert.equal(w.movementWorkingDays, -1); // 27 March → 26 March
  assert.deepEqual(w.charges.map((c) => [c.rowIds.join(","), c.days]), [["B", 3]]);
  assert.equal(w.unchargedDays, -4);
});

test("⚠ concurrent drivers: the one that held the date is followed, the other is NAMED", () => {
  // B2 runs beside B with 2 days of float; in Rev 2 it grows by 2 and catches B.
  const withB2 = (n: number) =>
    tasks({}, [{ id: "B2", durationDays: n, predecessors: [fs("A")] }]).map((x) =>
      x.id === "C" ? { ...x, predecessors: [fs("B"), fs("B2")] } : x,
    );
  const r1 = take("Rev 1", "2026-03-01T09:00:00Z", withB2(3));
  const t2 = withB2(5);
  const r2 = take("Rev 2", "2026-03-08T09:00:00Z", t2);
  const w = delayWindows([r1, r2], logicOf(t2), nameOf).windows[0];
  assert.equal(w.movementWorkingDays, 0);
  assert.deepEqual(w.charges, [], "the row that only caught up is charged nothing");
  const c = w.drivingPath.find((p) => p.rowId === "C")!;
  assert.deepEqual(c.concurrent, ["Second crew"]);
  assert.deepEqual(w.drivingPath.map((p) => p.rowId), ["A", "B", "C", "F"]);
});

test("⚠ a SUMMARY never holds the finish, even tying it and sitting later in the sheet", () => {
  // P summarises everything and is listed last, so on a tie it would win if counted.
  // ⚠ F is a 1-day task here, not a milestone: the tie-break prefers a milestone,
  // and with F one the summary would lose for that reason and prove nothing.
  const under = (t: TaskInput[]): TaskInput[] => [
    ...t.map((x) => ({ ...x, parentId: "P", ...(x.id === "F" ? { durationDays: 1 } : {}) })),
    { id: "P", durationDays: 1 },
  ];
  const t = under(tasks({ B: 8 }));
  const r1 = take("Rev 1", "2026-03-01T09:00:00Z", under(tasks()));
  const r2 = take("Rev 2", "2026-03-08T09:00:00Z", t);
  assert.equal(r2.rows.P.finish, r2.rows.F.finish, "the control: P ties F");
  const w = delayWindows([r1, r2], logicOf(t), nameOf).windows[0];
  assert.equal(w.finishAfter?.rowId, "F");
  assert.deepEqual(w.charges.map((c) => [c.rowIds.join(","), c.days]), [["B", 3]]);
});

test("⚠ on a tied finish the MILESTONE holds it, even when a task listed after it ties", () => {
  // Z starts with F (SS) and lasts a day, so it finishes the same day, and sits later in the sheet.
  const withZ = (d: Partial<Record<string, number>>) =>
    tasks(d, [{ id: "Z", durationDays: 1, predecessors: [{ from: "F", type: "SS", lagDays: 0 }] }]);
  const r1 = take("Rev 1", "2026-03-01T09:00:00Z", withZ({}));
  const t = withZ({ B: 8 });
  const r2 = take("Rev 2", "2026-03-08T09:00:00Z", t);
  assert.equal(r2.rows.Z.finish, r2.rows.F.finish, "the control: Z ties F");
  const w = delayWindows([r1, r2], logicOf(t), nameOf).windows[0];
  assert.equal(w.finishAfter?.rowId, "F");
  assert.equal(w.finishBefore?.rowId, "F");
});

test("⚠ a link the successor ran AHEAD of does not drive it — the path starts at the successor", () => {
  // B is placed by hand to start Thursday 5 March, before A finishes on the 6th.
  const t = tasks().map((x) =>
    x.id === "B"
      ? { ...x, scheduling: "manual" as const, manualStart: "2026-03-05", manualFinish: "2026-03-18" }
      : x,
  );
  const rev2 = take("Rev 2", "2026-03-08T09:00:00Z", t);
  assert.equal(rev2.rows.B.start, "2026-03-05", "the control: B really starts before A finishes");
  const w = delayWindows([rev1, rev2], logicOf(t), nameOf).windows[0];
  assert.deepEqual(w.drivingPath.map((p) => p.rowId), ["B", "C", "F"]);
  assert.equal(w.movementWorkingDays, 3);
});

test("⚠ SS hands on the predecessor's START: a longer predecessor is charged nothing it did not pass on", () => {
  // G starts two working days after A starts and runs past it, so it holds the finish.
  const ss = (a: number): TaskInput[] => [
    { id: "A", durationDays: a },
    { id: "G", durationDays: 10, predecessors: [{ from: "A", type: "SS", lagDays: 2 }] },
  ];
  const r1 = take("Rev 1", "2026-03-01T09:00:00Z", ss(5));
  const t = ss(7);
  const r2 = take("Rev 2", "2026-03-08T09:00:00Z", t);
  const w = delayWindows([r1, r2], logicOf(t), nameOf).windows[0];
  assert.deepEqual(w.drivingPath.map((p) => [p.rowId, p.via]), [["A", null], ["G", "SS"]]);
  assert.equal(w.movementWorkingDays, 0);
  assert.deepEqual(w.charges, [], "A's finish moved, and SS does not read it");
});

test("⚠ FF hands on the predecessor's FINISH, lag included", () => {
  const ff = (a: number): TaskInput[] => [
    { id: "A", durationDays: a },
    { id: "H", durationDays: 2, predecessors: [{ from: "A", type: "FF", lagDays: 3 }] },
  ];
  const r1 = take("Rev 1", "2026-03-01T09:00:00Z", ff(5));
  const t = ff(7);
  const r2 = take("Rev 2", "2026-03-08T09:00:00Z", t);
  const w = delayWindows([r1, r2], logicOf(t), nameOf).windows[0];
  assert.deepEqual(w.drivingPath.map((p) => [p.rowId, p.via]), [["A", null], ["H", "FF"]]);
  assert.equal(w.movementWorkingDays, 2);
  assert.deepEqual(w.charges.map((c) => [c.rowIds.join(","), c.days]), [["A", 2]]);
});

/**
 * ⚠⚠ The tie-break's THIRD key — the later row in the sheet — on its own (sweep 2026-10-02).
 * The milestone test above is decided by the second key, so a tie-break that stopped at the
 * first key whenever two rows were equally known (`a1 === b1 ? a1 > b1 : …`) kept whichever
 * row came first and still passed it. Here neither tying row is a milestone: B and C both run
 * 3 days straight off A, finish together, and C is listed after B.
 */
test("⚠ two ordinary tasks tie the finish: the one LATER in the sheet holds it", () => {
  const pair = (b: number): TaskInput[] => [
    { id: "A", durationDays: 5 },
    { id: "B", durationDays: b, predecessors: [fs("A")] },
    { id: "C", durationDays: 3, predecessors: [fs("A")] },
  ];
  const r1 = take("Rev 1", "2026-03-01T09:00:00Z", pair(3));
  const r2 = take("Rev 2", "2026-03-08T09:00:00Z", pair(3));
  assert.equal(r2.rows.B.finish, r2.rows.C.finish, "the control: B ties C");
  assert.deepEqual(Object.keys(r2.rows), ["A", "B", "C"], "the control: B is met first, so C must be CHOSEN over it");
  const w = delayWindows([r1, r2], logicOf(pair(3)), nameOf).windows[0];
  assert.equal(w.finishBefore?.rowId, "C");
  assert.equal(w.finishAfter?.rowId, "C");
});

/**
 * ⚠ Two tying rows the engine no longer knows — both deleted since the baselines — have no
 * sheet position and no milestone flag, so every documented key is equal. The FIRST stored is
 * kept: the comparison is strict, and a tie never replaces the row already holding the finish.
 * Pinned in both storage orders so the rule is visibly "first stored", not "X".
 */
test("⚠ two tying rows the sheet no longer has: the first stored keeps the finish", () => {
  const gone = tasks({}, [
    { id: "X", durationDays: 2, predecessors: [fs("F")] },
    { id: "Z", durationDays: 2, predecessors: [fs("F")] },
  ]);
  const r1 = take("Rev 1", "2026-03-01T09:00:00Z", gone);
  const r2 = take("Rev 2", "2026-03-08T09:00:00Z", gone);
  assert.equal(r2.rows.X.finish, r2.rows.Z.finish, "the control: X ties Z");
  const now = logicOf(tasks()); // X and Z were deleted after both baselines
  assert.equal(delayWindows([r1, r2], now, nameOf).windows[0].finishAfter?.rowId, "X");
  const swap = (b: Baseline): Baseline => {
    const { X, Z, ...rest } = b.rows;
    return { ...b, rows: { ...rest, Z, X } };
  };
  assert.equal(delayWindows([swap(r1), swap(r2)], now, nameOf).windows[0].finishAfter?.rowId, "Z");
});

test("⚠ the blocked sentence counts what it found: 'is 1', 'are 0' (sweep 2026-10-02)", () => {
  assert.match(delayWindows([rev1], logicOf(tasks()), nameOf).blocked ?? "", /; there is 1\.$/);
  assert.match(delayWindows([], logicOf(tasks()), nameOf).blocked ?? "", /; there are 0\.$/);
});

/**
 * ⚠⚠ A ZERO-lag hand-on from a row on ANOTHER calendar (sweep 2026-10-02). `linkGap` snaps a
 * zero shift FORWARD — `addWorkingDays(at, 0)` — onto the successor's calendar. Every other
 * fixture here runs one Mon–Fri calendar, where every scheduled date is already a working day
 * and forward and backward snaps agree, so nothing could tell them apart.
 *
 * Here Q works every day and starts on SATURDAY 7 March; S, on Mon–Fri, follows it SS+0 and so
 * starts on Monday 9 March. Q drives S. Snapped BACKWARD, Saturday becomes Friday, the gap reads
 * one day, and the path silently stops at S — losing the row the slip came through.
 */
test("⚠ an SS+0 link from a 7-day row starting on a Saturday DRIVES the Mon–Fri row after it", () => {
  const everyDay = {
    id: "cal_7",
    name: "Every day",
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
    hoursPerDay: 8,
  } as const;
  const calendars = [DEFAULT_CALENDAR, { ...everyDay, workdays: [...everyDay.workdays] }];
  const chain = (p: number): TaskInput[] => [
    { id: "P", durationDays: p, calendarId: "cal_7" },
    { id: "Q", durationDays: 2, calendarId: "cal_7", predecessors: [fs("P")] },
    { id: "S", durationDays: 3, predecessors: [{ from: "Q", type: "SS", lagDays: 0 }] },
  ];
  const at = (id: string, takenAt: string, t: TaskInput[]): Baseline => {
    const r = schedule({ tasks: t, calendars, projectCalendarId: DEFAULT_CALENDAR.id, projectStart: "2026-03-02" });
    const rows: Record<string, { start: string; finish: string; durationDays: number }> = {};
    for (const [rid, task] of r.tasks) rows[rid] = { start: task.start, finish: task.finish, durationDays: 0 };
    return captureBaseline({ id, name: id, takenAt, rows, partial: false });
  };
  const r1 = at("Rev 1", "2026-03-01T09:00:00Z", chain(4));
  const t = chain(5);
  const r2 = at("Rev 2", "2026-03-08T09:00:00Z", t);
  // The controls: the fixture is the one described above.
  assert.equal(r2.rows.Q.start, "2026-03-07", "Q starts on a Saturday in the later baseline");
  assert.equal(r2.rows.S.start, "2026-03-09", "S starts on the Monday after");
  const w = delayWindows([r1, r2], { tasks: t, calendars, projectCalendarId: DEFAULT_CALENDAR.id }, nameOf).windows[0];
  assert.deepEqual(w.drivingPath.map((p) => [p.rowId, p.via]), [["P", null], ["Q", "FS"], ["S", "SS"]]);
});

test("the caveat travels with the result", () => {
  const r = delayWindows([rev1, rev1], logicOf(tasks()), nameOf);
  assert.match(r.caveat, /links as they stand now/);
});
