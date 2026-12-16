import { test } from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

import { createColumn, createRow, createScheduleSheet } from "../model/factory";
import { findSystemColumn } from "../model/column";
import { AssignmentSchema, type AssignmentsByRow } from "../model/assignment";
import { ResourceSchema } from "../model/resource";
import { newId } from "../model/ids";
import { buildBoard, shouldVirtualizeLane } from "../render/board/layout";
import { proposeLevelling } from "./levelling";
import { scheduleSheet } from "./bridge";

test("scale: buildBoard groups 5,000 rows in linear time and triggers lane virtualization", () => {
  const sheet = createScheduleSheet("Scale 5k Board");
  const statusCol = createColumn("Lane", "dropdown", {
    options: { choices: ["Backlog", "Active", "Review", "Done"] },
  });
  sheet.columns.push(statusCol);
  const nameCol = sheet.columns[0]!;
  const statuses = ["Backlog", "Active", "Review", "Done"];

  const rows = [];
  for (let i = 0; i < 5000; i++) {
    rows.push(
      createRow({
        [nameCol.id]: `Work package ${i + 1}`,
        [statusCol.id]: statuses[i % statuses.length]!,
      }),
    );
  }
  const populated = { ...sheet, rows };

  const t0 = performance.now();
  const board = buildBoard({
    sheet: populated,
    groupByColumnId: statusCol.id,
    fieldColumnIds: [nameCol.id],
  });
  const elapsedMs = performance.now() - t0;

  assert.ok(board);
  assert.equal(board.swimlanes.length, 1);
  const lanes = board.swimlanes[0]!.lanes.filter((l) => l.cards.length > 0);
  assert.equal(lanes.length, 4);
  let total = 0;
  for (const lane of lanes) {
    assert.equal(shouldVirtualizeLane(lane.cards.length), true);
    total += lane.cards.length;
  }
  assert.equal(total, 5000);
  assert.ok(elapsedMs < 3000, `buildBoard(5000) took ${elapsedMs.toFixed(1)}ms`);
});

test("scale: proposeLevelling resolves overlapping resource demand deterministically on 1,500 tasks", () => {
  const sheet = { ...createScheduleSheet("Scale 1.5k Levelling"), resourcingEnabled: true };
  sheet.schedule = { ...sheet.schedule, projectStart: "2026-03-02" };
  const nameCol = sheet.columns[0]!;
  const durCol = findSystemColumn(sheet.columns, "duration")!;
  const res = ResourceSchema.parse({ id: "res_lead", kind: "person", name: "Crew Alpha" });

  const assignments: AssignmentsByRow = {};
  const rows = [];
  for (let i = 0; i < 1500; i++) {
    const r = createRow({
      [nameCol.id]: `Task ${i + 1}`,
      [durCol.id]: "2d",
    });
    rows.push(r);
    // Overlap the first 12 tasks on day 1 so levelling resolves real conflicts inside a 1,500-task DAG.
    if (i < 12) {
      assignments[r.id] = [AssignmentSchema.parse({ id: newId("assignment"), resourceId: res.id, units: 100 })];
    }
  }
  const populated = { ...sheet, rows, assignments };
  assert.ok(scheduleSheet(populated)?.tasks.size === 1500);

  const t0 = performance.now();
  const first = proposeLevelling(populated, assignments, [res], { withinFloatOnly: false, maxPasses: 40 });
  const second = proposeLevelling(populated, assignments, [res], { withinFloatOnly: false, maxPasses: 40 });
  const elapsedMs = performance.now() - t0;

  assert.equal(first.unresolved.length, 0);
  assert.ok(first.moves.length > 0);
  assert.equal(first.basis, second.basis, "repeated levelling proposal must be deterministic");
  assert.ok(elapsedMs < 5000, `proposeLevelling(1500) took ${elapsedMs.toFixed(1)}ms`);
});

test("scale: buildBoard 6,000 rows & proposeLevelling 6,700 rows stay fast and deterministic", () => {
  const sheet = { ...createScheduleSheet("Scale 6.7k"), resourcingEnabled: true };
  sheet.schedule = { ...sheet.schedule, projectStart: "2026-03-02" };
  const statusCol = createColumn("Lane", "dropdown", {
    options: { choices: ["To Do", "In Progress", "Done"] },
  });
  sheet.columns.push(statusCol);
  const nameCol = sheet.columns[0]!;
  const durCol = findSystemColumn(sheet.columns, "duration")!;
  const res = ResourceSchema.parse({ id: "res_scale", kind: "person", name: "Scale Crew" });
  const lanes = ["To Do", "In Progress", "Done"];

  const assignments: AssignmentsByRow = {};
  const rows = [];
  for (let i = 0; i < 6700; i++) {
    const r = createRow({
      [nameCol.id]: `Item ${i + 1}`,
      [durCol.id]: "2d",
      [statusCol.id]: lanes[i % lanes.length]!,
    });
    rows.push(r);
    if (i < 16) {
      assignments[r.id] = [AssignmentSchema.parse({ id: newId("assignment"), resourceId: res.id, units: 100 })];
    }
  }
  const populated = { ...sheet, rows: rows.slice(0, 6000) };
  const b0 = performance.now();
  const board = buildBoard({
    sheet: populated,
    groupByColumnId: statusCol.id,
    fieldColumnIds: [nameCol.id],
  });
  const boardMs = performance.now() - b0;
  assert.ok(board);
  assert.ok(boardMs < 1500, `buildBoard(6000) took ${boardMs.toFixed(1)}ms`);

  const levSheet = { ...sheet, rows, assignments };
  const l0 = performance.now();
  const proposal = proposeLevelling(levSheet, assignments, [res], { withinFloatOnly: false, maxPasses: 120 });
  const levMs = performance.now() - l0;
  assert.equal(proposal.unresolved.length, 0);
  assert.equal(proposal.moves.length, 15);
  assert.ok(levMs < 4000, `proposeLevelling(6700) took ${levMs.toFixed(1)}ms`);
});
