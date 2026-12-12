/**
 * §8.5's earned-value guards — the null and the zero denominator.
 *
 * ⚠⚠ **`earnedValue.ts` STATES THIS RULE AND NOTHING TESTED IT**: *"A zero
 * denominator is not a ratio. Nothing spent is not infinite efficiency, and
 * nothing planned is not infinite schedule performance."* A mutation sweep on
 * 2026-08-31 inverted three of those guards and the whole suite stayed green:
 *
 *   · `sv`  — `ev !== null && pv !== null` → `||`, which yields **NaN**
 *   · `eac` — the cost-and-schedule guard → `||`, which divides by null or zero
 *   · `spi` — the rollup's condition inverted, making SPI **always null**
 *
 * ⚠⚠ **THESE ARE THE NUMBERS ON A COST REPORT.** A NaN or an Infinity here is
 * not a crash; it is a figure somebody reads and acts on. The guards were
 * written deliberately and were free to be deleted.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { earnedValue, rollUpEarnedValue } from "./earnedValue";

const DATA_DATE = "2026-03-10";

/** A row whose baseline spans a fortnight and is half elapsed at the data date. */
const row = (over: Partial<Parameters<typeof earnedValue>[0]> = {}) =>
  earnedValue({
    rowId: "r1",
    dataDate: DATA_DATE,
    baselineRow: { start: "2026-03-02", finish: "2026-03-16", cost: 1000 },
    physicalPercent: 50,
    actualCost: 400,
    ...over,
  });

test("⚠ THE CONTROL — an ordinary row produces real numbers, so the nulls below mean something", () => {
  const r = row();
  for (const [k, v] of Object.entries({ ev: r.ev, pv: r.pv, ac: r.ac, cv: r.cv, sv: r.sv })) {
    assert.ok(v !== null && Number.isFinite(v), `${k} is ${v} on a fully-specified row`);
  }
  assert.ok(r.spi !== null && Number.isFinite(r.spi), `spi is ${r.spi} on a fully-specified row`);
  assert.ok(r.cpi !== null && Number.isFinite(r.cpi), `cpi is ${r.cpi} on a fully-specified row`);
});

test("⛔⛔ NO PHYSICAL PERCENT — every figure that needs EV is null, never NaN", () => {
  const r = row({ physicalPercent: null });
  assert.equal(r.ev, null, "earned value came from nowhere");
  // ⚠ `sv = ev - pv` with a null EV is NaN under an `||` guard. NaN is not a
  // variance; it is a number-shaped absence that prints as "NaN" on a report.
  assert.equal(r.sv, null, `sv is ${r.sv} — a missing EV produced a variance`);
  assert.equal(r.cv, null, `cv is ${r.cv}`);
  assert.equal(r.spi, null);
  assert.equal(r.cpi, null);
  assert.equal(r.eac, null, `eac is ${r.eac} — it was computed from a missing EV`);
});

test("⛔⛔ NOTHING PLANNED IS NOT INFINITE SCHEDULE PERFORMANCE — spi stays null at pv 0", () => {
  // ⚠ A baseline whose whole span is still ahead of the data date: nothing was
  // planned to be complete yet, so PV is 0 and SPI has no denominator.
  const r = row({ baselineRow: { start: "2026-04-01", finish: "2026-04-10", cost: 1000 } });
  assert.equal(r.pv, 0, "this fixture no longer produces a zero PV, so it tests nothing");
  assert.equal(r.spi, null, `spi is ${r.spi} — a zero denominator became a ratio`);
  // ⚠ And SV is still a real number: 0 planned with something earned is a real
  // variance, unlike the ratio. The guard is about DIVISION, not about zero.
  assert.ok(r.sv !== null && Number.isFinite(r.sv), `sv is ${r.sv} and should be a number`);
});

test("⛔⛔ NOTHING SPENT IS NOT INFINITE EFFICIENCY — cpi and eac stay null at ac 0", () => {
  // ⚠ `spiCpi` is the enum's name for the cost-and-schedule formula. The first
  // version wrote "costAndSchedule", which `tsx` ran happily — an unknown
  // string falls to the same `else` branch — and `tsc` rejected.
  const r = row({ actualCost: 0, formula: "spiCpi" });
  assert.equal(r.cpi, null, `cpi is ${r.cpi} — a zero actual became a ratio`);
  // ⚠ The cost-and-schedule EAC divides by cpi × spi. With cpi null the factor
  // is null, and an `||` guard divides by it anyway.
  assert.equal(r.eac, null, `eac is ${r.eac} — it divided by a factor that does not exist`);
});

test("⛔⛔ THE ROLLUP'S SPI IS A NUMBER WHEN IT CAN BE — the condition was invertible", () => {
  // ⚠ The rollup computes its own `pv` and `spi` rather than taking `rolled`'s,
  // and inverting that condition made SPI null on every programme ever rolled
  // up — with nothing to notice, because nothing read it.
  /**
   * ⚠ `rollUpEarnedValue` takes computed RESULTS, not inputs. The first version
   * of this test passed the input objects and got `pv: NaN` — because `tsx`
   * does not typecheck, so the wrong argument type ran instead of failing, and
   * `sum`'s `v !== null` predicate lets `undefined` straight through. `tsc -p
   * tsconfig.test.json` is what would have said so.
   */
  const total = rollUpEarnedValue([
    earnedValue({ rowId: "a", dataDate: DATA_DATE, baselineRow: { start: "2026-03-02", finish: "2026-03-16", cost: 1000 }, physicalPercent: 50, actualCost: 400 }),
    earnedValue({ rowId: "b", dataDate: DATA_DATE, baselineRow: { start: "2026-03-02", finish: "2026-03-16", cost: 500 }, physicalPercent: 25, actualCost: 100 }),
  ]);
  assert.ok(total.pv !== null && total.pv > 0, `the rolled-up pv is ${total.pv}`);
  assert.ok(
    total.spi !== null && Number.isFinite(total.spi),
    `the rolled-up spi is ${total.spi} — the whole programme reports no schedule performance`,
  );
  assert.ok(total.sv !== null && Number.isFinite(total.sv), `the rolled-up sv is ${total.sv}`);
});
