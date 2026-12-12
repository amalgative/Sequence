/**
 * The comment sync client — §13.1, `plan.md` D18.
 *
 * ⚠ **These are convergence tests, not "does it call send".** D18's claim is that a
 * better entity key makes ordinary concurrent comment work stop being a conflict, and
 * the only way to check that claim is to interleave two clients and assert nobody's
 * action was lost.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { CommentSyncClient } from "./commentClient";
import { SheetSyncClient } from "./client";
import { Lamport } from "./lww";
import type { CommentOp } from "../model/commentWire";
import type { SheetOp } from "../model/wire";

const ROOM = "project:p1";

function make(author = "me", clock = new Lamport()) {
  const sent: CommentOp[] = [];
  const applied: CommentOp[] = [];
  const c = new CommentSyncClient({
    scope: ROOM,
    author,
    clock,
    send: (ops) => sent.push(...ops),
    apply: (op) => applied.push(op),
  });
  return { c, sent, applied, clock };
}

test("a local intent is stamped with the clock and this client's author, and sent", () => {
  const { c, sent } = make("ann");
  const op = c.local({ kind: "post", commentId: "cmt_1", rowId: "row_1", parentId: null, author: "ann@x", at: 5, body: "hi" });
  assert.equal(op.stamp.ts, 1);
  assert.equal(op.stamp.author, "ann");
  assert.deepEqual(sent, [op]);
});

test("⚠ a local op is NOT applied locally — the surface already wrote it", () => {
  const { c, applied } = make();
  c.local({ kind: "post", commentId: "cmt_1", rowId: null, parentId: null, author: "a@x", at: 1, body: "x" });
  assert.deepEqual(applied, [], "applying it here would be the echo the bridge exists to prevent");
});

test("a newer remote op wins and is applied", () => {
  const { c, applied } = make();
  const post: CommentOp = { kind: "post", commentId: "cmt_1", rowId: "row_1", parentId: null, author: "sam@x", at: 1, body: "first", stamp: { ts: 3, author: "sam" } };
  const edit: CommentOp = { kind: "edit", commentId: "cmt_1", body: "second", editedAt: 2, stamp: { ts: 4, author: "sam" } };
  const r = c.receive([post, edit]);
  assert.deepEqual(r.applied, [post, edit]);
  assert.deepEqual(r.stale, []);
  assert.equal(applied.length, 2);
});

test("an op that lost its race is reported stale and never applied", () => {
  const { c, applied } = make();
  const newer: CommentOp = { kind: "edit", commentId: "cmt_1", body: "new", editedAt: 9, stamp: { ts: 9, author: "sam" } };
  const older: CommentOp = { kind: "edit", commentId: "cmt_1", body: "old", editedAt: 2, stamp: { ts: 2, author: "sam" } };
  c.receive([newer]);
  const r = c.receive([older]);
  assert.deepEqual(r.stale, [older]);
  assert.deepEqual(r.applied, []);
  assert.equal(applied.length, 1, "a reconnect replays from `since`; a loser must not overwrite the winner");
});

/**
 * ⚠ **This asserts the reachable property, and the stronger one was REMOVED.**
 *
 * An earlier version of this test claimed the clock observes STALE ops too. It was
 * vacuous: mutating `receive` to observe only the winners left the suite green, and
 * the reason is that an op is stale only when its `ts` is at most the current stamp
 * for its entity — which the clock has necessarily already seen. The observe-stale
 * line is defensive and its effect is unreachable, so nothing here pretends to cover
 * it. What IS worth pinning is that an APPLIED remote op moves the clock.
 */
test("⚠ an applied remote op advances the clock, so the next local write beats it", () => {
  const { c, clock } = make("ann");
  // The control: nothing observed yet, so a local write would be stamped 1.
  assert.equal(clock.peek(), 0);
  c.receive([{ kind: "resolve", commentId: "cmt_1", resolved: true, at: 1, by: "sam@x", stamp: { ts: 50, author: "sam" } }]);
  assert.equal(clock.peek(), 50);
  const mine = c.local({ kind: "resolve", commentId: "cmt_1", resolved: false, at: 2, by: "ann@x" });
  assert.ok(mine.stamp.ts > 50, "a client that ticked without observing would lose a race it should win");
});

/**
 * ⚠⚠ **The SAME emoji from two people — and the emoji must be the same, or this test
 * proves nothing.**
 *
 * **Two things had to be right before this could fail under a widened key, and each
 * one cost a mutation round to find:**
 *
 * 1. **The emoji must MATCH.** An earlier version used 👍 and 🎉, which are two
 *    entities under the broken key as well — the actor component is only exercised
 *    when the emoji is the same.
 * 2. **The HIGHER-stamped op must arrive FIRST.** With equal stamps the author
 *    tie-break makes the second op *beat* the first rather than go stale, so both are
 *    still "applied" and the loss hides. Ann at `ts 9` before Bob at `ts 7` is the
 *    interleaving where a shared entity actually discards somebody's reaction.
 *
 * This is the case `../CLAUDE.md` warns about at coupling (7): "widening that key
 * silently loses reactions".
 */
test("⚠⚠ D18's per-person-per-emoji key: same emoji, two people, neither is lost", () => {
  const { c, applied } = make();
  const ann: CommentOp = { kind: "react", commentId: "cmt_1", emoji: "👍", actor: "ann@x", on: true, stamp: { ts: 9, author: "ann" } };
  const bob: CommentOp = { kind: "react", commentId: "cmt_1", emoji: "👍", actor: "bob@x", on: true, stamp: { ts: 7, author: "bob" } };
  const r = c.receive([ann, bob]);
  assert.deepEqual(r.stale, [], "keyed per person, so these are two entities and neither loses");
  assert.equal(applied.length, 2, "under a key without the actor, Bob's reaction is dropped as stale");
});

test("two people reacting with DIFFERENT emoji also never race", () => {
  const { c, applied } = make();
  const ann: CommentOp = { kind: "react", commentId: "cmt_1", emoji: "👍", actor: "ann@x", on: true, stamp: { ts: 7, author: "ann" } };
  const bob: CommentOp = { kind: "react", commentId: "cmt_1", emoji: "🎉", actor: "bob@x", on: true, stamp: { ts: 7, author: "bob" } };
  assert.deepEqual(c.receive([ann, bob]).stale, []);
  assert.equal(applied.length, 2);
});

test("⚠ the SAME person toggling the SAME emoji twice is the one case LWW decides", () => {
  const { c } = make();
  const on: CommentOp = { kind: "react", commentId: "cmt_1", emoji: "👍", actor: "ann@x", on: true, stamp: { ts: 9, author: "ann" } };
  const off: CommentOp = { kind: "react", commentId: "cmt_1", emoji: "👍", actor: "ann@x", on: false, stamp: { ts: 4, author: "ann" } };
  c.receive([on]);
  assert.deepEqual(c.receive([off]).stale, [off], "same entity — the older toggle loses");
});

test("a resolve and an edit at the same instant are both kept — separate entities", () => {
  const { c } = make();
  const edit: CommentOp = { kind: "edit", commentId: "cmt_1", body: "reworded", editedAt: 3, stamp: { ts: 12, author: "ann" } };
  const resolve: CommentOp = { kind: "resolve", commentId: "cmt_1", resolved: true, at: 3, by: "bob@x", stamp: { ts: 12, author: "bob" } };
  const r = c.receive([edit, resolve]);
  assert.deepEqual(r.stale, [], "resolving a thread must not revert somebody's edit");
  assert.equal(r.applied.length, 2);
});

test("⚠⚠ the Lamport clock is SHARED with the sheet client — one causal process", () => {
  const clock = new Lamport();
  const sheetSent: SheetOp[] = [];
  const sheet = new SheetSyncClient({
    author: "ann",
    send: (ops) => sheetSent.push(...ops),
    apply: () => {},
    clock,
  });
  const { c } = make("ann", clock);

  // A comment op arrives at ts 40 and only the COMMENT client sees it...
  c.receive([{ kind: "post", commentId: "cmt_1", rowId: "row_1", parentId: null, author: "sam@x", at: 1, body: "x", stamp: { ts: 40, author: "sam" } }]);
  // ...and the SHEET client's next write is still stamped above it.
  const cell = sheet.localCell("sht_1", "row_1", "col_1", "typed");
  assert.ok(cell.ts > 40, "two independent clocks in one process is the bug lww.ts warns about");
});
