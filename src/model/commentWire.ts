/**
 * §13.1's comments on the wire — `plan.md` D18, `docs/hosting.md`.
 *
 * **This repo owns it; the servers repo vendors it**, on `wire.ts`'s discipline and
 * for `wire.ts`'s reason: the product authors what a comment IS, the server validates
 * the invariants and passes the words through untouched. When it lands over there as
 * `packages/protocol/src/comment.ts` the workspace `CLAUDE.md` gains a **SEVENTH**
 * vendored schema.
 *
 * ⚠ **Authorship direction is NOT merge order, and conflating them breaks a room.**
 * The schema starts here because Sequence owns it. The *shipping* order is the other
 * way round — **servers first** — because `SheetOp` is a discriminated union that the
 * server validates: a Sequence build that emitted comment ops at a server which does
 * not know them would have every one REFUSED, not ignored. That is the §14.3 / §4a
 * shape, not §13.1's mention-grant shape, and the difference is whether this half is
 * inert alone. It is not.
 *
 * ## ⚠⚠ D18 — the merge model, which is the whole reason this file needed care
 *
 * A comment is not a cell, and whole-object last-writer-wins is wrong for it. §13.1
 * gives a comment five independent mutations — edit, resolve/unresolve, react,
 * delete, and reply — and LWW over the whole object loses every concurrent pair of
 * them: two people adding different emoji, or one resolving while another edits, and
 * the later packet silently erases the earlier person's action.
 *
 * **The fix is not a cleverer merge, it is a better ENTITY KEY** — exactly the move
 * `wire.ts` already made when it decided "a cell is its own LWW entity, with the ROW
 * as the tombstone unit". Each op below names the smallest thing it actually
 * changes, so ordinary concurrent edits stop being conflicts at all:
 *
 * | Op | Entity | Why |
 * |---|---|---|
 * | `post` | the comment id | Immutable once written. A second post of the same id is the same fact. |
 * | `edit` | the comment id | LWW is right: only the author may edit (§13.1), so a genuine race is one person on two devices. |
 * | `resolve` | `<id>:resolved` | Separate from the body, so resolving a thread cannot revert somebody's edit. |
 * | `react` | `<id>:reaction:<emoji>:<actor>` | **The one that matters.** |
 * | `delete` | `<id>:deleted` | Monotonic, never unset. |
 *
 * ⚠⚠ **A reaction is keyed by emoji AND actor, and that is what dissolves the
 * problem.** Reactions are the only part of a comment several people mutate at once,
 * and as one `reactions` map under LWW they are unmergeable — two people adding 👍
 * and 🎉 concurrently produce one map, and one of them is gone. Keyed per person per
 * emoji, those are two different entities that never race, and the only thing LWW
 * decides is the case it is actually good at: the SAME person toggling the SAME emoji
 * twice. No set CRDT, no add-wins rule, no tie-break — the granularity does it.
 *
 * ⚠ **A delete is monotonic and beats a concurrent edit.** §13.1 already says a
 * tombstone cannot be edited, so a late edit arriving after a delete must not
 * resurrect the body. LWW on `<id>:deleted` with "once true, always true" is the
 * whole rule, and it is why the delete is its own entity rather than a field on the
 * edit.
 *
 * ⚠ **The BODY is passed through, never interpreted** — `sheet.ts`'s cell-value
 * discipline. The server validates that an op names a comment, a room and an author
 * and carries a stamp. What somebody wrote is not the server's business, and a server
 * that parsed bodies would be one feature request away from indexing them.
 */

import { z } from "zod";
import { StampSchema } from "./wire";

/**
 * ⚠ Its own version, NOT `wire.ts`'s.
 *
 * Comments are a separate room concern with a separate lifetime: a build may
 * understand cell ops and not comment ops, which is exactly the state the family will
 * be in between the servers half landing and this one. Folding them into
 * `WIRE_SCHEMA_VERSION` would make every comment change lock out clients over a
 * feature they do not use — the mistake `../CLAUDE.md` records against the handshake
 * gate, where the editor's markup `SCHEMA_VERSION` locks out Sequence clients.
 */
export const COMMENT_WIRE_SCHEMA_VERSION = "1.0.0";
export const COMMENT_WIRE_SCHEMA_MAJOR = 1;

const base = { commentId: z.string().min(1), stamp: StampSchema };

/** A new comment, or a reply. ⚠ Immutable: everything mutable has its own op. */
export const CommentPostOpSchema = z
  .object({
    kind: z.literal("post"),
    ...base,
    /** The row, or `null` for §13.1's sheet-level conversation. */
    rowId: z.string().min(1).nullable(),
    parentId: z.string().min(1).nullable().default(null),
    author: z.string().min(1),
    at: z.number().int().nonnegative(),
    /** ⚠ Passed through. The server never reads this. */
    body: z.string(),
  })
  .strict();

export const CommentEditOpSchema = z
  .object({ kind: z.literal("edit"), ...base, body: z.string(), editedAt: z.number().int().nonnegative() })
  .strict();

export const CommentResolveOpSchema = z
  .object({
    kind: z.literal("resolve"),
    ...base,
    resolved: z.boolean(),
    at: z.number().int().nonnegative(),
    by: z.string().min(1),
  })
  .strict();

export const CommentReactOpSchema = z
  .object({
    kind: z.literal("react"),
    ...base,
    emoji: z.string().min(1),
    actor: z.string().min(1),
    /** ⚠ On or off, not a toggle. A toggle is not idempotent, and a replayed toggle flips. */
    on: z.boolean(),
  })
  .strict();

export const CommentDeleteOpSchema = z
  .object({ kind: z.literal("delete"), ...base, at: z.number().int().nonnegative() })
  .strict();

export const CommentOpSchema = z.discriminatedUnion("kind", [
  CommentPostOpSchema,
  CommentEditOpSchema,
  CommentResolveOpSchema,
  CommentReactOpSchema,
  CommentDeleteOpSchema,
]);
export type CommentOp = z.infer<typeof CommentOpSchema>;

/**
 * An op with no stamp yet — what a *surface* knows and the sync client completes.
 *
 * ⚠ **It lives here rather than in `sync/` because the store produces one**, and
 * `plan.md` §5 has the store depending on `model` while `sync` depends on both. A
 * type owned by `sync/` would make the store import the layer that owns the socket,
 * which is the dependency this product keeps deliberately pointed the other way.
 *
 * ⚠ **Stamping is the sync client's job alone.** A store that minted its own `ts`
 * would be a second Lamport clock, and two clocks in one process is the silent
 * ordering bug `lww.ts` spends its header warning about.
 *
 * ⚠ Distributive, so each member keeps its own `kind` literal — a plain
 * `Omit<CommentOp, "stamp">` would collapse the union into one wide object and lose
 * the discrimination every switch here relies on.
 */
type Unstamped<T> = T extends unknown ? Omit<T, "stamp"> : never;
export type CommentIntent = Unstamped<CommentOp>;

/**
 * The LWW entity key for a comment op — what `LwwCollection` is keyed by.
 *
 * ⚠⚠ **DUPLICATED on both sides of the seam and it must stay BYTE-IDENTICAL,
 * separators included.** `../CLAUDE.md` records the same warning against `sheet.ts`'s
 * `entityKey`, and the failure is identical: if the two spellings diverge, the same
 * reaction is two different entities across the boundary and a toggle that should
 * have raced applies twice.
 *
 * ⚠ `scope` is the ROOM's sheet id, matching `sheet.ts` — narrowing (§14.2) is done
 * per sheet, and a comment on a row a reader cannot see must be droppable by the same
 * machinery that drops the row.
 */
export function commentEntityKey(sheetId: string, op: CommentOp): { scope: string; id: string } {
  switch (op.kind) {
    case "post":
    case "edit":
      // ⚠ The SAME entity on purpose: an edit supersedes the posted body, and giving
      // the edit its own key would let a late-arriving post overwrite a newer edit.
      return { scope: sheetId, id: op.commentId };
    case "resolve":
      return { scope: sheetId, id: `${op.commentId}:resolved` };
    case "react":
      return { scope: sheetId, id: `${op.commentId}:reaction:${op.emoji}:${op.actor}` };
    case "delete":
      return { scope: sheetId, id: `${op.commentId}:deleted` };
  }
}

export type CommentRefusal =
  | { ok: true }
  | { ok: false; reason: "not-author" | "edits-a-tombstone" };

/**
 * §13.1's "edit, delete-**own**", asked of the op rather than of the surface.
 *
 * ⚠ **This is the CLIENT's copy and it is not the enforcement.** Invariant 6: a
 * client-side check is a UI convenience wearing a permission's clothes, and the
 * server must ask the same question of every op it accepts. It lives here so the
 * panel, the store, the agent registry and the server all read one function rather
 * than four opinions — the reason `validateCellOp` sits beside its op too.
 *
 * ⚠ A reaction is deliberately NOT own-only: reacting to somebody else's comment is
 * the entire point of a reaction.
 */
export function validateCommentOp(
  op: CommentOp,
  existing: { author: string; deletedAt: number | null } | undefined,
): CommentRefusal {
  if (op.kind === "post" || op.kind === "react" || op.kind === "resolve") return { ok: true };
  if (!existing) return { ok: true };
  if (existing.deletedAt !== null) return { ok: false, reason: "edits-a-tombstone" };
  if (existing.author !== op.stamp.author) return { ok: false, reason: "not-author" };
  return { ok: true };
}
