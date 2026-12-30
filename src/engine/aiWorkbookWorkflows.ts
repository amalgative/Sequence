/**
 * Pure 5D Estimating & Workbook AI Assistant Workflows.
 *
 * Deterministic, grounded audit and proposal builders that run locally over
 * live 5D workbook formulas without requiring an external LLM key:
 *   1. `audit5dWorkbook` — formula errors, cycles, 2D vs 3D variances, bid outliers & scope gaps
 *   2. `propose5dVePlan` — VE Scenario deltas + Goal-Seek target-budget markup solver
 *   3. `draft5dPayAppSummary` — AIA G702/G703 Period #N certification summary
 */

import type { Sheet } from "../model";
import { evaluateSheet, summaryFormulaValue } from "./formula/evaluate";
import { isFormula } from "./formula/parse";
import { detectBidLevelingColumns, evaluateBidLeveling } from "./bidLeveling";
import { detectReconciliationColumns, evaluateBimReconciliation } from "./bimReconciliation";
import { evaluateSummaryScenarios } from "./summaryScenarios";
import { solveGoalSeek } from "./goalSeek";
import { buildPayAppWorkbookRecordHandoff } from "./interopBridge";

function fmtMoney(n: number): string {
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export interface Workbook5dAuditResult {
  readonly score: number;
  readonly formulaErrors: number;
  readonly cycleCount: number;
  readonly flaggedReconcileCount: number;
  readonly bidOutlierCount: number;
  readonly scopeGapCount: number;
  readonly markdown: string;
}

export function audit5dWorkbook(
  sheet: Sheet,
  projectSheets: readonly Sheet[],
): Workbook5dAuditResult {
  const evalRes = evaluateSheet(sheet, projectSheets);
  const formulaErrors = evalRes.errors.size + (evalRes.summaryErrors?.size ?? 0);
  const cycleCount = evalRes.cycles.length;

  let flaggedReconcileCount = 0;
  const recCols = detectReconciliationColumns(sheet);
  if (recCols.qty2dColumnId && recCols.qty3dColumnId) {
    const rec = evaluateBimReconciliation(sheet, evalRes, {
      qty2dColumnId: recCols.qty2dColumnId,
      qty3dColumnId: recCols.qty3dColumnId,
      tolerancePct: 5,
      defaultStrategy: "max",
    });
    if (!("error" in rec)) flaggedReconcileCount = rec.flaggedCount;
  }

  let bidOutlierCount = 0;
  let scopeGapCount = 0;
  const bidCols = detectBidLevelingColumns(sheet);
  if (bidCols.baselineColumnId && bidCols.bidderColumnIds.length > 0) {
    const bid = evaluateBidLeveling(sheet, evalRes, {
      baselineColumnId: bidCols.baselineColumnId,
      autoPlugScopeGaps: true,
      outlierThresholdPct: 15,
    });
    if (!("error" in bid)) {
      for (const b of bid.bidders) {
        bidOutlierCount += b.outlierHighCount + b.outlierLowCount;
        scopeGapCount += b.scopeGapCount;
      }
    }
  }

  const penalty =
    formulaErrors * 20 +
    cycleCount * 25 +
    Math.min(20, flaggedReconcileCount * 4) +
    Math.min(15, bidOutlierCount * 3) +
    Math.min(15, scopeGapCount * 5);
  const score = Math.max(0, Math.min(100, 100 - penalty));

  const lines = [
    `### 5D Workbook Audit — ${sheet.name}`,
    `- **Health Score:** **${score}/100**`,
    `- **Formula Errors:** ${formulaErrors} · **Circular References:** ${cycleCount}`,
    `- **2D vs 3D Quantity Variances (>5%):** ${flaggedReconcileCount}`,
    `- **Bid-Leveling Outliers (>15%):** ${bidOutlierCount} · **Scope Gaps:** ${scopeGapCount}`,
  ];
  if (formulaErrors === 0 && cycleCount === 0 && flaggedReconcileCount === 0 && bidOutlierCount === 0 && scopeGapCount === 0) {
    lines.push("- All formulas, quantities, and bids are clean and reconciled.");
  }

  return {
    score,
    formulaErrors,
    cycleCount,
    flaggedReconcileCount,
    bidOutlierCount,
    scopeGapCount,
    markdown: lines.join("\n"),
  };
}

export interface VeSavingsPlanResult {
  readonly currentTotal: number | null;
  readonly targetBudget: number | null;
  readonly solvedVariable: string | null;
  readonly solvedValue: number | null;
  readonly scenarioCount: number;
  readonly markdown: string;
}

export function propose5dVePlan(
  sheet: Sheet,
  projectSheets: readonly Sheet[],
  targetBudget?: number,
): VeSavingsPlanResult {
  const evalRes = evaluateSheet(sheet, projectSheets);
  const fields = sheet.summaryFields ?? [];
  const totalField =
    fields.find((f) => isFormula(f.value) && /grand total|total bid|contract sum|total/i.test(f.name)) ??
    fields.find((f) => isFormula(f.value)) ??
    null;
  const rawTotal = totalField ? summaryFormulaValue(evalRes, totalField.id) : null;
  const currentTotal = typeof rawTotal === "number" && Number.isFinite(rawTotal) ? rawTotal : null;
  const goal =
    typeof targetBudget === "number" && Number.isFinite(targetBudget) && targetBudget > 0
      ? targetBudget
      : currentTotal !== null
        ? Math.round(currentTotal * 0.95 * 100) / 100
        : null;

  const cmp = evaluateSummaryScenarios(sheet, projectSheets);
  const varField =
    fields.find((f) => !isFormula(f.value) && (f.type === "percent" || f.type === "number") && /oh&p|markup|contingency/i.test(f.name)) ??
    fields.find((f) => !isFormula(f.value) && (f.type === "percent" || f.type === "number")) ??
    null;

  let solvedVariable: string | null = null;
  let solvedValue: number | null = null;
  if (totalField && varField && goal !== null) {
    const gs = solveGoalSeek(sheet, projectSheets, {
      target: { kind: "summary", name: totalField.name },
      variable: { kind: "summary", name: varField.name },
      goal,
    });
    if (gs.ok) {
      solvedVariable = varField.name;
      solvedValue = gs.solvedValue;
    }
  }

  const lines = [`### 5D Value-Engineering Plan — ${sheet.name}`];
  if (currentTotal !== null && totalField) {
    lines.push(`- **Current [${totalField.name}]#:** ${fmtMoney(currentTotal)}`);
    if (goal !== null) lines.push(`- **Target Budget:** ${fmtMoney(goal)}`);
  } else {
    lines.push("- No formula-driven summary total found on this sheet yet. Add a Sheet Summary total (e.g. `[Grand Total Bid]# = SUM(ALL([Included Bid]))`).");
  }
  if (solvedVariable !== null && solvedValue !== null) {
    const fmtVar = varField?.type === "percent" ? `${Math.round(solvedValue * 1000) / 10}%` : String(solvedValue);
    lines.push(`- **Goal Seek Solution:** Adjust **[${solvedVariable}]#** to **${fmtVar}** to hit target.`);
  }
  const primaryOut = cmp.outputRows[cmp.outputRows.length - 1];
  if (primaryOut && cmp.columns.length > 1) {
    lines.push("- **Saved VE Scenarios:**");
    cmp.columns.slice(1).forEach((col, i) => {
      const idx = i + 1;
      const val = primaryOut.values[idx];
      const delta = primaryOut.deltas[idx];
      const valStr = typeof val === "number" ? fmtMoney(val) : String(val ?? "—");
      const deltaStr = delta !== null && delta !== 0 ? ` (${delta > 0 ? "+" : ""}${fmtMoney(delta)})` : "";
      lines.push(`  - **${col.name}:** ${valStr}${deltaStr}`);
    });
  }

  return {
    currentTotal,
    targetBudget: goal,
    solvedVariable,
    solvedValue,
    scenarioCount: Math.max(0, cmp.columns.length - 1),
    markdown: lines.join("\n"),
  };
}

export interface PayAppSummaryDraftResult {
  readonly ok: boolean;
  readonly applicationNumber?: number;
  readonly currentPaymentDue?: number | null;
  readonly markdown: string;
}

export function draft5dPayAppSummary(
  sheets: readonly Sheet[],
  activeSheet: Sheet,
): PayAppSummaryDraftResult {
  const handoff = buildPayAppWorkbookRecordHandoff(sheets, activeSheet);
  if ("error" in handoff) {
    return {
      ok: false,
      markdown: `### Pay-App Certification Summary\n- ${handoff.error}`,
    };
  }
  const t = handoff.totals;
  const lines = [
    `### AIA G702/G703 Certification Summary — ${handoff.projectName}`,
    `- **Application #${handoff.applicationNumber}** · Period: **${handoff.period}** · Status: **${handoff.status}**`,
    `- **Contract Sum to Date:** ${fmtMoney(t.scheduledTotal)}`,
    `- **Total Completed & Stored:** ${fmtMoney(t.completedAndStored)}`,
    `- **Retainage Held:** ${t.retainageHeld !== null ? fmtMoney(t.retainageHeld) : "—"}`,
    `- **Total Earned Less Retainage:** ${t.totalEarnedLessRetainage !== null ? fmtMoney(t.totalEarnedLessRetainage) : "—"}`,
    `- **Current Payment Due:** **${t.currentPaymentDue !== null ? fmtMoney(t.currentPaymentDue) : "—"}**`,
    `- **Line Items Ready for Amalgative Record SOV Handoff:** ${handoff.lines.length}`,
  ];
  return {
    ok: true,
    applicationNumber: handoff.applicationNumber,
    currentPaymentDue: t.currentPaymentDue,
    markdown: lines.join("\n"),
  };
}
