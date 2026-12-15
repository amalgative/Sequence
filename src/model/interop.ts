/**
 * Cross-application interoperability contracts between Sequence, Record, Redline,
 * and Build. Pure schemas and constants only (imports only `zod` and `./fragnet`).
 */

import { z } from "zod";
import { FragnetRowSchema } from "./fragnet";

export const INTEROP_SCHEMA_VERSION = 1;

/** How approved Record hours feed the schedule. */
export const RECORD_TIME_FEED_MODES = ["off", "suggest", "automatic"] as const;
export type RecordTimeFeedMode = (typeof RECORD_TIME_FEED_MODES)[number];

/** Change status carried by an incoming Record change-order fragnet handoff. */
export const CHANGE_FRAGNET_STATUSES = ["proposed", "approved"] as const;
export type ChangeFragnetStatus = (typeof CHANGE_FRAGNET_STATUSES)[number];

/**
 * Payment application status values shared with Record (`draft`, `submitted`,
 * `certified`). Payment execution belongs to accounting systems outside the suite.
 */
export const RECORD_SOV_HANDOFF_STATUSES = ["draft", "submitted", "certified"] as const;
export type RecordSovHandoffStatus = (typeof RECORD_SOV_HANDOFF_STATUSES)[number];

export const RecordApprovedHoursEntrySchema = z
  .object({
    rowId: z.string().min(1),
    approvedHours: z.number().nonnegative(),
    period: z.string().default(""),
    actualCost: z.number().nonnegative().optional(),
  })
  .strict();

export type RecordApprovedHoursEntry = z.infer<typeof RecordApprovedHoursEntrySchema>;

/** Approved hours published by Record for consumption by Sequence. */
export const RecordApprovedHoursPayloadSchema = z
  .object({
    schemaVersion: z.number().int().positive(),
    source: z.literal("record"),
    project: z.string().default(""),
    entries: z.array(RecordApprovedHoursEntrySchema),
  })
  .strict();

export type RecordApprovedHoursPayload = z.infer<typeof RecordApprovedHoursPayloadSchema>;

/**
 * Link from a schedule row to a Record register document or a plain URL when
 * Record is not connected.
 */
export const DocumentLinkSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    url: z.string().default(""),
    recordDocumentId: z.string().min(1).optional(),
    requiredByDate: z.string().optional(),
    issuedDate: z.string().nullable().default(null),
    revision: z.string().default(""),
  })
  .strict();

export type DocumentLink = z.infer<typeof DocumentLinkSchema>;

/** Change-order fragnet handoff from Record into a Sequence scenario. */
export const ChangeFragnetPayloadSchema = z
  .object({
    schemaVersion: z.number().int().positive(),
    source: z.literal("record"),
    changeId: z.string().min(1),
    changeTitle: z.string().min(1),
    status: z.enum(CHANGE_FRAGNET_STATUSES).default("approved"),
    attachToRowId: z.string().min(1),
    scenarioName: z.string().optional(),
    fragnet: z
      .object({
        name: z.string().min(1),
        note: z.string().default(""),
        rows: z.array(FragnetRowSchema).min(1),
      })
      .strict(),
  })
  .strict();

export type ChangeFragnetPayload = z.infer<typeof ChangeFragnetPayloadSchema>;

export const RecordSovHandoffLineSchema = z
  .object({
    id: z.string().min(1),
    description: z.string(),
    scheduledValue: z.number(),
    costCode: z.string().nullable(),
    activity: z.string().nullable(),
    retainagePercent: z.number().nullable(),
    completedBefore: z.number(),
    completedThisPeriod: z.number(),
    storedNow: z.number(),
    completedAndStored: z.number(),
    balanceToFinish: z.number(),
  })
  .strict();

export const RecordSovHandoffSchema = z
  .object({
    schemaVersion: z.number().int().positive(),
    source: z.literal("sequence"),
    projectName: z.string(),
    applicationNumber: z.number().int().positive(),
    period: z.string(),
    status: z.enum(RECORD_SOV_HANDOFF_STATUSES),
    lines: z.array(RecordSovHandoffLineSchema),
    totals: z
      .object({
        scheduledTotal: z.number(),
        completedAndStored: z.number(),
        retainageHeld: z.number().nullable(),
        totalEarnedLessRetainage: z.number().nullable(),
        currentPaymentDue: z.number().nullable(),
      })
      .strict(),
  })
  .strict();

export type RecordSovHandoff = z.infer<typeof RecordSovHandoffSchema>;
