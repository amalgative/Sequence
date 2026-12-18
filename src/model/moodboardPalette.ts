import { z } from "zod";
import { newId } from "./ids";
import { snapMoodboardCoord, type MoodboardSwatch } from "./moodboard";

/**
 * Portable material palette JSON schema (`.json`) for reusing color swatches
 * and finish/material specs across Mood Boards and projects.
 */
export const MoodboardPaletteFileSchema = z
  .object({
    version: z.literal(1),
    name: z.string().min(1),
    exportedAt: z.string().optional(),
    swatches: z.array(
      z.object({
        hex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        label: z.string().default(""),
        spec: z.string().default(""),
      }),
    ),
  })
  .strict();

export type MoodboardPaletteFile = z.infer<typeof MoodboardPaletteFileSchema>;

export function serializeMoodboardPalette(
  name: string,
  swatches: readonly MoodboardSwatch[],
  exportedAt?: string,
): string {
  const doc: MoodboardPaletteFile = {
    version: 1,
    name: name.trim() || "Material Palette",
    ...(exportedAt ? { exportedAt } : {}),
    swatches: swatches.map((sw) => ({
      hex: sw.hex,
      label: sw.label,
      spec: sw.spec ?? "",
    })),
  };
  return JSON.stringify(doc, null, 2) + "\n";
}

const PlainSwatchItemSchema = z.object({
  hex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  label: z.string().optional(),
  spec: z.string().optional(),
});

export function parseMoodboardPalette(
  raw: string,
): { ok: true; name: string; swatches: { hex: string; label: string; spec: string }[] } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: "Invalid palette file — expected valid JSON." };
  }

  const full = MoodboardPaletteFileSchema.safeParse(json);
  if (full.success) {
    return { ok: true, name: full.data.name, swatches: full.data.swatches };
  }

  const arr = z.array(PlainSwatchItemSchema).safeParse(json);
  if (arr.success && arr.data.length > 0) {
    return {
      ok: true,
      name: "Imported Palette",
      swatches: arr.data.map((s) => ({ hex: s.hex, label: s.label ?? "", spec: s.spec ?? "" })),
    };
  }

  return { ok: false, error: "Palette JSON must contain version: 1 and a list of swatches with #RRGGBB hex codes." };
}

/** Merge/replace imported palette entries onto an existing swatch array cleanly. */
export function applyMoodboardPaletteSwatches(
  existing: readonly MoodboardSwatch[],
  incoming: readonly { hex: string; label?: string; spec?: string }[],
  opts: { replace?: boolean; snapToGrid: boolean },
): { swatches: MoodboardSwatch[]; added: number } {
  const base = opts.replace ? [] : [...existing];
  const seen = new Set(base.map((sw) => `${sw.hex.toLowerCase()}|${sw.label.trim().toLowerCase()}`));
  let added = 0;
  let offsetIdx = base.length;
  for (const item of incoming) {
    const label = (item.label ?? "").trim() || item.hex;
    const key = `${item.hex.toLowerCase()}|${label.toLowerCase()}`;
    if (!opts.replace && seen.has(key)) continue;
    seen.add(key);
    const col = offsetIdx % 5;
    const row = Math.floor(offsetIdx / 5);
    const cleanSpec = item.spec?.trim() || undefined;
    base.push({
      id: newId("mbSwatch"),
      label,
      hex: item.hex,
      ...(cleanSpec ? { spec: cleanSpec } : {}),
      x: snapMoodboardCoord(60 + col * 145, opts.snapToGrid),
      y: snapMoodboardCoord(60 + row * 95, opts.snapToGrid),
    });
    added += 1;
    offsetIdx += 1;
  }
  return { swatches: base, added };
}

/** Format a designer-ready Markdown material schedule + CSS `:root` variable block. */
export function formatPaletteSpecMarkdown(name: string, swatches: readonly MoodboardSwatch[]): string {
  const title = name.trim() || "Design Board";
  const rows = swatches.map((sw, idx) => {
    const label = (sw.label || `Swatch ${idx + 1}`).replace(/\|/g, "\\|");
    const spec = (sw.spec ?? "").replace(/\|/g, "\\|") || "—";
    return `| ${label} | ${sw.hex.toUpperCase()} | ${spec} |`;
  });
  const slugCounts = new Map<string, number>();
  const cssVars = swatches.map((sw, idx) => {
    const baseSlug = (sw.label || `swatch-${idx + 1}`)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || `swatch-${idx + 1}`;
    const count = (slugCounts.get(baseSlug) ?? 0) + 1;
    slugCounts.set(baseSlug, count);
    const varName = count === 1 ? baseSlug : `${baseSlug}-${count}`;
    return `  --${varName}: ${sw.hex};${sw.spec ? ` /* ${sw.spec} */` : ""}`;
  });
  return [
    `## ${title} — Material & Color Palette`,
    "",
    "| Finish / Swatch | Hex | Material / Spec Note |",
    "|---|---|---|",
    ...(rows.length ? rows : ["| (none) | — | — |"]),
    "",
    "```css",
    ":root {",
    ...cssVars,
    "}",
    "```",
  ].join("\n");
}
