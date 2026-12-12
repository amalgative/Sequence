import { test } from "node:test";
import assert from "node:assert/strict";
import { hydrateLayout, parseProfilesFile, PROFILES_CONFIG, resetLayoutPersistenceForTests, WORKSPACE_CONFIG, type LayoutIo } from "./layoutPersistence";
import { useWorkspaceStore } from "./workspaceStore";
import { useProfilesStore } from "./profilesStore";

/**
 * ⛔ The layout and the saved profiles survive a restart. Found by the support-site capture, 2026-09-24: neither was
 * ever written, so a profile, a rearranged rail and a hidden toolbar lasted only until Sequence closed.
 */

const disk = (initial: Record<string, string> = {}) => {
  const files = new Map(Object.entries(initial));
  const io: LayoutIo = { load: async (n) => files.get(n) ?? null, save: async (n, j) => void files.set(n, j) };
  return { files, io };
};
const settle = () => new Promise((r) => setTimeout(r, 0));

test("⛔ a hidden toolbar and a reordered, trimmed rail are written — and read back on the next start", async () => {
  resetLayoutPersistenceForTests();
  useWorkspaceStore.getState().reset();
  const { files, io } = disk();
  const stop = await hydrateLayout(io);
  const ws = useWorkspaceStore.getState();
  ws.setRailOrder(["views", "schedule"]);
  ws.setRailPanelHidden("quality", true);
  ws.setWorkspace({ ...useWorkspaceStore.getState().workspace, toolbar: { hidden: true } } as never);
  await settle();
  const saved = JSON.parse(files.get(WORKSPACE_CONFIG) ?? "null");
  assert.ok(saved, "the workspace was never written");

  // "Restart": the old process stops saving, the live store is back to its default, then hydrate from disk.
  stop();
  resetLayoutPersistenceForTests();
  useWorkspaceStore.getState().reset();
  (await hydrateLayout(io))();
  const back = useWorkspaceStore.getState().workspace as unknown as Record<string, unknown>;
  assert.deepEqual(back, saved, "the stored layout did not come back");
});

test("⛔ saved profiles are written and read back; the savers start only AFTER the stored values are read", async () => {
  resetLayoutPersistenceForTests();
  useProfilesStore.getState().hydrate({ profiles: [], activeProfileId: null });
  const stored = { profiles: [{ id: "p1", name: "Site", settings: {} }], activeProfileId: "p1" };
  const { files, io } = disk({ [PROFILES_CONFIG]: JSON.stringify(stored) });
  const stop = await hydrateLayout(io);
  assert.deepEqual(useProfilesStore.getState().profiles.map((p) => p.name), ["Site"], "the stored profile was not read");
  assert.equal(useProfilesStore.getState().activeProfileId, "p1");
  // ⚠ Reading did not overwrite the file with an empty list first.
  assert.equal(JSON.parse(files.get(PROFILES_CONFIG)!).profiles.length, 1);
  useProfilesStore.getState().saveCurrent("Office");
  await settle();
  assert.deepEqual(JSON.parse(files.get(PROFILES_CONFIG)!).profiles.map((p: { name: string }) => p.name), ["Site", "Office"], "a new profile was not written");
  stop();
});

test("⚠ an unreadable or hostile stored file costs nothing: junk is dropped, never thrown", () => {
  assert.deepEqual(parseProfilesFile(null), { profiles: [], activeProfileId: null });
  const f = parseProfilesFile({ profiles: [{ id: 1 }, null, { id: "a", name: "A", settings: { theme: "nonsense" } }], activeProfileId: "gone" });
  assert.deepEqual(f.profiles.map((p) => p.id), ["a"]);
  assert.equal(f.activeProfileId, null, "an active id naming no profile was kept");
});
