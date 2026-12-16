import { create } from "zustand";

/**
 * The Calendar view's PERSON filter (§6.4, 0.6.6) — show only the tasks one person is on, or only
 * the tasks nobody is on.
 *
 * ⚠ A filter, not a colouring: "whose is this?" answered by colour alone is answered for nobody
 * who cannot tell the colours apart, and a dozen people is more hues than read apart anyway. The
 * header says whose tasks are showing, in words, and each span's name says who is on it.
 *
 * ⚠ Here rather than in the view's own state so the `calendar.showPerson` action and the header's
 * picker are one setting. Saved with a view, as the file's `calendar.person` — `boardViewStore.ts`
 * says how; `NOBODY_ASSIGNED` becomes `{ show: "nobody" }` there, never this string.
 */

/** The filter value meaning "the tasks nobody is assigned to". */
export const NOBODY_ASSIGNED = "@nobody";

interface CalendarViewState {
  /** A resource id, `NOBODY_ASSIGNED`, or null for everyone. */
  person: string | null;
  showImages: boolean;
  setPerson: (person: string | null) => void;
  setShowImages: (show: boolean) => void;
}

export const useCalendarViewStore = create<CalendarViewState>((set) => ({
  person: null,
  showImages: true,
  setPerson: (person) => set({ person }),
  setShowImages: (showImages) => set({ showImages }),
}));

// ⚠ A probe handle, dev builds only, like `__sqResourceLoad`.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqCalendarView?: unknown }).__sqCalendarView = useCalendarViewStore;
}
