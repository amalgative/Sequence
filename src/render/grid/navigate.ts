/**
 * §3.1's keyboard navigation — the DECISIONS, out of `Grid.tsx`.
 *
 * ⚠⚠ **Here because `Grid.tsx` cannot be unit-tested and the harness cannot
 * drive the grid's keys.** That file says so itself where §7.3's cell parsing
 * lives: "logic left in this file is logic nothing can check". These are pure
 * index functions over a filled-or-not predicate, so every rule below is
 * checkable without a DOM.
 *
 * ⚠ Indices, never ids. The caller owns the row and column arrays and the
 * clamping to them; this decides WHERE to land.
 */

/**
 * §3.1's *"Jump to edge of data"* — `Ctrl`/`Cmd` + arrow.
 *
 * ⚠⚠ **The desktop spreadsheets' rule, ruled by the user 2026-08-22, and §0.1 is why**: the grid
 * interaction grammar is Tier 1, *"Inherit (from the spreadsheet)"* — muscle
 * memory that costs little to honour and confuses everyone if redesigned. §3.1
 * writes the action as "edge of DATA", which is the spreadsheets' own phrasing.
 *
 * The rule, which is three cases and not one:
 *
 *  - **The next cell is filled** → run to the LAST filled cell of that block.
 *  - **The next cell is empty** → skip the gap to the NEXT filled cell.
 *  - **Nothing filled beyond the gap** → the sheet's edge.
 *
 * ⚠ Already at the border returns `from` unchanged rather than wrapping. A
 * navigation key that wraps loses the reader's place, and no spreadsheet does it.
 *
 * ⚠ **`filled` is asked about the DISPLAYED text, not `row.cells`** — the caller
 * passes `cellText`. A quantity, an assignment and a derived date all live
 * outside `row.cells` (D21), so asking the store directly would read a
 * populated programme as empty and jump to the bottom every time.
 */
export function edgeIndex(
  from: number,
  delta: 1 | -1,
  max: number,
  filled: (index: number) => boolean,
): number {
  const inRange = (i: number) => i >= 0 && i <= max;
  const next = from + delta;
  if (!inRange(next)) return from;

  if (filled(next)) {
    let i = from;
    while (inRange(i + delta) && filled(i + delta)) i += delta;
    return i;
  }

  let j = next;
  while (inRange(j) && !filled(j)) j += delta;
  return inRange(j) ? j : delta > 0 ? max : 0;
}

/**
 * How many rows a `PgUp` / `PgDn` moves.
 *
 * ⚠ **At least one.** A viewport shorter than a row — a pane dragged almost
 * shut, which §6.2's divider explicitly allows — would otherwise make the key
 * do nothing, and a key that does nothing reads as broken rather than as
 * bounded. ⚠ One row of overlap is deliberate and is what every spreadsheet
 * does: the line you were reading stays on screen.
 */
export function pageRows(viewportPx: number, rowPx: number): number {
  if (!Number.isFinite(viewportPx) || !Number.isFinite(rowPx) || rowPx <= 0) return 1;
  return Math.max(1, Math.floor(viewportPx / rowPx) - 1);
}

/**
 * `Tab` / `Shift+Tab` on a selected cell (not editing): the column step, or `null` to let the key
 * through so focus LEAVES the grid.
 *
 * ⚠⚠ **The grid was a KEYBOARD TRAP until 2026-10-06** (the accessibility pass). `Tab` moves right
 * a cell — the spreadsheet's rule, `keymap.md` — and at the last column it did nothing at all, so
 * a keyboard-only person could Tab into the grid and never Tab out: ninety presses, still in the
 * grid. Now the edge is the way out: `Tab` on the LAST column moves on to the timeline, and
 * `Shift+Tab` on the FIRST goes back to the control before the grid. `End` then `Tab` leaves in two
 * keys from anywhere in a row.
 * ⚠ And `Shift+Tab` MOVES left — it went through the arrow keys' shared step, which reads Shift as
 * "extend the rectangle", so it grew the selection instead of moving it.
 */
export function tabStep(colIndex: number, columnCount: number, shift: boolean): -1 | 1 | null {
  if (shift) return colIndex > 0 ? -1 : null;
  return colIndex < columnCount - 1 ? 1 : null;
}
