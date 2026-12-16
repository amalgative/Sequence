/**
 * §7.6's levelling proposal.
 *
 * ⚠⚠ **Every test here builds a fixture that GENUINELY over-allocates, and the
 * first assertion checks that.** A levelling test on a level programme passes
 * whatever the code does — the vacuous-fixture trap `alertRecorder.test.ts`
 * records, where `demoSheet()`'s null data date made a whole file inert.
 *
 * ⚠ The load-bearing assertions are the refusals: levelling must not move a row
 * that has started, must not exceed float when told not to, and must NAME what it
 * could not fix rather than reporting a level programme.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { applyLevelling, proposeLevelling, rowToMove } from "./levelling";
import { scheduleCalendarsFor, scheduleSheet, sheetToScheduleInput } from "./bridge";
import { schedule, type ScheduleReuseCache } from "./schedule/schedule";
import { dailyLoad, overAllocations, scheduleLoad } from "./allocation";
import { createColumn, createScheduleSheet, appendRow } from "../model/factory";
import { ResourceSchema, type Resource } from "../model/resource";
import { AssignmentSchema, type AssignmentsByRow } from "../model/assignment";
import { newId } from "../model/ids";
import { fromDayIndex, toDayIndex } from "../model/dates";
import type { Sheet } from "../model";

const mason: Resource = ResourceSchema.parse({
  id: "res_mason",
  kind: "person",
  name: "A. Mason",
});

const assign = (over: Record<string, unknown> = {}) =>
  AssignmentSchema.parse({ id: newId("assignment"), resourceId: mason.id, ...over });

/**
 * Two independent five-day rows, both starting at the project start, both fully
 * assigned to one person. Nothing links them, so both are free to move and the
 * clash is real.
 */
function clashingSheet(): { sheet: Sheet; assignments: AssignmentsByRow; ids: string[] } {
  const base = createScheduleSheet("Programme");
  const nameCol = base.columns[0].id;
  const durCol = base.columns.find((c) => c.system === "duration")!.id;

  const rows: ReturnType<typeof appendRow>[] = [];
  const a = appendRow(rows, { [nameCol]: "Pour slab", [durCol]: "5d" });
  rows.push(a);
  const b = appendRow(rows, { [nameCol]: "Strip formwork", [durCol]: "5d" });
  rows.push(b);

  const sheet: Sheet = { ...base, rows, resourcingEnabled: true };
  return {
    sheet,
    assignments: { [String(a.id)]: [assign()], [String(b.id)]: [assign()] },
    ids: [String(a.id), String(b.id)],
  };
}

/** ⚠ The guard every test leans on: the fixture really does clash. */
function assertClashes(sheet: Sheet, assignments: AssignmentsByRow) {
  const result = scheduleSheet(sheet)!;
  const over = overAllocations(dailyLoad(result, assignments, [mason], {}));
  assert.ok(over.length > 0, "fixture does not over-allocate, so the test cannot fail");
  return over;
}

test("⚠ the fixture over-allocates — without this every test below is vacuous", () => {
  const { sheet, assignments } = clashingSheet();
  const over = assertClashes(sheet, assignments);
  assert.equal(over[0].allocated, 200);
  assert.equal(over[0].available, 100);
});

test("levelling proposes a move, names what it resolves, and applies nothing", () => {
  const { sheet, assignments } = clashingSheet();
  assertClashes(sheet, assignments);

  const p = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false });
  assert.equal(p.blocked, undefined);
  assert.equal(p.moves.length, 1, "one of the two rows should give");

  const move = p.moves[0];
  assert.ok(move.delayDays > 0, "levelling only delays");
  assert.equal(move.resolves.resourceId, mason.id);
  assert.equal(move.resolves.resourceName, "A. Mason");
  assert.equal(move.resolves.allocated, 200);
  assert.equal(move.resolves.available, 100);

  // ⚠⚠ The whole point of §7.6: the sheet is untouched.
  const after = scheduleSheet(sheet)!;
  assert.equal(after.tasks.get(move.rowId)!.start, move.before.start, "the sheet was mutated");
});

test("⚠⚠ the proposal actually RESOLVES the clash — not just reports one", () => {
  // Without this, a `proposeLevelling` that returned a plausible-looking move and
  // changed nothing would pass every other test in this file.
  const { sheet, assignments } = clashingSheet();
  const p = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false });
  const levelled = applyLevelling(sheet, p.moves, p.moves.map((m) => m.rowId));
  const over = overAllocations(dailyLoad(scheduleSheet(levelled)!, assignments, [mason], {}));
  assert.deepEqual(over, [], "the accepted proposal left the clash in place");
  assert.deepEqual(p.unresolved, [], "and it should have said so");
});

test("⚠⚠ within float only — the DEFAULT — refuses a move that costs the finish", () => {
  // Both rows are on the critical path (nothing has float), so the only way to
  // separate them is to push the finish out. §7.6 makes that a CHOICE, so the
  // default must decline and say what is left.
  const { sheet, assignments } = clashingSheet();
  assertClashes(sheet, assignments);

  const p = proposeLevelling(sheet, assignments, [mason], {});
  assert.deepEqual(p.moves, [], "levelled past the float without being asked");
  assert.ok(p.unresolved.length > 0, "silently reported a level programme");
  assert.equal(p.projectFinish.deltaDays, 0);

  // ⚠ The control: the SAME fixture does produce a move when the finish may move,
  // so the refusal is about float and not about the fixture being unlevellable.
  const allowed = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false });
  assert.equal(allowed.moves.length, 1);
});

test("⛔⛔ an option given as UNDEFINED is absent — the default, not a falsy value", () => {
  // `schedule.levelPropose` hands the engine `{ withinFloatOnly: undefined }` when the param is
  // omitted, and `{ ...DEFAULTS, ...options }` let that overwrite the default (true): the finish moved.
  const { sheet, assignments } = clashingSheet();
  const undef = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: undefined });
  assert.deepEqual(undef.moves, [], "an undefined withinFloatOnly let the finish move");
});

test("⛔ maxPasses given as UNDEFINED is the default limit (20) — not no limit at all", () => {
  // Twenty-two one-day tasks on one person need twenty-one moves; the default stops at twenty and says so.
  const { sheet, assignments } = programme(Array.from({ length: 22 }, () => ({ dur: "1d", assigned: true })));
  const p = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false, maxPasses: undefined });
  assert.equal(p.moves.length, 20, "an undefined maxPasses lifted the limit");
  assert.ok(p.unresolved.some((u) => u.reason === "limit"), "and what the limit left is named");
});

test("§7.6's knock-on to the project finish is reported", () => {
  const { sheet, assignments } = clashingSheet();
  const p = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false });
  assert.ok(p.projectFinish.deltaDays > 0, "delaying a critical row must move the finish");
  assert.notEqual(p.projectFinish.before, p.projectFinish.after);
});

test("⚠⚠ a row that has STARTED is never moved — even when it is the one float would pick", () => {
  // §4.7 gives it an actual start; levelling it proposes rewriting history.
  //
  // ⚠ **Rewritten because a mutation survived.** The first version set an actual
  // start and asserted the row was not in `moves` — but float ordering already
  // picked the OTHER row, so it passed with the started-row filter deleted. The
  // started row must be the one that WOULD move, or the test proves nothing.
  const { sheet } = clashingSheet();
  const ids = [...scheduleSheet(sheet)!.tasks.keys()];
  const fake = {
    tasks: new Map([
      // The started row has far more float, so float alone would move it.
      [ids[0], { totalFloat: 99, status: "inProgress" }],
      [ids[1], { totalFloat: 0, status: "notStarted" }],
    ]),
  } as unknown as Parameters<typeof rowToMove>[1];

  assert.equal(
    rowToMove(sheet, fake, ids, undefined),
    ids[1],
    "moved the row that is already underway",
  );
});

test("⚠ a day where every contributing row has started proposes nothing", () => {
  const { sheet } = clashingSheet();
  const ids = [...scheduleSheet(sheet)!.tasks.keys()];
  const fake = {
    tasks: new Map([
      [ids[0], { totalFloat: 5, status: "inProgress" }],
      [ids[1], { totalFloat: 5, status: "complete" }],
    ]),
  } as unknown as Parameters<typeof rowToMove>[1];
  assert.equal(rowToMove(sheet, fake, ids, undefined), null);
});

test("⚠ three rows with one underway can still be levelled apart", () => {
  // The bug the two conditions were conflated into: requiring two MOVABLE rows
  // meant one started row froze the whole day, even with two free rows on it.
  const { sheet } = clashingSheet();
  const ids = [...scheduleSheet(sheet)!.tasks.keys()];
  const third = "row_third";
  const fake = {
    tasks: new Map([
      [ids[0], { totalFloat: 0, status: "inProgress" }],
      [ids[1], { totalFloat: 2, status: "notStarted" }],
      [third, { totalFloat: 9, status: "notStarted" }],
    ]),
  } as unknown as Parameters<typeof rowToMove>[1];
  assert.equal(rowToMove(sheet, fake, [...ids, third], undefined), third);
});

test("resourcing off is BLOCKED with a reason, not silently level", () => {
  const { sheet, assignments } = clashingSheet();
  const off: Sheet = { ...sheet, resourcingEnabled: false };
  const p = proposeLevelling(off, assignments, [mason], {});
  assert.match(p.blocked ?? "", /Resourcing is not enabled/);
  assert.deepEqual(p.moves, []);
});

test("a level programme proposes nothing, and that is not an error", () => {
  const { sheet } = clashingSheet();
  const p = proposeLevelling(sheet, {}, [mason], {});
  assert.equal(p.blocked, undefined, "nothing to level is a real answer");
  assert.deepEqual(p.moves, []);
  assert.deepEqual(p.unresolved, []);
});

test("⚠ resources NOT under consideration are left alone", () => {
  const { sheet, assignments } = clashingSheet();
  assertClashes(sheet, assignments);
  const p = proposeLevelling(sheet, assignments, [mason], {
    withinFloatOnly: false,
    resourceIds: ["res_somebody_else"],
  });
  assert.deepEqual(p.moves, [], "levelled a resource the caller excluded");
});

test("⚠ a date window confines the proposal", () => {
  const { sheet, assignments } = clashingSheet();
  assertClashes(sheet, assignments);
  const p = proposeLevelling(sheet, assignments, [mason], {
    withinFloatOnly: false,
    window: { from: "2030-01-01", to: "2030-12-31" },
  });
  assert.deepEqual(p.moves, [], "levelled outside the window it was given");
});

// ── who gives ────────────────────────────────────────────────────────────────

test("⚠ the row with MOST float moves, because it can move for free", () => {
  const { sheet } = clashingSheet();
  const result = scheduleSheet(sheet)!;
  const ids = [...result.tasks.keys()];
  // Hand-built results so float is the only difference.
  const fake = {
    tasks: new Map([
      [ids[0], { ...result.tasks.get(ids[0])!, totalFloat: 0, status: "notStarted" as const }],
      [ids[1], { ...result.tasks.get(ids[1])!, totalFloat: 10, status: "notStarted" as const }],
    ]),
  } as unknown as ReturnType<typeof scheduleSheet> & object;
  assert.equal(rowToMove(sheet, fake as never, ids, undefined), ids[1]);
});

test("⚠ a priority column overrides float, and BLANK means lowest priority", () => {
  // An untriaged row must not outrank one somebody explicitly ranked.
  const base = createScheduleSheet("P");
  const priority = createColumn("Priority", "number");
  const nameCol = base.columns[0].id;
  const rows: ReturnType<typeof appendRow>[] = [];
  const ranked = appendRow(rows, { [nameCol]: "Ranked", [priority.id]: 1 });
  rows.push(ranked);
  const blank = appendRow(rows, { [nameCol]: "Untriaged" });
  rows.push(blank);
  const sheet: Sheet = { ...base, columns: [...base.columns, priority], rows };

  const fake = {
    tasks: new Map([
      // The ranked row has MORE float, so float alone would move it.
      [String(ranked.id), { totalFloat: 99, status: "notStarted" }],
      [String(blank.id), { totalFloat: 0, status: "notStarted" }],
    ]),
  } as unknown as Parameters<typeof rowToMove>[1];

  assert.equal(
    rowToMove(sheet, fake, [String(ranked.id), String(blank.id)], priority.id),
    String(blank.id),
    "priority did not override float, or blank was treated as top priority",
  );
});

test("rowToMove needs two candidates — one row cannot clash with itself", () => {
  const { sheet } = clashingSheet();
  const result = scheduleSheet(sheet)!;
  const ids = [...result.tasks.keys()];
  assert.equal(rowToMove(sheet, result, [ids[0]], undefined), null);
});

// ── accepting a subset ───────────────────────────────────────────────────────

test("⚠⚠ applyLevelling returns a NEW sheet and mutates nothing", () => {
  const { sheet, assignments } = clashingSheet();
  const p = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false });
  const before = JSON.stringify(sheet);
  const next = applyLevelling(sheet, p.moves, [p.moves[0].rowId]);
  assert.equal(JSON.stringify(sheet), before, "the input sheet was mutated");
  assert.notEqual(JSON.stringify(next), before, "nothing was applied");
});

test("only the ACCEPTED rows move", () => {
  const { sheet, assignments } = clashingSheet();
  const p = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false });
  const untouched = applyLevelling(sheet, p.moves, []);
  assert.equal(JSON.stringify(untouched), JSON.stringify(sheet), "an empty acceptance changed the sheet");
});

test("⚠ accepting a subset leaves a proposal that can be re-run", () => {
  // §7.6: "accepting a subset recomputes the remainder and re-proposes." The
  // recompute is the caller asking again against the returned sheet — this pins
  // that doing so is coherent rather than throwing or looping.
  const { sheet, assignments } = clashingSheet();
  const first = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false });
  const partial = applyLevelling(sheet, first.moves, first.moves.map((m) => m.rowId));
  const second = proposeLevelling(partial, assignments, [mason], { withinFloatOnly: false });
  assert.equal(second.blocked, undefined);
  assert.deepEqual(second.moves, [], "re-proposing after accepting everything still had work to do");
});

/**
 * ⚠⚠ **`nameOf` HAD NO ASSERTION AT ALL.** §7.6 asks for the row's name so that
 * a proposal "reads without a second lookup", and every test in this file
 * checked the dates, the delay and the resource while never once looking at the
 * label beside them. Two mutants survived there — one returning a DIFFERENT
 * row's name, one returning the column's id instead of the cell's value — and
 * both produce a proposal that is entirely correct except for who it is about.
 *
 * ⚠ The expected name is derived from the sheet here rather than written out,
 * so the test does not depend on which of the two tied rows gives way.
 */
test("⚠⚠ a move is labelled with ITS OWN row's name, not a neighbour's and not a column id", () => {
  const { sheet, assignments } = clashingSheet();
  assertClashes(sheet, assignments);
  const p = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false });
  assert.equal(p.moves.length, 1);

  const move = p.moves[0];
  const nameCol = sheet.columns[0].id;
  const itsRow = sheet.rows.find((r) => String(r.id) === move.rowId)!;
  assert.equal(move.name, String(itsRow.cells[nameCol]), "the move names its own row");
  assert.ok(
    ["Pour slab", "Strip formwork"].includes(move.name),
    `expected a row name, got ${JSON.stringify(move.name)}`,
  );
  // The other row's name must NOT be the label — the two are distinct strings,
  // which is the whole reason this fixture can tell them apart.
  const other = sheet.rows.find((r) => String(r.id) !== move.rowId)!;
  assert.notEqual(move.name, String(other.cells[nameCol]));
});

test("⚠⚠ a priority typed as TEXT still ranks — the column is `number`, the cell need not be", () => {
  /**
   * ⚠⚠ **The existing priority test stores `1` as a NUMBER, and with a numeric
   * cell `typeof raw === "number" ? raw : Number(raw)` and its inversion compute
   * the SAME value** — which is exactly why inverting it survived. A cell that
   * arrives as a string is not hypothetical: `Number(raw)` is in the code
   * because the author expected one, and an imported sheet supplies them.
   *
   * ⛔ Under the mutant the string is returned unconverted, `Number.isFinite`
   * says no, and the explicitly ranked row is demoted to BLANK — so the row
   * somebody triaged is the row that gets moved, which is the precise inversion
   * of what `priorityColumnId` promises.
   */
  const base = createScheduleSheet("P");
  const priority = createColumn("Priority", "number");
  const nameCol = base.columns[0].id;
  const rows: ReturnType<typeof appendRow>[] = [];
  const ranked = appendRow(rows, { [nameCol]: "Ranked", [priority.id]: "1" });
  rows.push(ranked);
  const blank = appendRow(rows, { [nameCol]: "Untriaged" });
  rows.push(blank);
  const sheet: Sheet = { ...base, columns: [...base.columns, priority], rows };

  const fake = {
    tasks: new Map([
      // The ranked row has MORE float, so float alone would move it.
      [String(ranked.id), { totalFloat: 99, status: "notStarted" }],
      [String(blank.id), { totalFloat: 0, status: "notStarted" }],
    ]),
  } as unknown as Parameters<typeof rowToMove>[1];

  assert.equal(
    rowToMove(sheet, fake, [String(ranked.id), String(blank.id)], priority.id),
    String(blank.id),
    "a text priority was not read as a number, so the triaged row was moved",
  );
});

// ── found by the ninth sweep, which was the FIRST to cover this file ─────────
/**
 * ⚠⚠ **EVERY SURVIVOR BELOW LIVES PAST THE NINTH MUTANT OF THIS FILE, AND THAT
 * IS NOT A COINCIDENCE.** `tools/mutation-sweep.mjs` capped its run by taking a
 * PREFIX while calling it an even sample, so the eighth sweep ran 9 of this
 * file's 26 mutants and reported only "running 60". The other seventeen hid
 * eight facts — the window boundary, the pass limit, where a row lands, what
 * delay it reports, and what "within float" means at the float exactly.
 *
 * ⚠ `clashingSheet()` is two FIVE-day rows, and a five-day conflict run ends on
 * a Friday — so "the day after the run" and "two days after" are Saturday and
 * Sunday, and **both snap forward to the same Monday**. Several of these needed
 * a THREE-day fixture before the arithmetic could be seen at all.
 */

/** Rows with chosen durations, optional assignment, optional FS predecessor. */
function programme(specs: { dur: string; assigned?: boolean; after?: number }[]) {
  const base = createScheduleSheet("Programme");
  const nameCol = base.columns[0].id;
  const durCol = base.columns.find((c) => c.system === "duration")!.id;
  const predCol = base.columns.find((c) => c.system === "predecessors")!.id;
  const rows: ReturnType<typeof appendRow>[] = [];
  const assignments: AssignmentsByRow = {};
  specs.forEach((s, i) => {
    const r = appendRow(rows, { [nameCol]: `Row ${i}`, [durCol]: s.dur });
    rows.push(r);
    if (s.assigned) assignments[String(r.id)] = [assign()];
  });
  specs.forEach((s, i) => {
    if (s.after !== undefined) rows[i].cells[predCol] = [`${rows[s.after].id}:FS:0`];
  });
  return { sheet: { ...base, rows, resourcingEnabled: true } as Sheet, assignments, rows };
}

test("⚠⚠ the date window is INCLUSIVE at both ends — a one-day window still levels", () => {
  // Kills both `>= from` -> `> from` and `<= to` -> `< to`. The existing window
  // test puts the window in 2030, four years from the clash, so it proves only
  // that a window far away excludes everything — it cannot see either boundary.
  const { sheet, assignments } = programme([{ dur: "5d", assigned: true }, { dur: "5d", assigned: true }]);
  assertClashes(sheet, assignments);
  const p = proposeLevelling(sheet, assignments, [mason], {
    withinFloatOnly: false,
    window: { from: "2026-01-05", to: "2026-01-05" },
  });
  assert.equal(p.moves.length, 1, "the conflict falls ON both ends of the window");
  assert.equal(p.moves[0].delayDays, 1, "only the day inside the window is resolved");
});

test("⚠⚠ maxPasses is a limit, not a suggestion — one pass proposes one move", () => {
  // Kills `pass < maxPasses` -> `<=`, which runs one pass more than asked for.
  // Three rows on one person need three passes to settle; capped at one, the
  // proposal must carry exactly one move and SAY what it could not fix.
  const { sheet, assignments } = programme([
    { dur: "5d", assigned: true },
    { dur: "5d", assigned: true },
    { dur: "5d", assigned: true },
  ]);
  assertClashes(sheet, assignments);
  const p = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false, maxPasses: 1 });
  assert.equal(p.moves.length, 1, "one pass, one move");
  assert.ok(p.unresolved.length > 0, "and the rest is named rather than dropped — invariant 8");
});

test("⚠⚠ a row lands the day after the conflict RUN, and says the delay it took", () => {
  /**
   * Kills `fromDayIndex(runEnd + 1)` -> `+ 2` (the row lands a day late) and
   * `delayDays = runEnd + 1 - startDay` -> `+ 2` (the number beside the dates
   * disagrees with them). ⚠⚠ **These are the SAME expression in two places** —
   * `pdf.ts`'s bold threshold all over again — and a fixture that pins only one
   * of them reads exactly like a fixture that pins both.
   *
   * ⚠ THREE-day rows deliberately: the run ends Wednesday, so the day after is
   * a working Thursday and the day after that a working Friday. At five days
   * the run ends Friday and both readings snap to the same Monday.
   */
  const { sheet, assignments } = programme([{ dur: "3d", assigned: true }, { dur: "3d", assigned: true }]);
  const over = assertClashes(sheet, assignments);
  assert.deepEqual(
    over.map((c) => c.date),
    ["2026-01-05", "2026-01-06", "2026-01-07"],
    "the run is Monday to Wednesday",
  );
  const p = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false });
  assert.equal(p.moves.length, 1);
  assert.equal(p.moves[0].after.start, "2026-01-08", "the Thursday, not the Friday");
  assert.equal(p.moves[0].delayDays, 3, "and the delay agrees with the dates");
});

test("⚠⚠ a move that EXACTLY consumes the float is within float — ≤, not <", () => {
  // Kills `delayDays <= task.totalFloat` -> `<`. Under the mutant a row with
  // exactly enough float to absorb the move is judged to exceed it, so the
  // DEFAULT "level within float only" refuses the one move it exists to make
  // and reports a programme it could have levelled for free as unlevellable.
  const { sheet, assignments } = programme([
    { dur: "5d", assigned: true },
    { dur: "5d", assigned: true },
    { dur: "5d", after: 0 },
  ]);
  assertClashes(sheet, assignments);
  // Row 1 carries exactly five days of float and the move costs exactly five.
  const p = proposeLevelling(sheet, assignments, [mason], {});
  assert.equal(p.moves.length, 1, "within float only refused a move that fits exactly");
  assert.equal(p.moves[0].delayDays, 5);
  assert.equal(p.moves[0].withinFloat, true);
  assert.equal(p.projectFinish.deltaDays, 0, "and it cost the project nothing");
});

test("⚠⚠ `unresolved` is filtered by the window AND the resource, never either", () => {
  // Kills `considered(c.resourceId) && inWindow(c.date)` -> `||` on the
  // unresolved list. A clash on a resource the caller EXCLUDED is not something
  // the proposal failed to fix, and neither is one outside the window it was
  // given — reporting them reads as "we could not level your programme" to a
  // caller who scoped the request themselves.
  const { sheet, assignments } = programme([{ dur: "5d", assigned: true }, { dur: "5d", assigned: true }]);
  assertClashes(sheet, assignments);

  const excluded = proposeLevelling(sheet, assignments, [mason], {
    withinFloatOnly: false,
    resourceIds: ["res_somebody_else"],
  });
  assert.deepEqual(excluded.moves, []);
  assert.deepEqual(excluded.unresolved, [], "a clash on an excluded resource is not unresolved work");

  const outside = proposeLevelling(sheet, assignments, [mason], {
    withinFloatOnly: false,
    window: { from: "2030-01-01", to: "2030-12-31" },
  });
  assert.deepEqual(outside.moves, []);
  assert.deepEqual(outside.unresolved, [], "nor is a clash outside the window it was given");
});

/**
 * ⚠⚠ **ONE SURVIVOR HERE IS LEFT UNKILLED ON PURPOSE, AND THIS IS THE ARGUMENT.**
 *
 * **`levelling.ts:291` — `if (delayDays <= 0) break;` → `if (delayDays < 0)`.**
 * **UNREACHABLE rather than equivalent.** The two readings part only at
 * `delayDays === 0`, and zero cannot arrive:
 *
 * - `delayDays` is `runEnd + 1 - task.startDay`.
 * - `runEnd` is seeded from `conflict.date` and only ever moves FORWARD
 *   (the run walk only assigns `runEnd = next` for a `next` past it — it hops
 *   non-working days since 2026-10-03), so `runEnd >= conflict.date`.
 * - `rowId` is drawn from `conflict.rowIds`, which `dailyLoad` populates with
 *   the rows actually ALLOCATED on that day — so the row spans `conflict.date`
 *   and `conflict.date >= task.startDay`.
 * - Therefore `delayDays >= 1` on every pass, including later ones, where
 *   `task` is read from the re-scheduled candidate and the same argument holds.
 *
 * ⛔ **Unreachable is not equivalent**, and this guard would start mattering the
 * moment a conflict could be raised for a day a row does not occupy — which is
 * exactly what a resource-calendar or a part-day allocation would introduce.
 * It is defensive, and it should stay.
 */

/**
 * ⚠⚠ **A clash that runs ACROSS A WEEKEND is one conflict, resolved by one move.** Since levelling
 * reads load through `scheduleLoad` (working days only — the reading the load chart and the
 * Resources panel share), two eight-day rows sharing a person are over on Mon 5 – Fri 9 and again
 * on Mon 12 – Wed 14, with a weekend between that carries nothing. The run walk HOPS that weekend;
 * without the hop the first pass stops at Friday, the moved row lands on a Monday that still
 * clashes, and a second pass has to move again — one clash, resolved twice.
 */
test("⚠⚠ a clash across a weekend is one run: one row gives, once, to the day after the other finishes", () => {
  const base = createScheduleSheet("Programme");
  const nameCol = base.columns[0].id;
  const durCol = base.columns.find((c) => c.system === "duration")!.id;
  const rows: ReturnType<typeof appendRow>[] = [];
  const a = appendRow(rows, { [nameCol]: "Blockwork", [durCol]: "8d" });
  rows.push(a);
  const b = appendRow(rows, { [nameCol]: "Render", [durCol]: "8d" });
  rows.push(b);
  const sheet: Sheet = { ...base, rows, resourcingEnabled: true };
  const assignments: AssignmentsByRow = { [String(a.id)]: [assign()], [String(b.id)]: [assign()] };

  const before = scheduleSheet(sheet)!;
  const ta = before.tasks.get(String(a.id))!;
  assert.deepEqual([ta.start, ta.finish], ["2026-01-05", "2026-01-14"], "fixture: eight working days across a weekend");
  const over = overAllocations(scheduleLoad(before, assignments, [mason])).map((o) => o.date);
  assert.ok(
    over.includes("2026-01-09") && over.includes("2026-01-12") && !over.includes("2026-01-10"),
    "fixture: over on both sides of a weekend that carries nothing",
  );

  const p = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false });
  assert.equal(p.moves.length, 1, "one clash, one move");
  assert.equal(p.moves[0].after.start, "2026-01-15", "the row that gives starts the working day after the other finishes");
  assert.deepEqual(p.unresolved, []);
});

/**
 * ⚠⚠ **A 31-day shutdown is still ONE run.** Written against the old fixed bound
 * (`next - runEnd <= 31`, killing `< 31`); the bound is now the schedule's own count of
 * non-working days, and this fixture still kills `<= nonWorking.size` → `<`: the rows span
 * exactly the shutdown, so the whole non-working set is the 31 days after the run, and `<`
 * stops on the last of them. The longer shutdowns are the parametrised test below.
 *
 * The fixture is a project-calendar shutdown: every weekday Tue 6 Jan – Thu 5 Feb 2026 is an
 * exception, which with the weekends is 31 non-working days in a row, and two 2-day rows
 * sharing a person run Mon 5 Jan and Fri 6 Feb — over on both sides of it.
 *
 * Under the mutant the first pass ends the run at Mon 5 Jan and constrains a row to Tue 6 Jan;
 * the engine snaps it to Fri 6 Feb, where it still clashes, and a second pass has to move again
 * — not the one 33-day move asserted here.
 * ⚠ Only a shutdown reaches this: a weekend is 2 days, and `workingDayReaderFor` knows only the
 * non-working days inside task spans, so the rows must SPAN the shutdown.
 */
test("⚠⚠ a clash across a 31-day shutdown is still one run: one row gives, once, past the far side", () => {
  const shutdown: { date: string; working: boolean; note: string }[] = [];
  for (let d = Date.UTC(2026, 0, 6); d <= Date.UTC(2026, 1, 5); d += 86_400_000) {
    const day = new Date(d);
    if (day.getUTCDay() === 0 || day.getUTCDay() === 6) continue;
    shutdown.push({ date: day.toISOString().slice(0, 10), working: false, note: "winter shutdown" });
  }
  const base = createScheduleSheet("Programme");
  const nameCol = base.columns[0].id;
  const durCol = base.columns.find((c) => c.system === "duration")!.id;
  const rows: ReturnType<typeof appendRow>[] = [];
  const a = appendRow(rows, { [nameCol]: "Groundworks", [durCol]: "2d" });
  rows.push(a);
  const b = appendRow(rows, { [nameCol]: "Drainage", [durCol]: "2d" });
  rows.push(b);
  const sheet: Sheet = {
    ...base,
    rows,
    resourcingEnabled: true,
    schedule: {
      ...base.schedule,
      projectCalendar: {
        id: "cal_shutdown",
        name: "5-day with a winter shutdown",
        workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
        exceptions: shutdown,
      },
    },
  };
  const assignments: AssignmentsByRow = { [String(a.id)]: [assign()], [String(b.id)]: [assign()] };

  const before = scheduleSheet(sheet)!;
  const ta = before.tasks.get(String(a.id))!;
  assert.deepEqual([ta.start, ta.finish], ["2026-01-05", "2026-02-06"], "fixture: one day each side of the shutdown");
  assert.deepEqual(
    overAllocations(scheduleLoad(before, assignments, [mason])).map((o) => o.date),
    ["2026-01-05", "2026-02-06"],
    "fixture: over on both sides of a shutdown that carries nothing",
  );

  const p = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false });
  assert.equal(p.moves.length, 1, "one clash, one move");
  assert.equal(p.moves[0].delayDays, 33, "past the far side of the shutdown in one step");
  assert.equal(p.moves[0].after.start, "2026-02-09", "the working day after the other row finishes");
  assert.deepEqual(p.unresolved, []);
});

/**
 * A two-row clash either side of a shutdown of exactly `days` consecutive non-working days.
 *
 * ⚠ On a SEVEN-day calendar, so the shutdown is the only non-working stretch and its length
 * is exactly `days` — on a five-day week a shutdown ending on a Friday would run on through
 * the weekend and the fixture would not be the length its name says. Every day Tue 6 Jan 2026
 * onwards for `days` days is an exception; two 2-day rows sharing a person run Mon 5 Jan and
 * the day after the shutdown, so they are over on both sides of it and on nothing between.
 * ⚠ `days: null` is a calendar with no working day at all.
 * ⚠ `shutdownTermination.test.ts` builds the same fixture inside its child.
 */
function shutdownSheet(days: number | null): { sheet: Sheet; assignments: AssignmentsByRow; ids: string[] } {
  const shutdown: { date: string; working: boolean; note: string }[] = [];
  for (let i = 0; i < (days ?? 0); i++) {
    shutdown.push({ date: fromDayIndex(toDayIndex("2026-01-06") + i), working: false, note: "shutdown" });
  }
  const base = createScheduleSheet("Programme");
  const nameCol = base.columns[0].id;
  const durCol = base.columns.find((c) => c.system === "duration")!.id;
  const rows: ReturnType<typeof appendRow>[] = [];
  const a = appendRow(rows, { [nameCol]: "Groundworks", [durCol]: "2d" });
  rows.push(a);
  const b = appendRow(rows, { [nameCol]: "Drainage", [durCol]: "2d" });
  rows.push(b);
  const sheet: Sheet = {
    ...base,
    rows,
    resourcingEnabled: true,
    schedule: {
      ...base.schedule,
      projectStart: "2026-01-05",
      projectCalendar: {
        id: "cal_shutdown",
        name: days === null ? "Never works" : "Seven-day with a shutdown",
        workdays:
          days === null ? [] : ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
        exceptions: shutdown,
      },
    },
  };
  return {
    sheet,
    assignments: { [String(a.id)]: [assign()], [String(b.id)]: [assign()] },
    ids: [String(a.id), String(b.id)],
  };
}

/**
 * ⚠⚠ **A SHUTDOWN OF ANY LENGTH IS ONE RUN — the hop sees past it in one step.**
 *
 * The hop over non-working days was bounded at 31 days. A 32-day shutdown stopped the walk
 * inside it: the row was constrained to a shut day, the engine snapped it to the far side
 * where it still clashed, and the proposal came back as TWO moves, one conflict unresolved and
 * the project finish four weeks later than it needed to be. The bound is now the schedule's
 * own count of non-working days, so it can never fall inside a shutdown.
 *
 * 31 is the old bound's last good length and 32 its first bad one; 60 and 120 are shutdowns a
 * real programme has (a winter close, a season off). Each asserts ONE move of `days + 2` —
 * past the conflict day, the whole shutdown and the far-side day — nothing unresolved, and the
 * finish moving by the two days the moved row takes.
 */
for (const days of [31, 32, 60, 120]) {
  test(`⚠⚠ a clash across a ${days}-day shutdown: one move, past the far side, nothing unresolved`, () => {
    const { sheet, assignments, ids } = shutdownSheet(days);
    const farSide = fromDayIndex(toDayIndex("2026-01-06") + days);

    const before = scheduleSheet(sheet)!;
    for (const id of ids) {
      const t = before.tasks.get(id)!;
      assert.deepEqual([t.start, t.finish], ["2026-01-05", farSide], "fixture: one day each side of the shutdown");
    }
    assert.deepEqual(
      overAllocations(scheduleLoad(before, assignments, [mason])).map((o) => o.date),
      ["2026-01-05", farSide],
      "fixture: over on both sides of a shutdown that carries nothing",
    );

    const p = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false });
    assert.equal(p.blocked, undefined);
    assert.equal(p.moves.length, 1, "one clash, one move");
    assert.equal(p.moves[0].delayDays, days + 2, "past the far side of the shutdown in one step");
    assert.equal(p.moves[0].after.start, fromDayIndex(toDayIndex(farSide) + 1), "the day after the other row finishes");
    assert.deepEqual(p.unresolved, [], "nothing left over-allocated");
    assert.equal(p.projectFinish.deltaDays, 2, "the finish moves by the moved row's two days, no more");
  });
}

/**
 * ⚠⚠ **A calendar with NO working day is REFUSED, by name — not "nothing to level".**
 * The engine cannot place a single row on it, and `scheduleSheet` hands back a result with no
 * tasks and the reason in its warnings. Read as a schedule, that has no load and no conflicts,
 * so levelling returned no moves, nothing unresolved and no `blocked`: a level programme, about
 * a programme with no dates. `shutdownTermination.test.ts` runs it in a child to prove it
 * also RETURNS.
 */
test("⚠⚠ a calendar with no working day at all is refused with the reason, not reported level", () => {
  const { sheet, assignments } = shutdownSheet(null);
  const before = scheduleSheet(sheet)!;
  assert.equal(before.tasks.size, 0, "fixture: the engine cannot schedule it");
  assert.match(before.warnings.join(" "), /No working day/, "fixture: and says why");

  const p = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false });
  assert.match(p.blocked ?? "", /could not be computed/, "refused, not level");
  assert.match(p.blocked ?? "", /No working day at or after 2026-01-05/, "with the engine's own reason");
  assert.deepEqual(p.moves, []);
  assert.deepEqual(p.unresolved, []);
});

test("schedule(input, reuse) matches uncached schedule(input) across constraint shifts", () => {
  const { sheet, ids } = clashingSheet();
  const input1 = sheetToScheduleInput(sheet, scheduleCalendarsFor(sheet));
  const reuse: ScheduleReuseCache = {};

  const uncached1 = schedule(input1);
  const cached1 = schedule(input1, reuse);
  assert.ok(reuse.graph !== undefined);
  assert.ok(reuse.calendars !== undefined);
  assert.equal(cached1.projectFinish, uncached1.projectFinish);
  assert.deepEqual(cached1.warnings, uncached1.warnings);
  for (const id of ids) {
    assert.deepEqual(cached1.tasks.get(id), uncached1.tasks.get(id));
  }

  const shiftedInput = {
    ...input1,
    tasks: input1.tasks.map((t, i) =>
      i === 1
        ? { ...t, constraint: "startNoEarlierThan" as const, constraintDate: fromDayIndex(toDayIndex("2026-01-05") + 7) }
        : t,
    ),
  };
  const uncached2 = schedule(shiftedInput);
  const cached2 = schedule(shiftedInput, reuse);
  assert.equal(cached2.projectFinish, uncached2.projectFinish);
  assert.deepEqual(cached2.warnings, uncached2.warnings);
  for (const id of ids) {
    assert.deepEqual(cached2.tasks.get(id), uncached2.tasks.get(id));
  }
});

test("proposeLevelling resolves 8 concurrent clashes on a single resource cleanly", () => {
  const base = createScheduleSheet("Larger clash");
  const nameCol = base.columns[0].id;
  const durCol = base.columns.find((c) => c.system === "duration")!.id;
  const rows: ReturnType<typeof appendRow>[] = [];
  const assignments: AssignmentsByRow = {};
  for (let i = 0; i < 8; i++) {
    const r = appendRow(rows, { [nameCol]: `Batch task ${i + 1}`, [durCol]: "3d" });
    rows.push(r);
    assignments[String(r.id)] = [assign()];
  }
  const sheet: Sheet = { ...base, rows, resourcingEnabled: true };
  assertClashes(sheet, assignments);

  const proposal = proposeLevelling(sheet, assignments, [mason], { withinFloatOnly: false, maxPasses: 40 });
  assert.equal(proposal.blocked, undefined);
  assert.equal(proposal.unresolved.length, 0);
  assert.equal(proposal.moves.length, 7);

  const applied = applyLevelling(sheet, proposal.moves, proposal.moves.map((m) => m.rowId));
  const after = scheduleSheet(applied)!;
  const remaining = overAllocations(dailyLoad(after, assignments, [mason], {}));
  assert.equal(remaining.length, 0);
});
