/**
 * §4.7's headline % Complete — `spec.md` §18.2.1, Scheduling ▸ Progress.
 *
 * §4.7 names three progress columns and says they are *"never conflated"*:
 * **% Complete (Duration)** drives the bar shading, **(Physical)** drives earned
 * value (§8.5), **(Units)** drives resource and cost actuals (§8.4). Those three
 * assignments are fixed and this module does not touch them. What it answers is
 * the clause's other sentence — *"A project chooses which one is the 'headline'
 * for reporting; the others remain visible"* — for the reports that carry
 * exactly ONE percent per row and therefore had already chosen.
 *
 * ⚠⚠ **THREE OF THEM HAD, EACH ON ITS OWN, AND ALL THREE PICKED DURATION.**
 * `lookahead()`'s `percentComplete`, `export/scheduleXml.ts`'s `<PercentComplete>`
 * and `export/xer.ts`'s percent field. A field with one slot makes this
 * decision whether or not anybody authored it; the setting makes it visible.
 *
 * ⚠⚠ **ONE READER, BECAUSE OF THE TWO-SCALE TRAP.** The AUTHORED cell is 0–1
 * (§2.1) and the ENGINE's result is 0–100, they render identically on screen,
 * and this product has already shipped two defects from it in opposite
 * directions — a rule `> 50` that never fired on a cell showing 60%, and a
 * grouped header reading "4000%" beside a cell reading 40%
 * (`model/percentScale.test.ts`). Both exporters carried their own copy of the
 * conversion with a comment explaining it. **A conversion written three times
 * is three chances to write it once wrong**, and the physical and units columns
 * have no engine result at all, so the branch that only ever ran on imported
 * data would have become the branch that runs every time.
 */

import type { Sheet } from "./sheet";
import type { Row } from "./row";
import { percentToEngine } from "./percentScale";

/** Which §2.3 system column each basis reads. */
const COLUMN_FOR = {
  duration: "percentCompleteDuration",
  physical: "percentCompletePhysical",
  units: "percentCompleteUnits",
} as const;

/**
 * The row's headline percentage, **0–100**, for the basis this sheet chose.
 *
 * ⚠ **Not rounded.** The look-ahead carries the engine's own tenth of a percent
 * and the two interchange formats want an integer; rounding here would take the
 * precision away from the one caller that has a use for it.
 *
 * ⚠ `task` is the engine's result for this row where there is one. On the
 * `duration` basis it is preferred, because it accounts for actuals, elapsed
 * time and the data date in ways the authored cell cannot — that is exactly
 * what both exporters already did. Physical and units are **judgement**, never
 * derived, so they are always read from the cell.
 *
 * ⚠ A missing column, an empty cell or an unparseable one is **0**, not
 * `undefined`. Every caller writes into a slot that must hold a number, and
 * "we do not know" is not expressible in an Schedule XML `<PercentComplete>`.
 */
export function headlinePercentOf(
  sheet: Sheet,
  row: Row,
  // ⚠ STRUCTURAL, not `Pick<TaskResult, …>`. `model` may depend on nothing and
  // `architecture.test.ts` keeps both exemption lists empty — importing the
  // engine's type even as a type is a crossing this module does not need.
  task: { percentCompleteDuration: number } | undefined,
): number {
  return percentOf(sheet, row, task, sheet.schedule.headlinePercent);
}

/**
 * The same read at an EXPLICIT basis, ignoring what the project chose.
 *
 * ⚠⚠ **THIS EXISTS BECAUSE ONE EXPORT DERIVES ARITHMETIC FROM THE PERCENTAGE,
 * AND THE HEADLINE MUST NOT REACH IT.** `export/xer.ts` computes
 * `remain_drtn_hr_cnt` as `duration × (1 − pct)` and derives `status_code` from
 * the same number — the XER scheduler refuses a file whose progress and status disagree. A
 * PHYSICAL percentage is judgement about work done, not about time remaining;
 * letting it set the remaining duration would change the schedule the file
 * expresses, which is a far larger claim than "which number a report shows".
 * So XER reads the headline for its ONE reported field and `"duration"` for the
 * two derived ones. **Measured, not reasoned about after the fact**: the first
 * wiring moved `remain_drtn_hr_cnt` from 48 hours to 8 on a fixture where only
 * the reported column was meant to change.
 */
export function percentOf(
  sheet: Sheet,
  row: Row,
  task: { percentCompleteDuration: number } | undefined,
  basis: "duration" | "physical" | "units",
): number {
  if (basis === "duration" && task) return task.percentCompleteDuration;

  const col = sheet.columns.find((c) => c.system === COLUMN_FOR[basis]);
  if (!col) return 0;
  const raw = row.cells[col.id];
  // ⚠ Numbers AND numeric strings, because that is what the exporters accepted:
  // both read the cell through a `String(v)` helper and multiplied the result,
  // so a number and the string of that number were the same input to them.
  // Narrowing to numbers here would be an unmeasured behaviour change dressed
  // as a tidy-up.
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw !== "" ? Number(raw) : NaN;
  return percentToEngine(Number.isFinite(n) ? n : undefined) ?? 0;
}
