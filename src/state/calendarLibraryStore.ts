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

  remove: (id) => {
    set((s) => ({ calendars: s.calendars.filter((c) => c.id !== id) }));
    void persist(get().calendars);
  },
}));
