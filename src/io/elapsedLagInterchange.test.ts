/**
 * ⛔ An ELAPSED lag (`+3ed`, calendar days, §4.4) through every door a programme comes in or goes out
 * by — Schedule XML, XER and CSV — and said in the fidelity report wherever a format
 * cannot carry it.
 *
 * - **Schedule XML can.** `LagFormat` 8 is `ed`, and `LinkLag` is then tenths of a CALENDAR
 *   minute: one elapsed day is 14400 whatever the working day is. Read through hours-per-day it
 *   would be three working days on an 8-hour calendar.
 * - **XER cannot, per relationship.** An XER relationship has no elapsed flag; the only way the XER scheduler counts a
 *   lag in calendar time is the project-wide option that lays EVERY lag on the 24-hour calendar.
 *   The importer honours that option; the exporter writes an elapsed lag as working days and says so.
 * - **CSV carries the cell text**, so `3+2ed` goes out and comes back as typed.
 *
 * Every positive case has a CONTROL beside it: the same link with a working-day lag, which must
 * read exactly as it always did.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "@xmldom/xmldom";
import { importScheduleXml } from "./import/scheduleXml";
import { toScheduleXml } from "./export/scheduleXml";
import { importXer } from "./import/xer";
import { toScheduleXer } from "./export/xer";
import { parseXer, rowsOf } from "./import/xerTokens";
import { importDelimited } from "./import/csv";
import { toScheduleCsv } from "./export/csv";
import { ReportBuilder } from "./fidelity";
import { createRow, createScheduleSheet } from "../model/factory";
import { orderBetween } from "../model/order";
import { encodeLink, readLinks } from "../model/predecessorCell";
import { scheduleSheet } from "../engine/bridge";
import type { Link } from "../engine/schedule/types";
import type { Row, Sheet } from "../model";

const parser = (s: string) => new DOMParser().parseFromString(s, "text/xml") as unknown as Document;
const nameOf = (s: Sheet, r: Row) => String(r.cells[s.columns[0].id] ?? "");
const find = (s: Sheet, n: string) => s.rows.find((r) => nameOf(s, r) === n)!;
const predCol = (s: Sheet) => s.columns.find((c) => c.system === "predecessors")!.id;
/** A row's links with `from` turned back into a NAME, so two sheets with different ids compare. */
const linksByName = (s: Sheet, n: string) =>
  readLinks(find(s, n).cells[predCol(s)]).map((l) => ({ ...l, from: nameOf(s, s.rows.find((r) => String(r.id) === l.from)!) }));

/**
 * Pour 4d → FS+1ed → Strip 1d (the elapsed link), and Pour → SS+2d → Clean 1d (the working control).
 * Project start Mon 5 Jan 2026, so Pour finishes Thu 8 and +1ed is Fri 9: Strip starts Mon 12.
 */
function sheetWithLags(): Sheet {
  const base = createScheduleSheet("Elapsed lags");
  const dur = base.columns.find((c) => c.system === "duration")!.id;
  const pred = predCol(base);
  const name = base.columns[0].id;
  let order: string | null = null;
  const add = (cells: Record<string, unknown>): Row => {
    order = orderBetween(order, null);
    return createRow(cells, null, order);
  };
  const pour = add({ [name]: "Pour", [dur]: "4d" });
  const strip = add({ [name]: "Strip", [dur]: "1d" });
  const clean = add({ [name]: "Clean", [dur]: "1d" });
  strip.cells[pred] = [encodeLink({ from: String(pour.id), type: "FS", lagDays: 1, lagElapsed: true })];
  clean.cells[pred] = [encodeLink({ from: String(pour.id), type: "SS", lagDays: 2 })];
  return { ...base, rows: [pour, strip, clean] };
}
const STRIP: Omit<Link, "from"> & { from: string } = { from: "Pour", type: "FS", lagDays: 1, lagElapsed: true };
const CLEAN: Omit<Link, "from"> & { from: string } = { from: "Pour", type: "SS", lagDays: 2 };

test("⛔ the sheet's own schedule honours a typed elapsed lag (the bridge carries it to the engine)", () => {
  const s = sheetWithLags();
  const r = scheduleSheet(s)!;
  assert.equal(r.tasks.get(String(find(s, "Pour").id))!.finish, "2026-01-08", "control: Pour ends Thursday");
  assert.equal(r.tasks.get(String(find(s, "Strip").id))!.start, "2026-01-12", "Fri 9 + the next day is Saturday → Monday");
  assert.equal(r.tasks.get(String(find(s, "Clean").id))!.start, "2026-01-07", "control: SS+2d is two working days");
});

/* ── Schedule XML ───────────────────────────────────────────────────────────── */

const scheduleXmlWith = (lag: string, format: string, hoursPerDay = 8) => `<?xml version="1.0" encoding="UTF-8"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Lags</Name><StartDate>2026-01-05T08:00:00</StartDate><HoursPerDay>${hoursPerDay}</HoursPerDay>
  <Tasks>
    <Task><UID>1</UID><Name>A</Name><OutlineLevel>1</OutlineLevel><Duration>PT8H0M0S</Duration></Task>
    <Task><UID>2</UID><Name>B</Name><OutlineLevel>1</OutlineLevel><Duration>PT8H0M0S</Duration>
      <PredecessorLink><PredecessorUID>1</PredecessorUID><Type>1</Type><LinkLag>${lag}</LinkLag><LagFormat>${format}</LagFormat></PredecessorLink>
    </Task>
  </Tasks>
</Project>`;

test("⛔ Schedule XML import: LagFormat 8 (ed) is an ELAPSED lag, and 43200 tenths is THREE calendar days", () => {
  const { sheet, report } = importScheduleXml(scheduleXmlWith("43200", "8"), { parser });
  assert.deepEqual(linksByName(sheet, "B"), [{ from: "A", type: "FS", lagDays: 3, lagElapsed: true }]);
  assert.ok(report.entries.some((e) => e.level === "carried" && e.what === "elapsed lag" && e.count === 1), "the report says it came across");
});

test("⛔ Schedule XML import: the estimated elapsed format (40, `ed?`) is elapsed too, and a 10-hour day changes nothing", () => {
  const { sheet } = importScheduleXml(scheduleXmlWith("43200", "40", 10), { parser });
  assert.deepEqual(linksByName(sheet, "B"), [{ from: "A", type: "FS", lagDays: 3, lagElapsed: true }]);
});

test("control: Schedule XML import — the SAME 43200 tenths in LagFormat 7 (working days) is 9 working days", () => {
  const { sheet, report } = importScheduleXml(scheduleXmlWith("43200", "7"), { parser });
  assert.deepEqual(linksByName(sheet, "B"), [{ from: "A", type: "FS", lagDays: 9 }], "72 working hours at 8 a day");
  assert.ok(!report.entries.some((e) => e.what === "elapsed lag"), "and no elapsed lag is reported");
});

test("⛔ Schedule XML export: an elapsed lag is written in calendar minutes with LagFormat 8; a working one is not", () => {
  const sheet = sheetWithLags();
  const xml = toScheduleXml({ sheet, result: scheduleSheet(sheet), now: 0, report: new ReportBuilder("x", "export") });
  const doc = parser(xml);
  const linkOf = (n: string) => {
    const task = [...doc.getElementsByTagName("Task")].find((t) => t.getElementsByTagName("Name")[0]?.textContent === n)!;
    const l = task.getElementsByTagName("PredecessorLink")[0];
    return [l.getElementsByTagName("LinkLag")[0].textContent, l.getElementsByTagName("LagFormat")[0].textContent];
  };
  assert.deepEqual(linkOf("Strip"), ["14400", "8"], "one elapsed day: 24 × 60 × 10");
  assert.deepEqual(linkOf("Clean"), ["9600", "7"], "control: two 8-hour days");
});

test("⛔ Schedule XML round trip: the elapsed lag and the working control come back as they went", () => {
  const sheet = sheetWithLags();
  const xml = toScheduleXml({ sheet, result: scheduleSheet(sheet), now: 0, report: new ReportBuilder("x", "export") });
  const back = importScheduleXml(xml, { parser }).sheet;
  assert.deepEqual(linksByName(back, "Strip"), [STRIP]);
  assert.deepEqual(linksByName(back, "Clean"), [CLEAN]);
});

/* ── XER ──────────────────────────────────────────────────────────────────── */

test("⛔ XER export: an elapsed lag has no equivalent — written as working days and REPORTED", () => {
  const sheet = sheetWithLags();
  const report = new ReportBuilder("XER", "export");
  const xer = toScheduleXer({ sheet, result: scheduleSheet(sheet), now: 0, hoursPerDay: 8, report });
  const lags = rowsOf(parseXer(xer), "TASKPRED").map((p) => p.lag_hr_cnt).sort();
  assert.deepEqual(lags, ["16", "8"], "1ed as one 8-hour day; the control's 2d as 16 hours");
  const entry = report.build(3).entries.find((e) => e.what === "elapsed lag");
  assert.equal(entry?.level, "approximated");
  assert.equal(entry?.count, 1);
  assert.match(String(entry?.detail), /no elapsed lag/i);
});

test("control: XER export of working-day lags only reports no elapsed lag", () => {
  const sheet = sheetWithLags();
  const strip = find(sheet, "Strip");
  strip.cells[predCol(sheet)] = [encodeLink({ from: String(find(sheet, "Pour").id), type: "FS", lagDays: 1 })];
  const report = new ReportBuilder("XER", "export");
  toScheduleXer({ sheet, result: scheduleSheet(sheet), now: 0, hoursPerDay: 8, report });
  assert.ok(!report.build(3).entries.some((e) => e.what === "elapsed lag"));
});

const rec = (...cells: string[]) => cells.join("\t");
const xerWith = (projectFields: string[], projectValues: string[]) =>
  [
    rec("%T", "PROJECT"),
    rec("%F", "proj_id", "proj_short_name", ...projectFields),
    rec("%R", "P1", "Lags", ...projectValues),
    rec("%T", "CALENDAR"),
    rec("%F", "clndr_id", "clndr_name", "day_hr_cnt", "clndr_data"),
    rec("%R", "C8", "Standard", "8", ""),
    rec("%T", "TASK"),
    rec("%F", "task_id", "task_name", "clndr_id", "task_type", "target_drtn_hr_cnt"),
    rec("%R", "A", "A", "C8", "TT_Task", "8"),
    rec("%R", "B", "B", "C8", "TT_Task", "8"),
    rec("%T", "TASKPRED"),
    rec("%F", "task_pred_id", "task_id", "pred_task_id", "pred_type", "lag_hr_cnt"),
    rec("%R", "1", "B", "A", "PR_FS", "72"),
    rec("%E"),
  ].join("\n");

test("⛔ XER import: a project that lays lags on the 24-hour calendar gives ELAPSED lags — 72h is 3ed", () => {
  const { sheet, report } = importXer(xerWith(["sched_calendar_on_relationship_lag"], ["rcal_24Hour"]));
  assert.deepEqual(linksByName(sheet, "B"), [{ from: "A", type: "FS", lagDays: 3, lagElapsed: true }]);
  assert.ok(report.entries.some((e) => e.level === "carried" && e.what === "elapsed lag"));
});

test("control: XER import — the same 72h on the successor's or predecessor's calendar is 9 working days", () => {
  for (const [fields, values] of [
    [[], []],
    [["sched_calendar_on_relationship_lag"], ["rcal_Predecessor"]],
    [["sched_calendar_on_relationship_lag"], ["rcal_Successor"]],
  ] as const) {
    const { sheet, report } = importXer(xerWith([...fields], [...values]));
    assert.deepEqual(linksByName(sheet, "B"), [{ from: "A", type: "FS", lagDays: 9 }], String(values));
    assert.ok(!report.entries.some((e) => e.what === "elapsed lag"), String(values));
  }
});

/* ── CSV ────────────────────────────────────────────────────────────────────── */

test("⛔ CSV import: `1+1ed` is stored as an elapsed lag and SCHEDULES as one", () => {
  const { sheet, report } = importDelimited(
    ["Task Name\tDur\tPredecessors", "Pour\t4d\t", "Strip\t1d\t1+1ed", "Clean\t1d\t1SS+2d"].join("\n"),
  );
  assert.deepEqual(report.failures, []);
  assert.deepEqual(linksByName(sheet, "Strip"), [STRIP]);
  assert.deepEqual(linksByName(sheet, "Clean"), [CLEAN], "control: a working-day lag");
  assert.equal(scheduleSheet(sheet)!.tasks.get(String(find(sheet, "Strip").id))!.start, "2026-01-12");
});

test("⛔ CSV export writes `1+1ed`, and importing that file gives the same links back", () => {
  const sheet = sheetWithLags();
  const csv = toScheduleCsv({ sheet, result: scheduleSheet(sheet) });
  assert.match(csv, /"1\+1ed"/, "the elapsed lag as the cell shows it");
  assert.match(csv, /"1SS\+2d"/, "control: the working lag unchanged");
  // The export carries a WBS column first and computed dates; the importer maps by header.
  const back = importDelimited(csv).sheet;
  assert.deepEqual(linksByName(back, "Strip"), [STRIP]);
  assert.deepEqual(linksByName(back, "Clean"), [CLEAN]);
});
