/**
 * A board's LANES — `spec.md` §6.3 — as plain data: which columns can be lanes, the lane a cell
 * falls in, what a lane is called, and the value a drop writes.
 *
 * ⚠ Moved out of `render/board/layout.ts` (0.6.6) so the `board.moveCard` action can file a card by
 * the board's own rule: the conductor may not import `render/` (`architecture.test.ts`), and a second
 * copy of "which value does this lane mean" is the checkbox defect `cellKey` records, waiting to
 * happen again. `layout.ts` re-exports every name, so nothing that read them there changed.
 */

import type { Column } from "./column";
import type { CellValue, Row } from "./row";
import { formatCell } from "./coerce";
import { valuesFor } from "./dropdownValues";

/** §6.3 — the column types a board can group by. */
export const BOARD_GROUPABLE: readonly string[] = ["dropdown", "contact", "symbol", "checkbox"];

/**
 * The two lanes a checkbox column has. Canonical VALUE strings, not labels —
 * see `cellKey` for why the distinction is load-bearing.
 */
export const TRUE_LANE = "true";
export const FALSE_LANE = "false";

/**
 * ⚠ **No system column can be a lane, and both halves of that matter.**
 *
 * Found by opening the board on the demo sheet twice:
 *
 * 1. `Critical` is a checkbox, so it passed the type test and became the
 *    default lane column — and every card landed in "uncategorized", because
 *    A5 keeps derived values out of `row.cells`. A lane column must be
 *    WRITABLE, and you cannot drag a task into being critical.
 * 2. With that excluded it fell to `Constraint`, which IS writable — and
 *    dragging a card into "Must finish on" re-plans the job. §6.3's rule is
 *    "dragging a card between lanes writes the grouping column's value; **it
 *    never changes dates**", and it is stated because a board drag is a casual
 *    gesture someone makes from a phone. A constraint is engine input, so the
 *    guarantee cannot hold for it.
 *
 * A lane is a user's own categorisation — status, trade, contractor, which are
 * §6.3's own examples. Nothing the engine reads or writes belongs on that axis.
 */
export function canGroupBy(column: Column): boolean {
  if (!BOARD_GROUPABLE.includes(column.type)) return false;
  return !column.system;
}

/** The lane a row with no value falls into. §6.3 calls it "uncategorized". */
export const UNCATEGORIZED = "__uncategorized__";

/**
 * The lane key for ONE cell — the single derivation both `laneKeysFor` and
 * `keyOf` call, so the two cannot disagree about where a row belongs.
 *
 * ⚠⚠ **A lane key is the cell's VALUE, never its display form.** The two used to
 * be derived separately and both went through `formatCell`, which is lossy for a
 * checkbox — `true → "✓"`, `false → ""`. Dropdown, contact and symbol all format
 * as `String(value)`, so key equalled value for three of §6.3's four types and
 * hid it. On a checkbox column it produced, all at once: `true`/`false` lanes
 * that no card could occupy, the ticked cards in a lane labelled `"✓"`, unticked
 * rows filed under *uncategorized* where §6.3 means "no value", and a drop that
 * wrote the STRING `"✓"` into a boolean cell — type-invalid, silently accepted
 * (`CellValueSchema` takes any string) and persisted to `.ammg`.
 *
 * ⚠ **A checkbox has no uncategorized state.** `null` and `false` both render as
 * an empty cell, so the reader cannot tell them apart; giving them separate
 * lanes would split rows that look identical on screen. Two lanes, always.
 */
export function cellKey(raw: CellValue, column: Column): string {
  if (column.type === "checkbox") return raw === true ? TRUE_LANE : FALSE_LANE;
  if (raw === null || raw === undefined || raw === "") return UNCATEGORIZED;
  return formatCell(raw, column) || UNCATEGORIZED;
}

/**
 * What a lane is called on screen, as opposed to what it MEANS.
 *
 * ⚠ Split from the key deliberately — collapsing the two is the defect `cellKey`
 * above describes. "Yes"/"No" rather than `true`/`false`: it matches the
 * vocabulary `editText` and `parseCheckbox` already use for a checkbox, and a
 * lane heading reading `true` is a value that leaked into the interface.
 */
export function laneLabelFor(column: Column, key: string): string {
  if (key === UNCATEGORIZED) return "Uncategorized";
  if (column.type === "checkbox") return key === TRUE_LANE ? "Yes" : "No";
  return key;
}

/**
 * The lane keys for a column, in display order.
 *
 * ⚠ **Declared options come first and ALL of them appear, even when empty** —
 * an empty "Blocked" lane is information, and a board that hides it looks like
 * nothing is blocked. Values found in the data but absent from the option list
 * are appended rather than dropped: they are usually an import or a typo, and
 * silently vanishing rows is the worst outcome available here (invariant 8).
 */
export function laneKeysFor(column: Column, rows: Row[]): string[] {
  // ⚠ A checkbox is two-state and its lanes are not authored: declared options
  // on one would be strings no boolean cell can ever key to, which is the
  // unreachable-lane bug `cellKey` records, arriving by a second route.
  if (column.type === "checkbox") return [TRUE_LANE, FALSE_LANE];

  // ⚠ `valuesFor` — a board on a system dropdown gets its lanes in the enum's
  // order, including lanes nothing is in yet, which is what a board is for.
  const declared = valuesFor(column);
  const keys = [...declared];

  const seen = new Set(keys);
  let anyEmpty = false;
  for (const row of rows) {
    const key = cellKey(row.cells[column.id], column);
    if (key === UNCATEGORIZED) {
      anyEmpty = true;
      continue;
    }
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  // The uncategorized lane exists only when something is actually in it — an
  // always-present empty lane is clutter on a tidy board.
  if (anyEmpty) keys.push(UNCATEGORIZED);
  return keys;
}

/**
 * The cell value a drop should write — and nothing else.
 *
 * Returns `null` for the uncategorized lane, which clears the cell rather than
 * writing the literal string "Uncategorized" into someone's data.
 *
 * ⚠⚠ **`column` is REQUIRED, and that is the point.** This used to return the
 * lane key verbatim, so a drop on a checkbox board wrote the display string
 * `"✓"` into a boolean cell: `setCell` takes a typed `CellValue` and stores it
 * without coercing (coercion belongs to the grid's commit path), `CellValue`
 * admits any string, and `formatCell("✓")` is `""` — so the card sprang back to
 * *uncategorized*, the lane read as a dead drop target, and the sheet carried a
 * type-invalid value all the way into `.ammg`. An optional parameter here would
 * leave that behaviour one missing argument away.
 */
export function valueForLane(laneKey: string, column: Column): CellValue {
  if (laneKey === UNCATEGORIZED) return null;
  if (column.type === "checkbox") return laneKey === TRUE_LANE;
  return laneKey;
}

/** A card's move to another lane — the one cell it writes, and the lanes in words for the notice. */
export interface CardMove {
  rowId: string;
  columnId: string;
  value: CellValue;
  from: string;
  to: string;
}

/**
 * Where a card goes when it is moved by KEYBOARD or by name — `board.moveCard`, and the board's
 * `Alt`+`Shift`+`←`/`→` (0.6.6; invariant 9: a drag needs a key).
 *
 * `target` is a step through the lanes in their display order (`-1` the lane to the left), or a
 * lane named by its key or its heading. The lanes are `laneKeysFor(column, rows)` — the same list,
 * in the same order, that the board draws over the same rows — so a step lands where the eye says
 * the next lane is.
 *
 * ⚠ The write is `valueForLane`'s, exactly as a drop's: ONE cell, the lane column's, never a date
 * (§6.3). A refusal is a sentence, never silence.
 */
export function planCardMove(
  column: Column,
  rows: readonly Row[],
  rowId: string,
  target: { step: number } | { lane: string },
): CardMove | { error: string } {
  if (!canGroupBy(column)) {
    return { error: `${column.name} cannot be a board's lanes — a board groups by a dropdown, contact, symbol or checkbox column of your own.` };
  }
  const row = rows.find((r) => r.id === rowId);
  if (!row) return { error: "That task is not on the board — a summary's lane is not something you move." };
  const keys = laneKeysFor(column, rows as Row[]);
  const from = cellKey(row.cells[column.id], column);
  let to: string | undefined;
  if ("step" in target) {
    if (!Number.isInteger(target.step) || target.step === 0) return { error: "Give a step of one lane or more." };
    const next = keys.indexOf(from) + target.step;
    if (next < 0) return { error: `It is already in the first lane (${laneLabelFor(column, from)}).` };
    if (next >= keys.length) return { error: `It is already in the last lane (${laneLabelFor(column, from)}).` };
    to = keys[next];
  } else {
    const want = target.lane.trim().toLowerCase();
    to = keys.find((k) => k.toLowerCase() === want) ?? keys.find((k) => laneLabelFor(column, k).toLowerCase() === want);
    // The uncategorized lane is drawn only while something is in it, but it is still somewhere a
    // card can go — clearing the cell is what it means. A checkbox has no such lane.
    if (to === undefined && want === "uncategorized" && column.type !== "checkbox") to = UNCATEGORIZED;
    if (to === undefined) {
      return { error: `${column.name} has no lane called "${target.lane}". Its lanes are ${keys.map((k) => laneLabelFor(column, k)).join(", ")}.` };
    }
    if (to === from) return { error: `It is already in ${laneLabelFor(column, to)}.` };
  }
  return { rowId, columnId: column.id, value: valueForLane(to, column), from: laneLabelFor(column, from), to: laneLabelFor(column, to) };
}
