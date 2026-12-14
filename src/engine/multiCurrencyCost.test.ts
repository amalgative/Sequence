import { test } from "node:test";
import assert from "node:assert/strict";
import { currencySymbol, exchangeRateAt } from "../model/costSettings";
import { ResourceSchema } from "../model/resource";
import { AssignmentSchema } from "../model/assignment";
import { appendRow, createScheduleSheet } from "../model/factory";
import { encodeLink } from "../model/predecessorCell";
import { newId, type Row } from "../model";
import { scheduleSheet } from "./bridge";
import { costOfFor, costReadersFor, rowCosts, scheduledCostTotal } from "./cost";
import { timePhasedCost } from "./cashflow";
import { useSheetStore } from "../store/sheetStore";
import { useResourcePoolStore } from "../state/resourcePoolStore";
import { conductor } from "../conductor/actions";
import { deserialize, serialize } from "../io/amsq";

function colId(sheet: ReturnType<typeof createScheduleSheet>, system: string): string {
  const c = sheet.columns.find((col) => col.system === system);
  assert.ok(c, `missing system column ${system}`);
  return c.id;
}

test("exchangeRateAt & currencySymbol resolve base, undated, effective-dated, and missing conversions", () => {
  assert.equal(currencySymbol("USD"), "$");
  assert.equal(currencySymbol("eur"), "€");
  assert.equal(currencySymbol("GBP"), "£");
  assert.equal(currencySymbol("AED"), "AED ");

  const rates = [
    { currency: "EUR", rateToBase: 1.05, effectiveFrom: null },
    { currency: "EUR", rateToBase: 1.12, effectiveFrom: "2026-03-01" },
    { currency: "EUR", rateToBase: 1.2, effectiveFrom: "2026-06-01" },
  ];

  assert.equal(exchangeRateAt(rates, "USD", "USD", "2026-01-10"), 1);
  assert.equal(exchangeRateAt(rates, "EUR", "USD", "2026-02-15"), 1.05);
  assert.equal(exchangeRateAt(rates, "EUR", "USD", "2026-03-01"), 1.12);
  assert.equal(exchangeRateAt(rates, "EUR", "USD", "2026-07-10"), 1.2);
  assert.equal(exchangeRateAt(rates, "JPY", "USD", "2026-07-10"), null);
});

test("rowCosts, costOfFor, scheduledCostTotal, and timePhasedCost convert foreign currencies without guessing missing rates", () => {
  const sheet = createScheduleSheet("Multi-Currency Build");
  sheet.costingEnabled = true;
  sheet.schedule.projectStart = "2026-01-05";
  sheet.cost = {
    eacFormula: "cpi",
    baseCurrency: "USD",
    exchangeRates: [
      { currency: "EUR", rateToBase: 1.1, effectiveFrom: null },
      { currency: "EUR", rateToBase: 1.25, effectiveFrom: "2026-01-12" },
      { currency: "GBP", rateToBase: 1.3, effectiveFrom: null },
    ],
  };

  const nameCol = sheet.columns[0].id;
  const durCol = colId(sheet, "duration");
  const predCol = colId(sheet, "predecessors");
  const fixedCol = colId(sheet, "fixedCost");
  const rateCol = colId(sheet, "unitRate");

  // Give Fixed cost column GBP currency and Unit rate column EUR currency
  sheet.columns = sheet.columns.map((c) => {
    if (c.id === fixedCol) return { ...c, options: { ...c.options, currency: "GBP" } };
    if (c.id === rateCol) return { ...c, options: { ...c.options, currency: "EUR" } };
    return c;
  });

  const rows: Row[] = [];
  // Row 1: starts 2026-01-05 (Mon..Fri = 5d), fixed 100 GBP * 1.3 = 130 USD + 5d * 100 EUR * 1.1 = 550 USD => 680 USD
  const r1 = appendRow(rows, {
    [nameCol]: "Early work",
    [durCol]: "5d",
    [fixedCol]: 100,
  });
  rows.push(r1);
  // Row 2: FS after r1 -> starts 2026-01-12 (after EUR rate step to 1.25), fixed 200 GBP * 1.3 = 260 USD
  const r2 = appendRow(rows, {
    [nameCol]: "Later supply",
    [durCol]: "2d",
    [predCol]: [encodeLink({ from: r1.id, type: "FS", lagDays: 0 })],
    [fixedCol]: 200,
    [rateCol]: 20,
  });
  rows.push(r2);
  // Row 3: assigned a JPY resource with NO exchange rate -> indeterminate
  const r3 = appendRow(rows, {
    [nameCol]: "Unrated foreign",
    [durCol]: "3d",
  });
  rows.push(r3);
  sheet.rows = rows;

  const eurResId = newId("resource");
  const jpyResId = newId("resource");
  const pool = [
    ResourceSchema.parse({
      id: eurResId,
      kind: "person",
      name: "Euro Engineer",
      rates: [{ id: newId("rate"), name: "standard", amount: 100, unit: "day", effectiveFrom: null, currency: "EUR" }],
    }),
    ResourceSchema.parse({
      id: jpyResId,
      kind: "material",
      name: "Imported Part",
      rates: [{ id: newId("rate"), name: "standard", amount: 5000, unit: "unit", effectiveFrom: null, currency: "JPY" }],
    }),
  ];

  sheet.assignments = {
    [r1.id]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: eurResId, units: 100, unitKind: "percent", rateName: "standard" })],
    [r3.id]: [AssignmentSchema.parse({ id: newId("assignment"), resourceId: jpyResId, units: 2, unitKind: "headcount", rateName: "standard" })],
  };

  const derived = scheduleSheet(sheet);
  assert.ok(derived);

  // Test unitRateCurrency conversion on r2 with explicit quantityOf reader:
  // 10 * 20 EUR * 1.25 (at 2026-01-12) = 250 USD quantity + 260 USD fixed = 510 USD
  const baseReaders = costReadersFor(sheet);
  const perRow = new Map(
    rowCosts(derived, sheet.assignments, pool, {
      ...baseReaders,
      quantityOf: (id) => (id === r2.id ? 10 : null),
    }).map((c) => [c.rowId, c]),
  );
  assert.ok(Math.abs(perRow.get(r1.id)!.total - 680) < 1e-6);
  assert.equal(perRow.get(r1.id)!.indeterminate, false);
  assert.ok(Math.abs(perRow.get(r2.id)!.total - 510) < 1e-6);
  assert.ok(Math.abs(perRow.get(r2.id)!.quantity - 250) < 1e-6);
  assert.equal(perRow.get(r2.id)!.indeterminate, false);
  assert.equal(perRow.get(r3.id)!.indeterminate, true);

  const reader = costOfFor(sheet, derived, pool);
  assert.ok(Math.abs((reader(r1.id) ?? 0) - 680) < 1e-6);

  // Sheet totals sum r1 (680 USD) + r2 fixed (260 USD) = 940 USD
  const tot = scheduledCostTotal(sheet, derived, pool);
  assert.ok(Math.abs((tot.total ?? 0) - 940) < 1e-6);
  assert.equal(tot.indeterminate, 1);

  const cf = timePhasedCost(sheet, derived, pool, "week");
  assert.ok(cf.total !== null && Math.abs(cf.total - 940) < 1e-6);

  // Updating sheet.cost on the SAME ScheduleResult must invalidate the costMapFor cache entry
  const repriced = {
    ...sheet,
    cost: {
      ...sheet.cost,
      exchangeRates: [
        { currency: "EUR", rateToBase: 2.0, effectiveFrom: null },
        { currency: "GBP", rateToBase: 1.3, effectiveFrom: null },
      ],
    },
  };
  const updatedReader = costOfFor(repriced, derived, pool);
  // Row 1 becomes 100*1.3 + 5*100*2.0 = 1130
  assert.ok(Math.abs((updatedReader(r1.id) ?? 0) - 1130) < 1e-6);
});

test("cost.* currency conductor actions, undo, and .amsq round-trip", async () => {
  const fresh = createScheduleSheet("FX Programme");
  useSheetStore.getState().openProject([fresh], fresh.id, {});
  const eurRes = ResourceSchema.parse({
    id: newId("resource"),
    kind: "person",
    name: "Designer",
    rates: [{ id: newId("rate"), name: "standard", amount: 50, unit: "hour", effectiveFrom: null, currency: "EUR" }],
  });
  useResourcePoolStore.setState({ pool: [eurRes] });

  const c1 = await conductor.dispatch("cost.currencies", {});
  assert.equal(c1.ok, true);
  if (c1.ok) {
    const out = c1.result as { baseCurrency: string; missingRates: string[] };
    assert.equal(out.baseCurrency, "USD");
    assert.deepEqual(out.missingRates, ["EUR"]);
  }

  // Cannot add an exchange rate for the base currency itself
  const sameRefusal = await conductor.dispatch("cost.setExchangeRate", {
    currency: "USD",
    rateToBase: 1,
  });
  assert.equal(sameRefusal.ok, true);
  if (sameRefusal.ok) {
    assert.ok(typeof (sameRefusal.result as { error?: string }).error === "string");
  }

  const setBase = await conductor.dispatch("cost.setBaseCurrency", { currency: "gbp" });
  assert.equal(setBase.ok, true);
  const setFx = await conductor.dispatch("cost.setExchangeRate", {
    currency: "eur",
    rateToBase: 0.85,
    effectiveFrom: "2026-04-01",
  });
  assert.equal(setFx.ok, true);

  const c2 = await conductor.dispatch("cost.currencies", {});
  if (c2.ok) {
    const out = c2.result as { baseCurrency: string; symbol: string; exchangeRates: unknown[] };
    assert.equal(out.baseCurrency, "GBP");
    assert.equal(out.symbol, "£");
    assert.equal(out.exchangeRates.length, 1);
  }

  // Round-trip through .amsq JSON
  const saved = serialize(useSheetStore.getState().sheet);
  const back = deserialize(saved);
  assert.equal(back.cost.baseCurrency, "GBP");
  assert.deepEqual(back.cost.exchangeRates, [
    { currency: "EUR", rateToBase: 0.85, effectiveFrom: "2026-04-01" },
  ]);

  // Legacy .amsq without cost.baseCurrency defaults cleanly to USD / []
  const legacyDoc = JSON.parse(saved);
  delete legacyDoc.sheet.cost;
  const legacyBack = deserialize(JSON.stringify(legacyDoc));
  assert.equal(legacyBack.cost.baseCurrency, "USD");
  assert.deepEqual(legacyBack.cost.exchangeRates, []);

  // Remove rate & verify undo restores it
  const rem = await conductor.dispatch("cost.removeExchangeRate", { currency: "EUR" });
  assert.equal(rem.ok, true);
  assert.equal(useSheetStore.getState().sheet.cost.exchangeRates.length, 0);
  const undo = await conductor.dispatch("edit.undo", {});
  assert.equal(undo.ok, true);
  assert.equal(useSheetStore.getState().sheet.cost.exchangeRates.length, 1);
});
