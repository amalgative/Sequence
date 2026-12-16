import { create } from "zustand";

export type GanttMediaScale = "sm" | "md" | "lg";

const SCALE_FACTOR: Record<GanttMediaScale, number> = {
  sm: 0.75,
  md: 1,
  lg: 1.75,
};

interface GanttMediaState {
  showMedia: boolean;
  mediaScale: GanttMediaScale;
  setShowMedia: (show: boolean) => void;
  setMediaScale: (scale: GanttMediaScale) => void;
}

export const useGanttMediaStore = create<GanttMediaState>((set) => ({
  showMedia: true,
  mediaScale: "md",
  setShowMedia: (showMedia) => set({ showMedia }),
  setMediaScale: (mediaScale) => set({ mediaScale }),
}));

export function mediaScaleFactor(scale: GanttMediaScale): number {
  return SCALE_FACTOR[scale] ?? 1;
}
