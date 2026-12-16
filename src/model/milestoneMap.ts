/**
 * The Milestone Map and the media on it — `spec.md` §6.5 and §6.6.
 *
 * > §6.5: *"A horizontal timeline canvas on which milestones and phase markers are placed,
 * > positioned by date but laid out freely in the vertical axis, with connectors, annotations,
 * > and the media of §6.6."* Its purpose is the board pack — *"the artifact people currently
 * > rebuild by hand in a slide deck every month from a schedule that is already out of date. Here it
 * > is a view of the live data, so it is never stale."*
 *
 * ## ⛔⛔ WHAT IS SAVED AND WHAT IS NOT — the whole design is this split
 *
 * A map saves **only what a person placed**: each marker's VERTICAL position, the connectors they
 * drew, the annotations, the underlays, and which markers they hid. **It never saves a date or an
 * x.** Where a marker sits across the page is read from the engine every time the map is drawn, so
 * a map made in March and opened in June shows June's dates — that is §6.5's "never stale", and a
 * map that cached an x would be the slide deck it exists to replace.
 *
 * ⚠ So a vertical position is a FRACTION of the lane band (0 top, 1 bottom), not millimetres —
 * §12.9's page-anchor reasoning (`model/annotation.ts`): the same map prints to A3 and to a 16:9
 * slide, and a position in millimetres leaves the page the moment it becomes a slide.
 *
 * ⚠ **A marker with no saved position is placed automatically**, in staggered lanes so labels do
 * not collide. Dragging one saves THAT one and nothing else, and the auto layout never reads a
 * saved position — so moving one marker can never make another jump.
 *
 * ## Media is ROW data, underlays are VIEW data — §6.6 draws that line itself
 *
 * §6.6: *"The anchor is bound to the row, so when the row moves on the timeline the media moves
 * with it"*, and it is *"available in Gantt and Milestone Map"* — so media is keyed by ROW on the
 * sheet (`sheet.media`), where both views read it. *"The underlay is a view property, not sheet
 * data"* — so underlays live on the map (`MilestoneMap.underlays`).
 *
 * ## ⛔ Owner's ruling (2026-09-23): media is EMBEDDED in the `.amsq`, capped per item
 *
 * ⚠⚠ That moves the line `plan.md` A8 and `output/image.ts` draw for the logo — *"general
 * imagery stays out"*, document bytes belong behind a DocStore. The owner ruled media IN, stored
 * in the file, capped per item. `MAX_MEDIA_BYTES` is that cap made checkable, the way
 * `MAX_IMAGE_BYTES` is the logo's.
 *
 * ⚠ Saved on the sheet in file schema 7, which no release has written (`io/amsq.ts`).
 */

import { z } from "zod";
import { idSchema } from "./ids";
import { AnnotationSchema } from "./annotation";
import { TimescalePairSchema } from "./view";

/**
 * The page a map is drawn on — on screen AND on paper, which is what makes the screen WYSIWYG
 * (§12.11): the panel shows the page, scaled to fit, rather than a second layout of the same map.
 *
 * ⚠ A3 and A4 landscape are the Report family's pages and the slide is the Presentation family's
 * (§12.12) — a milestone map is presentation work and is most often a slide.
 */
export const MAP_PAGE_SIZES = ["A3 landscape", "A4 landscape", "16:9 slide"] as const;
export type MapPageSize = (typeof MAP_PAGE_SIZES)[number];

export const MAP_PAGE_MM: Record<MapPageSize, { widthMm: number; heightMm: number }> = {
  "A3 landscape": { widthMm: 420, heightMm: 297 },
  "A4 landscape": { widthMm: 297, heightMm: 210 },
  // 13.333 × 7.5 inches — the 16:9 slide every presentation tool defaults to.
  "16:9 slide": { widthMm: 338.67, heightMm: 190.5 },
};

/**
 * Which summaries appear as PHASES. `top` — the outline's first level — is the default because a
 * board pack wants "Substructure, Frame, Envelope, Fit-out", not every work package under them.
 */
export const MAP_PHASES = ["top", "all", "none"] as const;
export type MapPhases = (typeof MAP_PHASES)[number];

/**
 * The schedule's own logic between the markers shown.
 *
 * - `none` — only the connectors a person drew.
 * - `direct` — a line where one shown milestone is a predecessor of another.
 * - `all` — also where the dependency runs THROUGH rows the map does not show, drawn DASHED,
 *   because §6.2 gives dash exactly one meaning: *"a dependency you cannot fully see"*. A map shows
 *   a handful of rows out of hundreds, so without this nearly every real dependency would vanish.
 */
export const MAP_LOGIC = ["none", "direct", "all"] as const;
export type MapLogic = (typeof MAP_LOGIC)[number];

/** One marker's placement — its VERTICAL position only. There is deliberately no x here. */
export const MarkerPlacementSchema = z
  .object({
    /** 0 is the top of the lane band, 1 the bottom (the timescale). */
    y: z.number().min(0).max(1),
  })
  .strict();
export type MarkerPlacement = z.infer<typeof MarkerPlacementSchema>;

/** A connector a person drew between two markers — by ROW id, so it follows both as they move. */
export const MapConnectorSchema = z
  .object({
    id: idSchema("mapConnector"),
    from: z.string().min(1),
    to: z.string().min(1),
    label: z.string().default(""),
  })
  .strict();
export type MapConnector = z.infer<typeof MapConnectorSchema>;

/**
 * §6.6's timeline underlay — its own module (`model/underlay.ts`) since the Gantt's view carries
 * one too, and `model/view.ts` importing this file would be a cycle through `TimescalePairSchema`.
 */
export { UnderlaySchema, type Underlay } from "./underlay";
import { UnderlaySchema } from "./underlay";

export const MilestoneMapSchema = z
  .object({
    id: idSchema("milestoneMap"),
    name: z.string().min(1),
    description: z.string().default(""),
    size: z.enum(MAP_PAGE_SIZES).default("A3 landscape"),
    phases: z.enum(MAP_PHASES).default("top"),
    logic: z.enum(MAP_LOGIC).default("all"),
    /**
     * The timescale's two tiers, or `null` for AUTO — chosen from the map's span, exactly as the
     * Gantt's `view.timescale` does. The same pair type, so the same picker list offers it.
     */
    timescale: TimescalePairSchema.nullable().default(null),
    /** Draw §6.6's media thumbnails. Off gives a clean map for a pack that must not show photos. */
    showMedia: z.boolean().default(true),
    /** By ROW id. A row missing here is placed automatically. */
    markers: z.record(MarkerPlacementSchema).default({}),
    /** Rows this map leaves off, by id — a presentation choice, never a filter on the sheet. */
    hidden: z.array(z.string()).default([]),
    connectors: z.array(MapConnectorSchema).default([]),
    /** Optional connector path style (`straight` or `elbow` 90°). */
    connectorRouting: z.enum(["straight", "elbow"]).optional(),
    /** §12.9's annotation model, reused whole: a note anchored to a ROW moves with that marker. */
    annotations: z.array(AnnotationSchema).default([]),
    underlays: z.array(UnderlaySchema).default([]),
  })
  .strict();
export type MilestoneMap = z.infer<typeof MilestoneMapSchema>;

// ---------------------------------------------------------------------------
// §6.6 media — on the SHEET, by row
// ---------------------------------------------------------------------------

/**
 * ⛔ The owner's per-item cap, in bytes of the STORED image — about 10 MB.
 *
 * ⚠⚠ **WHAT IT DOES TO AN OVER-SIZE FILE: it is DOWNSCALED, never refused for size alone.** The
 * attach step decodes the picture (or renders the chosen PDF page, through pdf.js) and re-encodes it at the largest long edge in `MEDIA_EDGES` whose
 * stored copy fits under this cap, and the result says how far it was reduced. A 40 MB drone photo
 * therefore attaches — at a resolution that fits — rather than being turned away. What IS refused:
 * a file the platform cannot decode (a PDF, a HEIC on most platforms), and, where there is no
 * canvas to downscale with (an agent running headless), a picture that is not already an
 * embeddable PNG under the cap.
 *
 * ⚠ It caps what the FILE carries. Every attachment is paid on every save and every open, so the
 * cap is what stops a dozen phone photos turning a 2 MB programme into a 200 MB one unnoticed.
 */
export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;

/**
 * A picture's size as a person reads it: KB under a megabyte, MB with one decimal above.
 *
 * ⚠⚠ ONE formatter for every §6.6 surface. There were four: the picture modal's (found by driving:
 * a 4 KB PDF read "a 0.00 MB PDF"), and three that still said MB to two places — so attaching a
 * 130 KB photo reported "0.13 MB" while the row detail panel listed the same picture as "130 KB",
 * and "Pictures…" totalled small ones as "0.0 MB in the file" (found capturing the docs).
 * ⚠ Never "0 KB": a picture that exists takes room.
 */
export function mediaSizeText(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * The long edges tried, largest first, until the stored copy fits under `MAX_MEDIA_BYTES`.
 *
 * ⚠ 4096 first because §6.6 promises a "readable modal", and a site plan is only readable near
 * full resolution; each step is ~√2 smaller, so each roughly halves the bytes.
 */
export const MEDIA_EDGES = [4096, 2896, 2048, 1448, 1024, 724, 512] as const;

/**
 * The thumbnail's long edge — what the map, the Gantt AND the printed page draw.
 *
 * ⚠ The PRINT uses the thumbnail too, deliberately: a thumbnail prints at about 30 mm, where 480 px
 * is ~400 dpi, and a produced pack FREEZES its pages (§12.10) — printing the full copy would store
 * every 10 MB original again inside every monthly pack. The full copy is for the modal.
 */
export const MEDIA_THUMB_EDGE = 480;

export const MediaSchema = z
  .object({
    id: idSchema("media"),
    /** The row it is anchored to — §6.6's "bound to the row". */
    rowId: z.string().min(1),
    name: z.string().default(""),
    caption: z.string().default(""),
    /** The full stored copy, an embeddable PNG data URL, ≤ `MAX_MEDIA_BYTES`. */
    src: z.string().min(1),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    /** Encoded bytes of `src` — what the cap was checked against, kept so a list can say it. */
    bytes: z.number().int().nonnegative(),
    /** The thumbnail, or empty when none could be made (headless) — `src` is drawn instead. */
    thumb: z.string().default(""),
    /**
     * What was attached, before any downscaling — so "reduced from 6000 × 4000" can be said
     * afterwards, not only at the moment of attaching. `null` when it was stored as given.
     */
    original: z
      .object({
        type: z.string().default(""),
        bytes: z.number().int().nonnegative(),
        width: z.number().int().nonnegative(),
        height: z.number().int().nonnegative(),
        /**
         * For a PDF, which page (1-based) this picture is. ⚠ The PDF's own bytes are NOT kept —
         * only the rendered page, under the cap (`io/pdfPages.ts` says why) — so this and `bytes`
         * are what says where the picture came from.
         */
        page: z.number().int().positive().nullable().default(null),
      })
      .strict()
      .nullable()
      .default(null),
    addedAt: z.string().default(""),
    /** Optional Gantt thumbnail offsets (px relative to default badge) and height override (px). */
    ganttOffsetX: z.number().optional(),
    ganttOffsetY: z.number().optional(),
    ganttHeight: z.number().positive().optional(),
  })
  .strict();
export type Media = z.infer<typeof MediaSchema>;

/** The media anchored to one row, in the order attached. */
export function mediaForRow(media: readonly Media[] | undefined, rowId: string): Media[] {
  return (media ?? []).filter((m) => m.rowId === rowId);
}

/** Clamp a vertical position into the lane band. A NaN is the middle, never a crash. */
export function clampLaneY(y: number): number {
  if (!Number.isFinite(y)) return 0.5;
  return Math.max(0, Math.min(1, y));
}
