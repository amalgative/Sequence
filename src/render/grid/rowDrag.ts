/**
 * Where a dragged row lands — the pure half of §3.3's "drag to reorder".
 *
 * Pointer geometry and listener plumbing live in `Grid.tsx`; this module answers the
 * only question that is actually hard, and answers it without React so it can be
 * tested directly: **given a boundary between two visible rows, what move does
 * dropping there mean?**
 *
 * ## ⚠ The depth rule, which is a DECISION and not a derivation
 *
 * A boundary between two rows is ambiguous about depth, and the ambiguity is real
 * rather than an edge case. Drop between a summary and its first child and you could
 * plausibly mean "first child of that phase" or "a new phase directly after it" —
 * the pointer says *where* but nothing says *how deep*.
 *
 * **The rule: a drop takes the parent of the row it lands ABOVE.** Nothing else. So
 * the row you can see below the drop line is the row the dropped row becomes a
 * sibling of.
 *
 * Why this one:
 *
 * - **It is the only rule under which the result matches what the drop line showed.**
 *   Dropping directly beneath an expanded summary puts the line above that summary's
 *   first child; making the row a sibling of the *summary* would send it below the
 *   whole subtree instead, somewhere the line never was.
 * - **It makes collapsed and expanded behave differently, correctly, for free.**
 *   Collapsed, the row below a summary is the next top-level row, so the same rule
 *   yields "a sibling of the summary" — which is exactly what dropping under a
 *   collapsed phase looks like it should do. Nothing special-cases collapse.
 * - **It needs one axis.** The alternative — reading the pointer's X to pick among
 *   the legal depths, as outline editors do — is a second gesture invented alongside
 *   the first, and the column header's drag-reorder set the precedent that a row
 *   gesture is a Y gesture with a movement threshold.
 *
 * ⚠ **The gap it leaves, stated rather than discovered later.** At the *tail* of a
 * subtree the rule cannot express "make this the LAST child of that phase": the row
 * below that boundary is the next phase, so the drop resolves to a sibling of the
 * phase. Landing a row at the end of a phase is therefore a drop above the phase's
 * current last child followed by `Alt+Shift+↓`, or a drop anywhere inside it
 * followed by nothing at all. `{ endOf }` exists on the target type and is exercised
 * by the keyboard and the agent surface; it is the drag, specifically, that cannot
 * reach it. Closing that means the X axis, and it should be closed deliberately if
 * it is closed at all.
 *
 * ⚠ **Reordering is refused outright while the view is sorted or grouped**, which is
 * not a limitation so much as the only honest answer — see `canReorderRows`.
 */

import { descendantsOf, type Row, type RowId } from "../../model";
import type { RowMoveTarget } from "../../store/sheetStore";
import type { ArrangedRow } from "../../model/arrange";
import type { View } from "../../model";

export interface RowDrop {
  /** The move to dispatch on release. */
  target: RowMoveTarget;
  /**
   * The depth the row will land at.
   *
   * ⚠ **The drop indicator is indented to this**, and that is what makes the depth
   * rule above legible instead of surprising: the depth the drop resolves to is on
   * screen before the button comes up, so a drop that would land somewhere the user
   * did not mean is visible while it can still be corrected.
   */
  depth: number;
  /** Boundary the indicator draws at, in ARRANGED-row space: 0 is above the first row. */
  boundary: number;
}

/**
 * May rows be reordered in this view at all?
 *
 * ⚠ **No, while a sort or a grouping is applied**, and refusing is the honest answer
 * rather than a missing feature. §3.4 is explicit that "sorting is a view property,
 * not a reorder" — the sheet's own row order is untouched and clearing the sort
 * restores it exactly. So under a sort the displayed order is not the order a drop
 * would be editing, and "put this row between those two" has no stable meaning: the
 * row would be re-keyed to a position the view is not showing and would then jump
 * somewhere else entirely the moment the sort recomputed.
 *
 * Grouping is the same argument one step further along — the display order is the
 * grouping's, and a drop across a group boundary would silently mean "change this
 * row's value in the grouped column", which is an edit nobody asked for by dragging.
 *
 * §3.4 already provides the way through: it has a separate, explicit "apply this
 * order to the sheet" command for when somebody really does mean the sorted order.
 */
export function canReorderRows(view: Pick<View, "sort" | "groupBy">): boolean {
  // ⚠ ANY level blocks it, not just the outermost: a drop inside a nested group
  // would mean "change this row's value in two columns at once", which is even
  // less like a drag than the single-level case this clause was written for.
  return (view.sort?.length ?? 0) === 0 && (view.groupBy?.length ?? 0) === 0;
}

/**
 * Resolve a boundary to a move, or `null` when dropping there means nothing.
 *
 * `boundary` counts gaps between arranged rows: `0` is above the first row and
 * `arranged.length` is below the last.
 *
 * ⚠ **A row can never be dropped inside itself, and that falls out rather than being
 * checked for.** The dragged subtree is removed before the boundary is resolved, so
 * there is no boundary left that names one of its own rows — the case that used to
 * need an explicit refusal cannot arise.
 */
export function rowDropAt(
  arranged: ArrangedRow[],
  boundary: number,
  draggedId: RowId,
  rows: Row[],
): RowDrop | null {
  const raw = Math.max(0, Math.min(arranged.length, boundary));

  /**
   * The boundary is resolved against the list WITHOUT the dragged subtree.
   *
   * ⚠ **This is a tidiness property, NOT the fix for the down-one-row bug**, and an
   * earlier version of this comment claimed otherwise. Mutation-testing the two
   * models against each other showed they return the SAME target for every ordinary
   * drag — removing the subtree and shifting the index back down cancel out. What it
   * genuinely buys is that no boundary can ever name a row inside the dragged
   * subtree, which is what let the explicit "refuse a drop into yourself" case go.
   *
   * The actual cause of the dead-feeling downward drag is the midpoint tie, and it
   * is fixed in `boundaryFor` below. Recording the mistake because the wrong fix
   * looked convincing and passed a test that turned out to assert nothing.
   */
  const moving = new Set<RowId>([draggedId, ...descendantsOf(rows, draggedId).map((r) => r.id)]);
  const remaining = arranged.filter((a) => !moving.has(a.row.id));

  // Slots above the boundary that are about to vanish shift everything below them up.
  let removedAbove = 0;
  for (let i = 0; i < raw; i++) if (moving.has(arranged[i]!.row.id)) removedAbove += 1;
  const at = Math.max(0, Math.min(remaining.length, raw - removedAbove));

  // Past the last remaining row: the end of the sheet, at the top level.
  if (at === remaining.length) {
    return { target: { endOf: null }, depth: 0, boundary: arranged.length };
  }

  const below = remaining[at]!;
  return {
    target: { before: below.row.id },
    depth: below.depth,
    // ⚠ Back into SCREEN space for the indicator. `at` indexes the reduced list; the
    // line has to be drawn above that row where it actually sits on screen.
    boundary: arranged.findIndex((a) => a.row.id === below.row.id),
  };
}

/**
 * A `RowMoveTarget` as `row.move`'s parameters.
 *
 * ⚠ **Exactly one key, and the action REFUSES anything else** — it validates that
 * one of the three was given, so a caller that spread a partial object and left a
 * second key sitting at `undefined` would be fine, but one that set two would be
 * declined at dispatch rather than quietly picking. Building the object here, from
 * the target itself, is what keeps that guarantee at the one place it can be checked.
 *
 * ⚠ `endOf: null` must survive as `endOfRowId: null`, not vanish into an omitted
 * key: `null` is "the end of the sheet", and dropping it would turn a real
 * destination into no destination at all.
 */
export function moveActionParams(
  target: RowMoveTarget,
): { beforeRowId: string } | { afterRowId: string } | { endOfRowId: string | null } {
  if ("before" in target) return { beforeRowId: target.before };
  if ("after" in target) return { afterRowId: target.after };
  return { endOfRowId: target.endOf };
}

/**
 * Which boundary a pointer is at — the midpoint rule, with the tie broken by the
 * direction of travel.
 *
 * A boundary is "past" a row once the pointer is below that row's midpoint. Dragging
 * by exactly one row height lands the pointer EXACTLY on a midpoint, and at that one
 * point "before the row I am over" means a real move going up and the slot I already
 * occupy going down. So the tie breaks **in the direction the pointer is
 * travelling** — the user's own motion is the only tiebreaker available that is not
 * arbitrary.
 *
 * ⚠ **Keep this in proportion: it fixes ONE pixel-exact case, and it is NOT the
 * reason a drag can feel dead.** That claim was made here and was wrong. It came from
 * a probe that measured the row height off the GRIP (25px) rather than the row PITCH
 * (26px — the row carries a 1px bottom border), so a "one row" drag was really 0.96
 * of one and straddled the threshold in opposite directions going up and down. There
 * was no asymmetry. Measured against the true pitch, both directions need about one
 * row of travel and both work.
 *
 * What actually makes a drag feel dead is that the ROW does not move while you drag
 * it — that is a feedback problem, fixed in `Grid.tsx`, not an arithmetic one.
 */
export function boundaryFor(opts: {
  /** Pointer position within the scroll content. */
  y: number;
  /** Top of the row under the pointer, in the same space. */
  top: number;
  /** Height of that row. */
  height: number;
  /** Its index among the arranged rows. */
  rowIndex: number;
  /** Is the pointer below where the drag started? */
  draggingDown: boolean;
}): number {
  const offset = opts.y - opts.top;
  const half = opts.height / 2;
  const past = opts.draggingDown ? offset >= half : offset > half;
  return opts.rowIndex + (past ? 1 : 0);
}
