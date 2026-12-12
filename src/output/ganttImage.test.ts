/**
 * The Gantt image's arithmetic — the dates on screen, the rows, the raster size, the tiers.
 *
 * ⚠ Every numeric case is chosen so the obvious wrong formula gives a DIFFERENT answer: a partly
 * visible day at each edge (floor/ceil swapped would drop it), a width that is not a multiple of the
 * layout width (a scale-only formula would round it), a cap that actually binds.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../model/factory";
import { arrange } from "../model/arrange";
import {
  canvasSize,
  COPY_SCALE,
  imageSheet,
  imageSummary,
  imageTiers,
  imageLayout,
  DEFAULT_TIMELINE_WIDTH,
  MAX_CANVAS_SIDE,
  rangeLabel,
  resolveImageRange,
  resolveImageRows,
  themedPalette,
  visibleSpan,
  withoutPageCaption,
} from "./ganttImage";
import { THEME_PRESETS } from "../theme/themes";
import { shippedTemplates } from "./template";
import type { PlottedPage } from "./draw";

test("the visible span counts a partly shown day at BOTH edges", () => {
  // 10px a day, scrolled 25px in, 100px wide: x 25..125 shows days 2 (half) .. 12 (half).
  assert.deepEqual(visibleSpan("2026-01-01", 25, 100, 10), { from: "2026-01-03", to: "2026-01-13" });
  // Control: unscrolled and on whole days, the span is exactly the days on screen.
  assert.deepEqual(visibleSpan("2026-01-01", 0, 100, 10), { from: "2026-01-01", to: "2026-01-10" });
  // A negative overscroll (elastic scrolling) does not reach before the origin.
  assert.equal(visibleSpan("2026-01-01", -40, 100, 10).from, "2026-01-01");
});

const viewport = { rowIds: ["b", "a"], gridWidthPx: 400, timeline: { from: "2026-01-10", to: "2026-01-20", widthPx: 800 } };
const programme = { from: "2026-01-05", to: "2026-02-03" };

test("the range: on screen when the Gantt shows, the programme — SAID — when it does not, custom validated", () => {
  assert.deepEqual(resolveImageRange("visible", { viewport, programme }), { from: "2026-01-10", to: "2026-01-20", source: "visible" });
  const fallback = resolveImageRange("visible", { viewport: { ...viewport, timeline: null }, programme });
  assert.ok(!("error" in fallback));
  assert.equal(fallback.from, "2026-01-05");
  assert.equal(fallback.source, "programme");
  assert.match(fallback.note ?? "", /not showing/, "a fallback is said, never silent");
  assert.deepEqual(resolveImageRange("programme", { viewport, programme }), { ...programme, source: "programme" });
  assert.deepEqual(resolveImageRange({ from: "2026-03-01", to: "2026-03-31" }, { viewport, programme }), { from: "2026-03-01", to: "2026-03-31", source: "custom" });
  assert.ok("error" in resolveImageRange({ from: "2026-03-31", to: "2026-03-01" }, { viewport, programme }), "a backwards range is refused");
  assert.ok("error" in resolveImageRange({ from: "31/03/2026", to: "2026-04-01" }, { viewport, programme }), "a non-ISO date is refused");
  // A ONE-DAY range starts and ends on the same day — it is not backwards.
  assert.deepEqual(resolveImageRange({ from: "2026-03-05", to: "2026-03-05" }, { viewport, programme }), { from: "2026-03-05", to: "2026-03-05", source: "custom" });
});

test("the rows: the view's in its order, or null for every row", () => {
  assert.deepEqual(resolveImageRows("view", viewport).rowIds, ["b", "a"]);
  assert.equal(resolveImageRows("all", viewport).rowIds, null);
  const none = resolveImageRows("view", null);
  assert.equal(none.rowIds, null);
  assert.match(none.note ?? "", /every row/);
});

test("the narrowed sheet keeps only the chosen rows, and a row whose parent is gone is still reached", () => {
  const sheet = demoSheet();
  const [parent, a, b, c] = sheet.rows;
  // b and a without their parent, in the view's order (b first).
  const narrowed = imageSheet(sheet, [String(b.id), String(a.id)]);
  assert.deepEqual(narrowed.rows.map((r) => r.id), [b.id, a.id]);
  assert.ok(narrowed.rows.every((r) => r.parentId === null), "the missing parent's link is dropped");
  // ⚠ The point of dropping it: `arrange` walks from the top, so an orphan would vanish.
  assert.deepEqual(arrange(narrowed).map((x) => x.row.id), [b.id, a.id]);
  // With the parent kept, the link is kept and the tree survives.
  const withParent = imageSheet(sheet, [String(parent.id), String(c.id)]);
  assert.equal(withParent.rows[1].parentId, parent.id);
  assert.deepEqual(arrange(withParent).map((x) => x.depth), [0, 1]);
  assert.equal(imageSheet(sheet, null), sheet, "null is every row, untouched");
});

test("the raster: a width WINS over a scale and lands exactly; no choice is the 2× copy", () => {
  const layout = { width: 1234, height: 500 };
  const w = canvasSize(layout, { width: 1920, scale: 3 });
  assert.equal(w.width, 1920);
  assert.equal(w.height, Math.round(500 * (1920 / 1234)));
  assert.equal(w.reduced, false);
  const s = canvasSize(layout, { scale: 3 });
  assert.deepEqual([s.width, s.height, s.scale], [3702, 1500, 3]);
  const d = canvasSize(layout, {});
  assert.equal(d.scale, COPY_SCALE);
  assert.deepEqual([d.width, d.height], [2468, 1000]);
  // Out-of-range asks are brought into range, not obeyed.
  assert.equal(canvasSize(layout, { width: 10 }).width, 320);
  assert.equal(canvasSize(layout, { scale: 100 }).scale, 8);
});

test("the raster: a picture past what a canvas holds is drawn smaller, and SAYS so", () => {
  // 900 rows' worth of height at 2× would be 36,000px — past the side limit.
  const tall = canvasSize({ width: 1280, height: 18_000 }, { scale: 2 });
  assert.equal(tall.reduced, true);
  assert.ok(tall.height <= MAX_CANVAS_SIDE, `height ${tall.height}`);
  assert.ok(tall.scale < 2);
  assert.equal(canvasSize({ width: 1280, height: 9_000 }, { scale: 2 }).reduced, false, "control: under the limit nothing is reduced");
});

test("the layout is what is on screen — the timeline at its width, plus the grid's columns or a name strip", () => {
  // Margins are 15px a side at 96 dpi (4mm), so the TIMELINE keeps exactly its on-screen 800px.
  const grid = imageLayout(viewport, 700);
  assert.equal(grid.widthPx, 800 + 700 + 30);
  assert.equal(grid.splitRatio, 700 / 1500);
  // 800 × 0.24 = 192, inside the strip's bounds.
  const names = imageLayout(viewport, null);
  assert.equal(names.widthPx, 800 + 192 + 30);
  assert.equal(names.splitRatio, 192 / 992);
  // ⚠ The grid's own column widths, NOT the pane's 400px — a pane scrolls, a picture cannot.
  assert.notEqual(grid.widthPx, 800 + viewport.gridWidthPx + 30);
  assert.equal(imageLayout(null, null).widthPx, DEFAULT_TIMELINE_WIDTH + 230 + 30, "no Gantt on screen: the default timeline width");
  // A Gantt that is mounted but has no width yet (a collapsed pane) is no width to copy: the default.
  const zero = { ...viewport, timeline: { ...viewport.timeline, widthPx: 0 } };
  assert.deepEqual(imageLayout(zero, null), imageLayout(null, null));
});

test("the tiers follow the density: days, then weeks, then months, then quarters", () => {
  const lower = (ppd: number) => imageTiers(ppd)[1].unit;
  assert.equal(lower(20), "day");
  assert.equal(lower(16), "day");
  assert.equal(lower(15.9), "week");
  assert.equal(lower(6.5), "week");
  assert.equal(lower(6.4), "month");
  assert.equal(lower(1.1), "month");
  assert.equal(lower(1.0), "quarter");
});

test("the app theme re-colours the ground and the ink and keeps the data mapping", () => {
  const base = { ...shippedTemplates()[0].palette, byValue: { Civil: "#123456" } };
  const p = themedPalette(base, { preset: "dark", colors: THEME_PRESETS.dark });
  assert.equal(p.background, THEME_PRESETS.dark.bgApp);
  assert.equal(p.text, THEME_PRESETS.dark.text);
  assert.equal(p.bar, THEME_PRESETS.dark.accent);
  assert.deepEqual(p.byValue, { Civil: "#123456" });
  assert.notEqual(p.background, base.background, "control: the dark ground is not the template's");
});

test("the one-page caption is dropped, every other text is kept", () => {
  const page = {
    ops: [
      { op: "text", text: "Page 1 of 1", x: 0, y: 0, size: 5, family: "x", fill: "#000" },
      { op: "text", text: "Excavate", x: 0, y: 0, size: 5, family: "x", fill: "#000" },
    ],
  } as unknown as PlottedPage;
  assert.deepEqual(withoutPageCaption(page).ops.map((o) => (o as { text: string }).text), ["Excavate"]);
});

test("the notice reads as the decided example", () => {
  assert.equal(imageSummary("Copied", 9, "2026-01-05", "2026-02-06", 1800, 620), "Copied 9 rows, 5 Jan – 6 Feb, 1800×620");
  assert.equal(imageSummary("Copied", 1, "2026-01-05", "2026-01-05", 10, 10), "Copied 1 row, 5 Jan – 5 Jan, 10×10");
  assert.equal(rangeLabel("2026-12-28", "2027-02-06"), "28 Dec 2026 – 6 Feb 2027");
});
