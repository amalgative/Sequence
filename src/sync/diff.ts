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
import type { ResourceCalendar } from "../model/resourceCalendar";
import type { Recurrence } from "../model/recurrence";
import { MOODBOARD_SYNC_RESOURCE_ID, type MoodboardLayout } from "../model/moodboard";
import { SUMMARY_SYNC_RESOURCE_ID, type SheetSummarySyncPayload } from "../model/sheetSummary";
import { PRESENTATION_SYNC_RESOURCE_ID } from "./presentationSync";
import { canonical, toWireColumn, type WireColumn } from "../model/columnSync";

/** One authored cell that changed between two committed states. */
export interface CellChange {
  rowId: string;
  columnId: string;
  value: CellValue;
  /**
   * What the cell held before this commit. ⚠ Read by §15.4 alone: an offline edit made before this
   * session ever saw the room has no stamp to compare against, and the value it replaced is how a
   * reconnect tells "a colleague changed this meanwhile" from "this is the value you overwrote".
   */
  previous?: CellValue;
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
      out.push({ rowId: row.id, columnId, value: b ?? null, previous: a ?? null });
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

/**
 * Every person whose own calendar changed between two committed states — one `resourceCalendar` op
 * each (§4.1, wire 1.1.0). `null` is a calendar that was removed.
 *
 * ⚠ Compared by CONTENT, not by object identity: every commit rebuilds the sheet, and an op per
 * person per keystroke would put the whole team's leave on the wire each time somebody typed a cell.
 * ⚠ Sorted by resource id, so two clients making one change say it in one order.
 */
export function diffResourceCalendars(
  prev: Pick<Sheet, "resourceCalendars">,
  next: Pick<Sheet, "resourceCalendars">,
): { resourceId: string; value: ResourceCalendar | null }[] {
  const a = prev.resourceCalendars ?? {};
  const b = next.resourceCalendars ?? {};
  if (a === b) return [];
  const out: { resourceId: string; value: ResourceCalendar | null }[] = [];
  for (const id of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (id === MOODBOARD_SYNC_RESOURCE_ID || id === PRESENTATION_SYNC_RESOURCE_ID || id === SUMMARY_SYNC_RESOURCE_ID) continue;
    const before = a[id];
    const after = b[id];
    if (JSON.stringify(before ?? null) === JSON.stringify(after ?? null)) continue;
    out.push({ resourceId: id, value: after ?? null });
  }
  return out;
}

/**
 * Whether the sheet's Mood Board canvas layout changed between two committed states.
 * Synced over wire 1.4.0 via `resourceCalendar` with reserved `MOODBOARD_SYNC_RESOURCE_ID`.
 */
export function diffMoodboard(
  prev: Pick<Sheet, "moodboard">,
  next: Pick<Sheet, "moodboard">,
): { changed: boolean; value: MoodboardLayout | null } {
  const before = prev.moodboard ?? null;
  const after = next.moodboard ?? null;
  if (before === after) return { changed: false, value: after };
  if (JSON.stringify(before) === JSON.stringify(after)) return { changed: false, value: after };
  return { changed: true, value: after };
}

/**
 * Whether the sheet's `summaryFields` or `summaryScenarios` changed between two committed states.
 * Synced over wire 1.4.0 via `resourceCalendar` with reserved `SUMMARY_SYNC_RESOURCE_ID`.
 */
export function diffSummarySync(
  prev: Pick<Sheet, "summaryFields" | "summaryScenarios">,
  next: Pick<Sheet, "summaryFields" | "summaryScenarios">,
): { changed: boolean; value: SheetSummarySyncPayload | null } {
  const beforeFields = prev.summaryFields ?? [];
  const afterFields = next.summaryFields ?? [];
  const beforeScenarios = prev.summaryScenarios ?? [];
  const afterScenarios = next.summaryScenarios ?? [];
  if (beforeFields === afterFields && beforeScenarios === afterScenarios) {
    return { changed: false, value: null };
  }
  const beforePayload: SheetSummarySyncPayload | null =
    beforeFields.length === 0 && beforeScenarios.length === 0
      ? null
      : {
          ...(beforeFields.length > 0 ? { summaryFields: beforeFields } : {}),
          ...(beforeScenarios.length > 0 ? { summaryScenarios: beforeScenarios } : {}),
        };
  const afterPayload: SheetSummarySyncPayload | null =
    afterFields.length === 0 && afterScenarios.length === 0
      ? null
      : {
          ...(afterFields.length > 0 ? { summaryFields: afterFields } : {}),
          ...(afterScenarios.length > 0 ? { summaryScenarios: afterScenarios } : {}),
        };
  if (JSON.stringify(beforePayload) === JSON.stringify(afterPayload)) {
    return { changed: false, value: afterPayload };
  }
  return { changed: true, value: afterPayload };
}

/**
 * Every recurring task whose pattern changed between two committed states — one `recurrence` op
 * each (wire 1.2.0). `null` is a task that stopped repeating or was deleted. Compared by content and
 * sorted by row id, for `diffResourceCalendars`' reasons.
 */
export function diffRecurrences(
  prev: Pick<Sheet, "recurrences">,
  next: Pick<Sheet, "recurrences">,
): { rowId: string; value: Recurrence | null }[] {
  const a = prev.recurrences ?? {};
  const b = next.recurrences ?? {};
  if (a === b) return [];
  const out: { rowId: string; value: Recurrence | null }[] = [];
  for (const id of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (JSON.stringify(a[id] ?? null) === JSON.stringify(b[id] ?? null)) continue;
    out.push({ rowId: id, value: b[id] ?? null });
  }
  return out;
}

/** One column the room must hear about — `null` is a delete (wire 1.3.0, `model/columnSync.ts`). */
export interface ColumnChange {
  columnId: string;
  value: WireColumn | null;
  /** The column before it in `next`, `null` for first. Absent on a delete. */
  after?: string | null;
}

/**
 * Every column whose shared definition or relative place changed between two committed states — one
 * `column` op each (wire 1.3.0).
 *
 * ⚠ **Compared by the WIRE definition, by content** (`toWireColumn` + `canonical`): a width drag and a
 * hide are each person's own (`columnSync.ts`), so neither produces an op, and a commit that merely
 * rebuilt the column objects produces none either.
 *
 * ⚠⚠ **"Moved" means its order RELATIVE TO THE OTHERS changed, not its index.** Inserting a column
 * shifts every index after it, and an op per shifted column would re-assert positions nobody moved —
 * under last-writer-wins that is a write, and it would beat a colleague's concurrent move of one of
 * them. So the columns kept in place are the longest run that kept its order, and only the rest are
 * sent. Every op still carries its column's place (`after`), because the value is written whole.
 *
 * ⚠ **System columns are never created or deleted here** — `validateColumnOp` refuses both on every
 * receiver, and `reconcileSystemColumns` mints them with a fresh id per client, so sending one would
 * be asking every colleague to grow a second Start column. A move or rename of one is sent.
 *
 * ⚠ ORDER OF EMISSION: additions and changes in `next`'s column order — so each `after` names a column
 * the receiver already has, or one placed by an earlier op of the same batch — then deletes.
 */
export function diffColumns(prev: Pick<Sheet, "columns">, next: Pick<Sheet, "columns">): ColumnChange[] {
  if (prev.columns === next.columns) return [];
  const before = new Map<string, { column: Column; index: number }>(prev.columns.map((c, index) => [c.id, { column: c, index }]));
  const after = new Set<string>(next.columns.map((c) => c.id));
  const kept = keptInOrder(next.columns.flatMap((c) => (before.has(c.id) ? [{ id: c.id, index: before.get(c.id)!.index }] : [])));
  const out: ColumnChange[] = [];
  next.columns.forEach((column, i) => {
    const old = before.get(column.id);
    if (!old && column.system) return;
    const value = toWireColumn(column);
    const moved = !!old && !kept.has(column.id);
    if (old && !moved && canonical(toWireColumn(old.column)) === canonical(value)) return;
    out.push({ columnId: column.id, value, after: i === 0 ? null : next.columns[i - 1]!.id });
  });
  for (const column of prev.columns) {
    if (after.has(column.id) || column.system) continue;
    out.push({ columnId: column.id, value: null });
  }
  return out;
}

/**
 * The ids of the longest subsequence of `seq` whose old indexes still ascend — the columns that kept
 * their relative order. Patience sorting, O(n log n); ties cannot occur (indexes are distinct).
 */
function keptInOrder(seq: readonly { id: string; index: number }[]): Set<string> {
  const tails: number[] = []; // position in `seq` of the last element of the best run of each length
  const prevOf: number[] = new Array<number>(seq.length).fill(-1);
  for (let i = 0; i < seq.length; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (seq[tails[mid]!]!.index < seq[i]!.index) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prevOf[i] = tails[lo - 1]!;
    tails[lo] = i;
  }
  const out = new Set<string>();
  for (let k = tails.length > 0 ? tails[tails.length - 1]! : -1; k >= 0; k = prevOf[k]!) out.add(seq[k]!.id);
  return out;
}
