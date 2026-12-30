import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// ⚠ Its own module so a test can import it without pulling this config into the test program.
import { offlineManifest } from "./tools/offline-manifest.mjs";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;
// Tauri needs a FIXED port — `tauri.conf.json` devUrl is http://localhost:1420 —
// so 1420 stays the default. An explicit PORT overrides it, which is what lets a
// second, throwaway dev server (verification, a parallel session) run alongside
// the one Tauri owns instead of colliding with it.
// @ts-expect-error process is a nodejs global
const port = Number(process.env.PORT) || 1420;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [react(), offlineManifest()],

  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("/node_modules/react/") ||
            id.includes("/node_modules/react-dom/") ||
            id.includes("/node_modules/scheduler/")
          ) {
            return "vendor-react";
          }
          if (id.includes("/node_modules/dockview/") || id.includes("/node_modules/dockview-react/")) {
            return "vendor-dockview";
          }
          if (id.includes("/node_modules/chart.js/") || id.includes("/node_modules/@kurkle/")) {
            return "vendor-chart";
          }
          if (id.includes("/node_modules/zod/") || id.includes("/node_modules/zod-to-json-schema/")) {
            return "vendor-zod";
          }
          if (
            id.includes("/node_modules/") &&
            !id.includes("/node_modules/pdfjs-dist/") &&
            !id.includes("/node_modules/sql.js/")
          ) {
            return "vendor-misc";
          }
          // Keep ALL of `src/conductor/actions/` and core conductor modules together
          // in `conductor-core` to avoid internal static ESM cycles and TDZ errors
          // (seen in 0.8.0/0.8.1). Pure dynamically-imported leaf helpers return
          // `undefined` so Rollup emits them as on-demand lazy chunks.
          if (
            id.includes("/src/conductor/impl/") ||
            id.endsWith("/src/conductor/automation.ts") ||
            id.endsWith("/src/conductor/findReplace.ts") ||
            id.endsWith("/src/conductor/dashboardInputs.ts") ||
            id.endsWith("/src/conductor/pack.ts") ||
            id.endsWith("/src/conductor/milestoneMap.ts") ||
            id.endsWith("/src/conductor/lookAheadPrint.ts") ||
            id.endsWith("/src/conductor/widgetImages.ts") ||
            id.endsWith("/src/conductor/portfolioLoader.ts") ||
            id.endsWith("/src/conductor/templates.ts") ||
            id.endsWith("/src/conductor/ganttImage.ts")
          ) {
            return undefined;
          }
          if (id.includes("/src/conductor/")) {
            return "conductor-core";
          }
          if (id.includes("/src/engine/")) {
            return "engine-core";
          }
          if (
            id.endsWith("/src/model/projectPresets.ts") ||
            id.endsWith("/src/model/aecWorkbookPresets.ts")
          ) {
            return "model-presets";
          }
          if (id.includes("/src/model/")) {
            return "model-core";
          }
          if (id.includes("/src/sync/")) {
            return "sync-core";
          }
          if (id.includes("/src/licensing/core/")) {
            return "licensing-core";
          }
          if (id.includes("/src/keys/")) {
            return "keys-core";
          }
          if (id.includes("/src/i18n/messages/") || id.endsWith("/src/i18n/index.ts")) {
            return "i18n-core";
          }
          if (id.includes("/src/ipc/")) {
            return "ipc-core";
          }
          if (id.includes("/src/theme/")) {
            return "theme-core";
          }
          if (id.endsWith("/src/output/template.ts")) {
            return "output-template";
          }
          if (id.includes("/src/store/")) {
            return "store-core";
          }
          if (id.includes("/src/state/")) {
            return "state-core";
          }
          if (id.includes("/src/updater/")) {
            return "updater-core";
          }
          if (id.includes("/src/platform/")) {
            return "platform-core";
          }
          if (id.includes("/src/common/")) {
            return "common-ui";
          }
          return undefined;
        },
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
