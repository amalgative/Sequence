/**
 * Presence, client-side — `spec.md` §13.3. ROADMAP 4.3.
 *
 * Two directions, and they are not symmetrical:
 *
 * - **Outbound:** turn this person's selection into the anchor the wire carries.
 * - **Inbound:** hold what the server sent about everybody else, ready to draw.
 *
 * ⚠ **Nothing here filters anything, and it must not.** `plan.md` invariant 6 puts
 * every permission server-side, and `docs/hosting.md` §2.6 has the sharpest form of
 * it: a client-side filter is a UI convenience wearing a permission's clothes. What
 * arrives here has already been narrowed on both axes — the roster (a dynamic-view
 * recipient is sent nobody but themselves, §14.2's "…or each other") and the
 * position (rows and columns this reader may not see, with the `editing` mark
 * withheld alongside). This module renders what it was given.
 *
 * ⚠ **And it must not "tidy up" what it was given, either.** A remote anchor with
 * a row and no column is a legitimate state — someone with the whole row selected,
 * or someone whose column was withheld, and §13.3 requires those two to be
 * indistinguishable on purpose. Code here that treated a missing column as
 * incomplete data and dropped the marker would undo the narrowing's whole point:
 * the redaction is silent only if the client draws it as an ordinary state.
 */

import type { SheetPresence } from "../model/wire";

/**
 * One other person in the room, as the server reported them.
 *
 * ⚠ **A peer with no `sheet` stays in the roster.** §13.3: somebody reading a
 * dashboard is "listed as present with no position rather than omitted" — and that
 * is also what a fully narrowed position looks like, deliberately. A "who is here"
 * strip therefore renders the whole peer list; only the grid's markers filter by
 * sheet.
 */
export interface Peer {
  clientId: string;
  name: string;
  color: string;
  /** Where they are, or undefined if they are in the project but on no sheet. */
  sheet?: SheetPresence;
}

/**
 * The selection this client would publish.
 *
 * ⚠ **Both axes are nullable because §13.3 says the axis a person SELECTED is what
 * travels**, not the underlying active cell. A whole-row selection publishes a row
 * with no column, even though §3.1's `Shift+Space` leaves the active cell with
 * both — a marker on the row edge is the accurate picture of "this person has the
 * row", and it is what makes a withheld column indistinguishable from an ordinary
 * state on the reader's side.
 *
 * ⚠ **The store has no whole-row or whole-column selection yet** (`Selection` in
 * `store/sheetStore.ts` is a cell plus a range anchor), so today `localPresence`
 * only ever produces a full anchor or nothing. The wire and this function already
 * carry the other two cases; nothing needs changing here when the grid gains them.
 */
export interface SelectionLike {
  rowId: string | null;
  columnId: string | null;
}

/**
 * This client's presence for one sheet.
 *
 * ⚠ **`editing` is the store's edit flag, not "has focus".** §13.3 makes it
 * advisory and explicitly not a lock, so it exists to make an overwrite rarer —
 * which means it should be true while a cell editor is open and false the moment
 * it closes, rather than tracking attention.
 */
export function localPresence(
  sheetId: string,
  selection: SelectionLike,
  editing = false,
): SheetPresence {
  // ⚠ A column with no row is not published from a cell selection: the pair comes
  // from the grid together, so a row of `null` means nothing is selected and a
  // column alone would be an anchor to nowhere. A whole-COLUMN selection is the
  // one legitimate source of that shape, and the grid cannot express it yet.
  const rowId = selection.rowId ?? null;
  const columnId = rowId === null ? null : (selection.columnId ?? null);
  return { sheetId, rowId, columnId, editing: editing && columnId !== null };
}

/**
 * The peers whose anchor is a cell in this sheet — what the grid draws markers for.
 *
 * ⚠ **Filtered by SHEET, which is not a permission.** A room is a project and a
 * project has many sheets (§1.1), so without this every marker from every sheet
 * would land on whichever one is open. Compare `rowMarkers`: a peer with a row and
 * no column belongs there, not here, and dropping them entirely would erase both a
 * legitimate row selection and a narrowed column.
 */
export function cellMarkers(peers: readonly Peer[], sheetId: string): Peer[] {
  return peers.filter(
    (p) => p.sheet?.sheetId === sheetId && p.sheet.rowId !== null && p.sheet.columnId !== null,
  );
}

/** Peers to draw on a row edge — a whole-row selection, or a withheld column. */
export function rowMarkers(peers: readonly Peer[], sheetId: string): Peer[] {
  return peers.filter(
    (p) => p.sheet?.sheetId === sheetId && p.sheet.rowId !== null && p.sheet.columnId === null,
  );
}

/**
 * Who is in this cell, if anybody — for the cell renderer.
 *
 * Returns the LAST peer at that cell rather than a list: two people on one cell is
 * momentary, and a stack of badges inside a grid cell has nowhere to go.
 */
export function peerAt(
  peers: readonly Peer[],
  sheetId: string,
  rowId: string,
  columnId: string,
): Peer | null {
  let found: Peer | null = null;
  for (const p of peers) {
    if (p.sheet?.sheetId === sheetId && p.sheet.rowId === rowId && p.sheet.columnId === columnId) {
      found = p;
    }
  }
  return found;
}
