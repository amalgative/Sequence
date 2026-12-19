/**
 * Workspace-level Studio Brand Kit store (`configLoad` / `configSave`).
 */

import { create } from "zustand";
import {
  DEFAULT_STUDIO_BRAND_KIT,
  parseStudioBrandKit,
  StudioBrandKitSchema,
  type StudioBrandKit,
} from "../model/studioBrand";
import { configLoad, configSave } from "../ipc/commands";

const CONFIG_NAME = "studio-brand-kit";

async function persist(brand: StudioBrandKit): Promise<void> {
  try {
    await configSave(CONFIG_NAME, JSON.stringify(brand));
  } catch {
    // Keep live in session.
  }
}

interface StudioBrandState {
  brand: StudioBrandKit;
  hydrate: () => Promise<void>;
  update: (patch: Partial<StudioBrandKit>) => StudioBrandKit;
  reset: () => void;
}

export const useStudioBrandStore = create<StudioBrandState>((set, get) => ({
  brand: DEFAULT_STUDIO_BRAND_KIT,

  hydrate: async () => {
    set({ brand: parseStudioBrandKit(await configLoad(CONFIG_NAME)) });
  },

  update: (patch) => {
    const merged = StudioBrandKitSchema.safeParse({ ...get().brand, ...patch });
    const next = merged.success ? merged.data : get().brand;
    set({ brand: next });
    void persist(next);
    return next;
  },

  reset: () => {
    set({ brand: DEFAULT_STUDIO_BRAND_KIT });
    void persist(DEFAULT_STUDIO_BRAND_KIT);
  },
}));
