/**
 * §13.1's comment store — the call site, not the model.
 *
 * ⚠⚠ A unit test of a correct model says nothing about whether anything reaches for
 * it. These assert that the store enforces the model's rules rather than trusting
 * its callers, and that §13.1's "deleted comments leave a tombstone in the activity
 * log" is true in both halves at once.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { useCommentsStore } from "./commentsStore";
import { useHistoryStore } from "./historyStore";
import { usePermissionsStore } from "./permissionsStore";
import { useNotificationsStore } from "./notificationsStore";
import { useSettingsStore } from "./settingsStore";
import type { CommentIntent } from "../model/commentWire";

const AT = 1_800_000_000_000;

function fresh() {
  useCommentsStore.getState().clear();
  useHistoryStore.getState().clear();
}

test("a comment is added to a row and counted", () => {
  fresh();
  const c = useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "Check this", at: AT });
  assert.equal(useCommentsStore.getState().comments.length, 1);
  assert.equal(c.rowId, "row_1");
  assert.match(c.id, /^cmt_/);
});

test("⚠⚠ deleting TOMBSTONES and writes to §13.4's log — both halves of the clause", () => {
  fresh();
  const c = useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "secret", at: AT });
  useCommentsStore.getState().remove(c.id, "ann@x", AT + 10);

  const after = useCommentsStore.getState().comments[0]!;
  assert.equal(after.deletedAt, AT + 10, "the comment was removed rather than tombstoned");
  assert.equal(after.body, "");
  assert.equal(
    useHistoryStore.getState().entries.some((e) => e.summary === "Comment deleted"),
    true,
    "the deletion left no tombstone in the activity log",
  );
});

test("⚠⚠ the comment BODY never reaches the history", () => {
  // The log is exported for audits and narrowed per reader server-side, and is read
  // by people who may see a row without being party to its conversation. What
  // belongs there is that a comment happened — not what it said.
  fresh();
  const c = useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "commercially sensitive", at: AT });
  useCommentsStore.getState().remove(c.id, "ann@x", AT + 1);
  const log = JSON.stringify(useHistoryStore.getState().entries);
  assert.equal(log.includes("commercially sensitive"), false, "a comment body leaked into the audit log");
});

test("⚠ the STORE enforces own-only, not just the panel", () => {
  // A store that trusted its callers would be one dispatch away from letting an
  // agent edit somebody else's words.
  fresh();
  const c = useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "mine", at: AT });
  useCommentsStore.getState().edit(c.id, "bob@x", "hacked", AT + 1);
  useCommentsStore.getState().remove(c.id, "bob@x", AT + 2);

  const after = useCommentsStore.getState().comments[0]!;
  assert.equal(after.body, "mine");
  assert.equal(after.deletedAt, null);
});

test("⚠ a REFUSED delete writes nothing to the log", () => {
  // A log line for a delete that did not happen is a record of something that did
  // not occur — worse than a missing line.
  fresh();
  const c = useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "mine", at: AT });
  useHistoryStore.getState().clear();
  useCommentsStore.getState().remove(c.id, "bob@x", AT + 1);
  assert.deepEqual(useHistoryStore.getState().entries, []);
});

test("resolve, unresolve and react round-trip through the store", () => {
  fresh();
  const c = useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "q", at: AT });
  useCommentsStore.getState().resolve(c.id, "bob@x", true, AT + 5);
  assert.equal(useCommentsStore.getState().comments[0]!.resolvedBy, "bob@x");
  useCommentsStore.getState().resolve(c.id, "bob@x", false, AT + 6);
  assert.equal(useCommentsStore.getState().comments[0]!.resolvedAt, null);

  useCommentsStore.getState().react(c.id, "bob@x", "👍");
  assert.deepEqual(useCommentsStore.getState().comments[0]!.reactions["👍"], ["bob@x"]);
});

test("§13.1 — a reply names its parent, and a sheet-level comment has no row", () => {
  fresh();
  const root = useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "root", at: AT });
  const reply = useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", parentId: root.id, author: "bob@x", body: "reply", at: AT + 1 });
  const sheet = useCommentsStore.getState().add({ sheetId: null, rowId: null, author: "ann@x", body: "about the whole sheet", at: AT + 2 });
  assert.equal(reply.parentId, root.id);
  assert.equal(sheet.rowId, null);
});

// ── §13.1's mention grants — plan.md D17 ───────────────────────────────────

test("⚠⚠ @mentioning somebody GRANTS them sight of that row, recorded as a grant", () => {
  // §13.1, decided 2026-07-31 against the clause's own lean. What makes it
  // survivable is that it is visible: an access grant living only inside a comment
  // thread is one nobody can audit.
  fresh();
  usePermissionsStore.setState({ mentionGrants: [] });
  useCommentsStore.getState().add({
      sheetId: "sht_test",
    rowId: "row_1", author: "ann@x", body: "can @bob@site.test confirm?", at: AT,
  });

  const grants = usePermissionsStore.getState().mentionGrants;
  assert.equal(grants.length, 1);
  assert.equal(grants[0]!.principal.id, "bob@site.test");
  assert.equal(grants[0]!.rowId, "row_1");
  // ⚠ The granter travels with it: the SERVER must refuse a grant whose granter
  // could not see that row themselves, and a client cannot answer that.
  assert.equal(grants[0]!.grantedBy, "ann@x");
});

// ── 0.6.6: an identity with a `#` in it (ruled 2026-10-21) ──────────────────

/** Nobody known but what a test puts there: no grants, no assignments, no identity. */
function freshPeople(identity = "") {
  fresh();
  usePermissionsStore.setState({ mentionGrants: [], assignments: [], dynamicViews: [] });
  useSettingsStore.getState().update((s) => ({ ...s, collab: { ...s.collab, identity } }));
}
const granted = () => usePermissionsStore.getState().mentionGrants.map((g) => g.principal.id).sort();

test("⚠⚠ '@ann#site2' GRANTS ann#site2 when §14 names them — not ann, who is somebody else", () => {
  freshPeople();
  usePermissionsStore.setState({
    assignments: [{ id: "perm_a" as never, principal: { kind: "user", id: "ann#site2" }, role: "viewer", scope: "sheet", objectId: "" }],
  });
  useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "kim", body: "@ann#site2 please check", at: AT });
  assert.deepEqual(granted(), ["ann#site2"]);
});

test("⚠⚠ ann AND ann#site2 both known: each mention grants the one it names", () => {
  freshPeople();
  // Known from the conversation: both have spoken on this schedule.
  useCommentsStore.getState().add({ sheetId: null, rowId: null, author: "ann", body: "hello", at: AT });
  useCommentsStore.getState().add({ sheetId: null, rowId: null, author: "ann#site2", body: "hello", at: AT });
  useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "kim", body: "@ann#site2 and @ann#urgent", at: AT + 1 });
  assert.deepEqual(granted(), ["ann", "ann#site2"]);
});

test("⚠ nobody known: '@ann#site2' grants ann, as it always did", () => {
  freshPeople();
  useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "kim", body: "@ann#site2 please check", at: AT });
  assert.deepEqual(granted(), ["ann"]);
});

test("⚠ the person at this keyboard is known: ann#site2 mentioning themselves grants nobody — not ann", () => {
  freshPeople("ann#site2");
  useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann#site2", body: "note to self @ann#site2", at: AT });
  assert.deepEqual(granted(), []);
});

test("⚠ a SHEET-level comment grants nothing — there is no row, and the sheet is forbidden", () => {
  // §13.1 in the same breath: "that row only, never the sheet".
  fresh();
  usePermissionsStore.setState({ mentionGrants: [] });
  useCommentsStore.getState().add({ sheetId: null, rowId: null, author: "ann@x", body: "@bob@site.test look at this", at: AT });
  assert.deepEqual(usePermissionsStore.getState().mentionGrants, []);
});

test("⚠ mentioning YOURSELF grants nothing", () => {
  fresh();
  usePermissionsStore.setState({ mentionGrants: [] });
  useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "note to self @ann@x", at: AT });
  assert.deepEqual(usePermissionsStore.getState().mentionGrants, []);
});

test("⚠⚠ mentioning the same person twice is ONE grant, not two", () => {
  // Five records would make revoking it whack-a-mole — the reader keeps sight of
  // the row until the last one is found.
  fresh();
  usePermissionsStore.setState({ mentionGrants: [] });
  useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "@bob@x?", at: AT });
  useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "@bob@x again", at: AT + 1 });
  assert.equal(usePermissionsStore.getState().mentionGrants.length, 1);
});

test("⚠⚠ revoking the GRANT does not delete the comment, and deleting the comment does not revoke", () => {
  // §13.1 keeps them separate deliberately: collapsing them would make tidying a
  // thread silently change who can see a programme.
  fresh();
  usePermissionsStore.setState({ mentionGrants: [] });
  const c = useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "@bob@x ?", at: AT });
  const grant = usePermissionsStore.getState().mentionGrants[0]!;

  usePermissionsStore.getState().removeMentionGrant(grant.id);
  assert.equal(useCommentsStore.getState().comments.find((x) => x.id === c.id)?.deletedAt, null, "revoking deleted the comment");

  // And the other direction.
  usePermissionsStore.setState({ mentionGrants: [grant] });
  useCommentsStore.getState().remove(c.id, "ann@x", AT + 5);
  assert.equal(usePermissionsStore.getState().mentionGrants.length, 1, "deleting the comment revoked the access");
});

test("⚠ the mention is recorded in §13.4's log as a GRANT, so it is auditable", () => {
  fresh();
  usePermissionsStore.setState({ mentionGrants: [] });
  useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "@bob@x please look", at: AT });
  assert.equal(
    useHistoryStore.getState().entries.some((e) => (e.summary ?? "").includes("granted sight of this row")),
    true,
  );
});

// ---------------------------------------------------------------------------
// 4.4 — what reaches the room, and what arrives from it
//
// ⚠ `fresh()` does NOT clear the emitter, so every test below sets its own and
// the last one out must clear it. A leaked emitter would make an unrelated test
// push ops into a dead array and pass anyway.
// ---------------------------------------------------------------------------

/** Capture what the store emits, and clear the emitter afterwards. */
function withEmitter(fn: (sent: CommentIntent[]) => void) {
  const sent: CommentIntent[] = [];
  useCommentsStore.getState().setEmitter((op) => sent.push(op));
  try {
    fn(sent);
  } finally {
    useCommentsStore.getState().setEmitter(null);
  }
}

test("every mutation puts its own D18 op on the wire", () => {
  fresh();
  withEmitter((sent) => {
    const c = useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "hi", at: AT });
    useCommentsStore.getState().edit(c.id, "ann@x", "hi again", AT + 1);
    useCommentsStore.getState().resolve(c.id, "bob@x", true, AT + 2);
    useCommentsStore.getState().react(c.id, "bob@x", "👍");
    useCommentsStore.getState().remove(c.id, "ann@x", AT + 3);
    assert.deepEqual(sent.map((o) => o.kind), ["post", "edit", "resolve", "react", "delete"]);
    assert.deepEqual(sent[0], {
      kind: "post", commentId: c.id, rowId: "row_1", parentId: null, author: "ann@x", at: AT, body: "hi",
    });
  });
});

test("⚠ a REFUSED edit and a refused delete reach the wire as nothing at all", () => {
  fresh();
  withEmitter((sent) => {
    const c = useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "mine", at: AT });
    sent.length = 0;
    // §13.1 is edit-own / delete-own; the model refuses both for a non-author.
    useCommentsStore.getState().edit(c.id, "bob@x", "hacked", AT + 1);
    useCommentsStore.getState().remove(c.id, "bob@x", AT + 2);
    assert.deepEqual(sent, [], "an op the room would also refuse is a round trip that teaches nobody anything");
  });
});

test("⚠ an edit of a TOMBSTONE emits nothing", () => {
  fresh();
  withEmitter((sent) => {
    const c = useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "mine", at: AT });
    useCommentsStore.getState().remove(c.id, "ann@x", AT + 1);
    sent.length = 0;
    useCommentsStore.getState().edit(c.id, "ann@x", "back again", AT + 2);
    assert.deepEqual(sent, []);
  });
});

test("⚠ `on` is read off the RESULT of the toggle, never inferred from the click", () => {
  fresh();
  withEmitter((sent) => {
    const c = useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "x", at: AT });
    sent.length = 0;
    useCommentsStore.getState().react(c.id, "bob@x", "👍");
    useCommentsStore.getState().react(c.id, "bob@x", "👍");
    assert.deepEqual(
      sent.map((o) => (o.kind === "react" ? o.on : null)),
      [true, false],
      "D18: on or off, not a toggle — a replayed toggle flips",
    );
  });
});

test("⚠⚠ `load` and `clear` emit NOTHING — opening a programme is not commenting", () => {
  fresh();
  withEmitter((sent) => {
    const c = useCommentsStore.getState().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "x", at: AT });
    const snapshot = useCommentsStore.getState().comments;
    sent.length = 0;
    useCommentsStore.getState().clear();
    useCommentsStore.getState().load(snapshot);
    assert.deepEqual(sent, [], "a diff-shaped design would have posted a whole opened file into the live room");
    assert.equal(useCommentsStore.getState().comments[0]!.id, c.id, "the control: load did happen");
  });
});

test("a remote post, edit, resolve, react and delete all apply", () => {
  fresh();
  const s = () => useCommentsStore.getState();
  s().applyRemote({ kind: "post", commentId: "cmt_r", rowId: "row_9", parentId: null, author: "sam@x", at: AT, body: "from Sam", stamp: { ts: 1, author: "sam" } });
  assert.equal(s().comments[0]!.body, "from Sam");
  s().applyRemote({ kind: "edit", commentId: "cmt_r", body: "reworded", editedAt: AT + 1, stamp: { ts: 2, author: "sam" } });
  assert.equal(s().comments[0]!.body, "reworded");
  s().applyRemote({ kind: "resolve", commentId: "cmt_r", resolved: true, at: AT + 2, by: "ann@x", stamp: { ts: 3, author: "ann" } });
  assert.equal(s().comments[0]!.resolvedBy, "ann@x");
  s().applyRemote({ kind: "react", commentId: "cmt_r", emoji: "👍", actor: "ann@x", on: true, stamp: { ts: 4, author: "ann" } });
  assert.deepEqual(s().comments[0]!.reactions["👍"], ["ann@x"]);
  s().applyRemote({ kind: "react", commentId: "cmt_r", emoji: "👍", actor: "ann@x", on: false, stamp: { ts: 5, author: "ann" } });
  assert.equal(s().comments[0]!.reactions["👍"], undefined, "an emoji with nobody behind it is removed, matching toggleReaction");
  s().applyRemote({ kind: "delete", commentId: "cmt_r", at: AT + 6, stamp: { ts: 6, author: "sam" } });
  assert.equal(s().comments[0]!.deletedAt, AT + 6);
  assert.equal(s().comments[0]!.body, "");
});

test("⚠⚠ a late remote EDIT never resurrects a tombstone", () => {
  fresh();
  const s = () => useCommentsStore.getState();
  s().applyRemote({ kind: "post", commentId: "cmt_r", rowId: "row_9", parentId: null, author: "sam@x", at: AT, body: "sensitive", stamp: { ts: 1, author: "sam" } });
  s().applyRemote({ kind: "delete", commentId: "cmt_r", at: AT + 1, stamp: { ts: 2, author: "sam" } });
  // ⚠ A HIGHER stamp than the delete, and it must still not apply: `edit` and
  // `delete` are different LWW entities, so the stamp comparison cannot decide this
  // and the monotonic rule has to be enforced on every replica.
  s().applyRemote({ kind: "edit", commentId: "cmt_r", body: "sensitive again", editedAt: AT + 2, stamp: { ts: 99, author: "sam" } });
  assert.equal(s().comments[0]!.body, "", "D18: a late edit arriving after a delete must not resurrect the body");
  assert.equal(s().comments[0]!.deletedAt, AT + 1);
});

test("⚠ a repeated remote post is the same fact, not an update", () => {
  fresh();
  const s = () => useCommentsStore.getState();
  s().applyRemote({ kind: "post", commentId: "cmt_r", rowId: "row_9", parentId: null, author: "sam@x", at: AT, body: "first", stamp: { ts: 1, author: "sam" } });
  s().applyRemote({ kind: "edit", commentId: "cmt_r", body: "edited", editedAt: AT + 1, stamp: { ts: 2, author: "sam" } });
  s().applyRemote({ kind: "post", commentId: "cmt_r", rowId: "row_9", parentId: null, author: "sam@x", at: AT, body: "first", stamp: { ts: 3, author: "sam" } });
  assert.equal(s().comments.length, 1);
  assert.equal(s().comments[0]!.body, "edited", "a replayed snapshot must not resurrect a superseded body");
});

test("⚠ a remote op naming a comment this client has never seen is dropped", () => {
  fresh();
  useCommentsStore.getState().applyRemote({ kind: "edit", commentId: "cmt_nope", body: "?", editedAt: AT, stamp: { ts: 1, author: "sam" } });
  assert.deepEqual(useCommentsStore.getState().comments, [], "matching the server's `unknown-comment` refusal");
});

test("⚠⚠ applying a remote op emits nothing and writes no local history", () => {
  fresh();
  withEmitter((sent) => {
    useCommentsStore.getState().applyRemote({ kind: "post", commentId: "cmt_r", rowId: "row_9", parentId: null, author: "sam@x", at: AT, body: "Sam's", stamp: { ts: 1, author: "sam" } });
    assert.deepEqual(sent, [], "an echo — and the bridge has no flag, so this is the only thing preventing it");
    assert.deepEqual(
      useHistoryStore.getState().entries,
      [],
      "attributing a colleague's comment to whoever is at this keyboard is the one lie an audit cannot afford",
    );
  });
});

test("⚠⚠ a JOIN hydration batch lands as a complete, current comment", () => {
  // What the room sends a joiner (Server `e7db62e`): the post with
  // its body REDACTED because an edit superseded it, then the edit. The end state
  // must be the current text on the right row, with "(edited)" answerable.
  fresh();
  const s = () => useCommentsStore.getState();
  s().applyRemote({ kind: "post", commentId: "cmt_h", rowId: "row_9", parentId: null, author: "sam@x", at: AT, body: "", stamp: { ts: 1, author: "sam" } });
  s().applyRemote({ kind: "edit", commentId: "cmt_h", body: "the current text", editedAt: AT + 1, stamp: { ts: 2, author: "sam" } });

  const c = s().comments[0]!;
  assert.equal(c.body, "the current text");
  assert.equal(c.rowId, "row_9", "the row only ever arrives on the post");
  assert.equal(c.author, "sam@x", "and so does the author");
  assert.equal(c.at, AT);
  assert.equal(c.editedAt, AT + 1, "(edited) must still be answerable after hydration");
});

test("⚠⚠ a hydrated TOMBSTONE stays empty — the room sends no body and none appears", () => {
  fresh();
  const s = () => useCommentsStore.getState();
  s().applyRemote({ kind: "post", commentId: "cmt_d", rowId: "row_9", parentId: null, author: "sam@x", at: AT, body: "", stamp: { ts: 1, author: "sam" } });
  s().applyRemote({ kind: "delete", commentId: "cmt_d", at: AT + 1, stamp: { ts: 2, author: "sam" } });
  const c = s().comments[0]!;
  assert.equal(c.body, "");
  assert.equal(c.deletedAt, AT + 1, "the thread keeps its shape — §13.1 tombstones");
});


test("⛔⛔ RESOLVE marks the comment it was given, and the emit names that one", () => {
  /**
   * ⚠⚠ **A survivor from sweep fourteen.** `const after = get().comments.find(c
   * => c.id === id)` mutated to `!==` picks a DIFFERENT comment and hands it to
   * `notify`, so resolving one thread announces the resolution of another. The
   * `map` above it is correct, so the STORE is right and the notification is
   * about the wrong comment — the hardest kind to notice, because the panel
   * updates exactly as expected.
   *
   * ⚠ Two comments, and the emitted op is checked as well as the state: with one
   * comment `find(c => c.id !== id)` returns `undefined`, the `exists && after`
   * guard swallows it, and the test would pass while the notification vanished.
   */
  fresh();
  const store = () => useCommentsStore.getState();
  const a = store().add({ sheetId: "sht_test", rowId: "row_1", author: "ann@x", body: "first", at: AT });
  const b = store().add({ sheetId: "sht_test", rowId: "row_2", author: "ben@x", body: "second", at: AT });

  const emitted: { kind: string; commentId?: string; resolved?: boolean }[] = [];
  useCommentsStore.setState({ emit: (op) => emitted.push(op as never) });
  // ⚠ The notification is filed FOR the comment's author, and only when that is
  // the local person — `recordComment` refuses to notify the actor. So Ben is at
  // the keyboard and Ann resolves his comment.
  useNotificationsStore.getState().clear();
  useSettingsStore.getState().update((x) => ({ ...x, collab: { ...x.collab, identity: "ben@x" } }));

  store().resolve(b.id, "ann@x", true, AT + 1);

  const after = (id: string) => store().comments.find((c) => c.id === id);
  // ⚠ `resolvedAt`/`resolvedBy`, not a boolean: §13.1 records WHO resolved it and
  // WHEN, so the audit trail survives the thread being reopened.
  assert.equal(after(b.id)?.resolvedAt, AT + 1, "the comment asked about was not resolved");
  assert.equal(after(b.id)?.resolvedBy, "ann@x");
  assert.equal(after(a.id)?.resolvedAt, null, "a different comment was resolved");
  assert.deepEqual(
    emitted.filter((e) => e.kind === "resolve").map((e) => e.commentId),
    [b.id],
    "the resolve was announced for the wrong comment",
  );

  /**
   * ⚠⚠ **AND THE NOTIFICATION, WHICH IS THE HALF THE MUTANT ACTUALLY REACHES.**
   * `emit` is handed the `id` PARAMETER, so it is right whatever `after` holds;
   * only `notify` receives `after`. A test that stopped at the emitted op — the
   * first draft of this one did — passes while the notification centre announces
   * that somebody resolved a completely different thread.
   */
  const filed = useNotificationsStore.getState().notifications.filter((n) => n.kind === "resolved");
  assert.ok(filed.length > 0, "resolving notified nobody, so this assertion proves nothing");
  assert.ok(
    filed.every((n) => n.commentId === b.id),
    `a resolve was announced for the wrong comment: ${JSON.stringify(filed.map((n) => n.commentId))}`,
  );
});
