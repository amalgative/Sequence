/**
 * The bar menu's Link to… — its instruction lives exactly as long as the pick (found driving the
 * 0.6.4 sweep, 2026-10-06). Esc ended the pick, but "Click the bar that should follow Cure. Esc
 * cancels." stayed up for its eight seconds, and a click on a bar then did nothing at all.
 *
 * ⚠ Read as SOURCE: the pick lives in `Gantt.tsx`'s `startLinkDrag`, a hook on a canvas component
 * this suite cannot mount. Weaker than driving it, and said so — the sweep drives it
 * (`tools/probes/sweep-menus.steps.mjs`, the bar menu).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const src = readFileSync(fileURLToPath(new URL("./Gantt.tsx", import.meta.url)), "utf8");
const start = src.indexOf("const startLinkDrag = useCallback(");
const body = src.slice(start, src.indexOf("[lines, metrics, refusalFor]", start));

test("the pick shows its own instruction and keeps the notice's id", () => {
  assert.ok(start > 0, "startLinkDrag is where this test looks for it");
  assert.match(body, /const noteId = mode === "pick" && pickNote \? useNoticeStore\.getState\(\)\.show\(pickNote,/);
});

test("ending the pick — Esc, a click elsewhere, or the pick itself — dismisses THAT notice", () => {
  const stop = body.slice(body.indexOf("const stop = () => {"), body.indexOf("};", body.indexOf("const stop = () => {")));
  assert.match(stop, /if \(noteId !== null\) useNoticeStore\.getState\(\)\.dismiss\(noteId\);/, "stop() leaves the instruction up");
  // Esc and a pick both go through stop().
  assert.match(body, /if \(k\.key === "Escape"\) stop\(\);/);
  assert.match(body, /const onPick = \(m: MouseEvent\) => \{[\s\S]*?stop\(\);/);
});

test("the bar menu hands the instruction to the pick instead of showing it itself", () => {
  assert.match(src, /startLinkDrag\(null, rowId, "pick", `Click the bar that should follow \$\{name\}\. Esc cancels\.`\);/);
  assert.equal((src.match(/Click the bar that should follow/g) ?? []).length, 1, "a second, menu-owned copy would outlive the pick");
});
