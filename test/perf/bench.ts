/**
 * Headless timing of every large-schedule operation that runs in node.
 *
 *   node --import tsx test/perf/bench.ts            # 5,000 and 10,000 rows
 *   node --import tsx test/perf/bench.ts 10000      # one size
 *
 * Prints one line per operation: the MEDIAN of `runs` after one warm-up, in milliseconds. This is the
 * tool the budgets in `src/largeSchedulePerf.test.ts` were set from — re-run it before moving one.
 *
 * ⚠ Not a test and not in the gate: it takes seconds per size and its numbers are machine-shaped.
 * The gate's guard is the budget test, which uses generous ceilings over the same operations.
 */

import initSqlJs from "sql.js";
import { DOMParser } from "@xmldom/xmldom";
import { largeSchedule } from "./largeSchedule";
import { calendarsFor, scheduleSheet, sheetToScheduleInput } from "../../src/engine/bridge";
import { schedule, windowFor } from "../../src/engine/schedule/schedule";
import { compileCalendars } from "../../src/engine/calendar/calendar";
import { checkQuality } from "../../src/engine/schedule/quality";
import { drivingPathForward } from "../../src/engine/schedule/drivingPath";
import { costOfFor } from "../../src/engine/cost";
import { evaluateSheet } from "../../src/engine/formula/evaluate";
import { makeValueReader, resolveFormat } from "../../src/model/formatting";
import { activeBaseline } from "../../src/model/baseline";
import { derivedCellText } from "../../src/model/derived";
import { wbsCodes } from "../../src/model/row";
import { isDerivedColumn } from "../../src/model/column";
import { serialize, deserialize } from "../../src/io/amsq";
import { readAmsqSqlite, writeAmsqSqlite } from "../../src/io/amsqSqlite";
import { toScheduleXlsx } from "../../src/io/export/xlsx";
import { toScheduleXml } from "../../src/io/export/scheduleXml";
import { toScheduleCsv } from "../../src/io/export/csv";
import { toScheduleXer } from "../../src/io/export/xer";
import { importScheduleXml } from "../../src/io/import/scheduleXml";
import { barFractionReader, buildRowModel } from "../../src/render/rowModel";
import { labelledBars, labelRightEdges } from "../../src/render/gantt/labelEdges";
import { buildTimescale } from "../../src/render/gantt/timescale";
import { timelineWindow } from "../../src/render/gantt/viewport";
import { useSheetStore } from "../../src/store/sheetStore";
import { useResourcePoolStore } from "../../src/state/resourcePoolStore";
import { startAlertRecorder } from "../../src/state/notificationsStore";
import type { RowId, ColumnId } from "../../src/model";

function time(label: string, fn: () => unknown, runs = 5): number {
  // ⚠ `runs: 1` is for the operations that were measured in MINUTES before the fixes — one cold run.
  if (runs > 1) fn(); // warm-up
  const xs: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    xs.push(performance.now() - t0);
  }
  xs.sort((a, b) => a - b);
  const med = xs[Math.floor(xs.length / 2)]!;
  console.log(`  ${label.padEnd(44)} ${med.toFixed(1).padStart(9)} ms`);
  return med;
}

const SQL = await initSqlJs();
const sizes = process.argv.slice(2).map(Number).filter(Boolean);

for (const n of sizes.length ? sizes : [5000, 10000]) {
  const t0 = performance.now();
  const { sheet, pool, leafIds, col } = largeSchedule({ rows: n });
  const links = sheet.rows.reduce((s, r) => s + (Array.isArray(r.cells[col.predecessors!]) ? (r.cells[col.predecessors!] as string[]).length : 0), 0);
  console.log(`\n${n} rows (${leafIds.length} leaves, ${links} links, ${(links / leafIds.length).toFixed(2)}/leaf) — generated in ${(performance.now() - t0).toFixed(0)} ms`);

  const cals = calendarsFor(sheet);
  const input = sheetToScheduleInput(sheet, cals);
  time("bridge: sheetToScheduleInput", () => sheetToScheduleInput(sheet, cals));
  time("engine: schedule() (CPM + float + critical)", () => schedule(input));
  const { from, to } = windowFor(input);
  time(`engine: compileCalendars, ${to - from + 1}-day window`, () => compileCalendars(input.calendars, from, to));
  const result = scheduleSheet(sheet)!;
  if (result.cycles.length || result.tasks.size !== n) throw new Error(`fixture did not schedule: ${result.cycles.length} cycles, ${result.tasks.size} tasks`);
  time("engine: scheduleSheet() (full pass)", () => scheduleSheet(sheet));
  const target = leafIds[Math.floor(leafIds.length / 3)]!;
  time("engine: re-schedule after one duration edit", () => {
    const rows = sheet.rows.map((r) => (r.id === target ? { ...r, cells: { ...r.cells, [col.duration!]: "9d" } } : r));
    return scheduleSheet({ ...sheet, rows });
  });
  time("engine: checkQuality (§5.4)", () => checkQuality(input, result));
  time("engine: drivingPathForward (first leaf)", () => drivingPathForward(result, leafIds[0]!));
  // ⚠ A FRESH result object each run: `costMapFor` caches by result identity, and every edit
  // makes a new one — timing the cache hit measured nothing (it read 1 ms while costing 1 s a click).
  time("engine: costOfFor + every row", () => {
    const c = costOfFor(sheet, { ...result }, pool);
    for (const r of sheet.rows) c(r.id);
  });
  time("formula: evaluateSheet", () => evaluateSheet(sheet));

  const baseline = activeBaseline(sheet);
  const derivedCols = sheet.columns.filter((c) => isDerivedColumn(c));
  time(`grid: derivedCellText, all rows × ${derivedCols.length} cols`, () => {
    for (const r of sheet.rows) for (const c of derivedCols) derivedCellText(c, result.tasks.get(r.id), r.id, baseline);
  });
  time("format: makeValueReader", () => makeValueReader(sheet.columns, sheet.rows, result, baseline));
  const read = makeValueReader(sheet.columns, sheet.rows, result, baseline);
  time("format: resolveFormat, every row", () => {
    for (const r of sheet.rows) resolveFormat(sheet.formatRules, r.id, read, undefined, sheet.barOverrides[r.id]);
  });
  time("grid: wbsCodes", () => wbsCodes(sheet.rows));
  const view = useSheetStore.getState().view;
  // ⚠ With the schedule view's own bar-height reader — what it hands the model (`barFractionReader`).
  time("grid: buildRowModel (arrange + metrics)", () => buildRowModel({ sheet, view, read, barFractionOf: barFractionReader(sheet, read) }));
  // The Gantt's label-edge pass: the text half once per change, the edge half every zoom frame.
  const rows = buildRowModel({ sheet, view, read }).rows;
  const labelText = () => labelledBars({ sheet, rows, derived: result, slots: view.barLabels, read, ruleLabelOf: () => undefined });
  time("gantt: label texts (once per change)", labelText);
  const bars = labelText();
  const win = timelineWindow(result)!;
  const widths = new Map<string, number>();
  const measure = (t: string) => widths.get(t) ?? (widths.set(t, t.length * 6), t.length * 6);
  let px = 4;
  time("gantt: label edges (every zoom frame)", () => {
    px = px === 4 ? 4.5 : 4;
    return labelRightEdges(bars, buildTimescale(win.from, win.to, px, null, "monday"), measure);
  });

  let json = "";
  time("io: serialize (.amsq JSON)", () => (json = serialize(sheet)));
  time("io: deserialize (.amsq JSON)", () => deserialize(json));
  let bytes: Uint8Array = new Uint8Array();
  time("io: writeAmsqSqlite", () => (bytes = writeAmsqSqlite(SQL, json)), 3);
  time("io: readAmsqSqlite", () => readAmsqSqlite(SQL, bytes), 3);
  time("export: XLSX", () => toScheduleXlsx({ sheet, result, now: 0, pool, costOf: costOfFor(sheet, result, pool) }), 3);
  let xml = "";
  time("export: schedule XML", () => (xml = toScheduleXml({ sheet, result, now: 0 })), 3);
  time("export: CSV", () => toScheduleCsv({ sheet, result }), 3);
  time("export: XER", () => toScheduleXer({ sheet, result, now: 0 }), process.env.SLOW_ONCE ? 1 : 3);
  time("import: schedule XML", () => importScheduleXml(xml, { parser: (s) => new DOMParser().parseFromString(s, "text/xml") as unknown as Document }), 3);

  // The store's own pipeline — what an open and a typed edit actually cost, with §5.3's alert
  // recorder listening exactly as `App.tsx` starts it (it re-evaluates every row on every change).
  useResourcePoolStore.setState({ pool });
  const stopAlerts = startAlertRecorder(useSheetStore, { now: () => 0, lastChangedAt: () => null });
  time("store: replaceSheet (open)", () => useSheetStore.getState().replaceSheet(sheet), 3);
  let flip = false;
  time("store: setCell duration (commit → reschedule)", () => {
    flip = !flip;
    useSheetStore.getState().setCell(target as RowId, col.duration! as ColumnId, flip ? "9d" : "4d");
  });
  stopAlerts();
}
