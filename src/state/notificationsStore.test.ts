/**
 * §13.5's centre, against the REAL stores.
 *
 * ⚠⚠ **A unit test of a correct module says nothing about whether anything
 * reaches for it.** `model/notification.test.ts` proves the rules are right; this
 * file proves a notification is produced when a COLLEAGUE comments and not when
 * this person does — which is the half that inverts §13.4's rule, and the half a
 * pure test cannot see.
 *
 * ⚠ The load-bearing case is `applyRemote`: it is the one path `historyStore`
 * deliberately ignores, and the main path this feature depends on. A regression
 * there would leave the centre permanently empty while every pure test stayed
 * green.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { useCommentsStore } from "./commentsStore";
import { useNotificationsStore, threadParticipants } from "./notificationsStore";
import { useSettingsStore } from "./settingsStore";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { CommentSchema, type Comment } from "../model/comment";
import type { RowId } from "../model";
import type { CommentOp } from "../model/commentWire";

const AT = 1_800_000_000_000;
const ME = "ann";
const THEM = "bob";

/** Reset every store this touches, and identify as `ME`. */
function fresh(over: { identity?: string; hourlyCap?: number } = {}) {
  useSheetStore.getState().setSheet(demoSheet());
  useCommentsStore.getState().clear();
  useNotificationsStore.getState().clear();
  useNotificationsStore.getState().setMatchRow(() => false);
  useSettingsStore.getState().update((s) => ({
    ...s,
    collab: { ...s.collab, identity: over.identity ?? ME },
    notifications: {
      ...s.notifications,
      digest: "immediate",
      quietHours: false,
      hourlyCap: over.hourlyCap ?? 20,
    },
  }));
  return {
    notifications: () => useNotificationsStore.getState().notifications,
    rowId: () => String(useSheetStore.getState().sheet.rows[0].id),
  };
}

/**
 * A comment as it arrives from the room — the `applyRemote` shape.
 *
 * ⚠ `stamp` is D18's LWW stamp and is required on every op; it is the author and
 * clock the ROOM ordered by, which is why it is separate from `at`.
 */
function remotePost(over: Partial<Record<string, unknown>> = {}): CommentOp {
  return {
    kind: "post",
    commentId: "cmt_rrrrrrrrrrrrrrrrrrrrrr",
    rowId: null,
    parentId: null,
    author: THEM,
    at: AT,
    body: `something for @${ME}`,
    stamp: { author: THEM, ts: AT },
    ...over,
  } as CommentOp;
}

// ── the path history refuses ──────────────────────────────────────────────────

test("⚠⚠ a COLLEAGUE's comment arriving from the room notifies me", () => {
  const s = fresh();
  useCommentsStore.getState().applyRemote(remotePost());
  assert.equal(s.notifications().length, 1, "applyRemote is the path that fills the centre");
  assert.equal(s.notifications()[0].recipient, ME);
  assert.equal(s.notifications()[0].actor, THEM);
  assert.equal(s.notifications()[0].kind, "mention");
});

test("⚠ that notification carries a cause naming WHY (§5.3)", () => {
  const s = fresh();
  useCommentsStore.getState().applyRemote(remotePost());
  assert.match(s.notifications()[0].cause, new RegExp(`${THEM} mentioned you`));
});

test("⚠⚠ MY OWN comment notifies me about nothing, though it is the same call", () => {
  const s = fresh();
  useCommentsStore
    .getState()
    .add({ sheetId: null, rowId: null, author: ME, body: `talking to myself @${ME}`, at: AT });
  assert.deepEqual(s.notifications(), []);
});

test("⚠⚠ a colleague mentioning SOMEBODY ELSE is not kept on this machine", () => {
  // Producing it would build a local index of who is being told what — a roster
  // leak by another name.
  const s = fresh();
  useCommentsStore.getState().applyRemote(remotePost({ body: "over to you @carol" }));
  assert.deepEqual(s.notifications(), []);
});

test("⚠⚠ I am ann#site2: a colleague's '@ann#site2' reaches me — the identity at this keyboard is known", () => {
  const s = fresh({ identity: "ann#site2" });
  useCommentsStore.getState().applyRemote(remotePost({ body: "over to you @ann#site2" }));
  assert.deepEqual(s.notifications().map((n) => [n.recipient, n.kind]), [["ann#site2", "mention"]]);
});

test("⚠ I am ann: '@ann#site2' is not mine when ann#site2 is known — and is when nobody is", () => {
  // Known from the conversation: ann#site2 has spoken here.
  const s = fresh({ identity: "ann" });
  useCommentsStore.getState().load([
    CommentSchema.parse({ id: "cmt_site2aaaaaaaaaaaaaaaaa", rowId: null, author: "ann#site2", at: AT, body: "hi" }),
  ]);
  useCommentsStore.getState().applyRemote(remotePost({ body: "over to you @ann#site2" }));
  assert.deepEqual(s.notifications(), [], "a mention of somebody else rang this bell");
  // Nobody with a `#` known: the old rule reads it as ann, and the bell rings.
  useCommentsStore.getState().load([]);
  useCommentsStore.getState().applyRemote(remotePost({ commentId: "cmt_rrrrrrrrrrrrrrrrrrrrr2", body: "over to you @ann#site2" }));
  assert.deepEqual(s.notifications().map((n) => n.recipient), ["ann"]);
});

test("⚠ `me` passed in is known too, whatever Settings says", () => {
  const s = fresh({ identity: "" });
  const c = CommentSchema.parse({ id: "cmt_meaaaaaaaaaaaaaaaaaaaa", rowId: null, author: THEM, at: AT, body: "@ann#site2 look" });
  useNotificationsStore.getState().recordComment({ kind: "post", comment: c }, { allComments: [c], at: AT, me: "ann#site2" });
  assert.deepEqual(s.notifications().map((n) => n.recipient), ["ann#site2"]);
});

test("⚠ with nobody identified, nothing is recorded — the solo case has no notifier", () => {
  const s = fresh({ identity: "" });
  useCommentsStore.getState().applyRemote(remotePost());
  assert.deepEqual(s.notifications(), []);
});

// ── what must produce nothing ─────────────────────────────────────────────────

test("⚠⚠ LOADING a programme announces nothing, however many comments it carries", () => {
  const s = fresh();
  const many: Comment[] = Array.from({ length: 5 }, (_, i) =>
    CommentSchema.parse({
      id: `cmt_load${String(i).padStart(18, "0")}`,
      rowId: null,
      author: THEM,
      at: AT,
      body: `old news for @${ME}`,
    }),
  );
  useCommentsStore.getState().load(many);
  assert.deepEqual(
    s.notifications(),
    [],
    "a diff-shaped design would announce every comment in a newly opened file",
  );
});

test("⚠ a remote EDIT notifies nobody, even when the edit adds a mention", () => {
  const s = fresh();
  useCommentsStore.getState().applyRemote(remotePost({ body: "nothing to see" }));
  assert.deepEqual(s.notifications(), []);
  useCommentsStore.getState().applyRemote({
    kind: "edit",
    commentId: "cmt_rrrrrrrrrrrrrrrrrrrrrr",
    body: `now with @${ME}`,
    editedAt: AT + 1,
    stamp: { author: THEM, ts: AT + 1 },
  });
  assert.deepEqual(s.notifications(), [], "retyping a word must not ring a bell");
});

test("⚠ a duplicate remote post of the same id notifies once, not twice", () => {
  const s = fresh();
  useCommentsStore.getState().applyRemote(remotePost());
  useCommentsStore.getState().applyRemote(remotePost());
  assert.equal(s.notifications().length, 1, "a replayed snapshot must not re-notify");
});

// ── subscriptions ─────────────────────────────────────────────────────────────

test("a sheet subscription notifies me about a colleague's comment with no mention", () => {
  const s = fresh();
  useNotificationsStore.getState().subscribe({ kind: "sheet" });
  useCommentsStore.getState().applyRemote(remotePost({ body: "no mention here" }));
  assert.equal(s.notifications().length, 1);
  assert.equal(s.notifications()[0].kind, "comment");
});

test("⚠ without a subscription and without a mention, nothing is produced", () => {
  const s = fresh();
  useCommentsStore.getState().applyRemote(remotePost({ body: "no mention here" }));
  assert.deepEqual(s.notifications(), []);
});

test("⚠ subscribing twice to the same target is ONE subscription", () => {
  fresh();
  const a = useNotificationsStore.getState().subscribe({ kind: "sheet" });
  const b = useNotificationsStore.getState().subscribe({ kind: "sheet" });
  assert.equal(a.id, b.id, "otherwise unsubscribing once appears to fail");
  assert.equal(useNotificationsStore.getState().subscriptions.length, 1);
});

test("unsubscribing stops the notifications", () => {
  const s = fresh();
  const sub = useNotificationsStore.getState().subscribe({ kind: "sheet" });
  useNotificationsStore.getState().unsubscribe(sub.id);
  useCommentsStore.getState().applyRemote(remotePost({ body: "no mention here" }));
  assert.deepEqual(s.notifications(), []);
});

test("⚠⚠ an unevaluable filter subscription FAILS CLOSED rather than firing on a guess", () => {
  // `matchRow` defaults to refusing every row: the shell injects the real
  // matcher, and a notification sent on a guess is indistinguishable from a
  // correct one.
  const s = fresh();
  useNotificationsStore
    .getState()
    .subscribe({ kind: "filter", filter: { combinator: "and", conditions: [] } });
  useCommentsStore
    .getState()
    .applyRemote(remotePost({ rowId: s.rowId(), body: "no mention here" }));
  assert.deepEqual(s.notifications(), []);
});

test("with a matcher injected, a filter subscription does fire", () => {
  const s = fresh();
  useNotificationsStore.getState().setMatchRow(() => true);
  useNotificationsStore
    .getState()
    .subscribe({ kind: "filter", filter: { combinator: "and", conditions: [] } });
  useCommentsStore
    .getState()
    .applyRemote(remotePost({ rowId: s.rowId(), body: "no mention here" }));
  assert.equal(s.notifications().length, 1);
});

// ── the cap, through the store ────────────────────────────────────────────────

test("⚠ the per-hour cap holds the excess and keeps it — nothing is dropped", () => {
  const s = fresh({ hourlyCap: 2 });
  useNotificationsStore.getState().subscribe({ kind: "sheet" });
  for (let i = 0; i < 4; i++) {
    useCommentsStore.getState().applyRemote(
      remotePost({ commentId: `cmt_c${String(i).padStart(21, "0")}`, body: "no mention here" }),
    );
  }
  assert.equal(s.notifications().length, 4, "all four are recorded");
  assert.equal(s.notifications().filter((n) => n.heldFor === null).length, 2, "two delivered");
  assert.equal(
    s.notifications().filter((n) => n.heldFor === "cap").length,
    2,
    "two held, not discarded",
  );
});

test("⚠ a held notification still counts as unread", () => {
  const s = fresh({ hourlyCap: 1 });
  useNotificationsStore.getState().subscribe({ kind: "sheet" });
  for (let i = 0; i < 3; i++) {
    useCommentsStore.getState().applyRemote(
      remotePost({ commentId: `cmt_u${String(i).padStart(21, "0")}`, body: "no mention here" }),
    );
  }
  assert.equal(s.notifications().filter((n) => !n.read).length, 3);
});

// ── read state ────────────────────────────────────────────────────────────────

test("marking one read leaves the others alone", () => {
  const s = fresh();
  useNotificationsStore.getState().subscribe({ kind: "sheet" });
  useCommentsStore.getState().applyRemote(remotePost({ body: "no mention here" }));
  useCommentsStore.getState().applyRemote(
    remotePost({ commentId: "cmt_ssssssssssssssssssssss", body: "nor here" }),
  );
  useNotificationsStore.getState().markRead(s.notifications()[0].id);
  assert.deepEqual(
    s.notifications().map((n) => n.read),
    [true, false],
  );
});

test("mark all read does exactly that", () => {
  const s = fresh();
  useNotificationsStore.getState().subscribe({ kind: "sheet" });
  useCommentsStore.getState().applyRemote(remotePost({ body: "no mention here" }));
  useNotificationsStore.getState().markAllRead();
  assert.ok(s.notifications().every((n) => n.read));
});

// ── thread participants ───────────────────────────────────────────────────────

test("⚠ being in a thread is a subscription to it — §13.5's implicit one", () => {
  const s = fresh();
  // I speak first, on a row; a colleague replies without mentioning me.
  const mine = useCommentsStore
    .getState()
    .add({ sheetId: null, rowId: null, author: ME, body: "who is pouring this?", at: AT });
  useCommentsStore.getState().applyRemote(
    remotePost({ commentId: "cmt_pppppppppppppppppppppp", parentId: mine.id, body: "we are" }),
  );
  assert.equal(s.notifications().length, 1);
  assert.equal(s.notifications()[0].kind, "reply");
});

test("threadParticipants includes a tombstoned comment's author", () => {
  const root = CommentSchema.parse({
    id: "cmt_aaaaaaaaaaaaaaaaaaaaaa",
    rowId: null,
    author: ME,
    at: AT,
    body: "q",
  });
  const gone = CommentSchema.parse({
    id: "cmt_bbbbbbbbbbbbbbbbbbbbbb",
    rowId: null,
    parentId: root.id,
    author: THEM,
    at: AT,
    body: "",
    deletedAt: AT + 1,
  });
  assert.deepEqual(threadParticipants([root, gone], root).sort(), [ME, THEM]);
});

test("⚠ a reply resolves participants from the thread ROOT, not from itself", () => {
  const root = CommentSchema.parse({
    id: "cmt_aaaaaaaaaaaaaaaaaaaaaa",
    rowId: null,
    author: ME,
    at: AT,
    body: "q",
  });
  const reply = CommentSchema.parse({
    id: "cmt_bbbbbbbbbbbbbbbbbbbbbb",
    rowId: null,
    parentId: root.id,
    author: THEM,
    at: AT,
    body: "a",
  });
  assert.deepEqual(threadParticipants([root, reply], reply).sort(), [ME, THEM]);
});

// ── resolve ───────────────────────────────────────────────────────────────────

test("a colleague resolving a thread I am in notifies me", () => {
  const s = fresh();
  const mine = useCommentsStore
    .getState()
    .add({ sheetId: null, rowId: null, author: ME, body: "is this done?", at: AT });
  useCommentsStore.getState().applyRemote({
    kind: "resolve",
    commentId: mine.id,
    resolved: true,
    at: AT + 1,
    by: THEM,
    stamp: { author: THEM, ts: AT + 1 },
  });
  assert.equal(s.notifications().length, 1);
  assert.equal(s.notifications()[0].kind, "resolved");
  assert.match(s.notifications()[0].cause, new RegExp(`${THEM} resolved`));
});

test("⚠ resolving my OWN thread myself notifies me about nothing", () => {
  const s = fresh();
  const mine = useCommentsStore
    .getState()
    .add({ sheetId: null, rowId: null, author: ME, body: "is this done?", at: AT });
  useCommentsStore.getState().resolve(mine.id, ME, true, AT + 1);
  assert.deepEqual(s.notifications(), []);
});

// ── isolation ─────────────────────────────────────────────────────────────────

test("⚠ clear() empties both notifications and subscriptions", () => {
  const s = fresh();
  useNotificationsStore.getState().subscribe({ kind: "sheet" });
  useCommentsStore.getState().applyRemote(remotePost());
  useNotificationsStore.getState().clear();
  assert.deepEqual(s.notifications(), []);
  assert.deepEqual(useNotificationsStore.getState().subscriptions, []);
});

// ── persistence ───────────────────────────────────────────────────────────────

test("⚠⚠ nothing persists until a programme has been hydrated", () => {
  // A save keyed on a guessed sheet id would write one programme's follow list
  // under another's — unrecoverable, and silent. `clear()` drops the id, so this
  // asserts the state every test starts in.
  fresh();
  assert.equal(useNotificationsStore.getState().sheetId, null);
  // Subscribing with no sheet must not throw, and must still work in memory.
  const sub = useNotificationsStore.getState().subscribe({ kind: "sheet" });
  assert.ok(sub.id.startsWith("sub_"));
  assert.equal(useNotificationsStore.getState().sheetId, null);
});

test("⚠ hydrate REPLACES, and an unknown sheet hydrates to EMPTY", async () => {
  // The half that gets forgotten: switching to a programme with nothing stored
  // must clear what was on screen, not keep the last one's subscriptions.
  const s = fresh();
  useNotificationsStore.getState().subscribe({ kind: "sheet" });
  useCommentsStore.getState().applyRemote(remotePost());
  assert.equal(s.notifications().length, 1);

  await useNotificationsStore.getState().hydrate("sht_somewhere_else");
  assert.deepEqual(s.notifications(), [], "the previous programme's centre is gone");
  assert.deepEqual(useNotificationsStore.getState().subscriptions, []);
  assert.equal(useNotificationsStore.getState().sheetId, "sht_somewhere_else");
});

test("⚠⚠ two demo sheets have DIFFERENT ids — which is why an unsaved programme is not hydrated", () => {
  // The fact the whole persistence design turns on, and the one the suite CAN
  // see even though it cannot see storage. If this ever became false, keying a
  // centre by sheet id at startup would become safe — and until it does,
  // hydrating a new sheet would add an orphan key on every launch.
  const a = demoSheet();
  const b = demoSheet();
  assert.notEqual(String(a.id), String(b.id), "a new programme has no durable identity");
});

test("⚠ hydrate survives storage being unavailable rather than failing the open", () => {
  // There is no localStorage in Node and no Tauri, so `configLoad` throws — the
  // person must still get a working app. This asserts the catch, which is the
  // whole reason a failed hydrate is not allowed to reject.
  return useNotificationsStore
    .getState()
    .hydrate("sht_anything")
    .then(() => {
      assert.equal(useNotificationsStore.getState().sheetId, "sht_anything");
      assert.deepEqual(useNotificationsStore.getState().notifications, []);
    });
});

/* --- sweep fourteen's three in this module --------------------------------- */

test("⛔⛔ re-subscribing with a CADENCE applies it to the subscription that exists", () => {
  /**
   * ⚠⚠ `if (cadence !== null) setCadence(existing.id, cadence)` inverted does
   * both wrong things at once: **an explicit cadence on a re-subscribe is
   * dropped**, and a re-subscribe with `null` — which means *"inherit"* —
   * **overwrites the cadence somebody had chosen**. The test above pins that
   * re-subscribing returns the same id and stops there.
   */
  fresh();
  const store = () => useNotificationsStore.getState();
  const first = store().subscribe({ kind: "sheet" }, "weekly");
  assert.equal(store().subscriptions.find((s) => s.id === first.id)?.cadence, "weekly");

  const again = store().subscribe({ kind: "sheet" }, "daily");
  assert.equal(again.id, first.id, "a second subscribe minted a new subscription");
  assert.equal(
    store().subscriptions.find((s) => s.id === first.id)?.cadence,
    "daily",
    "an explicit cadence on re-subscribe was dropped",
  );

  // ⚠ And `null` means INHERIT, so it must leave the stated cadence alone.
  store().subscribe({ kind: "sheet" }, null);
  assert.equal(
    store().subscriptions.find((s) => s.id === first.id)?.cadence,
    "daily",
    "re-subscribing with no cadence wiped the one that was chosen",
  );
});

test("⛔⛔ setCadence changes the named subscription and no other", () => {
  // `map(x => x.id === id ? …)` inverted sets the cadence on every OTHER
  // subscription — so changing the digest for one sheet changes it for all the
  // others and leaves the one you asked about alone.
  fresh();
  const store = () => useNotificationsStore.getState();
  const sheet = store().subscribe({ kind: "sheet" }, "weekly");
  // ⚠ `rowId` is a branded `RowId`; the value is never dereferenced here, only
  // used to make the two subscription targets DIFFERENT.
  const row = store().subscribe({ kind: "row", rowId: "row_1" as RowId }, "weekly");
  store().setCadence(row.id, "daily");
  const by = (id: string) => store().subscriptions.find((s) => s.id === id)?.cadence;
  assert.equal(by(row.id), "daily", "the cadence did not land on its target");
  assert.equal(by(sheet.id), "weekly", "a different subscription's cadence was changed");
});

test("⛔ a thread's participants are the thread's, not the whole sheet's", () => {
  /**
   * ⚠ `c.id === rootId || c.parentId === rootId` inverted matches nearly every
   * comment on the sheet, so **everybody who has ever commented anywhere is
   * treated as a participant in this thread** — §13.1's notifications would go
   * to the whole team on every reply.
   */
  // ⚠ Cast like `remotePost` above: ids are BRANDED, and `threadParticipants`
  // only reads `id`, `parentId` and `author`. Re-deriving a valid branded id in
  // a test would be testing the id schema, which `model/ids.test.ts` does.
  const mk = (id: string, author: string, parentId: string | null = null) =>
    ({ id, parentId, author, sheetId: "sheet_1", rowId: null, body: "b", at: 1 }) as unknown as Comment;
  const root = mk("cmt_root", "ann");
  const reply = mk("cmt_reply", "ben", "cmt_root");
  const elsewhere = mk("cmt_other", "cat");
  const replyElsewhere = mk("cmt_other_reply", "dan", "cmt_other");

  const all = [root, reply, elsewhere, replyElsewhere];
  assert.deepEqual(threadParticipants(all, reply).sort(), ["ann", "ben"]);
  assert.deepEqual(threadParticipants(all, root).sort(), ["ann", "ben"]);
  assert.deepEqual(threadParticipants(all, elsewhere).sort(), ["cat", "dan"]);
});

test("remote @email@domain mention creates a mention notification for matching local identity", () => {
  const s = fresh({ identity: "sam@example.com" });
  useCommentsStore.getState().applyRemote(
    remotePost({
      author: "alex@example.com",
      body: "Please review milestone dates @sam@example.com",
    }),
  );
  assert.equal(s.notifications().length, 1);
  assert.equal(s.notifications()[0].kind, "mention");
  assert.equal(s.notifications()[0].recipient, "sam@example.com");
  assert.equal(s.notifications()[0].actor, "alex@example.com");
});
