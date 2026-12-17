/**
 * The annotation MODEL — `spec.md` §12.9's anchors and annotations, as data.
 *
 * ⚠⚠ **Moved here from `output/annotation.ts` on 2026-09-23, and moved WHOLE.** §6.5's Milestone
 * Map carries annotations too, and a map is saved on the SHEET — `model/milestoneMap.ts` — while
 * `model` may import nothing above it (`architecture.test.ts`). The schemas are vocabulary with no
 * dependency but zod, which is `plan.md` §5's own definition of what lives in `model/`; the
 * RESOLUTION and DRAWING stay in `output/annotation.ts`, which re-exports every name below so no
 * importer had to change. ⚠ A second, map-only annotation schema was the alternative, and two
 * copies of one shape is the defect this repo has paid for most often.
 *
 * Everything below this header is the original text, unchanged.
 */

import { z } from "zod";

// ---------------------------------------------------------------------------
// Anchors — §12.9
// ---------------------------------------------------------------------------

/**
 * Where an annotation is pinned.
 *
 * ⚠ **A page anchor is a FRACTION of the content box, not millimetres.** A
 * template's page size is a field someone changes — the same template plots to
 * A3 and to a 16:9 slide — and a logo pinned at "260mm from the left" leaves the
 * page the moment it becomes a slide. A fraction survives the change, which is
 * what "templates are workspace assets" in §12.5 requires.
 *
 * Row and date anchors are the ones that make §12.9 worth having: they move when
 * their target moves, so next month's re-run puts the callout back on the
 * milestone rather than back on the coordinates the milestone used to occupy.
 */
export const AnchorSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("page"),
      /** 0–1 across the content box. */
      x: z.number(),
      y: z.number(),
      /**
       * §12.11 — which sheet this appears on, 1-based, or `null` for every one.
       *
       * ⚠⚠ **A page anchor has ALWAYS drawn on every page**, because it is a
       * fraction of a content box and every tile has one. On a six-tile A3 the
       * same callout appears six times, which is right for a title block or a
       * revision stamp and wrong for a note about what is happening on sheet 3.
       * Nothing could say which was meant, so this says it.
       *
       * ⚠ `null` is the default and reproduces the old behaviour exactly — an
       * existing template must not change what it plots because a field was
       * added underneath it.
       *
       * ⚠ Only the PAGE kind has this. A row anchor is already confined to the
       * pages its row appears on and a date anchor to the pages its date falls
       * on; giving them a second, contradictable answer to the same question is
       * how an annotation comes to be filtered out twice for different reasons.
       */
      onPage: z.number().int().min(1).nullable().default(null),
    })
    .strict(),
  z
    .object({
      kind: z.literal("row"),
      rowId: z.string(),
      /** Millimetres from the row's bar start / vertical middle. */
      dx: z.number().default(0),
      dy: z.number().default(0),
    })
    .strict(),
  z
    .object({
      kind: z.literal("date"),
      date: z.string(),
      /** 0–1 down the plot body. */
      y: z.number().default(0.5),
      dx: z.number().default(0),
    })
    .strict(),
]);

export type Anchor = z.infer<typeof AnchorSchema>;

export const ANNOTATION_KINDS = [
  "text",
  "note",
  "callout",
  "arrow",
  "line",
  "rect",
  "ellipse",
  /**
   * §12.9's north point — the last item in its list that depends on nothing.
   *
   * ⚠⚠ **It orients page IMAGERY, and on a bare Gantt it orients nothing.** A
   * programme has no compass direction; this is drawing-sheet furniture, and it
   * earns its place beside a site plan, an elevation or a milestone map — §6.5's
   * and §6.6's work. It is built now because it is the one clause of the
   * annotation layer with no dependency at all, and because a drawing set that
   * carries one everywhere else and not here is the kind of inconsistency a
   * reader notices before they notice anything else on the sheet.
   *
   * ⚠ So it is opt-in like every other annotation: nothing places one for you.
   */
  "northPoint",
  /**
   * §12.9's logo, ruled IN scope on 2026-08-19 while general imagery stays out.
   *
   * ⚠⚠ The line is `plan.md` A8: document bytes belong behind a `DocStore`, and
   * D13 resolved that store to a distinct product. A few kilobytes of branding
   * carried on a template is not a document — it has no revision, no access
   * control and no lifetime of its own. `output/image.ts` makes that boundary
   * checkable rather than merely stated.
   */
  "image",
  "qr",
] as const;

export const AnnotationSchema = z
  .object({
    id: z.string(),
    kind: z.enum(ANNOTATION_KINDS).default("text"),
    anchor: AnchorSchema,
    /**
     * The other end, for a callout's leader, an arrow or a line. A callout's
     * `anchor` is where the TEXT sits and `to` is what it points at, so the
     * label can be parked in white space while the leader tracks the bar.
     */
    to: AnchorSchema.nullable().default(null),
    text: z.string().default(""),
    /** Millimetres. A box with no width wraps to nothing, so text sizes itself. */
    width: z.number().default(0),
    height: z.number().default(0),
    /** Points, like the rest of §12's type. */
    fontSize: z.number().default(9),
    bold: z.boolean().optional(),
    color: z.string().default("#1a1c20"),
    fill: z.string().nullable().default(null),
    stroke: z.string().nullable().default(null),
    strokeWidth: z.number().default(1),
    opacity: z.number().default(1),
    /**
     * §12.9's north point, in degrees clockwise from up.
     *
     * ⚠ **A north point that cannot point anywhere but up is a decoration, not
     * a north point.** The bearing IS the content: a site plan is almost never
     * placed with north up the sheet, and an arrow that says so when it is not
     * true is worse than no arrow, because a reader trusts it.
     *
     * ⚠ Only meaningful on `northPoint`, like `to` on a callout. Authored in the
     * settings panel — a field nothing writes is this repo's signature defect.
     */
    bearingDeg: z.number().default(0),
    /**
     * §12.9's logo, as a `data:image/png;base64,…` URI on the template.
     *
     * ⚠ Stored, not referenced. A path would break the moment the template moved
     * to another machine, and a template is a WORKSPACE asset (§12.5) that
     * travels; a handle into a store would be the DocStore A8 puts in another
     * product. Capped by `MAX_IMAGE_BYTES` and normalised at authoring time.
     */
    src: z.string().default(""),
    /** Live-view URL encoded as a vector QR code when `kind === "qr"`. */
    qrUrl: z.string().optional(),
    /** Optional short caption drawn under a `qr` annotation. */
    qrLabel: z.string().optional(),
  })
  .strict();

export type Annotation = z.infer<typeof AnnotationSchema>;

export function createAnnotation(patch: Partial<Annotation> = {}): Annotation {
  const { id, ...rest } = patch;
  return AnnotationSchema.parse({
    anchor: { kind: "page", x: 0.5, y: 0.5 },
    ...rest,
    id: id ?? `ann_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
  });
}

