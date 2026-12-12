import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * `sw-manifest.json` — every file of THIS build, for `public/sw.js` to cache for offline use
 * (WEB_PARITY.md #28). Hashed chunks are only known at bundle time, and the sqlite wasm and the
 * plotter's fonts are loaded lazily, so an offline copy that cached only what the first page load
 * fetched would fail at the first Save.
 * ⚠ `entry` is the page's own entry script — the worker caches a deploy only when the page running
 * it IS that deploy.
 */
/** @returns {import("vite").Plugin} */
export function offlineManifest() {
  return {
    name: "sequence-offline-manifest",
    apply: "build",
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).map((f) => `/${f}`);
      const walk = (dir) =>
        readdirSync(dir).flatMap((n) => {
          const p = join(dir, n);
          return statSync(p).isDirectory() ? walk(p) : [`/${relative("public", p).split("\\").join("/")}`];
        });
      files.push(...walk("public").filter((f) => f !== "/sw.js"));
      const entry = Object.values(bundle).find((c) => c.type === "chunk" && c.isEntry);
      this.emitFile({
        type: "asset",
        fileName: "sw-manifest.json",
        source: JSON.stringify({ entry: entry ? `/${entry.fileName}` : null, files: files.filter((f) => f !== "/sw-manifest.json") }),
      });
    },
  };
}

