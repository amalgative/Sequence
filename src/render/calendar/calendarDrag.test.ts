/**
 * The Calendar view's drags — `calendarDrag.ts` (0.6.6): a move IS the Gantt's move, the finish edge
 * lands on the day it is dropped on (in the task's own working days), a drop on a day off snaps and
 * SAYS so, each task's own days off are found, recurring occurrences move one at a time, and an open
 * scenario takes the write.
 *
 * ⚠ Every claim here was broken in the source and watched go red (`tools/mutation-control.mjs`, the
 * cases are in the commit that added this file). Each date asserted is one the WRONG rule would not
 * produce, and the tests say which wrong rule beside it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calendarRowIds,
  countWorkingDaysInclusive,
  ghostSegments,
  isoWeekNumber,
  ownDaysOff,
  planCalendarDrag,
  previewCalendarDrag,
  workingDayDelta,
  type CalendarDragInput,
} from "./calendarDrag";
import { calendarGrid } from "./layout";
import { commitDragPlan, planBarDrag } from "../gantt/dragPreview";
import { startSnapSentence } from "../dragSnap";
import { logicEarliest, rowNameOf, SUMMARY_REFUSAL } from "../scheduleMove";
import { MILESTONE_RESIZE_REFUSAL } from "../gantt/nudge";
import { scheduleSheet } from "../../engine/bridge";
import { createRow, createScheduleSheet } from "../../model/factory";
import { orderBetween } from "../../model/order";
import { AssignmentSchema } from "../../model/assignment";
import { ResourceCalendarSchema } from "../../model/resourceCalendar";
import { forkScenario } from "../../model/scenario";
import { planCreateRecurring } from "../../model/recurrence";
import { newId } from "../../model/ids";
import { findSystemColumn, type Row, type Sheet } from "../../model";
import { toDayIndex, type DayIndex } from "../../model/dates";
import { liveSheet, useSheetStore } from "../../store/sheetStore";
import { useSettingsStore } from "../../state/settingsStore";
import { DEFAULT_SETTINGS } from "../../engine/settings/schema";

const ALICE = "res_alice";
const D = (s: string): DayIndex => toDayIndex(s);

useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);

/**
 * From Monday 2 March 2026: Dig 5d (2–6 Mar) → Pour 3d (9–11), Wall 5d driven by Alice, Cure 5ed,
 * and a milestone Handover after Pour. `alice` is Alice's own calendar (leave), or none.
 */
function site(opts: { alice?: string[]; cells?: (col: (k: string) => string) => Record<string, Record<string, unknown>> } = {}) {
  const base = createScheduleSheet("Site");
  const col = (k: string) => findSystemColumn(base.columns, k as never)!.id;
  const name = base.columns[0]!.id;
  const extra = opts.cells?.(col) ?? {};
  let prev: string | null = null;
  const mk = (label: string, cells: Record<string, unknown>): Row => {
    prev = orderBetween(prev, null);
    return createRow({ [name]: label, ...cells, ...(extra[label] ?? {}) }, null, prev);
  };
  const dig = mk("Dig", { [col("duration")]: "5d" });
  const pour = mk("Pour", { [col("duration")]: "3d", [col("predecessors")]: [`${dig.id}:FS:0`] });
  const wall = mk("Wall", { [col("duration")]: "5d" });
  const cure = mk("Cure", { [col("duration")]: "5ed" });
  const handover = mk("Handover", { [col("duration")]: "0d", [col("predecessors")]: [`${pour.id}:FS:0`] });
  const sheet: Sheet = {
    ...base,
    schedule: { ...base.schedule, projectStart: "2026-03-02" },
    rows: [dig, pour, wall, cure, handover],
    resourcingEnabled: true,
    assignments: { [wall.id]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: ALICE })] },
    resourceCalendars: opts.alice
      ? { [ALICE]: ResourceCalendarSchema.parse({ exceptions: opts.alice.map((date) => ({ date, working: false })) }) }
      : {},
  };
  return { sheet, col, ids: { dig: dig.id, pour: pour.id, wall: wall.id, cure: cure.id, handover: handover.id } };
}

const say = (sheet: Sheet) => ({ nameOf: rowNameOf(sheet), personName: (id: string) => (id === ALICE ? "Alice" : undefined) });

function input(sheet: Sheet, rowId: string, zone: "move" | "start" | "finish", from: string, over: string, extra: Partial<CalendarDragInput> = {}): CalendarDragInput {
  return { sheet, result: scheduleSheet(sheet)!, rowId, zone, fromDay: D(from), overDay: D(over), today: "2026-03-31", ...extra };
}

// ── A move is the Gantt's move ───────────────────────────────────────────────────────────────────

test("⛔ a move writes EXACTLY what the Gantt's drag of the same days writes — auto, manual and started rows", () => {
  const { sheet, col, ids } = site({
    cells: (c) => ({
      Wall: { [c("scheduling")]: "manual", [c("start")]: "2026-03-02" },
      Cure: { [c("actualStart")]: "2026-03-02" },
    }),
  });
  const result = scheduleSheet(sheet)!;
  for (const id of [ids.dig, ids.wall, ids.cure]) {
    const cal = planCalendarDrag(input(sheet, id, "move", "2026-03-03", "2026-03-06"), say(sheet))!;
    const gantt = planBarDrag({ sheet, result, drag: { rowId: id, zone: "move", dxDays: 3 }, nameOf: rowNameOf(sheet), today: "2026-03-31" })!;
    assert.deepEqual(cal.writes, gantt.writes, `${rowNameOf(sheet)(id)}: the calendar and the Gantt write the same cells`);
    assert.equal(cal.text, gantt.text);
  }
  // And what those are, so the equality above is not two empty lists.
  const dig = planCalendarDrag(input(sheet, ids.dig, "move", "2026-03-03", "2026-03-06"), say(sheet))!;
  assert.deepEqual(
    dig.writes.map((w) => [w.columnId, w.value]),
    [[col("constraint"), "startNoEarlierThan"], [col("constraintDate"), "2026-03-05"]],
    "Dig: Start No Earlier Than Thursday 5 March — three days later than Monday the 2nd",
  );
  const cure = planCalendarDrag(input(sheet, ids.cure, "move", "2026-03-03", "2026-03-06"), say(sheet))!;
  assert.deepEqual(cure.writes.map((w) => [w.columnId, w.value]), [[col("actualStart"), "2026-03-05"]], "a started row moves its actual start");
});

test("⛔ a move EARLIER stops where logic allows and names what it waits on — the Gantt's limit", () => {
  const { sheet, ids } = site();
  const at = (s: Sheet) => planCalendarDrag(input(s, ids.pour, "move", "2026-03-10", "2026-03-05", { earliest: logicEarliest(s, ids.pour) }), say(s))!;
  const p = at(sheet);
  assert.deepEqual(p.writes, [], "Pour is already as early as Dig lets it start");
  assert.match(p.text, /waiting on Dig/);
  assert.equal(p.tone, "refusal");
});

test("a drag back to the day it began plans nothing — a click is not a drag", () => {
  const { sheet, ids } = site();
  assert.equal(planCalendarDrag(input(sheet, ids.dig, "move", "2026-03-04", "2026-03-04"), say(sheet)), null);
  assert.equal(planCalendarDrag(input(sheet, ids.dig, "finish", "2026-03-06", "2026-03-06"), say(sheet)), null);
});

// ── A drop on a day off snaps, and says so ───────────────────────────────────────────────────────

test("⛔ a move onto a Saturday starts on Monday — and the sentence says the Saturday is not worked", () => {
  const { sheet, ids } = site();
  const pv = previewCalendarDrag(input(sheet, ids.dig, "move", "2026-03-02", "2026-03-07"), say(sheet))!;
  assert.equal(pv.plan.writes.find((w) => w.value.startsWith("2026"))?.value, "2026-03-07", "the constraint says Saturday, as asked");
  assert.equal(pv.ghosts.get(ids.dig)?.start, "2026-03-09", "the engine starts it on Monday");
  assert.match(pv.plan.text, /2026-03-07 is not a working day on the project calendar — Dig starts 2026-03-09\./);
  // Control: a weekday drop says nothing of the kind.
  const weekday = previewCalendarDrag(input(sheet, ids.dig, "move", "2026-03-02", "2026-03-04"), say(sheet))!;
  assert.doesNotMatch(weekday.plan.text, /not a working day/);
});

test("⛔ a move onto a PERSON'S leave — a day the project works — snaps past it and names whose calendar", () => {
  const { sheet, ids } = site({ alice: ["2026-03-11"] });
  const pv = previewCalendarDrag(input(sheet, ids.wall, "move", "2026-03-02", "2026-03-11"), say(sheet))!;
  assert.equal(pv.ghosts.get(ids.wall)?.start, "2026-03-12", "Alice is away on Wednesday the 11th, so Wall starts Thursday");
  assert.match(pv.plan.text, /2026-03-11 is not a working day on Alice's own calendar/);
  // Control: with nobody's own calendar, the same drop lands where it was dropped and says nothing.
  const plain = { ...sheet, resourceCalendars: {} };
  const pv2 = previewCalendarDrag(input(plain, ids.wall, "move", "2026-03-02", "2026-03-11"), say(plain))!;
  assert.equal(pv2.ghosts.get(ids.wall)?.start, "2026-03-11");
  assert.doesNotMatch(pv2.plan.text, /not a working day/);
});

test("⛔ a task on its OWN named calendar is said by that calendar's name", () => {
  const { sheet, ids } = site({ cells: (c) => ({ Dig: { [c("calendar")]: "cal_four" } }) });
  const four: Sheet = {
    ...sheet,
    schedule: { ...sheet.schedule, calendars: [{ id: "cal_four", name: "Four-day week", workdays: ["monday", "tuesday", "wednesday", "thursday"], hoursPerDay: 10 }] },
  };
  const pv = previewCalendarDrag(input(four, ids.dig, "move", "2026-03-02", "2026-03-06"), say(four))!;
  assert.equal(pv.ghosts.get(ids.dig)?.start, "2026-03-09", "Friday is off on the four-day week");
  assert.match(pv.plan.text, /2026-03-06 is not a working day on the Four-day week calendar \(the task's own\) — Dig starts 2026-03-09\./);
});

test("⛔ a start held later by LOGIC is not called a day off — only a day the task does not work is", () => {
  const { sheet, ids } = site();
  const after = scheduleSheet(sheet)!;
  // Pour starts Monday 9 March because Dig runs to the 6th; Wednesday the 4th is a working day.
  assert.equal(startSnapSentence(sheet, after, ids.pour, "2026-03-04", say(sheet)), null);
  // Control: the Saturday before it IS a day off, and is said.
  assert.match(startSnapSentence(sheet, after, ids.pour, "2026-03-07", say(sheet)) ?? "", /2026-03-07 is not a working day/);
  // And a start that landed where asked says nothing at all.
  assert.equal(startSnapSentence(sheet, after, ids.pour, "2026-03-09", say(sheet)), null);
});

// ── The finish edge ──────────────────────────────────────────────────────────────────────────────

test("⛔ the finish edge lands ON the day it is dropped on: Friday → Monday is one working day longer, not three", () => {
  const { sheet, col, ids } = site();
  const pv = previewCalendarDrag(input(sheet, ids.dig, "finish", "2026-03-06", "2026-03-09"), say(sheet))!;
  assert.deepEqual(pv.plan.writes.map((w) => [w.columnId, w.value]), [[col("duration"), "6d"]]);
  assert.equal(pv.ghosts.get(ids.dig)?.finish, "2026-03-09", "it finishes on the Monday it was dropped on");
  // The Gantt's column-as-a-working-day reading of the same three columns — the reason the unit differs.
  const gantt = planBarDrag({ sheet, result: scheduleSheet(sheet)!, drag: { rowId: ids.dig, zone: "resize-finish", dxDays: 3 }, nameOf: rowNameOf(sheet) })!;
  assert.equal(gantt.writes[0]?.value, "8d");
  // And shorter: Friday back to Wednesday is two working days off.
  const shorter = planCalendarDrag(input(sheet, ids.dig, "finish", "2026-03-06", "2026-03-04"), say(sheet))!;
  assert.equal(shorter.writes[0]?.value, "3d");
});

test("⛔ a finish dropped on a Saturday stays on Friday — nothing written, and the reason said", () => {
  const { sheet, ids } = site();
  const p = planCalendarDrag(input(sheet, ids.dig, "finish", "2026-03-06", "2026-03-07"), say(sheet))!;
  assert.deepEqual(p.writes, []);
  assert.match(p.text, /2026-03-07 is not a working day on the project calendar — Dig finishes 2026-03-06\./);
  // A week further, onto Sunday the 15th: five working days longer, landing on Friday the 13th — said.
  const pv = previewCalendarDrag(input(sheet, ids.dig, "finish", "2026-03-06", "2026-03-15"), say(sheet))!;
  assert.equal(pv.plan.writes[0]?.value, "10d");
  assert.equal(pv.ghosts.get(ids.dig)?.finish, "2026-03-13");
  assert.match(pv.plan.text, /2026-03-15 is not a working day on the project calendar — Dig finishes 2026-03-13\./);
  // Control: a weekday drop says nothing of the kind.
  assert.doesNotMatch(previewCalendarDrag(input(sheet, ids.dig, "finish", "2026-03-06", "2026-03-12"), say(sheet))!.plan.text, /not a working day/);
  // ⚠ Nor does a finish that could not reach a WORKING day for another reason: dragged back past its
  // own start (Friday 27 February), Dig stops at one day, on Monday the 2nd — that is not a day off.
  const past = previewCalendarDrag(input(sheet, ids.dig, "finish", "2026-03-06", "2026-02-27"), say(sheet))!;
  assert.equal(past.plan.writes[0]?.value, "1d");
  assert.equal(past.ghosts.get(ids.dig)?.finish, "2026-03-02");
  assert.doesNotMatch(past.plan.text, /not a working day/);
});

test("⛔ the finish edge counts the task's OWN working days — Alice's leave is not a day of the task", () => {
  const { sheet, col, ids } = site({ alice: ["2026-03-10"] });
  // Wall 2–6 March; dropped on Wednesday the 11th. Alice works Monday the 9th and the 11th, not the 10th.
  const pv = previewCalendarDrag(input(sheet, ids.wall, "finish", "2026-03-06", "2026-03-11"), say(sheet))!;
  assert.deepEqual(pv.plan.writes.map((w) => [w.columnId, w.value]), [[col("duration"), "7d"]]);
  assert.equal(pv.ghosts.get(ids.wall)?.finish, "2026-03-11");
  // Control: on the project calendar the same drop is three working days.
  const plain = { ...sheet, resourceCalendars: {} };
  assert.equal(planCalendarDrag(input(plain, ids.wall, "finish", "2026-03-06", "2026-03-11"), say(plain))!.writes[0]?.value, "8d");
});

test("⛔ an ELAPSED duration counts calendar days at the finish edge — a cure runs through the weekend", () => {
  const { sheet, ids } = site();
  // Cure 5ed: Monday 2 – Friday 6 March. Dropped on Monday the 9th: three calendar days more.
  const p = planCalendarDrag(input(sheet, ids.cure, "finish", "2026-03-06", "2026-03-09"), say(sheet))!;
  assert.equal(p.writes[0]?.value, "8ed", "working days would have said 6ed");
});

test("⛔ a FINISHED task's finish edge moves its Actual finish by calendar days, as the Gantt's does", () => {
  const { sheet, col, ids } = site({ cells: (c) => ({ Dig: { [c("actualStart")]: "2026-03-02", [c("actualFinish")]: "2026-03-06" } }) });
  const p = planCalendarDrag(input(sheet, ids.dig, "finish", "2026-03-06", "2026-03-09"), say(sheet))!;
  assert.deepEqual(p.writes.map((w) => [w.columnId, w.value]), [[col("actualFinish"), "2026-03-09"]]);
});

test("a milestone has no finish edge, and a summary is refused — each in words", () => {
  const { sheet, ids } = site();
  const m = planCalendarDrag(input(sheet, ids.handover, "finish", "2026-03-12", "2026-03-13"), say(sheet))!;
  assert.deepEqual(m.writes, []);
  assert.equal(m.text, MILESTONE_RESIZE_REFUSAL);
  const base = site();
  const parent = createRow({ [base.sheet.columns[0]!.id]: "Phase" }, null, orderBetween(null, base.sheet.rows[0]!.order ?? null));
  const nested: Sheet = { ...base.sheet, rows: [parent, ...base.sheet.rows.map((r) => (r.id === base.ids.dig ? { ...r, parentId: parent.id } : r))] };
  const s = planCalendarDrag(input(nested, parent.id, "finish", "2026-03-06", "2026-03-09"), say(nested))!;
  assert.equal(s.text, SUMMARY_REFUSAL);
});

test("workingDayDelta counts the working days crossed, signed", () => {
  const weekdays = (d: DayIndex) => ![0, 6].includes(new Date(d * 86400000).getUTCDay());
  assert.equal(workingDayDelta(weekdays, D("2026-03-06"), D("2026-03-09")), 1);
  assert.equal(workingDayDelta(weekdays, D("2026-03-09"), D("2026-03-06")), -1);
  assert.equal(workingDayDelta(weekdays, D("2026-03-06"), D("2026-03-08")), 0);
  assert.equal(workingDayDelta(weekdays, D("2026-03-02"), D("2026-03-13")), 9);
});

// ── One undo step, and an open scenario takes the write ─────────────────────────────────────────

test("⛔ a calendar drag commits as ONE undo step — the constraint and its date together", () => {
  const { sheet, col, ids } = site();
  const store = useSheetStore.getState();
  store.setSheet(sheet);
  const st = useSheetStore.getState();
  const pv = previewCalendarDrag(input(st.sheet, ids.dig, "move", "2026-03-02", "2026-03-04", { result: st.derived! }), say(st.sheet))!;
  const before = useSheetStore.getState().past.length;
  const wrote = commitDragPlan(pv.plan, {
    getSheet: () => useSheetStore.getState().sheet,
    setCells: (w) => useSheetStore.getState().setCells(w as never),
    show: () => {},
  });
  assert.equal(wrote, true);
  assert.equal(useSheetStore.getState().past.length, before + 1, "one history entry");
  const cell = (k: string) => useSheetStore.getState().sheet.rows.find((r) => r.id === ids.dig)!.cells[col(k)];
  assert.equal(cell("constraintDate"), "2026-03-04");
  useSheetStore.getState().undo();
  assert.ok(!cell("constraint") && !cell("constraintDate"), "one Undo takes back both cells");
});

test("⛔ while a scenario is open, a calendar drag lands in the SCENARIO and the live schedule is untouched", () => {
  const { sheet, col, ids } = site();
  const SCN = "scn_calendar0000000000000001";
  useSheetStore.getState().setSheet({ ...sheet, scenarios: [forkScenario(sheet, { id: SCN, name: "Recovery", createdAt: "2026-10-20T00:00:00Z" })] });
  useSheetStore.getState().editScenario(SCN);
  const st = useSheetStore.getState();
  const pv = previewCalendarDrag(input(st.sheet, ids.dig, "move", "2026-03-02", "2026-03-04", { result: st.derived! }), say(st.sheet))!;
  commitDragPlan(pv.plan, { getSheet: () => useSheetStore.getState().sheet, setCells: (w) => useSheetStore.getState().setCells(w as never), show: () => {} });
  const scenario = useSheetStore.getState().sheet.scenarios.find((s) => s.id === SCN)!;
  assert.equal(scenario.rows.find((r) => r.id === ids.dig)!.cells[col("constraintDate")], "2026-03-04", "the scenario holds the drag");
  assert.ok(!liveSheet(useSheetStore.getState()).rows.find((r) => r.id === ids.dig)!.cells[col("constraintDate")], "the live schedule does not");
});

// ── What the calendar draws ──────────────────────────────────────────────────────────────────────

test("⛔ a task's OWN day off is found inside its span — not the project's weekend, not a project-calendar row", () => {
  const { sheet, ids } = site({ alice: ["2026-03-04"] });
  const result = scheduleSheet(sheet)!;
  // Wall: 2–6 March, but Alice is away on Wednesday the 4th, so it runs to Monday the 9th.
  assert.equal(result.tasks.get(ids.wall)?.finish, "2026-03-09");
  const off = ownDaysOff(sheet, result, [ids.dig, ids.wall], D("2026-02-23"), D("2026-03-29"), say(sheet).personName);
  assert.deepEqual([...(off.get(ids.wall)?.days ?? [])], [D("2026-03-04")], "the leave day and only it — Saturday and Sunday are the project's");
  assert.match(off.get(ids.wall)!.words, /Alice's own calendar/);
  assert.equal(off.has(ids.dig), false, "Dig is on the project calendar — nothing of its own to mark");
});

test("a held drag's ghost is cut at the week's edge, on its row's own lane", () => {
  const { sheet, ids } = site();
  const result = scheduleSheet(sheet)!;
  const grid = calendarGrid({ anchor: "2026-03-02", mode: "month", result, rowIds: [ids.dig, ids.pour, ids.wall] });
  const lane = grid.weeks.flatMap((w) => w.segments).find((s) => s.rowId === ids.dig)!.lane;
  const ghosts = ghostSegments(grid, new Map([[ids.dig, { startDay: D("2026-03-05"), finishDay: D("2026-03-11"), role: "task" as const }]]));
  const week = (d: string) => grid.weeks.findIndex((w) => w.days.includes(D(d)));
  assert.deepEqual(
    ghosts.map((g) => [g.week, g.fromCol, g.toCol, g.lane]),
    [[week("2026-03-05"), 3, 6, lane], [week("2026-03-09"), 0, 2, lane]],
  );
});

test("⛔ a recurring task's own row is not drawn; each occurrence is, and a drag moves ONE of them", () => {
  const { sheet, col } = site();
  const made = planCreateRecurring(sheet, { name: "Site meeting", pattern: { every: "week", interval: 1, weekdays: [2], monthBy: "day", dayOfMonth: 1, nth: 1, weekday: 1, start: "2026-03-02", endBy: "count", count: 3, until: null, duration: "1d" } });
  assert.ok(!("error" in made));
  const s = made.sheet;
  const result = scheduleSheet(s)!;
  const rows = calendarRowIds(s, result, null, "@nobody");
  assert.equal(rows.includes(made.summaryId), false, "the series row — a summary — is not a span");
  const occ = made.occurrences.map((o) => o.rowId as string);
  assert.ok(occ.every((id) => rows.includes(id)), "every occurrence is drawn");
  const pv = previewCalendarDrag(input(s, occ[1]!, "move", "2026-03-10", "2026-03-11"), say(s))!;
  assert.deepEqual([...new Set(pv.plan.writes.map((w) => w.rowId))], [occ[1]], "only the second meeting is written");
  assert.equal(pv.plan.writes.find((w) => w.columnId === col("constraintDate"))?.value, "2026-03-11");
  assert.ok(!pv.ghosts.has(occ[0]!) && !pv.ghosts.has(occ[2]!), "the other meetings stay where they are");
});

test("the person filter keeps one person's tasks, or nobody's", () => {
  const { sheet, ids } = site();
  const result = scheduleSheet(sheet)!;
  assert.deepEqual(calendarRowIds(sheet, result, ALICE, "@nobody"), [ids.wall]);
  assert.deepEqual(calendarRowIds(sheet, result, "@nobody", "@nobody"), [ids.dig, ids.pour, ids.cure, ids.handover]);
  assert.equal(calendarRowIds(sheet, result, null, "@nobody").length, 5);
});

test("start edge on Calendar shrinks from the left and extends left while anchoring finish", () => {
  const { sheet, col, ids } = site({
    cells: (c) => ({
      Wall: { [c("constraint")]: "startNoEarlierThan", [c("constraintDate")]: "2026-03-04" },
    }),
  });
  const pvExtend = previewCalendarDrag(input(sheet, ids.wall, "start", "2026-03-04", "2026-03-02", { earliest: logicEarliest(sheet, ids.wall) }), say(sheet))!;
  assert.equal(pvExtend.ghosts.get(ids.wall)?.start, "2026-03-02");
  assert.equal(pvExtend.ghosts.get(ids.wall)?.finish, "2026-03-10", "finish remains anchored");
  assert.equal(pvExtend.plan.writes.find((w) => w.columnId === col("duration"))?.value, "7d");

  const pvShrink = previewCalendarDrag(input(sheet, ids.wall, "start", "2026-03-04", "2026-03-06"), say(sheet))!;
  assert.equal(pvShrink.ghosts.get(ids.wall)?.start, "2026-03-06");
  assert.equal(pvShrink.ghosts.get(ids.wall)?.finish, "2026-03-10", "finish remains anchored on shrink");
  assert.equal(pvShrink.plan.writes.find((w) => w.columnId === col("duration"))?.value, "3d");

  const m = planCalendarDrag(input(sheet, ids.handover, "start", "2026-03-12", "2026-03-10"), say(sheet))!;
  assert.equal(m.text, MILESTONE_RESIZE_REFUSAL);
});

test("countWorkingDaysInclusive counts working days in either direction and floors at 1", () => {
  // 2026-03-06 is Fri, 07 Sat, 08 Sun, 09 Mon
  const isWork = (d: number) => d !== 1 && d !== 2;
  assert.equal(countWorkingDaysInclusive(0, 3, isWork), 2);
  assert.equal(countWorkingDaysInclusive(3, 0, isWork), 2);
  // Weekend-only selection still returns at least 1 day
  assert.equal(countWorkingDaysInclusive(1, 2, isWork), 1);
});

test("isoWeekNumber computes ISO-8601 week numbers across year boundaries", () => {
  assert.equal(isoWeekNumber(D("2025-12-29")), 1);
  assert.equal(isoWeekNumber(D("2026-01-01")), 1);
  assert.equal(isoWeekNumber(D("2026-01-05")), 2);
  assert.equal(isoWeekNumber(D("2026-12-28")), 53);
  assert.equal(isoWeekNumber(D("2026-12-31")), 53);
  assert.equal(isoWeekNumber(D("2027-01-04")), 1);
});
