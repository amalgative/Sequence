import type { PlottedPage } from "./draw";

export interface ArchitecturalTitleBlockOptions {
  readonly clientName?: string;
  readonly title: string;
  readonly sheetLabel: string;
  readonly date?: string;
}

/**
 * Overlay a clean architectural border and bottom-right submittal title block
 * (`from: "titleblock"`) onto plotted pages for 11×17 / ARCH D drawing sheets.
 */
export function applyArchitecturalTitleBlock(
  pages: readonly PlottedPage[],
  opts: ArchitecturalTitleBlockOptions,
): PlottedPage[] {
  const client = opts.clientName?.trim() || "AMALGATIVE SEQUENCE";
  const dateSuffix = opts.date?.trim() ? `  ·  ${opts.date.trim()}` : "";
  return pages.map((p) => {
    const margin = 20;
    const tbW = Math.min(380, Math.max(240, Math.round(p.widthPx * 0.34)));
    const tbH = 64;
    const tbX = p.widthPx - margin - tbW;
    const tbY = p.heightPx - margin - tbH;
    return {
      ...p,
      ops: [
        ...p.ops,
        {
          op: "rect" as const,
          x: margin,
          y: margin,
          w: Math.max(40, p.widthPx - margin * 2),
          h: Math.max(40, p.heightPx - margin * 2),
          stroke: "#1b1f24",
          strokeWidth: 1.2,
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "rect" as const,
          x: tbX,
          y: tbY,
          w: tbW,
          h: tbH,
          fill: "#ffffff",
          stroke: "#1b1f24",
          strokeWidth: 1.1,
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "text" as const,
          x: tbX + 10,
          y: tbY + 18,
          text: client.toUpperCase().slice(0, 42),
          size: 8,
          family: "sans-serif",
          weight: 700,
          fill: "#157a3a",
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "text" as const,
          x: tbX + 10,
          y: tbY + 36,
          text: opts.title.slice(0, 46),
          size: 11,
          family: "sans-serif",
          weight: 700,
          fill: "#1b1f24",
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "text" as const,
          x: tbX + 10,
          y: tbY + 52,
          text: `PAGE ${p.index} OF ${p.total}  ·  ${opts.sheetLabel}${dateSuffix}`,
          size: 8,
          family: "sans-serif",
          fill: "#5f6b76",
          layer: "chrome" as const,
          from: "titleblock",
        },
      ],
    };
  });
}
