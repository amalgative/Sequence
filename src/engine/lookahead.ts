/**
 * Look-ahead — `spec.md` §5.5, ROADMAP 3.9.
 *
 * "The construction working artifact." A rolling window from the data date,
 * three and six weeks as presets, showing what a foreman has to get built next
 * and what is standing in the way of it.
 *
 * Pure: rows, a schedule result and a window in, a selected and grouped list
 * out. No clock — the data date is an input, like everywhere else in the engine
 * (invariant 1), so "the three-week look-ahead as of the 14th" is reproducible
 * in March and in a claim two years later.
 *
 * **The selection rule is the whole feature.** §5.5 asks for rows "active or
 * starting in the window, plus their unstarted predecessors so constraints are
 * visible". That second clause is what makes it a working document rather than a
 * filtered Gantt: the reason a wall cannot be built next week is usually a task
 * that is nowhere near next week, and a plain date filter hides exactly that.
 *
 * ## Constraint flags — what is built here, and what is Record's
 *
 * §5.5: "a look-ahead row shows any open linked record — RFI, submittal,
 * delivery, permit — that would prevent it starting". Since the product split
 * of 2026-08-28 the RECORDS are Record's (spec §10 moved there) and Sequence
 * keeps "one link and one number". The flags split the same way:
 *
 * - **Built, from this schedule's own data** (`flags` on each row): an
 *   unfinished predecessor (FS not complete, SS not started); a start
 *   constraint dated after the data date (Start No Earlier Than, Must Start
 *   On — how a permit or possession date is usually modelled); an assigned
 *   resource with a LEAD TIME, and the date it has to be ordered by to arrive
 *   for the start (§7.1's material and equipment lead time — the "delivery"
 *   half of the clause that Sequence actually holds); and a task with nobody
 *   assigned while resourcing is on.
 * - ⛔ **NOT built: open RFIs, submittals, permits and unapproved documents.**
 *   Those are records in Record's register; a row's link to one is not built
 *   (the "Linked documents" panel is still planned) and there is no transport
 *   from Record. A flag invented without that data would be a guess.
 *
 * ⚠ Flags are raised only on a row that has NOT STARTED. §5.5's test is "would
 * prevent it starting", and a row already under way has answered it.
 *
 * Also:
 *
 * - ~~**The foreman's fields** — crew and quantity need resources (§7).~~
 *   **§7 landed on 2026-08-12, and this claim went stale the same day.** `crew`
 *   is now carried, read through an injected reader (below); §7.7's owner comes
 *   with it, because a list of work for next week that cannot say whose it is
 *   sends somebody back to the grid. Quantity still needs §16.2's binding to
 *   mean anything on a task row.
 * - ~~**XLSX export** — needs a library the project does not carry.~~ It never
 *   did: `io/export/xlsx.ts` writes the package itself, and the look-ahead
 *   workbook (`io/export/lookaheadXlsx.ts`) goes through the same writer.
 *
 * ⚠ **The foreman's fields arrive as READERS, not as a pool and a sheet.** This
 * module is pure (A3) and knows nothing of `resourcePoolStore`, which is
 * workspace-level while the assignments are on the sheet. `crewOf` and `ownerOf`
 * are the same injected-reader shape `checkQuality` and `engine/cost.ts` take,
 * and `undefined` means *nobody asked* — distinct from a row with no crew.
 */

import { toDayIndex, fromDayIndex, type DateStr } from "../model/dates";
import type { ScheduleResult } from "./schedule/types";
import type { Row, Sheet } from "../model";
import { formatCell } from "../model/coerce";
import { readLinks } from "../model/predecessorCell";
import { headlinePercentOf } from "../model/headlinePercent";
import { lookaheadWindow, type LookaheadSettings, type LookaheadWindow } from "../model/lookAheadSettings";

/** The constraints that hold a START, and how a flag names them. The finish ones never stop a start. */
const START_CONSTRAINTS: Readonly<Record<string, string>> = {
  startNoEarlierThan: "Start No Earlier Than",
  mustStartOn: "Must Start On",
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The window presets. §5.5 names 3 and 6; they were widened on 2026-10-03 to 1, 2, 3, 4, 6, 8 and
 * 12 weeks, for more choice of length. Declared in `model/lookAheadSettings.ts`, beside
 * the remembered settings that choose among them, and re-exported so this module still reads whole.
 */
export { LOOKAHEAD_PRESETS } from "../model/lookAheadSettings";

export interface LookaheadOptions {
  /** The window opens here. Never `Date.now()`. */
  dataDate: DateStr;
  /** Calendar weeks — a look-ahead window is wall time, not working time. */
  weeks?: number;
  /** An explicit window, overriding `weeks`. */
  from?: DateStr;
  to?: DateStr;
  /** Column id to group by — area, contractor, trade, anything (§5.5). */
  groupBy?: string | null;
  /**
   * §5.5's second clause. Off is available because a plain window is
   * occasionally what someone wants, but it is not the look-ahead.
   */
  includePredecessors?: boolean;
  /**
   * §5.5's "crew" — `assignmentLabel(sheet.assignments, rowId, pool)` at the
   * call site. ⚠ Injected because the pool is WORKSPACE-level and this module
   * takes a sheet; absent means nobody asked, which is not the same as a row
   * with no crew on it.
   */
  crewOf?: (rowId: string) => string | null;
  /** §7.7's owner — `ownerReaderFor(sheet)`, itself `undefined` with no column. */
  ownerOf?: (rowId: string) => string | null;
  /**
   * The resources on a row with their lead times, for the lead-time and
   * nobody-assigned flags. ⚠ Injected for the same reason as `crewOf`, and
   * `undefined` (resourcing off) raises NEITHER flag: with resourcing off an
   * empty list means nothing, and "Nobody assigned" on every row would be noise.
   */
  resourcesOf?: (rowId: string) => LookaheadResource[];
}

/** A resource on a row, as the lead-time flag needs it. */
export interface LookaheadResource {
  name: string;
  /** Calendar days from order to arrival — §7.1's lead time. 0 when none. */
  leadTimeDays: number;
}

/**
 * Why a row might not be able to start. ⚠ Every kind is drawn from data this
 * schedule holds — the header lists the kinds that are Record's.
 */
export type ConstraintFlagKind = "predecessor" | "startConstraint" | "leadTime" | "unassigned";

export interface ConstraintFlag {
  kind: ConstraintFlagKind;
  /** The sentence, exactly as the panel and every export print it. */
  text: string;
}

export type LookaheadReason = "active" | "starting" | "predecessor";

export interface LookaheadRow {
  rowId: string;
  name: string;
  reason: LookaheadReason;
  start: DateStr;
  finish: DateStr;
  /** ⚠ `null` on a finished row — no float, shown blank (`TaskResult.totalFloat`). */
  totalFloat: number | null;
  critical: boolean;
  percentComplete: number;
  /** Which rows in the window this one is holding up. Empty unless a predecessor. */
  blocking: string[];
  /**
   * §5.5's foreman fields. ⚠ `null` covers both "no reader" and "nothing on the
   * row" **on purpose**: to a foreman reading a printed sheet those are the same
   * blank, and the panel says once, at the top, which of the two it is rather
   * than repeating it on every line.
   */
  crew: string | null;
  owner: string | null;
  /**
   * §5.5's constraint flags — what would stop this row starting. Empty for a
   * row already under way, and for one with nothing in its way.
   */
  flags: ConstraintFlag[];
}

export interface LookaheadGroup {
  key: string;
  rows: LookaheadRow[];
}

export interface Lookahead {
  from: DateStr;
  to: DateStr;
  groups: LookaheadGroup[];
  /** Every selected row, flat, in the order they appear across the groups. */
  rows: LookaheadRow[];
  /** Counts the caller should show — invariant 8, nothing dropped silently. */
  counts: { active: number; starting: number; predecessor: number };
}

function windowOf(opts: LookaheadOptions): { from: number; to: number } {
  const from = toDayIndex(opts.from ?? opts.dataDate);
  if (opts.to) return { from, to: toDayIndex(opts.to) };
  const weeks = opts.weeks ?? 3;
  // Inclusive: a 3-week window is 21 days, the last of which is in it.
  return { from, to: from + Math.max(1, Math.round(weeks * 7)) - 1 };
}

export function lookahead(
  sheet: Sheet,
  result: ScheduleResult,
  opts: LookaheadOptions,
): Lookahead {
  const { from, to } = windowOf(opts);
  const nameCol = sheet.columns[0]?.id ?? "";
  const predCol = sheet.columns.find((c) => c.system === "predecessors")?.id;
  const constraintCol = sheet.columns.find((c) => c.system === "constraint")?.id;
  const constraintDateCol = sheet.columns.find((c) => c.system === "constraintDate")?.id;
  const dataDay = toDayIndex(opts.dataDate);
  // Keyed as plain strings: `RowId` is a branded type and every id reaching
  // this module has already been through the engine, where it is a bare string.
  const byId = new Map<string, Row>(sheet.rows.map((r) => [r.id as string, r]));

  /**
   * §5.5's constraint flags, from this schedule's own data. ⚠ Called only for a
   * row that has not started — "would prevent it starting" is the clause.
   */
  const flagsOf = (row: Row, startDay: number, role: string): ConstraintFlag[] => {
    const flags: ConstraintFlag[] = [];

    // ---- unfinished predecessors ----
    // ⚠ Only the two link types that hold a START: FS waits for the predecessor
    // to finish, SS for it to start. FF and SF bind the successor's FINISH, so
    // they never stop it starting and flagging them would be a false alarm.
    if (predCol) {
      for (const link of readLinks(row.cells[predCol])) {
        const pr = result.tasks.get(link.from);
        if (!pr) continue;
        const predName = String(byId.get(link.from)?.cells[nameCol] ?? link.from);
        if (link.type === "FS" && pr.status !== "complete") {
          flags.push({ kind: "predecessor", text: `Waiting on ${predName} to finish` });
        } else if (link.type === "SS" && pr.status === "notStarted") {
          flags.push({ kind: "predecessor", text: `Waiting on ${predName} to start` });
        }
      }
    }

    // ---- a start constraint still in the future ----
    // ⚠ How a permit, possession or access date is usually modelled. Once its
    // date is on or before the data date it no longer holds anything back.
    const ctype = constraintCol ? row.cells[constraintCol] : undefined;
    const cdate = constraintDateCol ? row.cells[constraintDateCol] : undefined;
    const label = typeof ctype === "string" ? START_CONSTRAINTS[ctype] : undefined;
    if (label && typeof cdate === "string" && ISO_DATE.test(cdate) && cdate > opts.dataDate) {
      flags.push({ kind: "startConstraint", text: `Cannot start before ${cdate} (${label})` });
    }

    // ---- resources: nobody on it, or a lead time to order against ----
    if (opts.resourcesOf) {
      const resources = opts.resourcesOf(row.id);
      // ⚠ A milestone is an event, not work — nobody is assigned to one.
      if (resources.length === 0 && role !== "milestone") {
        flags.push({ kind: "unassigned", text: "Nobody assigned" });
      }
      for (const res of resources) {
        if (!(res.leadTimeDays > 0)) continue;
        // ⚠ Calendar days, like the window: a supplier's lead time runs through
        // weekends whatever the site calendar says.
        // ⚠ No "too far off to mention" cut-off. A row in the window starts on
        // or before its end, so its order date — earlier still — falls inside
        // the window or before it anyway; the one exception is a predecessor
        // pulled in from beyond it, and that is a row a foreman is chasing.
        const orderBy = startDay - Math.ceil(res.leadTimeDays);
        const lead = `${res.leadTimeDays}-day lead time`;
        flags.push({
          kind: "leadTime",
          // ⚠ "Should have been", not "is late": Sequence does not know whether
          // it was ordered, and says only what the dates say.
          text:
            orderBy < dataDay
              ? `${res.name}: ${lead}, should have been ordered by ${fromDayIndex(orderBy)}`
              : `${res.name}: ${lead}, order by ${fromDayIndex(orderBy)}`,
        });
      }
    }
    return flags;
  };

  const make = (row: Row, reason: LookaheadReason): LookaheadRow | null => {
    const r = result.tasks.get(row.id);
    // Summaries do not schedule (see schedule.ts) and a foreman does not build a
    // phase. A look-ahead is task-level by construction.
    if (!r || r.role === "summary") return null;
    return {
      rowId: row.id,
      name: String(row.cells[nameCol] ?? ""),
      reason,
      start: r.start,
      finish: r.finish,
      totalFloat: r.totalFloat,
      critical: r.critical,
      // §4.7's headline, which this row's ONE percent slot had already chosen
      // for the project by hard-coding Duration. See `headlinePercentOf`.
      percentComplete: headlinePercentOf(sheet, row, r),
      blocking: [],
      // ⚠ Empty string → null. `assignmentLabel` returns "" for a row with no
      // assignments, and a column of empty strings is not a blank column.
      crew: opts.crewOf?.(row.id) || null,
      owner: opts.ownerOf?.(row.id) || null,
      flags: r.status === "notStarted" ? flagsOf(row, r.startDay, r.role) : [],
    };
  };

  // ---- in the window: active (spanning it) or starting inside it ----
  const selected = new Map<string, LookaheadRow>();
  for (const row of sheet.rows) {
    const r = result.tasks.get(row.id);
    if (!r || r.role === "summary") continue;
    // Finished work is not what a look-ahead is for. A row completed before the
    // window opens is excluded by its dates anyway; this catches the one marked
    // complete whose dates still overlap.
    if (r.status === "complete") continue;
    // ⚠ The engine's own indices — `r` is a TaskResult it just produced.
    const s = r.startDay;
    const f = r.finishDay;
    if (f < from || s > to) continue;
    const item = make(row, s >= from ? "starting" : "active");
    if (item) selected.set(row.id, item);
  }

  // ---- plus their UNSTARTED predecessors, wherever those sit (§5.5) ----
  if (opts.includePredecessors !== false && predCol) {
    const inWindow = [...selected.keys()];
    for (const id of inWindow) {
      const row = byId.get(id);
      if (!row) continue;
      for (const link of readLinks(row.cells[predCol])) {
        const pred = byId.get(link.from);
        const pr = pred ? result.tasks.get(link.from) : undefined;
        if (!pred || !pr || pr.role === "summary") continue;
        // Only UNSTARTED ones. A predecessor already under way is not a
        // constraint on the window; one that has not begun is.
        if (pr.status !== "notStarted") continue;
        const existing = selected.get(link.from);
        if (existing) {
          // Already in the window on its own merit — still record what it holds
          // up, because that is the sentence a foreman needs.
          if (!existing.blocking.includes(id)) existing.blocking.push(id);
          continue;
        }
        const item = make(pred, "predecessor");
        if (item) {
          item.blocking.push(id);
          selected.set(link.from, item);
        }
      }
    }
  }

  // ---- group (§5.5) ----
  const rows = [...selected.values()].sort(
    (a, b) => toDayIndex(a.start) - toDayIndex(b.start) || a.name.localeCompare(b.name),
  );
  const groupCol = opts.groupBy ? sheet.columns.find((c) => c.id === opts.groupBy) : undefined;
  const groups = new Map<string, LookaheadRow[]>();
  for (const item of rows) {
    const row = byId.get(item.rowId)!;
    const key = groupCol
      ? formatCell(row.cells[groupCol.id] ?? null, groupCol) || "(none)"
      : "All";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }

  return {
    from: fromDayIndex(from),
    to: fromDayIndex(to),
    groups: [...groups.entries()].map(([key, g]) => ({ key, rows: g })),
    rows,
    counts: {
      active: rows.filter((r) => r.reason === "active").length,
      starting: rows.filter((r) => r.reason === "starting").length,
      predecessor: rows.filter((r) => r.reason === "predecessor").length,
    },
  };
}

/**
 * The look-ahead a schedule's REMEMBERED settings open — the one entry point the panel, the main
 * view's look-ahead mode, the actions and the wall print all take, so they cannot open different
 * windows from the same settings (2026-10-03).
 *
 * ⚠ The data date is the sheet's, then the project start — never today. "Today" arrives only as
 * an input, and only matters when the settings say to start from today or next Monday.
 * ⚠ The constraint flags are still judged against the DATA DATE however the window is anchored:
 * "should have been ordered by" is a statement about the schedule as of its data date, and
 * stepping the window forward does not make an order any less late.
 */
export function lookaheadFor(
  sheet: Sheet,
  result: ScheduleResult,
  settings: LookaheadSettings,
  ctx: { today: DateStr; offsetWeeks?: number; dataDate?: DateStr } & Pick<LookaheadOptions, "crewOf" | "ownerOf" | "resourcesOf">,
): { la: Lookahead; window: LookaheadWindow; dataDate: DateStr; dataDateIsFallback: boolean } {
  const dataDate = ctx.dataDate ?? sheet.schedule.dataDate ?? result.projectStart;
  const dataDateIsFallback = !ctx.dataDate && !sheet.schedule.dataDate;
  const window = lookaheadWindow(settings, { dataDate, today: ctx.today, offsetWeeks: ctx.offsetWeeks });
  const la = lookahead(sheet, result, {
    dataDate,
    from: window.from,
    to: window.to,
    // ⚠ A grouping column since deleted reads as ungrouped ("All") — `lookahead` finds no column
    // and groups nothing, so no second check is needed here (a mutation sweep proved one redundant).
    groupBy: settings.groupBy,
    includePredecessors: settings.includePredecessors,
    crewOf: ctx.crewOf,
    ownerOf: ctx.ownerOf,
    resourcesOf: ctx.resourcesOf,
  });
  return { la, window, dataDate, dataDateIsFallback };
}
