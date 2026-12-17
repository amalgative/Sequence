import type { PackPageSize } from "../model/pack";
import type { ReportResult } from "../model/reportRun";
import type { MeasureText, PlottedPage } from "./draw";
import { tablePages, type PackTable } from "./packPages";

/**
 * Turn a §12.1 `ReportResult` into a single formatted table structure (`PackTable`),
 * shared by frozen Report Packs and direct live-report PDF exports.
 */
export function reportTable(title: string, result: ReportResult): PackTable {
  if (!result.ok) {
    return { title, notes: [], columns: [{ name: "", width: 1 }], rows: [], empty: result.error };
  }
  const cols = result.columns;
  return {
    title,
    notes: [
      `${result.rowCount} row${result.rowCount === 1 ? "" : "s"} · ${result.scope}`,
      ...result.problems.map((p) => `⚠ ${p}`),
    ],
    columns: cols.map((c, i) => ({
      name: c.name,
      width: i === 0 ? 3 : 1.4,
      align: /number|currency|percent|duration/.test(c.type) ? "right" : "left",
    })),
    rows: [
      ...result.lines.map((l) =>
        l.kind === "group"
          ? { cells: cols.map((c, i) => (i === 0 ? `${l.label} (${l.count})` : (l.subtotals[c.id] ?? ""))), bold: true }
          : { cells: cols.map((c) => l.text[c.id] ?? "") },
      ),
      ...result.summaries.map((s) => ({
        cells: cols.map((c, i) => (c.name === s.column ? s.value : i === 0 ? `${s.fn} of ${s.column}` : "")),
        bold: true,
      })),
    ],
    empty: "No rows match this report.",
  };
}

/** Plot a live report result into vector `PlottedPage[]` for direct PDF export. */
export function reportToPdfPages(
  title: string,
  result: ReportResult,
  opts: { family: string; measure?: MeasureText; size?: PackPageSize; accent?: string },
): PlottedPage[] {
  return tablePages({
    table: reportTable(title, result),
    style: {
      size: opts.size ?? "A4 landscape",
      family: opts.family,
      measure: opts.measure,
      accent: opts.accent,
    },
  });
}
