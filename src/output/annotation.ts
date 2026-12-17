/**
 * The annotation layer — `spec.md` §12.9, `plan.md` invariant 5.
 *
 * "A template carries a persistent layer of things placed on the page rather
 * than derived from data." §12.9 calls this **the single largest reason people
 * leave a scheduling tool to produce a deliverable** — you can plot a perfect
 * programme and still have to redraw it in a slide deck because there is nowhere
 * to put the callout explaining the two-week slip.
 *
 * Annotations live on the TEMPLATE, not the sheet. That is the whole point of
 * §12.9's last line: they "persist across re-runs, which is what makes next
 * month's report a re-run rather than a rebuild". A note anchored to a milestone
 * is still on the milestone next month, wherever the milestone has moved to.
 *
 * Pure: anchors resolve to page coordinates given a page's geometry, and the
 * result is display-list ops. No DOM, no canvas.
 *
 * ⚠ **This is the annotation MODEL and its rendering, not the designer.**
 * Placing annotations by dragging them around the page is ROADMAP 5.6, and
 * building it one control at a time is the failure mode this file must not
 * start. Annotations are authored as fields.
 */

import { toDayIndex, type DayIndex } from "../model/dates";
import { estimateTextWidth, fitText, type DrawOp, type MeasureText } from "./draw";
import { readImageSrc } from "./image";
import { encodeQr } from "./qrEncode";

/**
 * ⚠ The anchor and annotation SCHEMAS live in `model/annotation.ts` since 2026-09-23 — §6.5's
 * Milestone Map saves annotations on the sheet, and `model` may not import `output`. Re-exported
 * here so every importer of this module reads exactly what it always did.
 */
export {
  AnchorSchema,
  ANNOTATION_KINDS,
  AnnotationSchema,
  createAnnotation,
  type Anchor,
  type Annotation,
} from "../model/annotation";
import type { Anchor, Annotation } from "../model/annotation";

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

export interface AnchorContext {
  /** The drawable content box, in page pixels. */
  contentX: number;
  contentY: number;
  contentWidth: number;
  contentHeight: number;
  /** The plot body — below the header, above the legend. */
  bodyY: number;
  bodyH: number;
  /** Millimetres → page pixels. */
  mmToPx: number;
  /**
   * ⚠ How wide text really is. Optional, and absent means the estimator — an
   * annotation fitted one way and drawn another is a callout that overruns the
   * box it was measured for.
   */
  measure?: MeasureText;
  /** Day → absolute page x. Returns null for a day off this page. */
  xOfDay: (day: DayIndex) => number | null;
  /** Row id → the bar's y centre and x start on THIS page, or null if absent. */
  rowAt: (rowId: string) => { x: number; y: number } | null;
  /**
   * Which page this is, 1-based — what a page anchor's `onPage` is compared
   * against.
   *
   * ⚠ **Required, not optional.** An optional page number would default to
   * something, and whatever it defaulted to would silently include or exclude
   * every scoped annotation in any caller that forgot to pass it. A missing
   * page number is a type error here and a wrong plot everywhere else.
   */
  pageIndex: number;
  /**
   * Where the grid ends and the timeline begins, in page pixels — §12.6's
   * split.
   *
   * ⚠ Read by §12.11's designer and by NOTHING in this module: no anchor is
   * expressed against the split, and one that were would move every time a
   * column was widened. It travels here because this is already the per-page
   * geometry the preview is handed, and a second parallel array indexed the
   * same way is a second thing to keep aligned — the index sheet's `null` is
   * enough of that already.
   */
  splitX: number;
  /**
   * §12.6's two BANDS, in page pixels, and **0 when the band is switched off**.
   *
   * ⚠ The title band sits ABOVE the content box (`contentY` already includes
   * it); the legend band sits at the FOOT of it, immediately below
   * `bodyY + bodyH`. Two different relationships to the same box, which is why
   * these are heights and not rectangles — a rectangle would have to state
   * which, and the two answers are already `contentY` and `bodyY + bodyH`.
   *
   * ⚠ Like `splitX`, read by §12.11's designer and by nothing in this module.
   */
  titleHeightPx: number;
  legendHeightPx: number;
}

/**
 * An anchor's page position, or `null` when its target is not on this page.
 *
 * ⚠ **Returning null is the important half.** A tiled plot has the same
 * annotation list on every sheet; a callout pinned to a milestone on page 3 must
 * not be drawn on page 1 next to whatever happens to be at those coordinates.
 * Silently clamping it onto the nearest edge would put a note about the wrong
 * task beside the wrong bar, which is worse than omitting it.
 */
export function resolveAnchor(anchor: Anchor, ctx: AnchorContext): { x: number; y: number } | null {
  switch (anchor.kind) {
    case "page":
      // §12.11's page scope. ⚠ Returning null is the SAME channel an off-page
      // row or date anchor uses, so `annotationOps` drops it, `annotationLayer`
      // emits no op, and nothing carries a `data-from` — which is exactly what
      // "this annotation is not on this sheet" should mean everywhere, not just
      // in the drawing.
      if (anchor.onPage !== null && anchor.onPage !== ctx.pageIndex) return null;
      return {
        x: ctx.contentX + anchor.x * ctx.contentWidth,
        y: ctx.contentY + anchor.y * ctx.contentHeight,
      };
    case "row": {
      const at = ctx.rowAt(anchor.rowId);
      if (!at) return null;
      return { x: at.x + anchor.dx * ctx.mmToPx, y: at.y + anchor.dy * ctx.mmToPx };
    }
    case "date": {
      let day: DayIndex;
      try {
        day = toDayIndex(anchor.date);
      } catch {
        // A template is data and can carry a half-entered date (see plot.ts's
        // `dayOrNull` for the crash this class of value already caused once).
        return null;
      }
      const x = ctx.xOfDay(day);
      if (x === null) return null;
      return { x: x + anchor.dx * ctx.mmToPx, y: ctx.bodyY + anchor.y * ctx.bodyH };
    }
  }
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

const ARROW_HEAD_SCALE = 5;

/** One annotation as display-list ops, or nothing if its anchor is off-page. */
export function annotationOps(
  ann: Annotation,
  ctx: AnchorContext,
  family: string,
  dpi: number,
): DrawOp[] {
  const at = resolveAnchor(ann.anchor, ctx);
  if (!at) return [];
  const to = ann.to ? resolveAnchor(ann.to, ctx) : null;
  // A leader with only one end is not a shorter leader, it is a wrong one.
  if (ann.to && !to) return [];

  const ops: DrawOp[] = [];
  const w = ann.width * ctx.mmToPx;
  const h = ann.height * ctx.mmToPx;
  const size = (ann.fontSize / 72) * dpi;
  const stroke = ann.stroke ?? ann.color;

  switch (ann.kind) {
    case "line":
    case "arrow": {
      if (!to) return [];
      ops.push({
        op: "polyline",
        points: [
          [at.x, at.y],
          [to.x, to.y],
        ],
        stroke,
        strokeWidth: ann.strokeWidth,
        opacity: ann.opacity,
        arrow: ann.kind === "arrow",
      });
      break;
    }
    case "rect":
      ops.push({
        op: "rect",
        x: at.x,
        y: at.y,
        w: Math.max(1, w),
        h: Math.max(1, h),
        fill: ann.fill ?? undefined,
        stroke: ann.stroke ?? undefined,
        strokeWidth: ann.strokeWidth,
        opacity: ann.opacity,
      });
      break;
    case "ellipse": {
      // The display list has a circle, not an ellipse. An annotation ring around
      // a milestone is the real use, so the smaller half-extent wins rather than
      // the shape quietly becoming something else.
      const r = Math.max(1, Math.min(w, h) / 2);
      ops.push({
        op: "circle",
        cx: at.x + w / 2,
        cy: at.y + h / 2,
        r,
        fill: ann.fill ?? undefined,
        stroke: ann.stroke ?? undefined,
        strokeWidth: ann.strokeWidth,
        opacity: ann.opacity,
      });
      break;
    }
    case "image": {
      const png = readImageSrc(ann.src);
      // ⚠ Nothing drawn when the image will not parse, and the AUTHORING step is
      // what stops that being silent — it refuses an image it cannot embed
      // rather than storing one the page will drop.
      if (!png) return [];
      /**
       * ⚠⚠ **The box keeps the image's own aspect ratio.** `width` is authored
       * and `height` is derived from it unless it too was set, so a logo cannot
       * be squashed by a number nobody meant to type. Both backends are told the
       * final box and neither fits the image again — two things deciding the
       * aspect ratio is how they come to disagree.
       */
      const boxW = w || png.width;
      const boxH = h || (boxW * png.height) / png.width;
      ops.push({
        op: "image",
        x: at.x,
        y: at.y,
        w: boxW,
        h: boxH,
        src: ann.src,
        opacity: ann.opacity,
      });
      break;
    }
    case "northPoint": {
      /**
       * A ring, a tapered needle and an `N` at the tip.
       *
       * ⚠ The needle is a POLYGON rather than an arrow-headed polyline. A
       * polyline's head is sized from its stroke width, so the same north point
       * would change proportion when someone thickened its ring — the glyph has
       * to hold its shape at any weight, and at any size, because it is read at
       * a glance or not at all.
       */
      const r = Math.max(2, (w || size * 2.2) / 2);
      const cx = at.x + r;
      const cy = at.y + r;
      // 0° points UP the sheet, and up the sheet is -y in page coordinates.
      const rad = ((ann.bearingDeg - 90) * Math.PI) / 180;
      const dx = Math.cos(rad);
      const dy = Math.sin(rad);
      // The perpendicular, for the needle's shoulders and its waist.
      const px = -dy;
      const py = dx;
      const P = (along: number, across: number): [number, number] => [
        cx + dx * along + px * across,
        cy + dy * along + py * across,
      ];

      ops.push({
        op: "circle",
        cx,
        cy,
        r,
        fill: ann.fill ?? undefined,
        stroke,
        strokeWidth: ann.strokeWidth,
        opacity: ann.opacity,
      });
      /**
       * ⚠⚠ **TWO LOBES, and only the north one is filled.** The first version
       * drew one symmetric kite, and rendering it at six bearings showed the
       * problem immediately: at 0° and 180° the glyph is very nearly the same
       * picture, so the only thing distinguishing north from south was hunting
       * for the `N`. A compass you have to read twice is worse than none, and
       * this is the standard drawing convention for exactly that reason.
       *
       * Found by looking at the raster, not by any assertion — the bearings were
       * all arithmetically correct.
       */
      const shoulderA = P(0, r * 0.26);
      const shoulderB = P(0, -r * 0.26);
      ops.push({
        op: "polygon",
        points: [P(r * 0.86, 0), shoulderA, shoulderB],
        fill: ann.color,
        opacity: ann.opacity,
      });
      ops.push({
        op: "polygon",
        // Hollow, so the counterweight reads as the tail and never as the point.
        points: [P(-r * 0.68, 0), shoulderA, shoulderB],
        stroke: ann.color,
        strokeWidth: ann.strokeWidth,
        opacity: ann.opacity,
      });

      // ⚠ The `N` rides OUTSIDE the ring on the bearing, so it labels the
      // direction rather than the glyph. Centred on the point, so it stays put
      // when the arrow swings.
      const [lx, ly] = P(r + size * 0.75, 0);
      ops.push({
        op: "text",
        x: lx,
        y: ly,
        text: "N",
        size,
        family,
        fill: ann.color,
        anchor: "middle",
        baseline: "middle",
        opacity: ann.opacity,
      });
      break;
    }
    case "callout": {
      if (to) {
        ops.push({
          op: "polyline",
          points: [
            [at.x, at.y],
            [to.x, to.y],
          ],
          stroke,
          strokeWidth: ann.strokeWidth,
          opacity: ann.opacity,
          arrow: true,
        });
      }
      ops.push(...textBox(ann, at, w, h, size, family, ctx.measure ?? estimateTextWidth));
      break;
    }
    case "qr": {
      const payload = (ann.qrUrl || ann.text || "").trim();
      if (!payload) return [];
      let qr: ReturnType<typeof encodeQr>;
      try {
        qr = encodeQr(payload);
      } catch {
        return [];
      }
      const boxSize = Math.max(24, w > 0 && h > 0 ? Math.min(w, h) : w || h || 56);
      const quiet = 2;
      const mod = boxSize / (qr.size + quiet * 2);
      ops.push({
        op: "rect",
        x: at.x,
        y: at.y,
        w: boxSize,
        h: boxSize,
        fill: ann.fill ?? "#ffffff",
        stroke: ann.stroke ?? undefined,
        strokeWidth: ann.strokeWidth,
        opacity: ann.opacity,
      });
      // Merge horizontal dark runs per row to keep vector output compact and seam-free.
      for (let r = 0; r < qr.size; r++) {
        const row = qr.modules[r]!;
        let c = 0;
        while (c < qr.size) {
          if (!row[c]) {
            c++;
            continue;
          }
          const start = c;
          while (c < qr.size && row[c]) c++;
          ops.push({
            op: "rect",
            x: at.x + (start + quiet) * mod,
            y: at.y + (r + quiet) * mod,
            w: (c - start) * mod,
            h: mod,
            fill: ann.color,
            opacity: ann.opacity,
          });
        }
      }
      const label = (ann.qrLabel ?? "").trim();
      if (label) {
        const labelSize = Math.max(5, size * 0.75);
        ops.push({
          op: "text",
          x: at.x + boxSize / 2,
          y: at.y + boxSize + labelSize * 1.15,
          text: label,
          size: labelSize,
          family,
          fill: ann.color,
          anchor: "middle",
          baseline: "alphabetic",
          opacity: ann.opacity,
        });
      }
      break;
    }
    case "note":
    case "text":
    default:
      ops.push(...textBox(ann, at, w, h, size, family, ctx.measure ?? estimateTextWidth));
      break;
  }
  return ops;
}

/** The box-and-label shared by text, note and callout. */
function textBox(
  ann: Annotation,
  at: { x: number; y: number },
  w: number,
  h: number,
  size: number,
  family: string,
  /** ⚠ Passed in: this helper has no `AnchorContext` to read it from. */
  measure: MeasureText = estimateTextWidth,
): DrawOp[] {
  const ops: DrawOp[] = [];
  const pad = size * 0.4;
  // ⚠ An auto-sized box is derived FROM the measured width, not recomputed
  // alongside it. Sizing the box to `estimate + padding` and then re-deriving
  // `room = box - padding` is the same number in algebra and not in floating
  // point: the round trip lost a fraction of a pixel, `fitText` decided the text
  // did not fit its own box, and "ON TOP" plotted as "ON T…".
  const isBold = Boolean(ann.bold);
  const measured = measure(ann.text, size, isBold);
  const room = w > 0 ? w - pad * 2 : measured;
  const boxW = w > 0 ? w : Math.max(size, measured + pad * 2);
  const boxH = h > 0 ? h : size * 1.8;

  if (ann.fill || ann.stroke) {
    ops.push({
      op: "rect",
      x: at.x,
      y: at.y,
      w: boxW,
      h: boxH,
      fill: ann.fill ?? undefined,
      stroke: ann.stroke ?? undefined,
      strokeWidth: ann.strokeWidth,
      opacity: ann.opacity,
    });
  }
  if (!ann.text) return ops;

  const text = fitText(ann.text, size, room, measure, isBold);
  if (!text) return ops;
  ops.push({
    op: "text",
    x: at.x + pad,
    y: at.y + boxH / 2,
    text,
    size,
    family,
    fill: ann.color,
    ...(isBold ? { weight: 700 } : {}),
    baseline: "middle",
    opacity: ann.opacity,
    maxWidth: room,
  });
  return ops;
}

/**
 * The whole layer for one page.
 *
 * Drawn LAST, over the programme. An annotation exists to be read against the
 * bars, and one hidden behind a bar is a note nobody sees — which is exactly the
 * failure that sends people back to a slide deck.
 */
export function annotationLayer(
  annotations: Annotation[],
  ctx: AnchorContext,
  family: string,
  dpi: number,
): DrawOp[] {
  /**
   * §12.11's designer: every op an annotation produced carries that
   * annotation's id — see `OpSource` in `./draw`.
   *
   * ⚠⚠ **Stamped HERE, over whatever `annotationOps` returned, rather than
   * inside it.** One annotation becomes several ops — a callout is a box, a
   * leader and its text — and setting the id at each construction site is one
   * more place to forget, with the forgetting invisible: the shape still draws,
   * it just cannot be selected. Stamping the whole run is the version that
   * cannot be half-applied.
   *
   * ⚠ It does NOT overwrite an id already set, so a nested producer that knows
   * better than this loop keeps its own answer.
   */
  return annotations.flatMap((a) =>
    annotationOps(a, ctx, family, dpi).map((op) => (op.from ? op : { ...op, from: a.id })),
  );
}

export { ARROW_HEAD_SCALE };

/**
 * Which rows a §12.9 row-anchor picker should offer, and how many it leaves out.
 *
 * ⚠ **The cap is right and the SILENCE was not** (invariant 8: "anywhere a limit
 * is hit, the count that was dropped is surfaced"). A dropdown of a 16,000-row
 * programme is not a control — but offering the first 200 and saying nothing
 * meant that on a 400-row job an annotation could not be anchored past row 200
 * and nothing explained why.
 *
 * ⚠ **Any row already anchored is kept, wherever it sits.** Without that, an
 * annotation anchored beyond the cap — by a file, or by `output.setTemplate` —
 * had no matching option in its own picker, so the control displayed something
 * other than the anchor actually in force. A limit that MISREPORTS existing data
 * is worse than one that merely omits some.
 */
export function anchorRowChoices(
  rowIds: readonly string[],
  annotations: readonly Annotation[],
  limit: number,
): { rowIds: string[]; omitted: number } {
  const anchored = new Set(
    annotations.flatMap((a) => (a.anchor.kind === "row" && a.anchor.rowId ? [a.anchor.rowId] : [])),
  );
  const shown = rowIds.slice(0, limit);
  const kept = rowIds.slice(limit).filter((id) => anchored.has(id));
  const chosen = [...shown, ...kept];
  return { rowIds: chosen, omitted: Math.max(0, rowIds.length - chosen.length) };
}

export type AnnotationAlignOp = "left" | "centerX" | "right" | "top" | "middleY" | "bottom";

/**
 * Align selected page-anchored annotations along their bounding box.
 * Row/date-anchored annotations inside the selection are preserved untouched.
 */
export function alignPageAnnotations(
  annotations: readonly Annotation[],
  selectedIds: readonly string[],
  op: AnnotationAlignOp,
): Annotation[] {
  const idSet = new Set(selectedIds);
  const targets = annotations.filter(
    (a): a is Annotation & { anchor: Extract<Anchor, { kind: "page" }> } =>
      idSet.has(a.id) && a.anchor.kind === "page",
  );
  if (targets.length < 2) return [...annotations];

  const xs = targets.map((a) => a.anchor.x);
  const ys = targets.map((a) => a.anchor.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const clampFrac = (v: number) => Math.max(0.02, Math.min(0.98, +v.toFixed(4)));

  return annotations.map((a) => {
    if (!idSet.has(a.id) || a.anchor.kind !== "page") return a;
    let nextX = a.anchor.x;
    let nextY = a.anchor.y;
    if (op === "left") nextX = minX;
    else if (op === "right") nextX = maxX;
    else if (op === "centerX") nextX = (minX + maxX) / 2;
    else if (op === "top") nextY = minY;
    else if (op === "bottom") nextY = maxY;
    else if (op === "middleY") nextY = (minY + maxY) / 2;
    return {
      ...a,
      anchor: { ...a.anchor, x: clampFrac(nextX), y: clampFrac(nextY) },
    };
  });
}

export interface AnnotationSnapGuide {
  axis: "x" | "y";
  value: number;
}

/**
 * Snap a fractional page coordinate `[0..1]` to page margins, centerlines,
 * and sibling annotation coordinates, returning active alignment guides.
 */
export function snapAnnotationPosition(
  x: number,
  y: number,
  siblings: readonly { x: number; y: number }[],
  threshold = 0.014,
): { x: number; y: number; guides: AnnotationSnapGuide[] } {
  const candX = [0.05, 0.5, 0.95, ...siblings.map((s) => s.x)];
  const candY = [0.05, 0.5, 0.95, ...siblings.map((s) => s.y)];
  let bestX = x;
  let bestDx = threshold + 1e-6;
  let snappedX = false;
  for (const cx of candX) {
    const d = Math.abs(x - cx);
    if (d <= bestDx) {
      bestDx = d;
      bestX = cx;
      snappedX = true;
    }
  }
  let bestY = y;
  let bestDy = threshold + 1e-6;
  let snappedY = false;
  for (const cy of candY) {
    const d = Math.abs(y - cy);
    if (d <= bestDy) {
      bestDy = d;
      bestY = cy;
      snappedY = true;
    }
  }
  const guides: AnnotationSnapGuide[] = [];
  if (snappedX) guides.push({ axis: "x", value: bestX });
  if (snappedY) guides.push({ axis: "y", value: bestY });
  return { x: bestX, y: bestY, guides };
}
