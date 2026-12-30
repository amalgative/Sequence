/**
 * §8.8's Schedule of Values & Payment Applications engine.
 *
 * Scope boundary (settled 2026-07-29 & 2026-12-15):
 * - Owns the Schedule of Values (outgoing owner claims and incoming subcontract
 *   claims), periodic payment applications, certification/disallowance/notice
 *   records, retention held & stepped releases, and reconciliation against
 *   cost codes (§8.3), physical progress (§4.7), and Change Control (§8.6).
 * - Ends at a certified claim: Sequence never stores invoices, tax treatment,
 *   payment runs, or accounting ledgers.
 *
 * Pure and clock-free (A3): callers pass `asOf` / `at` dates explicitly.
 */

import {
  CURRENCIES_FALLBACK_BASE,
  computeReleasedRetentionFraction,
  normalizeSovRow,
} from "./sovHelpers";
import {
  CURRENCY_CODE_RE,
  exchangeRateAt,
  type ExchangeRate,
} from "../model/costSettings";
import { descendantsOf, type CostCode } from "../model/costCode";
import { createColumn } from "../model/factory";
import { newId, type ColumnId } from "../model/ids";
import { percentToEngine } from "../model/percentScale";
import {
  RetentionStepSchema,
  SovApplicationSchema,
  SovSheetConfigSchema,
  defaultRetentionSteps,
  type RetentionStep,
  type SovApplication,
  type SovApplicationLine,
  type SovApplicationStatus,
  type SovApplicationTotals,
  type SovDirection,
  type SovSheetConfig,
} from "../model/sov";
import { SheetSchema, type Sheet } from "../model/sheet";
import { evaluateChangeControl } from "./changeControl";
import { activeBaseline } from "../model/baseline";
import { leafRowIds } from "./earnedValue";

export interface SovColumnMap {
  item: { id: ColumnId; name: string } | undefined;
  description: { id: ColumnId; name: string } | undefined;
  costCode: { id: ColumnId; name: string } | undefined;
  scheduleRows: { id: ColumnId; name: string } | undefined;
  scheduledValue: { id: ColumnId; name: string } | undefined;
  approvedChanges: { id: ColumnId; name: string } | undefined;
  previousApplications: { id: ColumnId; name: string } | undefined;
  thisPeriod: { id: ColumnId; name: string } | undefined;
  materialsStored: { id: ColumnId; name: string } | undefined;
  retentionPercent: { id: ColumnId; name: string } | undefined;
  certified: { id: ColumnId; name: string } | undefined;
  disallowanceReason: { id: ColumnId; name: string } | undefined;
}

export interface CreateSovSheetOptions {
  name?: string;
  direction?: SovDirection;
  counterparty?: string;
  contractRef?: string;
  currency?: string;
  defaultRetentionPercent?: number;
  materialsRetentionPercent?: number | null;
}

/** Build an unscheduled Schedule of Values (SOV) sheet for contractor or subcontract pay applications. */
export function createSovSheet(opts: CreateSovSheetOptions = {}): Sheet {
  const direction: SovDirection = opts.direction ?? "outgoing";
  const defaultName =
    opts.name?.trim() ||
    (direction === "incoming"
      ? opts.counterparty?.trim()
        ? `SOV — ${opts.counterparty.trim()}`
        : "Subcontract SOV"
      : "Schedule of Values");

  const columns = [
    createColumn("Item", "text", { width: 70, description: "Contract SOV line item number" }),
    createColumn("Description", "text", { width: 240, description: "Work package or trade breakdown description" }),
    createColumn("Cost code", "text", { width: 110, description: "Workspace cost code mapped to this SOV line" }),
    createColumn("Schedule rows", "text", {
      width: 120,
      description: "Optional schedule row links (comma-separated row numbers, Sheet:row, or row IDs)",
    }),
    createColumn("Scheduled value", "currency", { width: 130, description: "Original contract scheduled value" }),
    createColumn("Approved changes", "currency", {
      width: 130,
      description: "Approved change order adjustments applied to this line",
    }),
    createColumn("Previous applications", "currency", {
      width: 140,
      description: "Cumulative work completed from prior certified applications",
    }),
    createColumn("This period", "currency", {
      width: 125,
      description: "Work completed claimed during the current application period",
    }),
    createColumn("Materials stored", "currency", {
      width: 130,
      description: "Materials presently stored on or off site (excluded from physical progress variance)",
    }),
    createColumn("Retention %", "number", {
      width: 90,
      description: "Optional per-line retention rate override (blank uses contract default)",
    }),
    createColumn("Certified", "currency", {
      width: 125,
      description: "Assessed cumulative certified amount (blank until certified)",
    }),
    createColumn("Disallowance reason", "text", {
      width: 180,
      description: "Reason recorded when a claimed amount is partially or wholly disallowed",
    }),
  ];

  const sov = SovSheetConfigSchema.parse({
    direction,
    counterparty: opts.counterparty?.trim() ?? "",
    contractRef: opts.contractRef?.trim() ?? "",
    currency: opts.currency?.trim().toUpperCase() ?? "",
    defaultRetentionPercent: opts.defaultRetentionPercent ?? 10,
    materialsRetentionPercent: opts.materialsRetentionPercent ?? null,
    retentionSteps: defaultRetentionSteps(),
    applications: [],
  });

  return SheetSchema.parse({
    id: newId("sheet"),
    name: defaultName,
    columns,
    rows: [],
    scheduleEnabled: false,
    sov,
  });
}

/** Locate canonical SOV columns by case-insensitive header name. */
export function findSovColumns(sheet: Sheet): SovColumnMap {
  const byName = (label: string) =>
    sheet.columns.find((c) => c.name.trim().toLowerCase() === label.toLowerCase());
  return {
    item: byName("Item"),
    description: byName("Description"),
    costCode: byName("Cost code"),
    scheduleRows: byName("Schedule rows"),
    scheduledValue: byName("Scheduled value"),
    approvedChanges: byName("Approved changes"),
    previousApplications: byName("Previous applications"),
    thisPeriod: byName("This period"),
    materialsStored: byName("Materials stored"),
    retentionPercent: byName("Retention %"),
    certified: byName("Certified"),
    disallowanceReason: byName("Disallowance reason"),
  };
}

/** True when a sheet is an unscheduled §8.8 Schedule of Values sheet. */
export function isSovSheet(sheet: Sheet): boolean {
  if (sheet.scheduleEnabled || !sheet.sov) return false;
  const cols = findSovColumns(sheet);
  return Boolean(cols.description && cols.scheduledValue && cols.previousApplications && cols.thisPeriod);
}

export interface EvaluatedSovLine extends SovApplicationLine {
  scheduleRowRef: string;
  progressSource: "rowLinks" | "costCode" | "none";
  matchedRowIds: string[];
  overBilled: boolean;
}

export interface CostCodeDisagreement {
  costCode: string;
  kind: "unknownCode" | "approvedChangeMismatch";
  message: string;
  sovValue: number;
  referenceValue?: number;
}

export interface SovSheetEvaluation {
  sheetId: string;
  sheetName: string;
  direction: SovDirection;
  counterparty: string;
  contractRef: string;
  currency: string;
  defaultRetentionPercent: number;
  materialsRetentionPercent: number | null;
  releasedFraction: number;
  retentionSteps: RetentionStep[];
  applications: SovApplication[];
  lines: EvaluatedSovLine[];
  totals: SovApplicationTotals;
  costCodeDisagreements: CostCodeDisagreement[];
  progressGaps: EvaluatedSovLine[];
  overBilledLines: EvaluatedSovLine[];
}

export interface SovDirectionSummary {
  sheetCount: number;
  revisedContractSum: number;
  pendingChangesExposure: number;
  totalClaimed: number;
  certifiedTotal: number;
  netRetentionHeld: number;
  retentionReleased: number;
  currentPaymentDue: number;
}

export interface SovByCostCode {
  costCode: string;
  outgoingRevised: number;
  outgoingClaimed: number;
  outgoingCertified: number;
  incomingSubcontractSum: number;
  incomingCertifiedActual: number;
}

export interface ProjectSovSummary {
  baseCurrency: string;
  sheetCount: number;
  outgoing: SovDirectionSummary;
  incoming: SovDirectionSummary;
  /** Contractor certified value minus certified subcontract claims-in (net spread in base currency). */
  netSpread: number;
  /** Certified incoming subcontract claims turn Committed into Actual (§8.4 / §8.8). */
  subcontractActualsRecognized: number;
  byCostCode: SovByCostCode[];
  sheets: SovSheetEvaluation[];
  missingRates: string[];
  disclosureNotice: string | null;
}

export interface SovProgressChange {
  rowId: string;
  itemNo: string;
  description: string;
  costCode: string;
  source: "rowLinks" | "costCode";
  physicalPercent: number;
  revisedValue: number;
  previousCompleted: number;
  beforeThisPeriod: number;
  afterThisPeriod: number;
  delta: number;
}

export interface SovProgressProposal {
  kind: "sovProgressProposal";
  sheetId: string;
  sheetName: string;
  applied: boolean;
  currency: string;
  changes: SovProgressChange[];
  unchangedCount: number;
  unlinkedCount: number;
  totalBefore: number;
  totalAfter: number;
  totalDelta: number;
  blocked?: string;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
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

function optionalFiniteNum(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const cleaned = trimmed.replace(/[^0-9.-]+/g, "");
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function textCell(raw: unknown): string {
  return typeof raw === "string" ? raw.trim() : raw == null ? "" : String(raw).trim();
}

function expandSubtreeLeaves(sheet: Sheet, rowIds: string[]): string[] {
  const leafSet = new Set(leafRowIds(sheet));
  const out = new Set<string>();
  const childrenByParent = new Map<string, string[]>();
  for (const r of sheet.rows) {
    if (!r.parentId) continue;
    const p = String(r.parentId);
    let list = childrenByParent.get(p);
    if (!list) {
      list = [];
      childrenByParent.set(p, list);
    }
    list.push(String(r.id));
  }
  const visit = (id: string) => {
    if (leafSet.has(id)) {
      out.add(id);
      return;
    }
    for (const childId of childrenByParent.get(id) ?? []) {
      visit(childId);
    }
  };
  for (const id of rowIds) visit(id);
  return [...out];
}

interface ScheduleSheetLookup {
  readonly sheet: Sheet;
  readonly rowsById: ReadonlyMap<string, Sheet["rows"][number]>;
  readonly leafIds: ReadonlySet<string>;
  readonly physColId: ColumnId | null;
  readonly fixedColId: ColumnId | null;
  readonly baseline: Sheet["baselines"][number] | undefined;
  readonly rowsByAllocCodeId: ReadonlyMap<string, readonly string[]>;
  readonly rowsByTextCostCode: ReadonlyMap<string, readonly string[]>;
}

function buildScheduleSheetLookup(sh: Sheet): ScheduleSheetLookup {
  const rowsById = new Map<string, Sheet["rows"][number]>();
  for (const r of sh.rows) rowsById.set(String(r.id), r);
  const leafIds = new Set(leafRowIds(sh));
  const physColId = sh.columns.find((c) => c.system === "percentCompletePhysical")?.id ?? null;
  const fixedColId = sh.columns.find((c) => c.system === "fixedCost")?.id ?? null;
  const costCodeCol = sh.columns.find((c) => c.name.trim().toLowerCase() === "cost code");
  const baseline = activeBaseline(sh);

  const rowsByAllocCodeId = new Map<string, string[]>();
  const rowsByTextCostCode = new Map<string, string[]>();
  for (const row of sh.rows) {
    const rid = String(row.id);
    if (!leafIds.has(rid)) continue;
    const allocs = sh.costAllocations[rid] ?? [];
    if (allocs.length > 0) {
      for (const a of allocs) {
        let list = rowsByAllocCodeId.get(a.codeId);
        if (!list) {
          list = [];
          rowsByAllocCodeId.set(a.codeId, list);
        }
        list.push(rid);
      }
    }
    if (costCodeCol) {
      const codeText = textCell(row.cells[costCodeCol.id]).toLowerCase();
      if (codeText) {
        let list = rowsByTextCostCode.get(codeText);
        if (!list) {
          list = [];
          rowsByTextCostCode.set(codeText, list);
        }
        list.push(rid);
      }
    }
  }

  return {
    sheet: sh,
    rowsById,
    leafIds,
    physColId,
    fixedColId,
    baseline,
    rowsByAllocCodeId,
    rowsByTextCostCode,
  };
}

/**
 * Resolve schedule leaf rows linked to an SOV line and aggregate their
 * `% Complete (Physical)` (§4.7 — never falls back to duration %).
 */
export function resolveLinePhysicalPercent(
  scheduleRowRef: string,
  costCodeText: string,
  scheduleSheets: readonly Sheet[],
  costCodes: readonly CostCode[],
  lookupBySheet?: ReadonlyMap<Sheet, ScheduleSheetLookup>,
): { physicalPercent: number | null; matchedRowIds: string[]; source: "rowLinks" | "costCode" | "none" } {
  const matched: { sheet: Sheet; rowId: string }[] = [];
  const trimmedRef = scheduleRowRef.trim();

  if (trimmedRef && scheduleSheets.length > 0) {
    const tokens = trimmedRef.split(/[,\n;]+/).map((t) => t.trim()).filter(Boolean);
    const bySheetId = new Map<Sheet, string[]>();
    const addMatch = (sh: Sheet, id: string) => {
      let arr = bySheetId.get(sh);
      if (!arr) {
        arr = [];
        bySheetId.set(sh, arr);
      }
      arr.push(id);
    };

    for (const tok of tokens) {
      if (tok.startsWith("row_")) {
        for (const sh of scheduleSheets) {
          const idx = lookupBySheet?.get(sh);
          if (idx ? idx.rowsById.has(tok) : sh.rows.some((r) => String(r.id) === tok)) {
            addMatch(sh, tok);
            break;
          }
        }
        continue;
      }
      const colonIdx = tok.lastIndexOf(":");
      if (colonIdx > 0) {
        const sheetName = tok.slice(0, colonIdx).trim().toLowerCase();
        const rowNum = Number(tok.slice(colonIdx + 1).trim());
        const target = scheduleSheets.find((s) => s.name.trim().toLowerCase() === sheetName);
        if (target && Number.isInteger(rowNum) && rowNum >= 1 && rowNum <= target.rows.length) {
          addMatch(target, String(target.rows[rowNum - 1]!.id));
        }
        continue;
      }
      const rowNum = Number(tok);
      if (Number.isInteger(rowNum) && rowNum >= 1) {
        const primary = scheduleSheets[0];
        if (primary && rowNum <= primary.rows.length) {
          addMatch(primary, String(primary.rows[rowNum - 1]!.id));
        }
      }
    }

    for (const [sh, ids] of bySheetId) {
      for (const leafId of expandSubtreeLeaves(sh, ids)) {
        matched.push({ sheet: sh, rowId: leafId });
      }
    }
    if (matched.length > 0) {
      return aggregateMatchedPhysical(matched, "rowLinks", lookupBySheet);
    }
  }

  const trimmedCode = costCodeText.trim();
  if (trimmedCode && scheduleSheets.length > 0) {
    const lowerCode = trimmedCode.toLowerCase();
    const matchedCodeObj = costCodes.find(
      (c) => c.code.trim().toLowerCase() === lowerCode || String(c.id) === trimmedCode,
    );
    const acceptedCodeIds = new Set<string>();
    const acceptedCodeStrings = new Set<string>([lowerCode]);
    if (matchedCodeObj) {
      acceptedCodeIds.add(String(matchedCodeObj.id));
      acceptedCodeStrings.add(matchedCodeObj.code.trim().toLowerCase());
      for (const desc of descendantsOf([...costCodes], String(matchedCodeObj.id))) {
        acceptedCodeIds.add(String(desc.id));
        acceptedCodeStrings.add(desc.code.trim().toLowerCase());
      }
    }

    for (const sh of scheduleSheets) {
      const idx = lookupBySheet?.get(sh);
      if (idx) {
        for (const cid of acceptedCodeIds) {
          const hitRows = idx.rowsByAllocCodeId.get(cid);
          if (hitRows) {
            for (const rid of hitRows) matched.push({ sheet: sh, rowId: rid });
          }
        }
        for (const cs of acceptedCodeStrings) {
          const hitRows = idx.rowsByTextCostCode.get(cs);
          if (hitRows) {
            for (const rid of hitRows) matched.push({ sheet: sh, rowId: rid });
          }
        }
        continue;
      }
      const leafIds = new Set(leafRowIds(sh));
      const costCodeCol = sh.columns.find((c) => c.name.trim().toLowerCase() === "cost code");
      for (const row of sh.rows) {
        const rid = String(row.id);
        if (!leafIds.has(rid)) continue;
        const allocs = sh.costAllocations[rid] ?? [];
        const hasAllocMatch = allocs.some((a) => acceptedCodeIds.has(a.codeId));
        const hasTextMatch =
          !hasAllocMatch &&
          costCodeCol !== undefined &&
          acceptedCodeStrings.has(textCell(row.cells[costCodeCol.id]).toLowerCase());
        if (hasAllocMatch || hasTextMatch) {
          matched.push({ sheet: sh, rowId: rid });
        }
      }
    }

    if (matched.length > 0) {
      return aggregateMatchedPhysical(matched, "costCode", lookupBySheet);
    }
  }

  return { physicalPercent: null, matchedRowIds: [], source: "none" };
}

function aggregateMatchedPhysical(
  matched: { sheet: Sheet; rowId: string }[],
  source: "rowLinks" | "costCode",
  lookupBySheet?: ReadonlyMap<Sheet, ScheduleSheetLookup>,
): { physicalPercent: number | null; matchedRowIds: string[]; source: "rowLinks" | "costCode" | "none" } {
  const seen = new Set<string>();
  const unique = matched.filter((m) => {
    const key = `${m.sheet.id}:${m.rowId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  let weightedSum = 0;
  let totalWeight = 0;
  let unweightedSum = 0;
  let unweightedCount = 0;

  for (const { sheet, rowId } of unique) {
    const idx = lookupBySheet?.get(sheet);
    const physColId = idx ? idx.physColId : (sheet.columns.find((c) => c.system === "percentCompletePhysical")?.id ?? null);
    const row = idx ? idx.rowsById.get(rowId) : sheet.rows.find((r) => String(r.id) === rowId);
    if (!physColId || !row) continue;
    const raw = row.cells[physColId];
    if (raw === null || raw === undefined || raw === "") continue;
    const num = typeof raw === "number" ? raw : Number(raw);
    const pct = percentToEngine(num);
    if (pct === undefined) continue;
    const clamped = Math.max(0, Math.min(100, pct));

    const fixedColId = idx ? idx.fixedColId : (sheet.columns.find((c) => c.system === "fixedCost")?.id ?? null);
    const baseline = idx ? idx.baseline : activeBaseline(sheet);
    const baselineWeight = baseline?.rows[rowId]?.cost;
    const fixedWeight = fixedColId ? optionalFiniteNum(row.cells[fixedColId]) : null;
    const weight =
      baselineWeight !== null && baselineWeight !== undefined && baselineWeight > 0
        ? baselineWeight
        : fixedWeight !== null && fixedWeight > 0
          ? fixedWeight
          : 0;

    if (weight > 0) {
      weightedSum += clamped * weight;
      totalWeight += weight;
    }
    unweightedSum += clamped;
    unweightedCount++;
  }

  if (unweightedCount === 0) {
    return { physicalPercent: null, matchedRowIds: unique.map((u) => u.rowId), source };
  }
  const pct = totalWeight > 0 ? weightedSum / totalWeight : unweightedSum / unweightedCount;
  return {
    physicalPercent: round2(pct),
    matchedRowIds: unique.map((u) => u.rowId),
    source,
  };
}

/** Evaluate a single SOV sheet, including line math, progress variance, Change Control exposure, and diagnostics. */
export function evaluateSovSheet(
  sovSheet: Sheet,
  allSheets: readonly Sheet[],
  costCodes: readonly CostCode[],
  baseCurrency: string,
  exchangeRates: readonly ExchangeRate[],
  asOf: string,
): SovSheetEvaluation {
  const cfg = SovSheetConfigSchema.parse(sovSheet.sov ?? {});
  const cols = findSovColumns(sovSheet);
  const currency =
    CURRENCY_CODE_RE.test(cfg.currency.trim().toUpperCase())
      ? cfg.currency.trim().toUpperCase()
      : CURRENCY_CODE_RE.test(baseCurrency.trim().toUpperCase())
        ? baseCurrency.trim().toUpperCase()
        : CURRENCIES_FALLBACK_BASE;

  const scheduleSheets = allSheets.filter((s) => s.scheduleEnabled);
  const lookupBySheet = new Map<Sheet, ScheduleSheetLookup>();
  for (const sh of scheduleSheets) lookupBySheet.set(sh, buildScheduleSheetLookup(sh));
  const releasedFraction = computeReleasedRetentionFraction(cfg.retentionSteps);

  const lines: EvaluatedSovLine[] = [];
  const sovApprovedByCode = new Map<string, number>();
  const sovCodesUsed = new Set<string>();

  for (const row of sovSheet.rows) {
    const itemNo = cols.item ? textCell(row.cells[cols.item.id]) : "";
    const description = cols.description ? textCell(row.cells[cols.description.id]) : "";
    const costCode = cols.costCode ? textCell(row.cells[cols.costCode.id]) : "";
    const scheduleRowRef = cols.scheduleRows ? textCell(row.cells[cols.scheduleRows.id]) : "";
    const originalValue = cols.scheduledValue ? finiteNum(row.cells[cols.scheduledValue.id]) : 0;
    const approvedChanges = cols.approvedChanges ? finiteNum(row.cells[cols.approvedChanges.id]) : 0;
    const previousCompleted = cols.previousApplications ? finiteNum(row.cells[cols.previousApplications.id]) : 0;
    const thisPeriodWork = cols.thisPeriod ? finiteNum(row.cells[cols.thisPeriod.id]) : 0;
    const materialsStored = cols.materialsStored ? finiteNum(row.cells[cols.materialsStored.id]) : 0;
    const lineRetentionOverride = cols.retentionPercent ? optionalFiniteNum(row.cells[cols.retentionPercent.id]) : null;
    const certifiedAmount = cols.certified ? optionalFiniteNum(row.cells[cols.certified.id]) : null;
    const disallowanceReason = cols.disallowanceReason ? textCell(row.cells[cols.disallowanceReason.id]) : "";

    const prog = resolveLinePhysicalPercent(scheduleRowRef, costCode, scheduleSheets, costCodes, lookupBySheet);

    const evaluated = normalizeSovRow({
      rowId: String(row.id),
      itemNo,
      description,
      costCode,
      scheduleRowRef,
      originalValue,
      approvedChanges,
      previousCompleted,
      thisPeriodWork,
      materialsStored,
      defaultRetentionPercent: cfg.defaultRetentionPercent,
      materialsRetentionPercent: cfg.materialsRetentionPercent,
      lineRetentionOverride,
      releasedFraction,
      certifiedAmount,
      disallowanceReason,
      physicalPercent: prog.physicalPercent,
      progressSource: prog.source,
      matchedRowIds: prog.matchedRowIds,
    });

    lines.push(evaluated);
    if (costCode) {
      const codeKey = costCode.toUpperCase();
      sovCodesUsed.add(codeKey);
      sovApprovedByCode.set(codeKey, (sovApprovedByCode.get(codeKey) ?? 0) + evaluated.approvedChanges);
    }
  }

  // Change Control linkage (§8.6): keep pending exposure strictly separate from approved changes.
  const cc = evaluateChangeControl(allSheets, currency, exchangeRates, asOf);
  let pendingChangesExposure = 0;
  const ccApprovedByCode = new Map<string, number>();

  for (const entry of cc.byCostCode) {
    const key = entry.costCode.trim().toUpperCase();
    ccApprovedByCode.set(key, entry.approvedBudgetDelta);
    if (sovCodesUsed.size === 0 || sovCodesUsed.has(key)) {
      pendingChangesExposure += entry.pendingBudgetDelta;
    }
  }
  if (sovCodesUsed.size === 0) {
    pendingChangesExposure = cc.pendingBudgetDelta;
  }
  pendingChangesExposure = round2(pendingChangesExposure);

  const costCodeDisagreements: CostCodeDisagreement[] = [];
  if (costCodes.length > 0) {
    const knownUpper = new Set(costCodes.map((c) => c.code.trim().toUpperCase()));
    for (const codeKey of sovCodesUsed) {
      if (!knownUpper.has(codeKey)) {
        const sovValue = round2(
          lines
            .filter((l) => l.costCode.trim().toUpperCase() === codeKey)
            .reduce((sum, l) => sum + l.revisedValue, 0),
        );
        costCodeDisagreements.push({
          costCode: codeKey,
          kind: "unknownCode",
          message: `Cost code "${codeKey}" is used on SOV lines but is not defined in the workspace chart of accounts.`,
          sovValue,
        });
      }
    }
  }
  for (const [codeKey, ccDelta] of ccApprovedByCode) {
    if (!sovCodesUsed.has(codeKey)) continue;
    const sovDelta = round2(sovApprovedByCode.get(codeKey) ?? 0);
    const ref = round2(ccDelta);
    if (Math.abs(sovDelta - ref) > 0.01) {
      costCodeDisagreements.push({
        costCode: codeKey,
        kind: "approvedChangeMismatch",
        message: `Cost code "${codeKey}" has ${ref} in approved Change Control vs ${sovDelta} in SOV Approved changes.`,
        sovValue: sovDelta,
        referenceValue: ref,
      });
    }
  }

  const totals = computeSovTotals(lines, cfg.applications, pendingChangesExposure, releasedFraction);
  const progressGaps = lines
    .filter((l) => l.progressVariancePercent !== null && Math.abs(l.progressVariancePercent) >= 0.5)
    .sort((a, b) => Math.abs(b.progressVariancePercent ?? 0) - Math.abs(a.progressVariancePercent ?? 0));
  const overBilledLines = lines.filter((l) => l.overBilled);

  return {
    sheetId: String(sovSheet.id),
    sheetName: sovSheet.name,
    direction: cfg.direction,
    counterparty: cfg.counterparty,
    contractRef: cfg.contractRef,
    currency,
    defaultRetentionPercent: cfg.defaultRetentionPercent,
    materialsRetentionPercent: cfg.materialsRetentionPercent,
    releasedFraction,
    retentionSteps: cfg.retentionSteps,
    applications: cfg.applications,
    lines,
    totals,
    costCodeDisagreements,
    progressGaps,
    overBilledLines,
  };
}

function computeSovTotals(
  lines: readonly SovApplicationLine[],
  applications: readonly SovApplication[],
  pendingChangesExposure: number,
  releasedFraction: number,
): SovApplicationTotals {
  let originalContractSum = 0;
  let approvedChanges = 0;
  let revisedContractSum = 0;
  let previousCompleted = 0;
  let thisPeriodWork = 0;
  let materialsStored = 0;
  let totalCompletedAndStored = 0;
  let retentionHeld = 0;
  let retentionReleased = 0;
  let netRetentionHeld = 0;
  let certifiedTotal = 0;
  let disallowedTotal = 0;
  let anyLineCertified = false;
  let priorNetEarnedFallback = 0;

  for (const line of lines) {
    originalContractSum += line.originalValue;
    approvedChanges += line.approvedChanges;
    revisedContractSum += line.revisedValue;
    previousCompleted += line.previousCompleted;
    thisPeriodWork += line.thisPeriodWork;
    materialsStored += line.materialsStored;
    totalCompletedAndStored += line.totalCompletedAndStored;
    retentionHeld += line.retentionHeld;
    retentionReleased += line.retentionReleased;
    netRetentionHeld += line.netRetention;
    disallowedTotal += line.disallowedAmount;

    if (line.certifiedAmount !== null) {
      anyLineCertified = true;
      certifiedTotal += line.certifiedAmount;
    } else {
      certifiedTotal += line.totalCompletedAndStored;
    }

    const priorRet = line.previousCompleted * (line.retentionRate / 100) * (1 - releasedFraction);
    priorNetEarnedFallback += line.previousCompleted - priorRet;
  }

  const latestCertifiedApp = [...applications].reverse().find((a) => a.status === "certified");
  const previousCertifiedLessRetention = latestCertifiedApp
    ? round2(latestCertifiedApp.totals.certifiedTotal - latestCertifiedApp.totals.netRetentionHeld)
    : round2(priorNetEarnedFallback);

  const effectiveCertifiedTotal = anyLineCertified ? round2(certifiedTotal) : round2(totalCompletedAndStored);
  const netRetentionRounded = round2(netRetentionHeld);
  const currentPaymentDue = round2(effectiveCertifiedTotal - netRetentionRounded - previousCertifiedLessRetention);

  return {
    originalContractSum: round2(originalContractSum),
    approvedChanges: round2(approvedChanges),
    revisedContractSum: round2(revisedContractSum),
    pendingChangesExposure: round2(pendingChangesExposure),
    previousCompleted: round2(previousCompleted),
    thisPeriodWork: round2(thisPeriodWork),
    materialsStored: round2(materialsStored),
    totalCompletedAndStored: round2(totalCompletedAndStored),
    retentionHeld: round2(retentionHeld),
    retentionReleased: round2(retentionReleased),
    netRetentionHeld: netRetentionRounded,
    certifiedTotal: effectiveCertifiedTotal,
    disallowedTotal: round2(disallowedTotal),
    previousCertifiedLessRetention,
    currentPaymentDue,
  };
}

function emptyDirectionSummary(): SovDirectionSummary {
  return {
    sheetCount: 0,
    revisedContractSum: 0,
    pendingChangesExposure: 0,
    totalClaimed: 0,
    certifiedTotal: 0,
    netRetentionHeld: 0,
    retentionReleased: 0,
    currentPaymentDue: 0,
  };
}

/** Roll up outgoing Owner Claims Out and incoming Subcontract Claims In across the project (§8.8 + §8.4). */
export function evaluateProjectSov(
  allSheets: readonly Sheet[],
  costCodes: readonly CostCode[],
  baseCurrency: string,
  exchangeRates: readonly ExchangeRate[],
  asOf: string,
): ProjectSovSummary {
  const base = CURRENCY_CODE_RE.test(baseCurrency.trim().toUpperCase())
    ? baseCurrency.trim().toUpperCase()
    : CURRENCIES_FALLBACK_BASE;
  const sovSheets = allSheets.filter(isSovSheet);
  const evaluations = sovSheets.map((s) =>
    evaluateSovSheet(s, allSheets, costCodes, base, exchangeRates, asOf),
  );

  const outgoing = emptyDirectionSummary();
  const incoming = emptyDirectionSummary();
  const missingRateSet = new Set<string>();
  const codeMap = new Map<string, SovByCostCode>();
  let subcontractActualsRecognized = 0;

  const ensureCode = (code: string) => {
    const key = code || "(uncoded)";
    let entry = codeMap.get(key);
    if (!entry) {
      entry = {
        costCode: key,
        outgoingRevised: 0,
        outgoingClaimed: 0,
        outgoingCertified: 0,
        incomingSubcontractSum: 0,
        incomingCertifiedActual: 0,
      };
      codeMap.set(key, entry);
    }
    return entry;
  };

  for (const ev of evaluations) {
    const fx = exchangeRateAt(exchangeRates, ev.currency, base, asOf);
    if (fx === null) {
      missingRateSet.add(ev.currency);
      continue;
    }

    const bucket = ev.direction === "incoming" ? incoming : outgoing;
    bucket.sheetCount += 1;
    bucket.revisedContractSum = round2(bucket.revisedContractSum + ev.totals.revisedContractSum * fx);
    bucket.pendingChangesExposure = round2(bucket.pendingChangesExposure + ev.totals.pendingChangesExposure * fx);
    bucket.totalClaimed = round2(bucket.totalClaimed + ev.totals.totalCompletedAndStored * fx);
    bucket.netRetentionHeld = round2(bucket.netRetentionHeld + ev.totals.netRetentionHeld * fx);
    bucket.retentionReleased = round2(bucket.retentionReleased + ev.totals.retentionReleased * fx);
    bucket.currentPaymentDue = round2(bucket.currentPaymentDue + ev.totals.currentPaymentDue * fx);

    const latestCert = [...ev.applications].reverse().find((a) => a.status === "certified");
    const recognizedCertified = latestCert
      ? Math.max(latestCert.totals.certifiedTotal, ev.totals.certifiedTotal)
      : ev.lines.some((l) => l.certifiedAmount !== null)
        ? ev.totals.certifiedTotal
        : 0;
    bucket.certifiedTotal = round2(bucket.certifiedTotal + recognizedCertified * fx);

    if (ev.direction === "incoming") {
      subcontractActualsRecognized = round2(subcontractActualsRecognized + recognizedCertified * fx);
    }

    for (const line of ev.lines) {
      const codeEntry = ensureCode(line.costCode.trim());
      if (ev.direction === "outgoing") {
        codeEntry.outgoingRevised = round2(codeEntry.outgoingRevised + line.revisedValue * fx);
        codeEntry.outgoingClaimed = round2(codeEntry.outgoingClaimed + line.totalCompletedAndStored * fx);
        codeEntry.outgoingCertified = round2(
          codeEntry.outgoingCertified + (line.certifiedAmount ?? line.totalCompletedAndStored) * fx,
        );
      } else {
        codeEntry.incomingSubcontractSum = round2(codeEntry.incomingSubcontractSum + line.revisedValue * fx);
        const lineCertified = line.certifiedAmount ?? (latestCert ? line.totalCompletedAndStored : 0);
        codeEntry.incomingCertifiedActual = round2(codeEntry.incomingCertifiedActual + lineCertified * fx);
      }
    }
  }

  const netSpread = round2(outgoing.certifiedTotal - subcontractActualsRecognized);

  return {
    baseCurrency: base,
    sheetCount: evaluations.length,
    outgoing,
    incoming,
    netSpread,
    subcontractActualsRecognized,
    byCostCode: [...codeMap.values()].sort((a, b) => a.costCode.localeCompare(b.costCode)),
    sheets: evaluations,
    missingRates: [...missingRateSet].sort(),
    disclosureNotice:
      incoming.sheetCount > 0
        ? "Subcontract SOVs live as sibling sheets in this local file; per-subcontractor isolation in shared workspaces requires server-side dynamic views."
        : null,
  };
}

/**
 * Invariant 4: propose `This period` claim adjustments from schedule `% Complete (Physical)`.
 * Never modifies the sheet; callers inspect the diff and apply explicitly on approval.
 */
export function proposeSovFromProgress(
  sovSheet: Sheet,
  allSheets: readonly Sheet[],
  costCodes: readonly CostCode[],
  baseCurrency: string,
  exchangeRates: readonly ExchangeRate[],
  asOf: string,
): SovProgressProposal {
  if (!isSovSheet(sovSheet)) {
    return {
      kind: "sovProgressProposal",
      sheetId: String(sovSheet.id),
      sheetName: sovSheet.name,
      applied: false,
      currency: baseCurrency || CURRENCIES_FALLBACK_BASE,
      changes: [],
      unchangedCount: 0,
      unlinkedCount: 0,
      totalBefore: 0,
      totalAfter: 0,
      totalDelta: 0,
      blocked: "The target sheet is not a Schedule of Values sheet.",
    };
  }

  const ev = evaluateSovSheet(sovSheet, allSheets, costCodes, baseCurrency, exchangeRates, asOf);
  const cols = findSovColumns(sovSheet);
  if (!cols.thisPeriod) {
    return {
      kind: "sovProgressProposal",
      sheetId: ev.sheetId,
      sheetName: ev.sheetName,
      applied: false,
      currency: ev.currency,
      changes: [],
      unchangedCount: 0,
      unlinkedCount: ev.lines.length,
      totalBefore: 0,
      totalAfter: 0,
      totalDelta: 0,
      blocked: 'This SOV sheet is missing its "This period" column.',
    };
  }

  const changes: SovProgressChange[] = [];
  let unchangedCount = 0;
  let unlinkedCount = 0;
  let totalBefore = 0;
  let totalAfter = 0;

  for (const line of ev.lines) {
    totalBefore += line.thisPeriodWork;
    if (line.physicalPercent === null || line.progressSource === "none") {
      unlinkedCount++;
      totalAfter += line.thisPeriodWork;
      continue;
    }

    const targetWorkToDate = round2(line.revisedValue * (line.physicalPercent / 100));
    const proposedThisPeriod = round2(Math.max(0, targetWorkToDate - line.previousCompleted));
    const delta = round2(proposedThisPeriod - line.thisPeriodWork);

    if (Math.abs(delta) < 0.01) {
      unchangedCount++;
      totalAfter += line.thisPeriodWork;
      continue;
    }

    totalAfter += proposedThisPeriod;
    changes.push({
      rowId: line.rowId,
      itemNo: line.itemNo,
      description: line.description || "(untitled line)",
      costCode: line.costCode,
      source: line.progressSource,
      physicalPercent: line.physicalPercent,
      revisedValue: line.revisedValue,
      previousCompleted: line.previousCompleted,
      beforeThisPeriod: line.thisPeriodWork,
      afterThisPeriod: proposedThisPeriod,
      delta,
    });
  }

  changes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  return {
    kind: "sovProgressProposal",
    sheetId: ev.sheetId,
    sheetName: ev.sheetName,
    applied: false,
    currency: ev.currency,
    changes,
    unchangedCount,
    unlinkedCount,
    totalBefore: round2(totalBefore),
    totalAfter: round2(totalAfter),
    totalDelta: round2(totalAfter - totalBefore),
  };
}

/** Convert an approved `SovProgressProposal` into cell updates on the SOV sheet's `This period` column. */
export function sovProgressCellUpdates(
  sovSheet: Sheet,
  proposal: SovProgressProposal,
): { rowId: string; colId: string; value: number }[] {
  const cols = findSovColumns(sovSheet);
  if (!cols.thisPeriod) return [];
  const colId = cols.thisPeriod.id;
  return proposal.changes.map((c) => ({
    rowId: c.rowId,
    colId,
    value: c.afterThisPeriod,
  }));
}

export interface CreateApplicationInput {
  periodLabel: string;
  periodEnd: string;
  status?: Extract<SovApplicationStatus, "draft" | "submitted">;
  at: string;
}

/** Snapshot the current SOV evaluation as a numbered periodic payment application. */
export function createSovApplicationSnapshot(
  evaluation: SovSheetEvaluation,
  input: CreateApplicationInput,
): SovApplication {
  const nextNumber = evaluation.applications.reduce((max, a) => Math.max(max, a.number), 0) + 1;
  const status: SovApplicationStatus = input.status ?? "submitted";
  const lines: SovApplicationLine[] = evaluation.lines.map((l) => ({
    rowId: l.rowId,
    itemNo: l.itemNo,
    description: l.description,
    costCode: l.costCode,
    originalValue: l.originalValue,
    approvedChanges: l.approvedChanges,
    revisedValue: l.revisedValue,
    previousCompleted: l.previousCompleted,
    thisPeriodWork: l.thisPeriodWork,
    materialsStored: l.materialsStored,
    totalCompletedAndStored: l.totalCompletedAndStored,
    claimedWorkPercent: l.claimedWorkPercent,
    claimedTotalPercent: l.claimedTotalPercent,
    physicalPercent: l.physicalPercent,
    progressVariancePercent: l.progressVariancePercent,
    retentionRate: l.retentionRate,
    retentionHeld: l.retentionHeld,
    retentionReleased: l.retentionReleased,
    netRetention: l.netRetention,
    certifiedAmount: l.certifiedAmount,
    disallowedAmount: l.disallowedAmount,
    disallowanceReason: l.disallowanceReason,
    balanceToFinish: l.balanceToFinish,
  }));

  return SovApplicationSchema.parse({
    id: newId("sovApplication"),
    number: nextNumber,
    periodLabel: input.periodLabel.trim() || `Application #${nextNumber}`,
    periodEnd: input.periodEnd,
    status,
    createdAt: input.at,
    submittedAt: status === "submitted" ? input.at : null,
    certifiedAt: null,
    certifiedBy: "",
    paymentNoticeDate: null,
    payLessNoticeDate: null,
    payLessReason: "",
    lines,
    totals: evaluation.totals,
  });
}

export interface LineCertificationOverride {
  rowId: string;
  certifiedAmount: number;
  disallowanceReason?: string;
}

export interface CertifyApplicationInput {
  application: SovApplication;
  priorApplications: readonly SovApplication[];
  releasedFraction: number;
  status: Extract<SovApplicationStatus, "certified" | "disputed">;
  certifiedBy: string;
  at: string;
  paymentNoticeDate?: string | null;
  payLessNoticeDate?: string | null;
  payLessReason?: string;
  lineOverrides?: readonly LineCertificationOverride[];
}

/** Certify (or dispute) a periodic payment application, recording disallowed amounts and notice dates. */
export function certifySovApplication(input: CertifyApplicationInput): SovApplication {
  const byRow = new Map<string, LineCertificationOverride>(
    (input.lineOverrides ?? []).map((o) => [o.rowId, o]),
  );

  const updatedLines: SovApplicationLine[] = input.application.lines.map((line) => {
    const ov = byRow.get(line.rowId);
    const certifiedAmount =
      ov !== undefined
        ? round2(Math.max(0, ov.certifiedAmount))
        : line.certifiedAmount !== null
          ? line.certifiedAmount
          : input.status === "certified"
            ? line.totalCompletedAndStored
            : null;

    const disallowedAmount =
      certifiedAmount !== null ? round2(Math.max(0, line.totalCompletedAndStored - certifiedAmount)) : 0;
    const disallowanceReason =
      ov?.disallowanceReason !== undefined ? ov.disallowanceReason.trim() : line.disallowanceReason;

    return {
      ...line,
      certifiedAmount,
      disallowedAmount,
      disallowanceReason,
    };
  });

  const others = input.priorApplications.filter((a) => a.id !== input.application.id);
  const updatedTotals = computeSovTotals(
    updatedLines,
    others,
    input.application.totals.pendingChangesExposure,
    input.releasedFraction,
  );

  return SovApplicationSchema.parse({
    ...input.application,
    status: input.status,
    certifiedAt: input.at,
    certifiedBy: input.certifiedBy.trim(),
    paymentNoticeDate: input.paymentNoticeDate ?? input.application.paymentNoticeDate ?? null,
    payLessNoticeDate: input.payLessNoticeDate ?? input.application.payLessNoticeDate ?? null,
    payLessReason: input.payLessReason !== undefined ? input.payLessReason.trim() : input.application.payLessReason,
    lines: updatedLines,
    totals: updatedTotals,
  });
}

/** Record a retention step release (milestone or custom), computing released retention currency amount. */
export function applyRetentionRelease(
  config: SovSheetConfig,
  evaluation: SovSheetEvaluation,
  opts: { stepId?: string; releasePercent?: number; label?: string; at: string; note?: string },
): { config: SovSheetConfig; releasedFraction: number; releasedAmount: number; step: RetentionStep } {
  const priorReleasedFraction = computeReleasedRetentionFraction(config.retentionSteps);
  let targetStep: RetentionStep | undefined;
  let nextSteps: RetentionStep[];

  if (opts.stepId) {
    const existing = config.retentionSteps.find((s) => String(s.id) === opts.stepId);
    if (!existing) {
      throw new Error(`No retention milestone "${opts.stepId}" found on this SOV.`);
    }
    targetStep = RetentionStepSchema.parse({
      ...existing,
      releasedAt: opts.at,
      note: opts.note?.trim() || existing.note,
    });
    nextSteps = config.retentionSteps.map((s) => (String(s.id) === opts.stepId ? targetStep! : s));
  } else {
    const pct = Math.max(0, Math.min(100, opts.releasePercent ?? 100));
    targetStep = RetentionStepSchema.parse({
      id: newId("retentionStep"),
      label: opts.label?.trim() || `Retention release (${pct}%)`,
      milestone: "custom",
      releasePercent: pct,
      releasedAt: opts.at,
      note: opts.note?.trim() ?? "",
    });
    nextSteps = [...config.retentionSteps, targetStep];
  }

  const nextFraction = computeReleasedRetentionFraction(nextSteps);
  const deltaFraction = Math.max(0, nextFraction - priorReleasedFraction);
  const incrementalAmount = round2(evaluation.totals.retentionHeld * deltaFraction);
  const settledStep = RetentionStepSchema.parse({
    ...targetStep,
    releasedAmount: incrementalAmount,
  });
  nextSteps = nextSteps.map((s) => (s.id === settledStep.id ? settledStep : s));

  return {
    config: SovSheetConfigSchema.parse({
      ...config,
      retentionSteps: nextSteps,
    }),
    releasedFraction: nextFraction,
    releasedAmount: incrementalAmount,
    step: settledStep,
  };
}

/**
 * Roll cumulative certified work into `Previous applications` and clear `This period` / `Certified`
 * so the sheet is ready for the next billing period.
 */
export function buildAdvancePeriodUpdates(
  sovSheet: Sheet,
  certifiedApp: SovApplication,
): { rowId: string; colId: string; value: unknown }[] {
  const cols = findSovColumns(sovSheet);
  if (!cols.previousApplications || !cols.thisPeriod) return [];

  const byRow = new Map(certifiedApp.lines.map((l) => [l.rowId, l]));
  const updates: { rowId: string; colId: string; value: unknown }[] = [];

  for (const row of sovSheet.rows) {
    const line = byRow.get(String(row.id));
    if (!line) continue;
    const certifiedTotal = line.certifiedAmount ?? line.totalCompletedAndStored;
    // Previous applications tracks cumulative work completed (excluding stored materials unless certified work absorbs it).
    const nextPrevWork = round2(Math.max(0, certifiedTotal - line.materialsStored));
    updates.push({ rowId: String(row.id), colId: cols.previousApplications.id, value: nextPrevWork });
    updates.push({ rowId: String(row.id), colId: cols.thisPeriod.id, value: 0 });
    if (cols.certified) {
      updates.push({ rowId: String(row.id), colId: cols.certified.id, value: null });
    }
    if (cols.disallowanceReason) {
      updates.push({ rowId: String(row.id), colId: cols.disallowanceReason.id, value: "" });
    }
  }
  return updates;
}
