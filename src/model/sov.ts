/**
 * §8.8's Schedule of Values & Payment Applications model.
 *
 * Pure data shapes and Zod schemas only (`model` imports nothing outside itself).
 * Scope stops at a certified claim: Sequence never stores invoice numbers, tax
 * treatment, payment runs, or ledgers.
 */

import { z } from "zod";
import { idSchema, newId } from "./ids";

export const SOV_DIRECTIONS = ["outgoing", "incoming"] as const;
export type SovDirection = (typeof SOV_DIRECTIONS)[number];

export const SOV_SUBMISSION_STATUSES = ["draft", "submitted"] as const;
export type SovSubmissionStatus = (typeof SOV_SUBMISSION_STATUSES)[number];

export const SOV_CERTIFICATION_STATUSES = ["certified", "disputed"] as const;
export type SovCertificationStatus = (typeof SOV_CERTIFICATION_STATUSES)[number];

export const SOV_APPLICATION_STATUSES = [
  ...SOV_SUBMISSION_STATUSES,
  ...SOV_CERTIFICATION_STATUSES,
] as const;
export type SovApplicationStatus = (typeof SOV_APPLICATION_STATUSES)[number];

export const SOV_EXPORT_LAYOUTS = ["us-continuation", "uk-valuation", "neutral"] as const;
export type SovExportLayout = (typeof SOV_EXPORT_LAYOUTS)[number];

export const RETENTION_MILESTONES = ["practicalCompletion", "finalCompletion", "custom"] as const;
export type RetentionMilestone = (typeof RETENTION_MILESTONES)[number];

export const RetentionStepSchema = z
  .object({
    id: idSchema("retentionStep"),
    label: z.string().min(1),
    milestone: z.enum(RETENTION_MILESTONES).default("custom"),
    /** Cumulative percentage (for milestone steps) or custom share released of total held retention. */
    releasePercent: z.number().min(0).max(100),
    releasedAt: z.string().nullable().default(null),
    releasedAmount: z.number().nullable().default(null),
    note: z.string().default(""),
  })
  .strict();
export type RetentionStep = z.infer<typeof RetentionStepSchema>;

export const SovApplicationLineSchema = z
  .object({
    rowId: z.string(),
    itemNo: z.string().default(""),
    description: z.string().default(""),
    costCode: z.string().default(""),
    originalValue: z.number(),
    approvedChanges: z.number(),
    revisedValue: z.number(),
    previousCompleted: z.number(),
    thisPeriodWork: z.number(),
    materialsStored: z.number(),
    totalCompletedAndStored: z.number(),
    claimedWorkPercent: z.number(),
    claimedTotalPercent: z.number(),
    physicalPercent: z.number().nullable(),
    progressVariancePercent: z.number().nullable(),
    retentionRate: z.number(),
    retentionHeld: z.number(),
    retentionReleased: z.number(),
    netRetention: z.number(),
    certifiedAmount: z.number().nullable(),
    disallowedAmount: z.number(),
    disallowanceReason: z.string().default(""),
    balanceToFinish: z.number(),
  })
  .strict();
export type SovApplicationLine = z.infer<typeof SovApplicationLineSchema>;

export const SovApplicationTotalsSchema = z
  .object({
    originalContractSum: z.number(),
    approvedChanges: z.number(),
    revisedContractSum: z.number(),
    pendingChangesExposure: z.number(),
    previousCompleted: z.number(),
    thisPeriodWork: z.number(),
    materialsStored: z.number(),
    totalCompletedAndStored: z.number(),
    retentionHeld: z.number(),
    retentionReleased: z.number(),
    netRetentionHeld: z.number(),
    certifiedTotal: z.number(),
    disallowedTotal: z.number(),
    previousCertifiedLessRetention: z.number(),
    currentPaymentDue: z.number(),
  })
  .strict();
export type SovApplicationTotals = z.infer<typeof SovApplicationTotalsSchema>;

export const SovApplicationSchema = z
  .object({
    id: idSchema("sovApplication"),
    number: z.number().int().positive(),
    periodLabel: z.string().min(1),
    periodEnd: z.string(),
    status: z.enum(SOV_APPLICATION_STATUSES),
    createdAt: z.string(),
    submittedAt: z.string().nullable().default(null),
    certifiedAt: z.string().nullable().default(null),
    certifiedBy: z.string().default(""),
    paymentNoticeDate: z.string().nullable().default(null),
    payLessNoticeDate: z.string().nullable().default(null),
    payLessReason: z.string().default(""),
    lines: z.array(SovApplicationLineSchema).default([]),
    totals: SovApplicationTotalsSchema,
  })
  .strict();
export type SovApplication = z.infer<typeof SovApplicationSchema>;

export const SovSheetConfigSchema = z
  .object({
    direction: z.enum(SOV_DIRECTIONS).default("outgoing"),
    counterparty: z.string().default(""),
    contractRef: z.string().default(""),
    currency: z.string().default(""),
    defaultRetentionPercent: z.number().min(0).max(100).default(10),
    materialsRetentionPercent: z.number().min(0).max(100).nullable().default(null),
    retentionSteps: z.array(RetentionStepSchema).default([]),
    applications: z.array(SovApplicationSchema).default([]),
  })
  .strict();
export type SovSheetConfig = z.infer<typeof SovSheetConfigSchema>;

/** Default two-stage retention release ladder: 50% at Practical Completion, 100% at Final Completion. */
export function defaultRetentionSteps(): RetentionStep[] {
  return [
    RetentionStepSchema.parse({
      id: newId("retentionStep"),
      label: "Practical completion (50%)",
      milestone: "practicalCompletion",
      releasePercent: 50,
    }),
    RetentionStepSchema.parse({
      id: newId("retentionStep"),
      label: "Final completion (100%)",
      milestone: "finalCompletion",
      releasePercent: 100,
    }),
  ];
}
