/**
 * Lazy-loaded parser for Amalgative Redline 5D AIA G702/G703 Bid Workbooks
 * supporting JSON, RFC-4180 CSV, and formula-driven OOXML `.xlsx` exports
 * (`buildAiaG702G703Xlsx` in Redline's `bidWorkbook5d.ts`).
 */

import { readZip, partText } from "./zipRead";
import {
  buildRedlineAiaG703ScheduleFromRows,
  parseRedline5dSovInput,
  type RedlineAiaG703Row,
  type RedlineAiaG703Schedule,
} from "../../model/suiteInterop";

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function unescapeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function colRefToIndex(ref: string): number {
  const m = /^([A-Z]+)/i.exec(ref);
  if (!m) return -1;
  const letters = m[1]!.toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseSharedStrings(xml: string | null | undefined): string[] {
  if (!xml) return [];
  const out: string[] = [];
  for (const m of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    const parts = [...m[1]!.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unescapeXml(t[1]!));
    out.push(parts.join(""));
  }
  return out;
}

function parseSheetGrid(xml: string, sharedStrings: readonly string[]): string[][] {
  const grid: string[][] = [];
  for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const rowBody = rowMatch[1]!;
    const cells: string[] = [];
    let cursor = 0;
    for (const cMatch of rowBody.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attrs = cMatch[1]!;
      const body = cMatch[2]!;
      const refM = /\br="([A-Z]+\d+)"/i.exec(attrs);
      const colIdx = refM ? colRefToIndex(refM[1]!) : cursor;
      const tM = /\bt="([^"]+)"/.exec(attrs);
      const cellType = tM?.[1] ?? "";

      let val = "";
      if (cellType === "inlineStr") {
        val = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unescapeXml(t[1]!)).join("");
      } else if (cellType === "s") {
        const vM = /<v>([\s\S]*?)<\/v>/.exec(body);
        const sIdx = vM ? Number(vM[1]) : -1;
        val = Number.isInteger(sIdx) && sIdx >= 0 && sIdx < sharedStrings.length ? sharedStrings[sIdx]! : "";
      } else {
        const vM = /<v>([\s\S]*?)<\/v>/.exec(body);
        val = vM ? unescapeXml(vM[1]!).trim() : "";
      }

      if (colIdx >= 0) {
        while (cells.length <= colIdx) cells.push("");
        cells[colIdx] = val;
        cursor = colIdx + 1;
      }
    }
    if (cells.some((c) => c.trim() !== "")) grid.push(cells);
  }
  return grid;
}

function resolveWorkbookSheetParts(workbookXml: string, relsXml: string | null | undefined): Map<string, string> {
  const relById = new Map<string, string>();
  if (relsXml) {
    for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
      const tag = m[0]!;
      const id = /\bId="([^"]+)"/.exec(tag)?.[1];
      const target = /\bTarget="([^"]+)"/.exec(tag)?.[1];
      if (id && target) {
        const clean = target.replace(/^\/+/, "");
        relById.set(id, clean.startsWith("xl/") ? clean : `xl/${clean}`);
      }
    }
  }
  const byName = new Map<string, string>();
  let idx = 0;
  for (const m of workbookXml.matchAll(/<sheet\b[^>]*>/g)) {
    idx++;
    const tag = m[0]!;
    const name = unescapeXml(/\bname="([^"]+)"/.exec(tag)?.[1] ?? `Sheet${idx}`);
    const rId = /\br:id="([^"]+)"/.exec(tag)?.[1];
    const part = (rId && relById.get(rId)) || `xl/worksheets/sheet${idx}.xml`;
    byName.set(name, part);
  }
  return byName;
}

function numCell(raw: string | undefined): number {
  const cleaned = (raw ?? "").replace(/[$,\s]/g, "");
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

async function parseRedline5dSovXlsx(base64: string): Promise<
  | { ok: true; format: "xlsx"; schedule: RedlineAiaG703Schedule }
  | { ok: false; error: string }
> {
  let bytes: Uint8Array;
  try {
    bytes = decodeBase64(base64);
  } catch {
    return { ok: false, error: "Redline 5D SOV .xlsx payload is not valid base64." };
  }

  let zip;
  try {
    zip = await readZip(bytes);
  } catch (err) {
    return { ok: false, error: `Could not read .xlsx archive: ${err instanceof Error ? err.message : String(err)}` };
  }

  const wbXml = partText(zip, "xl/workbook.xml");
  if (!wbXml) return { ok: false, error: "Workbook is missing xl/workbook.xml." };
  const relsXml = partText(zip, "xl/_rels/workbook.xml.rels");
  const sharedStrings = parseSharedStrings(partText(zip, "xl/sharedStrings.xml"));
  const parts = resolveWorkbookSheetParts(wbXml, relsXml);

  let g703Part: string | undefined;
  let g702Part: string | undefined;
  for (const [name, part] of parts) {
    if (/g703|continuation|schedule of values|\bsov\b/i.test(name) && !g703Part) g703Part = part;
    if (/g702|summary/i.test(name) && !g702Part) g702Part = part;
  }
  if (!g703Part) {
    g703Part = [...parts.values()][0];
  }
  const g703Xml = g703Part ? partText(zip, g703Part) : null;
  if (!g703Xml) return { ok: false, error: "Could not locate G703 Continuation sheet in .xlsx workbook." };

  let projectTitle = "Project Schedule of Values";
  let generatedAt = "";
  let regionalFactor = 1;
  let retainagePct = 10;

  if (g702Part) {
    const g702Xml = partText(zip, g702Part);
    if (g702Xml) {
      const g702Grid = parseSheetGrid(g702Xml, sharedStrings);
      for (const row of g702Grid) {
        const k = (row[0] ?? "").trim().toLowerCase();
        const v = (row[1] ?? "").trim();
        if (!v) continue;
        if (k.includes("g702") || k.includes("payment summary")) projectTitle = v;
        else if (k === "date") generatedAt = v;
        else if (k.includes("regional")) {
          const rf = Number(v);
          if (Number.isFinite(rf) && rf > 0) regionalFactor = rf;
        } else if (k.includes("retainage") && k.includes("%")) {
          const rp = Number(v.replace(/%/g, ""));
          if (Number.isFinite(rp) && rp >= 0 && rp <= 100) retainagePct = rp;
        }
      }
    }
  }

  const grid = parseSheetGrid(g703Xml, sharedStrings);
  if (grid.length < 2) {
    return { ok: false, error: "G703 Continuation worksheet has no data rows." };
  }
  const headers = grid[0]!.map((h) => h.trim().toLowerCase());
  const findCol = (...patterns: (string | RegExp)[]) =>
    headers.findIndex((h) => patterns.some((p) => (typeof p === "string" ? h === p : p.test(h))));

  const itemIdx = findCol("item no.", "item no", "item", "#");
  const csiIdx = findCol("csi code", "csi", "cost code");
  const descIdx = findCol("description of work", "description", "work item", "name");
  const valIdx = findCol("scheduled value", "value", "amount");
  const laborIdx = findCol("labor", "labor cost");
  const matIdx = findCol("material", "material cost");
  const equipIdx = findCol("equipment", "equipment cost");
  const subIdx = findCol("subcontractor", "sub", "sub cost");
  const compIdx = findCol("work completed", "completed", "this period");
  const balIdx = findCol("balance to finish", "balance");
  const retIdx = findCol(/^retainage/);

  if (descIdx === -1 || valIdx === -1) {
    return {
      ok: false,
      error: "G703 Continuation worksheet is missing Description of Work or Scheduled Value columns.",
    };
  }

  if (retIdx >= 0) {
    const rm = /\((\d+(?:\.\d+)?)%\)/.exec(headers[retIdx]!);
    if (rm) {
      const rp = Number(rm[1]);
      if (Number.isFinite(rp) && rp >= 0 && rp <= 100) retainagePct = rp;
    }
  }

  const rows: RedlineAiaG703Row[] = [];
  for (let r = 1; r < grid.length; r++) {
    const cells = grid[r]!;
    const cell = (idx: number) => (idx >= 0 && idx < cells.length ? (cells[idx] ?? "").trim() : "");
    const itemNo = cell(itemIdx);
    if (itemNo.toUpperCase() === "TOTAL") {
      if (projectTitle === "Project Schedule of Values" && cell(descIdx)) {
        projectTitle = cell(descIdx);
      }
      continue;
    }
    const description = cell(descIdx);
    if (!description) continue;
    const scheduledValue = numCell(cell(valIdx));
    const workCompleted = numCell(cell(compIdx));
    const balanceToFinish = balIdx >= 0 && cell(balIdx) ? numCell(cell(balIdx)) : scheduledValue - workCompleted;
    const retainage =
      retIdx >= 0 && cell(retIdx) ? numCell(cell(retIdx)) : Math.round(scheduledValue * retainagePct) / 100;
    rows.push({
      itemNo: itemNo || String(rows.length + 1).padStart(2, "0"),
      csiCode: cell(csiIdx) || "00 00 00",
      description,
      scheduledValue,
      laborCost: numCell(cell(laborIdx)),
      materialCost: numCell(cell(matIdx)),
      equipmentCost: numCell(cell(equipIdx)),
      subCost: numCell(cell(subIdx)),
      workCompleted,
      balanceToFinish,
      retainage,
    });
  }

  if (rows.length === 0) {
    return { ok: false, error: "G703 Continuation worksheet contains no SOV line items." };
  }

  return {
    ok: true,
    format: "xlsx",
    schedule: buildRedlineAiaG703ScheduleFromRows({
      projectTitle,
      generatedAt,
      regionalFactor,
      retainagePct,
      rows,
    }),
  };
}

export async function parseRedline5dSovPayload(args: {
  payload?: string;
  base64?: string;
  fileName?: string;
}): Promise<
  | { ok: true; format: "json" | "csv" | "xlsx"; schedule: RedlineAiaG703Schedule }
  | { ok: false; error: string }
> {
  if (args.base64 && args.base64.trim()) {
    return parseRedline5dSovXlsx(args.base64.trim());
  }
  if (args.payload && args.payload.trim()) {
    return parseRedline5dSovInput(args.payload);
  }
  return { ok: false, error: "Provide a Redline 5D SOV JSON/CSV payload or base64 .xlsx workbook." };
}
