/**
 * §18.2.1's Interface ▸ Status bar — *"Which elements it shows"*, and the three
 * it must never be able to hide.
 *
 * ⚠⚠ **THE REFUSAL IS THE LOAD-BEARING HALF OF THIS SECTION.** The manual
 * calculation badge, the circular-logic badge and the warning count are the bar
 * saying **the dates on screen do not follow from the rows above them**.
 * `StatusBar.tsx` calls the first *"what makes manual mode safe to offer at
 * all"*, and §4.3's own words are *"negative float is information, and hiding it
 * is how programmes lie"*. **A switch that turns off a warning is not a
 * preference; it is a supported way to ship a schedule that lies quietly.**
 *
 * ⚠⚠ **A COMMENT SAYING SO IS NOT A GUARD.** Three of `PLANNED_SECTIONS`' rows
 * rotted while carrying confident prose, and this repo's record is that a
 * sentence nobody re-runs is where a claim goes to die. The next person adding
 * a status-bar toggle will be doing an obviously reasonable thing; this is what
 * stops them, and it names the reason in the failure message.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import { SETTINGS_TREE } from "../model/settingsTree";

const here = dirname(fileURLToPath(import.meta.url));

const section = () =>
  SETTINGS_TREE.find((g) => g.id === "interface")?.sections.find((s) => s.id === "status-bar");

test("§18.2.1's Status bar section exists and every row defaults to SHOWN", () => {
  const s = section();
  assert.ok(s, "Interface ▸ Status bar is not in the tree");
  assert.ok(s.settings.length > 0);
  for (const row of s.settings) {
    const key = row.path.split(".")[1] as keyof typeof DEFAULT_SETTINGS.statusBar;
    assert.equal(
      DEFAULT_SETTINGS.statusBar[key],
      true,
      `${row.path} ships hidden — the bar's shipped contents must not change because it became configurable`,
    );
  }
});

test("⛔⛔ the three WARNINGS are not switchable, and never may be", () => {
  const paths = new Set(Object.keys(DEFAULT_SETTINGS.statusBar));
  const forbidden = [
    ["manual calculation", /manual|calculat|recalc|stale/i],
    ["circular logic", /cycle|circular|loop/i],
    ["the engine's warnings", /warning/i],
  ] as const;
  for (const [what, pattern] of forbidden) {
    const offending = [...paths].filter((p) => pattern.test(p));
    assert.deepEqual(
      offending,
      [],
      `A status-bar toggle for ${what} was added (${offending.join(", ")}). ` +
        `That element exists to say the dates on screen no longer follow from the rows — ` +
        `§4.3: "negative float is information, and hiding it is how programmes lie". ` +
        `It must not be hideable. If this is a deliberate ruling, the argument goes here.`,
    );
  }
});

test("⚠ the four switchable elements really are read by the bar", () => {
  /**
   * ⚠ The other half. Without this, `statusBar` could hold four fields nothing
   * consults and the test above would still pass — the exact state four `ai.*`
   * settings were found in and deleted for on 2026-08-30.
   *
   * ⚠ Comments excluded FIRST: this file's own rule, and `show.rowCount` inside
   * an explanatory comment would satisfy the scan without the bar reading it.
   */
  const bar = readFileSync(join(here, "StatusBar.tsx"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  for (const key of Object.keys(DEFAULT_SETTINGS.statusBar)) {
    assert.ok(
      bar.includes(`show.${key}`),
      `statusBar.${key} is authored and StatusBar.tsx does not read it — a switch wired to nothing`,
    );
  }
  // The control: `show` must be the settings object, not a local of the same
  // name that would satisfy every assertion above while reading nothing.
  assert.ok(
    /const show = useSettingsStore\(/.test(bar),
    "StatusBar.tsx no longer reads the status-bar settings at all",
  );
});
