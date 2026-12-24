/**
 * Pure-TS parser & validator for Amalgative Draft `amalgative-submittal-package` v1
 * ZIP archives (`Amalgative Draft/src/bim/io/submittalPackage.ts`).
 *
 * Uses Sequence's existing `readZip` (platform `DecompressionStream("deflate-raw")`)
 * so Draft submittal/permit bundles import directly into the Documents Register and
 * Design Board with zero new dependencies.
 */

import { readZip } from "./zipRead";

export const SUBMITTAL_PACKAGE_FORMAT = "amalgative-submittal-package" as const;
export const SUBMITTAL_PACKAGE_VERSION = 1 as const;

export interface DraftSubmittalCounts {
  readonly levels: number;
  readonly elements: number;
  readonly views: number;
  readonly sheets: number;
  readonly specItems: number;
  readonly takeoffGrandTotal: number;
}

export interface DraftSubmittalManifest {
  readonly format: typeof SUBMITTAL_PACKAGE_FORMAT;
  readonly version: typeof SUBMITTAL_PACKAGE_VERSION;
  readonly projectName: string;
  readonly projectNumber: string;
  readonly generatedAt: string;
  readonly counts: DraftSubmittalCounts;
}

export interface DraftSubmittalSheetRow {
  readonly number: string;
  readonly name: string;
  readonly viewports: number;
}

export interface DraftSubmittalElementSummaryRow {
  readonly category: string;
  readonly count: number;
}

export interface DraftSubmittalLogRow {
  readonly id: string;
  readonly title: string;
  readonly revision: string;
  readonly date: string;
  readonly status: string;
}

export interface ParsedDraftSubmittalZip {
  readonly manifest: DraftSubmittalManifest;
  readonly sheets: readonly DraftSubmittalSheetRow[];
  readonly elementSummary: readonly DraftSubmittalElementSummaryRow[];
  readonly submittalLog: readonly DraftSubmittalLogRow[];
  readonly submittalLogCsv: string | null;
  readonly quantityTakeoffCsv: string | null;
  readonly entryNames: readonly string[];
}

const DEC = new TextDecoder("utf-8", { fatal: false });

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function asFiniteNumber(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function parseDraftSubmittalManifest(raw: unknown): DraftSubmittalManifest {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid Draft submittal package manifest: expected a JSON object.");
  }
  const obj = raw as Record<string, unknown>;
  if (obj.format !== SUBMITTAL_PACKAGE_FORMAT) {
    throw new Error(`Unsupported submittal package format: ${String(obj.format ?? "missing")}.`);
  }
  if (obj.version !== SUBMITTAL_PACKAGE_VERSION) {
    throw new Error(`Unsupported submittal package version: ${String(obj.version ?? "missing")}.`);
  }
  const rawCounts = obj.counts && typeof obj.counts === "object" ? (obj.counts as Record<string, unknown>) : {};
  return {
    format: SUBMITTAL_PACKAGE_FORMAT,
    version: SUBMITTAL_PACKAGE_VERSION,
    projectName: typeof obj.projectName === "string" ? obj.projectName : "",
    projectNumber: typeof obj.projectNumber === "string" ? obj.projectNumber : "",
    generatedAt: typeof obj.generatedAt === "string" ? obj.generatedAt : "",
    counts: {
      levels: asFiniteNumber(rawCounts.levels),
      elements: asFiniteNumber(rawCounts.elements),
      views: asFiniteNumber(rawCounts.views),
      sheets: asFiniteNumber(rawCounts.sheets),
      specItems: asFiniteNumber(rawCounts.specItems),
      takeoffGrandTotal: asFiniteNumber(rawCounts.takeoffGrandTotal),
    },
  };
}

/** Parse and validate an `amalgative-submittal-package` v1 ZIP archive from Amalgative Draft. */
export async function parseDraftSubmittalZip(bytes: Uint8Array): Promise<ParsedDraftSubmittalZip> {
  const zip = await readZip(bytes);
  const manifestBytes = zip.files.get("manifest.json");
  if (!manifestBytes) {
    throw new Error("Draft submittal package is missing manifest.json.");
  }
  let manifestJson: unknown;
  try {
    manifestJson = JSON.parse(DEC.decode(manifestBytes));
  } catch (e) {
    throw new Error(`Could not parse manifest.json: ${e instanceof Error ? e.message : String(e)}`);
  }
  const manifest = parseDraftSubmittalManifest(manifestJson);

  const sheets: DraftSubmittalSheetRow[] = [];
  const sheetsBytes = zip.files.get("sheets-index.csv");
  if (sheetsBytes) {
    const rows = parseCsvRows(DEC.decode(sheetsBytes));
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i]!;
      const num = (r[0] ?? "").trim();
      const name = (r[1] ?? "").trim();
      if (!num && !name) continue;
      sheets.push({ number: num, name: name || num, viewports: asFiniteNumber(r[2]) });
    }
  }

  const elementSummary: DraftSubmittalElementSummaryRow[] = [];
  const summaryBytes = zip.files.get("elements-summary.csv");
  if (summaryBytes) {
    const rows = parseCsvRows(DEC.decode(summaryBytes));
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i]!;
      const category = (r[0] ?? "").trim();
      if (!category) continue;
      elementSummary.push({ category, count: asFiniteNumber(r[1]) });
    }
  }

  const submittalLogBytes = zip.files.get("submittal-log.csv");
  const submittalLogCsv = submittalLogBytes ? DEC.decode(submittalLogBytes) : null;
  const submittalLog: DraftSubmittalLogRow[] = [];
  if (submittalLogCsv) {
    const rows = parseCsvRows(submittalLogCsv);
    const hdr = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
    const idxOf = (...names: string[]) => hdr.findIndex((h) => names.some((n) => h.includes(n)));
    const idCol = idxOf("number", "no", "id", "sheet");
    const titleCol = idxOf("title", "name", "description", "section");
    const revCol = idxOf("rev");
    const dateCol = idxOf("date", "issued");
    const statusCol = idxOf("status");
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i]!;
      const id = (r[idCol >= 0 ? idCol : 0] ?? "").trim();
      const title = (r[titleCol >= 0 ? titleCol : 1] ?? "").trim();
      if (!id && !title) continue;
      submittalLog.push({
        id,
        title: title || id,
        revision: revCol >= 0 ? (r[revCol] ?? "").trim() : "",
        date: dateCol >= 0 ? (r[dateCol] ?? "").trim() : "",
        status: statusCol >= 0 ? (r[statusCol] ?? "").trim() : "",
      });
    }
  }

  const takeoffBytes = zip.files.get("quantity-takeoff.csv");
  return {
    manifest,
    sheets,
    elementSummary,
    submittalLog,
    submittalLogCsv,
    quantityTakeoffCsv: takeoffBytes ? DEC.decode(takeoffBytes) : null,
    entryNames: [...zip.files.keys()].sort(),
  };
}
