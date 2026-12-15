/**
 * Levelling does each piece of work once (0.6.6 performance pass) — and gives the same answer.
 *
 *   1. One schedule's load is read ONCE however many over-allocated days levelling looks at on it.
 *      The loop goes round once per move and once per day it sets aside, and every turn re-read the
 *      whole load — ~40 ms a time on a 6,700-row programme, for a schedule that had not changed.
 *   2. The same sheet, assignments, pool and options give the same proposal back — the review's
 *      Apply (`schedule.levelApply` proposes again to check nothing moved) no longer levels twice.
 *   3. The review's every tick starts from the schedule the proposal already worked out for the
 *      sheet, instead of running the engine for it again.
 *
 * ⚠ Work is COUNTED (reads through a Proxy, result identity), never timed. Each guard was proved red
 * by breaking the source (`tools/mutation-control.mjs`, `perf066-levelling.cases.json` in the handback).
 * ⚠ The "same answer" half — a proposal and a selection identical to the levelling before the pass,
 * on the 0.6.5 and 0.6.6 fixtures with every option — was checked against the old module at 2,300,
 * 3,200 and 6,700 rows; the engine's own baseline (`test/baselines/engine-schedule.json`) is unchanged.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule065 } from "../../test/perf/schedule065";
import { proposeLevelling, selectionWithResult, type LevellingOptions } from "./levelling";
import { contentHash } from "../model/scenarioShare";
import { scheduleSheet } from "./bridge";
import { overAllocations, scheduleLoad } from "./allocation";
import { peopleCalendarsOf } from "./bridge";
import type { AssignmentsByRow } from "../model/assignment";
import type { Sheet } from "../model";

const F = schedule065({ rows: 400, series: 2, scenarios: 1 });

/** `assignments` behind a Proxy that counts each row looked up — `scheduleLoad` asks once per task. */
function counted(assignments: AssignmentsByRow): { assignments: AssignmentsByRow; reads: () => number } {
  let n = 0;
  const proxy = new Proxy(assignments, {
    get(t, k, r) {
      if (typeof k === "string") n++;
      return Reflect.get(t, k, r);
    },
  });
  return { assignments: proxy, reads: () => n };
}

/**
 * ⚠⚠ The same answers as the levelling BEFORE the pass: each proposal and a half-ticked selection,
 * fingerprinted (`contentHash` of their JSON) by running the pre-pass `levelling.ts` on this fixture.
 * A change that moves any figure — a move, a date, a reason, the order — moves a fingerprint.
 */
const BEFORE_THE_PASS: Record<string, [LevellingOptions, string]> = {
  default: [{}, "45fe607d1c6ddeab:22fdbb49df4e7093:10:280"],
  finishMoves: [{ withinFloatOnly: false }, "45fe607d1c6ddeab:22fdbb49df4e7093:10:280"],
  threeMoves: [{ maxPasses: 3 }, "f3c4b4083ccc89e2:42197d1998a8d643:3:275"],
  onePerson: [{ resourceIds: [F.pool[1]!.id] }, "0578a9e740a42269:53804719ba45f137:10:63"],
  someRows: [{ rowIds: F.leafIds.filter((_, i) => i % 5 === 0) }, "fb075d365560a574:1f852eb3d280a251:5:105"],
  window: [{ window: { from: "2026-03-01", to: "2026-10-31" } }, "53613ceedf95d5c4:bd61c4ac976ec27e:10:261"],
  priority: [{ priorityColumnId: F.col.budget! }, "6af518a5e608a653:3ae81e785898d6ce:11:278"],
};

test("⚠⚠ every proposal and selection is the one levelling gave before the pass", () => {
  for (const [name, [options, want]] of Object.entries(BEFORE_THE_PASS)) {
    const p = proposeLevelling({ ...F.sheet }, F.sheet.assignments, F.pool, options);
    const half = p.moves.filter((_, i) => i % 2 === 0).map((m) => m.rowId);
    const s = selectionWithResult({ ...F.sheet }, F.sheet.assignments, F.pool, p, half, options).selection;
    const got = `${contentHash(JSON.stringify(p))}:${contentHash(JSON.stringify(s))}:${p.moves.length}:${p.unresolved.length}`;
    assert.equal(got, want, `${name}: levelling's answer changed`);
  }
});

test("⚠⚠ one schedule's load is read once, however many days levelling sets aside on it", () => {
  const result = scheduleSheet(F.sheet)!;
  const people = peopleCalendarsOf(F.sheet);
  // One reading of the load, counted the same way.
  const one = counted(F.sheet.assignments);
  overAllocations(scheduleLoad(result, one.assignments, F.pool, people));
  const perLoad = one.reads();
  assert.ok(perLoad > 100, `a load reads every task's assignments (${perLoad})`);

  // Two moves at most, so nearly every turn of the loop is a day set aside on an unchanged schedule.
  const c = counted(F.sheet.assignments);
  const p = proposeLevelling({ ...F.sheet }, c.assignments, F.pool, { maxPasses: 2, withinFloatOnly: false });
  assert.equal(p.moves.length, 2, "the fixture still gives levelling two moves to make");
  assert.ok(p.unresolved.length > 50, `the fixture still leaves many days unresolved (${p.unresolved.length})`);
  // The schedule changes three times at most (before, after each move): one reading each.
  assert.ok(
    c.reads() <= 3 * perLoad,
    `levelling read the load ${(c.reads() / perLoad).toFixed(1)} times for three schedules — it re-read an unchanged schedule for every day it looked at`,
  );
});

test("⚠⚠ the same sheet, assignments, pool and options give the same proposal back — no second levelling", () => {
  const sheet = { ...F.sheet };
  const a = proposeLevelling(sheet, sheet.assignments, F.pool, { withinFloatOnly: true });
  const b = proposeLevelling(sheet, sheet.assignments, F.pool, { withinFloatOnly: true });
  assert.equal(b, a, "the same inputs levelled again");
  // Any one of the four differing is levelled afresh — and an equal answer from a fresh run proves the
  // remembered one is the answer.
  const fresh = proposeLevelling({ ...sheet }, sheet.assignments, F.pool, { withinFloatOnly: true });
  assert.notEqual(fresh, a, "a different sheet object was answered from memory");
  assert.deepEqual(fresh, a);
  // Each change measured against the proposal remembered just before it.
  const after = (changed: () => unknown, what: string) => {
    const base = proposeLevelling(sheet, sheet.assignments, F.pool, { withinFloatOnly: true });
    assert.notEqual(changed(), base, what);
  };
  after(() => proposeLevelling(sheet, sheet.assignments, F.pool, { withinFloatOnly: false }), "different options were answered from memory");
  after(() => proposeLevelling(sheet, sheet.assignments, [...F.pool], { withinFloatOnly: true }), "a different pool was answered from memory");
  after(() => proposeLevelling(sheet, { ...sheet.assignments }, F.pool, { withinFloatOnly: true }), "different assignments were answered from memory");
  // ⚠ The options as levelling READS them (`defaulted`, 2026-10-21): a move limit given as `undefined`
  // — or `null`, which is no number — is ABSENT and takes the default, so each is the default's request
  // and is answered as the default is. (Until then `{ ...DEFAULTS, ...options }` kept an explicit
  // undefined as "no limit", and the same spread let an omitted withinFloatOnly move the finish.)
  const byDefault = proposeLevelling(sheet, sheet.assignments, F.pool, { withinFloatOnly: true });
  const undef = proposeLevelling(sheet, sheet.assignments, F.pool, { maxPasses: undefined, withinFloatOnly: true });
  const none = proposeLevelling(sheet, sheet.assignments, F.pool, { maxPasses: null as unknown as number, withinFloatOnly: true });
  assert.ok(byDefault.moves.length > 0, "the fixture gives levelling moves to make");
  assert.deepEqual(undef.moves, byDefault.moves, "an undefined move limit was not the default one");
  assert.deepEqual(none.moves, byDefault.moves, "a null move limit was not the default one");
  const capped = proposeLevelling(sheet, sheet.assignments, F.pool, { maxPasses: 1 });
  assert.equal(capped.moves.length, 1, "a different move limit was answered from memory");
});

test("⚠⚠ a review tick starts from the schedule the proposal worked out — the engine is not run for it again", () => {
  // The rows behind a Proxy that counts each row read: the engine reads every row of the sheet it
  // schedules, and nothing else a tick does reads them all more than once.
  let reads = 0;
  const rows = new Proxy(F.sheet.rows, {
    get(t, k, r) {
      if (typeof k === "string" && /^\d+$/.test(k)) reads++;
      return Reflect.get(t, k, r);
    },
  });
  const sheet: Sheet = { ...F.sheet, rows };
  const proposal = proposeLevelling(sheet, sheet.assignments, F.pool, {});
  const ticked = proposal.moves.filter((_, i) => i % 2 === 0).map((m) => m.rowId);
  assert.ok(ticked.length >= 2, "the fixture gives the review moves to tick");

  const before = scheduleSheet(sheet);
  reads = 0;
  const handed = selectionWithResult(sheet, sheet.assignments, F.pool, proposal, ticked, {}, before);
  const supplied = reads;
  reads = 0;
  const viaReuse = selectionWithResult(sheet, sheet.assignments, F.pool, proposal, ticked, {});
  const reused = reads;
  // A sheet levelling has never scheduled (one field differs): its "before" has to be worked out.
  const other: Sheet = { ...sheet, resourceCalendars: { ...sheet.resourceCalendars } };
  reads = 0;
  selectionWithResult(other, other.assignments, F.pool, proposal, ticked, {});
  const unseen = reads;

  assert.ok(unseen >= supplied + F.sheet.rows.length, `the probe cannot see an engine run (${unseen} vs ${supplied})`);
  assert.equal(reused, supplied, "a tick ran the engine for the sheet the proposal had already scheduled");
  // And it is the right schedule: the same figures as with the schedule handed in.
  assert.deepEqual(viaReuse.selection, handed.selection);
});
