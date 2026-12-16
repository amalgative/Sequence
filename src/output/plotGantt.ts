import { ptToPx, labelText, barFill, type RowBox, type PageContext, dayOrNull, rectOf, type TextExtent } from "./plotTypes";
import { toDayIndex, type DateStr, type DayIndex } from "../model/dates";
import type { TaskResult } from "../engine/schedule/types";
import { placeLineLabel } from "./lineLabel";
import { progressLine } from "../engine/progressLine";
import { barGeometry } from "../model/rowGeometry";
import type { ArrangedRow } from "../model/arrange";
import { contrastBand, flattenFill } from "../model/barFill";
import { contrastColor } from "../theme/themes";
import { bandRect, barPolygon, milestonePoints as milestoneShape, splitBands } from "../model/barShape";
import { linkState, linkStyle } from "../model/linkStyle";
import { applyVariant } from "./template";
import { hasNeck, neckSegments, type NeckSegment } from "../model/necking";
import { descendantsOf } from "../model/row";
import { workingDayReaderFor } from "../engine/allocation";
import { barSpan, type OutputScale } from "./scale";
import { circleFillOps, clipOpsToRect, fillOps, fitText, hatchLines, polygonFillOps, type DrawOp, type Rect, type TextOp } from "./draw";
import { occurrenceMarksOf, RECURRING_LINE } from "../model/recurringMarks";
import { splitGaps, splitJoinY, splitPieces } from "../model/splitPieces";

/**
 * §12.6's necking — the stretches of a COLLAPSED summary where no child runs.
 * `null` when there is nothing to neck, and the caller then draws the plain spine.
 *
 * ⚠⚠ **Only when the children are actually collapsed.** If they are drawn
 * beneath the summary, the bar is not the only evidence and §12.6's clause is
 * about the case where it is. Tested against the rows ON THIS PLOT rather than a
 * flag, because that is the question — what can this reader see?
 *
 * ⚠⚠ **Descendant SUMMARIES are excluded from the spans.** A sub-summary spans
 * its own children *including their gaps*, so counting it would fill in exactly
 * the idle stretches this is drawing. Only leaves carry real occupancy.
 */
export function summaryNeck(ctx: PageContext, row: ArrangedRow, r: TaskResult): NeckSegment[] | null {
  const { template, sheet, result } = ctx.input;
  if (!template.bar.neck || !row.hasChildren) return null;
  const drawn = new Set(ctx.rows.map((a) => String(a.row.id)));
  const kids = descendantsOf(sheet.rows, row.row.id);
  if (kids.length === 0 || kids.some((k) => drawn.has(String(k.id)))) return null;

  const spans = kids
    .map((k) => result.tasks.get(String(k.id)))
    .filter((t): t is TaskResult => t !== undefined && t.role !== "summary")
    .map((t) => ({ from: t.startDay, to: t.finishDay }));
  if (spans.length === 0) return null;

  return neckSegments(
    { from: r.startDay, to: r.finishDay },
    spans,
    workingDayReaderFor(result),
  );
}

export function barOps(
  ctx: PageContext,
  row: ArrangedRow,
  r: TaskResult,
  box: RowBox,
  X: (day: DayIndex) => number,
  scale: OutputScale,
  boxes: Map<string, { x: number; w: number; y: number; h: number }>,
  clip: Rect,
): DrawOp[] {
  const { input, palette, m } = ctx;
  const { template, sheet } = input;
  const family = template.type.family;
  const style = template.bar;
  const ops: DrawOp[] = [];

  // ⚠ The engine's own indices and moments — see `TaskResult.startDay`.
  const span = barSpan(scale, r.startDay, r.finishDay, r.startAt, r.finishAt);
  /**
   * ⚠ `X` carries the timeline's left margin and `barSpan.x` does not, so the
   * origin is recovered from `X` itself: `X(scale.from)` IS that margin. Adding
   * the span's own x is what lets a sub-day bar start part-way into a day —
   * `X(r.startDay)` could only ever land on a day boundary.
   */
  const x = X(scale.from) + span.x;
  const w = span.width;
  // §12.7's inherit / override / layer is applied by the resolver — `override`
  // drops the sheet's formatting before it can reach the page at all.
  const ruleFormat = ctx.rules.bar(row.row.id);
  const y = box.y;
  /**
   * §3.5's bar height, which had never reached the page.
   *
   * ⚠ It goes straight through because it is a FRACTION and always was one —
   * that is what the screen's `barHeight` was changed to, and the reason a page
   * row and a screen row being different scales no longer matters. The ROW has
   * already been grown to fit it (`plot()`), so `barGeometry` centring the bar
   * in its own row is all that is left.
   *
   * ⚠ The fallback is the template's `bar.height`, not the screen's default —
   * an unruled row on this page keeps looking exactly as this template says.
   */
  const rowH = box.h;
  const geom = barGeometry(y, rowH, ctx.barFractionOf(row.row.id), style.height);
  const h = geom.height;
  const top = geom.top;
  const fill = barFill(
    template,
    palette,
    sheet,
    row,
    r,
    // ⚠ `layer` withholds only the sheet's FILL, so the template's palette
    // mapping wins the colour while the sheet's dash, height, shape and labels
    // still come through. Withholding everything would just be `override`.
    template.bar.sheetFormatting === "layer" ? undefined : ruleFormat.barFill,
  );
  /**
   * The one colour that stands in for the fill, for the things that are NOT the
   * bar: a label's contrast reference, a split bar's reduced-emphasis lower
   * band, `banded`'s contrasting band and the progress overlay.
   *
   * ⚠⚠ **It is no longer the shape's fallback.** Every §12.7 shape now carries
   * the real fill — a chevron, a hairline, a split bar's upper band and all five
   * milestone shapes — clipped to its own outline by `draw.ts`, which is what
   * the canvas has always done with `ctx.clip()`. A rule saying "phase rows →
   * chevron" plus "phase rows → gradient" used to silently drop the second, on
   * the page only, and the screen drew it correctly the whole time.
   *
   * ⚠ The four uses left are deliberate and stay flattened: none of them is the
   * bar. A band drawn ON a ramped bar has to be one colour to read as a band,
   * and a progress overlay that ramped would compete with the fill underneath it.
   */
  const solidFill = flattenFill(fill);
  /**
   * §12.7's shape, with a RULE beating the template.
   *
   * ⚠ Same precedence as the fill above — "a rule beats criticality, which beats
   * the palette default" — because a person who writes "phase rows → chevron"
   * means it for those rows regardless of which template is applied.
   */
  const shape = ruleFormat.barShape ?? style.shape;
  const endpoint = ruleFormat.barMilestoneShape ?? style.milestoneShape;
  const opacity = (row.contextOnly ? 0.45 : 1) * style.opacity * (ruleFormat.barOpacity ?? 1);
  /**
   * §3.5's stroke and dash — "`Status = Delayed` → bar stroke 2px, dashed, red"
   * is the spec's own first worked example, and until now it plotted as a plain
   * bar.
   *
   * ⚠ Same precedence as fill and shape: a rule beats the template's own
   * `bar.stroke` / `bar.dash`, and where the rule is silent the template's value
   * stands. ⚠ An EMPTY dash array from a rule is "solid", not "unset" — that is
   * how a rule turns a dashed template style back off for its own rows.
   */
  const stroke =
    ruleFormat.barStroke !== undefined
      ? // The print-safe / mono variant applies here for the same reason it
        // applies to a solid rule fill: it is a colour off the sheet landing on
        // a page that may be photocopied.
        applyVariant(ruleFormat.barStroke, palette.variant)
      : (style.stroke ?? undefined);
  const strokeWidth = ruleFormat.barStrokeWidth ?? style.strokeWidth;
  // §12.7's cap belongs to the TEMPLATE — §3.5's rule list does not name it.
  const cap = style.cap;
  const dashArray = ruleFormat.barDash ?? style.dash;
  const dash = dashArray.length ? dashArray : undefined;
  boxes.set(row.row.id, { x, w, y: top, h });

  // ---- baseline, under the live bar (§12.7) ----
  const bl = template.showBaseline && style.baseline !== "none" ? input.baseline?.rows[row.row.id] : undefined;
  if (bl && r.role !== "summary") {
    const b = barSpan(scale, toDayIndex(bl.start), toDayIndex(bl.finish));
    const bx = X(toDayIndex(bl.start));
    if (style.baseline === "behind") {
      ops.push({ op: "rect", x: bx, y: top, w: b.width, h, fill: palette.baseline, opacity: 0.35 });
    } else if (style.baseline === "ghost") {
      ops.push({
        op: "rect",
        x: bx,
        y: top,
        w: b.width,
        h,
        stroke: palette.baseline,
        strokeWidth: style.strokeWidth,
        dash: [m.rowHeight * 0.15, m.rowHeight * 0.15],
      });
    } else {
      // "beneath" — a thin bar under the live one, so slippage reads as the live
      // bar having moved off it rather than as two bars of equal weight.
      ops.push({
        op: "rect",
        x: bx,
        y: y + m.rowHeight - Math.max(1, m.rowHeight * 0.12),
        w: b.width,
        h: Math.max(1, m.rowHeight * 0.09),
        fill: palette.baseline,
        opacity: 0.8,
      });
    }
  }

  const bodyStart = ops.length;
  if (r.role === "milestone") {
    const cx = x + scale.pxPerDay / 2;
    const cy = y + m.rowHeight / 2;
    const s = m.rowHeight * 0.3;
    // ⚠ `glyph`, not `shape` — the outer `shape` is the BAR shape now.
    const glyph = milestoneShape(endpoint, cx, cy, s);
    // §12.7's fills reach a milestone too. ⚠ A circle needs its own clip: it is
    // the one shape `milestonePoints` reports rather than approximating, because
    // a many-sided stand-in prints visibly faceted at plot scale.
    if (glyph.circle) {
      ops.push(...circleFillOps(cx, cy, s, fill, { opacity }));
    } else {
      ops.push(...polygonFillOps(glyph.points!, fill, { opacity }));
    }
    // §3.5's `barLabel` replaces the RIGHT caption here too — a milestone's one
    // label IS the right slot, so a rule saying "⚠ LONG LEAD" would otherwise be
    // the one place on the page it did not appear.
    const label =
      ruleFormat.barLabel ??
      labelText(style.labels.right.columnId, sheet, row, r, input.baseline, input.costOf, input.numberedRows);
    if (label) {
      const room = clip.x + clip.w - (cx + s + m.milestoneLabel * 0.5);
      const text = fitText(label, m.milestoneLabel, room, ctx.measure);
      if (text) {
        ops.push({
          op: "text",
          x: cx + s + m.milestoneLabel * 0.5,
          y: cy,
          text,
          size: m.milestoneLabel,
          family,
          fill: palette.text,
          baseline: "middle",
          opacity,
          maxWidth: room,
        });
      }
    }
    return ops;
  }

  if (r.role === "summary") {
    const marks = (sheet.recurrences ?? {})[row.row.id]
      ? occurrenceMarksOf(sheet, row.row.id, input.result.tasks, (t) => {
          const ms = barSpan(scale, t.startDay, t.finishDay, t.startAt, t.finishAt);
          return { x: X(scale.from) + ms.x, width: ms.width };
        })
      : [];
    if (marks.length > 0) {
      const spineH = Math.max(1, h * 0.35);
      const mid = top + h / 2;
      const hairline = Math.max(0.5, spineH * RECURRING_LINE.hairline);
      ops.push({ op: "rect", x, y: mid - hairline / 2, w, h: hairline, fill: palette.summary, opacity });
      const markH = spineH * RECURRING_LINE.mark;
      const s = spineH * RECURRING_LINE.diamond;
      for (const mk of marks) {
        if (mk.milestone) {
          const cx = mk.x + scale.pxPerDay / 2;
          ops.push({
            op: "polygon",
            points: [
              [cx, mid - s],
              [cx + s, mid],
              [cx, mid + s],
              [cx - s, mid],
            ],
            fill: palette.summary,
            opacity,
          });
        } else {
          ops.push({
            op: "rect",
            x: mk.x,
            y: mid - markH / 2,
            w: Math.max(spineH * RECURRING_LINE.minMark, mk.width),
            h: markH,
            fill: palette.summary,
            opacity,
          });
        }
      }
      ops.push(...barLabels(ctx, row, r, { x, y: top, w, h }, clip, ruleFormat.barLabel, solidFill));
      return ops;
    }
    // A spine with end caps — a phase must never read as a very long activity.
    const spineH = Math.max(1, h * 0.35);
    const sy = y + (m.rowHeight - spineH) / 2 - spineH * 0.5;
    const neck = summaryNeck(ctx, row, r);
    if (neck && hasNeck(neck)) {
      // ⚠ Segment geometry goes through `barSpan`, the same function the bar
      // itself used, so a necked summary cannot land a pixel off the plain one.
      for (const seg of neck) {
        /**
         * ⚠⚠ `X()` for the position and `barSpan` for the WIDTH ONLY — exactly
         * as the bar above does it. `barSpan.x` comes from `xOfDay`, which does
         * NOT carry the timeline's left offset, so using it drew every segment
         * shifted left under the grid strip. The bar looked truncated and the
         * suite stayed green; the control render with necking off is what showed it.
         */
        const segH = seg.active ? spineH : Math.max(1, spineH * 0.34);
        ops.push({
          op: "rect",
          x: X(seg.from),
          y: sy + (spineH - segH) / 2,
          w: barSpan(scale, seg.from, seg.to).width,
          h: segH,
          fill: palette.summary,
          opacity,
        });
      }
    } else {
      ops.push({ op: "rect", x, y: sy, w, h: spineH, fill: palette.summary, opacity });
    }
    const cap = Math.min(h * 0.5, w / 2);
    ops.push({
      op: "polygon",
      points: [
        [x, sy],
        [x + cap, sy],
        [x, sy + spineH + cap],
      ],
      fill: palette.summary,
      opacity,
    });
    ops.push({
      op: "polygon",
      points: [
        [x + w, sy],
        [x + w - cap, sy],
        [x + w, sy + spineH + cap],
      ],
      fill: palette.summary,
      opacity,
    });
  } else if (r.role === "hammock") {
    // §4.11: a slender horizontal bar with diamond end-caps anchoring to both endpoints.
    // Broken hammocks stroke solidly in the critical/danger colour (never dashed — dash is hidden logic).
    const broken = Boolean(r.explanation.hammock?.broken);
    const bodyH = Math.max(2, h * 0.45);
    const by = y + (m.rowHeight - bodyH) / 2;
    const lineColor = broken ? palette.critical : (stroke ?? solidFill);
    ops.push({ op: "rect", x, y: by, w, h: bodyH, fill: solidFill, opacity: 0.25 * opacity });
    const pct = Math.max(0, Math.min(100, r.percentCompleteDuration)) / 100;
    if (pct > 0) {
      ops.push({ op: "rect", x, y: by, w: w * pct, h: bodyH, fill: solidFill, opacity: 0.55 * opacity });
    }
    ops.push({
      op: "rect",
      x,
      y: by,
      w,
      h: bodyH,
      stroke: lineColor,
      strokeWidth: broken ? Math.max(1.5, strokeWidth * 1.5) : Math.max(0.8, strokeWidth),
      opacity,
    });
    const d = Math.max(2, bodyH * 0.55);
    const cy = y + m.rowHeight / 2;
    for (const cx of [x, x + w]) {
      ops.push({
        op: "polygon",
        points: [
          [cx, cy - d],
          [cx + d, cy],
          [cx, cy + d],
          [cx - d, cy],
        ],
        fill: lineColor,
        opacity,
      });
    }
  } else if (shape === "hairline") {
    // ⚠ Through the ordinary fill path, exactly as the Gantt does it — a
    // hairline is a thin RECT, not a special case. A gradient ramps along its
    // length and a hatch gives it a few strokes; that is what the author asked
    // for, and "too thin to bother" was the plotter deciding for them while the
    // screen honoured it.
    ops.push(
      ...fillOps(
        { x, y: y + m.rowHeight / 2 - Math.max(0.5, h * 0.08), w, h: Math.max(1, h * 0.16) },
        fill,
        { opacity },
      ),
    );
  } else if (shape === "split") {
    // §12.7 — two stacked half-height bands sharing the span. Geometry from
    // `model/barShape.ts` so the Gantt and the page cannot disagree about where
    // the seam sits.
    const { upper, lower } = splitBands(x, top, w, h);
    const alt = template.bar.fillAlt;
    // ⚠ The UPPER band carries the real fill and the lower one does not — the
    // same division the Gantt makes, where `barRect` becomes the upper half and
    // the lower is painted from `flattenFill`. Ramping both would read as one
    // tall bar with a seam through it rather than as two bands.
    ops.push(...fillOps({ x: upper.x, y: upper.y, w: upper.w, h: upper.h }, fill, { opacity }));
    // ⚠ No second binding → the SAME fill at reduced emphasis, never empty. A
    // half-height bar with page showing under it reads as a rendering fault.
    ops.push({ op: "rect", ...lower, fill: alt ?? solidFill, opacity: alt ? opacity : opacity * 0.55 });
    // The stroke goes round the PAIR, once. Stroking each band would draw a line
    // through the middle of the bar and make a split read as two activities.
    ops.push({ op: "rect", x, y: top, w, h, stroke, strokeWidth, dash, cap, opacity });
  } else if (shape === "banded") {
    // §12.7 — a full-height bar with a contrasting band through its middle third.
    // The bar is drawn whole first: the band is an annotation ON it, so span,
    // progress and endpoints all still read normally.
    ops.push(...fillOps({ x, y: top, w, h }, fill, { opacity }));
    const band = bandRect(x, top, w, h);
    ops.push({
      op: "rect",
      ...band,
      // No second colour → a contrasting tint of the bar's own, so the shape is
      // never invisible. `contrastBand` decides light-or-dark from the fill's
      // luma rather than always darkening, which vanishes on an already-dark bar.
      fill: template.bar.fillAlt ?? contrastBand(solidFill),
      opacity,
    });
    ops.push({ op: "rect", x, y: top, w, h, stroke, strokeWidth, dash, cap, opacity });
  } else {
    const poly = barPolygon(shape, x, top, w, h);
    if (poly) {
      // §12.7's fills on a chevron. ⚠ `polygonFillOps` generates the fill over
      // the shape's bounding box and clips it to the OUTLINE — a chevron is
      // concave, so the rect clip the hatch machinery uses would leave lines
      // crossing the notch.
      ops.push(...polygonFillOps(poly, fill, { stroke, strokeWidth, dash, cap, opacity }));
    } else {
      // §12.7's fills. `fillOps` is the one place a fill becomes geometry, so
      // the bar hatches and ramps identically here, on the canvas and in the PDF.
      // ⚠ Fill only — the rect below draws the stroke and dash. Passing the
      // stroke to both would double it, which reads as a heavier bar rather
      // than as a bug.
      const radius = ruleFormat.barCornerRadius ?? (shape === "rounded" ? h * 0.3 : undefined);
      ops.push(
        ...fillOps({ x, y: top, w, h }, fill, {
          radius,
          opacity,
        }),
      );
      if (strokeWidth > 0) {
        ops.push({
          op: "rect",
          x,
          y: top,
          w,
          h,
          stroke,
          strokeWidth,
          radius,
          dash,
          cap,
          opacity,
        });
      }
    }

    // ---- progress (§12.7) ----
    const pct = Math.max(0, Math.min(100, r.percentCompleteDuration)) / 100;
    const progressFill = ruleFormat.barProgressColor ?? solidFill;
    if (pct > 0 && style.progress !== "none") {
      const done: Rect = { x, y: top, w: w * pct, h };
      if (style.progress === "hatch") {
        ops.push(
          ...hatchLines(done, {
            spacing: Math.max(2, m.rowHeight * 0.22),
            stroke: ruleFormat.barProgressColor ?? palette.background,
            strokeWidth: Math.max(0.5, m.rowHeight * 0.05),
            opacity: 0.9,
          }),
        );
      } else if (style.progress === "darken") {
        ops.push({ op: "rect", ...rectOf(done), fill: ruleFormat.barProgressColor ?? "#000000", opacity: 0.28 });
      } else {
        // overlay — a thinner solid bar inside the outline
        ops.push({
          op: "rect",
          x: done.x,
          y: done.y + h * 0.25,
          w: done.w,
          h: h * 0.5,
          fill: progressFill,
          opacity: Math.min(1, opacity + 0.2),
        });
      }
    }
    const capSize = Math.max(2, h * 0.38);
    const capFill = stroke ?? solidFill;
    if (ruleFormat.barStartCap) {
      const g = milestoneShape(ruleFormat.barStartCap, x, top + h / 2, capSize);
      if (g.circle) ops.push(...circleFillOps(x, top + h / 2, capSize, capFill, { opacity }));
      else ops.push(...polygonFillOps(g.points!, capFill, { opacity }));
    }
    if (ruleFormat.barEndCap) {
      const g = milestoneShape(ruleFormat.barEndCap, x + w, top + h / 2, capSize);
      if (g.circle) ops.push(...circleFillOps(x + w, top + h / 2, capSize, capFill, { opacity }));
      else ops.push(...polygonFillOps(g.points!, capFill, { opacity }));
    }
  }

  const pieces =
    r.role === "task"
      ? splitPieces(r.segments, (s) => {
          const ps = barSpan(scale, s.startDay, s.finishDay, s.startAt, s.finishAt);
          return { x: X(scale.from) + ps.x, width: ps.width };
        })
      : null;
  if (pieces) {
    const body = ops.splice(bodyStart);
    for (const pc of pieces) ops.push(...clipOpsToRect(body, { x: pc.x, y: box.y, w: pc.width, h: box.h }));
    const mid = splitJoinY(top, h);
    for (const g of splitGaps(pieces)) {
      if (g.width <= 0) continue;
      ops.push({
        op: "line",
        x1: g.x,
        y1: mid,
        x2: g.x + g.width,
        y2: mid,
        stroke: stroke ?? solidFill,
        strokeWidth: Math.max(1, h * 0.1),
        opacity,
      });
    }
  }

  // ---- label slots (§12.7) ----
  ops.push(...barLabels(ctx, row, r, { x, y: top, w, h }, clip, ruleFormat.barLabel, solidFill, ruleFormat.barLabelColor));
  return ops;
}

export function barLabels(
  ctx: PageContext,
  row: ArrangedRow,
  r: TaskResult,
  box: Rect,
  clip: Rect,
  /**
   * §3.5's `barLabel`, when a rule set one.
   *
   * ⚠ It is LITERAL TEXT, not a column id — a rule says "⚠ LONG LEAD", it does
   * not bind a slot. And it replaces the RIGHT slot specifically, exactly as it
   * does on the Gantt (`render/gantt/barLabels.ts` carries the reasoning):
   * right is the primary caption, and stamping the same words in all four slots
   * would ring the bar with them.
   *
   * ⚠ The template's own slot MODEL stays forked from the screen's (§12.5) —
   * this is the rule's text landing in whichever slot each surface calls
   * primary, not the two slot lists converging.
   */
  ruleLabel?: string,
  /**
   * The bar's own flattened fill, for the `inside` slot only — see `emit`.
   *
   * Optional so the parameter cannot silently change what the other three slots
   * draw: absent, `inside` falls back to `palette.text` exactly as before.
   */
  barColor?: string,
  labelColorOverride?: string,
): DrawOp[] {
  const { input, palette, m } = ctx;
  const { template, sheet } = input;
  const family = template.type.family;
  const slots = template.bar.labels;
  const ops: DrawOp[] = [];
  const cy = box.y + box.h / 2;

  const emit = (
    slot: { columnId: string | null; size: number | null; color: string | null },
    x: number,
    y: number,
    anchor: TextOp["anchor"],
    room: number,
    override?: string,
    /**
     * The colour to use when the slot does not name one. Only the `inside` slot
     * passes anything: it is the one drawn ON the bar, so `palette.text` is a
     * colour chosen against PAPER being used against a bar fill.
     *
     * ⚠⚠ Measured on the shipped palette: `palette.text` reads **3.29:1** on
     * the default bar, **3.14** on critical and **2.26** on summary — all under
     * AA. Derived, the same three are 4.83 / 5.07 / 7.04. This is the twin of
     * the Gantt's `inside` defect (`render/gantt/Gantt.tsx`), and it is milder
     * there only because `palette.text` is dark on a mid-dark bar rather than
     * dim on a saturated one.
     *
     * ⚠ **`slot.color` still wins, and that is what makes this migration-safe.**
     * `LabelSlotSchema.color` defaults to `null` — genuinely "unset", never a
     * value the schema supplied — so deriving on `null` cannot overwrite an
     * author's choice. It fills a gap rather than overriding a decision, which
     * is the distinction `LEGACY_UNUSED_BAR_FILL` in `template.ts` exists to
     * protect. No shipped template enables this slot, so the only outputs that
     * change are the ones that were unreadable.
     */
    unsetColor?: string,
  ) => {
    const raw = override ?? labelText(slot.columnId, sheet, row, r, input.baseline, input.costOf, input.numberedRows);
    if (!raw) return;
    const size = slot.size ? ptToPx(slot.size, m.dpi) : m.barLabel;
    const text = fitText(raw, size, room, ctx.measure);
    if (!text) return;
    ops.push({
      op: "text",
      x,
      y,
      text,
      size,
      family,
      fill: labelColorOverride ?? slot.color ?? unsetColor ?? palette.text,
      anchor,
      baseline: "middle",
      opacity: row.contextOnly ? 0.45 : 1,
      maxWidth: room,
    });
  };

  const gap = m.barLabel * 0.5;
  emit(slots.left, box.x - gap, cy, "end", Math.max(0, box.x - gap - clip.x));
  emit(
    slots.right,
    box.x + box.w + gap,
    cy,
    "start",
    Math.max(0, clip.x + clip.w - (box.x + box.w + gap)),
    ruleLabel,
  );
  emit(
    slots.inside,
    box.x + box.w / 2,
    cy,
    "middle",
    Math.max(0, box.w - gap * 2),
    undefined,
    barColor === undefined ? undefined : contrastColor(barColor),
  );
  emit(slots.above, box.x, box.y - gap, "start", Math.max(0, clip.x + clip.w - box.x));
  return ops;
}

export function linkOps(
  ctx: PageContext,
  pageRows: ArrangedRow[],
  boxes: Map<string, { x: number; w: number; y: number; h: number }>,
): DrawOp[] {
  const { input, palette, m } = ctx;
  const ops: DrawOp[] = [];
  const arrow = Math.max(1, m.rowHeight * 0.18);

  for (const row of pageRows) {
    const to = boxes.get(row.row.id);
    const exp = input.result.tasks.get(row.row.id)?.explanation;
    if (!to || !exp) continue;
    const preds = [
      ...(exp.drivingPredecessor ? [{ id: exp.drivingPredecessor.id, driving: true }] : []),
      ...exp.otherPredecessors.map((p) => ({ id: p.id, driving: false })),
    ];
    const succCritical = input.result.tasks.get(row.row.id)?.critical ?? false;
    for (const { id, driving } of preds) {
      const from = boxes.get(id);
      // A predecessor on another page draws nothing rather than a line to
      // nowhere — the match line is what carries the reader across (§12.6).
      //
      // ⚠ This is NOT §6.2's dashed hidden-end case, and the distinction matters:
      // on screen a hidden end means "filtered out, you cannot see this row at
      // all", which invariant 8 requires the product to admit. Across a page
      // break the row IS in the deliverable, on another sheet, and §12.6's match
      // line is how the reader follows it. Dashing it here would claim a
      // dependency had been hidden when nothing was.
      if (!from) continue;
      const x1 = from.x + from.w;
      const y1 = from.y + from.h / 2;
      const x2 = to.x;
      const y2 = to.y + to.h / 2;
      const mid = x2 > x1 + arrow * 2 ? (x1 + x2) / 2 : x1 + arrow * 2;
      // §6.2's state, from the SHARED module — so the page and the screen cannot
      // disagree about which dependency drives the programme. Only the ink and the
      // base weight are the page's own (a page's weight is a fraction of a row, not
      // a pixel count — `PageSetup.mmPerDay`'s reasoning).
      const st = linkStyle(
        linkState({
          driving,
          predecessorCritical: input.result.tasks.get(id)?.critical ?? false,
          successorCritical: succCritical,
        }),
      );
      ops.push({
        op: "polyline",
        points: [
          [x1, y1],
          [mid, y1],
          [mid, y2],
          [x2, y2],
        ],
        stroke: st.role === "critical" ? palette.critical : palette.dim,
        strokeWidth: Math.max(0.5, m.rowHeight * 0.04 * st.weight),
        opacity: st.opacity,
        arrow: true,
      });
    }
  }
  return ops;
}

/**
 * §12.8's emphasis. A **curtain** greys everything outside the window; a
 * **highlight** greys everything inside it. Both are drawn as a wash over the
 * finished plot rather than by re-styling bars, so the programme underneath is
 * unchanged and the two can never disagree about what it says.
 */
export function emphasis(
  ctx: PageContext,
  scale: OutputScale,
  X: (day: DayIndex) => number,
  bodyY: number,
  bodyH: number,
  timelineX: number,
  timelineW: number,
): DrawOp[] {
  const { input, palette } = ctx;
  const c = input.template.curtain!;
  const from = dayOrNull(c.from);
  const to = dayOrNull(c.to);
  // A window with no dates yet is not an error — it is a window nobody has
  // finished setting. Draw the programme, skip the emphasis.
  if (from === null || to === null) return [];
  const wash = palette.background;
  const ops: DrawOp[] = [];
  const x1 = Math.max(timelineX, X(Math.max(from, scale.from)));
  const x2 = Math.min(timelineX + timelineW, X(Math.min(to, scale.to) + 1));

  if (c.mode === "highlight") {
    if (x2 > x1) ops.push({ op: "rect", x: x1, y: bodyY, w: x2 - x1, h: bodyH, fill: wash, opacity: 0.68 });
    return ops;
  }
  // curtain — everything OUTSIDE the window
  if (x1 > timelineX) {
    ops.push({ op: "rect", x: timelineX, y: bodyY, w: x1 - timelineX, h: bodyH, fill: wash, opacity: 0.68 });
  }
  if (x2 < timelineX + timelineW) {
    ops.push({
      op: "rect",
      x: x2,
      y: bodyY,
      w: timelineX + timelineW - x2,
      h: bodyH,
      fill: wash,
      opacity: 0.68,
    });
  }
  return ops;
}

/**
 * §12.8's progress line on the PAGE — the fifth §6.2 overlay, which drew on the
 * Gantt and nowhere else until 2026-08-11.
 *
 * ⚠⚠ **Reuses `render/gantt/progressLine.ts` rather than deriving the points
 * again.** That module's whole content is a DECISION — a row's point means its
 * *outstanding work*, not the literal progress front, because the literal
 * reading makes the line wander the full chart on an on-plan programme. Two
 * implementations would eventually disagree about who is late, on the screen and
 * on the page, which is §12.5's "a page may look different, not DISAGREE" — the
 * rule `model/linkStyle.ts` was extracted to satisfy.
 *
 * ⚠ **A subset of the rows, and not contiguous.** `progressLine` skips summaries,
 * so a point's y comes from a rowId → index map, exactly as the Gantt does it.
 *
 * ⚠ The line starts and ends AT THE DATA DATE on the page's own body edges, so a
 * paginated plot draws its own share and the segments meet across a tile — the
 * same reasoning §12.6's match lines already rest on.
 */
export function progressLineOps(
  ctx: PageContext,
  pageRows: ArrangedRow[],
  X: (day: DayIndex) => number,
  scale: OutputScale,
  bodyY: number,
  bodyH: number,
  boxOf: (i: number) => RowBox,
): DrawOp[] {
  const { input, palette, m } = ctx;
  if (!input.dataDate) return [];
  const dataDay = dayOrNull(input.dataDate);
  // ⚠ Outside this page's window the line is omitted, never pinned to an edge —
  // `dateLine`'s rule, and for its reason.
  if (dataDay === null || dataDay < scale.from || dataDay > scale.to) return [];

  const points = progressLine({
    rows: pageRows.map((r) => ({ id: String(r.row.id), result: input.result.tasks.get(r.row.id) })),
    dataDate: input.dataDate,
    calendarFor: input.calendarFor ?? (() => input.calendar ?? undefined),
  });
  if (points.length === 0) return [];

  const indexOf = new Map<string, number>(pageRows.map((r, i) => [String(r.row.id), i]));
  const dataX = X(dataDay);
  const xy: [number, number][] = [[dataX, bodyY]];
  for (const pt of points) {
    const i = indexOf.get(pt.rowId);
    if (i === undefined) continue;
    const box = boxOf(i);
    if (box.y + box.h > bodyY + bodyH) continue;
    // ⚠ Clamped to the drawn window rather than dropped: a row whose point lies
    // off this tile still belongs to the line, and dropping it would join its
    // neighbours through a segment that crosses rows it never touched.
    const day = Math.min(Math.max(pt.day, scale.from), scale.to);
    xy.push([X(day), box.y + box.h / 2]);
  }
  xy.push([dataX, bodyY + bodyH]);

  return [
    {
      op: "polyline",
      points: xy,
      // ⚠ `text`, not `critical`: the DATA-DATE line is already critical, and two
      // overlays read against each other must not share a colour. `text` is also
      // the one §12.7's print-safe and mono variants are built to keep legible —
      // the fallback a §3.5 rule's own text colour is given on those variants.
      stroke: palette.text,
      strokeWidth: Math.max(1, m.rowHeight * 0.05),
    },
  ];
}


export function dateLine(
  ctx: PageContext,
  date: DateStr,
  X: (day: DayIndex) => number,
  scale: OutputScale,
  bodyY: number,
  bodyH: number,
  color: string,
  label: string,
  band: { minX: number; maxX: number; taken: TextExtent[] },
): DrawOp[] {
  const day = dayOrNull(date);
  if (day === null || day < scale.from || day > scale.to) return [];
  const { m, input, palette } = ctx;
  const x = X(day);
  const text = `${label} ${date}`;
  const y = bodyY - m.headerHeight + m.tierHeight * 0.5;
  const width = ctx.measure(text, m.footnote);
  // Only what shares the label's height can collide with it.
  const obstacles = band.taken.filter((t) => t.y1 < y + m.footnote / 2 && t.y2 > y - m.footnote / 2);
  const labelX = placeLineLabel({ lineX: x, width, gap: m.footnote * 0.4, obstacles, minX: band.minX, maxX: band.maxX });
  if (labelX !== null) band.taken.push({ x1: labelX, x2: labelX + width, y1: y - m.footnote / 2, y2: y + m.footnote / 2 });
  const line: DrawOp = {
    op: "line",
    x1: x,
    y1: bodyY,
    x2: x,
    y2: bodyY + bodyH,
    stroke: color,
    strokeWidth: Math.max(1, m.rowHeight * 0.06),
    dash: [m.rowHeight * 0.3, m.rowHeight * 0.2],
  };
  // ⚠ Nowhere clear: the line without its label, never the label over another (`lineLabel.ts`).
  if (labelX === null) return [line];
  return [
    line,
    {
      op: "text",
      // ⚠ Placed clear of the timescale's own labels — see `placeLineLabel`. With room, this is
      // `x + footnote × 0.4`, exactly where it always went.
      x: labelX,
      // ⚠ ABOVE the rows, in the foot of the timescale header — the placement
      // every scheduler already reads. It used to sit at `bodyY + footnote`,
      // which is *inside row 1*, so on every plot carrying a data date the label
      // lay across that row's bar and could not be read. Found by rendering a
      // PDF and looking at it.
      //
      // Not below the body either, which was the first fix and was also wrong:
      // that gutter belongs to the legend, which already prints the data date,
      // so the plot would have stated it twice a few centimetres apart.
      // The TOP tier, not the bottom one. The bottom tier is the dense one —
      // weeks, sometimes days — and the label landed across two of its cells.
      // The top tier's cells are months or quarters and its label is left-
      // aligned at the cell start, so there is usually clear space to the right.
      // ⚠ USUALLY — a window starting on the data date put the label on the month's; hence `x`.
      y,
      text,
      size: m.footnote,
      family: input.template.type.family,
      fill: color || palette.text,
      baseline: "middle",
    },
  ];
}
