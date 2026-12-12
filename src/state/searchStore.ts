import { create } from "zustand";
import { configLoad, configSave } from "../ipc/commands";
import { SEARCH_KINDS, type SearchKind } from "../model/savedSearch";

/**
 * §19's search box, and the person's RECENT searches.
 *
 * ⚠⚠ **Recent searches are the PERSON's, kept with their own config — not a settings row, and not
 * in the file.** Saved searches travel with the schedule (`sheet.savedSearches`); what somebody
 * typed last is nobody else's business and should not ride along in a file they send. And
 * `UserSettings` holds PREFERENCES, each with a row in the settings tree — a list of past queries
 * is not a preference, and `settingsTree.test.ts` rightly refuses a settings field with no row.
 * So this is the `config_save` blob `search-recent`: the config folder on the desktop, beside
 * settings.json; localStorage in a browser.
 */

export interface RecentSearch {
  query: string;
  kinds: SearchKind[];
  at: number;
}

/** How many recent searches are kept. */
export const RECENT_SEARCH_LIMIT = 10;

interface SearchUi {
  /** Is the search box on screen? */
  open: boolean;
  /** What it opens with — set by `search.open` and by running a saved or recent search. */
  query: string;
  kinds: SearchKind[];
  /** Bumped on every open, so an already-open box re-reads `query` and `kinds`. */
  openCount: number;
  recent: RecentSearch[];
  /**
   * A settings search the Settings panel should open with — a search result that jumps to a
   * setting sets it, and the panel takes it once.
   */
  settingsQuery: string | null;
  show: (query?: string, kinds?: SearchKind[]) => void;
  hide: () => void;
  remember: (query: string, kinds: SearchKind[], at: number) => void;
  clearRecent: () => void;
  hydrate: (read?: () => Promise<string | null>) => Promise<void>;
  takeSettingsQuery: () => string | null;
}

const isKind = (k: unknown): k is SearchKind => (SEARCH_KINDS as readonly unknown[]).includes(k);

/** One entry off disk, if it is one. ⚠ A bad entry is dropped, never the whole list. */
export function isRecentSearch(v: unknown): v is RecentSearch {
  const r = v as RecentSearch | null;
  return typeof r?.query === "string" && typeof r?.at === "number" && Array.isArray(r?.kinds) && r.kinds.every(isKind);
}

/** Put a search at the front, once, and cap the list. Pure, so the rule is testable. */
export function withRecent(list: readonly RecentSearch[], entry: RecentSearch, limit = RECENT_SEARCH_LIMIT): RecentSearch[] {
  const q = entry.query.trim();
  if (!q) return [...list];
  const same = (r: RecentSearch) => r.query.trim().toLowerCase() === q.toLowerCase() && r.kinds.join() === entry.kinds.join();
  return [{ ...entry, query: q }, ...list.filter((r) => !same(r))].slice(0, limit);
}

function persist(recent: RecentSearch[]): void {
  // ⚠ Fire-and-forget, like the recent-files list: losing it costs one short list next launch.
  void configSave("search-recent", JSON.stringify(recent)).catch(() => {});
}

export const useSearchStore = create<SearchUi>((set, get) => ({
  open: false,
  query: "",
  kinds: [],
  openCount: 0,
  recent: [],
  settingsQuery: null,
  show: (query, kinds) =>
    set((s) => ({ open: true, query: query ?? s.query, kinds: kinds ?? s.kinds, openCount: s.openCount + 1 })),
  hide: () => set({ open: false }),
  remember: (query, kinds, at) => {
    const recent = withRecent(get().recent, { query, kinds: [...kinds], at });
    if (recent.length === get().recent.length && recent.every((r, i) => r === get().recent[i])) return;
    set({ recent });
    persist(recent);
  },
  clearRecent: () => {
    set({ recent: [] });
    persist([]);
  },
  hydrate: async (read = () => configLoad("search-recent")) => {
    try {
      const raw = await read();
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) set({ recent: parsed.filter(isRecentSearch).slice(0, RECENT_SEARCH_LIMIT) });
    } catch {
      // A corrupt list is not worth a broken launch.
    }
  },
  takeSettingsQuery: () => {
    const q = get().settingsQuery;
    if (q !== null) set({ settingsQuery: null });
    return q;
  },
}));
