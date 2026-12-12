import test from "node:test";
import assert from "node:assert/strict";
import { useResourcePoolStore } from "./resourcePoolStore";
import { useCostCodeStore } from "./costCodeStore";
import { ResourceSchema } from "../model/resource";
import { CostCodeSchema } from "../model/costCode";
import { createRuleSet, RuleSetSchema } from "../model/ruleSet";

/**
 * What a store CREATES must be something its own reader accepts.
 *
 * ⚠⚠ **This is the class that ate §14.** `permissionsStore.addAssignment` built
 * `{ ...a, id }` with no validation, so the panel's draft — a principal of `""`
 * — went into the store, was written to disk, and was **silently dropped on
 * load** by a schema that requires one character. Add an assignment, restart,
 * gone.
 *
 * ⚠ The reason it was the only store to suffer it is worth pinning rather than
 * remembering: **every other creation path validates on the way in.**
 * `resourcePoolStore.add` and `costCodeStore.add` call `Schema.parse`,
 * `createRuleSet` calls `RuleSetSchema.parse`, and `notificationsStore.persist`
 * re-parses the whole blob through `parseStoredCentres` before writing. So the
 * round trip holds *by construction* in those, and the guard needed is against
 * somebody writing a new `add` without the `parse`.
 *
 * ⚠ **`permissionsStore` was the outlier TWICE** — the only dotted config name
 * (#51) and the only unvalidated creator (#54). Two independent defects in one
 * file, each invisible on its own, and the first hid the second.
 *
 * ## ⚠ Why this is behavioural and not a grep
 *
 * A source search for `Schema.parse` in an `add:` would pass on a `parse` that
 * validated the wrong thing. These call the real creators and check the real
 * schemas, which is the property that actually matters.
 */

test("⚠ a resource created with the minimum the panel can give it is readable back", () => {
  /**
   * The panel's Add button passes the kind and whatever is typed — which may be
   * nothing, because the button is not disabled on an empty field.
   *
   * ⚠ Written first as `add("labour", "")`, which threw a `ZodError` and looked
   * exactly like the §14 defect in a second store. **It was my test that was
   * wrong**: `labour` is not a `ResourceKind` — the vocabulary is person, crew,
   * equipment, material. ✅ Driving settled it in one click: the real panel
   * creates "Untitled resource" and does not throw. **A sweep reporting live
   * code as dead, one more time, and the app was right.**
   */
  const created = useResourcePoolStore.getState().add("person", "");
  assert.equal(
    ResourceSchema.safeParse(created).success,
    true,
    "resourcePoolStore.add produced something parseResources would drop on load",
  );
  assert.equal(
    created.name,
    "Untitled resource",
    "an empty name should be defaulted, not stored blank",
  );
});

test("⚠ a cost code created with the minimum is readable back", () => {
  // ⚠ `add("")` is the empty-code case — the store defaults it to "NEW" rather
  // than storing a blank, which is exactly the defence permissions lacked.
  const created = useCostCodeStore.getState().add("");
  assert.equal(
    CostCodeSchema.safeParse(created).success,
    true,
    "costCodeStore.add produced something parseCostCodes would drop on load",
  );
  assert.equal(created.code, "NEW", "an empty code should be defaulted, not stored blank");
});

test("⚠ a rule set created with an empty name is readable back", () => {
  const created = createRuleSet("", []);
  assert.equal(RuleSetSchema.safeParse(created).success, true);
  assert.equal(created.name, "Untitled", "an empty name should be defaulted, not stored blank");
});

test("⚠⚠ the counter-example: an assignment is NOT validated at creation", async () => {
  /**
   * ⚠ Asserted deliberately, as the reason `permissionsStore.persist` has to
   * filter. If somebody later makes `addAssignment` validate, this fails and
   * points at the filter and the panel's notice, which would then be dead code
   * rather than load-bearing.
   *
   * ⚠ Called through the STORE rather than reasoned about, because the claim is
   * about what the store does, not about what the schema says.
   */
  const { usePermissionsStore, isSaveableAssignment } = await import("./permissionsStore");
  const created = usePermissionsStore.getState().addAssignment({
    principal: { kind: "user", id: "" },
    role: "viewer",
    scope: "sheet",
    objectId: "",
  });
  assert.equal(
    isSaveableAssignment(created),
    false,
    "an empty-principal assignment is saveable now — persist's filter and the panel's notice are stale",
  );
});
