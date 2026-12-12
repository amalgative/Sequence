/**
 * §18.3's saved profiles, as actions — `spec.md` §18.2.1's General ▸ Profiles.
 *
 * ⚠⚠ **The store could do all of this and nothing asked it to.** `saveCurrent`,
 * `overwrite` and `apply` had exactly one caller — a dropdown — and `rename` and
 * `remove` had **none at all**. Every one of them was already unit-tested and
 * correct, which is precisely why nothing caught it: a test of a module says
 * nothing about whether anything reaches for it, a sentence this repo now
 * carries in five places.
 *
 * ⚠ These tests dispatch through the registry rather than calling the store, so
 * they fail if an action is unregistered, misnamed or given the wrong params —
 * the part a store test cannot see.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./actions";
import { useProfilesStore } from "../state/profilesStore";
import { BUILTIN_PROFILES } from "../state/builtinProfiles";

const run = (name: string, params?: unknown) => conductor.dispatch(name, params);
const err = (r: unknown) => String((r as { result?: { error?: string } }).result?.error ?? "");
const res = <T,>(r: unknown) => (r as { result: T }).result;

/** Every test starts from an empty profile list — the store is a module singleton. */
const reset = () => useProfilesStore.setState({ profiles: [], activeProfileId: null });

test("workspace.saveProfile snapshots the current setup under a name", async () => {
  reset();
  const r = await run("workspace.saveProfile", { name: "Site review" });
  const out = res<{ saved: { id: string; name: string }; profiles: { name: string }[] }>(r);
  assert.equal(out.saved.name, "Site review");
  assert.deepEqual(out.profiles.map((p) => p.name), ["Site review"]);
  assert.equal(useProfilesStore.getState().profiles.length, 1);
});

test("⚠ an empty name is REFUSED, not defaulted to Untitled", async () => {
  reset();
  assert.match(err(await run("workspace.saveProfile", { name: "   " })), /needs a name/);
  assert.equal(useProfilesStore.getState().profiles.length, 0, "a profile was created anyway");
});

test("⚠⚠ a profile can be RENAMED — the capability that existed and was unreachable", async () => {
  reset();
  await run("workspace.saveProfile", { name: "Profile 1" });
  const r = await run("workspace.renameProfile", { profile: "Profile 1", name: "Tender programme" });
  assert.equal(res<{ renamed: { to: string } }>(r).renamed.to, "Tender programme");
  assert.deepEqual(useProfilesStore.getState().profiles.map((p) => p.name), ["Tender programme"]);
});

test("⚠ renaming to blank is refused rather than silently keeping the old name", async () => {
  reset();
  await run("workspace.saveProfile", { name: "Keep me" });
  assert.match(err(await run("workspace.renameProfile", { profile: "Keep me", name: "  " })), /needs a name/);
  assert.deepEqual(useProfilesStore.getState().profiles.map((p) => p.name), ["Keep me"]);
});

test("⚠⚠ a profile can be DELETED — the other capability with no caller", async () => {
  reset();
  await run("workspace.saveProfile", { name: "Scratch" });
  const id = useProfilesStore.getState().profiles[0].id;
  const r = await run("workspace.removeProfile", { profile: "Scratch" });
  assert.equal(res<{ removed: { id: string } }>(r).removed.id, id);
  assert.deepEqual(useProfilesStore.getState().profiles, []);
  assert.equal(useProfilesStore.getState().activeProfileId, null, "the active id still pointed at a deleted profile");
});

test("a profile resolves by NAME as well as by id — the id is a UUID nobody can see", async () => {
  reset();
  await run("workspace.saveProfile", { name: "By name" });
  const id = useProfilesStore.getState().profiles[0].id;
  assert.equal(res<{ applied: { id: string } }>(await run("workspace.applyProfile", { profile: "By name" })).applied.id, id);
  assert.equal(res<{ applied: { id: string } }>(await run("workspace.applyProfile", { profile: id })).applied.id, id);
  // Case-insensitively, because a person typing a name is not quoting a key.
  assert.equal(res<{ applied: { id: string } }>(await run("workspace.applyProfile", { profile: "by NAME" })).applied.id, id);
});

test("⚠⚠ an AMBIGUOUS name is refused, naming the candidates — never resolved by picking one", async () => {
  reset();
  await run("workspace.saveProfile", { name: "Site" });
  await run("workspace.saveProfile", { name: "Site" });
  const ids = useProfilesStore.getState().profiles.map((p) => p.id);

  for (const action of ["workspace.applyProfile", "workspace.updateProfile", "workspace.removeProfile"]) {
    const message = err(await run(action, { profile: "Site", name: "x" }));
    assert.match(message, /2 saved profiles/, `${action} resolved an ambiguous name`);
    for (const id of ids) assert.ok(message.includes(id), `${action} did not name the candidates`);
  }
  assert.equal(useProfilesStore.getState().profiles.length, 2, "an ambiguous call still mutated something");
});

test("⚠ a SHIPPED profile at the saved-profile door is redirected, not merely denied", async () => {
  // "No such profile: pm" would be true and useless — the caller asked for a
  // real thing at the wrong entry point, and the two are deliberately separate.
  reset();
  for (const key of ["pm", "builtin:pm"]) {
    const message = err(await run("workspace.applyProfile", { profile: key }));
    assert.match(message, /shipped profile/);
    assert.match(message, /workspace\.profile/, "the redirect must name the action that does work");
  }
  assert.match(err(await run("workspace.removeProfile", { profile: "builtin:scheduling" })), /shipped profile/);
});

test("an unknown profile lists what there is, rather than only saying no", async () => {
  reset();
  await run("workspace.saveProfile", { name: "Only one" });
  const message = err(await run("workspace.applyProfile", { profile: "nope" }));
  assert.match(message, /Only one/, "the saved profiles must be named");
  assert.match(message, /builtin:pm/, "the shipped ones too");
});

test("workspace.profiles reports shipped and saved SEPARATELY, and which is active", async () => {
  reset();
  await run("workspace.saveProfile", { name: "Mine" });
  const out = res<{
    shipped: { id: string }[];
    saved: { name: string }[];
    active: string | null;
  }>(await run("workspace.profiles", {}));
  assert.deepEqual(out.shipped.map((p) => p.id), BUILTIN_PROFILES.map((p) => p.id));
  assert.deepEqual(out.saved.map((p) => p.name), ["Mine"]);
  assert.equal(out.active, useProfilesStore.getState().profiles[0].id, "saving makes it active");
});

test("workspace.updateProfile overwrites in place — same id, same name", async () => {
  reset();
  await run("workspace.saveProfile", { name: "Amend me" });
  const id = useProfilesStore.getState().profiles[0].id;
  const out = res<{ updated: { id: string; name: string } }>(
    await run("workspace.updateProfile", { profile: "Amend me" }),
  );
  assert.equal(out.updated.id, id);
  assert.equal(useProfilesStore.getState().profiles.length, 1, "update created a second profile");
  assert.equal(useProfilesStore.getState().profiles[0].name, "Amend me");
});

test("⚠⚠ settings.open reports General's SURFACE, not an empty group", async () => {
  // Found by driving: the action flattens setting PATHS, a surface section has
  // none, and so General came back as `{"group":"General","sections":[]}` while
  // the panel beside it rendered a working profile manager. An agent reading
  // this would have concluded the group was empty — the settings equivalent of
  // a control wired to nothing, pointing the other way.
  const out = (await run("settings.open", {})) as {
    result: { groups: { group: string; sections: string[]; surfaces: string[] }[] };
  };
  const general = out.result.groups.find((g) => g.group === "General");
  assert.ok(general, "General is missing from settings.open");
  // ⚠ Containment, not a fixed list. General gained Shortcuts on 2026-08-11 and
  // this line had pinned the set to one — the assertion is that a surface is
  // REPORTED at all, and re-pinning the count just schedules the next break.
  assert.ok(general.surfaces.includes("Profiles (profiles)"), "Profiles is not reported");
  assert.ok(general.surfaces.includes("Shortcuts (shortcuts)"), "Shortcuts is not reported");
  const settingsGroup = out.result.groups.find((g) => g.group === "Interface");
  assert.deepEqual(settingsGroup?.surfaces, [], "a group of ordinary settings reports no surfaces");
});

test("⚠ every profile action is registered and appears in the manifest", async () => {
  // invariant 9 / A13 — the registry IS the MCP tool list and the palette, so an
  // action that exists in this file but never reached `register` is invisible to
  // every consumer except the one test that calls it directly.
  const names = conductor.manifest().map((t: { name: string }) => t.name);
  for (const name of [
    "workspace.profiles",
    "workspace.saveProfile",
    "workspace.applyProfile",
    "workspace.updateProfile",
    "workspace.renameProfile",
    "workspace.removeProfile",
  ]) {
    assert.ok(names.includes(name), `${name} is not in the manifest`);
  }
});
