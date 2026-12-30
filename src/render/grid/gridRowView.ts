/**
 * One grid row as plain DATA — every value its JSX reads — and the test `React.memo` uses to skip
 * a row whose data did not change.
 *
 * ⚠⚠ **Why rows are memoised at all (2026-10-03).** An edit re-renders `Grid`, and `Grid` used to
 * rebuild every visible row and every cell in them: on a 10,000-row programme a duration edit spent
 * ~250 ms of the dev build's repaint recreating ~60 rows nobody's data had touched (React's dev build
 * records an owner stack per element, and `StrictMode` renders twice). Most edits change a handful of
 * rows on screen, or none.
 *
 * ⚠⚠ **Compared by VALUE, not by input identity, and that is the design.** Nearly every input to a
 * row gets a new identity on every edit even where its answer for THIS row is the same: the schedule
 * result (a fresh `TaskResult` per row per pass), the formula results, the cost reader, the row-id
 * list predecessors are numbered against. Comparing those by identity would re-render every row on
 * every edit, which is the slow path; comparing them deeply would be slower still. So `Grid` works
 * out what each cell will SHOW — text, colours, flags, title — and the row re-renders exactly when
 * one of those differs. A value that is not in the view cannot be drawn, because `GridRow` lives at
 * module scope and has nothing else in reach — the compiler holds that line, not a reviewer.
 *
 * ⚠ **Handlers are not data.** They go through one ref the row reads at EVENT time, so a skipped
 * row's click always runs the current handler, never the one from the render it was drawn in.
 *
 * ⚠ Pure — no React — so the comparison is testable here (`gridRowView.test.ts`).
 */

import type { ColumnId, RowId } from "../../model";

/** What one cell shows. Every field is a primitive, so two views compare field by field. */
export interface GridCellView {
  readonly columnId: ColumnId;
  /** The selection cursor is on this cell. */
  readonly selected: boolean;
  /** Inside the selected range (and not the cursor). */
  readonly inRange: boolean;
  /** An engine-computed, read-only cell. */
  readonly engine: boolean;
  /** §3.5's resolved cell format — the four properties a cell can carry. */
  readonly bold: boolean;
  readonly italic: boolean;
  readonly textColor: string | null;
  readonly background: string | null;
  readonly text: string | number;
  /** §2.1's symbol mark, or nulls. */
  readonly markGlyph: string | null;
  readonly markColor: string | null;
  /** §16.2's out-of-date quantity flag. */
  readonly outOfDate: boolean;
  /** §13.3 — the colour of the collaborator whose cursor is here. */
  readonly peerColor: string | null;
  readonly title: string | null;
  /** §3.6's override wedge. */
  readonly overridesFormula: boolean;
  /** §3.2's fill drag preview, and the fill handle. */
  readonly fillTarget: boolean;
  readonly fillOrigin: boolean;
  /** Find and replace — this cell matches (`"match"`), or is the match last stepped to (`"current"`). */
  readonly findMatch: "match" | "current" | null;
  /** Dropdown pill styling signature (colours / multi-select) so row memoization tracks option changes. */
  readonly pillSig: string | null;
  /** Optional inline progress / variance data-bar fill ratio (0..1) and tone. */
  readonly dataBarRatio: number | null;
  readonly dataBarTone: "progress" | "positive" | "negative" | null;
  /** Optional inline 2D Redline / 3D Draft deep-link jump pill inside locked provenance cells. */
  readonly jumpUrl: string | null;
  readonly jumpLabel: string | null;
}

/** What one row shows, its cells included. */
export interface GridRowView {
  readonly rowId: RowId;
  /** The ROW index — the space selection and fill work in. */
  readonly ri: number;
  /** The LINE index + 2 — see `aria-rowindex` in `Grid.tsx`. */
  readonly ariaRowIndex: number;
  readonly top: number;
  readonly height: number;
  readonly selected: boolean;
  readonly background: string;
  readonly dimmed: boolean;
  readonly depth: number;
  readonly contextOnly: boolean;
  readonly lookAheadPredecessor: boolean;
  readonly parent: boolean;
  readonly collapsed: boolean;
  readonly reorderable: boolean;
  readonly gripActive: boolean;
  readonly code: string | null;
  readonly attachmentCount: number;
  readonly commentCount: number;
  readonly pendingRequestCount: number;
  readonly studioBoardLabel: string | null;
  readonly submittalBadge: string | null;
  readonly manualConflict: string | null;
  readonly cycle: boolean;
  readonly locked: boolean;
  /** A recurring task's pattern in words (`describePattern`), or null for a row that does not repeat. */
  readonly repeats: string | null;
  /** The column whose editor is open on this row, or null. */
  readonly editingColumnId: ColumnId | null;
  readonly cells: readonly GridCellView[];
}

/** Every own field `===` — the shape of a view is closed, so this is the whole comparison. */
function sameFields(a: object, b: object, skip?: string): boolean {
  const ak = Object.keys(a);
  if (ak.length !== Object.keys(b).length) return false;
  for (const k of ak) {
    if (k === skip) continue;
    if ((a as Record<string, unknown>)[k] !== (b as Record<string, unknown>)[k]) return false;
  }
  return true;
}

/**
 * Would these two views draw the same row?
 *
 * ⚠ Generic over the fields rather than a hand-written list, deliberately: a field added to the view
 * later is compared by existing, where a list would have to be remembered — and a forgotten field is
 * a row that silently keeps showing the old value.
 */
export function sameRowView(a: GridRowView, b: GridRowView): boolean {
  if (a === b) return true;
  if (!sameFields(a, b, "cells")) return false;
  if (a.cells.length !== b.cells.length) return false;
  for (let i = 0; i < a.cells.length; i += 1) if (!sameFields(a.cells[i]!, b.cells[i]!)) return false;
  return true;
}

/**
 * `React.memo`'s comparator for `GridRow`: `true` means "skip, the row would draw the same".
 *
 * ⚠ The `view` is compared by value (`sameRowView`); every OTHER prop by identity — they are the
 * shared things (the column list, the frozen block, the handler ref) whose change really does mean
 * every row redraws.
 * ⚠⚠ **A row with an open EDITOR always re-renders**, before or after. The editor is live React
 * (a controlled input, the choice list) built by `Grid` each render and handed over as `editor`;
 * skipping its row would freeze the draft mid-keystroke. One row, so the cost is nothing.
 */
export function sameGridRowProps(
  prev: { view: GridRowView; editor?: unknown },
  next: { view: GridRowView; editor?: unknown },
): boolean {
  if (prev.editor != null || next.editor != null) return false;
  if (!sameFields(prev, next, "view")) return false;
  return sameRowView(prev.view, next.view);
}
