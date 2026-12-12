/**
 * Durations — `spec.md` §4.2, ROADMAP 1.2.
 *
 * `5d`, `40h`, `2w`, `1mo` consume **working time** on the applicable calendar.
 * `3ed` consumes **calendar time** and ignores every calendar — the correct way
 * to model curing, drying, lead times and contractual periods that do not care
 * whether it is a Sunday. Getting that distinction wrong is how a 28-day
 * concrete cure silently becomes 28 working days, which is five and a half
 * weeks, and nobody notices until the pour is late.
 */

export interface Duration {
  /** Whole days. Working days unless `elapsed`. */
  days: number;
  /** True for `ed` — calendar days, no calendar applied. */
  elapsed: boolean;
}

const RE = /^\s*(\d+(?:\.\d+)?)\s*(ed|edays?|d|days?|h|hours?|w|weeks?|mo|months?)?\s*$/i;

/** Days per unit. Weeks and months are *working* weeks/months by convention. */
const WORKDAYS_PER_WEEK = 5;
const WORKDAYS_PER_MONTH = 20;

export const MILESTONE: Duration = { days: 0, elapsed: false };

/**
 * Parse a duration. `hoursPerDay` converts `h` and defaults to 8 — pass the
 * row's calendar value so a 10-hour-day calendar reads `40h` as 4 days, not 5.
 */
export function parseDuration(input: string | number, hoursPerDay = 8): Duration {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input < 0) throw new Error(`Bad duration: ${input}`);
    return { days: input, elapsed: false };
  }
  const m = RE.exec(input);
  if (!m) throw new Error(`Cannot read duration ${JSON.stringify(input)} — try "5d", "2w" or "3ed"`);
  const value = Number(m[1]);
  const unit = (m[2] ?? "d").toLowerCase();

  if (unit === "ed" || unit.startsWith("eday")) return { days: value, elapsed: true };
  if (unit === "h" || unit.startsWith("hour")) {
    return { days: value / hoursPerDay, elapsed: false };
  }
  if (unit === "w" || unit.startsWith("week")) {
    return { days: value * WORKDAYS_PER_WEEK, elapsed: false };
  }
  if (unit === "mo" || unit.startsWith("month")) {
    return { days: value * WORKDAYS_PER_MONTH, elapsed: false };
  }
  return { days: value, elapsed: false };
}

export function formatDuration(d: Duration): string {
  return `${d.days}${d.elapsed ? "ed" : "d"}`;
}

/**
 * **A duration of zero is a milestone** — a point in time rather than a span.
 *
 * ⚠⚠ **THIS SAID "nothing in the product calls it" AND IT WAS TRUE FOR MONTHS.**
 * A mutation flipping it to `d.days !== 0` left the entire suite green, which is
 * how it surfaced. ⚠ **The docblock's advice was also exactly backwards:** it
 * said *"the rule to change is `schedule.ts`'s"* and told the reader this copy
 * was harmless. **There were SIX copies of the rule, not two** — `schedule.ts`
 * twice (the `role` and the milestone finish-snap), `calendar/calendar.ts`,
 * `export/scheduleXml.ts`, `export/xer.ts`, and this. A session changing what a
 * milestone is would have had to find five of them by reading.
 *
 * ✅ **All five now call this, 2026-09-01.** The function that only LOOKED
 * authoritative is the one place the rule is written. ⚠ `engine/triangle.ts`
 * does NOT, deliberately: its `durationDays <= 0` is a defensive floor against
 * `Math.round` producing zero, not a question about milestones, and its docblock
 * cited this function while meaning that.
 *
 * ⚠ **It takes a `Duration` OR a bare number of days**, because the callers have
 * both: the engine carries `durationDays: number` and the model carries a parsed
 * `Duration`. Two functions would be two places for the rule to drift, which is
 * the whole defect being fixed.
 *
 * ⚠ It stays a predicate over a raw duration, which is the one thing
 * `task.role` cannot answer: before a schedule has been run there is no task to
 * have a role.
 */
export function isMilestone(d: Duration | number): boolean {
  return (typeof d === "number" ? d : d.days) === 0;
}

/**
 * ⚠⚠ **Declared HERE and not in `engine/`, 2026-08-23.** It lived in
 * `engine/triangle.ts` and `model/dropdownValues.ts` imported it — one of `plan.md` §5's
 * seven `model → engine` crossings, and one of the two that were a **misfiled
 * CONSTANT** rather than a misfiled module or a real inversion. `plan.md` §5
 * defines `model/` as *"types + zod schemas. The vocabulary"*, and a closed list
 * of literal strings is exactly that; `model/column.ts`'s `COLUMN_TYPES` is the
 * precedent. The engine imports it from here now, which is the direction the
 * rule already allows.
 */
/** §7.4's three modes. ⚠ `fixedDuration` is the default — see the header. */
export const DURATION_TYPES = ["fixedDuration", "fixedUnits", "fixedWork"] as const;
export type DurationType = (typeof DURATION_TYPES)[number];
