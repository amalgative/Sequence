/**
 * §4.7's headline % Complete — the reader, and the three reports that had
 * already chosen for the project.
 *
 * ⚠⚠ **THE POINT OF THE FILE IS THE CHAIN, not the function.** `lookahead()`,
 * `export/scheduleXml.ts` and `export/xer.ts` each carry exactly ONE percent per
 * row, so each had hard-coded % Complete (Duration) — a field with one slot
 * makes this decision whether or not anybody authored it. A test that stopped
 * at `headlinePercentOf` would pass just as happily with all three still
 * hard-coded, which is `defaultSchedulingMode.test.ts`'s own rule.
 *
 * ⚠⚠ **AND THE TWO-SCALE TRAP IS ASSERTED, NOT ASSUMED.** The authored cell is
 * 0–1 and the engine's result is 0–100 (§2.1, `percentScale.test.ts`), they
 * render identically, and this product has shipped that defect twice in
 * opposite directions. Physical and Units have NO engine result, so the branch
 * that used to run only on unscheduled rows now runs on every row of a project
 * that picks either — the rare path became the common one.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { headlinePercentOf } from "./headlinePercent";
import { createRow, createScheduleSheet } from "./factory";
import { findSystemColumn } from "./column";
import type { Sheet } from "./sheet";
import { scheduleSheet } from "../engine/bridge";
import { lookahead } from "../engine/lookahead";
import { toScheduleXml } from "../io/export/scheduleXml";
import { toScheduleXer } from "../io/export/xer";

/** Fixed, because a fidelity report carries the clock and this file does not test it. */
const NOW = Date.parse("2026-08-31T12:00:00Z");
const scheduleXmlOf = (sheet: Sheet) => toScheduleXml({ sheet, result: scheduleSheet(sheet), now: NOW });
const xerOf = (sheet: Sheet) => toScheduleXer({ sheet, result: scheduleSheet(sheet), now: NOW });

const col = (sheet: Sheet, k: string) => findSystemColumn(sheet.columns, k as never)!.id;

/**
 * One task, progressed three different ways at once.
 *
 * ⚠ The three percentages are DELIBERATELY different — 0.4, 0.7, 0.9 — because
 * a fixture where they agreed would let a reader that ignored the setting pass
 * every assertion below. That is the shape `quality.test.ts` records as check
 * 4's failure: a fixture satisfying the property turns a guard into a green
 * light.
 */
function programme(headline: "duration" | "physical" | "units" = "duration"): Sheet {
  const base = createScheduleSheet();
  const name = base.columns[0].id;
  const row = createRow({
    [name]: "Excavate",
    [col(base, "duration")]: "10d",
    // ⚠ 0–1, which is what an AUTHORED percent cell holds (§2.1).
    [col(base, "percentCompleteDuration")]: 0.4,
    [col(base, "percentCompletePhysical")]: 0.7,
    [col(base, "percentCompleteUnits")]: 0.9,
  });
  return {
    ...base,
    rows: [row],
    schedule: { ...base.schedule, headlinePercent: headline },
  };
}

test("the shipped default is Duration, and it is the ENGINE's number", () => {
  const sheet = programme("duration");
  const result = scheduleSheet(sheet);
  assert.ok(result, "the fixture did not schedule at all");
  const task = result.tasks.get(sheet.rows[0].id);
  assert.ok(task, "the fixture did not schedule, so nothing below tests the engine path");
  assert.equal(headlinePercentOf(sheet, sheet.rows[0], task), task.percentCompleteDuration);
  // ⚠ And it is the engine's, not the cell's: 40 either way would prove nothing,
  // so this pins that the value CAME from the result object.
  assert.equal(
    headlinePercentOf(sheet, sheet.rows[0], { percentCompleteDuration: 12.5 }),
    12.5,
    "the task's number is ignored — Duration is reading the cell instead",
  );
});

test("⚠⚠ Physical and Units come from the CELL and are scaled 0–1 → 0–100", () => {
  // The trap. A reader that returned the stored number would answer 0.7 and 0.9
  // — which render as "0.7%" and "0.9%" in an export field that means percent.
  const physical = programme("physical");
  assert.equal(headlinePercentOf(physical, physical.rows[0], { percentCompleteDuration: 40 }), 70);
  const units = programme("units");
  assert.equal(headlinePercentOf(units, units.rows[0], { percentCompleteDuration: 40 }), 90);
});

test("⚠ a value already stated 0–100 is passed through, not multiplied into nonsense", () => {
  // `percentToEngine`'s own rule, asserted through this reader because Physical
  // and Units now take that path on every row rather than only on imports.
  const sheet = programme("physical");
  const row = { ...sheet.rows[0], cells: { ...sheet.rows[0].cells, [col(sheet, "percentCompletePhysical")]: 55 } };
  assert.equal(headlinePercentOf(sheet, row, undefined), 55);
});

test("⚠ an empty cell, a missing column and an unparseable value are all 0", () => {
  const sheet = programme("units");
  const row = { ...sheet.rows[0], cells: { ...sheet.rows[0].cells, [col(sheet, "percentCompleteUnits")]: "" } };
  assert.equal(headlinePercentOf(sheet, row, undefined), 0);
  const noColumn: Sheet = { ...sheet, columns: sheet.columns.filter((c) => c.system !== "percentCompleteUnits") };
  assert.equal(headlinePercentOf(noColumn, sheet.rows[0], undefined), 0);
});

test("⚠ Duration falls back to the CELL when there is no engine result", () => {
  // What both exporters already did for a row the engine did not schedule. The
  // scale conversion has to happen on that path too, and it used to be written
  // out separately in each file.
  const sheet = programme("duration");
  assert.equal(headlinePercentOf(sheet, sheet.rows[0], undefined), 40);
});

test("⚠⚠ the LOOK-AHEAD follows the setting — it hard-coded Duration", () => {
  for (const [basis, expected] of [["physical", 70], ["units", 90]] as const) {
    const sheet = programme(basis);
    const result = scheduleSheet(sheet);
    assert.ok(result, `the ${basis} fixture did not schedule`);
    const la = lookahead(sheet, result, {
      dataDate: sheet.schedule.projectStart!,
      from: sheet.schedule.projectStart!,
      weeks: 6,
    });
    const rows = la.rows;
    assert.ok(rows.length > 0, `the ${basis} fixture produced no look-ahead rows`);
    assert.equal(rows[0].percentComplete, expected, `look-ahead still reports Duration on ${basis}`);
  }
});

test("⚠⚠ Schedule XML's single <PercentComplete> follows the setting", () => {
  const duration = scheduleXmlOf(programme("duration"));
  const units = scheduleXmlOf(programme("units"));
  assert.match(duration, /<PercentComplete>40<\/PercentComplete>/);
  assert.match(units, /<PercentComplete>90<\/PercentComplete>/);
  assert.ok(!units.includes("<PercentComplete>40<"), "the Duration value is still being written");
});

test("⚠⚠ XER's single percent field follows the setting", () => {
  const duration = xerOf(programme("duration"));
  const units = xerOf(programme("units"));
  /**
   * ⚠⚠ **THE TASK ROW, NOT EVERY `%R`, AND THAT IS NOT FUSSINESS.** The first
   * draft of this test matched any `%R` field equal to "40" and failed against a
   * correct export: the CALENDAR row carries `week_hr_cnt = 40`. A substring
   * search over the whole file would have been worse still — 40 and 90 are
   * plausible ids, hours and lags.
   */
  const taskRow = (text: string): string[] => {
    const lines = text.split("\n");
    const at = lines.findIndex((l) => l.startsWith("%T\tTASK"));
    assert.ok(at >= 0, "no TASK table in the export");
    const row = lines.slice(at).find((l) => l.startsWith("%R"));
    assert.ok(row, "the TASK table has no rows");
    return row.split("\t");
  };
  assert.ok(taskRow(duration).includes("40"), "Duration's 40 is not in the task row");
  assert.ok(taskRow(units).includes("90"), "Units' 90 is not in the task row");
  assert.ok(!taskRow(units).includes("40"), "the Duration value is still being written");
});

test("⛔⛔ the headline does NOT move XER's remaining duration or status", () => {
  /**
   * ⚠⚠ **THE FIRST WIRING DID, AND IT WAS FOUND BY LOOKING AT THE ROW.**
   * `remain_drtn_hr_cnt` is `duration × (1 − pct)` and `status_code` derives
   * from the same number; reading the HEADLINE there moved remaining from 48
   * hours to 8 on this fixture merely because the project chose to report
   * Units. **That changes the schedule the file expresses**, which is a much
   * larger claim than "which number a report shows", and the XER scheduler refuses a file
   * whose progress and status disagree.
   *
   * ⚠ On the shipped default the two percentages are the same number, so this
   * guard is the only thing standing between the split and a silent regression.
   */
  const field = (sheet: Sheet, name: string): string => {
    const text = xerOf(sheet);
    const lines = text.split("\n");
    const at = lines.findIndex((l) => l.startsWith("%T\tTASK"));
    const header = lines[at + 1].split("\t");
    const row = lines.slice(at).find((l) => l.startsWith("%R"))!.split("\t");
    const i = header.indexOf(name);
    assert.ok(i > 0, `XER's TASK table has no ${name} column — this test is asserting nothing`);
    return row[i];
  };
  for (const basis of ["duration", "physical", "units"] as const) {
    // 10 days at 8h, 40% done by DURATION → 48 hours left, whatever is reported.
    assert.equal(field(programme(basis), "remain_drtn_hr_cnt"), "48", `${basis} moved the remaining duration`);
    assert.equal(field(programme(basis), "status_code"), "TK_Active", `${basis} moved the status`);
  }
});
