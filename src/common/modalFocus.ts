/**
 * Keyboard focus for a MODAL surface: in on open, kept in while open, back out on close.
 *
 * ⚠⚠ **Found by the accessibility pass, 2026-10-06: `Dialog` was the only modal that kept Tab
 * inside it, and none returned focus when it closed.** The other `aria-modal` surfaces — Settings,
 * the welcome tour, Print / plot's preview, a report, a dashboard, a snapshot, the update panel,
 * Search, Unsaved changes, a milestone picture — let Tab walk straight out of the box and into the
 * grid behind the backdrop, which then took arrow keys and Enter: a keyboard user was editing cells
 * through a surface that looked like it was blocking them. And on close, focus dropped to `<body>`,
 * which the app's own shortcuts do not reach, so the next key did nothing at all.
 *
 * The decisions are made here without a DOM (`trapTarget`, `radioStops`, `returnTarget`) and the
 * hook only asks; `modalFocus.test.ts` holds them. ⚠ Portable like the rest of `common/`: React and
 * nothing of the application's.
 */
import { useEffect, useRef, type RefObject } from "react";

/** What can take focus by Tab. Filtered further by `isTabbable` (disabled, hidden, inert, -1). */
export const TABBABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex], [contenteditable="true"]';

/**
 * Where focus is when Tab is pressed, relative to the modal's tab stops:
 * - `on`: ON stop `index`;
 * - `between`: inside the modal but not on a stop (the frame itself, a list row with
 *   `tabindex="-1"`), with `before` stops ahead of it in document order;
 * - `outside`: not in the modal at all.
 */
export type TrapPosition = { kind: "on"; index: number } | { kind: "between"; before: number } | { kind: "outside" };

/**
 * Where Tab (or Shift+Tab) should send focus, or `null` to let the browser move it as usual.
 *
 * - on the LAST stop and Tab → the first; on the FIRST and Shift+Tab → the last; anywhere else on a
 *   stop, the browser's own order (`null`);
 * - inside but between stops → the next stop each way, wrapping — decided here rather than left to
 *   the browser, which would walk out of the modal from after its last stop;
 * - outside → the first, or the last going backwards;
 * - no stops at all → the frame itself, so focus at least stays in the dialog.
 */
export function trapTarget<T>(items: readonly T[], at: TrapPosition, shift: boolean, frame: T): T | null {
  const n = items.length;
  if (n === 0) return frame;
  const first = items[0];
  const last = items[n - 1];
  if (at.kind === "outside") return shift ? last : first;
  if (at.kind === "between") {
    if (shift) return at.before > 0 ? items[at.before - 1] : last;
    return at.before < n ? items[at.before] : first;
  }
  if (shift && at.index === 0) return last;
  if (!shift && at.index === n - 1) return first;
  return null;
}

/**
 * The stops Tab really visits among `els` (document order): one per named radio group — the checked
 * one, else the first — as a browser does. Without this, a group whose checked radio is not its last
 * looks like it has a stop after the real last one, and Tab walks out of the modal from there.
 */
export function radioStops<T>(els: readonly T[], radio: (el: T) => { name: string; checked: boolean } | null): T[] {
  return els.filter((el) => {
    const r = radio(el);
    if (!r || !r.name) return true;
    const group = els.filter((o) => radio(o)?.name === r.name);
    const checked = group.find((o) => radio(o)?.checked);
    return checked ? el === checked : el === group[0];
  });
}

/**
 * Where focus goes when the modal closes, or `null` to leave it.
 *
 * ⚠ Only focus the modal was holding is moved — on `<body>` (the focused control unmounted with the
 * dialog), or still inside it. If something else has taken focus meanwhile (the action the dialog
 * ran opened another dialog, or a panel with a field), that is where the person now is.
 * Back to what had focus before the modal opened if it is still on the page, else `fallback` (the
 * grid, when the app has one on screen).
 */
export interface ReturnScene<T> {
  active: T | null;
  isBody: (el: T) => boolean;
  /** Is this element inside the closing modal, or detached from the page with it? */
  inModal: (el: T) => boolean;
  remembered: T | null;
  isAttached: (el: T) => boolean;
  fallback: T | null;
}

export function returnTarget<T>(s: ReturnScene<T>): T | null {
  const held = s.active === null || s.isBody(s.active) || s.inModal(s.active);
  if (!held) return null;
  return s.remembered && s.isAttached(s.remembered) && !s.isBody(s.remembered) && !s.inModal(s.remembered) ? s.remembered : s.fallback;
}

/** Visible, enabled, not inert, not `tabindex="-1"` — a control Tab would really stop on. */
export function isTabbable(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled || el.tabIndex < 0) return false;
  if (el.closest("[inert]")) return false;
  if (el.getClientRects().length === 0) return false;
  return getComputedStyle(el).visibility !== "hidden";
}

/** The modal's tab stops, in document order. */
export function stopsIn(frame: Element): HTMLElement[] {
  const els = [...frame.querySelectorAll<HTMLElement>(TABBABLE)].filter(isTabbable);
  return radioStops(els, (el) => (el instanceof HTMLInputElement && el.type === "radio" ? { name: el.name, checked: el.checked } : null));
}

/**
 * One modal `useModalFocus` holds open: its frame, and the `aria-modal` elements that were ALREADY on
 * the page when it opened — whatever is there now and was not then opened after it, and is above it.
 */
export interface OpenModal {
  readonly frame: Element;
  readonly before: readonly Element[];
}

/**
 * The modals `useModalFocus` holds open right now, in the order they OPENED — the last is on top.
 * Module state, because two modals in different trees still have to agree on which is above.
 */
const openOrder: OpenModal[] = [];

/**
 * Every MODAL on the page, in document order — `aria-modal="true"` and nothing else.
 *
 * ⚠ Not "whatever was portalled late" and not "whatever has a high z-index": a `Select`'s list is
 * portalled to `<body>` at 10000, above its dialog and rightly so, but it belongs to that dialog and
 * must not take Tab away from it.
 */
export function pageModals(): Element[] {
  return typeof document === "undefined" ? [] : [...document.querySelectorAll('[aria-modal="true"]')];
}

/**
 * Is `frame` the modal on top? A modal under another (Print / plot's preview under the save chooser)
 * must leave Tab to the one above it.
 *
 * ⚠⚠ **By the order they OPENED, not by where they sit in the document** (2026-10-07). This read the
 * LAST `aria-modal` in the document, on the theory that portals append to `<body>` in the order they
 * open. Two do not portal: the file chooser is mounted once near the top of `App`, and Print / plot's
 * preview further down — so a save chooser opened OVER the preview was "under" it by document order,
 * and the preview pulled the first Tab out of the chooser into itself (driven:
 * `tools/probes/a11y-chooser.steps.mjs`).
 *
 * ⚠⚠ **And a modal this file never registered, that APPEARED after this one opened, is above it**
 * (2026-10-07). The open order alone sees only `useModalFocus`'s own modals, so Settings — open, and
 * last in that order — kept Tab when the licensing module's About box (its own trap, never registered
 * here) opened over it from the macOS system bar, and pulled Tab back behind the About box's opaque
 * overlay. The licensing module's copy of these rules (`licensing/ui/focusTrap.ts`) learnt it first.
 *
 * The rule, for a frame `useModalFocus` holds open:
 * - a modal of THIS file opened after it is above it; one that has left the page counts for nothing;
 * - so is any `aria-modal` element on the page now that was not there when it opened;
 * - one that was already there when it opened is under it, wherever it sits in the document.
 *
 * Document order is kept only for a frame that was never registered (the tour: `order` lacks it).
 * ⚠ `order` and `modals` default to the live registry and the page; tests pass their own.
 */
export function isTopModal(frame: Element, order: readonly OpenModal[] = openOrder, modals: readonly Element[] = pageModals()): boolean {
  const live = order.filter((m) => m.frame.isConnected);
  const mine = live.find((m) => m.frame === frame);
  if (!mine) {
    const top = modals[modals.length - 1];
    return !top || top === frame;
  }
  if (live[live.length - 1] !== mine) return false;
  return modals.every((el) => el === frame || mine.before.includes(el));
}

/**
 * Is the modal `frame` the one a key pressed NOW belongs to — on the page, and on top by
 * `isTopModal`'s rule? `false` for a modal that is closed (`null`) or has left the page.
 *
 * ⚠⚠ **Every window-level key listener of a modal asks this before it acts on a key or stops one**
 * (2026-10-07). They listened on `window` and closed their own modal on Escape whatever was above
 * it: with the licensing module's About box opened over Settings from the macOS system bar, Escape
 * closed SETTINGS — whose capture-phase listener also stopped the key — and left the About box up.
 * A modal that is not on top returns WITHOUT `stopPropagation`/`preventDefault`, so the key reaches
 * the one that is. ONE rule, `isTopModal`'s, for Tab and for Escape alike; `modalFocus.test.ts`
 * holds that every such listener asks it.
 */
export function isTopModalNow(frame: Element | null | undefined): boolean {
  return !!frame && frame.isConnected && isTopModal(frame);
}

export interface ModalFocusOptions {
  /** Focus this on open instead of the first control (a default button, a search field). */
  initial?: RefObject<HTMLElement | null>;
  /** Do not move focus on open — the component focuses something itself. */
  noInitialFocus?: boolean;
  /** Where focus goes on close when what had it before has gone. Default: the grid. */
  fallback?: () => HTMLElement | null;
  /**
   * For a component that stays mounted and renders nothing while closed (`if (!open) return null`):
   * the trap starts when this turns true and gives focus back when it turns false. Default `true` —
   * a modal that unmounts to close.
   */
  open?: boolean;
}

/**
 * Keep keyboard focus in the modal `ref` points at while it is mounted, and give it back on close.
 *
 * ⚠ `ref` is the element carrying `role="dialog"` and `aria-modal`; it is given `tabIndex=-1` if it
 * has none, so focus can rest on the frame when the modal holds no control.
 */
export function useModalFocus(ref: RefObject<HTMLElement | null>, opts: ModalFocusOptions = {}): void {
  const { initial, noInitialFocus, fallback, open = true } = opts;
  /**
   * ⚠ What had focus is read at the RENDER that opens the modal, not in the effect: a child's
   * effects run before this one, and a child that focuses its own field would otherwise leave
   * nothing outside the modal to remember.
   */
  const opener = useRef<Element | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current && typeof document !== "undefined") opener.current = document.activeElement;
  wasOpen.current = open;
  useEffect(() => {
    const frame = ref.current;
    if (!open || !frame) return;
    const a = opener.current;
    const remembered = a instanceof HTMLElement && a !== document.body && !frame.contains(a) ? a : null;
    if (!frame.hasAttribute("tabindex")) frame.tabIndex = -1;
    if (!noInitialFocus && !frame.contains(document.activeElement)) {
      (initial?.current ?? stopsIn(frame)[0] ?? frame).focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      if (!frame.isConnected || !isTopModal(frame)) return;
      const items = stopsIn(frame);
      const act = document.activeElement;
      let at: TrapPosition = { kind: "outside" };
      if (act && frame.contains(act)) {
        const index = items.indexOf(act as HTMLElement);
        at =
          index >= 0
            ? { kind: "on", index }
            : { kind: "between", before: items.filter((it) => act.compareDocumentPosition(it) & Node.DOCUMENT_POSITION_PRECEDING).length };
      }
      const go = trapTarget<HTMLElement>(items, at, e.shiftKey, frame);
      if (go) {
        e.preventDefault();
        go.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    const entry: OpenModal = { frame, before: pageModals().filter((el) => el !== frame) };
    openOrder.push(entry);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      const at = openOrder.indexOf(entry);
      if (at >= 0) openOrder.splice(at, 1);
      const target = returnTarget<Element>({
        active: document.activeElement,
        isBody: (el) => el === document.body,
        inModal: (el) => frame.contains(el) || !el.isConnected,
        remembered,
        isAttached: (el) => el.isConnected,
        fallback: fallback ? fallback() : document.querySelector<HTMLElement>(".grid-root"),
      });
      if (target instanceof HTMLElement) target.focus();
    };
    // ⚠ Once per opening: the modal's open lifetime IS the trap's. Other options are read at open.
  }, [open]);
}
