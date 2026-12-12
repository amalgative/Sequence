/**
 * §13.1's comments as conductor actions — `plan.md` invariant 9.
 *
 * ⚠⚠ The case that matters is `rowId: null`, §13.1's **sheet-level
 * conversation**. `CommentSchema` says outright that null "is a real value here,
 * not 'unset'… it must not be reachable only by omitting a field" — and
 * `threadRoots(comments, null)` was called by nothing. The model supported it,
 * the store supported it, the collab wire carried it, and no surface or action
 * reached it.
 *
 * ⚠ The scope is ECHOED by both actions on purpose: an omitted `rowId` could
 * otherwise be read as "everything", and a caller would post to the programme
 * thinking it had posted to a row.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useCommentsStore } from "../state/commentsStore";
import { useSettingsStore } from "../state/settingsStore";
import { createScheduleSheet } from "../model/factory";

function reset(identity: string | null = "ann@x") {
  useSheetStore.getState().setSheet(createScheduleSheet());
  useSheetStore.getState().addRow();
  useCommentsStore.getState().clear();
  useSettingsStore.setState((s) => ({
    settings: { ...s.settings, collab: { ...s.settings.collab, identity: identity ?? "" } },
  }));
  return String(useSheetStore.getState().sheet.rows[0].id);
}

const ok = <T,>(r: { ok: boolean; result?: unknown; error?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String(r.error)}`);
  return r.result as T;
};

const AT = 1_760_000_000_000;

test("⚠⚠ all three actions EXIST — §13.1 had none at all", () => {
  for (const n of ["comment.list", "comment.add", "comment.resolve"]) {
    assert.ok(conductor.has(n), `${n} is not registered`);
  }
});

test("⚠⚠ omitting rowId posts to the SHEET-level conversation, and says so", async () => {
  reset();
  const r = ok<{ posted: boolean; scope: string }>(
    await conductor.dispatch("comment.add", { body: "Is the ground floor sequence agreed?", at: AT }),
  );
  assert.equal(r.posted, true);
  assert.match(r.scope, /sheet-level/);

  const stored = useCommentsStore.getState().comments[0];
  assert.equal(stored.rowId, null, "it landed on a row instead of the programme");
});

test("⚠⚠ the sheet thread and a row thread are DISTINCT, not one list", () => {
  const rowId = reset();
  return conductor
    .dispatch("comment.add", { body: "about the programme", at: AT })
    .then(() => conductor.dispatch("comment.add", { rowId, body: "about this row", at: AT + 1 }))
    .then(() => conductor.dispatch("comment.list", {}))
    .then((r) => {
      const sheet = ok<{ scope: string; threads: { body: string }[] }>(r);
      assert.equal(sheet.threads.length, 1, "the row's comment leaked into the sheet thread");
      assert.equal(sheet.threads[0].body, "about the programme");
      return conductor.dispatch("comment.list", { rowId });
    })
    .then((r) => {
      const row = ok<{ threads: { body: string }[] }>(r);
      assert.equal(row.threads.length, 1);
      assert.equal(row.threads[0].body, "about this row");
    });
});

test("⚠ `all: true` is how you ask for everything — omitting rowId is not", () => {
  const rowId = reset();
  return conductor
    .dispatch("comment.add", { body: "programme", at: AT })
    .then(() => conductor.dispatch("comment.add", { rowId, body: "row", at: AT + 1 }))
    .then(() => conductor.dispatch("comment.list", { all: true }))
    .then((r) => {
      const res = ok<{ scope: string; threads: unknown[] }>(r);
      assert.equal(res.threads.length, 2);
      assert.equal(res.scope, "all");
    });
});

test("replies are threaded under their root", async () => {
  reset();
  const root = ok<{ id: string }>(
    await conductor.dispatch("comment.add", { body: "Question", at: AT }),
  );
  await conductor.dispatch("comment.add", { parentId: root.id, body: "Answer", at: AT + 1 });

  const listed = ok<{ threads: { replies: { body: string }[] }[] }>(
    await conductor.dispatch("comment.list", {}),
  );
  assert.equal(listed.threads.length, 1, "a reply became its own thread");
  assert.equal(listed.threads[0].replies[0].body, "Answer");
});

test("⚠⚠ posting with NO identity is refused — a comment must be attributable", () => {
  // Acting as an empty string would make every unidentified person the same
  // author and able to edit each other, and §13.1's mention grants are
  // attributed to the commenter.
  reset(null);
  return conductor.dispatch("comment.add", { body: "anonymous", at: AT }).then((r) => {
    const res = ok<{ posted: boolean; reason: string }>(r);
    assert.equal(res.posted, false);
    assert.match(res.reason, /attributable/);
    assert.equal(useCommentsStore.getState().comments.length, 0);
  });
});

test("⚠ commenting on a row that is not on the sheet is refused", () => {
  reset();
  return conductor
    .dispatch("comment.add", { rowId: "row_nope", body: "x", at: AT })
    .then((r) => assert.equal(ok<{ posted: boolean }>(r).posted, false));
});

test("a thread resolves and reopens, and is RETAINED either way", async () => {
  reset();
  const root = ok<{ id: string }>(await conductor.dispatch("comment.add", { body: "Q", at: AT }));

  ok(await conductor.dispatch("comment.resolve", { id: root.id, at: AT + 1 }));
  let listed = ok<{ threads: { resolved: boolean; resolvedBy: string | null }[] }>(
    await conductor.dispatch("comment.list", {}),
  );
  assert.equal(listed.threads.length, 1, "a resolved thread was hidden rather than kept");
  assert.equal(listed.threads[0].resolved, true);
  assert.equal(listed.threads[0].resolvedBy, "ann@x");

  ok(await conductor.dispatch("comment.resolve", { id: root.id, resolved: false, at: AT + 2 }));
  listed = ok<{ threads: { resolved: boolean; resolvedBy: string | null }[] }>(
    await conductor.dispatch("comment.list", {}),
  );
  assert.equal(listed.threads[0].resolved, false);
});

test("⚠⚠ resolving a REPLY is refused — a thread resolves at its root (§13.1)", async () => {
  // Allowing it would create a state the UI has no way to render.
  reset();
  const root = ok<{ id: string }>(await conductor.dispatch("comment.add", { body: "Q", at: AT }));
  const reply = ok<{ id: string }>(
    await conductor.dispatch("comment.add", { parentId: root.id, body: "A", at: AT + 1 }),
  );
  const r = ok<{ resolved: boolean; reason: string }>(
    await conductor.dispatch("comment.resolve", { id: reply.id, at: AT + 2 }),
  );
  assert.equal(r.resolved, false);
  assert.match(r.reason, /root/);
});

test("⚠ resolving an unknown id is named rather than silently succeeding", () => {
  reset();
  return conductor.dispatch("comment.resolve", { id: "cmt_nope", at: AT }).then((r) => {
    const res = ok<{ resolved: boolean; reason: string }>(r);
    assert.equal(res.resolved, false);
    assert.match(res.reason, /No comment/);
  });
});

test("⚠ the actions are unguarded — a comment moves no dates", () => {
  for (const n of ["comment.list", "comment.add", "comment.resolve"]) {
    assert.equal(conductor.list().find((a) => a.name === n)!.guard, "none");
  }
});

// ---------------------------------------------------------------------------
// §13.1's TOMBSTONES — `deleted`, on a root and on a reply.
//
// ⚠⚠ **The same rule is written out TWICE, once per level**, and slice 2 of the
// `conductor/actions.ts` sweep left BOTH copies alive: `root.deletedAt !== null`
// for the thread and `r.deletedAt !== null` for each reply. Inverted, a deleted
// comment reports itself live and a live one reports itself deleted — and since
// the body is blanked by a SEPARATE expression the sweep does not touch, the
// result is a thread showing `deleted: false` with no body, or `deleted: true`
// with its body intact. §13.1 keeps resolved and deleted threads rather than
// hiding them, so this flag is the only thing telling them apart.
//
// ⚠ So there are two threads below, deleted at OPPOSITE levels. One thread with
// one deletion cannot see both copies: whichever level is untouched reports
// `false` either way, which is the answer a reader expects.
// ---------------------------------------------------------------------------

type Thread = {
  id: string;
  body: string | null;
  deleted: boolean;
  replies: { id: string; body: string | null; deleted: boolean }[];
};

/** A row thread whose ROOT is deleted, and a second whose REPLY is deleted. */
async function twoThreads(rowId: string) {
  const root1 = ok<{ id: string }>(
    await conductor.dispatch("comment.add", { rowId, body: "Is this sequence agreed?", at: AT }),
  );
  ok(await conductor.dispatch("comment.add", { rowId, parentId: root1.id, body: "Agreed.", at: AT + 1 }));

  const root2 = ok<{ id: string }>(
    await conductor.dispatch("comment.add", { rowId, body: "Check the pour date.", at: AT + 2 }),
  );
  const reply2 = ok<{ id: string }>(
    await conductor.dispatch("comment.add", { rowId, parentId: root2.id, body: "Typo, ignore.", at: AT + 3 }),
  );

  // ⚠ Deleted through the store: §13.1 has no delete ACTION, and what is under
  // test here is how `comment.list` REPORTS a tombstone, not how one is made.
  useCommentsStore.getState().remove(root1.id, "ann@x", AT + 10);
  useCommentsStore.getState().remove(reply2.id, "ann@x", AT + 11);
  return { deletedRoot: root1.id, liveRoot: root2.id, deletedReply: reply2.id };
}

test("⚠⚠ a deleted ROOT reports `deleted`, and its live reply does NOT", async () => {
  const rowId = reset();
  const ids = await twoThreads(rowId);
  const r = ok<{ threads: Thread[] }>(await conductor.dispatch("comment.list", { rowId }));

  const thread = r.threads.find((t) => t.id === ids.deletedRoot)!;
  assert.ok(thread, "the deleted thread was hidden — §13.1 keeps it");
  assert.equal(thread.deleted, true, "a deleted root reported itself live");
  assert.equal(thread.body, null, "a deleted root kept its body");

  // ⚠ The other half of the same thread: the reply was never deleted.
  assert.equal(thread.replies.length, 1);
  assert.equal(thread.replies[0].deleted, false, "a live reply under a deleted root reported itself deleted");
  assert.equal(thread.replies[0].body, "Agreed.", "a live reply lost its body");
});

test("⚠⚠ a deleted REPLY reports `deleted`, and its live root does NOT", async () => {
  const rowId = reset();
  const ids = await twoThreads(rowId);
  const r = ok<{ threads: Thread[] }>(await conductor.dispatch("comment.list", { rowId }));

  const thread = r.threads.find((t) => t.id === ids.liveRoot)!;
  assert.equal(thread.deleted, false, "a live root reported itself deleted");
  assert.equal(thread.body, "Check the pour date.", "a live root lost its body");

  assert.equal(thread.replies.length, 1);
  assert.equal(thread.replies[0].deleted, true, "a deleted reply reported itself live");
  assert.equal(thread.replies[0].body, null, "a deleted reply kept its body");
});
