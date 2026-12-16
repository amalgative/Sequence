/**
 * Comments store ↔ room — §13.1, `plan.md` D18.
 *
 * ⚠ The interesting claim here is not "an op is applied" — `commentsStore.test.ts`
 * covers that. It is **which programme an op is allowed to reach**, which is the
 * inbound half of the bug found on 2026-08-01: `sheetStore.open()` and
 * `commentsStore.load()` both replace their state wholesale and neither knows
 * anything about collaboration.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createCommentBridge } from "./commentBridge";
import { appendMention, formatMentionToken, mentionsIn } from "../model/comment";
import { useCommentsStore } from "../state/commentsStore";
import type { CommentIntent, CommentOp } from "../model/commentWire";

const AT = 1_800_000_000_000;

const post = (id: string): CommentOp => ({
  kind: "post",
  commentId: id,
  stamp: { ts: 1, author: "sam" },
  rowId: "row_9",
  parentId: null,
  author: "sam@x",
  at: AT,
  body: "from the shared room",
});

/** A transport stand-in — only `comments.local` is reached from here. */
function fakeTransport() {
  const sent: CommentIntent[] = [];
  return { sent, transport: { comments: { local: (op: CommentIntent) => void sent.push(op) } } };
}

test("⚠⚠ a colleague's comment is REFUSED once the store holds a different programme", () => {
  useCommentsStore.getState().clear();
  const bridge = createCommentBridge(useCommentsStore, () => false);
  bridge.apply(post("cmt_room"));
  assert.deepEqual(
    useCommentsStore.getState().comments,
    [],
    "a colleague's comment was written into the file the user had opened, and would be saved into it",
  );
});

test("⚠ THE CONTROL — it IS applied while the connected programme is still open", () => {
  // Without this, a guard that always refused would pass the test above and break
  // collaboration entirely.
  useCommentsStore.getState().clear();
  const bridge = createCommentBridge(useCommentsStore, () => true);
  bridge.apply(post("cmt_room"));
  assert.equal(useCommentsStore.getState().comments.length, 1);
  assert.equal(useCommentsStore.getState().comments[0]!.body, "from the shared room");
});

test("attach wires the emitter, and the teardown clears it", () => {
  useCommentsStore.getState().clear();
  const { sent, transport } = fakeTransport();
  const bridge = createCommentBridge(useCommentsStore, () => true);
  const detach = bridge.attach(transport as never);

  useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "mine", at: AT });
  assert.equal(sent.length, 1, "a local comment did not reach the transport");
  assert.equal(sent[0]!.kind, "post");

  detach();
  useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "after", at: AT + 1 });
  assert.equal(
    sent.length,
    1,
    "a detached emitter kept pushing into a dead transport — a queue nothing will drain",
  );
});

test("formatMentionToken & appendMention produce clean @handle and @email@domain tokens over comment.ops", () => {
  assert.equal(formatMentionToken("alex"), "@alex");
  assert.equal(formatMentionToken("@@alice@example.com."), "@alice@example.com");
  assert.equal(formatMentionToken("ann#site2"), "@ann#site2");
  assert.equal(formatMentionToken("  invalid with space "), "");

  let draft = "";
  draft = appendMention(draft, "alex");
  draft = appendMention(draft, "alice@example.com");
  assert.equal(draft, "@alex @alice@example.com ");

  useCommentsStore.getState().clear();
  const { sent, transport } = fakeTransport();
  const bridge = createCommentBridge(useCommentsStore, () => true);
  const detach = bridge.attach(transport as never);
  useCommentsStore.getState().add({
    sheetId: "sht_test",
    rowId: "row_1",
    author: "bob@example.com",
    body: `${draft}please review`,
    at: AT,
  });
  detach();

  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.kind, "post");
  if (sent[0]!.kind === "post") {
    assert.deepEqual(mentionsIn(sent[0]!.body), ["alex", "alice@example.com"]);
  }
});
