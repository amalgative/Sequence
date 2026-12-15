/**
 * Saved task templates, per user — on the same shelf as schedule templates (`templatesStore`): the
 * app's settings folder on desktop, the browser's storage on the web, via `configLoad` /
 * `configSave`. ⚠ Never in a schedule file: a task template is for dropping into ANY schedule, and a
 * copy inside one programme would be found only by opening that programme.
 *
 * ⚠ `add` AWAITS the write and reports a failure, for `templatesStore.save`'s reason: "Saved" over a
 * write that failed would be found out the day somebody reaches for it. Rename and delete are
 * fire-and-forget like everywhere else.
 */

import { create } from "zustand";
import { configLoad, configSave } from "../ipc/commands";
import { parseTaskTemplates, type TaskTemplate } from "../model/taskTemplate";

/** ⚠ Lowercase slug — the Rust side validates it (`configName.test.ts`). */
const CONFIG_NAME = "task-templates";

type Write = (name: string, json: string) => Promise<void>;
type Read = (name: string) => Promise<string | null>;

interface TaskTemplatesState {
  templates: TaskTemplate[];
  /**
   * Keep `template`. With `replace`, a saved template of the same name is overwritten in place (it
   * keeps its id); without it, a clash is refused.
   */
  add: (
    template: TaskTemplate,
    opts?: { replace?: boolean; write?: Write },
  ) => Promise<{ template: TaskTemplate; replaced: boolean } | { error: string }>;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  hydrate: (read?: Read) => Promise<void>;
}

async function persist(templates: TaskTemplate[], write: Write = configSave): Promise<void> {
  await write(CONFIG_NAME, JSON.stringify(templates));
}

export const useTaskTemplatesStore = create<TaskTemplatesState>((set, get) => ({
  templates: [],

  hydrate: async (read = configLoad) => {
    try {
      set({ templates: parseTaskTemplates(await read(CONFIG_NAME)) });
    } catch {
      // No storage: there is simply nothing saved yet.
    }
  },

  add: async (made, opts = {}) => {
    const name = made.name.trim();
    if (!name) return { error: "A task template needs a name." };
    const before = get().templates;
    const clash = before.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (clash && !opts.replace) {
      return { error: `There is already a task template called "${clash.name}". Choose another name, or replace it.` };
    }
    const template = clash ? { ...made, name, id: clash.id } : { ...made, name };
    const next = clash ? before.map((t) => (t.id === clash.id ? template : t)) : [...before, template];
    try {
      await persist(next, opts.write);
    } catch (e) {
      return { error: `The task template could not be saved: ${e instanceof Error ? e.message : String(e)}` };
    }
    set({ templates: next });
    return { template, replaced: Boolean(clash) };
  },

  rename: (id, name) => {
    // An empty rename keeps the old name — `templatesStore.rename`'s rule.
    set((s) => ({ templates: s.templates.map((t) => (t.id === id ? { ...t, name: name.trim() || t.name } : t)) }));
    void persist(get().templates).catch(() => {});
  },

  remove: (id) => {
    set((s) => ({ templates: s.templates.filter((t) => t.id !== id) }));
    void persist(get().templates).catch(() => {});
  },
}));
