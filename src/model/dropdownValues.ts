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
