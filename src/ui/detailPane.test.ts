/**
 * §18.2.1's Interface ▸ Layout — the Detail pane's placement, and the two doors
 * that must not disagree about it.
 *
 * ⚠⚠ **THE SOURCE SCAN AT THE BOTTOM IS THE POINT OF THE FILE.** The pure
 * function is three lines and could hardly be wrong; what goes wrong is one of
 * the two call sites keeping its literal. `App.onReady` and `showDockPanel` both
 * placed the pane with `direction: "below"` and a 26% height, and
 * `showDockPanel`'s own docblock explains why they had to match. **A test of the
 * function alone would pass while half the product ignored it.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { detailPaneOnDemand, detailPanePlacement } from "./detailPane";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";

/** ⚠ `fileURLToPath`, never `new URL(…).pathname` — see `ipcSeam.test.ts`. */
const here = dirname(fileURLToPath(import.meta.url));

test("the shipped default is below, sized — the behaviour that shipped", () => {
  assert.equal(DEFAULT_SETTINGS.layout.detailPane, "below");
  assert.deepEqual(detailPanePlacement("below"), {
    open: true,
    direction: "below",
    sizeToHeight: true,
  });
});

test("⚠ a pane docked to the RIGHT is not given a height", () => {
  // A height on a right-docked pane is a measurement in the wrong axis: dockview
  // splits it by width, so the number either does nothing or fights the split.
  assert.deepEqual(detailPanePlacement("right"), {
    open: true,
    direction: "right",
    sizeToHeight: false,
  });
});

test("closed means the pane is not placed at launch", () => {
  assert.equal(detailPanePlacement("closed").open, false);
});

test("⛔⛔ closed does NOT refuse a direct request from the rail", () => {
  /**
   * ⚠⚠ The setting says what opens ON LAUNCH. Clicking Detail in the rail is
   * somebody asking for it now, and a button that silently does nothing because
   * of a preference set weeks ago is invariant 9 failing from the other side —
   * the control is there and it does not work. `showDockPanel` runs only when
   * something asked, so it uses this.
   */
  assert.equal(detailPaneOnDemand("closed").open, true);
  // ⚠ And it still lands where the setting says, so a pane reopened from the
  // rail does not come back on a different edge than the one it left.
  assert.equal(detailPaneOnDemand("right").direction, "right");
  assert.equal(detailPaneOnDemand("below").sizeToHeight, true);
});

test("⚠⚠ BOTH doors in App.tsx route through this module — neither keeps its literal", () => {
  /**
   * ⚠ Comments excluded FIRST. This file's own rule, broken twice in one hour by
   * two other guards here: a `direction: "below"` inside an explanatory comment
   * would match and this test would fail against correct code.
   */
  const app = readFileSync(join(here, "App.tsx"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  const literals = [...app.matchAll(/direction:\s*"(below|right)"/g)];
  assert.deepEqual(
    literals.map((m) => m[0]),
    [],
    "a dock direction is still hard-coded in App.tsx — the setting reaches one door and not the other",
  );

  // The control: without it this would pass just as happily if the scan read an
  // empty file, or if the panel placement had been deleted altogether.
  assert.equal(
    (app.match(/detailPanePlacement\(|detailPaneOnDemand\(/g) ?? []).length,
    2,
    "App.tsx no longer places the Detail pane through this module twice",
  );
});

test("⛔⛔ the STARTUP placement waits for the settings to arrive", () => {
  /**
   * ⚠⚠ **THE DEFECT THIS GUARDS WAS FOUND BY DRIVING, NOT BY THE SUITE, AND
   * COULD NOT HAVE BEEN FOUND BY IT.** `App.onReady` placed the pane the moment
   * dockview mounted; `settingsStore.hydrate()` is an async IPC read that lands
   * afterwards. So the setting persisted correctly, the control worked, and
   * **the pane came back below on every launch** because the decision had
   * already been made against `DEFAULT_SETTINGS`. Every test in this repo sets
   * the store and reads it back, so **none of them has an order**.
   *
   * ⚠ A source scan because there is no startup to run. What it can assert is
   * that the placement is not inside `onReady` and that it names the flag —
   * which is exactly the shape of the mistake, and the shape somebody
   * "simplifying" this later would reintroduce.
   */
  const app = readFileSync(join(here, "App.tsx"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  const onReadyBody = app.slice(app.indexOf("const onReady = (event"));
  assert.ok(onReadyBody.length > 0, "onReady is gone — this scan is asserting nothing");
  assert.ok(
    !/detailPanePlacement\(/.test(onReadyBody),
    "the Detail pane is placed inside onReady again — that runs BEFORE settings hydrate, " +
      "so the startup layout is decided against DEFAULT_SETTINGS. See settingsStore.hydrated.",
  );
  /**
   * ⚠⚠ **THE FIRST VERSION OF THIS ASSERTION WAS `/settingsHydrated/.test(app)`
   * AND THE BREAK-TEST WALKED STRAIGHT THROUGH IT.** Removing the guard from the
   * effect left the `const settingsHydrated = useSettingsStore(…)` line in
   * place, so the identifier was still in the file and the scan was satisfied.
   * **A whole-file search answers "is the word here", never "is it doing the
   * work"** — this repo's own rule that a sweep must re-find a known positive
   * first, met by a guard written twenty minutes earlier.
   */
  const effect = app.slice(app.indexOf("const placedDetail"), app.indexOf("const onReady = (event"));
  assert.ok(effect.length > 0, "the placement effect is gone — this scan is asserting nothing");
  assert.ok(
    /!settingsHydrated/.test(effect),
    "the Detail-pane placement no longer WAITS on settingsStore.hydrated. It runs before the " +
      "person's own settings arrive, so the startup layout is decided against DEFAULT_SETTINGS.",
  );
  assert.ok(
    /\}, \[[^\]]*settingsHydrated[^\]]*\]\)/.test(effect),
    "the placement effect does not re-run when the settings arrive, so the guard above never clears",
  );
});
