/**
 * The collaboration transport — `spec.md` §13.3, `plan.md` A16.
 *
 * ⚠ **The socket is a fake, and every one of these is a decision about what happens
 * when the network misbehaves** — which is the half of collaboration that cannot be
 * checked by opening two browser windows on a good day.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { SheetTransport, type SocketLike } from "./transport";
import { CLIENT_PRODUCT, HANDSHAKE_SCHEMA_VERSION, PRODUCT_SCHEMA_VERSION, PROTOCOL_VERSION } from "./protocol";
import type { SheetOp } from "../model/wire";
import type { CommentOp } from "../model/commentWire";

const ROOM = "project:p1";
const SHEET = "sht_1";

/** A socket whose lifecycle the test drives, recording what was sent. */
class FakeSocket implements SocketLike {
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onclose: ((e?: { code?: number; reason?: string }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  closed = false;

  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {
    this.closed = true;
    this.onclose?.();
  }
  /** Pretend the server accepted the connection. */
  open(): void {
    this.onopen?.();
  }
  /** Pretend the server sent a frame. */
  deliver(frame: unknown): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  /** Pretend the connection dropped without us asking. */
  drop(ev?: { code?: number; reason?: string }): void {
    this.onclose?.(ev);
  }
  /** Frames of one type that this socket was asked to send. */
  ofType(t: string): Record<string, unknown>[] {
    return this.sent.filter((m): m is Record<string, unknown> => (m as { t?: string }).t === t);
  }
}

function harness(overrides: Partial<Parameters<typeof makeTransport>[0]> = {}) {
  return makeTransport(overrides);
}

function makeTransport(o: {
  autoReconnect?: boolean;
} = {}) {
  const sockets: FakeSocket[] = [];
  const applied: SheetOp[] = [];
  const states: string[] = [];
  const peers: unknown[][] = [];
  const refused: { op: SheetOp; reason: string }[][] = [];
  const hydrated: { sheetId: string; derivedColumnIds: string[] }[] = [];
  const delays: number[] = [];
  const appliedComments: CommentOp[] = [];
  const commentRefused: { op: CommentOp; reason: string }[][] = [];
  /**
   * ⚠⚠ **Every call to `onConflicts`, not the conflict list.** Nothing wired this
   * callback until sweep fifteen (2026-09-02): the §13.3 test below reads
   * `t.client.conflicts` directly, which is the same answer arrived at without going
   * through the transport's decision about WHETHER to call. So the guard
   * `if (result.conflicts.length > 0)` could be relaxed to `>= 0` — announcing a
   * conflict on every batch that ever arrives — with the whole suite green.
   */
  const historyCalls: { sheetId: string; entries: unknown[]; total: number; hasMore?: boolean }[] = [];
  const conflictCalls: unknown[][] = [];
  const t = new SheetTransport({
    url: "ws://x",
    room: ROOM,
    clientId: "ME",
    token: "",
    identity: "me@example.com",
    author: "me",
    name: "Me",
    color: "#f00",
    apply: (op) => applied.push(op),
    onState: (s) => states.push(s),
    onPeers: (p) => peers.push(p),
    onRefused: (r) => refused.push(r),
    onHydrate: (sheetId, state) => hydrated.push({ sheetId, derivedColumnIds: state.derivedColumnIds }),
    applyComment: (op) => appliedComments.push(op),
    onCommentRefused: (r) => commentRefused.push(r),
    onHistory: (sheetId, entries, total, hasMore) => historyCalls.push({ sheetId, entries, total, hasMore }),
    onConflicts: (c) => conflictCalls.push([...c]),
    connect: () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
    // Record the delay and only re-dial when the test asks for it.
    schedule: (fn, ms) => {
      delays.push(ms);
      if (o.autoReconnect) fn();
    },
    backoffMs: 100,
    maxBackoffMs: 800,
  });
  return { t, sockets, applied, states, peers, refused, hydrated, delays, appliedComments, commentRefused, historyCalls, conflictCalls };
}

const remote = (rowId: string, columnId: string, value: unknown, ts: number, author = "sam"): SheetOp => ({
  kind: "cell",
  sheetId: SHEET,
  rowId,
  columnId,
  value: value as string,
  ts,
  author,
});

/** Open the transport and complete the handshake. */
function live(h: ReturnType<typeof makeTransport>) {
  h.t.open();
  h.sockets[0]!.open();
  h.sockets[0]!.deliver({
    t: "welcome",
    clientId: "ME",
    snapshot: { room: ROOM, clock: 7, markups: {}, layers: {} },
    members: [{ clientId: "ME", presence: { name: "Me", color: "#f00" } }],
    clock: 7,
  });
  // The handshake's pong — the room answers frames in order, so it follows the welcome (§15.4).
  h.sockets[0]!.deliver({ t: "pong" });
  return h.sockets[0]!;
}

/**
 * The room confirms what was sent: the transport pings once per turn (a microtask), and the pong
 * says every frame before that ping was handled.
 */
async function confirm(s: FakeSocket) {
  await Promise.resolve();
  s.deliver({ t: "pong" });
}

// ---------------------------------------------------------------------------
// The handshake
// ---------------------------------------------------------------------------

test("the hello carries the protocol, the schema gate, the room and the identity", () => {
  const h = harness();
  h.t.open();
  h.sockets[0]!.open();
  const hello = h.sockets[0]!.ofType("hello")[0]!;
  assert.equal(hello.protocol, PROTOCOL_VERSION);
  assert.equal(hello.schemaVersion, HANDSHAKE_SCHEMA_VERSION);
  assert.equal(hello.product, CLIENT_PRODUCT);
  assert.equal(hello.productSchemaVersion, PRODUCT_SCHEMA_VERSION);
  assert.equal(hello.room, ROOM);
  assert.equal(hello.identity, "me@example.com");
  assert.equal(hello.since, undefined, "a first join asks for no delta");
});

test("⚠ a RECONNECT asks for the gap from the last clock it saw", () => {
  // Without `since` every reconnect costs a full snapshot of the reader's slice,
  // and on a phone on site that is the difference between usable and not.
  const h = harness();
  live(h);
  h.sockets[0]!.drop();
  h.delays.length = 0;
  h.t.open(); // the test drives the re-dial rather than waiting on a timer
  h.sockets[1]!.open();
  assert.equal(h.sockets[1]!.ofType("hello")[0]!.since, 7);
});

// ---------------------------------------------------------------------------
// Live cells
// ---------------------------------------------------------------------------

test("a remote op is applied locally", () => {
  const h = harness();
  const s = live(h);
  s.deliver({ t: "sheetOp", ops: [remote("r1", "c1", "Excavate", 10)], from: "sam", clock: 8 });
  assert.equal(h.applied.length, 1);
  assert.equal(h.applied[0]?.kind === "cell" && h.applied[0].value, "Excavate");
});

test("a local edit goes out as a sheetOp frame", () => {
  const h = harness();
  const s = live(h);
  h.t.client.localCell(SHEET, "r1", "c1", "mine");
  const frames = s.ofType("sheetOp");
  assert.equal(frames.length, 1);
  assert.equal((frames[0]!.ops as SheetOp[]).length, 1);
});

test("⚠ a malformed frame is ignored WITHOUT advancing the clock", () => {
  // A frame this build cannot parse must not be skipped past: advancing the clock
  // would make the next reconnect ask for everything AFTER it, so the op it could
  // not read is never seen again by any means.
  const h = harness();
  const s = live(h);
  s.deliver({ t: "sheetOp", ops: [{ kind: "cell", sheetId: SHEET }], from: "x", clock: 99 });
  assert.equal(h.applied.length, 0, "a half-parsed op was applied");
  h.t.close();
  h.t.open();
  h.sockets[1]!.open();
  assert.equal(h.sockets[1]!.ofType("hello")[0]!.since, 7, "the clock advanced past a frame we could not read");
});

test("a markup broadcast advances the clock without being applied", () => {
  // It is the ROOM's clock. A Sequence client that ignored it would re-request every
  // markup op on every reconnect, forever.
  const h = harness();
  const s = live(h);
  s.deliver({ t: "op", ops: [{}], from: "editor", clock: 42 });
  assert.equal(h.applied.length, 0);
  h.t.close();
  h.t.open();
  h.sockets[1]!.open();
  assert.equal(h.sockets[1]!.ofType("hello")[0]!.since, 42);
});

// ---------------------------------------------------------------------------
// A16 — the pending queue
// ---------------------------------------------------------------------------

test("⚠ an edit made OFFLINE is queued, not dropped", () => {
  // A16: the cache "carries a queue of pending local ops". A scheduler who edits on
  // site with no signal must not silently lose the edit.
  const h = harness();
  live(h);
  h.sockets[0]!.drop();
  h.t.client.localCell(SHEET, "r1", "c1", "typed on site");
  assert.equal(h.t.pendingCount, 1);
  assert.equal(h.t.connectionState, "offline");
});

test("⚠ the queue flushes on reconnect, and the ops keep their ORIGINAL stamps", async () => {
  // Re-stamping on flush would make an hour-old offline edit beat everything that
  // happened while its author was away — and it would make §13.3's banner
  // unreachable, because a re-stamped op always wins.
  const h = harness();
  live(h);
  const s1 = h.sockets[0]!;
  s1.drop();
  const authored = h.t.client.localCell(SHEET, "r1", "c1", "typed on site");
  h.t.open();
  const s2 = h.sockets[1]!;
  s2.open();
  // §15.4: not with the hello — a room that refuses the hello drops every frame after it.
  assert.equal(s2.ofType("sheetOp").length, 0, "the queue went out before the room accepted the hello");
  s2.deliver({ t: "pong" });
  const frames = s2.ofType("sheetOp");
  assert.equal(frames.length, 1, "the queue did not flush");
  const flushed = (frames[0]!.ops as SheetOp[])[0]!;
  assert.equal(flushed.ts, authored.ts, "the op was re-stamped on flush");
  await confirm(s2);
  assert.equal(h.t.pendingCount, 0);
});

test("presence is NOT queued — a stale cursor is a lie by the time it lands", () => {
  // §13.3 requires a dropped connection to remove somebody rather than leave them
  // somewhere they no longer are.
  const h = harness();
  live(h);
  h.sockets[0]!.drop();
  h.t.setPresence({ sheetId: SHEET, rowId: "r1", columnId: "c1", editing: true });
  h.t.open();
  h.sockets[1]!.open();
  assert.equal(h.sockets[1]!.ofType("presence").length, 0, "a stale presence was replayed");
  // …though the NEXT hello carries the current position, which is the honest route.
  assert.deepEqual((h.sockets[1]!.ofType("hello")[0]!.presence as { sheet?: unknown }).sheet, {
    sheetId: SHEET,
    rowId: "r1",
    columnId: "c1",
    editing: true,
  });
});

// ---------------------------------------------------------------------------
// Reconnection policy
// ---------------------------------------------------------------------------

test("⚠ backoff doubles and is CAPPED", () => {
  // An unbounded retry loop against a server that is down is a denial of service
  // aimed at your own infrastructure, delivered by every client at once.
  const h = harness({ autoReconnect: true });
  live(h);
  for (let i = 0; i < 6; i++) h.sockets.at(-1)!.drop();
  assert.deepEqual(h.delays, [100, 200, 400, 800, 800, 800]);
});

test("graceful 1001 server_shutdown resets backoff and reconnects as offline", () => {
  const h = harness({ autoReconnect: true });
  live(h);
  // Escalate backoff twice first: 100 -> 200 -> 400
  for (let i = 0; i < 3; i++) h.sockets.at(-1)!.drop();
  assert.deepEqual(h.delays, [100, 200, 400]);

  h.t.client.localCell(SHEET, "r1", "c1", "queued during shutdown");
  h.sockets.at(-1)!.drop({ code: 1001, reason: "server_shutdown" });
  assert.equal(h.states.includes("offline"), true);
  assert.equal(h.t.connectionState, "connecting", "immediate auto-reconnect restarted via fresh dial");
  assert.equal(h.t.pendingCount, 1);
  assert.deepEqual(h.delays, [100, 200, 400, 100], "1001 server_shutdown resets backoff to initial delay");
});

test("⚠ a FATAL error stops the retry loop", () => {
  // Reconnecting forever after `unauthorized` or `schema_mismatch` hammers the
  // server with a request that cannot start succeeding, and hides the real problem.
  const h = harness({ autoReconnect: true });
  const s = live(h);
  s.deliver({ t: "error", code: "unauthorized", message: "bad token", fatal: true });
  assert.equal(h.t.connectionState, "refused");
  s.drop();
  assert.deepEqual(h.delays, [], "a fatal refusal scheduled a reconnect anyway");
});

test("⚠ a reconnect already SCHEDULED does not fire after a refusal", () => {
  // The case `closedByUs` uniquely covers, and a mutation showed nothing tested it:
  // the `state === "refused"` check in `onclose` alone makes the other assertions
  // pass, so the guard inside the scheduled callback was invisible. Two drops can
  // race — a callback queued before the refusal must not dial afterwards, or a
  // client with a bad token reconnects on a timer nobody can see.
  const pending: (() => void)[] = [];
  const sockets: FakeSocket[] = [];
  const t = new SheetTransport({
    url: "ws://x",
    room: ROOM,
    clientId: "ME",
    token: "",
    author: "me",
    name: "Me",
    color: "#f00",
    apply: () => {},
    connect: () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
    schedule: (fn) => void pending.push(fn),
    backoffMs: 1,
  });
  t.open();
  sockets[0]!.open();
  sockets[0]!.drop(); // queues a reconnect
  assert.equal(pending.length, 1);

  t.open(); // a manual re-dial wins the race
  sockets[1]!.open();
  sockets[1]!.deliver({ t: "error", code: "unauthorized", message: "no", fatal: true });
  assert.equal(t.connectionState, "refused");

  pending[0]!(); // the stale callback fires
  assert.equal(sockets.length, 2, "a refused client re-dialled from a stale timer");
});

test("a NON-fatal error does not stop the retry loop — the control", () => {
  const h = harness({ autoReconnect: true });
  const s = live(h);
  s.deliver({ t: "error", code: "rate_limited", message: "slow down", fatal: false });
  assert.equal(h.t.connectionState, "live");
  s.drop();
  assert.equal(h.delays.length, 1);
});

test("a deliberate close does not reconnect", () => {
  const h = harness({ autoReconnect: true });
  live(h);
  h.t.close();
  assert.deepEqual(h.delays, []);
  assert.equal(h.t.connectionState, "idle");
});

// ---------------------------------------------------------------------------
// The welcome, and presence
// ---------------------------------------------------------------------------

test("⚠ the welcome's narrowed sheet is hydrated, derived ids included", () => {
  const h = harness();
  h.t.open();
  h.sockets[0]!.open();
  h.sockets[0]!.deliver({
    t: "welcome",
    clientId: "ME",
    snapshot: {
      room: ROOM,
      clock: 3,
      markups: {},
      layers: {},
      sheet: { [SHEET]: { rows: [], cells: [], derivedColumnIds: ["start"] } },
    },
    members: [],
    clock: 3,
  });
  assert.deepEqual(h.hydrated, [{ sheetId: SHEET, derivedColumnIds: ["start"] }]);
});

test("a welcome with NO sheet hydrates nothing — a grantless connection", () => {
  // The control, and the honest behaviour when the host issues no grant: the
  // client is connected and holds nothing, rather than inventing a sheet.
  const h = harness();
  live(h);
  assert.deepEqual(h.hydrated, []);
});

test("⚠ this client is dropped from its own peer list", () => {
  // The server sends it deliberately — a reader absent from their own roster reads
  // as "not connected" — so the filtering happens here, where "me" is known.
  const h = harness();
  const s = live(h);
  s.deliver({
    t: "presence",
    members: [
      { clientId: "ME", presence: { name: "Me", color: "#f00" } },
      { clientId: "SAM", presence: { name: "Sam", color: "#0f0", sheet: { sheetId: SHEET, rowId: "r1", columnId: null, editing: false } } },
    ],
  });
  const latest = h.peers.at(-1)!;
  assert.deepEqual(latest.map((p) => (p as { clientId: string }).clientId), ["SAM"]);
});

test("⚠ a peer's row-only anchor survives the trip — it is not 'incomplete'", () => {
  // §13.3: a row with no column is a whole-row selection OR a withheld column, and
  // the two must stay indistinguishable. A transport that dropped it as malformed
  // would undo the server's narrowing.
  const h = harness();
  const s = live(h);
  s.deliver({
    t: "presence",
    members: [
      { clientId: "SAM", presence: { name: "Sam", color: "#0f0", sheet: { sheetId: SHEET, rowId: "r1", columnId: null, editing: false } } },
    ],
  });
  const sam = h.peers.at(-1)![0] as { sheet?: { rowId: string | null; columnId: string | null } };
  assert.equal(sam.sheet?.rowId, "r1");
  assert.equal(sam.sheet?.columnId, null);
});

test("an unknown presence field does not take the whole roster down", () => {
  // The server may add a field before Sequence learns about it. Refusing the frame
  // would drop collaboration over a change that did not concern us.
  const h = harness();
  const s = live(h);
  s.deliver({
    t: "presence",
    members: [{ clientId: "SAM", presence: { name: "Sam", color: "#0f0", somethingNew: 1 } }],
  });
  assert.equal((h.peers.at(-1)! as { clientId: string }[])[0]?.clientId, "SAM");
});

// ---------------------------------------------------------------------------
// Refusals and conflicts
// ---------------------------------------------------------------------------

test("a refusal is surfaced with the server's reason", () => {
  const h = harness();
  const s = live(h);
  s.deliver({
    t: "sheetRefused",
    refused: [{ op: remote("r1", "start", "2026-01-05", 11, "me"), reason: "derived-column" }],
  });
  assert.equal(h.refused.at(-1)?.[0]?.reason, "derived-column");
});

test("⚠ §13.3 — an overwrite of this person's value reaches the conflict list", () => {
  // End to end through the transport: local edit out, remote overwrite in, banner
  // data available with who did it and what to put back.
  const conflicts: unknown[][] = [];
  const h = makeTransport();
  const s = live(h);
  h.t.client.localCell(SHEET, "r1", "c1", "my value");
  s.deliver({ t: "sheetOp", ops: [remote("r1", "c1", "their value", 5_000, "sam")], from: "sam", clock: 20 });
  conflicts.push([...h.t.client.conflicts]);
  assert.equal(h.t.client.conflicts.length, 1);
  assert.equal(h.t.client.conflicts[0]?.by, "sam");
  assert.equal(h.t.client.conflicts[0]?.mine, "my value");
  // …and restoring puts it back on the wire with a fresh, winning stamp.
  const restored = h.t.client.restore(h.t.client.conflicts[0]!);
  assert.ok(restored.ts > 5_000);
  assert.equal(s.ofType("sheetOp").length, 2);
});

// ---------------------------------------------------------------------------
// §13.1's comments on the wire — D18, ROADMAP 4.4
//
// ⚠ These frames landed in the servers repo FIRST (`@02a2123`). Coupling 4: the
// envelope is theirs, so anything asserted here is a mirror, never a proposal.
// ---------------------------------------------------------------------------

const postOp = (commentId: string, ts: number, author = "sam"): CommentOp => ({
  kind: "post",
  commentId,
  rowId: "row_1",
  parentId: null,
  author: `${author}@x`,
  at: 1_800_000_000_000,
  body: "have a look",
  stamp: { ts, author },
});

test("a broadcast comment op is applied and advances the room clock", () => {
  const h = harness();
  const s = live(h);
  s.deliver({ t: "commentOp", ops: [postOp("cmt_1", 9)], from: "SAM", clock: 12 });
  assert.equal(h.appliedComments.length, 1);
  assert.equal(h.appliedComments[0]!.commentId, "cmt_1");
  // The clock advanced, so a reconnect asks from 12 rather than replaying from 7.
  s.drop();
  h.t.open();
  h.sockets[1]!.open();
  assert.equal(h.sockets[1]!.ofType("hello")[0]!.since, 12);
});

test("a comment refusal is surfaced with the server's reason discriminator", () => {
  const h = harness();
  const s = live(h);
  s.deliver({ t: "commentRefused", refused: [{ op: postOp("cmt_1", 9), reason: "row" }] });
  assert.equal(h.commentRefused.length, 1);
  assert.equal(h.commentRefused[0]![0]!.reason, "row");
});

test("a local comment goes out as its own frame, not folded into sheetOp", () => {
  const h = harness();
  const s = live(h);
  h.t.comments.local({ kind: "resolve", commentId: "cmt_1", resolved: true, at: 1, by: "me@x" });
  assert.equal(s.ofType("commentOp").length, 1);
  assert.equal(s.ofType("sheetOp").length, 0);
});

test("⚠ a comment written OFFLINE is queued, counted, and flushed on reconnect", async () => {
  const h = harness();
  h.t.comments.local({ kind: "post", commentId: "cmt_offline", rowId: "row_1", parentId: null, author: "me@x", at: 1, body: "on site" });
  assert.equal(h.t.pendingCount, 1, "A16's queue counts BOTH keyspaces, or a surface lies about what is unsent");
  const s = live(h);
  const sent = s.ofType("commentOp");
  assert.equal(sent.length, 1);
  assert.equal((sent[0]!.ops as CommentOp[])[0]!.commentId, "cmt_offline");
  assert.equal(h.t.pendingCount, 1, "§15.4: sent is not taken — it counts until the room confirms it");
  await confirm(s);
  assert.equal(h.t.pendingCount, 0);
});

test("⚠⚠ a queued comment is replayed AS STAMPED, never re-stamped on flush", () => {
  const h = harness();
  const op = h.t.comments.local({ kind: "post", commentId: "cmt_offline", rowId: "row_1", parentId: null, author: "me@x", at: 1, body: "on site" });
  const stampedAt = op.stamp.ts;
  const s = live(h);
  const flushed = (s.ofType("commentOp")[0]!.ops as CommentOp[])[0]!;
  assert.deepEqual(flushed.stamp, { ts: stampedAt, author: "me" },
    "re-stamping would make an hour-old offline comment beat everything that happened while its author was away");
});

test("⚠ pending SHEET ops flush before pending comments — a comment names a row", () => {
  const h = harness();
  h.t.comments.local({ kind: "post", commentId: "cmt_1", rowId: "row_1", parentId: null, author: "me@x", at: 1, body: "x" });
  h.t.client.localRow({ kind: "row", sheetId: SHEET, rowId: "row_1", parentId: null, order: "a0" });
  const s = live(h);
  const kinds = s.sent.map((m) => (m as { t: string }).t).filter((t) => t === "sheetOp" || t === "commentOp");
  assert.deepEqual(kinds, ["sheetOp", "commentOp"],
    "the room narrows a comment on its row, so a reader not yet told the row exists is one the fan-out withholds it from");
});

// ---------------------------------------------------------------------------
// Hydration on JOIN — the servers half landed at Server `e7db62e`
//
// ⚠ Sequence needs NO new frame for this: the room sends the existing `commentOp`
// broadcast after the welcome. These assert that the reuse actually works, because
// "it should just work" is not a thing this product gets to assume — the batch has
// a shape live traffic never has (a post whose body is empty, followed by the edit
// that fills it), and it must converge to what the room holds.
// ---------------------------------------------------------------------------

test("⚠⚠ a hydration batch — REDACTED post then its edit — converges to the current body", () => {
  const h = harness();
  const s = live(h);
  s.deliver({
    t: "commentOp",
    from: "server",
    clock: 30,
    ops: [
      // The room empties a superseded body rather than shipping the old text.
      { ...postOp("cmt_1", 9), body: "" },
      { kind: "edit", commentId: "cmt_1", body: "revised", editedAt: 5, stamp: { ts: 12, author: "sam" } },
    ],
  });
  assert.deepEqual(h.appliedComments.map((o) => o.kind), ["post", "edit"]);
  assert.equal(h.appliedComments[0]!.kind === "post" && h.appliedComments[0]!.rowId, "row_1");
});

test("⚠ re-hydration on RECONNECT is idempotent — the room re-sends the whole state", () => {
  // The reconnect path has no comment op-log, so it replays everything. Nothing must
  // be applied twice: the ops are stamped, so a repeat loses LWW.
  const h = harness();
  const s = live(h);
  const batch = { t: "commentOp", from: "server", clock: 30, ops: [postOp("cmt_1", 9)] };
  s.deliver(batch);
  assert.equal(h.appliedComments.length, 1, "the control — it applied the first time");
  s.deliver(batch);
  assert.equal(h.appliedComments.length, 1, "a replayed hydration was applied twice");
});

// ---------------------------------------------------------------------------
// ⚠⚠ THREE GUARDS THAT DECIDE WHETHER TO SPEAK AT ALL — sweep fifteen, 2026-09-02
//
// All three survived mutation, and they share one shape: the tests around them
// asserted what was SENT or what was COMPUTED, and never whether the transport
// decided to send or announce it in the first place. A `state === "live"` inverted
// to `!==`, or a `length > 0` relaxed to `>= 0`, changes nothing any existing
// fixture looks at.
// ---------------------------------------------------------------------------

test("⚠⚠ A5's declaration goes out WHEN LIVE — the room refuses every cell op without it", () => {
  // `declareDerivedColumns` is the only thing that tells the room which columns the
  // engine owns, and a room without it answers every cell edit with
  // `columns-undeclared`. Inverted, the declaration is sent while merely CONNECTING
  // — where `socket?.send` still has a socket, so it goes out before the handshake
  // the server needs to attribute it — and never once the connection is live.
  const h = harness();
  const s = live(h);
  h.t.declareDerivedColumns(SHEET, ["start", "finish"]);
  const frames = s.ofType("sheetColumns");
  assert.equal(frames.length, 1, "the derived-column declaration was never sent while live");
  assert.equal(frames[0]!.sheetId, SHEET);
  assert.deepEqual(frames[0]!.derivedColumnIds, ["start", "finish"]);
});

test("⚠ a declaration made BEFORE the connection is held and re-sent on the handshake — the control", () => {
  // The other half of the same guard: not queued as an op, but kept as session state
  // and replayed, because a room that restarted has forgotten it.
  const h = harness();
  h.t.declareDerivedColumns(SHEET, ["start"]);
  h.t.open();
  assert.equal(h.sockets[0]!.ofType("sheetColumns").length, 0, "a declaration went out before the socket opened");
  h.sockets[0]!.open();
  assert.equal(h.sockets[0]!.ofType("sheetColumns").length, 1, "the declaration was not replayed on the handshake");
});

test("⚠⚠ an ordinary batch with NO conflict does not announce one", () => {
  // `if (result.conflicts.length > 0)` relaxed to `>= 0` fires the callback on every
  // batch that ever arrives. §13.3's banner would then be raised — with an empty list
  // — for every remote edit in the room, which is the surest way to make the real
  // ones ignored. ⚠ Nothing read this callback at all before this test: the §13.3
  // test above reads `t.client.conflicts`, which never asks whether it was CALLED.
  const h = harness();
  const s = live(h);
  s.deliver({ t: "sheetOp", ops: [remote("r1", "c1", "theirs", 10, "sam")], from: "sam", clock: 8 });
  assert.equal(h.applied.length, 1, "the control — the op did arrive and was applied");
  assert.deepEqual(h.conflictCalls, [], "a conflict was announced for a batch that had none");
});

test("⚠ a batch that DOES overwrite this person announces exactly once — the control", () => {
  const h = harness();
  const s = live(h);
  h.t.client.localCell(SHEET, "r1", "c1", "mine");
  s.deliver({ t: "sheetOp", ops: [remote("r1", "c1", "theirs", 5_000, "sam")], from: "sam", clock: 20 });
  assert.equal(h.conflictCalls.length, 1);
  assert.equal(h.conflictCalls[0]!.length, 1);
});

test("⚠⚠ a history request is sent WHEN LIVE, supports pagination cursor before, and forwards hasMore", () => {
  // §13.4 is a request, not a subscription. Inverted, the panel asks for history
  // exactly when there is no connection to answer it and never when there is — so
  // the history pane is empty forever and nothing anywhere reports a failure.
  const h = harness();
  const s = live(h);
  h.t.requestHistory(SHEET, 50, 1700000000);
  const frames = s.ofType("sheetHistoryReq");
  assert.equal(frames.length, 1, "a history request was not sent on a live connection");
  assert.equal(frames[0]!.sheetId, SHEET);
  assert.equal(frames[0]!.limit, 50);
  assert.equal(frames[0]!.before, 1700000000);

  s.deliver({
    t: "sheetHistory",
    sheetId: SHEET,
    entries: [{ id: "e1", sheetId: SHEET, at: 1699999000, author: "alice", kind: "row", rowId: "r1" }],
    total: 5,
    hasMore: true,
  });
  assert.equal(h.historyCalls.length, 1);
  assert.equal(h.historyCalls[0]!.hasMore, true);
  assert.equal(h.historyCalls[0]!.total, 5);
});

test("⚠ a history request while OFFLINE is dropped, not queued — the control", () => {
  // A16's queue is for work that must not be lost. A refresh of a panel replayed on
  // reconnect is a stale question asked again.
  const h = harness();
  h.t.open();
  h.t.requestHistory(SHEET);
  assert.equal(h.sockets[0]!.ofType("sheetHistoryReq").length, 0, "a history request went out before the connection was live");
});
