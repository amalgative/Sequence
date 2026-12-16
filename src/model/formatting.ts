/**
 * Conditional formatting — `spec.md` §3.5, ROADMAP 3.3.
 *
 * "Rules are an ordered list, evaluated top to bottom. Each rule is
 * *condition → format*, scoped to the whole row or named columns."
 *
 * Rules are DATA (invariant 5), like templates and palettes. §3.5 says so
 * outright: "this is where the original §10.3 parametric styling engine lands,
 * as data-driven formatting rather than manual colour-picking."
 *
 * ⚠ **The conflict rule is the whole design, and it is not the obvious one.**
 * §3.5: "first matching rule wins **per format property**, not per rule. A rule
 * that only sets bar dash does not block a later rule that only sets fill."
 *
 * Per-rule resolution — the obvious reading — would mean a narrow rule near the
 * top ("dash the delayed ones") silently cancels every later rule for those
 * rows, including ones setting unrelated properties. The user sees a rule that
 * plainly matches and plainly does nothing, and there is no way to reason about
 * why. Per-property makes the list behave like CSS specificity by order, which
 * is what anyone reordering rules by drag actually expects.
 */

import { z } from "zod";
import { BarFillSchema } from "./barFill";
import { BAR_SHAPES, MILESTONE_SHAPES } from "./barShape";
import { BASELINE_COLUMNS, baselineCellValue, type Baseline } from "./baseline";
import { FilterSchema, type Filter } from "./view";
import { toDayIndex } from "./dates";
import { idSchema } from "./ids";

function localToday(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}
/**
 * ⚠ From `parseNumeric`, NOT from `coerce` — importing `coerce` here closes a
 * runtime cycle (`formatting → coerce → dropdownValues → sheet → formatting`)
 * that `tsc` reports nothing about and that fails on the first import at run
 * time. See `parseNumeric.ts`.
 */
import { parsePercent } from "./parseNumeric";

/**
 * Everything a rule can set. Every field optional — a rule sets only what it
 * cares about, which is what makes per-property resolution meaningful.
 */
export const RowFormatSchema = z
  .object({
    background: z.string().optional(),
    textColor: z.string().optional(),
    bold: z.boolean().optional(),
    italic: z.boolean().optional(),
    // §3.5 — "on scheduled sheets", the Gantt bar's own properties.
    /**
     * §12.7's "solid, gradient, hatch, pattern, or none".
     *
     * ⚠ A bare colour string is still a solid fill, so every rule written before
     * this existed keeps working untouched — see `model/barFill.ts`.
     */
    barFill: BarFillSchema.optional(),
    barStroke: z.string().optional(),
    barStrokeWidth: z.number().optional(),
    barDash: z.array(z.number()).optional(),
    barHeight: z.number().optional(),
    barOpacity: z.number().optional(),
    barLabel: z.string().optional(),
    /**
     * §12.7's bar SHAPE and endpoint, per rule.
     *
     * ⚠ These were per-TEMPLATE only, which meant §6.2's "bar styling is
     * data-driven via conditional formatting" stopped short of the two
     * properties a phase ribbon actually needs — a rule could recolour a bar but
     * not make it a chevron.
     */
    barShape: z.enum(BAR_SHAPES).optional(),
    barMilestoneShape: z.enum(MILESTONE_SHAPES).optional(),
    barCornerRadius: z.number().min(0).max(20).optional(),
    barProgressColor: z.string().optional(),
    barLabelColor: z.string().optional(),
    barShadow: z.boolean().optional(),
    barStartCap: z.enum(MILESTONE_SHAPES).optional(),
    barEndCap: z.enum(MILESTONE_SHAPES).optional(),
  })
  .strict();

export type RowFormat = z.infer<typeof RowFormatSchema>;

/** The property names, so the resolver can merge without knowing them by hand. */
export const FORMAT_PROPERTIES = Object.keys(RowFormatSchema.shape) as (keyof RowFormat)[];

export const FormatRuleSchema = z
  .object({
    id: idSchema("rule"),
    name: z.string().default(""),
    enabled: z.boolean().default(true),
    /**
     * §3.5 — "scoped to the whole row or named columns". Empty means the row.
     * Bar properties always apply to the row: a bar has no column.
     */
    columnIds: z.array(z.string()).default([]),
    /**
     * §3.5 — view scoping. Empty means every view; non-empty restricts this rule
     * to the listed saved view ids when one of them is active.
     */
    viewIds: z.array(z.string()).default([]),
    condition: FilterSchema.default({ combinator: "and", conditions: [] }),
    format: RowFormatSchema.default({}),
  })
  .strict();

export type FormatRule = z.infer<typeof FormatRuleSchema>;

/**
 * How a rule reads a value.
 *
 * ⚠ Deliberately a function rather than `row.cells`. §3.5's own worked example
 * is `Total Float < 5d AND Critical = false` — "the near-critical work that
 * nothing else flags" — and total float is DERIVED. It lives in the schedule
 * result, never in a cell (A5). A resolver that only saw cells could not express
 * the example the spec chose to lead with.
 */
export type ValueReader = ((rowId: string, columnId: string) => unknown) & {
  /**
   * The TYPE of the column a value came from, so a comparison can read a typed
   * THRESHOLD in the same scale as the value.
   *
   * ⚠⚠ **Attached to the reader rather than threaded through `ruleMatches`,
   * `resolveFormat`, `matchCounts` and `shadowSources`.** `makeValueReader`
   * already builds a `columnById` map; every one of those functions would
   * otherwise grow a parameter that only `compare` uses, and so would their
   * external callers in the grid, the Gantt, the plotter and three panels.
   *
   * ⚠ Optional because a test may hand-write a reader. Those keep the old
   * behaviour — see the guard in `makeValueReader`'s tests that this is present
   * on the real one, because an optional field is exactly the silence this
   * repo's rules warn about.
   */
  typeOf?: (columnId: string) => string | undefined;
  /** Local `YYYY-MM-DD` date for time-relative rule operators (`isInPast`, `isInNextDays`, etc.). */
  todayIso?: string;
};

/**
 * A typed threshold, read in the same scale as the value it is compared against.
 *
 * ⚠⚠ **`percent` is the whole reason this exists.** A rule editor stores what
 * the user typed, verbatim — `RulesPanel.tsx` passes `e.target.value` straight
 * through — and everywhere ELSE in this product typing into a percent field is
 * in DISPLAY units: `coerce("60", percentCol)` stores `0.6`. So a rule reading
 * *"Retention > 50"* on a cell showing **60%** compared `50` against `0.6` and
 * never fired, while *"< 50"* fired on every row.
 *
 * ⚠ Only `percent` is converted. `number` and `currency` are stored in the units
 * they are typed in, and a `date` threshold is the same ISO string the value is.
 * `duration` is deliberately left alone — `7ed` is not a number and guessing at
 * it here would be inventing a rule nobody has stated.
 */
function threshold(want: unknown, type: string | undefined): unknown {
  if (type !== "percent" || want === null || want === undefined || want === "") return want;
  // ⚠ `parsePercent`, not a local `/100`: it is the SAME function the cell
  // editor coerces through, so the rule box and the cell agree by construction
  // rather than by two people writing the same division. It also reads BOTH
  // conventions — "50" and "0.5" both give 0.5 — so a rule saved before this
  // fix keeps working instead of silently inverting.
  const parsed = parsePercent(String(want));
  return parsed.ok ? parsed.value : want;
}

function safeDayIndex(val: unknown): number | null {
  if (typeof val !== "string") return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(val.trim());
  if (!m) return null;
  try {
    return toDayIndex(m[1]);
  } catch {
    return null;
  }
}

export function compareCondition(
  raw: unknown,
  op: string,
  wantRaw: unknown,
  type?: string,
  todayIso: string = localToday(),
): boolean {
  const want = Array.isArray(wantRaw)
    ? (wantRaw as unknown[]).map((w) => threshold(w, type))
    : threshold(wantRaw, type);
  const text = raw === null || raw === undefined ? "" : String(raw).toLowerCase();
  const wanted = want === null || want === undefined ? "" : String(want).toLowerCase();
  const asNumber = typeof raw === "number" ? raw : Number(raw);
  const wantNumber = typeof want === "number" ? want : Number(want);
  const rawDay = safeDayIndex(raw);
  const wantDay = safeDayIndex(want);
  const todayDay = safeDayIndex(todayIso);

  switch (op) {
    case "isEmpty":
      return raw === null || raw === undefined || raw === "";
    case "isNotEmpty":
      return !(raw === null || raw === undefined || raw === "");
    case "equals":
      return text === wanted;
    case "notEquals":
      return text !== wanted;
    case "contains":
      return text.includes(wanted);
    case "notContains":
      return !text.includes(wanted);
    case "greaterThan":
      if (rawDay !== null && wantDay !== null) return rawDay > wantDay;
      return Number.isFinite(asNumber) && Number.isFinite(wantNumber) && asNumber > wantNumber;
    case "lessThan":
      if (rawDay !== null && wantDay !== null) return rawDay < wantDay;
      return Number.isFinite(asNumber) && Number.isFinite(wantNumber) && asNumber < wantNumber;
    case "greaterOrEqual":
      if (rawDay !== null && wantDay !== null) return rawDay >= wantDay;
      return Number.isFinite(asNumber) && Number.isFinite(wantNumber) && asNumber >= wantNumber;
    case "lessOrEqual":
      if (rawDay !== null && wantDay !== null) return rawDay <= wantDay;
      return Number.isFinite(asNumber) && Number.isFinite(wantNumber) && asNumber <= wantNumber;
    case "between": {
      const [lo, hi] = Array.isArray(want) ? (want as unknown[]) : [NaN, NaN];
      const loDay = safeDayIndex(lo);
      const hiDay = safeDayIndex(hi);
      if (rawDay !== null && loDay !== null && hiDay !== null) {
        return rawDay >= loDay && rawDay <= hiDay;
      }
      const loN = typeof lo === "number" ? lo : Number(lo);
      const hiN = typeof hi === "number" ? hi : Number(hi);
      return Number.isFinite(asNumber) && Number.isFinite(loN) && Number.isFinite(hiN) && asNumber >= loN && asNumber <= hiN;
    }
    case "isBefore": {
      const target = wantDay ?? (wanted === "" || wanted === "today" ? todayDay : null);
      return rawDay !== null && target !== null && rawDay < target;
    }
    case "isAfter": {
      const target = wantDay ?? (wanted === "" || wanted === "today" ? todayDay : null);
      return rawDay !== null && target !== null && rawDay > target;
    }
    case "isToday":
      return rawDay !== null && todayDay !== null && rawDay === todayDay;
    case "isInPast":
      return rawDay !== null && todayDay !== null && rawDay < todayDay;
    case "isInFuture":
      return rawDay !== null && todayDay !== null && rawDay > todayDay;
    case "isInNextDays":
      return (
        rawDay !== null &&
        todayDay !== null &&
        Number.isFinite(wantNumber) &&
        wantNumber >= 0 &&
        rawDay >= todayDay &&
        rawDay <= todayDay + wantNumber
      );
    case "isInLastDays":
      return (
        rawDay !== null &&
        todayDay !== null &&
        Number.isFinite(wantNumber) &&
        wantNumber >= 0 &&
        rawDay <= todayDay &&
        rawDay >= todayDay - wantNumber
      );
    case "isThisWeek": {
      if (rawDay === null || todayDay === null) return false;
      const offset = (((todayDay + 3) % 7) + 7) % 7;
      const weekStart = todayDay - offset;
      const weekEnd = weekStart + 6;
      return rawDay >= weekStart && rawDay <= weekEnd;
    }
    default:
      return false;
  }
}

export function ruleMatches(rule: FormatRule, rowId: string, read: ValueReader): boolean {
  return filterMatches(rule.condition as Filter, rowId, read);
}

/**
 * One §3.4 filter group against one row, through a value reader — `ruleMatches` without the rule.
 *
 * ⚠ Exported for §11.3's automation conditions, which are groups of THIS filter: one condition
 * language for the grid, conditional formatting and automation, so the three cannot disagree about
 * what "Total float is less than 5" means.
 */
export function filterMatches(filter: Filter, rowId: string, read: ValueReader): boolean {
  const { conditions, combinator } = filter;
  // A rule with no conditions matches everything. That is a deliberate reading:
  // it is how someone paints a whole sheet, and a rule that matched NOTHING
  // would be indistinguishable from a broken one.
  if (conditions.length === 0) return true;
  const results = conditions.map((c) =>
    compareCondition(read(rowId, c.columnId), c.op, c.value, read.typeOf?.(c.columnId), read.todayIso),
  );
  return combinator === "or" ? results.some(Boolean) : results.every(Boolean);
}

export interface ResolvedFormat {
  format: RowFormat;
  /** Which rule supplied each property — for "why is this row amber?". */
  sourceByProperty: Partial<Record<keyof RowFormat, string>>;
}

/**
 * Resolve the ordered rule list for one row, **per property**.
 *
 * `columnId` narrows to a cell: a rule scoped to named columns contributes its
 * cell-level properties only to those columns, while its BAR properties always
 * apply — a bar belongs to the row and has no column to be scoped to.
 */
/**
 * §6.2's per-bar manual override.
 *
 * "Bar styling is data-driven via conditional formatting (§3.5), **not
 * hand-painted per bar**. A manual override on a single bar is possible and is
 * **flagged as an override**."
 *
 * ⚠ The flag is not decoration — it is the condition on which the spec allows
 * the feature at all. An unflagged override is styling nobody can trace back to
 * a rule, on a programme where every other colour means something. `OVERRIDE`
 * is what `sourceByProperty` records instead of a rule id, so anything asking
 * "why is this bar amber?" gets a straight answer rather than searching the rule
 * list for a match that does not exist.
 */
export const OVERRIDE = "override";

/**
 * A bar property belongs to the ROW — a cell has no bar to style.
 *
 * ⚠ One answer, not three. The resolver needs it twice and §3.8's shadow report
 * needs it to know which context a property is judged in; three copies of
 * `startsWith("bar")` is three chances for them to disagree about what a cell is.
 */
export function isBarProperty(prop: keyof RowFormat): boolean {
  return prop.startsWith("bar");
}

/** §3.5 — empty `viewIds` applies in every view; otherwise only when `activeViewId` matches. */
export function ruleAppliesToView(
  rule: Pick<FormatRule, "viewIds">,
  activeViewId?: string | null,
): boolean {
  if (!rule.viewIds || rule.viewIds.length === 0) return true;
  return activeViewId != null && rule.viewIds.includes(activeViewId);
}

/** §3.5 — "scoped to the whole row or named columns". Empty means every column. */
function isInScope(rule: FormatRule, columnId: string): boolean {
  return rule.columnIds.length === 0 || rule.columnIds.includes(columnId);
}

export function resolveFormat(
  rules: FormatRule[],
  rowId: string,
  read: ValueReader,
  columnId?: string,
  /** This row's manual override, if it has one. Beats every rule, per property. */
  override?: RowFormat,
  /** Active saved view id, if any; rules scoped to other views are skipped. */
  activeViewId?: string | null,
): ResolvedFormat {
  const format: RowFormat = {};
  const sourceByProperty: Partial<Record<keyof RowFormat, string>> = {};

  // ⚠ Applied FIRST, so "first match wins per property" makes it win — the same
  // mechanism the rule list already uses rather than a second precedence path.
  // An override is per PROPERTY too: overriding a bar's colour must not silently
  // freeze its shape against every later rule.
  if (override) {
    for (const prop of FORMAT_PROPERTIES) {
      const value = override[prop];
      if (value === undefined) continue;
      const isBarProp = isBarProperty(prop);
      if (columnId !== undefined && isBarProp) continue;
      (format as Record<string, unknown>)[prop] = value;
      sourceByProperty[prop] = OVERRIDE;
    }
  }

  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (!ruleAppliesToView(rule, activeViewId)) continue;
    if (!ruleMatches(rule, rowId, read)) continue;

    const scopedOut =
      rule.columnIds.length > 0 && columnId !== undefined && !rule.columnIds.includes(columnId);

    for (const prop of FORMAT_PROPERTIES) {
      const value = rule.format[prop];
      if (value === undefined) continue;
      // ⚠ First match wins PER PROPERTY — so a later rule still lands on any
      // property an earlier one left alone.
      if (format[prop] !== undefined) continue;

      const isBarProp = isBarProperty(prop);
      // A rule scoped to columns still styles the bar: the bar is the row's.
      if (scopedOut && !isBarProp) continue;
      // Asking for a cell's format should not hand back bar properties.
      if (columnId !== undefined && isBarProp) continue;

      (format as Record<string, unknown>)[prop] = value;
      sourceByProperty[prop] = rule.id;
    }
  }
  return { format, sourceByProperty };
}

/**
 * ONE row-level property of `resolveFormat`, with the rule list compiled once.
 *
 * Returns `rowId => resolveFormat(rules, rowId, read, undefined, overrides[rowId]).format[prop]`,
 * answer for answer, but only the rules that SET `prop` are ever evaluated: a rule that does not
 * set it cannot win it, and conditions are pure reads, so skipping one changes nothing. The row
 * model asks every row for `barHeight` alone; on a 10,000-row programme whose rules colour text
 * and set no height that was every condition of every rule on every row, for an answer that was
 * always `undefined` (~15 ms each time the view changed).
 *
 * ⚠ Build it per change of `rules`, `overrides` or `read` — the compiled list is the rules AS
 * PASSED. `rowPropertyResolver.test.ts` holds it to `resolveFormat` across overrides, disabled rules,
 * column scopes and first-match-wins.
 */
export function rowPropertyResolver<P extends keyof RowFormat>(
  rules: readonly FormatRule[],
  overrides: Readonly<Record<string, RowFormat | undefined>>,
  read: ValueReader,
  prop: P,
  activeViewId?: string | null,
): (rowId: string) => RowFormat[P] | undefined {
  const setting = rules.filter(
    (rule) => rule.enabled && ruleAppliesToView(rule, activeViewId) && rule.format[prop] !== undefined,
  );
  // ⚠ The overrides that set `prop`, by row — an override setting only other properties leaves
  // the rules to decide, exactly as `resolveFormat`'s per-property merge does.
  const own = new Map<string, NonNullable<RowFormat[P]>>();
  for (const [rowId, format] of Object.entries(overrides)) {
    const value = format?.[prop];
    if (value !== undefined) own.set(rowId, value as NonNullable<RowFormat[P]>);
  }
  if (setting.length === 0 && own.size === 0) return () => undefined;
  return (rowId) => {
    const mine = own.get(rowId);
    if (mine !== undefined) return mine;
    for (const rule of setting) if (ruleMatches(rule, rowId, read)) return rule.format[prop];
    return undefined;
  };
}

/**
 * The reader every surface should use.
 *
 * ⚠ **One implementation, not three.** The grid, the Gantt and the plotter all
 * need to resolve the same rules, and each had grown its own copy of this
 * switch. Three copies of "which columns are engine-owned" is three chances for
 * one surface to colour a row the others do not — which is the exact failure
 * §12.7 guards against when it says "the same ordered rule list as §3.5".
 */
export function makeValueReader(
  columns: { id: string; system?: string | null; type?: string }[],
  rows: { id: string; cells: Record<string, unknown> }[],
  derived: {
    tasks: Map<
      string,
      {
        start: string;
        finish: string;
        /** ⚠ `null` on a finished row — see `TaskResult.totalFloat`. */
        totalFloat: number | null;
        freeFloat: number | null;
        critical: boolean;
        percentCompleteDuration: number;
      }
    >;
  } | null,
  baseline?: Baseline | null,
  todayIso?: string,
): ValueReader {
  const columnById = new Map(columns.map((c) => [c.id, c]));
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const read: ValueReader = (rowId, columnId) => {
    const col = columnById.get(columnId);
    const res = derived?.tasks.get(rowId);
    if (res && col?.system) {
      switch (col.system) {
        case "start":
          return res.start;
        case "finish":
          return res.finish;
        /**
         * ⚠⚠ **A finished row's float is BLANK (`null`), and it reaches a rule as
         * `undefined` — never as `null`.** `compare()` reads a number through
         * `Number(raw)`, and `Number(null)` is **0**: "Total float less than 5"
         * would have matched every finished row, painting history amber as if it
         * were nearly critical. `Number(undefined)` is NaN, so no comparison
         * matches and `isEmpty` does — a finished row has no float to compare.
         * Ruled 2026-10-02 (blank, as the established schedulers show it).
         */
        case "totalFloat":
          return res.totalFloat ?? undefined;
        case "freeFloat":
          return res.freeFloat ?? undefined;
        case "critical":
          return res.critical;
        /**
         * ⚠⚠ **DIVIDED BY 100 — and omitting it rendered "4000%" ON SCREEN.**
         *
         * The engine's `percentCompleteDuration` is **0–100** by design: the
         * `TaskInput` seam documents it, `bridge.ts` converts the authored cell
         * up to it, and `progressLine.ts`, `plot.ts` and `Gantt.tsx` all divide
         * it back down. **That scale is right and is not what changed.**
         *
         * What was wrong is handing it to a consumer told the column is
         * `type: "percent"`, because an AUTHORED percent cell holds **0–1** —
         * `formatCell` multiplies by 100. Every consumer that FORMATS what this
         * reader returns was showing a 100× error: `render/grid/group.ts` keyed
         * groups as **"4000%"** (and its sum/mean aggregates likewise), and
         * `render/gantt/barLabels.ts` put the same on a bar.
         *
         * ⚠ The grid CELL was never wrong — `derivedCellText` appends `%` to the
         * engine value and never touches `formatCell`. **The cell and the group
         * header disagreed, and only the cell was ever looked at.**
         *
         * ⚠⚠ This may NOT ship without `threshold()` above. Alone it fixes the
         * formatters and breaks rules on this column, which previously worked by
         * coincidence — a loud defect traded for a silent one.
         */
        case "percentCompleteDuration":
          return res.percentCompleteDuration / 100;
      }
    }
    // §5.2's variance columns are derived too, so a rule can key off them —
    // "finish variance > 5 → amber" is the report a scheduler actually wants.
    // ⚠ `null` here is UNBASELINED, and `isEmpty` matching it is correct: we
    // never said what this row was meant to do, so it cannot be late.
    if (col?.system && (BASELINE_COLUMNS as readonly string[]).includes(col.system)) {
      return baselineCellValue(col.system, rowId, res, baseline ?? undefined) ?? undefined;
    }
    return rowById.get(rowId)?.cells[columnId];
  };
  read.typeOf = (columnId: string) => columnById.get(columnId)?.type;
  read.todayIso = todayIso ?? localToday();
  return read;
}

/**
 * §3.5 — "each shows a live count of matching rows". A rule that matches nothing
 * is usually a rule whose column was renamed, and the count is the only way the
 * author finds out.
 */
export function matchCounts(rules: FormatRule[], rowIds: string[], read: ValueReader): Map<string, number> {
  const out = new Map<string, number>();
  for (const rule of rules) {
    out.set(rule.id, rowIds.filter((id) => ruleMatches(rule, id, read)).length);
  }
  return out;
}

/**
 * Which of a rule's properties never win anywhere — `spec.md` §3.8.
 *
 * "Where a later rule sets a property an earlier one already set, the later one
 * is marked as shadowed *for that property*. It is not an error — §3.5's
 * per-property resolution makes it ordinary — but a list where three rules all
 * set bar fill and only the first ever applies should say so."
 *
 * ⚠ **Computed against the ROWS, not against the rule list alone.** Two rules
 * can both set `barFill` and neither shadow the other, because their conditions
 * select different rows; a static read of the list would report a conflict that
 * does not exist and train people to ignore the warning. A property is reported
 * only when the rule sets it and **no row anywhere** resolves that property to
 * this rule.
 *
 * ⚠ A rule matching NO rows has every property shadowed by this measure, which
 * would be a second, noisier way of saying what §3.5's match count already says
 * plainly. Those are left out — `matchCounts` owns that message.
 *
 * ⚠ **And judged in the context each property is actually resolved in.** Bar
 * properties belong to the row and resolve column-less (`Gantt.tsx`); cell
 * properties only ever resolve WITH a column (`Grid.tsx` passes `col.id`), and
 * §3.5 scopes a rule "to the whole row or named columns". Judging a cell
 * property column-lessly makes every rule contend with every other regardless of
 * scope, so two rules painting two different columns report the second as dead —
 * the same cries-wolf failure the row dimension is careful to avoid.
 */
export function shadowedProperties(
  rules: FormatRule[],
  rowIds: string[],
  read: ValueReader,
  /** The sheet's columns. Required: without them no cell property can be judged. */
  columnIds: string[],
  overrides: Record<string, RowFormat> = {},
  activeViewId?: string | null,
): Map<string, Set<keyof RowFormat>> {
  const out = new Map<string, Set<keyof RowFormat>>();
  for (const [ruleId, props] of shadowSources(rules, rowIds, read, columnIds, overrides, activeViewId)) {
    out.set(ruleId, new Set(props.keys()));
  }
  return out;
}

/**
 * The same question, answered with the WINNER named — `spec.md` §3.8.
 *
 * "**Which rule won**, per property, for any row — the same question §4.9
 * answers for dates. 'Why is this row amber' must have an answer that names a
 * rule."
 *
 * Returns, per rule, each property it sets that never wins anywhere, mapped to
 * whatever beat it: another rule's id, or `OVERRIDE` for a §6.2 per-bar
 * override. `shadowedProperties` is this with the winners dropped.
 *
 * ⚠ **The winner named is the one seen on the FIRST row where this rule matched
 * and lost.** Two different rules can beat the same property on different rows,
 * and naming them all would be a list nobody reads. The first is the useful
 * answer: it is the rule to look at, and the panel says "matches N rows" beside
 * it so the reader knows this is one row's story rather than the whole sheet's.
 */
export function shadowSources(
  rules: FormatRule[],
  rowIds: string[],
  read: ValueReader,
  columnIds: string[],
  overrides: Record<string, RowFormat> = {},
  activeViewId?: string | null,
): Map<string, Map<keyof RowFormat, string>> {
  const out = new Map<string, Map<keyof RowFormat, string>>();
  const enabled = rules.filter((r) => r.enabled && ruleAppliesToView(r, activeViewId));
  if (enabled.length === 0) return out;

  // ⚠ A column affects resolution ONLY through which rules are in scope for it,
  // so columns sharing an in-scope set resolve identically and one stands for
  // all of them. That keeps this O(rows x distinct scopes) instead of
  // O(rows x columns) — `rules.list` is a live read, and §12's pipeline is
  // already superlinear at 16k rows without this adding a column factor.
  const byScope = new Map<string, string>();
  for (const columnId of columnIds) {
    const key = enabled.map((r) => (isInScope(r, columnId) ? "1" : "0")).join("");
    if (!byScope.has(key)) byScope.set(key, columnId);
  }
  const representatives = [...byScope.values()];

  // Every property each rule actually sets, and which of them ever wins.
  const declared = new Map<string, Set<keyof RowFormat>>();
  const won = new Map<string, Set<keyof RowFormat>>();
  const matches = new Map<string, number>();
  for (const rule of enabled) {
    declared.set(
      rule.id,
      new Set(FORMAT_PROPERTIES.filter((p) => rule.format[p] !== undefined)),
    );
    won.set(rule.id, new Set());
    matches.set(rule.id, 0);
  }

  /** rule id → property → who beat it, on the first row where that was seen. */
  const beatenBy = new Map<string, Map<keyof RowFormat, string>>();
  for (const rule of enabled) beatenBy.set(rule.id, new Map());

  /** Record a resolved context: who won each property, and who lost it here. */
  const observe = (
    sourceByProperty: Partial<Record<keyof RowFormat, string>>,
    rowId: string,
    /** The context's column, or undefined for the row (bar) context. */
    columnId: string | undefined,
  ) => {
    for (const [rawProp, winnerId] of Object.entries(sourceByProperty)) {
      const prop = rawProp as keyof RowFormat;
      // The row context settles bar properties and only those.
      if (columnId === undefined && !isBarProperty(prop)) continue;
      won.get(winnerId as string)?.add(prop);
      // Everyone else who sets this property and matches this row LOST it here.
      for (const rule of enabled) {
        if (rule.id === winnerId) continue;
        if (!declared.get(rule.id)?.has(prop)) continue;
        if (!ruleMatches(rule, rowId, read)) continue;
        // ⚠ A rule out of scope for this column did not lose — it never
        // contended. Recording a loss here would name an innocent rule as the
        // cause and send the reader to reorder something that is working; the
        // real answer for a rule scoped to a column that is not here is
        // `UNSCOPED`.
        if (columnId !== undefined && !isInScope(rule, columnId)) continue;
        const losses = beatenBy.get(rule.id);
        if (losses && !losses.has(prop)) losses.set(prop, winnerId as string);
      }
    }
  };

  for (const rowId of rowIds) {
    for (const rule of enabled) {
      if (ruleMatches(rule, rowId, read)) matches.set(rule.id, (matches.get(rule.id) ?? 0) + 1);
    }

    // The row context settles the BAR properties, and only those: a cell
    // property resolved here would ignore every rule's column scope.
    observe(resolveFormat(rules, rowId, read, undefined, overrides[rowId], activeViewId).sourceByProperty, rowId, undefined);

    // One cell context per distinct scope settles the cell properties.
    // `resolveFormat` never emits a bar property here, so nothing double-counts.
    for (const columnId of representatives) {
      observe(resolveFormat(rules, rowId, read, columnId, overrides[rowId], activeViewId).sourceByProperty, rowId, columnId);
    }
  }

  for (const rule of enabled) {
    // A rule nothing matches is the match count's story, not this one.
    if ((matches.get(rule.id) ?? 0) === 0) continue;
    const dead = [...(declared.get(rule.id) ?? [])].filter((p) => !won.get(rule.id)?.has(p));
    if (!dead.length) continue;
    const losses = beatenBy.get(rule.id);
    out.set(
      rule.id,
      // ⚠ A property can be dead with no winner recorded: a rule scoped to a
      // column the sheet does not have loses to nobody, it simply never
      // resolves. `UNSCOPED` says that rather than naming an innocent rule.
      new Map(dead.map((p) => [p, losses?.get(p) ?? UNSCOPED])),
    );
  }
  return out;
}

/**
 * The "winner" of a property that no rule won — see `shadowSources`.
 *
 * A rule scoped to a column that does not exist on this sheet is dead without
 * being beaten by anything, and naming an unrelated rule as the cause would send
 * the reader to fix the wrong thing.
 */
export const UNSCOPED = "unscoped";

/** One resolved property on one row, and what supplied it. */
export interface PropertyProvenance {
  property: keyof RowFormat;
  /** The value that won — so the panel can show the colour it is describing. */
  value: unknown;
  /** A rule id, or `OVERRIDE` for a §6.2 hand-painted bar. */
  source: string;
  /**
   * The columns in which this source wins, or `null` for a BAR property.
   *
   * ⚠ `null` is not "all columns" — it means the question has no column. A bar
   * belongs to the row, so its answer is one answer; a cell property genuinely
   * can resolve to different rules in different columns once §3.5's scoping is
   * used, and flattening that would be a lie in exactly the direction §3.8
   * warns about.
   */
  columns: string[] | null;
}

/**
 * Why does THIS row look like this — `spec.md` §3.8, the per-row half.
 *
 * "**Which rule won**, per property, for any row — the same question §4.9
 * answers for dates. 'Why is this row amber' must have an answer that names a
 * rule."
 *
 * ⚠ Computed here rather than in the panel, on §4.9's precedent: an explanation
 * assembled by a renderer is one the other renderer, the export and any agent
 * surface cannot ask for. `shadowSources` answers this per RULE ("what of mine
 * never lands"); this answers it per ROW ("what am I looking at").
 *
 * ⚠ **Only properties that actually resolve appear.** A row is not a list of
 * thirteen mostly-empty slots, and printing "bar dash — nothing" twelve times
 * would bury the one line the reader came for.
 */
export function rowProvenance(
  rules: FormatRule[],
  rowId: string,
  read: ValueReader,
  columnIds: string[],
  override?: RowFormat,
  activeViewId?: string | null,
): PropertyProvenance[] {
  const out: PropertyProvenance[] = [];

  // The bar belongs to the row: one context, one answer.
  const row = resolveFormat(rules, rowId, read, undefined, override, activeViewId);
  for (const prop of FORMAT_PROPERTIES) {
    const source = row.sourceByProperty[prop];
    if (source === undefined || !isBarProperty(prop)) continue;
    out.push({ property: prop, value: row.format[prop], source, columns: null });
  }

  // Cell properties resolve per column, and the answer may differ per column.
  // Grouped by (property, source) so the common case — no column-scoped rules
  // anywhere, so every column agrees — collapses to one line per property.
  const groups = new Map<string, { prop: keyof RowFormat; value: unknown; source: string; columns: string[] }>();
  for (const columnId of columnIds) {
    const cell = resolveFormat(rules, rowId, read, columnId, override, activeViewId);
    for (const prop of FORMAT_PROPERTIES) {
      const source = cell.sourceByProperty[prop];
      if (source === undefined) continue;
      // ⚠ `\u0000` as an ESCAPE, never a literal NUL byte. Written literally, it
      // makes this whole file BINARY to `rg` (which prints no lines) and silent to
      // `grep` (which prints nothing and exits as if the identifier simply is not
      // here) — so a search for `barShape` in the file that defines `RowFormat`
      // came back empty and read as "that property does not exist". The same bug
      // has now been fixed in `sync-core/room.ts` (x5), the control plane's
      // `pool.ts`, and `engine/formula/evaluate.ts` (x3). The string value and any
      // hash of it are byte-identical; only the SOURCE encoding changes.
      const key = `${prop}\u0000${source}`;
      const hit = groups.get(key);
      if (hit) hit.columns.push(columnId);
      else groups.set(key, { prop, value: cell.format[prop], source, columns: [columnId] });
    }
  }
  // FORMAT_PROPERTIES order, so the list reads the same way every time rather
  // than in whatever order the columns happened to produce.
  for (const prop of FORMAT_PROPERTIES) {
    for (const g of groups.values()) {
      if (g.prop !== prop) continue;
      out.push({ property: prop, value: g.value, source: g.source, columns: g.columns });
    }
  }
  return out;
}
