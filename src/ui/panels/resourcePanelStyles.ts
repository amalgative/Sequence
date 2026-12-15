import type React from "react";
import type { Assignment } from "../../model/assignment";
import type { ResourceKind } from "../../model/resource";

/** §7.3's three unit kinds, in the spec's own words. */
export const UNIT_KIND_LABEL: Record<Assignment["unitKind"], string> = {
  percent: "% of capacity",
  headcount: "headcount",
  hours: "hours (total)",
};

export const KIND_LABEL: Record<ResourceKind, string> = {
  person: "Person",
  crew: "Crew",
  equipment: "Equipment",
  material: "Material",
};

export const field: React.CSSProperties = {
  width: "100%",
  /**
   * ⚠⚠ **`backgroundColor`, NOT the `background` shorthand.** This style is
   * applied to a native `<select>`, and `theme/tokens.css` draws that control's
   * caret with a `background-image` — which the SHORTHAND silently resets to
   * `none`. ✅ Driven: with `background:` here the select themed correctly and
   * had no arrow at all, so it was indistinguishable from a text input.
   *
   * ⚠ Every panel with a native select carries the same constant and the same
   * correction. The colour is identical either way; only the reset differs.
   */
  backgroundColor: "var(--bg-app)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "3px 5px",
};

/**
 * Which of §7.1's per-kind attributes each kind actually has.
 *
 * ⚠⚠ **From the spec's TABLE, not from `resource.ts`'s grouping comment.** That
 * comment reads "── equipment and material ──" over `leadTimeDays`,
 * `unitOfMeasure` and `supplier`, while §7.1 gives Equipment only "mobilization
 * lead time" and Material "Unit of measure, unit cost, supplier, lead time".
 * Following the comment would offer a unit of measure for a telehandler.
 *
 * ⚠ A CREW has none of them — §7.1 gives it a blended rate and its own calendar
 * — so it gets no section at all rather than an empty one.
 */
export const DETAIL_FIELDS: Record<ResourceKind, readonly string[]> = {
  person: ["tags"],
  crew: [],
  equipment: ["leadTimeDays"],
  material: ["leadTimeDays", "unitOfMeasure", "supplier"],
};

export const detailRow: React.CSSProperties = {
  display: "flex",
  alignItems: "baseline",
  gap: 5,
  marginBottom: 3,
};
export const detailLabel: React.CSSProperties = { color: "var(--text-dim)", fontSize: 10, width: 58 };
export const detailUnit: React.CSSProperties = { color: "var(--text-dim)", fontSize: 10 };
export const detailInput: React.CSSProperties = {
  background: "var(--bg-input, transparent)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text)",
  font: "inherit",
  fontSize: 11,
  padding: "1px 4px",
  width: 56,
};

export const ghost: React.CSSProperties = {
  background: "transparent",
  border: "1px solid var(--border)",
  borderRadius: 3,
  color: "var(--text-dim)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 10,
  padding: "1px 5px",
};

