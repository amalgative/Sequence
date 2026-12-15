/**
 * Which columns a flat export (CSV, XLSX) writes when the caller names none — the ONE answer both
 * use, so a spreadsheet and a delimited file of the same sheet cannot disagree about it.
 *
 * Every column not hidden — and **the Splits column whenever a task on the sheet is paused**.
 *
 * ⚠⚠ Splits ships HIDDEN (`model/factory.ts` says why: a column of blanks on every programme is
 * noise), and "hidden columns are left out" would then drop every pause from every flat export. A
 * pause is not a display preference: it is schedule logic, the reason a task finishes when it does,
 * and a file without it re-imports as a task that runs straight through and finishes early. So the
 * column comes along exactly when it holds something, and the importers read it back by name.
 * ⚠ A caller that names its columns gets those and only those — that is a choice, not a default.
 */
import { findSystemColumn, type Column } from "../../model/column";
import type { Sheet } from "../../model/sheet";
import type { ReportBuilder } from "../fidelity";

/** Rows whose Splits cell holds anything — what makes the column travel. */
export function pausedRowCount(sheet: Sheet): number {
  const col = findSystemColumn(sheet.columns, "splits");
  if (!col) return 0;
  return sheet.rows.filter((r) => {
    const v = r.cells[col.id];
    return v !== undefined && v !== null && String(v).trim() !== "";
  }).length;
}

export function defaultExportColumns(sheet: Sheet): Column[] {
  const splits = pausedRowCount(sheet) > 0 ? findSystemColumn(sheet.columns, "splits") : undefined;
  return sheet.columns.filter((c) => !c.hidden || c === splits);
}

/**
 * The report's line about pauses: carried as the Splits column's text, or — when a caller chose
 * columns without it — said to be missing, because the dates in the file still include them.
 */
export function reportPauses(report: ReportBuilder, sheet: Sheet, columns: readonly Column[]): void {
  const paused = pausedRowCount(sheet);
  if (paused === 0) return;
  if (columns.some((c) => c.system === "splits")) {
    report.carried("Split tasks", paused);
  } else {
    report.dropped(
      "Split tasks",
      "The Splits column was not among the columns exported, so the pauses are not in this file — the dates still include them. Add the Splits column to keep them.",
      paused,
    );
  }
}
