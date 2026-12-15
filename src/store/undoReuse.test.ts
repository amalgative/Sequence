/**
 * Undo, Redo and leaving a scenario hand back the dates the engine already worked out (0.6.5
 * performance pass) — at the STORE, through `reusingScheduler`.
 *
 * Each ran the full engine again for an answer it had a moment before: ~70 ms on a 6,700-row
 * programme, ~140 ms on 11,700, for every Ctrl+Z. The claim is counted by IDENTITY — a second
 * engine run builds a new result object even when every date is equal — and every reused result is
 * checked against a fresh run, so "fast" cannot stand in for "right".
 *
 * And the one place a reused result could have shown something stale: costs. A rate changed in the
 * pool between an edit and its Undo must price the restored sheet at the NEW rate.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { schedule065 } from "../../test/perf/schedule065";
import { useSheetStore } from "./sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { scheduleSheet } from "../engine/bridge";
import { costOfFor } from "../engine/cost";
import type { ColumnId, RowId } from "../model";

const F = schedule065({ rows: 600, series: 2, scenarios: 1 });
const st = () => useSheetStore.getState();
const DUR = F.col.duration! as ColumnId;
// A leaf with no progress on it, so a new duration moves its finish.
const TARGET = [...F.leafIds].reverse().find((id) => !F.sheet.rows.find((r) => r.id === id)!.cells[F.col.actualStart!])! as RowId;

/** The store's dates against a fresh engine run over the sheet on screen — every task's dates. */
function assertFresh(what: string): void {
  const fresh = scheduleSheet(st().sheet)!;
  const derived = st().derived!;
  assert.equal(derived.tasks.size, fresh.tasks.size, `${what}: task count`);
  for (const [id, t] of fresh.tasks) assert.equal(`${derived.tasks.get(id)?.start} → ${derived.tasks.get(id)?.finish}`, `${t.start} → ${t.finish}`, `${what}: ${id}`);
}

test("⚠⚠ Undo and Redo give back the result the engine already worked out — the same object, not a second run", () => {
  st().replaceSheet(F.sheet);
  const before = st().derived!;
  st().setCell(TARGET, DUR, "25d");
  const edited = st().derived!;
  assert.notEqual(edited, before);
  const span = (r: typeof before) => `${r.tasks.get(TARGET)!.start} → ${r.tasks.get(TARGET)!.finish}`;
  assert.notEqual(span(edited), span(before), "the edit moved the row");
  st().undo();
  assert.equal(st().derived, before, "Undo ran the engine again for the dates it had before the edit");
  assertFresh("after Undo");
  st().redo();
  assert.equal(st().derived, edited, "Redo ran the engine again for the dates it had after the edit");
  assertFresh("after Redo");
  // Two steps back is still within what the store remembers.
  st().setCell(TARGET, DUR, "26d");
  st().undo();
  st().undo();
  assert.equal(st().derived, before, "two Undos ran the engine again");
  assertFresh("after two Undos");
});

test("⚠⚠ a rate changed between an edit and its Undo prices the restored sheet at the NEW rate", () => {
  useResourcePoolStore.setState({ pool: F.pool });
  st().replaceSheet(F.sheet);
  const assigned = Object.keys(F.sheet.assignments).find((id) => (costOfFor(st().sheet, st().derived, F.pool)(id) ?? 0) > 0)! as RowId;
  assert.ok(assigned, "the fixture prices an assigned row");
  // Priced at the OLD rates while it is on screen — what a remembered result would carry.
  const oldCost = costOfFor(st().sheet, st().derived, F.pool)(assigned)!;
  st().setCell(TARGET, DUR, "27d");
  const dearer = F.pool.map((p) => ({ ...p, rates: p.rates.map((r) => ({ ...r, amount: r.amount * 3 })) }));
  useResourcePoolStore.setState({ pool: dearer });
  st().undo();
  const now = costOfFor(st().sheet, st().derived, dearer)(assigned)!;
  assert.equal(now, oldCost * 3, `the restored sheet is priced at the old rates (${now}, expected ${oldCost * 3})`);
  useResourcePoolStore.setState({ pool: F.pool });
});

test("⚠⚠ inside a scenario: Undo reuses the scenario's own dates, and leaving it gives back the live schedule's", () => {
  st().replaceSheet(F.sheet);
  const live = st().derived!;
  assert.equal(st().editScenario(F.sheet.scenarios[0]!.id), null);
  const inScenario = st().derived!;
  st().setCell(TARGET, DUR, "28d");
  assert.notEqual(st().derived, inScenario);
  st().undo();
  assert.equal(st().derived, inScenario, "Undo inside the scenario ran the engine again");
  assertFresh("after Undo inside the scenario");
  // A long visit — more edits than the store remembers answers — still comes back to the live dates.
  for (let i = 0; i < 8; i++) st().setCell(TARGET, DUR, `${30 + i}d`);
  st().stopEditingScenario();
  assert.equal(st().derived, live, "leaving the scenario ran the engine again for the live schedule's dates");
  assertFresh("after leaving the scenario");
  // And a live edit made after it is scheduled, not answered from the held live dates.
  st().setCell(TARGET, DUR, "40d");
  assert.notEqual(st().derived, live);
  assertFresh("after a live edit on the way back");
});
