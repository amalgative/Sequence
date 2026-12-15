/**
 * Compare scenarios, written out — the summary table and the per-task differences as one sheet,
 * CSV or XLSX. Both formats are drawn from ONE table (`comparisonTable`), so the two files cannot
 * disagree about a figure or a heading.
 *
 * ⚠ Numbers stay numbers (a finish change of -3 is summable in a spreadsheet); dates are written
 * as the text they read on screen, as the look-ahead workbook does.
 */

// ⚠ Types only — `io` may not reach `engine` at runtime (architecture.test.ts). The words for a
// task's change come in as `describe`, which the caller takes from `engine/scenarioCompare.ts`.
import type { ScenarioComparison, TaskDiff } from "../../engine/scenarioCompare";
import { csvCell } from "../../model/historyExport";
import { cellRef, numberCell, textCell, writeWorkbook } from "./xlsx";

export type Cell = string | number | null;

/** The comparison as rows of cells: the summary, a blank row, then the task list. */
export interface TableOptions {
  onlyChanged?: boolean;
  title?: string;
  /** A task's change in words — `describeTaskDiff`. */
  describe: (d: TaskDiff) => string;
}

export function comparisonTable(cmp: ScenarioComparison, opts: TableOptions): Cell[][] {
  const sides = cmp.sides;
  const ref = (v: Cell, i: number): Cell => (i === 0 ? null : v);
  const out: Cell[][] = [];
  out.push([opts.title ?? `Compare scenarios — measured against ${sides[0]?.name ?? ""}`]);
  out.push(["", ...sides.map((s) => s.name)]);
  out.push(["Finish", ...sides.map((s) => s.blocked ? "does not schedule" : s.finish)]);
  out.push(["Finish change (days)", ...sides.map((s, i) => ref(s.finishDeltaDays, i))]);
  out.push(["Critical path float (days)", ...sides.map((s) => s.criticalFloat)]);
  out.push(["Critical tasks", ...sides.map((s) => s.criticalCount)]);
  out.push(["Became critical", ...sides.map((s, i) => ref(s.blocked ? null : s.becameCritical, i))]);
  out.push(["No longer critical", ...sides.map((s, i) => ref(s.blocked ? null : s.leftCritical, i))]);
  out.push(["Cost", ...sides.map((s) => s.cost)]);
  out.push(["Cost change", ...sides.map((s, i) => ref(s.costDelta, i))]);
  // Cost codes: every code any side carries, in the first carrying side's order.
  const codeRows = new Map<string, string>();
  for (const s of sides) for (const c of s.costByCode ?? []) if (!codeRows.has(c.codeId)) codeRows.set(c.codeId, c.label);
  for (const [codeId, label] of codeRows) {
    const totals = sides.map((s) => s.costByCode?.find((c) => c.codeId === codeId)?.total ?? null);
    if (totals.every((t) => t === null || t === 0)) continue;
    out.push([`Cost — ${label}`, ...totals]);
  }
  out.push(["Tasks changed", ...sides.map((s, i) => ref(s.blocked ? null : s.changedCount, i))]);
  out.push([]);

  const others = sides.slice(1);
  out.push([
    "Task",
    ...sides.flatMap((s) => [`${s.name} start`, `${s.name} finish`, `${s.name} duration (days)`, `${s.name} float (days)`]),
    ...others.map((s) => `${s.name}: what changed`),
  ]);
  for (const t of cmp.tasks) {
    if (opts.onlyChanged && !t.changed) continue;
    out.push([
      t.name,
      ...t.states.flatMap((st) => (st ? [st.start, st.finish, st.durationDays, st.totalFloat] : [null, null, null, null])),
      ...t.diffs.slice(1).map((d) => opts.describe(d)),
    ]);
  }
  return out;
}

export function comparisonCsv(cmp: ScenarioComparison, opts: TableOptions): string {
  return (
    comparisonTable(cmp, opts)
      .map((row) => row.map((c) => (typeof c === "number" ? String(c) : csvCell(c ?? ""))).join(","))
      .join("\r\n") + "\r\n"
  );
}

export function comparisonXlsx(
  cmp: ScenarioComparison,
  now: number,
  opts: TableOptions & { tabName?: string },
): Uint8Array {
  const table = comparisonTable(cmp, opts);
  const width = Math.max(...table.map((r) => r.length));
  // Bold: the title, the summary's header row, and the task list's header row.
  const taskHeader = table.findIndex((r) => r[0] === "Task");
  const bold = new Set([0, 1, taskHeader]);
  const rowsXml = table.map((row, i) => {
    const n = i + 1;
    const cells = row.map((c, col) => {
      if (c === null || c === "") return "";
      if (typeof c === "number") return numberCell(col, n, c);
      return textCell(col, n, c, bold.has(i) || (col === 0 && i < taskHeader) ? 1 : undefined);
    });
    return `<row r="${n}">${cells.join("")}</row>`;
  });
  return writeWorkbook(
    {
      tabName: opts.tabName ?? "Compare scenarios",
      fallbackName: "Compare scenarios",
      rowsXml,
      lastRef: cellRef(Math.max(0, width - 1), table.length),
      frozenRows: 2,
      widths: [32, ...Array.from({ length: Math.max(0, width - 1) }, () => 14)],
    },
    now,
  );
}
