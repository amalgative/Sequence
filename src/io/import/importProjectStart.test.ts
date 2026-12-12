import { test } from "node:test";
import assert from "node:assert/strict";
import { importXer } from "./xer";
import { scheduleSheet } from "../../engine/bridge";
import { DOMParser } from "@xmldom/xmldom";
import { importScheduleXml } from "./scheduleXml";

const parser = (s: string) => new DOMParser().parseFromString(s, "text/xml") as unknown as Document;

/**
 * ⛔ An imported schedule starts where the FILE says it starts. Found 2026-09-23 by the
 * support-site author: neither import read the project start, so every imported programme began
 * on the app's default (2026-01-05), and work with no predecessor and no actuals landed on a date
 * the file never gave. ⚠ The dates below are deliberately NOT the default — a test that used
 * 2026-01-05 would pass against the defect.
 */

const rec = (...cells: string[]) => cells.join("\t");
const xer = (...projectCells: string[][]) =>
  [
    rec("%T", "PROJECT"),
    rec("%F", "proj_id", "proj_short_name", "plan_start_date"),
    ...projectCells.map((c) => rec("%R", ...c)),
    rec("%T", "TASK"),
    rec("%F", "task_id", "task_name", "task_type", "target_drtn_hr_cnt"),
    rec("%R", "T1", "Mobilise", "TT_Task", "16"),
    rec("%E"),
  ].join("\n");

test("⛔ XER: the project's planned start becomes the schedule's start, and the report says so", () => {
  const { sheet, report } = importXer(xer(["P1", "Pier 4", "2027-03-01 08:00"]));
  assert.equal(sheet.schedule.projectStart, "2027-03-01");
  assert.ok(report.entries.some((e) => e.level === "preserved" && e.what === "project start" && /2027-03-01/.test(e.detail ?? "")));
  // ⛔ And the WORK starts there — the setting alone would be a label, not a schedule.
  const result = scheduleSheet(sheet);
  assert.equal(result?.tasks.get(sheet.rows[0].id)?.start, "2027-03-01");
});

test("⚠ XER with no planned start SAYS the schedule fell back to the default", () => {
  const { sheet, report } = importXer(xer(["P1", "Pier 4", ""]));
  const note = report.entries.find((e) => e.what === "project start");
  assert.equal(note?.level, "approximated");
  assert.match(note?.detail ?? "", new RegExp(`the file gives none — the schedule starts on ${sheet.schedule.projectStart}`));
});

const xml = (start: string) => `<?xml version="1.0" encoding="UTF-8"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Pier 4</Name>
  ${start ? `<StartDate>${start}</StartDate>` : ""}
  <Tasks><Task><UID>1</UID><Name>Mobilise</Name><OutlineLevel>1</OutlineLevel><Duration>PT16H0M0S</Duration></Task></Tasks>
</Project>`;

test("⛔ Schedule XML: <StartDate> becomes the schedule's start, and the report says so", () => {
  const { sheet, report } = importScheduleXml(xml("2027-03-01T08:00:00"), { parser });
  assert.equal(sheet.schedule.projectStart, "2027-03-01");
  assert.ok(report.entries.some((e) => e.level === "preserved" && e.what === "project start"));
});

test("⚠ Schedule XML with no <StartDate> says the schedule fell back to the default", () => {
  const { report } = importScheduleXml(xml(""), { parser });
  assert.equal(report.entries.find((e) => e.what === "project start")?.level, "approximated");
});
