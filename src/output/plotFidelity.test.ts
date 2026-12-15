import { test } from "node:test";
import assert from "node:assert/strict";
import { createRow, createScheduleSheet, demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import { createChangeControlSheet, revisedBudgetTitleNote } from "../engine/changeControl";
import { createTemplate } from "./template";
import { plot } from "./plot";
import { projectCalendarForPlot } from "./plotTypes";
import type { TextOp } from "./draw";
import { calendarExceptionMap } from "../render/calendar/layout";
import type { CalendarDef } from "../engine/calendar/calendar";

function pageText(page: ReturnType<typeof plot>["pages"][number]): string {
  return page.ops
    .filter((o): o is TextOp => o.op === "text")
    .map((o) => o.text)
    .join("\n");
}

test("projectCalendarForPlot returns undefined without projectCalendar and compiles custom 4-day calendar into plot shading/legend", () => {
  const baseSheet = demoSheet();
  const baseResult = scheduleSheet(baseSheet)!;
  assert.equal(projectCalendarForPlot(baseSheet, baseResult), undefined);

  const fourDayCal: CalendarDef = {
    id: "cal_four_day",
    name: "Four-day site",
    workdays: ["monday", "tuesday", "wednesday", "thursday"],
    hoursPerDay: 10,
    exceptions: [{ date: "2026-01-12", working: false, note: "Site safety standdown" }],
  };
  const customSheet = {
    ...baseSheet,
    schedule: { ...baseSheet.schedule, projectCalendar: fourDayCal },
  };
  const customResult = scheduleSheet(customSheet)!;
  const compiled = projectCalendarForPlot(customSheet, customResult);
  assert.ok(compiled, "expected compiled WorkingCalendar when projectCalendar is set");
  assert.equal(compiled.name, "Four-day site");

  const tpl = createTemplate("Calendar fidelity");
  tpl.showNonWorking = true;
  tpl.showLegend = true;
  const plotted = plot({ template: tpl, sheet: customSheet, result: customResult, calendar: compiled });
  const text = pageText(plotted.pages[0]!);
  assert.match(text, /Non-working \(Four-day site\)/);
});

test("revisedBudgetTitleNote returns undefined when costing is off or no populated Change Control sheet exists, and renders in title block when active", () => {
  const uncosted = createScheduleSheet("Main");
  const cc = createChangeControlSheet("Change Control");
  const cols = Object.fromEntries(cc.columns.map((c) => [c.name, c.id]));
  cc.rows.push(
    createRow({
      [cols["Title"]!]: "Foundation redesign",
      [cols["Status"]!]: "Approved",
      [cols["Budget delta"]!]: 25000,
      [cols["Committed"]!]: 10000,
      [cols["Actual"]!]: 0,
    }),
    createRow({
      [cols["Title"]!]: "Pending facade option",
      [cols["Status"]!]: "Pending",
      [cols["Budget delta"]!]: 5000,
      [cols["Committed"]!]: 0,
      [cols["Actual"]!]: 0,
    }),
  );

  assert.equal(revisedBudgetTitleNote({ ...uncosted, costingEnabled: false }, [uncosted, cc]), undefined);

  const costed = {
    ...demoSheet(),
    costingEnabled: true,
    cost: { baseCurrency: "USD", eacFormula: "cpi" as const, exchangeRates: [] },
  };
  const emptyCc = createChangeControlSheet("Empty CC");
  assert.equal(revisedBudgetTitleNote(costed, [costed]), undefined);
  assert.equal(revisedBudgetTitleNote(costed, [costed, emptyCc]), undefined);

  const note = revisedBudgetTitleNote(costed, [costed, cc]);
  assert.ok(note, "expected Revised BAC title note");
  assert.match(note, /^Revised BAC \$25,000 \(\+\$25,000 approved, \+\$5,000 pending\)$/);

  const res = scheduleSheet(costed)!;
  const tpl = createTemplate("Wide Output");
  tpl.page.sizeId = "A1";
  const plotted = plot({
    template: tpl,
    sheet: costed,
    result: res,
    revisedBudgetNote: note,
    dataDate: "2026-01-12",
  });
  const text = pageText(plotted.pages[0]!);
  assert.ok(text.includes("Revised BAC $25,000"), `expected Revised BAC note in title block, got:\n${text}`);
});

test("calendarExceptionMap indexes exceptions with last-write-wins semantics and omits empty note fields cleanly", () => {
  assert.equal(calendarExceptionMap(undefined).size, 0);
  const cal: CalendarDef = {
    id: "cal_ex",
    name: "Test Cal",
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
    exceptions: [
      { date: "2026-05-01", working: false, note: "Bank holiday" },
      { date: "2026-05-02", working: true },
      { date: "2026-05-01", working: true, note: "Special shift" },
    ],
  };
  const map = calendarExceptionMap(cal);
  assert.equal(map.size, 2);
  assert.deepEqual(map.get("2026-05-01"), { working: true, note: "Special shift" });
  assert.deepEqual(map.get("2026-05-02"), { working: true });
});
