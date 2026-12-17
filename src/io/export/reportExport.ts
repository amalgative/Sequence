import type { ReportResult } from "../../model/reportRun";
import { cellRef, numberCell, textCell, writeWorkbook } from "./xlsx";

type OkReport = Extract<ReportResult, { ok: true }>;

/**
 * Export a live project report to an `.xlsx` workbook via `writeWorkbook`.
 * Preserves report metadata title row, bold column headers, group subtotals,
 * numeric values for summable columns, and footer summary rows.
 */
export function toReportXlsx(reportName: string, result: OkReport, now = 0): Uint8Array {
  const title = `${reportName || result.name || "Report"} — ${result.rowCount} row${result.rowCount === 1 ? "" : "s"} · ${result.scope}`;
  const cols = result.columns;
  const colCount = Math.max(1, cols.length);
  const rowsXml: string[] = [
    `<row r="1">${textCell(0, 1, title, 1)}</row>`,
    `<row r="2">${cols.map((c, ci) => textCell(ci, 2, c.name, 1)).join("")}</row>`,
  ];

  let rNum = 3;
  for (const line of result.lines) {
    if (line.kind === "group") {
      const cells = cols.map((c, ci) =>
        textCell(ci, rNum, ci === 0 ? `${"  ".repeat(line.depth)}${line.label} (${line.count})` : (line.subtotals[c.id] ?? ""), 1),
      );
      rowsXml.push(`<row r="${rNum}">${cells.join("")}</row>`);
      rNum += 1;
      continue;
    }

    const cells: string[] = [];
    cols.forEach((c, ci) => {
      const raw = line.values[c.id];
      const text = line.text[c.id] ?? "";
      if ((c.type === "number" || c.type === "currency") && typeof raw === "number" && Number.isFinite(raw)) {
        cells.push(numberCell(ci, rNum, raw, c.type === "currency" ? 2 : 0));
      } else {
        const display = ci === 0 && line.depth > 0 ? `${"  ".repeat(line.depth)}${text}` : text;
        cells.push(textCell(ci, rNum, display));
      }
    });
    rowsXml.push(`<row r="${rNum}">${cells.join("")}</row>`);
    rNum += 1;
  }

  if (result.summaries.length > 0) {
    rNum += 1; // blank separator row
    for (const s of result.summaries) {
      const cells = cols.map((c, ci) => {
        if (c.name === s.column) return textCell(ci, rNum, s.value || "—", 1);
        if (ci === 0) return textCell(ci, rNum, `${s.fn} of ${s.column}`, 1);
        return "";
      });
      rowsXml.push(`<row r="${rNum}">${cells.join("")}</row>`);
      rNum += 1;
    }
  }

  return writeWorkbook(
    {
      tabName: reportName || result.name || "Report",
      fallbackName: "Report",
      rowsXml,
      lastRef: cellRef(colCount - 1, Math.max(2, rNum - 1)),
      frozenRows: 2,
      widths: cols.map((_, ci) => (ci === 0 ? 34 : 16)),
    },
    now,
  );
}
