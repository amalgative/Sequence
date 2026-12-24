import type { DrawOp, PlottedPage } from "./draw";
import { readImageSrc } from "./image";
import { encodeQr } from "./qrEncode";
import { validateQrInviteUrl } from "./qrInviteCard";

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
  /** Emit a crisp circular architectural North Arrow in the bottom-left corner. */
  readonly showNorthArrow?: boolean;
  /** Emit a graphic scale bar (0 / 4' / 8' / 16', "SCALE: NTS") beside the North Arrow. */
  readonly showScaleBar?: boolean;
  /** Optional submittal stamp framed to the left of the title block. */
  readonly stampText?: string;
  /** Optional safe review/room URL rendered as a crisp vector QR badge beside the title block. */
  readonly qrUrl?: string | null;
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
      const items: DrawOp[] = [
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
    const northArrowOps: DrawOp[] = (() => {
      if (!opts.showNorthArrow) return [];
      const r = 18;
      const cx = margin + 32;
      const cy = p.heightPx - margin - 32;
      return [
        {
          op: "circle" as const,
          cx,
          cy,
          r,
          fill: "#ffffff",
          stroke: "#1b1f24",
          strokeWidth: 1.2,
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "circle" as const,
          cx,
          cy,
          r: r - 3,
          stroke: "#64748b",
          strokeWidth: 0.6,
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "polygon" as const,
          points: [
            [cx, cy - r + 2],
            [cx - 6, cy + 7],
            [cx, cy + 2],
            [cx + 6, cy + 7],
          ],
          fill: "#1b1f24",
          stroke: "#1b1f24",
          strokeWidth: 0.6,
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "line" as const,
          x1: cx,
          y1: cy + 2,
          x2: cx,
          y2: cy + r - 3,
          stroke: "#1b1f24",
          strokeWidth: 0.8,
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "text" as const,
          x: cx,
          y: cy - r - 4,
          text: "N",
          size: 8.5,
          family: "sans-serif",
          weight: 700,
          anchor: "middle" as const,
          fill: "#1b1f24",
          layer: "chrome" as const,
          from: "titleblock",
        },
      ];
    })();
    const scaleBarOps: DrawOp[] = (() => {
      if (!opts.showScaleBar) return [];
      const sx = opts.showNorthArrow ? margin + 68 : margin + 16;
      const sy = p.heightPx - margin - 30;
      const segW = 28;
      const barH = 6;
      const ticks = ["0", "4'", "8'", "16'"];
      const items: DrawOp[] = [
        {
          op: "rect" as const,
          x: sx,
          y: sy,
          w: segW * 3,
          h: barH,
          fill: "#ffffff",
          stroke: "#1b1f24",
          strokeWidth: 0.8,
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "rect" as const,
          x: sx,
          y: sy,
          w: segW,
          h: barH / 2,
          fill: "#1b1f24",
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "rect" as const,
          x: sx + segW,
          y: sy + barH / 2,
          w: segW,
          h: barH / 2,
          fill: "#1b1f24",
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "rect" as const,
          x: sx + segW * 2,
          y: sy,
          w: segW,
          h: barH / 2,
          fill: "#1b1f24",
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "text" as const,
          x: sx,
          y: sy - 5,
          text: "SCALE: NTS",
          size: 6.5,
          family: "sans-serif",
          weight: 700,
          fill: "#1b1f24",
          layer: "chrome" as const,
          from: "titleblock",
        },
      ];
      ticks.forEach((label, idx) => {
        const tx = sx + idx * segW;
        items.push({
          op: "text" as const,
          x: tx,
          y: sy + barH + 9,
          text: label,
          size: 6.5,
          family: "sans-serif",
          anchor: idx === 0 ? ("start" as const) : idx === ticks.length - 1 ? ("end" as const) : ("middle" as const),
          fill: "#475569",
          layer: "chrome" as const,
          from: "titleblock",
        });
      });
      return items;
    })();
    const stampLabel = opts.stampText?.trim() || "";
    const stampW = stampLabel ? Math.min(180, Math.max(118, Math.round(stampLabel.length * 6.4 + 22))) : 0;
    const stampOps: DrawOp[] = (() => {
      if (!stampLabel) return [];
      const stW = stampW;
      const stH = 30;
      const stX = Math.max(margin + 12, tbX - stW - 14);
      const stY = tbY + Math.round((tbH - stH) / 2);
      const isConstruction = stampLabel.toUpperCase().includes("CONSTRUCTION");
      const accent = isConstruction ? "#157a3a" : "#b91c1c";
      const bg = isConstruction ? "#f0fdf4" : "#fef2f2";
      return [
        {
          op: "rect" as const,
          x: stX,
          y: stY,
          w: stW,
          h: stH,
          fill: bg,
          stroke: accent,
          strokeWidth: 1.5,
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "rect" as const,
          x: stX + 2.5,
          y: stY + 2.5,
          w: stW - 5,
          h: stH - 5,
          stroke: accent,
          strokeWidth: 0.6,
          layer: "chrome" as const,
          from: "titleblock",
        },
        {
          op: "text" as const,
          x: stX + stW / 2,
          y: stY + stH / 2 + 3,
          text: stampLabel.toUpperCase().slice(0, 28),
          size: 8,
          family: "sans-serif",
          weight: 700,
          anchor: "middle" as const,
          fill: accent,
          layer: "chrome" as const,
          from: "titleblock",
        },
      ];
    })();
    const qrOps: DrawOp[] = (() => {
      const rawQr = opts.qrUrl?.trim();
      if (!rawQr) return [];
      const valid = validateQrInviteUrl(rawQr);
      if ("error" in valid) return [];
      const encoded = encodeQr(valid.url);
      const boxW = 54;
      const boxH = tbH;
      const rightEdge = stampLabel ? Math.max(margin + 12, tbX - stampW - 14) - 10 : tbX - 10;
      const qx = rightEdge - boxW;
      if (qx < margin + 12) return [];
      const qy = tbY;
      const pad = 5;
      const codeSize = 44;
      const mod = codeSize / encoded.size;
      const items: DrawOp[] = [
        {
          op: "rect" as const,
          x: qx,
          y: qy,
          w: boxW,
          h: boxH,
          fill: "#ffffff",
          stroke: "#1b1f24",
          strokeWidth: 0.9,
          layer: "chrome" as const,
          from: "titleblock",
        },
      ];
      for (let r = 0; r < encoded.size; r++) {
        const row = encoded.modules[r]!;
        for (let c = 0; c < encoded.size; c++) {
          if (!row[c]) continue;
          items.push({
            op: "rect" as const,
            x: qx + pad + c * mod,
            y: qy + pad + r * mod,
            w: mod + 0.05,
            h: mod + 0.05,
            fill: "#111827",
            layer: "chrome" as const,
            from: "titleblock",
          });
        }
      }
      items.push({
        op: "text" as const,
        x: qx + boxW / 2,
        y: qy + boxH - 4.5,
        text: "SCAN",
        size: 6,
        family: "sans-serif",
        weight: 700,
        anchor: "middle" as const,
        fill: "#475569",
        layer: "chrome" as const,
        from: "titleblock",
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
        ...northArrowOps,
        ...scaleBarOps,
        ...stampOps,
        ...qrOps,
      ],
    };
  });
}
