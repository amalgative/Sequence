/**
 * Named rule sets — `spec.md` §3.8, and §18.4's "templates and standards".
 *
 * §3.8: "A rule set can also be **saved to the workspace as a named standard**
 * and applied to another sheet (§18.4); applying it **adds** its rules to the
 * existing list rather than replacing it, because a sheet that silently lost its
 * own formatting on import would be the worst possible outcome of a helpful
 * act."
 *
 * ⚠ **Workspace level, not sheet data.** A standard is exactly what §18.4 calls
 * a workspace-level reusable object, on the same reasoning `outputStore` records
 * for templates: putting it in the `.ammg` (A15) would tie a company's house
 * style to one programme. The sheet's own `formatRules` remain sheet data and
 * travel with the file — those are two different objects and this file is only
 * about the second.
 *
 * ⚠ This is `plan.md` invariant 5 — "bindings, styles, palettes, templates and
 * column sets are **data, not code**". A named standard is a document.
 */

import { z } from "zod";
import { FormatRuleSchema, type FormatRule } from "./formatting";
import { idSchema, newId } from "./ids";

export const RuleSetSchema = z
  .object({
    id: idSchema("ruleset"),
    name: z.string().min(1),
    /**
     * ⚠ Rules are stored WITH their ids, and those ids are deliberately not
     * meaningful outside the set — `applyRuleSet` reissues every one. They are
     * kept only so a set round-trips through JSON as the same shape a sheet
     * uses, rather than as a second, nearly-identical schema.
     */
    rules: z.array(FormatRuleSchema),
  })
  .strict();

export type RuleSet = z.infer<typeof RuleSetSchema>;

export function createRuleSet(name: string, rules: FormatRule[]): RuleSet {
  return RuleSetSchema.parse({
    id: newId("ruleset"),
    name: name.trim() || "Untitled",
    // Deep-cloned: a standard must not change because someone later edited the
    // sheet it was captured from. Invariant 5 — it is a document, not a view.
    rules: structuredClone(rules),
  });
}

/**
 * What applying a set to a sheet produces — §3.8's "adds, rather than replaces".
 *
 * ⚠ **Appended at the END, which is the LOWEST precedence.** §3.5 resolves
 * first-match-per-property and §3.8 says "order is the semantics", so where the
 * two lists disagree the sheet's own rules win. That is the whole point of
 * "adds": an imported standard that could silently repaint a programme the
 * author had already formatted would be the failure §3.8 names, just arriving by
 * a different route than deletion.
 *
 * ⚠ **Every rule gets a FRESH id.** Rule ids key `sourceByProperty` ("which rule
 * won"), `updateRule`, `deleteRule` and `moveRule`. Applying a set twice — or
 * applying one captured from this same sheet — would otherwise put two rules
 * with one id in the list, and every one of those operations would hit both.
 */
export function applyRuleSet(existing: FormatRule[], set: RuleSet): FormatRule[] {
  return [...existing, ...set.rules.map((r) => ({ ...structuredClone(r), id: newId("rule") }))];
}

/**
 * Parse a saved blob, dropping anything that no longer validates.
 *
 * ⚠ Same reasoning as `parseTemplates`: a standard is DATA, so it can be
 * hand-edited or written by an older build, and one bad entry must not cost the
 * user the rest of their standards or throw on startup. ⚠ A set whose *rules*
 * partly fail is dropped WHOLE rather than half-applied — a standard missing
 * three of its eight rules is not the standard, and applying it would look like
 * it worked.
 */
export function parseRuleSets(json: string | null): RuleSet[] {
  if (!json) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: RuleSet[] = [];
  for (const entry of raw) {
    const parsed = RuleSetSchema.safeParse(entry);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}
