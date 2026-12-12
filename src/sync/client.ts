/**
 * The sheet sync client — `spec.md` §13.3, `plan.md` A5/A6. ROADMAP 4.3.
 *
 * Transport-agnostic and pure in the way the engine is (`plan.md` A3 for the same
 * reason): no socket, no DOM, no React, no clock. It turns local edits into
 * stamped ops, decides which incoming ops win, and — the part §13.3 actually
 * promises — notices when somebody else's write has overwritten a value **this**
 * person authored, so the loss can be shown rather than swallowed.
 *
 * ## Why the loss has to be detected HERE and not reported by the server
 *
 * The room drops LWW losers without a word, deliberately: `applySheetOps` returns
 * `accepted` and `refused`, and an op that merely lost its race is in neither —
 * "a loss is not a refusal" is one of its tests. That looks like a gap and is not,
 * because of how Lamport ordering constrains the two ways a write can lose:
 *
 * - **I lose to an op I had already seen.** Impossible: observing it advanced my
 *   clock, so my write is stamped above it and wins.
 * - **I lose to an op that was in flight while mine was.** Then it is on its way
 *   to me too, and it arrives — every accepted op is fanned out. So the winner
 *   always reaches the loser's client.
 *
 * Which means the client has everything it needs: the winning value, its author,
 * and its own record of what it wrote. Asking the server to report losses as well
 * would put the same fact on the wire twice, and the two could disagree.
 *
 * ⚠ **What is NOT here.** The transport (there is no `sheetOp` client frame in
 * `ws-host` yet), the exclusive lock §13.3 requires for structural operations, and
 * comments/attachments/history (4.4, 4.5). This is the convergence half.
 */

import { beats, Lamport } from "./lww";
import {
  entityKey,
  type CellOp,
  type RowDeleteOp,
  type RowOp,
  type SheetOp,
  type Stamp,
  type WireValue,
} from "../model/wire";

/**
 * One overwrite of a value this person authored — §13.3's banner, as data.
 *
 * "The loser is shown a banner naming who overwrote them, with a one-click restore
 * of their value." All three nouns are here: who (`by`), what replaced it
 * (`theirs`), and what to put back (`mine`).
 */
export interface Conflict {
  sheetId: string;
  rowId: string;
  columnId: string;
  /** The value this person authored and lost. What `restore` writes back. */
  mine: WireValue;
  /** What is in the cell now. */
  theirs: WireValue;
  /** Who overwrote it — the author of the winning op. */
  by: string;
}

export interface SheetSyncOptions {
  /**
   * This client's stable author id — the LWW tie-break and the "who overwrote
   * you" in every banner.
   *
   * ⚠ Stable per USER, not per session. Two tabs of the same account sharing an
   * author id can tie on `ts` and then tie on `author`, which `beats` resolves as
   * "neither wins" — so the second write is dropped and the person watches their
   * own edit disappear. A session suffix is the fix, and it belongs to whatever
   * opens the socket rather than here.
   */
  author: string;
  /** Put ops on the wire. Called synchronously as edits are made. */
  send: (ops: SheetOp[]) => void;
  /** Apply a winning remote op to local state. Never called for a stale one. */
  apply: (op: SheetOp) => void;
  /**
   * The Lamport clock, injectable so the COMMENT client can share it.
   *
   * ⚠ **One causal process, one clock.** Comments are a second LWW keyspace
   * (`commentClient.ts`), and per-entity LWW would converge with two independent
   * counters — but `lww.ts`'s rule is "observe before tick, always", and two counters
   * in one process is how that rule stops being checkable. Defaults to a fresh clock,
   * so a caller that has only a sheet is unaffected.
   */
  clock?: Lamport;
}

/** What one batch of incoming ops did. Reported in full — invariant 8. */
export interface ReceiveResult {
  /** Ops that won and were applied locally. */
  applied: SheetOp[];
  /**
   * Ops that lost to something already here.
   *
   * ⚠ Reported rather than dropped silently. A well-behaved room does not send
   * these — but a reconnect replays from `since`, and a client that quietly
   * ignored a whole delta would look identical to one that had converged.
   */
  stale: SheetOp[];
  /** Conflicts this batch created — new records only, not the standing list. */
  conflicts: Conflict[];
}

export class SheetSyncClient {
  private readonly author: string;
  private readonly send: (ops: SheetOp[]) => void;
  private readonly apply: (op: SheetOp) => void;
  private readonly clock: Lamport;

  /**
   * The winning stamp per entity, scoped by sheet.
   *
   * ⚠ **Nested by sheet rather than a joined string key**, which is the same
   * decision the room made when it kept rows and cells in two collections: a
   * composite key needs a separator no id can contain, and `entityKey` already
   * joins a cell's row and column with a colon. Nesting cannot collide at all, so
   * there is nothing to reason about.
   */
  private readonly stamps = new Map<string, Map<string, Stamp>>();

  /**
   * Per cell entity, the value THIS client authored and has not yet lost.
   *
   * ⚠ This is the whole mechanism behind §13.3's banner, and it is why the client
   * keeps a shadow of its own writes rather than reading the sheet: by the time a
   * remote op is applied the store holds the winner's value, and the loser's is
   * gone. Nothing else in the product remembers what this person typed.
   */
  private readonly mine = new Map<string, Map<string, WireValue>>();

  /** Outstanding conflicts, newest last. Cleared by `restore` or `dismiss`. */
  private readonly open: Conflict[] = [];

  constructor(opts: SheetSyncOptions) {
    this.author = opts.author;
    this.send = opts.send;
    this.apply = opts.apply;
    this.clock = opts.clock ?? new Lamport();
  }

  /** Every unresolved overwrite of this person's work. */
  get conflicts(): readonly Conflict[] {
    return this.open;
  }

  /** The last Lamport time this client has seen — A16's cache clock. */
  get lastSeen(): number {
    return this.clock.peek();
  }

  // ── Producing ops ─────────────────────────────────────────────────────────

  /**
   * Write one cell locally and emit the op.
   *
   * ⚠ **No A5 check here** — `validateCellOp` is the gate, and it lives at the
   * edit surface where the columns are known. This module never sees a `Column`,
   * on purpose: giving it the sheet's columns would make it the second place that
   * decides what is derived, and `wire.ts` is explicit that there is one answer so
   * the screen and the wire cannot disagree.
   */
  localCell(sheetId: string, rowId: string, columnId: string, value: WireValue): CellOp {
    const op: CellOp = {
      kind: "cell",
      sheetId,
      rowId,
      columnId,
      value,
      ts: this.clock.tick(),
      author: this.author,
    };
    const { scope, id } = entityKey(op);
    this.put(this.stamps, scope, id, { ts: op.ts, author: op.author });
    this.put(this.mine, scope, id, value);
    // ⚠ Typing into a cell that already had a conflict resolves it: this person
    // has just decided what the cell should say, and offering to restore a value
    // they have themselves replaced would be offering to undo their own edit.
    this.resolveAt(sheetId, rowId, columnId);
    this.send([op]);
    return op;
  }

  /** Create or re-parent a row locally and emit the op. */
  localRow(op: Omit<RowOp, "ts" | "author">): RowOp {
    const full: RowOp = { ...op, ts: this.clock.tick(), author: this.author };
    const { scope, id } = entityKey(full);
    this.put(this.stamps, scope, id, { ts: full.ts, author: full.author });
    this.send([full]);
    return full;
  }

  /** Delete a row locally and emit the op. */
  localRowDelete(sheetId: string, rowId: string): RowDeleteOp {
    const op: RowDeleteOp = {
      kind: "rowDelete",
      sheetId,
      rowId,
      ts: this.clock.tick(),
      author: this.author,
    };
    const { scope, id } = entityKey(op);
    this.put(this.stamps, scope, id, { ts: op.ts, author: op.author });
    this.send([op]);
    return op;
  }

  // ── Consuming ops ─────────────────────────────────────────────────────────

  /**
   * Take a batch of remote ops: apply the winners, report the rest.
   *
   * ⚠ **The clock observes EVERY op, including the stale ones.** They came from
   * the room, so they are causally in this client's past whether or not they won
   * anything here; a client that only observed the winners could stamp its next
   * write behind state the room has already seen and lose a race it should have
   * won. That failure is silent, which is why it is worth the extra line.
   */
  receive(ops: readonly SheetOp[]): ReceiveResult {
    const result: ReceiveResult = { applied: [], stale: [], conflicts: [] };
    for (const op of ops) {
      this.clock.observe(op.ts);
      const { scope, id } = entityKey(op);
      const stamp: Stamp = { ts: op.ts, author: op.author };
      const current = this.stamps.get(scope)?.get(id);
      if (current && !beats(stamp, current)) {
        result.stale.push(op);
        continue;
      }
      if (op.kind === "cell" && op.author !== this.author) {
        const conflict = this.recordOverwrite(op, scope, id);
        if (conflict) result.conflicts.push(conflict);
      }
      this.put(this.stamps, scope, id, stamp);
      this.apply(op);
      result.applied.push(op);
    }
    return result;
  }

  /**
   * Note that a remote write has replaced a value this person authored.
   *
   * ⚠ **A second overwrite of the same cell UPDATES the existing record rather
   * than adding one.** `mine` is cleared by the first, so there is nothing left to
   * lose — but the banner would then be offering to restore over a value that has
   * since changed again, and would name the wrong person as having done it. What
   * this person lost is still what they typed; what replaced it is whatever is
   * there now.
   */
  private recordOverwrite(op: CellOp, scope: string, id: string): Conflict | null {
    const existing = this.open.find(
      (c) => c.sheetId === op.sheetId && c.rowId === op.rowId && c.columnId === op.columnId,
    );
    if (existing) {
      existing.theirs = op.value;
      existing.by = op.author;
      return null;
    }
    const authored = this.mine.get(scope)?.get(id);
    if (authored === undefined) return null;
    this.mine.get(scope)?.delete(id);
    const conflict: Conflict = {
      sheetId: op.sheetId,
      rowId: op.rowId,
      columnId: op.columnId,
      mine: authored,
      theirs: op.value,
      by: op.author,
    };
    this.open.push(conflict);
    return conflict;
  }

  // ── Resolving a conflict ──────────────────────────────────────────────────

  /**
   * §13.3's one-click restore: put this person's value back.
   *
   * ⚠ **A fresh write, not a rewind.** It goes out with a new stamp above
   * everything seen, so it wins by the ordinary rule and the other person sees it
   * arrive — and if they restore in turn, they win in turn. A mechanism that
   * reached behind LWW to reinstate an old stamp would make the two clients
   * disagree about which value is current, which is worse than the overwrite it
   * was fixing.
    *
   * ⚠ **This is not what the app calls, and that is deliberate.** It mints the op
   * and sends it; it cannot write the value into the sheet, because this module has
   * no sheet — and a restore that only reaches the room leaves the person who
   * clicked it watching the value that beat them. `state/collabStore.ts` restores
   * through an ordinary `setCell` instead, which writes locally, emits exactly one
   * op, and puts the restore on that person's undo stack where it belongs.
   * Kept because it is the honest primitive for a caller that has already written.
   */
  restore(conflict: Conflict): CellOp {
    this.resolve(conflict);
    return this.localCell(conflict.sheetId, conflict.rowId, conflict.columnId, conflict.mine);
  }

  /**
   * Accept the loss and stop showing it.
   *
   * ⚠ Required, not a nicety: §13.3 rules out blocking locks, so a banner that
   * could only be answered by restoring would leave someone stuck choosing between
   * overwriting a colleague and living with the banner.
   */
  dismiss(conflict: Conflict): void {
    this.resolve(conflict);
  }

  private resolve(conflict: Conflict): void {
    this.resolveAt(conflict.sheetId, conflict.rowId, conflict.columnId);
  }

  private resolveAt(sheetId: string, rowId: string, columnId: string): void {
    const i = this.open.findIndex(
      (c) => c.sheetId === sheetId && c.rowId === rowId && c.columnId === columnId,
    );
    if (i >= 0) this.open.splice(i, 1);
  }

  private put<T>(m: Map<string, Map<string, T>>, scope: string, id: string, value: T): void {
    let inner = m.get(scope);
    if (!inner) {
      inner = new Map<string, T>();
      m.set(scope, inner);
    }
    inner.set(id, value);
  }
}
