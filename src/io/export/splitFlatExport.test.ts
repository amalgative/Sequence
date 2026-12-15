/**
 * §4.2's split task through the FLAT exports and the calendar (§12.11, §17.3).
 *
 * - CSV and XLSX write the Splits column whenever a task is paused — it ships hidden, and "hidden
 *   columns are left out" would otherwise drop every pause — and both importers read it back.
 * - ICS writes one event per piece of work: a single event across a pause would book the work on
 *   the days it is stopped.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "@xmldom/xmldom";
import { demoSheet } from "../../model/factory";
import { findSystemColumn, type Sheet } from "../../model";
import { scheduleSheet } from "../../engine/bridge";
import { ReportBuilder } from "../fidelity";
import { toScheduleCsv } from "./csv";
import { toScheduleXlsx } from "./xlsx";
import { toIcs } from "./ics";
import { commasToTabs, importDelimited } from "../import/csv";
import { importXlsx } from "../import/xlsx";

const parser = (s: string) => new DOMParser().parseFromString(s, "text/xml") as unknown as Document;

function sheetWith(splits: string): Sheet {
  const s = demoSheet() as Sheet;
  const name = s.columns[0].id;
  const col = findSystemColumn(s.columns, "splits")!.id;
  return { ...s, rows: s.rows.map((r) => (r.cells[name] === "Excavate" ? { ...r, cells: { ...r.cells, [col]: splits } } : r)) as Sheet["rows"] };
}
const splitsOf = (sheet: Sheet) => {
  const col = findSystemColumn(sheet.columns, "splits")!.id;
  return Object.fromEntries(sheet.rows.map((r) => [String(r.cells[sheet.columns[0].id]).trim(), String(r.cells[col] ?? "")]));
};
const entry = (rb: ReportBuilder, rows: number, what: string) => rb.build(rows).entries.find((e) => e.what === what);

/* ── CSV ──────────────────────────────────────────────────────────────────── */

test("CSV: a paused task brings the hidden Splits column with it, and the report says the pauses travelled", () => {
  for (const splits of ["2d after 2d", "1d after 1d, 1d after 3d"]) {
    const sheet = sheetWith(splits);
    const rb = new ReportBuilder("CSV", "export", "rows");
    const csv = toScheduleCsv({ sheet, result: scheduleSheet(sheet), report: rb });
    const [head, ...lines] = csv.split("\r\n").filter(Boolean);
    assert.ok(head!.split(",").includes('"Splits"'), `${splits}: a Splits column (${head})`);
    assert.ok(lines.some((l) => l.startsWith('"1.1","Excavate"') && l.includes(`"${splits}"`)), `${splits}: Excavate's row carries it`);
    assert.deepEqual([entry(rb, sheet.rows.length, "Split tasks")?.level, entry(rb, sheet.rows.length, "Split tasks")?.count], ["carried", 1]);
  }
});

test("CSV round trip: export → import keeps the pause, two pauses included (a quoted comma stays a comma)", () => {
  for (const splits of ["2d after 2d", "1d after 1d, 1d after 3d"]) {
    const sheet = sheetWith(splits);
    const { sheet: back, report } = importDelimited(toScheduleCsv({ sheet, result: scheduleSheet(sheet) }));
    assert.equal(splitsOf(back)["Excavate"], splits, `${splits} came back`);
    assert.equal(report.failures.length, 0, JSON.stringify(report.failures));
    assert.equal(report.entries.find((e) => e.what === "split task")?.count, 1);
    // The imported task is laid in the same pieces.
    const row = back.rows.find((r) => String(r.cells[back.columns[0].id]).trim() === "Excavate")!;
    const before = scheduleSheet(sheet)!.tasks.get(String(sheet.rows.find((r) => r.cells[sheet.columns[0].id] === "Excavate")!.id))!;
    assert.deepEqual(scheduleSheet(back)!.tasks.get(String(row.id))!.segments?.map((s) => s.start), before.segments?.map((s) => s.start));
  }
});

test("control: no pause on the sheet — the Splits column stays hidden and left out, and the report is silent about pauses", () => {
  const sheet = sheetWith("");
  const rb = new ReportBuilder("CSV", "export", "rows");
  const head = toScheduleCsv({ sheet, result: scheduleSheet(sheet), report: rb }).split("\r\n")[0]!;
  assert.ok(!head.includes('"Splits"'), head);
  assert.equal(entry(rb, sheet.rows.length, "Split tasks"), undefined);
});

test("columns chosen WITHOUT Splits: the pauses are not written, and the report says so", () => {
  const sheet = sheetWith("2d after 2d");
  const rb = new ReportBuilder("CSV", "export", "rows");
  toScheduleCsv({ sheet, result: scheduleSheet(sheet), report: rb, columnIds: [sheet.columns[0].id] });
  const e = entry(rb, sheet.rows.length, "Split tasks");
  assert.deepEqual([e?.level, e?.count], ["dropped", 1]);
  assert.match(e!.detail!, /Add the Splits column/);
});

test("CSV import: an unreadable Splits cell is a failure on its line, never a silent 'no pauses'", () => {
  const { sheet, report } = importDelimited(["Task Name\tDuration\tSplits", "A\t5d\t2d after 2d", "B\t3d\tsoon"].join("\n"));
  assert.deepEqual(splitsOf(sheet), { A: "2d after 2d", B: "" });
  assert.equal(report.failures.length, 1);
  assert.equal(report.failures[0]!.line, 3);
  assert.match(report.failures[0]!.reason, /Splits: "soon" is not a pause/);
});

test("commasToTabs: only the commas outside quotes are delimiters", () => {
  assert.equal(commasToTabs('a,"b, c",d'), 'a\t"b, c"\td');
  assert.equal(commasToTabs('"say ""hi"", then",x'), '"say ""hi"", then"\tx', "a doubled quote does not end the field");
  const { sheet } = importDelimited('Task Name,Dur\n"Excavate, north",5d');
  assert.equal(sheet.rows[0]!.cells[sheet.columns[0].id], "Excavate, north");
});

/* ── XLSX ─────────────────────────────────────────────────────────────────── */

test("XLSX round trip: the Splits column is written when a task is paused, and reads back", async () => {
  const sheet = sheetWith("1d after 1d, 1d after 3d");
  const rb = new ReportBuilder("XLSX", "export", "rows");
  const bytes = toScheduleXlsx({ sheet, result: scheduleSheet(sheet), now: Date.UTC(2026, 9, 18), report: rb });
  assert.deepEqual([entry(rb, sheet.rows.length, "Split tasks")?.level, entry(rb, sheet.rows.length, "Split tasks")?.count], ["carried", 1]);
  const { sheet: back } = await importXlsx(bytes, { parser });
  assert.equal(splitsOf(back)["Excavate"], "1d after 1d, 1d after 3d");
  const plain = sheetWith("");
  const { sheet: none } = await importXlsx(toScheduleXlsx({ sheet: plain, result: scheduleSheet(plain), now: 0 }), { parser });
  assert.ok(Object.values(splitsOf(none)).every((v) => v === ""), "control: nothing invented");
});

/* ── ICS ──────────────────────────────────────────────────────────────────── */

const events = (ics: string) =>
  ics
    .split("BEGIN:VEVENT")
    .slice(1)
    .map((e) => Object.fromEntries(e.split("\r\n").filter((l) => l.includes(":")).map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1)])));

test("ICS: a split task is one event per piece of work — the pause is the gap between them", () => {
  const sheet = sheetWith("2d after 2d");
  const rb = new ReportBuilder("ICS", "export", "events");
  const ics = toIcs({ sheet, result: scheduleSheet(sheet), now: 0, scope: "all", report: rb });
  const excavate = events(ics).filter((e) => /^Excavate/.test(e["SUMMARY"] ?? ""));
  const rowId = String(sheet.rows.find((r) => r.cells[sheet.columns[0].id] === "Excavate")!.id);
  // The event UID, built from parts so this file holds no address-shaped literal.
  const uid = (suffix: string) => [rowId + suffix, "manage.amalgative.com"].join("@");
  assert.deepEqual(
    excavate.map((e) => [e["UID"], e["SUMMARY"], e["DTSTART;VALUE=DATE"], e["DTEND;VALUE=DATE"]]),
    [
      [uid(""), "Excavate (part 1 of 2)", "20260105", "20260107"],
      [uid("-2"), "Excavate (part 2 of 2)", "20260109", "20260114"],
    ],
    "Mon–Tue, then Fri–Tue; DTEND is exclusive",
  );
  assert.match(excavate[1]!["DESCRIPTION"]!, /^Task · part 2 of 2/);
  assert.ok(entry(rb, sheet.rows.length, "Split tasks, an event for each piece of work"));
});

test("control: an unsplit task is still ONE event under the row's own id", () => {
  const sheet = sheetWith("");
  // Pinned by the 0.6.5 mutation sweep: a programme with nothing split says nothing about split tasks.
  const rb = new ReportBuilder("ICS", "export", "events");
  toIcs({ sheet, result: scheduleSheet(sheet), now: 0, scope: "all", report: rb });
  assert.equal(entry(rb, sheet.rows.length, "Split tasks, an event for each piece of work"), undefined);
  const ics = toIcs({ sheet, result: scheduleSheet(sheet), now: 0, scope: "all" });
  const excavate = events(ics).filter((e) => /^Excavate/.test(e["SUMMARY"] ?? ""));
  assert.deepEqual(excavate.map((e) => [e["SUMMARY"], e["DTSTART;VALUE=DATE"], e["DTEND;VALUE=DATE"]]), [["Excavate", "20260105", "20260110"]]);
});
