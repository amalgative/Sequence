import type { Sheet } from "../../model";
import type { DetectedImportFormat, ImportPreviewSummary } from "../../model/importPreviewTypes";
import type { FidelityReport } from "../fidelity";
import { importDelimited } from "./csv";
import { importScheduleXml } from "./scheduleXml";
import { importXer } from "./xer";
import { importProjectXlsx } from "./xlsx";

export type { DetectedImportFormat, ImportPreviewSummary };

export function detectImportFormat(filename: string, bytes: Uint8Array): DetectedImportFormat {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith(".xer")) return "xer";
  if (lower.endsWith(".xlsx")) return "xlsx";
  if (lower.endsWith(".xml")) return "xml";
  if (lower.endsWith(".tsv") || lower.endsWith(".txt")) return "tsv";
  if (lower.endsWith(".csv")) return "csv";

  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) return "xlsx";
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, 256)).trimStart();
  if (head.startsWith("ERMHDR")) return "xer";
  if (head.startsWith("<?xml") || head.startsWith("<Project")) return "xml";
  if (head.includes("\t")) return "tsv";
  if (head.includes(",")) return "csv";
  return "unknown";
}

function summarizeWarnings(report: FidelityReport): string[] {
  const out: string[] = [];
  for (const e of report.entries) {
    if (e.level === "approximated" || e.level === "dropped") {
      out.push(`${e.level}: ${e.what} (${e.count})${e.detail ? ` — ${e.detail}` : ""}`);
    }
  }
  for (const f of report.failures.slice(0, 6)) {
    out.push(`Line ${f.line}: ${f.reason}`);
  }
  if (report.failures.length > 6) {
    out.push(`+${report.failures.length - 6} additional read warning(s).`);
  }
  return out.slice(0, 12);
}

function countDependencies(sheets: readonly Sheet[]): number {
  let count = 0;
  for (const s of sheets) {
    const predCol = s.columns.find((c) => c.system === "predecessors");
    if (!predCol) continue;
    for (const r of s.rows) {
      const v = r.cells[predCol.id];
      if (Array.isArray(v)) count += v.length;
      else if (typeof v === "string" && v.trim()) count += v.split(",").filter((x) => x.trim()).length;
    }
  }
  return count;
}

function sampleTable(sheet: Sheet | undefined): { columnNames: string[]; sampleRows: string[][] } {
  if (!sheet) return { columnNames: [], sampleRows: [] };
  const cols = sheet.columns.filter((c) => !c.hidden).slice(0, 6);
  const shownCols = cols.length > 0 ? cols : sheet.columns.slice(0, 6);
  const columnNames = shownCols.map((c) => c.name);
  const sampleRows = sheet.rows.slice(0, 5).map((row) =>
    shownCols.map((c) => {
      const v = row.cells[c.id];
      if (v === null || v === undefined) return "";
      if (Array.isArray(v)) return `${v.length} item(s)`;
      return String(v);
    }),
  );
  return { columnNames, sampleRows };
}

/**
 * Pure non-mutating inspection pass for CSV/TSV, XLSX, Schedule XML, and XER files.
 */
export async function inspectImportFile(args: {
  filename: string;
  bytes: Uint8Array;
}): Promise<ImportPreviewSummary> {
  const { filename, bytes } = args;
  const format = detectImportFormat(filename, bytes);
  const stem = filename.replace(/\.[^.]+$/, "").trim() || "Imported schedule";

  if (format === "unknown") {
    return {
      filename,
      format,
      sheetCount: 0,
      sheetNames: [],
      rowCount: 0,
      columnNames: [],
      dependencyCount: 0,
      resourceCount: 0,
      warnings: [],
      sampleRows: [],
      canImport: false,
      error: "Unsupported file extension or signature. Supported: .csv, .tsv, .xlsx, .xml, .xer.",
    };
  }

  try {
    if (format === "csv" || format === "tsv") {
      const text = new TextDecoder("utf-8").decode(bytes);
      const { sheet, report } = importDelimited(text, { sheetName: stem });
      const { columnNames, sampleRows } = sampleTable(sheet);
      return {
        filename,
        format,
        sheetCount: 1,
        sheetNames: [sheet.name],
        rowCount: sheet.rows.length,
        columnNames,
        dependencyCount: countDependencies([sheet]),
        resourceCount: 0,
        warnings: summarizeWarnings(report),
        sampleRows,
        canImport: sheet.rows.length > 0,
      };
    }

    if (format === "xer") {
      const text = new TextDecoder("windows-1252").decode(bytes);
      const { sheet, report, resources } = importXer(text);
      const { columnNames, sampleRows } = sampleTable(sheet);
      return {
        filename,
        format,
        sheetCount: 1,
        sheetNames: [sheet.name],
        rowCount: sheet.rows.length,
        columnNames,
        dependencyCount: countDependencies([sheet]),
        resourceCount: resources.length,
        warnings: summarizeWarnings(report),
        sampleRows,
        canImport: true,
      };
    }

    if (format === "xml") {
      const text = new TextDecoder("utf-8").decode(bytes);
      const { sheet, report, resources } = importScheduleXml(text);
      const { columnNames, sampleRows } = sampleTable(sheet);
      return {
        filename,
        format,
        sheetCount: 1,
        sheetNames: [sheet.name],
        rowCount: sheet.rows.length,
        columnNames,
        dependencyCount: countDependencies([sheet]),
        resourceCount: resources.length,
        warnings: summarizeWarnings(report),
        sampleRows,
        canImport: true,
      };
    }

    const imported = await importProjectXlsx(bytes, { sheetName: stem });
    const first = imported.sheets[0];
    const { columnNames, sampleRows } = sampleTable(first);
    const totalRows = imported.sheets.reduce((s, sh) => s + sh.rows.length, 0);
    return {
      filename,
      format: "xlsx",
      sheetCount: imported.sheets.length,
      sheetNames: imported.sheetNames,
      rowCount: totalRows,
      columnNames,
      dependencyCount: countDependencies(imported.sheets),
      resourceCount: 0,
      warnings: summarizeWarnings(imported.report),
      sampleRows,
      canImport: imported.sheets.length > 0,
    };
  } catch (err) {
    return {
      filename,
      format,
      sheetCount: 0,
      sheetNames: [],
      rowCount: 0,
      columnNames: [],
      dependencyCount: 0,
      resourceCount: 0,
      warnings: [],
      sampleRows: [],
      canImport: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
