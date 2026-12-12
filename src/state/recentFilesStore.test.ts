/**
 * §18.2.1's Open Recent list — **four survivors, and no test file imported this
 * module.**
 *
 * ⛔⛔ **THE WORST OF THE FOUR COLLAPSES THE LIST TO ONE ENTRY, PERMANENTLY.**
 * `record` builds `[justOpened, ...recent.filter(r => r.path !== path)]`; with
 * `===` the filter keeps only entries for the file you just opened, so **every
 * open throws away the whole list** and File ▸ Open Recent shows exactly one
 * item forever. `remove` has the mirror: it keeps only the entry you asked to
 * delete and drops the rest.
 *
 * ⚠ The cap comes from `files.recentLimit`, which §18.2.1 makes authorable and
 * whose schema records that **zero is a real value** — *"someone who does not
 * want a list of recently-opened files on a shared machine sets it to 0"*. That
 * is a privacy answer, so it is asserted here rather than assumed.
 *
 * ⚠ `Date.now()` is real in `record`, so nothing here asserts a timestamp — only
 * ORDER, which is the property the list actually promises.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { isRecentFile, useRecentFilesStore } from "./recentFilesStore";
import { useSettingsStore } from "./settingsStore";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import { writeSetting } from "../model/settingsTree";

function reset(limit = 12): void {
  useSettingsStore.getState().setSettings(writeSetting(DEFAULT_SETTINGS, "files.recentLimit", limit));
  useSettingsStore.getState().applyWorkspace({});
  useRecentFilesStore.setState({ recent: [] });
}
const paths = () => useRecentFilesStore.getState().recent.map((r) => r.path);
const open = (path: string) =>
  useRecentFilesStore.getState().record({ path, name: path.split("/").pop() ?? path });

test("⛔⛔ opening a file KEEPS the rest of the list", () => {
  // The mutant that empties it. Three files, so "kept the wrong ones" and "kept
  // none" are distinguishable — with one file both readings look identical.
  reset();
  open("/a.amsq");
  open("/b.amsq");
  open("/c.amsq");
  assert.deepEqual(paths(), ["/c.amsq", "/b.amsq", "/a.amsq"], "most-recent first, and nothing dropped");
});

test("⚠ re-opening a file MOVES it to the front rather than duplicating it", () => {
  reset();
  open("/a.amsq");
  open("/b.amsq");
  open("/a.amsq");
  assert.deepEqual(paths(), ["/a.amsq", "/b.amsq"], "the dedup kept the wrong entries");
});

test("⛔⛔ removing one entry keeps the others", () => {
  reset();
  open("/a.amsq");
  open("/b.amsq");
  open("/c.amsq");
  useRecentFilesStore.getState().remove("/b.amsq");
  assert.deepEqual(paths(), ["/c.amsq", "/a.amsq"], "remove kept the wrong rows");
});

test("⚠ the list is capped by §18.2.1's setting, read LIVE", () => {
  // The store reads `recentLimit()` on every write rather than at module load,
  // because Settings is open while the app runs. Asserted, because "reads it
  // live" is a claim about ordering that a constant would satisfy too.
  reset(2);
  open("/a.amsq");
  open("/b.amsq");
  open("/c.amsq");
  assert.deepEqual(paths(), ["/c.amsq", "/b.amsq"]);
});

test("⛔ a limit of ZERO keeps no list at all — that is a privacy answer", () => {
  reset(0);
  open("/a.amsq");
  assert.deepEqual(paths(), [], "a shared machine kept a list its owner turned off");
});

test("⚠ hydrate honours the cap too, so a longer stored list is trimmed", () => {
  reset(2);
  useRecentFilesStore.getState().hydrate([
    { path: "/a.amsq", name: "a", openedAt: 3 },
    { path: "/b.amsq", name: "b", openedAt: 2 },
    { path: "/c.amsq", name: "c", openedAt: 1 },
  ]);
  assert.deepEqual(paths(), ["/a.amsq", "/b.amsq"]);
});

test("⚠ clear empties it", () => {
  reset();
  open("/a.amsq");
  useRecentFilesStore.getState().clear();
  assert.deepEqual(paths(), []);
});

test("⛔⛔ an entry off disk needs ALL THREE fields, each of the right type", () => {
  /**
   * ⚠⚠ Two mutants survived on this one line. Inverting the `typeof`s accepts
   * only MALFORMED entries and rejects every real one — the list would come back
   * empty every launch. `&&` → `||` accepts anything with ONE of the three
   * fields, so a half-written `recent.json` reaches the menu and File ▸ Open
   * Recent offers rows with no path to open.
   *
   * ⚠ `recent.json` is data (invariant 5): hand-editable, half-written, or
   * produced by an older build. **The guard exists because it crossed a
   * boundary, and nothing exercised it.**
   */
  const good = { path: "/a.amsq", name: "a", openedAt: 1 };
  assert.equal(isRecentFile(good), true);

  // Each field missing in turn — an `||` passes every one of these.
  assert.equal(isRecentFile({ name: "a", openedAt: 1 }), false, "no path");
  assert.equal(isRecentFile({ path: "/a", openedAt: 1 }), false, "no name");
  assert.equal(isRecentFile({ path: "/a", name: "a" }), false, "no openedAt");

  // ⚠ Right field, wrong type. `openedAt` is what the list SORTS on, and a
  // string sorts lexically — "9" after "10" — for an order nobody can explain.
  assert.equal(isRecentFile({ path: "/a", name: "a", openedAt: "1" }), false, "openedAt as a string");
  assert.equal(isRecentFile({ path: 1, name: "a", openedAt: 1 }), false, "path as a number");

  assert.equal(isRecentFile(null), false);
  assert.equal(isRecentFile(undefined), false);
  assert.equal(isRecentFile("nope"), false);
});
