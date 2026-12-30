import type { Sheet } from "../model";
import { activeBaseline } from "../model/baseline";
import { makeValueReader } from "../model/formatting";
import { evaluateSheet, formulaValue } from "../engine/formula/evaluate";
import { isFormula } from "../engine/formula/parse";
import type { ScheduleResult } from "../engine/schedule/types";
import { qualityScore } from "../engine/schedule/quality";
import { qualityChecksFor } from "../engine/schedule/qualityFor";
import type { DashboardData, DashboardInputs, SCurveData } from "../engine/dashboard";
import { earnedHistory, snapshotsOf } from "../engine/snapshot";
import { useSettingsStore } from "../state/settingsStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { CASHFLOW_NOTES, sCurve } from "../engine/cashflow";
import { scheduledCostTotal } from "../engine/cost";
import { evaluateChangeControl } from "../engine/changeControl";
import { loadBlocker, programmeSpan, projectResourceLoad, resourceLoad } from "../engine/resourceLoad";
import { useSheetStore } from "../store/sheetStore";
import { useCostCodeStore } from "../state/costCodeStore";
import { peopleCalendarsOf, scheduleProject } from "../engine/bridge";

/**
 * Everything a §12.2 dashboard reads, assembled ONCE — for the `dashboard.*` actions, the screen
 * and the printed page alike, so the three cannot disagree about a number.
 */
export function dashboardInputsFor(
  sheet: Sheet,
  derived: ScheduleResult | null,
  dashboardId?: string,
  sheets?: readonly Sheet[],
): DashboardInputs {
  const checks = qualityChecksFor(sheet, derived, useSettingsStore.getState().settings.quality);
  const score = checks ? qualityScore(checks) : null;
  const storeSheets = useSheetStore.getState().sheets;
  const projectSheets =
    sheets ?? (storeSheets.some((sh) => sh.id === sheet.id) ? storeSheets : [sheet]);
  const changeControl = evaluateChangeControl(
    projectSheets,
    sheet.cost?.baseCurrency ?? "USD",
    sheet.cost?.exchangeRates ?? [],
    sheet.schedule.dataDate ?? sheet.schedule.projectStart ?? "1970-01-01",
  );
  const baseRead = makeValueReader(sheet.columns, sheet.rows, derived, activeBaseline(sheet));
  const hasFormulas =
    sheet.columns.some((c) => isFormula(c.formula)) ||
    sheet.rows.some((r) => Object.values(r.cells).some((v) => isFormula(v)));
  const evalResult = hasFormulas ? evaluateSheet(sheet, projectSheets) : null;
  const colById = new Map(sheet.columns.map((c) => [c.id as string, c]));
  const rowById = new Map(sheet.rows.map((r) => [r.id as string, r]));
  const read: typeof baseRead = (rowId, columnId) => {
    if (evalResult) {
      const col = colById.get(columnId as string);
      const row = rowById.get(rowId as string);
      if (col && row) {
        const raw = row.cells[col.id];
        const cellHasFormula =
          isFormula(raw) || ((raw === undefined || raw === null || (typeof raw === "string" && raw === "")) && isFormula(col.formula));
        if (cellHasFormula) {
          const v = formulaValue(evalResult, row.id, col.id);
          if (v !== undefined) return v;
        }
      }
    }
    return baseRead(rowId, columnId);
  };
  return {
    sheet,
    read,
    quality:
      checks && score
        ? {
            passed: score.passed,
            failed: score.failed,
            notApplicable: score.notApplicable,
            checks: checks.map((c) => ({ name: `${c.ref} ${c.name}`, status: c.status, ...(c.note ? { detail: c.note } : {}) })),
          }
        : null,
    sCurve: sCurveFor(sheet, derived),
    viewIds: sheet.views.map((v) => v.id),
    previous: latestSnapshotOf(sheet, dashboardId),
    // §8.2 — the grid's own cost map, summed over the work rows; the cost tiles read it.
    scheduledCost: scheduledCostTotal(sheet, derived, useResourcePoolStore.getState().pool),
    scheduledCostOfSheet: (sh) => {
      const shDerived = sh.id === sheet.id ? derived : scheduleProject([sh], sh.id);
      return scheduledCostTotal(sh, shDerived, useResourcePoolStore.getState().pool);
    },
    qualityOfSheet: (sh) => {
      const shDerived = sh.id === sheet.id ? derived : scheduleProject([sh], sh.id);
      const shChecks = qualityChecksFor(sh, shDerived, useSettingsStore.getState().settings.quality);
      const shScore = shChecks ? qualityScore(shChecks) : null;
      return shChecks && shScore
        ? {
            passed: shScore.passed,
            failed: shScore.failed,
            notApplicable: shScore.notApplicable,
            checks: shChecks.map((c) => ({ name: `${c.ref} ${c.name}`, status: c.status, ...(c.note ? { detail: c.note } : {}) })),
          }
        : null;
    },
    changeControl: changeControl.sheetCount > 0 ? changeControl : null,
    sheets: projectSheets,
    costCodes: useCostCodeStore.getState().codes,
    // §7.5 for this schedule — the reading the load chart under the Gantt and levelling share.
    resourceLoad: (unit, resourceId, scope) => {
      const pool = useResourcePoolStore.getState().pool;
      const weekStart = useSettingsStore.getState().settings.grid.firstDayOfWeek;
      if (scope === "allProjectSheets" && projectSheets.length > 1) {
        const resultsBySheet = new Map(
          projectSheets.map((sh) => [String(sh.id), scheduleProject(projectSheets, sh.id)] as const),
        );
        const proj = projectResourceLoad(projectSheets, resultsBySheet, pool, {
          unit,
          weekStart,
          ...(resourceId ? { resourceIds: [resourceId] } : {}),
        });
        if (proj.sheetCount === 0) return { blocked: "No resourced sheets in this project." };
        return { result: proj };
      }
      const blocked = loadBlocker(sheet, pool, derived, peopleCalendarsOf(sheet));
      if (blocked || !derived) return { blocked: blocked ?? "This sheet does not schedule." };
      // ⚠ Across the whole programme, so a quiet month reads as quiet rather than being left out.
      const span = programmeSpan(derived);
      return { result: resourceLoad(derived, sheet.assignments, pool, { unit, weekStart, ...(span ?? {}), ...(resourceId ? { resourceIds: [resourceId] } : {}), people: peopleCalendarsOf(sheet) }) };
    },
  };
}

/**
 * §8.7's S-curve, from `engine/cashflow.ts`, shaped for the widget: the CUMULATIVE series, since
 * an S-curve is a running total. ⚠ `null` only when costing is off — every other gap (no baseline,
 * no data date, nothing priced) arrives as the engine's own notes, which the widget prints.
 */
function sCurveFor(sheet: Sheet, derived: ScheduleResult | null): (unit: "week" | "month" | "quarter") => SCurveData | null {
  return (unit) => {
    const c = sCurve(sheet, derived, useResourcePoolStore.getState().pool, unit);
    if (c.notes.includes(CASHFLOW_NOTES.costingOff)) return null;
    // §12.3 — earned and actual at the data dates earlier snapshots froze.
    // ⛔ From EVERY dashboard's snapshots, not only this one's — owner's ruling, 2026-09-24: earned
    // value at a data date is a fact about the SCHEDULE, whichever dashboard happened to freeze it. With any, the engine's
    // "no history" note is no longer the whole truth, so it is replaced by what IS there.
    const history = earnedHistory(sheet.snapshots ?? []);
    const had = history.earned.length + history.actual.length > 0;
    return {
      periods: c.periods.map((p) => ({ label: p.label, end: p.end })),
      planned: c.periods.map((p) => p.plannedCumulative),
      baseline: c.periods.map((p) => p.baselineCumulative),
      earned: c.earned,
      actual: c.actual,
      earnedHistory: history.earned,
      actualHistory: history.actual,
      currency: sheet.cost?.baseCurrency ?? "USD",
      notes: had
        ? [...c.notes.filter((n) => n !== CASHFLOW_NOTES.noHistory), `Earned and actual before the data date come from ${history.earned.length || history.actual.length} snapshot${(history.earned.length || history.actual.length) === 1 ? "" : "s"}.`]
        : c.notes,
    };
  };
}

/** The latest snapshot of a dashboard, for its trend arrows — or null. */
function latestSnapshotOf(sheet: Sheet, dashboardId: string | undefined): { data: DashboardData; name: string } | null {
  if (!dashboardId) return null;
  const latest = snapshotsOf(sheet.snapshots ?? [], dashboardId)[0];
  const data = (latest?.content as { data?: DashboardData } | undefined)?.data;
  return latest && data ? { data, name: latest.name } : null;
}
