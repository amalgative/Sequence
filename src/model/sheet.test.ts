/**
 * The SHEET document schema — `spec.md` §1.1, §1.2.
 *
 * ⚠⚠ **This file had no test at all, and the mutation sweep cannot reach it.**
 * Found 2026-09-02 by asking which files generate ZERO mutants: `sheet.ts` is
 * `.default()` and `.record()` with no comparison, arithmetic or `&&` anywhere, so
 * the sweep's operators find nothing to change — it comes back "swept" having never
 * been measured. **The sweep measures branching code; this file has no branches.**
 *
 * ⚠⚠ **What its 23 defaults actually are is a BACKWARD-COMPATIBILITY contract**, and
 * the file says so field by field: *"a programme written before the Build link
 * existed still opens"*, *"a programme written before resourcing existed still
 * opens"*. A default that disappeared would not fail loudly — `undefined` would
 * simply arrive somewhere downstream that has always been handed an array.
 *
 * ⚠ So the test is: **open the oldest possible sheet — an id and a name — and
 * require every field to arrive defined and correct.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { CONSTRAINT_TYPES, HARD_CONSTRAINTS, RELATIONSHIP_TYPES, SheetSchema } from "./sheet";

/** The oldest sheet any build could have written: the two fields with no default. */
const minimal = () => SheetSchema.parse({ id: "sht_1", name: "Programme" });

test("⚠⚠ a sheet with only an id and a name opens, and NOTHING comes back undefined", () => {
  // The contract every `.default()` in the file exists for. A field that lost its
  // default would hand `undefined` to code that has always received a container.
  const sheet = minimal() as Record<string, unknown>;
  for (const [key, value] of Object.entries(sheet)) {
    assert.notEqual(value, undefined, `${key} arrived undefined — a default was lost`);
  }
  // …and the collections are EMPTY containers rather than null, which is what lets
  // every caller iterate without a guard.
  for (const key of ["columns", "rows", "baselines", "views", "formatRules", "periodBands", "quantityBindings", "scenarios", "fragnets", "impacts"]) {
    assert.deepEqual(sheet[key], [], `${key} is not an empty array`);
  }
  for (const key of ["barOverrides", "assignments", "costAllocations"]) {
    assert.deepEqual(sheet[key], {}, `${key} is not an empty record`);
  }
});

test("⚠⚠ §1.2 — a new sheet is a PLAIN TABLE: schedule, resourcing and costing all off", () => {
  // "A sheet is not a schedule until you say so." Defaulting any of these to true
  // would put system columns (§2.3) on every punch list and RFI register in the
  // product, and would put the rows under the date engine unasked.
  const sheet = minimal();
  assert.equal(sheet.scheduleEnabled, false);
  assert.equal(sheet.resourcingEnabled, false);
  assert.equal(sheet.costingEnabled, false);
});

test("⚠⚠ §7.2 / §8.1 — the three toggles are INDEPENDENT, each settable without the others", () => {
  // §7.2: "A project can run scheduling without resourcing indefinitely; most first
  // programmes do." §8.1's second clause: "a project may cost-load rows with fixed
  // amounts and no resources at all."
  //
  // ⚠⚠ **Three fixtures, not one.** A single all-on sheet cannot tell three
  // independent flags from one flag read three times — the shape this repository
  // records as "a guard over TWO identities needs THREE fixtures", one flag wider.
  const only = (key: "scheduleEnabled" | "resourcingEnabled" | "costingEnabled") =>
    SheetSchema.parse({ id: "sht_1", name: "P", [key]: true });

  const scheduled = only("scheduleEnabled");
  assert.equal(scheduled.scheduleEnabled, true);
  assert.equal(scheduled.resourcingEnabled, false, "enabling the schedule turned resourcing on");
  assert.equal(scheduled.costingEnabled, false, "enabling the schedule turned costing on");

  const resourced = only("resourcingEnabled");
  assert.equal(resourced.resourcingEnabled, true);
  assert.equal(resourced.scheduleEnabled, false);
  assert.equal(resourced.costingEnabled, false);

  // ⚠ The one §8.1 names explicitly: costing with NO resourcing must be expressible.
  const costed = only("costingEnabled");
  assert.equal(costed.costingEnabled, true);
  assert.equal(costed.resourcingEnabled, false, "fixed-cost-only budgeting is unreachable");
  assert.equal(costed.scheduleEnabled, false);
});

test("⚠ A16 — an empty `roomId` is a REAL state, not a missing value", () => {
  // "A project with no room has no authority to defer to, so there the file is
  // simply all there is." Defaulting to null instead would make the solo desktop
  // case a third mode rather than this one with an empty room.
  assert.equal(minimal().roomId, "");
  assert.equal(SheetSchema.parse({ id: "sht_1", name: "P", roomId: "room_9" }).roomId, "room_9");
});

test("⚠ §6.8 — a sheet with no default view says so with null, not with an empty string", () => {
  assert.equal(minimal().defaultViewId, null);
});

test("⚠ a sheet still needs an id and a NON-EMPTY name — the control", () => {
  // Without this, a schema that had quietly become all-optional would satisfy every
  // test above by defaulting the whole document into existence.
  assert.throws(() => SheetSchema.parse({ name: "P" }), "a sheet with no id was accepted");
  assert.throws(() => SheetSchema.parse({ id: "sht_1" }), "a sheet with no name was accepted");
  assert.throws(() => SheetSchema.parse({ id: "sht_1", name: "" }), "a sheet with an empty name was accepted");
});

test("⚠⚠ §4.5 — HARD_CONSTRAINTS is a strict subset of CONSTRAINT_TYPES, and the right one", () => {
  // These drive float negative and are counted by §5.4's quality check. A name that
  // drifted out of the vocabulary would silently stop being counted — the set would
  // still exist, still be a Set, and simply never match.
  for (const c of HARD_CONSTRAINTS) {
    assert.ok(CONSTRAINT_TYPES.includes(c), `${c} is not a constraint type`);
  }
  assert.deepEqual([...HARD_CONSTRAINTS].sort(), ["finishNoLaterThan", "mustFinishOn", "mustStartOn", "startNoLaterThan"]);
  // ⚠ And the ones that must NOT be hard — the control. `asap`/`alap` and the two
  // "no earlier than" constraints cannot push a date backwards into negative float.
  for (const soft of ["asap", "alap", "startNoEarlierThan", "finishNoEarlierThan"] as const) {
    assert.equal(HARD_CONSTRAINTS.has(soft), false, `${soft} was counted as a hard constraint`);
  }
});

test("⚠ §4.4 — the four relationship types, in the spec's order", () => {
  assert.deepEqual([...RELATIONSHIP_TYPES], ["FS", "SS", "FF", "SF"]);
});
