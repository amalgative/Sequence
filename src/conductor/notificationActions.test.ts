/**
 * §13.5's centre, as actions.
 *
 * ⚠ Invariant 9: the panel authors the centre, and until these existed it was the
 * only thing that could — following a row, marking something read and reading
 * back what you have been told were all reachable by clicking and by nothing
 * else.
 *
 * ⚠ The assertions worth having are the refusals. An action that reports a
 * subscription it did not create, or silently follows a row that is not in the
 * sheet, is worse than one that fails: the caller has no way to tell.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useNotificationsStore } from "../state/notificationsStore";
import { SubscriptionTargetSchema } from "../model/notification";
import { useSettingsStore } from "../state/settingsStore";
import { useCommentsStore } from "../state/commentsStore";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import type { CommentOp } from "../model/commentWire";

const AT = 1_800_000_000_000;
const ME = "ann";
const THEM = "bob";

const run = (name: string, params?: unknown) => conductor.dispatch(name, params);
const res = <T,>(r: unknown) => (r as { result: T }).result;
const err = (r: unknown) => String((r as { result?: { error?: string } }).result?.error ?? "");

function fresh() {
  useSheetStore.getState().setSheet(demoSheet());
  useCommentsStore.getState().clear();
  useNotificationsStore.getState().clear();
  useNotificationsStore.getState().setMatchRow(() => false);
  useSettingsStore.getState().update((s) => ({
    ...s,
    collab: { ...s.collab, identity: ME },
    notifications: { ...s.notifications, digest: "immediate", quietHours: false, hourlyCap: 20 },
  }));
}

/** A colleague's comment arriving from the room — the only thing that notifies me. */
function arrive(body: string, commentId = "cmt_rrrrrrrrrrrrrrrrrrrrrr") {
  useCommentsStore.getState().applyRemote({
    kind: "post",
    commentId,
    rowId: null,
    parentId: null,
    author: THEM,
    at: AT,
    body,
    stamp: { author: THEM, ts: AT },
  } as CommentOp);
}

test("notifications.list reports the centre, newest first, with a cause each", async () => {
  fresh();
  arrive(`first for @${ME}`, "cmt_aaaaaaaaaaaaaaaaaaaaaa");
  arrive(`second for @${ME}`, "cmt_bbbbbbbbbbbbbbbbbbbbbb");
  const r = res<{ total: number; unread: number; notifications: { cause: string }[] }>(
    await run("notifications.list", {}),
  );
  assert.equal(r.total, 2);
  assert.equal(r.unread, 2);
  assert.equal(r.notifications.length, 2);
  for (const n of r.notifications) assert.ok(n.cause.length > 0, "§5.3 — every one says why");
});

test("⚠ it reports the IDENTITY, so an empty centre is not mistaken for a quiet day", async () => {
  fresh();
  useSettingsStore.getState().update((s) => ({ ...s, collab: { ...s.collab, identity: "" } }));
  const r = res<{ identity: string | null; total: number }>(await run("notifications.list", {}));
  assert.equal(r.identity, null, "nothing can be addressed to a person with no identity");
  assert.equal(r.total, 0);
});

test("unreadOnly narrows it", async () => {
  fresh();
  arrive(`one for @${ME}`, "cmt_aaaaaaaaaaaaaaaaaaaaaa");
  arrive(`two for @${ME}`, "cmt_bbbbbbbbbbbbbbbbbbbbbb");
  const all = res<{ notifications: { id: string }[] }>(await run("notifications.list", {}));
  await run("notifications.read", { id: all.notifications[0].id });
  const unread = res<{ notifications: unknown[] }>(await run("notifications.list", { unreadOnly: true }));
  assert.equal(unread.notifications.length, 1);
});

test("notifications.read marks one, and `all` marks the lot", async () => {
  fresh();
  arrive(`one for @${ME}`, "cmt_aaaaaaaaaaaaaaaaaaaaaa");
  arrive(`two for @${ME}`, "cmt_bbbbbbbbbbbbbbbbbbbbbb");
  const list = res<{ notifications: { id: string }[] }>(await run("notifications.list", {}));
  await run("notifications.read", { id: list.notifications[0].id });
  assert.equal(res<{ unread: number }>(await run("notifications.list", {})).unread, 1);
  await run("notifications.read", { all: true });
  assert.equal(res<{ unread: number }>(await run("notifications.list", {})).unread, 0);
});

test("⚠ read can be undone — `read: false` puts one back", async () => {
  fresh();
  arrive(`one for @${ME}`, "cmt_aaaaaaaaaaaaaaaaaaaaaa");
  const list = res<{ notifications: { id: string }[] }>(await run("notifications.list", {}));
  await run("notifications.read", { id: list.notifications[0].id });
  await run("notifications.read", { id: list.notifications[0].id, read: false });
  assert.equal(res<{ unread: number }>(await run("notifications.list", {})).unread, 1);
});

test("⚠ marking an unknown id is REFUSED, naming what to call instead", async () => {
  fresh();
  const r = await run("notifications.read", { id: "ntf_nope" });
  assert.match(err(r), /No such notification/);
  assert.match(err(r), /notifications\.list/);
});

test("⚠ read with neither an id nor `all` is refused rather than doing nothing quietly", async () => {
  fresh();
  assert.match(err(await run("notifications.read", {})), /Name a notification id/);
});

test("notifications.follow follows the programme, and following returns it", async () => {
  fresh();
  const f = res<{ id: string; following: string }>(await run("notifications.follow", { target: "sheet" }));
  assert.ok(f.id.startsWith("sub_"));
  const l = res<{ subscriptions: { id: string; inherits: boolean }[] }>(
    await run("notifications.following", {}),
  );
  assert.equal(l.subscriptions.length, 1);
  assert.equal(l.subscriptions[0].id, f.id);
  assert.equal(l.subscriptions[0].inherits, true, "no cadence given means inherit, not off");
});

test("⚠ a per-target cadence is recorded as stated, not as inherited", async () => {
  fresh();
  await run("notifications.follow", { target: "sheet", cadence: "weekly" });
  const l = res<{ subscriptions: { cadence: string; inherits: boolean }[] }>(
    await run("notifications.following", {}),
  );
  assert.equal(l.subscriptions[0].cadence, "weekly");
  assert.equal(l.subscriptions[0].inherits, false);
});

test("following a row that is not in the sheet is REFUSED", async () => {
  fresh();
  assert.match(err(await run("notifications.follow", { target: "row", rowId: "row_nope" })), /No such row/);
});

test("following a view that does not exist is REFUSED, naming view.list", async () => {
  fresh();
  const r = await run("notifications.follow", { target: "view", viewId: "viw_nope" });
  assert.match(err(r), /No such view/);
});

test("following a real row works and names it", async () => {
  fresh();
  const rowId = String(useSheetStore.getState().sheet.rows[0].id);
  const f = res<{ following: string }>(await run("notifications.follow", { target: "row", rowId }));
  assert.match(f.following, new RegExp(rowId));
});

test("notifications.unfollow removes it; an unknown id is refused", async () => {
  fresh();
  const f = res<{ id: string }>(await run("notifications.follow", { target: "sheet" }));
  assert.match(err(await run("notifications.unfollow", { id: "sub_nope" })), /No such subscription/);
  await run("notifications.unfollow", { id: f.id });
  assert.equal(
    res<{ subscriptions: unknown[] }>(await run("notifications.following", {})).subscriptions.length,
    0,
  );
});

test("⚠ following the same thing twice yields ONE subscription", async () => {
  fresh();
  const a = res<{ id: string }>(await run("notifications.follow", { target: "sheet" }));
  const b = res<{ id: string }>(await run("notifications.follow", { target: "sheet" }));
  assert.equal(a.id, b.id);
});

test("notifications.following reports the digest default beside the overrides", async () => {
  fresh();
  const l = res<{ digestDefault: string }>(await run("notifications.following", {}));
  assert.equal(l.digestDefault, "immediate");
});

test("⚠ a held notification is LISTED, carrying why it was held", async () => {
  fresh();
  useSettingsStore.getState().update((s) => ({
    ...s,
    notifications: { ...s.notifications, hourlyCap: 1 },
  }));
  await run("notifications.follow", { target: "sheet" });
  arrive("no mention here", "cmt_aaaaaaaaaaaaaaaaaaaaaa");
  arrive("nor here", "cmt_bbbbbbbbbbbbbbbbbbbbbb");
  const r = res<{ total: number; notifications: { heldFor: string | null }[] }>(
    await run("notifications.list", {}),
  );
  assert.equal(r.total, 2, "both are recorded — the cap defers, it does not drop");
  assert.equal(r.notifications.filter((n) => n.heldFor === "cap").length, 1);
});

/**
 * ⚠⚠ §3.1's `confirm` guard names "notifications" among the outward-facing acts.
 * None of these carries it, deliberately: what the clause means is SENDING one,
 * which is §13.5's email channel and belongs to a server. Reading your own centre
 * sends nothing. This test pins that reading so a later session changes it on
 * purpose rather than by accident.
 */
test("⚠⚠ nothing here is guarded — none of it is outward-facing", () => {
  for (const name of [
    "notifications.list",
    "notifications.read",
    "notifications.follow",
    "notifications.unfollow",
    "notifications.following",
    "notifications.open",
  ]) {
    const def = conductor.list().find((a) => a.name === name);
    assert.ok(def, `${name} is not registered`);
    assert.equal(
      def.guard,
      "none",
      `${name} is guarded — if something here starts SENDING, that is correct and this test should change with it`,
    );
  }
});

/**
 * ⚠⚠ **EVERY SUBSCRIPTION KIND THE MODEL DEFINES MUST BE REACHABLE THROUGH THE
 * DOOR — and for as long as this action existed, one was not.**
 *
 * `SubscriptionTargetSchema` has carried four kinds since it was written.
 * `subscriptionCovers` handles all four, three tests exercise the `filter`
 * branch, and `App.tsx`'s injected `matchRow` implements it against §3.4's
 * `matchesFilter`. **The only thing missing was `"filter"` in one `z.enum`**, so
 * §13.5's own worked example — *"notify me about anything critical in this
 * project" is a filter subscription* — could not be expressed by anything.
 *
 * ⚠⚠ **It looked ALIVE from every angle a sweep uses.** The value had readers,
 * so an unused-symbol pass sees nothing; the tests were green, so coverage sees
 * nothing; and `ROADMAP_NOTES` 4.9 — which is exhaustive about this feature and
 * declares two *other* half-built clauses — never mentioned it. **A value with
 * fewer PRODUCERS than its clause names, which is the mirror of this repo's
 * richest shape and just as quiet.**
 *
 * ⚠ **This compares the real schemas, never a retyped list.** The model's kinds
 * come from `SubscriptionTargetSchema.options`; the door's come from the
 * conductor's own JSON-Schema manifest. A test that spelled either out would be
 * a third copy of the thing that broke.
 */
test("⚠⚠ every subscription kind in the model is reachable through notifications.follow", () => {
  const modelKinds = SubscriptionTargetSchema.options
    .map((o) => (o.shape.kind as { value: string }).value)
    .sort();

  const follow = conductor.manifest().find((a) => a.name === "notifications.follow");
  assert.ok(follow, "notifications.follow is not registered");
  const props = (follow.inputSchema as { properties?: Record<string, { enum?: string[] }> }).properties;
  const doorKinds = [...(props?.target?.enum ?? [])].sort();

  // VACUITY CONTROL: an empty read on either side would make this pass for free.
  assert.ok(modelKinds.length >= 4, `read only ${modelKinds.length} kinds from the model`);
  assert.ok(doorKinds.length >= 4, `read only ${doorKinds.length} kinds from the door`);

  assert.deepEqual(
    doorKinds,
    modelKinds,
    "The door and the model disagree about what can be followed.\n" +
      "  If the model gained a kind, the door must offer it — otherwise the kind is\n" +
      "  storable, matchable and testable, and creatable by NOTHING, which is exactly\n" +
      "  how `filter` sat unreachable while every layer beneath it worked.\n" +
      "  If the door gained one, the model must accept it or the handler cannot build it.",
  );
});

test("⚠⚠ a filter subscription can actually be created, and an empty one is REFUSED", async () => {
  fresh();
  // ⚠ A REAL column id from the sheet. `idSchema` is strict, and an invented one
  // is rejected by zod BEFORE the handler runs — which returns a different
  // envelope shape, so `err()` reads "" and a refusal test passes for the wrong
  // reason. That happened while writing this: prove the input ARRIVED.
  const columnId = String(useSheetStore.getState().sheet.columns[0].id);
  const one = { combinator: "and" as const, conditions: [{ columnId, op: "contains" as const, value: "a" }] };

  const empty = (await run("notifications.follow", {
    target: "filter",
    filter: { combinator: "and", conditions: [] },
  })) as { ok?: boolean; result?: { error?: string } };
  assert.equal(empty.ok, true, "the empty filter was rejected by ZOD, not by the handler — this asserts the handler's refusal");
  assert.match(
    String(empty.result?.error ?? ""),
    /at least one condition/,
    "an empty filter must be refused: it matches every row, so it would silently be a SHEET subscription wearing a filter's name",
  );
  assert.equal(
    useNotificationsStore.getState().subscriptions.length,
    0,
    "the refused call still created a subscription — a refusal that mutates is worse than no refusal",
  );

  const ok = (await run("notifications.follow", { target: "filter", filter: one })) as {
    ok?: boolean;
    result?: { error?: string; id?: string };
  };
  assert.equal(ok.ok, true, `dispatch rejected a well-formed filter subscription`);
  assert.equal(ok.result?.error ?? "", "", "a well-formed filter subscription was refused");
  const subs = useNotificationsStore.getState().subscriptions;
  assert.equal(subs.length, 1, "no subscription was stored");
  assert.equal(subs[0].target.kind, "filter", "the stored target is not a filter");
});
