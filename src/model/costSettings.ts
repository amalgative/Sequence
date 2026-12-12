/**
 * §8.5's per-programme cost settings.
 *
 * Today this holds one thing: which EAC formula the programme forecasts with.
 *
 * ## ⚠⚠ Why the SHEET and not a view — decided by the owner 2026-08-13
 *
 * §8.5 says the formula is "selectable" and does not say what remembers the
 * selection. `RowDetailPanel` kept it in `useState` deliberately while that was
 * open, because promoting it to a field would have answered the question by
 * accident — the trap §6.2's `pxPerDay` is still parked to avoid.
 *
 * The answer is the sheet, for three reasons worth keeping:
 *
 * 1. **An EAC formula is an ASSUMPTION about the programme, not a way of
 *    looking at it.** Every other thing a `ViewSchema` remembers is
 *    presentation — columns, filter, sort, timescale, bar labels, row height.
 *    "How will the remaining work perform" is not in that family.
 * 2. **§8.5's own fear.** "An unlabelled EAC is a number three people will
 *    compute three ways." Storing it per view institutionalises exactly that
 *    disagreement *inside one file*: two saved views of one programme could
 *    quote different forecasts and both be right.
 * 3. **Reports.** §8.5 requires the formula to be "named on every report that
 *    carries an EAC". A report is produced from the sheet and a template and
 *    never from a screen view, so a view-scoped formula would leave a report
 *    with no defensible source to name. ⚠ No report carries an EAC *yet* —
 *    checked, `src/output/` has none — so this is about where it is heading
 *    rather than a clause being broken today.
 *
 * ⚠ The picker stays exactly where it was. This decides what PERSISTS, not what
 * is selectable, and comparing two formulas is still one click.
 */

import { z } from "zod";

/**
 * ⚠⚠ **Declared HERE and not in `engine/`, 2026-08-23.** It lived in
 * `engine/earnedValue.ts` and `model/costSettings.ts` imported it — one of `plan.md` §5's
 * seven `model → engine` crossings, and one of the two that were a **misfiled
 * CONSTANT** rather than a misfiled module or a real inversion. `plan.md` §5
 * defines `model/` as *"types + zod schemas. The vocabulary"*, and a closed list
 * of literal strings is exactly that; `model/column.ts`'s `COLUMN_TYPES` is the
 * precedent. The engine imports it from here now, which is the direction the
 * rule already allows.
 */
/** §8.5's "selectable formula". */
export const EAC_FORMULAS = ["cpi", "spiCpi", "remainingAtBudget"] as const;
export type EacFormula = (typeof EAC_FORMULAS)[number];


export const CostSettingsSchema = z
  .object({
    /**
     * §8.5's selectable EAC formula, remembered for the programme.
     *
     * ⚠ `cpi` is the default because it is the one every scheduler recognises
     * and it is what the panel already assumed. Changing the DEFAULT would
     * silently restate every existing programme's forecast, which is the one
     * thing a forecast must never do.
     */
    eacFormula: z.enum(EAC_FORMULAS).default("cpi"),
  })
  .strict();

export type CostSettings = z.infer<typeof CostSettingsSchema>;
