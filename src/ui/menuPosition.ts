export interface ViewportRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface DropdownStyleResult {
  left?: number | "auto";
  right?: number | "auto";
  maxHeight: number;
}

export interface SubmenuStyleResult {
  position: "fixed";
  left: number;
  top: number;
  maxHeight: number;
}

/**
 * Read the CSS `--chrome-zoom` factor from the document root so `position: fixed`
 * coordinates inside `.ui-scaled` match viewport pixels.
 */
export function readChromeZoom(root: HTMLElement | null = typeof document !== "undefined" ? document.documentElement : null): number {
  if (!root || typeof getComputedStyle === "undefined") return 1;
  const raw = parseFloat(getComputedStyle(root).getPropertyValue("--chrome-zoom"));
  return Number.isFinite(raw) && raw > 0 ? raw : 1;
}

/**
 * Clamp a top-level menu dropdown to the available viewport height beneath its trigger
 * and flip alignment to the right edge when opening leftward would clip on narrow screens.
 */
export function computeDropdownStyle({
  triggerRect,
  menuWidth,
  viewport,
  zoom = 1,
  pad = 8,
}: {
  triggerRect: Pick<ViewportRect, "left" | "bottom">;
  menuWidth: number;
  viewport: ViewportSize;
  zoom?: number;
  pad?: number;
}): DropdownStyleResult {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const maxHeight = Math.max(120, Math.floor((viewport.height - triggerRect.bottom - pad) / safeZoom));
  if (triggerRect.left + menuWidth > viewport.width - pad) {
    return { left: "auto", right: 0, maxHeight };
  }
  return { left: 0, maxHeight };
}

/**
 * Compute viewport-clamped fixed coordinates for a nested menu submenu so it escapes
 * a scrollable parent dropdown, flips left when near the right viewport edge, and scrolls
 * within the viewport on short windows.
 */
export function computeSubmenuStyle({
  anchorRect,
  menuSize,
  viewport,
  zoom = 1,
  pad = 8,
}: {
  anchorRect: Pick<ViewportRect, "left" | "right" | "top">;
  menuSize: { width: number; height: number };
  viewport: ViewportSize;
  zoom?: number;
  pad?: number;
}): SubmenuStyleResult {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const maxViewportHeight = Math.max(120, viewport.height - pad * 2);
  let left = anchorRect.right - 2;
  if (left + menuSize.width > viewport.width - pad) {
    left = Math.max(pad, anchorRect.left - menuSize.width + 2);
  }
  const visibleHeight = Math.min(menuSize.height, maxViewportHeight);
  const top = Math.max(pad, Math.min(anchorRect.top - 5, viewport.height - visibleHeight - pad));
  const maxHeight = Math.max(120, viewport.height - top - pad);
  return {
    position: "fixed",
    left: left / safeZoom,
    top: top / safeZoom,
    maxHeight: maxHeight / safeZoom,
  };
}
