import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "@xmldom/xmldom";
import { importScheduleXml, lagToDays, parseIsoDurationHours } from "./scheduleXml";
import { scheduleSheet } from "../../engine/bridge";
import { readLinks } from "../../model/predecessorCell";
import type { Sheet } from "../../model";
import { fileURLToPath } from "node:url";
// @ts-expect-error — untyped tool module, imported so the family's REAL list is used
import { markScanner, readMarks } from "../../../tools/trademarkSource.mjs";

const REPO = fileURLToPath(new URL("../../..", import.meta.url));

const parser = (s: string) => new DOMParser().parseFromString(s, "text/xml") as unknown as Document;

/**
 * A small but realistic export: a summary with children, all the trap
 * encodings (hour durations, tenth-of-a-minute lag, non-alphabetical link
 * types), a constraint, a milestone, a manual task, and a resource we must
 * report dropping.
 */
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Ground floor</Name>
  <StartDate>2026-01-05T08:00:00</StartDate>
  <HoursPerDay>8</HoursPerDay>
  <Calendars><Calendar><UID>1</UID><Name>Standard</Name></Calendar></Calendars>
  <Tasks>
    <Task><UID>0</UID><Name></Name><OutlineLevel>0</OutlineLevel></Task>
    <Task>
      <UID>1</UID><Name>Substructure</Name><OutlineLevel>1</OutlineLevel>
      <Summary>1</Summary><Duration>PT160H0M0S</Duration>
    </Task>
    <Task>
      <UID>2</UID><Name>Excavate</Name><OutlineLevel>2</OutlineLevel>
      <Duration>PT40H0M0S</Duration><PercentComplete>60</PercentComplete>
    </Task>
    <Task>
      <UID>3</UID><Name>Blinding</Name><OutlineLevel>2</OutlineLevel>
      <Duration>PT16H0M0S</Duration>
      <PredecessorLink>
        <PredecessorUID>2</PredecessorUID><Type>1</Type>
        <LinkLag>9600</LinkLag><LagFormat>7</LagFormat>
      </PredecessorLink>
    </Task>
    <Task>
      <UID>4</UID><Name>Rebar</Name><OutlineLevel>2</OutlineLevel>
      <Duration>PT48H0M0S</Duration>
      <ConstraintType>4</ConstraintType><ConstraintDate>2026-02-02T08:00:00</ConstraintDate>
      <PredecessorLink>
        <PredecessorUID>3</PredecessorUID><Type>3</Type><LinkLag>0</LinkLag>
      </PredecessorLink>
    </Task>
    <Task>
      <UID>5</UID><Name>Slab complete</Name><OutlineLevel>2</OutlineLevel>
      <Milestone>1</Milestone><Duration>PT0H0M0S</Duration>
      <PredecessorLink><PredecessorUID>4</PredecessorUID><Type>1</Type><LinkLag>0</LinkLag></PredecessorLink>
    </Task>
    <Task>
      <UID>6</UID><Name>Survey</Name><OutlineLevel>1</OutlineLevel>
      <Manual>1</Manual><Duration>PT8H0M0S</Duration>
      <Start>2026-01-19T08:00:00</Start><Finish>2026-01-19T17:00:00</Finish>
      <Notes>Booked with the surveyor</Notes>
    </Task>
  </Tasks>
  <Resources><Resource><UID>1</UID><Name>Excavator</Name></Resource></Resources>
</Project>`;

const imported = () => importScheduleXml(XML, { parser });
const cellOf = (sheet: ReturnType<typeof imported>["sheet"], row: number, system: string) =>
  sheet.rows[row].cells[sheet.columns.find((c) => c.system === system)!.id];
const nameOf = (sheet: ReturnType<typeof imported>["sheet"], row: number) =>
  sheet.rows[row].cells[sheet.columns[0].id];

test("ISO durations are HOURS, not days", () => {
  // PT40H0M0S is five 8-hour days. Reading 40H as 40 days is a five-fold error
  // that still produces perfectly plausible dates.
  assert.equal(parseIsoDurationHours("PT40H0M0S"), 40);
  assert.equal(parseIsoDurationHours("PT7H30M0S"), 7.5);
  assert.equal(parseIsoDurationHours("P1DT4H0M0S"), 28);
  assert.equal(parseIsoDurationHours("nonsense"), null);
});

test("LinkLag is TENTHS OF A MINUTE, whatever LagFormat claims", () => {
  // A two-day lag on an 8-hour calendar arrives as 9600. Reading 9600 as
  // anything else is catastrophic, and the file gives no hint.
  assert.equal(lagToDays("9600", 8), 2);
  assert.equal(lagToDays("4800", 8), 1);
  assert.equal(lagToDays("0", 8), 0);
  assert.equal(lagToDays(undefined, 8), 0);
  assert.equal(lagToDays("-4800", 8), -1, "leads are negative");
});

test("the project-summary row (UID 0) is not imported as a task", () => {
  const { sheet } = imported();
  assert.equal(sheet.rows.length, 6);
  assert.equal(nameOf(sheet, 0), "Substructure");
});

test("durations convert against hours-per-day", () => {
  const { sheet } = imported();
  assert.equal(cellOf(sheet, 1, "duration"), "5d", "PT40H at 8h/day");
  assert.equal(cellOf(sheet, 2, "duration"), "2d");
  assert.equal(cellOf(sheet, 4, "duration"), "0d", "a milestone");
});

test("hierarchy comes from OutlineLevel", () => {
  const { sheet } = imported();
  assert.equal(sheet.rows[0].parentId, null, "Substructure is top level");
  assert.equal(sheet.rows[1].parentId, sheet.rows[0].id, "Excavate under it");
  assert.equal(sheet.rows[4].parentId, sheet.rows[0].id);
  assert.equal(sheet.rows[5].parentId, null, "Survey is top level again");
});

test("link types map through Schedule XML's non-alphabetical codes", () => {
  const { sheet } = imported();
  const predCol = sheet.columns.find((c) => c.system === "predecessors")!;
  const blinding = readLinks(sheet.rows[2].cells[predCol.id]);
  assert.equal(blinding[0].type, "FS", "Type 1 is FS");
  assert.equal(blinding[0].lagDays, 2, "9600 tenths of a minute");
  const rebar = readLinks(sheet.rows[3].cells[predCol.id]);
  assert.equal(rebar[0].type, "SS", "Type 3 is SS, not SF");
});

test("constraints map, and a manual task keeps its dates", () => {
  const { sheet } = imported();
  assert.equal(cellOf(sheet, 3, "constraint"), "startNoEarlierThan", "Schedule XML type 4");
  assert.equal(cellOf(sheet, 3, "constraintDate"), "2026-02-02");
  assert.equal(cellOf(sheet, 5, "scheduling"), "manual");
  assert.equal(cellOf(sheet, 5, "start"), "2026-01-19");
});

test("the source scheduler's COMPUTED dates are not imported as authored values", () => {
  // A5: the engine recomputes. Importing the source scheduler's calculated Start/Finish as if
  // someone had typed them would freeze the schedule and make every subsequent
  // edit a lie.
  const { sheet } = imported();
  assert.equal(cellOf(sheet, 1, "start"), undefined, "Excavate is auto — no stored start");
  assert.equal(cellOf(sheet, 1, "finish"), undefined);
});

test("progress carries as a fraction", () => {
  const { sheet } = imported();
  assert.equal(cellOf(sheet, 1, "percentCompleteDuration"), 0.6);
});

test("what Schedule XML has and we do not is reported, not silently dropped", () => {
  const { report } = imported();
  // ⚠ Resources are READ since 0.6.5 (resource calendars) — carried, and counted.
  const resource = report.entries.find((e) => e.what === "resource");
  assert.equal(resource?.level, "carried", "resources are named");
  assert.equal(resource?.count, 1);
  const cal = report.entries.find((e) => e.what === "calendar")!;
  assert.equal(cal.level, "approximated");
  assert.match(String(cal.detail), /default 5-day calendar/);
  assert.equal(report.rows, 6);
});

test("the imported programme actually schedules", () => {
  // The point of doing Schedule XML before XLSX: this file has LOGIC, so importing it
  // exercises the engine rather than the importer.
  const { sheet } = imported();
  const result = scheduleSheet(sheet)!;
  assert.deepEqual(result.cycles, [], "no cycles");
  assert.ok(result.tasks.size > 0);

  const at = (i: number) => result.tasks.get(sheet.rows[i].id)!;
  // Excavate 5d from the project start, then a 2-day lag before Blinding.
  assert.equal(at(1).finish > at(1).start, true);
  const blinding = at(2);
  const excavate = at(1);
  assert.ok(blinding.start > excavate.finish, "FS+2d puts Blinding after Excavate");
  // Substructure derives from its children rather than its own PT160H duration.
  assert.equal(at(0).role, "summary");
  assert.equal(at(0).start, excavate.start);
});

test("a file that is not schedule XML is refused clearly", () => {
  assert.throws(
    () => importScheduleXml("<html><body>nope</body></html>", { parser }),
    /not a schedule XML file/,
  );
});

/**
 * ⚠ The importer's user-facing strings name the FORMAT, not the application
 * that originated it (2026-08-18). The refusal above and the fidelity report's
 * source name both named the originating application and both reached a user — the report
 * is shown before an import commits and is saved with the sheet.
 */
test("⚠ no user-facing string here names another company's product", () => {
  const report = importScheduleXml(
    '<Project><Tasks><Task><UID>1</UID><Name>A</Name></Task></Tasks></Project>',
    { parser },
  ).report;
  const text = JSON.stringify(report);
  // ⚠ The family's whole mark list (`tools/bundle-audit.mjs`), not three names typed here — a
  // product name in this file is what the source guard exists to keep out.
  assert.ok(
    !/\bMicrosoft\b/i.test(text) && !markScanner(readMarks(REPO)).test(text),
    `the fidelity report names a third-party product: ${text.slice(0, 200)}`,
  );
});

/* ── found by mutation, 2026-09-01 ─────────────────────────────────────── */

test("⛔⛔ AN OutlineLevel THAT JUMPS IS TOP-LEVEL, not attached to an abandoned branch", () => {
  // ⚠ The mutant: `stack.length = Math.min(stack.length, d)` → `Math.max`, the
  // SAME LINE that survived in `import/csv.ts` — the two importers carry
  // identical re-parenting code, and a fixture gap in one is a fixture gap in
  // both. The stack never truncates on a dedent, so entries from the branch just
  // left stay in it and the next row deep enough to read one is parented to a
  // node it has nothing to do with.
  //
  // ⚠⚠ **`XML` above cannot show it.** Its levels are 1, 2, 2, 2, 2, 1 — one
  // dedent and no jump — and with contiguous depths a dedent to `d` can only be
  // followed by at most `d + 1`, whose parent is assigned on the previous line
  // either way. **The discriminating file skips a level after a dedent.**
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Jumped outline</Name>
  <Tasks>
    <Task><UID>0</UID><Name></Name><OutlineLevel>0</OutlineLevel></Task>
    <Task><UID>1</UID><Name>Phase</Name><OutlineLevel>1</OutlineLevel></Task>
    <Task><UID>2</UID><Name>Groundworks</Name><OutlineLevel>2</OutlineLevel></Task>
    <Task><UID>3</UID><Name>Excavate</Name><OutlineLevel>3</OutlineLevel></Task>
    <Task><UID>4</UID><Name>Piling</Name><OutlineLevel>2</OutlineLevel></Task>
    <Task><UID>5</UID><Name>Orphan</Name><OutlineLevel>4</OutlineLevel></Task>
  </Tasks>
</Project>`;
  const { sheet } = importScheduleXml(xml, { parser });
  const byName = (n: string) => sheet.rows.find((r) => r.cells[sheet.columns[0].id] === n)!;
  const phase = byName("Phase");
  const groundworks = byName("Groundworks");
  const piling = byName("Piling");

  assert.equal(phase.parentId, null, "the phase is not top level");
  assert.equal(groundworks.parentId, phase.id, "the ordinary nesting broke");
  assert.equal(piling.parentId, phase.id, "the dedent did not return to the phase");
  // ⚠⚠ The one the mutant gets wrong: `Excavate` is still in a stale stack, so
  // `Orphan` reads it as an ancestor of a branch it never entered.
  assert.equal(byName("Orphan").parentId, null, "a row whose level skips attached to an abandoned branch");
});

/**
 * ⚠⚠ **EQUIVALENT, PROVEN BY CONTROL RATHER THAN BY READING.**
 *
 * - **`scheduleXml.ts:217`** — `d > 0 ? (stack[d - 1] ?? null) : null` → `d >= 0`. At
 *   `d === 0` the mutant reads `stack[-1]`, which is `undefined`, and `?? null`
 *   makes it the same `null` the guard returned. **A clarification, not a
 *   decision** — and the same equivalence holds at `csv.ts:291`.
 * - **`scheduleXml.ts:208`** — `Number(text(el, "OutlineLevel") ?? "1") - 1` → `- 0`.
 *   ⚠ This is `outlineDepth.test.ts`'s argument arriving in the other importer:
 *   **only RELATIVE depth builds the parent chain**, so shifting every level
 *   leaves the hierarchy identical.
 *   ⛔⛔ **But note it does NOT transfer to the EXPORT side.** `export/scheduleXml.ts`'s
 *   `OutlineLevel` is read by desktop schedulers, where the value is ABSOLUTE and 1 is
 *   top — so the same mutation is equivalent here and a defect there, and it is
 *   killed in `scheduleXmlRoundTrip.test.ts`. **A round trip can only ever test the
 *   reader we wrote.**
 */

test("⚠⚠ ABSENT is not ZERO, and an empty element must not become a cell", () => {
  // ⚠ Four mutants of one shape, all `&&` → `||`: `if (s && sysId("start"))`,
  // the same for finish and constraint date, and `if (pct > 0 && sysId(...))`.
  // ⚠⚠ **`sysId(...)` is ALWAYS truthy** — these are system columns
  // `createScheduleSheet` always makes — so `||` makes each condition
  // unconditionally true and **writes the absent value into the cell anyway**.
  //
  // ⚠ The result is a sheet where every row carries `0%` complete and a manual
  // task carries an empty start, rather than carrying nothing. **A blank cell and
  // a cell containing blank are different things** to everything downstream —
  // the grid, the engine and the next export.
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Absent values</Name>
  <Tasks>
    <Task><UID>1</UID><Name>Unprogressed</Name><OutlineLevel>1</OutlineLevel>
      <Duration>PT8H0M0S</Duration><PercentComplete>0</PercentComplete></Task>
    <Task><UID>2</UID><Name>Manual, no dates</Name><OutlineLevel>1</OutlineLevel>
      <Manual>1</Manual></Task>
  </Tasks>
</Project>`;
  const { sheet } = importScheduleXml(xml, { parser });
  // ⚠⚠ Column ids are generated PER SHEET, so this must be resolved against the
  // sheet being read. The first draft closed over one sheet's ids and looked
  // them up in another's, and the positive control below read `undefined` for a
  // percent that was there — **the control caught the test, not the code.**
  const sys = (s: Sheet, system: string) => s.columns.find((c) => c.system === system)!.id;

  assert.equal(sheet.rows[0].cells[sys(sheet, "percentCompleteDuration")], undefined, "0% was written as a cell");
  assert.equal(sheet.rows[1].cells[sys(sheet, "start")], undefined, "an absent Start became an empty cell");
  assert.equal(sheet.rows[1].cells[sys(sheet, "finish")], undefined, "an absent Finish became an empty cell");
  // ⚠ The positive control: a real percent still lands, so this is not passing
  // because the importer stopped writing percents.
  const withPct = importScheduleXml(
    xml.replace("<PercentComplete>0</PercentComplete>", "<PercentComplete>40</PercentComplete>"),
    { parser },
  ).sheet;
  assert.equal(withPct.rows[0].cells[sys(withPct, "percentCompleteDuration")], 0.4);
});

test("⚠⚠ a constraint is reported dropped only when there WAS one this format could not carry", () => {
  // ⚠ Two mutants at `} else if (ct && ct !== "0" && !mapped)`. `ct !== "0"` →
  // `===` reports the DEFAULT constraint (type 0, As Soon As Possible) as lost
  // while silently losing the real ones. The `||` form reports a dropped
  // constraint on **every task that has no ConstraintType at all**, because
  // `"" !== "0"` is true.
  //
  // ⚠⚠ Both directions matter and each needs its own row: **a report that cries
  // wolf and a report that stays silent are the same defect from opposite ends**,
  // and one fixture can only ever be on one side.
  const xml = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Constraints</Name>
  <Tasks>${body}</Tasks>
</Project>`;
  const task = (uid: number, name: string, ct?: string) =>
    `<Task><UID>${uid}</UID><Name>${name}</Name><OutlineLevel>1</OutlineLevel>` +
    (ct === undefined ? "" : `<ConstraintType>${ct}</ConstraintType>`) +
    `</Task>`;

  const none = importScheduleXml(xml(task(1, "Plain")), { parser });
  assert.equal(
    none.report.entries.find((e) => e.what === "constraint" && e.level === "dropped"),
    undefined,
    "a task with no ConstraintType reported a dropped constraint",
  );

  const asap = importScheduleXml(xml(task(1, "Asap", "0")), { parser });
  assert.equal(
    asap.report.entries.find((e) => e.what === "constraint" && e.level === "dropped"),
    undefined,
    "the DEFAULT constraint (type 0) was reported as a loss",
  );

  // ⚠ 7 is "Must Start On"'s neighbour in the format's table and is not in CONSTRAINTS;
  // if it is ever mapped, this fixture must move rather than the assertion.
  const unmapped = importScheduleXml(xml(task(1, "Odd", "9")), { parser });
  assert.ok(
    unmapped.report.entries.find((e) => e.what === "constraint" && e.level === "dropped"),
    "a constraint this format cannot carry was lost without a word",
  );
});

test("⚠⚠ a ZERO lag is not a lead", () => {
  // ⚠ The mutant: `if (lagDays < 0) leads++` → `<=`, which counts **every
  // zero-lag link** as a lead. The report then tells the reader the file is full
  // of negative lag, and its own detail says "DCMA check 2 counts these" — so
  // the number is read and acted on, not decorative.
  //
  // ⚠⚠ **MY FIRST VERSION OF THIS TEST PASSED IN BOTH STATES.** It read the
  // shared fixture, wrote `if (lead) … else assert.ok(true)`, and so asserted
  // nothing in either branch. **Its own control caught it** — the record's
  // fifth such test, and the reason a control is not a formality.
  const xml = (lag: string) => `<?xml version="1.0" encoding="UTF-8"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Lag</Name><HoursPerDay>8</HoursPerDay>
  <Tasks>
    <Task><UID>1</UID><Name>First</Name><OutlineLevel>1</OutlineLevel><Duration>PT8H0M0S</Duration></Task>
    <Task><UID>2</UID><Name>Second</Name><OutlineLevel>1</OutlineLevel><Duration>PT8H0M0S</Duration>
      <PredecessorLink><PredecessorUID>1</PredecessorUID><Type>1</Type><LinkLag>${lag}</LinkLag></PredecessorLink>
    </Task>
  </Tasks>
</Project>`;
  const leadOf = (lag: string) =>
    importScheduleXml(xml(lag), { parser }).report.entries.find((e) => e.what === "lead (negative lag)");

  assert.equal(leadOf("0"), undefined, "a zero-lag link was reported as a lead");
  assert.equal(leadOf("9600"), undefined, "a POSITIVE lag was reported as a lead");
  // ⚠ The positive control: lag is tenths of a minute, so -4800 is one 8-hour day.
  const lead = leadOf("-4800");
  assert.ok(lead, "a genuine lead stopped being reported");
  assert.equal(lead.count, 1);
});

test("⚠⚠ a mapped constraint with NO date writes no date", () => {
  // ⚠ The mutant: `if (cd && sysId("constraintDate"))` → `||`. `sysId(...)` is
  // always truthy, so the mutant writes the absent date into the cell.
  // ⚠ It needs a constraint that MAPS — the branch is inside `if (mapped)` — and
  // no `ConstraintDate` beside it. The shared fixture's only constraint carries
  // a date, so this branch had never run with `cd` empty.
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>Dateless constraint</Name>
  <Tasks>
    <Task><UID>1</UID><Name>Pinned</Name><OutlineLevel>1</OutlineLevel>
      <ConstraintType>2</ConstraintType></Task>
  </Tasks>
</Project>`;
  const { sheet } = importScheduleXml(xml, { parser });
  const id = (system: string) => sheet.columns.find((c) => c.system === system)!.id;
  assert.equal(sheet.rows[0].cells[id("constraint")], "mustStartOn", "the constraint itself was lost");
  assert.equal(sheet.rows[0].cells[id("constraintDate")], undefined, "an absent constraint date became a cell");
});
