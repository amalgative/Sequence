/**
 * Headless timing of 0.6.5's features on a large programme — the 0.6.5 performance pass's table.
 *
 *   node --import tsx test/perf/bench065.ts            # 5,000 rows
 *   node --import tsx test/perf/bench065.ts 10000      # one size
 *
 * The fixture is `schedule065` (`largeSchedule` + resource calendars + recurring series + scenarios).
 * Prints the MEDIAN of `runs` after one warm-up, in milliseconds. ⚠ Not in the gate — the guards
 * are the work counts in `src/perf065.test.ts`.
 */

import { schedule065 } from "./schedule065";
import { calendarsFor, scheduleSheet, sheetToScheduleInput } from "../../src/engine/bridge";
import { qualityChecksFor } from "../../src/engine/schedule/qualityFor";
import { compareScenarios, scenarioGhost } from "../../src/engine/scenarioCompare";
import { resourceLoad } from "../../src/engine/resourceLoad";
import { peopleCalendarsOf } from "../../src/engine/bridge";
import { recurringMarks } from "../../src/render/gantt/recurringBar";
import { buildTimescale } from "../../src/render/gantt/timescale";
import { timelineWindow } from "../../src/render/gantt/viewport";
import { toIcs } from "../../src/io/export/ics";
import { toScheduleCsv } from "../../src/io/export/csv";
import { toScheduleXlsx } from "../../src/io/export/xlsx";
import { serialize, deserialize } from "../../src/io/amsq";
import { planDuplicate } from "../../src/model/duplicateRows";
import { planEditRecurrence } from "../../src/model/recurrence";
import { useSheetStore } from "../../src/store/sheetStore";
import { useResourcePoolStore } from "../../src/state/resourcePoolStore";
import { startAlertRecorder } from "../../src/state/notificationsStore";
import type { RowId, ColumnId } from "../../src/model";

function time(label: string, fn: () => unknown, runs = 5): number {
  if (runs > 1) fn();
  const xs: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    xs.push(performance.now() - t0);
  }
  xs.sort((a, b) => a - b);
  const med = xs[Math.floor(xs.length / 2)]!;
  console.log(`  ${label.padEnd(52)} ${med.toFixed(1).padStart(9)} ms`);
  return med;
}

const sizes = process.argv.slice(2).map(Number).filter(Boolean);
for (const n of sizes.length ? sizes : [5000]) {
  const t0 = performance.now();
  const f = schedule065({ rows: n });
  const { sheet, pool, col, seriesIds, leafIds } = f;
  console.log(`\n${n} base rows → ${sheet.rows.length} rows, ${seriesIds.length} recurring series, ${sheet.scenarios.length} scenarios — built in ${(performance.now() - t0).toFixed(0)} ms`);

  const result = scheduleSheet(sheet)!;
  if (result.cycles.length) throw new Error("cycle");
  time("engine: scheduleSheet (full pass, 0.6.5 sheet)", () => scheduleSheet(sheet));
  time("engine: scheduleSheet, no resource calendars", () => scheduleSheet({ ...sheet, resourceCalendars: {} }));
  time("engine: sheetToScheduleInput", () => sheetToScheduleInput(sheet, calendarsFor(sheet)));
  const q = { highDays: 44, tolerancePercent: 5, checksSkipped: [] };
  time("quality: qualityChecksFor", () => qualityChecksFor(sheet, result, q));

  const versions = ["current", ...sheet.scenarios.map((s) => s.id)];
  time("compare: compareScenarios, 4 versions", () => compareScenarios(sheet, versions, { pool }), 3);
  time("compare: compareScenarios, 2 versions", () => compareScenarios(sheet, versions.slice(0, 2), { pool }), 3);
  // A fresh scenario object each run is the ghost's first draw; fresh LIVE rows each run is what the
  // Gantt asks after an ordinary edit while a scenario is shown.
  time("gantt: scenarioGhost, first draw", () => scenarioGhost(sheet, { ...sheet.scenarios[0]! }));
  scenarioGhost(sheet, sheet.scenarios[0]!);
  time("gantt: scenarioGhost after a live edit", () => scenarioGhost({ ...sheet, rows: [...sheet.rows] }, sheet.scenarios[0]!));

  const win = timelineWindow(result)!;
  const ts = buildTimescale(win.from, win.to, 4, null, "monday");
  time("gantt: recurringMarks (every frame)", () => recurringMarks(ts, sheet, result.tasks), 11);

  const people = peopleCalendarsOf(sheet);
  time("load: resourceLoad with people calendars", () => resourceLoad(result, sheet.assignments, pool, { people }));

  time("export: ICS (all)", () => toIcs({ sheet, result, now: 0, scope: "all" }), 3);
  time("export: CSV", () => toScheduleCsv({ sheet, result }), 3);
  time("export: XLSX", () => toScheduleXlsx({ sheet, result, now: 0 }), 3);
  let json = "";
  time("io: serialize", () => (json = serialize(sheet)), 3);
  console.log(`    (.amsq JSON ${(json.length / 1e6).toFixed(1)} MB)`);
  time("io: deserialize", () => deserialize(json), 3);

  let k = 0;
  const mint = { row: () => `row_d${++k}`, assignment: () => `asg_d${++k}` };
  const phases = sheet.rows.filter((r) => r.parentId === null).map((r) => r.id as string);
  time("model: planDuplicate (a phase + 2 series)", () => planDuplicate(sheet, [phases[1]!, seriesIds[0]!, seriesIds[1]!], mint), 3);
  const daily = seriesIds[1]!;
  const rec = sheet.recurrences[daily]!;
  time("model: planEditRecurrence (500-occurrence series)", () => planEditRecurrence(sheet, daily, { ...rec, duration: "3h" }, { row: mint.row as never }), 3);

  // ── the store: edits, undo/redo, scenario editing ──
  useResourcePoolStore.setState({ pool });
  const stopAlerts = startAlertRecorder(useSheetStore, { now: () => 0, lastChangedAt: () => null });
  const st = useSheetStore.getState;
  // ⚠ A fresh rows array each run, so no run is answered from an earlier run's schedule.
  time("store: replaceSheet (open)", () => st().replaceSheet({ ...sheet, rows: [...sheet.rows] }), 3);
  st().replaceSheet(sheet);
  const target = leafIds[Math.floor(leafIds.length / 3)]! as RowId;
  const dur = col.duration! as ColumnId;
  let d = 10;
  /** Time only `act`, after an untimed `setup` — the median of `runs`, after one warm-up. */
  const timeAfter = (label: string, setup: () => void, act: () => void, runs = 7) => {
    const xs: number[] = [];
    for (let i = 0; i <= runs; i++) {
      setup();
      const t0 = performance.now();
      act();
      if (i > 0) xs.push(performance.now() - t0);
    }
    xs.sort((a, b) => a - b);
    console.log(`  ${label.padEnd(52)} ${xs[Math.floor(xs.length / 2)]!.toFixed(1).padStart(9)} ms`);
  };
  time("store: setCell duration", () => st().setCell(target, dur, `${++d}d`));
  timeAfter("store: undo (after one edit)", () => st().setCell(target, dur, `${++d}d`), () => st().undo());
  timeAfter(
    "store: redo (after that undo)",
    () => {
      st().setCell(target, dur, `${++d}d`);
      st().undo();
    },
    () => st().redo(),
  );
  const fillFrom = leafIds[100]! as RowId;
  time("store: fillDown 1,000 rows", () => st().fillDown(fillFrom, col.trade! as ColumnId, 1000 + (++d % 2)), 3);
  const tsv = Array.from({ length: 1000 }, (_, i) => `${(i % 9) + 1}d`).join("\n");
  time("store: pasteAt 1,000 cells", () => st().pasteAt(tsv.replace(/^\d/, String(++d % 9 + 1)), leafIds[200]! as RowId, dur), 3);
  timeAfter("store: undo a 1,000-cell paste", () => st().pasteAt(tsv.replace(/^\d/, String(++d % 9 + 1)), leafIds[200]! as RowId, dur), () => st().undo(), 3);
  timeAfter("store: enter a scenario", () => st().stopEditingScenario(), () => st().editScenario(sheet.scenarios[0]!.id), 3);
  time("store: setCell inside a scenario", () => st().setCell(target, dur, `${++d}d`));
  timeAfter("store: undo inside a scenario", () => st().setCell(target, dur, `${++d}d`), () => st().undo());
  timeAfter("store: leave the scenario", () => st().editScenario(sheet.scenarios[0]!.id), () => st().stopEditingScenario(), 3);
  stopAlerts();
}
