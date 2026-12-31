/**
 * Spreadsheet-style conditional formatting rule recipes and human-readable sentences.
 */

import type { FormatRule, RowFormat } from "./formatting";
import type { Column } from "./column";
import type { ColumnId } from "./ids";
import { BUILTIN_NAMED_STYLES, cloneFormat } from "./namedStyle";

export interface RuleRecipe {
  id: string;
  label: string;
  description: string;
  ruleName: string;
  combinator: "and" | "or";
  conditions: {
    /** Match by column system key or case-insensitive name. */
    system?: string;
    nameFallbacks?: string[];
    op: FormatRule["condition"]["conditions"][number]["op"];
    value?: unknown;
  }[];
  styleId: string;
}

export const RULE_RECIPES: readonly RuleRecipe[] = [
  {
    id: "overdue",
    label: "Overdue",
    description: "Finish is in the past and % Complete < 100%",
    ruleName: "Overdue tasks",
    combinator: "and",
    conditions: [
      { system: "finish", nameFallbacks: ["finish", "end"], op: "isInPast" },
      { system: "percentCompleteDuration", nameFallbacks: ["% complete", "percent complete"], op: "lessThan", value: 100 },
    ],
    styleId: "style_overdue_alert",
  },
  {
    id: "due_7d",
    label: "Due in 7d",
    description: "Finish falls within the next 7 days and is incomplete",
    ruleName: "Due in next 7 days",
    combinator: "and",
    conditions: [
      { system: "finish", nameFallbacks: ["finish", "end"], op: "isInNextDays", value: 7 },
      { system: "percentCompleteDuration", nameFallbacks: ["% complete", "percent complete"], op: "lessThan", value: 100 },
    ],
    styleId: "style_due_soon_amber",
  },
  {
    id: "starting_week",
    label: "Starting this week",
    description: "Start falls inside the current week",
    ruleName: "Starting this week",
    combinator: "and",
    conditions: [{ system: "start", nameFallbacks: ["start"], op: "isThisWeek" }],
    styleId: "style_starting_soon_blue",
  },
  {
    id: "critical",
    label: "Critical",
    description: "Driving-path tasks where Critical is true",
    ruleName: "Critical path",
    combinator: "and",
    conditions: [{ system: "critical", nameFallbacks: ["critical"], op: "equals", value: true }],
    styleId: "style_critical_red",
  },
  {
    id: "near_critical",
    label: "Near-critical",
    description: "Total Float < 5d and not already critical",
    ruleName: "Near-critical (Float < 5d)",
    combinator: "and",
    conditions: [
      { system: "totalFloat", nameFallbacks: ["total float"], op: "lessThan", value: 5 },
      { system: "critical", nameFallbacks: ["critical"], op: "equals", value: false },
    ],
    styleId: "style_due_soon_amber",
  },
  {
    id: "completed",
    label: "Completed",
    description: "Tasks where % Complete >= 100%",
    ruleName: "Completed tasks",
    combinator: "and",
    conditions: [{ system: "percentCompleteDuration", nameFallbacks: ["% complete", "percent complete"], op: "greaterOrEqual", value: 100 }],
    styleId: "style_completed_muted",
  },
  {
    id: "behind_baseline",
    label: "Behind baseline",
    description: "Finish Variance > 0d behind baseline",
    ruleName: "Behind baseline",
    combinator: "and",
    conditions: [{ system: "finishVariance", nameFallbacks: ["finish variance"], op: "greaterThan", value: 0 }],
    styleId: "style_overdue_alert",
  },
  {
    id: "bid_scope_gap",
    label: "Scope gap / zero",
    description: "Highlight 5D workbook rows where quote, quantity, or period value is 0",
    ruleName: "Scope gap or zero value",
    combinator: "and",
    conditions: [
      {
        nameFallbacks: ["reconciled qty", "2d takeoff qty", "3d bim qty", "this period", "scheduled value"],
        op: "equals",
        value: 0,
      },
    ],
    styleId: "style_due_soon_amber",
  },
  {
    id: "quantity_drifted",
    label: "2D/3D drifted",
    description: "Highlight rows where 2D vs 3D Drift Status is drifted or variance exceeds 5%",
    ruleName: "2D vs 3D quantity drift",
    combinator: "or",
    conditions: [
      { nameFallbacks: ["drift status", "status"], op: "equals", value: "drifted" },
      { nameFallbacks: ["drift %", "variance %"], op: "greaterThan", value: 5 },
    ],
    styleId: "style_overdue_alert",
  },
  {
    id: "fully_billed",
    label: "100% billed",
    description: "Pay-app or SOV lines where % Complete >= 100%",
    ruleName: "100% billed lines",
    combinator: "and",
    conditions: [{ nameFallbacks: ["% complete", "percent complete"], op: "greaterOrEqual", value: 100 }],
    styleId: "style_studio_sage",
  },
];

function resolveColumn(columns: readonly Column[], spec: RuleRecipe["conditions"][number]): Column | undefined {
  if (spec.system) {
    const bySystem = columns.find((c) => c.system === spec.system);
    if (bySystem) return bySystem;
  }
  if (spec.nameFallbacks?.length) {
    const lower = spec.nameFallbacks.map((s) => s.toLowerCase());
    const byName = columns.find((c) => lower.includes(c.name.trim().toLowerCase()));
    if (byName) return byName;
  }
  return columns[0];
}

export function buildRulePatchFromRecipe(
  recipe: RuleRecipe,
  columns: readonly Column[],
): {
  name: string;
  condition: FormatRule["condition"];
  format: RowFormat;
} {
  const conditions: FormatRule["condition"]["conditions"] = [];
  for (const c of recipe.conditions) {
    const col = resolveColumn(columns, c);
    if (!col) continue;
    conditions.push({
      columnId: col.id as ColumnId,
      op: c.op,
      ...(c.value !== undefined ? { value: c.value } : {}),
    });
  }
  const style = BUILTIN_NAMED_STYLES.find((s) => s.id === recipe.styleId);
  return {
    name: recipe.ruleName,
    condition: { combinator: recipe.combinator, conditions },
    format: cloneFormat(style?.format ?? {}),
  };
}

const OP_WORDS: Record<string, string> = {
  equals: "is",
  notEquals: "is not",
  contains: "contains",
  notContains: "does not contain",
  isEmpty: "is empty",
  isNotEmpty: "is not empty",
  greaterThan: ">",
  lessThan: "<",
  greaterOrEqual: ">=",
  lessOrEqual: "<=",
  between: "is between",
  isBefore: "is before",
  isAfter: "is after",
  isToday: "is today",
  isInPast: "is in the past",
  isInFuture: "is in the future",
  isInNextDays: "is in next",
  isInLastDays: "is in last",
  isThisWeek: "is this week",
};

const NO_VALUE_OPS = new Set(["isEmpty", "isNotEmpty", "isToday", "isInPast", "isInFuture", "isThisWeek"]);

export function formatRuleSentence(
  rule: Pick<FormatRule, "condition" | "format" | "columnIds">,
  columnNameOf: (columnId: string) => string | undefined,
): string {
  const { conditions, combinator } = rule.condition;
  let condText: string;
  if (conditions.length === 0) {
    condText = "For every row";
  } else {
    const parts = conditions.map((c) => {
      const col = columnNameOf(c.columnId) || "Column";
      const opWord = OP_WORDS[c.op] ?? c.op;
      if (NO_VALUE_OPS.has(c.op)) return `${col} ${opWord}`;
      if (c.op === "isInNextDays" || c.op === "isInLastDays") {
        return `${col} ${opWord} ${c.value ?? 0}d`;
      }
      if (c.op === "between") {
        const [lo, hi] = Array.isArray(c.value) ? c.value : ["?", "?"];
        return `${col} is between ${lo ?? "?"} and ${hi ?? "?"}`;
      }
      return `${col} ${opWord} ${String(c.value ?? "")}`;
    });
    condText = `When ${parts.join(combinator === "or" ? " OR " : " AND ")}`;
  }
  const scope =
    rule.columnIds.length === 0
      ? "whole row & bar"
      : rule.columnIds.map((id) => columnNameOf(id) || id).join(", ");
  return `${condText} → apply to ${scope}`;
}
