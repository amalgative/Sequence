/**
 * §5.6's fragnets.
 *
 * ⚠ The load-bearing assertions are that a fragnet is a TEMPLATE — insertable
 * twice, with fresh row ids each time — and that a link naming a row the fragnet
 * does not contain is DROPPED and reported rather than quietly retargeted. A
 * delay event whose network is silently wrong produces an impact figure that is
 * wrong in the direction nobody checks.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { FragnetSchema, insertFragnet, type Fragnet } from "./fragnet";
import { createScheduleSheet } from "./factory";
import { newId } from "./ids";

const columns = createScheduleSheet("Programme").columns;
const nameCol = columns[0].id;
const durCol = columns.find((c) => c.system === "duration")!.id;
const predCol = columns.find((c) => c.system === "predecessors")!.id;

/** Late steel: a two-row chain — wait, then re-erect. */
const steel: Fragnet = FragnetSchema.parse({
  id: newId("fragnet"),
  name: "Late steel delivery",
  rows: [
    { localId: "wait", name: "Await steel", duration: "10d" },
    { localId: "erect", name: "Re-erect", duration: "3d", after: ["wait"] },
  ],
});

let seq = 0;
const mint = () => `row_frag${String(seq++).padStart(14, "0")}`;
const order = (i: number) => `f${i}`;

// ── insertion ────────────────────────────────────────────────────────────────

test("a fragnet becomes real rows hung off the insertion point", () => {
  seq = 0;
  const { rows, droppedLinks } = insertFragnet(steel, "row_erect_steel", [], columns, mint, order);
  assert.equal(rows.length, 2);
  assert.deepEqual(droppedLinks, []);

  // ⚠ The row with no `after` attaches to the insertion point — that is what
  // makes a fragnet hang off the programme rather than float beside it.
  assert.deepEqual(rows[0].cells[predCol], ["row_erect_steel:FS:0"]);
  assert.equal(rows[0].cells[nameCol], "Await steel");
  assert.equal(rows[0].cells[durCol], "10d");

  // ⚠ The second follows the FIRST, not the insertion point: the fragnet's own
  // logic survives the translation.
  assert.deepEqual(rows[1].cells[predCol], [`${rows[0].id}:FS:0`]);
});

test("⚠⚠ a fragnet is a TEMPLATE — inserted twice, it mints fresh rows both times", () => {
  // §8.6 has a change record "carry a fragnet … inserted on approval", so it
  // exists before and independently of any insertion. Storing real row ids on it
  // would make it insertable exactly once.
  seq = 0;
  const first = insertFragnet(steel, "row_a", [], columns, mint, order);
  const second = insertFragnet(steel, "row_b", [], columns, mint, order);

  const firstIds = first.rows.map((r) => String(r.id));
  const secondIds = second.rows.map((r) => String(r.id));
  assert.equal(new Set([...firstIds, ...secondIds]).size, 4, "an insertion reused row ids");

  // ⚠ And each hangs off its own attachment point.
  assert.deepEqual(first.rows[0].cells[predCol], ["row_a:FS:0"]);
  assert.deepEqual(second.rows[0].cells[predCol], ["row_b:FS:0"]);
  // ⚠ The fragnet itself is untouched — it is still a template afterwards.
  assert.deepEqual(steel.rows.map((r) => r.localId), ["wait", "erect"]);
});

test("⚠⚠ a link to a row the fragnet does not contain is DROPPED and REPORTED", () => {
  // Retargeting it at the insertion point would quietly change the author's
  // logic, and a delay event with the wrong network produces a wrong impact.
  seq = 0;
  const broken: Fragnet = FragnetSchema.parse({
    id: newId("fragnet"),
    name: "Broken",
    rows: [
      { localId: "a", name: "A", duration: "2d" },
      { localId: "b", name: "B", duration: "2d", after: ["a", "ghost"] },
    ],
  });
  const { rows, droppedLinks } = insertFragnet(broken, "row_x", [], columns, mint, order);
  assert.deepEqual(droppedLinks, ["b → ghost"]);
  // ⚠ The good link survives; only the unknown one goes.
  assert.deepEqual(rows[1].cells[predCol], [`${rows[0].id}:FS:0`]);
});

test("⚠ a row whose links ALL dropped attaches to the insertion point, not to nothing", () => {
  // Floating free is worse than the wrong parent: it would delay nothing, and
  // the impact would read as zero — a confident, wrong answer.
  seq = 0;
  const orphan: Fragnet = FragnetSchema.parse({
    id: newId("fragnet"),
    name: "Orphan",
    rows: [{ localId: "a", name: "A", duration: "2d", after: ["nobody"] }],
  });
  const { rows, droppedLinks } = insertFragnet(orphan, "row_x", [], columns, mint, order);
  assert.deepEqual(rows[0].cells[predCol], ["row_x:FS:0"]);
  assert.deepEqual(droppedLinks, ["a → nobody"]);
});

test("an empty fragnet inserts nothing and reports nothing wrong", () => {
  const empty = FragnetSchema.parse({ id: newId("fragnet"), name: "Empty" });
  const { rows, droppedLinks } = insertFragnet(empty, "row_x", [], columns, mint, order);
  assert.deepEqual(rows, []);
  assert.deepEqual(droppedLinks, []);
});

test("⚠ a fragnet row defaults to a real duration, not zero", () => {
  // A zero-duration row is a milestone (§4.2) and delays nothing. A delay event
  // whose rows are all milestones is an impact record reading "no effect".
  const f = FragnetSchema.parse({
    id: newId("fragnet"),
    name: "Defaulted",
    rows: [{ localId: "a", name: "A" }],
  });
  assert.equal(f.rows[0].duration, "1d");
});

// ── the splice, found by driving ─────────────────────────────────────────────

test("⚠⚠ the fragnet is SPLICED into the logic, not hung beside it", () => {
  /**
   * ⚠ **Found by driving, and this module's own comment predicted it.** The
   * first version only made the fragnet's head a successor of the insertion
   * point. Nothing depended on the fragnet, so it dangled and **a thirteen-day
   * delay event reported an impact of 0d** — the "delays nothing, reads as a
   * confident zero" failure, arriving for the whole fragnet rather than one row.
   */
  seq = 0;
  const follower = {
    id: "row_follower",
    parentId: null,
    order: "z",
    cells: { [nameCol]: "Blinding", [predCol]: ["row_erect_steel:FS:0"] },
  } as never;

  const { rows, inserted, rewiredRowIds } = insertFragnet(
    steel,
    "row_erect_steel",
    [follower],
    columns,
    mint,
    order,
  );

  assert.deepEqual(rewiredRowIds, ["row_follower"], "the successor was not re-pointed");
  const spliced = rows.find((r) => String(r.id) === "row_follower")!;
  // ⚠ It now waits on the fragnet's TAIL — "Re-erect" — not on the insertion
  // point. That is what makes the delay propagate.
  assert.deepEqual(spliced.cells[predCol], [`${inserted[1]}:FS:0`]);
  assert.equal(
    (spliced.cells[predCol] as string[]).some((l) => l.startsWith("row_erect_steel:")),
    false,
    "the old link to the insertion point survived, so the delay is bypassed",
  );
});

test("⚠ a link of ANY type or lag is re-pointed, not just plain FS", () => {
  seq = 0;
  const follower = {
    id: "row_ss",
    parentId: null,
    order: "z",
    cells: { [predCol]: ["row_erect_steel:SS:3"] },
  } as never;
  const { rewiredRowIds } = insertFragnet(steel, "row_erect_steel", [follower], columns, mint, order);
  assert.deepEqual(rewiredRowIds, ["row_ss"]);
});

test("⚠ rows that did NOT follow the insertion point are left alone", () => {
  seq = 0;
  const unrelated = {
    id: "row_other",
    parentId: null,
    order: "z",
    cells: { [predCol]: ["row_somewhere_else:FS:0"] },
  } as never;
  const { rows, rewiredRowIds } = insertFragnet(steel, "row_erect_steel", [unrelated], columns, mint, order);
  assert.deepEqual(rewiredRowIds, []);
  assert.deepEqual(
    rows.find((r) => String(r.id) === "row_other")!.cells[predCol],
    ["row_somewhere_else:FS:0"],
  );
});

test("⚠ a fragnet that FORKS has two tails, and both must finish first", () => {
  // Otherwise one branch of the delay is bypassed and the impact under-reports.
  seq = 0;
  const forked = FragnetSchema.parse({
    id: newId("fragnet"),
    name: "Two branches",
    rows: [
      { localId: "a", name: "A", duration: "5d" },
      { localId: "b", name: "B", duration: "9d" },
    ],
  });
  const follower = {
    id: "row_after",
    parentId: null,
    order: "z",
    cells: { [predCol]: ["row_x:FS:0"] },
  } as never;
  const { rows, inserted } = insertFragnet(forked, "row_x", [follower], columns, mint, order);
  const preds = rows.find((r) => String(r.id) === "row_after")!.cells[predCol] as string[];
  assert.equal(preds.length, 2, "only one of two tails was linked");
  assert.deepEqual(preds.sort(), inserted.map((id) => `${id}:FS:0`).sort());
});
