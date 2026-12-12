/**
 * The timeline's viewport arithmetic — the window, the fit, and where to scroll.
 *
 * ⚠⚠ **THIS EXISTS BECAUSE THERE ARE NOW TWO CALLERS, AND THE FIRST COPY WAS
 * ALREADY DRIFT-SHAPED.** `Gantt.tsx` computed the window inline to draw with;
 * `keymap.md` lines 219 and 240–242 specify four chords that must move that same
 * window — *Fit the programme*, *Fit the selection*, *Scroll to today*, *Scroll
 * the timeline to the selection*. A second copy of `min(start) - 3 / max(finish)
 * + 7` would put the keyboard a few days off the drawing, and **nothing in this
 * repository would have caught it**: the numbers are in no register, the suite
 * would pass, and the two views would simply disagree by a margin nobody
 * measured. `hitTest.ts`'s zoom step was extracted the same day for the same
 * reason.
 *
 * ⚠ Typed STRUCTURALLY rather than importing `ScheduleResult`. This module is
 * geometry: it needs two numbers per task and nothing else, and a structural
 * parameter keeps `render/` from depending on the engine's shape to move a
 * scrollbar. The same argument `createSheetBridge`'s `StoreLike` already makes.
 */
import type { DayIndex } from "../../model/dates";
import { toDayIndex, fromDayIndex } from "../../model/dates";
import { MAX_PX_PER_DAY, MIN_PX_PER_DAY } from "./hitTest";

/** Only what the geometry needs: each task's own day indices. */
export interface TaskSpan {
  startDay: DayIndex;
  finishDay: DayIndex;
}
export interface DerivedLike {
  tasks: Map<string, TaskSpan>;
}

/**
 * Today, as a local `YYYY-MM-DD` — §6.2's today line.
 *
 * ⚠ **This is the ONE clock read on the timeline, it is UI-only, and it must
 * never become an engine input.** Invariant 1: the engine never touches the
 * clock, and the data date is an input precisely so a programme can be scheduled
 * as of any moment. A today line is a decoration that says where the calendar is
 * now; the data date says what the schedule is stated as of. Different facts.
 *
 * ⚠ Built from LOCAL parts, not `toISOString().slice(0, 10)`. The ISO form is
 * UTC, so for anyone west of Greenwich the today line jumps to tomorrow during
 * the evening — a bug that only appears after office hours, for some users.
 */
export function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * The window: the programme's own span, padded so bars are not flush to the edge.
 *
 * ⚠ The pad is ASYMMETRIC — 3 days before, 7 after — and that is deliberate, not
 * a typo to tidy: a bar's label is drawn to its RIGHT, so the trailing margin
 * carries text the leading one does not.
 */
export function timelineWindow(derived: DerivedLike | null | undefined): { from: string; to: string } | null {
  const span = programmeSpan(derived);
  if (!span) return null;
  return {
    from: fromDayIndex(span.startDay - WINDOW_PAD.before),
    to: fromDayIndex(span.finishDay + WINDOW_PAD.after),
  };
}

/** The days `timelineWindow` pads the programme by — and so the margin *Zoom to fit* keeps. */
export const WINDOW_PAD: FitPad = { before: 3, after: 7 };

/**
 * The programme's own extent: the earliest start to the latest finish of every scheduled row.
 *
 * ⚠ The engine's own indices — see `TaskResult.startDay`. These were once re-parsing strings the
 * scheduler produced from the very same numbers.
 * ⚠ Bars only — not the data date, and not a baseline's dates. The timeline is DRAWN from this
 * span (`timelineWindow`), so a fit wider than it would reach a calendar there is nothing drawn on:
 * the scroll cannot go left of the window's first day.
 */
export function programmeSpan(derived: DerivedLike | null | undefined): TaskSpan | null {
  if (!derived || derived.tasks.size === 0) return null;
  let startDay = Infinity;
  let finishDay = -Infinity;
  for (const t of derived.tasks.values()) {
    if (t.startDay < startDay) startDay = t.startDay;
    if (t.finishDay > finishDay) finishDay = t.finishDay;
  }
  return { startDay, finishDay };
}

/** Clear space kept past the furthest label, so its last glyph is not flush to the edge. */
export const LABEL_END_MARGIN_PX = 12;

/**
 * The window the timescale is DRAWN over: `timelineWindow`'s, run on far enough
 * that every bar's label fits — §6.2's labels, of which the right-hand one "has
 * the rest of the timeline to itself" (`barLabels.ts`).
 *
 * ⚠⚠ **WHY THE TIMESCALE GROWS RATHER THAN THE LABEL MOVING.** Found 2026-09-28
 * making the amalgative.com hero: the window ended seven days after the last
 * finish, whatever the zoom, so at a quarter/month zoom the last bars' labels ran
 * off the end of the canvas and could not be scrolled to. §6.2 gives a label a
 * SLOT — left, right, inside, above — chosen by the author; moving a right label
 * inside the view would put it somewhere nobody chose, and clipping it is the
 * bug. So the timeline extends, which is what an unbounded right slot means.
 *
 * ⚠ `from` NEVER moves, and that is what keeps this out of the keyboard's way:
 * every scroll position in `ScheduleView.tsx` is measured from `from`. Fit still
 * fits `timelineWindow` — the PROGRAMME — so fitting shows the work and the extra
 * room is there to scroll into. ⚠ Days, from pixels, so it depends on the zoom:
 * a label is a fixed number of pixels wide and a different number of days.
 *
 * `labelRightEdges` are canvas x positions (0 = `win.from`) of each label's
 * right-most pixel.
 */
export function drawnWindow(
  win: { from: string; to: string },
  labelRightEdges: readonly number[],
  pxPerDay: number,
): { from: string; to: string } {
  if (!(pxPerDay > 0) || labelRightEdges.length === 0) return win;
  const need = Math.max(...labelRightEdges) + LABEL_END_MARGIN_PX;
  // The timescale is `(to - from + 1) * pxPerDay` wide, so `to` is the last day
  // whose band must exist for `need` pixels to fit.
  const to = toDayIndex(win.from) + Math.ceil(need / pxPerDay) - 1;
  return to > toDayIndex(win.to) ? { from: win.from, to: fromDayIndex(to) } : win;
}

/** The span of a named set of rows, or null if none of them is scheduled. */
export function spanOfRows(derived: DerivedLike | null | undefined, rowIds: readonly string[]): TaskSpan | null {
  if (!derived) return null;
  const hits = rowIds.map((id) => derived.tasks.get(id)).filter((t): t is TaskSpan => !!t);
  if (!hits.length) return null;
  return {
    startDay: Math.min(...hits.map((t) => t.startDay)),
    finishDay: Math.max(...hits.map((t) => t.finishDay)),
  };
}

/**
 * The zoom that makes `days` fill `viewportPx`.
 *
 * ⚠ Clamped to the same floor and ceiling the buttons and the chords use, so
 * "fit" can never land outside the range a person can zoom back from. A one-day
 * programme in a wide window would otherwise ask for a `pxPerDay` of 1200 and
 * strand the view past `MAX_PX_PER_DAY`.
 *
 * ⚠ Guards a zero or negative width: the pane is measured from the DOM and is 0
 * before first layout. Returning the current zoom unchanged is the honest answer
 * — fitting to a window of no width is not a request that can be met.
 */
export function fitPxPerDay(span: TaskSpan, viewportPx: number, current: number): number {
  const days = span.finishDay - span.startDay + 1;
  if (!(viewportPx > 0) || !(days > 0)) return current;
  return Math.max(MIN_PX_PER_DAY, Math.min(MAX_PX_PER_DAY, viewportPx / days));
}

/** Days of clear calendar kept before and after a fitted span. */
export interface FitPad {
  before: number;
  after: number;
}

/** A fitted selection's margin, as a fraction of its length a side. */
export const FIT_MARGIN_FRACTION = 0.05;

/**
 * The margin *Zoom to selection* keeps either side of what it fits — a twentieth of the span, and
 * never less than ONE day, so a bar's first and last day are not flush against the pane's edges.
 *
 * ⚠ A fraction rather than the window's fixed 3 and 7 days: a three-day task fitted with ten days
 * of padding would fill a quarter of the pane, which is not "zoomed to" it.
 */
export function selectionPad(span: TaskSpan): FitPad {
  const days = span.finishDay - span.startDay + 1;
  const pad = Math.max(1, Math.round(days * FIT_MARGIN_FRACTION));
  return { before: pad, after: pad };
}

/** What a fit sets: the zoom, and the scroll AT that zoom. */
export interface FitView {
  pxPerDay: number;
  scrollLeft: number;
}

/**
 * ⚠⚠ **THE ONE FIT.** *Zoom to fit*, *Zoom to selection*, a double-clicked summary and the
 * look-ahead's fitted timescale all come here, so no two of them can disagree about a margin or
 * an edge: the zoom that makes `span` plus `pad` fill `viewportPx` (`fitPxPerDay`, so clamped to
 * the buttons' range), and the scroll that puts the padded start against the LEFT edge at THAT
 * zoom (`scrollLeftToStart` — see it for why not the centre).
 *
 * ⚠ The scroll is computed at the NEW zoom, in pixels: `windowFrom` does not move with the zoom
 * (`drawnWindow` only ever extends the end), so the number stays right after the re-render. A
 * caller that applied it at the OLD zoom would land the span somewhere else entirely.
 * ⚠ Clamped at MAX, a short span is narrower than the pane and sits at its left; clamped at MIN, a
 * long one runs off the right. Both are the range a person can zoom back from, which a fit honours.
 *
 * ⚠⚠ **`labels` — the right-hand labels of what is fitted** (`labelEdges.labelReaches`; fixed
 * 2026-10-07: a summary's label was cut off after *Zoom to selection* and after double-clicking
 * it). The fit was to the SPAN, and a label hangs a fixed number of PIXELS off the bar's end, so
 * the tighter the fit the surer the label fell off the pane. Now the zoom is the largest at which
 * the padded span AND every label's end (plus `LABEL_END_MARGIN_PX`) fit; the LEFT edge rule is
 * untouched — the padded start still sits against the left. A label wider than the pane at any
 * zoom is left to run off rather than zooming the work out to nothing for it.
 */
export function fitView(
  span: TaskSpan,
  pad: FitPad,
  windowFrom: string,
  viewportPx: number,
  current: number,
  labels: readonly { day: number; px: number }[] = [],
): FitView {
  const padded = { startDay: span.startDay - pad.before, finishDay: span.finishDay + pad.after };
  let pxPerDay = fitPxPerDay(padded, viewportPx, current);
  if (viewportPx > 0) {
    for (const l of labels) {
      // The label's end, measured from the left edge: `days * pxPerDay + l.px` must fit in the room.
      const days = l.day - padded.startDay;
      const room = viewportPx - LABEL_END_MARGIN_PX - l.px;
      if (days > 0 && room > 0 && days * pxPerDay > room) pxPerDay = Math.max(MIN_PX_PER_DAY, room / days);
    }
  }
  return { pxPerDay, scrollLeft: scrollLeftToStart(padded.startDay, windowFrom, pxPerDay) };
}

/**
 * How far one keyboard pan moves the timeline — `keymap.md`'s *Pan the timeline*.
 *
 * ⚠⚠ **A FRACTION OF THE PANE, NOT A NUMBER OF DAYS OR PIXELS**, and the choice
 * is the one judgement call in this binding. Days would move a different visible
 * distance at every zoom, so the same key would feel different after every
 * `Ctrl`+`=`. A fixed pixel count would crawl on a wide monitor and lurch on a
 * narrow one. A quarter of the visible width keeps a press feeling the same at
 * any zoom on any pane, and four of them move a full screen with a quarter of
 * overlap — enough context to see where you came from.
 */
export const PAN_FRACTION = 0.25;

/** One keyboard pan step, in pixels, for a pane this wide. */
export const panStep = (viewportPx: number): number => Math.max(1, Math.round(viewportPx * PAN_FRACTION));

/**
 * Where to scroll so `day` sits at the LEFT EDGE of the viewport.
 *
 * ⚠⚠ **THIS IS THE ONE `fit` WANTS, AND CENTRING IS WRONG FOR IT.** After a fit
 * the span is exactly as wide as the viewport, so centring its START day puts
 * half a screen of empty calendar before it and pushes its END off the right.
 * Driven in the real app: a 4-day selection fitted to 330px landed at 165..495
 * of a 330px pane — the zoom exactly right and the last two days invisible.
 *
 * ⚠ `scrollLeftToCentre` remains correct for *Scroll to today* and *Scroll to the
 * selection*, where the target is a point in a view whose scale nobody asked to
 * change. **Two callers, two different right answers.**
 */
export function scrollLeftToStart(day: DayIndex, windowFrom: string, pxPerDay: number): number {
  return Math.max(0, (day - toDayIndex(windowFrom)) * pxPerDay);
}

/**
 * Why Today cannot be shown on this timeline, or `null` when it can (2026-10-06).
 *
 * ⚠ Asked BEFORE scrolling: a programme that ended months ago has no timeline at today, the scroll
 * position saturates (or there is nothing to scroll at all), and Today used to do nothing and say
 * nothing — on the Worked example, opened any time after February 2026, every time.
 */
export function todayOffTimeline(today: string, win: { from: string; to: string }): string | null {
  if (today < win.from) return `Today (${today}) is before the start of this schedule's timeline (${win.from}), so there is nothing to scroll to.`;
  if (today > win.to) return `Today (${today}) is after the end of this schedule's timeline (${win.to}), so there is nothing to scroll to.`;
  return null;
}

/**
 * Where to scroll so `day` sits in the middle of the viewport.
 *
 * ⚠ Clamped at 0 only. The right-hand clamp is the scroller's own business —
 * `scrollLeft` saturates at `scrollWidth - clientWidth` on assignment, and
 * duplicating that bound here would need a width this function is not given and
 * would go stale the moment the content changed.
 */
export function scrollLeftToCentre(
  day: DayIndex,
  windowFrom: string,
  pxPerDay: number,
  viewportPx: number,
): number {
  const offset = (day - toDayIndex(windowFrom)) * pxPerDay;
  return Math.max(0, offset - viewportPx / 2);
}

/**
 * Where to scroll so `day` sits at the RIGHT EDGE of the viewport — the mirror
 * of `scrollLeftToStart`, and what `End` means on the timeline.
 *
 * ⚠⚠ **`day + 1` IS THE POINT, NOT AN OFF-BY-ONE.** A day occupies the band from
 * its own left edge to the next day's, so bringing the FINISH day fully into view
 * means putting the day AFTER it against the right edge. Scrolling to `day`
 * itself leaves the final day's bar hanging one column off the screen — the
 * finish is the one thing `End` exists to show, so losing it is the whole failure.
 *
 * ⚠ Clamped at 0 only, for the reason `scrollLeftToCentre` gives: `scrollLeft`
 * saturates on assignment, and a right-hand bound written here would need a
 * content width this function is not given and would go stale on every zoom.
 * ⚠⚠ **A CLAIM THAT STOOD HERE FOR ONE COMMIT IS RETRACTED, and it was wrong in
 * the way this repo keeps meeting.** It read: *"a programme narrower than the
 * pane clamps to 0, which is correct — `Home` and `End` agreeing is the honest
 * answer."* **They do not agree.** `timelineWindow` pads the window **three days
 * before** the programme, so `Home` lands on that padding — measured, a 3-day
 * programme in a 1000px pane gives `Home` **42** and `End` **0**.
 *
 * ⚠⚠ **AND THE TEST THAT "PROVED" IT WAS RIGGED.** It passed `windowFrom` equal
 * to the start day, which makes the offset zero — **an input NO caller can
 * produce**, because every production call site passes `timelineWindow`'s output
 * and that always pads. ⚠ *"the only caller"* stood here for one commit and was
 * loose: there are THREE call sites, all in `ScheduleView.tsx`. The claim was
 * always about what they can PRODUCE, and that is what it now says. A control assembled
 * from hand-written arguments can be quietly outside the domain the function is
 * used in; the test now builds its window with `timelineWindow` so it cannot be.
 *
 * ⚠ The BEHAVIOUR is fine and was never the problem: when the whole programme
 * fits, both ends show all of it, so the disagreement is invisible. **The claim
 * and its test were the defect** — found by reading the diff, not by running it.
 */
export function scrollLeftToEnd(
  day: DayIndex,
  windowFrom: string,
  pxPerDay: number,
  viewportPx: number,
): number {
  return Math.max(0, (day + 1 - toDayIndex(windowFrom)) * pxPerDay - viewportPx);
}
