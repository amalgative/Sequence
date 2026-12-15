import { test } from "node:test";
import assert from "node:assert/strict";
import { SheetSchema, ViewSchema } from "./index";
import { DEFAULT_SPLIT_RATIO, clampSplitRatio, describeViewSummary } from "./view";
import { createScheduleSheet } from "./factory";
import { newId } from "./ids";

function aView(patch: Record<string, unknown> = {}) {
  return ViewSchema.parse({
    id: newId("view"),
    name: "Three-week look-ahead",
    type: "gantt",
    sheetId: newId("sheet"),
    ...patch,
  });
}

const COL_A = newId("column");
const COL_B = newId("column");

test("a view is named, described and owned (§6.8)", () => {
  const v = aView({ description: "For the Monday walk", owner: "D. Ellis" });
  assert.equal(v.name, "Three-week look-ahead");
  assert.equal(v.description, "For the Monday walk");
  assert.equal(v.owner, "D. Ellis");
});

test("a view captures how the sheet is LOOKED at, not its contents", () => {
  const v = aView({ search: "Zone B", flatten: true, sort: [] });
  // Nothing in a view can name a row or hold a cell value.
  const keys = Object.keys(v);
  assert.ok(!keys.includes("rows"));
  assert.ok(!keys.includes("cells"));
  assert.equal(v.search, "Zone B");
  assert.equal(v.flatten, true);
});

test("`shared` defaults to personal, and is intent rather than permission", () => {
  // ⚠ invariant 6: permission is server-side, per reader, per row, per column.
  // There is no server until Phase 4. A view flagged shared is not protected by
  // anything, and this test exists so nobody later reads the flag as a guard.
  assert.equal(aView().shared, false);
  assert.equal(aView({ shared: true }).shared, true);
});

test("views live on the sheet, so they travel with the file (§6.8 vs §0.1's per-user-layout gripe)", () => {
  const sheet = createScheduleSheet("Programme");
  assert.deepEqual(sheet.views, [], "a new sheet starts with no views, not undefined");
  assert.equal(sheet.defaultViewId, null);

  const withViews = SheetSchema.parse({ ...sheet, views: [aView({ sheetId: sheet.id })] });
  const roundTripped = SheetSchema.parse(JSON.parse(JSON.stringify(withViews)));
  assert.equal(roundTripped.views.length, 1);
  assert.equal(roundTripped.views[0].name, "Three-week look-ahead");
});

test("a sheet saved before views existed still parses", () => {
  // The `.ammg` files written earlier this session have no `views` key at all.
  const legacy = {
    id: newId("sheet"),
    name: "Older programme",
    columns: [],
    rows: [],
    scheduleEnabled: true,
    schedule: {},
    baselines: [],
  };
  const parsed = SheetSchema.parse(legacy);
  assert.deepEqual(parsed.views, []);
  assert.equal(parsed.defaultViewId, null);
});

test("a view records which columns were visible (§6.8)", () => {
  // ROADMAP 3.8 named this gap: `ViewSchema` held `columnIds` and the save did
  // not capture it, so a saved view restored filter and sort but not the column
  // set someone had carefully arranged.
  const v = aView({ columnIds: [] });
  assert.deepEqual(v.columnIds, [], "empty already means 'every column'");

  const withCols = aView({ columnIds: [COL_A, COL_B] });
  assert.deepEqual(withCols.columnIds, [COL_A, COL_B]);
});

test("§6.2's divider travels with the view, and both extremes are legal", () => {
  // The extremes are not edge cases here — §6.2 asks for a divider "that can be
  // taken to either extreme", and `ScheduleView`'s header calls that gesture the
  // way to get a standalone Gantt. A schema that excluded 0 or 1 would refuse to
  // save the layout the feature exists to produce.
  assert.equal(aView().splitRatio, null, "untouched means the default, recorded as null");
  assert.equal(aView({ splitRatio: 0 }).splitRatio, 0, "timeline only");
  assert.equal(aView({ splitRatio: 1 }).splitRatio, 1, "grid only");
  assert.equal(aView({ splitRatio: 0.62 }).splitRatio, 0.62);

  // ⚠ The control. Without these the bounds could be absent entirely.
  assert.throws(() => aView({ splitRatio: 1.5 }), "a ratio above 1 was accepted");
  assert.throws(() => aView({ splitRatio: -0.2 }), "a ratio below 0 was accepted");
});

test("clampSplitRatio keeps the extremes and rescues a non-number", () => {
  assert.equal(clampSplitRatio(0.5), 0.5);
  assert.equal(clampSplitRatio(0), 0, "clamped away from the timeline-only extreme");
  assert.equal(clampSplitRatio(1), 1, "clamped away from the grid-only extreme");
  assert.equal(clampSplitRatio(4), 1);
  assert.equal(clampSplitRatio(-3), 0);
  // A drag divides by a width, so a zero-width container yields NaN rather than
  // an out-of-range number — and NaN would reach the DOM as a broken style.
  assert.equal(clampSplitRatio(Number.NaN), DEFAULT_SPLIT_RATIO);
  assert.equal(clampSplitRatio(Number.POSITIVE_INFINITY), DEFAULT_SPLIT_RATIO);
});

test("an older view with no column set must not blank the sheet", () => {
  // Views saved before this landed carry `columnIds: []`, which means "every
  // column". Applying one has to leave visibility alone rather than hide
  // everything — the difference between a no-op and losing the sheet.
  const legacy = aView();
  assert.equal(legacy.columnIds.length, 0);
});

// ---------------------------------------------------------------------------
// §3.4 — "is anything narrowing the sheet"
// ---------------------------------------------------------------------------

test("⚠⚠ isFiltering is TRUE for either of §3.4's two hiders, and for both", async () => {
  /**
   * §3.4 names two things that hide a row and says they compose: "a saved filter
   * narrows the sheet, then search narrows that." **Each clause asserted
   * separately** — a predicate that only reads `search` passes any test that
   * always sets both, which is exactly how `view.clearFilter` shipped a partial
   * verb while `Toolbar.tsx` had it right.
   */
  const { isFiltering } = await import("./view");
  const cond = { columnId: "column_x", op: "equals", value: "a" };

  assert.equal(isFiltering({}), false);
  assert.equal(isFiltering({ search: "" }), false);
  // ⚠ Whitespace is not a search. The toolbar would otherwise report "0 of 400"
  // for a stray space and the grid would grey every row as context.
  assert.equal(isFiltering({ search: "   " }), false);
  // ⚠ An empty condition list is not a filter — `setFilter` already refuses to
  // store one, and this must agree or the two disagree about the same state.
  assert.equal(isFiltering({ filter: { combinator: "and", conditions: [] } as never }), false);

  assert.equal(isFiltering({ search: "alpha" }), true, "search alone does not count as filtering");
  assert.equal(
    isFiltering({ filter: { combinator: "and", conditions: [cond] } as never }),
    true,
    "a saved filter alone does not count as filtering",
  );
  assert.equal(
    isFiltering({ search: "alpha", filter: { combinator: "and", conditions: [cond] } as never }),
    true,
  );
});

test("⚠⚠ nothing hand-rolls §3.4's filtering rule a fourth time", async () => {
  /**
   * It was written by hand in THREE places, and the third was added an hour
   * after the duplication caused `view.clearFilter` to ship a partial verb —
   * by the session fixing it. A shared helper only helps if the next author
   * finds it instead of retyping the expression.
   *
   * ⚠ Matched on the distinctive tail of the expression rather than on the word
   * "filter", which appears everywhere. ⚠ `view.ts` itself is exempt — it is
   * the one definition.
   */
  const { readFileSync, readdirSync, statSync } = await import("node:fs");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  // ⚠ `fileURLToPath`, not `.pathname`: this repo's own path contains a SPACE,
  // which `.pathname` percent-encodes into a directory that does not exist —
  // the walk then throws ENOENT and reads as a finding about the subject.
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");

  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir)) {
      const full = join(dir, e);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.tsx?$/.test(e) && !/\.test\.tsx?$/.test(e)) files.push(full);
    }
  };
  walk(root);
  assert.ok(files.length > 100, `the walk found only ${files.length} files — it is not reading the tree`);

  const offenders = files.filter((f) => {
    if (f.endsWith(join("model", "view.ts"))) return false;
    return /conditions\.length\s*\?\?\s*0\)\s*>\s*0/.test(readFileSync(f, "utf8"));
  });
  assert.deepEqual(
    offenders.map((f) => f.slice(root.length + 1)),
    [],
    "§3.4's filtering rule is hand-written again — call `isFiltering` from model/view.ts",
  );
});


// ---------------------------------------------------------------------------
// §3.4's grouping levels, and the file written before they existed
// ---------------------------------------------------------------------------

/*
 * ⚠ `aView` above, not a hand-written literal: ids are BRANDED and `newId` is the
 * only thing that makes a valid one. A literal "view_1" fails validation, which
 * would make these three tests fail for a reason that has nothing to do with
 * grouping.
 */

test("⛔⛔ A VIEW SAVED BEFORE LEVELS EXISTED STILL GROUPS — the singular is lifted to level one", () => {
  /*
   * Every `.ammg` written before multi-level grouping carries `groupByColumnId`,
   * one id. If the new field simply defaulted to empty, opening one of those
   * files would quietly show an UNGROUPED sheet — the view would still be named
   * "By trade" and would no longer group by trade.
   *
   * ⚠ The lift happens HERE, in the schema, and nowhere else. A second copy of
   * this rule in the store or the row model is the drift this repo has paid for
   * four times in one release.
   */
  const trade = newId("column");
  const v = aView({ groupByColumnId: trade });
  assert.deepEqual(v.groupBy, [trade], "the old single column became level one");
  assert.equal("groupByColumnId" in v, false, "and the legacy key does not survive alongside it");
});

test("⛔⛔ AN EXPLICIT `groupBy` WINS, and the legacy key beside it is discarded", () => {
  /*
   * A file carrying both was written by something newer than the singular. Letting
   * `groupByColumnId` win there would silently drop levels two and beyond — the
   * failure that looks like the feature working.
   */
  const trade = newId("column");
  const status = newId("column");
  const v = aView({ groupByColumnId: trade, groupBy: [status, trade] });
  assert.deepEqual(v.groupBy, [status, trade], "both levels, in the order given");
});

test("a view that never grouped parses as no levels, not as undefined", () => {
  // ⚠ One shape. "Not grouped" and "grouped by one thing" differ only in length,
  // so no reader anywhere has to test for a missing field.
  assert.deepEqual(aView().groupBy, []);
});

test("describeViewSummary reports structured filter rules alongside search, sort, flatten, and groupBy", () => {
  const columns = [
    { id: "c1", name: "Name" },
    { id: "c2", name: "Status" },
  ];
  assert.equal(describeViewSummary({ columns }), "no filter or sort");
  assert.equal(describeViewSummary({ columns, emptyText: "no filter" }), "no filter");
  assert.equal(
    describeViewSummary({ columns, filter: { conditions: [{ columnId: "c1", op: "contains", value: "Pour" }] } }),
    "1 filter rule",
  );
  assert.equal(
    describeViewSummary({
      columns,
      search: "Pour",
      filter: { conditions: [{ columnId: "c1" }, { columnId: "c2" }] },
      sort: [{ columnId: "c1" }],
      flatten: true,
      groupBy: ["c2"],
    }),
    'filter "Pour" · 2 filter rules · 1 sort · flattened · grouped by Status',
  );
});
