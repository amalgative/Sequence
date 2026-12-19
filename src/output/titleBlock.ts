import type { PlottedPage } from "./draw";
import { readImageSrc } from "./image";

export interface ArchitecturalTitleBlockRevision {
  readonly rev: string;
  readonly date: string;
  readonly note: string;
}

export interface ArchitecturalTitleBlockOptions {
  readonly clientName?: string;
  readonly title: string;
  readonly sheetLabel: string;
  readonly date?: string;
  /** Optional PDF-embeddable PNG data URL rendered inside the title block. */
  readonly logoDataUrl?: string | null;
  /** Optional revision rows stamped directly above the title block (up to last 3). */
  readonly revisions?: readonly ArchitecturalTitleBlockRevision[];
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
  const logoSrc = opts.logoDataUrl?.trim() || "";
  const logoPng = logoSrc ? readImageSrc(logoSrc) : null;
  return pages.map((p) => {
    const margin = 20;
    const tbW = Math.min(380, Math.max(240, Math.round(p.widthPx * 0.34)));
    const tbH = 64;
    const tbX = p.widthPx - margin - tbW;
    const tbY = p.heightPx - margin - tbH;
    const logoOps = (() => {
      if (!logoPng || logoPng.width <= 0 || logoPng.height <= 0) return [];
      const maxW = 88;
      const maxH = tbH - 14;
      const scale = Math.min(maxW / logoPng.width, maxH / logoPng.height);
      const w = Math.max(12, Math.round(logoPng.width * scale));
      const h = Math.max(12, Math.round(logoPng.height * scale));
      return [
        {
          op: "image" as const,
          x: tbX + tbW - w - 8,
          y: tbY + Math.round((tbH - h) / 2),
          w,
          h,
          src: logoSrc,
          layer: "chrome" as const,
          from: "titleblock",
        },
      ];
    })();
    const maxTitleChars = logoOps.length > 0 ? 30 : 46;
    const maxClientChars = logoOps.length > 0 ? 28 : 42;
    const revRows = (opts.revisions ?? []).slice(-3);
    const revOps = (() => {
      if (revRows.length === 0) return [];
      const rowH = 12;
      const hdrH = 13;
      const totalH = hdrH + revRows.length * rowH;
      const ry0 = tbY - totalH;
      const items = [
        {
          op: "rect" as const,
          x: tbX,
          y: ry0,
          w: tbW,
          h: totalH,
          fill: "#f8fafc",
          stroke: "#1b1f24",
          strokeWidth: 0.9,
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "rect" as const,
          x: tbX,
          y: ry0,
          w: tbW,
          h: hdrH,
          fill: "#1b1f24",
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "text" as const,
          x: tbX + 6,
          y: ry0 + 9.5,
          text: "REVISIONS",
          size: 6.5,
          family: "sans-serif",
          weight: 700,
          fill: "#ffffff",
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "text" as const,
          x: tbX + 52,
          y: ry0 + 9.5,
          text: "DATE",
          size: 6.5,
          family: "sans-serif",
          weight: 700,
          fill: "#ffffff",
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "text" as const,
          x: tbX + 114,
          y: ry0 + 9.5,
          text: "DESCRIPTION",
          size: 6.5,
          family: "sans-serif",
          weight: 700,
          fill: "#ffffff",
          layer: "chrome" as const,
          from: "titleblock",
        },
      ];
      revRows.forEach((r, idx) => {
        const y = ry0 + hdrH + idx * rowH;
        items.push(
          {
            op: "text" as const,
            x: tbX + 6,
            y: y + 9,
            text: r.rev.slice(0, 8),
            size: 6.5,
            family: "sans-serif",
            weight: 700,
            fill: "#1b1f24",
            layer: "chrome" as const,
            from: "titleblock",
          },
          {
            op: "text" as const,
            x: tbX + 52,
            y: y + 9,
            text: r.date.slice(0, 10),
            size: 6.5,
            family: "sans-serif",
            weight: 400,
            fill: "#475569",
            layer: "chrome" as const,
            from: "titleblock",
          },
          {
            op: "text" as const,
            x: tbX + 114,
            y: y + 9,
            text: r.note.slice(0, 38),
            size: 6.5,
            family: "sans-serif",
            weight: 400,
            fill: "#1b1f24",
            layer: "chrome" as const,
            from: "titleblock",
          },
        );
      });
      return items;
    })();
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
          text: client.toUpperCase().slice(0, maxClientChars),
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
          text: opts.title.slice(0, maxTitleChars),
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
        ...logoOps,
        ...revOps,
      ],
    };
  });
}
