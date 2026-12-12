/**
 * The guards `state/` puts on data that crossed a boundary — **and none of them
 * was tested.**
 *
 * ⚠⚠ **THREE MODULES, ONE SHAPE, FIVE SURVIVORS IN SWEEP FOURTEEN.** Each of
 * these filters a list read from a wire or a file, each carries a comment saying
 * that is exactly why it exists, and each was written inline where nothing could
 * reach it:
 *
 * - `collabStore.onHistory` — *"Parsed rather than trusted: it crossed a wire."*
 * - `chooserPrefsStore.hydrate` — *"a hand-edited one must not put `undefined`
 *   into a path list the chooser will call `isDir` on."*
 * - `recentFilesStore` — tested in its own file, extracted the same day.
 *
 * ⛔⛔ **UNDER `||` EVERY ONE OF THEM ACCEPTS ANYTHING.** `!!e || typeof id ===
 * "string" || …` is true for any truthy entry, so the guard that exists because
 * the data is untrusted admits all of it. **A validator nothing exercises is a
 * comment, not a check.**
 *
 * ⚠ `collabStore.ts` and `chooserPrefsStore.ts` differ in whether a test file
 * imports them at all — one does, one does not — **and it made no difference**.
 * Being loaded is not being exercised.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { isWireHistoryEntry } from "./collabStore";
import { usableFavourites } from "./chooserPrefsStore";
import { useNotificationsStore } from "./notificationsStore";

test("⛔⛔ a history entry off the wire needs all three fields, each of the right type", () => {
  const good = { id: "h1", at: 1_800_000_000_000, rowId: "row_1" };
  assert.equal(isWireHistoryEntry(good), true);
  // Extra fields are fine — the server may know more than this build does.
  assert.equal(isWireHistoryEntry({ ...good, author: "ana", kind: "cell" }), true);

  // Each field missing in turn. An `||` accepts every one of these.
  assert.equal(isWireHistoryEntry({ at: 1, rowId: "r" }), false, "no id");
  assert.equal(isWireHistoryEntry({ id: "h", rowId: "r" }), false, "no at");
  assert.equal(isWireHistoryEntry({ id: "h", at: 1 }), false, "no rowId");

  // ⚠ Right field, wrong type — the case a JSON wire produces most easily.
  assert.equal(isWireHistoryEntry({ id: "h", at: "1", rowId: "r" }), false, "at as a string");
  assert.equal(isWireHistoryEntry({ id: 1, at: 1, rowId: "r" }), false, "id as a number");

  assert.equal(isWireHistoryEntry(null), false);
  assert.equal(isWireHistoryEntry(undefined), false);
  assert.equal(isWireHistoryEntry(0), false, "the !!e half");
  assert.equal(isWireHistoryEntry("h1"), false);
});

test("⚠ the filter keeps the good entries and drops the rest, in order", () => {
  // The property the store actually relies on: `entries.filter(isWireHistoryEntry)`
  // must not silently empty a legitimate page of history, nor let a bad row
  // through to `historyStore.setRemote`.
  const wire: unknown[] = [
    { id: "h1", at: 1, rowId: "r1" },
    null,
    { id: "h2", at: "nope", rowId: "r2" },
    { id: "h3", at: 3, rowId: "r3" },
  ];
  assert.deepEqual(
    wire.filter(isWireHistoryEntry).map((e) => e.id),
    ["h1", "h3"],
  );
});

test("⛔⛔ the chooser's favourites keep the STRINGS, not everything else", () => {
  /**
   * ⚠⚠ Inverting the `typeof` keeps exactly the entries that are NOT strings, so
   * **the list becomes the junk it was written to exclude** — and
   * `chooserPrefsStore`'s own comment says the chooser then calls `isDir` on
   * every one of them.
   */
  assert.deepEqual(usableFavourites(["/a", 1, null, "/b", undefined, {}]), ["/a", "/b"]);
  assert.deepEqual(usableFavourites([]), []);
  // A non-array costs the memory, never the launch.
  assert.deepEqual(usableFavourites(null), []);
  assert.deepEqual(usableFavourites("not a list"), []);
  assert.deepEqual(usableFavourites(undefined), []);
});

/* --- the EQUIVALENTS, proved rather than asserted -------------------------- */

test("⚠⚠ `over > 0 ? all.slice(over) : all` is EQUIVALENT to `>= 0` BY VALUE", () => {
  /**
   * ⚠ `over` is `Math.max(0, all.length - HISTORY_LIMIT)`, so it is never
   * negative. At zero the two branches are `all` and `all.slice(0)` — **a copy
   * with identical contents**, so nothing that reads the entries can tell them
   * apart.
   *
   * ⛔ **They differ in IDENTITY, and that is not nothing.** A zustand subscriber
   * comparing `entries` by reference would re-render on every `record` under the
   * mutant, including ones that changed no entry. **Equivalent by value, wasteful
   * by reference** — recorded that way rather than as a clean equivalence, because
   * the next person to meet this line should know the guard earns its place.
   */
  const all = [1, 2, 3];
  assert.deepEqual(all.slice(0), all);
  assert.notEqual(all.slice(0), all, "slice(0) is a copy — that is the whole difference");
  for (const over of [0, 1, 2]) {
    assert.deepEqual(over > 0 ? all.slice(over) : all, over >= 0 ? all.slice(over) : all);
  }
});

test("⚠⚠ `recordAlerts([])` is a no-op, so its caller's length guard is EQUIVALENT", () => {
  /**
   * ⚠ `if (fired.length > 0) recordAlerts(fired, …)` mutated to `>= 0` calls it
   * with an empty list on every store notification. **`recordAlerts` returns
   * `[]` immediately when `alerts.length === 0`** — before it reads the identity,
   * the quiet-hours preferences or anything else — so nothing observable changes.
   *
   * ⛔ The guard stays: it is one comparison against a function call on every
   * selection move, and a reader should not have to go and check what the callee
   * does to know that.
   */
  const before = useNotificationsStore.getState().notifications.length;
  assert.deepEqual(useNotificationsStore.getState().recordAlerts([], 1_800_000_000_000), []);
  assert.equal(useNotificationsStore.getState().notifications.length, before);
});
