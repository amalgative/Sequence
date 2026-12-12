import { create } from "zustand";

/**
 * §6.5 / §6.6 — which milestone map the panel shows, which picture is open full size, and whether
 * the panel is PRESENTING (its control rows collapsed, the page taking their height).
 *
 * ⚠ The maps and the media live on the SHEET; this holds only the reader's choices, like
 * `dashboardViewStore`. None of them travels with the file, and none is undoable — looking at a
 * picture, or showing the map to a room, is not an edit.
 */
interface MilestoneMapViewState {
  /** The map the panel shows. `null` means the first on the sheet. */
  openMapId: string | null;
  /** §6.6's "expands to a readable modal on click" — the media item open, if any. */
  mediaId: string | null;
  /**
   * §6.5's presentation mode: the panel shows the page and nothing that edits it. Per session —
   * never saved, and closing the panel clears it (`MilestoneMapView`'s unmount).
   */
  presenting: boolean;
  showMap: (mapId: string | null) => void;
  openMedia: (mediaId: string) => void;
  closeMedia: () => void;
  setPresenting: (on: boolean) => void;
}

export const useMilestoneMapViewStore = create<MilestoneMapViewState>((set) => ({
  openMapId: null,
  mediaId: null,
  presenting: false,
  showMap: (mapId) => set({ openMapId: mapId }),
  openMedia: (mediaId) => set({ mediaId }),
  closeMedia: () => set({ mediaId: null }),
  setPresenting: (on) => set({ presenting: on }),
}));

// ⚠ A probe handle, dev builds only, like `__sqDashboardView`: importing this module from a page
//   gives a SECOND instance, whose writes go nowhere.
const viteEnv = (import.meta as { env?: { DEV?: boolean } }).env;
if (viteEnv?.DEV) {
  (globalThis as unknown as { __sqMilestoneMapView?: unknown }).__sqMilestoneMapView = useMilestoneMapViewStore;
}
