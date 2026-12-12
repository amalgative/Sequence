/**
 * Baselines — `spec.md` §5.1, ROADMAP 3.5.
 *
 * **The sanctioned exception to `plan.md` invariant 2.** Everywhere else a
 * derived value is recomputed and never stored; a baseline exists precisely to
 * freeze derived values, because "what did we say we would do" cannot be
 * recomputed from today's inputs — that is the whole point of having one.
 *
 * Three rules from §5.1, and each has a contractual reason rather than a
 * technical one:
 *
 * 1. **Immutable once taken.** Re-baselining creates a new one; the old is never
 *    overwritten. A baseline is what a delay claim is argued against, so a
 *    baseline that can be edited is worth nothing in the argument.
 * 2. **Named, timestamped and attributed.** "Baseline" tells you nothing six
 *    months on. `Rev C — approved 2026-03-14` does.
 * 3. **A partial baseline records what it covered**, and rows outside it report
 *    as *unbaselined* rather than as zero variance. Zero variance means "on
 *    plan"; no baseline means "we never said". Conflating them is how a
 *    programme reports itself healthy for work nobody ever planned.
 */

import { z } from "zod";
import { idSchema } from "./ids";

export const BaselineRowSchema = z
  .object({
    start: z.string(),
    finish: z.string(),
    /** Working days, as the engine computed them at capture. */
    durationDays: z.number(),
    /**
     * §5.1's **Baseline Cost** — §8.2's total as it stood at capture.
     *
     * ⚠⚠ **`null` is not zero, and the distinction is the whole reason this is
     * nullable.** A baseline taken before §8's costing existed, or over a
     * programme nobody had priced, captured no cost — and a stored `0` would
     * make §8.5's PV read "this work was planned to cost nothing", which is a
     * variance of the entire budget rather than an absent baseline. The same
     * rule §5.1 applies to dates: blank means "we never said".
     *
     * ⚠ `.default(null)` so every baseline captured before 2026-08-12 still
     * loads, and reads as uncosted rather than free.
     */
    cost: z.number().nullable().default(null),
  })
  .strict();

export type BaselineRow = z.infer<typeof BaselineRowSchema>;

/**
 * What a CALLER supplies for a row — `cost` optional, filled by the schema.
 *
 * ⚠ The input/output split matters here: `cost` has a `.default(null)`, so the
 * parsed type requires it while the thing you hand in does not. Typing
 * `captureBaseline` on the output would have made every existing caller — and
 * every fixture — supply a `cost: null` they have no opinion about.
 */
export type BaselineRowInput = z.input<typeof BaselineRowSchema>;

export const BaselineSchema = z
  .object({
    id: z.string().min(1),
    /** `Rev C — approved 2026-03-14`, not "Baseline 2". */
    name: z.string().min(1),
    /** ISO instant, supplied by the caller — the model never reads a clock. */
    takenAt: z.string(),
    takenBy: z.string().default(""),
    /** Row id → the dates as they stood. */
    rows: z.record(BaselineRowSchema).default({}),
    /**
     * Whether this covered the whole sheet. A selection baseline is legitimate
     * (§5.1) but must not let the rows it skipped look like they were on plan.
     */
    partial: z.boolean().default(false),
    note: z.string().optional(),
  })
  .strict();

export type Baseline = z.infer<typeof BaselineSchema>;

export type VarianceStatus = "onPlan" | "late" | "early" | "unbaselined";

export interface Variance {
  status: VarianceStatus;
  /** `actual − baseline`, in days. **Positive is late** (`spec.md` Conventions). */
  startDays: number | null;
  finishDays: number | null;
  durationDays: number | null;
  baseline: BaselineRow | null;
}

const UNBASELINED: Variance = {
  status: "unbaselined",
  startDays: null,
  finishDays: null,
  durationDays: null,
  baseline: null,
};

/** `dayIndex`'s memo — see the note there. */
const DAY_OF_TEXT = new Map<string, number>();
const DAY_OF_TEXT_LIMIT = 1 << 16;

function dayIndex(date: string): number {
  /**
   * ⚠⚠ **Memoised by the date TEXT, because every variance re-parsed both baseline dates of every
   * row on every evaluation.** §5.3's alert recorder asks `varianceFor` of each row twice per
   * commit (its own slip and its driver's), the grid's variance columns and the Gantt's baseline
   * bars ask again — on a 10,000-row programme that was ~40,000 `Date.parse` calls a keystroke
   * and the largest single cost in the recorder (measured 2026-10-03).
   *
   * ⚠ Keyed by the string rather than by the baseline's identity, deliberately: the answer is a
   * pure function of the text, so this needs no promise that a baseline is never mutated, and it
   * covers the CURRENT side too — the engine hands out the same few thousand date strings
   * (`fromDayIndex` is memoised the same way). A baseline's dates are therefore parsed at most
   * once each, whichever baseline object carries them.
   *
   * ⚠ BOUNDED like `fromDayIndex`'s: a programme spans a few thousand days; past the limit a new
   * date is simply parsed again. `NaN` (an unparseable date) is cached as itself and returned as
   * itself, so a junk baseline date reads exactly as it did.
   */
  const hit = DAY_OF_TEXT.get(date);
  if (hit !== undefined) return hit;
  const day = Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
  if (DAY_OF_TEXT.size < DAY_OF_TEXT_LIMIT) DAY_OF_TEXT.set(date, day);
  return day;
}

/**
 * Compare a row's current dates against a baseline.
 *
 * Calendar days, deliberately: a variance is reported to a client, and "three
 * days late" meaning three *working* days is a distinction that starts arguments
 * rather than settling them.
 */
/**
 * The baseline everything compares against — §5.1's **primary**.
 *
 * ⚠⚠ **Eighteen places hand-resolved this** before 2026-08-22: the CSV and XLSX
 * exporters, `earnedValue`, `bridge`, five actions, the Gantt twice, the row
 * detail panel twice, the quality panel, the notifications store, the output
 * preview, `ScheduleView` and the grid. They all agreed — checked expression by
 * expression before collapsing them, because a silent disagreement would have
 * meant the export showing one baseline's variances while the screen showed
 * another's.
 *
 * ⚠ **The reason to have ONE is §5.1's unbuilt half.** "Any other baseline can
 * be compared against on demand without changing the primary" is not built, and
 * cannot be until *which baseline* is asked in one place — eighteen call sites
 * consulting an override is eighteen chances to miss it. `Schedule ▸ Baselines`
 * offered that comparison as a menu label until the same day; it changed the
 * primary instead.
 *
 * ⚠ The parameter is structural rather than `Sheet`, because three callers hold
 * a sheet whose `schedule` is optional and were already writing `schedule?.` —
 * narrowing here would have pushed a cast into each of them.
 *
 * ⚠⚠ **GENERIC over the baseline, and `engine/earnedValue.ts` is why.** It
 * declares its own sheet shape with a MINIMAL baseline — no `name`, no
 * `takenAt`, no `partial` — so it depends on the least it can. A signature
 * returning the full `Baseline` would have forced that file to widen its
 * contract to satisfy a helper, which is the tail wagging the dog. This returns
 * whatever the CALLER holds.
 */
export function activeBaseline<B extends { id: string }>(
  sheet: {
    schedule?: { primaryBaselineId?: string | null } | null;
    baselines?: readonly B[];
  },
  /**
   * §5.1's **on-demand comparison** — "any other baseline can be compared
   * against on demand **without changing the primary**".
   *
   * ⚠⚠ **This is why the eighteen call sites were collapsed first.** An override
   * consulted in eighteen places is eighteen chances to miss one, and the miss
   * would be silent: the export carrying the primary's variances while the
   * screen showed another's.
   *
   * ⚠ **A DANGLING id falls back to the primary rather than to nothing.** A
   * comparison baseline deleted while selected must not blank every variance
   * column — "we never said" and "you were looking at Rev C" are different
   * answers, and only the first is a fact about the programme (§5.1's
   * unbaselined rule).
   */
  compareBaselineId?: string | null,
): B | undefined {
  const compared = compareBaselineId
    ? sheet.baselines?.find((b) => b.id === compareBaselineId)
    : undefined;
  if (compared) return compared;
  const id = sheet.schedule?.primaryBaselineId;
  if (!id) return undefined;
  return sheet.baselines?.find((b) => b.id === id);
}

export function varianceFor(
  baseline: Baseline | undefined,
  rowId: string,
  current: { start: string; finish: string; durationDays: number } | undefined,
): Variance {
  if (!baseline || !current) return UNBASELINED;
  const b = baseline.rows[rowId];
  if (!b) return UNBASELINED;
  const startDays = dayIndex(current.start) - dayIndex(b.start);
  const finishDays = dayIndex(current.finish) - dayIndex(b.finish);
  return {
    status: finishDays > 0 ? "late" : finishDays < 0 ? "early" : "onPlan",
    startDays,
    finishDays,
    durationDays: current.durationDays - b.durationDays,
    baseline: b,
  };
}

/** The four baseline-derived system columns, so callers can test membership. */
export const BASELINE_COLUMNS = [
  "baselineStart",
  "baselineFinish",
  "startVariance",
  "finishVariance",
  /**
   * §5.1's cost pair. ⚠ Added 2026-08-12, and `varianceColumns.test.ts` asserts
   * every member of this list is a real column that `createScheduleSheet` makes
   * — the check written after four of these sat here with nothing creating them.
   */
  "baselineCost",
  "costVariance",
] as const;

/**
 * A baseline-derived cell's value — §5.2's "variance columns on every row".
 *
 * ⚠ **Derived, never stored** (A5). These read from the baseline and the
 * schedule result; nothing writes them to `row.cells`, which is why they resolve
 * here rather than being computed once and saved.
 *
 * ⚠ **`null` means UNBASELINED, and that is not zero.** HANDOFF's own rule:
 * "zero means on plan; no baseline means we never said". A blank cell is the
 * honest rendering of a row the baseline never covered — a `0` there would
 * report perfect adherence to a plan that was never made.
 */
export function baselineCellValue(
  system: string,
  rowId: string,
  current: { start: string; finish: string } | undefined,
  baseline: Baseline | undefined,
  /**
   * §8.2's total for this row now, for the cost variance.
   *
   * ⚠ Injected rather than read: this module is pure and knows nothing about
   * assignments or rates. Absent means the variance cannot be computed, which
   * renders blank rather than reporting the whole baseline as saved.
   */
  currentCost?: number | null,
): string | number | null {
  // ⚠ `durationDays: 0` is a placeholder, and it is safe ONLY because none of
  // `BASELINE_COLUMNS` reads duration variance. `TaskResult` carries no duration
  // — the engine reports dates — so a "Duration var." column added here would
  // silently report every row as having lost its whole planned duration. If one
  // is ever wanted, the duration has to come from the caller, not from this 0.
  const v = varianceFor(baseline, rowId, current && { ...current, durationDays: 0 });
  if (v.status === "unbaselined") return null;
  switch (system) {
    case "baselineStart":
      return v.baseline?.start ?? null;
    case "baselineFinish":
      return v.baseline?.finish ?? null;
    case "startVariance":
      return v.startDays;
    case "finishVariance":
      return v.finishDays;
    /**
     * ⚠⚠ **Both cost cells are blank unless BOTH figures exist.** An uncosted
     * baseline against a costed row is not a variance of the whole amount, and a
     * costed baseline against an uncosted row is not a saving — each would report
     * the budget as the number, which is the most alarming wrong answer available
     * on a cost report.
     */
    case "baselineCost":
      return v.baseline?.cost ?? null;
    case "costVariance": {
      const before = v.baseline?.cost ?? null;
      if (before === null || currentCost === null || currentCost === undefined) return null;
      return currentCost - before;
    }
    default:
      return null;
  }
}

/** How much of the sheet a baseline actually covers, for an honest header. */
export function coverage(baseline: Baseline, rowIds: string[]): {
  covered: number;
  total: number;
  missing: string[];
} {
  const missing = rowIds.filter((id) => !baseline.rows[id]);
  return { covered: rowIds.length - missing.length, total: rowIds.length, missing };
}

/** Capture. Pure — the caller supplies the instant and the author. */
export function captureBaseline(input: {
  id: string;
  name: string;
  takenAt: string;
  takenBy?: string;
  note?: string;
  rows: Record<string, BaselineRowInput>;
  partial: boolean;
}): Baseline {
  return BaselineSchema.parse({
    ...input,
    takenBy: input.takenBy ?? "",
  });
}

export { idSchema };
