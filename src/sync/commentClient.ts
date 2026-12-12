/**
 * The comment sync client — §13.1, `plan.md` D18. ROADMAP 4.4.
 *
 * `client.ts`'s sibling and its discipline exactly: transport-agnostic, no socket, no
 * DOM, no React, no clock. It stamps local comment intents, decides which incoming
 * ops win, and applies the winners.
 *
 * ## ⚠ Why this is a SECOND client and not three methods on `SheetSyncClient`
 *
 * The servers repo made the same call for the same reason, and its `messages.ts` says
 * so: a comment is a different LWW keyspace, a different permission question (the ROW
 * axis only — a comment has no column) and a different narrowing path. Sharing the
 * class would mean one `receive` branching on the payload, and the branch that
 * matters would sit inside a method whose name says nothing about it.
 *
 * ## ⚠⚠ The Lamport clock is SHARED with the sheet client, and that is deliberate
 *
 * Two keyspaces, one causal process. A client running two independent clocks would
 * stamp a comment written after observing a cell op as though it had not seen it —
 * and while per-entity LWW would still converge, `lww.ts`'s rule is "observe before
 * tick, always", and having two counters in one process is how that rule stops being
 * checkable. The transport owns the clock and hands it to both.
 *
 * ## ⚠ There is no §13.3 conflict banner here, and that is not an omission
 *
 * A cell has one value, so a colleague's write destroys yours and the loss has to be
 * shown. D18's keys mean a comment almost never has that shape: reactions are keyed
 * per person per emoji, resolve and delete are their own entities, and the only
 * genuine race left is one author editing their own comment from two devices. There
 * is no third party's work to lose, so there is nothing to put in a banner.
 */

import { beats, Lamport } from "./lww";
import { commentEntityKey, type CommentIntent, type CommentOp } from "../model/commentWire";
import type { Stamp } from "../model/wire";

export interface CommentSyncOptions {
  /**
   * The LWW entity scope — **the ROOM id**, matching `Room.applyCommentOps`, which
   * keys by `commentEntityKey(this.id, op)`.
   *
   * ⚠ A comment op carries no sheet id, because a room holds exactly one sheet. The
   * scope never crosses the wire, so this only has to be internally consistent — it
   * mirrors the server's choice so the two are readable side by side rather than
   * because a mismatch would break anything.
   */
  scope: string;
  /** This client's stable author id — the LWW tie-break. ⚠ Per USER, not per session. */
  author: string;
  /** Shared with the sheet client. See the header. */
  clock: Lamport;
  /** Put ops on the wire. Called synchronously as comments are written. */
  send: (ops: CommentOp[]) => void;
  /** Apply a winning remote op to local state. Never called for a stale one. */
  apply: (op: CommentOp) => void;
}

/** What one batch of incoming ops did. Reported in full — invariant 8. */
export interface CommentReceiveResult {
  applied: CommentOp[];
  /**
   * Ops that lost to something already here.
   *
   * ⚠ Reported rather than dropped silently, for `ReceiveResult.stale`'s reason: a
   * reconnect replays from `since`, and a client that quietly ignored a whole delta
   * would look identical to one that had converged.
   */
  stale: CommentOp[];
}

export class CommentSyncClient {
  private readonly o: CommentSyncOptions;
  /** The winning stamp per entity id, within this client's one scope. */
  private readonly stamps = new Map<string, Stamp>();

  constructor(options: CommentSyncOptions) {
    this.o = options;
  }

  /**
   * Stamp a local comment intent and emit it.
   *
   * ⚠ **The op is NOT applied locally from here.** The store has already changed —
   * the surface wrote the comment and this is the notification — so applying it again
   * would be the echo `bridge.ts` exists to prevent. This is the reverse of `receive`
   * on purpose.
   */
  local(intent: CommentIntent): CommentOp {
    const stamp: Stamp = { ts: this.o.clock.tick(), author: this.o.author };
    // ⚠ The cast is the price of spreading a discriminated union. TypeScript widens
    // `{...intent, stamp}` to a union of partials rather than distributing over the
    // members; `CommentIntent` is `CommentOp` minus exactly this field, so restoring
    // it restores the union. Kept at this one line rather than loosened in the type.
    const op = { ...intent, stamp } as CommentOp;
    const { id } = commentEntityKey(this.o.scope, op);
    this.stamps.set(id, stamp);
    this.o.send([op]);
    return op;
  }

  /**
   * Take a batch of remote ops: apply the winners, report the rest.
   *
   * ⚠ **The clock observes every op before the staleness check**, matching
   * `client.receive` line for line so the two read identically.
   *
   * ⚠ **But do not believe the stronger claim, which `client.ts`'s header makes and
   * this one deliberately does not.** Observing the STALE ones cannot actually change
   * the clock: an op is stale only when its `ts` is less than or equal to the current
   * stamp for its entity, and that stamp was itself either observed here or minted by
   * `local` — so the clock is already at least that high. **The line is defensive and
   * its effect is unreachable.** Established 2026-07-31 by mutating it (moving the
   * observe past the `continue`) and finding the suite still green; the test that
   * claimed to cover it was vacuous and was rewritten to assert what is real. Keep the
   * line — it costs nothing and keeps the two clients symmetrical — but do not write a
   * test that pretends to exercise it.
   */
  receive(ops: readonly CommentOp[]): CommentReceiveResult {
    const result: CommentReceiveResult = { applied: [], stale: [] };
    for (const op of ops) {
      this.o.clock.observe(op.stamp.ts);
      const { id } = commentEntityKey(this.o.scope, op);
      const current = this.stamps.get(id);
      if (current && !beats(op.stamp, current)) {
        result.stale.push(op);
        continue;
      }
      this.stamps.set(id, op.stamp);
      this.o.apply(op);
      result.applied.push(op);
    }
    return result;
  }
}
