import { test } from "node:test";
import assert from "node:assert/strict";
import { asSheets, days, changeRegister, changesTable, lookaheadTable, milestonesOnly, producePack, qualityTable, reportTable, type PackDeps, type PackRowState } from "./pack";
import type { PlottedPage } from "../output/draw";
import { numberParts, partTitle, PackSchema, type PackPart } from "../model/pack";
import type { ReportResult } from "../model/reportRun";
import type { Sheet } from "../model";
import type { ScheduleResult } from "../engine/schedule/types";
import type { Lookahead } from "../engine/lookahead";
import type { CheckResult } from "../engine/schedule/quality";
import { demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import { ReportSchema } from "../model/report";
import { DashboardSchema } from "../model/dashboard";

/**
 * §12.10 — the parts of producing a pack that are decisions rather than drawing: how sections are
 * numbered, what the change register says moved, which rows a milestone map keeps, and how a
 * report becomes a printed table. The drawing is `output/packPages.test.ts`'s.
 */

const part = (kind: string, extra: Record<string, unknown> = {}): PackPart =>
  PackSchema.parse({ id: "pck_t", name: "T", parts: [{ id: `ppt_${kind}${JSON.stringify(extra).length}`, kind, ...extra }] }).parts[0];

test("⛔ sections number 1, 2 … and appendices print LAST, lettered, whatever order they were added in", () => {
  const parts = [part("narrative"), part("quality", { appendix: true }), part("programme"), part("changes", { appendix: true })];
  assert.deepEqual(
    numberParts(parts).map(({ part: p, number }) => `${number}:${p.kind}`),
    ["1:narrative", "2:programme", "A:quality", "B:changes"],
  );
  assert.deepEqual(numberParts([]), []);
});

test("⚠ past the 26th appendix the letters run out, and the 27th is A27 — never a punctuation mark", () => {
  const many = Array.from({ length: 28 }, (_, i) => PackSchema.parse({ id: "pck_t", name: "T", parts: [{ id: `ppt_a${i}`, kind: "narrative", appendix: true }] }).parts[0]);
  const numbers = numberParts([part("programme"), ...many]).map((n) => n.number);
  assert.deepEqual(numbers.slice(0, 2), ["1", "A"]);
  // ⛔ The boundary itself: the 26th is Z, the 27th is the first that is not a letter (fromCharCode(91) is "[").
  assert.deepEqual(numbers.slice(26, 29), ["Z", "A27", "A28"]);
});

test("a part's title is its own, or its kind's — a report part takes the report's name", () => {
  const names = { report: (id: string) => (id === "rpt_1" ? "Progress" : undefined), dashboard: () => undefined };
  assert.equal(partTitle(part("programme"), names), "Programme");
  assert.equal(partTitle(part("programme", { title: "  Working schedule " }), names), "Working schedule");
  assert.equal(partTitle(part("report", { reportId: "rpt_1" }), names), "Progress");
  assert.equal(partTitle(part("report", { reportId: "rpt_gone" }), names), "Report");
  assert.equal(partTitle(part("lookahead", { weeks: 6 }), names), "6-week look-ahead");
});

const row = (id: string, over: Partial<PackRowState> = {}): PackRowState => ({ id, name: id.toUpperCase(), start: "2026-03-02", finish: "2026-03-06", critical: false, totalFloat: 4, ...over });

test("⛔ the change register: added, removed, moved (with days), renamed, criticality — by row id", () => {
  const before = [row("a"), row("b"), row("c")];
  const after = [row("a", { finish: "2026-03-11" }), row("b", { name: "B2", critical: true, totalFloat: 0 }), row("d")];
  assert.deepEqual(changeRegister(before, after), [
    { name: "A", change: "Finish moved", was: "2026-03-06", now: "2026-03-11", moved: 5 },
    { name: "B2", change: "Renamed", was: "B", now: "B2", moved: null },
    { name: "B2", change: "Became critical", was: "4d float", now: "0d float", moved: null },
    { name: "D", change: "Added", was: "", now: "2026-03-02 – 2026-03-06", moved: null },
    { name: "C", change: "Removed", was: "2026-03-02 – 2026-03-06", now: "", moved: null },
  ]);
  // ⚠ The control: an unchanged schedule has an empty register, and an EARLIER date is negative.
  assert.deepEqual(changeRegister(before, before), []);
  assert.equal(changeRegister([row("a")], [row("a", { start: "2026-02-27" })])[0].moved, -3);
});

test("⚠ a milestone map keeps milestones AND the summaries above them — nothing else", () => {
  const rows = [
    { id: "p", parentId: null },
    { id: "t", parentId: "p" },
    { id: "m", parentId: "p" },
    { id: "q", parentId: null },
    { id: "t2", parentId: "q" },
  ].map((r) => ({ ...r, order: r.id, cells: {} }));
  const role = { p: "summary", t: "task", m: "milestone", q: "summary", t2: "task" } as Record<string, string>;
  const derived = { tasks: new Map(Object.keys(role).map((id) => [id, { role: role[id] }])) } as unknown as ScheduleResult;
  const out = milestonesOnly({ rows } as unknown as Sheet, derived);
  assert.deepEqual(out.rows.map((r) => r.id), ["p", "m"], "a phase with no milestone, or a task, reached the map");
  // No schedule: nothing to decide with, so the sheet is returned as it is.
  assert.equal(milestonesOnly({ rows } as unknown as Sheet, null).rows.length, 5);
});

test("⛔ a report prints its groups bold, its rows, and its summaries under the right column", () => {
  const result: ReportResult = {
    ok: true,
    name: "Progress",
    scope: "This schedule only (T).",
    columns: [
      { id: "c0", name: "Task", type: "text", editable: true },
      { id: "c1", name: "Budget", type: "currency", editable: true },
    ],
    lines: [
      { kind: "group", depth: 0, label: "Zone A", count: 1, subtotals: { c1: "100.00" } },
      { kind: "row", rowId: "r1", depth: 1, values: {}, text: { c0: "Pour", c1: "100.00" } },
    ],
    rowCount: 1,
    summaries: [{ fn: "sum", column: "Budget", value: "100.00" }],
    problems: [],
  };
  const t = reportTable("Progress", result);
  assert.deepEqual(t.columns.map((c) => c.align), ["left", "right"], "a money column was not right-aligned");
  assert.deepEqual(t.rows, [
    { cells: ["Zone A (1)", "100.00"], bold: true },
    { cells: ["Pour", "100.00"] },
    { cells: ["sum of Budget", "100.00"], bold: true },
  ]);
  // ⚠ The note under the title: the count, singular at exactly one, and the scope.
  assert.deepEqual(t.notes, ["1 row · This schedule only (T)."]);
  assert.deepEqual(reportTable("Progress", { ...result, rowCount: 2, problems: ["Sort column \"Zone\" is not a column in this schedule."] }).notes, [
    "2 rows · This schedule only (T).",
    "⚠ Sort column \"Zone\" is not a column in this schedule.",
  ]);
  // The first column (the task's name) is the wide one.
  assert.deepEqual(t.columns.map((c) => c.width), [3, 1.4]);
  // A report that cannot run prints WHY, not an empty table.
  const broken = reportTable("Progress", { ok: false, name: "Progress", error: "No column named Budget." });
  assert.deepEqual([broken.rows.length, broken.empty], [0, "No column named Budget."]);
});

test("⚠ inside a pack the plotter's caption says Sheet, leaving Page to the pack's footer", () => {
  const text = (t: string) => ({ op: "text" as const, x: 0, y: 0, text: t, size: 7, family: "F", fill: "#000" });
  const page: PlottedPage = { index: 2, total: 3, widthPx: 100, heightPx: 100, widthMm: 10, heightMm: 10, bleedPx: 0, ops: [text("Page 2 of 3 · rows 41–80 · 2026-03-02 – 2026-04-14"), text("Page 2 of 3 is a task name")] };
  // ⚠ A page is mostly NOT text — a bar has no words to rewrite, and must pass through untouched.
  const bar = { op: "rect" as const, x: 0, y: 0, w: 10, h: 4, fill: "#f00" };
  assert.deepEqual(asSheets({ ...page, ops: [bar, ...page.ops] }).ops[0], bar);
  const out = asSheets(page).ops.map((o) => (o.op === "text" ? o.text : ""));
  assert.equal(out[0], "Sheet 2 of 3 · rows 41–80 · 2026-03-02 – 2026-04-14");
  assert.equal(out[1], "Page 2 of 3 is a task name", "a task's own words were rewritten");
  // ⚠ Only the caption's own words: the same text on page 1 of 3 is somebody's content.
  assert.equal(asSheets({ ...page, index: 1 }).ops.map((o) => (o.op === "text" ? o.text : ""))[0], "Page 2 of 3 · rows 41–80 · 2026-03-02 – 2026-04-14");
  assert.equal(page.ops[0].op === "text" && page.ops[0].text.startsWith("Page"), true, "the plotter's page was changed in place");
});

test("⛔ a look-ahead table: one predecessor is singular, a critical row is bad, the rest untoned", () => {
  const la = (predecessor: number): Lookahead => ({
    from: "2026-03-02",
    to: "2026-03-22",
    groups: [],
    rows: [
      { rowId: "a", name: "Pour", reason: "active", start: "2026-03-02", finish: "2026-03-04", totalFloat: 0, critical: true, percentComplete: 40.4, blocking: [], crew: null, owner: null, flags: [] },
      { rowId: "b", name: "Cure", reason: "predecessor", start: "2026-03-05", finish: "2026-03-11", totalFloat: 3, critical: false, percentComplete: 0, blocking: ["a", "gone"], crew: null, owner: null, flags: [{ kind: "predecessor", text: "Waiting on Strip to finish" }, { kind: "leadTime", text: "Props: 5-day lead time, order by 2026-02-28" }] },
    ],
    counts: { active: 1, starting: 0, predecessor },
  });
  const one = lookaheadTable("3-week look-ahead", la(1));
  assert.deepEqual(one.notes, ["2026-03-02 to 2026-03-22 · 1 in progress, 0 starting, 1 predecessor to clear"]);
  assert.deepEqual(lookaheadTable("3-week look-ahead", la(2)).notes, ["2026-03-02 to 2026-03-22 · 1 in progress, 0 starting, 2 predecessors to clear"]);
  assert.deepEqual(
    one.rows.map((r) => [r.cells, r.tone]),
    [
      [["Pour", "In progress", "2026-03-02", "2026-03-04", "0d", "40%", "", ""], "bad"],
      // ⛔ "a" is PRINTED AS ITS NAME. The column read "Waiting on" and printed ids until 2026-10-02; an
      // id the look-ahead does not hold ("gone") falls back to itself rather than vanishing.
      [["Cure", "Must finish first", "2026-03-05", "2026-03-11", "3d", "0%", "Pour, gone", "Waiting on Strip to finish"], null],
      // ⚠ The second flag on a CONTINUATION line: a pack cell is one line with an ellipsis, so two flags in one
      // cell printed the second as "Props: 5-day lead…".
      [["", "", "", "", "", "", "", "Props: 5-day lead time, order by 2026-02-28"], null],
    ],
  );
  assert.deepEqual(one.columns.map((c) => c.name).slice(-2), ["Holding up", "Constraints"]);
});

test("⛔ a quality table: an unmeasured check is a dash, a fail is bad, a pass good, the rest untoned", () => {
  const check = (ref: string, status: CheckResult["status"], value: number | null): CheckResult => ({ ref, name: `Check ${ref}`, status, value, threshold: "≤ 5%", rows: ref === "1" ? ["r1", "r2"] : [] });
  const t = qualityTable("Schedule quality", [check("1", "fail", 12.345), check("2", "pass", 0), check("3", "notApplicable", null), check("4", "deselected", null)]);
  assert.deepEqual(t.notes, ["1 passed · 1 failed · 1 could not run"]);
  assert.deepEqual(
    t.rows.map((r) => [r.cells[1], r.cells[3], r.cells[5], r.tone]),
    [
      ["12.35", "2", "Fail", "bad"],
      ["0", "0", "Pass", "good"],
      ["—", "0", "Could not run", null],
      ["—", "0", "Switched off", null],
    ],
  );
});

test("⛔ a change register table: later is +n and bad, earlier is −n and good, no move and not-a-move are untoned", () => {
  const entry = (moved: number | null) => ({ name: "Pour", change: moved === null ? "Renamed" : "Finish moved", was: "a", now: "b", moved });
  const t = changesTable("Change register", "Pack #1", [entry(5), entry(-3), entry(0), entry(null)]);
  assert.deepEqual(t.notes, ["Since “Pack #1”."]);
  assert.deepEqual(
    t.rows.map((r) => [r.cells[4], r.tone]),
    [
      ["+5d", "bad"],
      // ⚠ A TRUE minus (U+2212), the sign the dashboard trend uses — owner's ruling 2026-09-24.
      ["−3d", "good"],
      // ⚠ The boundary: a zero move is neither later nor earlier.
      ["0d", null],
      ["", null],
    ],
  );
});

test("⛔ producing a pack: each part finds ITS report and dashboard, the milestone map gets the milestone rows, a gantt widget is plotted", async () => {
  const sheet = demoSheet();
  const first = scheduleSheet(sheet);
  assert.ok(first);
  sheet.schedule.dataDate = first.projectStart;
  const derived = scheduleSheet(sheet);
  const report = ReportSchema.parse({ id: "rpt_progress", name: "Progress", columns: ["Name"] });
  const dashboard = DashboardSchema.parse({
    id: "dsh_site",
    name: "Site",
    widgets: [
      { id: "wdg_count", kind: "metric", column: "Budget", fn: "sum" },
      { id: "wdg_gantt", kind: "gantt", templateId: "tpl_gantt" },
    ],
  });
  sheet.reports = [report];
  sheet.dashboards = [dashboard];
  const pack = PackSchema.parse({
    id: "pck_monthly",
    name: "Monthly",
    size: "A4 portrait",
    parts: [
      { id: "ppt_1", kind: "programme", templateId: "tpl_prog" },
      { id: "ppt_2", kind: "milestones", templateId: "tpl_ms" },
      { id: "ppt_3", kind: "report", reportId: "rpt_progress" },
      { id: "ppt_4", kind: "dashboard", dashboardId: "dsh_site" },
    ],
  });
  const calls: { templateId: string | null; rows: string[] | null }[] = [];
  const nameCol = sheet.columns[0].id;
  const plotPages: PackDeps["plotPages"] = async (templateId, opts) => {
    calls.push({ templateId, rows: opts.sheet ? opts.sheet.rows.map((r) => String(r.cells[nameCol])) : null });
    return [{ index: 1, total: 1, widthPx: 794, heightPx: 1123, widthMm: 210, heightMm: 297, bleedPx: 0, ops: [] }];
  };
  const produced = await producePack(pack, "Monthly #1", { sheet, derived, plotPages, family: "Liberation Sans" });
  assert.deepEqual(produced.problems, [], "a part could not find what is on the schedule");
  assert.deepEqual(
    produced.assembled.sections.map((s) => [s.number, s.title]),
    [["", "Monthly"], ["", "Contents"], ["1", "Programme"], ["2", "Milestone map"], ["3", "Progress"], ["4", "Site"]],
    "a report or dashboard part was titled from another (or none)",
  );
  assert.deepEqual(calls, [
    // ⚠ The programme plots the template's own rows; only the milestone map narrows them.
    { templateId: "tpl_prog", rows: null },
    { templateId: "tpl_ms", rows: ["Substructure", "Substructure complete"] },
    // ⚠ Only the dashboard's GANTT widget is plotted — once, through its own template.
    { templateId: "tpl_gantt", rows: null },
  ]);
});

test("⚠ days: a true minus for negative counts, \"+\" only for a signed move, plain for float", () => {
  assert.deepEqual([days(-3), days(4), days(0), days(-3, true), days(5, true), days(0, true)], ["−3d", "4d", "0d", "−3d", "+5d", "0d"]);
  assert.ok(!days(-2).includes("-"), "a hyphen-minus crept back in");
});

test("network part renders PDM layout (including phase swimlanes) inside a pack and exports editable PPTX", async () => {
  const sheet = demoSheet();
  const derived = scheduleSheet(sheet);
  assert.ok(derived);
  const pack = PackSchema.parse({
    id: "pck_net",
    name: "Network Pack",
    cover: true,
    contents: false,
    parts: [
      { id: "ppt_net", kind: "network", layoutStyle: "phase", criticalOnly: false, showSummaries: false },
    ],
  });
  const produced = await producePack(pack, "Network Pack #1", {
    sheet,
    derived,
    plotPages: async () => [],
    family: "Liberation Sans",
  });
  assert.deepEqual(produced.problems, []);
  const netSection = produced.assembled.sections.find((s) => s.kind === "network");
  assert.ok(netSection);
  assert.equal(netSection.title, "Network diagram");
  assert.equal(netSection.pageCount, 1);
  const { pagesToPptx } = await import("../output/pptx");
  const pptx = pagesToPptx(produced.assembled.pages, { title: "Network Pack #1" });
  assert.equal(pptx[0], 0x50); // 'P'
  assert.equal(pptx[1], 0x4b); // 'K'
  const { useSheetStore } = await import("../store/sheetStore");
  const { conductor } = await import("./actions");
  useSheetStore.getState().setSheet(sheet);
  useSheetStore.getState().savePack(pack);
  const resProd = await conductor.dispatch("pack.produce", { packId: "pck_net" });
  assert.equal(resProd.ok, true);
  const snapshotId = String((resProd.result as { taken?: string }).taken);
  const resPptx = await conductor.dispatch("pack.exportPptx", { snapshotId });
  assert.equal(resPptx.ok, true);
  const payload = resPptx.result as { slides?: number; bytes?: number; base64?: string };
  assert.equal(payload.slides, produced.assembled.pages.length);
  assert.ok((payload.bytes ?? 0) > 100);
  const decoded = Buffer.from(payload.base64!, "base64");
  assert.equal(decoded[0], 0x50);
  assert.equal(decoded[1], 0x4b);
});
