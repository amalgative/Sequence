/**
 * **Duplicate rows** — what a copy of some rows carries, where it goes, and what it leaves behind
 * (2026-10-07). Pure: the store commits the plan in one step (`sheetStore.duplicateRows`).
 *
 * ## The rules, and why each is the one chosen
 *
 * - **A selected summary brings its whole subtree.** A summary IS its children (§1.3); a copy of
 *   the heading alone would be a task with a summary's name.
 * - **ONE block, directly below the last selected row's subtree, at that row's level.** Every top
 *   row of the copy (a selected row whose parent was not copied) becomes a sibling of the last such
 *   row, in sheet order. For the usual selections — a run of siblings, or one summary — that is
 *   exactly "below what I picked". A selection spanning levels lands as one flat run of siblings,
 *   which is the price of one block over a copy beside each piece.
 * - **No " (copy)" suffix** — neither of the products people move from adds one. The copies are
 *   SELECTED instead, so they are obvious.
 * - **Links between copied rows are recreated between the copies; links to rows outside are left
 *   off**, both directions. Keeping an outside predecessor would have the original's driver drive
 *   two tasks, and keeping an outside successor would make it wait on two — either one silently
 *   moves dates nobody asked to move. The notice counts them.
 * - **Progress starts again.** Actual start and finish, remaining duration and every percent
 *   complete and the actual cost are cleared on the copies: the work they describe was done ONCE,
 *   by the original.
 * - **Values, formatting, assignments and cost-code splits are carried**; assignments get fresh
 *   ids. Cell formulas are copied as written — the formula language has no row references, only
 *   `@row` and hierarchy functions, so a copy evaluates against itself.
 * - **Not carried:** baselines (a baseline records what WAS planned, and the copy was not), comments
 *   and attachments (a conversation about one task), and Build quantity links (the quantity would be
 *   counted twice). The notice names the quantity links when there are any.
 * - **Locked rows can be duplicated** — copying reads them and writes nothing to them. **The copy is
 *   unlocked**: it is a new task, and a lock is a statement about the one that was locked.
 * - **A recurring task copied with all of its occurrences is a recurring task** (0.6.5): the copy
 *   repeats on the same pattern, its occurrence list naming the copies. Selecting the task brings
 *   every occurrence, since they are its subtree. **Occurrences copied without their task are
 *   ordinary tasks** — the pattern stays with the original — and the notice says so.
 */

import { readLinks, encodeLink, decodeLink } from "./predecessorCell";
import { encodeHammock, readHammock } from "./hammockCell";
import { findSystemColumn } from "./column";
/**
 * The progress a copy does not inherit — the SAME list a saved template empties, so "what counts as
 * progress" is one answer. ⚠ `percentCompleteDuration` is engine-owned and normally never stored,
 * but a cell an old file or an import left there would otherwise say "60%" on a fresh copy.
 */
import { PROGRESS_SYSTEM_COLUMNS } from "./scheduleTemplate";
import { ordersBetween } from "./order";
import type { Assignment } from "./assignment";
import type { CostAllocation } from "./costCode";
import type { RowFormat } from "./formatting";
import type { Row, CellValue } from "./row";
import type { Sheet } from "./sheet";
import { occurrencesOf, recurringTaskReader, type Recurrence } from "./recurrence";


export interface DuplicatePlan {
  /** The new rows, in sheet order, ready to splice in at `insertAt`. */
  rows: Row[];
  /** Index in `sheet.rows` the block is inserted before. */
  insertAt: number;
  /** Original row id → its copy's id. */
  copyOf: Map<string, string>;
  /** How many rows the person picked (after dropping those already under a picked summary). */
  picked: number;
  /** Picked rows that are summaries — their subtrees came with them. */
  summaries: number;
  /** Rows that came along because they sit under a picked summary. */
  pulledIn: number;
  /** Of those, how many are themselves summaries — the notice says "rows" rather than "tasks". */
  pulledInSummaries: number;
  /** Links recreated between copies. */
  linksKept: number;
  /** Links to or from a row outside the copy, left off. */
  linksDropped: number;
  /** Originals that were locked; their copies are not. */
  locked: number;
  /** Copies whose progress was cleared because the original had some. */
  progressReset: number;
  /** Build quantity links that stayed with the originals. */
  quantityLinksLeft: number;
  assignments: Record<string, Assignment[]>;
  costAllocations: Record<string, CostAllocation[]>;
  barOverrides: Record<string, RowFormat>;
  /**
   * Recurring tasks copied whole — the copy's summary id → the pattern, its occurrence list naming
   * the copies. Empty when nothing copied repeats.
   */
  recurrences: Record<string, Recurrence>;
  /** Occurrences copied without their recurring task — ordinary tasks on the copy. */
  occurrencesAsTasks: number;
}

const empty = (v: CellValue | undefined): boolean =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

/**
 * Plan duplicating `rowIds` on `sheet`. `null` when none of them is on the sheet.
 * `mint` makes ids — `newId` in the app, a counter in tests.
 */
export function planDuplicate(
  sheet: Sheet,
  rowIds: readonly string[],
  mint: { row: () => string; assignment: () => string },
): DuplicatePlan | null {
  const rows = sheet.rows;
  const index = new Map<string, number>(rows.map((r, i) => [r.id as string, i]));
  const wanted = new Set(rowIds.filter((id) => index.has(id)));
  if (wanted.size === 0) return null;

  const kids = new Map<string, Row[]>();
  for (const r of rows) {
    if (r.parentId === null) continue;
    const list = kids.get(r.parentId);
    if (list) list.push(r);
    else kids.set(r.parentId, [r]);
  }

  // Every picked row and everything under it, in sheet order.
  const inCopy = new Set<string>();
  const add = (id: string) => {
    if (inCopy.has(id)) return;
    inCopy.add(id);
    for (const k of kids.get(id) ?? []) add(k.id as string);
  };
  for (const id of wanted) add(id);
  const source = rows.filter((r) => inCopy.has(r.id as string));

  // The block's top rows: those whose parent is not copied with them.
  const tops = source.filter((r) => r.parentId === null || !inCopy.has(r.parentId));
  const topAt = new Map<Row, number>(tops.map((r, i) => [r, i]));
  const last = tops[tops.length - 1]!;
  const picked = tops.length;
  const summaries = tops.filter((r) => (kids.get(r.id as string)?.length ?? 0) > 0).length;
  const pulled = source.filter((r) => !topAt.has(r));
  const pulledInSummaries = pulled.filter((r) => (kids.get(r.id as string)?.length ?? 0) > 0).length;

  // ⚠ Below the last top row's WHOLE subtree — everything after it in the copy is its own descendant,
  // because rows are stored depth-first.
  // ⚠ A loop, not `Math.max(...)`: spreading a long selection into arguments overflows the stack.
  let insertAt = 0;
  for (const r of source) insertAt = Math.max(insertAt, index.get(r.id as string)! + 1);

  // Keys for the top rows: a balanced run strictly between the last top row and its next sibling.
  let next: string | null = null;
  for (const s of rows) {
    if (s.parentId !== last.parentId || s.id === last.id || s.order <= last.order) continue;
    if (next === null || s.order < next) next = s.order;
  }
  const topKeys = ordersBetween(last.order, next, tops.length);

  const copyOf = new Map<string, string>(source.map((r) => [r.id as string, mint.row()]));

  const predCol = findSystemColumn(sheet.columns, "predecessors");
  const hammockCol = findSystemColumn(sheet.columns, "hammock");
  const progressCols = PROGRESS_SYSTEM_COLUMNS.map((k) => findSystemColumn(sheet.columns, k)).filter(
    (c): c is NonNullable<typeof c> => c !== undefined,
  );

  let linksKept = 0;
  let linksDropped = 0;
  let progressReset = 0;
  const out: Row[] = source.map((r) => {
    const cells: Record<string, CellValue> = { ...r.cells };
    if (hammockCol && cells[hammockCol.id] !== undefined) {
      const hr = readHammock(cells[hammockCol.id]);
      if (!("error" in hr) && hr.hammock) {
        const h = hr.hammock;
        cells[hammockCol.id] = encodeHammock({
          start: { ...h.start, rowId: copyOf.get(h.start.rowId) ?? h.start.rowId },
          finish: { ...h.finish, rowId: copyOf.get(h.finish.rowId) ?? h.finish.rowId },
          ...(h.fallback ? { fallback: h.fallback } : {}),
        });
      }
    }
    if (predCol && Array.isArray(cells[predCol.id])) {
      const kept: string[] = [];
      for (const raw of cells[predCol.id] as string[]) {
        const link = decodeLink(String(raw));
        // An entry that does not read as a link drives nothing; it is not carried.
        if (!link) continue;
        const to = copyOf.get(link.from);
        if (to === undefined) {
          linksDropped++;
          continue;
        }
        linksKept++;
        kept.push(encodeLink({ ...link, from: to }));
      }
      if (kept.length) cells[predCol.id] = kept;
      else delete cells[predCol.id];
    }
    let had = false;
    for (const c of progressCols) {
      if (!empty(cells[c.id])) had = true;
      delete cells[c.id];
    }
    if (had) progressReset++;
    const top = topAt.get(r);
    return {
      id: copyOf.get(r.id as string)!,
      parentId: top !== undefined ? last.parentId : copyOf.get(r.parentId as string)!,
      // ⚠ A copied child keeps its own key: its siblings are exactly the copies of its siblings,
      // so the original keys already order them, and none can collide with a row outside.
      order: top !== undefined ? topKeys[top]! : r.order,
      cells,
    } as Row;
  });

  // Outgoing links to rows outside: they live in the OUTSIDE row's cell, so they are not copied —
  // but the original has them and the copy does not, which the notice should say.
  if (predCol) {
    for (const r of rows) {
      if (inCopy.has(r.id as string)) continue;
      for (const l of readLinks(r.cells[predCol.id])) if (inCopy.has(l.from)) linksDropped++;
    }
  }

  const assignments: Record<string, Assignment[]> = {};
  const costAllocations: Record<string, CostAllocation[]> = {};
  const barOverrides: Record<string, RowFormat> = {};
  for (const r of source) {
    const id = r.id as string;
    const to = copyOf.get(id)!;
    const a = sheet.assignments?.[id];
    if (a?.length) assignments[to] = a.map((x) => ({ ...x, id: mint.assignment() }) as Assignment);
    const c = sheet.costAllocations?.[id];
    if (c?.length) costAllocations[to] = c.map((x) => ({ ...x }));
    const o = sheet.barOverrides?.[id];
    if (o) barOverrides[to] = { ...o };
  }

  /**
   * Recurring tasks (0.6.5): a series whose task AND every occurrence it still has are in the copy
   * stays a series. ⚠ The occurrences are read with `occurrencesOf`' rule — a listed row since deleted
   * or moved out from under the task is not one — and kept in the pattern's own (date) order.
   */
  const recurrences: Record<string, Recurrence> = {};
  for (const [summaryId, rec] of Object.entries(sheet.recurrences ?? {})) {
    const to = copyOf.get(summaryId);
    if (to === undefined) continue;
    const present = new Set(occurrencesOf(sheet, summaryId).map((o) => o.rowId));
    const listed = rec.occurrences.filter((id) => present.has(id));
    // ⚠ Every one IS in the copy: an occurrence sits under its task, and a copied row brings its
    // subtree. One with every occurrence deleted repeats nothing, so the copy is an ordinary row.
    if (listed.length === 0) continue;
    recurrences[to] = { ...rec, occurrences: listed.map((id) => copyOf.get(id)!) };
  }
  let occurrencesAsTasks = 0;
  // ⚠ Indexed once, not a scan of the rows per copied row (0.6.5 performance pass).
  const recurringTaskOf = recurringTaskReader(sheet);
  for (const r of source) {
    const series = recurringTaskOf(r.id as string);
    // ⚠ An occurrence whose task is in the copy is in a copied series (the task's list holds it, so
    // it is not empty); only one copied WITHOUT its task becomes an ordinary task. (A recurring task
    // is its own series, and is always in its own copy.)
    if (series !== null && !copyOf.has(series)) occurrencesAsTasks++;
  }

  const lockedSet = new Set(sheet.lockedRows ?? []);
  return {
    rows: out,
    insertAt,
    copyOf,
    picked,
    summaries,
    pulledIn: pulled.length,
    pulledInSummaries,
    linksKept,
    linksDropped,
    locked: source.filter((r) => lockedSet.has(r.id as string)).length,
    progressReset,
    quantityLinksLeft: (sheet.quantityBindings ?? []).filter((b) => inCopy.has(b.rowId)).length,
    assignments,
    costAllocations,
    barOverrides,
    recurrences,
    occurrencesAsTasks,
  };
}

/**
 * The plan applied to the sheet — the rows spliced in, the per-row records added.
 * ⚠ Takes only what it writes, so a task template's insert (`model/taskTemplate.ts`) is applied by
 * this same function rather than by a second copy of it.
 */
export function applyDuplicate(
  sheet: Sheet,
  plan: Pick<DuplicatePlan, "rows" | "insertAt" | "assignments" | "costAllocations" | "barOverrides"> &
    Partial<Pick<DuplicatePlan, "recurrences">>,
): Sheet {
  const rows = [...sheet.rows];
  rows.splice(plan.insertAt, 0, ...plan.rows);
  const hasAny = (o: Record<string, unknown>) => Object.keys(o).length > 0;
  return {
    ...sheet,
    rows,
    ...(hasAny(plan.assignments) ? { assignments: { ...sheet.assignments, ...plan.assignments } } : {}),
    ...(hasAny(plan.costAllocations) ? { costAllocations: { ...sheet.costAllocations, ...plan.costAllocations } } : {}),
    ...(hasAny(plan.barOverrides) ? { barOverrides: { ...sheet.barOverrides, ...plan.barOverrides } } : {}),
    ...(plan.recurrences && hasAny(plan.recurrences) ? { recurrences: { ...(sheet.recurrences ?? {}), ...plan.recurrences } } : {}),
  };
}

/**
 * What a copy did with recurring tasks, as sentences — shared by Duplicate's notice and a saved task
 * template's (`model/taskTemplate.ts`). Empty when nothing copied repeats.
 */
export function recurringCopySentence(p: Pick<DuplicatePlan, "recurrences" | "occurrencesAsTasks">, copy: "copy" | "template"): string {
  let s = "";
  const whole = Object.keys(p.recurrences).length;
  if (whole > 0) {
    if (copy === "copy") s += whole === 1 ? " The copy of the recurring task repeats as the original does." : ` The copies of the ${whole} recurring tasks repeat as the originals do.`;
    else s += whole === 1 ? " It keeps how its recurring task repeats." : ` It keeps how its ${whole} recurring tasks repeat.`;
  }
  const n = p.occurrencesAsTasks;
  if (n > 0) {
    const verb = copy === "copy" ? "copied" : "saved";
    s +=
      n === 1
        ? ` The ${verb} occurrence is an ordinary task: its recurring task was not ${verb} with it, so it does not repeat.`
        : ` The ${n} ${verb} occurrences are ordinary tasks: their recurring task was not ${verb} with them, so they do not repeat.`;
  }
  return s;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the notice says — "Duplicated 5 rows (a summary and its 4 tasks); 2 links to rows outside were left off." */
export function duplicateSentence(p: DuplicatePlan): string {
  const total = p.rows.length;
  let s = `Duplicated ${plural(total, "row")}`;
  if (p.pulledIn > 0) {
    const noun = p.pulledInSummaries > 0 ? "row" : "task";
    const head = p.summaries === 1 ? `a summary and its ${plural(p.pulledIn, noun)}` : `${p.summaries} summaries and their ${plural(p.pulledIn, noun)}`;
    const others = p.picked - p.summaries;
    s += ` (${head}${others > 0 ? `, plus ${others} more` : ""})`;
  }
  if (p.linksDropped > 0) {
    s += `; ${plural(p.linksDropped, "link")} to rows outside ${p.linksDropped === 1 ? "was" : "were"} left off`;
  }
  s += ".";
  if (p.progressReset > 0) s += ` Progress on the ${p.progressReset === 1 ? "copy" : "copies"} starts again at not started.`;
  if (p.locked > 0) s += p.locked === 1 ? " The copy of the locked row is not locked." : ` The copies of the ${p.locked} locked rows are not locked.`;
  if (p.quantityLinksLeft > 0) s += ` ${plural(p.quantityLinksLeft, "Build quantity link")} stayed with the original.`;
  s += recurringCopySentence(p, "copy");
  return s;
}
