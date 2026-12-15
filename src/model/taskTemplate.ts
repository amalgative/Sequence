/**
 * **Task templates** (2026-10-18) — a saved group of linked rows ("Pour a slab": formwork → rebar →
 * pour → cure → strip) with their durations, links, resources, values and formatting, dropped into
 * any schedule. Pure: the store commits an insert in one step, the workspace store keeps the list.
 *
 * ## What is saved, and why the rules are Duplicate's
 *
 * Saving a task template IS a duplicate whose copies are kept for later instead of placed — so the
 * capture runs `planDuplicate` itself, with local keys for ids. That gives it Duplicate's rules for
 * free and keeps them one answer: a selected summary brings its whole subtree; links between saved
 * rows are kept and links to rows outside are left off (both directions, and counted); progress is
 * cleared — the SAME list a schedule template empties; values, formatting and resources are carried;
 * baselines, comments, attachments, locks and Build quantity links are not.
 *
 * ## Why it is not stored as rows and column ids
 *
 * A template is dropped into a DIFFERENT schedule, whose column ids are its own. So every value is
 * kept against a column DESCRIPTION — the name column, a system column by its system key, any other
 * column by name and type — and matched on insert. A value whose column the receiving schedule does
 * not have is left out and NAMED, never written into a column that happens to share an id.
 *
 * Resources are kept by NAME as well as id. The pool is per workspace and a template file travels
 * between machines, so on insert a resource is re-linked by name (then by id, for one renamed in this
 * workspace since), and a resource the pool does not have is left off and named in the notice.
 *
 * ## Dates
 *
 * The rows' dates are driven by their links. Dated values the template carries — a constraint date,
 * a deadline, a manual start — move with the block: the template remembers the earliest start of the
 * rows it was made from (`anchor`), and on insert every date moves by the days between that and the
 * chosen start (or, with none chosen, the date an unlinked task would start on: the data date, else
 * the project start). An optional "start no earlier than" date pins every FIRST task — a task with no
 * link into it from inside the template — with that constraint, unless the template gave it one.
 *
 * ⚠ Rows are minted fresh on every insert, so the same template dropped in twice is two independent
 * blocks — the same reasoning as `insertFragnet` and `instantiateTemplate`.
 *
 * ## Recurring tasks (0.6.5)
 *
 * A recurring task saved with ALL of its occurrences keeps its pattern (`recurrences`, by row key) —
 * Duplicate's rule, so the planner decides it. On insert the pattern moves with the block: it starts
 * from the first occurrence's moved date, an end date moves the same days, and the occurrences are
 * then re-dated from the pattern itself (`planEditRecurrence`, the edit's own rule) so a weekly
 * Tuesday meeting lands on Tuesdays and on THIS schedule's working days, not on whatever weekday the
 * shift made of them. A pattern that cannot repeat from the new start leaves its occurrences as
 * ordinary tasks on their moved dates, and the notice says why. Occurrences saved without their task
 * are ordinary tasks from the start.
 *
 * ⚠ The file version is 2 only for a template that carries a pattern: version 1's schema is strict,
 * so a build that reads only version 1 would call such a file damaged rather than newer. Every other
 * template is still written as version 1, byte for byte as before, and version 1 files still read.
 */

import { z } from "zod";
import { idSchema, newId } from "./ids";
import { CellValueSchema, type CellValue, type Row } from "./row";
import { RowFormatSchema, type RowFormat } from "./formatting";
import { UNIT_KINDS, type Assignment } from "./assignment";
import { findSystemColumn, isDerivedColumn, type Column, type ScheduleSystemColumn } from "./column";
import { applyDuplicate, planDuplicate, recurringCopySentence, type DuplicatePlan } from "./duplicateRows";
import { decodeLink, encodeLink } from "./predecessorCell";
import { PROGRESS_SYSTEM_COLUMNS, isDateStr, shiftDate } from "./scheduleTemplate";
import { initialOrders, ordersBetween } from "./order";
import { toDayIndex } from "./dates";
import type { Resource } from "./resource";
import type { Sheet } from "./sheet";
import { RecurrenceSchema, planEditRecurrence, type Recurrence } from "./recurrence";
import type { RowId } from "./ids";

/** One column a template's values were typed into — matched by description on insert, never by id. */
export const TaskTemplateColumnSchema = z
  .object({
    key: z.string().min(1),
    name: z.string(),
    type: z.string(),
    /** The system key (`duration`, `constraintDate`…), or null for a column a person added. */
    system: z.string().nullable().default(null),
    /** The schedule's first column — the task name, whatever it is called. */
    isName: z.boolean().default(false),
  })
  .strict();
export type TaskTemplateColumn = z.infer<typeof TaskTemplateColumnSchema>;

/** A resource on a template row — kept by name, so it can be found again in another pool. */
export const TaskTemplateResourceSchema = z
  .object({
    resource: z.string().default(""),
    resourceId: z.string().default(""),
    units: z.number().nonnegative().default(100),
    unitKind: z.enum(UNIT_KINDS).default("percent"),
    rateName: z.string().default("standard"),
    driving: z.boolean().default(true),
  })
  .strict();
export type TaskTemplateResource = z.infer<typeof TaskTemplateResourceSchema>;

export const TaskTemplateRowSchema = z
  .object({
    /** Unique within the template; means nothing outside it. */
    key: z.string().min(1),
    /** Another row of THIS template, or null for a row at the top of the block. */
    parent: z.string().nullable().default(null),
    /** Values by template column key. */
    cells: z.record(CellValueSchema).default({}),
    /** Links INTO this row from other rows of the template, `<key>:<type>:<lag>`. */
    links: z.array(z.string()).default([]),
    format: RowFormatSchema.optional(),
    resources: z.array(TaskTemplateResourceSchema).default([]),
  })
  .strict();
export type TaskTemplateRow = z.infer<typeof TaskTemplateRowSchema>;

/** A recurring task in a template: its pattern, its row's key and its occurrences' keys, in date order. */
export const TaskTemplateRecurrenceSchema = RecurrenceSchema.extend({
  /** The recurring task's row key. */
  task: z.string().min(1),
}).strict();
export type TaskTemplateRecurrence = z.infer<typeof TaskTemplateRecurrenceSchema>;

export const TaskTemplateSchema = z
  .object({
    id: idSchema("taskTemplate"),
    name: z.string().min(1),
    description: z.string().default(""),
    savedAt: z.string(),
    /** The earliest start of the rows it was made from — what dated values move relative to. */
    anchor: z.string().nullable().default(null),
    columns: z.array(TaskTemplateColumnSchema).default([]),
    rows: z.array(TaskTemplateRowSchema).min(1),
    /**
     * Recurring tasks saved whole (0.6.5). ⚠ OPTIONAL, never defaulted: a template without one must
     * not gain the key, or a version-1 reader — whose schema is strict — would refuse the file.
     */
    recurrences: z.array(TaskTemplateRecurrenceSchema).min(1).optional(),
  })
  .strict()
  .superRefine((t, ctx) => {
    // ⚠ A parent must come BEFORE its children: the rows are kept in outline order, and a parent
    // that is missing or later would make a block whose outline cannot be rebuilt.
    const seen = new Set<string>();
    for (const r of t.rows) {
      if (seen.has(r.key)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `two rows share the key ${r.key}` });
      if (r.parent !== null && !seen.has(r.parent)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `row ${r.key} sits under ${r.parent}, which does not come before it` });
      }
      seen.add(r.key);
    }
    // ⚠ A pattern must name its own rows: the task, and occurrences directly under it.
    const parentOf = new Map(t.rows.map((r) => [r.key, r.parent]));
    for (const rec of t.recurrences ?? []) {
      if (!parentOf.has(rec.task)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `a recurring task names row ${rec.task}, which it does not have` });
      for (const o of rec.occurrences) {
        if (parentOf.get(o) !== rec.task) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `occurrence ${o} is not a row under its recurring task ${rec.task}` });
        }
      }
    }
  });
export type TaskTemplate = z.infer<typeof TaskTemplateSchema>;

/** What a saved task template keeps, in plain words — shown in the dialog and returned by the action. */
export const TASK_KEPT: readonly string[] = [
  "the selected rows, and every row under a selected summary",
  "names, durations, notes and every other value typed into a row",
  "links between the saved rows, with their types and lags",
  "constraints, deadlines and manual dates (moved with the start)",
  "row and bar formatting",
  "resources, found again by name when the template is used",
  "how a recurring task repeats, when all of its occurrences are saved with it",
];

/** What a saved task template leaves out, in plain words. */
export const TASK_LEFT_OUT: readonly string[] = [
  "links to rows that were not saved",
  "progress: actual starts and finishes, remaining durations, every % complete, actual cost",
  "baselines, comments and attachments",
  "cost-code splits, Build quantity links and locks",
  "the pattern of occurrences saved without their recurring task — they are saved as ordinary tasks",
];

/** System columns whose cells are never saved: links travel as `links`, the rest are not values a person typed. */
const NOT_SAVED: ReadonlySet<string> = new Set<ScheduleSystemColumn>([
  "predecessors",
  "successors",
  "resourceAssignment",
  ...PROGRESS_SYSTEM_COLUMNS,
]);

const isEmpty = (v: CellValue | undefined): boolean =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

/** What saving took, for the sentence a person reads. */
export interface TaskTemplateCapture {
  template: TaskTemplate;
  plan: DuplicatePlan;
}

/**
 * Capture `rowIds` (a summary brings its subtree) as a task template.
 *
 * `starts` gives each row's computed start, for the anchor. `null` when none of the rows is on the
 * sheet.
 */
export function captureTaskTemplate(
  sheet: Sheet,
  rowIds: readonly string[],
  opts: {
    name: string;
    description?: string;
    pool: readonly Resource[];
    starts?: (rowId: string) => string | undefined;
    now?: Date;
  },
): TaskTemplateCapture | null {
  let n = 0;
  // ⚠ Duplicate's own planner, with local keys for ids — see the header.
  const plan = planDuplicate(sheet, rowIds, { row: () => `t${++n}`, assignment: () => "unused" });
  if (!plan) return null;
  const original = new Map<string, string>([...plan.copyOf].map(([from, key]) => [key, from]));
  const keys = new Set<string>(plan.rows.map((r) => r.id as string));
  const byId = new Map<string, Column>(sheet.columns.map((c) => [c.id as string, c]));
  const nameCol = sheet.columns[0]?.id as string | undefined;
  const predCol = findSystemColumn(sheet.columns, "predecessors");

  const columns: TaskTemplateColumn[] = [];
  const keyOf = new Map<string, string>();
  const columnKey = (col: Column): string => {
    const id = col.id as string;
    let key = keyOf.get(id);
    if (key === undefined) {
      key = `c${columns.length + 1}`;
      keyOf.set(id, key);
      columns.push({ key, name: col.name, type: col.type, system: col.system ?? null, isName: id === nameCol });
    }
    return key;
  };

  const rows: TaskTemplateRow[] = plan.rows.map((r) => {
    const key = r.id as string;
    const cells: Record<string, CellValue> = {};
    for (const [colId, value] of Object.entries(r.cells)) {
      const col = byId.get(colId);
      if (!col || isEmpty(value)) continue;
      if (col.system && (NOT_SAVED.has(col.system) || isDerivedColumn(col))) continue;
      cells[columnKey(col)] = value;
    }
    const links = predCol && Array.isArray(r.cells[predCol.id]) ? (r.cells[predCol.id] as string[]).slice() : [];
    const resources = (plan.assignments[key] ?? []).map((a) => ({
      resource: opts.pool.find((p) => p.id === a.resourceId)?.name ?? "",
      resourceId: a.resourceId,
      units: a.units,
      unitKind: a.unitKind,
      rateName: a.rateName,
      driving: a.driving,
    }));
    const format = plan.barOverrides[key];
    return {
      key,
      parent: r.parentId !== null && keys.has(r.parentId) ? r.parentId : null,
      cells,
      links,
      ...(format ? { format: { ...format } } : {}),
      resources,
    };
  });

  // The anchor: the earliest computed start, or failing that the earliest date the rows carry.
  let anchor: string | null = null;
  const consider = (d: unknown) => {
    const day = typeof d === "string" ? d.slice(0, 10) : "";
    if (isDateStr(day) && (anchor === null || day < anchor)) anchor = day;
  };
  for (const key of keys) consider(opts.starts?.(original.get(key)!));
  if (anchor === null) {
    const dated = new Set(columns.filter((c) => c.type === "date").map((c) => c.key));
    for (const r of rows) for (const [k, v] of Object.entries(r.cells)) if (dated.has(k)) consider(v);
  }

  // Recurring tasks saved whole — the planner's decision, under the rows' local keys.
  const recurrences = Object.entries(plan.recurrences).map(([task, rec]) => ({ task, ...rec }));

  const template = TaskTemplateSchema.parse({
    id: newId("taskTemplate"),
    name: opts.name.trim(),
    description: (opts.description ?? "").trim(),
    savedAt: (opts.now ?? new Date()).toISOString(),
    anchor,
    columns,
    rows,
    ...(recurrences.length > 0 ? { recurrences } : {}),
  });
  return { template, plan };
}

/** Everything an insert will write, and what it could not. */
export interface TaskTemplateInsertPlan {
  /** The new rows, in outline order, ready to splice in at `insertAt`. */
  rows: Row[];
  insertAt: number;
  assignments: Record<string, Assignment[]>;
  costAllocations: Record<string, never[]>;
  barOverrides: Record<string, RowFormat>;
  /** Rows that have rows under them in the block. */
  summaries: number;
  /** Links recreated between the new rows. */
  linksMade: number;
  /** Links in the template that named a row it does not contain (a hand-edited file) — left off. */
  linksBroken: number;
  /** Assignments made, re-linked to this workspace's pool. */
  resourcesLinked: number;
  /** Resource names the pool does not have, so nothing was assigned for them. */
  missingResources: string[];
  /** Names of the template's columns this schedule has no match for — their values were left out. */
  columnsMissing: string[];
  /** Days every dated value moved. */
  shiftDays: number;
  /** The "start no earlier than" date given, or null. */
  startNoEarlierThan: string | null;
  /** First tasks that took that constraint. */
  constrained: number;
  /** Recurring tasks inserted as recurring tasks — the new summary id → its pattern. */
  recurrences: Record<string, Recurrence>;
  /** Each of those by name, with the day its pattern now starts. */
  recurring: { name: string; start: string }[];
  /** Recurring tasks whose pattern could not repeat from the new start — inserted as ordinary tasks. */
  recurringNotKept: { name: string; reason: string }[];
  /** Links into an occurrence the new dates had no room for — left off with it. */
  occurrenceLinksDropped: number;
}

/** The receiving schedule's column for a template column, or undefined when it has none. */
function matchColumn(sheet: Sheet, col: TaskTemplateColumn): Column | undefined {
  if (col.isName) return sheet.columns[0];
  if (col.system) return findSystemColumn(sheet.columns, col.system as ScheduleSystemColumn);
  const name = col.name.trim().toLowerCase();
  return sheet.columns.find((c) => !c.system && c.type === col.type && c.name.trim().toLowerCase() === name);
}

/** The template's rows in outline order: each parent, then everything under it. */
function outlineOrder(rows: readonly TaskTemplateRow[]): TaskTemplateRow[] {
  const kids = new Map<string | null, TaskTemplateRow[]>();
  const keys = new Set(rows.map((r) => r.key));
  for (const r of rows) {
    const p = r.parent !== null && keys.has(r.parent) ? r.parent : null;
    const list = kids.get(p);
    if (list) list.push(r);
    else kids.set(p, [r]);
  }
  const out: TaskTemplateRow[] = [];
  const walk = (p: string | null) => {
    for (const r of kids.get(p) ?? []) {
      out.push(r);
      walk(r.key);
    }
  };
  walk(null);
  return out;
}

/**
 * Plan dropping `template` into `sheet`: below `below`'s subtree at its level, or at the end of the
 * schedule when `below` is null or not on the sheet.
 */
export function planTaskTemplateInsert(
  sheet: Sheet,
  template: TaskTemplate,
  opts: {
    below?: string | null;
    start?: string | null;
    pool: readonly Resource[];
    mint: { row: () => string; assignment: () => string };
  },
): TaskTemplateInsertPlan {
  const rows = outlineOrder(template.rows);
  const ids = new Map<string, string>(rows.map((r) => [r.key, opts.mint.row()]));
  const keyed = new Map<string, TaskTemplateRow>(rows.map((r) => [r.key, r]));
  const parentOf = (r: TaskTemplateRow): string | null => (r.parent !== null && keyed.has(r.parent) ? r.parent : null);
  const hasKids = new Set<string>(rows.flatMap((r) => (parentOf(r) === null ? [] : [parentOf(r)!])));

  // ── Where it goes ────────────────────────────────────────────────────────────────────────────
  const at = opts.below ? sheet.rows.findIndex((r) => r.id === opts.below) : -1;
  let parentId: string | null = null;
  let insertAt = sheet.rows.length;
  let before: string | null = null;
  let after: string | null = null;
  if (at >= 0) {
    const anchorRow = sheet.rows[at]!;
    parentId = anchorRow.parentId;
    // Below the anchor's whole subtree — rows are stored depth-first, so it is the run after it
    // whose rows all descend from it.
    const inside = new Set<string>([anchorRow.id as string]);
    insertAt = at + 1;
    while (insertAt < sheet.rows.length && sheet.rows[insertAt]!.parentId !== null && inside.has(sheet.rows[insertAt]!.parentId!)) {
      inside.add(sheet.rows[insertAt]!.id as string);
      insertAt++;
    }
    before = anchorRow.order;
    for (const s of sheet.rows) {
      if (s.parentId !== parentId || s.id === anchorRow.id || s.order <= anchorRow.order) continue;
      if (after === null || s.order < after) after = s.order;
    }
  } else {
    for (const s of sheet.rows) if (s.parentId === null && (before === null || s.order > before)) before = s.order;
  }
  const tops = rows.filter((r) => parentOf(r) === null);
  const topKeys = ordersBetween(before, after, tops.length);
  const orderOf = new Map<string, string>(tops.map((r, i) => [r.key, topKeys[i]!]));
  const byParent = new Map<string, TaskTemplateRow[]>();
  for (const r of rows) {
    const p = parentOf(r);
    if (p === null) continue;
    const list = byParent.get(p);
    if (list) list.push(r);
    else byParent.set(p, [r]);
  }
  for (const list of byParent.values()) {
    const keys = initialOrders(list.length);
    list.forEach((r, i) => orderOf.set(r.key, keys[i]!));
  }

  // ── Columns ──────────────────────────────────────────────────────────────────────────────────
  const target = new Map<string, Column>();
  const columnsMissing: string[] = [];
  const used = new Set(rows.flatMap((r) => Object.keys(r.cells)));
  for (const col of template.columns) {
    const to = matchColumn(sheet, col);
    const writable = to && !isDerivedColumn(to) && !(to.system && NOT_SAVED.has(to.system));
    if (writable) target.set(col.key, to);
    else if (used.has(col.key)) columnsMissing.push(col.name);
  }
  const predCol = findSystemColumn(sheet.columns, "predecessors");
  const constraintCol = findSystemColumn(sheet.columns, "constraint");
  const constraintDateCol = findSystemColumn(sheet.columns, "constraintDate");

  // ── Dates ────────────────────────────────────────────────────────────────────────────────────
  const start = opts.start && isDateStr(opts.start) ? opts.start : null;
  const base = start ?? sheet.schedule.dataDate ?? sheet.schedule.projectStart ?? null;
  const shiftDays = template.anchor && isDateStr(template.anchor) && base && isDateStr(base) ? toDayIndex(base) - toDayIndex(template.anchor) : 0;

  // ── Rows ─────────────────────────────────────────────────────────────────────────────────────
  let linksMade = 0;
  let linksBroken = 0;
  const linkedIn = new Set<string>();
  const out: Row[] = rows.map((r) => {
    const cells: Record<string, CellValue> = {};
    for (const [key, value] of Object.entries(r.cells)) {
      const col = target.get(key);
      if (!col) continue;
      cells[col.id] = col.type === "date" ? (shiftDate(value, shiftDays) as CellValue) : value;
    }
    const links: string[] = [];
    for (const raw of r.links) {
      const link = decodeLink(raw);
      const from = link ? ids.get(link.from) : undefined;
      if (!link || from === undefined || from === ids.get(r.key)) {
        linksBroken++;
        continue;
      }
      links.push(encodeLink({ ...link, from }));
    }
    if (links.length && predCol) {
      cells[predCol.id] = links;
      linksMade += links.length;
      linkedIn.add(r.key);
    } else if (links.length) {
      linksBroken += links.length;
    }
    const parent = parentOf(r);
    return {
      id: ids.get(r.key)!,
      parentId: parent === null ? parentId : ids.get(parent)!,
      order: orderOf.get(r.key)!,
      cells,
    } as Row;
  });

  // ── "Start no earlier than" on every first task ──────────────────────────────────────────────
  let constrained = 0;
  if (start && constraintCol && constraintDateCol) {
    const driven = (key: string): boolean => {
      for (let k: string | null = key; k !== null; k = parentOf(keyed.get(k)!)) if (linkedIn.has(k)) return true;
      return false;
    };
    rows.forEach((r, i) => {
      if (hasKids.has(r.key) || driven(r.key)) return;
      const cells = out[i]!.cells as Record<string, CellValue>;
      const own = cells[constraintCol.id];
      if (!isEmpty(own) && own !== "asap") return;
      cells[constraintCol.id] = "startNoEarlierThan";
      cells[constraintDateCol.id] = start;
      constrained++;
    });
  }

  // ── Resources and formatting ─────────────────────────────────────────────────────────────────
  const assignments: Record<string, Assignment[]> = {};
  const barOverrides: Record<string, RowFormat> = {};
  const missing: string[] = [];
  let resourcesLinked = 0;
  for (const r of rows) {
    const id = ids.get(r.key)!;
    for (const want of r.resources) {
      const name = want.resource.trim().toLowerCase();
      const found =
        (name ? opts.pool.find((p) => p.name.trim().toLowerCase() === name) : undefined) ??
        (want.resourceId ? opts.pool.find((p) => p.id === want.resourceId) : undefined);
      if (!found) {
        const label = want.resource.trim() || "a resource with no name";
        if (!missing.includes(label)) missing.push(label);
        continue;
      }
      (assignments[id] ??= []).push({
        id: opts.mint.assignment() as Assignment["id"],
        resourceId: found.id,
        units: want.units,
        unitKind: want.unitKind,
        rateName: want.rateName,
        driving: want.driving,
        from: null,
        to: null,
      } as Assignment);
      resourcesLinked++;
    }
    if (r.format) barOverrides[id] = { ...r.format };
  }

  // ── Recurring tasks (the header's rule) ─────────────────────────────────────────────────────
  const series = recurringInsert(sheet, template, { rows: out, insertAt, assignments, barOverrides }, ids, shiftDays, opts.mint);

  return {
    rows: series.rows,
    insertAt,
    assignments: series.assignments,
    costAllocations: {},
    barOverrides: series.barOverrides,
    summaries: hasKids.size,
    linksMade: linksMade - series.occurrenceLinksDropped,
    linksBroken,
    resourcesLinked,
    missingResources: missing,
    columnsMissing,
    shiftDays,
    startNoEarlierThan: start,
    constrained,
    recurrences: series.recurrences,
    recurring: series.recurring,
    recurringNotKept: series.recurringNotKept,
    occurrenceLinksDropped: series.occurrenceLinksDropped,
  };
}

/**
 * The template's recurring tasks dropped in as recurring tasks — the header's rule. Takes the block
 * as planned and returns it with the occurrences re-dated from each moved pattern.
 *
 * ⚠ Worked on the receiving sheet with the block in place, so the working days are the ones the
 * summary's own calendar (or this project's) gives, exactly as an edit of the pattern would see them.
 * The edit only ever adds and removes rows inside the task's own subtree, so the block stays one run
 * starting at `insertAt`.
 */
function recurringInsert(
  sheet: Sheet,
  template: TaskTemplate,
  block: { rows: Row[]; insertAt: number; assignments: Record<string, Assignment[]>; barOverrides: Record<string, RowFormat> },
  ids: ReadonlyMap<string, string>,
  shiftDays: number,
  mint: { row: () => string },
): Pick<TaskTemplateInsertPlan, "rows" | "assignments" | "barOverrides" | "recurrences" | "recurring" | "recurringNotKept" | "occurrenceLinksDropped"> {
  const none = { ...block, recurrences: {}, recurring: [], recurringNotKept: [], occurrenceLinksDropped: 0 };
  if (!template.recurrences?.length) return none;
  const nameKey = template.columns.find((c) => c.isName)?.key;
  const dateKey = template.columns.find((c) => c.system === "constraintDate")?.key;
  const keyed = new Map(template.rows.map((r) => [r.key, r]));
  const nameOf = (key: string) => {
    const v = nameKey ? keyed.get(key)?.cells[nameKey] : undefined;
    return typeof v === "string" && v.trim() ? v.trim() : "A recurring task";
  };

  let working: Sheet = applyDuplicate(sheet, { ...block, costAllocations: {} });
  const recurrences: Record<string, Recurrence> = {};
  const recurring: { name: string; start: string }[] = [];
  const recurringNotKept: { name: string; reason: string }[] = [];
  for (const tr of template.recurrences) {
    const { task, occurrences, ...pattern } = tr;
    const summaryId = ids.get(task)!;
    // ⚠ From the first occurrence's MOVED date, not the old start moved: a pattern's start may sit
    // before its first occurrence, and moved on its own it could put an occurrence before the block.
    const dates = occurrences
      .map((k) => (dateKey ? keyed.get(k)?.cells[dateKey] : undefined))
      .filter((d): d is string => typeof d === "string" && isDateStr(d))
      .sort();
    const startFrom = dates[0] && dates[0] > pattern.start ? dates[0] : pattern.start;
    const moved = {
      ...pattern,
      start: shiftDate(startFrom, shiftDays) as string,
      until: pattern.until === null ? null : (shiftDate(pattern.until, shiftDays) as string),
    };
    const listed: Sheet = {
      ...working,
      recurrences: { ...(working.recurrences ?? {}), [summaryId]: { ...moved, occurrences: occurrences.map((k) => ids.get(k)!) } },
    };
    const edit = planEditRecurrence(listed, summaryId, moved, { row: () => mint.row() as RowId });
    if ("error" in edit) {
      recurringNotKept.push({ name: nameOf(task), reason: edit.error });
      continue;
    }
    working = edit.sheet;
    recurrences[summaryId] = working.recurrences[summaryId]!;
    recurring.push({ name: nameOf(task), start: moved.start });
  }

  const added = working.rows.length - sheet.rows.length;
  const rows = working.rows.slice(block.insertAt, block.insertAt + added);
  // An occurrence the moved pattern had no date for is gone — and so is anything that pointed at it.
  const kept = new Set(rows.map((r) => r.id as string));
  const gone = new Set(block.rows.map((r) => r.id as string).filter((id) => !kept.has(id)));
  let occurrenceLinksDropped = 0;
  const predCol = findSystemColumn(sheet.columns, "predecessors");
  const cleaned =
    gone.size === 0 || !predCol
      ? rows
      : rows.map((r) => {
          const links = r.cells[predCol.id];
          if (!Array.isArray(links)) return r;
          const left = (links as string[]).filter((raw) => !gone.has(decodeLink(String(raw))?.from ?? ""));
          if (left.length === links.length) return r;
          occurrenceLinksDropped += links.length - left.length;
          const cells = { ...r.cells };
          if (left.length) cells[predCol.id] = left;
          else delete cells[predCol.id];
          return { ...r, cells };
        });
  const keep = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([id]) => !gone.has(id)));
  return {
    rows: cleaned,
    assignments: keep(block.assignments),
    barOverrides: keep(block.barOverrides),
    recurrences,
    recurring,
    recurringNotKept,
    occurrenceLinksDropped,
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const andList = (items: readonly string[]) =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/** What the notice says after a save — "Saved “Pour a slab” as a task template: 5 tasks and 4 links." */
export function captureSentence(c: TaskTemplateCapture): string {
  const { plan, template } = c;
  const noun = plan.summaries + plan.pulledInSummaries > 0 ? "row" : "task";
  let s = `Saved “${template.name}” as a task template: ${plural(plan.rows.length, noun)}`;
  if (plan.linksKept > 0) s += ` and ${plural(plan.linksKept, "link")}`;
  if (plan.linksDropped > 0) {
    s += `; ${plural(plan.linksDropped, "link")} to rows outside ${plan.linksDropped === 1 ? "was" : "were"} left out`;
  }
  s += ".";
  if (plan.progressReset > 0) s += " Progress was not saved.";
  s += recurringCopySentence(plan, "template");
  return s;
}

/** What the notice says after an insert. */
export function insertSentence(name: string, p: TaskTemplateInsertPlan): string {
  const noun = p.summaries > 0 ? "row" : "task";
  let s = `Inserted “${name}”: ${plural(p.rows.length, noun)}`;
  if (p.linksMade > 0) s += ` and ${plural(p.linksMade, "link")}`;
  s += ".";
  if (p.startNoEarlierThan && p.constrained > 0) {
    s += p.constrained === 1 ? ` The first task starts no earlier than ${p.startNoEarlierThan}.` : ` The ${p.constrained} first tasks start no earlier than ${p.startNoEarlierThan}.`;
  }
  if (p.missingResources.length > 0) s += ` Not in the resource pool, so not assigned: ${andList(p.missingResources)}.`;
  if (p.columnsMissing.length > 0) {
    s += ` This schedule has no ${andList(p.columnsMissing)} column${p.columnsMissing.length === 1 ? "" : "s"}, so ${p.columnsMissing.length === 1 ? "its values were" : "their values were"} left out.`;
  }
  if (p.linksBroken > 0) s += ` ${plural(p.linksBroken, "link")} named a row the template does not have and ${p.linksBroken === 1 ? "was" : "were"} left off.`;
  for (const r of p.recurring) s += ` “${r.name}” repeats as it did when saved, from ${r.start}.`;
  for (const r of p.recurringNotKept) s += ` “${r.name}” cannot repeat from its new start (${r.reason.replace(/[.]$/, "")}), so its occurrences were inserted as ordinary tasks.`;
  if (p.occurrenceLinksDropped > 0) {
    s += ` ${plural(p.occurrenceLinksDropped, "link")} into an occurrence the new dates had no room for ${p.occurrenceLinksDropped === 1 ? "was" : "were"} left off with it.`;
  }
  return s;
}

// ── Files ──────────────────────────────────────────────────────────────────────────────────────

/** What a task template file says it is, so a stray JSON file is refused by name. */
export const TASK_TEMPLATE_FILE_KIND = "amalgative-sequence-task-template";
/**
 * The newest file version this build writes and reads. ⚠ 2 is written only for a template carrying a
 * recurring task (the header says why); every other template is written as version 1.
 */
export const TASK_TEMPLATE_FILE_VERSION = 2;
export const TASK_TEMPLATE_EXTENSION = "amtask";

/** The file a template is exported as. */
export function taskTemplateFileText(template: TaskTemplate): string {
  const version = template.recurrences?.length ? TASK_TEMPLATE_FILE_VERSION : 1;
  return JSON.stringify({ kind: TASK_TEMPLATE_FILE_KIND, version, template }, null, 2) + "\n";
}

/** A file name for the export — the template's name, made safe for a file system. */
export function taskTemplateFileName(template: Pick<TaskTemplate, "name">): string {
  const base = template.name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim() || "Task template";
  return `${base}.${TASK_TEMPLATE_EXTENSION}`;
}

/** Read an exported file. The template keeps the id it was saved with; the caller decides whether to re-mint it. */
export function readTaskTemplateFile(text: string): { template: TaskTemplate } | { error: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { error: "This file is not a task template: it is not readable as one." };
  }
  const doc = value as { kind?: unknown; version?: unknown; template?: unknown } | null;
  if (!doc || typeof doc !== "object" || doc.kind !== TASK_TEMPLATE_FILE_KIND) {
    return { error: "This file is not a task template." };
  }
  if (typeof doc.version !== "number" || doc.version > TASK_TEMPLATE_FILE_VERSION) {
    return { error: "This task template was made by a newer version of the app. Update to use it." };
  }
  const parsed = TaskTemplateSchema.safeParse(doc.template);
  if (!parsed.success) return { error: `This task template file is damaged: ${parsed.error.issues[0]?.message ?? "it does not read"}.` };
  return { template: parsed.data };
}

/** The stored list — one bad entry costs that entry, never the list (`parseTemplates`' rule). */
export function parseTaskTemplates(raw: string | null): TaskTemplate[] {
  if (!raw) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const out: TaskTemplate[] = [];
  for (const entry of value) {
    const parsed = TaskTemplateSchema.safeParse(entry);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

/** A name not already in `taken` — "Pour a slab", then "Pour a slab (2)". */
export function freeName(name: string, taken: readonly string[]): string {
  const lower = new Set(taken.map((t) => t.trim().toLowerCase()));
  if (!lower.has(name.trim().toLowerCase())) return name.trim();
  for (let i = 2; ; i++) {
    const next = `${name.trim()} (${i})`;
    if (!lower.has(next.toLowerCase())) return next;
  }
}
