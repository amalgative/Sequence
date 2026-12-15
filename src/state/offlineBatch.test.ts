/**
 * A commit is ONE write of the outbox, and a run of a colleague's edits is ONE change to the schedule
 * (0.6.6 performance pass) — with the REAL sheet store, bridge, transport and collaboration store.
 *
 *   1. Offline, a 1,000-cell paste wrote the whole outbox to disk a thousand times — each a copy of a
 *      growing queue, sorted and serialised (~120 MB of JSON for one paste on a 6,700-row programme).
 *      Now once per commit, and still BEFORE the paste returns: every change is on disk exactly when
 *      it was before (`offlineSync.test.ts`'s crash claims are unchanged and still pass).
 *   2. A frame of colleague's cell edits was one store update — one engine run — per cell, and a
 *      restored queue the same: 1,000 engine runs for a 1,000-cell paste arriving (~65 ms each at
 *      6,700 rows). Now one, ending exactly where one-by-one ends.
 *   3. …including §4.4's "last valid dates retained": a run that ends on a cycle is still written one
 *      by one, so the dates kept are the last write's before the cycle — as they always were.
 *
 * ⚠ Work is COUNTED (disk writes, store updates), never timed. Each guard was proved red by breaking
 * the source (`tools/mutation-control.mjs`; the cases are in the handback).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useCollabStore, type OutboxPersistence } from "./collabStore";
import { describeChange } from "./offlineChanges";
import { useSheetStore } from "../store/sheetStore";
import { scheduleSheet } from "../engine/bridge";
import { schedule065 } from "../../test/perf/schedule065";
import { appendRow, createScheduleSheet } from "../model/factory";
import { outboxKey, serializeOutbox, type QueuedChange } from "../sync/outbox";
import { createSheetBridge } from "../sync/bridge";
import type { SocketLike, TimerLike } from "../sync/transport";
import type { SheetOp } from "../model/wire";
import type { ColumnId, Row, RowId, Sheet } from "../model";

const F = schedule065({ rows: 300, series: 1, scenarios: 1 });
const SHEET = String(F.sheet.id);
const ROOM = "project:batch";
const DUR = F.col.duration! as ColumnId;
const TRADE = F.col.trade! as ColumnId;
const store = () => useSheetStore.getState();
const collab = () => useCollabStore.getState();

/** A socket driven by hand: `open()` is the room's handshake — the welcome, then the pong. */
class HandSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor(private readonly sheetId: string) {}
  send(data: string): void {
    if ((JSON.parse(data) as { t: string }).t === "ping") this.deliver({ t: "pong" });
  }
  close(): void {}
  deliver(frame: unknown): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  open(): void {
    this.onopen?.();
    this.deliver({
      t: "welcome",
      clientId: "ME",
      snapshot: { room: ROOM, clock: 1, sheet: { [this.sheetId]: { rows: [], cells: [], derivedColumnIds: [], columns: [] } } },
      members: [],
      clock: 1,
    });
  }
}
const noTimer: TimerLike = { set: () => 0, clear: () => {} };
function memoryDisk(): OutboxPersistence & { files: Map<string, string>; writes: number } {
  const files = new Map<string, string>();
  const disk = {
    files,
    writes: 0,
    load: (name: string) => files.get(name) ?? null,
    save: (name: string, json: string) => {
      disk.writes++;
      files.set(name, json);
    },
  };
  return disk;
}
function connect(sheetId: string, disk: OutboxPersistence, socket: SocketLike) {
  collab().connect({
    store: useSheetStore,
    url: "ws://batch",
    room: ROOM,
    sheetId,
    token: "",
    author: "me@example.com#a1",
    clientId: "ME",
    identity: "me@example.com",
    name: "Me",
    color: "#f00",
    connect: () => socket,
    persistence: disk,
    timer: noTimer,
  });
}
/** Count the store's updates that changed the schedule on screen. */
function scheduleChanges(): { count: () => number; stop: () => void } {
  let n = 0;
  const stop = useSheetStore.subscribe((s, p) => {
    if (s.derived !== p.derived) n++;
  });
  return { count: () => n, stop };
}
const colleague = (count: number, from: number): SheetOp[] =>
  Array.from({ length: count }, (_, i) => ({
    kind: "cell",
    sheetId: SHEET,
    rowId: F.leafIds[(from + i) % F.leafIds.length]!,
    columnId: i % 2 ? TRADE : DUR,
    value: i % 2 ? `Kim ${from + i}` : `${(i % 9) + 2}d`,
    ts: 1000 + from + i,
    author: "kim@example.com#k",
  }) as SheetOp);

test("⚠⚠ offline, a 300-cell paste writes the outbox to disk ONCE — and all of it is there when the paste returns", () => {
  store().replaceSheet(F.sheet);
  const disk = memoryDisk();
  connect(SHEET, disk, new HandSocket(SHEET)); // never opened: offline
  try {
    const before = disk.writes;
    const tsv = Array.from({ length: 300 }, (_, i) => `${(i % 9) + 2}d`).join("\n");
    store().pasteAt(tsv, F.leafIds[10]! as RowId, DUR);
    const waiting = collab().pendingCount;
    assert.ok(waiting >= 250, `the paste was queued (${waiting})`);
    assert.equal(disk.writes - before, 1, `one paste wrote the outbox ${disk.writes - before} times`);
    // ⛔ Crash-safe as before: the disk holds every change the moment the paste returns.
    const onDisk = JSON.parse([...disk.files.values()][0]!) as { entries: unknown[] };
    assert.equal(onDisk.entries.length, waiting, "the disk is missing changes the paste made");
    // And each later edit is its own write, at once.
    store().setCell(F.leafIds[3]! as RowId, TRADE, "after the paste");
    assert.equal(disk.writes - before, 2);
    assert.equal((JSON.parse([...disk.files.values()][0]!) as { entries: unknown[] }).entries.length, waiting + 1);
  } finally {
    collab().disconnect();
  }
});

test("⚠⚠ offline, sharing a scenario writes its parts to disk in ONE write, every part there", async () => {
  const G = schedule065({ rows: 1200, series: 1, scenarios: 1 });
  store().replaceSheet(G.sheet);
  const disk = memoryDisk();
  connect(String(G.sheet.id), disk, new HandSocket(String(G.sheet.id))); // never opened: offline
  try {
    const before = disk.writes;
    assert.equal(store().shareScenario(G.sheet.scenarios[0]!.id, 1), null, "the scenario was shared");
    // The bridge sends a shared scenario a quarter of a second after the last change to it.
    await new Promise((r) => setTimeout(r, 400));
    const onDisk = JSON.parse([...disk.files.values()][0]!) as { entries: { op: { kind: string } }[] };
    const parts = onDisk.entries.filter((e) => e.op.kind === "scenario").length;
    assert.ok(parts >= 4, `the scenario went as several parts (${parts})`);
    assert.equal(parts, collab().pendingCount, "the disk is missing parts that are waiting");
    assert.equal(disk.writes - before, 1, `sharing wrote the outbox ${disk.writes - before} times for ${parts} parts`);
  } finally {
    collab().disconnect();
  }
});

test("⚠⚠ a frame of a colleague's cell edits is ONE change to the schedule, ending where one-by-one ends", async () => {
  store().replaceSheet(F.sheet);
  const socket = new HandSocket(SHEET);
  connect(SHEET, memoryDisk(), socket);
  try {
    socket.open();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(collab().status, "live");
    const ops = colleague(200, 0);
    // One by one, by hand, on a copy: where the frame must end.
    let expected = store().sheet;
    for (const op of ops) {
      if (op.kind !== "cell") continue;
      expected = { ...expected, rows: expected.rows.map((r) => (r.id === op.rowId ? { ...r, cells: { ...r.cells, [op.columnId]: op.value } } : r)) };
    }
    const changes = scheduleChanges();
    socket.deliver({ t: "sheetOp", ops, from: "kim", clock: 2 });
    changes.stop();
    assert.equal(changes.count(), 1, `a 200-cell frame scheduled the programme ${changes.count()} times`);
    assert.deepEqual(store().sheet.rows, expected.rows, "the frame did not end where applying it cell by cell ends");
    const fresh = scheduleSheet(store().sheet)!;
    for (const [id, t] of fresh.tasks) assert.equal(store().derived!.tasks.get(id)?.finish, t.finish, `dates for ${id}`);
    // Nothing of it went back to the room as this person's edit.
    assert.equal(collab().pendingCount, 0, "the colleague's edits were echoed back");
  } finally {
    collab().disconnect();
  }
});

test("⚠⚠ a frame mixing cells with rows, a column and a delete ends exactly where the same ops one frame each end", async () => {
  const ids = F.leafIds;
  const lastOrder = F.sheet.rows.filter((r) => r.parentId === null).map((r) => r.order).sort().pop()!;
  let ts = 2000;
  const stamp = () => ({ ts: ++ts, author: "kim@example.com#k" });
  const cell = (rowId: string, columnId: string, value: unknown) => ({ kind: "cell", sheetId: SHEET, rowId, columnId, value, ...stamp() }) as SheetOp;
  const ops: SheetOp[] = [
    cell(ids[3]!, DUR, "7d"),
    // A new row, then its cells — which a reordered apply would drop (no such row yet).
    { kind: "row", sheetId: SHEET, rowId: "row_fresh", parentId: null, order: `${lastOrder}z`, ...stamp() } as SheetOp,
    cell("row_fresh", F.sheet.columns[0]!.id, "Fresh task"),
    cell("row_fresh", DUR, "3d"),
    cell(ids[4]!, TRADE, "Before the column goes"),
    // The column goes; a value for it after that is not kept.
    { kind: "column", sheetId: SHEET, columnId: TRADE, value: null, ...stamp() } as SheetOp,
    cell(ids[5]!, TRADE, "After the column went"),
    cell(ids[6]!, DUR, "4d"),
    // A row goes; a value for it after that is not kept.
    { kind: "rowDelete", sheetId: SHEET, rowId: ids[3]!, ...stamp() } as SheetOp,
    cell(ids[3]!, DUR, "9d"),
    cell(ids[8]!, DUR, "6d"),
  ];
  const run = async (frames: SheetOp[][]) => {
    store().replaceSheet(F.sheet);
    const socket = new HandSocket(SHEET);
    connect(SHEET, memoryDisk(), socket);
    try {
      socket.open();
      await new Promise((r) => setTimeout(r, 0));
      frames.forEach((f, i) => socket.deliver({ t: "sheetOp", ops: f, from: "kim", clock: 2 + i }));
      return { rows: store().sheet.rows, columns: store().sheet.columns.map((c) => c.id), derived: store().derived };
    } finally {
      collab().disconnect();
    }
  };
  const one = await run([ops]);
  const each = await run(ops.map((op) => [op]));
  assert.ok(one.rows.some((r) => r.id === "row_fresh" && r.cells[DUR] === "3d"), "the new row's cells were applied before the row existed, and dropped");
  assert.ok(!one.columns.includes(TRADE) && !one.rows.some((r) => r.id === ids[3]), "the column and the row went");
  assert.deepEqual(one.rows, each.rows, "one frame ended somewhere else than the same ops one by one");
  assert.deepEqual(one.columns, each.columns);
  for (const [id, t] of each.derived!.tasks) assert.equal(one.derived!.tasks.get(id)?.finish, t.finish, `dates for ${id}`);
});

test("⚠⚠ a batch inside a batch loses nothing — the inner one does not drop what the outer one holds", () => {
  store().replaceSheet(F.sheet);
  const bridge = createSheetBridge(useSheetStore, SHEET);
  const [a, b, c] = colleague(6, 40).filter((op) => op.kind === "cell" && op.columnId === TRADE) as Extract<SheetOp, { kind: "cell" }>[];
  bridge.batch(() => {
    bridge.apply(a!);
    bridge.batch(() => bridge.apply(b!));
    bridge.apply(c!);
  });
  const cellOf = (op: Extract<SheetOp, { kind: "cell" }>) => store().sheet.rows.find((r) => r.id === op.rowId)?.cells[op.columnId];
  assert.deepEqual([a, b, c].map((op) => cellOf(op!)), [a!.value, b!.value, c!.value], "a remote write was lost");
});

test("⚠⚠ a run of remote cells writes the FIRST row with an id, as one-by-one did", () => {
  const original = F.sheet.rows.find((r) => r.id === F.leafIds[2])!;
  const twin = { ...original, cells: { ...original.cells } };
  useSheetStore.setState({ sheet: { ...F.sheet, rows: [...F.sheet.rows, twin] } });
  const writes = [
    { rowId: original.id, columnId: TRADE, value: "First only" },
    { rowId: F.leafIds[3]! as RowId, columnId: TRADE, value: "Another" },
  ];
  store().applyRemoteCells(writes, { inOrder: true });
  const rows = store().sheet.rows.filter((r) => r.id === original.id);
  assert.deepEqual(rows.map((r) => r.cells[TRADE]), ["First only", original.cells[TRADE]]);
  store().replaceSheet(F.sheet);
});

test("⚠⚠ a restored queue of 400 changes is ONE change to the schedule", () => {
  store().replaceSheet(F.sheet);
  const key = outboxKey("me@example.com", ROOM, SHEET);
  const entries: QueuedChange[] = colleague(400, 7).map((op, i) => ({ seq: i + 1, keyspace: "sheet", offline: true, base: null, op: { ...op, author: "me@example.com#a0" } as SheetOp }));
  const disk = memoryDisk();
  disk.load = () => serializeOutbox(key, { entries, refused: [] });
  const changes = scheduleChanges();
  connect(SHEET, disk, new HandSocket(SHEET));
  try {
    changes.stop();
    assert.equal(collab().pendingCount, 400, "the queue was not restored");
    assert.equal(changes.count(), 1, `restoring 400 changes scheduled the programme ${changes.count()} times`);
    const last = entries[entries.length - 1]!.op as Extract<SheetOp, { kind: "cell" }>;
    assert.equal(store().sheet.rows.find((r) => r.id === last.rowId)?.cells[last.columnId], last.value, "the restored changes are not on screen");
  } finally {
    collab().disconnect();
  }
});

test("⚠⚠ a run that ends on a cycle keeps the dates one-by-one keeps — the last write's before the cycle (§4.4)", async () => {
  const base = createScheduleSheet();
  const name = base.columns[0]!.id;
  const dur = base.columns.find((c) => c.system === "duration")!.id;
  const pred = base.columns.find((c) => c.system === "predecessors")!.id;
  const rows: Row[] = [];
  const a = appendRow(rows, { [name]: "A", [dur]: "2d" });
  rows.push(a);
  const b = appendRow(rows, { [name]: "B", [dur]: "3d", [pred]: [`${a.id}:FS:0`] });
  rows.push(b);
  const id = "sht_batchcycle";
  const sheet: Sheet = { ...base, id: id as Sheet["id"], rows };
  store().replaceSheet(sheet);
  const socket = new HandSocket(id);
  connect(id, memoryDisk(), socket);
  try {
    socket.open();
    await new Promise((r) => setTimeout(r, 0));
    const finishOf = (rowId: string) => store().derived!.tasks.get(rowId)?.finish;
    const startFinish = finishOf(b.id);
    // A lengthened to 10d, THEN A made to follow B — a loop. One by one, the 10d is scheduled before
    // the loop arrives, and those are the last valid dates kept.
    const lengthened = scheduleSheet({ ...sheet, rows: rows.map((r) => (r.id === a.id ? { ...r, cells: { ...r.cells, [dur]: "10d" } } : r)) })!;
    const ops: SheetOp[] = [
      { kind: "cell", sheetId: id, rowId: a.id, columnId: dur, value: "10d", ts: 50, author: "kim@example.com#k" },
      { kind: "cell", sheetId: id, rowId: a.id, columnId: pred, value: [`${b.id}:FS:0`], ts: 51, author: "kim@example.com#k" },
    ];
    socket.deliver({ t: "sheetOp", ops, from: "kim", clock: 2 });
    assert.ok(store().blockedByCycles && store().blockedByCycles!.length > 0, "the loop is reported");
    assert.notEqual(lengthened.tasks.get(b.id)!.finish, startFinish, "the fixture's first write moves B");
    assert.equal(finishOf(b.id), lengthened.tasks.get(b.id)!.finish, "the dates kept are not the last ones before the loop");
  } finally {
    collab().disconnect();
  }
});

test("⚠⚠ describing a commit's offline changes reads the rows once, not once per change", () => {
  let reads = 0;
  const rows = new Proxy(F.sheet.rows, {
    get(t, k, r) {
      if (typeof k === "string" && /^\d+$/.test(k)) reads++;
      return Reflect.get(t, k, r);
    },
  });
  const sheet: Sheet = { ...F.sheet, rows };
  const ops = colleague(300, 0);
  const words = ops.map((op) => describeChange(sheet, op));
  assert.ok(reads <= 2 * F.sheet.rows.length + 2 * ops.length, `300 descriptions read ${reads} rows of ${F.sheet.rows.length} — the rows were searched for each`);
  // The same words as before: the grid's row number and the row's name.
  const first = ops[0] as Extract<SheetOp, { kind: "cell" }>;
  const at = F.sheet.rows.findIndex((r) => r.id === first.rowId);
  const name = String(F.sheet.rows[at]!.cells[F.sheet.columns[0]!.id]);
  const column = F.sheet.columns.find((c) => c.id === first.columnId)!.name;
  assert.equal(words[0], `Row ${at + 1} “${name}” · “${column}”`);
  assert.equal(describeChange(sheet, { ...first, rowId: "row_gone" }), `a row no longer in this schedule · “${column}”`);
  const placed = (rowId: string) => ({ kind: "row", sheetId: SHEET, rowId, parentId: null, order: "a", ts: 1, author: "x#y" }) as SheetOp;
  assert.equal(describeChange(sheet, placed(first.rowId)), `Row ${at + 1} “${name}” — placed`);
  assert.equal(describeChange(sheet, placed("row_new")), "A new row");
  // Two rows with one id (it should never happen): the FIRST is the one named, as the search found.
  const twin = { ...F.sheet.rows[at]!, cells: { ...F.sheet.rows[at]!.cells, [F.sheet.columns[0]!.id]: "The twin" } };
  assert.equal(describeChange({ ...F.sheet, rows: [...F.sheet.rows, twin] }, first), words[0]);
});
