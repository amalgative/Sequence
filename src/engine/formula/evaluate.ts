/**
 * Formula evaluation — `spec.md` §3.6, `plan.md` A10.
 *
 * Cells are resolved in **topological order over an explicit dependency graph**,
 * not by recursive evaluation with a visited set. Two things fall out of that,
 * and both are required rather than nice:
 *
 * - **Cycles are reported, not just detected.** §3.6 says "circular references
 *   are detected and reported *with the cycle listed*, cell by cell". A visited
 *   set can say "there is a loop"; only the graph knows which cells are in it.
 * - **Nothing is evaluated twice.** A summary reading `SUM(CHILDREN([Cost]))`
 *   over a deep tree would otherwise re-walk the same subtrees repeatedly.
 *
 * The hierarchy functions are the point of the exercise (§3.6): `CHILDREN`,
 * `PARENT`, `ANCESTORS` and `DESCENDANTS` are what let a summary compute over
 * its subtree without hardcoded ranges, and their absence is what forces people
 * back to a spreadsheet.
 */

import { childrenOf, descendantsOf, ancestorsOf, type Row, type Sheet } from "../../model";
import { formatCell } from "../../model/coerce";
import type { DisplayFormat } from "../../model/displayFormat";
import type { FormulaCellReader } from "../../model/rowDetail";
import { WorkingCalendar } from "../calendar/calendar";
import { rowCalendarResolver, type RowCalendarResolver } from "../bridge";
import { fromDayIndex, toDayIndex } from "../../model/dates";
import { dependencies, FormulaError, formulaSource, isFormula, parse, type Node } from "./parse";

export type Value = number | string | boolean | null;

export interface CellRef {
  rowId: string;
  columnId: string;
  sheetId?: string;
}

export interface FormulaCycle {
  /** The cells in the loop, in order, closing back on the first. */
  path: CellRef[];
}

export interface EvaluationResult {
  /** `rowId\u0000columnId` → computed value. Only formula cells appear. */
  values: Map<string, Value>;
  errors: Map<string, string>;
  cycles: FormulaCycle[];
  /** `summaryFieldId` → computed value for formula-backed Sheet Summary fields. */
  summaryValues?: Map<string, Value>;
  summaryErrors?: Map<string, string>;
}

const SUMMARY_ROW_SENTINEL = "__summary__";
const key = (rowId: string, columnId: string) => `${rowId}\u0000${columnId}`;
const skey = (sheetId: string, rowId: string, columnId: string) => `${sheetId}\u0000${rowId}\u0000${columnId}`;
const unskey = (k: string, includeSheetId: boolean): CellRef => {
  const [sheetId, rowId, columnId] = k.split("\u0000");
  return includeSheetId ? { rowId, columnId, sheetId } : { rowId, columnId };
};

function sheetByName(sheets: readonly Sheet[], name: string): Sheet {
  const lower = name.trim().toLowerCase();
  const matches = sheets.filter((s) => s.name.trim().toLowerCase() === lower);
  if (matches.length === 0) {
    throw new FormulaError(`There is no sheet called "${name}"`);
  }
  if (matches.length > 1) {
    throw new FormulaError(
      `"${name}" matches ${matches.length} sheets — rename one, because which is meant cannot be guessed`,
    );
  }
  return matches[0]!;
}

/**
 * ⚠⚠ **An AMBIGUOUS name is refused, not resolved to the first match.**
 *
 * This took the first of N matches, which meant two columns of one name made
 * every formula referencing it silently read whichever happened to sit earlier —
 * and system columns sit before user columns, so a `[Cost]` formula written last
 * month started returning **0** the moment a system column of that name shipped.
 * Found on 2026-08-12 by adding one: seven tests went red at once, and every one
 * of them was a *correct* formula reading an empty cell.
 *
 * A silently wrong number is the worst outcome available here — worse than an
 * error, because nobody investigates a plausible total. Refusing names the
 * problem where the user can see it, which is the rule `workspace.applyProfile`
 * already follows for two profiles sharing a name.
 */
function columnIdByName(sheet: Sheet, name: string): string | undefined {
  const lower = name.toLowerCase();
  const matches = sheet.columns.filter((c) => c.name.toLowerCase() === lower);
  if (matches.length > 1) {
    throw new FormulaError(
      `"${name}" matches ${matches.length} columns — rename one, because which is meant cannot be guessed`,
    );
  }
  return matches[0]?.id;
}

function summaryFieldByName(sheet: Sheet, name: string) {
  const lower = name.trim().toLowerCase();
  const matches = (sheet.summaryFields ?? []).filter((f) => f.name.trim().toLowerCase() === lower);
  if (matches.length > 1) {
    throw new FormulaError(
      `"${name}" matches ${matches.length} summary fields — rename one, because which is meant cannot be guessed`,
    );
  }
  return matches[0];
}

/** Which rows a scope resolves to, for a given anchor row. */
function scopeRows(sheet: Sheet, row: Row | null, scope: string): Row[] {
  if (scope === "all") return sheet.rows;
  if (!row) return [];
  switch (scope) {
    case "children":
      return childrenOf(sheet.rows, row.id);
    case "descendants":
      return descendantsOf(sheet.rows, row.id);
    case "ancestors":
      return ancestorsOf(sheet.rows, row.id);
    case "parent": {
      const p = sheet.rows.find((r) => r.id === row.parentId);
      return p ? [p] : [];
    }
    default:
      return [row];
  }
}

function sliceRows(rows: readonly Row[], start1?: number, end1?: number): readonly Row[] {
  if (start1 === undefined && end1 === undefined) return rows;
  const lo = Math.max(0, (start1 ?? 1) - 1);
  const hi = end1 === undefined ? rows.length : Math.min(rows.length, Math.max(lo, end1));
  return rows.slice(lo, hi);
}

function tryNum(v: Value): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean" || v === null || v === "") return null;
  const s = String(v).trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function wildcardToRegex(pattern: string): RegExp {
  let out = "^";
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;
    if (ch === "~" && i + 1 < pattern.length) {
      const next = pattern[++i]!;
      out += next.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else if (ch === "*") {
      out += ".*";
    } else if (ch === "?") {
      out += ".";
    } else {
      out += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  out += "$";
  return new RegExp(out, "i");
}

function compareValues(a: Value, b: Value): number {
  const na = tryNum(a);
  const nb = tryNum(b);
  if (na !== null && nb !== null) return na - nb;
  const sa = String(a ?? "").trim().toLowerCase();
  const sb = String(b ?? "").trim().toLowerCase();
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function valuesEqual(a: Value, b: Value): boolean {
  if (a === b) return true;
  if ((a === null || a === "") && (b === null || b === "")) return true;
  const na = tryNum(a);
  const nb = tryNum(b);
  if (na !== null && nb !== null) return na === nb;
  return String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
}

function matchesCriteria(cellVal: Value, criteria: Value): boolean {
  if (typeof criteria === "string") {
    const opMatch = /^(>=|<=|<>|>|<|=)(.*)$/.exec(criteria);
    if (opMatch) {
      const [, op, rhsRaw] = opMatch;
      const rhs = rhsRaw!.trim();
      if (op === "=") return valuesEqual(cellVal, rhs);
      if (op === "<>") return !valuesEqual(cellVal, rhs);
      if (cellVal === null || cellVal === "") return false;
      const cmp = compareValues(cellVal, rhs);
      if (op === ">") return cmp > 0;
      if (op === ">=") return cmp >= 0;
      if (op === "<") return cmp < 0;
      if (op === "<=") return cmp <= 0;
    }
    if (criteria.includes("*") || criteria.includes("?") || criteria.includes("~")) {
      return wildcardToRegex(criteria).test(String(cellVal ?? ""));
    }
  }
  return valuesEqual(cellVal, criteria);
}

/** Guard IEEE-754 scaling artefacts (e.g. `1.1 * 100 = 110.00000000000001`). */
function cleanFloat(n: number): number {
  return Number.isFinite(n) ? Number(n.toPrecision(15)) : n;
}

function num(v: Value): number {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v === null || v === "") return 0;
  const n = Number(v);
  if (Number.isNaN(n)) throw new FormulaError(`"${v}" is not a number`);
  return n;
}

function flat(args: (Value | Value[])[]): Value[] {
  return args.flatMap((a) => (Array.isArray(a) ? a : [a]));
}

function nums(args: (Value | Value[])[]): number[] {
  return flat(args)
    .filter((v) => v !== null && v !== "")
    .map(num);
}

function truthy(v: Value): boolean {
  return typeof v === "boolean" ? v : typeof v === "number" ? v !== 0 : Boolean(v);
}

function localTodayIso(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function evaluateSheet(
  sheet: Sheet,
  projectSheets?: readonly Sheet[],
  opts?: { todayIso?: string },
): EvaluationResult {
  const todayIso = opts?.todayIso ?? localTodayIso();
  const allSheets: Sheet[] =
    projectSheets && projectSheets.length > 0
      ? projectSheets.some((s) => s.id === sheet.id)
        ? projectSheets.map((s) => (s.id === sheet.id ? sheet : s))
        : [sheet, ...projectSheets]
      : [sheet];
  const multiSheetMode = allSheets.length > 1;
  const sheetById = new Map<string, Sheet>(allSheets.map((s) => [s.id, s]));
  const rowBySheetAndId = new Map<string, Map<string, Row>>(
    allSheets.map((s) => [s.id, new Map(s.rows.map((r) => [r.id, r]))]),
  );

  const allValues = new Map<string, Value>();
  const allErrors = new Map<string, string>();
  const cycles: FormulaCycle[] = [];

  const resolvers = new Map<string, RowCalendarResolver>();
  const compiled = new Map<string, WorkingCalendar>();
  const calendarOf = (currentSheet: Sheet, row: Row | null): WorkingCalendar => {
    let resolver = resolvers.get(currentSheet.id);
    if (!resolver) {
      resolver = rowCalendarResolver(currentSheet);
      resolvers.set(currentSheet.id, resolver);
    }
    const id = row ? resolver.idOf(row) : (currentSheet.schedule.projectCalendar?.id ?? resolver.defs[0]!.id);
    const cacheKey = `${currentSheet.id}\u0000${id}`;
    let cal = compiled.get(cacheKey);
    if (!cal) {
      const def = resolver.defs.find((d) => d.id === id) ?? resolver.defs[0]!;
      cal = new WorkingCalendar(def, toDayIndex("2000-01-01"), toDayIndex("2060-01-01"));
      compiled.set(cacheKey, cal);
    }
    return cal;
  };

  const summaryBySheetAndId = new Map<string, Map<string, Value>>(
    allSheets.map((s) => [
      s.id,
      new Map((s.summaryFields ?? []).map((f) => [f.id, (f.value ?? null) as Value])),
    ]),
  );

  // ---- 1. find the formula cells & summary fields across all sheets and parse them once ----
  interface Cell {
    sheet: Sheet;
    row: Row | null;
    ref: CellRef;
    ast: Node;
    deps: string[];
  }
  const resolveDeps = (s: Sheet, row: Row | null, ast: Node): string[] => {
    const deps: string[] = [];
    for (const d of dependencies(ast)) {
      if (d.scope === "summary") {
        const field = summaryFieldByName(s, d.column);
        if (!field) throw new FormulaError(`There is no summary field called "${d.column}"`);
        deps.push(skey(s.id, SUMMARY_ROW_SENTINEL, field.id));
      } else if (d.scope === "sheetSummary" && d.sheet) {
        const targetSheet = sheetByName(allSheets, d.sheet);
        const field = summaryFieldByName(targetSheet, d.column);
        if (!field) {
          throw new FormulaError(`There is no summary field called "${d.column}" on sheet "${targetSheet.name}"`);
        }
        deps.push(skey(targetSheet.id, SUMMARY_ROW_SENTINEL, field.id));
      } else if (d.scope === "sheet" && d.sheet) {
        const targetSheet = sheetByName(allSheets, d.sheet);
        const targetColId = columnIdByName(targetSheet, d.column);
        if (!targetColId) {
          throw new FormulaError(`There is no column called "${d.column}" on sheet "${targetSheet.name}"`);
        }
        for (const targetRow of sliceRows(targetSheet.rows, d.rowStart, d.rowEnd)) {
          deps.push(skey(targetSheet.id, targetRow.id, targetColId));
        }
      } else {
        const colId = columnIdByName(s, d.column);
        if (!colId) {
          throw new FormulaError(`There is no column called "${d.column}"`);
        }
        const targets =
          d.scope === "all"
            ? sliceRows(s.rows, d.rowStart, d.rowEnd)
            : scopeRows(s, row, d.scope);
        for (const target of targets) {
          deps.push(skey(s.id, target.id, colId));
        }
      }
    }
    return deps;
  };

  const cells = new Map<string, Cell>();
  for (const s of allSheets) {
    for (const field of s.summaryFields ?? []) {
      if (!isFormula(field.value)) continue;
      const k = skey(s.id, SUMMARY_ROW_SENTINEL, field.id);
      try {
        const ast = parse(field.value);
        const deps = resolveDeps(s, null, ast);
        cells.set(k, {
          sheet: s,
          row: null,
          ref: { rowId: SUMMARY_ROW_SENTINEL, columnId: field.id, sheetId: s.id },
          ast,
          deps,
        });
      } catch (e) {
        allErrors.set(k, e instanceof Error ? e.message : String(e));
      }
    }
    for (const row of s.rows) {
      for (const col of s.columns) {
        const cellRaw = row.cells[col.id];
        const source = formulaSource(col.formula, cellRaw);
        const raw = source === "cell" ? cellRaw : source === "column" ? col.formula : undefined;
        if (!isFormula(raw)) continue;
        const k = skey(s.id, row.id, col.id);
        try {
          const ast = parse(raw);
          const deps = resolveDeps(s, row, ast);
          cells.set(k, { sheet: s, row, ref: { rowId: row.id, columnId: col.id, sheetId: s.id }, ast, deps });
        } catch (e) {
          allErrors.set(k, e instanceof Error ? e.message : String(e));
        }
      }
    }
  }

  // ---- 2. topological order, with the loop named when there is one ----
  const state = new Map<string, "visiting" | "done">();
  const order: string[] = [];
  const stack: string[] = [];
  const inCycle = new Set<string>();

  const visit = (k: string): void => {
    const s = state.get(k);
    if (s === "done") return;
    if (s === "visiting") {
      // The loop is everything on the stack from this cell onward.
      const from = stack.indexOf(k);
      const path = stack.slice(from).map((entry) => unskey(entry, multiSheetMode));
      cycles.push({ path });
      for (const c of stack.slice(from)) inCycle.add(c);
      return;
    }
    const cell = cells.get(k);
    if (!cell) return; // a plain value; nothing to order
    state.set(k, "visiting");
    stack.push(k);
    for (const d of cell.deps) visit(d);
    stack.pop();
    state.set(k, "done");
    order.push(k);
  };
  for (const k of cells.keys()) visit(k);

  for (const k of inCycle) {
    const cycle = cycles.find((c) => c.path.some((p) => skey(p.sheetId ?? sheet.id, p.rowId, p.columnId) === k));
    const crossSheetCycle = new Set((cycle?.path ?? []).map((p) => p.sheetId ?? sheet.id)).size > 1;
    const names = (cycle?.path ?? [])
      .map((p) => {
        const s = sheetById.get(p.sheetId ?? sheet.id) ?? sheet;
        if (p.rowId === SUMMARY_ROW_SENTINEL) {
          const fld = (s.summaryFields ?? []).find((f) => f.id === p.columnId)?.name ?? "?";
          return crossSheetCycle ? `${s.name}: summary [${fld}]#` : `summary [${fld}]#`;
        }
        const n = s.rows.findIndex((r) => r.id === p.rowId) + 1;
        const col = s.columns.find((c) => c.id === p.columnId)?.name ?? "?";
        return crossSheetCycle ? `${s.name}: row ${n} [${col}]` : `row ${n} [${col}]`;
      })
      .join(" → ");
    allErrors.set(k, `Circular reference: ${names} → back to the start`);
  }

  // ---- 3. evaluate ----
  const read = (sheetId: string, rowId: string, columnId: string): Value => {
    const k = skey(sheetId, rowId, columnId);
    if (allValues.has(k)) return allValues.get(k)!;
    if (allErrors.has(k)) throw new FormulaError("depends on a cell that could not be computed");
    if (rowId === SUMMARY_ROW_SENTINEL) {
      return summaryBySheetAndId.get(sheetId)?.get(columnId) ?? null;
    }
    const raw = rowBySheetAndId.get(sheetId)?.get(rowId)?.cells[columnId];
    if (raw === undefined || raw === null) return null;
    if (Array.isArray(raw)) return raw.join(", ");
    return raw as Value;
  };

  const call = (name: string, args: (Value | Value[])[], currentSheet: Sheet, row: Row | null): Value | Value[] => {
    switch (name) {
      case "SUM":
        return nums(args).reduce((a, b) => a + b, 0);
      case "AVG":
      case "AVERAGE": {
        const n = nums(args);
        return n.length ? n.reduce((a, b) => a + b, 0) / n.length : 0;
      }
      case "MIN":
        return nums(args).length ? Math.min(...nums(args)) : 0;
      case "MAX":
        return nums(args).length ? Math.max(...nums(args)) : 0;
      case "COUNT":
        return flat(args).filter((v) => v !== null && v !== "").length;
      case "COUNTIF": {
        const range = flat([args[0]]);
        const crit = flat([args[1]])[0] ?? null;
        return range.filter((v) => matchesCriteria(v, crit)).length;
      }
      case "COUNTIFS": {
        if (args.length < 2 || args.length % 2 !== 0) {
          throw new FormulaError("COUNTIFS requires pairs of (criteriaRange, criteria)");
        }
        const pairs: { range: Value[]; crit: Value }[] = [];
        for (let i = 0; i < args.length; i += 2) {
          pairs.push({ range: flat([args[i]]), crit: flat([args[i + 1]])[0] ?? null });
        }
        const len = pairs[0]!.range.length;
        for (const p of pairs) {
          if (p.range.length !== len) {
            throw new FormulaError("COUNTIFS criteria ranges must have the same length");
          }
        }
        let count = 0;
        for (let i = 0; i < len; i++) {
          if (pairs.every((p) => matchesCriteria(p.range[i] ?? null, p.crit))) count++;
        }
        return count;
      }
      case "SUMIF": {
        const range = flat([args[0]]);
        const crit = flat([args[1]])[0] ?? null;
        const sumRange = args[2] !== undefined ? flat([args[2]]) : range;
        return range.reduce<number>(
          (acc, v, i) => (matchesCriteria(v, crit) ? acc + num(sumRange[i] ?? 0) : acc),
          0,
        );
      }
      case "SUMIFS": {
        if (args.length < 3 || (args.length - 1) % 2 !== 0) {
          throw new FormulaError("SUMIFS requires (sumRange, criteriaRange1, criteria1, …)");
        }
        const sumRange = flat([args[0]]);
        const pairs: { range: Value[]; crit: Value }[] = [];
        for (let i = 1; i < args.length; i += 2) {
          pairs.push({ range: flat([args[i]]), crit: flat([args[i + 1]])[0] ?? null });
        }
        for (const p of pairs) {
          if (p.range.length !== sumRange.length) {
            throw new FormulaError("SUMIFS ranges must have the same length");
          }
        }
        let total = 0;
        for (let i = 0; i < sumRange.length; i++) {
          if (pairs.every((p) => matchesCriteria(p.range[i] ?? null, p.crit))) {
            const v = tryNum(sumRange[i] ?? null);
            if (v !== null) total += v;
          }
        }
        return total;
      }
      case "AVERAGEIFS": {
        if (args.length < 3 || (args.length - 1) % 2 !== 0) {
          throw new FormulaError("AVERAGEIFS requires (avgRange, criteriaRange1, criteria1, …)");
        }
        const avgRange = flat([args[0]]);
        const pairs: { range: Value[]; crit: Value }[] = [];
        for (let i = 1; i < args.length; i += 2) {
          pairs.push({ range: flat([args[i]]), crit: flat([args[i + 1]])[0] ?? null });
        }
        for (const p of pairs) {
          if (p.range.length !== avgRange.length) {
            throw new FormulaError("AVERAGEIFS ranges must have the same length");
          }
        }
        let total = 0;
        let count = 0;
        for (let i = 0; i < avgRange.length; i++) {
          if (pairs.every((p) => matchesCriteria(p.range[i] ?? null, p.crit))) {
            const v = tryNum(avgRange[i] ?? null);
            if (v !== null) {
              total += v;
              count++;
            }
          }
        }
        return count > 0 ? total / count : 0;
      }
      case "XLOOKUP": {
        if (args.length < 3) {
          throw new FormulaError("XLOOKUP requires (lookupValue, lookupRange, returnRange, …)");
        }
        const lookupVal = flat([args[0]])[0] ?? null;
        const lookupRange = flat([args[1]]);
        const returnRange = flat([args[2]]);
        if (lookupRange.length !== returnRange.length) {
          throw new FormulaError("XLOOKUP lookup and return ranges must have the same length");
        }
        const hasFallback = args.length >= 4 && args[3] !== undefined;
        const fallback = hasFallback ? (flat([args[3]])[0] ?? null) : null;
        const matchMode = args[4] !== undefined ? Math.trunc(num(flat([args[4]])[0] ?? 0)) : 0;
        const searchMode = args[5] !== undefined ? Math.trunc(num(flat([args[5]])[0] ?? 1)) : 1;
        const step = searchMode < 0 ? -1 : 1;
        const startIdx = step > 0 ? 0 : lookupRange.length - 1;
        const endIdx = step > 0 ? lookupRange.length : -1;

        let hitIdx = -1;
        if (matchMode === 0) {
          for (let i = startIdx; i !== endIdx; i += step) {
            if (valuesEqual(lookupRange[i] ?? null, lookupVal)) {
              hitIdx = i;
              break;
            }
          }
        } else if (matchMode === 2) {
          const rx = wildcardToRegex(String(lookupVal ?? ""));
          for (let i = startIdx; i !== endIdx; i += step) {
            if (rx.test(String(lookupRange[i] ?? ""))) {
              hitIdx = i;
              break;
            }
          }
        } else if (matchMode === -1 || matchMode === 1) {
          let bestIdx = -1;
          for (let i = startIdx; i !== endIdx; i += step) {
            const candidate = lookupRange[i] ?? null;
            if (candidate === null || candidate === "") continue;
            const cmp = compareValues(candidate, lookupVal);
            if (cmp === 0) {
              bestIdx = i;
              break;
            }
            if (matchMode === -1 && cmp < 0) {
              if (bestIdx < 0 || compareValues(candidate, lookupRange[bestIdx]!) > 0) bestIdx = i;
            } else if (matchMode === 1 && cmp > 0) {
              if (bestIdx < 0 || compareValues(candidate, lookupRange[bestIdx]!) < 0) bestIdx = i;
            }
          }
          hitIdx = bestIdx;
        } else {
          throw new FormulaError(`Unsupported XLOOKUP match_mode ${matchMode}`);
        }

        if (hitIdx >= 0) return returnRange[hitIdx] ?? null;
        if (hasFallback) return fallback;
        throw new FormulaError(`XLOOKUP could not find "${lookupVal ?? ""}"`);
      }
      case "INDEX": {
        if (args.length < 2) throw new FormulaError("INDEX requires (range, rowNum)");
        const range = flat([args[0]]);
        const rowNum = Math.trunc(num(flat([args[1]])[0] ?? 0));
        if (args[2] !== undefined) {
          const colNum = Math.trunc(num(flat([args[2]])[0] ?? 1));
          if (colNum !== 1) throw new FormulaError(`INDEX column ${colNum} is out of range`);
        }
        if (rowNum < 1 || rowNum > range.length) {
          throw new FormulaError(`INDEX row ${rowNum} is out of range (1–${range.length})`);
        }
        return range[rowNum - 1] ?? null;
      }
      case "MATCH": {
        if (args.length < 2) throw new FormulaError("MATCH requires (lookupValue, lookupRange, [matchType])");
        const lookupVal = flat([args[0]])[0] ?? null;
        const range = flat([args[1]]);
        const matchType = args[2] !== undefined ? Math.trunc(num(flat([args[2]])[0] ?? 1)) : 1;
        if (matchType === 0) {
          const isWild = typeof lookupVal === "string" && (lookupVal.includes("*") || lookupVal.includes("?") || lookupVal.includes("~"));
          const rx = isWild ? wildcardToRegex(lookupVal) : null;
          for (let i = 0; i < range.length; i++) {
            const v = range[i] ?? null;
            if (rx ? rx.test(String(v ?? "")) : valuesEqual(v, lookupVal)) return i + 1;
          }
          throw new FormulaError(`MATCH could not find "${lookupVal ?? ""}"`);
        }
        if (matchType === 1) {
          let best = -1;
          for (let i = 0; i < range.length; i++) {
            const v = range[i] ?? null;
            if (v === null || v === "") continue;
            if (compareValues(v, lookupVal) <= 0) best = i;
            else break;
          }
          if (best >= 0) return best + 1;
          throw new FormulaError(`MATCH could not find value <= "${lookupVal ?? ""}"`);
        }
        if (matchType === -1) {
          let best = -1;
          for (let i = 0; i < range.length; i++) {
            const v = range[i] ?? null;
            if (v === null || v === "") continue;
            if (compareValues(v, lookupVal) >= 0) best = i;
            else break;
          }
          if (best >= 0) return best + 1;
          throw new FormulaError(`MATCH could not find value >= "${lookupVal ?? ""}"`);
        }
        throw new FormulaError(`Unsupported MATCH type ${matchType}`);
      }
      case "SLICE": {
        if (args.length < 2) throw new FormulaError("SLICE requires (range, startRow, [endRow])");
        const range = flat([args[0]]);
        const start1 = Math.max(1, Math.trunc(num(flat([args[1]])[0] ?? 1)));
        const end1 =
          args[2] !== undefined ? Math.trunc(num(flat([args[2]])[0] ?? range.length)) : range.length;
        if (end1 < start1) return [];
        return range.slice(start1 - 1, Math.min(range.length, end1));
      }
      case "IF":
        return truthy(flat([args[0]])[0]) ? flat([args[1]])[0] : (flat([args[2]])[0] ?? null);
      case "AND":
        return flat(args).every(truthy);
      case "OR":
        return flat(args).some(truthy);
      case "NOT":
        return !truthy(flat([args[0]])[0]);
      case "ISBLANK": {
        const v = flat([args[0]])[0];
        return v === null || v === "";
      }
      case "ROUND": {
        const dp = args[1] !== undefined ? num(flat([args[1]])[0]) : 0;
        const f = 10 ** dp;
        return Math.round(cleanFloat(num(flat([args[0]])[0]) * f)) / f;
      }
      case "ROUNDUP": {
        const v = num(flat([args[0]])[0]);
        const dp = args[1] !== undefined ? Math.trunc(num(flat([args[1]])[0])) : 0;
        const f = 10 ** dp;
        const sign = v < 0 ? -1 : 1;
        return (sign * Math.ceil(cleanFloat(Math.abs(v) * f))) / f;
      }
      case "ROUNDDOWN": {
        const v = num(flat([args[0]])[0]);
        const dp = args[1] !== undefined ? Math.trunc(num(flat([args[1]])[0])) : 0;
        const f = 10 ** dp;
        const sign = v < 0 ? -1 : 1;
        return (sign * Math.floor(cleanFloat(Math.abs(v) * f))) / f;
      }
      case "CEILING": {
        const v = num(flat([args[0]])[0]);
        const sig = args[1] !== undefined ? num(flat([args[1]])[0]) : 1;
        if (v === 0 || sig === 0) return 0;
        if (v > 0 && sig < 0) throw new FormulaError("CEILING significance sign must match value");
        if (v < 0 && sig > 0) return cleanFloat(-Math.floor(cleanFloat(Math.abs(v) / sig)) * sig);
        return cleanFloat(Math.ceil(cleanFloat(v / sig)) * sig);
      }
      case "FLOOR": {
        const v = num(flat([args[0]])[0]);
        const sig = args[1] !== undefined ? num(flat([args[1]])[0]) : 1;
        if (v === 0) return 0;
        if (sig === 0) throw new FormulaError("Division by zero");
        if (v > 0 && sig < 0) throw new FormulaError("FLOOR significance sign must match value");
        if (v < 0 && sig > 0) return cleanFloat(-Math.ceil(cleanFloat(Math.abs(v) / sig)) * sig);
        return cleanFloat(Math.floor(cleanFloat(v / sig)) * sig);
      }
      case "MOD": {
        const n = num(flat([args[0]])[0]);
        const d = num(flat([args[1]])[0]);
        if (d === 0) throw new FormulaError("Division by zero");
        return cleanFloat(n - d * Math.floor(n / d));
      }
      case "CLAMP": {
        const v = num(flat([args[0]])[0]);
        const lo = num(flat([args[1]])[0]);
        const hi = num(flat([args[2]])[0]);
        if (lo > hi) throw new FormulaError(`CLAMP minimum (${lo}) exceeds maximum (${hi})`);
        return Math.min(hi, Math.max(lo, v));
      }
      case "RANK": {
        if (args.length < 2) throw new FormulaError("RANK requires (value, range, [order])");
        const v = num(flat([args[0]])[0]);
        const list = flat([args[1]])
          .map(tryNum)
          .filter((x): x is number => x !== null);
        if (!list.some((x) => x === v)) {
          throw new FormulaError(`RANK value ${v} was not found in the range`);
        }
        const order = args[2] !== undefined ? num(flat([args[2]])[0]) : 0;
        return order === 0
          ? 1 + list.filter((x) => x > v).length
          : 1 + list.filter((x) => x < v).length;
      }
      case "ABS":
        return Math.abs(num(flat([args[0]])[0]));
      case "LEN":
        return String(flat([args[0]])[0] ?? "").length;
      case "UPPER":
        return String(flat([args[0]])[0] ?? "").toUpperCase();
      case "LOWER":
        return String(flat([args[0]])[0] ?? "").toLowerCase();
      case "CONCAT":
      case "JOIN":
        return flat(args).map((v) => (v === null ? "" : String(v))).join("");
      case "LEFT": {
        const s = String(flat([args[0]])[0] ?? "");
        const n = Math.max(0, Math.floor(num(flat([args[1]])[0])));
        return s.slice(0, n);
      }
      case "RIGHT": {
        const s = String(flat([args[0]])[0] ?? "");
        const n = Math.max(0, Math.floor(num(flat([args[1]])[0])));
        return n === 0 ? "" : s.slice(-n);
      }
      case "MID": {
        const s = String(flat([args[0]])[0] ?? "");
        const start1 = Math.max(1, Math.floor(num(flat([args[1]])[0])));
        const count = Math.max(0, Math.floor(num(flat([args[2]])[0])));
        return s.slice(start1 - 1, start1 - 1 + count);
      }
      case "TRIM":
        return String(flat([args[0]])[0] ?? "").trim();
      case "COALESCE": {
        for (const v of flat(args)) {
          if (v !== null && v !== undefined && v !== "") return v;
        }
        return null;
      }
      // Working-time functions honour the calendar, so a formula and the
      // scheduling engine can never disagree about what a working day is (§3.6).
      case "TODAY":
        return todayIso;
      case "DAYS": {
        const end = toDayIndex(String(flat([args[0]])[0]));
        const start = toDayIndex(String(flat([args[1]])[0]));
        return end - start;
      }
      case "WORKDAY": {
        const start = toDayIndex(String(flat([args[0]])[0]));
        return fromDayIndex(calendarOf(currentSheet, row).addWorkingDays(start, num(flat([args[1]])[0])));
      }
      case "NETWORKDAYS": {
        const a = toDayIndex(String(flat([args[0]])[0]));
        const b = toDayIndex(String(flat([args[1]])[0]));
        return calendarOf(currentSheet, row).countWorkingDays(Math.min(a, b), Math.max(a, b));
      }
      // Hierarchy — the functions that make a summary computable (§3.6).
      case "CHILDREN":
      case "PARENT":
      case "ANCESTORS":
      case "DESCENDANTS":
      case "ALL":
        return flat(args);
      default:
        throw new FormulaError(`There is no function called ${name}()`);
    }
  };

  const evaluate = (node: Node, currentSheet: Sheet, row: Row | null, scope: string): Value | Value[] => {
    switch (node.kind) {
      case "number":
      case "string":
      case "boolean":
        return node.value;
      case "summaryField": {
        const field = summaryFieldByName(currentSheet, node.name);
        if (!field) throw new FormulaError(`There is no summary field called "${node.name}"`);
        return read(currentSheet.id, SUMMARY_ROW_SENTINEL, field.id);
      }
      case "sheetSummaryField": {
        const targetSheet = sheetByName(allSheets, node.sheet);
        const field = summaryFieldByName(targetSheet, node.name);
        if (!field) {
          throw new FormulaError(`There is no summary field called "${node.name}" on sheet "${targetSheet.name}"`);
        }
        return read(targetSheet.id, SUMMARY_ROW_SENTINEL, field.id);
      }
      case "column": {
        const colId = columnIdByName(currentSheet, node.name);
        if (!colId) throw new FormulaError(`There is no column called "${node.name}"`);
        const targets = scopeRows(currentSheet, row, scope);
        const vals = targets.map((r) => read(currentSheet.id, r.id, colId));
        return scope === "row" || scope === "parent" ? (vals[0] ?? null) : vals;
      }
      case "sheetColumn": {
        const targetSheet = sheetByName(allSheets, node.sheet);
        const colId = columnIdByName(targetSheet, node.name);
        if (!colId) throw new FormulaError(`There is no column called "${node.name}" on sheet "${targetSheet.name}"`);
        return targetSheet.rows.map((r) => read(targetSheet.id, r.id, colId));
      }
      case "unary":
        return -num(flat([evaluate(node.operand, currentSheet, row, scope)])[0]);
      case "binary": {
        const l = flat([evaluate(node.left, currentSheet, row, scope)])[0];
        const r = flat([evaluate(node.right, currentSheet, row, scope)])[0];
        switch (node.op) {
          case "+":
            return typeof l === "string" || typeof r === "string"
              ? `${l ?? ""}${r ?? ""}`
              : num(l) + num(r);
          case "-":
            return num(l) - num(r);
          case "*":
            return num(l) * num(r);
          case "/": {
            const d = num(r);
            if (d === 0) throw new FormulaError("Division by zero");
            return num(l) / d;
          }
          case "^":
            return num(l) ** num(r);
          case "=":
            return String(l) === String(r);
          case "<>":
            return String(l) !== String(r);
          case "<":
            return num(l) < num(r);
          case ">":
            return num(l) > num(r);
          case "<=":
            return num(l) <= num(r);
          case ">=":
            return num(l) >= num(r);
        }
        return null;
      }
      case "call": {
        if (node.name.toUpperCase() === "IFERROR") {
          try {
            return node.args[0] ? evaluate(node.args[0], currentSheet, row, scope) : null;
          } catch (err) {
            if (err instanceof FormulaError) {
              return node.args[1] ? evaluate(node.args[1], currentSheet, row, scope) : null;
            }
            throw err;
          }
        }
        const scopes: Record<string, string> = {
          CHILDREN: "children",
          PARENT: "parent",
          ANCESTORS: "ancestors",
          DESCENDANTS: "descendants",
          ALL: "all",
        };
        const inner = scopes[node.name] ?? scope;
        const args = node.args.map((a) => evaluate(a, currentSheet, row, inner));
        return call(node.name, args, currentSheet, row);
      }
    }
  };

  for (const k of order) {
    if (inCycle.has(k)) continue;
    const cell = cells.get(k)!;
    try {
      const v = evaluate(cell.ast, cell.sheet, cell.row, "row");
      allValues.set(k, Array.isArray(v) ? (v[0] ?? null) : v);
    } catch (e) {
      allErrors.set(k, e instanceof Error ? e.message : String(e));
    }
  }

  const values = new Map<string, Value>();
  const errors = new Map<string, string>();
  const summaryValues = new Map<string, Value>();
  const summaryErrors = new Map<string, string>();
  const prefix = `${sheet.id}\u0000`;
  const summaryPrefix = `${sheet.id}\u0000${SUMMARY_ROW_SENTINEL}\u0000`;
  for (const [k, v] of allValues) {
    if (k.startsWith(summaryPrefix)) summaryValues.set(k.slice(summaryPrefix.length), v);
    else if (k.startsWith(prefix)) values.set(k.slice(prefix.length), v);
  }
  for (const [k, v] of allErrors) {
    if (k.startsWith(summaryPrefix)) summaryErrors.set(k.slice(summaryPrefix.length), v);
    else if (k.startsWith(prefix)) errors.set(k.slice(prefix.length), v);
  }

  return { values, errors, cycles, summaryValues, summaryErrors };
}

/** Look up one computed summary field value. `null` when not a formula. */
export function summaryFormulaValue(result: EvaluationResult, fieldId: string): Value | null {
  return result.summaryValues?.get(fieldId) ?? null;
}

export function summaryFormulaError(result: EvaluationResult, fieldId: string): string | undefined {
  return result.summaryErrors?.get(fieldId);
}

/** Look up one computed value. `null` when the cell is not a formula. */
export function formulaValue(result: EvaluationResult, rowId: string, columnId: string): Value | null {
  return result.values.get(key(rowId, columnId)) ?? null;
}

export function formulaError(
  result: EvaluationResult,
  rowId: string,
  columnId: string,
): string | undefined {
  return result.errors.get(key(rowId, columnId));
}

/** Shared formula cell display reader for Row Detail and action outputs. */
export function makeFormulaCellReader(
  formulas: EvaluationResult | null,
  displayFormat?: DisplayFormat,
): FormulaCellReader | undefined {
  if (!formulas) return undefined;
  return (row, col) => {
    const source = formulaSource(col.formula, row.cells[col.id]);
    if (source !== "cell" && source !== "column") return null;
    if (formulaError(formulas, row.id, col.id)) return { text: "⚠" };
    const v = formulaValue(formulas, row.id, col.id);
    const value =
      (col.type === "number" || col.type === "currency" || col.type === "formula") &&
      typeof v === "number" &&
      Number.isFinite(v)
        ? v
        : undefined;
    return {
      text: formatCell(v, col, displayFormat),
      ...(value === undefined ? {} : { value }),
    };
  };
}
