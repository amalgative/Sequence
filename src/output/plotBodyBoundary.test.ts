/**
 * §12's PAGE CLIP — the last row that exactly fills the body.
 *
 * ⚠⚠ **The survivor record called this unreachable, and it is not.** The note
 * read: *"needs rowHeightPx to divide bodyHeight exactly, and neither is settable
 * from a template"*. Neither is settable **directly** — but `page.margin`,
 * `page.dpi` and `type.cell` between them move `bodyHeight` and the row pitch
 * independently, and a short sweep of 324 template configurations found **five**
 * that land the division exactly. The one below is the smallest: a single page,
 * a 16px row pitch, and a body whose last row ends precisely on its bottom edge.
 *
 * ⛔⛔ **THE DEFECT IS A ROW THAT SILENTLY DOES NOT PRINT.** `plotPage` clips with
 * `if (y + rowH > bodyY + bodyH) return;`. Weaken it to `>=` and the row whose
 * bottom edge coincides with the body's bottom edge is skipped — the grid line
 * under it is still drawn, the row is still counted in the pagination, and its
 * cells simply are not there. Measured: **383 ops become 377**, losing
 * `Filler 23` and its four cell values. A page that is one row short, with no
 * gap to see and nothing to say so.
 *
 * ⚠⚠ **THIS FIXTURE SITS ON A KNIFE EDGE, AND THE FIRST TEST BELOW IS WHAT SAYS
 * SO.** If a default page size, dpi or font metric ever moves, the rows stop
 * dividing the body exactly, `>` and `>=` agree again, and every assertion here
 * passes while proving nothing. So the geometry is asserted FIRST and by itself:
 * when it fails, the fixture has drifted off the boundary and must be re-derived
 * rather than adjusted.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createTemplate, type OutputTemplate } from "./template";
import { createRow, demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import { plot, rowsFor } from "./plot";
import type { DrawOp, PlottedPage } from "./draw";

/** The measured boundary configuration — see the header. */
function boundaryTemplate(): OutputTemplate {
  const t = createTemplate("Boundary");
  t.page = { ...t.page, sizeId: "a4", orientation: "landscape", margin: 16, dpi: 96 };
  t.type = { ...t.type, cell: 6 };
  return t;
}

/** `demoSheet()` plus enough filler that the rows reach the foot of the page. */
function tallSheet() {
  const base = demoSheet();
  const nameCol = base.columns[0].id;
  const rows = [...base.rows];
  for (let i = 0; i < 24; i++) rows.push(createRow({ [nameCol]: `Filler ${i}` }));
  return { ...base, rows };
}

function page(): PlottedPage {
  const sheet = tallSheet();
  const result = scheduleSheet(sheet)!;
  const out = plot({ template: boundaryTemplate(), sheet, result, dataDate: "2026-01-12" });
  assert.equal(out.pages.length, 1, "the fixture must be ONE page — a spill changes which row is last");
  return out.pages[0];
}

const textsOf = (p: PlottedPage) =>
  p.ops.filter((o): o is Extract<DrawOp, { op: "text" }> => o.op === "text").map((o) => String(o.text));

/** The horizontal rules between rows — their spacing IS the row pitch. */
function rowRuleYs(p: PlottedPage): number[] {
  const ys = p.ops
    .filter((o): o is Extract<DrawOp, { op: "line" }> => o.op === "line")
    .filter((o) => Math.round(o.y1) === Math.round(o.y2))
    .map((o) => Math.round(o.y1));
  return [...new Set(ys)].sort((a, b) => a - b);
}

test("⚠⚠ CONTROL — the rows divide the body EXACTLY, which is the only reason this file can fail", () => {
  // ⛔ If this fails, the fixture has drifted off the boundary. Do NOT relax it:
  // re-derive a configuration where the division is exact, or the guard below
  // becomes a test that passes under both readings of the comparison.
  const ys = rowRuleYs(page());
  assert.ok(ys.length > 4, "no row rules were drawn, so the geometry cannot be read");

  const tail = ys.slice(-4);
  const pitches = tail.slice(1).map((y, i) => y - tail[i]);
  assert.deepEqual(pitches, [16, 16, 16], `the row pitch is not the measured 16px — got ${pitches.join(",")}`);
  assert.equal(
    tail[tail.length - 1],
    678,
    "the last row rule is not at the measured body bottom — the fixture has left the boundary",
  );
});

test("⛔⛔ the last row that EXACTLY fills the body is PRINTED, not clipped away", () => {
  // ⚠ `Filler 23` is the row whose bottom edge coincides with the body's. Its
  // name and its cells are drawn by the row pass that the clip guards, so their
  // absence is the whole defect: a printed page one row short of the schedule it
  // claims to show.
  const texts = textsOf(page());
  assert.ok(
    texts.includes("Filler 23"),
    "the row sitting exactly on the body's bottom edge was clipped out of the page",
  );
});

/**
 * The vertical centre of the row that draws `name`, read from the row's OWN
 * label in the grid strip.
 *
 * ⚠⚠ **The grid strip's label, not the bar's.** `Filler 23` is drawn TWICE on
 * this page — once by the row/cell pass at the far left and once as the bar's
 * own label out in the timeline — and the two passes are guarded SEPARATELY.
 * The leftmost is the row pass's, which is the one that survives every mutant
 * the tests below aim at, so it is the anchor rather than a subject.
 * ⚠ `baseline: "middle"`, so `y` IS the row's centre and no pitch arithmetic is
 * needed to place it.
 */
function rowCentreOf(p: PlottedPage, name: string): number {
  const labels = p.ops
    .filter((o): o is Extract<DrawOp, { op: "text" }> => o.op === "text" && String(o.text) === name)
    .sort((a, b) => a.x - b.x);
  assert.ok(labels.length > 0, `no label for '${name}' at all — the row is not on this page`);
  return labels[0].y;
}

/**
 * Every drawn BAR body — a rect shorter than one row, wholly inside the band the
 * row rules span.
 *
 * ⚠ The height test is what separates a bar from everything else painted in the
 * body: a bar is `rowHeight × barFraction` tall and the page's other rects (the
 * sheet, the header bands, the legend swatches) are either taller than a row or
 * below the last rule.
 */
function barRects(p: PlottedPage): Extract<DrawOp, { op: "rect" }>[] {
  const rules = rowRuleYs(p);
  const top = rules[0];
  const bottom = rules[rules.length - 1];
  const pitch = bottom - rules[rules.length - 2];
  return p.ops
    .filter((o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect")
    .filter((o) => o.h < pitch && o.y >= top && o.y + o.h <= bottom);
}

/**
 * The same fixture with §12.8's progress line switched on and §12's LINKS
 * switched off.
 *
 * ⚠⚠ **Links off so that the only polyline on the page IS the progress line.**
 * The demo sheet's six finish-to-start links plot as elbow polylines, two of
 * which happen to start and end at the same x — so every structural way of
 * picking the progress line out of a mixed list is a guess. Switching links off
 * turns "which polyline is it" into an assertion (`exactly one`) instead.
 * ⚠ Neither flag touches row heights, so the boundary the header describes is
 * the same one; the pitch control above is what says so if that ever stops
 * being true.
 */
function progressPage(): PlottedPage {
  const t = boundaryTemplate();
  t.showProgressLine = true;
  t.showLinks = false;
  const sheet = tallSheet();
  const out = plot({ template: t, sheet, result: scheduleSheet(sheet)!, dataDate: "2026-01-12" });
  assert.equal(out.pages.length, 1, "the fixture must be ONE page — a spill changes which row is last");
  return out.pages[0];
}

test("⛔⛔ plot.ts:888 — the boundary row's BAR is drawn, not only its NAME", () => {
  /**
   * ⚠⚠ **THREE separate guards read `box.y + box.h > bodyY + bodyH` on this one
   * page** — the row/cell pass, the bar pass and the progress line — and the
   * test above only ever looked at TEXT. `Filler 23`'s name is drawn by the row
   * pass, so weakening the BAR pass's copy to `>=` leaves the name exactly where
   * it was and silently takes the bar, its outline and its label with it: a row
   * printed with a blank timeline, which reads as a task with no dates rather
   * than as a bug.
   */
  const p = page();
  const bars = barRects(p);
  // ⚠ Presence before position — `ys.length > 4`'s shape. If no bar is drawn
  // anywhere, "no bar on the last row" is true and says nothing.
  assert.ok(bars.length > 4, `only ${bars.length} bars were drawn at all — the page cannot answer which row has one`);

  const centre = rowCentreOf(p, "Filler 23");
  assert.ok(
    bars.some((b) => b.y < centre && b.y + b.h > centre),
    `'Filler 23' — the row whose bottom edge IS the body's — has its NAME but no BAR: the bar pass clipped the row away while the row pass kept it`,
  );
});

test("⛔⛔ plot.ts:2049 — the progress line has a VERTEX on the boundary row", () => {
  /**
   * ⚠ The third copy of the same guard. `progressLineOps` skips a row whose box
   * fails it, so weakening it to `>=` drops the boundary row's vertex and joins
   * its neighbour straight to the line's foot — a progress line that quietly
   * stops reporting the last row on every page it fills exactly.
   */
  const p = progressPage();
  const polys = p.ops.filter((o): o is Extract<DrawOp, { op: "polyline" }> => o.op === "polyline");
  // ⚠ Presence before position, and identity at the same time: with links off
  // the progress line is the ONLY polyline, so `polys[0]` needs no guessing.
  assert.equal(polys.length, 1, `expected exactly one polyline (the progress line) — got ${polys.length}`);

  const centre = rowCentreOf(p, "Filler 23");
  assert.ok(
    polys[0].points.some(([, y]) => Math.abs(y - centre) < 0.001),
    `the progress line has no vertex at y=${centre}, the centre of 'Filler 23' — the row that exactly fills the body was dropped from the line (vertices at ${polys[0].points.map(([, y]) => y).join(", ")})`,
  );
});

test("⚠ the clip is REAL — a row past the bottom moves to the NEXT page, not out of existence", () => {
  // ⚠ Not a control for the clip's own mutant: `>` and `>=` differ ONLY on the
  // equality case, so a row strictly past the bottom is dropped under both. It is
  // a KNOWN NEGATIVE — a clip deleted altogether would pass the guard above while
  // running §12's rows off the bottom margin.
  const sheet = tallSheet();
  const nameCol = sheet.columns[0].id;
  const overflowing = { ...sheet, rows: [...sheet.rows, createRow({ [nameCol]: "Over the edge" })] };
  const result = scheduleSheet(overflowing)!;
  const out = plot({ template: boundaryTemplate(), sheet: overflowing, result, dataDate: "2026-01-12" });

  assert.ok(
    !textsOf(out.pages[0]).includes("Over the edge"),
    "a row past the body's bottom was drawn on the first page anyway — the clip is gone",
  );
  // ⛔⛔ And it is CARRIED rather than lost. Until 2026-09-02 it was neither: the
  // paginator packed it onto page one, the renderer clipped it, and it appeared
  // on no page at all. See the regression guard below.
  assert.ok(
    out.pages.some((p) => textsOf(p).includes("Over the edge")),
    "the clipped row reached no page at all — it was dropped from the document",
  );
});

// ---------------------------------------------------------------------------
// §12's PAGINATOR AND ITS RENDERER MUST AGREE ABOUT THE BODY — the defect this
// file was written on top of.
//
// ⛔⛔ `layoutPages` packed rows into `contentHeight - headerHeightPx` while
// `plotPage` clipped them at `contentHeight - header - legend - footer`. The
// paginator therefore assigned each page MORE ROWS THAN THE RENDERER WOULD DRAW;
// the renderer rightly refused to draw into the legend band — `plotPage`
// positions the legend at `bodyY + bodyH` exactly — and because the next band
// began after them, **those rows appeared on NO PAGE**.
// ⚠⚠ `footerHeight` is derived from the footnote type size and is never zero, so
// this reached every template long enough to paginate, not some exotic one.
// ⛔ Measured before the fix: 33 rows lost ONE, 35 lost THREE, and 37 rows across
// THREE pages still lost three. No gap, no error, nothing on the page to say so
// — precisely what `layout.ts`'s own `rowBands` docblock calls out as breaking
// invariant 8.
// ---------------------------------------------------------------------------

test("⛔⛔ EVERY row reaches SOME page — the paginator and the renderer agree about the body", () => {
  // ⚠ Swept across row counts either side of a page boundary rather than tested
  // at one: the loss was invisible at 32 rows and three rows deep at 35, so a
  // single count is as likely to sit in the gap as in the defect.
  const base = demoSheet();
  const nameCol = base.columns[0].id;

  for (const extra of [0, 1, 2, 3, 5, 10]) {
    const rows = [...base.rows];
    for (let i = 0; i < 24 + extra; i++) rows.push(createRow({ [nameCol]: `R${String(i).padStart(2, "0")}` }));
    const sheet = { ...base, rows };
    const out = plot({
      template: boundaryTemplate(),
      sheet,
      result: scheduleSheet(sheet)!,
      dataDate: "2026-01-12",
    });

    const drawn = new Set(out.pages.flatMap(textsOf));
    const arranged = rowsFor(boundaryTemplate(), sheet)
      .map((r) => String(r.row.cells[nameCol] ?? ""))
      .filter(Boolean);
    const missing = arranged.filter((n) => !drawn.has(n));

    assert.ok(arranged.length > 24, `control: the fixture must have rows to lose (extra=${extra})`);
    assert.deepEqual(
      missing,
      [],
      `${missing.length} of ${arranged.length} rows reached no page at all with extra=${extra}: ${missing.join(", ")}`,
    );
  }
});
