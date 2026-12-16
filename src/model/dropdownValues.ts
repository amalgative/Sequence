/**
 * What a dropdown column OFFERS — §2.1's list of values.
 *
 * ⚠⚠ **Its own module to break a CYCLE, on the same reasoning that extracted
 * `scheduleSettings.ts` from `sheet.ts` on 2026-08-12.** The system
 * vocabularies live in `sheet.ts` (constraints), `engine/triangle.ts` (duration
 * types) and `engine/cost.ts` (accruals), and `sheet.ts` imports `column.ts` —
 * so putting this in `column.ts` would have made `column → sheet → column`. This
 * is the shared thing the readers actually depend on, so it lives on its own.
 */

import { CONSTRAINT_TYPES } from "./sheet";
import { DURATION_TYPES } from "./duration";
import { ACCRUALS } from "./accrual";
import { symbolSetOf } from "./symbols";

/**
 * The vocabulary a SYSTEM dropdown accepts, by its system name.
 *
 * ⚠⚠ **Because no system dropdown in this product carried one.** The 2026-08-14
 * menu audit found it and wrote it down: a `dropdown` cell is a text box that
 * accepts anything, `options.values` was empty on every system column, and
 * "setting a constraint meant typing `startNoEarlierThan` into a hidden column
 * with the vocabulary written down nowhere a user could reach". Four enums
 * existed and none of them reached the cell.
 *
 * ⚠ Resolved at READ time from `column.system` rather than written into
 * `factory.ts`, so every sheet already on disk gains it. Baking the values into
 * new columns would have fixed new sheets only and left every existing `.ammg`
 * needing a migration — and an existing file is exactly where a constraint has
 * been typed by hand.
 *
 * ⚠ The CANONICAL strings, not pretty labels. `coerce` matches case-insensitively
 * and stores what it matched, and the engine reads `startNoEarlierThan`; offering
 * "Start no earlier than" would store a value nothing acts on.
 */
export const SYSTEM_DROPDOWN_VALUES: Readonly<Record<string, readonly string[]>> = {
  constraint: CONSTRAINT_TYPES,
  scheduling: ["auto", "manual"],
  durationType: DURATION_TYPES,
  fixedCostAccrual: ACCRUALS,
};

/**
 * Every value this column offers — the author's list, or a system vocabulary.
 *
 * ⚠ ONE function, so the four places that read `options.values` — validation in
 * `coerce`, the grid's grouping, the board's lanes and the cell picker — cannot
 * disagree about what a column offers. Each had its own inline
 * `Array.isArray(column.options?.values)` before this.
 *
 * ⚠ An authored list WINS over a system vocabulary rather than merging with it.
 * Merging would make a deliberately narrowed list silently reopen: somebody who
 * restricts `scheduling` to `auto` means the row cannot be manual, and offering
 * `manual` back alongside it answers a question nobody asked.
 */
export const DROPDOWN_PILL_PALETTE = [
  "#2563eb", // Blue
  "#16a34a", // Green
  "#d97706", // Amber
  "#dc2626", // Red
  "#7c3aed", // Purple
  "#0d9488", // Teal
  "#db2777", // Pink
  "#475569", // Slate
] as const;

/**
 * Trim entries, drop blanks, and deduplicate case-insensitively while
 * preserving display order.
 */
export function cleanDropdownValues(values: readonly string[]): string[] {
  const clean: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const v = raw.trim();
    if (v === "" || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    clean.push(v);
  }
  return clean;
}

/** Whether a dropdown column allows multiple comma-separated values per cell. */
export function isMultiSelectDropdown(column: {
  type?: string;
  options?: Record<string, unknown>;
}): boolean {
  return column.type === "dropdown" && column.options?.multiSelect === true;
}

/** Parse comma-separated tokens for a multi-select dropdown cell, trimmed and deduplicated case-insensitively. */
export function parseMultiDropdown(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(",")) {
    const t = part.trim();
    if (t === "" || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

/** Sanitized option->color map from a dropdown column's options. */
export function dropdownColorsOf(column: {
  options?: Record<string, unknown>;
}): Record<string, string> {
  const raw = column.options?.colors;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim();
    if (key && typeof v === "string" && v.trim() !== "") {
      out[key] = v.trim();
    }
  }
  return out;
}

/** Keep only color entries matching the cleaned dropdown option list, keyed by canonical option string. */
export function cleanDropdownColors(
  values: readonly string[],
  colors?: Record<string, string>,
): Record<string, string> {
  if (!colors) return {};
  const byLower = new Map<string, string>();
  for (const [k, v] of Object.entries(colors)) {
    const key = k.trim().toLowerCase();
    if (key && typeof v === "string" && v.trim() !== "") {
      byLower.set(key, v.trim());
    }
  }
  const out: Record<string, string> = {};
  for (const opt of values) {
    const hit = byLower.get(opt.toLowerCase());
    if (hit) out[opt] = hit;
  }
  return out;
}

/** Look up the configured pill hex color for one dropdown option value (case-insensitive). */
export function dropdownColorFor(
  column: { type?: string; options?: Record<string, unknown> },
  value: string,
): string | null {
  if (column.type !== "dropdown") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const colors = dropdownColorsOf(column);
  if (colors[trimmed]) return colors[trimmed]!;
  const lower = trimmed.toLowerCase();
  for (const [k, v] of Object.entries(colors)) {
    if (k.toLowerCase() === lower) return v;
  }
  return null;
}

export function valuesFor(column: {
  type?: string;
  system?: string | null;
  options?: Record<string, unknown>;
}): string[] {
  /**
   * §2.1's SYMBOL column offers its icon set's names, in the set's order — so a
   * board on a status column has its Red / Yellow / Green lanes before anything is
   * in them, and grouping runs in the set's order rather than the order the data
   * happened to arrive in. ⚠ Ahead of the authored list, because a symbol column
   * has none: `column.setValues` refuses anything but a dropdown.
   */
  if (column.type === "symbol") return symbolSetOf(column).symbols.map((s) => s.name);
  const declared = Array.isArray(column.options?.values)
    ? (column.options.values as unknown[]).map(String)
    : [];
  if (declared.length > 0) return declared;
  const sys = column.system ? SYSTEM_DROPDOWN_VALUES[column.system] : undefined;
  return sys ? [...sys] : [];
}
