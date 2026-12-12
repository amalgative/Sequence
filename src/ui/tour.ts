/**
 * The first-run welcome tour — six stops, each a callout pointing at real UI (decided 2026-10-03:
 * a skippable first-run welcome tour, reopenable from Help).
 *
 * ⚠⚠ **THE DECISIONS ARE HERE AND THE DRAWING IS IN `WelcomeTour.tsx`**, for the reason
 * `startup.ts` records: this suite cannot mount a React component, so a rule left inline in one is
 * a rule nothing can assert. Whether the tour shows, which step comes next, what a key does, where
 * the callout lands and what each step points at are all answered here, without a DOM.
 *
 * ⚠ There is no spec clause for onboarding, and neither Draft nor Redline has a tour to match —
 * both were searched (2026-10-03). This is the family's first, so its shape is set here: a modal
 * callout over a dimmed window, one highlighted target per step, Back / Next / Skip tour, Esc skips.
 *
 * ## ⚠⚠ "FIRST LAUNCH" IS A FACT ON DISK, NOT A SESSION FLAG
 *
 * Seen-ness is a `welcome-tour` config blob (`state/tourStore.ts`), the same mechanism the file
 * chooser's favourites use — the OS config directory on the desktop, `localStorage` only in the
 * browser, where there is nothing else. It is written when the tour is DISMISSED (Skip, Esc, or
 * Done on the last step), so somebody who quits half way through sees it once more.
 *
 * ## ⚠⚠ DEV BUILDS DO NOT OPEN IT BY THEMSELVES
 *
 * Every probe under `tools/probes/` starts a fresh browser context, accepts the licence gate and
 * then expects the app. A modal tour on top would block every one of them. So a dev build offers it
 * only when the URL asks — `?tour=first-run` — which is what `tools/probes/welcome-tour.steps.mjs`
 * does. Help ▸ Take the tour works in every build.
 */

/** A rectangle in viewport pixels — `DOMRect`'s shape without the DOM. */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type Side = "right" | "bottom" | "top" | "left";

/**
 * What a step points at. Three kinds, because the three kinds of target are proved real three
 * different ways (`tour.test.ts`'s anchor registry):
 *
 * - `css` — attributes written literally in a component (`data-surface="timeline"`);
 * - `panel` — a rail button, whose `data-panel` is rendered from `PANELS`;
 * - `menu` — a menu-bar title, found by its label among `MENUS`.
 */
export type TourAnchor = { css: string } | { panel: string } | { menu: string };

export interface TourStep {
  id: string;
  title: string;
  /**
   * One or two plain sentences. `**…**` is set in bold — used for menu paths, which
   * `tour.test.ts` walks against the real menus. `{mod}` reads Ctrl, or Cmd on a Mac.
   */
  body: string;
  /** Tried in order; the first that is on screen is highlighted. None on screen → centred callout. */
  anchors: TourAnchor[];
  /**
   * Frame EVERY anchor on screen together rather than the first — the grid and the chart are one
   * stop ("Grid and Gantt"), and lighting only the chart dimmed the grid the sentence starts with.
   */
  frameAll?: boolean;
  /** Where the callout would like to sit. `placeCallout` flips it when it does not fit. */
  side: Side;
  /**
   * The target only exists with a schedule open. ⚠ On the start screen the tour opens the Worked
   * example when it reaches the first such step — through `file.openDemo`, the start screen's own
   * door — rather than pointing at nothing. Skipping on the first step opens nothing.
   */
  needsDocument: boolean;
}

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: "rail",
    title: "Welcome to Sequence",
    body: "A quick look round. Every panel opens from this rail, grouped by job. Settings is at the bottom.",
    anchors: [{ css: '[role="toolbar"][aria-label="Panels"]' }],
    side: "right",
    needsDocument: false,
  },
  {
    id: "schedule",
    title: "Grid and Gantt",
    body: "Type tasks into the grid. On the chart, drag a bar to move it or its end to change the duration. {mod}+scroll zooms; Shift+scroll pans.",
    anchors: [{ css: '[role="grid"]' }, { css: '[data-surface="timeline"]' }],
    frameAll: true,
    side: "bottom",
    needsDocument: true,
  },
  {
    id: "progress",
    title: "Recording progress",
    body: "Select tasks and choose **Schedule ▸ Mark complete**. Progress counts as of the data date, set with **Schedule ▸ Set the data date…**",
    anchors: [{ menu: "Schedule" }],
    side: "bottom",
    needsDocument: true,
  },
  {
    id: "lookahead",
    title: "Look-ahead",
    body: "This panel lists the work due in the next few weeks. Show in Gantt puts just that window on the chart.",
    anchors: [{ panel: "lookahead" }],
    side: "right",
    needsDocument: true,
  },
  {
    id: "output",
    title: "Reports and export",
    body: "Reports, dashboards and print previews are in the Report menu. To save a PDF, a spreadsheet or Schedule XML, use **File ▸ Export**.",
    anchors: [{ menu: "Report" }],
    side: "bottom",
    needsDocument: true,
  },
  {
    id: "updates",
    title: "Staying up to date",
    body: "**Help ▸ Check for Updates…** looks for a new version, and an update button appears when there is one. Take this tour again from **Help ▸ Take the tour**.",
    anchors: [{ css: "[data-update-indicator]" }, { css: "[data-update-offer]" }, { menu: "Help" }],
    side: "bottom",
    needsDocument: false,
  },
];

/** The CSS selector an anchor resolves through. A menu title needs its label checked as well. */
export function anchorSelector(a: TourAnchor): string {
  if ("css" in a) return a.css;
  if ("panel" in a) return `[role="toolbar"][aria-label="Panels"] [data-panel="${a.panel}"]`;
  return "[data-menu-title]";
}

/** The smallest rectangle holding all of `rects`, or null for none. */
export function unionRect(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const left = Math.min(...rects.map((r) => r.left));
  const top = Math.min(...rects.map((r) => r.top));
  const right = Math.max(...rects.map((r) => r.left + r.width));
  const bottom = Math.max(...rects.map((r) => r.top + r.height));
  return { left, top, width: right - left, height: bottom - top };
}

/**
 * The spotlight's frame: the target padded by `pad`, then kept inside the window. ⚠ The rail is
 * flush with the left edge and the Gantt with the right, so a padded frame drew half its outline off
 * screen and the target read as unframed on that side.
 */
export function spotlightRect(target: Rect, viewport: { width: number; height: number }, pad: number): Rect {
  const left = Math.max(1, target.left - pad);
  const top = Math.max(1, target.top - pad);
  const right = Math.min(viewport.width - 1, target.left + target.width + pad);
  const bottom = Math.min(viewport.height - 1, target.top + target.height + pad);
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/** The body with `{mod}` resolved, split into plain and bold runs. */
export function bodyRuns(body: string, mac: boolean): { text: string; bold: boolean }[] {
  const text = body.replace(/\{mod\}/g, mac ? "Cmd" : "Ctrl");
  return text
    .split("**")
    .map((t, i) => ({ text: t, bold: i % 2 === 1 }))
    .filter((r) => r.text.length > 0);
}

/* -------------------------------------------------------------------------- */
/* Whether it shows                                                           */
/* -------------------------------------------------------------------------- */

export interface AutoShowContext {
  /** The tour store has read the disk. Before that, "not seen" means "not known". */
  hydrated: boolean;
  seen: boolean;
  /** A Vite dev build — `import.meta.env.DEV`. */
  devBuild: boolean;
  /** The page URL's search string, e.g. `"?tour=first-run"`. */
  search: string;
}

/** The URL switch that lets a dev build behave like a first launch. */
export const FIRST_RUN_FLAG = "first-run";

/**
 * Should the tour open by itself, now?
 *
 * ⚠ `hydrated` FIRST: the store starts with `seen: false`, and reading that before the disk answers
 * would show the tour to everybody on every launch for the few milliseconds it takes — and a modal
 * that flashes is worse than none.
 */
export function shouldAutoShow(ctx: AutoShowContext): boolean {
  if (!ctx.hydrated) return false;
  if (ctx.seen) return false;
  if (ctx.devBuild) return new URLSearchParams(ctx.search).get("tour") === FIRST_RUN_FLAG;
  return true;
}

/* -------------------------------------------------------------------------- */
/* Moving through it                                                          */
/* -------------------------------------------------------------------------- */

export interface TourState {
  open: boolean;
  index: number;
}

export const TOUR_CLOSED: TourState = { open: false, index: 0 };

export type TourEvent = "start" | "next" | "back" | "skip";

export interface TourTransition {
  state: TourState;
  /** The dismissal is final — write "seen". True for Skip, Esc and Done on the last step. */
  markSeen: boolean;
}

/**
 * One step of the tour's state machine.
 *
 * ⚠ Next on the LAST step is Done: it closes and marks seen, exactly as Skip does. A tour that
 * reached the end and still showed itself on the next launch would be the defect this exists to
 * avoid.
 */
export function tourTransition(s: TourState, e: TourEvent, count = TOUR_STEPS.length): TourTransition {
  switch (e) {
    case "start":
      return { state: { open: true, index: 0 }, markSeen: false };
    case "skip":
      return { state: TOUR_CLOSED, markSeen: s.open };
    case "back":
      return { state: s.open ? { open: true, index: Math.max(0, s.index - 1) } : s, markSeen: false };
    case "next":
      if (!s.open) return { state: s, markSeen: false };
      if (s.index >= count - 1) return { state: TOUR_CLOSED, markSeen: true };
      return { state: { open: true, index: s.index + 1 }, markSeen: false };
  }
}

/* -------------------------------------------------------------------------- */
/* Keys                                                                       */
/* -------------------------------------------------------------------------- */

export type TourKey =
  | { kind: "skip" }
  | { kind: "next" }
  | { kind: "back" }
  /** Move focus to this index among the callout's focusable controls. */
  | { kind: "focus"; index: number }
  /** Not the tour's key — but it must not reach the app behind a modal either. */
  | { kind: "swallow" };

/**
 * What a key does while the tour is open.
 *
 * ⚠⚠ **Tab WRAPS inside the callout** — the focus trap. Without it, Tab walks out of the dialog into
 * the dimmed window, and the next Enter presses a toolbar button nobody can see properly.
 * ⚠ `focused` is -1 when focus is outside the callout (it was clicked away, or never arrived): Tab
 * then lands on the first control and Shift+Tab on the last, never further out.
 * ⚠ Enter and Space are NOT handled: on a focused button the browser already presses it.
 */
export function tourKey(key: string, shift: boolean, focused: number, focusable: number): TourKey {
  if (key === "Escape") return { kind: "skip" };
  if (key === "ArrowRight") return { kind: "next" };
  if (key === "ArrowLeft") return { kind: "back" };
  if (key === "Tab" && focusable > 0) {
    if (focused < 0) return { kind: "focus", index: shift ? focusable - 1 : 0 };
    return { kind: "focus", index: (focused + (shift ? -1 : 1) + focusable) % focusable };
  }
  return { kind: "swallow" };
}

/* -------------------------------------------------------------------------- */
/* Where the callout goes                                                     */
/* -------------------------------------------------------------------------- */

/** Clear space kept between the callout and the window edge, and between it and its target. */
export const EDGE_MARGIN = 12;
export const ANCHOR_GAP = 14;

const FLIP: Record<Side, Side[]> = {
  right: ["right", "bottom", "left", "top"],
  left: ["left", "bottom", "right", "top"],
  bottom: ["bottom", "top", "right", "left"],
  top: ["top", "bottom", "right", "left"],
};

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/**
 * Where to put a callout of `size` beside `anchor` in a `viewport`.
 *
 * Tries the preferred side, then the others in a fixed order; the first side with room for the
 * whole callout wins, and the callout is centred on the target along that side. A target too big
 * for any side to have room (the Gantt filling a small window) gets the callout INSIDE its bottom
 * edge. No anchor at all → centred in the window.
 *
 * ⛔⛔ **WHATEVER HAPPENS ABOVE, THE RESULT IS CLAMPED INTO THE WINDOW.** "Callouts must not be cut
 * off at the window edge" — the rail is flush against the left edge and the menu titles against the
 * top, so centring on them alone puts half a callout off screen.
 */
export function placeCallout(
  anchor: Rect | null,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  prefer: Side,
): { left: number; top: number; side: Side | "center" | "inside" } {
  const maxLeft = viewport.width - size.width - EDGE_MARGIN;
  const maxTop = viewport.height - size.height - EDGE_MARGIN;
  const fit = (left: number, top: number) => ({
    left: clamp(left, EDGE_MARGIN, maxLeft),
    top: clamp(top, EDGE_MARGIN, maxTop),
  });

  if (!anchor) {
    return { ...fit((viewport.width - size.width) / 2, (viewport.height - size.height) / 2), side: "center" };
  }

  const cx = anchor.left + anchor.width / 2 - size.width / 2;
  const cy = anchor.top + anchor.height / 2 - size.height / 2;
  const right = anchor.left + anchor.width;
  const bottom = anchor.top + anchor.height;

  for (const side of FLIP[prefer]) {
    if (side === "right" && right + ANCHOR_GAP + size.width + EDGE_MARGIN <= viewport.width)
      return { ...fit(right + ANCHOR_GAP, cy), side };
    if (side === "left" && anchor.left - ANCHOR_GAP - size.width >= EDGE_MARGIN)
      return { ...fit(anchor.left - ANCHOR_GAP - size.width, cy), side };
    if (side === "bottom" && bottom + ANCHOR_GAP + size.height + EDGE_MARGIN <= viewport.height)
      return { ...fit(cx, bottom + ANCHOR_GAP), side };
    if (side === "top" && anchor.top - ANCHOR_GAP - size.height >= EDGE_MARGIN)
      return { ...fit(cx, anchor.top - ANCHOR_GAP - size.height), side };
  }
  return { ...fit(cx, bottom - size.height - ANCHOR_GAP), side: "inside" };
}
