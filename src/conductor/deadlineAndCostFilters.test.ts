/**
 * §4.5's deadline, and the two FILTERS that decide which rows a cost report is
 * about — the last of slice 1's unclassified survivors.
 *
 * ⚠⚠ **All three are writes or reports nothing was checking the SUBJECT of.**
 * `schedule.deadline` writes a date; `cost.earnedValue` reports per-row figures;
 * `cost.byCode` reports which rows are miscoded. Each had a test — the deadline
 * action was registered and dispatched, `cost.earnedValue` was asserted to return
 * an ARRAY — and none of them asserted WHICH rows, or WHAT VALUE, came back. A
 * report about the wrong set of rows is the shape this repository keeps paying
 * for: it is the right size, the right type, and about something else.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r as { error?: unknown }).error)}`);
  return r.result as T;
};

// ---------------------------------------------------------------------------
// §4.5 — the deadline write, and the value it reports writing.
// ---------------------------------------------------------------------------

function scheduledSheetWithSelection() {
  const sheet = demoSheet();
  useSheetStore.getState().setSheet(sheet);
  const rowId = String(sheet.rows[1].id);
  const deadlineCol = sheet.columns.find((c) => c.system === "deadline")!;
  useSheetStore.getState().select(rowId as never, deadlineCol.id as never);
  return { rowId, colId: String(deadlineCol.id) };
}

const cellOf = (rowId: string, colId: string) =>
  useSheetStore.getState().sheet.rows.find((r) => String(r.id) === rowId)!.cells[colId];

test("⚠⚠ setting a deadline WRITES THE DATE — and reports the date it wrote", async () => {
  // ⚠⚠ `date === "" ? null : date` is written out TWICE on adjacent lines — once
  // into the cell, once into the return — and BOTH were alive. Inverted, the two
  // cases swap: **setting a deadline clears it, and clearing one stores an empty
  // string.** The action reports success either way, and §4.5's deadline only
  // ever raises a flag, so nothing downstream moves to give the mistake away.
  const { rowId, colId } = scheduledSheetWithSelection();
  assert.equal(cellOf(rowId, colId) ?? null, null, "control: the row starts with no deadline");

  const r = ok<{ row: string; deadline: string | null }>(
    await conductor.dispatch("schedule.deadline", { date: "2026-06-30" }),
  );
  assert.equal(r.row, rowId);
  assert.equal(r.deadline, "2026-06-30", "the return did not report the date it was given");
  assert.equal(cellOf(rowId, colId), "2026-06-30", "the deadline did not reach the cell");
});

test("⚠⚠ an empty date CLEARS it — the other case the same expression decides", async () => {
  // §4.5's own reasoning: "taking a promise back off a row is as ordinary as
  // making it, and there is no other way to do it once set." ⚠ Cleared to `null`,
  // never to `""` — an empty string is a stored value that a later read would
  // have to know to disbelieve.
  const { rowId, colId } = scheduledSheetWithSelection();
  await conductor.dispatch("schedule.deadline", { date: "2026-06-30" });
  assert.equal(cellOf(rowId, colId), "2026-06-30", "control: there must be a deadline to clear");

  const r = ok<{ deadline: string | null }>(await conductor.dispatch("schedule.deadline", { date: "" }));
  assert.equal(r.deadline, null, "clearing did not report the deadline as gone");
  assert.equal(cellOf(rowId, colId) ?? null, null, "clearing left a value in the cell");
});

// ---------------------------------------------------------------------------
// §8.5 — earned value EXCLUDES summaries, because a parent's budget is its
// children's and rolling both up counts every pound twice.
// ---------------------------------------------------------------------------

test("⚠⚠ `cost.earnedValue` reports the LEAVES, never the summary — double counting is the defect", async () => {
  // ⚠ The existing coverage asserted `Array.isArray(result.rows)`, which is true
  // of every possible answer including the exactly-inverted one. `demoSheet()` is
  // one summary over seven leaves, so the two readings are 7 rows and 1 — and the
  // inverted one is the whole programme's money counted once at the parent and
  // never at the work.
  const sheet = demoSheet();
  useSheetStore.getState().setSheet(sheet);
  const derived = useSheetStore.getState().derived!;
  const summaryId = String(sheet.rows[0].id);
  assert.equal(derived.tasks.get(summaryId)?.role, "summary", "control: row 1 must be a summary");
  assert.equal(
    sheet.rows.filter((r) => derived.tasks.get(String(r.id))?.role !== "summary").length,
    7,
    "control: the fixture must have leaves as well as a summary",
  );

  const r = ok<{ rows: { rowId: string }[] }>(await conductor.dispatch("cost.earnedValue", {}));
  assert.equal(r.rows.length, 7, "the report is not about the seven leaf rows");
  assert.ok(
    !r.rows.some((x) => x.rowId === summaryId),
    "the summary row is in the earned-value report — its children's budget counted twice",
  );
});

// ---------------------------------------------------------------------------
// §8.3 — the split problems reported with the totals.
// ---------------------------------------------------------------------------

test("⚠⚠ `cost.byCode` reports the MISCODED rows, not the sound ones", async () => {
  // §8.3: under- and over-allocation are reported, never corrected — "a chart of
  // accounts that always balances and is sometimes wrong is the worst combination
  // available". ⚠⚠ Inverted, the filter keeps every row whose split is FINE and
  // drops every row that is broken, so the report is the same length, the same
  // shape, and names the wrong rows — with `problem: null` beside each.
  const base = demoSheet();
  const sound = String(base.rows[1].id);
  const short = String(base.rows[2].id);
  useSheetStore.getState().setSheet({
    ...base,
    costingEnabled: true,
    costAllocations: {
      [sound]: [{ codeId: "code_a", share: 100 }],
      [short]: [{ codeId: "code_a", share: 90 }],
    },
  });

  const r = ok<{ problems: { rowId: string; problem: string }[] }>(
    await conductor.dispatch("cost.byCode", {}),
  );

  assert.equal(r.problems.length, 1, "the report does not name exactly the one miscoded row");
  assert.equal(r.problems[0].rowId, short, "the report names the row whose split is sound");
  assert.match(r.problems[0].problem, /90%/, "the problem does not state the shortfall");
  assert.ok(
    !r.problems.some((p) => p.rowId === sound),
    "a row split cleanly to 100% was reported as a problem",
  );
});
