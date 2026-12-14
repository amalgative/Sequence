import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule } from "./schedule";
import { checkQuality } from "./quality";
import { DEFAULT_CALENDAR, type CalendarDef } from "../calendar/calendar";
import type { ScheduleInput, TaskInput } from "./types";
import { createRow, createScheduleSheet } from "../../model/factory";
import { findSystemColumn, type ColumnId, type RowId, type Sheet } from "../../model";
import { encodeHammock, readHammock } from "../../model/hammockCell";
import { encodeLink } from "../../model/predecessorCell";
import { linkRefusal } from "../../model/linkEdit";
import { planSetHammock, planClearHammock } from "../hammockEdit";
import { planSplitAt } from "../splitEdit";
import { costOfFor } from "../cost";
import { ResourceSchema, RateSchema } from "../../model/resource";
import { AssignmentSchema } from "../../model/assignment";
import { deserialize, serialize } from "../../io/amsq";
import { toScheduleXer } from "../../io/export/xer";
import { importXer } from "../../io/import/xer";
import { toScheduleXml } from "../../io/export/scheduleXml";
import { proposeMove } from "../../render/scheduleMove";
import { zoneAt } from "../../render/gantt/hitTest";
import { barMenuEntries } from "../../render/gantt/barMenu";
import { conductor } from "../../conductor/actions";
import { describe } from "../../ui/resultSentence";
import { useSheetStore } from "../../store/sheetStore";

const MON = "2026-01-05"; // Monday
const col = (s: Sheet, k: string) => findSystemColumn(s.columns, k as never)!.id;

const baseInput = (tasks: TaskInput[], calendars: CalendarDef[] = [DEFAULT_CALENDAR], extra: Partial<ScheduleInput> = {}): ScheduleInput => ({
  tasks,
  calendars,
  projectCalendarId: calendars[0].id,
  projectStart: MON,
  ...extra,
});

test("§4.11: hammock spans non-adjacent & cross-branch rows across all four endpoint combinations", () => {
  const input = baseInput([
    { id: "S1", durationDays: 1 },
    { id: "A", parentId: "S1", durationDays: 3 },
    { id: "B", parentId: "S1", durationDays: 4, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
    { id: "S2", durationDays: 1 },
    { id: "C", parentId: "S2", durationDays: 2, predecessors: [{ from: "B", type: "FS", lagDays: 0 }] },
    {
      id: "H_SF",
      durationDays: 1,
      hammock: { start: { rowId: "A", end: "start" }, finish: { rowId: "C", end: "finish" } },
    },
    {
      id: "H_FF",
      durationDays: 1,
      hammock: { start: { rowId: "A", end: "finish" }, finish: { rowId: "B", end: "finish" } },
    },
    {
      id: "H_SS",
      durationDays: 1,
      hammock: { start: { rowId: "A", end: "start" }, finish: { rowId: "B", end: "start" } },
    },
    {
      id: "H_FS",
      durationDays: 1,
      hammock: { start: { rowId: "B", end: "finish" }, finish: { rowId: "C", end: "start" } },
    },
    // Summary containing a hammock + nested hammock spanning a summary
    { id: "SUP", durationDays: 1 },
    {
      id: "H_IN_SUM",
      parentId: "SUP",
      durationDays: 1,
      hammock: { start: { rowId: "S1", end: "start" }, finish: { rowId: "S2", end: "finish" } },
    },
    {
      id: "H_CHAINED",
      durationDays: 1,
      hammock: { start: { rowId: "H_IN_SUM", end: "start" }, finish: { rowId: "C", end: "finish" } },
    },
  ]);

  const res = schedule(input);
  assert.equal(res.cycles.length, 0);

  const a = res.tasks.get("A")!;
  const b = res.tasks.get("B")!;
  const c = res.tasks.get("C")!;
  const hsf = res.tasks.get("H_SF")!;
  assert.equal(hsf.role, "hammock");
  assert.equal(hsf.start, a.start);
  assert.equal(hsf.finish, c.finish);
  assert.equal(hsf.spanDays, 9); // 3 + 4 + 2 working days across two weeks
  assert.equal(hsf.critical, false);

  const hff = res.tasks.get("H_FF")!;
  assert.equal(hff.start, a.finish);
  assert.equal(hff.finish, b.finish);
  assert.equal(hff.spanDays, 5); // Wed + Thu + Fri + Mon + Tue

  const hss = res.tasks.get("H_SS")!;
  assert.equal(hss.start, a.start);
  assert.equal(hss.finish, b.start);

  const hfs = res.tasks.get("H_FS")!;
  assert.equal(hfs.start, b.finish);
  assert.equal(hfs.finish, c.start);
  assert.equal(hfs.spanDays, 2);

  const sup = res.tasks.get("SUP")!;
  const hInSum = res.tasks.get("H_IN_SUM")!;
  assert.equal(sup.role, "summary");
  assert.equal(sup.start, a.start);
  assert.equal(sup.finish, c.finish);
  assert.equal(sup.spanDays, hInSum.spanDays);
  assert.equal(res.tasks.get("H_CHAINED")!.spanDays, 9);
});

test("§4.11: hammock duration is read-only & calendar-aware (counts working time on its own calendar)", () => {
  const shutdownCal: CalendarDef = {
    id: "shutdown",
    name: "With 2d shutdown",
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    hoursPerDay: 8,
    exceptions: [
      { date: "2026-01-07", working: false },
      { date: "2026-01-08", working: false },
    ],
  };
  const sevenDayCal: CalendarDef = {
    id: "seven",
    name: "7-day",
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
    hoursPerDay: 8,
    exceptions: [],
  };

  const res = schedule(
    baseInput(
      [
        { id: "A", durationDays: 5, calendarId: "seven" }, // Mon Jan 5 .. Fri Jan 9
        { id: "B", durationDays: 5, calendarId: "seven", predecessors: [{ from: "A", type: "FS", lagDays: 0 }] }, // Sat Jan 10 .. Wed Jan 14
        {
          id: "H_SHUTDOWN",
          durationDays: 99, // ignored authored cell
          calendarId: "shutdown",
          hammock: { start: { rowId: "A", end: "start" }, finish: { rowId: "B", end: "finish" } },
        },
        {
          id: "H_SEVEN",
          durationDays: 1,
          calendarId: "seven",
          hammock: { start: { rowId: "A", end: "start" }, finish: { rowId: "B", end: "finish" } },
        },
      ],
      [sevenDayCal, shutdownCal],
    ),
  );

  // Jan 5..Jan 14 = 10 calendar days, 2 weekend days (Jan 10, 11), 2 shutdown days (Jan 7, 8) = 6 working days
  assert.equal(res.tasks.get("H_SHUTDOWN")!.spanDays, 6);
  assert.equal(res.tasks.get("H_SEVEN")!.spanDays, 10);
});

test("§4.11: cycles involving hammocks (driving, self-anchored, mutual, ancestor) are rejected as cycles", () => {
  // 1. Hammock -> Task -> Hammock endpoint cycle
  const drivingCycle = schedule(
    baseInput([
      { id: "A", durationDays: 3 },
      { id: "B", durationDays: 2, predecessors: [{ from: "H", type: "FS", lagDays: 0 }] },
      { id: "H", durationDays: 1, hammock: { start: { rowId: "A", end: "start" }, finish: { rowId: "B", end: "finish" } } },
    ]),
  );
  assert.ok(drivingCycle.cycles.length > 0, "hammock driving one of its endpoints must be rejected as a cycle");

  // 2. Self-anchored hammock
  const selfCycle = schedule(
    baseInput([
      { id: "H", durationDays: 1, hammock: { start: { rowId: "H", end: "start" }, finish: { rowId: "H", end: "finish" } } },
    ]),
  );
  assert.ok(selfCycle.cycles.length > 0, "self-anchored hammock must be rejected as a cycle");

  // 3. Mutual hammock cycle
  const mutualCycle = schedule(
    baseInput([
      { id: "A", durationDays: 3 },
      { id: "H1", durationDays: 1, hammock: { start: { rowId: "A", end: "start" }, finish: { rowId: "H2", end: "finish" } } },
      { id: "H2", durationDays: 1, hammock: { start: { rowId: "A", end: "start" }, finish: { rowId: "H1", end: "finish" } } },
    ]),
  );
  assert.ok(mutualCycle.cycles.length > 0, "mutual hammock dependency must be rejected as a cycle");

  // 4. Hammock anchored to its own parent summary
  const summaryAncestorCycle = schedule(
    baseInput([
      { id: "S", durationDays: 1 },
      { id: "A", parentId: "S", durationDays: 3 },
      { id: "H", parentId: "S", durationDays: 1, hammock: { start: { rowId: "S", end: "start" }, finish: { rowId: "S", end: "finish" } } },
    ]),
  );
  assert.ok(summaryAncestorCycle.cycles.length > 0, "hammock anchored to its parent summary must be rejected as a cycle");

  // 5. Non-cyclic outgoing link from a hammock is stripped with warning (§4.11)
  const nonCyclic = schedule(
    baseInput([
      { id: "A", durationDays: 3 },
      { id: "B", durationDays: 3, predecessors: [{ from: "A", type: "FS", lagDays: 0 }] },
      { id: "H", durationDays: 1, hammock: { start: { rowId: "A", end: "start" }, finish: { rowId: "B", end: "finish" } } },
      { id: "C", durationDays: 2, predecessors: [{ from: "H", type: "FS", lagDays: 0 }] },
    ]),
  );
  assert.equal(nonCyclic.cycles.length, 0);
  assert.ok(nonCyclic.warnings.some((w) => w.includes("hammock row H as a predecessor")));
  // C stays on MON because its disallowed link from H is stripped
  assert.equal(nonCyclic.tasks.get("C")!.start, MON);
});

test("§4.11: broken hammock keeps last span & cost after endpoint deletion, survives .amsq save/reload, and restores on undo", () => {
  const base = createScheduleSheet("LOE Project");
  const nameCol = base.columns[0].id;
  const durCol = col(base, "duration");
  const predCol = col(base, "predecessors");
  const hamCol = col(base, "hammock");

  const a = createRow({ [nameCol]: "Excavate", [durCol]: "5d" });
  const b = createRow({
    [nameCol]: "Handover",
    [durCol]: "5d",
    [predCol]: [encodeLink({ from: a.id, type: "FS", lagDays: 0 })],
  });
  const h = createRow({
    [nameCol]: "Tower crane hire",
    [durCol]: "1d",
    [hamCol]: encodeHammock({ start: { rowId: a.id, end: "start" }, finish: { rowId: b.id, end: "finish" } }),
  });

  const pool = [
    ResourceSchema.parse({
      id: "res_crane",
      name: "Tower Crane",
      kind: "equipment",
      rates: [RateSchema.parse({ id: "rate_1", name: "Standard", amount: 500, unit: "day", effectiveFrom: null })],
    }),
  ];
  const initial: Sheet = {
    ...base,
    schedule: { ...base.schedule, projectStart: MON },
    resourcingEnabled: true,
    costingEnabled: true,
    rows: [a, b, h],
    assignments: {
      [h.id]: [AssignmentSchema.parse({ id: "asg_1", resourceId: "res_crane", units: 1, unitKind: "headcount", rateName: "Standard" })],
    },
  };

  useSheetStore.getState().setSheet(initial);
  const beforeResult = useSheetStore.getState().derived!;
  const beforeH = beforeResult.tasks.get(h.id)!;
  assert.equal(beforeH.spanDays, 10);
  assert.equal(costOfFor(useSheetStore.getState().sheet, beforeResult, pool)(h.id), 5000);

  // Stretch endpoint B from 5d to 8d -> cost stretches proportionally without editing hammock duration
  useSheetStore.getState().setCell(b.id as RowId, durCol as ColumnId, "8d");
  const stretchedResult = useSheetStore.getState().derived!;
  assert.equal(stretchedResult.tasks.get(h.id)!.spanDays, 13);
  assert.equal(costOfFor(useSheetStore.getState().sheet, stretchedResult, pool)(h.id), 6500);

  // Delete finish endpoint B -> hammock stays broken, keeps 13d span and $6,500 cost!
  useSheetStore.getState().deleteRows([b.id as RowId]);
  const brokenState = useSheetStore.getState();
  const brokenH = brokenState.derived!.tasks.get(h.id)!;
  assert.equal(brokenH.role, "hammock");
  assert.equal(brokenH.explanation.hammock?.broken, true);
  assert.equal(brokenH.spanDays, 13);
  assert.equal(costOfFor(brokenState.sheet, brokenState.derived, pool)(h.id), 6500);
  assert.ok(brokenState.derived!.warnings.some((w) => w.includes("broken hammock")));

  // Survives schema 9 .amsq serialize / deserialize round-trip
  const reloaded = deserialize(serialize(brokenState.sheet));
  const rawAfter = reloaded.rows.find((r) => r.id === h.id)!.cells[hamCol];
  const readAfter = readHammock(rawAfter);
  assert.ok("hammock" in readAfter && readAfter.hammock?.fallback);

  // Single undo restores both deleted endpoint B and healthy unbroken hammock!
  useSheetStore.getState().undo();
  const restored = useSheetStore.getState().derived!.tasks.get(h.id)!;
  assert.equal(restored.explanation.hammock?.broken, false);
  assert.equal(restored.spanDays, 13);
});

test("DCMA quality checks treat healthy hammocks cleanly and reject disallowed direct edits", () => {
  const base = createScheduleSheet("QA");
  const nameCol = base.columns[0].id;
  const durCol = col(base, "duration");
  const predCol = col(base, "predecessors");
  const hamCol = col(base, "hammock");

  const a = createRow({ [nameCol]: "Start task", [durCol]: "3d" });
  const b = createRow({ [nameCol]: "End task", [durCol]: "3d", [predCol]: [encodeLink({ from: a.id, type: "FS", lagDays: 0 })] });
  const h = createRow({
    [nameCol]: "Site cabin",
    [durCol]: "60d", // high stale authored cell ignored
    [hamCol]: encodeHammock({ start: { rowId: a.id, end: "start" }, finish: { rowId: b.id, end: "finish" } }),
  });
  const sheet: Sheet = { ...base, schedule: { ...base.schedule, projectStart: MON }, rows: [a, b, h] };

  const input: ScheduleInput = baseInput([
    { id: a.id, durationDays: 3 },
    { id: b.id, durationDays: 3, predecessors: [{ from: a.id, type: "FS", lagDays: 0 }] },
    {
      id: h.id,
      durationDays: 60,
      hammock: { start: { rowId: a.id, end: "start" }, finish: { rowId: b.id, end: "finish" } },
    },
  ]);
  const res = schedule(input);
  const checks = checkQuality(input, res);
  assert.equal(checks.find((c) => c.ref === "1")!.status, "pass", "hammock has no open-end penalty");
  assert.equal(checks.find((c) => c.ref === "8")!.status, "pass", "hammock excluded from high-duration check");
  assert.equal(checks.find((c) => c.ref === "12")!.status, "pass", "critical path test still passes");

  // Edit / UI guard checks
  assert.ok(linkRefusal(sheet, h.id, a.id)?.includes("cannot be a predecessor"));
  assert.ok(linkRefusal(sheet, a.id, h.id)?.includes("endpoints"));
  assert.ok("error" in planSplitAt(sheet, res, h.id, MON, 1, "Site cabin"));
  assert.equal(proposeMove(sheet, res, h.id, 3).kind, "noop");
  assert.equal(zoneAt({ x: 100, y: 10, width: 80, height: 20, role: "hammock" }, 120, 15, 0), "none");

  const menu = barMenuEntries({
    sheet,
    result: res,
    rowId: h.id,
    identity: "Tester",
    nameOf: () => "Site cabin",
    splitAt: { date: MON },
  });
  assert.equal(menu.find((m) => m.id === "linkTo")?.disabled, true);
  assert.equal(menu.find((m) => m.id === "constraint")?.disabled, true);
  assert.equal(menu.find((m) => m.id === "splitHere")?.disabled, true);
  assert.equal(menu.find((m) => m.id === "traceDrivers")?.disabled, true);
});

test("conductor actions row.setHammock / row.clearHammock & interchange exports handle hammocks honestly", async () => {
  const base = createScheduleSheet("Actions");
  const nameCol = base.columns[0].id;
  const durCol = col(base, "duration");
  const predCol = col(base, "predecessors");
  const a = createRow({ [nameCol]: "Task A", [durCol]: "4d" });
  const b = createRow({ [nameCol]: "Task B", [durCol]: "4d", [predCol]: [encodeLink({ from: a.id, type: "FS", lagDays: 0 })] });
  const h = createRow({ [nameCol]: "Support", [durCol]: "1d" });
  const sheet: Sheet = { ...base, schedule: { ...base.schedule, projectStart: MON }, rows: [a, b, h] };

  useSheetStore.getState().setSheet(sheet);
  const setRes = await conductor.dispatch("row.setHammock", {
    row: h.id,
    startRow: a.id,
    startEnd: "start",
    finishRow: b.id,
    finishEnd: "finish",
  });
  assert.equal(setRes.ok, true);
  assert.equal(describe("row.setHammock", setRes.result)?.kind, "message");
  assert.equal(useSheetStore.getState().derived!.tasks.get(h.id)!.role, "hammock");

  // Cycle refusal via planSetHammock when row already drives something
  const c = createRow({ [nameCol]: "Driven", [durCol]: "2d" });
  const driveSheet: Sheet = {
    ...base,
    rows: [a, h, { ...c, cells: { ...c.cells, [predCol]: [encodeLink({ from: h.id, type: "FS", lagDays: 0 })] } }],
  };
  assert.ok("error" in planSetHammock(driveSheet, h.id, a.id, "start", c.id, "finish", "Support"));

  // XER export emits TT_LOE + fidelity approximation note, and XER import preserves TT_LOE fidelity note
  const currentSheet = useSheetStore.getState().sheet;
  const currentDerived = useSheetStore.getState().derived!;
  const xer = toScheduleXer({ sheet: currentSheet, result: currentDerived, now: 1700000000000 });
  assert.ok(xer.includes("TT_LOE"), "XER export writes TT_LOE for hammock");
  const xerBack = importXer(xer);
  assert.ok(xerBack.report.entries.some((e) => e.what === "level-of-effort activity" && e.level === "approximated"));

  // Schedule XML export writes computed span duration
  const xml = toScheduleXml({ sheet: currentSheet, result: currentDerived, now: 1700000000000 });
  assert.ok(xml.includes("<Duration>PT64H0M0S</Duration>"), "Schedule XML writes computed 8d (64h) span for hammock");

  // Clear hammock restores ordinary task role
  const clearRes = await conductor.dispatch("row.clearHammock", { row: h.id });
  assert.equal(clearRes.ok, true);
  assert.equal(describe("row.clearHammock", clearRes.result)?.kind, "message");
  assert.equal(useSheetStore.getState().derived!.tasks.get(h.id)!.role, "task");
  assert.ok("error" in planClearHammock(useSheetStore.getState().sheet, h.id, "Support"));
});
