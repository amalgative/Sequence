/**
 * Typed cells — `spec.md` §2.1, §2.2, ROADMAP 2.2.
 *
 * One rule governs everything here: **nothing is ever silently dropped or
 * silently changed.** A value either coerces cleanly, coerces with a stated
 * change, or fails with a reason a person can act on. `plan.md` invariant 8.
 *
 * That matters most on paste (§3.2): "312 cells pasted, 4 could not be read as
 * dates" plus a jump-to-first-problem is the difference between trusting the
 * import and re-checking a thousand rows by hand.
 */

import type { CellValue } from "./row";
import type { Column } from "./column";
import { isMultiSelectDropdown, parseMultiDropdown, valuesFor } from "./dropdownValues";
import { matchSymbol } from "./symbols";
/**
 * ⚠ Re-exported, not redefined. They live in `parseNumeric.ts` because
 * `model/formatting.ts` needs `parsePercent` and importing THIS file from there
 * closes a runtime cycle through `dropdownValues` → `sheet` → `formatting`.
 * Every existing importer of `coerce` is unaffected, and there is still exactly
 * one definition of what "50" means in a percent field.
 */
import { parseNumber, parsePercent } from "./parseNumeric";
/**
 * §18.2.1's Grid ▸ Dates and units. ⚠ `displayFormat` imports only `dates` and a
 * TYPE from `duration`, so it adds no runtime edge to the cycle this file's
 * header records.
 */
import {
  columnDateFormat,
  DEFAULT_DISPLAY_FORMAT,
  formatDate,
  formatNumber,
  formatStoredDuration,
  resolveDateFormat,
  type DateFormat,
  type DisplayFormat,
} from "./displayFormat";
export { parseNumber, parsePercent } from "./parseNumeric";

export type CoerceResult =
  | { ok: true; value: CellValue; note?: string }
  | { ok: false; reason: string };

const MONTHS = [
  "jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec",
];

const TRUTHY = new Set(["true", "yes", "y", "1", "✓", "x", "on", "done", "complete"]);
const FALSY = new Set(["false", "no", "n", "0", "", "off"]);

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Dates are **day-first** where ambiguous — `3/4/2026` is 3 April.
 *
 * This is a real decision, not a default: Sequence's market is AEC in the UK,
 * Australia and Europe, where day-first is what people type. It is also the
 * single most dangerous coercion in the product, because `3/4` and `4/3` are
 * both valid and only one is right, so the ambiguous forms return a `note`
 * saying how they were read. **[OPEN]** — a per-workspace locale setting.
 */
export function parseDate(raw: string, preferFormat?: DateFormat): CoerceResult {
  const s = raw.trim();
  if (!s) return { ok: true, value: null };

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (iso) {
    const [, y, m, d] = iso;
    return checkReal(Number(y), Number(m), Number(d), s);
  }

  const slash = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
  if (slash) {
    const [, a, b, y] = slash;
    const year = y.length === 2 ? 2000 + Number(y) : Number(y);
    const n1 = Number(a);
    const n2 = Number(b);
    if (preferFormat === "mdy") {
      if (n1 > 12 && n2 <= 12) {
        return checkReal(year, n2, n1, s, `read as ${pad(n1)}/${pad(n2)} day-first`);
      }
      const note =
        n1 <= 12 && n2 <= 12 ? `read month-first — ${n2} ${MONTHS[n1 - 1] ?? n1}` : undefined;
      return checkReal(year, n1, n2, s, note);
    }
    const day = n1;
    const month = n2;
    if (month > 12 && day <= 12) {
      // Unambiguously month-first — the writer clearly meant m/d.
      return checkReal(year, day, month, s, `read as ${pad(month)}/${pad(day)} month-first`);
    }
    const note =
      day <= 12 && month <= 12 ? `read day-first — ${day} ${MONTHS[month - 1] ?? month}` : undefined;
    return checkReal(year, month, day, s, note);
  }

  const named = /^(\d{1,2})\s*[- ]?\s*([a-z]{3,})\s*[- ]?\s*(\d{2,4})$/i.exec(s);
  if (named) {
    const [, d, mon, y] = named;
    const m = MONTHS.indexOf(mon.slice(0, 3).toLowerCase());
    if (m < 0) return { ok: false, reason: `"${raw}" — "${mon}" is not a month` };
    const year = y.length === 2 ? 2000 + Number(y) : Number(y);
    return checkReal(year, m + 1, Number(d), s);
  }

  return { ok: false, reason: `"${raw}" is not a date — try 2026-03-02 or 2/3/2026` };
}

function checkReal(y: number, m: number, d: number, raw: string, note?: string): CoerceResult {
  if (m < 1 || m > 12 || d < 1 || d > 31) {
    return { ok: false, reason: `"${raw}" is not a real date` };
  }
  const value = `${String(y).padStart(4, "0")}-${pad(m)}-${pad(d)}`;
  // Reject 31 February rather than rolling it forward to 3 March.
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) {
    return { ok: false, reason: `"${raw}" is not a real date — that month has no such day` };
  }
  return { ok: true, value, note };
}



const DURATION_RE = /^\s*(\d+(?:\.\d+)?)\s*(ed|edays?|d|days?|h|hours?|w|weeks?|mo|months?)?\s*$/i;

/**
 * Weeks and months are *working* weeks and months, matching the engine's
 * `parseDuration`. Storing "2w" as "2d" would turn a fortnight into two days —
 * and because the canonical form looks plausible, nothing downstream would ever
 * flag it.
 */
const WORKDAYS_PER_WEEK = 5;
const WORKDAYS_PER_MONTH = 20;

export function parseDurationCell(raw: string, hoursPerDay = 8): CoerceResult {
  const s = raw.trim();
  if (!s) return { ok: true, value: null };
  const m = DURATION_RE.exec(s);
  if (!m) return { ok: false, reason: `"${raw}" is not a duration — try "5d", "2w" or "7ed"` };
  const value = Number(m[1]);
  const unit = (m[2] ?? "d").toLowerCase();
  const elapsed = unit === "ed" || unit.startsWith("eday");

  let days = value;
  let note: string | undefined;
  if (unit === "w" || unit.startsWith("week")) {
    days = value * WORKDAYS_PER_WEEK;
    note = `${value}w = ${days} working days`;
  } else if (unit === "mo" || unit.startsWith("month")) {
    days = value * WORKDAYS_PER_MONTH;
    note = `${value}mo = ${days} working days`;
  } else if (unit === "h" || unit.startsWith("hour")) {
    days = value / hoursPerDay;
    note = `${value}h = ${days} days at ${hoursPerDay}h/day`;
  }
  // Store canonically so the grid, the engine and an export all agree.
  return { ok: true, value: `${days}${elapsed ? "ed" : "d"}`, note };
}

export function parseCheckbox(raw: string): CoerceResult {
  const s = raw.trim().toLowerCase();
  if (TRUTHY.has(s)) return { ok: true, value: true };
  if (FALSY.has(s)) return { ok: true, value: false };
  return { ok: false, reason: `"${raw}" is not a yes/no value` };
}

/** Coerce a typed-or-pasted string into a cell value for `col`. */
export function coerce(raw: string, col: Column, preferDateFormat?: DateFormat): CoerceResult {
  switch (col.type) {
    case "number":
    case "currency":
      return parseNumber(raw);
    case "percent":
      return parsePercent(raw);
    case "date":
      return parseDate(raw, resolveDateFormat(col, preferDateFormat));
    case "duration":
      return parseDurationCell(raw);
    case "checkbox":
      return parseCheckbox(raw);
    case "dropdown": {
      const s = raw.trim();
      if (!s) return { ok: true, value: null };
      // ⚠ `valuesFor`, so a SYSTEM dropdown validates against its own enum. This
      // read its own `options.values` and every system column's was empty, so
      // `restrictToListValues` could be ticked on a constraint column and
      // restricted nothing — the `values.length > 0` guard below fell straight
      // through to "accept anything".
      const values = valuesFor(col);
      if (isMultiSelectDropdown(col)) {
        const tokens = parseMultiDropdown(s);
        if (tokens.length === 0) return { ok: true, value: null };
        if (col.validation?.restrictToListValues && values.length > 0) {
          const normalized: string[] = [];
          for (const tok of tokens) {
            const hit = values.find((v) => v.toLowerCase() === tok.toLowerCase());
            if (!hit) {
              return { ok: false, reason: `"${tok}" is not one of: ${values.join(", ")}` };
            }
            if (!normalized.includes(hit)) normalized.push(hit);
          }
          return { ok: true, value: normalized.join(", ") };
        }
        const resolved = tokens.map((tok) => values.find((v) => v.toLowerCase() === tok.toLowerCase()) ?? tok);
        return { ok: true, value: resolved.join(", ") };
      }
      if (col.validation?.restrictToListValues && values.length > 0) {
        const hit = values.find((v) => v.toLowerCase() === s.toLowerCase());
        if (!hit) {
          return { ok: false, reason: `"${raw}" is not one of: ${values.join(", ")}` };
        }
        return { ok: true, value: hit, note: hit === s ? undefined : `matched "${hit}"` };
      }
      return { ok: true, value: s };
    }
    case "symbol":
      // §2.1's icon sets. ⚠ Refused outside the set WHATEVER the validation says —
      // `matchSymbol` carries why a symbol column is not a dropdown here.
      return matchSymbol(raw, col);
    default:
      return { ok: true, value: raw };
  }
}

/**
 * Render a stored value for display. The inverse of `coerce`, not of `String()`.
 *
 * ⚠⚠ **`fmt` is §18.2.1's Grid ▸ Dates and units, INJECTED.** `model/` may not
 * read a store, so the resolved format arrives as an argument and
 * `DEFAULT_DISPLAY_FORMAT` applies when a caller has none — which is every
 * caller that existed before this parameter did, so none of them changed
 * behaviour by gaining it. The precedent is `engine/allocation.ts` taking its
 * working-day predicate rather than compiling a second calendar.
 */
export function formatCell(
  value: CellValue,
  col: Column,
  fmt: DisplayFormat = DEFAULT_DISPLAY_FORMAT,
  bcp47: string | undefined = fmt.locale,
): string {
  if (value === null || value === undefined || value === "") return "";
  switch (col.type) {
    case "percent":
      return `${Math.round(Number(value) * 1000) / 10}%`;
    case "currency": {
      const symbol = (col.options.symbol as string) ?? "";
      // ⚠ Two decimals stay the currency minimum whatever the grouping says —
      // money that renders as "1,200" when the cell holds 1200.5 is wrong in a
      // way a separator preference has no business causing.
      return `${symbol}${formatNumber(Number(value), fmt.numberGrouping, 2, bcp47)}`;
    }
    case "checkbox":
      return value === true ? "✓" : "";
    case "number":
      return formatNumber(Number(value), fmt.numberGrouping, 0, bcp47);
    case "date": {
      const override = columnDateFormat(col);
      return override
        ? formatDate(String(value), override, bcp47)
        : formatDate(String(value), fmt.dateFormat, bcp47);
    }
    case "duration":
      return formatStoredDuration(String(value), fmt.durationDisplay);
    default:
      return Array.isArray(value) ? value.join(", ") : String(value);
  }
}

/** What the editor should show when you open a cell — never the display form. */
export function editText(value: CellValue, col: Column): string {
  if (value === null || value === undefined) return "";
  if (col.type === "percent") return String(Math.round(Number(value) * 1000) / 10);
  if (col.type === "checkbox") return value === true ? "yes" : "no";
  return Array.isArray(value) ? value.join(", ") : String(value);
}

export interface ValidationContext {
  /** Every other value in this column, for `unique`. */
  others?: CellValue[];
}

/** `spec.md` §2.2. Returns a message, or null when the value is acceptable. */
export function validate(
  value: CellValue,
  col: Column,
  ctx: ValidationContext = {},
): string | null {
  const v = col.validation;
  if (!v) return null;
  const empty = value === null || value === undefined || value === "";
  if (v.required && empty) return `${col.name} is required`;
  if (empty) return null;
  if (v.unique && ctx.others?.some((o) => o === value)) {
    return `${col.name} must be unique — that value is already used`;
  }
  if (typeof value === "number") {
    if (v.min !== undefined && value < v.min) return `${col.name} must be at least ${v.min}`;
    if (v.max !== undefined && value > v.max) return `${col.name} must be at most ${v.max}`;
  }
  if (v.pattern && typeof value === "string") {
    let re: RegExp;
    try {
      re = new RegExp(v.pattern);
    } catch {
      return null; // A broken pattern is a config bug, not the user's problem.
    }
    if (!re.test(value)) return `${col.name} does not match the required format`;
  }
  return null;
}
