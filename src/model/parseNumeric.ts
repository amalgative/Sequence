/**
 * The two numeric cell parsers, extracted from `coerce.ts` so they can be used
 * without dragging its dependencies along.
 *
 * ⚠⚠ **This module exists because of a RUNTIME IMPORT CYCLE, not for tidiness.**
 * `model/formatting.ts` needs `parsePercent` to read a typed rule threshold in
 * the same scale as the value it is compared against (§3.5, and the same for
 * §3.4's filters, §13.5's subscriptions and §14's row permissions). Importing it
 * from `coerce.ts` closes this loop:
 *
 * ```
 * formatting.ts → coerce.ts → dropdownValues.ts → sheet.ts → formatting.ts
 * ```
 *
 * which fails at RUN TIME with *"Cannot access 'CONSTRAINT_TYPES' before
 * initialization"* — and ⚠⚠ **`npx tsc` reports nothing**, because the types are
 * perfectly consistent. Only executing it shows the fault.
 *
 * ⚠ `coerce.ts` RE-EXPORTS both, so every existing importer is untouched and
 * there is still exactly ONE definition of what "50" means in a percent field.
 * A second copy in `formatting.ts` is the thing this repo keeps finding: the
 * same question answered in two places, one of them eventually wrong.
 *
 * ⚠ Nothing here may import anything but a TYPE. That is the whole point.
 */

import type { CoerceResult } from "./coerce";

export function parseNumber(raw: string): CoerceResult {
  const s = raw.trim().replace(/[\s,]/g, "").replace(/^[£$€¥]/, "");
  if (!s) return { ok: true, value: null };
  const neg = /^\((.*)\)$/.exec(s); // accountants' negatives
  const body = neg ? neg[1] : s;
  const n = Number(body);
  if (!Number.isFinite(n)) return { ok: false, reason: `"${raw}" is not a number` };
  return { ok: true, value: neg ? -n : n };
}

/** `spec.md` §2.1 — percent is **stored 0–1** and displayed 0–100. */
export function parsePercent(raw: string): CoerceResult {
  const s = raw.trim();
  if (!s) return { ok: true, value: null };
  const hadSign = s.endsWith("%");
  const n = parseNumber(hadSign ? s.slice(0, -1) : s);
  if (!n.ok) return { ok: false, reason: `"${raw}" is not a percentage` };
  const v = Number(n.value);
  // A bare number over 1 is obviously meant as a percentage, not a fraction.
  const value = hadSign || v > 1 ? v / 100 : v;
  return { ok: true, value };
}
