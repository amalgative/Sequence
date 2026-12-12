import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, parseSettings } from "./schema";
// ⚠ IMPORTED, never restated. `schema.ts`'s own header says these bounds come from
// the module that OWNS row geometry "rather than being restated here", because a
// setting whose range disagrees with `clampRowHeight` offers values the store
// silently moves. A test that hardcoded them would be the same mistake one layer
// out — and the first draft of the table below did exactly that, guessing 80
// against a real 64, and failed.
import { DEFAULT_ROW_HEIGHT, ROW_HEIGHT_MAX, ROW_HEIGHT_MIN } from "../../model/view";

test("⚠ a settings file written by the EDITOR fork still loads", () => {
  // The prune removed ~517 lines of another product's settings. Nothing here is
  // `.strict()`, so zod STRIPS unknown keys rather than rejecting the object —
  // which is what makes removing fields safe for data already on disk. If this
  // ever fails, someone added `.strict()` and every existing profile and
  // settings file just became unreadable.
  const fromTheFork = {
    version: 1,
    theme: { preset: "light", scale: 1.25 },
    ai: { enabled: true, provider: "anthropic", mcpBridge: { enabled: true, url: "ws://x:1" } },
    // Everything below is the editor's and no longer exists here.
    behavior: { wheelZoomSpeed: 8, marqueeFlip: true },
    units: { system: "imperial" },
    toolDefaults: { measure: { lineStyle: "dashed" } },
    text: { font: "Helvetica" },
    dimension: {},
    signature: { name: "Dana" },
    customTools: [{ id: "t1" }],
    toolbox: { view: "symbol" },
    layout: { activityBar: "right", toolGroups: {} },
  };
  const s = parseSettings(fromTheFork);
  assert.equal(s.theme.preset, "light", "the settings Sequence DOES use survive");
  assert.equal(s.theme.scale, 1.25);
  assert.equal(s.ai.mcpBridge.enabled, true);
  assert.equal(s.ai.mcpBridge.url, "ws://x:1");
  assert.equal("behavior" in s, false, "and the editor's vocabulary is dropped");
  assert.equal("units" in s, false);
  assert.equal("signature" in s, false);
});

test("⚠ one bad value costs that FIELD, never the file", () => {
  // `.catch(...)` is per field. A single unparseable colour must not lose
  // someone every other preference they have set.
  /**
   * ⚠ This used `ai.provider` and `ai.enabled` as its second example until
   * 2026-08-30, when both fields were removed for being read by nothing. The
   * ASSERTION is unchanged in substance — a bad value costs its own field and
   * nothing else — and now rides on fields that exist: an out-of-range recent
   * cap and a non-string server URL, each beside a good value that survives.
   */
  const s = parseSettings({
    theme: { preset: "nonsense", scale: 99, colors: { accent: "#00ff00" } },
    files: { recentLimit: 999 },
    collab: { serverUrl: 42, displayName: "Sam" },
  });
  assert.equal(s.theme.preset, "dark", "the bad preset falls back");
  assert.equal(s.theme.scale, 1, "the out-of-range scale falls back");
  assert.equal(s.theme.colors.accent, "#00ff00", "…and the good value beside it survives");
  assert.equal(s.files.recentLimit, 12, "the out-of-range cap falls back to the default");
  assert.equal(s.collab.serverUrl, "", "a non-string url falls back");
  assert.equal(s.collab.displayName, "Sam", "as does the good value beside THAT one");
});

test("nothing at all gives the shipped defaults", () => {
  assert.deepEqual(parseSettings(undefined), DEFAULT_SETTINGS);
  assert.deepEqual(parseSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(parseSettings("not an object"), DEFAULT_SETTINGS);
});

test("⚠ `version` survives the prune — a migration has to read something", () => {
  assert.equal(typeof DEFAULT_SETTINGS.version, "number");
  assert.equal(parseSettings({ version: 7 }).version, 7);
});

test("the MCP bridge is OFF by default, and local", () => {
  // §15.5: opt-in and local only, because invariant 6 puts permission on a
  // server that does not exist until Phase 4 — so the bridge carries the rights
  // of whoever is at the keyboard.
  assert.equal(DEFAULT_SETTINGS.ai.mcpBridge.enabled, false);
  assert.match(DEFAULT_SETTINGS.ai.mcpBridge.url, /^ws:\/\/127\.0\.0\.1/);
});

// ---------------------------------------------------------------------------
// ⚠⚠ THE NUMERIC BOUNDS — 24 of them, and nothing had ever asserted one
//
// Found 2026-09-02 by asking which files the mutation sweep cannot measure AT ALL.
// This file generates **zero mutants**: it is `.min()`, `.max()`, `.catch()` and
// `.default()` with no comparison, arithmetic or `&&` anywhere for the sweep's
// operators to change. So it sat inside `engine/`, which three documents call
// FULLY SWEPT, with 49 `.catch()`es and 24 bounds that no instrument here could
// reach and no test had ever landed on.
//
// ⚠⚠ **`.catch()` IS SILENT BY DESIGN, WHICH IS WHAT MAKES A WRONG BOUND
// DANGEROUS.** An out-of-range value does not raise — it degrades to the default.
// Settings now persist to `settings.json`, so a bound that is wrong by one
// rewrites somebody's stored preference on load and reports nothing.
//
// ⚠ **Each bound is asserted AT the threshold and one step outside it.** A test
// that stops either side of a threshold measures the middle of the range, not the
// rule — this repository's single most repeated finding, and the reason `<` and
// `<=` were once the same test suite.
// ---------------------------------------------------------------------------

/** `min`/`max` as declared in `schema.ts`, with the value each field falls back to. */
const BOUNDS: { path: string; min: number; max: number; fallback: number; int: boolean }[] = [
  { path: "theme.scale", min: 0.75, max: 1.75, fallback: 1, int: false },
  { path: "notifications.quietStart", min: 0, max: 1439, fallback: 1200, int: true },
  { path: "notifications.quietEnd", min: 0, max: 1439, fallback: 420, int: true },
  { path: "notifications.hourlyCap", min: 1, max: 200, fallback: 20, int: true },
  { path: "files.recentLimit", min: 0, max: 50, fallback: 12, int: true },
  { path: "quality.highDays", min: 1, max: 365, fallback: 44, int: true },
  { path: "quality.tolerancePercent", min: 0, max: 100, fallback: 5, int: false },
  { path: "grid.rowHeight", min: ROW_HEIGHT_MIN, max: ROW_HEIGHT_MAX, fallback: DEFAULT_ROW_HEIGHT, int: true },
  { path: "grid.frozenColumnCount", min: 0, max: 10, fallback: 0, int: true },
  { path: "sharing.expiresInDays", min: 0, max: 3650, fallback: 0, int: true },
  { path: "scheduling.newRowDurationDays", min: 0, max: 365, fallback: 1, int: true },
  { path: "output.rasterScale", min: 1, max: 4, fallback: 2, int: true },
];

function nest(path: string, value: unknown): Record<string, unknown> {
  const keys = path.split(".");
  const out: Record<string, unknown> = {};
  let node = out;
  keys.forEach((k, i) => {
    if (i === keys.length - 1) node[k] = value;
    else node = (node[k] = {}) as Record<string, unknown>;
  });
  return out;
}

function read(settings: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], settings);
}

/** What the schema makes of one value at one path. */
const at = (path: string, value: unknown) => read(parseSettings(nest(path, value)), path);

test("⚠⚠ every bounded setting ACCEPTS its own minimum and maximum", () => {
  // The thresholds themselves. If `min` were tightened by one, the value a person
  // is offered at the end of the slider would silently become the default instead.
  for (const b of BOUNDS) {
    assert.equal(at(b.path, b.min), b.min, `${b.path}: the declared minimum ${b.min} was refused`);
    assert.equal(at(b.path, b.max), b.max, `${b.path}: the declared maximum ${b.max} was refused`);
  }
});

test("⚠⚠ every bounded setting REFUSES one step outside, and falls back silently", () => {
  // One step, not a wild value: adjacent-outside is what separates `<` from `<=`.
  //
  // ⚠ For `grid.frozenColumnCount` and `sharing.expiresInDays` the fallback IS the
  // minimum (both 0), so the two assertions below return the same number and cannot
  // tell "accepted" from "caught". They still discriminate the bound's EXISTENCE:
  // with no `.min()`, a negative would survive as itself rather than becoming 0.
  for (const b of BOUNDS) {
    const step = b.int ? 1 : 0.01;
    assert.equal(at(b.path, b.min - step), b.fallback, `${b.path}: ${b.min - step} was accepted below the minimum`);
    assert.equal(at(b.path, b.max + step), b.fallback, `${b.path}: ${b.max + step} was accepted above the maximum`);
  }
});

test("⚠ an INTEGER setting refuses a fraction rather than rounding it", () => {
  // `.int()` is its own decision and had no test. Rounding here would put a value in
  // `settings.json` that the person never chose and the surface cannot show.
  for (const b of BOUNDS.filter((x) => x.int)) {
    const inRange = Math.min(b.max, b.min + 1) - 0.5;
    if (inRange <= b.min || inRange >= b.max) continue; // no fractional point strictly inside
    assert.equal(at(b.path, inRange), b.fallback, `${b.path}: the fraction ${inRange} was not refused`);
  }
});

test("⚠ the fallback of every bounded setting is what the shipped defaults carry — the control", () => {
  // Ties the table above to the schema rather than to my reading of it. If a
  // `.catch()` is changed without this table following, the two disagree here
  // instead of the tests quietly asserting the wrong fallback everywhere.
  for (const b of BOUNDS) {
    assert.equal(read(DEFAULT_SETTINGS, b.path), b.fallback, `${b.path}: the table's fallback is not the shipped default`);
  }
});
