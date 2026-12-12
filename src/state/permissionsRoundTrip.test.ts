import test from "node:test";
import assert from "node:assert/strict";
import { AssignmentSchema } from "../model/permissions";
import { isSaveableAssignment } from "./permissionsStore";
import { newId } from "../model/ids";

/**
 * What is written must be readable back.
 *
 * ⚠⚠ **`+ Add assignment` created a draft the reader refuses.** The panel makes
 * a row with `principal.id: ""` so it can be filled in; `AssignmentSchema`
 * requires at least one character. The draft was written to
 * `permissions.json` and then **silently dropped** by `parseFile` on the next
 * load — add an assignment, restart, and it is simply gone.
 *
 * ⚠ Nobody could see this until #51, because until then the file was never
 * written at all. One defect hid the other.
 *
 * ## ⚠ Why this is a schema test and not a store test
 *
 * There is **no `localStorage` in Node**, so a store test that goes through
 * `configLoad`/`configSave` gets an empty result whatever the code does — this
 * repo has already shipped a concurrency test written that way, which passed
 * against the bug it was written to catch. So the round-trip RULE is asserted
 * against the schema directly, and the two places that enforce it are named
 * here rather than exercised: `permissionsStore.persist` filters on
 * `AssignmentSchema.safeParse`, and `PermissionsPanel` shows "not saved until
 * you name somebody" on the same condition.
 */

/**
 * ⚠ `newId`, not a string literal — a permission id is a BRANDED type, so a
 * hand-written `"perm_…"` does not typecheck against `Assignment`. `npm test`
 * runs `tsc` first, so that failure prints no `# pass` line at all: read the
 * tail, never a grep.
 */
const draft = {
  id: newId("permission"),
  principal: { kind: "user" as const, id: "" },
  role: "viewer" as const,
  scope: "sheet" as const,
  objectId: "",
};

test("⚠⚠ the draft row the panel creates is NOT readable back", () => {
  // If this ever starts passing, the schema has been relaxed and the filter in
  // `persist` is now silently discarding rows it no longer needs to.
  const r = AssignmentSchema.safeParse(draft);
  assert.equal(r.success, false, "an empty principal parses now — re-check persist's filter");
  assert.deepEqual(
    r.success === false ? r.error.issues[0].path : [],
    ["principal", "id"],
    "the reason a draft is unreadable moved — the panel's notice names the principal",
  );
});

test("naming somebody makes it readable, which is what the notice promises", () => {
  const named = { ...draft, principal: { ...draft.principal, id: "ada@example.com" } };
  assert.equal(AssignmentSchema.safeParse(named).success, true);
});

test("⚠⚠ a name of pure whitespace is not a name, and BOTH sides agree", () => {
  /**
   * ⚠ This is the case that forced one shared predicate. `AssignmentSchema`'s
   * `min(1)` COUNTS a space, so a first draft of this fix had the store saving
   * `" "` while the panel — which trimmed — told the user it was not saved.
   * The notice would have been a lie in the one corner nobody tests.
   */
  const spaces = { ...draft, principal: { ...draft.principal, id: " " } };
  assert.equal(
    AssignmentSchema.safeParse(spaces).success,
    true,
    "the schema still accepts a bare space — which is exactly why the predicate trims",
  );
  assert.equal(isSaveableAssignment(spaces), false, "a space must not be saveable");
  assert.equal(isSaveableAssignment(draft), false, "an empty principal must not be saveable");
  assert.equal(
    isSaveableAssignment({ ...draft, principal: { ...draft.principal, id: "ada@example.com" } }),
    true,
  );
});
