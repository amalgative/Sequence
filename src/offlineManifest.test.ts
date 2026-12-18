import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describeOfflineStatus } from "./platform/offline";
// ⛔⛔ Required, not decorative: without it `npm test` is RED at `tsc` (untyped .mjs tool module).
// @ts-expect-error — untyped build module, imported so the REAL plugin is tested
import { offlineManifest } from "../tools/offline-manifest.mjs";

/**
 * ⛔ WEB_PARITY.md #28 — the web version loads offline. `public/sw.js` caches exactly what
 * `sw-manifest.json` lists, and only when the manifest's `entry` is the page's own; so the manifest
 * must list the LAZY files (the sqlite wasm, the plot fonts) and name the entry, or an offline copy
 * loads and then fails at the first Save or plot. The whole offline path was driven in Chrome
 * against a production build; this pins the part a refactor of the build would break silently.
 */

test("⛔ the build lists every emitted file and the public ones, and names its entry", () => {
  const plugin = offlineManifest() as unknown as {
    generateBundle: (this: { emitFile: (f: { fileName: string; source: string }) => void }, o: unknown, b: unknown) => void;
  };
  const emits: { fileName: string; source: string }[] = [];
  const bundle = {
    "assets/index-AAAAAAAA.js": { type: "chunk", isEntry: true, fileName: "assets/index-AAAAAAAA.js" },
    "assets/sql-wasm-browser-BBBBBBBB.wasm": { type: "asset", fileName: "assets/sql-wasm-browser-BBBBBBBB.wasm" },
    "assets/ScheduleView-DDDDDDDD.js": { type: "chunk", isEntry: false, fileName: "assets/ScheduleView-DDDDDDDD.js" },
    "assets/ActionResult-EEEEEEEE.js": { type: "chunk", isEntry: false, fileName: "assets/ActionResult-EEEEEEEE.js" },
    "assets/PresentationDeckBar-FFFFFFFF.js": { type: "chunk", isEntry: false, fileName: "assets/PresentationDeckBar-FFFFFFFF.js" },
    "assets/notices-CCCCCCCC.js": { type: "chunk", isEntry: false, fileName: "assets/notices-CCCCCCCC.js" },
  };
  plugin.generateBundle.call({ emitFile: (f) => void emits.push(f) }, {}, bundle);
  assert.equal(emits.length, 1, "no sw-manifest.json was emitted");
  const m = JSON.parse(emits[0].source) as { entry: string; files: string[] };
  assert.equal(emits[0].fileName, "sw-manifest.json");
  assert.equal(m.entry, "/assets/index-AAAAAAAA.js");
  assert.ok(m.files.includes("/assets/sql-wasm-browser-BBBBBBBB.wasm"), "the lazy sqlite wasm is not cached — an offline Save fails");
  assert.ok(m.files.includes("/assets/ScheduleView-DDDDDDDD.js"), "lazy ScheduleView chunk must be in offline manifest");
  assert.ok(m.files.includes("/assets/ActionResult-EEEEEEEE.js"), "lazy ActionResult chunk must be in offline manifest");
  assert.ok(m.files.includes("/assets/PresentationDeckBar-FFFFFFFF.js"), "lazy PresentationDeckBar chunk must be in offline manifest");
  assert.ok(m.files.includes("/fonts/LiberationSans-Regular.ttf"), "the plot font is not cached — an offline plot fails");
  // ⚠ The worker is not a file it should cache for itself.
  assert.ok(!m.files.includes("/sw.js"));
});

test("describeOfflineStatus surfaces clear PWA readiness & offline labels for web only", () => {
  assert.equal(describeOfflineStatus("desktop"), null);
  assert.equal(describeOfflineStatus("unsupported"), null);
  assert.equal(describeOfflineStatus("ready")?.label, "Offline ready");
  assert.equal(describeOfflineStatus("offline")?.tone, "warn");
  assert.equal(describeOfflineStatus("caching")?.tone, "dim");
});

test("⚠ the server never caches the worker or its list — each deploy's must be read", () => {
  const htaccess = readFileSync(new URL("../deploy/web/htaccess", import.meta.url), "utf8");
  assert.match(htaccess, /<FilesMatch "\^\(sw\\\.js\|sw-manifest\\\.json\)\$">\s*Header set Cache-Control "no-cache"/);
});
