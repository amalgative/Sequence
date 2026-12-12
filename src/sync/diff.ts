/**
 * Turning a committed sheet into ops — `plan.md` A5, `spec.md` §13.3. ROADMAP 4.3.
 *
 * The store's undo is **snapshot-based** (`store/sheetStore.ts` says so, and says
 * the fix if it ever hurts is a command log). Sync is **op-based**. Something has to
 * bridge the two, and diffing the snapshots is that something.
 *
 * ⚠ **Diffing is what makes UNDO sync correctly, which is the whole reason it is
 * done this way.** Undo restores a previous whole sheet; if only `setCell` emitted
 * ops, undoing would revert this client and leave the room holding the value — a
 * silent divergence, and §13.3's first requirement is that loss is never silent.
 * Diffing every commit means undo is just another edit as far as the room is
 * concerned, which is exactly what it is.
 *
 * ## Structure as well as cells — the last clause of §13.3
 *
 * ⚠ **This module used to emit cells only, and the reason it stopped is D14.**
 * `RowOp` carries `order: string` — "sort key among siblings. Opaque; the server
 * never interprets it" — and Sequence's `Row` had no such field: sibling order was the
 * row's index in `sheet.rows`. An index is not a sort key, so synthesising one here
 * would have looked right and been wrong the first time two people inserted a row in
 * the same place. The model grew a real one (`model/order.ts`), so this can now say
 * where a row is without inventing it.
 *
 * ⚠ **ORDER OF EMISSION IS PART OF THE MEANING**, and it is the caller's to get
 * right — `bridge.ts` is the only caller that EMITS, and does. ⚠ It is not the
 * only caller: `state/historyStore.ts` diffs the same way for §13.4's log, where
 * ordering does not bite because nothing is sent. **Corrected 2026-08-22 — the
 * comment said "the one caller" and there have been two for some time.** A new row's cells are ordinary
 * cell ops, and a cell op naming a row the receiver has never heard of is DROPPED
 * (`applyRemoteCells` says why: a filtered reader legitimately holds twelve rows of
 * four hundred). So the row op has to arrive first, or a colleague's new task shows
 * up blank.
 */

import { isDerivedColumn } from "../model/column";
import type { CellValue, Column, Row, Sheet } from "../model";

/** One authored cell that changed between two committed states. */
export interface CellChange {
  rowId: string;
  columnId: string;
  value: CellValue;
}

/** A row that appeared, moved parent, or was re-keyed. One `RowOp` on the wire. */
export interface RowChange {
  rowId: string;
  parentId: string | null;
  order: string;
}

/** Everything one commit has to say to the room, in the order it must be said. */
export interface SheetDiff {
  /** Creations, re-parents and re-keys. Emit BEFORE cells — see the header. */
  rows: RowChange[];
  cells: CellChange[];
  /** Row ids that are gone. Emit last: a delete is not a precondition for anything. */
  deletes: string[];
}

/**
 * Every authored cell that differs between `prev` and `next`.
 *
 * ⚠ **Derived columns are skipped here as well as refused on the wire.** A5 is
 * enforced in `validateCellOp` and again server-side, so this is the third gate —
 * and it is the cheap one: without it every recalculation would produce a diff the
 * size of the schedule, and the wire would refuse all of it, on every keystroke.
 *
 * ⚠ **A row that vanished produces nothing here.** Deleting a row is a `rowDelete`
 * (`diffRows`) — emitting a null for each of its cells instead would tell the room
 * somebody *cleared* thirty cells, which is a different event with a different
 * history (§13.4).
 */
export function diffCells(prev: Sheet, next: Sheet, columns: Column[] = next.columns): CellChange[] {
  // ⚠ `Set<string>`, not `Set<ColumnId>`: the keys come from `Object.keys(cells)`,
  // which is plain string, and widening here is honest — a cell key that is not a
  // known column id is exactly what this set is being asked about.
  const authored = new Set<string>(columns.filter((c) => !isDerivedColumn(c)).map((c) => c.id));
  const before = new Map<string, Row>(prev.rows.map((r) => [r.id, r]));
  const out: CellChange[] = [];

  for (const row of next.rows) {
    const old = before.get(row.id);
    // ⚠ **A NEW row's cells are emitted too**, which they were not while structural
    // ops were missing: back then a cell op for a row the room had never heard of
    // was dropped on arrival, so sending them was worse than useless. Now the row op
    // goes first and they land. `bridge.ts` owns that ordering.
    const keys = new Set([...Object.keys(old?.cells ?? {}), ...Object.keys(row.cells)]);
    for (const columnId of keys) {
      if (!authored.has(columnId)) continue;
      const a = old?.cells[columnId];
      const b = row.cells[columnId];
      if (same(a, b)) continue;
      // ⚠ An absent cell and an explicit null are the same value to a person, and
      // must be the same op — otherwise clearing a cell and deleting its key would
      // race as two different writes.
      out.push({ rowId: row.id, columnId, value: b ?? null });
    }
  }
  return out;
}

/**
 * Every structural change between two committed states — `plan.md` D14.
 *
 * A row appearing, changing parent, or changing key are all one `RowOp`, because on
 * the wire they are one statement: *this row is here*. A row that disappeared is a
 * `rowDelete`, the tombstone unit of §2.1.
 *
 * ⚠ **Rows come back in `next.rows` order, so a new parent precedes its new
 * children** in every sheet this product builds — `addRow` inserts a child after its
 * parent, and paste appends a block in reading order. It is not a guarantee the
 * array can make in general, and it does not need to be: a row whose parent has not
 * arrived yet still carries the right `parentId`, so it renders in the right place
 * the moment the parent lands. Only its position in the receiver's ARRAY is
 * momentarily unlovely, and nothing reads that but the next insertion.
 *
 * ⚠ **A row that only changed CELLS produces nothing here.** Emitting a row op per
 * commit would re-assert a position nobody moved, and under LWW that is a write:
 * it would beat a concurrent move by a colleague whose op happened to be older.
 */
export function diffRows(prev: Sheet, next: Sheet): { rows: RowChange[]; deletes: string[] } {
  const before = new Map<string, Row>(prev.rows.map((r) => [r.id, r]));
  const after = new Set(next.rows.map((r) => r.id));

  const rows: RowChange[] = [];
  for (const row of next.rows) {
    const old = before.get(row.id);
    if (old && old.parentId === row.parentId && old.order === row.order) continue;
    rows.push({ rowId: row.id, parentId: row.parentId, order: row.order });
  }

  // ⚠ Every row of a deleted subtree gets its own tombstone, matching what
  // `deleteRows` does locally. The receiver deletes subtrees too, so these are
  // usually redundant — and a permission-filtered reader who can see a child but not
  // its parent (invariant 6) is the case where they are not.
  const deletes = prev.rows.filter((r) => !after.has(r.id)).map((r) => r.id);
  return { rows, deletes };
}

/** One commit, as everything it has to say to the room. */
export function diffSheet(prev: Sheet, next: Sheet, columns: Column[] = next.columns): SheetDiff {
  const { rows, deletes } = diffRows(prev, next);
  return { rows, cells: diffCells(prev, next, columns), deletes };
}

/**
 * Value equality for a cell.
 *
 * ⚠ `undefined` and `null` compare equal — see above. And a multi-select's array is
 * compared by CONTENT: two arrays with the same tags are the same value, and
 * treating them as different would emit an op on every recompute that rebuilt one.
 */
function same(a: CellValue | undefined, b: CellValue | undefined): boolean {
  if (a === undefined || a === null) return b === undefined || b === null;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  return a === b;
}
