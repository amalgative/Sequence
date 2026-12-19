import { create } from "zustand";
import { tallyCompareVotes, type PresentationPresenceState } from "../sync/presentationSync";

export { tallyCompareVotes };

export type PresentationSlideId = "moodboard" | "schedule" | "board" | "milestoneMap" | "dashboard";

export interface PresentationSlide {
  readonly id: PresentationSlideId;
  readonly label: string;
  readonly enabled?: boolean;
  readonly note?: string;
}

export const DEFAULT_PRESENTATION_SLIDES: readonly PresentationSlide[] = [
  { id: "moodboard", label: "Design Board", enabled: true, note: "" },
  { id: "schedule", label: "Design Schedule", enabled: true, note: "" },
  { id: "board", label: "Workstreams", enabled: true, note: "" },
  { id: "milestoneMap", label: "Milestone Map", enabled: true, note: "" },
  { id: "dashboard", label: "Executive Dashboard", enabled: true, note: "" },
];

const STORAGE_KEY = "sequence.presentationDeck.v1";

function normalizeSlidesList(raw: unknown): PresentationSlide[] {
  const validIds = new Set<PresentationSlideId>(DEFAULT_PRESENTATION_SLIDES.map((s) => s.id));
  const seen = new Set<PresentationSlideId>();
  const out: PresentationSlide[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const id = (item as { id?: unknown }).id as PresentationSlideId;
      if (!validIds.has(id) || seen.has(id)) continue;
      seen.add(id);
      const def = DEFAULT_PRESENTATION_SLIDES.find((d) => d.id === id)!;
      out.push({
        id,
        label:
          typeof (item as { label?: unknown }).label === "string" && (item as { label: string }).label.trim()
            ? (item as { label: string }).label
            : def.label,
        enabled: (item as { enabled?: unknown }).enabled !== false,
        note: typeof (item as { note?: unknown }).note === "string" ? (item as { note: string }).note : "",
      });
    }
  }
  for (const def of DEFAULT_PRESENTATION_SLIDES) {
    if (!seen.has(def.id)) out.push({ ...def });
  }
  if (!out.some((s) => s.enabled !== false)) {
    out[0] = { ...out[0]!, enabled: true };
  }
  return out;
}

function loadPersistedSlides(): PresentationSlide[] {
  try {
    if (typeof localStorage === "undefined") return DEFAULT_PRESENTATION_SLIDES.map((s) => ({ ...s }));
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PRESENTATION_SLIDES.map((s) => ({ ...s }));
    return normalizeSlidesList(JSON.parse(raw) as unknown);
  } catch {
    return DEFAULT_PRESENTATION_SLIDES.map((s) => ({ ...s }));
  }
}

function persistSlides(slides: readonly PresentationSlide[]): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(slides));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function enabledSlidesOf(slides: readonly PresentationSlide[]): PresentationSlide[] {
  const list = slides.filter((s) => s.enabled !== false);
  return list.length > 0 ? list : slides.slice(0, 1);
}

interface PresentationDeckState {
  active: boolean;
  coverActive: boolean;
  slideIndex: number;
  slides: readonly PresentationSlide[];
  notesVisible: boolean;
  notesExpanded: boolean;
  autoAdvanceSec: 0 | 15 | 30;
  customizerOpen: boolean;
  followPresenter: boolean;
  remotePresenter: PresentationPresenceState | null;
  compareVotes: Readonly<Record<string, "A" | "B">>;
  start: (slides?: readonly PresentationSlide[], startAt?: number) => void;
  stop: () => void;
  next: () => void;
  prev: () => void;
  goTo: (index: number) => void;
  toggleSlide: (id: PresentationSlideId) => void;
  moveSlide: (index: number, delta: -1 | 1) => void;
  setSlideLabel: (id: PresentationSlideId, label: string) => void;
  setSlideNote: (id: PresentationSlideId, note: string) => void;
  setNotesVisible: (v: boolean) => void;
  setNotesExpanded: (v: boolean) => void;
  setAutoAdvanceSec: (sec: 0 | 15 | 30) => void;
  setCustomizerOpen: (v: boolean) => void;
  setCoverActive: (v: boolean) => void;
  setFollowPresenter: (v: boolean) => void;
  applyRemotePresenter: (presence: PresentationPresenceState | null) => void;
  castCompareVote: (voterId: string, choice: "A" | "B") => void;
  clearCompareVotes: () => void;
  hydrateFromSlides: (slides?: readonly PresentationSlide[]) => void;
  resetSlides: () => void;
}

export const usePresentationDeckStore = create<PresentationDeckState>((set) => ({
  active: false,
  coverActive: false,
  slideIndex: 0,
  slides: loadPersistedSlides(),
  notesVisible: false,
  notesExpanded: false,
  autoAdvanceSec: 0,
  customizerOpen: false,
  followPresenter: true,
  remotePresenter: null,
  compareVotes: {},
  start: (slides, startAt = 0) =>
    set((s) => {
      const nextSlides = slides && slides.length > 0 ? slides : s.slides;
      const enabled = enabledSlidesOf(nextSlides);
      return {
        active: true,
        coverActive: false,
        customizerOpen: false,
        slides: nextSlides,
        slideIndex: Math.max(0, Math.min(enabled.length - 1, startAt)),
      };
    }),
  stop: () => set({ active: false, coverActive: false, customizerOpen: false, autoAdvanceSec: 0 }),
  next: () =>
    set((s) => {
      if (s.coverActive) return { coverActive: false, slideIndex: 0 };
      const len = enabledSlidesOf(s.slides).length;
      return { coverActive: false, slideIndex: len === 0 ? 0 : (s.slideIndex + 1) % len };
    }),
  prev: () =>
    set((s) => {
      if (s.coverActive) {
        const len = enabledSlidesOf(s.slides).length;
        return { coverActive: false, slideIndex: Math.max(0, len - 1) };
      }
      const len = enabledSlidesOf(s.slides).length;
      return { coverActive: false, slideIndex: len === 0 ? 0 : (s.slideIndex - 1 + len) % len };
    }),
  goTo: (index) =>
    set((s) => {
      const len = enabledSlidesOf(s.slides).length;
      return { coverActive: false, slideIndex: Math.max(0, Math.min(Math.max(0, len - 1), index)) };
    }),
  toggleSlide: (id) =>
    set((s) => {
      const enabledCount = s.slides.filter((x) => x.enabled !== false).length;
      const target = s.slides.find((x) => x.id === id);
      if (!target) return s;
      if (target.enabled !== false && enabledCount <= 1) return s;
      const next = s.slides.map((x) => (x.id === id ? { ...x, enabled: x.enabled === false } : x));
      persistSlides(next);
      const len = enabledSlidesOf(next).length;
      return { slides: next, slideIndex: Math.min(s.slideIndex, Math.max(0, len - 1)) };
    }),
  moveSlide: (index, delta) =>
    set((s) => {
      const nextIdx = index + delta;
      if (index < 0 || index >= s.slides.length || nextIdx < 0 || nextIdx >= s.slides.length) return s;
      const copy = [...s.slides];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item!);
      persistSlides(copy);
      return { slides: copy };
    }),
  setSlideLabel: (id, label) =>
    set((s) => {
      const next = s.slides.map((x) => (x.id === id ? { ...x, label } : x));
      persistSlides(next);
      return { slides: next };
    }),
  setSlideNote: (id, note) =>
    set((s) => {
      const next = s.slides.map((x) => (x.id === id ? { ...x, note } : x));
      persistSlides(next);
      return { slides: next };
    }),
  setNotesVisible: (notesVisible) => set({ notesVisible }),
  setNotesExpanded: (notesExpanded) => set({ notesExpanded }),
  setAutoAdvanceSec: (autoAdvanceSec) => set({ autoAdvanceSec }),
  setCustomizerOpen: (customizerOpen) => set({ customizerOpen }),
  setCoverActive: (coverActive) => set({ coverActive }),
  setFollowPresenter: (followPresenter) => set({ followPresenter }),
  applyRemotePresenter: (presence) =>
    set((s) => {
      if (!presence || presence.active === false) {
        return { remotePresenter: null };
      }
      const nextVotes = presence.votes ? { ...s.compareVotes, ...presence.votes } : s.compareVotes;
      if (!s.followPresenter) {
        return { remotePresenter: presence, compareVotes: nextVotes };
      }
      const len = enabledSlidesOf(s.slides).length;
      const clamped = Math.max(0, Math.min(Math.max(0, len - 1), presence.slideIndex));
      return {
        remotePresenter: presence,
        compareVotes: nextVotes,
        active: true,
        coverActive: false,
        slideIndex: clamped,
      };
    }),
  castCompareVote: (voterId, choice) =>
    set((s) => ({
      compareVotes: { ...s.compareVotes, [voterId]: choice },
    })),
  clearCompareVotes: () => set({ compareVotes: {} }),
  hydrateFromSlides: (slides) =>
    set((s) => {
      if (!slides || slides.length === 0) return s;
      const normalized = normalizeSlidesList(slides);
      persistSlides(normalized);
      const len = enabledSlidesOf(normalized).length;
      return {
        slides: normalized,
        slideIndex: Math.min(s.slideIndex, Math.max(0, len - 1)),
      };
    }),
  resetSlides: () =>
    set(() => {
      const fresh = DEFAULT_PRESENTATION_SLIDES.map((x) => ({ ...x }));
      persistSlides(fresh);
      return { slides: fresh, slideIndex: 0 };
    }),
}));
