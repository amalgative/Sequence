import { localToday, store } from "./handlerHelpers";
import { rowLabel } from "../../model/rowLabel";
import { costMapFor, costReadersFor, rowCosts } from "../../engine/cost";
import { compressionCandidates, compressionReportToCsv } from "../../engine/compression";
import { compareBaselines } from "../../engine/windows";
import { delayWindowsForSheet } from "../../engine/delayWindows";
import { asPlannedVsAsBuilt, forensicDelayToCsv, forensicDelayToJson, forensicDelayToMarkdown, runCollapsedAsBuilt, runTimeImpactAnalysis } from "../../engine/forensicDelay";
import { diffScenario } from "../../engine/scenarioDiff";
import { adoptionSentence, compareScenarios, CURRENT_SCHEDULE, describeTaskDiff, resolveSides } from "../../engine/scenarioCompare";
import { useScenarioCompareStore } from "../../state/scenarioCompareStore";
import { adoptionColumns } from "../../model/scenario";
import { liveSheet, roomScenarioOf, scenariosSheet } from "../../store/sheetStore";
import { scenarioThreadId } from "../../model/scenarioShare";
import { useCommentsStore } from "../../state/commentsStore";
import { useCollabStore } from "../../state/collabStore";
import { bytesToBase64 } from "../../sync/publish";
import { allocationProblem, rollUpByCostCode } from "../../model/costCode";
import { useCostCodeStore } from "../../state/costCodeStore";
import { projectEarnedValue, EAC_FORMULA_NAMES } from "../../engine/earnedValue";
import { sCurve, PERIOD_UNITS } from "../../engine/cashflow";
import type { CostSummaryExportInput } from "../../io/export/analyticsExport";
import { currencySymbol, CURRENCY_CODE_RE, exchangeRateAt, type EacFormula } from "../../model/costSettings";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { proposeDataDate } from "../../engine/proposal";
import { evaluateDataDateCadence } from "../../engine/dataDateCadence";
import { evaluateBudgetRevision, evaluateChangeControl, exportChangeControlCsv } from "../../engine/changeControl";
import { useSettingsStore } from "../../state/settingsStore";
import { activeBaseline } from "../../model/baseline";
import type * as _AT from "../actions/costScenarioActions";

const compareNow = (versions: string[]) => {
  const sheet = scenariosSheet(store());
  return compareScenarios(sheet, versions, {
    pool: useResourcePoolStore.getState().pool,
    codes: useCostCodeStore.getState().codes,
    allocations: sheet.costAllocations,
  });
};
const findRoomScenario = (idOrName: string) => {
  const s = store();
  const r = s.sharedScenarios.find((x) => x.scenario.id === idOrName) ?? s.sharedScenarios.find((x) => x.scenario.name === idOrName);
  return r ? roomScenarioOf(s, r.scenario.id) : null;
};
const findAnyScenario = (idOrName: string) => {
  const all = scenariosSheet(store()).scenarios;
  return all.find((x) => x.id === idOrName) ?? all.find((x) => x.name === idOrName) ?? null;
};
const notInARoom = (): string | null =>
  useCollabStore.getState().room
    ? null
    : "This schedule is not shared — there is no room to share the scenario with. Join or start a shared session first (Collaborate).";
function buildCostSummaryInput(unit: (typeof PERIOD_UNITS)[number] = "month"): CostSummaryExportInput {
  const { sheet, derived } = store();
  const pool = useResourcePoolStore.getState().pool;
  const codes = useCostCodeStore.getState().codes;
  const formula: EacFormula = sheet.cost?.eacFormula ?? "cpi";
  const ev = projectEarnedValue(sheet, formula).project;
  const costs =
    derived && sheet.costingEnabled
      ? rowCosts(derived, sheet.assignments ?? {}, pool, costReadersFor(sheet))
      : [];
  const rolled = rollUpByCostCode(costs, sheet.costAllocations ?? {}, codes);
  const cf = sCurve(sheet, derived, pool, unit);
  return {
    sheetName: sheet.name || "Schedule",
    baseCurrency: sheet.cost?.baseCurrency ?? "USD",
    dataDate: sheet.schedule.dataDate ?? "",
    formulaName: EAC_FORMULA_NAMES[formula],
    ev: {
      bac: ev.bac,
      pv: ev.pv,
      ev: ev.ev,
      ac: ev.ac,
      cv: ev.cv,
      sv: ev.sv,
      cpi: ev.cpi,
      spi: ev.spi,
      eac: ev.eac,
      etc: ev.etc,
      vac: ev.vac,
      tcpi: ev.tcpi,
    },
    costCodes: rolled.totals.map((t) => ({
      code: t.code,
      name: t.name,
      own: t.own,
      rolled: t.rolled,
    })),
    uncoded: rolled.uncoded,
    unknownCode: rolled.unknownCode,
    cashflow: cf.periods.map((p) => ({
      label: p.label,
      start: p.start,
      end: p.end,
      planned: p.planned,
      plannedCumulative: p.plannedCumulative,
      baseline: p.baseline,
      baselineCumulative: p.baselineCumulative,
    })),
  };
}

export const h_cost_earnedValue: (args: _AT.P_cost_earnedValue) => unknown = ({ formula }) => {
    const { sheet } = store();
    // ⚠ The schedule's OWN formula when none is passed (2026-10-02), as the row panel and the
    // dashboard widgets use — so every surface quotes the same forecast. It was a bare "cpi".
    const chosen: EacFormula = formula ?? sheet.cost?.eacFormula ?? "cpi";
    /**
     * ⚠ Summaries are excluded, as they are from `rowCosts` and from the CPM
     * passes: a parent's budget is its children's, and rolling both up counts
     * every pound twice.
     * ⛔ Through `projectEarnedValue` — the ONE reader the S-curve and the
     * dashboard's cost widgets call too, so the three cannot disagree.
     */
    const { formulaLabel, project, rows } = projectEarnedValue(sheet, chosen);

    return {
      formula: chosen,
      // ⚠⚠ §8.5's requirement, carried in the payload rather than left to the
      // caller: "the formula in use is named on every report that carries an EAC".
      formulaLabel,
      project,
      rows,
    };
  };
export const h_cost_currencies = () => {
    const { sheet } = store();
    const baseCurrency = sheet.cost?.baseCurrency ?? "USD";
    const exchangeRates = sheet.cost?.exchangeRates ?? [];
    const pool = useResourcePoolStore.getState().pool;
    const poolCurrencies = new Set<string>();
    for (const res of pool) {
      for (const r of res.rates) {
        if (r.currency && CURRENCY_CODE_RE.test(r.currency)) {
          poolCurrencies.add(r.currency);
        }
      }
    }
    const asOf = sheet.schedule.dataDate ?? sheet.schedule.projectStart ?? "1970-01-01";
    const missingRates = [...poolCurrencies].filter(
      (c) => c !== baseCurrency && exchangeRateAt(exchangeRates, c, baseCurrency, asOf) === null,
    );
    return {
      baseCurrency,
      symbol: currencySymbol(baseCurrency),
      exchangeRates,
      poolCurrencies: [...poolCurrencies].sort(),
      missingRates: missingRates.sort(),
    };
  };
export const h_cost_setBaseCurrency: (args: _AT.P_cost_setBaseCurrency) => unknown = ({ currency }) => {
    const code = currency.trim().toUpperCase();
    store().setBaseCurrency(code);
    return {
      baseCurrency: code,
      symbol: currencySymbol(code),
    };
  };
export const h_cost_setExchangeRate: (args: _AT.P_cost_setExchangeRate) => unknown = ({ currency, rateToBase, effectiveFrom }) => {
    const code = currency.trim().toUpperCase();
    const base = store().sheet.cost?.baseCurrency ?? "USD";
    if (code === base) {
      return { error: `${code} is already the programme base currency and converts at 1.` };
    }
    const from = effectiveFrom ?? null;
    store().setExchangeRate(code, rateToBase, from);
    return {
      currency: code,
      rateToBase,
      effectiveFrom: from,
      baseCurrency: base,
    };
  };
export const h_cost_removeExchangeRate: (args: _AT.P_cost_removeExchangeRate) => unknown = ({ currency, effectiveFrom }) => {
    const code = currency.trim().toUpperCase();
    const before = store().sheet.cost?.exchangeRates ?? [];
    const matching = before.filter((r) => {
      if (r.currency.toUpperCase() !== code) return false;
      if (effectiveFrom === undefined) return true;
      return (r.effectiveFrom ?? null) === (effectiveFrom ?? null);
    });
    if (matching.length === 0) {
      return { currency: code, removed: 0, remaining: before.length };
    }
    store().removeExchangeRate(code, effectiveFrom);
    const after = store().sheet.cost?.exchangeRates ?? [];
    return {
      currency: code,
      removed: matching.length,
      remaining: after.length,
    };
  };
export const h_cost_changeSummary = () => {
    const { sheet, sheets } = store();
    const baseCurrency = sheet.cost?.baseCurrency ?? "USD";
    const exchangeRates = sheet.cost?.exchangeRates ?? [];
    const asOf = sheet.schedule.dataDate ?? sheet.schedule.projectStart ?? "1970-01-01";
    const summary = evaluateChangeControl(sheets, baseCurrency, exchangeRates, asOf);
    const originalBac = sheet.costingEnabled
      ? (projectEarnedValue(sheet, sheet.cost?.eacFormula ?? "cpi").project.bac ?? 0)
      : 0;
    const rev = evaluateBudgetRevision(originalBac, summary);
    return {
      ...summary,
      originalBac: rev.originalBac,
      revisedBac: rev.revisedBac,
      forecastedBac: rev.forecastedBac,
      remainingAgainstRevised: rev.remainingAgainstRevised,
    };
  };
export const h_cost_exportChangeSummaryCsv = () => {
    const { sheet, sheets } = store();
    const baseCurrency = sheet.cost?.baseCurrency ?? "USD";
    const exchangeRates = sheet.cost?.exchangeRates ?? [];
    const asOf = sheet.schedule.dataDate ?? sheet.schedule.projectStart ?? "1970-01-01";
    const summary = evaluateChangeControl(sheets, baseCurrency, exchangeRates, asOf);
    const originalBac = sheet.costingEnabled
      ? (projectEarnedValue(sheet, sheet.cost?.eacFormula ?? "cpi").project.bac ?? 0)
      : 0;
    const rev = evaluateBudgetRevision(originalBac, summary);
    return {
      filename: "change-control-summary.csv",
      csv: exportChangeControlCsv(summary, sheet.costingEnabled ? originalBac : undefined),
      sheetCount: summary.sheetCount,
      baseCurrency: summary.baseCurrency,
      originalBac: rev.originalBac,
      revisedBac: rev.revisedBac,
    };
  };
export const h_cost_byCode = () => {
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    if (!sheet.costingEnabled) {
      return { error: "Costing is not enabled on this project." };
    }
    const costs = rowCosts(
      derived,
      sheet.assignments,
      useResourcePoolStore.getState().pool,
      costReadersFor(sheet),
    );
    const codes = useCostCodeStore.getState().codes;
    const rolled = rollUpByCostCode(costs, sheet.costAllocations, codes);
    /**
     * ⚠ §8.3's split problems are surfaced with the totals rather than left for
     * a caller to recompute: a chart of accounts that balances because 10% of a
     * row was never coded is the failure this reports.
     */
    const problems = Object.entries(sheet.costAllocations)
      .map(([rowId, split]) => ({ rowId, problem: allocationProblem(split) }))
      .filter((p): p is { rowId: string; problem: string } => p.problem !== null);
    return { ...rolled, problems };
  };
export const h_schedule_scenario_new: (args: _AT.P_schedule_scenario_new) => unknown = ({ name, at, by }) => {
    const s = store();
    if (!s.sheet.scheduleEnabled) {
      return { error: "This sheet has no schedule enabled, so there is nothing to fork." };
    }
    const created = s.forkScenario(name, at, by);
    return { id: created.id, name: created.name, rows: created.rows.length };
  };
export const h_schedule_scenario_duplicate: (args: _AT.P_schedule_scenario_duplicate) => unknown = ({ scenarioId, name, at, by }) => {
    const s = store();
    if (!s.sheet.scheduleEnabled) {
      return { error: "This sheet has no schedule enabled, so there is nothing to duplicate." };
    }
    const all = scenariosSheet(s).scenarios;
    const found = all.find((x) => x.id === scenarioId) ?? all.find((x) => x.name === scenarioId);
    if (!found) return { error: `No scenario called "${scenarioId}" on this schedule.` };
    const created = s.duplicateScenario(found.id, name ?? `${found.name} (copy)`, at ?? new Date().toISOString(), by);
    if (!created) return { error: `Could not duplicate scenario "${scenarioId}".` };
    return { id: created.id, name: created.name, sourceId: found.id, rows: created.rows.length };
  };
export const h_schedule_scenario_diff: (args: _AT.P_schedule_scenario_diff) => unknown = ({ scenarioId }) => {
    // ⚠ Against the LIVE schedule, whichever version is on screen — a scenario open for editing
    // is diffed with the programme, not with itself. A colleague's shared scenario too (0.6.6).
    const sheet = liveSheet(store());
    const scenario = scenariosSheet(store()).scenarios.find((s2) => s2.id === scenarioId);
    if (!scenario) return { error: `No scenario with id ${scenarioId}.` };
    return diffScenario(sheet, scenario, useResourcePoolStore.getState().pool);
  };
export const h_schedule_scenario_remove: (args: _AT.P_schedule_scenario_remove) => unknown = ({ scenarioId }) => {
    const s = store();
    const scenario = s.sheet.scenarios.find((x) => x.id === scenarioId);
    // ⚠ Named rather than silently a no-op: an agent that mistyped an id and got
    // `{removed:true}` would believe a scenario was gone that still exists.
    if (!scenario) return { removed: false, error: `No scenario with id ${scenarioId}.` };
    s.removeScenario(scenarioId);
    return { removed: true, scenarioId, name: scenario.name };
  };
export const h_cost_allocate: (args: _AT.P_cost_allocate) => unknown = ({ rowId, allocations }) => {
    const id = rowId ?? store().selection.rowId;
    if (!id) return { allocated: false, reason: "No row given and none selected." };
    const sheet = store().sheet;
    if (!sheet.rows.some((r) => r.id === id)) {
      return { allocated: false, reason: `No row ${id} on this sheet.` };
    }

    /**
     * ⚠⚠ **REPORTED, never refused and never normalised.** The first draft of
     * this action rejected any split not totalling 100, which would have
     * contradicted a decision `CostPanel` states outright: "§8.3's splits are
     * reported when they do not total 100, never scaled — a chart of accounts
     * that always balances and is sometimes wrong is the worst combination
     * available." It would also have made the action strictly less capable than
     * the panel, which writes intermediate totals routinely — `setShare` edits
     * one share at a time and passes through 60/60 on the way to 60/40.
     *
     * ⚠ So the figure travels back instead. An agent gets told what it built.
     */
    const total = allocations.reduce((sum: number, a: { share: number }) => sum + a.share, 0);

    const codes = useCostCodeStore.getState().codes;
    const unknown = allocations
      .map((a: { codeId: string }) => a.codeId)
      .filter((c: string) => !codes.some((x) => x.id === c));
    if (unknown.length) {
      return { allocated: false, reason: `No cost code ${unknown.join(", ")}. Call cost.byCode to list them.` };
    }

    store().setCostAllocation(id as never, allocations);
    return {
      allocated: true,
      rowId: id,
      codes: allocations.length,
      total,
      // ⚠ Named so a caller cannot miss it, without the call failing.
      balanced: allocations.length === 0 || Math.abs(total - 100) < 0.001,
    };
  };
export const h_schedule_scenario_merge: (args: _AT.P_schedule_scenario_merge) => unknown = ({ scenarioId, accept }) => {
    const s = store();
    const live = liveSheet(s);
    const scenario = scenariosSheet(s).scenarios.find((s2) => s2.id === scenarioId);
    if (!scenario) return { error: `No scenario with id ${scenarioId}.` };

    const diff = diffScenario(live, scenario, useResourcePoolStore.getState().pool);
    // ⚠ A blocked diff is never merged, even with `accept` — accepting a
    // comparison that could not be computed would move dates nobody was shown.
    // The rule `schedule.setDataDate` and `schedule.level` both record.
    if (diff.blocked) return { applied: false, ...diff };
    if (!accept?.length) return { applied: false, ...diff };

    /**
     * ⚠⚠ **§15.2 keeps scenario MERGE off the web surface — but not the diff.**
     * The refusal is here rather than at the top of the handler for that reason:
     * a browser may fork and compare all it likes, and only the operation that
     * changes the live programme is withheld. `plan.md` §7's table calls these
     * "refused by capability, not hidden", which is what this is.
     *
     * ⚠ `schedule.level` refuses at the TOP of its handler instead, because
     * §15.2 lists "levelling" wholesale rather than naming a step. The asymmetry
     * follows the spec's own wording and is not an oversight.
     */
    /*
     * ⛔ Lifted with levelling's, 2026-09-23 — allowed on the web behind confirmation. The guard is
     * the agent's confirmation; `ui/webApply.ts` is the person's.
     */

    s.mergeScenario(scenarioId, accept);
    return { applied: true, merged: accept.length, ...diff };
  };
export const h_schedule_scenario_compare: (args: _AT.P_schedule_scenario_compare) => unknown = ({ versions, onlyChanged }) => {
    if (!store().sheet.scheduleEnabled) return { error: "This sheet has no schedule enabled, so there is nothing to compare." };
    const cmp = compareNow(versions);
    if ("error" in cmp) return cmp;
    return {
      ...cmp,
      tasks: onlyChanged ? cmp.tasks.filter((t) => t.changed) : cmp.tasks,
      unchangedCount: cmp.tasks.filter((t) => !t.changed).length,
    };
  };
export const h_view_compareScenarios: (args: _AT.P_view_compareScenarios) => unknown = ({ versions }) => {
    const sheet = scenariosSheet(store());
    if (!sheet.scheduleEnabled) return { error: "This sheet has no schedule enabled, so there is nothing to compare." };
    if (sheet.scenarios.length === 0) {
      return { error: "This schedule has no scenarios yet. Fork one in the Scenarios panel, then compare it with the current schedule." };
    }
    const chosen = versions ?? [CURRENT_SCHEDULE, ...sheet.scenarios.slice(0, 3).map((s) => s.id)];
    const sides = resolveSides(sheet, chosen);
    if (typeof sides === "string") return { error: sides };
    useScenarioCompareStore.getState().show(sides.map((s) => s.id));
    return { opened: "compare scenarios", versions: sides.map((s) => s.name) };
  };
export const h_schedule_scenario_adopt: (args: _AT.P_schedule_scenario_adopt) => unknown = ({ scenarioId, apply }) => {
    const s = store();
    const live = liveSheet(s);
    const all = scenariosSheet(s).scenarios;
    const scenario = all.find((x) => x.id === scenarioId) ?? all.find((x) => x.name === scenarioId);
    if (!scenario) return { applied: false, error: `No scenario called "${scenarioId}" on this schedule.` };
    if (scenario.rows.length === 0) return { applied: false, error: `"${scenario.name}" has no tasks, so adopting it would empty the schedule.` };
    const cmp = compareNow([CURRENT_SCHEDULE, scenario.id]);
    if ("error" in cmp) return { applied: false, error: cmp.error };
    const blocked = cmp.blocked ?? cmp.sides[1].blocked;
    if (blocked) return { applied: false, error: blocked };
    const counts = { changed: 0, added: 0, removed: 0 };
    for (const t of cmp.tasks) {
      const st = t.diffs[1].status;
      if (st === "changed" || st === "added" || st === "removed") counts[st]++;
    }
    const adds = adoptionColumns(live, scenario).map((c) => c.name);
    const report = {
      scenario: scenario.name,
      ...counts,
      ...(adds.length > 0 ? { addsColumns: adds } : {}),
      finish: { before: cmp.sides[0].finish, after: cmp.sides[1].finish, deltaDays: cmp.sides[1].finishDeltaDays },
      cost: { before: cmp.sides[0].cost, after: cmp.sides[1].cost, delta: cmp.sides[1].costDelta },
      sentence: adoptionSentence(cmp, scenario, live),
    };
    if (!apply) return { applied: false, ...report };
    s.adoptScenario(scenario.id);
    return { applied: true, ...report };
  };
export const h_schedule_scenario_edit: (args: _AT.P_schedule_scenario_edit) => unknown = ({ scenarioId }) => {
    const s = store();
    const live = liveSheet(s);
    const found = live.scenarios.find((x) => x.id === scenarioId) ?? live.scenarios.find((x) => x.name === scenarioId);
    if (!found) {
      const room = findRoomScenario(scenarioId);
      if (room) {
        return { error: `“${room.scenario.name}” was shared by ${room.sharedByName || room.sharedBy}, and only they can edit it. Open it to look at with schedule.scenario.view, or comment on it.` };
      }
      return { error: `No scenario called "${scenarioId}" on this schedule.` };
    }
    const refused = s.editScenario(found.id);
    if (refused) return { error: refused };
    return { editing: { id: found.id, name: found.name }, rows: store().sheet.rows.length };
  };
export const h_schedule_scenario_stopEditing = () => {
    const left = store().stopEditingScenario();
    if (!left) return { error: "No scenario is open for editing — the live schedule is already on screen." };
    return { returned: true, scenario: left.name, changed: left.changed };
  };
export const h_schedule_scenario_share: (args: _AT.P_schedule_scenario_share) => unknown = ({ scenarioId, at, asCopy }) => {
    const away = notInARoom();
    if (away) return { shared: false, error: away };
    const s = store();
    const own = liveSheet(s).scenarios;
    const found = own.find((x) => x.id === scenarioId) ?? own.find((x) => x.name === scenarioId);
    if (!found) {
      const room = findRoomScenario(scenarioId);
      if (room) return { shared: false, error: `“${room.scenario.name}” is already shared — by ${room.sharedByName || room.sharedBy}. Only they can share or unshare it.` };
      return { shared: false, error: `No scenario called "${scenarioId}" on this schedule.` };
    }
    if (asCopy) {
      const made = s.shareScenarioAsCopy(found.id, at ?? Date.now());
      if ("error" in made) return { shared: false, error: made.error };
      return {
        shared: true,
        scenario: { id: made.copy.id, name: made.copy.name },
        copyOf: { id: found.id, name: found.name },
        sentence: `“${made.copy.name}” — a copy of “${found.name}” under a new id — is shared with the room. The original stays here, unshared.`,
      };
    }
    const refused = s.shareScenario(found.id, at ?? Date.now());
    if (refused) return { shared: false, error: refused };
    return {
      shared: true,
      scenario: { id: found.id, name: found.name },
      sentence: `“${found.name}” is shared with the room. Everyone who sees the whole schedule can compare it, look at it and comment on it; only you can change or unshare it.`,
    };
  };
export const h_schedule_scenario_unshare: (args: _AT.P_schedule_scenario_unshare) => unknown = ({ scenarioId }) => {
    const s = store();
    const found = findAnyScenario(scenarioId);
    if (!found) return { unshared: false, error: `No scenario called "${scenarioId}".` };
    const refused = s.unshareScenario(found.id);
    if (refused) return { unshared: false, error: refused };
    return { unshared: true, scenario: { id: found.id, name: found.name }, sentence: `“${found.name}” is no longer shared. Your copy is kept.` };
  };
export const h_schedule_scenario_view: (args: _AT.P_schedule_scenario_view) => unknown = ({ scenarioId }) => {
    const found = findAnyScenario(scenarioId);
    if (!found) return { error: `No scenario called "${scenarioId}".` };
    const refused = store().viewScenario(found.id);
    if (refused) return { error: refused };
    return { open: { id: found.id, name: found.name }, readOnly: store().scenarioEdit?.readOnly === true, rows: store().sheet.rows.length };
  };
export const h_schedule_scenario_shared = () => {
    const s = store();
    const comments = useCommentsStore.getState().comments;
    const count = (id: string) => comments.filter((c) => c.rowId === scenarioThreadId(id) && c.deletedAt === null).length;
    const problems = useCollabStore.getState().shareProblems;
    return {
      inRoom: useCollabStore.getState().room !== null,
      mine: liveSheet(s)
        .scenarios.filter((x) => x.id in s.scenarioShares)
        .map((x) => ({ id: x.id, name: x.name, tasks: x.rows.length, sharedAt: s.scenarioShares[x.id], comments: count(x.id), ...(problems[x.id] ? { problem: problems[x.id] } : {}) })),
      colleagues: s.sharedScenarios
        .filter((r) => roomScenarioOf(s, r.scenario.id) !== null)
        .map((r) => ({ id: r.scenario.id, name: r.scenario.name, sharedBy: r.sharedByName || r.sharedBy, identity: r.sharedBy, sharedAt: r.sharedAt, tasks: r.scenario.rows.length, comments: count(r.scenario.id), yours: r.mine })),
    };
  };
export const h_view_compareScenario: (args: _AT.P_view_compareScenario) => unknown = ({ scenario }) => {
    const s = store();
    if (scenario === null) {
      s.setCompareScenario(null);
      return { showing: null };
    }
    const all = scenariosSheet(s).scenarios;
    const found = all.find((x) => x.id === scenario) ?? all.find((x) => x.name === scenario);
    if (!found) return { error: `No scenario called "${scenario}" on this schedule.` };
    s.setCompareScenario(found.id);
    return { showing: { id: found.id, name: found.name } };
  };
export const h_schedule_scenario_exportComparison: (args: _AT.P_schedule_scenario_exportComparison) => unknown = async ({ versions, format, onlyChanged }) => {
    const { sheet } = store();
    if (!sheet.scheduleEnabled) return { error: "This sheet has no schedule enabled, so there is nothing to compare." };
    const cmp = compareNow(versions);
    if ("error" in cmp) return cmp;
    if (cmp.blocked) return { error: cmp.blocked };
    const stem = `${sheet.name || "schedule"} scenario comparison`;
    const rows = onlyChanged ? cmp.tasks.filter((t) => t.changed).length : cmp.tasks.length;
    const summary = `${cmp.sides.length} versions, ${rows} task${rows === 1 ? "" : "s"}`;
    const { comparisonCsv, comparisonXlsx } = await import("../../io/export/scenarioCompareExport");
    if (format === "csv") {
      return { filename: `${stem}.csv`, mime: "text/csv", artifact: "csv" as const, rows, summary, text: comparisonCsv(cmp, { onlyChanged, describe: describeTaskDiff }) };
    }
    const bytes = comparisonXlsx(cmp, Date.now(), { onlyChanged, describe: describeTaskDiff });
    return {
      filename: `${stem}.xlsx`,
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      artifact: "xlsx" as const,
      rows,
      bytes: bytes.length,
      summary,
      base64: bytesToBase64(bytes),
    };
  };
export const h_schedule_compression = () => {
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    const costs = sheet.costingEnabled
      ? costMapFor(derived, sheet.assignments, useResourcePoolStore.getState().pool, costReadersFor(sheet))
      : new Map();
    return compressionCandidates(
      derived,
      (rowId) => rowLabel(sheet.rows, sheet.columns, rowId),
      sheet.assignments,
      useResourcePoolStore.getState().pool,
      costs,
    );
  };
export const h_schedule_exportCompressionCsv = () => {
    const { sheet, derived } = store();
    if (!derived) return { error: "This sheet has no schedule enabled." };
    const costs = sheet.costingEnabled
      ? costMapFor(derived, sheet.assignments, useResourcePoolStore.getState().pool, costReadersFor(sheet))
      : new Map();
    const report = compressionCandidates(
      derived,
      (rowId) => rowLabel(sheet.rows, sheet.columns, rowId),
      sheet.assignments,
      useResourcePoolStore.getState().pool,
      costs,
    );
    if (report.blocked) return { error: report.blocked };
    const stem = (sheet.name || "schedule").trim().replace(/[^\w\-]+/g, "_") || "schedule";
    return {
      filename: `${stem}-compression.csv`,
      csv: compressionReportToCsv(report),
      count: report.candidates.length,
    };
  };
export const h_schedule_fragnet_insert: (args: _AT.P_schedule_fragnet_insert) => unknown = ({ fragnetId, scenarioId, attachToRowId, name, at }) => {
    const record = store().insertFragnet(fragnetId, scenarioId, attachToRowId, name ?? "", at);
    if (!record) return { error: "No such fragnet or scenario on this sheet." };
    return record;
  };
export const h_schedule_windows: (args: _AT.P_schedule_windows) => unknown = ({ before, after, windowFrom, windowTo }) => {
    const { sheet, derived } = store();
    const a = sheet.baselines.find((b) => b.id === before);
    const b = sheet.baselines.find((x) => x.id === after);
    if (!a) return { error: `No baseline with id ${before}.` };
    if (!b) return { error: `No baseline with id ${after}.` };
    return compareBaselines(
      a,
      b,
      (rowId) => rowLabel(sheet.rows, sheet.columns, rowId),
      windowFrom && windowTo ? { from: windowFrom, to: windowTo } : null,
      // ⚠ Only when the sheet actually schedules — otherwise `critical` stays
      // null, which says "nobody asked" rather than "off the critical path".
      derived ? (rowId) => derived.tasks.get(rowId)?.critical ?? false : undefined,
    );
  };
export const h_schedule_windows_finish: (args: _AT.P_schedule_windows_finish) => unknown = ({ milestoneRowId, baselineIds }) => {
    const { sheet } = store();
    if (!sheet.scheduleEnabled) return { error: "This sheet has no schedule enabled." };
    if (milestoneRowId && !sheet.rows.some((r) => String(r.id) === milestoneRowId)) {
      return { error: `No row with id ${milestoneRowId}.` };
    }
    return delayWindowsForSheet(sheet, (rowId) => rowLabel(sheet.rows, sheet.columns, rowId), {
      milestoneRowId,
      baselineIds,
    });
  };
export const h_schedule_dataDateCadence: (args: _AT.P_schedule_dataDateCadence) => unknown = ({ asOf }) => {
    const { sheet } = store();
    if (!sheet.scheduleEnabled) return { error: "This sheet has no schedule enabled." };
    const cadence = useSettingsStore.getState().settings.progress.dataDateCadence;
    const today = asOf ?? localToday();
    const res = evaluateDataDateCadence(sheet.schedule.dataDate, cadence, today);
    let affectedRows: number | null = null;
    if (res.nextDate) {
      const prop = proposeDataDate(sheet, res.nextDate);
      if (!prop.blocked) affectedRows = prop.changes.length;
    }
    return {
      ...res,
      asOf: today,
      affectedRows,
    };
  };
export const h_schedule_forensicAsPlannedVsAsBuilt: (args: _AT.P_schedule_forensicAsPlannedVsAsBuilt) => unknown = ({ baselineId }) => {
    const { sheet, derived } = store();
    const b =
      (baselineId ? sheet.baselines.find((x) => x.id === baselineId) : undefined) ??
      activeBaseline(sheet) ??
      sheet.baselines[0];
    if (!b) return { error: "Take a baseline first to run As-Planned vs. As-Built." };
    return asPlannedVsAsBuilt(sheet, b, derived);
  };
export const h_schedule_forensicTia: (args: _AT.P_schedule_forensicTia) => unknown = ({ events, milestoneRowId }) => {
    const { sheet } = store();
    if (!sheet.scheduleEnabled) return { error: "Enable scheduling on this sheet first." };
    return runTimeImpactAnalysis(sheet, events, { milestoneRowId: milestoneRowId ?? null });
  };
export const h_schedule_forensicCollapsedAsBuilt: (args: _AT.P_schedule_forensicCollapsedAsBuilt) => unknown = ({ removals }) => {
    const { sheet } = store();
    if (!sheet.scheduleEnabled) return { error: "Enable scheduling on this sheet first." };
    return runCollapsedAsBuilt(sheet, removals);
  };
export const h_schedule_exportForensicDelay: (args: _AT.P_schedule_exportForensicDelay) => unknown = ({ baselineId, format }) => {
    const { sheet, derived } = store();
    const b =
      (baselineId ? sheet.baselines.find((x) => x.id === baselineId) : undefined) ??
      activeBaseline(sheet) ??
      sheet.baselines[0];
    if (!b) return { error: "Take a baseline first to export a forensic delay report." };
    const report = asPlannedVsAsBuilt(sheet, b, derived);
    const content =
      format === "csv"
        ? forensicDelayToCsv(report)
        : format === "json"
          ? forensicDelayToJson(report)
          : forensicDelayToMarkdown(report);
    return { format, content };
  };
export const h_cost_exportSummaryCsv: (args: _AT.P_cost_exportSummaryCsv) => unknown = async ({ unit }) => {
    const summary = buildCostSummaryInput(unit);
    const { costSummaryToCsv } = await import("../../io/export/analyticsExport");
    const csv = costSummaryToCsv(summary);
    return {
      name: summary.sheetName,
      codeCount: summary.costCodes.length,
      periodCount: summary.cashflow.length,
      csv,
    };
  };
export const h_cost_exportSummaryXlsx: (args: _AT.P_cost_exportSummaryXlsx) => unknown = async ({ unit }) => {
    const summary = buildCostSummaryInput(unit);
    const { costSummaryToXlsx } = await import("../../io/export/analyticsExport");
    const bytes = costSummaryToXlsx(summary, Date.now());
    return {
      name: summary.sheetName,
      codeCount: summary.costCodes.length,
      periodCount: summary.cashflow.length,
      xlsxBase64: bytesToBase64(bytes),
    };
  };
