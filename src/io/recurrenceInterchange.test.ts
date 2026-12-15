/**
 * Recurring tasks through the exports (0.6.5).
 *
 * - Schedule XML: the summary carries the format's own `<Recurring>1</Recurring>`, the occurrences go as
 *   ordinary tasks with their Start No Earlier Than dates, and our import reads the pattern back from
 *   those dates — the same pattern, the same occurrences, the same schedule. The report says the
 *   pattern itself is not in the format.
 * - XER: no repeating activity, so it is FLATTENED — a WBS node with an activity per occurrence — and
 *   the report says the pattern (and what held each occurrence on its date) does not travel.
 * - CSV, XLSX and ICS carry the occurrences as rows / events, and their reports now say the pattern
 *   did not travel — counted per recurring task, and only when one is in the file.
 * - A schedule with nothing repeating exports byte-for-byte as before.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "@xmldom/xmldom";
import { toScheduleXml } from "./export/scheduleXml";
import { toScheduleXer } from "./export/xer";
import { toScheduleCsv } from "./export/csv";
import { toScheduleXlsx } from "./export/xlsx";
import { toIcs } from "./export/ics";
import { importScheduleXml } from "./import/scheduleXml";
import { ReportBuilder } from "./fidelity";
import { createRow, createScheduleSheet } from "../model/factory";
import { orderBetween } from "../model/order";
import { describePattern, durationWords, occurrencesOf, planCreateRecurring, RecurrencePatternSchema, rhythmWords, type RecurrencePatternInput } from "../model/recurrence";
import { scheduleSheet } from "../engine/bridge";
import type { Sheet } from "../model";

const parser = (s: string) => new DOMParser().parseFromString(s, "text/xml") as unknown as Document;
const NOW = Date.parse("2026-10-18T12:00:00Z");

function plain(): Sheet {
  const base = createScheduleSheet("Site");
  const col = (s: string) => base.columns.find((c) => c.system === s)!.id;
  // An ordinary summary beside the series, so "the flag is on the recurring summary only" can fail.
  const phase = createRow({ [base.columns[0].id]: "Substructure" }, null, orderBetween(null, null));
  const pour = createRow({ [base.columns[0].id]: "Pour slab", [col("duration")]: "5d" }, phase.id, orderBetween(null, null));
  return { ...base, schedule: { ...base.schedule, projectStart: "2026-11-02" }, rows: [phase, pour] };
}

function withSeries(raw: RecurrencePatternInput, name = "Site meeting"): Sheet {
  const made = planCreateRecurring(plain(), { name, pattern: RecurrencePatternSchema.parse(raw) });
  assert.ok(!("error" in made));
  return made.sheet;
}

const xmlOf = (sheet: Sheet, report?: ReportBuilder) => toScheduleXml({ sheet, result: scheduleSheet(sheet), now: NOW, report });
const datesByName = (sheet: Sheet) => {
  const r = scheduleSheet(sheet)!;
  const name = sheet.columns[0]!.id;
  // ⚠ The series only: the export writes no project start, so an unconstrained task comes back on the default.
  return sheet.rows
    .filter((row) => String(row.cells[name]).startsWith("Site meeting"))
    .map((row) => `${String(row.cells[name])}:${r.tasks.get(String(row.id))?.start}`)
    .join(" ");
};

const SERIES: RecurrencePatternInput[] = [
  { every: "week", weekdays: [1, 3], start: "2026-11-02", count: 6 },
  { every: "month", monthBy: "weekday", nth: 1, weekday: 2, start: "2026-11-01", count: 4, duration: "0d" },
  { every: "day", start: "2026-11-05", count: 5, duration: "2h" },
];

test("⛔ Schedule XML writes the format's Recurring flag on the summary — and on nothing else", () => {
  const sheet = withSeries(SERIES[0]!);
  const xml = xmlOf(sheet);
  const tasks = [...xml.matchAll(/<Task>[\s\S]*?<\/Task>/g)].map((m) => m[0]);
  const flagged = tasks.filter((t) => t.includes("<Recurring>1</Recurring>"));
  assert.equal(flagged.length, 1);
  assert.match(flagged[0]!, /<Name>Site meeting<\/Name>/);
  assert.match(flagged[0]!, /<Summary>1<\/Summary>/);
  // Each occurrence is an ordinary task held on its date.
  const meetings = tasks.filter((t) => /<Name>Site meeting \d+<\/Name>/.test(t));
  assert.equal(meetings.length, 6);
  for (const t of meetings) assert.match(t, /<ConstraintType>4<\/ConstraintType>/);
});

test("⛔ Schedule XML round trip: the same pattern, the same occurrences, the same dates", () => {
  for (const raw of SERIES) {
    const sheet = withSeries(raw);
    const report = new ReportBuilder("Schedule XML");
    const { sheet: back, report: imported } = importScheduleXml(xmlOf(sheet, report), { parser });
    const [id, rec] = Object.entries(sheet.recurrences)[0]!;
    const backEntries = Object.entries(back.recurrences);
    assert.equal(backEntries.length, 1, `no recurring task came back for ${describePattern(rec)}`);
    const [backId, backRec] = backEntries[0]!;
    assert.deepEqual(
      occurrencesOf(back, backId).map((o) => o.date),
      occurrencesOf(sheet, id).map((o) => o.date),
      describePattern(rec),
    );
    // The same rhythm and duration; the start comes back as the first occurrence's date, the end as a count.
    assert.equal(rhythmWords(backRec), rhythmWords(rec));
    assert.equal(durationWords(backRec.duration), durationWords(rec.duration));
    assert.equal(datesByName(back), datesByName(sheet));
    assert.ok(imported.entries.some((e) => e.what === "recurring task" && e.level === "carried"));
    assert.ok(report.build(sheet.rows.length).entries.some((e) => e.what === "recurring task" && e.level === "approximated"));
  }
});

test("⚠ an imported recurring summary whose dates fit no pattern stays an ordinary summary — and says so", () => {
  const sheet = withSeries(SERIES[0]!);
  // Move one occurrence off the rhythm.
  const cd = sheet.columns.find((c) => c.system === "constraintDate")!.id;
  const rec = Object.values(sheet.recurrences)[0]!;
  const odd = sheet.rows.find((r) => String(r.id) === rec.occurrences[2])!;
  const moved = { ...sheet, rows: sheet.rows.map((r) => (r === odd ? { ...r, cells: { ...r.cells, [cd]: "2026-11-13" } } : r)) };
  const { sheet: back, report } = importScheduleXml(xmlOf(moved), { parser });
  assert.deepEqual(back.recurrences, {});
  assert.equal(back.rows.length, moved.rows.length, "the occurrences still came in, as tasks");
  assert.ok(report.entries.some((e) => e.what === "recurring task" && e.level === "approximated"));
});

/**
 * A file written by hand, so an occurrence's Start No Earlier Than date and its scheduled start can
 * disagree — which our own export never writes. Pinned by the 0.6.5 mutation sweep.
 */
const HAND = (kids: string) => `<?xml version="1.0" encoding="UTF-8"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Hand</Name>
  <StartDate>2026-11-02T08:00:00</StartDate>
  <Tasks>
    <Task><UID>1</UID><Name>Meeting</Name><OutlineLevel>1</OutlineLevel><Summary>1</Summary><Recurring>1</Recurring></Task>${kids}
  </Tasks>
</Project>`;
const handKid = (uid: number, start: string, constraint?: { type: string; date: string }) =>
  `<Task><UID>${uid}</UID><Name>Meeting ${uid}</Name><OutlineLevel>2</OutlineLevel><Duration>PT8H0M0S</Duration><Start>${start}T08:00:00</Start>` +
  (constraint ? `<ConstraintType>${constraint.type}</ConstraintType><ConstraintDate>${constraint.date}T08:00:00</ConstraintDate>` : "") +
  `</Task>`;
const MONDAYS = rhythmWords(RecurrencePatternSchema.parse({ every: "week", weekdays: [1], start: "2026-11-02", count: 3 }));
const importedSeries = (xml: string) => {
  const { sheet, report } = importScheduleXml(xml, { parser });
  const entries = Object.entries(sheet.recurrences);
  // ⚠ The PATTERN read from the dates — an occurrence row still lists its own constraint date, whatever was inferred.
  const rec = entries.length === 1 ? entries[0]![1] : null;
  return { sheet, report, rhythm: rec ? [rec.start, rhythmWords(rec), rec.count] : null };
};

test("import: an occurrence's Start No Earlier Than date is its date, over the start the file scheduled", () => {
  // Held on Mondays, scheduled (say, by a late predecessor) on Tuesdays.
  const xml = HAND(
    handKid(2, "2026-11-03", { type: "4", date: "2026-11-02" }) +
      handKid(3, "2026-11-10", { type: "4", date: "2026-11-09" }) +
      handKid(4, "2026-11-17", { type: "4", date: "2026-11-16" }),
  );
  assert.deepEqual(importedSeries(xml).rhythm, ["2026-11-02", MONDAYS, 3]);
});

test("import: any OTHER constraint's date is not the occurrence's date — the scheduled start is", () => {
  // Finish No Earlier Than on Wednesdays, scheduled on Mondays.
  const xml = HAND(
    handKid(2, "2026-11-02", { type: "6", date: "2026-11-04" }) +
      handKid(3, "2026-11-09", { type: "6", date: "2026-11-11" }) +
      handKid(4, "2026-11-16", { type: "6", date: "2026-11-18" }),
  );
  assert.deepEqual(importedSeries(xml).rhythm, ["2026-11-02", MONDAYS, 3]);
});

test("import: a file's recurring summary with no tasks under it does not repeat, and the import still reads", () => {
  const { sheet, report } = importedSeries(HAND(""));
  assert.deepEqual(sheet.recurrences, {});
  assert.equal(sheet.rows.length, 1);
  assert.equal(report.entries.find((e) => e.what === "recurring task")?.level, "approximated");
});

test("⛔ XER flattens a recurring task and the report says what did not travel", () => {
  const sheet = withSeries(SERIES[0]!);
  const report = new ReportBuilder("XER");
  const xer = toScheduleXer({ sheet, result: scheduleSheet(sheet), now: NOW, report });
  // An activity per occurrence, the summary a WBS node.
  const tasks = xer.split("\n").filter((l) => l.startsWith("%R") && /Site meeting \d/.test(l));
  assert.equal(tasks.length, 6);
  assert.ok(xer.split("\n").some((l) => l.startsWith("%R") && /\tSite meeting(\t|$)/.test(l)), "no WBS node for the series");
  const entry = report.build(sheet.rows.length).entries.find((e) => e.what === "recurring task");
  assert.equal(entry?.level, "approximated");
  assert.match(entry?.detail ?? "", /pattern is not carried/);
});

test("⛔ a schedule with nothing repeating exports exactly as before — no flag, no report line", () => {
  const sheet = plain();
  const xmlReport = new ReportBuilder("Schedule XML");
  const xml = xmlOf(sheet, xmlReport);
  assert.ok(!xml.includes("<Recurring>"));
  assert.ok(!xmlReport.build(2).entries.some((e) => e.what === "recurring task"));
  // The same sheet with an explicit empty map writes the same bytes.
  assert.equal(xmlOf({ ...sheet, recurrences: {} }), xml);
  const xerReport = new ReportBuilder("XER");
  toScheduleXer({ sheet, result: scheduleSheet(sheet), now: NOW, report: xerReport });
  assert.ok(!xerReport.build(2).entries.some((e) => e.what === "recurring task"));
});

// ── CSV, XLSX and ICS ─────────────────────────────────────────────────────────────────────────

/** Two recurring tasks — a 1-day weekly meeting and a milestone monthly inspection. */
function twoSeries(): Sheet {
  const one = withSeries(SERIES[0]!);
  const made = planCreateRecurring(one, { name: "Inspection", pattern: RecurrencePatternSchema.parse(SERIES[1]!) });
  assert.ok(!("error" in made));
  return made.sheet;
}

const lineOf = (report: ReportBuilder, rows: number) => report.build(rows).entries.find((e) => e.what === "recurring task");

test("⛔ CSV: the occurrences go as rows, and the report says the pattern does not — once per recurring task", () => {
  const sheet = twoSeries();
  const report = new ReportBuilder("CSV", "export");
  const csv = toScheduleCsv({ sheet, result: scheduleSheet(sheet), report });
  assert.equal(csv.split("\r\n").filter((l) => /Site meeting \d/.test(l)).length, 6, "every occurrence is a row");
  const entry = lineOf(report, sheet.rows.length);
  assert.equal(entry?.level, "approximated");
  assert.equal(entry?.count, 2, "two recurring tasks");
  assert.match(entry?.detail ?? "", /no place for the pattern itself/);
});

test("⛔ XLSX: the occurrences are grouped rows, and the report says the pattern does not travel", () => {
  const sheet = twoSeries();
  const report = new ReportBuilder("XLSX", "export");
  toScheduleXlsx({ sheet, result: scheduleSheet(sheet), now: NOW, report });
  const entry = lineOf(report, sheet.rows.length);
  assert.equal(entry?.level, "approximated");
  assert.equal(entry?.count, 2);
  assert.match(entry?.detail ?? "", /grouped under it/);
});

test("⛔ ICS: each occurrence its own event, and the report says so — only for a series that reached the file", () => {
  const sheet = twoSeries();
  const result = scheduleSheet(sheet);
  // The default writes milestones only: the inspections (0d) go, the meetings (1d) do not.
  const report = new ReportBuilder("iCalendar", "export");
  const ics = toIcs({ sheet, result, now: NOW, report });
  assert.equal(ics.split("\r\n").filter((l) => /^SUMMARY:Inspection \d/.test(l)).length, 4, "an event per inspection");
  assert.ok(!ics.includes("RRULE"), "no repeating event");
  const entry = lineOf(report, sheet.rows.length);
  assert.equal(entry?.level, "approximated");
  assert.equal(entry?.count, 1, "the inspections only — no meeting reached the file");
  assert.match(entry?.detail ?? "", /its own event/);
  // Every row: both series are in the file now.
  const all = new ReportBuilder("iCalendar", "export");
  toIcs({ sheet, result, now: NOW, scope: "all", report: all });
  assert.equal(lineOf(all, sheet.rows.length)?.count, 2);
});

test("⛔ CSV, XLSX and ICS say nothing about recurring tasks when nothing repeats", () => {
  const sheet = plain();
  const result = scheduleSheet(sheet);
  const reports = [new ReportBuilder("CSV", "export"), new ReportBuilder("XLSX", "export"), new ReportBuilder("iCalendar", "export")];
  toScheduleCsv({ sheet, result, report: reports[0] });
  toScheduleXlsx({ sheet, result, now: NOW, report: reports[1] });
  toIcs({ sheet, result, now: NOW, scope: "all", report: reports[2] });
  for (const r of reports) assert.equal(lineOf(r, 2), undefined);
  // ⚠ A pattern whose every occurrence was deleted writes nothing that repeats — no line either.
  const series = withSeries(SERIES[0]!);
  const occ = new Set(Object.values(series.recurrences)[0]!.occurrences);
  const emptied = { ...series, rows: series.rows.filter((r) => !occ.has(String(r.id))) };
  const csvReport = new ReportBuilder("CSV", "export");
  toScheduleCsv({ sheet: emptied, result: scheduleSheet(emptied), report: csvReport });
  assert.equal(lineOf(csvReport, emptied.rows.length), undefined);
  // …and in a calendar, where the emptied task is now an ordinary event of its own.
  const icsReport = new ReportBuilder("iCalendar", "export");
  toIcs({ sheet: emptied, result: scheduleSheet(emptied), now: NOW, scope: "all", report: icsReport });
  assert.equal(lineOf(icsReport, emptied.rows.length), undefined);
  // …and in XER, which flattens nothing when there are no occurrences (pinned by the 0.6.5 mutation sweep).
  const xerReport = new ReportBuilder("XER", "export");
  toScheduleXer({ sheet: emptied, result: scheduleSheet(emptied), now: NOW, report: xerReport });
  assert.equal(lineOf(xerReport, emptied.rows.length), undefined);
  const control = new ReportBuilder("XER", "export");
  toScheduleXer({ sheet: series, result: scheduleSheet(series), now: NOW, report: control });
  assert.equal(lineOf(control, series.rows.length)?.count, 1, "control: with its occurrences, the series is named");
});
