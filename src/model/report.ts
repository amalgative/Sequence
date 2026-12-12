import { z } from "zod";
import { idSchema } from "./ids";
import { FilterConditionSchema } from "./view";

/**
 * §12.1 — a **report**: a saved query, presented as rows.
 *
 * ⛔⛔ **SCOPE, BY THE OWNER'S RULING (2026-09-23): THIS SCHEDULE NOW, OTHER SOURCES LATER.** §12.1
 * reports "across one or many sheets", up to "every sheet in this workspace matching a name
 * pattern". This product holds ONE sheet (`ROADMAP.md`'s one-sheet ceiling), and more than one
 * waits on `plan.md` D20 — what a Project is. So a report's `sources` is a LIST that today admits
 * one kind, `thisSchedule`: a later source kind is an addition to the list, not a change to the
 * file, and every result says which schedule it covers rather than implying a portfolio.
 *
 * ⚠⚠ **COLUMNS ARE NAMED, NOT IDENTIFIED — §12.1's own words.** *"Columns are chosen by name;
 * sheets that share a column set report together cleanly."* An id is one sheet's; a name is what
 * two sheets built from the same column set have in common. So the report stores names and
 * resolves them per source, and a name the source lacks is REPORTED, never silently dropped
 * (invariant 8) — except in a FILTER, where dropping a condition would widen the report while
 * its title still claimed the narrower question, so there it refuses to run.
 *
 * ⚠ The runner is `reportRun.ts`, apart from this schema ON PURPOSE: `sheet.ts` imports this file,
 * and the runner needs `arrange`, which imports the model index, which imports `sheet.ts` — a
 * cycle that surfaced as "Cannot access 'CONSTRAINT_TYPES' before initialization".
 *
 * ⚠ **The engine is the grid's, not a second one.** Filter and sort go through `arrange`, grouping
 * and subtotals through `groupRows` — the functions the grid draws with — so a report grouped by
 * Trade shows exactly the subtotals the grid's grouping shows. The one thing added here is the
 * report's own summary row (§12.1: "count, sum, average, min, max, and the schedule aggregates").
 */

export const REPORT_SUMMARY_FNS = ["count", "sum", "average", "min", "max", "earliest", "latest", "worst"] as const;
export type ReportSummaryFn = (typeof REPORT_SUMMARY_FNS)[number];

const ReportConditionSchema = z
  .object({ column: z.string().min(1), op: FilterConditionSchema.shape.op, value: z.unknown().optional() })
  .strict();

export const ReportSchema = z
  .object({
    id: idSchema("report"),
    name: z.string().min(1),
    description: z.string().optional(),
    /** ⚠ A list with one kind today — see the header. */
    sources: z.array(z.object({ kind: z.literal("thisSchedule") }).strict()).min(1).default([{ kind: "thisSchedule" }]),
    /** Column NAMES, in display order. Empty means every column the schedule shows. */
    columns: z.array(z.string()).default([]),
    filter: z
      .object({ combinator: z.enum(["and", "or"]).default("and"), conditions: z.array(ReportConditionSchema).default([]) })
      .strict()
      .default({ combinator: "and", conditions: [] }),
    groupBy: z.array(z.string()).default([]),
    sort: z.array(z.object({ column: z.string(), dir: z.enum(["asc", "desc"]) }).strict()).default([]),
    summaries: z.array(z.object({ column: z.string(), fn: z.enum(REPORT_SUMMARY_FNS) }).strict()).default([]),
    /**
     * ⚠ Off by default: a summary row (one with children) ROLLS UP its children, so listing both
     * counts the same work twice — a report summing Budget would double it. §12.1's "presented as
     * rows" is the work items; a report that wants the rolled-up rows asks for them.
     */
    includeSummaryRows: z.boolean().default(false),
    createdAt: z.string().optional(),
  })
  .strict();
export type Report = z.infer<typeof ReportSchema>;

