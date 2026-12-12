import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSheet } from "../../model/factory";
import { scheduleSheet } from "../../engine/bridge";
import { toScheduleCsv } from "./csv";
import { toIcs } from "./ics";
import { toScheduleXlsx, cellRef } from "./xlsx";
import { crc32, zip } from "./zip";
import { ReportBuilder, summarize } from "../fidelity";
import { rowDetailFields } from "../../model/rowDetail";
import { formatCell } from "../../model/coerce";
import { derivedCellText } from "../../model/derived";
import { fromDayIndex, toDayIndex } from "../../model/dates";

const sheet = demoSheet();
const result = scheduleSheet(sheet)!;

/* --- CSV, §12.11 --------------------------------------------------------- */

test("the CSV carries hierarchy in a WBS column, because a flat file has nowhere else", () => {
  const csv = toScheduleCsv({ sheet, result });
  const [head, ...rows] = csv.split("\r\n").filter(Boolean);
  assert.match(head, /^"WBS"/, "no WBS column — the indentation is silently lost");
  // §12.11's whole point: a child is 1.1, not an indent that CSV cannot express.
  assert.ok(
    rows.some((r) => r.startsWith('"1.1"')),
    "no nested WBS code, so the hierarchy did not survive",
  );
});

test("derived columns export their COMPUTED value, not a blank authored cell", () => {
  // ⚠ The reason the exporter goes through `rowDetailFields`: dates, float and
  // criticality live in the schedule result and are never in `row.cells` (A5).
  // Reading cells directly would produce a spreadsheet of empty date columns.
  const csv = toScheduleCsv({ sheet, result });
  assert.match(csv, /"2026-01-05"/, "no computed start date reached the file");
});

test("a value that would execute in a spreadsheet is made inert", () => {
  // ⚠⚠ CSV injection. A schedule legitimately contains such values — a negative
  // float reads `-5d` — so they are prefixed, not stripped.
  const armed = structuredClone(sheet);
  armed.rows[0].cells[armed.columns[0].id] = "=HYPERLINK(\"http://x\")";
  const csv = toScheduleCsv({ sheet: armed, result });
  assert.match(csv, /"'=HYPERLINK/, "a formula reached the file unprefixed");
});

test("an unscheduled sheet exports its authored cells rather than throwing", () => {
  const csv = toScheduleCsv({ sheet, result: null });
  assert.ok(csv.split("\r\n").filter(Boolean).length > 1, "no rows survived");
});

/* --- ICS, §12.11 --------------------------------------------------------- */

const ics = () => toIcs({ sheet, result, now: 1755600000000 });

test("⚠⚠ DTEND on an all-day event is EXCLUSIVE, or every date renders a day short", () => {
  // RFC 5545 3.8.2.2. A milestone on the 3rd must end on the 4th; using the
  // finish date directly makes a one-day milestone render as nothing at all.
  const doc = ics();
  const starts = [...doc.matchAll(/DTSTART;VALUE=DATE:(\d{8})/g)].map((m) => m[1]);
  const ends = [...doc.matchAll(/DTEND;VALUE=DATE:(\d{8})/g)].map((m) => m[1]);
  assert.ok(starts.length > 0, "no events were written at all");
  assert.equal(starts.length, ends.length);
  for (let i = 0; i < starts.length; i++) {
    assert.notEqual(ends[i], starts[i], `DTEND equals DTSTART — the event has zero length`);
    assert.ok(ends[i] > starts[i], `DTEND ${ends[i]} is not after DTSTART ${starts[i]}`);
  }
});

test("⚠⚠ …and DTEND is EXACTLY finish + 1, measured against the engine's own dates", () => {
  /**
   * ⚠⚠ **The test above is true across a RANGE of states.** `DTEND > DTSTART`
   * passes if `DTEND` were finish + 5; it cannot see an off-by-one in the
   * generous direction, and it never asks whether the value is tied to the
   * ENGINE'S finish at all. Same family as the PDF y-flip assertion, which was
   * green throughout a defect that moved every text run on the page.
   *
   * ⚠ Written 2026-08-24 because the `DTEND` expression was CHANGED that day —
   * it reads `task.startDay`/`finishDay` now rather than re-parsing the strings
   * — and the only thing that had confirmed it since was an assertion that
   * could not tell the two states apart.
   *
   * ⚠ A MILESTONE is measured from its START: it has no duration, so its single
   * day runs start → start + 1. Using the finish would be right by coincidence
   * (they are equal) and wrong the moment they are not.
   */
  const doc = toIcs({ sheet, result, now: 1755600000000, scope: "all" });
  const events = doc.split("BEGIN:VEVENT").slice(1);
  assert.ok(events.length > 3, `only ${events.length} events — this would prove little`);

  const byName = new Map<string, string>();
  const nameCol = sheet.columns.find((c) => !c.system && c.type === "text")!;
  for (const row of sheet.rows) byName.set(String(row.cells[nameCol.id]), String(row.id));

  let checked = 0;
  for (const block of events) {
    const summary = /SUMMARY:(.*)/.exec(block)![1]!.trim();
    const end = /DTEND;VALUE=DATE:(\d{8})/.exec(block)![1]!;
    const task = result.tasks.get(byName.get(summary)!);
    if (!task) continue;
    // ⚠ Read off the ENGINE, not off DTSTART — comparing the file to itself
    // would pass whatever the exporter did.
    const basis = task.role === "milestone" ? task.start : task.finish;
    const expected = fromDayIndex(toDayIndex(basis) + 1).replace(/-/g, "");
    assert.equal(end, expected, `${summary}: DTEND ${end} is not ${basis} + 1 day`);
    checked++;
  }
  assert.ok(checked > 3, `only ${checked} events matched a task — the harness is not comparing`);
});

test("milestones only by default — a calendar is for the dates that matter", () => {
  const doc = ics();
  const events = (doc.match(/BEGIN:VEVENT/g) ?? []).length;
  const all = (toIcs({ sheet, result, now: 1, scope: "all" }).match(/BEGIN:VEVENT/g) ?? []).length;
  assert.ok(events > 0, "no milestones exported");
  assert.ok(all > events, "scope:'all' exported no more than milestones-only");
});

test("a summary is never exported — it would duplicate its children's dates", () => {
  const doc = toIcs({ sheet, result, now: 1, scope: "all" });
  assert.equal(doc.includes("SUMMARY:Substructure\r\n"), false, "a summary row was exported");
});

test("the UID is stable across exports, so a calendar updates instead of duplicating", () => {
  const a = [...ics().matchAll(/UID:(.+)/g)].map((m) => m[1]);
  const b = [...toIcs({ sheet, result, now: 9 }).matchAll(/UID:(.+)/g)].map((m) => m[1]);
  assert.deepEqual(a, b);
  assert.ok(a.length > 0);
});

test("content lines fold at 75 OCTETS and never inside a character", () => {
  const long = structuredClone(sheet);
  // Multi-byte on purpose: folding by character count splits a UTF-8 sequence.
  const name = "Bétonnage des façades — niveau ".repeat(4);
  const ms = long.rows.find((r) => r.cells[long.columns[1].id] === 0) ?? long.rows[0];
  ms.cells[long.columns[0].id] = name;
  const doc = toIcs({ sheet: long, result: scheduleSheet(long)!, now: 1, scope: "all" });
  for (const line of doc.split("\r\n")) {
    assert.ok(
      new TextEncoder().encode(line).length <= 75,
      `a content line is ${new TextEncoder().encode(line).length} octets: ${line.slice(0, 40)}…`,
    );
  }
  // And it must still decode — a split multi-byte sequence yields U+FFFD.
  assert.equal(doc.includes("�"), false, "folding broke a UTF-8 character");
});

test("RFC 5545 TEXT escaping, with the backslash done first", () => {
  const odd = structuredClone(sheet);
  // ⚠ A TASK row, not rows[0] — that is a summary, and summaries are skipped, so
  // the first version of this test asserted against a line that was never
  // written and would have passed on an empty document.
  const base = scheduleSheet(odd)!;
  const task = odd.rows.find((r) => base.tasks.get(String(r.id))?.role === "task")!;
  task.cells[odd.columns[0].id] = "A; B, C \\ D";
  const doc = toIcs({ sheet: odd, result: scheduleSheet(odd)!, now: 1, scope: "all" });
  // All three of RFC 5545 3.3.11's TEXT escapes, on one line.
  assert.ok(doc.includes("SUMMARY:A\\; B\\, C \\\\ D"), "TEXT escaping is wrong");
});

/* --- ZIP, the container ---------------------------------------------------- */

test("the archive is a real ZIP: signatures, entry count and a checked CRC", () => {
  const a = new TextEncoder().encode("hello");
  const bytes = zip([{ name: "a.txt", data: a }], 1755600000000);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(dv.getUint32(0, true), 0x04034b50, "no local file header signature");
  // ⚠ The CRC in the header must be the CRC of the DATA. A writer that emits a
  // plausible archive with wrong CRCs produces a file every reader rejects as
  // corrupt, and the structure looks perfect while it does.
  assert.equal(dv.getUint32(14, true), crc32(a));
  const eocd = bytes.length - 22;
  assert.equal(dv.getUint32(eocd, true), 0x06054b50, "no end-of-central-directory");
  assert.equal(dv.getUint16(eocd + 10, true), 1, "wrong entry count");
});

test("a date before the DOS epoch cannot wrap into a plausible wrong year", () => {
  // DOS dates start at 1980 and the field has no room below it.
  const bytes = zip([{ name: "a", data: new Uint8Array([1]) }], 0); // 1970
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(dv.getUint16(12, true) >> 9, 0, "the year field wrapped instead of clamping");
});

/* --- XLSX, §12.11 ---------------------------------------------------------- */

const book = () => new TextDecoder().decode(toScheduleXlsx({ sheet, result, now: 1755600000000 }));
/** The authored money column — §12.11's "formatting", and the one a reader sums. */
const budgetCol = sheet.columns.find((c) => c.type === "currency" && !c.hidden)!;

test("every OPC part a reader needs is present", () => {
  const b = book();
  for (const part of [
    "[Content_Types].xml",
    "_rels/.rels",
    "xl/workbook.xml",
    "xl/_rels/workbook.xml.rels",
    "xl/styles.xml",
    "xl/worksheets/sheet1.xml",
  ]) {
    assert.ok(b.includes(part), `missing part: ${part}`);
  }
});

test("⚠ hierarchy is a real outline, not only a WBS column", () => {
  // A spreadsheet has outlining; CSV does not. Exporting only the code would
  // throw away structure the format can actually carry.
  const b = book();
  assert.match(b, /outlineLevel="1"/, "no nested row carried an outline level");
  assert.ok(b.includes(">WBS<"), "the WBS column is gone too");
});

test("an over-long or illegal sheet name is made legal, not passed through", () => {
  // ⚠ The desktop spreadsheets: 31 chars, and none of : \ / ? * [ ]. Either one is a workbook
  // that will not open — not a cosmetic problem.
  const long = structuredClone(sheet);
  long.name = "A schedule name that is far too long [draft] / rev:2";
  const b = new TextDecoder().decode(toScheduleXlsx({ sheet: long, result, now: 1 }));
  const name = /<sheet name="([^"]*)"/.exec(b)?.[1] ?? "";
  assert.ok(name.length <= 31, `sheet name is ${name.length} characters`);
  assert.equal(/[:\/?*[\]]/.test(name), false, `illegal character survived in "${name}"`);
});

test("⚠ a control character is stripped, or the whole workbook fails to parse", () => {
  const dirty = structuredClone(sheet);
  dirty.rows[1].cells[dirty.columns[0].id] = "Excav\u0007ate";
  const b = new TextDecoder().decode(toScheduleXlsx({ sheet: dirty, result, now: 1 }));
  /**
   * ⚠ Scoped to the WORKSHEET PART, not the whole archive. Searching the archive
   * finds control bytes in every ZIP header — CRCs, sizes and timestamps are
   * arbitrary bytes — so the first version of this test failed against a
   * perfectly good file and would have "passed" for the wrong reason on another.
   */
  const xmlPart = b.slice(b.indexOf("<worksheet"), b.indexOf("</worksheet>"));
  assert.ok(xmlPart.length > 0, "no worksheet part found");
  assert.equal(xmlPart.includes("\u0007"), false, "a control character reached the XML");
  assert.ok(xmlPart.includes("Excavate"), "the cell lost more than the control character");
});

test("the same schedule exports the same bytes", () => {
  // ⚠ `now` is injected for this: two exports of an unchanged schedule that
  // differ are two files somebody has to diff to discover nothing changed.
  const a = toScheduleXlsx({ sheet, result, now: 5 });
  const b = toScheduleXlsx({ sheet, result, now: 5 });
  assert.deepEqual(Array.from(a), Array.from(b));
});

test("cell references carry past column Z", () => {
  assert.equal(cellRef(0, 1), "A1");
  assert.equal(cellRef(25, 3), "Z3");
  assert.equal(cellRef(26, 1), "AA1");
  assert.equal(cellRef(27, 10), "AB10");
});

test("⚠⚠ a predecessor exports as its ROW NUMBER, not its stored id", () => {
  /**
   * The bug this caught: `rowDetailFields` used `formatCell` for authored
   * columns, and `formatCell` has no idea what a link is — so a predecessor
   * exported as `row_57464573f64f424783b3e3:FS:0` where the grid shows `2`.
   * The row detail panel had been showing raw ids the whole time.
   *
   * ⚠ Found by opening an exported workbook and reading it. No test caught it,
   * and every export looked structurally perfect while it happened.
   */
  const csv = toScheduleCsv({ sheet, result });
  assert.equal(/row_[0-9a-f]{6}/.test(csv), false, "a raw row id reached the CSV");
  assert.match(csv, /"Blinding","2d","2026-01-12","2026-01-13","2"/, "the predecessor is not a row number");

  const book = new TextDecoder().decode(toScheduleXlsx({ sheet, result, now: 1 }));
  assert.equal(/row_[0-9a-f]{6}/.test(book), false, "a raw row id reached the workbook");
});

/**
 * §17.3 — "Import and export **both** produce a fidelity report: what came
 * across, what was approximated, and what has no equivalent."
 *
 * ⚠⚠ **Export produced none until 2026-08-21**, while the module — built,
 * correct, and quoting that exact sentence in its own header — sat at
 * `io/import/fidelity.ts` serving only the two importers. The DIRECTORY was the
 * tell. Found by sweeping spec clauses that name more than one surface and
 * counting the surfaces that consume them; a field sweep cannot see this shape,
 * because the module has callers.
 */
test("§17.3 — a CSV export reports what it approximated and what it dropped", () => {
  const report = new ReportBuilder("CSV", "export");
  toScheduleCsv({ sheet, result, report });
  const r = report.build(sheet.rows.length);

  assert.equal(r.direction, "export", "an export report that calls itself an import reads as an overwrite");
  const hierarchy = r.entries.find((e) => e.what === "Row hierarchy");
  assert.equal(hierarchy?.level, "approximated", "flattening the hierarchy is not 'carried'");
  assert.match(hierarchy?.detail ?? "", /WBS/);
  // ⚠ Every non-`carried` entry MUST carry a detail — an entry saying only
  // "Baselines: dropped" tells a scheduler nothing they can act on, and §17.3's
  // whole value is "what was approximated" rather than "something was".
  for (const e of r.entries) {
    if (e.level !== "carried") {
      assert.ok(e.detail && e.detail.length > 20, `${e.what} is ${e.level} with no useful detail`);
    }
  }
});

test("⚠⚠ §17.3 — the XLSX report states that the workbook carries NO FORMULAS", () => {
  // The decision is defensible and documented in `xlsx.ts`: a spreadsheet formula
  // cannot reproduce what the scheduling engine computes, so one would
  // recalculate into disagreeing with the schedule. What was missing is that
  // somebody opening the workbook finds numbers that never update, and nothing
  // anywhere said they never will. That is precisely "what was approximated".
  const report = new ReportBuilder("XLSX", "export");
  toScheduleXlsx({ sheet, result, now: 0, report });
  const r = report.build(sheet.rows.length);
  const values = r.entries.find((e) => e.what === "Computed values");
  assert.equal(values?.level, "approximated");
  assert.match(values?.detail ?? "", /no formulas/i);
  // ⚠ The hierarchy is CARRIED here and approximated in CSV, and the difference
  // is real — `outlineLevel` is a genuine spreadsheet outline. A report that said the
  // same thing about both formats would be describing neither.
  assert.equal(r.entries.find((e) => e.what === "Row hierarchy")?.level, "carried");
});

test("⚠⚠ §12.11's \'formatting\': a cost column is a NUMBER and can be summed", () => {
  /**
   * ⚠⚠ **§12.11 names three things for XLSX — "hierarchy, formatting and
   * formulas where they translate".** Hierarchy is carried, formulas are
   * refused and declared, and formatting went undelivered AND undeclared until
   * 2026-08-24: every cell was `t="inlineStr"`, so `=SUM()` over a cost column
   * answered 0 while the workbook looked like a spreadsheet.
   *
   * ⚠ Found by UNZIPPING THE ARTEFACT and reading `sheet1.xml`.
   */
  const report = new ReportBuilder("XLSX", "export");
  const book = new TextDecoder().decode(toScheduleXlsx({ sheet, result, now: 0, report }));

  // The authored currency column goes out as a real number with a format.
  assert.match(book, /<c r="[A-Z]+\d+" s="2"><v>12000<\/v><\/c>/, "the cost cell is not a number");
  assert.doesNotMatch(book, /<is><t>12,000\.00<\/t><\/is>/, "the cost cell is still a display string");

  // ⚠ And the number must be what the SCREEN shows. A workbook that disagrees
  // with the sheet it came from is the one failure an export must never have.
  const shown = rowDetailFields(
    sheet.columns, sheet.rows.find((r) => r.cells[budgetCol.id] !== undefined)!,
    undefined, undefined, undefined, sheet.rows.map((r) => String(r.id)),
  ).find((f) => f.columnId === budgetCol.id);
  assert.equal(shown?.value, 12000);
  assert.equal(shown?.text, "12,000.00");

  // ⚠ Dates stay text ON PURPOSE, and the report has to say so.
  assert.match(book, /<is><t>2026-01-05<\/t><\/is>/, "a date stopped being text — update the entry");
  const types = report.build(sheet.rows.length).entries.find(
    (e) => e.what === "Cell types and number formats",
  );
  assert.equal(types?.level, "approximated", "what is STILL text is undeclared");
  assert.match(types?.detail ?? "", /can be summed/i);
  assert.match(types?.detail ?? "", /still written as text/i);

  /**
   * ⚠⚠ **The count is checked against the BYTES, not against a list retyped
   * here.** It understated by one for a commit: `Total float` is
   * `type: "number"` and ENGINE-DERIVED, so it exports as text, and the first
   * version of `isTypedNumeric` looked only at the type and called it typed. An
   * entry that undercounts is exactly as unreliable as one that overcounts —
   * both stop describing the file. Deriving the expected number from the
   * worksheet is the only version that cannot drift.
   */
  const cols = ["WBS", ...sheet.columns.filter((c) => !c.hidden).map((c) => c.name)];
  const COMPUTABLE = new Set(["number", "currency", "percent", "duration", "date"]);
  const body = book.slice(book.indexOf('<row r="2"'));
  const textCols = new Set<string>();
  for (const m of body.matchAll(/<c r="([A-Z]+)\d+"[^>]*>(<is>)?/g)) {
    if (m[2]) textCols.add(m[1]);
  }
  const letter = (i: number) => cellRef(i, 1).replace(/\d+$/, "");
  const expected = sheet.columns
    .filter((c) => !c.hidden)
    .filter((c) => COMPUTABLE.has(c.type) && textCols.has(letter(cols.indexOf(c.name))))
    .length;
  assert.equal(types?.count, expected, "the entry's count does not match the cells in the file");
});

test("⚠⚠ percent carries TWO SCALES behind one column type — do not type it", () => {
  /**
   * ⚠⚠ **The landmine under §12.11's "formatting", found while building it.**
   * `formatCell` multiplies an AUTHORED percent by 100, so `0.4` reads "40%".
   * `derivedCellText` appends `%` to `percentCompleteDuration`, so `40` also
   * reads "40%". **Identical on screen, 100× apart underneath.**
   *
   * A spreadsheet's percent format expects 0–1, so typing that column would be right
   * for authored cells and a hundred times wrong for computed ones. It is left
   * as text deliberately, and this test exists so the next person to reach for
   * it finds the reason instead of the bug.
   */
  const pct = sheet.columns.find((c) => c.type === "percent")!;
  assert.equal(formatCell(0.4, pct), "40%", "authored percent is no longer 0–1");
  assert.equal(
    derivedCellText({ system: "percentCompleteDuration" }, { percentCompleteDuration: 40 } as never, "row_1", undefined),
    "40%",
    "derived percent is no longer 0–100",
  );
  // Neither is typed, so neither can be wrong.
  const book = new TextDecoder().decode(toScheduleXlsx({ sheet, result, now: 0 }));
  assert.match(book, /<is><t>0%<\/t><\/is>/, "a percent cell was typed — see above before doing that");
});

test("⚠⚠ §17.3 — the ICS report says the file will never update itself", () => {
  // The single most important thing any export of this product can state. A
  // calendar FILE goes stale silently while continuing to look current, and
  // §12.11 asks for a subscribable feed as well — which is why
  // `sequence.exportSchedule` is registered `partial`.
  const report = new ReportBuilder("iCalendar", "export", "events");
  const text = toIcs({ sheet, result, now: 0, report });
  const events = (text.match(/BEGIN:VEVENT/g) ?? []).length;
  const r = report.build(events);
  const cal = r.entries.find((e) => e.what === "The calendar itself");
  assert.equal(cal?.level, "approximated");
  assert.match(cal?.detail ?? "", /never update itself/i);

  // ⚠ The UNIT, not just the count. This module has already shipped one bug that
  // was purely a unit word; "9 rows to iCalendar" out of a 400-row programme
  // describes neither number anybody has.
  assert.equal(r.unit, "events");
  // ⚠ `events?` — the demo programme has ONE milestone, and "1 events" is what
  // this said until driving caught it. A count-formatting assertion that hard-codes
  // the plural is a test that only ever passes for fixtures with two of something.
  assert.match(summarize(r), new RegExp(`${events} events? to iCalendar`));
  assert.ok(!/rows to iCalendar/.test(summarize(r)), "the ICS summary called its events rows");
});

test("⚠⚠ collecting a report changes no exported byte, in ANY of the three formats", () => {
  // The parameter is optional so every existing caller is untouched. If passing a
  // report changed the artifact, the report would be describing something other
  // than the file anybody actually gets — which is the one failure a fidelity
  // report cannot be allowed to have.
  //
  // ⚠ All THREE, not a representative one. This covered only CSV when first
  // written, and "the other two are the same shape" is the reasoning that lets a
  // stray `report.` call inside a loop reorder something in exactly one of them.
  assert.equal(
    toScheduleCsv({ sheet, result, report: new ReportBuilder("CSV", "export") }),
    toScheduleCsv({ sheet, result }),
    "the CSV changed",
  );
  assert.equal(
    toIcs({ sheet, result, now: 0, report: new ReportBuilder("iCalendar", "export", "events") }),
    toIcs({ sheet, result, now: 0 }),
    "the .ics changed",
  );
  assert.deepEqual(
    toScheduleXlsx({ sheet, result, now: 0, report: new ReportBuilder("XLSX", "export") }),
    toScheduleXlsx({ sheet, result, now: 0 }),
    "the workbook bytes changed",
  );
});

test("⚠⚠ §4.2: an hour-precision programme exports TIMED events, floating", () => {
  /**
   * ICS was the last day-grained surface. An all-day event for a task that runs
   * 08:00–12:00 puts a four-hour job across somebody's whole day, which is the
   * one thing a calendar export exists to get right.
   */
  const sub = demoSheet();
  const dur = sub.columns.find((c) => c.system === "duration")!;
  sub.rows[1]!.cells[dur.id] = "4h";
  sub.schedule = {
    ...sub.schedule,
    hourPrecision: true,
    projectCalendar: {
      id: "cal_project",
      name: "Project calendar",
      workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
      shifts: [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "17:00" }],
    },
  } as never;
  const subResult = scheduleSheet(sub)!;
  const doc = toIcs({ sheet: sub, result: subResult, now: 1755600000000, scope: "all" });

  // ⚠ The control FIRST: the day-grained demo still exports all-day events, so
  // this is measuring the setting and not the exporter having simply changed.
  assert.match(ics(), /DTSTART;VALUE=DATE:\d{8}\r\n/, "the day-grained export stopped being all-day");
  assert.doesNotMatch(ics(), /DTSTART:\d{8}T/, "a day-grained programme emitted a time");

  // The 4h row: 08:00 to 12:00 on the same day.
  assert.match(doc, /DTSTART:\d{8}T080000\r\n/, "no timed start at 08:00");
  assert.match(doc, /DTEND:\d{8}T120000\r\n/, "no timed end at 12:00");

  /**
   * ⚠⚠ **FLOATING — no `Z`, no `TZID`.** `model/dates.ts` refuses timezones on
   * purpose: a programme's "3 March" is the same day in Perth and London. A
   * floating time means exactly that, so it carries the guarantee across.
   * Stamping `Z` would claim UTC and shift every event by the reader's offset.
   */
  for (const line of doc.split("\r\n").filter((l) => /^DT(START|END):/.test(l))) {
    assert.doesNotMatch(line, /Z$/, `${line} claims UTC`);
    assert.doesNotMatch(line, /TZID/, `${line} invents a timezone`);
  }

  // ⚠ DTSTAMP is a different thing — it is when the FILE was written, which
  // genuinely is a UTC instant, and it must keep its Z.
  assert.match(doc, /DTSTAMP:\d{8}T\d{6}Z\r\n/, "DTSTAMP lost its UTC marker");
});

test("⚠⚠ §4.2: DTEND is exclusive by a MINUTE on a timed event, not by a day", () => {
  /**
   * ⚠⚠ **The off-by-one that changes unit.** All-day DTEND is exclusive by a
   * DAY — a task finishing the 9th ends `20260110`. A timed DTEND is exclusive
   * too, but the end is the moment work STOPS, so it is the last worked minute
   * plus ONE MINUTE. Adding a day here would give every four-hour task a
   * twenty-eight hour event: the same bug, one unit up.
   */
  const one = demoSheet();
  const dur = one.columns.find((c) => c.system === "duration")!;
  one.rows[1]!.cells[dur.id] = "4h";
  one.schedule = {
    ...one.schedule,
    hourPrecision: true,
    projectCalendar: {
      id: "cal_project", name: "Project calendar",
      workdays: ["monday", "tuesday", "wednesday", "thursday", "friday"],
      shifts: [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "17:00" }],
    },
  } as never;
  const r = scheduleSheet(one)!;
  const doc = toIcs({ sheet: one, result: r, now: 1, scope: "all" });

  const starts = [...doc.matchAll(/DTSTART:(\d{8}T\d{6})/g)].map((m) => m[1]!);
  const ends = [...doc.matchAll(/DTEND:(\d{8}T\d{6})/g)].map((m) => m[1]!);
  assert.ok(starts.length > 0 && starts.length === ends.length, "timed events did not pair up");
  // ⚠ Ordering holds for EVERY event; the format sorts lexicographically.
  for (let i = 0; i < starts.length; i++) {
    assert.ok(ends[i]! > starts[i]!, `${starts[i]} → ${ends[i]} ends at or before it starts`);
  }

  /**
   * ⚠ The SAME-DAY check belongs to the sub-day row alone. My first version
   * asserted it of every event and failed on the demo's 6d and 7ed tasks, which
   * legitimately end on a later date — the assertion was wrong, not the export.
   */
  const subDayUid = `UID:${one.rows[1]!.id}@`;
  const block = doc.split("BEGIN:VEVENT").find((b) => b.includes(subDayUid));
  assert.ok(block, "the 4h row was not exported");
  const [, subStart] = /DTSTART:(\d{8})T/.exec(block!) ?? [];
  const [, subEnd] = /DTEND:(\d{8})T/.exec(block!) ?? [];
  assert.equal(subEnd, subStart, "a four-hour task spilled onto the next date — a day-based +1");

  /**
   * ⚠ A MILESTONE needs no special case at hour precision: its start and finish
   * are the same moment, so the plus-one-minute rule gives it a one-minute
   * event. That is why the all-day branch has to name milestones and this one
   * does not — and a zero-length event renders as nothing in most clients.
   */
  const milestones = [...r.tasks.values()].filter((t) => t.role === "milestone" && t.startAt);
  assert.ok(milestones.length > 0, "no milestone in the fixture — this proves nothing");
  for (const m of milestones) {
    assert.deepEqual(m.startAt, m.finishAt, "a milestone is not a point in time");
  }
});

/* ── found by mutation, 2026-09-01 ─────────────────────────────────────── */

test("⚠⚠ the workbook's <dimension> describes the cells it actually wrote", () => {
  // ⚠ Two mutants at `cellRef(head.length - 1, sheet.rows.length + 1)`:
  // `+ 1` → `+ 2` claims a row that was never written, and `- 1` → `- 0` claims a
  // column that does not exist.
  //
  // ⚠⚠ **Nothing had ever read `<dimension>`.** It is what a reader uses to size
  // the sheet before parsing a cell, so a range overstating the data is a
  // workbook with a phantom empty row and column — the kind of defect that opens
  // fine and looks like the user's own doing.
  const xml = book();
  const m = /<dimension ref="A1:([A-Z]+)(\d+)"\/>/.exec(xml);
  assert.ok(m, "the workbook declares no dimension at all");

  // ⚠ Derived from the file rather than hard-coded: the last row element's own
  // `r`, and the number of header cells in row 1.
  const rowNumbers = [...xml.matchAll(/<row r="(\d+)"/g)].map((x) => Number(x[1]));
  assert.ok(rowNumbers.length > 1, "fewer than two rows — this guard measures nothing");
  assert.equal(Number(m[2]), Math.max(...rowNumbers), "the dimension claims rows that were never written");

  const headerRow = /<row r="1"[^>]*>([\s\S]*?)<\/row>/.exec(xml);
  assert.ok(headerRow, "no header row");
  const headerCells = [...headerRow[1].matchAll(/<c r="([A-Z]+)1"/g)].map((x) => x[1]);
  assert.ok(headerCells.length > 0, "the header row has no cells");
  assert.equal(m[1], headerCells[headerCells.length - 1], "the dimension claims a column that was never written");
});

/**
 * ⚠⚠ **`ics.ts:167` IS UNREACHABLE.** `task.startAt && task.finishAt` → `||`
 * would call `dateTime(undefined)` on a half-populated task — but the engine
 * emits both minute-level fields together or neither, so the mixed state cannot
 * arrive. ⛔ Not equivalent: the mutant would produce a malformed `DTSTART` the
 * moment one of them became independently optional.
 *
 * ⛔ **`xlsx.ts:180` IS STILL OPEN.** `if (stillText > 0)` → `>= 0` reports the
 * "Cell types and number formats" approximation even when **no** column is
 * affected, with a count of nought — a fidelity report claiming a loss that did
 * not happen, which is the same defect class as `export/scheduleXml.ts:375`'s
 * name-column miscount closed earlier today.
 * ⚠ The fixture has to be a sheet with **no computable-but-untyped column at
 * all**, and `createScheduleSheet` always carries Start, Finish, % Complete and
 * Duration — every one of them a `COMPUTABLE_TYPES` member that is not typed
 * numeric. **The discriminating sheet is one this product cannot currently
 * make**, which is why it is recorded rather than forced.
 */

test("⚠⚠ the type-approximation entry appears only when a column IS still text", () => {
  // ⚠ The mutant: `if (stillText > 0)` → `>= 0`, which reports the "Cell types
  // and number formats" approximation even when **no** column is affected, with
  // a count of nought — a fidelity report claiming a loss that did not happen.
  // ⚠⚠ That is the same defect class as `export/scheduleXml.ts:375`'s name-column
  // miscount closed earlier today, and the comment beside this very line already
  // argues it: *"an entry that overstates is as unreliable as one that is
  // missing"*.
  //
  // ⚠⚠ **THE REASON RECORDED AGAINST THIS SURVIVOR WAS WRONG.** It said the
  // discriminating fixture needed "a sheet with no computable-but-untyped
  // column, which `createScheduleSheet` cannot make". **It is not about the
  // sheet — `toScheduleXlsx` takes `columnIds`**, and a subset holding only the
  // name column (type `text`, not a `COMPUTABLE_TYPE` at all) makes `stillText`
  // exactly nought. The claim named the wrong obstacle, and the second reading
  // is the whole point of writing reasons down at all.
  const nameOnly = new ReportBuilder("Workbook", "export");
  toScheduleXlsx({ sheet, result, columnIds: [sheet.columns[0].id], now: 1, report: nameOnly });
  assert.equal(
    nameOnly.build(sheet.rows.length).entries.find((e) => e.what === "Cell types and number formats"),
    undefined,
    "a loss was reported over a column selection that loses nothing",
  );

  // ⚠ The positive control: the full sheet DOES still carry text-typed
  // computable columns, so the entry must be there — otherwise this would pass
  // by the exporter having stopped reporting altogether.
  const whole = new ReportBuilder("Workbook", "export");
  toScheduleXlsx({ sheet, result, now: 1, report: whole });
  const entry = whole.build(sheet.rows.length).entries.find((e) => e.what === "Cell types and number formats");
  assert.ok(entry, "the whole sheet stopped reporting its still-text columns");
  assert.ok(entry.count > 0, "the entry is there with a count of nought");
});
