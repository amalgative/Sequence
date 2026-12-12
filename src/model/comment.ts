/**
 * §13.1's comments — "threaded, per row, and a sheet-level conversation".
 *
 * Pure and clock-free like the rest of `model/`: every function here takes the time
 * and the actor as arguments, so a thread can be tested at any moment without
 * mocking anything.
 *
 * ## ⚠ What "delete" means, and why it is not a delete
 *
 * §13.1: "edit, delete-own. **Deleted comments leave a tombstone in the activity
 * log.**" So a deleted comment is *tombstoned*, not removed: the thread keeps its
 * shape, replies do not silently re-parent, and §13.4's log can say a comment was
 * deleted and by whom. ⚠ **The BODY goes; the record that it existed stays.** A
 * delete that erased the row from the log would let somebody remove their own words
 * from an audit, which is the one thing an audit is for.
 *
 * ## ⚠ Why comments survive a row moving between sheets
 *
 * §13.1's last line, and it is free rather than engineered: a comment names a
 * `rowId`, and invariant 7 says row identity is stable through reorder, indent,
 * sort, move between sheets, import and export. **Nothing here stores a position**,
 * so there is nothing to update when a row moves. The test asserting it exists to
 * catch a future change that starts caching one.
 */

import { z } from "zod";
import { idSchema } from "./ids";

export const CommentSchema = z
  .object({
    id: idSchema("comment"),
    /**
     * The row this belongs to, or `null` for §13.1's sheet-level conversation.
     *
     * ⚠ **`null` is a real value here, not "unset".** A sheet-level thread is a
     * first-class part of the clause — "threaded, per row, **and** a sheet-level
     * conversation" — so it must not be reachable only by omitting a field.
     */
    rowId: z.string().nullable(),
    /** The comment this replies to, or `null` for a thread root. §13.1 "threaded". */
    parentId: z.string().nullable().default(null),
    /**
     * ⚠ A DECLARED name, worth what `hello.identity` is worth — the same caveat
     * §13.4's history carries, and the surface must say so.
     */
    author: z.string(),
    at: z.number().int().nonnegative(),
    body: z.string(),
    /** Set when edited, so "(edited)" is answerable without diffing anything. */
    editedAt: z.number().int().nonnegative().nullable().default(null),
    /** §13.1 — resolve/unresolve, "resolved threads collapsed but retained". */
    resolvedAt: z.number().int().nonnegative().nullable().default(null),
    resolvedBy: z.string().nullable().default(null),
    /** ⚠ A tombstone: the body is cleared, the comment stays. See the header. */
    deletedAt: z.number().int().nonnegative().nullable().default(null),
    /** §13.1's reactions — emoji → who reacted. */
    reactions: z.record(z.string(), z.array(z.string())).default({}),
  })
  .strict();
export type Comment = z.infer<typeof CommentSchema>;

/**
 * §13.1's @mentions, as they appear in a body.
 *
 * ⚠ **A conservative pattern, deliberately.** It matches `@` followed by a name or
 * an email and stops at whitespace — it does not try to know who exists, because
 * the model has no directory and a mention of somebody unknown is still a mention
 * the author meant. Resolving it to a person is the caller's job.
 *
 * ⚠ **A trailing `.` or `,` is not part of a name.** "@ann." at the end of a
 * sentence is a mention of ann, and treating the stop as part of the address is how
 * a grant lands on nobody.
 */
export function mentionsIn(body: string): string[] {
  const found = body.match(/@[A-Za-z0-9._%+-]+(?:@[A-Za-z0-9.-]+)?/g) ?? [];
  const cleaned = found.map((m) => m.slice(1).replace(/[.,;:!?]+$/, "")).filter(Boolean);
  return [...new Set(cleaned)];
}

/** Roots of a row's (or the sheet's) conversation, oldest first. */
export function threadRoots(comments: Comment[], rowId: string | null): Comment[] {
  return comments
    .filter((c) => c.rowId === rowId && c.parentId === null)
    .sort((a, b) => a.at - b.at);
}

/** Replies to one comment, oldest first — a conversation reads downwards. */
export function repliesTo(comments: Comment[], parentId: string): Comment[] {
  return comments.filter((c) => c.parentId === parentId).sort((a, b) => a.at - b.at);
}

/**
 * ⚠ **A thread is resolved when its ROOT is**, not when every reply is.
 *
 * §13.1 says "resolved threads collapsed but retained" — the unit somebody resolves
 * is the conversation, and asking whether each reply is individually resolved would
 * make a thread flicker back open every time somebody added a line to it.
 */
export function isResolved(root: Comment): boolean {
  return root.resolvedAt !== null;
}

/**
 * §13.1 — "edit, delete-**own**".
 *
 * ⚠ **The check is here rather than in a store**, so every surface and the agent
 * registry ask the same question. ⚠ A deleted comment cannot be edited: editing a
 * tombstone would put words back under a deletion the log already recorded.
 */
export function canEdit(c: Comment, actor: string): boolean {
  return c.author === actor && c.deletedAt === null;
}

/**
 * ⚠ **Deleting is own-only too, and deliberately has no admin override here.**
 * §13.1 grants no such power, and a moderator who could remove somebody else's
 * words would need §14.1 to say so first. If that arrives, it arrives as a role
 * capability, not as a special case in this function.
 */
export function canDelete(c: Comment, actor: string): boolean {
  return c.author === actor && c.deletedAt === null;
}

/** Apply an edit. ⚠ Returns the SAME object when nothing may change, so callers cannot half-apply. */
export function editComment(c: Comment, actor: string, body: string, at: number): Comment {
  if (!canEdit(c, actor)) return c;
  return { ...c, body, editedAt: at };
}

/**
 * Tombstone a comment.
 *
 * ⚠ **The body is cleared and the comment stays.** Replies keep their parent, the
 * thread keeps its shape, and §13.4's log can still say who deleted what and when.
 * ⚠ Reactions go with the body: a row of thumbs-up under "(deleted)" is a reaction
 * to something nobody can read.
 */
export function deleteComment(c: Comment, actor: string, at: number): Comment {
  if (!canDelete(c, actor)) return c;
  return { ...c, body: "", reactions: {}, deletedAt: at };
}

/** §13.1's reactions. ⚠ One per person per emoji — a second click removes it. */
export function toggleReaction(c: Comment, actor: string, emoji: string): Comment {
  if (c.deletedAt !== null) return c;
  const who = c.reactions[emoji] ?? [];
  const next = who.includes(actor) ? who.filter((w) => w !== actor) : [...who, actor];
  const reactions = { ...c.reactions };
  // ⚠ An empty list is REMOVED rather than kept: an emoji with nobody behind it
  // would still render as a zero-count chip nobody can clear.
  if (next.length === 0) delete reactions[emoji];
  else reactions[emoji] = next;
  return { ...c, reactions };
}

/** §13.1 — resolve/unresolve, recorded with who did it. */
export function setResolved(c: Comment, actor: string, resolved: boolean, at: number): Comment {
  return resolved
    ? { ...c, resolvedAt: at, resolvedBy: actor }
    : { ...c, resolvedAt: null, resolvedBy: null };
}

/**
 * How many comments a row carries, for a badge.
 *
 * ⚠ **Tombstones are not counted.** "3 comments" that opens onto two and a
 * "(deleted)" is a count nobody can reconcile — the tombstone is for the record,
 * not for the tally.
 */
export function commentCount(comments: Comment[], rowId: string | null): number {
  return comments.filter((c) => c.rowId === rowId && c.deletedAt === null).length;
}
