/**
 * Workspace-scope settings — §18.1's second rung, and the first one that exists.
 *
 * §18.1 names five scopes and the product has only ever had `user`, which is why
 * five §18.2.1 sections sit in `PLANNED_SECTIONS` waiting on "§18.1's scope
 * ladder has only `user` today". This is the store that starts closing that.
 *
 * ⚠ **Workspace only, deliberately.** `project` and `sheet` and `view` are on
 * `model/settingScope.ts`'s ladder and have no storage here: a sheet-scope value
 * belongs in the `.ammg` and that is a schema bump, and a project is not an
 * object this product has yet. Modelling all four and storing one is honest;
 * storing a sheet value into workspace storage to look complete would not be.
 *
 * ⚠ Same storage as `outputStore`, `ruleSetsStore` and `keybindingsStore` — the
 * config dir on desktop, localStorage in the browser. §18.4 already files
 * workspace standards beside output templates and rate tables, so this is the
 * shelf they were always going on.
 *
 * ⚠⚠ **A workspace value is keyed by the setting's PATH**, the same dotted string
 * `settingsTree` uses. Not by a copy of `UserSettings`'s shape: a partial mirror
 * of that schema would have to be kept in step with it, and the one thing the
 * tree already guarantees is that every path in it reads something.
 */

import { create } from "zustand";
import { z } from "zod";
import { configLoad, configSave } from "../ipc/commands";
import type { ScopedValue } from "../model/settingScope";
import { useSettingsStore } from "./settingsStore";

/** ⚠ Lowercase slug — the Rust side validates it. */
const CONFIG_NAME = "workspace-settings";

export const WorkspaceValueSchema = z
  .object({
    value: z.unknown(),
    /**
     * §18.1's policy flag. ⚠ Declared per VALUE, not per setting — the same firm
     * may lock its branding and leave its date format open, and both are the
     * same `SettingDef`.
     */
    locked: z.boolean().optional(),
  })
  .strict();

export const WorkspaceSettingsSchema = z.record(z.string(), WorkspaceValueSchema);
export type WorkspaceSettings = Record<string, ScopedValue>;

/**
 * ⚠ One bad ENTRY costs that entry, never the file — `outputStore`'s rule. A
 * value written by a later build must not cost a firm every standard it has set.
 */
export function parseWorkspaceSettings(raw: string | null): WorkspaceSettings {
  if (!raw) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: WorkspaceSettings = {};
  for (const [path, entry] of Object.entries(value as Record<string, unknown>)) {
    const parsed = WorkspaceValueSchema.safeParse(entry);
    if (parsed.success) out[path] = parsed.data as ScopedValue;
  }
  return out;
}

interface WorkspaceSettingsState {
  values: WorkspaceSettings;
  hydrate: (read?: () => Promise<string | null>) => Promise<void>;
  /** Set a workspace standard. `locked` makes it §18.1's *policy* rather than a *default*. */
  set: (path: string, value: unknown, locked?: boolean) => Promise<void>;
  /** Remove the workspace's opinion entirely — not the same as setting it to null. */
  clear: (path: string) => Promise<void>;
}

async function persist(values: WorkspaceSettings): Promise<void> {
  try {
    await configSave(CONFIG_NAME, JSON.stringify(values, null, 2));
  } catch {
    // Fire-and-forget, per `outputStore.persist` — a failed write must not roll
    // back what the person can already see.
  }
}

export const useWorkspaceSettingsStore = create<WorkspaceSettingsState>((set, get) => ({
  values: {},

  hydrate: async (read = () => configLoad(CONFIG_NAME)) => {
    try {
      const values = parseWorkspaceSettings(await read());
      set({ values });
      // ⚠ Pushed rather than pulled. `settingsStore` resolves at WRITE time so a
      // read stays cheap, which means somebody has to tell it when the workspace
      // changes — and forgetting to would leave the app on stale values with
      // nothing to show for it.
      useSettingsStore.getState().applyWorkspace(values);
    } catch {
      // No storage. The user layer still applies, so the app is fully usable —
      // which is why this cannot be allowed to fail startup.
    }
  },

  set: async (path, value, locked) => {
    const next = { ...get().values, [path]: { value, ...(locked ? { locked } : {}) } };
    set({ values: next });
    useSettingsStore.getState().applyWorkspace(next);
    await persist(next);
  },

  clear: async (path) => {
    // ⚠ The KEY is removed, not set to undefined. `resolveScope` reads a missing
    // key as "no opinion" and a present one as an opinion, so leaving the key
    // behind would keep the workspace overriding with `undefined`.
    const next = { ...get().values };
    delete next[path];
    set({ values: next });
    useSettingsStore.getState().applyWorkspace(next);
    await persist(next);
  },
}));

const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqWorkspaceSettings?: unknown }).__sqWorkspaceSettings =
    useWorkspaceSettingsStore;
}
