/**
 * Pure 5D Value-Engineering (VE) / What-If Scenario comparison engine.
 *
 * Captures editable scalar `summaryFields` (`[OH&P %]#`, `[Contingency %]#`,
 * `[Include Alt 1]#`, etc.), evaluates each saved `SheetSummaryScenario` across
 * the workbook's formula graph without mutating live state, and computes side-by-side
 * deltas against the live baseline.
 *
 * Pure `engine/` module (imports ONLY `model/` and sibling `engine/`).
 */

import type { Sheet, SheetSummaryFieldType, SheetSummaryScenario } from "../model";
import { evaluateSheet, summaryFormulaValue } from "./formula/evaluate";
import { isFormula } from "./formula/parse";

export type SummaryScalar = string | number | boolean | null;

export interface SummaryScenarioColumn {
  readonly id: string;
  readonly name: string;
  readonly note?: string;
  readonly isLive: boolean;
}

export interface SummaryScenarioInputRow {
  readonly name: string;
  readonly type: SheetSummaryFieldType;
  readonly values: readonly SummaryScalar[];
}

export interface SummaryScenarioOutputRow {
  readonly name: string;
  readonly type: SheetSummaryFieldType;
  readonly values: readonly (number | string | boolean | null)[];
  readonly deltas: readonly (number | null)[];
  readonly deltaPcts: readonly (number | null)[];
}

export interface SummaryScenarioComparison {
  readonly sheetName: string;
  readonly columns: readonly SummaryScenarioColumn[];
  readonly inputRows: readonly SummaryScenarioInputRow[];
  readonly outputRows: readonly SummaryScenarioOutputRow[];
}

/** Capture all non-formula scalar `summaryFields` keyed by field name. */
export function captureSummaryScenarioValues(sheet: Sheet): Record<string, SummaryScalar> {
  const out: Record<string, SummaryScalar> = {};
  for (const field of sheet.summaryFields ?? []) {
    if (isFormula(field.value)) continue;
    out[field.name] = field.value;
  }
  return out;
}

/** Return a pure copy of `sheet` with matching non-formula `summaryFields` updated from `scenario`. */
export function applySummaryScenarioToSheet(sheet: Sheet, scenario: SheetSummaryScenario): Sheet {
  const fields = sheet.summaryFields ?? [];
  if (fields.length === 0) return sheet;
  const byLower = new Map<string, SummaryScalar>();
  for (const [k, v] of Object.entries(scenario.values)) {
    byLower.set(k.trim().toLowerCase(), v);
  }
  let changed = false;
  const nextFields = fields.map((f) => {
    if (isFormula(f.value)) return f;
    const key = f.name.trim().toLowerCase();
    if (!byLower.has(key)) return f;
    const nextVal = byLower.get(key) ?? null;
    if (nextVal === f.value) return f;
    changed = true;
    return { ...f, value: nextVal };
  });
  return changed ? { ...sheet, summaryFields: nextFields } : sheet;
}

/** Evaluate Current (Live) plus every saved `SheetSummaryScenario` on `sheet`. */
export function evaluateSummaryScenarios(
  sheet: Sheet,
  projectSheets: readonly Sheet[],
): SummaryScenarioComparison {
  const scenarios = sheet.summaryScenarios ?? [];
  const fields = sheet.summaryFields ?? [];
  const inputFields = fields.filter((f) => !isFormula(f.value));
  const outputFields = fields.filter((f) => isFormula(f.value));

  const columns: SummaryScenarioColumn[] = [
    { id: "__live__", name: "Current (Live)", isLive: true },
    ...scenarios.map((sc) => ({
      id: sc.id,
      name: sc.name,
      ...(sc.note ? { note: sc.note } : {}),
      isLive: false,
    })),
  ];

  const sheetsPerCol: Sheet[] = [
    sheet,
    ...scenarios.map((sc) => applySummaryScenarioToSheet(sheet, sc)),
  ];

  const evalsPerCol = sheetsPerCol.map((candidate) => {
    const siblings = projectSheets.map((s) => (s.id === sheet.id ? candidate : s));
    return evaluateSheet(candidate, siblings);
  });

  const inputRows: SummaryScenarioInputRow[] = inputFields.map((field) => {
    const lower = field.name.trim().toLowerCase();
    return {
      name: field.name,
      type: field.type,
      values: sheetsPerCol.map((sh) => {
        const f = (sh.summaryFields ?? []).find((x) => x.name.trim().toLowerCase() === lower);
        return f ? f.value : null;
      }),
    };
  });

  const outputRows: SummaryScenarioOutputRow[] = outputFields.map((field) => {
    const values = evalsPerCol.map((ev) => {
      const v = summaryFormulaValue(ev, field.id);
      return v === undefined ? null : v;
    });
    const baseNum = typeof values[0] === "number" && Number.isFinite(values[0]) ? values[0] : null;
    const deltas = values.map((v, idx) => {
      if (idx === 0 || baseNum === null || typeof v !== "number" || !Number.isFinite(v)) return null;
      return Math.round((v - baseNum) * 100) / 100;
    });
    const deltaPcts = deltas.map((d) => {
      if (d === null || baseNum === null || baseNum === 0) return null;
      return Math.round((d / Math.abs(baseNum)) * 1000) / 10;
    });
    return {
      name: field.name,
      type: field.type,
      values,
      deltas,
      deltaPcts,
    };
  });

  return {
    sheetName: sheet.name,
    columns,
    inputRows,
    outputRows,
  };
}
