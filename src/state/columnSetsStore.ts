/**
 * Workspace-level reusable Column Sets (§2.4 / §18.4), stored alongside saved
 * templates and rule sets via `configLoad` / `configSave`.
 */

import { create } from "zustand";
import { configLoad, configSave } from "../ipc/commands";
import {
  ColumnSetEntrySchema,
  columnSetFromSheet,
  parseColumnSets,
  type ColumnSet,
  type ColumnSetEntry,
} from "../model/columnSet";
import { newId } from "../model/ids";
import { isCreatable } from "../model/column";
import type { Sheet } from "../model/sheet";

const CONFIG_NAME = "column-sets";

type Write = (name: string, json: string) => Promise<void>;
type Read = (name: string) => Promise<string | null>;

interface ColumnSetsState {
  sets: ColumnSet[];
  hydrate: (read?: Read) => Promise<void>;
  saveFromSheet: (
    sheet: Sheet,
    name: string,
    opts?: { description?: string; replace?: boolean; at?: number; write?: Write },
  ) => Promise<{ columnSet: ColumnSet; replaced: boolean } | { error: string }>;
  saveEntries: (
    name: string,
    entries: readonly ColumnSetEntry[],
    opts?: { description?: string; replace?: boolean; at?: number; write?: Write },
  ) => Promise<{ columnSet: ColumnSet; replaced: boolean } | { error: string }>;
  rename: (id: string, name: string) => void;
  duplicate: (id: string, name?: string, opts?: { write?: Write }) => Promise<ColumnSet | null>;
  importSetsJson: (
    json: string,
    opts?: { replace?: boolean; write?: Write },
  ) => Promise<{ imported: number; skipped: number; error?: string }>;
  remove: (id: string) => void;
}

async function persist(sets: ColumnSet[], write: Write = configSave): Promise<void> {
  await write(CONFIG_NAME, JSON.stringify(sets));
}

export const useColumnSetsStore = create<ColumnSetsState>((set, get) => ({
  sets: [],

  hydrate: async (read = configLoad) => {
    try {
      set({ sets: parseColumnSets(await read(CONFIG_NAME)) });
    } catch {
      // Missing config on first run is expected.
    }
  },

  saveFromSheet: async (sheet, name, opts = {}) => {
    const trimmed = name.trim();
    if (!trimmed) return { error: "A column set needs a name." };
    const built = columnSetFromSheet(sheet, trimmed, opts.description ?? "", opts.at ?? 0);
    if ("error" in built) return built;
    return get().saveEntries(trimmed, built.columns, opts);
  },

  saveEntries: async (name, entries, opts = {}) => {
    const trimmed = name.trim();
    if (!trimmed) return { error: "A column set needs a name." };
    if (entries.length === 0) return { error: "A column set needs at least one column." };
    const validated: ColumnSetEntry[] = [];
    for (const raw of entries) {
      const parsed = ColumnSetEntrySchema.safeParse(raw);
      if (!parsed.success) {
        return { error: `Invalid column definition: ${parsed.error.issues[0]?.message ?? "invalid column"}` };
      }
      if (!isCreatable(parsed.data.type)) {
        return { error: `Column type "${parsed.data.type}" cannot be stored in a reusable column set.` };
      }
      validated.push(parsed.data);
    }

    const before = get().sets;
    const clash = before.find((s) => s.name.toLowerCase() === trimmed.toLowerCase());
    if (clash && !opts.replace) {
      return {
        error: `There is already a column set called "${clash.name}". Choose another name, or replace it.`,
      };
    }
    const created: ColumnSet = {
      id: clash?.id ?? newId("columnSet"),
      name: trimmed,
      description: (opts.description ?? clash?.description ?? "").trim(),
      columns: validated,
      updatedAt: opts.at ?? Date.now(),
    };
    const next = clash ? before.map((s) => (s.id === clash.id ? created : s)) : [...before, created];
    try {
      await persist(next, opts.write);
    } catch (e) {
      return { error: `The column set could not be saved: ${e instanceof Error ? e.message : String(e)}` };
    }
    set({ sets: next });
    return { columnSet: created, replaced: Boolean(clash) };
  },

  rename: (id, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    set((s) => ({
      sets: s.sets.map((item) => (item.id === id ? { ...item, name: trimmed } : item)),
    }));
    void persist(get().sets).catch(() => {});
  },

  duplicate: async (id, name, opts) => {
    const src = get().sets.find((s) => s.id === id);
    if (!src) return null;
    const baseName = (name?.trim() || `${src.name} copy`).trim();
    let candidate = baseName;
    let n = 2;
    const lowerSet = new Set(get().sets.map((s) => s.name.toLowerCase()));
    while (lowerSet.has(candidate.toLowerCase())) {
      candidate = `${baseName} ${n++}`;
    }
    const res = await get().saveEntries(candidate, src.columns, {
      description: src.description,
      write: opts?.write,
    });
    return "error" in res ? null : res.columnSet;
  },

  importSetsJson: async (json, opts = {}) => {
    let raw: unknown;
    try {
      raw = JSON.parse(json);
    } catch (e) {
      return { imported: 0, skipped: 0, error: `Invalid column sets JSON: ${e instanceof Error ? e.message : String(e)}` };
    }
    const list = Array.isArray(raw)
      ? raw
      : raw && typeof raw === "object" && Array.isArray((raw as { sets?: unknown }).sets)
        ? (raw as { sets: unknown[] }).sets
        : null;
    if (!list) {
      return { imported: 0, skipped: 0, error: "Expected a JSON array or an object with a `sets` array." };
    }
    const parsed = parseColumnSets(JSON.stringify(list));
    let imported = 0;
    let skipped = list.length - parsed.length;
    for (const cs of parsed) {
      const res = await get().saveEntries(cs.name, cs.columns, {
        description: cs.description,
        replace: opts.replace,
        write: opts.write,
      });
      if ("error" in res) skipped++;
      else imported++;
    }
    return { imported, skipped };
  },

  remove: (id) => {
    set((s) => ({ sets: s.sets.filter((item) => item.id !== id) }));
    void persist(get().sets).catch(() => {});
  },
}));
