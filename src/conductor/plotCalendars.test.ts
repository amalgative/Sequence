/**
 * The printed plot and the Gantt image draw with the sheet's calendars — read off the PLOTTED PAGE,
 * through the two real callers (`actions.plotContext`, `ganttImage.planGanttImage`).
 *
 * ⚠⚠ **Until 0.6.5 neither caller set `PlotInput.calendar`**, so every page shaded Saturday and Sunday
 * whatever the project calendar said — on a four-day week the Fridays printed white and a holiday was
 * not shaded — and the printed progress line counted plain calendar days, on every sheet, while the
 * screen counted each row's working days. Each case here asserts days only the RIGHT calendar gives,
 * beside the same programme on the built-in Monday-to-Friday as its control.
 *
 * ⚠ The progress line's points are compared with the SCREEN's own (`progressCalendarFor` +
 * `progressLine`, what `Gantt.tsx` draws), and also pinned to a weekday, so a page that agreed with a
 * screen that was itself wrong would still be caught.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readyPlotContext } from "./actions";
import { planGanttImage } from "./ganttImage";
import { useSheetStore } from "../store/sheetStore";
import { scheduleSheet } from "../engine/bridge";
import { progressCalendarFor } from "../engine/progressCalendar";
import { progressLine } from "../engine/progressLine";
import type { CalendarDef } from "../engine/calendar/calendar";
import type { ScheduleResult } from "../engine/schedule/types";
import { plot, type PlotInput } from "../output/plot";
import { createTemplate, shippedTemplates, type OutputTemplate } from "../output/template";
import type { DrawOp } from "../output/draw";
import { THEME_PRESETS } from "../theme/themes";
import { createRow, createScheduleSheet } from "../model/factory";
import { orderBetween } from "../model/order";
import { dayOfWeek, fromDayIndex, toDayIndex } from "../model/dates";
import type { Sheet } from "../model";

/** Monday to Thursday, with Wednesday 18 November 2026 off. */
const FOUR_DAY: CalendarDef = {
  id: "cal_four",
  name: "Four-day week",
  workdays: ["monday", "tuesday", "wednesday", "thursday"],
  hoursPerDay: 10,
  exceptions: [{ date: "2026-11-18", working: false }],
};
const HOLIDAY = "2026-11-18";
const DATA_DATE = "2026-11-16";

/** Two 8d rows started Monday 2 November 2026 and a quarter done (or `percent`); data date Monday the 16th. */
function programme(projectCalendar: CalendarDef | null, buildCalendar?: CalendarDef, percent = 0.25): Sheet {
  const base = createScheduleSheet("Calendars on the page");
  const col = (s: string) => base.columns.find((c) => c.system === s)!.id;
  const name = base.columns[0]!.id;
  const cells = (n: string) => ({
    [name]: n,
    [col("duration")]: "8d",
    [col("actualStart")]: "2026-11-02",
    [col("percentCompleteDuration")]: percent,
  });
  const own = buildCalendar ? { [col("calendar")]: buildCalendar.id } : {};
  const build = createRow({ ...cells("Build"), ...own }, null, orderBetween(null, null));
  const other = createRow(cells("Other"), null, orderBetween(build.order ?? null, null));
  return {
    ...base,
    schedule: {
      ...base.schedule,
      projectStart: "2026-11-02",
      dataDate: DATA_DATE,
      projectCalendar,
      ...(buildCalendar ? { calendars: [buildCalendar] } : {}),
    },
    rows: [build, other],
  };
}

function template(shade: boolean): OutputTemplate {
  const t = createTemplate("Calendars", shippedTemplates()[0]);
  t.showNonWorking = shade;
  t.showProgressLine = true;
  // ⚠ Links off so the ONLY polyline on the page is the progress line; legend off so the only
  // non-working-coloured rects are the shading.
  t.showLinks = false;
  t.showLegend = false;
  return t;
}

type Rect = Extract<DrawOp, { op: "rect" }>;
type Poly = Extract<DrawOp, { op: "polyline" }>;

/**
 * What a page shades and where its progress line bends, as dates. The shading is the rects that
 * appear only with `showNonWorking` on; the timeline's origin is the progress line's own foot, which
 * stands on the data date.
 */
function readPage(on: DrawOp[], off: DrawOp[]): { shaded: string[]; points: string[] } {
  const polys = on.filter((o): o is Poly => o.op === "polyline");
  assert.equal(polys.length, 1, `expected exactly one polyline (the progress line) — got ${polys.length}`);
  const pts = polys[0]!.points;
  const dataX = pts[0]![0];
  const key = (r: Rect) => `${Math.round(r.x)}:${Math.round(r.y)}:${Math.round(r.w)}:${Math.round(r.h)}`;
  const offKeys = new Set(off.filter((o): o is Rect => o.op === "rect").map(key));
  const bands = on.filter((o): o is Rect => o.op === "rect" && !offKeys.has(key(o)));
  assert.ok(bands.length > 4, `only ${bands.length} shaded bands — too few to read a week from`);
  const px = bands[0]!.w;
  const dateAt = (x: number) => fromDayIndex(toDayIndex(DATA_DATE) + Math.round((x - dataX) / px));
  return {
    shaded: [...new Set(bands.map((b) => dateAt(b.x)))].sort(),
    points: pts.slice(1, -1).map(([x]) => dateAt(x)),
  };
}

/** The screen's progress points — what `Gantt.tsx` draws — for the same sheet and result. */
function screenPoints(sheet: Sheet, result: ScheduleResult): string[] {
  const calendarFor = progressCalendarFor(sheet, result, { from: result.projectStart, to: result.projectFinish });
  return progressLine({
    rows: sheet.rows.map((r) => ({ id: r.id, result: result.tasks.get(r.id) })),
    dataDate: DATA_DATE,
    calendarFor,
  }).map((p) => fromDayIndex(p.day));
}

const weekday = (d: string) => dayOfWeek(toDayIndex(d));
const inSpan = (shaded: string[], from: string, to: string) => shaded.filter((d) => d >= from && d <= to);

/** The two callers, each handing the plotter what it would hand it in the app. */
const CALLERS: Record<string, (sheet: Sheet) => Promise<{ page: (shade: boolean) => DrawOp[]; result: ScheduleResult; input: PlotInput }>> = {
  "print (plotContext)": async (sheet) => {
    useSheetStore.getState().setSheet(sheet);
    const ctx = await readyPlotContext();
    if ("error" in ctx) throw new Error(ctx.error);
    const input = ctx.input as PlotInput;
    return {
      result: input.result,
      input,
      page: (shade) => plot({ ...input, template: template(shade) }).pages.flatMap((p) => p.ops),
    };
  },
  "Gantt image (planGanttImage)": async (sheet) => {
    const result = scheduleSheet(sheet)!;
    const make = (shade: boolean) => {
      const p = planGanttImage(
        { range: { from: "2026-11-02", to: "2026-12-06" }, rows: "all", grid: false, theme: "light", titleBlock: false },
        { sheet, result, template: template(shade), dataDate: DATA_DATE, viewport: null, appTheme: { preset: "light", colors: THEME_PRESETS.light } },
      );
      if ("error" in p) throw new Error(p.error);
      return p;
    };
    return { result, input: make(true).input, page: (shade) => make(shade).page.ops };
  },
};

for (const [caller, build] of Object.entries(CALLERS)) {
  test(`control (${caller}): on the built-in week the page shades Saturday and Sunday only`, async () => {
    const sheet = programme(null);
    const { page } = await build(sheet);
    const { shaded } = readPage(page(true), page(false));
    const span = inSpan(shaded, "2026-11-02", "2026-11-22");
    assert.deepEqual(span, ["2026-11-07", "2026-11-08", "2026-11-14", "2026-11-15", "2026-11-21", "2026-11-22"]);
  });

  test(`⛔ (${caller}) a four-day project week: Fridays and the holiday are shaded, Monday to Thursday are not`, async () => {
    const sheet = programme(FOUR_DAY);
    const { page, input } = await build(sheet);
    const { shaded } = readPage(page(true), page(false));
    const span = inSpan(shaded, "2026-11-02", "2026-11-22");
    assert.deepEqual(span, ["2026-11-06", "2026-11-07", "2026-11-08", "2026-11-13", "2026-11-14", "2026-11-15", HOLIDAY, "2026-11-20", "2026-11-21", "2026-11-22"]);
    assert.equal(input.calendar?.id, FOUR_DAY.id, "the plotter is handed the project calendar for its shading");
  });

  test(`⛔ (${caller}) the progress line is measured on each row's working days — as the screen draws it`, async () => {
    const sheet = programme(FOUR_DAY);
    const { page, result } = await build(sheet);
    const { points } = readPage(page(true), page(false));
    assert.deepEqual(points, screenPoints(sheet, result), "the page's progress points are the screen's");
    // The screen's own answer, pinned: a quarter of the row's Monday-to-Thursday days is Mon 2 – Thu 5,
    // so its front is Monday the 9th — counted in plain days it fell on Sunday the 8th.
    assert.deepEqual(points, ["2026-11-09", "2026-11-09"]);
    for (const d of points) assert.notEqual(weekday(d), 5, `a progress point on Friday ${d}, a day nobody works`);
  });

  test(`⛔ (${caller}) control: on the built-in week too the line counts working days, not calendar days`, async () => {
    const sheet = programme(null);
    const { page, result } = await build(sheet);
    const { points } = readPage(page(true), page(false));
    assert.deepEqual(points, screenPoints(sheet, result));
    assert.deepEqual(points, ["2026-11-06", "2026-11-06"], "the screen's Monday-to-Friday answer — plain days put it on Sunday the 8th");
  });

  test(`⛔ (${caller}) a ROW's own calendar: that row's point is on its week, its neighbour's on the project's`, async () => {
    /**
     * Not one calendar for the whole line: the row naming the four-day week is measured on it.
     * ⚠ HALF done, not a quarter: at a quarter the four-day and Monday-to-Friday walks happen to
     * meet on the same Monday, and a page measuring every row on the project week passed.
     * Build is planned Mon 2 – Mon 23 on Mondays to Thursdays (the 18th off): 12 days, half is 6 —
     * the front is Wednesday the 11th. Walked on Monday-to-Friday, 16 days, half 8: Thursday the 12th.
     */
    const sheet = programme(null, FOUR_DAY, 0.5);
    const { page, result } = await build(sheet);
    const { points, shaded } = readPage(page(true), page(false));
    assert.deepEqual(points, screenPoints(sheet, result));
    assert.deepEqual(points, ["2026-11-11", "2026-11-11"], "Build on its four-day week, Other on the project's");
    assert.ok(!shaded.includes("2026-11-13"), "control: the shading is the PROJECT's week — a Friday the row does not work is still white");
  });
}

test("⛔ the Gantt image's calendar covers its RANGE as well as the programme — a picture past the programme is shaded too", () => {
  /**
   * A custom range can run far past the programme. The calendar is compiled over both, padded by 400
   * days; compiled over the programme alone, every day more than 400 days after its finish fell back
   * to Saturday and Sunday, so the far end of the picture printed its Fridays white.
   */
  const sheet = programme(FOUR_DAY);
  const result = scheduleSheet(sheet)!;
  const make = (shade: boolean) => {
    const p = planGanttImage(
      { range: { from: "2025-06-01", to: "2028-03-31" }, rows: "all", grid: false, theme: "light", titleBlock: false },
      { sheet, result, template: template(shade), dataDate: DATA_DATE, viewport: null, appTheme: { preset: "light", colors: THEME_PRESETS.light } },
    );
    if ("error" in p) throw new Error(p.error);
    return p.page.ops;
  };
  const { shaded } = readPage(make(true), make(false));
  // Both ends: June 2025 is more than 400 days before the programme starts, March 2028 more than 400 after it ends.
  assert.ok(toDayIndex("2025-06-30") < toDayIndex(result.projectStart) - 400, "the fixture: June 2025 is before the programme's own window");
  assert.ok(toDayIndex("2028-03-01") > toDayIndex(result.projectFinish) + 400, "the fixture: March 2028 is beyond the programme's own window");
  for (const [from, to, n] of [["2025-06-01", "2025-06-30", 4], ["2028-03-01", "2028-03-31", 5]] as const) {
    const month = inSpan(shaded, from, to);
    const fridays = month.filter((d) => weekday(d) === 5);
    assert.equal(fridays.length, n, `the ${n} Fridays from ${from} should all be shaded — shaded: ${month.join(", ")}`);
  }
});

test("the printed key names the active project calendar rather than falling back to \"Sat/Sun\"", async () => {
  /**
   * ⚠ `plotChrome.ts` names the active calendar (`Non-working (${input.calendar.name})`) so a
   * custom site calendar reads cleanly instead of claiming Saturday/Sunday.
   */
  for (const [sheet, wantLabel] of [
    [programme(null), "Non-working (Standard 5-day)"],
    [programme(FOUR_DAY), "Non-working (Four-day week)"],
  ] as const) {
    useSheetStore.getState().setSheet(sheet);
    const ctx = await readyPlotContext();
    if ("error" in ctx) throw new Error(ctx.error);
    const t = template(true);
    t.showLegend = true;
    const texts = plot({ ...(ctx.input as PlotInput), template: t })
      .pages.flatMap((p) => p.ops)
      .filter((o): o is Extract<DrawOp, { op: "text" }> => o.op === "text")
      .map((o) => o.text);
    assert.ok(texts.includes("Task"), "control: the legend is drawn at all");
    assert.ok(texts.includes(wantLabel), `no "${wantLabel}" key — the legend read: ${texts.filter((x) => /working/i.test(x)).join(", ")}`);
    assert.ok(!texts.includes("Non-working (Sat/Sun)"), "fell back to Sat/Sun instead of naming the sheet calendar");
  }
});

test("⚠⚠ every place that plots the live schedule hands the plotter its calendars — a source guard", () => {
  /**
   * The two callers above are tested on the page. The output PREVIEW builds its own input in a React
   * component this file cannot mount, and a preview that shaded Sat/Sun over an export that shaded
   * the project week would be §12.11's "the preview IS the export" broken. So each builder must call
   * the one helper — and the plotter must still READ what it is handed.
   */
  for (const file of ["src/conductor/actions/plotContext.ts", "src/conductor/ganttImage.ts", "src/ui/OutputPreview.tsx"]) {
    assert.match(readFileSync(file, "utf8"), /plotCalendarsFor\(/, `${file} builds a plot without the sheet's calendars`);
  }
});
