/**
 * §5.5's constraint flags — "a look-ahead row shows any open linked record …
 * that would prevent it starting" — for the half that is SEQUENCE'S: what the
 * schedule itself knows would stop a row starting.
 *
 * ⚠ Every flag kind is asserted in BOTH directions — raised where it holds and
 * NOT raised where it does not — because a flag that fires on every row passes
 * any test that only looks for it, and a look-ahead whose every line carries a
 * warning is one nobody reads.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRow, createScheduleSheet } from "../model/factory";
import { scheduleSheet } from "./bridge";
import { lookahead, type LookaheadResource } from "./lookahead";
import { fromDayIndex, toDayIndex } from "../model/dates";
import type { Row, Sheet } from "../model";

const DATA_DATE = "2026-01-12";

function site(): Sheet {
  const sheet = createScheduleSheet("Flags fixture");
  const col = (system: string) =>
    system === "name" ? sheet.columns[0].id : sheet.columns.find((c) => c.system === system)!.id;
  const rows: Row[] = [];
  const ids = new Map<string, string>();
  const add = (name: string, duration: string, extra: Record<string, unknown> = {}) => {
    const cells: Record<string, unknown> = { [col("name")]: name, [col("duration")]: duration };
    for (const [k, v] of Object.entries(extra)) cells[col(k)] = v;
    const r = createRow(cells as never);
    rows.push(r);
    ids.set(name, r.id as string);
    return r;
  };
  const after = (name: string, type = "FS") => [`${ids.get(name)}:${type}:0`];

  add("Groundworks", "5d", { actualStart: "2026-01-05", actualFinish: "2026-01-09" }); // complete
  // ⚠ Started, AND carrying a future start constraint: a row under way has
  // already answered "would it be prevented from starting", so it flags nothing.
  add("Drainage", "10d", { actualStart: "2026-01-05", constraint: "startNoEarlierThan", constraintDate: "2026-02-02" });
  add("Slab", "3d", { predecessors: after("Groundworks") });
  add("Walls", "5d", { predecessors: after("Drainage") });
  add("Services", "2d", { predecessors: after("Drainage", "SS") });
  add("Hoist", "3d", { predecessors: after("Slab") });
  add("Scaffold", "2d", { predecessors: after("Hoist", "SS") });
  add("Roof", "3d", { predecessors: after("Walls", "FF") });
  add("Permit works", "2d", { constraint: "startNoEarlierThan", constraintDate: "2026-01-20" });
  add("Possession works", "2d", { constraint: "mustStartOn", constraintDate: "2026-01-21" });
  add("Old permit", "2d", { constraint: "startNoEarlierThan", constraintDate: DATA_DATE });
  add("Finish-bound", "2d", { constraint: "finishNoEarlierThan", constraintDate: "2026-01-30" });
  add("Handover", "0");
  return { ...sheet, rows, schedule: { ...sheet.schedule, dataDate: DATA_DATE } };
}

const sheet = site();
const result = scheduleSheet(sheet)!;
const idOf = (name: string) =>
  String(sheet.rows.find((r) => r.cells[sheet.columns[0].id] === name)!.id);
const la = (resourcesOf?: (rowId: string) => LookaheadResource[]) =>
  lookahead(sheet, result, { dataDate: DATA_DATE, weeks: 6, resourcesOf });
const flagsOf = (l: ReturnType<typeof la>, name: string) => {
  const row = l.rows.find((r) => r.name === name);
  assert.ok(row, `"${name}" is not in the look-ahead, so nothing about its flags can be asserted`);
  return row.flags.map((f) => f.text);
};

test("the fixture is what the assertions below assume", () => {
  assert.equal(result.cycles.length, 0);
  const status = (n: string) => result.tasks.get(idOf(n))!.status;
  assert.equal(status("Groundworks"), "complete");
  assert.equal(status("Drainage"), "inProgress");
  for (const n of ["Slab", "Walls", "Services", "Hoist", "Scaffold", "Roof", "Permit works", "Possession works", "Old permit", "Finish-bound", "Handover"]) {
    assert.equal(status(n), "notStarted", n);
  }
  assert.equal(result.tasks.get(idOf("Handover"))!.role, "milestone");
});

// ── unfinished predecessors ──────────────────────────────────────────────────

test("⚠⚠ an FS predecessor that has not FINISHED holds the start — and a finished one does not", () => {
  const l = la();
  assert.deepEqual(flagsOf(l, "Walls"), ["Waiting on Drainage to finish"], "Drainage is under way, not finished");
  assert.deepEqual(flagsOf(l, "Hoist"), ["Waiting on Slab to finish"], "Slab has not started");
  // ⚠ The control: Groundworks is complete, so Slab is clear to start.
  assert.deepEqual(flagsOf(l, "Slab"), [], "a COMPLETE predecessor was flagged as still holding the start");
});

test("⚠ an SS predecessor holds the start only until it has STARTED", () => {
  const l = la();
  assert.deepEqual(flagsOf(l, "Scaffold"), ["Waiting on Hoist to start"]);
  // Drainage has started, so Services — SS on it — is clear.
  assert.deepEqual(flagsOf(l, "Services"), [], "a STARTED SS predecessor was flagged");
});

test("⚠ an FF link binds the finish, never the start — no flag", () => {
  assert.deepEqual(flagsOf(la(), "Roof"), [], "an FF predecessor was flagged as stopping a start");
});

test("⚠⚠ a row already UNDER WAY carries no flags, whatever its logic and constraints say", () => {
  assert.deepEqual(flagsOf(la(), "Drainage"), []);
});

// ── start constraints ────────────────────────────────────────────────────────

test("⚠⚠ a start constraint dated after the data date is a flag, named by its kind", () => {
  const l = la();
  assert.deepEqual(flagsOf(l, "Permit works"), ["Cannot start before 2026-01-20 (Start No Earlier Than)"]);
  assert.deepEqual(flagsOf(l, "Possession works"), ["Cannot start before 2026-01-21 (Must Start On)"]);
});

test("⚠ …but not once its date has arrived, and never for a FINISH constraint", () => {
  const l = la();
  assert.deepEqual(flagsOf(l, "Old permit"), [], "a constraint dated ON the data date no longer holds anything");
  assert.deepEqual(flagsOf(l, "Finish-bound"), [], "a finish constraint was flagged as stopping a start");
});

// ── resources ────────────────────────────────────────────────────────────────

test("⚠⚠ no resource reader (resourcing off) raises NO resource flag at all", () => {
  const l = la();
  assert.equal(
    l.rows.filter((r) => r.flags.some((f) => f.kind === "unassigned" || f.kind === "leadTime")).length,
    0,
  );
});

test("⚠⚠ with a reader, an empty list is 'Nobody assigned' — except on a milestone", () => {
  const l = la(() => []);
  assert.ok(flagsOf(l, "Slab").includes("Nobody assigned"));
  assert.ok(!flagsOf(l, "Handover").includes("Nobody assigned"), "a milestone is an event; nobody is assigned to one");
  // ⚠ The control: an assigned row is not flagged.
  const assigned = la((id) => (id === idOf("Slab") ? [{ name: "Gang A", leadTimeDays: 0 }] : []));
  assert.ok(!flagsOf(assigned, "Slab").includes("Nobody assigned"), "an ASSIGNED row was flagged as unassigned");
});

test("⚠⚠ a lead time gives the order-by date — 'should have been' once it has passed", () => {
  const hoist = la().rows.find((r) => r.name === "Hoist")!;
  const start = toDayIndex(hoist.start);
  const dataDay = toDayIndex(DATA_DATE);
  // ⚠ Lead times chosen from the row's OWN start, so each lands on the side of
  // the data date its branch needs, whatever the scheduler decides.
  const passed = start - dataDay + 3;
  const ahead = start - dataDay - 2;
  assert.ok(ahead > 0, "the fixture's Hoist starts too soon to have an order date still ahead");
  const resources: LookaheadResource[] = [
    { name: "Crane", leadTimeDays: passed },
    { name: "Mast", leadTimeDays: ahead },
    { name: "Labour", leadTimeDays: 0 },
  ];
  const l = la((id) => (id === idOf("Hoist") ? resources : [{ name: "Gang", leadTimeDays: 0 }]));
  assert.deepEqual(
    flagsOf(l, "Hoist").filter((t) => !t.startsWith("Waiting")),
    [
      `Crane: ${passed}-day lead time, should have been ordered by ${fromDayIndex(dataDay - 3)}`,
      `Mast: ${ahead}-day lead time, order by ${fromDayIndex(dataDay + 2)}`,
    ],
    "a zero lead time must raise nothing, and each order date must sit on its own side of the data date",
  );
});

test("⚠ an order date that IS the data date is still 'order by' — today has not passed (sweep 2026-10-02)", () => {
  // ⚠ ON the boundary: the test above puts its two dates 3 days before and 2 days after the data
  // date, so `orderBy < dataDay` and `orderBy <= dataDay` read alike there.
  const hoist = la().rows.find((r) => r.name === "Hoist")!;
  const today = toDayIndex(hoist.start) - toDayIndex(DATA_DATE);
  assert.ok(today > 0, "the control: Hoist starts after the data date");
  const l = la((id) => (id === idOf("Hoist") ? [{ name: "Crane", leadTimeDays: today }] : [{ name: "Gang", leadTimeDays: 0 }]));
  assert.deepEqual(flagsOf(l, "Hoist").filter((t) => t.startsWith("Crane")), [`Crane: ${today}-day lead time, order by ${DATA_DATE}`]);
});
