import { store } from "./context";
import { activeBaseline } from "../../model/baseline";
import { hasTauri } from "../../ipc/commands";
import { useOutputStore } from "../../state/outputStore";
import type { PlotInput } from "../../output/plotTypes";
import { revisedBudgetTitleNote } from "../../engine/changeControl";
import { scheduleSheet } from "../../engine/bridge";
import type { Sheet } from "../../model/sheet";

let cachedFallbackNote: ((family: string, hasDesktop: boolean) => string | null) | null = null;

/**
 * The template a plot will use — the ONE place that decides, so
 * `readyPlotContext` below cannot resolve a different one.
 */
export function plotTemplate(templateId?: string) {
  const out = useOutputStore.getState();
  return out.templates.find((t) => t.id === (templateId ?? out.activeId));
}

/** `{ fontNote }` when the template's typeface fell back — invariant 8, a substitution is said. */
export function fontNoteOf(template: { type: { family: string } }): { fontNote?: string } {
  const note = cachedFallbackNote?.(template.type.family, hasTauri());
  return note ? { fontNote: note } : {};
}

export async function readyPlotContext(templateId?: string, overrideSheet?: Sheet) {
  const [{ ensureFamilyLoaded, faceMeasurer, fallbackNote }, { projectCalendarForPlot }, { plotCalendarsFor }] =
    await Promise.all([
      import("../../output/faceStore"),
      import("../../output/plotTypes"),
      import("../../output/plotCalendars"),
    ]);
  cachedFallbackNote = fallbackNote;
  const template = plotTemplate(templateId);
  if (!template) return { error: `No output template "${templateId}"` as const };
  await ensureFamilyLoaded(template.type.family);

  const { sheet: activeSheet, sheets, derived: activeDerived } = store();
  const sheet = overrideSheet ?? activeSheet;
  const derived =
    overrideSheet && overrideSheet.id !== activeSheet.id ? scheduleSheet(overrideSheet) : activeDerived;
  if (!derived) return { error: "This sheet has no schedule enabled." as const };
  const baseline = activeBaseline(sheet) ?? null;
  const plotCalendars = plotCalendarsFor(sheet, derived);
  let qrReviewUrl: string | null = null;
  if (template.showQrReviewLink && sheet.roomId) {
    const [{ useCollabStore }, { buildResourceOpenUrl }] = await Promise.all([
      import("../../state/collabStore"),
      import("../../state/authCallback"),
    ]);
    const collab = useCollabStore.getState();
    if (collab.serverUrl) {
      qrReviewUrl = buildResourceOpenUrl(
        collab.serverUrl,
        { kind: "sequence_room", id: sheet.roomId, label: sheet.name },
        collab.serverInfo?.deepLinks,
      ).webOpenUrl;
    }
  }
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
      measure: faceMeasurer(template.type.family) ?? undefined,
      underlays: store().view.underlays,
      activeViewId: store().view.activeViewId,
      ...(qrReviewUrl ? { qrReviewUrl } : {}),
    } satisfies PlotInput,
    template,
  };
}
