import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { arrange } from "./arrange";
import {
  groupKeyAndAncestors,
  groupKeyOf,
  groupKeyPath,
  groupKeysFor,
  groupRows,
  GROUP_KEY_SEP,
  hiddenByAncestorCollapse,
  hiddenByCollapse,
  isGroupable,
  UNGROUPED,
} from "./group";
import { createColumn, createRow, createScheduleSheet } from "./factory";
import type { Column, Sheet } from ".";

/**
 *  Phase A            (summary)
 *    Excavate         Trade = Groundworks   50%   5d
 *    Blinding         Trade = Concrete      100%  2d
 *  Phase B            (summary)
 *    Pour slab        Trade = Concrete      0%    1d
 *    Snagging         Trade = (empty)       0%    1d
 */
function fixture(): { sheet: Sheet; trade: Column; budget: Column } {
  const base = createScheduleSheet();
  const name = base.columns[0].id;
  const dur = base.columns.find((c) => c.system === "duration")!.id;
  const pct = base.columns.find((c) => c.system === "percentCompleteDuration")!.id;

  // Declared in workflow order, deliberately NOT alphabetical, and with one
  // option ("Fit-out") that no row uses.
  const trade = createColumn("Trade", "dropdown", {
    options: { values: ["Groundworks", "Concrete", "Fit-out"] },
  });
  const budget = createColumn("Budget", "currency");

  const a = createRow({ [name]: "Phase A" });
  const ex = createRow(
    { [name]: "Excavate", [dur]: "5d", [pct]: 0.5, [trade.id]: "Groundworks", [budget.id]: 1000 },
    a.id,
  );
  const bl = createRow(
    { [name]: "Blinding", [dur]: "2d", [pct]: 1, [trade.id]: "Concrete", [budget.id]: 250 },
    a.id,
  );
  const b = createRow({ [name]: "Phase B" });
  const pour = createRow(
    { [name]: "Pour slab", [dur]: "1d", [pct]: 0, [trade.id]: "Concrete", [budget.id]: 500 },
    b.id,
  );
  const snag = createRow({ [name]: "Snagging", [dur]: "1d", [pct]: 0 }, b.id);

  return {
    sheet: {
      ...base,
      columns: [...base.columns, trade, budget],
      rows: [a, ex, bl, b, pour, snag],
    },
    trade,
    budget,
  };
}

/** The plain cell reader — no schedule result, which is what a grouped grid has
 *  before anything is calculated. */
const cellReader = (sheet: Sheet) => (rowId: string, columnId: string) =>
  sheet.rows.find((r) => r.id === rowId)?.cells[columnId] ?? null;

const nameOf = (sheet: Sheet, rowId: string) =>
  String(sheet.rows.find((r) => r.id === rowId)?.cells[sheet.columns[0].id] ?? "");

test("only the four column types §3.4 names are groupable", () => {
  // ⚠ The control: this passes trivially if `isGroupable` just returns true, so
  // assert BOTH directions. Text and currency must be refused — grouping by a
  // free-text column is one group per row, which is a slower ungrouped sheet.
  assert.equal(isGroupable(createColumn("Trade", "dropdown")), true);
  assert.equal(isGroupable(createColumn("Owner", "contact")), true);
  assert.equal(isGroupable(createColumn("Flag", "symbol")), true);
  assert.equal(isGroupable(createColumn("Due", "date")), true);
  assert.equal(isGroupable(createColumn("Notes", "text")), false);
  assert.equal(isGroupable(createColumn("Budget", "currency")), false);
  assert.equal(isGroupable(createColumn("Done", "checkbox")), false);
});

test("declared options keep their authored order, and empty ones do not appear", () => {
  const { sheet, trade } = fixture();
  const keys = groupKeysFor(trade, sheet.rows, cellReader(sheet));
  // "Groundworks" before "Concrete" — the option list is a workflow, not an
  // alphabet. "Fit-out" is declared but unused and must NOT appear (the grid
  // differs from the board here on purpose — see group.ts).
  assert.deepEqual(keys, ["Groundworks", "Concrete", UNGROUPED]);
});

test("a value found in the data but not declared is appended, never dropped", () => {
  // Invariant 8: nothing vanishes silently. An import or a typo puts values in
  // cells that the option list has never heard of.
  const { sheet, trade } = fixture();
  const rogue = createRow({ [trade.id]: "Roofing" });
  // ⚠ The reader resolves against the SHEET, so the rogue row has to be in it —
  // a reader built from the old sheet returns null for it, the row lands in
  // "ungrouped", and the test passes for the wrong reason.
  const withRogue: Sheet = { ...sheet, rows: [...sheet.rows, rogue] };
  const keys = groupKeysFor(trade, withRogue.rows, cellReader(withRogue));
  assert.deepEqual(keys, ["Groundworks", "Concrete", "Roofing", UNGROUPED]);
});

test("grouping REPLACES the hierarchy — every row sits at depth 0", () => {
  // §3.4's actual wording, and the whole design. A row that kept its indent here
  // would read as a child of whatever sorted above it.
  const { sheet, trade } = fixture();
  const arranged = arrange(sheet);
  assert.deepEqual(
    arranged.map((a) => a.depth),
    [0, 1, 1, 0, 1, 1],
    "the ungrouped sheet is a tree — the control for the assertion below",
  );

  const grouped = groupRows({ sheet, rows: arranged, groupBy: [trade], read: cellReader(sheet) });
  assert.deepEqual(grouped.rows.map((a) => a.depth), [0, 0, 0, 0, 0, 0]);
  assert.equal(
    grouped.rows.every((a) => !a.hasChildren),
    true,
    "and no twisties survive, or a summary would still claim children it no longer shows",
  );
});

test("rows land in their group, in group order, and none is lost", () => {
  const { sheet, trade } = fixture();
  const grouped = groupRows({
    sheet,
    rows: arrange(sheet),
    groupBy: [trade],
    read: cellReader(sheet),
  });

  assert.deepEqual(
    grouped.rows.map((a) => nameOf(sheet, a.row.id)),
    ["Excavate", "Blinding", "Pour slab", "Phase A", "Phase B", "Snagging"],
  );
  assert.deepEqual(grouped.keyOf, [
    "Groundworks",
    "Concrete",
    "Concrete",
    UNGROUPED,
    UNGROUPED,
    UNGROUPED,
  ]);
  assert.equal(grouped.rows.length, sheet.rows.length, "every row is still shown somewhere");
});

test("the incoming sort survives inside each group", () => {
  // Sort by name descending, then group: each trade should be in descending name
  // order, not resorted or reset to sheet order.
  const { sheet, trade } = fixture();
  const sort = [{ columnId: sheet.columns[0].id, dir: "desc" as const }];
  const grouped = groupRows({
    sheet,
    rows: arrange(sheet, { sort }),
    groupBy: [trade],
    read: cellReader(sheet),
  });
  const concrete = grouped.rows
    .filter((_, i) => grouped.keyOf[i] === "Concrete")
    .map((a) => nameOf(sheet, a.row.id));
  assert.deepEqual(concrete, ["Pour slab", "Blinding"], "descending, within the group");
});

test("group counts exclude context-only rows, exactly as matchCount does", () => {
  const { sheet, trade } = fixture();
  // Search "Blinding": Phase A comes along as greyed context (§3.4) and must not
  // be counted as a match by the group header either.
  const arranged = arrange(sheet, { search: "Blinding" });
  assert.equal(arranged.length, 2, "the match plus its ancestor");

  const grouped = groupRows({ sheet, rows: arranged, groupBy: [trade], read: cellReader(sheet) });
  const concrete = grouped.headers.find((h) => h.key === "Concrete")!;
  const none = grouped.headers.find((h) => h.key === UNGROUPED)!;
  assert.equal(concrete.count, 1, "Blinding matched");
  assert.equal(none.count, 0, "Phase A is context, not a match — the count stays honest");
  assert.equal(grouped.rows.length, 2, "but it is still SHOWN, or the match loses its context");
});

test("currency sums per group; text and duration are left blank on purpose", () => {
  const { sheet, trade, budget } = fixture();
  const grouped = groupRows({
    sheet,
    rows: arrange(sheet),
    groupBy: [trade],
    read: cellReader(sheet),
  });
  const concrete = grouped.headers.find((h) => h.key === "Concrete")!;
  const dur = sheet.columns.find((c) => c.system === "duration")!;
  assert.equal(concrete.summary[budget.id], "750.00", "Blinding 250 + Pour slab 500");
  assert.equal(
    concrete.summary[sheet.columns[0].id],
    undefined,
    "a text column has no aggregate",
  );
  assert.equal(
    concrete.summary[dur.id],
    undefined,
    "duration is blank ON PURPOSE — a sum would disagree with §4.8's span rollup",
  );
});

test("percent is DURATION-WEIGHTED, not a plain mean (§4.8)", () => {
  // ⚠ The control that matters. Blinding is 2d at 100%, Pour slab 1d at 0%.
  //   plain mean      = (1 + 0) / 2       = 50%
  //   duration-weighted = (1×2 + 0×1) / 3 = 66.7%
  // If the duration cell fails to parse, every weight is dropped and the result
  // silently falls back to the plain mean — which still looks like a plausible
  // number. These two must differ, or the test proves nothing.
  const { sheet, trade } = fixture();
  const pct = sheet.columns.find((c) => c.system === "percentCompleteDuration")!;
  const grouped = groupRows({
    sheet,
    rows: arrange(sheet),
    groupBy: [trade],
    read: cellReader(sheet),
  });
  const concrete = grouped.headers.find((h) => h.key === "Concrete")!;
  assert.notEqual(concrete.summary[pct.id], "50%", "that is the unweighted mean — the trap");
  assert.equal(concrete.summary[pct.id], "66.7%");
});

test("grouping does not mutate the sheet — it is a view property (§3.4)", () => {
  const { sheet, trade } = fixture();
  const before = sheet.rows.map((r) => `${r.id}:${r.parentId}`);
  groupRows({ sheet, rows: arrange(sheet), groupBy: [trade], read: cellReader(sheet) });
  assert.deepEqual(
    sheet.rows.map((r) => `${r.id}:${r.parentId}`),
    before,
    "parentId is untouched, so clearing the group restores the tree exactly",
  );
});

// ---------------------------------------------------------------------------
// SWEEP TWENTY — three survivors in this file, and the first is a FIXTURE fault
// in a test that already asserts the right property.
// ---------------------------------------------------------------------------

test("⛔⛔ declared order wins even when the ROWS arrive in a different order", () => {
  /**
   * ⚠⚠ **The test above already asserts `["Groundworks", "Concrete", UNGROUPED]`
   * and it cannot fail.** `groupKeysFor` builds its keys twice — first from the
   * column's DECLARED options filtered to those in use, then by walking the rows
   * for anything undeclared. Inverting `key === UNGROUPED` empties the first
   * pass, and the second pass silently rebuilds the same list **in row order**.
   * On the shared fixture the rows happen to appear in declared order, so both
   * readings produce an identical array and the mutant survives a passing test.
   *
   * ▶▶ **The fixture is the gap, not the assertion.** Put the rows in the
   * opposite order and the two come apart at once: declared order is the
   * feature — §3.4's dropdown groups read in workflow order, not in whatever
   * order somebody happened to type the rows.
   */
  const { sheet, trade } = fixture();
  const reversed = { ...sheet, rows: [...sheet.rows].reverse() };

  const keys = groupKeysFor(trade, reversed.rows, cellReader(reversed));
  assert.deepEqual(
    keys,
    ["Groundworks", "Concrete", UNGROUPED],
    "the groups came back in ROW order — the declared option order was discarded",
  );

  // ⚠ The control that makes the assertion meaningful: the rows really are in
  // the other order now, so declared order and row order genuinely disagree.
  const rowOrder: string[] = [];
  for (const row of reversed.rows) {
    const k = groupKeyOf(row, trade, cellReader(reversed));
    if (k !== UNGROUPED && !rowOrder.includes(k)) rowOrder.push(k);
  }
  assert.deepEqual(rowOrder, ["Concrete", "Groundworks"], "control: the fixture no longer distinguishes anything");
});

test("⛔⛔ a group whose rows carry NO weight falls back to an unweighted mean, not NaN", () => {
  // ⚠ §4.8's weighted mean divides by the total weight. `totalW > 0` is what
  // stops that being a division by zero; weakened to `>= 0` the group header
  // reads `NaN` — or whatever `formatCell` makes of it — for every group whose
  // rows have no duration to weight by.
  const { sheet, trade } = fixture();
  const pct = sheet.columns.find((c) => c.system === "percentCompleteDuration")!;
  const dur = sheet.columns.find((c) => c.system === "duration")!;

  // Same values, no durations at all.
  const weightless = {
    ...sheet,
    rows: sheet.rows.map((r) => ({ ...r, cells: { ...r.cells, [dur.id]: "" } })),
  };
  const grouped = groupRows({
    sheet: weightless,
    rows: arrange(weightless, {}),
    groupBy: [trade],
    read: cellReader(weightless),
  });

  const concrete = grouped.headers.find((h) => h.key === "Concrete")!;
  const shown = String(concrete.summary[pct.id] ?? "");
  assert.doesNotMatch(shown, /NaN/, "an unweighted group summarised as NaN");
  assert.notEqual(shown, "", "an unweighted group summarised as nothing at all");
});

test("⛔⛔ a date group shows its earliest start — a group WITH dates is not blank", () => {
  // ⚠ `if (vs.length === 0) return ""` is the guard for a group with no dates.
  // Inverted, it returns "" for every group that HAS dates and reaches into an
  // empty array for the ones that do not — so the column is blank exactly where
  // it has something to say.
  const { sheet, trade } = fixture();
  const start = sheet.columns.find((c) => c.system === "start")!;
  const withDates = {
    ...sheet,
    rows: sheet.rows.map((r, i) => ({ ...r, cells: { ...r.cells, [start.id]: `2026-03-${String(10 + i).padStart(2, "0")}` } })),
  };

  const grouped = groupRows({
    sheet: withDates,
    rows: arrange(withDates, {}),
    groupBy: [trade],
    read: cellReader(withDates),
  });
  const concrete = grouped.headers.find((h) => h.key === "Concrete")!;
  const shown = String(concrete.summary[start.id] ?? "");
  assert.notEqual(shown, "", "a group with start dates showed nothing for its start");
  assert.match(shown, /2026/, `the group's start does not look like a date: ${shown}`);
});

// ---------------------------------------------------------------------------
// SWEEP TWENTY-ONE — the date summary's four decisions, and the cell coercion.
// ---------------------------------------------------------------------------

/** A sheet whose rows carry start, finish and deadline dates, one of them blank. */
function datedFixture() {
  const { sheet, trade } = fixture();
  const col = (sys: string) => sheet.columns.find((c) => c.system === sys)!;
  const start = col("start"), finish = col("finish"), deadline = col("deadline");
  /**
   * ⚠⚠ Laid out so each guard below can FAIL, which the first version was not.
   * Rows are: 0 Phase A, 1 Excavate (Groundworks), 2 Blinding (Concrete),
   * 3 Phase B, 4 Pour slab (Concrete), 5 Snagging — 0, 3 and 5 being UNGROUPED.
   *   · CONCRETE gets TWO real dates, so min and max differ and a swapped
   *     ternary is visible. The first version gave it one usable date, where
   *     min === max and the swap changed nothing.
   *   · UNGROUPED gets a BLANK beside two real dates, so a blank that survived
   *     the filter would sort to the front and blank the summary. The first
   *     version put the blank in a group with no other dates, where it could not
   *     be seen.
   * ⚠ And no group's earliest is its first row, so "earliest" cannot be
   * satisfied by accidentally taking the first.
   */
  const rows = sheet.rows.map((r, i) => ({
    ...r,
    cells: {
      ...r.cells,
      [start.id]: ["2026-03-20", "2026-03-10", "2026-03-25", "", "2026-03-15", "2026-03-12"][i] ?? "",
      [finish.id]: ["2026-04-20", "2026-04-10", "2026-04-25", "", "2026-04-12", "2026-04-18"][i] ?? "",
      [deadline.id]: "2026-05-01",
    },
  }));
  return { sheet: { ...sheet, rows }, trade, start, finish, deadline };
}

const summaryOf = (s: Sheet, trade: Column, colId: string) => {
  const grouped = groupRows({ sheet: s, rows: arrange(s, {}), groupBy: [trade], read: cellReader(s) });
  const all = grouped.headers.map((h) => String(h.summary[colId] ?? ""));
  return all.filter((v) => v !== "");
};

test("⛔⛔ a START column summarises to the EARLIEST date and a FINISH to the LATEST", () => {
  // ⚠⚠ `which === "min" ? vs[0] : vs[vs.length - 1]` carries TWO survivors: the
  // ternary can be inverted (min and max swap) and the last index can become
  // `vs.length - 0`, which is `undefined` — so the finish column goes blank while
  // start still looks right. §4.8's "earliest for a start, latest for a finish".
  const { sheet, trade, start, finish } = datedFixture();
  const grouped = groupRows({ sheet, rows: arrange(sheet, {}), groupBy: [trade], read: cellReader(sheet) });

  const concrete = grouped.headers.find((h) => h.key === "Concrete")!;
  // ⚠⚠ The VALUES, not their ordering. Concrete's two rows start 2026-03-25 and
  // 2026-03-15 and finish 2026-04-25 and 2026-04-12, so a swapped ternary still
  // yields a start earlier than the finish — asserting `start < finish` passes
  // under the mutant and proves nothing. The first version of this test did
  // exactly that.
  assert.equal(String(concrete.summary[start.id] ?? ""), "2026-03-15", "the start is not the EARLIEST of the group");
  assert.equal(String(concrete.summary[finish.id] ?? ""), "2026-04-25", "the finish is not the LATEST of the group");
});

test("⛔⛔ a BLANK date is excluded from the min, not sorted to the front of it", () => {
  // `typeof v === "string" && v !== ""`. Weakened to `||`, empty strings survive
  // the filter and sort BEFORE every real date — so every group's start reads as
  // blank while it in fact has dates.
  const { sheet, trade, start } = datedFixture();
  const grouped = groupRows({ sheet, rows: arrange(sheet, {}), groupBy: [trade], read: cellReader(sheet) });

  // ⚠ UNGROUPED is the group carrying the blank, beside 2026-03-20 and
  // 2026-03-12. A blank that survived the filter sorts BEFORE both and takes the
  // minimum, so the header reads as empty while the group plainly has dates.
  const none = grouped.headers.find((h) => h.key === UNGROUPED)!;
  assert.equal(String(none.summary[start.id] ?? ""), "2026-03-12", "a blank date was taken as the group's earliest");

  const shown = summaryOf(sheet, trade, start.id);
  assert.ok(shown.length > 0, "control: some group must summarise a start");
  for (const v of shown) assert.match(v, /2026/, `a group's start summary is not a date: ${JSON.stringify(v)}`);
});

test("⛔⛔ a date column that is neither a start nor a finish stays BLANK", () => {
  // §4.8's stated reason: "the group's Approval date has no single defensible
  // meaning, and picking min because it is easy is how a header starts lying."
  // The `which` ladder ends in `null` for exactly that. Inverting its last term
  // makes nearly every other date column report a max instead.
  const { sheet, trade, deadline } = datedFixture();
  const grouped = groupRows({ sheet, rows: arrange(sheet, {}), groupBy: [trade], read: cellReader(sheet) });
  for (const h of grouped.headers) {
    assert.equal(
      String(h.summary[deadline.id] ?? ""),
      "",
      `the ${h.key} group summarised a Deadline column, which has no defensible group meaning`,
    );
  }
});

test("⛔⛔ a value that is not a cell at all groups as UNGROUPED, not as its shape", () => {
  // `asCell` admits string, number, boolean and array, and returns null for
  // anything else — "reported as empty here rather than crashing the grid".
  // Inverting the boolean test lets objects through, and the grid then groups by
  // whatever `formatCell` makes of one.
  const { sheet, trade } = fixture();
  const rogueReader = (rowId: string, columnId: string) =>
    columnId === trade.id ? ({ unexpected: true } as unknown) : cellReader(sheet)(rowId, columnId);

  const keys = groupKeysFor(trade, sheet.rows, rogueReader);
  assert.deepEqual(keys, [UNGROUPED], `an object was grouped as a value: ${JSON.stringify(keys)}`);
});


// ---------------------------------------------------------------------------
// §3.4's multi-level grouping — levels nest, the hierarchy still does not
// ---------------------------------------------------------------------------

/**
 * The fixture above, plus a second groupable column that CROSSES the trades:
 * every trade holds more than one status, so a level-two split is visible and a
 * test cannot pass by accident on a column that happens to agree with level one.
 *
 *   Excavate   Groundworks · Open      Blinding   Concrete · Done
 *   Pour slab  Concrete    · Open      Snagging   (empty)  · Done
 */
function twoLevelFixture(): { sheet: Sheet; trade: Column; status: Column } {
  const { sheet, trade } = fixture();
  const status = createColumn("Status", "dropdown", { options: { values: ["Open", "Done"] } });
  const rows = sheet.rows.map((r) => {
    const name = String(r.cells[sheet.columns[0].id] ?? "");
    const v = ["Excavate", "Pour slab"].includes(name)
      ? "Open"
      : ["Blinding", "Snagging"].includes(name)
        ? "Done"
        : null;
    return v === null ? r : { ...r, cells: { ...r.cells, [status.id]: v } };
  });
  return { sheet: { ...sheet, columns: [...sheet.columns, status], rows }, trade, status };
}

test("⛔⛔ TWO LEVELS NEST — an inner header per outer group, and rows only under the innermost", () => {
  const { sheet, trade, status } = twoLevelFixture();
  const arranged = arrange(sheet);
  const g = groupRows({ sheet, rows: arranged, groupBy: [trade, status], read: cellReader(sheet) });

  // Outer keys keep the option order (Groundworks before Concrete), and each
  // outer group is followed by its own inner headers — not by a flat second pass.
  assert.deepEqual(
    g.headers.map((h) => `${h.depth}:${h.label}${h.leaf ? "*" : ""}`),
    [
      "0:Groundworks",
      "1:Open*",
      "0:Concrete",
      // ⚠ Open before Done INSIDE Concrete: each level orders by its OWN column's
      // option list, so the inner order is the Status workflow and not the order
      // the rows happened to arrive in.
      "1:Open*",
      "1:Done*",
      "0:(none)",
      "1:Done*",
      // ⚠ The two SUMMARY rows (Phase A, Phase B) have neither column set, so they
      // land in the empty trade AND the empty status — a group of absences, which
      // is what §3.4's "(none)" is for. Dropping them would lose two rows.
      "1:(none)*",
    ],
    "the display order is outer, its inners, next outer",
  );

  /*
   * ⚠⚠ THE CONTROL THAT MATTERS: only LEAF headers own rows. If an intermediate
   * header claimed rows too, `rowModel`'s walk would emit each row twice — once
   * under the trade and once under the status — and the sheet would grow every
   * time somebody added a level.
   */
  assert.deepEqual(
    g.headers.filter((h) => !h.leaf).map((h) => g.keyOf.filter((k) => k === h.key).length),
    [0, 0, 0],
    "an intermediate header owns no rows of its own",
  );
  assert.equal(g.rows.length, arranged.length, "every row is placed exactly once");
});

test("⛔⛔ AN OUTER GROUP COUNTS EVERYTHING BENEATH IT, ACROSS ITS SUBGROUPS", () => {
  const { sheet, trade, status } = twoLevelFixture();
  const g = groupRows({ sheet, rows: arrange(sheet), groupBy: [trade, status], read: cellReader(sheet) });
  const concrete = g.headers.find((h) => h.depth === 0 && h.label === "Concrete")!;
  const inner = g.headers.filter((h) => h.depth === 1 && h.key.startsWith(concrete.key + GROUP_KEY_SEP));

  // Blinding (Done) and Pour slab (Open) — two rows, split one and one.
  assert.equal(concrete.count, 2, "the trade counts both of its rows");
  assert.deepEqual(
    inner.map((h) => h.count).sort(),
    [1, 1],
    "and each status counts one",
  );
  assert.equal(
    inner.reduce((a, h) => a + h.count, 0),
    concrete.count,
    "⚠ the inner counts must sum to the outer one, or one of the two is lying",
  );
});

test("⛔⛔ A COMPOSITE KEY SPLITS BACK INTO ITS LEVELS — including under the EMPTY bucket", () => {
  /*
   * `UNGROUPED` is a NUL followed by "ungrouped", so a NUL separator would split
   * this key three ways and hand the empty trade's children to an ancestor that
   * does not exist. That is why the separator is U+0001 instead.
   */
  const { sheet, trade, status } = twoLevelFixture();
  const g = groupRows({ sheet, rows: arrange(sheet), groupBy: [trade, status], read: cellReader(sheet) });
  const none = g.headers.find((h) => h.depth === 0 && h.label === "(none)")!;
  const under = g.headers.find((h) => h.depth === 1 && h.key.startsWith(none.key + GROUP_KEY_SEP))!;

  assert.equal(none.key, UNGROUPED, "the empty bucket keeps its sentinel at level one");
  assert.deepEqual(groupKeyPath(under.key), [UNGROUPED, "Done"], "and the path reads back as two levels");
  assert.deepEqual(
    groupKeyAndAncestors(under.key),
    [UNGROUPED, under.key],
    "so folding the empty trade is known to cover it",
  );
});

test("⛔⛔ COLLAPSE IS BY ANCESTOR — folding an outer group covers everything under it", () => {
  const { sheet, trade, status } = twoLevelFixture();
  const g = groupRows({ sheet, rows: arrange(sheet), groupBy: [trade, status], read: cellReader(sheet) });
  const concrete = g.headers.find((h) => h.depth === 0 && h.label === "Concrete")!;
  const inner = g.headers.find((h) => h.depth === 1 && h.key.startsWith(concrete.key + GROUP_KEY_SEP))!;
  const elsewhere = g.headers.find((h) => h.depth === 1 && !h.key.startsWith(concrete.key))!;
  const folded = new Set([concrete.key]);

  assert.equal(hiddenByCollapse(inner.key, folded), true, "an inner group inside a folded outer is hidden");
  assert.equal(hiddenByAncestorCollapse(inner.key, folded), true, "and its HEADER is hidden too");
  assert.equal(hiddenByCollapse(elsewhere.key, folded), false, "a group under a different trade is untouched");

  // ⚠ The other direction, which is what makes the header stay put: a group
  // folded by its OWN key keeps drawing its header and hides only what is under it.
  const self = new Set([inner.key]);
  assert.equal(hiddenByCollapse(inner.key, self), true, "its rows go");
  assert.equal(
    hiddenByAncestorCollapse(inner.key, self),
    false,
    "⚠ its own header stays — nothing above it is shut",
  );
});

test("a single level behaves exactly as it did before levels existed", () => {
  // ⚠ The regression control for the whole change: one level must produce keys
  // with no separator in them at all, or every saved view and every collapsed
  // group from a previous build reads as a path it is not.
  const { sheet, trade } = twoLevelFixture();
  const g = groupRows({ sheet, rows: arrange(sheet), groupBy: [trade], read: cellReader(sheet) });
  assert.deepEqual(
    g.headers.map((h) => h.key),
    ["Groundworks", "Concrete", UNGROUPED],
  );
  assert.ok(
    g.headers.every((h) => h.depth === 0 && h.leaf),
    "one level is both outermost and innermost",
  );
  assert.ok(!g.headers.some((h) => h.key.includes(GROUP_KEY_SEP)), "no separator in a one-level key");
});


test("⛔⛔ NO RENDERER PRINTS A COMPOSITE KEY — the Gantt drew a raw separator until somebody LOOKED", () => {
  /*
   * ## What happened
   *
   * `groupLabel(header.key)` was correct while a key WAS a label. The moment
   * levels could nest, the key became a path and that call rendered
   * `Concrete` + U+0001 + `Open` — a tofu box — in the Gantt's group band. The
   * grid had already moved to `header.label`; the Gantt had the same line and
   * nobody had changed it.
   *
   * ⚠⚠ **Every unit test passed, including this file's.** The canvas draws text
   * no assertion can read (`run-sequence`: *"Canvas text is not in innerText"*),
   * and the grid's own path was right. It was found by looking at a screenshot.
   *
   * ⚠ So this test is a SOURCE assertion, which is the only instrument that
   * reaches a canvas. Comments are stripped first — the note above says
   * `groupLabel(header.key)` in prose, and matching my own explanation of a bug
   * as if it were the bug is a mistake this repo has made six times.
   */
  const strip = (src: string) =>
    src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const read = (p: string) =>
    strip(readFileSync(new URL(p, import.meta.url), "utf8"));

  for (const [file, src] of [
    ["GroupHeaderRow.tsx", read("../render/grid/GroupHeaderRow.tsx")],
    ["Gantt.tsx", read("../render/gantt/Gantt.tsx")],
  ] as const) {
    assert.ok(
      !/groupLabel\s*\(/.test(src),
      `${file} must not re-derive a label from a key — the key is a path now`,
    );
    assert.match(src, /header\.label/, `${file} draws the level's own label`);
  }
  assert.ok(!/groupLabel\s*\(/.test(read("../render/grid/Grid.tsx")), "Grid.tsx must not re-derive a label from a key");

  // And the data half: a label is one level's text, never a path.
  const { sheet, trade, status } = twoLevelFixture();
  const g = groupRows({ sheet, rows: arrange(sheet), groupBy: [trade, status], read: cellReader(sheet) });
  assert.ok(g.headers.length > 3, "the control: it really is nested");
  assert.ok(
    g.headers.every((h) => !h.label.includes(GROUP_KEY_SEP)),
    "no label carries the separator",
  );
  assert.ok(
    g.headers.some((h) => h.key.includes(GROUP_KEY_SEP)),
    "⚠ while the KEYS do — or this passes on a fixture with nothing to get wrong",
  );
});
