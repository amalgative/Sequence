import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, createRow, createScheduleSheet, demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import {
  createTemplate,
  parseHex,
  shippedTemplates,
  PAGE_SIZES,
  type OutputTemplate,
} from "./template";
import { fitDate, plot, ptToPx, rowsFor } from "./plot";
import { progressLine } from "../engine/progressLine";
import { FormatRuleSchema } from "../model/formatting";
import { estimateTextWidth } from "./draw";
import type { DrawOp, PlottedPage, TextOp } from "./draw";
import { tileGrid } from "./indexSheet";
import { AnnotationSchema } from "./annotation";
import { layoutPages } from "./layout";
import { fromDayIndex } from "../model/dates";

const sheet = demoSheet();
const result = scheduleSheet(sheet)!;

function plotWith(mutate: (t: OutputTemplate) => void, name = "Test"): ReturnType<typeof plot> {
  const t = createTemplate(name);
  mutate(t);
  return plot({ template: t, sheet, result, dataDate: "2026-01-12" });
}

const texts = (page: PlottedPage): TextOp[] =>
  page.ops.filter((o): o is TextOp => o.op === "text");
const textOf = (page: PlottedPage): string => texts(page).map((t) => t.text).join("\n");
const kinds = (page: PlottedPage): Set<DrawOp["op"]> => new Set(page.ops.map((o) => o.op));

test("the demo programme actually schedules — the fixture this file rests on", () => {
  assert.ok(result, "no schedule result; every assertion below would be vacuous");
  assert.deepEqual(result.cycles, []);
  assert.ok(result.tasks.size > 0);
});

test("a plot produces pages, and every page carries its own geometry", () => {
  const out = plotWith(() => {});
  assert.ok(out.pages.length >= 1);
  for (const p of out.pages) {
    assert.ok(p.ops.length > 0, "a page with no ops is a blank sheet of paper");
    assert.ok(p.widthPx > 0 && p.heightPx > 0);
    assert.ok(p.widthMm > 0 && p.heightMm > 0, "physical size is what makes an A3 print as an A3");
    assert.equal(p.total, out.pages.length);
  }
  assert.deepEqual(
    out.pages.map((p) => p.index),
    out.pages.map((_, i) => i + 1),
  );
});

test("type sizes are POINTS, so raising the DPI sharpens rather than shrinks", () => {
  // The same trap as mmPerDay. If a 9pt column were 9 *pixels*, a 300dpi plot
  // would fit twice as much text on the same physical sheet.
  const at150 = plotWith((t) => (t.page.dpi = 150));
  const at300 = plotWith((t) => (t.page.dpi = 300));
  const size150 = texts(at150.pages[0])[0].size;
  const size300 = texts(at300.pages[0])[0].size;
  assert.ok(Math.abs(size300 / size150 - 2) < 0.01, "twice the DPI is twice the pixels for the same point size");
  assert.equal(Math.round(ptToPx(9, 150)), 19);
  assert.equal(Math.round(ptToPx(9, 300)), 38);
});

/** Every drawn op's bounding box, for the on-page assertions. */
function bounds(op: DrawOp): { xs: number[]; ys: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  if (op.op === "rect") xs.push(op.x, op.x + op.w), ys.push(op.y, op.y + op.h);
  else if (op.op === "line") xs.push(op.x1, op.x2), ys.push(op.y1, op.y2);
  else if (op.op === "circle") xs.push(op.cx - op.r, op.cx + op.r), ys.push(op.cy - op.r, op.cy + op.r);
  else if (op.op === "polygon" || op.op === "polyline") {
    for (const [x, y] of op.points) xs.push(x), ys.push(y);
  } else xs.push(op.x), ys.push(op.y);
  return { xs, ys };
}

test("every op stays on the page — TILED, where it actually went wrong", () => {
  // ⚠ This is the case the single-page version of this test missed for a whole
  // session. On a tiled plot every page was drawing the WHOLE programme, so bars
  // belonging to other tiles ran off the sheet — x=3533 on a 2480px A3. SVG's
  // viewport hid it in the preview while the display list, which is what a PDF
  // backend consumes, carried geometry a metre past the page edge.
  const out = plotWith((t) => {
    t.page.fitToPages = null;
    t.page.mmPerDay = 14; // forces the demo programme across several A3 sheets
  });
  assert.ok(out.pages.length > 1, "the fixture must actually tile, or this proves nothing");
  for (const p of out.pages) {
    for (const op of p.ops) {
      const { xs, ys } = bounds(op);
      assert.ok(Math.min(...xs) >= -1, `${op.op} starts left of the page at ${Math.min(...xs)}`);
      assert.ok(Math.max(...xs) <= p.widthPx + 1, `${op.op} runs ${Math.max(...xs) - p.widthPx}px off the right edge`);
      assert.ok(Math.min(...ys) >= -1, `${op.op} starts above the page`);
      assert.ok(Math.max(...ys) <= p.heightPx + 1, `${op.op} runs off the bottom`);
    }
  }
});

test("a tile draws only its own share of a bar that spans several", () => {
  // The summary spans the whole programme, so it appears on every tile — each
  // time truncated at that tile's edge, never at its true length.
  const out = plotWith((t) => {
    t.page.fitToPages = null;
    t.page.mmPerDay = 14;
  });
  const widest = out.pages.map((p) =>
    Math.max(0, ...p.ops.filter((o) => o.op === "rect").map((o) => (o as { w: number }).w)),
  );
  for (const [i, w] of widest.entries()) {
    assert.ok(w <= out.pages[i].widthPx + 1, "no single rect is wider than the page it is on");
  }
});

test("every op stays on the page", () => {
  // A bar drawn at negative x or past the sheet edge is invisible in the PDF and
  // there is nothing on the page to hint that it was dropped.
  const out = plotWith((t) => {
    t.page.fitToPages = 1;
  });
  for (const p of out.pages) {
    for (const op of p.ops) {
      const xs: number[] = [];
      const ys: number[] = [];
      if (op.op === "rect") xs.push(op.x, op.x + op.w), ys.push(op.y, op.y + op.h);
      else if (op.op === "line") xs.push(op.x1, op.x2), ys.push(op.y1, op.y2);
      else if (op.op === "circle") xs.push(op.cx - op.r, op.cx + op.r), ys.push(op.cy - op.r, op.cy + op.r);
      else if (op.op === "polygon" || op.op === "polyline") {
        for (const [x, y] of op.points) xs.push(x), ys.push(y);
      } else xs.push(op.x), ys.push(op.y);
      const slack = 1;
      assert.ok(Math.min(...xs) >= -slack, `${op.op} starts left of the page at ${Math.min(...xs)}`);
      assert.ok(Math.max(...xs) <= p.widthPx + slack, `${op.op} runs off the right edge`);
      assert.ok(Math.min(...ys) >= -slack, `${op.op} starts above the page`);
      assert.ok(Math.max(...ys) <= p.heightPx + slack, `${op.op} runs off the bottom`);
    }
  }
});

test("the template's own filter changes what is printed, and reports what it dropped", () => {
  // §12.5 — one sheet, many artifacts. And invariant 8: no silent truncation.
  const all = plotWith(() => {});
  const some = plotWith((t) => (t.search = "Rebar"));
  assert.ok(some.rowCount < all.rowCount, "the filter removed rows");
  assert.equal(some.rowsFiltered, sheet.rows.length - some.rowCount);
  assert.match(textOf(some.pages[0]), /Rebar/);
});

test("a template cannot write to the sheet (§12.5)", () => {
  const before = JSON.stringify(sheet);
  plotWith((t) => {
    t.search = "Pour";
    t.page.collapseToLevel = 1;
  });
  assert.equal(JSON.stringify(sheet), before, "plotting mutated the programme it was drawing");
});

test("collapse-to-level N shows outline depths 0…N-1", () => {
  // §12.6 — "a client sees twelve summary bars of the same programme the site
  // sees four hundred rows of". Level 1 is the top level ALONE, which is what
  // every scheduler already means by "outline level 1".
  const deep = rowsFor(createTemplate("All"), sheet);
  assert.ok(deep.some((r) => r.depth > 0), "the demo sheet must have depth to collapse");

  const t = createTemplate("Summary");
  t.page.collapseToLevel = 1;
  const shallow = rowsFor(t, sheet);
  assert.ok(shallow.length < deep.length);
  assert.ok(shallow.every((r) => r.depth === 0), "level 1 leaves nothing below the top level");

  t.page.collapseToLevel = 2;
  const twoDeep = rowsFor(t, sheet);
  assert.ok(twoDeep.length > shallow.length, "level 2 shows more than level 1");
  assert.ok(twoDeep.every((r) => r.depth <= 1));
});

test("dates come from the ENGINE, never from the authored cells (A5)", () => {
  // ⚠ **The ratio was 0.6 and became 0.75 on 2026-08-21**, when §4.6's Scheduling
  // column stopped shipping hidden and the grid half gained a column. This test's
  // subject is PROVENANCE — that the printed date is the engine's, not the cell's
  // — and at 0.6 the date now truncates to "2026-01…", so the assertion would be
  // measuring column width instead of where the value came from.
  //
  // ⚠⚠ **Widened knowing that truncation is PRE-EXISTING and width-driven, not a
  // regression**: a worktree at the previous HEAD truncates identically at 0.5
  // and 0.4. The extra column moved the threshold by about one column; it did not
  // introduce the behaviour. That control is why this is a fixture change rather
  // than a defect being papered over — see HANDOFF.md's entry on plotted dates.
  const t = createTemplate("Dates");
  t.page.splitRatio = 0.75;
  const out = plot({ template: t, sheet, result });
  const printed = textOf(out.pages[0]);
  const excavate = [...result.tasks.values()].find((r) => r.role === "task")!;
  assert.ok(printed.includes(excavate.start), "a computed start must appear on the plot");
});

test("splitRatio 0 draws no grid at all — the presentation case", () => {
  const withGrid = plotWith((t) => (t.page.splitRatio = 0.5));
  const timelineOnly = plotWith((t) => (t.page.splitRatio = 0));
  const names = (o: ReturnType<typeof plot>) =>
    textOf(o.pages[0]).includes("Task name");
  assert.equal(names(withGrid), true);
  assert.equal(names(timelineOnly), false, "a column header on a timeline-only page is a bug");
});

test("the title block records data date, template and producer (§12.11)", () => {
  const t = createTemplate("Monthly");
  t.showTitleBlock = true;
  t.title = "Ground floor programme";
  const out = plot({
    template: t,
    sheet,
    result,
    dataDate: "2026-01-12",
    producedBy: "D. Ellis",
    snapshotName: "Feb pack",
    templateVersion: "3",
  });
  const printed = textOf(out.pages[0]);
  assert.match(printed, /Ground floor programme/);
  assert.match(printed, /2026-01-12/);
  assert.match(printed, /Feb pack/);
  assert.match(printed, /D\. Ellis/);
  assert.match(printed, /Monthly/);
});

test("an unbound output says 'Live data' rather than pretending to a snapshot", () => {
  // §12.11 — "an unbound output that silently restates itself is worse than no
  // output". The page must admit which it is.
  const out = plotWith((t) => (t.showTitleBlock = true));
  assert.match(textOf(out.pages[0]), /Live data/);
});

test("the legend is generated from what is actually on the page (§12.9)", () => {
  const out = plotWith((t) => {
    t.showLegend = true;
    t.page.splitRatio = 0.3;
  });
  const printed = textOf(out.pages[0]);
  assert.match(printed, /Summary/, "the demo sheet has a summary row, so the legend must say so");
  assert.match(printed, /Task/);
  // Nothing is baselined here, so the legend must NOT claim a baseline.
  assert.doesNotMatch(printed, /Baseline:/);
});

test("a legend entry appears only when its style is used", () => {
  const out = plotWith((t) => {
    t.showLegend = true;
    t.search = "Cure"; // a single task, no milestone
  });
  const printed = textOf(out.pages[0]);
  assert.doesNotMatch(printed, /Milestone/, "a legend listing shapes that are not drawn is wrong");
});

test("logic cycles are shouted about on the plot, not swallowed", () => {
  // A programme with a cycle has meaningless dates. Printing it silently is the
  // one thing an output must never do.
  const broken = structuredClone(sheet);
  const predCol = broken.columns.find((c) => c.system === "predecessors")!;
  const [a, b] = broken.rows.filter((r) => r.parentId);
  a.cells[predCol.id] = [`${b.id}:FS:0`];
  b.cells[predCol.id] = [`${a.id}:FS:0`];
  const cyclic = scheduleSheet(broken)!;
  assert.ok(cyclic.cycles.length > 0, "the fixture must actually contain a cycle");
  const t = createTemplate("Broken");
  t.showLegend = true;
  const out = plot({ template: t, sheet: broken, result: cyclic });
  assert.match(textOf(out.pages[0]), /cycle/i);
});

test("a curtain greys OUTSIDE the window and a highlight greys inside it", () => {
  const base = { template: createTemplate("Emph"), sheet, result };
  const curtain = structuredClone(base.template);
  curtain.curtain = { from: "2026-01-12", to: "2026-01-16", mode: "curtain" };
  const highlight = structuredClone(base.template);
  highlight.curtain = { from: "2026-01-12", to: "2026-01-16", mode: "highlight" };

  const washes = (t: OutputTemplate) =>
    plot({ template: t, sheet, result }).pages[0].ops.filter(
      (o) => o.op === "rect" && o.opacity === 0.68,
    );
  const c = washes(curtain);
  const h = washes(highlight);
  assert.ok(c.length >= 1, "a curtain must wash something");
  assert.equal(h.length, 1, "a highlight washes exactly the window");
  // The two are complements: the highlight's wash sits between the curtain's.
  const hRect = h[0] as Extract<DrawOp, { op: "rect" }>;
  for (const op of c) {
    const r = op as Extract<DrawOp, { op: "rect" }>;
    const overlap = Math.min(r.x + r.w, hRect.x + hRect.w) - Math.max(r.x, hRect.x);
    assert.ok(overlap <= 1, "curtain and highlight must not grey the same pixels");
  }
});

test("the two shipped families really do produce different artifacts (§12.12)", () => {
  const [report, deck] = shippedTemplates();
  const r = plot({ template: report, sheet, result, dataDate: "2026-01-12" });
  const d = plot({ template: deck, sheet, result, dataDate: "2026-01-12" });
  assert.ok(r.pages[0].widthMm > d.pages[0].widthMm, "A3 landscape is wider than a 16:9 slide");
  // The deck has no columns to speak of, no legend and no links.
  assert.ok(kinds(d.pages[0]).size > 0);
  assert.match(textOf(r.pages[0]), /Task name/);
  assert.ok(!textOf(d.pages[0]).includes("Baseline:"));
});

test("a baseline is drawn only for rows the baseline actually covered (§5.1)", () => {
  // "An unbaselined row is not zero variance." Drawing a baseline bar at the
  // live dates for an uncovered row would show it as perfectly on plan.
  const covered = [...result.tasks.keys()][1];
  const t = createTemplate("Baselined");
  t.showBaseline = true;
  t.bar.baseline = "behind";
  const withBaseline = plot({
    template: t,
    sheet,
    result,
    baseline: {
      id: "bl_1",
      name: "Rev A",
      takenAt: "2026-01-05T00:00:00Z",
      takenBy: "",
      partial: true,
      rows: { [covered]: { start: "2026-01-05", finish: "2026-01-09", durationDays: 5, cost: null } },
    },
  });
  const ghosts = withBaseline.pages[0].ops.filter((o) => o.op === "rect" && o.opacity === 0.35);
  assert.equal(ghosts.length, 1, "exactly the one covered row gets a baseline bar");
});

test("plotting twice gives byte-identical output", () => {
  // Determinism is what makes "re-run last month's template" a real claim.
  const once = JSON.stringify(plotWith(() => {}).pages);
  const twice = JSON.stringify(plotWith(() => {}).pages);
  assert.equal(once, twice);
});

test("predecessors print as row NUMBERS, never stored ids (invariant 7)", () => {
  // Found by driving the app: the plot printed "row_abf1644…" in the
  // Predecessors column. That is unreadable AND it puts an internal identifier
  // on a client's desk. The grid had always formatted it; the plot had not.
  const t = createTemplate("Logic");
  t.page.splitRatio = 0.7;
  const printed = textOf(plot({ template: t, sheet, result }).pages[0]);
  assert.doesNotMatch(printed, /row_[0-9a-f]/, "a stored row id reached the page");
  // The demo chain is linear, so row 3 depends on row 2, and so on.
  assert.match(printed, /(^|\n)\d+(\n|$)/, "row numbers appear instead");
});

test("a summary row is FITTED at the size it is DRAWN at", () => {
  // Found by driving the app: summary cells are drawn at `summaryRow` (9pt,
  // bold) but were fitted against the `cell` budget (8pt), so the summary's
  // Start and Finish ran together as "2026-01-052026-02-03".
  const t = createTemplate("Summary sizing");
  t.page.splitRatio = 0.5;
  t.type.cell = 6;
  t.type.summaryRow = 14; // an exaggerated gap, so the bug is unmissable
  t.type.summaryBold = true;
  for (const p of plot({ template: t, sheet, result }).pages) {
    for (const txt of texts(p)) {
      if (txt.maxWidth === undefined) continue;
      assert.ok(
        txt.text.length * txt.size * 0.54 <= txt.maxWidth + 0.01,
        `"${txt.text}" drawn at ${txt.size}px overflows the ${txt.maxWidth}px box it was fitted for`,
      );
    }
  }
});

/**
 * ⚠⚠ **TWO ROWS, TWO LINES, AND THEY ARE NOT ONE JOB.** `drawnBold`
 * (`plot.ts:1333`) decides how a cell is MEASURED; the op's `weight`
 * (`plot.ts:1370`) decides how it is DRAWN. They carry the same expression, and
 * the test above sets `summaryBold = true` — where `isSummary && summaryBold`
 * and `isSummary || summaryBold` agree, so neither is observable through it.
 *
 * ⛔⛔ **AND THE MEASUREMENT ONE IS INVISIBLE TO THE DEFAULT MEASURER.**
 * `estimateTextWidth` takes no `bold` argument at all, so under the estimator
 * `drawnBold` changes NOTHING that reaches the page and no fixture built on it
 * can ever discriminate — the mutant and the original emit identical ops. It
 * needs a measurer whose bold arm is genuinely wider, which is the case the
 * parameter exists for and the one the app supplies. Measured 2026-09-08.
 *
 * ⚠ **`summaryBold: false` is the discriminating setting**, and the ONLY one:
 * `isSummary && false` is false where `isSummary || false` is TRUE. At the
 * schema's default of `true` both readings agree.
 */
test("⚠⚠ §12.7 — a summary cell under `summaryBold: false` is DRAWN regular AND MEASURED regular", () => {
  const summaryName = String(sheet.rows[0].cells[sheet.columns[0].id]);
  assert.equal(
    result.tasks.get(sheet.rows[0].id)?.role,
    "summary",
    "the control — row 0 is not a summary, so this fixture never reaches `isSummary`",
  );

  /** A measurer whose BOLD arm is wider. The estimator's is not — that is the point. */
  const boldSensitive = (text: string, size: number, bold?: boolean) =>
    text.length * size * (bold ? 1.6 : 0.54);
  /** The summary's GRID CELL: leftmost run that is the name, whole or ellipsised. */
  const cellOf = (out: ReturnType<typeof plot>) =>
    allOps(out)
      .filter(
        (o): o is TextOp =>
          o.op === "text" && o.text.length > 2 && summaryName.startsWith(o.text.replace(/…$/, "")),
      )
      .sort((a, b) => a.x - b.x)[0];

  const plain = createTemplate("SummaryRegular");
  plain.page.splitRatio = 0.5;
  plain.type.summaryBold = false;
  const cell = cellOf(plot({ template: plain, sheet, result, measure: boldSensitive }));
  assert.ok(cell, "the control — the summary row's grid cell was not drawn at all");

  // `plot.ts:1370` — the WEIGHT the op carries.
  assert.equal(
    cell.weight,
    400,
    `summaryBold is OFF and the summary cell was still drawn at weight ${cell.weight}`,
  );

  // `plot.ts:1333` — the width it was FITTED against. Measured bold, this name
  // does not fit its column and comes back ellipsised.
  assert.equal(
    cell.text,
    summaryName,
    `the summary cell was FITTED as bold — "${cell.text}" against "${summaryName}"`,
  );

  /**
   * ⛔ **THE CONTROL THAT THE BOLD ARM ACTUALLY BITES.** Without it the text
   * assertion above is vacuous: if bold measurement never truncated this name,
   * it would pass whatever `drawnBold` did. Turning `summaryBold` ON must
   * truncate the same cell — and must also move its weight.
   */
  const boldT = createTemplate("SummaryBold");
  boldT.page.splitRatio = 0.5;
  boldT.type.summaryBold = true;
  const boldCell = cellOf(plot({ template: boldT, sheet, result, measure: boldSensitive }));
  assert.ok(
    boldCell.text.length < summaryName.length,
    `the control — a BOLD-measured summary cell did not truncate ("${boldCell.text}"), so the fitting assertion above cannot see \`drawnBold\``,
  );
  assert.equal(boldCell.weight, 600, "the control — summaryBold ON never reached the op's weight");
});

test("a 16:9 landscape slide is WIDE — page sizes are stored portrait", () => {
  // Found by driving the app: the deck plotted 143×254mm, i.e. portrait. The
  // slide entries had been typed the way a slide is quoted (254×143), but
  // `PageSize` is documented portrait and `pagePx` swaps for landscape — so the
  // one size that exists to drop into a deck came out the wrong way round.
  const [, deck] = shippedTemplates();
  const [page] = plot({ template: deck, sheet, result }).pages;
  assert.ok(page.widthMm > page.heightMm, "a landscape slide must be wider than it is tall");
  assert.equal(page.widthMm, 254);
  assert.equal(page.heightMm, 143);
  assert.ok(Math.abs(page.widthMm / page.heightMm - 16 / 9) < 0.02, "and it must actually be 16:9");
});

test("every page size is stored portrait", () => {
  for (const size of PAGE_SIZES) {
    assert.ok(
      size.height >= size.width,
      `${size.id} is stored landscape (${size.width}×${size.height}); the field is portrait`,
    );
  }
});

test("the deck prints one column, not eight squeezed ones (§12.12)", () => {
  const [, deck] = shippedTemplates();
  const printed = textOf(plot({ template: deck, sheet, result }).pages[0]);
  assert.match(printed, /Task name/, "the name column survives");
  assert.doesNotMatch(printed, /Predecessors|Total float/, "the rest do not");
});

test("a malformed template date does not take the plot down", () => {
  // ⚠ Found by driving the app, and it was a blank page, not a bad drawing.
  // `toDayIndex` THROWS on anything that is not YYYY-MM-DD, and switching the
  // emphasis window on before choosing its dates handed it "". A template is
  // data (invariant 5) — it can be half-entered, hand-edited, or written by a
  // newer version — so the plotter degrades instead of throwing.
  for (const bad of ["", "not-a-date", "2026-13-45", "2026-02-30"]) {
    const t = createTemplate(`Bad ${bad}`);
    t.curtain = { from: bad, to: bad, mode: "curtain" };
    t.timescale.bands = [{ from: bad, to: bad, label: "Phase 1", color: "#eee", opacity: 1 }];
    const out = plot({ template: t, sheet, result, dataDate: bad, today: bad });
    assert.ok(out.pages.length >= 1, `plotting threw on ${JSON.stringify(bad)}`);
    assert.ok(out.pages[0].ops.length > 0, "the rest of the programme must still draw");
  }
});

test("a half-set emphasis window draws the programme and skips the wash", () => {
  const t = createTemplate("Half set");
  t.curtain = { from: "2026-01-12", to: "", mode: "curtain" };
  const out = plot({ template: t, sheet, result });
  const washes = out.pages[0].ops.filter((o) => o.op === "rect" && o.opacity === 0.68);
  assert.equal(washes.length, 0, "no window means no emphasis, not a partial one");
  assert.ok(out.pages[0].ops.length > 0);
});

test("hatched progress emits hatch lines INSIDE the completed part of the bar", () => {
  // The geometry of `hatchLines` is tested in draw.test.ts; what is tested here
  // is the wiring — that `progress: "hatch"` actually reaches it, and that the
  // hatching covers the done portion rather than the whole bar. The demo sheet
  // has no progress, so it is stated here rather than hoped for.
  const progressed = structuredClone(sheet);
  const pctCol = progressed.columns.find((c) => c.system === "percentCompleteDuration")!;
  const target = progressed.rows.find((r) => r.parentId)!;
  target.cells[pctCol.id] = 0.5; // ⚠ stored 0–1, displayed 0–100 (spec §2.1)
  const withProgress = scheduleSheet(progressed)!;
  // ~40 rather than 50: remaining is whole working days, so a 5-day task half
  // done leaves 3 and reports 2/5. What matters is that it is genuinely part
  // complete, so there is a done portion to hatch at all.
  const done = withProgress.tasks.get(target.id)!.percentCompleteDuration;
  assert.ok(done >= 40 && done <= 60, `fixture is ${done}% complete, expected roughly half`);

  const t = createTemplate("Hatched");
  t.bar.progress = "hatch";
  t.page.splitRatio = 0.2;
  const hatched = plot({ template: t, sheet: progressed, result: withProgress }).pages[0];

  t.bar.progress = "none";
  const plain = plot({ template: t, sheet: progressed, result: withProgress }).pages[0];

  const lines = (p: typeof hatched) => p.ops.filter((o) => o.op === "line").length;
  assert.ok(lines(hatched) > lines(plain), "hatching adds line ops that 'none' does not");
});

test("the data-date label clears the rows entirely", () => {
  // ⚠ Found by rendering a PDF and looking at it. The label was drawn at the top
  // of the body, i.e. inside row 1, so on every plot carrying a data date it lay
  // across that row's bar and could not be read. It now sits in the foot of the
  // timescale header, above every row — and NOT in the gutter below the body,
  // which belongs to the legend and already states the data date.
  const out = plotWith((t) => {
    t.showDataDate = true;
    t.page.splitRatio = 0.2;
  });
  const page = out.pages[0];
  // Exact match: the TITLE BLOCK's provenance line also begins "Data date …",
  // and a prefix match finds that one instead — which sits at the top of the
  // page and would make this assertion pass while the bug was live.
  const label = texts(page).find((t) => t.text === "Data date 2026-01-12");
  assert.ok(label, "no data-date label was drawn");

  // Match on the BAR COLOURS specifically. Filtering by "short rect with a fill"
  // instead catches the timescale header — which is short and has a background
  // fill — and the assertion then measures the wrong thing entirely.
  const BAR_FILLS = new Set(["#c0392b", "#2c6fb5", "#4b5563"]); // critical, task, summary
  const rowBars = page.ops.filter(
    (o): o is Extract<DrawOp, { op: "rect" }> =>
      o.op === "rect" && typeof o.fill === "string" && BAR_FILLS.has(o.fill),
  );
  assert.ok(rowBars.length > 0, "no bars found; the assertion would be vacuous");
  const topmostBar = Math.min(...rowBars.map((b) => b.y));
  assert.ok(
    label!.y < topmostBar,
    `the label at y=${label!.y} is level with or below the first bar at y=${topmostBar}`,
  );
});

test("the data-date label never overlaps a timescale label — a window that STARTS on the data date included", () => {
  // Fixed 2026-10-03: the look-ahead's wall print opens on the data date, so the line sat at the
  // window's left edge — and so did the month's label, and the two were printed over each other.
  const startDate = fromDayIndex(result.projectStartDay);
  const boxOf = (t: TextOp) => {
    const w = estimateTextWidth(t.text, t.size);
    const x1 = t.anchor === "middle" ? t.x - w / 2 : t.anchor === "end" ? t.x - w : t.x;
    return { x1, x2: x1 + w, y1: t.y - t.size / 2, y2: t.y + t.size / 2 };
  };
  const overlaps = (a: ReturnType<typeof boxOf>, b: ReturnType<typeof boxOf>) =>
    a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

  for (const dataDate of [startDate, "2026-01-12"]) {
    const t = createTemplate("Overlap");
    t.showDataDate = true;
    t.page.splitRatio = 0.2;
    const page = plot({ template: t, sheet, result, dataDate }).pages[0];
    const label = texts(page).find((x) => x.text === `Data date ${dataDate}`);
    assert.ok(label, `no data-date label for ${dataDate} — omitting it is the last resort, not the fix`);
    const line = page.ops.find((o): o is Extract<DrawOp, { op: "line" }> => o.op === "line" && o.x1 === o.x2 && Array.isArray(o.dash) && o.stroke === label!.fill);
    assert.ok(line, "control: the data-date line is drawn");
    // The timescale's labels: the texts in the header band, i.e. above the body, other than this one.
    const header = texts(page).filter((x) => x !== label && Math.abs(x.y - label!.y) < label!.size && x.text !== "" && !x.text.startsWith("Data date"));
    assert.ok(header.length > 0, "control: there are timescale labels at the label's height to collide with");
    for (const h of header) {
      assert.ok(!overlaps(boxOf(label!), boxOf(h)), `"${label!.text}" at x=${label!.x.toFixed(1)} overlaps the timescale's "${h.text}" at x=${h.x.toFixed(1)}`);
    }
    // And it still belongs to its line: within a label's width of it.
    const b = boxOf(label!);
    assert.ok(Math.min(Math.abs(b.x1 - line!.x1), Math.abs(b.x2 - line!.x1)) < (b.x2 - b.x1) * 1.5, "the label wandered away from its line");
  }
  assert.equal(startDate, "2026-01-05", "control: the first case IS the window's first day");

  // Every alignment a tier can take, and the data date on every day of the first five weeks — so a
  // label measured from the wrong edge (a centred month label boxed as if left-aligned) is caught
  // wherever the line happens to fall.
  let drawn = 0;
  let tried = 0;
  for (const align of ["start", "middle", "end"] as const) {
    for (let d = 0; d < 35; d++) {
      tried++;
      const dataDate = fromDayIndex(result.projectStartDay + d);
      const t = createTemplate("Sweep");
      t.showDataDate = true;
      t.page.splitRatio = 0.2;
      t.timescale.tiers = t.timescale.tiers.map((tier) => ({ ...tier, align }));
      const page = plot({ template: t, sheet, result, dataDate }).pages[0];
      const label = texts(page).find((x) => x.text === `Data date ${dataDate}`);
      if (!label) continue; // omitted rather than overprinted — allowed, and checked not to be the norm below
      drawn++;
      for (const h of texts(page).filter((x) => x !== label && Math.abs(x.y - label.y) < label.size && !x.text.startsWith("Data date"))) {
        assert.ok(!overlaps(boxOf(label), boxOf(h)), `${align}, data date ${dataDate}: the label overlaps the timescale's "${h.text}"`);
      }
    }
  }

  assert.ok(drawn >= tried * 0.9, `only ${drawn} of ${tried} data-date labels were drawn — omission is the last resort`);

  // And Today on the same day: its label must clear the data date's, which is now an obstacle too.
  const t = createTemplate("Both");
  t.showDataDate = true;
  t.showToday = true;
  t.page.splitRatio = 0.2;
  const page = plot({ template: t, sheet, result, dataDate: "2026-01-12", today: "2026-01-12" }).pages[0];
  const dd = texts(page).find((x) => x.text === "Data date 2026-01-12");
  const td = texts(page).find((x) => x.text === "Today 2026-01-12");
  assert.ok(dd && td, "control: both labels are drawn");
  assert.ok(!overlaps(boxOf(dd!), boxOf(td!)), `"Today" at x=${td!.x.toFixed(1)} was printed over "Data date" at x=${dd!.x.toFixed(1)}`);
});

test("⚠ only labels at the data-date label's OWN height move it — the tier below does not push it off its line", () => {
  // Mutation sweep 2026-10-06: the obstacle filter as `||` counted every header label, the day tier
  // underneath included, and on 12 Jan the label jumped ~160px left of its line though nothing at
  // its height was in the way. With room, it sits where it always went: `footnote × 0.4` right.
  const t = createTemplate("Own height");
  t.showDataDate = true;
  t.page.splitRatio = 0.2;
  const page = plot({ template: t, sheet, result, dataDate: "2026-01-12" }).pages[0];
  const label = texts(page).find((x) => x.text === "Data date 2026-01-12");
  const line = page.ops.find((o): o is Extract<DrawOp, { op: "line" }> => o.op === "line" && o.x1 === o.x2 && Array.isArray(o.dash) && o.stroke === label?.fill);
  assert.ok(label && line, "control: the line and its label are drawn");
  assert.ok(Math.abs(label!.x - (line!.x1 + label!.size * 0.4)) < 1e-6, `the label is at ${label!.x.toFixed(2)}, its line at ${line!.x1.toFixed(2)}`);
});

test("⚠ a label of the tier below that only TOUCHES the data-date label's box does not move it — touching is not overlapping", () => {
  // Mutation sweep 2026-10-06. Sizes chosen so the boxes meet exactly: at 144dpi a 5pt timescale is
  // 10px in a 19px tier, and a 14pt footnote is 28px. The label (y 0.5 tier, ±14) ends at 1.5 tiers
  // − 5 — exactly where the lower tier's 10px labels begin. `<` keeps them out of the obstacle list.
  const t = createTemplate("Touching");
  t.page.dpi = 144;
  t.type.timescale = 5;
  t.type.footnote = 14;
  t.showDataDate = true;
  t.page.splitRatio = 0.2;
  const page = plot({ template: t, sheet, result, dataDate: "2026-01-12" }).pages[0];
  const label = texts(page).find((x) => x.text === "Data date 2026-01-12");
  const line = page.ops.find((o): o is Extract<DrawOp, { op: "line" }> => o.op === "line" && o.x1 === o.x2 && Array.isArray(o.dash) && o.stroke === label?.fill);
  assert.ok(label && line, "control: the line and its label are drawn");
  const lower = texts(page).filter((x) => x.size === 10 && x.y > label!.y);
  assert.ok(lower.length > 0, "control: the lower tier is there");
  assert.equal(lower[0]!.y - lower[0]!.size / 2, label!.y + label!.size / 2, "control: the boxes meet exactly");
  assert.ok(Math.abs(label!.x - (line!.x1 + label!.size * 0.4)) < 1e-6, `the label is at ${label!.x.toFixed(2)}, its line at ${line!.x1.toFixed(2)}`);
});

test("⚠ the timescale's BOLD labels are boxed bold — a measurer that widens bold text keeps the data-date label clear of them", () => {
  // Mutation sweep 2026-10-06: the top tier is drawn at weight 600, and its box must be measured
  // as drawn. The shipped estimate ignores weight, so only an injected measurer can tell — the app's
  // canvas one does. A label boxed against the narrower regular width lands on the bold month name.
  const measure = (text: string, size: number, bold?: boolean) => text.length * size * 0.55 * (bold ? 1.6 : 1);
  const t = createTemplate("Bold");
  t.showDataDate = true;
  t.page.splitRatio = 0.2;
  t.timescale.tiers = t.timescale.tiers.map((tier) => ({ ...tier, align: "start" as const }));
  const dataDate = fromDayIndex(result.projectStartDay);
  const page = plot({ template: t, sheet, result, dataDate, measure }).pages[0];
  const label = texts(page).find((x) => x.text === `Data date ${dataDate}`);
  assert.ok(label, "control: the label is drawn");
  const box = (x: TextOp) => {
    const w = measure(x.text, x.size, (x.weight ?? 400) >= 600);
    const x1 = x.anchor === "middle" ? x.x - w / 2 : x.anchor === "end" ? x.x - w : x.x;
    return { x1, x2: x1 + w, y1: x.y - x.size / 2, y2: x.y + x.size / 2 };
  };
  const bold = texts(page).filter((x) => x !== label && (x.weight ?? 400) >= 600 && Math.abs(x.y - label!.y) < label!.size);
  assert.ok(bold.length > 0, "control: bold timescale labels share the label's height");
  const a = box(label!);
  for (const h of bold) {
    const b = box(h);
    assert.ok(!(a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2), `the label (${a.x1.toFixed(1)}…${a.x2.toFixed(1)}) overlaps the bold "${h.text}" (${b.x1.toFixed(1)}…${b.x2.toFixed(1)})`);
  }
});

test("no text op escapes its own declared box", () => {
  const out = plotWith((t) => (t.page.splitRatio = 0.45));
  for (const p of out.pages) {
    for (const t of texts(p)) {
      if (t.maxWidth === undefined) continue;
      assert.ok(
        t.text.length * t.size * 0.54 <= t.maxWidth + 0.01,
        `"${t.text}" was emitted wider than the ${t.maxWidth}px box it was fitted to`,
      );
    }
  }
});

test("the sheet's §3.5 rules reach the plot — the SAME list the screen uses", () => {
  // §12.7: "which style a bar gets is decided by the same ordered rule list as
  // §3.5". The same list, so a template that inherits the sheet's formatting
  // cannot disagree with the Gantt about which rows are amber.
  const nameCol = sheet.columns[0].id;
  const ruled = structuredClone(sheet);
  const target = ruled.rows.find((r) => String(r.cells[nameCol]) === "Cure")!;
  ruled.formatRules = [
    FormatRuleSchema.parse(
  {
        id: "rul_test000000000000",
        name: "Curing is amber",
        enabled: true,
        columnIds: [],
        condition: { combinator: "and", conditions: [{ columnId: nameCol, op: "equals", value: "Cure" }] },
        format: { barFill: "#f5b301" },
      }
    ),
  ];

  const t = createTemplate("Ruled");
  const page = plot({ template: t, sheet: ruled, result }).pages[0];
  const amber = page.ops.filter((o) => o.op === "rect" && o.fill === "#f5b301");
  assert.ok(amber.length > 0, "the rule's fill never reached a bar");
  assert.ok(target, "the fixture row must exist");

  // And a sheet with no rules plots exactly as before — the feature costs
  // nothing when unused.
  const bare = plot({ template: createTemplate("Ruled"), sheet, result }).pages[0];
  assert.ok(!bare.ops.some((o) => o.op === "rect" && o.fill === "#f5b301"));
});

test("§6.2/§12.8 — the plotter draws the SHEET's period bands, not just the template's", () => {
  // ⚠ The point of the move. Bands used to live only on the output template, so
  // a band added for the report never appeared on the Gantt and vice versa. The
  // sheet now owns the shared list and both surfaces read it.
  const banded = {
    ...sheet,
    periodBands: [
      { from: "2026-01-05", to: "2026-01-16", label: "Mobilisation", color: "#ff00ff", opacity: 1 },
    ],
  };

  // The control: the SAME template with no sheet bands must not draw it, or a
  // passing assertion below could just be some other magenta thing on the page.
  const without = plot({ template: createTemplate("Plain"), sheet, result, dataDate: "2026-01-12" });
  const hasMagenta = (out: ReturnType<typeof plot>) =>
    out.pages.some((pg) =>
      pg.ops.some((o) => o.op === "rect" && String(o.fill).toLowerCase() === "#ff00ff"),
    );
  assert.equal(hasMagenta(without), false, "the control — nothing magenta without a band");

  const with_ = plot({
    template: createTemplate("Banded"),
    sheet: banded,
    result,
    dataDate: "2026-01-12",
  });
  assert.equal(hasMagenta(with_), true, "the sheet's band never reached the page");
});

test("a template's own bands are ADDITIONAL to the sheet's, not a replacement", () => {
  // §12.5 — the report may say something extra about presentation. It may not
  // silently drop what the sheet asserts about the programme.
  const banded = {
    ...sheet,
    periodBands: [
      { from: "2026-01-05", to: "2026-01-09", label: "Sheet band", color: "#ff00ff", opacity: 1 },
    ],
  };
  const t = createTemplate("Both");
  t.timescale.bands = [
    { from: "2026-01-12", to: "2026-01-16", label: "Template band", color: "#00ffff", opacity: 1 },
  ];

  const out = plot({ template: t, sheet: banded, result, dataDate: "2026-01-12" });
  const fills = out.pages.flatMap((pg) =>
    pg.ops.filter((o) => o.op === "rect").map((o) => String(o.fill).toLowerCase()),
  );
  assert.ok(fills.includes("#ff00ff"), "the sheet's band was dropped");
  assert.ok(fills.includes("#00ffff"), "the template's own band was dropped");
});

// ---------------------------------------------------------------------------
// §12.7's inherit / override / layer
// ---------------------------------------------------------------------------

/** A sheet whose §3.5 rules paint every bar an unmistakable magenta. */
function sheetWithRule() {
  return {
    ...sheet,
    formatRules: [
      FormatRuleSchema.parse(
  {
          id: "rul_all",
          name: "Everything magenta",
          enabled: true,
          columnIds: [],
          condition: { combinator: "and" as const, conditions: [] },
          format: { barFill: "#ff00ff" },
        }
      ),
    ],
  };
}

const fills = (out: ReturnType<typeof plot>) =>
  out.pages.flatMap((p) => p.ops.filter((o) => o.op === "rect").map((o) => String(o.fill).toLowerCase()));

test("§12.7 — `inherit` lets the sheet's screen formatting reach the page", () => {
  const t = createTemplate("Inherit");
  t.bar.sheetFormatting = "inherit";
  const out = plot({ template: t, sheet: sheetWithRule(), result, dataDate: "2026-01-12" });
  assert.ok(fills(out).includes("#ff00ff"), "the sheet's rule did not reach output");
});

test("⚠ §12.7 — `override` keeps the scheduler's private highlighting OFF the deliverable", () => {
  // The clause's own stated reason: "inheriting silently is how a client
  // deliverable ends up carrying the scheduler's private amber highlighting."
  const t = createTemplate("Override");
  t.bar.sheetFormatting = "override";
  const out = plot({ template: t, sheet: sheetWithRule(), result, dataDate: "2026-01-12" });
  assert.equal(fills(out).includes("#ff00ff"), false, "the sheet's rule leaked into the deliverable");
  assert.ok(fills(out).length > 0, "the control — bars still drew, just not in the sheet's colour");
});

test("⚠ a per-bar OVERRIDE is withheld by `override` too", () => {
  // §6.2's hand-painted override flows to output like any other styling, so the
  // template switch has to govern it as well — otherwise the one piece of
  // styling that no rule explains is exactly the piece that leaks.
  const banded = { ...sheet, barOverrides: { [sheet.rows[1].id]: { barFill: "#00ff00" } } };
  const inherit = createTemplate("I");
  const override = createTemplate("O");
  override.bar.sheetFormatting = "override";

  assert.ok(
    fills(plot({ template: inherit, sheet: banded, result, dataDate: "2026-01-12" })).includes("#00ff00"),
    "the control — it reaches the page when inheriting",
  );
  assert.equal(
    fills(plot({ template: override, sheet: banded, result, dataDate: "2026-01-12" })).includes("#00ff00"),
    false,
  );
});

test("`layer` takes the template's colour but keeps the sheet's other properties", () => {
  // A client pack that recolours by contractor while keeping the scheduler's
  // dash and height conventions.
  const s2 = {
    ...sheet,
    formatRules: [
      FormatRuleSchema.parse(
  {
          id: "rul_all",
          name: "Magenta, dashed",
          enabled: true,
          columnIds: [],
          condition: { combinator: "and" as const, conditions: [] },
          format: { barFill: "#ff00ff", barShape: "chevron" },
        }
      ),
    ],
  };
  const t = createTemplate("Layer");
  t.bar.sheetFormatting = "layer";
  const out = plot({ template: t, sheet: s2, result, dataDate: "2026-01-12" });

  assert.equal(fills(out).includes("#ff00ff"), false, "the template's colour did not win");
  // The sheet's SHAPE still comes through — that is what separates `layer` from
  // `override`.
  const chevrons = out.pages.flatMap((p) => p.ops).filter((o) => o.op === "polygon").length;
  assert.ok(chevrons > 0, "the sheet's shape should still come through under `layer`");
});

test("the default is `inherit`, so nothing changes shape under an existing template", () => {
  assert.equal(createTemplate("Default").bar.sheetFormatting, "inherit");
});

// ---------------------------------------------------------------------------
// §3.5's remaining properties reaching §12 — ROADMAP 5.3's named gap
// ---------------------------------------------------------------------------

/**
 * A sheet whose ONE rule matches everything and sets exactly what is under test.
 *
 * ⚠ Matching everything is deliberate: these assertions are about whether a
 * property survives the pipeline, and a condition that failed to match would
 * make every one of them pass for the wrong reason.
 */
function sheetRuled(format: Record<string, unknown>) {
  return {
    ...sheet,
    formatRules: [
      FormatRuleSchema.parse(
  {
          id: "rul_props",
          name: "Under test",
          enabled: true,
          columnIds: [] as string[],
          condition: { combinator: "and" as const, conditions: [] },
          format,
        }
      ),
    ],
  } as typeof sheet;
}

const allOps = (out: ReturnType<typeof plot>): DrawOp[] => out.pages.flatMap((p) => p.ops);
const strokedRed = (out: ReturnType<typeof plot>) =>
  allOps(out).filter(
    (o): o is Extract<DrawOp, { stroke?: string }> =>
      "stroke" in o && String(o.stroke).toLowerCase() === "#ff0000",
  );

test("§3.5's stroke colour, weight and dash reach a plotted bar", () => {
  // §3.5's own first worked example: "`Status = Delayed` → bar stroke 2px,
  // dashed, red". It plotted as a plain bar until now.
  //
  // ⚠ The CONTROL first. An unruled plot must contain nothing red and nothing
  // dashed, or every assertion below could be some other line on the page.
  const plain = plot({ template: createTemplate("Plain"), sheet, result });
  assert.equal(strokedRed(plain).length, 0, "the control — nothing is red without the rule");

  const out = plot({
    template: createTemplate("Ruled"),
    sheet: sheetRuled({ barStroke: "#ff0000", barStrokeWidth: 3, barDash: [4, 2] }),
    result,
  });
  const red = strokedRed(out);
  assert.ok(red.length > 0, "the rule's stroke colour never reached a bar");
  assert.ok(red.some((o) => o.strokeWidth === 3), "the rule's stroke WEIGHT was dropped");
  assert.ok(
    red.some((o) => "dash" in o && JSON.stringify(o.dash) === "[4,2]"),
    "the rule's dash was dropped",
  );
});

test("⚠ a rule's EMPTY dash array turns the template's own dash back off", () => {
  // "Unset" and "solid" are different answers, and `??` collapses them. A rule
  // that says `barDash: []` is a rule saying "not dashed, whatever the template
  // does" — which is the only way to exempt rows from a dashed house style.
  const t = createTemplate("Dashed");
  t.bar.dash = [6, 3];
  const dashesOf = (out: ReturnType<typeof plot>) =>
    allOps(out).filter((o) => "dash" in o && o.dash?.length).length;

  assert.ok(dashesOf(plot({ template: t, sheet, result })) > 0, "the control — the template dashes");
  assert.equal(
    dashesOf(plot({ template: t, sheet: sheetRuled({ barDash: [] }), result })),
    0,
    "the rule could not turn the template's dash off",
  );
});

test("§3.5's `barLabel` replaces the RIGHT caption, exactly as it does on the Gantt", () => {
  // ⚠ It is LITERAL TEXT, not a column binding — see `render/gantt/barLabels.ts`.
  const t = createTemplate("Labelled");
  t.bar.labels.right.columnId = "__name";
  // ⚠ No grid strip. The name column prints the same text down the left of the
  // page, so "the name is still on the page" was true for a reason that has
  // nothing to do with bar captions — my first version of this assertion failed
  // on exactly that.
  t.page.splitRatio = 0;
  const plain = plot({ template: t, sheet, result });
  const textsOf = (out: ReturnType<typeof plot>) =>
    allOps(out).filter((o): o is TextOp => o.op === "text").map((o) => o.text);

  assert.equal(textsOf(plain).includes("⚠ LONG LEAD"), false, "the control");
  // ⚠ Not the FIRST row: it is the summary spanning the whole programme, so its
  // right-hand caption falls off the tile and is clipped away. A control has to
  // be a row that genuinely captions.
  const captioned = String(sheet.rows[1].cells[sheet.columns[0].id]);
  assert.ok(textsOf(plain).includes(captioned), "the control — names caption bars");

  const out = plot({
    template: t,
    sheet: sheetRuled({ barLabel: "⚠ LONG LEAD" }),
    result,
  });
  assert.ok(textsOf(out).includes("⚠ LONG LEAD"), "the rule's label never reached the page");
  assert.equal(
    textsOf(out).includes(captioned),
    false,
    "the rule's label must REPLACE the right caption, not sit beside it",
  );
});

test("⚠ §12.7's `override` withholds the stroke, dash and label too", () => {
  // The guarantee that has to survive every property added after it: `override`
  // means "the deliverable looks like this template and nothing else".
  const ruled = sheetRuled({ barStroke: "#ff0000", barDash: [4, 2], barLabel: "⚠ LONG LEAD" });
  const t = createTemplate("Override");
  t.bar.sheetFormatting = "override";
  t.bar.labels.right.columnId = "__name";

  const inherit = createTemplate("Inherit");
  inherit.bar.labels.right.columnId = "__name";
  assert.ok(
    strokedRed(plot({ template: inherit, sheet: ruled, result })).length > 0,
    "the control — it all reaches the page when inheriting",
  );

  const out = plot({ template: t, sheet: ruled, result });
  assert.equal(strokedRed(out).length, 0, "the sheet's stroke leaked past `override`");
  assert.equal(
    allOps(out).some((o) => o.op === "text" && o.text === "⚠ LONG LEAD"),
    false,
    "the sheet's label leaked past `override`",
  );
  assert.ok(allOps(out).length > 0, "the control — the page still drew");
});

test("⚠ a rule keyed on a BASELINE variance column resolves in output, as it does in the grid", () => {
  // §5.2: "a rule can key off finish variance". The plotter built its value
  // reader WITHOUT the baseline, so `Finish var. > 0 → magenta` coloured the row
  // on screen and did nothing on the page — the same list, two answers.
  const varianceCol = sheet.columns.find((c) => c.system === "finishVariance")!;
  const covered = [...result.tasks.keys()][1];
  const baseline = {
    id: "bl_1",
    name: "Rev A",
    takenAt: "2026-01-05T00:00:00Z",
    takenBy: "",
    partial: true,
    // Deliberately EARLIER than the live finish, so the variance is non-zero.
    rows: { [covered]: { start: "2020-01-01", finish: "2020-01-02", durationDays: 1, cost: null } },
  };
  const ruled = {
    ...sheet,
    formatRules: [
      FormatRuleSchema.parse(
  {
          id: "rul_var",
          name: "Late finish is magenta",
          enabled: true,
          columnIds: [] as string[],
          condition: {
            combinator: "and" as const,
            conditions: [{ columnId: varianceCol.id, op: "greaterThan", value: 0 }],
          },
          format: { barFill: "#ff00ff" },
        }
      ),
    ],
  } as typeof sheet;

  // The control: no baseline means no variance to key off, so nothing matches.
  const without = plot({ template: createTemplate("V"), sheet: ruled, result });
  assert.equal(
    allOps(without).some((o) => o.op === "rect" && String(o.fill).toLowerCase() === "#ff00ff"),
    false,
    "the control — an unbaselined sheet has no variance to match",
  );

  const with_ = plot({ template: createTemplate("V"), sheet: ruled, result, baseline });
  assert.ok(
    allOps(with_).some((o) => o.op === "rect" && String(o.fill).toLowerCase() === "#ff00ff"),
    "a variance-keyed rule did not resolve in output",
  );
});

// ---------------------------------------------------------------------------
// §12.7's column header angle
// ---------------------------------------------------------------------------

/**
 * The column headers, and only those.
 *
 * ⚠ `weight === 600` alone is NOT a column header: a SUMMARY ROW's cells carry
 * the same weight when `summaryBold` is on, so a first version was filtering a
 * mixture and its first element was whatever happened to be drawn first. Bounded
 * to the header band, which is the region above the body rect — the one place a
 * column header can be.
 */
const headerOps = (out: ReturnType<typeof plot>): TextOp[] => {
  const rects = allOps(out).filter(
    (o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect" && o.y > 0,
  );
  const bodyTop = rects.reduce((a, b) => (b.h > a.h ? b : a)).y;
  // ⚠ Matched against the COLUMN NAMES. Two earlier filters were wrong in two
  // different ways: `weight === 600` alone also catches SUMMARY ROW cells, and
  // adding "above the body" also catches the TITLE, which is bold and sits above
  // the band. A header is text that says what a column is called; nothing else
  // does that.
  const names = sheet.columns.map((c) => c.name);
  return allOps(out).filter(
    (o): o is TextOp =>
      o.op === "text" &&
      o.weight === 600 &&
      o.y < bodyTop &&
      names.some((nm) => nm.startsWith(o.text.replace(/…$/, ""))),
  );
};

test("§12.7 — an angled header is emitted rotated, and a level one is not", () => {
  const t = createTemplate("Angle");
  const level = plot({ template: t, sheet, result });
  const turned = plot({ template: { ...t, type: { ...t.type, columnHeaderAngle: 45 } }, sheet, result });

  assert.ok(headerOps(level).length > 0, "the control — no column headers were drawn");
  assert.ok(headerOps(level).every((o) => o.angle === undefined), "a level header carries an angle");
  assert.ok(headerOps(turned).some((o) => o.angle === 45), "the angle never reached the op");
});

test("⚠⚠ the band GROWS with the angle, or the rotation buys nothing", () => {
  // §12.7: "Rotation buys room only if the band may grow into it; a fixed band
  // with vertical text is a heading nobody can read."
  const t = createTemplate("Band");
  /**
   * ⚠ Measured by where the BODY starts, not by hunting for the band's rect. A
   * first version looked for "a tall rect above the header text" and found the
   * page background every time. The body top IS `contentY + headerHeight`, so
   * the first row moving down is the band growing, said in a way that cannot
   * match the wrong rectangle.
   */
  /**
   * ⚠ The BODY RECT's top, which is `contentY + headerHeight` by construction.
   *
   * Two earlier attempts measured the wrong thing: hunting for "a tall rect above
   * the header text" found the page background, and taking the topmost non-header
   * text found the TITLE, which sits above the band and never moves. The body
   * rect is the only thing whose position is the band's height.
   */
  const bodyTop = (angle: number) => {
    const out = plot({ template: { ...t, type: { ...t.type, columnHeaderAngle: angle } }, sheet, result });
    // ⚠ The TALLEST rect below the page background — the header band itself is
    // over 100px too, and its top is exactly the thing that does not move.
    const tall = allOps(out).filter(
      (o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect" && o.y > 0,
    );
    const body = tall.reduce((a, b) => (b.h > a.h ? b : a));
    return body.y;
  };
  assert.ok(bodyTop(90) > bodyTop(0), "the band did not grow for vertical headers");
  assert.ok(bodyTop(45) > bodyTop(0), "the band did not grow for diagonal headers");
});

test("⚠⚠ an angled header FITS MORE of its name, which is the entire point", () => {
  // At 0° the demo sheet truncates "% Complete", "Total float" and "Critical".
  const t = createTemplate("Fit");
  const names = (angle: number) =>
    headerOps(plot({ template: { ...t, type: { ...t.type, columnHeaderAngle: angle } }, sheet, result }))
      .map((o) => o.text);
  const level = names(0);
  const turned = names(45);
  const cut = (xs: string[]) => xs.filter((x) => x.endsWith("…")).length;
  assert.ok(cut(level) > 0, "the control — nothing was truncated at 0°, so there is nothing to fix");
  assert.ok(cut(turned) < cut(level), `45° truncated ${cut(turned)} headers against ${cut(level)} at 0°`);
});

test("⚠⚠ §12.7 — the alignment reaches the page, and a rotated header clears the rule", () => {
  // The defect: at 90° the column RULE ran through the glyphs, because the
  // header's baseline lies along the column's edge and the line is drawn there.
  const t = createTemplate("Align");
  const at = (align?: "start" | "middle" | "end") =>
    headerOps(
      plot({
        template: { ...t, type: { ...t.type, columnHeaderAngle: 90, columnHeaderAlign: align } },
        sheet,
        result,
      }),
    ).map((o) => o.x);

  const start = at("start");
  const middle = at();          // absent → §12.7's angle-dependent default
  const end = at("end");
  assert.ok(start.length > 1, "the control — too few headers to compare");
  for (let i = 0; i < start.length; i++) {
    assert.ok(start[i] < middle[i], `column ${i}: "start" is not left of the centre`);
    assert.ok(middle[i] < end[i], `column ${i}: the centre is not left of "end"`);
  }
});

/**
 * The grid's column boundaries, read back OFF THE PAGE.
 *
 * ⚠⚠ **Read from the ops, never recomputed from the template.** Re-deriving the
 * column x positions here would let the test and the plotter drift apart while
 * agreeing with each other — the guard would then be checking its own
 * arithmetic. The rules are drawn; this reads the drawn rules.
 *
 * ⚠ The GRID's band, not the timeline's. Both are rects above the body and the
 * timeline's carries the timescale tiers' own rules, which are not columns —
 * taking the wrong one gives a set of boundaries that no header lies between and
 * a guard that fails on correct output. The grid's is the leftmost.
 */
const columnBounds = (out: ReturnType<typeof plot>): number[] => {
  const page = out.pages[0];
  const rects = page.ops.filter(
    (o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect" && o.y > 0,
  );
  const bodyTop = rects.reduce((a, b) => (b.h > a.h ? b : a)).y;
  const bands = rects.filter((r) => r.y < bodyTop && r.h > 1);
  assert.ok(bands.length > 0, "no header band rect on the page — the reader is broken, not the plot");
  const band = bands.reduce((a, b) => (b.x < a.x ? b : a));
  const left = band.x;
  const right = band.x + band.w;
  const rules = page.ops
    .filter((o) => o.op === "line" && Math.abs(o.x2 - o.x1) < 0.01)
    .map((o) => (o as Extract<DrawOp, { op: "line" }>).x1)
    .filter((x) => x > left + 0.5 && x < right - 0.5);
  return [left, ...[...new Set(rules.map((x) => Math.round(x * 100) / 100))].sort((a, b) => a - b), right];
};

/**
 * ⚠⚠ **This is the guard the raster produced, and no test above could have.**
 * At 45° the demo programme's "Total flo…" ran 32px into a 92px neighbour and
 * "% Complete" 27px into its own. Every existing header test exercises 90°,
 * where a rotated run has no horizontal extent at all and the broken placement
 * and the correct one give the same answer.
 */
test("⚠⚠ §12.7 — no angled header runs into the column beside it", () => {
  const t = createTemplate("NoOverhang");
  for (const angle of [30, 45, 60]) {
    for (const align of ["start", "middle", "end"] as const) {
      const out = plot({
        template: { ...t, type: { ...t.type, columnHeaderAngle: angle, columnHeaderAlign: align } },
        sheet,
        result,
      });
      const heads = headerOps(out);
      const bounds = columnBounds(out);
      assert.equal(
        heads.length,
        bounds.length - 1,
        `the reader found ${heads.length} headers against ${bounds.length - 1} columns — fix the reader before reading this as a defect`,
      );
      const cos = Math.cos((angle * Math.PI) / 180);
      heads.forEach((o, i) => {
        const end = o.x + estimateTextWidth(o.text, o.size) * cos;
        assert.ok(
          o.x >= bounds[i] - 0.01,
          `${angle}°/${align}: "${o.text}" starts ${(bounds[i] - o.x).toFixed(1)}px left of its own column`,
        );
        assert.ok(
          end <= bounds[i + 1] + 0.01,
          `${angle}°/${align}: "${o.text}" runs ${(end - bounds[i + 1]).toFixed(1)}px past its column's right rule`,
        );
      });
    }
  }
});

/**
 * ⛔⛔ **THE ANCHOR IS THE PROPERTY THE ALIGNMENT TRAVELS ON, AND NOTHING READ
 * IT.** The sweep above drives all three alignments through three angles and
 * asserts horizontal EXTENT only — where the run starts and where it ends. Both
 * of those are computed from `at.x`, so the guard deciding whether `anchor`
 * reaches the op at all is invisible to it, and the renderer is then free to
 * place the run by a different rule than the one the extent was checked against.
 * Measured 2026-09-08: inverting that guard leaves every test in this file green.
 *
 * ⚠⚠ **`start` IS EMITTED BY OMISSION, AND THAT ASYMMETRY IS THE WHOLE ROW.**
 * It is the renderer's default, so the op must carry NO `anchor`. A test that
 * checks only `middle` and `end` cannot see a mutant that starts emitting
 * `anchor: "start"`; one that checks only `start` cannot see the two that
 * vanish. All three, or it is half a test.
 *
 * ⚠ Level headers deliberately: at 0° `headerAnchor` returns `anchor === align`
 * verbatim, so this reads the plotter's guard and not the placement maths.
 */
test("⚠⚠ §12.7 — a level column header's ANCHOR is emitted, and 'start' is emitted by ABSENCE", () => {
  const t = createTemplate("HeaderAnchor");
  for (const align of ["start", "middle", "end"] as const) {
    const out = plot({
      template: { ...t, type: { ...t.type, columnHeaderAngle: 0, columnHeaderAlign: align } },
      sheet,
      result,
    });
    const heads = headerOps(out);
    assert.ok(heads.length > 0, `${align}: the control — no column headers were drawn at all`);
    for (const o of heads) {
      if (align === "start") {
        assert.equal(
          o.anchor,
          undefined,
          `start: "${o.text}" carries anchor ${JSON.stringify(o.anchor)} — start is the default and must be emitted by OMISSION`,
        );
      } else {
        assert.equal(
          o.anchor,
          align,
          `${align}: "${o.text}" carries anchor ${JSON.stringify(o.anchor)} — the alignment never reached the op`,
        );
      }
    }
  }
});

test("⚠ a column's own angle beats the template's, and 0 is a CHOICE", () => {
  // `?? `, not `||`: a column that wants a level header on an otherwise diagonal
  // sheet stores 0, and `||` would read that as unset and hand it the default.
  const t = { ...createTemplate("Mix"), type: { ...createTemplate("Mix").type, columnHeaderAngle: 90 } };

  /**
   * ⚠ The column actually drawn FIRST, found by name — not `sheet.columns[0]`.
   * `columnsFor` drops hidden columns and honours the template's own list, so the
   * sheet's first column need not be the plotted one, and a first version pinned
   * the override to a column that was never on the page. The guard sat green
   * however the `??` was broken.
   */
  const firstName = headerOps(plot({ template: t, sheet, result }))[0].text.replace(/…$/, "");
  const target = sheet.columns.find((c) => c.name.startsWith(firstName));
  assert.ok(target, `no column matches the first header "${firstName}"`);

  const mixed = {
    ...sheet,
    columns: sheet.columns.map((c) => (c.id === target.id ? { ...c, headerAngle: 0 } : c)),
  } as typeof sheet;
  const ops = headerOps(plot({ template: t, sheet: mixed, result }));
  assert.ok(ops.length > 1, "the control — too few headers to tell them apart");
  assert.equal(ops[0].angle, undefined, "the column's explicit 0 was overridden by the template");
  assert.ok(ops.slice(1).some((o) => o.angle === 90), "the other columns lost the template's angle");
});

test("⚠⚠ the PLOTTER measures with the injected measurer, not the estimator", () => {
  /**
   * `draw.test.ts` proves `fitText` honours a measurer; this proves `plot.ts`
   * hands it one. Without this, removing `ctx.measure` from a call site passes
   * every test — which is exactly what happened when it was tried, and is the
   * same shape as the palette-variant gap: the unit is right and the caller
   * never asks.
   */
  const t = createTemplate("Measure");
  /**
   * ⚠ 1.25x, not 2x. At 2x the grid CELL vanishes entirely — `fitText` returns
   * empty when not even an ellipsis fits, and the plotter skips empty text — so
   * the assertion below then compared the bar label against the cell and read
   * backwards. A gentle squeeze truncates rather than deletes, which is the
   * behaviour actually under test.
   */
  const wide = (text: string, size: number) => text.length * size * 1.25;

  /**
   * ⚠ CHARACTERS DRAWN, not labels ending in an ellipsis. A first version counted
   * ellipses and failed on a correct tree: past a certain width `fitText` returns
   * the EMPTY string — not even "…" fits — and the plotter skips empty text
   * entirely, so the ellipsis count FELL as the squeeze got worse. Total
   * characters falls monotonically and says the thing actually meant.
   */
  const drawn = (out: ReturnType<typeof plot>) =>
    allOps(out)
      .filter((o): o is TextOp => o.op === "text")
      .reduce((n, o) => n + o.text.length, 0);

  const normal = drawn(plot({ template: t, sheet, result }));
  const cramped = drawn(plot({ template: t, sheet, result, measure: wide }));

  assert.ok(normal > 0, "the control — the plot drew no text at all");
  assert.ok(
    cramped < normal,
    `a measurer reporting DOUBLE width drew as much text as the estimator ` +
      `(${cramped} vs ${normal}) — the plotter is not using it`,
  );

  /**
   * ⚠⚠ And the GRID CELL specifically, because the aggregate above cannot catch
   * one site reverting — eight other call sites keep the total moving. Reverting
   * the cell-text site alone passed the aggregate, so this names the row it is
   * about: a task name from the demo programme, drawn in the grid strip.
   */
  /**
   * ⚠ The LEFTMOST match, because the grid cell and the BAR LABEL both show the
   * task name. A first version took the longest string starting with "Rebar" and
   * kept passing with the cell site reverted — it was measuring the bar label,
   * which is a different call site and still wired. Position is what tells the
   * two apart: the cell is in the grid strip, the label out on the timeline.
   */
  const cellNamed = (out: ReturnType<typeof plot>, startsWith: string) =>
    allOps(out)
      .filter((o): o is TextOp => o.op === "text" && o.text.startsWith(startsWith))
      .sort((a, b) => a.x - b.x)[0]?.text ?? "";
  // The bar label carries the same name out on the timeline; the cell is the one
  // in the grid strip, and it is the site this guard is about.


  const wideCell = cellNamed(plot({ template: t, sheet, result, measure: wide }), "Rebar");
  const plainCell = cellNamed(plot({ template: t, sheet, result }), "Rebar");
  assert.ok(plainCell.length > 0, "the control — the demo row was not drawn");
  assert.ok(
    wideCell.length < plainCell.length,
    `the grid CELL ignored the measurer: "${wideCell}" against "${plainCell}"`,
  );
});

test("⚠⚠ the print variant reaches a rule's RICH fill, not its solids alone", () => {
  // `sequence.palettes`' gap, at the level that decides it. `template.test.ts`
  // proves `variantFill` transforms a ramp; this proves the PLOTTER asks it to.
  // Until now a rule's gradient landed on a monochrome A3 in full colour, beside
  // bars the same variant had already pulled to grey.
  const ruled = sheetRuled({
    barFill: { kind: "gradient", from: "#c0392b", to: "#4b5563", angleDeg: 0 },
  });
  const t = createTemplate("Variant");
  const ramps = (variant: "colour" | "mono" | "printSafe") =>
    allOps(plot({ template: { ...t, palette: { ...t.palette, variant } }, sheet: ruled, result }))
      .filter((o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect" && !!o.gradient)
      .map((o) => o.gradient!);

  // ⚠ The CONTROL first: without it every assertion below would pass on a plot
  // that drew no ramp at all.
  const control = ramps("colour");
  assert.ok(control.length > 0, "the control — a gradient rule painted no ramp");
  assert.equal(control[0].from.toLowerCase(), "#c0392b", "the colour variant altered the ramp");
  assert.equal(control[0].to.toLowerCase(), "#4b5563");

  const grey = (c: string) => {
    const rgb = parseHex(c);
    assert.ok(rgb, `${c} did not parse`);
    assert.ok(rgb.r === rgb.g && rgb.g === rgb.b, `${c} reached a mono plot still coloured`);
    return rgb.r;
  };
  const mono = ramps("mono");
  assert.ok(mono.length > 0, "the ramp vanished under mono");
  const gap = Math.abs(grey(mono[0].from) - grey(mono[0].to));
  assert.ok(gap >= 40, `the mono ramp spans only ${gap} levels — it reads as a flat band`);

  // Print-safe keeps hue, so the ramp must still be coloured — and still moved.
  const safe = ramps("printSafe");
  assert.ok(safe.length > 0, "the ramp vanished under print-safe");
  assert.notEqual(safe[0].from.toLowerCase(), "#c0392b", "print-safe left the ramp as authored");
  const ink = parseHex(safe[0].from)!;
  assert.ok(ink.r !== ink.g || ink.g !== ink.b, "print-safe must keep hue");
});

// ---------------------------------------------------------------------------
// §12.7's fills on shapes that are not rectangles — `sequence.barStyles`' gap
// ---------------------------------------------------------------------------

const RAMP = { kind: "gradient" as const, from: "#ff0000", to: "#0000ff", angleDeg: 0 };
const HATCH = {
  kind: "hatch" as const,
  color: "#ff00ff",
  background: "#eeeeee",
  angleDeg: 45,
  spacing: 3,
  weight: 1,
};

test("⚠⚠ a rule's gradient reaches a CHEVRON, instead of flattening to its midpoint", () => {
  // `sequence.barStyles`' gap, at the level that decides it. Two rules — "phase
  // rows → chevron" and "phase rows → gradient" — used to produce a chevron in
  // one flat colour, silently dropping the second. ⚠ The SCREEN drew it
  // correctly the whole time (`Gantt.tsx` clips the fill with `ctx.clip()`), so
  // this was a page that disagreed with the app it was exported from.
  const out = plot({
    template: createTemplate("Chevron"),
    sheet: sheetRuled({ barFill: RAMP, barShape: "chevron" }),
    result,
  });
  /**
   * ⚠⚠ **Six points, because a CHEVRON has six.** The first version of this
   * filtered on `op === "polygon"` and passed with the chevron reverted to a
   * flat colour — the demo programme's MILESTONE diamonds are gradient-carrying
   * polygons too, so the assertion was satisfied by a shape it was not about.
   * Caught by breaking the chevron and watching the guard stay green.
   */
  const polys = allOps(out).filter(
    (o): o is Extract<DrawOp, { op: "polygon" }> => o.op === "polygon" && o.points.length === 6,
  );
  const ramped = polys.filter((o) => o.gradient);
  assert.ok(polys.length > 0, "the control — the rule drew no chevron at all");
  assert.ok(ramped.length > 0, "a chevron flattened its gradient to a solid");
  // ⚠ The flattened colour must ride along: a backend that cannot ramp paints a
  // sensible solid rather than nothing.
  assert.ok(ramped[0].fill, "the ramped polygon carries no flattened stand-in");
  assert.equal(ramped[0].gradient!.from.toLowerCase(), "#ff0000");
  assert.equal(ramped[0].gradient!.to.toLowerCase(), "#0000ff");
});

test("⚠ a rule's hatch reaches a chevron, and stays INSIDE the notch", () => {
  const out = plot({
    template: createTemplate("Hatched"),
    sheet: sheetRuled({ barFill: HATCH, barShape: "chevron" }),
    result,
  });
  const ops = allOps(out);
  const ink = ops.filter(
    (o): o is Extract<DrawOp, { op: "line" }> =>
      o.op === "line" && String(o.stroke).toLowerCase() === "#ff00ff",
  );
  assert.ok(ink.length > 4, `a hatched chevron drew ${ink.length} hatch lines`);

  // Each chevron carries a background polygon of the same shape; every hatch
  // line must lie within one of them. A rect clip would put lines in the notch.
  const shapes = ops.filter(
    (o): o is Extract<DrawOp, { op: "polygon" }> =>
      o.op === "polygon" && String(o.fill).toLowerCase() === "#eeeeee",
  );
  assert.ok(shapes.length > 0, "the control — no chevron outline was drawn");
  const inAny = (x: number, y: number) =>
    shapes.some((s) => {
      let inside = false;
      const poly = s.points;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i];
        const [xj, yj] = poly[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    });
  for (const l of ink) {
    const mx = (l.x1 + l.x2) / 2;
    const my = (l.y1 + l.y2) / 2;
    assert.ok(inAny(mx, my), `a hatch line runs outside every chevron drawn (${mx}, ${my})`);
  }
});

test("⚠ a rule's fill reaches a MILESTONE — polygon and circle alike", () => {
  const t = createTemplate("Milestone");
  const diamond = plot({ template: t, sheet: sheetRuled({ barFill: RAMP }), result });
  assert.ok(
    allOps(diamond).some((o) => o.op === "polygon" && o.gradient),
    "a milestone diamond flattened its gradient",
  );

  const circles = plot({
    template: { ...t, bar: { ...t.bar, milestoneShape: "circle" as const } },
    sheet: sheetRuled({ barFill: RAMP }),
    result,
  });
  const ramped = allOps(circles).filter((o) => o.op === "circle" && o.gradient);
  assert.ok(ramped.length > 0, "a circular milestone flattened its gradient");
});

test("⚠ a rule's fill reaches a HAIRLINE and a split bar's upper band", () => {
  // "Too thin to carry one" was the plotter deciding for the author while the
  // screen honoured it. Both shapes now go through the ordinary fill path.
  for (const shape of ["hairline", "split"] as const) {
    const out = plot({
      template: createTemplate(shape),
      sheet: sheetRuled({ barFill: RAMP, barShape: shape }),
      result,
    });
    assert.ok(
      allOps(out).some((o) => o.op === "rect" && o.gradient),
      `a ${shape} bar flattened its gradient`,
    );
  }
});

test("§3.5's bar height reaches the page, and a fraction under 1 stays inside its row", () => {
  const magenta = (out: ReturnType<typeof plot>) =>
    allOps(out)
      .filter((o) => o.op === "rect" && String(o.fill).toLowerCase() === "#ff00ff")
      .map((o) => o as Extract<DrawOp, { op: "rect" }>);

  const t = createTemplate("Height");
  const short = magenta(plot({ template: t, sheet: sheetRuled({ barFill: "#ff00ff", barHeight: 0.2 }), result }));
  const tall = magenta(plot({ template: t, sheet: sheetRuled({ barFill: "#ff00ff", barHeight: 0.8 }), result }));
  assert.ok(short.length > 0 && tall.length > 0, "the control — both rules painted bars");
  assert.ok(
    tall[0].h > short[0].h * 3,
    `0.8 of a row must be much taller than 0.2 — got ${tall[0].h} against ${short[0].h}`,
  );
  // ⚠ Read the expected value rather than a ratio: the fraction is of the ROW,
  // and asserting only "taller" would pass for a bar that grew by a pixel.
  assert.ok(Math.abs(tall[0].h / short[0].h - 4) < 0.35, "0.8 : 0.2 is four to one");
});

test("⚠ a bar height above 1 grows the ROW — in the plotted grid as well as the timeline", () => {
  // The screen's rule, on a page. A fraction above 1 is not clamped: the row
  // grows to fit the bar, so a tall bar never overdraws its neighbours and the
  // two halves of the page stay row-for-row aligned — which is the property the
  // on-screen version of this exists to protect.
  const t = createTemplate("Grown");
  t.bar.labels.right.columnId = null;

  /** The pitch between successive rows, measured on the TIMELINE half. */
  const barPitch = (out: ReturnType<typeof plot>) => {
    const ys = allOps(out)
      .filter((o) => o.op === "rect" && String(o.fill).toLowerCase() === "#ff00ff")
      .map((o) => (o as Extract<DrawOp, { op: "rect" }>).y)
      .sort((a, b) => a - b);
    return ys.length > 1 ? ys[1] - ys[0] : 0;
  };
  /** The pitch between successive rows, measured on the GRID half. */
  const textPitch = (out: ReturnType<typeof plot>) => {
    const ys = allOps(out)
      .filter((o): o is TextOp => o.op === "text" && o.baseline === "middle" && o.anchor === undefined)
      .map((o) => o.y)
      .sort((a, b) => a - b);
    const gaps = ys.slice(1).map((y, i) => y - ys[i]).filter((g) => g > 0.5);
    return gaps.length ? Math.min(...gaps) : 0;
  };

  const plain = plot({ template: t, sheet: sheetRuled({ barFill: "#ff00ff" }), result });
  const grown = plot({ template: t, sheet: sheetRuled({ barFill: "#ff00ff", barHeight: 2 }), result });

  assert.ok(barPitch(plain) > 0 && textPitch(plain) > 0, "the control — both halves drew rows");
  assert.equal(
    Math.round(barPitch(plain)),
    Math.round(textPitch(plain)),
    "the control — the two halves are one view before anything grows",
  );
  assert.ok(
    barPitch(grown) > barPitch(plain) * 1.8,
    `a 2x bar must roughly double the row pitch — got ${barPitch(grown)} against ${barPitch(plain)}`,
  );
  assert.equal(
    Math.round(barPitch(grown)),
    Math.round(textPitch(grown)),
    "⚠ the grid half did not grow with the timeline half — the two came apart",
  );
});

test("⚠ §12.7's `override` withholds the bar HEIGHT too, so the pages do not shift", () => {
  // Height is the one property that changes PAGINATION, so a leak past
  // `override` moves every page break in the deliverable, not just a colour.
  const ruled = sheetRuled({ barHeight: 3 });
  // ⚠ Rows big enough that the page actually runs out of them. The demo sheet
  // is eight rows and fits on an A3 three times over, so at the default type
  // size "it re-paginated" was never going to be observable — the control
  // caught that, not the assertion.
  const big = (name: string) => {
    const t = createTemplate(name);
    t.type.cell = 40;
    return t;
  };
  const inherit = big("I");
  const override = big("O");
  override.bar.sheetFormatting = "override";

  const plain = plot({ template: big("P"), sheet, result });
  const grown = plot({ template: inherit, sheet: ruled, result });
  const withheld = plot({ template: override, sheet: ruled, result });

  assert.ok(grown.pageCount > plain.pageCount, "the control — a 3x row really does re-paginate");
  assert.equal(withheld.pageCount, plain.pageCount, "the sheet's bar height leaked past `override`");
});

test("an unruled sheet plots at exactly the height the TEMPLATE asks for", () => {
  // ⚠ The fallback is the template's `bar.height`, not the screen's default
  // fraction. §12.5: a page is not obliged to look like the screen.
  const t = createTemplate("Template height");
  t.bar.height = 0.9;
  const thin = createTemplate("Thin");
  thin.bar.height = 0.3;

  /**
   * ⚠ Finding the bars by colour took two goes, and both misses were the probe.
   *
   * `template.bar.fill` is read by NOTHING — the colour comes from the palette
   * (see HANDOFF) — and matching the palette's `bar` then found only the legend
   * swatches, because almost every row in the demo programme is critical and
   * draws in `palette.critical`. A rule that sets the colour and nothing else
   * marks the bars unambiguously while leaving the height to the template,
   * which is the thing under test.
   */
  const heightOf = (template: OutputTemplate) =>
    Math.max(
      0,
      ...allOps(plot({ template, sheet: sheetRuled({ barFill: "#ff00ff" }), result }))
        .filter((o) => o.op === "rect" && String(o.fill).toLowerCase() === "#ff00ff")
        .map((o) => (o as Extract<DrawOp, { op: "rect" }>).h),
    );
  const fat = heightOf(t);
  const lean = heightOf(thin);
  assert.ok(fat > 0 && lean > 0, "the control — both templates drew a bar");
  assert.ok(Math.abs(fat / lean - 3) < 0.3, "0.9 : 0.3 is three to one");
});

// ---------------------------------------------------------------------------
// §3.5's CELL properties — the plotted grid drew every cell in `palette.text`
// ---------------------------------------------------------------------------

const rects = (out: ReturnType<typeof plot>, fill: string) =>
  allOps(out)
    .filter((o) => o.op === "rect" && String(o.fill).toLowerCase() === fill)
    .map((o) => o as Extract<DrawOp, { op: "rect" }>);

test("§3.5's background, text colour, bold and italic reach the plotted grid", () => {
  // The plotted grid drew every cell in `palette.text` at one weight, so
  // "`Total Float < 5d AND Critical = false` → amber row" — §3.5's own worked
  // example — printed as an ordinary row.
  const plain = plot({ template: createTemplate("Plain"), sheet, result });
  assert.equal(rects(plain, "#ff00ff").length, 0, "the control — nothing magenta unruled");
  assert.equal(
    allOps(plain).filter((o) => o.op === "text" && (o.italic || o.weight === 700)).length,
    0,
    "the control — nothing bold-700 or italic unruled",
  );

  const out = plot({
    template: createTemplate("Ruled"),
    sheet: sheetRuled({ background: "#ff00ff", textColor: "#00ff00", bold: true, italic: true }),
    result,
  });
  assert.ok(rects(out, "#ff00ff").length > 0, "the rule's cell background never reached the page");
  const styled = allOps(out).filter((o): o is TextOp => o.op === "text" && o.fill === "#00ff00");
  assert.ok(styled.length > 0, "the rule's text colour never reached a cell");
  assert.ok(styled.every((o) => o.weight === 700), "the rule's bold was dropped");
  assert.ok(styled.every((o) => o.italic === true), "the rule's italic was dropped");
});

test("⚠ a COLUMN-SCOPED rule paints that column's cells and no others", () => {
  // §3.5 — "scoped to the whole row or named columns". A column-scoped rule that
  // painted the whole row would be a different rule from the one written.
  const nameCol = sheet.columns[0].id;
  const scoped = {
    ...sheet,
    formatRules: [
      FormatRuleSchema.parse(
  {
          id: "rul_scoped",
          name: "Name column only",
          enabled: true,
          columnIds: [nameCol],
          condition: { combinator: "and" as const, conditions: [] },
          format: { background: "#ff00ff" },
        }
      ),
    ],
  } as typeof sheet;

  const wide = plot({ template: createTemplate("Row"), sheet: sheetRuled({ background: "#ff00ff" }), result });
  const narrow = plot({ template: createTemplate("Col"), sheet: scoped, result });
  assert.ok(rects(narrow, "#ff00ff").length > 0, "the scoped rule painted nothing at all");
  assert.ok(
    rects(wide, "#ff00ff").length > rects(narrow, "#ff00ff").length,
    "a row-scoped rule must paint more cells than a one-column rule",
  );
  const xs = new Set(rects(narrow, "#ff00ff").map((o) => Math.round(o.x)));
  assert.equal(xs.size, 1, "a one-column rule painted cells in more than one column");
});

test("⚠ a cell background is drawn BEFORE the row's separator line", () => {
  // Paint order is array order and there are no z-indices — a background pushed
  // after the separator paints over it and the row loses its bottom edge.
  const out = plot({
    template: createTemplate("Ordered"),
    sheet: sheetRuled({ background: "#ff00ff" }),
    result,
  });
  const ops = out.pages[0].ops;
  const bgAt = ops.findIndex((o) => o.op === "rect" && String(o.fill).toLowerCase() === "#ff00ff");
  assert.ok(bgAt >= 0, "the control — a background was drawn");
  const bg = ops[bgAt] as Extract<DrawOp, { op: "rect" }>;
  // ⚠ THIS row's separator, at the bottom of THIS cell. Taking the first
  // horizontal line on the page instead finds one in the timescale header,
  // drawn long before the grid — which is what my first version of this
  // assertion actually measured.
  const lineAt = ops.findIndex(
    (o) => o.op === "line" && o.y1 === o.y2 && Math.abs(o.y1 - (bg.y + bg.h)) < 0.01,
  );
  assert.ok(lineAt >= 0, "the control — the row's own separator is on the page");
  assert.ok(bgAt < lineAt, "the background would paint over the grid line");
});

test("⚠ §12.7's `override` withholds the CELL formatting too", () => {
  // The switch is stored under `bar` but §12.7 says "the sheet's screen
  // formatting" — one list. Honouring it on the bars and ignoring it on the
  // cells would carry the scheduler's amber rows onto the client's A3 anyway.
  const ruled = sheetRuled({ background: "#ff00ff", bold: true });
  const t = createTemplate("Override");
  t.bar.sheetFormatting = "override";

  assert.ok(
    rects(plot({ template: createTemplate("I"), sheet: ruled, result }), "#ff00ff").length > 0,
    "the control — it reaches the page when inheriting",
  );
  const out = plot({ template: t, sheet: ruled, result });
  assert.equal(rects(out, "#ff00ff").length, 0, "the sheet's cell background leaked past `override`");
  assert.equal(
    allOps(out).filter((o) => o.op === "text" && o.weight === 700).length,
    0,
    "the sheet's bold leaked past `override`",
  );
});

test("⚠ on a mono or print-safe palette a rule's TEXT colour is dropped, not mapped", () => {
  // The variant transforms are built for fills: print-safe pulls a colour toward
  // white and mono flattens hue to luma, either of which can leave text
  // unreadable ON white paper. The background still carries the distinction.
  const ruled = sheetRuled({ background: "#ff00ff", textColor: "#f5b301" });
  const colour = createTemplate("Colour");
  const mono = createTemplate("Mono");
  mono.palette.variant = "mono";

  const inColour = allOps(plot({ template: colour, sheet: ruled, result }));
  assert.ok(
    inColour.some((o) => o.op === "text" && o.fill === "#f5b301"),
    "the control — the authored colour is used as-is on a colour palette",
  );

  const inMono = allOps(plot({ template: mono, sheet: ruled, result }));
  assert.equal(
    inMono.some((o) => o.op === "text" && o.fill === "#f5b301"),
    false,
    "an amber text colour survived onto a monochrome plot",
  );
  // The background DID come through, greyed — that is what carries the meaning.
  assert.ok(
    inMono.some((o) => o.op === "rect" && /^#[0-9a-f]{6}$/i.test(String(o.fill)) && String(o.fill) !== "#ff00ff"),
    "the control — the background is still drawn, mapped through the variant",
  );
});

test("§12.7 — bar height scaled from a numeric column, normalized across the SHEET", () => {
  // §3.5's own worked example: "Bar height scales with the Budget column,
  // normalized across the sheet."
  const budgetSheet = structuredClone(sheet);
  // ⚠ Built through the factory so the brand and every defaulted field are real,
  // rather than cast on from a literal that had drifted from `Column`.
  const budget = { ...createColumn("Budget", "number"), width: 90 };
  budgetSheet.columns = [...budgetSheet.columns, budget];
  // Ascending budgets down the sheet, so a correct scale draws ascending bars.
  budgetSheet.rows = budgetSheet.rows.map((r, i) => ({ ...r, cells: { ...r.cells, [budget.id]: (i + 1) * 1000 } }));

  const t = createTemplate("Scaled");
  t.bar.heightBy = budget.id;
  t.bar.height = 0.9;
  t.bar.heightMin = 0.2;

  const ruled = { ...budgetSheet, formatRules: sheetRuled({ barFill: "#ff00ff" }).formatRules };
  const heights = allOps(plot({ template: t, sheet: ruled, result }))
    .filter((o) => o.op === "rect" && String(o.fill).toLowerCase() === "#ff00ff")
    .map((o) => (o as Extract<DrawOp, { op: "rect" }>).h);

  assert.ok(heights.length > 2, "the control — several bars drew");
  // ⚠ Read the expected VALUES, not just "they differ": the smallest budget must
  // land on the floor and the largest on the fixed height, or the scale is
  // arbitrary and merely looks data-driven.
  const min = Math.min(...heights);
  const max = Math.max(...heights);
  assert.ok(max > min * 2, `a 1000→8000 spread must show — got ${min} to ${max}`);

  // The control that matters: WITHOUT the binding every bar is the same height.
  const fixed = createTemplate("Fixed");
  fixed.bar.height = 0.9;
  const flat = allOps(plot({ template: fixed, sheet: ruled, result }))
    .filter((o) => o.op === "rect" && String(o.fill).toLowerCase() === "#ff00ff")
    .map((o) => (o as Extract<DrawOp, { op: "rect" }>).h);
  assert.equal(new Set(flat.map((h) => Math.round(h))).size, 1, "unbound, every bar is one height");
});

test("⚠ a §3.5 RULE's bar height beats §12.7's column binding", () => {
  // Same precedence as every other property: a rule beats the template. Someone
  // who writes "delayed rows are 1.5x" means it whether or not the template is
  // also scaling by budget.
  const t = createTemplate("Both");
  t.bar.heightBy = sheet.columns.find((c) => c.system === "duration")!.id;
  t.bar.height = 0.9;
  const ruled = sheetRuled({ barFill: "#ff00ff", barHeight: 0.35 });
  const heights = allOps(plot({ template: t, sheet: ruled, result }))
    .filter((o) => o.op === "rect" && String(o.fill).toLowerCase() === "#ff00ff")
    .map((o) => (o as Extract<DrawOp, { op: "rect" }>).h);
  assert.ok(heights.length > 1);
  assert.equal(new Set(heights.map((h) => Math.round(h))).size, 1, "the rule flattened them all");
});

test("⚠ a column the sheet does not have leaves every bar at the fixed height", () => {
  // A template is data (invariant 5) and may name a column from another sheet.
  // The plotter never throws on one, and must not draw a page of hairlines.
  const t = createTemplate("Missing");
  t.bar.heightBy = "col_not_here";
  t.bar.height = 0.9;
  const ruled = sheetRuled({ barFill: "#ff00ff" });
  const heights = allOps(plot({ template: t, sheet: ruled, result }))
    .filter((o) => o.op === "rect" && String(o.fill).toLowerCase() === "#ff00ff")
    .map((o) => (o as Extract<DrawOp, { op: "rect" }>).h);
  assert.ok(heights.length > 1);
  assert.equal(new Set(heights.map((h) => Math.round(h))).size, 1);
});
// ---------------------------------------------------------------------------
// §12.5 — the template's own bar colour. `bar.fill`, finally wired.
// ---------------------------------------------------------------------------

/**
 * ⚠ **`demoSheet` cannot test any of this on its own, and that nearly produced
 * four tests that passed for the wrong reason.**
 *
 * Every row of the demo programme is CRITICAL — all eight, verified — so
 * criticality wins the fill race on every bar and nothing below it in the
 * precedence chain is ever reached. Worse, the first version of these tests
 * asserted `palette.bar` reached a bar and PASSED: it had matched the legend
 * swatch, which is drawn from the palette regardless of what any bar does. That
 * is the same trap recorded above for `template.bar.fill` and in HANDOFF.
 *
 * So: a fixture with genuine slack, and `showLegend` off wherever a palette
 * colour is the thing under test. The first assertion in the helper is the
 * control that the row really is non-critical — if the engine ever changes its
 * mind, these tests must fail rather than quietly stop testing anything.
 */
function sheetWithSlack() {
  const nameCol = sheet.columns[0].id;
  const durCol = sheet.columns.find((c) => c.system === "duration")!.id;
  const predCol = sheet.columns.find((c) => c.system === "predecessors")!.id;
  const excavate = sheet.rows.find((r) => r.cells[nameCol] === "Excavate")!;
  const sub = sheet.rows.find((r) => r.cells[nameCol] === "Substructure")!;
  // A one-day task hanging off the first activity with nothing after it: it
  // finishes weeks before the programme does, so it carries real total float.
  const slack = {
    ...structuredClone(excavate),
    id: "row_slack_probe" as (typeof sheet.rows)[number]["id"],
    parentId: sub.id,
    cells: {
      [nameCol]: "Order ironmongery",
      [durCol]: "1d",
      [predCol]: [`${excavate.id}:FS:0`],
    },
  };
  const withSlack = { ...sheet, rows: [...sheet.rows, slack] };
  const r = scheduleSheet(withSlack)!;
  const task = r.tasks.get("row_slack_probe");
  assert.ok(task, "the slack row did not schedule");
  assert.equal(task!.critical, false, "the control — the slack row must NOT be critical");
  return { sheet: withSlack, result: r };
}

function plotSlack(mutate: (t: OutputTemplate) => void) {
  const { sheet: s, result: r } = sheetWithSlack();
  const t = createTemplate("Slack");
  // ⚠ Off, so a palette colour found on the page is a BAR and not a swatch.
  t.showLegend = false;
  mutate(t);
  return plot({ template: t, sheet: s, result: r });
}

const rectsFilled = (out: ReturnType<typeof plot>, hex: string) =>
  allOps(out).filter((o) => o.op === "rect" && String(o.fill).toLowerCase() === hex.toLowerCase());

test("a template's own bar colour reaches a non-critical bar", () => {
  // The CONTROL: nothing is this colour without the template asking.
  const plain = plotSlack(() => {});
  assert.equal(rectsFilled(plain, "#7b2ff7").length, 0, "the control — nothing is purple by default");

  const out = plotSlack((t) => {
    t.bar.fill = "#7b2ff7";
  });
  assert.ok(rectsFilled(out, "#7b2ff7").length > 0, "the template's colour never reached a bar");
});

/**
 * ⚠ The precedence, which is the whole reason this field could be wired safely.
 * A template stating its bar colour must not erase the critical path — a
 * deliverable that hides the critical path is worse than one with dull bars.
 */
test("⚠ the critical path still beats the template's own colour", () => {
  const out = plotSlack((t) => {
    t.bar.fill = "#7b2ff7";
    t.palette.critical = "#ff0000";
  });
  assert.ok(rectsFilled(out, "#ff0000").length > 0, "the template's fill erased the critical path");
  // And the purple is still there on the one row that is not critical, so this
  // test cannot pass by the template's colour being ignored altogether.
  assert.ok(rectsFilled(out, "#7b2ff7").length > 0, "the template's colour vanished entirely");
});

test("⚠ a §3.5 rule still beats the template's own colour", () => {
  const t = createTemplate("Ruled");
  t.showLegend = false;
  t.bar.fill = "#7b2ff7";
  const out = plot({ template: t, sheet: sheetRuled({ barFill: "#00ff00" }), result });
  assert.ok(rectsFilled(out, "#00ff00").length > 0, "the rule lost to the template");
  assert.equal(rectsFilled(out, "#7b2ff7").length, 0, "the template painted over a rule");
});

test("⚠ a summary bar keeps the palette's summary colour — one fill cannot speak for both", () => {
  const out = plotSlack((t) => {
    t.bar.fill = "#7b2ff7";
    t.palette.summary = "#123456";
  });
  assert.ok(rectsFilled(out, "#123456").length > 0, "the template's fill flattened the hierarchy");
});

test("null means inherit — the palette still decides when the template says nothing", () => {
  const out = plotSlack((t) => {
    t.bar.fill = null;
    t.palette.bar = "#abcdef";
  });
  assert.ok(rectsFilled(out, "#abcdef").length > 0, "the palette's bar colour was not used");
});

// ---------------------------------------------------------------------------
// §12.7's split and banded, through the whole pipeline
// ---------------------------------------------------------------------------

test("a split bar draws two bands, and its second colour is honoured", () => {
  const out = plotSlack((t) => {
    t.bar.shape = "split";
    t.bar.fill = "#7b2ff7";
    t.bar.fillAlt = "#00ff00";
  });
  assert.ok(rectsFilled(out, "#7b2ff7").length > 0, "the upper band is missing");
  assert.ok(rectsFilled(out, "#00ff00").length > 0, "the lower band is missing");
});

/**
 * ⚠ §12.7: "with only one binding set, the lower band is drawn in the same fill at
 * reduced emphasis rather than left empty". A half-drawn bar reads as a rendering
 * fault, so the fallback IS the behaviour, not a nicety.
 */
test("⚠ a split bar with no second colour still draws its lower band", () => {
  const out = plotSlack((t) => {
    t.bar.shape = "split";
    t.bar.fill = "#7b2ff7";
    t.bar.fillAlt = null;
  });
  const bands = rectsFilled(out, "#7b2ff7");
  assert.ok(bands.length >= 2, "only one band was drawn — page would show through the bar");
  assert.ok(
    bands.some((b) => (b.opacity ?? 1) < 1),
    "the lower band was drawn at full emphasis, so the split is invisible",
  );
});

test("a banded bar draws a band, and its second colour is honoured", () => {
  const out = plotSlack((t) => {
    t.bar.shape = "banded";
    t.bar.fillAlt = "#00ff00";
  });
  assert.ok(rectsFilled(out, "#00ff00").length > 0, "the band never drew");
});

test("⚠ a banded bar with no second colour derives a VISIBLE band", () => {
  // The failure this guards: a fixed darkening factor is invisible on an already
  // dark bar, so the shape silently stops existing.
  const out = plotSlack((t) => {
    t.bar.shape = "banded";
    t.bar.fill = "#101010";
    t.bar.fillAlt = null;
    t.palette.critical = "#101010";
    t.palette.summary = "#101010";
    t.palette.bar = "#101010";
  });
  const other = allOps(out).filter(
    (o) => o.op === "rect" && "h" in o && String(o.fill ?? "").length > 0 && String(o.fill).toLowerCase() !== "#101010",
  );
  assert.ok(other.length > 0, "a dark bar's band came out the same colour as the bar");
});

// ---- §12.8's progress line on the page -------------------------------------
//
// ⚠⚠ It drew on the Gantt and NOWHERE ELSE until 2026-08-11, while ROADMAP 5.4
// correctly said so and §6.2 listed it among the five overlays. The assertions
// that matter are that it is OFF by default, that it agrees with the screen's
// own module, and that it is omitted rather than pinned when it cannot be placed.

const polylines = (page: PlottedPage) => page.ops.filter((o) => o.op === "polyline");

test("⚠ the progress line is OFF by default — a report must not gain a statement", () => {
  // Turning it on for every existing template would put "who is behind" on client
  // A3s nobody chose to put it on. §12.5: the page is not the working view.
  const off = plotWith(() => {});
  const on = plotWith((t) => {
    t.showProgressLine = true;
  });
  assert.ok(
    polylines(on.pages[0]).length > polylines(off.pages[0]).length,
    "enabling it drew nothing new",
  );
});

test("⚠⚠ the page and the SCREEN agree — one decision, not two derivations", () => {
  // `progressLine.ts` is a decision about what a row's point MEANS (outstanding
  // work, not the literal front). Two implementations would eventually disagree
  // about who is late, on screen and on paper — §12.5 permits a page to LOOK
  // different, never to DISAGREE.
  const page = plotWith((t) => {
    t.showProgressLine = true;
  }).pages[0];
  const line = polylines(page).at(-1)!;
  const t = createTemplate("Agree");
  t.showProgressLine = true;
  const points = progressLine({
    rows: rowsFor(t, sheet).map((r) => ({ id: String(r.row.id), result: result.tasks.get(r.row.id) })),
    dataDate: "2026-01-12",
    calendarFor: () => undefined,
  });
  // One vertex per row the module reports, plus the two anchors at the data date.
  assert.equal(
    line.points.length,
    points.length + 2,
    "the page drew a different number of vertices than the shared module produced",
  );
});

test("⚠ it starts and ends AT THE DATA DATE, so tiles meet across a page break", () => {
  const page = plotWith((t) => {
    t.showProgressLine = true;
  }).pages[0];
  const line = polylines(page).at(-1)!;
  const first = line.points[0];
  const last = line.points[line.points.length - 1];
  assert.equal(first[0], last[0], "the two anchors are not on the same x");
  assert.ok(last[1] > first[1], "the line runs top to bottom");
});

/**
 * ⚠ Counted DIFFERENTIALLY — with the flag off, then on — because §6.2's
 * relationship lines are polylines too. An absolute `length === 0` looked like a
 * defect on the first run and was a bad probe: the links were the polylines.
 */
const extraPolylines = (t: OutputTemplate, dataDate?: string): number => {
  const off = { ...t, showProgressLine: false };
  const args = { sheet, result, ...(dataDate ? { dataDate } : {}) };
  return (
    polylines(plot({ template: t, ...args }).pages[0]).length -
    polylines(plot({ template: off, ...args }).pages[0]).length
  );
};

test("⚠⚠ NO data date means no line — never a line at an assumed date", () => {
  const t = createTemplate("No data date");
  t.showProgressLine = true;
  assert.equal(extraPolylines(t), 0, "a line was drawn with no data date to anchor it");
});

test("⚠ a data date outside the page's window is OMITTED, not pinned to an edge", () => {
  // `dateLine`'s rule, and for its reason: a line pinned to an edge points
  // confidently at the wrong day.
  const t = createTemplate("Far date");
  t.showProgressLine = true;
  assert.equal(extraPolylines(t, "2035-01-01"), 0, "the line was pinned rather than omitted");
});

test("⚠ and with a data date INSIDE the window it does draw — the control for the two above", () => {
  const t = createTemplate("In window");
  t.showProgressLine = true;
  assert.equal(extraPolylines(t, "2026-01-12"), 1);
});

test("⚠ it does not share the data-date line's colour — two overlays read against each other", () => {
  const page = plotWith((t) => {
    t.showProgressLine = true;
    t.showDataDate = true;
  }).pages[0];
  const line = polylines(page).at(-1)!;
  const dataDateLine = page.ops.find((o) => o.op === "line" && o.dash);
  if (dataDateLine && "stroke" in dataDateLine) {
    assert.notEqual(line.stroke, dataDateLine.stroke, "the two overlays are indistinguishable");
  }
});

/**
 * §12.7's `inside` bar label — the twin of the Gantt defect fixed on
 * 2026-08-13, and the one surface where the SUITE can see it.
 *
 * The Gantt draws to a canvas, so its version of this had to be verified by
 * sampling pixels in a running app. The plot emits `DrawOp`s, so the colour a
 * label will be printed in is an ordinary value here — assert on it.
 *
 * ⚠⚠ `palette.text` is a colour chosen against PAPER, and `inside` is the one
 * slot drawn ON the bar. Measured on the shipped palette: 3.29:1 on the default
 * bar, 3.14 on critical, **2.26 on summary** — all under AA for text.
 */
function contrastOf(a: string, b: string): number {
  const ch = (h: string) => {
    const c = h.replace("#", "");
    const full = c.length === 3 ? [...c].map((x) => x + x).join("") : c;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  };
  const lum = (h: string) =>
    ch(h)
      .map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      })
      .reduce((acc, v, i) => acc + [0.2126, 0.7152, 0.0722][i] * v, 0);
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The filled rect the label is actually printed on top of.
 *
 * ⚠ Found by CONTAINMENT, not by taking the first filled rect — the first is
 * the page background, and comparing a label against white reports 1.07:1 and
 * looks exactly like the defect this test is for. That was the first version of
 * this test, and it failed for a reason that had nothing to do with the code.
 */
function rectUnder(out: ReturnType<typeof plot>, label: TextOp): string | null {
  for (const p of out.pages) {
    if (!p.ops.includes(label)) continue;
    let best: { area: number; fill: string } | null = null;
    for (const o of p.ops) {
      if (o.op !== "rect" || typeof o.fill !== "string") continue;
      if (label.x < o.x || label.x > o.x + o.w || label.y < o.y || label.y > o.y + o.h) continue;
      const area = o.w * o.h;
      // The SMALLEST containing rect is the bar; the largest is the page.
      if (!best || area < best.area) best = { area, fill: o.fill };
    }
    return best ? best.fill : null;
  }
  return null;
}

const insideLabels = (out: ReturnType<typeof plot>, text: string): TextOp[] =>
  out.pages
    .flatMap((p) => p.ops)
    .filter((o): o is TextOp => o.op === "text" && o.text === text && o.anchor === "middle");

test("⚠⚠ an inside bar label is readable on the bar it is printed on", () => {
  const durationId = sheet.columns.find((c) => c.name === "Duration")!.id;
  const out = plotWith((t) => {
    t.bar.labels.inside = { columnId: durationId, size: null, color: null };
  });
  const labels = insideLabels(out, "5d");
  assert.ok(labels.length > 0, "the inside slot emitted no label — the fixture is not exercising it");

  let checked = 0;
  for (const label of labels) {
    const under = rectUnder(out, label);
    if (!under) continue; // a label whose bar is clipped off the page proves nothing
    checked++;
    const ratio = contrastOf(label.fill, under);
    assert.ok(ratio >= 4.5, `inside label ${label.fill} on bar ${under} = ${ratio.toFixed(2)}:1`);
  }
  assert.ok(checked > 0, "no label sat on a bar — the containment search found nothing");
});

test("⚠ an author's own slot colour still wins — this fills a gap, it does not override", () => {
  // The whole reason this needed no schema change and no migration: `color`
  // defaults to null, which is genuinely "unset" rather than a value the schema
  // supplied. If deriving ever beat an explicit choice it WOULD be a migration.
  const durationId = sheet.columns.find((c) => c.name === "Duration")!.id;
  const out = plotWith((t) => {
    t.bar.labels.inside = { columnId: durationId, size: null, color: "#123456" };
  });
  const labels = insideLabels(out, "5d");
  assert.ok(labels.length > 0);
  for (const label of labels) assert.equal(label.fill, "#123456");
});

test("⚠ the RIGHT slot is untouched — it sits on the page, where palette.text is correct", () => {
  // Guarding the blast radius. The right slot is on by default (`__name`), so
  // this is not vacuous the way a left-slot assertion was: the left label had
  // no room in this fixture and emitted nothing, which passes an "is it
  // unchanged" test without testing anything.
  const t = createTemplate("Right slot");
  const out = plot({ template: t, sheet, result, dataDate: "2026-01-12" });
  const named = out.pages
    .flatMap((p) => p.ops)
    .filter((o): o is TextOp => o.op === "text" && o.text === "Excavate");
  assert.ok(named.length > 0, "the right slot emitted nothing — the fixture is wrong");
  for (const op of named) assert.equal(op.fill, t.palette.text);
});

/* --- §12.6's index sheet -------------------------------------------------- */

/** A template that genuinely tiles the demo programme across several sheets. */
const tiled = (t: ReturnType<typeof createTemplate>) => {
  t.page.fitToPages = null;
  t.page.mmPerDay = 14;
};

test("§12.6 — a tiled plot carries an index sheet, and a one-page plot does not", () => {
  // ⚠ A sheet in front of a single page saying "page 1 of 1" is a printing cost
  // and no information, which is why this is conditional rather than always on.
  const one = plotWith(() => {});
  assert.equal(one.pages.length, 1, "the control must be a single page");
  assert.equal(one.pages[0].index, 1, "a one-page plot gained an index sheet");

  const many = plotWith(tiled);
  assert.ok(many.pages.length > 2, "the fixture must actually tile");
  assert.equal(many.pages[0].index, 0, "the index sheet is not first");
  assert.equal(many.pages.filter((p) => p.index === 0).length, 1, "more than one index sheet");
});

test("⚠⚠ §12.11 — `pages.length` is NOT the sheet count a page anchor can name", () => {
  /**
   * ⚠⚠ **This pinned a defect found by DRIVING, not by the suite.** §12.11's
   * page scope compares `onPage` against `PageLayout.index`, which runs 1..n
   * over the programme's own sheets — but the index sheet is a member of
   * `pages` with `index: 0`, so `pages.length` is one MORE than the highest
   * number an annotation can be pinned to. The settings panel was handed
   * `pages.length` and would have told an author that a sheet exists which
   * nothing plots on: a correct number in the wrong space, invisible to any
   * test that only checks a count is positive.
   *
   * ⚠ `pages[0].total` is the answer with and without an index, which is the
   * property worth pinning — not the arithmetic that happens to relate them.
   */
  const many = plotWith(tiled);
  assert.ok(many.pages.length > 2, "the fixture must actually tile, or this guard proves nothing");
  const sheets = many.pages.filter((p) => p.index > 0);
  assert.equal(
    many.pages.length,
    sheets.length + 1,
    "the index sheet must be the one page that is not a numbered sheet",
  );
  assert.equal(many.pages[0].total, sheets.length, "the index sheet must carry the PROGRAMME's count");
  assert.notEqual(
    many.pages[0].total,
    many.pages.length,
    "if these ever agree, the trap this guard describes has gone and so should the guard",
  );
  // And the control: with no index sheet the same expression is still right.
  const one = plotWith(() => {});
  assert.equal(one.pages[0].total, one.pages.filter((p) => p.index > 0).length);
  assert.equal(one.pages[0].total, one.pages.length, "an un-indexed plot's two counts DO agree");
});

test("⚠⚠ the programme pages keep the numbers printed in their own captions", () => {
  /**
   * The index refers to captions already on the pages — "Page 7 of 11". If
   * inserting the index renumbered them, it would be a map of a plot nobody has.
   * So the document holds N+1 sheets while the programme is still 1…N of N.
   */
  const out = plotWith(tiled);
  const programme = out.pages.filter((p) => p.index !== 0);
  assert.deepEqual(
    programme.map((p) => p.index),
    programme.map((_, i) => i + 1),
    "the programme pages were renumbered",
  );
  for (const p of programme) {
    assert.equal(p.total, programme.length, "a page's total counts the index sheet");
  }
  assert.equal(out.pages.length, programme.length + 1);
});

test("the index names every sheet in the set — a map missing a tile is worse than none", () => {
  const out = plotWith(tiled);
  const index = out.pages[0];
  const printed = index.ops
    .filter((o): o is Extract<typeof o, { op: "text" }> => o.op === "text")
    .map((o) => o.text);
  const programme = out.pages.filter((p) => p.index !== 0);
  for (const p of programme) {
    assert.ok(
      printed.includes(String(p.index)),
      `page ${p.index} is in the set and not on the index sheet`,
    );
  }
  // And the grid it claims must match the set it maps.
  const { across, down } = tileGrid(
    layoutPages({
      template: (() => { const t = createTemplate("x"); tiled(t); return t; })(),
      totalDays: 1,
      rowCount: 1,
      rowHeightPx: 10,
      headerHeightPx: 10,
      legendHeightPx: 0,
      footerHeightPx: 0,
      titleHeightPx: 10,
    }),
  );
  assert.ok(across >= 1 && down >= 1);
});

test("⚠⚠ §12.6 — what a TILE says, not merely that the index sheet has pages on it", () => {
  /**
   * ⚠⚠ **`indexSheet.ts` had no test file at all.** It has been constructed on
   * every run of `plotWith(tiled)` since it shipped, and every assertion above
   * reads page BOOKKEEPING — `index`, `total`, `pages.length`. **Not one read
   * `pages[0].ops`**, so the three things a tile actually draws — its number,
   * its rows and its dates — were unpinned.
   *
   * ⚠ The template is built here rather than through `plotWith` only so the
   * palette is in hand to pick the tile rects out; the fixture is `tiled`, the
   * same one the tests above run.
   */
  const t = createTemplate("Test");
  tiled(t);
  const out = plot({ template: t, sheet, result, dataDate: "2026-01-12" });
  const index = out.pages[0];
  assert.equal(index.index, 0, "pages[0] is not the index sheet — the fixture stopped tiling");

  /**
   * ⛔⛔ **PRECONDITION: THE PAGE MUST NOT BE SQUARE.** `indexSheet.ts` sizes a
   * cell as `cellW = min(availW/across, (availH/down)*pageAspect)` and then
   * `cellH = cellW / pageAspect`, so the two are EQUAL exactly when
   * `pageAspect === 1`. On a square page the tile number's `Math.min` and its
   * `Math.max` return the same number and the size assertion below measures
   * nothing whatever it asserts.
   */
  const aspect = index.widthPx / index.heightPx;
  assert.notEqual(aspect, 1, "a square index page makes the cell's min and max coincide");

  // A tile is the only stroked rect on the sheet; the background carries no stroke.
  const first = index.ops.findIndex((o) => o.op === "rect" && o.stroke === t.palette.grid);
  assert.ok(first > 0, "no tile was drawn on the index sheet");
  const cell = index.ops[first] as Extract<DrawOp, { op: "rect" }>;
  // ⚠ The two captions are told apart by `y`, NOT by content — selecting "the dim
  // text op" returns two per tile. Taken in emission order and checked as such.
  const [number, rows, dates] = index.ops.slice(first + 1, first + 4) as TextOp[];
  assert.deepEqual(
    [number.op, rows.op, dates.op],
    ["text", "text", "text"],
    "a tile no longer emits number-then-rows-then-dates",
  );
  assert.ok(rows.y < dates.y, "the rows caption must sit ABOVE the dates caption");

  /**
   * The tile number is sized from the SMALLER cell dimension, so it fits the
   * cell in BOTH directions.
   * ⛔ Asserted as a VALUE against the cell the same tile drew — never against
   * ANOTHER tile's number, which is invariant under a mutation applied to every
   * tile alike and would pass with the size taken from the wrong dimension.
   */
  assert.ok(cell.h < cell.w, "this fixture's cells must be wider than tall for `min` to be the height");
  assert.equal(number.text, "1", "the first tile is not page 1");
  assert.equal(
    number.size,
    cell.h * 0.34,
    "the tile number is not sized from the SMALLER cell dimension — it will overflow the cell",
  );

  /**
   * ⛔⛔ **PRECONDITION: `fitText(..., cellW - 8, measure)` TRUNCATES.** A narrow
   * tile collapses `rows 1–25` and `rows 1–26` to the same ellipsis-terminated
   * stub, and an exact equality on the drawn caption would then hold for either
   * label. So before comparing: nothing was dropped, and there is room for a
   * caption two characters LONGER than the one drawn — which is the whole family
   * of labels an off-by-one on either endpoint can produce.
   */
  for (const c of [rows, dates]) {
    assert.ok(c.text.length > 0, "fitText dropped a caption entirely");
    assert.ok(!c.text.endsWith("…"), `the caption "${c.text}" was truncated — an equality on it proves nothing`);
    assert.ok(
      estimateTextWidth(c.text + "88", c.size) <= cell.w - 8,
      `the tile is too narrow for fitText to be transparent to a longer "${c.text}"`,
    );
  }
  // Both endpoints, exactly: either one off by a row is a map of a plot nobody printed.
  assert.equal(rows.text, "rows 1–8", "the tile names the wrong band of rows");
  // ⚠ The MONTH as well as the day. `MONTHS[Number(m) - 1]` off by one prints the
  // FOLLOWING month, which matches every date-shaped pattern and is simply wrong.
  assert.equal(dates.text, "5 Jan – 14 Jan", "the tile names the wrong dates");
});

test("the index sheet can be turned off", () => {
  const out = plotWith((t) => {
    tiled(t);
    t.showIndexSheet = false;
  });
  assert.equal(out.pages.some((p) => p.index === 0), false, "the flag did not withhold it");
});

/* --- §12.6's necking ------------------------------------------------------ */

/** The palette's summary colour — how a spine rect is told from a task bar. */
const SUMMARY_FILL = "#4b5563";
const spineRects = (out: ReturnType<typeof plot>) =>
  out.pages[0].ops.filter(
    (o): o is Extract<typeof o, { op: "rect" }> => o.op === "rect" && o.fill === SUMMARY_FILL,
  );

/** The demo, with a three-week hole punched into the phase by a lag. */
function sheetWithIdlePhase() {
  const s = demoSheet();
  const pred = s.columns.find((c) => c.system === "predecessors")!;
  // "Strip formwork" waits 20 days after Cure — real idle working days, not a weekend.
  const strip = s.rows.find((r) => String(r.cells[s.columns[0].id]) === "Strip formwork")!;
  const links = strip.cells[pred.id] as string[];
  strip.cells[pred.id] = links.map((l) => l.replace(/:(-?\d+)$/, ":20"));
  return s;
}

test("§12.6 — a collapsed summary with idle weeks necks, and the setting turns it off", () => {
  const sheet2 = sheetWithIdlePhase();
  const run = (neck: boolean) => {
    const t = createTemplate("neck");
    t.page.collapseToLevel = 1;
    t.bar.neck = neck;
    return plot({ template: t, sheet: sheet2, result: scheduleSheet(sheet2)!, dataDate: "2026-01-12" });
  };
  const off = spineRects(run(false));
  const on = spineRects(run(true));
  assert.ok(on.length > off.length, "the phase has idle weeks and drew as one unbroken span");
  /**
   * ⚠ The neck must be THINNER than the spine, or it is not a neck — it is the
   * same bar drawn in pieces, which looks identical and claims the same thing.
   *
   * ⚠⚠ The spine height comes from the CONTROL, not from `Math.max` over this
   * run. The first version of this assertion took the max across every
   * summary-coloured rect, which includes one of height 18.3 that is not a
   * spine at all — so the threshold was meaningless and the assertion passed
   * with the neck drawn at FULL height. Proved by breaking it and watching it
   * not fire.
   */
  const spineH = off.reduce((a, r) => (r.w > a.w ? r : a)).h;
  assert.ok(
    on.some((r) => r.h < spineH * 0.6),
    `no segment is drawn as a neck — heights ${on.map((r) => r.h).join(", ")} against a ${spineH} spine`,
  );
});

test("⚠ a weekend between children does NOT neck — that is the calendar", () => {
  // The unmodified demo's only gap is a weekend. Necking it would say the phase
  // pauses on a Saturday, and comb every summary on a year-long programme.
  const run = (neck: boolean) => {
    const t = createTemplate("neck");
    t.page.collapseToLevel = 1;
    t.bar.neck = neck;
    return plot({ template: t, sheet, result: result!, dataDate: "2026-01-12" });
  };
  assert.equal(
    spineRects(run(true)).length,
    spineRects(run(false)).length,
    "a weekend-only gap was necked",
  );
});

test("necking never applies when the children are DRAWN — the bar is not the only evidence", () => {
  const sheet2 = sheetWithIdlePhase();
  const t = createTemplate("neck");
  t.bar.neck = true; // and no collapse: every child is on the page
  const out = plot({ template: t, sheet: sheet2, result: scheduleSheet(sheet2)!, dataDate: "2026-01-12" });
  const heights = new Set(spineRects(out).map((r) => Math.round(r.h * 10)));
  assert.equal(heights.size <= 2, true, "the expanded summary was necked anyway");
});

/* --- §12.6's trim marks --------------------------------------------------- */

const lineOps = (out: ReturnType<typeof plot>) =>
  out.pages[0].ops.filter((o): o is Extract<typeof o, { op: "line" }> => o.op === "line");

test("§12.6 — trim marks appear only when there is a bleed to cut", () => {
  // ⚠ A trim mark on an untrimmed plot is a stray line at the corner of
  // somebody's A3, so the default must draw none.
  const plain = plotWith(() => {});
  const bled = plotWith((t) => {
    t.page.bleed = 4;
  });
  const corners = (out: ReturnType<typeof plot>) => {
    const p = out.pages[0];
    const b = 4 * (150 / 25.4);
    return lineOps(out).filter(
      (l) => Math.min(l.x1, l.x2) < b * 1.5 || Math.max(l.x1, l.x2) > p.widthPx - b * 1.5,
    );
  };
  assert.equal(corners(plain).length, 0, "an untrimmed plot drew trim marks");
  assert.equal(corners(bled).length >= 8, true, "no trim marks for a bled plot");
});

test("⚠⚠ a trim mark must never cross the trim — it would survive the cut as a line on the page", () => {
  const out = plotWith((t) => {
    t.page.bleed = 4;
  });
  const page = out.pages[0];
  const b = page.bleedPx;
  const box = { x0: b, y0: b, x1: page.widthPx - b, y1: page.heightPx - b };

  /**
   * ⚠⚠ A real INTERSECTION test against the trim box, axis by axis.
   *
   * The first version asked whether the mark was "outside", and a horizontal
   * mark sits exactly at `y === trim.y0` — so `max(y) <= y0` was trivially true
   * and the assertion passed no matter how far its X ran onto the page. It
   * reported clean with the marks deliberately extended across the trim.
   */
  const hits = (l: { x1: number; y1: number; x2: number; y2: number }) => {
    const [lo, hi] = [Math.min(l.x1, l.x2), Math.max(l.x1, l.x2)];
    const [top, bot] = [Math.min(l.y1, l.y2), Math.max(l.y1, l.y2)];
    // ⚠⚠ CLOSED comparisons. After cutting, the finished page is the closed
    // region [x0,x1]x[y0,y1], and a mark running ALONG the trim line — exactly
    // y === y0 — is on it. Strict `>` missed that, twice: the broken marks lie
    // on the edge, which is the whole point of a trim mark.
    return hi >= box.x0 && lo <= box.x1 && bot >= box.y0 && top <= box.y1;
  };

  // Only lines with a point off the finished page can be trim marks; grid and
  // timescale rules live inside it by construction.
  const marks = lineOps(out).filter(
    (l) =>
      Math.min(l.x1, l.x2) < box.x0 ||
      Math.max(l.x1, l.x2) > box.x1 ||
      Math.min(l.y1, l.y2) < box.y0 ||
      Math.max(l.y1, l.y2) > box.y1,
  );
  assert.ok(marks.length >= 8, `expected corner marks, found ${marks.length}`);
  for (const l of marks) {
    assert.equal(
      hits(l),
      false,
      `a trim mark reaches onto the page: (${l.x1},${l.y1})-(${l.x2},${l.y2})`,
    );
  }
});

test("the background covers the whole bled sheet, or the cut leaves a white sliver", () => {
  const out = plotWith((t) => {
    t.page.bleed = 4;
  });
  const p = out.pages[0];
  const bg = p.ops.find((o) => o.op === "rect") as Extract<(typeof p.ops)[number], { op: "rect" }>;
  assert.equal(bg.x, 0);
  assert.equal(bg.y, 0);
  assert.equal(bg.w, p.widthPx, "the background stops short of the sheet edge");
  assert.equal(bg.h, p.heightPx);
});

test("⚠⚠ millimetres and pixels describe the SAME rectangle, bleed or not", () => {
  /**
   * They did not. `widthPx` grew by the bleed and `widthMm` stayed the trim
   * size, so the two disagreed by twice the bleed — and a backend scaling one to
   * the other would have shrunk every bled plot silently. No test failed;
   * printing the trim size and finding A4 landscape had become 287x200 is what
   * caught it.
   */
  for (const bleed of [0, 3, 10]) {
    const out = plotWith((t) => {
      t.page.sizeId = "a4";
      t.page.orientation = "landscape";
      t.page.bleed = bleed;
    });
    const p = out.pages[0];
    const dpi = (p.widthPx / p.widthMm) * 25.4;
    assert.ok(Math.abs(dpi - 150) < 1, `bleed ${bleed}mm: ${dpi.toFixed(1)}dpi across, want 150`);
    assert.ok(Math.abs((p.heightPx / p.heightMm) * 25.4 - 150) < 1, `bleed ${bleed}mm: wrong dpi down`);
    // And the FINISHED page is the size it says on the tin, whatever the bleed.
    assert.ok(Math.abs(p.widthMm - bleed * 2 - 297) < 0.01, `trim is not A4 landscape at bleed ${bleed}`);
    assert.ok(Math.abs(p.heightMm - bleed * 2 - 210) < 0.01);
  }
});

/**
 * §12.7's overflow rule applied to dates — shortened, never truncated.
 *
 * ⚠⚠ **`2026-01-05` clipped to `2026-01…` has lost the only part the reader
 * needed.** Everything left of the ellipsis is what they could already guess.
 * Every date on an ordinary A3 was in that state and had been for months; it was
 * found by reading the OUTPUT, not by any test, and the suite was green
 * throughout.
 */
test("⚠⚠ a date SHORTENS to fit, losing the least information first", () => {
  // A measurer of one unit per character, so `room` is exactly a budget of
  // characters and the ladder's rungs are pinned rather than approximated.
  const chars = (t: string) => t.length;
  const at = (room: number) => fitDate("2026-01-05", 10, room, chars, false);

  assert.equal(at(10), "2026-01-05", "with room for the ISO form, the house style stays");
  assert.equal(at(9), "5 Jan 26", "the YEAR is the first thing to go short, not the day");
  assert.equal(at(7), "5 Jan", "then the year goes entirely");
  // ⚠ Below the shortest rung it still hands back "5 Jan" so `fitText` ellipsises
  // THAT. Returning the ISO string here would truncate to "2026-…", which is the
  // exact failure this function exists to remove.
  assert.equal(at(3), "5 Jan", "the shortest rung is what gets ellipsised, never the ISO form");
});

test("⚠ `fitDate` leaves anything that is not an ISO date alone", () => {
  // It runs on every cell of a `date` column, and a date column can hold a blank,
  // or text a user typed that never parsed. Reformatting those would be inventing
  // data in the one place this product prints for a contract.
  const chars = (t: string) => t.length;
  assert.equal(fitDate("", 10, 2, chars, false), "");
  assert.equal(fitDate("not a date", 10, 2, chars, false), "not a date");
  assert.equal(fitDate("2026-13-05", 10, 2, chars, false), "2026-13-05", "month 13 is not a date");
});

test("⚠⚠ NO plotted date is ever truncated, at any split ratio", () => {
  // The property that matters on the page, asserted over the whole document
  // rather than by hunting one cell: a truncated ISO date is unreadable, and
  // this is what a reader would have found on every row.
  for (const ratio of [0.9, 0.75, 0.6, 0.5, 0.4, 0.3]) {
    const t = createTemplate("Dates");
    t.page.splitRatio = ratio;
    const page = plot({ template: t, sheet, result }).pages[0];
    const truncatedDates = texts(page)
      .map((o) => o.text)
      .filter((s) => /^\d{4}(-\d{2})?…$/.test(s) || /^\d{4}-\d{2}-\d?…$/.test(s));
    assert.deepEqual(
      truncatedDates,
      [],
      `ratio ${ratio} printed a truncated date: ${truncatedDates.join(", ")}`,
    );
  }
});

// ---------------------------------------------------------------------------
// §12.9 — the legend names SIX things
// ---------------------------------------------------------------------------

test("⚠⚠ §12.9's legend carries the OUT-OF-SEQUENCE setting — the one switch that moves every date", () => {
  /**
   * §12.9 names it explicitly and `legend`'s own doc comment said, before this
   * was built, that omitting it "is hiding the one switch that changes every
   * forecast date on the sheet". **The comment demanded it and the code did not
   * do it.** Found 2026-08-22 by reading the clause's six named contents against
   * what the function emits.
   *
   * ⚠ Both directions. The note appears only when the setting is NOT the
   * default — printing "retained logic" on every page is the noise that stops a
   * legend being read — so a test asserting only its presence would pass on a
   * legend that printed it unconditionally.
   */
  const t = createTemplate("OOS");
  t.showLegend = true;
  const override = {
    ...sheet,
    schedule: { ...sheet.schedule, outOfSequence: "progressOverride" as const },
  };
  const shown = plot({ template: t, sheet: override, result, dataDate: "2026-01-12" });
  assert.match(textOf(shown.pages[0]), /out of sequence: progress override/i);

  const retained = {
    ...sheet,
    schedule: { ...sheet.schedule, outOfSequence: "retainedLogic" as const },
  };
  const quiet = plot({ template: t, sheet: retained, result, dataDate: "2026-01-12" });
  assert.doesNotMatch(
    textOf(quiet.pages[0]),
    /out of sequence/i,
    "the default is printed too — every page now carries a note nobody needs to read",
  );
});

test("⚠ §12.9's CALENDAR KEY appears only when the shading it explains is drawn", () => {
  /**
   * The legend's own rule is that it lists "the bar styles that ACTUALLY appear
   * on this page". A key for shading the reader cannot see is the
   * hand-maintained legend §12.9 forbids, reached from the other direction — so
   * both directions are asserted.
   */
  const withShading = plotWith((t) => {
    t.showLegend = true;
    t.showNonWorking = true;
  });
  assert.match(textOf(withShading.pages[0]), /non-working/i);

  const without = plotWith((t) => {
    t.showLegend = true;
    t.showNonWorking = false;
  });
  assert.doesNotMatch(
    textOf(without.pages[0]),
    /non-working/i,
    "the legend keys shading that is not on the page",
  );
});

/* ── found by mutation, 2026-09-01 ─────────────────────────────────────────
 *
 * ⚠⚠ **Nine survivors in this file, more than any other.** `plot.ts` is where a
 * schedule becomes geometry, and its failures are the ones a client SEES — so a
 * survivor here is a wrong picture rather than a wrong number.
 */

test("⚠⚠ the TOP timescale tier is bold and the ones under it are not", () => {
  // ⚠ The mutant: `weight: i === 0 ? 600 : 400` → `i !== 0`, which unbolds the
  // date band across the top of every page and bolds the finer tiers under it —
  // inverting the hierarchy the timescale exists to show.
  //
  // ⚠⚠ **This is the plotter half of `pdf.ts:661`.** That one made 600 stop
  // counting as bold; this one stops 600 being written. **Two files, one number,
  // and until today neither end was pinned.**
  const out = plotWith(() => {});
  const byText = (t: string) => texts(out.pages[0]).find((o) => o.text === t);
  const coarse = byText("Jan");
  const fine = byText("5 Jan");
  assert.ok(coarse, "the coarse timescale tier is gone — this guard measures nothing");
  assert.ok(fine, "the fine timescale tier is gone — this guard measures nothing");
  assert.equal(coarse.weight, 600, "the top timescale tier is no longer bold");
  assert.equal(fine.weight ?? 400, 400, "a lower timescale tier became bold");
});

test("⚠⚠ a ROUNDED bar rounds and a RECTANGLE one does not", () => {
  // ⚠ The mutant: `radius: shape === "rounded" ? h * 0.3 : undefined` → `!==`,
  // which swaps them: square bars round off and rounded bars come out square.
  // ⚠ Nothing had ever plotted with `shape: "rounded"`, so the conditional had
  // only ever been evaluated on its false branch.
  const radii = (shape: "rectangle" | "rounded") => {
    const out = plotWith((t) => {
      t.bar.shape = shape;
    });
    return out.pages
      .flatMap((p) => p.ops)
      .filter((o) => o.op === "rect")
      .map((o) => (o as { radius?: number }).radius)
      .filter((r) => r !== undefined && r > 0);
  };
  assert.ok(radii("rounded").length > 0, "a rounded bar produced no rounded geometry");
  assert.equal(radii("rectangle").length, 0, "a rectangular bar was drawn with a radius");
});

test("⚠⚠ a period band ending on the FIRST visible day is still drawn", () => {
  // ⚠ The mutant: `if (to < scale.from || from > scale.to) continue` → `to <=
  // scale.from`, which drops any band that ends exactly where the chart starts.
  // ⚠ The demo programme's scale begins 2026-01-05 — measured, not assumed: a
  // band ending 2026-01-04 does not draw and one ending 2026-01-05 does.
  const draws = (to: string) => {
    const banded = {
      ...sheet,
      periodBands: [{ from: "2025-11-01", to, label: "Before", color: "#ff00ff", opacity: 1 }],
    };
    return plot({ template: createTemplate("Edge"), sheet: banded, result, dataDate: "2026-01-12" })
      .pages.some((p) => p.ops.some((o) => o.op === "rect" && String(o.fill).toLowerCase() === "#ff00ff"));
  };
  assert.equal(draws("2026-01-05"), true, "a band ending on the first visible day vanished");
  // ⚠ The control on the other side: a band ending the day BEFORE must still be
  // dropped, or this would pass by drawing everything.
  assert.equal(draws("2026-01-04"), false, "a band entirely before the chart was drawn");
});

test("⚠ a curtain running to the chart's right edge draws no ZERO-WIDTH rectangle", () => {
  // ⚠ The mutant: `if (x2 < timelineX + timelineW)` → `<=`, which pushes a rect
  // of width 0 when the window reaches the right edge. ⚠ It renders as nothing
  // in some backends and as a hairline in others — precisely the "one display
  // list, two pictures" split `output/` exists to prevent.
  //
  // ⚠⚠ **MY FIRST VERSION OF THIS TEST NEVER REACHED THE CODE.** It plotted with
  // `showToday` and asserted no zero-width rect anywhere — which passed, because
  // `curtain` was never set and `curtainOps` never ran. **A test that asserts
  // something true of a page that does not contain the feature is not a test of
  // the feature**, and its control said so.
  const out = plotWith((t) => {
    // ⚠ `to` beyond the programme, so `x2` clamps to EXACTLY the right edge —
    // the only input on which the two readings differ.
    t.curtain = { from: "2026-01-12", to: "2026-12-31", mode: "curtain" };
  });
  const rects = out.pages.flatMap((p) => p.ops).filter((o) => o.op === "rect") as { w: number }[];
  assert.ok(
    rects.some((r) => r.w > 0 && r.w < 400),
    "no curtain was drawn at all — this guard measures nothing",
  );
  assert.deepEqual(
    rects.filter((r) => r.w === 0),
    [],
    "a zero-width rectangle reached the page",
  );
});

test("⚠ fitDate keeps a form that fits EXACTLY, rather than shortening past it", () => {
  // ⚠ The mutant: `if (w(candidate) <= room) return candidate` → `<`, so a form
  // that exactly fills the column is rejected and the next shorter one is used —
  // or the ISO string comes back and gets ellipsised to `2026-…`, which the
  // comment beside the code calls "the exact failure this function exists to
  // remove".
  //
  // ⚠ The room is MEASURED from the candidate rather than guessed, because the
  // boundary is the whole point and a hard-coded width would drift with the
  // metrics.
  const iso = "2026-01-05";
  const long = "5 Jan 26";
  const measure = (t: string, size: number) => estimateTextWidth(t, size);
  const exact = measure(long, 9);
  assert.ok(measure(iso, 9) > exact, "the ISO form is not wider — the fixture is wrong");
  assert.equal(fitDate(iso, 9, exact, measure, false), long, "a form that fits exactly was rejected");
});

test("⚠⚠ the PROGRESS LINE bends to the rows that are behind, rather than pinning to the chart edge", () => {
  // ⚠ The mutant: `Math.min(Math.max(pt.day, scale.from), scale.to)` →
  // `Math.max(Math.max(...), scale.to)`, which clamps **every** point to the last
  // day of the chart. The line stops meaning anything: it runs straight down the
  // right-hand edge whatever the programme is doing.
  //
  // ⚠ The comment beside it explains the clamp — a point off this tile still
  // belongs to the line, because dropping it would join its neighbours through a
  // segment crossing rows it never touched. **The clamp is a decision, and only
  // one end of it was reachable in any fixture.**
  const withLine = (on: boolean) =>
    plotWith((t) => {
      t.showProgressLine = on;
    }).pages[0].ops.filter((o) => o.op === "polyline");
  const off = withLine(false);
  const extra = withLine(true).filter(
    (o) => !off.some((q) => JSON.stringify((q as { points: number[][] }).points) === JSON.stringify((o as { points: number[][] }).points)),
  );
  assert.equal(extra.length, 1, "the progress line is not identifiable — this guard measures nothing");

  const xs = (extra[0] as { points: number[][] }).points.map(([x]) => x);
  assert.ok(new Set(xs).size > 1, "every point of the progress line sits at the same x");
  // ⚠ The decisive half: a row BEHIND the data date pulls the line left of it.
  // Clamping to `scale.to` puts every point at the far right instead.
  assert.ok(
    Math.min(...xs) < Math.max(...xs),
    "the progress line never moves off one edge",
  );
  const dataX = xs.filter((x) => xs.filter((y) => y === x).length > 1)[0];
  assert.ok(dataX !== undefined, "no repeated x — the data-date spine is gone");
  assert.ok(Math.min(...xs) < dataX, "no point falls behind the data date; the line is pinned to one edge");
});

/**
 * ⚠⚠ **ONE `plot.ts` SURVIVOR IS STILL OPEN, AND THIS SAYS WHY RATHER THAN
 * LEAVING THE NEXT READER TO REDISCOVER IT.** It is not equivalent — it changes
 * the page — but it needs a fixture the op list cannot reach cheaply, and a
 * brittle assertion on pixel positions would be worse than none.
 *
 * - **`:1264`** — `if (y + rowH > bodyY + bodyH) return` → `>=`, which drops a
 *   row ending exactly on the body's bottom edge.
 *
 * ⚠⚠ **THE REASON WAS RE-TESTED ON 2026-09-01 AND HELD, WHICH IS NOT THE SAME AS
 * NOBODY HAVING LOOKED.** What it needs is `rowHeightPx` dividing `bodyHeight`
 * with no remainder — `boxOf` is `bodyY + offsets[i]`, and with uniform rows the
 * last offset on a full page is `(n − 1) × rh`, so its bottom equals `bodyH` only
 * when `rh` divides it. ⛔ **Neither number is settable from a template.**
 * `bodyHeight` is `contentHeight − headerHeightPx` in `layout.ts`, both derived
 * from the page size in millimetres through a dpi conversion; `t.type.rowHeight`
 * does not exist, and sweeping plausible row heights moved neither figure —
 * `bodyH` stayed 1431 px throughout.
 *
 * ⚠ **The route in, if somebody wants it, is `layoutPages` — which is exported
 * and takes `rowHeightPx`, `rowCount` and `headerHeightPx` directly.** The kill
 * belongs wherever `plot` can be handed a layout rather than computing one.
 *
 * ⚠⚠ **AND TWO OF THE FOUR REASONS WRITTEN HERE TURNED OUT TO BE WRONG WHEN
 * RE-READ.** `:861`'s said the fixture had to live at `scale.ts`'s tier level;
 * it was two measurements away in this file. `xlsx.ts:180`'s said the
 * discriminating sheet was one the product could not make; it was a `columnIds`
 * argument. **A reason is a claim like any other, and this file has now got two
 * of them wrong in one day.**
 */

test("⚠⚠ an annotation anchored to the FIRST visible day still finds an x", () => {
  // ⚠ The mutant: `xOfDay: (day) => (day < scale.from …)` → `<=`, so the first
  // day of the chart has no x and anything anchored to it silently does not
  // draw.
  // ⚠⚠ **`xOfDay` is read only by `output/annotation.ts`, and `annotation.test.ts`
  // supplies its own stub — so this line had NO CALLER in any test.** The route
  // to it is a template annotation with a date anchor, which is what §12.9 added
  // it for.
  const label = "ANCHORED-TO-DAY-ONE";
  // ⚠ Built through the SCHEMA rather than by hand: `t.annotations` defaults to
  // an empty array, so the first draft spread `t.annotations[0]` — `undefined` —
  // and produced an object with none of the required fields.
  const out = plotWith((t) => {
    t.annotations = [
      AnnotationSchema.parse({
        id: "a1",
        kind: "text",
        text: label,
        anchor: { kind: "date", date: "2026-01-05" },
      }),
    ];
  });
  assert.ok(
    out.pages.some((p) => texts(p).some((o) => o.text === label)),
    "an annotation on the chart's first day was dropped",
  );
});

test("⛔⛔ NO PERIOD LINE IS DRAWN ON THE TIMELINE'S OWN LEFT EDGE", () => {
  // ⚠ The mutant: `if (cell.clipped && cell.x === 0) continue` → `!== 0`. The
  // rule is that a coarse period whose start is CLIPPED off the left of this
  // tile must not draw its boundary line, because that line would land on the
  // timeline's own border. Inverted, the mutant draws exactly that one and skips
  // every OTHER clipped cell instead — so the count is unchanged and only the
  // positions move. **A count assertion cannot see this; a position assertion
  // can, and does not have to be brittle to do it.**
  //
  // ⚠⚠ **BOTH REFERENCE POINTS ARE MEASURED FROM THE PLOT, NOT WRITTEN DOWN.**
  // `timelineX` comes from a period band placed on the first visible day, whose
  // rect starts exactly at the timeline origin; the period lines identify
  // themselves by the `opacity: 0.7` the code gives them and nothing else does.
  // **A test that hard-coded 1357 and 2304 would fail on any change to the page
  // furniture and prove nothing about this branch.**
  const band = plot({
    template: createTemplate("Origin probe"),
    sheet: { ...sheet, periodBands: [{ from: "2026-01-05", to: "2026-01-05", label: "E", color: "#ff00ff", opacity: 1 }] },
    result,
    dataDate: "2026-01-12",
  }).pages[0].ops.find((o) => o.op === "rect" && String((o as { fill?: string }).fill).toLowerCase() === "#ff00ff");
  assert.ok(band, "the first visible day drew no band — the origin cannot be measured");
  const timelineX = (band as { x: number }).x;

  const page = plotWith(() => {}).pages[0];
  const periodLines = page.ops.filter(
    (o): o is Extract<DrawOp, { op: "line" }> =>
      o.op === "line" && o.x1 === o.x2 && (o as { opacity?: number }).opacity === 0.7,
  );
  assert.ok(periodLines.length > 0, "no period lines at all — this guard measures nothing");
  for (const line of periodLines) {
    assert.ok(
      line.x1 > timelineX,
      `a period line was drawn on the timeline's own left edge (${line.x1} against an origin of ${timelineX})`,
    );
  }
});

// ---------------------------------------------------------------------------
// §12.8's TIMESCALE header — the tier labels themselves
// ---------------------------------------------------------------------------

/**
 * ⛔⛔ **THIS IS THE TIMESCALE HEADER, NOT THE COLUMN HEADER.** There is a test
 * in this file that sweeps `columnHeaderAlign` over `["start","middle","end"]`
 * and it is COMPLETELY IRRELEVANT here — anyone grepping "align" finds it, reads
 * it as coverage, and closes nothing. `timescaleHeader` has its own alignment,
 * `tier.spec.align ?? "start"`, and **every plot draws a timescale while nothing
 * asserted a tier label's anchor, its x or its ink.**
 *
 * Three survivors sit on ONE `ops.push({ op: "text", … })`, so one named label
 * answers all three at the default `align === "start"`:
 *  - the ANCHOR — `align === "end" ? "end" : "start"` → `align !== "end"`, which
 *    right-anchors every label on the page;
 *  - the X — the same inversion on `tx`, which slides every label across its own
 *    cell to the far end;
 *  - the INK — `fill: i === 0 ? palette.text : palette.dim` → `i !== 0`, which
 *    swaps the emphasis so the COARSE tier is the faint one.
 *
 * ⚠ `i` is the TIER index, not a column index, so nothing multi-tier is needed:
 * the mutant is observable on the first cell of the default timescale.
 * ⛔ A NAMED label, not a count and not an existential — this page carries a
 * hundred text ops and any of them satisfies "something is dim over there".
 */
test("⚠⚠ §12.8 — a `start`-aligned tier label is anchored, placed and inked at the START of its cell", () => {
  const t = createTemplate("Timescale");
  assert.deepEqual(
    t.timescale.tiers.map((tier) => tier.align ?? "start"),
    ["start", "start"],
    "the default timescale is no longer start-aligned — this test measures the `start` branch and nothing else",
  );
  const page = plot({ template: t, sheet, result, dataDate: "2026-01-12" }).pages[0];
  /**
   * ⚠ The timeline's own left edge, measured off the page rather than written
   * down: the header is one stroked band per strip — the grid's and the
   * timeline's — and the timeline's is the right-hand one.
   */
  const bands = page.ops.filter(
    (o): o is Extract<DrawOp, { op: "rect" }> =>
      o.op === "rect" && o.fill === t.palette.background && o.stroke !== undefined,
  );
  assert.equal(bands.length, 2, `expected the grid and timeline header bands, found ${bands.length}`);
  const timelineX = Math.max(...bands.map((b) => b.x));

  // ⚠ The TIMELINE strip only. A grid cell shortened by `fitDate` can read
  // "Jan" too, and a selector that could match one is not naming a tier label.
  const label = (text: string): TextOp => {
    const hits = texts(page).filter((o) => o.text === text && o.x >= timelineX);
    assert.equal(hits.length, 1, `"${text}" matches ${hits.length} timeline text ops — it does not name one label`);
    return hits[0];
  };
  const coarse = label("Jan"); // tier 0, first cell
  const fine = label("5 Jan"); // tier 1, first cell

  // --- the anchor ---
  assert.equal(coarse.anchor, "start", "a `start`-aligned tier label is not anchored at its start");

  // --- the x ---
  /**
   * ⚠ `maxWidth` IS the cell's room, so the cell's own width comes off the op
   * and nothing is hard-coded. The first cell of the coarse tier is clipped to
   * the window, so its left edge is the timeline's left edge; a `start`-aligned
   * label sits one pad in from there, and the mutant puts it one pad in from the
   * FAR end. "Which half of its own cell" separates those without pinning a pad.
   */
  const room = coarse.maxWidth ?? 0;
  assert.ok(room > 100, `the coarse tier's first cell is only ${room}px of room — too narrow to tell its halves apart`);
  const offset = coarse.x - timelineX;
  assert.ok(offset >= 0, `the coarse tier's label is drawn ${-offset}px left of the timeline itself`);
  assert.ok(
    offset < room / 2,
    `the coarse tier's label sits ${offset}px into a ${room}px cell — it is placed at the END of its cell, not the start`,
  );

  // --- the ink ---
  assert.equal(coarse.fill, t.palette.text, "the COARSE tier is not drawn in the emphatic ink");
  assert.equal(fine.fill, t.palette.dim, "the FINE tier is not drawn in the dim ink");
});

// ---------------------------------------------------------------------------
// The FAR boundary of the window — the mirror of the near one
// ---------------------------------------------------------------------------

/** The day after `date`, as `YYYY-MM-DD`. */
function dayAfter(date: string): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** The last day the demo programme occupies — the window's own right edge. */
const lastDay = [...result.tasks.values()].map((x) => x.finish).sort().at(-1)!;

test("⚠⚠ an annotation anchored to the LAST visible day still finds an x", () => {
  /**
   * The MIRROR of the first-day test above, and the OTHER half of the same line:
   * `day > scale.to` → `>=` strips the x from the window's last day, so anything
   * anchored there silently does not draw. ⛔ The first-day assertion passes
   * untouched under this mutant — no strengthening of it can reach the far
   * boundary; only an annotation ON that boundary can.
   */
  const draws = (date: string, label: string) =>
    plotWith((t) => {
      t.annotations = [
        AnnotationSchema.parse({ id: "a1", kind: "text", text: label, anchor: { kind: "date", date } }),
      ];
    }).pages.some((p) => texts(p).some((o) => o.text === label));

  /**
   * ⚠ THE INSTRUMENT, and it is the whole fixture. `lastDay` is only the
   * BOUNDARY if the day after it falls outside the window — otherwise this test
   * anchors somewhere comfortably inside and proves nothing at either edge.
   */
  assert.equal(
    draws(dayAfter(lastDay), "PAST-THE-LAST-DAY"),
    false,
    `the day after ${lastDay} still draws — the window does not end where this test thinks it does`,
  );
  assert.equal(
    draws(lastDay, "ANCHORED-TO-THE-LAST-DAY"),
    true,
    "an annotation on the chart's last day was dropped",
  );
});

test("⚠⚠ §12.8 — a band BEGINNING on the window's last day is drawn, not dropped", () => {
  /**
   * `if (to < scale.from || from > scale.to) continue` → `from >= scale.to`, the
   * far twin of the clip the band tests above already cover. None of them starts
   * a band on `scale.to`, so this boundary was never visited: PRISTINE draws a
   * one-day sliver at the right edge, the MUTANT `continue`s and the band is
   * simply not there.
   *
   * ⛔ Presence of a NAMED rect, not a count — the page is full of rects and the
   * band tests already establish that magenta means this band and nothing else.
   */
  const band = (from: string) =>
    plot({
      template: createTemplate("Edge band"),
      sheet: { ...sheet, periodBands: [{ from, to: "2026-03-31", label: "", color: "#ff00ff", opacity: 1 }] },
      result,
      dataDate: "2026-01-12",
    }).pages[0].ops.filter(
      (o): o is Extract<DrawOp, { op: "rect" }> =>
        o.op === "rect" && String(o.fill).toLowerCase() === "#ff00ff",
    );

  // ⚠ THE INSTRUMENT: a band starting the day AFTER the window is correctly
  // dropped, which is what makes `lastDay` the boundary rather than the middle.
  assert.equal(band(dayAfter(lastDay)).length, 0, `a band starting after ${lastDay} was drawn anyway`);

  const onLast = band(lastDay);
  assert.equal(onLast.length, 1, `a band beginning on the window's last day drew ${onLast.length} rects, not 1`);
  assert.ok(onLast[0].w > 0, "the last day's band is zero pixels wide");
});

// ---------------------------------------------------------------------------
// §12.7's outline indent, and the header band's own height
// ---------------------------------------------------------------------------

/** The timeline's left edge on a page — the grid strip is everything left of it. */
function splitXOf(page: PlottedPage, background: string): number {
  const bands = page.ops.filter(
    (o): o is Extract<DrawOp, { op: "rect" }> =>
      o.op === "rect" && o.fill === background && o.stroke !== undefined,
  );
  assert.equal(bands.length, 2, `expected the grid and timeline header bands, found ${bands.length}`);
  return Math.max(...bands.map((b) => b.x));
}

test("⚠⚠ §12.7 — the FIRST column carries the outline indent, and no other column does", () => {
  /**
   * `const indent = ci === 0 ? row.depth * size * 1.1 : 0` → `ci !== 0`, which
   * flattens the name column and steps every OTHER one in instead: a WBS printed
   * flat with the dates indented, which is the only structure the programme has
   * drawn on the wrong axis. ⛔ `grep indent` over both plot test files returned
   * NOTHING before this, though the demo sheet's depth is asserted elsewhere and
   * the branch was being reached the whole time.
   */
  const t = createTemplate("Indent");
  const page = plot({ template: t, sheet, result, dataDate: "2026-01-12" }).pages[0];
  // ⚠ The GRID strip only: a row's name is drawn beside its bar as well.
  const grid = texts(page).filter((o) => o.x < splitXOf(page, t.palette.background));
  const label = (name: string): TextOp => {
    const hits = grid.filter((o) => o.text === name);
    assert.equal(hits.length, 1, `"${name}" names ${hits.length} grid cells`);
    return hits[0];
  };
  const phase = label("Substructure"); // depth 0
  const child = label("Excavate"); // depth 1, inside it

  /**
   * ⚠ The pad cancels out of the difference only while both rows draw at the
   * SAME type size — a summary uses `summaryRow`, which is a separate setting —
   * so that is asserted rather than assumed.
   */
  assert.equal(child.size, phase.size, "the phase and its child draw at different sizes; their x's cannot be differenced");
  const step = child.x - phase.x;
  assert.ok(
    Math.abs(step - child.size * 1.1) < 1e-6,
    `a depth-1 row's name steps in ${step}px, where one level is ${child.size * 1.1}px`,
  );

  // And every OTHER column is flush: the same cells start at the same x on both rows.
  const cellXs = (row: TextOp) =>
    grid.filter((o) => Math.abs(o.y - row.y) < 0.01).map((o) => o.x).sort((a, b) => a - b);
  const phaseCells = cellXs(phase);
  const childCells = cellXs(child);
  assert.ok(phaseCells.length > 1 && childCells.length > 1, "a row drew only its name — there is no second column to compare");
  assert.ok(
    Math.abs(childCells[1] - phaseCells[1]) < 1e-6,
    `the second column starts at ${childCells[1]} on the nested row and ${phaseCells[1]} on the phase — the indent landed on the wrong column`,
  );
});

test("⚠⚠ §12.7 — a LEVEL column header does not grow the header band", () => {
  /**
   * `if (maxAngle > 0)` → `>= 0`, so the band-sizing block runs even when every
   * header is level. ⛔ **NOT EQUIVALENT.** `headerBandHeight` returns the plain
   * line height whenever the angle's sine is below 1e-6, so at angle 0 the mutant
   * reduces to `headerHeight = max(headerHeight, round(columnHeader × 1.6))` —
   * inert only while the band already exceeds that.
   * ▶▶ **Those are INDEPENDENT template inputs**: the band is `tierHeight × tiers`
   * and the other is the column header's type size. A SINGLE-TIER timescale and a
   * large `type.columnHeader` separate them, and the mutant then grows the band —
   * which is also what paginates the sheet, so it is not a cosmetic difference.
   */
  const at = (columnHeader: number) => {
    const t = createTemplate("Level headers");
    t.type.columnHeader = columnHeader;
    // ⚠ ONE tier, so the band is as short as the timescale can make it.
    t.timescale.tiers = [{ unit: "month", align: "start" }];
    assert.equal(t.type.columnHeaderAngle, 0, "the fixture needs LEVEL headers — that is the branch under test");
    const page = plot({ template: t, sheet, result, dataDate: "2026-01-12" }).pages[0];
    const bands = page.ops.filter(
      (o): o is Extract<DrawOp, { op: "rect" }> =>
        o.op === "rect" && o.fill === t.palette.background && o.stroke !== undefined,
    );
    assert.equal(bands.length, 2, `expected the grid and timeline header bands, found ${bands.length}`);
    const heights = new Set(bands.map((b) => b.h));
    assert.equal(heights.size, 1, `the two header bands disagree about their height: ${[...heights].join(", ")}`);
    const header = texts(page).find((o) => o.text === "Task name");
    assert.ok(header, `the "Task name" column header vanished at columnHeader ${columnHeader}`);
    return { band: bands[0].h, size: header.size };
  };
  const small = at(9);
  const large = at(18);
  // ⚠ THE INSTRUMENT: the setting has to reach the page, or the equality below
  // is trivially true and measures nothing at all.
  assert.ok(large.size > small.size, `the column header type size never changed: ${small.size} → ${large.size}`);
  assert.equal(
    large.band,
    small.band,
    `a LEVEL column header grew the header band from ${small.band}px to ${large.band}px`,
  );
});

// ---------------------------------------------------------------------------
// §12.6's summary spine — the neck's height and the end cap's reach
// ---------------------------------------------------------------------------

test("⚠⚠ §12.6 — a NECK's height scales with the row; it is not pinned to 1px", () => {
  /**
   * `segH = seg.active ? spineH : Math.max(1, spineH * 0.34)` → `Math.min`.
   * ⛔ **Every assertion the necking tests above make is a COUNT** —
   * `on.length > off.length` and `heights.size <= 2` — and the mutant changes
   * neither: it still emits one rect per segment and still leaves exactly two
   * distinct heights. It merely collapses every idle stretch to 1px at every row
   * height, so a necked phase reads the same on an A4 as on an A0.
   * ✅ The repair idiom is `plotGeometry.test.ts`'s `barH(18) > barH(6)`: plot at
   * two cell sizes and assert the floor SCALES.
   */
  const sheet2 = sheetWithIdlePhase();
  const result2 = scheduleSheet(sheet2)!;
  const neckH = (cell: number) => {
    const run = (neck: boolean) => {
      const t = createTemplate("neck");
      t.page.collapseToLevel = 1;
      t.bar.neck = neck;
      t.type.cell = cell;
      return spineRects(plot({ template: t, sheet: sheet2, result: result2, dataDate: "2026-01-12" }));
    };
    const off = run(false);
    const on = run(true);
    /**
     * ⚠ The spine height comes from the CONTROL, exactly as the test above takes
     * it — the widest summary-coloured rect is the spine, and the legend's swatch
     * is a summary-coloured rect that is not.
     */
    const spineH = off.reduce((a, r) => (r.w > a.w ? r : a)).h;
    const necks = on.filter((r) => r.h < spineH * 0.6);
    assert.ok(necks.length > 0, `nothing necked at cell ${cell} — the fixture lost its idle weeks`);
    return Math.max(...necks.map((r) => r.h));
  };
  const small = neckH(6);
  const large = neckH(18);
  assert.ok(large > small, `a neck is pinned at ${small} → ${large}px: its height is capped, not floored`);
});

test("⚠⚠ §12.6 — a summary's end cap is sized by the spine's THICKNESS, never by its LENGTH", () => {
  /**
   * `const cap = Math.min(h * 0.5, w / 2)` → `Math.max`, which puts a triangle
   * HALF THE BAR LONG on each end of every phase.
   *
   * ⛔ `spineRects` cannot see it: the cap is a POLYGON. And the polygon
   * assertions on this page are a COUNT (`chevrons > 0`) and a SIX-POINT filter
   * for the chevron, which a three-point cap is not. ⚠⚠ This file already
   * records being bitten by exactly this shape — a filter on `op === "polygon"`
   * that "was satisfied by a shape it was not about", the demo's milestone
   * diamonds. So the cap is named by its point count AND by its ink.
   */
  const t = createTemplate("Caps");
  const page = plot({ template: t, sheet, result, dataDate: "2026-01-12" }).pages[0];
  const spine = page.ops
    .filter((o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect" && o.fill === SUMMARY_FILL)
    .reduce((a, r) => (r.w > a.w ? r : a));
  const caps = page.ops.filter(
    (o): o is Extract<DrawOp, { op: "polygon" }> =>
      o.op === "polygon" && o.fill === SUMMARY_FILL && o.points.length === 3,
  );
  assert.equal(caps.length, 2, `a spine has two end caps; found ${caps.length}`);
  /**
   * ⚠ THE INSTRUMENT. `Math.min` and `Math.max` agree wherever the spine is
   * shorter than it is thick, so a stubby spine would make every assertion below
   * pass under both readings — the trap `plotGeometry.test.ts` records against
   * `setColumnWidth`.
   */
  assert.ok(spine.w > spine.h * 10, `the spine is ${spine.w}×${spine.h} — too stubby to tell a length-sized cap from a thickness-sized one`);
  for (const cap of caps) {
    const reach = Math.abs(cap.points[1][0] - cap.points[0][0]);
    assert.ok(reach > 0, "an end cap has no width at all");
    assert.ok(
      reach < spine.h * 2,
      `an end cap reaches ${reach}px back along a spine only ${spine.h}px thick — it is sized off the bar's LENGTH`,
    );
  }
});

/**
 * ⛔⛔ **`fillBy` HAD NO TEST AT ALL — `grep fillBy` OVER EVERY `.test.ts`
 * RETURNED NOTHING.** It is a shipped template field (`bar.fillBy`) that colours
 * bars by a column's value through `palette.byValue`, and it sits third in
 * §12.7's precedence: below a rule's fill and below criticality, above the
 * template's own colour. `plot.ts:474`'s mutation row is the column lookup it
 * turns on, and that row was open because THE FEATURE was untested, not because
 * the mutant was subtle.
 *
 * ⚠⚠ **THE LEGEND IS A TRAP HERE, AND IT CAUGHT ME.** `plot.ts:2178` builds a
 * legend swatch for every `palette.byValue` entry, straight from the map and
 * WITHOUT going through the lookup — so on a sheet where every task is critical
 * the mapped colour still appears on the page, and *"some rect has this fill"*
 * passes with the lookup broken. The legend is turned OFF here so the only rect
 * that can carry the mapped colour is a bar.
 *
 * ⚠ The demo programme cannot test this at all: every one of its rows is
 * critical, and criticality outranks the mapping. It needs a row with float.
 */
function fillBySheet() {
  const base = createScheduleSheet();
  const nameId = base.columns[0].id;
  const durId = base.columns.find((c) => c.system === "duration")!.id;
  return {
    nameId,
    sheet: {
      ...base,
      rows: [
        createRow({ [nameId]: "Long pour", [durId]: "20d" }),
        createRow({ [nameId]: "Short snag", [durId]: "2d" }),
      ],
    } as typeof base,
  };
}

test("⚠⚠ §12.7 — `fillBy` colours a bar from its column's value, and criticality still wins", () => {
  const { sheet, nameId } = fillBySheet();
  const result = scheduleSheet(sheet)!;

  // The controls, first: this fixture only reaches `fillBy` because one row has
  // float. On an all-critical programme the mapping is unreachable.
  const roles = sheet.rows.map((r) => result.tasks.get(r.id)?.critical);
  assert.deepEqual(roles, [true, false], "the fixture no longer has one critical and one floating task");

  const t = createTemplate("FillBy");
  t.page.splitRatio = 0.4;
  t.showLegend = false; // or the swatch below carries the mapped colour on its own
  t.bar.fillBy = nameId;
  t.palette.byValue = { "Short snag": "#ff00ff", "Long pour": "#00ff00" };

  const fills = allOps(plot({ template: t, sheet, result }))
    .filter((o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect")
    .map((o) => o.fill);

  assert.equal(
    fills.filter((f) => f === "#ff00ff").length,
    1,
    "the floating task's bar did not take its mapped colour — the fillBy column lookup found the wrong column",
  );
  assert.ok(
    fills.includes(t.palette.critical),
    "the control — the critical task's bar is not the critical colour",
  );
  assert.equal(
    fills.includes("#00ff00"),
    false,
    "the mapping overrode CRITICALITY — §12.7 puts it below the critical path, and a deliverable that hides the critical path is the failure that ordering exists to prevent",
  );
});

test("⚠ `fillBy` naming a column that is not on the sheet leaves the bar alone", () => {
  // A template is DATA: it can be hand-edited or carried from a sheet with a
  // different column set, so an unresolvable `fillBy` must fall through rather
  // than throw or paint from a neighbouring column.
  const { sheet } = fillBySheet();
  const result = scheduleSheet(sheet)!;
  const t = createTemplate("FillByGhost");
  t.page.splitRatio = 0.4;
  t.showLegend = false;
  t.bar.fillBy = "col_does_not_exist";
  t.palette.byValue = { "Short snag": "#ff00ff" };
  const fills = allOps(plot({ template: t, sheet, result }))
    .filter((o): o is Extract<DrawOp, { op: "rect" }> => o.op === "rect")
    .map((o) => o.fill);
  assert.equal(fills.includes("#ff00ff"), false, "an unresolvable fillBy still painted from some other column");
});
