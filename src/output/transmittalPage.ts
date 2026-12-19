import type { SubmittalIndexEntry } from "../model/suiteInterop";
import { estimateTextWidth, fitText, type DrawOp, type MeasureText, type PlottedPage } from "./draw";
import { readImageSrc } from "./image";
import { packPageGeometry } from "./packPages";
import { encodeQr } from "./qrEncode";
import { applyArchitecturalTitleBlock } from "./titleBlock";

export type TransmittalPurpose = "approval" | "review" | "construction" | "information" | "requested";

export interface TransmittalPdfOptions {
  readonly projectName: string;
  readonly transmittalNo: string;
  readonly issueDate: string;
  readonly to: string;
  readonly attention?: string;
  readonly from?: string;
  readonly purpose: TransmittalPurpose;
  readonly remarks?: string;
  readonly referenceUrl?: string;
  readonly clientName?: string;
  readonly subtitle?: string;
  readonly accent?: string;
  readonly footerText?: string;
  readonly logoDataUrl?: string | null;
  readonly size?: "letter" | "11x17 landscape";
  readonly family?: string;
  readonly measure?: MeasureText;
}

const PURPOSES: readonly { id: TransmittalPurpose; label: string }[] = [
  { id: "approval", label: "For Approval" },
  { id: "review", label: "For Review & Comment" },
  { id: "construction", label: "For Construction" },
  { id: "information", label: "For Information" },
  { id: "requested", label: "As Requested" },
];

function pageDims(size: "letter" | "11x17 landscape"): {
  widthMm: number;
  heightMm: number;
  widthPx: number;
  heightPx: number;
} {
  if (size === "letter") {
    const widthMm = 215.9;
    const heightMm = 279.4;
    const px = 96 / 25.4;
    return {
      widthMm,
      heightMm,
      widthPx: Math.round(widthMm * px),
      heightPx: Math.round(heightMm * px),
    };
  }
  return packPageGeometry("11x17 landscape");
}

function appendQrOps(
  ops: DrawOp[],
  payload: string,
  x: number,
  y: number,
  boxSize: number,
  darkColor: string,
): void {
  const safePayload = payload.trim().slice(0, 180) || "AMALGATIVE-TRANSMITTAL";
  let qr: ReturnType<typeof encodeQr>;
  try {
    qr = encodeQr(safePayload);
  } catch {
    qr = encodeQr(safePayload.slice(0, 64));
  }
  const quiet = 2;
  const totalMods = qr.size + quiet * 2;
  const mod = boxSize / totalMods;
  ops.push({
    op: "rect",
    x,
    y,
    w: boxSize,
    h: boxSize,
    fill: "#ffffff",
    stroke: "#cbd5e1",
    strokeWidth: 0.75,
    from: "transmittal-qr",
  });
  for (let r = 0; r < qr.size; r++) {
    const row = qr.modules[r]!;
    for (let c = 0; c < qr.size; c++) {
      if (!row[c]) continue;
      ops.push({
        op: "rect",
        x: x + (c + quiet) * mod,
        y: y + (r + quiet) * mod,
        w: mod + 0.08,
        h: mod + 0.08,
        fill: darkColor,
        from: "transmittal-qr",
      });
    }
  }
}

function wrapLine(text: string, maxChars: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= maxChars) cur += ` ${w}`;
    else {
      out.push(cur);
      cur = w;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Compile a formal architectural Transmittal Cover Sheet PDF page set with
 * metadata block, purpose checkboxes, crisp vector QR code, itemized drawing/document
 * revision table, remarks box, and receiver sign-off block.
 */
export function transmittalCoverToPdfPages(
  entries: readonly SubmittalIndexEntry[],
  opts: TransmittalPdfOptions,
): PlottedPage[] {
  const size = opts.size ?? "11x17 landscape";
  const dims = pageDims(size);
  const family = opts.family ?? "sans-serif";
  const measure = opts.measure ?? estimateTextWidth;
  const accent = opts.accent?.trim() || "#2e7d32";
  const margin = 44;
  const innerW = dims.widthPx - margin * 2;
  const qrSize = size === "letter" ? 84 : 96;
  const qrPayload =
    opts.referenceUrl?.trim() ||
    `AMALGATIVE-TRANSMITTAL:${opts.transmittalNo.trim() || "T-001"}:${opts.projectName.trim() || "Project"}`;

  const rowH = 22;
  const footerReserve = 178;
  const firstPageTableTop = margin + 214;
  const nextPageTableTop = margin + 62;
  const maxY = dims.heightPx - margin - footerReserve;

  const firstRowsCap = Math.max(4, Math.floor((maxY - firstPageTableTop - 26) / rowH));
  const nextRowsCap = Math.max(6, Math.floor((dims.heightPx - margin - 96 - nextPageTableTop - 26) / rowH));

  const chunks: (readonly SubmittalIndexEntry[])[] = [];
  if (entries.length === 0) {
    chunks.push([]);
  } else {
    chunks.push(entries.slice(0, firstRowsCap));
    let cursor = firstRowsCap;
    while (cursor < entries.length) {
      chunks.push(entries.slice(cursor, cursor + nextRowsCap));
      cursor += nextRowsCap;
    }
  }

  const colDefs = [
    { label: "Sheet", w: 0.1 },
    { label: "Rev", w: 0.08 },
    { label: "Document / Drawing", w: 0.34 },
    { label: "App", w: 0.09 },
    { label: "Approval", w: 0.12 },
    { label: "Status", w: 0.13 },
    { label: "Date", w: 0.14 },
  ];

  const pages: PlottedPage[] = chunks.map((chunk, pageIdx) => {
    const ops: DrawOp[] = [
      { op: "rect", x: 0, y: 0, w: dims.widthPx, h: dims.heightPx, fill: "#ffffff" },
    ];

    // Accent bar & header
    ops.push({ op: "rect", x: margin, y: margin, w: innerW, h: 6, fill: accent });
    const headerY = margin + 28;
    const hdrLogo = opts.logoDataUrl?.trim() ? readImageSrc(opts.logoDataUrl.trim()) : null;
    let textX = margin;
    if (hdrLogo && hdrLogo.width > 0 && hdrLogo.height > 0 && pageIdx === 0) {
      const maxH = 44;
      const maxW = 84;
      const sc = Math.min(maxW / hdrLogo.width, maxH / hdrLogo.height);
      const lw = Math.max(16, Math.round(hdrLogo.width * sc));
      const lh = Math.max(16, Math.round(hdrLogo.height * sc));
      ops.push({ op: "image", x: margin, y: margin + 16, w: lw, h: lh, src: opts.logoDataUrl!.trim(), from: "transmittal-logo" });
      textX = margin + lw + 14;
    }
    ops.push({
      op: "text",
      x: textX,
      y: headerY,
      text: (opts.from?.trim() || opts.clientName?.trim() || "AMALGATIVE STUDIO").toUpperCase(),
      size: 10,
      family,
      weight: 700,
      fill: accent,
    });
    ops.push({
      op: "text",
      x: textX,
      y: headerY + 28,
      text: "LETTER OF TRANSMITTAL",
      size: size === "letter" ? 20 : 24,
      family,
      weight: 700,
      fill: "#1b1f24",
    });
    ops.push({
      op: "text",
      x: textX,
      y: headerY + 46,
      text: fitText(
        `${opts.projectName.trim() || "Project"}${opts.subtitle?.trim() ? `  ·  ${opts.subtitle.trim()}` : ""}`,
        11,
        Math.max(120, dims.widthPx - margin - qrSize - 24 - textX),
        measure,
      ),
      size: 11,
      family,
      fill: "#5f6b76",
    });

    if (pageIdx === 0) {
      // Vector QR code on top-right
      const qrX = dims.widthPx - margin - qrSize;
      const qrY = margin + 14;
      appendQrOps(ops, qrPayload, qrX, qrY, qrSize, "#1b1f24");
      ops.push({
        op: "text",
        x: qrX + qrSize / 2,
        y: qrY + qrSize + 12,
        text: opts.transmittalNo.trim() || "T-001",
        size: 8,
        family,
        weight: 700,
        anchor: "middle",
        fill: "#5f6b76",
      });

      // Metadata grid
      const metaY = margin + 96;
      const metaW = innerW - qrSize - 24;
      const metaH = 62;
      ops.push({
        op: "rect",
        x: margin,
        y: metaY,
        w: metaW,
        h: metaH,
        fill: "#f8fafc",
        stroke: "#cbd5e1",
        strokeWidth: 0.8,
      });
      const halfW = metaW / 2;
      ops.push({ op: "line", x1: margin + halfW, y1: metaY, x2: margin + halfW, y2: metaY + metaH, stroke: "#cbd5e1", strokeWidth: 0.6 });
      ops.push({ op: "line", x1: margin, y1: metaY + metaH / 2, x2: margin + metaW, y2: metaY + metaH / 2, stroke: "#cbd5e1", strokeWidth: 0.6 });

      const metaCell = (x: number, y: number, label: string, val: string, maxW: number) => {
        ops.push({ op: "text", x: x + 8, y: y + 11, text: label.toUpperCase(), size: 7, family, weight: 700, fill: "#64748b" });
        ops.push({ op: "text", x: x + 8, y: y + 24, text: fitText(val || "—", 10, maxW - 16, measure), size: 10, family, weight: 700, fill: "#1b1f24" });
      };
      metaCell(margin, metaY, "To", opts.to || opts.clientName || "Client / Recipient", halfW);
      metaCell(margin + halfW, metaY, "Transmittal No.", opts.transmittalNo || "T-001", halfW);
      metaCell(margin, metaY + metaH / 2, "Attention", opts.attention || "Project Team", halfW);
      metaCell(margin + halfW, metaY + metaH / 2, "Issue Date", opts.issueDate, halfW);

      // Purpose checkboxes row
      const pY = metaY + metaH + 14;
      ops.push({ op: "text", x: margin, y: pY + 10, text: "TRANSMITTED:", size: 8, family, weight: 700, fill: "#475569" });
      let px = margin + 88;
      const step = Math.floor((innerW - 88) / PURPOSES.length);
      for (const p of PURPOSES) {
        const checked = p.id === opts.purpose;
        ops.push({
          op: "rect",
          x: px,
          y: pY,
          w: 11,
          h: 11,
          fill: checked ? accent : "#ffffff",
          stroke: checked ? accent : "#64748b",
          strokeWidth: 0.9,
        });
        if (checked) {
          ops.push({ op: "line", x1: px + 2, y1: pY + 5.5, x2: px + 4.5, y2: pY + 8.5, stroke: "#ffffff", strokeWidth: 1.4 });
          ops.push({ op: "line", x1: px + 4.5, y1: pY + 8.5, x2: px + 9, y2: pY + 2.5, stroke: "#ffffff", strokeWidth: 1.4 });
        }
        ops.push({
          op: "text",
          x: px + 16,
          y: pY + 9.5,
          text: p.label,
          size: 8.5,
          family,
          weight: checked ? 700 : 400,
          fill: checked ? "#1b1f24" : "#475569",
        });
        px += step;
      }
    }

    // Table header
    const tableTop = pageIdx === 0 ? firstPageTableTop : nextPageTableTop;
    ops.push({ op: "rect", x: margin, y: tableTop, w: innerW, h: 24, fill: "#1b1f24" });
    let cx = margin;
    for (const col of colDefs) {
      const cw = innerW * col.w;
      ops.push({
        op: "text",
        x: cx + 6,
        y: tableTop + 15.5,
        text: col.label.toUpperCase(),
        size: 8,
        family,
        weight: 700,
        fill: "#ffffff",
      });
      cx += cw;
    }

    if (chunk.length === 0) {
      ops.push({
        op: "rect",
        x: margin,
        y: tableTop + 24,
        w: innerW,
        h: 34,
        fill: "#f8fafc",
        stroke: "#cbd5e1",
        strokeWidth: 0.6,
      });
      ops.push({
        op: "text",
        x: margin + 10,
        y: tableTop + 45,
        text: "No drawings or document links found on the project sheets.",
        size: 9.5,
        family,
        fill: "#64748b",
      });
    } else {
      chunk.forEach((entry, rIdx) => {
        const ry = tableTop + 24 + rIdx * rowH;
        ops.push({
          op: "rect",
          x: margin,
          y: ry,
          w: innerW,
          h: rowH,
          fill: rIdx % 2 === 0 ? "#ffffff" : "#f8fafc",
          stroke: "#e2e8f0",
          strokeWidth: 0.5,
        });
        const values = [
          entry.sheetNo || "—",
          entry.revision || "—",
          entry.documentName,
          entry.companionApp === "draft" ? "Draft" : entry.companionApp === "redline" ? "Redline" : "Doc",
          entry.approval || "—",
          entry.status || "—",
          entry.scheduledDate || "—",
        ];
        let xCursor = margin;
        colDefs.forEach((col, cIdx) => {
          const cw = innerW * col.w;
          ops.push({
            op: "text",
            x: xCursor + 6,
            y: ry + 14.5,
            text: fitText(values[cIdx] ?? "", 8.5, cw - 12, measure),
            size: 8.5,
            family,
            weight: cIdx === 0 || (cIdx === 4 && (entry.approval === "Hold" || entry.approval === "Revise")) ? 700 : 400,
            fill: cIdx === 4 && entry.approval === "Hold" ? "#b91c1c" : "#1b1f24",
          });
          xCursor += cw;
        });
      });
    }

    // Remarks & Receiver sign-off on first page (or last page if multi-page)
    if (pageIdx === chunks.length - 1) {
      const remTop = dims.heightPx - margin - footerReserve + 12;
      const remW = size === "letter" ? innerW : Math.round(innerW * 0.58);
      const remH = 74;
      ops.push({
        op: "rect",
        x: margin,
        y: remTop,
        w: remW,
        h: remH,
        fill: "#f8fafc",
        stroke: "#cbd5e1",
        strokeWidth: 0.8,
      });
      ops.push({ op: "text", x: margin + 8, y: remTop + 14, text: "REMARKS", size: 7.5, family, weight: 700, fill: "#64748b" });
      const remLines = wrapLine(opts.remarks?.trim() || "Please review the enclosed drawings/documents and notify our office of any discrepancies or comments.", size === "letter" ? 84 : 74).slice(0, 4);
      remLines.forEach((line, idx) => {
        ops.push({
          op: "text",
          x: margin + 8,
          y: remTop + 30 + idx * 12,
          text: line,
          size: 8.5,
          family,
          fill: "#1b1f24",
        });
      });

      const sigY = remTop + remH + 22;
      ops.push({ op: "line", x1: margin, y1: sigY, x2: margin + 200, y2: sigY, stroke: "#334155", strokeWidth: 0.8 });
      ops.push({ op: "text", x: margin, y: sigY + 12, text: "RECEIVED BY (SIGNATURE & NAME)", size: 7.5, family, fill: "#64748b" });
      ops.push({ op: "line", x1: margin + 224, y1: sigY, x2: margin + 350, y2: sigY, stroke: "#334155", strokeWidth: 0.8 });
      ops.push({ op: "text", x: margin + 224, y: sigY + 12, text: "DATE RECEIVED", size: 7.5, family, fill: "#64748b" });
      if (opts.footerText?.trim()) {
        ops.push({
          op: "text",
          x: margin,
          y: sigY + 32,
          text: fitText(opts.footerText.trim(), 7.5, innerW, measure),
          size: 7.5,
          family,
          fill: "#64748b",
        });
      }
    }

    return {
      index: pageIdx + 1,
      total: chunks.length,
      widthPx: dims.widthPx,
      heightPx: dims.heightPx,
      widthMm: dims.widthMm,
      heightMm: dims.heightMm,
      bleedPx: 0,
      ops,
    };
  });

  return applyArchitecturalTitleBlock(pages, {
    clientName: opts.clientName || opts.from,
    title: `Transmittal ${opts.transmittalNo || "T-001"} — ${opts.projectName || "Project"}`,
    sheetLabel: `TR-${opts.transmittalNo || "001"} · ${size.toUpperCase()}`,
    date: opts.issueDate,
    logoDataUrl: opts.logoDataUrl,
  });
}
