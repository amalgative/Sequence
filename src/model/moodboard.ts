/**
 * Freeform Mood Board / Design Board canvas state (`BoardView` moodboard mode).
 *
 * Pure module (`model/`): imports ONLY `zod` and `./ids` to satisfy `plan.md` §5 (`model: []`).
 * Stores freeform card coordinates, sizes, z-order, frame treatments, section frames,
 * color palette swatches, and canvas background style alongside sheet rows, attachments, and media.
 */

import { z } from "zod";
import { idSchema } from "./ids";

export const MOODBOARD_BACKGROUNDS = ["dots", "grid", "plain", "cork"] as const;
export type MoodboardBackground = (typeof MOODBOARD_BACKGROUNDS)[number];

export const MOODBOARD_FRAMES = ["card", "frameless", "polaroid", "blueprint"] as const;
export type MoodboardFrameStyle = (typeof MOODBOARD_FRAMES)[number];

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
    x: z.number().finite(),
    y: z.number().finite(),
  })
  .strict();
export type MoodboardSwatch = z.infer<typeof MoodboardSwatchSchema>;

export const MoodboardLayoutSchema = z
  .object({
    background: z.enum(MOODBOARD_BACKGROUNDS).default("dots"),
    snapToGrid: z.boolean().default(true),
    cards: z.record(MoodboardCardLayoutSchema).default({}),
    frames: z.array(MoodboardSectionFrameSchema).default([]),
    swatches: z.array(MoodboardSwatchSchema).default([]),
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
