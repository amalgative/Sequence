/**
 * Goal-Seek / What-If numeric target solver for 5D estimating & bid totals.
 *
 * Pure `engine/` module (imports only `model/` and `./formula/*`).
 * Never mutates the input `Sheet`; solves using a guarded hybrid Secant + Bisection
 * method so monotonic and piecewise-linear (`IF`/`CLAMP`) formulas converge reliably.
 */

import type { Sheet } from "../model";
import { isDerivedColumn } from "../model/column";
import { isFormula } from "./formula/parse";
import { evaluateSheet, formulaError, formulaValue, summaryFormulaError, summaryFormulaValue } from "./formula/evaluate";

export type GoalSeekTarget =
  | { readonly kind: "cell"; readonly rowId: string; readonly columnId: string }
  | { readonly kind: "summary"; readonly name: string };

export type GoalSeekVariable =
  | { readonly kind: "cell"; readonly rowId: string; readonly columnId: string }
  | { readonly kind: "summary"; readonly name: string };

export interface GoalSeekRequest {
  readonly target: GoalSeekTarget;
  readonly variable: GoalSeekVariable;
  readonly goal: number;
  readonly maxIterations?: number;
  readonly tolerance?: number;
}

export type GoalSeekResult =
  | {
      readonly ok: true;
      readonly converged: boolean;
      readonly iterations: number;
      readonly initialValue: number;
      readonly solvedValue: number;
      readonly achievedValue: number;
      readonly residual: number;
    }
  | { readonly ok: false; readonly error: string };

function readNumericScalar(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.replace(/[$,\s]/g, ""));
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function solveGoalSeek(
  sheet: Sheet,
  projectSheets: readonly Sheet[] | undefined,
  req: GoalSeekRequest,
): GoalSeekResult {
  if (!Number.isFinite(req.goal)) {
    return { ok: false, error: "Goal value must be a finite number." };
  }
  const maxIter = Math.max(5, Math.min(200, Math.trunc(req.maxIterations ?? 60)));
  const tol = Math.max(1e-9, req.tolerance ?? 1e-6);

  // 1. Validate variable input
  let x0 = 0;
  let summaryVarId: string | null = null;
  const variable = req.variable;
  if (variable.kind === "summary") {
    const varName = variable.name;
    const needle = varName.trim().toLowerCase();
    const fld = (sheet.summaryFields ?? []).find(
      (f) => f.id === varName || f.name.trim().toLowerCase() === needle,
    );
    if (!fld) return { ok: false, error: `Summary variable "${varName}" was not found.` };
    if (isFormula(fld.value)) return { ok: false, error: `Summary variable "${fld.name}" is a formula and cannot be changed directly.` };
    if (fld.locked) return { ok: false, error: `Summary variable "${fld.name}" is locked.` };
    summaryVarId = fld.id;
    x0 = readNumericScalar(fld.value) ?? 0;
  } else {
    const { rowId: varRowId, columnId: varColId } = variable;
    const col = sheet.columns.find((c) => String(c.id) === varColId);
    const row = sheet.rows.find((r) => String(r.id) === varRowId);
    if (!col || !row) return { ok: false, error: "Selected variable cell was not found." };
    if (isDerivedColumn(col) || col.locked) {
      return { ok: false, error: `Column "${col.name}" is read-only and cannot be changed by Goal Seek.` };
    }
    const raw = row.cells[col.id];
    if (isFormula(raw)) return { ok: false, error: "Variable cell holds a formula; pick an input cell instead." };
    x0 = readNumericScalar(raw) ?? 0;
  }
  const initialVal = x0;

  // 2. Validate target formula
  let targetSummaryId: string | null = null;
  const target = req.target;
  if (target.kind === "summary") {
    const targetName = target.name;
    const needle = targetName.trim().toLowerCase();
    const fld = (sheet.summaryFields ?? []).find(
      (f) => f.id === targetName || f.name.trim().toLowerCase() === needle,
    );
    if (!fld) return { ok: false, error: `Target summary field "${targetName}" was not found.` };
    if (!isFormula(fld.value)) return { ok: false, error: `Target summary field "${fld.name}" must contain a formula.` };
    targetSummaryId = fld.id;
  } else {
    const { rowId: tgtRowId, columnId: tgtColId } = target;
    const col = sheet.columns.find((c) => String(c.id) === tgtColId);
    const row = sheet.rows.find((r) => String(r.id) === tgtRowId);
    if (!col || !row) return { ok: false, error: "Target cell was not found." };
    const raw = row.cells[col.id];
    if (!isFormula(raw) && !isFormula(col.formula)) {
      return { ok: false, error: "Target cell must evaluate a formula." };
    }
  }

  const withVar = (x: number): Sheet => {
    if (req.variable.kind === "summary" && summaryVarId) {
      return {
        ...sheet,
        summaryFields: (sheet.summaryFields ?? []).map((f) =>
          f.id === summaryVarId ? { ...f, value: x } : f,
        ),
      };
    }
    if (req.variable.kind === "cell") {
      const { rowId, columnId } = req.variable;
      return {
        ...sheet,
        rows: sheet.rows.map((r) =>
          String(r.id) === rowId ? { ...r, cells: { ...r.cells, [columnId]: x } } : r,
        ),
      };
    }
    return sheet;
  };

  const evalAt = (x: number): { ok: true; val: number } | { ok: false; error: string } => {
    const trial = withVar(x);
    const all =
      projectSheets && projectSheets.length > 0
        ? projectSheets.map((s) => (s.id === sheet.id ? trial : s))
        : [trial];
    const res = evaluateSheet(trial, all);
    if (req.target.kind === "summary" && targetSummaryId) {
      const err = summaryFormulaError(res, targetSummaryId);
      if (err) return { ok: false, error: err };
      const v = readNumericScalar(summaryFormulaValue(res, targetSummaryId));
      if (v === null) return { ok: false, error: "Target summary formula did not return a number." };
      return { ok: true, val: v };
    }
    if (req.target.kind === "cell") {
      const err = formulaError(res, req.target.rowId, req.target.columnId);
      if (err) return { ok: false, error: err };
      const v = readNumericScalar(formulaValue(res, req.target.rowId, req.target.columnId));
      if (v === null) return { ok: false, error: "Target formula did not return a number." };
      return { ok: true, val: v };
    }
    return { ok: false, error: "Invalid target." };
  };

  const e0 = evalAt(x0);
  if (!e0.ok) return e0;
  let f0 = e0.val - req.goal;
  if (Math.abs(f0) <= tol) {
    return {
      ok: true,
      converged: true,
      iterations: 0,
      initialValue: x0,
      solvedValue: x0,
      achievedValue: e0.val,
      residual: f0,
    };
  }

  // Find a responsive second point x1 where f(x1) != f(x0).
  const probes = [
    x0 !== 0 ? x0 * 1.05 : 0.1,
    x0 + 1,
    x0 - 1,
    x0 + 100,
    x0 - 100,
    x0 + 10_000,
  ];
  let x1 = probes[0]!;
  let f1 = f0;
  let v1 = e0.val;
  let foundSlope = false;
  for (const cand of probes) {
    if (!Number.isFinite(cand) || cand === x0) continue;
    const ec = evalAt(cand);
    if (!ec.ok) continue;
    const fc = ec.val - req.goal;
    if (Math.abs(fc - f0) > 1e-12) {
      x1 = cand;
      f1 = fc;
      v1 = ec.val;
      foundSlope = true;
      break;
    }
  }
  if (!foundSlope) {
    return {
      ok: false,
      error: "Target formula does not appear to depend on the selected variable.",
    };
  }

  let bestX = Math.abs(f1) < Math.abs(f0) ? x1 : x0;
  let bestV = Math.abs(f1) < Math.abs(f0) ? v1 : e0.val;
  let bestF = Math.abs(f1) < Math.abs(f0) ? f1 : f0;

  // Track sign-change bracket [lo, hi] when found for guaranteed bisection fallback.
  let bLo: { x: number; f: number } | null = null;
  let bHi: { x: number; f: number } | null = null;
  const updateBracket = (xa: number, fa: number, xb: number, fb: number) => {
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) {
      bLo = { x: xa, f: fa };
      bHi = { x: xb, f: fb };
    }
  };
  updateBracket(x0, f0, x1, f1);

  let iterations = 1;
  for (let iter = 1; iter <= maxIter; iter++) {
    iterations = iter;
    if (Math.abs(bestF) <= tol) break;

    let xNext: number;
    const denom = f1 - f0;
    if (Math.abs(denom) > 1e-15) {
      xNext = x1 - f1 * ((x1 - x0) / denom);
      // Guard runaway secant jumps by clamping or falling back to bisection when bracketed.
      if (!Number.isFinite(xNext) || Math.abs(xNext - x1) > Math.max(1e6, Math.abs(x1 - x0) * 100)) {
        xNext = bLo && bHi ? 0.5 * (bLo.x + bHi.x) : x1 + (x1 - x0) * 0.5;
      }
    } else if (bLo && bHi) {
      xNext = 0.5 * (bLo.x + bHi.x);
    } else {
      break;
    }

    const eNext = evalAt(xNext);
    if (!eNext.ok) {
      if (bLo && bHi) {
        xNext = 0.5 * (bLo.x + bHi.x);
        const eMid = evalAt(xNext);
        if (!eMid.ok) break;
        const fMid = eMid.val - req.goal;
        if (Math.abs(fMid) < Math.abs(bestF)) {
          bestX = xNext;
          bestV = eMid.val;
          bestF = fMid;
        }
        if ((bLo.f < 0 && fMid > 0) || (bLo.f > 0 && fMid < 0)) bHi = { x: xNext, f: fMid };
        else bLo = { x: xNext, f: fMid };
        x0 = x1;
        f0 = f1;
        x1 = xNext;
        f1 = fMid;
        continue;
      }
      break;
    }

    const fNext = eNext.val - req.goal;
    if (Math.abs(fNext) < Math.abs(bestF)) {
      bestX = xNext;
      bestV = eNext.val;
      bestF = fNext;
    }
    if (bLo && bHi) {
      if ((bLo.f < 0 && fNext > 0) || (bLo.f > 0 && fNext < 0)) bHi = { x: xNext, f: fNext };
      else bLo = { x: xNext, f: fNext };
    } else {
      updateBracket(x1, f1, xNext, fNext);
    }

    x0 = x1;
    f0 = f1;
    x1 = xNext;
    f1 = fNext;
  }

  return {
    ok: true,
    converged: Math.abs(bestF) <= Math.max(tol, Math.abs(req.goal) * 1e-6),
    iterations,
    initialValue: initialVal,
    solvedValue: Math.round(bestX * 1e8) / 1e8,
    achievedValue: Math.round(bestV * 1e6) / 1e6,
    residual: Math.round(bestF * 1e6) / 1e6,
  };
}
