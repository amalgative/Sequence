#!/usr/bin/env node
/**
 * The OUTPUT SWEEP — every template and every §12.7 shape, through both backends.
 *
 * ⚠⚠ **This exists because a green suite says nothing about an artifact.** On
 * 2026-08-19 three defects shipped past the whole test suite and every grep: an
 * SVG that was invalid XML on any gradient (so PNG export failed outright), a
 * `dots` pattern that painted nothing in any plotted file, and a north point you
 * had to read twice to tell north from south. All three were found by
 * rasterising and LOOKING. This is that pass, made repeatable.
 *
 * It emits an SVG and a PDF for every combination; `output-sweep-check.py`
 * rasterises both and compares them.
 *
 * ⚠ **NOT part of `npm test`, deliberately.** The checker needs librsvg, poppler
 * and ImageMagick, none of which a dev machine is obliged to have. A gate that
 * cannot run on a clean checkout gets switched off, and a guard that is off is
 * worse than one that never existed — so this is a pass you run when you touch
 * `src/output`, like `npm run audit` is a pass you run against a build.
 *
 * ⚠ Plain JS, not TypeScript, because it is loaded as `.mjs` — the same shape as
 * `tools/surface.mjs`, which also imports the app's TS through `--import tsx`.
 *
 * Usage:  node --import tsx tools/output-sweep.mjs <outdir>
 *         python3 tools/output-sweep-check.py <outdir>
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { demoSheet } from "../src/model/factory.ts";
import { scheduleSheet } from "../src/engine/bridge.ts";
import { createTemplate, shippedTemplates } from "../src/output/template.ts";
import { plot } from "../src/output/plot.ts";
import { pageToSvg } from "../src/output/svg.ts";
import { pagesToPdf } from "../src/output/pdf.ts";
import { FormatRuleSchema } from "../src/model/formatting.ts";

const out = process.argv[2];
if (!out) {
  console.error("usage: node --import tsx tools/output-sweep.mjs <outdir>");
  process.exit(2);
}
mkdirSync(out, { recursive: true });

const base = demoSheet();
const result = scheduleSheet(base);
if (!result) throw new Error("the demo programme does not schedule — every case below would be vacuous");

/** One of each §12.7 fill KIND, since the kinds take different code paths. */
const FILLS = {
  solid: "#2c6fb5",
  gradient: { kind: "gradient", from: "#c0392b", to: "#f5b301", angleDeg: 0 },
  hatch: { kind: "hatch", color: "#1a1c20", background: "#e8eef6", angleDeg: 45, spacing: 5, weight: 1 },
  dots: { kind: "pattern", style: "dots", color: "#1a1c20", background: "#e8eef6", spacing: 6, weight: 1.5 },
};
const SHAPES = ["rectangle", "rounded", "chevron", "hairline", "split", "banded"];
const VARIANTS = ["colour", "printSafe", "mono"];

const ruled = (format) => ({
  ...base,
  formatRules: [
    FormatRuleSchema.parse({
      id: "rul_sweep",
      name: "sweep",
      enabled: true,
      columnIds: [],
      condition: { combinator: "and", conditions: [] },
      format,
    }),
  ],
});

const cases = [];

// Pass A — the shipped families and a custom template, in every print variant.
for (const t of [...shippedTemplates(), createTemplate("Custom")]) {
  for (const variant of VARIANTS) {
    cases.push({
      name: `family-${t.family}-${variant}`,
      sheet: base,
      template: { ...t, palette: { ...t.palette, variant } },
    });
  }
}

// Pass B — every shape against every fill kind. ⚠ The cross product, not a
// sample: today's two shipped defects each lived in ONE cell of it.
for (const shape of SHAPES) {
  for (const [fillName, barFill] of Object.entries(FILLS)) {
    cases.push({
      name: `shape-${shape}-${fillName}`,
      sheet: ruled({ barFill, barShape: shape }),
      template: createTemplate(`${shape}-${fillName}`),
    });
  }
}

const manifest = [];
for (const c of cases) {
  const r = plot({ template: c.template, sheet: c.sheet, result, dataDate: "2026-01-12" });
  writeFileSync(`${out}/${c.name}.svg`, pageToSvg(r.pages[0]));
  writeFileSync(`${out}/${c.name}.pdf`, pagesToPdf([r.pages[0]]));
  manifest.push({ name: c.name, pages: r.pages.length, ops: r.pages[0].ops.length });
}
writeFileSync(`${out}/manifest.json`, JSON.stringify(manifest, null, 1) + "\n");
console.log(`output-sweep: emitted ${cases.length} cases to ${out}`);
