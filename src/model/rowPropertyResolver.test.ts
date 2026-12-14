/**
 * `rowPropertyResolver` — one row-level property of `resolveFormat`, with the rule list compiled
 * once — and the row model's bar heights it now feeds (`render/rowModel.ts`'s `barFractionReader`).
 *
 * ⚠ The claim is EQUALITY with `resolveFormat(...).format[prop]`, for every property, every row:
 * the shortcut only skips rules that cannot win the property. So the corpus below is built to make
 * the skipped rules matter — a disabled rule, a matching rule that sets something else, a
 * column-scoped rule, overrides that set the property and overrides that set something else.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FORMAT_PROPERTIES, makeValueReader, resolveFormat, rowPropertyResolver, type FormatRule, type RowFormat, type ValueReader } from "./formatting";
import { activeBaseline } from "./baseline";
import { scheduleSheet } from "../engine/bridge";
import { barFractionReader, buildRowModel } from "../render/rowModel";
import { useSheetStore } from "../store/sheetStore";
import { largeSchedule } from "../../test/perf/largeSchedule";
import type { Sheet } from ".";

const FX = largeSchedule({ rows: 3000 });
const RESULT = scheduleSheet(FX.sheet)!;
const NAME = FX.col.name!;
const FLOAT = FX.col.totalFloat!;

const rule = (id: string, condition: FormatRule["condition"], format: RowFormat, extra: Partial<FormatRule> = {}): FormatRule => ({
  id: id as FormatRule["id"],
  name: id,
  enabled: true,
  columnIds: [],
  viewIds: [],
  condition,
  format,
  ...extra,
});
const when = (columnId: string, op: string, value: unknown) =>
  ({ combinator: "and", conditions: [{ columnId, op, value }] }) as FormatRule["condition"];

/** The fixture's own four rules (text colour, background, bold, italic — no height), plus height rules arranged to trip a shortcut. */
const RULES: FormatRule[] = [
  rule("rul_off", when(NAME, "contains", "task"), { barHeight: 3, barLabel: "OFF" }, { enabled: false }),
  // Matches the most rows and sets NOTHING bar-related: must not stop a later rule winning the height.
  rule("rul_bold", when(NAME, "contains", "task"), { bold: true }),
  ...FX.sheet.formatRules,
  rule("rul_tight", when(FLOAT, "lessThan", 3), { barHeight: 1.5, textColor: "#123456" }, { columnIds: [NAME] }),
  rule("rul_one", when(NAME, "contains", "1"), { barHeight: 0.5, barLabel: "ONE", barDash: [2, 2] }),
  rule("rul_all", { combinator: "and", conditions: [] }, { barHeight: 0.75, barOpacity: 0.5 }),
];
const OVERRIDES: Record<string, RowFormat> = {};
FX.sheet.rows.forEach((r, i) => {
  if (i % 13 === 0) OVERRIDES[r.id] = { barHeight: 1.25 };
  else if (i % 13 === 5) OVERRIDES[r.id] = { barFill: "#ff0000" as never, barLabel: "MINE" };
});
const SHEET: Sheet = { ...FX.sheet, formatRules: RULES, barOverrides: OVERRIDES };
const READ = makeValueReader(SHEET.columns, SHEET.rows, RESULT, activeBaseline(SHEET));

test("answer for answer the same as resolveFormat — every property, every row of a 3,000-row programme", () => {
  for (const prop of FORMAT_PROPERTIES) {
    const resolve = rowPropertyResolver(SHEET.formatRules, SHEET.barOverrides, READ, prop);
    for (const r of SHEET.rows) {
      const want = resolveFormat(SHEET.formatRules, r.id, READ, undefined, SHEET.barOverrides[r.id]).format[prop];
      assert.deepEqual(resolve(r.id), want, `${prop} on ${r.id}`);
    }
  }
});

test("the corpus exercises what the shortcut skips — every height source wins somewhere", () => {
  const resolve = rowPropertyResolver(SHEET.formatRules, SHEET.barOverrides, READ, "barHeight");
  const seen = new Set(SHEET.rows.map((r) => resolve(r.id)));
  // 1.25 an override, 1.5 the scoped rule, 0.5 the "1" rule, 0.75 the catch-all; never 3 (disabled).
  assert.deepEqual([...seen].sort(), [0.5, 0.75, 1.25, 1.5]);
});

test("first match wins, an override beats every rule, a disabled rule never wins, no rules is no answer", () => {
  const read: ValueReader = (rowId, columnId) => (columnId === "c" ? rowId : undefined);
  const a = rule("rul_a", when("c", "equals", "x"), { barHeight: 2 });
  const b = rule("rul_b", when("c", "contains", ""), { barHeight: 3 });
  const off = rule("rul_z", when("c", "contains", ""), { barHeight: 9 }, { enabled: false });
  const h = (rules: FormatRule[], overrides: Record<string, RowFormat> = {}) => rowPropertyResolver(rules, overrides, read, "barHeight");
  assert.equal(h([a, b])("x"), 2, "the earlier matching rule");
  assert.equal(h([b, a])("x"), 3, "order decides");
  assert.equal(h([a, b])("y"), 3, "a rule that does not match is passed over");
  assert.equal(h([off, a])("y"), undefined, "a disabled rule never wins");
  assert.equal(h([a, b], { x: { barHeight: 5 } })("x"), 5, "the override first");
  assert.equal(h([a, b], { x: { barFill: "#000" as never } })("x"), 2, "an override that sets something else leaves the rules");
  assert.equal(h([])("x"), undefined);
});

/** A reader that counts its calls. */
function counting(read: ValueReader): { read: ValueReader; calls: () => number } {
  let n = 0;
  const wrapped: ValueReader = (rowId, columnId) => {
    n++;
    return read(rowId, columnId);
  };
  wrapped.typeOf = read.typeOf;
  return { read: wrapped, calls: () => n };
}

/**
 * ⚠⚠ WORK — the row model's bar heights read only the rules that SET a height.
 *
 * Before, every row resolved every rule: on the fixture's own rules (none sets a height) that was
 * every condition of every rule on every row, ~6 reads a row, to answer `undefined`. Deterministic:
 * a count of value-reader calls, not a clock.
 */
test("⚠⚠ WORK — bar heights for every row read nothing when no rule sets a height, and one read a row per height condition", () => {
  const view = useSheetStore.getState().view;
  const plain = counting(makeValueReader(FX.sheet.columns, FX.sheet.rows, RESULT, activeBaseline(FX.sheet)));
  const fractions = barFractionReader(FX.sheet, plain.read);
  buildRowModel({ sheet: FX.sheet, view, read: plain.read, barFractionOf: fractions });
  assert.equal(plain.calls(), 0, `the fixture's rules set no height, yet the row model read ${plain.calls()} values`);

  const tall = rule("rul_tall", when(FLOAT, "lessThan", 3), { barHeight: 1.5 });
  const sheet = { ...FX.sheet, formatRules: [...FX.sheet.formatRules, tall] };
  const one = counting(makeValueReader(sheet.columns, sheet.rows, RESULT, activeBaseline(sheet)));
  buildRowModel({ sheet, view, read: one.read, barFractionOf: barFractionReader(sheet, one.read) });
  assert.ok(one.calls() <= sheet.rows.length, `one height condition read ${one.calls()} values for ${sheet.rows.length} rows`);
});

/**
 * The cache-invalidation risk, for this one: the reader compiles the rule list it is GIVEN, so a
 * rule edit must reach the row model through a reader built from the edited sheet. `ScheduleView`
 * builds it inside the model's memo, keyed on the sheet — pinned below against the source.
 */
test("editing a height rule — its height, its condition, switching it off — moves the row model's row heights", () => {
  const view = useSheetStore.getState().view;
  const tall = rule("rul_tall", when(FLOAT, "lessThan", 3), { barHeight: 1.5 });
  const heights = (rules: FormatRule[]) => {
    const sheet = { ...FX.sheet, formatRules: rules };
    const read = makeValueReader(sheet.columns, sheet.rows, RESULT, activeBaseline(sheet));
    return buildRowModel({ sheet, view, read, barFractionOf: barFractionReader(sheet, read) }).metrics.heights.join(",");
  };
  const base = heights(FX.sheet.formatRules);
  const withRule = heights([...FX.sheet.formatRules, tall]);
  assert.notEqual(withRule, base, "adding a height rule grows rows");
  assert.notEqual(heights([...FX.sheet.formatRules, { ...tall, format: { barHeight: 2 } }]), withRule, "a new height");
  assert.notEqual(heights([...FX.sheet.formatRules, { ...tall, condition: when(FLOAT, "lessThan", 1) }]), withRule, "a new condition");
  assert.equal(heights([...FX.sheet.formatRules, { ...tall, enabled: false }]), base, "switched off, the rows go back");
});

test("ScheduleView builds the bar-height reader INSIDE the row model's memo, keyed on the sheet", () => {
  const src = readFileSync("src/render/ScheduleView.tsx", "utf8");
  const start = src.indexOf("const model = useMemo(");
  assert.ok(start >= 0, "the row model's memo");
  const end = src.indexOf("}, [", start);
  const body = src.slice(start, end);
  assert.match(
    body,
    /barFractionReader\(sheet, read, view\.activeViewId\)/,
    "the reader is built from this render's sheet, reader, and active view",
  );
  const deps = src.slice(end + "}, [".length, src.indexOf("]", end)).split(",").map((s) => s.trim());
  assert.ok(deps.includes("sheet"), `the model memo's dependencies are [${deps.join(", ")}] — without the sheet a rule edit would not reach the row heights`);
});
