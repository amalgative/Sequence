/**
 * Pure parser for approved-hours time capture imports (`spec.md` §9.4).
 *
 * Accepts either a canonical `RecordApprovedHoursPayload` JSON object, a JSON
 * array of entries (`{ rowId?, taskName?, approvedHours, period?, actualCost? }`),
 * or CSV rows with header columns (`rowId`/`row_id`, `task`/`taskName`/`name`,
 * `approvedHours`/`hours`, optional `period`, optional `actualCost`/`cost`).
 */

import {
  INTEROP_SCHEMA_VERSION,
  RecordApprovedHoursPayloadSchema,
  SequenceExportBundleSchema,
  type RecordApprovedHoursEntry,
  type RecordApprovedHoursPayload,
} from "./interop";
import type { Sheet } from "./sheet";

export type TimeCaptureParseResult =
  | { ok: true; payload: RecordApprovedHoursPayload; unmatched: string[] }
  | { ok: false; error: string };

function primaryTextColumnId(sheet: Sheet): string | null {
  const byTitle = sheet.columns.find((c) => {
    const label = (c.name ?? "").toLowerCase();
    return label === "task" || label === "name" || label === "task name";
  });
  if (byTitle) return byTitle.id;
  return sheet.columns.find((c) => c.type === "text")?.id ?? sheet.columns[0]?.id ?? null;
}

function buildNameLookup(sheet: Sheet): Map<string, string> {
  const colId = primaryTextColumnId(sheet);
  const map = new Map<string, string>();
  if (!colId) return map;
  for (const row of sheet.rows) {
    const raw = row.cells[colId];
    if (typeof raw !== "string") continue;
    const key = raw.trim().toLowerCase();
    if (key && !map.has(key)) map.set(key, row.id);
  }
  return map;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function normaliseHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function resolveEntries(
  items: readonly Record<string, unknown>[],
  sheet: Sheet,
): TimeCaptureParseResult {
  const rowIds = new Set<string>(sheet.rows.map((r) => String(r.id)));
  const byName = buildNameLookup(sheet);
  const entries: RecordApprovedHoursEntry[] = [];
  const unmatched: string[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const rawRowId = typeof item.rowId === "string" ? item.rowId.trim() : "";
    const rawTask = typeof item.taskName === "string" ? item.taskName.trim() : "";
    const resolvedId =
      rawRowId && rowIds.has(rawRowId)
        ? rawRowId
        : rawTask
          ? byName.get(rawTask.toLowerCase()) ?? ""
          : rawRowId;

    if (!resolvedId || (!rowIds.has(resolvedId) && !rawRowId)) {
      unmatched.push(rawTask || rawRowId || `row ${i + 1}`);
      continue;
    }
    if (!rowIds.has(resolvedId)) {
      unmatched.push(resolvedId);
      continue;
    }

    const hours = Number(item.approvedHours);
    if (!Number.isFinite(hours) || hours < 0) {
      return { ok: false, error: `Entry ${i + 1} has invalid approvedHours (${String(item.approvedHours)}).` };
    }
    const costRaw = item.actualCost;
    const actualCost = costRaw === undefined || costRaw === "" || costRaw === null ? undefined : Number(costRaw);
    if (actualCost !== undefined && (!Number.isFinite(actualCost) || actualCost < 0)) {
      return { ok: false, error: `Entry ${i + 1} has invalid actualCost (${String(costRaw)}).` };
    }

    entries.push({
      rowId: resolvedId,
      approvedHours: hours,
      period: typeof item.period === "string" ? item.period.trim() : "",
      ...(actualCost !== undefined ? { actualCost } : {}),
    });
  }

  return {
    ok: true,
    payload: {
      schemaVersion: INTEROP_SCHEMA_VERSION,
      source: "record",
      project: sheet.name,
      entries,
    },
    unmatched,
  };
}

function buildCostCodeLookup(sheet: Sheet): Map<string, string[]> {
  const col = sheet.columns.find((c) => /^cost\s*code$/i.test((c.name ?? "").trim()));
  const map = new Map<string, string[]>();
  if (!col) return map;
  const parentIds = new Set(sheet.rows.map((r) => r.parentId).filter(Boolean));
  for (const row of sheet.rows) {
    if (parentIds.has(row.id)) continue;
    const raw = row.cells[col.id];
    if (typeof raw !== "string") continue;
    const key = raw.trim().toLowerCase();
    if (!key) continue;
    const list = map.get(key) ?? [];
    list.push(row.id);
    map.set(key, list);
  }
  return map;
}

function matchHoursEntriesToSheet(
  entries: readonly RecordApprovedHoursEntry[],
  sheet: Sheet,
): { matched: RecordApprovedHoursEntry[]; unmatched: string[] } {
  const rowIds = new Set<string>(sheet.rows.map((r) => String(r.id)));
  const byCostCode = buildCostCodeLookup(sheet);
  const matched: RecordApprovedHoursEntry[] = [];
  const unmatched: string[] = [];
  for (const e of entries) {
    if (rowIds.has(e.rowId)) {
      matched.push(e);
      continue;
    }
    const codeMatches = byCostCode.get(e.rowId.trim().toLowerCase());
    if (codeMatches && codeMatches.length > 0) {
      const share = 1 / codeMatches.length;
      for (const targetRowId of codeMatches) {
        matched.push({
          rowId: targetRowId,
          approvedHours: Number((e.approvedHours * share).toFixed(4)),
          period: e.period,
          ...(e.actualCost !== undefined
            ? { actualCost: Number((e.actualCost * share).toFixed(2)) }
            : {}),
        });
      }
      continue;
    }
    unmatched.push(e.rowId);
  }
  return { matched, unmatched };
}

/**
 * Parse approved time capture input (JSON, full Record `SequenceExportBundle`, or CSV)
 * into a validated `RecordApprovedHoursPayload` for preview and application.
 */
export function parseTimeCaptureInput(raw: string, sheet: Sheet): TimeCaptureParseResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Paste CSV or JSON approved-hours data, or load a file." };

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let json: unknown;
    try {
      json = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: "Time capture JSON could not be parsed." };
    }

    const bundle = SequenceExportBundleSchema.safeParse(json);
    if (bundle.success) {
      const { matched, unmatched } = matchHoursEntriesToSheet(bundle.data.approvedHours.entries, sheet);
      return {
        ok: true,
        payload: { ...bundle.data.approvedHours, entries: matched },
        unmatched,
      };
    }

    const direct = RecordApprovedHoursPayloadSchema.safeParse(json);
    if (direct.success) {
      const { matched, unmatched } = matchHoursEntriesToSheet(direct.data.entries, sheet);
      return {
        ok: true,
        payload: { ...direct.data, entries: matched },
        unmatched,
      };
    }

    const rawEntries = Array.isArray(json)
      ? json
      : typeof json === "object" && json !== null && Array.isArray((json as { entries?: unknown[] }).entries)
        ? (json as { entries: unknown[] }).entries
        : null;
    if (!rawEntries) {
      return { ok: false, error: "JSON must be a RecordApprovedHoursPayload or an array of entries." };
    }
    const items = rawEntries.map((item) => {
      if (typeof item !== "object" || item === null) return {};
      const rec = item as Record<string, unknown>;
      return {
        rowId: rec.rowId ?? rec.row_id ?? "",
        taskName: rec.taskName ?? rec.task ?? rec.name ?? "",
        approvedHours: rec.approvedHours ?? rec.hours ?? NaN,
        period: rec.period ?? "",
        actualCost: rec.actualCost ?? rec.cost,
      };
    });
    return resolveEntries(items, sheet);
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    return { ok: false, error: "CSV must include a header row and at least one data row." };
  }
  const headers = splitCsvLine(lines[0]!).map(normaliseHeader);
  const col = (aliases: string[]) => headers.findIndex((h) => aliases.includes(h));
  const rowIdIdx = col(["rowid", "id"]);
  const taskIdx = col(["taskname", "task", "name", "activity"]);
  const hoursIdx = col(["approvedhours", "hours", "hrs"]);
  const periodIdx = col(["period", "week", "date"]);
  const costIdx = col(["actualcost", "cost", "amount"]);

  if (hoursIdx === -1 || (rowIdIdx === -1 && taskIdx === -1)) {
    return {
      ok: false,
      error: "CSV headers must include `approvedHours` (or `hours`) plus `rowId` or `taskName`.",
    };
  }

  const items: Record<string, unknown>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]!);
    items.push({
      rowId: rowIdIdx >= 0 ? cells[rowIdIdx] ?? "" : "",
      taskName: taskIdx >= 0 ? cells[taskIdx] ?? "" : "",
      approvedHours: cells[hoursIdx] ?? "",
      period: periodIdx >= 0 ? cells[periodIdx] ?? "" : "",
      actualCost: costIdx >= 0 ? cells[costIdx] : undefined,
    });
  }
  return resolveEntries(items, sheet);
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Generate a ready-to-fill CSV template for approved hours using up to 5
 * non-summary tasks from the active sheet.
 */
export function timeCaptureTemplateCsv(sheet: Sheet): string {
  const nameColId = primaryTextColumnId(sheet);
  const parentIds = new Set(sheet.rows.map((r) => r.parentId).filter(Boolean));
  const names = nameColId
    ? sheet.rows
        .filter((r) => !parentIds.has(r.id))
        .map((r) => String(r.cells[nameColId] ?? "").trim())
        .filter(Boolean)
        .slice(0, 5)
    : [];
  const rows = (names.length > 0 ? names : ["Foundation Pour", "Steel Erection"]).map((n) =>
    [escapeCsvCell(n), "8", "2026-W12", "640"].join(","),
  );
  return ["taskName,approvedHours,period,actualCost", ...rows].join("\r\n");
}
