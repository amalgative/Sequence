/**
 * Rows — `spec.md` §1.3, §1.4.
 *
 * **Row role is emergent, never declared.** There is no "summary task" type to
 * create and no separate WBS object: a row with children *is* a summary, a row
 * with zero duration *is* a milestone, and everything else is a task. Indenting
 * a row under a plain task turns that task into a summary immediately, and
 * outdenting the last child restores it — losslessly, because nothing about the
 * role was ever stored.
 */

import { z } from "zod";
import { idSchema, type ColumnId, type RowId } from "./ids";

/** What a cell can hold. Type-checked against its column at the edge, not here. */
export const CellValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.string()),
]);

export type CellValue = z.infer<typeof CellValueSchema>;

export const RowSchema = z
  .object({
    id: idSchema("row"),
    /** Hierarchy parent. `null` is a top-level row. */
    parentId: idSchema("row").nullable().default(null),
    /**
     * Sort key among siblings — a fractional index (`plan.md` D14, `model/order.ts`).
     *
     * ⚠ **Required, and no default.** A default would be a duplicate key waiting to
     * happen: every row built without thinking about position would claim the same
     * one, and two of them under one parent sort by the id tie-break rather than by
     * what their author meant. `model/rowOrder.ts` has the helper for each case —
     * `orderAtEnd` when appending, `orderAfter` when inserting, `withInitialOrders`
     * when building a whole list at once.
     *
     * ⚠ **Validated no more strictly than the wire** (`wire.ts` `RowOpSchema.order`:
     * `z.string().min(1)`, "opaque; the server never interprets it"). A model that
     * refused a key another build's alphabet produced would refuse a row it must
     * store — the sort is plain `<`, which works on any string.
     *
     * ⚠ The ARRAY is still the render order. This key is what survives the trip
     * through a room, and `reconcileOrders` is what keeps the two agreeing.
     */
    order: z.string().min(1),
    /** Authored values only. Derived values are never stored here (`plan.md` A5). */
    cells: z.record(CellValueSchema).default({}),
  })
  .strict();

export type Row = z.infer<typeof RowSchema>;

export type RowRole = "task" | "summary" | "milestone" | "hammock";

/**
 * `spec.md` §1.3 & §4.11's role table, in code. Note the order: having children wins over
 * everything (including hammock or zero duration), because a summary's duration is derived from
 * its subtree and a summary that happens to span zero days is still a summary.
 */
export function rowRole(children: Row[], duration: number | null, hammock = false): RowRole {
  if (children.length > 0) return "summary";
  if (hammock) return "hammock";
  if (duration === 0) return "milestone";
  return "task";
}

export function childrenOf(rows: Row[], parentId: RowId | null): Row[] {
  return rows.filter((r) => r.parentId === parentId);
}

/**
 * Every parent's children, in sheet order — `childrenOf` for the WHOLE sheet, in one pass.
 *
 * ⚠⚠ **Use this, not `childrenOf`, anywhere that asks about more than one parent.**
 * `childrenOf` scans every row, so a walk that calls it once per row is quadratic: on a
 * 10,000-row programme `wbsCodes`, `arrange` and the exporters were each making ~10⁸
 * comparisons per call (measured 2026-10-02 — XER export took 90 s at 5,000 rows). The
 * index answers the same question with the same rows in the same order:
 * `childrenIndex(rows).get(p) ?? []` is `childrenOf(rows, p)`, element for element.
 */
export function childrenIndex(rows: readonly Row[]): Map<RowId | null, Row[]> {
  const out = new Map<RowId | null, Row[]>();
  for (const r of rows) {
    const list = out.get(r.parentId);
    if (list) list.push(r);
    else out.set(r.parentId, [r]);
  }
  return out;
}

/** Every descendant, depth-first, in sheet order. */
export function descendantsOf(rows: Row[], id: RowId): Row[] {
  // ⚠ One index, then a walk — the recursion used to re-scan the sheet for every descendant.
  const kids = childrenIndex(rows);
  const out: Row[] = [];
  const walk = (parentId: RowId) => {
    for (const child of kids.get(parentId) ?? []) {
      out.push(child);
      walk(child.id);
    }
  };
  walk(id);
  return out;
}

export function ancestorsOf(rows: Row[], id: RowId): Row[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out: Row[] = [];
  let cur = byId.get(id)?.parentId ?? null;
  while (cur) {
    const parent = byId.get(cur);
    if (!parent) break;
    out.push(parent);
    cur = parent.parentId;
  }
  return out;
}

/** 0 for a top-level row. Unbounded — `spec.md` §1.3 sets no depth limit. */
export function depthOf(rows: Row[], id: RowId): number {
  return ancestorsOf(rows, id).length;
}

/**
 * `depthOf` for EVERY row, in one pass — the same answer per id.
 *
 * ⚠⚠ **`depthOf` builds a map of the whole sheet on every call**, so an exporter writing an
 * outline level per row was quadratic — 6 s of a 7 s XLSX export at 5,000 rows (2026-10-02).
 * ⚠ Same rules as `ancestorsOf`: a parent this sheet does not hold ends the chain, and with
 * duplicate ids the LAST row holding one is the one consulted (that is what `new Map` keeps).
 */
export function depthIndex(rows: readonly Row[]): Map<RowId, number> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const depth = new Map<RowId, number>();
  const chain: RowId[] = [];
  for (const row of rows) {
    if (depth.has(row.id)) continue;
    // Walk up to a row whose depth is known (or to the top), then unwind.
    chain.length = 0;
    let id: RowId = row.id;
    let base = -1;
    for (;;) {
      chain.push(id);
      const parentId = byId.get(id)?.parentId ?? null;
      const parent = parentId ? byId.get(parentId) : undefined;
      // ⚠ The length guard only matters for a parent CYCLE, which no edit path can make —
      // `depthOf` would never return on one; this stops rather than filling memory.
      if (!parent || chain.length > rows.length) break;
      const known = depth.get(parent.id);
      if (known !== undefined) {
        base = known;
        break;
      }
      id = parent.id;
    }
    for (let i = chain.length - 1; i >= 0; i--) depth.set(chain[i]!, ++base);
  }
  return depth;
}

/**
 * `1.2.3`-style WBS code — `spec.md` §1.3. Regenerated on reorder; never stored,
 * because storing it would make it a second source of truth for position.
 */
export function wbsCodes(rows: Row[], prefix = ""): Map<RowId, string> {
  const out = new Map<RowId, string>();
  const kids = childrenIndex(rows);
  const walk = (parentId: RowId | null, path: string) => {
    (kids.get(parentId) ?? []).forEach((row, i) => {
      const code = path ? `${path}.${i + 1}` : `${prefix}${i + 1}`;
      out.set(row.id, code);
      walk(row.id, code);
    });
  };
  walk(null, "");
  return out;
}

export function cell(row: Row, columnId: ColumnId): CellValue {
  return row.cells[columnId] ?? null;
}

/**
 * §12.6's collapse-to-level, as a set of rows to collapse.
 *
 * **Level N shows outline depths 0 … N−1.** Level 1 is the top level alone —
 * §12.6's "twelve summary bars of the same programme the site sees four hundred
 * rows of", which is what every scheduler already means by "outline level 1".
 * So the rows to collapse are the ones AT depth N−1: collapsing them hides
 * their subtrees and leaves them drawn as spans.
 *
 * ⚠⚠ **Extracted from `output/plot.ts`'s `rowsFor` so the VIEW and the PAGE
 * cannot disagree about what "level 2" means.** It was the plot's private
 * definition, and §6.8's *View ▸ Collapse to level* was greyed with no action
 * behind it — so the only implementation lived where only the plotter could
 * reach it. A second copy in the view is how a printed outline and the one on
 * screen come to differ by a level.
 *
 * ⚠ Leaves at or below the cut are included, exactly as the plot has always
 * done. `arrange` finds nothing to hide under them, so it costs nothing — and
 * matching the plot matters more than a tidier set.
 */
export function collapsedForLevel(rows: Row[], level: number): Set<RowId> {
  const collapsed = new Set<RowId>();
  const cut = Math.max(1, level) - 1;
  const depthOf = new Map<RowId, number>();
  for (const row of rows) {
    const d = row.parentId ? (depthOf.get(row.parentId) ?? 0) + 1 : 0;
    depthOf.set(row.id, d);
    if (d >= cut) collapsed.add(row.id);
  }
  return collapsed;
}
