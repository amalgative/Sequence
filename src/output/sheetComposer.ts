/**
 * Multi-page Architectural Sheet Composer (`ID-01`, `ID-02`, ...).
 *
 * Pure `output/` module: combines Design Board swatches/cards, Finish/FF&E tables,
 * executive milestone strips, and Studio notes into printable 11×17 / ARCH D
 * sheets with the Studio Brand Kit architectural title block.
 */

import type { Sheet } from "../model";
import { estimateTextWidth, fitText, type DrawOp, type MeasureText, type PlottedPage } from "./draw";
import { readImageSrc } from "./image";
import { packPageGeometry } from "./packPages";
import { applyArchitecturalTitleBlock } from "./titleBlock";

export type SheetComposerItemKind = "board" | "finishTable" | "milestones" | "notes";
export type SheetComposerPageSize = "11x17 landscape" | "ARCH D landscape";
export type SheetComposerLayout = "stacked" | "twoColumn" | "pinupGrid";

export interface ComposedSheetSpec {
  readonly id: string;
  readonly number: string;
  readonly title: string;
  readonly pageSize: SheetComposerPageSize;
  readonly layout?: SheetComposerLayout;
  readonly sections: readonly SheetComposerItemKind[];
  readonly notes?: string;
  readonly showNorthArrow?: boolean;
  readonly showScaleBar?: boolean;
  readonly stampText?: string;
}

export interface SheetComposerOptions {
  readonly firmName?: string;
  readonly logoDataUrl?: string | null;
  readonly accent?: string;
  readonly date?: string;
  readonly family?: string;
  readonly measure?: MeasureText;
  readonly includeRevisions?: boolean;
  readonly qrUrl?: string | null;
}

export function defaultComposedSheets(): ComposedSheetSpec[] {
  return [
    {
      id: "sheet_1",
      number: "ID-01",
      title: "Design Concept & Material Palette",
      pageSize: "11x17 landscape",
      sections: ["board", "notes"],
      notes: "Client review sheet compiled from the active Design Board.",
    },
    {
      id: "sheet_2",
      number: "ID-02",
      title: "Finish Schedule & Key Milestones",
      pageSize: "11x17 landscape",
      sections: ["finishTable", "milestones"],
      notes: "",
    },
  ];
}

function findBoardSheet(sheets: readonly Sheet[], activeSheet: Sheet): Sheet {
  return (
    (activeSheet.moodboard &&
    (activeSheet.moodboard.swatches.length > 0 ||
      Object.keys(activeSheet.moodboard.cards).length > 0 ||
      !activeSheet.scheduleEnabled)
      ? activeSheet
      : undefined) ??
    sheets.find(
      (s) =>
        s.moodboard &&
        (s.moodboard.swatches.length > 0 || Object.keys(s.moodboard.cards).length > 0),
    ) ??
    activeSheet
  );
}

function findScheduleSheet(sheets: readonly Sheet[], activeSheet: Sheet): Sheet {
  return (
    (activeSheet.scheduleEnabled ? activeSheet : undefined) ??
    sheets.find((s) => s.scheduleEnabled) ??
    activeSheet
  );
}

function drawBoardSection(
  ops: DrawOp[],
  boardSheet: Sheet,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: string,
  family: string,
  measure: MeasureText,
): void {
  ops.push({ op: "text", x, y: y + 12, text: "DESIGN BOARD HIGHLIGHTS & MATERIAL SWATCHES", size: 9, family, weight: 700, fill: accent });
  const layout = boardSheet.moodboard;
  const swatches = layout?.swatches ?? [];
  const cardRows = boardSheet.rows.filter((r) => {
    const box = layout?.cards[String(r.id)];
    return box && !box.hidden;
  });

  const colGap = 16;
  const topY = y + 22;
  const innerH = Math.max(80, h - 26);

  // Left half: Cards list
  const cardsW = swatches.length > 0 ? Math.round(w * 0.56) : w;
  const titleCol = boardSheet.columns[0];
  ops.push({ op: "rect", x, y: topY, w: cardsW, h: innerH, fill: "#f8fafc", stroke: "#cbd5e1", strokeWidth: 0.7 });
  const shownCards = cardRows.slice(0, 8);
  const cols = shownCards.length > 4 ? 2 : 1;
  const cellW = (cardsW - 24 - (cols - 1) * 10) / cols;
  const cellH = Math.min(68, Math.max(38, (innerH - 28 - Math.ceil(shownCards.length / cols) * 6) / Math.max(1, Math.ceil(shownCards.length / cols))));
  const attachmentsByRow = new Map<string, string>();
  for (const att of boardSheet.attachments ?? []) {
    const rid = String(att.rowId);
    if (attachmentsByRow.has(rid)) continue;
    const url = att.blobRef?.url?.trim() || "";
    if (!url) continue;
    if (readImageSrc(url)) attachmentsByRow.set(rid, url);
  }
  shownCards.forEach((row, idx) => {
    const col = idx % cols;
    const rIdx = Math.floor(idx / cols);
    const cx = x + 12 + col * (cellW + 10);
    const cy = topY + 12 + rIdx * (cellH + 8);
    if (cy + cellH > topY + innerH - 6) return;
    const rid = String(row.id);
    const box = layout?.cards[rid];
    const thumbSrc = attachmentsByRow.get(rid);
    const thumbMeta = thumbSrc ? readImageSrc(thumbSrc) : null;
    const rawTitle = titleCol ? String(row.cells[String(titleCol.id)] ?? "").trim() : "Card";
    const title = rawTitle || "Untitled Card";
    const statusColor =
      box?.approval === "approved"
        ? "#15803d"
        : box?.approval === "revise"
          ? "#d97706"
          : box?.approval === "hold"
            ? "#dc2626"
            : "#64748b";
    ops.push({ op: "rect", x: cx, y: cy, w: cellW, h: cellH, fill: "#ffffff", stroke: "#cbd5e1", strokeWidth: 0.6 });
    ops.push({ op: "rect", x: cx, y: cy, w: 4, h: cellH, fill: statusColor });
    let textX = cx + 10;
    let textW = cellW - 18;
    if (thumbSrc && thumbMeta && thumbMeta.width > 0 && thumbMeta.height > 0 && cellW >= 120) {
      const boxW = Math.min(54, Math.max(26, cellH - 8));
      const boxH = Math.max(24, cellH - 8);
      const scale = Math.min(boxW / thumbMeta.width, boxH / thumbMeta.height);
      const iw = Math.max(10, Math.round(thumbMeta.width * scale));
      const ih = Math.max(10, Math.round(thumbMeta.height * scale));
      ops.push({
        op: "image",
        x: cx + 8 + Math.round((boxW - iw) / 2),
        y: cy + 4 + Math.round((boxH - ih) / 2),
        w: iw,
        h: ih,
        src: thumbSrc,
      });
      textX = cx + 14 + boxW;
      textW = Math.max(40, cellW - (18 + boxW));
    }
    ops.push({
      op: "text",
      x: textX,
      y: cy + 16,
      text: fitText(`${box?.specKey ? `[${box.specKey}] ` : ""}${title}`, 9, textW, measure),
      size: 9,
      family,
      weight: 700,
      fill: "#1b1f24",
    });
    if (box?.caption) {
      ops.push({
        op: "text",
        x: textX,
        y: cy + 30,
        text: fitText(box.caption, 8, textW, measure),
        size: 8,
        family,
        fill: "#475569",
      });
    }
    const framingParts: string[] = [];
    if (typeof box?.cropZoom === "number" && box.cropZoom > 1.01) {
      framingParts.push(`${box.cropZoom.toFixed(1)}x`);
    }
    if (typeof box?.rotation === "number" && Math.abs(box.rotation) >= 0.5) {
      framingParts.push(`${box.rotation > 0 ? "+" : ""}${Math.round(box.rotation)}°`);
    }
    if (framingParts.length > 0 && cellH >= 48) {
      ops.push({
        op: "text",
        x: textX,
        y: cy + cellH - 6,
        text: framingParts.join(" · "),
        size: 6.5,
        family,
        fill: "#64748b",
      });
    }
  });
  if (shownCards.length === 0) {
    ops.push({ op: "text", x: x + 16, y: topY + 28, text: "No visible Design Board cards on this sheet.", size: 9, family, fill: "#64748b" });
  }

  // Right half: Swatch chips
  if (swatches.length > 0) {
    const sx = x + cardsW + colGap;
    const swW = w - cardsW - colGap;
    ops.push({ op: "rect", x: sx, y: topY, w: swW, h: innerH, fill: "#f8fafc", stroke: "#cbd5e1", strokeWidth: 0.7 });
    const rowH = 34;
    swatches.slice(0, Math.floor((innerH - 16) / (rowH + 6))).forEach((sw, idx) => {
      const sy = topY + 10 + idx * (rowH + 6);
      ops.push({ op: "rect", x: sx + 10, y: sy, w: swW - 20, h: rowH, fill: "#ffffff", stroke: "#e2e8f0", strokeWidth: 0.5 });
      ops.push({ op: "rect", x: sx + 16, y: sy + 6, w: 22, h: 22, fill: sw.hex || "#8b7355", stroke: "#94a3b8", strokeWidth: 0.5 });
      ops.push({
        op: "text",
        x: sx + 46,
        y: sy + 14,
        text: fitText(`${sw.specKey ? `[${sw.specKey}] ` : ""}${sw.label || sw.hex}`, 8.5, swW - 76, measure),
        size: 8.5,
        family,
        weight: 700,
        fill: "#1b1f24",
      });
      const subParts = [
        sw.spec ?? "",
        sw.supplier ?? "",
        sw.unitCost !== undefined ? `$${sw.unitCost.toFixed(0)}${sw.unit ? `/${sw.unit}` : ""}` : "",
        sw.leadTimeWeeks !== undefined ? `${sw.leadTimeWeeks}w` : "",
      ].filter(Boolean);
      ops.push({
        op: "text",
        x: sx + 46,
        y: sy + 26,
        text: fitText(subParts.join(" · ") || sw.hex.toUpperCase(), 7.5, swW - 76, measure),
        size: 7.5,
        family,
        fill: "#64748b",
      });
    });
  }
}

function drawFinishTableSection(
  ops: DrawOp[],
  boardSheet: Sheet,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: string,
  family: string,
  measure: MeasureText,
  startIndex = 0,
): { rendered: number; total: number } {
  const swatches = boardSheet.moodboard?.swatches ?? [];
  const label =
    startIndex > 0
      ? "FINISH / FF&E SPECIFICATION SCHEDULE (CONTINUED)"
      : "FINISH / FF&E SPECIFICATION SCHEDULE";
  ops.push({ op: "text", x, y: y + 12, text: label, size: 9, family, weight: 700, fill: accent });
  const ty = y + 20;
  ops.push({ op: "rect", x, y: ty, w, h: 18, fill: "#1b1f24" });
  const cols = [
    { label: "KEY", rx: 0, rw: 0.08 },
    { label: "ITEM", rx: 0.08, rw: 0.28 },
    { label: "SPECIFICATION", rx: 0.36, rw: 0.26 },
    { label: "SUPPLIER", rx: 0.62, rw: 0.16 },
    { label: "COST", rx: 0.78, rw: 0.1 },
    { label: "LEAD", rx: 0.88, rw: 0.12 },
  ];
  for (const c of cols) {
    ops.push({ op: "text", x: x + c.rx * w + 6, y: ty + 12, text: c.label, size: 7, family, weight: 700, fill: "#ffffff" });
  }
  const rowH = 20;
  const maxRows = Math.max(1, Math.floor((h - 44) / rowH));
  const shown = swatches.slice(startIndex, startIndex + maxRows);
  shown.forEach((sw, idx) => {
    const ry = ty + 18 + idx * rowH;
    ops.push({ op: "rect", x, y: ry, w, h: rowH, fill: idx % 2 === 0 ? "#ffffff" : "#f8fafc", stroke: "#e2e8f0", strokeWidth: 0.4 });
    ops.push({ op: "text", x: x + 6, y: ry + 13, text: fitText(sw.specKey ?? "", 7.5, w * 0.07, measure), size: 7.5, family, weight: 700, fill: "#1b1f24" });
    ops.push({ op: "text", x: x + w * 0.08 + 6, y: ry + 13, text: fitText(sw.label || sw.hex, 7.5, w * 0.26, measure), size: 7.5, family, fill: "#1b1f24" });
    ops.push({ op: "text", x: x + w * 0.36 + 6, y: ry + 13, text: fitText(sw.spec ?? "", 7.5, w * 0.24, measure), size: 7.5, family, fill: "#475569" });
    ops.push({ op: "text", x: x + w * 0.62 + 6, y: ry + 13, text: fitText(sw.supplier ?? "", 7.5, w * 0.14, measure), size: 7.5, family, fill: "#475569" });
    ops.push({
      op: "text",
      x: x + w * 0.78 + 6,
      y: ry + 13,
      text: sw.unitCost !== undefined ? `$${sw.unitCost.toFixed(0)}${sw.unit ? `/${sw.unit}` : ""}` : "",
      size: 7.5,
      family,
      fill: "#1b1f24",
    });
    const leadLabel =
      sw.leadTimeWeeks !== undefined
        ? `${sw.leadTimeWeeks} wk${sw.leadTimeWeeks >= 8 ? " !" : ""}`
        : "";
    ops.push({
      op: "text",
      x: x + w * 0.88 + 6,
      y: ry + 13,
      text: leadLabel,
      size: 7.5,
      family,
      weight: sw.leadTimeWeeks !== undefined && sw.leadTimeWeeks >= 8 ? 700 : 400,
      fill: sw.leadTimeWeeks !== undefined && sw.leadTimeWeeks >= 8 ? "#b45309" : "#475569",
    });
  });
  if (swatches.length === 0) {
    ops.push({ op: "text", x: x + 8, y: ty + 34, text: "No material swatches entered on this Design Board yet.", size: 8.5, family, fill: "#64748b" });
  }
  return { rendered: shown.length, total: swatches.length };
}

function drawMilestonesSection(
  ops: DrawOp[],
  schedSheet: Sheet,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: string,
  family: string,
  measure: MeasureText,
): void {
  ops.push({ op: "text", x, y: y + 12, text: "KEY PROJECT MILESTONES & DELIVERABLES", size: 9, family, weight: 700, fill: accent });
  const titleCol = schedSheet.columns[0];
  const durCol = schedSheet.columns.find((c) => c.type === "duration");
  const rows = schedSheet.rows.slice(0, Math.max(1, Math.floor((h - 32) / 22)));
  const sy = y + 22;
  const rowH = 20;
  rows.forEach((r, idx) => {
    const ry = sy + idx * rowH;
    const title = titleCol ? String(r.cells[String(titleCol.id)] ?? "").trim() || "Task" : "Task";
    const dur = durCol ? String(r.cells[String(durCol.id)] ?? "").trim() : "";
    const isMilestone = dur === "0d" || dur === "0";
    ops.push({ op: "rect", x, y: ry, w, h: rowH, fill: idx % 2 === 0 ? "#f8fafc" : "#ffffff", stroke: "#e2e8f0", strokeWidth: 0.4 });
    ops.push({
      op: "rect",
      x: x + 8,
      y: ry + 6,
      w: 8,
      h: 8,
      fill: isMilestone ? accent : "#94a3b8",
    });
    ops.push({
      op: "text",
      x: x + 24,
      y: ry + 13,
      text: fitText(title, 8, w - 120, measure),
      size: 8,
      family,
      weight: isMilestone ? 700 : 400,
      fill: "#1b1f24",
    });
    if (dur) {
      ops.push({
        op: "text",
        x: x + w - 10,
        y: ry + 13,
        text: dur,
        size: 7.5,
        family,
        anchor: "end",
        fill: "#64748b",
      });
    }
  });
}

function drawNotesSection(
  ops: DrawOp[],
  notes: string,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: string,
  family: string,
  measure: MeasureText,
): void {
  ops.push({ op: "text", x, y: y + 12, text: "STUDIO NOTES & REVIEW COMMENTS", size: 9, family, weight: 700, fill: accent });
  ops.push({ op: "rect", x, y: y + 20, w, h: Math.max(40, h - 22), fill: "#f8fafc", stroke: "#cbd5e1", strokeWidth: 0.6 });
  const lines = (notes.trim() || "—").split(/\r?\n/);
  let ly = y + 36;
  for (const line of lines) {
    if (ly > y + h - 10) break;
    ops.push({ op: "text", x: x + 12, y: ly, text: fitText(line, 9, w - 24, measure), size: 9, family, fill: "#1b1f24" });
    ly += 14;
  }
}

function layoutSectionBoxes(
  layout: SheetComposerLayout,
  sections: readonly SheetComposerItemKind[],
  x: number,
  y: number,
  w: number,
  h: number,
): Array<{ sec: SheetComposerItemKind; x: number; y: number; w: number; h: number }> {
  const gap = 16;
  if (layout === "twoColumn" && sections.length >= 2) {
    const leftW = Math.round((w - gap) * 0.58);
    const rightW = w - gap - leftW;
    const rightSecs = sections.slice(1);
    const rh = Math.max(80, Math.floor((h - gap * (rightSecs.length - 1)) / rightSecs.length));
    return [
      { sec: sections[0]!, x, y, w: leftW, h },
      ...rightSecs.map((sec, idx) => ({
        sec,
        x: x + leftW + gap,
        y: y + idx * (rh + gap),
        w: rightW,
        h: rh,
      })),
    ];
  }
  if (layout === "pinupGrid" && sections.length >= 2) {
    const cols = 2;
    const rows = Math.ceil(sections.length / cols);
    const cellW = Math.floor((w - gap) / cols);
    const cellH = Math.max(80, Math.floor((h - gap * (rows - 1)) / rows));
    return sections.map((sec, idx) => ({
      sec,
      x: x + (idx % cols) * (cellW + gap),
      y: y + Math.floor(idx / cols) * (cellH + gap),
      w: cellW,
      h: cellH,
    }));
  }
  const sectionH = Math.max(80, Math.floor((h - gap * (sections.length - 1)) / sections.length));
  return sections.map((sec, sIdx) => ({
    sec,
    x,
    y: y + sIdx * (sectionH + gap),
    w,
    h: sectionH,
  }));
}

/**
 * Render one or more architectural sheet specifications into vector `PlottedPage[]`
 * ready for live SVG preview (`pagesToSvg`) or PDF export (`pagesToPdf`).
 */
export function composeArchitecturalSheets(
  sheets: readonly Sheet[],
  activeSheet: Sheet,
  specs: readonly ComposedSheetSpec[],
  opts: SheetComposerOptions = {},
): PlottedPage[] {
  const effectiveSpecs = specs.length > 0 ? specs : defaultComposedSheets();
  const boardSheet = findBoardSheet(sheets, activeSheet);
  const schedSheet = findScheduleSheet(sheets, activeSheet);
  const family = opts.family ?? "sans-serif";
  const measure = opts.measure ?? estimateTextWidth;
  const accent = opts.accent?.trim() || "#2e7d32";
  const date = opts.date?.trim() || new Date().toISOString().slice(0, 10);
  const firm = opts.firmName?.trim() || "AMALGATIVE SEQUENCE";

  const drafts: Array<{
    page: PlottedPage;
    sheetNo: string;
    title: string;
    showNorthArrow?: boolean;
    showScaleBar?: boolean;
    stampText?: string;
  }> = [];

  for (let specIdx = 0; specIdx < effectiveSpecs.length; specIdx++) {
    const spec = effectiveSpecs[specIdx]!;
    const dims = packPageGeometry(spec.pageSize);
    const margin = 38;
    const innerW = dims.widthPx - margin * 2;
    const headerH = 44;
    const usableH = Math.max(120, dims.heightPx - margin * 2 - headerH - 76);
    const baseNo = spec.number || `ID-${String(specIdx + 1).padStart(2, "0")}`;
    const baseTitle = spec.title || "Architectural Sheet";
    const layout: SheetComposerLayout = spec.layout ?? "stacked";

    const makeHeader = (sheetNo: string, sheetTitle: string): DrawOp[] => [
      { op: "rect", x: 0, y: 0, w: dims.widthPx, h: dims.heightPx, fill: "#ffffff" },
      { op: "rect", x: margin, y: margin, w: innerW, h: 4, fill: accent },
      {
        op: "text",
        x: margin,
        y: margin + 22,
        text: `${sheetNo}  ·  ${sheetTitle}`,
        size: 16,
        family,
        weight: 700,
        fill: "#1b1f24",
      },
      {
        op: "text",
        x: margin + innerW,
        y: margin + 22,
        text: `${firm.toUpperCase()}  ·  ${spec.pageSize.toUpperCase()}`,
        size: 8.5,
        family,
        anchor: "end",
        fill: "#64748b",
      },
    ];

    const ops = makeHeader(baseNo, baseTitle);
    const sections = spec.sections.length > 0 ? spec.sections : (["board"] as const);
    const boxes = layoutSectionBoxes(layout, sections, margin, margin + headerH, innerW, usableH);
    let nextFinishIdx = 0;
    let totalSwatches = 0;

    for (const box of boxes) {
      if (box.sec === "board") {
        drawBoardSection(ops, boardSheet, box.x, box.y, box.w, box.h, accent, family, measure);
      } else if (box.sec === "finishTable") {
        const res = drawFinishTableSection(ops, boardSheet, box.x, box.y, box.w, box.h, accent, family, measure, 0);
        nextFinishIdx = res.rendered;
        totalSwatches = res.total;
      } else if (box.sec === "milestones") {
        drawMilestonesSection(ops, schedSheet, box.x, box.y, box.w, box.h, accent, family, measure);
      } else if (box.sec === "notes") {
        drawNotesSection(ops, spec.notes ?? "", box.x, box.y, box.w, box.h, accent, family, measure);
      }
    }

    drafts.push({
      sheetNo: baseNo,
      title: spec.title || activeSheet.name || "Project Sheet",
      showNorthArrow: spec.showNorthArrow,
      showScaleBar: spec.showScaleBar,
      stampText: spec.stampText,
      page: {
        index: 1,
        total: 1,
        widthPx: dims.widthPx,
        heightPx: dims.heightPx,
        widthMm: dims.widthMm,
        heightMm: dims.heightMm,
        bleedPx: 0,
        ops,
      },
    });

    // Overflow pagination for Finish / FF&E specification tables.
    while (nextFinishIdx < totalSwatches) {
      const contNo = `${baseNo} (Cont.)`;
      const contTitle = `${baseTitle} (Continued)`;
      const contOps = makeHeader(contNo, contTitle);
      const res = drawFinishTableSection(
        contOps,
        boardSheet,
        margin,
        margin + headerH,
        innerW,
        usableH,
        accent,
        family,
        measure,
        nextFinishIdx,
      );
      if (res.rendered <= 0) break;
      nextFinishIdx += res.rendered;
      drafts.push({
        sheetNo: contNo,
        title: contTitle,
        showNorthArrow: spec.showNorthArrow,
        showScaleBar: spec.showScaleBar,
        stampText: spec.stampText,
        page: {
          index: 1,
          total: 1,
          widthPx: dims.widthPx,
          heightPx: dims.heightPx,
          widthMm: dims.widthMm,
          heightMm: dims.heightMm,
          bleedPx: 0,
          ops: contOps,
        },
      });
    }
  }

  const revisions =
    opts.includeRevisions !== false && boardSheet.moodboard?.revisions?.length
      ? boardSheet.moodboard.revisions.slice(-3).map((r, i, arr) => {
          const offset = Math.max(0, (boardSheet.moodboard?.revisions?.length ?? arr.length) - arr.length);
          return {
            rev: `R${offset + i + 1}`,
            date: (r.createdAt || date).slice(0, 10),
            note: r.name || r.note || "Revision",
          };
        })
      : undefined;

  const totalPages = drafts.length;
  return drafts.map((d, idx) => {
    const numbered: PlottedPage = { ...d.page, index: idx + 1, total: totalPages };
    const [withTb] = applyArchitecturalTitleBlock([numbered], {
      clientName: firm,
      title: d.title,
      sheetLabel: `${d.sheetNo} (${idx + 1} of ${totalPages})`,
      date,
      logoDataUrl: opts.logoDataUrl ?? null,
      revisions,
      showNorthArrow: d.showNorthArrow,
      showScaleBar: d.showScaleBar,
      stampText: d.stampText,
      qrUrl: opts.qrUrl ?? null,
    });
    return withTb!;
  });
}
