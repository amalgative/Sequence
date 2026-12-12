/**
 * §18.2.1's Output ▸ Export — the image resolution the product chose for
 * everybody.
 *
 * ⚠⚠ **IT WAS THE LITERAL `2`, IN THE ONE PLACE A PERSON EXPORTS AN IMAGE.**
 * `OutputPreview.tsx` called `pageToPng(current, { scale: 2 })`, and
 * `output.exportPng`'s own parameter documented it — *"1 is as-designed; 2 is
 * the UI's default, for a slide"*. **The agent could choose and the person could
 * not**, which is the asymmetry that action was added to remove, appearing again
 * one layer out.
 *
 * ⚠⚠ **A SOURCE SCAN, BECAUSE THE READER IS INSIDE AN `onClick`.** The call sits
 * in a click handler on a React surface the suite cannot mount, so the honest
 * instrument is to assert the literal is gone and the setting is consulted, and
 * to say plainly that this does not prove the exported PNG is bigger. **Driving
 * does; a green suite here does not.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";

const here = dirname(fileURLToPath(import.meta.url));

/** ⚠ Comments excluded FIRST — this repo's rule, broken by two guards in one hour. */
const preview = readFileSync(join(here, "OutputPreview.tsx"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");

test("the shipped default is 2 — the resolution that shipped", () => {
  assert.equal(DEFAULT_SETTINGS.output.rasterScale, 2);
});

test("⚠⚠ the PNG export reads the setting, and no literal scale survives", () => {
  assert.deepEqual(
    [...preview.matchAll(/scale:\s*\d/g)].map((m) => m[0]),
    [],
    "a raster scale is still hard-coded in OutputPreview.tsx",
  );
  assert.ok(
    /settings\.output\.rasterScale/.test(preview),
    "OutputPreview.tsx does not read output.rasterScale — the setting is wired to nothing",
  );
  // The control: without it the scan would pass just as happily against a file
  // that no longer rasterises anything at all.
  assert.ok(/pageToPng\(/.test(preview), "OutputPreview.tsx no longer exports a PNG");
});

test("⚠ the bounds are a MULTIPLE, not a dpi, and the schema says so", () => {
  /**
   * ⚠ The page already carries a `dpi` on its template and `pageToPng` scales
   * the result of it. A control offering "300" would be naming a second,
   * different number from the one it sets — the storage-format-becomes-the-
   * interface trap the quiet-hours rows were rescued from, pointed the other
   * way. 1–4 is a multiple's range; no dpi value is inside it.
   */
  const { output } = DEFAULT_SETTINGS;
  assert.ok(output.rasterScale >= 1 && output.rasterScale <= 4);
});
