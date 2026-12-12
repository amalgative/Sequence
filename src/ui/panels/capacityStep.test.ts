/**
 * §7.1's capacity authoring.
 *
 * ⚠⚠ The assertion that matters most is that **hours-per-day alone leaves
 * availability at 100%**. That is `availableOn`'s deliberate rule — hours are a
 * conversion rate for an hours-based assignment, not a statement of part-time
 * availability — and it is the one an editor can silently contradict. A person
 * typing "4 hours a day" and seeing nothing in the over-allocation list would
 * conclude the list was broken. It is pinned here against the engine itself, so
 * the warning the panel shows cannot drift away from what the engine does.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  availabilityOf,
  describeCapacity,
  isConversionOnly,
  parseCapacityDraft,
  type CapacityDraft,
} from "./capacityStep";
import { CapacityStepSchema } from "../../model/resource";

const draft = (over: Partial<CapacityDraft> = {}): CapacityDraft => ({
  from: "",
  percent: "",
  count: "",
  hoursPerDay: "",
  ...over,
});

const step = (over: Record<string, unknown>) => CapacityStepSchema.parse(over);

test("⚠⚠ hours-per-day ALONE does not reduce availability", () => {
  // The trap. 4h/day reads as half-time and is not.
  const s = step({ hoursPerDay: 4 });
  assert.equal(availabilityOf(s), 100);
  assert.equal(isConversionOnly(s), true);
});

test("percent sets availability", () => {
  assert.equal(availabilityOf(step({ percent: 50 })), 50);
  assert.equal(isConversionOnly(step({ percent: 50 })), false);
});

test("count is a multiple of one full-time unit", () => {
  assert.equal(availabilityOf(step({ count: 4 })), 400);
});

test("⚠ percent WINS over count — the engine's precedence, not this file's", () => {
  // Asserted so the editor's copy cannot start claiming the other order.
  assert.equal(availabilityOf(step({ percent: 50, count: 4 })), 50);
});

test("⚠ hours alongside percent still does not disturb it", () => {
  const s = step({ percent: 60, hoursPerDay: 8 });
  assert.equal(availabilityOf(s), 60);
  assert.equal(isConversionOnly(s), false);
});

test("⚠ zero is a real capacity — a demobilised crew, not an empty box", () => {
  const parsed = parseCapacityDraft(draft({ percent: "0" }));
  assert.equal(parsed.ok, true);
  assert.ok(parsed.ok && parsed.step.percent === 0);
  assert.equal(availabilityOf(step({ percent: 0 })), 0);
});

test("⚠ a step stating NOTHING is refused", () => {
  // Storing it would move `capacityAt` off null while saying no more than null,
  // and the panel would show capacity as authored.
  const parsed = parseCapacityDraft(draft());
  assert.equal(parsed.ok, false);
  assert.ok(!parsed.ok && /percent, a count, or hours/.test(parsed.reason));
});

test("non-numbers and negatives are refused, each by name", () => {
  assert.match(
    (parseCapacityDraft(draft({ percent: "half" })) as { reason: string }).reason,
    /Percent/,
  );
  assert.match((parseCapacityDraft(draft({ count: "-1" })) as { reason: string }).reason, /Count/);
  assert.match(
    (parseCapacityDraft(draft({ hoursPerDay: "eight" })) as { reason: string }).reason,
    /Hours/,
  );
});

test("⚠ a blank date means 'from the beginning' — null, never today", () => {
  const parsed = parseCapacityDraft(draft({ percent: "50" }));
  assert.ok(parsed.ok);
  assert.equal(parsed.ok && parsed.step.from, null);
});

test("a given date is carried through, trimmed", () => {
  const parsed = parseCapacityDraft(draft({ percent: "50", from: " 2026-07-01 " }));
  assert.ok(parsed.ok);
  assert.equal(parsed.ok && parsed.step.from, "2026-07-01");
});

test("⚠ unstated fields stay null rather than becoming zero", () => {
  const parsed = parseCapacityDraft(draft({ percent: "50" }));
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  assert.equal(parsed.step.count, null);
  assert.equal(parsed.step.hoursPerDay, null);
});

test("the description names every stated field and when it starts", () => {
  assert.equal(describeCapacity(step({ percent: 50, from: "2026-07-01" })), "50% from 2026-07-01");
  assert.equal(describeCapacity(step({ count: 12 })), "×12 from the beginning");
  assert.equal(describeCapacity(step({ hoursPerDay: 8 })), "8h/day from the beginning");
  assert.equal(
    describeCapacity(step({ percent: 50, count: 2, hoursPerDay: 8, from: "2026-07-01" })),
    "50% · ×2 · 8h/day from 2026-07-01",
  );
});

test("⚠ §7.1's crew that grows in July — the whole point of dating a step", () => {
  // Not a re-test of `capacityAt`; a check that what this editor produces is the
  // shape that rule reads, so an authored profile actually steps.
  const may = parseCapacityDraft(draft({ count: "4" }));
  const july = parseCapacityDraft(draft({ count: "12", from: "2026-07-01" }));
  assert.ok(may.ok && july.ok);
  if (!may.ok || !july.ok) return;
  assert.equal(may.step.from, null);
  assert.equal(july.step.from, "2026-07-01");
  assert.equal(availabilityOf(may.step), 400);
  assert.equal(availabilityOf(july.step), 1200);
});
