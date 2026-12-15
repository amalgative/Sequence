/**
 * Working offline at the transport — `spec.md` §15.4, ROADMAP 6.16.
 *
 * The claims: a change is not "sent" until the room CONFIRMS it (a pong after its frames), so a link
 * that dies quietly loses nothing; the backlog waits for the room to accept the hello, so a refused
 * connection keeps it; it goes out in paced batches the room's limits allow, columns first and
 * comments last; a frame the server refuses whole is retried and then REPORTED, never dropped; and a
 * restart takes the queue back from disk AS STAMPED. A queued change that replaced a value written
 * meanwhile is SURFACED, decided by what the person had seen (`base`) — not by clocks alone.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { SheetTransport, wireOrder, type OutboxState, type SocketLike, type TimerLike } from "./transport";
import { parseOutbox, serializeOutbox, outboxKey, type QueuedChange } from "./outbox";
import type { OfflineOverwrite } from "./client";
import type { SheetOp } from "../model/wire";
import type { CommentOp } from "../model/commentWire";

const ROOM = "project:p1";
const SHEET = "sht_1";
const KEY = outboxKey("me@example.com", ROOM, SHEET);

class FakeSocket implements SocketLike {
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(): void {
    this.onclose?.();
  }
  open(): void {
    this.onopen?.();
  }
  deliver(frame: unknown): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  drop(): void {
    this.onclose?.();
  }
  ofType(t: string) {
    return this.sent.filter((m) => m.t === t);
  }
  sheetFrames(): SheetOp[][] {
    return this.ofType("sheetOp").map((m) => m.ops as SheetOp[]);
  }
}

/** Timers the test fires by hand. */
class FakeTimer implements TimerLike {
  private next = 1;
  pending = new Map<number, { fn: () => void; ms: number }>();
  set = (fn: () => void, ms: number) => {
    const id = this.next++;
    this.pending.set(id, { fn, ms });
    return id;
  };
  clear = (h: unknown) => {
    this.pending.delete(h as number);
  };
  /** Fire every pending timer whose delay is `ms` or less, once. */
  fire(ms = Infinity): number {
    const due = [...this.pending.entries()].filter(([, t]) => t.ms <= ms);
    for (const [id, t] of due) {
      this.pending.delete(id);
      t.fn();
    }
    return due.length;
  }
}

function make(o: { describe?: (op: SheetOp | CommentOp) => string | undefined; flushBatch?: number } = {}) {
  const sockets: FakeSocket[] = [];
  const timer = new FakeTimer();
  const applied: SheetOp[] = [];
  const appliedComments: CommentOp[] = [];
  const refused: { op: SheetOp; reason: string; label?: string; detail?: string }[] = [];
  const refusedConnection: { code: string; message: string }[] = [];
  const overwrites: OfflineOverwrite[][] = [];
  const hydrated: { rows: unknown[]; cells: unknown[] }[] = [];
  let disk: string | null = null;
  let last: OutboxState | null = null;
  const t = new SheetTransport({
    url: "ws://x",
    room: ROOM,
    clientId: "ME",
    token: "",
    identity: "me@example.com",
    author: "me@example.com#a",
    name: "Me",
    color: "#f00",
    apply: (op) => applied.push(op),
    applyComment: (op) => appliedComments.push(op),
    onRefused: (r) => refused.push(...r),
    onConnectionRefused: (e) => refusedConnection.push(e),
    onOverwrites: (list) => overwrites.push(list.map((x) => ({ ...x }))),
    onHydrate: (_id, state) => hydrated.push({ rows: state.rows, cells: state.cells }),
    // As `collabStore` does: every change to the outbox is written down.
    onOutbox: (state) => {
      last = state;
      disk = serializeOutbox(KEY, { entries: [...state.unconfirmed, ...state.queued], refused: [] });
    },
    ...(o.describe ? { describe: o.describe } : {}),
    connect: () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
    schedule: () => {},
    timer,
    flushBatch: o.flushBatch ?? 100,
    flushIntervalMs: 600,
    ackTimeoutMs: 30_000,
  });
  return {
    t,
    sockets,
    timer,
    applied,
    appliedComments,
    refused,
    refusedConnection,
    overwrites,
    hydrated,
    disk: () => disk,
    last: () => last,
  };
}

type H = ReturnType<typeof make>;

const welcome = (clock: number, sheet?: Record<string, unknown>) => ({
  t: "welcome",
  clientId: "ME",
  snapshot: { room: ROOM, clock, ...(sheet ? { sheet: { [SHEET]: { rows: [], cells: [], derivedColumnIds: [], ...sheet } } } : {}) },
  members: [],
  clock,
});

/** Dial, open, welcome, handshake pong — the room accepted the hello and is caught up. */
function join(h: H, sheet?: Record<string, unknown>, clock = 5): FakeSocket {
  h.t.open();
  const s = h.sockets[h.sockets.length - 1]!;
  s.open();
  s.deliver(welcome(clock, sheet));
  s.deliver({ t: "pong" });
  return s;
}

/** One turn passes (the transport pings in a microtask) and the room answers the ping. */
async function confirm(s: FakeSocket) {
  await Promise.resolve();
  s.deliver({ t: "pong" });
}

const cell = (rowId: string, columnId: string, value: string, ts: number, author: string): SheetOp => ({
  kind: "cell",
  sheetId: SHEET,
  rowId,
  columnId,
  value,
  ts,
  author,
});

// ---------------------------------------------------------------------------
// Sent is not taken
// ---------------------------------------------------------------------------

test("⛔⛔ a change on a link that dies QUIETLY is not lost — it waits for the room's confirmation", async () => {
  // Out of Wi-Fi range the socket keeps "sending" into a buffer until TCP gives up. Every edit made
  // meanwhile used to be counted as sent, and went with the socket.
  const h = make();
  const s = join(h);
  h.t.client.localCell(SHEET, "r1", "c1", "typed as the signal went", undefined);
  assert.equal(s.sheetFrames().length, 1, "the control: it was put on the socket");
  assert.equal(h.t.pendingCount, 1, "sent, but the room has not said it has it");
  await Promise.resolve();
  assert.equal(s.ofType("ping").length, 2, "one ping after the handshake's, covering the edit");
  s.drop(); // no pong ever came
  assert.equal(h.t.pendingCount, 1, "the unconfirmed change went with the socket");
  assert.equal(h.last()!.queued.length, 1, "it is back on the queue, waiting");
  const s2 = join(h);
  assert.deepEqual(s2.sheetFrames().flat().map((op) => op.kind === "cell" && op.value), ["typed as the signal went"], "it was sent again");
  await confirm(s2);
  assert.equal(h.t.pendingCount, 0, "and the room's confirmation is what clears it");
});

test("⚠ a pong confirms ONLY what was sent before its ping — the control", async () => {
  const h = make();
  const s = join(h);
  h.t.client.localCell(SHEET, "r1", "c1", "first", undefined);
  await Promise.resolve(); // ping #2 covers "first"
  h.t.client.localCell(SHEET, "r1", "c2", "second", undefined);
  s.deliver({ t: "pong" }); // answers ping #2 only
  assert.equal(h.t.pendingCount, 1, "the second change was confirmed by a pong for a ping sent before it");
  await confirm(s);
  assert.equal(h.t.pendingCount, 0);
});

test("⛔ a dead link is noticed: an unconfirmed change past its deadline drops the connection — offline, and queued", async () => {
  const h = make();
  const s = join(h);
  h.t.client.localCell(SHEET, "r1", "c1", "into the void", undefined);
  await Promise.resolve();
  assert.equal(h.t.connectionState, "live");
  h.timer.fire(30_000);
  assert.equal(h.t.connectionState, "offline", "a link that never answers must not read as connected");
  assert.equal(h.last()!.queued.length, 1, "and the change is waiting, not gone");
  assert.equal(s.onmessage, null, "the dead socket is detached, so a late frame cannot land twice");
});

test("⚠ any frame from the room restarts the deadline — a slow but working link is not cut", async () => {
  const h = make();
  const s = join(h);
  h.t.client.localCell(SHEET, "r1", "c1", "x", undefined);
  await Promise.resolve();
  const deadlines = () => [...h.timer.pending.entries()].filter(([, x]) => x.ms === 30_000).map(([id]) => id);
  const before = deadlines();
  assert.equal(before.length, 1, "the control: one deadline for the outstanding ping");
  s.deliver({ t: "presence", members: [] });
  const after = deadlines();
  assert.equal(after.length, 1, "a deadline was stacked rather than replaced");
  assert.notEqual(after[0], before[0], "the frame did not start a fresh window — a slow, working link would be cut");
});

// ---------------------------------------------------------------------------
// The backlog waits for the room to accept the hello
// ---------------------------------------------------------------------------

test("⛔⛔ a REFUSED connection keeps the queue — nothing goes out before the handshake's pong", () => {
  // The room drops every frame after a fatal error. Flushed with the hello, a queue sent to a server
  // that then refused the join code was gone.
  const h = make();
  h.t.client.localCell(SHEET, "r1", "c1", "offline work", undefined);
  h.t.open();
  const s = h.sockets[0]!;
  s.open();
  assert.equal(s.sheetFrames().length, 0, "the queue went out with the hello");
  s.deliver({ t: "error", code: "unauthorized", message: "bad join code", fatal: true });
  s.drop();
  assert.equal(h.t.connectionState, "refused");
  assert.equal(h.t.pendingCount, 1, "a refused connection cost the queue");
  assert.deepEqual(h.refusedConnection, [{ code: "unauthorized", message: "bad join code" }], "and the reason reached the surface");
  // "Send now" tries again — the person may have fixed the code.
  h.t.retryNow();
  assert.equal(h.sockets.length, 2, "Send now did not dial");
});

// ---------------------------------------------------------------------------
// Order and pace
// ---------------------------------------------------------------------------

test("⛔ the backlog goes out in batches the room's limits allow — paced, in order, all of it", async () => {
  const h = make({ flushBatch: 100 });
  for (let i = 0; i < 250; i++) h.t.client.localCell(SHEET, `r${i}`, "c1", `v${i}`, undefined);
  const s = join(h);
  const counts = () => s.sheetFrames().flat().length;
  assert.equal(counts(), 100, "the first batch");
  h.timer.fire(600);
  assert.equal(counts(), 200);
  h.timer.fire(600);
  assert.equal(counts(), 250, "and the rest");
  const values = s.sheetFrames().flat().map((op) => (op.kind === "cell" ? op.value : null));
  assert.deepEqual(values, Array.from({ length: 250 }, (_, i) => `v${i}`), "written order was not kept");
  assert.ok(s.sheetFrames().every((f) => f.length <= 400), "a frame over the room's limit is refused whole");
});

test("⛔ a live edit made WHILE a backlog drains waits behind it — a cell must not overtake its row", () => {
  const h = make({ flushBatch: 1 });
  h.t.client.localRow({ kind: "row", sheetId: SHEET, rowId: "row_new", parentId: null, order: "a1" });
  h.t.client.localRow({ kind: "row", sheetId: SHEET, rowId: "row_new2", parentId: null, order: "a2" });
  const s = join(h);
  h.t.client.localCell(SHEET, "row_new2", "c1", "typed during the replay", undefined);
  h.timer.fire(600);
  h.timer.fire(600);
  assert.deepEqual(s.sheetFrames().flat().map((op) => op.kind), ["row", "row", "cell"]);
});

test("⛔ wireOrder: every column first, the rest as written, calendars and patterns after, comments last", () => {
  const e = (seq: number, op: unknown, keyspace: "sheet" | "comment" = "sheet"): QueuedChange => ({ seq, keyspace, op: op as SheetOp });
  const q = [
    e(1, { kind: "comment" }, "comment"),
    e(2, { kind: "cell", n: 1 }),
    e(3, { kind: "resourceCalendar" }),
    e(4, { kind: "column", n: 1 }),
    e(5, { kind: "row" }),
    e(6, { kind: "recurrence" }),
    e(7, { kind: "column", n: 2 }),
  ];
  assert.deepEqual(wireOrder(q).map((x) => x.seq), [4, 7, 2, 5, 3, 6, 1]);
});

// ---------------------------------------------------------------------------
// Refusals
// ---------------------------------------------------------------------------

test("⛔ a refused offline change is reported with the words captured when it was QUEUED", async () => {
  // The column may be gone by the time the room refuses it — `column-deleted` is exactly that.
  const names = new Map([["c_spare", "Spare"]]);
  const h = make({
    describe: (op) => (op.kind === "cell" ? `Row 1 “Dig” · ${names.has(op.columnId) ? `“${names.get(op.columnId)}”` : "a column no longer in this schedule"}` : undefined),
  });
  const op = h.t.client.localCell(SHEET, "r1", "c_spare", "offline value", undefined);
  names.delete("c_spare"); // a colleague deleted the column while this person was away
  const s = join(h);
  s.deliver({ t: "sheetRefused", refused: [{ op, reason: "column-deleted" }] });
  assert.deepEqual(h.refused, [{ op, reason: "column-deleted", label: "Row 1 “Dig” · “Spare”" }]);
  await confirm(s);
  assert.equal(h.t.pendingCount, 0, "a refusal is an answer: it is no longer waiting");
});

test("⛔ an offline edit to a row a colleague DELETED meanwhile is reported, not sent into the tombstone", async () => {
  // The room takes a cell for a deleted row without a word, and the row is already gone from this
  // screen — so without this the edit would vanish with nobody told.
  const h = make({ describe: (op) => (op.kind === "cell" ? `Row 1 “Dig” · “Notes” (${op.rowId})` : undefined) });
  join(h).drop();
  const doomed = h.t.client.localCell(SHEET, "dig", "notes", "typed on site", undefined);
  h.t.client.localCell(SHEET, "pour", "notes", "kept", undefined);
  h.t.open();
  const s = h.sockets[1]!;
  s.open();
  s.deliver({ t: "op", ops: [], from: "server", clock: 9 });
  s.deliver({
    t: "sheetOp",
    ops: [{ kind: "rowDelete", sheetId: SHEET, rowId: "dig", ts: 3, author: "kim#k" }],
    from: "server",
    clock: 9,
  });
  assert.deepEqual(h.refused, [{ op: doomed, reason: "row-deleted", label: "Row 1 “Dig” · “Notes” (dig)" }]);
  s.deliver({ t: "pong" });
  const sent = s.sheetFrames().flat();
  assert.deepEqual(sent.map((op) => op.kind === "cell" && op.rowId), ["pour"], "the edit to the deleted row was sent anyway, or the other one was dropped with it");
  await confirm(s);
  assert.equal(h.t.pendingCount, 0);
});

test("⛔⛔ a frame the server refuses WHOLE is retried, and after three tries REPORTED — never silently dropped", async () => {
  const h = make();
  const s = join(h);
  const op = h.t.client.localCell(SHEET, "r1", "c1", "x", undefined);
  for (let attempt = 1; attempt <= 3; attempt++) {
    await Promise.resolve();
    s.deliver({ t: "error", code: "rate_limited", message: "slow down", fatal: false });
    s.deliver({ t: "pong" });
    if (attempt < 3) {
      assert.equal(h.refused.length, 0, `reported after ${attempt} attempt(s)`);
      assert.equal(h.t.pendingCount, 1, "an errored change must stay waiting");
      h.timer.fire(1200);
    }
  }
  assert.equal(s.sheetFrames().length, 3, "it was sent three times");
  assert.deepEqual(h.refused.map((r) => ({ reason: r.reason, detail: r.detail, op: r.op })), [{ reason: "server:rate_limited", detail: "slow down", op }]);
  assert.equal(h.t.pendingCount, 0);
});

test("⛔ an error belongs to the OLDEST outstanding ping — the room answers in order", async () => {
  const h = make();
  const s = join(h);
  h.t.client.localCell(SHEET, "r1", "c1", "A", undefined);
  await Promise.resolve(); // ping covering A
  h.t.client.localCell(SHEET, "r1", "c2", "B", undefined);
  await Promise.resolve(); // ping covering B
  s.deliver({ t: "error", code: "rate_limited", message: "slow down", fatal: false }); // A's frame was refused
  s.deliver({ t: "pong" }); // A's ping
  s.deliver({ t: "pong" }); // B's ping
  const waiting = h.last()!.queued.map((e) => (e.op as SheetOp).kind === "cell" && (e.op as { value: unknown }).value);
  assert.deepEqual(waiting, ["A"], "the error was charged to the wrong frame — B was re-queued, or A was taken as confirmed");
  assert.equal(h.last()!.unconfirmed.length, 0);
});

test("⚠ an error before the handshake's pong is about the hello, not about a change — the control", async () => {
  const h = make();
  h.t.client.localCell(SHEET, "r1", "c1", "x", undefined);
  h.t.open();
  const s = h.sockets[0]!;
  s.open();
  s.deliver({ t: "error", code: "bad_message", message: "unknown field", fatal: false });
  s.deliver({ t: "pong" });
  await confirm(s);
  assert.equal(h.t.pendingCount, 0, "the queue was blamed for an error the hello caused");
});

// ---------------------------------------------------------------------------
// A restart
// ---------------------------------------------------------------------------

test("⛔⛔ a crash with changes waiting: the next session restores them AS STAMPED, back on screen, and sends them", async () => {
  const before = make();
  before.t.client.localColumn(SHEET, "col_crew", { name: "Crew", type: "text" }, "col_dur");
  const written = before.t.client.localCell(SHEET, "r1", "col_crew", "Crew A", "old");
  before.t.client.localResourceCalendar(SHEET, "res_alice", { exceptions: [] });
  before.t.comments.local({ kind: "post", commentId: "cmt_1", rowId: "r1", parentId: null, author: "me@example.com", at: 1, body: "on site" });
  // No close, no goodbye — the process is gone. All that is left is what was written as it changed.
  const blob = parseOutbox(before.disk(), KEY);
  assert.ok(blob && blob.entries.length === 4, "the outbox was not written as it changed");

  const after = make();
  after.t.restore(blob.entries);
  assert.equal(after.t.pendingCount, 4);
  assert.deepEqual(after.applied.map((op) => op.kind), ["column", "cell", "resourceCalendar"], "the screen did not get the person's own changes back");
  assert.equal(after.appliedComments.length, 1);
  assert.ok(after.t.client.lastSeen >= written.ts, "the clock must observe the restored stamps, or the next edit stamps BEHIND them");
  const s = join(after);
  const frames = s.sheetFrames();
  assert.ok(frames[0]!.every((op) => op.kind === "column"), "the column must go first, in a frame of its own");
  const sentCell = frames.flat().find((op) => op.kind === "cell")!;
  assert.deepEqual(sentCell, written, "re-stamped on restore — an old offline edit would beat everything since");
  assert.equal(s.ofType("commentOp").length, 1, "the comment was not sent");
  await confirm(s);
  assert.equal(after.t.pendingCount, 0);
});

test("⛔ the next edit after a restore stamps ABOVE the restored ones", () => {
  const before = make();
  const old = before.t.client.localCell(SHEET, "r1", "c1", "yesterday", undefined);
  const after = make();
  after.t.restore(parseOutbox(before.disk(), KEY)!.entries);
  const fresh = after.t.client.localCell(SHEET, "r1", "c1", "today", undefined);
  assert.ok(fresh.ts > old.ts);
});

// ---------------------------------------------------------------------------
// §15.4's notice: a queued change that replaced a value written meanwhile
// ---------------------------------------------------------------------------

/** Joined with Dig·Notes as Sam last wrote it (ts 4), then offline. */
function seenThenOffline() {
  const h = make();
  const s = join(h, { cells: [cell("dig", "notes", "sam's note", 4, "sam#s")] });
  s.drop();
  return h;
}

test("⛔⛔ an offline change that replaced a value written MEANWHILE is surfaced — who, theirs and mine", () => {
  const h = seenThenOffline();
  for (let i = 0; i < 4; i++) h.t.client.localCell(SHEET, "pour", `c${i}`, "x", undefined); // the clock runs on offline
  const mine = h.t.client.localCell(SHEET, "dig", "notes", "my offline note", "sam's note");
  assert.equal(mine.ts, 9, "the control: four offline edits after seeing ts 4");
  const s = join(h, undefined, 10);
  // Delta: Kim wrote Dig·Notes at ts 7 while this person was away. It is newer than what they had
  // seen (ts 4) and older than their own (ts 9), so LWW keeps theirs — and they never saw Kim's.
  s.deliver({ t: "sheetOp", ops: [cell("dig", "notes", "kim's note", 7, "kim#k")], from: "server", clock: 11 });
  assert.equal(h.applied.some((op) => op.kind === "cell" && op.value === "kim's note"), false, "LWW: the older write must not be applied");
  assert.deepEqual(h.overwrites.at(-1), [
    { sheetId: SHEET, rowId: "dig", columnId: "notes", mine: "my offline note", theirs: "kim's note", by: "kim#k" },
  ]);
});

test("⛔ two offline edits to one cell keep the FIRST one's base — the second was based on their own unsent value", () => {
  const h = seenThenOffline(); // saw Sam's ts 4
  h.t.client.localCell(SHEET, "dig", "notes", "first try", "sam's note"); // ts 5
  h.t.client.localCell(SHEET, "pour", "c1", "x", undefined); // ts 6
  h.t.client.localCell(SHEET, "pour", "c2", "x", undefined); // ts 7
  h.t.client.localCell(SHEET, "dig", "notes", "second try", "first try"); // ts 8, based on ts 5 — their own
  const s = join(h, undefined, 10);
  // Kim at ts 5: newer than Sam's 4, which is what the person had seen — so news. But it LOSES the tie
  // with their own first offline write (5, "me…" > "kim…"), so a base taken from that write hides it.
  s.deliver({ t: "sheetOp", ops: [cell("dig", "notes", "kim's note", 5, "kim#k")], from: "server", clock: 11 });
  assert.deepEqual(
    h.t.client.offlineOverwrites.map((o) => [o.mine, o.theirs]),
    [["second try", "kim's note"]],
    "a write the person never saw was taken for one they had — the base moved to their own unsent edit",
  );
});

test("⚠ the value they CHOSE to replace is not news — equal to what they had seen, no notice (control)", () => {
  const h = seenThenOffline();
  h.t.client.localCell(SHEET, "dig", "notes", "my offline note", "sam's note");
  const s = join(h, undefined, 10);
  s.deliver({ t: "sheetOp", ops: [cell("dig", "notes", "sam's note", 4, "sam#s")], from: "server", clock: 11 });
  assert.equal(h.overwrites.length, 0, "the value the person overwrote knowingly was reported as written meanwhile");
});

test("⚠ a colleague who wrote the SAME value meanwhile lost nothing — no notice (control)", () => {
  const h = seenThenOffline();
  for (let i = 0; i < 4; i++) h.t.client.localCell(SHEET, "pour", `c${i}`, "x", undefined);
  h.t.client.localCell(SHEET, "dig", "notes", "agreed", "sam's note");
  const s = join(h, undefined, 10);
  s.deliver({ t: "sheetOp", ops: [cell("dig", "notes", "agreed", 7, "kim#k")], from: "server", clock: 11 });
  assert.equal(h.overwrites.length, 0, "two people typing the same thing is not an overwrite");
});

test("⚠ older than what they had seen is history, not news — no notice (control)", () => {
  const h = seenThenOffline();
  h.t.client.localCell(SHEET, "dig", "notes", "my offline note", "sam's note");
  const s = join(h, undefined, 10);
  s.deliver({ t: "sheetOp", ops: [cell("dig", "notes", "ancient", 3, "kim#k")], from: "server", clock: 11 });
  assert.equal(h.overwrites.length, 0);
});

test("⚠ a LIVE edit that wins a race raises no offline notice — §13.3's banner is the other side's (control)", () => {
  const h = make();
  const s = join(h, { cells: [cell("dig", "notes", "sam's note", 4, "sam#s")] });
  for (let i = 0; i < 4; i++) h.t.client.localCell(SHEET, "pour", `c${i}`, "x", undefined);
  const mine = h.t.client.localCell(SHEET, "dig", "notes", "typed live", "sam's note");
  // The same numbers as the offline case — newer than the base, older than mine — so only "live" differs.
  assert.equal(mine.ts, 9);
  s.deliver({ t: "sheetOp", ops: [cell("dig", "notes", "kim's note", 7, "kim#k")], from: "kim", clock: 6 });
  assert.equal(h.overwrites.length, 0, "a live race was reported as an offline overwrite");
});

test("⛔ after a RESTART the reconnect snapshot is raced, not written over the queue — and the notice still comes", () => {
  const before = seenThenOffline();
  before.t.client.localCell(SHEET, "pour", "notes", "also mine", undefined);
  const mine = before.t.client.localCell(SHEET, "dig", "notes", "my offline note", "sam's note");
  assert.equal(mine.ts, 6, "the control: seen ts 4, one offline edit before this one");
  const after = make();
  after.t.restore(parseOutbox(before.disk(), KEY)!.entries);
  // A fresh session has no `since`, so the room sends its whole state. Kim's write is in it.
  join(after, {
    cells: [cell("dig", "notes", "kim's note", mine.ts - 1, "kim#k"), cell("pour", "name", "Pour slab", 2, "sam#s")],
  });
  const hydratedCells = after.hydrated[0]!.cells as SheetOp[];
  assert.equal(hydratedCells.some((c) => c.kind === "cell" && c.columnId === "notes"), false, "the snapshot was written over the person's queued change");
  assert.ok(hydratedCells.some((c) => c.kind === "cell" && c.value === "Pour slab"), "the control: what the queue does not beat is hydrated");
  assert.deepEqual(after.overwrites.at(-1)?.map((o) => [o.rowId, o.theirs, o.by]), [["dig", "kim's note", "kim#k"]]);
});

test("⛔ a snapshot value that BEATS the queued change is hydrated, and becomes §13.3's conflict", () => {
  const before = seenThenOffline();
  const mine = before.t.client.localCell(SHEET, "dig", "notes", "my offline note", "sam's note");
  const after = make();
  after.t.restore(parseOutbox(before.disk(), KEY)!.entries);
  join(after, { cells: [cell("dig", "notes", "kim's later note", mine.ts + 5, "kim#k")] });
  assert.ok((after.hydrated[0]!.cells as SheetOp[]).some((c) => c.kind === "cell" && c.value === "kim's later note"));
  assert.deepEqual(after.t.client.conflicts.map((c) => [c.mine, c.theirs]), [["my offline note", "kim's later note"]]);
  assert.equal(after.t.client.offlineOverwrites.length, 0, "a change that LOST is a conflict, not an overwrite");
});

test("⚠ a session that went offline before it ever saw the room compares the value it replaced", () => {
  const h = make(); // never joined: no stamps at all
  const mine = h.t.client.localCell(SHEET, "dig", "notes", "mine", "what the file said");
  // ts 1 by "ann…" LOSES the tie to "me…" at ts 1, so the room keeps this person's value — the case
  // where the notice is decided at all.
  join(h, { cells: [cell("dig", "notes", "what the file said", mine.ts, "ann#a")] }, 3);
  assert.equal(h.t.client.conflicts.length, 0, "the control: the person's value won, so this is not a conflict");
  assert.equal(h.t.client.offlineOverwrites.length, 0, "the value the person replaced was reported as news");
  const h2 = make();
  h2.t.client.localCell(SHEET, "dig", "notes", "mine", "what the file said");
  join(h2, { cells: [cell("dig", "notes", "kim changed it", 1, "kim#k")] }, 3);
  assert.deepEqual(h2.t.client.offlineOverwrites.map((o) => o.theirs), ["kim changed it"]);
});
