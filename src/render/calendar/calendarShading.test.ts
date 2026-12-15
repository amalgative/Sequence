/**
 * The Calendar view greys out the SHEET's own days off — `spec.md` §6.4's "holidays from the project
 * calendar".
 *
 * ⚠⚠ Found in 0.6.5: the overlay compiled the built-in Monday-to-Friday whatever the sheet said, from
 * when a sheet could hold no calendar. By then it could — so on a four-day week every Friday stayed
 * white, and a site shutdown was not shaded, beside spans the engine had already stepped over them.
 *
 * ⚠ The view itself is rendered, not a helper beside it: what is pinned is the cell a person sees.
 * Static markup reads the store's INITIAL state object (`ui/greyedReason.test.ts` explains), so the
 * state the render should see is put on that object, for this file's process only.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CalendarView } from "./CalendarView";
import { useSheetStore } from "../../store/sheetStore";
import { scheduleSheet } from "../../engine/bridge";
import { createRow, createScheduleSheet } from "../../model/factory";
import { orderBetween } from "../../model/order";
import { toDayIndex } from "../../model/dates";
import type { ProjectCalendar } from "../../model/scheduleSettings";
import type { Sheet } from "../../model";

const FOUR_DAY_WITH_SHUTDOWN: ProjectCalendar = {
  id: "cal_four",
  name: "Four-day week",
  workdays: ["monday", "tuesday", "wednesday", "thursday"],
  hoursPerDay: 10,
  // A Wednesday shutdown, and a Saturday worked.
  exceptions: [
    { date: "2026-11-11", working: false },
    { date: "2026-11-21", working: true },
  ],
};

function sheetOn(projectCalendar: ProjectCalendar | null): Sheet {
  const base = createScheduleSheet("Calendar");
  const col = (s: string) => base.columns.find((c) => c.system === s)!.id;
  const row = createRow({ [base.columns[0]!.id]: "Build", [col("duration")]: "5d" }, null, orderBetween(null, null));
  return { ...base, schedule: { ...base.schedule, projectStart: "2026-11-02", projectCalendar }, rows: [row] };
}

const initial = useSheetStore.getInitialState() as unknown as Record<string, unknown>;

/** Which of these November 2026 days the rendered month greys out. */
function shaded(sheet: Sheet, days: string[]): Record<string, boolean> {
  Object.assign(initial, { sheet, derived: scheduleSheet(sheet) });
  const html = renderToStaticMarkup(createElement(CalendarView));
  const out: Record<string, boolean> = {};
  for (const day of days) {
    const cell = new RegExp(`data-day="${toDayIndex(day)}" style="([^"]*)"`).exec(html);
    assert.ok(cell, `no cell for ${day} — the month did not render`);
    out[day] = /background:rgba\(var\(--wash-rgb\), ?0\.035\)/.test(cell[1]!);
  }
  return out;
}

// Thu 5, Fri 6, Sat 7, Mon 9, Wed 11, Sat 21 November 2026.
const DAYS = ["2026-11-05", "2026-11-06", "2026-11-07", "2026-11-09", "2026-11-11", "2026-11-21"];

test("control: on the built-in week the weekend is grey and the weekdays are not", () => {
  assert.deepEqual(shaded(sheetOn(null), DAYS), {
    "2026-11-05": false,
    "2026-11-06": false,
    "2026-11-07": true,
    "2026-11-09": false,
    "2026-11-11": false,
    "2026-11-21": true,
  });
});

test("⛔ the project's own calendar: Fridays and the shutdown are grey, the worked Saturday is not", () => {
  assert.deepEqual(shaded(sheetOn(FOUR_DAY_WITH_SHUTDOWN), DAYS), {
    "2026-11-05": false,
    "2026-11-06": true,
    "2026-11-07": true,
    "2026-11-09": false,
    "2026-11-11": true,
    "2026-11-21": false,
  });
});
