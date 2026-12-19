import type { StudioPortfolioSummary } from "../engine/portfolio";
import { estimateTextWidth, fitText, type DrawOp, type MeasureText, type PlottedPage } from "./draw";
import { packPageGeometry } from "./packPages";
import { applyArchitecturalTitleBlock } from "./titleBlock";

export interface PortfolioPdfOptions {
  readonly firmName?: string;
  readonly logoDataUrl?: string | null;
  readonly accent?: string;
  readonly date?: string;
  readonly family?: string;
  readonly measure?: MeasureText;
}

/**
 * Compile an architectural 11×17 landscape Studio Portfolio Executive Summary PDF
 * with KPI cards, stacked Design Approval progress bars per project, upcoming
 * executive milestones, and cross-project resource load.
 */
export function portfolioSummaryToPdfPages(
  summary: StudioPortfolioSummary,
  opts: PortfolioPdfOptions = {},
): PlottedPage[] {
  const dims = packPageGeometry("11x17 landscape");
  const family = opts.family ?? "sans-serif";
  const measure = opts.measure ?? estimateTextWidth;
  const accent = opts.accent?.trim() || "#2e7d32";
  const date = opts.date?.trim() || new Date().toISOString().slice(0, 10);
  const firm = opts.firmName?.trim() || "AMALGATIVE STUDIO";
  const margin = 42;
  const innerW = dims.widthPx - margin * 2;

  const ops: DrawOp[] = [
    { op: "rect", x: 0, y: 0, w: dims.widthPx, h: dims.heightPx, fill: "#ffffff" },
    { op: "rect", x: margin, y: margin, w: innerW, h: 6, fill: accent },
    { op: "text", x: margin, y: margin + 26, text: firm.toUpperCase(), size: 10, family, weight: 700, fill: accent },
    { op: "text", x: margin, y: margin + 54, text: "STUDIO PORTFOLIO EXECUTIVE SUMMARY", size: 22, family, weight: 700, fill: "#1b1f24" },
    { op: "text", x: margin, y: margin + 72, text: `Prepared ${date}  ·  ${summary.projectCount} project${summary.projectCount === 1 ? "" : "s"}  ·  ${summary.totalRows} total deliverables`, size: 10.5, family, fill: "#5f6b76" },
  ];

  // 4 KPI Cards
  const kpiY = margin + 90;
  const kpiGap = 14;
  const kpiW = (innerW - kpiGap * 3) / 4;
  const kpis = [
    { label: "PROJECTS", value: String(summary.projectCount) },
    { label: "KEY MILESTONES", value: String(summary.totalMilestones) },
    { label: "DESIGN APPROVALS", value: `${summary.approvalRatePct}%` },
    { label: "ACTIVE RESOURCES", value: String(summary.resources.length) },
  ];
  kpis.forEach((k, idx) => {
    const x = margin + idx * (kpiW + kpiGap);
    ops.push({ op: "rect", x, y: kpiY, w: kpiW, h: 58, fill: "#f8fafc", stroke: "#cbd5e1", strokeWidth: 0.8 });
    ops.push({ op: "text", x: x + 12, y: kpiY + 18, text: k.label, size: 7.5, family, weight: 700, fill: "#64748b" });
    ops.push({ op: "text", x: x + 12, y: kpiY + 46, text: k.value, size: 22, family, weight: 700, fill: "#1b1f24" });
  });

  // Design Approval Status rows with stacked horizontal bar
  let y = kpiY + 84;
  ops.push({ op: "text", x: margin, y, text: "DESIGN APPROVAL STATUS BY PROJECT", size: 10, family, weight: 700, fill: "#1b1f24" });
  y += 10;
  ops.push({ op: "rect", x: margin, y, w: innerW, h: 20, fill: "#1b1f24" });
  ops.push({ op: "text", x: margin + 8, y: y + 13.5, text: "PROJECT", size: 7.5, family, weight: 700, fill: "#ffffff" });
  ops.push({ op: "text", x: margin + innerW * 0.34, y: y + 13.5, text: "ITEMS / AVG %", size: 7.5, family, weight: 700, fill: "#ffffff" });
  ops.push({ op: "text", x: margin + innerW * 0.5, y: y + 13.5, text: "APPROVAL BREAKDOWN", size: 7.5, family, weight: 700, fill: "#ffffff" });
  ops.push({ op: "text", x: margin + innerW * 0.8, y: y + 13.5, text: "A / R / H / P", size: 7.5, family, weight: 700, fill: "#ffffff" });
  y += 20;

  const projLimit = Math.min(summary.projects.length, 8);
  const rowH = 26;
  for (let i = 0; i < projLimit; i++) {
    const p = summary.projects[i]!;
    ops.push({ op: "rect", x: margin, y, w: innerW, h: rowH, fill: i % 2 === 0 ? "#ffffff" : "#f8fafc", stroke: "#e2e8f0", strokeWidth: 0.5 });
    ops.push({ op: "text", x: margin + 8, y: y + 16.5, text: fitText(p.projectName, 9.5, innerW * 0.31, measure), size: 9.5, family, weight: 700, fill: "#1b1f24" });
    ops.push({
      op: "text",
      x: margin + innerW * 0.34,
      y: y + 16.5,
      text: `${p.totalRows} items${p.averagePercentComplete !== null ? ` · ${p.averagePercentComplete}%` : ""}`,
      size: 8.5,
      family,
      fill: "#475569",
    });

    // Stacked bar
    const barX = margin + innerW * 0.5;
    const barW = innerW * 0.27;
    const barY = y + 7;
    const barH = 12;
    ops.push({ op: "rect", x: barX, y: barY, w: barW, h: barH, fill: "#e2e8f0" });
    const tot = Math.max(1, p.approvals.totalCards);
    let cx = barX;
    const segs: Array<[number, string]> = [
      [p.approvals.approved, "#15803d"],
      [p.approvals.revise, "#d97706"],
      [p.approvals.hold, "#dc2626"],
      [p.approvals.pending, "#94a3b8"],
    ];
    for (const [count, color] of segs) {
      if (count <= 0) continue;
      const sw = (count / tot) * barW;
      ops.push({ op: "rect", x: cx, y: barY, w: sw, h: barH, fill: color });
      cx += sw;
    }

    ops.push({
      op: "text",
      x: margin + innerW * 0.8,
      y: y + 16.5,
      text: `${p.approvals.approved} / ${p.approvals.revise} / ${p.approvals.hold} / ${p.approvals.pending}`,
      size: 8.5,
      family,
      fill: "#1b1f24",
    });
    y += rowH;
  }

  // Two-column bottom section: Milestones + Resource Load
  const botTop = Math.max(y + 26, dims.heightPx - margin - 340);
  const colGap = 24;
  const halfW = (innerW - colGap) / 2;

  // Left: Milestones
  ops.push({ op: "text", x: margin, y: botTop, text: "EXECUTIVE MILESTONES", size: 10, family, weight: 700, fill: "#1b1f24" });
  const mTop = botTop + 10;
  ops.push({ op: "rect", x: margin, y: mTop, w: halfW, h: 18, fill: "#334155" });
  ops.push({ op: "text", x: margin + 6, y: mTop + 12, text: "DATE", size: 7, family, weight: 700, fill: "#ffffff" });
  ops.push({ op: "text", x: margin + 84, y: mTop + 12, text: "MILESTONE", size: 7, family, weight: 700, fill: "#ffffff" });
  ops.push({ op: "text", x: margin + halfW - 76, y: mTop + 12, text: "STATUS", size: 7, family, weight: 700, fill: "#ffffff" });
  summary.milestones.slice(0, 9).forEach((m, idx) => {
    const ry = mTop + 18 + idx * 20;
    ops.push({ op: "rect", x: margin, y: ry, w: halfW, h: 20, fill: idx % 2 === 0 ? "#ffffff" : "#f8fafc", stroke: "#e2e8f0", strokeWidth: 0.4 });
    ops.push({ op: "text", x: margin + 6, y: ry + 13, text: m.date || "—", size: 8, family, fill: "#475569" });
    ops.push({ op: "text", x: margin + 84, y: ry + 13, text: fitText(`${m.projectName}: ${m.title}`, 8, halfW - 166, measure), size: 8, family, fill: "#1b1f24" });
    ops.push({ op: "text", x: margin + halfW - 76, y: ry + 13, text: fitText(m.status, 8, 70, measure), size: 8, family, fill: "#475569" });
  });

  // Right: Resource Load
  const rx = margin + halfW + colGap;
  ops.push({ op: "text", x: rx, y: botTop, text: "CROSS-PROJECT RESOURCE LOAD", size: 10, family, weight: 700, fill: "#1b1f24" });
  ops.push({ op: "rect", x: rx, y: mTop, w: halfW, h: 18, fill: "#334155" });
  ops.push({ op: "text", x: rx + 6, y: mTop + 12, text: "RESOURCE", size: 7, family, weight: 700, fill: "#ffffff" });
  ops.push({ op: "text", x: rx + halfW * 0.56, y: mTop + 12, text: "PROJECTS", size: 7, family, weight: 700, fill: "#ffffff" });
  ops.push({ op: "text", x: rx + halfW * 0.74, y: mTop + 12, text: "TASKS", size: 7, family, weight: 700, fill: "#ffffff" });
  ops.push({ op: "text", x: rx + halfW * 0.87, y: mTop + 12, text: "LOAD", size: 7, family, weight: 700, fill: "#ffffff" });
  summary.resources.slice(0, 9).forEach((r, idx) => {
    const ry = mTop + 18 + idx * 20;
    ops.push({ op: "rect", x: rx, y: ry, w: halfW, h: 20, fill: idx % 2 === 0 ? "#ffffff" : "#f8fafc", stroke: "#e2e8f0", strokeWidth: 0.4 });
    ops.push({ op: "text", x: rx + 6, y: ry + 13, text: fitText(r.resource, 8, halfW * 0.52, measure), size: 8, family, weight: 700, fill: "#1b1f24" });
    ops.push({ op: "text", x: rx + halfW * 0.56, y: ry + 13, text: String(r.projectCount), size: 8, family, fill: "#475569" });
    ops.push({ op: "text", x: rx + halfW * 0.74, y: ry + 13, text: String(r.taskCount), size: 8, family, fill: "#1b1f24" });
    ops.push({ op: "text", x: rx + halfW * 0.87, y: ry + 13, text: r.overloaded ? "High" : "Normal", size: 8, family, weight: r.overloaded ? 700 : 400, fill: r.overloaded ? "#b91c1c" : "#15803d" });
  });

  const page: PlottedPage = {
    index: 1,
    total: 1,
    widthPx: dims.widthPx,
    heightPx: dims.heightPx,
    widthMm: dims.widthMm,
    heightMm: dims.heightMm,
    bleedPx: 0,
    ops,
  };

  return applyArchitecturalTitleBlock([page], {
    clientName: firm,
    title: "Studio Portfolio Executive Summary",
    sheetLabel: "PF-01 · 11X17 LANDSCAPE",
    date,
    logoDataUrl: opts.logoDataUrl,
  });
}
