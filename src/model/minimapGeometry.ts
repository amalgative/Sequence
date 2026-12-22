/**
 * Pure mini-map geometry helpers shared across Design Board and Network views.
 *
 * Keeps SVG viewBox bounds, aspect-ratio letterboxing, click-to-center, and
 * viewport-rect dragging completely deterministic and testable with no DOM.
 */

export interface MinimapRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MinimapBounds {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

export interface MinimapSvgRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Compute the union bounding box across all items AND the current viewport,
 * with padding on all four sides, so neither items (even at negative coords)
 * nor the viewport rectangle are ever clipped inside the mini-map.
 */
export function computeMinimapBounds(
  items: readonly MinimapRect[],
  viewport: MinimapRect | null | undefined,
  padding = 48,
): MinimapBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const include = (r: MinimapRect) => {
    if (!Number.isFinite(r.x) || !Number.isFinite(r.y) || !Number.isFinite(r.w) || !Number.isFinite(r.h)) return;
    const x1 = Math.min(r.x, r.x + r.w);
    const y1 = Math.min(r.y, r.y + r.h);
    const x2 = Math.max(r.x, r.x + r.w);
    const y2 = Math.max(r.y, r.y + r.h);
    if (x1 < minX) minX = x1;
    if (y1 < minY) minY = y1;
    if (x2 > maxX) maxX = x2;
    if (y2 > maxY) maxY = y2;
  };

  for (const item of items) include(item);
  if (viewport) include(viewport);

  if (!Number.isFinite(minX)) {
    return {
      minX: 0,
      minY: 0,
      width: Math.max(200, padding * 2),
      height: Math.max(140, padding * 2),
    };
  }

  const pad = Math.max(0, padding);
  const rawW = maxX - minX + pad * 2;
  const rawH = maxY - minY + pad * 2;
  const width = Math.max(200, rawW);
  const height = Math.max(140, rawH);
  const extraX = (width - rawW) / 2;
  const extraY = (height - rawH) / 2;

  return {
    minX: minX - pad - extraX,
    minY: minY - pad - extraY,
    width,
    height,
  };
}

/**
 * Matches SVG `preserveAspectRatio="xMidYMid meet"` scaling and letterboxing offsets.
 */
export function minimapViewportScale(
  svgWidth: number,
  svgHeight: number,
  bounds: MinimapBounds,
): { scale: number; offsetX: number; offsetY: number } {
  const safeSvgW = Math.max(1, svgWidth);
  const safeSvgH = Math.max(1, svgHeight);
  const safeBoundsW = Math.max(1, bounds.width);
  const safeBoundsH = Math.max(1, bounds.height);
  const scale = Math.min(safeSvgW / safeBoundsW, safeSvgH / safeBoundsH);
  return {
    scale,
    offsetX: (safeSvgW - safeBoundsW * scale) / 2,
    offsetY: (safeSvgH - safeBoundsH * scale) / 2,
  };
}

/**
 * Convert pointer client coordinates inside a rendered mini-map SVG to world coordinates,
 * accurately accounting for `preserveAspectRatio="xMidYMid meet"` letterboxing.
 */
export function minimapClientToWorld(
  clientX: number,
  clientY: number,
  svgRect: MinimapSvgRect,
  bounds: MinimapBounds,
): { x: number; y: number } {
  const { scale, offsetX, offsetY } = minimapViewportScale(svgRect.width, svgRect.height, bounds);
  const localX = clientX - svgRect.left - offsetX;
  const localY = clientY - svgRect.top - offsetY;
  const worldX = bounds.minX + localX / scale;
  const worldY = bounds.minY + localY / scale;
  return {
    x: Math.max(bounds.minX, Math.min(bounds.minX + bounds.width, worldX)),
    y: Math.max(bounds.minY, Math.min(bounds.minY + bounds.height, worldY)),
  };
}

/**
 * Compute clamped scroll offsets that center `(worldX, worldY)` in the viewport.
 */
export function worldCenterToScroll(
  worldX: number,
  worldY: number,
  zoom: number,
  viewportWidth: number,
  viewportHeight: number,
  maxScrollLeft: number,
  maxScrollTop: number,
): { left: number; top: number } {
  const safeZoom = Math.max(0.05, zoom);
  const targetLeft = worldX * safeZoom - viewportWidth / 2;
  const targetTop = worldY * safeZoom - viewportHeight / 2;
  return {
    left: Math.max(0, Math.min(Math.max(0, maxScrollLeft), Math.round(targetLeft))),
    top: Math.max(0, Math.min(Math.max(0, maxScrollTop), Math.round(targetTop))),
  };
}

/**
 * Convert a pointer drag delta on the mini-map viewport rectangle into clamped scroll offsets.
 */
export function minimapDragDeltaToScroll(
  startScrollLeft: number,
  startScrollTop: number,
  deltaClientX: number,
  deltaClientY: number,
  svgRect: Pick<MinimapSvgRect, "width" | "height">,
  bounds: MinimapBounds,
  zoom: number,
  maxScrollLeft: number,
  maxScrollTop: number,
): { left: number; top: number } {
  const { scale } = minimapViewportScale(svgRect.width, svgRect.height, bounds);
  const safeZoom = Math.max(0.05, zoom);
  const worldDx = deltaClientX / scale;
  const worldDy = deltaClientY / scale;
  return {
    left: Math.max(0, Math.min(Math.max(0, maxScrollLeft), Math.round(startScrollLeft + worldDx * safeZoom))),
    top: Math.max(0, Math.min(Math.max(0, maxScrollTop), Math.round(startScrollTop + worldDy * safeZoom))),
  };
}
