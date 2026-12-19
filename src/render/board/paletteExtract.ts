/**
 * Deterministic dominant color palette extractor for Design Board image cards.
 */

export interface ExtractedSwatch {
  readonly hex: string;
  readonly label: string;
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

function shadeLabel(r: number, g: number, b: number): string {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lum = (max + min) / 2;
  const sat = max === min ? 0 : (max - min) / (lum > 127 ? 510 - max - min : max + min);
  if (lum < 48) return "Charcoal";
  if (lum > 224 && sat < 0.2) return "Warm Chalk";
  if (sat < 0.14) return lum < 120 ? "Deep Slate" : lum < 180 ? "Stone Gray" : "Pale Linen";
  if (r >= g && r >= b) {
    if (g > b + 35) return lum > 175 ? "Sandstone" : "Warm Ochre";
    return lum < 110 ? "Deep Rust" : lum > 185 ? "Blush Clay" : "Warm Terracotta";
  }
  if (g >= r && g >= b) {
    return lum < 105 ? "Forest Pine" : sat < 0.3 ? "Sage" : "Desert Olive";
  }
  return lum < 110 ? "Midnight Blue" : lum > 180 ? "Sky Mist" : "Architectural Blue";
}

/**
 * Extract up to `count` perceptually distinct dominant colors from an RGBA pixel buffer
 * using deterministic 4-bit-per-channel bucket quantization.
 */
export function extractDominantPaletteFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  count = 5,
): ExtractedSwatch[] {
  const totalPixels = Math.min(width * height, Math.floor(rgba.length / 4));
  if (totalPixels <= 0 || count <= 0) return [];

  const buckets = new Map<number, { count: number; rSum: number; gSum: number; bSum: number }>();
  for (let i = 0; i < totalPixels; i++) {
    const off = i * 4;
    const a = rgba[off + 3] ?? 255;
    if (a < 128) continue;
    const r = rgba[off] ?? 0;
    const g = rgba[off + 1] ?? 0;
    const b = rgba[off + 2] ?? 0;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const cur = buckets.get(key);
    if (cur) {
      cur.count += 1;
      cur.rSum += r;
      cur.gSum += g;
      cur.bSum += b;
    } else {
      buckets.set(key, { count: 1, rSum: r, gSum: g, bSum: b });
    }
  }

  const candidates = [...buckets.values()]
    .map((b) => ({
      count: b.count,
      r: b.rSum / b.count,
      g: b.gSum / b.count,
      b: b.bSum / b.count,
    }))
    .sort((a, b) => b.count - a.count);

  const picked: Array<{ r: number; g: number; b: number }> = [];
  const usedLabels = new Map<string, number>();

  for (const minDist of [58, 34, 16, 0]) {
    if (picked.length >= count) break;
    for (const c of candidates) {
      if (picked.length >= count) break;
      const tooClose = picked.some(
        (p) => Math.hypot(c.r - p.r, c.g - p.g, c.b - p.b) < minDist,
      );
      if (tooClose) continue;
      const hex = rgbToHex(c.r, c.g, c.b);
      if (picked.some((p) => rgbToHex(p.r, p.g, p.b) === hex)) continue;
      picked.push({ r: c.r, g: c.g, b: c.b });
    }
  }

  return picked.map((p) => {
    const base = shadeLabel(p.r, p.g, p.b);
    const seen = (usedLabels.get(base) ?? 0) + 1;
    usedLabels.set(base, seen);
    return {
      hex: rgbToHex(p.r, p.g, p.b),
      label: seen > 1 ? `${base} ${seen}` : base,
    };
  });
}

/** Sample an image URL via an offscreen 64×64 canvas and return dominant palette swatches. */
export async function extractPaletteFromImageUrl(
  src: string,
  count = 5,
): Promise<ExtractedSwatch[]> {
  if (typeof document === "undefined" || !src) return [];
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Could not decode image for palette extraction."));
    img.src = src;
  });
  const w = 64;
  const h = 64;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  return extractDominantPaletteFromRgba(data, w, h, count);
}
