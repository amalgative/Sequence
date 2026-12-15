/**
 * Schedule templates — `spec.md` §18.4's *project template*, the part of it a single programme can
 * carry: rows, WBS, logic, durations, columns, calendars, views and conditional formatting.
 *
 * ## What a template IS
 *
 * A `Sheet` with everything that records what HAPPENED on a job taken out, plus the date it was
 * planned from (`anchor`). Making a schedule from it re-mints every row id, re-anchors the project
 * start to the date the person chose, and moves every authored date by the same number of days.
 *
 * ⚠⚠ **Stripping happens when the template is SAVED, not when it is used.** A template that held a
 * job's actuals and hid them on the way out would still be carrying them — in the workspace file, in
 * a backup, in whatever the firm copies to the next machine. `KEPT` and `LEFT_OUT` below are what
 * the Save-as-template dialog and `template.save` say, word for word, so the claim a person reads and
 * the code that makes it true are one list.
 *
 * ⚠ **Comments and history are never in a template, by construction.** They live BESIDE the sheet
 * in the file (`io/amsq.ts`, schema 4 and 5), not inside it, so a template built from a `Sheet`
 * cannot reach them. The new-document path clears both stores for the same reason.
 *
 * ⚠ **Calendar exceptions are NOT moved.** A bank holiday is a fact about the real calendar, not a
 * date relative to the programme; moving Christmas because the job starts in March would be wrong.
 * Everything else dated — manual starts and finishes, constraint dates, deadlines, any other date
 * column, period bands — moves by whole calendar days with the project start.
 *
 * ⚠ **Not built: §18.4's "a template can be updated and its changes offered to projects created
 * from it".** A schedule does not record which template it came from, so there is nothing to offer
 * a diff to. Saving over a template changes what the NEXT schedule starts as, and nothing else.
 */

import { z } from "zod";
import { newId, idSchema, type RowId } from "./ids";
import { SheetSchema, type Sheet } from "./sheet";
import type { Row } from "./row";
import { fromDayIndex, toDayIndex, dayOfWeek, type DateStr } from "./dates";
import { decodeLink, encodeLink } from "./predecessorCell";
import { reconcileSystemColumns } from "./factory";
import type { ScheduleSystemColumn } from "./column";

/** The system columns that record PROGRESS. Their cells are emptied when a template is saved. */
export const PROGRESS_SYSTEM_COLUMNS: readonly ScheduleSystemColumn[] = [
  "actualStart",
  "actualFinish",
  "remainingDuration",
  "percentCompleteDuration",
  "percentCompletePhysical",
  "percentCompleteUnits",
  "actualCost",
];

/** What a saved template keeps, in plain words. Shown in the dialog and returned by the action. */
export const KEPT: readonly string[] = [
  "rows, their order and the outline (WBS)",
  "names, durations and every other value typed into a row",
  "logic: predecessors, their types and lags",
  "constraints, deadlines and manual dates (moved with the start date)",
  "columns, including dropdown lists, formulas and widths",
  "calendars and the project calendar",
  "views, conditional formatting, period bands and bar styling",
  "reports, dashboards, packs, automation rules and saved searches",
  "scheduling, progress and costing settings",
];

/** What a saved template leaves out, in plain words. */
export const LEFT_OUT: readonly string[] = [
  "progress: actual starts and finishes, remaining durations, every % complete, actual cost",
  "the data date",
  "baselines and snapshots",
  "comments and the change history",
  "scenarios, delay events and impact records",
  "resource assignments and cost-code splits",
  "pictures, milestone maps and quantity links",
  "locked rows and the collaboration room",
];

export const ScheduleTemplateSchema = z
  .object({
    id: idSchema("scheduleTemplate"),
    name: z.string().min(1),
    description: z.string().default(""),
    /** When it was saved, ISO. */
    savedAt: z.string(),
    /** The project start the template was planned from. Every authored date moves relative to it. */
    anchor: z.string(),
    /** The stripped schedule. See `templateFromSheet`. */
    sheet: SheetSchema,
  })
  .strict();

export type ScheduleTemplate = z.infer<typeof ScheduleTemplateSchema>;

const ISO_DATE = /^(\d{4}-\d{2}-\d{2})(.*)$/;

/** Is this a `YYYY-MM-DD` date that exists? */
export function isDateStr(value: unknown): value is DateStr {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  try {
    toDayIndex(value);
    return true;
  } catch {
    return false;
  }
}

/**
 * The first Monday strictly after `today` — the start date the chooser offers.
 *
 * ⚠ STRICTLY after: on a Monday it offers the NEXT one. A programme made on the morning it starts
 * is the rare case, and a default that is today reads as "no date was chosen".
 */
export function nextMonday(today: DateStr): DateStr {
  const day = toDayIndex(today);
  const ahead = ((1 - dayOfWeek(day) + 7) % 7) || 7;
  return fromDayIndex(day + ahead);
}

/** Today's date in the local time zone, `YYYY-MM-DD`. */
export function localToday(now: Date = new Date()): DateStr {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** Move one stored date (or date-and-time) by whole days. Anything that is not a date is returned untouched. */
export function shiftDate(value: unknown, days: number): unknown {
  if (typeof value !== "string") return value;
  const m = ISO_DATE.exec(value);
  if (!m || !isDateStr(m[1])) return value;
  return fromDayIndex(toDayIndex(m[1]) + days) + m[2];
}

/**
 * Strip a schedule down to its structure — what `template.save` stores.
 *
 * ⚠ Returns a NEW sheet; the live programme is never touched.
 */
export function stripToStructure(sheet: Sheet): Sheet {
  const clone = SheetSchema.parse(JSON.parse(JSON.stringify(sheet)));
  const progress = new Set<string>(
    clone.columns.filter((c) => c.system && PROGRESS_SYSTEM_COLUMNS.includes(c.system)).map((c) => c.id),
  );
  const rows: Row[] = clone.rows.map((r) => ({
    ...r,
    cells: Object.fromEntries(Object.entries(r.cells).filter(([col]) => !progress.has(col))),
  }));
  return {
    ...clone,
    rows,
    schedule: { ...clone.schedule, dataDate: null, primaryBaselineId: null },
    baselines: [],
    snapshots: [],
    automationRuns: [],
    lockedRows: [],
    milestoneMaps: [],
    media: [],
    roomId: "",
    quantityBindings: [],
    assignments: {},
    costAllocations: {},
    scenarios: [],
    fragnets: [],
    impacts: [],
    // A Gantt underlay is an embedded picture of THIS job's site.
    views: clone.views.map((v) => ({ ...v, underlays: [] })),
  };
}

/** Build a template from a live schedule. */
export function templateFromSheet(
  sheet: Sheet,
  name: string,
  description = "",
  now: Date = new Date(),
): ScheduleTemplate {
  const stripped = stripToStructure(sheet);
  return ScheduleTemplateSchema.parse({
    id: newId("scheduleTemplate"),
    name: name.trim(),
    description: description.trim(),
    savedAt: now.toISOString(),
    anchor: sheet.schedule.projectStart ?? sheet.schedule.dataDate ?? localToday(now),
    sheet: stripped,
  });
}

export interface InstantiateOptions {
  /** The new project start, `YYYY-MM-DD`. */
  start: DateStr;
  /** The new schedule's name. Defaults to the template's sheet name. */
  name?: string;
}

/**
 * Make a new schedule from a template's stripped sheet: fresh ids, the chosen start, every authored
 * date moved with it.
 *
 * ⚠⚠ **Row ids are RE-MINTED**, the way `insertFragnet` mints them for a fragnet's local ids. Two
 * schedules made from one template are two programmes; sharing row identity would let a paste, a
 * merge or a sync room treat a row on one job as the same row on the other.
 * Column and view ids are kept: they are referenced from views, rules, reports and dashboards, and
 * nothing joins two schedules by column.
 */
export function instantiateTemplate(template: { sheet: Sheet; anchor: string }, opts: InstantiateOptions): Sheet {
  if (!isDateStr(opts.start)) throw new Error(`Not a YYYY-MM-DD date: ${JSON.stringify(opts.start)}`);
  const source = SheetSchema.parse(JSON.parse(JSON.stringify(template.sheet)));
  const anchor = isDateStr(template.anchor) ? template.anchor : opts.start;
  const days = toDayIndex(opts.start) - toDayIndex(anchor);

  const ids = new Map<string, RowId>(source.rows.map((r) => [r.id, newId("row")]));
  const sheetId = newId("sheet");
  const dateColumns = new Set<string>(source.columns.filter((c) => c.type === "date").map((c) => c.id));
  const predecessorColumns = new Set<string>(source.columns.filter((c) => c.type === "predecessors").map((c) => c.id));

  const rows: Row[] = source.rows.map((r) => {
    const cells: Row["cells"] = {};
    for (const [col, value] of Object.entries(r.cells)) {
      if (predecessorColumns.has(col) && Array.isArray(value)) {
        // A link to a row that is not in the template is dropped rather than left pointing nowhere.
        cells[col] = value.flatMap((v) => {
          const link = decodeLink(String(v));
          const from = link ? ids.get(link.from) : undefined;
          return link && from ? [encodeLink({ ...link, from })] : [];
        });
      } else if (dateColumns.has(col)) {
        cells[col] = shiftDate(value, days) as Row["cells"][string];
      } else {
        cells[col] = value;
      }
    }
    return {
      id: ids.get(r.id)!,
      parentId: r.parentId === null ? null : (ids.get(r.parentId) ?? null),
      order: r.order,
      cells,
    };
  });

  const barOverrides = Object.fromEntries(
    Object.entries(source.barOverrides).flatMap(([rowId, fmt]) => {
      const to = ids.get(rowId);
      return to ? [[to, fmt]] : [];
    }),
  );

  const sheet: Sheet = {
    ...source,
    id: sheetId,
    name: opts.name?.trim() || source.name,
    rows,
    barOverrides,
    schedule: { ...source.schedule, projectStart: opts.start, dataDate: null, primaryBaselineId: null },
    views: source.views.map((v) => ({ ...v, sheetId })),
    periodBands: source.periodBands.map((b) => ({
      ...b,
      from: shiftDate(b.from, days) as string,
      to: shiftDate(b.to, days) as string,
    })),
    roomId: "",
  };
  return reconcileSystemColumns(SheetSchema.parse(sheet));
}

/** One bad entry costs that entry, never the file — `outputStore`'s rule. */
export function parseTemplates(raw: string | null): ScheduleTemplate[] {
  if (!raw) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const out: ScheduleTemplate[] = [];
  for (const entry of value) {
    const parsed = ScheduleTemplateSchema.safeParse(entry);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}
