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

export const MOODBOARD_ASPECT_RATIOS = ["free", "16:9", "3:2", "4:3", "1:1"] as const;
export type MoodboardAspectRatio = (typeof MOODBOARD_ASPECT_RATIOS)[number];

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
    groupId: z.string().max(48).optional(),
    z: z.number().int().min(0).optional(),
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
    aspectRatio: z.enum(MOODBOARD_ASPECT_RATIOS).optional(),
    caption: z.string().optional(),
    specKey: z.string().max(16).optional(),
    approval: z.enum(MOODBOARD_APPROVALS).optional(),
    groupId: z.string().max(48).optional(),
    rotation: z.number().min(-15).max(15).optional(),
    cropZoom: z.number().min(1).max(3).optional(),
    cropX: z.number().min(0).max(100).optional(),
    cropY: z.number().min(0).max(100).optional(),
    richNote: z.boolean().optional(),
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
    z: z.number().int().min(0).optional(),
  })
  .strict();
export type MoodboardSectionFrame = z.infer<typeof MoodboardSectionFrameSchema>;

export const MoodboardSwatchSchema = z
  .object({
    id: idSchema("mbSwatch"),
    label: z.string().default("Swatch"),
    hex: z.string().min(1).default("#2E7D32"),
    spec: z.string().optional(),
    specKey: z.string().max(16).optional(),
    supplier: z.string().optional(),
    unitCost: z.number().min(0).optional(),
    unit: z.string().max(24).optional(),
    leadTimeWeeks: z.number().min(0).max(260).optional(),
    textureUrl: z.string().optional(),
    width: z.number().min(160).max(360).optional(),
    layout: z.enum(MOODBOARD_SWATCH_LAYOUTS).optional(),
    x: z.number().finite(),
    y: z.number().finite(),
    groupId: z.string().max(48).optional(),
    z: z.number().int().min(0).optional(),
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

export const MOODBOARD_SLIDE_IDS = ["moodboard", "schedule", "board", "milestoneMap", "dashboard"] as const;
export type MoodboardSlideId = (typeof MOODBOARD_SLIDE_IDS)[number];

export const MoodboardPresentationSlideSchema = z
  .object({
    id: z.enum(MOODBOARD_SLIDE_IDS),
    label: z.string().min(1),
    enabled: z.boolean().default(true),
    note: z.string().default(""),
  })
  .strict();
export type MoodboardPresentationSlide = z.infer<typeof MoodboardPresentationSlideSchema>;

export const MoodboardPinSchema = z
  .object({
    id: idSchema("mbPin"),
    x: z.number().finite(),
    y: z.number().finite(),
    targetX: z.number().finite(),
    targetY: z.number().finite(),
    code: z.string().max(16).default("01"),
    label: z.string().default(""),
    color: z.string().default("#2e7d32"),
    groupId: z.string().max(48).optional(),
    z: z.number().int().min(0).optional(),
  })
  .strict();
export type MoodboardPin = z.infer<typeof MoodboardPinSchema>;

export const MoodboardRevisionSchema = z
  .object({
    id: idSchema("mbRevision"),
    name: z.string().min(1),
    createdAt: z.string(),
    note: z.string().default(""),
    cards: z.record(MoodboardCardLayoutSchema).default({}),
    frames: z.array(MoodboardSectionFrameSchema).default([]),
    swatches: z.array(MoodboardSwatchSchema).default([]),
    pins: z.array(MoodboardPinSchema).default([]),
  })
  .strict();
export type MoodboardRevision = z.infer<typeof MoodboardRevisionSchema>;

export const MOODBOARD_COMPOSED_SHEET_SECTIONS = ["board", "finishTable", "milestones", "notes"] as const;
export type MoodboardComposedSheetSection = (typeof MOODBOARD_COMPOSED_SHEET_SECTIONS)[number];

export const MOODBOARD_COMPOSED_SHEET_SIZES = ["11x17 landscape", "ARCH D landscape"] as const;
export type MoodboardComposedSheetSize = (typeof MOODBOARD_COMPOSED_SHEET_SIZES)[number];

export const MOODBOARD_COMPOSED_SHEET_LAYOUTS = ["stacked", "twoColumn", "pinupGrid"] as const;
export type MoodboardComposedSheetLayout = (typeof MOODBOARD_COMPOSED_SHEET_LAYOUTS)[number];

export const MoodboardComposedSheetSchema = z
  .object({
    id: z.string().min(1),
    number: z.string().max(16).default("ID-01"),
    title: z.string().default("Presentation Sheet"),
    pageSize: z.enum(MOODBOARD_COMPOSED_SHEET_SIZES).default("11x17 landscape"),
    layout: z.enum(MOODBOARD_COMPOSED_SHEET_LAYOUTS).optional(),
    sections: z.array(z.enum(MOODBOARD_COMPOSED_SHEET_SECTIONS)).min(1).default(["board", "notes"]),
    notes: z.string().optional(),
    showNorthArrow: z.boolean().optional(),
    showScaleBar: z.boolean().optional(),
    stampText: z.string().max(48).optional(),
  })
  .strict();
export type MoodboardComposedSheet = z.infer<typeof MoodboardComposedSheetSchema>;

export const MAX_MOODBOARD_REVISIONS = 24;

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
    pins: z.array(MoodboardPinSchema).optional(),
    exportHeader: MoodboardExportHeaderSchema.optional(),
    presentationSlides: z.array(MoodboardPresentationSlideSchema).optional(),
    revisions: z.array(MoodboardRevisionSchema).optional(),
    composedSheets: z.array(MoodboardComposedSheetSchema).optional(),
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

/**
 * Enable viewport culling on Design Boards once visible cards reach this count.
 */
export const MOODBOARD_CULL_THRESHOLD = 40;

/**
 * Pure AABB intersection test with generous overscan margin so off-screen
 * cards on large Design Boards skip DOM rendering during pan/zoom.
 */
export function isRectInViewport(
  rect: { x: number; y: number; w: number; h: number },
  viewport: { left: number; top: number; width: number; height: number },
  margin = 400,
): boolean {
  const vx1 = viewport.left - margin;
  const vy1 = viewport.top - margin;
  const vx2 = viewport.left + viewport.width + margin;
  const vy2 = viewport.top + viewport.height + margin;
  return rect.x + rect.w >= vx1 && rect.x <= vx2 && rect.y + rect.h >= vy1 && rect.y <= vy2;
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

export interface MoodboardSelectionIds {
  readonly rowIds?: readonly string[];
  readonly shapeIds?: readonly string[];
  readonly swatchIds?: readonly string[];
  readonly pinIds?: readonly string[];
}

interface AlignItemRect {
  readonly kind: "card" | "shape" | "swatch" | "pin";
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function collectAlignItems(layout: MoodboardLayout, targets: MoodboardSelectionIds): AlignItemRect[] {
  const items: AlignItemRect[] = [];
  for (const id of targets.rowIds ?? []) {
    const box = layout.cards[id];
    if (box) items.push({ kind: "card", id, x: box.x, y: box.y, w: box.w, h: box.h });
  }
  const shapeSet = new Set(targets.shapeIds ?? []);
  for (const sh of layout.shapes ?? []) {
    if (shapeSet.has(sh.id)) items.push({ kind: "shape", id: sh.id, x: sh.x, y: sh.y, w: sh.w, h: sh.h });
  }
  const swatchSet = new Set(targets.swatchIds ?? []);
  for (const sw of layout.swatches) {
    if (swatchSet.has(sw.id)) {
      const w = sw.width ?? 164;
      const h = sw.layout === "tall" ? 132 : 36;
      items.push({ kind: "swatch", id: sw.id, x: sw.x, y: sw.y, w, h });
    }
  }
  const pinSet = new Set(targets.pinIds ?? []);
  for (const p of layout.pins ?? []) {
    if (pinSet.has(p.id)) items.push({ kind: "pin", id: p.id, x: p.x, y: p.y, w: 32, h: 32 });
  }
  return items;
}

function applyAlignPositions(
  layout: MoodboardLayout,
  updates: ReadonlyMap<string, { x: number; y: number }>,
): MoodboardLayout {
  const cards = { ...layout.cards };
  for (const id of Object.keys(cards)) {
    const pos = updates.get(`card:${id}`);
    if (pos) cards[id] = { ...cards[id]!, x: pos.x, y: pos.y };
  }
  const shapes = (layout.shapes ?? []).map((sh) => {
    const pos = updates.get(`shape:${sh.id}`);
    return pos ? { ...sh, x: pos.x, y: pos.y } : sh;
  });
  const swatches = layout.swatches.map((sw) => {
    const pos = updates.get(`swatch:${sw.id}`);
    return pos ? { ...sw, x: pos.x, y: pos.y } : sw;
  });
  const pins = (layout.pins ?? []).map((p) => {
    const pos = updates.get(`pin:${p.id}`);
    if (!pos) return p;
    const dx = pos.x - p.x;
    const dy = pos.y - p.y;
    return { ...p, x: pos.x, y: pos.y, targetX: p.targetX + dx, targetY: p.targetY + dy };
  });
  return { ...layout, cards, shapes, swatches, pins };
}

/**
 * Align a mixed selection of cards, shapes, swatches, and callout pins along a common edge or centerline.
 */
export function alignMoodboardSelection(
  layout: MoodboardLayout,
  targets: MoodboardSelectionIds,
  edge: MoodboardAlignEdge,
  snapToGrid = false,
): MoodboardLayout {
  const items = collectAlignItems(layout, targets);
  if (items.length < 2) return layout;

  let anchor = 0;
  if (edge === "left") anchor = Math.min(...items.map((t) => t.x));
  else if (edge === "right") anchor = Math.max(...items.map((t) => t.x + t.w));
  else if (edge === "center") {
    const minX = Math.min(...items.map((t) => t.x));
    const maxX = Math.max(...items.map((t) => t.x + t.w));
    anchor = (minX + maxX) / 2;
  } else if (edge === "top") anchor = Math.min(...items.map((t) => t.y));
  else if (edge === "bottom") anchor = Math.max(...items.map((t) => t.y + t.h));
  else {
    const minY = Math.min(...items.map((t) => t.y));
    const maxY = Math.max(...items.map((t) => t.y + t.h));
    anchor = (minY + maxY) / 2;
  }

  const updates = new Map<string, { x: number; y: number }>();
  for (const item of items) {
    let x = item.x;
    let y = item.y;
    if (edge === "left") x = anchor;
    else if (edge === "center") x = anchor - item.w / 2;
    else if (edge === "right") x = anchor - item.w;
    else if (edge === "top") y = anchor;
    else if (edge === "middle") y = anchor - item.h / 2;
    else if (edge === "bottom") y = anchor - item.h;
    updates.set(`${item.kind}:${item.id}`, {
      x: snapMoodboardCoord(Math.max(0, x), snapToGrid),
      y: snapMoodboardCoord(Math.max(0, y), snapToGrid),
    });
  }
  return applyAlignPositions(layout, updates);
}

/**
 * Evenly distribute 3+ mixed Design Board items (cards, shapes, swatches, pins) along an axis.
 */
export function distributeMoodboardSelection(
  layout: MoodboardLayout,
  targets: MoodboardSelectionIds,
  axis: "horizontal" | "vertical",
  snapToGrid = false,
): MoodboardLayout {
  const items = collectAlignItems(layout, targets);
  if (items.length < 3) return layout;

  const sorted = [...items].sort((a, b) => (axis === "horizontal" ? a.x - b.x : a.y - b.y));
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const start = axis === "horizontal" ? first.x : first.y;
  const end = axis === "horizontal" ? last.x + last.w : last.y + last.h;
  const occupied = sorted.reduce((sum, t) => sum + (axis === "horizontal" ? t.w : t.h), 0);
  const gap = (end - start - occupied) / (sorted.length - 1);

  const updates = new Map<string, { x: number; y: number }>();
  let cursor = start;
  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i]!;
    if (i > 0 && i < sorted.length - 1) {
      updates.set(`${item.kind}:${item.id}`, {
        x: axis === "horizontal" ? snapMoodboardCoord(Math.max(0, cursor), snapToGrid) : item.x,
        y: axis === "vertical" ? snapMoodboardCoord(Math.max(0, cursor), snapToGrid) : item.y,
      });
    }
    cursor += (axis === "horizontal" ? item.w : item.h) + gap;
  }
  return applyAlignPositions(layout, updates);
}

/**
 * Arrange 2+ mixed Design Board items (cards, shapes, swatches, pins) into a clean
 * uniform grid or horizontal strip anchored at the selection's top-left corner.
 */
export function arrangeMoodboardSelectionGrid(
  layout: MoodboardLayout,
  targets: MoodboardSelectionIds,
  opts: { columns?: number; gap?: number; snapToGrid?: boolean } = {},
): MoodboardLayout {
  const items = collectAlignItems(layout, targets);
  if (items.length < 2) return layout;

  const snapToGrid = Boolean(opts.snapToGrid);
  const gap = Math.max(0, Math.min(200, Math.round(opts.gap ?? 24)));
  const cols = Math.max(1, Math.min(items.length, Math.round(opts.columns ?? 3)));
  const originX = Math.min(...items.map((t) => t.x));
  const originY = Math.min(...items.map((t) => t.y));

  // Preserve reading order (roughly top-to-bottom bands, then left-to-right).
  const sorted = [...items].sort((a, b) => {
    const dy = a.y - b.y;
    if (Math.abs(dy) > 40) return dy;
    return a.x - b.x;
  });

  const colWidths = new Array<number>(cols).fill(0);
  const rowCount = Math.ceil(sorted.length / cols);
  const rowHeights = new Array<number>(rowCount).fill(0);
  sorted.forEach((item, idx) => {
    const c = idx % cols;
    const r = Math.floor(idx / cols);
    colWidths[c] = Math.max(colWidths[c]!, item.w);
    rowHeights[r] = Math.max(rowHeights[r]!, item.h);
  });

  const colX = new Array<number>(cols).fill(originX);
  for (let c = 1; c < cols; c++) {
    colX[c] = colX[c - 1]! + colWidths[c - 1]! + gap;
  }
  const rowY = new Array<number>(rowCount).fill(originY);
  for (let r = 1; r < rowCount; r++) {
    rowY[r] = rowY[r - 1]! + rowHeights[r - 1]! + gap;
  }

  const updates = new Map<string, { x: number; y: number }>();
  sorted.forEach((item, idx) => {
    const c = idx % cols;
    const r = Math.floor(idx / cols);
    updates.set(`${item.kind}:${item.id}`, {
      x: snapMoodboardCoord(Math.max(0, colX[c]!), snapToGrid),
      y: snapMoodboardCoord(Math.max(0, rowY[r]!), snapToGrid),
    });
  });
  return applyAlignPositions(layout, updates);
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
  kind?: "align" | "spacing";
  label?: string;
}

export interface MoodboardRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Collect visible peer bounding boxes across cards, frames, shapes, and swatches for magnetic
 * alignment and equal-spacing snap guides, excluding the actively dragged item(s) and their group.
 */
export function collectMoodboardSnapPeers(
  layout: MoodboardLayout,
  exclude?: {
    rowIds?: ReadonlySet<string>;
    frameIds?: ReadonlySet<string>;
    shapeIds?: ReadonlySet<string>;
    swatchIds?: ReadonlySet<string>;
    groupIds?: ReadonlySet<string>;
  },
): MoodboardRect[] {
  const peers: MoodboardRect[] = [];
  const skipGroup = (gid?: string) => Boolean(gid && exclude?.groupIds?.has(gid));

  for (const [id, b] of Object.entries(layout.cards)) {
    if (b.hidden || exclude?.rowIds?.has(id) || skipGroup(b.groupId)) continue;
    peers.push({ x: b.x, y: b.y, w: b.w, h: b.h });
  }
  for (const f of layout.frames) {
    if (exclude?.frameIds?.has(f.id)) continue;
    peers.push({ x: f.x, y: f.y, w: f.w, h: f.h });
  }
  for (const sh of layout.shapes ?? []) {
    if (sh.hidden || exclude?.shapeIds?.has(sh.id) || skipGroup(sh.groupId)) continue;
    peers.push({ x: sh.x, y: sh.y, w: sh.w, h: sh.h });
  }
  for (const sw of layout.swatches) {
    if (exclude?.swatchIds?.has(sw.id) || skipGroup(sw.groupId)) continue;
    peers.push({
      x: sw.x,
      y: sw.y,
      w: sw.width ?? (sw.layout === "tall" ? 184 : 224),
      h: sw.layout === "tall" ? 186 : 68,
    });
  }
  return peers;
}

/**
 * Snap a moving item against peers' left/center/right X and top/middle/bottom Y alignments
 * within `threshold` px, plus equal-spacing gap snapping when no alignment snapped on an axis.
 */
export function computeMoodboardSnapGuides(
  moving: MoodboardRect,
  others: ReadonlyArray<MoodboardRect>,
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
            kind: "align",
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
            kind: "align",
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

  // Equal-gap spacing hints along X (when no X alignment guide already matched).
  if (!xGuide) {
    const bandY = others
      .filter((p) => p.y + p.h >= moving.y - 12 && p.y <= moving.y + moving.h + 12)
      .sort((a, b) => a.x - b.x);
    let bestSpacingDx = threshold + 1;
    let xSpacing: MoodboardSnapGuide[] | null = null;
    for (let i = 0; i < bandY.length; i++) {
      for (let j = i + 1; j < bandY.length; j++) {
        const a = bandY[i]!;
        const b = bandY[j]!;
        if (b.x < a.x + a.w) continue;
        const gap = b.x - (a.x + a.w);
        const yMid = Math.round(
          (Math.max(moving.y, Math.min(a.y, b.y)) + Math.min(moving.y + moving.h, Math.max(a.y + a.h, b.y + b.h))) / 2,
        );
        // Right continuation: a -> b -> moving
        if (gap >= 4 && gap <= 400) {
          const targetX = b.x + b.w + gap;
          const diff = Math.abs(moving.x - targetX);
          if (diff <= threshold && diff < bestSpacingDx) {
            bestSpacingDx = diff;
            snappedX = Math.max(0, Math.round(targetX));
            const label = `${Math.round(gap)}px`;
            xSpacing = [
              { axis: "y", kind: "spacing", pos: yMid, from: Math.round(a.x + a.w), to: Math.round(b.x), label },
              { axis: "y", kind: "spacing", pos: yMid, from: Math.round(b.x + b.w), to: snappedX, label },
            ];
          }
          // Left continuation: moving -> a -> b
          const leftTargetX = a.x - gap - moving.w;
          const leftDiff = Math.abs(moving.x - leftTargetX);
          if (leftTargetX >= 0 && leftDiff <= threshold && leftDiff < bestSpacingDx) {
            bestSpacingDx = leftDiff;
            snappedX = Math.round(leftTargetX);
            const label = `${Math.round(gap)}px`;
            xSpacing = [
              { axis: "y", kind: "spacing", pos: yMid, from: Math.round(snappedX + moving.w), to: Math.round(a.x), label },
              { axis: "y", kind: "spacing", pos: yMid, from: Math.round(a.x + a.w), to: Math.round(b.x), label },
            ];
          }
        }
        // Center between: a -> moving -> b
        if (moving.x >= a.x + a.w + 4 && b.x >= moving.x + moving.w + 4) {
          const leftGap = moving.x - (a.x + a.w);
          const rightGap = b.x - (moving.x + moving.w);
          const gapDiff = Math.abs(leftGap - rightGap);
          if (gapDiff <= threshold * 2 && gapDiff / 2 < bestSpacingDx) {
            const avgGap = (leftGap + rightGap) / 2;
            bestSpacingDx = gapDiff / 2;
            snappedX = Math.max(0, Math.round(a.x + a.w + avgGap));
            const label = `${Math.round(avgGap)}px`;
            xSpacing = [
              { axis: "y", kind: "spacing", pos: yMid, from: Math.round(a.x + a.w), to: snappedX, label },
              { axis: "y", kind: "spacing", pos: yMid, from: Math.round(snappedX + moving.w), to: Math.round(b.x), label },
            ];
          }
        }
      }
    }
    if (xSpacing) guides.push(...xSpacing);
  }

  // Equal-gap spacing hints along Y (when no Y alignment guide already matched).
  if (!yGuide) {
    const bandX = others
      .filter((p) => p.x + p.w >= moving.x - 12 && p.x <= moving.x + moving.w + 12)
      .sort((a, b) => a.y - b.y);
    let bestSpacingDy = threshold + 1;
    let ySpacing: MoodboardSnapGuide[] | null = null;
    for (let i = 0; i < bandX.length; i++) {
      for (let j = i + 1; j < bandX.length; j++) {
        const a = bandX[i]!;
        const b = bandX[j]!;
        if (b.y < a.y + a.h) continue;
        const gap = b.y - (a.y + a.h);
        const xMid = Math.round(
          (Math.max(moving.x, Math.min(a.x, b.x)) + Math.min(moving.x + moving.w, Math.max(a.x + a.w, b.x + b.w))) / 2,
        );
        // Bottom continuation: a -> b -> moving
        if (gap >= 4 && gap <= 400) {
          const targetY = b.y + b.h + gap;
          const diff = Math.abs(moving.y - targetY);
          if (diff <= threshold && diff < bestSpacingDy) {
            bestSpacingDy = diff;
            snappedY = Math.max(0, Math.round(targetY));
            const label = `${Math.round(gap)}px`;
            ySpacing = [
              { axis: "x", kind: "spacing", pos: xMid, from: Math.round(a.y + a.h), to: Math.round(b.y), label },
              { axis: "x", kind: "spacing", pos: xMid, from: Math.round(b.y + b.h), to: snappedY, label },
            ];
          }
          // Top continuation: moving -> a -> b
          const topTargetY = a.y - gap - moving.h;
          const topDiff = Math.abs(moving.y - topTargetY);
          if (topTargetY >= 0 && topDiff <= threshold && topDiff < bestSpacingDy) {
            bestSpacingDy = topDiff;
            snappedY = Math.round(topTargetY);
            const label = `${Math.round(gap)}px`;
            ySpacing = [
              { axis: "x", kind: "spacing", pos: xMid, from: Math.round(snappedY + moving.h), to: Math.round(a.y), label },
              { axis: "x", kind: "spacing", pos: xMid, from: Math.round(a.y + a.h), to: Math.round(b.y), label },
            ];
          }
        }
        // Center between: a -> moving -> b
        if (moving.y >= a.y + a.h + 4 && b.y >= moving.y + moving.h + 4) {
          const topGap = moving.y - (a.y + a.h);
          const botGap = b.y - (moving.y + moving.h);
          const gapDiff = Math.abs(topGap - botGap);
          if (gapDiff <= threshold * 2 && gapDiff / 2 < bestSpacingDy) {
            const avgGap = (topGap + botGap) / 2;
            bestSpacingDy = gapDiff / 2;
            snappedY = Math.max(0, Math.round(a.y + a.h + avgGap));
            const label = `${Math.round(avgGap)}px`;
            ySpacing = [
              { axis: "x", kind: "spacing", pos: xMid, from: Math.round(a.y + a.h), to: snappedY, label },
              { axis: "x", kind: "spacing", pos: xMid, from: Math.round(snappedY + moving.h), to: Math.round(b.y), label },
            ];
          }
        }
      }
    }
    if (ySpacing) guides.push(...ySpacing);
  }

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

export interface MoodboardItemRefSet {
  rowIds?: readonly string[];
  shapeIds?: readonly string[];
  swatchIds?: readonly string[];
  pinIds?: readonly string[];
}

/**
 * Assign a shared `groupId` to 2+ selected Design Board items (cards, shapes, swatches, pins)
 * so dragging or arrow-nudging any member moves the locked assembly in a single undo step.
 */
export function groupMoodboardItems(
  layout: MoodboardLayout,
  selection: MoodboardItemRefSet,
  groupId: string,
): { layout: MoodboardLayout; count: number } {
  const rowSet = new Set((selection.rowIds ?? []).filter((id) => Boolean(layout.cards[id])));
  const shapeSet = new Set((selection.shapeIds ?? []).filter((id) => (layout.shapes ?? []).some((s) => s.id === id)));
  const swatchSet = new Set((selection.swatchIds ?? []).filter((id) => layout.swatches.some((s) => s.id === id)));
  const pinSet = new Set((selection.pinIds ?? []).filter((id) => (layout.pins ?? []).some((p) => p.id === id)));
  const count = rowSet.size + shapeSet.size + swatchSet.size + pinSet.size;
  if (count < 2) return { layout, count: 0 };

  const nextCards: Record<string, MoodboardCardLayout> = { ...layout.cards };
  for (const id of rowSet) {
    nextCards[id] = { ...nextCards[id]!, groupId };
  }
  const nextShapes = (layout.shapes ?? []).map((sh) => (shapeSet.has(sh.id) ? { ...sh, groupId } : sh));
  const nextSwatches = layout.swatches.map((sw) => (swatchSet.has(sw.id) ? { ...sw, groupId } : sw));
  const nextPins = layout.pins ? layout.pins.map((p) => (pinSet.has(p.id) ? { ...p, groupId } : p)) : undefined;

  return {
    layout: {
      ...layout,
      cards: nextCards,
      shapes: nextShapes,
      swatches: nextSwatches,
      ...(nextPins !== undefined ? { pins: nextPins } : {}),
    },
    count,
  };
}

/**
 * Strip `groupId` from any Design Board item matching explicit `groupIds` or the groups of the
 * referenced cards/shapes/swatches/pins.
 */
export function ungroupMoodboardItems(
  layout: MoodboardLayout,
  opts: MoodboardItemRefSet & { groupIds?: readonly string[] },
): { layout: MoodboardLayout; ungrouped: number } {
  const targetGroups = new Set((opts.groupIds ?? []).filter(Boolean));
  const directRows = new Set(opts.rowIds ?? []);
  const directShapes = new Set(opts.shapeIds ?? []);
  const directSwatches = new Set(opts.swatchIds ?? []);
  const directPins = new Set(opts.pinIds ?? []);

  for (const id of directRows) {
    const g = layout.cards[id]?.groupId;
    if (g) targetGroups.add(g);
  }
  for (const sh of layout.shapes ?? []) {
    if (directShapes.has(sh.id) && sh.groupId) targetGroups.add(sh.groupId);
  }
  for (const sw of layout.swatches) {
    if (directSwatches.has(sw.id) && sw.groupId) targetGroups.add(sw.groupId);
  }
  for (const pin of layout.pins ?? []) {
    if (directPins.has(pin.id) && pin.groupId) targetGroups.add(pin.groupId);
  }

  let ungrouped = 0;
  const nextCards: Record<string, MoodboardCardLayout> = { ...layout.cards };
  for (const [id, box] of Object.entries(layout.cards)) {
    if ((box.groupId && targetGroups.has(box.groupId)) || directRows.has(id)) {
      if (box.groupId !== undefined) {
        const { groupId: _drop, ...rest } = box;
        nextCards[id] = rest;
        ungrouped += 1;
      }
    }
  }
  const nextShapes = (layout.shapes ?? []).map((sh) => {
    if ((sh.groupId && targetGroups.has(sh.groupId)) || directShapes.has(sh.id)) {
      if (sh.groupId !== undefined) {
        const { groupId: _drop, ...rest } = sh;
        ungrouped += 1;
        return rest;
      }
    }
    return sh;
  });
  const nextSwatches = layout.swatches.map((sw) => {
    if ((sw.groupId && targetGroups.has(sw.groupId)) || directSwatches.has(sw.id)) {
      if (sw.groupId !== undefined) {
        const { groupId: _drop, ...rest } = sw;
        ungrouped += 1;
        return rest;
      }
    }
    return sw;
  });
  const nextPins = layout.pins
    ? layout.pins.map((p) => {
        if ((p.groupId && targetGroups.has(p.groupId)) || directPins.has(p.id)) {
          if (p.groupId !== undefined) {
            const { groupId: _drop, ...rest } = p;
            ungrouped += 1;
            return rest;
          }
        }
        return p;
      })
    : undefined;

  if (ungrouped === 0) return { layout, ungrouped: 0 };
  return {
    layout: {
      ...layout,
      cards: nextCards,
      shapes: nextShapes,
      swatches: nextSwatches,
      ...(nextPins !== undefined ? { pins: nextPins } : {}),
    },
    ungrouped,
  };
}

/**
 * Resize a Section Frame snugly around the cards, swatches, shapes, and callout pins centered
 * inside its bounds. No-op (`fitted: false`) when no items reside inside the frame.
 */
export function fitMoodboardFrameToContents(
  layout: MoodboardLayout,
  frameId: string,
  opts?: { padding?: number; headerHeight?: number },
): { layout: MoodboardLayout; fitted: boolean; count: number } {
  const frame = layout.frames.find((f) => f.id === frameId);
  if (!frame) return { layout, fitted: false, count: 0 };

  const padding = opts?.padding ?? 28;
  const headerHeight = opts?.headerHeight ?? 44;
  const inBounds = (cx: number, cy: number) =>
    cx >= frame.x && cx <= frame.x + frame.w && cy >= frame.y && cy <= frame.y + frame.h;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let count = 0;

  const include = (x: number, y: number, w: number, h: number) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
    count += 1;
  };

  for (const box of Object.values(layout.cards)) {
    if (box.hidden) continue;
    if (inBounds(box.x + box.w / 2, box.y + box.h / 2)) {
      include(box.x, box.y, box.w, box.h);
    }
  }
  for (const sw of layout.swatches) {
    const swW = sw.width ?? (sw.layout === "tall" ? 184 : 224);
    const swH = sw.layout === "tall" ? 186 : 76;
    if (inBounds(sw.x + swW / 2, sw.y + swH / 2)) {
      include(sw.x, sw.y, swW, swH);
    }
  }
  for (const sh of layout.shapes ?? []) {
    if (sh.hidden) continue;
    if (inBounds(sh.x + sh.w / 2, sh.y + sh.h / 2)) {
      include(sh.x, sh.y, sh.w, sh.h);
    }
  }
  for (const pin of layout.pins ?? []) {
    if (inBounds(pin.x, pin.y) || inBounds(pin.targetX, pin.targetY)) {
      include(Math.min(pin.x - 16, pin.targetX - 8), Math.min(pin.y - 16, pin.targetY - 8), 80, 32);
    }
  }

  if (count === 0 || !Number.isFinite(minX)) {
    return { layout, fitted: false, count: 0 };
  }

  const nx = snapMoodboardCoord(Math.max(0, minX - padding), layout.snapToGrid);
  const ny = snapMoodboardCoord(Math.max(0, minY - padding - headerHeight), layout.snapToGrid);
  const nw = Math.max(200, Math.min(2400, snapMoodboardCoord(maxX + padding - nx, layout.snapToGrid)));
  const nh = Math.max(150, Math.min(2400, snapMoodboardCoord(maxY + padding - ny, layout.snapToGrid)));

  return {
    layout: {
      ...layout,
      frames: layout.frames.map((f) => (f.id === frameId ? { ...f, x: nx, y: ny, w: nw, h: nh } : f)),
    },
    fitted: true,
    count,
  };
}

/**
 * Apply frame treatment, tint background, and/or client approval stamp across multiple placed cards
 * in a single layout update.
 */
export function batchUpdateMoodboardCards(
  layout: MoodboardLayout,
  rowIds: readonly string[],
  patch: {
    frame?: MoodboardFrameStyle;
    bgColor?: string | null;
    approval?: MoodboardApproval | null;
  },
): { layout: MoodboardLayout; updated: number } {
  const nextCards: Record<string, MoodboardCardLayout> = { ...layout.cards };
  let updated = 0;

  for (const id of rowIds) {
    const existing = nextCards[id];
    if (!existing) continue;
    const nextCard: MoodboardCardLayout = { ...existing };
    if (patch.frame !== undefined) nextCard.frame = patch.frame;
    if (patch.bgColor === null) delete nextCard.bgColor;
    else if (patch.bgColor !== undefined) nextCard.bgColor = patch.bgColor;
    if (patch.approval === null) delete nextCard.approval;
    else if (patch.approval !== undefined) nextCard.approval = patch.approval;
    nextCards[id] = nextCard;
    updated += 1;
  }

  if (updated === 0) return { layout, updated: 0 };
  return { layout: { ...layout, cards: nextCards }, updated };
}

/**
 * Duplicate selected Design Board shapes, swatches, and callout pins with a clean `(dx, dy)`
 * offset while detaching copied items from source `groupId` links.
 */
export function duplicateMoodboardNonCardItems(
  layout: MoodboardLayout,
  sel: MoodboardItemRefSet,
  idGen: { shape: () => string; swatch: () => string; pin: () => string },
  offset = 24,
): {
  layout: MoodboardLayout;
  duplicated: number;
  newShapeIds: string[];
  newSwatchIds: string[];
  newPinIds: string[];
} {
  const shapeSet = new Set(sel.shapeIds ?? []);
  const swatchSet = new Set(sel.swatchIds ?? []);
  const pinSet = new Set(sel.pinIds ?? []);

  const extraShapes: MoodboardShape[] = [];
  const newShapeIds: string[] = [];
  for (const sh of layout.shapes ?? []) {
    if (!shapeSet.has(sh.id)) continue;
    const id = idGen.shape() as MoodboardShape["id"];
    const { groupId: _drop, ...rest } = sh;
    extraShapes.push({
      ...rest,
      id,
      x: snapMoodboardCoord(sh.x + offset, layout.snapToGrid),
      y: snapMoodboardCoord(sh.y + offset, layout.snapToGrid),
    });
    newShapeIds.push(id);
  }

  const extraSwatches: MoodboardSwatch[] = [];
  const newSwatchIds: string[] = [];
  for (const sw of layout.swatches) {
    if (!swatchSet.has(sw.id)) continue;
    const id = idGen.swatch() as MoodboardSwatch["id"];
    const { groupId: _drop, ...rest } = sw;
    extraSwatches.push({
      ...rest,
      id,
      x: snapMoodboardCoord(sw.x + offset, layout.snapToGrid),
      y: snapMoodboardCoord(sw.y + offset, layout.snapToGrid),
    });
    newSwatchIds.push(id);
  }

  const extraPins: MoodboardPin[] = [];
  const newPinIds: string[] = [];
  for (const pin of layout.pins ?? []) {
    if (!pinSet.has(pin.id)) continue;
    const id = idGen.pin() as MoodboardPin["id"];
    const { groupId: _drop, ...rest } = pin;
    const nx = snapMoodboardCoord(pin.x + offset, layout.snapToGrid);
    const ny = snapMoodboardCoord(pin.y + offset, layout.snapToGrid);
    const adx = nx - pin.x;
    const ady = ny - pin.y;
    extraPins.push({
      ...rest,
      id,
      x: nx,
      y: ny,
      targetX: Math.max(0, Math.round(pin.targetX + adx)),
      targetY: Math.max(0, Math.round(pin.targetY + ady)),
    });
    newPinIds.push(id);
  }

  const duplicated = newShapeIds.length + newSwatchIds.length + newPinIds.length;
  if (duplicated === 0) {
    return { layout, duplicated: 0, newShapeIds, newSwatchIds, newPinIds };
  }

  return {
    layout: {
      ...layout,
      shapes: [...(layout.shapes ?? []), ...extraShapes],
      swatches: [...layout.swatches, ...extraSwatches],
      ...(extraPins.length > 0 || layout.pins ? { pins: [...(layout.pins ?? []), ...extraPins] } : {}),
    },
    duplicated,
    newShapeIds,
    newSwatchIds,
    newPinIds,
  };
}

/**
 * Nudge selected Design Board items (and any peers sharing their `groupId`) by `(dx, dy)`
 * while clamping coordinates to `>= 0` and respecting `pinned` / `locked` flags.
 * Defaults to exact `1px`/`16px` steps (`opts.snap = false`) for fine keyboard positioning.
 */
export function nudgeMoodboardSelection(
  layout: MoodboardLayout,
  target: MoodboardItemRefSet,
  dx: number,
  dy: number,
  opts?: { snap?: boolean },
): { layout: MoodboardLayout; changed: boolean } {
  if (dx === 0 && dy === 0) return { layout, changed: false };
  const rowSet = new Set(target.rowIds ?? []);
  const shapeSet = new Set(target.shapeIds ?? []);
  const swatchSet = new Set(target.swatchIds ?? []);
  const pinSet = new Set(target.pinIds ?? []);

  const groupIds = new Set<string>();
  for (const id of rowSet) {
    const g = layout.cards[id]?.groupId;
    if (g) groupIds.add(g);
  }
  for (const sh of layout.shapes ?? []) {
    if (shapeSet.has(sh.id) && sh.groupId) groupIds.add(sh.groupId);
  }
  for (const sw of layout.swatches) {
    if (swatchSet.has(sw.id) && sw.groupId) groupIds.add(sw.groupId);
  }
  for (const pin of layout.pins ?? []) {
    if (pinSet.has(pin.id) && pin.groupId) groupIds.add(pin.groupId);
  }

  if (groupIds.size > 0) {
    for (const [id, box] of Object.entries(layout.cards)) {
      if (box.groupId && groupIds.has(box.groupId)) rowSet.add(id);
    }
    for (const sh of layout.shapes ?? []) {
      if (sh.groupId && groupIds.has(sh.groupId)) shapeSet.add(sh.id);
    }
    for (const sw of layout.swatches) {
      if (sw.groupId && groupIds.has(sw.groupId)) swatchSet.add(sw.id);
    }
    for (const pin of layout.pins ?? []) {
      if (pin.groupId && groupIds.has(pin.groupId)) pinSet.add(pin.id);
    }
  }

  const snap = Boolean(opts?.snap && layout.snapToGrid);
  const coord = (v: number) => snapMoodboardCoord(Math.max(0, v), snap);
  let changed = false;

  const nextCards: Record<string, MoodboardCardLayout> = { ...layout.cards };
  for (const id of rowSet) {
    const box = layout.cards[id];
    if (!box || box.pinned) continue;
    const nx = coord(box.x + dx);
    const ny = coord(box.y + dy);
    if (nx !== box.x || ny !== box.y) {
      nextCards[id] = { ...box, x: nx, y: ny };
      changed = true;
    }
  }

  const nextShapes = (layout.shapes ?? []).map((sh) => {
    if (!shapeSet.has(sh.id) || sh.locked) return sh;
    const nx = coord(sh.x + dx);
    const ny = coord(sh.y + dy);
    if (nx === sh.x && ny === sh.y) return sh;
    changed = true;
    return { ...sh, x: nx, y: ny };
  });

  const nextSwatches = layout.swatches.map((sw) => {
    if (!swatchSet.has(sw.id)) return sw;
    const nx = coord(sw.x + dx);
    const ny = coord(sw.y + dy);
    if (nx === sw.x && ny === sw.y) return sw;
    changed = true;
    return { ...sw, x: nx, y: ny };
  });

  const nextPins = layout.pins
    ? layout.pins.map((p) => {
        if (!pinSet.has(p.id)) return p;
        const nx = coord(p.x + dx);
        const ny = coord(p.y + dy);
        const adx = nx - p.x;
        const ady = ny - p.y;
        const ntx = Math.max(0, Math.round(p.targetX + adx));
        const nty = Math.max(0, Math.round(p.targetY + ady));
        if (nx === p.x && ny === p.y && ntx === p.targetX && nty === p.targetY) return p;
        changed = true;
        return { ...p, x: nx, y: ny, targetX: ntx, targetY: nty };
      })
    : undefined;

  if (!changed) return { layout, changed: false };
  return {
    layout: {
      ...layout,
      cards: nextCards,
      shapes: nextShapes,
      swatches: nextSwatches,
      ...(nextPins !== undefined ? { pins: nextPins } : {}),
    },
    changed: true,
  };
}

function translateGroupPeers(
  layout: MoodboardLayout,
  groupIds: ReadonlySet<string>,
  adx: number,
  ady: number,
  skip: { rowIds?: ReadonlySet<string>; shapeId?: string; swatchId?: string; pinId?: string },
): MoodboardLayout {
  if (groupIds.size === 0 || (adx === 0 && ady === 0)) return layout;
  let cardsChanged = false;
  const nextCards = { ...layout.cards };
  for (const [id, box] of Object.entries(layout.cards)) {
    if (skip.rowIds?.has(id) || box.pinned || !box.groupId || !groupIds.has(box.groupId)) continue;
    const nx = Math.max(0, Math.round(box.x + adx));
    const ny = Math.max(0, Math.round(box.y + ady));
    if (nx !== box.x || ny !== box.y) {
      nextCards[id] = { ...box, x: nx, y: ny };
      cardsChanged = true;
    }
  }
  const nextShapes = (layout.shapes ?? []).map((sh) => {
    if (sh.id === skip.shapeId || sh.locked || !sh.groupId || !groupIds.has(sh.groupId)) return sh;
    return { ...sh, x: Math.max(0, Math.round(sh.x + adx)), y: Math.max(0, Math.round(sh.y + ady)) };
  });
  const nextSwatches = layout.swatches.map((sw) => {
    if (sw.id === skip.swatchId || !sw.groupId || !groupIds.has(sw.groupId)) return sw;
    return { ...sw, x: Math.max(0, Math.round(sw.x + adx)), y: Math.max(0, Math.round(sw.y + ady)) };
  });
  const nextPins = layout.pins
    ? layout.pins.map((p) => {
        if (p.id === skip.pinId || !p.groupId || !groupIds.has(p.groupId)) return p;
        const nx = Math.max(0, Math.round(p.x + adx));
        const ny = Math.max(0, Math.round(p.y + ady));
        return {
          ...p,
          x: nx,
          y: ny,
          targetX: Math.max(0, Math.round(p.targetX + (nx - p.x))),
          targetY: Math.max(0, Math.round(p.targetY + (ny - p.y))),
        };
      })
    : undefined;
  return {
    ...layout,
    cards: cardsChanged ? nextCards : layout.cards,
    shapes: nextShapes,
    swatches: nextSwatches,
    ...(nextPins !== undefined ? { pins: nextPins } : {}),
  };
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
  | { kind: "shapeResize"; shapeId: string; origW: number; origH: number }
  | { kind: "pinMove"; pinId: string; origX: number; origY: number }
  | { kind: "pinTargetMove"; pinId: string; origX: number; origY: number };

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
  opts?: { preserveAspect?: boolean; moveChildren?: boolean; bypassSnap?: boolean },
): { layout: MoodboardLayout; guides: MoodboardSnapGuide[]; changed: boolean } {
  if (dx === 0 && dy === 0) return { layout: baseLayout, guides: [], changed: false };
  const bypassSnap = Boolean(opts?.bypassSnap);
  const gridSnap = (v: number) => (bypassSnap ? Math.round(v) : snapMoodboardCoord(v, baseLayout.snapToGrid));
  const hasGuideForAxis = (guides: readonly MoodboardSnapGuide[], axis: "x" | "y") =>
    guides.some((g) => (g.kind === "spacing" ? g.axis !== axis : g.axis === axis));

  if (op.kind === "cardMove") {
    const entryIds = Object.keys(op.origins);
    if (entryIds.length === 0) return { layout: baseLayout, guides: [], changed: false };
    const nextCards = { ...baseLayout.cards };
    let guides: MoodboardSnapGuide[] = [];
    let changed = false;

    let adx = 0;
    let ady = 0;
    const activeGroupIds = new Set<string>();
    const movedRowIds = new Set(entryIds);

    if (entryIds.length === 1) {
      const singleId = entryIds[0]!;
      const orig = op.origins[singleId]!;
      if (orig.box.groupId) activeGroupIds.add(orig.box.groupId);
      const rawX = Math.max(0, orig.x + dx);
      const rawY = Math.max(0, orig.y + dy);
      let nx = gridSnap(rawX);
      let ny = gridSnap(rawY);
      if (!bypassSnap) {
        const peers = collectMoodboardSnapPeers(baseLayout, {
          rowIds: new Set([singleId]),
          groupIds: activeGroupIds.size > 0 ? activeGroupIds : undefined,
        });
        const guideSnap = computeMoodboardSnapGuides({ x: rawX, y: rawY, w: orig.box.w, h: orig.box.h }, peers, 8);
        guides = guideSnap.guides;
        nx = hasGuideForAxis(guides, "x") ? guideSnap.x : gridSnap(rawX);
        ny = hasGuideForAxis(guides, "y") ? guideSnap.y : gridSnap(rawY);
      }
      if (nx !== orig.x || ny !== orig.y) {
        changed = true;
        adx = nx - orig.x;
        ady = ny - orig.y;
        nextCards[singleId] = { ...orig.box, x: nx, y: ny };
      }
    } else {
      for (const [id, orig] of Object.entries(op.origins)) {
        if (orig.box.groupId) activeGroupIds.add(orig.box.groupId);
        const nx = gridSnap(Math.max(0, orig.x + dx));
        const ny = gridSnap(Math.max(0, orig.y + dy));
        if (nx !== orig.x || ny !== orig.y) {
          changed = true;
          adx = nx - orig.x;
          ady = ny - orig.y;
        }
        nextCards[id] = { ...orig.box, x: nx, y: ny };
      }
    }

    if (!changed) return { layout: baseLayout, guides, changed: false };
    let outLayout: MoodboardLayout = { ...baseLayout, cards: nextCards };
    if (activeGroupIds.size > 0) {
      outLayout = translateGroupPeers(outLayout, activeGroupIds, adx, ady, { rowIds: movedRowIds });
    }
    return { layout: outLayout, guides, changed: true };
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
    const moveChildren = opts?.moveChildren !== false;
    const inFrame = (cx: number, cy: number) =>
      cx >= target.x && cx <= target.x + target.w && cy >= target.y && cy <= target.y + target.h;
    const rawX = Math.max(0, op.origX + dx);
    const rawY = Math.max(0, op.origY + dy);
    let nx = gridSnap(rawX);
    let ny = gridSnap(rawY);
    let guides: MoodboardSnapGuide[] = [];
    if (!bypassSnap) {
      const childRowIds = new Set<string>();
      const childSwatchIds = new Set<string>();
      const childShapeIds = new Set<string>();
      if (moveChildren) {
        for (const [rid, c] of Object.entries(baseLayout.cards)) {
          if (!c.pinned && inFrame(c.x + c.w / 2, c.y + c.h / 2)) childRowIds.add(rid);
        }
        for (const sw of baseLayout.swatches) {
          const swW = sw.width ?? 200;
          const swH = sw.layout === "tall" ? 160 : 72;
          if (inFrame(sw.x + swW / 2, sw.y + swH / 2)) childSwatchIds.add(sw.id);
        }
        for (const sh of baseLayout.shapes ?? []) {
          if (!sh.locked && inFrame(sh.x + sh.w / 2, sh.y + sh.h / 2)) childShapeIds.add(sh.id);
        }
      }
      const peers = collectMoodboardSnapPeers(baseLayout, {
        frameIds: new Set([op.frameId]),
        rowIds: childRowIds,
        swatchIds: childSwatchIds,
        shapeIds: childShapeIds,
      });
      const guideSnap = computeMoodboardSnapGuides({ x: rawX, y: rawY, w: target.w, h: target.h }, peers, 8);
      guides = guideSnap.guides;
      nx = hasGuideForAxis(guides, "x") ? guideSnap.x : gridSnap(rawX);
      ny = hasGuideForAxis(guides, "y") ? guideSnap.y : gridSnap(rawY);
    }
    if (nx === target.x && ny === target.y) return { layout: baseLayout, guides, changed: false };
    const adx = nx - target.x;
    const ady = ny - target.y;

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
      guides,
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
    const swW = target.width ?? (target.layout === "tall" ? 184 : 224);
    const swH = target.layout === "tall" ? 186 : 68;
    const rawX = Math.max(0, op.origX + dx);
    const rawY = Math.max(0, op.origY + dy);
    let guides: MoodboardSnapGuide[] = [];
    let nx = gridSnap(rawX);
    let ny = gridSnap(rawY);
    if (!bypassSnap) {
      const peers = collectMoodboardSnapPeers(baseLayout, {
        swatchIds: new Set([op.swatchId]),
        groupIds: target.groupId ? new Set([target.groupId]) : undefined,
      });
      const guideSnap = computeMoodboardSnapGuides({ x: rawX, y: rawY, w: swW, h: swH }, peers, 8);
      guides = guideSnap.guides;
      nx = hasGuideForAxis(guides, "x") ? guideSnap.x : gridSnap(rawX);
      ny = hasGuideForAxis(guides, "y") ? guideSnap.y : gridSnap(rawY);
    }
    if (nx === target.x && ny === target.y) return { layout: baseLayout, guides, changed: false };
    const adx = nx - target.x;
    const ady = ny - target.y;
    let outLayout: MoodboardLayout = {
      ...baseLayout,
      swatches: baseLayout.swatches.map((sw) => (sw.id === op.swatchId ? { ...sw, x: nx, y: ny } : sw)),
    };
    if (target.groupId) {
      outLayout = translateGroupPeers(outLayout, new Set([target.groupId]), adx, ady, { swatchId: op.swatchId });
    }
    return {
      layout: outLayout,
      guides,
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
    let guides: MoodboardSnapGuide[] = [];
    let nx = gridSnap(rawX);
    let ny = gridSnap(rawY);
    if (!bypassSnap) {
      const peers = collectMoodboardSnapPeers(baseLayout, {
        shapeIds: new Set([op.shapeId]),
        groupIds: target.groupId ? new Set([target.groupId]) : undefined,
      });
      const guideSnap = computeMoodboardSnapGuides({ x: rawX, y: rawY, w: target.w, h: target.h }, peers, 8);
      guides = guideSnap.guides;
      nx = hasGuideForAxis(guides, "x") ? guideSnap.x : gridSnap(rawX);
      ny = hasGuideForAxis(guides, "y") ? guideSnap.y : gridSnap(rawY);
    }
    if (nx === target.x && ny === target.y) return { layout: baseLayout, guides, changed: false };
    const adx = nx - target.x;
    const ady = ny - target.y;
    let outLayout: MoodboardLayout = {
      ...baseLayout,
      shapes: curShapes.map((sh) => (sh.id === op.shapeId ? { ...sh, x: nx, y: ny } : sh)),
    };
    if (target.groupId) {
      outLayout = translateGroupPeers(outLayout, new Set([target.groupId]), adx, ady, { shapeId: op.shapeId });
    }
    return {
      layout: outLayout,
      guides,
      changed: true,
    };
  }

  if (op.kind === "pinMove") {
    const curPins = baseLayout.pins ?? [];
    const target = curPins.find((p) => p.id === op.pinId);
    if (!target) return { layout: baseLayout, guides: [], changed: false };
    const nx = snapMoodboardCoord(Math.max(0, op.origX + dx), baseLayout.snapToGrid);
    const ny = snapMoodboardCoord(Math.max(0, op.origY + dy), baseLayout.snapToGrid);
    if (nx === target.x && ny === target.y) return { layout: baseLayout, guides: [], changed: false };
    const adx = nx - target.x;
    const ady = ny - target.y;
    let outLayout: MoodboardLayout = {
      ...baseLayout,
      pins: curPins.map((p) =>
        p.id === op.pinId
          ? {
              ...p,
              x: nx,
              y: ny,
              targetX: Math.max(0, Math.round(p.targetX + adx)),
              targetY: Math.max(0, Math.round(p.targetY + ady)),
            }
          : p,
      ),
    };
    if (target.groupId) {
      outLayout = translateGroupPeers(outLayout, new Set([target.groupId]), adx, ady, { pinId: op.pinId });
    }
    return {
      layout: outLayout,
      guides: [],
      changed: true,
    };
  }

  if (op.kind === "pinTargetMove") {
    const curPins = baseLayout.pins ?? [];
    const target = curPins.find((p) => p.id === op.pinId);
    if (!target) return { layout: baseLayout, guides: [], changed: false };
    const nx = snapMoodboardCoord(Math.max(0, op.origX + dx), baseLayout.snapToGrid);
    const ny = snapMoodboardCoord(Math.max(0, op.origY + dy), baseLayout.snapToGrid);
    if (nx === target.targetX && ny === target.targetY) return { layout: baseLayout, guides: [], changed: false };
    return {
      layout: {
        ...baseLayout,
        pins: curPins.map((p) => (p.id === op.pinId ? { ...p, targetX: nx, targetY: ny } : p)),
      },
      guides: [],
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

/**
 * Compute card height (including text footer allowance) for a Design Board aspect ratio preset.
 */
export function computeMoodboardCardHeightForRatio(
  width: number,
  ratio: MoodboardAspectRatio,
  currentHeight: number,
): number {
  if (ratio === "free") return Math.max(120, Math.min(960, Math.round(currentHeight)));
  const mediaH =
    ratio === "16:9"
      ? Math.round((width * 9) / 16)
      : ratio === "3:2"
        ? Math.round((width * 2) / 3)
        : ratio === "4:3"
          ? Math.round((width * 3) / 4)
          : Math.round(width);
  return Math.max(120, Math.min(960, mediaH + 56));
}

export type MoodboardSwatchAlignMode = "column" | "row" | "align-left" | "align-top";

/**
 * Tidy Design Board swatches into a crisp column strip, horizontal row, or shared left/top edge.
 */
export function alignMoodboardSwatches(
  swatches: readonly MoodboardSwatch[],
  mode: MoodboardSwatchAlignMode,
  snapToGrid = false,
): MoodboardSwatch[] {
  if (swatches.length < 2) return [...swatches];
  const minX = Math.min(...swatches.map((s) => s.x));
  const minY = Math.min(...swatches.map((s) => s.y));
  if (mode === "align-left") {
    const x = snapMoodboardCoord(Math.max(0, minX), snapToGrid);
    return swatches.map((s) => ({ ...s, x }));
  }
  if (mode === "align-top") {
    const y = snapMoodboardCoord(Math.max(0, minY), snapToGrid);
    return swatches.map((s) => ({ ...s, y }));
  }
  if (mode === "column") {
    const sorted = [...swatches].sort((a, b) => a.y - b.y || a.x - b.x);
    const byId = new Map<string, MoodboardSwatch>();
    let cursorY = snapMoodboardCoord(Math.max(0, minY), snapToGrid);
    const colX = snapMoodboardCoord(Math.max(0, minX), snapToGrid);
    for (const sw of sorted) {
      const h = sw.layout === "tall" ? 186 : 76;
      byId.set(sw.id, { ...sw, x: colX, y: cursorY });
      cursorY = snapMoodboardCoord(cursorY + h + 16, snapToGrid);
    }
    return swatches.map((s) => byId.get(s.id) ?? s);
  }
  const sorted = [...swatches].sort((a, b) => a.x - b.x || a.y - b.y);
  const byId = new Map<string, MoodboardSwatch>();
  let cursorX = snapMoodboardCoord(Math.max(0, minX), snapToGrid);
  const rowY = snapMoodboardCoord(Math.max(0, minY), snapToGrid);
  for (const sw of sorted) {
    const w = sw.width ?? (sw.layout === "tall" ? 184 : 224);
    byId.set(sw.id, { ...sw, x: cursorX, y: rowY });
    cursorX = snapMoodboardCoord(cursorX + w + 16, snapToGrid);
  }
  return swatches.map((s) => byId.get(s.id) ?? s);
}

export const ClientFeedbackPinSchema = z
  .object({
    xPct: z.number().finite().min(0).max(1),
    yPct: z.number().finite().min(0).max(1),
    label: z.string().max(400).default(""),
  })
  .strict();
export type ClientFeedbackPin = z.infer<typeof ClientFeedbackPinSchema>;

export const ClientFeedbackOptionVoteSchema = z
  .object({
    choice: z.enum(["A", "B"]),
    labelA: z.string().max(120).optional(),
    labelB: z.string().max(120).optional(),
    note: z.string().max(600).optional(),
  })
  .strict();
export type ClientFeedbackOptionVote = z.infer<typeof ClientFeedbackOptionVoteSchema>;

export const ClientFeedbackItemSchema = z
  .object({
    rowId: z.string().min(1).optional(),
    title: z.string().optional(),
    approval: z.enum(MOODBOARD_APPROVALS).nullable().optional(),
    note: z.string().optional(),
    vote: z.enum(["A", "B"]).nullable().optional(),
    pins: z.array(ClientFeedbackPinSchema).optional(),
  })
  .strict();
export type ClientFeedbackItem = z.infer<typeof ClientFeedbackItemSchema>;

export const ClientFeedbackPayloadSchema = z
  .object({
    format: z.literal("amalgative-client-feedback"),
    version: z.union([z.literal(1), z.literal(2)]),
    project: z.string().optional(),
    reviewer: z.string().optional(),
    exportedAt: z.string().optional(),
    optionVote: ClientFeedbackOptionVoteSchema.nullable().optional(),
    items: z.array(ClientFeedbackItemSchema),
  })
  .strict();
export type ClientFeedbackPayload = z.infer<typeof ClientFeedbackPayloadSchema>;

/** Parse a client review feedback JSON downloaded from an interactive HTML handout. */
export function parseClientHandoutFeedback(
  raw: string,
): { ok: true; data: ClientFeedbackPayload } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(raw);
    const res = ClientFeedbackPayloadSchema.safeParse(parsed);
    if (!res.success) {
      return { ok: false, error: "Invalid client review feedback JSON format." };
    }
    return { ok: true, data: res.data };
  } catch {
    return { ok: false, error: "Could not parse client review feedback JSON." };
  }
}

/**
 * Assign sequential specification key bubbles (`01`, `02`, … on visible cards and
 * `M-01`, `M-02`, … on swatches) ordered top-to-bottom, left-to-right.
 */
export function autoKeyMoodboardSpecs(
  layout: MoodboardLayout,
  rowIds: readonly string[],
  opts?: { overwrite?: boolean },
): { layout: MoodboardLayout; keyedCards: number; keyedSwatches: number } {
  const overwrite = Boolean(opts?.overwrite);
  const placed = rowIds
    .map((id) => ({ id, box: layout.cards[id] }))
    .filter((item): item is { id: string; box: MoodboardCardLayout } => Boolean(item.box) && !item.box!.hidden)
    .sort((a, b) => Math.round(a.box.y / 60) - Math.round(b.box.y / 60) || a.box.x - b.box.x);

  const usedCardKeys = new Set<string>();
  if (!overwrite) {
    for (const item of placed) {
      const k = item.box.specKey?.trim();
      if (k) usedCardKeys.add(k);
    }
  }

  let cardSeq = 1;
  let keyedCards = 0;
  const nextCards: Record<string, MoodboardCardLayout> = { ...layout.cards };
  for (const item of placed) {
    if (!overwrite && item.box.specKey?.trim()) continue;
    let code = String(cardSeq).padStart(2, "0");
    while (usedCardKeys.has(code)) {
      cardSeq += 1;
      code = String(cardSeq).padStart(2, "0");
    }
    usedCardKeys.add(code);
    cardSeq += 1;
    nextCards[item.id] = { ...item.box, specKey: code };
    keyedCards += 1;
  }

  const sortedSwatches = [...layout.swatches].sort((a, b) => Math.round(a.y / 60) - Math.round(b.y / 60) || a.x - b.x);
  const usedSwatchKeys = new Set<string>();
  if (!overwrite) {
    for (const sw of sortedSwatches) {
      const k = sw.specKey?.trim();
      if (k) usedSwatchKeys.add(k);
    }
  }

  let swSeq = 1;
  let keyedSwatches = 0;
  const swKeyById = new Map<string, string>();
  for (const sw of sortedSwatches) {
    if (!overwrite && sw.specKey?.trim()) continue;
    let code = `M-${String(swSeq).padStart(2, "0")}`;
    while (usedSwatchKeys.has(code)) {
      swSeq += 1;
      code = `M-${String(swSeq).padStart(2, "0")}`;
    }
    usedSwatchKeys.add(code);
    swSeq += 1;
    swKeyById.set(sw.id, code);
    keyedSwatches += 1;
  }

  const nextSwatches = layout.swatches.map((sw) => {
    const code = swKeyById.get(sw.id);
    return code ? { ...sw, specKey: code } : sw;
  });

  return {
    layout: {
      ...layout,
      cards: nextCards,
      swatches: nextSwatches,
    },
    keyedCards,
    keyedSwatches,
  };
}

export interface MoodboardMaterialLegendItem {
  readonly code: string;
  readonly kind: "card" | "swatch" | "pin";
  readonly name: string;
  readonly spec: string;
  readonly hex?: string;
  readonly approval?: MoodboardApproval;
}

/**
 * Collect an ordered Material & Spec Legend from Design Board cards and swatches
 * that carry a `specKey` bubble (or swatch spec), suitable for architectural sheet
 * legends and HTML client review handouts.
 */
export function collectMoodboardMaterialLegend(sheet: {
  moodboard?: MoodboardLayout;
  columns: readonly { id: unknown; type: string }[];
  rows: readonly { id: unknown; cells: Record<string, unknown> }[];
}): MoodboardMaterialLegendItem[] {
  const layout = sheet.moodboard ?? defaultMoodboardLayout();
  const titleCol = sheet.columns[0];
  const notesCol = sheet.columns.find((c) => c !== titleCol && c.type === "text");
  const items: MoodboardMaterialLegendItem[] = [];

  for (const r of sheet.rows) {
    const id = String(r.id);
    const box = layout.cards[id];
    if (!box || box.hidden) continue;
    const code = box.specKey?.trim();
    if (!code) continue;
    const name = titleCol ? String(r.cells[String(titleCol.id)] ?? "").trim() || "Untitled Card" : "Untitled Card";
    const notes = notesCol ? String(r.cells[String(notesCol.id)] ?? "").trim() : "";
    items.push({
      code,
      kind: "card",
      name,
      spec: box.caption?.trim() || notes,
      ...(box.approval ? { approval: box.approval } : {}),
    });
  }

  layout.swatches.forEach((sw, idx) => {
    const code = sw.specKey?.trim() || (sw.spec?.trim() ? `M-${String(idx + 1).padStart(2, "0")}` : "");
    if (!code) return;
    items.push({
      code,
      kind: "swatch",
      name: sw.label || sw.hex.toUpperCase(),
      spec: sw.spec?.trim() || sw.hex.toUpperCase(),
      hex: sw.hex,
    });
  });

  for (const pin of layout.pins ?? []) {
    const code = pin.code.trim();
    if (!code) continue;
    items.push({
      code,
      kind: "pin",
      name: pin.label.trim() || `Callout ${code}`,
      spec: "Detail Callout",
      hex: pin.color,
    });
  }

  items.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  return items;
}

export interface MoodboardCompareTarget {
  readonly key: string;
  readonly kind: "frame" | "card" | "revision";
  readonly id: string;
  readonly title: string;
  readonly color?: string;
  readonly rowIds: readonly string[];
  readonly swatches: readonly MoodboardSwatch[];
  readonly pins: readonly MoodboardPin[];
  readonly cardsOverride?: Readonly<Record<string, MoodboardCardLayout>>;
}

/** Freeze the current Design Board cards, frames, swatches, and pins as a named revision. */
export function captureMoodboardRevision(
  layout: MoodboardLayout,
  meta: { id: MoodboardRevision["id"]; name: string; createdAt: string; note?: string },
): MoodboardLayout {
  const rev: MoodboardRevision = {
    id: meta.id,
    name: meta.name.trim() || "Revision",
    createdAt: meta.createdAt,
    note: meta.note?.trim() ?? "",
    cards: Object.fromEntries(Object.entries(layout.cards).map(([k, v]) => [k, { ...v }])),
    frames: layout.frames.map((f) => ({ ...f })),
    swatches: layout.swatches.map((s) => ({ ...s })),
    pins: (layout.pins ?? []).map((p) => ({ ...p })),
  };
  const nextRevs = [rev, ...(layout.revisions ?? [])].slice(0, MAX_MOODBOARD_REVISIONS);
  return { ...layout, revisions: nextRevs };
}

/** Restore a saved Design Board revision while keeping the revision history intact. */
export function restoreMoodboardRevision(
  layout: MoodboardLayout,
  revisionId: string,
): { layout: MoodboardLayout; restored: boolean } {
  const rev = (layout.revisions ?? []).find((r) => r.id === revisionId);
  if (!rev) return { layout, restored: false };
  return {
    restored: true,
    layout: {
      ...layout,
      cards: Object.fromEntries(Object.entries(rev.cards).map(([k, v]) => [k, { ...v }])),
      frames: rev.frames.map((f) => ({ ...f })),
      swatches: rev.swatches.map((s) => ({ ...s })),
      pins: rev.pins.map((p) => ({ ...p })),
    },
  };
}

/** Remove a saved Design Board revision by id. */
export function deleteMoodboardRevision(
  layout: MoodboardLayout,
  revisionId: string,
): { layout: MoodboardLayout; deleted: boolean } {
  const prev = layout.revisions ?? [];
  const next = prev.filter((r) => r.id !== revisionId);
  if (next.length === prev.length) return { layout, deleted: false };
  return { deleted: true, layout: { ...layout, revisions: next } };
}

/**
 * List selectable side-by-side Pin-Up Compare targets: Section Frames first (capturing all
 * visible cards, swatches, and callout pins centered inside each frame), then saved Revisions,
 * then individual visible cards.
 */
export function listMoodboardCompareTargets(
  rows: ReadonlyArray<{ id: string; cells: Record<string, unknown> }>,
  columns: ReadonlyArray<{ id: string }>,
  layout: MoodboardLayout,
): MoodboardCompareTarget[] {
  const titleColId = columns[0] ? String(columns[0].id) : "";
  const rowTitleById = new Map<string, string>();
  for (const r of rows) {
    const raw = titleColId ? String(r.cells[titleColId] ?? "").trim() : "";
    rowTitleById.set(String(r.id), raw || "Untitled Card");
  }

  const targets: MoodboardCompareTarget[] = [];

  for (const frame of layout.frames) {
    const inBounds = (cx: number, cy: number) =>
      cx >= frame.x && cx <= frame.x + frame.w && cy >= frame.y && cy <= frame.y + frame.h;
    const rowIds = Object.entries(layout.cards)
      .filter(([rid, box]) => !box.hidden && rowTitleById.has(rid) && inBounds(box.x + box.w / 2, box.y + box.h / 2))
      .map(([rid]) => rid);
    const swatches = layout.swatches.filter((sw) => {
      const w = sw.width ?? (sw.layout === "tall" ? 184 : 224);
      const h = sw.layout === "tall" ? 186 : 68;
      return inBounds(sw.x + w / 2, sw.y + h / 2);
    });
    const pins = (layout.pins ?? []).filter((p) => inBounds(p.x, p.y) || inBounds(p.targetX, p.targetY));
    targets.push({
      key: `frame:${frame.id}`,
      kind: "frame",
      id: frame.id,
      title: frame.title || "Section",
      color: frame.color,
      rowIds,
      swatches,
      pins,
    });
  }

  for (const rev of layout.revisions ?? []) {
    const rowIds = Object.entries(rev.cards)
      .filter(([rid, box]) => !box.hidden && rowTitleById.has(rid))
      .map(([rid]) => rid);
    targets.push({
      key: `revision:${rev.id}`,
      kind: "revision",
      id: rev.id,
      title: rev.name,
      rowIds,
      swatches: rev.swatches,
      pins: rev.pins,
      cardsOverride: rev.cards,
    });
  }

  for (const r of rows) {
    const rid = String(r.id);
    const box = layout.cards[rid];
    if (!box || box.hidden) continue;
    const title = rowTitleById.get(rid) ?? "Untitled Card";
    const keyPrefix = box.specKey?.trim() ? `[${box.specKey.trim()}] ` : "";
    targets.push({
      key: `card:${rid}`,
      kind: "card",
      id: rid,
      title: `${keyPrefix}${title}`,
      color: box.bgColor,
      rowIds: [rid],
      swatches: [],
      pins: [],
    });
  }

  return targets;
}

export const MOODBOARD_QUICK_FILTERS = [
  "all",
  "approved",
  "revise",
  "hold",
  "unstamped",
  "specKeyed",
] as const;
export type MoodboardQuickFilter = (typeof MOODBOARD_QUICK_FILTERS)[number];

/**
 * Pure filter predicate for Design Board cards used by toolbar search & approval chips.
 */
export function matchesMoodboardCardFilter(input: {
  readonly title: string;
  readonly box: MoodboardCardLayout;
  readonly query: string;
  readonly filter: MoodboardQuickFilter;
}): boolean {
  const { title, box, query, filter } = input;
  if (filter === "approved" && box.approval !== "approved") return false;
  if (filter === "revise" && box.approval !== "revise") return false;
  if (filter === "hold" && box.approval !== "hold") return false;
  if (filter === "unstamped" && Boolean(box.approval)) return false;
  if (filter === "specKeyed" && !box.specKey?.trim()) return false;

  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    title.toLowerCase().includes(q) ||
    (box.caption ?? "").toLowerCase().includes(q) ||
    (box.specKey ?? "").toLowerCase().includes(q)
  );
}

/**
 * Pure filter predicate for Design Board swatches & callout pins.
 */
export function matchesMoodboardMetaFilter(input: {
  readonly title: string;
  readonly detail?: string;
  readonly code?: string;
  readonly query: string;
  readonly filter: MoodboardQuickFilter;
}): boolean {
  const { title, detail, code, query, filter } = input;
  if (filter === "approved" || filter === "revise" || filter === "hold" || filter === "unstamped") {
    return false;
  }
  if (filter === "specKeyed" && !code?.trim()) return false;

  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    title.toLowerCase().includes(q) ||
    (detail ?? "").toLowerCase().includes(q) ||
    (code ?? "").toLowerCase().includes(q)
  );
}

// ---------------------------------------------------------------------------
// Unified Z-Order Helpers (cards, swatches, shapes, callout pins, frames)
// ---------------------------------------------------------------------------

export type MoodboardZKind = "card" | "swatch" | "shape" | "pin" | "frame";

export interface MoodboardZTarget {
  kind: MoodboardZKind;
  id: string;
}

export type MoodboardZDirection = "front" | "back" | "forward" | "backward";

const DEFAULT_SWATCH_Z = 5;
const DEFAULT_SHAPE_Z = 2;
const DEFAULT_PIN_Z = 6;
const DEFAULT_FRAME_Z = 0;

/**
 * Highest foreground z-index currently used across all Design Board items
 * (cards including fallback unplaced rows, swatches, shapes, pins, and frames).
 */
export function maxMoodboardForegroundZ(
  layout: MoodboardLayout,
  rowIds?: readonly string[],
): number {
  let max = 0;
  for (const c of Object.values(layout.cards)) {
    if (c.z > max) max = c.z;
  }
  if (rowIds) {
    let fallbackIdx = 0;
    for (const rowId of rowIds) {
      if (!layout.cards[rowId]) {
        fallbackIdx++;
        if (fallbackIdx > max) max = fallbackIdx;
      }
    }
  }
  for (const sw of layout.swatches) {
    const z = sw.z ?? DEFAULT_SWATCH_Z;
    if (z > max) max = z;
  }
  for (const sh of layout.shapes ?? []) {
    const z = sh.z ?? DEFAULT_SHAPE_Z;
    if (z > max) max = z;
  }
  for (const pin of layout.pins ?? []) {
    const z = pin.z ?? DEFAULT_PIN_Z;
    if (z > max) max = z;
  }
  for (const fr of layout.frames) {
    const z = fr.z ?? DEFAULT_FRAME_Z;
    if (z > max) max = z;
  }
  return max;
}

/** Next z-index guaranteed to place a newly added item on top of every other item. */
export function nextMoodboardTopZ(
  layout: MoodboardLayout,
  rowIds?: readonly string[],
): number {
  return Math.max(1, maxMoodboardForegroundZ(layout, rowIds) + 1);
}

/**
 * Reorder one Design Board item relative to ALL foreground items in a single
 * unified stack, compacting z values to `1..N` (frames remain at `0` unless
 * explicitly targeted so section backdrops stay behind content by default).
 */
export function reorderMoodboardItemZ(
  layout: MoodboardLayout,
  rowIds: readonly string[],
  target: MoodboardZTarget,
  direction: MoodboardZDirection,
): MoodboardLayout {
  if (target.kind === "frame") {
    const idx = layout.frames.findIndex((f) => f.id === target.id);
    if (idx < 0) return layout;
    if (direction === "back") {
      const nextFrames = [...layout.frames];
      const [item] = nextFrames.splice(idx, 1);
      nextFrames.unshift({ ...item!, z: 0 });
      return {
        ...layout,
        frames: nextFrames.map((f) => ({ ...f, z: 0 })),
      };
    }
    if (direction === "backward") {
      const nextFrames = [...layout.frames];
      if (idx > 0) {
        const tmp = nextFrames[idx - 1]!;
        nextFrames[idx - 1] = nextFrames[idx]!;
        nextFrames[idx] = tmp;
      }
      const curFrame = nextFrames.find((f) => f.id === target.id);
      if (curFrame && (curFrame.z ?? 0) > 0) {
        return {
          ...layout,
          frames: nextFrames.map((f) => (f.id === target.id ? { ...f, z: Math.max(0, (f.z ?? 0) - 1) } : f)),
        };
      }
      return { ...layout, frames: nextFrames };
    }
    if (direction === "front") {
      const nextZ = nextMoodboardTopZ(layout, rowIds);
      return {
        ...layout,
        frames: layout.frames.map((f) => (f.id === target.id ? { ...f, z: nextZ } : f)),
      };
    }
    // forward
    const curZ = layout.frames[idx]!.z ?? 0;
    return {
      ...layout,
      frames: layout.frames.map((f) => (f.id === target.id ? { ...f, z: curZ + 1 } : f)),
    };
  }

  // Materialize fallback boxes for any unplaced rows so their default z never outranks reordered items
  const cards: Record<string, MoodboardCardLayout> = { ...layout.cards };
  let fallbackIdx = 0;
  for (const rowId of rowIds) {
    if (!cards[rowId]) {
      const col = fallbackIdx % 4;
      const r = Math.floor(fallbackIdx / 4);
      fallbackIdx++;
      cards[rowId] = {
        x: 40 + col * 268,
        y: 48 + r * 244,
        w: 244,
        h: 220,
        z: fallbackIdx,
        frame: "card",
      };
    }
  }

  interface StackEntry {
    kind: Exclude<MoodboardZKind, "frame">;
    id: string;
    z: number;
    tie: number;
  }

  const entries: StackEntry[] = [];
  let tie = 0;
  for (const sh of layout.shapes ?? []) {
    entries.push({ kind: "shape", id: sh.id, z: sh.z ?? DEFAULT_SHAPE_Z, tie: tie++ });
  }
  for (const [rowId, box] of Object.entries(cards)) {
    entries.push({ kind: "card", id: rowId, z: Math.max(1, box.z), tie: tie++ });
  }
  for (const sw of layout.swatches) {
    entries.push({ kind: "swatch", id: sw.id, z: sw.z ?? DEFAULT_SWATCH_Z, tie: tie++ });
  }
  for (const pin of layout.pins ?? []) {
    entries.push({ kind: "pin", id: pin.id, z: pin.z ?? DEFAULT_PIN_Z, tie: tie++ });
  }

  entries.sort((a, b) => a.z - b.z || a.tie - b.tie);
  const idx = entries.findIndex((e) => e.kind === target.kind && e.id === target.id);
  if (idx < 0) return layout;

  if (direction === "front") {
    const [item] = entries.splice(idx, 1);
    entries.push(item!);
  } else if (direction === "back") {
    const [item] = entries.splice(idx, 1);
    entries.unshift(item!);
  } else if (direction === "forward" && idx < entries.length - 1) {
    const tmp = entries[idx + 1]!;
    entries[idx + 1] = entries[idx]!;
    entries[idx] = tmp;
  } else if (direction === "backward" && idx > 0) {
    const tmp = entries[idx - 1]!;
    entries[idx - 1] = entries[idx]!;
    entries[idx] = tmp;
  }

  const zByKey = new Map<string, number>();
  entries.forEach((entry, i) => {
    zByKey.set(`${entry.kind}:${entry.id}`, i + 1);
  });

  const nextCards: Record<string, MoodboardCardLayout> = {};
  for (const [rowId, box] of Object.entries(cards)) {
    const nextZ = zByKey.get(`card:${rowId}`) ?? box.z;
    nextCards[rowId] = nextZ === box.z ? box : { ...box, z: nextZ };
  }

  const nextShapes = (layout.shapes ?? []).map((sh) => {
    const nextZ = zByKey.get(`shape:${sh.id}`) ?? sh.z ?? DEFAULT_SHAPE_Z;
    return sh.z === nextZ ? sh : { ...sh, z: nextZ };
  });

  const nextSwatches = layout.swatches.map((sw) => {
    const nextZ = zByKey.get(`swatch:${sw.id}`) ?? sw.z ?? DEFAULT_SWATCH_Z;
    return sw.z === nextZ ? sw : { ...sw, z: nextZ };
  });

  const nextPins = (layout.pins ?? []).map((pin) => {
    const nextZ = zByKey.get(`pin:${pin.id}`) ?? pin.z ?? DEFAULT_PIN_Z;
    return pin.z === nextZ ? pin : { ...pin, z: nextZ };
  });

  // Ensure any elevated frame stays behind a "front" item and ahead when explicitly higher
  let nextFrames = layout.frames;
  if (direction === "front" && layout.frames.some((f) => (f.z ?? 0) >= entries.length)) {
    const maxElevated = Math.max(...layout.frames.map((f) => f.z ?? 0));
    const targetKey = `${target.kind}:${target.id}`;
    const bump = maxElevated + 1;
    if (target.kind === "card" && nextCards[target.id]) {
      nextCards[target.id] = { ...nextCards[target.id]!, z: bump };
    } else if (target.kind === "shape") {
      const sIdx = nextShapes.findIndex((s) => s.id === target.id);
      if (sIdx >= 0) nextShapes[sIdx] = { ...nextShapes[sIdx]!, z: bump };
    } else if (target.kind === "swatch") {
      const swIdx = nextSwatches.findIndex((s) => s.id === target.id);
      if (swIdx >= 0) nextSwatches[swIdx] = { ...nextSwatches[swIdx]!, z: bump };
    } else if (target.kind === "pin") {
      const pIdx = nextPins.findIndex((p) => p.id === target.id);
      if (pIdx >= 0) nextPins[pIdx] = { ...nextPins[pIdx]!, z: bump };
    }
    void targetKey;
  }

  return {
    ...layout,
    cards: nextCards,
    shapes: nextShapes,
    swatches: nextSwatches,
    ...(layout.pins ? { pins: nextPins } : {}),
    frames: nextFrames,
  };
}

/**
 * Reorder one OR MORE foreground Design Board items together as a coherent group
 * while preserving their relative stacking order and compacting foreground `z` to `1..N`.
 */
export function reorderMoodboardSelectionZ(
  layout: MoodboardLayout,
  rowIds: readonly string[],
  targets: readonly MoodboardZTarget[],
  direction: MoodboardZDirection,
): MoodboardLayout {
  const foregroundTargets = targets.filter((t): t is { kind: Exclude<MoodboardZKind, "frame">; id: string } => t.kind !== "frame");
  if (foregroundTargets.length === 0) {
    const firstFrame = targets.find((t) => t.kind === "frame");
    return firstFrame ? reorderMoodboardItemZ(layout, rowIds, firstFrame, direction) : layout;
  }
  if (foregroundTargets.length === 1) {
    return reorderMoodboardItemZ(layout, rowIds, foregroundTargets[0]!, direction);
  }

  const targetKeys = new Set(foregroundTargets.map((t) => `${t.kind}:${t.id}`));

  // Materialize fallback card boxes so unplaced rows participate accurately in the unified stack
  const cards: Record<string, MoodboardCardLayout> = { ...layout.cards };
  let fallbackIdx = 0;
  for (const rowId of rowIds) {
    if (!cards[rowId]) {
      const col = fallbackIdx % 4;
      const r = Math.floor(fallbackIdx / 4);
      fallbackIdx++;
      cards[rowId] = {
        x: 40 + col * 268,
        y: 48 + r * 244,
        w: 244,
        h: 220,
        z: fallbackIdx,
        frame: "card",
      };
    }
  }

  interface StackEntry {
    kind: Exclude<MoodboardZKind, "frame">;
    id: string;
    z: number;
    tie: number;
  }

  const entries: StackEntry[] = [];
  let tie = 0;
  for (const sh of layout.shapes ?? []) {
    entries.push({ kind: "shape", id: sh.id, z: sh.z ?? DEFAULT_SHAPE_Z, tie: tie++ });
  }
  for (const [rowId, box] of Object.entries(cards)) {
    entries.push({ kind: "card", id: rowId, z: Math.max(1, box.z), tie: tie++ });
  }
  for (const sw of layout.swatches) {
    entries.push({ kind: "swatch", id: sw.id, z: sw.z ?? DEFAULT_SWATCH_Z, tie: tie++ });
  }
  for (const pin of layout.pins ?? []) {
    entries.push({ kind: "pin", id: pin.id, z: pin.z ?? DEFAULT_PIN_Z, tie: tie++ });
  }

  entries.sort((a, b) => a.z - b.z || a.tie - b.tie);
  const isSelected = (e: StackEntry) => targetKeys.has(`${e.kind}:${e.id}`);

  if (direction === "front") {
    const rest = entries.filter((e) => !isSelected(e));
    const sel = entries.filter(isSelected);
    entries.splice(0, entries.length, ...rest, ...sel);
  } else if (direction === "back") {
    const sel = entries.filter(isSelected);
    const rest = entries.filter((e) => !isSelected(e));
    entries.splice(0, entries.length, ...sel, ...rest);
  } else if (direction === "forward") {
    for (let i = entries.length - 2; i >= 0; i--) {
      if (isSelected(entries[i]!) && !isSelected(entries[i + 1]!)) {
        const tmp = entries[i + 1]!;
        entries[i + 1] = entries[i]!;
        entries[i] = tmp;
      }
    }
  } else if (direction === "backward") {
    for (let i = 1; i < entries.length; i++) {
      if (isSelected(entries[i]!) && !isSelected(entries[i - 1]!)) {
        const tmp = entries[i - 1]!;
        entries[i - 1] = entries[i]!;
        entries[i] = tmp;
      }
    }
  }

  const zByKey = new Map<string, number>();
  entries.forEach((entry, i) => {
    zByKey.set(`${entry.kind}:${entry.id}`, i + 1);
  });

  const nextCards: Record<string, MoodboardCardLayout> = {};
  for (const [rowId, box] of Object.entries(cards)) {
    const nextZ = zByKey.get(`card:${rowId}`) ?? box.z;
    nextCards[rowId] = nextZ === box.z ? box : { ...box, z: nextZ };
  }
  const nextShapes = (layout.shapes ?? []).map((sh) => {
    const nextZ = zByKey.get(`shape:${sh.id}`) ?? sh.z ?? DEFAULT_SHAPE_Z;
    return sh.z === nextZ ? sh : { ...sh, z: nextZ };
  });
  const nextSwatches = layout.swatches.map((sw) => {
    const nextZ = zByKey.get(`swatch:${sw.id}`) ?? sw.z ?? DEFAULT_SWATCH_Z;
    return sw.z === nextZ ? sw : { ...sw, z: nextZ };
  });
  const nextPins = (layout.pins ?? []).map((pin) => {
    const nextZ = zByKey.get(`pin:${pin.id}`) ?? pin.z ?? DEFAULT_PIN_Z;
    return pin.z === nextZ ? pin : { ...pin, z: nextZ };
  });

  return {
    ...layout,
    cards: nextCards,
    shapes: nextShapes,
    swatches: nextSwatches,
    ...(layout.pins ? { pins: nextPins } : {}),
  };
}
