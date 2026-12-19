/**
 * Design Board Finish / FF&E Specification Schedule export (CSV & styled XLSX).
 *
 * Pure `io/export/` module: imports ONLY types from `../../model` and `../../engine/schedule/types`,
 * plus the shared workbook writer `./xlsx`.
 */

import type { Sheet } from "../../model";
import type { ScheduleResult } from "../../engine/schedule/types";
import type { MoodboardSectionFrame } from "../../model/moodboard";
import { cellRef, textCell, writeWorkbook } from "./xlsx";

export interface FinishScheduleEntry {
  readonly specKey: string;
  readonly itemType: "Card" | "Swatch" | "Pin";
  readonly title: string;
  readonly section: string;
  readonly specification: string;
  readonly colorHex: string;
  readonly approval: string;
  readonly scheduleDate: string;
  readonly supplier: string;
  readonly unitCost: number | null;
  readonly unit: string;
  readonly leadTimeWeeks: number | null;
  readonly longLead: boolean;
  readonly notes: string;
}

export interface FinishScheduleBudgetSummary {
  readonly itemCount: number;
  readonly pricedCount: number;
  readonly totalUnitCost: number;
  readonly maxLeadTimeWeeks: number;
  readonly longLeadCount: number;
  readonly supplierCount: number;
}

export const LONG_LEAD_DEFAULT_WEEKS = 8;

export function summarizeFinishScheduleBudget(
  entries: readonly FinishScheduleEntry[],
): FinishScheduleBudgetSummary {
  let pricedCount = 0;
  let totalUnitCost = 0;
  let maxLeadTimeWeeks = 0;
  let longLeadCount = 0;
  const suppliers = new Set<string>();
  for (const e of entries) {
    if (e.unitCost !== null && Number.isFinite(e.unitCost)) {
      pricedCount += 1;
      totalUnitCost += e.unitCost;
    }
    if (e.leadTimeWeeks !== null && Number.isFinite(e.leadTimeWeeks)) {
      if (e.leadTimeWeeks > maxLeadTimeWeeks) maxLeadTimeWeeks = e.leadTimeWeeks;
    }
    if (e.longLead) longLeadCount += 1;
    if (e.supplier.trim()) suppliers.add(e.supplier.trim().toLowerCase());
  }
  return {
    itemCount: entries.length,
    pricedCount,
    totalUnitCost,
    maxLeadTimeWeeks,
    longLeadCount,
    supplierCount: suppliers.size,
  };
}

function csvCell(value: string): string {
  const s = value.replace(/\r?\n/g, " ");
  if (/[",]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function approvalLabel(approval?: string): string {
  if (approval === "approved") return "Approved";
  if (approval === "revise") return "Revise";
  if (approval === "hold") return "Hold";
  return "";
}

function frameNameFor(x: number, y: number, frames: readonly MoodboardSectionFrame[]): string {
  for (const f of frames) {
    if (x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h) {
      return f.title || "Section";
    }
  }
  return "";
}

/**
 * Collect Finish / FF&E specification entries from visible Design Board cards,
 * material swatches, and callout pins.
 */
export function collectFinishSchedule(
  sheet: Sheet,
  derived?: ScheduleResult | null,
): FinishScheduleEntry[] {
  const layout = sheet.moodboard;
  if (!layout) return [];

  const titleCol = sheet.columns[0];
  const notesCol = sheet.columns.find((c) => c !== titleCol && c.type === "text");
  const frames = layout.frames ?? [];
  const entries: FinishScheduleEntry[] = [];

  for (const row of sheet.rows) {
    const rid = String(row.id);
    const box = layout.cards[rid];
    if (!box || box.hidden) continue;
    const title = titleCol ? String(row.cells[String(titleCol.id)] ?? "").trim() || "Untitled Card" : "Untitled Card";
    const notes = notesCol ? String(row.cells[String(notesCol.id)] ?? "").trim() : "";
    const derivedTask = derived?.tasks.get(rid);
    entries.push({
      specKey: box.specKey?.trim() ?? "",
      itemType: "Card",
      title,
      section: frameNameFor(box.x + box.w / 2, box.y + box.h / 2, frames),
      specification: box.caption?.trim() ?? "",
      colorHex: box.bgColor?.trim().toUpperCase() ?? "",
      approval: approvalLabel(box.approval),
      scheduleDate: derivedTask?.finish ?? "",
      supplier: "",
      unitCost: null,
      unit: "",
      leadTimeWeeks: null,
      longLead: false,
      notes,
    });
  }

  for (const sw of layout.swatches ?? []) {
    const w = sw.width ?? (sw.layout === "tall" ? 184 : 224);
    const h = sw.layout === "tall" ? 186 : 68;
    const lead = typeof sw.leadTimeWeeks === "number" && Number.isFinite(sw.leadTimeWeeks) ? sw.leadTimeWeeks : null;
    const cost = typeof sw.unitCost === "number" && Number.isFinite(sw.unitCost) ? sw.unitCost : null;
    entries.push({
      specKey: sw.specKey?.trim() ?? "",
      itemType: "Swatch",
      title: sw.label?.trim() || sw.hex.toUpperCase(),
      section: frameNameFor(sw.x + w / 2, sw.y + h / 2, frames),
      specification: sw.spec?.trim() ?? "",
      colorHex: sw.hex.toUpperCase(),
      approval: "",
      scheduleDate: "",
      supplier: sw.supplier?.trim() ?? "",
      unitCost: cost,
      unit: sw.unit?.trim() ?? "",
      leadTimeWeeks: lead,
      longLead: lead !== null && lead >= LONG_LEAD_DEFAULT_WEEKS,
      notes: "",
    });
  }

  for (const pin of layout.pins ?? []) {
    entries.push({
      specKey: pin.code.trim(),
      itemType: "Pin",
      title: pin.label.trim() || `Callout ${pin.code}`,
      section: frameNameFor(pin.targetX, pin.targetY, frames) || frameNameFor(pin.x, pin.y, frames),
      specification: "Detail Callout",
      colorHex: pin.color.toUpperCase(),
      approval: "",
      scheduleDate: "",
      supplier: "",
      unitCost: null,
      unit: "",
      leadTimeWeeks: null,
      longLead: false,
      notes: "",
    });
  }

  entries.sort((a, b) => {
    if (a.specKey && !b.specKey) return -1;
    if (!a.specKey && b.specKey) return 1;
    if (a.specKey && b.specKey && a.specKey !== b.specKey) {
      return a.specKey.localeCompare(b.specKey, undefined, { numeric: true });
    }
    if (a.section !== b.section) return a.section.localeCompare(b.section);
    return a.title.localeCompare(b.title, undefined, { numeric: true });
  });

  return entries;
}

const HEADERS = [
  "Spec Key",
  "Type",
  "Item",
  "Section",
  "Specification",
  "Color / Hex",
  "Approval",
  "Schedule Date",
  "Supplier",
  "Unit Cost",
  "Lead Time (wks)",
  "Procurement Flag",
  "Notes",
] as const;

function formatUnitCost(cost: number | null, unit: string): string {
  if (cost === null || !Number.isFinite(cost)) return "";
  const amt = `$${cost.toFixed(2)}`;
  return unit.trim() ? `${amt}/${unit.trim()}` : amt;
}

/** Format Finish / FF&E Schedule entries as RFC-4180 CSV with CRLF endings. */
export function finishScheduleToCsv(
  entries: readonly FinishScheduleEntry[],
  boardName = "Design Board",
): string {
  const summary = summarizeFinishScheduleBudget(entries);
  const lines: string[] = [
    [
      "Finish / FF&E Schedule",
      boardName || "Design Board",
      `${entries.length} item(s)`,
      summary.pricedCount > 0 ? `Subtotal $${summary.totalUnitCost.toFixed(2)}` : "",
      summary.longLeadCount > 0 ? `${summary.longLeadCount} long-lead` : "",
    ]
      .filter(Boolean)
      .map(csvCell)
      .join(","),
    HEADERS.map(csvCell).join(","),
  ];
  for (const e of entries) {
    lines.push(
      [
        e.specKey,
        e.itemType,
        e.title,
        e.section,
        e.specification,
        e.colorHex,
        e.approval,
        e.scheduleDate,
        e.supplier,
        formatUnitCost(e.unitCost, e.unit),
        e.leadTimeWeeks === null ? "" : String(e.leadTimeWeeks),
        e.longLead ? "Long-Lead" : "",
        e.notes,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\r\n");
}

/** Format Finish / FF&E Schedule entries as a styled `.xlsx` workbook via `writeWorkbook`. */
export function finishScheduleToXlsx(
  entries: readonly FinishScheduleEntry[],
  boardName = "Design Board",
  now = 0,
): Uint8Array {
  const summary = summarizeFinishScheduleBudget(entries);
  const extras: string[] = [`${entries.length} item${entries.length === 1 ? "" : "s"}`];
  if (summary.pricedCount > 0) extras.push(`Subtotal $${summary.totalUnitCost.toFixed(2)}`);
  if (summary.longLeadCount > 0) extras.push(`${summary.longLeadCount} long-lead`);
  const title = `Finish / FF&E Schedule — ${boardName || "Design Board"} · ${extras.join(" · ")}`;
  const rowsXml: string[] = [
    `<row r="1">${textCell(0, 1, title, 1)}</row>`,
    `<row r="2">${HEADERS.map((h, ci) => textCell(ci, 2, h, 1)).join("")}</row>`,
  ];
  let rNum = 3;
  for (const e of entries) {
    const cells = [
      textCell(0, rNum, e.specKey),
      textCell(1, rNum, e.itemType),
      textCell(2, rNum, e.title),
      textCell(3, rNum, e.section),
      textCell(4, rNum, e.specification),
      textCell(5, rNum, e.colorHex),
      textCell(6, rNum, e.approval),
      textCell(7, rNum, e.scheduleDate),
      textCell(8, rNum, e.supplier),
      textCell(9, rNum, formatUnitCost(e.unitCost, e.unit)),
      textCell(10, rNum, e.leadTimeWeeks === null ? "" : String(e.leadTimeWeeks)),
      textCell(11, rNum, e.longLead ? "Long-Lead" : ""),
      textCell(12, rNum, e.notes),
    ];
    rowsXml.push(`<row r="${rNum}">${cells.join("")}</row>`);
    rNum++;
  }
  return writeWorkbook(
    {
      tabName: "Finish Schedule",
      fallbackName: "Finish Schedule",
      rowsXml,
      lastRef: cellRef(HEADERS.length - 1, Math.max(2, rNum - 1)),
      frozenRows: 2,
      widths: [12, 10, 28, 20, 28, 13, 12, 15, 22, 14, 15, 16, 32],
    },
    now,
  );
}
