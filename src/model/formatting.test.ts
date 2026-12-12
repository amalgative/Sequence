import { test } from "node:test";
import assert from "node:assert/strict";
import {
  OVERRIDE,
  FormatRuleSchema,
  makeValueReader,
  matchCounts,
  resolveFormat,
  ruleMatches,
  type FormatRule,
  type ValueReader,
  shadowedProperties,
  shadowSources,
  rowProvenance,
  UNSCOPED,
  type RowFormat,
} from "./formatting";
import { newId } from "./ids";

function rule(patch: Partial<FormatRule> = {}): FormatRule {
  return FormatRuleSchema.parse({ id: newId("rule"), ...patch });
}

// Real column ids: `FilterConditionSchema` requires them, deliberately — a
// condition naming a column that cannot exist is a rule that can never match.
const COL = {
  status: newId("column"),
  totalFloat: newId("column"),
  critical: newId("column"),
  pct: newId("column"),
  renamed: newId("column"),
  absent: newId("column"),
};

/** Two rows: one delayed and near-critical, one ordinary. */
const values: Record<string, Record<string, unknown>> = {
  r1: { [COL.status]: "Delayed", [COL.totalFloat]: 3, [COL.critical]: false, [COL.pct]: 20 },
  r2: { [COL.status]: "On track", [COL.totalFloat]: 40, [COL.critical]: false, [COL.pct]: 90 },
};
const read: ValueReader = (rowId, columnId) => values[rowId]?.[columnId];

test("⚠ first match wins PER PROPERTY, not per rule (§3.5)", () => {
  // The whole design. Per-RULE resolution would let the narrow dash rule at the
  // top silently cancel the fill rule below it, and the author would see a rule
  // that plainly matches and plainly does nothing.
  const dashOnly = rule({
    condition: { combinator: "and", conditions: [{ columnId: COL.status, op: "equals", value: "Delayed" }] },
    format: { barDash: [4, 2] },
  });
  const fillAndDash = rule({
    condition: { combinator: "and", conditions: [] },
    format: { barFill: "#c0392b", barDash: [9, 9] },
  });

  const { format, sourceByProperty } = resolveFormat([dashOnly, fillAndDash], "r1", read);
  assert.deepEqual(format.barDash, [4, 2], "the earlier rule owns the property it set");
  assert.equal(format.barFill, "#c0392b", "and does NOT block a later rule setting another");
  assert.equal(sourceByProperty.barDash, dashOnly.id);
  assert.equal(sourceByProperty.barFill, fillAndDash.id);
});

test("§3.5's own worked example: near-critical work nothing else flags", () => {
  // `Total Float < 5d AND Critical = false` → amber row. Both operands are
  // DERIVED, which is why the resolver reads through a function rather than
  // from `row.cells` — A5 keeps derived values out of cells entirely.
  const amber = rule({
    condition: {
      combinator: "and",
      conditions: [
        { columnId: COL.totalFloat, op: "lessThan", value: 5 },
        { columnId: COL.critical, op: "equals", value: false },
      ],
    },
    format: { background: "#f5b301" },
  });
  assert.equal(resolveFormat([amber], "r1", read).format.background, "#f5b301");
  assert.equal(resolveFormat([amber], "r2", read).format.background, undefined, "40d float is not near-critical");
});

test("a disabled rule contributes nothing", () => {
  const off = rule({ enabled: false, format: { background: "#fff" } });
  assert.deepEqual(resolveFormat([off], "r1", read).format, {});
});

test("a rule with no conditions matches every row", () => {
  // Deliberate: it is how someone paints a whole sheet, and a rule matching
  // NOTHING would be indistinguishable from a broken one.
  const all = rule({ format: { bold: true } });
  assert.equal(ruleMatches(all, "r1", read), true);
  assert.equal(ruleMatches(all, "r2", read), true);
});

test("or-combined conditions need only one to hold", () => {
  const r = rule({
    condition: {
      combinator: "or",
      conditions: [
        { columnId: COL.status, op: "equals", value: "Delayed" },
        { columnId: COL.status, op: "equals", value: "Blocked" },
      ],
    },
    format: { textColor: "#c00" },
  });
  assert.equal(ruleMatches(r, "r1", read), true);
  assert.equal(ruleMatches(r, "r2", read), false);
});

test("a rule scoped to columns styles those cells only — but still styles the bar", () => {
  // A bar belongs to the row and has no column to be scoped to, so scoping a
  // rule to the Status column must not stop it colouring that row's bar.
  const scoped = rule({
    columnIds: [COL.status],
    format: { background: "#eee", barFill: "#c0392b" },
  });

  const inScope = resolveFormat([scoped], "r1", read, COL.status);
  assert.equal(inScope.format.background, "#eee");

  const outOfScope = resolveFormat([scoped], "r1", read, COL.pct);
  assert.equal(outOfScope.format.background, undefined, "a scoped rule leaked to another column");

  const rowLevel = resolveFormat([scoped], "r1", read);
  assert.equal(rowLevel.format.barFill, "#c0392b", "the bar is the row's, not a column's");
});

test("asking for a cell's format never hands back bar properties", () => {
  const r = rule({ format: { background: "#eee", barFill: "#c0392b" } });
  const cell = resolveFormat([r], "r1", read, COL.status);
  assert.equal(cell.format.background, "#eee");
  assert.equal(cell.format.barFill, undefined);
});

test("order matters, and reordering changes the winner", () => {
  const red = rule({ format: { background: "red" } });
  const blue = rule({ format: { background: "blue" } });
  assert.equal(resolveFormat([red, blue], "r1", read).format.background, "red");
  assert.equal(resolveFormat([blue, red], "r1", read).format.background, "blue");
});

test("live match counts, so a rule that matches nothing says so (§3.5)", () => {
  // Usually a rule whose column was renamed. The count is the only way the
  // author ever finds out.
  const delayed = rule({
    condition: { combinator: "and", conditions: [{ columnId: COL.status, op: "equals", value: "Delayed" }] },
  });
  const never = rule({
    condition: { combinator: "and", conditions: [{ columnId: COL.renamed, op: "equals", value: "x" }] },
  });
  const counts = matchCounts([delayed, never], ["r1", "r2"], read);
  assert.equal(counts.get(delayed.id), 1);
  assert.equal(counts.get(never.id), 0, "a stale rule must read as zero, not as everything");
});

test("comparisons on a missing value do not throw or match wildly", () => {
  const r = rule({
    condition: { combinator: "and", conditions: [{ columnId: COL.absent, op: "greaterThan", value: 5 }] },
  });
  assert.equal(ruleMatches(r, "r1", read), false);
  const empty = rule({
    condition: { combinator: "and", conditions: [{ columnId: COL.absent, op: "isEmpty", value: null }] },
  });
  assert.equal(ruleMatches(empty, "r1", read), true);
});

test("resolving is pure — the rules are not touched", () => {
  const rules = [rule({ format: { bold: true } })];
  const before = JSON.stringify(rules);
  resolveFormat(rules, "r1", read);
  assert.equal(JSON.stringify(rules), before);
});

test("the shared reader resolves derived columns and plain cells alike", () => {
  // ⚠ One implementation, not three. The grid, the Gantt and the plotter each
  // had grown their own copy of this switch — three chances for one surface to
  // colour a row the others do not, which is exactly what §12.7 guards against
  // when it says "the same ordered rule list as §3.5".
  const columns = [
    { id: "col_name", system: null },
    { id: "col_tf", system: "totalFloat" },
    { id: "col_crit", system: "critical" },
  ];
  const rows = [{ id: "r1", cells: { col_name: "Excavate", col_tf: "ignored", col_crit: "ignored" } }];
  const derived = {
    tasks: new Map([
      [
        "r1",
        { start: "2026-01-05", finish: "2026-01-09", totalFloat: 3, freeFloat: 1, critical: false, percentCompleteDuration: 20 },
      ],
    ]),
  };

  const read = makeValueReader(columns, rows, derived);
  assert.equal(read("r1", "col_name"), "Excavate", "a plain cell comes from the row");
  assert.equal(read("r1", "col_tf"), 3, "a derived column comes from the RESULT, not the cell");
  assert.equal(read("r1", "col_crit"), false);

  // With no schedule, derived columns fall back to whatever the cell holds
  // rather than throwing — a sheet with the engine off still formats.
  const noEngine = makeValueReader(columns, rows, null);
  assert.equal(noEngine("r1", "col_tf"), "ignored");
  assert.equal(noEngine("r1", "col_name"), "Excavate");
});

// ---------------------------------------------------------------------------
// §6.2's per-bar override
// ---------------------------------------------------------------------------

test("⚠ an override beats every rule, and says so", () => {
  // §6.2 allows hand-painting ONE bar on condition that it is "flagged as an
  // override". `sourceByProperty` recording OVERRIDE rather than a rule id is
  // that flag: anything asking "why is this bar amber?" gets a straight answer
  // instead of hunting the rule list for a match that does not exist.
  const rules = [
    FormatRuleSchema.parse({
      id: "rul_a",
      name: "Everything red",
      condition: { combinator: "and", conditions: [] },
      format: { barFill: "#ff0000", barShape: "chevron" },
    }),
  ];
  const read = () => null;

  const plain = resolveFormat(rules, "row_1", read);
  assert.equal(plain.format.barFill, "#ff0000", "the control — the rule wins on its own");
  assert.equal(plain.sourceByProperty.barFill, "rul_a");

  const over = resolveFormat(rules, "row_1", read, undefined, { barFill: "#00ff00" });
  assert.equal(over.format.barFill, "#00ff00", "the override did not win");
  assert.equal(over.sourceByProperty.barFill, OVERRIDE, "the override is not flagged");
});

test("⚠ an override is per PROPERTY — it does not freeze the whole bar", () => {
  // Overriding a colour must not silently pin the shape too, or a later rule
  // change would mysteriously stop applying to that one row.
  const rules = [
    FormatRuleSchema.parse({
      id: "rul_a",
      name: "Chevrons",
      condition: { combinator: "and", conditions: [] },
      format: { barFill: "#ff0000", barShape: "chevron" },
    }),
  ];
  const r = resolveFormat(rules, "row_1", () => null, undefined, { barFill: "#00ff00" });
  assert.equal(r.format.barFill, "#00ff00");
  assert.equal(r.format.barShape, "chevron", "the rule's shape was lost");
  assert.equal(r.sourceByProperty.barShape, "rul_a", "and it is still traceable to its rule");
});

test("an override applies with no rules at all", () => {
  const r = resolveFormat([], "row_1", () => null, undefined, { barFill: "#00ff00" });
  assert.equal(r.format.barFill, "#00ff00");
  assert.equal(r.sourceByProperty.barFill, OVERRIDE);
});

test("asking for a CELL's format never returns bar properties, override or not", () => {
  // The same rule the resolver already applies to rules — a bar has no column.
  const r = resolveFormat([], "row_1", () => null, "col_1", { barFill: "#00ff00", bold: true });
  assert.equal(r.format.barFill, undefined);
  assert.equal(r.format.bold, true);
});

// ---------------------------------------------------------------------------
// §3.8 — shadowed properties
// ---------------------------------------------------------------------------

/** ⚠ A real column id — `FilterSchema` validates the prefix, and a fixture
 *  using "status" fails to parse rather than failing an assertion. */
const STATUS_COL = "col_status0000000000000";
const NAME_COL = "col_name000000000000000";
const shadowRowIds = ["r1", "r2", "r3"];
/**
 * The sheet's columns. ⚠ A cell property is only ever resolved WITH a column,
 * so the shadow report needs these to judge one — without them every rule's
 * cell properties would read as dead.
 */
const shadowColumns = [STATUS_COL, NAME_COL];
/** r1 is "Delayed", r2 and r3 are not. */
const shadowRead: ValueReader = (rowId, columnId) =>
  columnId === STATUS_COL ? (rowId === "r1" ? "Delayed" : "On track") : null;

const mkRule = (id: string, format: RowFormat, condition?: unknown): FormatRule =>
  FormatRuleSchema.parse({
    id: `rul_${id.padEnd(16, "0")}`,
    name: id,
    enabled: true,
    columnIds: [],
    condition: condition ?? { combinator: "and", conditions: [] },
    format,
  });

test("§3.8 — a property a later rule can never win is reported", () => {
  // Both rules match every row and both set barFill; the second one's fill is
  // dead, and a list where only the first ever applies should say so.
  const a = mkRule("first", { barFill: "#ff0000" });
  const b = mkRule("second", { barFill: "#00ff00" });
  const shadow = shadowedProperties([a, b], shadowRowIds, shadowRead, shadowColumns);
  assert.equal(shadow.has(a.id), false, "the winner is not shadowed");
  assert.deepEqual([...(shadow.get(b.id) ?? [])], ["barFill"]);
});

test("⚠ a property the later rule DOES win is not reported", () => {
  // The control that stops this being noise: the second rule sets a property the
  // first leaves alone, and §3.5 resolves per property, so it wins.
  const a = mkRule("first", { barFill: "#ff0000" });
  const b = mkRule("second", { barFill: "#00ff00", bold: true });
  const shadow = shadowedProperties([a, b], shadowRowIds, shadowRead, shadowColumns);
  assert.deepEqual([...(shadow.get(b.id) ?? [])], ["barFill"], "only the fill, not the bold");
});

test("⚠ two rules on DIFFERENT rows do not shadow each other", () => {
  // The reason this is computed against the rows rather than the list alone. A
  // static read would call this a conflict, and a warning that cries wolf is
  // one people learn to ignore.
  const delayed = mkRule("delayed", { barFill: "#ff0000" }, {
    combinator: "and",
    conditions: [{ columnId: STATUS_COL, op: "equals", value: "Delayed" }],
  });
  const onTrack = mkRule("ontrack", { barFill: "#00ff00" }, {
    combinator: "and",
    conditions: [{ columnId: STATUS_COL, op: "equals", value: "On track" }],
  });
  const shadow = shadowedProperties([delayed, onTrack], shadowRowIds, shadowRead, shadowColumns);
  assert.equal(shadow.size, 0, "each wins on its own rows");
});

test("⚠ a rule that matches NOTHING is left to the match count", () => {
  // Every property would be 'shadowed' by this measure, which is a second and
  // noisier way of saying what §3.5's live count already says plainly.
  const never = mkRule("never", { barFill: "#ff0000" }, {
    combinator: "and",
    conditions: [{ columnId: STATUS_COL, op: "equals", value: "Nonexistent" }],
  });
  assert.equal(shadowedProperties([never], shadowRowIds, shadowRead, shadowColumns).size, 0);
});

test("a DISABLED rule shadows nothing and is not itself reported", () => {
  const a = FormatRuleSchema.parse({ ...mkRule("off", { barFill: "#ff0000" }), enabled: false });
  const b = mkRule("on", { barFill: "#00ff00" });
  const shadow = shadowedProperties([a, b], shadowRowIds, shadowRead, shadowColumns);
  assert.equal(shadow.size, 0, "the disabled rule contributes nothing, so the second wins");
});

test("⚠ two rules scoped to DIFFERENT columns do not shadow each other", () => {
  // The column dimension of the same "cries wolf" problem the row tests cover.
  // §3.5 scopes a rule "to the whole row or named columns", and `resolveFormat`
  // honours that per CELL — so a Status-column rule and a Name-column rule both
  // paint their own cell and neither is dead.
  const onStatus = FormatRuleSchema.parse({
    ...mkRule("status", { background: "#ff0000" }),
    columnIds: [STATUS_COL],
  });
  const onName = FormatRuleSchema.parse({
    ...mkRule("name", { background: "#00ff00" }),
    columnIds: [NAME_COL],
  });
  const shadow = shadowedProperties([onStatus, onName], shadowRowIds, shadowRead, shadowColumns);
  assert.equal(shadow.size, 0, "each paints its own column");
});

test("a CELL property that can never win is still reported", () => {
  // The control for the fix above. Judging cell properties per column must not
  // become a way of never reporting one: two UNSCOPED rules both setting
  // `background` contend in every column, and the second is genuinely dead.
  const a = mkRule("first", { background: "#ff0000" });
  const b = mkRule("second", { background: "#00ff00" });
  const shadow = shadowedProperties([a, b], shadowRowIds, shadowRead, shadowColumns);
  assert.equal(shadow.has(a.id), false, "the winner is not shadowed");
  assert.deepEqual([...(shadow.get(b.id) ?? [])], ["background"]);
});

test("a rule scoped to a column the sheet does not have is dead, and says so", () => {
  // The other direction: scope is not a blanket excuse. A rule pointing at a
  // deleted column wins nowhere, and §3.8's whole point is that the list says so.
  const orphan = FormatRuleSchema.parse({
    ...mkRule("orphan", { background: "#ff0000" }),
    columnIds: ["col_deleted00000000000"],
  });
  const shadow = shadowedProperties([orphan], shadowRowIds, shadowRead, shadowColumns);
  assert.deepEqual([...(shadow.get(orphan.id) ?? [])], ["background"]);
});

test("§3.8 — the shadow report NAMES the rule that won", () => {
  // "Which rule won, per property... 'Why is this row amber' must have an answer
  // that names a rule." A report that only says "this does nothing" sends the
  // reader hunting through the list for the one that beat it.
  const a = mkRule("first", { barFill: "#ff0000" });
  const b = mkRule("second", { barFill: "#00ff00" });
  const sources = shadowSources([a, b], shadowRowIds, shadowRead, shadowColumns);
  assert.equal(sources.get(b.id)?.get("barFill"), a.id, "named the rule that actually won");
  assert.equal(sources.has(a.id), false, "the winner is not itself reported");
});

test("§3.8 — a §6.2 override is named as the winner, not a rule", () => {
  // An override beats every rule per property, so "why is this bar not amber"
  // has to be able to answer "because someone hand-painted it".
  const a = mkRule("only", { barFill: "#ff0000" });
  const overrides = { r1: { barFill: "#00f" }, r2: { barFill: "#00f" }, r3: { barFill: "#00f" } };
  const sources = shadowSources([a], shadowRowIds, shadowRead, shadowColumns, overrides);
  assert.equal(sources.get(a.id)?.get("barFill"), OVERRIDE);
});

test("⚠ a rule dead for want of a column names UNSCOPED, not an innocent rule", () => {
  // It lost to nobody — it simply never resolves. Naming another rule would send
  // the reader to fix something that is working correctly.
  const orphan = FormatRuleSchema.parse({
    ...mkRule("orphan", { background: "#ff0000" }),
    columnIds: ["col_deleted00000000000"],
  });
  const other = mkRule("other", { background: "#00ff00" });
  const sources = shadowSources([orphan, other], shadowRowIds, shadowRead, shadowColumns);
  assert.equal(sources.get(orphan.id)?.get("background"), UNSCOPED);
});

test("§3.8 — a row's own answer names the rule behind each property", () => {
  // The per-ROW half: "'Why is this row amber' must have an answer that names a
  // rule." `shadowSources` answers "what of mine never lands"; this answers
  // "what am I looking at".
  const a = mkRule("Delayed", { background: "#ff0000" });
  const b = mkRule("Near critical", { barFill: "#00ff00", bold: true });
  const got = rowProvenance([a, b], "r1", shadowRead, shadowColumns);

  const by = (p: string) => got.find((g) => g.property === p);
  assert.equal(by("background")?.source, a.id);
  assert.equal(by("bold")?.source, b.id, "a later rule still owns what nobody claimed");
  assert.equal(by("barFill")?.source, b.id);
});

test("⚠ a bar property's answer carries NO columns; a cell property's does", () => {
  // `columns: null` is not "all columns" — it is "this question has no column".
  // A bar belongs to the row.
  const a = mkRule("only", { barFill: "#ff0000", background: "#00ff00" });
  const got = rowProvenance([a], "r1", shadowRead, shadowColumns);
  assert.equal(got.find((g) => g.property === "barFill")?.columns, null);
  assert.deepEqual(got.find((g) => g.property === "background")?.columns, shadowColumns);
});

test("⚠ a cell property with two column-scoped rules reports BOTH answers", () => {
  // The case that only exists now that §3.5's scoping is authorable. Collapsing
  // this to one winner would be a lie in the exact direction §3.8 warns about.
  const onStatus = FormatRuleSchema.parse({
    ...mkRule("status", { background: "#ff0000" }),
    columnIds: [STATUS_COL],
  });
  const onName = FormatRuleSchema.parse({
    ...mkRule("name", { background: "#00ff00" }),
    columnIds: [NAME_COL],
  });
  const got = rowProvenance([onStatus, onName], "r1", shadowRead, shadowColumns)
    .filter((g) => g.property === "background");

  assert.equal(got.length, 2, "two columns, two different winners, two lines");
  assert.deepEqual(got.find((g) => g.source === onStatus.id)?.columns, [STATUS_COL]);
  assert.deepEqual(got.find((g) => g.source === onName.id)?.columns, [NAME_COL]);
});

test("§3.8 — a hand-painted bar names the OVERRIDE, not a rule", () => {
  const a = mkRule("only", { barFill: "#ff0000" });
  const got = rowProvenance([a], "r1", shadowRead, shadowColumns, { barFill: "#0000ff" });
  const fill = got.find((g) => g.property === "barFill");
  assert.equal(fill?.source, OVERRIDE);
  assert.equal(fill?.value, "#0000ff", "and reports the value actually in force");
});

test("⚠ a row nothing formats reports NOTHING, not thirteen empty slots", () => {
  // A row is not a list of mostly-blank properties. Printing "bar dash — none"
  // twelve times buries the one line the reader came for.
  assert.deepEqual(rowProvenance([], "r1", shadowRead, shadowColumns), []);
  const off = FormatRuleSchema.parse({ ...mkRule("off", { bold: true }), enabled: false });
  assert.deepEqual(rowProvenance([off], "r1", shadowRead, shadowColumns), []);
});

test("⚠ a §6.2 per-bar OVERRIDE shadows the rule it beats", () => {
  // An override wins per property (see `resolveFormat`), so a rule whose fill is
  // overridden on every row it matches is genuinely not doing anything.
  const a = mkRule("only", { barFill: "#ff0000" });
  const overrides = { r1: { barFill: "#0000ff" }, r2: { barFill: "#0000ff" }, r3: { barFill: "#0000ff" } };
  const shadow = shadowedProperties([a], shadowRowIds, shadowRead, shadowColumns, overrides);
  assert.deepEqual([...(shadow.get(a.id) ?? [])], ["barFill"]);
});

/**
 * ⛔⛔ **§3.5's COMPARISON OPERATORS, EACH ON ITS OWN BOUNDARY — AND NOTHING HERE
 * SAT ON ONE.** The existing rules in this file compare `totalFloat` 3 and 40
 * against a threshold of 5, so `greaterThan` and `lessThan` are only ever asked
 * about values FAR from the threshold, `between` is never used at all, and
 * `isEmpty` is only asked about an ABSENT column rather than about a present
 * cell holding `0` or `false`. The 2026-09-08 sweep found fifteen survivors
 * across seven lines of `compare` for exactly that reason.
 *
 * ⚠⚠ These operators decide which bars and cells a programme paints, so an
 * off-by-one at a threshold is a plan that reads wrong rather than one that
 * fails — the failure mode §3.5's ordered list exists to make predictable.
 */
test("⚠⚠ §3.5 — every comparison operator asserted AT its boundary", () => {
  const c = newId("column");
  const at = (v: unknown): ValueReader => (_rowId, columnId) => (columnId === c ? v : undefined);
  const m = (op: string, value: unknown, cell: unknown) =>
    ruleMatches(
      rule({ condition: { combinator: "and", conditions: [{ columnId: c, op, value } as never] } }),
      "r",
      at(cell),
    );

  // `greaterThan` / `lessThan` are STRICT — equal is not greater, nor less.
  assert.equal(m("greaterThan", 5, 5), false, "greaterThan matched an EQUAL value");
  assert.equal(m("greaterThan", 5, 6), true, "the control — greaterThan matches nothing at all");
  assert.equal(m("lessThan", 5, 5), false, "lessThan matched an EQUAL value");
  assert.equal(m("lessThan", 5, 4), true, "the control — lessThan matches nothing at all");

  // ⚠ BOTH sides must be numeric: a text cell must not match a numeric rule, and
  // a text threshold must not match a numeric cell. `Number("abc")` is NaN and
  // every comparison against NaN is false, so only the explicit `isFinite`
  // guards keep these honest — and only one of the two is on each side.
  assert.equal(m("greaterThan", 5, "abc"), false, "a NON-NUMERIC CELL matched a numeric comparison");
  assert.equal(m("greaterThan", "abc", 6), false, "a NON-NUMERIC THRESHOLD matched a numeric comparison");
  assert.equal(m("lessThan", 5, "abc"), false, "a non-numeric cell matched lessThan");

  // `between` is INCLUSIVE at BOTH ends — and each end needs its own assertion,
  // because one inclusive end and one exclusive end passes any test that only
  // checks the middle.
  assert.equal(m("between", [10, 20], 10), true, "between EXCLUDED its low end");
  assert.equal(m("between", [10, 20], 20), true, "between EXCLUDED its high end");
  assert.equal(m("between", [10, 20], 9), false, "between matched BELOW its range");
  assert.equal(m("between", [10, 20], 21), false, "between matched ABOVE its range");
  assert.equal(m("between", [10, 20], "abc"), false, "a non-numeric cell matched between");

  // `isEmpty` / `isNotEmpty` mean null, undefined or "" — and NOTHING else.
  // ⚠ `0` and `false` are the cases that matter: both are falsy, and a blank
  // test written with `!raw` would call a zero-float row blank.
  for (const blank of [null, undefined, ""]) {
    assert.equal(m("isEmpty", null, blank), true, `${JSON.stringify(blank)} did not read as blank`);
    assert.equal(m("isNotEmpty", null, blank), false, `${JSON.stringify(blank)} read as non-blank`);
  }
  for (const filled of [0, false, "x"]) {
    assert.equal(m("isEmpty", null, filled), false, `${JSON.stringify(filled)} read as BLANK`);
    assert.equal(m("isNotEmpty", null, filled), true, `${JSON.stringify(filled)} did not read as non-blank`);
  }

  // `notEquals` is the negation of `equals`, and both fold case.
  assert.equal(m("notEquals", "Delayed", "delayed"), false, "notEquals is case-SENSITIVE — equals folds case, so this must too");
  assert.equal(m("notEquals", "Delayed", "On track"), true, "the control — notEquals never matches");
  assert.equal(m("equals", "Delayed", "delayed"), true, "the control — equals stopped folding case");
});
