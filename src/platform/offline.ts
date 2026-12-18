import { useEffect, useState } from "react";
import { hasTauri } from "../ipc/commands";

export type OfflineReadiness = "desktop" | "ready" | "caching" | "offline" | "unsupported";

/**
 * Human-facing status badge copy & tooltip for PWA offline readiness on the web surface.
 * Returns `null` on desktop (where the binary is already local) and unsupported environments.
 */
export function describeOfflineStatus(
  readiness: OfflineReadiness,
): { readonly label: string; readonly tooltip: string; readonly tone: "ok" | "warn" | "dim" } | null {
  if (readiness === "desktop" || readiness === "unsupported") return null;
  if (readiness === "offline") {
    return {
      label: "Offline studio",
      tooltip: "Working offline — schedules save locally and presentations continue smoothly without Wi-Fi.",
      tone: "warn",
    };
  }
  if (readiness === "ready") {
    return {
      label: "Offline ready",
      tooltip: "Installed app shell, lazy views, and bundled fonts are cached locally for offline presentation.",
      tone: "ok",
    };
  }
  return {
    label: "Caching…",
    tooltip: "Preparing local offline cache for schedules and presentations.",
    tone: "dim",
  };
}

/**
 * Subscribe to browser online/offline state and service-worker readiness.
 */
export function useOfflineReadiness(): OfflineReadiness {
  const [readiness, setReadiness] = useState<OfflineReadiness>(() => {
    if (hasTauri()) return "desktop";
    if (typeof navigator === "undefined") return "unsupported";
    if (!navigator.onLine) return "offline";
    if (!("serviceWorker" in navigator)) return "unsupported";
    return navigator.serviceWorker.controller ? "ready" : "caching";
  });

  useEffect(() => {
    if (hasTauri() || typeof window === "undefined" || typeof navigator === "undefined") return;
    let cancelled = false;
    const sync = () => {
      if (cancelled) return;
      if (!navigator.onLine) {
        setReadiness("offline");
      } else if (!("serviceWorker" in navigator)) {
        setReadiness("unsupported");
      } else if (navigator.serviceWorker.controller) {
        setReadiness("ready");
      } else {
        setReadiness("caching");
      }
    };
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    if ("serviceWorker" in navigator && import.meta.env.PROD) {
      void navigator.serviceWorker.ready
        .then(() => {
          if (!cancelled && navigator.onLine) setReadiness("ready");
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  return readiness;
}

/**
 * Register the web version's service worker, so it loads without a connection (`public/sw.js`).
 *
 * ⛔ Owner's ruling, 2026-09-23 (WEB_PARITY.md #28). Web builds only: the desktop app is already
 * offline and its pages come from inside the application, where a service worker would only be a
 * second, wrong cache. Production only: in `npm run dev` a worker caching modules would serve stale
 * code across edits, which is a debugging trap rather than a feature.
 *
 * ⚠ It tells the worker which build is running, so the worker caches THIS version's files — see the
 * worker's own header for why a newer deploy's files must not replace them.
 */
export function startOffline(): void {
  if (hasTauri() || !import.meta.env.PROD || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
  const entry = script ? new URL(script.src, location.href).pathname : null;
  navigator.serviceWorker
    .register("/sw.js")
    .then(() => navigator.serviceWorker.ready)
    .then((reg) => reg.active?.postMessage({ type: "precache", entry }))
    .catch(() => {
      /* no offline copy — the app still works online, exactly as before */
    });
}
