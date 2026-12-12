/**
 * The resource-pool store — §7.1 at workspace level.
 *
 * ⚠ `parseResources`, `rateAt` and the schema are pure and covered in
 * `model/resource.test.ts`; this file covers only what lives in the STORE. Same
 * split as `ruleSetsStore.test.ts` and `outputStore.test.ts`.
 *
 * ⚠⚠ **`hydrate` is deliberately NOT tested here.** It reads `configLoad`, which
 * in Node has no `localStorage` and no Tauri, so it returns `null` whatever the
 * code does — a test around it would pass against any implementation, including
 * one that had been deleted. What `hydrate` actually does is parse, and the
 * parser is tested directly, including the `string | null` shape `configLoad`
 * hands it.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useResourcePoolStore } from "./resourcePoolStore";
import { rateAt, type Resource } from "../model/resource";
import { newId } from "../model/ids";

function reset() {
  useResourcePoolStore.setState({ pool: [] });
  return useResourcePoolStore.getState();
}

const pool = () => useResourcePoolStore.getState().pool;

test("adding mints a resource of the kind asked for", () => {
  reset();
  const created = useResourcePoolStore.getState().add("crew", "Groundworks gang");
  assert.equal(created.kind, "crew");
  assert.equal(created.name, "Groundworks gang");
  assert.deepEqual(pool().map((r) => r.id), [created.id]);
});

test("⚠ an unnamed resource gets a visible placeholder, not a blank", () => {
  // A nameless resource cannot be picked out of a list — `ruleSetsStore.rename`
  // records the same rule for the same reason.
  reset();
  assert.equal(useResourcePoolStore.getState().add("person", "   ").name, "Untitled resource");
});

test("update replaces the resource and leaves the others alone", () => {
  reset();
  const a = useResourcePoolStore.getState().add("person", "A. Mason");
  const b = useResourcePoolStore.getState().add("person", "B. Joiner");
  assert.equal(useResourcePoolStore.getState().update({ ...a, role: "Bricklayer" }), true);
  assert.equal(pool().find((r) => r.id === a.id)!.role, "Bricklayer");
  assert.equal(pool().find((r) => r.id === b.id)!.name, "B. Joiner");
});

test("⚠⚠ an INVALID edit is refused rather than stored", () => {
  // The panel edits a draft, and a material that grew a capacity curve must be
  // refused here — storing it means the pool loads one resource short next time,
  // with nothing said. §7.1: a material is consumable.
  reset();
  const m = useResourcePoolStore.getState().add("material", "C32/40 concrete");
  const bad = {
    ...m,
    capacity: [{ from: null, hoursPerDay: 8, percent: null, count: null }],
  } as Resource;

  assert.equal(useResourcePoolStore.getState().update(bad), false);
  assert.deepEqual(pool().find((r) => r.id === m.id)!.capacity, [], "the bad edit was stored");

  // ⚠ The control: a VALID edit to the same resource does take, so the refusal
  // is about the capacity curve and not about `update` being broken.
  assert.equal(useResourcePoolStore.getState().update({ ...m, unitOfMeasure: "m³" }), true);
  assert.equal(pool().find((r) => r.id === m.id)!.unitOfMeasure, "m³");
});

test("rates survive a round trip through update, and resolve by date", () => {
  reset();
  const r = useResourcePoolStore.getState().add("person", "A. Mason");
  const rates = [
    { id: newId("rate"), name: "standard", amount: 300, unit: "day" as const, effectiveFrom: "2026-01-01" },
    { id: newId("rate"), name: "standard", amount: 360, unit: "day" as const, effectiveFrom: "2026-07-01" },
  ];
  assert.equal(useResourcePoolStore.getState().update({ ...r, rates }), true);

  const stored = pool().find((x) => x.id === r.id)!;
  assert.equal(rateAt(stored, "standard", "2026-06-30")!.amount, 300);
  assert.equal(rateAt(stored, "standard", "2026-07-01")!.amount, 360);
});

test("⚠ removing a resource is allowed even though it can orphan assignments", () => {
  // The designed behaviour, and the reason `resolveResource` returns null rather
  // than throwing: assignments live on the SHEET and this store cannot see them.
  // Refusing the delete would mean a workspace could never retire a resource;
  // cascading it would rewrite history to say nobody was ever on the job.
  reset();
  const a = useResourcePoolStore.getState().add("person", "A. Mason");
  useResourcePoolStore.getState().remove(a.id);
  assert.deepEqual(pool(), []);
});
