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

import { SheetSyncClient, type Conflict } from "./client";
import { CommentSyncClient } from "./commentClient";
import { Lamport } from "./lww";
import type { Peer } from "./presence";
import type { SheetOp, SheetPresence } from "../model/wire";
import type { CommentOp } from "../model/commentWire";
import {
  HANDSHAKE_SCHEMA_VERSION,
  PROTOCOL_VERSION,
  ServerFrameSchema,
  type ServerFrame,
} from "./protocol";

/** The slice of `WebSocket` this module uses. Kept small so a fake is honest. */
export interface SocketLike {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onclose: (() => void) | null;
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
  /** The reader's narrowed sheet state from `welcome`, for a fresh load. */
  onHydrate?: (sheetId: string, state: { rows: unknown[]; cells: unknown[]; derivedColumnIds: string[] }) => void;
  onPeers?: (peers: Peer[]) => void;
  onConflicts?: (conflicts: readonly Conflict[]) => void;
  /** Ops the server refused, with the server's reason discriminator. */
  onRefused?: (refused: { op: SheetOp; reason: string }[]) => void;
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
  onHistory?: (sheetId: string, entries: unknown[], total: number) => void;
  onState?: (state: ConnectionState) => void;

  connect: (url: string) => SocketLike;
  /** Injected scheduler. Tests pass one that runs immediately. */
  schedule?: (fn: () => void, ms: number) => void;
  /** First reconnect delay; doubles per attempt up to `maxBackoffMs`. */
  backoffMs?: number;
  maxBackoffMs?: number;
}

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
  private socket: SocketLike | null = null;
  private state: ConnectionState = "idle";
  /** The last server clock seen — the `since` a reconnect replays from. */
  private lastClock = 0;
  private attempts = 0;
  private closedByUs = false;
  /**
   * Ops written while not live.
   *
   * ⚠ **Not dropped and not re-stamped** — see the header. They keep the stamp they
   * were authored with, so the room decides the race and §13.3's banner still has
   * something true to say.
   */
  private readonly pending: SheetOp[] = [];
  /**
   * Comment ops written while not live — A16's queue, second keyspace.
   *
   * ⚠ **Its own queue, not merged into `pending`.** The two go out as different
   * frames, so one array would have to be re-partitioned on every flush; and the
   * ORDER that matters is within a keyspace, never across them.
   *
   * ⚠ Not re-stamped on flush, exactly like `pending`: re-stamping would make an
   * hour-old offline comment edit beat everything that happened while its author was
   * away.
   */
  private readonly pendingComments: CommentOp[] = [];
  private presence: SheetPresence | null = null;
  /** A5's declaration, kept so a reconnect can re-send it. */
  private declared: { sheetId: string; derivedColumnIds: string[] } | null = null;

  constructor(options: TransportOptions) {
    this.o = options;
    // ⚠ ONE clock for both keyspaces — see `commentClient.ts`'s header. The transport
    // owns it because it is the thing that is one connection.
    const clock = new Lamport();
    this.client = new SheetSyncClient({
      author: options.author,
      apply: options.apply,
      send: (ops) => this.sendOps(ops),
      clock,
    });
    this.comments = new CommentSyncClient({
      // ⚠ The ROOM id, matching `Room.applyCommentOps` — a comment op carries no
      // sheet id, because a room holds exactly one sheet.
      scope: options.room,
      author: options.author,
      clock,
      send: (ops) => this.sendCommentOps(ops),
      // ⚠ A no-op default rather than a required option: a caller with no comment
      // surface still gets a working sheet transport.
      apply: (op) => options.applyComment?.(op),
    });
  }

  get connectionState(): ConnectionState {
    return this.state;
  }

  /**
   * How many local edits are waiting for a connection (A16's queue depth).
   *
   * ⚠ **Both keyspaces.** A surface showing "3 unsent changes" that silently omitted
   * comments would tell somebody their work was safely away when a thread was not —
   * invariant 8's shape, applied to a count rather than a truncation.
   */
  get pendingCount(): number {
    return this.pending.length + this.pendingComments.length;
  }

  open(): void {
    this.closedByUs = false;
    this.dial();
  }

  /** Close deliberately. ⚠ No reconnect follows — this is a decision, not a drop. */
  close(): void {
    this.closedByUs = true;
    this.socket?.close();
    this.socket = null;
    this.setState("idle");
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
    const socket = this.o.connect(this.o.url);
    this.socket = socket;
    socket.onopen = () => {
      this.attempts = 0;
      this.setState("live");
      socket.send(
        JSON.stringify({
          t: "hello",
          protocol: PROTOCOL_VERSION,
          schemaVersion: HANDSHAKE_SCHEMA_VERSION,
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
      this.flush();
    };
    socket.onmessage = (e) => this.receive(e.data);
    socket.onerror = () => {
      /* a socket error is always followed by close; handle it there once */
    };
    socket.onclose = () => {
      this.socket = null;
      if (this.closedByUs || this.state === "refused") return;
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
    const schedule = this.o.schedule ?? ((fn, ms) => void setTimeout(fn, ms));
    schedule(() => {
      if (!this.closedByUs) this.dial();
    }, delay);
  }

  private receive(data: unknown): void {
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
          this.o.onHydrate?.(sheetId, state);
        }
        return;
      }
      case "sheetOp": {
        this.lastClock = frame.clock;
        const result = this.client.receive(frame.ops);
        if (result.conflicts.length > 0) this.o.onConflicts?.(this.client.conflicts);
        return;
      }
      case "sheetRefused":
        this.o.onRefused?.(frame.refused);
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
        this.o.onHistory?.(frame.sheetId, frame.entries, frame.total);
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
        }
        return;
      case "pong":
        return;
    }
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
  requestHistory(sheetId: string, limit?: number): void {
    if (this.state !== "live") return;
    this.socket?.send(JSON.stringify({ t: "sheetHistoryReq", sheetId, ...(limit ? { limit } : {}) }));
  }

  private sendOps(ops: SheetOp[]): void {
    if (this.state !== "live" || !this.socket) {
      this.pending.push(...ops);
      return;
    }
    this.socket.send(JSON.stringify({ t: "sheetOp", ops }));
  }

  private sendCommentOps(ops: CommentOp[]): void {
    if (this.state !== "live" || !this.socket) {
      this.pendingComments.push(...ops);
      return;
    }
    this.socket.send(JSON.stringify({ t: "commentOp", ops }));
  }

  private flush(): void {
    if (!this.socket) return;
    if (this.pending.length > 0) {
      const ops = this.pending.splice(0, this.pending.length);
      this.socket.send(JSON.stringify({ t: "sheetOp", ops }));
    }
    // ⚠ **Comments flush AFTER the sheet ops**, and the order is not cosmetic: a
    // comment names a row, the room narrows it on that row, and a reader who has not
    // yet been told the row exists is one the fan-out withholds it from. Sending the
    // rows first is the same rule `bridge.ts` follows within a single diff.
    if (this.pendingComments.length > 0) {
      const ops = this.pendingComments.splice(0, this.pendingComments.length);
      this.socket.send(JSON.stringify({ t: "commentOp", ops }));
    }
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
