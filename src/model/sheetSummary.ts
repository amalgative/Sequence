/**
 * Sheet Summary / Named Variables block — sheet-level scalar fields usable in any formula
 * via `[Field Name]#` or `'Other Sheet'![Field Name]#`.
 *
 * Pure `model/` module (imports only `zod` and `./ids`).
 */

import { z } from "zod";
import { idSchema } from "./ids";

export const SHEET_SUMMARY_FIELD_TYPES = [
  "number",
  "currency",
  "percent",
  "text",
  "checkbox",
  "date",
] as const;

export type SheetSummaryFieldType = (typeof SHEET_SUMMARY_FIELD_TYPES)[number];

export const SheetSummaryFieldSchema = z
  .object({
    id: idSchema("summaryField"),
    name: z.string().min(1),
    type: z.enum(SHEET_SUMMARY_FIELD_TYPES).default("number"),
    /** Scalar value or `=...` formula string evaluated in the sheet dependency graph. */
    value: z.union([z.string(), z.number(), z.boolean(), z.null()]).default(null),
    description: z.string().optional(),
    locked: z.boolean().optional(),
  })
  .strict();

export type SheetSummaryField = z.infer<typeof SheetSummaryFieldSchema>;

/**
 * Saved Value-Engineering (VE) / What-If scenario snapshot of a sheet's editable
 * scalar `summaryFields` (keyed by field name, leaving formula KPIs live).
 */
export const SheetSummaryScenarioSchema = z
  .object({
    id: idSchema("summaryScenario"),
    name: z.string().min(1),
    note: z.string().optional(),
    createdAt: z.number(),
    values: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])),
  })
  .strict();

export type SheetSummaryScenario = z.infer<typeof SheetSummaryScenarioSchema>;

/** Reserved `resourceCalendar` resourceId carrying live `summaryFields` & `summaryScenarios` over wire 1.4.0. */
export const SUMMARY_SYNC_RESOURCE_ID = "__sheet_summary__";

export const SheetSummarySyncPayloadSchema = z
  .object({
    summaryFields: z.array(SheetSummaryFieldSchema).optional(),
    summaryScenarios: z.array(SheetSummaryScenarioSchema).optional(),
  })
  .strict();

export type SheetSummarySyncPayload = z.infer<typeof SheetSummarySyncPayloadSchema>;
