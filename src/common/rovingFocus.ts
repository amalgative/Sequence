/**
 * Roving tab index for a `role="toolbar"`: the whole bar is ONE Tab stop, and the arrow keys move
 * along it (WAI-ARIA's toolbar pattern).
 *
 * ⚠⚠ **Found by the accessibility pass, 2026-10-06.** The app toolbar's twenty-odd buttons and the
 * rail's twenty-one icons were each their own Tab stop, so a keyboard user crossed forty-odd stops
 * to get from the menu bar to the grid, and from a rail icon Tab went to the NEXT ICON rather than
 * into the panel it had just opened — the panel was unreachable without twenty more presses.
 *
 * The decision is `rovingTarget` (no DOM; `rovingFocus.test.ts`), the hook only asks. ⚠ Portable
 * like the rest of `common/`: React and nothing of the application's.
 * ⚠ A greyed (`aria-disabled`) item stays focusable — the pattern's own advice, and here it is how
 * a keyboard user reaches the tooltip that says WHY it is greyed.
 */
import { useCallback, useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";

export type Orientation = "horizontal" | "vertical";

/**
 * The index the key moves to among `count` items from `index`, or `null` if the key is not one the
 * bar answers. Next/previous WRAP (a bar is short and the ends are close); Home and End jump.
 * ⚠ Only the arrows along the bar's own axis: ↑/↓ on a horizontal toolbar are left to whatever
 * else wants them (a menu button opens on ↓).
 */
export function rovingTarget(count: number, index: number, key: string, orientation: Orientation): number | null {
  if (count <= 0) return null;
  const next = orientation === "horizontal" ? "ArrowRight" : "ArrowDown";
  const prev = orientation === "horizontal" ? "ArrowLeft" : "ArrowUp";
  const at = index < 0 ? 0 : Math.min(index, count - 1);
  if (key === next) return index < 0 ? 0 : (at + 1) % count;
  if (key === prev) return index < 0 ? count - 1 : (at - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

/** Which item holds the bar's one Tab stop: the last one focused if it is still there, else the first. */
export function stopIndex<T>(items: readonly T[], last: T | null): number {
  if (items.length === 0) return -1;
  const at = last === null ? -1 : items.indexOf(last);
  return at >= 0 ? at : 0;
}

/**
 * Make the bar `ref` points at one Tab stop with arrow-key movement. Returns the `onKeyDown` to put
 * on the bar. `itemSelector` picks the items (default: every `button` in it).
 *
 * ⚠ Tab indices are written to the DOM after every render of the host, because the items come and
 * go with it (the toolbar's overflow, a profile hiding a rail icon); React does not own `tabIndex`
 * on these buttons, so nothing writes it back.
 */
export function useRovingTabIndex(
  ref: RefObject<HTMLElement | null>,
  orientation: Orientation,
  itemSelector = "button",
): (e: ReactKeyboardEvent) => void {
  const last = useRef<HTMLElement | null>(null);
  const items = useCallback(
    () => [...(ref.current?.querySelectorAll<HTMLElement>(itemSelector) ?? [])].filter((el) => el.getClientRects().length > 0 && !(el as HTMLButtonElement).disabled),
    [ref, itemSelector],
  );
  const apply = useCallback(() => {
    const all = items();
    const stop = stopIndex(all, last.current);
    all.forEach((el, i) => (el.tabIndex = i === stop ? 0 : -1));
  }, [items]);

  useEffect(() => {
    apply();
  });

  useEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    const onFocus = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      if (!items().includes(t)) return;
      last.current = t;
      apply();
    };
    bar.addEventListener("focusin", onFocus);
    return () => bar.removeEventListener("focusin", onFocus);
  }, [ref, items, apply]);

  return useCallback(
    (e: ReactKeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const all = items();
      // ⚠ Only a key pressed ON an item. React bubbles a PORTAL's events to its React parent, so a
      // context menu rendered inside the bar would otherwise have its arrows taken by the bar.
      const at = all.indexOf(e.target as HTMLElement);
      if (at < 0) return;
      const to = rovingTarget(all.length, at, e.key, orientation);
      if (to === null) return;
      e.preventDefault();
      all[to].focus();
    },
    [items, orientation],
  );
}
