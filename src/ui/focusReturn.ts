/**
 * Where keyboard focus goes after a click on the app's CHROME — the toolbar, its More menu, the
 * menu bar — has done its job.
 *
 * ⚠⚠ **Found by the docs agent: after clicking a toolbar button, focus stayed ON the button, so the
 * next Space pressed it again** — Add row, then Space, added a second row. The More menu left focus
 * on "More tools" (Space reopened it) and a menu item left it on `<body>`, which the app's shortcuts
 * do not reach (`ReportView.tsx` records the same finding for a closed report).
 *
 * The rule, the one `ReportView`, `DashboardView` and `SnapshotView` already follow when they close:
 * focus goes back to what had it before the chrome was touched, or to the grid.
 * ⚠ **Unless something else has taken it.** An action that opens a dialog, a panel with an input or
 * a cell editor has put focus where the person now wants it; pulling it back to the grid would undo
 * that. Only focus left on the chrome itself, or dropped to `<body>`, is moved.
 *
 * Generic over the element type and handed its DOM questions, so it is decided here without a DOM
 * and the components only ask.
 */
export interface FocusScene<T> {
  /** `document.activeElement` — `null` when nothing has focus. */
  active: T | null;
  isBody: (el: T) => boolean;
  /** Is this element part of the chrome that was clicked (toolbar, menu bar, an open menu)? */
  inChrome: (el: T) => boolean;
  /** What had focus when the chrome was first pressed. */
  remembered: T | null;
  /** Still in the document — a remembered element can have unmounted meanwhile. */
  isAttached: (el: T) => boolean;
  /** The grid, when there is one on screen. */
  grid: T | null;
}

/** The element to focus, or `null` to leave focus where it is. */
export function focusBackTo<T>(s: FocusScene<T>): T | null {
  const stranded = s.active === null || s.isBody(s.active) || s.inChrome(s.active);
  if (!stranded) return null;
  const back = s.remembered && s.isAttached(s.remembered) && !s.isBody(s.remembered) && !s.inChrome(s.remembered) ? s.remembered : s.grid;
  return back === s.active ? null : back;
}

/** What had focus, as worth remembering — `null` for `<body>` or the chrome itself. */
export function focusWorthRemembering(chrome: (el: Element) => boolean): HTMLElement | null {
  const a = document.activeElement;
  return a instanceof HTMLElement && a !== document.body && !chrome(a) ? a : null;
}

/**
 * Give focus back after chrome has run an action — `focusBackTo` against the live document.
 * `chrome` answers whether an element is part of the surface that was clicked.
 */
export function giveFocusBack(remembered: HTMLElement | null, chrome: (el: Element) => boolean): void {
  const target = focusBackTo<Element>({
    active: document.activeElement,
    isBody: (el) => el === document.body,
    inChrome: chrome,
    remembered,
    isAttached: (el) => document.contains(el),
    grid: document.querySelector(".grid-root"),
  });
  if (target instanceof HTMLElement) target.focus();
}
