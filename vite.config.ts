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
          if (
            id.includes("/src/conductor/actions/mapReportPackActions.") ||
            id.includes("/src/conductor/actions/outputLookaheadActions.") ||
            id.includes("/src/conductor/actions/resourceAutomationActions.") ||
            id.includes("/src/conductor/actions/workspaceCollabActions.")
          ) {
            return "conductor-actions-ext";
          }
          if (
            id.includes("/src/conductor/actions/") ||
            id.includes("/src/conductor/registry.") ||
            id.includes("/src/conductor/automation.")
          ) {
            return "conductor-actions";
          }
          if (id.includes("/src/engine/")) {
            return "engine-core";
          }
          if (id.includes("/src/model/")) {
            return "model-core";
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
