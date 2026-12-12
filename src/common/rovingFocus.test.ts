/**
 * Roving tab index — `rovingFocus.ts`. The movement rule is decided without a DOM, so it is held
 * here with plain numbers; the last test pins that the app toolbar and the rail actually USE it.
 * (Focus really moving is driven by `tools/probes/a11y-keyboard.steps.mjs`.)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { rovingTarget, stopIndex } from "./rovingFocus";

test("⛔ along a horizontal bar, → and ← move one item and WRAP at both ends", () => {
  assert.equal(rovingTarget(5, 1, "ArrowRight", "horizontal"), 2);
  assert.equal(rovingTarget(5, 4, "ArrowRight", "horizontal"), 0, "→ on the last wraps to the first");
  assert.equal(rovingTarget(5, 3, "ArrowLeft", "horizontal"), 2);
  assert.equal(rovingTarget(5, 0, "ArrowLeft", "horizontal"), 4, "← on the first wraps to the last");
  // → on the FIRST item moves on to the second — index 0 is an item, not "no item" (mutation sweep 2026-10-06).
  assert.equal(rovingTarget(5, 0, "ArrowRight", "horizontal"), 1);
  assert.equal(rovingTarget(5, 0, "ArrowDown", "vertical"), 1);
});

test("⛔ a vertical bar (the rail) moves on ↓ and ↑ instead", () => {
  assert.equal(rovingTarget(5, 1, "ArrowDown", "vertical"), 2);
  assert.equal(rovingTarget(5, 4, "ArrowDown", "vertical"), 0);
  assert.equal(rovingTarget(5, 0, "ArrowUp", "vertical"), 4);
  assert.equal(rovingTarget(5, 2, "ArrowUp", "vertical"), 1);
});

test("⚠ the cross-axis arrows are NOT the bar's — ↓ on a toolbar is left for a menu button to open on", () => {
  assert.equal(rovingTarget(5, 1, "ArrowDown", "horizontal"), null);
  assert.equal(rovingTarget(5, 1, "ArrowUp", "horizontal"), null);
  assert.equal(rovingTarget(5, 1, "ArrowRight", "vertical"), null);
  assert.equal(rovingTarget(5, 1, "ArrowLeft", "vertical"), null);
});

test("⚠ Home and End jump to the ends; any other key is not the bar's", () => {
  assert.equal(rovingTarget(5, 2, "Home", "horizontal"), 0);
  assert.equal(rovingTarget(5, 2, "End", "vertical"), 4);
  for (const key of ["Tab", "Enter", " ", "a", "Escape"]) assert.equal(rovingTarget(5, 2, key, "horizontal"), null, key);
});

test("⚠ nothing to move between, nothing moves; from no item, next is the first and previous the last", () => {
  assert.equal(rovingTarget(0, 0, "ArrowRight", "horizontal"), null);
  assert.equal(rovingTarget(5, -1, "ArrowRight", "horizontal"), 0);
  assert.equal(rovingTarget(5, -1, "ArrowLeft", "horizontal"), 4);
  assert.equal(rovingTarget(1, 0, "ArrowRight", "horizontal"), 0, "one item: it wraps onto itself");
});

test("⛔ the ONE Tab stop is the item last focused — and the first when that one has gone", () => {
  const a = { id: "a" };
  const b = { id: "b" };
  const c = { id: "c" };
  assert.equal(stopIndex([a, b, c], b), 1, "Tab back into the bar returns to where the person left it");
  assert.equal(stopIndex([a, b, c], null), 0);
  assert.equal(stopIndex([a, c], b), 0, "the remembered item was hidden: the first takes the stop");
  assert.equal(stopIndex([], a), -1);
});

test("⛔ the app toolbar and the rail are each ONE Tab stop — they use the roving hook on their toolbar", () => {
  for (const [file, orientation] of [
    ["../ui/AppToolbar.tsx", "horizontal"],
    ["../ui/panels/ActivityBar.tsx", "vertical"],
  ] as const) {
    const src = readFileSync(fileURLToPath(new URL(file, import.meta.url)), "utf8");
    const call = src.match(/const (\w+) = useRovingTabIndex\((\w+), "(\w+)"/);
    assert.ok(call, `${file} does not call useRovingTabIndex`);
    assert.equal(call[3], orientation, `${file} roves on the wrong axis`);
    const bar = src.match(/<div\b[^>]*?role="toolbar"[^>]*?>/s)?.[0] ?? "";
    assert.match(bar, new RegExp(`ref=\\{${call[2]}\\}`), `${file}: the roving ref is not on the role="toolbar" element`);
    assert.match(bar, new RegExp(`onKeyDown=\\{${call[1]}\\}`), `${file}: the toolbar does not hand its keys to the hook`);
  }
});
