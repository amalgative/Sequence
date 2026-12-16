/**
 * Pure PDM / PERT Network Diagram layout builder (`network-diagram`).
 *
 * Reads engine dates and float from `derived` (`plan.md` A5: display computes
 * no dates of its own) and arranges task cards into cycle-safe topological
 * layers left-to-right.
 */

import { findSystemColumn, type Sheet } from "../../model";
import { readLinks } from "../../model/predecessorCell";
import { arrange } from "../../model/arrange";
import { rowLabel } from "../../model/rowLabel";
import type { ScheduleResult } from "../../engine/schedule/types";

export const NODE_WIDTH = 220;
export const NODE_HEIGHT = 96;
export const LAYER_GAP_X = 72;
export const NODE_GAP_Y = 24;
export const PAD_X = 32;
export const PAD_Y = 32;

export interface NetworkNode {
  readonly rowId: string;
  readonly code: string;
  readonly name: string;
  readonly role: "task" | "summary" | "milestone" | "hammock";
  readonly start: string;
  readonly finish: string;
  readonly durationDays: number;
  readonly totalFloat: number | null;
  readonly freeFloat: number | null;
  readonly percentComplete: number;
  readonly critical: boolean;
  readonly layer: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface NetworkEdge {
  readonly id: string;
  readonly fromRowId: string;
  readonly toRowId: string;
  readonly type: string;
  readonly lagDays: number;
  readonly driving: boolean;
  readonly critical: boolean;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface NetworkLayout {
  readonly nodes: readonly NetworkNode[];
  readonly edges: readonly NetworkEdge[];
  readonly width: number;
  readonly height: number;
  readonly criticalCount: number;
  readonly cycleCount: number;
}

export interface NetworkLayoutOptions {
  readonly criticalOnly?: boolean;
  readonly includeSummaries?: boolean;
  readonly search?: string;
}

export function buildNetworkLayout(
  sheet: Sheet,
  derived: ScheduleResult | null,
  opts: NetworkLayoutOptions = {},
): NetworkLayout {
  const arranged = arrange(sheet);
  const predCol = findSystemColumn(sheet.columns, "predecessors");
  const durCol = findSystemColumn(sheet.columns, "duration");
  const pctCol = findSystemColumn(sheet.columns, "percentCompleteDuration");
  const rowNumById = new Map(sheet.rows.map((r, i) => [String(r.id), i + 1]));
  const codeOf = (a: (typeof arranged)[number]): string => `#${rowNumById.get(String(a.row.id)) ?? ""}`;
  const q = opts.search?.trim().toLowerCase() ?? "";

  const candidates = arranged.filter((a) => {
    const t = derived?.tasks.get(a.row.id);
    const role = t?.role ?? (a.hasChildren ? "summary" : "task");
    if (!opts.includeSummaries && role === "summary") return false;
    if (opts.criticalOnly && !t?.critical) return false;
    if (q) {
      const label = rowLabel([a.row], sheet.columns, String(a.row.id)).toLowerCase();
      const code = codeOf(a).toLowerCase();
      if (!label.includes(q) && !code.includes(q)) return false;
    }
    return true;
  });

  const keepIds = new Set(candidates.map((a) => String(a.row.id)));
  const predsByRow = new Map<string, { from: string; type: string; lagDays: number }[]>();
  const succsByRow = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  for (const a of candidates) {
    const id = String(a.row.id);
    predsByRow.set(id, []);
    succsByRow.set(id, []);
    inDegree.set(id, 0);
  }

  for (const a of candidates) {
    const toId = String(a.row.id);
    const links = predCol ? readLinks(a.row.cells[predCol.id]) : [];
    const seenFrom = new Set<string>();
    for (const l of links) {
      if (l.from === toId || !keepIds.has(l.from) || seenFrom.has(l.from)) continue;
      seenFrom.add(l.from);
      predsByRow.get(toId)!.push({ from: l.from, type: l.type, lagDays: l.lagDays });
      succsByRow.get(l.from)!.push(toId);
      inDegree.set(toId, (inDegree.get(toId) ?? 0) + 1);
    }
  }

  // Kahn longest-path layering; any cycle nodes fall safely into maxLayer + 1 without looping.
  const layerOf = new Map<string, number>();
  const queue: string[] = [];
  for (const [id, deg] of inDegree) {
    if (deg === 0) {
      queue.push(id);
      layerOf.set(id, 0);
    }
  }

  let head = 0;
  let maxLayer = 0;
  while (head < queue.length) {
    const cur = queue[head++]!;
    const curLayer = layerOf.get(cur) ?? 0;
    if (curLayer > maxLayer) maxLayer = curLayer;
    for (const next of succsByRow.get(cur) ?? []) {
      const candidateLayer = curLayer + 1;
      if ((layerOf.get(next) ?? 0) < candidateLayer) {
        layerOf.set(next, candidateLayer);
      }
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }

  for (const a of candidates) {
    const id = String(a.row.id);
    if (!layerOf.has(id)) {
      maxLayer += 1;
      layerOf.set(id, maxLayer);
    }
  }

  // Group nodes per layer preserving arranged row order for clean reading top-to-bottom.
  const byLayer = new Map<number, typeof candidates>();
  for (const a of candidates) {
    const l = layerOf.get(String(a.row.id)) ?? 0;
    const list = byLayer.get(l);
    if (list) list.push(a);
    else byLayer.set(l, [a]);
  }

  const nodes: NetworkNode[] = [];
  const nodeById = new Map<string, NetworkNode>();
  let maxBottom = PAD_Y * 2;
  let maxRight = PAD_X * 2;
  let criticalCount = 0;

  const sortedLayers = [...byLayer.keys()].sort((a, b) => a - b);
  for (const layer of sortedLayers) {
    const group = byLayer.get(layer) ?? [];
    for (let idx = 0; idx < group.length; idx++) {
      const a = group[idx]!;
      const t = derived?.tasks.get(a.row.id);
      const role = t?.role ?? (a.hasChildren ? "summary" : "task");
      const rawPct = pctCol ? Number(a.row.cells[pctCol.id]) : NaN;
      const pct = Number.isFinite(rawPct)
        ? Math.round((rawPct <= 1 ? rawPct * 100 : rawPct))
        : t?.status === "complete"
          ? 100
          : 0;
      const durVal = durCol ? a.row.cells[durCol.id] : undefined;
      const durationDays = t
        ? Math.max(0, t.finishDay - t.startDay + (t.role === "milestone" ? 0 : 1))
        : typeof durVal === "number"
          ? durVal
          : 0;
      const critical = Boolean(t?.critical);
      if (critical && role !== "summary") criticalCount += 1;

      const x = PAD_X + layer * (NODE_WIDTH + LAYER_GAP_X);
      const y = PAD_Y + idx * (NODE_HEIGHT + NODE_GAP_Y);
      const node: NetworkNode = {
        rowId: String(a.row.id),
        code: codeOf(a),
        name: rowLabel([a.row], sheet.columns, String(a.row.id)),
        role,
        start: t?.start ?? "",
        finish: t?.finish ?? "",
        durationDays,
        totalFloat: t ? t.totalFloat : null,
        freeFloat: t ? t.freeFloat : null,
        percentComplete: Math.max(0, Math.min(100, pct)),
        critical,
        layer,
        x,
        y,
        w: NODE_WIDTH,
        h: NODE_HEIGHT,
      };
      nodes.push(node);
      nodeById.set(node.rowId, node);
      if (x + NODE_WIDTH + PAD_X > maxRight) maxRight = x + NODE_WIDTH + PAD_X;
      if (y + NODE_HEIGHT + PAD_Y > maxBottom) maxBottom = y + NODE_HEIGHT + PAD_Y;
    }
  }

  const edges: NetworkEdge[] = [];
  for (const toNode of nodes) {
    const dt = derived?.tasks.get(toNode.rowId);
    const drivingPredId = dt?.explanation?.drivingPredecessor?.id ?? null;
    for (const l of predsByRow.get(toNode.rowId) ?? []) {
      const fromNode = nodeById.get(l.from);
      if (!fromNode) continue;
      const driving = drivingPredId === fromNode.rowId;
      edges.push({
        id: `${fromNode.rowId}->${toNode.rowId}`,
        fromRowId: fromNode.rowId,
        toRowId: toNode.rowId,
        type: l.type,
        lagDays: l.lagDays,
        driving,
        critical: driving && fromNode.critical && toNode.critical,
        x1: fromNode.x + fromNode.w,
        y1: fromNode.y + fromNode.h / 2,
        x2: toNode.x,
        y2: toNode.y + toNode.h / 2,
      });
    }
  }

  return {
    nodes,
    edges,
    width: Math.max(480, maxRight),
    height: Math.max(320, maxBottom),
    criticalCount,
    cycleCount: derived?.cycles.length ?? 0,
  };
}

export type NetworkNavDirection = "left" | "right" | "up" | "down";

/** Pick the next network card for arrow-key navigation along logic links or same-layer siblings. */
export function nextNetworkNodeId(
  layout: NetworkLayout,
  currentRowId: string | null,
  direction: NetworkNavDirection,
): string | null {
  if (layout.nodes.length === 0) return null;
  if (!currentRowId) return layout.nodes[0]!.rowId;
  const cur = layout.nodes.find((n) => n.rowId === currentRowId);
  if (!cur) return layout.nodes[0]!.rowId;

  const nodeById = new Map(layout.nodes.map((n) => [n.rowId, n]));

  if (direction === "up" || direction === "down") {
    const col = layout.nodes.filter((n) => n.layer === cur.layer).sort((a, b) => a.y - b.y);
    const idx = col.findIndex((n) => n.rowId === cur.rowId);
    if (idx < 0) return cur.rowId;
    const nextIdx = direction === "up" ? Math.max(0, idx - 1) : Math.min(col.length - 1, idx + 1);
    return col[nextIdx]!.rowId;
  }

  if (direction === "right") {
    const linked = layout.edges
      .filter((e) => e.fromRowId === cur.rowId)
      .map((e) => nodeById.get(e.toRowId))
      .filter((n): n is NetworkNode => Boolean(n) && n!.layer > cur.layer)
      .sort((a, b) => Math.abs(a.y - cur.y) - Math.abs(b.y - cur.y) || a.y - b.y);
    if (linked.length > 0) return linked[0]!.rowId;

    const laterLayers = layout.nodes.filter((n) => n.layer > cur.layer);
    if (laterLayers.length === 0) return cur.rowId;
    const nextLayer = Math.min(...laterLayers.map((n) => n.layer));
    const candidates = laterLayers
      .filter((n) => n.layer === nextLayer)
      .sort((a, b) => Math.abs(a.y - cur.y) - Math.abs(b.y - cur.y) || a.y - b.y);
    return candidates[0]?.rowId ?? cur.rowId;
  }

  const linked = layout.edges
    .filter((e) => e.toRowId === cur.rowId)
    .map((e) => nodeById.get(e.fromRowId))
    .filter((n): n is NetworkNode => Boolean(n) && n!.layer < cur.layer)
    .sort((a, b) => Math.abs(a.y - cur.y) - Math.abs(b.y - cur.y) || a.y - b.y);
  if (linked.length > 0) return linked[0]!.rowId;

  const earlierLayers = layout.nodes.filter((n) => n.layer < cur.layer);
  if (earlierLayers.length === 0) return cur.rowId;
  const prevLayer = Math.max(...earlierLayers.map((n) => n.layer));
  const candidates = earlierLayers
    .filter((n) => n.layer === prevLayer)
    .sort((a, b) => Math.abs(a.y - cur.y) - Math.abs(b.y - cur.y) || a.y - b.y);
  return candidates[0]?.rowId ?? cur.rowId;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Render the active Network Diagram layout into a self-contained SVG document for SVG/PNG export. */
export function buildNetworkSvg(
  layout: NetworkLayout,
  opts?: { theme?: "dark" | "light"; selectedRowId?: string | null; title?: string },
): string {
  const palette =
    opts?.theme === "light"
      ? {
          bg: "#f8fafc",
          panel: "#ffffff",
          border: "#cbd5e1",
          text: "#0f172a",
          dim: "#475569",
          accent: "#157a3a",
          danger: "#dc2626",
        }
      : {
          bg: "#121518",
          panel: "#1b2026",
          border: "#343c47",
          text: "#e8edf2",
          dim: "#94a3b8",
          accent: "#22c55e",
          danger: "#ef4444",
        };
  const selectedId = opts?.selectedRowId ?? null;
  const w = Math.max(1, Math.round(layout.width));
  const h = Math.max(1, Math.round(layout.height));
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    opts?.title ? `<title>${escapeXml(opts.title)}</title>` : "",
    `<defs>`,
    `<marker id="net-arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><path d="M0,0 L8,3 L0,6 Z" fill="${palette.dim}"/></marker>`,
    `<marker id="net-arrow-crit" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><path d="M0,0 L8,3 L0,6 Z" fill="${palette.danger}"/></marker>`,
    `<marker id="net-arrow-sel" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><path d="M0,0 L8,3 L0,6 Z" fill="${palette.accent}"/></marker>`,
    `</defs>`,
    `<rect x="0" y="0" width="${w}" height="${h}" fill="${palette.bg}"/>`,
  ];

  for (const e of layout.edges) {
    const touchesSel = selectedId !== null && (e.fromRowId === selectedId || e.toRowId === selectedId);
    const stroke = touchesSel ? palette.accent : e.critical ? palette.danger : palette.border;
    const marker = touchesSel ? "url(#net-arrow-sel)" : e.critical ? "url(#net-arrow-crit)" : "url(#net-arrow)";
    const sw = touchesSel || e.driving || e.critical ? 2 : 1.25;
    const dx = Math.max(24, (e.x2 - e.x1) * 0.45);
    const d = `M ${e.x1} ${e.y1} C ${e.x1 + dx} ${e.y1}, ${e.x2 - dx} ${e.y2}, ${e.x2} ${e.y2}`;
    parts.push(`<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}" marker-end="${marker}"/>`);
    if (e.type !== "FS" || e.lagDays !== 0) {
      const lag = `${e.type}${e.lagDays ? (e.lagDays > 0 ? `+${e.lagDays}d` : `${e.lagDays}d`) : ""}`;
      parts.push(
        `<text x="${(e.x1 + e.x2) / 2}" y="${(e.y1 + e.y2) / 2 - 4}" font-family="sans-serif" font-size="10" text-anchor="middle" fill="${palette.dim}">${escapeXml(lag)}</text>`,
      );
    }
  }

  for (const n of layout.nodes) {
    const isSel = selectedId === n.rowId;
    const stroke = isSel ? palette.accent : n.critical ? palette.danger : palette.border;
    const sw = isSel ? 2 : 1;
    const rx = n.role === "milestone" ? 12 : 5;
    const title = n.name.length > 28 ? `${n.name.slice(0, 27)}…` : n.name;
    const durText = n.role === "milestone" ? "Milestone" : `${n.durationDays}d`;
    const dates = n.start && n.finish ? `${n.start} → ${n.finish}` : "Unscheduled";
    const tfColor = n.critical ? palette.danger : palette.dim;
    parts.push(
      `<g>`,
      `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${rx}" fill="${palette.panel}" stroke="${stroke}" stroke-width="${sw}"/>`,
      `<text x="${n.x + 9}" y="${n.y + 18}" font-family="sans-serif" font-size="10" fill="${palette.dim}">${escapeXml(n.code || n.role)}</text>`,
      `<text x="${n.x + n.w - 9}" y="${n.y + 18}" font-family="sans-serif" font-size="10" text-anchor="end" fill="${palette.dim}">${escapeXml(`${durText} · ${n.percentComplete}%`)}</text>`,
      `<text x="${n.x + 9}" y="${n.y + 48}" font-family="sans-serif" font-size="12" font-weight="600" fill="${palette.text}">${escapeXml(title)}</text>`,
      `<text x="${n.x + 9}" y="${n.y + n.h - 10}" font-family="sans-serif" font-size="10" fill="${palette.dim}">${escapeXml(dates)}</text>`,
      `<text x="${n.x + n.w - 9}" y="${n.y + n.h - 10}" font-family="sans-serif" font-size="10" text-anchor="end" fill="${tfColor}">TF ${n.totalFloat ?? "—"}d</text>`,
      `</g>`,
    );
  }

  parts.push(`</svg>`);
  return parts.filter(Boolean).join("");
}
