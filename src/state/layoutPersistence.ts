/**
 * The shell layout and the saved profiles, kept between runs — the config dir on desktop, localStorage on the web,
 * through the same `configLoad` / `configSave` every other workspace-level store uses.
 *
 * ⛔⛔ **NEITHER WAS EVER SAVED.** Found by the support-site capture, 2026-09-24: `profilesStore` had carried a
 * `hydrate` and a `ProfilesFile` "persisted to disk (profiles.json)" since July, and nothing called the one or wrote
 * the other; the live workspace (rail order and visibility, hidden menus, the toolbar switch, the drawer width) had
 * no storage at all. So a saved profile, a rearranged rail and a hidden toolbar all lasted exactly until Sequence
 * closed — while the changelog, the docs and the feature that had just shipped said a profile "remembers" them.
 * Keyboard shortcuts were the exception (`keybindingsStore` has always saved itself).
 *
 * ⚠ ORDER MATTERS: the savers subscribe only AFTER the stored values are read. Subscribed first, the store's own
 * startup default would be written over what was on disk before it could be loaded — the same trap
 * `settingsStore.hydrate` documents for settings.
 * ⚠ Fire-and-forget saves, as `ruleSetsStore.persist` reasons: a failed write must not roll back what the person
 * can already see.
 */

import { configLoad, configSave } from "../ipc/commands";
import { parseSettings } from "../engine/settings/schema";
import { parseWorkspace } from "../model/workspace";
import { useWorkspaceStore } from "./workspaceStore";
import { useProfilesStore, type Profile, type ProfilesFile } from "./profilesStore";

export const WORKSPACE_CONFIG = "workspace-layout";
export const PROFILES_CONFIG = "profiles";

export interface LayoutIo {
  load: (name: string) => Promise<string | null>;
  save: (name: string, json: string) => Promise<void>;
}

const json = (raw: string | null): unknown => {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/** A stored profiles file, defensively: every profile's settings and layout re-parsed, anything unreadable dropped. */
export function parseProfilesFile(value: unknown): ProfilesFile {
  const v = (value ?? {}) as { profiles?: unknown; activeProfileId?: unknown };
  const profiles: Profile[] = (Array.isArray(v.profiles) ? v.profiles : []).flatMap((p) => {
    const q = p as Partial<Profile> | null;
    if (!q || typeof q.id !== "string" || typeof q.name !== "string") return [];
    return [{ id: q.id, name: q.name, settings: parseSettings(q.settings), ...(q.workspace !== undefined ? { workspace: parseWorkspace(q.workspace) } : {}) }];
  });
  const active = typeof v.activeProfileId === "string" && profiles.some((p) => p.id === v.activeProfileId) ? v.activeProfileId : null;
  return { profiles, activeProfileId: active };
}

let started = false;

/** Read both, then save each whenever it changes. Called once at startup; a second call is a no-op. Returns an unsubscribe. */
export async function hydrateLayout(io: LayoutIo = { load: configLoad, save: configSave }): Promise<() => void> {
  if (started) return () => {};
  started = true;
  const [ws, pf] = await Promise.all([io.load(WORKSPACE_CONFIG).catch(() => null), io.load(PROFILES_CONFIG).catch(() => null)]);
  const storedWorkspace = json(ws);
  if (storedWorkspace !== null) useWorkspaceStore.getState().setWorkspace(parseWorkspace(storedWorkspace));
  const storedProfiles = json(pf);
  if (storedProfiles !== null) useProfilesStore.getState().hydrate(parseProfilesFile(storedProfiles));

  const persist = (name: string, value: unknown) => void io.save(name, JSON.stringify(value)).catch(() => {});
  const offWorkspace = useWorkspaceStore.subscribe((s, prev) => {
    if (s.workspace !== prev.workspace) persist(WORKSPACE_CONFIG, s.workspace);
  });
  const offProfiles = useProfilesStore.subscribe((s, prev) => {
    if (s.profiles !== prev.profiles || s.activeProfileId !== prev.activeProfileId) persist(PROFILES_CONFIG, { profiles: s.profiles, activeProfileId: s.activeProfileId } satisfies ProfilesFile);
  });
  // The app never stops saving; a test does, to stand in for a process that has ended.
  return () => {
    offWorkspace();
    offProfiles();
  };
}

/** Tests only: allow `hydrateLayout` to run again in the same process. */
export function resetLayoutPersistenceForTests(): void {
  started = false;
}
