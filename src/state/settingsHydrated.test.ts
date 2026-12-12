/**
 * `settingsStore.hydrated` — **has the person's own settings file been LOOKED
 * for yet**.
 *
 * ⚠⚠ **THIS FLAG EXISTS BECAUSE OF A DEFECT DRIVING FOUND ON 2026-09-01, AND
 * THE DEFECT IS THE INTERESTING PART.** §18.2.1's Interface ▸ Layout chooses
 * where the Detail pane docks. The control worked, the value reached
 * `~/.config/com.amalgative.sequence/settings.json`, and **the pane still came
 * back below on every launch** — because `App.onReady` builds the dock the
 * moment dockview mounts and `hydrate()` is an async IPC read that lands after
 * it. The startup decision was always made against `DEFAULT_SETTINGS`.
 *
 * ⚠⚠ **THE SUITE WAS GREEN THROUGHOUT AND COULD NOT HAVE BEEN OTHERWISE.**
 * Every test here sets the store and reads it back; **none of them has a
 * startup, so none of them has an ORDER**. That is this repo's own recurring
 * sentence — *"a green suite says nothing about a menu, a legend or a cell"* —
 * met one layer further in: a green suite says nothing about WHEN.
 *
 * ⚠ **The rule this leaves behind, which is the transferable part:** a consumer
 * that RE-READS a setting on every use needs nothing. One that reads it ONCE and
 * builds something must wait on `hydrated`. The status bar, the grid and the
 * exporters are all the first kind; the dock's opening layout is the second, and
 * it was the only one.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSettingsStore } from "./settingsStore";
import { DEFAULT_SETTINGS, parseSettings } from "../engine/settings/schema";
import { writeSetting } from "../model/settingsTree";

function reset() {
  useSettingsStore.setState({ hydrated: false, user: DEFAULT_SETTINGS, settings: DEFAULT_SETTINGS });
  useSettingsStore.getState().applyWorkspace({});
}

test("⚠⚠ it starts FALSE — the shipped defaults are live but they are not the person's", () => {
  reset();
  assert.equal(useSettingsStore.getState().hydrated, false);
});

test("a successful read sets it, along with the values", async () => {
  reset();
  const stored = writeSetting(DEFAULT_SETTINGS, "layout.detailPane", "right");
  await useSettingsStore.getState().hydrate(async () => JSON.stringify(stored));
  assert.equal(useSettingsStore.getState().hydrated, true);
  assert.equal(useSettingsStore.getState().settings.layout.detailPane, "right");
});

test("⛔ an UNREADABLE file still sets it — we have looked, and that is what it means", async () => {
  /**
   * ⚠⚠ **The failure path is the one that matters.** Anything waiting on this
   * flag is waiting to make a decision it will only make once; leaving it false
   * over a corrupt file would hang that decision forever rather than let it
   * proceed on the defaults. **A flag meaning "the answer arrived" and a flag
   * meaning "we asked" are different flags, and only the second is safe here.**
   */
  reset();
  await useSettingsStore.getState().hydrate(async () => {
    throw new Error("no config directory");
  });
  assert.equal(useSettingsStore.getState().hydrated, true, "a failed read left the app waiting forever");
  assert.deepEqual(useSettingsStore.getState().settings, DEFAULT_SETTINGS, "a failed read changed the values");
});

test("⚠ so does a file of nonsense, for the same reason", async () => {
  reset();
  await useSettingsStore.getState().hydrate(async () => "{not json");
  assert.equal(useSettingsStore.getState().hydrated, true);
});

test("⚠ and an ABSENT file, which is the ordinary first launch", async () => {
  reset();
  await useSettingsStore.getState().hydrate(async () => null);
  assert.equal(useSettingsStore.getState().hydrated, true);
  assert.deepEqual(useSettingsStore.getState().settings, parseSettings(null));
});
