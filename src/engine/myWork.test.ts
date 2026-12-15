import { test } from "node:test";
import assert from "node:assert/strict";
import "../conductor/actions";
import { conductor } from "../conductor/conductor";
import { useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { useMyWorkViewStore } from "../state/myWorkViewStore";
import { evaluateMyWork } from "./myWork";
import { createRow, createScheduleSheet } from "../model/factory";
import { AssignmentSchema } from "../model/assignment";
import { ResourceSchema } from "../model/resource";
import { newId } from "../model/ids";

function setupMultiSheetProject() {
  const alex = ResourceSchema.parse({ id: newId("resource"), kind: "person", name: "Alex", contact: "alex@example.com" });
  const priya = ResourceSchema.parse({ id: newId("resource"), kind: "person", name: "Priya", contact: "priya@example.com" });
  useResourcePoolStore.setState({ pool: [alex, priya] });

  // Reference "asOf" is Wednesday 2026-04-08 (overdue < 04-08, thisWeek 04-08..04-14, nextWeek 04-15..04-21, upcoming >= 04-22)
  const s1 = createScheduleSheet("Main Building");
  s1.schedule.projectStart = "2026-04-01";
  s1.schedule.dataDate = "2026-04-08";

  const col = (sh: typeof s1, sys: string) => sh.columns.find((c) => c.system === sys)!;
  const name1 = s1.columns[0]!;
  const dur1 = col(s1, "duration");
  const owner1 = col(s1, "owner");
  const constraint1 = col(s1, "constraint");
  const constraintDate1 = col(s1, "constraintDate");
  const phys1 = col(s1, "percentCompletePhysical");
  const actFin1 = col(s1, "actualFinish");

  // 1) Overdue task owned by Alex (constrained mustFinishOn Apr 3 < Apr 8)
  const rOverdue = createRow({
    [name1.id]: "Piling inspection",
    [dur1.id]: "3d",
    [owner1.id]: "Alex",
    [constraint1.id]: "mustFinishOn",
    [constraintDate1.id]: "2026-04-03",
    [phys1.id]: 0.25,
  });
  // 2) Due this week owned by Priya, assigned to Alex (Apr 9, 2d -> Apr 10)
  const rThisWeek = createRow({
    [name1.id]: "Slab pour",
    [dur1.id]: "2d",
    [owner1.id]: "Priya",
    [constraint1.id]: "mustStartOn",
    [constraintDate1.id]: "2026-04-09",
  });
  // 3) Completed task owned by Alex
  const rDone = createRow({
    [name1.id]: "Site fencing",
    [dur1.id]: "2d",
    [owner1.id]: "Alex",
    [actFin1.id]: "2026-04-02",
    [phys1.id]: 1,
  });
  s1.rows.push(rOverdue, rThisWeek, rDone);
  s1.assignments[rThisWeek.id] = [
    AssignmentSchema.parse({ id: newId("assignment"), resourceId: alex.id, units: 100 }),
  ];

  // Sibling sheet with upcoming task assigned to Priya (Apr 22 -> Apr 24)
  const s2 = createScheduleSheet("Site Utilities");
  s2.schedule.projectStart = "2026-04-22";
  s2.schedule.dataDate = "2026-04-08";
  const name2 = s2.columns[0]!;
  const dur2 = col(s2, "duration");
  const constraint2 = col(s2, "constraint");
  const constraintDate2 = col(s2, "constraintDate");
  const rUpcoming = createRow({
    [name2.id]: "Storm drain tie-in",
    [dur2.id]: "3d",
    [constraint2.id]: "mustStartOn",
    [constraintDate2.id]: "2026-04-22",
  });
  s2.rows.push(rUpcoming);
  s2.assignments[rUpcoming.id] = [
    AssignmentSchema.parse({ id: newId("assignment"), resourceId: priya.id, units: 100 }),
  ];

  useSheetStore.getState().openProject([s1, s2], s1.id, {}, null);
  return { s1, s2, rOverdue, rThisWeek, rDone, rUpcoming, alex, priya };
}

test("evaluateMyWork aggregates across project sheets, separates Owner vs Assigned roles, and buckets by due window", () => {
  const { s1, s2, rOverdue, rThisWeek, rUpcoming } = setupMultiSheetProject();
  const pool = useResourcePoolStore.getState().pool;

  // All roles for Alex: owns Piling inspection (overdue) & assigned to Slab pour (dueThisWeek)
  const alexAll = evaluateMyWork({
    activeSheet: s1,
    sheets: [s1, s2],
    pool,
    person: "Alex",
    role: "all",
    asOf: "2026-04-08",
  });
  assert.equal(alexAll.sheetCount, 2);
  assert.equal(alexAll.summary.total, 2);
  assert.equal(alexAll.summary.overdue, 1);
  assert.equal(alexAll.summary.dueThisWeek, 1);
  assert.equal(alexAll.summary.completed, 1);
  assert.equal(alexAll.groups[0]!.bucket, "overdue");
  assert.equal(alexAll.groups[0]!.items[0]!.rowId, rOverdue.id);
  assert.equal(alexAll.groups[1]!.bucket, "dueThisWeek");
  assert.equal(alexAll.groups[1]!.items[0]!.rowId, rThisWeek.id);

  // Owner-only for Alex excludes Slab pour (where Alex is only assigned, not owner)
  const alexOwner = evaluateMyWork({
    activeSheet: s1,
    sheets: [s1, s2],
    pool,
    person: "Alex",
    role: "owner",
    asOf: "2026-04-08",
  });
  assert.equal(alexOwner.summary.total, 1);
  assert.equal(alexOwner.items[0]!.rowId, rOverdue.id);

  // Assigned-only for Alex excludes Piling inspection
  const alexAssigned = evaluateMyWork({
    activeSheet: s1,
    sheets: [s1, s2],
    pool,
    person: "Alex",
    role: "assigned",
    asOf: "2026-04-08",
  });
  assert.equal(alexAssigned.summary.total, 1);
  assert.equal(alexAssigned.items[0]!.rowId, rThisWeek.id);

  // Cross-sheet workload includes both Alex (2 open on Main Building) and Priya (2 open across 2 sheets!)
  const priyaWorkload = alexAll.workloadByPerson.find((w) => w.person === "Priya")!;
  assert.equal(priyaWorkload.openCount, 2);
  assert.deepEqual(priyaWorkload.sheetNames, ["Main Building", "Site Utilities"]);

  // IncludeCompleted surfaces Site fencing
  const withDone = evaluateMyWork({
    activeSheet: s1,
    sheets: [s1, s2],
    pool,
    person: "Alex",
    role: "all",
    asOf: "2026-04-08",
    includeCompleted: true,
  });
  assert.equal(withDone.items.length, 3);
  assert.ok(withDone.groups.some((g) => g.bucket === "completed"));
  assert.ok(rUpcoming.id);
});

test("work.myWork, work.openMyWork, and work.updateItem update sibling sheet progress without switching active sheet", async () => {
  const { s1, s2, rUpcoming } = setupMultiSheetProject();

  const q = await conductor.dispatch("work.myWork", { person: "Priya", asOf: "2026-04-08" });
  assert.equal(q.ok, true);
  assert.equal((q.result as { summary: { total: number; upcoming: number } }).summary.total, 2);
  assert.equal((q.result as { summary: { upcoming: number } }).summary.upcoming, 1);

  const openRes = await conductor.dispatch("work.openMyWork", { person: "Priya" });
  assert.equal(openRes.ok, true);
  assert.equal(useMyWorkViewStore.getState().open, true);
  assert.equal(useMyWorkViewStore.getState().person, "Priya");
  useMyWorkViewStore.getState().close();

  // Inline progress update on sibling sheet s2 while s1 remains active
  const up = await conductor.dispatch("work.updateItem", {
    sheetId: s2.id,
    rowId: rUpcoming.id,
    percentPhysical: 60,
    asOf: "2026-04-08",
  });
  assert.equal(up.ok, true);
  assert.equal(useSheetStore.getState().sheet.id, s1.id);

  const updatedS2 = useSheetStore.getState().sheets.find((x) => x.id === s2.id)!;
  const phys2 = updatedS2.columns.find((c) => c.system === "percentCompletePhysical")!;
  assert.equal(updatedS2.rows[0]!.cells[phys2.id], 0.6);

  // Mark complete on sibling sheet s2 moves it to completed
  const doneRes = await conductor.dispatch("work.updateItem", {
    sheetId: s2.id,
    rowId: rUpcoming.id,
    markComplete: true,
    asOf: "2026-04-08",
  });
  assert.equal(doneRes.ok, true);

  const after = await conductor.dispatch("work.myWork", { person: "Priya", asOf: "2026-04-08" });
  assert.equal(after.ok, true);
  assert.equal((after.result as { summary: { total: number; completed: number } }).summary.total, 1);
  assert.equal((after.result as { summary: { completed: number } }).summary.completed, 1);
});
