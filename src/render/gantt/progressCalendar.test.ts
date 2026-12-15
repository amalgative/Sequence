/**
 * The calendar §4.7's progress line is measured against — `plan.md` D-series.
 *
 * ⚠⚠ **Found by `tools/symbol-reach.mjs` on 2026-09-02: its one export was named by
 * no test anywhere.** It is also a file the mutation sweep can barely touch — a null
 * check and two additions — so nothing had measured it from either direction.
 *
 * ⚠⚠ **ONE DECISION, TWO READERS.** `Gantt.tsx` compiles this to DRAW the progress
 * line; `ScheduleView.tsx` compiles it to SAY how far a row deviates. Its header:
 * *"If those two disagreed, the timeline would speak a different number from the one
 * it is drawing, and nothing would ever catch it — a chart and an announcement have
 * no common assertion between them."* This file is that common assertion.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileProgressCalendar } from "./progressCalendar";
import { DEFAULT_CALENDAR } from "../../engine/calendar/calendar";
import { toDayIndex } from "../../model/dates";

const WINDOW = { from: "2026-03-01", to: "2026-06-01" };

test("⚠⚠ no window compiles to `undefined`, and the caller must not paper over it", () => {
  /**
   * ⚠ **`progressLine` degrades to PLAIN days when handed no calendar**, so a caller
   * that passed `undefined` would report calendar days beside a chart drawn in
   * working days — wrong by exactly the weekends, and most visibly on the rows most
   * worth hearing about. Returning `undefined` is correct here; it is the CALLERS
   * that must not reach this state, which is what the source guard below is for.
   */
  assert.equal(compileProgressCalendar(null), undefined);
  assert.equal(compileProgressCalendar(undefined), undefined);
});

test("⚠ a window compiles to the DEFAULT calendar — §4.1's per-row calendars are not here yet", () => {
  const cal = compileProgressCalendar(WINDOW);
  assert.ok(cal, "a real window compiled to nothing");
  assert.equal(cal.id, DEFAULT_CALENDAR.id);
});

test("⚠⚠ the compiled window is padded by EXACTLY ±400 days — asserted AT the bound", () => {
  /**
   * ⚠⚠ **The padding is load-bearing, and its own header says why.**
   * `addWorkingDays` THROWS past the compiled window rather than extrapolating, and a
   * progress front can legitimately land outside the programme's span — a badly
   * imported percentage on a long task will do it. `progressLine` catches and
   * degrades, so **too narrow a window is a silent UNIT CHANGE, not a crash**: the
   * line quietly starts being measured in calendar days.
   *
   * ⚠ So this lands ON the boundary in both directions rather than either side of it.
   * A test at ±100 would pass against a padding of 200 and measure the middle of the
   * range instead of the rule — this record's single most repeated finding.
   */
  const cal = compileProgressCalendar(WINDOW)!;
  const from = toDayIndex(WINDOW.from);
  const to = toDayIndex(WINDOW.to);

  assert.doesNotThrow(() => cal.isWorking(from - 400), "the window is narrower than 400 days before the start");
  assert.doesNotThrow(() => cal.isWorking(to + 400), "the window is narrower than 400 days after the end");
  assert.throws(() => cal.isWorking(from - 401), "the window is WIDER than the documented 400 days before the start");
  assert.throws(() => cal.isWorking(to + 401), "the window is WIDER than the documented 400 days after the end");
});

test("⚠ working-day arithmetic near the far edge does not throw — what the padding is FOR", () => {
  // The padding exists so a progress front outside the programme's span still lands
  // inside the compiled window. This is that case, rather than the bound itself.
  const cal = compileProgressCalendar(WINDOW)!;
  const to = toDayIndex(WINDOW.to);
  assert.doesNotThrow(() => cal.addWorkingDays(to + 390, 5));
});

test("⚠⚠ two compilations of the SAME window agree — the chart and the announcement", () => {
  // The claim in the header, asserted directly: `Gantt.tsx` and `ScheduleView.tsx`
  // each compile this, and a difference between them would have no common assertion
  // anywhere else in the product.
  const a = compileProgressCalendar(WINDOW)!;
  const b = compileProgressCalendar(WINDOW)!;
  const from = toDayIndex(WINDOW.from);
  for (let d = from; d < from + 90; d++) {
    assert.equal(a.isWorking(d), b.isWorking(d), `the two compilations disagree on day ${d}`);
  }
  assert.equal(a.countWorkingDays(from, from + 89), b.countWorkingDays(from, from + 89));
});

test("⚠⚠ BOTH readers still go through this function — a source guard", () => {
  /**
   * ⚠⚠ **The real risk is not arithmetic, it is one caller drifting.** If somebody
   * inlined `compileCalendars(...)` into `Gantt.tsx` — or passed `undefined` from
   * `ScheduleView.tsx` — the tests above would all still pass while the chart and the
   * announcement began speaking different units. Nothing else in the product compares
   * a drawn line with a spoken number.
   *
   * ⚠ This is the same shape as `model/duration.isMilestone`'s source guard, added
   * when that rule turned out to have six copies and the function named after it had
   * none. A whole-file search answers "is the call here", never "is it doing the
   * work" — so this asserts the import AND that no caller compiles its own.
   */
  for (const caller of ["src/render/gantt/Gantt.tsx", "src/render/ScheduleView.tsx"]) {
    const src = readFileSync(caller, "utf8");
    assert.match(src, /compileProgressCalendar/, `${caller} no longer uses the shared progress calendar`);
    assert.doesNotMatch(
      src,
      /compileCalendars\s*\(/,
      `${caller} compiles its OWN calendar — the chart and the announcement can now disagree`,
    );
  }
});

test("compileProgressCalendar honours projectCalendar workdays and exceptions within ±400 padding", () => {
  const custom = {
    ...DEFAULT_CALENDAR,
    id: "cal_6day",
    name: "Six-day + site shutdown",
    workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const,
    exceptions: [{ date: "2026-04-06", working: false }],
  };
  const cal = compileProgressCalendar(WINDOW, { ...custom, workdays: [...custom.workdays] })!;
  assert.equal(cal.id, "cal_6day");
  // 2026-04-04 is Saturday (working in 6-day week); 2026-04-06 is Monday shutdown exception
  assert.equal(cal.isWorking(toDayIndex("2026-04-04")), true);
  assert.equal(cal.isWorking(toDayIndex("2026-04-06")), false);
  const from = toDayIndex(WINDOW.from);
  const to = toDayIndex(WINDOW.to);
  assert.doesNotThrow(() => cal.isWorking(from - 400));
  assert.throws(() => cal.isWorking(to + 401));
});
