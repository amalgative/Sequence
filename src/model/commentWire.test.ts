/**
 * §13.1's comment ops — `plan.md` D18's merge model, as tests.
 *
 * ⚠ **The entity keys are the decision, so they are what these pin.** D18's claim is
 * that choosing the right granularity removes the need for any set CRDT: if a key is
 * ever widened — reactions folded back into one map, resolve folded into the body —
 * concurrent actions start eating each other, and nothing else in the system would
 * notice. These tests are the alarm.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CommentOpSchema,
  COMMENT_WIRE_SCHEMA_MAJOR,
  commentEntityKey,
  validateCommentOp,
  type CommentOp,
} from "./commentWire";

const stamp = (author: string, ts = 1) => ({ ts, author });
const SHEET = "sht_1";

const react = (emoji: string, actor: string, on = true): CommentOp =>
  CommentOpSchema.parse({ kind: "react", commentId: "cmt_1", stamp: stamp(actor), emoji, actor, on });

test("⚠⚠ two people reacting with DIFFERENT emoji are different entities — never a conflict", () => {
  // The case whole-comment LWW loses, and the reason D18 keys a reaction by emoji
  // AND actor. If these two keys are ever equal, one of the reactions disappears.
  const a = commentEntityKey(SHEET, react("👍", "ann@x"));
  const b = commentEntityKey(SHEET, react("🎉", "bob@x"));
  assert.notDeepEqual(a, b, "two different reactions collapsed onto one entity");
});

test("⚠⚠ two people reacting with the SAME emoji are still different entities", () => {
  // One 👍 each is two reactions, not a race. Keyed by emoji alone they would race
  // and the count would flicker between 1 and 2 depending on packet order.
  const a = commentEntityKey(SHEET, react("👍", "ann@x"));
  const b = commentEntityKey(SHEET, react("👍", "bob@x"));
  assert.notDeepEqual(a, b, "one person's reaction would overwrite another's");
});

test("the SAME person toggling the SAME emoji IS one entity — the case LWW is good at", () => {
  const on = commentEntityKey(SHEET, react("👍", "ann@x", true));
  const off = commentEntityKey(SHEET, react("👍", "ann@x", false));
  assert.deepEqual(on, off, "a toggle by one person must resolve as one entity");
});

test("⚠ resolve, delete and the body are SEPARATE entities", () => {
  const body = commentEntityKey(SHEET, CommentOpSchema.parse({
    kind: "edit", commentId: "cmt_1", stamp: stamp("ann@x"), body: "x", editedAt: 5,
  }));
  const resolved = commentEntityKey(SHEET, CommentOpSchema.parse({
    kind: "resolve", commentId: "cmt_1", stamp: stamp("bob@x"), resolved: true, at: 5, by: "bob@x",
  }));
  const deleted = commentEntityKey(SHEET, CommentOpSchema.parse({
    kind: "delete", commentId: "cmt_1", stamp: stamp("ann@x"), at: 6,
  }));
  // Resolving a thread must not revert somebody's concurrent edit, and vice versa.
  assert.notDeepEqual(body, resolved, "resolving would clobber an edit");
  assert.notDeepEqual(body, deleted, "deleting and editing would race on one entity");
  assert.notDeepEqual(resolved, deleted);
});

test("⚠ a post and an edit share ONE entity — an edit supersedes the posted body", () => {
  // Given their own keys, a late-arriving `post` would reinstate the original wording
  // over a newer edit.
  const post = commentEntityKey(SHEET, CommentOpSchema.parse({
    kind: "post", commentId: "cmt_1", stamp: stamp("ann@x"), rowId: "row_1", author: "ann@x", at: 1, body: "first",
  }));
  const edit = commentEntityKey(SHEET, CommentOpSchema.parse({
    kind: "edit", commentId: "cmt_1", stamp: stamp("ann@x", 2), body: "second", editedAt: 2,
  }));
  assert.deepEqual(post, edit, "a replayed post could overwrite a newer edit");
});

test("⚠ the entity id spelling is pinned — it is duplicated across the seam", () => {
  // `../CLAUDE.md` carries this warning for `sheet.ts`'s `entityKey`: if the two
  // sides' spellings diverge, the same reaction is two entities across the boundary
  // and a toggle that should have raced applies twice. Byte-identical, separators
  // included — so the exact strings are asserted, not merely their distinctness.
  assert.deepEqual(commentEntityKey(SHEET, react("👍", "ann@x")), {
    scope: "sht_1",
    id: "cmt_1:reaction:👍:ann@x",
  });
  assert.deepEqual(
    commentEntityKey(SHEET, CommentOpSchema.parse({
      kind: "delete", commentId: "cmt_1", stamp: stamp("ann@x"), at: 1,
    })),
    { scope: "sht_1", id: "cmt_1:deleted" },
  );
});

test("§13.1's delete-own is asked of the op, and a tombstone cannot be edited", () => {
  const edit = CommentOpSchema.parse({
    kind: "edit", commentId: "cmt_1", stamp: stamp("bob@x"), body: "x", editedAt: 5,
  });
  assert.deepEqual(validateCommentOp(edit, { author: "ann@x", deletedAt: null }), {
    ok: false,
    reason: "not-author",
  });
  assert.deepEqual(validateCommentOp(edit, { author: "bob@x", deletedAt: 9 }), {
    ok: false,
    reason: "edits-a-tombstone",
  });
  // The control: bob editing bob's live comment is fine, or the two above would pass
  // against a function that refuses everything.
  assert.deepEqual(validateCommentOp(edit, { author: "bob@x", deletedAt: null }), { ok: true });
});

test("⚠ reacting to somebody ELSE's comment is allowed — that is what a reaction is", () => {
  assert.deepEqual(validateCommentOp(react("👍", "bob@x"), { author: "ann@x", deletedAt: null }), {
    ok: true,
  });
});

test("an unknown op kind is refused rather than passed through", () => {
  assert.equal(CommentOpSchema.safeParse({ kind: "nope", commentId: "c", stamp: stamp("a") }).success, false);
  // ...and a known kind missing its stamp, since the server keys ordering off it.
  assert.equal(CommentOpSchema.safeParse({ kind: "delete", commentId: "c", at: 1 }).success, false);
  assert.equal(COMMENT_WIRE_SCHEMA_MAJOR, 1);
});
