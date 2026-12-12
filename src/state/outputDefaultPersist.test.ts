/**
 * §12.5's DEFAULT TEMPLATE, as it reaches DISK — the half `outputStore.test.ts`
 * could not see.
 *
 * ⚠⚠ **The survivor record called this one unreachable, and it was wrong about
 * why.** The note read *"not reachable from a test without a spy on
 * `configSave`… making it observable means an injection point this store does not
 * have"*. But `configSave` needs no spy: with no Tauri it writes to
 * **`localStorage`**, which is a real, readable side effect. What was missing was
 * not an injection point — **Node simply has no `localStorage`**, so every write
 * threw and `persistDefault`'s `catch` swallowed it, leaving nothing to observe.
 * ✅ Supplying the environment `configSave` already targets is enough. No spy, no
 * module mock, no change to the store.
 *
 * ⚠ The stub is global, and that is safe HERE because `node --test` runs each
 * test FILE in its own process. It is scoped to this file deliberately rather
 * than added to a shared setup, so no other suite silently gains a `localStorage`
 * it was written without — several of them record its absence as the reason they
 * are shaped the way they are.
 *
 * ⛔⛔ **THE DEFECT THIS GUARDS IS SILENT AND SURVIVES A RESTART.** `remove`
 * clears the default only when the deleted template WAS the default. Invert that
 * test and deleting any OTHER template writes `null` over a still-valid default
 * id on disk **while memory keeps it** — so the session looks correct all day and
 * the workspace comes back the next morning with no default.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useOutputStore } from "./outputStore";
import { shippedTemplates } from "../output/template";

/** The key `configSave` writes under: `amalgative-` + the config name. */
const KEY = "amalgative-output-default-template";

const backing = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => backing.get(k) ?? null,
  setItem: (k: string, v: string) => void backing.set(k, v),
  removeItem: (k: string) => void backing.delete(k),
  clear: () => backing.clear(),
  key: (i: number) => [...backing.keys()][i] ?? null,
  get length() {
    return backing.size;
  },
};

/** `persistDefault` is fire-and-forget, so the write lands a tick after the call. */
const settled = () => new Promise((r) => setTimeout(r, 0));

const onDisk = () => backing.get(KEY) ?? null;

function reset() {
  backing.clear();
  const templates = shippedTemplates();
  assert.ok(templates.length >= 2, "the fixture needs two templates — `remove` refuses to drop the last one");
  useOutputStore.setState({ templates, activeId: templates[0].id, defaultId: null });
  return { keep: templates[0], other: templates[1] };
}

test("⚠ the environment really is writable — otherwise every assertion below is vacuous", async () => {
  const { keep } = reset();
  useOutputStore.getState().setDefault(keep.id);
  await settled();
  assert.equal(onDisk(), JSON.stringify(keep.id), "setting a default did not reach the disk at all");
});

test("⛔⛔ deleting a NON-default template leaves the stored default ALONE", async () => {
  // ⚠⚠ This is the whole defect. Inverted, the condition fires whenever a default
  // EXISTS rather than when it has just been cleared, so removing an unrelated
  // template writes `null` over a perfectly valid id. Memory still holds it, so
  // nothing on screen changes — the loss only appears at the next launch.
  const { keep, other } = reset();
  useOutputStore.getState().setDefault(keep.id);
  await settled();
  assert.equal(onDisk(), JSON.stringify(keep.id), "control: the default must be on disk before it can be lost");

  useOutputStore.getState().remove(other.id);
  await settled();

  assert.equal(useOutputStore.getState().defaultId, keep.id, "memory lost the default");
  assert.equal(onDisk(), JSON.stringify(keep.id), "deleting an unrelated template cleared the stored default");
});

test("⛔⛔ deleting the default template DOES clear it on disk — the other half", async () => {
  // §12.5's stated choice: "deleting the default clears it rather than moving it
  // to a neighbour — silently promoting whatever happened to be next is a
  // workspace standard nobody chose." ⚠ So the clear must actually be PERSISTED;
  // clearing it in memory alone would resurrect the deleted template's id at the
  // next launch, naming a template that no longer exists.
  const { keep } = reset();
  useOutputStore.getState().setDefault(keep.id);
  await settled();

  useOutputStore.getState().remove(keep.id);
  await settled();

  assert.equal(useOutputStore.getState().defaultId, null, "memory kept the deleted template as the default");
  assert.equal(onDisk(), JSON.stringify(null), "the cleared default was never written, so it survives a restart");
});
