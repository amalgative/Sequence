/**
 * Shared scenarios and their conversations, on a large programme, do each piece of work once
 * (0.6.6 performance pass) — and give the same answer.
 *
 *   1. A shared scenario is encoded again on every change to it. Each encoding serialised, measured
 *      and hashed every row of a programme-sized copy, for an edit to one task. Now a row is
 *      serialised once for its life (rows are never changed in place) and a part whose rows are all
 *      the ones it had is not hashed again. The parts, revs and header are exactly a fresh encoding's.
 *   2. The grid's comment counts — every drawn row, twice with the Comment count column, every
 *      render — each walked the whole comment list. Now the list is tallied once.
 *
 * ⚠ Work is COUNTED (`encodeWork`, reads through a Proxy), never timed. Each guard was proved red by
 * breaking the source (`tools/mutation-control.mjs`; the cases are in the handback).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule065 } from "../../test/perf/schedule065";
import { encodeSharedScenario, encodeWork, scenarioThreadId } from "./scenarioShare";
import { commentCount, type Comment } from "./comment";
import type { Scenario } from "./scenario";

const F = schedule065({ rows: 1200, series: 1, scenarios: 1 });
const META = { sharedBy: "me@example.com", sharedByName: "Me", sharedAt: 1 };
const DUR = F.col.duration!;

/** A deep copy: the same content in objects the encoder has never seen. */
const fresh = (s: Scenario): Scenario => JSON.parse(JSON.stringify(s)) as Scenario;

test("⚠⚠ an edit to one task of a shared scenario serialises that task alone, and hashes only its part", () => {
  const scenario = { ...F.sheet.scenarios[0]!, rows: [...F.sheet.scenarios[0]!.rows] };
  const first = encodeSharedScenario(scenario, META);
  assert.ok(first.ok && first.parts.length >= 4, "the fixture travels in several parts");

  const at = Math.floor(scenario.rows.length / 2);
  const edited: Scenario = {
    ...scenario,
    rows: scenario.rows.map((r, i) => (i === at ? { ...r, cells: { ...r.cells, [DUR]: "13d" } } : r)),
  };
  const was = { ...encodeWork };
  const again = encodeSharedScenario(edited, META);
  assert.equal(encodeWork.rowsSerialised - was.rowsSerialised, 1, "an edit to one task serialised other tasks again");
  assert.equal(encodeWork.partsHashed - was.partsHashed, 1, "an edit to one task hashed parts it did not change");

  // ⚠ The SAME encoding as one made from scratch — every part, rev and the header.
  const scratch = encodeSharedScenario(fresh(edited), META);
  assert.deepEqual(again, scratch);
  // …and the edit is in it: exactly one part's rev moved.
  assert.ok(first.ok && again.ok);
  const moved = again.parts.filter((p, i) => p.rev !== first.parts[i]?.rev);
  assert.equal(moved.length, 1, "the edited part's rev did not change, or others did");
});

test("⚠⚠ a part is reused only when every one of its rows is the very row it had — not just its first", () => {
  const scenario = fresh(F.sheet.scenarios[0]!);
  const first = encodeSharedScenario(scenario, META);
  assert.ok(first.ok);
  // Edit the LAST row of the first part: the part starts with the same row object as before.
  const lastOfFirst = first.parts[0]!.rows.length - 1;
  const edited: Scenario = {
    ...scenario,
    rows: scenario.rows.map((r, i) => (i === lastOfFirst ? { ...r, cells: { ...r.cells, [DUR]: "21d" } } : r)),
  };
  const again = encodeSharedScenario(edited, META);
  assert.ok(again.ok);
  assert.notEqual(again.parts[0]!.rev, first.parts[0]!.rev, "a part with a changed row kept its old rev — a colleague would never see the edit");
  assert.deepEqual(again, encodeSharedScenario(fresh(edited), META));
});

test("⚠⚠ the grid's comment counts read the comment list once, however many rows ask", () => {
  const scenarioId = F.sheet.scenarios[0]!.id;
  const rows = F.leafIds.slice(0, 119);
  const list: Comment[] = Array.from({ length: 2000 }, (_, i) => ({
    id: `cmt_r${i}` as Comment["id"],
    rowId: i % 3 === 0 ? scenarioThreadId(scenarioId, rows[i % rows.length]!) : rows[i % rows.length]!,
    parentId: null,
    author: "kim@example.com",
    at: i,
    body: "x",
    editedAt: null,
    resolvedAt: null,
    resolvedBy: null,
    deletedAt: i % 11 === 0 ? i + 1 : null,
    reactions: {},
  }));
  let reads = 0;
  const comments = new Proxy(list, {
    get(t, k, r) {
      if (typeof k === "string" && /^\d+$/.test(k)) reads++;
      return Reflect.get(t, k, r);
    },
  });
  const counts = rows.map((id) => [commentCount(comments, id), commentCount(comments, scenarioThreadId(scenarioId, id))]);
  assert.ok(reads <= list.length, `${rows.length * 2} counts read ${reads} comments — the list was walked for each`);
  // The same counts as walking it: tombstones left out, each thread its own.
  const walk = (rowId: string) => list.filter((c) => c.rowId === rowId && c.deletedAt === null).length;
  assert.deepEqual(counts, rows.map((id) => [walk(id), walk(scenarioThreadId(scenarioId, id))]));
  assert.ok(counts.some(([live, scn]) => live! > 0 && scn! > 0), "the fixture has comments on both threads");
  assert.equal(commentCount(comments, null), 0);
  // A new list (the store makes one on every change) is counted afresh.
  const more = [...list, { ...list[1]!, id: "cmt_extra" as Comment["id"] }];
  assert.equal(commentCount(more, list[1]!.rowId), walk(list[1]!.rowId!) + 1, "a new list was answered from the old one's tally");
});
