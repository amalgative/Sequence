/**
 * What the menu bar and the app toolbar grey by, subscribed ONCE for both (2026-10-06).
 *
 * ⚠⚠ **One hook, two renderers.** The menu subscribed to the stacks and the view to grey its items;
 * the toolbar subscribed to the stacks alone, so a greyed toolbar button had no reason to give. Two
 * hand-kept lists of subscriptions are the two-copies defect `actionAvailability.ts` exists to
 * prevent: the day one grew a field the other would grey by a stale view.
 *
 * ⚠ Each field is its own subscription, so an unrelated view change (a scroll, a zoom) does not
 * re-render either bar.
 */

import { useSheetStore } from "../store/sheetStore";
import { useCollabStore } from "../state/collabStore";
import { timelineWindow, todayLocal, todayOffTimeline, type DerivedLike } from "../render/gantt/viewport";
import type { Availability } from "./actionAvailability";
import type { Selection } from "../store/sheetStore";
import type { Sheet } from "../model";
import { selectedInDisplayOrder } from "../store/displayOrder";
import { linkSelectionWhy, unlinkSelectionWhy } from "../model/linkChain";
import { isHammockRow } from "../model/hammockCell";

/**
 * Why Today cannot scroll on this schedule's timeline, or null — the same window and the same
 * sentence `view.today` and `Mod+T` refuse with (`ScheduleView.tsx`).
 *
 * ⚠ Remembered for the last schedule result and day: a selector runs on EVERY store change, and
 * walking every task for the window on each keystroke is waste when the result has not changed.
 * The day is part of the key, so a session left open past midnight is asked again.
 */
let last: { derived: DerivedLike | null | undefined; day: string; off: string | null } | null = null;
export function todayOffFor(derived: DerivedLike | null | undefined): string | null {
  const day = todayLocal();
  if (last && last.derived === derived && last.day === day) return last.off;
  const win = timelineWindow(derived);
  const off = win ? todayOffTimeline(day, win) : null;
  last = { derived, day, off };
  return off;
}

/**
 * Why *Link selected tasks* and *Unlink selected tasks* would refuse the selection as it stands —
 * the actions' own rule and sentence (`model/linkChain.ts`), over the selected rows AS SHOWN
 * (`store/displayOrder.ts`), as the actions read them. Remembered for the last sheet, selection and
 * view, for the reason `todayOffFor` is: a selector runs on every store change.
 */
let lastLink: { sheet: Sheet; selection: Selection; view: unknown; why: { link: string | null; unlink: string | null } } | null = null;
export function linkWhysFor(sheet: Sheet, selection: Selection, view: unknown): { link: string | null; unlink: string | null } {
  if (lastLink && lastLink.sheet === sheet && lastLink.selection === selection && lastLink.view === view) return lastLink.why;
  const rows = selectedInDisplayOrder(selection, sheet);
  const why = { link: linkSelectionWhy(sheet, rows), unlink: unlinkSelectionWhy(sheet, rows) };
  lastLink = { sheet, selection, view, why };
  return why;
}

export function useAvailability(): Availability {
  const canUndo = useSheetStore((s) => s.past.length > 0);
  const canRedo = useSheetStore((s) => s.future.length > 0);
  const todayOff = useSheetStore((s) => todayOffFor(s.derived));
  const nothingSelected = useSheetStore((s) => !s.selection.rowId);
  const search = useSheetStore((s) => s.view.search);
  const filter = useSheetStore((s) => s.view.filter);
  const sort = useSheetStore((s) => s.view.sort);
  const groupBy = useSheetStore((s) => s.view.groupBy);
  const collapsed = useSheetStore((s) => s.view.collapsed);
  const criticalOnly = useSheetStore((s) => s.view.criticalOnly);
  const trace = useSheetStore((s) => s.view.trace);
  const rows = useSheetStore((s) => s.sheet.rows);
  const baselines = useSheetStore((s) => s.sheet.baselines.length);
  const linkWhy = useSheetStore((s) => linkWhysFor(s.sheet, s.selection, s.view).link);
  const unlinkWhy = useSheetStore((s) => linkWhysFor(s.sheet, s.selection, s.view).unlink);
  const setHammockWhy = useSheetStore((s) => {
    if (!s.sheet.scheduleEnabled) return "This sheet has no schedule.";
    if (!s.selection.rowId) return "Select a row first.";
    if (s.sheet.rows.some((r) => r.parentId === s.selection.rowId)) return "A summary derives its dates from its children.";
    return null;
  });
  const clearHammockWhy = useSheetStore((s) => {
    if (!s.selection.rowId || !isHammockRow(s.sheet, String(s.selection.rowId))) {
      return "Select a hammock row to convert it back to a task.";
    }
    return null;
  });
  const scenarioOpen = useSheetStore((s) => s.scenarioEdit !== null);
  // 0.6.6 — Share needs a shared session; Look at needs a colleague's shared scenario.
  const inRoom = useCollabStore((s) => s.room !== null);
  const roomScenarios = useSheetStore((s) => s.sharedScenarios.some((r) => !r.mine));
  const documentOpen = useSheetStore((s) => s.documentOpen);
  return {
    state: {
      canUndo,
      canRedo,
      todayOff,
      nothingSelected,
      linkWhy,
      unlinkWhy,
      setHammockWhy,
      clearHammockWhy,
      scenarioOpen,
      inRoom,
      roomScenarios,
      documentOpen,
    },
    idle: { view: { search, filter, sort, groupBy, collapsed, criticalOnly, trace }, rows, baselines },
  };
}
