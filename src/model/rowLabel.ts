import type { Column } from "./column";
import type { Row } from "./row";

/**
 * What to CALL a row in a sentence — §5.3, and the one place that decides it.
 *
 * ⚠⚠ **THIS RULE HAD FOUR COPIES AND ONE TEST.** Written out longhand in
 * `state/notificationsStore.ts`'s `nameOf`, twice in `conductor/actions.ts`, and
 * again in `ui/panels/RecoveryPanel.tsx`. Only the first was guarded — by sweep
 * fourteen, after the defect had **already shipped once** — and the 2026-09-02 sweep
 * of `conductor/` found every mutant in the other two surviving.
 *
 * ⚠⚠ **The defect it shipped is worth stating, because it is not obvious from the
 * code.** Flip the comparisons to `!==` and the condition becomes **always true** —
 * no value is simultaneously not-null, not-undefined and not-`""` — so every
 * sentence names the row by its id: *"row_5045801a90a5425e943866 is 11 days past its
 * finish"*. `alertRecorder.test.ts` records that §5.3 counts that as broken, and that
 * it was found by DRIVING the app rather than by any test.
 *
 * ⚠ **Falls back to the id rather than to blank or a sentinel.** An unnamed row still
 * has to be identifiable in a sentence; §5.3's alerts learned that the hard way,
 * naming every row by something nobody could read.
 *
 * ⚠ **The NAME column is `columns[0]` by position**, which is this product's
 * convention rather than a marker on the column — the same assumption every caller
 * already made. It is stated here once instead of four times, so a future change to
 * how the name column is identified has one site rather than four.
 *
 * ⛔ **Do not inline this rule again.** `rowLabel.test.ts` carries a source guard
 * that fails if a fifth copy appears — the treatment `model/duration.isMilestone`
 * needed when the same shape turned out to have six copies and the function named
 * after it had none.
 */
export function rowLabel(rows: readonly Row[], columns: readonly Column[], rowId: string): string {
  const row = rows.find((r) => String(r.id) === rowId);
  const nameColumn = columns[0];
  const value = row && nameColumn ? row.cells[nameColumn.id] : null;
  return value === null || value === undefined || value === "" ? rowId : String(value);
}
