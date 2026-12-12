/**
 * A PRODUCTION build for `large-schedule-perf.steps.mjs` — the dev server alone is not the number
 * a person feels.
 *
 *   npx vite build --config tools/probes/large-schedule-perf.vite.config.mjs
 *   npx vite preview --config tools/probes/large-schedule-perf.vite.config.mjs --port 1532 &
 *   DISPLAY=:96 ROWS=10000 node .claude/skills/run-sequence/scripts/drive.mjs tools/probes/large-schedule-perf.steps.mjs --port 1532
 *
 * ⚠⚠ **Why a dev measurement is not enough (2026-10-03).** React 19's development build captures
 * an owner stack for EVERY element it creates and diffs every prop for its performance tracks, and
 * `StrictMode` renders every component twice. On the 10,000-row edit that was most of the grid's
 * time — work that never runs on a tester's machine. Both builds are reported; neither stands in
 * for the other.
 *
 * ⚠ The build is the real one (`mode: production`, the app's React plugin, minified) with exactly
 * TWO additions, both so the probe can reach in the way it does on the dev server:
 *   - `window.__sqStore` — the store's dev-only handle, opened here by rewriting its `DEV` guard.
 *   - `window.__perfLargeSchedule` — the fixture builder, bundled in because a production server
 *     cannot `import()` a `.ts` file the way Vite's dev server can.
 * Neither touches anything the timing measures. The output goes to `dist/perf-probe/`.
 */

import react from "@vitejs/plugin-react";

const STORE = /\/src\/store\/sheetStore\.ts$/;
const ENTRY = /\/src\/main\.tsx$/;

/** The two hooks the probe needs, and nothing else. */
function probeHooks() {
  return {
    name: "large-schedule-perf-probe-hooks",
    enforce: "pre",
    transform(code, id) {
      if (STORE.test(id)) {
        const opened = code.replace("if (viteEnv?.DEV) {", "if (true) {");
        if (opened === code) throw new Error("sheetStore's dev-handle guard moved — update the probe build");
        return opened;
      }
      if (ENTRY.test(id)) {
        return `${code}\nimport { largeSchedule as __perfLargeSchedule } from "../test/perf/largeSchedule";\n(globalThis).__perfLargeSchedule = __perfLargeSchedule;\n`;
      }
      return null;
    },
  };
}

export default {
  mode: "production",
  plugins: [probeHooks(), react()],
  clearScreen: false,
  // ⚠ Under `dist/`: ignored by git AND skipped by every repo walker the suite runs (`popupStacking`,
  // `shared-ui-index`) — a bundle at the root would be read by them mid-gate.
  build: { outDir: "dist/perf-probe", emptyOutDir: true },
  preview: { strictPort: true },
};
