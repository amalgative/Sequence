import { create } from "zustand";

const COMPACT_STORAGE_KEY = "amalgative.sequence.compactToolbar";
const TOUCH_STORAGE_KEY = "amalgative.sequence.touchMode";

function readInitialCompact(): boolean {
  try {
    return globalThis.localStorage?.getItem(COMPACT_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function readInitialTouch(): boolean {
  try {
    return globalThis.localStorage?.getItem(TOUCH_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

interface StudioModeState {
  compactToolbar: boolean;
  focusMode: boolean;
  clientTimeline: boolean;
  touchMode: boolean;
  toggleCompactToolbar: () => void;
  setCompactToolbar: (compact: boolean) => void;
  toggleFocusMode: () => void;
  setFocusMode: (focus: boolean) => void;
  toggleClientTimeline: () => void;
  setClientTimeline: (client: boolean) => void;
  toggleTouchMode: () => void;
  setTouchMode: (touch: boolean) => void;
}

export const useStudioModeStore = create<StudioModeState>((set) => ({
  compactToolbar: readInitialCompact(),
  focusMode: false,
  clientTimeline: false,
  touchMode: readInitialTouch(),
  toggleCompactToolbar: () =>
    set((s) => {
      const next = !s.compactToolbar;
      try {
        globalThis.localStorage?.setItem(COMPACT_STORAGE_KEY, String(next));
      } catch {
        // ignore storage restrictions
      }
      return { compactToolbar: next };
    }),
  setCompactToolbar: (compact) => {
    try {
      globalThis.localStorage?.setItem(COMPACT_STORAGE_KEY, String(compact));
    } catch {
      // ignore storage restrictions
    }
    set({ compactToolbar: compact });
  },
  toggleFocusMode: () => set((s) => ({ focusMode: !s.focusMode })),
  setFocusMode: (focus) => set({ focusMode: focus }),
  toggleClientTimeline: () => set((s) => ({ clientTimeline: !s.clientTimeline })),
  setClientTimeline: (clientTimeline) => set({ clientTimeline }),
  toggleTouchMode: () =>
    set((s) => {
      const next = !s.touchMode;
      try {
        globalThis.localStorage?.setItem(TOUCH_STORAGE_KEY, String(next));
      } catch {
        // ignore storage restrictions
      }
      return { touchMode: next };
    }),
  setTouchMode: (touchMode) => {
    try {
      globalThis.localStorage?.setItem(TOUCH_STORAGE_KEY, String(touchMode));
    } catch {
      // ignore storage restrictions
    }
    set({ touchMode });
  },
}));
