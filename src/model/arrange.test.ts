import { test } from "node:test";
import assert from "node:assert/strict";
import { arrange, matchCount, matchesFilter } from "./arrange";
import { createColumn, createRow, createScheduleSheet } from "./factory";
import type { Sheet } from ".";

/**
 *  Phase A            (summary)
 *    Excavate
 *    Blinding
 *  Phase B            (summary)
 *    Pour slab
 */
function fixture(): Sheet {
  const sheet = createScheduleSheet();
  const name = sheet.columns[0].id;
  const dur = sheet.columns.find((c) => c.system === "duration")!.id;
  const a = createRow({ [name]: "Phase A" });
  const ex = createRow({ [name]: "Excavate", [dur]: "5d" }, a.id);
  const bl = createRow({ [name]: "Blinding", [dur]: "2d" }, a.id);
  const b = createRow({ [name]: "Phase B" });
  const pour = createRow({ [name]: "Pour slab", [dur]: "1d" }, b.id);
  return { ...sheet, rows: [a, ex, bl, b, pour] };
}

const names = (sheet: Sheet, rows: ReturnType<typeof arrange>) =>
  rows.map((r) => String(r.row.cells[sheet.columns[0].id] ?? ""));

test("with no filter every row is shown in tree order, with depth", () => {
  const sheet = fixture();
  const rows = arrange(sheet);
  assert.deepEqual(names(sheet, rows), ["Phase A", "Excavate", "Blinding", "Phase B", "Pour slab"]);
  assert.deepEqual(rows.map((r) => r.depth), [0, 1, 1, 0, 1]);
  assert.equal(rows.every((r) => !r.contextOnly), true);
});

test("a filtered match keeps its ancestors, greyed as context", () => {
  // §3.4 — without this the matched subtask floats free of its phase and the
  // WBS code beside it becomes a lie.
  const sheet = fixture();
  const rows = arrange(sheet, { search: "blinding" });
  assert.deepEqual(names(sheet, rows), ["Phase A", "Blinding"]);
  assert.equal(rows[0].contextOnly, true, "the phase is context, not a match");
  assert.equal(rows[1].contextOnly, false);
  assert.equal(matchCount(rows), 1, "and it is not counted as a match");
});

test("the flatten toggle drops the context and lists matches only", () => {
  const sheet = fixture();
  const rows = arrange(sheet, { search: "blinding", flatten: true });
  assert.deepEqual(names(sheet, rows), ["Blinding"]);
  assert.deepEqual(rows.map((r) => r.depth), [0]);
});

test("a parent that matches brings its whole subtree", () => {
  // Not stated by §3.4, which only covers ancestors. Decided here and recorded in
  // the spec: searching a phase name and getting an empty phase back is useless.
  const sheet = fixture();
  const rows = arrange(sheet, { search: "Phase A" });
  assert.deepEqual(names(sheet, rows), ["Phase A", "Excavate", "Blinding"]);
  assert.equal(rows[0].contextOnly, false, "the phase itself matched");
  assert.equal(rows[1].contextOnly, true, "its children are context, so the count stays honest");
  assert.equal(matchCount(rows), 1);
});

test("sorting happens WITHIN each parent and never flattens the tree", () => {
  const sheet = fixture();
  const name = sheet.columns[0].id;
  const rows = arrange(sheet, { sort: [{ columnId: name, dir: "desc" }] });
  // Phases reorder against each other; children reorder inside their own phase.
  // Nothing is promoted, demoted, or pulled out of its parent.
  assert.deepEqual(names(sheet, rows), ["Phase B", "Pour slab", "Phase A", "Excavate", "Blinding"]);
  assert.deepEqual(rows.map((r) => r.depth), [0, 1, 0, 1, 1]);
});

test("sorting is a view property — the sheet's own order is untouched", () => {
  const sheet = fixture();
  const before = sheet.rows.map((r) => r.id);
  arrange(sheet, { sort: [{ columnId: sheet.columns[0].id, dir: "desc" }] });
  assert.deepEqual(sheet.rows.map((r) => r.id), before, "arrange must not mutate");
  // And clearing the sort restores the original order exactly.
  assert.deepEqual(names(sheet, arrange(sheet)), [
    "Phase A",
    "Excavate",
    "Blinding",
    "Phase B",
    "Pour slab",
  ]);
});

test("empties sort last in both directions", () => {
  // A blank is absent, not "smallest". Burying real values under blanks on a
  // descending sort is never what anyone wants.
  const sheet = createScheduleSheet();
  const col = createColumn("Owner", "text");
  const s: Sheet = {
    ...sheet,
    columns: [...sheet.columns, col],
    rows: [
      createRow({ [col.id]: "Zoe" }),
      createRow({}),
      createRow({ [col.id]: "Adam" }),
    ],
  };
  const asc = arrange(s, { sort: [{ columnId: col.id, dir: "asc" }] });
  assert.deepEqual(asc.map((r) => r.row.cells[col.id] ?? ""), ["Adam", "Zoe", ""]);
  const desc = arrange(s, { sort: [{ columnId: col.id, dir: "desc" }] });
  assert.deepEqual(desc.map((r) => r.row.cells[col.id] ?? ""), ["Zoe", "Adam", ""]);
});

test("collapse hides descendants without filtering them out", () => {
  const sheet = fixture();
  const collapsed = new Set([sheet.rows[0].id]);
  const rows = arrange(sheet, { collapsed });
  assert.deepEqual(names(sheet, rows), ["Phase A", "Phase B", "Pour slab"]);
});

test("filter conditions combine with and/or", () => {
  const sheet = fixture();
  const dur = sheet.columns.find((c) => c.system === "duration")!.id;
  const excavate = sheet.rows[1];
  assert.equal(
    matchesFilter(sheet, excavate, {
      filter: { combinator: "and", conditions: [{ columnId: dur, op: "equals", value: "5d" }] },
    }),
    true,
  );
  assert.equal(
    matchesFilter(sheet, excavate, {
      filter: {
        combinator: "and",
        conditions: [
          { columnId: dur, op: "equals", value: "5d" },
          { columnId: dur, op: "equals", value: "2d" },
        ],
      },
    }),
    false,
  );
  assert.equal(
    matchesFilter(sheet, excavate, {
      filter: {
        combinator: "or",
        conditions: [
          { columnId: dur, op: "equals", value: "5d" },
          { columnId: dur, op: "equals", value: "2d" },
        ],
      },
    }),
    true,
  );
});

/**
 * ⛔⛔ **§3.4's FILTER CONDITIONS ARE A SECOND COPY OF §3.5's FORMAT CONDITIONS,
 * AND ONLY ONE COPY WAS ASSERTED AT ITS BOUNDARIES.** `matchesCondition` here and
 * `compare` in `model/formatting.ts` implement the same operator family —
 * `isEmpty`, `isNotEmpty`, `notEquals`, `greaterThan`, `lessThan`, `between` —
 * and the 2026-09-08 sweep found twelve survivors in this one for exactly the
 * reason it found fifteen in the other: the existing fixtures compare `"5d"`
 * against `"5d"`, so no condition is ever asked about a value ON its threshold.
 *
 * ▶▶ **When a rule is implemented twice, both copies need the assertions, and
 * closing one tells you where to look for the other.**
 * ⚠ They are NOT identical: this copy has no `Number.isFinite` guards, so a
 * non-numeric cell falls out as `NaN` comparisons rather than being rejected.
 * The behaviour agrees; the mechanism does not.
 */
test("⚠⚠ §3.4 — every filter condition asserted AT its boundary", () => {
  const base = createScheduleSheet();
  const qty = createColumn("Qty", "number");
  const owner = createColumn("Owner", "text");
  const sheet: Sheet = { ...base, columns: [...base.columns, qty, owner], rows: [] };
  const m = (cell: unknown, op: string, value: unknown, columnId = qty.id) =>
    matchesFilter(sheet, createRow({ [columnId]: cell } as never), {
      filter: { combinator: "and", conditions: [{ columnId, op, value } as never] },
    });

  // Strict on both sides: equal is neither greater nor less.
  assert.equal(m(5, "greaterThan", 5), false, "greaterThan matched an EQUAL value");
  assert.equal(m(6, "greaterThan", 5), true, "the control — greaterThan matches nothing");
  assert.equal(m(5, "lessThan", 5), false, "lessThan matched an EQUAL value");
  assert.equal(m(4, "lessThan", 5), true, "the control — lessThan matches nothing");

  // `between` is INCLUSIVE at BOTH ends, and each end needs its own assertion.
  assert.equal(m(10, "between", [10, 20]), true, "between EXCLUDED its low end");
  assert.equal(m(20, "between", [10, 20]), true, "between EXCLUDED its high end");
  assert.equal(m(9, "between", [10, 20]), false, "between matched BELOW its range");
  assert.equal(m(21, "between", [10, 20]), false, "between matched ABOVE its range");

  // Blank means null or "" and NOTHING else. ⚠ `0` is the case that matters: it
  // is falsy, and a blank test written with `!raw` would hide every zero row.
  for (const blank of [null, ""]) {
    assert.equal(m(blank, "isEmpty", null), true, `${JSON.stringify(blank)} did not read as blank`);
    assert.equal(m(blank, "isNotEmpty", null), false, `${JSON.stringify(blank)} read as non-blank`);
  }
  for (const filled of [0, "x"]) {
    assert.equal(m(filled, "isEmpty", null), false, `${JSON.stringify(filled)} read as BLANK`);
    assert.equal(m(filled, "isNotEmpty", null), true, `${JSON.stringify(filled)} did not read as non-blank`);
  }

  // `notEquals` is the negation of `equals`, and both fold case.
  assert.equal(m("Delayed", "notEquals", "delayed", owner.id), false, "notEquals is case-SENSITIVE");
  assert.equal(m("Delayed", "notEquals", "On track", owner.id), true, "the control — notEquals never matches");
  assert.equal(m("Delayed", "equals", "delayed", owner.id), true, "the control — equals stopped folding case");
});

/**
 * ⛔⛔ **THE FILTER READS A CELL THROUGH ITS OWN COLUMN'S FORMATTER, AND ONLY A
 * COLUMN TYPE THAT FORMATS DIFFERENTLY CAN PROVE IT.** `cellString` looks the
 * column up by id; if it found the wrong one, a text comparison would run
 * against the wrong rendering. ⚠ Most column types render a value the same way
 * the name column does — `5` is `"5"` either way — so almost any fixture leaves
 * the lookup unproven. **A CHECKBOX is the exception: `true` renders as `"✓"`
 * through its own column and as `"true"` through a text one.**
 */
test("⚠⚠ §3.4 — a filter compares a cell as ITS OWN column renders it", () => {
  const base = createScheduleSheet();
  const done = createColumn("Done", "checkbox");
  const sheet: Sheet = { ...base, columns: [...base.columns, done], rows: [] };
  const row = createRow({ [done.id]: true } as never);
  const match = (value: string) =>
    matchesFilter(sheet, row, {
      filter: { combinator: "and", conditions: [{ columnId: done.id, op: "equals", value } as never] },
    });
  assert.equal(match("✓"), true, "a ticked checkbox did not compare as its own column renders it");
  assert.equal(match("true"), false, "the cell was compared as raw text rather than through its column");
});

/**
 * ⚠⚠ **`hasChildren` IS WHAT THE GRID DRAWS A TWISTY FROM**, and nothing asserted
 * it — so a mutant making every row claim children survived. A leaf with a
 * disclosure arrow that opens onto nothing is the kind of defect a screenshot
 * catches and a test should.
 */
test("⚠ hasChildren distinguishes a parent from a leaf", () => {
  const sheet = fixture();
  const rows = arrange(sheet);
  const flags = new Map(rows.map((r) => [String(r.row.cells[sheet.columns[0].id]), r.hasChildren]));
  assert.equal(flags.get("Phase A"), true, "a summary with children reported none");
  assert.equal(flags.get("Excavate"), false, "a LEAF reported that it has children");
  assert.equal(flags.get("Pour slab"), false, "a leaf under Phase B reported that it has children");
});

test("⛔ sort, filter and search read DERIVED values through the reader (found 2026-09-23)", async () => {
  /*
   * The schedule's start, finish and floats live in the schedule result, never in a cell (A5).
   * Before the reader, sorting the demo by Finish, descending, returned it in sheet order, and a
   * date condition matched nothing — both reading empty cells.
   */
  const { demoSheet } = await import("./factory");
  const { makeValueReader } = await import("./formatting");
  const sheet = demoSheet();
  const finish = sheet.columns.find((c) => c.system === "finish")!;
  const name = sheet.columns[0].id;
  // A stand-in schedule result: each row finishes on its own day, in REVERSE sheet order.
  const tasks = new Map(
    sheet.rows.map((r, i) => [r.id, { start: "2026-01-01", finish: `2026-02-${String(20 - i).padStart(2, "0")}`, totalFloat: i, freeFloat: 0, critical: i === 0, percentCompleteDuration: 0 }]),
  );
  const read = makeValueReader(sheet.columns, sheet.rows, { tasks });
  const asc = arrange(sheet, { read, sort: [{ columnId: finish.id, dir: "asc" }], flatten: true });
  // ⚠ Sort works WITHIN a parent (§3.4 keeps the tree): the demo's summary row stays on top and its
  //   children — reversed by their derived finish — follow it.
  const [parent, ...children] = sheet.rows;
  assert.deepEqual(asc.map((a) => a.row.id), [parent.id, ...[...children].reverse().map((r) => r.id)], "sorting by Finish did not use the derived finish");
  // ⚠ The control: without the reader the cells are empty and the order does not move.
  const cellsOnly = arrange(sheet, { sort: [{ columnId: finish.id, dir: "asc" }], flatten: true });
  assert.deepEqual(cellsOnly.map((a) => a.row.id), sheet.rows.map((r) => r.id));

  const early = arrange(sheet, {
    read,
    flatten: true,
    filter: { combinator: "and", conditions: [{ columnId: finish.id, op: "lessThan", value: "2026-02-15" }] },
  });
  assert.equal(early.length, sheet.rows.length - 6, "a date condition compares dates, in order");
  assert.ok(early.every((a) => String(read(a.row.id, finish.id)) < "2026-02-15"));
  const found = arrange(sheet, { read, search: "2026-02-20", flatten: true });
  assert.deepEqual(found.map((a) => a.row.cells[name]), [sheet.rows[0].cells[name]], "search sees derived text too");
});
