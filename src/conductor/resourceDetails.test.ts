/**
 * §7.1's per-kind resource attributes — `leadTimeDays`, `unitOfMeasure`,
 * `supplier` and `tags`.
 *
 * ⚠⚠ **All four had NO WRITER.** They were declared on `ResourceSchema`,
 * persisted into every workspace, and settable by nothing: the Resources panel
 * edits rates and capacity and spreads the rest of the resource through
 * untouched, and no action took them. Found 2026-08-20 by sweeping all 367 zod
 * schema fields in `src` for a code reference outside their own declaration —
 * seven had none, and four of them were these.
 *
 * ⚠ The product pointed at them twice while they could not be set: the panel
 * tells a material's user that "lead time and unit cost carry its availability",
 * and `ResourceSchema`'s own refusal of a material's capacity curve says "Use
 * lead time and unit cost instead".
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useResourcePoolStore } from "../state/resourcePoolStore";

function reset(kind: "person" | "crew" | "equipment" | "material", name: string) {
  useResourcePoolStore.setState({ pool: [] });
  return useResourcePoolStore.getState().add(kind, name);
}
const poolFind = (id: string) => useResourcePoolStore.getState().pool.find((r) => r.id === id)!;

test("⚠⚠ every one of the four can now be SET, which is the whole defect", async () => {
  const r = reset("material", "C40 concrete");
  const res = await conductor.dispatch("resource.setDetails", {
    resource: r.id,
    leadTimeDays: 14,
    unitOfMeasure: "m³",
    supplier: "Hanson",
    tags: ["structural"],
  });
  assert.equal(res.ok, true);
  const after = poolFind(r.id);
  assert.equal(after.leadTimeDays, 14);
  assert.equal(after.unitOfMeasure, "m³");
  assert.equal(after.supplier, "Hanson");
  assert.deepEqual(after.tags, ["structural"]);
});

test("⚠⚠ it is a PATCH — setting one field does not erase the others", async () => {
  // Spreading the resource and overwriting with `undefined` is the obvious
  // implementation and it silently clears everything the caller did not mention,
  // so "set the supplier" would wipe a lead time somebody entered last month.
  const r = reset("material", "Rebar");
  await conductor.dispatch("resource.setDetails", {
    resource: r.id,
    leadTimeDays: 21,
    unitOfMeasure: "tonne",
  });
  await conductor.dispatch("resource.setDetails", { resource: r.id, supplier: "Celsa" });
  const after = poolFind(r.id);
  assert.equal(after.leadTimeDays, 21, "setting the supplier cleared the lead time");
  assert.equal(after.unitOfMeasure, "tonne", "setting the supplier cleared the unit of measure");
  assert.equal(after.supplier, "Celsa");
});

test("⚠ it resolves a resource by NAME as well as by id", async () => {
  // Every other resource action takes an id; a person at a palette has a name.
  const r = reset("equipment", "Tower crane");
  const res = await conductor.dispatch("resource.setDetails", {
    resource: "Tower crane",
    leadTimeDays: 28,
  });
  assert.equal(res.ok, true);
  assert.equal(poolFind(r.id).leadTimeDays, 28);
});

test("⚠ an unknown resource is REFUSED, not silently created", async () => {
  reset("person", "Alice");
  const res = await conductor.dispatch("resource.setDetails", { resource: "Nobody", supplier: "x" });
  assert.equal(res.ok, true, "the dispatch itself should succeed and report the problem");
  assert.match(String((res.ok === true && (res.result as { error?: string }).error) ?? ""), /No resource/);
  assert.equal(useResourcePoolStore.getState().pool.length, 1, "a resource was invented");
});

test("⚠ a negative lead time is refused by the schema, not stored", async () => {
  // `z.number().nonnegative()` on the param, and `ResourceSchema` re-parses in
  // the store — so this is refused twice and stored never. A resource that
  // arrives three days before it is ordered is not a lead time.
  const r = reset("material", "Blockwork");
  const res = await conductor.dispatch("resource.setDetails", { resource: r.id, leadTimeDays: -3 });
  assert.equal(res.ok, false);
  assert.equal(poolFind(r.id).leadTimeDays, 0);
});

test("⚠⚠ the change SURVIVES a re-parse through ResourceSchema", async () => {
  // The store re-parses on `update` and drops anything the schema refuses, so a
  // field written into an object the schema does not carry would vanish between
  // the call and the pool with nothing reporting it. That is the shape of the
  // original defect one step further on.
  const r = reset("material", "Screed");
  await conductor.dispatch("resource.setDetails", { resource: r.id, supplier: "Tarmac" });
  const raw = JSON.parse(JSON.stringify(poolFind(r.id)));
  assert.equal(raw.supplier, "Tarmac", "the supplier did not survive serialisation");
});

test("⚠ §7.1's kinds keep their own attributes — a person has tags", async () => {
  const p = reset("person", "Site engineer");
  await conductor.dispatch("resource.setDetails", { resource: p.id, tags: ["setting out", "CSCS"] });
  assert.deepEqual(poolFind(p.id).tags, ["setting out", "CSCS"]);
});

test("⚠⚠ `resource.setDetails` and `resource.update` are DIFFERENT ACTIONS", async () => {
  // ⚠ This product has already lost time to two features sharing a word —
  // `sequence.exportSchedule` vs `file.exportSchedule`, and `automate.rules` vs
  // the fifteen live `rules.*`. `resource.update` edits an ASSIGNMENT's units
  // and rate on a row; this edits the RESOURCE in the pool. Anyone grepping
  // `resource.update` lands in whichever they did not want.
  const both = conductor.list().filter((a) => ["resource.update", "resource.setDetails"].includes(a.name));
  assert.equal(both.length, 2, "one of the two is missing");
  const update = both.find((a) => a.name === "resource.update")!;
  const details = both.find((a) => a.name === "resource.setDetails")!;
  assert.match(update.description, /assignment/i, "resource.update stopped being about assignments");
  assert.match(details.description, /NOT `resource\.update`/, "the distinction is no longer written down");
});
