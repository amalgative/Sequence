/**
 * The Hammock CELL — a row whose span tracks two other rows (`spec.md` §4.11).
 *
 * Site supervision, tower crane hire, temporary works and site cabins take their duration
 * from the span between two endpoints rather than from a typed duration or from children:
 *
 * - Stored in a hidden system column `hammock` (`<startRowId>:<startEnd>..<finishRowId>:<finishEnd>`,
 *   optionally followed by `|last:<YYYY-MM-DD>..<YYYY-MM-DD>` when broken), so it travels through
 *   the desktop SQLite store, web JSON, and collaboration wire without changing the Rust row table.
 * - Displayed as 1-based row numbers (`2S..6F`, §1.4), surviving reorders because identity is stored.
 * - Pure string/model helpers here (`model/` depends on nothing above it).
 */

import type { DateStr } from "./dates";
import { findSystemColumn } from "./column";
import type { CellValue, Row } from "./row";
import type { Sheet } from "./sheet";

export const HAMMOCK_ENDS = ["start", "finish"] as const;
export type HammockEnd = (typeof HAMMOCK_ENDS)[number];

export interface HammockEndpoint {
  rowId: string;
  end: HammockEnd;
}

export interface HammockSpan {
  from: DateStr;
  to: DateStr;
}

export interface HammockSpec {
  start: HammockEndpoint;
  finish: HammockEndpoint;
  /**
   * Preserved span when an endpoint row was deleted (§4.11: *"keeps its last span,
   * rather than collapsing to zero and quietly removing a cost from the programme"*).
   * Uses `from`/`to` rather than `start`/`finish` (`dateReparse.test.ts`).
   */
  fallback?: HammockSpan;
}

export type HammockRead = { hammock: HammockSpec | null } | { error: string };

const END_CODE: Record<HammockEnd, "S" | "F"> = { start: "S", finish: "F" };
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ENDPOINT_RE = /^([^:\s|]+):(start|finish)$/;
const FALLBACK_RE = /^last:(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/;

/** Encode a `HammockSpec` into its stored cell representation. */
export function encodeHammock(spec: HammockSpec): string {
  const base = `${spec.start.rowId}:${spec.start.end}..${spec.finish.rowId}:${spec.finish.end}`;
  if (!spec.fallback) return base;
  return `${base}|last:${spec.fallback.from}..${spec.fallback.to}`;
}

/** Read a stored Hammock cell. Empty/null/undefined returns `{ hammock: null }`. */
export function readHammock(value: unknown): HammockRead {
  if (value == null || value === "") return { hammock: null };
  if (typeof value !== "string") return { error: `"${String(value)}" is not a hammock binding` };
  const trimmed = value.trim();
  if (!trimmed) return { hammock: null };
  const [endpointsPart, fallbackPart, ...rest] = trimmed.split("|");
  if (rest.length > 0 || !endpointsPart) {
    return { error: `"${trimmed}" is not a valid hammock binding` };
  }
  const halves = endpointsPart.split("..");
  if (halves.length !== 2) return { error: `"${trimmed}" is not a valid hammock binding` };
  const sm = ENDPOINT_RE.exec(halves[0]!);
  const fm = ENDPOINT_RE.exec(halves[1]!);
  if (!sm || !fm) return { error: `"${trimmed}" is not a valid hammock binding` };
  const start: HammockEndpoint = { rowId: sm[1]!, end: sm[2] as HammockEnd };
  const finish: HammockEndpoint = { rowId: fm[1]!, end: fm[2] as HammockEnd };
  if (!fallbackPart) return { hammock: { start, finish } };
  const fb = FALLBACK_RE.exec(fallbackPart);
  if (!fb || !ISO_DATE.test(fb[1]!) || !ISO_DATE.test(fb[2]!)) {
    return { error: `"${trimmed}" has an unreadable preserved hammock span` };
  }
  return { hammock: { start, finish, fallback: { from: fb[1]!, to: fb[2]! } } };
}

/**
 * True when `rowId` is an active hammock row on `sheet`: has no children (summary wins per §1.3)
 * and carries a valid `hammock` binding.
 */
export function isHammockRow(sheet: Pick<Sheet, "columns" | "rows">, rowId: string): boolean {
  const col = findSystemColumn(sheet.columns, "hammock");
  if (!col) return false;
  if (sheet.rows.some((r) => r.parentId === rowId)) return false;
  const row = sheet.rows.find((r) => String(r.id) === rowId);
  if (!row) return false;
  const read = readHammock(row.cells[col.id]);
  return !("error" in read) && read.hammock !== null;
}

const HUMAN_CELL_RE =
  /^\s*(\d+)\s*(S|F|START|FINISH)?\s*(?:\.\.|to|->|→|[–—-])\s*(\d+)\s*(S|F|START|FINISH)?\s*$/i;

function normalizeEnd(raw: string | undefined, fallback: HammockEnd): HammockEnd {
  if (!raw) return fallback;
  const u = raw.toUpperCase();
  return u === "S" || u === "START" ? "start" : "finish";
}

/**
 * Parse human input like `"2S..6F"`, `"2 start to 6 finish"`, or `"2..6"` (defaults to start..finish).
 * Empty clears the hammock binding (`{ hammock: null }`).
 */
export function parseHammockCell(
  text: string,
  rowIds: readonly string[],
  selfId: string,
): { hammock: HammockSpec | null } | { error: string } {
  const trimmed = text.trim();
  if (!trimmed) return { hammock: null };
  const m = HUMAN_CELL_RE.exec(trimmed);
  if (!m) {
    return {
      error: `"${trimmed}" is not a hammock span — write row numbers like "2S..6F" or "2 start to 6 finish"`,
    };
  }
  const sNum = Number(m[1]);
  const fNum = Number(m[3]);
  const sId = rowIds[sNum - 1];
  const fId = rowIds[fNum - 1];
  if (!sId) return { error: `Row ${sNum} does not exist` };
  if (!fId) return { error: `Row ${fNum} does not exist` };
  if (sId === selfId || fId === selfId) {
    return { error: `Row ${rowIds.indexOf(selfId) + 1} cannot anchor a hammock to itself` };
  }
  return {
    hammock: {
      start: { rowId: sId, end: normalizeEnd(m[2], "start") },
      finish: { rowId: fId, end: normalizeEnd(m[4], "finish") },
    },
  };
}

/** Render a `HammockSpec` back as row numbers (`"2S..6F"`, or `"?S..6F (broken)"` when an endpoint is gone). */
export function formatHammockCell(spec: HammockSpec | null, rowIds: readonly string[]): string {
  if (!spec) return "";
  const sIdx = rowIds.indexOf(spec.start.rowId);
  const fIdx = rowIds.indexOf(spec.finish.rowId);
  const sLabel = `${sIdx >= 0 ? sIdx + 1 : "?"}${END_CODE[spec.start.end]}`;
  const fLabel = `${fIdx >= 0 ? fIdx + 1 : "?"}${END_CODE[spec.finish.end]}`;
  const broken = sIdx < 0 || fIdx < 0;
  return broken ? `${sLabel}..${fLabel} (broken)` : `${sLabel}..${fLabel}`;
}

/** Format a raw stored cell value for display in Grid, Row Detail, or exports. */
export function formatHammockRaw(value: unknown, rowIds: readonly string[]): string {
  const read = readHammock(value);
  if ("error" in read) return typeof value === "string" ? value : "";
  return formatHammockCell(read.hammock, rowIds);
}

/**
 * Snapshot last computed dates onto any surviving hammock whose endpoint is about to be deleted,
 * so the broken hammock keeps its last span (§4.11) across saves, reloads, and undo.
 */
export function snapshotBrokenHammocks(
  sheet: Sheet,
  derived: { tasks: Map<string, { start: DateStr; finish: DateStr }> } | null,
  doomedIds: ReadonlySet<string>,
): Row[] {
  const col = findSystemColumn(sheet.columns, "hammock");
  if (!col || doomedIds.size === 0) return sheet.rows;
  let changed = false;
  const rows = sheet.rows.map((row) => {
    if (doomedIds.has(String(row.id))) return row;
    const read = readHammock(row.cells[col.id]);
    if ("error" in read || !read.hammock) return row;
    const h = read.hammock;
    if (!doomedIds.has(h.start.rowId) && !doomedIds.has(h.finish.rowId)) return row;
    if (h.fallback) return row; // already snapshotted
    const task = derived?.tasks.get(String(row.id));
    if (!task) return row;
    changed = true;
    const nextSpec: HammockSpec = {
      ...h,
      fallback: { from: task.start, to: task.finish },
    };
    const cells: Record<string, CellValue> = { ...row.cells, [col.id]: encodeHammock(nextSpec) };
    return { ...row, cells };
  });
  return changed ? rows : sheet.rows;
}
