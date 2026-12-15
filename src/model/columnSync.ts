/**
 * A column on the wire, and a column from the wire — 0.6.5's live column sync (wire 1.3.0, the
 * `column` op in `wire.ts`).
 *
 * ## What travels and what does not
 *
 * ⚠⚠ **The column's DEFINITION travels; each person's way of looking at it does not.** Everything
 * `ColumnSchema` holds — name, type, description, `locked`, the header angle and alignment (§12.7: an
 * authored decision about the sheet that reaches the page too), the column formula, validation, the
 * system role and the type's options — goes out whole. Two fields stay with the person:
 *
 * - **`width`** — a drag, never on the undo stack (`setColumnWidth` says so). One person widening a
 *   column to read a long note must not narrow everybody else's grid mid-sentence.
 * - **`hidden`** — what a person (or the view they applied, §6.8) chose to look at. A colleague hiding
 *   a column must not make it vanish from someone who is typing in it.
 *
 * The frozen count was never on the column (`view.frozenColumnCount`), so it never travels either.
 *
 * ⚠ So a column ARRIVING keeps this client's `width` and `hidden` when it already holds the column, and
 * a NEW one arrives visible at the default width, whatever its author's screen shows.
 *
 * ## Where it goes
 *
 * ⚠ The op says the id of the column BEFORE it (`after`). An anchor this client does not hold leaves an
 * existing column where it is and puts a new one LAST — never first, where §2.1's name column is.
 * `null` is first, honestly meant. Absent is "no position": the room's way of saying the column before
 * it is one this reader may not be told about.
 *
 * ⚠⚠ **Known limit, said rather than hidden:** a column's whole value — its place included — is
 * last-writer-wins, so one column always converges. Two people reordering DIFFERENT columns of the same
 * neighbourhood in the same instant place each relative to the other's old layout, and the screens can
 * disagree about that neighbourhood's order until either moves a column again. Rows do not have this
 * because D14 gave them a stored order key; columns have none (file schema 9), and inventing one on the
 * wire alone would be a key nobody saved.
 */

import { ColumnSchema, type Column } from "./column";
import type { Row } from "./row";

/** A column's shared definition as the `column` op carries it — see the header for what is left out. */
export type WireColumn = Record<string, unknown>;

/** Strip a column down to what the room hears: no `id` (the op names it), no `width`, no `hidden`. */
export function toWireColumn(column: Column): WireColumn {
  const { id: _id, width: _width, hidden: _hidden, ...shared } = column;
  return shared as WireColumn;
}

/**
 * A column from the room, ready for this sheet — or `null` when the value does not parse.
 *
 * ⚠ This client's `width` and `hidden` for the column survive (`local`); a wire value that carries
 * either is not believed, because no build of Sequence sends them and one that did would be steering
 * somebody else's screen.
 */
export function fromWireColumn(columnId: string, value: unknown, local?: Column): Column | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const { width: _w, hidden: _h, id: _id, ...shared } = value as Record<string, unknown>;
  const parsed = ColumnSchema.safeParse({
    ...shared,
    id: columnId,
    ...(local?.width !== undefined ? { width: local.width } : {}),
    ...(local?.hidden !== undefined ? { hidden: local.hidden } : {}),
  });
  return parsed.success ? parsed.data : null;
}

/** Key-order-independent JSON — two equal definitions built in different orders must compare equal. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** The holder a column change is applied to: a sheet, an undo snapshot, a parked live copy. */
export interface ColumnHolder {
  columns: Column[];
  rows: Row[];
}

/**
 * Apply one column from the room — `column` the definition (already parsed), or `null` to delete.
 *
 * ⚠ **Returns the SAME object when nothing changed**, so a repeat or a no-op costs no recompute and
 * marks nothing dirty.
 *
 * ⚠⚠ **A delete takes the column's VALUES with it**, as a row delete takes the row's cells: the person
 * who deleted it holds none (their own sheet went back to before the column, or dropped it), and a
 * receiver that kept them would carry, and save, values for a column nobody can see.
 *
 * ⚠ `addIfMissing` false: an UPDATE for a column this holder lacks is ignored — what an undo snapshot
 * taken before this person added the column must do (`applyRemoteColumn`).
 */
export function applyColumnChange<H extends ColumnHolder>(
  holder: H,
  columnId: string,
  column: Column | null,
  after: string | null | undefined,
  addIfMissing = true,
): H {
  const at = holder.columns.findIndex((c) => c.id === columnId);
  if (column === null) {
    if (at < 0) return holder;
    let touched = false;
    const rows = holder.rows.map((r) => {
      if (!(columnId in r.cells)) return r;
      touched = true;
      const cells = { ...r.cells };
      delete cells[columnId];
      return { ...r, cells };
    });
    return { ...holder, columns: holder.columns.filter((c) => c.id !== columnId), rows: touched ? rows : holder.rows };
  }
  if (at < 0 && !addIfMissing) return holder;
  const others = holder.columns.filter((c) => c.id !== columnId);
  let index: number;
  if (after === null) index = 0;
  else if (after !== undefined && others.some((c) => c.id === after)) {
    index = others.findIndex((c) => c.id === after) + 1;
  } else {
    // No position, or an anchor this holder does not have: an existing column stays put, a new one
    // goes last.
    index = at >= 0 ? at : others.length;
  }
  const same = at === index && canonical(holder.columns[at]) === canonical(column);
  if (same) return holder;
  const columns = [...others];
  columns.splice(index, 0, column);
  return { ...holder, columns };
}
