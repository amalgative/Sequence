import { z } from "zod";
import { idSchema } from "./ids";
import { FilterConditionSchema } from "./view";

/**
 * §12.1 — a **report**: a saved query across one or many sheets, or a
 * sheet-summary portfolio report (one row per source sheet).
 *
 * Columns are chosen by name so sibling sheets sharing a column set report
 * together cleanly; missing names are reported, and a filter on a column a
 * sheet lacks omits that sheet (or refuses if no sheet carries it) rather
 * than widening silently.
 */

export const REPORT_SUMMARY_FNS = ["count", "sum", "average", "min", "max", "earliest", "latest", "worst"] as const;
export type ReportSummaryFn = (typeof REPORT_SUMMARY_FNS)[number];

export const REPORT_SOURCE_KINDS = ["thisSchedule", "allProjectSheets", "sheets", "namePattern"] as const;
export type ReportSourceKind = (typeof REPORT_SOURCE_KINDS)[number];

export const REPORT_MODES = ["rows", "sheetSummary"] as const;
export type ReportMode = (typeof REPORT_MODES)[number];

export const ReportSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("thisSchedule") }).strict(),
  z.object({ kind: z.literal("allProjectSheets") }).strict(),
  z.object({ kind: z.literal("sheets"), sheetIds: z.array(z.string().min(1)).min(1) }).strict(),
  z.object({ kind: z.literal("namePattern"), pattern: z.string().min(1) }).strict(),
]);
export type ReportSource = z.infer<typeof ReportSourceSchema>;

const ReportConditionSchema = z
  .object({ column: z.string().min(1), op: FilterConditionSchema.shape.op, value: z.unknown().optional() })
  .strict();

export const ReportSchema = z
  .object({
    id: idSchema("report"),
    name: z.string().min(1),
    description: z.string().optional(),
    sources: z.array(ReportSourceSchema).min(1).default([{ kind: "thisSchedule" }]),
    /** Optional so single-sheet row reports omit the field identically to prior schemas. */
    mode: z.enum(REPORT_MODES).optional(),
    /** Column NAMES, in display order. Empty means every visible column in scope. */
    columns: z.array(z.string()).default([]),
    filter: z
      .object({ combinator: z.enum(["and", "or"]).default("and"), conditions: z.array(ReportConditionSchema).default([]) })
      .strict()
      .default({ combinator: "and", conditions: [] }),
    groupBy: z.array(z.string()).default([]),
    sort: z.array(z.object({ column: z.string(), dir: z.enum(["asc", "desc"]) }).strict()).default([]),
    summaries: z.array(z.object({ column: z.string(), fn: z.enum(REPORT_SUMMARY_FNS) }).strict()).default([]),
    /** Off by default so summary rows do not double-count child work rows. */
    includeSummaryRows: z.boolean().default(false),
    createdAt: z.string().optional(),
  })
  .strict();
export type Report = z.infer<typeof ReportSchema>;
