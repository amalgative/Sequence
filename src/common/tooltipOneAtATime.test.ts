/**
 * ONE tooltip at a time (2026-10-07): a toolbar button that kept keyboard focus kept its
 * tooltip showing over the next button hovered. `Tooltip.tsx`'s `claimTooltip` / `releaseTooltip`
 * — a tooltip that shows hides the one that was up. The two-buttons gesture (Tab to one, hover the
 * next) is driven in `tools/probes/gantt-loose-ends.steps.mjs`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { claimTooltip, releaseTooltip } from "./Tooltip";

function tip(name: string, log: string[]) {
  return () => log.push(`hide ${name}`);
}

test("a second tooltip showing hides the first — and only the first, once", () => {
  const log: string[] = [];
  const focused = tip("focused", log);
  const hovered = tip("hovered", log);
  claimTooltip(focused);
  claimTooltip(hovered);
  assert.deepEqual(log, ["hide focused"]);
  // The same tooltip showing again (a re-placement) hides nothing — least of all itself.
  claimTooltip(hovered);
  assert.deepEqual(log, ["hide focused"]);
  releaseTooltip(hovered);
});

test("a tooltip that already went is not hidden again by the next one", () => {
  const log: string[] = [];
  const a = tip("a", log);
  const b = tip("b", log);
  claimTooltip(a);
  releaseTooltip(a);
  claimTooltip(b);
  assert.deepEqual(log, [], "a released itself: nothing to hide");
  // ⚠ Releasing a tooltip that is NOT the one showing must not forget the one that is.
  releaseTooltip(a);
  claimTooltip(a);
  assert.deepEqual(log, ["hide b"]);
  releaseTooltip(a);
});

test("⚠ the component claims when it SHOWS and releases when it hides or unmounts", () => {
  // A component is not renderable without a DOM here, so its wiring is read from the source: the
  // claim sits in `place` (the one place a tooltip appears), the release in `hide` and the unmount.
  const src = readFileSync(fileURLToPath(new URL("./Tooltip.tsx", import.meta.url)), "utf8");
  const place = src.slice(src.indexOf("const place = useCallback"), src.indexOf("const suppressed"));
  assert.match(place, /claimTooltip\(hide\);/);
  const hide = src.slice(src.indexOf("const hide = useCallback"), src.indexOf("const place = useCallback"));
  assert.equal(hide.match(/releaseTooltip\(hide\);/g)?.length, 2, "in hide, and in the unmount cleanup");
});
