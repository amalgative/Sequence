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
  type ColumnOp,
  type RecurrenceOp,
  type ResourceCalendarOp,
  type RowDeleteOp,
  type RowOp,
  type ScenarioOp,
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

/**
 * A change this person made OFFLINE that replaced a value somebody else wrote meanwhile — §15.4.
 *
 * LWW decided it and LWW stands: the queued edit carried the higher stamp, so the room kept it. What
 * this records is that the person never SAW the value their edit replaced — it was written while they
 * were away — so winning silently would be the silent loss §13.3 designs out, aimed at the colleague.
 * The notice offers "keep theirs", which is an ordinary fresh write of `theirs`, exactly as §13.3's
 * restore is an ordinary fresh write of `mine`.
 *
 * ⚠⚠ **Decided by CAUSALITY, not by comparing clocks alone.** The record exists only when the remote
 * write is newer than the value this person's edit was based on (`base`) — a write they could not have
 * seen. A remote op older than the base is old news they had already overwritten knowingly, and one
 * equal to the base is the very value they chose to replace.
 */
export interface OfflineOverwrite {
  sheetId: string;
  rowId: string;
  columnId: string;
  /** What this person wrote offline — what the cell holds now, everywhere. */
  mine: WireValue;
  /** The value written meanwhile, which `mine` replaced. What "keep theirs" writes back. */
  theirs: WireValue;
  /** Who wrote `theirs`. */
  by: string;
}

/**
 * The identity part of an author id. A connection's author is `identity#session` (`collab.connect`),
 * so two sessions of one person share the part before `#` — the same person on yesterday's session is
 * not "somebody else" when today's reconnect replays their queue.
 */
export function identityOf(author: string): string {
  const at = author.lastIndexOf("#");
  return at > 0 ? author.slice(0, at) : author;
}

/** A snapshot entry that carries a stamp the LWW rules can compare. */
function stampedEntity(item: unknown): (SheetOp & { kind: "row" | "cell" | "rowDelete" }) | null {
  const v = item as { kind?: unknown; sheetId?: unknown; rowId?: unknown; columnId?: unknown; ts?: unknown; author?: unknown } | null;
  if (!v || typeof v !== "object") return null;
  if (v.kind !== "row" && v.kind !== "cell" && v.kind !== "rowDelete") return null;
  if (typeof v.sheetId !== "string" || typeof v.rowId !== "string") return null;
  if (v.kind === "cell" && typeof v.columnId !== "string") return null;
  if (typeof v.ts !== "number" || typeof v.author !== "string") return null;
  return item as SheetOp & { kind: "row" | "cell" | "rowDelete" };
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

  /**
   * Per cell, this client's latest write: its stamp, the value, the stamp the cell held BEFORE it
   * (`base`) and whether it was written while not connected. §15.4's overwrite notice reads it.
   *
   * ⚠ `base` is what this person had SEEN when they typed. Two offline writes to one cell keep the
   * first one's base — the second was based on the person's own unsent value, not on anything new.
   * ⚠ `previous` is the value the cell showed before the write, for the one case `base` cannot
   * answer: a session that went offline before it ever saw the room has no stamps at all.
   */
  private readonly authored = new Map<
    string,
    Map<string, { stamp: Stamp; base: Stamp | null; value: WireValue; previous?: WireValue; offline: boolean }>
  >();

  /** Offline changes that replaced a value written meanwhile — §15.4. Cleared by `resolveOverwrite`. */
  private readonly overwrites: OfflineOverwrite[] = [];

  /** Authors of queued ops restored from an earlier session of this person (`adoptQueued`). */
  private readonly ownAuthors = new Set<string>();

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

  /** Offline changes of this person's that replaced a value written meanwhile — §15.4. */
  get offlineOverwrites(): readonly OfflineOverwrite[] {
    return this.overwrites;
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
   *
   * `previous` is what the cell showed before this write, when the caller knows it (`bridge.ts` does,
   * from the diff). It travels nowhere; §15.4's overwrite notice reads it.
   */
  localCell(sheetId: string, rowId: string, columnId: string, value: WireValue, previous?: WireValue): CellOp {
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
    const before = this.stamps.get(scope)?.get(id) ?? null;
    const prior = this.authored.get(scope)?.get(id);
    // ⚠ A second offline write to one cell keeps the FIRST one's base — see `authored`.
    const base = prior && prior.offline && before && sameStamp(prior.stamp, before) ? prior.base : before;
    this.put(this.stamps, scope, id, { ts: op.ts, author: op.author });
    this.put(this.mine, scope, id, value);
    // ⚠ Likewise the value it replaced: the FIRST offline write's, not this person's own unsent one.
    const replaced = prior && prior.offline && before && sameStamp(prior.stamp, before) ? prior.previous : previous;
    this.put(this.authored, scope, id, {
      stamp: { ts: op.ts, author: op.author },
      base,
      value,
      ...(replaced !== undefined ? { previous: replaced } : {}),
      offline: false,
    });
    // ⚠ Typing into a cell that already had a conflict resolves it: this person
    // has just decided what the cell should say, and offering to restore a value
    // they have themselves replaced would be offering to undo their own edit.
    this.resolveAt(sheetId, rowId, columnId);
    // ⚠ …and the same for §15.4's overwrite notice: a fresh write here is their answer to it.
    this.resolveOverwriteAt(sheetId, rowId, columnId);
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

  /**
   * Set or clear one person's calendar — §4.1's resource calendar, written WHOLE (`wire.ts`).
   *
   * ⚠ Stamped like any other op and raced by LWW, but never raised as a CONFLICT: the banner's
   * restore offers a cell back, and a calendar is not a cell. The later write wins, as for a row.
   */
  localResourceCalendar(sheetId: string, resourceId: string, value: Record<string, unknown> | null): ResourceCalendarOp {
    const op: ResourceCalendarOp = {
      kind: "resourceCalendar",
      sheetId,
      resourceId,
      value,
      ts: this.clock.tick(),
      author: this.author,
    };
    const { scope, id } = entityKey(op);
    this.put(this.stamps, scope, id, { ts: op.ts, author: op.author });
    this.send([op]);
    return op;
  }

  /**
   * Set or clear a recurring task's pattern (wire 1.2.0) — written whole, raced by LWW, never a
   * conflict banner: `localResourceCalendar`'s rules.
   */
  localRecurrence(sheetId: string, rowId: string, value: Record<string, unknown> | null): RecurrenceOp {
    const op: RecurrenceOp = { kind: "recurrence", sheetId, rowId, value, ts: this.clock.tick(), author: this.author };
    const { scope, id } = entityKey(op);
    this.put(this.stamps, scope, id, { ts: op.ts, author: op.author });
    this.send([op]);
    return op;
  }

  /**
   * Add, change, move or delete a column (wire 1.3.0) — its shared definition and its place, written
   * whole; `null` deletes. Raced by LWW and never a conflict banner: `localResourceCalendar`'s rules.
   *
   * ⚠⚠ **The stamp is what keeps a delete deleted.** It stays in `stamps` after the column is gone, so
   * an older add arriving late — a reconnect's replay, a slow peer — comes back `stale` from `receive`
   * and is never applied. Forgetting a deleted column's stamp would resurrect it.
   */
  localColumn(sheetId: string, columnId: string, value: Record<string, unknown> | null, after?: string | null): ColumnOp {
    const op: ColumnOp = {
      kind: "column",
      sheetId,
      columnId,
      value,
      ...(value !== null && after !== undefined ? { after } : {}),
      ts: this.clock.tick(),
      author: this.author,
    };
    const { scope, id } = entityKey(op);
    this.put(this.stamps, scope, id, { ts: op.ts, author: op.author });
    this.send([op]);
    return op;
  }

  /**
   * Share, update or stop sharing one part of a scenario (wire 1.4.0) — written whole, raced by LWW,
   * never a conflict banner: `localResourceCalendar`'s rules. ⚠ The stamp stays after a `null`, so an
   * older share arriving late comes back `stale` — `localColumn`'s reason.
   */
  localScenario(sheetId: string, scenarioId: string, part: number, value: Record<string, unknown> | null): ScenarioOp {
    const op: ScenarioOp = { kind: "scenario", sheetId, scenarioId, part, value, ts: this.clock.tick(), author: this.author };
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
        if (op.kind === "cell") this.noteOfflineWin(op, scope, id, current);
        result.stale.push(op);
        continue;
      }
      if (op.kind === "cell" && op.author !== this.author) {
        const conflict = this.recordOverwrite(op, scope, id);
        if (conflict) result.conflicts.push(conflict);
        this.loseOffline(op, scope, id);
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

  // ── §15.4: offline ────────────────────────────────────────────────────────

  /**
   * Mark a cell op as written while NOT connected — the transport calls this as it queues one.
   * Returns the stamp the cell held when it was written and the value it showed, which the queue
   * persists so a restart can still tell an unseen write from old news (`adoptQueued`).
   */
  markOffline(op: SheetOp): { base: Stamp | null; previous?: WireValue } | null {
    if (op.kind !== "cell") return null;
    const { scope, id } = entityKey(op);
    const a = this.authored.get(scope)?.get(id);
    if (!a || !sameStamp(a.stamp, op)) return null;
    a.offline = true;
    return { base: a.base, ...(a.previous !== undefined ? { previous: a.previous } : {}) };
  }

  /**
   * Take back queued ops from an earlier session of this person — a restart, or a crash, with
   * changes still waiting (§15.4). Called BEFORE the connection opens.
   *
   * ⚠⚠ **The stamps are the ops' own, and the clock observes them**, so this session's next write
   * lands above them and the reconnect's snapshot is raced against them exactly as if the app had
   * never closed: a value of the room's that the queue beats stays out (`admitSnapshot`), one that
   * beats the queue raises §13.3's conflict, and a value written meanwhile raises §15.4's notice.
   */
  adoptQueued(entries: readonly { op: SheetOp; base?: Stamp | null; offline?: boolean; previous?: WireValue }[]): void {
    for (const { op, base, offline, previous } of entries) {
      this.clock.observe(op.ts);
      this.ownAuthors.add(op.author);
      const { scope, id } = entityKey(op);
      const stamp: Stamp = { ts: op.ts, author: op.author };
      const current = this.stamps.get(scope)?.get(id);
      if (current && !beats(stamp, current)) continue;
      this.put(this.stamps, scope, id, stamp);
      if (op.kind === "cell") {
        this.put(this.mine, scope, id, op.value);
        this.put(this.authored, scope, id, {
          stamp,
          base: base ?? null,
          value: op.value,
          ...(previous !== undefined ? { previous } : {}),
          offline: offline === true,
        });
      }
    }
  }

  /**
   * Race a joiner's snapshot rows and cells against what this client already holds, and keep only
   * what wins — the welcome's half of `receive`.
   *
   * ⚠⚠ **Without this a reconnect's snapshot OVERWROTE the person's offline work on their own
   * screen.** The bridge's hydrate writes values as given; the queue then flushed, won in the room,
   * and the person was left looking at the value their edit had replaced — the room and the screen
   * disagreeing with nothing to say so. Now an entry this client's stamp beats is left out, and it is
   * the same `beats` the room uses, so the screen ends where the room does.
   *
   * ⚠ An entry without a stamp passes through untouched (nothing to race it with); every stamped one
   * is observed by the clock, and a winning one is recorded, so a later, older op stays stale.
   */
  admitSnapshot(rows: readonly unknown[], cells: readonly unknown[]): { rows: unknown[]; cells: unknown[]; conflicts: Conflict[] } {
    const conflicts: Conflict[] = [];
    const admit = (items: readonly unknown[]) =>
      items.filter((item) => {
        const op = stampedEntity(item);
        if (!op) return true;
        this.clock.observe(op.ts);
        const { scope, id } = entityKey(op);
        const stamp: Stamp = { ts: op.ts, author: op.author };
        const current = this.stamps.get(scope)?.get(id);
        if (current && !beats(stamp, current)) {
          if (op.kind === "cell") this.noteOfflineWin(op, scope, id, current);
          return false;
        }
        if (op.kind === "cell" && op.author !== this.author) {
          const conflict = this.recordOverwrite(op, scope, id);
          if (conflict) conflicts.push(conflict);
          this.loseOffline(op, scope, id);
        }
        this.put(this.stamps, scope, id, stamp);
        return true;
      });
    return { rows: admit(rows), cells: admit(cells), conflicts };
  }

  /** "Keep theirs" was answered elsewhere (by a fresh write) or "keep mine" was chosen: stop showing it. */
  resolveOverwrite(o: { sheetId: string; rowId: string; columnId: string }): void {
    this.resolveOverwriteAt(o.sheetId, o.rowId, o.columnId);
  }

  /** Is this author this person — this session, or one whose queue was adopted? */
  private isOwn(author: string): boolean {
    return author === this.author || this.ownAuthors.has(author) || identityOf(author) === identityOf(this.author);
  }

  /**
   * A remote cell op came back STALE against what this client holds. If what it holds is an OFFLINE
   * write of this person's, and the remote value is one they never saw, record §15.4's notice.
   */
  private noteOfflineWin(op: CellOp, scope: string, id: string, current: Stamp): void {
    if (this.isOwn(op.author)) return;
    const a = this.authored.get(scope)?.get(id);
    if (!a || !a.offline || !sameStamp(a.stamp, current)) return;
    // Theirs and mine agree: nothing was lost either way.
    if (sameValue(op.value, a.value)) return;
    if (a.base) {
      // ⚠ Causality, not clocks alone: only a write NEWER than what this person had seen. Equal to the
      // base is the value they chose to replace; older is history they had already overwritten.
      if (!beats({ ts: op.ts, author: op.author }, a.base)) return;
    } else if (a.previous !== undefined && sameValue(op.value, a.previous)) {
      // ⚠ No stamp to compare (this session never saw the room before going offline): the value the
      // cell showed when they typed is the one they chose to replace, so it is not news.
      return;
    }
    const existing = this.overwrites.find((o) => o.sheetId === op.sheetId && o.rowId === op.rowId && o.columnId === op.columnId);
    if (existing) {
      existing.theirs = op.value;
      existing.by = op.author;
      return;
    }
    this.overwrites.push({ sheetId: op.sheetId, rowId: op.rowId, columnId: op.columnId, mine: a.value, theirs: op.value, by: op.author });
  }

  /** A remote write BEAT this person's — it is §13.3's conflict now, and no longer an offline win. */
  private loseOffline(op: CellOp, scope: string, id: string): void {
    const a = this.authored.get(scope)?.get(id);
    if (a) a.offline = false;
    this.resolveOverwriteAt(op.sheetId, op.rowId, op.columnId);
  }

  private resolveOverwriteAt(sheetId: string, rowId: string, columnId: string): void {
    const i = this.overwrites.findIndex((o) => o.sheetId === sheetId && o.rowId === rowId && o.columnId === columnId);
    if (i >= 0) this.overwrites.splice(i, 1);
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

function sameStamp(a: Stamp, b: { ts: number; author: string }): boolean {
  return a.ts === b.ts && a.author === b.author;
}

/** Wire values are JSON; an empty cell is `null` or absent, and the two are one value. */
function sameValue(a: WireValue | undefined, b: WireValue | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}
