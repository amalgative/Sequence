import { create } from "zustand";

/**
 * API keys and other secrets. Deliberately SEPARATE from the settings template
 * so they are never written into an exported/shared template file. Persisted
 * locally only (secrets.json in the config dir, or localStorage in the browser).
 */
interface SecretsStore {
  apiKeys: Record<string, string>; // provider id -> key
  setKey: (provider: string, key: string) => void;
  setAll: (keys: Record<string, string>) => void;
}

export const useSecretsStore = create<SecretsStore>((set) => ({
  apiKeys: {},
  setKey: (provider, key) => set((s) => ({ apiKeys: { ...s.apiKeys, [provider]: key } })),
  setAll: (apiKeys) => set({ apiKeys }),
}));
