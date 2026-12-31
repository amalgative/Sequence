/**
 * 2D Redline Takeoff vs 3D Draft BIM Quantity Reconciliation Engine.
 *
 * Pure `engine/` module (imports ONLY `../model` and `./formula/evaluate`).
 */

import type { Sheet } from "../model";
import { buildDraftDeepLink, buildRedlineDeepLink } from "../model/suiteInterop";
import { formulaValue, type EvaluationResult } from "./formula/evaluate";

export const RECONCILE_STRATEGIES = ["redline2d", "draft3d", "max", "average"] as const;
export type ReconcileStrategy = (typeof RECONCILE_STRATEGIES)[number];

export interface DetectedReconciliationColumns {
  readonly qty2dColumnId: string | null;
  readonly qty3dColumnId: string | null;
  readonly spaceColumnId: string | null;
  readonly csiColumnId: string | null;
  readonly descColumnId: string | null;
  readonly markupColumnId: string | null;
  readonly elementColumnId: string | null;
}

export interface BimReconciliationRow {
  readonly rowId: string;
  readonly space: string;
  readonly csiCode: string;
  readonly description: string;
  readonly qty2d: number;
  readonly qty3d: number;
  readonly delta: number;
  readonly deltaPct: number;
  readonly flagged: boolean;
  readonly strategy: ReconcileStrategy;
  readonly reconciledQty: number;
  readonly redlineUrl: string | null;
  readonly draftUrl: string | null;
}

export interface BimReconciliationGroup {
  readonly key: string;
  readonly rowCount: number;
  readonly qty2d: number;
  readonly qty3d: number;
  readonly delta: number;
  readonly deltaPct: number;
  readonly reconciledQty: number;
  readonly flaggedCount: number;
}

export interface BimReconciliationAnalysis {
  readonly qty2dColumnId: string;
  readonly qty2dColumnName: string;
  readonly qty3dColumnId: string;
  readonly qty3dColumnName: string;
  readonly tolerancePct: number;
  readonly defaultStrategy: ReconcileStrategy;
  readonly rows: readonly BimReconciliationRow[];
  readonly bySpace: readonly BimReconciliationGroup[];
  readonly byCsi: readonly BimReconciliationGroup[];
  readonly total2d: number;
  readonly total3d: number;
  readonly totalDelta: number;
  readonly totalReconciled: number;
  readonly flaggedCount: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]/g, "");

export function detectReconciliationColumns(sheet: Sheet): DetectedReconciliationColumns {
  const findBy = (names: readonly string[], rx?: RegExp): string | null => {
    const set = new Set(names);
    const exact = sheet.columns.find((c) => set.has(norm(c.name)));
    if (exact) return String(exact.id);
    if (rx) {
      const m = sheet.columns.find((c) => rx.test(c.name));
      if (m) return String(m.id);
    }
    return null;
  };

  return {
    qty2dColumnId: findBy(["measuredqty", "takeoffqty", "2dqty", "redlineqty"], /\b(measured|takeoff|2d)\s*qty\b/i),
    qty3dColumnId: findBy(["bimqty", "modelqty", "3dqty", "draftqty"], /\b(bim|model|3d)\s*qty\b/i),
    spaceColumnId: findBy(["spaceid", "space", "room", "level"]),
    csiColumnId: findBy(["csicode", "csi", "code", "category"]),
    descColumnId: findBy(["takeoffitem", "description", "descriptionofwork", "name"]) ?? (sheet.columns[0] ? String(sheet.columns[0].id) : null),
    markupColumnId: findBy(["markupid"]),
    elementColumnId: findBy(["elementid"]),
  };
}

function readNum(
  sheet: Sheet,
  formulas: EvaluationResult | null,
  rowId: string,
  colId: string,
  rawCell: unknown,
): number {
  const col = sheet.columns.find((c) => String(c.id) === colId);
  const isF = (typeof rawCell === "string" && rawCell.trimStart().startsWith("=")) || Boolean(col?.formula);
  const val = isF && formulas ? formulaValue(formulas, rowId, colId) : rawCell;
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const cleaned = Number(val.replace(/[$,%\s,]/g, ""));
    if (Number.isFinite(cleaned)) return cleaned;
  }
  return 0;
}

function applyStrategy(qty2d: number, qty3d: number, strategy: ReconcileStrategy): number {
  switch (strategy) {
    case "redline2d":
      return r2(qty2d);
    case "draft3d":
      return r2(qty3d);
    case "average":
      return r2((qty2d + qty3d) / 2);
    case "max":
    default:
      return r2(Math.max(qty2d, qty3d));
  }
}

export function evaluateBimReconciliation(
  sheet: Sheet,
  formulas: EvaluationResult | null,
  opts: {
    qty2dColumnId?: string;
    qty3dColumnId?: string;
    tolerancePct?: number;
    defaultStrategy?: ReconcileStrategy;
    lineChoices?: Readonly<Record<string, ReconcileStrategy>>;
  } = {},
): BimReconciliationAnalysis | { error: string } {
  const detected = detectReconciliationColumns(sheet);
  const resolveCol = (ref?: string | null) => {
    if (!ref) return null;
    return (
      sheet.columns.find((c) => String(c.id) === ref) ??
      sheet.columns.find((c) => c.name.trim().toLowerCase() === ref.trim().toLowerCase()) ??
      null
    );
  };

  const qty2dCol = resolveCol(opts.qty2dColumnId ?? detected.qty2dColumnId);
  const qty3dCol = resolveCol(opts.qty3dColumnId ?? detected.qty3dColumnId);
  if (!qty2dCol || !qty3dCol) {
    return {
      error: "Select both a 2D Takeoff Qty column (e.g. measuredQty) and a 3D BIM Qty column (e.g. bimQty).",
    };
  }
  if (qty2dCol.id === qty3dCol.id) {
    return { error: "2D Takeoff Qty and 3D BIM Qty must be different columns." };
  }

  const tolerancePct =
    typeof opts.tolerancePct === "number" && Number.isFinite(opts.tolerancePct) && opts.tolerancePct >= 0
      ? opts.tolerancePct
      : 5;
  const defaultStrategy: ReconcileStrategy = opts.defaultStrategy ?? "max";
  const firstCol = sheet.columns[0];

  const rows: BimReconciliationRow[] = [];
  const spaceMap = new Map<string, BimReconciliationRow[]>();
  const csiMap = new Map<string, BimReconciliationRow[]>();

  let total2d = 0;
  let total3d = 0;
  let totalReconciled = 0;
  let flaggedCount = 0;

  for (const row of sheet.rows) {
    const firstStr = firstCol ? String(row.cells[firstCol.id] ?? "").trim().toUpperCase() : "";
    if (firstStr === "TOTAL") continue;

    const rowIdStr = String(row.id);
    const qty2d = r2(readNum(sheet, formulas, rowIdStr, String(qty2dCol.id), row.cells[qty2dCol.id]));
    const qty3d = r2(readNum(sheet, formulas, rowIdStr, String(qty3dCol.id), row.cells[qty3dCol.id]));
    const delta = r2(qty2d - qty3d);
    const denom = qty3d !== 0 ? Math.abs(qty3d) : Math.abs(qty2d);
    const deltaPct = denom > 0 ? r2((delta / denom) * 100) : 0;
    const flagged = Math.abs(deltaPct) > tolerancePct;
    const strategy = opts.lineChoices?.[rowIdStr] ?? defaultStrategy;
    const reconciledQty = applyStrategy(qty2d, qty3d, strategy);

    const space = detected.spaceColumnId
      ? String(row.cells[detected.spaceColumnId as never] ?? "").trim() || "Unassigned"
      : "Unassigned";
    const csiCode = detected.csiColumnId
      ? String(row.cells[detected.csiColumnId as never] ?? "").trim() || "—"
      : "—";
    const description = detected.descColumnId
      ? String(row.cells[detected.descColumnId as never] ?? "").trim() || rowIdStr
      : rowIdStr;

    const docLinks = sheet.documentLinks?.[row.id] ?? [];
    const mkId = detected.markupColumnId ? String(row.cells[detected.markupColumnId as never] ?? "").trim() : "";
    const elId = detected.elementColumnId ? String(row.cells[detected.elementColumnId as never] ?? "").trim() : "";
    const spId = detected.spaceColumnId ? String(row.cells[detected.spaceColumnId as never] ?? "").trim() : "";

    const redlineUrl =
      docLinks.find((l) => l.url.startsWith("amalgative-redline://"))?.url ??
      buildRedlineDeepLink({ markupId: mkId || undefined });
    const draftUrl =
      docLinks.find((l) => l.url.startsWith("amalgative-draft://"))?.url ??
      buildDraftDeepLink({ elementId: elId || undefined, spaceId: spId || undefined });

    const recRow: BimReconciliationRow = {
      rowId: rowIdStr,
      space,
      csiCode,
      description,
      qty2d,
      qty3d,
      delta,
      deltaPct,
      flagged,
      strategy,
      reconciledQty,
      redlineUrl,
      draftUrl,
    };
    rows.push(recRow);

    const spList = spaceMap.get(space) ?? [];
    spList.push(recRow);
    spaceMap.set(space, spList);

    const csiList = csiMap.get(csiCode) ?? [];
    csiList.push(recRow);
    csiMap.set(csiCode, csiList);

    total2d = r2(total2d + qty2d);
    total3d = r2(total3d + qty3d);
    totalReconciled = r2(totalReconciled + reconciledQty);
    if (flagged) flaggedCount++;
  }

  const summarizeGroups = (m: Map<string, BimReconciliationRow[]>): BimReconciliationGroup[] =>
    [...m.entries()].map(([key, list]) => {
      const q2 = r2(list.reduce((s, r) => s + r.qty2d, 0));
      const q3 = r2(list.reduce((s, r) => s + r.qty3d, 0));
      const d = r2(q2 - q3);
      const base = q3 !== 0 ? Math.abs(q3) : Math.abs(q2);
      return {
        key,
        rowCount: list.length,
        qty2d: q2,
        qty3d: q3,
        delta: d,
        deltaPct: base > 0 ? r2((d / base) * 100) : 0,
        reconciledQty: r2(list.reduce((s, r) => s + r.reconciledQty, 0)),
        flaggedCount: list.filter((r) => r.flagged).length,
      };
    });

  return {
    qty2dColumnId: String(qty2dCol.id),
    qty2dColumnName: qty2dCol.name,
    qty3dColumnId: String(qty3dCol.id),
    qty3dColumnName: qty3dCol.name,
    tolerancePct,
    defaultStrategy,
    rows,
    bySpace: summarizeGroups(spaceMap),
    byCsi: summarizeGroups(csiMap),
    total2d,
    total3d,
    totalDelta: r2(total2d - total3d),
    totalReconciled,
    flaggedCount,
  };
}

function csvCell(v: string | number | boolean): string {
  const s = String(v);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Serialize a 2D vs 3D BIM Quantity Reconciliation analysis to RFC-4180 CSV. */
export function bimReconciliationToCsv(analysis: BimReconciliationAnalysis): string {
  const header = [
    "Space",
    "CSI Code",
    "Description",
    analysis.qty2dColumnName,
    analysis.qty3dColumnName,
    "Delta",
    "Delta %",
    "Flagged",
    "Strategy",
    "Reconciled Qty",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const r of analysis.rows) {
    lines.push(
      [
        r.space,
        r.csiCode,
        r.description,
        r.qty2d,
        r.qty3d,
        r.delta,
        `${r.deltaPct}%`,
        r.flagged ? "Yes" : "No",
        r.strategy,
        r.reconciledQty,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  lines.push(
    [
      "TOTAL",
      "",
      "",
      analysis.total2d,
      analysis.total3d,
      analysis.totalDelta,
      "",
      `${analysis.flaggedCount} flagged`,
      analysis.defaultStrategy,
      analysis.totalReconciled,
    ]
      .map(csvCell)
      .join(","),
  );
  return lines.join("\n");
}
