import { test } from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

import { createColumn, createRow, createScheduleSheet } from "../model/factory";
import { findSystemColumn } from "../model/column";
import { AssignmentSchema, type AssignmentsByRow } from "../model/assignment";
import { ResourceSchema } from "../model/resource";
import { newId } from "../model/ids";
import { buildBoard, shouldVirtualizeLane } from "../render/board/layout";
import { calendarGrid } from "../render/calendar/layout";
import { buildNetworkLayout } from "../output/networkDiagram";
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

test("scale: 5,000-row CPM schedule + 200-card / 60-swatch Design Board culling, export & Sheet Composer PDF stay fast", async () => {
  const { defaultMoodboardLayout, filterVisibleMoodboardCards } = await import("../model/moodboard");
  const { collectFinishSchedule, finishScheduleToCsv, finishScheduleToXlsx } = await import("../io/export/finishSchedule");
  const { composeArchitecturalSheets } = await import("../output/sheetComposer");
  const { pagesToPdf } = await import("../output/pdf");

  // 1. 5,000-row schedule CPM pass
  const sched = createScheduleSheet("Scale 5k CPM");
  const nameCol = sched.columns[0]!;
  const durCol = findSystemColumn(sched.columns, "duration")!;
  const schedRows = [];
  for (let i = 0; i < 5000; i++) {
    schedRows.push(createRow({ [nameCol.id]: `Task ${i + 1}`, [durCol.id]: "3d" }));
  }
  const c0 = performance.now();
  const res = scheduleSheet({ ...sched, rows: schedRows });
  const cpmMs = performance.now() - c0;
  assert.ok(res);
  assert.equal(res.tasks.size, 5000);
  assert.ok(cpmMs < 4000, `scheduleSheet(5000) took ${cpmMs.toFixed(1)}ms`);

  // 2. 200-card + 60-swatch Design Board culling, Finish Schedule CSV/XLSX & Sheet Composer PDF
  const board = createScheduleSheet("Scale 200 Board");
  const bName = board.columns[0]!;
  const mb = defaultMoodboardLayout();
  const bRows = [];
  for (let i = 0; i < 200; i++) {
    const r = createRow({ [bName.id]: `Board Card ${i + 1}` });
    bRows.push(r);
    mb.cards[String(r.id)] = {
      x: (i % 20) * 280,
      y: Math.floor(i / 20) * 260,
      w: 240,
      h: 220,
      z: i + 1,
      frame: "card",
      specKey: `C-${String(i + 1).padStart(3, "0")}`,
    };
  }
  for (let i = 0; i < 60; i++) {
    mb.swatches.push({
      id: `mbs_sc_${i}` as never,
      label: `Material ${i + 1}`,
      hex: "#8b7355",
      specKey: `M-${String(i + 1).padStart(2, "0")}`,
      supplier: `Supplier ${(i % 5) + 1}`,
      unitCost: 20 + i,
      unit: "sf",
      leadTimeWeeks: i % 4 === 0 ? 10 : 4,
      x: (i % 6) * 240,
      y: Math.floor(i / 6) * 90,
    });
  }
  const bigBoard = { ...board, rows: bRows, moodboard: mb };

  const cullInput = bRows.map((row) => ({ rowId: String(row.id), box: mb.cards[String(row.id)]! }));
  const tCull = performance.now();
  const vis = filterVisibleMoodboardCards(cullInput, { left: 0, top: 0, right: 1200, bottom: 800 }, { overscan: 200 });
  const cullMs = performance.now() - tCull;
  assert.ok(vis.length > 0 && vis.length < 200, `expected culling to reduce 200 cards, got ${vis.length}`);
  assert.ok(cullMs < 150, `filterVisibleMoodboardCards(200) took ${cullMs.toFixed(1)}ms`);

  const tFin = performance.now();
  const entries = collectFinishSchedule(bigBoard);
  const csv = finishScheduleToCsv(entries, bigBoard.name);
  const xlsx = finishScheduleToXlsx(entries, bigBoard.name, 0);
  const finMs = performance.now() - tFin;
  assert.equal(entries.length, 260);
  assert.ok(csv.length > 5000);
  assert.ok(xlsx.byteLength > 2000);
  assert.ok(finMs < 1000, `finish schedule export(260) took ${finMs.toFixed(1)}ms`);

  const tPdf = performance.now();
  const pages = composeArchitecturalSheets(
    [bigBoard],
    bigBoard,
    [
      {
        id: "sc_sheet",
        number: "ID-01",
        title: "Scale Sheet Set",
        pageSize: "11x17 landscape",
        layout: "stacked",
        sections: ["finishTable"],
      },
    ],
    { firmName: "Scale Studio", date: "2026-12-19" },
  );
  const pdf = pagesToPdf(pages);
  const pdfMs = performance.now() - tPdf;
  assert.ok(pages.length >= 2, `expected multi-page continuation for 60 swatches, got ${pages.length}`);
  assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), "%PDF-");
  assert.ok(pdfMs < 2000, `composeArchitecturalSheets+PDF(60) took ${pdfMs.toFixed(1)}ms`);
});

test("scale: calendarGrid and buildNetworkLayout handle 1,000-task schedules cleanly", () => {
  const sheet = createScheduleSheet("Scale 1k Calendar & Network");
  sheet.schedule = { ...sheet.schedule, projectStart: "2026-03-02" };
  const nameCol = sheet.columns[0]!;
  const durCol = findSystemColumn(sheet.columns, "duration")!;
  const predCol = findSystemColumn(sheet.columns, "predecessors")!;

  const rows: ReturnType<typeof createRow>[] = [];
  for (let i = 0; i < 1000; i++) {
    const prev: string[] = i > 0 && i % 5 !== 0 ? [`${rows[i - 1]!.id}:FS:0`] : [];
    rows.push(
      createRow({
        [nameCol.id]: `Activity ${i + 1}`,
        [durCol.id]: "2d",
        ...(prev.length ? { [predCol.id]: prev } : {}),
      }),
    );
  }
  const populated = { ...sheet, rows };
  const result = scheduleSheet(populated)!;
  assert.equal(result.tasks.size, 1000);
  const rowIds = rows.map((r) => String(r.id));

  const tCal = performance.now();
  const cal = calendarGrid({
    anchor: "2026-03-02",
    mode: "month",
    result,
    rowIds,
  });
  const calMs = performance.now() - tCal;
  assert.ok(cal.weeks.length >= 4);
  assert.ok(cal.weeks.reduce((sum, w) => sum + w.segments.length, 0) >= 1000);
  assert.ok(calMs < 1500, `calendarGrid(1000) took ${calMs.toFixed(1)}ms`);

  const tNet = performance.now();
  const net = buildNetworkLayout(populated, result, { includeSummaries: false });
  const netMs = performance.now() - tNet;
  assert.equal(net.nodes.length, 1000);
  for (const node of net.nodes) {
    assert.ok(Number.isFinite(node.x) && Number.isFinite(node.y), "network node coordinates must be finite");
  }
  assert.ok(netMs < 2000, `buildNetworkLayout(1000) took ${netMs.toFixed(1)}ms`);
});
