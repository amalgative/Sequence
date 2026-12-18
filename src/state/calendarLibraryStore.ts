/**
 * Shared workspace calendar library (`spec.md` §18.2.1 Scheduling ▸ Calendars, §4.1).
 *
 * Persists reusable working calendars at workspace level (`calendar-library`) via
 * `configLoad`/`configSave`, alongside output templates and the resource pool, so
 * a saved company calendar (six-day shift, winter shutdowns, night pour) can be
 * applied as any programme's project calendar or added as a per-row calendar.
 */

import { create } from "zustand";
import { configLoad, configSave } from "../ipc/commands";
import { newId } from "../model/ids";
import { ProjectCalendarSchema, type ProjectCalendar } from "../model/scheduleSettings";

const CONFIG_NAME = "calendar-library";

/** Parse a saved workspace calendar library JSON blob, skipping invalid entries. */
export function parseCalendarLibrary(json: string | null): ProjectCalendar[] {
  if (!json) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: ProjectCalendar[] = [];
  for (const entry of raw) {
    const parsed = ProjectCalendarSchema.safeParse(entry);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

interface CalendarLibraryState {
  calendars: ProjectCalendar[];
  /** Save or replace a calendar in the workspace library by id. */
  upsert: (calendar: ProjectCalendar) => void;
  /** Duplicate an existing calendar in the workspace library under a new id/name. */
  duplicate: (id: string, name?: string) => ProjectCalendar | null;
  /** Import calendars from a JSON array or `{ calendars: [...] }` bundle. */
  importCalendars: (json: string, opts?: { replace?: boolean }) => { imported: number; skipped: number; error?: string };
  /** Remove a calendar from the workspace library by id. */
  remove: (id: string) => void;
  /** Read the saved workspace library once at startup. */
  hydrate: () => Promise<void>;
}

async function persist(calendars: ProjectCalendar[]): Promise<void> {
  try {
    await configSave(CONFIG_NAME, JSON.stringify(calendars));
  } catch {
    // Non-fatal: workspace library changes stay active in memory for the session.
  }
}

export const useCalendarLibraryStore = create<CalendarLibraryState>((set, get) => ({
  calendars: [],

  hydrate: async () => {
    const loaded = parseCalendarLibrary(await configLoad(CONFIG_NAME));
    set({ calendars: loaded });
  },

  upsert: (calendar) => {
    const validated = ProjectCalendarSchema.parse(calendar);
    set((s) => {
      const idx = s.calendars.findIndex((c) => c.id === validated.id);
      const next =
        idx >= 0
          ? s.calendars.map((c, i) => (i === idx ? validated : c))
          : [...s.calendars, validated];
      return { calendars: next };
    });
    void persist(get().calendars);
  },

  duplicate: (id, name) => {
    const src = get().calendars.find((c) => c.id === id);
    if (!src) return null;
    const copy: ProjectCalendar = ProjectCalendarSchema.parse({
      ...src,
      id: `cal_${newId("row").slice(4)}`,
      name: (name?.trim() || `${src.name} copy`).trim(),
    });
    set((s) => ({ calendars: [...s.calendars, copy] }));
    void persist(get().calendars);
    return copy;
  },

  importCalendars: (json, opts = {}) => {
    let raw: unknown;
    try {
      raw = JSON.parse(json);
    } catch (e) {
      return { imported: 0, skipped: 0, error: `Invalid calendar JSON: ${e instanceof Error ? e.message : String(e)}` };
    }
    const list = Array.isArray(raw)
      ? raw
      : raw && typeof raw === "object" && Array.isArray((raw as { calendars?: unknown }).calendars)
        ? (raw as { calendars: unknown[] }).calendars
        : null;
    if (!list) {
      return { imported: 0, skipped: 0, error: "Expected a JSON array or an object with a `calendars` array." };
    }
    let imported = 0;
    let skipped = 0;
    const next = [...get().calendars];
    for (const entry of list) {
      const parsed = ProjectCalendarSchema.safeParse(entry);
      if (!parsed.success) {
        skipped++;
        continue;
      }
      const cal = parsed.data;
      const byId = next.findIndex((c) => c.id === cal.id);
      const byName = next.findIndex((c) => c.name.toLowerCase() === cal.name.toLowerCase());
      const clashIdx = byId >= 0 ? byId : byName;
      if (clashIdx >= 0) {
        if (opts.replace) {
          next[clashIdx] = { ...cal, id: next[clashIdx]!.id };
          imported++;
        } else {
          skipped++;
        }
      } else {
        next.push(cal);
        imported++;
      }
    }
    if (imported > 0) {
      set({ calendars: next });
      void persist(next);
    }
    return { imported, skipped };
  },

  remove: (id) => {
    set((s) => ({ calendars: s.calendars.filter((c) => c.id !== id) }));
    void persist(get().calendars);
  },
}));
