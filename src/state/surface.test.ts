/**
 * Which SURFACE this is — desktop shell or browser tab.
 *
 * ⚠⚠ **Four lines, one export, and no test named it** until `tools/symbol-reach.mjs`
 * found it on 2026-09-02. The sweep generates nothing here either.
 *
 * ⚠⚠ **The whole content of this module is that it is a FUNCTION rather than a
 * constant**, and its header says exactly why: `hasTauri()` reads `window`, so a
 * value captured at module load *"would be evaluated before the shell has injected
 * `__TAURI_INTERNALS__` in some orders, and would then be wrong forever"*. So the
 * assertion that matters is not what it returns — it is that it returns something
 * DIFFERENT when the world changes underneath it.
 *
 * ⚠ That failure has a named precedent in this repo: `App.tsx` records a `when`
 * context frozen at mount as *"a guard that goes inert invisibly"*. Same shape.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { isDesktopSurface } from "./surface";

/** Run `fn` with `window.__TAURI_INTERNALS__` present or absent. */
function withTauri<T>(present: boolean, fn: () => T): T {
  // ⚠ Through `unknown`: `typeof globalThis` does not overlap this shape, and the
  // direct cast is a TS2352 that the bare test runner happily runs. `npm test` is the
  // gate — the third time that distinction has bitten in this session.
  const g = globalThis as unknown as { window?: Record<string, unknown> };
  const had = "window" in g;
  const before = g.window;
  g.window = { ...(before ?? {}) };
  if (present) g.window.__TAURI_INTERNALS__ = {};
  else delete g.window.__TAURI_INTERNALS__;
  try {
    return fn();
  } finally {
    if (had) g.window = before;
    else delete g.window;
  }
}

test("⚠ a desktop shell reads as desktop, a browser tab does not", () => {
  assert.equal(withTauri(true, isDesktopSurface), true);
  assert.equal(withTauri(false, isDesktopSurface), false);
});

test("⚠⚠ it is re-read on EVERY call — a value frozen at load would be wrong forever", () => {
  /**
   * The one thing this module exists to guarantee. The shell injects
   * `__TAURI_INTERNALS__` at a moment this code does not control, so an answer cached
   * at module load is decided before the question can be answered — and then never
   * revisited. **A constant would satisfy the test above and fail this one.**
   *
   * ⚠ The order matters: absent FIRST, then present. That is the real sequence — the
   * module is loaded before the shell injects — so a cache populated on first call
   * would answer `false` forever and is caught here.
   */
  assert.equal(withTauri(false, isDesktopSurface), false, "the control — it starts as a browser tab");
  assert.equal(
    withTauri(true, isDesktopSurface),
    true,
    "the answer did not change after the shell injected itself — it is cached, and will now be wrong forever",
  );
  // …and back again, so nothing latches in the other direction either.
  assert.equal(withTauri(false, isDesktopSurface), false, "the answer latched to desktop and never returned");
});
