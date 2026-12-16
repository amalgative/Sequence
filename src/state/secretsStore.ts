import { create } from "zustand";

const SECRETS_STORAGE_KEY = "amsq.secrets.v1";

function loadStoredSecrets(): Record<string, string> {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(SECRETS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "string") clean[k] = v;
      }
      return clean;
    }
  } catch {
    // ignore corrupt storage
  }
  return {};
}

function saveStoredSecrets(keys: Record<string, string>): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(SECRETS_STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // ignore quota errors
  }
}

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
  apiKeys: loadStoredSecrets(),
  setKey: (provider, key) =>
    set((s) => {
      const next = { ...s.apiKeys, [provider]: key };
      saveStoredSecrets(next);
      return { apiKeys: next };
    }),
  setAll: (apiKeys) => {
    saveStoredSecrets(apiKeys);
    set({ apiKeys });
  },
}));
