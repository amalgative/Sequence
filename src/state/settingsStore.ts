import { create } from "zustand";
import { DEFAULT_SETTINGS, parseSettings, type UserSettings } from "../engine/settings/schema";
import { settingsLoad, settingsSave } from "../ipc/commands";
import { SETTINGS_TREE, provenanceOf, readSetting, writeSetting } from "../model/settingsTree";
import { effectiveValue } from "../model/settingScope";
import type { ScopedValue } from "../model/settingScope";
import { applyDocumentLocale } from "../i18n";

/**
 * Holds the portable user settings template, hydrated from the OS config dir on
 * boot and autosaved back. Import/export moves the same JSON between machines.
 *
 * ⚠⚠ **THIS HEADER DESCRIBED SOMETHING THAT WAS NOT HAPPENING.** It said
 * *"Phase 1 hydrates this from the OS config dir on boot and autosaves changes
 * back (see ui/App.tsx)"* and named the file that did not do it: `settingsLoad`
 * and `settingsSave` had **zero callers anywhere in the repository**, tests
 * included, while the Rust `settings_load`/`settings_save` commands sat
 * registered in `src-tauri/src/lib.rs` and a localStorage fallback waited for
 * the browser. **Every setting reset on relaunch** — theme, interface scale,
 * recent-file count, all of it.
 *
 * ⚠⚠ **The shape of the miss is worth keeping**: nine other stores persist
 * through `configLoad`/`configSave`, and `ui/App.tsx` hydrates the KEYBINDINGS
 * and the WORKSPACE's standards on the two lines beside this one. So a firm's
 * standard survived a relaunch and a person's own preference did not, and the
 * one store with its own dedicated IPC pair was the only one not using it.
 *
 * ⚠⚠ **`user` IS WHAT PERSISTS, NEVER `settings`.** The effective object has
 * §18.1's workspace policy folded into it; writing that to disk would bake a
 * firm's standard into the person's own file, and a firm dropping the policy
 * later would leave everybody silently on it. `SettingsPanel` carries the same
 * warning about the same trap one layer up.
 *
 * ## ⚠⚠ `settings` is the EFFECTIVE value; `user` is the person's own
 *
 * §18.1's workspace rung landed 2026-08-11, and the whole product reads
 * `settings` — thirty-five call sites across eight files. Rather than edit every
 * one to consult a resolver, **the resolution happens here**, so a consumer that
 * says `settings.theme.preset` gets what actually applies and could not have got
 * it wrong.
 *
 * ⚠ The alternative was a `useEffectiveSettings()` hook and thirty-five edits,
 * each of which is a chance to miss one — and a missed one is a setting that
 * silently ignores its firm's policy. Resolving at the source makes the wrong
 * thing unwriteable rather than merely discouraged.
 *
 * ⚠ **The panel edits `user`, never `settings`.** A person changing a value is
 * changing THEIR value; what they then see may differ, and §18.1 requires that
 * difference be visible rather than surprising.
 *
 * ⚠ Recomputed on every write rather than derived per read: the settings object
 * is read constantly (every theme token, every render) and re-resolving the whole
 * tree on each access would be the expensive half of a hot path.
 */
interface SettingsStore {
  /** ⚠ EFFECTIVE — user values resolved against workspace policy/default and project overrides (§18.1). */
  settings: UserSettings;
  /** ⚠ The person's OWN values. What the settings panel edits and what persists. */
  user: UserSettings;
  /** What the workspace has authored, by setting path. */
  workspace: Record<string, ScopedValue>;
  /** What the active project has authored, by setting path (§18.1). */
  project: Record<string, ScopedValue>;
  setSettings: (s: UserSettings) => void;
  update: (fn: (s: UserSettings) => UserSettings) => void;
  /** Called by `workspaceSettingsStore` whenever the workspace's values change. */
  applyWorkspace: (workspace: Record<string, ScopedValue>) => void;
  /** Called by `sheetStore` when opening/updating project-level overrides. */
  applyProject: (project: Record<string, ScopedValue>) => void;
  /**
   * Read the person's own settings back off disk. ⚠ Does NOT write — hydrating
   * is not a change, and saving here would create the file on every launch of a
   * product nobody had configured.
   *
   * ⚠ The reader is injectable for the reason `keybindingsStore.hydrate`'s is:
   * a test must be able to hand it a blob without a config directory.
   */
  hydrate: (read?: () => Promise<string | null>) => Promise<void>;
  /**
   * Whether `hydrate` has finished — **has the person's own file been LOOKED
   * for**, not whether one was found.
   *
   * ⚠⚠ **THIS EXISTS BECAUSE A SETTING PERSISTED AND DID NOTHING AT LAUNCH,
   * FOUND BY DRIVING ON 2026-09-01.** §18.2.1's Interface ▸ Layout chooses where
   * the Detail pane docks; `App.onReady` builds the dock the moment dockview
   * mounts, and `hydrate()` is an async IPC read that lands **after** it. So the
   * pane was always placed against `DEFAULT_SETTINGS`: the control worked, the
   * value reached `settings.json`, and the launch it governs had already
   * happened. **The suite was green throughout** — every test reads the store
   * directly, and none of them has a startup order.
   *
   * ⚠ **Anything whose decision is made ONCE at startup must wait on this.** A
   * consumer that merely re-reads on change is fine without it; one that builds
   * something and moves on is not.
   */
  hydrated: boolean;
}

/**
 * Overlay §18.1's workspace values onto the user's.
 *
 * ⚠ Walks `SETTINGS_TREE` rather than the workspace map, so a stored path that no
 * longer exists in the tree is IGNORED rather than written into the settings
 * object — a value from a later build must not appear as a field nothing reads.
 *
 * ⚠ `provenanceOf` answers "did the person actually change this", which is what
 * separates §18.1's *policy* from its *default*. It cannot be read off the value.
 */
export function resolveSettings(
  user: UserSettings,
  workspace: Record<string, ScopedValue>,
  project: Record<string, ScopedValue> = {},
): UserSettings {
  let out = user;
  for (const group of SETTINGS_TREE) {
    for (const section of group.sections) {
      for (const def of section.settings) {
        const ws = workspace[def.path];
        const proj = project[def.path];
        if (ws === undefined && proj === undefined) continue;
        if (proj !== undefined) {
          if (ws?.locked === true) out = writeSetting(out, def.path, ws.value);
          else out = writeSetting(out, def.path, proj.value);
          continue;
        }
        const { value, from } = effectiveValue(
          readSetting(user, def.path),
          provenanceOf(user, DEFAULT_SETTINGS, def.path) === "set",
          ws,
        );
        // ⚠ Only write when the workspace actually won. Writing in every case
        // would rebuild the object for no change and lose nothing but time.
        if (from === "policy" || from === "workspace") out = writeSetting(out, def.path, value);
      }
    }
  }
  return out;
}

/**
 * Write the person's own settings to the config dir.
 *
 * ⚠ Fire-and-forget, per `outputStore.persist` and `keybindingsStore`: a failed
 * write must not roll back what the person can already see on screen.
 */
async function persist(user: UserSettings): Promise<void> {
  try {
    await settingsSave(JSON.stringify(user, null, 2));
  } catch {
    // No storage — a test, or a browser with localStorage disabled. The values
    // are live either way; losing them at the next launch is the smaller harm.
  }
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  user: DEFAULT_SETTINGS,
  workspace: {},
  project: {},
  hydrated: false,

  setSettings: (user) => {
    set({ user, settings: resolveSettings(user, get().workspace, get().project) });
    void persist(user);
  },

  update: (fn) =>
    set((s) => {
      const user = fn(s.user);
      void persist(user);
      return { user, settings: resolveSettings(user, s.workspace, s.project) };
    }),

  // ⚠ No `persist` here, and that is the whole point of the split: the WORKSPACE
  // changing is not the person changing anything, and writing their file in
  // response would eventually record a standard as if they had chosen it.
  applyWorkspace: (workspace) =>
    set((s) => ({ workspace, settings: resolveSettings(s.user, workspace, s.project) })),

  applyProject: (project) =>
    set((s) => ({ project, settings: resolveSettings(s.user, s.workspace, project) })),

  // ⚠ `() => settingsLoad()` rather than the bare reference, matching
  // `keybindingsStore.hydrate` and `workspaceSettingsStore.hydrate` — and
  // because the guard in `settingsPersist.test.ts` asserts these commands are
  // CALLED. It caught this line in its first form.
  hydrate: async (read = () => settingsLoad()) => {
    let user = DEFAULT_SETTINGS;
    try {
      const raw = await read();
      // ⚠ `parseSettings` degrades per FIELD rather than per file, so one bad
      // colour written by a later build costs that colour and not the launch.
      if (raw) user = parseSettings(JSON.parse(raw));
    } catch {
      // Unreadable or not valid JSON. The shipped defaults are already live.
      // ⚠ `hydrated` is still set: we have LOOKED, which is what a consumer
      // waiting on this needs to know. Leaving it false over an unreadable file
      // would hang the thing waiting rather than let it proceed on defaults.
      set({ hydrated: true });
      return;
    }
    set((s) => ({ user, settings: resolveSettings(user, s.workspace, s.project), hydrated: true }));
  },
}));

let syncedLanguage = useSettingsStore.getState().settings.general.language;
applyDocumentLocale(syncedLanguage);
useSettingsStore.subscribe((s) => {
  const next = s.settings.general.language;
  if (next !== syncedLanguage) {
    syncedLanguage = next;
    applyDocumentLocale(next);
  }
});
