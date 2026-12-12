import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveAnchor, type Anchor, type AnchorContext } from "../../output/annotation";
import { moveAnchor, pageScale, DRAG_THRESHOLD } from "./drag";

/**
 * The same shape `plot.ts` builds per page. Round numbers so an assertion reads
 * as geometry rather than as arithmetic.
 */
const ctx: AnchorContext = {
  contentX: 100,
  contentY: 50,
  contentWidth: 1000,
  contentHeight: 800,
  bodyY: 150,
  bodyH: 600,
  mmToPx: 10, // 10 page px per mm, so millimetres read directly
  xOfDay: (day) => (day >= 20000 && day <= 20100 ? 200 + (day - 20000) * 4 : null),
  rowAt: (rowId) => (rowId === "row_here" ? { x: 400, y: 300 } : null),
  pageIndex: 1,
  splitX: 520,
  titleHeightPx: 60,
  legendHeightPx: 40,
};

const page = (x: number, y: number): Anchor => ({ kind: "page", x, y, onPage: null });
const row = (dx: number, dy: number): Anchor => ({ kind: "row", rowId: "row_here", dx, dy });
const date = (dx: number, y: number): Anchor => ({ kind: "date", date: "2024-10-04", y, dx });

/* --- the property that matters most ---------------------------------------- */

test("⚠⚠ a drag NEVER changes an anchor's kind", () => {
  // A callout pinned to a milestone that quietly becomes page-pinned stops
  // following it next month — the entire value of §12.9 — and on the day it
  // happens it looks exactly like a drag that worked.
  for (const anchor of [page(0.5, 0.5), row(4, -4), date(0, 0.5)]) {
    for (const delta of [{ dx: 60, dy: 40 }, { dx: -900, dy: -900 }, { dx: 5000, dy: 5000 }]) {
      const moved = moveAnchor(anchor, delta, ctx);
      assert.ok(moved, `${anchor.kind} did not move at all`);
      assert.equal(moved.anchor.kind, anchor.kind, `a drag turned a ${anchor.kind} anchor into a ${moved.anchor.kind} one`);
    }
  }
});

test("⚠ a row anchor keeps its ROW and a date anchor keeps its DATE", () => {
  // The other half of "never changes kind": the target within the kind is not a
  // drag's to change either. Re-targeting by proximity would silently re-point
  // a callout at whichever bar happened to be under the pointer.
  const r = moveAnchor(row(4, -4), { dx: 300, dy: 200 }, ctx);
  assert.equal(r?.anchor.kind === "row" && r.anchor.rowId, "row_here");
  const d = moveAnchor(date(0, 0.5), { dx: 300, dy: 200 }, ctx);
  assert.equal(d?.anchor.kind === "date" && d.anchor.date, "2024-10-04");
});

test("⚠ a drag preserves a page anchor's SHEET scope", () => {
  // §12.11's `onPage`. Dragging an annotation that belongs to sheet 2 must not
  // quietly promote it to every sheet, which is the same class of silent
  // re-binding as changing the kind.
  const scoped: Anchor = { kind: "page", x: 0.2, y: 0.2, onPage: 2 };
  const moved = moveAnchor(scoped, { dx: 100, dy: 100 }, { ...ctx, pageIndex: 2 });
  assert.equal(moved?.anchor.kind === "page" && moved.anchor.onPage, 2);
});

/* --- the inverse itself ----------------------------------------------------- */

test("⚠⚠ moving by a delta puts the anchor point exactly there — the inverse of resolveAnchor", () => {
  // The one property the whole module exists to have. If this holds for every
  // kind, a drag means the same thing everywhere and nothing else needs saying.
  for (const anchor of [page(0.3, 0.3), row(4, -4), date(2, 0.4)]) {
    const before = resolveAnchor(anchor, ctx)!;
    const delta = { dx: 120, dy: -90 };
    const moved = moveAnchor(anchor, delta, ctx)!;
    const after = resolveAnchor(moved.anchor, ctx)!;
    assert.ok(
      Math.abs(after.x - (before.x + delta.dx)) < 1e-9 && Math.abs(after.y - (before.y + delta.dy)) < 1e-9,
      `${anchor.kind}: asked for +${delta.dx},${delta.dy} from ${before.x},${before.y} and landed at ${after.x},${after.y}`,
    );
    assert.deepEqual(moved.moved, delta, `${anchor.kind} reported a different move from the one it made`);
  }
});

test("⚠ a page anchor stays a FRACTION, so it survives a change of page size", () => {
  // Dragging must not turn §12.9's page anchor into a measurement. Drag it on
  // A3, then resolve the result against a bigger box: it must land at the same
  // FRACTION, not the same pixel.
  const moved = moveAnchor(page(0.25, 0.25), { dx: 250, dy: 200 }, ctx)!;
  assert.equal(moved.anchor.kind === "page" && moved.anchor.x, 0.5);
  assert.equal(moved.anchor.kind === "page" && moved.anchor.y, 0.5);
  const wider: AnchorContext = { ...ctx, contentWidth: 2000, contentHeight: 1600 };
  assert.deepEqual(resolveAnchor(moved.anchor, wider), { x: 100 + 1000, y: 50 + 800 });
});

test("⚠⚠ a row anchor's edit is the SAME on any tile it was dragged on", () => {
  // This is what makes "a drag on a tiled output edits the template through one
  // page" true rather than merely stated. The same gesture on a tile whose bar
  // sits somewhere else entirely must produce the same stored offset.
  const elsewhere: AnchorContext = { ...ctx, rowAt: () => ({ x: 880, y: 620 }), pageIndex: 4 };
  const a = moveAnchor(row(4, -4), { dx: 70, dy: 30 }, ctx)!;
  const b = moveAnchor(row(4, -4), { dx: 70, dy: 30 }, elsewhere)!;
  assert.deepEqual(a.anchor, b.anchor, "the same drag produced two different template edits");
  assert.equal(a.anchor.kind === "row" && a.anchor.dx, 11); // 4mm + 70px / 10px-per-mm
  assert.equal(a.anchor.kind === "row" && a.anchor.dy, -1); // -4mm + 30px / 10
});

test("⚠ a date anchor's y is a fraction of the BODY, not of the content box", () => {
  // Two coordinate spaces in one anchor. Mixing them puts the note in the
  // header — a correct number in the wrong space, which is precisely what a
  // pure test can catch and a screenshot cannot.
  const moved = moveAnchor(date(0, 0.5), { dx: 0, dy: 60 }, ctx)!;
  // Body runs 150→750. Started at 150 + 0.5*600 = 450, moved to 510.
  assert.equal(moved.anchor.kind === "date" && moved.anchor.y, (510 - 150) / 600);
  assert.notEqual(
    moved.anchor.kind === "date" && moved.anchor.y,
    (510 - ctx.contentY) / ctx.contentHeight,
    "y was measured against the content box instead of the body",
  );
});

/* --- the clamp -------------------------------------------------------------- */

test("⚠⚠ a drag cannot carry an anchor off the content box", () => {
  // The ruling: clamp. You can never drag something into invisibility, and the
  // kind is untouched on the way — a clamp that fell back to a page anchor
  // would be the silent re-binding this module exists to prevent.
  for (const anchor of [page(0.5, 0.5), row(0, 0), date(0, 0.5)]) {
    for (const delta of [{ dx: 9999, dy: 9999 }, { dx: -9999, dy: -9999 }]) {
      const moved = moveAnchor(anchor, delta, ctx)!;
      const at = resolveAnchor(moved.anchor, ctx)!;
      assert.ok(
        at.x >= ctx.contentX && at.x <= ctx.contentX + ctx.contentWidth,
        `${anchor.kind} landed at x=${at.x}, outside ${ctx.contentX}..${ctx.contentX + ctx.contentWidth}`,
      );
      assert.ok(
        at.y >= ctx.contentY && at.y <= ctx.contentY + ctx.contentHeight,
        `${anchor.kind} landed at y=${at.y}, outside ${ctx.contentY}..${ctx.contentY + ctx.contentHeight}`,
      );
      assert.equal(moved.anchor.kind, anchor.kind);
    }
  }
});

test("⚠ the reported move is the CLAMPED one, so the outline cannot lie", () => {
  // The outline drawn during the gesture and the anchor written at the end of
  // it come from this one number. If `moved` reported the requested delta, the
  // outline would follow the pointer past the edge and snap back on release.
  const moved = moveAnchor(page(0.5, 0.5), { dx: 9999, dy: 0 }, ctx)!;
  // Started at x = 100 + 500 = 600; the box ends at 1100.
  assert.equal(moved.moved.dx, 500);
  assert.notEqual(moved.moved.dx, 9999);
});

test("⚠ a date anchor may be dragged into the header, which is inside the content box", () => {
  // The clamp is to the CONTENT box and the body is smaller than it, so `y`
  // outside 0–1 is legitimate rather than a bug. Refusing it would be a second
  // limit contradicting the first, and parking a date note in the header strip
  // is a real thing to want.
  const moved = moveAnchor(date(0, 0), { dx: 0, dy: -200 }, ctx)!;
  assert.ok(moved.anchor.kind === "date" && moved.anchor.y < 0, "the note was pinned to the top of the body instead");
  const at = resolveAnchor(moved.anchor, ctx)!;
  assert.ok(at.y >= ctx.contentY, "and it still may not leave the page");
});

/* --- what cannot be dragged ------------------------------------------------- */

test("⚠⚠ an anchor that does not resolve on this page moves NOWHERE", () => {
  // The case that dissolves: an off-page row draws no op, so no click can reach
  // it. The null is for any caller that arrives by another route — it must get
  // nothing back rather than an anchor computed from a point never on this page.
  assert.equal(moveAnchor({ kind: "row", rowId: "row_elsewhere", dx: 0, dy: 0 }, { dx: 10, dy: 10 }, ctx), null);
  assert.equal(moveAnchor({ kind: "date", date: "1999-01-01", y: 0.5, dx: 0 }, { dx: 10, dy: 10 }, ctx), null);
  assert.equal(moveAnchor({ kind: "page", x: 0.5, y: 0.5, onPage: 9 }, { dx: 10, dy: 10 }, ctx), null);
});

/* --- the zoom factor -------------------------------------------------------- */

test("⚠ page scale converts screen pixels to page pixels, and refuses to divide by zero", () => {
  assert.equal(pageScale(2480, 1240), 2);
  assert.equal(pageScale(2480, 2480), 1);
  // A page not yet laid out reports 0. Infinity here reaches the template as
  // NaN and plots nothing — silently, because a missing annotation looks like
  // one that was never added.
  assert.equal(pageScale(2480, 0), 0);
});

test("⚠ a click is not a zero-distance drag", () => {
  // Without a threshold, selecting an annotation writes its own anchor back and
  // every click is an edit. The constant is what makes them different gestures.
  assert.ok(DRAG_THRESHOLD > 0);
});
