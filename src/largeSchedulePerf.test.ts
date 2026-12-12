/**
 * LARGE-SCHEDULE BUDGETS — what a 10,000-row programme may cost, pinned (2026-10-02).
 *
 * The fixture is `test/perf/largeSchedule.ts`: deterministic, WBS 3–4 deep, ~1.5 links per task with
 * FS/SS/FF and lags, constraints, three calendars, progress, a baseline, resources and §3.5 rules.
 * `test/perf/bench.ts` prints the timings these budgets were set from — re-run it before moving one.
 *
 * ⚠⚠ **TWO KINDS OF BUDGET, because wall-clock alone is either flaky or toothless.**
 *
 * 1. **WORK budgets — deterministic, and the ones with teeth.** Every regression this work fixed was
 *    an O(n²) walk: a `childrenOf` / `depthOf` / `rows.find` per row, each a scan of the sheet. So
 *    the sheet's rows are handed over through a Proxy that COUNTS element reads, and each operation
 *    may read at most `K × rows`. A linear pass reads each row a handful of times; the quadratic
 *    version of any of these reads it thousands of times. Machine speed, load and CI do not enter.
 *    The same idea counts `Date` and `Intl.NumberFormat` constructions for the two memos.
 *
 * 2. **TIME budgets — generous wall-clock ceilings for gross regressions only**, on the 10,000-row
 *    build: `largeScheduleTime.test.ts`. ⚠ A separate FILE so this one stays fast under a mutant —
 *    a quadratic walk re-introduced here would turn the 10,000-row timings into minutes and the
 *    control would die before it could name the work budget that caught it.
 *
 * ⚠ Every work budget here was proven by re-introducing the quadratic line it guards and watching
 * it go red (`tools/mutation-control.mjs`); the handback records which.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { largeSchedule } from "../test/perf/largeSchedule";
import { scheduleSheet } from "./engine/bridge";
import { costOfFor } from "./engine/cost";
import { depthIndex, descendantsOf, wbsCodes, type Row, type Sheet } from "./model";
import { reconcileOrders } from "./model/rowOrder";
import { makeValueReader } from "./model/formatting";
import { ownerReaderFor } from "./model/owner";
import { activeBaseline, baselineCellValue, varianceFor } from "./model/baseline";
import { fromDayIndex } from "./model/dates";
import { formatNumber } from "./model/displayFormat";
import { formatPredecessorCell, readLinks } from "./model/predecessorCell";
import { buildRowModel } from "./render/rowModel";
import { toScheduleXer } from "./io/export/xer";
import { toScheduleXlsx } from "./io/export/xlsx";
import { toScheduleXml } from "./io/export/scheduleXml";
import { toScheduleCsv } from "./io/export/csv";
import { useSheetStore } from "./store/sheetStore";
import { startAlertRecorder, type ScheduleSnapshot } from "./state/notificationsStore";
import type { ScheduleResult } from "./engine/schedule/types";

const WORK_ROWS = 3000;
const SMALL = largeSchedule({ rows: WORK_ROWS });
const SMALL_RESULT = scheduleSheet(SMALL.sheet)!;

/** The sheet with its rows behind a Proxy that counts index reads. */
function counted(sheet: Sheet): { sheet: Sheet; reads: () => number; reset: () => void } {
  let n = 0;
  const rows = new Proxy(sheet.rows, {
    get(target, key, receiver) {
      if (typeof key === "string" && key.length > 0 && key.charCodeAt(0) >= 48 && key.charCodeAt(0) <= 57) n++;
      return Reflect.get(target, key, receiver);
    },
  }) as Row[];
  return { sheet: { ...sheet, rows }, reads: () => n, reset: () => void (n = 0) };
}

/** Reads per row an operation may make. A linear pass is single digits; quadratic is thousands. */
const K = 40;
function workBudget(label: string, op: (sheet: Sheet) => unknown, k = K): void {
  const c = counted(SMALL.sheet);
  op(c.sheet);
  const perRow = c.reads() / WORK_ROWS;
  assert.ok(
    perRow <= k,
    `${label} read the sheet's rows ${c.reads()} times for ${WORK_ROWS} rows — ${perRow.toFixed(1)} per row, budget ${k}. ` +
      "That is a scan of the sheet per row: index it once (`childrenIndex`, `depthIndex`, a Map by id).",
  );
}

test("the fixture is the programme the budgets were measured on — acyclic, ~1.5 links a task, WBS 3–4 deep", () => {
  assert.equal(SMALL.sheet.rows.length, WORK_ROWS);
  assert.equal(SMALL_RESULT.cycles.length, 0, "the fixture must schedule, not report a cycle");
  assert.equal(SMALL_RESULT.tasks.size, WORK_ROWS);
  const links = SMALL.sheet.rows.reduce((n, r) => n + readLinks(r.cells[SMALL.col.predecessors!]).length, 0);
  const perLeaf = links / SMALL.leafIds.length;
  assert.ok(perLeaf > 1.3 && perLeaf < 1.7, `${perLeaf.toFixed(2)} links per task`);
  const depths = [...depthIndex(SMALL.sheet.rows).values()];
  assert.equal(Math.max(...depths), 3, "WBS four levels deep at most (depth 0–3)");
  // ⚠ Deterministic: a second build is the same sheet, so a budget that moves is the CODE moving.
  assert.equal(JSON.stringify(largeSchedule({ rows: 500 }).sheet), JSON.stringify(largeSchedule({ rows: 500 }).sheet));
});

/* ── WORK budgets: no operation may scan the sheet once per row ──────────────────────────────── */

test("⚠⚠ WORK — wbsCodes indexes the tree once (it was a childrenOf per row)", () => {
  workBudget("wbsCodes", (s) => wbsCodes(s.rows));
});

test("⚠⚠ WORK — the grid's row model (arrange) indexes the tree once", () => {
  const view = useSheetStore.getState().view;
  workBudget("buildRowModel", (s) => buildRowModel({ sheet: s, view, read: makeValueReader(s.columns, s.rows, SMALL_RESULT) }));
  workBudget("buildRowModel, searching", (s) =>
    buildRowModel({ sheet: s, view: { ...view, search: "MEP" }, read: makeValueReader(s.columns, s.rows, SMALL_RESULT) }),
  );
});

test("⚠⚠ WORK — reconcileOrders, which runs on EVERY commit, groups siblings in one pass", () => {
  workBudget("reconcileOrders", (s) => reconcileOrders(s.rows));
});

test("⚠⚠ WORK — descendantsOf a phase walks an index, not a scan per descendant", () => {
  const phase = SMALL.sheet.rows[0]!.id;
  workBudget("descendantsOf", (s) => descendantsOf(s.rows, phase), 5);
});

test("⚠⚠ WORK — every exporter indexes depth and children once", () => {
  workBudget("XER export", (s) => toScheduleXer({ sheet: s, result: SMALL_RESULT, now: 0 }));
  workBudget("XLSX export", (s) => toScheduleXlsx({ sheet: s, result: SMALL_RESULT, now: 0 }));
  workBudget("schedule XML export", (s) => toScheduleXml({ sheet: s, result: SMALL_RESULT, now: 0 }));
  workBudget("CSV export", (s) => toScheduleCsv({ sheet: s, result: SMALL_RESULT }));
});

test("⚠⚠ WORK — cost, owner and alert readers find a row by index, not by rows.find", () => {
  // ⚠ A FRESH result: `costMapFor` caches by result identity, and a hit would measure nothing.
  workBudget("costOfFor over every row", (s) => {
    const cost = costOfFor(s, { ...SMALL_RESULT } as ScheduleResult, SMALL.pool);
    for (const r of SMALL.sheet.rows) cost(r.id);
  });
  workBudget("ownerReaderFor over every row", (s) => {
    const owner = ownerReaderFor(s)!;
    for (const r of SMALL.sheet.rows) owner(r.id);
  });
  workBudget("§5.3's alert recorder, first evaluation", (s) => {
    const state: ScheduleSnapshot = { sheet: s, derived: SMALL_RESULT };
    const stop = startAlertRecorder({ getState: () => state, subscribe: () => () => {} }, { now: () => 0 });
    stop();
  });
});

test("⚠⚠ WORK — formatting predecessors against one row list indexes it once", () => {
  const rowIds = SMALL.sheet.rows.map((r) => r.id as string);
  let reads = 0;
  const watched = new Proxy(rowIds, {
    get(t, k, rcv) {
      if (typeof k === "string" && k.length > 0 && k.charCodeAt(0) >= 48 && k.charCodeAt(0) <= 57) reads++;
      return Reflect.get(t, k, rcv);
    },
  });
  for (const r of SMALL.sheet.rows) formatPredecessorCell(readLinks(r.cells[SMALL.col.predecessors!]), watched);
  assert.ok(reads / WORK_ROWS <= 5, `${reads} reads of a ${WORK_ROWS}-id list — a scan per link`);
});

test("⚠⚠ WORK — fromDayIndex memoises: a warm schedule pass builds almost no Date objects", () => {
  scheduleSheet(SMALL.sheet); // warm
  const RealDate = globalThis.Date;
  let made = 0;
  class CountingDate extends RealDate {
    constructor(...args: ConstructorParameters<typeof Date>) {
      super(...(args as unknown as []));
      made++;
    }
  }
  globalThis.Date = CountingDate as DateConstructor;
  try {
    scheduleSheet(SMALL.sheet);
  } finally {
    globalThis.Date = RealDate;
  }
  // Without the memo every summary's non-working-day list formats each date afresh: ~10⁵ here.
  assert.ok(made < 2_000, `${made} Date objects for one warm pass of ${WORK_ROWS} rows`);
  assert.equal(fromDayIndex(20_000), "2024-10-04", "and the memo answers what the formula does");
});

test("⚠⚠ WORK — formatNumber keeps one Intl.NumberFormat per option set", () => {
  const Real = Intl.NumberFormat;
  let made = 0;
  const Counting = function (this: unknown, ...args: ConstructorParameters<typeof Intl.NumberFormat>) {
    made++;
    return new Real(...args);
  } as unknown as typeof Intl.NumberFormat;
  Intl.NumberFormat = Counting;
  try {
    for (let i = 0; i < 5_000; i++) formatNumber(i * 1.5, i % 2 === 0, i % 3);
  } finally {
    Intl.NumberFormat = Real;
  }
  assert.ok(made <= 6, `${made} formatters built for 5,000 numbers over 6 option sets`);
  assert.equal(formatNumber(1234.5, false, 2), (1234.5).toLocaleString(undefined, { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 3 }));
});

/* ── 2026-10-03: the edit path's leftovers ───────────────────────────────────────────────────── */

/** The rows behind Proxies that count reads of `.order` — the field `reconcileOrders` walks. */
function watchOrderReads(rows: Row[]): { rows: Row[]; reads: () => number; reset: () => void } {
  let n = 0;
  const watched = rows.map(
    (r) =>
      new Proxy(r, {
        get(t, k, rcv) {
          if (k === "order") n++;
          return Reflect.get(t, k, rcv);
        },
      }),
  );
  return { rows: watched, reads: () => n, reset: () => void (n = 0) };
}

test("⚠⚠ WORK — variance parses each date ONCE: a warm pass over every row, the grid's baseline cells and §5.3's recorder call Date.parse almost never", () => {
  const baseline = activeBaseline(SMALL.sheet)!;
  assert.ok(baseline && Object.keys(baseline.rows).length === WORK_ROWS, "the fixture's baseline covers every row");
  const pass = () => {
    for (const [id, t] of SMALL_RESULT.tasks) {
      varianceFor(baseline, id, { start: t.start, finish: t.finish, durationDays: 0 });
      baselineCellValue("finishVariance", id, t, baseline);
    }
    // the recorder evaluates every row twice per commit — its own slip and its driver's
    const state: ScheduleSnapshot = { sheet: SMALL.sheet, derived: SMALL_RESULT };
    startAlertRecorder({ getState: () => state, subscribe: () => () => {} }, { now: () => 0 })();
  };
  pass(); // warm: each distinct date text parsed once
  const real = Date.parse;
  let parsed = 0;
  Date.parse = (s: string) => {
    parsed++;
    return real(s);
  };
  try {
    pass();
  } finally {
    Date.parse = real;
  }
  // Without the memo: two parses per variance, ~4 variances a row here — ~20,000 for 3,000 rows.
  assert.ok(parsed < 50, `${parsed} Date.parse calls for a warm pass over ${WORK_ROWS} rows`);
  // ⚠ And the memo answers what the parse does: an unparseable date stays NaN, a real one exact.
  const odd = { ...baseline, rows: { a: { start: "2026-02-31x", finish: "2026-03-04", durationDays: 1, cost: null } } };
  for (let i = 0; i < 2; i++) {
    parsed = 0;
    Date.parse = (s: string) => {
      parsed++;
      return real(s);
    };
    let v: ReturnType<typeof varianceFor>;
    try {
      v = varianceFor(odd, "a", { start: "2026-03-02", finish: "2026-03-09", durationDays: 1 });
    } finally {
      Date.parse = real;
    }
    assert.ok(Number.isNaN(v.startDays), "a junk baseline date is NaN, cached or not");
    assert.equal(v.finishDays, 5);
    assert.equal(v.status, "late");
    // ⚠ The SECOND ask is answered from the memo — a junk date's NaN is remembered too.
    if (i === 1) assert.equal(parsed, 0, "a remembered NaN is not parsed again");
  }
});

test("⚠⚠ WORK — a commit that moves no row does not re-walk every order key (reconcileOrders' settled skip)", () => {
  const w = watchOrderReads(SMALL.sheet.rows);
  const before = w.rows;
  assert.equal(reconcileOrders(before), before, "the fixture's keys are sound, so the walk proves the array settled");
  const target = SMALL.leafIds[100]!;
  const edited = before.map((r) => (r.id === target ? { ...r, cells: { ...r.cells, [SMALL.col.duration!]: "13d" } } : r));
  w.reset();
  assert.equal(reconcileOrders(edited, before), edited);
  // The full walk tests every key and compares every sibling pair: ~3 reads a row, ~9,000 here.
  assert.ok(w.reads() <= 4, `${w.reads()} order-key reads to commit one cell edit over ${WORK_ROWS} rows`);
  // …and the skipped array is itself settled, so the edit after it skips too (typing is a chain).
  const edited2 = edited.map((r) => (r.id === target ? { ...r, cells: { ...r.cells, [SMALL.col.duration!]: "14d" } } : r));
  w.reset();
  assert.equal(reconcileOrders(edited2, edited), edited2);
  assert.ok(w.reads() <= 4, `${w.reads()} order-key reads for the NEXT cell edit`);

  // ⚠ The skip is EXACT: anything that moves or re-keys a row gets the full walk — the same answer as no hint.
  const parent = SMALL.sheet.rows.find((r) => r.id === target)!.parentId;
  const siblings = before.filter((r) => r.parentId === parent);
  const [a, b] = [before.indexOf(siblings[0]!), before.indexOf(siblings[1]!)];
  const swapped = before.map((r, i) => (i === a ? before[b]! : i === b ? before[a]! : r));
  assert.notEqual(reconcileOrders(swapped, before), swapped, "a swap really does need a key repaired");
  assert.deepEqual(reconcileOrders(swapped, before).map((r) => r.order), reconcileOrders(swapped).map((r) => r.order));
  const rekeyed = before.map((r, i) => (i === a ? { ...r, order: before[b]!.order } : r));
  assert.notEqual(reconcileOrders(rekeyed, before), rekeyed, "a duplicated key really does need repair");
  assert.deepEqual(reconcileOrders(rekeyed, before).map((r) => r.order), reconcileOrders(rekeyed).map((r) => r.order));
  // A re-parent alone: two groups may share a key, so give a later group's first row the key of
  // this group's last — still settled — then move it into this group, where the key collides.
  const groups = new Map<string | null, number[]>();
  before.forEach((r, i) => groups.set(r.parentId, [...(groups.get(r.parentId) ?? []), i]));
  const last = groups.get(parent)!.at(-1)!;
  const first = [...groups.values()].find((g) => g[0]! > last && g.length >= 2)![0]!;
  const twin = before.map((r, i) => (i === first ? { ...r, order: before[last]!.order } : r));
  assert.equal(reconcileOrders(twin), twin, "a key shared ACROSS groups is not a defect, so this is settled");
  const reparented = twin.map((r, i) => (i === first ? { ...r, parentId: parent } : r));
  assert.notEqual(reconcileOrders(reparented, twin), reparented, "moved into the group, the shared key collides");
  assert.deepEqual(reconcileOrders(reparented, twin).map((r) => r.order), reconcileOrders(reparented).map((r) => r.order));
  // A previous array nobody PROVED settled is no licence: a broken sheet opened, then a cell edited.
  const opened = before.map((r, i) => (i === b ? { ...r, order: before[a]!.order } : r));
  const openedThenEdited = opened.map((r) => (r.id === target ? { ...r, cells: { ...r.cells } } : r));
  assert.notEqual(reconcileOrders(openedThenEdited, opened), openedThenEdited, "the open's duplicate key is repaired on the first edit");
  // A row added (a pasted duplicate of the last row, under a new id) changes the length.
  const added = [...twin, { ...twin.at(-1)!, id: "row_added" as Row["id"] }];
  assert.notEqual(reconcileOrders(added, twin), added, "a duplicated key at the end needs repair");
});

test("⚠⚠ WORK — the store's commit hands reconcileOrders the rows before the edit, so a second cell edit skips the walk", () => {
  const w = watchOrderReads(SMALL.sheet.rows);
  const st = useSheetStore.getState;
  st().replaceSheet({ ...SMALL.sheet, rows: w.rows });
  const [first, second] = [SMALL.leafIds[200]!, SMALL.leafIds[201]!];
  st().setCell(first as never, SMALL.col.duration! as never, "17d"); // the walk that proves the rows settled
  assert.equal(st().sheet.rows.find((r) => r.id === first)!.cells[SMALL.col.duration!], "17d");
  w.reset();
  st().setCell(second as never, SMALL.col.duration! as never, "19d");
  assert.equal(st().sheet.rows.find((r) => r.id === second)!.cells[SMALL.col.duration!], "19d");
  assert.ok(w.reads() <= 10, `${w.reads()} order-key reads committing one cell edit to ${WORK_ROWS} rows (a walk is ~9,000)`);
});
