import { create } from "zustand";
import { NamedStyleSchema, cloneFormat, mergeNamedStyles, type NamedStyle } from "../model/namedStyle";
import type { RowFormat } from "../model/formatting";
import { newId } from "../model/ids";

const STORAGE_KEY = "amsq:named-styles";

function loadCustomStyles(): NamedStyle[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: NamedStyle[] = [];
    for (const item of parsed) {
      const res = NamedStyleSchema.safeParse(item);
      if (res.success) out.push(res.data);
    }
    return out;
  } catch {
    return [];
  }
}

function saveCustomStyles(styles: readonly NamedStyle[]): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(styles));
  } catch {
    // Ignore storage errors (e.g. private browsing / test environment).
  }
}

interface NamedStylesState {
  custom: NamedStyle[];
  saveStyle: (input: {
    id?: string;
    name: string;
    description?: string;
    category?: string;
    format: RowFormat;
  }) => NamedStyle;
  renameStyle: (id: string, name: string) => void;
  deleteStyle: (id: string) => boolean;
}

export const useNamedStylesStore = create<NamedStylesState>((set, get) => ({
  custom: loadCustomStyles(),

  saveStyle: ({ id, name, description = "", category = "Custom", format }) => {
    const cleanName = name.trim() || "Untitled style";
    const entry: NamedStyle = {
      id: id?.trim() || newId("rule"),
      name: cleanName,
      description: description.trim(),
      category: category.trim() || "Custom",
      format: cloneFormat(format),
    };
    const next = get().custom.some((s) => s.id === entry.id)
      ? get().custom.map((s) => (s.id === entry.id ? entry : s))
      : [...get().custom, entry];
    saveCustomStyles(next);
    set({ custom: next });
    return entry;
  },

  renameStyle: (id, name) => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const next = get().custom.map((s) => (s.id === id ? { ...s, name: cleanName } : s));
    saveCustomStyles(next);
    set({ custom: next });
  },

  deleteStyle: (id) => {
    const before = get().custom.length;
    const next = get().custom.filter((s) => s.id !== id);
    if (next.length === before) return false;
    saveCustomStyles(next);
    set({ custom: next });
    return true;
  },
}));

export function allNamedStyles(custom: readonly NamedStyle[] = useNamedStylesStore.getState().custom): NamedStyle[] {
  return mergeNamedStyles(custom);
}
