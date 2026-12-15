import { test } from "node:test";
import assert from "node:assert/strict";
import "../conductor/actions";
import { conductor } from "../conductor/conductor";
import { useSheetStore } from "../store/sheetStore";
import { createChangeControlSheet } from "./changeControl";
import { createSovSheet, findSovColumns } from "./scheduleOfValues";
import { runProjectReport } from "./projectReport";
import { deserialize, serialize } from "../io/amsq";
import { createRow, createScheduleSheet } from "../model/factory";
import { ReportSchema } from "../model/report";
import { matchesSheetNamePattern } from "../model/reportRun";

function seedProject() {
  const s1 = createScheduleSheet("Phase 1 Foundation");
  s1.schedule.projectStart = "2026-03-02";
  s1.schedule.dataDate = "2026-03-02";
  const name1 = s1.columns[0]!;
  const dur1 = s1.columns.find((c) => c.system === "duration")!;
  s1.rows.push(
    createRow({ [name1.id]: "Piling", [dur1.id]: "5d" }),
    createRow({ [name1.id]: "Pile caps", [dur1.id]: "4d" }),
  );

  const s2 = createScheduleSheet("Phase 2 Frame");
  s2.schedule.projectStart = "2026-03-02";
  s2.schedule.dataDate = "2026-03-02";
  const name2 = s2.columns[0]!;
  const dur2 = s2.columns.find((c) => c.system === "duration")!;
  s2.rows.push(createRow({ [name2.id]: "Steel erection", [dur2.id]: "10d" }));

  const cc = createChangeControlSheet("Change Log");
  const ccCols = Object.fromEntries(cc.columns.map((c) => [c.name, c.id]));
  cc.rows.push(
    createRow({
      [ccCols["Title"]!]: "VO-1",
      [ccCols["Status"]!]: "Approved",
      [ccCols["Budget delta"]!]: 12000,
      [ccCols["Committed"]!]: 8000,
      [ccCols["Actual"]!]: 3500,
    }),
  );

  const sov = createSovSheet({ name: "Owner SOV", direction: "outgoing" });
  const sc = findSovColumns(sov);
  sov.rows.push(
    createRow({
      [sc.item!.id]: "1",
      [sc.description!.id]: "Substructure",
      [sc.scheduledValue!.id]: 50000,
      [sc.previousApplications!.id]: 10000,
      [sc.thisPeriod!.id]: 15000,
      [sc.certified!.id]: 24000,
    }),
  );

  return { s1, s2, cc, sov, sheets: [s1, s2, cc, sov] };
}

test("matchesSheetNamePattern supports case-insensitive wildcards and substrings", () => {
  assert.equal(matchesSheetNamePattern("Phase 1 Foundation", "*phase*"), true);
  assert.equal(matchesSheetNamePattern("Phase 2 Frame", "Phase ? *"), true);
  assert.equal(matchesSheetNamePattern("Phase 2 Frame", "frame"), true);
  assert.equal(matchesSheetNamePattern("Change Log", "*phase*"), false);
});

test("multi-sheet row reports unify columns by name, group by Sheet, filter safely, and support sibling in-place edits", async () => {
  const { s1, s2, cc, sheets } = seedProject();
  useSheetStore.getState().openProject(sheets, s1.id, {}, null);

  // Save multi-sheet report across selected sheets (s1 & s2)
  const saveRes = await conductor.dispatch("report.save", {
    name: "All Phases Tasks",
    sources: [{ kind: "namePattern", pattern: "Phase *" }],
    columns: ["Sheet", "Task name", "Duration"],
    groupBy: ["Sheet"],
    summaries: [{ column: "Task name", fn: "count" }],
  });
  assert.equal(saveRes.ok, true);
  const reportId = (saveRes.result as { saved: string }).saved;

  const runRes = await conductor.dispatch("report.run", { reportId });
  assert.equal(runRes.ok, true);
  const out = runRes.result as {
    ok: true;
    rowCount: number;
    scope: string;
    columns: { id: string; name: string; editable: boolean; sheetColumnIds?: Record<string, string> }[];
    lines: { kind: string; rowId?: string; sheetId?: string; label?: string; text?: Record<string, string> }[];
    summaries: { fn: string; value: string }[];
  };
  assert.equal(out.rowCount, 3); // 2 from Phase 1 + 1 from Phase 2
  assert.match(out.scope, /2 project sheets/);
  assert.equal(out.lines.filter((l) => l.kind === "group").length, 2);
  assert.equal(out.summaries[0]?.value, "3");

  // Sibling in-place edit from the multi-sheet report updates s2 while keeping s1 active
  const taskCol = out.columns.find((c) => c.name === "Task name")!;
  const s2Line = out.lines.find((l) => l.kind === "row" && l.sheetId === String(s2.id))!;
  const s2TaskColId = taskCol.sheetColumnIds![String(s2.id)]!;
  assert.ok(s2TaskColId);
  useSheetStore
    .getState()
    .setCellOnSheet(s2.id, s2Line.rowId as typeof s2.rows[number]["id"], s2TaskColId as typeof s2.columns[number]["id"], "Heavy steel erection");
  const updatedS2 = useSheetStore.getState().sheets.find((x) => x.id === s2.id)!;
  assert.equal(updatedS2.rows[0]!.cells[s2TaskColId], "Heavy steel erection");

  // Anti-widening filter check: filtering on "Budget delta" across [s1, cc] skips s1 with a problem, runs on cc
  const partialFilter = ReportSchema.parse({
    id: "rpt_partial",
    name: "Approved CC Only",
    sources: [{ kind: "allProjectSheets" }],
    columns: ["Sheet", "Title", "Budget delta"],
    filter: { combinator: "and", conditions: [{ column: "Budget delta", op: "greaterThan", value: 0 }] },
  });
  const partialRes = runProjectReport({ activeSheet: s1, sheets: [s1, cc], report: partialFilter });
  assert.equal(partialRes.ok, true);
  if (partialRes.ok) {
    assert.equal(partialRes.rowCount, 1);
    assert.ok(partialRes.problems.some((p) => p.includes("lacks filtered column")));
  }

  // Filtering on a column NO matched sheet carries refuses cleanly
  const noneRes = runProjectReport({
    activeSheet: s1,
    sheets: [s1, s2],
    report: ReportSchema.parse({
      id: "rpt_none",
      name: "Nonexistent",
      sources: [{ kind: "allProjectSheets" }],
      filter: { combinator: "and", conditions: [{ column: "NoSuchColumn", op: "isNotEmpty" }] },
    }),
  });
  assert.equal(noneRes.ok, false);
});

test("sheetSummary reports emit one row per project sheet with schedule + commercial totals and snapshot/amsq round-trip", async () => {
  const { s1, sheets } = seedProject();
  useSheetStore.getState().openProject(sheets, s1.id, {}, null);

  const saveRes = await conductor.dispatch("report.save", {
    name: "Portfolio Sheet Summary",
    mode: "sheetSummary",
    sources: [{ kind: "allProjectSheets" }],
    summaries: [
      { column: "Rows", fn: "sum" },
      { column: "Budget (BAC)", fn: "sum" },
      { column: "Actual / Certified", fn: "sum" },
    ],
  });
  assert.equal(saveRes.ok, true);
  const reportId = (saveRes.result as { saved: string }).saved;

  const runRes = await conductor.dispatch("report.run", { reportId });
  assert.equal(runRes.ok, true);
  const res = runRes.result as {
    ok: true;
    rowCount: number;
    scope: string;
    columns: { name: string; editable: boolean }[];
    lines: { kind: string; sheetId?: string; sheetName?: string; values?: Record<string, unknown> }[];
    summaries: { column: string; fn: string; value: string }[];
  };

  assert.equal(res.rowCount, 4); // Phase 1, Phase 2, Change Log, Owner SOV
  assert.match(res.scope, /^Sheet summary —/);
  assert.equal(res.columns.every((c) => c.editable === false), true);
  assert.equal(res.lines.find((l) => l.sheetName === "Phase 1 Foundation")?.values?.col_sum_kind, "Schedule");
  assert.equal(res.lines.find((l) => l.sheetName === "Change Log")?.values?.col_sum_budget, 12000);
  assert.equal(res.lines.find((l) => l.sheetName === "Owner SOV")?.values?.col_sum_kind, "SOV (out)");
  assert.equal(res.lines.find((l) => l.sheetName === "Owner SOV")?.values?.col_sum_actual, 24000);
  assert.equal(res.summaries.find((s) => s.column === "Rows")?.value, "5");

  // Take immutable snapshot of sheet-summary report
  const snapRes = await conductor.dispatch("snapshot.take", { source: "report", id: reportId });
  assert.equal(snapRes.ok, true);

  // Round-trip via .amsq preserves multi-sheet sources & sheetSummary mode
  const active = useSheetStore.getState().sheet;
  const restored = deserialize(serialize(active));
  const savedReport = restored.reports.find((r) => r.id === reportId)!;
  assert.equal(savedReport.mode, "sheetSummary");
  assert.deepEqual(savedReport.sources, [{ kind: "allProjectSheets" }]);
});
