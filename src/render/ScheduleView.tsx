/**
 * Grid and Gantt as ONE view — `spec.md` §6.2, ROADMAP 3.12.
 *
 * "A split view — grid on the left, timeline on the right, with a draggable
 * divider that can be taken to either extreme."
 *
 * The two halves were separate dockview panels first, and that was wrong in a
 * way that only shows up at scale: their rows did not line up and they scrolled
 * independently, so on a four-hundred-row programme the bar beside a task
 * belonged to a different task. Row geometry now comes from one module
 * (`../layout`) and vertical scroll is shared.
 *
 * ⚠ **And so does the row LIST, which for a long time it did not.** Each panel
 * called `arrange()` for itself with a different set of options — the Gantt with
 * neither the filter nor the collapse set — so filtering or folding reproduced
 * the very misalignment above. The model is built HERE, once, and handed to both
 * (`./rowModel.ts`). Neither panel may call `arrange()`; `rowModel.test.ts`
 * checks that against the source.
 *
 * **Taking the divider to an extreme is how you get a "standalone" Gantt** — it
 * is the same view at 100% timeline, not a second component. Wanting a different
 * row set or filter alongside it is what saved views (§6.8) are for; wanting a
 * freely laid-out presentation canvas is the Milestone Map (§6.5), which is a
 * different thing on purpose.
 */

import { activeBaseline, varianceFor } from "../model/baseline";
import { useT } from "../i18n";
import { comparisonBars } from "../engine/scenarioCompare";
import { reviewGhostFor, useLevellingReviewStore } from "../state/levellingReviewStore";
import { describePattern } from "../model/recurrence";
import { readLinks } from "../model/predecessorCell";
import { progressLine } from "../engine/progressLine";
import { progressCalendarFor } from "./gantt/progressCalendar";
import { describeSelection, speakSelection, type SpokenSelection } from "./gantt/selectionSpeech";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Grid } from "./grid/Grid";
import { BulkEditDialog } from "./grid/BulkEditDialog";
import { Gantt } from "./gantt/Gantt";
import { Toolbar } from "./Toolbar";
import { QuickFilterBar } from "./QuickFilterBar";
import { EMPTY_QUICK_FILTER, isQuickFilterActive, matchesQuickFilter, type QuickFilterState } from "../model/quickFilter";
import { resolveRowStudioLinks } from "../model/studioLinks";
import { barFractionReader, buildRowModel } from "./rowModel";
import { criticalFilterMatch } from "../engine/schedule/critical";
import { makeValueReader } from "../model/formatting";
import { DEFAULT_SPLIT_RATIO } from "../model/view";
import { screenHeaderHeight } from "./layout";
import { measureScreenText } from "./textMetrics";
import { sharedScenarioList, useSheetStore } from "../store/sheetStore";
import { selectedRowIds } from "../store/rowSelection";
import { setDisplayOrderReader } from "../store/displayOrder";
import { MAX_PX_PER_DAY, MIN_PX_PER_DAY, zoomIn, zoomOut } from "./gantt/hitTest";
import { visibleSpan } from "../output/ganttImage";
import { fitView, panStep, programmeSpan, scrollLeftToCentre, scrollLeftToEnd, scrollLeftToStart, selectionPad, spanOfRows, timelineWindow, todayLocal, todayOffTimeline, WINDOW_PAD, type FitView } from "./gantt/viewport";
import type { LabelReach } from "./gantt/labelEdges";
import { fromDayIndex, toDayIndex } from "../model/dates";
import { isDesktopSurface } from "../state/surface";
import { chordFromEvent, detectPlatform } from "../keys/chord";
import { bindingFor } from "../keys";
import { deleteSelectedRowsWithNotice, isDeleteItemKey, isEditableKeyTarget } from "./deleteSelectedItem";
import { conductor } from "../conductor/actions";
import { useNoticeStore } from "../state/noticeStore";
// ⚠ For its EFFECT: loading it publishes the bar nudge `row.nudge` calls (`model/barNudgeSurface.ts`).
import "./gantt/nudge";
import { NOTHING_SELECTED, SELECTION_UNDATED, setTimelineControl, timelineFitRows, timelineZoom } from "../model/timelineSurface";
import { useLookAheadLens } from "./lookAheadLens";
import { LookAheadBanner } from "./LookAheadBanner";
import { ResourceLoadPane } from "./ResourceLoadPane";
import { useResourceLoadStore } from "../state/resourceLoadStore";
import { usePresentationDeckStore } from "../state/presentationDeckStore";
import { useTodayIso } from "../state/useTodayIso";

const DIVIDER = 6;

export function ScheduleView() {
  const sheet = useSheetStore((s) => s.sheet);
  const sheets = useSheetStore((s) => s.sheets);
  const view = useSheetStore((s) => s.view);
  /**
   * ⚠ Store state, not `useState`, and captured by a saved view (§6.8).
   *
   * It was local for a long time, which made the header's own claim above —
   * that taking the divider to an extreme is how you get a standalone Gantt —
   * unreachable in the way the header points at: you could make the layout and
   * `saveView` could not record it. `ViewSchema.splitRatio` had carried the
   * field, unread, since views were added.
   *
   * ⚠ `pxPerDay` below is deliberately still local. There is no `ViewSchema`
   * field for the zoom, and adding one is a decision about whether a view pins
   * its own zoom or reads the timescale tiers it already saves — not something
   * to settle as a side effect of moving the divider.
   */
  const split = useSheetStore((s) => s.view.splitRatio) ?? DEFAULT_SPLIT_RATIO;
  const setSplit = useSheetStore((s) => s.setSplitRatio);
  const [pxPerDay, setPxPerDay] = useState(14);
  const { tr } = useT();
  const [quickFilterOpen, setQuickFilterOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(true);
  const deckActive = usePresentationDeckStore((s) => s.active);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [quickFilter, setQuickFilter] = useState<QuickFilterState>(EMPTY_QUICK_FILTER);

  /**
   * `keymap.md` line 212 — *Timescale zoom in / out*, `Ctrl`/`Cmd`+`=` / `-`.
   *
   * ⚠⚠ **THIS BINDING WAS SPECIFIED FROM THE START AND UNBUILDABLE UNTIL
   * 2026-08-27**, and the obstacle was never the zoom. `Mod+-` is ALSO *Delete
   * row(s)* on the grid, and nothing could tell the two surfaces apart:
   * `shellContext()` hardcoded `grid: true` and the Gantt had no `tabIndex`.
   * Both were fixed in this change, so the chord can finally be scoped.
   *
   * ⚠ Here rather than in `defaults.ts` as a dispatchable command, and it is
   * `HANDLED_ELSEWHERE` for a reason that is a DECISION, not an oversight:
   * `pxPerDay` is component state with no `ViewSchema` field, and whether a view
   * pins its own zoom is a question two separate comments refuse to answer as a
   * side effect. **The chord works; the parked question stays parked.**
   * ⚠ This said *"a conductor action would have to answer it to have somewhere to
   * write"* — and `view.zoom` (ROADMAP 3.5.3, the app toolbar) is one that does NOT:
   * it writes this same state through `model/timelineSurface.ts` and persists
   * nothing. A seam was the somewhere; the question is exactly as open as before.
   *
   * ⚠ Guarded on the timeline actually holding focus, not on "not the grid" —
   * so this is inert until someone clicks or tabs into the Gantt, exactly like
   * the `when` clause it mirrors. ⚠ And `!editing`: a cell editor is an
   * `<input>` inside the GRID, but a stray chord while typing should never zoom.
   *
   * ⚠ `preventDefault` because both chords are browser page-zoom on the web
   * surface, which would resize the whole shell instead of the timescale.
   */
  useEffect(() => {
    const platform = detectPlatform();
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (!(el instanceof Element) || !el.closest('[data-surface="timeline"]')) return;
      if (useSheetStore.getState().editing) return;
      const chord = chordFromEvent(e, platform);
      if (chord !== "mod+=" && chord !== "mod+-") return;
      e.preventDefault();
      setPxPerDay(chord === "mod+=" ? zoomIn : zoomOut);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  /**
   * `keymap.md`'s *Fit* and *Scroll to* chords — lines 219 and 240–242.
   *
   * ⚠⚠ **THREE OF THESE ARE TIMELINE-SCOPED AND ONE DELIBERATELY IS NOT, and the
   * document says which by WHERE IT PUTS THEM.** *Fit the programme*, *Fit the
   * selection* and *Scroll to today* sit in **Timeline navigation**: they move
   * the timeline's own viewport and only make sense with it focused.
   * `Ctrl`/`Cmd`+`Shift`+`G` sits in **Schedule**, and that is not an accident —
   * *scroll the timeline to the SELECTION* is the chord you reach for while the
   * GRID has focus, having just picked a row. Scoping it to the timeline would
   * have made it unusable at the exact moment it is wanted.
   *
   * ⚠⚠ **`Mod+T` IS DESKTOP-ONLY, and omitting that term would be an invisible
   * bug.** §Reserved gives `Ctrl`/`Cmd`+`W`/`Q`/`T`/`N` to the browser on the web
   * surface — "a web app that fights `Cmd+W` loses". The failure would be
   * undetectable from inside the desktop app, where a missing `desktop` check
   * behaves identically; it only appears in a browser tab, as a stolen chord.
   * `Mod+N` carries the same term for the same reason.
   *
   * ⚠ Handled here rather than dispatched, as the zoom chords are: every one of
   * these writes `pxPerDay` or `scrollLeft`, both of which are component state
   * with no `ViewSchema` field. Whether a saved view pins its own viewport is
   * still nobody's decision to make as a side effect.
   *
   * ⚠ `preventDefault` matters on all four: `Mod+0` is browser reset-zoom and
   * `Mod+Shift+G` is find-previous.
   */
  useEffect(() => {
    const platform = detectPlatform();
    const onKey = (e: KeyboardEvent) => {
      const chord = chordFromEvent(e, platform);
      if (!chord) return;
      const el = ganttScroll.current;
      if (!el) return;
      const store = useSheetStore.getState();
      if (store.editing) return;
      const win = timelineWindow(store.derived);
      if (!win) return;

      // ⚠ Read at event time, never captured: this effect is registered once.
      const inTimeline = (() => {
        const a = document.activeElement;
        return !!(a instanceof Element && a.closest('[data-surface="timeline"]'));
      })();

      /** The rows the selection covers — range AND picked rows, the ONE reading (`store/rowSelection.ts`). */
      const selectedRows = (): string[] => selectedRowIds(store.selection, store.sheet.rows.map((r) => r.id));
      /** A fit that could not be made is SAID, as `Mod+T` says Today's refusal — never a silent chord. */
      const sayRefusal = (r: { ok: boolean; reason?: string }) => {
        if (!r.ok && r.reason) useNoticeStore.getState().show(r.reason, { tone: "refusal", undoAfter: null });
      };

      const centreOn = (day: number) => {
        el.scrollLeft = scrollLeftToCentre(day, win.from, pxPerDay, el.clientWidth);
      };

      // Schedule-scoped: usable from the grid, which is where the selection is made.
      if (chord === "mod+shift+g") {
        const span = spanOfRows(store.derived, selectedRows());
        if (!span) return;
        e.preventDefault();
        centreOn(span.startDay);
        return;
      }

      if (!inTimeline) return;

      /**
       * *Zoom to fit* and *Zoom to selection* — ⚠ through the SAME seam the toolbar's buttons and
       * the View menu dispatch to (`view.zoomToFit`, `view.zoomToSelection`), so the chord and the
       * button are one fit, not two copies free to disagree about a margin.
       */
      if (chord === "mod+0") {
        e.preventDefault();
        sayRefusal(timelineZoom("fit"));
        return;
      }

      if (chord === "mod+shift+0") {
        e.preventDefault();
        const ids = selectedRows();
        sayRefusal(ids.length ? timelineFitRows(ids) : { ok: false, reason: NOTHING_SELECTED });
        return;
      }

      if (chord === "mod+t" && isDesktopSurface()) {
        e.preventDefault();
        // ⚠ Said, not silently ignored, when the timeline does not reach today — `todayOffTimeline`.
        const off = todayOffTimeline(todayLocal(), win);
        if (off) useNoticeStore.getState().show(off, { tone: "refusal", undoAfter: null });
        else centreOn(toDayIndex(todayLocal()));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pxPerDay]);

  /**
   * A scroll position in PIXELS owed after a zoom change — a fit's (`applyFit`), or restoring the
   * view a look-ahead left.
   *
   * ⚠⚠ **THE SCROLL MUST WAIT FOR THE NEW SCALE, AND A `requestAnimationFrame` DOES NOT PROVIDE
   * ONE.** The first *Fit the selection* deferred a frame and scrolled with the zoom from ITS
   * closure — a value the zoom had not changed and never would. Driven in the real app it landed at
   * **615 where the answer was 2145**, exactly what the OLD scale gives: zoomed correctly, then
   * scrolled the selection off screen. Handed to this effect, keyed on `pxPerDay`, it runs after
   * React has re-rendered at the new scale AND after the Gantt has resized its canvas — a child's
   * effects run before its parent's, and this is the parent. Without the resize, the assignment
   * would saturate at the old content's width.
   *
   * ⚠ A ref, not state: a one-shot instruction to the effect below that must not itself render.
   */
  const pendingScrollPx = useRef<number | null>(null);
  useEffect(() => {
    const px = pendingScrollPx.current;
    if (px === null) return;
    pendingScrollPx.current = null;
    if (ganttScroll.current) ganttScroll.current.scrollLeft = px;
  }, [pxPerDay]);

  /**
   * ROADMAP 3.5.3 — the app toolbar's *Zoom* and *Today*, through `view.zoom` and
   * `view.today`. ⚠ Published through `model/timelineSurface.ts` because an action
   * cannot reach React state; it writes the SAME `pxPerDay` the view toolbar's − and
   * + write, and persists nothing — see that module on the parked question.
   *
   * ⚠ A REF for the zoom, not the closure: this is published once per mount, and a
   * handler holding the zoom as it was at mount would centre *Today* at the wrong
   * scale — the `mod+shift+0` defect above, in a new place.
   *
   * ⚠ Refuses when the timeline has no WIDTH (the divider at Grid), rather than
   * zooming something nobody can see and reporting success.
   */
  const pxPerDayRef = useRef(pxPerDay);
  pxPerDayRef.current = pxPerDay;
  /**
   * Put a fit on screen (`viewport.fitView`): the zoom, then the scroll it computed AT that zoom.
   * ⚠ When the zoom is unchanged the scroll is set now — no render is coming to run the effect
   * above, and a pending scroll left behind would fire on some later, unrelated zoom.
   */
  const applyFit = (el: HTMLDivElement, fit: FitView) => {
    if (fit.pxPerDay === pxPerDayRef.current) {
      el.scrollLeft = fit.scrollLeft;
      return;
    }
    pendingScrollPx.current = fit.scrollLeft;
    setPxPerDay(fit.pxPerDay);
  };
  const applyFitRef = useRef(applyFit);
  applyFitRef.current = applyFit;

  const handleFitSchedule = useCallback(() => {
    const el = ganttScroll.current;
    const d = useSheetStore.getState().derived;
    const win = timelineWindow(d);
    if (!el || el.clientWidth === 0) {
      useNoticeStore.getState().show("The Gantt is not showing. Switch to Gantt or Split first.", { undoAfter: null });
      return;
    }
    if (!win) {
      useNoticeStore.getState().show("The schedule has no dates to show yet.", { undoAfter: null });
      return;
    }
    const span = programmeSpan(d);
    if (!span) {
      useNoticeStore.getState().show("The schedule has no dates to show yet.", { undoAfter: null });
      return;
    }
    const fit = fitView(span, WINDOW_PAD, win.from, el.clientWidth, pxPerDayRef.current, labelReachRef.current?.(null) ?? []);
    applyFitRef.current(el, fit);
  }, []);

  const handleFitSelection = useCallback(() => {
    const el = ganttScroll.current;
    const state = useSheetStore.getState();
    const d = state.derived;
    const win = timelineWindow(d);
    if (!el || el.clientWidth === 0) {
      useNoticeStore.getState().show("The Gantt is not showing. Switch to Gantt or Split first.", { undoAfter: null });
      return;
    }
    if (!win) {
      useNoticeStore.getState().show("The schedule has no dates to show yet.", { undoAfter: null });
      return;
    }
    const order = state.sheet.rows.map((r) => String(r.id));
    const picked = selectedRowIds(state.selection, order);
    const ids = picked.length > 0 ? picked : state.selection.rowId ? [String(state.selection.rowId)] : [];
    if (ids.length === 0) {
      useNoticeStore.getState().show("Select at least one row to fit.", { undoAfter: null });
      return;
    }
    const span = spanOfRows(d, ids);
    if (!span) {
      useNoticeStore.getState().show("The selected rows have no dates to show.", { undoAfter: null });
      return;
    }
    const labels = labelReachRef.current?.(ids as never) ?? [];
    const fit = fitView(span, selectionPad(span), win.from, el.clientWidth, pxPerDayRef.current, labels);
    applyFitRef.current(el, fit);
  }, []);

  const handleJumpToday = useCallback(() => {
    const el = ganttScroll.current;
    const win = timelineWindow(useSheetStore.getState().derived);
    if (!el || el.clientWidth === 0) {
      useNoticeStore.getState().show("The Gantt is not showing. Switch to Gantt or Split first.", { undoAfter: null });
      return;
    }
    if (!win) {
      useNoticeStore.getState().show("The schedule has no dates to show yet.", { undoAfter: null });
      return;
    }
    const day = todayLocal();
    const off = todayOffTimeline(day, win);
    if (off) {
      useNoticeStore.getState().show(off, { undoAfter: null });
      return;
    }
    el.scrollLeft = scrollLeftToCentre(toDayIndex(day), win.from, pxPerDayRef.current, el.clientWidth);
  }, []);
  useEffect(() => {
    type Ready = { ok: true; el: HTMLDivElement; win: { from: string; to: string } } | { ok: false; reason: string };
    const ready = (): Ready => {
      const el = ganttScroll.current;
      const win = timelineWindow(useSheetStore.getState().derived);
      if (!el || el.clientWidth === 0) return { ok: false, reason: "The Gantt is not showing. Switch to Gantt or Split first." };
      if (!win) return { ok: false, reason: "The schedule has no dates to show yet." };
      return { ok: true, el, win };
    };
    setTimelineControl({
      zoom: (direction) => {
        const r = ready();
        if (!r.ok) return r;
        const now = pxPerDayRef.current;
        if (direction === "fit") {
          // *Zoom to fit* — the programme with the window's own margin, so the fit starts at the
          // window's first day and ends at its last (`WINDOW_PAD`, the 3 and 7 the window pads by).
          const span = programmeSpan(useSheetStore.getState().derived);
          if (!span) return { ok: false, reason: "The schedule has no dates to show yet." };
          // ⚠ Every row's labels: the whole programme is what is fitted.
          const fit = fitView(span, WINDOW_PAD, r.win.from, r.el.clientWidth, now, labelReachRef.current?.(null) ?? []);
          applyFitRef.current(r.el, fit);
          return { ok: true, pxPerDay: fit.pxPerDay, day: fromDayIndex(span.startDay), finish: fromDayIndex(span.finishDay) };
        }
        const next = direction === "in" ? zoomIn(now) : zoomOut(now);
        setPxPerDay(next);
        return { ok: true, pxPerDay: next };
      },
      /**
       * *Zoom to selection*, and a double-clicked summary bar — these rows' span, with
       * `selectionPad`'s margin, its start near the left edge.
       */
      fitRows: (rowIds) => {
        if (!rowIds.length) return { ok: false, reason: NOTHING_SELECTED };
        const r = ready();
        if (!r.ok) return r;
        const span = spanOfRows(useSheetStore.getState().derived, rowIds);
        if (!span) return { ok: false, reason: SELECTION_UNDATED };
        // ⚠ The fitted rows' own right-hand labels too — a summary's name hangs off its bar's end.
        const labels = labelReachRef.current?.(rowIds) ?? [];
        const fit = fitView(span, selectionPad(span), r.win.from, r.el.clientWidth, pxPerDayRef.current, labels);
        applyFitRef.current(r.el, fit);
        return { ok: true, pxPerDay: fit.pxPerDay, day: fromDayIndex(span.startDay), finish: fromDayIndex(span.finishDay) };
      },
      today: () => {
        const r = ready();
        if (!r.ok) return r;
        const day = todayLocal();
        const off = todayOffTimeline(day, r.win);
        if (off) return { ok: false, reason: off };
        r.el.scrollLeft = scrollLeftToCentre(toDayIndex(day), r.win.from, pxPerDayRef.current, r.el.clientWidth);
        return { ok: true, pxPerDay: pxPerDayRef.current, day };
      },
      /**
       * §5.5 — a look-ahead row clicked in the panel: its line into view (the grid follows through
       * the shared scroll), and its bar across. ⚠ Only when it is OFF screen — a row already in
       * view does not jump, which is what `align: "auto"` already means on the grid.
       */
      reveal: (rowId) => {
        const r = ready();
        if (!r.ok) return r;
        const m = modelRef.current;
        const ri = m.rows.findIndex((a) => a.row.id === rowId);
        if (ri < 0) return { ok: false, reason: "That row is not shown in this view — a filter or a folded group hides it." };
        const li = m.lineOfRow[ri] ?? ri;
        const top = m.metrics.offsets[li] ?? 0;
        const h = m.metrics.heights[li] ?? 0;
        if (top < r.el.scrollTop || top + h > r.el.scrollTop + r.el.clientHeight) {
          r.el.scrollTop = Math.max(0, top - r.el.clientHeight / 3);
        }
        const t = useSheetStore.getState().derived?.tasks.get(rowId);
        if (t) {
          const px = pxPerDayRef.current;
          const x0 = (t.startDay - toDayIndex(r.win.from)) * px;
          const x1 = (t.finishDay + 1 - toDayIndex(r.win.from)) * px;
          if (x1 < r.el.scrollLeft || x0 > r.el.scrollLeft + r.el.clientWidth) {
            r.el.scrollLeft = scrollLeftToStart(t.startDay - 2, r.win.from, px);
          }
        }
        return { ok: true, pxPerDay: pxPerDayRef.current, ...(t ? { day: t.start } : {}) };
      },
      /**
       * Copy Gantt as image — the rows this view shows and the dates scrolled into view. ⚠ Read at
       * the moment of asking, from the same refs the zoom reads, so the picture is what is on screen.
       */
      visible: () => {
        const el = ganttScroll.current;
        const win = timelineWindow(useSheetStore.getState().derived);
        const rowIds = modelRef.current.rows.map((a) => String(a.row.id));
        const gridWidthPx = gridScroll.current?.clientWidth ?? 0;
        if (!el || el.clientWidth === 0 || !win) return { rowIds, gridWidthPx, timeline: null };
        const span = visibleSpan(win.from, el.scrollLeft, el.clientWidth, pxPerDayRef.current);
        return { rowIds, gridWidthPx, timeline: { ...span, widthPx: el.clientWidth } };
      },
      getZoom: () => pxPerDayRef.current,
      setZoom: (px) => {
        if (!Number.isFinite(px) || px <= 0) return { ok: false, reason: "Invalid zoom value." };
        const clamped = Math.max(MIN_PX_PER_DAY, Math.min(MAX_PX_PER_DAY, px));
        setPxPerDay(clamped);
        return { ok: true, pxPerDay: clamped };
      },
    });
    return () => setTimelineControl(null);
  }, []);

  const linkMode = useSheetStore((s) => s.view.linkMode);
  const setLinkMode = useSheetStore((s) => s.setLinkMode);
  /**
   * What a screen reader is told about the timeline — `keymap.md` open item 4.
   *
   * ⚠⚠ **A CANVAS SAYS NOTHING, AND THE GRID IS NOT A SUBSTITUTE FOR THIS ONE
   * THING.** Everything else the Gantt draws is a re-presentation of rows the
   * grid already exposes semantically, so building a parallel ARIA tree of every
   * bar would duplicate the accessible surface that exists — and duplicate it in
   * the harder-to-maintain half. What the grid does NOT carry is the schedule
   * the engine DERIVES: a row's start and finish are not cells (A5), and in the
   * default column set they are not on screen at all.
   *
   * ⚠⚠ **THIS ENDED *"and it is the only one"* UNTIL 2026-08-28, WHEN I MADE IT
   * FALSE MYSELF.** The announcement now also carries the LINKS, the progress
   * deviation and the baseline variance — and two of those three ARE in the grid
   * as columns, which is exactly what the paragraph above says not to duplicate.
   *
   * ⚠ **The principle was NARROWED, not abandoned, and the narrowing is the
   * ruling.** *Do not build a parallel ARIA tree of every bar* still holds — that
   * would be the whole chart, twice, in the harder half. What changed is the
   * test: **not "is it elsewhere?" but "would a reader on THIS surface have to
   * leave it to find out?"** Someone stepping the timeline is not in the grid,
   * and stepping across to learn that a row is blocked or four days late defeats
   * the surface they are on. ⚠ It stays affordable only because the ration keeps
   * it to a clause — see `gantt/selectionSpeech.ts`.
   *
   * ⚠⚠ **Found by the exclusivity sweep the same day, which is the point of
   * running one: this is the predicted shape — a claim invalidated by an
   * IMPROVEMENT, by its own author, within hours.**
   *
   * ⚠ Announced only while the timeline holds focus. The grid announces its own
   * cell as it moves, and a second live region firing on the same keystroke
   * would talk over it.
   */
  const [timelineSays, setTimelineSays] = useState("");
  const timelineHelpId = useId();

  const [scaleLabel, setScaleLabel] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const gridScroll = useRef<HTMLDivElement | null>(null);
  const ganttScroll = useRef<HTMLDivElement | null>(null);
  /** Where the given rows' labels end — published by the Gantt, read by the fits (`fitView`'s `labels`). */
  const labelReachRef = useRef<((rowIds: readonly string[] | null) => LabelReach[]) | null>(null);
  // Guards the echo: setting scrollTop fires scroll, which would set it back.
  const syncing = useRef(false);

  const derived = useSheetStore((s) => s.derived);
  const selection = useSheetStore((s) => s.selection);
  /** The resource-load chart under the Gantt — `ResourceLoadPane`, lined up with this zoom and scroll. */
  const loadShown = useResourceLoadStore((s) => s.shown);
  const getGanttScroll = useCallback(() => ganttScroll.current, []);
  /**
   * §5.5's look-ahead mode (2026-10-03). ⚠ The grid FOLLOWS the Gantt: one row model, so the
   * schedule pane shows exactly the look-ahead's rows beside their bars — a grid still listing the
   * whole programme beside a three-week Gantt would put every bar beside the wrong task.
   */
  const lens = useLookAheadLens();
  const todayIso = useTodayIso();
  const model = useMemo(() => {
    const primaryBaseline = activeBaseline(sheet, view.compareBaselineId);
    // §3.4 allows grouping by a date column, and the schedule's dates are DERIVED
    // — they never live in a cell (A5). So the model needs the same reader the
    // grid, the Gantt and §3.5's rules already share.
    const read = makeValueReader(sheet.columns, sheet.rows, derived, primaryBaseline, todayIso);
    /**
     * §3.5's bar height, as the fraction that decides how tall the ROW must be.
     *
     * ⚠ Resolved once here and handed to the model, so the grid and the Gantt
     * cannot disagree about a row's height — the property this whole module
     * exists to protect. A fraction above 1 grows the row rather than letting
     * the bar overdraw its neighbours.
     * ⚠ Only the rules that SET a bar height are evaluated (`barFractionReader`) — the same
     * answer `resolveFormat(...).format.barHeight` gives, without resolving every rule per row.
     */
    const barFractionOf = barFractionReader(sheet, read, view.activeViewId);
    const activeQuick = isQuickFilterActive(quickFilter);
    const todayDay = toDayIndex(todayLocal());
    const activeBase = activeQuick ? activeBaseline(sheet, view.compareBaselineId) : undefined;
    const rowById = activeQuick ? new Map(sheet.rows.map((r) => [String(r.id), r])) : null;
    const quickMatch =
      activeQuick && rowById
        ? (rowId: string) => {
            const row = rowById.get(rowId);
            if (!row) return false;
            const task = derived?.tasks.get(rowId);
            const bv = activeBase && task ? varianceFor(activeBase, rowId, { start: task.start, finish: task.finish, durationDays: Math.max(0, task.finishDay - task.startDay + 1) }) : undefined;
            const slipped = Boolean(bv && ((bv.finishDays ?? 0) > 0 || (bv.startDays ?? 0) > 0));
            const hasAssignee =
              (sheet.assignments[row.id]?.length ?? 0) > 0 ||
              sheet.columns.some((c) => {
                if (c.system !== "owner" && c.type !== "contact" && c.type !== "resourceAssignment") return false;
                const v = read(row.id, c.id);
                if (v === null || v === undefined) return false;
                return Array.isArray(v) ? v.length > 0 : String(v).trim() !== "";
              });
            const studioLinks = resolveRowStudioLinks(row, sheet, sheets);
            return matchesQuickFilter({
              row,
              columns: sheet.columns,
              read,
              filter: quickFilter,
              isCritical: task?.critical,
              taskRole: task?.role,
              percentComplete: task?.percentCompleteDuration,
              startDay: task?.startDay,
              finishDay: task?.finishDay,
              deadlineMissed: Boolean(task?.explanation.deadlineMissed),
              slipped,
              todayDay,
              hasAssignee,
              hasStudioBoard: Boolean(studioLinks.board),
              studioBoardApproval: studioLinks.board?.approval ?? null,
              hasSubmittals: Boolean(studioLinks.submittal),
            });
          }
        : undefined;
    // "Show only critical" — the engine says which rows are critical; the row model only filters.
    return buildRowModel({ sheet, view, read, barFractionOf, isCritical: criticalFilterMatch(derived), quickMatch, lookAhead: lens?.rows ?? null });
  }, [sheet, sheets, view, derived, lens, quickFilter]);
  const modelRef = useRef(model);
  modelRef.current = model;

  /**
   * The order the rows are SHOWN in, for the actions that need it — *Link selected tasks* chains in
   * this order (`store/displayOrder.ts` says why it is a seam). A reader of the live model, so a
   * sort applied since cannot leave it stale; withdrawn on unmount, when the sheet's order is the answer.
   */
  useEffect(() => {
    setDisplayOrderReader(() => modelRef.current.rows.map((r) => r.row.id as string));
    return () => setDisplayOrderReader(null);
  }, []);

  /**
   * §5.5 — fit the timescale to the look-ahead's window while it is shown, and put the zoom and
   * scroll back EXACTLY on Exit (decided 2026-10-03: Exit restores the previous view exactly).
   *
   * ⚠ The zoom is component state with no saved field (the parked question above), so this is the
   * one place that can remember it — captured once, on the way IN, and not re-captured when the
   * window steps a week (that would "restore" to the look-ahead's own zoom).
   * ⚠ A day either side of the window, so the data date line on its first day is not on the edge.
   */
  const lensKey = lens ? `${lens.window.from}|${lens.window.to}` : null;
  const beforeLens = useRef<{ pxPerDay: number; scrollLeft: number } | null>(null);
  useEffect(() => {
    const el = ganttScroll.current;
    if (!lensKey || !lens) {
      const saved = beforeLens.current;
      if (!saved) return;
      beforeLens.current = null;
      if (saved.pxPerDay === pxPerDayRef.current) {
        if (el) el.scrollLeft = saved.scrollLeft;
      } else {
        pendingScrollPx.current = saved.scrollLeft;
        setPxPerDay(saved.pxPerDay);
      }
      return;
    }
    if (!beforeLens.current) beforeLens.current = { pxPerDay: pxPerDayRef.current, scrollLeft: el?.scrollLeft ?? 0 };
    if (!el || el.clientWidth === 0) return;
    const win = timelineWindow(useSheetStore.getState().derived);
    if (!win) return;
    // ⚠ The ONE fit (`viewport.fitView`) — the same rule *Zoom to fit* and *Zoom to selection* use.
    // ⚠ No labels: this fits a WINDOW of dates, not rows, so there are no fitted rows to keep the
    // labels of — a task running past the window's end has its label past it too.
    const span = { startDay: toDayIndex(lens.window.from), finishDay: toDayIndex(lens.window.to) };
    applyFit(el, fitView(span, { before: 1, after: 1 }, win.from, el.clientWidth, pxPerDayRef.current));
    // ⚠ Keyed on the window, not the lens object: a re-scheduled programme must not re-fit a
    // timeline somebody has since scrolled, but a stepped window must.
  }, [lensKey]);

  /**
   * Arrow navigation on the timeline — `keymap.md` open item 4, the half that
   * remained after the surface became focusable.
   *
   * ⚠⚠ **THE TIMELINE TABLE SPECIFIES NO ARROWS AT ALL**, so this is not an
   * unimplemented row — it is the open item. What settles it is **open item 5**,
   * which already ruled the principle for the Board: *"arrows always move the
   * grid selection behind the view."* The Gantt is the same rows drawn
   * differently, so it inherits that answer rather than inventing a second one.
   * ⚠ If open item 5 is ever reopened, this is one of the places that changes.
   *
   * ⚠ **Up and down only.** On the grid, left and right move between COLUMNS and
   * the timeline has none, so binding them to selection would move a cell cursor
   * nobody can see. ⚠⚠ **They do not scroll either, and the first version of this
   * comment claimed they did.** Driven 2026-08-27: six `→` presses with the
   * timeline focused left `scrollLeft` at 0, while a programmatic scroll of the
   * same element worked. `keymap.md` records it as a gap — a keyboard-only user
   * cannot pan the timeline — rather than as this decision.
   *
   * ⚠ `Shift` extends, as it does on the grid, so a selection begun with the
   * keyboard can be handed to *Fit the selection* directly.
   *
   * ⚠⚠ Before this, a person who clicked the Gantt was STRANDED: arrows did
   * nothing, because `Grid.tsx`'s handler is on the grid's own root and the
   * events never reached it. The pane could take focus and then answer nothing.
   */
  useEffect(() => {
    // ⚠ Resolved once per registration, as the chord effect above does — the
    // platform cannot change under a running window.
    const platform = detectPlatform();
    const onKey = (e: KeyboardEvent) => {
      const a = document.activeElement;
      if (!(a instanceof Element) || !a.closest('[data-surface="timeline"]')) return;
      const store = useSheetStore.getState();
      if (store.editing) return;
      const order = model.rows.map((r) => r.row.id);
      if (!order.length) return;
      const current = store.selection.rowId;
      const at = current ? order.indexOf(current) : -1;

      const goTo = (index: number) => {
        const id = order[Math.min(order.length - 1, Math.max(0, index))];
        if (!id) return;
        e.preventDefault();
        const columnId = store.selection.columnId ?? sheet.columns[0]?.id ?? null;
        if (e.shiftKey) store.extendSelection(id, columnId);
        else store.select(id, columnId);
      };

      /**
       * `keymap.md`'s *Pan the timeline left / right* — `Alt`+`←`/`→`.
       *
       * ⚠⚠ **THE SAME CHORD IS `row.collapse`/`row.expand` ON THE GRID**, and
       * that is not a clash to resolve but the modifier working as specified:
       * §Modifier philosophy gives `Alt` to *"hierarchy AND timeline
       * navigation"*, and the surface picks which half. Every other arrow chord
       * is taken on the grid too — `Mod`+arrow is jump-to-edge, `Alt+Shift`+arrow
       * is indent/outdent — so a timeline arrow binding is NECESSARILY a
       * second meaning, and this is the one the document reserved for it.
       *
       * ⚠ This closes a gap that was MEASURED, not guessed: on 2026-08-27 six
       * `→` presses with the timeline focused left `scrollLeft` at 0, so a
       * keyboard-only user could not pan the timeline at all — `Space`+drag being
       * a mouse gesture.
       *
       * ⚠ Checked BEFORE the bare arrows below, because `e.key` is `"ArrowLeft"`
       * for both and only the modifier tells them apart. A bare-arrow branch
       * reached first would swallow the modified chord — the exact defect
       * `Grid.tsx` records at its own `mod` guard, where a silently ignored
       * modifier did the wrong thing while reporting success.
       */
      /**
       * `Alt`+`Shift`+`←`/`→` — *move the selected bar a day earlier / later* (2026-10-03).
       *
       * ⚠⚠ **Not `Alt`+`←`/`→`, which was asked for, because it is taken on BOTH surfaces**: pan
       * just below on the timeline, collapse/expand on the grid. `Alt`+`Shift` is "move the thing"
       * already — on the grid it moves the ROW in the outline (indent, outdent, up, down), so on the
       * timeline it moves the BAR in time. `Ctrl`+`Alt`+arrow was the other candidate and is the
       * desktop's own workspace switch on Linux. `keymap.md` §Timeline navigation records it.
       *
       * ⚠ Resolved through the REGISTRY (`row.nudge`, `when: timeline && !editing`), not matched by
       * hand, so a rebinding moves it; and dispatched, so the key, the palette and an agent run one
       * action — which runs the drag's own move rules (`gantt/nudge.ts`). Checked BEFORE the pan,
       * whose `altKey` test would otherwise swallow the Shift variant.
       */
      const binding = bindingFor(e, { app: true, timeline: true, grid: false, editing: false, desktop: isDesktopSurface() });
      if (binding?.command === "row.nudge") {
        const days = Number(binding.args?.days);
        if (!Number.isInteger(days) || !days) return;
        e.preventDefault();
        if (!current) {
          useNoticeStore.getState().show("Select a bar first — then this key moves it a day.", { tone: "refusal", undoAfter: null });
          return;
        }
        // Several bars selected: the whole selection moves, each by its own rule, as one undo step —
        // the DISPLAYED rows, so a range across a collapsed group moves what you can see.
        const selected = selectedRowIds(store.selection, order);
        if (selected.length > 1) {
          void conductor.dispatch("rows.move", { days, rows: selected });
          return;
        }
        // The nudge says what it did (or why not) in the notice itself, with Undo.
        void conductor.dispatch("row.nudge", { days, rowId: current });
        return;
      }

      if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        const pane = ganttScroll.current;
        if (!pane) return;
        e.preventDefault();
        const step = panStep(pane.clientWidth);
        // ⚠ The DOM clamps `scrollLeft` at both ends on assignment, so there is
        // no bound to write here — and writing one would need a width that goes
        // stale the moment the programme or the zoom changes.
        pane.scrollLeft += e.key === "ArrowRight" ? step : -step;
        return;
      }

      /**
       * ⚠⚠ **`Alt`+`Shift`+`D` — *Describe the selection*, RULED 2026-08-28 and
       * the last of `keymap.md` open item 4.** The live region rations by staying
       * SILENT, and silence is ambiguous: a row saying nothing about its baseline
       * is either on plan or not baselined. This chord says all of it, every
       * time. `selectionSpeech.ts` holds both sentences and its tests assert that
       * every silence in one is a clause in the other.
       *
       * ⚠ Checked BEFORE the bare-only guard below, for the same reason
       * `Alt`+arrow is: that guard returns on `altKey`, so a branch placed after
       * it could never run. **The ordering is load-bearing and the failure would
       * be a dead chord** — this file already records that trap once.
       *
       * ⚠⚠ **RESOLVED THROUGH `chordFromEvent`, NOT BY HAND-ROLLED MODIFIER
       * TESTS.** The first version compared `e.altKey && e.shiftKey &&
       * e.key.toLowerCase() === "d"` and worked; `keys.test.ts` refused it, and
       * refused it correctly — `HANDLED_ELSEWHERE` claims a MECHANISM a grep can
       * confirm, and a hand-rolled predicate is not one. **The gate did not just
       * ask for a different spelling, it asked for the better code**: this routes
       * through the project's own chord resolution, gets the platform `mod` and
       * the `Shift`+`d`/`D` layout difference for free, and matches the canonical
       * form the registry stores.
       */
      if (chordFromEvent(e, platform) === "alt+shift+d") {
        const facts = factsRef.current;
        if (!facts) return;
        e.preventDefault();
        /**
         * ⚠⚠ **AN `aria-live` REGION SPEAKS WHEN ITS TEXT CHANGES, SO SAYING THE
         * SAME THING TWICE SAYS IT ONCE.** Pressing the chord twice on one row is
         * the ordinary case — a listener missed a clause and wants it again — and
         * without this it would announce on the first press and be mute on every
         * one after, which reads as a broken key rather than a working one.
         * ⚠ A ZERO-WIDTH SPACE, alternating: it changes the text node, and screen
         * readers do not pronounce it. A trailing full stop would work too and
         * would change the prosody of the last clause every other press.
         */
        describeNonce.current += 1;
        setTimelineSays(describeSelection(facts) + "\u200B".repeat(describeNonce.current % 2));
        return;
      }

      // ⚠ Bare only: Alt is the pan above, and Mod/Shift+Mod belong to the grid.
      if (e.altKey || e.ctrlKey || e.metaKey) return;

      if (isDeleteItemKey(e) && !isEditableKeyTarget(e.target)) {
        const ids = selectedRowIds(store.selection, order);
        const toDelete = ids.length > 0 ? ids : current ? [current] : [];
        if (toDelete.length > 0) {
          e.preventDefault();
          void deleteSelectedRowsWithNotice(toDelete);
          return;
        }
      }

      if ((e.key === "=" || e.key === "+" || e.key === "-") && !isEditableKeyTarget(e.target)) {
        e.preventDefault();
        if (!current) {
          useNoticeStore.getState().show("Select a bar first — then = or - changes its duration.", { tone: "refusal", undoAfter: null });
          return;
        }
        const delta = e.key === "-" ? -1 : 1;
        void conductor.dispatch("row.resize", { days: delta, rowId: current });
        return;
      }

      // ⚠ From NO selection, Down lands on the first row rather than the second.
      if (e.key === "ArrowDown") return goTo(at < 0 ? 0 : at + 1);
      if (e.key === "ArrowUp") return goTo(at < 0 ? 0 : at - 1);

      /**
       * ⚠⚠ **`Home`/`End` — RULED 2026-08-28, and the ruling is written into
       * `keymap.md` rather than inferred from here.** They had been deliberately
       * left out: on the grid they mean the first and last CELL OF A ROW, which
       * this surface has no equivalent of, and *"plausible is not ruled"*.
       *
       * ⚠⚠ **Ruled: they move the VIEW, not the SELECTION.** Both readings were
       * live and the other one — first/last row — is the grid's. This surface
       * treats them as TIMELINE NAVIGATION, consistent with `Alt`+arrow panning
       * already living here and with `Home`/`End` meaning *the ends of this
       * thing* on a horizontally scrolling surface. ⚠ It also leaves the
       * selection alone, so a reader can survey the programme's extent without
       * losing the row they were on — which the row reading would not allow.
       *
       * ⚠ The DISPLAYED rows, not every task: a filtered or collapsed view's
       * "end" is the end of what is on screen. `spanOfRows` over `order` is the
       * same span *Fit the selection* measures, so the two cannot disagree.
       */
      if (e.key === "Home" || e.key === "End") {
        const pane = ganttScroll.current;
        const win = timelineWindow(store.derived);
        const span = spanOfRows(store.derived, order);
        // ⚠ An unscheduled programme has no span and therefore no ends. Falling
        // through would scroll to 0 and read as "Home worked, End did nothing".
        if (!pane || !win || !span) return;
        e.preventDefault();
        pane.scrollLeft =
          e.key === "Home"
            ? scrollLeftToStart(span.startDay, win.from, pxPerDay)
            : scrollLeftToEnd(span.finishDay, win.from, pxPerDay, pane.clientWidth);
        return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // ⚠ `pxPerDay` joins the deps for `Home`/`End`: a listener holding a stale
    // zoom would scroll to where the finish USED to be, which looks like a
    // rounding error rather than a stale closure.
  }, [model, sheet.columns, pxPerDay]);

  /**
   * How the selected row reads aloud — `keymap.md` open item 4's remainder,
   * closed 2026-08-28.
   *
   * ⚠ The dates come from `derived`, not from cells: that is the whole point of
   * announcing anything on this surface. A row the engine could not schedule says
   * so rather than reading an empty range.
   *
   * ⚠⚠ **The LINKS, the PROGRESS LINE and the BASELINE were drawn and announced
   * by nothing**, so a reader heard when a task runs and never that it is late,
   * blocked, or behind. **The rationing is the design** — see
   * `gantt/selectionSpeech.ts`, which holds the ruling, the sentence and its
   * accepted cost. Everything below only GATHERS; not one word is assembled here.
   */
  const levellingGhost = useLevellingReviewStore((s) => reviewGhostFor(s, sheet));
  const sharedScenarios = useSheetStore(sharedScenarioList);
  const selectionFacts = useMemo<SpokenSelection | null>(() => {
    const rowId = selection.rowId;
    if (!rowId) return null;
    const row = sheet.rows.find((r) => r.id === rowId);
    if (!row) return null;
    // ⚠ The first NON-system column is the name, the same rule the row detail
    // panel follows with its `fields[0]?.text || "(unnamed)"`.
    const nameCol = sheet.columns.find((c) => !c.system) ?? sheet.columns[0];
    const name = String((nameCol && row.cells[nameCol.id]) ?? "").trim() || "(unnamed)";
    const task = derived?.tasks.get(rowId);

    /**
     * ⚠ Links are read through `readLinks`, not by splitting the cell here. The
     * encoding is `<rowId>:<type>:<lag>` and `predecessorCell.ts` owns it —
     * a second parser is how a stored form and its reader stop agreeing.
     * ⚠ Successors are a SCAN, because nothing stores the reverse edge: a row
     * knows what it waits on and never what waits on it.
     */
    const predCol = sheet.columns.find((c) => c.system === "predecessors");
    const predecessors = predCol ? readLinks(row.cells[predCol.id]).length : 0;
    const successors = predCol
      ? sheet.rows.filter(
          (r) => r.id !== rowId && readLinks(r.cells[predCol.id]).some((l) => l.from === rowId),
        ).length
      : 0;

    /**
     * ⚠⚠ **THE SAME CALENDAR THE CHART IS DRAWN WITH, VIA THE SAME MODULE.**
     * `progressLine` degrades to PLAIN days when handed no calendar, so passing
     * `undefined` here would announce a number the chart contradicts, wrong by
     * exactly the weekends and unfalsifiable — a canvas and a sentence share no
     * assertion. ⚠ One row in, one point out: `progressLine` is per-row
     * independent and skips summaries itself, which is why a summary correctly
     * yields nothing rather than a rollup spoken twice.
     */
    const dataDate = sheet.schedule.dataDate;
    const progressDeviationDays =
      dataDate && task
        ? (progressLine({
            rows: [{ id: rowId, result: task }],
            dataDate,
            calendarFor: progressCalendarFor(sheet, derived, timelineWindow(derived)),
          })[0]?.deviationDays ?? null)
        : null;

    /**
     * ⚠ `finishDays` is already `null` when the row is not in the baseline and
     * `0` when it is on plan, so the two silences arrive here distinguished and
     * leave indistinguishable — deliberately. `selectionSpeech.ts` records why,
     * and its tests pin it so nobody closes the gap by lengthening the sentence.
     */
    const bars = comparisonBars(sheet, view.compareBaselineId, view.compareScenarioId, levellingGhost, sharedScenarios);
    const variance = varianceFor(
      bars.baseline,
      rowId,
      // ⚠ `durationDays` is required by the signature and is NOT what this reads:
      // only `finishDays` is announced, and that is a difference of two finish
      // dates. Derived from the engine's own day indices rather than passed as a
      // placeholder `0` — a wrong number handed to a function is a wrong number
      // whether or not today's caller looks at it.
      task ? { start: task.start, finish: task.finish, durationDays: task.finishDay - task.startDay + 1 } : undefined,
    );

    return {
      name,
      dates: task ? { start: task.start, finish: task.finish } : null,
      predecessors,
      successors,
      progressDeviationDays,
      baselineFinishDays: variance.finishDays,
      ...(bars.comparedTo ? { comparedTo: bars.comparedTo } : {}),
      ...(bars.proposal ? { levellingFinishDays: variance.finishDays === null ? null : -variance.finishDays } : {}),
      repeats: sheet.recurrences?.[rowId] ? describePattern(sheet.recurrences[rowId]!) : null,
    };
  }, [selection.rowId, sheet, derived, view.compareBaselineId, view.compareScenarioId, levellingGhost, sharedScenarios]);

  /**
   * ⚠⚠ **ONE GATHER, TWO SENTENCES.** `Alt`+`Shift`+`D` speaks the FULL
   * description and the live region speaks the rationed one, and both read this
   * same object — so the chord cannot come to describe a different row from the
   * one the surface just announced. A second gatherer for the chord is exactly
   * how a stored form and its reader stop agreeing.
   */
  const selectionSpoken = selectionFacts ? speakSelection(selectionFacts) : "";

  /**
   * ⚠ A REF, not a dependency. The chord's handler is registered once; putting
   * the facts in its dependency array would tear down and re-add a `window`
   * listener on every arrow press, for a value the handler only reads at event
   * time. Same reason the effect below reads `document.activeElement` live.
   */
  const factsRef = useRef<SpokenSelection | null>(null);
  /** Alternates the live region's text so a repeated chord is announced again. */
  const describeNonce = useRef(0);
  useEffect(() => {
    factsRef.current = selectionFacts;
  }, [selectionFacts]);

  /**
   * ⚠⚠ **TWO MECHANISMS, BECAUSE THEY ANSWER DIFFERENT MOMENTS — and driving is
   * why there are two.** The live region was written first and alone, and it said
   * nothing at all to someone who TABBED IN: an `aria-live` region speaks when its
   * text CHANGES, and arriving on a surface changes nothing. A reader was told
   * what they had selected only after altering it.
   *
   * The accessible NAME covers arrival — a screen reader reads it on focus — and
   * carries the same sentence. The live region covers movement afterwards, and is
   * gated on focus so it cannot talk over the grid announcing its own cell.
   */
  useEffect(() => {
    const a = document.activeElement;
    if (!(a instanceof Element) || !a.closest('[data-surface="timeline"]')) return;
    setTimelineSays(selectionSpoken);
  }, [selectionSpoken]);


  /**
   * §12.7's header band, decided ONCE and handed to both panels.
   *
   * ⚠⚠ The same argument as the row model above, one band up. Each panel draws
   * its own header, so a band either of them sized for itself would put the two
   * first rows at different heights — and every bar would then sit beside the
   * wrong task, which is the failure this module exists to prevent. Neither
   * panel can compute it alone in any case: the grid cannot see the timescale's
   * minimum and the Gantt cannot see the columns' angles.
   *
   * ⚠ Keyed on the COLUMNS, not on the sheet. A band recomputed on every
   * keystroke in a cell would resize two canvases per character.
   */
  const headerHeight = useMemo(
    // ⚠ The BROWSER's metrics, not the estimator's. See `textMetrics.ts` — the
    // estimate is wrong in both directions for this font, so a band sized by it
    // is too tall for some headers and too short for others.
    () => screenHeaderHeight(sheet.columns, measureScreenText),
    [sheet.columns],
  );

  const sync = useCallback((from: "grid" | "gantt", top: number) => {
    if (syncing.current) return;
    syncing.current = true;
    const target = from === "grid" ? ganttScroll.current : gridScroll.current;
    if (target && target.scrollTop !== top) target.scrollTop = top;
    requestAnimationFrame(() => {
      syncing.current = false;
    });
  }, []);

  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const onMove = (m: MouseEvent) => {
      // ⚠ Clamped by `clampSplitRatio` in the store, not here — one opinion about
      // the range, and it is the same one `ViewSchema.splitRatio` validates. It
      // clamps to 0..1 inclusive, so the divider really does reach either
      // extreme (§6.2).
      setSplit((m.clientX - rect.left) / rect.width);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const summaryStrip = useMemo(() => {
    if (!legendOpen || !sheet.scheduleEnabled || !derived) return null;
    const span = programmeSpan(derived);
    if (!span) return null;
    let leafCount = 0;
    let criticalCount = 0;
    const base = activeBaseline(sheet);
    let endRowFinishVar: number | null = null;
    let maxSlipDays: number | null = null;
    for (const [id, t] of derived.tasks) {
      if (t.role === "summary") continue;
      leafCount++;
      if (t.critical) criticalCount++;
      if (base) {
        const v = varianceFor(base, id, { start: t.start, finish: t.finish, durationDays: t.finishDay - t.startDay + 1 });
        if (v.finishDays !== null && (maxSlipDays === null || v.finishDays > maxSlipDays)) {
          maxSlipDays = v.finishDays;
        }
        if (t.finishDay === span.finishDay && v.finishDays !== null) {
          if (endRowFinishVar === null || v.finishDays > endRowFinishVar) {
            endRowFinishVar = v.finishDays;
          }
        }
      }
    }
    const projectVarianceDays = endRowFinishVar ?? maxSlipDays;
    return {
      start: fromDayIndex(span.startDay),
      finish: fromDayIndex(span.finishDay),
      spanDays: Math.max(1, span.finishDay - span.startDay + 1),
      leafCount,
      criticalCount,
      baselineName: base?.name ?? null,
      projectVarianceDays,
    };
  }, [legendOpen, sheet, derived]);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, overflow: "hidden" }}>
      {lens && <LookAheadBanner lens={lens} />}
      {!deckActive && (
        <Toolbar
          shown={model.rows.length}
          matched={model.matched}
          total={sheet.rows.length}
          pxPerDay={pxPerDay}
          setPxPerDay={setPxPerDay}
          linkMode={linkMode}
          setLinkMode={setLinkMode}
          scaleLabel={scaleLabel}
          quickFilterOpen={quickFilterOpen}
          quickFilterActive={isQuickFilterActive(quickFilter)}
          onToggleQuickFilter={() => setQuickFilterOpen((o) => !o)}
          onFitSchedule={handleFitSchedule}
          onFitSelection={handleFitSelection}
          onJumpToday={handleJumpToday}
          legendOpen={legendOpen}
          onToggleLegend={() => setLegendOpen((v) => !v)}
          onOpenBulkEdit={() => setBulkEditOpen(true)}
        />
      )}
      <BulkEditDialog
        open={bulkEditOpen}
        rowIds={(() => {
          const order = sheet.rows.map((r) => String(r.id));
          const picked = selectedRowIds(selection, order);
          return picked.length > 0 ? picked : selection.rowId ? [String(selection.rowId)] : [];
        })()}
        onClose={() => setBulkEditOpen(false)}
      />
      {!deckActive && quickFilterOpen && (
        <QuickFilterBar
          value={quickFilter}
          onChange={setQuickFilter}
          matched={model.matched}
          total={sheet.rows.length}
        />
      )}
      <div ref={wrapRef} style={{ flex: "1 1 auto", display: "flex", minHeight: 0 }}>
        {/*
          ⚠ `flexShrink: 0` — without it this pane defaults to `flex-shrink: 1`
          and the Gantt's intrinsic content width shrinks it, so the width below
          was a REQUEST rather than the split. Measured before the fix: asking
          for 0.8 rendered 0.68, and asking for 1 rendered 0.726 with the Gantt
          keeping 407px of a 1508px row. §6.2's "either extreme" and the header's
          standalone-Gantt claim were true in one direction only — 0 worked
          because a zero-width pane cannot be shrunk further, which is exactly
          why the broken direction went unnoticed.
        */}
        <div
          style={{
            width: `calc(${split * 100}% - ${DIVIDER / 2}px)`,
            flexShrink: 0,
            minWidth: 0,
            overflow: "hidden",
          }}
        >
          <Grid
            model={model}
            headerHeight={headerHeight}
            scrollRef={(el) => (gridScroll.current = el)}
            onScroll={(t) => sync("grid", t)}
          />
        </div>
        <div
          onMouseDown={startDrag}
          // ⚠ `null`, not the number: "back to the default" and "deliberately
          // saved at the default" are different states, and only null survives a
          // later change to `DEFAULT_SPLIT_RATIO` meaning what it says.
          onDoubleClick={() => setSplit(null)}
          title="Drag to resize · double-click to reset · drag to either edge for one pane only"
          style={{
            width: DIVIDER,
            flex: "0 0 auto",
            cursor: "col-resize",
            background: "var(--border)",
          }}
        />
        <div style={{ flex: "1 1 auto", minWidth: 0, overflow: "hidden" }}>
          <Gantt
            model={model}
            headerHeight={headerHeight}
            pxPerDay={pxPerDay}
            linkMode={linkMode}
            onScaleLabel={setScaleLabel}
            scrollRef={(el) => (ganttScroll.current = el)}
            surfaceLabel={selectionSpoken}
            surfaceDescribedBy={timelineHelpId}
            onScroll={(t) => sync("gantt", t)}
            lookAheadWindow={lens ? lens.window : null}
            // Ctrl/Cmd+scroll and pinch — the SAME zoom state the toolbar and the chords write.
            onZoom={setPxPerDay}
            labelReachRef={labelReachRef}
          />
          {/*
            ⚠ Off-screen rather than `display: none` — a hidden element is not
            announced at all, which is the failure this is here to avoid. The
            clip-rect idiom keeps it in the accessibility tree while taking no
            space and drawing nothing.
          */}
          <div
            role="status"
            aria-live="polite"
            style={{
              position: "absolute",
              width: 1,
              height: 1,
              overflow: "hidden",
              clip: "rect(0 0 0 0)",
              whiteSpace: "nowrap",
            }}
          >
            {timelineSays}
          </div>
          {/*
            The timeline's description (2026-10-06). The bars are drawn on a canvas, which a screen
            reader cannot read; the grid holds the same rows as text. ⚠ `hidden` is right here: a
            description referenced by id is read even when hidden, and it must not be read twice.
          */}
          <div id={timelineHelpId} hidden>
            A drawing of the rows in the grid. The grid holds the same rows as text and can be read
            and edited with the keyboard: press Shift+Tab to go back to it.
          </div>
        </div>
      </div>
      {loadShown && <ResourceLoadPane pxPerDay={pxPerDay} split={split} divider={DIVIDER} ganttScroll={getGanttScroll} />}
      {summaryStrip && !deckActive && (
        <div
          data-gantt-summary-strip
          role="region"
          aria-label={tr("Schedule summary and legend")}
          style={{
            flex: "0 0 auto",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
            padding: "4px 10px",
            borderTop: "1px solid var(--border)",
            background: "var(--bg-panel)",
            fontSize: 11,
            color: "var(--text-dim)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ color: "var(--text)", fontWeight: 600 }}>
              {summaryStrip.start} → {summaryStrip.finish}
            </span>
            <span>
              {summaryStrip.spanDays}d {tr("span")}
            </span>
            <span>
              {summaryStrip.leafCount} {tr("tasks")}
            </span>
            <span style={{ color: summaryStrip.criticalCount > 0 ? "var(--danger)" : "var(--text-dim)", fontWeight: 500 }}>
              {summaryStrip.criticalCount} {tr("critical")}
            </span>
            {summaryStrip.baselineName && summaryStrip.projectVarianceDays !== null && (
              <span
                style={{
                  color:
                    summaryStrip.projectVarianceDays > 0
                      ? "var(--danger)"
                      : summaryStrip.projectVarianceDays < 0
                        ? "var(--accent)"
                        : "var(--text-dim)",
                  fontWeight: 500,
                }}
              >
                {summaryStrip.projectVarianceDays === 0
                  ? tr("On baseline")
                  : `${summaryStrip.projectVarianceDays > 0 ? `+${summaryStrip.projectVarianceDays}` : summaryStrip.projectVarianceDays}d vs ${summaryStrip.baselineName}`}
              </span>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            {(
              [
                ["var(--danger, #e05252)", tr("Critical"), false],
                ["var(--accent, #3ea86c)", tr("Normal"), false],
                ["var(--text-dim, #8a94a6)", tr("Summary"), false],
                ["var(--accent, #3ea86c)", tr("Milestone"), true],
                ["var(--border, #64748b)", tr("Baseline"), false],
              ] as const
            ).map(([color, label, diamond]) => (
              <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10 }}>
                <span
                  aria-hidden
                  style={{
                    width: diamond ? 7 : 10,
                    height: diamond ? 7 : 6,
                    borderRadius: diamond ? 1 : 2,
                    transform: diamond ? "rotate(45deg)" : undefined,
                    background: color,
                    display: "inline-block",
                  }}
                />
                {label}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
