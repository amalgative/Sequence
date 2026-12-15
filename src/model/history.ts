/**
 * §13.4's history — every change, with old value, new value, who and when.
 *
 * **`plan.md` D16, resolved 2026-07-31: history is BOTH local and server-side, the
 * SERVER is authoritative, and it is built LOCAL FIRST.** This module is the local
 * half's vocabulary: pure, clock-free, and knowing nothing about where entries are
 * kept or who displays them.
 *
 * ⚠⚠ **The op log is NOT this and could never have been.** `SqliteStore` prunes
 * `oplog` up to the snapshot clock every time a room saves, because its job is
 * letting a reconnecting client catch up. A history built on it would truncate at
 * an interval nobody chose and would look complete while doing it.
 *
 * ## Derived from the SYNC DIFF, deliberately
 *
 * ⚠ **`sync/diff.ts` already answers "what changed in this commit", and answering
 * it twice is how two answers start disagreeing.** The wire and the history would
 * be two records of the same event, and the interesting case — did this edit
 * happen? — is exactly where a second implementation drifts. So history is built
 * from `SheetDiff` rather than from its own comparison, and inherits three of that
 * module's decisions for free:
 * - **Derived values are never recorded** (A5, invariant 2). `diffCells` skips
 *   derived columns, so a recalculation cannot flood the history with dates nobody
 *   typed. This is not a second gate; it is the same one.
 * - **A deleted row is ONE event**, not thirty cleared cells — `diff.ts` says so in
 *   its own header, and for the same reason: they are different events with
 *   different meanings.
 * - **An absent cell and an explicit null are the same value**, so clearing a cell
 *   reads as one change rather than two.
 *
 * ## ⚠ What "who" is worth
 *
 * **The author is a DECLARED name, not proof.** On self-hosted `hello.identity` is
 * whatever the client says it is, and a solo user's history has no identity behind
 * it at all. A history that presents a claim as an audited fact is worse than no
 * history, because it invites being relied on in the one situation — a claim —
 * where being wrong is expensive. Every surface that shows an author must say what
 * it is worth; `authorIsProven` exists so a surface cannot forget to ask.
 */

import type { CellValue, Sheet } from "./index";
import type { SheetDiff } from "../sync/diff";

/** What kind of change an entry records. */
export type HistoryKind = "cell" | "row" | "rowDelete" | "structure";

export interface HistoryEntry {
  id: string;
  /** Epoch ms. ⚠ An argument, never `Date.now()` — see `entriesFor`. */
  at: number;
  /**
   * Who made the change, as they were known at the time.
   *
   * ⚠ **`null` means nobody was identified**, which is the ordinary solo case and
   * must not be rendered as a person. It is not "unknown user"; it is a change made
   * on this machine by whoever was at it.
   */
  author: string | null;
  kind: HistoryKind;
  /**
   * ⚠ **Absent on a `structure` entry**, which is about the sheet rather than a row.
   * Every consumer filters by kind or compares this to a real id, so an absent one
   * simply never matches — inventing a placeholder id would put structural changes
   * into one unlucky row's history.
   */
  rowId?: string;
  /** Only on a `cell` entry. */
  columnId?: string;
  /** ⚠ Both sides are kept: §13.4 asks for old value AND new value. */
  before?: CellValue;
  after?: CellValue;
  /**
   * A `structure` entry's one-line description — "Column 'Budget' retyped from text
   * to currency".
   *
   * ⚠ **Prose, and deliberately so.** §13.4's sheet history is a list of things that
   * happened to the sheet, read by a person; modelling every structural change as a
   * typed before/after would mean a schema for columns, rules, baselines and
   * calendars inside the history — a second copy of the model, kept in step forever,
   * to render one line of text.
   */
  summary?: string;
}

/** What a caller must supply so this module never reads a clock or a store. */
export interface HistoryMeta {
  at: number;
  author: string | null;
  /** Ids must be unique and are the caller's to mint — see `entriesFor`. */
  nextId: () => string;
}

/**
 * Turn one committed change into history entries.
 *
 * ⚠ **The clock and the id source are ARGUMENTS**, on invariant 1's reasoning
 * applied outside the engine: a function that reads `Date.now()` cannot be tested at
 * the boundary, and a history is mostly interesting at boundaries — what happened
 * before the data date, what happened in the hour a claim is about.
 *
 * ⚠ **`prev` is needed and `next` is not.** The BEFORE value is the only thing the
 * diff does not carry: `CellChange` holds the new value because that is what the
 * wire sends, and adding a before-value to it would change a shape that maps onto a
 * vendored op for the benefit of a consumer the wire does not have.
 *
 * ⚠ **Order matches the diff's own** — rows, then cells, then deletes — because that
 * order is already documented as part of the meaning there, and a history that
 * reordered them would tell a different story from the room about the same commit.
 */
export function entriesFor(prev: Sheet, diff: SheetDiff, meta: HistoryMeta): HistoryEntry[] {
  // ⚠ Keyed by plain `string`, not the branded `RowId`: the ids arriving from
  // `SheetDiff` are the wire's plain strings, and widening here is honest — the
  // question being asked is "did the previous state have this id".
  const before = new Map<string, (typeof prev.rows)[number]>(prev.rows.map((r) => [r.id as string, r]));
  const out: HistoryEntry[] = [];

  for (const row of diff.rows) {
    // ⚠ Only a row the previous state did not have is a CREATION. `diffRows` also
    // emits a row that merely moved or was re-keyed, and recording those as
    // creations would show a programme being built twice over.
    if (before.has(row.rowId)) continue;
    out.push({ id: meta.nextId(), at: meta.at, author: meta.author, kind: "row", rowId: row.rowId });
  }

  for (const cell of diff.cells) {
    const old = before.get(cell.rowId)?.cells[cell.columnId];
    out.push({
      id: meta.nextId(),
      at: meta.at,
      author: meta.author,
      kind: "cell",
      rowId: cell.rowId,
      columnId: cell.columnId,
      // ⚠ `?? null` on both sides: an absent cell and an explicit null are one
      // value, so a history must not show "— → null" as a change somebody made.
      before: old ?? null,
      after: cell.value ?? null,
    });
  }

  for (const rowId of diff.deletes) {
    /**
     * ⚠⚠ **A deleted row carries its CELLS in `before`, and that is what makes
     * §13.4's "a deleted row is recoverable" possible at all.**
     *
     * ⚠ **This is the last moment they exist.** `prev` still holds the row; the next
     * state does not, and nothing else in the log has them — a cell entry is only
     * written when a cell CHANGES, so a row created before the log began and never
     * edited has no cell entries whatsoever. Reconstructing from those would recover
     * an empty row and call it the one that was deleted.
     *
     * ⚠ **`before` rather than a new field**, and it is not a smuggled meaning: for
     * a cell entry `before` is the value that was there before the change, and for a
     * row entry it is the ROW that was there. The kind says which to expect. A new
     * field would also mean changing a schema the servers repo vendors, for a
     * capability the local half can deliver alone.
     */
    out.push({
      id: meta.nextId(),
      at: meta.at,
      author: meta.author,
      kind: "rowDelete",
      rowId,
      before: (before.get(rowId)?.cells ?? {}) as unknown as CellValue,
    });
  }

  return out;
}

// ── §13.4's retention WINDOW ────────────────────────────────────────────────

export const DAY_MS = 86_400_000;

/**
 * The oldest moment a window of `days` still holds, measured back from `now`.
 * `null` means there is no time window — `days` of 0 is "keep everything", not
 * "keep nothing", on `sharing.expiresInDays`' precedent.
 */
export function retentionCutoff(now: number, days: number): number | null {
  return days > 0 ? now - days * DAY_MS : null;
}

export interface RetentionResult {
  /** What survives, in the order it was given. */
  kept: HistoryEntry[];
  /** Older than the window. */
  byAge: number;
  /** Inside the window, and dropped only because the safety ceiling was reached. */
  byCap: number;
  /** The window's oldest moment, or `null` when there is no time window. */
  cutoff: number | null;
}

/**
 * §13.4 / §19's retention window — "recoverable for a configurable window".
 *
 * ⚠⚠ **AGE FIRST, CEILING SECOND, AND THE TWO ARE COUNTED APART.** An entry older
 * than the window goes because the window says so; an entry the CEILING drops was
 * still inside the window and goes only because the log is bounded in memory. The
 * second is the window's promise being broken, and folding it into one "dropped"
 * number would make a broken promise read like a kept one. The panel and the
 * export say which is which.
 *
 * ⚠ **The boundary is INSIDE.** An entry exactly `days` old is still held — `>=`,
 * not `>`. A window of 30 days that dropped the entry from exactly 30 days ago
 * would be a 29.99-day window, and the one entry an auditor counts back to is the
 * one at the edge.
 *
 * ⚠ **`now` is an argument**, on `entriesFor`'s reasoning: the caller decides
 * which moment the window is measured from, so the same log and the same `now`
 * always keep the same entries.
 *
 * ⚠ `entries` is expected oldest-first, as the store holds it, so the ceiling
 * drops from the front.
 */
export function applyRetention(
  entries: HistoryEntry[],
  opts: { now: number; days: number; cap: number },
): RetentionResult {
  const cutoff = retentionCutoff(opts.now, opts.days);
  const young = cutoff === null ? entries : entries.filter((e) => e.at >= cutoff);
  const byAge = entries.length - young.length;
  const byCap = Math.max(0, young.length - opts.cap);
  return { kept: byCap > 0 ? young.slice(byCap) : young, byAge, byCap, cutoff };
}

/**
 * §13.4 — "a deleted row is **recoverable** from a retention window".
 *
 * ⚠⚠ **The retention window IS the history's own reach, and saying so is the
 * honest answer rather than a shortcut.** A row is recoverable for exactly as long
 * as its `rowDelete` entry survives — the window (`applyRetention`), the in-memory
 * ceiling, then the file, then whatever the room kept. **The window bounds the LOG,
 * and recovery reads the log**, so there is one policy and not two: a separate
 * recovery window with its own duration would have to be kept in step with the
 * log's, and the moment they disagreed the product would promise a recovery it
 * could not perform.
 *
 * ⚠ **Returns `null` when the entry is gone OR carries no cells.** A row recovered
 * without its values is not the row that was deleted, and handing back an empty one
 * under its old id is worse than refusing: it looks like a successful recovery.
 */
export function deletedRow(
  entries: HistoryEntry[],
  rowId: string,
): { cells: Record<string, CellValue>; at: number; author: string | null } | null {
  // ⚠ The MOST RECENT deletion, because a row id can be deleted, recovered and
  // deleted again — and the one somebody means is the last.
  const found = [...entriesForRow(entries, rowId)]
    .filter((e) => e.kind === "rowDelete")
    .sort((a, b) => b.at - a.at)[0];
  if (!found) return null;
  const cells = found.before as unknown as Record<string, CellValue> | undefined;
  if (!cells || typeof cells !== "object") return null;
  return { cells, at: found.at, author: found.author };
}

/**
 * Every row the log says was deleted and could be put back, newest first.
 *
 * ⚠ **A row that was deleted and later recovered is EXCLUDED**, by checking it is
 * not on the sheet now — otherwise the list offers to recover something already
 * there, and accepting would duplicate it under a fresh id.
 */
export function recoverableRows(
  entries: HistoryEntry[],
  isOnSheet: (rowId: string) => boolean,
): { rowId: string; at: number; author: string | null }[] {
  const seen = new Set<string>();
  return newestFirst(entries)
    .filter((e): e is HistoryEntry & { rowId: string } => e.kind === "rowDelete" && !!e.rowId)
    .filter((e) => !isOnSheet(e.rowId))
    .filter((e) => (seen.has(e.rowId) ? false : (seen.add(e.rowId), true)))
    .map((e) => ({ rowId: e.rowId, at: e.at, author: e.author }));
}

/**
 * ⚠ **Is this entry's author PROVEN?** Today: never.
 *
 * A surface showing a name has to say what it is worth, and the honest answer
 * depends on how the entry was made — a solo edit has no identity at all, and a
 * self-hosted room's identity is client-declared. **It returns `false` rather than
 * not existing**, so a surface that wants to render an author has to ask the
 * question and receive the awkward answer, instead of never encountering it.
 *
 * When a deployment can authenticate a person, this is the one place that changes.
 */
export function authorIsProven(_entry: HistoryEntry): boolean {
  return false;
}

/**
 * The ROOM's author as a person, not as a session.
 *
 * ⚠ **The room records `op.author`, which is `identity#session`** — `collab.connect`
 * builds it that way because two tabs sharing one author id tie on `ts`, then tie on
 * `author`, and `beats` calls that "neither wins", so the second write vanishes while
 * its author watches. The suffix is load-bearing on the wire and noise to a reader.
 *
 * ⚠ At the LAST `#`, the rule `sync/client.ts`'s `identityOf` and the room both read an author by:
 * the session is the identity plus one `#` and a suffix with none, so only the last `#` is the
 * session's. Cutting at the first turned "ann#site2#a1b2c3d4" into "ann" — somebody else.
 *
 * ## ⚠⚠ Applied ONCE, where the room's record is adopted — never to a whole log (0.6.6)
 *
 * `historyStore.setRemote` puts every room entry's author through this, so **both logs hold a
 * person and every surface shows `entry.author` whole.** It used to be every SURFACE that cut, on
 * every entry — but the LOCAL log has always stored the bare identity (the shell's recorder, the
 * permissions recorder, a comment's author, an automation rule's name), so an identity "ann#site2"
 * showed as "ann" and a rule called "Pour #2" lost its number. An entry carries no mark of which
 * log it came from (a file's are this machine's), so the room's are made a person on the way in
 * rather than every reader guessing. Saved files hold local entries only and read as written.
 *
 * ⚠ Stripped HERE rather than server-side, because the format is Sequence's own. ⚠ It stays a
 * CLAIM either way — see `authorIsProven`.
 */
export function personOfRoomAuthor(author: string | null): string | null {
  if (author === null) return null;
  const cut = author.lastIndexOf("#");
  return cut > 0 ? author.slice(0, cut) : author;
}

/** §13.4 — "reachable from any cell". */
export function entriesForCell(entries: HistoryEntry[], rowId: string, columnId: string): HistoryEntry[] {
  return entries.filter((e) => e.kind === "cell" && e.rowId === rowId && e.columnId === columnId);
}

/**
 * §13.4 — row history, "the same, rolled up, plus creation, moves…".
 *
 * ⚠ Includes the row's own creation and deletion, not only its cells: the clause
 * asks for those explicitly, and a row history that showed edits but not the
 * creation would leave the first event of a row's life missing.
 */
export function entriesForRow(entries: HistoryEntry[], rowId: string): HistoryEntry[] {
  return entries.filter((e) => e.rowId === rowId);
}

/**
 * Newest first, which is the order every surface wants and none should re-derive.
 *
 * ⚠ **Stable within one timestamp**, and that matters more than it looks: a single
 * commit stamps every entry with the same `at`, so an unstable sort would shuffle
 * the rows-then-cells order this module took care to produce.
 */
export function newestFirst(entries: HistoryEntry[]): HistoryEntry[] {
  return [...entries].sort((a, b) => b.at - a.at);
}

/**
 * §13.4 — "Any row is **restorable** to a prior state."
 *
 * Reconstructs a row's authored cells as they stood at `at`, by walking the log
 * backwards from the CURRENT cells and undoing every change made since.
 *
 * ⚠ **Backwards from now, not forwards from nothing.** A forward replay would need
 * the row's whole life in the log, and the log is bounded at both ends — capped in
 * memory, and a file hands back a window. Walking back from the present only needs
 * the entries *since* the target, which is exactly the span a reader is looking at
 * when they ask for this.
 *
 * ⚠⚠ **It reports whether the reconstruction can be TRUSTED, and the caller must
 * check.** If the log does not reach back to `at` — because the cap dropped entries,
 * or the file held more than it handed back — the result is the best that can be
 * assembled and `complete` is false. **Restoring a row to a state that was never
 * real is worse than refusing**, and it is the one failure a history feature must
 * not have: it would quietly write a fiction into the programme and log that as an
 * edit somebody made.
 *
 * ⚠ **Only cells are reconstructed.** A deleted row is not resurrected here and a
 * moved row is not moved back: `rowDelete` and `row` entries carry no payload to
 * restore from, and inventing one would be a different feature wearing this one's
 * name. §13.4's "a deleted row is recoverable from a retention window" is a separate
 * clause and is not built.
 */
export function cellsAt(
  entries: HistoryEntry[],
  rowId: string,
  at: number,
  currentCells: Record<string, CellValue>,
): { cells: Record<string, CellValue>; complete: boolean; undone: number } {
  /**
   * ⚠ **`>=`, not `>`, and the difference is the whole meaning of a restore point.**
   * `restorePoints` returns the moments changes HAPPENED, so "restore to this point"
   * means *put it back to how it stood BEFORE that change* — undoing the change at
   * `at` along with everything after it. With `>` the oldest point on the list is
   * always a no-op, which makes the one restore somebody most wants unreachable.
   * Found by driving the action rather than by reading this function.
   */
  const mine = entriesForRow(entries, rowId)
    .filter((e) => e.kind === "cell" && e.at >= at)
    // Newest first: undoing must run in reverse chronological order, or an older
    // `before` would be overwritten by a newer one and the row would land in a
    // state that never existed.
    .sort((a, b) => b.at - a.at);

  const cells = { ...currentCells };
  for (const e of mine) {
    if (!e.columnId) continue;
    if (e.before === null || e.before === undefined) delete cells[e.columnId];
    else cells[e.columnId] = e.before;
  }

  /**
   * ⚠ **The reconstruction is only trustworthy if the log REACHES the target.** An
   * entry at or before `at` proves the log covers the moment being restored to. With
   * no such entry the walk may have missed changes that happened in the gap, and the
   * honest answer is "cannot be sure" rather than a plausible row.
   */
  const reaches = entriesForRow(entries, rowId).some((e) => e.at <= at);
  return { cells, complete: reaches, undone: mine.length };
}

/**
 * The moments this row could be restored to — one per distinct timestamp, newest
 * first, excluding the present.
 *
 * ⚠ Distinct TIMESTAMPS rather than entries: one commit stamps every entry alike,
 * so offering a restore point per entry would show five identical choices for one
 * paste and let somebody restore to the middle of an atomic edit.
 */
export function restorePoints(entries: HistoryEntry[], rowId: string): number[] {
  const times = new Set(entriesForRow(entries, rowId).filter((e) => e.kind === "cell").map((e) => e.at));
  return [...times].sort((a, b) => b - a);
}

// ── §13.4's SHEET history — structural changes ──────────────────────────────

/**
 * §13.4's third bullet: "**Sheet history** — structural changes: columns added or
 * retyped, rules changed, baselines taken, calendars edited, permissions changed."
 *
 * ⚠⚠ **A second DIFFER, not a second recording path — and that corrects an earlier
 * note of mine.** Columns, baselines, views and schedule settings all live ON the
 * sheet, so they already pass through `commit` and reach the recorder's
 * subscription. What was missing was only that `diffSheet` reports rows and cells
 * and nothing else, because that is all the WIRE carries.
 *
 * ⚠ **Which is also why this stays LOCAL.** No column op, rule op or baseline op
 * exists on the wire — structural changes do not cross it at all — so the server
 * has nothing to record and the vendored schema does not grow a `structure` kind.
 * ⚠ **The two shapes now differ by one kind, deliberately.** When structural
 * changes start syncing, that is when the servers repo learns about them, and not
 * before.
 *
 * ⚠ **PERMISSIONS are named by §13.4 and are NOT here**: they live in
 * `permissionsStore`, not on the sheet, so nothing about them reaches this
 * subscription. That one genuinely does need its own hook, and it is unbuilt.
 *
 * ⚠ **Prose, not a typed before/after.** Modelling every structural change would
 * mean a second copy of the column, rule, baseline and calendar models inside the
 * history, kept in step forever, to render one line a person reads.
 */
export function structuralEntries(prev: Sheet, next: Sheet, meta: HistoryMeta): HistoryEntry[] {
  const out: HistoryEntry[] = [];
  const say = (summary: string) =>
    out.push({ id: meta.nextId(), at: meta.at, author: meta.author, kind: "structure", summary });

  const before = new Map(prev.columns.map((c) => [String(c.id), c]));
  const after = new Map(next.columns.map((c) => [String(c.id), c]));

  for (const [id, col] of after) {
    const old = before.get(id);
    if (!old) {
      say(`Column “${col.name}” added`);
      continue;
    }
    // ⚠ A RETYPE is called out separately from a rename, because §13.4 names it and
    // because it is the structural change that can silently change what cells mean.
    if (old.type !== col.type) say(`Column “${col.name}” retyped from ${old.type} to ${col.type}`);
    if (old.name !== col.name) say(`Column “${old.name}” renamed to “${col.name}”`);
  }
  for (const [id, col] of before) {
    if (!after.has(id)) say(`Column “${col.name}” removed`);
  }

  // ⚠ Baselines are append-only (§5.1 — "never overwritten, only superseded"), so a
  // new one is the only change worth recording, and its NAME is what §5.1 gives a
  // person to refer to it by.
  const hadBaseline = new Set(prev.baselines.map((b) => b.id));
  for (const b of next.baselines) if (!hadBaseline.has(b.id)) say(`Baseline “${b.name}” taken`);

  if (prev.scheduleEnabled !== next.scheduleEnabled) {
    say(next.scheduleEnabled ? "Schedule turned on" : "Schedule turned off");
  }
  // ⚠ The data date moves the whole forecast (§4.7), so it is a structural fact
  // about the programme rather than a setting somebody nudged.
  if (prev.schedule.dataDate !== next.schedule.dataDate) {
    say(`Data date set to ${next.schedule.dataDate ?? "none"}`);
  }
  if (prev.name !== next.name) say(`Sheet renamed from “${prev.name}” to “${next.name}”`);

  return out;
}
