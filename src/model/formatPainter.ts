/**
 * Copy formatting — the format painter (decided 2026-10-07: a format painter for rows and cells).
 *
 * Pick up one place's OWN formatting, then lay it on other rows. Pure: no store, no DOM.
 *
 * ## ⚠⚠ What "own formatting" is in this product, and why there is no per-cell layer
 *
 * A row's appearance is the conditional formatting rules (§3.5) with the row's manual override on
 * top (§6.2's `barOverrides`, keyed by row id, applied first so it wins per property). The override
 * is the ONLY formatting a person owns — rules are shared data, evaluated, never stamped onto a row.
 * There is no per-cell override: §3.5 makes cell styling rule-driven and `keymap.md` records `Mod+B`
 * and `Mod+I` as unwired for exactly that reason ("There is no way to style one cell directly").
 *
 * So the two scopes are two SLICES of the row's override, not two storage layers:
 *
 * - **cell** — what a cell shows: fill, text colour, bold, italic (`CELL_PROPERTIES`). Picked up from
 *   a cell; laid on a target row, it replaces that row's cell slice and leaves its bar alone.
 * - **row** — the whole override, the bar's style included. Picked up from a row (or its bar); laid
 *   on a target row, it replaces that row's whole override.
 *
 * ## ⚠ REPLACED, not merged — the ruling this module exists to hold
 *
 * The target's own formatting in scope becomes EXACTLY the source's. A property the source does not
 * set is REMOVED from the target, so painting from a plain row makes the target plain — which is
 * what a format painter does everywhere else, and the only reading under which "make this look like
 * that" is true afterwards. A merge would leave the target's old bold under the new colour, a look
 * neither row had.
 *
 * ## ⚠ Rules are never touched
 *
 * Only `barOverrides` is read and written. A rule that colours the target keeps colouring every
 * property the pasted override does not set — the same per-property precedence as always.
 */

import { FORMAT_PROPERTIES, isBarProperty, type RowFormat } from "./formatting";

export type PainterScope = "cell" | "row";

/** What the painter is holding: a copy of the source's own formatting, in scope, and where it came from. */
export interface HeldFormat {
  scope: PainterScope;
  format: RowFormat;
  fromRowId: string;
  /** The cell it was picked up from, or null for a row. */
  fromColumnId: string | null;
}

/** The properties a CELL shows — everything that is not the bar's. */
export const CELL_PROPERTIES: readonly (keyof RowFormat)[] = FORMAT_PROPERTIES.filter((p) => !isBarProperty(p));

/** The bar's properties — what a cell-scope paste leaves on the target. */
export const BAR_PROPERTIES: readonly (keyof RowFormat)[] = FORMAT_PROPERTIES.filter((p) => isBarProperty(p));

/**
 * A deep copy of the named properties. ⚠ Deep: `barDash` is an array and a fill can be an object, and
 * a held format sharing them with the source would change when the source's override is edited.
 */
function pick(format: RowFormat | undefined, props: readonly (keyof RowFormat)[]): RowFormat {
  const out: Record<string, unknown> = {};
  if (!format) return out;
  for (const p of props) {
    const v = format[p];
    if (v !== undefined) out[p] = JSON.parse(JSON.stringify(v));
  }
  return out as RowFormat;
}

/**
 * Pick up the own formatting of a cell (`columnId` given) or of a whole row (`columnId` null/absent).
 * A row with no override yields an EMPTY format — and pasting that clears the target, by the ruling.
 */
export function pickUpFormat(
  overrides: Readonly<Record<string, RowFormat | undefined>>,
  rowId: string,
  columnId?: string | null,
): HeldFormat {
  const scope: PainterScope = columnId ? "cell" : "row";
  const own = overrides[rowId];
  return {
    scope,
    format: pick(own, scope === "row" ? FORMAT_PROPERTIES : CELL_PROPERTIES),
    fromRowId: rowId,
    fromColumnId: columnId ? columnId : null,
  };
}

/** The override a target row has after `held` is laid on it, or null when it is left with none. */
export function paintedOverride(current: RowFormat | undefined, held: HeldFormat): RowFormat | null {
  // ⚠ A cell paste KEEPS the target's bar; a row paste keeps nothing — both replace what is in scope.
  const kept = held.scope === "cell" ? pick(current, BAR_PROPERTIES) : {};
  const next = { ...kept, ...pick(held.format, FORMAT_PROPERTIES) };
  return Object.keys(next).length ? next : null;
}

/** Whether two overrides say the same thing — so a paste that changes nothing costs no undo step. */
function same(a: RowFormat | undefined | null, b: RowFormat | undefined | null): boolean {
  const ka = a ? Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined) : [];
  const kb = b ? Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined) : [];
  if (ka.length !== kb.length) return false;
  return ka.every((k) => JSON.stringify((a as Record<string, unknown>)[k]) === JSON.stringify((b as Record<string, unknown>)[k]));
}

export interface PaintResult {
  /** The whole override map after the paste — the SAME object when nothing changed. */
  overrides: Record<string, RowFormat>;
  /** Rows whose own formatting changed. */
  painted: string[];
  /** Rows already formatted exactly so. */
  unchanged: string[];
  /** Locked rows, left alone — a locked row is not edited by anyone but an admin. */
  locked: string[];
}

/**
 * Lay `held` on every row in `rowIds`. Rows not in `known` (deleted since) are ignored; locked rows are
 * reported and left alone.
 */
export function paintFormat(
  overrides: Readonly<Record<string, RowFormat>>,
  held: HeldFormat,
  rowIds: readonly string[],
  opts: { locked?: readonly string[]; known?: ReadonlySet<string> } = {},
): PaintResult {
  const locked = new Set(opts.locked ?? []);
  const out: PaintResult = { overrides: overrides as Record<string, RowFormat>, painted: [], unchanged: [], locked: [] };
  let next: Record<string, RowFormat> | null = null;
  const seen = new Set<string>();
  for (const id of rowIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (opts.known && !opts.known.has(id)) continue;
    if (locked.has(id)) {
      out.locked.push(id);
      continue;
    }
    const want = paintedOverride(overrides[id], held);
    if (same(overrides[id], want)) {
      out.unchanged.push(id);
      continue;
    }
    next ??= { ...overrides };
    if (want) next[id] = want;
    else delete next[id];
    out.painted.push(id);
  }
  if (next) out.overrides = next;
  return out;
}

/**
 * Whether a selection is WHOLE ROWS rather than cells — which decides the scope a bare *Copy
 * formatting* picks up.
 *
 * Whole rows when rows were picked one at a time (Ctrl/Cmd-click, the timeline's rubber band — those
 * pick rows, not cells), or when the range runs across every column shown. Otherwise the active cell.
 */
export function wholeRowsSelected(
  sel: { columnId: string | null; anchorColumnId?: string | null; rows?: readonly string[] },
  shownColumnIds: readonly string[],
): boolean {
  if (sel.rows && sel.rows.length > 0) return true;
  if (!sel.columnId || shownColumnIds.length < 2) return false;
  const a = shownColumnIds.indexOf(sel.anchorColumnId ?? sel.columnId);
  const b = shownColumnIds.indexOf(sel.columnId);
  if (a < 0 || b < 0) return false;
  return Math.min(a, b) === 0 && Math.max(a, b) === shownColumnIds.length - 1;
}
