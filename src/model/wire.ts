/**
 * Sequence's sync wire schema — `docs/hosting.md` §2.1–§2.3, `plan.md` A5/A6,
 * `spec.md` §13.3. ROADMAP 4.2.
 *
 * **This repo owns it; the servers repo vendors it.** Same discipline
 * `packages/protocol/markup.ts` has with the editor: validate the shared
 * invariants, pass the payload through, and carry a `SCHEMA_VERSION` that is
 * bumped when a change would make an old and a new client disagree about what
 * an op MEANS. ⚠ When this lands in the servers repo, the workspace `CLAUDE.md`
 * gains a second instance of the schema-vendoring coupling — §2.2 says so.
 *
 * ## The two decisions, already made rather than reopened here
 *
 * ⚠ **A cell is its own LWW entity, with the ROW as the tombstone unit**
 * (§2.1). §13.3 promises that "concurrent edits to different cells apply live
 * to everyone", so two people editing different columns of one row must not
 * conflict — which per-row entities could not deliver. Deletion is still a row
 * operation, because deleting half a row is not a thing anyone means.
 *
 * ⚠ **Only authored fields replicate** (A5, invariant 2). Every derived value —
 * auto dates, float, criticality, rollups, formula results — is recomputed
 * locally and never transmitted. This is not a convention: `validateCellOp`
 * REFUSES an op that names a derived column, because two clients that merely
 * recalculated at different moments would otherwise fight over the same date
 * under last-writer-wins, and the engine's purity (A3) would stop being
 * load-bearing.
 */

import { z } from "zod";
import { isDerivedColumn } from "./column";
import type { Column } from "./index";

/**
 * ⚠ Bump the MAJOR when the meaning of an op changes incompatibly — not when a
 * cell VALUE gains a shape, which is passthrough by design.
 */
export const WIRE_SCHEMA_VERSION = "1.0.0";
export const WIRE_SCHEMA_MAJOR = 1;

/**
 * The Lamport stamp, identical in shape to the servers repo's `StampSchema`.
 *
 * ⚠ `ts` is a Lamport timestamp, never wall-clock: it is causal and
 * clock-skew-proof, and ties break on `author` so two replicas resolve the same
 * way. That is A6's existing semantics, not a new one.
 */
export const StampSchema = z
  .object({
    ts: z.number().int().nonnegative(),
    author: z.string().min(1),
  })
  .strict();
export type Stamp = z.infer<typeof StampSchema>;

/**
 * A cell's value on the wire.
 *
 * ⚠ Deliberately loose, and it matches A15: "Rust owns the schema, TypeScript
 * owns the cell content as opaque JSON." The server validates that an op names
 * a sheet, a row and a column and carries a stamp — it does not police what a
 * currency cell contains. A server that parsed cell values would need a deploy
 * every time a column type gained a shape.
 */
export const WireValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.string()),
]);
export type WireValue = z.infer<typeof WireValueSchema>;

/** Write one cell. The LWW entity is `(sheetId, rowId, columnId)`. */
export const CellOpSchema = z
  .object({
    kind: z.literal("cell"),
    sheetId: z.string().min(1),
    rowId: z.string().min(1),
    columnId: z.string().min(1),
    value: WireValueSchema,
    ...StampSchema.shape,
  })
  .strict();
export type CellOp = z.infer<typeof CellOpSchema>;

/**
 * Create or re-parent a row — the structure §1.3 calls hierarchy.
 *
 * ⚠ `parentId` and `order` are AUTHORED, so they replicate. Depth is not: it is
 * derived from the parent chain (`arrange`), and a row that carried its own
 * depth would let two clients disagree about the outline while agreeing about
 * every parent.
 */
export const RowOpSchema = z
  .object({
    kind: z.literal("row"),
    sheetId: z.string().min(1),
    rowId: z.string().min(1),
    parentId: z.string().nullable().default(null),
    /** Sort key among siblings. Opaque; the server never interprets it. */
    order: z.string().min(1),
    ...StampSchema.shape,
  })
  .strict();
export type RowOp = z.infer<typeof RowOpSchema>;

/**
 * Delete a row — the tombstone unit (§2.1).
 *
 * ⚠ There is no cell delete. Clearing a cell is a `cell` op with a `null`
 * value, which is an EDIT and races like one; a tombstone is for a row that is
 * gone. Conflating the two is how "someone cleared a cell" and "someone deleted
 * the row" become indistinguishable in a history nobody can audit (§13.4).
 */
export const RowDeleteOpSchema = z
  .object({
    kind: z.literal("rowDelete"),
    sheetId: z.string().min(1),
    rowId: z.string().min(1),
    ...StampSchema.shape,
  })
  .strict();
export type RowDeleteOp = z.infer<typeof RowDeleteOpSchema>;

export const SheetOpSchema = z.discriminatedUnion("kind", [
  CellOpSchema,
  RowOpSchema,
  RowDeleteOpSchema,
]);
export type SheetOp = z.infer<typeof SheetOpSchema>;

/**
 * Where one person is working — `spec.md` §13.3, and the shape the collaboration
 * server was missing.
 *
 * ⚠ **This exists because the editor's presence is the wrong shape and must not
 * be bent into this one.** `packages/protocol/messages.ts` carries
 * `cursor: {x, y}` — a canvas point, because a markup lives at a coordinate. A
 * sheet cell lives at a row and a column, and there is no honest conversion
 * between the two. §2.6's presence filter has to answer "may this reader see that
 * ROW?", which a pair of numbers cannot be asked.
 *
 * ⚠ **An anchor, never a range** (§13.3). A range spanning rows a reader may not
 * see cannot be narrowed without either drawing a highlight over nothing or
 * revealing the sheet's extent, and §14.2's promise is that a recipient is never
 * told what to ignore.
 *
 * ⚠ **`rowId` and `columnId` are independently nullable, and all four
 * combinations are legitimate.** A cell is both. A whole-row selection is a row
 * with no column and a whole-column selection is a column with no row (§13.3 —
 * Sequence reports the axis the person selected, even though §3.1's `Shift+Space`
 * and `Ctrl+Space` leave the underlying active cell with both). Neither is a
 * position at all.
 *
 * ⚠ **That every combination is legitimate is the point, not a gap.** §13.3
 * requires narrowing to land on a state a reader already sees for innocent
 * reasons: withholding a column leaves a row alone, which is a row selection, and
 * withholding a row leaves nothing, which is somebody who clicked away from the
 * grid. A schema that refused one of these would make the redaction the only
 * explanation for it, which is the fact §14.2 is trying not to state.
 *
 * ⚠ **Narrowing happens on the SERVER and is not reimplemented here.** Invariant
 * 6, and the same rule `permissions.ts` opens with: a client-side filter is a UI
 * convenience wearing a permission's clothes. This module owns the *shape* and
 * `spec.md` §13.3 owns the *rule*; `sheetPermissions.ts` in the servers repo is
 * the only thing that applies it.
 *
 * ⚠ **No name and no colour here, deliberately.** The wire's existing `Presence`
 * already carries both for every product, and this is an ADDITIVE key beside them
 * (`plan.md` D6's discipline, the same one that put `sheet` on `RoomSnapshot`).
 * Repeating identity here would give a member two names that could disagree.
 */
export const SheetPresenceSchema = z
  .object({
    sheetId: z.string().min(1),
    /** The anchor row, or null — no row selected, or narrowed away. */
    rowId: z.string().min(1).nullable().default(null),
    /** The anchor column, or null — no column selected, or narrowed away. */
    columnId: z.string().min(1).nullable().default(null),
    /**
     * Is this person typing into the anchor?
     *
     * ⚠ Advisory, never a lock. §13.3 keeps last-write-wins and an honest banner
     * over a lock, so this exists only to make the overwrite rarer. ⚠ It travels
     * WITH the anchor: whatever narrowing withholds takes this with it, or
     * "somebody is typing on this row, in no cell you can see" discloses the
     * hidden column that §14.2 promised not to mention.
     */
    editing: z.boolean().default(false),
  })
  .strict();
export type SheetPresence = z.infer<typeof SheetPresenceSchema>;

/** The LWW entity key for an op — what `LwwCollection` is keyed by. */
export function entityKey(op: SheetOp): { scope: string; id: string } {
  return op.kind === "cell"
    ? { scope: op.sheetId, id: `${op.rowId}:${op.columnId}` }
    : { scope: op.sheetId, id: op.rowId };
}

export type OpRefusal =
  | { ok: true }
  | { ok: false; reason: "unknown-column" | "derived-column" | "unknown-row" };

/**
 * A5, enforced rather than assumed — `docs/hosting.md` §2.3.
 *
 * ⚠ **A cell op naming a DERIVED column is refused.** Start, Finish, Total
 * float, Critical, % Complete and §5.2's variances are computed by the engine
 * from the authored inputs; replicating one would mean two clients that
 * recalculated at different moments fighting over the same date under LWW, and
 * whoever's packet arrived second would "win" a value neither person typed.
 *
 * ⚠ It uses `isDerivedColumn` — the SAME function the grid uses to decide a
 * column is not editable. One answer to "is this the engine's to own", or the
 * screen and the wire will eventually disagree about a column.
 */
export function validateCellOp(op: CellOp, columns: Column[]): OpRefusal {
  const col = columns.find((c) => c.id === op.columnId);
  if (!col) return { ok: false, reason: "unknown-column" };
  if (isDerivedColumn(col)) return { ok: false, reason: "derived-column" };
  return { ok: true };
}

/**
 * Every op in a batch that may be applied, and every one that may not.
 *
 * ⚠ Reported in both directions rather than silently filtered (invariant 8).
 * A client whose op was dropped because it named a derived column has a bug,
 * and a server that swallowed it would leave that bug undiscoverable — the
 * author sees their edit vanish and nothing says why.
 */
export type RefusedOp = { op: SheetOp; reason: string };

export function partitionOps(
  ops: SheetOp[],
  columns: Column[],
): { accepted: SheetOp[]; refused: RefusedOp[] } {
  const accepted: SheetOp[] = [];
  const refused: { op: SheetOp; reason: string }[] = [];
  for (const op of ops) {
    if (op.kind !== "cell") {
      accepted.push(op);
      continue;
    }
    const v = validateCellOp(op, columns);
    if (v.ok) accepted.push(op);
    else refused.push({ op, reason: v.reason });
  }
  return { accepted, refused };
}
