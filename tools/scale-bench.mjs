#!/usr/bin/env node
/**
 * Large-schedule scale & performance benchmark (`1k`, `5k`, `10k` rows).
 *
 * Calls the real CPM scheduler, Earned Value rollup, Schedule of Values evaluator,
 * Search Everything index (full + 1-row incremental + query), and Record approved-hours
 * feed planner with anti-vacuity guards so every timing measures real work.
 *
 *   node --import tsx tools/scale-bench.mjs
 *   node --import tsx tools/scale-bench.mjs 10000
 */

import { performance } from "node:perf_hooks";
import { createColumn, createRow, createScheduleSheet } from "../src/model/factory.ts";
import { findSystemColumn } from "../src/model/column.ts";
import { BaselineSchema } from "../src/model/baseline.ts";
import { CostCodeSchema } from "../src/model/costCode.ts";
import { newId } from "../src/model/ids.ts";
import { scheduleSheet } from "../src/engine/bridge.ts";
import { projectEarnedValue } from "../src/engine/earnedValue.ts";
import { createSovSheet, evaluateSovSheet, findSovColumns } from "../src/engine/scheduleOfValues.ts";
import { SearchIndex } from "../src/engine/search.ts";
import { planRecordTimeFeed } from "../src/engine/interopBridge.ts";

const SIZES = process.argv.slice(2).length
  ? process.argv.slice(2).map((s) => Number(s)).filter((n) => Number.isFinite(n) && n > 0)
  : [1000, 5000, 10000];

const SOV_LINE_COUNT = 250;

function timed(fn) {
  const t0 = performance.now();
  const value = fn();
  return [performance.now() - t0, value];
}

function buildCorpus(n) {
  const base = createScheduleSheet(`Scale ${n}`);
  const sheet = {
    ...base,
    costingEnabled: true,
    schedule: { ...base.schedule, projectStart: "2026-03-02", dataDate: "2026-06-01" },
  };
  const costCodeCol =
    sheet.columns.find((c) => c.name.trim().toLowerCase() === "cost code") ??
    (() => {
      const c = createColumn("Cost code", "text");
      sheet.columns.push(c);
      return c;
    })();
  const physCol =
    findSystemColumn(sheet.columns, "percentCompletePhysical") ??
    (() => {
      const c = createColumn("% Complete (Physical)", "number", { system: "percentCompletePhysical" });
      sheet.columns.push(c);
      return c;
    })();
  const actualCol =
    findSystemColumn(sheet.columns, "actualCost") ??
    (() => {
      const c = createColumn("Actual cost", "currency", { system: "actualCost" });
      sheet.columns.push(c);
      return c;
    })();

  const nameCol = sheet.columns[0];
  const durCol = findSystemColumn(sheet.columns, "duration");
  const predCol = findSystemColumn(sheet.columns, "predecessors");

  const costCodes = Array.from({ length: SOV_LINE_COUNT }, (_, i) =>
    CostCodeSchema.parse({
      id: newId("costCode"),
      code: `CSI-${String(i + 1).padStart(3, "0")}`,
      name: `Trade Package ${i + 1}`,
      parentId: null,
    }),
  );

  const rows = [];
  const baselineRows = {};
  const hourEntries = [];

  for (let i = 0; i < n; i++) {
    const code = costCodes[i % SOV_LINE_COUNT].code;
    const prev = i > 0 && i % 10 !== 0 ? [`${rows[i - 1].id}:FS:0`] : [];
    const r = createRow({
      [nameCol.id]: `Package ${i + 1} ${i % 25 === 0 ? "Perforated Screen" : "Install"}`,
      [durCol.id]: "3d",
      [costCodeCol.id]: code,
      [physCol.id]: 0.5,
      [actualCol.id]: 480,
      ...(prev.length ? { [predCol.id]: prev } : {}),
    });
    rows.push(r);
    baselineRows[String(r.id)] = { start: "2026-03-02", finish: "2026-05-01", durationDays: 3, cost: 1000 };
    hourEntries.push({ rowId: String(r.id), approvedHours: 12, period: "2026-06", actualCost: 480 });
  }

  const bl = BaselineSchema.parse({
    id: "bl_scale_bench",
    name: "Baseline 1",
    takenAt: "2026-03-02T00:00:00.000Z",
    rows: baselineRows,
  });

  const populated = {
    ...sheet,
    rows,
    baselines: [bl],
    schedule: { ...sheet.schedule, primaryBaselineId: bl.id },
  };

  const sovSheet = createSovSheet({ name: "Scale SOV", direction: "outgoing" });
  const sovCols = findSovColumns(sovSheet);
  const sovRows = costCodes.map((cc, i) =>
    createRow({
      [sovCols.item.id]: String(i + 1).padStart(3, "0"),
      [sovCols.description.id]: cc.name,
      [sovCols.costCode.id]: cc.code,
      [sovCols.scheduledValue.id]: 50000,
      [sovCols.thisPeriod.id]: 25000,
    }),
  );

  return {
    sheet: populated,
    sovSheet: { ...sovSheet, rows: sovRows },
    costCodes,
    hoursPayload: {
      schemaVersion: 1,
      source: "record",
      project: `Scale ${n}`,
      entries: hourEntries,
    },
  };
}

console.log("Amalgative Sequence — Scale Benchmark (CPM · EV · SOV 250×N · Search · Time Feed)\n");
console.log(
  "    rows       CPM        EV   SOV(250)   Search(full)   Search(+1)   Query   TimeFeed",
);
console.log("  " + "─".repeat(86));

let failures = 0;
for (const n of SIZES) {
  const { sheet, sovSheet, costCodes, hoursPayload } = buildCorpus(n);

  const [cpmMs, derived] = timed(() => scheduleSheet(sheet));
  const [evMs, ev] = timed(() => projectEarnedValue(sheet, "cpi"));
  const [sovMs, sov] = timed(() => evaluateSovSheet(sovSheet, [sheet, sovSheet], costCodes, "USD", [], "2026-06-01"));

  const idx = new SearchIndex();
  const [searchFullMs] = timed(() => idx.update({ sheet, derived, settings: false }));
  const editedRows = sheet.rows.slice();
  const firstRow = editedRows[0];
  editedRows[0] = { ...firstRow, cells: { ...firstRow.cells, [sheet.columns[0].id]: "Edited Perforated Screen" } };
  const editedSheet = { ...sheet, rows: editedRows };
  const [searchIncMs] = timed(() => idx.update({ sheet: editedSheet, derived, settings: false }));
  const [queryMs, qRes] = timed(() => idx.query("Perforated Screen"));
  const [feedMs, feed] = timed(() => planRecordTimeFeed(sheet, hoursPayload, "suggest"));

  // Anti-vacuity checks
  if (!derived || derived.tasks.size !== n) {
    console.error(`FAIL (${n}): CPM scheduled ${derived?.tasks.size ?? 0} tasks`);
    failures++;
  }
  if (ev.project.ev === null || ev.project.ev <= 0) {
    console.error(`FAIL (${n}): EV total was ${ev.project.ev}`);
    failures++;
  }
  if (sov.lines.filter((l) => l.physicalPercent !== null).length !== SOV_LINE_COUNT) {
    console.error(`FAIL (${n}): SOV matched only ${sov.lines.filter((l) => l.physicalPercent !== null).length}/${SOV_LINE_COUNT} lines`);
    failures++;
  }
  if (idx.lastRowBuilds !== 1 || qRes.total === 0) {
    console.error(`FAIL (${n}): Search incremental builds=${idx.lastRowBuilds}, hits=${qRes.total}`);
    failures++;
  }
  if (feed.diffs.length !== n) {
    console.error(`FAIL (${n}): TimeFeed produced ${feed.diffs.length}/${n} diffs`);
    failures++;
  }

  console.log(
    `  ${String(n).padStart(6)}` +
      `  ${cpmMs.toFixed(1).padStart(7)}ms` +
      `  ${evMs.toFixed(1).padStart(7)}ms` +
      `  ${sovMs.toFixed(1).padStart(8)}ms` +
      `  ${searchFullMs.toFixed(1).padStart(11)}ms` +
      `  ${searchIncMs.toFixed(1).padStart(10)}ms` +
      `  ${queryMs.toFixed(1).padStart(5)}ms` +
      `  ${feedMs.toFixed(1).padStart(8)}ms`,
  );
}

if (failures > 0) process.exit(1);
