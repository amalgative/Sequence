import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LICENSING_HOST_VARS, applyLicensingHostVars } from "./licensingHostVars";

/**
 * The licensing module's colours must reach its PORTALLED Help dialogs, not only what sits inside
 * `main.tsx`'s wrapper. Measured by `tools/probes/a11y-axe.steps.mjs` on 2026-10-10: 26 light-theme
 * contrast failures across About, Licence and Acknowledgements without this; none with it.
 */
test("⛔ applyLicensingHostVars sets every host variable, inline, on its target", () => {
  const set: Record<string, string> = {};
  applyLicensingHostVars({ style: { setProperty: (k, v) => void (set[k] = v) } });
  assert.deepEqual(set, { ...LICENSING_HOST_VARS });
  assert.equal(set["--fg"], "var(--text)", "control: the map is the one the module reads");
});

test("⛔ main.tsx applies them to <body>, where the Help dialogs are portalled", () => {
  const main = readFileSync(new URL("../main.tsx", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
  assert.match(main, /^applyLicensingHostVars\(document\.body\);$/m);
});
