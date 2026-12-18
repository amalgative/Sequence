import { create } from "zustand";

const STORAGE_KEY = "amalgative-command-palette-v1";
const MAX_RECENT = 8;
const MAX_PINNED = 12;

interface PersistedPalette {
  recent: string[];
  pinned: string[];
}

function loadInitial(): PersistedPalette {
  try {
    const ls = (globalThis as { localStorage?: { getItem: (k: string) => string | null } }).localStorage;
    if (!ls) return { recent: [], pinned: [] };
    const raw = ls.getItem(STORAGE_KEY);
    if (!raw) return { recent: [], pinned: [] };
    const parsed = JSON.parse(raw) as Partial<PersistedPalette>;
    return {
      recent: Array.isArray(parsed.recent)
        ? parsed.recent.filter((x): x is string => typeof x === "string").slice(0, MAX_RECENT)
        : [],
      pinned: Array.isArray(parsed.pinned)
        ? parsed.pinned.filter((x): x is string => typeof x === "string").slice(0, MAX_PINNED)
        : [],
    };
  } catch {
    return { recent: [], pinned: [] };
  }
}

function saveState(state: PersistedPalette): void {
  try {
    const ls = (globalThis as { localStorage?: { setItem: (k: string, v: string) => void } }).localStorage;
    if (!ls) return;
    ls.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or sandbox errors.
  }
}

interface CommandPaletteState extends PersistedPalette {
  recordRecent: (name: string) => void;
  togglePin: (name: string) => void;
  clearRecent: () => void;
}

const init = loadInitial();

export const useCommandPaletteStore = create<CommandPaletteState>((set, get) => ({
  recent: init.recent,
  pinned: init.pinned,

  recordRecent: (name) => {
    const next = [name, ...get().recent.filter((n) => n !== name)].slice(0, MAX_RECENT);
    set({ recent: next });
    saveState({ recent: next, pinned: get().pinned });
  },

  togglePin: (name) => {
    const cur = get().pinned;
    const next = cur.includes(name)
      ? cur.filter((n) => n !== name)
      : [name, ...cur].slice(0, MAX_PINNED);
    set({ pinned: next });
    saveState({ recent: get().recent, pinned: next });
  },

  clearRecent: () => {
    set({ recent: [] });
    saveState({ recent: [], pinned: get().pinned });
  },
}));
