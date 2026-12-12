/**
 * §8.2's accrual modes — when a fixed cost lands against a row's span.
 *
 * ⚠ Its own module rather than a corner of `costSettings.ts`, which is
 * specifically about which EAC FORMULA a programme persists. An accrual mode is
 * a property of a cost, not a setting of the programme.
 */
/**
 * ⚠⚠ **Declared HERE and not in `engine/`, 2026-08-23.** It lived in
 * `engine/cost.ts` and `model/dropdownValues.ts` imported it — one of `plan.md` §5's
 * seven `model → engine` crossings, and one of the two that were a **misfiled
 * CONSTANT** rather than a misfiled module or a real inversion. `plan.md` §5
 * defines `model/` as *"types + zod schemas. The vocabulary"*, and a closed list
 * of literal strings is exactly that; `model/column.ts`'s `COLUMN_TYPES` is the
 * precedent. The engine imports it from here now, which is the direction the
 * rule already allows.
 */
/** §8.2's "at start, at finish, or prorated across the span". */
export const ACCRUALS = ["start", "finish", "prorated"] as const;
export type Accrual = (typeof ACCRUALS)[number];
