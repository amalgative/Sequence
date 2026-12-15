/**
 * Columns in a shared room — the `column` op (wire 1.3.0, ruled 2026-10-19: "Add a column op in 0.6.5").
 *
 * The claims: adding a column sends ONE op with its shared definition, in a frame of its own AHEAD of
 * the cells written to it; a retype, a formula and a move are sent, a width drag and a hide are not;
 * a move sends only the column that moved; undoing an add sends a delete. A colleague's column lands
 * where its `after` says, keeps this person's width and hidden, shows values that arrived before it,
 * is not echoed and is not an undo step — and no later Undo here can delete it. A later write wins;
 * a delete is not resurrected by an older add, takes the values with it, and keeps a late cell out.
 * The engine's columns are not created, deleted or retyped from the room. A joiner gets the room's
 * columns before its cells. Inside a scenario, columns stay local. Adopt's new columns now reach a
 * colleague as columns.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { liveSheet, useSheetStore } from "../store/sheetStore";
import { appendRow, createColumn, createScheduleSheet } from "../model/factory";
import { forkScenario } from "../model/scenario";
import { newId } from "../model/ids";
import { createSheetBridge, type StoreLike } from "./bridge";
import { diffColumns } from "./diff";
import { anchorOrder, SheetTransport, type SocketLike } from "./transport";
import { SheetSyncClient } from "./client";
import {
  ColumnOpSchema,
  entityKey,
  partitionOps,
  SheetOpSchema,
  validateColumnOp,
  type ColumnOp,
  type SheetOp,
} from "../model/wire";
import { applyColumnChange, canonical, fromWireColumn, toWireColumn } from "../model/columnSync";
import type { Column, ColumnId, Row, RowId, Sheet } from "../model";

const SHEET = "sht_columns";
const SCN = "scn_recovery000000000000001";
const store = () => useSheetStore.getState();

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
  frames(): SheetOp[][] {
    return this.sent.filter((m) => m.t === "sheetOp").map((m) => m.ops as SheetOp[]);
  }
  ops(): SheetOp[] {
    return this.frames().flat();
  }
}

/** Dig 5d → Pour 3d with a live "Notes" column after Duration; one scenario forked from it. */
function wired(open = true) {
  const base = createScheduleSheet();
  const name = base.columns[0]!.id as string;
  const dur = base.columns.find((c) => c.system === "duration")!.id as string;
  const notes = createColumn("Notes", "text");
  const at = base.columns.findIndex((c) => c.id === dur);
  const columns = [...base.columns.slice(0, at + 1), notes, ...base.columns.slice(at + 1)];
  const rows: Row[] = [];
  const dig = appendRow(rows, { [name]: "Dig", [dur]: "5d", [notes.id]: "dig note" });
  rows.push(dig);
  const pour = appendRow(rows, { [name]: "Pour", [dur]: "3d" });
  rows.push(pour);
  const sheet: Sheet = { ...base, id: SHEET as unknown as Sheet["id"], columns, rows, schedule: { ...base.schedule, projectStart: "2026-11-02" } };
  store().setSheet({ ...sheet, scenarios: [forkScenario(sheet, { id: SCN, name: "Recovery", createdAt: "2026-10-19T00:00:00Z" })] });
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
    // As `collabStore` wires it: the welcome's rows and cells go to the bridge.
    onHydrate: (id, state) => {
      if (id === SHEET) bridge.hydrate(state);
    },
    connect: () => socket,
    schedule: () => {},
  });
  const detach = bridge.attach(transport);
  if (open) {
    transport.open();
    socket.onopen?.();
  }
  return { socket, transport, bridge, detach, dig: dig.id as RowId, pour: pour.id as RowId, name, dur, notes: notes.id as string };
}

const remote = (socket: FakeSocket, ...ops: SheetOp[]) =>
  socket.onmessage?.({ data: JSON.stringify({ t: "sheetOp", ops, from: "them", clock: Math.max(...ops.map((o) => o.ts)) }) });

const columnOp = (columnId: string, value: Record<string, unknown> | null, ts: number, after?: string | null, author = "them"): ColumnOp => ({
  kind: "column",
  sheetId: SHEET,
  columnId,
  value,
  ...(after !== undefined ? { after } : {}),
  ts,
  author,
});

const cellOp = (rowId: string, columnId: string, value: string, ts: number): SheetOp => ({
  kind: "cell",
  sheetId: SHEET,
  rowId,
  columnId,
  value,
  ts,
  author: "them",
});

const ids = () => store().sheet.columns.map((c) => c.id as string);
const col = (id: string) => store().sheet.columns.find((c) => c.id === id);
const cellOf = (rowId: string, columnId: string) => store().sheet.rows.find((r) => r.id === rowId)!.cells[columnId];
const sentSince = (socket: FakeSocket, mark: number) => socket.frames().slice(mark);

/** Silence and capture `console.warn` for a block. */
function warnings(run: () => void): string[] {
  const warn = console.warn;
  const said: string[] = [];
  console.warn = (m: string) => void said.push(m);
  try {
    run();
  } finally {
    console.warn = warn;
  }
  return said;
}

// ── Sending ─────────────────────────────────────────────────────────────────────────────────────

test("⛔ Insert ▸ Column sends ONE column op — its shared definition, no width, no id — placed after its neighbour", () => {
  const w = wired();
  try {
    const mark = w.socket.frames().length;
    const crew = store().addColumn("Pour crew", "text", w.dur as ColumnId)!;
    const frames = sentSince(w.socket, mark);
    assert.equal(frames.length, 1, `one frame for one new column: ${JSON.stringify(frames)}`);
    assert.equal(frames[0]!.length, 1);
    const op = frames[0]![0]!;
    assert.ok(op.kind === "column", `expected a column op, got ${op.kind}`);
    assert.equal(op.columnId, crew);
    assert.equal(op.after, w.dur, "placed after the column it was inserted after");
    assert.equal(op.value?.name, "Pour crew");
    assert.equal(op.value?.type, "text");
    for (const k of ["id", "width", "hidden"]) assert.equal(k in (op.value ?? {}), false, `${k} travelled`);
    assert.ok(SheetOpSchema.safeParse(op).success, "a valid wire op");
  } finally {
    w.detach();
  }
});

test("⛔ the column frame goes AHEAD of the cells written to it — Adopt's new column reaches a colleague as a column", () => {
  const w = wired();
  try {
    store().editScenario(SCN);
    const crew = store().addColumn("Pour crew", "text", w.dur as ColumnId)!;
    store().setCell(w.dig, crew, "Crew A");
    store().stopEditingScenario();
    const mark = w.socket.frames().length;
    assert.deepEqual(store().adoptScenario(SCN), [crew]);
    const frames = sentSince(w.socket, mark);
    const columnFrame = frames.findIndex((f) => f.some((op) => op.kind === "column" && op.columnId === crew));
    const cellFrame = frames.findIndex((f) => f.some((op) => op.kind === "cell" && op.columnId === crew));
    assert.ok(columnFrame >= 0, `Adopt's new column never reached the room as a column: ${JSON.stringify(frames)}`);
    assert.ok(cellFrame >= 0, "the control: its values were sent");
    assert.ok(columnFrame < cellFrame, "the column must arrive before its cells");
    assert.ok(frames[columnFrame]!.every((op) => op.kind === "column"), "a column frame holds nothing else");
  } finally {
    w.detach();
  }
});

test("⛔ queued offline, the column still goes FIRST on reconnect, in a frame holding only columns", () => {
  const w = wired(false);
  try {
    const crew = store().addColumn("Pour crew", "text", w.dur as ColumnId)!;
    store().setCell(w.dig, crew, "Crew A");
    w.transport.open();
    w.socket.onopen?.();
    // §15.4: the backlog waits for the handshake's pong — the room has accepted the hello.
    w.socket.onmessage?.({ data: JSON.stringify({ t: "pong" }) });
    const frames = w.socket.frames();
    assert.ok(frames[0]!.length > 0 && frames[0]!.every((op) => op.kind === "column"), JSON.stringify(frames));
    assert.ok(frames.slice(1).some((f) => f.some((op) => op.kind === "cell" && op.columnId === crew)));
  } finally {
    w.detach();
  }
});

test("⛔ a retype and a column formula are sent; a width drag and a hide are NOT — those are each person's own", () => {
  const w = wired();
  try {
    let mark = w.socket.frames().length;
    store().setColumnWidth(w.notes as ColumnId, 333);
    store().setColumnHidden(w.notes as ColumnId, true);
    assert.deepEqual(sentSince(w.socket, mark).flat().filter((op) => op.kind === "column"), [], "a view preference went to the room");
    mark = w.socket.frames().length;
    store().convertColumnType(w.notes as ColumnId, "number");
    const retype = sentSince(w.socket, mark).flat().filter((op) => op.kind === "column");
    assert.equal(retype.length, 1);
    assert.ok(retype[0]!.kind === "column" && retype[0]!.value?.type === "number");
    mark = w.socket.frames().length;
    store().setColumnFormula(w.notes as ColumnId, "=1+1");
    const formula = sentSince(w.socket, mark).flat().filter((op) => op.kind === "column");
    assert.ok(formula.length === 1 && formula[0]!.kind === "column" && formula[0]!.value?.formula === "=1+1");
  } finally {
    w.detach();
  }
});

test("⛔ a move sends ONLY the column that moved, with where it now sits", () => {
  const w = wired();
  try {
    const mark = w.socket.frames().length;
    store().moveColumn(w.notes as ColumnId, 1);
    const sent = sentSince(w.socket, mark).flat().filter((op) => op.kind === "column");
    assert.equal(sent.length, 1, `the columns it shifted were sent too: ${JSON.stringify(sent.map((o) => o.kind === "column" && o.columnId))}`);
    assert.ok(sent[0]!.kind === "column" && sent[0]!.columnId === w.notes && sent[0]!.after === w.name);
  } finally {
    w.detach();
  }
});

test("⛔ undoing an added column tells the room it is gone — a `null`", () => {
  const w = wired();
  try {
    const crew = store().addColumn("Pour crew", "text", w.dur as ColumnId)!;
    const mark = w.socket.frames().length;
    store().undo();
    const sent = sentSince(w.socket, mark).flat().filter((op) => op.kind === "column");
    assert.deepEqual(sent.map((op) => op.kind === "column" && [op.columnId, op.value]), [[crew, null]]);
  } finally {
    w.detach();
  }
});

test("diffColumns: an insert in the middle sends the new column only; system columns are never created or deleted", () => {
  const sheet = createScheduleSheet();
  const extra = createColumn("Extra", "text");
  const middle = { columns: [sheet.columns[0]!, extra, ...sheet.columns.slice(1)] };
  assert.deepEqual(diffColumns(sheet, middle).map((c) => c.columnId), [extra.id]);
  // A system column appearing (`reconcileSystemColumns` mints one per client) or disappearing is not sent.
  const start = sheet.columns.find((c) => c.system === "start")!;
  const without = { columns: sheet.columns.filter((c) => c !== start) };
  assert.deepEqual(diffColumns(sheet, without), [], "a system column's removal was sent");
  assert.deepEqual(diffColumns(without, sheet), [], "a system column's creation was sent");
  // …but moving one is.
  const moved = { columns: [sheet.columns[0]!, start, ...sheet.columns.slice(1).filter((c) => c !== start)] };
  assert.deepEqual(diffColumns(sheet, moved).map((c) => [c.columnId, c.after]), [[start.id, sheet.columns[0]!.id]]);
  // Equal content in new objects is no change.
  assert.deepEqual(diffColumns(sheet, { columns: sheet.columns.map((c) => ({ ...c })) }), []);
});

// ── Receiving ───────────────────────────────────────────────────────────────────────────────────

test("⛔ a colleague's column lands where its `after` says, is not echoed, and is not an undo step", () => {
  const w = wired();
  try {
    const id = newId("column") as string;
    const sentBefore = w.socket.sent.length;
    const past = store().past.length;
    remote(w.socket, columnOp(id, { name: "Pump", type: "text", options: {} }, 50, w.dur));
    assert.equal(col(id)?.name, "Pump");
    assert.equal(ids().indexOf(id), ids().indexOf(w.dur) + 1, "not placed after its anchor");
    assert.equal(w.socket.sent.slice(sentBefore).filter((m) => m.t === "sheetOp").length, 0, "echoed back");
    assert.equal(store().past.length, past, "a colleague's column reached the undo stack");
  } finally {
    w.detach();
  }
});

test("⛔ a value that arrived BEFORE its column shows the moment the column lands", () => {
  const w = wired();
  try {
    const id = newId("column") as string;
    remote(w.socket, cellOp(w.dig, id, "Boom", 40));
    assert.equal(col(id), undefined, "the control: no column yet");
    remote(w.socket, columnOp(id, { name: "Pump", type: "text", options: {} }, 41, w.dur));
    assert.equal(cellOf(w.dig, id), "Boom", "the early value was lost");
  } finally {
    w.detach();
  }
});

test("⛔ a colleague's change keeps THIS person's width and hidden for the column", () => {
  const w = wired();
  try {
    store().setColumnWidth(w.notes as ColumnId, 321);
    store().setColumnHidden(w.notes as ColumnId, true);
    const { width: _w, hidden: _h, ...shared } = toWireColumn(col(w.notes)!) as Record<string, unknown>;
    remote(w.socket, columnOp(w.notes, { ...shared, name: "Site notes", width: 99, hidden: false }, 60, w.dur));
    assert.equal(col(w.notes)?.name, "Site notes", "the rename landed");
    assert.equal(col(w.notes)?.width, 321, "a colleague's width steered this screen");
    assert.equal(col(w.notes)?.hidden, true, "a colleague un-hid a column here");
  } finally {
    w.detach();
  }
});

/** ⚠ Pinned by the 0.6.5 mutation sweep: the undo snapshots a remote change is folded into keep THEIR width. */
test("⛔ …and Undo after a colleague's change still has THIS person's width and hidden for the column", () => {
  const w = wired();
  try {
    store().setColumnWidth(w.notes as ColumnId, 321);
    store().setColumnHidden(w.notes as ColumnId, true);
    store().setCell(w.pour, w.dur as ColumnId, "4d"); // an Undo step taken with the width and hide in place
    const { width: _w, hidden: _h, ...shared } = toWireColumn(col(w.notes)!) as Record<string, unknown>;
    remote(w.socket, columnOp(w.notes, { ...shared, name: "Site notes" }, 60, w.dur));
    store().undo();
    assert.equal(cellOf(w.pour, w.dur), "3d", "control: the Undo took the cell back");
    assert.equal(col(w.notes)?.name, "Site notes", "the colleague's rename is in the snapshot");
    assert.equal(col(w.notes)?.width, 321, "the snapshot took another column's width");
    assert.equal(col(w.notes)?.hidden, true, "the snapshot took another column's hidden");
  } finally {
    w.detach();
  }
});

test("⚠ a value that is not an object is UNREADABLE — for an engine column too, not refused as a system change", () => {
  const w = wired();
  try {
    for (const v of ["Duration", 5, ["a"], true]) {
      assert.equal(store().applyRemoteColumn(w.dur, v as never, undefined), "unreadable", JSON.stringify(v));
    }
    assert.equal(store().applyRemoteColumn(w.dur, null, undefined), "system-column", "control: deleting an engine column IS refused as one");
  } finally {
    w.detach();
  }
});

test("⛔ last writer wins: an OLDER op does not overwrite a newer column", () => {
  const w = wired();
  try {
    const shared = toWireColumn(col(w.notes)!);
    remote(w.socket, columnOp(w.notes, { ...shared, name: "Newer" }, 90, w.dur));
    remote(w.socket, columnOp(w.notes, { ...shared, name: "Older" }, 40, w.dur, "zed"));
    assert.equal(col(w.notes)?.name, "Newer");
  } finally {
    w.detach();
  }
});

test("⛔ a delete takes the values with it, an OLDER add does not bring it back, and a late cell stays out", () => {
  const w = wired();
  try {
    const shared = toWireColumn(col(w.notes)!);
    assert.equal(cellOf(w.dig, w.notes), "dig note", "the control: it has a value");
    remote(w.socket, columnOp(w.notes, null, 50));
    assert.equal(col(w.notes), undefined, "the delete did not land");
    assert.equal(w.notes in store().sheet.rows.find((r) => r.id === w.dig)!.cells, false, "the values stayed behind");
    remote(w.socket, columnOp(w.notes, { ...shared, name: "Notes" }, 40, w.dur, "zed"));
    assert.equal(col(w.notes), undefined, "an older add resurrected a newer delete");
    remote(w.socket, cellOp(w.pour, w.notes, "late", 45));
    assert.equal(w.notes in store().sheet.rows.find((r) => r.id === w.pour)!.cells, false, "a late cell for a deleted column was kept");
    // The control: a NEWER add does bring it back.
    remote(w.socket, columnOp(w.notes, { ...shared, name: "Notes again" }, 70, w.dur));
    assert.equal(col(w.notes)?.name, "Notes again");
  } finally {
    w.detach();
  }
});

test("⛔ Redo of this person's own add brings the column back for colleagues' values too", () => {
  const w = wired();
  try {
    const crew = store().addColumn("Pour crew", "text", w.dur as ColumnId)!;
    store().undo(); // sent as a delete
    const mark = w.socket.frames().length;
    store().redo(); // sent as an add again
    assert.ok(sentSince(w.socket, mark).flat().some((op) => op.kind === "column" && op.columnId === crew && op.value !== null), "the re-add was not sent");
    remote(w.socket, cellOp(w.dig, crew, "Crew A", 900));
    assert.equal(cellOf(w.dig, crew), "Crew A", "a colleague's value for the re-added column was dropped as if it were still deleted");
  } finally {
    w.detach();
  }
});

test("⛔ Undo here cannot delete a colleague's column — and sends no delete to the room", () => {
  const w = wired();
  try {
    store().setCell(w.dig, w.name as ColumnId, "Dig deeper"); // this person's own step
    const id = newId("column") as string;
    remote(w.socket, columnOp(id, { name: "Pump", type: "text", options: {} }, 50, w.dur));
    const mark = w.socket.frames().length;
    store().undo();
    assert.equal(cellOf(w.dig, w.name), "Dig", "the control: Undo took this person's own edit back");
    assert.ok(col(id), "Undo deleted a colleague's column");
    assert.deepEqual(sentSince(w.socket, mark).flat().filter((op) => op.kind === "column"), [], "Undo sent a column op");
    store().redo();
    assert.ok(col(id), "Redo deleted a colleague's column");
  } finally {
    w.detach();
  }
});

test("⛔ …and Undo of this person's OWN add still removes it after a colleague renamed it", () => {
  const w = wired();
  try {
    const crew = store().addColumn("Pour crew", "text", w.dur as ColumnId)!;
    const shared = toWireColumn(col(crew)!);
    remote(w.socket, columnOp(crew, { ...shared, name: "Crew" }, 500, w.dur));
    assert.equal(col(crew)?.name, "Crew");
    store().undo();
    assert.equal(col(crew), undefined, "the rename pinned this person's own add against their Undo");
  } finally {
    w.detach();
  }
});

test("⛔ the engine's columns are not made, unmade or retyped from the room — and a move of one is", () => {
  const w = wired();
  try {
    const start = store().sheet.columns.find((c) => c.system === "start")!;
    const count = ids().length;
    const said = warnings(() => {
      remote(w.socket, columnOp(newId("column"), { name: "Start 2", type: "date", system: "start", options: {} }, 10));
      remote(w.socket, columnOp(start.id, null, 11));
      remote(w.socket, columnOp(start.id, { ...toWireColumn(start), type: "text" }, 12, w.name));
      remote(w.socket, columnOp(w.notes, { ...toWireColumn(col(w.notes)!), system: "finish" }, 13, w.dur));
    });
    assert.equal(ids().length, count, "a system column was created or deleted from the room");
    assert.equal(col(start.id)?.type, "date", "a system column was retyped from the room");
    assert.equal(col(w.notes)?.system, undefined, "an ordinary column was made a system column");
    assert.equal(said.length, 4, `each refusal is said: ${JSON.stringify(said)}`);
    remote(w.socket, columnOp(start.id, toWireColumn(start), 20, w.name));
    assert.equal(ids()[1], start.id, "the control: moving a system column did not land");
  } finally {
    w.detach();
  }
});

test("⚠ a column value this build cannot read is REFUSED and said — the column is kept", () => {
  const w = wired();
  try {
    const said = warnings(() => remote(w.socket, columnOp(w.notes, { name: "", type: "nonsense" }, 30, w.dur)));
    assert.equal(col(w.notes)?.name, "Notes");
    assert.equal(said.length, 1);
  } finally {
    w.detach();
  }
});

test("⚠ a frame holding a kind this build does not know is ignored WHOLE — how a 1.2.0 peer degrades", () => {
  // What an older build does with a `column` op: its discriminated union does not know the kind, so the
  // whole `sheetOp` frame fails to parse and is dropped. That is why a column frame holds nothing else.
  const w = wired();
  try {
    w.socket.onmessage?.({
      data: JSON.stringify({ t: "sheetOp", ops: [cellOp(w.dig, w.notes, "x", 30), { kind: "futureKind", sheetId: SHEET, ts: 31, author: "them" }], from: "them", clock: 31 }),
    });
    assert.equal(cellOf(w.dig, w.notes), "dig note", "a frame with an unknown kind was half-applied");
  } finally {
    w.detach();
  }
});

// ── A joiner's columns, from the welcome ────────────────────────────────────────────────────────

const welcome = (socket: FakeSocket, sheetState: Record<string, unknown>) =>
  socket.onmessage?.({
    data: JSON.stringify({
      t: "welcome",
      clientId: "ME",
      snapshot: { room: "project:p1", clock: 100, sheet: { [SHEET]: { rows: [], cells: [], derivedColumnIds: [], ...sheetState } } },
      members: [],
      clock: 100,
    }),
  });

test("⛔ a welcome's columns land BEFORE its cells — a deleted column's cells stay out, a new one's show", () => {
  const w = wired();
  try {
    const pump = newId("column") as string;
    const crane = newId("column") as string;
    const sentBefore = w.socket.sent.length;
    welcome(w.socket, {
      // ⚠ Listed crane-first though crane sits after pump: the room keeps no order across columns.
      columns: [
        columnOp(crane, { name: "Crane", type: "text", options: {} }, 31, pump),
        columnOp(pump, { name: "Pump", type: "text", options: {} }, 30, w.dur),
        columnOp(w.notes, null, 32),
      ],
      cells: [cellOp(w.dig, pump, "Boom", 33), cellOp(w.dig, w.notes, "ghost", 34)],
    });
    assert.equal(cellOf(w.dig, pump), "Boom");
    assert.equal(col(w.notes), undefined, "the room's delete did not reach the joiner");
    assert.equal(w.notes in store().sheet.rows.find((r) => r.id === w.dig)!.cells, false, "a deleted column's cell was hydrated");
    const at = ids().indexOf(w.dur);
    assert.deepEqual(ids().slice(at + 1, at + 3), [pump, crane], "the welcome's columns were not placed by their anchors");
    assert.equal(w.socket.sent.slice(sentBefore).filter((m) => m.t === "sheetOp").length, 0, "echoed back");
  } finally {
    w.detach();
  }
});

test("⛔ an OLDER snapshot column does not clobber a later LOCAL change; a welcome without `columns` changes nothing", () => {
  const w = wired();
  try {
    const shared = toWireColumn(col(w.notes)!);
    remote(w.socket, columnOp(w.notes, { ...shared, name: "Room's" }, 40, w.dur));
    const mark = w.socket.frames().length;
    store().convertColumnType(w.notes as ColumnId, "number"); // stamped above 40
    const mine = sentSince(w.socket, mark).flat().find((op) => op.kind === "column")!;
    assert.ok(mine.ts > 40, "the control: the local change is stamped above what it had seen");
    // ⚠ The snapshot entry ties this client's own stamp and loses the tie-break ("a" < "me"), so only
    // the stamp `localColumn` recorded stands between it and the local change.
    welcome(w.socket, { columns: [columnOp(w.notes, { ...shared, name: "Room's" }, mine.ts, w.dur, "a")] });
    assert.equal(col(w.notes)?.type, "number", "an older snapshot entry overwrote a newer local change");
    const before = store().sheet;
    welcome(w.socket, {});
    assert.equal(store().sheet, before, "a welcome with no columns still committed to the sheet");
  } finally {
    w.detach();
  }
});

test("⚠ a welcome's column that does not parse, or names another sheet, is dropped and SAID once; a clean welcome says nothing (0.6.5 mutation sweep)", () => {
  const w = wired();
  const warn = console.warn;
  const said: string[] = [];
  console.warn = (m: string) => void said.push(m);
  try {
    const pump = newId("column") as string;
    const other = newId("column") as string;
    welcome(w.socket, {
      columns: [
        { kind: "column", sheetId: SHEET, columnId: "column_bad" }, // no stamp, no value
        { ...columnOp(other, { name: "Elsewhere", type: "text", options: {} }, 30, w.dur), sheetId: "sht_other" },
        columnOp(pump, { name: "Pump", type: "text", options: {} }, 31, w.dur),
      ],
    });
    assert.equal(col(pump)?.name, "Pump", "the readable one still landed");
    assert.equal(col(other), undefined, "another sheet's column was taken");
    assert.equal(said.length, 1);
    assert.match(said[0]!, /^2 of the room's columns/);
    said.length = 0;
    welcome(w.socket, { columns: [columnOp(pump, { name: "Pump", type: "text", options: {} }, 32, w.dur)] });
    assert.deepEqual(said, [], "a welcome whose every column reads warned anyway");
  } finally {
    console.warn = warn;
    w.detach();
  }
});

test("⚠ a colleague's column placed after a column this sheet has NEVER had goes last — not first (0.6.5 mutation sweep)", () => {
  const w = wired();
  try {
    const pump = newId("column") as string;
    remote(w.socket, columnOp(pump, { name: "Pump", type: "text", options: {} }, 30, "column_never_seen"));
    assert.equal(ids().at(-1), pump, "an unknown anchor is followed back to nothing and read as 'first'");
  } finally {
    w.detach();
  }
});

test("anchorOrder: each column after its anchor when both are in the batch; a cycle is broken, not looped on", () => {
  const op = (id: string, after?: string | null) => columnOp(id, { name: id, type: "text" }, 1, after);
  assert.deepEqual(anchorOrder([op("c", "b"), op("b", "a"), op("a", "x")]).map((o) => o.columnId), ["a", "b", "c"]);
  assert.deepEqual(anchorOrder([op("p", "q"), op("q", "p")]).map((o) => o.columnId).sort(), ["p", "q"]);
});

// ── Scenarios stay local ────────────────────────────────────────────────────────────────────────

test("⛔ a column added, moved or retyped inside a scenario sends NOTHING", () => {
  const w = wired();
  try {
    store().editScenario(SCN);
    const mark = w.socket.frames().length;
    store().addColumn("What-if crew", "text", w.dur as ColumnId);
    store().moveColumn(w.notes as ColumnId, 1);
    store().convertColumnType(w.notes as ColumnId, "number");
    store().stopEditingScenario();
    assert.deepEqual(sentSince(w.socket, mark), [], "a scenario's column reached the room");
  } finally {
    w.detach();
  }
});

test("⛔ a colleague's column while a scenario is open lands on the LIVE schedule, not on the scenario on screen", () => {
  const w = wired();
  try {
    store().editScenario(SCN);
    const id = newId("column") as string;
    remote(w.socket, columnOp(id, { name: "Pump", type: "text", options: {} }, 50, w.dur));
    assert.ok(liveSheet(store()).columns.some((c) => c.id === id), "the live schedule did not take it");
    assert.equal(col(id), undefined, "the scenario on screen took it");
    store().stopEditingScenario();
    assert.ok(col(id), "returning lost it");
    store().undo(); // the live history it came back to must not delete it either
    assert.ok(col(id), "Undo after the visit deleted a colleague's column");
  } finally {
    w.detach();
  }
});

// ── The wire ────────────────────────────────────────────────────────────────────────────────────

test("wire: a column's LWW entity is its own — never a row's or a cell's, even with the same id", () => {
  const c = entityKey(columnOp("x", null, 1));
  assert.deepEqual(c, { scope: SHEET, id: "column:x" });
  assert.notDeepEqual(c, entityKey({ kind: "rowDelete", sheetId: SHEET, rowId: "x", ts: 1, author: "a" }));
  assert.equal(ColumnOpSchema.safeParse({ ...columnOp("x", null, 1), nope: 1 }).success, false, "strict");
  assert.equal(ColumnOpSchema.safeParse({ ...columnOp("x", null, 1), after: "" }).success, false, "an empty anchor is not a column");
});

test("wire: validateColumnOp — system columns refused on create, delete, re-role and retype; ordinary ones pass", () => {
  const sheet = createScheduleSheet();
  const start = sheet.columns.find((c) => c.system === "start")!;
  const plain = sheet.columns[0]!;
  const v = (columnId: string, value: Record<string, unknown> | null) => validateColumnOp({ columnId, value }, sheet.columns);
  assert.deepEqual(v("col_new", { name: "N", type: "text" }), { ok: true });
  assert.deepEqual(v(plain.id, null), { ok: true });
  assert.deepEqual(v("col_gone", null), { ok: true }, "deleting what is not here is a no-op, not a refusal");
  assert.deepEqual(v(start.id, toWireColumn(start)), { ok: true }, "moving or renaming a system column");
  assert.deepEqual(v("col_new", { name: "S", type: "date", system: "start" }), { ok: false, reason: "system-column" });
  assert.deepEqual(v(start.id, null), { ok: false, reason: "system-column" });
  assert.deepEqual(v(start.id, { ...toWireColumn(start), type: "text" }), { ok: false, reason: "system-column" });
  assert.deepEqual(v(start.id, { ...toWireColumn(start), system: undefined }), { ok: false, reason: "system-column" });
  assert.deepEqual(v(plain.id, { ...toWireColumn(plain), system: "finish" }), { ok: false, reason: "system-column" });
  const { accepted, refused } = partitionOps([columnOp("col_new", { name: "N", type: "text" }, 1), columnOp(start.id, null, 2)], sheet.columns);
  assert.equal(accepted.length, 1);
  assert.equal(refused[0]?.reason, "system-column");
});

test("columnSync: from the wire keeps local width/hidden; a delete strips values; a missing anchor puts a new column last", () => {
  const sheet = createScheduleSheet();
  const notes = createColumn("Notes", "text", { width: 210, hidden: true });
  const back = fromWireColumn(notes.id, { ...toWireColumn(notes), width: 5, hidden: false }, notes)!;
  assert.equal(back.width, 210);
  assert.equal(back.hidden, true);
  // A NEW column arrives visible at the default width, whatever its author's screen showed.
  const arrived = fromWireColumn(notes.id, { ...toWireColumn(notes), width: 5, hidden: true })!;
  assert.equal(arrived.width, undefined, "a colleague's width was believed");
  assert.equal(arrived.hidden, undefined, "a colleague's hide was believed");
  assert.equal(fromWireColumn(notes.id, { name: "" }), null, "an unreadable value parses to null");
  const holder = { columns: [...sheet.columns, notes] as Column[], rows: [{ ...sheet.rows[0], cells: { [notes.id]: "v" } }] as unknown as Row[] };
  const gone = applyColumnChange(holder, notes.id, null, undefined);
  assert.equal(gone.columns.some((c) => c.id === notes.id), false);
  assert.equal(notes.id in gone.rows[0]!.cells, false);
  const fresh = createColumn("Fresh", "text");
  assert.equal(applyColumnChange(holder, fresh.id, fresh, "col_nowhere").columns.at(-1)!.id, fresh.id);
  assert.equal(applyColumnChange(holder, fresh.id, fresh, null).columns[0]!.id, fresh.id, "null is first, honestly meant");
  assert.equal(applyColumnChange(holder, notes.id, notes, undefined), holder, "no change is the same object");
});

/** ⚠ Pinned by the 0.6.5 mutation sweep: the column at INDEX 0 is a column like any other here. */
test("columnSync: the FIRST column can be deleted, updated in place (even as an update-only), and stays first", () => {
  const first = createColumn("First", "text");
  const second = createColumn("Second", "text");
  const holder = { columns: [first, second] as Column[], rows: [] as Row[] };
  assert.deepEqual(applyColumnChange(holder, first.id, null, undefined).columns.map((c) => c.id), [second.id], "deleted");
  const renamed = { ...first, name: "First, renamed" };
  const updated = applyColumnChange(holder, first.id, renamed, undefined);
  assert.deepEqual(updated.columns.map((c) => c.name), ["First, renamed", "Second"], "updated where it stands");
  const updateOnly = applyColumnChange(holder, first.id, renamed, undefined, false);
  assert.deepEqual(updateOnly.columns.map((c) => c.name), ["First, renamed", "Second"], "an update-only reaches a column it HAS");
});

test("columnSync canonical: key order does not matter, and a plain value is its own JSON", () => {
  assert.equal(canonical({ b: 1, a: { d: 2, c: 3 } }), canonical({ a: { c: 3, d: 2 }, b: 1 }));
  assert.equal(canonical({ b: 1, a: 2 }), '{"a":2,"b":1}');
  assert.equal(canonical("ab"), '"ab"');
  assert.equal(canonical(7), "7");
});

/**
 * One replica of a sheet: a minimal store behind a REAL bridge and a REAL LWW client, so the whole
 * receive path runs — LWW, the A5 gate, placement and the bridge's memory of deleted columns.
 */
function replica(base: Sheet) {
  let sheet = base;
  const fake: StoreLike = {
    getState: () => ({
      sheet,
      applyRemoteCells: () => {},
      applyRemoteRow: () => {},
      applyRemoteRows: () => {},
      applyRemoteRowDelete: () => {},
      applyRemoteResourceCalendar: () => true,
      applyRemoteRecurrence: () => true,
      applyRemoteColumn: (columnId, value, after) => {
        if (!validateColumnOp({ columnId, value: value as Record<string, unknown> | null }, sheet.columns).ok) return "system-column";
        const column = value === null ? null : fromWireColumn(columnId, value, sheet.columns.find((c) => c.id === columnId));
        if (value !== null && !column) return "unreadable";
        sheet = applyColumnChange(sheet, columnId, column, after);
        return null;
      },
    }),
    subscribe: () => () => {},
  };
  const bridge = createSheetBridge(fake, String(base.id));
  const client = new SheetSyncClient({ author: "x", send: () => {}, apply: bridge.apply });
  return { take: (...ops: ColumnOp[]) => void client.receive(ops), names: () => sheet.columns.map((c) => c.name) };
}

test("⛔ convergence: a move beside a column another person deletes lands in the same place on EVERY screen", () => {
  // P1 deletes "B" while P2 moves "A" to sit after "B". The room relays the move first. Everyone but
  // P1 places A after B and then loses B; P1 applied its own delete first and finds no B to anchor to.
  const base0 = createScheduleSheet();
  const b = createColumn("B", "text");
  const a = createColumn("A", "text");
  const base: Sheet = { ...base0, id: SHEET as unknown as Sheet["id"], columns: [base0.columns[0]!, b, ...base0.columns.slice(1), a] };
  const del = columnOp(b.id, null, 13, undefined, "p1");
  const move = columnOp(a.id, toWireColumn(a), 12, b.id, "p2");
  const p1 = replica(base);
  p1.take(del);
  p1.take(move);
  const p2 = replica(base);
  p2.take(move);
  p2.take(del);
  const observer = replica(base);
  observer.take(move, del);
  assert.deepEqual(p1.names(), observer.names(), "the deleter's screen disagrees about where A is");
  assert.deepEqual(p2.names(), observer.names());
  assert.equal(observer.names()[1], "A", "A should sit where B was");
});

test("⛔ …and the same after this person's OWN delete — an Undo of the column they added", () => {
  const w = wired();
  try {
    const crew = store().addColumn("Pour crew", "text", w.dur as ColumnId)!;
    store().undo(); // this person's delete, sent to the room
    const pump = newId("column") as string;
    remote(w.socket, columnOp(pump, { name: "Pump", type: "text", options: {} }, 50, crew)); // placed by a colleague who still saw crew
    assert.equal(ids().indexOf(pump), ids().indexOf(w.dur) + 1, "a column placed after a deleted one did not land where that one was");
  } finally {
    w.detach();
  }
});

test("convergence: per-column last-writer-wins — the same ops in any order give the same definitions and the same set", () => {
  const base = { ...createScheduleSheet(), id: SHEET as unknown as Sheet["id"] };
  const a = newId("column") as string;
  const b = newId("column") as string;
  const anchor = base.columns[1]!.id as string;
  const ops: ColumnOp[] = [
    columnOp(a, { name: "A1", type: "text", options: {} }, 10, anchor, "p1"),
    columnOp(b, { name: "B", type: "text", options: {} }, 11, anchor, "p2"),
    columnOp(a, { name: "A2", type: "number", options: {} }, 12, anchor, "p2"),
    columnOp(b, null, 13, undefined, "p1"),
    columnOp(b, { name: "B old", type: "text", options: {} }, 9, anchor, "p3"),
  ];
  const run = (order: number[]) => {
    const r = replica(base);
    for (const i of order) r.take(ops[i]!);
    return r.names();
  };
  const one = run([0, 1, 2, 3, 4]);
  assert.deepEqual(run([4, 3, 2, 1, 0]), one);
  assert.deepEqual(run([2, 0, 4, 3, 1]), one);
  assert.equal(one[2], "A2");
  assert.ok(!one.includes("B") && !one.includes("B old"), "a newer delete lost to an older add");
});
