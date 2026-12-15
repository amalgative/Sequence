import type { Sheet } from "../../model";
import { activeBaseline } from "../../model/baseline";
import { isResourced } from "../../model/assignment";
import { ownerReaderFor } from "../../model/owner";
import { occurrenceRowIds } from "../../model/recurrence";
import { calendarsFor, sheetToScheduleInput } from "../bridge";
import type { ScheduleResult } from "./types";
import { checkQuality, thresholdsFrom, type CheckResult } from "./quality";

/**
 * §5.4's quality check for a sheet, with the person's own settings — THE one call.
 *
 * ⛔ It had two copies (the `schedule.checkQuality` action and the Quality panel), each passing the
 * same six options, and §12.2's quality widget would have been a third. A dashboard grading the
 * programme differently from the panel beside it is the divergence the shared threshold helper
 * already existed to stop; this finishes the job for the rest of the options.
 */
export function qualityChecksFor(
  sheet: Sheet,
  derived: ScheduleResult | null,
  quality: { highDays: number; tolerancePercent: number; checksSkipped: string[] },
): CheckResult[] | null {
  if (!derived) return null;
  const occurrences = occurrenceRowIds(sheet);
  // ⚠⚠ The SHEET's calendars, the ones `derived` was scheduled on (`scheduleSheet` asks
  // `calendarsFor` too). With none, the input fell back to the built-in Mon–Fri, and DCMA 12 — which
  // re-runs the engine on this input — compared a finish planned on the wrong week with the real one.
  return checkQuality(sheetToScheduleInput(sheet, calendarsFor(sheet)), derived, {
    // §5.4's thresholds, authored at WORKSPACE scope (Scheduling ▸ Quality).
    ...thresholdsFrom(quality),
    // §18.2.1's "which DCMA checks run" — a skip list, so an empty one grades everything.
    skipChecks: quality.checksSkipped,
    baseline: activeBaseline(sheet),
    // §5.4's M3. ⚠ `undefined` on a sheet with no Owner column → `notApplicable`, not a failure.
    ownerOf: ownerReaderFor(sheet),
    // DCMA 10. ⚠ Only when §7.2's resourcing is ON, so an opted-out programme reports
    // `notApplicable` rather than failing every row.
    isResourced: sheet.resourcingEnabled ? (rowId) => isResourced(sheet.assignments, rowId) : undefined,
    // 0.6.5's recurring tasks: occurrences have no logic by design, so checks 1 and 6 leave them out.
    isOccurrence: occurrences.size > 0 ? (rowId) => occurrences.has(rowId) : undefined,
    labelOf: (rowId) => {
      const idx = sheet.rows.findIndex((r) => r.id === rowId);
      if (idx < 0) return undefined;
      const nameCol = sheet.columns[0]?.id;
      const rawName = nameCol ? sheet.rows[idx]!.cells[nameCol] : undefined;
      const name = typeof rawName === "string" ? rawName.trim() : "";
      return name ? `Row ${idx + 1} (${name})` : `Row ${idx + 1}`;
    },
  });
}
