/**
 * Resource calendars through BOTH interchange formats and back — Schedule XML and XER (0.6.5).
 *
 * The claim: a programme whose people have their own week, hours and leave leaves the product and
 * comes back with the same people, the same assignments, the same calendars and therefore the same
 * dates. Each format is also checked to WRITE the thing in its own vocabulary (a reader that is not
 * this product has to be able to find it), and a programme with nobody assigned to be untouched.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "@xmldom/xmldom";
import { toScheduleXml } from "./export/scheduleXml";
import { toScheduleXer } from "./export/xer";
import { clndrData, XER_DATE_EPOCH, xerSerial } from "./export/xerResources";
import { workingTimes } from "./export/scheduleXmlResources";
import { importScheduleXml } from "./import/scheduleXml";
import { importXer } from "./import/xer";
import { adoptImportedPeople } from "./import/importedPeople";
import { clndrExceptions } from "./import/xerResources";
import { ReportBuilder } from "./fidelity";
import { createRow, createScheduleSheet } from "../model/factory";
import { orderBetween } from "../model/order";
import { encodeLink } from "../model/predecessorCell";
import { AssignmentSchema } from "../model/assignment";
import { ResourceSchema, type Resource } from "../model/resource";
import { ResourceCalendarSchema, type ResourceCalendar } from "../model/resourceCalendar";
import { newId } from "../model/ids";
import { scheduleSheet } from "../engine/bridge";
import type { Sheet } from "../model";

const parser = (s: string) => new DOMParser().parseFromString(s, "text/xml") as unknown as Document;
const NOW = Date.parse("2026-10-18T12:00:00Z");

const alice = ResourceSchema.parse({ id: "res_alice", kind: "person", name: "Alice Mason" });
const bob = ResourceSchema.parse({ id: "res_bob", kind: "person", name: "Bob Fixer" });
const POOL: Resource[] = [alice, bob];

const ALICE_CAL: ResourceCalendar = ResourceCalendarSchema.parse({
  workdays: ["monday", "tuesday", "wednesday", "thursday"],
  hoursPerDay: 6,
  exceptions: [
    { date: "2026-03-04", working: false, note: "Annual leave" },
    { date: "2026-03-05", working: false, note: "Annual leave" },
    { date: "2026-03-07", working: true },
  ],
});
const BOB_CAL: ResourceCalendar = ResourceCalendarSchema.parse({ exceptions: [{ date: "2026-03-10", working: false }] });

/** Two linked tasks: Wall (Alice), then Roof (Alice at half and Bob). */
function programme(): Sheet {
  const base = createScheduleSheet("People");
  const col = (s: string) => base.columns.find((c) => c.system === s)!.id;
  const wall = createRow({ [base.columns[0].id]: "Wall", [col("duration")]: "5d" }, null, orderBetween(null, null));
  const roof = createRow(
    { [base.columns[0].id]: "Roof", [col("duration")]: "3d", [col("predecessors")]: [encodeLink({ from: String(wall.id), type: "FS", lagDays: 0 })] },
    null,
    orderBetween(wall.order, null),
  );
  return {
    ...base,
    schedule: { ...base.schedule, projectStart: "2026-03-02" },
    rows: [wall, roof],
    resourcingEnabled: true,
    assignments: {
      [String(wall.id)]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: alice.id })],
      [String(roof.id)]: [
        AssignmentSchema.parse({ id: newId("assignment"), resourceId: alice.id, units: 50 }),
        AssignmentSchema.parse({ id: newId("assignment"), resourceId: bob.id }),
      ],
    },
    resourceCalendars: { [alice.id]: ALICE_CAL, [bob.id]: BOB_CAL },
  };
}

/** Dates by task NAME — row ids do not survive an interchange format. */
function datesByName(sheet: Sheet): Record<string, [string, string]> {
  const r = scheduleSheet(sheet)!;
  return Object.fromEntries(
    sheet.rows.map((row) => [String(row.cells[sheet.columns[0].id]), [r.tasks.get(String(row.id))!.start, r.tasks.get(String(row.id))!.finish]]),
  );
}

/** Assignments by task name, as `resourceId@units`, sorted. */
function assignmentsByName(sheet: Sheet): Record<string, string[]> {
  return Object.fromEntries(
    sheet.rows.map((row) => [
      String(row.cells[sheet.columns[0].id]),
      (sheet.assignments[String(row.id)] ?? []).map((a) => `${a.resourceId}@${a.units}`).sort(),
    ]),
  );
}

/** Adopt an import's people into a pool that already holds Alice and Bob — so the ids map home. */
const adopt = (sheet: Sheet, resources: Resource[]) =>
  adoptImportedPeople(sheet, resources, POOL, () => {
    throw new Error("everyone in this file is already in the pool");
  }).sheet;

test("the fixture: the people's calendars are what set the dates", () => {
  const sheet = programme();
  // Wall: Mon 2, Tue 3, (Wed–Thu leave, Fri not her day) Sat 7 extra, Mon 9, Tue 10.
  assert.deepEqual(datesByName(sheet), { Wall: ["2026-03-02", "2026-03-10"], Roof: ["2026-03-11", "2026-03-16"] });
  assert.notDeepEqual(datesByName({ ...sheet, resourceCalendars: {} }), datesByName(sheet), "control");
});

/* ── Schedule XML ─────────────────────────────────────────────────────────── */

test("⛔ Schedule XML: people, assignments and calendars go out and come back — same dates", () => {
  const sheet = programme();
  const xml = toScheduleXml({ sheet, result: scheduleSheet(sheet), now: NOW, pool: POOL });
  const imported = importScheduleXml(xml, { parser });
  assert.deepEqual(imported.resources.map((r) => [r.name, r.kind]), [["Alice Mason", "person"], ["Bob Fixer", "person"]]);
  const back = adopt(imported.sheet, imported.resources);
  assert.equal(back.resourcingEnabled, true);
  assert.deepEqual(back.resourceCalendars, { [alice.id]: ALICE_CAL, [bob.id]: BOB_CAL });
  assert.deepEqual(assignmentsByName(back), assignmentsByName(sheet));
  // ⚠ This export writes no project start of its own (the importer then reports its default), so
  // the start is put back before the dates are compared — it is the calendars being checked here.
  assert.deepEqual(datesByName({ ...back, schedule: { ...back.schedule, projectStart: "2026-03-02" } }), datesByName(sheet));
});

/** ⚠ Pinned by the 0.6.5 mutation sweep: a working day as the format's WorkingTimes, on its boundaries. */
test("Schedule XML working times: shifts as written (seconds added once), and a day of hours laid from 08:00 — at exactly 4 and exactly 15 hours", () => {
  assert.deepEqual(workingTimes({ shifts: [{ start: "07:30", end: "15:30" }] }), [{ from: "07:30:00", to: "15:30:00" }]);
  assert.deepEqual(workingTimes({ shifts: [], hoursPerDay: 8 }), [
    { from: "08:00:00", to: "12:00:00" },
    { from: "13:00:00", to: "17:00:00" },
  ], "no shifts is a day of hours, not a day of nothing");
  assert.deepEqual(workingTimes({ hoursPerDay: 4 }), [{ from: "08:00:00", to: "12:00:00" }], "four hours: one morning, no lunch");
  assert.deepEqual(workingTimes({ hoursPerDay: 15 }), [
    { from: "08:00:00", to: "12:00:00" },
    { from: "13:00:00", to: "00:00:00" },
  ], "fifteen hours: still from 08:00 with the hour at noon");
  assert.deepEqual(workingTimes({ hoursPerDay: 16 }), [{ from: "00:00:00", to: "16:00:00" }], "control: past fifteen, from midnight");
});

/** ⚠ Pinned by the 0.6.5 mutation sweep: people BASED ON a named calendar. */
test("⛔ Schedule XML: two people based on the same named calendar — written once, both derived from it, same dates back", () => {
  const six = { id: "cal_six", name: "Six-day", workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const };
  const base = programme();
  const durCol = base.columns.find((c) => c.system === "duration")!.id;
  // Roof five days, so it runs over a Saturday the six-day week works.
  const roof = { ...base.rows[1]!, cells: { ...base.rows[1]!.cells, [durCol]: "5d" } };
  const sheet: Sheet = {
    ...base,
    rows: [base.rows[0]!, roof],
    schedule: { ...base.schedule, calendars: [{ ...six, workdays: [...six.workdays] }] },
    resourceCalendars: { [alice.id]: { ...ALICE_CAL, baseCalendarId: "cal_six", workdays: undefined }, [bob.id]: { ...BOB_CAL, baseCalendarId: "cal_six" } } as Sheet["resourceCalendars"],
  };
  const xml = toScheduleXml({ sheet, result: scheduleSheet(sheet), now: NOW, pool: POOL });
  const doc = parser(xml);
  const calendars = [...doc.getElementsByTagName("Calendar")];
  const text = (el: Element, tag: string) => el.getElementsByTagName(tag)[0]?.textContent ?? "";
  const baseCals = calendars.filter((c) => text(c, "IsBaseCalendar") === "1");
  assert.deepEqual(baseCals.map((c) => text(c, "Name")), [sheet.schedule.projectCalendar?.name ?? "Standard 5-day", "Six-day"], "the shared base, written once");
  const sixUid = text(baseCals[1]!, "UID");
  const people = calendars.filter((c) => text(c, "IsBaseCalendar") === "0");
  assert.deepEqual(people.map((c) => text(c, "BaseCalendarUID")), [sixUid, sixUid], "both derived from the six-day calendar");
  const back = adopt(importScheduleXml(xml, { parser }).sheet, importScheduleXml(xml, { parser }).resources);
  assert.notDeepEqual(datesByName({ ...sheet, schedule: { ...sheet.schedule, calendars: [] } }), datesByName(sheet), "control: the six-day base moves the dates");
  assert.deepEqual(datesByName({ ...back, schedule: { ...back.schedule, projectStart: "2026-03-02" } }), datesByName(sheet));
});

test("Schedule XML: each resource is written with ITS OWN type — a material beside two people comes back a material (0.6.5 mutation sweep)", () => {
  const pump = ResourceSchema.parse({ id: "res_pump", kind: "material", name: "Pump" });
  const base = programme();
  const roof = base.rows[1]!;
  const sheet: Sheet = {
    ...base,
    assignments: { ...base.assignments, [String(roof.id)]: [...base.assignments[String(roof.id)]!, AssignmentSchema.parse({ id: newId("assignment"), resourceId: pump.id, driving: false })] },
  };
  const imported = importScheduleXml(toScheduleXml({ sheet, result: scheduleSheet(sheet), now: NOW, pool: [...POOL, pump] }), { parser });
  assert.deepEqual(imported.resources.map((r) => [r.name, r.kind]), [["Alice Mason", "person"], ["Bob Fixer", "person"], ["Pump", "material"]]);
});

test("⛔ Schedule XML writes a person's calendar the way the format does: derived from the project's", () => {
  const sheet = programme();
  const xml = toScheduleXml({ sheet, result: scheduleSheet(sheet), now: NOW, pool: POOL });
  const doc = parser(xml);
  const calendars = [...(doc.getElementsByTagName("Calendar") as unknown as Element[])];
  const named = (n: string) => calendars.find((c) => c.getElementsByTagName("Name")[0]?.textContent === n)!;
  assert.equal(named("Alice Mason").getElementsByTagName("IsBaseCalendar")[0]!.textContent, "0");
  assert.equal(named("Alice Mason").getElementsByTagName("BaseCalendarUID")[0]!.textContent, "1");
  const resources = [...(doc.getElementsByTagName("Resource") as unknown as Element[])];
  const aliceUid = named("Alice Mason").getElementsByTagName("UID")[0]!.textContent;
  assert.equal(resources[0]!.getElementsByTagName("CalendarUID")[0]!.textContent, aliceUid, "Alice's resource names her calendar");
  // Bob states no week of his own, so his calendar inherits every weekday.
  assert.equal(named("Bob Fixer").getElementsByTagName("WeekDays").length, 0);
  assert.equal(doc.getElementsByTagName("Assignment").length, 3);
});

test("⛔ Schedule XML: a programme with nobody assigned exports with no people block at all", () => {
  const sheet = { ...programme(), assignments: {} };
  const xml = toScheduleXml({ sheet, result: scheduleSheet(sheet), now: NOW, pool: POOL });
  for (const tag of ["<Calendars>", "<Resources>", "<Assignments>", "<CalendarUID>"]) assert.ok(!xml.includes(tag), tag);
});

test("⚠ Schedule XML's report: people carried, by count", () => {
  const sheet = programme();
  const report = new ReportBuilder("Schedule XML", "export");
  toScheduleXml({ sheet, result: scheduleSheet(sheet), now: NOW, pool: POOL, report });
  const entries = Object.fromEntries(report.build(2).entries.map((e) => [e.what, [e.level, e.count]]));
  assert.deepEqual(entries["resource"], ["carried", 2]);
  assert.deepEqual(entries["resource assignment"], ["carried", 3]);
  assert.deepEqual(entries["resource calendar"], ["carried", 2]);
  assert.equal(entries["assignment in hours"], undefined, "no assignment is in hours, so nothing is approximated");
  // Pinned by the 0.6.5 mutation sweep: ONE assignment in hours among three is counted as one.
  const roofId = String(sheet.rows[1]!.id);
  const [a0, ...rest] = sheet.assignments[roofId]!;
  const withHours: Sheet = { ...sheet, assignments: { ...sheet.assignments, [roofId]: [{ ...a0!, unitKind: "hours", units: 12 }, ...rest] } };
  const hoursReport = new ReportBuilder("Schedule XML", "export");
  toScheduleXml({ sheet: withHours, result: scheduleSheet(withHours), now: NOW, pool: POOL, report: hoursReport });
  const hours = hoursReport.build(2).entries.find((e) => e.what === "assignment in hours");
  assert.deepEqual([hours?.level, hours?.count], ["approximated", 1]);
  // And the Units each kind is written as: a percent as a fraction, a headcount as itself, hours as one unit.
  const [, b0] = sheet.assignments[roofId]!;
  const mixed: Sheet = {
    ...sheet,
    assignments: { ...sheet.assignments, [roofId]: [{ ...a0!, unitKind: "headcount", units: 4 }, { ...b0!, unitKind: "hours", units: 12 }] },
  };
  const units = [...parser(toScheduleXml({ sheet: mixed, result: scheduleSheet(mixed), now: NOW, pool: POOL })).getElementsByTagName("Units")].map((u) => u.textContent);
  assert.deepEqual(units, ["1", "4", "1"], "Wall at 100%, then Roof: a headcount of 4, and twelve hours as one unit");
});

test("⚠ Schedule XML import: a person on a calendar BASED on another reads that calendar's week in", () => {
  const xml = `<?xml version="1.0"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Shifts</Name><StartDate>2026-03-02T08:00:00</StartDate><CalendarUID>1</CalendarUID>
  <Calendars>
    <Calendar><UID>1</UID><Name>Standard</Name><IsBaseCalendar>1</IsBaseCalendar></Calendar>
    <Calendar><UID>2</UID><Name>Six day</Name><IsBaseCalendar>1</IsBaseCalendar>
      <WeekDays><WeekDay><DayType>7</DayType><DayWorking>1</DayWorking>
        <WorkingTimes><WorkingTime><FromTime>08:00:00</FromTime><ToTime>12:00:00</ToTime></WorkingTime><WorkingTime><FromTime>13:00:00</FromTime><ToTime>17:00:00</ToTime></WorkingTime></WorkingTimes>
      </WeekDay></WeekDays>
      <Exceptions><Exception><TimePeriod><FromDate>2026-03-09T00:00:00</FromDate><ToDate>2026-03-10T23:59:00</ToDate></TimePeriod><Name>Shutdown</Name><DayWorking>0</DayWorking></Exception></Exceptions>
    </Calendar>
    <Calendar><UID>3</UID><Name>Cara</Name><IsBaseCalendar>0</IsBaseCalendar><BaseCalendarUID>2</BaseCalendarUID></Calendar>
  </Calendars>
  <Tasks><Task><UID>1</UID><Name>Dig</Name><OutlineLevel>1</OutlineLevel><Duration>PT48H0M0S</Duration></Task></Tasks>
  <Resources><Resource><UID>1</UID><Name>Cara</Name><Type>1</Type><CalendarUID>3</CalendarUID></Resource></Resources>
  <Assignments><Assignment><UID>1</UID><TaskUID>1</TaskUID><ResourceUID>1</ResourceUID><Units>1</Units></Assignment></Assignments>
</Project>`;
  const { sheet, resources } = importScheduleXml(xml, { parser });
  const cal = sheet.resourceCalendars[resources[0]!.id]!;
  assert.deepEqual(cal.workdays, ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]);
  assert.deepEqual(cal.exceptions.map((e) => [e.date, e.working, e.note]), [["2026-03-09", false, "Shutdown"], ["2026-03-10", false, "Shutdown"]]);
  // Six days Mon 2 – Sat 7: the shutdown is after it; the Saturday counts.
  const r = scheduleSheet(sheet)!;
  assert.equal(r.tasks.get(String(sheet.rows[0]!.id))!.finish, "2026-03-07");
});

const weekDay = (type: number, from?: string, to?: string) =>
  from
    ? `<WeekDay><DayType>${type}</DayType><DayWorking>1</DayWorking><WorkingTimes><WorkingTime><FromTime>${from}:00</FromTime><ToTime>${to}:00</ToTime></WorkingTime></WorkingTimes></WeekDay>`
    : `<WeekDay><DayType>${type}</DayType><DayWorking>0</DayWorking></WeekDay>`;

test("Schedule XML import: a calendar is kept only when it differs from the default — by its week alone, or by its hours alone", () => {
  // Pinned by the 0.6.5 mutation sweep. Eve works no day at all, Fay six days of eight hours, Gus
  // five days of six hours, and Hal states nothing; none has an exception.
  const people = [
    ["Eve", [1, 2, 3, 4, 5, 6, 7].map((d) => weekDay(d)).join("")],
    ["Fay", weekDay(7, "08:00", "16:00")],
    ["Gus", [2, 3, 4, 5, 6].map((d) => weekDay(d, "08:00", "14:00")).join("")],
    ["Hal", ""],
  ] as const;
  const xml = `<?xml version="1.0"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Weeks</Name><StartDate>2026-03-02T08:00:00</StartDate><CalendarUID>1</CalendarUID>
  <Calendars>
    <Calendar><UID>1</UID><Name>Standard</Name><IsBaseCalendar>1</IsBaseCalendar></Calendar>
    ${people.map(([name, days], i) => `<Calendar><UID>${i + 2}</UID><Name>${name}</Name><IsBaseCalendar>0</IsBaseCalendar><BaseCalendarUID>1</BaseCalendarUID>${days ? `<WeekDays>${days}</WeekDays>` : ""}</Calendar>`).join("\n    ")}
  </Calendars>
  <Tasks><Task><UID>1</UID><Name>Dig</Name><OutlineLevel>1</OutlineLevel><Duration>PT48H0M0S</Duration></Task></Tasks>
  <Resources>${people.map(([name], i) => `<Resource><UID>${i + 1}</UID><Name>${name}</Name><Type>1</Type><CalendarUID>${i + 2}</CalendarUID></Resource>`).join("")}</Resources>
  <Assignments>${people.map((_, i) => `<Assignment><UID>${i + 1}</UID><TaskUID>1</TaskUID><ResourceUID>${i + 1}</ResourceUID><Units>1</Units></Assignment>`).join("")}</Assignments>
</Project>`;
  const { sheet, resources } = importScheduleXml(xml, { parser });
  assert.deepEqual(Object.fromEntries(resources.map((r) => [r.name, sheet.resourceCalendars[r.id]])), {
    Eve: undefined,
    Fay: { baseCalendarId: null, exceptions: [], workdays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] },
    Gus: { baseCalendarId: null, exceptions: [], hoursPerDay: 6 },
    Hal: undefined,
  });
});

test("Schedule XML import: an assignment to a resource the file does not list is reported — the placeholder, nobody, and a cost resource are not", () => {
  // Pinned by the 0.6.5 mutation sweep: TWO unknown resources among the four that are not losses.
  const assign = (uid: number, resource: string) => `<Assignment><UID>${uid}</UID><TaskUID>1</TaskUID><ResourceUID>${resource}</ResourceUID><Units>1</Units></Assignment>`;
  const xml = `<?xml version="1.0"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Unknowns</Name><StartDate>2026-03-02T08:00:00</StartDate>
  <Tasks><Task><UID>1</UID><Name>Dig</Name><OutlineLevel>1</OutlineLevel><Duration>PT16H0M0S</Duration></Task></Tasks>
  <Resources><Resource><UID>1</UID><Name>Ann</Name><Type>1</Type></Resource><Resource><UID>2</UID><Name>Fee</Name><Type>2</Type></Resource></Resources>
  <Assignments>${[assign(1, "1"), assign(2, ""), assign(3, "0"), assign(4, "-65535"), assign(5, "2"), assign(6, "98"), assign(7, "99")].join("")}</Assignments>
</Project>`;
  const { report } = importScheduleXml(xml, { parser });
  const lost = report.entries.find((e) => e.what === "assignment" && e.level === "dropped");
  assert.equal(lost?.count, 2);
  assert.equal(report.entries.find((e) => e.what === "cost resource")?.count, 1, "control: the cost resource is reported as itself");
});

test("Schedule XML import: a person's OWN Sunday, an exception in the week's older form, and a named working day all come in", () => {
  // Pinned by the 0.6.5 mutation sweep. DayType 1 is Sunday; DayType 0 is a dated exception written
  // inside WeekDays; an exception's own name is a note on a working day as on a day off.
  const xml = `<?xml version="1.0"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Weekend</Name><StartDate>2026-03-02T08:00:00</StartDate><CalendarUID>1</CalendarUID>
  <Calendars>
    <Calendar><UID>1</UID><Name>Standard</Name><IsBaseCalendar>1</IsBaseCalendar></Calendar>
    <Calendar><UID>2</UID><Name>Dee</Name><IsBaseCalendar>0</IsBaseCalendar><BaseCalendarUID>1</BaseCalendarUID>
      <WeekDays>
        <WeekDay><DayType>1</DayType><DayWorking>1</DayWorking><WorkingTimes><WorkingTime><FromTime>08:00:00</FromTime><ToTime>16:00:00</ToTime></WorkingTime></WorkingTimes></WeekDay>
        <WeekDay><DayType>0</DayType><DayWorking>0</DayWorking><TimePeriod><FromDate>2026-03-04T00:00:00</FromDate><ToDate>2026-03-04T23:59:00</ToDate></TimePeriod></WeekDay>
      </WeekDays>
      <Exceptions><Exception><TimePeriod><FromDate>2026-03-07T00:00:00</FromDate><ToDate>2026-03-07T23:59:00</ToDate></TimePeriod><Name>Weekend pour</Name><DayWorking>1</DayWorking></Exception></Exceptions>
    </Calendar>
  </Calendars>
  <Tasks><Task><UID>1</UID><Name>Dig</Name><OutlineLevel>1</OutlineLevel><Duration>PT48H0M0S</Duration></Task></Tasks>
  <Resources><Resource><UID>1</UID><Name>Dee</Name><Type>1</Type><CalendarUID>2</CalendarUID></Resource></Resources>
  <Assignments><Assignment><UID>1</UID><TaskUID>1</TaskUID><ResourceUID>1</ResourceUID><Units>1</Units></Assignment></Assignments>
</Project>`;
  const { sheet, resources } = importScheduleXml(xml, { parser });
  const cal = sheet.resourceCalendars[resources[0]!.id]!;
  assert.deepEqual(cal.workdays, ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday"]);
  assert.deepEqual(cal.exceptions.map((e) => [e.date, e.working, e.note]), [["2026-03-04", false, undefined], ["2026-03-07", true, "Weekend pour"]]);
});

/* ── XER ──────────────────────────────────────────────────────────────────── */

/** XER carries no name on an exception, so a note does not survive it. */
const withoutNotes = (c: ResourceCalendar): ResourceCalendar => ({
  ...c,
  exceptions: c.exceptions.map(({ date, working }) => ({ date, working })),
});

test("⛔ XER: people, assignments and calendars go out and come back — same dates", () => {
  const sheet = programme();
  const xer = toScheduleXer({ sheet, result: scheduleSheet(sheet), now: NOW, pool: POOL });
  const imported = importXer(xer);
  assert.deepEqual(imported.resources.map((r) => [r.name, r.kind]), [["Alice Mason", "person"], ["Bob Fixer", "person"]]);
  const back = adopt(imported.sheet, imported.resources);
  assert.deepEqual(back.resourceCalendars, { [alice.id]: withoutNotes(ALICE_CAL), [bob.id]: BOB_CAL });
  assert.deepEqual(assignmentsByName(back), assignmentsByName(sheet));
  assert.deepEqual(datesByName(back), datesByName(sheet));
});

test("⛔ XER writes each person's calendar as a resource calendar (CA_Rsrc) that RSRC names", () => {
  const sheet = programme();
  const xer = toScheduleXer({ sheet, result: scheduleSheet(sheet), now: NOW, pool: POOL });
  const lines = xer.split("\n");
  const rsrcCalendars = lines.filter((l) => l.startsWith("%R\t") && l.includes("\tCA_Rsrc\t"));
  assert.equal(rsrcCalendars.length, 2);
  const aliceRow = lines.find((l) => l.startsWith("%R\t1\tAlice Mason\t"))!;
  assert.ok(aliceRow, "RSRC lists Alice");
  assert.equal(aliceRow.split("\t").at(-1), "2", "Alice's resource names calendar 2, her own");
  assert.ok(lines.includes("%T\tTASKRSRC"));
});

/** A table's `%R` rows, each split into its fields. */
const xerTable = (xer: string, name: string) => {
  const lines = xer.split("\n");
  const from = lines.indexOf(`%T\t${name}`);
  assert.ok(from >= 0, `${name} is written`);
  const out: string[][] = [];
  for (const l of lines.slice(from + 1)) {
    if (l.startsWith("%T") || l.startsWith("%E")) break;
    if (l.startsWith("%R\t")) out.push(l.split("\t").slice(1));
  }
  return out;
};

test("XER's RSRC and TASKRSRC rows: each resource's own type, each assignment's units by their kind, numbered from 1", () => {
  // Pinned by the 0.6.5 mutation sweep.
  const mix = ResourceSchema.parse({ id: "res_mix", kind: "material", name: "Concrete" });
  const base = programme();
  const [wall, roof] = base.rows.map((r) => String(r.id));
  const sheet: Sheet = {
    ...base,
    assignments: {
      [wall!]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: alice.id })],
      [roof!]: [
        AssignmentSchema.parse({ id: newId("assignment"), resourceId: alice.id, units: 50 }),
        AssignmentSchema.parse({ id: newId("assignment"), resourceId: bob.id, units: 3, unitKind: "headcount" }),
        AssignmentSchema.parse({ id: newId("assignment"), resourceId: mix.id, units: 4, unitKind: "hours" }),
      ],
    },
  };
  const xer = toScheduleXer({ sheet, result: scheduleSheet(sheet), now: NOW, pool: [...POOL, mix] });
  // rsrc_id, rsrc_type — Concrete (with no calendar of its own) a material.
  assert.deepEqual(xerTable(xer, "RSRC").map((r) => [r[0], r[1], r[3]]), [
    ["1", "Alice Mason", "RT_Labor"],
    ["2", "Bob Fixer", "RT_Labor"],
    ["3", "Concrete", "RT_Mat"],
  ]);
  // taskrsrc_id, rsrc_id, target and remaining units per hour: 100% is 1, 50% is 0.5, a headcount of
  // 3 is 3, and fixed hours (no rate to write) is 1.
  assert.deepEqual(xerTable(xer, "TASKRSRC").map((r) => [r[0], r[3], r[4], r[5]]), [
    ["1", "1", "1", "1"],
    ["2", "1", "0.5", "0.5"],
    ["3", "2", "3", "3"],
    ["4", "3", "1", "1"],
  ]);
});

test("XER's clndr_data names each day of the week once, 1 = Sunday to 7 = Saturday, and works only the calendar's days", () => {
  const data = clndrData({ id: "x", name: "x", workdays: ["monday", "thursday"], hoursPerDay: 8, exceptions: [] });
  const week = /DaysOfWeek\(\)\((.*?)\)\(0\|\|VIEW/.exec(data)![1]!;
  const days = [...week.matchAll(/\(0\|\|(\d+)\(\)\((.*?)\)\)/g)].map((m) => [m[1], m[2] !== ""]);
  assert.deepEqual(days, [["1", false], ["2", true], ["3", false], ["4", false], ["5", true], ["6", false], ["7", false]]);
});

test("XER import: a calendar is kept only when it differs from the default, and the project's own is never a person's", () => {
  // Pinned by the 0.6.5 mutation sweep. Each person names one calendar; none of theirs has an exception.
  const MON_FRI = ["monday", "tuesday", "wednesday", "thursday", "friday"] as const;
  const cal = (id: number, name: string, workdays: readonly string[], hours: number, exceptions: { date: string; working: boolean }[] = []) =>
    `%R\t${id}\t${name}\t${hours}\t${clndrData({ id: String(id), name, workdays: [...workdays] as never, hoursPerDay: hours, exceptions })}`;
  const people = [
    ["Pat", 1], // the project's calendar — which has a holiday
    ["Nil", 2], // works no day
    ["Six", 3], // six days of eight hours
    ["Sho", 4], // five days of six hours
    ["Std", 5], // exactly the default
  ] as const;
  const xer = [
    "ERMHDR\t19.12",
    "%T\tPROJECT",
    "%F\tproj_id\tproj_short_name\tclndr_id",
    "%R\t1\tP\t1",
    "%T\tCALENDAR",
    "%F\tclndr_id\tclndr_name\tday_hr_cnt\tclndr_data",
    cal(1, "Project", MON_FRI, 8, [{ date: "2026-03-04", working: false }]),
    cal(2, "Nil", [], 8),
    cal(3, "Six", [...MON_FRI, "saturday"], 8),
    cal(4, "Sho", MON_FRI, 6),
    cal(5, "Std", MON_FRI, 8),
    "%T\tTASK",
    "%F\ttask_id\tproj_id\ttask_code\ttask_name\ttarget_drtn_hr_cnt\tclndr_id",
    "%R\t10\t1\tA100\tDig\t40\t1",
    "%T\tRSRC",
    "%F\trsrc_id\trsrc_name\trsrc_short_name\trsrc_type\tclndr_id",
    ...people.map(([name, c], i) => `%R\t${i + 1}\t${name}\t${name}\tRT_Labor\t${c}`),
    "%T\tTASKRSRC",
    "%F\ttaskrsrc_id\ttask_id\tproj_id\trsrc_id\ttarget_qty_per_hr",
    ...people.map((_, i) => `%R\t${i + 1}\t10\t1\t${i + 1}\t1`),
    "%E",
  ].join("\r\n");
  const { sheet, resources } = importXer(xer);
  assert.deepEqual(Object.fromEntries(resources.map((r) => [r.name, sheet.resourceCalendars[r.id]])), {
    Pat: undefined,
    Nil: undefined,
    Six: { baseCalendarId: null, exceptions: [], workdays: [...MON_FRI, "saturday"] },
    Sho: { baseCalendarId: null, exceptions: [], hoursPerDay: 6 },
    Std: undefined,
  });
});

test("⛔ XER: a programme with nobody assigned writes the CALENDAR table exactly as before", () => {
  const sheet = { ...programme(), assignments: {} };
  const xer = toScheduleXer({ sheet, result: scheduleSheet(sheet), now: NOW, pool: POOL });
  assert.ok(xer.includes("%F\tclndr_id\tclndr_name\tday_hr_cnt\tweek_hr_cnt\tdefault_flag\n"));
  assert.ok(!xer.includes("RSRC") && !xer.includes("clndr_data"));
});

test("⚠ XER exception dates are days since 1899-12-30, both ways", () => {
  assert.equal(XER_DATE_EPOCH, -25569);
  // 2007-07-04 is serial 39267 in that epoch.
  assert.equal(xerSerial("2007-07-04"), 39267);
  const data = clndrData({
    id: "x",
    name: "x",
    workdays: ["monday"],
    hoursPerDay: 8,
    exceptions: [
      { date: "2026-03-04", working: false },
      { date: "2026-03-07", working: true },
    ],
  });
  assert.deepEqual(clndrExceptions(data), [
    { date: "2026-03-04", working: false },
    { date: "2026-03-07", working: true },
  ]);
});
