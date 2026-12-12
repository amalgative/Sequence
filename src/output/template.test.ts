import { test } from "node:test";
import assert from "node:assert/strict";
import {
  OutputTemplateSchema,
  PAGE_SIZES,
  PaletteSchema,
  TEMPLATE_SCHEMA_VERSION,
  createTemplate,
  migrateTemplate,
  pagePx,
  pageSize,
  parseHex,
  parseStoredTemplate,
  PeriodBandSchema,
  resolvePalette,
  shippedTemplates,
  variantFill,
} from "./template";
import { contrastBand, rgbOf } from "../model/barFill";
import type { GradientFill, HatchFill } from "../model/barFill";

test("page geometry converts millimetres to pixels at the stated DPI", () => {
  // A custom size must have both sides (mutation sweep 2026-10-06): a zero side is no page.
  assert.equal(pageSize("custom:100x0"), undefined);
  assert.equal(pageSize("custom:0x100"), undefined);
  assert.equal(pageSize("custom:100x50")?.height, 50, "control: a real custom size reads back");
  const a3 = pageSize("a3")!;
  // A3 is 297×420mm. At 150dpi landscape that is 420mm wide.
  const land = pagePx(a3, "landscape", 150);
  assert.equal(land.width, Math.round((420 / 25.4) * 150));
  assert.equal(land.height, Math.round((297 / 25.4) * 150));
  const port = pagePx(a3, "portrait", 150);
  assert.equal(port.width, land.height, "orientation swaps, nothing else");
});

test("slide sizes exist, because a presentation is nearly always a deck", () => {
  // §12.6 — a Gantt that plots to a slide drops straight in instead of being
  // rebuilt, which is the specific manual step §12 exists to delete.
  //
  // ⚠ This test used to assert `width / height === 1.78`, and that assertion is
  // what let the bug through: `PageSize` stores PORTRAIT dimensions ("landscape
  // swaps them"), so a stored ratio of 1.78 means the entry is lying about which
  // way up it is, and a landscape 16:9 slide plotted as a 143×254 portrait page.
  // The ratio to check is the one you get after `pagePx` has had its say.
  const slide = pageSize("slide-16-9")!;
  assert.equal(slide.group, "screen");
  assert.ok(slide.height > slide.width, "stored portrait, like every other entry");
  const landscape = pagePx(slide, "landscape", 150);
  assert.equal(Math.round((landscape.width / landscape.height) * 100) / 100, 1.78, "16:9 when plotted");
  assert.ok(PAGE_SIZES.some((p) => p.id === "slide-4-3"));
});

test("the two shipped families pull in opposite directions", () => {
  // §12.12. Most users will only ever adjust a shipped one, so the defaults have
  // to be right rather than neutral.
  const [report, deck] = shippedTemplates();

  assert.equal(report.family, "report");
  assert.equal(report.page.sizeId, "a3");
  assert.equal(report.page.fitToPages, null, "tiles rather than squeezing");
  assert.equal(report.page.collapseToLevel, null, "every row");
  assert.equal(report.showBaseline, true);
  assert.equal(report.showLegend, true);

  assert.equal(deck.family, "presentation");
  assert.equal(deck.page.sizeId, "slide-16-9");
  assert.equal(deck.page.fitToPages, 1, "one slide");
  assert.equal(deck.page.collapseToLevel, 1, "collapsed to phases");
  assert.equal(deck.showLinks, false, "logic lines are noise on a board slide");
  assert.ok(deck.type.barLabel > report.type.barLabel, "larger type");
});

test("a template owns no data — only how to draw it", () => {
  // §12.5's central claim. If a template could hold rows, the artifact and the
  // programme could disagree, which is the entire failure it exists to prevent.
  const [report] = shippedTemplates();
  const keys = Object.keys(report);
  for (const forbidden of ["rows", "tasks", "sheet", "baselines", "data"]) {
    assert.ok(!keys.includes(forbidden), `a template must not carry ${forbidden}`);
  }
});

test("a custom template copies a shipped one without inheriting its identity", () => {
  const [, deck] = shippedTemplates();
  const mine = createTemplate("Client update — March", deck);
  assert.notEqual(mine.id, deck.id);
  assert.equal(mine.family, "custom");
  assert.equal(mine.page.sizeId, "slide-16-9", "but the look carries over");
  assert.equal(mine.name, "Client update — March");
});

test("every template carries its own filter, so one sheet yields many artifacts", () => {
  const t = createTemplate("Three-week look-ahead");
  assert.equal(typeof t.search, "string");
  assert.equal(t.curtain, null, "no emphasis window until one is set");
});

test("monochrome keeps the ROLES apart, not each colour faithful", () => {
  // Found by driving the app. Luma-mapping each colour on its own put `summary`
  // at #545454 and `critical` at #555555 — one level apart, on the variant whose
  // entire reason for existing is surviving a photocopier.
  const p = PaletteSchema.parse({ variant: "mono" });
  const resolved = resolvePalette(p);

  const grey = (c: string) => {
    const rgb = parseHex(c)!;
    assert.ok(rgb.r === rgb.g && rgb.g === rgb.b, `${c} is not a true grey`);
    return rgb.r;
  };
  const roles = {
    critical: grey(resolved.critical),
    bar: grey(resolved.bar),
    summary: grey(resolved.summary),
    baseline: grey(resolved.baseline),
  };
  // Every pair has to be tellable apart in print, not merely different numbers.
  const MIN_SEPARATION = 24;
  const entries = Object.entries(roles);
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const gap = Math.abs(entries[i][1] - entries[j][1]);
      assert.ok(
        gap >= MIN_SEPARATION,
        `${entries[i][0]} and ${entries[j][0]} are only ${gap} levels apart in mono`,
      );
    }
  }
  // Critical must be the most emphatic thing on a monochrome sheet.
  assert.ok(roles.critical < roles.bar, "critical should read darker than an ordinary bar");
});

test("⚠ a template band built the way the panel builds it carries real defaults", () => {
  // `OutputSettings` constructs a new template band through `PeriodBandSchema`
  // rather than by hand, so `colour` and `opacity` take their DECLARED defaults
  // instead of whatever that file guesses. A band with no colour draws nothing
  // and reads as the field not having been wired at all — which is exactly the
  // state `template.timescale.bands` was in until it was authored.
  const band = PeriodBandSchema.parse({ from: "2026-03-02", to: "2026-03-16", label: "Report window" });
  assert.equal(band.color, "#e8eef6", "a fresh band has no colour to draw with");
  assert.equal(band.opacity, 1);

  // And it survives a store/parse round trip on the template that holds it.
  const t = createTemplate("Bands");
  const stored = parseStoredTemplate(
    JSON.parse(JSON.stringify({ ...t, timescale: { ...t.timescale, bands: [band] } })),
  );
  assert.equal(stored?.timescale.bands.length, 1, "the template's own band did not persist");
  assert.deepEqual(stored?.timescale.bands[0], band);
});

// ---------------------------------------------------------------------------
// §12.7's variants over RICH fills — `sequence.palettes`' gap
// ---------------------------------------------------------------------------

/** Every channel of a true grey, or a failure naming the colour that is not one. */
function greyLevel(c: string): number {
  const rgb = parseHex(c);
  assert.ok(rgb, `${c} did not parse`);
  assert.ok(rgb.r === rgb.g && rgb.g === rgb.b, `${c} is not a true grey`);
  return rgb.r;
}

const GRADIENT: GradientFill = { kind: "gradient", from: "#c0392b", to: "#4b5563", angleDeg: 0 };
const HATCH: HatchFill = {
  kind: "hatch",
  color: "#c0392b",
  background: "#4b5563",
  angleDeg: 45,
  spacing: 4,
  weight: 1,
};

test("⚠ a rich fill is re-mapped by the variant, not left as authored", () => {
  // The `sequence.palettes` gap itself: a rule's gradient used to reach a
  // monochrome A3 in full colour, beside bars the variant had pulled to grey.
  const mono = variantFill(GRADIENT, "mono") as GradientFill;
  assert.notEqual(mono.from, GRADIENT.from, "the ramp's start survived the mono variant");
  assert.notEqual(mono.to, GRADIENT.to, "the ramp's end survived the mono variant");
  greyLevel(mono.from);
  greyLevel(mono.to);

  const hatch = variantFill(HATCH, "printSafe") as HatchFill;
  assert.notEqual(hatch.color, HATCH.color, "the hatch's ink survived the print-safe variant");
  assert.notEqual(hatch.background, HATCH.background, "the hatch's field survived it");
  const ink = parseHex(hatch.color)!;
  assert.ok(ink.r !== ink.g || ink.g !== ink.b, "print-safe must stay coloured");
});

test("⚠⚠ monochrome keeps a fill's two colours apart, or the mark disappears", () => {
  // #c0392b and #4b5563 have luma 84.7 and 83.8. Mapped independently they
  // resolve to the SAME grey — a hatch that vanishes on the one variant that
  // exists because hatching is what survives a photocopier.
  const MIN = 40;

  const hatch = variantFill(HATCH, "mono") as HatchFill;
  const inkGap = Math.abs(greyLevel(hatch.color) - greyLevel(hatch.background!));
  assert.ok(inkGap >= MIN, `a mono hatch's ink is only ${inkGap} levels off its field`);

  const grad = variantFill(GRADIENT, "mono") as GradientFill;
  const rampGap = Math.abs(greyLevel(grad.from) - greyLevel(grad.to));
  assert.ok(rampGap >= MIN, `a mono ramp spans only ${rampGap} levels`);
});

test("⚠ monochrome keeps the AUTHORED polarity — dark ink stays dark", () => {
  // Which end is darker is a decision somebody made. Mono removes the hue, not
  // the intent, and a ramp that reversed would read as a different bar.
  const darkFirst = variantFill(
    { kind: "gradient", from: "#111111", to: "#222222", angleDeg: 0 },
    "mono",
  ) as GradientFill;
  assert.ok(greyLevel(darkFirst.from) < greyLevel(darkFirst.to), "the ramp reversed");

  const lightFirst = variantFill(
    { kind: "gradient", from: "#eeeeee", to: "#dddddd", angleDeg: 0 },
    "mono",
  ) as GradientFill;
  assert.ok(greyLevel(lightFirst.from) > greyLevel(lightFirst.to), "the ramp reversed");
});

test("⚠ a pair pushed past black slides instead of clamping", () => {
  // Clamping each end at 0 would re-collapse exactly the two greys just pushed
  // apart, and a dark hatch on a black field is a real thing to author.
  const black = variantFill(
    { kind: "hatch", color: "#000000", background: "#050505", angleDeg: 45, spacing: 4, weight: 1 },
    "mono",
  ) as HatchFill;
  const a = greyLevel(black.color);
  const b = greyLevel(black.background!);
  assert.ok(Math.abs(a - b) >= 40, `clamped back together at ${a} and ${b}`);
  assert.ok(a >= 0 && b <= 255, "slid outside the representable range");

  const white = variantFill(
    { kind: "hatch", color: "#ffffff", background: "#fafafa", angleDeg: 45, spacing: 4, weight: 1 },
    "mono",
  ) as HatchFill;
  assert.ok(Math.abs(greyLevel(white.color) - greyLevel(white.background!)) >= 40);
});

test("⚠ a hatch with NO background maps its ink and invents nothing", () => {
  // The ink lands on whatever is underneath — a row band, a baseline bar, the
  // page — and there is no second colour here to hold it apart from.
  const fill: HatchFill = { kind: "hatch", color: "#c0392b", angleDeg: 45, spacing: 4, weight: 1 };
  const mono = variantFill(fill, "mono") as HatchFill;
  greyLevel(mono.color);
  assert.equal(mono.background, undefined, "a background was invented");
});

test("the `colour` variant returns the fill untouched", () => {
  assert.equal(variantFill(GRADIENT, "colour"), GRADIENT, "the identity variant rebuilt the fill");
  assert.equal(variantFill("#ff0000", "colour"), "#ff0000");
});

test("⚠ a colour that will not parse is left alone, never invented", () => {
  const fill: GradientFill = { kind: "gradient", from: "rebeccapurple", to: "#4b5563", angleDeg: 0 };
  const mono = variantFill(fill, "mono") as GradientFill;
  assert.equal(mono.from, "rebeccapurple", "an unreadable colour was replaced by a guess");
});

test("print-safe keeps hue, monochrome removes it", () => {
  const printSafe = resolvePalette(PaletteSchema.parse({ variant: "printSafe" }));
  const rgb = parseHex(printSafe.critical)!;
  assert.ok(rgb.r !== rgb.g || rgb.g !== rgb.b, "print-safe must stay coloured");
  const mono = resolvePalette(PaletteSchema.parse({ variant: "mono" }));
  const m = parseHex(mono.critical)!;
  assert.ok(m.r === m.g && m.g === m.b);
});

// ---------------------------------------------------------------------------
// The template schema's version, and the v1 → v2 migration
// ---------------------------------------------------------------------------

/**
 * ⚠ **The whole point of this migration is that NOTHING changes colour.**
 *
 * `bar.fill` spent version 1 written by the schema's default and read by no code
 * at all. Wiring it (which §12.5 wanted all along) would therefore have repainted
 * every template a user had ever saved, from the palette's `#2c6fb5` to the dead
 * default's `#00a2ff`, on the next open — a silent restyling of live deliverables,
 * which is exactly what §18.4 forbids. So a v1 template's `fill` is dropped.
 */
test("⚠ a v1 template's inert bar.fill is dropped, so nothing is repainted", () => {
  const stored = { id: "t1", name: "Old", bar: { fill: "#00a2ff" } };
  const t = parseStoredTemplate(stored);
  assert.equal(t.bar.fill, null, "the dead default survived and would repaint the bars");
  assert.equal(t.schemaVersion, TEMPLATE_SCHEMA_VERSION);
});

/**
 * ⚠ And the other half, which is what makes it safe rather than merely quiet: a
 * colour someone actually CHOSE must survive. The migration is keyed on the
 * version as well as the value, so from v2 on `#00a2ff` is an ordinary colour.
 */
test("⚠⚠ v2 → v3: a template that never chose a splitRatio keeps the OLD default", () => {
  // The default moved 0.35 → 0.55 because 0.35 showed nothing legible in the
  // grid. ⚠ A changed DEFAULT is the same hazard as a changed meaning: a stored
  // template that never set the field would silently re-flow on next open, which
  // is §18.4's "never pushed silently" broken by an improvement.
  const old = parseStoredTemplate({ id: "s1", name: "Old", schemaVersion: 2 });
  assert.equal(old.page.splitRatio, 0.35, "an existing template re-flowed on open");

  const fresh = createTemplate("New");
  assert.equal(fresh.page.splitRatio, 0.55, "a new template did not get the better ratio");
});

test("⚠ the split migration touches only an ABSENT field, never a chosen one", () => {
  // A value somebody set is a decision; only a default nobody chose is fair game.
  const chosen = parseStoredTemplate({ id: "s2", name: "Tuned", schemaVersion: 2, page: { splitRatio: 0.2 } });
  assert.equal(chosen.page.splitRatio, 0.2, "the migration overwrote an authored ratio");

  const deliberate35 = parseStoredTemplate({ id: "s3", name: "Same", schemaVersion: 2, page: { splitRatio: 0.35 } });
  assert.equal(deliberate35.page.splitRatio, 0.35);
});

test("⚠⚠ each migration step is bound to its OWN version, not to 'older than now'", () => {
  // The v1→v2 `bar.fill` step was gated only by the function's overall check,
  // which was the same thing while 2 was newest — and the moment 3 arrived it
  // started eating #00a2ff from v2 templates, where that colour IS a choice.
  const v2 = parseStoredTemplate({ id: "s4", name: "V2", schemaVersion: 2, bar: { fill: "#00a2ff" } });
  assert.equal(v2.bar.fill, "#00a2ff", "a later version re-ran an earlier migration");
  // …while a v1 template still has the inert default stripped.
  const v1 = parseStoredTemplate({ id: "s5", name: "V1", bar: { fill: "#00a2ff" } });
  assert.equal(v1.bar.fill, null, "the v1 step stopped working");
});

test("⚠ from v2 on, #00a2ff is a real choice and is left alone", () => {
  const stored = { id: "t2", name: "New", schemaVersion: 2, bar: { fill: "#00a2ff" } };
  const t = parseStoredTemplate(stored);
  assert.equal(t.bar.fill, "#00a2ff", "the migration ate a colour the author chose");
});

test("a v1 template that chose any OTHER colour keeps it", () => {
  // It could only have got there by hand-editing, which is legitimate — a
  // template is data (invariant 5) — so the migration must not be a blanket wipe.
  const t = parseStoredTemplate({ id: "t3", name: "Hand-edited", bar: { fill: "#ff0000" } });
  assert.equal(t.bar.fill, "#ff0000");
});

test("a template with no bar block at all migrates without inventing one", () => {
  const t = parseStoredTemplate({ id: "t4", name: "Bare" });
  assert.equal(t.bar.fill, null);
  assert.equal(t.schemaVersion, TEMPLATE_SCHEMA_VERSION);
});

/**
 * ⚠ Never throws, on the same rule the plotter follows: a template is data that
 * can be hand-edited, half-written or produced by a newer build, and a migration
 * that threw would take out every saved template at startup.
 */
test("⚠ the migration never throws on rubbish — it hands it back for the schema", () => {
  for (const junk of [null, undefined, 42, "a string", [], [1, 2], { bar: 7 }, { bar: [] }]) {
    assert.doesNotThrow(() => migrateTemplate(junk));
  }
  // A newer build's template is returned untouched rather than downgraded.
  const future = { id: "t5", name: "Future", schemaVersion: 99, bar: { fill: "#00a2ff" } };
  assert.deepEqual(migrateTemplate(future), future);
});

/**
 * ⛔⛔ **`schemaVersion: 99` ABOVE CANNOT SEE THIS GUARD, AND NEITHER CAN `2`.**
 * The comparison is `version >= TEMPLATE_SCHEMA_VERSION`, and the only version
 * at which `>=` and `>` part company is the CURRENT one: at 99 both return `raw`
 * untouched, at 2 both fall through and migrate. The file's two existing
 * fixtures sit either side of the one value that discriminates.
 *
 * ⛔⛔ **AND `deepEqual` CANNOT SEE IT AT ANY VERSION.** Falling through builds
 * `out = { ...t, schemaVersion: TEMPLATE_SCHEMA_VERSION }`, and every migration
 * step below is separately gated (`version < 2`, and so on), so at the current
 * version NONE of them fires. The mutant therefore returns a NEW OBJECT that is
 * deep-equal to the input, and `assert.deepEqual` passes under both readings.
 * The claim is that the input is handed BACK, so the assertion is REFERENCE
 * IDENTITY — `assert.equal` from `node:assert/strict` is `strictEqual`.
 *
 * ⚠⚠ **AND IT MUST BE THE TOP-LEVEL OBJECT.** `out` is a SHALLOW copy, so
 * `out.bar === raw.bar` holds under the mutant too. An identity assertion on any
 * NESTED member — `bar`, `page`, `timescale` — passes both ways and would look
 * exactly as strong as this one. Measured 2026-09-08.
 *
 * ▶▶ This row also ARMS `:613`: the equivalence filed there rests on this line
 * returning early, and until now nothing made that line's behaviour observable.
 */
test("⚠⚠ a template ALREADY at the current version is handed BACK, not rebuilt", () => {
  const current = { id: "t6", name: "Current", schemaVersion: TEMPLATE_SCHEMA_VERSION, bar: { fill: "#00a2ff" } };
  assert.equal(
    migrateTemplate(current),
    current,
    "a current-version template was REBUILT rather than returned — at this version `bar.fill` is a choice somebody made, and re-running the v1→v2 step would eat it",
  );
});

test("shipped templates are born at the current version", () => {
  for (const t of shippedTemplates()) {
    assert.equal(t.schemaVersion, TEMPLATE_SCHEMA_VERSION, `${t.name} was born stale`);
  }
});

test("§12.7's six shapes are all offered by the schema now", () => {
  const t = createTemplate("Shapes");
  for (const shape of ["rectangle", "rounded", "chevron", "hairline", "split", "banded"] as const) {
    t.bar.shape = shape;
    assert.equal(OutputTemplateSchema.parse(t).bar.shape, shape);
  }
});

test("contrastBand lightens a dark colour and darkens a light one", () => {
  const dark = contrastBand("#101010");
  const light = contrastBand("#f0f0f0");
  const luma = (hex: string) => {
    const [r, g, b] = rgbOf(hex);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  assert.ok(luma(dark) > luma("#101010"), "a dark bar's band did not lighten");
  assert.ok(luma(light) < luma("#f0f0f0"), "a light bar's band did not darken");
  // ⚠ Both must be VISIBLE, which is the reason the function exists at all.
  assert.ok(Math.abs(luma(dark) - luma("#101010")) > 20, "the band is invisible on a dark bar");
  assert.ok(Math.abs(luma(light) - luma("#f0f0f0")) > 20, "the band is invisible on a light bar");
});

/**
 * ⚠⚠ **`template.ts:716` IS AN EQUIVALENT MUTANT — proven by control.**
 * `Math.abs(gap) < MONO_MIN_SEPARATION` → `<=`. At exactly the separation the
 * mutant enters the block and recomputes `ya = mid - SEP/2`, `yb = mid + SEP/2`
 * — which is where the two lumas already were, because their gap was `SEP` and
 * `mid` is their mean. **The branch re-derives the values it was given.**
 */
