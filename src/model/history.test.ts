/**
 * §13.4's history model — `plan.md` D16's local half.
 *
 * ⚠ Every test here drives the REAL `diffSheet`, not a hand-written diff. The whole
 * design claim is that history and the wire answer "what changed" from one place;
 * a fixture diff would test this module against a second answer and prove exactly
 * nothing about the one that matters.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "./factory";
import { diffSheet } from "../sync/diff";
import { isDerivedColumn } from "./column";
import {
  authorIsProven,
  cellsAt,
  deletedRow,
  personOfRoomAuthor,
  entriesFor,
  entriesForCell,
  entriesForRow,
  newestFirst,
  recoverableRows,
  restorePoints,
  structuralEntries,
  type HistoryEntry,
} from "./history";
import type { Sheet } from "./index";

const AT = 1_800_000_000_000;

let n = 0;
const meta = (author: string | null = "ann@x") => ({ at: AT, author, nextId: () => `h_${++n}` });

/** Set one authored cell, returning the new sheet. */
function setCell(sheet: Sheet, rowIndex: number, columnId: string, value: unknown): Sheet {
  const rows = sheet.rows.map((r, i) =>
    i === rowIndex ? { ...r, cells: { ...r.cells, [columnId]: value } } : r,
  );
  return { ...sheet, rows } as Sheet;
}

const authoredColumn = (sheet: Sheet) => sheet.columns.find((c) => !isDerivedColumn(c))!;

function record(prev: Sheet, next: Sheet, author: string | null = "ann@x") {
  return entriesFor(prev, diffSheet(prev, next), meta(author));
}

test("a cell edit records BOTH values — §13.4's old value and new value", () => {
  const prev = demoSheet();
  const col = authoredColumn(prev);
  const before = prev.rows[0]!.cells[col.id] ?? null;
  const next = setCell(prev, 0, col.id, "a new value");

  const entries = record(prev, next);
  const cell = entries.find((e) => e.kind === "cell");
  assert.ok(cell, "no cell entry at all");
  assert.equal(cell!.rowId, prev.rows[0]!.id);
  assert.equal(cell!.columnId, col.id);
  assert.deepEqual(cell!.before, before);
  assert.equal(cell!.after, "a new value");
  assert.equal(cell!.author, "ann@x");
  assert.equal(cell!.at, AT);
});

test("⚠ a DERIVED value never enters the history, because the diff never offers one", () => {
  // A5 and invariant 2. This is not a second gate — it is the same one, which is
  // the point of building on `diffSheet`. Without it every recalculation would
  // flood the history with dates nobody typed.
  const prev = demoSheet();
  const derived = prev.columns.find((c) => isDerivedColumn(c));
  assert.ok(derived, "the fixture has no derived column — this test proves nothing");
  const next = setCell(prev, 0, derived!.id, "2099-01-01");

  const entries = record(prev, next);
  assert.deepEqual(entries, [], "a derived column reached the history");
});

test("⚠ an absent cell and an explicit null are ONE value — no phantom change", () => {
  const prev = demoSheet();
  const col = authoredColumn(prev);
  const cleared = setCell(prev, 0, col.id, null);
  // Clearing a cell that held something IS a change...
  assert.equal(record(prev, cleared).filter((e) => e.kind === "cell").length > 0, true);
  // ...but null → absent is not, in either direction.
  // ⚠ Delete ONLY that column's key. The first draft of this test emptied the whole
  // row, which changes every other column too — the assertion failed on a real
  // change and the fixture was what was wrong.
  const absent = {
    ...cleared,
    rows: cleared.rows.map((r, i) => {
      if (i !== 0) return r;
      const cells = { ...r.cells };
      delete cells[col.id];
      return { ...r, cells };
    }),
  } as Sheet;
  assert.deepEqual(record(cleared, absent), []);
  assert.deepEqual(record(absent, cleared), []);
});

test("⚠ a DELETED row is ONE entry, not one per cell", () => {
  // `diff.ts` makes the same distinction for the wire and says why: clearing thirty
  // cells is a different event from deleting a row, with a different history.
  const prev = demoSheet();
  const doomed = prev.rows[1]!;
  assert.ok(Object.keys(doomed.cells).length > 1, "the fixture row has too few cells to prove this");
  const next = { ...prev, rows: prev.rows.filter((r) => r.id !== doomed.id) } as Sheet;

  const entries = record(prev, next);
  const deletes = entries.filter((e) => e.kind === "rowDelete");
  assert.equal(deletes.length, 1);
  assert.equal(deletes[0]!.rowId, doomed.id);
  assert.equal(entries.filter((e) => e.kind === "cell" && e.rowId === doomed.id).length, 0);
});

test("⚠⚠ a row that MOVED is not recorded as a creation", () => {
  // `diffRows` emits a row op for a creation, a re-parent AND a re-key, because on
  // the wire all three say "this row is here". Recording every one as a creation
  // would show a programme being built over and over by anybody who reorders it.
  const prev = demoSheet();
  // ⚠ **Re-KEY the row, do not merely move it in the array.** The first draft of
  // this test swapped two array positions, which changes no `order` and no
  // `parentId` — so `diffRows` emitted NOTHING and the assertion passed without the
  // guard ever running. A mutation removing the guard left it green, which is how
  // the fixture was caught. The probe has to produce the row op it claims to filter.
  const moved = {
    ...prev,
    rows: prev.rows.map((r, i) => (i === 1 ? { ...r, order: `${r.order}V` } : r)),
  } as Sheet;
  const diff = diffSheet(prev, moved);
  assert.equal(diff.rows.length, 1, "the fixture produced no row op — this test would prove nothing");

  const entries = record(prev, moved);
  assert.equal(entries.filter((e) => e.kind === "row").length, 0, "a re-key was recorded as a creation");
});

test("a NEW row is recorded as a creation, which is the control for the test above", () => {
  const prev = demoSheet();
  const fresh = { ...prev.rows[0]!, id: "row_brand_new", cells: {} };
  const next = { ...prev, rows: [...prev.rows, fresh] } as Sheet;

  const created = record(prev, next).filter((e) => e.kind === "row");
  assert.equal(created.length, 1);
  assert.equal(created[0]!.rowId, "row_brand_new");
});

test("§13.4 — history is reachable from a CELL and from a ROW", () => {
  const prev = demoSheet();
  const col = authoredColumn(prev);
  const other = prev.columns.filter((c) => !isDerivedColumn(c))[1]!;
  let next = setCell(prev, 0, col.id, "one");
  next = setCell(next, 0, other.id, "two");
  next = setCell(next, 1, col.id, "three");

  const entries = record(prev, next);
  const rowId = prev.rows[0]!.id;
  assert.equal(entriesForCell(entries, rowId, col.id).length, 1);
  // ⚠ The row's history includes BOTH its columns — §13.4's "the same, rolled up".
  assert.equal(entriesForRow(entries, rowId).length, 2);
  assert.equal(entriesForRow(entries, prev.rows[1]!.id).length, 1);
});

test("⚠ a solo edit has NO author, and that is not 'unknown user'", () => {
  const prev = demoSheet();
  const next = setCell(prev, 0, authoredColumn(prev).id, "x");
  const entry = record(prev, next, null).find((e) => e.kind === "cell")!;
  assert.equal(entry.author, null);
});

test("⚠⚠ an author is NEVER proven today, and a surface has to ask", () => {
  // `hello.identity` is client-declared on self-hosted and a solo edit has no
  // identity at all. The function exists so a surface meets the awkward answer
  // rather than never encountering the question.
  const prev = demoSheet();
  const next = setCell(prev, 0, authoredColumn(prev).id, "x");
  const entry = record(prev, next)[0]!;
  assert.equal(authorIsProven(entry), false);
});

test("⚠ newestFirst is STABLE within one timestamp — a commit stamps them all alike", () => {
  // Every entry from one commit shares an `at`, so an unstable sort would shuffle
  // the rows-then-cells order `entriesFor` takes care to produce.
  const prev = demoSheet();
  const col = authoredColumn(prev);
  const fresh = { ...prev.rows[0]!, id: "row_new", cells: {} };
  let next = { ...prev, rows: [...prev.rows, fresh] } as Sheet;
  next = setCell(next, 0, col.id, "changed");

  const entries = record(prev, next);
  assert.deepEqual(newestFirst(entries).map((e) => e.id), entries.map((e) => e.id));
  // And across timestamps it genuinely sorts.
  const older = { ...entries[0]!, id: "h_old", at: AT - 1000 };
  assert.equal(newestFirst([older, ...entries])[0]!.at, AT);
});

// ── §13.4's restore ─────────────────────────────────────────────────────────

const cellEntry = (over: Partial<HistoryEntry> & { at: number }): HistoryEntry => ({
  id: `e_${over.at}_${over.columnId ?? "c"}`,
  author: "ann@x",
  kind: "cell",
  rowId: "row_1",
  columnId: "col_a",
  before: null,
  after: null,
  ...over,
});

test("§13.4 — a row is reconstructed as it stood at a moment", () => {
  // "one" → "two" → "three"; restoring to just after the FIRST edit gives "two".
  const entries: HistoryEntry[] = [
    cellEntry({ at: 100, before: "one", after: "two" }),
    cellEntry({ at: 200, before: "two", after: "three" }),
  ];
  const out = cellsAt(entries, "row_1", 150, { col_a: "three" });
  assert.equal(out.cells["col_a"], "two");
  assert.equal(out.complete, true);
  assert.equal(out.undone, 1);
});

test("⚠⚠ a reconstruction the log cannot REACH is marked incomplete", () => {
  // The one failure a history feature must not have: restoring a row to a state
  // that was never real writes a fiction into the programme and logs it as an edit
  // somebody made. The caller has to be able to refuse.
  const entries: HistoryEntry[] = [cellEntry({ at: 500, before: "b", after: "c" })];
  const reachable = cellsAt(entries, "row_1", 500, { col_a: "c" });
  assert.equal(reachable.complete, true, "an entry AT the target proves coverage");
  // ⚠ And restoring TO that point undoes that change — a restore point is when a
  // change happened, so it means "back to how it was before this one".
  assert.equal(reachable.cells["col_a"], "b");
  assert.equal(reachable.undone, 1);

  const unreachable = cellsAt(entries, "row_1", 100, { col_a: "c" });
  assert.equal(unreachable.complete, false, "a target older than every entry claimed coverage");
  // It still returns the best it can assemble — the caller decides what to do.
  assert.equal(unreachable.cells["col_a"], "b");
});

test("⚠ undoing runs NEWEST first, or the row lands in a state that never existed", () => {
  // Applied oldest-first, the older `before` would be overwritten by the newer one
  // and the result would be the value from the middle of the chain.
  const entries: HistoryEntry[] = [
    cellEntry({ at: 100, before: "one", after: "two" }),
    cellEntry({ at: 200, before: "two", after: "three" }),
    cellEntry({ at: 300, before: "three", after: "four" }),
  ];
  const out = cellsAt(entries, "row_1", 50, { col_a: "four" });
  assert.equal(out.cells["col_a"], "one");
});

test("⚠ a cell that did not EXIST at the time is removed, not set to null", () => {
  // `before: null` means the cell was absent or empty. Writing an explicit null
  // would be a different value from the row's point of view on the next diff.
  const entries: HistoryEntry[] = [cellEntry({ at: 100, before: null, after: "added later" })];
  const out = cellsAt(entries, "row_1", 50, { col_a: "added later", col_b: "untouched" });
  assert.equal("col_a" in out.cells, false, "the cell was set rather than removed");
  assert.equal(out.cells["col_b"], "untouched", "an unrelated cell was disturbed");
});

test("⚠ another row's history never reaches this row", () => {
  const entries: HistoryEntry[] = [
    cellEntry({ at: 100, before: "mine", after: "changed" }),
    cellEntry({ at: 100, rowId: "row_OTHER", before: "theirs", after: "changed" }),
  ];
  const out = cellsAt(entries, "row_1", 50, { col_a: "changed" });
  assert.equal(out.undone, 1);
  assert.equal(out.cells["col_a"], "mine");
});

test("⚠ restore points are distinct TIMESTAMPS, not entries", () => {
  // One commit stamps every entry alike. A point per entry would offer five
  // identical choices for one paste, and let somebody restore to the middle of an
  // atomic edit.
  const entries: HistoryEntry[] = [
    cellEntry({ at: 100, columnId: "col_a" }),
    cellEntry({ at: 100, columnId: "col_b" }),
    cellEntry({ at: 200, columnId: "col_a" }),
  ];
  assert.deepEqual(restorePoints(entries, "row_1"), [200, 100]);
});

test("⚠ the room's author is made a PERSON, not a session", () => {
  // The room records `op.author`, which is `identity#session` — the suffix exists
  // because two tabs sharing one author id tie and the second write vanishes.
  assert.equal(personOfRoomAuthor("ann@example.test#a1b2c3"), "ann@example.test");
  // A bare identity is untouched, and null stays null — "nobody was identified" is
  // not a person and must not become one.
  assert.equal(personOfRoomAuthor("ann@example.test"), "ann@example.test");
  assert.equal(personOfRoomAuthor(null), null);
  // ⚠ A leading `#` is not a session suffix — that would render as an empty name.
  assert.equal(personOfRoomAuthor("#odd"), "#odd");
});

test("⚠ an identity that holds a `#` keeps it — only the LAST `#` is the session's, as the room reads an author", () => {
  // The author `collab.connect` makes for "ann#site2" is "ann#site2#a1b2c3d4"; cutting at the first
  // `#` named somebody else, "ann" — and put two people under one name in the activity log's picker.
  assert.equal(personOfRoomAuthor("ann#site2#a1b2c3d4"), "ann#site2");
  assert.equal(personOfRoomAuthor("ann@example.test#team#2#0f0f0f0f"), "ann@example.test#team#2");
  assert.equal(personOfRoomAuthor("#ann#a1b2c3d4"), "#ann");
});

// ── §13.4's retention — "a deleted row is recoverable" ──────────────────────

test("⚠⚠ a DELETED row carries its cells, because this is the last moment they exist", () => {
  // Nothing else in the log has them: a cell entry is written only when a cell
  // CHANGES, so a row created before the log began and never edited has none at
  // all. Reconstructing from those would recover an empty row and call it the one
  // that was deleted.
  const prev = demoSheet();
  const doomed = prev.rows[1]!;
  assert.ok(Object.keys(doomed.cells).length > 1, "the fixture row has too few cells to prove this");
  const next = { ...prev, rows: prev.rows.filter((r) => r.id !== doomed.id) } as Sheet;

  const entries = record(prev, next);
  const found = deletedRow(entries, doomed.id);
  assert.ok(found, "the deletion carried nothing to recover from");
  assert.deepEqual(found!.cells, doomed.cells);
  assert.equal(found!.author, "ann@x");
});

test("⚠ a row with no deletion in the log is not recoverable, and says so", () => {
  const prev = demoSheet();
  assert.equal(deletedRow(record(prev, prev), prev.rows[0]!.id), null);
});

test("⚠ the MOST RECENT deletion wins — an id can be deleted, recovered and deleted again", () => {
  const rowId = "row_x";
  const entries: HistoryEntry[] = [
    { id: "d1", at: 100, author: "ann", kind: "rowDelete", rowId, before: { c: "first life" } as never },
    { id: "d2", at: 500, author: "bob", kind: "rowDelete", rowId, before: { c: "second life" } as never },
  ];
  const found = deletedRow(entries, rowId);
  assert.equal((found!.cells as Record<string, unknown>)["c"], "second life");
  assert.equal(found!.author, "bob");
});

test("⚠⚠ a deletion with NO cells is not recoverable — an empty row is not the row", () => {
  // Handing back an empty row under its old id is worse than refusing: it looks
  // like a successful recovery.
  const entries: HistoryEntry[] = [
    { id: "d1", at: 100, author: null, kind: "rowDelete", rowId: "row_x" },
  ];
  assert.equal(deletedRow(entries, "row_x"), null);
});

test("⚠ a row already back on the sheet is NOT offered for recovery", () => {
  // Otherwise the list offers to recover something already there, and accepting
  // would duplicate it under a fresh id.
  const entries: HistoryEntry[] = [
    { id: "d1", at: 100, author: null, kind: "rowDelete", rowId: "gone", before: { c: 1 } as never },
    { id: "d2", at: 200, author: null, kind: "rowDelete", rowId: "back", before: { c: 2 } as never },
  ];
  const list = recoverableRows(entries, (id) => id === "back");
  assert.deepEqual(list.map((r) => r.rowId), ["gone"]);
});

test("⚠ a row deleted twice appears ONCE in the recoverable list", () => {
  const entries: HistoryEntry[] = [
    { id: "d1", at: 100, author: null, kind: "rowDelete", rowId: "r", before: {} as never },
    { id: "d2", at: 300, author: null, kind: "rowDelete", rowId: "r", before: {} as never },
  ];
  const list = recoverableRows(entries, () => false);
  assert.equal(list.length, 1);
  assert.equal(list[0]!.at, 300, "the newest deletion is the one offered");
});

// ── §13.4's sheet history — structural changes ──────────────────────────────

const structural = (prev: Sheet, next: Sheet) => structuralEntries(prev, next, meta());

test("§13.4 — a column RETYPE is recorded, and named as a retype", () => {
  // The structural change that can silently alter what every cell in a column
  // means, which is why §13.4 names it explicitly.
  const prev = demoSheet();
  const col = prev.columns.find((c) => c.type === "text")!;
  const next = {
    ...prev,
    columns: prev.columns.map((c) => (c.id === col.id ? { ...c, type: "number" } : c)),
  } as Sheet;
  const out = structural(prev, next);
  assert.equal(out.length, 1);
  assert.equal(out[0]!.kind, "structure");
  assert.match(out[0]!.summary ?? "", /retyped from text to number/);
  // ⚠ No row — a structural change is about the sheet.
  assert.equal(out[0]!.rowId, undefined);
});

test("a column added, renamed and removed each say what happened", () => {
  const prev = demoSheet();
  const added = { ...prev, columns: [...prev.columns, { ...prev.columns[0]!, id: "col_new", name: "Notes" }] } as Sheet;
  assert.match(structural(prev, added)[0]!.summary ?? "", /Column .Notes. added/);

  const renamed = {
    ...prev,
    columns: prev.columns.map((c, i) => (i === 0 ? { ...c, name: "Task" } : c)),
  } as Sheet;
  assert.match(structural(prev, renamed)[0]!.summary ?? "", /renamed to .Task./);

  const removed = { ...prev, columns: prev.columns.slice(1) } as Sheet;
  assert.match(structural(prev, removed)[0]!.summary ?? "", /removed/);
});

test("§5.1 — a baseline taken is recorded by NAME", () => {
  const prev = demoSheet();
  const next = {
    ...prev,
    baselines: [...prev.baselines, { id: "bl_1", name: "Contract award", takenAt: 1, rows: {} }],
  } as unknown as Sheet;
  assert.match(structural(prev, next)[0]!.summary ?? "", /Baseline .Contract award. taken/);
});

test("⚠ the data date is structural — it moves the whole forecast (§4.7)", () => {
  const prev = demoSheet();
  const next = { ...prev, schedule: { ...prev.schedule, dataDate: "2026-03-01" } } as Sheet;
  assert.match(structural(prev, next)[0]!.summary ?? "", /Data date set to 2026-03-01/);
});

test("⚠ an ordinary CELL edit produces no structural entry — the control", () => {
  // Otherwise every keystroke would file a line in the sheet's history.
  const prev = demoSheet();
  const col = authoredColumn(prev);
  assert.deepEqual(structural(prev, setCell(prev, 0, col.id, "changed")), []);
  // And adding a ROW is a row event, not a structural one.
  const withRow = { ...prev, rows: [...prev.rows, { ...prev.rows[0]!, id: "row_new" }] } as Sheet;
  assert.deepEqual(structural(prev, withRow), []);
});

test("⚠ a structure entry belongs to NO row, so it never pollutes a row's history", () => {
  const prev = demoSheet();
  const next = { ...prev, name: "Renamed programme" } as Sheet;
  const entries = structural(prev, next);
  assert.equal(entriesForRow(entries, prev.rows[0]!.id).length, 0);
});
