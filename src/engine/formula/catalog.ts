/**
 * Catalog of built-in formula functions for evaluation help and cell editor autocomplete.
 */

export type FormulaCategory = "math" | "logic" | "date" | "text" | "hierarchy";

export interface FormulaFnSpec {
  name: string;
  signature: string;
  summary: string;
  category: FormulaCategory;
}

export const FORMULA_FUNCTIONS: readonly FormulaFnSpec[] = [
  { name: "SUM", signature: "SUM(values…)", summary: "Sum numeric values or scoped ranges", category: "math" },
  { name: "AVG", signature: "AVG(values…)", summary: "Arithmetic mean of numeric values", category: "math" },
  { name: "MIN", signature: "MIN(values…)", summary: "Minimum numeric value", category: "math" },
  { name: "MAX", signature: "MAX(values…)", summary: "Maximum numeric value", category: "math" },
  { name: "COUNT", signature: "COUNT(values…)", summary: "Count non-empty values", category: "math" },
  { name: "COUNTIF", signature: "COUNTIF(range, match)", summary: "Count cells matching a value", category: "math" },
  { name: "SUMIF", signature: "SUMIF(range, match, [sumRange])", summary: "Sum cells where condition matches", category: "math" },
  { name: "ROUND", signature: "ROUND(value, [decimals])", summary: "Round number to decimal places", category: "math" },
  { name: "ABS", signature: "ABS(value)", summary: "Absolute numeric value", category: "math" },

  { name: "IF", signature: "IF(condition, whenTrue, [whenFalse])", summary: "Return one value if true, another if false", category: "logic" },
  { name: "IFERROR", signature: "IFERROR(expr, fallback)", summary: "Return fallback if expression raises an error", category: "logic" },
  { name: "COALESCE", signature: "COALESCE(values…)", summary: "First non-empty argument", category: "logic" },
  { name: "AND", signature: "AND(conditions…)", summary: "True when all arguments are truthy", category: "logic" },
  { name: "OR", signature: "OR(conditions…)", summary: "True when any argument is truthy", category: "logic" },
  { name: "NOT", signature: "NOT(condition)", summary: "Logical negation", category: "logic" },
  { name: "ISBLANK", signature: "ISBLANK(value)", summary: "True when value is null or empty", category: "logic" },

  { name: "TODAY", signature: "TODAY()", summary: "Current local date as YYYY-MM-DD", category: "date" },
  { name: "WORKDAY", signature: "WORKDAY(startDate, days)", summary: "Offset a date by working days on the row calendar", category: "date" },
  { name: "NETWORKDAYS", signature: "NETWORKDAYS(startDate, endDate)", summary: "Working days between two dates on the row calendar", category: "date" },
  { name: "DAYS", signature: "DAYS(endDate, startDate)", summary: "Calendar day difference between two dates", category: "date" },

  { name: "CONCAT", signature: "CONCAT(parts…)", summary: "Join values into one string", category: "text" },
  { name: "JOIN", signature: "JOIN(parts…)", summary: "Join values into one string", category: "text" },
  { name: "LEN", signature: "LEN(text)", summary: "Character count", category: "text" },
  { name: "LEFT", signature: "LEFT(text, count)", summary: "First count characters", category: "text" },
  { name: "RIGHT", signature: "RIGHT(text, count)", summary: "Last count characters", category: "text" },
  { name: "MID", signature: "MID(text, start, count)", summary: "Substring starting at 1-based index", category: "text" },
  { name: "TRIM", signature: "TRIM(text)", summary: "Trim surrounding whitespace", category: "text" },
  { name: "UPPER", signature: "UPPER(text)", summary: "Convert text to uppercase", category: "text" },
  { name: "LOWER", signature: "LOWER(text)", summary: "Convert text to lowercase", category: "text" },

  { name: "CHILDREN", signature: "CHILDREN(expr)", summary: "Evaluate across direct child rows", category: "hierarchy" },
  { name: "PARENT", signature: "PARENT(expr)", summary: "Evaluate on the immediate parent row", category: "hierarchy" },
  { name: "ANCESTORS", signature: "ANCESTORS(expr)", summary: "Evaluate across all ancestor rows", category: "hierarchy" },
  { name: "DESCENDANTS", signature: "DESCENDANTS(expr)", summary: "Evaluate across all descendant rows", category: "hierarchy" },
];
