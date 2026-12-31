/**
 * Pure parsers for Amalgative Redline v6 / Amalgative Record bridge payloads:
 *   1. Multi-estimator CSI Bid-Day Division Board (`BidDayBoardSummary`)
 *   2. `.amqty` Draft BIM <-> Redline 2D Quantity Drift Report (`ParsedDriftReport`)
 *
 * Pure `model/` module (zero imports outside `model/`).
 */

export type BidDayDivisionStatus = "unclaimed" | "claimed" | "in-progress" | "ready";

export interface BidDayDivisionEntry {
  readonly csiDivision: string;
  readonly csiLabel: string;
  readonly ownerName: string | null;
  readonly status: BidDayDivisionStatus;
  readonly authorsActive: readonly string[];
  readonly markupCount: number;
  readonly directCost: number;
  readonly percentComplete: number;
}

export interface BidDayCollisionEntry {
  readonly page: number;
  readonly csiDivision: string;
  readonly subject: string;
  readonly authors: readonly string[];
  readonly markupIds: readonly string[];
  readonly reason: string;
}

export interface ParsedRedlineBidDayBoard {
  readonly divisions: readonly BidDayDivisionEntry[];
  readonly collisions: readonly BidDayCollisionEntry[];
  readonly totalDirectCost: number;
  readonly totalMarkups: number;
}

export type QuantityDriftStatus = "synced" | "drifted" | "orphaned" | "unlinked";
export type QuantityDriftMeasure = "length" | "area" | "volume" | "count";

export interface QuantityDriftRow {
  readonly linkId: string;
  readonly name: string;
  readonly measure: QuantityDriftMeasure;
  readonly bimValue: number;
  readonly bimUnit: string;
  readonly redlineValue: number;
  readonly driftPct: number;
  readonly status: QuantityDriftStatus;
  readonly matchedMarkupIds: readonly string[];
  readonly firstPage: number;
}

export interface ParsedQuantityDriftReport {
  readonly projectName: string;
  readonly tolerancePct: number;
  readonly rows: readonly QuantityDriftRow[];
  readonly syncedCount: number;
  readonly driftedCount: number;
  readonly orphanedCount: number;
  readonly unlinkedCount: number;
}

const VALID_DIV_STATUS = new Set<BidDayDivisionStatus>(["unclaimed", "claimed", "in-progress", "ready"]);
const VALID_DRIFT_STATUS = new Set<QuantityDriftStatus>(["synced", "drifted", "orphaned", "unlinked"]);
const VALID_MEASURES = new Set<QuantityDriftMeasure>(["length", "area", "volume", "count"]);

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function parseRedlineBidDayBoard(
  raw: string,
): { ok: true; board: ParsedRedlineBidDayBoard } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Bid-Day Board payload is empty." };
  let obj: unknown;
  try {
    obj = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: "Invalid JSON for Redline CSI Bid-Day Board." };
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { ok: false, error: "Bid-Day Board payload must be a JSON object." };
  }
  const rec = obj as Record<string, unknown>;
  if (!Array.isArray(rec.divisions)) {
    return { ok: false, error: "Bid-Day Board payload is missing its divisions array." };
  }

  const divisions: BidDayDivisionEntry[] = [];
  for (const item of rec.divisions) {
    if (!item || typeof item !== "object") continue;
    const d = item as Record<string, unknown>;
    const csiDivision = String(d.csiDivision ?? "").trim();
    if (!csiDivision) continue;
    const rawStatus = typeof d.status === "string" ? d.status.trim().toLowerCase() : "unclaimed";
    const status: BidDayDivisionStatus = VALID_DIV_STATUS.has(rawStatus as BidDayDivisionStatus)
      ? (rawStatus as BidDayDivisionStatus)
      : "unclaimed";
    const ownerName =
      typeof d.ownerName === "string" && d.ownerName.trim() !== "" ? d.ownerName.trim() : null;
    divisions.push({
      csiDivision,
      csiLabel:
        typeof d.csiLabel === "string" && d.csiLabel.trim() !== ""
          ? d.csiLabel.trim()
          : `${csiDivision} — Division ${csiDivision}`,
      ownerName,
      status,
      authorsActive: Array.isArray(d.authorsActive)
        ? d.authorsActive.map((a) => String(a).trim()).filter(Boolean)
        : [],
      markupCount: Math.max(0, Math.round(Number(d.markupCount ?? 0) || 0)),
      directCost: round2(Number(d.directCost ?? 0) || 0),
      percentComplete: Math.max(0, Math.min(100, round2(Number(d.percentComplete ?? 0) || 0))),
    });
  }

  const collisions: BidDayCollisionEntry[] = [];
  if (Array.isArray(rec.collisions)) {
    for (const item of rec.collisions) {
      if (!item || typeof item !== "object") continue;
      const c = item as Record<string, unknown>;
      collisions.push({
        page: Math.max(0, Math.floor(Number(c.page ?? 0) || 0)),
        csiDivision: String(c.csiDivision ?? "").trim(),
        subject: String(c.subject ?? "Takeoff Collision").trim() || "Takeoff Collision",
        authors: Array.isArray(c.authors)
          ? c.authors.map((a) => String(a).trim()).filter(Boolean)
          : [],
        markupIds: Array.isArray(c.markupIds)
          ? c.markupIds.map((m) => String(m).trim()).filter(Boolean)
          : [],
        reason: String(c.reason ?? "").trim(),
      });
    }
  }

  if (divisions.length === 0 && collisions.length === 0) {
    return { ok: false, error: "Bid-Day Board contains no CSI divisions or collision entries." };
  }

  const computedCost = round2(divisions.reduce((acc, d) => acc + d.directCost, 0));
  const computedMarkups = divisions.reduce((acc, d) => acc + d.markupCount, 0);

  return {
    ok: true,
    board: {
      divisions,
      collisions,
      totalDirectCost:
        typeof rec.totalDirectCost === "number" && Number.isFinite(rec.totalDirectCost)
          ? round2(rec.totalDirectCost)
          : computedCost,
      totalMarkups:
        typeof rec.totalMarkups === "number" && Number.isFinite(rec.totalMarkups)
          ? Math.max(0, Math.round(rec.totalMarkups))
          : computedMarkups,
    },
  };
}

export function parseQuantityDriftReport(
  raw: string,
): { ok: true; report: ParsedQuantityDriftReport } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Quantity drift report payload is empty." };
  let obj: unknown;
  try {
    obj = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: "Invalid JSON for 2D/3D quantity drift report." };
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { ok: false, error: "Quantity drift report payload must be a JSON object." };
  }
  const rec = obj as Record<string, unknown>;
  if (!Array.isArray(rec.rows)) {
    return { ok: false, error: "Quantity drift report is missing its rows array." };
  }

  const rows: QuantityDriftRow[] = [];
  for (const item of rec.rows) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const rawStatus = typeof r.status === "string" ? r.status.trim().toLowerCase() : "unlinked";
    const status: QuantityDriftStatus = VALID_DRIFT_STATUS.has(rawStatus as QuantityDriftStatus)
      ? (rawStatus as QuantityDriftStatus)
      : "unlinked";
    const rawMeasure = typeof r.measure === "string" ? r.measure.trim().toLowerCase() : "count";
    const measure: QuantityDriftMeasure = VALID_MEASURES.has(rawMeasure as QuantityDriftMeasure)
      ? (rawMeasure as QuantityDriftMeasure)
      : "count";
    const bimValue = Number(r.bimValue ?? 0) || 0;
    const redlineValue = Number(r.redlineValue ?? 0) || 0;
    const rawDrift = Number(r.driftPct);
    const driftPct = Number.isFinite(rawDrift)
      ? round2(rawDrift)
      : bimValue !== 0
        ? round2(((redlineValue - bimValue) / Math.abs(bimValue)) * 100)
        : 0;
    rows.push({
      linkId: String(r.linkId ?? `ql-${rows.length + 1}`).trim() || `ql-${rows.length + 1}`,
      name: String(r.name ?? "Unnamed BIM item").trim() || "Unnamed BIM item",
      measure,
      bimValue: round2(bimValue),
      bimUnit: String(r.bimUnit ?? "").trim(),
      redlineValue: round2(redlineValue),
      driftPct,
      status,
      matchedMarkupIds: Array.isArray(r.matchedMarkupIds)
        ? r.matchedMarkupIds.map((m) => String(m).trim()).filter(Boolean)
        : [],
      firstPage: Math.max(1, Math.floor(Number(r.firstPage ?? 1) || 1)),
    });
  }

  if (rows.length === 0) {
    return { ok: false, error: "Quantity drift report contains no rows." };
  }

  return {
    ok: true,
    report: {
      projectName:
        typeof rec.projectName === "string" && rec.projectName.trim() !== ""
          ? rec.projectName.trim()
          : "2D vs 3D Drift Report",
      tolerancePct:
        typeof rec.tolerancePct === "number" && Number.isFinite(rec.tolerancePct)
          ? Math.max(0, rec.tolerancePct)
          : 2,
      rows,
      syncedCount: rows.filter((r) => r.status === "synced").length,
      driftedCount: rows.filter((r) => r.status === "drifted").length,
      orphanedCount: rows.filter((r) => r.status === "orphaned").length,
      unlinkedCount: rows.filter((r) => r.status === "unlinked").length,
    },
  };
}
