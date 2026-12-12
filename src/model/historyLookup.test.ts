/**
 * Which history entries a row or a cell is shown — `spec.md` §13.4.
 *
 * ## ⛔⛔ THREE SURVIVING MUTANTS, BOTH FUNCTIONS USER-FACING
 *
 * The honest sweep of `model/history.ts` — 2026-09-17 — returned **3 survivors
 * of 24**, in the two functions a person reaches through the UI:
 *
 * ```
 * :213  e.kind === "rowDelete" && !!e.rowId   → ||
 * :256  e.rowId === rowId                     → !==
 * :256  e.columnId === columnId               → !==
 * ```
 *
 * ⚠⚠ **Neither failure looks like a failure.** `recoverableRows` with `||` offers
 * to restore rows that were never deleted — every entry carrying a `rowId`
 * qualifies, so an ordinary cell edit becomes a deletion you can undo.
 * `entriesForCell` with either `!==` shows a cell the history of some OTHER
 * cell: the panel fills with plausible edits belonging to a different column or a
 * different row, and nothing marks them as someone else's.
 *
 * ▶ Both produce a populated, believable screen. That is the whole hazard: a
 * wrong answer here is indistinguishable from a right one without knowing what
 * the file actually contains.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { recoverableRows, entriesForCell } from "./history";
import type { HistoryEntry } from "./history";

let n = 0;
const at = (over: Partial<HistoryEntry>): HistoryEntry => ({
  id: `h${++n}`,
  at: 1_700_000_000_000 + n,
  author: null,
  kind: "cell",
  ...over,
});

test("⛔⛔ ONLY A DELETED ROW IS OFFERED BACK — not every entry that names a row", () => {
  /*
   * `kind === "rowDelete" && !!e.rowId` → `||` admits ANY entry carrying a rowId.
   * A cell edit then reads as a deletion, and the recovery list offers to restore
   * rows nobody deleted — rows that, by construction, are not on the sheet only
   * because this fixture says so.
   *
   * ⛔ THE FIXTURE IS THE TEST: it holds a cell edit and a plain row entry for
   * rows that are ALSO absent from the sheet. Without those, `isOnSheet` filters
   * the impostors out and the mutation survives anyway.
   */
  const entries = [
    at({ kind: "cell", rowId: "row_edited", columnId: "col_a" }),
    at({ kind: "row", rowId: "row_added" }),
    at({ kind: "rowDelete", rowId: "row_gone" }),
    at({ kind: "structure" }), // ⚠ no rowId at all — must not throw or match
  ];
  const absent = () => false; // nothing is on the sheet, so only KIND can filter

  const offered = recoverableRows(entries, absent);
  assert.deepEqual(offered.map((r) => r.rowId), ["row_gone"], "only the deletion is recoverable");
});

test("⛔⛔ A ROW STILL ON THE SHEET IS NOT OFFERED, and the newest deletion wins", () => {
  /*
   * ⚠ The control the test above cannot give itself: with `isOnSheet` always
   * false, a mutation that ignored `isOnSheet` entirely would still pass. And a
   * row deleted twice must appear once — accepting both would duplicate it under
   * a fresh id, which the function's own comment names as the thing to avoid.
   */
  const entries = [
    at({ kind: "rowDelete", rowId: "row_back" }),
    at({ kind: "rowDelete", rowId: "row_gone" }),
    at({ kind: "rowDelete", rowId: "row_gone" }),
  ];
  const offered = recoverableRows(entries, (id) => id === "row_back");
  assert.deepEqual(offered.map((r) => r.rowId), ["row_gone"], "restored rows drop out; duplicates collapse");
});

test("⛔⛔ A CELL'S HISTORY IS THAT CELL'S — both coordinates, each on its own", () => {
  /*
   * §13.4's "reachable from any cell". Either `!==` fills the panel with a
   * different cell's edits: same column and wrong row, or same row and wrong
   * column. Both look entirely plausible on screen.
   *
   * ⛔ EACH COORDINATE IS WRONG SEPARATELY in the fixture — a same-row/other-column
   * entry and an other-row/same-column entry. A fixture varying both at once
   * passes against a filter that checks only one.
   */
  const mine = at({ kind: "cell", rowId: "row_1", columnId: "col_a" });
  const entries = [
    mine,
    at({ kind: "cell", rowId: "row_1", columnId: "col_b" }), // my row, another column
    at({ kind: "cell", rowId: "row_2", columnId: "col_a" }), // another row, my column
    at({ kind: "cell", rowId: "row_2", columnId: "col_b" }), // neither
    at({ kind: "row", rowId: "row_1" }), // ⚠ my row, but not a cell change
  ];

  const found = entriesForCell(entries, "row_1", "col_a");
  assert.deepEqual(found.map((e) => e.id), [mine.id], "exactly the one entry for this cell");
});

test("⚠ A CELL WITH NO HISTORY GETS AN EMPTY LIST, not somebody else's", () => {
  // ⛔ The direction that matters most on screen: the panel for an untouched cell
  // must be empty. An inverted coordinate test makes it the FULLEST panel in the
  // sheet, because every entry then qualifies.
  const entries = [
    at({ kind: "cell", rowId: "row_1", columnId: "col_a" }),
    at({ kind: "cell", rowId: "row_2", columnId: "col_b" }),
  ];
  assert.deepEqual(entriesForCell(entries, "row_9", "col_z"), []);
  assert.deepEqual(entriesForCell([], "row_1", "col_a"), []);
});
