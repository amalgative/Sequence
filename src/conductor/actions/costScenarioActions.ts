import { localToday, NO_ARGS, register, store } from "./context";
import { rowLabel } from "../../model/rowLabel";
import { z } from "zod";
import { costMapFor, costReadersFor, rowCosts } from "../../engine/cost";
import { compressionCandidates, compressionReportToCsv } from "../../engine/compression";
import { compareBaselines } from "../../engine/windows";
import { delayWindowsForSheet } from "../../engine/delayWindows";
import {
  asPlannedVsAsBuilt,
  DELAY_CATEGORIES,
  forensicDelayToCsv,
  forensicDelayToJson,
  forensicDelayToMarkdown,
  runCollapsedAsBuilt,
  runTimeImpactAnalysis,
} from "../../engine/forensicDelay";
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
import { currencySymbol, CURRENCY_CODE_RE, EAC_FORMULAS, exchangeRateAt, type EacFormula } from "../../model/costSettings";
import { useResourcePoolStore } from "../../state/resourcePoolStore";
import { proposeDataDate } from "../../engine/proposal";
import { evaluateDataDateCadence } from "../../engine/dataDateCadence";
import { evaluateBudgetRevision, evaluateChangeControl, exportChangeControlCsv } from "../../engine/changeControl";
import { useSettingsStore } from "../../state/settingsStore";
import { activeBaseline } from "../../model/baseline";

register({
  name: "cost.earnedValue",
  title: "Earned value",
  summary: "The eleven earned-value metrics at the data date, per row and rolled up for the project",
  description:
    "The eleven metrics at the data date — PV, EV, AC, CV, SV, CPI, SPI, EAC, ETC, VAC and TCPI — per row and rolled up for the project. EV is measured on % Complete (PHYSICAL), never the duration percentage: they are separate columns, and a CPI computed from duration progress looks exactly like a CPI and is not one. Every EAC names the formula that produced it, and anything that could not be computed says why.",
  kind: "read",
  params: z.object({
    formula: z
      .enum(EAC_FORMULAS)
      .optional()
      .describe("The selectable EAC formula. Defaults to the one chosen for this schedule (CPI-based if none was chosen)."),
  }),
  handler: ({ formula }) => {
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
  },
});

register({
  name: "cost.currencies",
  title: "Show programme currencies & exchange rates",
  summary: "List the programme's base currency, exchange rates, and any unrated foreign currencies",
  description:
    "Show the active schedule's base currency, its configured exchange rates (including effective dates), foreign currencies referenced in the workspace resource pool, and any missing conversions that leave task costs indeterminate.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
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
  },
});

register({
  name: "cost.setBaseCurrency",
  title: "Set programme base currency",
  summary: "Set the reporting currency that multi-currency costs convert into",
  description:
    "Set the three-letter currency code used as the programme's reporting base currency for cost totals, cash flow, and earned value.",
  kind: "mutate",
  params: z.object({
    currency: z.string().regex(/^[A-Za-z]{3}$/).describe("Three-letter ISO currency code such as USD, EUR, or GBP"),
  }),
  handler: ({ currency }) => {
    const code = currency.trim().toUpperCase();
    store().setBaseCurrency(code);
    return {
      baseCurrency: code,
      symbol: currencySymbol(code),
    };
  },
});

register({
  name: "cost.setExchangeRate",
  title: "Set currency exchange rate",
  summary: "Set an exchange rate from a foreign currency to the base currency",
  description:
    "Store or update a positive exchange rate converting one foreign currency into the programme base currency, optionally effective from a given date.",
  kind: "mutate",
  params: z.object({
    currency: z.string().regex(/^[A-Za-z]{3}$/).describe("Three-letter foreign currency code"),
    rateToBase: z.number().positive().describe("Units of the programme base currency per 1 unit of this currency"),
    effectiveFrom: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional()
      .describe("Optional YYYY-MM-DD effective date; omit or null for an undated baseline rate"),
  }),
  handler: ({ currency, rateToBase, effectiveFrom }) => {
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
  },
});

register({
  name: "cost.removeExchangeRate",
  title: "Remove currency exchange rate",
  summary: "Remove an exchange rate entry from the programme",
  description:
    "Remove a specific dated/undated exchange rate entry, or all exchange rates for a currency when no date is specified.",
  kind: "mutate",
  params: z.object({
    currency: z.string().regex(/^[A-Za-z]{3}$/).describe("Three-letter foreign currency code"),
    effectiveFrom: z.string().nullable().optional().describe("Specific effective date to remove, or omit to remove all entries for the currency"),
  }),
  handler: ({ currency, effectiveFrom }) => {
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
  },
});

register({
  name: "cost.changeSummary",
  title: "Summarize Change Control sheets",
  summary: "Roll up approved budget changes, pending changes, commitments, actuals, and revised BAC across Change Control sheets",
  description:
    "Evaluate all Change Control ledger sheets in the project, converting foreign-currency lines into the programme base currency, breaking totals down by cost code, and computing revised BAC when costing is enabled.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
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
  },
});

register({
  name: "cost.exportChangeSummaryCsv",
  title: "Export Change Control summary CSV",
  summary: "Export revised budget, Change Control deltas, and cost-code breakdown as CSV",
  description:
    "Serialize the project's Change Control ledger rollups (original BAC, approved budget delta, revised BAC, pending changes, committed, actual, and per-cost-code totals) as CSV text.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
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
  },
});

register({
  name: "cost.byCode",
  title: "Cost by code",
  summary: "The same money as the WBS rollup, read up the cost-code tree instead",
  description:
    "The cost breakdown structure — the same money as the WBS rollup, read up the cost-code tree instead. Returns each code's own and rolled-up total, plus the cost that is UNCODED and the cost coded to a code this workspace does not hold. Neither is folded into a code: inventing a home for unclassified money is how a cost report comes to balance while being wrong.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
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
  },
});

/**
 * §4.10's three, drawn in the menu bar since Phase 3.5 and registered nowhere
 * until 2026-08-12 — so they rendered greyed and dispatching one threw.
 */
register({
  name: "schedule.scenario.new",
  title: "New scenario…",
  summary: "Fork this schedule into a named sandbox that reschedules on its own and notifies nobody",
  description:
    "Fork this schedule into a named, sandboxed copy that reschedules independently and notifies nobody. It carries rows, columns, schedule settings and recurring tasks' patterns — not baselines, comments or history, each for a stated reason. The live sheet is untouched. While a scenario is open for editing, the fork is of that scenario as it stands.",
  kind: "mutate",
  params: z.object({
    name: z.string().min(1).describe("`Recovery — 6 week pull`, not `Scenario 2`."),
    at: z.string().describe("ISO instant. ⚠ Supplied, never Date.now() — the model is clock-free."),
    by: z.string().optional(),
  }),
  handler: ({ name, at, by }) => {
    const s = store();
    if (!s.sheet.scheduleEnabled) {
      return { error: "This sheet has no schedule enabled, so there is nothing to fork." };
    }
    const created = s.forkScenario(name, at, by);
    return { id: created.id, name: created.name, rows: created.rows.length };
  },
});

register({
  name: "schedule.scenario.duplicate",
  title: "Duplicate a scenario",
  summary: "Copy an existing scenario into a new independent scenario on this sheet",
  description:
    "Duplicate an existing scenario (or one shared with the room) into a new independent sandbox on this sheet, preserving its tasks, columns, schedule settings, and recurring patterns.",
  kind: "mutate",
  params: z.object({
    scenarioId: z.string().min(1).describe("A scenario id or name."),
    name: z.string().optional().describe("Optional name for the copy; defaults to '<source> (copy)'."),
    at: z.string().optional().describe("ISO instant. Defaults to current ISO time."),
    by: z.string().optional(),
  }),
  handler: ({ scenarioId, name, at, by }) => {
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
  },
});

register({
  name: "schedule.scenario.diff",
  title: "Compare with live",
  summary: "What a scenario changed: rows added and removed, every date and cost movement, and the effect on the finish",
  description:
    "The scenario diff: rows added, rows removed, and every date AND COST movement between a scenario and the live schedule, plus the knock-on to the project finish. Reports what it could not compute rather than returning an empty diff.",
  kind: "read",
  params: z.object({ scenarioId: z.string().min(1) }),
  handler: ({ scenarioId }) => {
    // ⚠ Against the LIVE schedule, whichever version is on screen — a scenario open for editing
    // is diffed with the programme, not with itself. A colleague's shared scenario too (0.6.6).
    const sheet = liveSheet(store());
    const scenario = scenariosSheet(store()).scenarios.find((s2) => s2.id === scenarioId);
    if (!scenario) return { error: `No scenario with id ${scenarioId}.` };
    return diffScenario(sheet, scenario, useResourcePoolStore.getState().pool);
  },
});

register({
  name: "schedule.scenario.remove",
  title: "Discard a scenario",
  summary: "Delete a scenario and everything in it. The live schedule is untouched",
  description:
    "Delete a scenario and everything in it. ⚠ The LIVE schedule is untouched; a scenario is a fork, so discarding one throws away only the what-if. ⚠ Irreversible except by undo, and it is not merged first: anything you wanted keeping should be merged before this.",
  kind: "mutate",
  /**
   * ⚠ NOT guarded. §3.1's `proposal` guard is for bulk DATE MOVEMENT, and this
   * moves no dates in the live programme — `schedule.scenario.merge` carries the
   * guard because it writes back, and this deliberately does not.
   */
  params: z.object({ scenarioId: z.string().min(1) }),
  handler: ({ scenarioId }) => {
    const s = store();
    const scenario = s.sheet.scenarios.find((x) => x.id === scenarioId);
    // ⚠ Named rather than silently a no-op: an agent that mistyped an id and got
    // `{removed:true}` would believe a scenario was gone that still exists.
    if (!scenario) return { removed: false, error: `No scenario with id ${scenarioId}.` };
    s.removeScenario(scenarioId);
    return { removed: true, scenarioId, name: scenario.name };
  },
});

register({
  name: "cost.allocate",
  title: "Split a row across cost codes",
  summary: "How one row's cost is divided between cost codes. Replaces the whole split rather than adding to it",
  description:
    "A second tree over the same money — how one row's cost is divided between cost codes. ⚠ Replaces the WHOLE split rather than adding to it: shares are read together, and an add-one-code call invites a caller to leave the total at 130% one call at a time. Pass an empty list to uncode the row. ⚠ Shares are percentages. A split that does NOT total 100 is accepted and REPORTED — an unbalanced split is reported rather than scaled, because a chart of accounts that always balances and is sometimes wrong is the worst combination available. The reply carries `total` and `balanced`.",
  kind: "mutate",
  params: z.object({
    rowId: z.string().optional(),
    allocations: z.array(z.object({ codeId: z.string().min(1), share: z.number().min(0).max(100) })),
  }),
  handler: ({ rowId, allocations }) => {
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
  },
});

register({
  name: "schedule.scenario.merge",
  title: "Merge back…",
  summary: "Merge a scenario back into the live schedule, whole or row by row, as a single undo step",
  description:
    "Merge a scenario back into the live schedule, whole or row by row. Pass `accept` with the row ids to take; the whole accepted set lands as ONE undo step. ⚠ Accepting a row the scenario ADDED inserts it, and one it REMOVED deletes it. Columns are never merged, even when every row is accepted — only schedule.scenario.adopt adds the columns a scenario made. The scenario is kept afterwards, so it can be re-diffed.",
  kind: "mutate",
  /**
   * ⚠ Guarded, because this is bulk date movement by any reading — `plan.md`
   * invariant 4 names scenario merge in the same breath as levelling, and
   * `engine/proposal.ts` was written for both.
   */
  guard: "proposal",
  params: z.object({
    scenarioId: z.string().min(1),
    accept: z
      .array(z.string())
      .optional()
      .describe("Row ids from a `diff` call. Omit to receive the diff without merging."),
  }),
  handler: ({ scenarioId, accept }) => {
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
  },
});

const COMPARE_VERSIONS = z
  .array(z.string().min(1))
  .min(2)
  .max(4)
  .describe('Two to four versions: "current" for the current schedule, otherwise scenario ids or names. The first is the one the others are measured against.');

const compareNow = (versions: string[]) => {
  const sheet = scenariosSheet(store());
  return compareScenarios(sheet, versions, {
    pool: useResourcePoolStore.getState().pool,
    codes: useCostCodeStore.getState().codes,
    allocations: sheet.costAllocations,
  });
};

register({
  name: "schedule.scenario.compare",
  title: "Compare scenarios",
  summary: "Two to four versions side by side: finish, critical path, cost, and every task that differs",
  description:
    'Compare two to four versions of the schedule side by side — "current" for the current schedule, or scenario ids or names. Returns a summary per version (finish date, the least total float on the critical path, the number of critical tasks, tasks that joined or left the critical path, the cost total and by cost code, the number of tasks that differ) and a per-task list of differences (start, finish, duration and float changes, tasks added or removed, links added or removed, cost). Everything is measured against the FIRST version. Pass onlyChanged to drop tasks that are the same in every version. A version that does not schedule says so rather than reporting nothing changed.',
  kind: "read",
  params: z.object({
    versions: COMPARE_VERSIONS,
    onlyChanged: z.boolean().optional().describe("Leave out tasks that are the same in every version."),
  }),
  handler: ({ versions, onlyChanged }) => {
    if (!store().sheet.scheduleEnabled) return { error: "This sheet has no schedule enabled, so there is nothing to compare." };
    const cmp = compareNow(versions);
    if ("error" in cmp) return cmp;
    return {
      ...cmp,
      tasks: onlyChanged ? cmp.tasks.filter((t) => t.changed) : cmp.tasks,
      unchangedCount: cmp.tasks.filter((t) => !t.changed).length,
    };
  },
});

register({
  name: "view.compareScenarios",
  title: "Compare scenarios…",
  summary: "Open the Compare scenarios view: what-if versions side by side, with Adopt",
  description:
    'Open the Compare scenarios view. With no versions it shows the current schedule beside up to three of this schedule\'s scenarios (and scenarios colleagues shared with the room); pass versions ("current", scenario ids or names, two to four) to choose. Opening it changes nothing.',
  kind: "read",
  params: z.object({ versions: COMPARE_VERSIONS.optional() }),
  handler: ({ versions }) => {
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
  },
});

register({
  name: "schedule.scenario.adopt",
  title: "Adopt a scenario…",
  summary: "Make a scenario the current schedule — its tasks and schedule settings replace these, as one undo step",
  description:
    "Adopt a scenario: its tasks replace the current schedule's — changed tasks take the scenario's values, tasks it added are added, tasks it does not have are deleted — and its schedule settings (the data date included) come across. Columns the scenario has and the current schedule does not are added, with the scenario's values, after the column that precedes them in the scenario; existing columns are never renamed, retyped, moved or removed. This is the scenario merged back whole, so it lands as ONE undo step and the scenario is kept. Without apply:true it only reports what would change, and addsColumns names the columns it would add. ⚠ Refused when the scenario does not schedule.",
  kind: "mutate",
  guard: "proposal",
  params: z.object({
    scenarioId: z.string().min(1).describe("A scenario id or name."),
    apply: z.boolean().optional().describe("true to adopt it; omitted, the action reports what would change and changes nothing."),
  }),
  handler: ({ scenarioId, apply }) => {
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
  },
});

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

register({
  name: "schedule.scenario.edit",
  title: "Edit a scenario…",
  summary: "Open a scenario's tasks for editing — every change goes to the scenario, never the live schedule",
  description:
    "Open a scenario for editing: its tasks come onto the grid and the Gantt, and every edit — durations, dates and constraints, links, added and deleted tasks, recurring tasks — goes to the scenario until schedule.scenario.stopEditing. The live schedule is set aside untouched; saving still saves it, with the scenario's edits kept in the file. Undo works inside the scenario on its own history. A private scenario's edits reach nobody; one you have shared with the room (schedule.scenario.share) sends each edit to your colleagues' copies. Compare and Adopt see each edit as it is made. A baseline cannot be taken while a scenario is open. A scenario a colleague shared is theirs to edit — open it to look at with schedule.scenario.view.",
  kind: "mutate",
  params: z.object({ scenarioId: z.string().min(1).describe("A scenario id or name.") }),
  handler: ({ scenarioId }) => {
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
  },
});

register({
  name: "schedule.scenario.stopEditing",
  title: "Return to the live schedule",
  summary: "Stop editing the scenario and put the live schedule back; the scenario keeps its edits",
  description:
    "Stop editing the open scenario and put the live schedule back on the grid and the Gantt. The scenario keeps every edit made in it. If anything changed, the visit becomes ONE step in the live schedule's undo history, so Undo there takes the scenario's edits back and Redo restores them; nothing in the live schedule itself was changed. Refused when no scenario is open.",
  kind: "mutate",
  params: NO_ARGS,
  handler: () => {
    const left = store().stopEditingScenario();
    if (!left) return { error: "No scenario is open for editing — the live schedule is already on screen." };
    return { returned: true, scenario: left.name, changed: left.changed };
  },
});

register({
  name: "schedule.scenario.share",
  title: "Share a scenario with the room…",
  summary: "Share one of your scenarios with everyone in the shared schedule — they can compare it, look at it and comment on it",
  description:
    "Share one of this schedule's scenarios with the room. Everyone in the shared schedule who can see all of it gets it in their Scenarios panel: they can compare it with the current schedule, draw it as ghost bars on the Gantt, open it to look at (not to change), comment on it, and — if they may change the live schedule — adopt it. Every edit you make to it afterwards reaches them. Only you can change or unshare it. Not sent to anyone whose access is limited to some rows or columns, because a scenario is a copy of every row and column. Works offline: the share waits and is sent when the connection is back. Refused when this schedule is not shared, or when one task is too large to send.",
  kind: "mutate",
  params: z.object({
    scenarioId: z.string().min(1).describe("A scenario id or name."),
    at: z.number().int().nonnegative().optional().describe("When, epoch ms. Defaults to now."),
    asCopy: z
      .boolean()
      .optional()
      .describe(
        "Share a copy of it under a new id, named “… (copy)”, and leave the original unshared — for when a colleague already shares a scenario with the same id (two copies of one schedule carry the same scenario ids).",
      ),
  }),
  handler: ({ scenarioId, at, asCopy }) => {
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
  },
});

register({
  name: "schedule.scenario.unshare",
  title: "Stop sharing a scenario",
  summary: "Stop sharing one of your scenarios — it goes from your colleagues' Scenarios panels; your copy stays",
  description:
    "Stop sharing a scenario you shared. It disappears from every colleague's Scenarios panel (and closes for anyone looking at it); your own copy is untouched, and so is its conversation. Only the person who shared a scenario can unshare it. Works offline: the unshare waits and is sent when the connection is back.",
  kind: "mutate",
  params: z.object({ scenarioId: z.string().min(1).describe("A scenario id or name.") }),
  handler: ({ scenarioId }) => {
    const s = store();
    const found = findAnyScenario(scenarioId);
    if (!found) return { unshared: false, error: `No scenario called "${scenarioId}".` };
    const refused = s.unshareScenario(found.id);
    if (refused) return { unshared: false, error: refused };
    return { unshared: true, scenario: { id: found.id, name: found.name }, sentence: `“${found.name}” is no longer shared. Your copy is kept.` };
  },
});

register({
  name: "schedule.scenario.view",
  title: "Look at a shared scenario",
  summary: "Open a colleague's shared scenario on the grid and the Gantt to look at — nothing in it can be changed",
  description:
    "Open a scenario a colleague shared with the room: its tasks come onto the grid and the Gantt, with its own dates, until schedule.scenario.stopEditing. Nothing in it can be changed — it is the colleague's; every edit is refused and said. Comment on it instead, or adopt it. If they change it meanwhile, what is on screen follows; if they unshare it, it closes and the live schedule comes back. One of this schedule's own scenarios opens for editing instead (schedule.scenario.edit).",
  kind: "mutate",
  params: z.object({ scenarioId: z.string().min(1).describe("A scenario id or name.") }),
  handler: ({ scenarioId }) => {
    const found = findAnyScenario(scenarioId);
    if (!found) return { error: `No scenario called "${scenarioId}".` };
    const refused = store().viewScenario(found.id);
    if (refused) return { error: refused };
    return { open: { id: found.id, name: found.name }, readOnly: store().scenarioEdit?.readOnly === true, rows: store().sheet.rows.length };
  },
});

register({
  name: "schedule.scenario.shared",
  title: "Shared scenarios",
  summary: "Which scenarios are shared with the room — yours and your colleagues' — who shared each, and its comment count",
  description:
    "List the scenarios shared with the room: each colleague's (with who shared it and when), and which of this schedule's own you have shared. Each carries its number of tasks and of comments in its conversation. Empty when this schedule is not shared, or when your access is limited to some rows or columns (shared scenarios are sent only to people who see the whole schedule).",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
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
  },
});

register({
  name: "view.compareScenario",
  title: "Show a scenario on the Gantt",
  summary: "Draw a scenario's dates as ghost bars under the current schedule's, in place of the baseline bars",
  description:
    "Draw a scenario's dates on the Gantt as ghost bars under the current schedule's bars — the same thin bars a baseline comparison draws, and in their place while it is on. Pass null to go back to the baseline bars. Changes no task.",
  kind: "mutate",
  params: z.object({
    scenario: z.string().nullable().describe("A scenario id or name, or null to stop."),
  }),
  handler: ({ scenario }) => {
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
  },
});

register({
  name: "schedule.scenario.exportComparison",
  title: "Export a scenario comparison…",
  summary: "The scenario comparison as a spreadsheet (XLSX) or CSV: the summary, then every task that differs",
  description:
    "The Compare scenarios table written out — the summary per version (finish, critical-path float, critical tasks, cost and cost by code, tasks changed), then one row per task with each version's start, finish, duration and float and what changed, in words. As XLSX (returned base64-encoded) or CSV. Versions as for schedule.scenario.compare; onlyChanged leaves out tasks that are the same everywhere.",
  kind: "read",
  params: z.object({
    versions: COMPARE_VERSIONS,
    format: z.enum(["xlsx", "csv"]).optional().describe("xlsx (the default) or csv."),
    onlyChanged: z.boolean().optional(),
  }),
  handler: async ({ versions, format, onlyChanged }) => {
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
  },
});

register({
  name: "schedule.compression",
  title: "Compression assistant",
  summary: "Candidates for shortening the schedule: the rows on the critical path, longest first",
  description:
    "The candidates for shortening the schedule: the rows ON THE CRITICAL PATH, ranked longest first, with their duration, float, assigned resources and cost. It ranks and proposes; it does not act. ⚠ Rows with float are excluded — shortening one moves nothing, and offering it sends somebody to spend money on a row that is not the constraint. ⚠ Cost to CRASH is not computed: there is no crash model to compute it from.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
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
  },
});

register({
  name: "schedule.exportCompressionCsv",
  title: "Export compression candidates CSV",
  summary: "Serialize ranked critical-path compression candidates and daily costs to CSV",
  description:
    "Export the critical-path schedule compression candidate list (row id, task name, remaining duration in working days, assigned resources, total cost, and daily rate) as CSV text.",
  kind: "read",
  params: NO_ARGS,
  handler: () => {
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
  },
});

register({
  name: "schedule.fragnet.insert",
  title: "Insert a fragnet…",
  summary: "Model a delay as a small set of linked rows inside a scenario, and report what it costs the finish",
  description:
    "The fragnet insertion: model a delay event as a small set of rows with logic, insert it INTO A SCENARIO (never the live schedule), recalculate, and record the effect on the project finish as a named impact record. ⚠ The before/after is measured against the scenario as it stood, not against live — otherwise every other change the scenario carries is attributed to this delay.",
  kind: "mutate",
  /**
   * ⚠ Guarded. Inserting a delay event moves the project finish, which is bulk
   * date movement by any reading — `plan.md` invariant 4, and the same guard
   * levelling and scenario merge carry.
   */
  guard: "proposal",
  params: z.object({
    fragnetId: z.string().min(1),
    scenarioId: z.string().min(1).describe("Always a scenario, never the live schedule."),
    attachToRowId: z.string().min(1).describe("The row the fragnet hangs off."),
    name: z.string().optional().describe("The impact record's name. Defaults to the fragnet's."),
    at: z.string().describe("ISO instant. ⚠ Supplied, never Date.now()."),
  }),
  handler: ({ fragnetId, scenarioId, attachToRowId, name, at }) => {
    const record = store().insertFragnet(fragnetId, scenarioId, attachToRowId, name ?? "", at);
    if (!record) return { error: "No such fragnet or scenario on this sheet." };
    return record;
  },
});

register({
  name: "schedule.windows",
  title: "Windows analysis",
  summary: "Compare two baselines over a chosen window and report what moved, worst slip first",
  description:
    "The windows analysis: compare two baselines over a chosen window and report what moved, worst slip first, with rows added and removed named as scope change. ⚠ It reports MOVEMENT, NOT CAUSATION — a row that slipped inside its float caused nothing, and saying which row moved the project finish is forensic delay analysis, which is out of scope for this version. `critical` is carried so slippage that mattered can be told from slippage that did not. ⚠ Two points in HISTORY are not offered: the log is cell-level deltas, so reconstructing a past schedule from a possibly-trimmed log would compare against a schedule that never existed.",
  kind: "read",
  params: z.object({
    before: z.string().min(1).describe("Baseline id. ⚠ Direction is YOUR ordering, not the capture dates."),
    after: z.string().min(1),
    windowFrom: z.string().optional(),
    windowTo: z.string().optional(),
  }),
  handler: ({ before, after, windowFrom, windowTo }) => {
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
  },
});

/**
 * §5.6's windows analysis, window by window — `engine/delayWindows.ts`, and the
 * clause under §5.6 that defines it.
 *
 * ⚠ The description is for the person reading the command palette as much as for
 * an agent, so it says what the windows are, what is charged and what is not
 * known in plain words, with no document references.
 */
register({
  name: "schedule.windows.finish",
  title: "Windows analysis: the finish, baseline to baseline",
  summary: "How far the finish moved between each baseline and the next, and which driving rows it is charged to",
  description:
    "Splits the schedule into windows, one between each whole-schedule baseline and the next in the order they were taken. For each window it reports how far the project finish moved in working days (or a milestone's, if you name one), the rows driving the finish when the window closed, and how the movement is charged to them: each driving row carries the time it added beyond what reached it from the row before, so the charges add up to the movement. A row that slipped inside its float is not on the driving rows and is charged nothing. Rows new in a window are charged together as added scope. Baselines that cover only a selection are left out and named. ⚠ A baseline keeps dates, not links, so the driving rows are traced through the links as they are now. This measures the movement; it does not settle cause, concurrency or entitlement.",
  kind: "read",
  params: z.object({
    milestoneRowId: z
      .string()
      .optional()
      .describe("Measure to this row's finish instead of the project finish."),
    baselineIds: z
      .array(z.string())
      .optional()
      .describe("Baseline ids in the order to compare them. Omit to use every whole-schedule baseline, oldest first."),
  }),
  handler: ({ milestoneRowId, baselineIds }) => {
    const { sheet } = store();
    if (!sheet.scheduleEnabled) return { error: "This sheet has no schedule enabled." };
    if (milestoneRowId && !sheet.rows.some((r) => String(r.id) === milestoneRowId)) {
      return { error: `No row with id ${milestoneRowId}.` };
    }
    return delayWindowsForSheet(sheet, (rowId) => rowLabel(sheet.rows, sheet.columns, rowId), {
      milestoneRowId,
      baselineIds,
    });
  },
});

register({
  name: "schedule.dataDateCadence",
  title: "Check data-date reporting cadence",
  summary: "Check whether the schedule's data date is on track, due, or overdue for the reporting cadence",
  description:
    "Evaluate the active schedule's data date against the configured reporting cadence (manual, weekly, fortnightly, or monthly), returning the next expected reporting date, days overdue, and how many rows a rollover to that date would move.",
  kind: "read",
  params: z.object({
    asOf: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe("Reference YYYY-MM-DD date; defaults to today"),
  }),
  handler: ({ asOf }) => {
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
  },
});

register({
  name: "schedule.forensicAsPlannedVsAsBuilt",
  title: "Forensic delay: As-Planned vs. As-Built",
  summary: "Compare planned baseline dates against current or actual dates with working-day variances and delay categories",
  description:
    "Compares every leaf task against a chosen baseline (defaults to the active primary baseline) and computes working-day start and finish variances plus excusable/compensable totals.",
  kind: "read",
  params: z.object({
    baselineId: z.string().optional().describe("Baseline id; defaults to primary baseline or first baseline"),
  }),
  handler: ({ baselineId }) => {
    const { sheet, derived } = store();
    const b =
      (baselineId ? sheet.baselines.find((x) => x.id === baselineId) : undefined) ??
      activeBaseline(sheet) ??
      sheet.baselines[0];
    if (!b) return { error: "Take a baseline first to run As-Planned vs. As-Built." };
    return asPlannedVsAsBuilt(sheet, b, derived);
  },
});

register({
  name: "schedule.forensicTia",
  title: "Forensic delay: Time Impact Analysis",
  summary: "Model one or more delay events onto target tasks to measure finish impact without changing the live schedule",
  description:
    "Applies delay events to copies of the active schedule to measure finish date impact and newly critical tasks.",
  kind: "read",
  params: z.object({
    events: z.array(
      z.object({
        id: z.string().default("tia_1"),
        name: z.string().default("Delay event"),
        targetRowId: z.string(),
        addedDays: z.number().nonnegative(),
        category: z.enum(DELAY_CATEGORIES).default("excusable-compensable"),
        note: z.string().optional(),
      }),
    ),
    milestoneRowId: z.string().optional(),
  }),
  handler: ({ events, milestoneRowId }) => {
    const { sheet } = store();
    if (!sheet.scheduleEnabled) return { error: "Enable scheduling on this sheet first." };
    return runTimeImpactAnalysis(sheet, events, { milestoneRowId: milestoneRowId ?? null });
  },
});

register({
  name: "schedule.forensicCollapsedAsBuilt",
  title: "Forensic delay: Collapsed As-Built",
  summary: "Remove specified delay durations from a copy of the schedule to compute the but-for completion date",
  description:
    "Subtracts specified delay durations on a copy of the current schedule to calculate the but-for completion date and recoverable working days.",
  kind: "read",
  params: z.object({
    removals: z.array(
      z.object({
        rowId: z.string(),
        subtractDays: z.number().nonnegative(),
        category: z.enum(DELAY_CATEGORIES).default("non-excusable"),
      }),
    ),
  }),
  handler: ({ removals }) => {
    const { sheet } = store();
    if (!sheet.scheduleEnabled) return { error: "Enable scheduling on this sheet first." };
    return runCollapsedAsBuilt(sheet, removals);
  },
});

register({
  name: "schedule.exportForensicDelay",
  title: "Export forensic delay report",
  summary: "Export the As-Planned vs. As-Built comparison as Markdown, CSV, or JSON",
  description:
    "Formats the baseline As-Planned vs. As-Built forensic delay report in markdown, csv, or json.",
  kind: "read",
  params: z.object({
    baselineId: z.string().optional(),
    format: z.enum(["markdown", "csv", "json"]).default("markdown"),
  }),
  handler: ({ baselineId, format }) => {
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
  },
});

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

register({
  name: "cost.exportSummaryCsv",
  title: "Export cost & earned value summary as CSV…",
  summary: "Export Earned Value KPIs, cost code rollup, and time-phased cash flow as CSV",
  description:
    "Formats project Earned Value metrics (BAC, PV, EV, AC, CV, SV, CPI, SPI, EAC, VAC), Cost Code totals, and Cash Flow S-curve periods as RFC-4180 CSV.",
  kind: "read",
  params: z.object({ unit: z.enum(PERIOD_UNITS).default("month") }),
  handler: async ({ unit }) => {
    const summary = buildCostSummaryInput(unit);
    const { costSummaryToCsv } = await import("../../io/export/analyticsExport");
    const csv = costSummaryToCsv(summary);
    return {
      name: summary.sheetName,
      codeCount: summary.costCodes.length,
      periodCount: summary.cashflow.length,
      csv,
    };
  },
});

register({
  name: "cost.exportSummaryXlsx",
  title: "Export cost & earned value summary as XLSX…",
  summary: "Export Earned Value KPIs, cost code rollup, and time-phased cash flow as XLSX",
  description:
    "Builds a styled .xlsx workbook (base64-encoded) with Earned Value KPIs, Cost Code rollup, and Cash Flow S-curve periods.",
  kind: "read",
  params: z.object({ unit: z.enum(PERIOD_UNITS).default("month") }),
  handler: async ({ unit }) => {
    const summary = buildCostSummaryInput(unit);
    const { costSummaryToXlsx } = await import("../../io/export/analyticsExport");
    const bytes = costSummaryToXlsx(summary, Date.now());
    return {
      name: summary.sheetName,
      codeCount: summary.costCodes.length,
      periodCount: summary.cashflow.length,
      xlsxBase64: bytesToBase64(bytes),
    };
  },
});
