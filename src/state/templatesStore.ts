/**
 * Saved schedule templates, at WORKSPACE level — `spec.md` §18.4 files project templates beside
 * column sets, rate tables and named calendars as workspace objects, reusable across programmes.
 *
 * ⚠ Same shelf as `ruleSetsStore` and `outputStore`: the config dir on desktop, localStorage in the
 * browser, via `configLoad` / `configSave`. The three SHIPPED templates are not stored here — they
 * are built from code (`model/starterTemplates.ts`), so a firm cannot delete them by accident and a
 * new build's improvements to them reach everybody.
 *
 * ⚠⚠ **`save` AWAITS the write and reports a failure, unlike the rule-set store.** A rule set lost
 * to a failed background write is a few rows of formatting; a template is somebody's whole
 * programme structure, and "Saved" over a write that failed would be found out the day they reach
 * for it. Rename and delete stay fire-and-forget like everywhere else.
 */

import { create } from "zustand";
import { configLoad, configSave } from "../ipc/commands";
import { parseTemplates, templateFromSheet, type ScheduleTemplate } from "../model/scheduleTemplate";
import type { Sheet } from "../model/sheet";

/** ⚠ Lowercase slug — the Rust side validates it (`configName.test.ts`). */
const CONFIG_NAME = "schedule-templates";

type Write = (name: string, json: string) => Promise<void>;
type Read = (name: string) => Promise<string | null>;

interface TemplatesState {
  templates: ScheduleTemplate[];
  /**
   * Save `sheet`'s structure under `name`. With `replace`, an existing saved template of the same
   * name is overwritten in place (it keeps its id); without it, a clash is refused.
   */
  save: (
    sheet: Sheet,
    name: string,
    opts?: { description?: string; replace?: boolean; write?: Write },
  ) => Promise<{ template: ScheduleTemplate; replaced: boolean } | { error: string }>;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  hydrate: (read?: Read) => Promise<void>;
}

async function persist(templates: ScheduleTemplate[], write: Write = configSave): Promise<void> {
  await write(CONFIG_NAME, JSON.stringify(templates));
}

export const useTemplatesStore = create<TemplatesState>((set, get) => ({
  templates: [],

  hydrate: async (read = configLoad) => {
    try {
      set({ templates: parseTemplates(await read(CONFIG_NAME)) });
    } catch {
      // No storage: the shipped templates still work, and that is all a first run needs.
    }
  },

  save: async (sheet, name, opts = {}) => {
    const trimmed = name.trim();
    if (!trimmed) return { error: "A template needs a name." };
    const before = get().templates;
    const clash = before.find((t) => t.name.toLowerCase() === trimmed.toLowerCase());
    if (clash && !opts.replace) {
      return { error: `There is already a template called "${clash.name}". Choose another name, or replace it.` };
    }
    const made = templateFromSheet(sheet, trimmed, opts.description ?? "");
    const template = clash ? { ...made, id: clash.id } : made;
    const next = clash ? before.map((t) => (t.id === clash.id ? template : t)) : [...before, template];
    try {
      await persist(next, opts.write);
    } catch (e) {
      return { error: `The template could not be saved: ${e instanceof Error ? e.message : String(e)}` };
    }
    set({ templates: next });
    return { template, replaced: Boolean(clash) };
  },

  rename: (id, name) => {
    // An empty rename keeps the old name — `ruleSetsStore.rename`'s rule.
    set((s) => ({ templates: s.templates.map((t) => (t.id === id ? { ...t, name: name.trim() || t.name } : t)) }));
    void persist(get().templates).catch(() => {});
  },

  remove: (id) => {
    set((s) => ({ templates: s.templates.filter((t) => t.id !== id) }));
    void persist(get().templates).catch(() => {});
  },
}));
