/**
 * Store ↔ room — `spec.md` §13.3, ROADMAP 4.3. The last wire in the client half.
 *
 * ⚠ **The dependency points this way on purpose.** `plan.md` §5 has `sync` depending
 * on `model` and `engine`; the store must not import the transport. A store that
 * knew about sockets could not be tested without one, and Sequence's whole offline case
 * (A16) is the store working with no room at all. So this module reaches *into* the
 * store, and the store knows nothing about it.
 *
 * ⚠ **The echo guard is the load-bearing part, and it only works if the applier and
 * the subscription share it.** Applying a remote op changes the store, the
 * subscription fires, the diff sees the change, and the client sends the op straight
 * back — an endless round trip between two clients each politely returning the
 * other's edit. That is why this is one factory holding one flag rather than two
 * exported functions: the first draft of this file had them separate, and the guard
 * was dead code.
 *
 * ⚠ It is a flag rather than a value comparison because the correct behaviour is
 * "do not look", not "look and find nothing" — an incoming op that happens to match
 * what this client already had is still not this client's edit to re-send.
 */

import type { CellValue, ColumnId, RowId, Sheet } from "../model";
import type { CellOp, RowOp, SheetOp, WireValue } from "../model/wire";
import { diffSheet } from "./diff";
import type { SheetTransport } from "./transport";

/** The slice of the sheet store this bridge needs. Kept small so a fake is honest. */
export interface StoreLike {
  getState: () => {
    sheet: Sheet;
    applyRemoteCells: (writes: { rowId: RowId; columnId: ColumnId; value: CellValue }[]) => void;
    applyRemoteRow: (row: { rowId: RowId; parentId: RowId | null; order: string }) => void;
    applyRemoteRows: (rows: { rowId: RowId; parentId: RowId | null; order: string }[]) => void;
    applyRemoteRowDelete: (rowId: RowId) => void;
  };
  subscribe: (listener: (state: { sheet: Sheet }, prev: { sheet: Sheet }) => void) => () => void;
}

export interface SheetBridge {
  /**
   * The `apply` a `SheetTransport` is constructed with.
   *
   * ⚠ Needed at CONSTRUCTION time, before `attach` can run — a transport takes
   * `apply` in its options, and the first `welcome` must have somewhere to land.
   */
  apply: (op: SheetOp) => void;
  /** Start emitting local edits to this transport. Returns a teardown. */
  attach: (transport: SheetTransport) => () => void;
  /**
   * Is a REMOTE op being applied to the store right now?
   *
   * ⚠ **§13.4's history needs this and the wire does not.** The bridge suppresses
   * its own echo with an internal flag; a history recorder watching the same store
   * has a harder problem — a colleague's edit is a real change that must be
   * recorded, but attributing it to whoever is at this keyboard would be a lie, and
   * a history that misattributes is worse than one that is missing entries.
   * ⚠ Until the server owns the shared record (D16), the local log records LOCAL
   * changes only, and this is how it knows the difference.
   */
  isApplyingRemote: () => boolean;
  /**
   * Is the store still holding the programme this bridge speaks for?
   *
   * ⚠ Exposed so the COMMENT bridge can ask the same question rather than deriving a
   * second answer. Comments are room-scoped and carry no sheet id, so that bridge has
   * no way to work it out for itself — and two opinions about which programme is open
   * is exactly the kind of drift this one exists to stop.
   */
  holdsOurSheet: () => boolean;
  /**
   * Apply the reader's slice of a sheet as it stands, from `welcome`.
   *
   * ⚠ **A snapshot is just ops**, which is why this is a replay rather than a second
   * import path: the server sends the live `row` and `cell` ops it holds, already
   * narrowed to this reader, so hydration goes through the same placement, the same
   * echo guard and the same drop rules as anything else arriving from the room. A
   * separate "load a sheet" path would be a second set of rules to keep in step.
   *
   * ⚠ **It MERGES; it does not replace.** A permission-filtered reader is sent
   * twelve rows of four hundred (invariant 6), and a hydration that replaced the
   * local sheet would delete the other 388 — the exact data loss `plan.md` A16 was
   * written to make structurally impossible.
   */
  hydrate: (state: { rows: unknown[]; cells: unknown[] }) => void;
}

/**
 * Bind a store to the room.
 *
 * ⚠ **Every commit is diffed, not just `setCell`.** Undo restores a whole previous
 * sheet, so a client that emitted only from the edit methods would revert locally and
 * leave the room holding the value — silent divergence, the one thing §13.3 exists to
 * rule out. Diffing where every mutation lands makes undo an ordinary edit as far as
 * the room is concerned, which is what it is.
 */
export function createSheetBridge(store: StoreLike, sheetId: string): SheetBridge {
  let applying = false;

  /**
   * Is the store still holding the programme this bridge speaks for?
   *
   * ⚠⚠ **Without this, opening a file while connected DESTROYS the shared programme.**
   * `sheetStore.open()` replaces `sheet` wholesale and knows nothing about
   * collaboration, so the subscription below saw one enormous commit: `diffRows`
   * emits a tombstone for every row in `prev` that is absent from `next`, so the room
   * received "delete all four hundred rows" followed by the opened file's contents.
   * That is `plan.md` A16's worst case — "the worst data loss this product could
   * produce, and reachable by an ordinary user doing an ordinary thing" — arriving by
   * a route A16 did not guard, because A16 is about what a FILE may claim and this is
   * about what a WINDOW may still be speaking for.
   *
   * ⚠⚠ **And it runs the other way too.** `apply` already refused an op for another
   * sheet, but nothing refused an op for THIS sheet arriving at a store that had
   * moved on — so a colleague's rows were written into whatever file the user had
   * just opened, and saved there. The inbound check existed and the outbound one did
   * not; that asymmetry was the bug.
   *
   * ⚠ It compares the SHEET ID, not object identity: an ordinary edit, an undo and a
   * recompute all produce a new `sheet` object for the same programme and must keep
   * syncing.
   */
  const holdsOurSheet = () => String(store.getState().sheet.id) === sheetId;

  return {
    isApplyingRemote: () => applying,
    holdsOurSheet,

    apply: (op) => {
      // A frame for another sheet is not this bridge's business. ⚠ Checked before
      // the guard is raised: setting `applying` for an op we then ignore would
      // swallow whatever local edit the store was in the middle of.
      if (op.sheetId !== sheetId) return;
      // ⚠⚠ …and neither is a frame for THIS sheet once the store has moved on. See
      // `holdsOurSheet`: without it a colleague's rows land in the file the user has
      // just opened, and get saved into it.
      if (!holdsOurSheet()) return;
      applying = true;
      try {
        const state = store.getState();
        switch (op.kind) {
          case "cell":
            state.applyRemoteCells([
              { rowId: op.rowId as RowId, columnId: op.columnId as ColumnId, value: op.value as CellValue },
            ]);
            break;
          case "row":
            // ⚠ Row ops used to be dropped here, because Sequence's `Row` had no order
            // key and a row could not be placed. D14 gave it one; the placement
            // itself is the store's (`applyRemoteRow`), which is where the array is.
            state.applyRemoteRow({
              rowId: op.rowId as RowId,
              parentId: (op.parentId ?? null) as RowId | null,
              order: op.order,
            });
            break;
          case "rowDelete":
            state.applyRemoteRowDelete(op.rowId as RowId);
            break;
        }
      } finally {
        // ⚠ `finally`: a throw inside the store would otherwise leave the guard
        // stuck on, and this client would stop emitting edits for the rest of the
        // session — silently, and only for the person it happened to.
        applying = false;
      }
    },

    hydrate: ({ rows, cells }) => {
      // ⚠ A joiner's slice is for the programme this bridge was bound to. If the
      // store has moved on, merging it would inject a colleague's rows into whatever
      // the user is now looking at — `apply`'s case, arriving in bulk.
      if (!holdsOurSheet()) return;
      applying = true;
      try {
        const state = store.getState();
        // ⚠ **Rows first**, for the reason the diff emits them first: a cell naming
        // a row this client does not hold is DROPPED, so cells-first would hydrate
        // a colleague's programme as a set of empty rows.
        state.applyRemoteRows(
          (rows as RowOp[])
            .filter((op) => op?.kind === "row")
            .map((op) => ({
              rowId: op.rowId as RowId,
              parentId: (op.parentId ?? null) as RowId | null,
              order: op.order,
            })),
        );
        state.applyRemoteCells(
          (cells as CellOp[])
            .filter((op) => op?.kind === "cell")
            .map((op) => ({
              rowId: op.rowId as RowId,
              columnId: op.columnId as ColumnId,
              value: op.value as CellValue,
            })),
        );
      } finally {
        // ⚠ `finally` for the same reason `apply` has one: a throw here would leave
        // this client silently unable to emit for the rest of the session.
        applying = false;
      }
    },

    attach: (transport: SheetTransport) =>
      store.subscribe((state, prev) => {
        if (applying) return;
        if (state.sheet === prev.sheet) return;
        // ⚠⚠ **The one that stops a file open from deleting the shared programme.**
        // See `holdsOurSheet`. Checked before the diff, not after: the diff itself is
        // the destructive object, and computing it over two unrelated programmes is
        // the whole of the bug.
        if (!holdsOurSheet()) return;
        // ⚠ `diffCells` is A5's gate on this path — it skips derived columns using
        // the same `isDerivedColumn` the grid uses. `validateCellOp` is the second
        // gate and the room is the third; this one exists so a recalculation does
        // not produce a diff the size of the schedule on every keystroke.
        const diff = diffSheet(prev.sheet, state.sheet);

        // ⚠ **ROWS FIRST, and this ordering is the whole of it.** A cell op naming a
        // row the receiver has never heard of is dropped rather than materialised
        // (`applyRemoteCells` says why), so a new task whose cells went first would
        // arrive on every other screen blank. The diff states the order; this is the
        // only place that can honour it.
        for (const r of diff.rows) {
          // ⚠ Stamped by the CLIENT, not here: `localRow` owns the Lamport clock,
          // and a second place minting stamps would be a second clock.
          transport.client.localRow({ kind: "row", sheetId, rowId: r.rowId, parentId: r.parentId, order: r.order });
        }
        for (const c of diff.cells) {
          transport.client.localCell(sheetId, c.rowId, c.columnId, c.value as WireValue);
        }
        // ⚠ Deletes last. Nothing depends on them having happened, and sending them
        // first would tombstone a row this same commit may have re-created — a paste
        // over a deleted block is exactly that shape.
        for (const rowId of diff.deletes) transport.client.localRowDelete(sheetId, rowId);
      }),
  };
}
