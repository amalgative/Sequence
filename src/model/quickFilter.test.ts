import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_QUICK_FILTER, isQuickFilterActive, matchesQuickFilter } from "./quickFilter";
import { demoSheet } from "./factory";
import { makeValueReader } from "./formatting";
import { scheduleSheet } from "../engine/bridge";
import { toDayIndex } from "./dates";

test("isQuickFilterActive detects empty vs active filter states", () => {
  assert.equal(isQuickFilterActive(EMPTY_QUICK_FILTER), false);
  assert.equal(isQuickFilterActive({ ...EMPTY_QUICK_FILTER, text: "   " }), false);
  assert.equal(isQuickFilterActive({ ...EMPTY_QUICK_FILTER, text: "Excavate" }), true);
  assert.equal(isQuickFilterActive({ ...EMPTY_QUICK_FILTER, criticalOnly: true }), true);
  assert.equal(isQuickFilterActive({ ...EMPTY_QUICK_FILTER, milestonesOnly: true }), true);
  assert.equal(isQuickFilterActive({ ...EMPTY_QUICK_FILTER, incompleteOnly: true }), true);
  assert.equal(isQuickFilterActive({ ...EMPTY_QUICK_FILTER, overdueOnly: true }), true);
  assert.equal(isQuickFilterActive({ ...EMPTY_QUICK_FILTER, dueIn7DaysOnly: true }), true);
  assert.equal(isQuickFilterActive({ ...EMPTY_QUICK_FILTER, thisWeekOnly: true }), true);
  assert.equal(isQuickFilterActive({ ...EMPTY_QUICK_FILTER, inProgressOnly: true }), true);
  assert.equal(isQuickFilterActive({ ...EMPTY_QUICK_FILTER, unassignedOnly: true }), true);
  assert.equal(isQuickFilterActive({ ...EMPTY_QUICK_FILTER, boardLinkedOnly: true }), true);
  assert.equal(isQuickFilterActive({ ...EMPTY_QUICK_FILTER, approvedOnly: true }), true);
  assert.equal(isQuickFilterActive({ ...EMPTY_QUICK_FILTER, reviseOnly: true }), true);
  assert.equal(isQuickFilterActive({ ...EMPTY_QUICK_FILTER, submittalsOnly: true }), true);
});

test("matchesQuickFilter evaluates text, critical, milestone, incomplete, and overdue combinations", () => {
  const sheet = demoSheet();
  const result = scheduleSheet(sheet)!;
  const read = makeValueReader(sheet.columns, sheet.rows, result);

  const milestoneRow = sheet.rows.find((r) => result.tasks.get(r.id)?.role === "milestone")!;
  const taskRow = sheet.rows.find((r) => result.tasks.get(r.id)?.role === "task")!;
  const msTask = result.tasks.get(milestoneRow.id)!;
  const tTask = result.tasks.get(taskRow.id)!;

  // milestonesOnly keeps milestone and excludes ordinary task
  assert.equal(
    matchesQuickFilter({
      row: milestoneRow,
      columns: sheet.columns,
      read,
      filter: { ...EMPTY_QUICK_FILTER, milestonesOnly: true },
      taskRole: msTask.role,
      isCritical: msTask.critical,
      percentComplete: msTask.percentCompleteDuration,
    }),
    true,
  );
  assert.equal(
    matchesQuickFilter({
      row: taskRow,
      columns: sheet.columns,
      read,
      filter: { ...EMPTY_QUICK_FILTER, milestonesOnly: true },
      taskRole: tTask.role,
      isCritical: tTask.critical,
      percentComplete: tTask.percentCompleteDuration,
    }),
    false,
  );

  // text filter matches row content
  assert.equal(
    matchesQuickFilter({
      row: taskRow,
      columns: sheet.columns,
      read,
      filter: { ...EMPTY_QUICK_FILTER, text: "excav" },
      taskRole: tTask.role,
    }),
    String(taskRow.cells[sheet.columns[0]!.id]).toLowerCase().includes("excav"),
  );

  // overdueOnly requires incomplete and past today or missed deadline
  const todayDay = toDayIndex("2099-01-01");
  assert.equal(
    matchesQuickFilter({
      row: taskRow,
      columns: sheet.columns,
      read,
      filter: { ...EMPTY_QUICK_FILTER, overdueOnly: true },
      percentComplete: 50,
      finishDay: tTask.finishDay,
      todayDay,
    }),
    true,
  );
  assert.equal(
    matchesQuickFilter({
      row: taskRow,
      columns: sheet.columns,
      read,
      filter: { ...EMPTY_QUICK_FILTER, overdueOnly: true, incompleteOnly: true },
      percentComplete: 100,
      finishDay: tTask.finishDay,
      todayDay,
    }),
    false,
  );

  // dueIn7DaysOnly matches incomplete rows finishing between today and today + 7
  const baseDay = toDayIndex("2026-06-10");
  assert.equal(
    matchesQuickFilter({
      row: taskRow,
      columns: sheet.columns,
      read,
      filter: { ...EMPTY_QUICK_FILTER, dueIn7DaysOnly: true },
      percentComplete: 0,
      finishDay: baseDay + 5,
      todayDay: baseDay,
    }),
    true,
  );
  assert.equal(
    matchesQuickFilter({
      row: taskRow,
      columns: sheet.columns,
      read,
      filter: { ...EMPTY_QUICK_FILTER, dueIn7DaysOnly: true },
      percentComplete: 0,
      finishDay: baseDay + 9,
      todayDay: baseDay,
    }),
    false,
  );

  // thisWeekOnly matches spans intersecting the ISO Mon..Sun week containing today
  assert.equal(
    matchesQuickFilter({
      row: taskRow,
      columns: sheet.columns,
      read,
      filter: { ...EMPTY_QUICK_FILTER, thisWeekOnly: true },
      startDay: toDayIndex("2026-06-08"),
      finishDay: toDayIndex("2026-06-12"),
      todayDay: baseDay, // Wednesday 2026-06-10 -> week is 2026-06-08..2026-06-14
    }),
    true,
  );
  assert.equal(
    matchesQuickFilter({
      row: taskRow,
      columns: sheet.columns,
      read,
      filter: { ...EMPTY_QUICK_FILTER, thisWeekOnly: true },
      startDay: toDayIndex("2026-06-15"),
      finishDay: toDayIndex("2026-06-19"),
      todayDay: baseDay,
    }),
    false,
  );

  // inProgressOnly keeps 0 < pct < 100
  assert.equal(
    matchesQuickFilter({ row: taskRow, columns: sheet.columns, read, filter: { ...EMPTY_QUICK_FILTER, inProgressOnly: true }, percentComplete: 45 }),
    true,
  );
  assert.equal(
    matchesQuickFilter({ row: taskRow, columns: sheet.columns, read, filter: { ...EMPTY_QUICK_FILTER, inProgressOnly: true }, percentComplete: 0 }),
    false,
  );
  assert.equal(
    matchesQuickFilter({ row: taskRow, columns: sheet.columns, read, filter: { ...EMPTY_QUICK_FILTER, inProgressOnly: true }, percentComplete: 100 }),
    false,
  );

  // unassignedOnly excludes rows with an assignee
  assert.equal(
    matchesQuickFilter({ row: taskRow, columns: sheet.columns, read, filter: { ...EMPTY_QUICK_FILTER, unassignedOnly: true }, hasAssignee: false }),
    true,
  );
  assert.equal(
    matchesQuickFilter({ row: taskRow, columns: sheet.columns, read, filter: { ...EMPTY_QUICK_FILTER, unassignedOnly: true }, hasAssignee: true }),
    false,
  );

  // slippedOnly keeps only tasks slipped past baseline
  assert.equal(
    matchesQuickFilter({ row: taskRow, columns: sheet.columns, read, filter: { ...EMPTY_QUICK_FILTER, slippedOnly: true }, slipped: true }),
    true,
  );
  assert.equal(
    matchesQuickFilter({ row: taskRow, columns: sheet.columns, read, filter: { ...EMPTY_QUICK_FILTER, slippedOnly: true }, slipped: false }),
    false,
  );

  // Studio link chips: boardLinkedOnly, approvedOnly, reviseOnly, submittalsOnly
  assert.equal(
    matchesQuickFilter({ row: taskRow, columns: sheet.columns, read, filter: { ...EMPTY_QUICK_FILTER, boardLinkedOnly: true }, hasStudioBoard: true }),
    true,
  );
  assert.equal(
    matchesQuickFilter({ row: taskRow, columns: sheet.columns, read, filter: { ...EMPTY_QUICK_FILTER, boardLinkedOnly: true }, hasStudioBoard: false }),
    false,
  );
  assert.equal(
    matchesQuickFilter({ row: taskRow, columns: sheet.columns, read, filter: { ...EMPTY_QUICK_FILTER, approvedOnly: true }, studioBoardApproval: "approved" }),
    true,
  );
  assert.equal(
    matchesQuickFilter({ row: taskRow, columns: sheet.columns, read, filter: { ...EMPTY_QUICK_FILTER, approvedOnly: true }, studioBoardApproval: "revise" }),
    false,
  );
  assert.equal(
    matchesQuickFilter({ row: taskRow, columns: sheet.columns, read, filter: { ...EMPTY_QUICK_FILTER, reviseOnly: true }, studioBoardApproval: "revise" }),
    true,
  );
  assert.equal(
    matchesQuickFilter({ row: taskRow, columns: sheet.columns, read, filter: { ...EMPTY_QUICK_FILTER, submittalsOnly: true }, hasSubmittals: true }),
    true,
  );
  assert.equal(
    matchesQuickFilter({ row: taskRow, columns: sheet.columns, read, filter: { ...EMPTY_QUICK_FILTER, submittalsOnly: true }, hasSubmittals: false }),
    false,
  );
});
