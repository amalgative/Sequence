/**
 * Work offline, sync later — end to end (`spec.md` §15.4, ROADMAP 6.16), in the style of
 * `sync/columnSync.test.ts`: the REAL sheet store, bridge, transport and collaboration store, against a
 * small in-memory room that does what the Server's room does on the parts this rests on — LWW per
 * entity, a reconnect delta from `since`, a full snapshot for a fresh session, `column-deleted`
 * refusals, frames handled strictly in order and `ping` answered with `pong`.
 *
 * The claims: a person whose connection drops keeps working and is told "Offline — N changes not yet
 * sent"; a colleague's edits made meanwhile arrive and merge by LWW; the queue goes out when the
 * connection is back, columns first; a refused change is said in plain words with its value kept;
 * an offline change that replaced a colleague's value is surfaced with "keep theirs"; and the queue
 * survives a crash — written to disk as it changes, restored on the next connect, back on screen
 * even if the schedule was never saved, and sent.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useCollabStore, type OutboxPersistence } from "./collabStore";
import { syncStatusWords } from "./offlineChanges";
import { useSheetStore } from "../store/sheetStore";
import { appendRow, createColumn, createScheduleSheet } from "../model/factory";
import { beats } from "../sync/lww";
import { entityKey, type SheetOp } from "../model/wire";
import type { SocketLike, TimerLike } from "../sync/transport";
import type { ColumnId, Row, RowId, Sheet } from "../model";

const SHEET = "sht_offline";
const ROOM = "project:offline";
const store = () => useSheetStore.getState();
const collab = () => useCollabStore.getState();

// ── A room, in memory ─────────────────────────────────────────────────────────────────────────────

class RoomSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor(private readonly room: FakeRoom) {}
  send(data: string): void {
    if (this.room.socket === this) this.room.inbox.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(): void {
    if (this.room.socket === this) this.room.socket = null;
  }
}

class FakeRoom {
  clock = 0;
  log: { clock: number; op: SheetOp }[] = [];
  state = new Map<string, SheetOp>();
  inbox: Record<string, unknown>[] = [];
  outbox: unknown[] = [];
  socket: RoomSocket | null = null;
  joined = false;
  toOpen: RoomSocket | null = null;
  /** Every sheetOp frame the client sent, in order. */
  frames: SheetOp[][] = [];

  connect = (): SocketLike => {
    const s = new RoomSocket(this);
    this.socket = s;
    this.joined = false;
    this.toOpen = s;
    return s;
  };

  /** The network goes: the room forgets the connection and the client's socket closes. */
  cut(): void {
    const s = this.socket;
    this.socket = null;
    this.joined = false;
    this.outbox = [];
    this.inbox = [];
    s?.onclose?.();
  }

  write(op: SheetOp): boolean {
    const { id } = entityKey(op);
    const cur = this.state.get(id);
    if (cur && !beats({ ts: op.ts, author: op.author }, { ts: cur.ts, author: cur.author })) return false;
    this.state.set(id, op);
    this.clock += 1;
    this.log.push({ clock: this.clock, op });
    return true;
  }

  /** A colleague's edit, fanned out to the client if it is connected. */
  peer(op: SheetOp): void {
    if (this.write(op) && this.joined) this.outbox.push({ t: "sheetOp", ops: [op], from: "kim", clock: this.clock });
  }

  value(rowId: string, columnId: string): unknown {
    const op = this.state.get(`${rowId}:${columnId}`);
    return op?.kind === "cell" ? op.value : undefined;
  }

  private columnDeleted(columnId: string): boolean {
    const c = this.state.get(`column:${columnId}`);
    return c?.kind === "column" && c.value === null;
  }

  private sheetFrames(ops: SheetOp[]): SheetOp[][] {
    const columns = ops.filter((o) => o.kind === "column");
    const rest = ops.filter((o) => o.kind !== "column");
    return [...(columns.length ? [columns] : []), ...(rest.length ? [rest] : [])];
  }

  private handle(frame: Record<string, unknown>): void {
    switch (frame.t) {
      case "hello": {
        this.joined = true;
        const since = frame.since as number | undefined;
        if (since !== undefined) {
          this.outbox.push({ t: "op", ops: [], from: "server", clock: this.clock });
          const missed = this.log.filter((e) => e.clock > since).map((e) => e.op);
          for (const ops of this.sheetFrames(missed)) this.outbox.push({ t: "sheetOp", ops, from: "server", clock: this.clock });
        } else {
          const all = [...this.state.values()];
          const liveRows = new Set(all.filter((o) => o.kind === "row").map((o) => o.rowId));
          this.outbox.push({
            t: "welcome",
            clientId: "ME",
            snapshot: {
              room: ROOM,
              clock: this.clock,
              sheet: {
                [SHEET]: {
                  rows: all.filter((o) => o.kind === "row"),
                  cells: all.filter((o) => o.kind === "cell" && liveRows.has(o.rowId) && !this.columnDeleted(o.columnId)),
                  derivedColumnIds: [],
                  columns: all.filter((o) => o.kind === "column"),
                },
              },
            },
            members: [],
            clock: this.clock,
          });
        }
        return;
      }
      case "sheetOp": {
        const ops = frame.ops as SheetOp[];
        this.frames.push(ops);
        const refused: { op: SheetOp; reason: string }[] = [];
        for (const op of ops) {
          if (op.kind === "cell" && this.columnDeleted(op.columnId)) refused.push({ op, reason: "column-deleted" });
          else this.write(op);
        }
        if (refused.length) this.outbox.push({ t: "sheetRefused", refused });
        return;
      }
      case "ping":
        this.outbox.push({ t: "pong" });
        return;
      default:
        return;
    }
  }

  /** Let the network run until nothing is moving: opens, client frames, room frames, paced timers. */
  async pump(timer: FakeTimer): Promise<void> {
    for (let quiet = 0, i = 0; quiet < 3 && i < 200; i++) {
      await new Promise((r) => setTimeout(r, 0));
      let moved = false;
      if (this.toOpen) {
        const s = this.toOpen;
        this.toOpen = null;
        s.onopen?.();
        moved = true;
      }
      while (this.inbox.length) {
        this.handle(this.inbox.shift()!);
        moved = true;
      }
      while (this.outbox.length && this.socket) {
        this.socket.onmessage?.({ data: JSON.stringify(this.outbox.shift()) });
        moved = true;
      }
      if (timer.fire(600) > 0) moved = true;
      quiet = moved ? 0 : quiet + 1;
    }
  }
}

/** Timers fired by the pump (the paced replay); the acknowledgement deadline never fires here. */
class FakeTimer implements TimerLike {
  private next = 1;
  private pending = new Map<number, { fn: () => void; ms: number }>();
  set = (fn: () => void, ms: number) => {
    const id = this.next++;
    this.pending.set(id, { fn, ms });
    return id;
  };
  clear = (h: unknown) => void this.pending.delete(h as number);
  fire(ms: number): number {
    const due = [...this.pending.entries()].filter(([, t]) => t.ms <= ms);
    for (const [id, t] of due) {
      this.pending.delete(id);
      t.fn();
    }
    return due.length;
  }
}

/** A disk in memory — what `configSave` would hold. */
function memoryDisk(): OutboxPersistence & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return { files, load: (name) => files.get(name) ?? null, save: (name, json) => void files.set(name, json) };
}

// ── The schedule ──────────────────────────────────────────────────────────────────────────────────

function schedule() {
  const base = createScheduleSheet();
  const name = base.columns[0]!.id as string;
  const dur = base.columns.find((c) => c.system === "duration")!.id as string;
  const notes = createColumn("Notes", "text");
  const spare = createColumn("Spare", "text");
  const at = base.columns.findIndex((c) => c.id === dur);
  const columns = [...base.columns.slice(0, at + 1), notes, spare, ...base.columns.slice(at + 1)];
  const rows: Row[] = [];
  const dig = appendRow(rows, { [name]: "Dig", [dur]: "5d", [notes.id]: "sam's note" });
  rows.push(dig);
  const pour = appendRow(rows, { [name]: "Pour", [dur]: "3d" });
  rows.push(pour);
  const sheet: Sheet = { ...base, id: SHEET as unknown as Sheet["id"], columns, rows };
  return { sheet, name, dur, notes: notes.id as string, spare: spare.id as string, dig: dig.id as string, pour: pour.id as string };
}

/** The room as the team left it: the two rows, and Sam's note on Dig at ts 3. */
function seededRoom(s: ReturnType<typeof schedule>): FakeRoom {
  const room = new FakeRoom();
  room.write({ kind: "row", sheetId: SHEET, rowId: s.dig, parentId: null, order: s.sheet.rows[0]!.order, ts: 1, author: "sam#s" });
  room.write({ kind: "row", sheetId: SHEET, rowId: s.pour, parentId: null, order: s.sheet.rows[1]!.order, ts: 2, author: "sam#s" });
  room.write({ kind: "cell", sheetId: SHEET, rowId: s.dig, columnId: s.notes, value: "sam's note", ts: 3, author: "sam#s" });
  return room;
}

function connect(room: FakeRoom, disk: OutboxPersistence, timer: FakeTimer) {
  collab().connect({
    store: useSheetStore,
    url: "ws://x",
    room: ROOM,
    sheetId: SHEET,
    token: "",
    author: "me@example.com#a1",
    clientId: "ME",
    identity: "me@example.com",
    name: "Me",
    color: "#f00",
    connect: room.connect,
    persistence: disk,
    timer,
  });
}

const cellOf = (rowId: string, columnId: string) => store().sheet.rows.find((r) => r.id === rowId)?.cells[columnId];
const words = () => syncStatusWords(collab())?.text ?? null;

// ── The claims ────────────────────────────────────────────────────────────────────────────────────

test("⛔⛔ offline, a colleague edits meanwhile, back online: everything arrives, LWW merges, nothing is silent", async () => {
  const s = schedule();
  store().setSheet(s.sheet);
  const room = seededRoom(s);
  const disk = memoryDisk();
  const timer = new FakeTimer();
  connect(room, disk, timer);
  try {
    await room.pump(timer);
    assert.equal(collab().status, "live");

    // The connection drops. The person keeps working.
    room.cut();
    assert.equal(collab().status, "offline");
    store().setCell(s.pour as RowId, s.notes as ColumnId, "pour, offline");
    const crew = store().addColumn("Crew", "text", s.dur as ColumnId)!;
    store().setCell(s.dig as RowId, crew, "Crew A");
    store().setCell(s.dig as RowId, s.spare as ColumnId, "spare, offline");
    store().setCell(s.dig as RowId, s.notes as ColumnId, "my offline note");
    assert.equal(cellOf(s.dig, s.notes), "my offline note", "working offline must work");
    const waiting = collab().pendingCount;
    assert.ok(waiting >= 5, `the edits were not queued (${waiting})`);
    assert.equal(words(), `Offline — ${waiting} changes not yet sent`);
    // ⛔ Crash-safe: the disk already holds every one of them, before any close.
    const onDisk = JSON.parse([...disk.files.values()][0]!) as { entries: unknown[] };
    assert.equal(onDisk.entries.length, waiting, "the queue was in memory only");

    // Meanwhile Kim, in the room: deletes Spare, renames Pour, and changes Dig's note — at a stamp
    // newer than the one this person had seen (3) and older than theirs, so theirs wins.
    const mine = collab()
      .outbox.map((e) => e.op as SheetOp)
      .find((op) => op.kind === "cell" && op.rowId === s.dig && op.columnId === s.notes)!;
    room.peer({ kind: "column", sheetId: SHEET, columnId: s.spare, value: null, ts: 4, author: "kim#k" });
    room.peer({ kind: "cell", sheetId: SHEET, rowId: s.pour, columnId: s.name, value: "Pour slab (Kim)", ts: 5, author: "kim#k" });
    room.peer({ kind: "cell", sheetId: SHEET, rowId: s.dig, columnId: s.notes, value: "kim's note", ts: mine.ts - 1, author: "kim#k" });

    // The connection comes back ("Send now" skips the backoff).
    collab().retrySend();
    await room.pump(timer);

    assert.equal(collab().status, "live");
    // Kim's edits arrived and merged.
    assert.equal(cellOf(s.pour, s.name), "Pour slab (Kim)", "a colleague's edit made meanwhile did not arrive");
    assert.equal(store().sheet.columns.some((c) => c.id === s.spare), false, "Kim's column delete did not arrive");
    // LWW: this person's later stamp won Dig's note — here and in the room.
    assert.equal(cellOf(s.dig, s.notes), "my offline note");
    assert.equal(room.value(s.dig, s.notes), "my offline note");
    // …and it is SURFACED, because Kim's value was written while they were away.
    assert.deepEqual(
      collab().overwrites.map((o) => [o.rowId, o.columnId, o.mine, o.theirs, o.by]),
      [[s.dig, s.notes, "my offline note", "kim's note", "kim#k"]],
    );
    // The value typed into the deleted column was refused, in words captured while it still had a name.
    assert.deepEqual(
      collab().refusals.map((r) => [r.reason, r.label, r.op.kind === "cell" && r.op.value]),
      [["column-deleted", "Row 1 “Dig” · “Spare”", "spare, offline"]],
    );
    // Columns first: the frame with Crew comes before the frame holding Crew's cell.
    const colAt = room.frames.findIndex((f) => f.some((op) => op.kind === "column" && op.columnId === crew));
    const cellAt = room.frames.findIndex((f) => f.some((op) => op.kind === "cell" && op.columnId === crew));
    assert.ok(colAt >= 0 && colAt < cellAt, "a cell reached the room ahead of its column");
    assert.equal(room.value(s.pour, s.notes), "pour, offline");
    // Everything is confirmed, and the person is told so.
    assert.equal(collab().pendingCount, 0);
    assert.equal(words(), "All changes sent");
    const after = JSON.parse([...disk.files.values()][0]!) as { entries: unknown[]; refused: unknown[] };
    assert.equal(after.entries.length, 0, "the disk still holds changes the room confirmed");
    assert.equal(after.refused.length, 1, "the refused change must stay recoverable across a restart");

    // "Keep theirs": Kim's value back, as an ordinary new edit that reaches the room.
    collab().keepTheirs(collab().overwrites[0]!);
    assert.equal(cellOf(s.dig, s.notes), "kim's note");
    assert.equal(collab().overwrites.length, 0);
    await room.pump(timer);
    assert.equal(room.value(s.dig, s.notes), "kim's note", "keep theirs did not reach the room");
  } finally {
    collab().disconnect();
  }
});

test("⛔⛔ a crash while offline: the next session restores the queue, puts it back on screen, and sends it", async () => {
  const s = schedule();
  store().setSheet(s.sheet);
  const room = seededRoom(s);
  const disk = memoryDisk();
  const timer = new FakeTimer();
  connect(room, disk, timer);
  await room.pump(timer);
  room.cut();
  store().setCell(s.pour as RowId, s.notes as ColumnId, "typed before the crash");
  store().setCell(s.dig as RowId, s.dur as ColumnId, "6d");
  // The crash: nothing is closed and the schedule was never saved. All that survives is the disk.
  const survivor = memoryDisk();
  for (const [k, v] of disk.files) survivor.files.set(k, v);
  collab().disconnect();
  store().setSheet({ ...s.sheet }); // the file as last saved, without the two edits
  assert.equal(cellOf(s.pour, s.notes), undefined, "the control: the unsaved edit is gone from the schedule");

  try {
    connect(room, survivor, timer);
    assert.equal(cellOf(s.pour, s.notes), "typed before the crash", "the restored change is not back on screen");
    assert.equal(cellOf(s.dig, s.dur), "6d");
    assert.equal(collab().pendingCount, 2);
    await room.pump(timer);
    // A fresh session gets the room's whole state — which must not write over the restored changes.
    assert.equal(cellOf(s.pour, s.notes), "typed before the crash", "the snapshot wrote over the restored change");
    assert.equal(room.value(s.pour, s.notes), "typed before the crash", "the restored change never reached the room");
    assert.equal(room.value(s.dig, s.dur), "6d");
    assert.equal(collab().pendingCount, 0);
  } finally {
    collab().disconnect();
  }
});

test("⚠ leaving the room with changes waiting keeps them counted and on disk — leaving is not losing", async () => {
  const s = schedule();
  store().setSheet(s.sheet);
  const room = seededRoom(s);
  const disk = memoryDisk();
  const timer = new FakeTimer();
  connect(room, disk, timer);
  await room.pump(timer);
  room.cut();
  store().setCell(s.pour as RowId, s.notes as ColumnId, "waiting");
  collab().disconnect();
  assert.equal(collab().status, "idle");
  assert.equal(collab().pendingCount, 1, "leaving the room said the change was gone");
  assert.match(words() ?? "", /^1 change not yet sent — they will be sent when you connect to this room again$/);
  const stored = JSON.parse([...disk.files.values()][0]!) as { entries: unknown[] };
  assert.equal(stored.entries.length, 1);
});
