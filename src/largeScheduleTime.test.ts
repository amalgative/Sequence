/**
 * LARGE-SCHEDULE TIME BUDGETS — wall-clock ceilings on a 10,000-row programme (2026-10-02).
 *
 * The deterministic guards are the WORK budgets in `largeSchedulePerf.test.ts`; this file is the
 * backstop for a gross regression they cannot see (an allocation storm, a slow parse). Measured
 * medians on a heavily loaded 16-core box (load average 20–80) are in each assertion's message; the
 * ceilings sit at roughly 10× those, so a slow CI machine passes and a return of the 90-second XER
 * export does not. Each is the BEST of two runs after a warm-up. `test/perf/bench.ts` prints the
 * full table.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { largeSchedule } from "../test/perf/largeSchedule";
import { calendarsFor, scheduleSheet, sheetToScheduleInput } from "./engine/bridge";
import { checkQuality } from "./engine/schedule/quality";
import { makeValueReader, resolveFormat, type FormatRule } from "./model/formatting";
import { activeBaseline } from "./model/baseline";
import { buildRowModel } from "./render/rowModel";
import { toScheduleXer } from "./io/export/xer";
import { toScheduleXlsx } from "./io/export/xlsx";
import { toScheduleXml } from "./io/export/scheduleXml";
import { toScheduleCsv } from "./io/export/csv";
import { serialize, deserialize } from "./io/amsq";
import { useSheetStore } from "./store/sheetStore";
import { windowFor } from "./engine/schedule/schedule";
import { compileCalendars } from "./engine/calendar/calendar";
import { barFractionReader } from "./render/rowModel";
import { labelledBars, labelRightEdges } from "./render/gantt/labelEdges";
import { buildTimescale } from "./render/gantt/timescale";
import { timelineWindow } from "./render/gantt/viewport";
import { BarFormatMemo } from "./render/gantt/barFormats";

/**
 * Ceilings for the 2026-10-06 hot spots (ten repetitions each) — set from full-gate runs; see their test.
 *
 * ⚠⚠ LOOSENED 2026-10-07: the first ceilings (150 / 90 / 280 ms, ratios 2.5 / 1.1 / 2) failed on a
 * CORRECT tree whenever several builders' gates ran at once — 211–221 ms for the calendar compile at
 * load average 90–111, and a 2.54× ratio at load 52 — and so blocked unrelated work. The ceilings are
 * now gross-regression backstops (~10× the measured value), which is all a wall clock can promise on
 * a shared machine. The RATIOS still catch the old code: it ran 4–10× over the first ratio ceilings
 * (≥ 10× / ≥ 4.4× / ≥ 8× its reference), so 4 / 2 / 4 keeps ≥ 2× room under it while giving load
 * ~2× room over today's measure. They take the best of five rounds, not three, for the same reason.
 * The deterministic WORK budgets beside the code are the sharp guard.
 */
const CAL_CEILING = 600, CAL_MEASURED = 62;
const EDGE_CEILING = 360, EDGE_MEASURED = 36;
const MODEL_CEILING = 1_100, MODEL_MEASURED = 114;
const CAL_RATIO = 4, CAL_RATIO_MEASURED = 1.1;
const EDGE_RATIO = 2, EDGE_RATIO_MEASURED = 0.53;
const MODEL_RATIO = 4, MODEL_RATIO_MEASURED = 1.02;

const BIG = largeSchedule({ rows: 10_000 });
const BIG_RESULT = scheduleSheet(BIG.sheet)!;

/** Best of two timed runs after a warm-up, in ms. */
function best(op: () => unknown): number {
  op();
  let min = Infinity;
  for (let i = 0; i < 2; i++) {
    const t0 = performance.now();
    op();
    min = Math.min(min, performance.now() - t0);
  }
  return min;
}
function timeBudget(label: string, ceilingMs: number, measuredMs: number, op: () => unknown, on = "2026-10-02"): void {
  const ms = best(op);
  // `PERF_PRINT=1 npm test` prints each best-of-two — how the 2026-10-06 ceilings were read off a full gate.
  if (process.env.PERF_PRINT) console.log(`PERF ${label}: ${ms.toFixed(1)} ms`);
  assert.ok(
    ms <= ceilingMs,
    `${label} took ${ms.toFixed(0)} ms on 10,000 rows — ceiling ${ceilingMs} ms (measured ~${measuredMs} ms on ${on} under heavy load).`,
  );
}

test("the 10,000-row build schedules — no cycle, every row", () => {
  assert.equal(BIG.sheet.rows.length, 10_000);
  assert.equal(BIG_RESULT.cycles.length, 0);
  assert.equal(BIG_RESULT.tasks.size, 10_000);
});

/* ── TIME budgets: generous ceilings over the operations a person waits on ───────────────────── */

test("TIME — a full schedule pass, a re-schedule after an edit, and §5.4's checks", () => {
  timeBudget("scheduleSheet (full pass)", 4_000, 375, () => scheduleSheet(BIG.sheet));
  const target = BIG.leafIds[Math.floor(BIG.leafIds.length / 3)]!;
  timeBudget("re-schedule after one duration edit", 4_000, 310, () =>
    scheduleSheet({
      ...BIG.sheet,
      rows: BIG.sheet.rows.map((r) => (r.id === target ? { ...r, cells: { ...r.cells, [BIG.col.duration!]: "9d" } } : r)),
    }),
  );
  const input = sheetToScheduleInput(BIG.sheet, calendarsFor(BIG.sheet));
  timeBudget("checkQuality", 6_000, 460, () => checkQuality(input, BIG_RESULT));
});

test("TIME — the grid's row model and the store's commit of one edit", () => {
  const view = useSheetStore.getState().view;
  const read = makeValueReader(BIG.sheet.columns, BIG.sheet.rows, BIG_RESULT, activeBaseline(BIG.sheet));
  timeBudget("buildRowModel", 2_000, 120, () => buildRowModel({ sheet: BIG.sheet, view, read }));
  useSheetStore.getState().replaceSheet(BIG.sheet);
  const target = BIG.leafIds[Math.floor(BIG.leafIds.length / 3)]!;
  let flip = false;
  timeBudget("store setCell (commit → reschedule)", 6_000, 500, () => {
    flip = !flip;
    useSheetStore.getState().setCell(target as never, BIG.col.duration! as never, flip ? "9d" : "4d");
  });
});

/**
 * ⚠⚠ The three hot spots taken out on 2026-10-06. Before → after, median of 21, 10,000 rows, one op
 * (`test/perf/bench.ts`):
 *   - the engine's calendar compile over `windowFor`'s window (3 calendars): ~10–20 ms → ~2 ms
 *   - the Gantt's label-edge pass, one zoom frame: ~8 ms → ~1 ms (the text half, ~2 ms, now runs
 *     once per change instead of every frame)
 *   - the row model with the schedule view's bar heights: ~17 ms → ~4 ms
 *
 * Two budgets each, because a clock alone cannot hold a gain this size with ~2× headroom:
 *   1. a CEILING, about 2.5× the best-of-two read off a full gate (every test file in parallel,
 *      load average ~36) — a backstop that does not flake on a loaded machine, and so cannot by
 *      itself tell the old cost from the new one on an idle machine;
 *   2. a RATIO against a reference operation timed in the same breath — load slows both alike, so
 *      the ratio holds still where the milliseconds do not. Each ceiling is ~2× the ratio measured;
 *      the old code is 4–10× over it.
 * Ten repetitions per timing, so a millisecond operation is not one timer tick and one GC pause.
 * The deterministic guards for the same three are WORK budgets beside their code:
 * `calendarCompile.test.ts`, `labelEdges.test.ts`, `rowPropertyResolver.test.ts`.
 */
function ratioBudget(label: string, maxRatio: number, measuredRatio: number, op: () => unknown, reference: () => unknown, on = "2026-10-06"): void {
  op();
  reference();
  let a = Infinity;
  let b = Infinity;
  for (let i = 0; i < 5; i++) {
    let t0 = performance.now();
    op();
    a = Math.min(a, performance.now() - t0);
    t0 = performance.now();
    reference();
    b = Math.min(b, performance.now() - t0);
  }
  const ratio = a / b;
  if (process.env.PERF_PRINT) console.log(`PERF ${label}: ${ratio.toFixed(2)}× (${a.toFixed(1)} / ${b.toFixed(1)} ms)`);
  assert.ok(
    ratio <= maxRatio,
    `${label}: ${ratio.toFixed(2)}× its reference (${a.toFixed(1)} ms against ${b.toFixed(1)} ms) — ceiling ${maxRatio}×, measured ~${measuredRatio}× on ${on}.`,
  );
}

test("TIME — the calendar compile, a zoom frame's label edges, and the row model's bar heights", () => {
  const ten = (op: () => unknown) => () => {
    for (let i = 0; i < 10; i++) op();
  };
  const input = sheetToScheduleInput(BIG.sheet, calendarsFor(BIG.sheet));
  const { from, to } = windowFor(input);
  assert.ok(to - from > 200_000, `the window is ${to - from} days — the budget is meant for the engine's generous one`);
  const compile = ten(() => compileCalendars(input.calendars, from, to));
  timeBudget("calendar compile ×10", CAL_CEILING, CAL_MEASURED, compile, "2026-10-06");
  // The reference: the least any compile can do — two arrays the window's length per calendar, and
  // one running count through them.
  const n = to - from + 1;
  const floor = ten(() => {
    for (let c = 0; c < input.calendars.length; c++) {
      const working = new Uint8Array(n);
      const cum = new Int32Array(n);
      let running = 0;
      for (let i = 0; i < n; i++) {
        working[i] = (i + c) % 7 < 5 ? 1 : 0;
        running += working[i]!;
        cum[i] = running;
      }
    }
  });
  ratioBudget("calendar compile, against two arrays and a count", CAL_RATIO, CAL_RATIO_MEASURED, compile, floor);

  const view = useSheetStore.getState().view;
  const read = makeValueReader(BIG.sheet.columns, BIG.sheet.rows, BIG_RESULT, activeBaseline(BIG.sheet));
  const rows = buildRowModel({ sheet: BIG.sheet, view, read }).rows;
  const texts = () => labelledBars({ sheet: BIG.sheet, rows, derived: BIG_RESULT, slots: view.barLabels, read, ruleLabelOf: () => undefined });
  const bars = texts();
  const win = timelineWindow(BIG_RESULT)!;
  const widths = new Map<string, number>();
  const measure = (t: string) => widths.get(t) ?? (widths.set(t, t.length * 6), t.length * 6);
  let px = 4;
  const frame = ten(() => {
    px = px === 4 ? 4.5 : 4;
    return labelRightEdges(bars, buildTimescale(win.from, win.to, px, null, "monday"), measure);
  });
  timeBudget("label edges, one zoom frame ×10", EDGE_CEILING, EDGE_MEASURED, frame, "2026-10-06");
  // The reference: reading the labels once — what the zoom frame used to repeat every time.
  ratioBudget("a zoom frame's label edges, against reading the labels once", EDGE_RATIO, EDGE_RATIO_MEASURED, frame, ten(texts));

  const withHeights = ten(() => buildRowModel({ sheet: BIG.sheet, view, read, barFractionOf: barFractionReader(BIG.sheet, read) }));
  timeBudget("buildRowModel with the bar-height reader ×10", MODEL_CEILING, MODEL_MEASURED, withHeights, "2026-10-06");
  // The reference: the same model with no bar heights asked at all.
  ratioBudget("the row model with bar heights, against without", MODEL_RATIO, MODEL_RATIO_MEASURED, withHeights, ten(() => buildRowModel({ sheet: BIG.sheet, view, read })));
});

/**
 * ⚠⚠ The Gantt's bar formats on the first frame after a change (2026-10-07, `render/gantt/barFormats.ts`).
 * Until then that frame resolved EVERY row's full format — `resolveFormat` for 10,000 rows — for the
 * label pass's `barLabel` and the hit boxes' `barHeight`. Now the two passes ask one property each
 * (no rule here sets either, so nothing is read), and the full format is resolved only for the rows
 * a frame paints, memoised across changes on what it reads.
 *
 * The op: a HUNDRED first frames, each after a one-cell edit (the fixture's rules plus a bar fill on
 * the critical rows; 40 painted rows) — a hundred because one frame is ~50 µs, and ten were
 * 0.5 ms, where a single GC pause is the whole measurement. The reference: ONE pass of the old work,
 * every row's full format — the old code did that in every frame, so it measures ~100× here (99.6×,
 * measured with the old frame put back). Same load-tolerant style as above: a gross
 * ceiling ~10× the best-of-two; a ratio ceiling ~4× today's and still ~200× under the old
 * code; best of five. The sharp guard is the WORK budget in `barFormats.test.ts` (one
 * `resolveFormat` on a one-cell edit).
 */
const BARFMT_CEILING = 60, BARFMT_MEASURED = 6;
const BARFMT_RATIO = 0.5, BARFMT_RATIO_MEASURED = 0.1;

test("TIME — the Gantt's bar formats on the first frame after a one-cell edit", () => {
  const rules = [
    ...BIG.sheet.formatRules,
    {
      id: "rul_t0001", name: "Critical bars", enabled: true, columnIds: [],
      condition: { combinator: "and", conditions: [{ columnId: BIG.col.critical!, op: "equals", value: "true" }] },
      format: { barFill: "#c0392b" },
    } as unknown as FormatRule,
  ];
  const target = BIG.leafIds[Math.floor(BIG.leafIds.length / 3)]!;
  const trade = BIG.col.trade!;
  // A trade edit moves no date, so both states share the schedule — the edit is the reader's cells.
  const reads = [false, true].map((flip) => {
    const rows = flip ? BIG.sheet.rows.map((r) => (r.id === target ? { ...r, cells: { ...r.cells, [trade]: "MEP" } } : r)) : BIG.sheet.rows;
    return makeValueReader(BIG.sheet.columns, rows, BIG_RESULT, activeBaseline(BIG.sheet));
  });
  const ids = BIG.sheet.rows.map((r) => r.id as string);
  const memo = new BarFormatMemo();
  let turn = 0;
  const firstFrame = () => {
    const frame = memo.frame(rules, BIG.sheet.barOverrides, reads[turn++ % 2]!);
    for (let i = 0; i < ids.length; i++) {
      frame.labelOf(ids[i]!);
      frame.heightOf(ids[i]!);
      if (i < 40) frame.formatOf(ids[i]!);
    }
  };
  const hundredFrames = () => {
    for (let i = 0; i < 100; i++) firstFrame();
  };
  timeBudget("bar formats, a hundred first frames after a one-cell edit", BARFMT_CEILING, BARFMT_MEASURED, hundredFrames, "2026-10-07");
  // The reference: the old first frame's work, once — every row's full format.
  const everyRow = () => {
    for (const id of ids) resolveFormat(rules, id, reads[0]!, undefined, BIG.sheet.barOverrides[id]);
  };
  ratioBudget("a hundred first frames' bar formats, against one old frame's", BARFMT_RATIO, BARFMT_RATIO_MEASURED, hundredFrames, everyRow, "2026-10-07");
});

/**
 * ⚠⚠ SIZE — deterministic, so not a wall-clock budget, but it needs the 10,000-row build this file
 * already pays for. Until 2026-10-06 the fixture's own `initialOrders` keys reached 2,000
 * characters and were 10,005,000 of the file's 13,346,708 bytes; balanced, they are 31,452 of
 * 3,373,160 (`model/order.ts`'s header on key length).
 */
test("SIZE — a 10,000-row .amsq stays small: short order keys, and under 4.5 MB", () => {
  const json = serialize(BIG.sheet);
  const keys = BIG.sheet.rows.map((r) => r.order);
  const longest = keys.reduce((m, k) => Math.max(m, k.length), 0);
  assert.ok(longest <= 6, `the 10,000-row build's longest order key is ${longest} characters`);
  const bytes = Buffer.byteLength(json);
  assert.ok(bytes <= 4_500_000, `the 10,000-row .amsq is ${bytes} bytes (3,373,160 on 2026-10-06; 13,346,708 before)`);
});

test("TIME — save, open, and every export", () => {
  let json = "";
  timeBudget(".amsq serialize", 3_000, 210, () => (json = serialize(BIG.sheet)));
  timeBudget(".amsq deserialize", 6_000, 400, () => deserialize(json));
  timeBudget("XER export", 3_000, 214, () => toScheduleXer({ sheet: BIG.sheet, result: BIG_RESULT, now: 0 }));
  timeBudget("schedule XML export", 3_000, 173, () => toScheduleXml({ sheet: BIG.sheet, result: BIG_RESULT, now: 0 }));
  timeBudget("CSV export", 6_000, 600, () => toScheduleCsv({ sheet: BIG.sheet, result: BIG_RESULT }));
  timeBudget("XLSX export", 10_000, 1_000, () => toScheduleXlsx({ sheet: BIG.sheet, result: BIG_RESULT, now: 0 }));
});

