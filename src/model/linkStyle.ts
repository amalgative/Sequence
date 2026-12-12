/**
 * Relationship-line styling — `spec.md` §6.2.
 *
 * §6.2: **a line's appearance states what the line is doing, not what type it
 * is.** The question a scheduler asks of a 4,000-row programme is *which of these
 * is driving the date* — never *which of these is finish-to-start* — so weight and
 * colour encode state, and the type is left to selection and the detail panel
 * (§3.7).
 *
 * ⚠ **Shared, for the same reason `barFill.ts` and `barShape.ts` are.** The Gantt
 * and the plotter both draw relationship lines. Before this module they each
 * decided appearance for themselves, and the plotter drew every line identically —
 * so a critical chain that was obvious on screen printed as a grey wash. §12.5
 * allows a page to look different from the screen; it does not allow the two to
 * DISAGREE about which dependency is driving the programme. One decision, two
 * renderers.
 *
 * ⚠ **This module returns a role and a multiplier, never a colour or a pixel
 * width.** A colour would have to come from one palette or the other (the screen
 * reads CSS variables, the page reads the template's §12.7 palette), and a width
 * in pixels is meaningless on paper — the same reasoning `PageSetup.mmPerDay`
 * records. Each renderer maps the role to its own ink and the multiplier to its
 * own base weight.
 */

import { formatLag } from "./predecessorCell";

/** What a relationship line is doing — §6.2's table, in order of emphasis. */
export type LinkState = "critical" | "driving" | "other";

export interface LinkStyle {
  /** Which ink: the palette's critical colour, its line colour, or a muted one. */
  role: "critical" | "normal" | "muted";
  /** Multiplier on the renderer's own base line weight. */
  weight: number;
  opacity: number;
}

/**
 * Which state a link is in.
 *
 * ⚠ **Critical only when the link is what MAKES it critical**: a *driving* link
 * between two critical rows. A non-driving link arriving at a critical task is not
 * on the critical path, and drawing it as though it were is the most misleading
 * thing either renderer could do — it would invent a dependency chain that the
 * engine never computed and that no float figure supports.
 */
export function linkState(link: {
  driving: boolean;
  predecessorCritical: boolean;
  successorCritical: boolean;
}): LinkState {
  if (link.driving && link.predecessorCritical && link.successorCritical) return "critical";
  return link.driving ? "driving" : "other";
}

/**
 * §6.2's emphasis table. The RELATIVE order is fixed — critical heavier than
 * driving heavier than non-driving — and only the renderer's base weight varies.
 */
export function linkStyle(state: LinkState): LinkStyle {
  switch (state) {
    case "critical":
      return { role: "critical", weight: 1.8, opacity: 0.95 };
    case "driving":
      return { role: "normal", weight: 1, opacity: 0.8 };
    case "other":
      return { role: "muted", weight: 0.7, opacity: 0.45 };
  }
}

/**
 * §6.2's dash rule, as a predicate — **dash means one thing only: a dependency
 * with an end you cannot see.**
 *
 * Where a filter, a collapsed summary or a dynamic view (§14.2) hides one end of a
 * relationship, the line is dashed and stops at the edge of what is shown. This is
 * `plan.md` invariant 8 applied to logic: a dependency that vanished because a row
 * was filtered out is a dependency somebody will plan around.
 *
 * ⚠ **Because dash carries that meaning, nothing else may use it.** Not the
 * relationship type, and not a conditional format. A function rather than a bare
 * boolean so the rule has one place to be read from and cited.
 */
export function linkIsDashed(endHidden: boolean): boolean {
  return endHidden;
}

/** The dash pattern for a link with a hidden end, in the renderer's own units. */
export const HIDDEN_END_DASH: readonly [number, number] = [3, 3];

/**
 * §6.2 — "lag is labelled at the line's midpoint when non-zero, and not drawn at
 * all when zero". Returns null when there is nothing to say.
 *
 * A lag is a decision somebody made and is worth reading off the screen; a `+0d`
 * on every line is noise.
 */
export function lagLabel(lagDays: number, elapsed?: boolean): string | null {
  return formatLag(lagDays, elapsed) || null;
}
