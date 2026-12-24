/**
 * Pure-TS exporter for `amalgative-submittal-package` v1 ZIP archives.
 *
 * Uses Sequence's existing store-only `zip(entries, now)` writer (`./zip`) with zero
 * new dependencies. Archives round-trip cleanly through `parseDraftSubmittalZip`
 * (`src/io/import/draftSubmittalZip.ts`) and open cleanly in Draft and Redline.
 */

import type { SubmittalIndexEntry } from "../../model/suiteInterop";
import { finishScheduleToCsv, summarizeFinishScheduleBudget, type FinishScheduleEntry } from "./finishSchedule";
import { zip, type ZipEntry } from "./zip";

export const SEQUENCE_SUBMITTAL_PACKAGE_FORMAT = "amalgative-submittal-package" as const;
export const SEQUENCE_SUBMITTAL_PACKAGE_VERSION = 1 as const;

export interface SequenceSubmittalSheetRow {
  readonly number: string;
  readonly name: string;
  readonly viewports: number;
}

export interface SequenceSubmittalZipInput {
  readonly projectName: string;
  readonly projectNumber?: string;
  readonly generatedAt?: string;
  readonly now?: number;
  readonly entries: readonly SubmittalIndexEntry[];
  readonly composedSheets?: readonly SequenceSubmittalSheetRow[];
  readonly finishEntries?: readonly FinishScheduleEntry[];
  readonly finishBoardName?: string;
  readonly specItemsCount?: number;
  readonly transmittalPdf?: Uint8Array | null;
  readonly designBoardSheetsPdf?: Uint8Array | null;
}

export interface BuiltSequenceSubmittalZip {
  readonly bytes: Uint8Array;
  readonly entryNames: readonly string[];
  readonly sheetCount: number;
  readonly submittalCount: number;
  readonly finishCount: number;
}

const ENC = new TextEncoder();

function csvCell(value: string): string {
  const s = String(value ?? "").replace(/\r?\n/g, " ");
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function buildSheetsIndexCsv(rows: readonly SequenceSubmittalSheetRow[]): string {
  const lines = ["Number,Name,Viewports"];
  for (const r of rows) {
    lines.push([csvCell(r.number), csvCell(r.name), String(Math.max(0, Math.round(r.viewports)))].join(","));
  }
  return lines.join("\r\n");
}

function buildSubmittalLogCsv(entries: readonly SubmittalIndexEntry[]): string {
  const lines = ["Number,Title,Revision,Date,Status"];
  for (const e of entries) {
    const number = e.sheetNo || e.rowId;
    const title = e.documentName || e.rowTitle || number;
    const status = e.approval || e.status || "";
    lines.push([csvCell(number), csvCell(title), csvCell(e.revision), csvCell(e.scheduledDate), csvCell(status)].join(","));
  }
  return lines.join("\r\n");
}

/**
 * Build a deterministic `amalgative-submittal-package` v1 ZIP archive from
 * Sequence submittal index rows, optional composed Design Board sheets,
 * optional Finish / FF&E Schedule CSV, and optional PDF deliverables.
 */
export function buildSequenceSubmittalZip(input: SequenceSubmittalZipInput): BuiltSequenceSubmittalZip {
  const nowMs = input.now ?? Date.now();
  const generatedAt = input.generatedAt ?? new Date(nowMs).toISOString();
  const finishEntries = input.finishEntries ?? [];
  const finishSummary = summarizeFinishScheduleBudget(finishEntries);

  const seenSheets = new Set<string>();
  const sheetRows: SequenceSubmittalSheetRow[] = [];
  const addSheet = (number: string, name: string, viewports: number) => {
    const num = number.trim();
    const nm = (name || num).trim();
    if (!num && !nm) return;
    const key = `${num.toLowerCase()}::${nm.toLowerCase()}`;
    if (seenSheets.has(key)) return;
    seenSheets.add(key);
    sheetRows.push({ number: num, name: nm, viewports });
  };

  for (const e of input.entries) {
    addSheet(e.sheetNo || e.rowId, e.documentName || e.rowTitle || e.sheetName, 1);
  }
  for (const s of input.composedSheets ?? []) {
    addSheet(s.number, s.name, s.viewports);
  }

  const manifest = {
    format: SEQUENCE_SUBMITTAL_PACKAGE_FORMAT,
    version: SEQUENCE_SUBMITTAL_PACKAGE_VERSION,
    generator: "amalgative-sequence",
    projectName: input.projectName || "Amalgative Sequence Project",
    projectNumber: input.projectNumber ?? "",
    generatedAt,
    counts: {
      levels: 0,
      elements: finishEntries.length,
      views: input.composedSheets?.length ?? sheetRows.length,
      sheets: sheetRows.length,
      specItems: input.specItemsCount ?? finishEntries.filter((f) => f.specKey.trim().length > 0).length,
      takeoffGrandTotal: Number(finishSummary.totalUnitCost.toFixed(2)),
    },
  };

  const zipEntries: ZipEntry[] = [
    { name: "manifest.json", data: ENC.encode(JSON.stringify(manifest, null, 2)) },
    { name: "sheets-index.csv", data: ENC.encode(buildSheetsIndexCsv(sheetRows)) },
    { name: "submittal-log.csv", data: ENC.encode(buildSubmittalLogCsv(input.entries)) },
  ];

  if (finishEntries.length > 0) {
    const csv = finishScheduleToCsv(finishEntries, input.finishBoardName || "Design Board");
    zipEntries.push({ name: "finish-schedule.csv", data: ENC.encode(csv) });
  }
  if (input.transmittalPdf && input.transmittalPdf.byteLength > 0) {
    zipEntries.push({ name: "transmittal-cover.pdf", data: input.transmittalPdf });
  }
  if (input.designBoardSheetsPdf && input.designBoardSheetsPdf.byteLength > 0) {
    zipEntries.push({ name: "design-board-sheets.pdf", data: input.designBoardSheetsPdf });
  }

  return {
    bytes: zip(zipEntries, nowMs),
    entryNames: zipEntries.map((e) => e.name),
    sheetCount: sheetRows.length,
    submittalCount: input.entries.length,
    finishCount: finishEntries.length,
  };
}
