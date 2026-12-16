import { create } from "zustand";
import { hasTauri } from "../ipc/commands";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface LaunchQueueLike {
  setConsumer: (consumer: (params: { files?: Array<{ getFile: () => Promise<File> }> }) => void) => void;
}

export interface PwaInstallOptions {
  onOpenWebFile?: (name: string, bytes: Uint8Array) => void | Promise<void>;
}

export type InstallPromptOutcome = "accepted" | "dismissed" | "unavailable";

interface PwaInstallState {
  canInstall: boolean;
  installing: boolean;
  promptInstall: () => Promise<InstallPromptOutcome>;
  _resetForTest: () => void;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;

export const usePwaInstallStore = create<PwaInstallState>((set, get) => ({
  canInstall: false,
  installing: false,
  promptInstall: async () => {
    const evt = deferredPrompt;
    if (!evt || get().installing) return "unavailable";
    set({ installing: true });
    try {
      await evt.prompt();
      const choice = await evt.userChoice;
      if (choice.outcome === "accepted") {
        deferredPrompt = null;
        set({ canInstall: false, installing: false });
      } else {
        set({ installing: false });
      }
      return choice.outcome;
    } catch {
      deferredPrompt = null;
      set({ canInstall: false, installing: false });
      return "unavailable";
    }
  },
  _resetForTest: () => {
    deferredPrompt = null;
    set({ canInstall: false, installing: false });
  },
}));

/**
 * Listen for Chromium's web install prompt and PWA file-handler launches.
 * Web builds only: returns a teardown callback (no-op inside Tauri desktop).
 */
export function startPwaInstall(opts: PwaInstallOptions = {}): () => void {
  if (hasTauri() || typeof window === "undefined") return () => {};

  const onBeforeInstall = (e: Event) => {
    const bip = e as BeforeInstallPromptEvent;
    if (typeof bip.prompt !== "function") return;
    bip.preventDefault();
    deferredPrompt = bip;
    usePwaInstallStore.setState({ canInstall: true, installing: false });
  };

  const onAppInstalled = () => {
    deferredPrompt = null;
    usePwaInstallStore.setState({ canInstall: false, installing: false });
  };

  window.addEventListener("beforeinstallprompt", onBeforeInstall);
  window.addEventListener("appinstalled", onAppInstalled);

  const lq = (window as unknown as { launchQueue?: LaunchQueueLike }).launchQueue;
  if (lq && typeof lq.setConsumer === "function" && opts.onOpenWebFile) {
    const openFn = opts.onOpenWebFile;
    lq.setConsumer((params) => {
      const handle = params.files?.[0];
      if (!handle || typeof handle.getFile !== "function") return;
      void handle.getFile().then(async (file) => {
        const buf = new Uint8Array(await file.arrayBuffer());
        await openFn(file.name, buf);
      }).catch(() => {});
    });
  }

  return () => {
    window.removeEventListener("beforeinstallprompt", onBeforeInstall);
    window.removeEventListener("appinstalled", onAppInstalled);
  };
}
