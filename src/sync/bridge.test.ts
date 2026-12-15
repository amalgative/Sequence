/**
 * Store ↔ room — `spec.md` §13.3, ROADMAP 4.3.
 *
 * ⚠ **Against the REAL store, not a fake one.** The claims here are all about how
 * syncing interacts with undo, with the engine's recompute, and with A5 — and a fake
 * store would be a fake of exactly the thing under test. `demoSheet` is the fixture,
 * with the usual caveat: it cannot exercise criticality or slack, and nothing here
 * needs it to.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { createSheetBridge } from "./bridge";
import { diffCells, diffSheet } from "./diff";
import { SheetTransport, type SocketLike } from "./transport";
import { isDerivedColumn } from "../model/column";
import type { SheetOp } from "../model/wire";
import type { ColumnId, RowId, Sheet } from "../model";

const SHEET = "sht_test";

class FakeSocket implements SocketLike {
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {
    this.onclose?.();
  }
  ops(): SheetOp[] {
    return this.sent.filter((m) => m.t === "sheetOp").flatMap((m) => m.ops as SheetOp[]);
  }
}

function wired() {
  // ⚠ The store's sheet id must EQUAL the id the bridge is bound to, because that is
  // what production does — `connect({ sheetId: sheet.id })`. The harness used to pass
  // a constant that matched nothing, which is why the bridge's "am I still looking at
  // that programme?" guard had no test to break.
  useSheetStore.getState().setSheet({ ...demoSheet(), id: SHEET as unknown as Sheet["id"] });
  const socket = new FakeSocket();
  const bridge = createSheetBridge(useSheetStore, SHEET);
  const transport = new SheetTransport({
    url: "ws://x",
    room: "project:p1",
    clientId: "ME",
    token: "",
    author: "me",
    name: "Me",
    color: "#f00",
    apply: bridge.apply,
    connect: () => socket,
    schedule: () => {},
  });
  transport.open();
  socket.onopen?.();
  const detach = bridge.attach(transport);
  const s = useSheetStore.getState();
  const rowId = s.sheet.rows[0]!.id;
  const nameCol = s.sheet.columns[0]!.id;
  const derivedCol = s.sheet.columns.find((c) => isDerivedColumn(c))!.id;
  return { socket, transport, bridge, detach, rowId, nameCol, derivedCol };
}

const store = () => useSheetStore.getState();

// ---------------------------------------------------------------------------
// The control — the fixture can tell the two column kinds apart
// ---------------------------------------------------------------------------

test("the fixture has both an authored and a derived column, or A5 below proves nothing", () => {
  const sheet = demoSheet();
  assert.equal(isDerivedColumn(sheet.columns[0]!), false);
  assert.ok(sheet.columns.some((c) => isDerivedColumn(c)));
});

// ---------------------------------------------------------------------------
// Outbound
// ---------------------------------------------------------------------------

test("a local cell edit reaches the wire", () => {
  const { socket, rowId, nameCol, detach } = wired();
  store().setCell(rowId, nameCol, "Excavate footings");
  const ops = socket.ops();
  assert.equal(ops.length, 1);
  assert.equal(ops[0]!.kind === "cell" && ops[0]!.value, "Excavate footings");
  detach();
});

test("⚠ UNDO emits an op too — otherwise this client and the room diverge silently", () => {
  // The reason every commit is diffed rather than only the edit methods. Undo
  // restores a whole previous sheet; a client that emitted nothing would show the
  // old value while the room held the new one, and §13.3's first requirement is
  // that loss is never silent.
  const { socket, rowId, nameCol, detach } = wired();
  store().setCell(rowId, nameCol, "first");
  store().undo();
  const ops = socket.ops();
  assert.equal(ops.length, 2, "the undo did not reach the room");
  assert.notEqual(ops[1]!.kind === "cell" && ops[1]!.value, "first");
  detach();
});

test("⚠ A5 — editing a DERIVED column emits nothing", () => {
  // Third gate on the same rule: the diff skips it, `validateCellOp` refuses it, and
  // the room refuses it. This one exists so a recalculation does not produce a diff
  // the size of the schedule on every keystroke.
  const { socket, rowId, derivedCol, detach } = wired();
  store().setCell(rowId, derivedCol, "2026-01-05");
  assert.deepEqual(socket.ops(), []);
  detach();
});

test("a commit that changes nothing emits nothing", () => {
  const { socket, rowId, nameCol, detach } = wired();
  const current = store().sheet.rows[0]!.cells[nameCol] ?? null;
  store().setCell(rowId, nameCol, current);
  assert.deepEqual(socket.ops(), []);
  detach();
});

test("detaching stops the emission", () => {
  const { socket, rowId, nameCol, detach } = wired();
  detach();
  store().setCell(rowId, nameCol, "after detach");
  assert.deepEqual(socket.ops(), []);
});

// ---------------------------------------------------------------------------
// Inbound
// ---------------------------------------------------------------------------

const remoteCell = (rowId: string, columnId: string, value: unknown, ts: number): SheetOp => ({
  kind: "cell",
  sheetId: SHEET,
  rowId,
  columnId,
  value: value as string,
  ts,
  author: "sam",
});

test("a remote cell lands in the store", () => {
  const { bridge, rowId, nameCol, detach } = wired();
  bridge.apply(remoteCell(rowId, nameCol, "theirs", 100));
  assert.equal(store().sheet.rows[0]!.cells[nameCol], "theirs");
  detach();
});

test("⚠ a remote cell is NOT echoed back to the room", () => {
  // Without the guard the subscription sees the change, diffs it, and sends it
  // straight back — an endless round trip between two clients each returning the
  // other's edit. ⚠ The first draft had the applier and the subscription in separate
  // functions, so the flag they were meant to share did nothing.
  const { socket, bridge, rowId, nameCol, detach } = wired();
  bridge.apply(remoteCell(rowId, nameCol, "theirs", 100));
  assert.deepEqual(socket.ops(), [], "the client echoed a remote edit");
  detach();
});

test("⚠ a remote cell does NOT land on this person's undo stack", () => {
  // `Ctrl+Z` must never revert a colleague's edit. It is not this person's action,
  // so it is neither undoable by them nor allowed to bury what is.
  const { bridge, rowId, nameCol, detach } = wired();
  const original = store().sheet.rows[0]!.cells[nameCol];
  store().setCell(rowId, nameCol, "mine");
  bridge.apply(remoteCell(rowId, nameCol, "theirs", 100));
  store().undo();
  // ⚠ Assert the ORIGINAL, not merely "not theirs". A mutation that pushed the
  // remote apply onto `past` left undo restoring "mine" — which is not "theirs", so
  // the weaker assertion passed over exactly the bug this test is named for. One
  // undo must step back over this person's own edit, not over the colleague's.
  assert.equal(
    store().sheet.rows[0]!.cells[nameCol],
    original,
    "undo did not step back over this person's own edit — the remote apply is on their stack",
  );
  detach();
});

test("⚠ emission resumes after an apply — the guard is not sticky", () => {
  const { socket, bridge, rowId, nameCol, detach } = wired();
  bridge.apply(remoteCell(rowId, nameCol, "theirs", 100));
  store().setCell(rowId, nameCol, "mine after");
  assert.equal(socket.ops().length, 1, "the client stopped emitting after a remote apply");
  detach();
});

test("⚠ a remote cell for an UNKNOWN row is dropped, not materialised", () => {
  // A permission-filtered reader holds twelve of four hundred rows, so an op naming
  // a row this client does not have is ordinary. Creating one from a cell op would
  // invent a row with no parent, no position and no other cells.
  const { bridge, nameCol, detach } = wired();
  const before = store().sheet.rows.length;
  bridge.apply(remoteCell("row_not_here", nameCol, "ghost", 100));
  assert.equal(store().sheet.rows.length, before);
  detach();
});

test("a remote op for ANOTHER sheet is ignored", () => {
  const { bridge, rowId, nameCol, detach } = wired();
  const before = store().sheet.rows[0]!.cells[nameCol];
  bridge.apply({ ...remoteCell(rowId, nameCol, "elsewhere", 100), sheetId: "sht_other" });
  assert.equal(store().sheet.rows[0]!.cells[nameCol], before);
  detach();
});

test("a remote ROW op lands — it used to be dropped, and D14 is why it can", () => {
  // ⚠ This test previously asserted the OPPOSITE, and correctly: Sequence's `Row` had
  // no order key, the wire's `RowOp` carried one, and inventing a position would put
  // a colleague's new row somewhere it is not. The model grew the key; the reason to
  // ignore the op went with it. Kept rather than deleted so the reversal is visible.
  const { bridge, detach } = wired();
  const before = store().sheet.rows.length;
  bridge.apply({ kind: "row", sheetId: SHEET, rowId: "row_new", parentId: null, order: "m", ts: 1, author: "sam" });
  assert.equal(store().sheet.rows.length, before + 1);
  assert.equal(store().sheet.rows.find((r) => r.id === "row_new")?.order, "m");
  detach();
});

test("a row op for ANOTHER sheet is still ignored, guard and all", () => {
  const { bridge, detach } = wired();
  const before = store().sheet.rows.length;
  bridge.apply({ kind: "row", sheetId: "sht_elsewhere", rowId: "row_x", parentId: null, order: "m", ts: 1, author: "sam" });
  assert.equal(store().sheet.rows.length, before);
  detach();
});

test("⚠ a remote rowDelete removes the row AND its children", () => {
  const { bridge, detach } = wired();
  const parent = store().sheet.rows.find((r) => store().sheet.rows.some((c) => c.parentId === r.id))!;
  const doomed = store().sheet.rows.filter((r) => r.id === parent.id || r.parentId === parent.id).length;
  assert.ok(doomed > 1, "the fixture has no subtree — it proves nothing");
  const before = store().sheet.rows.length;
  bridge.apply({ kind: "rowDelete", sheetId: SHEET, rowId: parent.id, ts: 1, author: "sam" });
  assert.equal(store().sheet.rows.length, before - doomed);
  detach();
});

test("⚠ a remote edit recomputes the schedule", () => {
  // Skipping the recompute would leave this client showing dates derived from a
  // duration somebody else has already changed — right value, wrong everything else.
  const { bridge, detach } = wired();
  // ⚠ **A LEAF, not `rows[0]`.** `demoSheet`'s first row is the summary, whose
  // duration is derived from its children — writing its duration cell changes
  // nothing, and the first version of this test read that as "the engine did not
  // run". The fixture caveat in HANDOFF, hit again.
  const parents = new Set(store().sheet.rows.map((r) => r.parentId).filter(Boolean));
  const rowId = store().sheet.rows.find((r) => !parents.has(r.id))!.id;
  const durCol = store().sheet.columns.find((c) => c.system === "duration")!.id;
  // ⚠ Read the TASK, not `JSON.stringify(derived)` — `derived.tasks` is a `Map`,
  // which stringifies to `{}`, so the first version of this test compared two
  // identical blanks and passed over an engine that had not run at all.
  // ⚠ `derived` is nullable (no schedule yet); the assertion below is what proves
  // this fixture has one, so the non-null read is checked rather than assumed.
  const finishOf = () => store().derived!.tasks.get(rowId)?.finish;
  const before = finishOf();
  assert.ok(before !== undefined, "the fixture produced no schedule — nothing below would mean anything");
  bridge.apply(remoteCell(rowId, durCol, "17d", 100));
  assert.notEqual(finishOf(), before, "the engine did not re-run after a remote edit");
  detach();
});

// ---------------------------------------------------------------------------
// The diff itself
// ---------------------------------------------------------------------------

test("⚠ an absent cell and an explicit null are the same value", () => {
  // Otherwise clearing a cell and deleting its key race as two different writes.
  const a = demoSheet();
  const rowId = a.rows[0]!.id;
  const col = a.columns[0]!.id;
  const withNull = {
    ...a,
    rows: a.rows.map((r) => (r.id === rowId ? { ...r, cells: { ...r.cells, [col]: null } } : r)),
  };
  const withAbsent = {
    ...a,
    rows: a.rows.map((r) => {
      if (r.id !== rowId) return r;
      const cells = { ...r.cells };
      delete cells[col];
      return { ...r, cells };
    }),
  };
  assert.deepEqual(diffCells(withNull, withAbsent), []);
  assert.deepEqual(diffCells(withAbsent, withNull), []);
});

test("⚠ a multi-select is compared by CONTENT, not identity", () => {
  // A rebuilt array with the same tags is the same value; comparing by reference
  // would emit an op every time a recompute happened to construct a new one.
  const a = demoSheet();
  const rowId = a.rows[0]!.id as RowId;
  const col = a.columns[0]!.id as ColumnId;
  const tag = (v: string[]) => ({
    ...a,
    rows: a.rows.map((r) => (r.id === rowId ? { ...r, cells: { ...r.cells, [col]: v } } : r)),
  });
  assert.deepEqual(diffCells(tag(["x", "y"]), tag(["x", "y"])), []);
  assert.equal(diffCells(tag(["x", "y"]), tag(["y", "x"])).length, 1, "order is a change");
});

test("⚠ a NEW row contributes both a row op and its cells, in that order", () => {
  // ⚠ This test used to assert that a new row contributed NO cell ops, and that was
  // right while `diff.ts` emitted no row ops: a cell naming a row the room has never
  // heard of is dropped on arrival, so sending them was worse than useless. Now the
  // row op goes first and they land — so the assertion inverts, and what has to be
  // pinned instead is the ORDERING.
  const a = demoSheet();
  const b = {
    ...a,
    rows: [
      ...a.rows,
      {
        id: "row_brand_new" as RowId,
        parentId: null,
        order: "z",
        cells: { [a.columns[0]!.id]: "new" },
      },
    ],
  };
  const diff = diffSheet(a, b);
  assert.deepEqual(diff.rows, [{ rowId: "row_brand_new", parentId: null, order: "z" }]);
  // `previous` is what the cell held before — nothing, for a new row (§15.4 reads it; it never travels).
  assert.deepEqual(diff.cells, [{ rowId: "row_brand_new", columnId: a.columns[0]!.id, value: "new", previous: null }]);
  assert.deepEqual(diff.deletes, []);
});

test("a row that only changed a CELL produces no row op", () => {
  // ⚠ A row op per commit would re-assert a position nobody moved, and under LWW
  // that is a write — it would beat a colleague's older, real move.
  const a = demoSheet();
  const nameCol = a.columns[0]!.id;
  const b = {
    ...a,
    rows: a.rows.map((r, i) => (i === 1 ? { ...r, cells: { ...r.cells, [nameCol]: "Renamed" } } : r)),
  };
  const diff = diffSheet(a, b);
  assert.deepEqual(diff.rows, []);
  assert.equal(diff.cells.length, 1);
});

test("a re-parent and a re-key are each one row op", () => {
  const a = demoSheet();
  const moved = { ...a, rows: a.rows.map((r, i) => (i === 2 ? { ...r, parentId: null } : r)) };
  assert.deepEqual(diffSheet(a, moved).rows.map((r) => r.rowId), [a.rows[2]!.id]);
  const rekeyed = { ...a, rows: a.rows.map((r, i) => (i === 3 ? { ...r, order: "zz" } : r)) };
  assert.deepEqual(diffSheet(a, rekeyed).rows, [
    { rowId: a.rows[3]!.id, parentId: a.rows[3]!.parentId, order: "zz" },
  ]);
});

test("⚠ a deleted subtree produces a tombstone for every row in it", () => {
  const a = demoSheet();
  const parent = a.rows.find((r) => a.rows.some((c) => c.parentId === r.id))!;
  const doomed = a.rows.filter((r) => r.id === parent.id || r.parentId === parent.id).map((r) => r.id);
  assert.ok(doomed.length > 1, "the fixture has no subtree — it proves nothing");
  const b = { ...a, rows: a.rows.filter((r) => !doomed.includes(r.id)) };
  assert.deepEqual(new Set(diffSheet(a, b).deletes), new Set(doomed));
});

test("a row that vanished contributes no cell ops either", () => {
  // Deleting a row is a `rowDelete`. Emitting a null per cell would tell the room
  // somebody CLEARED thirty cells, which is a different event in §13.4's history.
  const a = demoSheet();
  const b = { ...a, rows: a.rows.slice(1) };
  assert.deepEqual(diffCells(a, b), []);
});

// ---------------------------------------------------------------------------
// Outbound structure — D14, the last clause of §13.3
// ---------------------------------------------------------------------------

test("⚠ a new row reaches the wire as a ROW op, before any of its cells", () => {
  // The ordering is the whole point: a cell naming a row the receiver has never
  // heard of is dropped, so cells-first would put a blank task on every screen.
  const { socket, nameCol, detach } = wired();
  const id = store().addRow();
  store().setCell(id, nameCol, "Snagging");
  const ops = socket.ops();
  const first = ops.findIndex((o) => o.kind === "row" && o.rowId === id);
  const cellAt = ops.findIndex((o) => o.kind === "cell" && o.rowId === id);
  assert.ok(first >= 0, "no row op was emitted for a new row");
  assert.ok(cellAt > first, "a cell for the new row was sent before the row itself");
  detach();
});

test("⚠ a paste emits its rows and their cells in one commit, rows first", () => {
  const { socket, nameCol, detach } = wired();
  const anchor = store().sheet.rows[store().sheet.rows.length - 1]!.id;
  store().pasteAt("Snagging\nHandover\nDefects", anchor, nameCol);
  const ops = socket.ops();
  const lastRow = ops.map((o) => o.kind).lastIndexOf("row");
  const firstCell = ops.map((o) => o.kind).indexOf("cell");
  assert.ok(lastRow >= 0 && firstCell >= 0, "a paste emitted no structure or no cells");
  assert.ok(lastRow < firstCell, "cells were interleaved before the rows they belong to");
  detach();
});

test("deleting a row emits a tombstone per row, and nothing else", () => {
  const { socket, detach } = wired();
  const parent = store().sheet.rows.find((r) => store().sheet.rows.some((c) => c.parentId === r.id))!;
  const expected = store().sheet.rows.filter((r) => r.id === parent.id || r.parentId === parent.id).length;
  store().deleteRows([parent.id]);
  const ops = socket.ops();
  assert.equal(ops.filter((o) => o.kind === "rowDelete").length, expected);
  assert.equal(ops.filter((o) => o.kind === "cell").length, 0, "a deleted row emitted cell edits");
  detach();
});

test("⚠ an op that ARRIVED is not echoed back as a local edit", () => {
  // The echo guard, on the new path. Applying a remote row changes the store, the
  // subscription fires, and without the guard the diff would send it straight back —
  // two clients politely returning each other's rows forever.
  const { socket, bridge, detach } = wired();
  bridge.apply({ kind: "row", sheetId: SHEET, rowId: "row_theirs", parentId: null, order: "zz", ts: 9, author: "sam" });
  assert.equal(socket.ops().filter((o) => "rowId" in o && o.rowId === "row_theirs").length, 0, "the row was echoed");
  bridge.apply({ kind: "rowDelete", sheetId: SHEET, rowId: "row_theirs", ts: 10, author: "sam" });
  assert.equal(socket.ops().filter((o) => "rowId" in o && o.rowId === "row_theirs").length, 0, "the delete was echoed");
  detach();
});

test("⚠ a MOVE emits a row op and no cell ops", () => {
  // Reordering is structure. A move that emitted cells would rewrite values nobody
  // touched, and under LWW it would beat a colleague's real edit to the same cell.
  const { socket, detach } = wired();
  const rows = store().sheet.rows;
  const leaf = rows.find((r) => r.parentId !== null && !rows.some((c) => c.parentId === r.id))!;
  store().moveRow(leaf.id, 1);
  const ops = socket.ops();
  assert.ok(ops.length > 0, "moving a row emitted nothing at all");
  assert.equal(ops.filter((o) => o.kind === "cell").length, 0);
  assert.ok(ops.every((o) => o.kind === "row"));
  detach();
});

// ---------------------------------------------------------------------------
// ⚠⚠ Opening a file while CONNECTED — found 2026-08-01, and it destroyed the room
// ---------------------------------------------------------------------------

test("⚠⚠ opening a different programme emits NOTHING to the room it left", () => {
  // `sheetStore.open()` replaces `sheet` wholesale and knows nothing about
  // collaboration, so the subscription saw one enormous commit — and `diffRows`
  // tombstones every row of `prev` that is absent from `next`. Before the guard this
  // sent "delete all of them" into the SHARED programme, for everybody.
  const h = wired();
  const shared = store().sheet.rows.length;
  assert.ok(shared > 0, "the control — the connected programme has rows to lose");
  h.socket.sent.length = 0;

  // A real `open()` brings the FILE's own sheet id, not the connected one.
  useSheetStore.setState({ sheet: demoSheet() });

  const ops = h.socket.ops();
  assert.deepEqual(
    ops.filter((o) => o.kind === "rowDelete"),
    [],
    "opening a file tombstoned rows in the shared programme",
  );
  assert.deepEqual(ops, [], "and it must send nothing at all, not merely no deletes");
  h.detach();
});

test("⚠⚠ a colleague's op is not written into the programme the user has since opened", () => {
  // The inbound half of the same bug. `apply` refused an op for ANOTHER sheet and had
  // nothing to say about an op for THIS sheet arriving at a store that had moved on —
  // so a colleague's rows landed in the opened file, and were saved into it.
  const h = wired();
  useSheetStore.setState({ sheet: demoSheet() });
  const before = store().sheet.rows.length;

  h.bridge.apply({
    kind: "row",
    sheetId: SHEET,
    rowId: "row_from_the_room" as RowId,
    parentId: null,
    order: "zz",
    ts: 99,
    author: "sam",
  });
  assert.equal(store().sheet.rows.length, before, "a colleague's row was written into the opened file");
  assert.equal(
    store().sheet.rows.some((r) => r.id === ("row_from_the_room" as RowId)),
    false,
  );
  h.detach();
});

test("⚠⚠ hydration is refused too, for the same reason and in bulk", () => {
  const h = wired();
  useSheetStore.setState({ sheet: demoSheet() });
  const before = store().sheet.rows.length;
  h.bridge.hydrate({
    rows: [{ kind: "row", sheetId: SHEET, rowId: "row_joined", parentId: null, order: "a0", ts: 1, author: "sam" }],
    cells: [],
  });
  assert.equal(store().sheet.rows.length, before, "a joiner's slice was merged into the wrong programme");
  h.detach();
});

test("⚠ THE CONTROL — an ordinary edit to the CONNECTED programme still syncs", () => {
  // Without this, a guard that simply never emitted would pass all three above. The
  // check is on the sheet ID, not object identity, precisely so that an edit, an undo
  // and a recompute — each of which makes a new `sheet` object — keep working.
  const h = wired();
  h.socket.sent.length = 0;
  useSheetStore.getState().setCell(h.rowId, h.nameCol, "Excavate to formation");
  assert.ok(h.socket.ops().length > 0, "the guard silenced a legitimate edit");
  h.detach();
});
