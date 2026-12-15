/**
 * The Gantt shades the SHEET's own days off — §6.2's non-working shading.
 *
 * ⚠⚠ Found in 0.6.5: `Gantt.tsx`'s `draw` shaded Saturday and Sunday, written out inline, whatever the
 * sheet's calendar said — so on a four-day week the Fridays stayed unshaded and a shutdown was
 * invisible, beside bars the engine had stepped over those days.
 *
 * ⚠ The canvas is not drawn here, so the predicate is pinned as behaviour and the draw as a source
 * guard: the call is there, and the inline weekend test is gone. A guard proves the wiring, never the
 * arithmetic — that is the first two tests' job.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nonWorkingDayOf } from "./nonWorkingShading";
import { createScheduleSheet } from "../../model/factory";
import { toDayIndex } from "../../model/dates";
import type { ProjectCalendar } from "../../model/scheduleSettings";
import type { Sheet } from "../../model";

const FROM = toDayIndex("2026-11-01");
const TO = toDayIndex("2026-11-30");
// Thu 5, Fri 6, Sat 7, Mon 9, Wed 11, Sat 21 November 2026.
const DAYS = ["2026-11-05", "2026-11-06", "2026-11-07", "2026-11-09", "2026-11-11", "2026-11-21"];

function sheetOn(projectCalendar: ProjectCalendar | null): Sheet {
  const base = createScheduleSheet("Shading");
  return { ...base, schedule: { ...base.schedule, projectCalendar } };
}

const shaded = (sheet: Sheet) => {
  const off = nonWorkingDayOf(sheet, FROM, TO);
  return Object.fromEntries(DAYS.map((d) => [d, off(toDayIndex(d))]));
};

test("control: on the built-in week the weekend is shaded and the weekdays are not", () => {
  assert.deepEqual(shaded(sheetOn(null)), {
    "2026-11-05": false,
    "2026-11-06": false,
    "2026-11-07": true,
    "2026-11-09": false,
    "2026-11-11": false,
    "2026-11-21": true,
  });
});

test("⛔ the project's own calendar: Fridays and the shutdown are shaded, the worked Saturday is not", () => {
  const four: ProjectCalendar = {
    id: "cal_four",
    name: "Four-day week",
    workdays: ["monday", "tuesday", "wednesday", "thursday"],
    hoursPerDay: 10,
    exceptions: [
      { date: "2026-11-11", working: false },
      { date: "2026-11-21", working: true },
    ],
  };
  assert.deepEqual(shaded(sheetOn(four)), {
    "2026-11-05": false,
    "2026-11-06": true,
    "2026-11-07": true,
    "2026-11-09": false,
    "2026-11-11": true,
    "2026-11-21": false,
  });
});

test("⚠ a day outside the compiled window falls back to the built-in week rather than throwing", () => {
  const off = nonWorkingDayOf(sheetOn(null), FROM, TO);
  assert.equal(off(toDayIndex("2027-01-02")), true, "a Saturday past the window");
  assert.equal(off(toDayIndex("2027-01-04")), false, "a Monday past the window");
});

test("⚠⚠ the Gantt's draw shades through this, and no longer writes out its own weekend — a source guard", () => {
  const src = readFileSync("src/render/gantt/Gantt.tsx", "utf8");
  assert.match(src, /nonWorkingDayOf\(sheet, ts\.from, ts\.to\)/, "the Gantt no longer builds its shading from the sheet's calendar");
  assert.match(src, /if \(nonWorkingDay\(d\)\) \{\s*c\.fillStyle = p\.nonWorking;/, "the draw no longer shades through it");
  assert.doesNotMatch(src, /dow === 0 \|\| dow === 6/, "the draw writes out Saturday and Sunday again");
});
