import { CHECK_STATUS_TEXT, qualityScore, type CheckResult } from "../engine/schedule/quality";
import type { PackPageSize } from "../model/pack";
import type { MeasureText, PlottedPage } from "./draw";
import { tablePages, type PackTable } from "./packPages";

function csvCell(v: string): string {
  return /[,"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/**
 * Format schedule health / DCMA 14-point checks as RFC 4180 CSV with summary lines
 * and flagged row numbers for offline review.
 */
export function qualityChecksToCsv(
  sheetName: string,
  checks: readonly CheckResult[],
  rowNumberOf: (rowId: string) => number,
): string {
  const score = qualityScore([...checks]);
  const lines: string[] = [];
  lines.push(["Schedule Health Scorecard", sheetName || "Untitled", `${score.passed} of ${score.ran} passed`].map(csvCell).join(","));
  lines.push(["Ref", "Check", "Status", "Value", "Threshold", "Flagged Rows", "Note"].map(csvCell).join(","));
  for (const c of checks) {
    const statusLabel = CHECK_STATUS_TEXT[c.status];
    const valueText =
      c.status === "notApplicable" || c.status === "deselected"
        ? statusLabel
        : c.value === undefined
          ? ""
          : `${c.value}${c.threshold.includes("%") ? "%" : ""}`;
    const flagged = c.rows
      .map((id) => rowNumberOf(id))
      .filter((n) => n > 0)
      .join(" ");
    lines.push(
      [c.ref, c.name, statusLabel, valueText, c.threshold, flagged, c.note ?? ""]
        .map((x) => csvCell(String(x)))
        .join(","),
    );
  }
  return lines.join("\r\n");
}

/** Build a `PackTable` representation of schedule health checks for paginated vector output. */
export function qualityChecksTable(
  sheetName: string,
  checks: readonly CheckResult[],
  rowNumberOf: (rowId: string) => number = () => 0,
): PackTable {
  const score = qualityScore([...checks]);
  const notes = [
    `${score.passed} of ${score.ran} passed · ${score.failed} failed` +
      (score.notApplicable > 0 ? ` · ${score.notApplicable} could not run` : "") +
      (score.deselected > 0 ? ` · ${score.deselected} switched off` : ""),
  ];
  return {
    title: `${sheetName || "Schedule"} — Health Scorecard`,
    notes,
    columns: [
      { name: "Ref", width: 0.7, align: "left" },
      { name: "Check", width: 2.3, align: "left" },
      { name: "Status", width: 1.0, align: "left" },
      { name: "Measured", width: 1.0, align: "right" },
      { name: "Target", width: 1.5, align: "left" },
      { name: "Rows / Note", width: 2.5, align: "left" },
    ],
    rows: checks.map((c) => {
      const statusLabel = CHECK_STATUS_TEXT[c.status];
      const measured =
        c.status === "notApplicable" || c.status === "deselected"
          ? statusLabel
          : c.value === undefined
            ? "—"
            : `${c.value}${c.threshold.includes("%") ? "%" : ""}`;
      const nums = c.rows
        .slice(0, 12)
        .map((id) => rowNumberOf(id))
        .filter((n) => n > 0);
      const rowText = nums.length
        ? `Rows ${nums.join(", ")}${c.rows.length > 12 ? ` (+${c.rows.length - 12})` : ""}`
        : "";
      const detail = [rowText, c.note ?? ""].filter(Boolean).join(" — ");
      return {
        cells: [c.ref, c.name, statusLabel, measured, c.threshold, detail],
        bold: c.status === "fail",
      };
    }),
    empty: "No quality checks available.",
  };
}

/** Plot schedule health checks into vector `PlottedPage[]` for direct PDF export. */
export function qualityChecksToPdfPages(
  sheetName: string,
  checks: readonly CheckResult[],
  opts: {
    family: string;
    measure?: MeasureText;
    size?: PackPageSize;
    accent?: string;
    rowNumberOf?: (rowId: string) => number;
  },
): PlottedPage[] {
  return tablePages({
    table: qualityChecksTable(sheetName, checks, opts.rowNumberOf),
    style: {
      size: opts.size ?? "A4 landscape",
      family: opts.family,
      measure: opts.measure,
      accent: opts.accent,
    },
  });
}
