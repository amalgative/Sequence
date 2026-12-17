import { test } from "node:test";
import assert from "node:assert/strict";
import { createRow, createScheduleSheet } from "../model/factory";
import { findSystemColumn } from "../model";
import { captureBaseline } from "../model/baseline";
import { parseTimeCaptureInput } from "../model/timeCaptureImport";
import { scheduleSheet } from "./bridge";
import { asPlannedVsAsBuilt } from "./forensicDelay";
import { buildNetworkLayout } from "../render/network/networkLayout";
import { filterVisibleMoodboardCards } from "../model/moodboard";
import { AssignmentSchema } from "../model/assignment";
import { newId } from "../model/ids";
import { ResourceSchema } from "../model/resource";
import { proposeLevelling } from "./levelling";

const BUDGET_MS = 2500;

test("post-0.9.3 core engines meet 10,000-row performance budgets", () => {
  const N = 10_000;
  const sheet = createScheduleSheet("10k perf benchmark");
  const nameCol = sheet.columns.find((c) => c.type === "text")!.id;
  const durCol = findSystemColumn(sheet.columns, "duration")!.id;
  const predCol = findSystemColumn(sheet.columns, "predecessors")!.id;

  const rows = [];
  let prevId: string | null = null;
  for (let i = 0; i < N; i += 1) {
    const cells: Record<string, unknown> = {
      [nameCol]: `Activity ${i + 1}`,
      [durCol]: "2d",
    };
    // Chain in chunks of 100 so Kahn layering spans 100 layers with 9,900 edges without a 10k-deep chain
    if (prevId && i % 100 !== 0) {
      cells[predCol] = [`${prevId}:FS:0`];
    }
    const row = createRow(cells, null, String(i + 1).padStart(6, "0"));
    rows.push(row);
    prevId = String(row.id);
  }
  const fullSheet = { ...sheet, rows, scheduleEnabled: true };
  const derived = scheduleSheet(fullSheet);
  assert.ok(derived, "expected derived schedule for 10k rows");

  const tNet0 = performance.now();
  const net = buildNetworkLayout(fullSheet, derived);
  const netMs = performance.now() - tNet0;
  assert.equal(net.nodes.length, N);
  assert.equal(net.edges.length, N - N / 100);
  assert.ok(netMs < BUDGET_MS, `buildNetworkLayout took ${netMs.toFixed(1)} ms (budget ${BUDGET_MS} ms)`);

  const baseRows: Record<string, { start: string; finish: string; durationDays: number }> = {};
  for (const [id, t] of derived.tasks) {
    baseRows[id] = { start: t.start, finish: t.finish, durationDays: 2 };
  }
  const baseline = captureBaseline({
    id: "bl_perf",
    name: "Perf Baseline",
    takenAt: "2026-01-05T08:00:00Z",
    rows: baseRows,
    partial: false,
  });

  const tDelay0 = performance.now();
  const report = asPlannedVsAsBuilt(fullSheet, baseline, derived);
  const delayMs = performance.now() - tDelay0;
  assert.equal(report.rows.length, N);
  assert.ok(delayMs < BUDGET_MS, `asPlannedVsAsBuilt took ${delayMs.toFixed(1)} ms (budget ${BUDGET_MS} ms)`);

  const csvLines = ["rowId,approvedHours,period"];
  for (const r of rows) {
    csvLines.push(`${r.id},8,2026-W01`);
  }
  const csvText = csvLines.join("\n");

  const tTime0 = performance.now();
  const parsed = parseTimeCaptureInput(csvText, fullSheet);
  const timeMs = performance.now() - tTime0;
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.payload.entries.length, N);
  }
  assert.ok(timeMs < BUDGET_MS, `parseTimeCaptureInput took ${timeMs.toFixed(1)} ms (budget ${BUDGET_MS} ms)`);
});

test("Mood Board viewport culling (5,000 cards) and sparse multi-component levelling meet perf budgets", () => {
  const M = 5_000;
  const items = Array.from({ length: M }, (_, i) => ({
    rowId: `mb_${i}`,
    box: { x: (i % 50) * 280, y: Math.floor(i / 50) * 260, w: 244, h: 220, z: i + 1, frame: "card" as const },
  }));
  const tCull0 = performance.now();
  const visible = filterVisibleMoodboardCards(items, { left: 500, top: 500, right: 1900, bottom: 1400 });
  const cullMs = performance.now() - tCull0;
  assert.ok(visible.length > 0 && visible.length < 150, `unexpected visible subset size: ${visible.length}`);
  assert.ok(cullMs < 25, `filterVisibleMoodboardCards took ${cullMs.toFixed(1)} ms (budget 25 ms)`);

  // Multi-component incremental levelling (40 independent components of 30 rows, 1 over-allocated pair)
  const sheet = createScheduleSheet("Incremental levelling perf");
  const nameCol = sheet.columns.find((c) => c.type === "text")!.id;
  const durCol = findSystemColumn(sheet.columns, "duration")!.id;
  const predCol = findSystemColumn(sheet.columns, "predecessors")!.id;
  const rows = [];
  let prevId: string | null = null;
  for (let i = 0; i < 1200; i++) {
    const cells: Record<string, unknown> = { [nameCol]: `Task ${i + 1}`, [durCol]: "3d" };
    if (prevId && i % 30 !== 0) cells[predCol] = [`${prevId}:FS:0`];
    const r = createRow(cells, null, `lv_${String(i + 1).padStart(4, "0")}`);
    rows.push(r);
    prevId = String(r.id);
  }
  const resId = newId("resource");
  const pool = [ResourceSchema.parse({ id: resId, name: "Crew A", kind: "person" })];
  const assignments = {
    [rows[0]!.id]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: resId, units: 100, unitKind: "percent", driving: true })],
    [rows[1]!.id]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: resId, units: 100, unitKind: "percent", driving: true })],
  };
  const prog = { ...sheet, rows, scheduleEnabled: true, resourcingEnabled: true, assignments };
  const tLvl0 = performance.now();
  const proposal = proposeLevelling(prog, assignments, pool);
  const lvlMs = performance.now() - tLvl0;
  assert.equal(proposal.blocked, undefined);
  assert.ok(lvlMs < 500, `proposeLevelling took ${lvlMs.toFixed(1)} ms (budget 500 ms)`);
});
