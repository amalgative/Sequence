/**
 * THE FILTER OPERATOR ENUM — THREE COPIES, NOTHING HOLDING THEM EQUAL.
 *
 * `model/view.ts`'s `FilterConditionSchema` names nine operators. `conductor/
 * actions.ts`'s `rules.setCondition` HAND-WRITES the same nine as its own
 * `z.enum`, and stores the result through `updateRule(..., { condition } as
 * never)` — a spread merge with NO re-parse, so the schema never sees it again.
 * Two more copies are the `switch` arms in `model/arrange.ts` and
 * `model/formatting.ts`.
 *
 * ⛔⛔ **THE TWO EVALUATORS DISAGREE ABOUT AN UNKNOWN OPERATOR, AND IN OPPOSITE
 * DIRECTIONS.** `arrange`'s default arm returns TRUE (the row is shown);
 * `formatting`'s returns FALSE (the rule does not paint). So an op that reaches
 * storage without both switches knowing it is not merely unhandled — it MEANS
 * two different things depending on which side of the product is asking, and it
 * is stored silently either way. That divergence is asserted below as this
 * file's known negative rather than left as a claim.
 *
 * ⚠ This pins; it does not unify. Ruled 2026-09-10: no product change and no
 * change to the register's surface — the drift is made impossible to land
 * silently, which is the whole of what was asked for. The `as never` stands.
 *
 * ⚠⚠ **THE DETECTOR IS THE DEFAULT ARM ITSELF.** Every case below is chosen so
 * the HANDLED answer is the opposite of what the default arm returns: false for
 * `arrange`, true for `formatting`. An operator that loses its `case` therefore
 * falls through and flips the assertion. Asserting the handled answer directly
 * would pass just as happily on a fall-through whose default happened to agree.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { conductor } from "./conductor/actions";
import { FilterConditionSchema } from "./model/view";
import { matchesFilter } from "./model/arrange";
import { ruleMatches, FormatRuleSchema, type ValueReader, type FormatRule } from "./model/formatting";
import { createScheduleSheet, createRow } from "./model/factory";
import { newId } from "./model/ids";
import type { Filter } from "./model/view";

const OPS = FilterConditionSchema.shape.op.options;

test("⚠⚠ the register's op enum is the SCHEMA's — same members, same order", () => {
  const tool = conductor.manifest().find((t) => t.name === "rules.setCondition");
  assert.ok(tool, "rules.setCondition must be registered — the pin is worthless if the name moved");

  // Read it the way a caller does: the JSON Schema the MCP bridge publishes,
  // not the zod object. That is the artefact an agent builds a request from.
  const schema = tool.inputSchema as {
    properties: { conditions: { items: { properties: { op: { enum: string[] } } } } };
  };
  const registered = schema.properties.conditions.items.properties.op.enum;

  assert.deepEqual(
    registered,
    [...OPS],
    "conductor/actions.ts hand-writes this list; model/view.ts owns it. They have drifted.",
  );
});

/* -- every operator is HANDLED by both evaluators -------------------------- */

const NAME = createScheduleSheet("Pinning").columns[0].id;

/** A case whose HANDLED answer is `false`, so `arrange`'s default arm (true) shows through. */
const ARRANGE_FALSE: Record<string, { text: string; value: unknown }> = {
  equals: { text: "Alpha", value: "Beta" },
  notEquals: { text: "Alpha", value: "Alpha" },
  contains: { text: "Alpha", value: "zzz" },
  notContains: { text: "Alpha", value: "Alpha" },
  isEmpty: { text: "Alpha", value: null },
  isNotEmpty: { text: "", value: null },
  greaterThan: { text: "Alpha", value: 1 },
  lessThan: { text: "Alpha", value: 1 },
  between: { text: "Alpha", value: [1, 2] },
  greaterOrEqual: { text: "Alpha", value: 1 },
  lessOrEqual: { text: "Alpha", value: 1 },
  isBefore: { text: "2026-06-15", value: "2026-06-10" },
  isAfter: { text: "2026-06-05", value: "2026-06-10" },
  isToday: { text: "1999-01-01", value: null },
  isInPast: { text: "2099-01-01", value: null },
  isInFuture: { text: "1999-01-01", value: null },
  isInNextDays: { text: "1999-01-01", value: 7 },
  isInLastDays: { text: "2099-01-01", value: 7 },
  isThisWeek: { text: "1999-01-01", value: null },
};

function arrangeSays(op: string, text: string, value: unknown): boolean {
  const sheet = createScheduleSheet("Pinning");
  const row = createRow({ [sheet.columns[0].id]: text });
  const filter = {
    combinator: "and",
    conditions: [{ columnId: sheet.columns[0].id, op, value }],
  } as unknown as Filter;
  return matchesFilter({ ...sheet, rows: [row] }, row, { filter });
}

/** A case whose HANDLED answer is `true`, so `formatting`'s default arm (false) shows through. */
const FORMAT_TRUE: Record<string, { raw: unknown; value: unknown }> = {
  equals: { raw: "Alpha", value: "Alpha" },
  notEquals: { raw: "Alpha", value: "Beta" },
  contains: { raw: "Alpha", value: "lph" },
  notContains: { raw: "Alpha", value: "zzz" },
  isEmpty: { raw: null, value: null },
  isNotEmpty: { raw: "Alpha", value: null },
  greaterThan: { raw: 5, value: 1 },
  lessThan: { raw: 1, value: 5 },
  between: { raw: 3, value: [1, 5] },
  greaterOrEqual: { raw: 5, value: 5 },
  lessOrEqual: { raw: 5, value: 5 },
  isBefore: { raw: "2026-06-05", value: "2026-06-10" },
  isAfter: { raw: "2026-06-15", value: "2026-06-10" },
  isToday: { raw: "2026-06-10", value: null },
  isInPast: { raw: "2026-06-09", value: null },
  isInFuture: { raw: "2026-06-11", value: null },
  isInNextDays: { raw: "2026-06-15", value: 7 },
  isInLastDays: { raw: "2026-06-05", value: 7 },
  isThisWeek: { raw: "2026-06-12", value: null },
};

function formattingSays(op: string, raw: unknown, value: unknown): boolean {
  const read: ValueReader = () => raw;
  read.todayIso = "2026-06-10";
  // ⚠⚠ The condition is ASSIGNED past the schema rather than parsed with it, and
  // that is not a shortcut — it is the real route. `FormatRuleSchema` DOES refuse
  // an unknown operator, so a parsed fixture could never reach the default arm;
  // `rules.setCondition` reaches storage through `updateRule(id, { condition }
  // as never)`, a spread merge with no re-parse. This fixture is that call.
  const rule = FormatRuleSchema.parse({ id: newId("rule") }) as FormatRule;
  (rule as { condition: unknown }).condition = {
    combinator: "and",
    conditions: [{ columnId: NAME, op, value }],
  };
  return ruleMatches(rule, "r1", read);
}

test("⛔ every operator the schema allows has a `case` in model/arrange.ts", () => {
  for (const op of OPS) {
    const c = ARRANGE_FALSE[op];
    assert.ok(c, `no case written for "${op}" — the schema grew an operator and this file did not`);
    assert.equal(
      arrangeSays(op, c.text, c.value),
      false,
      `"${op}" fell through to arrange's default arm, which SHOWS the row`,
    );
  }
});

test("⛔ every operator the schema allows has a `case` in model/formatting.ts", () => {
  for (const op of OPS) {
    const c = FORMAT_TRUE[op];
    assert.ok(c, `no case written for "${op}" — the schema grew an operator and this file did not`);
    assert.equal(
      formattingSays(op, c.raw, c.value),
      true,
      `"${op}" fell through to formatting's default arm, which does NOT paint`,
    );
  }
});

test("⛔⛔ KNOWN NEGATIVE: an unknown operator reaches both defaults, and they disagree", () => {
  // Without this the two tests above could be passing because the default arms
  // are unreachable, which would make them assertions about nothing. It is also
  // the finding: the same stored condition shows the row and refuses to paint it.
  assert.equal(arrangeSays("notAnOperator", "Alpha", "Alpha"), true, "arrange's default: show the row");
  assert.equal(formattingSays("notAnOperator", "Alpha", "Alpha"), false, "formatting's default: do not paint");
  assert.equal(
    FilterConditionSchema.safeParse({ columnId: NAME, op: "notAnOperator" }).success,
    false,
    "the SCHEMA refuses it — so the only way in is past the schema, which is the hazard",
  );
  assert.equal(
    FormatRuleSchema.safeParse({
      id: newId("rule"),
      condition: { combinator: "and", conditions: [{ columnId: NAME, op: "notAnOperator" }] },
    }).success,
    false,
    "and so does the RULE schema — measured, because it is what makes `updateRule`'s missing re-parse the whole exposure",
  );
});
