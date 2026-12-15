/**
 * §4.2's split task in the schedule EXPORTS (§17.3). Schedule XML writes the pause the way the
 * format writes one — a stretch of no work in the task's timephased work — and its importer reads it
 * back, so a round trip keeps the pause. XER has no field for a pause in work not yet started, so its
 * export must not lie: the duration is the WORK, the start and finish are the scheduled dates (which
 * include the pause), and the fidelity report says the pause did not travel.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "@xmldom/xmldom";
import { demoSheet } from "../../model/factory";
import { findSystemColumn, type Sheet } from "../../model";
import { scheduleSheet } from "../../engine/bridge";
import { ReportBuilder } from "../fidelity";
import { toScheduleXml } from "./scheduleXml";
import { toScheduleXer } from "./xer";
import { daysWorked, importScheduleXml, pausesIn } from "../import/scheduleXml";
import { toDayIndex } from "../../model/dates";

const parser = (s: string) => new DOMParser().parseFromString(s, "text/xml") as unknown as Document;

function sheetWith(splits: string): Sheet {
  const s = demoSheet() as Sheet;
  const name = s.columns[0].id;
  const col = findSystemColumn(s.columns, "splits")!.id;
  return { ...s, rows: s.rows.map((r) => (r.cells[name] === "Excavate" ? { ...r, cells: { ...r.cells, [col]: splits } } : r)) as Sheet["rows"] };
}
const exportBoth = (sheet: Sheet) => {
  const result = scheduleSheet(sheet)!;
  const sx = new ReportBuilder("Schedule XML", "export", "tasks");
  const xer = new ReportBuilder("XER", "export", "activities");
  const xml = toScheduleXml({ sheet, result, now: 0, report: sx });
  toScheduleXer({ sheet, result, now: 0, report: xer });
  const entry = (r: ReportBuilder) => r.build(sheet.rows.length).entries.find((e) => e.what === "split task");
  return { xml, sx: entry(sx), xer: entry(xer) };
};
/** Every row's name → its Splits cell, on a sheet imported from `xml`. */
const splitsAfterImport = (xml: string) => {
  const { sheet, report } = importScheduleXml(xml, { parser });
  const col = findSystemColumn(sheet.columns, "splits")!.id;
  const cells = Object.fromEntries(sheet.rows.map((r) => [String(r.cells[sheet.columns[0].id]), String(r.cells[col] ?? "")]));
  return { sheet, report, cells };
};
const excavateTask = (sheet: Sheet) => {
  const result = scheduleSheet(sheet)!;
  const row = sheet.rows.find((r) => r.cells[sheet.columns[0].id] === "Excavate")!;
  return result.tasks.get(String(row.id))!;
};

test("a split task: Schedule XML writes the WORK as the duration, the scheduled dates, and the pause as a stretch of no work", () => {
  const { xml, sx } = exportBoth(sheetWith("2d after 2d"));
  const excavate = xml.slice(xml.indexOf("<Name>Excavate</Name>"), xml.indexOf("</Task>", xml.indexOf("<Name>Excavate</Name>")));
  assert.match(excavate, /<Duration>PT40H0M0S<\/Duration>/, "five days of work, not seven of span");
  assert.match(excavate, /<Start>2026-01-05T08:00:00<\/Start>/);
  assert.match(excavate, /<Finish>2026-01-13T17:00:00<\/Finish>/, "the finish as scheduled, pause included");
  const uid = /<UID>(\d+)<\/UID>/.exec(xml.slice(xml.lastIndexOf("<Task>", xml.indexOf("<Name>Excavate</Name>"))))![1];
  const block = xml.slice(xml.indexOf("  <Assignments>"), xml.indexOf("  </Assignments>") + "  </Assignments>".length);
  const stretch = (start: string, finish: string, value: string) =>
    [
      `      <TimephasedData>`,
      `        <Type>1</Type>`,
      `        <UID>1</UID>`,
      `        <Start>${start}</Start>`,
      `        <Finish>${finish}</Finish>`,
      `        <Unit>2</Unit>`,
      `        <Value>${value}</Value>`,
      `      </TimephasedData>`,
    ].join("\n");
  assert.equal(
    block,
    [
      `  <Assignments>`,
      `    <Assignment>`,
      `      <UID>1</UID>`,
      `      <TaskUID>${uid}</TaskUID>`,
      `      <ResourceUID>-65535</ResourceUID>`,
      `      <Finish>2026-01-13T17:00:00</Finish>`,
      `      <Start>2026-01-05T08:00:00</Start>`,
      `      <Units>1</Units>`,
      `      <Work>PT40H0M0S</Work>`,
      // Mon–Tue worked (two days), Wed–Thu paused, Fri–Tue worked (three days).
      stretch("2026-01-05T08:00:00", "2026-01-06T17:00:00", "PT16H0M0S"),
      stretch("2026-01-07T08:00:00", "2026-01-08T17:00:00", "PT0H0M0S"),
      stretch("2026-01-09T08:00:00", "2026-01-13T17:00:00", "PT24H0M0S"),
      `    </Assignment>`,
      `  </Assignments>`,
    ].join("\n"),
  );
  assert.ok(xml.indexOf("  </Tasks>") < xml.indexOf("  <Assignments>"), "assignments follow the tasks, as the format orders them");
  assert.ok(sx, "the report names the split task");
  assert.equal(sx!.level, "carried");
  assert.equal(sx!.count, 1);
});

test("the round trip: Schedule XML export → import keeps every pause, and the task lands on the same dates", () => {
  for (const splits of ["2d after 2d", "3d after 4d", "1d after 1d, 1d after 3d"]) {
    const sheet = sheetWith(splits);
    const before = excavateTask(sheet);
    const { cells, sheet: back } = splitsAfterImport(exportBoth(sheet).xml);
    assert.equal(cells["Excavate"], splits, `${splits}: the Splits cell came back`);
    const after = excavateTask(back);
    assert.deepEqual(
      [after.start, after.finish, after.segments?.map((s) => `${s.start}..${s.finish}`)],
      [before.start, before.finish, before.segments?.map((s) => `${s.start}..${s.finish}`)],
      `${splits}: the same pieces on the same dates`,
    );
    for (const [name, v] of Object.entries(cells)) if (name !== "Excavate") assert.equal(v, "", `${name} gained no pause`);
  }
});

test("XER still cannot carry the pause, and its report says so in plain words", () => {
  const { xer } = exportBoth(sheetWith("2d after 2d"));
  assert.ok(xer, "the report names the split task");
  assert.equal(xer!.level, "approximated");
  assert.equal(xer!.count, 1);
  assert.match(xer!.detail!, /The pause itself is not written/);
  assert.ok(!/§|spec\.md|ROADMAP/.test(xer!.detail!), "plain words, no internal reference");
});

test("control: with no pause — or a pause that does nothing — neither report mentions a split and no assignment is written", () => {
  const none = exportBoth(sheetWith(""));
  assert.deepEqual([none.sx, none.xer], [undefined, undefined]);
  assert.ok(!none.xml.includes("<Assignments>"), "no assignment block on a sheet with no split");
  // A pause after the last day of work moves no date, so there is nothing for the export to lose.
  const idle = exportBoth(sheetWith("2d after 5d"));
  assert.deepEqual([idle.sx, idle.xer], [undefined, undefined]);
  assert.ok(!idle.xml.includes("<Assignments>"));
});

/**
 * A file as the writing scheduler lays it out: an unresourced task's work under an assignment to
 * the "no resource" placeholder, a stretch ending at the START of the next working day, and the
 * pause as a zero stretch. Hand-written to that shape — no third-party file is in the repository.
 */
const FOREIGN = (assignments: string) => `<?xml version="1.0" encoding="UTF-8"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Foreign</Name>
  <StartDate>2026-01-05T08:00:00</StartDate>
  <HoursPerDay>8</HoursPerDay>
  <DefaultStartTime>08:00:00</DefaultStartTime>
  <DefaultFinishTime>17:00:00</DefaultFinishTime>
  <Tasks>
    <Task><UID>1</UID><Name>Pour</Name><OutlineLevel>1</OutlineLevel><Duration>PT40H0M0S</Duration></Task>
    <Task><UID>2</UID><Name>Cure</Name><OutlineLevel>1</OutlineLevel><Duration>PT24H0M0S</Duration></Task>
  </Tasks>
  <Assignments>${assignments}</Assignments>
</Project>`;
const td = (type: number, start: string, finish: string, value: string) =>
  `<TimephasedData><Type>${type}</Type><UID>1</UID><Start>${start}</Start><Finish>${finish}</Finish><Unit>2</Unit><Value>${value}</Value></TimephasedData>`;
const assignment = (task: number, resource: number, data: string) =>
  `<Assignment><UID>${task}</UID><TaskUID>${task}</TaskUID><ResourceUID>${resource}</ResourceUID>${data}</Assignment>`;

test("import: a pause the writing scheduler wrote — stretches ending at the next day's start, a zero stretch between", () => {
  const xml = FOREIGN(
    assignment(
      1,
      -65535,
      td(1, "2026-01-05T08:00:00", "2026-01-07T08:00:00", "PT16H0M0S") +
        td(1, "2026-01-07T08:00:00", "2026-01-09T08:00:00", "PT0H0M0S") +
        td(1, "2026-01-09T08:00:00", "2026-01-13T17:00:00", "PT24H0M0S"),
    ) + assignment(2, -65535, td(1, "2026-01-05T08:00:00", "2026-01-07T17:00:00", "PT24H0M0S")),
  );
  const { cells, report } = splitsAfterImport(xml);
  assert.deepEqual(cells, { Pour: "2d after 2d", Cure: "" }, "Pour paused two days after two; Cure worked straight through");
  assert.equal(report.entries.find((e) => e.what === "split task")?.count, 1);
  assert.equal(report.entries.find((e) => e.what === "split task")?.level, "carried");
  // The placeholder assigns nobody, so no assignment was lost.
  assert.equal(report.entries.find((e) => e.what === "assignment"), undefined, "no assignment reported dropped");
});

test("import: a pause the file leaves OUT (no zero stretch) is the same pause; a pause across a weekend counts working days", () => {
  const xml = FOREIGN(
    // Mon–Thu worked, Fri + Mon + Tue not, Wed 14th worked: three working days of pause over a weekend.
    assignment(1, -65535, td(1, "2026-01-05T08:00:00", "2026-01-08T17:00:00", "PT32H0M0S") + td(1, "2026-01-14T08:00:00", "2026-01-14T17:00:00", "PT8H0M0S")),
  );
  assert.equal(splitsAfterImport(xml).cells["Pour"], "3d after 4d");
});

test("import: a gap in a BASELINE's timephased work is not a pause; a real resource assignment is still reported dropped", () => {
  const xml = FOREIGN(
    // Type 4 is baseline work — an older plan. Pour: the plan ran straight through, the work as
    // scheduled pauses. Cure: ONLY the plan has a gap, and there is no work as scheduled to read.
    assignment(
      1,
      7,
      td(4, "2026-01-05T08:00:00", "2026-01-09T17:00:00", "PT40H0M0S") +
        td(1, "2026-01-05T08:00:00", "2026-01-06T17:00:00", "PT16H0M0S") +
        td(1, "2026-01-09T08:00:00", "2026-01-13T17:00:00", "PT24H0M0S"),
    ) + assignment(2, -65535, td(4, "2026-01-05T08:00:00", "2026-01-05T17:00:00", "PT8H0M0S") + td(4, "2026-01-07T08:00:00", "2026-01-08T17:00:00", "PT16H0M0S")),
  );
  const { cells, report } = splitsAfterImport(xml);
  assert.deepEqual(cells, { Pour: "2d after 2d", Cure: "" }, "the baseline neither fills a pause nor makes one");
  assert.equal(report.entries.find((e) => e.what === "split task")?.count, 1);
  assert.equal(report.entries.find((e) => e.what === "assignment")?.count, 1, "the resourced assignment is still reported");
});

test("import: the file's own working day decides which day a stretch ends on", () => {
  // A 09:00 day: a stretch ending at 09:00 on the 7th ended at the START of the 7th, so the 7th is
  // not worked. Read against a default 08:00 day, that hour would count as work on the 7th.
  const xml = FOREIGN(
    assignment(1, -65535, td(1, "2026-01-05T09:00:00", "2026-01-07T09:00:00", "PT16H0M0S") + td(1, "2026-01-08T09:00:00", "2026-01-13T18:00:00", "PT32H0M0S")),
  )
    .replace("<DefaultStartTime>08:00:00</DefaultStartTime>", "<DefaultStartTime>09:00:00</DefaultStartTime>")
    .replace("<DefaultFinishTime>17:00:00</DefaultFinishTime>", "<DefaultFinishTime>18:00:00</DefaultFinishTime>");
  assert.equal(splitsAfterImport(xml).cells["Pour"], "1d after 2d");
});

/* ── pinned by the 0.6.5 mutation sweep ─────────────────────────────────────────────────────── */

test("import: a working day ending at '24:00' is not a time of day — the default 17:00 stands, so an evening stretch does not work its day", () => {
  // Mon–Tue worked; then a stretch from Wed 18:00 to Fri 17:00. Read against 17:00, Wednesday is not
  // worked (the stretch starts after it), so Pour pauses one day after two.
  const xml = FOREIGN(assignment(1, -65535, td(1, "2026-01-05T08:00:00", "2026-01-06T17:00:00", "PT16H0M0S") + td(1, "2026-01-07T18:00:00", "2026-01-09T17:00:00", "PT16H0M0S"))).replace(
    "<DefaultFinishTime>17:00:00</DefaultFinishTime>",
    "<DefaultFinishTime>24:00:00</DefaultFinishTime>",
  );
  assert.equal(splitsAfterImport(xml).cells["Pour"], "1d after 2d");
});

test("daysWorked: a stretch of no length works no day; one starting at the day's END works the next day only", () => {
  assert.deepEqual(daysWorked("2026-01-05T10:00:00", "2026-01-05T10:00:00"), []);
  assert.deepEqual(daysWorked("2026-01-05T17:00:00", "2026-01-06T12:00:00"), [toDayIndex("2026-01-06")]);
  assert.deepEqual(daysWorked("2026-01-05T16:00:00", "2026-01-06T12:00:00"), [toDayIndex("2026-01-05"), toDayIndex("2026-01-06")], "control: an hour before the end is the 5th's work");
});

test("pausesIn: TWO worked days with working days between them are a pause; one day is none", () => {
  assert.deepEqual(pausesIn(new Set([toDayIndex("2026-01-05"), toDayIndex("2026-01-08")])), [{ after: 1, days: 2 }], "Mon worked, Tue–Wed not, Thu worked");
  assert.deepEqual(pausesIn(new Set([toDayIndex("2026-01-05")])), []);
});

test("import: a SUMMARY's timephased gap is not a pause — its dates are its tasks'", () => {
  const xml = FOREIGN(
    assignment(1, -65535, td(1, "2026-01-05T08:00:00", "2026-01-06T17:00:00", "PT16H0M0S") + td(1, "2026-01-09T08:00:00", "2026-01-13T17:00:00", "PT24H0M0S")),
  ).replace("<OutlineLevel>1</OutlineLevel><Duration>PT24H0M0S</Duration>", "<OutlineLevel>2</OutlineLevel><Duration>PT24H0M0S</Duration>");
  const { cells, report } = splitsAfterImport(xml);
  assert.equal(cells["Pour"], "", "Pour is Cure's summary now");
  assert.equal(report.entries.find((e) => e.what === "split task"), undefined);
});

test("import: ACTUAL work (type 2) and remaining work (type 1) are one task's work — the pause is the gap between them", () => {
  const xml = FOREIGN(
    assignment(1, -65535, td(2, "2026-01-05T08:00:00", "2026-01-05T17:00:00", "PT8H0M0S") + td(1, "2026-01-07T08:00:00", "2026-01-12T17:00:00", "PT32H0M0S")),
  );
  assert.equal(splitsAfterImport(xml).cells["Pour"], "1d after 1d");
});
