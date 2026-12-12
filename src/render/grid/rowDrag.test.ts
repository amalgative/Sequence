/**
 * §3.3's drop resolution — the depth rule, stated as tests.
 *
 * ⚠ **The depth rule is a DECISION, so these tests are its record.** A boundary
 * between two rows does not determine a depth on its own; `rowDrag.ts` picks "the
 * parent of the row it lands above" and argues for it. If someone changes that rule
 * these tests should fail loudly rather than drift — which is the point of asserting
 * the ambiguous cases specifically, rather than only the obvious ones.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { boundaryFor, canReorderRows, moveActionParams, rowDropAt } from "./rowDrag";
import type { ArrangedRow } from "../../model/arrange";
import type { Row, RowId, View } from "../../model";

const row = (id: string, parentId: string | null): Row =>
  ({ id, parentId, order: id, cells: {} }) as unknown as Row;

const arr = (r: Row, depth: number, hasChildren = false): ArrangedRow => ({
  row: r,
  depth,
  contextOnly: false,
  hasChildren,
});

/** Phase A with children B and C, then top-level D. */
const A = row("a", null);
const B = row("b", "a");
const C = row("c", "a");
const D = row("d", null);
const ROWS = [A, B, C, D];

/** As drawn EXPANDED: a, b, c, d. */
const EXPANDED: ArrangedRow[] = [arr(A, 0, true), arr(B, 1), arr(C, 1), arr(D, 0)];
/** As drawn COLLAPSED: a, d — the children are not on screen at all. */
const COLLAPSED: ArrangedRow[] = [arr(A, 0, true), arr(D, 0)];

test("⚠ dropping between a summary and its first child means FIRST CHILD of it", () => {
  // The ambiguous case the rule exists for. The drop line sits above `b`, so the
  // row lands above `b` — as a sibling of `b`, which is to say inside the phase.
  const drop = rowDropAt(EXPANDED, 1, "d" as RowId, ROWS);
  assert.deepEqual(drop?.target, { before: "b" });
  assert.equal(drop?.depth, 1, "the indicator would not have shown the phase depth");
});

test("⚠ the SAME boundary under a COLLAPSED summary means a sibling of it", () => {
  // Nothing special-cases collapse: the row below the line is `d`, which is
  // top-level, so the drop is top-level. That the two cases differ is correct —
  // what is on screen differs.
  const drop = rowDropAt(COLLAPSED, 1, "z" as RowId, [...ROWS, row("z", null)]);
  assert.deepEqual(drop?.target, { before: "d" });
  assert.equal(drop?.depth, 0);
});

test("past the last row is the end of the sheet, at the top level", () => {
  const drop = rowDropAt(EXPANDED, 4, "b" as RowId, ROWS);
  assert.deepEqual(drop?.target, { endOf: null });
  assert.equal(drop?.depth, 0);
});

test("⚠ a boundary inside the dragged subtree never names one of its own rows", () => {
  // Dragging the phase: the boundaries above `b` and above `c` are both inside it.
  // The subtree is removed before the boundary is resolved, so those boundaries can
  // only resolve to something outside it — a row can never be dropped into itself.
  for (const b of [0, 1, 2, 3]) {
    const drop = rowDropAt(EXPANDED, b, "a" as RowId, ROWS);
    const named = drop && "before" in drop.target ? drop.target.before : null;
    assert.ok(
      named === null || !["a", "b", "c"].includes(named),
      `boundary ${b} resolved into the dragged subtree (${named})`,
    );
  }
});

test("⚠⚠ a one-row drag lands on a midpoint, and the tie breaks by DIRECTION", () => {
  // ⚠ This pins ONE pixel-exact case and nothing more. It was written believing it
  // was the cause of a dead-feeling drag; it was not — that was a probe measuring the
  // row height off the 25px GRIP instead of the 26px row PITCH. Kept because the
  // behaviour it pins is still the right behaviour, with the overclaim removed.
  const H = 25;
  const rowAt = (i: number) => ({ top: i * H, height: H, rowIndex: i });

  // Dragging row 1 DOWN one row: the pointer sits on row 2's midpoint. It must count
  // as PAST it, so the drop is below row 2 rather than in row 1's own slot.
  assert.equal(
    boundaryFor({ y: 2 * H + H / 2, ...rowAt(2), draggingDown: true }),
    3,
    "a one-row drag DOWN resolves to the slot the row already occupies",
  );

  // Dragging row 3 UP one row: the pointer sits on row 2's midpoint and must count as
  // BEFORE it, or the upward drag becomes the no-op instead.
  assert.equal(
    boundaryFor({ y: 2 * H + H / 2, ...rowAt(2), draggingDown: false }),
    2,
    "a one-row drag UP stopped working",
  );

  // The controls: away from the midpoint, direction changes nothing.
  assert.equal(boundaryFor({ y: 2 * H + 1, ...rowAt(2), draggingDown: true }), 2, "top half, down");
  assert.equal(boundaryFor({ y: 2 * H + 1, ...rowAt(2), draggingDown: false }), 2, "top half, up");
  assert.equal(boundaryFor({ y: 3 * H - 1, ...rowAt(2), draggingDown: true }), 3, "bottom half, down");
  assert.equal(boundaryFor({ y: 3 * H - 1, ...rowAt(2), draggingDown: false }), 3, "bottom half, up");
});

test("a one-row drag down then resolves to a real move, end to end", () => {
  // `boundaryFor` and `rowDropAt` composed, which is what the grid actually does.
  // Rows a(0) b(1) c(2) d(3); dragging `b` down one row.
  const H = 25;
  const b = boundaryFor({ y: 2 * H + H / 2, top: 2 * H, height: H, rowIndex: 2, draggingDown: true });
  const drop = rowDropAt(EXPANDED, b, "b" as RowId, ROWS);
  assert.deepEqual(drop?.target, { before: "d" }, "b did not end up below c");
});

test("⚠ the boundary comes back in SCREEN space, so the indicator is drawn where the row is", () => {
  // `at` indexes the list with the dragged subtree removed; the returned `boundary`
  // has to index the list as DRAWN, or the line is drawn one row too high for every
  // dragged row above it.
  const drop = rowDropAt(EXPANDED, 3, "b" as RowId, ROWS);
  assert.equal(drop?.boundary, 3, "the indicator would be drawn against the reduced list");
  assert.equal(EXPANDED[drop!.boundary]!.row.id, "d", "the line is not above the target row");
});

test("⚠ the tail gap is real: the boundary after a phase resolves OUTSIDE it", () => {
  // Documented in `rowDrag.ts` rather than silently discovered. The line between
  // `c` (last child of A) and `d` (top level) resolves to a sibling of A — a drag
  // cannot express "last child of A", and `{ endOf }` is how that is reached.
  const drop = rowDropAt(EXPANDED, 3, "z" as RowId, [...ROWS, row("z", null)]);
  assert.deepEqual(drop?.target, { before: "d" });
  assert.equal(drop?.depth, 0, "if this is ever 1, the rule changed and the docs must too");
});

test("a boundary beyond the list is clamped rather than throwing", () => {
  assert.deepEqual(rowDropAt(EXPANDED, 99, "b" as RowId, ROWS)?.target, { endOf: null });
  assert.deepEqual(rowDropAt(EXPANDED, -5, "z" as RowId, [...ROWS, row("z", null)])?.target, {
    before: "a",
  });
});

test("⚠ reordering is refused while the view is SORTED or GROUPED", () => {
  assert.equal(canReorderRows({ sort: [], groupBy: [] }), true, "the control");
  // ⚠ `dir`, not `direction` — and the wrong spelling passed for a while, because
  // `tsconfig.json` excludes `src/**/*.test.ts` and defers them to a
  // `tsconfig.test.json` that does not exist in this repo. **Test files here are
  // typechecked by nothing.** This fixture is hand-checked against `View["sort"]`.
  assert.equal(
    canReorderRows({
      sort: [{ columnId: "col_1" as View["sort"][number]["columnId"], dir: "asc" }],
      groupBy: [],
    }),
    false,
    "a sorted view shows an order the sheet does not hold",
  );
  assert.equal(
    canReorderRows({ sort: [], groupBy: ["col_1"] as View["groupBy"] }),
    false,
    "a grouped view's order is the grouping's, not the sheet's",
  );
});

test("⚠ `endOf: null` survives as an explicit null, not an omitted key", () => {
  // `null` means the end of the sheet. Dropped from the params it would become no
  // destination at all, and `row.move` would decline the dispatch.
  const params = moveActionParams({ endOf: null });
  assert.ok("endOfRowId" in params, "the key was omitted");
  assert.equal((params as { endOfRowId: string | null }).endOfRowId, null);
  assert.deepEqual(moveActionParams({ before: "b" as RowId }), { beforeRowId: "b" });
  assert.deepEqual(moveActionParams({ after: "b" as RowId }), { afterRowId: "b" });
});
