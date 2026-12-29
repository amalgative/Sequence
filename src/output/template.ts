/**
 * Output templates — `spec.md` §12.5–§12.12, `plan.md` A9.
 *
 * **The working view and the published artifact are different objects.** That is
 * the whole claim of §12, and the reason every firm currently rebuilds its
 * programme in a slide deck each month: the established desktop schedulers print the
 * screen with a page border around it, so anything presentable has to be made somewhere else,
 * by hand, from data that is stale before the deck is finished.
 *
 * A template owns page setup, the column selection, the timescale, bar styles,
 * the palette, typography and its own filter. **It owns no data.** From that one
 * property everything else follows:
 *
 * - one sheet yields the 40-page A3 working schedule, the one-page client
 *   summary and the 16:9 board slide, none of which can disagree;
 * - next month's report is this month's template re-run against a new data date,
 *   which is the entire monthly-reporting workflow;
 * - a template cannot write to the sheet, so changing how it looks never changes
 *   how you work.
 */

import { z } from "zod";
import { AnnotationSchema } from "./annotation";
import { PeriodBandSchema } from "../model/periodBand";
import { isSolidFill, type BarFill } from "../model/barFill";
import { BAR_SHAPES } from "../model/barShape";
import type { PageSizeId } from "../model/pageSize";

// ---------------------------------------------------------------------------
// Page sizes — §12.6
// ---------------------------------------------------------------------------

export interface PageSize {
  id: string;
  label: string;
  /** Millimetres, portrait. Landscape swaps them. */
  width: number;
  height: number;
  group: "iso" | "ansi" | "arch" | "screen";
}

/**
 * Slide sizes are in here on purpose (§12.6). "Presentation" nearly always means
 * a deck, and a Gantt that plots to a slide drops straight in instead of being
 * rebuilt — which is the specific manual step §12 exists to delete.
 */
export const PAGE_SIZES: PageSize[] = [
  { id: "a0", label: "A0", width: 841, height: 1189, group: "iso" },
  { id: "a1", label: "A1", width: 594, height: 841, group: "iso" },
  { id: "a2", label: "A2", width: 420, height: 594, group: "iso" },
  { id: "a3", label: "A3", width: 297, height: 420, group: "iso" },
  { id: "a4", label: "A4", width: 210, height: 297, group: "iso" },
  { id: "ansi-a", label: "ANSI A (Letter)", width: 216, height: 279, group: "ansi" },
  { id: "ansi-b", label: "ANSI B (Tabloid)", width: 279, height: 432, group: "ansi" },
  { id: "ansi-d", label: "ANSI D", width: 559, height: 864, group: "ansi" },
  { id: "arch-d", label: "ARCH D", width: 610, height: 914, group: "arch" },
  { id: "arch-e", label: "ARCH E", width: 914, height: 1219, group: "arch" },
  // The slide-deck applications' default widescreen slide is 254mm × 143mm **landscape**, so
  // ⚠ stored PORTRAIT here — 143 wide by 254 tall — like every other entry.
  // They were first entered the way a slide is quoted (254×143), and because
  // `pagePx` swaps for landscape, asking for a landscape 16:9 slide produced a
  // 143×254 PORTRAIT page: the one page size whose whole reason for existing is
  // that it drops into a deck came out the wrong way round.
  { id: "slide-16-9", label: "Slide 16:9", width: 143, height: 254, group: "screen" },
  { id: "slide-4-3", label: "Slide 4:3", width: 190, height: 254, group: "screen" },
];

export function pageSize(id: string): PageSize | undefined {
  return PAGE_SIZES.find((p) => p.id === id) ?? customPageSize(id);
}

/**
 * A page of any size, named `custom:<width>x<height>` in millimetres, portrait — what the Gantt
 * image (`output/ganttImage.ts`) plots onto, because an image is as wide as somebody asked and as
 * tall as its rows, and no paper size is either.
 *
 * ⚠ In MILLIMETRES like every entry above, so `pagePx` and the PDF's page box read it exactly as
 * they read A3 — nothing downstream learns that a custom size exists.
 */
const CUSTOM_SIZE = /^custom:(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/;

export function customSizeId(widthMm: number, heightMm: number): string {
  const r = (v: number) => Math.max(1, Math.round(v * 1000) / 1000);
  return `custom:${r(widthMm)}x${r(heightMm)}`;
}

function customPageSize(id: string): PageSize | undefined {
  const m = CUSTOM_SIZE.exec(id);
  if (!m) return undefined;
  const width = Number(m[1]);
  const height = Number(m[2]);
  if (!(width > 0) || !(height > 0)) return undefined;
  return { id, label: `${width} × ${height} mm`, width, height, group: "screen" };
}

const MM_PER_INCH = 25.4;

/** Page dimensions in pixels at a given DPI, honouring orientation. */
export function pagePx(
  size: PageSize,
  orientation: "portrait" | "landscape",
  dpi: number,
): { width: number; height: number } {
  const w = orientation === "landscape" ? size.height : size.width;
  const h = orientation === "landscape" ? size.width : size.height;
  return {
    width: Math.round((w / MM_PER_INCH) * dpi),
    height: Math.round((h / MM_PER_INCH) * dpi),
  };
}

// ---------------------------------------------------------------------------
// The template
// ---------------------------------------------------------------------------

export const PageSetupSchema = z
  .object({
    sizeId: z.string().default("a3"),
    orientation: z.enum(["portrait", "landscape"]).default("landscape"),
    /** Millimetres. */
    margin: z.number().default(12),
    /**
     * §12.6's bleed, in millimetres. **Default 0 — most plots are not trimmed.**
     *
     * ⚠ Bleed makes the SHEET bigger than the finished page, not the content
     * smaller: the background runs past the trim so that a cut landing a
     * millimetre off does not leave a white sliver down the edge. Trim marks are
     * drawn in the bleed to say where the finished page actually is.
     *
     * ⚠ Every page coordinate is therefore measured from the TRIM box, not the
     * sheet edge, which is what `bleedPx` on `PageLayout` carries.
     */
    bleed: z.number().default(0),
    /**
     * §12.6's safe area, in millimetres from the trim. **Default 0.**
     *
     * ⚠⚠ A CONSTRAINT, not decoration — nothing is drawn for it. It is the
     * printer's requirement ("keep anything that matters 5mm inside the cut"),
     * which is a different question from the margin the layout wants, and a
     * template has to be able to carry both. The effective inset is whichever is
     * larger, so a safe area smaller than the margin changes nothing and one
     * larger genuinely pushes the content in.
     */
    safeArea: z.number().default(0),
    dpi: z.number().default(150),
    /**
     * §12.6 — fit the programme to N pages wide, or fix the timescale and tile.
     * `fitToPages: 1` is the one-page summary; `null` tiles at `mmPerDay`.
     */
    fitToPages: z.number().nullable().default(1),
    /**
     * MILLIMETRES per day, not pixels.
     *
     * Pixels are meaningless on a page: at 150dpi an A3 is 2480px wide, so
     * "12 px per day" fits four months, and raising the DPI for a sharper plot
     * would silently fit MORE programme on the same sheet. A physical measure
     * makes DPI what it should be — resolution — and leaves the layout alone.
     * This is the screen's `pxPerDay` and the page's scale being different
     * quantities that happened to share a name.
     */
    mmPerDay: z.number().default(3),
    /**
     * 0 = timeline only (the presentation case), 1 = grid only.
     *
     * ⚠⚠ **0.55, raised from 0.35 on 2026-08-19, because 0.35 showed nothing
     * legible.** With the default column set the grid strip was too narrow for
     * any of it: dates read `202…`, headers `Dur…` and `Pred…`, money `12,0…`.
     * The flat text estimator had been hiding how bad it was by under-measuring
     * digits, and real advances made it visible. ⚠ Column widths are
     * PROPORTIONAL within this strip, so widening a column steals from its
     * neighbours — this ratio is the only thing that adds room.
     *
     * ⚠ The two shipped families set their own (0.42 and 0.28) and are
     * unaffected; this is the default a NEW custom template starts from.
     */
    splitRatio: z.number().min(0).max(1).default(0.55),
    /** Collapse to level N before drawing. `null` draws every row. */
    collapseToLevel: z.number().nullable().default(null),
  })
  .strict();

/**
 * §12.7 — a label slot. Four of them (left, right, inside, above), each bound to
 * any column, each able to be switched off. `"__name"` is the sheet's first
 * column whatever it is called, so a shipped template labels bars correctly on a
 * sheet whose name column was renamed.
 */
export const LabelSlotSchema = z
  .object({
    columnId: z.string().nullable().default(null),
    size: z.number().nullable().default(null),
    color: z.string().nullable().default(null),
  })
  .strict();

export const BarStyleSchema = z
  .object({
    /**
     * §12.6's necking — "a collapsed summary bar may render as a single span, or
     * as a necked bar showing the gaps where no child is active. The second is
     * honest and is the default; the first is prettier and is a setting."
     *
     * ⚠ **Default TRUE because the spec says so, and the reason is not
     * aesthetic**: a collapsed summary drawn as one unbroken span claims work
     * across months nobody is working, on the one view where the children are
     * hidden and cannot contradict it.
     *
     * ⚠ Draws differently ONLY when there is an idle stretch to show, and only
     * when the children are actually collapsed. A contiguous phase, or one whose
     * children are drawn beneath it, is what it always was.
     */
    neck: z.boolean().default(true),
    // ⚠ `BAR_SHAPES` — defined once in `model/barShape.ts`. Spelled out here
    // until 2026-08-28; a shape added there would have been undrawable in a
    // template and nothing would have said so.
    shape: z.enum(BAR_SHAPES).default("rectangle"),
    /**
     * The template's OWN bar colour — the fallback when nothing else decides.
     *
     * Order, and it is the order an author expects: a §3.5 rule beats
     * criticality, criticality beats the `fillBy` palette mapping, that beats
     * this, and this beats the palette's role default. So a template can state
     * "my bars are this colour" — which is §12.5's whole claim, that a page is
     * not obliged to look like the screen — without overriding the critical path
     * or a rule the author wrote deliberately.
     *
     * ⚠ **`null` means "inherit the palette", and that is why this is nullable.**
     * The field used to be `z.string().default("#00a2ff")` and was read by
     * NOTHING: a field finished at both ends with nothing in the middle, which is
     * this product's characteristic defect. Wiring it as-is would have repainted
     * every saved template from the palette's `#2c6fb5` to `#00a2ff` on next
     * open — §18.4's "never pushed silently", broken by a bug fix. See
     * `SCHEMA_VERSION` and `migrateTemplate` for how the old default is dropped.
     */
    fill: z.string().nullable().default(null),
    /**
     * The SECOND colour, used by the two shapes that need one: `split`'s lower
     * band and `banded`'s band.
     *
     * ⚠ **One field for both, not two.** The two shapes are mutually exclusive —
     * a bar is one shape — so a `fillSplit` and a `fillBand` would be two names
     * for "the other colour", each dead whenever the other was in use, and each a
     * candidate for the same never-read fate `fill` just came back from.
     *
     * `null` means "derive it": §12.7 says a split bar with only one binding
     * draws its lower band in the same fill at reduced emphasis rather than
     * empty, and a band with no second colour takes a contrasting tint of the
     * bar's own. Neither case may render as a gap — a half-drawn bar reads as a
     * rendering fault, not as a style.
     */
    fillAlt: z.string().nullable().default(null),
    fillBy: z.string().nullable().default(null),
    stroke: z.string().nullable().default(null),
    strokeWidth: z.number().default(1),
    dash: z.array(z.number()).default([]),
    /**
     * §12.7's "Stroke — colour, weight, dash array, **cap**".
     *
     * ⚠ It is visible mainly on a DASHED stroke, where round caps turn each
     * dash into a lozenge and square caps lengthen it by half a weight either
     * side. On a solid rectangle it changes only the corners. That is why it
     * belongs to the template and not to §3.5's rule list, which names fill,
     * stroke colour, weight, dash, height, opacity and label — and not cap.
     */
    cap: z.enum(["butt", "round", "square"]).default("butt"),
    /** Fraction of the row height. */
    height: z.number().default(0.55),
    /**
     * §12.7 — "Height, as a fixed value **or scaled from a numeric column**
     * (§3.5)", and §3.5's worked example: "Bar height scales with the Budget
     * column, normalized across the sheet."
     *
     * A column id, or `null` for the fixed `height` above. When set, `height`
     * becomes the height of the LARGEST value and `heightMin` the smallest.
     *
     * ⚠ Normalized over every plotted row, not per page: computing the extent
     * per page would draw the same task at two heights on a tiled plot, with
     * the scale silently changing at the match line.
     */
    heightBy: z.string().nullable().default(null),
    /**
     * The fraction the SMALLEST value gets when `heightBy` is set.
     *
     * ⚠ Not 0. A zero-height bar is not a small bar, it is an invisible task —
     * a row vanishing from a programme because it had the lowest budget is a
     * worse failure than any scaling error it could hide.
     */
    heightMin: z.number().min(0.02).default(0.2),
    opacity: z.number().default(1),
    progress: z.enum(["overlay", "hatch", "darken", "none"]).default("overlay"),
    baseline: z.enum(["beneath", "behind", "ghost", "none"]).default("beneath"),
    /** §12.7 — milestone and endpoint shapes. */
    milestoneShape: z
      .enum(["diamond", "triangle", "circle", "square", "flag"])
      .default("diamond"),
    /**
     * §12.7 — "A template may **inherit the sheet's screen formatting, override
     * it entirely, or layer on top of it** — stated explicitly per template,
     * because inheriting silently is how a client deliverable ends up carrying
     * the scheduler's private amber highlighting."
     *
     * ⚠ The spec's worry is not hypothetical and it grew: the sheet's §3.5 rules
     * now carry gradients, hatches and shapes, and §6.2's per-bar OVERRIDES flow
     * into output too. Without this switch a client A3 inherits every one of
     * them silently.
     *
     * - `inherit` — the sheet's formatting wins; the template's bar style is the
     *   base it falls back to. What every template did before this existed, so
     *   it is the default and nothing changes shape underneath anyone.
     * - `override` — the sheet's formatting is ignored ENTIRELY. The deliverable
     *   looks like the template says and nothing else.
     * - `layer` — both, template on top: its palette mapping (`fillBy`) and its
     *   own fill win, while the sheet's dash, height, shape and labels still
     *   come through. The case where a client pack recolours by contractor but
     *   keeps the scheduler's other conventions.
     */
    sheetFormatting: z.enum(["inherit", "override", "layer"]).default("inherit"),
    labels: z
      .object({
        left: LabelSlotSchema.default({}),
        right: LabelSlotSchema.default({ columnId: "__name" }),
        inside: LabelSlotSchema.default({}),
        above: LabelSlotSchema.default({}),
      })
      .strict()
      .default({}),
  })
  .strict();

/**
 * §12.8's period band.
 *
 * ⚠ **The model moved to `model/periodBand.ts` and the SHEET now owns the list**
 * that both the Gantt and output draw — §6.2 wants the same bands on screen, and
 * two lists meaning "where Phase 2 runs" drift apart. Re-exported here so the
 * output vocabulary still reads whole; see that file for the reasoning.
 */
export { PeriodBandSchema, type PeriodBand } from "../model/periodBand";

/**
 * §12.8 — up to three tiers, each with its own unit, format and alignment.
 *
 * Deliberately NOT the screen's auto-chosen pair: a client who thinks in
 * contract weeks should be handed "Week 34", and no density heuristic can
 * produce that. See `scale.ts` for why this is a separate module.
 */
export const TimescaleSchema = z
  .object({
    tiers: z
      .array(
        z
          .object({
            unit: z
              .enum(["day", "week", "month", "quarter", "year", "fiscalYear", "projectWeek"])
              .default("month"),
            format: z.string().optional(),
            align: z.enum(["start", "middle", "end"]).default("start"),
          })
          .strict(),
      )
      .max(3)
      .default([{ unit: "month", align: "start" }, { unit: "week", align: "start" }]),
    /** 1–12. July is the common UK construction default. */
    fiscalYearStartMonth: z.number().min(1).max(12).default(7),
    /**
     * ⚠ Bands that are ADDITIONAL to the sheet's own (`Sheet.periodBands`), not
     * a replacement for them. For genuinely presentational bands — the window a
     * particular report covers, say — which have no business on the working
     * timeline. The plotter draws the sheet's first, then these.
     */
    bands: z.array(PeriodBandSchema).default([]),
  })
  .strict();

export const TypographySchema = z
  .object({
    family: z.string().default("system-ui, -apple-system, sans-serif"),
    title: z.number().default(18),
    subtitle: z.number().default(10),
    columnHeader: z.number().default(9),
    cell: z.number().default(9),
    summaryRow: z.number().default(9),
    barLabel: z.number().default(9),
    milestoneLabel: z.number().default(9),
    timescale: z.number().default(9),
    legend: z.number().default(8),
    footnote: z.number().default(7),
    /**
     * §12.7's column header angle, 0–90 degrees, as the TEMPLATE's default.
     *
     * ⚠ A column may override it (`Column.headerAngle`), which is where a
     * per-column value has to live for the screen to see it too. Any value in
     * the range is legal — §12.7 refuses to fix a set, because a header tuned to
     * exactly fill its band is a legitimate thing to want.
     */
    columnHeaderAngle: z.number().min(0).max(90).default(0),
    /**
     * §12.7 — where a header sits across its column.
     *
     * ⚠ OPTIONAL, because the sensible default depends on the ANGLE: a level
     * header starts at the leading edge, a rotated one is centred. Absent means
     * "whichever suits the angle"; a value means the author chose.
     */
    columnHeaderAlign: z.enum(["start", "middle", "end"]).optional(),
    /** §12.7 — row banding, and the grid line weight that goes with it. */
    rowBanding: z.boolean().default(false),
    gridLineWidth: z.number().default(0.5),
    /** Summary rows read as structure, not as louder tasks. */
    summaryBold: z.boolean().default(true),
  })
  .strict();

export const PaletteSchema = z
  .object({
    background: z.string().default("#ffffff"),
    text: z.string().default("#1a1c20"),
    dim: z.string().default("#6b7280"),
    grid: z.string().default("#d8dbe0"),
    critical: z.string().default("#c0392b"),
    bar: z.string().default("#2c6fb5"),
    summary: z.string().default("#4b5563"),
    baseline: z.string().default("#9aa0ab"),
    nonWorking: z.string().default("#f2f3f5"),
    /**
     * §12.7 — a mapping from data to colour. Change the palette and every output
     * re-skins; nothing is painted per bar.
     */
    byValue: z.record(z.string()).default({}),
    /**
     * §12.7 — "the A3 that goes in the monthly report is very often
     * photocopied". `printSafe` lightens tints so they survive toner; `mono`
     * removes hue entirely. Applied by `resolvePalette`, never by editing the
     * colours, so switching back is lossless.
     */
    variant: z.enum(["colour", "printSafe", "mono"]).default("colour"),
  })
  .strict();

/**
 * The template schema's version. Bumped when a change would make an OLD stored
 * template MEAN something different under the new code — never for a field that
 * is merely added, since an absent field takes its default and means what it
 * always did.
 *
 * ⚠ This is the same discipline the family already applies to the vendored wire
 * schemas in the Server repo (`SCHEMA_VERSION`,
 * `SHEET_SCHEMA_VERSION`): bump when the MEANING changes, not when the shape
 * grows. A template is data (invariant 5), it is persisted, and until now it had
 * no way to say which build wrote it.
 *
 * **2** — `bar.fill` became meaningful. Under version 1 it was written by the
 * schema default and read by nothing, so a stored `#00a2ff` is not a choice
 * anybody made; under 2 it is honoured. `migrateTemplate` drops it.
 *
 * **3** — `page.splitRatio`'s DEFAULT moved from 0.35 to 0.55. ⚠⚠ A changed
 * default is the same hazard as a changed meaning: a template that never set the
 * field would silently re-flow on next open, which is §18.4's "never pushed
 * silently" broken by an improvement rather than by a bug. `migrateTemplate`
 * pins the old default onto anything written before 3, so an existing template
 * plots exactly as it did and only NEW ones get the better ratio.
 */
export const TEMPLATE_SCHEMA_VERSION = 3;

export const OutputTemplateSchema = z
  .object({
    id: z.string(),
    name: z.string().min(1),
    /**
     * Which build's rules this template was written under. Absent means 1 — every
     * template stored before versioning existed.
     */
    schemaVersion: z.number().int().min(1).default(1),
    /** §12.12 — which of the two shipped families this came from. */
    family: z.enum(["report", "presentation", "custom"]).default("custom"),
    page: PageSetupSchema.default({}),
    palette: PaletteSchema.default({}),
    type: TypographySchema.default({}),
    bar: BarStyleSchema.default({}),
    timescale: TimescaleSchema.default({}),
    /**
     * §12.9 — the persistent layer placed on the page rather than derived from
     * data. On the TEMPLATE, not the sheet: that is what makes next month's
     * report a re-run rather than a rebuild.
     */
    annotations: z.array(AnnotationSchema).default([]),
    /** Column ids to print. Empty means every visible column. */
    columnIds: z.array(z.string()).default([]),
    /** The template's OWN filter, so one sheet yields many artifacts (§12.5). */
    search: z.string().default(""),
    title: z.string().default(""),
    subtitle: z.string().default(""),
    /**
     * §12.8 — grey everything outside this window (`curtain`), or grey
     * everything *inside* it (`highlight`, the inverse). This is what turns a
     * 400-row programme into a slide about the next six weeks without producing
     * a second schedule that will disagree with the first.
     */
    curtain: z
      .object({
        from: z.string(),
        to: z.string(),
        mode: z.enum(["curtain", "highlight"]).default("curtain"),
      })
      .nullable()
      .default(null),
    showLinks: z.boolean().default(true),
    showBaseline: z.boolean().default(true),
    showNonWorking: z.boolean().default(true),
    showDataDate: z.boolean().default(true),
    showToday: z.boolean().default(false),
    showMedia: z.boolean().default(true),
    mediaScale: z.number().min(0.5).max(2.5).default(1),
    /**
     * §12.8's progress line, drawn through the rows from the data date.
     *
     * ⚠ **Defaults to OFF, unlike the data-date line.** A progress line is a
     * reporting statement — it says who is behind — and §12.5's whole point is
     * that a published artifact is not the working view. Turning it on for every
     * existing template would put that statement on client A3s nobody chose to
     * put it on. `showToday` defaults off for the same reason.
     *
     * ⚠ It draws nothing without a data date, and nothing when the data date
     * falls outside the page's own window — the rule `dateLine` already follows,
     * because a line pinned to a page edge confidently points at the wrong day.
     */
    showProgressLine: z.boolean().default(false),
    /**
     * §12.6 — "Tiled output carries match lines, page coordinates and an index
     * sheet." The first two shipped with the paginator; this is the third.
     *
     * ⚠ **Defaults ON, and draws NOTHING unless the plot is actually tiled.** A
     * one-page plot has nothing to index, and a sheet in front of it saying
     * "page 1 of 1" is a printing cost and no information.
     *
     * ⚠ No `TEMPLATE_SCHEMA_VERSION` bump. That is reserved for a change that
     * makes an OLD STORED VALUE mean something different — `bar.fill`'s case.
     * Nothing stored changes meaning here: a field is added, absent takes its
     * default, and the default is what §12.6 says tiled output carries.
     */
    showIndexSheet: z.boolean().default(true),
    showLegend: z.boolean().default(true),
    legendPosition: z.enum(["bottom", "top"]).default("bottom"),
    /** §12.11 — the provenance strip. Off only for a deliberately clean slide. */
    showTitleBlock: z.boolean().default(true),
    /** Optional safe QR review link stamp on the right side of the title block. */
    showQrReviewLink: z.boolean().default(false),
    titleBlockPosition: z.enum(["top", "bottom"]).default("top"),
    /**
     * §12.11's layout designer — the legend BAND's height in millimetres, or
     * `null` to size it from the legend type as it always has.
     *
     * ⚠⚠ **A BAND, not a floating box.** The legend reserves space: `bodyH` is
     * the content box less the header, this and the footer, so growing it
     * shortens the plot rather than covering it. That is the ruling
     * (2026-08-20) and it is why nothing here is an x/y — a docked band has one
     * degree of freedom and offering two would invite a legend halfway off the
     * sheet with no way to say what that meant.
     *
     * ⚠ Millimetres, like every other physical measurement in §12 — a height in
     * pixels means a different band at a different DPI, on the one object whose
     * whole point is that it prints at a known size.
     *
     * ⚠ `null` is the default and reproduces the derived height EXACTLY, so no
     * stored template plots differently for the field existing. Its writer is
     * the drag handle on the band's own edge, and the number beside it.
     */
    legendHeightMm: z.number().min(0).nullable().default(null),
    /**
     * §12.11 — the title block BAND's height in millimetres, or `null` to size
     * it from the title and subtitle type. See `legendHeightMm`; the same
     * reasoning applies, and the same `null` default.
     *
     * ⚠ The title band sits ABOVE the content box — `contentY` is
     * `bleed + margin + titleHeight` — so growing it moves everything down
     * rather than overlapping anything. It is the one band outside the box that
     * annotations are clamped to.
     */
    titleBlockHeightMm: z.number().min(0).nullable().default(null),
  })
  .strict();

export type OutputTemplate = z.infer<typeof OutputTemplateSchema>;

/**
 * The legacy default of `bar.fill`, from the years it was written by the schema
 * and read by nothing.
 *
 * ⚠ Not a colour anybody chose. There was never a control that wrote this field,
 * and never any code that drew with it, so its presence in a stored template is
 * evidence of the schema's default and of nothing else. That is what makes
 * dropping it safe, and it is the reason the migration is keyed on the VERSION as
 * well as the value: from version 2 on, `#00a2ff` may be a real choice, and this
 * must never touch it again.
 */

/** The `splitRatio` default before v3. Pinned onto anything written under v2. */
const LEGACY_SPLIT_RATIO = 0.35;
const LEGACY_UNUSED_BAR_FILL = "#00a2ff";

/**
 * Bring a stored template up to {@link TEMPLATE_SCHEMA_VERSION} before parsing.
 *
 * ⚠ **Runs on the RAW value, before the schema fills in defaults.** After parse
 * there is no way to tell "the author chose `#00a2ff`" from "the schema supplied
 * `#00a2ff`", and the whole safety of this migration rests on that distinction.
 *
 * ⚠ **Never throws, and never rejects.** A template is data that can be
 * hand-edited, half-written, or produced by a newer build; the plotter's own rule
 * is that it never throws on a template, and a migration that did would take out
 * every saved template at startup. Anything it does not recognise it returns
 * untouched for the schema to deal with.
 */
export function migrateTemplate(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return raw;
  const t = raw as Record<string, unknown>;
  const version = typeof t.schemaVersion === "number" ? t.schemaVersion : 1;
  if (version >= TEMPLATE_SCHEMA_VERSION) return raw;

  const out: Record<string, unknown> = { ...t, schemaVersion: TEMPLATE_SCHEMA_VERSION };
  /**
   * v1 → v2: `bar.fill` becomes meaningful, so the old inert default must go —
   * otherwise honouring the field repaints every saved template on next open.
   *
   * ⚠⚠ **GATED ON `version < 2`, not on "older than current".** It was gated only
   * by the function's overall version check, which was the same thing while 2 was
   * the newest — and the moment 3 arrived it began eating `#00a2ff` from v2
   * templates, where that colour IS a choice somebody made. Caught by the test
   * written for exactly that. **Every migration step gets its own bound**, or
   * each new version silently re-runs all the old ones.
   */
  if (version < 2 && typeof out.bar === "object" && out.bar !== null && !Array.isArray(out.bar)) {
    const bar = out.bar as Record<string, unknown>;
    if (bar.fill === LEGACY_UNUSED_BAR_FILL) out.bar = { ...bar, fill: null };
  }
  /**
   * v2 → v3: `splitRatio`'s default moved 0.35 → 0.55, so a template that never
   * set it is pinned to the old value.
   *
   * ⚠ Only when the field is ABSENT. A template that stored 0.35 deliberately
   * gets the same number either way, and one that stored anything else is
   * untouched — the migration is about a default nobody chose, never about a
   * value somebody did.
   */
  if (version < 3) {
    const page =
      typeof out.page === "object" && out.page !== null && !Array.isArray(out.page)
        ? (out.page as Record<string, unknown>)
        : {};
    if (page.splitRatio === undefined) out.page = { ...page, splitRatio: LEGACY_SPLIT_RATIO };
  }
  return out;
}

/**
 * Parse a stored template, migrating it first.
 *
 * The one entry point anything loading a template from disk should use, so a
 * caller cannot skip the migration by reaching for `OutputTemplateSchema.parse`.
 */
export function parseStoredTemplate(raw: unknown): OutputTemplate {
  return OutputTemplateSchema.parse(migrateTemplate(raw));
}

export type PageSetup = z.infer<typeof PageSetupSchema>;
export type Palette = z.infer<typeof PaletteSchema>;
export type BarStyle = z.infer<typeof BarStyleSchema>;
export type Typography = z.infer<typeof TypographySchema>;

// ---------------------------------------------------------------------------
// Palette variants — §12.7
// ---------------------------------------------------------------------------

/** `#rgb` / `#rrggbb` → components. Anything else comes back null, uninterpreted. */
export function parseHex(color: string): { r: number; g: number; b: number } | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return null;
  const h = m[1];
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

function toHex({ r, g, b }: { r: number; g: number; b: number }): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

/**
 * Rec. 709 luma. The weights are not decorative: an equal-weight average turns
 * saturated red and saturated green into the *same* grey, so a monochrome plot
 * would render critical bars indistinguishable from ordinary ones — precisely
 * the distinction the photocopy needs to survive.
 */
function luma({ r, g, b }: { r: number; g: number; b: number }): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function applyVariant(color: string, variant: Palette["variant"]): string {
  if (variant === "colour") return color;
  const rgb = parseHex(color);
  if (!rgb) return color;
  if (variant === "mono") {
    const y = luma(rgb);
    return toHex({ r: y, g: y, b: y });
  }
  // printSafe: keep the hue, pull everything toward white so a tint that reads
  // as a solid block on screen still shows the text over it on toner.
  const mix = 0.35;
  return toHex({
    r: rgb.r + (255 - rgb.r) * mix,
    g: rgb.g + (255 - rgb.g) * mix,
    b: rgb.b + (255 - rgb.b) * mix,
  });
}

/**
 * The smallest deliberate step in `MONO_ROLES` below (`#8c` to `#b4`).
 *
 * ⚠ Taken from that table rather than invented: those four greys were chosen by
 * looking at a photocopy, so the distance they proved is the distance any other
 * pair of greys on the same sheet has to keep.
 */
const MONO_MIN_SEPARATION = 40;

/**
 * Two greys that are still tellable apart, from two colours that may not be.
 *
 * ⚠ **The authored polarity is kept.** Which end of a ramp is darker, and
 * whether a hatch is dark ink on a light field or the reverse, is a decision
 * somebody made; monochrome removes the hue, not the intent. A tie has no
 * polarity left to keep, so the first goes dark and that is stated rather than
 * left to `Math.sign(0)`.
 *
 * ⚠ Returns the pair UNTOUCHED when either colour will not parse, matching
 * `applyVariant`: a colour we cannot read is a colour we must not invent.
 */
function separatedGreys(a: string, b: string): [string, string] {
  const ra = parseHex(a);
  const rb = parseHex(b);
  if (!ra || !rb) return [applyVariant(a, "mono"), applyVariant(b, "mono")];
  let ya = luma(ra);
  let yb = luma(rb);
  const gap = yb - ya;
  if (Math.abs(gap) < MONO_MIN_SEPARATION) {
    const mid = (ya + yb) / 2;
    const sign = gap === 0 ? 1 : Math.sign(gap);
    ya = mid - (sign * MONO_MIN_SEPARATION) / 2;
    yb = mid + (sign * MONO_MIN_SEPARATION) / 2;
    // Slide the PAIR back inside the range rather than clamping each end, which
    // would re-collapse exactly the two greys just pushed apart. A dark hatch on
    // a black field is the case: both map near 0, and clamping puts them back.
    const low = Math.min(ya, yb);
    const high = Math.max(ya, yb);
    if (low < 0) {
      ya -= low;
      yb -= low;
    } else if (high > 255) {
      ya -= high - 255;
      yb -= high - 255;
    }
  }
  return [toHex({ r: ya, g: ya, b: ya }), toHex({ r: yb, g: yb, b: yb })];
}

/**
 * A §12.7 fill mapped through the palette's print variant — the rich fills
 * included, not solids alone.
 *
 * ⚠⚠ **Rich fills used to pass through UNCHANGED**, and that was the whole of
 * the `sequence.palettes` gap: a §3.5 rule saying "Zone B → amber gradient" landed
 * on a monochrome A3 in full amber, beside bars the same variant had just pulled
 * to grey. The half-applied variant was harder to read than either extreme,
 * because the bars it missed became the loudest thing on a sheet whose point is
 * that nothing shouts.
 *
 * ⚠ **Monochrome protects the fill's INTERNAL contrast**, for the reason
 * `MONO_ROLES` exists one level up. Luma-mapping a hatch's ink and its
 * background independently is faithful to each and useless together: a
 * `#c0392b` hatch on a `#4b5563` field has luma 84.7 and 83.8, so both resolve
 * to the same grey and the hatch *disappears* — on the variant that exists
 * because hatching is what survives a photocopier. Hue is what is being removed;
 * the mark is not.
 *
 * ⚠ **`printSafe` maps each colour independently and deliberately.** It keeps
 * hue, so two colours that differ still differ; there is nothing to protect. It
 * does compress the luma distance between them by 35%, which is a real loss and
 * is written down in `RELEASE.md` rather than corrected here — pulling a pair
 * apart while claiming to preserve their tints would be a different feature.
 */
export function variantFill(fill: BarFill, variant: Palette["variant"]): BarFill {
  if (variant === "colour") return fill;
  if (isSolidFill(fill)) return applyVariant(fill, variant);

  if (fill.kind === "gradient") {
    if (variant !== "mono") {
      return { ...fill, from: applyVariant(fill.from, variant), to: applyVariant(fill.to, variant) };
    }
    const [from, to] = separatedGreys(fill.from, fill.to);
    return { ...fill, from, to };
  }

  // Hatch and pattern. ⚠ With no background the ink lands on whatever is
  // underneath — a row band, a baseline bar, the page — and there is no second
  // colour here to hold it apart from. Mapping the ink alone is all this can
  // honestly do.
  if (fill.background === undefined) return { ...fill, color: applyVariant(fill.color, variant) };
  if (variant !== "mono") {
    return {
      ...fill,
      color: applyVariant(fill.color, variant),
      background: applyVariant(fill.background, variant),
    };
  }
  const [color, background] = separatedGreys(fill.color, fill.background);
  return { ...fill, color, background };
}

/**
 * Monochrome greys for the roles that must stay apart on a photocopy.
 *
 * ⚠ **Monochrome does NOT luma-map each colour independently**, and that is the
 * whole point. Luma-mapping is faithful to each colour in isolation and useless
 * in aggregate: the shipped palette's `summary` (#4b5563) and `critical`
 * (#c0392b) have luma 83.8 and 84.7, so they resolved to #545454 and #555555 —
 * one level apart, indistinguishable, on the exact variant that exists so the
 * monthly A3 survives a photocopier.
 *
 * With hue gone there is nothing left to be faithful *to*. What has to survive
 * is the distinction between roles, so the roles get a deliberate spread.
 */
const MONO_ROLES = {
  critical: "#1c1c1c",
  bar: "#5a5a5a",
  summary: "#8c8c8c",
  baseline: "#b4b4b4",
  dim: "#6e6e6e",
  grid: "#c8c8c8",
  nonWorking: "#f0f0f0",
} as const;

/**
 * The palette as it should actually be drawn.
 *
 * Background and text are left alone in every variant: lightening the page white
 * does nothing, and a "print-safe" body text that is 35% paler is less legible
 * on paper, not more.
 */
export function resolvePalette(p: Palette): Palette {
  if (p.variant === "colour") return p;
  if (p.variant === "mono") {
    return {
      ...p,
      ...MONO_ROLES,
      // Data-driven fills have no fixed role, so they keep the luma mapping —
      // there is no semantic ordering to spread them along.
      byValue: Object.fromEntries(
        Object.entries(p.byValue).map(([k, c]) => [k, applyVariant(c, "mono")]),
      ),
    };
  }
  const v = (c: string) => applyVariant(c, p.variant);
  return {
    ...p,
    dim: v(p.dim),
    grid: v(p.grid),
    critical: v(p.critical),
    bar: v(p.bar),
    summary: v(p.summary),
    baseline: v(p.baseline),
    nonWorking: v(p.nonWorking),
    byValue: Object.fromEntries(Object.entries(p.byValue).map(([k, c]) => [k, v(c)])),
  };
}

/**
 * §12.12's two families.
 *
 * They pull in opposite directions and most users will only ever adjust a
 * shipped one, so the defaults have to be *right* rather than neutral.
 */
export function shippedTemplates(): OutputTemplate[] {
  return [
    OutputTemplateSchema.parse({
      // ⚠ Born at the CURRENT version. A template this build wrote must not claim
      // to be a v1 one, or `migrateTemplate` would be handed a template it has no
      // business touching — today that is harmless, and the next migration it
      // would silently corrupt.
      schemaVersion: TEMPLATE_SCHEMA_VERSION,
      id: "tpl_report",
      name: "Report — monthly pack",
      family: "report",
      // Every row, full column set, small type, print-safe, tiled across A3.
      page: { sizeId: "a3", orientation: "landscape", fitToPages: null, mmPerDay: 3, splitRatio: 0.42 },
      // ⚠ `summaryRow` tracks `cell` deliberately. It defaults to 9pt, and
      // leaving it there against an 8pt cell made the summary's dates render
      // wider than columns sized for 8pt — they truncated to "2026-01-…" on a
      // row where the date is the whole point. Weight, not size, is what marks
      // a summary in the report family.
      type: {
        title: 14,
        columnHeader: 8,
        cell: 8,
        summaryRow: 8,
        barLabel: 8,
        timescale: 8,
        rowBanding: true,
      },
      bar: { height: 0.45, progress: "hatch", baseline: "beneath" },
      // Print-safe, because §12.12 says this is the one that gets photocopied.
      palette: { variant: "printSafe" },
      timescale: {
        tiers: [
          { unit: "month", format: "mmm-yyyy", align: "start" },
          { unit: "week", format: "iso", align: "start" },
        ],
      },
      showLegend: true,
      showBaseline: true,
      showTitleBlock: true,
    }),
    OutputTemplateSchema.parse({
      schemaVersion: TEMPLATE_SCHEMA_VERSION,
      id: "tpl_presentation",
      name: "Presentation — board slide",
      family: "presentation",
      // Collapsed to phases, no columns, large type, one 16:9 slide.
      page: {
        sizeId: "slide-16-9",
        orientation: "landscape",
        fitToPages: 1,
        splitRatio: 0.28,
        collapseToLevel: 1,
        margin: 8,
      },
      type: { title: 20, columnHeader: 10, cell: 11, summaryRow: 11, barLabel: 11, timescale: 10, milestoneLabel: 11 },
      bar: { height: 0.62, shape: "rounded", progress: "overlay", baseline: "none" },
      palette: { bar: "#2c6fb5", critical: "#c0392b" },
      // Quarters over months: a board reads a year at a glance, not ISO weeks.
      timescale: {
        tiers: [
          { unit: "quarter", format: "q-yyyy", align: "middle" },
          { unit: "month", format: "mmm", align: "middle" },
        ],
      },
      // §12.12: "few or no columns". Eight columns squeezed into 28% of a slide
      // rendered as "Ta…" and "Su…" — a column strip too narrow to read is worse
      // than none, because it still costs the timeline the width.
      columnIds: ["__name"],
      showLinks: false,
      showBaseline: false,
      showLegend: false,
      showTitleBlock: false,
    }),
  ];
}

/**
 * §12.12's shipped families are a fixed reference point — "it is the thing your
 * own is compared against" — so adjusting one means duplicating it first, which
 * is exactly what §12.5 calls "duplicable".
 *
 * ⚠ **One answer, not two.** `OutputSettings` computed this inline as
 * `t.family !== "custom"` and greyed its controls on it. `output.setTemplate`
 * has to enforce the identical rule or the panel and the action disagree about
 * what is editable — and the action, being the one an agent reaches, would be
 * the one that quietly rewrote a reference template.
 */
export function isTemplateLocked(t: OutputTemplate): boolean {
  return t.family !== "custom";
}

/** The value at `path`, or undefined. Used to report what a change replaced. */
export function readTemplatePath(t: OutputTemplate, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => {
    if (acc === null || typeof acc !== "object") return undefined;
    return (acc as Record<string, unknown>)[key];
  }, t);
}

/**
 * A copy of `t` with `path` set, or `null` if the path does not lead anywhere.
 *
 * ⚠ Only the INTERMEDIATE keys are checked here. A bogus final key is left for
 * `OutputTemplateSchema` to reject, and it does: the schema is `.strict()` and
 * carries no `.catch()` anywhere, so unlike `UserSettings` it genuinely
 * validates rather than silently substituting. That is why §12 needs no
 * declaration tree of its own — the schema already is one.
 */
export function writeTemplatePath(
  t: OutputTemplate,
  path: string,
  value: unknown,
): OutputTemplate | null {
  const keys = path.split(".");
  if (keys.some((k) => k === "")) return null;
  const clone = structuredClone(t) as unknown as Record<string, unknown>;
  let node: Record<string, unknown> = clone;

  for (const key of keys.slice(0, -1)) {
    const next = node[key];
    if (next === null || typeof next !== "object") return null;
    node = next as Record<string, unknown>;
  }

  const last = keys[keys.length - 1];
  /**
   * ⚠ **Arrays are addressed by index, and an out-of-range one is REFUSED.**
   * §12.8's three timescale tiers are `timescale.tiers[]`, so refusing arrays
   * outright — which this did at first — left the panel's most-used control
   * unreachable by name, the exact gap this action exists to close. But a bare
   * assignment to `tiers.5` on a two-element array creates HOLES: `[a, b, empty
   * ×3, x]`, which the schema would then reject somewhere unrelated with a
   * message about the wrong tier. Refusing the index is the honest answer.
   */
  if (Array.isArray(node)) {
    const i = Number(last);
    if (!Number.isInteger(i) || i < 0 || i >= node.length) return null;
  }
  node[last] = value;
  return clone as unknown as OutputTemplate;
}

export function createTemplate(name: string, from?: OutputTemplate, pageSizeId?: PageSizeId): OutputTemplate {
  return OutputTemplateSchema.parse({
    ...(from ?? {}),
    ...(!from && pageSizeId ? { page: { sizeId: pageSizeId } } : {}),
    // After the spread, so duplicating an OLD template produces a CURRENT one.
    // A copy inherits the original's fields, not its version — the copy is being
    // written now, by this build, and its `bar.fill` has already been migrated.
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    id: `tpl_${crypto.randomUUID().replace(/-/g, "").slice(0, 18)}`,
    name,
    family: "custom",
  });
}
