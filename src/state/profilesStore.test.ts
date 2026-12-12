/**
 * §18.3's profiles — **`overwrite` and `apply`, which nothing exercised.**
 *
 * ⚠⚠ **THREE MUTANTS SURVIVED HERE AND THERE WAS NO TEST FILE FOR THIS MODULE.**
 * All three are the identity predicate: `overwrite` mutated to rewrite every
 * profile EXCEPT the one named, and `apply` to load a different profile's
 * settings than the one asked for. **A person clicking "Apply" on their
 * Scheduling profile would get somebody else's layout, and the suite stays
 * green.**
 *
 * ⚠ Two profiles minimum in every fixture. With one, `map(p => p.id !== id …)`
 * rewrites nothing and reads as a no-op — indistinguishable from a correct
 * overwrite that happened to change nothing.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useProfilesStore } from "./profilesStore";
import { useSettingsStore } from "./settingsStore";
import { useWorkspaceStore } from "./workspaceStore";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import { writeSetting } from "../model/settingsTree";

function reset(): void {
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  useSettingsStore.getState().applyWorkspace({});
  useWorkspaceStore.getState().reset();
  useProfilesStore.setState({ profiles: [], activeProfileId: null });
}
const profiles = () => useProfilesStore.getState().profiles;
const themeNow = () => useSettingsStore.getState().settings.theme.preset;

/** Set a preference, then snapshot it under `name`. */
function saveAs(name: string, preset: "dark" | "light" | "oled") {
  useSettingsStore.getState().setSettings(writeSetting(DEFAULT_SETTINGS, "theme.preset", preset));
  return useProfilesStore.getState().saveCurrent(name);
}

test("⚠ the fixture holds TWO profiles — with one, every wrong row is the right row", () => {
  reset();
  const a = saveAs("Scheduling", "light");
  const b = saveAs("Reporting", "oled");
  assert.equal(profiles().length, 2);
  assert.notEqual(a.id, b.id);
});

test("⛔⛔ APPLY loads the profile it was given", () => {
  reset();
  const scheduling = saveAs("Scheduling", "light");
  saveAs("Reporting", "oled");
  // Land somewhere neither profile holds, so "did nothing" is distinguishable.
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  assert.equal(themeNow(), "dark");

  useProfilesStore.getState().apply(scheduling.id);
  assert.equal(themeNow(), "light", "applying one profile loaded a different one's settings");
  assert.equal(useProfilesStore.getState().activeProfileId, scheduling.id);
});

test("⛔⛔ OVERWRITE rewrites the named profile and leaves the other alone", () => {
  reset();
  const scheduling = saveAs("Scheduling", "light");
  const reporting = saveAs("Reporting", "oled");

  // Change the live settings, then overwrite only the first.
  useSettingsStore.getState().setSettings(writeSetting(DEFAULT_SETTINGS, "theme.preset", "dark"));
  useProfilesStore.getState().overwrite(scheduling.id);

  const after = (id: string) => profiles().find((p) => p.id === id);
  assert.equal(after(scheduling.id)?.settings.theme.preset, "dark", "the overwrite did not land");
  assert.equal(after(reporting.id)?.settings.theme.preset, "oled", "the OTHER profile was overwritten");
  assert.equal(profiles().length, 2, "overwrite changed how many profiles exist");
});

test("⚠ applying an unknown id does nothing rather than throwing", () => {
  // `find` returning `undefined` is the guarded path, and the mutant reaches it
  // from the other direction — worth pinning so the guard is not removed as dead.
  reset();
  saveAs("Scheduling", "light");
  useSettingsStore.getState().setSettings(DEFAULT_SETTINGS);
  useProfilesStore.getState().apply("profile_does_not_exist");
  assert.equal(themeNow(), "dark", "an unknown profile changed the live settings");
});

test("⛔⛔ OVERWRITE snapshots against the profile's OWN previous workspace", () => {
  /**
   * ⚠⚠ `get().profiles.find(p => p.id === id)?.workspace` mutated to `!==` hands
   * `workspaceSnapshot` a DIFFERENT profile's layout as the baseline. The store's
   * comment says why that argument exists at all: the snapshot reads the live
   * dock through a bridge, and the previous workspace is what it falls back to
   * for anything the dock cannot report. **So overwriting one profile would
   * inherit another profile's panels for exactly the parts that could not be
   * read** — which on a headless run is all of them.
   *
   * ⚠ Asserted through the RAIL, which `workspaceSnapshot` takes from the live
   * workspace store rather than the bridge, plus the two profiles differing in it
   * — with identical layouts the wrong baseline is indistinguishable.
   */
  reset();
  const scheduling = saveAs("Scheduling", "light");
  // Give the second profile a visibly different rail before saving it.
  useWorkspaceStore.getState().setRailPanelHidden("cost", true);
  const reporting = saveAs("Reporting", "oled");
  assert.deepEqual(
    reporting.workspace?.rail.hidden,
    ["cost"],
    "the two profiles were saved with the same rail, so this test cannot fail",
  );
  assert.deepEqual(scheduling.workspace?.rail.hidden, [], "the first profile already hid something");

  // Now hide something else and overwrite the FIRST profile.
  useWorkspaceStore.getState().setRailPanelHidden("cost", false);
  useWorkspaceStore.getState().setRailPanelHidden("scenarios", true);
  useProfilesStore.getState().overwrite(scheduling.id);

  const after = (id: string) => profiles().find((p) => p.id === id);
  assert.deepEqual(
    after(scheduling.id)?.workspace?.rail.hidden,
    ["scenarios"],
    "the overwrite did not take the live rail",
  );
  assert.deepEqual(
    after(reporting.id)?.workspace?.rail.hidden,
    ["cost"],
    "the other profile's layout was rewritten",
  );
});
