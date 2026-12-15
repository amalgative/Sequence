/**
 * §8.8's Schedule of Values & Payment Application exporters.
 *
 * Supports three layouts built from one underlying neutral evaluation:
 * - `us-continuation` — US Application & Certificate for Payment summary (Lines 1–9)
 *   + Continuation Sheet (G702/G703-style).
 * - `uk-valuation` — UK Interim Valuation & Payment / Pay-Less Notice summary
 *   + line-by-line valuation schedule.
 * - `neutral` — Neutral commercial schedule with progress-variance and cost-code diagnostics.
 *
 * Output formats: RFC-4180 CSV, multi-row XLSX (`writeWorkbook`), and structured JSON
 * stopping strictly at the certified-claim / finance-handoff boundary (§8.8).
 *
 * ⚠ `io/` imports only TYPES from `engine/` (`architecture.test.ts`).
 */

import type { SovSheetEvaluation } from "../../engine/scheduleOfValues";
import type {
  SovApplication,
  SovApplicationLine,
  SovApplicationTotals,
  SovExportLayout,
} from "../../model/sov";
import { csvCell } from "../../model/historyExport";
import { cellRef, numberCell, textCell, writeWorkbook } from "./xlsx";

export type SovTableCell = string | number | null;

function activeTotalsAndLines(
  evaluation: SovSheetEvaluation,
  application?: SovApplication,
): { lines: readonly SovApplicationLine[]; totals: SovApplicationTotals } {
  if (application) {
    return { lines: application.lines, totals: application.totals };
  }
  return { lines: evaluation.lines, totals: evaluation.totals };
}

function usSummaryRows(
  evaluation: SovSheetEvaluation,
  totals: SovApplicationTotals,
  application?: SovApplication,
): SovTableCell[][] {
  const pctRetained =
    totals.totalCompletedAndStored > 0
      ? Math.round(((totals.netRetentionHeld / totals.totalCompletedAndStored) * 100 + Number.EPSILON) * 100) / 100
      : evaluation.defaultRetentionPercent;
  const totalEarnedLessRetainage =
    Math.round(((totals.certifiedTotal - totals.netRetentionHeld) + Number.EPSILON) * 100) / 100;
  const balanceToFinishIncludingRetainage =
    Math.round(((totals.revisedContractSum - totalEarnedLessRetainage) + Number.EPSILON) * 100) / 100;

  return [
    ["APPLICATION AND CERTIFICATE FOR PAYMENT (G702/G703-STYLE CONTINUATION)"],
    ["Sheet", evaluation.sheetName, "Direction", evaluation.direction === "incoming" ? "Subcontract claim in" : "Owner claim out"],
    ["Counterparty", evaluation.counterparty || "(unspecified)", "Contract ref", evaluation.contractRef || "(none)"],
    [
      "Application no.",
      application ? application.number : "Live",
      "Period end",
      application ? application.periodEnd : "(current)",
    ],
    ["Status", application ? application.status : "live", "Currency", evaluation.currency],
    [],
    ["1. Original contract sum", totals.originalContractSum, evaluation.currency],
    ["2. Net change by approved change orders", totals.approvedChanges, evaluation.currency],
    ["3. Contract sum to date (1 + 2)", totals.revisedContractSum, evaluation.currency],
    ["4. Total completed & stored to date", totals.totalCompletedAndStored, evaluation.currency],
    [`5a. Gross retainage held (${pctRetained}% effective)`, totals.retentionHeld, evaluation.currency],
    ["5b. Retainage released to date", totals.retentionReleased, evaluation.currency],
    ["5c. Net retainage held (5a - 5b)", totals.netRetentionHeld, evaluation.currency],
    ["6. Total certified earned less net retainage", totalEarnedLessRetainage, evaluation.currency],
    ["7. Less previous certificates for payment", totals.previousCertifiedLessRetention, evaluation.currency],
    ["8. Current payment due", totals.currentPaymentDue, evaluation.currency],
    ["9. Balance to finish, including retainage", balanceToFinishIncludingRetainage, evaluation.currency],
    ["Disallowed total", totals.disallowedTotal, evaluation.currency],
    ["Pending change exposure (unclaimable)", totals.pendingChangesExposure, evaluation.currency],
  ];
}

function ukSummaryRows(
  evaluation: SovSheetEvaluation,
  totals: SovApplicationTotals,
  application?: SovApplication,
): SovTableCell[][] {
  const grossValuation = totals.totalCompletedAndStored;
  const netCumulativeValuation =
    Math.round(((totals.certifiedTotal - totals.netRetentionHeld) + Number.EPSILON) * 100) / 100;
  return [
    ["INTERIM VALUATION & PAYMENT / PAY-LESS NOTICE SUMMARY"],
    ["Sheet", evaluation.sheetName, "Direction", evaluation.direction === "incoming" ? "Subcontract claim in" : "Employer / Owner claim out"],
    ["Counterparty", evaluation.counterparty || "(unspecified)", "Contract ref", evaluation.contractRef || "(none)"],
    [
      "Valuation no.",
      application ? application.number : "Live",
      "Valuation period",
      application ? `${application.periodLabel} (${application.periodEnd})` : "(current)",
    ],
    ["Status", application ? application.status : "live", "Currency", evaluation.currency],
    [
      "Payment notice date",
      application?.paymentNoticeDate ?? "(none)",
      "Pay-less notice date",
      application?.payLessNoticeDate ?? "(none)",
    ],
    ["Pay-less / notice reason", application?.payLessReason || "(none)"],
    [],
    ["Original contract sum", totals.originalContractSum, evaluation.currency],
    ["Approved variations", totals.approvedChanges, evaluation.currency],
    ["Adjusted contract sum", totals.revisedContractSum, evaluation.currency],
    ["Gross valuation (work executed + materials on site)", grossValuation, evaluation.currency],
    ["Less gross retention", totals.retentionHeld, evaluation.currency],
    ["Plus retention released", totals.retentionReleased, evaluation.currency],
    ["Less net retention held", totals.netRetentionHeld, evaluation.currency],
    ["Less disallowed amount", totals.disallowedTotal, evaluation.currency],
    ["Certified cumulative net valuation", netCumulativeValuation, evaluation.currency],
    ["Less previously certified net", totals.previousCertifiedLessRetention, evaluation.currency],
    ["Net interim sum due", totals.currentPaymentDue, evaluation.currency],
    ["Pending variations exposure (not claimable)", totals.pendingChangesExposure, evaluation.currency],
  ];
}

function neutralSummaryRows(
  evaluation: SovSheetEvaluation,
  totals: SovApplicationTotals,
  application?: SovApplication,
): SovTableCell[][] {
  return [
    ["SCHEDULE OF VALUES & PAYMENT APPLICATION SUMMARY"],
    ["Sheet", evaluation.sheetName, "Direction", evaluation.direction],
    ["Counterparty", evaluation.counterparty || "(unspecified)", "Contract ref", evaluation.contractRef || "(none)"],
    [
      "Application",
      application ? `#${application.number} ${application.periodLabel} (${application.status})` : "Live evaluation",
      "Currency",
      evaluation.currency,
    ],
    [],
    ["Original contract sum", totals.originalContractSum, evaluation.currency],
    ["Approved changes", totals.approvedChanges, evaluation.currency],
    ["Revised contract sum", totals.revisedContractSum, evaluation.currency],
    ["Pending change exposure (separate)", totals.pendingChangesExposure, evaluation.currency],
    ["Work completed — previous", totals.previousCompleted, evaluation.currency],
    ["Work completed — this period", totals.thisPeriodWork, evaluation.currency],
    ["Materials stored", totals.materialsStored, evaluation.currency],
    ["Total completed & stored", totals.totalCompletedAndStored, evaluation.currency],
    ["Retention held", totals.retentionHeld, evaluation.currency],
    ["Retention released", totals.retentionReleased, evaluation.currency],
    ["Net retention held", totals.netRetentionHeld, evaluation.currency],
    ["Certified total", totals.certifiedTotal, evaluation.currency],
    ["Disallowed total", totals.disallowedTotal, evaluation.currency],
    ["Previous certified less retention", totals.previousCertifiedLessRetention, evaluation.currency],
    ["Current payment due", totals.currentPaymentDue, evaluation.currency],
  ];
}

/** Build the unified cell table used by both CSV and XLSX exports so the two formats agree byte-for-number. */
export function sovExportTable(
  evaluation: SovSheetEvaluation,
  layout: SovExportLayout,
  application?: SovApplication,
): SovTableCell[][] {
  const { lines, totals } = activeTotalsAndLines(evaluation, application);
  const out: SovTableCell[][] =
    layout === "us-continuation"
      ? usSummaryRows(evaluation, totals, application)
      : layout === "uk-valuation"
        ? ukSummaryRows(evaluation, totals, application)
        : neutralSummaryRows(evaluation, totals, application);

  out.push([]);
  const lineHeaders =
    layout === "us-continuation"
      ? [
          "Item No.",
          "Description of Work",
          "Cost Code",
          "Scheduled Value (C)",
          "Approved Changes",
          "Revised Scheduled Value",
          "From Previous Application (D)",
          "Work This Period (E)",
          "Materials Presently Stored (F)",
          "Total Completed & Stored (G)",
          "% (G/C)",
          "Physical % Complete",
          "Progress Variance %",
          "Balance to Finish (H)",
          "Retention %",
          "Net Retainage (I)",
          "Certified Amount",
          "Disallowed",
          "Disallowance Reason",
        ]
      : layout === "uk-valuation"
        ? [
            "Ref",
            "Work Package Description",
            "Cost Code",
            "Contract Value",
            "Approved Variations",
            "Adjusted Value",
            "Previously Valued",
            "Work This Period",
            "Materials on Site",
            "Gross Valuation",
            "Work Claimed %",
            "Physical % Complete",
            "Claim vs Physical %",
            "Remaining Value",
            "Retention %",
            "Net Retention",
            "Certified Valuation",
            "Pay-Less / Disallowed",
            "Disallowance / Notice Reason",
          ]
        : [
            "Item",
            "Description",
            "Cost code",
            "Original value",
            "Approved changes",
            "Revised value",
            "Previous completed",
            "This period",
            "Materials stored",
            "Total completed & stored",
            "Claimed work %",
            "Physical %",
            "Variance %",
            "Balance to finish",
            "Retention %",
            "Net retention",
            "Certified amount",
            "Disallowed amount",
            "Disallowance reason",
          ];

  out.push(lineHeaders);

  for (const line of lines) {
    out.push([
      line.itemNo,
      line.description,
      line.costCode,
      line.originalValue,
      line.approvedChanges,
      line.revisedValue,
      line.previousCompleted,
      line.thisPeriodWork,
      line.materialsStored,
      line.totalCompletedAndStored,
      line.claimedWorkPercent,
      line.physicalPercent,
      line.progressVariancePercent,
      line.balanceToFinish,
      line.retentionRate,
      line.netRetention,
      line.certifiedAmount,
      line.disallowedAmount,
      line.disallowanceReason,
    ]);
  }

  out.push([
    "",
    "TOTALS",
    "",
    totals.originalContractSum,
    totals.approvedChanges,
    totals.revisedContractSum,
    totals.previousCompleted,
    totals.thisPeriodWork,
    totals.materialsStored,
    totals.totalCompletedAndStored,
    totals.revisedContractSum > 0
      ? Math.round((((totals.previousCompleted + totals.thisPeriodWork) / totals.revisedContractSum) * 100 + Number.EPSILON) * 100) / 100
      : 0,
    null,
    null,
    Math.round(((totals.revisedContractSum - totals.totalCompletedAndStored) + Number.EPSILON) * 100) / 100,
    null,
    totals.netRetentionHeld,
    totals.certifiedTotal,
    totals.disallowedTotal,
    "",
  ]);

  if (evaluation.costCodeDisagreements.length > 0) {
    out.push([]);
    out.push(["RECONCILIATION & COST CODE NOTES"]);
    for (const d of evaluation.costCodeDisagreements) {
      out.push([d.costCode, d.kind, d.message, d.sovValue, d.referenceValue ?? null]);
    }
  }

  return out;
}

/** Serialize an evaluated SOV sheet / application as RFC-4180 CSV. */
export function exportSovCsv(
  evaluation: SovSheetEvaluation,
  layout: SovExportLayout = "neutral",
  application?: SovApplication,
): string {
  return (
    sovExportTable(evaluation, layout, application)
      .map((row) =>
        row
          .map((c) => (typeof c === "number" ? String(c) : csvCell(c ?? "")))
          .join(","),
      )
      .join("\r\n") + "\r\n"
  );
}

/** Serialize an evaluated SOV sheet / application as an XLSX workbook. */
export function exportSovXlsx(
  evaluation: SovSheetEvaluation,
  now: number,
  layout: SovExportLayout = "neutral",
  application?: SovApplication,
): Uint8Array {
  const table = sovExportTable(evaluation, layout, application);
  const width = Math.max(1, ...table.map((r) => r.length));
  const lineHeaderIdx = table.findIndex(
    (r) =>
      r[0] === "Item No." ||
      r[0] === "Ref" ||
      r[0] === "Item",
  );
  const boldRows = new Set([0, lineHeaderIdx, table.length - 1]);

  const rowsXml = table.map((row, idx) => {
    const rNum = idx + 1;
    const cells = row.map((c, col) => {
      if (c === null || c === "") return "";
      if (typeof c === "number") return numberCell(col, rNum, c);
      const isBold = boldRows.has(idx) || (col === 0 && lineHeaderIdx > 0 && idx < lineHeaderIdx);
      return textCell(col, rNum, c, isBold ? 1 : undefined);
    });
    return `<row r="${rNum}">${cells.join("")}</row>`;
  });

  const tabName =
    layout === "us-continuation"
      ? "Continuation Sheet"
      : layout === "uk-valuation"
        ? "Interim Valuation"
        : "Schedule of Values";

  return writeWorkbook(
    {
      tabName,
      fallbackName: "Schedule of Values",
      rowsXml,
      lastRef: cellRef(width - 1, table.length),
      frozenRows: lineHeaderIdx >= 0 ? lineHeaderIdx + 1 : 1,
      widths: [14, 34, 14, ...Array.from({ length: Math.max(0, width - 3) }, () => 16)],
    },
    now,
  );
}

/** Serialize the finance-system handoff boundary JSON (certified claim & retention only; no invoices or payments). */
export function exportSovJson(
  evaluation: SovSheetEvaluation,
  application?: SovApplication,
): string {
  const { lines, totals } = activeTotalsAndLines(evaluation, application);
  const byCostCode = new Map<
    string,
    { costCode: string; revisedValue: number; claimedTotal: number; certifiedTotal: number; netRetention: number }
  >();
  for (const line of lines) {
    const key = line.costCode.trim() || "(uncoded)";
    const cur = byCostCode.get(key) ?? {
      costCode: key,
      revisedValue: 0,
      claimedTotal: 0,
      certifiedTotal: 0,
      netRetention: 0,
    };
    cur.revisedValue += line.revisedValue;
    cur.claimedTotal += line.totalCompletedAndStored;
    cur.certifiedTotal += line.certifiedAmount ?? line.totalCompletedAndStored;
    cur.netRetention += line.netRetention;
    byCostCode.set(key, cur);
  }

  return JSON.stringify(
    {
      boundary: "certified-claim-only",
      note: "Sequence hands off certified claim amounts, retention held/released, and cost-code breakdowns; invoices, tax, and payment runs belong to the accounting system.",
      sheetId: evaluation.sheetId,
      sheetName: evaluation.sheetName,
      direction: evaluation.direction,
      counterparty: evaluation.counterparty,
      contractRef: evaluation.contractRef,
      currency: evaluation.currency,
      application: application
        ? {
            id: application.id,
            number: application.number,
            periodLabel: application.periodLabel,
            periodEnd: application.periodEnd,
            status: application.status,
            submittedAt: application.submittedAt,
            certifiedAt: application.certifiedAt,
            certifiedBy: application.certifiedBy,
            paymentNoticeDate: application.paymentNoticeDate,
            payLessNoticeDate: application.payLessNoticeDate,
            payLessReason: application.payLessReason,
          }
        : null,
      totals,
      retentionSteps: evaluation.retentionSteps,
      costCodeActuals: [...byCostCode.values()],
      costCodeDisagreements: evaluation.costCodeDisagreements,
      lines,
    },
    null,
    2,
  );
}
