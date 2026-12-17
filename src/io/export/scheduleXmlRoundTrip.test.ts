/**
 * The Schedule XML export, tested against the IMPORTER rather than against a
 * fixture of its own output.
 *
 * ⚠⚠ **A fixture written by the same person who wrote the exporter proves only
 * that the code does what they expected**, which is the shape this repo calls a
 * test that is true in both states. The importer was written first, from the
 * format, and encodes three traps nobody can derive from first principles —
 * duration in hours, lag in tenths of a minute, non-alphabetical link codes. So
 * the exporter is checked by ROUND TRIP: export a known sheet, import what came
 * out, and compare against what went in.
 *
 * ⚠ Each inverse is ALSO checked directly, because a round trip can pass with
 * both halves wrong in the same direction — a duration written in days and read
 * back as days is self-consistent and catastrophic the moment a desktop
 * scheduler opens it. The direct checks pin each encoding against the format; the round trip
 * pins the two halves against each other. **Neither alone is enough.**
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "@xmldom/xmldom";
import {
  CONSTRAINTS,
  LINK_TYPES,
  importScheduleXml,
  lagToDays,
  parseIsoDurationHours,
} from "../import/scheduleXml";
import { daysToLinkLag, hoursToIsoDuration, toScheduleXml, xmlEscape } from "./scheduleXml";
import { ReportBuilder } from "../fidelity";
import { createColumn, createRow, createScheduleSheet, demoSheet } from "../../model/factory";
import { orderBetween } from "../../model/order";
import { encodeLink, readLinks } from "../../model/predecessorCell";
import { scheduleSheet } from "../../engine/bridge";
import { childrenOf, depthOf } from "../../model/row";
import type { Row, ScheduleSystemColumn, Sheet } from "../../model";

const parser = (s: string) => new DOMParser().parseFromString(s, "text/xml") as unknown as Document;

/* ── the encodings, each pinned against the format itself ─────────────────── */

test("⚠ duration: hours out is the exact inverse of hours in", () => {
  // ⚠ The literal on the left is the FORMAT's, not ours — 40 working hours is
  // five 8-hour days, and `PT40H0M0S` is what the format writes for it.
  assert.equal(hoursToIsoDuration(40), "PT40H0M0S");
  assert.equal(parseIsoDurationHours("PT40H0M0S"), 40);

  for (const hours of [0, 1, 4, 8, 16, 40, 160, 0.5, 2.25]) {
    assert.equal(parseIsoDurationHours(hoursToIsoDuration(hours)), hours, `hours=${hours}`);
  }
});

test("⚠⚠ duration: a HALF day survives, because whole-hour rounding would move it", () => {
  // 0.5d on an 8-hour calendar is 4 hours, not 5 and not 0.
  assert.equal(hoursToIsoDuration(0.5 * 8), "PT4H0M0S");
  assert.equal(parseIsoDurationHours("PT4H0M0S")! / 8, 0.5);
});

test("⚠⚠ lag: tenths of a minute, and a two-day lag really is 9600", () => {
  // ⚠ 9600 is the importer's own documented example, restated here from the
  // FORMAT's side so both halves are pinned to the same external fact.
  assert.equal(daysToLinkLag(2, 8), 9600);
  assert.equal(lagToDays(String(9600), 8), 2);

  for (const days of [0, 1, 2, 5, -1, -3, 0.5]) {
    assert.equal(lagToDays(String(daysToLinkLag(days, 8)), 8), days, `days=${days}`);
  }
});

test("⚠ the two code tables invert TOTALLY, so neither half can grow alone", () => {
  // Every link code round-trips. If someone adds a fifth relationship type to
  // the importer and not to the exporter's inversion, this fails by name.
  for (const [code, type] of Object.entries(LINK_TYPES)) {
    const xml = exportOf(twoTasksLinkedBy(type));
    assert.match(xml, new RegExp(`<Type>${code}</Type>`), `link type ${type} → code ${code}`);
  }

  // ⚠ Schedule XML's `0` is As Soon As Possible, which is OUR DEFAULT — it maps to null
  // and must NOT be written back, or every unconstrained row exports constrained.
  assert.equal(CONSTRAINTS["0"], null);
  const plain = exportOf(sampleSheet());
  const asapRows = (plain.match(/<ConstraintType>0<\/ConstraintType>/g) ?? []).length;
  assert.equal(asapRows, 0, "As Soon As Possible must never be written as a constraint");
});

test("xmlEscape covers the four characters that break XML", () => {
  assert.equal(xmlEscape(`Fit & finish <"phase 2">`), "Fit &amp; finish &lt;&quot;phase 2&quot;&gt;");
});

/* ── the round trip ───────────────────────────────────────────────────────── */

const sysId = (sheet: Sheet, s: ScheduleSystemColumn) =>
  sheet.columns.find((c) => c.system === s)!.id;

/**
 * A small but real programme: a summary with children, a link with a lag, a
 * non-FS link, a constraint, a milestone, a percent complete and a name that
 * needs escaping.
 */
function sampleSheet(): Sheet {
  const sheet = createScheduleSheet("Ground floor");
  const nameId = sheet.columns[0].id;
  const dur = sysId(sheet, "duration");
  const pred = sysId(sheet, "predecessors");
  const con = sysId(sheet, "constraint");
  const conDate = sysId(sheet, "constraintDate");
  const pct = sysId(sheet, "percentCompleteDuration");
  const notesCol = createColumn("Notes", "text", { width: 200 });

  const rows: Row[] = [];
  let order: string | null = null;
  const add = (cells: Record<string, unknown>) => {
    order = orderBetween(order, null);
    const r = createRow(cells, null, order);
    rows.push(r);
    return r;
  };

  const summary = add({ [nameId]: "Substructure & piling" });
  // ⚠ Authored percent is 0–1 here and 0–100 in the file — the two-scale trap.
  const excavate = add({ [nameId]: "Excavate", [dur]: "5d", [pct]: 0.6 });
  const blinding = add({
    [nameId]: 'Blinding <"lean mix">',
    [dur]: "2d",
    [pred]: [encodeLink({ from: String(excavate.id), type: "FS", lagDays: 2 })],
    [notesCol.id]: "Cure before rebar",
  });
  const rebar = add({
    [nameId]: "Rebar",
    [dur]: "6d",
    [pred]: [encodeLink({ from: String(blinding.id), type: "SS", lagDays: 0 })],
    [con]: "startNoEarlierThan",
    [conDate]: "2026-02-02",
  });
  const done = add({ [nameId]: "Slab complete", [dur]: "0d" });

  for (const r of [excavate, blinding, rebar, done]) r.parentId = summary.id;

  return { ...sheet, columns: [...sheet.columns, notesCol], rows };
}

function twoTasksLinkedBy(type: string): Sheet {
  const sheet = createScheduleSheet("Link probe");
  const nameId = sheet.columns[0].id;
  const dur = sysId(sheet, "duration");
  const pred = sysId(sheet, "predecessors");
  let order = orderBetween(null, null);
  const a = createRow({ [nameId]: "A", [dur]: "2d" }, null, order);
  order = orderBetween(order, null);
  const b = createRow(
    {
      [nameId]: "B",
      [dur]: "2d",
      [pred]: [encodeLink({ from: String(a.id), type: type as "FS", lagDays: 0 })],
    },
    null,
    order,
  );
  return { ...sheet, rows: [a, b] };
}

function exportOf(sheet: Sheet, report?: ReportBuilder): string {
  return toScheduleXml({
    sheet,
    result: scheduleSheet(sheet),
    now: Date.UTC(2026, 7, 30, 12, 0, 0),
    report,
  });
}

test("⚠⚠ ROUND TRIP — names, hierarchy, durations, logic and lag all return", () => {
  const before = sampleSheet();
  const xml = exportOf(before);
  const { sheet: after } = importScheduleXml(xml, { parser });

  const nameOf = (s: Sheet, r: Row) => String(r.cells[s.columns[0].id] ?? "");
  assert.deepEqual(
    after.rows.map((r) => nameOf(after, r)),
    before.rows.map((r) => nameOf(before, r)),
    "every task name returns, escaping included",
  );

  // Hierarchy travels as OutlineLevel and comes back as parentId.
  assert.deepEqual(
    after.rows.map((r) => depthOf(after.rows, r.id)),
    before.rows.map((r) => depthOf(before.rows, r.id)),
    "the summary is still a summary and its children are still under it",
  );
  assert.equal(childrenOf(after.rows, after.rows[0].id).length, 4);

  // Durations, on the LEAVES — a summary's duration is a span the engine
  // recomputes, so it is not an authored value to compare.
  const durBefore = sysId(before, "duration");
  const durAfter = sysId(after, "duration");
  for (const i of [1, 2, 3, 4]) {
    assert.equal(
      String(after.rows[i].cells[durAfter]),
      String(before.rows[i].cells[durBefore]),
      `duration of row ${i}`,
    );
  }

  // Logic: type AND lag, resolved back onto the right predecessor row.
  const predAfter = sysId(after, "predecessors");
  const blinding = readLinks(after.rows[2].cells[predAfter]);
  assert.equal(blinding.length, 1);
  assert.equal(blinding[0].type, "FS");
  assert.equal(blinding[0].lagDays, 2, "the 9600 came back as two days");
  assert.equal(blinding[0].from, after.rows[1].id, "and points at Excavate, not at a stale id");

  const rebar = readLinks(after.rows[3].cells[predAfter]);
  assert.equal(rebar[0].type, "SS", "a non-FS link keeps its type through code 3");

  // The constraint and its date.
  assert.equal(after.rows[3].cells[sysId(after, "constraint")], "startNoEarlierThan");
  assert.equal(after.rows[3].cells[sysId(after, "constraintDate")], "2026-02-02");

  // ⚠ Percent: authored 0.6 → written 60 → read back 0.6. Both scales exercised.
  assert.equal(after.rows[1].cells[sysId(after, "percentCompleteDuration")], 0.6);

  // Notes returns to a Notes column.
  const notesAfter = after.columns.find((c) => !c.system && c.name === "Notes")!;
  assert.equal(after.rows[2].cells[notesAfter.id], "Cure before rebar");
});

test("⚠⚠ the round trip would CATCH a lag written in the wrong unit", () => {
  /**
   * The break-test. Without it, "the round trip passes" says nothing about
   * whether the file is correct — two halves agreeing on days would pass just as
   * happily, and a desktop scheduler would read a two-day lag as two tenths of a minute.
   */
  const before = sampleSheet();
  const xml = exportOf(before);
  const wrong = xml.replace("<LinkLag>9600</LinkLag>", "<LinkLag>2</LinkLag>");
  assert.notEqual(wrong, xml, "the mutation must actually apply");

  const { sheet: after } = importScheduleXml(wrong, { parser });
  const links = readLinks(after.rows[2].cells[sysId(after, "predecessors")]);
  assert.notEqual(links[0].lagDays, 2, "a lag of 2 tenths-of-a-minute is not two days");
});

/**
 * ⚠⚠ **EVERY FIXTURE IN THIS FILE GIVES A ROW AT MOST ONE PREDECESSOR** — the
 * round trip above even asserts `blinding.length === 1` — so nothing here has
 * ever seen logic arriving from two places at once. **Fan-in is the ordinary
 * case in a real programme**, and "only the first link survived" produces a
 * schedule that reschedules cleanly and is simply wrong: a shorter logic list
 * reads as a valid file.
 *
 * ⚠ **A LEAD travels here too.** `daysToLinkLag`/`lagToDays` are pinned against
 * negatives as an inverse PAIR above, which tests the arithmetic and not the
 * path — no negative lag had ever gone through a sheet, the write site, the
 * document and the reader.
 */
test("⛔⛔ TWO predecessors on one row both return, and one of them is a LEAD", () => {
  const sheet = createScheduleSheet("Fan-in");
  const nameId = sheet.columns[0].id;
  const dur = sysId(sheet, "duration");
  const pred = sysId(sheet, "predecessors");

  let order = orderBetween(null, null);
  const excavate = createRow({ [nameId]: "Excavate", [dur]: "5d" }, null, order);
  order = orderBetween(order, null);
  const mobilise = createRow({ [nameId]: "Mobilise", [dur]: "3d" }, null, order);
  order = orderBetween(order, null);
  const blinding = createRow(
    {
      [nameId]: "Blinding",
      [dur]: "1d",
      [pred]: [
        encodeLink({ from: String(excavate.id), type: "FS", lagDays: -1 }),
        encodeLink({ from: String(mobilise.id), type: "SS", lagDays: 2 }),
      ],
    },
    null,
    order,
  );
  const before: Sheet = { ...sheet, rows: [excavate, mobilise, blinding] };

  const xml = exportOf(before);
  // ⚠ The FORMAT's literals, not ours: on an 8-hour day a one-day LEAD is
  // -4800 tenths of a minute and two days is 9600. A sign dropped in
  // conversion moves the programme the other way and stays valid.
  assert.match(xml, /<LinkLag>-4800<\/LinkLag>/, "the lead was not written as a negative lag");
  assert.match(xml, /<LinkLag>9600<\/LinkLag>/);

  const { sheet: after } = importScheduleXml(xml, { parser });
  const links = readLinks(after.rows[2].cells[sysId(after, "predecessors")]);
  assert.equal(links.length, 2, "a row with two predecessors came back with a shorter logic list");

  const byType = new Map(links.map((l) => [l.type, l]));
  assert.equal(byType.get("FS")?.lagDays, -1, "the lead lost its sign or its size");
  assert.equal(byType.get("SS")?.lagDays, 2);
  // ⚠ And each is resolved onto the RIGHT row — two links that both came back
  // pointing at the same predecessor would satisfy every count above.
  assert.equal(byType.get("FS")?.from, after.rows[0].id, "the FS link does not point at Excavate");
  assert.equal(byType.get("SS")?.from, after.rows[1].id, "the SS link does not point at Mobilise");
});

test("⚠⚠ a SUMMARY writes no <Duration> — a calendar span is not working time", () => {
  /**
   * The regression this file could not have caught on its own. The round trip
   * above compares durations on the LEAVES, because a summary's is derived — so
   * the export wrote the engine's CALENDAR span into a field that means WORKING
   * time and every assertion here stayed green. It was found by reading the
   * artefact.
   *
   * ⚠ The check is on the SPAN being absent, not on the number being right:
   * there is no correct number to write, which is the whole point.
   */
  const before = sampleSheet();
  const xml = exportOf(before);

  const tasks = xml.split("<Task>").slice(1);
  const summary = tasks.find((t) => t.includes("<Summary>1</Summary>"))!;
  const leaf = tasks.find((t) => t.includes("<Summary>0</Summary>") && t.includes("Excavate"))!;

  assert.doesNotMatch(summary, /<Duration>/, "a summary must not assert a duration it does not own");
  // ⚠ The control: a LEAF still writes one, so the assertion above is about
  // summaries and not about the exporter having quietly stopped writing durations.
  assert.match(leaf, /<Duration>PT40H0M0S<\/Duration>/, "a leaf still writes its authored duration");
});

test("⚠ an unscheduled sheet writes no dates rather than inventing them", () => {
  const sheet = sampleSheet();
  const report = new ReportBuilder("Schedule XML", "export");
  const xml = toScheduleXml({ sheet, result: null, now: 0, report });

  assert.doesNotMatch(xml, /<Start>/, "no start is written without a schedule");
  assert.doesNotMatch(xml, /<Finish>/, "no finish is written without a schedule");
  const built = report.build(sheet.rows.length);
  assert.ok(
    built.entries.some((e) => e.level === "approximated" && e.what === "dates"),
    "and the report says so rather than leaving the reader to notice",
  );
});

test("⚠ the fidelity report names what this format is not carrying", () => {
  const report = new ReportBuilder("Schedule XML", "export");
  const sheet = sampleSheet();
  exportOf(sheet, report);
  const built = report.build(sheet.rows.length);

  assert.equal(built.direction, "export");
  const carried = built.entries.filter((e) => e.level === "carried").map((e) => e.what);
  assert.ok(carried.includes("task"));
  assert.ok(carried.includes("relationship"));
  assert.ok(carried.includes("constraint"));
  assert.ok(carried.includes("notes"));

  // Calendars are APPROXIMATED — nothing is lost from the file, but every task
  // lands on the reader's default day.
  assert.ok(built.entries.some((e) => e.level === "approximated" && e.what === "calendar"));
});

test("⚠ a predecessor pointing outside the sheet is dropped BY NAME, not silently", () => {
  const sheet = sampleSheet();
  const pred = sysId(sheet, "predecessors");
  const rows = sheet.rows.map((r, i) =>
    i === 2 ? { ...r, cells: { ...r.cells, [pred]: [encodeLink({ from: "no-such-row", type: "FS", lagDays: 0 })] } } : r,
  );
  const report = new ReportBuilder("Schedule XML", "export");
  exportOf({ ...sheet, rows }, report);
  const built = report.build(rows.length);

  assert.ok(
    built.entries.some((e) => e.level === "dropped" && e.what === "relationship"),
    "the reader is told a link did not travel",
  );
});

/**
 * ⚠⚠ **THE ROUND TRIP ABOVE WOULD HAVE CAUGHT THIS, AND ITS FIXTURE NEVER
 * OFFERED IT THE CHANCE.** `sampleSheet()` has no elapsed duration, so the
 * string comparison on rows 1–4 never saw `7ed` become `7d`. The defect shipped
 * for a day and was found by reading the XER artefact — a different exporter,
 * the same mistake, noticed only because it was fresh there.
 *
 * ⛔ **These pin the LOSS rather than assert it away.** Elapsed time does not
 * survive Schedule XML in either direction — `<Duration>` is working time and the
 * importer writes `${days}d` unconditionally — so the contract is that the loss
 * is DECLARED, not that it does not happen.
 */
test("⛔⛔ an ELAPSED duration is REPORTED, because <Duration> means WORKING time", () => {
  const sheet = sampleSheet();
  const dur = sysId(sheet, "duration");
  // Row 4 is a leaf with an authored duration; make it elapsed.
  sheet.rows[4].cells[dur] = "7ed";

  const report = new ReportBuilder("Schedule XML", "export");
  toScheduleXml({ sheet, result: scheduleSheet(sheet), now: 0, report });
  const built = JSON.stringify(report.build(sheet.rows.length)).toLowerCase();

  assert.ok(
    built.includes("elapsed"),
    "an elapsed duration was written as working time and never declared — the defect this test exists for",
  );
});

test("⚠⚠ and the loss itself is pinned: 7ed returns as 7d, numerically equal and NOT the same", () => {
  const before = sampleSheet();
  const dur = sysId(before, "duration");
  before.rows[4].cells[dur] = "7ed";

  const { sheet: after } = importScheduleXml(exportOf(before), { parser });
  const durAfter = sysId(after, "duration");

  // ⚠⚠ **This is why a numeric comparison would pass in both states.** Seven
  // elapsed days and seven working days are both "7" once the hours are
  // divided back out; only the UNIT differs, and the unit is the whole meaning.
  assert.equal(String(after.rows[4].cells[durAfter]), "7d");
  assert.notEqual(String(after.rows[4].cells[durAfter]), "7ed");
});

/* ── found by mutation, 2026-09-01 ─────────────────────────────────────────
 *
 * ⚠⚠ **THIS EXPORTER HAD NEVER BEEN MUTATED.** The sweep that finally reached it
 * left 18 survivors of 41 across this file and `xer.ts` — the worst rate in the
 * tree. ⚠ The round trip above is real and catches the three ENCODINGS it was
 * built for; what it cannot catch is a field it does not read back, and MS
 * Project is not our importer. **Several of these are exactly that gap.**
 */

test("⚠⚠ a non-finite duration becomes zero, not `PTNaNH`", () => {
  // ⚠ The mutant: `Number.isFinite(hours) && hours > 0` → `||`. With `||`,
  // `Infinity > 0` is true and the guard passes the very value it exists to
  // stop, so `Math.floor(Infinity)` reaches the string.
  //
  // ⚠⚠ **The guard was UNREACHABLE through the exporter**, which is why nothing
  // caught it — and the function is exported, so it can be asked directly rather
  // than through a sheet contrived to produce infinity. A defensive guard that
  // no test can reach is a guard nobody knows is broken.
  assert.equal(hoursToIsoDuration(Number.POSITIVE_INFINITY), "PT0H0M0S");
  assert.equal(hoursToIsoDuration(Number.NaN), "PT0H0M0S");
  assert.equal(hoursToIsoDuration(-5), "PT0H0M0S", "a negative duration is not a duration");
  assert.equal(hoursToIsoDuration(0), "PT0H0M0S");
  // ⚠ `hours > 0` vs `hours >= 0` at this site is EQUIVALENT and is recorded as
  // such: at exactly 0 both branches yield 0. Do not write a test for it.
});

test("⚠⚠ task numbering starts at ONE — zero belongs to the project summary", () => {
  // ⚠ The mutant: `uidOf.set(String(row.id), i + 1)` → `i + 2`. It survives the
  // round trip because our importer resolves `PredecessorUID` through whatever
  // the file says, so a wholly shifted sequence is self-consistent.
  //
  // ⚠⚠ **But `<ID>` is what a desktop scheduler SHOWS as the row number**, and UID 0 is
  // reserved for the project summary task. A file numbered from 2 opens with the
  // task list starting at 2 and a gap where row 1 should be. **The round trip
  // cannot see it; the format says it.**
  const xml = exportOf(sampleSheet());
  const doc = parser(xml);
  const uids = [...doc.getElementsByTagName("Task")].map((t) =>
    Number(t.getElementsByTagName("UID")[0]?.textContent),
  );
  assert.ok(uids.length > 1, "fewer than two tasks — this guard measures nothing");
  assert.equal(Math.min(...uids), 1, "task numbering does not start at 1");
  // ⚠ And contiguous, so a gap anywhere fails rather than only a shifted start.
  assert.deepEqual(uids, uids.map((_, i) => i + 1), "the UID sequence has a gap");
});

test("⚠⚠ a TOP-LEVEL row is OutlineLevel 1, which is what makes the outline absolute", () => {
  // ⚠ The mutant: `depthOf(...) + 1` → `+ 2`. Every row claims to be one level
  // deeper and no row is at level 1.
  //
  // ⚠⚠ **THIS IS THE CSV OUTLINE-DEPTH ARGUMENT, AND IT COMES OUT THE OTHER
  // WAY.** That one was proven EQUIVALENT because only RELATIVE depth builds the
  // parent chain — a row's parent is the nearest preceding row of smaller depth,
  // so shifting every level leaves the hierarchy identical. Our importer works
  // that way too, which is why the round trip stayed green. **The schedulers that
  // read the file do not: `OutlineLevel` is absolute, and 1 is top.** The reader is the
  // difference, and a round trip can only ever test the reader we wrote.
  const sheet = sampleSheet();
  const xml = exportOf(sheet);
  const doc = parser(xml);
  const levels = [...doc.getElementsByTagName("Task")].map((t) =>
    Number(t.getElementsByTagName("OutlineLevel")[0]?.textContent),
  );
  assert.ok(levels.length > 0, "no tasks were written");
  assert.equal(Math.min(...levels), 1, "no row is at outline level 1 — the whole outline is shifted");
  assert.ok(Math.max(...levels) > 1, "the fixture is flat, so a shift would be invisible here");
});

test("⚠⚠ an AUTHORED percent survives when there is no schedule to override it", () => {
  // ⚠ The mutant: `authored !== undefined` → `=== undefined`, which drops the
  // authored value and writes 0. It survives every test above because they all
  // export a SCHEDULED sheet, where `task.percentCompleteDuration` wins and the
  // authored branch is never entered.
  //
  // ⚠ The fixture has to be unscheduled AND carry a percent, and none was.
  const sheet = sampleSheet();
  const report = new ReportBuilder("Schedule XML", "export");
  const xml = toScheduleXml({ sheet, result: null, now: 0, report });
  const doc = parser(xml);
  const named = (name: string) =>
    [...doc.getElementsByTagName("Task")].find(
      (t) => t.getElementsByTagName("Name")[0]?.textContent === name,
    );

  // ⚠ 0.6 authored is 60 in the file — §4.7's two-scale trap, pinned here from
  // the branch the round trip never reaches.
  const excavate = named("Excavate");
  assert.ok(excavate, "Excavate is not in the file");
  assert.equal(excavate.getElementsByTagName("PercentComplete")[0]?.textContent, "60");
  // ⚠ And a row with no authored percent stays 0, so this is not just "some
  // number reached the field".
  const rebar = named("Rebar");
  assert.ok(rebar, "Rebar is not in the file");
  assert.equal(rebar.getElementsByTagName("PercentComplete")[0]?.textContent, "0");
});

test("⚠⚠ <Manual> marks the MANUAL rows, and only those", () => {
  // ⚠ The mutant: `str(row, schedulingId) === "manual"` → `!==`, which flips the
  // flag onto every automatically-scheduled row and off the manual one. Nothing
  // in this file had ever set the scheduling column, so both readings produced
  // the same file: `undefined !== "manual"` on every row is as invisible as
  // `undefined === "manual"` on every row when there are no manual rows at all.
  const base = sampleSheet();
  const sched = sysId(base, "scheduling");
  const nameId = base.columns[0].id;
  const rows = base.rows.map((r) =>
    r.cells[nameId] === "Rebar" ? { ...r, cells: { ...r.cells, [sched]: "manual" } } : r,
  );
  const doc = parser(exportOf({ ...base, rows }));
  const manual = [...doc.getElementsByTagName("Task")]
    .filter((t) => t.getElementsByTagName("Manual")[0]?.textContent === "1")
    .map((t) => t.getElementsByTagName("Name")[0]?.textContent);

  assert.deepEqual(manual, ["Rebar"], "the manual flag is not on exactly the manual row");
});

test("⚠⚠ the report counts the custom columns it DROPS — and Notes is carried, not dropped", () => {
  // ⚠ Two mutants at one line, both surviving: `c.name !== "Notes"` → `===`
  // counts only the Notes column, and `!c.system &&` → `||` counts every system
  // column too. Neither was visible because the fixture's ONLY non-system column
  // is Notes, so the true count is 0 and "no entry" looked the same either way.
  //
  // ⚠⚠ **The fixture is the gap, again.** The discriminating sheet is one with a
  // custom column that is NOT Notes, and none existed.
  const withNotesOnly = new ReportBuilder("Schedule XML", "export");
  const base = sampleSheet();
  exportOf(base, withNotesOnly);
  const notesEntries = withNotesOnly.build(base.rows.length).entries.filter((e) => e.what === "custom column");
  assert.deepEqual(notesEntries, [], "Notes was reported as dropped, and it is carried into <Notes>");

  const extra = createColumn("Cost code", "text", { width: 120 });
  const sheet = { ...base, columns: [...base.columns, extra] };
  const report = new ReportBuilder("Schedule XML", "export");
  exportOf(sheet, report);
  const entry = report.build(sheet.rows.length).entries.find((e) => e.what === "custom column");
  assert.ok(entry, "a genuinely custom column was not reported as dropped");
  // ⚠ The COUNT, not merely the presence — the `||` mutant reports an entry too,
  // and reports every system column in it.
  assert.equal(entry.count, 1, "the dropped-column count does not match the one custom column");
});

test("⚠⚠ a row whose assignment list is EMPTY is not counted as resourced", () => {
  // ⚠ The mutant: `filter((a) => a.length > 0)` → `>= 0`, which counts every key
  // in the map including the empty ones — so the report claims resources were
  // dropped from rows that never had any.
  //
  // ⚠⚠ **An empty assignments MAP makes both readings agree**, which is why this
  // survived. The discriminating fixture is a row whose assignment list is
  // present and EMPTY — exactly what removing a row's last assignment leaves
  // behind, so it is the normal state rather than a contrived one.
  const base = sampleSheet();
  const [first, second] = base.rows;
  const sheet = {
    ...base,
    assignments: { [String(first.id)]: [], [String(second.id)]: [] },
  };
  const report = new ReportBuilder("Schedule XML", "export");
  exportOf(sheet, report);
  const entry = report.build(sheet.rows.length).entries.find((e) => e.what === "resource assignment");
  assert.equal(entry, undefined, "rows with no assignments were reported as losing assignments");
});

/* ── the whole document, byte for byte ─────────────────────────────────────── */

/**
 * ⛔⛔ **NOTHING PINNED THE EMITTED DOCUMENT UNTIL 2026-09-09**, and `tools/formatter-audit.mjs`
 * is what found it: `toScheduleXml` was one of 18 exported string-returning functions asserted
 * only LOOSELY. Every other test in this file PARSES the output and interrogates an element, so the
 * ELEMENTS are policed and **the DOCUMENT is not** — a loose assertion passes while the bytes
 * around it drift.
 *
 * ⚠⚠ **A round trip does not cover this either, and that is the subtle part.** The tests above
 * export and re-import, so anything BOTH halves agree about survives unnoticed — a changed
 * attribute order, a dropped element our own reader ignores, a namespace edit. **Schedule XML is read
 * by desktop schedulers, not by us**; what our importer tolerates is not what matters.
 *
 * ▶ Determinism is asserted below in its own right, because the golden is worthless without it,
 * and `now` is injected here precisely so the document can be pinned at all.
 *
 * ⛔ **What this does NOT prove: that a desktop scheduler opens the file.** A green golden means
 * *"unchanged"*, never *"correct"*.
 */
/** The clock the golden was taken at. Injected, never read from the wall. */
const GOLDEN_NOW = Date.parse("2026-08-31T12:00:00Z");

const DEMO_SCHEDULE_XML = [
  "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>",
  "<Project xmlns=\"http://schemas.microsoft.com/project\">",
  "  <Name>Ground floor — worked example</Name>",
  "  <Title>Ground floor — worked example</Title>",
  "  <CreationDate>2026-08-31T12:00:00</CreationDate>",
  "  <HoursPerDay>8</HoursPerDay>",
  "  <ScheduleFromStart>1</ScheduleFromStart>",
  "  <Tasks>",
  "    <Task>",
  "      <UID>1</UID>",
  "      <ID>1</ID>",
  "      <Name>Substructure</Name>",
  "      <OutlineLevel>1</OutlineLevel>",
  "      <Summary>1</Summary>",
  "      <Milestone>0</Milestone>",
  "      <Start>2026-01-05T08:00:00</Start>",
  "      <Finish>2026-02-03T17:00:00</Finish>",
  "      <PercentComplete>0</PercentComplete>",
  "    </Task>",
  "    <Task>",
  "      <UID>2</UID>",
  "      <ID>2</ID>",
  "      <Name>Excavate</Name>",
  "      <OutlineLevel>2</OutlineLevel>",
  "      <Summary>0</Summary>",
  "      <Duration>PT40H0M0S</Duration>",
  "      <Milestone>0</Milestone>",
  "      <Start>2026-01-05T08:00:00</Start>",
  "      <Finish>2026-01-09T17:00:00</Finish>",
  "      <PercentComplete>0</PercentComplete>",
  "    </Task>",
  "    <Task>",
  "      <UID>3</UID>",
  "      <ID>3</ID>",
  "      <Name>Blinding</Name>",
  "      <OutlineLevel>2</OutlineLevel>",
  "      <Summary>0</Summary>",
  "      <Duration>PT16H0M0S</Duration>",
  "      <Milestone>0</Milestone>",
  "      <Start>2026-01-12T08:00:00</Start>",
  "      <Finish>2026-01-13T17:00:00</Finish>",
  "      <PercentComplete>0</PercentComplete>",
  "      <PredecessorLink>",
  "        <PredecessorUID>2</PredecessorUID>",
  "        <Type>1</Type>",
  "        <LinkLag>0</LinkLag>",
  "        <LagFormat>7</LagFormat>",
  "      </PredecessorLink>",
  "    </Task>",
  "    <Task>",
  "      <UID>4</UID>",
  "      <ID>4</ID>",
  "      <Name>Rebar and formwork</Name>",
  "      <OutlineLevel>2</OutlineLevel>",
  "      <Summary>0</Summary>",
  "      <Duration>PT48H0M0S</Duration>",
  "      <Milestone>0</Milestone>",
  "      <Start>2026-01-14T08:00:00</Start>",
  "      <Finish>2026-01-21T17:00:00</Finish>",
  "      <PercentComplete>0</PercentComplete>",
  "      <PredecessorLink>",
  "        <PredecessorUID>3</PredecessorUID>",
  "        <Type>1</Type>",
  "        <LinkLag>0</LinkLag>",
  "        <LagFormat>7</LagFormat>",
  "      </PredecessorLink>",
  "    </Task>",
  "    <Task>",
  "      <UID>5</UID>",
  "      <ID>5</ID>",
  "      <Name>Pour slab</Name>",
  "      <OutlineLevel>2</OutlineLevel>",
  "      <Summary>0</Summary>",
  "      <Duration>PT8H0M0S</Duration>",
  "      <Milestone>0</Milestone>",
  "      <Start>2026-01-22T08:00:00</Start>",
  "      <Finish>2026-01-22T17:00:00</Finish>",
  "      <PercentComplete>0</PercentComplete>",
  "      <PredecessorLink>",
  "        <PredecessorUID>4</PredecessorUID>",
  "        <Type>1</Type>",
  "        <LinkLag>0</LinkLag>",
  "        <LagFormat>7</LagFormat>",
  "      </PredecessorLink>",
  "    </Task>",
  "    <Task>",
  "      <UID>6</UID>",
  "      <ID>6</ID>",
  "      <Name>Cure</Name>",
  "      <OutlineLevel>2</OutlineLevel>",
  "      <Summary>0</Summary>",
  "      <Duration>PT56H0M0S</Duration>",
  "      <Milestone>0</Milestone>",
  "      <Start>2026-01-23T08:00:00</Start>",
  "      <Finish>2026-01-29T17:00:00</Finish>",
  "      <PercentComplete>0</PercentComplete>",
  "      <PredecessorLink>",
  "        <PredecessorUID>5</PredecessorUID>",
  "        <Type>1</Type>",
  "        <LinkLag>0</LinkLag>",
  "        <LagFormat>7</LagFormat>",
  "      </PredecessorLink>",
  "    </Task>",
  "    <Task>",
  "      <UID>7</UID>",
  "      <ID>7</ID>",
  "      <Name>Strip formwork</Name>",
  "      <OutlineLevel>2</OutlineLevel>",
  "      <Summary>0</Summary>",
  "      <Duration>PT16H0M0S</Duration>",
  "      <Milestone>0</Milestone>",
  "      <Start>2026-01-30T08:00:00</Start>",
  "      <Finish>2026-02-02T17:00:00</Finish>",
  "      <PercentComplete>0</PercentComplete>",
  "      <PredecessorLink>",
  "        <PredecessorUID>6</PredecessorUID>",
  "        <Type>1</Type>",
  "        <LinkLag>0</LinkLag>",
  "        <LagFormat>7</LagFormat>",
  "      </PredecessorLink>",
  "    </Task>",
  "    <Task>",
  "      <UID>8</UID>",
  "      <ID>8</ID>",
  "      <Name>Substructure complete</Name>",
  "      <OutlineLevel>2</OutlineLevel>",
  "      <Summary>0</Summary>",
  "      <Duration>PT0H0M0S</Duration>",
  "      <Milestone>1</Milestone>",
  "      <Start>2026-02-03T08:00:00</Start>",
  "      <Finish>2026-02-03T17:00:00</Finish>",
  "      <PercentComplete>0</PercentComplete>",
  "      <PredecessorLink>",
  "        <PredecessorUID>7</PredecessorUID>",
  "        <Type>1</Type>",
  "        <LinkLag>0</LinkLag>",
  "        <LagFormat>7</LagFormat>",
  "      </PredecessorLink>",
  "    </Task>",
  "  </Tasks>",
  "</Project>",
  "",
].join("\n");

test("⛔⛔ the exported Schedule XML is byte-for-byte what it was — the WHOLE document", () => {
  const sheet = demoSheet();
  assert.equal(
    toScheduleXml({ sheet, result: scheduleSheet(sheet), now: GOLDEN_NOW }),
    DEMO_SCHEDULE_XML,
    "the exported Schedule XML changed. Read the diff: if it was deliberate, regenerate this " +
      "golden; if not, this is a silent drift in a document read by desktop schedulers.",
  );
});

test("⚠ the Schedule XML export is DETERMINISTIC — the golden above is worthless if it is not", () => {
  // ⚠⚠ Two independently BUILT sheets, not one exported twice: a shared sheet would hide an id
  // minted per construction, which is the only thing that could make this fail.
  const a = (() => { const s = demoSheet(); return toScheduleXml({ sheet: s, result: scheduleSheet(s), now: GOLDEN_NOW }); })();
  const b = (() => { const s = demoSheet(); return toScheduleXml({ sheet: s, result: scheduleSheet(s), now: GOLDEN_NOW }); })();
  assert.equal(a, b, "two exports of the same programme differ — something time- or identity-varying leaks in");

  // ⛔ KNOWN NEGATIVE: a comparison that cannot fail proves nothing. Move the clock; the bytes must move.
  const s = demoSheet();
  const later = toScheduleXml({ sheet: s, result: scheduleSheet(s), now: GOLDEN_NOW + 86_400_000 });
  assert.notEqual(a, later, "the export ignored its injected clock — then the equality above is vacuous");
});

test("non-8h (10h/day) Schedule XML round-trips duration, FF/SF lag, and custom 4-day calendar", () => {
  const base = createScheduleSheet("Ten Hour Site");
  const nameId = base.columns[0].id;
  const dur = sysId(base, "duration");
  const pred = sysId(base, "predecessors");

  let order = orderBetween(null, null);
  const t1 = createRow({ [nameId]: "Drill Piers", [dur]: "3d" }, null, order);
  order = orderBetween(order, null);
  const t2 = createRow(
    {
      [nameId]: "Cap Beams",
      [dur]: "2d",
      [pred]: [encodeLink({ from: String(t1.id), type: "FF", lagDays: 1 })],
    },
    null,
    order,
  );
  order = orderBetween(order, null);
  const t3 = createRow(
    {
      [nameId]: "Handover Gate",
      [dur]: "0d",
      [pred]: [encodeLink({ from: String(t2.id), type: "SF", lagDays: -1 })],
    },
    null,
    order,
  );

  const sheet: Sheet = {
    ...base,
    rows: [t1, t2, t3],
    schedule: {
      ...base.schedule,
      projectCalendar: {
        id: "cal_4d10h",
        name: "4-day 10h",
        workdays: ["monday", "tuesday", "wednesday", "thursday"],
        hoursPerDay: 10,
      },
    },
  };
  const xml = toScheduleXml({
    sheet,
    result: scheduleSheet(sheet),
    now: GOLDEN_NOW,
    hoursPerDay: 10,
  });
  assert.match(xml, /<HoursPerDay>10<\/HoursPerDay>/);
  assert.match(xml, /<Duration>PT30H0M0S<\/Duration>/);

  const { sheet: round } = importScheduleXml(xml, { parser });
  const rDur = sysId(round, "duration");
  const rPred = sysId(round, "predecessors");
  assert.equal(round.rows[0]!.cells[rDur], "3d");
  assert.equal(round.rows[1]!.cells[rDur], "2d");
  assert.equal(round.rows[2]!.cells[rDur], "0d");
  assert.equal(readLinks(round.rows[1]!.cells[rPred])[0]!.type, "FF");
  assert.equal(readLinks(round.rows[1]!.cells[rPred])[0]!.lagDays, 1);
  assert.equal(readLinks(round.rows[2]!.cells[rPred])[0]!.type, "SF");
  assert.equal(readLinks(round.rows[2]!.cells[rPred])[0]!.lagDays, -1);
});
