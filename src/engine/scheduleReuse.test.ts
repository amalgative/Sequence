/**
 * Reusing a schedule the engine already worked out (0.6.5 performance pass) — and the three things
 * that make it SAFE rather than merely fast:
 *
 *   1. `SCHEDULE_READS` names every sheet field `scheduleSheet` reads, recorded through a Proxy on
 *      sheets that exercise every branch the bridge has (costing, a baseline, resourcing, people's
 *      calendars, recurring tasks, splits). A field the bridge starts reading that is not listed
 *      fails here, before it can let a stale result through.
 *   2. `reusingScheduler` answers from memory only when EVERY listed field is the same object, and
 *      remembers no more than it was asked to.
 *   3. `costMapFor` re-prices a remembered result when the pool changed — so a reused result never
 *      shows the rates of the moment it was first computed. (It already showed stale rates after a
 *      rate change with no edit; that is fixed with it.)
 *
 * And the Gantt's scenario ghost, which reuses the same list: an edit to the live rows draws the
 * same ghost without scheduling the scenario again; an edit to anything the scenario reads does not.
 *
 * ⚠ Work is COUNTED (result identity, row reads), never timed. Proved red by breaking the source —
 * the handback lists each mutant.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule065 } from "../../test/perf/schedule065";
import { reusingScheduler, SCHEDULE_READS, scheduleSheet } from "./bridge";
import { costMapFor, costOfFor } from "./cost";
import { compareScenarios, scenarioGhost } from "./scenarioCompare";
import type { Row, Sheet } from "../model";

const F = schedule065({ rows: 600, series: 4, scenarios: 2 });

/** `sheet` behind a Proxy that records every top-level field read. */
function recording(sheet: Sheet): { sheet: Sheet; read: Set<string> } {
  const read = new Set<string>();
  const proxy = new Proxy(sheet, {
    get(t, k, r) {
      if (typeof k === "string") read.add(k);
      return Reflect.get(t, k, r);
    },
  });
  return { sheet: proxy, read };
}

test("⚠⚠ SCHEDULE_READS lists every sheet field scheduleSheet reads — on every branch the bridge has", () => {
  const splitsCol = F.sheet.columns.find((c) => c.system === "splits");
  const durationCol = F.col.duration!;
  const leaf = F.leafIds[40]!;
  // A split on one row, so the splits branch runs too.
  const withSplit: Sheet = splitsCol
    ? { ...F.sheet, rows: F.sheet.rows.map((r) => (r.id === leaf ? { ...r, cells: { ...r.cells, [durationCol]: "6d", [splitsCol.id]: "2026-03-03+2" } } : r)) }
    : F.sheet;
  const variants: [string, Sheet][] = [
    ["the 0.6.5 fixture (costing, baseline, resourcing, people's calendars, recurring tasks)", withSplit],
    ["costing off", { ...F.sheet, costingEnabled: false }],
    ["resourcing off", { ...F.sheet, resourcingEnabled: false }],
    ["no schedule", { ...F.sheet, scheduleEnabled: false }],
    ["no rows", { ...F.sheet, rows: [] }],
  ];
  const all = new Set<string>();
  for (const [what, sheet] of variants) {
    const r = recording(sheet);
    scheduleSheet(r.sheet);
    for (const k of r.read) all.add(k);
    const missing = [...r.read].filter((k) => !(SCHEDULE_READS as readonly string[]).includes(k));
    assert.deepEqual(missing, [], `${what}: scheduleSheet read ${missing.join(", ")}, which SCHEDULE_READS does not list — a remembered result would ignore it`);
  }
  // ⚠ And the fixture really did reach the branches: a list nothing reads proves nothing.
  for (const k of ["rows", "columns", "schedule", "costingEnabled", "baselines", "resourcingEnabled", "assignments", "resourceCalendars", "scheduleEnabled"]) {
    assert.ok(all.has(k), `no variant read ${k} — the fixture no longer exercises that branch`);
  }
});

test("⚠⚠ reusingScheduler answers from memory only when every listed field is the very same object", () => {
  const schedule = reusingScheduler(4);
  const first = schedule(F.sheet)!;
  assert.ok(first && first.tasks.size === F.sheet.rows.length);
  // An unlisted field changed (a format rule list, a comment): the same result, no engine run.
  assert.equal(schedule({ ...F.sheet, formatRules: [] }), first, "a change the engine never reads re-ran the engine");
  // Each listed field changed alone, as a fresh object with the same content: scheduled afresh.
  for (const k of SCHEDULE_READS) {
    const v = F.sheet[k];
    const fresh = Array.isArray(v) ? [...v] : typeof v === "object" && v !== null ? { ...v } : v;
    if (fresh === v) continue; // a boolean cannot be a fresh object with the same value
    const again = schedule({ ...F.sheet, [k]: fresh } as Sheet);
    assert.notEqual(again, first, `a new ${k} was answered from memory`);
    assert.deepEqual([...again!.tasks.keys()], [...first.tasks.keys()], `and the answer for a new ${k} is the same schedule`);
  }
  for (const k of ["scheduleEnabled", "costingEnabled", "resourcingEnabled"] as const) {
    const flipped = schedule({ ...F.sheet, [k]: !F.sheet[k] } as Sheet);
    assert.notEqual(flipped, first, `${k} flipped was answered from memory`);
  }
});

test("⚠ reusingScheduler remembers `size` answers, the most recently used kept", () => {
  const schedule = reusingScheduler(2);
  const a = F.sheet;
  const b = { ...F.sheet, rows: [...F.sheet.rows] };
  const c = { ...F.sheet, rows: [...F.sheet.rows] };
  const ra = schedule(a);
  const rb = schedule(b);
  assert.equal(schedule(a), ra, "a remembered answer is reused");
  schedule(c); // pushes out b, the least recently used — not a, used just now
  assert.equal(schedule(a), ra, "the most recently used answer is kept");
  assert.notEqual(schedule(b), rb, "the least recently used answer was forgotten");
});

test("⚠ hold keeps one remembered answer past any number of others, until it is let go — and never schedules", () => {
  const schedule = reusingScheduler(2);
  const live = F.sheet;
  const first = schedule(live);
  schedule.hold(live);
  for (let i = 0; i < 5; i++) schedule({ ...F.sheet, rows: [...F.sheet.rows] });
  assert.equal(schedule(live), first, "the held answer was pushed out by later ones");
  // Held, used, then let go: the hold no longer protects it.
  schedule.hold(null);
  for (let i = 0; i < 3; i++) schedule({ ...F.sheet, rows: [...F.sheet.rows] });
  assert.notEqual(schedule(live), first, "the answer stayed held after hold(null)");
  // A sheet with no remembered answer holds nothing, and holding it reads none of its rows.
  let reads = 0;
  const fresh = {
    ...F.sheet,
    rows: new Proxy([...F.sheet.rows], {
      get(t, k, r) {
        if (typeof k === "string" && /^\d/.test(k)) reads++;
        return Reflect.get(t, k, r);
      },
    }) as Row[],
  };
  schedule.hold(fresh);
  assert.equal(reads, 0, "hold scheduled a sheet it had no answer for");
});

test("⚠⚠ costMapFor re-prices a result when the pool changed — a remembered result never shows old rates", () => {
  const result = scheduleSheet(F.sheet)!;
  const assigned = Object.keys(F.sheet.assignments).find((id) => (costOfFor(F.sheet, result, F.pool)(id) ?? 0) > 0)!;
  assert.ok(assigned, "the fixture prices an assigned row");
  const before = costOfFor(F.sheet, result, F.pool)(assigned)!;
  const dearer = F.pool.map((p) => ({ ...p, rates: p.rates.map((r) => ({ ...r, amount: r.amount * 10 })) }));
  assert.equal(costOfFor(F.sheet, result, dearer)(assigned), before * 10, "the same result, a new pool: the new rates");
  // …and the same pool again is answered from the map, not re-priced: the same Map object.
  const m1 = costMapFor(result, F.sheet.assignments, dearer);
  assert.equal(costMapFor(result, F.sheet.assignments, dearer), m1, "an unchanged pool re-priced every row");
});

/** The ghost the old code drew: the scenario scheduled against the live sheet, every task. */
function ghostByHand(live: Sheet, s: (typeof F.scenarios)[number]) {
  const r = scheduleSheet({ ...live, columns: s.columns, rows: s.rows, schedule: s.schedule })!;
  return Object.fromEntries([...r.tasks].map(([id, t]) => [id, { start: t.start, finish: t.finish, durationDays: t.finishDay - t.startDay + 1, cost: null }]));
}

test("⚠⚠ the scenario ghost: a live-rows edit draws the SAME ghost unscheduled; a change the scenario reads schedules it again", () => {
  const scenario = F.sheet.scenarios[0]!;
  const ghost = scenarioGhost(F.sheet, scenario)!;
  assert.ok(ghost, "the scenario schedules");
  assert.deepEqual(ghost.rows, ghostByHand(F.sheet, scenario), "the ghost is the scenario's own schedule, every task");
  assert.equal(ghost.name, scenario.name);

  // An ordinary edit to the LIVE schedule — rows the scenario does not read.
  const edited: Sheet = { ...F.sheet, rows: F.sheet.rows.map((r, i) => (i === 50 ? { ...r, cells: { ...r.cells, [F.col.duration!]: "30d" } } : r)) };
  // ⚠ Identity is the count here: scheduling again builds a new ghost object, even with equal dates.
  assert.equal(scenarioGhost(edited, scenario), ghost, "a live-rows edit scheduled the scenario again");

  // A change the scenario DOES read — the live sheet's people's calendars — schedules it afresh.
  const leave: Sheet = {
    ...edited,
    resourceCalendars: { ...edited.resourceCalendars, [F.pool[1]!.id]: { baseCalendarId: null, exceptions: [{ date: "2026-03-02", working: false, note: "" }] } } as Sheet["resourceCalendars"],
  };
  const moved = scenarioGhost(leave, scenario)!;
  assert.notEqual(moved, ghost, "a change to the people's calendars was answered from memory");
  assert.deepEqual(moved.rows, ghostByHand(leave, scenario), "and its ghost is the scenario scheduled on the new calendars");

  // A renamed scenario (a new object, the same content) is drawn under its new name.
  const renamed = { ...scenario, name: "Renamed" };
  assert.equal(scenarioGhost(leave, renamed)!.name, "Renamed", "a renamed scenario's ghost kept the old name");
  // An edit INSIDE the scenario (its rows, as `keepEditedScenario` writes them) moves its ghost.
  const longer = { ...renamed, rows: renamed.rows.map((r, i) => (i === 50 ? { ...r, cells: { ...r.cells, [F.col.duration!]: "40d" } } : r)) };
  assert.deepEqual(scenarioGhost(leave, longer)!.rows, ghostByHand(leave, longer), "an edit inside the scenario left its ghost where it was");
});

test("compareScenarios builds each side's engine input ONCE — the rows read per side stay within a pass budget", () => {
  const versions = ["current", ...F.sheet.scenarios.map((s) => s.id)];
  let reads = 0;
  const watch = (rows: Row[]) =>
    new Proxy(rows, {
      get(t, k, r) {
        if (typeof k === "string" && /^\d/.test(k)) reads++;
        return Reflect.get(t, k, r);
      },
    }) as Row[];
  const live: Sheet = { ...F.sheet, rows: watch(F.sheet.rows), scenarios: F.sheet.scenarios.map((s) => ({ ...s, rows: watch(s.rows) })) };
  const cmp = compareScenarios(live, versions, { pool: F.pool });
  assert.ok(!("error" in cmp) && !cmp.blocked);
  const perRowPerSide = reads / (F.sheet.rows.length * versions.length);
  // Measured 2026-10-19 on this fixture: 7.67 reads a row a side with the input built once, 9.67 when
  // it was built twice (the input's own pass plus the resource term's). The budget sits between.
  assert.ok(perRowPerSide <= 8.5,`${perRowPerSide.toFixed(2)} reads per row per side — the engine input is being built twice`);
});
