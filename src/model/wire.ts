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
export const WIRE_SCHEMA_VERSION = "1.4.0";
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

/**
 * Set or clear one person's own calendar on this sheet — §4.1's resource calendar (0.6.5, wire
 * 1.1.0). The LWW entity is `(sheetId, "resourceCalendar", resourceId)`: a person's calendar is ONE
 * value, written whole, for `setProjectCalendar`'s reason — a week, hours and leave set at different
 * moments by different people could otherwise combine into a calendar nobody wrote.
 *
 * ⚠ `value` is PASSED THROUGH, like a cell's: the receiving client parses it through
 * `ResourceCalendarSchema` and drops (and reports) what does not parse. `null` removes the calendar.
 *
 * ⚠⚠ **A minor bump, and the servers repo must vendor this kind before it relays one.** A server
 * that predates it refuses a frame holding it as a bad message, so the transport sends these in a
 * frame of their OWN (`transport.ts`) — an older server then loses the calendar change and nothing
 * else, and every cell and row in the same session still lands.
 */
export const ResourceCalendarOpSchema = z
  .object({
    kind: z.literal("resourceCalendar"),
    sheetId: z.string().min(1),
    resourceId: z.string().min(1),
    value: z.record(z.unknown()).nullable(),
    ...StampSchema.shape,
  })
  .strict();
export type ResourceCalendarOp = z.infer<typeof ResourceCalendarOpSchema>;

/**
 * Set or clear a recurring task's pattern — 0.6.5's recurring tasks, wire 1.2.0. The LWW entity is
 * `(sheetId, "recurrence", rowId)`, `rowId` being the recurring task's SUMMARY row: the pattern and
 * its list of occurrence rows are ONE value, written whole, so two people editing the pattern at once
 * cannot combine into a rhythm neither chose.
 *
 * ⚠ The occurrence ROWS are not in here. They are ordinary rows and cells and travel as `row` and
 * `cell` ops in the same commit, before this one — so a peer that cannot read this kind still gets
 * every occurrence on its date and loses only the ability to edit the pattern.
 *
 * ⚠ `value` is PASSED THROUGH, parsed by the receiver through `RecurrenceSchema`; `null` means the
 * task stopped repeating (or was deleted). ⚠⚠ A minor bump, and like `resourceCalendar` the servers
 * repo must vendor the kind before it relays one; the transport sends it in a frame of its OWN.
 */
export const RecurrenceOpSchema = z
  .object({
    kind: z.literal("recurrence"),
    sheetId: z.string().min(1),
    rowId: z.string().min(1),
    value: z.record(z.unknown()).nullable(),
    ...StampSchema.shape,
  })
  .strict();
export type RecurrenceOp = z.infer<typeof RecurrenceOpSchema>;

/**
 * Add, change, move or delete one column — 0.6.5's live column sync, wire 1.3.0. The LWW entity is
 * `(sheetId, "column", columnId)`: a column's definition is ONE value, written whole, for
 * `resourceCalendar`'s reason — a rename and a retype made at once by two people could otherwise
 * combine into a column neither of them described.
 *
 * ⚠ `value` is the column's SHARED definition, PASSED THROUGH: everything `ColumnSchema` holds except
 * `id` (it is `columnId`) and the two fields that are each person's own way of looking — `width` and
 * `hidden` (`model/columnSync.ts` says why). The receiver parses it through `ColumnSchema` and drops
 * (and reports) what does not parse. `null` means the column was DELETED, and the room keeps the
 * `null` as the winner so a late, older add cannot bring the column back.
 *
 * ⚠ `after` is where the column sits: the id of the column before it, `null` for first, ABSENT for
 * "no position" — what the room sends when the column before it is one this reader may not know
 * about. It is part of the whole value, so a rename carries the column's place as well: under
 * last-writer-wins a newer rename and an older move must resolve to ONE column on every screen, not
 * to the rename's name in the move's place on some and the old place on others.
 *
 * ⚠⚠ **A column must arrive BEFORE the cells written to it**, so the transport sends these in a frame
 * of their own AHEAD of the commit's rows and cells (`transport.ts`). A cell that does arrive first is
 * not lost — `applyRemoteCells` stores a value by column id whether or not the column is known, and it
 * shows the moment the column lands — but the order is the contract.
 *
 * ⚠⚠ A minor bump, and like `resourceCalendar` the servers repo must vendor the kind before it relays
 * one: a server or a peer that predates it refuses the WHOLE frame holding it, which is why that frame
 * holds nothing else.
 *
 * ⚠ **Engine columns are not created or deleted from the room** (`validateColumnOp`) — A5's rule,
 * carried from values to definitions.
 */
export const ColumnOpSchema = z
  .object({
    kind: z.literal("column"),
    sheetId: z.string().min(1),
    columnId: z.string().min(1),
    value: z.record(z.unknown()).nullable(),
    after: z.string().min(1).nullable().optional(),
    ...StampSchema.shape,
  })
  .strict();
export type ColumnOp = z.infer<typeof ColumnOpSchema>;

/**
 * Share, update or stop sharing one PART of a scenario — 0.6.6's shared scenarios, wire 1.4.0. The LWW
 * entity is `(sheetId, "scenario", scenarioId:part)`.
 *
 * ⚠⚠ **A scenario travels in parts** (`model/scenarioShare.ts` says why at length): part 0 is the
 * header — name, note, columns, settings, patterns, who shared it and the `rev` of every row part —
 * and parts 1…n carry the rows. Each part is ONE value written whole, raced by last-writer-wins, and a
 * receiver shows a version only when the header and every part it names have arrived at the revs it
 * names. A part is never larger than `SCENARIO_OP_MAX_BYTES`, so no frame holding one can reach the
 * room's 512 KiB limit — which the room enforces by CLOSING the connection.
 *
 * ⚠ `value` is PASSED THROUGH, like a column's: the receiver parses the header and the parts and
 * drops (and reports) what does not parse. A `null` header means the scenario is NO LONGER SHARED, and
 * the room keeps it as the winner so a joiner learns it and an older share arriving late cannot bring
 * it back; `null` parts are the rows of an unshared or shortened scenario, cleared so the room does
 * not keep them.
 *
 * ⚠⚠ **Who may write it.** Only the person who shared it (the room checks the connection's identity
 * against the header's `sharedBy`, refusing `not-sharer`), only someone who may write the live
 * schedule (`role`), and only a FULL member — rows and columns both unrestricted. A scenario is a copy
 * of every row and column, so a reader narrowed by either is never sent one, by any path (§14.2).
 *
 * ⚠⚠ A minor bump, and like `column` the servers repo must vendor the kind before it relays one; the
 * transport sends each in a frame of its OWN, after everything else in the batch.
 */
export const ScenarioOpSchema = z
  .object({
    kind: z.literal("scenario"),
    sheetId: z.string().min(1),
    scenarioId: z.string().min(1),
    part: z.number().int().nonnegative(),
    value: z.record(z.unknown()).nullable(),
    ...StampSchema.shape,
  })
  .strict();
export type ScenarioOp = z.infer<typeof ScenarioOpSchema>;

export const SheetOpSchema = z.discriminatedUnion("kind", [
  CellOpSchema,
  RowOpSchema,
  RowDeleteOpSchema,
  ResourceCalendarOpSchema,
  RecurrenceOpSchema,
  ColumnOpSchema,
  ScenarioOpSchema,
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
  if (op.kind === "resourceCalendar") return { scope: op.sheetId, id: `resourceCalendar:${op.resourceId}` };
  if (op.kind === "recurrence") return { scope: op.sheetId, id: `recurrence:${op.rowId}` };
  if (op.kind === "column") return { scope: op.sheetId, id: `column:${op.columnId}` };
  if (op.kind === "scenario") return { scope: op.sheetId, id: `scenario:${op.scenarioId}:${op.part}` };
  return op.kind === "cell"
    ? { scope: op.sheetId, id: `${op.rowId}:${op.columnId}` }
    : { scope: op.sheetId, id: op.rowId };
}

export type OpRefusal =
  | { ok: true }
  | { ok: false; reason: "unknown-column" | "derived-column" | "unknown-row" | "system-column" };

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
 * A5 for column DEFINITIONS (wire 1.3.0): the engine's columns are not the room's to make or unmake.
 *
 * ⚠ **Refused: deleting a column that is a system column here, creating one, turning a column into
 * one (or one into an ordinary column), and retyping one.** A system column is put on a sheet by the
 * engine — `reconcileSystemColumns` mints it, with a FRESH id, on every client that opens a file
 * missing it — so two clients can hold the same role under different ids. A remote "create" would give
 * this sheet two Start columns; a remote delete would take away a column the engine reads. The role
 * is decided where the schedule is, never by whoever wrote last.
 *
 * ⚠ **Allowed: moving or renaming an existing system column**, with the same role and type on both
 * sides. Where a column sits is an authored decision about the sheet even when the engine fills it,
 * and §2.3 lets system columns be "hidden and reordered". Its VALUES stay A5's (`validateCellOp`).
 *
 * ⚠ It reads `value.system` without parsing the rest: the gate must answer for a value the receiver
 * would then fail to parse, or an op naming a system role would be reported as unreadable when what
 * it is, is refused.
 */
export function validateColumnOp(
  op: Pick<ColumnOp, "columnId" | "value">,
  columns: readonly Pick<Column, "id" | "system" | "type">[],
): OpRefusal {
  const local = columns.find((c) => c.id === op.columnId);
  if (op.value === null) {
    return local?.system ? { ok: false, reason: "system-column" } : { ok: true };
  }
  const role = typeof op.value.system === "string" ? op.value.system : undefined;
  if (!local) return role ? { ok: false, reason: "system-column" } : { ok: true };
  if ((local.system ?? undefined) !== role) return { ok: false, reason: "system-column" };
  if (role && op.value.type !== local.type) return { ok: false, reason: "system-column" };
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
    if (op.kind !== "cell" && op.kind !== "column") {
      accepted.push(op);
      continue;
    }
    const v = op.kind === "cell" ? validateCellOp(op, columns) : validateColumnOp(op, columns);
    if (v.ok) accepted.push(op);
    else refused.push({ op, reason: v.reason });
  }
  return { accepted, refused };
}
