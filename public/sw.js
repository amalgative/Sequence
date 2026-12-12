/*
 * The web version, offline — owner's ruling 2026-09-23 (WEB_PARITY.md #28): the app loads without a
 * connection, and with File System Access saving in place it then works like the desktop.
 *
 * ⚠⚠ THE PAGE ALWAYS COMES FROM THE NETWORK WHEN THERE IS ONE. A navigation is network-first, so a
 * deploy reaches the next load exactly as it did before this file existed, and `ipc/webUpdate.ts`'s
 * "a new version is available" check still reads the server (it is not a navigation, and it is
 * passed straight through — caching it would store an index whose assets are not cached yet).
 * The cache is only what an OFFLINE load falls back to.
 *
 * ⚠⚠ PRECACHE ONLY THE VERSION THIS PAGE IS RUNNING. The page posts its own entry script; the
 * manifest (`sw-manifest.json`, written by the build) names the deploy's entry. If they differ, a
 * newer deploy is on the server and the reload banner will say so — caching ITS files and pruning
 * this one's would leave an offline reload with an index whose assets are gone.
 *
 * ⚠ The desktop app never registers this (`platform/offline.ts`); it is in its bundle only because
 * `public/` is copied into `dist/` for both.
 */
const CACHE = "sequence-web";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "precache") e.waitUntil(precache(e.data.entry));
});

async function precache(entry) {
  let manifest;
  try {
    const res = await fetch("/sw-manifest.json", { cache: "no-store" });
    if (!res.ok) return;
    manifest = await res.json();
  } catch {
    return; // offline, or no manifest: keep what is cached
  }
  if (!entry || manifest.entry !== entry) return; // a newer deploy — the reload banner handles it
  const cache = await caches.open(CACHE);
  const want = new Set(manifest.files.map((f) => new URL(f, self.location.origin).href));
  want.add(new URL("/", self.location.origin).href);
  for (const url of want) {
    if (await cache.match(url, { ignoreVary: true })) continue;
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (res.ok) await cache.put(url, res);
    } catch {
      /* one missing file is not worth failing the rest */
    }
  }
  // Files from older deploys: this page is the current one, so nothing offline needs them.
  for (const req of await cache.keys()) if (!want.has(req.url)) await cache.delete(req);
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    e.respondWith(page(req));
    return;
  }
  // The update check and the manifest must always be the server's answer.
  if (url.pathname === "/" || url.pathname === "/index.html" || url.pathname === "/sw-manifest.json") return;
  e.respondWith(asset(req));
});

async function page(req) {
  const home = new URL("/", self.location.origin).href;
  try {
    const res = await fetch(req);
    if (res.ok) await (await caches.open(CACHE)).put(home, res.clone());
    return res;
  } catch {
    return (await caches.match(home)) || Response.error();
  }
}

async function asset(req) {
  /*
   * ⚠⚠ `ignoreVary`, or the app does not load offline. Found by driving it: the page came from the
   * cache and its module script and stylesheet did not — they are requested with an `Origin` header
   * (`crossorigin`), the cached copies were fetched without one, and a server answering
   * `Vary: Origin` makes the two different entries. The files are hashed and immutable, so what
   * varies by header is never their content.
   */
  const hit = await caches.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await (await caches.open(CACHE)).put(req, res.clone());
  return res;
}
