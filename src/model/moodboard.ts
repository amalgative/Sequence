/**
 * Freeform Mood Board / Design Board canvas state (`BoardView` moodboard mode).
 *
 * Pure module (`model/`): imports ONLY `zod` and `./ids` to satisfy `plan.md` §5 (`model: []`).
 * Stores freeform card coordinates, sizes, z-order, frame treatments, section frames,
 * color palette swatches, and canvas background style alongside sheet rows, attachments, and media.
 */

import { z } from "zod";
import { idSchema } from "./ids";

/** Reserved `resourceId` carrying the room's shared Mood Board layout over wire 1.4.0. */
export const MOODBOARD_SYNC_RESOURCE_ID = "__moodboard__";

export const MOODBOARD_BACKGROUNDS = ["dots", "grid", "plain", "cork", "paper", "linen"] as const;
export type MoodboardBackground = (typeof MOODBOARD_BACKGROUNDS)[number];

export const MOODBOARD_FRAMES = ["card", "frameless", "polaroid", "blueprint", "sticky"] as const;
export type MoodboardFrameStyle = (typeof MOODBOARD_FRAMES)[number];

export const MOODBOARD_IMAGE_FITS = ["cover", "contain"] as const;
export type MoodboardImageFit = (typeof MOODBOARD_IMAGE_FITS)[number];

export const MOODBOARD_IMAGE_POSITIONS = ["center", "top", "bottom", "left", "right"] as const;
export type MoodboardImagePosition = (typeof MOODBOARD_IMAGE_POSITIONS)[number];

export const MOODBOARD_CONNECTOR_STYLES = ["solid", "dashed", "dotted"] as const;
export type MoodboardConnectorStyle = (typeof MOODBOARD_CONNECTOR_STYLES)[number];

export const MOODBOARD_CONNECTOR_ARROWS = ["end", "both", "none"] as const;
export type MoodboardConnectorArrow = (typeof MOODBOARD_CONNECTOR_ARROWS)[number];

export const MOODBOARD_STROKE_MODES = ["pen", "highlighter"] as const;
export type MoodboardStrokeMode = (typeof MOODBOARD_STROKE_MODES)[number];

export const MOODBOARD_SHAPE_KINDS = ["rect", "circle", "callout", "text"] as const;
export type MoodboardShapeKind = (typeof MOODBOARD_SHAPE_KINDS)[number];

export const MOODBOARD_FONT_FAMILIES = ["sans", "serif", "mono"] as const;
export type MoodboardFontFamily = (typeof MOODBOARD_FONT_FAMILIES)[number];

export const MOODBOARD_APPROVALS = ["approved", "revise", "hold"] as const;
export type MoodboardApproval = (typeof MOODBOARD_APPROVALS)[number];

export const MOODBOARD_SWATCH_LAYOUTS = ["compact", "tall"] as const;
export type MoodboardSwatchLayout = (typeof MOODBOARD_SWATCH_LAYOUTS)[number];

export const MoodboardShapeSchema = z
  .object({
    id: idSchema("mbShape"),
    kind: z.enum(MOODBOARD_SHAPE_KINDS).default("rect"),
    x: z.number().finite(),
    y: z.number().finite(),
    w: z.number().min(40).max(1600).default(180),
    h: z.number().min(28).max(1600).default(96),
    text: z.string().default(""),
    color: z.string().min(1).default("#1f2937"),
    fill: z.string().nullable().default(null),
    fontSize: z.number().min(9).max(48).default(13),
    fontFamily: z.enum(MOODBOARD_FONT_FAMILIES).optional(),
    letterSpacing: z.number().min(0).max(8).optional(),
    locked: z.boolean().optional(),
    hidden: z.boolean().optional(),
  })
  .strict();
export type MoodboardShape = z.infer<typeof MoodboardShapeSchema>;

export const MoodboardStrokeSchema = z
  .object({
    id: idSchema("mbStroke"),
    mode: z.enum(MOODBOARD_STROKE_MODES).default("pen"),
    color: z.string().min(1).default("#1f2937"),
    width: z.number().min(1).max(32).default(3),
    points: z.array(z.tuple([z.number().finite(), z.number().finite()])).min(2),
  })
  .strict();
export type MoodboardStroke = z.infer<typeof MoodboardStrokeSchema>;

export const MoodboardConnectorSchema = z
  .object({
    id: idSchema("mbConn"),
    fromRowId: z.string().min(1),
    toRowId: z.string().min(1),
    label: z.string().default(""),
    color: z.string().default("#64748b"),
    style: z.enum(MOODBOARD_CONNECTOR_STYLES).default("solid"),
    arrow: z.enum(MOODBOARD_CONNECTOR_ARROWS).default("end"),
  })
  .strict();
export type MoodboardConnector = z.infer<typeof MoodboardConnectorSchema>;

export const MoodboardCardLayoutSchema = z
  .object({
    x: z.number().finite(),
    y: z.number().finite(),
    w: z.number().min(140).max(960).default(240),
    h: z.number().min(120).max(960).default(220),
    z: z.number().int().min(0).default(1),
    frame: z.enum(MOODBOARD_FRAMES).default("card"),
    bgColor: z.string().optional(),
    pinned: z.boolean().optional(),
    hidden: z.boolean().optional(),
    imageFit: z.enum(MOODBOARD_IMAGE_FITS).optional(),
    imagePosition: z.enum(MOODBOARD_IMAGE_POSITIONS).optional(),
    approval: z.enum(MOODBOARD_APPROVALS).optional(),
  })
  .strict();
export type MoodboardCardLayout = z.infer<typeof MoodboardCardLayoutSchema>;

export const MoodboardSectionFrameSchema = z
  .object({
    id: idSchema("mbFrame"),
    title: z.string().default("Section"),
    x: z.number().finite(),
    y: z.number().finite(),
    w: z.number().min(180).max(2400).default(440),
    h: z.number().min(140).max(2400).default(340),
    color: z.string().default("#3b82f6"),
  })
  .strict();
export type MoodboardSectionFrame = z.infer<typeof MoodboardSectionFrameSchema>;

export const MoodboardSwatchSchema = z
  .object({
    id: idSchema("mbSwatch"),
    label: z.string().default("Swatch"),
    hex: z.string().min(1).default("#2E7D32"),
    spec: z.string().optional(),
    textureUrl: z.string().optional(),
    width: z.number().min(160).max(360).optional(),
    layout: z.enum(MOODBOARD_SWATCH_LAYOUTS).optional(),
    x: z.number().finite(),
    y: z.number().finite(),
  })
  .strict();
export type MoodboardSwatch = z.infer<typeof MoodboardSwatchSchema>;

export const MoodboardExportHeaderSchema = z
  .object({
    clientName: z.string().optional(),
    subtitle: z.string().optional(),
    logoDataUrl: z.string().optional(),
  })
  .strict();
export type MoodboardExportHeader = z.infer<typeof MoodboardExportHeaderSchema>;

export const MoodboardLayoutSchema = z
  .object({
    background: z.enum(MOODBOARD_BACKGROUNDS).default("dots"),
    snapToGrid: z.boolean().default(true),
    cards: z.record(MoodboardCardLayoutSchema).default({}),
    frames: z.array(MoodboardSectionFrameSchema).default([]),
    swatches: z.array(MoodboardSwatchSchema).default([]),
    connectors: z.array(MoodboardConnectorSchema).default([]),
    strokes: z.array(MoodboardStrokeSchema).default([]),
    shapes: z.array(MoodboardShapeSchema).default([]),
    exportHeader: MoodboardExportHeaderSchema.optional(),
  })
  .strict();
export type MoodboardLayout = z.infer<typeof MoodboardLayoutSchema>;

export function defaultMoodboardLayout(): MoodboardLayout {
  return {
    background: "dots",
    snapToGrid: true,
    cards: {},
    frames: [],
    swatches: [],
    connectors: [],
    strokes: [],
    shapes: [],
  };
}

export const MOODBOARD_GRID_STEP = 16;

export function snapMoodboardCoord(value: number, enabled: boolean): number {
  if (!enabled) return Math.round(value);
  return Math.round(value / MOODBOARD_GRID_STEP) * MOODBOARD_GRID_STEP;
}

export function isPreviewableImageName(name: string, mime = ""): boolean {
  if (mime.toLowerCase().startsWith("image/")) return true;
  return /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i.test(name);
}

export function isPdfFileName(name: string, mime = ""): boolean {
  if (mime.toLowerCase() === "application/pdf") return true;
  return /\.pdf$/i.test(name);
}

export function isDrawingFileName(name: string): boolean {
  return /\.(dwg|dxf|rvt|rfa|skp|3dm|ifc|amed|dgn|step|stp|iges|igs)$/i.test(name);
}

export function fileExtensionBadge(name: string): string {
  const m = /\.([a-zA-Z0-9]{1,8})$/.exec(name.trim());
  return m ? m[1]!.toUpperCase() : "FILE";
}

export interface AutoArrangeOptions {
  style?: "masonry" | "grid" | "compact";
  columns?: number;
  cardWidth?: number;
  gap?: number;
  existing?: Record<string, MoodboardCardLayout>;
  aspectHeights?: Record<string, number>;
}

/**
 * Arrange cards cleanly on the Mood Board canvas in masonry, uniform grid, or compact pinboard order.
 */
export function computeMoodboardArrange(
  rowIds: readonly string[],
  options: AutoArrangeOptions = {},
): Record<string, MoodboardCardLayout> {
  const style = options.style ?? "masonry";
  const cols = Math.max(1, options.columns ?? (style === "compact" ? 5 : 4));
  const gap = options.gap ?? (style === "compact" ? 16 : 24);
  const cardWidth = options.cardWidth ?? (style === "compact" ? 210 : 250);
  const startX = 40;
  const startY = 48;
  const colHeights = new Array<number>(cols).fill(startY);
  const out: Record<string, MoodboardCardLayout> = {};

  rowIds.forEach((rowId, idx) => {
    const prev = options.existing?.[rowId];
    const w = prev?.w ?? cardWidth;
    const h = prev?.h ?? options.aspectHeights?.[rowId] ?? (style === "masonry" ? (idx % 3 === 0 ? 270 : idx % 2 === 0 ? 230 : 200) : 230);

    let col = idx % cols;
    if (style === "masonry") {
      col = 0;
      for (let c = 1; c < cols; c++) {
        if (colHeights[c]! < colHeights[col]!) col = c;
      }
    }

    const x = startX + col * (cardWidth + gap);
    const y = style === "grid" ? startY + Math.floor(idx / cols) * (250 + gap) : colHeights[col]!;
    colHeights[col] = y + h + gap;

    out[rowId] = {
      x,
      y,
      w: style === "grid" ? cardWidth : w,
      h,
      z: prev?.z ?? idx + 1,
      frame: prev?.frame ?? "card",
      ...(prev?.bgColor ? { bgColor: prev.bgColor } : {}),
      ...(prev?.pinned ? { pinned: true } : {}),
    };
  });

  return out;
}

export interface MoodboardViewport {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Spatial viewport culling for Mood Board cards so boards with thousands of pinned
 * drawings/images only mount DOM nodes for cards inside (or near) the visible canvas.
 */
export function filterVisibleMoodboardCards<T extends { rowId: string; box: MoodboardCardLayout }>(
  items: readonly T[],
  viewport: MoodboardViewport,
  opts?: { overscan?: number; alwaysIncludeIds?: ReadonlySet<string>; minCountToCull?: number },
): T[] {
  const minCount = opts?.minCountToCull ?? 80;
  if (items.length < minCount) return items as T[];
  const overscan = opts?.overscan ?? 320;
  const minX = viewport.left - overscan;
  const maxX = viewport.right + overscan;
  const minY = viewport.top - overscan;
  const maxY = viewport.bottom + overscan;
  const always = opts?.alwaysIncludeIds;
  return items.filter(({ rowId, box }) => {
    if (always?.has(rowId)) return true;
    const x1 = box.x;
    const y1 = box.y;
    const x2 = box.x + box.w;
    const y2 = box.y + box.h;
    return x2 >= minX && x1 <= maxX && y2 >= minY && y1 <= maxY;
  });
}

export const MOODBOARD_ALIGN_EDGES = ["left", "center", "right", "top", "middle", "bottom"] as const;

export type MoodboardAlignEdge = (typeof MOODBOARD_ALIGN_EDGES)[number];

/**
 * Align a set of Mood Board cards along a common edge or centerline.
 */
export function alignMoodboardCards(
  cards: Record<string, MoodboardCardLayout>,
  rowIds: readonly string[],
  edge: MoodboardAlignEdge,
  snapToGrid = false,
): Record<string, MoodboardCardLayout> {
  const targets = rowIds.map((id) => ({ id, box: cards[id] })).filter((x): x is { id: string; box: MoodboardCardLayout } => Boolean(x.box));
  if (targets.length < 2) return cards;

  let anchor = 0;
  if (edge === "left") anchor = Math.min(...targets.map((t) => t.box.x));
  else if (edge === "right") anchor = Math.max(...targets.map((t) => t.box.x + t.box.w));
  else if (edge === "center") {
    const minX = Math.min(...targets.map((t) => t.box.x));
    const maxX = Math.max(...targets.map((t) => t.box.x + t.box.w));
    anchor = (minX + maxX) / 2;
  } else if (edge === "top") anchor = Math.min(...targets.map((t) => t.box.y));
  else if (edge === "bottom") anchor = Math.max(...targets.map((t) => t.box.y + t.box.h));
  else {
    const minY = Math.min(...targets.map((t) => t.box.y));
    const maxY = Math.max(...targets.map((t) => t.box.y + t.box.h));
    anchor = (minY + maxY) / 2;
  }

  const next = { ...cards };
  for (const { id, box } of targets) {
    let x = box.x;
    let y = box.y;
    if (edge === "left") x = anchor;
    else if (edge === "center") x = anchor - box.w / 2;
    else if (edge === "right") x = anchor - box.w;
    else if (edge === "top") y = anchor;
    else if (edge === "middle") y = anchor - box.h / 2;
    else if (edge === "bottom") y = anchor - box.h;
    next[id] = {
      ...box,
      x: snapMoodboardCoord(Math.max(0, x), snapToGrid),
      y: snapMoodboardCoord(Math.max(0, y), snapToGrid),
    };
  }
  return next;
}

/**
 * Evenly distribute 3+ selected Mood Board cards along horizontal or vertical axis
 * while preserving the outermost cards.
 */
export function distributeMoodboardCards(
  cards: Record<string, MoodboardCardLayout>,
  rowIds: readonly string[],
  axis: "horizontal" | "vertical",
  snapToGrid = false,
): Record<string, MoodboardCardLayout> {
  const targets = rowIds.map((id) => ({ id, box: cards[id] })).filter((x): x is { id: string; box: MoodboardCardLayout } => Boolean(x.box));
  if (targets.length < 3) return cards;

  const sorted = [...targets].sort((a, b) => (axis === "horizontal" ? a.box.x - b.box.x : a.box.y - b.box.y));
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const start = axis === "horizontal" ? first.box.x : first.box.y;
  const end = axis === "horizontal" ? last.box.x + last.box.w : last.box.y + last.box.h;
  const occupied = sorted.reduce((sum, t) => sum + (axis === "horizontal" ? t.box.w : t.box.h), 0);
  const gap = (end - start - occupied) / (sorted.length - 1);

  const next = { ...cards };
  let cursor = start;
  for (let i = 0; i < sorted.length; i++) {
    const { id, box } = sorted[i]!;
    if (i > 0 && i < sorted.length - 1) {
      next[id] =
        axis === "horizontal"
          ? { ...box, x: snapMoodboardCoord(Math.max(0, cursor), snapToGrid) }
          : { ...box, y: snapMoodboardCoord(Math.max(0, cursor), snapToGrid) };
    }
    cursor += (axis === "horizontal" ? box.w : box.h) + gap;
  }
  return next;
}

/**
 * Return ids of Mood Board cards intersecting a normalized canvas marquee rectangle.
 */
export function findCardsInMarquee(
  cards: ReadonlyArray<{ rowId: string; box: MoodboardCardLayout }>,
  rect: { x1: number; y1: number; x2: number; y2: number },
): string[] {
  const minX = Math.min(rect.x1, rect.x2);
  const maxX = Math.max(rect.x1, rect.x2);
  const minY = Math.min(rect.y1, rect.y2);
  const maxY = Math.max(rect.y1, rect.y2);
  return cards
    .filter(({ box }) => box.x + box.w >= minX && box.x <= maxX && box.y + box.h >= minY && box.y <= maxY)
    .map((c) => c.rowId);
}

export interface MoodboardSnapGuide {
  axis: "x" | "y";
  pos: number;
  from: number;
  to: number;
}

/**
 * Snap a moving card against peer cards' left/center/right X and top/middle/bottom Y alignments
 * within `threshold` px and emit visual alignment guide segments spanning both boxes.
 */
export function computeMoodboardSnapGuides(
  moving: { x: number; y: number; w: number; h: number },
  others: ReadonlyArray<{ x: number; y: number; w: number; h: number }>,
  threshold = 8,
): { x: number; y: number; guides: MoodboardSnapGuide[] } {
  let snappedX = moving.x;
  let snappedY = moving.y;
  let bestDx = threshold + 1;
  let bestDy = threshold + 1;
  let xGuide: MoodboardSnapGuide | null = null;
  let yGuide: MoodboardSnapGuide | null = null;

  const movingXAnchors = [
    { offset: 0, val: moving.x },
    { offset: moving.w / 2, val: moving.x + moving.w / 2 },
    { offset: moving.w, val: moving.x + moving.w },
  ];
  const movingYAnchors = [
    { offset: 0, val: moving.y },
    { offset: moving.h / 2, val: moving.y + moving.h / 2 },
    { offset: moving.h, val: moving.y + moving.h },
  ];

  for (const peer of others) {
    const peerXAnchors = [peer.x, peer.x + peer.w / 2, peer.x + peer.w];
    for (const ma of movingXAnchors) {
      for (const px of peerXAnchors) {
        const diff = Math.abs(ma.val - px);
        if (diff <= threshold && diff < bestDx) {
          bestDx = diff;
          snappedX = Math.max(0, Math.round(px - ma.offset));
          xGuide = {
            axis: "x",
            pos: Math.round(px),
            from: Math.round(Math.min(moving.y, peer.y) - 12),
            to: Math.round(Math.max(moving.y + moving.h, peer.y + peer.h) + 12),
          };
        }
      }
    }

    const peerYAnchors = [peer.y, peer.y + peer.h / 2, peer.y + peer.h];
    for (const ma of movingYAnchors) {
      for (const py of peerYAnchors) {
        const diff = Math.abs(ma.val - py);
        if (diff <= threshold && diff < bestDy) {
          bestDy = diff;
          snappedY = Math.max(0, Math.round(py - ma.offset));
          yGuide = {
            axis: "y",
            pos: Math.round(py),
            from: Math.round(Math.min(moving.x, peer.x) - 12),
            to: Math.round(Math.max(moving.x + moving.w, peer.x + peer.w) + 12),
          };
        }
      }
    }
  }

  const guides: MoodboardSnapGuide[] = [];
  if (xGuide) guides.push(xGuide);
  if (yGuide) guides.push(yGuide);
  return { x: snappedX, y: snappedY, guides };
}

/**
 * Match width, height, or both across 2+ selected Mood Board cards using the first selected
 * card as reference.
 */
export function matchMoodboardCardSizes(
  cards: Record<string, MoodboardCardLayout>,
  rowIds: readonly string[],
  axis: "width" | "height" | "both",
): Record<string, MoodboardCardLayout> {
  const targets = rowIds
    .map((id) => ({ id, box: cards[id] }))
    .filter((x): x is { id: string; box: MoodboardCardLayout } => Boolean(x.box));
  if (targets.length < 2) return cards;
  const ref = targets[0]!.box;
  const targetW = Math.max(140, Math.min(960, ref.w));
  const targetH = Math.max(120, Math.min(960, ref.h));
  const next = { ...cards };
  for (const { id, box } of targets) {
    next[id] = {
      ...box,
      w: axis === "width" || axis === "both" ? targetW : box.w,
      h: axis === "height" || axis === "both" ? targetH : box.h,
    };
  }
  return next;
}

export const AMMB_FORMAT = "amalgative-moodboard-template" as const;

export const MoodboardTemplateSchema = z
  .object({
    format: z.literal(AMMB_FORMAT),
    version: z.literal(1),
    name: z.string().min(1).default("Design Board Template"),
    layout: MoodboardLayoutSchema,
  })
  .strict();

export function serializeMoodboardTemplate(input: { name?: string; layout: MoodboardLayout }): string {
  const cleanLayout: MoodboardLayout = {
    background: input.layout.background,
    snapToGrid: input.layout.snapToGrid,
    cards: {},
    frames: input.layout.frames,
    swatches: input.layout.swatches,
    connectors: [],
    strokes: input.layout.strokes ?? [],
    shapes: input.layout.shapes ?? [],
  };
  return JSON.stringify(
    MoodboardTemplateSchema.parse({
      format: AMMB_FORMAT,
      version: 1,
      name: input.name?.trim() || "Design Board Template",
      layout: cleanLayout,
    }),
    null,
    2,
  );
}

export function parseMoodboardTemplate(
  jsonText: string,
): { ok: true; name: string; layout: MoodboardLayout } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: "Could not parse Design Board template JSON." };
  }
  const parsed = MoodboardTemplateSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: `Invalid Design Board template: ${parsed.error.issues[0]?.message ?? "schema mismatch"}.`,
    };
  }
  return { ok: true, name: parsed.data.name, layout: parsed.data.layout };
}

/**
 * Nudge an unlocked Mood Board shape cleanly by `(dx, dy)` while clamping to `x >= 0, y >= 0`.
 */
export function nudgeMoodboardShape(
  shape: MoodboardShape,
  dx: number,
  dy: number,
  snapToGrid: boolean,
): MoodboardShape {
  if (shape.locked) return shape;
  return {
    ...shape,
    x: snapMoodboardCoord(Math.max(0, shape.x + dx), snapToGrid),
    y: snapMoodboardCoord(Math.max(0, shape.y + dy), snapToGrid),
  };
}

export type MoodboardDragOp =
  | { kind: "cardMove"; origins: Record<string, { x: number; y: number; box: MoodboardCardLayout }> }
  | { kind: "cardResize"; rowId: string; origBox: MoodboardCardLayout }
  | { kind: "frameMove"; frameId: string; origX: number; origY: number }
  | { kind: "frameResize"; frameId: string; origW: number; origH: number }
  | { kind: "swatchMove"; swatchId: string; origX: number; origY: number }
  | { kind: "swatchResize"; swatchId: string; origW: number }
  | { kind: "shapeMove"; shapeId: string; origX: number; origY: number }
  | { kind: "shapeResize"; shapeId: string; origW: number; origH: number };

/**
 * Pure drag-step preview helper for interactive Mood Board drags and resizes.
 * Returns the updated preview layout, snap alignment guides, and whether any
 * geometry actually changed relative to the drag origin (so clicks without
 * movement never push an empty undo entry).
 */
export function applyMoodboardDragStep(
  baseLayout: MoodboardLayout,
  op: MoodboardDragOp,
  dx: number,
  dy: number,
  opts?: { preserveAspect?: boolean; moveChildren?: boolean },
): { layout: MoodboardLayout; guides: MoodboardSnapGuide[]; changed: boolean } {
  if (op.kind === "cardMove") {
    const entryIds = Object.keys(op.origins);
    if (entryIds.length === 0) return { layout: baseLayout, guides: [], changed: false };
    const nextCards = { ...baseLayout.cards };
    let guides: MoodboardSnapGuide[] = [];
    let changed = false;

    if (entryIds.length === 1) {
      const singleId = entryIds[0]!;
      const orig = op.origins[singleId]!;
      const rawX = Math.max(0, orig.x + dx);
      const rawY = Math.max(0, orig.y + dy);
      const peers = Object.entries(baseLayout.cards)
        .filter(([pid]) => pid !== singleId)
        .map(([, b]) => b);
      const guideSnap = computeMoodboardSnapGuides({ x: rawX, y: rawY, w: orig.box.w, h: orig.box.h }, peers, 8);
      guides = guideSnap.guides;
      const nx = guideSnap.guides.some((g) => g.axis === "x")
        ? guideSnap.x
        : snapMoodboardCoord(rawX, baseLayout.snapToGrid);
      const ny = guideSnap.guides.some((g) => g.axis === "y")
        ? guideSnap.y
        : snapMoodboardCoord(rawY, baseLayout.snapToGrid);
      if (nx !== orig.x || ny !== orig.y) {
        changed = true;
        nextCards[singleId] = { ...orig.box, x: nx, y: ny };
      }
    } else {
      for (const [id, orig] of Object.entries(op.origins)) {
        const nx = snapMoodboardCoord(Math.max(0, orig.x + dx), baseLayout.snapToGrid);
        const ny = snapMoodboardCoord(Math.max(0, orig.y + dy), baseLayout.snapToGrid);
        if (nx !== orig.x || ny !== orig.y) changed = true;
        nextCards[id] = { ...orig.box, x: nx, y: ny };
      }
    }

    if (!changed) return { layout: baseLayout, guides, changed: false };
    return { layout: { ...baseLayout, cards: nextCards }, guides, changed: true };
  }

  if (op.kind === "cardResize") {
    let nw = Math.max(150, Math.min(960, Math.round(op.origBox.w + dx)));
    let nh = Math.max(120, Math.min(960, Math.round(op.origBox.h + dy)));
    if (opts?.preserveAspect && op.origBox.w > 0 && op.origBox.h > 0) {
      const ratio = op.origBox.w / op.origBox.h;
      if (Math.abs(dx) >= Math.abs(dy)) {
        nh = Math.round(nw / ratio);
      } else {
        nw = Math.round(nh * ratio);
      }
      if (nh < 120) {
        nh = 120;
        nw = Math.min(960, Math.round(nh * ratio));
      } else if (nh > 960) {
        nh = 960;
        nw = Math.max(150, Math.round(nh * ratio));
      }
      if (nw < 150) {
        nw = 150;
        nh = Math.min(960, Math.max(120, Math.round(nw / ratio)));
      } else if (nw > 960) {
        nw = 960;
        nh = Math.max(120, Math.min(960, Math.round(nw / ratio)));
      }
    }
    if (nw === op.origBox.w && nh === op.origBox.h) {
      return { layout: baseLayout, guides: [], changed: false };
    }
    return {
      layout: {
        ...baseLayout,
        cards: {
          ...baseLayout.cards,
          [op.rowId]: { ...op.origBox, w: nw, h: nh },
        },
      },
      guides: [],
      changed: true,
    };
  }

  if (op.kind === "frameMove") {
    const target = baseLayout.frames.find((f) => f.id === op.frameId);
    if (!target) return { layout: baseLayout, guides: [], changed: false };
    const nx = snapMoodboardCoord(Math.max(0, op.origX + dx), baseLayout.snapToGrid);
    const ny = snapMoodboardCoord(Math.max(0, op.origY + dy), baseLayout.snapToGrid);
    if (nx === target.x && ny === target.y) return { layout: baseLayout, guides: [], changed: false };
    const adx = nx - target.x;
    const ady = ny - target.y;
    const moveChildren = opts?.moveChildren !== false;
    const inFrame = (cx: number, cy: number) =>
      cx >= target.x && cx <= target.x + target.w && cy >= target.y && cy <= target.y + target.h;

    let nextCards = baseLayout.cards;
    let nextSwatches = baseLayout.swatches;
    let nextShapes = baseLayout.shapes ?? [];

    if (moveChildren && (adx !== 0 || ady !== 0)) {
      let cardsChanged = false;
      const updatedCards: Record<string, MoodboardCardLayout> = { ...baseLayout.cards };
      for (const [rowId, card] of Object.entries(baseLayout.cards)) {
        if (card.pinned) continue;
        if (inFrame(card.x + card.w / 2, card.y + card.h / 2)) {
          updatedCards[rowId] = {
            ...card,
            x: Math.max(0, Math.round(card.x + adx)),
            y: Math.max(0, Math.round(card.y + ady)),
          };
          cardsChanged = true;
        }
      }
      if (cardsChanged) nextCards = updatedCards;

      nextSwatches = baseLayout.swatches.map((sw) => {
        const swW = sw.width ?? 200;
        const swH = sw.layout === "tall" ? 160 : 72;
        if (!inFrame(sw.x + swW / 2, sw.y + swH / 2)) return sw;
        return {
          ...sw,
          x: Math.max(0, Math.round(sw.x + adx)),
          y: Math.max(0, Math.round(sw.y + ady)),
        };
      });

      nextShapes = nextShapes.map((sh) => {
        if (sh.locked || !inFrame(sh.x + sh.w / 2, sh.y + sh.h / 2)) return sh;
        return {
          ...sh,
          x: Math.max(0, Math.round(sh.x + adx)),
          y: Math.max(0, Math.round(sh.y + ady)),
        };
      });
    }

    return {
      layout: {
        ...baseLayout,
        frames: baseLayout.frames.map((f) => (f.id === op.frameId ? { ...f, x: nx, y: ny } : f)),
        cards: nextCards,
        swatches: nextSwatches,
        shapes: nextShapes,
      },
      guides: [],
      changed: true,
    };
  }

  if (op.kind === "frameResize") {
    const target = baseLayout.frames.find((f) => f.id === op.frameId);
    if (!target) return { layout: baseLayout, guides: [], changed: false };
    const nw = Math.max(200, Math.min(2400, Math.round(op.origW + dx)));
    const nh = Math.max(150, Math.min(2400, Math.round(op.origH + dy)));
    if (nw === target.w && nh === target.h) return { layout: baseLayout, guides: [], changed: false };
    return {
      layout: {
        ...baseLayout,
        frames: baseLayout.frames.map((f) => (f.id === op.frameId ? { ...f, w: nw, h: nh } : f)),
      },
      guides: [],
      changed: true,
    };
  }

  if (op.kind === "swatchMove") {
    const target = baseLayout.swatches.find((sw) => sw.id === op.swatchId);
    if (!target) return { layout: baseLayout, guides: [], changed: false };
    const nx = snapMoodboardCoord(Math.max(0, op.origX + dx), baseLayout.snapToGrid);
    const ny = snapMoodboardCoord(Math.max(0, op.origY + dy), baseLayout.snapToGrid);
    if (nx === target.x && ny === target.y) return { layout: baseLayout, guides: [], changed: false };
    return {
      layout: {
        ...baseLayout,
        swatches: baseLayout.swatches.map((sw) => (sw.id === op.swatchId ? { ...sw, x: nx, y: ny } : sw)),
      },
      guides: [],
      changed: true,
    };
  }

  if (op.kind === "swatchResize") {
    const target = baseLayout.swatches.find((sw) => sw.id === op.swatchId);
    if (!target) return { layout: baseLayout, guides: [], changed: false };
    const nw = Math.max(160, Math.min(360, Math.round(op.origW + dx)));
    if (nw === (target.width ?? 216)) return { layout: baseLayout, guides: [], changed: false };
    return {
      layout: {
        ...baseLayout,
        swatches: baseLayout.swatches.map((sw) => (sw.id === op.swatchId ? { ...sw, width: nw } : sw)),
      },
      guides: [],
      changed: true,
    };
  }

  if (op.kind === "shapeMove") {
    const curShapes = baseLayout.shapes ?? [];
    const target = curShapes.find((s) => s.id === op.shapeId);
    if (!target || target.locked) return { layout: baseLayout, guides: [], changed: false };
    const rawX = Math.max(0, op.origX + dx);
    const rawY = Math.max(0, op.origY + dy);
    const peers = [
      ...Object.values(baseLayout.cards),
      ...curShapes.filter((s) => s.id !== op.shapeId),
    ];
    const guideSnap = computeMoodboardSnapGuides({ x: rawX, y: rawY, w: target.w, h: target.h }, peers, 8);
    const nx = guideSnap.guides.some((g) => g.axis === "x")
      ? guideSnap.x
      : snapMoodboardCoord(rawX, baseLayout.snapToGrid);
    const ny = guideSnap.guides.some((g) => g.axis === "y")
      ? guideSnap.y
      : snapMoodboardCoord(rawY, baseLayout.snapToGrid);
    if (nx === target.x && ny === target.y) return { layout: baseLayout, guides: guideSnap.guides, changed: false };
    return {
      layout: {
        ...baseLayout,
        shapes: curShapes.map((sh) => (sh.id === op.shapeId ? { ...sh, x: nx, y: ny } : sh)),
      },
      guides: guideSnap.guides,
      changed: true,
    };
  }

  const curShapes = baseLayout.shapes ?? [];
  const target = curShapes.find((s) => s.id === op.shapeId);
  if (!target) return { layout: baseLayout, guides: [], changed: false };
  let nw = Math.max(48, Math.min(1600, Math.round(op.origW + dx)));
  let nh = Math.max(32, Math.min(1600, Math.round(op.origH + dy)));
  if (opts?.preserveAspect && op.origW > 0 && op.origH > 0) {
    const ratio = op.origW / op.origH;
    if (Math.abs(dx) >= Math.abs(dy)) nh = Math.round(nw / ratio);
    else nw = Math.round(nh * ratio);
    nw = Math.max(48, Math.min(1600, nw));
    nh = Math.max(32, Math.min(1600, Math.round(nw / ratio)));
  }
  if (nw === target.w && nh === target.h) return { layout: baseLayout, guides: [], changed: false };
  return {
    layout: {
      ...baseLayout,
      shapes: curShapes.map((sh) => (sh.id === op.shapeId ? { ...sh, w: nw, h: nh } : sh)),
    },
    guides: [],
    changed: true,
  };
}
