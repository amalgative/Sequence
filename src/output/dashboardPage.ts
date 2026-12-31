import { loadSeverity, type DashboardData, type WidgetData } from "../engine/dashboard";
import { estimateTextWidth, fitText, type DrawOp, type MeasureText, type PlottedPage } from "./draw";

/**
 * §12.2 — a dashboard as a PRINTED page: the printed (SVG) half of the owner's ruling
 * (2026-09-23). Drawn with the plotter's own ops, so `pagesToPdf`, `pagesToSvg` and `pageToPng`
 * turn it into a file exactly as they do a Gantt — one printing path, not a second.
 *
 * ⚠ It draws `DashboardData`, never the schedule: the numbers are the ones `engine/dashboard.ts`
 * computed for the screen, so paper and screen cannot disagree. Charts are redrawn here as rects,
 * lines and polygons — Chart.js paints a canvas, which is pixels, not a vector a plotter can print.
 *
 * ⚠ A3 landscape pages: widgets flow into the dashboard's grid, and the rows that do not fit carry
 * on onto the NEXT page. (A first version left them off with a line saying so — honest, but a
 * dashboard that loses a third of itself on paper is not the one on screen.)
 */

export const DASHBOARD_PAGE = { widthMm: 420, heightMm: 297, dpi: 96 } as const;
const PX = DASHBOARD_PAGE.dpi / 25.4;

export interface DashboardPageInput {
  data: DashboardData;
  family: string;
  /** A Gantt widget's plotted page, by widget id — drawn by the plotter, scaled into its cell. */
  gantt?: Map<string, PlottedPage>;
  measure?: MeasureText;
  colours?: { text: string; dim: string; line: string; background: string; card: string; good: string; bad: string; series: string[] };
}

/** ⚠ Exported for `conductor/widgetImages.ts`, which flattens a picture onto `card` so it sits on the cell it prints in. */
export const DEFAULT_COLOURS = {
  text: "#1b1f24",
  dim: "#5f6b76",
  line: "#c9d1d9",
  background: "#ffffff",
  card: "#f6f8fa",
  good: "#2f855a",
  bad: "#c53030",
  series: ["#4e79a7", "#f28e2b", "#59a14f", "#e15759", "#76b7b2", "#edc948", "#b07aa1", "#9c755f"],
};

/** The smallest a grid row may be squeezed to before the next rows move to a new page. */
const MIN_ROW_MM = 62;

export function dashboardPages(input: DashboardPageInput): PlottedPage[] {
  const cols = input.data.columns;
  // Lay the widgets into grid rows first — that decides how many rows there are to paginate.
  const rows: DashboardData["widgets"][] = [];
  let used = cols;
  for (const w of input.data.widgets) {
    if (used + w.span > cols) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1].push(w);
    used += w.span;
  }
  const H = Math.round(DASHBOARD_PAGE.heightMm * PX);
  const margin = 12 * PX;
  const gap = 5 * PX;
  const top = margin + 46;
  const perPage = Math.max(1, Math.floor((H - top - margin + gap) / (MIN_ROW_MM * PX + gap)));
  const chunks = rows.length ? Array.from({ length: Math.ceil(rows.length / perPage) }, (_, i) => rows.slice(i * perPage, (i + 1) * perPage)) : [[]];
  return chunks.map((chunk, i) => ({
    ...dashboardPage({ ...input, data: { ...input.data, widgets: chunk.flat() } }),
    index: i + 1,
    total: chunks.length,
  }));
}

/** One page: the widgets given, in the grid, rows stretched to fill it. */
export function dashboardPage(input: DashboardPageInput): PlottedPage {
  const W = Math.round(DASHBOARD_PAGE.widthMm * PX);
  const H = Math.round(DASHBOARD_PAGE.heightMm * PX);
  const c = input.colours ?? DEFAULT_COLOURS;
  const measure = input.measure ?? estimateTextWidth;
  const f = input.family;
  const ops: DrawOp[] = [{ op: "rect", x: 0, y: 0, w: W, h: H, fill: c.background }];
  const margin = 12 * PX;
  const gap = 5 * PX;

  const text = (x: number, y: number, t: string, size: number, fill = c.text, extra: Partial<Extract<DrawOp, { op: "text" }>> = {}) =>
    ops.push({ op: "text", x, y, text: t, size, family: f, fill, ...extra });

  text(margin, margin + 16, input.data.name, 22, c.text, { weight: 700 });
  text(margin, margin + 34, input.data.scope, 10, c.dim);

  // The grid: rows sized to fill the page, widgets flowing left to right.
  const top = margin + 46;
  const cols = input.data.columns;
  const cellW = (W - margin * 2 - gap * (cols - 1)) / cols;
  const placed: { w: DashboardData["widgets"][number]; col: number; row: number }[] = [];
  let col = 0;
  let row = 0;
  for (const w of input.data.widgets) {
    if (col + w.span > cols) {
      col = 0;
      row += 1;
    }
    placed.push({ w, col, row });
    col += w.span;
  }
  const rows = Math.max(1, row + 1);
  const cellH = (H - top - margin - gap * (rows - 1)) / rows;
  let left = 0;
  for (const { w, col: cx, row: ry } of placed) {
    const x = margin + cx * (cellW + gap);
    const y = top + ry * (cellH + gap);
    if (y + cellH > H - margin + 1) {
      left += 1;
      continue;
    }
    const width = cellW * w.span + gap * (w.span - 1);
    ops.push({ op: "rect", x, y, w: width, h: cellH, fill: c.card, stroke: c.line, strokeWidth: 1, radius: 4 });
    const pad = 8;
    if (w.title) text(x + pad, y + pad + 12, fitText(w.title, 12, width - pad * 2, measure, true), 12, c.text, { weight: 600 });
    const body = { x: x + pad, y: y + pad + 22, w: width - pad * 2, h: cellH - pad * 2 - 22 - notesHeight(w.data) };
    drawWidget(w.id, w.data, body, ops, { c, f, measure, gantt: input.gantt });
    let ny = y + cellH - pad - notesHeight(w.data) + 9;
    for (const n of w.data.notes) {
      text(x + pad, ny, fitText(n, 8, width - pad * 2, measure), 8, c.dim);
      ny += 10;
    }
  }
  if (left > 0) {
    text(margin, H - margin / 2, `${left} widget${left === 1 ? "" : "s"} did not fit on this page and ${left === 1 ? "is" : "are"} not shown.`, 10, c.bad);
  }
  return { index: 1, total: 1, widthPx: W, heightPx: H, widthMm: DASHBOARD_PAGE.widthMm, heightMm: DASHBOARD_PAGE.heightMm, bleedPx: 0, ops };
}

const notesHeight = (d: WidgetData) => d.notes.length * 10;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Ctx {
  c: typeof DEFAULT_COLOURS;
  f: string;
  measure: MeasureText;
  gantt?: Map<string, PlottedPage>;
}

function drawWidget(id: string, d: WidgetData, b: Box, ops: DrawOp[], ctx: Ctx): void {
  const { c, f, measure } = ctx;
  const text = (x: number, y: number, t: string, size: number, fill = c.text, extra: Partial<Extract<DrawOp, { op: "text" }>> = {}) =>
    ops.push({ op: "text", x, y, text: t, size, family: f, fill, ...extra });
  switch (d.kind) {
    case "metric":
      text(b.x, b.y + 30, d.value || "—", 30, d.status === "bad" ? c.bad : d.status === "good" ? c.good : c.text, { weight: 700 });
      text(b.x, b.y + 46, d.label, 10, c.dim);
      if (d.trend) {
        const arrow = d.trend.direction === "up" ? "▲" : d.trend.direction === "down" ? "▼" : "▶";
        const delta = d.trend.text ?? `${d.trend.delta > 0 ? "+" : ""}${Math.round(d.trend.delta * 100) / 100}`;
        text(b.x, b.y + 60, fitText(`${arrow} ${delta} since ${d.trend.since}`, 9, b.w, measure), 9, c.text);
      }
      return;
    case "chart":
      return drawChart(d, b, ops, ctx);
    case "sCurve": {
      if (!d.data || !d.data.periods.length) return;
      // ⚠ A series with no values is NOT drawn as a line along zero — the screen draws nothing
      //   there, and a flat line reads as "nothing was spent", not "there is nothing to show".
      const series = [
        { name: "Planned", values: d.data.planned, colour: c.series[0], dash: undefined as number[] | undefined },
        { name: "Baseline", values: d.data.baseline, colour: c.series[1], dash: [6, 4] },
      ]
        .filter((s) => s.values.some((v) => v !== null))
        .map((s) => ({ ...s, values: s.values.map((v) => v ?? 0) }));
      const max = Math.max(1, ...series.flatMap((s) => s.values), d.data.earned?.value ?? 0, d.data.actual?.value ?? 0);
      const plot = axes(b, d.data.periods.map((p) => p.label), max, ops, ctx);
      // ⚠ Colour and dash belong to the SERIES, not its position — Baseline stays dashed orange
      //   whether or not Planned is drawn beside it.
      series.forEach((s) =>
        ops.push({ op: "polyline", points: s.values.map((v, j) => [plot.xAt(j), plot.yAt(v)] as [number, number]), stroke: s.colour, strokeWidth: 2, ...(s.dash ? { dash: s.dash } : {}) }),
      );
      const at = (date: string) => Math.max(0, d.data!.periods.findIndex((p) => p.end >= date));
      // §12.3 — earned and actual at the snapshots' data dates, joined, then today's point.
      const pairs: [typeof d.data.earned, { date: string; value: number }[] | undefined][] = [
        [d.data.earned, d.data.earnedHistory],
        [d.data.actual, d.data.actualHistory],
      ];
      for (const [i, [p, history]] of pairs.entries()) {
        const pts = [...(history ?? []), ...(p ? [p] : [])].map((h) => [plot.xAt(at(h.date)), plot.yAt(h.value)] as [number, number]);
        if (pts.length > 1) ops.push({ op: "polyline", points: pts, stroke: c.series[2 + i], strokeWidth: 1.5 });
        for (const [cx, cy] of pts) ops.push({ op: "circle", cx, cy, r: 4, fill: c.series[2 + i] });
      }
      legend(b, ["Planned", "Baseline", "Earned (data date)", "Actual (data date)"], ops, ctx);
      return;
    }
    case "costSummary": {
      // ⚠ Costing off prints the same sentence the screen shows — never a column of zeros.
      if (d.off) return printOff(d.off, b, ops, ctx);
      const rowH = Math.max(11, Math.min(16, (b.h - 12) / Math.max(1, d.figures?.length ?? 1)));
      (d.figures ?? []).forEach((fig, i) => {
        const y = b.y + 12 + i * rowH;
        text(b.x, y, fitText(fig.label, 10, b.w * 0.62, measure), 10, c.dim);
        text(b.x + b.w, y, fig.value || "—", 11, c.text, { weight: 700, anchor: "end" });
      });
      if (d.dataDate) text(b.x, b.y + 12 + (d.figures?.length ?? 0) * rowH, `At the data date, ${d.dataDate}`, 8, c.dim);
      return;
    }
    case "earnedValue": {
      if (d.off) return printOff(d.off, b, ops, ctx);
      const colour = (s: string | undefined) => (s === "bad" ? c.bad : s === "good" ? c.good : c.text);
      const half = b.w / 2;
      (["cpi", "spi"] as const).forEach((k, i) => {
        const ix = d[k];
        text(b.x + i * half, b.y + 30, ix?.value || "—", 30, colour(ix?.status), { weight: 700 });
        text(b.x + i * half, b.y + 46, k === "cpi" ? "CPI — cost performance" : "SPI — schedule performance", 10, c.dim);
      });
      const eac = `Forecast at completion (EAC): ${d.eac?.value || "—"}${d.vac?.value ? ` · variance at completion ${d.vac.value}` : ""}`;
      text(b.x, b.y + 64, fitText(eac, 10, b.w, measure), 10, c.text);
      // §8.5 — the formula is named on paper too, blank EAC or not.
      text(b.x, b.y + 77, fitText(`EAC formula: ${d.formulaLabel}`, 8, b.w, measure), 8, c.dim);
      if (d.dataDate) text(b.x, b.y + 88, `At the data date, ${d.dataDate}`, 8, c.dim);
      return;
    }
    case "resourceLoad":
      if (d.off) return printOff(d.off, b, ops, ctx);
      return drawLoadHeatmap(d, b, ops, ctx);
    case "report": {
      const r = d.result;
      if (!r || !r.ok) {
        if (r && !r.ok) text(b.x, b.y + 12, fitText(r.error, 9, b.w, measure), 9, c.bad);
        return;
      }
      const colW = b.w / Math.max(1, r.columns.length);
      r.columns.forEach((col, i) => text(b.x + i * colW, b.y + 10, fitText(col.name, 9, colW - 4, measure, true), 9, c.text, { weight: 600 }));
      ops.push({ op: "line", x1: b.x, y1: b.y + 14, x2: b.x + b.w, y2: b.y + 14, stroke: c.line, strokeWidth: 1 });
      const rowsFit = Math.max(0, Math.floor((b.h - 30) / 12));
      const rows = r.lines.filter((l) => l.kind === "row").slice(0, rowsFit);
      rows.forEach((l, j) => {
        if (l.kind !== "row") return;
        r.columns.forEach((col, i) => text(b.x + i * colW, b.y + 26 + j * 12, fitText(l.text[col.id] ?? "", 9, colW - 4, measure), 9));
      });
      const foot = [r.rowCount > rows.length ? `${rows.length} of ${r.rowCount} rows shown` : "", ...r.summaries.map((s) => `${s.fn} of ${s.column}: ${s.value || "—"}`)].filter(Boolean).join(" · ");
      text(b.x, b.y + b.h - 2, fitText(foot, 9, b.w, measure), 9, c.dim);
      return;
    }
    case "gantt": {
      const page = ctx.gantt?.get(id);
      if (!page) {
        text(b.x, b.y + 12, "No Gantt could be plotted for this widget.", 9, c.dim);
        return;
      }
      const s = Math.min(b.w / page.widthPx, b.h / page.heightPx);
      for (const op of page.ops) ops.push(scaleOp(op, s, b.x, b.y));
      return;
    }
    case "quality": {
      const q = d.summary;
      if (!q) return;
      text(b.x, b.y + 16, `${q.passed} passed · ${q.failed} failed · ${q.notApplicable} could not run`, 12, q.failed ? c.bad : c.text);
      q.checks
        .filter((ch) => ch.status === "fail")
        .slice(0, Math.max(0, Math.floor((b.h - 28) / 11)))
        .forEach((ch, i) => text(b.x, b.y + 32 + i * 11, fitText(`• ${ch.name}`, 9, b.w, measure), 9));
      return;
    }
    case "shortcuts":
      d.links.forEach((l, i) => {
        const where = l.target.kind === "url" ? l.target.url : l.target.kind === "report" ? "report" : "view";
        text(b.x, b.y + 12 + i * 12, fitText(`${l.label} — ${where}${l.broken ? " (gone)" : ""}`, 10, b.w, measure), 10, l.broken ? c.bad : c.text);
      });
      return;
    case "text": {
      let y = b.y;
      if (d.image) {
        ops.push({ op: "image", x: b.x, y, w: Math.min(b.w, 120), h: 40, src: d.image });
        y += 46;
      }
      for (const line of wrap(d.text, 11, b.w, measure)) {
        if (y + 12 > b.y + b.h) break;
        text(b.x, y + 11, line, 11);
        y += 14;
      }
      return;
    }
    case "designApprovals": {
      const pct = d.approvalRate === null ? "—" : `${Math.round(d.approvalRate * 100)}%`;
      text(b.x, b.y + 26, pct, 26, d.approved > 0 ? c.good : c.text, { weight: 700 });
      text(b.x + b.w, b.y + 24, `${d.approved}/${d.total} approved`, 10, c.dim, { anchor: "end" });
      if (d.total > 0) {
        const segs = [
          { n: d.approved, fill: c.good },
          { n: d.revise, fill: c.series[1] ?? c.text },
          { n: d.hold, fill: c.bad },
          { n: d.pending, fill: c.line },
        ];
        let sx = b.x;
        for (const seg of segs) {
          if (seg.n <= 0) continue;
          const sw = (seg.n / d.total) * b.w;
          ops.push({ op: "rect", x: sx, y: b.y + 36, w: sw, h: 8, fill: seg.fill });
          sx += sw;
        }
      }
      const counts = `Approved ${d.approved} · Revise ${d.revise} · Hold ${d.hold} · Pending ${d.pending}`;
      text(b.x, b.y + 58, fitText(counts, 9, b.w, measure), 9, c.dim);
      return;
    }
    case "submittalReadiness": {
      const pct = d.readyRate === null ? "—" : `${Math.round(d.readyRate * 100)}%`;
      text(b.x, b.y + 20, `${pct} ready`, 16, d.ready > 0 ? c.good : c.text, { weight: 700 });
      text(b.x + b.w, b.y + 18, `${d.ready}/${d.total} submittals`, 9, c.dim, { anchor: "end" });
      const labelW = Math.min(82, b.w * 0.34);
      const barMaxW = Math.max(20, b.w - labelW - 28);
      d.buckets.forEach((bk, i) => {
        const ry = b.y + 30 + i * 16;
        if (ry + 12 > b.y + b.h) return;
        text(b.x, ry + 9, fitText(bk.label, 9, labelW - 4, measure), 9, c.dim);
        ops.push({ op: "rect", x: b.x + labelW, y: ry + 2, w: barMaxW, h: 7, fill: c.line });
        const fill =
          bk.tone === "good" ? c.good : bk.tone === "bad" ? c.bad : bk.tone === "warn" ? c.series[1] : c.dim;
        const bw = d.total > 0 ? (bk.count / d.total) * barMaxW : 0;
        if (bw > 0) ops.push({ op: "rect", x: b.x + labelW, y: ry + 2, w: bw, h: 7, fill });
        text(b.x + b.w, ry + 9, String(bk.count), 9, c.text, { anchor: "end", weight: 600 });
      });
      return;
    }
    case "workbookSummary": {
      let y = b.y + 14;
      for (const k of d.kpis.slice(0, 6)) {
        if (y > b.y + b.h - 10) break;
        text(b.x, y, fitText(k.name, 9, b.w * 0.55, measure), 9, c.dim);
        text(b.x + b.w, y, fitText(k.value, 9, b.w * 0.42, measure), 9, c.text, { anchor: "end", weight: k.computed ? 700 : 400 });
        y += 14;
      }
      if (d.carbonSummary && y + 14 < b.y + b.h) {
        y += 3;
        text(b.x, y, "6D Embodied Carbon", 9, c.dim, { weight: 700 });
        const lowStr =
          d.carbonSummary.lowCarbonTCo2e !== null
            ? ` · Low-C ${d.carbonSummary.lowCarbonTCo2e} tCO2e${d.carbonSummary.savedPct !== null ? ` (-${d.carbonSummary.savedPct}%)` : ""}`
            : "";
        text(b.x + b.w, y, fitText(`${d.carbonSummary.totalTCo2e} tCO2e${lowStr}`, 8.5, b.w * 0.52, measure), 8.5, c.good, {
          anchor: "end",
          weight: 600,
        });
        y += 14;
      }
      if (d.scenarios.length > 1 && y + 16 < b.y + b.h) {
        y += 4;
        text(b.x, y, "VE Scenarios", 9, c.dim, { weight: 700 });
        y += 13;
        for (const sc of d.scenarios.slice(0, 4)) {
          if (y > b.y + b.h - 6) break;
          text(b.x, y, fitText(sc.name, 8.5, b.w * 0.55, measure), 8.5, c.text);
          const deltaStr = sc.delta !== null && sc.delta !== 0 ? ` (${sc.delta > 0 ? "+" : ""}${Math.round(sc.delta)})` : "";
          text(b.x + b.w, y, fitText(`${sc.value}${deltaStr}`, 8.5, b.w * 0.42, measure), 8.5, sc.delta !== null && sc.delta < 0 ? c.good : c.text, { anchor: "end" });
          y += 13;
        }
      }
      return;
    }
  }
}

/** A cost widget with costing off: the explanation, wrapped into the widget's body. */
export function printOff(why: string, b: Box, ops: DrawOp[], ctx: Ctx): void {
  let y = b.y;
  for (const line of wrap(why, 11, b.w, ctx.measure)) {
    if (y + 12 > b.y + b.h) break;
    ops.push({ op: "text", x: b.x, y: y + 11, text: line, size: 11, family: ctx.f, fill: ctx.c.text });
    y += 14;
  }
}

/**
 * §7.5's heatmap on paper: resources down, periods across, the busiest day's figure in every
 * loaded cell and over-capacity cells red by severity — the screen's table, cell for cell. ⚠ The
 * periods that do not fit the cell's width are NOT squeezed into unreadable slivers: the page
 * stops and says how many it left off (invariant 8), and a longer period shows the rest.
 */
function drawLoadHeatmap(d: Extract<WidgetData, { kind: "resourceLoad" }>, b: Box, ops: DrawOp[], ctx: Ctx): void {
  const { c, f, measure } = ctx;
  if (!d.resources.length || !d.periods.length) return;
  const nameW = Math.min(b.w * 0.28, 120);
  const minCell = 26;
  const fit = Math.max(1, Math.floor((b.w - nameW) / minCell));
  const periods = d.periods.slice(0, fit);
  // ⚠ Capped, so four weeks across a whole A3 cell read as a table rather than four banners.
  const cellW = Math.min(64, (b.w - nameW) / periods.length);
  const headH = 14;
  const footH = d.periods.length > periods.length ? 11 : 0;
  const rowH = Math.max(10, Math.min(18, (b.h - headH - footH) / d.resources.length));
  const rowsFit = Math.max(0, Math.floor((b.h - headH - footH) / rowH));
  const every = Math.max(1, Math.ceil(36 / cellW));
  periods.forEach((p, i) => {
    if (i % every) return;
    ops.push({ op: "text", x: b.x + nameW + i * cellW + 1, y: b.y + 10, text: fitText(p.label, 7, cellW * every - 2, measure), size: 7, family: f, fill: c.dim });
  });
  d.resources.slice(0, rowsFit).forEach((r, j) => {
    const y = b.y + headH + j * rowH;
    const label = r.overDays ? `${r.name} · over on ${r.overDays} day${r.overDays === 1 ? "" : "s"}` : r.name;
    ops.push({ op: "text", x: b.x, y: y + rowH / 2 + 3, text: fitText(label, 8, nameW - 4, measure), size: 8, family: f, fill: r.overDays ? c.bad : c.text });
    periods.forEach((_, i) => {
      const cell = r.cells[i];
      const x = b.x + nameW + i * cellW;
      const sev = cell ? loadSeverity(cell) : null;
      ops.push({ op: "rect", x, y, w: cellW, h: rowH, fill: sev ? (sev.tone === "over" ? c.bad : c.series[0]) : c.card, stroke: c.line, strokeWidth: 0.5, ...(sev ? { opacity: sev.strength } : {}) });
      if (cell && cell.peak > 0 && cellW >= 18) {
        ops.push({ op: "text", x: x + cellW / 2, y: y + rowH / 2 + 3, text: `${Math.round(cell.peak)}%${cell.indeterminate ? "?" : ""}`, size: 7, family: f, fill: sev?.tone === "over" ? "#ffffff" : c.text, anchor: "middle", ...(cell.over ? { weight: 700 } : {}) });
      }
    });
  });
  const leftOff = [d.periods.length > periods.length ? `${d.periods.length - periods.length} later periods do not fit — choose a longer period to print them` : "", d.resources.length > rowsFit ? `${d.resources.length - rowsFit} resources do not fit` : ""].filter(Boolean).join(" · ");
  if (leftOff) ops.push({ op: "text", x: b.x, y: b.y + b.h - 2, text: fitText(leftOff, 8, b.w, measure), size: 8, family: f, fill: c.bad });
}

function drawChart(d: Extract<WidgetData, { kind: "chart" }>, b: Box, ops: DrawOp[], ctx: Ctx): void {
  const { c } = ctx;
  if (d.chart === "scatter") {
    if (!d.points.length) return;
    const xs = d.points.map((p) => p.x);
    const ys = d.points.map((p) => p.y);
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    const [y0, y1] = [Math.min(0, ...ys), Math.max(1, ...ys)];
    ops.push({ op: "line", x1: b.x, y1: b.y + b.h, x2: b.x + b.w, y2: b.y + b.h, stroke: c.line });
    ops.push({ op: "line", x1: b.x, y1: b.y, x2: b.x, y2: b.y + b.h, stroke: c.line });
    for (const p of d.points) {
      const cx = b.x + ((p.x - x0) / Math.max(1e-9, x1 - x0)) * b.w;
      const cy = b.y + b.h - ((p.y - y0) / Math.max(1e-9, y1 - y0)) * b.h;
      ops.push({ op: "circle", cx, cy, r: 3, fill: c.series[0] });
    }
    return;
  }
  if (!d.labels.length) return;
  if (d.chart === "pie" || d.chart === "donut") {
    const values = d.series[0]?.values ?? [];
    const total = values.reduce((a, v) => a + Math.max(0, v), 0);
    if (total <= 0) return;
    const r = Math.min(b.w * 0.6, b.h) / 2 - 2;
    const cx = b.x + r + 2;
    const cy = b.y + b.h / 2;
    let a0 = -Math.PI / 2;
    values.forEach((v, i) => {
      const a1 = a0 + (Math.max(0, v) / total) * Math.PI * 2;
      const pts: [number, number][] = [[cx, cy]];
      const steps = Math.max(2, Math.ceil(((a1 - a0) / (Math.PI * 2)) * 72));
      for (let k = 0; k <= steps; k++) {
        const a = a0 + ((a1 - a0) * k) / steps;
        pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
      ops.push({ op: "polygon", points: pts, fill: c.series[i % c.series.length] });
      a0 = a1;
    });
    if (d.chart === "donut") ops.push({ op: "circle", cx, cy, r: r * 0.55, fill: c.card });
    legend({ x: cx + r + 12, y: b.y, w: b.w - 2 * r - 14, h: b.h }, d.labels.map((l, i) => `${l}: ${fmt(values[i] ?? 0)}`), ops, ctx);
    return;
  }
  const stacked = d.chart === "stacked";
  const totals = d.labels.map((_, i) => (stacked ? d.series.reduce((a, s) => a + Math.max(0, s.values[i] ?? 0), 0) : Math.max(0, ...d.series.map((s) => s.values[i] ?? 0))));
  const max = Math.max(1, ...totals);
  if (d.chart === "bar") {
    // Horizontal: categories down the side.
    const labelW = Math.min(b.w * 0.3, 90);
    const rowH = b.h / d.labels.length;
    d.labels.forEach((l, i) => {
      const y = b.y + i * rowH;
      ops.push({ op: "text", x: b.x, y: y + rowH / 2 + 3, text: fitText(l, 9, labelW - 4, ctx.measure), size: 9, family: ctx.f, fill: c.text });
      const w = ((d.series[0]?.values[i] ?? 0) / max) * (b.w - labelW - 40);
      ops.push({ op: "rect", x: b.x + labelW, y: y + rowH * 0.15, w: Math.max(0, w), h: rowH * 0.7, fill: c.series[0] });
      ops.push({ op: "text", x: b.x + labelW + Math.max(0, w) + 3, y: y + rowH / 2 + 3, text: fmt(d.series[0]?.values[i] ?? 0), size: 8, family: ctx.f, fill: c.dim });
    });
    return;
  }
  const plot = axes(b, d.labels, max, ops, ctx);
  if (d.chart === "line" || d.chart === "area") {
    d.series.forEach((s, si) => {
      const pts = s.values.map((v, j) => [plot.xAt(j), plot.yAt(v)] as [number, number]);
      if (d.chart === "area") ops.push({ op: "polygon", points: [[pts[0][0], plot.base], ...pts, [pts[pts.length - 1][0], plot.base]], fill: c.series[si % c.series.length], opacity: 0.35 });
      ops.push({ op: "polyline", points: pts, stroke: c.series[si % c.series.length], strokeWidth: 2 });
    });
  } else {
    const slot = plot.slot;
    const n = stacked ? 1 : d.series.length;
    d.labels.forEach((_, i) => {
      let yTop = plot.base;
      d.series.forEach((s, si) => {
        const v = Math.max(0, s.values[i] ?? 0);
        const h = (v / max) * plot.height;
        const bw = (slot * 0.7) / n;
        const x = plot.left + i * slot + slot * 0.15 + (stacked ? 0 : si * bw);
        ops.push({ op: "rect", x, y: (stacked ? yTop : plot.base) - h, w: bw, h, fill: c.series[si % c.series.length] });
        if (stacked) yTop -= h;
      });
    });
  }
  if (d.series.length > 1) legend(b, d.series.map((s) => s.name), ops, ctx);
}

/** A value axis and a category axis, returning the mappings a series draws with. */
function axes(b: Box, labels: string[], max: number, ops: DrawOp[], ctx: Ctx) {
  const { c } = ctx;
  const left = b.x + 44;
  const base = b.y + b.h - 16;
  const height = base - b.y - 4;
  const width = b.x + b.w - left;
  const slot = width / Math.max(1, labels.length);
  ops.push({ op: "line", x1: left, y1: base, x2: b.x + b.w, y2: base, stroke: c.line });
  ops.push({ op: "line", x1: left, y1: b.y, x2: left, y2: base, stroke: c.line });
  for (const t of [0, 0.5, 1]) {
    const y = base - t * height;
    ops.push({ op: "text", x: left - 4, y: y + 3, text: fmt(max * t), size: 8, family: ctx.f, fill: c.dim, anchor: "end" });
  }
  const every = Math.max(1, Math.ceil((labels.length * 40) / Math.max(1, width)));
  labels.forEach((l, i) => {
    if (i % every) return;
    ops.push({ op: "text", x: left + i * slot + slot / 2, y: base + 11, text: fitText(l, 8, slot * every - 2, ctx.measure), size: 8, family: ctx.f, fill: c.text, anchor: "middle" });
  });
  return {
    left,
    base,
    height,
    slot,
    xAt: (i: number) => left + i * slot + slot / 2,
    yAt: (v: number) => base - (Math.max(0, v) / max) * height,
  };
}

function legend(b: Box, names: string[], ops: DrawOp[], ctx: Ctx): void {
  names.forEach((n, i) => {
    const y = b.y + 4 + i * 11;
    ops.push({ op: "rect", x: b.x + b.w - 110, y, w: 8, h: 8, fill: ctx.c.series[i % ctx.c.series.length] });
    ops.push({ op: "text", x: b.x + b.w - 98, y: y + 7, text: fitText(n, 8, 96, ctx.measure), size: 8, family: ctx.f, fill: ctx.c.text });
  });
}

const fmt = (v: number) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-GB") : String(Math.round(v * 100) / 100));

/** Greedy word wrap by measured width. */
export function wrap(text: string, size: number, width: number, measure: MeasureText): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next, size, false) > width) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

/** An op from another page, scaled by `s` and moved to (`ox`, `oy`) — how a Gantt fits a cell. */
export function scaleOp(op: DrawOp, s: number, ox: number, oy: number): DrawOp {
  const X = (x: number) => ox + x * s;
  const Y = (y: number) => oy + y * s;
  const sw = (w?: number) => (w === undefined ? undefined : w * s);
  switch (op.op) {
    case "rect":
      return { ...op, x: X(op.x), y: Y(op.y), w: op.w * s, h: op.h * s, strokeWidth: sw(op.strokeWidth), radius: sw(op.radius) };
    case "line":
      return { ...op, x1: X(op.x1), y1: Y(op.y1), x2: X(op.x2), y2: Y(op.y2), strokeWidth: sw(op.strokeWidth) };
    case "polygon":
    case "polyline":
      return { ...op, points: op.points.map(([x, y]) => [X(x), Y(y)] as [number, number]), strokeWidth: sw(op.strokeWidth) } as DrawOp;
    case "circle":
      return { ...op, cx: X(op.cx), cy: Y(op.cy), r: op.r * s, strokeWidth: sw(op.strokeWidth) };
    case "text":
      return { ...op, x: X(op.x), y: Y(op.y), size: op.size * s, maxWidth: sw(op.maxWidth) };
    case "image":
      return { ...op, x: X(op.x), y: Y(op.y), w: op.w * s, h: op.h * s };
  }
}
