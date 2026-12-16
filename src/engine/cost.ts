/**
 * §8.2's three cost sources, summed per row.
 *
 * > §8.2: *"1. **Resource cost** — assignment units × rate × duration, on the
 * > assignment's rate and dates. 2. **Fixed cost** — a typed amount on the row,
 * > with an accrual setting. 3. **Quantity cost** — a quantity column × a
 * > unit-rate column."*
 *
 * ⚠ Pure (A3), and injected rather than reading stores. The schedule result, the
 * assignments, the pool and the cell readers all come in.
 *
 * ## ⚠⚠ Why cost is NOT computed inside `schedule()`
 *
 * §4.8's rollup lives in the CPM passes and weights by duration; §1.9 wants a
 * cost-weighted one too, and the obvious move is to add cost to `TaskInput` and
 * roll it up there. **That is wrong for the reason `owner` was wrong there**:
 * every member of `TaskInput` changes the answer the passes give, and a cost
 * changes no date. Cost is a derived reporting number over the same hierarchy,
 * so it is derived here, over the result the passes already produced.
 *
 * ## ⚠⚠ The unit matrix, and where it refuses
 *
 * §7.3's units (percent / headcount / hours) and §7.1's rate units (hour / day /
 * unit) do not combine freely, and the conversions that need a figure nobody
 * supplied **return `null` rather than guessing** — `allocation.ts` takes the
 * same line about `hoursPerDay`, for the same reason: a cost built on an invented
 * working day is a number somebody will put in a valuation.
 *
 * | Assignment states | Rate is per | Cost |
 * |---|---|---|
 * | `percent` | day | `units/100 × rate × workingDays` |
 * | `percent` | hour | `units/100 × rate × hoursPerDay × workingDays` |
 * | `headcount` | day | `units × rate × workingDays` |
 * | `headcount` | hour | `units × rate × hoursPerDay × workingDays` |
 * | `hours` | hour | `units × rate` — the hours are the total, so NO duration |
 * | `hours` | day | `units / hoursPerDay × rate` |
 * | any | `unit` | `units × rate` — a consumable, so no duration either |
 *
 * ⚠ **`hours` never multiplies by duration.** A person assigned "16 hours" to a
 * ten-day task works sixteen hours in total, not sixteen a day. Getting that
 * backwards inflates a cost by the length of the task, silently, and it looks
 * plausible on a short one.
 */

import type { ScheduleResult } from "./schedule/types";
import { toDayIndex, fromDayIndex } from "../model/dates";
import { capacityAt, rateAt, resolveResource, type Resource } from "../model/resource";
import { exchangeRateAt, type ExchangeRate } from "../model/costSettings";
import { assignmentsFor, type Assignment, type AssignmentsByRow } from "../model/assignment";
import { spanOf } from "./allocation";
import { ACCRUALS, type Accrual } from "../model/accrual";
import { leafRowIds } from "./earnedValue";


/** One row's cost, by source — §8.2 sums three and names all three. */
export interface RowCost {
  rowId: string;
  resource: number;
  fixed: number;
  quantity: number;
  total: number;
  /**
   * ⚠ Set when a source could not be computed — an assignment with no rate, or a
   * conversion needing an `hoursPerDay` nobody stated. The other sources are
   * still summed, so `total` is a FLOOR rather than a guess, and any report
   * carrying it has to say so.
   */
  indeterminate: boolean;
  /**
   * ⚠⚠ **Whether the row has any cost BASIS at all** — an assignment, a fixed
   * amount, or a priced quantity. Found by driving: without it every row of an
   * eight-row programme rendered `0`, because a row with nothing on it produced
   * a perfectly correct total of zero. `Grid.tsx`'s own rule is "zero renders
   * BLANK, not 0 — a grid of noughts reads as data"; unpriced and
   * priced-at-nothing are different answers and only the second is a number.
   */
  priced: boolean;
}

export interface CurrencyContext {
  baseCurrency: string;
  exchangeRates: readonly ExchangeRate[];
}

export interface CostReaders {
  /** §8.2's fixed amount on the row. */
  fixedCostOf?: (rowId: string) => number | null;
  /** §8.2's accrual for that amount. Defaults to prorated. */
  accrualOf?: (rowId: string) => Accrual;
  /** §8.2's quantity × unit-rate pair. Both must be present to cost. */
  quantityOf?: (rowId: string) => number | null;
  unitRateOf?: (rowId: string) => number | null;
  /** Working days in an inclusive span — the project calendar's, from the caller. */
  workingDaysBetween?: (fromDay: number, toDay: number) => number;
  /** Optional multi-currency conversion context (§8.7). */
  currency?: CurrencyContext;
  /** Optional ISO 4217 currency code for the Fixed cost column. */
  fixedCostCurrency?: string;
  /** Optional ISO 4217 currency code for the Unit rate column. */
  unitRateCurrency?: string;
}

/**
 * The cost of one assignment over `workingDays`, or `null` where a figure is
 * missing. See the matrix in the header.
 */
export function assignmentCost(
  assignment: Assignment,
  resource: Resource | null,
  workingDays: number,
  /** The date the rate is resolved at — §7.1's rates are effective-dated. */
  date: string,
  currency?: CurrencyContext,
): number | null {
  const native = assignmentNativeCost(assignment, resource, workingDays, date);
  if (!native) return null;
  if (native.currency && currency) {
    const fx = exchangeRateAt(currency.exchangeRates, native.currency, currency.baseCurrency, date);
    if (fx === null) return null;
    return native.raw * fx;
  }
  return native.raw;
}

function assignmentNativeCost(
  assignment: Assignment,
  resource: Resource | null,
  workingDays: number,
  date: string,
): { raw: number; currency?: string } | null {
  if (!resource) return null;
  const rate = rateAt(resource, assignment.rateName, date);
  // ⚠ No rate in force is NOT free. A resource somebody has not priced yet costs
  // an unknown amount, and reporting zero would put a plausible total on a
  // programme nobody has costed.
  if (!rate) return null;

  const hoursPerDay = capacityAt(resource, date)?.hoursPerDay ?? null;

  let raw: number | null;
  // A consumable: `units` is a quantity, not a rate of effort over time.
  if (rate.unit === "unit") {
    raw = assignment.units * rate.amount;
  } else if (assignment.unitKind === "hours") {
    // ⚠ The hours are the TOTAL for the assignment — never multiplied by the
    // span. See the header.
    if (rate.unit === "hour") raw = assignment.units * rate.amount;
    else if (hoursPerDay === null || hoursPerDay <= 0) raw = null;
    else raw = (assignment.units / hoursPerDay) * rate.amount;
  } else {
    const heads = assignment.unitKind === "percent" ? assignment.units / 100 : assignment.units;
    if (rate.unit === "day") raw = heads * rate.amount * workingDays;
    else if (hoursPerDay === null || hoursPerDay <= 0) raw = null;
    else raw = heads * rate.amount * hoursPerDay * workingDays;
  }

  return raw === null ? null : { raw, ...(rate.currency ? { currency: rate.currency } : {}) };
}

function assignmentWorkingDays(
  assignment: Assignment,
  task: { start: string; finish: string; explanation?: { nonWorkingDaysInSpan?: string[] } },
  taskDays: number,
): number | null {
  const span = assignment.from || assignment.to ? spanOf(assignment, task.start, task.finish) : null;
  if (assignment.from || assignment.to) {
    if (!span) return null;
  }
  if (span) {
    return Math.max(
      0,
      span.to -
        span.from +
        1 -
        (task.explanation?.nonWorkingDaysInSpan ?? []).filter((d) => {
          const i = toDayIndex(d);
          return i >= span.from && i <= span.to;
        }).length,
    );
  }
  return taskDays;
}

/**
 * Every row's cost — §8.2's three sources, summed.
 *
 * ⚠ **Summaries carry no cost of their own.** A parent with its own figure
 * double-counts the moment `rollUpCost` sums its children, which is the rule
 * `demoSheet()`'s worked example already follows ("the summary carries NO budget
 * of its own"). Completed rows DO cost — their money was spent.
 */
export function rowCosts(
  result: ScheduleResult,
  assignments: AssignmentsByRow,
  pool: Resource[],
  readers: CostReaders = {},
): RowCost[] {
  const workingDaysBetween =
    readers.workingDaysBetween ?? ((from: number, to: number) => Math.max(0, to - from + 1));
  const out: RowCost[] = [];

  for (const [rowId, task] of result.tasks) {
    if (task.role === "summary") continue;

    let resource = 0;
    let indeterminate = false;
    /**
     * ⚠⚠ **WORKING days, not calendar days.** Found by driving: the default
     * counted `to - from + 1`, so "Rebar and formwork" running Wed 14th to Wed
     * 21st was costed over EIGHT days instead of its six — a 33% overcharge on
     * any task spanning a weekend, which is most of them, and invisible on the
     * short ones a fixture tends to use.
     *
     * ⚠ Taken from the engine's own `nonWorkingDaysInSpan` rather than
     * recomputed from a calendar (invariant 3: the passes emit their reasoning,
     * and a second opinion about which days are working is a second calendar).
     * A caller may still override with `workingDaysBetween`.
     */
    // ⚠ The engine's own indices, not a re-parse of the strings it just emitted.
    const spanDays = task.finishDay - task.startDay + 1;
    const days = readers.workingDaysBetween
      ? workingDaysBetween(task.startDay, task.finishDay)
      : Math.max(0, spanDays - (task.explanation?.nonWorkingDaysInSpan?.length ?? 0));

    const assigned = assignmentsFor(assignments, rowId);
    for (const assignment of assigned) {
      const res = resolveResource(pool, assignment.resourceId);
      const assignmentDays = assignmentWorkingDays(assignment, task, days);
      if (assignmentDays === null) continue;

      // ⚠ Rates resolve at the row's START, not at "now". §7.1's non-retroactive
      // rule means a task running in June is costed at June's rate even if a
      // change lands in July — the same question `rateAt` exists to answer.
      const cost = assignmentCost(assignment, res, assignmentDays, task.start, readers.currency);
      if (cost === null) indeterminate = true;
      else resource += cost;
    }

    const rawFixed = readers.fixedCostOf?.(rowId) ?? null;
    let fixed = rawFixed ?? 0;
    if (rawFixed !== null && readers.fixedCostCurrency && readers.currency) {
      const fx = exchangeRateAt(
        readers.currency.exchangeRates,
        readers.fixedCostCurrency,
        readers.currency.baseCurrency,
        task.start,
      );
      if (fx === null) {
        indeterminate = true;
        fixed = 0;
      } else {
        fixed = rawFixed * fx;
      }
    }

    const qty = readers.quantityOf?.(rowId);
    const unitRate = readers.unitRateOf?.(rowId);
    // ⚠ BOTH are needed. A quantity with no rate is not a zero-cost quantity, it
    // is an unpriced one — and §16.2's quantities arrive from Build without any
    // price at all, so this is the common case rather than the odd one.
    let quantity =
      qty !== null && qty !== undefined && unitRate !== null && unitRate !== undefined
        ? qty * unitRate
        : 0;
    if (
      qty !== null &&
      qty !== undefined &&
      unitRate !== null &&
      unitRate !== undefined &&
      readers.unitRateCurrency &&
      readers.currency
    ) {
      const fx = exchangeRateAt(
        readers.currency.exchangeRates,
        readers.unitRateCurrency,
        readers.currency.baseCurrency,
        task.start,
      );
      if (fx === null) {
        indeterminate = true;
        quantity = 0;
      } else {
        quantity *= fx;
      }
    }
    if ((qty ?? null) !== null && (unitRate ?? null) === null) indeterminate = true;

    out.push({
      rowId,
      resource,
      fixed,
      quantity,
      total: resource + fixed + quantity,
      indeterminate,
      // ⚠ An assignment counts as a basis even when it is indeterminate: the row
      // HAS been costed, we merely cannot say how much, and blanking it would
      // hide the very rows a costing pass needs to find.
      priced:
        assigned.length > 0 ||
        (readers.fixedCostOf?.(rowId) ?? null) !== null ||
        ((qty ?? null) !== null && (unitRate ?? null) !== null),
    });
  }
  return out;
}

/**
 * §8.2's "spreads each row's cost across its span by its accrual" — the shape
 * §8.5's PV curve and §12's cash flow will read.
 *
 * ⚠ Only the FIXED cost honours an accrual. §8.2 attaches the setting to the
 * fixed amount alone; resource cost is inherently prorated (it is incurred as the
 * work happens) and a quantity cost accrues with the work that consumes it.
 */
export function accrue(
  cost: RowCost,
  start: string,
  finish: string,
  accrual: Accrual,
): { date: string; amount: number }[] {
  const spread = cost.resource + cost.quantity;
  const from = toDayIndex(start);
  const to = toDayIndex(finish);
  const days = Math.max(1, to - from + 1);
  const out: { date: string; amount: number }[] = [];

  // The prorated part, one entry per day of the span.
  for (let d = from; d <= to; d++) {
    out.push({ date: fromDayIndex(d), amount: spread / days });
  }
  if (cost.fixed === 0) return out;

  if (accrual === "start") out[0].amount += cost.fixed;
  else if (accrual === "finish") out[out.length - 1].amount += cost.fixed;
  else for (const entry of out) entry.amount += cost.fixed / days;
  return out;
}

/**
 * Row costs keyed by row id, memoised on the schedule result's IDENTITY.
 *
 * ⚠⚠ **Derived at read time rather than stored beside `derived`, deliberately.**
 * The store sets `derived: recompute(...)` in eight places; a parallel `costs`
 * field would go stale the moment a ninth was added without it, and a silently
 * stale cost is exactly the class of bug this codebase keeps finding. Deriving it
 * from the result means it cannot drift — a new result is a new map, by
 * construction.
 *
 * ⚠ The cache is a `WeakMap` on the result object, which the store REPLACES on
 * every recompute. So this recomputes precisely when the schedule does, and
 * repeated calls within one render are free. Keying on anything the store mutates
 * in place would have been a stale cache with extra steps.
 */
/**
 * `CostReaders` built from a sheet's own §8 columns.
 *
 * ⚠ One definition, shared by every caller. Three surfaces each deciding for
 * themselves which column is the unit rate is how the grid and the plotter came
 * to disagree about a baseline — the failure `model/derived.ts`'s header records.
 */
export function costReadersFor(sheet: {
  cost?: { baseCurrency?: string; exchangeRates?: readonly ExchangeRate[] };
  columns: { id: string; system?: string | null; options?: Record<string, unknown> }[];
  rows: { id: string; cells: Record<string, unknown> }[];
}): CostReaders {
  const findCol = (system: string) => sheet.columns.find((c) => c.system === system);
  const fixedCol = findCol("fixedCost");
  const rateCol = findCol("unitRate");
  const fixed = fixedCol?.id;
  const rate = rateCol?.id;
  const accrualCol = findCol("fixedCostAccrual")?.id;
  const quantity = findCol("quantity")?.id;
  const currencyOf = (c: { options?: Record<string, unknown> } | undefined): string | undefined => {
    const raw = c?.options?.currency;
    return typeof raw === "string" && /^[A-Z]{3}$/i.test(raw.trim()) ? raw.trim().toUpperCase() : undefined;
  };
  /**
   * ⚠⚠ **The rows by id, indexed once and only when first asked.** This was a `rows.find` per
   * cell read, and `rowCosts` reads four per row — quadratic, and the single largest cost of an
   * edit on a 10,000-row programme (about a second, 2026-10-02). `find` answers with the FIRST
   * row holding the id; so does this index.
   */
  let byId: Map<string, { cells: Record<string, unknown> }> | null = null;
  const cellOf = (rowId: string, columnId: string | undefined): unknown => {
    if (!columnId) return undefined;
    if (!byId) {
      byId = new Map();
      for (const r of sheet.rows) if (!byId.has(String(r.id))) byId.set(String(r.id), r);
    }
    return byId.get(rowId)?.cells[columnId];
  };

  // ⚠ A blank cell is `null`, never 0 — the difference between "no fixed cost"
  // and "priced at nothing", which §5.1's blank-is-not-zero rule makes load-bearing.
  const num = (v: unknown): number | null => {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "number" ? v : Number(v);
    return Number.isFinite(n) ? n : null;
  };

  return {
    fixedCostOf: (rowId) => num(cellOf(rowId, fixed)),
    unitRateOf: (rowId) => num(cellOf(rowId, rate)),
    quantityOf: (rowId) => num(cellOf(rowId, quantity)),
    accrualOf: (rowId) => {
      const raw = cellOf(rowId, accrualCol);
      return (ACCRUALS as readonly string[]).includes(String(raw))
        ? (String(raw) as Accrual)
        : "prorated";
    },
    ...(sheet.cost?.baseCurrency
      ? {
          currency: {
            baseCurrency: sheet.cost.baseCurrency,
            exchangeRates: sheet.cost.exchangeRates ?? [],
          },
        }
      : {}),
    ...(currencyOf(fixedCol) ? { fixedCostCurrency: currencyOf(fixedCol) } : {}),
    ...(currencyOf(rateCol) ? { unitRateCurrency: currencyOf(rateCol) } : {}),
  };
}

/**
 * The one call every surface makes: a `costOf` reader for a sheet.
 *
 * ⚠⚠ **Exists so the grid, §3.7's panel and §12's page cannot build it three
 * different ways.** Each of them needs the same four inputs — result,
 * assignments, pool, column readers — and three assemblies of that is how the
 * plotter and the Gantt came to disagree about a baseline. They differ only in
 * where the pool comes from, which is the caller's business and nothing else.
 *
 * ⚠ Returns a reader that answers `null` for every row when costing is off
 * (§8.1) — so a project that has not opted in renders blank rather than zero,
 * without each caller remembering to check the flag.
 */
export function costOfFor(
  sheet: {
    costingEnabled?: boolean;
    cost?: { baseCurrency?: string; exchangeRates?: readonly ExchangeRate[] };
    assignments?: AssignmentsByRow;
    columns: { id: string; system?: string | null; options?: Record<string, unknown> }[];
    rows: { id: string; cells: Record<string, unknown> }[];
  },
  result: ScheduleResult | null | undefined,
  pool: Resource[],
): (rowId: string) => number | null {
  if (!sheet.costingEnabled || !result) return () => null;
  const map = costMapFor(result, sheet.assignments ?? {}, pool, costReadersFor(sheet));
  // ⚠ An UNPRICED row is `null`, not 0 — see `RowCost.priced`.
  return (rowId) => {
    const c = map.get(rowId);
    return c && c.priced ? c.total : null;
  };
}

/**
 * The programme's scheduled cost: the grid's **Total cost** column summed over
 * the work rows — what §8.2's three sources add up to on the plan as it stands.
 *
 * ⚠ Through `costMapFor`, the grid's own map, over `leafRowIds`, the S-curve's
 * own leaf set — so this is the figure the planned curve ends at and the sum of
 * the column a person can see, never a third computation. ⚠ `total` is `null`
 * when nothing is priced (or costing is off, or there is no schedule) rather
 * than 0: an unpriced programme has not been costed at nothing. Rows whose cost
 * could not be fully determined are counted, because the total is then a floor.
 */
export function scheduledCostTotal(
  sheet: {
    costingEnabled?: boolean;
    cost?: { baseCurrency?: string; exchangeRates?: readonly ExchangeRate[] };
    assignments?: AssignmentsByRow;
    columns: { id: string; system?: string | null; options?: Record<string, unknown> }[];
    rows: { id: string; parentId?: string | null; cells: Record<string, unknown> }[];
  },
  result: ScheduleResult | null | undefined,
  pool: Resource[],
): { total: number | null; priced: number; indeterminate: number } {
  if (!sheet.costingEnabled || !result) return { total: null, priced: 0, indeterminate: 0 };
  const map = costMapFor(result, sheet.assignments ?? {}, pool, costReadersFor(sheet));
  let total = 0;
  let priced = 0;
  let indeterminate = 0;
  for (const id of leafRowIds(sheet)) {
    const c = map.get(id);
    if (!c) continue;
    if (c.indeterminate) indeterminate++;
    if (!c.priced) continue;
    priced++;
    total += c.total;
  }
  return { total: priced > 0 ? total : null, priced, indeterminate };
}

const CACHE = new WeakMap<ScheduleResult, Map<string, { pool: Resource[]; map: Map<string, RowCost> }>>();

function samePool(a: Resource[], b: Resource[]): boolean {
  return a === b || (a.length === b.length && a.every((r, i) => r === b[i]));
}

function readerCacheKey(readers: CostReaders): string {
  if (!readers.currency && !readers.fixedCostCurrency && !readers.unitRateCurrency) return "";
  return JSON.stringify([readers.currency ?? null, readers.fixedCostCurrency ?? null, readers.unitRateCurrency ?? null]);
}

export interface CurrencyExposure {
  readonly currency: string;
  readonly resourceNative: number;
  readonly fixedNative: number;
  readonly quantityNative: number;
  readonly totalNative: number;
  readonly convertedToBase: number | null;
  readonly missingRateCount: number;
  readonly rowCount: number;
}

/**
 * Per-currency native cost exposure across leaf work rows (`§8.7`), alongside converted base totals
 * and missing exchange-rate counts so mixed-currency exposure is visible before conversion hides it.
 */
export function currencyExposureSummary(
  sheet: {
    costingEnabled?: boolean;
    cost?: { baseCurrency?: string; exchangeRates?: readonly ExchangeRate[] };
    assignments?: AssignmentsByRow;
    columns: { id: string; system?: string | null; options?: Record<string, unknown> }[];
    rows: { id: string; parentId?: string | null; cells: Record<string, unknown> }[];
  },
  result: ScheduleResult | null | undefined,
  pool: Resource[],
): CurrencyExposure[] {
  if (!sheet.costingEnabled || !result) return [];
  const baseCurrency = (sheet.cost?.baseCurrency ?? "USD").trim().toUpperCase();
  const rates = sheet.cost?.exchangeRates ?? [];
  const readers = costReadersFor(sheet);
  const assignments = sheet.assignments ?? {};

  interface Bucket {
    resourceNative: number;
    fixedNative: number;
    quantityNative: number;
    convertedSum: number;
    missingRateCount: number;
    rows: Set<string>;
  }
  const buckets = new Map<string, Bucket>();
  const touch = (rawCurrency: string | undefined): { code: string; bucket: Bucket } => {
    const code = (rawCurrency?.trim() || baseCurrency).toUpperCase();
    let bucket = buckets.get(code);
    if (!bucket) {
      bucket = { resourceNative: 0, fixedNative: 0, quantityNative: 0, convertedSum: 0, missingRateCount: 0, rows: new Set() };
      buckets.set(code, bucket);
    }
    return { code, bucket };
  };
  const record = (
    rawCurrency: string | undefined,
    part: "resourceNative" | "fixedNative" | "quantityNative",
    amount: number,
    date: string,
    rowId: string,
  ) => {
    const { code, bucket } = touch(rawCurrency);
    bucket[part] += amount;
    bucket.rows.add(rowId);
    const fx = code === baseCurrency ? 1 : exchangeRateAt(rates, code, baseCurrency, date);
    if (fx === null) bucket.missingRateCount += 1;
    else bucket.convertedSum += amount * fx;
  };

  for (const rowId of leafRowIds(sheet)) {
    const task = result.tasks.get(rowId);
    if (!task || task.role === "summary") continue;

    const taskDays = Math.max(
      0,
      task.finishDay - task.startDay + 1 - (task.explanation?.nonWorkingDaysInSpan?.length ?? 0),
    );

    for (const assignment of assignmentsFor(assignments, rowId)) {
      const res = resolveResource(pool, assignment.resourceId);
      const assignmentDays = assignmentWorkingDays(assignment, task, taskDays);
      if (assignmentDays === null) continue;
      const native = assignmentNativeCost(assignment, res, assignmentDays, task.start);
      if (native) record(native.currency, "resourceNative", native.raw, task.start, rowId);
    }

    const fixed = readers.fixedCostOf?.(rowId) ?? null;
    if (fixed !== null) {
      record(readers.fixedCostCurrency, "fixedNative", fixed, task.start, rowId);
    }

    const qty = readers.quantityOf?.(rowId);
    const unitRate = readers.unitRateOf?.(rowId);
    if (qty !== null && qty !== undefined && unitRate !== null && unitRate !== undefined) {
      record(readers.unitRateCurrency, "quantityNative", qty * unitRate, task.start, rowId);
    }
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => (a === baseCurrency ? -1 : b === baseCurrency ? 1 : a.localeCompare(b)))
    .map(([currency, b]) => ({
      currency,
      resourceNative: b.resourceNative,
      fixedNative: b.fixedNative,
      quantityNative: b.quantityNative,
      totalNative: b.resourceNative + b.fixedNative + b.quantityNative,
      convertedToBase: b.missingRateCount > 0 ? null : b.convertedSum,
      missingRateCount: b.missingRateCount,
      rowCount: b.rows.size,
    }));
}

export function costMapFor(
  result: ScheduleResult,
  assignments: AssignmentsByRow,
  pool: Resource[],
  readers: CostReaders = {},
): Map<string, RowCost> {
  const key = readerCacheKey(readers);
  let byKey = CACHE.get(result);
  const hit = byKey?.get(key);
  if (hit && samePool(hit.pool, pool)) return hit.map;
  const map = new Map(rowCosts(result, assignments, pool, readers).map((c) => [c.rowId, c]));
  if (!byKey) {
    byKey = new Map();
    CACHE.set(result, byKey);
  }
  byKey.set(key, { pool, map });
  return map;
}

/**
 * §1.9's **cost-weighted rollup** — the gap ROADMAP 1.9 has carried since Phase 1
 * ("**cost** weighting waits on §8").
 *
 * ⚠⚠ **Weighted by cost, not averaged.** §4.8's reasoning about the duration
 * rollup applies identically: an unweighted average of children "is the most
 * common way a schedule reports 60% on a job that is 20% built". A £2m row at 10%
 * and a £10k row at 100% is not 55% complete.
 *
 * ⚠ Rows whose cost is INDETERMINATE are excluded from the weighting and counted,
 * so a caller can say "weighted across 40 of 47 rows" rather than quietly
 * reporting a percentage over whatever happened to be priceable.
 */
export function costWeightedPercent(
  costs: RowCost[],
  percentOf: (rowId: string) => number,
): { percent: number; weighted: number; excluded: number } {
  let numerator = 0;
  let denominator = 0;
  let excluded = 0;

  for (const c of costs) {
    if (c.indeterminate || c.total <= 0) {
      excluded++;
      continue;
    }
    numerator += c.total * percentOf(c.rowId);
    denominator += c.total;
  }
  // ⚠ Zero cost is not zero progress — it is no basis to weight on. Reporting 0%
  // for an uncosted programme would be a confident wrong answer; the caller sees
  // `weighted: 0` and can fall back to §4.8's duration weighting.
  return {
    percent: denominator > 0 ? numerator / denominator : 0,
    weighted: costs.length - excluded,
    excluded,
  };
}
