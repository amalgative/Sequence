/**
 * §18's settings and §5.1's primary baseline, as actions.
 *
 * ⚠ Both were panel-only. Every setting in the product was reachable by
 * clicking and by nothing else, and so was the choice of primary baseline —
 * which is what turns two of §5.4's fourteen DCMA checks on.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useSettingsStore } from "../state/settingsStore";
import { useSheetStore } from "../store/sheetStore";
import { demoSheet } from "../model/factory";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import { readSetting } from "../model/settingsTree";

const run = (name: string, params?: unknown) => conductor.dispatch(name, params);
const err = (r: unknown) => String((r as { result?: { error?: string } }).result?.error ?? "");

test("settings.list gives every setting a path, a value and a provenance", async () => {
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  const r = await run("settings.list", {});
  const list = (r as { result: { settings: { path: string; provenance: string }[] } }).result.settings;
  assert.ok(list.length > 0, "the tree is empty");
  for (const s of list) {
    assert.ok(s.path.includes("."), `${s.path} is not a dotted path`);
    assert.equal(s.provenance, "default", "nothing has been changed yet");
  }
});

test("a query narrows the list the way the panel's search does", async () => {
  const all = await run("settings.list", {});
  const some = await run("settings.list", { query: "theme" });
  const n = (r: unknown) => (r as { result: { settings: unknown[] } }).result.settings.length;
  assert.ok(n(some) > 0, "no setting matches 'theme'");
  assert.ok(n(some) < n(all), "the query did not narrow anything");
});

test("settings.set changes a setting and reports what it was", async () => {
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  const list = await run("settings.list", { query: "theme" });
  const path = (list as { result: { settings: { path: string }[] } }).result.settings[0].path;

  const before = readSetting(useSettingsStore.getState().settings, path);
  const r = await run("settings.set", { path, value: "dark" });
  assert.equal(err(r), "", "setting a real path was refused");
  assert.equal(readSetting(useSettingsStore.getState().settings, path), "dark");
  assert.deepEqual((r as { result: { was: unknown } }).result.was, before);
});

test("⚠ an unknown path is REFUSED, not silently ignored", async () => {
  // `writeSetting` ignores an unknown path — right for a panel that cannot
  // produce one, wrong for a caller that can. Invariant 8: a caller that
  // misspells a path must be told, not told nothing.
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  const before = JSON.stringify(useSettingsStore.getState().settings);
  const r = await run("settings.set", { path: "theme.nonexistent", value: 1 });
  assert.match(err(r), /No such setting/);
  assert.equal(JSON.stringify(useSettingsStore.getState().settings), before);
});

test("⚠ a value the schema rejects is refused WITH THE REASON, and changes nothing", async () => {
  // A setting is data and the schema is the only thing that knows a theme is an
  // enum. Letting a wrong type through would surface later, elsewhere, as a
  // rendering fault.
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  const list = await run("settings.list", { query: "theme" });
  const path = (list as { result: { settings: { path: string }[] } }).result.settings[0].path;
  const before = JSON.stringify(useSettingsStore.getState().settings);

  const r = await run("settings.set", { path, value: { not: "a theme" } });
  assert.match(err(r), /rejected that value/);
  assert.equal(JSON.stringify(useSettingsStore.getState().settings), before);
});

test("schedule.setPrimaryBaseline takes a name, and clears with null", async () => {
  useSheetStore.getState().setSheet(demoSheet());
  await run("schedule.takeBaseline", { name: "Contract baseline" });

  const set = await run("schedule.setPrimaryBaseline", { baseline: "Contract baseline" });
  assert.equal(err(set), "");
  const id = useSheetStore.getState().sheet.schedule.primaryBaselineId;
  assert.ok(id, "the primary baseline was not set");

  await run("schedule.setPrimaryBaseline", { baseline: null });
  assert.equal(useSheetStore.getState().sheet.schedule.primaryBaselineId, null);
});

test("an unknown baseline is refused by name", async () => {
  useSheetStore.getState().setSheet(demoSheet());
  const r = await run("schedule.setPrimaryBaseline", { baseline: "never taken" });
  assert.match(err(r), /No baseline/);
});
