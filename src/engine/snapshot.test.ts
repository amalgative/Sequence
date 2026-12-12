import { test } from "node:test";
import assert from "node:assert/strict";
import { compareDashboards, compareReports, defaultName, earnedHistory, nextNumber, reportCsv, snapshotsOf } from "./snapshot";
import { SnapshotSchema, type Snapshot } from "../model/snapshot";
import type { ReportResult } from "../model/reportRun";
import type { DashboardData, WidgetData } from "./dashboard";

/**
 * §12.3 — what a snapshot is once taken, and what two of them say about each other. Every case
 * here works on FROZEN content; nothing reads a schedule.
 */

type OkReport = Extract<ReportResult, { ok: true }>;

const snap = (over: Partial<Snapshot>): Snapshot =>
  SnapshotSchema.parse({
    id: `snp_${over.number ?? 1}${over.sourceId ?? "a"}`,
    kind: "report",
    sourceId: "rpt_a",
    sourceName: "Progress",
    number: 1,
    name: "Progress #1",
    dataDate: "2026-07-24",
    takenAt: "2026-07-24T09:00:00.000Z",
    content: {},
    ...over,
  });

const report = (rows: [string, string, string][], summaries: { fn: "sum"; column: string; value: string }[] = [], names = ["Task", "Cost"]): OkReport => ({
  ok: true,
  name: "Progress",
  scope: "This schedule only (Test).",
  columns: names.map((n, i) => ({ id: `c${i}`, name: n, type: "text", editable: true })),
  lines: rows.map(([rowId, a, b]) => ({ kind: "row", rowId, depth: 0, values: {}, text: { c0: a, c1: b } })),
  rowCount: rows.length,
  summaries,
  problems: [],
});

test("⛔ a number is one past the highest EVER used — a deleted #2 is not reissued", () => {
  const list = [snap({ number: 1 }), snap({ number: 3 }), snap({ number: 7, sourceId: "rpt_other" })];
  assert.equal(nextNumber(list, "rpt_a"), 4, "the gap left by #2 was refilled, or another source's #7 counted");
  assert.equal(nextNumber(list, "rpt_other"), 8);
  assert.equal(nextNumber([], "rpt_a"), 1);
});

test("§12.3's default name, and one that says there was no data date", () => {
  assert.equal(defaultName("Progress Report", 14, "2026-07-24"), "Progress Report #14, data date 2026-07-24");
  assert.equal(defaultName("Progress Report", 1, null), "Progress Report #1, no data date set");
});

test("a source's snapshots, newest first, and only its own", () => {
  const list = [snap({ number: 1 }), snap({ number: 2 }), snap({ number: 5, sourceId: "rpt_b" })];
  assert.deepEqual(snapshotsOf(list, "rpt_a").map((s) => s.number), [2, 1]);
});

test("⛔ compareReports: rows added, removed and changed, by row id and column NAME", () => {
  const before = report([["r1", "Pour", "100"], ["r2", "Cure", "50"]]);
  const after = report([["r1", "Pour", "120"], ["r3", "Strip", "10"]]);
  const c = compareReports(before, after);
  assert.deepEqual(c.added, [{ rowId: "r3", label: "Strip" }]);
  assert.deepEqual(c.removed, [{ rowId: "r2", label: "Cure" }]);
  assert.deepEqual(c.changed, [{ rowId: "r1", label: "Pour", column: "Cost", from: "100", to: "120" }]);
  // ⚠ The control: nothing changed is nothing reported.
  const same = compareReports(before, before);
  assert.deepEqual([same.added, same.removed, same.changed, same.summaries], [[], [], [], []]);
});

test("⚠ a column recreated under the same name still compares; one only one side has is SAID", () => {
  const before = report([["r1", "Pour", "100"]]);
  // Same names, different column ids — §12.1 keys by name.
  const after: OkReport = { ...report([["r1", "Pour", "100"]]), columns: before.columns.map((c, i) => ({ ...c, id: `new${i}` })), lines: [{ kind: "row", rowId: "r1", depth: 0, values: {}, text: { new0: "Pour", new1: "100" } }] };
  assert.deepEqual(compareReports(before, after).changed, [], "a renamed column id read as a changed value");
  const widened = report([["r1", "Pour", "100"]], [], ["Task", "Budget"]);
  const c = compareReports(before, widened);
  assert.deepEqual(c.columnsOnlyIn, { earlier: ["Cost"], later: ["Budget"] });
  assert.deepEqual(c.changed, [], "an uncompared column produced a change");
});

test("compareReports: a changed summary is reported, an unchanged one is not", () => {
  const c = compareReports(report([], [{ fn: "sum", column: "Cost", value: "150" }]), report([], [{ fn: "sum", column: "Cost", value: "130" }]));
  assert.deepEqual(c.summaries, [{ what: "sum of Cost", from: "150", to: "130" }]);
  assert.deepEqual(compareReports(report([], [{ fn: "sum", column: "Cost", value: "1" }]), report([], [{ fn: "sum", column: "Cost", value: "1" }])).summaries, []);
});

const dash = (widgets: { id: string; data: WidgetData }[]): DashboardData => ({
  name: "Site",
  columns: 2,
  scope: "This schedule only (Test).",
  widgets: widgets.map((w) => ({ ...w, title: w.id.toUpperCase(), span: 1 })),
});
const metric = (value: string, raw: number): WidgetData => ({ kind: "metric", value, raw, status: "neutral", label: "Budget", trend: null, notes: [] });

test("⛔ compareDashboards: each widget in BOTH says what changed; a new one is not a change", () => {
  const before = dash([{ id: "m", data: metric("100", 100) }, { id: "q", data: { kind: "quality", summary: { passed: 10, failed: 2, notApplicable: 0, checks: [] }, notes: [] } }]);
  const after = dash([
    { id: "m", data: metric("120", 120) },
    { id: "q", data: { kind: "quality", summary: { passed: 11, failed: 1, notApplicable: 0, checks: [] }, notes: [] } },
    { id: "new", data: metric("5", 5) },
  ]);
  const c = compareDashboards(before, after);
  assert.deepEqual(c.widgets, [
    { title: "M", kind: "metric", changes: ["100 → 120"] },
    { title: "Q", kind: "quality", changes: ["failed checks 2 → 1", "passed checks 10 → 11"] },
  ]);
  assert.deepEqual(compareDashboards(before, before).widgets, [], "an unchanged dashboard reported a change");
});

test("⚠ compareDashboards: a chart's total and an S-curve's earned value", () => {
  const chart = (v: number[]): WidgetData => ({ kind: "chart", chart: "column", labels: ["A", "B"], series: [{ name: "v", values: v }], points: [], notes: [] });
  const curve = (ev: number | null): WidgetData => ({
    kind: "sCurve",
    data: { periods: [], planned: [], baseline: [], earned: ev === null ? null : { date: "2026-07-24", value: ev }, actual: null, notes: [] },
    notes: [],
  });
  const c = compareDashboards(dash([{ id: "c", data: chart([1, 2]) }, { id: "s", data: curve(null) }]), dash([{ id: "c", data: chart([2, 2]) }, { id: "s", data: curve(300) }]));
  assert.deepEqual(c.widgets.map((w) => w.changes), [["total 3 → 4"], ["earned — → 300"]]);
});

test("⛔ compareDashboards: a report widget's row count, compared only when BOTH sides ran", () => {
  const rep = (result: ReportResult | null): WidgetData => ({ kind: "report", result, notes: [] });
  const two = report([["r1", "Pour", "1"], ["r2", "Cure", "2"]]);
  const three = report([["r1", "Pour", "1"], ["r2", "Cure", "2"], ["r3", "Strip", "3"]]);
  assert.deepEqual(compareDashboards(dash([{ id: "r", data: rep(two) }]), dash([{ id: "r", data: rep(three) }])).widgets, [{ title: "R", kind: "report", changes: ["rows 2 → 3"] }]);
  assert.deepEqual(compareDashboards(dash([{ id: "r", data: rep(two) }]), dash([{ id: "r", data: rep(two) }])).widgets, [], "an unchanged row count was reported");
  // ⚠ A report that is gone (null) or cannot run (not ok) has no row count — never "rows undefined → 3", never a throw.
  // Since 2026-09-24 (owner's ruling) a result on ONE side is itself the change, said as lost or gained; none on
  // EITHER side is still nothing.
  const broken: ReportResult = { ok: false, name: "Progress", error: "No column named Cost." };
  const said = (a: ReportResult | null, b: ReportResult | null) => compareDashboards(dash([{ id: "r", data: rep(a) }]), dash([{ id: "r", data: rep(b) }])).widgets.map((w) => w.changes);
  assert.deepEqual(said(null, null), []);
  assert.deepEqual(said(broken, broken), []);
  assert.deepEqual(said(null, three), [["no result before, now 3 rows"]]);
  assert.deepEqual(said(broken, three), [["no result before, now 3 rows"]]);
  assert.deepEqual(said(three, null), [["had a result, now none"]]);
  assert.deepEqual(said(three, broken), [["had a result, now none (No column named Cost.)"]]);
});

test("⚠ compareDashboards: a quality widget with no summary compares no numbers and does not throw — one side's is lost/gained", () => {
  const q = (failed: number | null): WidgetData => ({ kind: "quality", summary: failed === null ? null : { passed: 10, failed, notApplicable: 0, checks: [] }, notes: [] });
  const said = (a: number | null, b: number | null) => compareDashboards(dash([{ id: "q", data: q(a) }]), dash([{ id: "q", data: q(b) }])).widgets.map((w) => w.changes);
  assert.deepEqual(said(null, null), [], "no summary on either side was reported");
  assert.deepEqual(said(null, 2), [["no result before, now 10 passed, 2 failed"]]);
  assert.deepEqual(said(2, null), [["had a result, now none"]]);
});

test("⛔ earnedHistory takes one point per data date from DASHBOARD snapshots, later winning", () => {
  const withCurve = (takenAt: string, date: string, ev: number, ac: number): Snapshot =>
    snap({
      kind: "dashboard",
      sourceId: "dsh_a",
      takenAt,
      content: { data: dash([{ id: "s", data: { kind: "sCurve", data: { periods: [], planned: [], baseline: [], earned: { date, value: ev }, actual: { date, value: ac }, notes: [] }, notes: [] } }]) },
    });
  const h = earnedHistory([
    withCurve("2026-08-24T09:00:00Z", "2026-08-24", 500, 600),
    withCurve("2026-07-24T09:00:00Z", "2026-07-24", 200, 250),
    // Retaken the same data date, later: that one is what the curve shows.
    withCurve("2026-08-24T17:00:00Z", "2026-08-24", 520, 610),
    snap({ kind: "report", content: { result: report([]) } }),
  ]);
  assert.deepEqual(h.earned, [{ date: "2026-07-24", value: 200 }, { date: "2026-08-24", value: 520 }]);
  assert.deepEqual(h.actual, [{ date: "2026-07-24", value: 250 }, { date: "2026-08-24", value: 610 }]);
  assert.deepEqual(earnedHistory([]), { earned: [], actual: [] });
});

test("⛔ reportCsv quotes a comma, a quote and a line break — one value stays one cell", () => {
  const csv = reportCsv(report([["r1", "Pour, cure", 'say "done"'], ["r2", "two\nlines", "5"]], [{ fn: "sum", column: "Cost", value: "1,005" }]));
  assert.equal(csv, 'Task,Cost\r\n"Pour, cure","say ""done"""\r\n"two\nlines",5\r\n\r\nsum of Cost,"1,005"\r\n');
  // ⚠ Group lines are the report's layout, not data rows; the CSV carries rows only.
  const grouped: OkReport = { ...report([["r1", "Pour", "1"]]), lines: [{ kind: "group", depth: 0, label: "Zone A", count: 1, subtotals: {} }, ...report([["r1", "Pour", "1"]]).lines] };
  assert.equal(reportCsv(grouped), "Task,Cost\r\nPour,1\r\n");
});

test("⛔ compareDashboards: a widget that LOSES or GAINS its result says so (owner's ruling)", () => {
  const quality = (on: boolean): WidgetData => ({ kind: "quality", summary: on ? { passed: 10, failed: 1, notApplicable: 0, checks: [] } : null, notes: on ? [] : ["This sheet has no schedule, so there is nothing to check."] });
  const reportWidget = (rows: number | null): WidgetData => ({ kind: "report", result: rows === null ? { ok: false, name: "R", error: "No column named Budget." } : { ...report([]), rowCount: rows }, notes: [] });
  const off = compareDashboards(dash([{ id: "q", data: quality(true) }, { id: "r", data: reportWidget(4) }]), dash([{ id: "q", data: quality(false) }, { id: "r", data: reportWidget(null) }]));
  assert.deepEqual(off.widgets.map((w) => w.changes), [["had a result, now none (This sheet has no schedule, so there is nothing to check.)"], ["had a result, now none (No column named Budget.)"]]);
  const on = compareDashboards(dash([{ id: "q", data: quality(false) }, { id: "r", data: reportWidget(null) }]), dash([{ id: "q", data: quality(true) }, { id: "r", data: reportWidget(4) }]));
  assert.deepEqual(on.widgets.map((w) => w.changes), [["no result before, now 10 passed, 1 failed"], ["no result before, now 4 rows"]]);
  // ⚠ The control: no result on EITHER side is not a change.
  assert.deepEqual(compareDashboards(dash([{ id: "q", data: quality(false) }]), dash([{ id: "q", data: quality(false) }])).widgets, []);
});
