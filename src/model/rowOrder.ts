/**
 * Sibling order applied to a SHEET — `plan.md` D14. The half of the decision that
 * knows what a row is.
 *
 * `order.ts` is the pure key algebra: it makes strings that sort between other
 * strings and knows nothing about rows. This module is where those keys meet
 * `sheet.rows`, and it exists because the two carry the same information in
 * different forms and the failure mode is them disagreeing.
 *
 * ## The invariant, stated once
 *
 * ⚠ **Within one parent, keys increase in ARRAY order.** Not "the array is sorted
 * by key" globally — a child's key is only ever compared with its siblings', so a
 * row three levels down may hold a key below its own parent's and that is fine.
 *
 * ## Which side is the authority — and it depends on the direction
 *
 * ⚠ **A local edit moves the array; the key follows.** The person doing the editing
 * is looking at the array — it is the render order, the row numbers in §1.4's
 * predecessor cells, and what the grid draws. So `reconcileOrders` reads the array
 * and re-keys the rows that no longer fit.
 *
 * ⚠ **A remote row arrives as a key; the array follows.** Nobody here saw where the
 * author put it, and the key is the only statement of intent that survived the trip.
 * So `insertionIndexFor` reads the key and finds the array slot.
 *
 * Getting this backwards in either direction is the bug this module exists to
 * prevent: re-keying on a remote apply would overwrite the author's placement with
 * this client's guess, and placing a local insert by key would move a row the user
 * just dropped somewhere they can see.
 */

import { childrenIndex, childrenOf, descendantsOf, type Row } from "./row";
import type { RowId } from "./ids";
import { initialOrders, isOrderKey, orderBetween, ordersBetween } from "./order";

/**
 * Sort order for two rows under the same parent.
 *
 * ⚠ **Ties break on row id, and ties are REACHABLE rather than theoretical.** Two
 * clients inserting between the same neighbours run the same deterministic
 * `orderBetween` and get the *same* key, so something has to settle it.
 *
 * ⚠ **§10.1 says "ties break on author id" and this uses the ROW id instead**, which
 * is a deliberate reading rather than an oversight. A `Row` carries no author — only
 * an op does (`wire.ts`'s `Stamp`) — so breaking on the author would mean storing one
 * per row for the sole purpose of resolving a draw. The row id is already unique,
 * already replicated, and already known to every client holding either row. An author
 * id is none of the last two once the op has been applied and forgotten.
 *
 * ⚠ **`ids.ts` says nothing may sort by an id**, and this is the one exception, noted
 * there too. The key states the position; the id only settles a tie.
 */
export function compareOrder(a: Pick<Row, "id" | "order">, b: Pick<Row, "id" | "order">): number {
  if (a.order !== b.order) return a.order < b.order ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/** A key that sorts after every existing child of `parentId`. */
export function orderAtEnd(rows: Row[], parentId: RowId | null): string {
  const siblings = childrenOf(rows, parentId);
  // ⚠ The MAXIMUM key, not the last sibling's. They are the same whenever the
  // invariant holds, and taking the max is what makes this correct while it is
  // being restored — `reconcileOrders` calls into here mid-repair.
  let max: string | null = null;
  for (const s of siblings) if (max === null || s.order > max) max = s.order;
  return orderBetween(max, null);
}

/**
 * A key placing a row immediately after `afterRowId` among that row's siblings.
 *
 * ⚠ `afterRowId` must name a real row; "after nothing" is `orderAtEnd`, spelled out
 * rather than folded in as a `null` case. A `null` that means "the end" reads as
 * "the beginning" to everyone who has used a splice API, and this is not a place to
 * be clever.
 */
export function orderAfter(rows: Row[], afterRowId: RowId): string {
  const after = rows.find((r) => r.id === afterRowId);
  if (!after) return orderAtEnd(rows, null);
  const siblings = childrenOf(rows, after.parentId).filter((r) => r.id !== after.id);
  // The next key up, if there is one. Anything below `after` is not a bound.
  //
  // ⚠ Strictly greater than `after`'s KEY, not merely sorting after it. A sibling
  // holding the same key with a higher id sorts below by the tie-break and would
  // otherwise become a bound equal to the lower one — which `orderBetween` refuses,
  // correctly, by throwing. Duplicates are `reconcileOrders`'s job, not this one's.
  let next: string | null = null;
  for (const s of siblings) {
    if (s.order <= after.order) continue;
    if (next === null || s.order < next) next = s.order;
  }
  return orderBetween(after.order, next);
}

/**
 * A key that sorts immediately BEFORE a row, among its siblings.
 *
 * ⚠ **The mirror of `orderAfter`, and it needs its own function rather than
 * "`orderAfter` of the previous sibling".** A row's predecessor in the ARRAY is
 * often not its previous sibling — it may be the last descendant of the sibling
 * above, which lives in a different sibling set whose keys say nothing about where
 * this row sits. Asking the sibling set directly is the only version that is right
 * for a hierarchy.
 *
 * ⚠ **Strictly LESS than this row's key**, mirroring `orderAfter`'s strictness: a
 * sibling holding the same key with a lower id sorts above by the tie-break, and
 * taking it as a bound would hand `orderBetween` two equal bounds, which it
 * correctly refuses. Duplicates are `reconcileOrders`'s job.
 *
 * ⚠ **A first sibling gets `orderBetween(null, …)`** — an open lower bound — which
 * is exactly what "there is nothing above me" means.
 */
export function orderBefore(rows: Row[], beforeRowId: RowId): string {
  const before = rows.find((r) => r.id === beforeRowId);
  if (!before) return orderAtEnd(rows, null);
  const siblings = childrenOf(rows, before.parentId).filter((r) => r.id !== before.id);
  let prev: string | null = null;
  for (const s of siblings) {
    if (s.order >= before.order) continue;
    if (prev === null || s.order > prev) prev = s.order;
  }
  return orderBetween(prev, before.order);
}

/**
 * Keys for a freshly built list, assigned by array position.
 *
 * ⚠ **Flat, across the whole array rather than per parent**, and that is correct for
 * any list built depth-first: siblings appear in increasing array order, so keys
 * assigned by position increase within every parent group too. It also makes the
 * keys globally ascending at t=0, which is the strongest form of "the file opened
 * exactly as it was saved".
 *
 * ⚠ **Deterministic** — the same list in, the same keys out, on every client, with
 * nobody having spoken. That is what makes the `.ammg` migration safe.
 */
export function withInitialOrders<T extends Omit<Row, "order">>(rows: T[]): (T & { order: string })[] {
  // ⚠ `initialOrders`, not a chain of `orderBetween(prev, null)`: balanced keys are the shortest
  // this list can have (2026-10-06 — `order.ts`'s header on key length).
  const keys = initialOrders(rows.length);
  return rows.map((row, i) => ({ ...row, order: keys[i]! }));
}

/**
 * Row arrays `reconcileOrders` has PROVED need no repair — it walked them and re-keyed nothing.
 *
 * ⚠⚠ **Why: an ordinary edit paid for the whole repair walk.** `sheetStore.commit` runs this on
 * every commit, and a cell edit moves nothing — yet each one re-tested every key and compared every
 * sibling pair. Keys were long on an imported programme (`initialOrders` reached ~2,000 characters
 * at 10,000 rows until 2026-10-06, and a SHARED file written then keeps them), so that was ~45 ms
 * of every keystroke there (measured 2026-10-03).
 *
 * ⚠ **The skip is exact, not a heuristic.** Whether the walk re-keys anything depends on nothing
 * but the sequence of `(parentId, order)` down the array — the groups are built from `parentId`
 * and the test is on `order`; an id only names a row a repair rewrites. So when the array before
 * the edit was proved settled and the array after carries the SAME sequence — row for row, the
 * same object or the same two fields — the walk would re-key nothing and return `rows` unchanged;
 * the skip returns that without walking. Anything that adds, removes, moves, re-parents or re-keys
 * a row breaks the sequence and gets the full walk.
 *
 * ⚠ A `WeakSet`, so a settled array is forgotten with the sheet that held it. It relies on what
 * the store already relies on: a committed row array and its rows are never mutated in place.
 */
const SETTLED = new WeakSet<readonly Row[]>();

/** Do two row arrays carry the same `(parentId, order)` sequence? One pass, no allocation. */
function sameOrdering(a: readonly Row[], b: readonly Row[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i]!;
    const y = b[i]!;
    if (x === y) continue;
    if (x.parentId !== y.parentId || x.order !== y.order) return false;
  }
  return true;
}

/**
 * Restore the invariant after a local structural edit, changing as few keys as
 * possible.
 *
 * Walks each parent group in ARRAY order and keeps every key that still sorts after
 * the one before it; a key that does not — because the row moved, was re-parented,
 * arrived without a considered one, or duplicates its neighbour — is regenerated
 * between the last key kept and the next one that will be.
 *
 * ⚠ **"As few as possible" is a greedy pass, not a longest-increasing-subsequence
 * one.** A row moved one place re-keys one row, which is every real edit. The case
 * greedy handles badly — the FIRST sibling given a key above all the others — re-keys
 * the rest of the group instead of that one row. That is a correctness-preserving
 * inefficiency (more ops on the wire, same resulting order), and it is worth knowing
 * the cheaper algorithm exists before anyone measures a busy sheet and is surprised.
 *
 * ⚠ **It never reorders the array.** Repair moves keys to match rows, never rows to
 * match keys — see the header on which side is the authority.
 */
export function reconcileOrders(
  rows: Row[],
  /**
   * The rows this array was made FROM, when the caller has them — `sheetStore.commit` passes the
   * sheet before the edit. Optional, and an optimisation only: see `SETTLED`.
   */
  previous?: readonly Row[],
): Row[] {
  // ⚠ See `SETTLED`: an edit that moved nothing cannot need a key repaired.
  if (previous !== undefined && SETTLED.has(previous) && sameOrdering(rows, previous)) {
    SETTLED.add(rows);
    return rows;
  }
  const rekeyed = new Map<RowId, string>();

  // ⚠ Every parent group from ONE pass. This runs on EVERY commit (`sheetStore.commit`), and a
  // `childrenOf` per parent was a full scan per summary row — ~10⁷ comparisons a keystroke on a
  // 10,000-row programme. The groups, their order and their members are the same.
  for (const group of childrenIndex(rows).values()) {
    let prev: string | null = null;
    let i = 0;
    while (i < group.length) {
      const row = group[i]!;
      if (isOrderKey(row.order) && (prev === null || row.order > prev)) {
        prev = row.order;
        i += 1;
        continue;
      }
      // The upper bound is the next key that will SURVIVE this pass — the first one
      // further down the group that already sorts above everything kept so far.
      // ⚠ Bounding by the immediate next sibling instead would throw whenever that
      // sibling is itself about to be re-keyed, which is the ordinary case when a
      // block of rows moves together.
      let j = i + 1;
      let bound: string | null = null;
      for (; j < group.length; j += 1) {
        const candidate = group[j]!.order;
        if (isOrderKey(candidate) && (prev === null || candidate > prev)) {
          bound = candidate;
          break;
        }
      }
      // ⚠⚠ **Every row from `i` up to that survivor is re-keyed, and they are keyed AS ONE RUN**
      // (2026-10-06). Each of them fails the test above against `prev` — that is why the search
      // passed it — and each fresh key sorts above `prev`, so none of them would survive later in
      // the walk either; the bound for all of them is the same `bound`. Chaining
      // `orderBetween(prev, bound)` from one to the next re-split the shrinking gap below `bound`
      // and spent a character every ~5 rows, so a 10,000-row paste or import landing in the
      // middle of a sheet reached ~2,000-character keys. `ordersBetween` bisects the gap instead:
      // log₂₆ of the run's length. A run of ONE mints exactly the key it always did.
      const keys = ordersBetween(prev, bound, j - i);
      for (let t = 0; t < keys.length; t += 1) rekeyed.set(group[i + t]!.id, keys[t]!);
      prev = keys[keys.length - 1]!;
      i = j;
    }
  }

  if (rekeyed.size === 0) {
    SETTLED.add(rows);
    return rows;
  }
  // ⚠ A new array only when something changed: the store compares sheets by
  // identity to decide whether a commit happened at all, and a fresh array on every
  // keystroke would put an empty entry on the undo stack.
  return rows.map((r) => {
    const order = rekeyed.get(r.id);
    return order === undefined ? r : { ...r, order };
  });
}

/** The highest array index held by `rowId` or anything beneath it. */
function subtreeLastIndex(rows: Row[], rowId: RowId): number {
  const ids = new Set<RowId>([rowId, ...descendantsOf(rows, rowId).map((r) => r.id)]);
  let last = -1;
  rows.forEach((r, i) => {
    if (ids.has(r.id)) last = i;
  });
  return last;
}

/**
 * Where in `rows` a row with this parent and key belongs — the remote-apply half.
 *
 * The first sibling it sorts before decides it: the newcomer goes immediately above
 * that sibling. With nothing above it, it lands after the last sibling's whole
 * subtree, and with no siblings at all, directly beneath its parent.
 *
 * ⚠ **The subtree bound is computed by MAXIMUM index, not by assuming the subtree is
 * contiguous.** It usually is, and `outdent` already makes it not: a row outdented
 * out of a phase keeps its array slot while its former siblings stay below it. That
 * is harmless to the renderer, which walks the tree — but an insertion routine that
 * assumed contiguity would drop a colleague's row inside the wrong phase.
 */
export function insertionIndexFor(
  rows: Row[],
  row: Pick<Row, "id" | "order" | "parentId">,
): number {
  const siblings = childrenOf(rows, row.parentId).filter((s) => s.id !== row.id);
  const above = siblings.filter((s) => compareOrder(s, row) < 0);

  if (above.length < siblings.length) {
    // Something sorts after it. Go immediately above the first such sibling — first
    // in ARRAY order, because that is where the group's later rows begin.
    const firstBelow = siblings.find((s) => compareOrder(s, row) > 0)!;
    return rows.findIndex((r) => r.id === firstBelow.id);
  }
  if (above.length > 0) {
    // ⚠ Past EVERY sibling above it and everything beneath them — not merely past
    // the highest-keyed one. Those are the same index only while each subtree is
    // contiguous, and `outdent` already breaks that: a row outdented out of a phase
    // keeps its array slot while its former siblings stay below it, so the phase's
    // remaining children sit past a later sibling's rows. Taking the maximum is what
    // keeps a colleague's new phase from landing in the middle of an older one.
    return Math.max(...above.map((s) => subtreeLastIndex(rows, s.id))) + 1;
  }
  if (row.parentId === null) return rows.length;
  const parentAt = rows.findIndex((r) => r.id === row.parentId);
  // ⚠ A parent this client does not hold is ordinary, not an error: invariant 6
  // means a filtered reader legitimately sees twelve rows of four hundred. The row
  // still has to land somewhere, and the end is the honest place for it.
  return parentAt < 0 ? rows.length : parentAt + 1;
}

/**
 * Does every parent group's keys increase in array order? The invariant, as a
 * predicate, for tests and for anything that wants to assert rather than assume.
 *
 * ⚠ **Strictly increasing KEYS, not merely a settled `compareOrder`.** Two siblings
 * sharing a key do have a deterministic order — that is what the id tie-break is
 * for — and they are still a defect here, because nothing can be inserted *between*
 * them: `orderAfter` looks for the next key strictly above the anchor's, finds the
 * duplicate's, skips it, and hands back a key that lands past both. So a duplicate
 * does not corrupt the order; it quietly moves the next row somebody inserts.
 *
 * ⚠ The tie-break earns its keep on the REMOTE path, where two clients inserting at
 * the same point really do mint the same key and both rows have to be placed before
 * anything can repair them. `reconcileOrders` is what clears duplicates, and it runs
 * on local edits.
 */
export function ordersWellFormed(rows: Row[]): boolean {
  for (const group of childrenIndex(rows).values()) {
    for (let i = 0; i < group.length; i += 1) {
      if (!isOrderKey(group[i]!.order)) return false;
      if (i > 0 && group[i - 1]!.order >= group[i]!.order) return false;
    }
  }
  return true;
}

/**
 * The key length past which a sheet with NO room has a sibling group's keys rewritten on open.
 *
 * ⚠ **Far above anything a current build mints in bulk** — a balanced run is ~log₂₆(n) + 2 and a
 * stepped append ~2·log₂₆(n), both under 10 characters at a million rows (`order.ts`). What
 * crosses it is a file from a build before 2026-10-06, whose chained keys passed 32 characters
 * by ~160 rows, or ~150 inserts at one INTERIOR point, which no scheme can plan for.
 */
export const ORDER_KEY_COMPACT_LENGTH = 32;

/**
 * Re-key every sibling group holding a key longer than `bound`, keeping its order — the one
 * place an existing key is rewritten for LENGTH rather than to repair the invariant.
 *
 * ⚠⚠ **The caller decides whether this may run, and the rule is: never in a room.** A rewritten
 * key is a structural change; in a room every one is a row op (`sync/diff.ts`), so compacting a
 * 10,000-row programme would send 10,000 of them, and a client that compacted while another did
 * not would place its later inserts against keys nobody else holds. The wire has no single
 * "rebalance" op to make it one explicit step, so a shared sheet keeps its keys — still
 * correct, only longer. `io/amsq.ts`'s `deserialize` calls this for a sheet whose `roomId` is
 * empty, where the file is all there is and nobody else holds a key to disagree with.
 *
 * ⚠ **Deterministic**: the new keys are `initialOrders(group.length)`, a function of the group's
 * size alone, so the same file compacts to the same keys on every client and every open.
 *
 * ⚠ **Only a WELL-FORMED group is rewritten** — valid keys strictly increasing in array order —
 * because there, and only there, array order and key order are one statement and rewriting the
 * keys cannot change which of them is believed. A malformed group is `reconcileOrders`'s to
 * repair on the next commit, by its own rules; this does not pre-empt them.
 *
 * ⚠ **Only groups that cross the bound churn.** A group of short keys keeps every key, even in
 * a sheet where another group was compacted. Returns `rows` itself when nothing changed.
 */
export function compactOrders(rows: Row[], bound: number = ORDER_KEY_COMPACT_LENGTH): Row[] {
  const rekeyed = new Map<RowId, string>();
  for (const group of childrenIndex(rows).values()) {
    let long = false;
    let wellFormed = true;
    for (let i = 0; i < group.length; i += 1) {
      const key = group[i]!.order;
      if (!isOrderKey(key) || (i > 0 && group[i - 1]!.order >= key)) {
        wellFormed = false;
        break;
      }
      if (key.length > bound) long = true;
    }
    if (!long || !wellFormed) continue;
    const keys = initialOrders(group.length);
    for (let i = 0; i < group.length; i += 1) rekeyed.set(group[i]!.id, keys[i]!);
  }
  if (rekeyed.size === 0) return rows;
  return rows.map((r) => {
    const order = rekeyed.get(r.id);
    return order === undefined || order === r.order ? r : { ...r, order };
  });
}
