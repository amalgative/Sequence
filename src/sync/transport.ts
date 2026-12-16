/**
 * The collaboration transport — `spec.md` §13.3, `plan.md` A6/A16. ROADMAP 4.3.
 *
 * Dials the room, drives `SheetSyncClient` with what arrives, and puts what that
 * client produces on the wire. Everything decided here is about the *connection*;
 * every convergence decision lives in `client.ts`, which is pure and knows nothing
 * about sockets.
 *
 * ⚠ **The socket and the timer are injected**, so this is testable without a server
 * and without sleeping. Not a testing nicety: `plan.md` A1 puts everything the two
 * shells disagree about behind an adapter, and "how do I get a WebSocket" is one of
 * those things — Tauri's webview dials out, and a browser build may be behind a
 * proxy that rewrites the URL.
 *
 * ⚠ **Offline edits are QUEUED, and replayed AS STAMPED.** A16: the file "carries a
 * queue of pending local ops; on reconnect the queue replays and every cell that
 * lost its race is surfaced with both values and a choice". Re-stamping on flush
 * would make an hour-old offline edit beat everything that happened while its author
 * was away — the opposite of what LWW should conclude, and it would make the
 * conflict banner unreachable, because a re-stamped op always wins.
 */

import { identityOf, SheetSyncClient, type Conflict, type OfflineOverwrite } from "./client";
import { sameOp, type QueuedChange } from "./outbox";
import { CommentSyncClient } from "./commentClient";
import { Lamport } from "./lww";
import type { Peer } from "./presence";
import {
  ColumnOpSchema,
  entityKey,
  RecurrenceOpSchema,
  ResourceCalendarOpSchema,
  ScenarioOpSchema,
  type ColumnOp,
  type SheetOp,
  type SheetPresence,
} from "../model/wire";
import type { CommentOp } from "../model/commentWire";
import {
  CLIENT_PRODUCT,
  HANDSHAKE_SCHEMA_VERSION,
  PRODUCT_SCHEMA_VERSION,
  PROTOCOL_VERSION,
  ServerFrameSchema,
  type ServerFrame,
} from "./protocol";

/** The slice of `WebSocket` this module uses. Kept small so a fake is honest. */
export interface SocketLike {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onclose: ((e?: { code?: number; reason?: string }) => void) | null;
  onerror: ((e: unknown) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
}

export type ConnectionState = "idle" | "connecting" | "live" | "offline" | "refused";

export interface TransportOptions {
  url: string;
  room: string;
  clientId: string;
  /** Licence / seat / room-code credential. Opaque here. */
  token: string;
  /** Stable user identity — what the host resolves a grant against. */
  identity?: string;
  /** The LWW author id. ⚠ Stable per USER; see `SheetSyncOptions.author`. */
  author: string;
  name: string;
  color: string;

  /** Apply a winning remote op to local state. */
  apply: (op: SheetOp) => void;
  /**
   * The reader's narrowed sheet state from `welcome`, for a fresh load.
   *
   * ⚠ Rows and cells only, in effect: the state's `calendars` (wire 1.1.0) are replayed through the
   * LWW client by the transport itself — `hydrateCalendars` says why.
   */
  onHydrate?: (sheetId: string, state: { rows: unknown[]; cells: unknown[]; derivedColumnIds: string[] }) => void;
  onPeers?: (peers: Peer[]) => void;
  onConflicts?: (conflicts: readonly Conflict[]) => void;
  /** Ops the server refused, with the server's reason discriminator. */
  /**
   * Ops the server refused, with the server's reason discriminator — and, for a change queued
   * offline, its words (`label`); for a frame the server refused whole, its message (`detail`).
   */
  onRefused?: (refused: { op: SheetOp; reason: string; label?: string; detail?: string }[]) => void;
  /** Apply a winning remote COMMENT op to local state (§13.1, D18). */
  applyComment?: (op: CommentOp) => void;
  /**
   * Comment ops the server refused.
   *
   * ⚠ `reason` is a discriminator (`role`, `row`, `not-author`, `unknown-comment`).
   * ⚠ **A refusal reaches only its author** — the server never broadcasts one,
   * because "so and so was refused a comment" is information about a row the other
   * members may not be allowed to know exists.
   */
  onCommentRefused?: (refused: { op: CommentOp; reason: string }[]) => void;
  /**
   * §13.4's history, in reply to `requestHistory`.
   *
   * ⚠ Entries arrive NARROWED and `total` is what this reader may see — never the
   * room's true count. A surface must not present either as the programme's whole
   * history.
   */
  onHistory?: (sheetId: string, entries: unknown[], total: number, hasMore?: boolean) => void;
  onState?: (state: ConnectionState) => void;

  connect: (url: string) => SocketLike;
  /** Injected scheduler. Tests pass one that runs immediately. */
  schedule?: (fn: () => void, ms: number) => void;
  /** First reconnect delay; doubles per attempt up to `maxBackoffMs`. */
  backoffMs?: number;
  maxBackoffMs?: number;
  /**
   * §15.4 — the outbox changed: every change not yet sent, and every one sent but not yet confirmed.
   * The caller PERSISTS it (`state/collabStore.ts`), so a restart or a crash cannot lose it.
   */
  onOutbox?: (outbox: OutboxState) => void;
  /** §15.4 — offline changes of this person's that replaced a value written meanwhile. */
  onOverwrites?: (overwrites: readonly OfflineOverwrite[]) => void;
  /**
   * The server refused the CONNECTION (a fatal error — a revoked join code, a version it will not
   * speak). ⚠ Everything waiting stays waiting; this is what lets a surface say why it is not moving.
   */
  onConnectionRefused?: (error: { code: string; message: string }) => void;
  /**
   * The change in words, for one written offline — captured as it is queued, because the row or the
   * column may be gone by the time the room refuses it (`column-deleted`).
   */
  describe?: (op: SheetOp | CommentOp) => string | undefined;
  /** Timers for the paced replay and the acknowledgement deadline. Tests pass a fake. */
  timer?: TimerLike;
  /**
   * Run `fn`, which applies a run of remote ops through `apply`, as ONE change to the schedule
   * (0.6.6 performance pass) — the bridge's `batch`. A frame of five hundred colleague's edits, or a
   * restored queue of a thousand, was five hundred (a thousand) store updates, each scheduling the
   * whole programme. Absent, each op is applied as it comes.
   */
  applyBatch?: <T>(fn: () => T) => T;
  /** How long a sent change may go unconfirmed before the link is treated as dead. */
  ackTimeoutMs?: number;
  /** The same for the handshake, which waits behind the whole welcome. */
  handshakeTimeoutMs?: number;
  /** Changes per frame batch on a replay, and the pause between batches — the room's rate limit. */
  flushBatch?: number;
  flushIntervalMs?: number;
}

/** What `onOutbox` reports. */
export interface OutboxState {
  /** Written and not yet sent. */
  queued: readonly QueuedChange[];
  /** Sent, and the room has not yet confirmed taking them. */
  unconfirmed: readonly QueuedChange[];
  /** A backlog is being replayed — "Sending…". */
  sending: boolean;
}

/** The two timer calls this module makes. */
export interface TimerLike {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
}

const REAL_TIMER: TimerLike = {
  set: (fn, ms) => {
    const handle = setTimeout(fn, ms) as unknown as { unref?: () => void };
    // ⚠ Unref'd where the runtime has it (Node): a pending deadline must not hold a process open.
    handle.unref?.();
    return handle;
  },
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** A `ping` on the wire and what its `pong` confirms. */
interface Ping {
  /** The ping sent with the hello: its pong means joined AND caught up. */
  handshake: boolean;
  /** The changes sent between the previous ping and this one. */
  entries: QueuedChange[];
  /** An error frame arrived while this ping was the oldest outstanding — its frames may not have landed. */
  error: { code: string; message: string } | null;
}

/** Sends with an error each time, before a change is given up on and reported as refused. */
const MAX_ATTEMPTS = 3;
/** The server refuses a frame of more than 500 ops whole; stay under it. */
const MAX_FRAME_OPS = 400;

export class SheetTransport {
  readonly client: SheetSyncClient;
  /**
   * §13.1's comment keyspace — a second client, sharing this one's Lamport clock.
   *
   * ⚠ Public like `client`, and for the same reason: `commentBridge.attach` needs it
   * to stamp a local mutation, and the alternative is a passthrough method per op
   * kind on this class.
   */
  readonly comments: CommentSyncClient;
  private readonly o: TransportOptions;
  private readonly timer: TimerLike;
  private socket: SocketLike | null = null;
  private state: ConnectionState = "idle";
  /** The last server clock seen — the `since` a reconnect replays from. */
  private lastClock = 0;
  private attempts = 0;
  private closedByUs = false;
  /** Bumped by every dial decision, so a reconnect scheduled earlier cannot dial a second socket. */
  private dialGen = 0;
  /**
   * Changes written and not yet sent — A16's queue, BOTH keyspaces, in the order written.
   *
   * ⚠ **Not dropped and not re-stamped** — see the header. They keep the stamp they were authored
   * with, so the room decides the race and §13.3's banner still has something true to say.
   * ⚠ One list rather than one per keyspace: the order that matters (sheet ops before comments, a
   * column before its cells) is applied when it is SENT (`wireOrder`), and one list is one thing to
   * persist.
   */
  private queue: QueuedChange[] = [];
  /**
   * Changes put on the socket that the room has not yet confirmed (§15.4).
   *
   * ⚠⚠ **A socket that accepted a frame has not delivered it.** A link that dies quietly — out of
   * Wi-Fi range, a laptop lid — keeps "sending" into a buffer until TCP gives up, and every edit made
   * meanwhile used to vanish with it. The room handles a connection's frames strictly in order and
   * answers `ping` with `pong`, so a pong confirms every frame sent before its ping: until then a
   * change stays here, and a close puts it back on the queue. Re-sending one the room had already
   * taken is harmless — same stamp, so it is not newer, and the room ignores it.
   */
  private unconfirmed: QueuedChange[] = [];
  /** Sent since the last ping — what the next ping will confirm. */
  private sinceLastPing: QueuedChange[] = [];
  /** Pings on the wire, oldest first. */
  private pings: Ping[] = [];
  private pingQueued = false;
  private seq = 0;
  /**
   * The handshake's pong has arrived: the room has processed the hello and sent everything it had —
   * the welcome or the reconnect delta.
   *
   * ⚠ **The backlog waits for it.** Flushed with the hello (as it was), a queue sent to a server that
   * then refused the connection — a revoked join code, a version it will not speak — was gone: the
   * room drops every frame after a fatal error. Waiting costs one round trip and keeps the queue.
   */
  private joined = false;
  /** A backlog is being replayed — "Sending…" until everything in it is confirmed. */
  private sending = false;
  private flushHandle: unknown = null;
  private ackHandle: unknown = null;
  /**
   * Inside `batch`: how deep, and whether the outbox changed meanwhile — `onOutbox` is told once, as
   * the outermost `batch` ends.
   */
  private holding = 0;
  private outboxChanged = false;
  /** What `onOverwrites` last reported, so it is called when the list changes and not on every frame. */
  private overwriteSig = "[]";
  private presence: SheetPresence | null = null;
  /** A5's declaration, kept so a reconnect can re-send it. */
  private declared: { sheetId: string; derivedColumnIds: string[] } | null = null;

  constructor(options: TransportOptions) {
    this.o = options;
    this.timer = options.timer ?? REAL_TIMER;
    // ⚠ ONE clock for both keyspaces — see `commentClient.ts`'s header. The transport
    // owns it because it is the thing that is one connection.
    const clock = new Lamport();
    this.client = new SheetSyncClient({
      author: options.author,
      apply: options.apply,
      send: (ops) => this.enqueue("sheet", ops),
      clock,
    });
    this.comments = new CommentSyncClient({
      // ⚠ The ROOM id, matching `Room.applyCommentOps` — a comment op carries no
      // sheet id, because a room holds exactly one sheet.
      scope: options.room,
      author: options.author,
      clock,
      send: (ops) => this.enqueue("comment", ops),
      // ⚠ A no-op default rather than a required option: a caller with no comment
      // surface still gets a working sheet transport.
      apply: (op) => options.applyComment?.(op),
    });
  }

  get connectionState(): ConnectionState {
    return this.state;
  }

  /**
   * How many local edits the room has not yet taken — A16's queue depth, §15.4's "N changes not yet
   * sent": the ones waiting AND the ones sent but not yet confirmed.
   *
   * ⚠ **Both keyspaces.** A surface showing "3 unsent changes" that silently omitted
   * comments would tell somebody their work was safely away when a thread was not —
   * invariant 8's shape, applied to a count rather than a truncation.
   */
  get pendingCount(): number {
    return this.queue.length + this.unconfirmed.length;
  }

  /** Every change the room has not yet taken, oldest first. */
  get outbox(): QueuedChange[] {
    return [...this.unconfirmed, ...this.queue].sort((a, b) => a.seq - b.seq);
  }

  /** Is a backlog being replayed? */
  get isSending(): boolean {
    return this.sending;
  }

  /**
   * Run `fn` — every change it writes, queues or sends — and report the outbox ONCE, when it returns
   * (0.6.6 performance pass).
   *
   * ⚠⚠ **Why: the outbox is written to disk on every change, whole.** One commit is many ops — a
   * 1,000-cell paste is a thousand — and each was a separate `onOutbox`: a thousand copies of a growing
   * queue sorted, serialised and written, a thousand times. Offline that was ~120 MB of JSON for one
   * paste. The bridge wraps each commit's ops in this, so the queue is written once per commit.
   * ⚠ **Crash safety is unchanged in the way that matters**: the write still happens before `fn`'s
   * caller gets control back — before `setCell` returns, before the next event, before a frame — so
   * every change of a finished commit is on disk exactly as before. Only the intermediate queues, a
   * commit half-emitted, are no longer written; nothing outside this synchronous call could see them.
   */
  batch<T>(fn: () => T): T {
    this.holding += 1;
    try {
      return fn();
    } finally {
      this.holding -= 1;
      if (this.holding === 0 && this.outboxChanged) {
        this.outboxChanged = false;
        this.emitOutbox();
      }
    }
  }

  /** `fn`, which applies remote ops, as one change to the schedule where the caller supports it (`applyBatch`). */
  private applying<T>(fn: () => T): T {
    return this.o.applyBatch ? this.o.applyBatch(fn) : fn();
  }

  open(): void {
    this.closedByUs = false;
    this.dialGen += 1;
    this.dial();
  }

  /**
   * Close deliberately. ⚠ No reconnect follows — this is a decision, not a drop.
   * ⚠ Whatever was sent and not confirmed goes back on the queue: it may never have reached the room.
   */
  close(): void {
    this.closedByUs = true;
    this.dialGen += 1;
    this.socket?.close();
    this.socket = null;
    this.requeueUnconfirmed();
    this.setState("idle");
  }

  /**
   * Try now rather than at the next backoff step — §15.4's "Send now". Re-dials an offline or refused
   * connection; on a live one, sends a waiting backlog without waiting for its next batch.
   */
  retryNow(): void {
    if (this.state === "live") {
      if (this.joined && this.queue.length > 0) {
        this.cancelFlush();
        this.flush();
      }
      return;
    }
    if (this.state === "connecting" && this.socket) return;
    this.closedByUs = false;
    this.attempts = 0;
    this.dialGen += 1;
    this.dial();
  }

  /**
   * The link is gone even if the socket has not noticed — the browser said it went offline, or a
   * sent change went unconfirmed past its deadline. Treat it as a drop now: "Offline" on screen, the
   * unconfirmed changes back on the queue, reconnect with backoff. ⚠ A dead link can take minutes to
   * close by itself, and every edit made meanwhile would read as sent.
   */
  goOffline(): void {
    const s = this.socket;
    if (!s) return;
    s.onclose = null;
    s.onmessage = null;
    s.onopen = null;
    this.socket = null;
    try {
      s.close();
    } catch {
      /* already closed */
    }
    this.requeueUnconfirmed();
    if (this.closedByUs || this.state === "refused") return;
    this.setState("offline");
    this.scheduleReconnect();
  }

  /**
   * Take back changes an earlier session left waiting — a restart, or a crash (§15.4). Call BEFORE
   * `open`, so the reconnect's snapshot is raced against them rather than written over them.
   *
   * ⚠⚠ **They are written back into the schedule on screen too**, through `apply` (the bridge, under
   * its echo guard, so nothing is sent twice). A person who closed without saving still has the
   * changes they made — the queue is the only copy of them — and the room is about to receive them;
   * a screen without them would disagree with the room about the person's own work.
   */
  restore(entries: readonly QueuedChange[]): void {
    if (entries.length === 0) return;
    const restored = [...entries].sort((a, b) => a.seq - b.seq).map((e) => ({ ...e }));
    // ⚠ Older than anything written in this session, so they go FIRST and are numbered first.
    this.queue = [...restored, ...this.queue];
    this.seq = 0;
    for (const e of this.queue) e.seq = ++this.seq;
    const sheet = restored.filter((e) => e.keyspace === "sheet");
    this.client.adoptQueued(
      sheet.map((e) => ({
        op: e.op as SheetOp,
        ...(e.base !== undefined ? { base: e.base } : {}),
        ...(e.offline !== undefined ? { offline: e.offline } : {}),
        ...(e.previous !== undefined ? { previous: e.previous } : {}),
      })),
    );
    this.applying(() => {
      for (const e of restored) {
        if (e.keyspace === "sheet") this.o.apply(e.op as SheetOp);
        else this.o.applyComment?.(e.op as CommentOp);
      }
    });
    if (this.state === "live" && this.joined) this.ensureFlush(0);
    this.emitOutbox();
  }

  /** Publish where this person is (§13.3). Dropped silently when not live. */
  setPresence(presence: SheetPresence): void {
    this.presence = presence;
    // ⚠ Presence is EPHEMERAL and is never queued: a cursor position from before a
    // reconnect is a lie by the time it arrives, and §13.3 requires a dropped
    // connection to remove somebody rather than leave them somewhere stale.
    if (this.state === "live") this.socket?.send(JSON.stringify({ t: "presence", presence: this.wirePresence() }));
  }

  /**
   * Tell the room which of a sheet's columns the ENGINE owns — A5's list, and the
   * room refuses every cell op until it has one (`columns-undeclared`).
   *
   * ⚠ **The client sends it because it is the only party that knows** — decided
   * 2026-07-30 after a real server refused every cell edit in a two-client session
   * while row ops went through. The room accepts it from a connection whose grant
   * can write and ignores it otherwise, so this is a declaration rather than a
   * permission; `packages/protocol/src/messages.ts` in the servers repo carries the
   * full reasoning and what it costs.
   *
   * ⚠ **Re-sent on every reconnect**, like presence and unlike an op: it is state
   * the room holds about this session, and a room that restarted has forgotten it.
   * ⚠ Never queued — a declaration that arrives after the ops it was meant to admit
   * is worth nothing, and the ops themselves are queued and will be re-sent.
   */
  declareDerivedColumns(sheetId: string, derivedColumnIds: string[]): void {
    this.declared = { sheetId, derivedColumnIds };
    if (this.state === "live") {
      this.socket?.send(JSON.stringify({ t: "sheetColumns", sheetId, derivedColumnIds }));
    }
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  private dial(): void {
    this.setState("connecting");
    this.joined = false;
    const socket = this.o.connect(this.o.url);
    this.socket = socket;
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.attempts = 0;
      this.setState("live");
      socket.send(
        JSON.stringify({
          t: "hello",
          protocol: PROTOCOL_VERSION,
          schemaVersion: HANDSHAKE_SCHEMA_VERSION,
          product: CLIENT_PRODUCT,
          productSchemaVersion: PRODUCT_SCHEMA_VERSION,
          room: this.o.room,
          clientId: this.o.clientId,
          token: this.o.token,
          presence: this.wirePresence(),
          ...(this.o.identity !== undefined ? { identity: this.o.identity } : {}),
          // ⚠ Only on a RECONNECT. Sending `since: 0` on a first join asks for a
          // delta from the beginning of time, which the room answers with a full
          // snapshot anyway — but it makes the intent unreadable in a log.
          ...(this.lastClock > 0 ? { since: this.lastClock } : {}),
        }),
      );
      // ⚠ **A5's declaration goes out with the handshake, BEFORE the queue
      // drains.** The room refuses every cell op until it has one, and this
      // transport becomes "live" the moment the socket opens rather than when the
      // `welcome` lands — so a declaration that waited for the welcome would arrive
      // after the ops it exists to admit. It is re-sent here on every reconnect
      // too, because a room that restarted has forgotten it.
      if (this.declared) {
        socket.send(JSON.stringify({ t: "sheetColumns", ...this.declared }));
      }
      // ⚠⚠ **The handshake ping, and the backlog waits for its pong** (`joined`). The room answers
      // frames in order, so this pong comes after the welcome or the delta — the person's screen is
      // caught up — and only after a hello the room ACCEPTED.
      // ⚠ Recorded BEFORE it is sent: a socket may answer inside `send`, and a pong for a ping not
      // yet on the list would be dropped — and the backlog would wait for ever.
      this.pings.push({ handshake: true, entries: [], error: null });
      socket.send(JSON.stringify({ t: "ping" }));
      this.armAck();
    };
    socket.onmessage = (e) => {
      if (this.socket === socket) this.receive(e.data);
    };
    socket.onerror = () => {
      /* a socket error is always followed by close; handle it there once */
    };
    socket.onclose = (ev) => {
      if (this.socket !== socket) return;
      this.socket = null;
      // ⚠ Before the early return: a refused or deliberate close still leaves its unconfirmed
      // changes unconfirmed, and they must go back on the queue rather than with the socket.
      this.requeueUnconfirmed();
      if (this.closedByUs || this.state === "refused") return;
      if (ev?.code === 1001 && ev?.reason === "server_shutdown") {
        // Server is draining gracefully before restart — reset backoff to reconnect promptly.
        this.attempts = 0;
      }
      this.setState("offline");
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    const base = this.o.backoffMs ?? 500;
    const max = this.o.maxBackoffMs ?? 30_000;
    // ⚠ Bounded, and doubling. An unbounded retry loop against a server that is
    // down is a denial of service aimed at your own infrastructure, delivered by
    // every client at once.
    const delay = Math.min(max, base * 2 ** this.attempts);
    this.attempts += 1;
    const gen = ++this.dialGen;
    const schedule = this.o.schedule ?? ((fn, ms) => void setTimeout(fn, ms));
    schedule(() => {
      // ⚠ `gen`: a "Send now" (`retryNow`) or an `open` since this was scheduled has dialled already,
      // and a second socket would be this client in the room twice.
      if (!this.closedByUs && gen === this.dialGen) this.dial();
    }, delay);
  }

  private receive(data: unknown): void {
    // ⚠ Any frame at all is the link working: the acknowledgement deadline starts again.
    if (this.pings.length > 0) this.armAck(true);
    let json: unknown;
    try {
      json = JSON.parse(String(data));
    } catch {
      return; // an unparseable frame is the server's bug; dropping is all we can do
    }
    const parsed = ServerFrameSchema.safeParse(json);
    // ⚠ Validated, not trusted. A frame this build does not understand is ignored
    // rather than applied — and it is ignored WITHOUT advancing `lastClock`, so a
    // reconnect asks for it again instead of skipping past it.
    if (!parsed.success) return;
    this.handle(parsed.data);
  }

  private handle(frame: ServerFrame): void {
    switch (frame.t) {
      case "welcome": {
        this.lastClock = frame.clock;
        this.o.onPeers?.(this.peers(frame.members));
        for (const [sheetId, state] of Object.entries(frame.snapshot.sheet ?? {})) {
          // ⚠ Columns FIRST (wire 1.3.0): a deleted column must be known before its cells are
          // offered, so the bridge keeps them out, and a new one should exist when its values land.
          this.hydrateColumns(sheetId, state.columns);
          // ⚠⚠ Raced, not written as given (§15.4): what this client wrote and the room has not yet
          // taken must not be overwritten on screen by the room's older value — `admitSnapshot`.
          const admitted = this.client.admitSnapshot(state.rows, state.cells);
          this.o.onHydrate?.(sheetId, { ...state, rows: admitted.rows, cells: admitted.cells });
          if (admitted.conflicts.length > 0) this.o.onConflicts?.(this.client.conflicts);
          this.hydrateCalendars(sheetId, state.calendars);
          this.hydrateRecurrences(sheetId, state.recurrences);
          // ⚠ Last (wire 1.4.0): a shared scenario is a copy of the programme, and nothing here
          // depends on one.
          this.hydrateScenarios(sheetId, state.scenarios);
        }
        this.reportOverwrites();
        return;
      }
      case "sheetOp": {
        this.lastClock = frame.clock;
        const result = this.applying(() => this.client.receive(frame.ops));
        if (result.conflicts.length > 0) this.o.onConflicts?.(this.client.conflicts);
        this.reportOverwrites();
        this.dropForDeletedRows(result.applied);
        return;
      }
      case "sheetRefused":
        // ⚠ With the words captured when the change was queued, where there are any: a refused
        // change to a column a colleague deleted can no longer be named from the schedule.
        this.o.onRefused?.(
          frame.refused.map((r) => {
            const entry = this.unconfirmed.find((e) => e.keyspace === "sheet" && sameOp(e.op, r.op));
            const label = entry?.label ?? this.o.describe?.(r.op);
            return label ? { ...r, label } : r;
          }),
        );
        return;
      case "commentOp":
        // ⚠ The clock advances here too. These arrive already narrowed to this
        // reader (§14.2), so a gap in the stream is not evidence of anything — but
        // it is still the ROOM's clock, and a client that ignored it would ask for
        // the same ops again on every reconnect.
        this.lastClock = frame.clock;
        this.comments.receive(frame.ops);
        return;
      case "commentRefused":
        this.o.onCommentRefused?.(frame.refused);
        return;
      case "sheetHistory":
        // §13.4 — the reply to `requestHistory`. ⚠ Handed on as the SERVER sent it:
        // it has already been narrowed to this reader, and `total` is what they may
        // see rather than what the room holds.
        this.o.onHistory?.(frame.sheetId, frame.entries, frame.total, frame.hasMore);
        return;
      case "presence":
        this.o.onPeers?.(this.peers(frame.members));
        return;
      case "op":
        // A markup broadcast. ⚠ The clock still advances: it is the ROOM's clock,
        // and a Sequence client that ignored it would ask for the same ops again on
        // every reconnect.
        this.lastClock = frame.clock;
        return;
      case "error":
        // ⚠ A fatal error stops the retry loop. Reconnecting forever after
        // `unauthorized` or `schema_mismatch` hammers the server with a request
        // that cannot start succeeding, and hides the real problem from the user.
        if (frame.fatal) {
          this.closedByUs = true;
          this.setState("refused");
          this.o.onConnectionRefused?.({ code: frame.code, message: frame.message });
          return;
        }
        // ⚠ A non-fatal error refuses a whole FRAME — too large, too fast, writes not allowed here —
        // and says nothing about which. The room answers in order, so it belongs to the frames the
        // oldest outstanding ping covers; those go back on the queue when that pong arrives. (On the
        // handshake's ping it is about the hello, not about a change, and `onPong` ignores it there.)
        const oldest = this.pings[0];
        if (oldest) oldest.error = { code: frame.code, message: frame.message };
        return;
      case "pong":
        this.onPong();
        return;
    }
  }

  /**
   * A colleague deleted a row this person edited OFFLINE (§15.4). The delete has just been applied
   * here, so those edits are gone from the screen with the row — and the room would take them without
   * a word (it stores a cell under a deleted row, for a later restore) and relay them to colleagues who
   * drop them. So they come out of the queue and are REPORTED as refused, with the words captured when
   * they were made, and the person can copy them back.
   *
   * ⚠ Only changes still WAITING: one already sent is the room's to settle. ⚠ Only a delete by
   * somebody else: this person deleting a row they had edited is not news to them.
   */
  private dropForDeletedRows(applied: readonly SheetOp[]): void {
    const me = identityOf(this.o.author);
    const deleted = new Set<string>();
    for (const op of applied) if (op.kind === "rowDelete" && identityOf(op.author) !== me) deleted.add(op.rowId);
    if (deleted.size === 0) return;
    const lost = (e: QueuedChange) => {
      const op = e.op as SheetOp;
      return e.keyspace === "sheet" && e.offline === true && op.kind === "cell" && deleted.has(op.rowId);
    };
    const gone = this.queue.filter(lost);
    if (gone.length === 0) return;
    this.queue = this.queue.filter((e) => !lost(e));
    this.o.onRefused?.(gone.map((e) => ({ op: e.op as SheetOp, reason: "row-deleted", ...(e.label ? { label: e.label } : {}) })));
    this.settle();
    this.emitOutbox();
  }

  /** A `pong`: everything sent before its ping has been handled by the room. */
  private onPong(): void {
    const ping = this.pings.shift();
    this.armAck(true);
    if (!ping) return;
    if (ping.handshake) {
      this.joined = true;
      this.flush();
      this.emitOutbox();
      return;
    }
    const covered = new Set(ping.entries);
    this.unconfirmed = this.unconfirmed.filter((e) => !covered.has(e));
    if (ping.error) {
      // ⚠ Not confirmed: the frame they travelled in may have been refused whole. Back on the queue
      // to go again, paced — and after MAX_ATTEMPTS errored sends, reported as refused with the
      // server's own words rather than retried for ever.
      const retry: QueuedChange[] = [];
      const giveUp: QueuedChange[] = [];
      for (const e of ping.entries) {
        e.attempts = (e.attempts ?? 0) + 1;
        (e.attempts >= MAX_ATTEMPTS ? giveUp : retry).push(e);
      }
      this.queue = [...retry, ...this.queue].sort((a, b) => a.seq - b.seq);
      const reason = `server:${ping.error.code}`;
      const detail = ping.error.message;
      const sheetGiveUp = giveUp.filter((e) => e.keyspace === "sheet");
      const commentGiveUp = giveUp.filter((e) => e.keyspace === "comment");
      if (sheetGiveUp.length > 0) {
        this.o.onRefused?.(
          sheetGiveUp.map((e) => ({ op: e.op as SheetOp, reason, detail, ...(e.label ? { label: e.label } : {}) })),
        );
      }
      if (commentGiveUp.length > 0) {
        this.o.onCommentRefused?.(commentGiveUp.map((e) => ({ op: e.op as CommentOp, reason })));
      }
      if (this.queue.length > 0) this.ensureFlush((this.o.flushIntervalMs ?? 600) * 2);
    }
    this.settle();
    this.emitOutbox();
  }

  /**
   * A joiner's resource calendars (§4.1, wire 1.1.0), from the welcome's `calendars`.
   *
   * ⚠⚠ **Through `client.receive`, NOT through `onHydrate`, and that is the point.** Rows and cells
   * hydrate by merge; a calendar is ONE LWW entity written whole, and a snapshot entry is just the
   * room's winning op for it. Replaying it as an op gives it the live op's rules for free: a later
   * local write (made offline, still queued) keeps its stamp and the older snapshot entry comes
   * back `stale`; `null` removes; the clock observes the stamp so this client's next write lands
   * above it; and `apply` (the bridge) keeps its sheet guard and its echo guard. A second "load the
   * calendars" path would be a second set of rules to keep in step.
   *
   * ⚠ Each entry is parsed on its own and one that does not parse — or names another sheet than
   * the one it is filed under — is dropped and SAID (invariant 8), not allowed to cost the rest.
   */
  private hydrateCalendars(sheetId: string, calendars: unknown[] | undefined): void {
    if (!calendars || calendars.length === 0) return;
    const ops: SheetOp[] = [];
    let unreadable = 0;
    for (const entry of calendars) {
      const parsed = ResourceCalendarOpSchema.safeParse(entry);
      if (parsed.success && parsed.data.sheetId === sheetId) ops.push(parsed.data);
      else unreadable += 1;
    }
    if (unreadable > 0) {
      console.warn(`${unreadable} of the room's resource calendars could not be read, so they were not loaded.`);
    }
    if (ops.length > 0) this.client.receive(ops);
  }

  /**
   * A joiner's recurring-task patterns (wire 1.2.0), from the welcome's `recurrences` — replayed
   * through `client.receive` for `hydrateCalendars`' reasons, each entry parsed on its own.
   */
  private hydrateRecurrences(sheetId: string, recurrences: unknown[] | undefined): void {
    if (!recurrences || recurrences.length === 0) return;
    const ops: SheetOp[] = [];
    let unreadable = 0;
    for (const entry of recurrences) {
      const parsed = RecurrenceOpSchema.safeParse(entry);
      if (parsed.success && parsed.data.sheetId === sheetId) ops.push(parsed.data);
      else unreadable += 1;
    }
    if (unreadable > 0) {
      console.warn(`${unreadable} of the room's recurring-task patterns could not be read, so they were not loaded.`);
    }
    if (ops.length > 0) this.client.receive(ops);
  }

  /**
   * A joiner's shared scenarios (wire 1.4.0), from the welcome's `scenarios` — the room's winning
   * `scenario` op per scenario part. Replayed through `client.receive` for `hydrateCalendars`' reasons:
   * an unshare or share this person queued offline stays the winner over the room's older part, and a
   * `null` header's stamp is kept so an older share arriving later stays unshared. Each entry is parsed
   * on its own; one that does not parse, or names another sheet, is dropped and SAID.
   * ⚠ Row parts first, then headers, so a colleague's scenario is whole the moment its header lands —
   * the room keeps no order across parts.
   */
  private hydrateScenarios(sheetId: string, scenarios: unknown[] | undefined): void {
    if (!scenarios || scenarios.length === 0) return;
    const ops: SheetOp[] = [];
    let unreadable = 0;
    for (const entry of scenarios) {
      const parsed = ScenarioOpSchema.safeParse(entry);
      if (parsed.success && parsed.data.sheetId === sheetId) ops.push(parsed.data);
      else unreadable += 1;
    }
    if (unreadable > 0) {
      console.warn(`${unreadable} parts of the room's shared scenarios could not be read, so they were not loaded.`);
    }
    const part = (op: SheetOp) => (op.kind === "scenario" ? op.part : 0);
    if (ops.length > 0) this.client.receive([...ops.filter((o) => part(o) > 0), ...ops.filter((o) => part(o) === 0)]);
  }

  /**
   * A joiner's columns (wire 1.3.0), from the welcome's `columns` — the room's winning `column` op per
   * column, a `null` value for one that was deleted. Replayed through `client.receive` for
   * `hydrateCalendars`' reasons: LWW against anything this client wrote offline, the clock observing
   * every stamp, and a deleted column's stamp kept so an older add arriving later stays dead. Each
   * entry is parsed on its own; one that does not parse, or names another sheet, is dropped and SAID.
   *
   * ⚠ **Re-ordered so each column comes after the one it is placed after** (`anchorOrder`). The room
   * keeps no order across columns — each is its own entity — so it lists them as it likes, and a column
   * whose `after` had not landed yet would go last instead of beside it.
   */
  private hydrateColumns(sheetId: string, columns: unknown[] | undefined): void {
    if (!columns || columns.length === 0) return;
    const ops: ColumnOp[] = [];
    let unreadable = 0;
    for (const entry of columns) {
      const parsed = ColumnOpSchema.safeParse(entry);
      if (parsed.success && parsed.data.sheetId === sheetId) ops.push(parsed.data);
      else unreadable += 1;
    }
    if (unreadable > 0) {
      console.warn(`${unreadable} of the room's columns could not be read, so they were not loaded.`);
    }
    if (ops.length > 0) this.client.receive(anchorOrder(ops));
  }

  private peers(members: { clientId: string; presence: Record<string, unknown> }[]): Peer[] {
    return members
      // ⚠ This client is in its own roster (the server sends it deliberately —
      // an absent self reads as "not connected"), and it is dropped HERE rather
      // than server-side so the count stays honest on the way in.
      .filter((m) => m.clientId !== this.o.clientId)
      .map((m) => ({
        clientId: m.clientId,
        name: String(m.presence.name ?? ""),
        color: String(m.presence.color ?? ""),
        sheet: m.presence.sheet as SheetPresence | undefined,
      }));
  }

  /**
   * Ask the room for §13.4's history — `plan.md` D16.
   *
   * ⚠ **A REQUEST, not a subscription**, matching the server: new entries already
   * arrive as ops, and a room pushing its whole record to everybody continuously
   * would be doing it for a panel almost nobody has open.
   *
   * ⚠ **Silently does nothing when not live**, deliberately. A history request is a
   * refresh of a panel, not an edit — queueing it would replay a stale question on
   * reconnect, and A16's pending queue is for work that must not be lost.
   */
  requestHistory(sheetId: string, limit?: number, before?: number): void {
    if (this.state !== "live") return;
    this.socket?.send(
      JSON.stringify({
        t: "sheetHistoryReq",
        sheetId,
        ...(limit ? { limit } : {}),
        ...(before !== undefined ? { before } : {}),
      }),
    );
  }

  /**
   * A change was just written. Send it now when that keeps the order; otherwise queue it.
   *
   * ⚠ **Queued behind a waiting backlog even on a live socket**: a new task's cells sent ahead of the
   * row op still in the queue would reach a colleague naming a row they do not have, and be dropped.
   */
  private enqueue(keyspace: "sheet" | "comment", ops: readonly (SheetOp | CommentOp)[]): void {
    if (keyspace === "sheet") this.supersede(ops as readonly SheetOp[]);
    const live = this.state === "live" && this.socket !== null;
    // ⚠ "Offline" for §15.4 includes the moment between the socket opening and the room's catch-up
    // arriving: the person has not yet seen what changed while they were away.
    const current = live && this.joined;
    const entries = ops.map((op): QueuedChange => {
      const e: QueuedChange = { seq: ++this.seq, keyspace, op };
      if (!current) {
        e.offline = true;
        if (keyspace === "sheet") {
          const marked = this.client.markOffline(op as SheetOp);
          if (marked) {
            e.base = marked.base;
            if (marked.previous !== undefined) e.previous = marked.previous;
          }
        }
        const label = this.o.describe?.(op);
        if (label) e.label = label;
      }
      return e;
    });
    if (live && this.queue.length === 0 && this.flushHandle === null) {
      this.transmit(entries);
      return;
    }
    this.queue.push(...entries);
    if (live && this.joined) this.ensureFlush(0);
    this.emitOutbox();
  }

  /**
   * A shared scenario's part written again while an older write of the SAME part is still waiting:
   * the older one leaves the queue (wire 1.4.0).
   *
   * ⚠⚠ **Only scenario parts, and only ones not yet sent.** A part is up to 256 KB and the whole
   * scenario is re-encoded on every edit while it is shared, so an hour offline editing one would
   * otherwise queue — and persist to disk, and replay — every version of it. The newer write carries
   * a higher stamp from the same author, so under last-writer-wins the older one could only ever lose;
   * dropping it changes nothing the room would conclude. A change already SENT is left alone: it is
   * the room's to settle, and the pong that confirms it must still find it.
   * ⚠ Nothing else coalesces. A cell written twice offline keeps both writes — §15.4's overwrite
   * notice reads the first one's base.
   */
  private supersede(ops: readonly SheetOp[]): void {
    const key = (op: SheetOp) => (op.kind === "scenario" ? `${op.sheetId}\u0000${entityKey(op).id}` : null);
    const newer = new Set(ops.map(key).filter((k): k is string => k !== null));
    if (newer.size === 0 || this.queue.length === 0) return;
    const before = this.queue.length;
    this.queue = this.queue.filter((e) => {
      if (e.keyspace !== "sheet") return true;
      const k = key(e.op as SheetOp);
      return k === null || !newer.has(k);
    });
    if (this.queue.length !== before) this.emitOutbox();
  }

  /**
   * The backlog, one paced batch at a time — the room refuses a frame over 500 ops and more than 200
   * ops a second from one connection, and an hour offline is easily more. Sheet ops first, comments
   * after (`wireOrder`).
   */
  private flush(): void {
    this.flushHandle = null;
    if (!this.socket || !this.joined || this.state !== "live") return;
    if (this.queue.length === 0) {
      this.settle();
      return;
    }
    this.sending = true;
    const batch = wireOrder(this.queue).slice(0, this.o.flushBatch ?? 100);
    const taken = new Set(batch);
    this.queue = this.queue.filter((e) => !taken.has(e));
    this.transmit(batch);
    if (this.queue.length > 0) this.ensureFlush(this.o.flushIntervalMs ?? 600);
  }

  /** Put changes on the socket and hold them until a pong confirms them. */
  private transmit(entries: readonly QueuedChange[]): void {
    const socket = this.socket;
    if (!socket || entries.length === 0) return;
    const sheet = entries.filter((e) => e.keyspace === "sheet").map((e) => e.op as SheetOp);
    const comments = entries.filter((e) => e.keyspace === "comment").map((e) => e.op as CommentOp);
    // ⚠ Held BEFORE they are sent: a socket may answer inside `send`, and a refusal must find the
    // entry it refuses (for its words) and the next ping must cover it.
    this.unconfirmed.push(...entries);
    this.sinceLastPing.push(...entries);
    if (sheet.length > 0) this.sendSheetFrames(sheet);
    // ⚠ **Comments AFTER the sheet ops**, and the order is not cosmetic: a comment names a row, the
    // room narrows it on that row, and a reader who has not yet been told the row exists is one the
    // fan-out withholds it from. The same rule `bridge.ts` follows within a single diff.
    if (comments.length > 0) socket.send(JSON.stringify({ t: "commentOp", ops: comments }));
    this.schedulePing();
    this.emitOutbox();
  }

  /**
   * One ping after whatever this turn sent — a commit is several `send`s (a row, then its cells),
   * and one confirmation covers them all.
   */
  private schedulePing(): void {
    if (this.pingQueued) return;
    this.pingQueued = true;
    queueMicrotask(() => {
      this.pingQueued = false;
      const socket = this.socket;
      if (!socket || this.sinceLastPing.length === 0) return;
      const entries = this.sinceLastPing;
      this.sinceLastPing = [];
      // ⚠ Recorded before it is sent — see the handshake ping.
      this.pings.push({ handshake: false, entries, error: null });
      socket.send(JSON.stringify({ t: "ping" }));
      // ⚠ Armed only if not already: re-arming on every ping would let a steady stream of edits
      // into a dead link push its deadline back for ever.
      if (this.ackHandle === null) this.armAck();
    });
  }

  /**
   * The deadline for the oldest outstanding ping. `restart` begins a fresh window (a frame arrived);
   * otherwise an armed deadline is left alone.
   */
  private armAck(restart = false): void {
    if (restart || this.pings.length === 0) this.clearAck();
    if (this.pings.length === 0 || !this.socket || this.ackHandle !== null) return;
    const ms = this.pings[0]!.handshake ? (this.o.handshakeTimeoutMs ?? 90_000) : (this.o.ackTimeoutMs ?? 30_000);
    const socket = this.socket;
    this.ackHandle = this.timer.set(() => {
      this.ackHandle = null;
      if (this.socket === socket) this.goOffline();
    }, ms);
  }

  private clearAck(): void {
    if (this.ackHandle !== null) this.timer.clear(this.ackHandle);
    this.ackHandle = null;
  }

  private ensureFlush(ms: number): void {
    if (this.flushHandle !== null) return;
    this.flushHandle = this.timer.set(() => this.flush(), ms);
  }

  private cancelFlush(): void {
    if (this.flushHandle !== null) this.timer.clear(this.flushHandle);
    this.flushHandle = null;
  }

  /** The connection is gone: what was sent and not confirmed is waiting again. */
  private requeueUnconfirmed(): void {
    this.joined = false;
    this.pings = [];
    this.sinceLastPing = [];
    this.clearAck();
    this.cancelFlush();
    if (this.unconfirmed.length > 0) {
      this.queue = [...this.unconfirmed, ...this.queue].sort((a, b) => a.seq - b.seq);
      this.unconfirmed = [];
    }
    this.emitOutbox();
  }

  /** A replay is over when nothing is waiting or unconfirmed. */
  private settle(): void {
    if (this.queue.length === 0 && this.unconfirmed.length === 0) this.sending = false;
  }

  private emitOutbox(): void {
    if (this.holding > 0) {
      this.outboxChanged = true;
      return;
    }
    this.o.onOutbox?.({ queued: this.queue, unconfirmed: this.unconfirmed, sending: this.sending });
  }

  private reportOverwrites(): void {
    const list = this.client.offlineOverwrites;
    const sig = JSON.stringify(list);
    if (sig === this.overwriteSig) return;
    this.overwriteSig = sig;
    this.o.onOverwrites?.(list);
  }

  /** Tell the transport the overwrite list changed outside a frame (a notice answered). */
  overwritesChanged(): void {
    this.reportOverwrites();
  }

  /**
   * Put sheet ops on the wire — ⚠⚠ with a resource-calendar op ALWAYS in a frame of its own.
   *
   * `resourceCalendar` is wire 1.1.0 (`wire.ts`), and a server that predates it refuses the WHOLE
   * frame holding one as a bad message. Mixed in with a reconnect's queued cells, one person's
   * leave would have cost every edit made offline. Apart, an older server loses that calendar
   * change and nothing else. The other ops keep their order and go first, in one frame as before.
   */
  private sendSheetFrames(ops: SheetOp[]): void {
    if (!this.socket) return;
    const socket = this.socket;
    // ⚠ `recurrence` (wire 1.2.0) travels alone for the same reason — a server that predates it
    // loses the pattern and keeps every occurrence row and cell sent beside it.
    /**
     * ⚠⚠ `column` (wire 1.3.0) travels apart for the same reason, but FIRST, in one frame holding
     * every column op of the batch and nothing else. First, because a column must reach a colleague
     * before the cells written to it — the room relays frames in the order it receives them. Apart,
     * because a server or peer that predates the kind refuses the frame holding it, and then loses the
     * column changes (which it could not apply) and still gets every row and cell.
     * ⚠ On a reconnect this lifts a queue's column ops ahead of cells queued before them. Harmless: a
     * cell is stored by column id whatever arrived first, and a cell for a column deleted in the same
     * queue is dropped by the receiving bridge (`deletedColumns`).
     */
    const columns = ops.filter((op) => op.kind === "column");
    const sheet = ops.filter((op) => op.kind !== "column" && !travelsAlone(op));
    const own = ops.filter(travelsAlone);
    // ⚠ Split under the room's 500-op frame limit: a paste bigger than that was refused WHOLE.
    for (const part of chunks(columns, MAX_FRAME_OPS)) socket.send(JSON.stringify({ t: "sheetOp", ops: part }));
    for (const part of chunks(sheet, MAX_FRAME_OPS)) socket.send(JSON.stringify({ t: "sheetOp", ops: part }));
    for (const op of own) socket.send(JSON.stringify({ t: "sheetOp", ops: [op] }));
  }

  private wirePresence(): Record<string, unknown> {
    return {
      name: this.o.name,
      color: this.o.color,
      ...(this.presence ? { sheet: this.presence } : {}),
    };
  }

  private setState(state: ConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    this.o.onState?.(state);
  }
}

/**
 * A resource calendar, a recurrence or a shared scenario's part travels in a frame of its own —
 * `sendSheetFrames`. ⚠ A scenario part (wire 1.4.0) for both reasons at once: a server that predates
 * the kind refuses the frame holding it, and a part can weigh 256 KB, so two in one frame could pass
 * the room's 512 KiB limit — which closes the connection.
 */
const travelsAlone = (op: SheetOp) => op.kind === "resourceCalendar" || op.kind === "recurrence" || op.kind === "scenario";

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * The order a backlog goes out in: every column op, then the rest of the sheet ops as written, then
 * the ones that travel alone, then comments — `sendSheetFrames`' and `transmit`'s rules, applied to
 * the whole queue so a paced batch never sends a cell ahead of the column written before it.
 */
export function wireOrder(entries: readonly QueuedChange[]): QueuedChange[] {
  const sorted = [...entries].sort((a, b) => a.seq - b.seq);
  const sheet = sorted.filter((e) => e.keyspace === "sheet");
  const op = (e: QueuedChange) => e.op as SheetOp;
  return [
    ...sheet.filter((e) => op(e).kind === "column"),
    ...sheet.filter((e) => op(e).kind !== "column" && !travelsAlone(op(e))),
    ...sheet.filter((e) => travelsAlone(op(e))),
    ...sorted.filter((e) => e.keyspace === "comment"),
  ];
}

/**
 * Column ops ordered so each comes after the op for the column it is placed `after`, when that column
 * is in the same batch — otherwise in the order given. A cycle (two columns each placed after the
 * other, which concurrent moves can leave in the room) is broken where it is met, not looped on.
 */
export function anchorOrder(ops: readonly ColumnOp[]): ColumnOp[] {
  const pending = new Map<string, ColumnOp>(ops.map((op) => [op.columnId, op]));
  const out: ColumnOp[] = [];
  const visiting = new Set<string>();
  const visit = (op: ColumnOp): void => {
    if (!pending.has(op.columnId) || visiting.has(op.columnId)) return;
    visiting.add(op.columnId);
    const anchor = op.after ? pending.get(op.after) : undefined;
    if (anchor) visit(anchor);
    pending.delete(op.columnId);
    out.push(op);
  };
  for (const op of ops) visit(op);
  return out;
}
