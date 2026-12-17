/**
 * The app toolbar's CONTENTS, as data — ROADMAP 3.5.3.
 *
 * Every button names a registered conductor action, exactly as a menu item does
 * (A13: the toolbar renders the registry, it does not implement anything). So a
 * button greys when the menu would (`actionAvailability.ts`), its chord comes
 * from the same registry the key fires through, and anything here is reachable
 * by an agent under the same name (invariant 9).
 *
 * ## ⚠ What is on it, and what is deliberately not
 *
 * The everyday verbs of somebody maintaining a programme, in seven groups:
 * **Save · Undo, Redo, Copy formatting · Add row, Insert column, Indent, Outdent · Grid, Split, Gantt, Board,
 * Calendar · Zoom out, Zoom in, Zoom to fit, Zoom to selection, Today · Highlight critical path, Show only critical, Trace
 * drivers · Reports, Dashboards, Report packs.**
 *
 * - ⚠⚠ **No *Link* button.** `keymap.md`'s *Link selected rows finish-to-start*
 *   (`Mod+L`) sits in `UNWIRED` — "Not built yet" — and no action exists to
 *   dispatch. A button naming a phantom action is the defect `MenuBar.tsx`
 *   records five times (`view.grid`, `window.resetLayout`…): greyed in a dev
 *   build, it reads as unbuilt; dropped elsewhere, it is a promise made in code
 *   only. Links are made in the Predecessors cell and by dragging between bars.
 *   It joins the toolbar the day `row.link` is registered.
 * - **No *Dashboard* VIEW button** (`view.dashboard`, `Mod+5`) beside the
 *   Dashboards PANEL button: two dashboard glyphs one group apart is a guessing
 *   game, and the panel opens every dashboard where the view opens only the
 *   first. The chord and the View menu still carry the view.
 * - ⚠ *Split* is `view.splitRatio` with NO ratio, which the action defines as
 *   "restore the default" — the divider in the middle. No chord is bound to it.
 *
 * ## ⚠ Collapsing when narrow
 *
 * Groups carry a PRIORITY. When the row cannot hold them all, the lowest-priority
 * groups leave for a "More" menu at the end — whole groups, never half of one,
 * because Undo without Redo or Zoom in without Zoom out is a worse toolbar than
 * either both or neither. Save goes last. `fitToolbar` decides, pure and tested.
 */

import type { ActionIconId } from "./icons";

export interface ToolbarItem {
  /** A registered action name — `appToolbar.test.ts` checks every one. */
  action: string;
  params?: Record<string, unknown>;
  label: string;
  icon: ActionIconId;
  /**
   * A chord that works for this verb but is NOT a registry binding — the timeline
   * handles its own zoom and scroll chords (`HANDLED_ELSEWHERE`, `ScheduleView.tsx`).
   * ⚠ Only shown with "in the timeline", because it fires only with the timeline
   * focused; the test checks `ScheduleView.tsx` really handles each one.
   */
  timelineChord?: string;
  /** `keymap.md` §Reserved: `Mod+T` belongs to the browser on the web surface. */
  desktopOnly?: boolean;
  /**
   * A SWITCH rather than a verb: whether its mode is on now, read from the live view so the button
   * shows pressed (`aria-pressed`). ⚠ Read, never written — clicking still dispatches the action,
   * which toggles; this only says which way it currently is.
   */
  pressed?: (view: PressedView) => boolean;
  /**
   * What a DOUBLE-click dispatches instead — Copy formatting's sticky mode, the office suites' gesture (one
   * click paints once, a double-click keeps painting until Esc). ⚠ The first click of the pair has
   * already run `params`; this second dispatch replaces what it armed.
   */
  doubleClickParams?: Record<string, unknown>;
}

/** The view state a switch's `pressed` may read. */
export interface PressedView {
  highlightCritical: boolean;
  criticalOnly: boolean;
  trace: { direction: "drivers" | "successors" } | null;
  /** Copy formatting is armed — holding formatting for the next click. */
  copyingFormat: boolean;
  /** Dock's Row Detail pane is open. */
  detailOpen: boolean;
}

export interface ToolbarGroup {
  id: string;
  /** Lower stays longer. */
  priority: number;
  items: ToolbarItem[];
}

export const TOOLBAR_GROUPS: readonly ToolbarGroup[] = [
  { id: "file", priority: 0, items: [{ action: "file.save", label: "Save", icon: "save" }] },
  {
    id: "edit",
    priority: 1,
    items: [
      { action: "edit.undo", label: "Undo", icon: "undo" },
      { action: "edit.redo", label: "Redo", icon: "redo" },
      // Copy formatting (2026-10-07): a click paints once, a double-click until Esc.
      {
        action: "format.copy",
        label: "Copy formatting",
        icon: "copyFormat",
        doubleClickParams: { sticky: true },
        pressed: (v) => v.copyingFormat,
      },
    ],
  },
  {
    id: "rows",
    priority: 2,
    items: [
      { action: "row.insert", label: "Add row", icon: "addRow" },
      // ⚠ Opens the add-a-column dialog rather than dispatching: a column needs a heading and a
      // type, which one click cannot supply — `AppToolbar` reads `MENU_SURFACE`, the menu's table.
      { action: "column.insert", label: "Insert column", icon: "addColumn" },
      { action: "row.indent", label: "Indent", icon: "indent" },
      { action: "row.outdent", label: "Outdent", icon: "outdent" },
    ],
  },
  {
    id: "views",
    priority: 3,
    items: [
      { action: "view.splitRatio", params: { ratio: 1 }, label: "Grid", icon: "grid" },
      { action: "view.splitRatio", params: {}, label: "Split", icon: "split" },
      { action: "view.splitRatio", params: { ratio: 0 }, label: "Gantt", icon: "gantt" },
      { action: "view.board", label: "Board", icon: "board" },
      { action: "view.calendar", label: "Calendar", icon: "calendar" },
      { action: "view.network", label: "Network", icon: "network" },
      { action: "view.detail", label: "Row Detail", icon: "detail", pressed: (v) => v.detailOpen },
    ],
  },
  {
    id: "timeline",
    priority: 4,
    items: [
      { action: "view.zoom", params: { direction: "out" }, label: "Zoom out", icon: "zoomOut", timelineChord: "Mod+-" },
      { action: "view.zoom", params: { direction: "in" }, label: "Zoom in", icon: "zoomIn", timelineChord: "Mod+=" },
      { action: "view.zoomToFit", label: "Zoom to fit", icon: "fit", timelineChord: "Mod+0" },
      // Greyed, with the reason, while nothing is selected (`actionAvailability.ts`).
      { action: "view.zoomToSelection", label: "Zoom to selection", icon: "fitSelection", timelineChord: "Mod+Shift+0" },
      { action: "view.today", label: "Today", icon: "today", timelineChord: "Mod+T", desktopOnly: true },
    ],
  },
  /**
   * The critical path tools (2026-10-03) — three switches, each showing pressed while on.
   * ⚠ Trace drivers acts on the SELECTED row; with none it says so rather than greying, because
   * greying follows the menu's one rule (`actionAvailability.ts`) and that rule knows no selection.
   */
  {
    id: "critical",
    priority: 5,
    items: [
      { action: "view.highlightCritical", label: "Highlight critical path", icon: "criticalPath", pressed: (v) => v.highlightCritical },
      { action: "view.criticalOnly", label: "Show only critical", icon: "criticalOnly", pressed: (v) => v.criticalOnly },
      {
        action: "view.trace",
        params: { direction: "drivers" },
        label: "Trace drivers",
        icon: "traceDrivers",
        pressed: (v) => v.trace?.direction === "drivers",
      },
    ],
  },
  {
    id: "output",
    priority: 6,
    items: [
      { action: "panel.reports", label: "Reports", icon: "reports" },
      { action: "panel.dashboards", label: "Dashboards", icon: "dashboards" },
      { action: "panel.packs", label: "Report packs", icon: "packs" },
    ],
  },
];

/**
 * Geometry, in unscaled CSS px. ⚠ Measured against the rendered buttons, not
 * guessed: the component draws exactly these sizes, so the fit and the paint agree.
 */
export const TOOLBAR_METRICS = {
  button: 26,
  gap: 2,
  /** A divider between groups, its margins included. */
  separator: 11,
  /** The "More" button, with its divider. */
  overflow: 26 + 11,
  /** Horizontal padding of the row, both sides. */
  padding: 16,
} as const;

const groupWidth = (g: ToolbarGroup) =>
  g.items.length * TOOLBAR_METRICS.button + (g.items.length - 1) * TOOLBAR_METRICS.gap;

/** The width a set of groups needs laid out in a row, without a More button. */
export function widthOf(groups: readonly ToolbarGroup[]): number {
  if (groups.length === 0) return TOOLBAR_METRICS.padding;
  return (
    TOOLBAR_METRICS.padding +
    groups.reduce((w, g) => w + groupWidth(g), 0) +
    (groups.length - 1) * TOOLBAR_METRICS.separator
  );
}

/**
 * Which groups stay on the row at this width, and which items go to "More".
 *
 * ⚠ Greedy by PRIORITY and stops at the first group that does not fit — it never
 * skips a big group to squeeze in a smaller, lower-priority one, or the toolbar
 * would show Reports while hiding Undo.
 * ⚠ Both halves keep DISPLAY order, so a group does not jump position when a
 * neighbour leaves.
 * ⚠ Save is kept even when nothing fits — a toolbar reduced to "More" alone is a
 * menu, and there is already one of those.
 */
export function fitToolbar(
  groups: readonly ToolbarGroup[],
  width: number,
): { visible: ToolbarGroup[]; overflow: ToolbarItem[] } {
  if (widthOf(groups) <= width) return { visible: [...groups], overflow: [] };
  const byPriority = groups
    .map((g, i) => ({ g, i }))
    .sort((a, b) => a.g.priority - b.g.priority || a.i - b.i);
  const kept = new Set<ToolbarGroup>();
  for (const { g } of byPriority) {
    const trial = groups.filter((x) => kept.has(x) || x === g);
    if (widthOf(trial) + TOOLBAR_METRICS.overflow > width && kept.size > 0) break;
    kept.add(g);
  }
  return {
    visible: groups.filter((g) => kept.has(g)),
    overflow: groups.filter((g) => !kept.has(g)).flatMap((g) => g.items),
  };
}
