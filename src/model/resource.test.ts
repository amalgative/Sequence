/**
 * §7.1's resource pool.
 *
 * ⚠ The load-bearing assertions are the two date resolvers. "A rate change on 1
 * July does not retroactively restate last quarter's costs" is the one sentence
 * in §7.1 that a plausible implementation gets wrong in a way nothing shows:
 * returning the NEWEST rate looks right on every programme nobody has re-rated,
 * and makes every historical cost wrong in the same direction the moment one is.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ResourceSchema,
  capacityAt,
  parseResources,
  rateAt,
  rateNames,
  resolveResource,
  type Resource,
} from "./resource";
import { newId } from "./ids";

const rate = (name: string, amount: number, effectiveFrom: string | null) => ({
  id: newId("rate"),
  name,
  amount,
  unit: "day" as const,
  effectiveFrom,
});

function resource(over: Partial<Resource> = {}): Resource {
  return ResourceSchema.parse({
    id: newId("resource"),
    kind: "person",
    name: "A. Mason",
    ...over,
  });
}

test("a resource parses with only a kind and a name", () => {
  const r = resource();
  assert.equal(r.kind, "person");
  assert.deepEqual(r.rates, []);
  assert.deepEqual(r.tags, []);
  assert.equal(r.external, false);
});

test("⚠ a material may not carry a capacity curve — it is consumable", () => {
  // §7.1 says so outright. A material with availability would be levelled
  // against as though concrete needed to arrive twice as fast.
  const bad = ResourceSchema.safeParse({
    id: newId("resource"),
    kind: "material",
    name: "C32/40 concrete",
    capacity: [{ from: null, hoursPerDay: 8, percent: null, count: null }],
  });
  assert.equal(bad.success, false);

  // ⚠ The control: the same shape on a CREW is fine, so the refusal is about
  // materials and not about capacity being rejected everywhere.
  const good = ResourceSchema.safeParse({
    id: newId("resource"),
    kind: "crew",
    name: "Groundworks gang",
    capacity: [{ from: null, hoursPerDay: 8, percent: null, count: 4 }],
  });
  assert.equal(good.success, true);
});

// ── rateAt: the clause worth the most ────────────────────────────────────────

test("⚠⚠ a rate change does NOT restate earlier work", () => {
  const r = resource({
    rates: [rate("standard", 300, "2026-01-01"), rate("standard", 360, "2026-07-01")],
  });
  // June asks for June's rate and gets it, even though July's exists.
  assert.equal(rateAt(r, "standard", "2026-06-30")!.amount, 300);
  // ⚠ The control: July genuinely does move, so the assertion above is not just
  // "the first entry wins".
  assert.equal(rateAt(r, "standard", "2026-07-01")!.amount, 360);
  assert.equal(rateAt(r, "standard", "2026-09-15")!.amount, 360);
});

test("a rate not yet in force is not used", () => {
  const r = resource({ rates: [rate("standard", 300, "2026-07-01")] });
  assert.equal(rateAt(r, "standard", "2026-06-30"), null);
  assert.equal(rateAt(r, "standard", "2026-07-01")!.amount, 300);
});

test("an UNDATED rate is in force from the beginning", () => {
  // The common first case: a pool nobody has dated must still resolve, or every
  // resource reads as unrated until somebody types a date.
  const r = resource({ rates: [rate("standard", 300, null)] });
  assert.equal(rateAt(r, "standard", "1999-01-01")!.amount, 300);
  assert.equal(rateAt(r, "standard", "2030-01-01")!.amount, 300);
});

test("an undated rate is superseded by a dated one, from its date", () => {
  const r = resource({
    rates: [rate("standard", 300, null), rate("standard", 400, "2026-07-01")],
  });
  assert.equal(rateAt(r, "standard", "2026-06-30")!.amount, 300);
  assert.equal(rateAt(r, "standard", "2026-07-01")!.amount, 400);
});

test("rates are resolved per NAME — overtime does not answer for standard", () => {
  const r = resource({
    rates: [rate("standard", 300, null), rate("overtime", 450, null)],
  });
  assert.equal(rateAt(r, "standard", "2026-06-01")!.amount, 300);
  assert.equal(rateAt(r, "overtime", "2026-06-01")!.amount, 450);
  assert.equal(rateAt(r, "weekend", "2026-06-01"), null);
  assert.deepEqual(rateNames(r).sort(), ["overtime", "standard"]);
});

test("⚠ declaration order does not decide — the DATE does", () => {
  // The newest rate declared first must not win. This is the same assertion as
  // the restatement test, from the angle an implementation actually fails at.
  const r = resource({
    rates: [rate("standard", 360, "2026-07-01"), rate("standard", 300, "2026-01-01")],
  });
  assert.equal(rateAt(r, "standard", "2026-06-30")!.amount, 300);
});

test("⚠⚠ with BOTH rates in force, the later DATE wins — not the later entry", () => {
  // ⚠⚠ **Added because a mutation survived.** Every other case here has the
  // date filter doing the work: only one rate is ever in force, so an
  // implementation that simply kept the last matching entry passed all twelve.
  // This is the only shape that separates them — two rates in force at once,
  // with the later-dated one declared FIRST.
  const r = resource({
    rates: [rate("standard", 400, "2026-07-01"), rate("standard", 300, "2026-01-01")],
  });
  assert.equal(rateAt(r, "standard", "2026-09-01")!.amount, 400);

  // And the same in the other declaration order, so this cannot pass by luck.
  const flipped = resource({
    rates: [rate("standard", 300, "2026-01-01"), rate("standard", 400, "2026-07-01")],
  });
  assert.equal(rateAt(flipped, "standard", "2026-09-01")!.amount, 400);
});

test("⚠⚠ capacity too: the later step wins regardless of declaration order", () => {
  // `capacityAt` carries the identical comparison and would have had the
  // identical hole.
  const r = resource({
    kind: "crew",
    name: "Gang",
    capacity: [
      { from: "2026-07-01", hoursPerDay: null, percent: null, count: 12 },
      { from: "2026-01-01", hoursPerDay: null, percent: null, count: 4 },
    ],
  });
  assert.equal(capacityAt(r, "2026-09-01")!.count, 12);
  assert.equal(capacityAt(r, "2026-03-01")!.count, 4);
});

// ── capacityAt ───────────────────────────────────────────────────────────────

test("⚠ a crew that grows in July was not that size in May", () => {
  const r = resource({
    kind: "crew",
    name: "Groundworks gang",
    capacity: [
      { from: null, hoursPerDay: null, percent: null, count: 4 },
      { from: "2026-07-01", hoursPerDay: null, percent: null, count: 12 },
    ],
  });
  assert.equal(capacityAt(r, "2026-05-01")!.count, 4);
  assert.equal(capacityAt(r, "2026-07-01")!.count, 12);
  assert.equal(capacityAt(r, "2026-08-01")!.count, 12);
});

test("a resource stating no capacity resolves to null, not to zero", () => {
  // Zero says "unavailable"; null says "nobody has said". §5.1's blank-is-not-
  // zero rule, applied to the other half of the product.
  assert.equal(capacityAt(resource(), "2026-05-01"), null);
});

// ── the pool ─────────────────────────────────────────────────────────────────

test("⚠⚠ an unknown resource id resolves to null rather than throwing", () => {
  // The pool is workspace-level and a sheet travels between workspaces, so an
  // assignment naming a resource you do not have is ORDINARY. Callers render
  // "unknown"; dropping it would delete the sender's resourcing on first save.
  const r = resource();
  assert.equal(resolveResource([r], r.id), r);
  assert.equal(resolveResource([r], "res_nothing"), null);
  assert.equal(resolveResource([], r.id), null);
});

test("⚠ one unreadable resource does not cost the whole pool", () => {
  const good = resource({ name: "A. Mason" });
  const parsed = parseResources(JSON.stringify([good, { kind: "person" }, null, "nonsense"]));
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, "A. Mason");
});

test("⚠⚠ parseResources takes the JSON STRING configLoad returns", () => {
  // The bug this pins was live for one edit: the parser took an already-decoded
  // array while its only caller passes `await configLoad(...)`, which is
  // `string | null`. Every hydrate would have returned an empty pool, and
  // nothing in Node would have shown it — there is no localStorage here, so a
  // store test through `configLoad` gets nothing back whatever the code does.
  const good = resource({ name: "A. Mason" });
  assert.equal(parseResources(JSON.stringify([good])).length, 1);
  assert.deepEqual(parseResources(null), []);
  assert.deepEqual(parseResources(""), []);
  assert.deepEqual(parseResources("{not json"), []);
  assert.deepEqual(parseResources(JSON.stringify({ not: "an array" })), []);
});

/* -- two surviving mutants, 2026-09-17 ------------------------------------- */

/**
 * ⛔⛔ WHICH ENTRY WINS WHEN TWO SHARE AN EFFECTIVE DATE.
 *
 * The sweep returned **2 of 15**, the same shape in both resolvers:
 *
 * ```
 * :182  (best.effectiveFrom ?? "") <= (rate.effectiveFrom ?? "")   → `<`
 * :205  (best.from ?? "")          <= (step.from ?? "")            → `<`
 * ```
 *
 * ⚠ Neither is "later" when the dates are EQUAL, so the comparison is a
 * tie-break by array order: `<=` takes the LAST entry, `<` takes the first. Every
 * test above uses distinct dates, where the two agree — so the tie-break was free
 * to flip, and a resource with two rates dated the same day would quietly change
 * what it costs.
 *
 * ▶ Last-authored wins is the decision the code makes. It is arbitrary and it is
 * a decision, so it is pinned rather than left to whichever comparison somebody
 * types next: a later entry is an EDIT of the earlier one, and an edit that lost
 * to the thing it was editing would be unexplainable to the person who made it.
 */

test("⛔⛔ TWO RATES ON THE SAME DAY — the LAST one authored wins", () => {
  const r = resource({
    rates: [rate("standard", 300, "2026-01-01"), rate("standard", 450, "2026-01-01")],
  });
  assert.equal(rateAt(r, "standard", "2026-06-30")!.amount, 450, "⛔ the later entry, not the first");

  // ⚠ And the reverse order gives the reverse answer — which is what makes this a
  // statement about ORDER rather than about the numbers 300 and 450.
  const flipped = resource({
    rates: [rate("standard", 450, "2026-01-01"), rate("standard", 300, "2026-01-01")],
  });
  assert.equal(rateAt(flipped, "standard", "2026-06-30")!.amount, 300);

  // ⚠ The control: with DISTINCT dates the later DATE still wins regardless of
  // order, or this test would pass against a resolver that ignores dates entirely.
  const dated = resource({
    rates: [rate("standard", 360, "2026-07-01"), rate("standard", 300, "2026-01-01")],
  });
  assert.equal(rateAt(dated, "standard", "2026-09-15")!.amount, 360, "the later date wins on merit");
  assert.equal(rateAt(dated, "standard", "2026-06-30")!.amount, 300);
});

test("⛔⛔ TWO CAPACITY STEPS ON THE SAME DAY — the LAST one authored wins", () => {
  // §7.1's crew that grows in July, with two entries dated the same day: the
  // same tie-break, in the resolver that decides how much of a resource exists.
  const r = resource({
    capacity: [
      { from: "2026-01-01", hoursPerDay: 8, percent: null, count: 2 },
      { from: "2026-01-01", hoursPerDay: 8, percent: null, count: 5 },
    ],
  });
  assert.equal(capacityAt(r, "2026-06-30")!.count, 5, "⛔ the later entry");

  const flipped = resource({
    capacity: [
      { from: "2026-01-01", hoursPerDay: 8, percent: null, count: 5 },
      { from: "2026-01-01", hoursPerDay: 8, percent: null, count: 2 },
    ],
  });
  assert.equal(capacityAt(flipped, "2026-06-30")!.count, 2, "order decides it, not the value");
});
