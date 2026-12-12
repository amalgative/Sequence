import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutPages, pageCaption } from "./layout";
import { createTemplate, shippedTemplates } from "./template";

const base = {
  totalDays: 120,
  rowCount: 40,
  rowHeightPx: 24,
  headerHeightPx: 60,
  legendHeightPx: 0,
  footerHeightPx: 0,
  titleHeightPx: 40,
};

test("a one-page template really produces one page", () => {
  // The deck family: 16:9, fitToPages 1, collapsed to phases. If this ever
  // returns 2, someone's client update silently became two slides.
  const [, deck] = shippedTemplates();
  const pages = layoutPages({ ...base, rowCount: 8, template: deck });
  assert.equal(pages.length, 1);
  assert.equal(pages[0].total, 1);
  assert.equal(pages[0].tiled, false);
});

test("fitToPages squeezes the timescale rather than tiling", () => {
  const t = createTemplate("One pager");
  t.page.fitToPages = 1;
  const one = layoutPages({ ...base, rowCount: 5, template: t });
  t.page.fitToPages = 2;
  const two = layoutPages({ ...base, rowCount: 5, template: t });
  assert.equal(one.length, 1);
  assert.equal(two.length, 2);
  assert.ok(two[0].pxPerDay > one[0].pxPerDay, "two pages means twice the room per day");
});

test("a fixed timescale tiles instead, and says so", () => {
  // §12.6 — the report family fixes pxPerDay and lets the programme run across
  // pages, which is what a wall-mounted A3 set actually is.
  const t = createTemplate("Working programme");
  t.page.fitToPages = null;
  t.page.mmPerDay = 8;
  const pages = layoutPages({ ...base, rowCount: 5, template: t });
  // 120 days × 8mm = 960mm of timeline; an A3 landscape offers ~250mm of it.
  assert.ok(pages.length > 1, "960mm of programme does not fit one A3");
  assert.equal(pages[0].tiled, true);
  // The scale is physical, so it survives a DPI change untouched — which is the
  // whole reason this is millimetres.
  const at300 = layoutPages({ ...base, rowCount: 5, template: { ...t, page: { ...t.page, dpi: 300 } } });
  assert.equal(at300.length, pages.length, "raising DPI sharpens, it does not re-fit");
});

test("rows tile down as well as dates across", () => {
  const t = createTemplate("Long programme");
  t.page.fitToPages = 1;
  const pages = layoutPages({ ...base, rowCount: 400, template: t });
  assert.ok(pages.length > 1);
  // Every row must appear exactly once across the set — a row silently missing
  // from a printed programme is the worst possible output bug.
  const covered = new Set<number>();
  for (const p of pages) for (let r = p.fromRow; r <= p.toRow; r++) covered.add(r);
  assert.equal(covered.size, 400);
  assert.equal(Math.min(...covered), 0);
  assert.equal(Math.max(...covered), 399);
});

test("every day appears exactly once across a tiled set", () => {
  const t = createTemplate("Wide");
  t.page.fitToPages = null;
  t.page.mmPerDay = 8;
  const pages = layoutPages({ ...base, rowCount: 5, template: t });
  const days = new Set<number>();
  for (const p of pages) for (let d = p.fromDay; d <= p.toDay; d++) days.add(d);
  assert.equal(days.size, base.totalDays, "no day is dropped between tiles");
});

test("page geometry leaves room for the title and the margins", () => {
  const t = createTemplate("Check");
  const [p] = layoutPages({ ...base, rowCount: 4, template: t });
  assert.equal(p.contentY, p.marginPx + base.titleHeightPx);
  assert.equal(p.contentWidth, p.widthPx - p.marginPx * 2);
  assert.ok(p.splitX > p.contentX && p.splitX < p.contentX + p.contentWidth);
});

test("splitRatio 0 gives a timeline-only page", () => {
  // §12.6 — the presentation case, where columns are noise.
  const t = createTemplate("Timeline only");
  t.page.splitRatio = 0;
  const [p] = layoutPages({ ...base, rowCount: 4, template: t });
  assert.equal(p.splitX, p.contentX, "the grid has no width at all");
});

test("the caption carries match-line information only when tiled", () => {
  const t = createTemplate("Single");
  const [one] = layoutPages({ ...base, rowCount: 4, template: t });
  assert.equal(pageCaption(one, "2026-03-02"), "Page 1 of 1");

  t.page.fitToPages = null;
  t.page.mmPerDay = 8;
  const many = layoutPages({ ...base, rowCount: 4, template: t });
  const caption = pageCaption(many[0], "2026-03-02");
  assert.match(caption, /Page 1 of \d+/);
  assert.match(caption, /rows 1–4/);
  assert.match(caption, /2026-03-02/);
});

// ---------------------------------------------------------------------------
// Rows of differing height — §3.5's uncapped `barHeight`
// ---------------------------------------------------------------------------

test("with no per-row heights, pagination is exactly the division it always was", () => {
  // ⚠ The compatibility control. Every existing template plots rows of one
  // height, and this is the assertion that says so — if it moves, every page
  // break in every saved template moved with it.
  const t = createTemplate("Uniform");
  t.page.fitToPages = 1;
  const pages = layoutPages({ ...base, rowCount: 40, template: t });
  const perPage = pages[0].toRow - pages[0].fromRow + 1;
  assert.ok(perPage > 1);
  for (const p of pages.slice(0, -1)) {
    assert.equal(p.toRow - p.fromRow + 1, perPage, "every full page holds the same count");
  }
  assert.equal(pages[pages.length - 1].toRow, 39, "and the last row is on the last page");
});

test("a page holds fewer rows when the rows are taller", () => {
  // §3.5's bar height is a FRACTION and is uncapped, so a bar above 1 grows its
  // own row — on a page that means how many rows fit is data, not a division.
  const t = createTemplate("Tall");
  t.page.fitToPages = 1;
  // ⚠ Enough rows to actually FILL a page. My first version used 40, which fit
  // on one page either way, so "half as many rows fit" was being measured
  // against a page that was never full — the assertion could only ever have
  // described the row count I passed in.
  const n = 200;
  const uniform = layoutPages({ ...base, rowCount: n, template: t });
  const doubled = layoutPages({
    ...base,
    rowCount: n,
    template: t,
    rowHeights: new Array(n).fill(base.rowHeightPx * 2),
  });
  assert.ok(doubled.length > uniform.length, "twice-tall rows must need more pages");
  const first = doubled[0].toRow - doubled[0].fromRow + 1;
  const wasFirst = uniform[0].toRow - uniform[0].fromRow + 1;
  assert.ok(first <= Math.ceil(wasFirst / 2) + 1, "roughly half as many rows fit");
});

test("⚠ every row lands on exactly one page, whatever its height", () => {
  // Invariant 8 in its most literal form: a row that fell between two page
  // bands would be missing from the deliverable with nothing to say so, and a
  // row on two pages would be printed twice.
  const t = createTemplate("Mixed");
  t.page.fitToPages = 1;
  // A deliberately awkward mix — one row taller than the others by 4x.
  const heights = Array.from({ length: 37 }, (_, i) => (i === 12 ? 96 : i % 3 === 0 ? 36 : 24));
  const pages = layoutPages({ ...base, rowCount: 37, template: t, rowHeights: heights });
  const rowPages = pages.filter((p) => p.fromDay === 0);
  const seen: number[] = [];
  for (const p of rowPages) for (let r = p.fromRow; r <= p.toRow; r++) seen.push(r);
  assert.deepEqual(seen, Array.from({ length: 37 }, (_, i) => i), "rows must tile the range exactly once");
});

test("⚠ a row taller than the whole page still gets a page", () => {
  // Zero rows per page would loop forever, and dropping the row would lose it
  // silently. One row per page is the only honest answer.
  const t = createTemplate("Huge");
  t.page.fitToPages = 1;
  const pages = layoutPages({
    ...base,
    rowCount: 3,
    template: t,
    rowHeights: [99_999, 99_999, 99_999],
  });
  const rowPages = pages.filter((p) => p.fromDay === 0);
  assert.equal(rowPages.length, 3);
  for (const p of rowPages) assert.equal(p.fromRow, p.toRow);
});

/* --- §12.6's bleed and safe area ------------------------------------------ */

test("§12.6 — bleed grows the SHEET, not the page, and the trim keeps its size", () => {
  const t = createTemplate("bleed");
  const plain = layoutPages({ ...base, template: t })[0];
  t.page.bleed = 3;
  const bled = layoutPages({ ...base, template: t })[0];

  const px = (mm: number) => Math.round((mm / 25.4) * t.page.dpi);
  assert.equal(bled.widthPx, plain.widthPx + px(3) * 2, "the sheet did not grow by the bleed");
  assert.equal(bled.heightPx, plain.heightPx + px(3) * 2);
  assert.equal(bled.bleedPx, px(3));
  // ⚠ The finished page is unchanged — bleed adds sheet, it does not take content.
  assert.equal(bled.contentWidth, plain.contentWidth, "the content box shrank; bleed is not a margin");
  assert.equal(bled.contentX, plain.contentX + px(3), "content did not move to the trim box");
});

test("⚠ the safe area is a CONSTRAINT: the larger of the two wins", () => {
  const t = createTemplate("safe");
  t.page.margin = 12;
  const plain = layoutPages({ ...base, template: t })[0];

  // Inside the margin, so it asks for nothing the layout was not already doing.
  t.page.safeArea = 5;
  assert.equal(layoutPages({ ...base, template: t })[0].contentWidth, plain.contentWidth);

  // Outside it, and the printer's requirement wins over the layout's preference.
  t.page.safeArea = 20;
  const safe = layoutPages({ ...base, template: t })[0];
  assert.ok(safe.contentWidth < plain.contentWidth, "a safe area past the margin did not push content in");
  assert.equal(safe.marginPx, Math.round((20 / 25.4) * t.page.dpi));
});

test("bleed and the safe area both default to nothing", () => {
  // ⚠ The control for every assertion above, and for every plot that existed
  // before this: an untrimmed A3 must be exactly what it was.
  const t = createTemplate("default");
  assert.equal(t.page.bleed, 0);
  assert.equal(t.page.safeArea, 0);
  assert.equal(layoutPages({ ...base, template: t })[0].bleedPx, 0);
});

test("⚠⚠ an EMPTY programme still produces one page, with an empty row slice", () => {
  /**
   * ⛔ `rowBands` guards `rowCount <= 0`, and the guard's own comment states the
   * contract it preserves: *"one page whose row slice is empty"*. Weakened to
   * `< 0` the guard stops firing at zero, `while (from < rowCount)` never runs,
   * and `rowBands` returns NO BANDS — so the page loop iterates zero times and
   * `layoutPages` hands back **no pages at all**. A new or fully filtered sheet
   * would export a document with nothing in it, not even a titled blank sheet.
   */
  const t = createTemplate("Empty");
  const pages = layoutPages({ ...base, rowCount: 0, template: t });
  assert.deepEqual(
    pages.map((p) => ({ fromRow: p.fromRow, toRow: p.toRow })),
    [{ fromRow: 0, toRow: -1 }],
    "an empty sheet did not produce exactly one page holding no rows",
  );
});
