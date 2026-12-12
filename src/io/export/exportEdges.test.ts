/**
 * The exporters' edges — line folding, column selection, outline levels, and a
 * fidelity report that must stay SILENT when there is nothing to declare.
 *
 * ⚠⚠ **Every case here was found by MUTATION on 2026-08-31.** A sweep of 35
 * single-operator changes across `csv.ts`, `xlsx.ts` and `ics.ts` left **18**
 * alive. These are the ones with a user-visible consequence.
 *
 * ⚠ The pattern is the same one the engine and the interchange formats showed
 * the same day: the fixtures exercise the ordinary path and nothing stands at
 * the boundary — the exact length, the empty count, the subset nobody selects.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { toIcs } from "./ics";
import { toScheduleCsv } from "./csv";
import { toScheduleXlsx } from "./xlsx";
import { ReportBuilder } from "../fidelity";
import { createColumn, createRow, createScheduleSheet, demoSheet } from "../../model/factory";
import { orderBetween } from "../../model/order";
import { scheduleSheet } from "../../engine/bridge";
import { childrenOf } from "../../model/row";
import type { Row, ScheduleSystemColumn, Sheet } from "../../model";

const NOW = Date.parse("2026-08-31T12:00:00Z");
const bytes = (s: string) => new TextEncoder().encode(s).length;

/** A sheet whose single milestone carries the name we want to fold. */
function milestoneNamed(name: string): Sheet {
  const sheet = createScheduleSheet("Folding probe");
  const nameId = sheet.columns[0].id;
  const sys = (s: ScheduleSystemColumn) => sheet.columns.find((c) => c.system === s)!.id;
  const rows: Row[] = [];
  let order: string | null = null;
  const add = (cells: Record<string, unknown>) => {
    order = orderBetween(order, null);
    const r = createRow(cells, null, order);
    rows.push(r);
    return r;
  };
  add({ [nameId]: "Enabling works", [sys("duration")]: "5d" });
  add({ [nameId]: name, [sys("duration")]: "0d" });
  return { ...sheet, rows };
}

const icsOf = (sheet: Sheet) => toIcs({ sheet, result: scheduleSheet(sheet), now: NOW });
/** ICS content lines, with folding still in place. */
const linesOf = (ics: string) => ics.split("\r\n");

/* ── RFC 5545 line folding, which four mutations survived ─────────────────── */

/**
 * ⛔⛔ **THE FOLDING WAS UNTESTED IN EVERY DIRECTION.** Four separate mutations
 * to it left the whole suite green: the `<= 75` that decides whether to fold at
 * all, the `=== 0` that gives continuation lines their tighter limit, the
 * `> limit` that decides where the break falls, and the `i === 0` that decides
 * WHICH lines get the leading space.
 *
 * ⚠ A file folded wrongly is not a file that fails loudly — RFC 5545 readers
 * either reject it, or silently join the wrong pieces and show a mangled name.
 */
test("⛔⛔ NO CONTENT LINE EXCEEDS 75 OCTETS, and continuations carry the space", () => {
  const ics = icsOf(milestoneNamed("Substructure complete — " + "piling and pilecaps ".repeat(6)));
  const lines = linesOf(ics);
  const folded = lines.filter((l) => l.startsWith(" "));
  assert.ok(folded.length > 0, "nothing folded at all — this fixture proves nothing");

  for (const line of lines) {
    assert.ok(bytes(line) <= 75, `a content line is ${bytes(line)} octets: ${JSON.stringify(line.slice(0, 40))}`);
  }
  // ⚠ And the space goes on the CONTINUATIONS, never on the first line — the
  // mutation that moved it there produced a file whose every property name
  // began with a space.
  const summaryIdx = lines.findIndex((l) => l.startsWith("SUMMARY:"));
  assert.ok(summaryIdx >= 0, "the SUMMARY line is not where this test looks for it");
  assert.ok(!lines[summaryIdx].startsWith(" "), "the FIRST line of a folded property carries the space");
  assert.ok(lines[summaryIdx + 1].startsWith(" "), "the continuation does not begin with a space");
});

test("⛔⛔ THE FIRST FOLDED LINE IS EXACTLY 75 OCTETS — not 74, not 76", () => {
  // ⚠ Pure ASCII on purpose: one octet per character, so the break point is
  // arithmetic rather than a guess, and folding one character early is visible.
  const ics = icsOf(milestoneNamed("A".repeat(200)));
  const line = linesOf(ics).find((l) => l.startsWith("SUMMARY:"))!;
  assert.equal(bytes(line), 75, "the first line did not fill its 75 octets");
});

/**
 * ⚠⚠ **THE `<= 75` EARLY RETURN IS AN EQUIVALENT MUTANT, AND THIS TEST DOES NOT
 * KILL IT — PROVEN, NOT ASSUMED.** Changing it to `< 75` leaves this green, and
 * that is correct rather than a gap: a 75-octet line entering the loop
 * accumulates all 75 under the first line's own limit of 75, so `out` ends up
 * holding exactly one piece and the join produces the identical string. **The
 * early return is an optimisation, not a decision.**
 *
 * ⚠ The assertion below is still worth keeping — it pins the boundary from the
 * outside, where a future change to the LOOP could break it. But do not spend
 * another session trying to make it kill that mutant.
 */
test("⚠⚠ A LINE THAT EXACTLY FILLS 75 OCTETS IS NOT FOLDED", () => {
  // `SUMMARY:` is 8 octets, so 67 more make exactly 75.
  const ics = icsOf(milestoneNamed("B".repeat(67)));
  const lines = linesOf(ics);
  const idx = lines.findIndex((l) => l.startsWith("SUMMARY:"));
  assert.equal(bytes(lines[idx]), 75);
  assert.ok(!lines[idx + 1].startsWith(" "), "a line of exactly 75 octets was folded when it fits");
});

test("⛔⛔ A MULTI-BYTE CHARACTER IS NEVER SPLIT ACROSS A FOLD", () => {
  // ⚠ Em-dashes are three octets each. Splitting one produces a file some
  // readers reject and others render as mojibake.
  const name = "Bétonnage — façades — étage ".repeat(4);
  const ics = icsOf(milestoneNamed(name));
  const lines = linesOf(ics);
  // Unfold and confirm the text survives byte for byte.
  const summary = lines
    .slice(lines.findIndex((l) => l.startsWith("SUMMARY:")))
    .reduce<string[]>((acc, l, i) => (i === 0 || l.startsWith(" ") ? [...acc, i === 0 ? l : l.slice(1)] : acc), [])
    .join("");
  assert.ok(summary.includes("Bétonnage — façades"), "the accented text did not survive the fold");
  assert.ok(!summary.includes("�"), "a multi-byte character was split");
});

/* ── the report must stay silent when there is nothing to declare ─────────── */

/**
 * ⛔⛔ **SIX MUTATIONS TURNED `if (count > 0)` INTO `if (count >= 0)`** across
 * both exporters and every one survived. The consequence is a fidelity report
 * that declares things that did not happen — *"Hidden columns: 0"*, *"Resource
 * assignments: 0"* — on the screen a person reads before handing a file to a
 * client.
 *
 * ⚠ **The assignments case needs an EMPTY-ARRAY entry, not an empty map.** With
 * `sheet.assignments` empty, `Object.values({})` is `[]` and the count is zero
 * either way — the mutant and the original agree, and the test proves nothing.
 * A row whose assignments were removed leaves `[]` behind, and that is the
 * fixture that tells them apart.
 */
const silentSheet = (): Sheet => {
  const sheet = demoSheet();
  /**
   * ⚠⚠ **EVERY COLUMN SHOWN, and this is the half that makes the test work.**
   * `demoSheet()` hides **22** columns, so `hidden` is large and the mutant and
   * the original both emit the entry — which is precisely WHY those mutations
   * survived the suite. The discriminating fixture is the one with nothing
   * hidden, and no existing fixture had it.
   */
  return {
    ...sheet,
    columns: sheet.columns.map((c) => ({ ...c, hidden: false })),
    assignments: { [String(sheet.rows[1].id)]: [] },
  };
};

for (const [format, run] of [
  // ⚠ No `now` on the CSV input — it takes no timestamp, and `tsc -p
  // tsconfig.test.json` is what said so. The bare `node --test` run passed with
  // it, because tsx does not typecheck.
  ["CSV", (sheet: Sheet, report: ReportBuilder) =>
    void toScheduleCsv({ sheet, result: scheduleSheet(sheet), report })],
  ["XLSX", (sheet: Sheet, report: ReportBuilder) =>
    void toScheduleXlsx({ sheet, result: scheduleSheet(sheet), now: NOW, report })],
] as const) {
  test(`⛔⛔ ${format} — nothing hidden and nothing assigned means the report SAYS NOTHING about either`, () => {
    const sheet = silentSheet();
    assert.equal(sheet.columns.filter((c) => c.hidden).length, 0, "the fixture has a hidden column");
    const report = new ReportBuilder(format, "export");
    run(sheet, report);
    const text = JSON.stringify(report.build(sheet.rows.length));
    assert.ok(!text.includes("Hidden columns"), "the report declares hidden columns when none are hidden");
    assert.ok(
      !text.includes("Resource assignments"),
      "the report declares dropped assignments when every assignment list is empty",
    );
  });
}

/* ── XLSX structure ───────────────────────────────────────────────────────── */

/**
 * ⛔⛔ **THE COLUMN SUBSET WAS NEVER EXERCISED.** `columnIds` selects which
 * columns a workbook carries, and BOTH halves of the lookup could be inverted —
 * `find(c => c.id !== id)`, which picks the wrong column, and
 * `filter(c => c === undefined)`, which keeps only the misses — without a test
 * noticing. Every existing XLSX test exports the default set.
 */
test("⛔⛔ XLSX honours `columnIds` — the chosen column, and only it", () => {
  const sheet = demoSheet();
  const nameCol = sheet.columns[0];
  const book = new TextDecoder().decode(
    toScheduleXlsx({ sheet, result: scheduleSheet(sheet), columnIds: [nameCol.id], now: NOW }),
  );
  assert.ok(book.includes(nameCol.name), `the chosen column "${nameCol.name}" is not in the workbook`);
  // ⚠ And a column that was NOT chosen must be absent — without this the
  // "wrong column" mutation passes, because some column is always present.
  const other = sheet.columns.find((c) => c.system === "duration")!;
  assert.ok(!book.includes(`>${other.name}<`), `"${other.name}" was written despite not being selected`);
});

/**
 * ⛔⛔ **THE OUTLINE LEVEL IS THE ONE STRUCTURAL THING THE WORKBOOK DOES NOT
 * APPROXIMATE** — `xlsx.ts` says so in as many words — and `level > 0` could
 * become `level >= 0` unnoticed, stamping `outlineLevel="0"` onto every
 * top-level row.
 */
test("⛔⛔ XLSX writes an outline level only for rows that HAVE one", () => {
  const sheet = demoSheet();
  assert.ok(
    sheet.rows.some((r) => childrenOf(sheet.rows, r.id).length > 0),
    "the demo sheet has no hierarchy — this test would prove nothing",
  );
  const book = new TextDecoder().decode(toScheduleXlsx({ sheet, result: scheduleSheet(sheet), now: NOW }));
  assert.ok(book.includes('outlineLevel="1"'), "the indented rows carry no outline level");
  assert.ok(!book.includes('outlineLevel="0"'), "a top-level row was stamped with outlineLevel 0");
});

/**
 * ⛔⛔ **CURRENCY FORMATTING WAS UNVERIFIED, AND `demoSheet()` HAS A MONEY
 * COLUMN.** The lookup that decides which cells get the workbook's currency style could
 * be inverted on BOTH halves — `find(c => c.id !== f.columnId)` and
 * `?.type !== "currency"` — and stay green. Under that mutation the `find`
 * returns the first column that is NOT the field's, which is the text column,
 * and `"text" !== "currency"` is true: **every numeric cell gets the money
 * format.**
 *
 * ⚠⚠ **A CURRENCY-ONLY FIXTURE CANNOT SEE IT.** If money is the only numeric
 * column, "all numerics are currency" and "the currency column is currency"
 * produce the identical file. The fixture needs a PLAIN NUMBER column beside
 * the money one, and no fixture in this tree had one.
 */
test("⛔⛔ XLSX styles the MONEY column as money, and leaves a plain number alone", () => {
  const sheet = demoSheet();
  const money = sheet.columns.find((c) => c.type === "currency");
  assert.ok(money, "the demo sheet has no currency column — this test would prove nothing");

  // ⚠ `createColumn`, not a spread with a literal id: `ColumnId` is branded, so
  // a plain string does not satisfy it and `tsc -p tsconfig.test.json` says so.
  const headcount = createColumn("Headcount", "number");
  const withNumber: Sheet = {
    ...sheet,
    columns: [...sheet.columns, headcount],
    rows: sheet.rows.map((r) => ({ ...r, cells: { ...r.cells, [headcount.id]: 7 } })),
  };

  const book = new TextDecoder().decode(
    toScheduleXlsx({ sheet: withNumber, result: scheduleSheet(withNumber), now: NOW }),
  );
  // `s="2"` is the currency xf. Money cells carry it; the headcount must not.
  const styled = [...book.matchAll(/<c r="[A-Z]+\d+" s="2"><v>([\d.]+)<\/v><\/c>/g)].map((m) => m[1]);
  assert.ok(styled.length > 0, "no cell carries the currency style at all");
  assert.ok(styled.includes("12000"), "a known budget value is not styled as money");
  assert.ok(
    !styled.includes("7"),
    "the plain number column was written with the currency format — every numeric cell is being styled as money",
  );
});
