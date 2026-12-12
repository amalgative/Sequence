/**
 * §8.7's time-phased cost and S-curve.
 *
 * > §8.7: *"**Time-phased cost** spreads each row's cost across its span by its
 * > accrual rule, producing period totals. **S-curve**: cumulative planned,
 * > earned and actual against time, with the baseline curve — the single chart
 * > every progress meeting opens with. Cash flow by period (week, month,
 * > quarter) …"*
 *
 * ⚠ Pure and clock-free (A3). The data date comes in on the sheet, exactly as
 * `earnedValueFor` reads it; `Date.now()` never does. A curve drawn against the
 * wall clock would put "today" somewhere nobody set it.
 *
 * ## ⚠⚠ One spreading rule, not a second one
 *
 * The planned curve is `cost.ts`'s `accrue()` summed into periods — that
 * function's own comment says it is "the shape §8.5's PV curve and §12's cash
 * flow will read". Spreading the money here with a local loop would be a second
 * opinion about where a fixed cost lands, and the grid's total and the chart's
 * last point would drift the first time either changed. The baseline curve goes
 * through `accrue()` too, prorated, for the same reason.
 *
 * ## ⚠⚠ EARNED and ACTUAL are POINTS, not curves — and that is the honest answer
 *
 * §8.7 asks for cumulative earned and actual *against time*. A curve needs a
 * value per period, and this programme stores neither EV nor AC per period:
 * % Complete (Physical) and Actual are single cells holding their value AT THE
 * DATA DATE. The history that would draw the curve is §12.3's report snapshots,
 * which are unbuilt.
 *
 * So EV and AC are returned as ONE point each, at the data date, from the same
 * `earnedValueFor` / `rollUpEarnedValue` pair `cost.earnedValue` calls — the
 * chart's EV is the report's EV, to the penny. **Interpolating a line from zero
 * to that point would be fabricating history**: it would show a project that
 * earned steadily when it may have stood still for a month and caught up last
 * week, and that is precisely what a progress meeting is looking for.
 *
 * ## ⚠⚠ Every empty series says WHY, in `notes`
 *
 * Same rule as `EarnedValue.missing`: a widget handed an empty series can only
 * draw a blank box, and a blank box reads as "nothing happened". Every reason a
 * series is null or partial is written into `notes`.
 */

import type { ScheduleResult } from "./schedule/types";
import type { Resource } from "../model/resource";
import type { AssignmentsByRow } from "../model/assignment";
import { activeBaseline } from "../model/baseline";
import { dayOfWeek, fromDayIndex, toDayIndex, type DayIndex } from "../model/dates";
import { accrue, costMapFor, costReadersFor, type RowCost } from "./cost";
import { leafRowIds, projectEarnedValue } from "./earnedValue";

// ── periods ──────────────────────────────────────────────────────────────────

/** §8.7's "cash flow by period (week, month, quarter)". */
export const PERIOD_UNITS = ["week", "month", "quarter"] as const;
export type PeriodUnit = (typeof PERIOD_UNITS)[number];

/** One calendar period. Both dates are INCLUSIVE, like every date in `spec.md`. */
export interface Period {
  start: string;
  end: string;
  /**
   * `2026-W10`, `2026-03`, `2026-Q1`.
   *
   * ⚠ ISO forms, not "Mar 2026": the label is an identifier a widget formats,
   * not prose. Weeks carry the ISO WEEK-YEAR, so the week of Mon 2024-12-30 is
   * `2025-W01` — labelling it `2024-W53` would put two different weeks under one
   * name in a year that has only 52.
   */
  label: string;
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

function ymd(day: DayIndex): { y: number; m: number; d: number } {
  const [y, m, d] = fromDayIndex(day).split("-").map(Number);
  return { y, m, d };
}

const dayOfDate = (y: number, m: number, d: number): DayIndex =>
  toDayIndex(`${pad(y, 4)}-${pad(m)}-${pad(d)}`);

/** The first day of the period containing `day`. */
function periodStart(day: DayIndex, unit: PeriodUnit): DayIndex {
  // ⚠ Weeks start MONDAY. `dayOfWeek` is 0 = Sunday, so Sunday is six days
  // after its Monday, not the start of a new week.
  if (unit === "week") return day - ((dayOfWeek(day) + 6) % 7);
  const { y, m } = ymd(day);
  if (unit === "month") return dayOfDate(y, m, 1);
  return dayOfDate(y, Math.floor((m - 1) / 3) * 3 + 1, 1);
}

/** The first day of the NEXT period, given the first day of this one. */
function nextPeriodStart(start: DayIndex, unit: PeriodUnit): DayIndex {
  if (unit === "week") return start + 7;
  const { y, m } = ymd(start);
  const months = unit === "month" ? 1 : 3;
  // ⚠ Month arithmetic on (year, month), never "add 30 days": February would
  // skip a month boundary and December would never reach January.
  const next = m - 1 + months;
  return dayOfDate(y + Math.floor(next / 12), (next % 12) + 1, 1);
}

function labelOf(start: DayIndex, unit: PeriodUnit): string {
  if (unit === "week") {
    // ISO 8601: a week belongs to the year its THURSDAY falls in.
    const thursday = start + 3;
    const year = ymd(thursday).y;
    const week = Math.floor((thursday - dayOfDate(year, 1, 1)) / 7) + 1;
    return `${year}-W${pad(week)}`;
  }
  const { y, m } = ymd(start);
  return unit === "month" ? `${y}-${pad(m)}` : `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
}

/**
 * Whole calendar periods covering `from`..`to`, inclusive.
 *
 * ⚠ The first period starts ON OR BEFORE `from` and the last ends ON OR AFTER
 * `to` — a month is a month. Clipping the first to `from` would make "March"
 * mean 17–31 March on one chart and 1–31 March on the next, and a period total
 * over a part-period reads as a bad month rather than a short one.
 *
 * ⚠ Throws when `to` precedes `from`. An empty list would render as "no cost in
 * this span", which is an answer about the programme rather than about the call.
 */
export function periodsFor(from: string, to: string, unit: PeriodUnit): Period[] {
  return periodDays(toDayIndex(from), toDayIndex(to), unit).map((p) => p.period);
}

/**
 * `periodsFor` on day indices, keeping each period's first day as a NUMBER.
 *
 * ⚠ Internal callers use this so they never turn a period's `start` string back
 * into the index it was just made from — the round trip `dateReparse.test.ts`
 * exists to stop.
 */
function periodDays(first: DayIndex, last: DayIndex, unit: PeriodUnit): { startDay: DayIndex; period: Period }[] {
  if (last < first) {
    throw new RangeError(`periodsFor: ${fromDayIndex(last)} is before ${fromDayIndex(first)}`);
  }
  const out: { startDay: DayIndex; period: Period }[] = [];
  for (let s = periodStart(first, unit); s <= last; ) {
    const next = nextPeriodStart(s, unit);
    // ⚠ A period that fails to advance would HANG the dashboard rather than fail
    // it — a year that never rolls sends December back to January of the same
    // year, forever. Found by a mutation control that timed out instead of failing.
    if (next <= s) throw new Error(`periodsFor: no ${unit} after ${fromDayIndex(s)}`);
    out.push({ startDay: s, period: { start: fromDayIndex(s), end: fromDayIndex(next - 1), label: labelOf(s, unit) } });
    s = next;
  }
  return out;
}

// ── inputs ───────────────────────────────────────────────────────────────────

/**
 * The sheet, structurally — the least this module reads, as `earnedValueFor`
 * declares its own. ⚠ `parentId` is here because the leaf set is decided from
 * the rows themselves; see `leafRowIds`.
 */
export interface CashflowSheet {
  costingEnabled?: boolean;
  assignments?: AssignmentsByRow;
  columns: { id: string; system?: string | null }[];
  rows: { id: string; parentId?: string | null; cells: Record<string, unknown> }[];
  schedule?: { dataDate?: string | null; primaryBaselineId?: string | null };
  baselines?: { id: string; rows: Record<string, { start: string; finish: string; cost: number | null }> }[];
}

/*
 * `leafRowIds` — the rows with no children, in sheet order.
 *
 * ⚠⚠ **Only leaves carry money.** A summary's cost IS its children's, so a
 * spread that counted both would draw a curve ending at twice the budget — and a
 * doubled S-curve is still an S, so nothing about its shape gives it away.
 * `rowCosts` already skips `role: "summary"`; deciding here from `parentId` as
 * well means a baseline row for a task that has SINCE been decomposed is not
 * spread on top of its (unbaselined) children either.
 *
 * ⚠ It lives in `earnedValue.ts` now, beside `projectEarnedValue`, so the curve's
 * spread and its earned point are over ONE leaf set by construction.
 */

// ── spreading ────────────────────────────────────────────────────────────────

interface Spread {
  /** Day index → amount landing that day. */
  days: Map<DayIndex, number>;
  /** How many rows contributed a figure. 0 means the series has no basis. */
  contributors: number;
  total: number;
}

const emptySpread = (): Spread => ({ days: new Map(), contributors: 0, total: 0 });

function addEntries(into: Spread, entries: { date: string; amount: number }[]): void {
  for (const e of entries) {
    const d = toDayIndex(e.date);
    into.days.set(d, (into.days.get(d) ?? 0) + e.amount);
  }
}

/**
 * ⚠ A finish before its start is not a span the engine emits (a milestone is
 * start = finish), but a BASELINE is stored data and a hand-edited file can
 * carry one — and `accrue()` on it produces NO entries (or, accruing at start,
 * throws). The money would vanish from the curve while staying in the total, so
 * it is collapsed onto the start day instead and the curve still ends at the
 * total. Current rows get the same guard on the engine's own indices.
 */
const finishOrStart = (start: string, finish: string) =>
  toDayIndex(finish) < toDayIndex(start) ? start : finish;

/** The current schedule's leaf costs, spread by their accruals. */
function spreadCurrent(
  sheet: CashflowSheet,
  derived: ScheduleResult,
  pool: Resource[],
  leaves: string[],
): { spread: Spread; indeterminate: string[]; span: [DayIndex, DayIndex] | null } {
  const readers = costReadersFor(sheet);
  // ⚠ `costMapFor`, the grid's own map — so the curve's last point is the sum of
  // the Cost column, not a recomputation that could disagree with it.
  // ⚠ It memoises on the RESULT's identity alone, exactly as `costOfFor` does:
  // a sheet whose cost cells changed under an unchanged `derived` reads the old
  // map. The store replaces `derived` on every edit, so that is its contract —
  // a caller holding a result across edits inherits the hazard.
  const costs = costMapFor(derived, sheet.assignments ?? {}, pool, readers);
  const accrualOf = readers.accrualOf ?? (() => "prorated" as const);
  const spread = emptySpread();
  const indeterminate: string[] = [];
  let span: [DayIndex, DayIndex] | null = null;

  for (const id of leaves) {
    const task = derived.tasks.get(id);
    if (!task) continue;
    span = widen(span, task.startDay, Math.max(task.startDay, task.finishDay));
    const cost = costs.get(id);
    if (!cost) continue;
    // ⚠⚠ Checked BEFORE the priced skip. A quantity with no unit rate is
    // indeterminate AND unpriced (`rowCosts` sets both), so testing `priced`
    // first dropped exactly the row the floor note exists to name. Found by
    // this file's own test.
    if (cost.indeterminate) indeterminate.push(id);
    // ⚠ UNPRICED is skipped, not spread as zero — see `RowCost.priced`. A row
    // priced at nothing still counts as a contributor: it is a figure.
    if (!cost.priced) continue;
    spread.contributors++;
    spread.total += cost.total;
    // ⚠ The engine's own indices decide the reversed case, never a re-parse of
    // the strings it emitted (`dateReparse.test.ts`).
    const finish = task.finishDay < task.startDay ? task.start : task.finish;
    addEntries(spread, accrue(cost, task.start, finish, accrualOf(id)));
  }
  return { spread, indeterminate, span };
}

/**
 * The active baseline's leaf costs, spread over the BASELINE's dates.
 *
 * ⚠⚠ **Prorated, always.** A baseline row stores a total, not its sources or
 * the accrual that applied at capture, so there is nothing to front- or
 * back-load by. This is the same rule `plannedValue` applies, which is what
 * makes this curve read exactly §8.5's PV at the data date.
 */
function spreadBaseline(
  baseline: NonNullable<CashflowSheet["baselines"]>[number],
  leaves: string[],
): { spread: Spread; span: [DayIndex, DayIndex] | null } {
  const spread = emptySpread();
  let span: [DayIndex, DayIndex] | null = null;
  for (const id of leaves) {
    const b = baseline.rows[id];
    if (!b) continue;
    const finish = finishOrStart(b.start, b.finish);
    span = widen(span, toDayIndex(b.start), toDayIndex(finish));
    // ⚠ `null` is "the baseline never said", not "planned to cost nothing" — the
    // row is left out rather than spread as zero (§5.1).
    if (b.cost === null) continue;
    spread.contributors++;
    spread.total += b.cost;
    // Through `accrue()` as a prorated fixed amount: one spreading rule.
    const asCost: RowCost = {
      rowId: id, resource: 0, fixed: b.cost, quantity: 0, total: b.cost, indeterminate: false, priced: true,
    };
    addEntries(spread, accrue(asCost, b.start, finish, "prorated"));
  }
  return { spread, span };
}

function widen(span: [DayIndex, DayIndex] | null, from: DayIndex, to: DayIndex): [DayIndex, DayIndex] {
  return span ? [Math.min(span[0], from), Math.max(span[1], to)] : [from, to];
}

/**
 * Sum a daily spread into periods, given each period's first day. They must cover every day in it.
 * ⚠ Exported only so `cashflowBucket.test.ts` can run it in a CHILD process with a deadline: the 0.6.2
 * mutation sweep found two one-character changes to the search below that spin forever, and a test
 * in the same process as an infinite loop can never report it.
 */
export function bucket(spread: Pick<Spread, "days">, starts: DayIndex[]): number[] {
  const out = starts.map(() => 0);
  for (const [day, amount] of spread.days) {
    // Binary search for the last period starting on or before `day`.
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= day) lo = mid;
      else hi = mid - 1;
    }
    out[lo] += amount;
  }
  return out;
}

function cumulative(values: number[]): number[] {
  let run = 0;
  return values.map((v) => (run += v));
}

// ── notes ────────────────────────────────────────────────────────────────────

/**
 * Every reason a series is empty or partial, as the words a widget prints.
 *
 * ⚠ Exported so a caller can recognise a reason without matching on prose, and
 * so the tests assert the exact note rather than a substring that could match
 * the wrong one.
 */
export const CASHFLOW_NOTES = {
  costingOff: "Costing is not enabled on this project, so there is no cost to phase.",
  noSchedule: "This sheet has no schedule, so no row has current dates to spread its cost across.",
  noCosts: "No row carries a cost yet — nothing is priced, so there is no planned spend to phase.",
  indeterminate: (n: number) =>
    `${n} ${n === 1 ? "row has" : "rows have"} a cost that could not be fully computed (a missing rate or hours-per-day), so the planned figures are a floor.`,
  noBaseline: "No primary baseline, so there is no baseline curve.",
  baselineUncosted:
    "The baseline captured no cost for any row (taken before costing, or over an unpriced programme), so there is no baseline curve.",
  baselineExcluded: (n: number, amount: number) =>
    `${n} baselined ${n === 1 ? "row" : "rows"} carrying ${Math.round(amount * 100) / 100} of baseline cost ${n === 1 ? "is" : "are"} not in the baseline curve — deleted since the baseline, or now a summary. Earned value's totals leave ${n === 1 ? "it" : "them"} out too, so the two agree.`,
  noHistory:
    "Earned value and actual cost are single points at the data date. Take a snapshot of the dashboard each reporting period and the earlier points join them as a curve.",
  noDataDate: "No data date set, so earned value and actual cost have no point in time to be measured at.",
  noEarned:
    "Nothing earned to plot: no row has both a baseline cost and a % Complete (Physical). Earned value is measured on Physical, never Duration.",
  noActual: "No actual cost recorded on any row, so there is no actual point.",
} as const;

// ── time-phased cost ─────────────────────────────────────────────────────────

export interface PeriodCost extends Period {
  /** Spend landing in this period. */
  amount: number;
  /** Spend landing in this period and every one before it. */
  cumulative: number;
}

export interface TimePhasedCost {
  unit: PeriodUnit;
  /** Empty when there is nothing to phase — `notes` says why. */
  periods: PeriodCost[];
  /**
   * The sum of the leaf rows' §8.2 totals — the Cost column's sum. The last
   * `cumulative` equals it. `null` when nothing is priced, which is not £0.
   */
  total: number | null;
  /** Rows whose cost is a floor (`RowCost.indeterminate`), by id. */
  indeterminate: string[];
  notes: string[];
}

/**
 * §8.7's time-phased cost: each leaf row's cost spread over its CURRENT dates by
 * its accrual, summed per calendar period.
 *
 * ⚠ The periods span every scheduled leaf row, priced or not, so a flat stretch
 * at either end is real — work with no cost on it — rather than trimmed away.
 */
export function timePhasedCost(
  sheet: CashflowSheet,
  derived: ScheduleResult | null | undefined,
  pool: Resource[],
  unit: PeriodUnit,
): TimePhasedCost {
  const blocked = (note: string): TimePhasedCost => ({ unit, periods: [], total: null, indeterminate: [], notes: [note] });
  if (!sheet.costingEnabled) return blocked(CASHFLOW_NOTES.costingOff);
  if (!derived) return blocked(CASHFLOW_NOTES.noSchedule);

  const { spread, indeterminate, span } = spreadCurrent(sheet, derived, pool, leafRowIds(sheet));
  if (spread.contributors === 0 || !span) {
    const empty = blocked(CASHFLOW_NOTES.noCosts);
    // An unpriced row that is ALSO indeterminate is still worth naming.
    if (indeterminate.length > 0) empty.notes.push(CASHFLOW_NOTES.indeterminate(indeterminate.length));
    return { ...empty, indeterminate };
  }

  const days = periodDays(span[0], span[1], unit);
  const periods = days.map((d) => d.period);
  const amounts = bucket(spread, days.map((d) => d.startDay));
  const running = cumulative(amounts);
  const notes: string[] = [];
  if (indeterminate.length > 0) notes.push(CASHFLOW_NOTES.indeterminate(indeterminate.length));
  return {
    unit,
    periods: periods.map((p, i) => ({ ...p, amount: amounts[i], cumulative: running[i] })),
    total: spread.total,
    indeterminate,
    notes,
  };
}

// ── the S-curve ──────────────────────────────────────────────────────────────

export interface SCurvePoint {
  date: string;
  value: number;
}

export interface SCurvePeriod extends Period {
  /** Current-schedule spend in this period; `null` when there is no planned series. */
  planned: number | null;
  plannedCumulative: number | null;
  /** Baseline spend in this period; `null` when there is no baseline series. */
  baseline: number | null;
  baselineCumulative: number | null;
}

export interface SCurve {
  unit: PeriodUnit;
  dataDate: string | null;
  /**
   * Covers the current dates, the baseline dates and the data date, so every
   * series and the data-date marker land inside it.
   */
  periods: SCurvePeriod[];
  /** Where the planned curve ends. `null` means no planned series. */
  plannedTotal: number | null;
  /** Where the baseline curve ends — the budget at completion over these rows. */
  baselineTotal: number | null;
  /**
   * ⚠⚠ **A POINT at the data date, never a curve** — see the header. Equal to
   * `rollUpEarnedValue`'s `ev` over the same rows.
   */
  earned: SCurvePoint | null;
  /** ⚠⚠ A POINT at the data date. Equal to `rollUpEarnedValue`'s `ac`. */
  actual: SCurvePoint | null;
  notes: string[];
}

/**
 * §8.7's S-curve: cumulative PLANNED (the current schedule, by accrual) and
 * BASELINE (the active baseline, prorated over ITS dates) per period, with
 * EARNED and ACTUAL as single points at the data date.
 *
 * ⚠ Each series is independent: no schedule still draws the baseline and the
 * EV point, and no baseline still draws the planned curve. Refusing the whole
 * chart because one input is missing hides the three answers that do exist.
 */
export function sCurve(
  sheet: CashflowSheet,
  derived: ScheduleResult | null | undefined,
  pool: Resource[],
  unit: PeriodUnit,
): SCurve {
  const dataDate = sheet.schedule?.dataDate ?? null;
  if (!sheet.costingEnabled) {
    return {
      unit, dataDate, periods: [], plannedTotal: null, baselineTotal: null,
      earned: null, actual: null, notes: [CASHFLOW_NOTES.costingOff],
    };
  }

  const notes: string[] = [];
  const leaves = leafRowIds(sheet);
  let span: [DayIndex, DayIndex] | null = null;

  // ── planned ──
  let planned: Spread | null = null;
  if (!derived) notes.push(CASHFLOW_NOTES.noSchedule);
  else {
    const current = spreadCurrent(sheet, derived, pool, leaves);
    if (current.span) span = widen(span, ...current.span);
    if (current.spread.contributors === 0) notes.push(CASHFLOW_NOTES.noCosts);
    else planned = current.spread;
    if (current.indeterminate.length > 0) notes.push(CASHFLOW_NOTES.indeterminate(current.indeterminate.length));
  }

  // ── baseline ──
  let baselineSpread: Spread | null = null;
  const baseline = activeBaseline(sheet);
  if (!baseline) notes.push(CASHFLOW_NOTES.noBaseline);
  else {
    const b = spreadBaseline(baseline, leaves);
    if (b.span) span = widen(span, ...b.span);
    if (b.spread.contributors === 0) notes.push(CASHFLOW_NOTES.baselineUncosted);
    else baselineSpread = b.spread;

    // ⚠ Baseline cost this curve cannot place, stated rather than dropped
    // quietly: the BAC a reader remembers from the baseline report would
    // otherwise disagree with where this curve ends, with no explanation.
    const leafSet = new Set(leaves);
    let excluded = 0;
    let excludedCost = 0;
    for (const [id, row] of Object.entries(baseline.rows)) {
      if (leafSet.has(id) || row.cost === null || row.cost === 0) continue;
      excluded++;
      excludedCost += row.cost;
    }
    if (excluded > 0) notes.push(CASHFLOW_NOTES.baselineExcluded(excluded, excludedCost));
  }

  // ── earned and actual, at the data date ──
  notes.push(CASHFLOW_NOTES.noHistory);
  let earned: SCurvePoint | null = null;
  let actual: SCurvePoint | null = null;
  if (!dataDate) notes.push(CASHFLOW_NOTES.noDataDate);
  else {
    span = widen(span, toDayIndex(dataDate), toDayIndex(dataDate));
    // ⚠⚠ The SAME reader `cost.earnedValue` and the dashboard's cost widgets
    // call (`projectEarnedValue`), over the same leaf rows — so this point, the
    // EV report and the tile cannot disagree. Recomputing EV here from the cells
    // would be a second definition of "earned".
    const rolled = projectEarnedValue(sheet).project;
    if (rolled.ev === null) notes.push(CASHFLOW_NOTES.noEarned);
    else {
      earned = { date: dataDate, value: rolled.ev };
      // "3 of 8 rows have no budget or nothing earned" — the EV report's own
      // coverage note, carried so the point is not read as the whole programme.
      notes.push(...rolled.missing);
    }
    if (rolled.ac === null) notes.push(CASHFLOW_NOTES.noActual);
    else actual = { date: dataDate, value: rolled.ac };
  }

  const days = span ? periodDays(span[0], span[1], unit) : [];
  const periods = days.map((d) => d.period);
  const starts = days.map((d) => d.startDay);
  const plannedAmounts = planned ? bucket(planned, starts) : null;
  const plannedRunning = plannedAmounts ? cumulative(plannedAmounts) : null;
  const baselineAmounts = baselineSpread ? bucket(baselineSpread, starts) : null;
  const baselineRunning = baselineAmounts ? cumulative(baselineAmounts) : null;

  return {
    unit,
    dataDate,
    periods: periods.map((p, i) => ({
      ...p,
      planned: plannedAmounts ? plannedAmounts[i] : null,
      plannedCumulative: plannedRunning ? plannedRunning[i] : null,
      baseline: baselineAmounts ? baselineAmounts[i] : null,
      baselineCumulative: baselineRunning ? baselineRunning[i] : null,
    })),
    plannedTotal: planned ? planned.total : null,
    baselineTotal: baselineSpread ? baselineSpread.total : null,
    earned,
    actual,
    notes,
  };
}
