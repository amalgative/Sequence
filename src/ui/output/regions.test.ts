import { test } from "node:test";
import assert from "node:assert/strict";
import { createTemplate } from "../../output/template";
import type { AnchorContext } from "../../output/annotation";
import { regionHandles, moveRegion, MIN_BODY_MM } from "./regions";

/**
 * The same shape `plot.ts` builds per page, with round numbers so an assertion
 * reads as geometry. `mmToPx: 10` makes millimetres read directly.
 *
 * Content box 100..1100 across, 50..850 down. Body 150..750. Title band is the
 * 60px above `contentY`; legend band is the 40px below the body.
 */
const frame: AnchorContext = {
  contentX: 100,
  contentY: 50,
  contentWidth: 1000,
  contentHeight: 800,
  bodyY: 150,
  bodyH: 600,
  mmToPx: 10,
  xOfDay: () => null,
  rowAt: () => null,
  pageIndex: 1,
  splitX: 520,
  titleHeightPx: 60,
  legendHeightPx: 40,
};

const t = () => createTemplate("probe");

/* --- which boundaries exist --------------------------------------------- */

test("all three boundaries are draggable when all three regions are on", () => {
  const ids = regionHandles(frame, t()).map((h) => h.id);
  assert.deepEqual(ids, ["split", "titleBlock", "legend"]);
});

test("⚠⚠ a region that is switched OFF gets no handle", () => {
  // Otherwise the grab strip sits on top of the plot at the content box's own
  // edge and resurrects a region the user turned off. The toggle says whether a
  // region exists; the handle only says how big it is.
  const off = { ...t(), showTitleBlock: false, showLegend: false };
  const zeroed = { ...frame, titleHeightPx: 0, legendHeightPx: 0 };
  assert.deepEqual(regionHandles(zeroed, off).map((h) => h.id), ["split"]);
});

test("⚠ a zero-height band gets no handle even when its toggle is on", () => {
  // The two must agree, and the HEIGHT is the one that decides where the edge
  // is. A toggle on with a zero band would put a handle exactly on the content
  // box's edge — indistinguishable from the page border.
  assert.deepEqual(
    regionHandles({ ...frame, legendHeightPx: 0 }, t()).map((h) => h.id),
    ["split", "titleBlock"],
  );
});

test("⚠⚠ §12.6's index sheet has no boundaries at all", () => {
  // It is a page and it is not a sheet: no split, no legend, no plot body, and
  // its title is not the template's title block. `plot()` gives it a null frame.
  assert.deepEqual(regionHandles(null, t()), []);
  assert.equal(moveRegion("split", { dx: 10, dy: 0 }, null, t()), null);
});

test("each handle sits ON its boundary, and has exactly one axis", () => {
  const by = Object.fromEntries(regionHandles(frame, t()).map((h) => [h.id, h]));
  // The split runs down the BODY, not the whole page — above the body is the
  // header, where there is no grid to divide.
  assert.equal(by.split.axis, "v");
  assert.ok(by.split.x < frame.splitX && by.split.x + by.split.w > frame.splitX, "split strip misses its own line");
  assert.equal(by.split.y, frame.bodyY);
  assert.equal(by.split.h, frame.bodyH);
  // ⚠ contentY IS the title block's bottom edge.
  assert.equal(by.titleBlock.axis, "h");
  assert.ok(by.titleBlock.y < frame.contentY && by.titleBlock.y + by.titleBlock.h > frame.contentY);
  // The legend band begins immediately below the body.
  assert.equal(by.legend.axis, "h");
  const legendTop = frame.bodyY + frame.bodyH;
  assert.ok(by.legend.y < legendTop && by.legend.y + by.legend.h > legendTop);
});

/* --- the split ------------------------------------------------------------ */

test("⚠⚠ dragging the split is the INVERSE of layout's splitX", () => {
  // layout.ts: splitX = contentX + round(contentWidth * splitRatio).
  const moved = moveRegion("split", { dx: 100, dy: 0 }, frame, t())!;
  // 520 + 100 = 620; (620 - 100) / 1000.
  assert.equal(moved.patch.page?.splitRatio, 0.52);
  assert.deepEqual(moved.moved, { dx: 100, dy: 0 });
});

test("⚠ the split cannot leave the content box, and 0 and 1 are both legitimate", () => {
  // A ratio of 0 is "no grid" and 1 is "no timeline" — §12.12's presentation
  // family is close to the first. Clamping to a friendlier inset would refuse a
  // template the schema allows.
  const left = moveRegion("split", { dx: -9999, dy: 0 }, frame, t())!;
  assert.equal(left.patch.page?.splitRatio, 0);
  const right = moveRegion("split", { dx: 9999, dy: 0 }, frame, t())!;
  assert.equal(right.patch.page?.splitRatio, 1);
  // And the reported move is the clamped one, not the requested one.
  assert.equal(left.moved.dx, frame.contentX - frame.splitX);
  assert.notEqual(left.moved.dx, -9999);
});

test("⚠ a split drag carries the rest of `page` with it", () => {
  // `update` merges at the TOP level only, so a patch of `{ page: { splitRatio } }`
  // would drop the page size, the margin, the bleed and the mm/day.
  const tpl = t();
  const moved = moveRegion("split", { dx: 10, dy: 0 }, frame, tpl)!;
  assert.equal(moved.patch.page?.sizeId, tpl.page.sizeId);
  assert.equal(moved.patch.page?.mmPerDay, tpl.page.mmPerDay);
  assert.equal(moved.patch.page?.bleed, tpl.page.bleed);
});

/* --- the bands ------------------------------------------------------------ */

test("⚠⚠ the two bands grow in OPPOSITE directions", () => {
  // They dock to opposite ends of the page: the title block's bottom edge going
  // down grows it, the legend's top edge going up grows it. Getting one of them
  // backwards makes a band shrink when you pull it bigger — and it still looks
  // like a working drag.
  const title = moveRegion("titleBlock", { dx: 0, dy: 50 }, frame, t())!;
  assert.equal(title.patch.titleBlockHeightMm, (60 + 50) / 10, "dragging the title edge DOWN must grow it");
  const legend = moveRegion("legend", { dx: 0, dy: -50 }, frame, t())!;
  assert.equal(legend.patch.legendHeightMm, (40 + 50) / 10, "dragging the legend edge UP must grow it");
  // And the other way round, each shrinks.
  assert.equal(moveRegion("titleBlock", { dx: 0, dy: -20 }, frame, t())!.patch.titleBlockHeightMm, 4);
  assert.equal(moveRegion("legend", { dx: 0, dy: 20 }, frame, t())!.patch.legendHeightMm, 2);
});

test("⚠ a band is written in MILLIMETRES, not pixels", () => {
  // A height in pixels is a different band at a different DPI, on the one object
  // whose whole point is that it prints at a known size.
  const coarse = moveRegion("titleBlock", { dx: 0, dy: 50 }, frame, t())!;
  const fine = moveRegion("titleBlock", { dx: 0, dy: 100 }, { ...frame, mmToPx: 20, titleHeightPx: 120 }, t())!;
  assert.equal(coarse.patch.titleBlockHeightMm, 11);
  assert.equal(fine.patch.titleBlockHeightMm, 11, "the same physical band came out different at a different DPI");
});

test("⚠⚠ a band cannot be grown until the plot body disappears", () => {
  // Body 600px, minimum 10mm = 100px, so 500px of room. Beyond that the plot
  // silently becomes a title block with a legend under it, recoverable only by
  // finding a handle now sitting on top of another one.
  const room = frame.bodyH - MIN_BODY_MM * frame.mmToPx;
  const title = moveRegion("titleBlock", { dx: 0, dy: 9999 }, frame, t())!;
  assert.equal(title.moved.dy, room);
  assert.equal(title.patch.titleBlockHeightMm, (frame.titleHeightPx + room) / frame.mmToPx);
  const legend = moveRegion("legend", { dx: 0, dy: -9999 }, frame, t())!;
  assert.equal(legend.moved.dy, -room);
});

test("⚠ a band cannot be dragged past nothing into a negative height", () => {
  const title = moveRegion("titleBlock", { dx: 0, dy: -9999 }, frame, t())!;
  assert.equal(title.patch.titleBlockHeightMm, 0);
  assert.equal(title.moved.dy, -frame.titleHeightPx);
  const legend = moveRegion("legend", { dx: 0, dy: 9999 }, frame, t())!;
  assert.equal(legend.patch.legendHeightMm, 0);
  assert.equal(legend.moved.dy, frame.legendHeightPx);
});

test("⚠ a boundary drag moves on ONE axis and reports the other as zero", () => {
  // The handle has one degree of freedom; a stray delta on the other axis must
  // not leak into the patch or into the line drawn under the pointer.
  for (const id of ["titleBlock", "legend"] as const) {
    assert.equal(moveRegion(id, { dx: 500, dy: 10 }, frame, t())!.moved.dx, 0);
  }
  assert.equal(moveRegion("split", { dx: 10, dy: 500 }, frame, t())!.moved.dy, 0);
});

test("⚠ a band drag touches ONLY its own field", () => {
  // A patch that carried the other band would make dragging one edge silently
  // pin the other to its currently-derived height, converting a `null` that
  // tracks the type into a number that does not.
  const title = moveRegion("titleBlock", { dx: 0, dy: 10 }, frame, t())!.patch;
  assert.equal(Object.keys(title).length, 1);
  assert.equal(title.legendHeightMm, undefined, "a title drag pinned the legend as well");
  const legend = moveRegion("legend", { dx: 0, dy: 10 }, frame, t())!.patch;
  assert.equal(legend.titleBlockHeightMm, undefined, "a legend drag pinned the title block as well");
});

test("⚠⚠ a handle's name does not collide with the settings panel's control", () => {
  // `[aria-label="Title block height"]` matched BOTH the drag handle and the
  // panel's number input, so a drive reading the panel silently got the handle
  // and reported the input missing. `BandFields` already says why one name for
  // two controls is ambiguous to a screen reader too. Handles are named for the
  // ACTION, the panel for the VALUE — so no handle may be named "<x> height",
  // which is how `OutputSettings` names its inputs.
  for (const h of regionHandles(frame, t())) {
    assert.ok(
      /^Drag to /.test(h.label),
      `handle "${h.id}" is named "${h.label}", which reads like a value rather than an action`,
    );
    assert.ok(!/^(Title block|Legend) height$/.test(h.label), `"${h.label}" collides with the panel's input`);
  }
});

test("⚠ a band height is stored to a TENTH of a millimetre, not to fifteen places", () => {
  // The panel showed `29.698461538461537` in a number input after a drag —
  // false precision on a measurement whose finest meaningful unit is well above
  // 0.1mm, and a value nobody can retype. Found by driving the panel, not by a
  // test, because no test looked at what the control displayed.
  const odd = { ...frame, mmToPx: 5.905511811023622 }; // 150dpi, the real one
  for (const [id, key] of [["titleBlock", "titleBlockHeightMm"], ["legend", "legendHeightMm"]] as const) {
    const v = moveRegion(id, { dx: 0, dy: id === "legend" ? -37 : 37 }, odd, t())!.patch[key]!;
    assert.equal(v, Math.round(v * 10) / 10, `${id} stored ${v}`);
  }
});

test("⚠⚠ the TITLE BLOCK's zero-height case, which its twin had and it did not", () => {
  /**
   * ⚠⚠ **TWO MUTANTS SURVIVED AT `regions.ts:105` AND BOTH DIED AT `:121`, WHICH
   * IS THE SAME GUARD SIXTEEN LINES APART.** The legend had the isolating test
   * above — zero its height ALONE and the handle must go — and the title block
   * had none. The test that looks like it covers it turns **both** toggles off
   * and zeroes **both** heights, so with `&&` mutated to `||` every operand is
   * still false and the two readings agree. **A fixture where the property
   * already holds turns a real guard into a green light.**
   *
   * ⚠ Exactly the shape `pdf.ts` produced when it decided bold at `>= 600` in
   * two places: a test that kills one twin reads identically to a test that
   * killed both. **When a rule appears twice, assert it twice.**
   */
  assert.deepEqual(
    regionHandles({ ...frame, titleHeightPx: 0 }, t()).map((h) => h.id),
    ["split", "legend"],
    "a zero-height title block still offered a grab strip",
  );
});

test("⚠ each toggle is read on ITS OWN band, not on the other one's", () => {
  /**
   * ⚠ The other half of the same `&&`, and the half the combined fixture above
   * cannot reach. With `||`, a region switched OFF but still carrying a height
   * from before it was hidden gets a handle back — **the grab strip resurrects
   * a region the user turned off**, which is what the "switched OFF" test says
   * it exists to prevent, while not actually testing it.
   */
  const noTitle = { ...t(), showTitleBlock: false };
  assert.deepEqual(
    regionHandles(frame, noTitle).map((h) => h.id),
    ["split", "legend"],
    "a title block that is switched off got a handle from its leftover height",
  );
  const noLegend = { ...t(), showLegend: false };
  assert.deepEqual(
    regionHandles(frame, noLegend).map((h) => h.id),
    ["split", "titleBlock"],
    "a legend that is switched off got a handle from its leftover height",
  );
});
