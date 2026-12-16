import { create } from "zustand";
import type { LoadScope, LoadUnit } from "../engine/resourceLoad";

/**
 * The resource-load chart under the Gantt: whether it is showing, and what the reader
 * chose to look at. ⚠ The load itself is computed, never held here — this is only the
 * reader's choice of resource and bucket size, as `dashboardViewStore` holds only which
 * dashboard is open.
 *
 * ⚠ Not saved, like the timeline's zoom it lines up with (`render/ScheduleView.tsx`
 * records that whether a view pins its zoom is a decision nobody has made; a view
 * pinning this pane would be the same decision).
 */
export type LoadUnitChoice = "auto" | LoadUnit;

/** How a bucket is drawn: one bar, stacked by task, or multi-resource capacity heatmap. */
export type LoadMode = "single" | "stacked" | "heatmap";

interface ResourceLoadState {
  shown: boolean;
  /** The resource charted, or null for the first one the schedule assigns. */
  resourceId: string | null;
  unit: LoadUnitChoice;
  mode: LoadMode;
  scope: LoadScope;
  setShown: (shown: boolean) => void;
  setResource: (resourceId: string | null) => void;
  setUnit: (unit: LoadUnitChoice) => void;
  setMode: (mode: LoadMode) => void;
  setScope: (scope: LoadScope) => void;
}

export const useResourceLoadStore = create<ResourceLoadState>((set) => ({
  shown: false,
  resourceId: null,
  unit: "auto",
  mode: "stacked",
  scope: "activeSheet",
  setShown: (shown) => set({ shown }),
  setResource: (resourceId) => set({ resourceId }),
  setUnit: (unit) => set({ unit }),
  setMode: (mode) => set({ mode }),
  setScope: (scope) => set({ scope }),
}));

/**
 * The bucket size "Auto" picks for a zoom: a day while a day is wide enough to read a
 * bar in, a week while a week is, a month beyond. ⚠ Thresholds in pixels per DAY, the
 * unit the timeline zooms in, so the chart coarsens as the Gantt does.
 */
export function autoUnit(pxPerDay: number): LoadUnit {
  if (pxPerDay >= 8) return "day";
  if (pxPerDay >= 1.5) return "week";
  return "month";
}

// ⚠ A probe handle, dev builds only, like `__sqDashboardView`.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqResourceLoad?: unknown }).__sqResourceLoad = useResourceLoadStore;
}
