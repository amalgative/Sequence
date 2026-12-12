/**
 * §18.1's workspace rung.
 *
 * ⚠ The assertions worth having are about the difference between "the workspace
 * has no opinion" and "the workspace set null" — `resolveScope` reads a missing
 * key as the first and a present one as the second, so a `clear` that left the
 * key behind would keep the workspace overriding with `undefined` forever.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseWorkspaceSettings,
  useWorkspaceSettingsStore,
} from "./workspaceSettingsStore";
import { resolveScope } from "../model/settingScope";

const fresh = () => useWorkspaceSettingsStore.setState({ values: {} });

test("nothing stored parses to nothing rather than throwing", () => {
  assert.deepEqual(parseWorkspaceSettings(null), {});
  assert.deepEqual(parseWorkspaceSettings(""), {});
  assert.deepEqual(parseWorkspaceSettings("{{{"), {});
  assert.deepEqual(parseWorkspaceSettings("[]"), {}, "an array is not a value map");
});

test("⚠⚠ ONE bad entry costs that entry, never the file", () => {
  const raw = JSON.stringify({
    "theme.preset": { value: "light" },
    "theme.scale": { value: 1.2, nonsense: true },
    "ai.provider": { value: "x", locked: true },
  });
  const out = parseWorkspaceSettings(raw);
  assert.deepEqual(Object.keys(out).sort(), ["ai.provider", "theme.preset"]);
  assert.equal(out["ai.provider"].locked, true);
});

test("a value round-trips, lock and all", async () => {
  fresh();
  await useWorkspaceSettingsStore.getState().set("theme.preset", "light", true);
  const v = useWorkspaceSettingsStore.getState().values["theme.preset"];
  assert.deepEqual(v, { value: "light", locked: true });
});

test("⚠ an unlocked value carries no `locked` key at all, rather than `false`", () => {
  // `resolveScope` tests `locked === true`, so either would work — but a stored
  // `false` is noise in a file a person may open, and it invites reading the
  // absence of the key as a bug.
  fresh();
  return useWorkspaceSettingsStore
    .getState()
    .set("theme.preset", "light")
    .then(() => {
      assert.deepEqual(useWorkspaceSettingsStore.getState().values["theme.preset"], {
        value: "light",
      });
    });
});

test("⚠⚠ clear REMOVES the key — it does not set it to undefined", async () => {
  fresh();
  await useWorkspaceSettingsStore.getState().set("theme.preset", "light");
  await useWorkspaceSettingsStore.getState().clear("theme.preset");
  const values = useWorkspaceSettingsStore.getState().values;
  assert.equal("theme.preset" in values, false, "the key survived and would keep overriding");
  // And the ladder agrees: no opinion, not an opinion of `undefined`.
  assert.equal(resolveScope({ workspace: values["theme.preset"] }).scope, null);
});

test("⚠ a workspace value of NULL is an opinion and survives", async () => {
  fresh();
  await useWorkspaceSettingsStore.getState().set("theme.preset", null);
  const v = useWorkspaceSettingsStore.getState().values["theme.preset"];
  assert.deepEqual(v, { value: null });
  assert.equal(resolveScope({ workspace: v }).scope, "workspace");
});

test("hydrate replaces, and survives storage being unavailable", async () => {
  fresh();
  await useWorkspaceSettingsStore.getState().set("theme.preset", "light");
  await useWorkspaceSettingsStore
    .getState()
    .hydrate(async () => JSON.stringify({ "theme.scale": { value: 1.5 } }));
  const values = useWorkspaceSettingsStore.getState().values;
  assert.equal("theme.preset" in values, false, "hydrate merged instead of replacing");
  assert.deepEqual(values["theme.scale"], { value: 1.5 });

  await useWorkspaceSettingsStore.getState().hydrate(async () => {
    throw new Error("no storage");
  });
  assert.deepEqual(
    useWorkspaceSettingsStore.getState().values["theme.scale"],
    { value: 1.5 },
    "a failed read wiped what was already loaded",
  );
});
