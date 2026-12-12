/**
 * §18.1's resolution, where the whole product reads it.
 *
 * ⚠⚠ `settings` is the EFFECTIVE object and `user` is the person's own. Thirty-five
 * call sites read `settings` and none of them had to change, which is the point of
 * resolving here — but it puts a trap in the panel, and the last test is that trap.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { useSettingsStore, resolveSettings } from "./settingsStore";
import { DEFAULT_SETTINGS } from "../engine/settings/schema";
import { readSetting, writeSetting } from "../model/settingsTree";

const PATH = "theme.scale";
const shipped = readSetting(DEFAULT_SETTINGS, PATH) as number;

const fresh = () =>
  useSettingsStore.setState({ user: DEFAULT_SETTINGS, settings: DEFAULT_SETTINGS, workspace: {} });

test("with no workspace opinion, effective equals the user's own", () => {
  fresh();
  useSettingsStore.getState().setSettings(writeSetting(DEFAULT_SETTINGS, PATH, 1.4));
  const s = useSettingsStore.getState();
  assert.equal(readSetting(s.settings, PATH), 1.4);
  assert.equal(readSetting(s.user, PATH), 1.4);
});

test("⚠ an UNLOCKED workspace value replaces the shipped default", () => {
  fresh();
  useSettingsStore.getState().applyWorkspace({ [PATH]: { value: 1.1 } });
  assert.equal(readSetting(useSettingsStore.getState().settings, PATH), 1.1);
  assert.equal(readSetting(useSettingsStore.getState().user, PATH), shipped, "the user's own is untouched");
});

test("⚠⚠ and LOSES to a value the person actually chose", () => {
  fresh();
  useSettingsStore.getState().setSettings(writeSetting(DEFAULT_SETTINGS, PATH, 1.4));
  useSettingsStore.getState().applyWorkspace({ [PATH]: { value: 1.1 } });
  assert.equal(readSetting(useSettingsStore.getState().settings, PATH), 1.4);
});

test("⚠⚠ a LOCKED workspace value is a POLICY and beats the person's choice", () => {
  fresh();
  useSettingsStore.getState().setSettings(writeSetting(DEFAULT_SETTINGS, PATH, 1.4));
  useSettingsStore.getState().applyWorkspace({ [PATH]: { value: 1.1, locked: true } });
  const s = useSettingsStore.getState();
  assert.equal(readSetting(s.settings, PATH), 1.1, "the policy did not apply");
  assert.equal(readSetting(s.user, PATH), 1.4, "their own value must be kept, not overwritten");
});

test("⚠ dropping the policy restores what the person had chosen", () => {
  // The half that proves `user` was preserved rather than replaced — a firm
  // relaxing a standard must give everybody back their own value.
  fresh();
  useSettingsStore.getState().setSettings(writeSetting(DEFAULT_SETTINGS, PATH, 1.4));
  useSettingsStore.getState().applyWorkspace({ [PATH]: { value: 1.1, locked: true } });
  useSettingsStore.getState().applyWorkspace({});
  assert.equal(readSetting(useSettingsStore.getState().settings, PATH), 1.4);
});

test("⚠ a workspace value for a path the TREE does not know is ignored", () => {
  // A value from a later build must not appear as a field nothing reads.
  fresh();
  const out = resolveSettings(DEFAULT_SETTINGS, { "nope.notAPath": { value: 9 } });
  assert.deepEqual(out, DEFAULT_SETTINGS);
});

test("⚠ editing another setting while a policy is in force does not BAKE the policy in", () => {
  // ⚠⚠ The trap this whole split exists to avoid. The panel used to write with
  // `writeSetting(settings, …)` — the EFFECTIVE object — so saving any row would
  // have copied the workspace's value into the person's own settings, and a firm
  // dropping its policy would have left everybody silently still on it.
  fresh();
  const store = useSettingsStore.getState();
  store.applyWorkspace({ [PATH]: { value: 1.1, locked: true } });
  // Simulate the panel: write through `user`, never through `settings`.
  const s1 = useSettingsStore.getState();
  s1.setSettings(writeSetting(s1.user, "theme.preset", "light"));
  assert.equal(
    readSetting(useSettingsStore.getState().user, PATH),
    shipped,
    "the policy value was baked into the user's own settings",
  );
  // And dropping the policy still gives back the shipped value, not 1.1.
  useSettingsStore.getState().applyWorkspace({});
  assert.equal(readSetting(useSettingsStore.getState().settings, PATH), shipped);
});
