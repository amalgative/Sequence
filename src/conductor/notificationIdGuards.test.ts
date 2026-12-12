/**
 * §13's `notifications.read` and `notifications.follow` — the two "does this id
 * exist" guards. Sweep twenty-three left both alive.
 *
 * ```ts
 * if (!s.notifications.some((n) => n.id === id))            return { error: … };
 * if (!store().sheet.views.some((v) => String(v.id) === viewId)) return { error: … };
 * ```
 *
 * ⚠⚠ **A `some(... === id)` GUARD INVERTS INTO A GUARD THAT IS TRUE FOR
 * EVERYTHING, AND THE TWO READINGS SWAP WHICH INPUT THEY GET WRONG.** So one
 * fixture cannot test either of them:
 *
 * | collection holds | asking for | original | mutant |
 * |---|---|---|---|
 * | two | an id that does NOT exist | refuses | **accepts, and reports success** |
 * | one | that one's REAL id | works | **refuses a valid call** |
 *
 * ▶▶ **Both are asserted for both actions.** The two-item case is the one that
 * matters: `notifications.read` answers `{ id, read: true }` for a notification
 * the store never held, and `notifications.follow` creates a REAL subscription to
 * a view that does not exist — a subscription nothing will ever fire, which reads
 * as "following" until somebody wonders why they hear nothing.
 *
 * ⚠ **`notifications.read` has an `all` branch in front of the guard**, so a test
 * that marks everything read never reaches the line at all. The guard is only on
 * the by-id path.
 *
 * ⚠ `follow`'s view id is compared as `String(v.id)`, so the fixture uses the id
 * the store actually holds rather than a literal — a hand-written id would test
 * the comparison against a value the product never produces.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useNotificationsStore } from "../state/notificationsStore";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

const ok = <T,>(r: { ok: boolean; result?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r.result as { error?: unknown })?.error)}`);
  return r.result as T;
};
const errOf = (r: { ok: boolean; result?: unknown }) =>
  String((r.result as { error?: string } | undefined)?.error ?? "");

const N1 = "notification_one", N2 = "notification_two";
const MISSING_N = "notification_that_does_not_exist";
const MISSING_V = "view_that_does_not_exist";

const notification = (id: string) => ({
  id,
  at: 1_760_000_000_000,
  kind: "comment" as const,
  recipient: "ana",
  actor: "ben",
  rowId: null,
  commentId: "comment_one",
  cause: "said something",
  read: false,
  heldFor: null,
});

const notes = () => useNotificationsStore.getState().notifications;
const subs = () => useNotificationsStore.getState().subscriptions;

/** ⚠ `count` is the whole point — see the table in the header. */
function resetNotifications(count: 1 | 2) {
  useNotificationsStore
    .getState()
    .load((count === 2 ? [notification(N1), notification(N2)] : [notification(N1)]) as never, []);
}

/** Saved views on the sheet, `count` of them, and their real ids. */
function resetViews(count: 1 | 2) {
  useSheetStore.getState().setSheet(demoSheet());
  const ids = [useSheetStore.getState().saveView("First")];
  if (count === 2) ids.push(useSheetStore.getState().saveView("Second"));
  useNotificationsStore.getState().load([], []);
  return ids.map(String);
}

// ── notifications.read ──────────────────────────────────────────────────────

test("⚠⚠ marking an id that does NOT exist is refused, not reported as read", async () => {
  resetNotifications(2);
  const r = await conductor.dispatch("notifications.read", { id: MISSING_N });
  assert.match(errOf(r), /No such notification/, "a notification the store never held was reported read");
  assert.equal(notes().some((n) => n.read), false, "a refused call still marked something read");
});

test("⚠⚠ and with ONE notification, marking its real id still works", async () => {
  resetNotifications(1);
  const r = ok<{ id: string; read: boolean }>(await conductor.dispatch("notifications.read", { id: N1 }));
  assert.equal(r.id, N1);
  assert.equal(notes().find((n) => n.id === N1)!.read, true, "a valid mark-read was refused");
});

test("⚠ marking one of two touches only that one", async () => {
  resetNotifications(2);
  ok(await conductor.dispatch("notifications.read", { id: N2 }));
  assert.equal(notes().find((n) => n.id === N2)!.read, true);
  assert.equal(notes().find((n) => n.id === N1)!.read, false);
});

test("⛔ KNOWN NEGATIVE: the `all` branch sits in FRONT of the guard and never reaches it", async () => {
  resetNotifications(2);
  const r = ok<{ marked: string }>(await conductor.dispatch("notifications.read", { all: true }));
  assert.equal(r.marked, "all");
  assert.equal(notes().every((n) => n.read), true);
});

// ── notifications.follow ────────────────────────────────────────────────────

test("⚠⚠ following a view id that does NOT exist is refused, and creates no subscription", async () => {
  resetViews(2);
  const r = await conductor.dispatch("notifications.follow", { target: "view", viewId: MISSING_V });
  assert.match(errOf(r), /No such view/, "a subscription was created to a view that does not exist");
  assert.equal(subs().length, 0, "a refused follow still subscribed");
});

test("⚠⚠ and with ONE saved view, following its real id still works", async () => {
  const [only] = resetViews(1);
  const r = ok<{ following: string }>(
    await conductor.dispatch("notifications.follow", { target: "view", viewId: only }),
  );
  assert.match(r.following, new RegExp(only), "a valid follow was refused");
  assert.equal(subs().length, 1);
});

test("⚠ following one of two saved views subscribes to that one", async () => {
  const ids = resetViews(2);
  ok(await conductor.dispatch("notifications.follow", { target: "view", viewId: ids[1] }));
  assert.equal(subs().length, 1);
  assert.match(String(JSON.stringify(subs()[0])), new RegExp(ids[1]));
});
