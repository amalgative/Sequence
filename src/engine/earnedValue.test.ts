/**
 * §8.5's earned value.
 *
 * ⚠ Every figure below is hand-computed from a worked example, not read back
 * from the implementation — `plan.md` §4.4's rule for the engine, and EV is
 * exactly the kind of arithmetic that is easy to get plausibly wrong.
 *
 * **The worked example**, used throughout: a row baselined at £1,000 running
 * 1–10 March, measured on 5 March, 30% physically complete, £400 spent.
 *
 *   BAC 1000 · PV 1000 × 5/10 = 500 · EV 1000 × 0.30 = 300 · AC 400
 *   CV = 300 − 400 = −100        SV = 300 − 500 = −200
 *   CPI = 300/400 = 0.75         SPI = 300/500 = 0.60
 *   EAC (CPI)  = 1000/0.75 = 1333.33…
 *   ETC = EAC − AC               VAC = BAC − EAC
 *   TCPI = (1000 − 300)/(1000 − 400) = 700/600 = 1.1666…
 *
 * Behind on both counts, and over-spending: the case every metric should agree
 * about, so a sign error anywhere shows up.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { EAC_FORMULAS } from "../model/costSettings";
import {
  EAC_FORMULA_LABELS,
  EAC_FORMULA_NAMES,
  earnedValue,
  earnedValueFor,
  plannedValue,
  rollUpEarnedValue,
  type EarnedValue,
} from "./earnedValue";

const BASE = { start: "2026-03-01", finish: "2026-03-10", cost: 1000 };
const worked = (over: Partial<Parameters<typeof earnedValue>[0]> = {}) =>
  earnedValue({
    rowId: "a",
    dataDate: "2026-03-05",
    baselineRow: BASE,
    physicalPercent: 30,
    actualCost: 400,
    ...over,
  });

const near = (actual: number | null, expected: number, what: string) =>
  assert.ok(actual !== null && Math.abs(actual - expected) < 0.01, `${what}: ${actual} ≠ ${expected}`);

// ── planned value ────────────────────────────────────────────────────────────

test("PV is nothing before the row starts and the whole budget after it ends", () => {
  assert.equal(plannedValue(BASE, "2026-02-20"), 0);
  assert.equal(plannedValue(BASE, "2026-03-10"), 1000);
  assert.equal(plannedValue(BASE, "2026-04-01"), 1000);
});

test("PV prorates across the span, inclusive of the start day", () => {
  // Day 5 of a 10-day span: five days planned, so half the budget.
  near(plannedValue(BASE, "2026-03-05"), 500, "PV mid-span");
  near(plannedValue(BASE, "2026-03-01"), 100, "PV on day one");
});

test("⚠ an uncosted baseline row has no PV — not a PV of zero", () => {
  assert.equal(plannedValue({ ...BASE, cost: null }, "2026-03-05"), null);
});

// ── the worked example ───────────────────────────────────────────────────────

test("the eleven metrics agree on a row that is behind and overspending", () => {
  const e = worked();
  near(e.bac, 1000, "BAC");
  near(e.pv, 500, "PV");
  near(e.ev, 300, "EV");
  near(e.ac, 400, "AC");
  near(e.cv, -100, "CV");
  near(e.sv, -200, "SV");
  near(e.cpi, 0.75, "CPI");
  near(e.spi, 0.6, "SPI");
  near(e.eac, 1333.33, "EAC (CPI-based)");
  near(e.etc, 933.33, "ETC");
  near(e.vac, -333.33, "VAC");
  near(e.tcpi, 1.1667, "TCPI");
  assert.deepEqual(e.missing, []);
});

test("⚠ the signs mean what a report says they mean", () => {
  // Negative CV is over-spent, negative SV is behind. A sign error here reads as
  // a project doing well, which is the direction nobody double-checks.
  const behind = worked();
  assert.ok(behind.cv! < 0 && behind.sv! < 0);

  const ahead = worked({ physicalPercent: 80, actualCost: 200 });
  assert.ok(ahead.cv! > 0, "80% done for £200 of a £1000 budget is under-spent");
  assert.ok(ahead.sv! > 0, "80% done when half was planned is ahead");
  assert.ok(ahead.cpi! > 1 && ahead.spi! > 1);
});

// ── §8.5's three formulas ────────────────────────────────────────────────────

test("all three EAC formulas compute, and disagree — which is why one is named", () => {
  const cpi = worked({ formula: "cpi" }).eac!;
  const spiCpi = worked({ formula: "spiCpi" }).eac!;
  const atBudget = worked({ formula: "remainingAtBudget" }).eac!;

  near(cpi, 1333.33, "EAC CPI-based");
  // AC + (BAC − EV)/(CPI×SPI) = 400 + 700/0.45 = 1955.55…
  near(spiCpi, 1955.56, "EAC SPI×CPI-based");
  // AC + (BAC − EV) = 400 + 700 = 1100
  near(atBudget, 1100, "EAC remaining-at-budget");

  // ⚠⚠ The point of §8.5's clause: three defensible formulas, £855 apart on the
  // same row. "An unlabelled EAC is a number three people will compute three
  // ways" is not a stylistic preference.
  assert.ok(Math.max(cpi, spiCpi, atBudget) - Math.min(cpi, spiCpi, atBudget) > 800);
});

test("⚠⚠ the formula is NAMED on every result, even when the EAC is null", () => {
  // §8.5 requires the formula on every report carrying an EAC. Carrying it on
  // the result is what makes that hard to forget.
  for (const formula of EAC_FORMULAS) {
    assert.equal(worked({ formula }).formula, formula);
    assert.ok(EAC_FORMULA_LABELS[formula].length > 20, `${formula} has no readable label`);
    // ⚠ §8.5's picker renders this one. A formula added to the vocabulary
    // without a short name would reach the control as a blank option — the
    // "switch wired to nothing" rule, arriving from the vocabulary's side.
    assert.ok(
      EAC_FORMULA_NAMES[formula]?.length > 0,
      `${formula} has no short name, so §8.5's picker would offer a blank option`,
    );
    assert.ok(
      EAC_FORMULA_NAMES[formula].length < EAC_FORMULA_LABELS[formula].length,
      `${formula}'s short name is not shorter than its label — the two maps have been confused`,
    );
  }
  const noBaseline = earnedValue({ rowId: "a", dataDate: "2026-03-05", formula: "spiCpi" });
  assert.equal(noBaseline.eac, null);
  assert.equal(noBaseline.formula, "spiCpi", "an uncomputable EAC dropped its label");
});

// ── the refusals, each with a reason ─────────────────────────────────────────

test("⚠⚠ NO physical percent means NO earned value — never the duration one", () => {
  // §4.7 gives Duration, Physical and Units separate columns and separate
  // consumers; §0.1 calls conflating them the ambiguity removed from the established CPM schedulers.
  // A CPI computed from duration progress looks exactly like a CPI and is not one.
  const e = worked({ physicalPercent: null });
  assert.equal(e.ev, null);
  assert.equal(e.cpi, null);
  assert.equal(e.spi, null);
  assert.ok(e.missing.some((m) => /Physical/.test(m)), "no reason given for the missing EV");

  // ⚠ The control: PV and AC still compute, so the nulls above are about EV's
  // own input rather than the whole row being unmeasurable.
  near(e.pv, 500, "PV");
  near(e.ac, 400, "AC");
});

test("a row absent from the baseline has no budget, and says so", () => {
  const e = earnedValue({ rowId: "a", dataDate: "2026-03-05", physicalPercent: 30, actualCost: 400 });
  assert.equal(e.bac, null);
  assert.equal(e.pv, null);
  assert.equal(e.ev, null);
  assert.ok(e.missing.some((m) => /not in the baseline/.test(m)));
});

test("⚠⚠ nothing spent is not infinite efficiency", () => {
  // CPI = EV/AC with AC of 0 is Infinity, which prints as a dashboard
  // celebrating an unstarted job.
  const e = worked({ actualCost: 0 });
  assert.equal(e.cpi, null, "a zero actual cost produced a CPI");
  assert.equal(e.eac, null, "a CPI-based EAC was computed without a CPI");
  // ⚠ CV still computes — earning 300 having spent nothing is a real £300 saving.
  near(e.cv, 300, "CV");
});

test("⚠ nothing planned is not infinite schedule performance", () => {
  // Measured before the row was due to start: PV is 0, so SPI is not a number.
  const e = worked({ ...({ dataDate: "2026-02-01" } as const) });
  assert.equal(e.pv, 0);
  assert.equal(e.spi, null);
});

test("⚠ a budget exactly spent has no TCPI", () => {
  // BAC − AC of zero means there is no money left, so no efficiency finishes the
  // job — the answer is not a number rather than a very large one.
  assert.equal(worked({ actualCost: 1000 }).tcpi, null);
  // ⚠ The control: a penny left and it computes.
  assert.ok(worked({ actualCost: 999 }).tcpi !== null);
});

test("a complete row on budget reports CPI and SPI of exactly 1", () => {
  const e = earnedValue({
    rowId: "a",
    dataDate: "2026-03-10",
    baselineRow: BASE,
    physicalPercent: 100,
    actualCost: 1000,
  });
  near(e.cpi, 1, "CPI");
  near(e.spi, 1, "SPI");
  near(e.cv, 0, "CV");
  near(e.sv, 0, "SV");
  near(e.vac, 0, "VAC");
});

// ── rolling up ───────────────────────────────────────────────────────────────

test("⚠⚠ totals SUM the money, they do not average the ratios", () => {
  // The mean of per-row CPIs weights a £500 row equally with a £2m one — §4.8's
  // unweighted-average mistake wearing a different hat.
  const big = earnedValue({
    rowId: "big",
    dataDate: "2026-03-10",
    baselineRow: { start: "2026-03-01", finish: "2026-03-10", cost: 2_000_000 },
    physicalPercent: 50,
    actualCost: 2_000_000, // CPI 0.5 — badly overspent
  });
  const small = earnedValue({
    rowId: "small",
    dataDate: "2026-03-10",
    baselineRow: { start: "2026-03-01", finish: "2026-03-10", cost: 1_000 },
    physicalPercent: 100,
    actualCost: 500, // CPI 2.0 — excellent
  });

  const total = rollUpEarnedValue([big, small]);
  /**
   * ⚠⚠ **Assert the summed MONEY, not only the derived ratio.** A mutation that
   * replaced the rolled percentage with a flat 50% survived the CPI assertion
   * below: it moved EV by £500 on a £2m programme, which the 0.01 tolerance
   * happily absorbed. The money is the thing being computed; the ratio is a
   * consequence, and a loose tolerance on a consequence proves very little.
   */
  near(total.bac, 2_001_000, "rolled BAC");
  near(total.ev, 1_001_000, "rolled EV");
  near(total.ac, 2_000_500, "rolled AC");
  // EV 1,001,000 over AC 2,000,500 → 0.5004
  near(total.cpi, 0.5004, "rolled CPI");
  // ⚠ An unweighted mean of 0.5 and 2.0 would be 1.25 — a programme in serious
  // trouble reported as running under budget.
  assert.ok(total.cpi! < 0.6, "the ratios were averaged instead of the money summed");
});

test("a rollup counts what it left out", () => {
  const priced = worked();
  const unbudgeted = earnedValue({ rowId: "b", dataDate: "2026-03-05", physicalPercent: 50 });
  const total = rollUpEarnedValue([priced, unbudgeted]);
  assert.ok(total.missing.some((m) => /1 of 2 rows/.test(m)), total.missing.join(" | "));
});

test("⚠ a rollup's PV comes from the rows, not from a synthetic baseline", () => {
  // The rolled-up baseline is a single-day placeholder carrying the total budget;
  // resolving PV against it would report the whole programme as planned.
  const total = rollUpEarnedValue([worked()]);
  near(total.pv, 500, "rolled PV");
  assert.notEqual(total.pv, 1000);
});

test("rolling up nothing does not invent a programme", () => {
  const total: EarnedValue = rollUpEarnedValue([]);
  assert.equal(total.bac, null);
  assert.equal(total.ev, null);
  assert.equal(total.cpi, null);
});

// ── the sheet-level assembler every surface uses ─────────────────────────────

const evSheet = (over: Record<string, unknown> = {}) => ({
  costingEnabled: true,
  columns: [
    { id: "c_phys", system: "percentCompletePhysical" },
    { id: "c_ac", system: "actualCost" },
  ],
  // ⚠ 0.3, what the grid stores for a typed "30%" — not the engine's 30.
  rows: [{ id: "a", cells: { c_phys: 0.3, c_ac: 400 } }],
  schedule: { dataDate: "2026-03-05", primaryBaselineId: "bsl_1" },
  baselines: [{ id: "bsl_1", rows: { a: BASE } }],
  ...over,
});

test("earnedValueFor assembles the worked example from a sheet's own columns", () => {
  const e = earnedValueFor(evSheet(), "a");
  near(e.bac, 1000, "BAC");
  near(e.ev, 300, "EV");
  near(e.ac, 400, "AC");
  near(e.cpi, 0.75, "CPI");
  assert.deepEqual(e.missing, []);
});

test("⛔ the % Physical CELL is the grid's 0–1: 100% earns the whole budget, 30% earns 30%", () => {
  // Found by driving the app: a typed 100% earned 10 of a 1,000 budget, because the cell was read
  // as if it were already 0–100. The control is the engine's own scale, which still passes through.
  const cell = (v: number) => earnedValueFor(evSheet({ rows: [{ id: "a", cells: { c_phys: v, c_ac: 400 } }] }), "a").ev;
  near(cell(1), 1000, "a typed 100%");
  near(cell(0.3), 300, "a typed 30%");
  near(cell(0), 0, "a typed 0%");
  near(cell(30), 300, "an imported 30 on the engine's scale");
});

test("⚠⚠ costing off, or no data date, is EXPLAINED — never a blank result", () => {
  // A caller handed `null` can only render an empty box. §8.5's reports have to
  // print the reason, so there is always a result and it always carries one.
  const off = earnedValueFor(evSheet({ costingEnabled: false }), "a");
  assert.equal(off.bac, null);
  assert.ok(off.missing.some((m) => /Costing is not enabled/.test(m)));

  const undated = earnedValueFor(evSheet({ schedule: { dataDate: null, primaryBaselineId: "bsl_1" } }), "a");
  assert.ok(undated.missing.some((m) => /data date/.test(m)));
  // ⚠ The formula is still named, because §8.5 says every report carrying an EAC
  // names it — including the ones that could not compute one.
  assert.equal(undated.formula, "cpi");
});

test("⚠ a row with no PHYSICAL column reads as unearned, not as zero progress", () => {
  const noPhysical = earnedValueFor(
    evSheet({ columns: [{ id: "c_ac", system: "actualCost" }], rows: [{ id: "a", cells: { c_ac: 400 } }] }),
    "a",
  );
  assert.equal(noPhysical.ev, null);
  assert.ok(noPhysical.missing.some((m) => /Physical/.test(m)));
  // ⚠ The control: BAC and PV still resolve from the baseline.
  near(noPhysical.bac, 1000, "BAC");
});

test("the chosen formula reaches the result", () => {
  assert.equal(earnedValueFor(evSheet(), "a", "remainingAtBudget").formula, "remainingAtBudget");
  near(earnedValueFor(evSheet(), "a", "remainingAtBudget").eac!, 1100, "EAC at budget");
});
