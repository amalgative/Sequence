/**
 * §5.5's wall print, at the plotter (decided 2026-10-03: a PDF export with bars and the foreman fields).
 *
 * ⚠ Read off the PLOTTED PAGE — its physical size and the text ops drawn on it — not off the inputs
 * this module builds: a print sheet with the right rows handed to a plotter that ignored them would
 * pass any test of the sheet alone.
 *
 * The demo programme: no data date (window from the project start, 2026-01-05), a chain
 * Excavate → Blinding → Rebar and formwork → Pour slab → …, nothing progressed.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import { lookaheadFor } from "../engine/lookahead";
import { createColumn } from "../model/factory";
import { defaultLookaheadSettings, type LookaheadSettings } from "../model/lookAheadSettings";
import { shippedTemplates } from "../output/template";
import { plot } from "../output/plot";
import { lookAheadPrintSheet, lookAheadPrintTemplate, PRINT_COLUMN_IDS, wallPrintPages, wallScale, windowedResult } from "./lookAheadPrint";
import type { Sheet } from "../model";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

function build(patch: Partial<LookaheadSettings> = {}, sheetPatch: (s: Sheet) => Sheet = (s) => s) {
  const sheet = sheetPatch(demoSheet());
  const result = scheduleSheet(sheet)!;
  const settings = { ...defaultLookaheadSettings(), ...patch };
  const built = lookaheadFor(sheet, result, settings, { today: "2026-01-05" });
  const input = { sheet, result, settings, ...built, template: shippedTemplates()[0] };
  const printSheet = lookAheadPrintSheet(input);
  const template = lookAheadPrintTemplate(input);
  const out = plot({ template, sheet: printSheet, result: windowedResult(result, built.window), dataDate: built.dataDate });
  const texts = out.pages.flatMap((p) => p.ops.filter((o) => o.op === "text").map((o) => (o as { text: string }).text));
  return { sheet, result, built, printSheet, template, out, texts };
}

test("the print sheet is the look-ahead's rows ONLY, in its order, with the foreman's fields filled", () => {
  const { sheet, built, printSheet } = build();
  assert.deepEqual(printSheet.rows.map((r) => r.id), built.la.rows.map((r) => r.rowId));
  assert.ok(printSheet.rows.length < sheet.rows.length, "the control: the look-ahead is narrower than the programme");
  const blinding = built.la.rows.find((r) => r.name === "Blinding")!;
  const cells = printSheet.rows.find((r) => r.id === blinding.rowId)!.cells;
  assert.equal(cells[PRINT_COLUMN_IDS.why], "Starts");
  assert.equal(cells[PRINT_COLUMN_IDS.constraints], "Waiting on Excavate to finish");
  // ⚠ The real sheet is untouched — this is a throwaway copy for the plotter.
  assert.ok(!sheet.columns.some((c) => c.id === PRINT_COLUMN_IDS.why));
  assert.ok(!(PRINT_COLUMN_IDS.why in sheet.rows[0].cells));
});

test("a pulled-in predecessor says what it is holding up, by name", () => {
  // Stepped so the window catches work whose predecessor has not started and lies outside it.
  const sheet = demoSheet();
  const result = scheduleSheet(sheet)!;
  const settings = { ...defaultLookaheadSettings(), length: 1 };
  const built = lookaheadFor(sheet, result, settings, { today: "2026-01-05", offsetWeeks: 3 });
  const pred = built.la.rows.find((r) => r.reason === "predecessor");
  assert.ok(pred, "the fixture must pull a predecessor in, or this test proves nothing");
  const printSheet = lookAheadPrintSheet({ sheet, la: built.la, settings });
  const why = String(printSheet.rows.find((r) => r.id === pred!.rowId)!.cells[PRINT_COLUMN_IDS.why]);
  assert.match(why, /^Must finish first — holding up /);
  assert.ok(!why.includes("row_"), "a row id reached the wall instead of a name");
  // …and the name is the row it is holding up, not some other row in the look-ahead.
  const held = pred!.blocking.map((id) => built.la.rows.find((r) => r.rowId === id)!.name);
  assert.ok(held.length > 0, "control: it is holding something up");
  assert.equal(why, `Must finish first — holding up ${held.join(", ")}`);
});

test("grouped: one heading row per group, its rows under it — and no bar drawn for a heading", () => {
  const area = createColumn("Area", "text");
  const { printSheet, built, result } = build({ groupBy: area.id }, (s) => ({
    ...s,
    columns: [...s.columns, area],
    rows: s.rows.map((r, i) => ({ ...r, cells: { ...r.cells, [area.id]: i % 2 ? "North" : "South" } })),
  }));
  const headings = printSheet.rows.filter((r) => r.parentId === null);
  assert.equal(headings.length, built.la.groups.length);
  assert.match(String(headings[0].cells[printSheet.columns[0].id]), /^Area: (North|South) \(\d+\)$/);
  assert.ok(printSheet.rows.filter((r) => r.parentId !== null).every((r) => headings.some((h) => h.id === r.parentId)));
  assert.ok(headings.every((h) => !result.tasks.has(h.id)), "a heading has no schedule entry, so it has no bar");
});

test("the plotter fits the WINDOW, not the programme", () => {
  const { result, built } = build();
  const w = windowedResult(result, built.window);
  assert.equal(w.projectStart, "2026-01-05");
  assert.equal(w.projectFinish, "2026-01-25");
  assert.equal(w.projectFinishDay - w.projectStartDay, 20);
  assert.equal(w.tasks, result.tasks, "the tasks are not touched — bars are drawn where they really are");
  assert.notEqual(result.projectFinish, "2026-01-25", "the control: the programme runs past the window");
  // A window that does NOT open on the project start — stepped two weeks — moves the start too.
  const stepped = windowedResult(result, { from: "2026-01-19", to: "2026-02-08" });
  assert.equal(stepped.projectStartDay - result.projectStartDay, 14);
  assert.equal(stepped.projectStart, "2026-01-19");
});

test("ONE large sheet: A1 landscape by default, one page wide, the foreman's columns printed", () => {
  const { out, template, texts, sheet } = build();
  assert.equal(template.page.fitToPages, 1);
  assert.equal(template.page.sizeId, "a1");
  const wall = out.pages[0];
  assert.deepEqual([wall.widthMm, wall.heightMm], [841, 594], "A1 landscape");
  assert.equal(out.pages.length, 1, "a 3-week look-ahead fits one wall sheet");
  for (const header of ["Why", "Crew", "Owner", "Constraints"]) assert.ok(texts.includes(header), `no "${header}" column on the sheet`);
  // The sheet's own Start and Finish columns, in that order, between Why and Crew.
  const sys = (k: string) => template.columnIds.indexOf(sheet.columns.find((c) => c.system === k)!.id);
  assert.ok(sys("start") > 0 && sys("finish") === sys("start") + 1, `start/finish columns: ${template.columnIds.join(",")}`);
  assert.ok(texts.some((t) => t.includes("Blinding")), "a look-ahead task is drawn");
  assert.ok(!texts.some((t) => t.includes("Strip formwork")), "a task outside the window (it starts 01-30) is not");
  assert.ok(!texts.some((t) => t === "Substructure"), "nor is a summary: a look-ahead is task-level");
  assert.ok(texts.some((t) => t.includes("look-ahead")), "the title says what it is");
});

test("the remembered print size is the sheet's size", () => {
  const { out } = build({ printSize: "a0" });
  assert.deepEqual([out.pages[0].widthMm, out.pages[0].heightMm], [1189, 841]);
});

test("the type grows with the sheet — an A1 is an A3 twice the size, read from twice as far", () => {
  assert.equal(wallScale("a3"), 1);
  assert.equal(wallScale("a1"), 2);
  assert.equal(wallScale("a0"), 2.83);
  assert.equal(wallScale("a4"), 1, "never smaller than the house style");
  const a3 = build({ printSize: "a3" }).template.type;
  const a1 = build({ printSize: "a1" }).template.type;
  assert.equal(a1.cell, a3.cell * 2);
  assert.equal(a1.title, a3.title * 2);
  assert.equal(a1.timescale, a3.timescale * 2);
  // And on the page: a row is taller on the A1, because the plotter sizes rows from the cell type.
  // ⚠ Each name is drawn twice (its grid cell and its bar label, on the same row), so the row
  // pitch is the distance between the two names' FIRST occurrences, never between two ops.
  const rowsTall = (r: ReturnType<typeof build>) => {
    const yOf = (name: string) =>
      Math.min(...r.out.pages[0].ops.filter((o) => o.op === "text" && (o as { text: string }).text === name).map((o) => (o as { y: number }).y));
    return yOf("Blinding") - yOf("Excavate");
  };
  assert.ok(rowsTall(build({ printSize: "a3" })) > 0, "the control: the two rows were found, in order");
  assert.ok(rowsTall(build({ printSize: "a1" })) > rowsTall(build({ printSize: "a3" })) * 1.5, "the A1's rows are not taller");
});

test("the subtitle names the window and its anchor", () => {
  const { template } = build({ length: 2 });
  assert.match(template.subtitle, /^2 weeks, 2026-01-05 to 2026-01-18, anchored to the project start \(2026-01-05\)/);
});

/**
 * Found driving the 0.6.4 sweep (2026-10-06): the wall print's first page said "Page 1 of 1" in a
 * PDF of two or more pages — the plotter's match-line caption counts the WALL SHEETS, and the
 * constraints list after them is more pages. Named for what it counts, as a pack names it.
 */
test("the wall sheet's caption counts SHEETS, not the PDF's pages", () => {
  const { out } = build();
  const caption = (texts: string[]) => texts.find((t) => /^(Page|Sheet) \d+ of \d+/.test(t));
  const textsOf = (p: (typeof out.pages)[number]) => p.ops.filter((o) => o.op === "text").map((o) => (o as { text: string }).text);
  assert.equal(caption(textsOf(out.pages[0]!)), "Page 1 of 1", "control: the plotter's own caption, before");
  const constraints = [{ ...out.pages[0]!, ops: [] }];
  // ⚠ Two wall sheets, built from the real one with the plotter's two-sheet captions — the demo's
  // look-ahead fits one sheet, and a caption is only kept when there is more than one (below).
  const tile = (index: number) => ({
    ...out.pages[0]!,
    index,
    total: 2,
    ops: out.pages[0]!.ops.map((o) => (o.op === "text" && o.text === "Page 1 of 1" ? { ...o, text: `Page ${index} of 2 · rows 1–9 · 2026-01-02 – 2026-01-25` } : o)),
  });
  const two = [tile(1), tile(2)];
  assert.equal(caption(textsOf(two[1]!)), "Page 2 of 2 · rows 1–9 · 2026-01-02 – 2026-01-25", "control: the second tile carries the plotter's caption");
  const pages = wallPrintPages(two, constraints);
  assert.equal(pages.length, two.length + constraints.length, "every page of both parts, in order");
  assert.equal(caption(textsOf(pages[0]!)), "Sheet 1 of 2 · rows 1–9 · 2026-01-02 – 2026-01-25");
  assert.equal(caption(textsOf(pages[1]!)), "Sheet 2 of 2 · rows 1–9 · 2026-01-02 – 2026-01-25");
  assert.ok(!pages.flatMap(textsOf).some((t) => /^Page \d+ of \d+/.test(t)), "no page claims to be one of N pages");
  assert.equal(pages.at(-1), constraints[0], "the constraints list is passed through untouched");
});

/** Decided 2026-10-06: "Sheet 1 of 1" lays nothing out — one wall sheet carries no caption at all. */
test("ONE wall sheet carries no sheet caption — and nothing else on it is dropped", () => {
  const { out } = build();
  assert.equal(out.pages.length, 1, "control: the demo's look-ahead is one wall sheet");
  const textsOf = (p: (typeof out.pages)[number]) => p.ops.filter((o) => o.op === "text").map((o) => (o as { text: string }).text);
  const before = textsOf(out.pages[0]!);
  assert.ok(before.includes("Page 1 of 1"), "control: the plotter drew its caption");
  const constraints = [{ ...out.pages[0]!, ops: [] }];
  const pages = wallPrintPages(out.pages, constraints);
  const after = textsOf(pages[0]!);
  assert.ok(!after.some((t) => /^(Page|Sheet) \d+ of \d+/.test(t)), `a lone wall sheet still says which of how many it is: ${after.find((t) => / of \d/.test(t))}`);
  assert.deepEqual(after, before.filter((t) => t !== "Page 1 of 1"), "only the caption left — every other word is still drawn");
  assert.equal(pages[0]!.ops.length, out.pages[0]!.ops.length - 1, "exactly one op removed");
  assert.equal(pages.at(-1), constraints[0], "the constraints list follows, untouched");
});

test("the wall-print action builds its PDF through wallPrintPages", () => {
  // ⚠ Read as SOURCE: the action returns the PDF as bytes, and its text is drawn in embedded glyphs
  // a test cannot read back. Weaker than driving it, and said so; the sweep's export probe looks.
  const src = readFileSync(fileURLToPath(new URL("./actions/outputLookaheadActions.ts", import.meta.url)), "utf8");
  const start = src.indexOf('name: "schedule.exportLookAheadPdf"');
  assert.ok(start > 0, "the action is where this test looks for it");
  const body = src.slice(start, src.indexOf("\n});", start));
  assert.match(body, /pagesToPdf\(pages,/, "the handler writes `pages`");
  assert.match(body, /const pages = wallPrintPages\(out\.pages, table\);/, "and `pages` are the wall sheets renamed, then the list");
});
