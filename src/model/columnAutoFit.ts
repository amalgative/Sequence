import type { Column, Row, Sheet } from "./index";

export interface ColumnAutoFitOptions {
  maxSampleRows?: number;
  minWidth?: number;
  maxWidth?: number;
  primary?: boolean;
}

/**
 * Computes an optimal pixel width for a grid column from its header title and
 * formatted cell text, sampling up to `maxSampleRows` visible rows.
 */
export function computeColumnAutoFitWidth(
  col: Column,
  rows: readonly Row[],
  readDisplay: (row: Row, col: Column) => string,
  opts: ColumnAutoFitOptions = {},
): number {
  const minWidth = opts.minWidth ?? 64;
  const maxWidth = opts.maxWidth ?? 420;
  const limit = opts.maxSampleRows ?? 500;
  const depthById = opts.primary ? buildRowDepthMap(rows) : null;

  let needed = col.name.length * 7.6 + 44;
  const sampleCount = Math.min(rows.length, limit);
  for (let i = 0; i < sampleCount; i++) {
    const r = rows[i]!;
    const text = readDisplay(r, col);
    if (!text) continue;
    const indentPx = depthById ? (depthById.get(String(r.id)) ?? 0) * 14 : 0;
    const cellW = text.length * 7.4 + 28 + indentPx;
    if (cellW > needed) needed = cellW;
  }

  return Math.round(Math.max(minWidth, Math.min(maxWidth, needed)));
}

/** Computes auto-fit widths for every column in `sheet` (indexed by column id). */
export function computeAllColumnAutoFitWidths(
  sheet: Sheet,
  readDisplay: (row: Row, col: Column) => string,
  opts: Omit<ColumnAutoFitOptions, "primary"> = {},
): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < sheet.columns.length; i++) {
    const col = sheet.columns[i]!;
    if (col.hidden) continue;
    out[col.id] = computeColumnAutoFitWidth(col, sheet.rows, readDisplay, {
      ...opts,
      primary: i === 0,
    });
  }
  return out;
}

function buildRowDepthMap(rows: readonly Row[]): Map<string, number> {
  const parentById = new Map<string, string | null>();
  for (const r of rows) parentById.set(String(r.id), r.parentId ? String(r.parentId) : null);
  const depthMap = new Map<string, number>();
  for (const r of rows) {
    let d = 0;
    let cur = parentById.get(String(r.id)) ?? null;
    while (cur && d < 12) {
      d++;
      cur = parentById.get(cur) ?? null;
    }
    depthMap.set(String(r.id), d);
  }
  return depthMap;
}
