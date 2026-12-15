/**
 * Pure row-level & retention helpers for `engine/scheduleOfValues.ts`.
 * Extracted to keep each module concise and single-purpose.
 */

import type { RetentionStep } from "../model/sov";

export const CURRENCIES_FALLBACK_BASE = "USD";

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Compute cumulative fraction (0..1) of total held retention currently released.
 * Milestone steps (`practicalCompletion`, `finalCompletion`) are cumulative thresholds
 * (e.g. 50% at PC → 100% at Final), while `custom` steps add incrementally, capped at 100%.
 */
export function computeReleasedRetentionFraction(steps: readonly RetentionStep[]): number {
  let milestoneMax = 0;
  let customSum = 0;
  for (const step of steps) {
    if (!step.releasedAt) continue;
    if (step.milestone === "custom") {
      customSum += step.releasePercent;
    } else {
      milestoneMax = Math.max(milestoneMax, step.releasePercent);
    }
  }
  return Math.min(100, Math.max(0, milestoneMax + customSum)) / 100;
}

export interface NormalizeSovRowInput {
  rowId: string;
  itemNo: string;
  description: string;
  costCode: string;
  scheduleRowRef: string;
  originalValue: number;
  approvedChanges: number;
  previousCompleted: number;
  thisPeriodWork: number;
  materialsStored: number;
  defaultRetentionPercent: number;
  materialsRetentionPercent: number | null;
  lineRetentionOverride: number | null;
  releasedFraction: number;
  certifiedAmount: number | null;
  disallowanceReason: string;
  physicalPercent: number | null;
  progressSource: "rowLinks" | "costCode" | "none";
  matchedRowIds: string[];
}

export function normalizeSovRow(input: NormalizeSovRowInput) {
  const originalValue = round2(input.originalValue);
  const approvedChanges = round2(input.approvedChanges);
  const revisedValue = round2(originalValue + approvedChanges);
  const previousCompleted = round2(input.previousCompleted);
  const thisPeriodWork = round2(input.thisPeriodWork);
  const materialsStored = round2(input.materialsStored);
  const workCompletedToDate = round2(previousCompleted + thisPeriodWork);
  const totalCompletedAndStored = round2(workCompletedToDate + materialsStored);

  const claimedWorkPercent = revisedValue > 0 ? round2((workCompletedToDate / revisedValue) * 100) : 0;
  const claimedTotalPercent = revisedValue > 0 ? round2((totalCompletedAndStored / revisedValue) * 100) : 0;
  // Physical % compares work completed ONLY; stored materials carry no schedule progress.
  const progressVariancePercent =
    input.physicalPercent !== null ? round2(claimedWorkPercent - input.physicalPercent) : null;

  const rawRate = input.lineRetentionOverride ?? input.defaultRetentionPercent;
  const retentionRate = Math.max(0, Math.min(100, rawRate));
  const rawMatRate = input.materialsRetentionPercent ?? retentionRate;
  const materialsRetentionRate = Math.max(0, Math.min(100, rawMatRate));

  const retentionHeld = round2(
    workCompletedToDate * (retentionRate / 100) + materialsStored * (materialsRetentionRate / 100),
  );
  const retentionReleased = round2(retentionHeld * input.releasedFraction);
  const netRetention = round2(Math.max(0, retentionHeld - retentionReleased));

  const certifiedAmount = input.certifiedAmount !== null ? round2(input.certifiedAmount) : null;
  const disallowedAmount =
    certifiedAmount !== null ? round2(Math.max(0, totalCompletedAndStored - certifiedAmount)) : 0;
  const balanceToFinish = round2(revisedValue - totalCompletedAndStored);

  return {
    rowId: input.rowId,
    itemNo: input.itemNo,
    description: input.description,
    costCode: input.costCode,
    scheduleRowRef: input.scheduleRowRef,
    originalValue,
    approvedChanges,
    revisedValue,
    previousCompleted,
    thisPeriodWork,
    materialsStored,
    totalCompletedAndStored,
    claimedWorkPercent,
    claimedTotalPercent,
    physicalPercent: input.physicalPercent,
    progressVariancePercent,
    retentionRate,
    retentionHeld,
    retentionReleased,
    netRetention,
    certifiedAmount,
    disallowedAmount,
    disallowanceReason: input.disallowanceReason,
    balanceToFinish,
    progressSource: input.progressSource,
    matchedRowIds: input.matchedRowIds,
    overBilled: totalCompletedAndStored > revisedValue + 0.005,
  };
}
