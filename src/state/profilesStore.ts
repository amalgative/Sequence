import { create } from "zustand";
import { parseSettings, type UserSettings } from "../engine/settings/schema";
import { useSettingsStore } from "./settingsStore";
import { useWorkspaceStore } from "./workspaceStore";
import { applyDock, captureDock } from "../model/viewSurfaces";
import { defaultWorkspace, isApplicableDock, parseWorkspace, type Workspace } from "../model/workspace";
import { builtinProfileById } from "./builtinProfiles";

/**
 * A workspace profile: a named snapshot of the whole {@link UserSettings}
 * template (theme, layout edges, toolbar/activity-bar config, units, defaults,
 * …). Applying one swaps the live settings; users save the current state as a
 * profile to switch setups on the fly.
 *
 * ⚠ **This line used to cite "spec §23", and Sequence's spec has no §23** — it is
 * a citation forked from the editor. The clause that governs here is **§18.3**,
 * which has specified profiles all along and, since 2026-07-29, states what the
 * two shipped ones contain. Two sessions searched for §23, found nothing, and
 * recorded that the spec was silent on profiles; it never was.
 *
 * ⚠ **`workspace` is the D11 extension**, and the note that used to sit here —
 * "a profile captures UserSettings only, not the transient dock layout" — was
 * the exact gap `plan.md` D11 named when it made the PM view and the Scheduling
 * view profiles. A profile now carries the rail, the menus and the dock too.
 *
 * ⚠ The reference to `layoutStore` went with it: that file was the editor's,
 * was about markup columns, and nothing in Sequence imported it — it described a
 * follow-up for a product this is not. ⚠ It was **deleted 2026-08-12**; every
 * field it held was a Markups List or Pages panel concept, and Sequence has
 * neither, so nothing here had to absorb it.
 */
export interface Profile {
  id: string;
  name: string;
  settings: UserSettings;
  /**
   * The shell layout — rail, menus, dock (`model/workspace.ts`).
   *
   * Optional on the way IN so a profile written before this existed still loads;
   * `parseWorkspace` fills in the default rather than throwing.
   */
  workspace?: Workspace;
}

/** Serialized shape persisted to disk (profiles.json). */
export interface ProfilesFile {
  profiles: Profile[];
  activeProfileId: string | null;
}

interface ProfilesStore {
  profiles: Profile[];
  /** The last-applied / last-saved profile (may be stale if settings changed). */
  activeProfileId: string | null;
  /** Snapshot the current settings as a new profile and make it active. */
  saveCurrent: (name: string) => Profile;
  /** Overwrite an existing profile with the current settings. */
  overwrite: (id: string) => void;
  /** Apply a profile's settings to the live template. */
  apply: (id: string) => void;
  /**
   * Apply one of §18.3's two shipped profiles — LAYOUT ONLY.
   *
   * ⚠ Separate from `apply` rather than folded into it, because the two do
   * genuinely different things: `apply` swaps settings *and* layout, this swaps
   * layout and deliberately leaves every preference alone. Reusing one entry
   * point would mean a built-in had to carry a `UserSettings` it has no opinion
   * about, and whatever was put in there would silently become policy about
   * somebody's theme. See `builtinProfiles.ts`.
   */
  applyBuiltin: (id: string) => void;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  exportProfilesJson: () => string;
  importProfilesJson: (json: string) => { imported: number; skipped: number; error?: string };
  /** Replace the whole store from a loaded file (boot hydrate). */
  hydrate: (file: ProfilesFile) => void;
}

const snapshot = (): UserSettings =>
  // Deep-clone through the schema so a profile is decoupled from live edits.
  parseSettings(JSON.parse(JSON.stringify(useSettingsStore.getState().settings)));

/**
 * The live shell layout — the rail and menus from the store, the dock from the
 * dock itself.
 *
 * ⚠ **A dock that is not mounted yet must not be recorded as an empty one.**
 * `captureDock` returns `null` in that case and the profile keeps whatever
 * layout it already had, because a profile that restored zero panels would open
 * to a blank shell with no obvious way back.
 */
const workspaceSnapshot = (previous?: Workspace): Workspace => {
  const live = useWorkspaceStore.getState().workspace;
  const dock = captureDock();
  return parseWorkspace({
    ...live,
    dock: dock && isApplicableDock(dock) ? dock : (previous?.dock ?? live.dock),
  });
};

export const useProfilesStore = create<ProfilesStore>((set, get) => ({
  profiles: [],
  activeProfileId: null,
  saveCurrent: (name) => {
    const profile: Profile = {
      id: crypto.randomUUID(),
      name: name.trim() || "Untitled",
      settings: snapshot(),
      workspace: workspaceSnapshot(),
    };
    set((s) => ({ profiles: [...s.profiles, profile], activeProfileId: profile.id }));
    return profile;
  },
  overwrite: (id) => {
    // ⚠ Snapshotted BEFORE `set`, not inside its updater. `workspaceSnapshot`
    // reads the live dock through the bridge, and a state updater is the wrong
    // place to go and look at the DOM — the React-side version of this exact
    // habit produced a render-phase warning on every rail click (see HANDOFF).
    const previous = get().profiles.find((p) => p.id === id)?.workspace;
    const settings = snapshot();
    const workspace = workspaceSnapshot(previous);
    set((s) => ({
      profiles: s.profiles.map((p) => (p.id === id ? { ...p, settings, workspace } : p)),
      activeProfileId: id,
    }));
  },
  apply: (id) => {
    const profile = get().profiles.find((p) => p.id === id);
    if (!profile) return;
    // Re-parse so an older snapshot fills in any settings added since it was saved.
    useSettingsStore.getState().setSettings(parseSettings(profile.settings));
    // ⚠ Same reasoning for the workspace, and it matters more: a profile saved
    // before D11 has no `workspace` at all, and one written by a newer build may
    // name panels this one has never heard of. `parseWorkspace` falls back to
    // the shipped layout rather than throwing as the profile is applied.
    const workspace = profile.workspace ? parseWorkspace(profile.workspace) : defaultWorkspace();
    useWorkspaceStore.getState().setWorkspace(workspace);
    // ⚠ The dock is pushed LAST and only if it has panels — see `isApplicableDock`.
    // A layout that emptied the dock would leave a blank shell, and the rail it
    // would otherwise be recovered from has just been replaced too.
    if (isApplicableDock(workspace.dock)) applyDock(workspace.dock);
    set({ activeProfileId: id });
  },
  applyBuiltin: (id) => {
    const builtin = builtinProfileById(id);
    if (!builtin) return;
    // Re-parsed on the way out as well as in: the constant is shared, and pushing
    // it into the store by reference would let a later layout edit mutate the
    // shipped profile in place — after which "get back to the shipped set"
    // (§18.3) would restore whatever the user last did to it.
    const workspace = parseWorkspace(builtin.workspace);
    useWorkspaceStore.getState().setWorkspace(workspace);
    if (isApplicableDock(workspace.dock)) applyDock(workspace.dock);
    set({ activeProfileId: id });
  },
  rename: (id, name) =>
    set((s) => ({ profiles: s.profiles.map((p) => (p.id === id ? { ...p, name: name.trim() || p.name } : p)) })),
  remove: (id) =>
    set((s) => ({
      profiles: s.profiles.filter((p) => p.id !== id),
      activeProfileId: s.activeProfileId === id ? null : s.activeProfileId,
    })),
  exportProfilesJson: () =>
    JSON.stringify(
      {
        version: 1,
        profiles: get().profiles,
        activeProfileId: get().activeProfileId,
      },
      null,
      2,
    ),
  importProfilesJson: (json) => {
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(json);
    } catch (e) {
      return {
        imported: 0,
        skipped: 0,
        error: `Invalid profiles JSON: ${e instanceof Error ? e.message : String(e)}`,
      };
    }
    const items = Array.isArray(parsedRaw)
      ? parsedRaw
      : typeof parsedRaw === "object" && parsedRaw !== null && Array.isArray((parsedRaw as { profiles?: unknown }).profiles)
        ? (parsedRaw as { profiles: unknown[] }).profiles
        : [parsedRaw];
    const importedList: Profile[] = [];
    let skipped = 0;
    for (const item of items) {
      if (typeof item !== "object" || item === null) {
        skipped++;
        continue;
      }
      const raw = item as { name?: unknown; settings?: unknown; workspace?: unknown };
      if (typeof raw.name !== "string" || !raw.name.trim() || typeof raw.settings !== "object" || raw.settings === null) {
        skipped++;
        continue;
      }
      const settings = parseSettings(raw.settings);
      const workspace = raw.workspace ? parseWorkspace(raw.workspace) : defaultWorkspace();
      importedList.push({
        id: crypto.randomUUID(),
        name: raw.name.trim(),
        settings,
        workspace,
      });
    }
    if (importedList.length > 0) {
      set((s) => ({ profiles: [...s.profiles, ...importedList] }));
    }
    return { imported: importedList.length, skipped };
  },
  hydrate: (file) => set({ profiles: file.profiles ?? [], activeProfileId: file.activeProfileId ?? null }),
}));
