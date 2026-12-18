import { store } from "./context";
import { activeBaseline } from "../../model/baseline";
import { hasTauri } from "../../ipc/commands";
import { useOutputStore } from "../../state/outputStore";
import { projectCalendarForPlot, type PlotInput } from "../../output/plotTypes";
import { plotCalendarsFor } from "../../output/plotCalendars";
import { revisedBudgetTitleNote } from "../../engine/changeControl";
import { ensureFamilyLoaded, faceMeasurer, fallbackNote } from "../../output/faceStore";
import { scheduleSheet } from "../../engine/bridge";
import type { Sheet } from "../../model/sheet";

/** Everything §12 needs from the current sheet, assembled once. */
/**
 * The template a plot will use — the ONE place that decides, so
 * `readyPlotContext` below cannot resolve a different one from `plotContext`.
 */
export function plotTemplate(templateId?: string) {
  const out = useOutputStore.getState();
  return out.templates.find((t) => t.id === (templateId ?? out.activeId));
}

/**
 * §12.7 — load the template's typeface, THEN build the context.
 *
 * ⚠⚠ **Order matters and it is the whole reason this exists.** `plotContext`
 * captures `faceMeasurer(template.type.family)` at build time, so a face that
 * arrives afterwards is a face the measurer never saw: the text would be fitted
 * with the fallback's metrics and drawn with the real one. `faceStore`'s own
 * header makes the same argument about load-at-start versus load-at-export.
 *
 * ⚠ A no-op unless the machine has the family and it is not loaded yet, and it
 * never fails a plot: an unavailable typeface falls back, said out loud by
 * `resolveFamily`, rather than refusing to produce a page.
 */
/** `{ fontNote }` when the template's typeface fell back — invariant 8, a substitution is said. */
export function fontNoteOf(template: { type: { family: string } }): { fontNote?: string } {
  const note = fallbackNote(template.type.family, hasTauri());
  return note ? { fontNote: note } : {};
}

export async function readyPlotContext(templateId?: string, overrideSheet?: Sheet) {
  const t = plotTemplate(templateId);
  if (t) await ensureFamilyLoaded(t.type.family);
  return plotContext(templateId, overrideSheet);
}

export function plotContext(templateId?: string, overrideSheet?: Sheet) {
  const { sheet: activeSheet, sheets, derived: activeDerived } = store();
  const sheet = overrideSheet ?? activeSheet;
  const derived =
    overrideSheet && overrideSheet.id !== activeSheet.id ? scheduleSheet(overrideSheet) : activeDerived;
  if (!derived) return { error: "This sheet has no schedule enabled." as const };
  const template = plotTemplate(templateId);
  if (!template) return { error: `No output template "${templateId}"` as const };
  const baseline = activeBaseline(sheet) ?? null;
  const plotCalendars = plotCalendarsFor(sheet, derived);
  return {
    input: {
      template,
      sheet,
      result: derived,
      baseline,
      calendar: plotCalendars.calendar ?? projectCalendarForPlot(sheet, derived),
      calendarFor: plotCalendars.calendarFor,
      revisedBudgetNote: revisedBudgetTitleNote(sheet, sheets),
      dataDate: sheet.schedule.dataDate ?? undefined,
      // §12.11 wants "who produced it" in the title block. Sequence has no user
      // identity until Phase 4 (§13), so it is left unset and the block omits
      // the line — inventing a name from the settings profile would put a
      // plausible falsehood on a contractual deliverable.
      // §12.11 — the embedded faces' measurer, so an action-driven plot fits its
      // text exactly as the preview does. Absent falls back to the estimator.
      // ⚠ The TEMPLATE'S family: text must be fitted in the face it will be
      // drawn in, or a brand typeface truncates at the shipped face's metrics.
      measure: faceMeasurer(template.type.family) ?? undefined,
      // §6.6 — the Gantt view's underlays, which are the view's and not the template's.
      underlays: store().view.underlays,
      activeViewId: store().view.activeViewId,
    } satisfies PlotInput,
    template,
  };
}
