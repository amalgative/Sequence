/**
 * §13.4's recorder, against the REAL store.
 *
 * ⚠⚠ **A unit test of a correct module says nothing about whether anything reaches
 * for it.** The worst bug this product has had — a sheet room that lost every row —
 * sat under a passing test of the method nobody called. `model/history.test.ts`
 * proves the entries are right; this file proves they are produced when somebody
 * edits, and NOT produced when a colleague does.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { isDerivedColumn } from "../model/column";
import {
  useHistoryStore,
  startHistoryRecorder,
  startPermissionsRecorder,
  HISTORY_LIMIT,
} from "./historyStore";
import type { RowId, ColumnId } from "../model";

const AT = 1_800_000_000_000;

function fresh(over: Partial<Parameters<typeof startHistoryRecorder>[1]> = {}) {
  useSheetStore.getState().setSheet(demoSheet());
  useHistoryStore.getState().clear();
  let n = 0;
  const stop = startHistoryRecorder(useSheetStore, {
    now: () => AT,
    author: () => "ann@x",
    newId: () => `h_${++n}`,
    ...over,
  });
  return { stop, entries: () => useHistoryStore.getState().entries };
}

const authoredColumn = () => useSheetStore.getState().sheet.columns.find((c) => !isDerivedColumn(c))!;

test("editing a cell RECORDS it — the call site, not the module", () => {
  const { stop, entries } = fresh();
  try {
    const row = useSheetStore.getState().sheet.rows[0]!;
    const col = authoredColumn();
    useSheetStore.getState().setCell(row.id as RowId, col.id as ColumnId, "recorded");

    const cells = entries().filter((e) => e.kind === "cell");
    assert.equal(cells.length, 1, "an edit produced no history");
    assert.equal(cells[0]!.after, "recorded");
    assert.equal(cells[0]!.author, "ann@x");
  } finally {
    stop();
  }
});

test("⚠⚠ UNDO is recorded too — a recorder on `commit` would have missed it", () => {
  // Undo does not go through `commit`; it restores a whole previous sheet. A
  // history that logged the edit and not the undo would confidently show a value
  // the sheet no longer holds, which is worse than showing nothing.
  const { stop, entries } = fresh();
  try {
    const row = useSheetStore.getState().sheet.rows[0]!;
    const col = authoredColumn();
    const original = row.cells[col.id] ?? null;
    useSheetStore.getState().setCell(row.id as RowId, col.id as ColumnId, "changed");
    useSheetStore.getState().undo();

    const cells = entries().filter((e) => e.kind === "cell");
    assert.equal(cells.length, 2, "the undo was not recorded");
    assert.equal(cells[1]!.before, "changed");
    assert.deepEqual(cells[1]!.after, original);
  } finally {
    stop();
  }
});

test("⚠⚠ a REMOTE change is NOT recorded — misattribution is worse than a gap", () => {
  // A colleague's op lands in this same store. Attributing it to whoever is at this
  // keyboard would be a lie in the one artefact whose whole value is who did what.
  let remote = false;
  const { stop, entries } = fresh({ isRemote: () => remote });
  try {
    const row = useSheetStore.getState().sheet.rows[0]!;
    const col = authoredColumn();

    remote = true;
    useSheetStore.getState().setCell(row.id as RowId, col.id as ColumnId, "from a colleague");
    assert.deepEqual(entries(), [], "a remote change was attributed to this user");

    // The control: with the guard down, the same edit IS recorded — so the
    // assertion above is not passing because nothing records at all.
    remote = false;
    useSheetStore.getState().setCell(row.id as RowId, col.id as ColumnId, "mine");
    assert.equal(entries().filter((e) => e.kind === "cell").length, 1);
  } finally {
    stop();
  }
});

test("⚠ a change that leaves the sheet identical costs no diff and records nothing", () => {
  const { stop, entries } = fresh();
  try {
    // Selection, panels and recomputes all notify without touching `sheet`.
    useSheetStore.setState({ dirty: true });
    assert.deepEqual(entries(), []);
  } finally {
    stop();
  }
});

test("⚠ the cap DROPS the oldest and says how many — invariant 8, no silent truncation", () => {
  const { stop } = fresh();
  try {
    const entry = (i: number) => ({
      id: `x_${i}`,
      at: AT,
      author: null,
      kind: "cell" as const,
      rowId: "r",
      columnId: "c",
    });
    useHistoryStore.getState().record(Array.from({ length: HISTORY_LIMIT + 5 }, (_, i) => entry(i)));
    const s = useHistoryStore.getState();
    assert.equal(s.entries.length, HISTORY_LIMIT);
    assert.equal(s.dropped, 5, "entries vanished without the count being surfaced");
    // The OLDEST went, not the newest.
    assert.equal(s.entries[0]!.id, "x_5");
  } finally {
    stop();
  }
});

test("stopping the recorder stops the recording", () => {
  const { stop, entries } = fresh();
  stop();
  const row = useSheetStore.getState().sheet.rows[0]!;
  useSheetStore.getState().setCell(row.id as RowId, authoredColumn().id as ColumnId, "after teardown");
  assert.deepEqual(entries(), []);
});

test("⚠ loading a file's log REPLACES this session's, never merges", () => {
  // A log belongs to the programme, not the window. Merging what this session
  // accumulated into a newly-opened file would attribute edits made to a DIFFERENT
  // programme to this one — a lie in the one artefact whose value is what happened.
  const { stop } = fresh();
  try {
    const row = useSheetStore.getState().sheet.rows[0]!;
    useSheetStore.getState().setCell(row.id as RowId, authoredColumn().id as ColumnId, "this session");
    assert.ok(useHistoryStore.getState().entries.length > 0, "control: the session logged something");

    useHistoryStore.getState().load(
      [{ id: "from_file", at: 1_700_000_000_000, author: "bob@x", kind: "cell", rowId: "r", columnId: "c" }],
      1,
    );
    const s = useHistoryStore.getState();
    assert.equal(s.entries.length, 1, "this session's entries survived the open");
    assert.equal(s.entries[0]!.id, "from_file");
  } finally {
    stop();
  }
});

test("⚠ a file holding MORE than it hands back is surfaced, not implied whole", () => {
  useHistoryStore.getState().load(
    [{ id: "a", at: 1, author: null, kind: "cell", rowId: "r", columnId: "c" }],
    4321,
  );
  const s = useHistoryStore.getState();
  assert.equal(s.fileTotal, 4321);
  assert.equal(s.entries.length, 1);
});

test("⚠ a loaded log is ordered oldest-last, so one sort serves every consumer", () => {
  useHistoryStore.getState().load(
    [
      { id: "new", at: 300, author: null, kind: "cell", rowId: "r", columnId: "c" },
      { id: "old", at: 100, author: null, kind: "cell", rowId: "r", columnId: "c" },
    ],
    2,
  );
  // Rust hands them back newest-first; the store normalises so `record` and `load`
  // leave the array in one order and `newestFirst` is the only sort anybody needs.
  assert.deepEqual(useHistoryStore.getState().entries.map((e) => e.id), ["old", "new"]);
  assert.equal(useHistoryStore.getState().startedAt, 100);
});

test("⚠⚠ the room's record is held BESIDE the local log, never merged into it", () => {
  // The same edit exists in both with unrelated ids — one minted here, one derived
  // by the server from (author, ts, entity). A merge would be a fuzzy match on row,
  // column and approximate time, and a history that guesses which two records are
  // the same edit is worse than one that says which record it is showing.
  const { stop } = fresh();
  try {
    const row = useSheetStore.getState().sheet.rows[0]!;
    useSheetStore.getState().setCell(row.id as RowId, authoredColumn().id as ColumnId, "local");
    const localCount = useHistoryStore.getState().entries.length;
    assert.ok(localCount > 0, "control: the local log recorded something");

    useHistoryStore.getState().setRemote("sht_1", [
      { id: "srv_1", at: 900, author: "bob@x", kind: "cell", rowId: String(row.id), columnId: "c", before: "a", after: "b" },
    ], 42);

    // The local log is untouched...
    assert.equal(useHistoryStore.getState().entries.length, localCount);
    // ...and the room's is separate, with its own total.
    assert.equal(useHistoryStore.getState().remote?.entries.length, 1);
    assert.equal(useHistoryStore.getState().remote?.total, 42);
  } finally {
    stop();
  }
});

test("⚠ the room's record is DROPPED on disconnect, not kept as a last-known copy", () => {
  // Keeping it would present a snapshot as live, at exactly the moment somebody is
  // checking whether an edit landed.
  useHistoryStore.getState().setRemote("sht_1", [
    { id: "srv_1", at: 900, author: null, kind: "cell", rowId: "r", columnId: "c" },
  ], 1);
  assert.ok(useHistoryStore.getState().remote);
  useHistoryStore.getState().clearRemote();
  assert.equal(useHistoryStore.getState().remote, null);
});

test("⚠ a remote log is sorted oldest-last, so one sort serves both lists", () => {
  useHistoryStore.getState().setRemote("sht_1", [
    { id: "new", at: 300, author: null, kind: "cell", rowId: "r", columnId: "c" },
    { id: "old", at: 100, author: null, kind: "cell", rowId: "r", columnId: "c" },
  ], 2);
  assert.deepEqual(useHistoryStore.getState().remote!.entries.map((e) => e.id), ["old", "new"]);
});

/* --- sweep fourteen's four ------------------------------------------------- */

test("⛔⛔ an EMPTY load leaves `startedAt` null, not Infinity", () => {
  /**
   * ⚠⚠ `entries.length > 0 ? Math.min(...) : null` mutated to `>= 0` takes the
   * empty branch: **`Math.min()` with no arguments is `Infinity`.** The panel
   * would then claim a history that started at the end of time, and any
   * comparison against it is silently false. **A number nobody typed, arriving
   * from an empty list, is the failure mode `Math.min(...spread)` always has.**
   */
  useHistoryStore.getState().load([], 0);
  assert.equal(useHistoryStore.getState().startedAt, null, "an empty history started at Infinity");
  // The control: a real load takes the earliest entry.
  useHistoryStore.getState().load(
    [
      { id: "h2", at: 200, author: null, kind: "cell" },
      { id: "h1", at: 100, author: null, kind: "cell" },
    ],
    2,
  );
  assert.equal(useHistoryStore.getState().startedAt, 100);
});

test("⛔⛔ the permissions recorder fires when EITHER list changes", () => {
  /**
   * ⚠⚠ **THE WORST SURVIVOR IN `state/`.** The guard is
   * `assignments === prev.assignments && dynamicViews === prev.dynamicViews`
   * — "neither changed, so there is nothing to record". Mutated to `||` it
   * returns early whenever EITHER is unchanged, which is **the ordinary case**:
   * change an assignment and the views are untouched, so nothing is recorded.
   * §13.4's permission history would quietly stop carrying permission changes,
   * and §19's audit export with it.
   *
   * ⚠ Both mutants are covered: the `!== && !==` reading records on changes to
   * neither list, which the last assertion pins.
   */
  const listeners: ((s: never, p: never) => void)[] = [];
  const fake = { subscribe: (l: (s: never, p: never) => void) => (listeners.push(l), () => {}) };
  const seen: unknown[][] = [];
  const before = useHistoryStore.getState().entries.length;

  startPermissionsRecorder(fake as never, {
    now: () => 1_800_000_000_000,
    author: () => "morgan",
    newId: (() => {
      let n = 0;
      return () => `perm_${++n}`;
    })(),
  });
  assert.equal(listeners.length, 1, "the recorder did not subscribe");

  const seat = { id: "permission_1", principal: { kind: "user", id: "ana" }, role: "viewer", scope: "sheet", objectId: "s1" };
  const views: unknown[] = [];
  const withSeat = { assignments: [seat], dynamicViews: views, mentionGrants: [] };
  const empty = { assignments: [], dynamicViews: views, mentionGrants: [] };

  // ASSIGNMENTS changed, views identical — the case `||` drops.
  listeners[0](withSeat as never, empty as never);
  const afterAssignments = useHistoryStore.getState().entries.length;
  assert.ok(afterAssignments > before, "a permission change was not recorded at all");

  // NEITHER changed — nothing new.
  listeners[0](withSeat as never, withSeat as never);
  assert.equal(
    useHistoryStore.getState().entries.length,
    afterAssignments,
    "an unchanged permissions state was recorded as a change",
  );

  /**
   * ⚠⚠ **BOTH changed — and this is the case the OTHER mutant needs.** Under
   * `assignments !== prev && dynamicViews !== prev` the guard returns early
   * exactly when both lists moved, which is what applying a whole profile or
   * loading a file does. **The three cases are not interchangeable**: only
   * "assignments changed" separates the `||` reading, and only "both changed"
   * separates the `!==` one. The first draft of this test had one of the three
   * and killed neither.
   */
  const bothMoved = {
    assignments: [{ ...seat, id: "permission_2", role: "admin" }],
    // ⚠ `principals` is required — `permissionEntries` reads its length to say
    // who a view is shared with, and "nobody" is a phrase it prints rather than
    // an empty string.
    dynamicViews: [{ id: "view_1", name: "Mine", principals: [] }],
    mentionGrants: [],
  };
  const beforeBoth = useHistoryStore.getState().entries.length;
  listeners[0](bothMoved as never, withSeat as never);
  assert.ok(
    useHistoryStore.getState().entries.length > beforeBoth,
    "a change to BOTH lists recorded nothing — the recorder returned early",
  );

  /**
   * ⚠ And the fourth case, which the sweep of 2026-10-02 found missing: ONLY the VIEWS moved.
   * `assignments === prev && dynamicViews !== prev` returns early on exactly this one, so
   * sharing a dynamic view — §14.4's "somebody gaining sight of a programme" — would go
   * unrecorded while every case above stayed green.
   */
  const viewShared = { ...bothMoved, dynamicViews: [{ id: "view_2", name: "Site", principals: [] }] };
  const beforeViews = useHistoryStore.getState().entries.length;
  listeners[0](viewShared as never, bothMoved as never);
  assert.ok(
    useHistoryStore.getState().entries.length > beforeViews,
    "a change to the dynamic views alone recorded nothing",
  );
  void seen;
});

test("switching to a different sheet id does NOT log spurious row deletions/creations", () => {
  const { stop, entries } = fresh();
  try {
    const other = demoSheet();
    useSheetStore.getState().setSheet({ ...other, id: "sheet_other" as never, name: "Change Control" });
    assert.deepEqual(entries(), [], "switching sheets logged diff entries across unrelated sheet IDs");

    const row = useSheetStore.getState().sheet.rows[0]!;
    const col = authoredColumn();
    useSheetStore.getState().setCell(row.id as RowId, col.id as ColumnId, "after switch");
    assert.equal(entries().filter((e) => e.kind === "cell").length, 1, "editing the new sheet still records");
  } finally {
    stop();
  }
});

test("setRemote supports paginated appendOlder merging, deduplication, and hasMore", () => {
  const store = useHistoryStore.getState();
  store.clearRemote();

  store.setRemote(
    "sht_1",
    [
      { id: "h2", at: 2000, author: "alice#s1", kind: "row", rowId: "r2" },
      { id: "h3", at: 3000, author: "bob#s2", kind: "row", rowId: "r3" },
    ],
    3,
    true,
    false,
  );
  let r = useHistoryStore.getState().remote!;
  assert.equal(r.hasMore, true);
  assert.deepEqual(r.entries.map((e) => e.id), ["h2", "h3"]);
  assert.equal(r.entries[0]!.author, "alice");

  store.setRemote(
    "sht_1",
    [
      { id: "h1", at: 1000, author: "carol#s3", kind: "row", rowId: "r1" },
      { id: "h2", at: 2000, author: "alice#s1", kind: "row", rowId: "r2" },
    ],
    3,
    false,
    true,
  );
  r = useHistoryStore.getState().remote!;
  assert.equal(r.hasMore, false);
  assert.deepEqual(r.entries.map((e) => e.id), ["h1", "h2", "h3"]);
});
