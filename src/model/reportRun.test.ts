import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, demoSheet } from "./factory";
import { makeValueReader } from "./formatting";
import { ReportSchema } from "./report";
import { groupableWords, runReport, summarise } from "./reportRun";
import { GROUPABLE_COLUMN_TYPES } from "./column";
import { newId } from "./ids";
import type { Sheet } from ".";

/**
 * §12.1's reports over ONE schedule (owner's scope ruling, 2026-09-23). Each test is one rule the
 * runner's header states — a report that quietly answered a different question from the one its
 * name asks is the failure every one of these guards.
 */

/** The demo, with a stand-in schedule result: row i finishes 2026-02-(20-i), float i. */
function fixture(): { sheet: Sheet; read: ReturnType<typeof makeValueReader> } {
  const sheet = demoSheet();
  const trade = createColumn("Trade", "dropdown", { options: { choices: ["Civils", "Concrete"] } } as never);
  sheet.columns.push(trade);
  sheet.rows.forEach((r, i) => (r.cells[trade.id] = i % 2 ? "Civils" : "Concrete"));
  const tasks = new Map(
    sheet.rows.map((r, i) => [
      r.id,
      { start: `2026-01-${String(1 + i).padStart(2, "0")}`, finish: `2026-02-${String(20 - i).padStart(2, "0")}`, totalFloat: i - 2, freeFloat: 0, critical: i < 3, percentCompleteDuration: 0 },
    ]),
  );
  return { sheet, read: makeValueReader(sheet.columns, sheet.rows, { tasks }) };
}
const report = (over: Record<string, unknown>) => ReportSchema.parse({ id: newId("report"), name: "Test", ...over });

test("⛔ columns are chosen by NAME — any case, surrounding space ignored", () => {
  const { sheet, read } = fixture();
  const r = runReport(sheet, report({ columns: ["task NAME", " Finish "] }), read);
  assert.ok(r.ok);
  assert.deepEqual(r.columns.map((c) => c.name), ["Task name", "Finish"]);
});

test("⛔ the rolled-up summary rows are left out by default — they would count the work twice", () => {
  const { sheet, read } = fixture();
  const leaves = runReport(sheet, report({ columns: ["Task name"] }), read);
  assert.ok(leaves.ok);
  assert.equal(leaves.rowCount, sheet.rows.length - 1, "the Substructure summary row was listed beside its children");
  const all = runReport(sheet, report({ columns: ["Task name"], includeSummaryRows: true }), read);
  assert.ok(all.ok);
  assert.equal(all.rowCount, sheet.rows.length);
});

test("⛔ summary rows stay out WHILE A FILTER IS ON — the case that leaked (found by driving)", () => {
  const { sheet, read } = fixture();
  const parentId = sheet.rows[0].id;
  // A filter every row passes: `arrange` flattens, and must not smuggle the summary row back in.
  const r = runReport(sheet, report({ columns: ["Task name"], filter: { conditions: [{ column: "Task name", op: "isNotEmpty" }] } }), read);
  assert.ok(r.ok);
  assert.ok(!r.lines.some((l) => l.kind === "row" && l.rowId === parentId), "the Substructure summary row was listed beside its children");
  assert.equal(r.rowCount, sheet.rows.length - 1);
});

test("⛔ a report filters and sorts on the schedule's CALCULATED dates", () => {
  const { sheet, read } = fixture();
  const r = runReport(
    sheet,
    report({
      columns: ["Task name", "Finish"],
      filter: { conditions: [{ column: "Finish", op: "lessThan", value: "2026-02-17" }] },
      sort: [{ column: "Finish", dir: "asc" }],
    }),
    read,
  );
  assert.ok(r.ok);
  const finishes = r.lines.flatMap((l) => (l.kind === "row" ? [String(l.values[r.columns[1].id])] : []));
  assert.ok(finishes.length > 0 && finishes.every((f) => f < "2026-02-17"), `a finish on or after the cut-off was reported: ${finishes}`);
  assert.deepEqual(finishes, [...finishes].sort(), "not in finish order");
});

test("⛔ a filter on a column this schedule lacks REFUSES — dropping it would widen the answer", () => {
  const { sheet, read } = fixture();
  const r = runReport(sheet, report({ name: "Overdue", filter: { conditions: [{ column: "Due", op: "isNotEmpty" }] } }), read);
  assert.equal(r.ok, false);
  assert.match(r.ok ? "" : r.error, /"Overdue" filters on "Due", which this schedule has no column called/);
});

test("⚠ a missing display, sort or group column is REPORTED, and the rest still runs", () => {
  const { sheet, read } = fixture();
  const r = runReport(sheet, report({ columns: ["Task name", "Supplier"], sort: [{ column: "Priority", dir: "asc" }], groupBy: ["Zone"] }), read);
  assert.ok(r.ok);
  assert.deepEqual(r.columns.map((c) => c.name), ["Task name"]);
  assert.deepEqual([...r.problems].sort(), [
    'Column "Supplier" is not a column in this schedule.',
    'Group "Zone" is not a column in this schedule.',
    'Sort column "Priority" is not a column in this schedule.',
  ]);
});

test("⛔ grouping uses the grid's subtotals: a group per value, with its count", () => {
  const { sheet, read } = fixture();
  const r = runReport(sheet, report({ columns: ["Task name", "Budget"], groupBy: ["Trade"] }), read);
  assert.ok(r.ok);
  const groups = r.lines.filter((l) => l.kind === "group");
  assert.deepEqual(groups.map((g) => (g.kind === "group" ? `${g.label}:${g.count}` : "")).sort(), ["Civils:4", "Concrete:3"]);
  // Every row sits under a header, one level in.
  assert.equal(r.lines[0].kind, "group");
  assert.ok(r.lines.filter((l) => l.kind === "row").every((l) => l.depth === 1));
});

test("⛔ the schedule aggregates: earliest start, latest finish, worst float, count and sum", () => {
  const { sheet, read } = fixture();
  const r = runReport(
    sheet,
    report({
      summaries: [
        { column: "Start", fn: "earliest" },
        { column: "Finish", fn: "latest" },
        { column: "Total float", fn: "worst" },
        { column: "Task name", fn: "count" },
      ],
    }),
    read,
  );
  assert.ok(r.ok);
  const v = Object.fromEntries(r.summaries.map((s) => [`${s.fn}:${s.column}`, s.value]));
  // Leaves are rows 1..7: starts 01-02..01-08, finishes 02-19..02-13, floats -1..5.
  assert.equal(v["earliest:Start"], "2026-01-02");
  assert.equal(v["latest:Finish"], "2026-02-19");
  assert.equal(v["worst:Total float"], "-1", "worst float is the SMALLEST");
  assert.equal(v["count:Task name"], "7");
});

test("⚠ 'worst' knows which end is bad, and says so for a column with no bad end", () => {
  assert.equal(summarise("worst", { type: "number", system: "finishVariance" } as never, [3, -2, 9]), "9", "a variance is days late: worst is the largest");
  assert.equal(summarise("worst", { type: "number", system: "totalFloat" } as never, [3, -2, 9]), "-2", "float is slack: worst is the smallest");
  assert.equal(summarise("worst", { type: "number", system: null } as never, [3, -2, 9]), "", "a plain number has no worst");
  assert.equal(summarise("count", { type: "text", system: null } as never, ["a", "", null, "b"]), "2", "count counts values, not rows");
});

test("⚠ a result always says it covers this schedule only", () => {
  const { sheet, read } = fixture();
  const r = runReport(sheet, report({}), read);
  assert.ok(r.ok);
  assert.match(r.scope, /^This schedule only \(/);
});

test("⚠ editable in place exactly where the grid is — never a calculated date", () => {
  const { sheet, read } = fixture();
  const r = runReport(sheet, report({ columns: ["Task name", "Finish", "Budget", "Total float"] }), read);
  assert.ok(r.ok);
  assert.deepEqual(Object.fromEntries(r.columns.map((c) => [c.name, c.editable])), { "Task name": true, Finish: false, Budget: true, "Total float": false });
});

test("⚠ an ungroupable column is refused naming the types that CAN be grouped — from the real list", () => {
  const { sheet, read } = fixture();
  const r = runReport(sheet, report({ groupBy: ["Budget"] }), read);
  assert.ok(r.ok);
  assert.match(r.problems.join(" "), /"Budget" cannot be grouped by — only single-choice, contact, symbol and date columns can\./);
  // ⚠ Pinned to the list itself, so the sentence cannot drift from what `isGroupable` allows again.
  assert.equal(groupableWords().split(/, | and /).length, GROUPABLE_COLUMN_TYPES.length);
});

// ── the 0.6.2 mutation sweep ────────────────────────────────────────────────────────────────────

test("⛔ a grouped report: each header, then ITS rows, with the group's subtotal under the column it totals", () => {
  const { sheet, read } = fixture();
  const r = runReport(sheet, report({ columns: ["Task name", "Budget"], groupBy: ["Trade"] }), read);
  assert.ok(r.ok);
  const [name, budget] = r.columns.map((c) => c.id);
  assert.deepEqual(
    r.lines.map((l) => (l.kind === "group" ? `${l.label} (${l.count}) ${JSON.stringify(l.subtotals)}` : `  ${l.text[name]}`)),
    [
      `Civils (4) {"${budget}":"41,200.00"}`,
      "  Excavate",
      "  Rebar and formwork",
      "  Cure",
      "  Substructure complete",
      `Concrete (3) {"${budget}":"26,800.00"}`,
      "  Blinding",
      "  Pour slab",
      "  Strip formwork",
    ],
  );
});

test("⛔ a summary with nothing to work on SAYS why — and only when there were rows and it came out empty", () => {
  const { sheet, read } = fixture();
  const problems = (over: Record<string, unknown>) => {
    const r = runReport(sheet, report(over), read);
    return r.ok ? r.problems : [r.error];
  };
  assert.deepEqual(problems({ summaries: [{ column: "Task name", fn: "sum" }] }), ['Sum of "Task name" has nothing to work on — it holds no numbers.']);
  assert.deepEqual(problems({ summaries: [{ column: "Task name", fn: "earliest" }] }), ['Earliest of "Task name" has nothing to work on — it holds no dates.']);
  assert.deepEqual(problems({ summaries: [{ column: "Task name", fn: "latest" }] }), ['Latest of "Task name" has nothing to work on — it holds no dates.']);
  assert.deepEqual(problems({ summaries: [{ column: "Budget", fn: "worst" }] }), ['Worst of "Budget" has nothing to work on — worst applies to a variance or float column.']);
  // ⚠ The controls: a summary that has a value is not a problem, and a report with NO rows has nothing to explain.
  assert.deepEqual(problems({ summaries: [{ column: "Budget", fn: "sum" }] }), []);
  assert.deepEqual(problems({ summaries: [{ column: "Task name", fn: "sum" }], filter: { conditions: [{ column: "Trade", op: "equals", value: "Roofing" }] } }), []);
});

test("⚠ summarise: lowest and highest, of numbers and of dates — and text is neither", () => {
  const num = { type: "number", system: null } as never;
  const date = { type: "date", system: null } as never;
  assert.equal(summarise("min", num, [3, -2, 9]), "-2");
  assert.equal(summarise("max", num, [3, -2, 9]), "9");
  assert.equal(summarise("min", date, ["2026-03-02", "2026-01-15", "2026-02-01"]), "2026-01-15");
  assert.equal(summarise("max", date, ["2026-03-02", "2026-01-15", "2026-02-01"]), "2026-03-02");
  // A task's NAME is not a date: nothing earliest about it.
  assert.equal(summarise("earliest", { type: "text", system: null } as never, ["Pour", "Cure"]), "");
});
