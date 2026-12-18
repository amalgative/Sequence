/**
 * Freeform Mood Board / Design Board plotted output (`spec.md` §6.3 / §12.10, ROADMAP 5.8).
 *
 * Pure module (`output/`): no DOM, no store, no clock. Produces one `PlottedPage`
 * using the plotter's own display-list primitives so `pagesToPdf`, `pagesToSvg`,
 * `pageToPng`, and Report Packs (`kind: "moodboard"`) all share one rendering path.
 */

import type { Sheet } from "../model";
import { rowLabel } from "../model/rowLabel";
import {
  collectMoodboardMaterialLegend,
  defaultMoodboardLayout,
  fileExtensionBadge,
  type MoodboardBackground,
  type MoodboardCardLayout,
  type MoodboardFrameStyle,
} from "../model/moodboard";
import { wrap } from "./dashboardPage";
import { estimateTextWidth, fitText, type DrawOp, type PlottedPage } from "./draw";
import { readImageSrc } from "./image";
import { packPageGeometry, type PackStyle } from "./packPages";

export interface MoodboardPlotInput {
  sheet: Sheet;
  style: PackStyle;
  title?: string;
  snapshotName?: string;
  /** Allow vector `data:image/svg+xml` `<image>` ops (ideal for SVG/PNG export; PDF keeps vector badge fallback unless normalized to PNG). */
  embedSvg?: boolean;
  /** Draw an architectural border & bottom-right submittal title-block stamp (ideal for 11x17 and ARCH D sheets). */
  titleBlock?: boolean;
  /** Optional sheet number code (e.g. `"ID-01"`) shown in architectural sheet set title blocks. */
  sheetCode?: string;
  /** Optional sheet index ledger (e.g. `"SHEET ID-01 OF 03"`). */
  sheetIndexLabel?: string;
}

const C = {
  pageBg: "#ffffff",
  canvasDots: "#fafbfd",
  canvasCork: "#efe4d5",
  canvasGrid: "#f8fafc",
  gridLine: "#e2e8f0",
  text: "#1b1f24",
  dim: "#5f6b76",
  border: "#cbd5e1",
  blueprintBg: "#0f2942",
  blueprintFg: "#e0f2fe",
  blueprintSub: "#bae6fd",
  polaroidBg: "#fcfbf8",
  badgeBg: "#eef2f6",
  badgeAccent: "#2e7d32",
};

function pxPerMm(): number {
  return 96 / 25.4;
}

function cardPalette(frame: MoodboardFrameStyle, bgColor?: string): { bg: string; border: string; titleFg: string; noteFg: string; radius: number } {
  if (frame === "blueprint") {
    return {
      bg: bgColor || C.blueprintBg,
      border: "#38bdf8",
      titleFg: C.blueprintFg,
      noteFg: C.blueprintSub,
      radius: 4,
    };
  }
  if (frame === "polaroid") {
    return {
      bg: bgColor || C.polaroidBg,
      border: "#d6d3d1",
      titleFg: C.text,
      noteFg: C.dim,
      radius: 2,
    };
  }
  if (frame === "frameless") {
    return {
      bg: bgColor || "#ffffff",
      border: "#e2e8f0",
      titleFg: C.text,
      noteFg: C.dim,
      radius: 2,
    };
  }
  if (frame === "sticky") {
    return {
      bg: bgColor || "#fef08a",
      border: "#eab308",
      titleFg: "#1f2937",
      noteFg: "#4b5563",
      radius: 3,
    };
  }
  return {
    bg: bgColor || "#ffffff",
    border: C.border,
    titleFg: C.text,
    noteFg: C.dim,
    radius: 6,
  };
}

function backdropColor(bg: MoodboardBackground): string {
  if (bg === "cork") return C.canvasCork;
  if (bg === "paper") return "#f7f4ee";
  if (bg === "linen") return "#f3efe7";
  if (bg === "grid") return C.canvasGrid;
  if (bg === "dots") return C.canvasDots;
  return "#ffffff";
}

function resolveCardBoxes(sheet: Sheet): { rowId: string; row: Sheet["rows"][number]; box: MoodboardCardLayout }[] {
  const layout = sheet.moodboard ?? defaultMoodboardLayout();
  const out: { rowId: string; row: Sheet["rows"][number]; box: MoodboardCardLayout }[] = [];
  let fallbackIdx = 0;
  for (const row of sheet.rows) {
    const rowId = String(row.id);
    const saved = layout.cards[rowId];
    if (saved) {
      out.push({ rowId, row, box: saved });
    } else {
      const col = fallbackIdx % 4;
      const r = Math.floor(fallbackIdx / 4);
      fallbackIdx += 1;
      out.push({
        rowId,
        row,
        box: {
          x: 40 + col * 268,
          y: 48 + r * 244,
          w: 244,
          h: 220,
          z: fallbackIdx,
          frame: "card",
        },
      });
    }
  }
  out.sort((a, b) => (a.box.z ?? 1) - (b.box.z ?? 1));
  return out;
}

/**
 * Plot the active sheet's Mood Board canvas onto a single scaled vector page.
 */
export function moodboardPage(input: MoodboardPlotInput): PlottedPage {
  const { sheet, style } = input;
  const g = packPageGeometry(style.size);
  const PX = pxPerMm();
  const margin = 14 * PX;
  const measure = style.measure ?? estimateTextWidth;
  const accent = style.accent ?? "#2e7d32";
  const layout = sheet.moodboard ?? defaultMoodboardLayout();

  const ops: DrawOp[] = [{ op: "rect", x: 0, y: 0, w: g.widthPx, h: g.heightPx, fill: C.pageBg, layer: "chrome" }];

  // Header band
  const hdr = layout.exportHeader;
  const titleText = input.title?.trim() || sheet.name || "Design Board";
  const logoImg = hdr?.logoDataUrl ? readImageSrc(hdr.logoDataUrl) : null;
  const logoOffset = logoImg ? 34 : 0;
  if (logoImg && hdr?.logoDataUrl) {
    const ratio = logoImg.width / Math.max(1, logoImg.height);
    const drawH = 26;
    const drawW = Math.min(60, Math.max(18, drawH * ratio));
    ops.push({
      op: "image",
      x: margin,
      y: margin + 2,
      w: drawW,
      h: drawH,
      src: hdr.logoDataUrl,
      layer: "chrome",
    });
  }
  const titleY = margin + 18;
  ops.push({
    op: "text",
    x: margin + logoOffset,
    y: titleY,
    text: fitText(titleText, 18, g.widthPx - margin * 2 - 140 - logoOffset, measure, true),
    size: 18,
    family: style.family,
    fill: C.text,
    weight: 700,
    layer: "chrome",
  });

  const cards = resolveCardBoxes(sheet);
  const pinCount = layout.pins?.length ?? 0;
  const metaRight = `${cards.length} cards · ${layout.frames.length} sections · ${layout.swatches.length} swatches${pinCount > 0 ? ` · ${pinCount} pin${pinCount === 1 ? "" : "s"}` : ""}`;
  ops.push({
    op: "text",
    x: g.widthPx - margin,
    y: titleY,
    text: metaRight,
    size: 9.5,
    family: style.family,
    fill: C.dim,
    anchor: "end",
    layer: "chrome",
  });

  const subY = titleY + 14;
  const provenanceParts = [hdr?.clientName, hdr?.subtitle, sheet.name, input.snapshotName ?? "Design Board Canvas"].filter(Boolean);
  const provenance = provenanceParts.join(" · ");
  ops.push({
    op: "text",
    x: margin + logoOffset,
    y: subY,
    text: fitText(provenance, 9.5, g.widthPx - margin * 2 - logoOffset, measure),
    size: 9.5,
    family: style.family,
    fill: C.dim,
    layer: "chrome",
  });

  const ruleY = subY + 8;
  ops.push({
    op: "line",
    x1: margin,
    y1: ruleY,
    x2: g.widthPx - margin,
    y2: ruleY,
    stroke: accent,
    strokeWidth: 1.5,
    layer: "chrome",
  });

  const bodyX = input.titleBlock ? margin + 10 : margin;
  const bodyY = ruleY + 10;
  const bodyW = input.titleBlock ? g.widthPx - margin * 2 - 20 : g.widthPx - margin * 2;
  const tbH = input.titleBlock ? 82 : 0;
  const bodyH = Math.max(80, g.heightPx - margin - bodyY - (input.titleBlock ? tbH + 14 : 14));

  if (input.titleBlock) {
    const innerW = g.widthPx - margin * 2;
    const innerH = g.heightPx - margin * 2;
    const tbY = g.heightPx - margin - tbH;
    const tbW = Math.min(480, Math.max(300, Math.round(innerW * 0.36)));
    const tbX = g.widthPx - margin - tbW;
    const today = new Date().toISOString().slice(0, 10);
    const clientLine = hdr?.clientName?.trim() || "Amalgative Sequence Studio";
    const subLine = hdr?.subtitle?.trim() || "Architectural Design Board";

    const legendItems = collectMoodboardMaterialLegend(sheet);
    const legendMaxW = Math.max(120, tbX - margin - 24);
    const leftLegendOps: DrawOp[] =
      legendItems.length > 0
        ? (() => {
            const shown = legendItems.slice(0, 10);
            const twoCols = shown.length > 5 && legendMaxW >= 320;
            const colW = twoCols ? (legendMaxW - 14) / 2 : legendMaxW;
            const out: DrawOp[] = [
              {
                op: "text",
                x: margin + 12,
                y: tbY + 15,
                text: `MATERIAL & SPEC LEGEND (${legendItems.length})`,
                size: 7.5,
                family: style.family,
                weight: 700,
                fill: accent,
                layer: "chrome",
                from: "legend",
              },
            ];
            shown.forEach((item, idx) => {
              const col = twoCols ? Math.floor(idx / 5) : 0;
              const row = twoCols ? idx % 5 : idx;
              const lx = margin + 12 + col * (colW + 14);
              const ly = tbY + 28 + row * 11;
              const detail = item.spec ? ` — ${item.spec}` : "";
              out.push({
                op: "text",
                x: lx,
                y: ly,
                text: fitText(`${item.code}  ${item.name}${detail}`, 7.5, colW, measure),
                size: 7.5,
                family: style.family,
                fill: C.text,
                layer: "chrome",
                from: "legend",
              });
            });
            return out;
          })()
        : [
            {
              op: "text",
              x: margin + 12,
              y: tbY + 46,
              text: `${input.sheetCode ? `${input.sheetCode} · ` : ""}${input.snapshotName ?? "DESIGN BOARD"}  ·  ${cards.length} CARDS  ·  ${layout.swatches.length} FINISHES`,
              size: 8.5,
              family: style.family,
              fill: C.dim,
              layer: "chrome",
              from: "titleblock",
            },
          ];

    ops.push(
      {
        op: "rect",
        x: margin,
        y: margin,
        w: innerW,
        h: innerH,
        stroke: C.text,
        strokeWidth: 1.5,
        radius: 0,
        layer: "chrome",
        from: "titleblock",
      },
      {
        op: "rect",
        x: tbX,
        y: tbY,
        w: tbW,
        h: tbH,
        fill: "#ffffff",
        stroke: C.text,
        strokeWidth: 1.2,
        radius: 0,
        layer: "chrome",
        from: "titleblock",
      },
      {
        op: "line",
        x1: margin,
        y1: tbY,
        x2: g.widthPx - margin,
        y2: tbY,
        stroke: C.border,
        strokeWidth: 0.9,
        layer: "chrome",
      },
      {
        op: "line",
        x1: tbX,
        y1: tbY + 4,
        x2: tbX + tbW,
        y2: tbY + 4,
        stroke: accent,
        strokeWidth: 3,
        layer: "chrome",
      },
      {
        op: "text",
        x: tbX + 12,
        y: tbY + 24,
        text: fitText(clientLine.toUpperCase(), 8.5, tbW - 24, measure),
        size: 8.5,
        family: style.family,
        weight: 700,
        fill: accent,
        layer: "chrome",
        from: "titleblock",
      },
      {
        op: "text",
        x: tbX + 12,
        y: tbY + 44,
        text: fitText(titleText, 12.5, tbW - 24, measure, true),
        size: 12.5,
        family: style.family,
        weight: 700,
        fill: C.text,
        layer: "chrome",
        from: "titleblock",
      },
      {
        op: "text",
        x: tbX + 12,
        y: tbY + 60,
        text: fitText(subLine, 8.5, tbW - 24, measure),
        size: 8.5,
        family: style.family,
        fill: C.dim,
        layer: "chrome",
        from: "titleblock",
      },
      {
        op: "text",
        x: tbX + 12,
        y: tbY + 75,
        text: `${input.sheetIndexLabel ?? (input.sheetCode ? `SHEET ${input.sheetCode} · ` : "") + style.size.toUpperCase()}  ·  DATE ${today}`,
        size: 8,
        family: style.family,
        fill: C.dim,
        layer: "chrome",
        from: "titleblock",
      },
      ...leftLegendOps,
    );
  }

  // Canvas backdrop panel
  ops.push({
    op: "rect",
    x: bodyX,
    y: bodyY,
    w: bodyW,
    h: bodyH,
    fill: backdropColor(layout.background),
    stroke: C.border,
    strokeWidth: 1,
    radius: 6,
    layer: "chrome",
  });

  // Compute bounding box of all moodboard entities (cards, frames, swatches)
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const expand = (x: number, y: number, w: number, h: number) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  };

  for (const { box } of cards) expand(box.x, box.y, box.w, box.h);
  for (const f of layout.frames) expand(f.x, f.y, f.w, f.h);
  for (const sw of layout.swatches) {
    const swW = sw.layout === "tall" ? Math.min(220, sw.width ?? 168) : (sw.width ?? 224);
    const swH = sw.layout === "tall" ? 186 : 76;
    expand(sw.x, sw.y, swW, swH);
  }
  for (const sh of layout.shapes ?? []) expand(sh.x, sh.y, sh.w, sh.h);
  for (const pin of layout.pins ?? []) {
    expand(pin.x - 16, pin.y - 16, 120, 32);
    expand(pin.targetX - 8, pin.targetY - 8, 16, 16);
  }
  for (const sk of layout.strokes ?? []) {
    for (const [px, py] of sk.points) expand(px, py, 2, 2);
  }

  if (!Number.isFinite(minX)) {
    ops.push({
      op: "text",
      x: bodyX + bodyW / 2,
      y: bodyY + bodyH / 2,
      text: "This Design Board is empty — drop images, PDFs, drawings, or notes onto the canvas.",
      size: 11,
      family: style.family,
      fill: C.dim,
      anchor: "middle",
      layer: "annotations",
    });
  } else {
    const pad = 28;
    const worldW = Math.max(120, maxX - minX + pad * 2);
    const worldH = Math.max(120, maxY - minY + pad * 2);
    const scale = Math.min((bodyW - 24) / worldW, (bodyH - 24) / worldH, 1.4);
    const drawnW = worldW * scale;
    const drawnH = worldH * scale;
    const ox = bodyX + (bodyW - drawnW) / 2 - (minX - pad) * scale;
    const oy = bodyY + (bodyH - drawnH) / 2 - (minY - pad) * scale;
    const tx = (x: number) => ox + x * scale;
    const ty = (y: number) => oy + y * scale;
    const ts = (v: number) => v * scale;

    // Subtle grid lines when background is grid
    if (layout.background === "grid") {
      const step = 64 * scale;
      if (step >= 10) {
        for (let gx = bodyX + step; gx <= bodyX + bodyW - 2; gx += step) {
          ops.push({ op: "line", x1: gx, y1: bodyY + 1, x2: gx, y2: bodyY + bodyH - 1, stroke: C.gridLine, strokeWidth: 0.5, layer: "grid" });
        }
        for (let gy = bodyY + step; gy < bodyY + bodyH - 2; gy += step) {
          ops.push({ op: "line", x1: bodyX + 1, y1: gy, x2: bodyX + bodyW - 1, y2: gy, stroke: C.gridLine, strokeWidth: 0.5, layer: "grid" });
        }
      }
    }

    // 1. Section frames
    for (const f of layout.frames) {
      const x = tx(f.x);
      const y = ty(f.y);
      const w = ts(f.w);
      const h = ts(f.h);
      ops.push({
        op: "rect",
        x,
        y,
        w,
        h,
        fill: f.color,
        opacity: 0.08,
        stroke: f.color,
        strokeWidth: 1.5,
        dash: [6, 4],
        radius: Math.max(3, 6 * scale),
        layer: "annotations",
        from: `frame:${f.id}`,
      });
      const pillSize = Math.max(7, Math.min(11, 11 * scale));
      const pillW = Math.min(w - 16, Math.max(48, measure(f.title, pillSize, true) + 16));
      const pillH = pillSize + 8;
      ops.push({
        op: "rect",
        x: x + 8 * scale,
        y: y - pillH / 2,
        w: pillW,
        h: pillH,
        fill: f.color,
        radius: 3,
        layer: "annotations",
        from: `frame:${f.id}`,
      });
      ops.push({
        op: "text",
        x: x + 8 * scale + 8,
        y: y + pillSize * 0.35,
        text: fitText(f.title, pillSize, pillW - 12, measure, true),
        size: pillSize,
        family: style.family,
        fill: "#ffffff",
        weight: 700,
        layer: "annotations",
        from: `frame:${f.id}`,
      });
    }

    // Index media & attachments by rowId
    const mediaByRow = new Map<string, NonNullable<Sheet["media"]>[number]>();
    for (const m of sheet.media ?? []) {
      if (!mediaByRow.has(m.rowId)) mediaByRow.set(m.rowId, m);
    }
    const attByRow = new Map<string, NonNullable<Sheet["attachments"]>[number]>();
    for (const a of sheet.attachments ?? []) {
      if (!attByRow.has(a.rowId)) attByRow.set(a.rowId, a);
    }
    const notesCol = sheet.columns.find((c, idx) => idx > 0 && c.type === "text");

    // 2. Cards in z-order
    for (const { rowId, row, box } of cards) {
      const x = tx(box.x);
      const y = ty(box.y);
      const w = ts(box.w);
      const h = ts(box.h);
      const pal = cardPalette(box.frame ?? "card", box.bgColor);
      const title = rowLabel(sheet.rows, sheet.columns, rowId) || "Card";
      const cellNotes = notesCol ? String(row.cells?.[notesCol.id] ?? "").trim() : "";
      const notesRaw = [box.caption?.trim() || "", cellNotes].filter(Boolean).join(" · ");
      const media = mediaByRow.get(rowId);
      const att = attByRow.get(rowId);

      // Subtle card shadow + body
      ops.push({
        op: "rect",
        x: x + 2,
        y: y + 2,
        w,
        h,
        fill: "#0f172a",
        opacity: 0.06,
        radius: Math.max(2, pal.radius * scale),
        layer: "bars",
      });
      ops.push({
        op: "rect",
        x,
        y,
        w,
        h,
        fill: pal.bg,
        stroke: pal.border,
        strokeWidth: 1,
        radius: Math.max(2, pal.radius * scale),
        layer: "bars",
        from: `card:${rowId}`,
      });

      const padCard = Math.max(4, 8 * scale);
      const titleSize = Math.max(6.5, Math.min(11, 11 * scale));
      const noteSize = Math.max(5.5, Math.min(9.5, 9 * scale));
      const textFooterH = notesRaw ? titleSize * 1.4 + noteSize * 2.4 + padCard : titleSize * 1.5 + padCard;
      const mediaX = x + padCard;
      const mediaY = y + padCard;
      const mediaW = Math.max(12, w - padCard * 2);
      const mediaH = Math.max(16, h - textFooterH - padCard * 2);

      if (media) {
        const imgSrc = media.src || media.thumb;
        const embeddablePng = imgSrc ? readImageSrc(imgSrc) : null;
        const isSvgData = Boolean(imgSrc && /^data:image\/svg\+xml/i.test(imgSrc));
        if (embeddablePng || (input.embedSvg && isSvgData && imgSrc)) {
          // Fit aspect ratio cleanly inside media box
          const srcW = embeddablePng?.width ?? (media.width || 320);
          const srcH = embeddablePng?.height ?? (media.height || 220);
          const ratio = Math.min(mediaW / Math.max(1, srcW), mediaH / Math.max(1, srcH));
          const drawW = srcW * ratio;
          const drawH = srcH * ratio;
          const drawX = mediaX + (mediaW - drawW) / 2;
          const drawY = mediaY + (mediaH - drawH) / 2;
          ops.push({
            op: "rect",
            x: mediaX,
            y: mediaY,
            w: mediaW,
            h: mediaH,
            fill: box.frame === "blueprint" ? "#0b1f33" : "#f1f5f9",
            radius: 2,
            layer: "bars",
          });
          ops.push({
            op: "image",
            x: drawX,
            y: drawY,
            w: drawW,
            h: drawH,
            src: imgSrc!,
            layer: "bars",
            from: `card:${rowId}`,
          });
        } else {
          // Clean vector file-badge fallback when thumbnail is SVG on PDF or non-raster
          const ext = fileExtensionBadge(media.name || att?.name || "IMAGE");
          ops.push({
            op: "rect",
            x: mediaX,
            y: mediaY,
            w: mediaW,
            h: mediaH,
            fill: box.frame === "blueprint" ? "#133252" : C.badgeBg,
            stroke: pal.border,
            strokeWidth: 0.75,
            radius: 3,
            layer: "bars",
          });
          ops.push({
            op: "text",
            x: mediaX + mediaW / 2,
            y: mediaY + mediaH / 2 + 2,
            text: ext,
            size: Math.max(8, Math.min(14, 13 * scale)),
            family: style.family,
            fill: box.frame === "blueprint" ? C.blueprintFg : C.badgeAccent,
            weight: 700,
            anchor: "middle",
            layer: "bars",
          });
        }
      } else if (att) {
        const ext = fileExtensionBadge(att.name);
        ops.push({
          op: "rect",
          x: mediaX,
          y: mediaY,
          w: mediaW,
          h: mediaH,
          fill: box.frame === "blueprint" ? "#133252" : C.badgeBg,
          stroke: pal.border,
          strokeWidth: 0.75,
          radius: 3,
          layer: "bars",
        });
        ops.push({
          op: "text",
          x: mediaX + mediaW / 2,
          y: mediaY + mediaH / 2,
          text: ext,
          size: Math.max(8, Math.min(15, 14 * scale)),
          family: style.family,
          fill: box.frame === "blueprint" ? C.blueprintFg : C.badgeAccent,
          weight: 700,
          anchor: "middle",
          layer: "bars",
        });
        ops.push({
          op: "text",
          x: mediaX + mediaW / 2,
          y: mediaY + mediaH / 2 + Math.max(9, 13 * scale),
          text: fitText(att.name, noteSize, mediaW - 10, measure),
          size: noteSize,
          family: style.family,
          fill: pal.noteFg,
          anchor: "middle",
          layer: "bars",
        });
      }

      const textStartY = media || att ? y + h - textFooterH + titleSize : y + padCard + titleSize + 2;
      ops.push({
        op: "text",
        x: x + padCard,
        y: textStartY,
        text: fitText(title, titleSize, w - padCard * 2, measure, true),
        size: titleSize,
        family: style.family,
        fill: pal.titleFg,
        weight: 600,
        layer: "bars",
        from: `card:${rowId}`,
      });

      if (notesRaw) {
        const maxLines = media || att ? 2 : Math.max(2, Math.floor((h - padCard * 2 - titleSize * 1.6) / (noteSize * 1.3)));
        const wrapped = wrap(notesRaw, noteSize, w - padCard * 2, measure).slice(0, maxLines);
        let ny = textStartY + noteSize * 1.35;
        for (const line of wrapped) {
          ops.push({
            op: "text",
            x: x + padCard,
            y: ny,
            text: line,
            size: noteSize,
            family: style.family,
            fill: pal.noteFg,
            layer: "bars",
            from: `card:${rowId}`,
          });
          ny += noteSize * 1.25;
        }
      }

      if (box.specKey?.trim()) {
        const sk = box.specKey.trim();
        const kSize = Math.max(6, 7 * scale);
        const kw = Math.max(16 * scale, measure(sk, kSize, true) + 10 * scale);
        const kh = Math.max(11, 14 * scale);
        ops.push({
          op: "rect",
          x: x + padCard,
          y: y + padCard,
          w: kw,
          h: kh,
          fill: accent,
          radius: kh / 2,
          layer: "bars",
          from: `card-key:${rowId}`,
        });
        ops.push({
          op: "text",
          x: x + padCard + kw / 2,
          y: y + padCard + kh * 0.72,
          text: sk,
          size: kSize,
          family: style.family,
          fill: "#ffffff",
          weight: 700,
          anchor: "middle",
          layer: "bars",
          from: `card-key:${rowId}`,
        });
      }

      if (box.approval) {
        const badgeLabel =
          box.approval === "approved" ? "APPROVED" : box.approval === "revise" ? "REVISE" : "HOLD";
        const badgeFill =
          box.approval === "approved" ? "#dcfce7" : box.approval === "revise" ? "#fef3c7" : "#fee2e2";
        const badgeFg =
          box.approval === "approved" ? "#15803d" : box.approval === "revise" ? "#b45309" : "#b91c1c";
        const bw = Math.max(36, 48 * scale);
        const bh = Math.max(10, 13 * scale);
        ops.push({
          op: "rect",
          x: x + w - bw - padCard,
          y: y + padCard,
          w: bw,
          h: bh,
          fill: badgeFill,
          radius: Math.max(2, 4 * scale),
          layer: "bars",
          from: `card:${rowId}`,
        });
        ops.push({
          op: "text",
          x: x + w - bw - padCard + 5 * scale,
          y: y + padCard + bh * 0.72,
          text: badgeLabel,
          size: Math.max(5.5, 6.5 * scale),
          family: style.family,
          fill: badgeFg,
          weight: 700,
          layer: "bars",
        });
      }
    }

    // 3. Color swatches
    for (const sw of layout.swatches) {
      const isTall = sw.layout === "tall";
      const x = tx(sw.x);
      const y = ty(sw.y);
      const w = ts(sw.width ? Math.round(sw.width * 0.65) : isTall ? 114 : 136);
      const h = ts(isTall ? 116 : 68);
      const chipH = isTall ? Math.max(24, h * 0.62) : Math.max(12, h * 0.54);
      ops.push({
        op: "rect",
        x,
        y,
        w,
        h,
        fill: "#ffffff",
        stroke: C.border,
        strokeWidth: 1,
        radius: Math.max(2, 5 * scale),
        layer: "bars",
        from: `swatch:${sw.id}`,
      });
      const texImg = sw.textureUrl ? readImageSrc(sw.textureUrl) : null;
      ops.push({
        op: "rect",
        x: x + 2,
        y: y + 2,
        w: w - 4,
        h: chipH,
        fill: sw.hex,
        radius: 2,
        layer: "bars",
        from: `swatch:${sw.id}`,
      });
      if (texImg && sw.textureUrl) {
        ops.push({
          op: "image",
          x: x + 2,
          y: y + 2,
          w: w - 4,
          h: chipH,
          src: sw.textureUrl,
          layer: "bars",
        });
      }
      const labelSize = Math.max(6, Math.min(9.5, 9 * scale));
      ops.push({
        op: "text",
        x: x + 6 * scale,
        y: y + chipH + labelSize + 3 * scale,
        text: fitText(sw.label || sw.hex, labelSize, w - 12 * scale, measure, true),
        size: labelSize,
        family: style.family,
        fill: C.text,
        weight: 600,
        layer: "bars",
      });
      ops.push({
        op: "text",
        x: x + 6 * scale,
        y: y + chipH + labelSize * 2 + 5 * scale,
        text: fitText(sw.spec ? `${sw.hex.toUpperCase()} · ${sw.spec}` : sw.hex.toUpperCase(), Math.max(5.5, labelSize - 1), w - 12 * scale, measure),
        size: Math.max(5.5, labelSize - 1),
        family: style.family,
        fill: C.dim,
        layer: "bars",
      });
      if (sw.specKey?.trim()) {
        const sk = sw.specKey.trim();
        const kSize = Math.max(5.5, 6.5 * scale);
        const kw = Math.max(18 * scale, measure(sk, kSize, true) + 8 * scale);
        const kh = Math.max(10, 13 * scale);
        ops.push({
          op: "rect",
          x: x + w - kw - 4,
          y: y + 4,
          w: kw,
          h: kh,
          fill: "#111827",
          radius: kh / 2,
          layer: "bars",
          from: `swatch-key:${sw.id}`,
        });
        ops.push({
          op: "text",
          x: x + w - kw / 2 - 4,
          y: y + 4 + kh * 0.72,
          text: sk,
          size: kSize,
          family: style.family,
          fill: "#ffffff",
          weight: 700,
          anchor: "middle",
          layer: "bars",
          from: `swatch-key:${sw.id}`,
        });
      }
    }

    // 4. Card-to-card connectors
    const cardMap = new Map(cards.map((c) => [c.rowId, c.box] as const));
    for (const conn of layout.connectors ?? []) {
      const fromBox = cardMap.get(conn.fromRowId);
      const toBox = cardMap.get(conn.toRowId);
      if (!fromBox || !toBox) continue;
      const fx = fromBox.x + fromBox.w / 2;
      const fy = fromBox.y + fromBox.h / 2;
      const txCenter = toBox.x + toBox.w / 2;
      const tyCenter = toBox.y + toBox.h / 2;
      const dx = txCenter - fx;
      const dy = tyCenter - fy;
      let ax = fx;
      let ay = fy;
      let bx = txCenter;
      let by = tyCenter;
      if (Math.abs(dx) >= Math.abs(dy)) {
        ax = dx >= 0 ? fromBox.x + fromBox.w : fromBox.x;
        bx = dx >= 0 ? toBox.x : toBox.x + toBox.w;
      } else {
        ay = dy >= 0 ? fromBox.y + fromBox.h : fromBox.y;
        by = dy >= 0 ? toBox.y : toBox.y + toBox.h;
      }
      const p1: [number, number] = [tx(ax), ty(ay)];
      const p2: [number, number] = [tx(bx), ty(by)];
      const dash = conn.style === "dashed" ? [6, 4] : conn.style === "dotted" ? [2, 3] : undefined;
      ops.push({
        op: "polyline",
        points: conn.arrow === "both" ? [p2, p1] : [p1, p2],
        stroke: conn.color || "#64748b",
        strokeWidth: 1.5,
        ...(dash ? { dash } : {}),
        ...(conn.arrow !== "none" ? { arrow: true } : {}),
        layer: "links",
        from: `conn:${conn.id}`,
      });
      if (conn.arrow === "both") {
        ops.push({
          op: "polyline",
          points: [p1, p2],
          stroke: conn.color || "#64748b",
          strokeWidth: 1.5,
          ...(dash ? { dash } : {}),
          arrow: true,
          layer: "links",
          from: `conn:${conn.id}`,
        });
      }
      if (conn.label.trim()) {
        const mx = (p1[0] + p2[0]) / 2;
        const my = (p1[1] + p2[1]) / 2;
        const lSize = Math.max(6.5, Math.min(9.5, 9 * scale));
        const lw = Math.max(30, measure(conn.label.trim(), lSize, false) + 10);
        ops.push({
          op: "rect",
          x: mx - lw / 2,
          y: my - (lSize + 4) / 2,
          w: lw,
          h: lSize + 4,
          fill: "#ffffff",
          stroke: conn.color || "#64748b",
          strokeWidth: 0.75,
          radius: 3,
          layer: "links",
        });
        ops.push({
          op: "text",
          x: mx,
          y: my + lSize * 0.35,
          text: conn.label.trim(),
          size: lSize,
          family: style.family,
          fill: C.text,
          anchor: "middle",
          layer: "links",
        });
      }
    }

    // 5. Canvas shapes & standalone text labels
    for (const sh of layout.shapes ?? []) {
      const sx = tx(sh.x);
      const sy = ty(sh.y);
      const sw = ts(sh.w);
      const shH = ts(sh.h);
      const stroke = sh.color || "#1f2937";
      const fill = sh.fill ?? (sh.kind === "callout" ? "#fef9c3" : "transparent");
      if (sh.kind === "circle") {
        const r = Math.max(4, Math.min(sw, shH) / 2);
        ops.push({
          op: "circle",
          cx: sx + sw / 2,
          cy: sy + shH / 2,
          r,
          fill: fill === "transparent" ? "none" : fill,
          stroke,
          strokeWidth: 1.2,
          layer: "annotations",
          from: `shape:${sh.id}`,
        });
      } else if (sh.kind !== "text") {
        ops.push({
          op: "rect",
          x: sx,
          y: sy,
          w: sw,
          h: shH,
          ...(fill !== "transparent" ? { fill } : {}),
          stroke,
          strokeWidth: 1.2,
          radius: sh.kind === "callout" ? 8 : 3,
          layer: "annotations",
          from: `shape:${sh.id}`,
        });
      }
      if (sh.text.trim()) {
        const fSize = Math.max(7, sh.fontSize * Math.min(scale, 1.1));
        ops.push({
          op: "text",
          x: sh.kind === "text" ? sx + 4 : sx + sw / 2,
          y: sh.kind === "text" ? sy + fSize : sy + shH / 2 + fSize * 0.35,
          text: fitText(sh.text.trim(), fSize, Math.max(24, sw - 8), measure),
          size: fSize,
          family: style.family,
          fill: stroke,
          anchor: sh.kind === "text" ? "start" : "middle",
          layer: "annotations",
          from: `shape:${sh.id}`,
        });
      }
    }

    // 7. Callout leader-line pins
    for (const pin of layout.pins ?? []) {
      const px = tx(pin.x);
      const py = ty(pin.y);
      const kx = tx(pin.targetX);
      const ky = ty(pin.targetY);
      const col = pin.color || accent;
      ops.push({
        op: "line",
        x1: px,
        y1: py,
        x2: kx,
        y2: ky,
        stroke: col,
        strokeWidth: 1.4,
        layer: "annotations",
        from: `pin:${pin.id}`,
      });
      ops.push({
        op: "circle",
        cx: kx,
        cy: ky,
        r: Math.max(2.5, 3.5 * scale),
        fill: col,
        stroke: "#ffffff",
        strokeWidth: 0.8,
        layer: "annotations",
        from: `pin:${pin.id}`,
      });
      const kSize = Math.max(6.5, 7.5 * scale);
      const code = pin.code.trim() || "•";
      const kw = Math.max(18 * scale, measure(code, kSize, true) + 10 * scale);
      const kh = Math.max(12, 16 * scale);
      ops.push({
        op: "rect",
        x: px - kw / 2,
        y: py - kh / 2,
        w: kw,
        h: kh,
        fill: col,
        stroke: "#ffffff",
        strokeWidth: 1,
        radius: kh / 2,
        layer: "annotations",
        from: `pin:${pin.id}`,
      });
      ops.push({
        op: "text",
        x: px,
        y: py + kSize * 0.36,
        text: code,
        size: kSize,
        family: style.family,
        fill: "#ffffff",
        weight: 700,
        anchor: "middle",
        layer: "annotations",
        from: `pin:${pin.id}`,
      });
      if (pin.label.trim()) {
        ops.push({
          op: "text",
          x: px + kw / 2 + 5 * scale,
          y: py + kSize * 0.35,
          text: fitText(pin.label.trim(), kSize, 120 * scale, measure),
          size: kSize,
          family: style.family,
          fill: C.text,
          weight: 600,
          layer: "annotations",
          from: `pin:${pin.id}`,
        });
      }
    }

    // 6. Freehand ink & highlighter strokes
    for (const sk of layout.strokes ?? []) {
      if (sk.points.length < 2) continue;
      ops.push({
        op: "polyline",
        points: sk.points.map(([px, py]): [number, number] => [tx(px), ty(py)]),
        stroke: sk.color,
        strokeWidth: Math.max(0.8, sk.width * scale),
        opacity: sk.mode === "highlighter" ? 0.35 : 0.95,
        layer: "annotations",
        from: `stroke:${sk.id}`,
      });
    }
  }

  return {
    index: 1,
    total: 1,
    widthPx: g.widthPx,
    heightPx: g.heightPx,
    widthMm: g.widthMm,
    heightMm: g.heightMm,
    bleedPx: 0,
    ops,
  };
}

/**
 * Plot a multi-sheet architectural package (`ID-01`, `ID-02`, …) with one scaled
 * Design Board page per section frame, each carrying a sheet title block.
 */
export function moodboardSectionPages(input: MoodboardPlotInput): PlottedPage[] {
  const layout = input.sheet.moodboard ?? defaultMoodboardLayout();
  if (layout.frames.length === 0) {
    const single = moodboardPage({
      ...input,
      titleBlock: input.titleBlock ?? true,
      sheetCode: "ID-01",
      sheetIndexLabel: "SHEET ID-01 OF 01",
    });
    return [{ ...single, index: 1, total: 1 }];
  }

  const total = layout.frames.length;
  const padTotal = String(total).padStart(2, "0");
  const allResolved = resolveCardBoxes(input.sheet);

  return layout.frames.map((frame, i) => {
    const code = `ID-${String(i + 1).padStart(2, "0")}`;
    const inBounds = (cx: number, cy: number) =>
      cx >= frame.x && cx <= frame.x + frame.w && cy >= frame.y && cy <= frame.y + frame.h;

    const scopedCards: Record<string, MoodboardCardLayout> = {};
    const keepRowIds = new Set<string>();
    for (const { rowId, box } of allResolved) {
      if (inBounds(box.x + box.w / 2, box.y + box.h / 2)) {
        scopedCards[rowId] = box;
        keepRowIds.add(rowId);
      }
    }
    const scopedSwatches = layout.swatches.filter((sw) => {
      const swW = sw.width ?? (sw.layout === "tall" ? 184 : 224);
      const swH = sw.layout === "tall" ? 186 : 76;
      return inBounds(sw.x + swW / 2, sw.y + swH / 2);
    });
    const scopedShapes = (layout.shapes ?? []).filter((sh) => inBounds(sh.x + sh.w / 2, sh.y + sh.h / 2));
    const scopedPins = (layout.pins ?? []).filter(
      (pin) => inBounds(pin.x, pin.y) || inBounds(pin.targetX, pin.targetY),
    );

    const scopedSheet: Sheet = {
      ...input.sheet,
      rows: input.sheet.rows.filter((r) => keepRowIds.has(String(r.id))),
      moodboard: {
        ...layout,
        frames: [frame],
        cards: scopedCards,
        swatches: scopedSwatches,
        shapes: scopedShapes,
        ...(layout.pins ? { pins: scopedPins } : {}),
      },
    };

    const plotted = moodboardPage({
      ...input,
      sheet: scopedSheet,
      title: frame.title || `${input.sheet.name || "Design Board"} · ${code}`,
      titleBlock: true,
      sheetCode: code,
      sheetIndexLabel: `SHEET ${code} OF ID-${padTotal}`,
    });
    return { ...plotted, index: i + 1, total };
  });
}
