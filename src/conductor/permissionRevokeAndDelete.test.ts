/**
 * §14.1's `permission.revoke` and §14.2's `permission.deleteView` — the two rows
 * that decide WHICH thing gets removed. Both are destructive, and both are wrong
 * in the quiet direction.
 *
 * ⛔⛔ **`permission.deleteView` IS THE DANGEROUS ONE.** It is the id-or-name twin
 * again, and the recorded mutant inverts the **id** half:
 *
 * ```ts
 * perms().dynamicViews.find((v) => v.id !== view) ?? perms().dynamicViews.find((v) => v.name === view);
 * ```
 *
 * ▶▶ **Inverted, `find` returns the FIRST view that is not the one asked for, the
 * `??` never runs, and `removeDynamicView(found.id)` deletes THAT.** With two
 * views, deleting B by id removes A instead — and the answer says
 * `deleted: "<A's name>"`, so a caller reading it sees a successful deletion of a
 * view they did not name. **Nothing errors, and a permission rule is gone.**
 * ⚠ A fixture of ONE view cannot see it: the inverted `find` returns undefined,
 * falls through to the name lookup, misses, and the action merely refuses — which
 * reads as a bug rather than as the wrong view being destroyed.
 *
 * ⚠⚠ **`permission.revoke`'s guard needs TWO fixtures, not one, because the two
 * readings swap which input they get wrong.** `some((a) => a.id === id)` inverted
 * is `some((a) => a.id !== id)`:
 *
 * | assignments | asking for | original | mutant |
 * |---|---|---|---|
 * | two | an id that does NOT exist | refuses | **accepts, and reports it revoked** |
 * | one | that one's REAL id | revokes it | **refuses a valid revoke** |
 *
 * ▶▶ So both are asserted. The two-assignment case is the one that matters —
 * the answer `{ revoked: <id> }` is returned for an id the store never held, and
 * a caller has no way to tell that from a real revocation.
 *
 * ⚠ These actions are authoring-only (invariant 6: nothing is enforced until the
 * server), which is exactly why the ANSWER is the whole product. There is no
 * downstream effect to notice the mistake later.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { usePermissionsStore } from "../state/permissionsStore";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";

const ok = <T,>(r: { ok: boolean; result?: unknown }): T => {
  assert.equal(r.ok, true, `dispatch failed: ${String((r.result as { error?: unknown })?.error)}`);
  return r.result as T;
};
const errOf = (r: { ok: boolean; result?: unknown }) =>
  String((r.result as { error?: string } | undefined)?.error ?? "");

const assignments = () => usePermissionsStore.getState().assignments;
const views = () => usePermissionsStore.getState().dynamicViews;

const A1 = "permission_one", A2 = "permission_two";
const MISSING = "permission_that_does_not_exist";

const assignment = (id: string, who: string) => ({
  id,
  principal: { kind: "user" as const, id: who },
  role: "viewer",
  scope: "sheet",
  objectId: "",
});

const view = (id: string, name: string) => ({
  id,
  name,
  rows: { combinator: "and", conditions: [] },
  columnIds: [],
  editableColumnIds: [],
  principals: [],
});

/** ⚠ TWO of each — see the header for why one of either cannot see its mutant. */
function reset(assignmentCount: 1 | 2 = 2) {
  useSheetStore.getState().setSheet(demoSheet());
  usePermissionsStore.setState({
    assignments: (assignmentCount === 2
      ? [assignment(A1, "ana"), assignment(A2, "ben")]
      : [assignment(A1, "ana")]) as never,
    dynamicViews: [view("dynamicView_alpha", "Alpha"), view("dynamicView_bravo", "Bravo")] as never,
  });
}

test("⚠ the fixture holds TWO views and TWO assignments, with distinct ids", () => {
  reset();
  assert.equal(views().length, 2, "one view cannot show a delete landing on the wrong one");
  assert.equal(assignments().length, 2);
  assert.notEqual(views()[0].id, views()[1].id);
});

// ── permission.deleteView — the id half of the lookup twin ──────────────────

test("⚠⚠ deleting a view BY ID removes THAT view and leaves the other standing", async () => {
  reset();
  const r = ok<{ deleted: string }>(
    await conductor.dispatch("permission.deleteView", { view: "dynamicView_bravo" }),
  );
  assert.equal(r.deleted, "Bravo", "the answer names a view that was not the one asked for");
  assert.equal(views().length, 1);
  assert.equal(views()[0].name, "Alpha", "the WRONG view was deleted");
});

test("⚠ and deleting the other one by id is symmetric — neither is right by position", async () => {
  reset();
  const r = ok<{ deleted: string }>(
    await conductor.dispatch("permission.deleteView", { view: "dynamicView_alpha" }),
  );
  assert.equal(r.deleted, "Alpha");
  assert.equal(views()[0].name, "Bravo");
});

test("⚠ deleting by NAME still works — the `??` half the id mutant short-circuits past", async () => {
  reset();
  const r = ok<{ deleted: string }>(await conductor.dispatch("permission.deleteView", { view: "Bravo" }));
  assert.equal(r.deleted, "Bravo");
  assert.equal(views()[0].name, "Alpha");
});

test("⛔ KNOWN NEGATIVE: an id matching nothing is refused, and deletes nothing", async () => {
  reset();
  const r = await conductor.dispatch("permission.deleteView", { view: "no_such_view" });
  assert.match(errOf(r), /No dynamic view/);
  assert.equal(views().length, 2, "a refused delete still removed a view");
});

// ── permission.revoke — the guard, in both directions ───────────────────────

test("⚠⚠ revoking an id that does NOT exist is refused, not reported as revoked", async () => {
  reset(2);
  const r = await conductor.dispatch("permission.revoke", { id: MISSING });
  assert.match(errOf(r), /No assignment/, "an assignment the store never held was reported revoked");
  assert.equal(assignments().length, 2, "a refused revoke changed the store");
});

test("⚠⚠ and with ONE assignment, revoking its real id still works", async () => {
  reset(1);
  const r = ok<{ revoked: string }>(await conductor.dispatch("permission.revoke", { id: A1 }));
  assert.equal(r.revoked, A1);
  assert.equal(assignments().length, 0, "a valid revoke was refused");
});

test("⚠ revoking one of two removes exactly that one", async () => {
  reset(2);
  ok(await conductor.dispatch("permission.revoke", { id: A2 }));
  assert.deepEqual(assignments().map((a) => a.id), [A1]);
});
