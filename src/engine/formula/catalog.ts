/**
 * Catalog of built-in formula functions for evaluation help and cell editor autocomplete.
 */

export type FormulaCategory = "math" | "logic" | "date" | "text" | "hierarchy" | "lookup";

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
  { name: "COUNTIF", signature: "COUNTIF(range, match)", summary: "Count cells matching a criterion", category: "math" },
  { name: "COUNTIFS", signature: "COUNTIFS(range1, criteria1, …)", summary: "Count cells matching all criteria pairs", category: "math" },
  { name: "SUMIF", signature: "SUMIF(range, match, [sumRange])", summary: "Sum cells where condition matches", category: "math" },
  { name: "SUMIFS", signature: "SUMIFS(sumRange, range1, criteria1, …)", summary: "Sum cells matching all criteria pairs", category: "math" },
  { name: "AVERAGEIFS", signature: "AVERAGEIFS(avgRange, range1, criteria1, …)", summary: "Average numeric cells matching all criteria pairs", category: "math" },
  { name: "ROUND", signature: "ROUND(value, [decimals])", summary: "Round number to decimal places", category: "math" },
  { name: "ROUNDUP", signature: "ROUNDUP(value, [decimals])", summary: "Round number away from zero", category: "math" },
  { name: "ROUNDDOWN", signature: "ROUNDDOWN(value, [decimals])", summary: "Round number toward zero", category: "math" },
  { name: "CEILING", signature: "CEILING(value, [significance])", summary: "Round up to nearest multiple of significance", category: "math" },
  { name: "FLOOR", signature: "FLOOR(value, [significance])", summary: "Round down to nearest multiple of significance", category: "math" },
  { name: "MOD", signature: "MOD(number, divisor)", summary: "Remainder after division (divisor sign)", category: "math" },
  { name: "CLAMP", signature: "CLAMP(value, min, max)", summary: "Clamp number between min and max", category: "math" },
  { name: "RANK", signature: "RANK(value, range, [order])", summary: "Rank of value in range (0=desc, 1=asc)", category: "math" },
  { name: "ABS", signature: "ABS(value)", summary: "Absolute numeric value", category: "math" },

  { name: "XLOOKUP", signature: "XLOOKUP(lookup, lookupRange, returnRange, [ifNotFound], [matchMode], [searchMode])", summary: "Look up a value across same-sheet or cross-sheet columns", category: "lookup" },
  { name: "INDEX", signature: "INDEX(range, rowNum, [colNum])", summary: "Return item at 1-based position in a range", category: "lookup" },
  { name: "MATCH", signature: "MATCH(lookup, lookupRange, [matchType])", summary: "Return 1-based position of a matching value in a range", category: "lookup" },
  { name: "SLICE", signature: "SLICE(range, startRow, [endRow])", summary: "Return 1-based inclusive row slice of a column range", category: "lookup" },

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
  { name: "ALL", signature: "ALL(expr)", summary: "Evaluate across all rows on the current sheet", category: "hierarchy" },
];
