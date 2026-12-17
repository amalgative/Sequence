import { createColumn } from "../model/factory";
import { newId } from "../model/ids";
import { COMMON_CURRENCIES, CURRENCY_CODE_RE, exchangeRateAt, type ExchangeRate } from "../model/costSettings";
import { SheetSchema, type Sheet } from "../model/sheet";
import { projectEarnedValue } from "./earnedValue";

export const CHANGE_STATUSES = ["Draft", "Pending", "Approved", "Rejected"] as const;
export type ChangeStatus = (typeof CHANGE_STATUSES)[number];

/** Build an unscheduled Change Control ledger sheet for tracking budget, committed, and actual changes. */
export function createChangeControlSheet(name = "Change Control"): Sheet {
  const columns = [
    createColumn("Title", "text", { width: 220, description: "Description of the budget change or commitment" }),
    createColumn("Status", "dropdown", {
      width: 110,
      options: { values: [...CHANGE_STATUSES] },
      description: "Approval state: Approved feeds budget delta, Pending tracks forecasts, Rejected is excluded",
    }),
    createColumn("Budget delta", "currency", { width: 120, description: "Proposed or approved change to programme budget" }),
    createColumn("Committed", "currency", { width: 120, description: "Contracted or committed amount" }),
    createColumn("Actual", "currency", { width: 120, description: "Incurred actual cost" }),
    createColumn("Cost code", "text", { width: 110, description: "Optional workspace cost code reference" }),
    createColumn("Currency", "dropdown", {
      width: 90,
      options: { values: COMMON_CURRENCIES.slice(0, 8) },
      description: "Currency of this line item; blank uses the programme base currency",
    }),
  ];
  return SheetSchema.parse({
    id: newId("sheet"),
    name: name.trim() || "Change Control",
    columns,
    rows: [],
    scheduleEnabled: false,
  });
}

function findLedgerColumns(sheet: Sheet) {
  const byName = (label: string) =>
    sheet.columns.find((c) => c.name.trim().toLowerCase() === label.toLowerCase());
  return {
    status: byName("Status"),
    budgetDelta: byName("Budget delta"),
    committed: byName("Committed"),
    actual: byName("Actual"),
    costCode: byName("Cost code"),
    currency: byName("Currency"),
  };
}

/** True when a sheet is an unscheduled Change Control ledger carrying the expected cost columns. */
export function isChangeControlSheet(sheet: Sheet): boolean {
  if (sheet.scheduleEnabled) return false;
  const cols = findLedgerColumns(sheet);
  return Boolean(cols.status && cols.budgetDelta && cols.committed && cols.actual);
}

export interface ChangeCodeSummary {
  costCode: string;
  approvedBudgetDelta: number;
  pendingBudgetDelta: number;
  committedTotal: number;
  actualTotal: number;
}

export interface ChangeControlSummary {
  sheetCount: number;
  sheets: { id: string; name: string; rows: number }[];
  baseCurrency: string;
  approvedBudgetDelta: number;
  pendingBudgetDelta: number;
  committedTotal: number;
  actualTotal: number;
  byCostCode: ChangeCodeSummary[];
  missingRates: string[];
}

function finiteNum(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  if (typeof raw === "string" && raw.trim() !== "") {
    const cleaned = raw.replace(/[^0-9.-]+/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

/** Roll up Approved/Pending budget changes, committed amounts, and actuals across Change Control sheets. */
export function evaluateChangeControl(
  sheets: readonly Sheet[],
  baseCurrency: string,
  exchangeRates: readonly ExchangeRate[],
  asOf: string,
): ChangeControlSummary {
  const ledgerSheets = sheets.filter(isChangeControlSheet);
  const base = baseCurrency.trim().toUpperCase() || "USD";
  let approvedBudgetDelta = 0;
  let pendingBudgetDelta = 0;
  let committedTotal = 0;
  let actualTotal = 0;
  const missingSet = new Set<string>();
  const codeMap = new Map<string, ChangeCodeSummary>();

  const bumpCode = (codeKey: string) => {
    let entry = codeMap.get(codeKey);
    if (!entry) {
      entry = { costCode: codeKey, approvedBudgetDelta: 0, pendingBudgetDelta: 0, committedTotal: 0, actualTotal: 0 };
      codeMap.set(codeKey, entry);
    }
    return entry;
  };

  for (const sh of ledgerSheets) {
    const cols = findLedgerColumns(sh);
    if (!cols.status || !cols.budgetDelta || !cols.committed || !cols.actual) continue;
    for (const row of sh.rows) {
      const rawStatus = typeof row.cells[cols.status.id] === "string" ? String(row.cells[cols.status.id]).trim() : "Draft";
      const statusLower = rawStatus.toLowerCase();
      if (statusLower === "rejected") continue;

      const deltaRaw = finiteNum(row.cells[cols.budgetDelta.id]);
      const committedRaw = finiteNum(row.cells[cols.committed.id]);
      const actualRaw = finiteNum(row.cells[cols.actual.id]);
      if (deltaRaw === 0 && committedRaw === 0 && actualRaw === 0) continue;

      const curRaw =
        cols.currency && typeof row.cells[cols.currency.id] === "string"
          ? String(row.cells[cols.currency.id]).trim().toUpperCase()
          : "";
      const rowCurrency = CURRENCY_CODE_RE.test(curRaw) ? curRaw : base;
      const rate = exchangeRateAt(exchangeRates, rowCurrency, base, asOf);
      if (rate === null) {
        missingSet.add(rowCurrency);
        continue;
      }

      const delta = deltaRaw * rate;
      const committed = committedRaw * rate;
      const actual = actualRaw * rate;
      const codeRaw =
        cols.costCode && typeof row.cells[cols.costCode.id] === "string"
          ? String(row.cells[cols.costCode.id]).trim()
          : "";
      const codeEntry = codeRaw ? bumpCode(codeRaw) : null;

      if (statusLower === "approved") {
        approvedBudgetDelta += delta;
        if (codeEntry) codeEntry.approvedBudgetDelta += delta;
      } else if (statusLower === "pending") {
        pendingBudgetDelta += delta;
        if (codeEntry) codeEntry.pendingBudgetDelta += delta;
      }
      committedTotal += committed;
      actualTotal += actual;
      if (codeEntry) {
        codeEntry.committedTotal += committed;
        codeEntry.actualTotal += actual;
      }
    }
  }

  return {
    sheetCount: ledgerSheets.length,
    sheets: ledgerSheets.map((s) => ({ id: s.id, name: s.name, rows: s.rows.length })),
    baseCurrency: base,
    approvedBudgetDelta,
    pendingBudgetDelta,
    committedTotal,
    actualTotal,
    byCostCode: [...codeMap.values()].sort((a, b) => a.costCode.localeCompare(b.costCode)),
    missingRates: [...missingSet].sort(),
  };
}

export interface BudgetRevision {
  originalBac: number;
  approvedBudgetDelta: number;
  revisedBac: number;
  pendingBudgetDelta: number;
  forecastedBac: number;
  committedTotal: number;
  actualTotal: number;
  remainingAgainstRevised: number;
}

/** Combine programme baseline BAC with Change Control approved and pending deltas. */
export function evaluateBudgetRevision(originalBac: number, summary: ChangeControlSummary): BudgetRevision {
  const safeOriginal = Number.isFinite(originalBac) ? originalBac : 0;
  const revisedBac = safeOriginal + summary.approvedBudgetDelta;
  const forecastedBac = revisedBac + summary.pendingBudgetDelta;
  return {
    originalBac: safeOriginal,
    approvedBudgetDelta: summary.approvedBudgetDelta,
    revisedBac,
    pendingBudgetDelta: summary.pendingBudgetDelta,
    forecastedBac,
    committedTotal: summary.committedTotal,
    actualTotal: summary.actualTotal,
    remainingAgainstRevised: revisedBac - summary.actualTotal,
  };
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Serialize Change Control totals (with optional revised BAC) and per-cost-code lines as RFC-4180 CSV. */
export function exportChangeControlCsv(summary: ChangeControlSummary, originalBac?: number): string {
  const lines: string[] = [
    ["Metric", "Amount", "Currency"].map(csvCell).join(","),
  ];
  if (originalBac !== undefined) {
    const rev = evaluateBudgetRevision(originalBac, summary);
    lines.push(
      ["Original budget (BAC)", rev.originalBac, summary.baseCurrency].map(csvCell).join(","),
      ["Approved budget delta", rev.approvedBudgetDelta, summary.baseCurrency].map(csvCell).join(","),
      ["Revised budget (BAC)", rev.revisedBac, summary.baseCurrency].map(csvCell).join(","),
      ["Pending changes", rev.pendingBudgetDelta, summary.baseCurrency].map(csvCell).join(","),
      ["Forecasted budget", rev.forecastedBac, summary.baseCurrency].map(csvCell).join(","),
      ["Committed", rev.committedTotal, summary.baseCurrency].map(csvCell).join(","),
      ["Actual", rev.actualTotal, summary.baseCurrency].map(csvCell).join(","),
      ["Remaining against revised", rev.remainingAgainstRevised, summary.baseCurrency].map(csvCell).join(","),
    );
  } else {
    lines.push(
      ["Approved budget delta", summary.approvedBudgetDelta, summary.baseCurrency].map(csvCell).join(","),
      ["Pending changes", summary.pendingBudgetDelta, summary.baseCurrency].map(csvCell).join(","),
      ["Committed", summary.committedTotal, summary.baseCurrency].map(csvCell).join(","),
      ["Actual", summary.actualTotal, summary.baseCurrency].map(csvCell).join(","),
    );
  }
  if (summary.byCostCode.length > 0) {
    lines.push(
      "",
      ["Cost code", "Approved budget delta", "Pending changes", "Committed", "Actual", "Currency"].map(csvCell).join(","),
    );
    for (const row of summary.byCostCode) {
      lines.push(
        [
          row.costCode,
          row.approvedBudgetDelta,
          row.pendingBudgetDelta,
          row.committedTotal,
          row.actualTotal,
          summary.baseCurrency,
        ]
          .map(csvCell)
          .join(","),
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

function formatBudgetMoney(amount: number, currency: string, bcp47 = "en-US"): string {
  try {
    return new Intl.NumberFormat(bcp47, {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${currency} ${Math.round(amount).toLocaleString(bcp47)}`;
  }
}

function formatSignedBudgetDelta(amount: number, currency: string, bcp47 = "en-US"): string {
  const prefix = amount > 0 ? "+" : amount < 0 ? "-" : "";
  return `${prefix}${formatBudgetMoney(Math.abs(amount), currency, bcp47)}`;
}

/** Format a concise Revised BAC title-block provenance note when costing and Change Control rows exist. */
export function revisedBudgetTitleNote(
  sheet: Sheet,
  sheets: readonly Sheet[],
): string | undefined {
  if (!sheet.costingEnabled) return undefined;
  const baseCurrency = sheet.cost?.baseCurrency ?? "USD";
  const exchangeRates = sheet.cost?.exchangeRates ?? [];
  const asOf = sheet.schedule.dataDate ?? sheet.schedule.projectStart ?? "1970-01-01";
  const cc = evaluateChangeControl(sheets, baseCurrency, exchangeRates, asOf);
  if (cc.sheetCount === 0 || cc.sheets.every((s) => s.rows === 0)) return undefined;
  const originalBac = projectEarnedValue(sheet, sheet.cost?.eacFormula ?? "cpi").project.bac ?? 0;
  const rev = evaluateBudgetRevision(originalBac, cc);
  const parts = [`Revised BAC ${formatBudgetMoney(rev.revisedBac, cc.baseCurrency)}`];
  const annotations: string[] = [];
  if (rev.approvedBudgetDelta !== 0) {
    annotations.push(`${formatSignedBudgetDelta(rev.approvedBudgetDelta, cc.baseCurrency)} approved`);
  }
  if (rev.pendingBudgetDelta !== 0) {
    annotations.push(`${formatSignedBudgetDelta(rev.pendingBudgetDelta, cc.baseCurrency)} pending`);
  }
  if (annotations.length > 0) parts.push(`(${annotations.join(", ")})`);
  return parts.join(" ");
}
