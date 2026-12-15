/**
 * Focus for a control that its OWN action takes off the page — the 0.6.5 accessibility re-walk.
 *
 * ⚠⚠ **Found by driving every 0.6.5 surface by keyboard (`tools/probes/a11y-065.steps.mjs`).** A
 * button that removes itself when pressed — the Editing-scenario banner's *Return to the live
 * schedule*, the status bar's *Return to live* and ghost-bar *Stop*, a leave line's ✕, a task
 * template's *Delete*, Compare's *Adopt* confirmation and its *Cancel* — left focus on `<body>`. The
 * app's own keys do not reach `<body>`, so the next arrow, Tab or shortcut did nothing at all, and a
 * screen reader was left with nowhere: the same failure `modalFocus.ts` fixed for a modal that
 * closes, here for a control that goes on its own.
 *
 * The decision is `rescueTarget`, made without a DOM and tested in `focusRescue.test.ts`;
 * `rescueFocusSoon` only asks it, once React has taken the control away.
 */

export interface RescueScene<T> {
  /** What has focus now. */
  active: T | null;
  isBody: (el: T) => boolean;
  isAttached: (el: T) => boolean;
  /**
   * Whether `el` can hold focus at all — `false` for a DISABLED control (0.6.6 accessibility walk).
   * Omitted, everything can.
   *
   * ⚠⚠ A button that disables ITSELF when pressed — Accept all with every move now ticked, Post with
   * the box now empty — is still `document.activeElement`, attached, in the frame after it is pressed;
   * the browser moves focus to `<body>` only later. Asked "is focus lost?" then, the answer was no, and
   * it was lost a moment afterwards. So a disabled element holding focus counts as lost, and a disabled
   * candidate is passed over.
   */
  canHoldFocus?: (el: T) => boolean;
  /** Where focus should go, best first — the nearest thing that still makes sense, then the grid. */
  candidates: readonly (T | null | undefined)[];
}

/**
 * Where focus should go, or `null` to leave it.
 *
 * - focus is still on something on the page that can hold it (the pressed button survived, or the
 *   action opened a field or a dialog that took focus) → leave it: `null`;
 * - focus is LOST — on `<body>`, nowhere, on an element no longer in the document, or on one that has
 *   just been disabled → the first candidate that is on the page, is not `<body>` and can hold focus;
 *   none → `null`.
 */
export function rescueTarget<T>(s: RescueScene<T>): T | null {
  const holds = s.canHoldFocus ?? (() => true);
  const lost = s.active === null || s.isBody(s.active) || !s.isAttached(s.active) || !holds(s.active);
  if (!lost) return null;
  for (const c of s.candidates) {
    if (c && s.isAttached(c) && !s.isBody(c) && holds(c)) return c;
  }
  return null;
}

/** The grid — where the person's keys work — when nothing nearer is left. */
const grid = (): HTMLElement | null => (typeof document === "undefined" ? null : document.querySelector<HTMLElement>(".grid-root"));

/**
 * After the current render, move focus to the first of `candidates()` (then the grid) if the control
 * that had it has gone. Candidates are read THEN, not now: the element to land on is often one the
 * same render is about to create (a Rename button coming back in place of its field).
 */
export function rescueFocusSoon(candidates: () => readonly (HTMLElement | null | undefined)[] = () => []): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  window.requestAnimationFrame(() => {
    const target = rescueTarget<Element>({
      active: document.activeElement,
      isBody: (el) => el === document.body,
      isAttached: (el) => el.isConnected,
      canHoldFocus: (el) => !(el as Element & { disabled?: unknown }).disabled,
      candidates: [...candidates(), grid()],
    });
    if (target instanceof HTMLElement) target.focus();
  });
}
