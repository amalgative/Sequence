import type React from "react";

export const row: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 8,
  padding: "3px 0",
  fontSize: 11,
  color: "var(--text-dim)",
};

export const groupTitle: React.CSSProperties = {
  fontSize: 10,
  textTransform: "uppercase",
  letterSpacing: 0.6,
  color: "var(--text-dim)",
  opacity: 0.75,
  margin: "12px 0 4px",
  paddingBottom: 3,
  borderBottom: "1px solid var(--border)",
};

export const numberInput: React.CSSProperties = {
  width: 62,
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 4,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "2px 5px",
};

export const TIER_UNITS = [
  { value: "day", label: "Days" },
  { value: "week", label: "Weeks" },
  { value: "month", label: "Months" },
  { value: "quarter", label: "Quarters" },
  { value: "year", label: "Years" },
  { value: "fiscalYear", label: "Fiscal years" },
  { value: "projectWeek", label: "Project weeks" },
] as const;

/**
 * How many rows the §12.9 anchor picker offers. A dropdown of a 16,000-row
 * programme is not a control; the cap is right and the COUNT it drops is
 * surfaced beside it (invariant 8).
 */
export const ROW_OPTION_LIMIT = 200;

/**
 * The long edge is capped. A 3000px logo is a photograph's worth of samples
 * for a title block, and it would hit `MAX_IMAGE_BYTES` for reasons the author
 * cannot see. The cap is reported alongside the result (invariant 8).
 */
export const MAX_IMAGE_EDGE = 1200;

/**
 * A stored image's size, in units a reader can act on.
 *
 * ⚠ **Because `Math.round(bytes / 1024)` printed "0 KB" for a real logo**, which
 * says "nothing was stored" about a file that stored perfectly — the same
 * invariant-8 failure as not reporting at all, arrived at by rounding. Found by
 * driving the panel and reading what it actually said.
 */
export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  const kb = bytes / 1024;
  return kb < 10 ? `${kb.toFixed(1)} KB` : `${Math.round(kb)} KB`;
}
