/**
 * §12.11's layout designer — the page's REGIONS, and dragging their edges.
 *
 * ⚠⚠ **A region is a BAND, not a floating box** (ruled 2026-08-20). The title
 * block reserves space above the content box and the legend reserves space at
 * the foot of it, so growing either shortens the plot rather than covering it.
 * That is why nothing here has an x/y: a docked band has ONE degree of freedom,
 * and offering two would invite a legend halfway off the sheet with nothing able
 * to say what that meant. The grid/timeline split is the same shape — one
 * number, one direction — which is why all three are one mechanism.
 *
 * ⚠⚠ **What you drag is a BOUNDARY, and the boundary is where two regions
 * meet.** Dragging the split moves the edge between the grid and the timeline;
 * dragging the title block's edge moves where the title stops and the plot
 * starts. So a handle is never "on" a region, it is between two, and it always
 * has exactly one axis.
 *
 * ⚠ Pure, and outside the component, for `./selection`'s reason: there is no
 * React harness here, so geometry inside a component is geometry no test can
 * reach. Everything below is in PAGE pixels; the caller divides by the scale.
 */

import type { AnchorContext } from "../../output/annotation";
import type { OutputTemplate } from "../../output/template";

/**
 * The shortest plot body worth drawing, in millimetres.
 *
 * ⚠⚠ **Because a band can otherwise be grown until the programme has nowhere
 * to go.** `bodyH` is the content box less the header, the legend and the
 * footer, so a legend dragged tall enough drives it to zero and the plot
 * silently becomes a title block with a legend under it — recoverable only by
 * dragging back a handle that is now on top of another one.
 *
 * ⚠ In millimetres and not in rows: this module has no row height and asking
 * for one would make a boundary drag depend on the programme's contents, so the
 * same gesture would stop at a different place on a different sheet.
 */
export const MIN_BODY_MM = 10;

/** Which boundary a handle moves. Also its key in the UI. */
export type RegionId = "split" | "titleBlock" | "legend";

export interface RegionHandle {
  id: RegionId;
  /** `"v"` moves left/right, `"h"` moves up/down. A handle has ONE axis. */
  axis: "v" | "h";
  /** The strip to hit-test, in PAGE pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  /**
   * The handle's accessible name and its tooltip.
   *
   * ⚠⚠ **It must not collide with the settings panel's control for the same
   * value.** The panel has a "Title block height" number input; the handle was
   * called "Title block height" too, so `[aria-label="Title block height"]`
   * matched two elements and a drive reading the panel got the handle instead.
   * This panel is DRIVEN in verification, and `BandFields` already says why one
   * name for two controls is ambiguous to a screen reader as well. Handles are
   * named for the ACTION, the panel for the VALUE.
   */
  label: string;
}

/**
 * How wide a boundary strip is, in page pixels at 150dpi — about 1.4mm.
 *
 * ⚠ In PAGE pixels because that is the space the handles are expressed in, and
 * the caller scales the whole set at once. A strip sized in screen pixels would
 * have to be un-scaled here, which is a zoom factor in the module that has
 * deliberately not got one.
 */
const GRAB = 8;

/**
 * The boundaries that can be dragged on this page.
 *
 * ⚠⚠ **A band that is switched off gets NO handle.** `titleHeightPx` is 0 when
 * `showTitleBlock` is false, and a zero-height band's edge sits exactly on the
 * content box's edge — so a handle there would be a grab strip on top of the
 * plot that resurrects a region the user turned off. The toggle decides whether
 * a region exists; the handle only decides how big it is.
 *
 * ⚠ Returns an empty list for a page with no frame — §12.6's index sheet. It is
 * a page and it is not a sheet: it has no split, no legend and no plot body, and
 * its title is not the template's title block.
 */
export function regionHandles(frame: AnchorContext | null, template: OutputTemplate): RegionHandle[] {
  if (!frame) return [];
  const handles: RegionHandle[] = [];

  // The split: a full-height boundary down the plot body.
  handles.push({
    id: "split",
    axis: "v",
    x: frame.splitX - GRAB / 2,
    y: frame.bodyY,
    w: GRAB,
    h: frame.bodyH,
    label: "Drag to move the grid / timeline split",
  });

  const titlePos = template.titleBlockPosition ?? "top";
  const legendPos = template.legendPosition ?? "bottom";
  const topLegendPx = legendPos === "top" ? frame.legendHeightPx : 0;
  const bottomLegendPx = legendPos === "bottom" ? frame.legendHeightPx : 0;

  if (template.showTitleBlock && frame.titleHeightPx > 0) {
    handles.push({
      id: "titleBlock",
      axis: "h",
      x: frame.contentX,
      // When top-docked, inner edge is top bands bottom (`contentY - topLegendPx`);
      // when bottom-docked, inner edge sits at the top of the bottom title band.
      y:
        titlePos === "top"
          ? frame.contentY - topLegendPx - GRAB / 2
          : frame.bodyY + frame.bodyH + bottomLegendPx - GRAB / 2,
      w: frame.contentWidth,
      h: GRAB,
      label: "Drag to resize the title block",
    });
  }

  if (template.showLegend && frame.legendHeightPx > 0) {
    handles.push({
      id: "legend",
      axis: "h",
      x: frame.contentX,
      y:
        legendPos === "top"
          ? frame.contentY - GRAB / 2
          : frame.bodyY + frame.bodyH - GRAB / 2,
      w: frame.contentWidth,
      h: GRAB,
      label: "Drag to resize the legend",
    });
  }
  return handles;
}

/** The template edit a boundary drag produces, and how far it actually moved. */
export interface RegionMove {
  patch: Partial<OutputTemplate>;
  /** Page pixels the BOUNDARY moved, after clamping — the other axis is 0. */
  moved: { dx: number; dy: number };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/**
 * A band height, in millimetres, to a tenth.
 *
 * ⚠⚠ **Because a drag produces a float and the settings panel SHOWS it.** The
 * number input read `29.698461538461537` after a drag — fifteen decimal places
 * of a measurement whose finest meaningful unit is well above a tenth of a
 * millimetre, and a value nobody can retype. Found by driving the panel.
 *
 * ⚠ Rounded on the way IN, not on the way out. Rounding only the display would
 * leave the input showing one number and the template holding another, so
 * editing it would jump — and the stored value is what plots.
 *
 * ⚠ 0.1mm is 0.6 page pixels at 150dpi, so the boundary settles within a third
 * of a screen pixel of where the pointer left it. `moved` deliberately reports
 * the UNROUNDED distance: it drives the line under the pointer during the
 * gesture, where following the pointer exactly is the point.
 */
const mmTenth = (mm: number) => Math.round(mm * 10) / 10;

/**
 * Move a boundary by `delta` page pixels and say what to write.
 *
 * ⚠⚠ **Clamped, like the annotation drag and for the same reason**: you may
 * never drag a thing into a state you cannot drag it back out of. The split is
 * held inside the content box; a band is held between nothing and the point
 * where the plot body would fall under {@link MIN_BODY_MM}.
 *
 * ⚠ `moved` is the CLAMPED distance so the line drawn under the pointer and the
 * value written on release come from one number and cannot disagree — the
 * property `moveAnchor` has, stated once here too because a second mechanism is
 * a second chance to get it wrong.
 *
 * ⚠ Returns `null` for a page with no frame rather than an empty patch: an
 * empty patch is an edit that does nothing, and `update` would still write a new
 * template object, clearing selections and persisting for no reason.
 */
export function moveRegion(
  id: RegionId,
  delta: { dx: number; dy: number },
  frame: AnchorContext | null,
  template: OutputTemplate,
): RegionMove | null {
  if (!frame) return null;
  const minBody = MIN_BODY_MM * frame.mmToPx;
  /** How much taller a band may get before the body is too short. */
  const room = Math.max(0, frame.bodyH - minBody);

  switch (id) {
    case "split": {
      /**
       * ⚠ The inverse of `layout.ts`'s
       * `splitX = contentX + round(contentWidth * splitRatio)`.
       *
       * ⚠ Clamped to 0..1, the schema's own range, and NOT to some friendlier
       * inset. A ratio of 0 is "no grid" and 1 is "no timeline" — both are
       * legitimate templates (§12.12's presentation family has one column) and
       * the handle stays grabbable at either end because the strip has width.
       */
      const x = clamp(frame.splitX + delta.dx, frame.contentX, frame.contentX + frame.contentWidth);
      return {
        patch: { page: { ...template.page, splitRatio: (x - frame.contentX) / frame.contentWidth } },
        moved: { dx: x - frame.splitX, dy: 0 },
      };
    }
    case "titleBlock": {
      if ((template.titleBlockPosition ?? "top") === "bottom") {
        const dy = clamp(delta.dy, -room, frame.titleHeightPx);
        return {
          patch: { titleBlockHeightMm: mmTenth((frame.titleHeightPx - dy) / frame.mmToPx) },
          moved: { dx: 0, dy },
        };
      }
      const dy = clamp(delta.dy, -frame.titleHeightPx, room);
      return {
        patch: { titleBlockHeightMm: mmTenth((frame.titleHeightPx + dy) / frame.mmToPx) },
        moved: { dx: 0, dy },
      };
    }
    case "legend": {
      if ((template.legendPosition ?? "bottom") === "top") {
        const dy = clamp(delta.dy, -frame.legendHeightPx, room);
        return {
          patch: { legendHeightMm: mmTenth((frame.legendHeightPx + dy) / frame.mmToPx) },
          moved: { dx: 0, dy },
        };
      }
      // Dragging the TOP edge UP grows the band — hence the negated delta.
      const dy = clamp(delta.dy, -room, frame.legendHeightPx);
      return {
        patch: { legendHeightMm: mmTenth((frame.legendHeightPx - dy) / frame.mmToPx) },
        moved: { dx: 0, dy },
      };
    }
  }
}
