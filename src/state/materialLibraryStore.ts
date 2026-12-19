/**
 * Workspace-level Material & Finish Library store (`configLoad` / `configSave`).
 */

import { create } from "zustand";
import {
  MaterialLibraryEntrySchema,
  parseMaterialLibrary,
  type MaterialLibraryEntry,
} from "../model/materialLibrary";
import { newId } from "../model/ids";
import { configLoad, configSave } from "../ipc/commands";

const CONFIG_NAME = "material-library";

async function persist(entries: MaterialLibraryEntry[]): Promise<void> {
  try {
    await configSave(CONFIG_NAME, JSON.stringify(entries));
  } catch {
    // Keep live in session.
  }
}

interface MaterialLibraryState {
  entries: MaterialLibraryEntry[];
  hydrate: () => Promise<void>;
  add: (input: Omit<MaterialLibraryEntry, "id"> & { id?: MaterialLibraryEntry["id"] }) => MaterialLibraryEntry;
  update: (entry: MaterialLibraryEntry) => boolean;
  remove: (id: string) => void;
  importEntries: (incoming: readonly MaterialLibraryEntry[]) => number;
}

export const useMaterialLibraryStore = create<MaterialLibraryState>((set, get) => ({
  entries: [],

  hydrate: async () => {
    set({ entries: parseMaterialLibrary(await configLoad(CONFIG_NAME)) });
  },

  add: (input) => {
    const created = MaterialLibraryEntrySchema.parse({
      ...input,
      id: input.id ?? newId("materialEntry"),
      name: input.name.trim() || "Material",
    });
    set((s) => ({ entries: [...s.entries, created] }));
    void persist(get().entries);
    return created;
  },

  update: (entry) => {
    const parsed = MaterialLibraryEntrySchema.safeParse(entry);
    if (!parsed.success) return false;
    set((s) => ({ entries: s.entries.map((e) => (e.id === parsed.data.id ? parsed.data : e)) }));
    void persist(get().entries);
    return true;
  },

  remove: (id) => {
    set((s) => ({ entries: s.entries.filter((e) => e.id !== id) }));
    void persist(get().entries);
  },

  importEntries: (incoming) => {
    const existingIds = new Set(get().entries.map((e) => e.id));
    const additions: MaterialLibraryEntry[] = [];
    for (const item of incoming) {
      const id = existingIds.has(item.id) ? newId("materialEntry") : item.id;
      existingIds.add(id);
      additions.push({ ...item, id });
    }
    if (additions.length === 0) return 0;
    set((s) => ({ entries: [...s.entries, ...additions] }));
    void persist(get().entries);
    return additions.length;
  },
}));
