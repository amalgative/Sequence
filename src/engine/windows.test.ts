/**
 * §5.6's windows analysis.
 *
 * ⚠ The load-bearing assertions are the ones about what this does NOT claim.
 * "Attribute the movement to rows" invites reading a ranked slip list as blame,
 * and a row that slipped inside its float caused nothing — so `critical` and the
 * caveat both have to survive into the result.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { compareBaselines } from "./windows";
import { captureBaseline } from "../model/baseline";

const names: Record<string, string> = {
  slip: "Rebar and formwork",
  early: "Blinding",
  same: "Excavate",
  floaty: "Landscaping",
  gone: "Temporary fencing",
  added: "Extra dewatering",
};
const nameOf = (id: string) => names[id] ?? id;

const revA = captureBaseline({
  id: "bsl_a",
  name: "Rev A",
  takenAt: "2026-01-01T00:00:00Z",
  partial: false,
  rows: {
    slip: { start: "2026-03-02", finish: "2026-03-06", durationDays: 5, cost: 1000 },
    early: { start: "2026-03-09", finish: "2026-03-13", durationDays: 5 },
    same: { start: "2026-03-16", finish: "2026-03-20", durationDays: 5 },
    floaty: { start: "2026-06-01", finish: "2026-06-05", durationDays: 5 },
    gone: { start: "2026-03-02", finish: "2026-03-03", durationDays: 2 },
  },
});

const revC = captureBaseline({
  id: "bsl_c",
  name: "Rev C",
  takenAt: "2026-04-01T00:00:00Z",
  partial: false,
  rows: {
    slip: { start: "2026-03-02", finish: "2026-03-16", durationDays: 11, cost: 2200 },
    early: { start: "2026-03-06", finish: "2026-03-10", durationDays: 5 },
    same: { start: "2026-03-16", finish: "2026-03-20", durationDays: 5 },
    floaty: { start: "2026-06-15", finish: "2026-06-19", durationDays: 5 },
    added: { start: "2026-04-01", finish: "2026-04-03", durationDays: 3 },
  },
});

// ── the comparison ───────────────────────────────────────────────────────────

test("movement is reported per row, worst slip first", () => {
  const r = compareBaselines(revA, revC, nameOf);
  assert.equal(r.blocked, undefined);
  // slip +10, floaty +14 — floaty moved further, so it leads.
  assert.deepEqual(r.moved.map((m) => m.name), ["Landscaping", "Rebar and formwork", "Blinding"]);
  assert.equal(r.moved.find((m) => m.rowId === "slip")!.finishDeltaDays, 10);
  assert.equal(r.moved.find((m) => m.rowId === "early")!.finishDeltaDays, -3);
  assert.equal(r.unchangedCount, 1, "the unmoved row was not counted");
});

test("⚠ rows added and removed between baselines are named — that is scope change", () => {
  const r = compareBaselines(revA, revC, nameOf);
  assert.deepEqual(r.addedRows, ["added"]);
  assert.deepEqual(r.removedRows, ["gone"]);
});

test("§5.1's cost travels with the baseline, and blank is not zero", () => {
  const r = compareBaselines(revA, revC, nameOf);
  const slip = r.moved.find((m) => m.rowId === "slip")!;
  assert.equal(slip.costBefore, 1000);
  assert.equal(slip.costAfter, 2200);
  assert.equal(slip.costDelta, 1200);

  // ⚠ An uncosted side gives null, not the other side's figure — reporting that
  // would invent an overspend out of a baseline taken before §8 existed.
  const early = r.moved.find((m) => m.rowId === "early")!;
  assert.equal(early.costBefore, null);
  assert.equal(early.costDelta, null);
});

test("⚠ a row that moved ONLY in cost still counts as moved", () => {
  const priced = captureBaseline({
    id: "bsl_p", name: "Priced", takenAt: "t", partial: false,
    rows: { same: { start: "2026-03-16", finish: "2026-03-20", durationDays: 5, cost: 500 } },
  });
  const repriced = captureBaseline({
    id: "bsl_q", name: "Repriced", takenAt: "t", partial: false,
    rows: { same: { start: "2026-03-16", finish: "2026-03-20", durationDays: 5, cost: 900 } },
  });
  const r = compareBaselines(priced, repriced, nameOf);
  assert.equal(r.moved.length, 1);
  assert.equal(r.moved[0].finishDeltaDays, 0);
  assert.equal(r.moved[0].costDelta, 400);
});

// ── the window ───────────────────────────────────────────────────────────────

test("a window confines the comparison, and says how many it dropped", () => {
  // March only: `floaty` runs in June on both sides and falls outside.
  const r = compareBaselines(revA, revC, nameOf, { from: "2026-03-01", to: "2026-03-31" });
  assert.equal(r.moved.some((m) => m.rowId === "floaty"), false, "a June row was in a March window");
  assert.equal(r.outsideWindow, 1);
  assert.deepEqual(r.window, { from: "2026-03-01", to: "2026-03-31" });
});

test("⚠ a row is IN the window if EITHER span overlaps it", () => {
  // Filtering on one side only would drop exactly the rows that moved into or
  // out of the period — which are the interesting ones.
  const before = captureBaseline({
    id: "bsl_1", name: "A", takenAt: "t", partial: false,
    rows: { r: { start: "2026-02-01", finish: "2026-02-05", durationDays: 5 } },
  });
  const after = captureBaseline({
    id: "bsl_2", name: "B", takenAt: "t", partial: false,
    rows: { r: { start: "2026-03-10", finish: "2026-03-14", durationDays: 5 } },
  });
  // The row moved INTO March. It was outside the window before and inside after.
  const into = compareBaselines(before, after, nameOf, { from: "2026-03-01", to: "2026-03-31" });
  assert.equal(into.moved.length, 1, "a row that moved into the window was dropped");
  assert.equal(into.outsideWindow, 0);

  /**
   * ⚠⚠ **And the OTHER direction, which a mutation proved was untested.**
   * Checking only the AFTER span still catches a row moving in — it is a row
   * moving OUT that separates them, and work sliding out of the period is
   * exactly what a windows analysis is looking for.
   */
  const outOf = compareBaselines(after, before, nameOf, { from: "2026-03-01", to: "2026-03-31" });
  assert.equal(outOf.moved.length, 1, "a row that moved OUT of the window was dropped");
  assert.equal(outOf.outsideWindow, 0);
});

// ── what it refuses to claim ─────────────────────────────────────────────────

test("⚠⚠ CRITICAL is carried, so slippage that mattered is distinguishable", () => {
  // A row that slipped three weeks inside its float caused nothing. Without this
  // a ranked slip list reads as blame, which is the forensic analysis §5.6 puts
  // out of scope.
  const r = compareBaselines(revA, revC, nameOf, null, (id) => id === "slip");
  assert.equal(r.moved.find((m) => m.rowId === "slip")!.critical, true);
  assert.equal(r.moved.find((m) => m.rowId === "floaty")!.critical, false);

  // ⚠ The biggest mover is NOT the critical one here — exactly the case that
  // makes ranking-as-blame wrong.
  assert.equal(r.moved[0].rowId, "floaty");
  assert.equal(r.moved[0].critical, false);
});

test("⚠ without a schedule, critical is null — not false", () => {
  // False would assert every row is off the critical path, which is a claim.
  // Null says nobody asked. And the comparison still works, which is the point:
  // two baselines are comparable on a sheet whose logic no longer schedules.
  const r = compareBaselines(revA, revC, nameOf);
  for (const m of r.moved) assert.equal(m.critical, null);
});

test("⚠⚠ the caveat travels IN the result, not only in the module", () => {
  // A caller printing a slip list needs it; a comment in a source file does not
  // reach the person reading the report.
  const r = compareBaselines(revA, revC, nameOf);
  assert.match(r.summary.caveat, /movement, not causation/);
  // ⚠⚠ Was `/§5\.6/`. The caveat's job is to say this reports MOVEMENT and not
  // causation; the section number was never the part a reader could use.
  assert.match(r.summary.caveat, /movement, not causation/i);
});

test("summary counts both directions", () => {
  const r = compareBaselines(revA, revC, nameOf);
  assert.equal(r.summary.slipped, 2);
  assert.equal(r.summary.pulledEarlier, 1);
  assert.equal(r.summary.worstSlipDays, 14);
});

test("comparing a baseline with itself is refused with a reason", () => {
  const r = compareBaselines(revA, revA, nameOf);
  assert.match(r.blocked ?? "", /same baseline/);
  assert.deepEqual(r.moved, []);
});

test("⚠ direction is the CALLER's ordering, not the capture dates", () => {
  // §5.1 lets a baseline be named and dated freely; "compare Rev C with Rev A"
  // is a legitimate question, and inferring direction from `takenAt` would
  // silently reverse every sign on a re-issued baseline.
  const forward = compareBaselines(revA, revC, nameOf);
  const backward = compareBaselines(revC, revA, nameOf);
  assert.equal(forward.moved.find((m) => m.rowId === "slip")!.finishDeltaDays, 10);
  assert.equal(backward.moved.find((m) => m.rowId === "slip")!.finishDeltaDays, -10);
});

/* -- four surviving mutants, 2026-09-17 ------------------------------------ */

/**
 * ⛔⛔ THE SWEEP RETURNED **4 OF 16**, and all four are boundaries:
 *
 * ```
 * :137  finish >= from && start <= to   → `start < to`, and `finish > from`
 * :198  finishDeltaDays > 0             → `>=`   an unmoved row counted as SLIPPED
 * :199  finishDeltaDays < 0             → `<=`   the same row ALSO counted as pulled earlier
 * ```
 *
 * ⚠⚠ The two summary ones are the same row counted twice in opposite directions:
 * with both mutations a task that did not move appears as slipped AND as pulled
 * earlier, and the totals stop adding up to anything. §5.6's whole output is those
 * counts, so this is the number a delay claim would quote.
 */

/**
 * A pair built for the boundary cases the shared fixture cannot reach.
 *
 * ⚠⚠ `moved` holds a row when the finish OR the start OR the cost changed — so a
 * row can sit in `moved` with `finishDeltaDays === 0`. The revA/revC pair has no
 * such row, which is exactly why `> 0` → `>= 0` survived against it.
 */
const edgeBefore = captureBaseline({
  id: "bsl_eb",
  name: "Edge before",
  takenAt: "2026-01-01T00:00:00Z",
  partial: false,
  rows: {
    // Start moves, finish does not — `finishDeltaDays === 0` INSIDE `moved`.
    startOnly: { start: "2026-03-02", finish: "2026-03-20", durationDays: 15 },
    // Both spans FINISH exactly on the window edge used below.
    onEdge: { start: "2026-02-02", finish: "2026-03-06", durationDays: 25, cost: 100 },
    realSlip: { start: "2026-03-02", finish: "2026-03-06", durationDays: 5 },
  },
});
const edgeAfter = captureBaseline({
  id: "bsl_ea",
  name: "Edge after",
  takenAt: "2026-04-01T00:00:00Z",
  partial: false,
  rows: {
    startOnly: { start: "2026-03-09", finish: "2026-03-20", durationDays: 10 },
    onEdge: { start: "2026-02-09", finish: "2026-03-06", durationDays: 20, cost: 150 },
    realSlip: { start: "2026-03-02", finish: "2026-03-13", durationDays: 10 },
  },
});

test("⛔⛔ A ROW IN `moved` WHOSE FINISH HELD IS NEITHER SLIPPED NOR PULLED EARLIER", () => {
  /*
   * `startOnly` moved its start a week and kept its finish, so it is in `moved`
   * with a finish delta of zero. `>= 0` counts it as SLIPPED; `<= 0` counts the
   * same row as PULLED EARLIER. Either way §5.6's headline counts — the numbers a
   * delay claim would quote — describe movement that did not happen.
   */
  const r = compareBaselines(edgeBefore, edgeAfter, nameOf);
  const zero = r.moved.filter((m) => m.finishDeltaDays === 0);
  assert.ok(zero.length > 0, `the fixture must put a zero-delta row in moved — got ${zero.length}`);

  assert.equal(r.summary.slipped, 1, "⛔ only the row whose finish moved LATER is slipped");
  assert.equal(r.summary.pulledEarlier, 0, "⛔ and none moved earlier, despite a zero delta being present");
  assert.ok(
    r.summary.slipped + r.summary.pulledEarlier < r.moved.length,
    "a zero-delta row belongs to neither count",
  );
});

test("⛔⛔ A ROW FINISHING EXACTLY ON THE WINDOW'S FIRST DAY IS INSIDE IT", () => {
  /*
   * `finish >= from` — the equality is the whole case. `onEdge` finishes on
   * 2026-03-06 in BOTH revisions, so with `> from` neither span hits and the row
   * is excluded from a window that begins on the day it ends.
   * ⚠ The shared fixture could not show this: its rows' after-spans reach past the
   * edge, so `hit(afterSpan)` kept them in regardless.
   */
  const r = compareBaselines(edgeBefore, edgeAfter, nameOf, { from: "2026-03-06", to: "2026-03-31" });
  assert.ok(
    r.moved.some((m) => m.rowId === "onEdge"),
    `⛔ the row finishing on the window's first day must be inside — outside: ${r.outsideWindow}`,
  );
});

test("⛔⛔ A ROW THAT DID NOT MOVE IS NEITHER SLIPPED NOR PULLED EARLIER", () => {
  /*
   * `same` has identical dates in both revisions — `>=` counts it as slipped,
   * `<=` counts it as pulled earlier, and a mutation either side turns a stable
   * programme into a moving one.
   */
  const r = compareBaselines(revA, revC, nameOf);
  const unmoved = r.moved.filter((m) => m.finishDeltaDays === 0);
  assert.ok(unmoved.length > 0 || r.unchangedCount > 0, "the control: something did not move");

  const slipped = r.moved.filter((m) => m.finishDeltaDays > 0).length;
  const earlier = r.moved.filter((m) => m.finishDeltaDays < 0).length;
  assert.equal(r.summary.slipped, slipped, "⛔ slipped counts only rows whose finish moved LATER");
  assert.equal(r.summary.pulledEarlier, earlier, "⛔ and pulled-earlier only those that moved sooner");

  // ⛔ THE DISCRIMINATOR: a row cannot be in both, which is what the two
  // mutations together produce.
  assert.ok(
    r.summary.slipped + r.summary.pulledEarlier <= r.moved.length,
    "a row counted in both directions makes the totals exceed the rows",
  );
  assert.ok(r.summary.slipped >= 1 && r.summary.pulledEarlier >= 1, "and the fixture exercises both");
});

test("⛔⛔ A WINDOW INCLUDES ITS OWN EDGES", () => {
  /*
   * `finish >= from && start <= to` — a task touching either edge is IN. `start <
   * to` drops a task starting on the window's last day; `finish > from` drops one
   * finishing on its first. Both are the same defect: a report that quietly
   * excludes the work at the boundary somebody chose deliberately.
   */
  /*
   * ⚠ `outsideWindow` is a COUNT, not a list — and `slip` runs 2026-03-02 →
   * 03-06 (before) / 03-02 → 03-16 (after), so a window ending on its start day
   * or beginning on its finish day touches it at exactly one edge.
   */
  const wide = compareBaselines(revA, revC, nameOf, { from: "2026-01-01", to: "2026-12-31" });
  assert.equal(wide.outsideWindow, 0, "the control: a window covering everything excludes nothing");
  const inWide = wide.moved.length;

  const touchesStart = compareBaselines(revA, revC, nameOf, { from: "2026-02-01", to: "2026-03-02" });
  assert.ok(
    touchesStart.moved.some((m) => m.rowId === "slip"),
    "⛔ a row STARTING on the window's last day is inside it",
  );

  const touchesFinish = compareBaselines(revA, revC, nameOf, { from: "2026-03-06", to: "2026-04-30" });
  assert.ok(
    touchesFinish.moved.some((m) => m.rowId === "slip"),
    "⛔ and one FINISHING on the window's first day is inside it too",
  );

  /*
   * ⚠ The control, without which "everything is inside" satisfies both: a window
   * nothing touches must exclude rows, and the counts must add up.
   */
  const march = compareBaselines(revA, revC, nameOf, { from: "2026-03-01", to: "2026-03-20" });
  assert.ok(march.outsideWindow > 0, `a June row is outside a March window — ${march.outsideWindow} excluded`);
  assert.equal(
    march.moved.length + march.outsideWindow,
    inWide,
    "every row is either inside the window or counted as outside it",
  );
});
