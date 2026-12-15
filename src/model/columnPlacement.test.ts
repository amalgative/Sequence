/**
 * Where a new column lands, which columns may be hidden, and what is hidden — the
 * rules behind the column header menu, the "+" after the last header, the toolbar's
 * Insert column button, `column.insert` and `view.columnVisible`.
 *
 * ⚠ Proved red by breaking `columnPlacement.ts` with `tools/mutation-control.mjs` — fifteen
 * mutants (left↔right, the name-column refusals, the frozen boundary `<` → `<=`, the block
 * not growing, hidden columns counted toward the boundary, the grouping), every one RED.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn } from "./factory";
import type { Column } from "./column";
import {
  LAST_VISIBLE_REFUSAL,
  frozenCountAfterInsert,
  hiddenColumnGroups,
  hideRefusal,
  insertColumnAfter,
  resolveInsertAfter,
} from "./columnPlacement";

/** Name, Duration, (hidden) Notes, Start, Finish — a hidden column in the middle on purpose. */
function sheetColumns(): Column[] {
  const name = createColumn("Task name", "text");
  const duration = createColumn("Duration", "duration");
  const notes = { ...createColumn("Notes", "text"), hidden: true };
  const start = { ...createColumn("Start", "date"), system: "start" as const };
  const finish = createColumn("Finish", "date");
  return [name, duration, notes, start, finish];
}
const id = (cols: Column[], name: string) => cols.find((c) => c.name === name)!.id;

// ── resolveInsertAfter ──────────────────────────────────────────────────────

test("right of a column is AFTER that column", () => {
  const cols = sheetColumns();
  assert.deepEqual(resolveInsertAfter(cols, { after: id(cols, "Duration") }), { after: id(cols, "Duration") });
});

test("⚠ left of a column is after the one BEFORE it in the full list — a hidden one included", () => {
  const cols = sheetColumns();
  // Start's predecessor is the HIDDEN Notes: the new column goes between them, which on screen is
  // immediately left of Start.
  assert.deepEqual(resolveInsertAfter(cols, { before: id(cols, "Start") }), { after: id(cols, "Notes") });
  assert.deepEqual(resolveInsertAfter(cols, { before: id(cols, "Duration") }), { after: id(cols, "Task name") });
});

test("neither named is the END", () => {
  assert.deepEqual(resolveInsertAfter(sheetColumns(), {}), { after: null });
});

test("⚠⚠ nothing goes LEFT of the first column — it is each row's name", () => {
  const cols = sheetColumns();
  const r = resolveInsertAfter(cols, { before: id(cols, "Task name") });
  assert.ok("error" in r, "a column was placed before the name column");
  assert.match(r.error, /"Task name" is the first column and holds each row's name/);
});

test("⚠ an unknown column is refused, not quietly put last — and both named at once is refused", () => {
  const cols = sheetColumns();
  assert.match((resolveInsertAfter(cols, { after: "column_nope" }) as { error: string }).error, /No column "column_nope"/);
  assert.match((resolveInsertAfter(cols, { before: "column_nope" }) as { error: string }).error, /No column "column_nope"/);
  assert.match(
    (resolveInsertAfter(cols, { after: id(cols, "Start"), before: id(cols, "Finish") }) as { error: string }).error,
    /not both/,
  );
});

// ── frozenCountAfterInsert ──────────────────────────────────────────────────

/** Insert a fresh column after `afterName` and return the list with it. */
function withInserted(afterName: string | null): { cols: Column[]; newId: string } {
  const cols = sheetColumns();
  const fresh = createColumn("New", "text");
  const at = afterName === null ? cols.length : cols.findIndex((c) => c.name === afterName) + 1;
  cols.splice(at, 0, fresh);
  return { cols, newId: fresh.id };
}

test("⚠⚠ inserted INSIDE the frozen block, the block grows by one so every frozen column stays frozen", () => {
  // Frozen 2 = Task name, Duration. Left of Duration (= right of Task name) is inside.
  const { cols, newId } = withInserted("Task name");
  assert.equal(frozenCountAfterInsert(cols, 2, newId), 3);
});

test("⚠ inserted at the very FRONT (index 0), the frozen block grows by one too", () => {
  // Mutation sweep 2026-10-06: index 0 is a place, not "not found".
  const cols = sheetColumns();
  const fresh = createColumn("New", "text");
  cols.splice(0, 0, fresh);
  assert.equal(frozenCountAfterInsert(cols, 2, fresh.id), 3);
});

test("⚠⚠ the BOUNDARY: right of the LAST frozen column lands in the scrolling part — the count is unchanged", () => {
  const { cols, newId } = withInserted("Duration");
  assert.equal(frozenCountAfterInsert(cols, 2, newId), 2);
});

test("⚠ the boundary is counted in VISIBLE columns — a hidden one before the new column does not count", () => {
  // Frozen 3 = Task name, Duration, Start (Notes is hidden). After Notes = just left of Start: inside.
  const { cols, newId } = withInserted("Notes");
  assert.equal(frozenCountAfterInsert(cols, 3, newId), 4);
  // Frozen 2: after Notes is visible position 2, which is the first scrolling slot.
  assert.equal(frozenCountAfterInsert(cols, 2, newId), 2);
});

test("at the end, or with nothing frozen, the count is unchanged", () => {
  const end = withInserted(null);
  assert.equal(frozenCountAfterInsert(end.cols, 2, end.newId), 2);
  const first = withInserted("Task name");
  assert.equal(frozenCountAfterInsert(first.cols, 0, first.newId), 0);
});

test("⚠ a stored freeze larger than the grid draws is read as the grid draws it", () => {
  // 4 visible before the insert; the grid clamps any freeze to 3 (one must scroll). A stored 9
  // with a column inserted inside becomes 4 — what the grid showed, plus the new column.
  const { cols, newId } = withInserted("Task name");
  assert.equal(frozenCountAfterInsert(cols, 9, newId), 4);
});

// ── hideRefusal ─────────────────────────────────────────────────────────────

test("⚠⚠ the first column cannot be hidden — it is each row's name — and any other can", () => {
  const cols = sheetColumns();
  assert.match(hideRefusal(cols, id(cols, "Task name")) ?? "", /"Task name" is the first column and holds each row's name, so it cannot be hidden/);
  assert.equal(hideRefusal(cols, id(cols, "Duration")), null, "the control: an ordinary column hides");
  assert.equal(hideRefusal(cols, id(cols, "Start")), null, "a schedule field hides too");
});

test("⚠ the last visible column cannot be hidden, and the refusal says why", () => {
  const cols = sheetColumns().map((c, i) => (i === 0 ? c : { ...c, hidden: true }));
  // Only Task name is visible, and the LAST-visible rule is the one that speaks.
  assert.equal(hideRefusal(cols, cols[0].id), LAST_VISIBLE_REFUSAL);
  const one = sheetColumns().map((c) => (c.name === "Finish" ? c : { ...c, hidden: true }));
  assert.equal(hideRefusal(one, id(one, "Finish")), LAST_VISIBLE_REFUSAL);
});

test("an already-hidden column is not refused, and an unknown one is", () => {
  const cols = sheetColumns();
  assert.equal(hideRefusal(cols, id(cols, "Notes")), null);
  // ⚠ Even with ONE column left showing: the Views panel greys its toggle on this rule, and a
  // hidden column greyed there could never be shown again from it.
  const one = sheetColumns().map((c, i) => (i === 0 ? c : { ...c, hidden: true }));
  assert.equal(hideRefusal(one, id(one, "Duration")), null, "a hidden column was refused because one was left showing");
  assert.match(hideRefusal(cols, "column_nope") ?? "", /No column/);
});

// ── hiddenColumnGroups ──────────────────────────────────────────────────────

test("⚠⚠ hidden columns split into YOURS and SCHEDULE FIELDS, each saying where it comes back", () => {
  const cols = sheetColumns();
  cols[3] = { ...cols[3], hidden: true }; // Start — a schedule field
  const g = hiddenColumnGroups(cols);
  assert.deepEqual(g.yours, [{ id: id(cols, "Notes"), name: "Notes", after: "Duration" }]);
  assert.deepEqual(g.schedule, [{ id: id(cols, "Start"), name: "Start", after: "Duration" }]);
});

test("a hidden column before every visible one comes back AT THE START, and none hidden is two empty lists", () => {
  const cols = sheetColumns().map((c) => ({ ...c, hidden: false }));
  assert.deepEqual(hiddenColumnGroups(cols), { yours: [], schedule: [] });
  cols[0] = { ...cols[0], hidden: true };
  assert.equal(hiddenColumnGroups(cols).yours[0].after, null);
});

/** ⚠ Pinned by the 0.6.5 mutation sweep: the insert itself, right after the FIRST column (index 0) and after a later one. */
test("insertColumnAfter: directly after the named column — the first one included — else at the end", () => {
  const cols = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const ids = (after: string | null) => insertColumnAfter(cols, { id: "x" }, after).map((c) => c.id);
  assert.deepEqual(ids("a"), ["a", "x", "b", "c"]);
  assert.deepEqual(ids("b"), ["a", "b", "x", "c"]);
  assert.deepEqual(ids(null), ["a", "b", "c", "x"]);
  assert.deepEqual(ids("gone"), ["a", "b", "c", "x"]);
  assert.deepEqual(cols.map((c) => c.id), ["a", "b", "c"], "the list passed in is not touched");
});
