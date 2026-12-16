/**
 * The Gantt's bar formats (`barFormats.ts`) — compiled once per rules change, resolved only for the
 * rows a frame asks, memoised per row across changes.
 *
 * ⚠⚠ The claim is that NOTHING the Gantt reads changed: for every row, `formatOf` is the bar
 * properties of `resolveFormat(rules, rowId, read, undefined, override)` — what `Gantt.tsx` resolved
 * for every row until 2026-10-07 — and `labelOf` / `heightOf` are its `barLabel` / `barHeight`. Held
 * on the 10,000-row programme and the worked example, with rules that set bar AND cell properties, a
 * disabled one, a column-scoped one, a percent threshold, an empty condition, overrides of every
 * shape, and split rows (§4.2) a rule reads.
 *
 * ⚠ And that the memo is invalidated by everything it is a function of — the rules, the row's
 * override, the values the rules read (cells AND derived values), a condition column's type — while
 * a one-cell edit re-resolves only that row. Each key's control is in the commit message; every one
 * was proven RED with `tools/mutation-control.mjs`.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BAR_PROPERTIES, BarFormatMemo } from "./barFormats";
import { largeSchedule } from "../../../test/perf/largeSchedule";
import { scheduleSheet } from "../../engine/bridge";
import { makeValueReader, resolveFormat, type FormatRule, type RowFormat, type ValueReader } from "../../model/formatting";
import { activeBaseline } from "../../model/baseline";
import { demoSheet } from "../../model/factory";
import { findSystemColumn, type Sheet } from "../../model";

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
const when = (columnId: string, op: string, value?: unknown) =>
  ({ combinator: "and", conditions: [{ columnId, op, value }] }) as FormatRule["condition"];
const sys = (sheet: Sheet, system: string) => findSystemColumn(sheet.columns, system as never)!.id as string;

/** A rule list built to make every shortcut in `barFormats.ts` matter, over a sheet's own columns. */
function rulesFor(sheet: Sheet, nameCol: string): FormatRule[] {
  return [
    // Disabled, and sets every interesting bar property: must never win.
    rule("rul_off", when(nameCol, "isNotEmpty"), { barFill: "#000000", barHeight: 3, barLabel: "OFF" }, { enabled: false }),
    // Matches the most rows and sets only CELL properties: cannot touch a bar, must not block one.
    rule("rul_text", when(nameCol, "contains", "a"), { bold: true, textColor: "#222222" }),
    ...sheet.formatRules,
    // Bar AND cell properties; column-scoped — the bar is the row's, so the scope does not apply.
    rule("rul_crit", when(sys(sheet, "critical"), "equals", "true"), { barFill: "#c0392b", background: "#ffeeee", barStroke: "#550000" }, { columnIds: [nameCol] }),
    // §4.2's split rows, through the Splits column a rule can read.
    rule("rul_split", when(sys(sheet, "splits"), "isNotEmpty"), { barShape: "chevron", barLabel: "split" } as RowFormat),
    rule("rul_float", when(sys(sheet, "totalFloat"), "lessThan", 5), { barLabel: "near", barDash: [4, 2], barFill: "#e67e22" }),
    // A percent threshold: "50" means 50 %, read through the column's type.
    rule("rul_pct", when(sys(sheet, "percentCompleteDuration"), "greaterThan", "50"), { barOpacity: 0.5, barHeight: 0.6 }),
    rule("rul_one", { combinator: "or", conditions: [{ columnId: nameCol, op: "contains", value: "1" }, { columnId: nameCol, op: "contains", value: "ur" }] } as FormatRule["condition"], { barHeight: 0.8, barMilestoneShape: "circle", barStrokeWidth: 2, barCornerRadius: 4, barProgressColor: "#15803d", barLabelColor: "#ffffff", barShadow: true, barStartCap: "diamond", barEndCap: "flag" } as RowFormat),
    // An empty condition matches every row: the floor every property falls back to.
    rule("rul_all", { combinator: "and", conditions: [] }, { barOpacity: 0.9, barLabel: "all" }),
  ];
}

interface World {
  sheet: Sheet;
  derived: NonNullable<ReturnType<typeof scheduleSheet>>;
  read: ValueReader;
}
function worldOf(sheet: Sheet): World {
  const derived = scheduleSheet(sheet)!;
  return { sheet, derived, read: makeValueReader(sheet.columns, sheet.rows, derived, activeBaseline(sheet)) };
}

/** Overrides of every shape: bar only, bar + cell, cell only (which must leave the bar to the rules). */
function overridesFor(sheet: Sheet): Record<string, RowFormat> {
  const out: Record<string, RowFormat> = {};
  sheet.rows.forEach((r, i) => {
    if (i % 11 === 0) out[r.id] = { barHeight: 1.25, barLabel: "MINE", barCornerRadius: 6 };
    else if (i % 11 === 4) out[r.id] = { barFill: "#00ff00", bold: true, barShadow: true, barStartCap: "triangle" };
    else if (i % 11 === 7) out[r.id] = { textColor: "#0000ff", barProgressColor: "#166534", barLabelColor: "#ffffff", barEndCap: "circle" };
  });
  return out;
}

/** The 10,000-row programme with every 40th leaf split ("2d after 1d"), the rules and overrides above. */
function big(): World {
  const fx = largeSchedule({ rows: 10_000 });
  const splits = sys(fx.sheet, "splits");
  const leaves = new Set(fx.leafIds.filter((_, i) => i % 40 === 0));
  const rows = fx.sheet.rows.map((r) => (leaves.has(r.id) ? { ...r, cells: { ...r.cells, [splits]: "2d after 1d" } } : r)) as Sheet["rows"];
  const base = { ...fx.sheet, rows };
  return worldOf({ ...base, formatRules: rulesFor(base, fx.col.name!), barOverrides: overridesFor(base) });
}
function worked(): World {
  const base = demoSheet() as Sheet;
  const name = base.columns[0]!.id as string;
  const splits = sys(base, "splits");
  const rows = base.rows.map((r, i) => (i % 3 === 1 ? { ...r, cells: { ...r.cells, [splits]: "1d after 1d" } } : r)) as Sheet["rows"];
  const sheet = { ...base, rows };
  return worldOf({ ...sheet, formatRules: rulesFor(sheet, name), barOverrides: overridesFor(sheet) });
}

/** What the Gantt resolved for a row until 2026-10-07, cut to the properties it reads. */
function before(w: World, rowId: string): RowFormat {
  const full = resolveFormat(w.sheet.formatRules, rowId, w.read, undefined, w.sheet.barOverrides[rowId]).format;
  const out: RowFormat = {};
  for (const p of BAR_PROPERTIES) if (full[p] !== undefined) (out as Record<string, unknown>)[p] = full[p];
  return out;
}
const fingerprint = (f: RowFormat) => JSON.stringify(BAR_PROPERTIES.map((p) => f[p] ?? null));

const EVERY_SOURCE = [`barLabel="MINE"`, `barLabel="near"`, `barLabel="split"`, `barLabel="all"`, `barFill="#00ff00"`, `barFill="#c0392b"`, "barHeight=0.6", "barHeight=1.25"];
// The worked example has eight rows: an override, a split and a rule reach every bar property there, not every rule.
for (const [label, make, required] of [["the 10,000-row programme", big, EVERY_SOURCE], ["the worked example", worked, [`barLabel="MINE"`, `barLabel="split"`, `barFill="#00ff00"`]]] as const) {
  test(`byte-identical — every row's bar format, label and height on ${label}`, () => {
    const w = make();
    const frame = new BarFormatMemo().frame(w.sheet.formatRules, w.sheet.barOverrides, w.read);
    const seen = new Map<string, number>();
    let split = 0;
    for (const r of w.sheet.rows) {
      const want = before(w, r.id);
      assert.equal(fingerprint(frame.formatOf(r.id)), fingerprint(want), `formatOf ${r.id}`);
      assert.equal(frame.labelOf(r.id), want.barLabel, `labelOf ${r.id}`);
      assert.equal(frame.heightOf(r.id), want.barHeight, `heightOf ${r.id}`);
      // The draw keeps the full format; a bar's fill is the same OBJECT, not an equal copy.
      for (const p of BAR_PROPERTIES) assert.equal(frame.formatOf(r.id)[p], want[p], `${r.id} ${p}`);
      for (const p of BAR_PROPERTIES) if (want[p] !== undefined) seen.set(`${p}=${JSON.stringify(want[p])}`, 1 + (seen.get(`${p}=${JSON.stringify(want[p])}`) ?? 0));
      if (w.derived.tasks.get(r.id)?.segments?.length) split++;
    }
    // ⚠ The corpus is not vacuous: every bar property resolves somewhere, from more than one source.
    for (const p of BAR_PROPERTIES) assert.ok([...seen.keys()].some((k) => k.startsWith(`${p}=`)), `nothing resolved ${p} on ${label}`);
    for (const v of required) {
      assert.ok(seen.has(v), `no row resolved ${v} on ${label} — the corpus no longer exercises it`);
    }
    assert.ok(!seen.has('barLabel="OFF"') && !seen.has("barHeight=3"), "the disabled rule won somewhere");
    assert.ok(split > 0, `no split rows on ${label}`);
  });
}

/* ── Invalidation: every key, and the reuse it buys ───────────────────────────────────────────── */

/** A small world where a cell edit moves nothing else: trade → bar fill, float → label. */
function small() {
  const fx = largeSchedule({ rows: 300 });
  const trade = fx.col.trade!;
  const rules = [
    rule("rul_mep", when(trade, "equals", "MEP"), { barFill: "#0000ff", barHeight: 0.5 }),
    // 150 days: this fixture's floats run ~120–300, so a long duration edit carries rows across it.
    rule("rul_float", when(fx.col.totalFloat!, "lessThan", 150), { barLabel: "near" }),
  ];
  const sheet: Sheet = { ...fx.sheet, formatRules: rules, barOverrides: {} };
  return { fx, trade, sheet };
}
const check = (w: World, frame: ReturnType<BarFormatMemo["frame"]>) => {
  for (const r of w.sheet.rows) assert.equal(fingerprint(frame.formatOf(r.id)), fingerprint(before(w, r.id)), r.id);
};
const setCell = (sheet: Sheet, rowId: string, columnId: string, value: unknown): Sheet => ({
  ...sheet,
  rows: sheet.rows.map((r) => (r.id === rowId ? { ...r, cells: { ...r.cells, [columnId]: value } } : r)) as Sheet["rows"],
});

test("a cell a rule reads: that row's format moves, every other row is reused — WORK: one resolveFormat", () => {
  const { fx, trade, sheet } = small();
  const memo = new BarFormatMemo();
  const a = worldOf(sheet);
  check(a, memo.frame(a.sheet.formatRules, a.sheet.barOverrides, a.read));
  const target = fx.leafIds.find((id) => sheet.rows.find((r) => r.id === id)!.cells[trade] !== "MEP")!;
  const b = worldOf(setCell(sheet, target, trade, "MEP"));
  const before1 = memo.resolved;
  const frame = memo.frame(b.sheet.formatRules, b.sheet.barOverrides, b.read);
  assert.equal(frame.formatOf(target).barFill, "#0000ff", "the edited row did not pick up its rule");
  check(b, frame);
  // ⚠ The WORK budget: 300 rows asked again after a one-cell edit, ONE resolved.
  assert.equal(memo.resolved - before1, 1, `a one-cell edit re-resolved ${memo.resolved - before1} rows`);
  // And a second ask in the same frame reads nothing at all.
  const reads = memo.keyReads;
  for (const r of b.sheet.rows) frame.formatOf(r.id);
  assert.equal(memo.keyReads, reads, "a second ask in one frame re-read the memo key");
});

test("a DERIVED value a rule reads: a duration edit moves other rows' float, and those rows re-resolve", () => {
  const { fx, sheet } = small();
  const memo = new BarFormatMemo();
  const a = worldOf(sheet);
  check(a, memo.frame(a.sheet.formatRules, a.sheet.barOverrides, a.read));
  // Lengthen leaves until another row's "near" label moves — its CELLS never change.
  let b: World | null = null;
  for (const id of fx.leafIds.slice(0, 60)) {
    const w = worldOf(setCell(sheet, id, fx.col.duration!, "60d"));
    const moved = w.sheet.rows.filter((r) => r.id !== id && before(w, r.id).barLabel !== before(a, r.id).barLabel);
    if (moved.length) {
      b = w;
      break;
    }
  }
  assert.ok(b, "no duration edit moved another row's float label — the test has no case");
  check(b, memo.frame(b.sheet.formatRules, b.sheet.barOverrides, b.read));
});

test("an override: that row's format moves, every other row is reused", () => {
  const { sheet } = small();
  const memo = new BarFormatMemo();
  const a = worldOf({ ...sheet, barOverrides: { [sheet.rows[5]!.id]: { barFill: "#111111" } } });
  check(a, memo.frame(a.sheet.formatRules, a.sheet.barOverrides, a.read));
  const id = sheet.rows[9]!.id;
  // The store's own shape: a new record, the untouched overrides by reference (`setBarOverride`).
  const b: World = { ...a, sheet: { ...a.sheet, barOverrides: { ...a.sheet.barOverrides, [id]: { barFill: "#222222", barHeight: 2 } } } };
  const n = memo.resolved;
  const frame = memo.frame(b.sheet.formatRules, b.sheet.barOverrides, b.read);
  assert.equal(frame.formatOf(id).barFill, "#222222");
  assert.equal(frame.heightOf(id), 2);
  check(b, frame);
  assert.equal(memo.resolved - n, 1, `one override re-resolved ${memo.resolved - n} rows`);
  // Removed again: back to the rules.
  const c: World = { ...a, sheet: { ...a.sheet, barOverrides: { ...a.sheet.barOverrides } } };
  check(c, memo.frame(c.sheet.formatRules, c.sheet.barOverrides, c.read));
});

test("a rule edit: every row answers the new rules", () => {
  const { sheet } = small();
  const memo = new BarFormatMemo();
  const a = worldOf(sheet);
  check(a, memo.frame(a.sheet.formatRules, a.sheet.barOverrides, a.read));
  const edited = sheet.formatRules.map((r, i) => (i === 0 ? { ...r, format: { ...r.format, barFill: "#ff00ff" } } : r));
  const b: World = { ...a, sheet: { ...a.sheet, formatRules: edited } };
  const frame = memo.frame(b.sheet.formatRules, b.sheet.barOverrides, b.read);
  assert.ok(b.sheet.rows.some((r) => frame.formatOf(r.id).barFill === "#ff00ff"), "no row took the edited fill");
  check(b, frame);
});

test("a STALE frame still answers for its own rules — and the newer frame for its own", () => {
  const { sheet } = small();
  const memo = new BarFormatMemo();
  const a = worldOf(sheet);
  const edited = sheet.formatRules.map((r, i) => (i === 0 ? { ...r, format: { ...r.format, barFill: "#ff00ff" } } : r));
  const b: World = { ...a, sheet: { ...a.sheet, formatRules: edited } };
  const oldFrame = memo.frame(a.sheet.formatRules, a.sheet.barOverrides, a.read);
  const newFrame = memo.frame(b.sheet.formatRules, b.sheet.barOverrides, b.read);
  // The old one asks first, so the entries hold ITS answers when the new one asks.
  check(a, oldFrame);
  check(b, newFrame);
  check(a, oldFrame);
});

test("a condition column's TYPE: a percent threshold reads in the column's scale", () => {
  const rows = [{ id: "row_a", cells: { col_score: 0.6 } }];
  const rules = [rule("rul_hi", when("col_score", "greaterThan", "50"), { barFill: "#abcdef" })];
  const asNumber = makeValueReader([{ id: "col_score", type: "number" }], rows, null);
  const asPercent = makeValueReader([{ id: "col_score", type: "percent" }], rows, null);
  const memo = new BarFormatMemo();
  // 0.6 > 50 as a number; 0.6 > 0.5 as a percent — same rules, same values, only the type moved.
  assert.equal(memo.frame(rules, {}, asNumber).formatOf("row_a").barFill, undefined);
  assert.equal(memo.frame(rules, {}, asPercent).formatOf("row_a").barFill, "#abcdef");
  assert.equal(memo.frame(rules, {}, asNumber).formatOf("row_a").barFill, undefined);
});

test("WORK — rules that set no bar property: no resolveFormat and no value read, on 10,000 rows", () => {
  const fx = largeSchedule({ rows: 10_000 });
  const w = worldOf(fx.sheet);
  assert.ok(w.sheet.formatRules.length >= 4, "the fixture's own rules (text colour, background, bold, italic)");
  let reads = 0;
  const counting: ValueReader = Object.assign((rowId: string, columnId: string) => (reads++, w.read(rowId, columnId)), { typeOf: w.read.typeOf });
  const memo = new BarFormatMemo();
  // ⚠ Plus a DISABLED rule that sets every bar property it can: it is not compiled, so not read.
  const off = rule("rul_off", when(fx.col.name!, "isNotEmpty"), { barFill: "#000000", barHeight: 3, barLabel: "OFF" }, { enabled: false });
  const frame = memo.frame([...w.sheet.formatRules, off], w.sheet.barOverrides, counting);
  for (const r of w.sheet.rows) {
    frame.labelOf(r.id);
    frame.heightOf(r.id);
    frame.formatOf(r.id);
  }
  assert.equal(memo.resolved, 0, `${memo.resolved} resolveFormat calls`);
  assert.equal(reads, 0, `${reads} values read`);
});

test("WORK — the label and height passes evaluate only the rules that set them", () => {
  const w = worked();
  let reads = 0;
  const counting: ValueReader = Object.assign((rowId: string, columnId: string) => (reads++, w.read(rowId, columnId)), { typeOf: w.read.typeOf });
  const onlyFill = [rule("rul_fill", when(w.sheet.columns[0]!.id, "isNotEmpty"), { barFill: "#123456" })];
  const frame = new BarFormatMemo().frame(onlyFill, {}, counting);
  for (const r of w.sheet.rows) {
    assert.equal(frame.labelOf(r.id), undefined);
    assert.equal(frame.heightOf(r.id), undefined);
  }
  assert.equal(reads, 0, `the label and height passes read ${reads} values for a rule that sets neither`);
});

test("the Gantt asks the full format only for a PAINTED row, and keys the memo on rules, overrides and reader", () => {
  const src = readFileSync("src/render/gantt/Gantt.tsx", "utf8");
  const draw = src.slice(src.indexOf("rows.forEach((a, i) => {", src.indexOf("// ---- bars ----")));
  const painted = draw.indexOf("if (!seenY(y, y + hOf(i))) return;");
  assert.ok(painted > 0, "the draw's painted-row gate");
  const full = draw.indexOf("barFormats.formatOf(a.row.id)");
  assert.ok(full > painted, "the full format is not resolved after the painted-row gate");
  assert.ok(!draw.slice(0, painted).includes("formatOf"), "the full format is resolved before the painted-row gate — every row again");
  const height = draw.indexOf("barGeometry(y, hOf(i), barFormats.heightOf(a.row.id))");
  assert.ok(height >= 0 && height < painted, "the hit box's height comes from heightOf, for every row");
  const memo = src.slice(src.indexOf("const barFormats = useMemo("), src.indexOf("const bars = useMemo("));
  const deps = memo.slice(memo.lastIndexOf("[") + 1, memo.lastIndexOf("]")).split(",").map((d) => d.trim());
  for (const d of ["sheet.formatRules", "sheet.barOverrides", "readValue"]) assert.ok(deps.includes(d), `the memo's dependencies [${deps.join(", ")}] are missing ${d}`);
  assert.equal((src.match(/resolveFormat\(/g) ?? []).length, 1, "Gantt.tsx resolves a full format somewhere besides the bar menu");
});
