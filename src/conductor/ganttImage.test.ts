/**
 * The Gantt image, read off the PLOTTED PAGE — the rows drawn, the dates the timescale covers, the
 * page's size — not off the inputs this module builds: a narrowed sheet handed to a plotter that
 * ignored it would pass any test of the sheet alone (`lookAheadPrint.test.ts`'s rule).
 *
 * The demo programme: Substructure (summary) over Excavate 5–9 Jan → Blinding 12–13 Jan → Rebar and
 * formwork 14–21 Jan → Pour slab 22 Jan → Cure 23–29 Jan → Strip formwork 30 Jan–2 Feb →
 * Substructure complete 3 Feb.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import { toDayIndex } from "../model/dates";
import { shippedTemplates } from "../output/template";
import { THEME_PRESETS } from "../theme/themes";
import type { ViewportSnapshot } from "../model/timelineSurface";
import { UnderlaySchema } from "../model/underlay";
import { bytesToImageSrc, encodePng } from "../output/image";
import { ganttImageFilename, planGanttImage, type GanttImageRequest } from "./ganttImage";
import { ganttImageRequest } from "./actions";

const sheet = demoSheet();
const result = scheduleSheet(sheet)!;
const nameCol = sheet.columns[0].id;
const idOf = (name: string) => String(sheet.rows.find((r) => r.cells[nameCol] === name)!.id);
const NAMES = sheet.rows.map((r) => String(r.cells[nameCol]));

const REQ: GanttImageRequest = { range: "visible", rows: "view", grid: false, theme: "light", titleBlock: false };

function plan(req: Partial<GanttImageRequest> = {}, viewport: ViewportSnapshot | null = null) {
  const p = planGanttImage({ ...REQ, ...req }, {
    sheet,
    result,
    template: shippedTemplates()[0],
    viewport,
    appTheme: { preset: "dark", colors: THEME_PRESETS.dark },
  });
  if ("error" in p) throw new Error(p.error);
  const texts = p.page.ops.filter((o) => o.op === "text").map((o) => (o as { text: string }).text);
  return { ...p, texts };
}

/** Which task names are DRAWN — whole-string matches, so "Substructure" is not found inside "Substructure complete". */
const drawn = (texts: string[]) => NAMES.filter((n) => texts.includes(n));

const VIEW: ViewportSnapshot = {
  rowIds: [idOf("Blinding"), idOf("Pour slab"), idOf("Cure")],
  gridWidthPx: 420,
  timeline: { from: "2026-01-12", to: "2026-01-25", widthPx: 840 },
};

test("rows 'view' plots EXACTLY the view's rows — and the control, 'all', plots every one", () => {
  const view = plan({}, VIEW);
  assert.deepEqual(drawn(view.texts), ["Blinding", "Pour slab", "Cure"]);
  assert.equal(view.rows, 3);
  const all = plan({ rows: "all" }, VIEW);
  assert.deepEqual(drawn(all.texts), NAMES, "control: every row's name is on the all-rows page");
  assert.equal(all.rows, NAMES.length);
});

test("range 'visible' fits the dates on screen to the timeline — the plotter is handed that span", () => {
  const p = plan({}, VIEW);
  assert.equal(p.from, "2026-01-12");
  assert.equal(p.to, "2026-01-25");
  assert.equal(p.input.result.projectStartDay, toDayIndex("2026-01-12"));
  assert.equal(p.input.result.projectFinishDay, toDayIndex("2026-01-25"));
  // 14 days across ~600px is a day-per-column scale: the day numbers of the window are drawn,
  // and a day outside it is not.
  assert.ok(p.texts.includes("12") && p.texts.includes("25"), `day labels: ${p.texts.filter((t) => /^\d{1,2}$/.test(t)).join(",")}`);
  assert.ok(!p.texts.includes("26") && !p.texts.includes("11"), "no day outside the window is labelled");
  const whole = plan({ range: "programme" }, VIEW);
  assert.equal(whole.input.result.projectStartDay, result.projectStartDay, "control: the programme range is the engine's span");
  assert.equal(whole.input.result.projectFinishDay, result.projectFinishDay);
  const custom = plan({ range: { from: "2026-01-20", to: "2026-01-31" } }, VIEW);
  assert.equal(custom.input.result.projectStartDay, toDayIndex("2026-01-20"));
});

test("with no schedule view mounted, 'visible' and 'view' fall back to everything — and say so", () => {
  const p = plan();
  assert.equal(p.from, result.projectStart);
  assert.equal(p.rows, NAMES.length);
  assert.equal(p.notes.length, 2, p.notes.join(" | "));
});

test("the page is as wide as the screen's layout and exactly as tall as its rows — one page", () => {
  const three = plan({}, VIEW);
  // 840 timeline (exactly the screen's) + a 201.6px name strip + 15px margins, rounded.
  assert.equal(three.page.widthPx, 1072);
  const all = plan({ rows: "all" }, VIEW);
  assert.equal(all.page.widthPx, three.page.widthPx);
  // ⚠ Five more rows, so a taller page — by about five rows, not by a paper size.
  const grew = all.page.heightPx - three.page.heightPx;
  const rowPx = Math.round(((shippedTemplates()[0].type.cell / 72) * 96) * 2);
  assert.ok(Math.abs(grew - 5 * rowPx) <= 2, `grew ${grew}px for 5 rows of ${rowPx}px`);
  assert.ok(three.page.heightPx < 400, `three rows make a short picture, not a sheet: ${three.page.heightPx}px`);
  // ⚠ Exactly: header, three rows, footer and the margins, plus the ONE pixel of slack the fit keeps
  // for the millimetre round trip — not two (mutation sweep 2026-10-06).
  assert.equal(three.page.heightPx, 147);
  assert.equal(three.page.index, 1);
  assert.equal(three.page.total, 1, "every row on ONE page");
  assert.ok(!three.texts.some((t) => /^Page \d+ of/.test(t)), "no page caption on a picture");
});

test("the raster: width 1920 lands at 1920; scale 2 doubles the layout; no choice is 2×", () => {
  const w = plan({ width: 1920 }, VIEW);
  assert.equal(w.canvas.width, 1920);
  assert.equal(w.canvas.height, Math.round(w.page.heightPx * (1920 / w.page.widthPx)));
  const s = plan({ scale: 2 }, VIEW);
  assert.deepEqual([s.canvas.width, s.canvas.height], [s.page.widthPx * 2, s.page.heightPx * 2]);
  assert.equal(plan({}, VIEW).canvas.width, s.canvas.width);
});

test("grid columns: off draws the names alone; on adds the visible columns' headers", () => {
  const off = plan({}, VIEW);
  const on = plan({ grid: true }, VIEW);
  assert.ok(!off.texts.includes("Duration"), "names only: no Duration header");
  assert.ok(on.texts.includes("Duration"), `grid on: the Duration header is drawn (${on.texts.slice(0, 12).join(" | ")})`);
  // The grid's visible columns at their OWN widths beside the screen's 840px timeline — headers whole.
  const gridPx = sheet.columns.filter((c) => !c.hidden).reduce((n, c) => n + (c.width || 120), 0);
  assert.equal(on.page.widthPx, gridPx + 840 + 30);
  assert.ok(!on.texts.some((t) => t.endsWith("…") && /^[A-Z]/.test(t) && t.length < 6), `no header cut to a stub: ${on.texts.filter((t) => t.endsWith("…")).join(", ")}`);
});

test("a narrowed image numbers predecessors as the SCREEN does, not by the rows it happens to plot", () => {
  const on = plan({ grid: true }, VIEW);
  // Pour slab follows Rebar and formwork — row 4 on screen, and not one of the three rows drawn.
  assert.ok(on.texts.includes("4"), `Pour slab's predecessor reads 4: ${on.texts.filter((t) => /^[\d?]/.test(t) && t.length < 3).join(",")}`);
  assert.ok(!on.texts.includes("?"), "no predecessor reads as unknown because its row is not in the picture");
});

test("theme: light is the template's paper; app is the app's ground", () => {
  const bg = (p: ReturnType<typeof plan>) => (p.page.ops.find((o) => o.op === "rect") as { fill: string }).fill;
  assert.equal(bg(plan({}, VIEW)), shippedTemplates()[0].palette.background);
  assert.equal(bg(plan({ theme: "app" }, VIEW)), THEME_PRESETS.dark.bgApp);
});

test("a view with no rows is refused with a reason, not drawn blank", () => {
  const p = planGanttImage(REQ, { sheet, result, template: shippedTemplates()[0], viewport: { ...VIEW, rowIds: [] }, appTheme: { preset: "dark", colors: THEME_PRESETS.dark } });
  assert.ok("error" in p && /no rows/.test(p.error));
});

test("the underlay is drawn only for the WHOLE programme — a range that starts on the project start but ends early leaves it out, and says so", () => {
  const u = UnderlaySchema.parse({ id: "und_img", name: "Plan", src: bytesToImageSrc(encodePng(new Uint8Array(4 * 3 * 3).fill(90), 4, 3)), width: 4, height: 3, x: 0.25, y: 0.1, scale: 0.5, opacity: 0.4 });
  const withUnderlay = (range: GanttImageRequest["range"]) => {
    const p = planGanttImage({ ...REQ, range }, { sheet, result, template: shippedTemplates()[0], viewport: null, appTheme: { preset: "dark", colors: THEME_PRESETS.dark }, underlays: [u] });
    if ("error" in p) throw new Error(p.error);
    return p;
  };
  const LEFT_OUT = "The underlay is left out: it is placed against the whole programme, not part of it.";
  const whole = withUnderlay("programme");
  assert.deepEqual(whole.input.underlays, [u], "control: the whole programme carries it");
  assert.ok(!whole.notes.includes(LEFT_OUT));
  // Same first day, an earlier last day: still part of the programme, not the whole of it.
  const early = withUnderlay({ from: result.projectStart, to: "2026-01-23" });
  assert.notEqual(early.to, result.projectFinish, "control: the range really ends before the programme");
  assert.deepEqual(early.input.underlays, []);
  assert.ok(early.notes.includes(LEFT_OUT), `notes: ${early.notes.join(" | ")}`);
  // …and an end on the programme's last day with a later first day.
  const late = withUnderlay({ from: "2026-01-12", to: result.projectFinish });
  assert.deepEqual(late.input.underlays, []);
  assert.ok(late.notes.includes(LEFT_OUT));
  // With NO underlay there is nothing to leave out, so nothing is said.
  assert.ok(!plan({ range: { from: "2026-01-12", to: "2026-01-23" } }).notes.includes(LEFT_OUT));
});

test("the timescale's scale counts the range's days INCLUSIVELY — 60 days on the 960px default timeline is exactly a day column each", () => {
  // No view mounted: the default 960px timeline. 5 Jan – 5 Mar is 60 days, both ends counted, so
  // 16px a day — the day tier's threshold, ON it. One day more and it is the week tier.
  const sixty = plan({ range: { from: "2026-01-05", to: "2026-03-05" } });
  assert.equal(toDayIndex(sixty.to) - toDayIndex(sixty.from) + 1, 60, "control: 60 days, counted inclusively");
  assert.deepEqual(sixty.input.template.timescale.tiers.map((t) => t.unit), ["month", "day"]);
  const sixtyOne = plan({ range: { from: "2026-01-05", to: "2026-03-06" } });
  assert.deepEqual(sixtyOne.input.template.timescale.tiers.map((t) => t.unit), ["month", "week"], "control: one day more is past the threshold");
});

test("the action's request: a SCALE is honoured — the export's default width applies only when neither is given", () => {
  // Mutation sweep 2026-10-06: Export defaults to 1920 wide, and a width wins over a scale — so the
  // default must not be filled in when the caller asked for a scale, or the scale is silently ignored.
  const scaled = ganttImageRequest({ scale: 3 }, 1920);
  assert.ok(!("error" in scaled));
  assert.equal(scaled.width, undefined, "a scale was asked for: no width to win over it");
  assert.equal(scaled.scale, 3);
  const plain = ganttImageRequest({}, 1920);
  assert.ok(!("error" in plain));
  assert.equal(plain.width, 1920, "neither given: the export's default width");
  const both = ganttImageRequest({ width: 800, scale: 3 }, 1920);
  assert.ok(!("error" in both));
  assert.equal(both.width, 800, "a width given wins");
});

test("without a canvas (no document) both image actions refuse in words, and draw nothing", async () => {
  assert.equal(typeof document, "undefined", "control: this runtime has no DOM");
  const { conductor } = await import("./actions");
  for (const name of ["output.copyImage", "output.exportImage"]) {
    const r = await conductor.dispatch(name, {});
    assert.ok(r.ok, `${name}: ${JSON.stringify(r)}`);
    assert.match(String((r.result as { error?: string }).error), /needs a canvas/, name);
  }
});

test("the file is named after the schedule", () => {
  assert.equal(ganttImageFilename("Ground floor — worked example"), "Ground_floor_worked_example-gantt.png");
  assert.equal(ganttImageFilename(""), "schedule-gantt.png");
});
