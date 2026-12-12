/**
 * §18.2.1's **autosave** — the decision, and above all the thing it must never
 * do.
 *
 * ⛔⛔ **THE ORDER OF THE GUARDS IS THE SAFETY PROPERTY.** `sheetStore.save()`
 * falls through to `saveAs()` when there is no path, and `saveAs()` opens a file
 * chooser. **A timer that opened a Save As dialog mid-edit is the worst thing
 * this product could do** — it steals focus, interrupts an edit nobody asked to
 * interrupt, and cancelling is the only way out. So `hasPath` is checked BEFORE
 * `dirty`: a new sheet with unsaved changes is exactly the case that would reach
 * it, and checking dirty first would leave that live on the first tick.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldAutosave, AUTOSAVE_OFF, type AutosaveContext } from "./autosave";

const MIN = 60_000;
const ctx = (over: Partial<AutosaveContext> = {}): AutosaveContext => ({
  everyMinutes: 5,
  hasPath: true,
  writesInPlace: true,
  dirty: true,
  saving: false,
  sinceLastMs: 10 * MIN,
  ...over,
});

test("⛔⛔ a document with NO FILE is never autosaved — it would open a dialog", () => {
  /**
   * ⚠ Asserted with `dirty: true`, which is the dangerous combination: unsaved
   * changes are exactly what would make a naive implementation call `save()`,
   * and `save()` with no path calls `saveAs()`.
   */
  const v = shouldAutosave(ctx({ hasPath: false, dirty: true, sinceLastMs: 999 * MIN }));
  assert.equal(v.save, false, "autosave would have opened a Save As dialog");
  assert.match(v.save === false ? v.why : "", /never opens a dialog/);
});

test("⚠⚠ off by default — a cadence of zero never saves, however dirty and however long", () => {
  const v = shouldAutosave(ctx({ everyMinutes: AUTOSAVE_OFF, sinceLastMs: 999 * MIN }));
  assert.equal(v.save, false);
  assert.match(v.save === false ? v.why : "", /off/);
  // ⚠ Negative cadences too — the schema clamps at 0, but this must not depend
  // on the schema having been the only door.
  assert.equal(shouldAutosave(ctx({ everyMinutes: -5 })).save, false);
});

test("⚠ the control — with a file, changes, and the interval elapsed, it DOES save", () => {
  /**
   * Without this every assertion above passes against a `shouldAutosave` that
   * returns false unconditionally, which is the instrument failure this
   * repository records most often.
   */
  assert.equal(shouldAutosave(ctx()).save, true);
});

test("⚠⚠ a clean document is not saved — autosave writes changes, not heartbeats", () => {
  const v = shouldAutosave(ctx({ dirty: false }));
  assert.equal(v.save, false);
  assert.match(v.save === false ? v.why : "", /no unsaved changes/);
});

test("⛔⛔ it never overlaps a save already in flight — two writes to one path corrupt it", () => {
  const v = shouldAutosave(ctx({ saving: true }));
  assert.equal(v.save, false);
  assert.match(v.save === false ? v.why : "", /already in flight/);
});

test("⚠⚠ the interval is a FLOOR, and the boundary is exact", () => {
  /**
   * ⚠ The boundary itself, not a value either side of it: `<` and `<=` differ on
   * exactly the tick where the elapsed time equals the cadence, and that is the
   * tick autosave is most likely to land on.
   */
  assert.equal(shouldAutosave(ctx({ everyMinutes: 5, sinceLastMs: 5 * MIN })).save, true, "the exact interval did not fire");
  assert.equal(shouldAutosave(ctx({ everyMinutes: 5, sinceLastMs: 5 * MIN - 1 })).save, false, "it fired a millisecond early");
});

test("⚠⚠ it waits a FULL interval before its first save", () => {
  /**
   * ⚠ `sinceLastMs: null` is "nothing autosaved yet this session". Firing
   * immediately would save the instant somebody opened a file and typed, which
   * makes the cadence setting look ignored — and writes to their disk sooner
   * than they agreed to.
   */
  const v = shouldAutosave(ctx({ sinceLastMs: null }));
  assert.equal(v.save, false);
  assert.match(v.save === false ? v.why : "", /first interval/);
});

test("⚠⚠ every refusal gives a DIFFERENT reason — six causes, six answers", () => {
  /**
   * ▶▶ "Autosave did nothing" has six causes here and they send somebody to
   * six different places. Collapsing them to a bare `false` — or to one shared
   * sentence — makes a support question unanswerable, which is invariant 8's
   * whole point. A test that only checked `save === false` would not notice.
   */
  const whys = [
    shouldAutosave(ctx({ everyMinutes: 0 })),
    shouldAutosave(ctx({ hasPath: false })),
    shouldAutosave(ctx({ writesInPlace: false })),
    shouldAutosave(ctx({ dirty: false })),
    shouldAutosave(ctx({ saving: true })),
    shouldAutosave(ctx({ sinceLastMs: null })),
    shouldAutosave(ctx({ sinceLastMs: 1 })),
  ].map((v) => (v.save === false ? v.why : "SAVED"));

  assert.ok(!whys.includes("SAVED"), "one of the refusal fixtures actually saved");
  assert.equal(new Set(whys).size, whys.length, `two refusals share a reason:\n  ${whys.join("\n  ")}`);
});

test("⛔ a build that can only DOWNLOAD is never autosaved — every tick would be another file", () => {
  /**
   * ⚠ WEB_PARITY.md #7, and the case the old gate passed: the web, after one save, has a
   * "path" (the download's name), unsaved changes and an elapsed interval — everything
   * `hasPath` asked for. Each tick then downloaded the whole schedule again.
   */
  const v = shouldAutosave(ctx({ hasPath: true, writesInPlace: false, dirty: true, sinceLastMs: 999 * MIN }));
  assert.equal(v.save, false, "autosave would have handed the browser another download");
  assert.match(v.save === false ? v.why : "", /download/);
});
