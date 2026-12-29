/**
 * §5.4's quality thresholds — the setting, the resolution and the engine, end
 * to end.
 *
 * ⚠⚠ **`checkQuality` HAS ALWAYS TAKEN `{ highDays, tolerance }` AND NOTHING
 * EVER SUPPLIED THEM.** The options existed, `DEFAULTS = { highDays: 44,
 * tolerance: 0.05 }` filled them in, and both callers scored every programme
 * against DCMA's standard numbers with no way for anyone to reach them. The
 * `PLANNED_SECTIONS` row for Scheduling ▸ Quality said so — after first saying
 * the thresholds were FIXED, which was wrong in the other direction.
 *
 * ⚠⚠ **THE WHOLE CHAIN, for `defaultSchedulingMode.test.ts`'s reason**, written
 * there in as many words: a test that stopped at the store *"would pass
 * throughout the period the field did nothing, which is precisely the state it
 * was found in"*. So these dispatch the real action and read the number the
 * engine printed.
 *
 * ⚠ **And they are the first test of §18.1's WORKSPACE rung against a real
 * setting.** The rung has been built since 2026-08-11 — a store, a resolver and
 * a "Set as standard" control on every row — and every one of the fourteen
 * settings that existed declared `user`, so the mechanism had never resolved
 * anything a person could see.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { conductor } from "./actions";
import { useSheetStore } from "../store/sheetStore";
import { useSettingsStore } from "../state/settingsStore";
import { demoSheet } from "../model/factory";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import { thresholdsFrom } from "../engine/schedule/quality";

interface Check {
  ref: string;
  name: string;
  threshold: string;
}

function reset() {
  useSheetStore.getState().setSheet(demoSheet());
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  useSettingsStore.getState().applyWorkspace({});
}

async function checks(): Promise<Check[]> {
  const r = await conductor.dispatch("schedule.checkQuality", {});
  assert.equal(r.ok, true, "the quality check refused");
  // ⚠ The cast shape `defaultSchedulingMode.test.ts` uses — a dispatch result is
  // a union, and the assertion above is what makes the narrowing honest.
  const out = (r.ok === true ? r.result : null) as { checks: Check[] };
  return out.checks;
}

/** The high-float check names its own cut-off, so the number is readable. */
const highFloatName = (all: Check[]) => all.find((c) => c.name.startsWith("High float"))?.name;
/**
 * The distinct tolerance PERCENTAGES the engine printed.
 *
 * ⚠ The number, not the whole string: DCMA 10 writes `≤ 5% unresourced` while
 * the rest write `≤ 5%`, and comparing strings made this read as two different
 * tolerances when it is one.
 */
const tolerances = (all: Check[]) =>
  [...new Set(all.map((c) => /^≤ ([\d.]+)%/.exec(c.threshold)?.[1]).filter(Boolean))];

test("⚠ the converter is the exact inverse of the unit it stores", () => {
  // ⚠ The literals are DCMA's: 44 working days, 5 per cent. The engine wants
  // the percentage as a FRACTION and the field stores the percentage.
  assert.deepEqual(thresholdsFrom({ highDays: 44, tolerancePercent: 5 }), {
    highDays: 44,
    tolerance: 0.05,
  });
  assert.deepEqual(thresholdsFrom({ highDays: 10, tolerancePercent: 20 }), {
    highDays: 10,
    tolerance: 0.2,
  });
  // ⚠ Zero is a real answer — "no failures allowed" — not a degenerate one.
  assert.equal(thresholdsFrom({ highDays: 1, tolerancePercent: 0 }).tolerance, 0);
});

test("⛔⛔ THE SHIPPED DEFAULTS REACH THE ENGINE — the control for everything below", () => {
  reset();
  // ⚠ Without this, a test showing "the setting changed the number" could pass
  // with the default path broken: both readings would be the authored one.
  return checks().then((all) => {
    assert.equal(highFloatName(all), "High float (> 44d)", "the shipped 44 is not what the engine used");
    assert.deepEqual(tolerances(all), ["5"], "the shipped 5% is not what the engine used");
  });
});

test("⛔⛔ A PERSON'S THRESHOLDS REACH THE ENGINE, both of them", () => {
  reset();
  useSettingsStore.getState().update((u) => ({
    ...u,
    // ⚠ `checksSkipped: []` because `update` replaces the whole block: leaving it
    // out would drop the selection while asserting about the thresholds, and the
    // engine would grade seventeen checks for a reason no reader could see.
    quality: { highDays: 10, tolerancePercent: 20, checksSkipped: [] },
  }));
  return checks().then((all) => {
    assert.equal(highFloatName(all), "High float (> 10d)", "highDays never left the settings store");
    assert.deepEqual(tolerances(all), ["20"], "the tolerance never left the settings store");
  });
});

test("⛔⛔ A WORKSPACE STANDARD OUTRANKS THE PERSON — §18.1's rung, on a real setting", () => {
  reset();
  useSettingsStore.getState().update((u) => ({
    ...u,
    // ⚠ `checksSkipped: []` because `update` replaces the whole block: leaving it
    // out would drop the selection while asserting about the thresholds, and the
    // engine would grade seventeen checks for a reason no reader could see.
    quality: { highDays: 10, tolerancePercent: 20, checksSkipped: [] },
  }));
  /**
   * ⚠ Through `applyWorkspace`, the store's own seam, rather than through
   * `workspaceSettingsStore.set` — that one persists, and this is about
   * RESOLUTION rather than about the config directory.
   *
   * ⚠⚠ `locked`, because §18.1's policy is the case that must win over a value
   * the person has actually SET. An unlocked standard against an unset user
   * value would pass without telling us which rule did it.
   */
  useSettingsStore.getState().applyWorkspace({
    "quality.highDays": { value: 30, locked: true },
  });
  return checks().then((all) => {
    assert.equal(highFloatName(all), "High float (> 30d)", "the workspace policy did not reach the engine");
    // ⚠ And the one the workspace said nothing about keeps the person's value —
    // a resolver that flattened everything to the standard would fail here.
    assert.deepEqual(tolerances(all), ["20"], "a path the workspace never mentioned was overwritten");
  });
});

/* ── the completeness guard ───────────────────────────────────────────────── */

const SRC = join(fileURLToPath(new URL(".", import.meta.url)), "..");

/** ⚠ Comments stripped: a guard a COMMENT can satisfy guards nothing. */
const codeOnly = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/.*$/gm, "$1");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts")) out.push(path);
  }
  return out;
}

/**
 * ⛔⛔ **THE SHAPE THAT FAILED THIS MORNING, INVERTED BEFORE IT COULD.** The
 * chrome-zoom guard listed two ancestors that must not read a variable and was
 * blind to a third; the fix was to list what MAY. This is the same move made in
 * advance: rather than naming the two call sites and hoping a third is noticed,
 * it says **every caller of `checkQuality` supplies the thresholds** — so a
 * third caller fails until somebody decides otherwise.
 *
 * ⚠ Its control is the count. A scan that stopped finding callers — a rename, a
 * moved file, a comment stripper that ate too much — fails here rather than
 * passing with an empty set.
 */
test("⛔⛔ EVERY caller of checkQuality supplies the authored thresholds", () => {
  const callers = walk(SRC)
    .map((path) => ({ path, code: codeOnly(readFileSync(path, "utf8")) }))
    // ⚠ The engine module DEFINES it; calling itself is not a caller.
    .filter((f) => !f.path.endsWith(join("engine", "schedule", "quality.ts")))
    .filter((f) => /\bcheckQuality\s*\(/.test(f.code));

  /*
   * ⚠ ONE since 2026-09-23: the action and the panel each passed the same six options, and §12.2's
   * quality widget would have been a third — so all three now call `engine/schedule/qualityFor.ts`,
   * the one caller left. The next test holds the three to it.
   */
  assert.equal(
    callers.length,
    1,
    `expected the one caller of checkQuality (engine/schedule/qualityFor.ts), found ${callers.length}: ${callers.map((c) => c.path).join(", ")}`,
  );

  for (const caller of callers) {
    assert.ok(
      caller.code.includes("thresholdsFrom("),
      `${caller.path} calls checkQuality without the authored thresholds — it will grade against DCMA's defaults while the rest of the product uses the workspace's`,
    );
  }
});
