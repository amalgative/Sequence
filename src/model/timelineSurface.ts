/**
 * The timeline's viewport, reachable by NAME — ROADMAP 3.5.3's toolbar, invariant 9.
 *
 * The app toolbar puts *Zoom in*, *Zoom out*, *Fit* and *Today* one click away,
 * and every toolbar button dispatches a registered action (the menu's rule). The
 * zoom is `pxPerDay`, React state inside `render/ScheduleView.tsx`, so an action
 * cannot reach it — the same problem `viewSurfaces.ts` solved for the dock, and
 * solved the same way: the view publishes a function while it is mounted, and
 * the action calls it.
 *
 * ⚠⚠ **This does NOT settle the parked question, and must not be read as doing
 * so.** `ScheduleView.tsx` records, twice, that whether a saved view PINS its zoom
 * is a decision nobody has made: there is no `ViewSchema` field for it. This seam
 * writes the same component state the view toolbar's − and + already write, and
 * persists nothing. A zoom is still forgotten on reload, exactly as before.
 *
 * Deliberately tiny and not a store, for `viewSurfaces.ts`'s reason: a second copy
 * of "what the zoom is" is how two surfaces come to disagree about it.
 */

export type ZoomDirection = "in" | "out" | "fit";

/** What a viewport change did, or why it could not. */
export type TimelineResult =
  | {
      ok: true;
      pxPerDay: number;
      day?: string;
      /** The last day a fit brought into view — `day` is its first. */
      finish?: string;
    }
  | { ok: false; reason: string };

export interface TimelineControl {
  zoom: (direction: ZoomDirection) => TimelineResult;
  /** Bring today into the middle of the timeline. */
  today: () => TimelineResult;
  /**
   * §5.5 — scroll a row into view, down to its line and across to its bar (a look-ahead row
   * clicked in the panel). ⚠ Optional so a test double need not implement it.
   */
  reveal?: (rowId: string) => TimelineResult;
  /**
   * Zoom and scroll so these rows' span fills the timeline — *Zoom to selection*, and a
   * double-clicked summary bar. ⚠ Optional so a test double need not implement it; absent, the
   * refusal is `NO_TIMELINE`, the same as no timeline at all.
   */
  fitRows?: (rowIds: readonly string[]) => TimelineResult;
  /**
   * What the schedule view shows right now — its rows and the dates scrolled into view — for the
   * Gantt image (`output/ganttImage.ts`). ⚠ Optional so a test double need not implement it.
   */
  visible?: () => ViewportSnapshot;
  /** Current Gantt zoom in pixels per day, for persisting into saved views. */
  getZoom?: () => number;
  /** Restore a saved Gantt zoom in pixels per day when applying a saved view. */
  setZoom?: (pxPerDay: number) => TimelineResult;
}

/**
 * The schedule view as it stands: the rows it shows, in order (filter, folding and look-ahead
 * applied), and the part of the timeline on screen.
 */
export interface ViewportSnapshot {
  /** The view's data rows in display order — never a group header. */
  rowIds: string[];
  /** The grid pane's width in CSS px; 0 when the grid is not showing. */
  gridWidthPx: number;
  /** The dates scrolled into view and the timeline's on-screen width; null when the Gantt is not showing. */
  timeline: { from: string; to: string; widthPx: number } | null;
}

let control: TimelineControl | null = null;

/** Published by `ScheduleView` on mount, withdrawn (`null`) on unmount. */
export function setTimelineControl(c: TimelineControl | null): void {
  control = c;
}

/**
 * The refusal when no timeline is mounted — a start screen, or a dock with the
 * schedule closed. ⚠ A sentence rather than a silent no-op: a toolbar button that
 * does nothing reads as a broken product.
 */
export const NO_TIMELINE = "There is no timeline open. Open the schedule to zoom or scroll it.";

export function timelineZoom(direction: ZoomDirection): TimelineResult {
  return control ? control.zoom(direction) : { ok: false, reason: NO_TIMELINE };
}

export function timelineToday(): TimelineResult {
  return control ? control.today() : { ok: false, reason: NO_TIMELINE };
}

export function timelineGetZoom(): number | null {
  return control?.getZoom ? control.getZoom() : null;
}

export function timelineSetZoom(pxPerDay: number): TimelineResult {
  return control?.setZoom ? control.setZoom(pxPerDay) : { ok: false, reason: NO_TIMELINE };
}

/** Scroll a row's line and bar into view — `reveal` above. */
export function timelineReveal(rowId: string): TimelineResult {
  return control?.reveal ? control.reveal(rowId) : { ok: false, reason: NO_TIMELINE };
}

/** Fit a set of rows' span to the timeline — `fitRows` above. */
export function timelineFitRows(rowIds: readonly string[]): TimelineResult {
  return control?.fitRows ? control.fitRows(rowIds) : { ok: false, reason: NO_TIMELINE };
}

/** The refusal when *Zoom to selection* has nothing to zoom to — the greyed item's reason, too. */
export const NOTHING_SELECTED = "Nothing is selected. Select one or more tasks to zoom to them.";
/** The refusal when every selected row is undated — a fit to no days is not one that can be made. */
export const SELECTION_UNDATED = "The selected rows have no dates to zoom to.";

/** What the schedule view shows — `visible` above — or null when no schedule view is mounted. */
export function timelineVisible(): ViewportSnapshot | null {
  return control?.visible ? control.visible() : null;
}
