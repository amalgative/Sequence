/**
 * §14's assignments and §13.1's mention grants — **the writers, and the
 * one-grant-per-person rule.**
 *
 * ⚠⚠ **SIX MUTANTS SURVIVED HERE AND THERE WAS NO TEST FILE FOR THIS MODULE.**
 * It is "reached" only because another test imports it in passing, which is the
 * distinction sweep thirteen's control drew: **a module being loaded is not the
 * same as a symbol being exercised.**
 *
 * ⛔⛔ **ONE OF THEM IS A PERMISSIONS DEFECT, NOT A BOOKKEEPING ONE.**
 * `addMentionGrant`'s duplicate check is `principal && rowId && sheetId`; with
 * `||` it matches on ANY of the three, so **the first grant to that person on
 * any row is returned instead of a new one** — mentioning somebody on a second
 * row hands back the grant for the first, and they never get sight of the row
 * they were actually mentioned on. `removeMentionGrant` has the mirror: `=== id`
 * revokes everything EXCEPT the grant asked about.
 *
 * ⚠ Revocation is the half that matters most. §13.1's rule is that one grant per
 * person per row keeps revoking from being *"a game of whack-a-mole"*, and both
 * mutants make it exactly that while the suite stays green.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { usePermissionsStore } from "./permissionsStore";
import type { Assignment, MentionGrant } from "../model/permissions";

function reset(): void {
  usePermissionsStore.setState({ assignments: [], dynamicViews: [], mentionGrants: [] });
}
const grants = () => usePermissionsStore.getState().mentionGrants;
const assignments = () => usePermissionsStore.getState().assignments;

const mention = (who: string, rowId: string, sheetId = "sheet_1"): Omit<MentionGrant, "id"> => ({
  principal: { kind: "user", id: who },
  sheetId,
  rowId,
  grantedBy: "morgan",
  at: 1_800_000_000_000,
});
const seat = (who: string, role: Assignment["role"] = "editor"): Omit<Assignment, "id"> => ({
  principal: { kind: "user", id: who },
  role,
  scope: "sheet",
  objectId: "sheet_1",
});

test("⛔⛔ one grant per person PER ROW — a second row is a second grant", () => {
  /**
   * ⚠⚠ The `||` mutant returns the FIRST grant for that person whatever row is
   * asked about, so somebody mentioned on row 2 silently keeps only their sight
   * of row 1. **Three axes vary here — person, row, sheet — because `||` matches
   * on any one of them and a fixture varying only one cannot tell them apart.**
   */
  reset();
  const store = () => usePermissionsStore.getState();
  const first = store().addMentionGrant(mention("ana", "row_1"));
  const otherRow = store().addMentionGrant(mention("ana", "row_2"));
  const otherPerson = store().addMentionGrant(mention("ben", "row_1"));
  const otherSheet = store().addMentionGrant(mention("ana", "row_1", "sheet_2"));

  assert.equal(new Set([first.id, otherRow.id, otherPerson.id, otherSheet.id]).size, 4,
    "two different mentions were collapsed into one grant");
  assert.equal(grants().length, 4);
});

test("⚠ the SAME person on the SAME row of the SAME sheet is one grant — the control", () => {
  // Without this the test above would pass against a store that never deduped.
  reset();
  const store = () => usePermissionsStore.getState();
  const a = store().addMentionGrant(mention("ana", "row_1"));
  const b = store().addMentionGrant(mention("ana", "row_1"));
  assert.equal(a.id, b.id, "a repeated mention minted a second grant");
  assert.equal(grants().length, 1, "§13.1's revoke would have become whack-a-mole");
});

test("⛔⛔ revoking ONE grant leaves the others standing", () => {
  reset();
  const store = () => usePermissionsStore.getState();
  const a = store().addMentionGrant(mention("ana", "row_1"));
  const b = store().addMentionGrant(mention("ben", "row_2"));
  const c = store().addMentionGrant(mention("cat", "row_3"));
  usePermissionsStore.getState().removeMentionGrant(b.id);
  assert.deepEqual(grants().map((g) => g.id).sort(), [a.id, c.id].sort(),
    "revoking one grant revoked the wrong people");
});

test("⛔⛔ updating an assignment touches the named one and no other", () => {
  reset();
  const store = () => usePermissionsStore.getState();
  const a = store().addAssignment(seat("ana", "viewer"));
  const b = store().addAssignment(seat("ben", "viewer"));
  usePermissionsStore.getState().updateAssignment(b.id, { role: "admin" });
  assert.equal(assignments().find((x) => x.id === b.id)?.role, "admin", "the update did not land");
  assert.equal(assignments().find((x) => x.id === a.id)?.role, "viewer",
    "somebody else was promoted — a permissions change nobody made");
});

test("⛔⛔ removing an assignment takes the named one and no other", () => {
  reset();
  const store = () => usePermissionsStore.getState();
  const a = store().addAssignment(seat("ana"));
  const b = store().addAssignment(seat("ben"));
  const c = store().addAssignment(seat("cat"));
  usePermissionsStore.getState().removeAssignment(b.id);
  assert.deepEqual(assignments().map((x) => x.id).sort(), [a.id, c.id].sort(),
    "removing one seat removed the wrong people");
});

/* --- hydrate, and the web migration it performs once ----------------------- */

/**
 * ⚠⚠ **BUILT FROM A REAL MINTED ID, not a hand-written one.** The first draft
 * used `"permission_stored"`, `idSchema("permission")` refused it, and
 * `parseFile` — which drops each row that no longer validates — filtered it out
 * silently. **The test then failed against correct code**, which is the fixture
 * being wrong rather than the store, and exactly what `parseFile`'s per-row
 * tolerance is designed to do to bad data.
 */
function storedFile(): string {
  usePermissionsStore.setState({ assignments: [], dynamicViews: [], mentionGrants: [] });
  usePermissionsStore.getState().addAssignment(seat("ana", "admin"));
  const file = JSON.stringify({
    assignments: usePermissionsStore.getState().assignments,
    dynamicViews: [],
    mentionGrants: [],
  });
  usePermissionsStore.setState({ assignments: [], dynamicViews: [], mentionGrants: [] });
  return file;
}

test("⛔ hydrate takes the CURRENT file when there is one, and does not look at the legacy key", () => {
  /**
   * ⚠⚠ `if (blob !== null)` inverted reads the legacy web key even when the
   * current file exists — and then MIGRATES over it, so **a workspace's real
   * permissions would be replaced by whatever an old browser key still held.**
   * Neither branch was reachable from a test until `hydrate` gained its readers.
   */
  reset();
  const file = storedFile();
  let legacyRead = 0;
  return usePermissionsStore
    .getState()
    .hydrate(async () => file, () => (legacyRead++, null))
    .then(() => {
      assert.equal(assignments().length, 1, "the stored file was not loaded");
      assert.equal(assignments()[0].role, "admin");
      assert.equal(legacyRead, 0, "the legacy key was read even though a current file existed");
    });
});

test("⛔ with NO current file and NO legacy key, hydrate lands on empty rather than throwing", () => {
  // `if (legacy === null)` inverted takes the migration path on a null blob and
  // parses `null` as a file — the first launch of every new install.
  reset();
  return usePermissionsStore
    .getState()
    .hydrate(async () => null, () => null)
    .then(() => {
      assert.deepEqual(assignments(), []);
      assert.deepEqual(grants(), []);
    });
});

test("⚠ a legacy web blob IS migrated when there is no current file", () => {
  // The control for both mutants above: the migration path really does run, so
  // the assertions that it does NOT run are not vacuous.
  reset();
  const file = storedFile();
  return usePermissionsStore
    .getState()
    .hydrate(async () => null, () => file)
    .then(() => {
      assert.equal(assignments().length, 1, "the legacy blob was not migrated");
      assert.equal(assignments()[0].principal.id, "ana");
    });
});
