/**
 * Pure presentation model for §8.8 progress-derived SOV claim proposals
 * (Invariant 4 — `ProposalReview` consumer).
 */

import type { SovProgressChange } from "../../engine/scheduleOfValues";
import type { ProposalItem } from "./ProposalReview";

export interface SovProgressProposalResult {
  kind: "sovProgressProposal";
  sheetId: string;
  sheetName: string;
  applied?: boolean;
  currency: string;
  changes: SovProgressChange[];
  unchangedCount: number;
  unlinkedCount: number;
  totalBefore: number;
  totalAfter: number;
  totalDelta: number;
  blocked?: string;
}

export function isSovProgressProposal(v: unknown): v is SovProgressProposalResult {
  if (typeof v !== "object" || v === null) return false;
  const r = v as SovProgressProposalResult;
  return (
    r.kind === "sovProgressProposal" &&
    typeof r.sheetId === "string" &&
    Array.isArray(r.changes)
  );
}

function fmtMoney(currency: string, n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}${currency} ${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

function fmtDelta(currency: string, n: number): string {
  const sign = n > 0 ? "+" : n < 0 ? "-" : "";
  return `${sign}${currency} ${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

export function sovProgressItems(p: SovProgressProposalResult): ProposalItem[] {
  return p.changes.map((c) => ({
    id: c.rowId,
    label: c.itemNo ? `${c.itemNo} — ${c.description}` : c.description,
    detail: [
      `Physical ${c.physicalPercent}% (${c.source === "rowLinks" ? "row links" : "cost code"})`,
      `This period: ${fmtMoney(p.currency, c.beforeThisPeriod)} → ${fmtMoney(p.currency, c.afterThisPeriod)}`,
    ],
    trailing: fmtDelta(p.currency, c.delta),
    emphasis: c.delta < 0,
  }));
}

export function sovProgressSummary(p: SovProgressProposalResult): string {
  const n = p.changes.length;
  return `${n} line${n === 1 ? "" : "s"} would update (${p.unchangedCount} unchanged, ${p.unlinkedCount} unlinked). Total this period: ${fmtMoney(p.currency, p.totalBefore)} → ${fmtMoney(p.currency, p.totalAfter)} (${fmtDelta(p.currency, p.totalDelta)}).`;
}

export function sovProgressAppliedNote(p: SovProgressProposalResult): string {
  const n = p.changes.length;
  return `Updated "This period" on ${n} SOV line${n === 1 ? "" : "s"} (${fmtDelta(p.currency, p.totalDelta)}).`;
}
