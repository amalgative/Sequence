/**
 * Mark complete / Mark not started — the PLANNER (`progressMark.ts`). The action, the
 * store's one undo step and the menus are `conductor/markCompleteAction.test.ts`.
 *
 * ⚠ Every rule is asserted against a CONTROL that would read the same if the rule were
 * gone: the data-date case beside the today case, the clamped milestone beside the
 * unclamped one, the already-finished row beside an unfinished one in the same call.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { appendRow, createScheduleSheet } from "../model/factory";
import { findSystemColumn, type Row, type Sheet } from "../model";
import { scheduleSheet } from "./bridge";
import { planMarkComplete, planMarkNotStarted, type ProgressPlan } from "./progressMark";

/**
 * Project start Mon 5 Jan 2026, Mon–Fri.
 *   Package (summary)
 *     Excavate  5d            → Mon 5 – Fri 9
 *     Blinding  2d FS Excavate → Mon 12 – Tue 13
 *     Done      0d FS Blinding → milestone, Wed 14
 *   Pour        3d, no logic  → Mon 5 – Wed 7
 */
function programme(opts: { dataDate?: string } = {}) {
  const base = createScheduleSheet();
  const col = (s: string) => findSystemColumn(base.columns, s as never)!.id;
  const name = base.columns[0].id;
  const dur = col("duration");
  const pred = col("predecessors");
  const rows: Row[] = [];
  const add = (n: string, d: string, parent: string | null = null, extra: Record<string, unknown> = {}) => {
    const r = appendRow(rows, { [name]: n, [dur]: d, ...extra }, parent);
    rows.push(r);
    return r.id as string;
  };
  const pkg = add("Package", "1d");
  const ex = add("Excavate", "5d", pkg);
  const bl = add("Blinding", "2d", pkg, { [pred]: [`${ex}:FS:0`] });
  const done = add("Done", "0", pkg, { [pred]: [`${bl}:FS:0`] });
  const pour = add("Pour", "3d");
  const sheet: Sheet = {
    ...base,
    rows,
    schedule: { ...base.schedule, projectStart: "2026-01-05", ...(opts.dataDate ? { dataDate: opts.dataDate } : {}) },
  };
  return {
    sheet,
    result: scheduleSheet(sheet)!,
    ids: { pkg, ex, bl, done, pour },
    col: {
      as: col("actualStart"),
      af: col("actualFinish"),
      phys: col("percentCompletePhysical"),
      units: col("percentCompleteUnits"),
      rem: col("remainingDuration"),
      pct: col("percentCompleteDuration"),
    },
  };
}

const plan = (p: ReturnType<typeof planMarkComplete>): ProgressPlan => {
  if ("error" in p) assert.fail(`refused: ${p.error}`);
  return p;
};
const written = (p: ProgressPlan, rowId: string, columnId: string) =>
  p.writes.find((w) => w.rowId === rowId && w.columnId === columnId)?.value;
const apply = (sheet: Sheet, p: ProgressPlan): Sheet => ({
  ...sheet,
  rows: sheet.rows.map((r) => {
    const w = p.writes.filter((x) => x.rowId === r.id);
    return w.length ? { ...r, cells: { ...r.cells, ...Object.fromEntries(w.map((x) => [x.columnId, x.value])) } } : r;
  }),
});

test("the fixture: Excavate Mon 5 – Fri 9, Done is a milestone on Wed 14, nothing started", () => {
  const { result, ids } = programme();
  assert.equal(result.tasks.get(ids.ex)!.start, "2026-01-05");
  assert.equal(result.tasks.get(ids.ex)!.finish, "2026-01-09");
  assert.equal(result.tasks.get(ids.done)!.role, "milestone");
  assert.equal(result.tasks.get(ids.done)!.start, "2026-01-14");
  for (const id of Object.values(ids)) assert.equal(result.tasks.get(id)!.status, "notStarted");
});

test("⛔ with a DATA DATE the actuals are stated as of it — today is ignored", () => {
  // Data date Tue 6 Jan: the engine plans unstarted Excavate from the data date (Tue 6 – Mon 12).
  const { sheet, result, ids, col } = programme({ dataDate: "2026-01-06" });
  assert.equal(result.tasks.get(ids.ex)!.start, "2026-01-06", "control: the engine moved it to the data date");
  const p = plan(planMarkComplete(sheet, result, [ids.ex], "2026-01-08"));
  assert.equal(p.asOf, "2026-01-06");
  assert.equal(p.asOfSource, "dataDate");
  assert.equal(written(p, ids.ex, col.as), "2026-01-06");
  assert.equal(written(p, ids.ex, col.af), "2026-01-06", "finish = the data date, not today (Jan 8) and not the planned Jan 12");
});

test("⛔ with NO data date the actuals are stated as of TODAY — and a past planned finish is kept", () => {
  const { sheet, result, ids, col } = programme();
  // Today Thu 8 Jan, mid-Excavate: start is the planned Mon 5, finish is today.
  const mid = plan(planMarkComplete(sheet, result, [ids.ex], "2026-01-08"));
  assert.equal(mid.asOfSource, "today");
  assert.equal(written(mid, ids.ex, col.as), "2026-01-05");
  assert.equal(written(mid, ids.ex, col.af), "2026-01-08");
  // Today in October: the planned finish (Fri 9 Jan) has passed and is what gets recorded —
  // stamping today would make a 5-day task nine months long.
  const late = plan(planMarkComplete(sheet, result, [ids.ex], "2026-10-03"));
  assert.equal(written(late, ids.ex, col.af), "2026-01-09");
  // And a task planned to start AFTER today starts today — an actual is never in the future.
  const early = plan(planMarkComplete(sheet, result, [ids.bl], "2026-01-07"));
  assert.equal(written(early, ids.bl, col.as), "2026-01-07");
  assert.equal(written(early, ids.bl, col.af), "2026-01-07");
});

test("an existing actual start is KEPT; the finish is never before it", () => {
  const kept = programme({ dataDate: "2026-01-07" });
  const asId = kept.col.as;
  const s1 = { ...kept.sheet, rows: kept.sheet.rows.map((r) => (r.id === kept.ids.ex ? { ...r, cells: { ...r.cells, [asId]: "2026-01-05" } } : r)) };
  const p1 = plan(planMarkComplete(s1, scheduleSheet(s1), [kept.ids.ex], "2026-10-03"));
  assert.equal(written(p1, kept.ids.ex, asId), undefined, "the existing start is not rewritten");
  assert.equal(written(p1, kept.ids.ex, kept.col.af), "2026-01-07");
  // An actual start AFTER the data date (Fri 9 vs Wed 7): the finish follows the start.
  const s2 = { ...kept.sheet, rows: kept.sheet.rows.map((r) => (r.id === kept.ids.ex ? { ...r, cells: { ...r.cells, [asId]: "2026-01-09" } } : r)) };
  const p2 = plan(planMarkComplete(s2, scheduleSheet(s2), [kept.ids.ex], "2026-10-03"));
  assert.equal(written(p2, kept.ids.ex, kept.col.af), "2026-01-09");
});

test("⛔ a milestone's actual start and finish are its own date — clamped to the as-of date", () => {
  const { sheet, result, ids, col } = programme();
  const after = plan(planMarkComplete(sheet, result, [ids.done], "2026-10-03"));
  assert.equal(written(after, ids.done, col.as), "2026-01-14");
  assert.equal(written(after, ids.done, col.af), "2026-01-14", "one moment, not a span to today");
  const before = plan(planMarkComplete(sheet, result, [ids.done], "2026-01-12"));
  assert.equal(written(before, ids.done, col.as), "2026-01-12");
  assert.equal(written(before, ids.done, col.af), "2026-01-12");
});

test("⚠ a milestone that already has an actual start finishes at that same moment — not at the data date", () => {
  // The case where a milestone and a task differ: an in-progress row's current finish is pushed
  // to the data date, and a task would take it. A milestone is one moment.
  const { sheet, ids, col } = programme({ dataDate: "2026-01-16" });
  // Its logic removed, so nothing but the data date moves its remainder.
  const pred = findSystemColumn(sheet.columns, "predecessors")!.id;
  const s = { ...sheet, rows: sheet.rows.map((r) => (r.id === ids.done ? { ...r, cells: { ...r.cells, [col.as]: "2026-01-14", [pred]: [] } } : r)) };
  const result = scheduleSheet(s)!;
  assert.equal(result.tasks.get(ids.done)!.finish, "2026-01-16", "control: the engine pushes its finish to the data date");
  const p = plan(planMarkComplete(s, result, [ids.done], "2026-10-03"));
  assert.equal(written(p, ids.done, col.af), "2026-01-14");
});

test("physical % complete becomes 100%; units % is not touched; a stated remaining becomes 0d, an empty one stays empty", () => {
  const { sheet, ids, col } = programme();
  const s = {
    ...sheet,
    rows: sheet.rows.map((r) =>
      r.id === ids.ex ? { ...r, cells: { ...r.cells, [col.rem]: "3d", [col.pct]: 0.4, [col.units]: 0.2 } } : r,
    ),
  };
  const p = plan(planMarkComplete(s, scheduleSheet(s), [ids.ex, ids.pour], "2026-10-03"));
  assert.equal(written(p, ids.ex, col.phys), 1);
  assert.equal(written(p, ids.pour, col.phys), 1);
  assert.equal(written(p, ids.ex, col.rem), "0d");
  assert.equal(written(p, ids.ex, col.pct), 1);
  assert.equal(written(p, ids.pour, col.rem), undefined, "control: an empty remaining is not invented");
  assert.equal(written(p, ids.pour, col.pct), undefined);
  assert.equal(written(p, ids.ex, col.units), undefined);
});

test("⛔ an already-finished row is left exactly as it is — beside an unfinished one in the same call", () => {
  const { sheet, ids, col } = programme();
  const s = {
    ...sheet,
    rows: sheet.rows.map((r) => (r.id === ids.ex ? { ...r, cells: { ...r.cells, [col.as]: "2026-01-05", [col.af]: "2026-01-08" } } : r)),
  };
  const p = plan(planMarkComplete(s, scheduleSheet(s), [ids.ex, ids.pour], "2026-10-03"));
  assert.deepEqual(p.unchanged, [ids.ex]);
  assert.deepEqual(p.changed, [ids.pour], "control: the unfinished row in the same call IS marked");
  assert.equal(p.writes.filter((w) => w.rowId === ids.ex).length, 0);
});

test("⛔ a summary marks its unfinished LEAVES, once each, and is itself never written", () => {
  const { sheet, result, ids } = programme();
  // The summary AND one of its children: each leaf appears once.
  const p = plan(planMarkComplete(sheet, result, [ids.pkg, ids.ex], "2026-10-03"));
  assert.deepEqual(p.summaries, [ids.pkg]);
  assert.deepEqual(p.changed, [ids.ex, ids.bl, ids.done]);
  assert.equal(p.writes.filter((w) => w.rowId === ids.pkg).length, 0);
  assert.equal(p.writes.filter((w) => w.rowId === ids.pour).length, 0, "control: a row outside the summary is not touched");
});

test("a locked row is skipped and named", () => {
  const { sheet, result, ids } = programme();
  const s = { ...sheet, lockedRows: [ids.ex] };
  const p = plan(planMarkComplete(s, result, [ids.ex, ids.pour], "2026-10-03"));
  assert.deepEqual(p.locked, [ids.ex]);
  assert.deepEqual(p.changed, [ids.pour]);
});

test("⛔ the result: a finished row's float is BLANK and the critical path moves to what is left", () => {
  // Data date Mon 5, and Pour linked into Done so the two paths compete: Excavate → Blinding
  // (7 days) drives Done, Pour (3 days) has 4 days of float.
  const { sheet, ids } = programme({ dataDate: "2026-01-05" });
  const pred = findSystemColumn(sheet.columns, "predecessors")!.id;
  const s = {
    ...sheet,
    rows: sheet.rows.map((r) => (r.id === ids.done ? { ...r, cells: { ...r.cells, [pred]: [`${ids.bl}:FS:0`, `${ids.pour}:FS:0`] } } : r)),
  };
  const before = scheduleSheet(s)!;
  assert.equal(before.tasks.get(ids.ex)!.critical, true, "control: Excavate is critical");
  assert.equal(before.tasks.get(ids.ex)!.totalFloat, 0);
  assert.equal(before.tasks.get(ids.pour)!.critical, false, "control: Pour has float");
  assert.equal(before.tasks.get(ids.pour)!.totalFloat, 4);

  const p = plan(planMarkComplete(s, before, [ids.ex], "2026-10-03"));
  const after = scheduleSheet(apply(s, p))!;
  assert.equal(after.tasks.get(ids.ex)!.status, "complete");
  assert.equal(after.tasks.get(ids.ex)!.totalFloat, null, "finished → float blank, not 0");
  assert.equal(after.tasks.get(ids.ex)!.freeFloat, null);
  assert.equal(after.tasks.get(ids.ex)!.finish, "2026-01-05");
  assert.equal(after.tasks.get(ids.pour)!.critical, true, "Pour now drives Done");
  assert.equal(after.tasks.get(ids.pour)!.totalFloat, 0);
  // Blinding now runs Tue 6 – Wed 7 and ends with Pour: the two paths tie.
  assert.equal(after.tasks.get(ids.bl)!.finish, "2026-01-07");
  assert.equal(after.tasks.get(ids.done)!.start, "2026-01-08", "Done came forward from Wed 14");
  assert.equal(after.warnings.filter((w) => /after the data date/.test(w)).length, 0, "no actual lands after the data date");
});

test("Mark not started clears every progress cell on a row with actuals — and leaves an unstarted row alone", () => {
  const { sheet, ids, col } = programme();
  const s = {
    ...sheet,
    rows: sheet.rows.map((r) =>
      r.id === ids.ex
        ? { ...r, cells: { ...r.cells, [col.as]: "2026-01-05", [col.af]: "2026-01-09", [col.phys]: 1, [col.rem]: "0d", [col.pct]: 1, [col.units]: 0.5 } }
        : r,
    ),
  };
  const p = plan(planMarkNotStarted(s, scheduleSheet(s), [ids.ex, ids.pour], "2026-10-03"));
  assert.deepEqual(p.changed, [ids.ex]);
  assert.deepEqual(p.unchanged, [ids.pour]);
  for (const c of [col.as, col.af, col.phys, col.rem, col.pct]) assert.equal(written(p, ids.ex, c), null);
  assert.equal(written(p, ids.ex, col.units), undefined, "units % is a measured quantity, not touched");
  const after = scheduleSheet(apply(s, p))!;
  assert.equal(after.tasks.get(ids.ex)!.status, "notStarted");
});

test("⚠ Mark not started reopens a row with an actual START only, and one with an actual FINISH only", () => {
  // Mutation sweep 2026-10-06: either actual alone is progress to clear — only a row with NEITHER is
  // already not started.
  const { sheet, ids, col } = programme();
  const s = {
    ...sheet,
    rows: sheet.rows.map((r) =>
      r.id === ids.ex ? { ...r, cells: { ...r.cells, [col.as]: "2026-01-05" } } : r.id === ids.pour ? { ...r, cells: { ...r.cells, [col.af]: "2026-01-20" } } : r,
    ),
  };
  const p = plan(planMarkNotStarted(s, scheduleSheet(s), [ids.ex, ids.pour], "2026-10-03"));
  assert.deepEqual(p.changed, [ids.ex, ids.pour]);
  assert.deepEqual(p.unchanged, []);
});

test("refusals: nothing selected, an unknown row, a sheet with no schedule", () => {
  const { sheet, result } = programme();
  assert.match((planMarkComplete(sheet, result, [], "2026-10-03") as { error: string }).error, /none selected/);
  assert.match((planMarkComplete(sheet, result, ["row_nope"], "2026-10-03") as { error: string }).error, /No row row_nope/);
  const r = appendRow([], {});
  const s: Sheet = { ...createScheduleSheet(), scheduleEnabled: false, rows: [r] };
  assert.match((planMarkComplete(s, null, [r.id], "2026-10-03") as { error: string }).error, /no schedule/);
  assert.match((planMarkNotStarted(s, null, [r.id], "2026-10-03") as { error: string }).error, /no schedule/);
});
