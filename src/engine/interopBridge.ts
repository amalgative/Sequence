/**
 * Pure cross-app interoperability bridge for Record approved-hours feeding,
 * document days-of-cover checks, SOV certification handoff, and Build quantity
 * link health audits.
 */

import { findSystemColumn, type Sheet } from "../model";
import { isMilestone, parseDuration } from "../model/duration";
import type { CostCode } from "../model/costCode";
import type { ExchangeRate } from "../model/costSettings";
import { toDayIndex } from "../model/dates";
import { hoursPerDayOf } from "../model/scheduleSettings";
import {
  INTEROP_SCHEMA_VERSION,
  RecordMilestonesPayloadSchema,
  RecordSovHandoffSchema,
  type RecordApprovedHoursEntry,
  type RecordApprovedHoursPayload,
  type RecordMilestoneExportItem,
  type RecordMilestonesPayload,
  type RecordSovHandoff,
  type RecordSovHandoffStatus,
  type RecordTimeFeedMode,
} from "../model/interop";
import { isOutOfDate } from "../model/quantityBinding";
import { buildScheduleStatusDocument } from "../model/scheduleStatusExport";
import { rowLabel } from "../model/rowLabel";
import type { ScheduleResult } from "./schedule/types";
import { evaluateSovSheet } from "./scheduleOfValues";

export interface RecordTimeDiff {
  readonly rowId: string;
  readonly rowLabel: string;
  readonly approvedHours: number;
  readonly plannedHours: number;
  readonly previousUnitsFraction: number | null;
  readonly proposedUnitsFraction: number;
  readonly previousRemainingDuration: string | null;
  readonly proposedRemainingDuration: string | null;
  readonly actualCost: number | null;
}

export interface RecordTimePlan {
  readonly mode: RecordTimeFeedMode;
  readonly diffs: readonly RecordTimeDiff[];
  readonly skipped: readonly { readonly rowId: string; readonly reason: string }[];
  readonly totalApprovedHours: number;
}

/**
 * Compute proposed Units % Complete and remaining duration from approved Record
 * hours. Never modifies or proposes `% Complete (Physical)`.
 */
export function planRecordTimeFeed(
  sheet: Sheet,
  payload: RecordApprovedHoursPayload,
  mode: RecordTimeFeedMode,
): RecordTimePlan {
  const hoursPerDay = hoursPerDayOf(sheet.schedule);
  const workCol = findSystemColumn(sheet.columns, "work");
  const durCol = findSystemColumn(sheet.columns, "duration");
  const pctUnitsCol = findSystemColumn(sheet.columns, "percentCompleteUnits");
  const remDurCol = findSystemColumn(sheet.columns, "remainingDuration");

  const rowsById = new Map(sheet.rows.map((r) => [String(r.id), r]));
  const aggregated = new Map<string, { hours: number; cost: number | null }>();
  for (const entry of payload.entries) {
    const prev = aggregated.get(entry.rowId) ?? { hours: 0, cost: null };
    const nextCost =
      entry.actualCost !== undefined ? (prev.cost ?? 0) + entry.actualCost : prev.cost;
    aggregated.set(entry.rowId, {
      hours: prev.hours + entry.approvedHours,
      cost: nextCost,
    });
  }

  const diffs: RecordTimeDiff[] = [];
  const skipped: { rowId: string; reason: string }[] = [];
  let totalApprovedHours = 0;

  for (const [rowId, entry] of aggregated) {
    totalApprovedHours += entry.hours;
    const row = rowsById.get(rowId);
    if (!row) {
      skipped.push({ rowId, reason: "Row is not on this sheet" });
      continue;
    }

    const workRaw = workCol ? row.cells[workCol.id] : undefined;
    const durRaw = durCol ? row.cells[durCol.id] : undefined;
    const durParsed =
      durRaw !== undefined && durRaw !== null && durRaw !== ""
        ? parseDuration(durRaw as string | number, hoursPerDay)
        : null;
    const plannedDays = durParsed?.days ?? 1;
    const workNum = typeof workRaw === "number" && Number.isFinite(workRaw) && workRaw > 0 ? workRaw : null;
    // Stored `work` is in person-days; fall back to planned duration days * hoursPerDay.
    const plannedHours = workNum !== null ? workNum * hoursPerDay : plannedDays * hoursPerDay;
    if (plannedHours <= 0) {
      skipped.push({ rowId, reason: "Row has no planned work or duration" });
      continue;
    }

    const rawFraction = Math.min(1, Math.max(0, entry.hours / plannedHours));
    const proposedUnitsFraction = Math.round(rawFraction * 1000) / 1000;
    const prevPct = pctUnitsCol && typeof row.cells[pctUnitsCol.id] === "number"
      ? (row.cells[pctUnitsCol.id] as number)
      : null;

    const remainingDays = Math.max(0, Math.round(plannedDays * (1 - proposedUnitsFraction) * 10) / 10);
    const prevRem = remDurCol && row.cells[remDurCol.id] !== undefined && row.cells[remDurCol.id] !== null
      ? String(row.cells[remDurCol.id])
      : null;
    const proposedRemainingDuration = `${remainingDays}d`;

    diffs.push({
      rowId,
      rowLabel: rowLabel([row], sheet.columns, rowId),
      approvedHours: entry.hours,
      plannedHours,
      previousUnitsFraction: prevPct,
      proposedUnitsFraction,
      previousRemainingDuration: prevRem,
      proposedRemainingDuration,
      actualCost: entry.cost,
    });
  }

  return {
    mode,
    diffs,
    skipped,
    totalApprovedHours,
  };
}

export type DaysOfCoverStatus = "covered" | "atRisk" | "late" | "plainUrl" | "unscheduled";

export interface DaysOfCoverEntry {
  readonly rowId: string;
  readonly rowLabel: string;
  readonly linkId: string;
  readonly title: string;
  readonly recordDocumentId: string | null;
  readonly url: string;
  readonly daysOfCover: number | null;
  readonly status: DaysOfCoverStatus;
}

/**
 * Compute days-of-cover between each document link's issue/availability date and
 * the linked task's scheduled start date. Links without a Record document id
 * degrade cleanly to `plainUrl`.
 */
export function computeDaysOfCover(
  sheet: Sheet,
  derived: ScheduleResult | null,
  todayIso: string,
): DaysOfCoverEntry[] {
  const out: DaysOfCoverEntry[] = [];
  const linksMap = sheet.documentLinks ?? {};
  const todayDay = toDayIndex(todayIso.slice(0, 10));
  const rowsById = new Map(sheet.rows.map((r) => [String(r.id), r]));

  for (const [rowId, links] of Object.entries(linksMap)) {
    const row = rowsById.get(rowId);
    const label = rowLabel(row ? [row] : [], sheet.columns, rowId);
    const task = derived?.tasks.get(rowId);
    const taskStartDay = task ? task.startDay : null;

    for (const link of links) {
      if (!link.recordDocumentId) {
        out.push({
          rowId,
          rowLabel: label,
          linkId: link.id,
          title: link.title,
          recordDocumentId: null,
          url: link.url,
          daysOfCover: null,
          status: "plainUrl",
        });
        continue;
      }
      if (taskStartDay === null) {
        out.push({
          rowId,
          rowLabel: label,
          linkId: link.id,
          title: link.title,
          recordDocumentId: link.recordDocumentId,
          url: link.url,
          daysOfCover: null,
          status: "unscheduled",
        });
        continue;
      }

      if (link.issuedDate) {
        const issuedDay = toDayIndex(link.issuedDate.slice(0, 10));
        const daysOfCover = taskStartDay - issuedDay;
        out.push({
          rowId,
          rowLabel: label,
          linkId: link.id,
          title: link.title,
          recordDocumentId: link.recordDocumentId,
          url: link.url,
          daysOfCover,
          status: daysOfCover < 0 ? "late" : "covered",
        });
      } else {
        const refDay = link.requiredByDate ? toDayIndex(link.requiredByDate.slice(0, 10)) : taskStartDay;
        const daysOfCover = Math.min(taskStartDay, refDay) - todayDay;
        out.push({
          rowId,
          rowLabel: label,
          linkId: link.id,
          title: link.title,
          recordDocumentId: link.recordDocumentId,
          url: link.url,
          daysOfCover,
          status: daysOfCover < 0 ? "late" : daysOfCover <= 14 ? "atRisk" : "covered",
        });
      }
    }
  }
  return out;
}

function mapHandoffStatus(status: string): RecordSovHandoffStatus {
  if (status === "certified") return "certified";
  if (status === "submitted" || status === "disputed") return "submitted";
  return "draft";
}

/**
 * Build a validated SOV handoff document formatted to align with Record's payment
 * application certification model (`draft` | `submitted` | `certified`).
 */
export function buildRecordSovHandoff(
  sovSheet: Sheet,
  allSheets: readonly Sheet[],
  costCodes: readonly CostCode[],
  baseCurrency: string,
  exchangeRates: readonly ExchangeRate[],
  asOf: string,
  applicationId?: string,
): RecordSovHandoff | { error: string } {
  const evalResult = evaluateSovSheet(sovSheet, allSheets, costCodes, baseCurrency, exchangeRates, asOf);
  const cfg = sovSheet.sov;
  const app = applicationId
    ? cfg?.applications.find((a) => a.id === applicationId)
    : cfg?.applications[cfg.applications.length - 1];

  if (applicationId && !app) {
    return { error: `No payment application ${applicationId} on ${sovSheet.name}.` };
  }

  const lines = app
    ? app.lines.map((line) => ({
        id: line.rowId,
        description: line.description,
        scheduledValue: line.revisedValue,
        costCode: line.costCode ? line.costCode : null,
        activity: evalResult.lines.find((l) => l.rowId === line.rowId)?.matchedRowIds[0] ?? null,
        retainagePercent: line.retentionRate,
        completedBefore: line.previousCompleted,
        completedThisPeriod: line.thisPeriodWork,
        storedNow: line.materialsStored,
        completedAndStored: line.totalCompletedAndStored,
        balanceToFinish: line.balanceToFinish,
      }))
    : evalResult.lines.map((line) => ({
        id: line.rowId,
        description: line.description,
        scheduledValue: line.revisedValue,
        costCode: line.costCode ? line.costCode : null,
        activity: line.matchedRowIds[0] ?? null,
        retainagePercent: line.retentionRate,
        completedBefore: line.previousCompleted,
        completedThisPeriod: line.thisPeriodWork,
        storedNow: line.materialsStored,
        completedAndStored: line.totalCompletedAndStored,
        balanceToFinish: line.balanceToFinish,
      }));

  const totals = app ? app.totals : evalResult.totals;
  const totalEarnedLessRetainage = totals.totalCompletedAndStored - totals.netRetentionHeld;

  return RecordSovHandoffSchema.parse({
    schemaVersion: INTEROP_SCHEMA_VERSION,
    source: "sequence",
    projectName: sovSheet.name,
    applicationNumber: app?.number ?? 1,
    period: app?.periodLabel || app?.periodEnd || asOf.slice(0, 7),
    status: mapHandoffStatus(app?.status ?? "draft"),
    lines,
    totals: {
      scheduledTotal: totals.revisedContractSum,
      completedAndStored: totals.totalCompletedAndStored,
      retainageHeld: totals.netRetentionHeld,
      totalEarnedLessRetainage,
      currentPaymentDue: totals.currentPaymentDue,
    },
  });
}

export interface InteropAuditSummary {
  readonly buildBindingsTotal: number;
  readonly buildBindingsStale: number;
  readonly buildStatusEntries: number;
  readonly documentLinksTotal: number;
  readonly documentPlainUrlCount: number;
  readonly documentAtRiskCount: number;
  readonly documentLateCount: number;
  readonly documentEntries: readonly DaysOfCoverEntry[];
  readonly recordTimeFeedMode: RecordTimeFeedMode;
}

/** Audit cross-app bindings and document links without altering accepted values. */
export function auditInteropLinks(
  sheet: Sheet,
  derived: ScheduleResult | null,
  todayIso: string,
): InteropAuditSummary {
  const bindings = sheet.quantityBindings ?? [];
  const buildBindingsStale = bindings.filter(isOutOfDate).length;
  const buildStatusEntries = derived
    ? buildScheduleStatusDocument(sheet, derived, { name: sheet.name, number: "" }).entries.length
    : 0;
  const documentEntries = computeDaysOfCover(sheet, derived, todayIso);

  return {
    buildBindingsTotal: bindings.length,
    buildBindingsStale,
    buildStatusEntries,
    documentLinksTotal: documentEntries.length,
    documentPlainUrlCount: documentEntries.filter((d) => d.status === "plainUrl").length,
    documentAtRiskCount: documentEntries.filter((d) => d.status === "atRisk").length,
    documentLateCount: documentEntries.filter((d) => d.status === "late").length,
    documentEntries,
    recordTimeFeedMode: sheet.recordTimeFeedMode ?? "suggest",
  };
}

function escapeTimesheetCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Export current sheet progress & recorded actual cost as RFC 4180 CSV so field
 * teams can reconcile Units % Complete, Physical % Complete, Remaining Duration,
 * and Actual Cost without altering physical progress.
 */
export function exportRecordedTimesheetCsv(sheet: Sheet): { csv: string; rowCount: number } {
  const textCol =
    sheet.columns.find((c) => {
      const label = (c.name ?? "").toLowerCase();
      return label === "task" || label === "name" || label === "task name";
    }) ??
    sheet.columns.find((c) => c.type === "text") ??
    sheet.columns[0];
  const nameColId = textCol?.id ?? null;
  const unitsCol = sheet.columns.find((c) => c.system === "percentCompleteUnits")?.id ?? null;
  const physCol = sheet.columns.find((c) => c.system === "percentCompletePhysical")?.id ?? null;
  const remDurCol = sheet.columns.find((c) => c.system === "remainingDuration")?.id ?? null;
  const actualCostCol = sheet.columns.find((c) => c.system === "actualCost")?.id ?? null;

  const header = [
    "RowId",
    "TaskName",
    "UnitsPercentComplete",
    "PhysicalPercentComplete",
    "RemainingDurationDays",
    "ActualCost",
  ].join(",");

  const pctStr = (v: unknown): string => {
    if (typeof v !== "number" || !Number.isFinite(v)) return "";
    const pct = v <= 1 ? Math.round(v * 1000) / 10 : Math.round(v * 10) / 10;
    return String(pct);
  };

  const lines: string[] = [];
  for (const row of sheet.rows) {
    const taskName = nameColId ? String(row.cells[nameColId] ?? "").trim() : "";
    const units = unitsCol ? pctStr(row.cells[unitsCol]) : "";
    const phys = physCol ? pctStr(row.cells[physCol]) : "";
    const rem = remDurCol && typeof row.cells[remDurCol] === "number" ? String(row.cells[remDurCol]) : "";
    const cost = actualCostCol && typeof row.cells[actualCostCol] === "number" ? String(row.cells[actualCostCol]) : "";
    lines.push(
      [String(row.id), taskName || String(row.id), units, phys, rem, cost].map(escapeTimesheetCsvCell).join(","),
    );
  }
  return { csv: [header, ...lines].join("\r\n"), rowCount: lines.length };
}

/**
 * Resolve Record approved-hours entries against a sheet by exact `row.id` first,
 * falling back to leaf rows whose `"Cost code"` column matches `entry.rowId`.
 * Splits hours and actual cost proportionally to planned hours while preserving exact totals.
 */
export function resolveRecordApprovedHours(
  sheet: Sheet,
  payload: RecordApprovedHoursPayload,
): { payload: RecordApprovedHoursPayload; unmatched: string[] } {
  const rowIds = new Set<string>(sheet.rows.map((r) => String(r.id)));
  const parentIds = new Set(sheet.rows.map((r) => r.parentId).filter(Boolean));
  const costCodeCol = sheet.columns.find((c) => /^cost\s*code$/i.test((c.name ?? "").trim()));
  const durCol = findSystemColumn(sheet.columns, "duration");
  const workCol = findSystemColumn(sheet.columns, "work");
  const hoursPerDay = hoursPerDayOf(sheet.schedule);

  const byCostCode = new Map<string, typeof sheet.rows>();
  if (costCodeCol) {
    for (const row of sheet.rows) {
      if (parentIds.has(row.id)) continue;
      const raw = row.cells[costCodeCol.id];
      if (typeof raw !== "string") continue;
      const key = raw.trim().toLowerCase();
      if (!key) continue;
      const list = byCostCode.get(key) ?? [];
      list.push(row);
      byCostCode.set(key, list);
    }
  }

  const plannedHoursOf = (row: Sheet["rows"][number]): number => {
    const workRaw = workCol ? row.cells[workCol.id] : undefined;
    if (typeof workRaw === "number" && Number.isFinite(workRaw) && workRaw > 0) {
      return workRaw * hoursPerDay;
    }
    const durRaw = durCol ? row.cells[durCol.id] : undefined;
    const durParsed =
      durRaw !== undefined && durRaw !== null && durRaw !== ""
        ? parseDuration(durRaw as string | number, hoursPerDay)
        : null;
    return Math.max(0.01, (durParsed?.days ?? 1) * hoursPerDay);
  };

  const resolved: RecordApprovedHoursEntry[] = [];
  const unmatched: string[] = [];

  for (const entry of payload.entries) {
    if (rowIds.has(entry.rowId)) {
      resolved.push(entry);
      continue;
    }
    const targets = byCostCode.get(entry.rowId.trim().toLowerCase());
    if (!targets || targets.length === 0) {
      unmatched.push(entry.rowId);
      continue;
    }
    const weights = targets.map(plannedHoursOf);
    const totalW = weights.reduce((a, b) => a + b, 0);
    let remHours = entry.approvedHours;
    let remCost = entry.actualCost ?? 0;

    targets.forEach((row, idx) => {
      const isLast = idx === targets.length - 1;
      const share = totalW > 0 ? weights[idx]! / totalW : 1 / targets.length;
      const hrs = isLast ? Number(remHours.toFixed(4)) : Number((entry.approvedHours * share).toFixed(4));
      remHours = Math.max(0, remHours - hrs);
      const outEntry: RecordApprovedHoursEntry = {
        rowId: String(row.id),
        approvedHours: hrs,
        period: entry.period,
        ...(entry.actualCost !== undefined
          ? {
              actualCost: isLast
                ? Number(remCost.toFixed(2))
                : Number((entry.actualCost * share).toFixed(2)),
            }
          : {}),
      };
      if (entry.actualCost !== undefined && !isLast) {
        remCost = Math.max(0, remCost - (outEntry.actualCost ?? 0));
      }
      resolved.push(outEntry);
    });
  }

  return {
    payload: { ...payload, entries: resolved },
    unmatched,
  };
}

/** Match Record's canonical job date key naming (`src/ipc/sequence-bridge.ts#inferDateKey`). */
export function inferRecordJobDateKey(name: string): string | undefined {
  const n = name.toLowerCase();
  if (n.includes("substantial") && n.includes("completion")) return "substantial_completion";
  if (n.includes("scheduled") && n.includes("start")) return "scheduled_start";
  if (n.includes("first") && n.includes("furnish")) return "first_furnishing";
  if (n.includes("last") && n.includes("furnish")) return "last_furnishing";
  if (n.includes("contract") && n.includes("date")) return "contract_date";
  return undefined;
}

/**
 * Build a validated milestone proposal payload matching Record's
 * `parseSequenceMilestones` contract (`{ milestones: [{ id, name, date, jobDateKey? }] }`).
 */
export function buildRecordMilestonesPayload(
  sheet: Sheet,
  derived: ScheduleResult | null,
): RecordMilestonesPayload {
  const finishCol = findSystemColumn(sheet.columns, "finish");
  const startCol = findSystemColumn(sheet.columns, "start");
  const durCol = findSystemColumn(sheet.columns, "duration");
  const hoursPerDay = hoursPerDayOf(sheet.schedule);
  const milestones: RecordMilestoneExportItem[] = [];

  for (const row of sheet.rows) {
    const task = derived?.tasks.get(row.id);
    const durRaw = durCol ? row.cells[durCol.id] : undefined;
    const parsedDur =
      durRaw !== undefined && durRaw !== null && durRaw !== ""
        ? parseDuration(durRaw as string | number, hoursPerDay)
        : null;
    const isZeroDur = parsedDur !== null && isMilestone(parsedDur);
    const isMilestoneRow = task?.role === "milestone" || isZeroDur;
    if (!isMilestoneRow) continue;

    const rawDate =
      task?.finish ||
      task?.start ||
      (finishCol && typeof row.cells[finishCol.id] === "string" ? String(row.cells[finishCol.id]) : "") ||
      (startCol && typeof row.cells[startCol.id] === "string" ? String(row.cells[startCol.id]) : "");
    const date = rawDate.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

    const name = rowLabel(sheet.rows, sheet.columns, row.id).trim() || String(row.id);
    const jobDateKey = inferRecordJobDateKey(name);
    milestones.push({
      id: String(row.id),
      name,
      date,
      ...(jobDateKey ? { jobDateKey } : {}),
    });
  }

  return RecordMilestonesPayloadSchema.parse({
    schemaVersion: INTEROP_SCHEMA_VERSION,
    source: "sequence",
    projectName: sheet.name,
    milestones,
  });
}
