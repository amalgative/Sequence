import { hasTauri } from "../ipc/commands";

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
