import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { buildRowModel } from "./rowModel";
import { createColumn, createRow, createScheduleSheet } from "../model/factory";
import type { Column, Sheet } from "../model";
import type { ViewState } from "../store/sheetStore";
import { DEFAULT_ROW_HEIGHT } from "./layout";
import { GROUP_KEY_SEP, groupKeyPath } from "../model/group";

function fixture(): { sheet: Sheet; trade: Column } {
  const base = createScheduleSheet();
  const name = base.columns[0].id;
  const trade = createColumn("Trade", "dropdown", {
    options: { values: ["Groundworks", "Concrete"] },
  });
  const a = createRow({ [name]: "Phase A" });
  const ex = createRow({ [name]: "Excavate", [trade.id]: "Groundworks" }, a.id);
  const bl = createRow({ [name]: "Blinding", [trade.id]: "Concrete" }, a.id);
  const b = createRow({ [name]: "Phase B" });
  const pour = createRow({ [name]: "Pour slab", [trade.id]: "Concrete" }, b.id);
  return {
    sheet: { ...base, columns: [...base.columns, trade], rows: [a, ex, bl, b, pour] },
    trade,
  };
}

/**
 * ⚠ The six Gantt fields are here because `ViewState` requires them, not because
 * anything below reads one — this suite is about ROW MODELLING. They had drifted out
 * of the fixture unnoticed while test files were typechecked by nothing.
 */
const baseView: ViewState = {
  search: "",
  sort: [],
  groupBy: [],
  flatten: false,
  frozenColumnCount: 0,
  collapsedGroups: new Set<string>(),
  collapsed: new Set(),
  linkMode: "all",
  criticalOnly: false,
  highlightCritical: false,
  trace: null,
  timescale: null,
  barLabels: { left: null, right: null, inside: null, above: null },
  rowHeight: DEFAULT_ROW_HEIGHT,
  splitRatio: null,
  underlays: [],
  boardWipLimits: {},
  boardFieldColumnIds: [],
  activeViewId: null,
  lookAhead: { offsetWeeks: 0, showing: null },
};

const reader = (sheet: Sheet) => (rowId: string, columnId: string) =>
  sheet.rows.find((r) => r.id === rowId)?.cells[columnId] ?? null;

const nameOf = (sheet: Sheet, rowId: string) =>
  String(sheet.rows.find((r) => r.id === rowId)?.cells[sheet.columns[0].id] ?? "");

test("ungrouped, line indices and row indices are the IDENTITY", () => {
  // ⚠ The property the whole design rests on. Every index calculation in the
  // grid — range selection, the fill handle, copy — is over data rows. As long
  // as this holds ungrouped, none of them changed when grouping arrived.
  const { sheet } = fixture();
  const m = buildRowModel({ sheet, view: baseView, read: reader(sheet) });
  assert.equal(m.lines.length, m.rows.length);
  assert.deepEqual(m.lineOfRow, [0, 1, 2, 3, 4]);
  assert.equal(
    m.lines.every((l, i) => l.kind === "row" && l.rowIndex === i),
    true,
  );
  assert.deepEqual(m.groupBy, []);
});

test("the filter reaches the row model — the Gantt's arrange() never saw one", () => {
  // The regression this module was created for. Before the hoist, `Gantt.tsx`
  // called arrange() without `filter`, so a filtered grid and an unfiltered
  // timeline were drawn against each other, index for index.
  const { sheet } = fixture();
  const unfiltered = buildRowModel({ sheet, view: baseView, read: reader(sheet) });
  assert.equal(unfiltered.rows.length, 5, "the control — nothing is filtered yet");

  const filtered = buildRowModel({
    sheet,
    view: { ...baseView, search: "Blinding" },
    read: reader(sheet),
  });
  assert.deepEqual(
    filtered.rows.map((a) => nameOf(sheet, a.row.id)),
    ["Phase A", "Blinding"],
    "the match with its ancestor as context",
  );
  assert.equal(filtered.matched, 1, "and the count stays honest");
});

test("collapse reaches the row model — it used to be useState inside Grid", () => {
  const { sheet } = fixture();
  const open = buildRowModel({ sheet, view: baseView, read: reader(sheet) });
  assert.equal(open.rows.length, 5, "the control");

  const collapsed = buildRowModel({
    sheet,
    view: { ...baseView, collapsed: new Set([sheet.rows[0].id]) },
    read: reader(sheet),
  });
  assert.deepEqual(
    collapsed.rows.map((a) => nameOf(sheet, a.row.id)),
    ["Phase A", "Phase B", "Pour slab"],
  );
});

test("grouped, headers are lines with no row behind them", () => {
  const { sheet, trade } = fixture();
  const m = buildRowModel({
    sheet,
    view: { ...baseView, groupBy: [trade.id] },
    read: reader(sheet),
  });

  assert.deepEqual(
    m.lines.map((l) => (l.kind === "group" ? `▸ ${l.header.label}` : nameOf(sheet, l.arranged.row.id))),
    ["▸ Groundworks", "Excavate", "▸ Concrete", "Blinding", "Pour slab", "▸ (none)", "Phase A", "Phase B"],
  );
  assert.equal(m.rows.length, 5, "five data rows");
  assert.equal(m.lines.length, 8, "plus three headers");
});

test("lineOfRow maps every data row to the line that draws it", () => {
  // ⚠ Geometry depends on this being exact. An off-by-one here puts the bar one
  // row above its task, which is the original split-view bug wearing a new hat.
  const { sheet, trade } = fixture();
  const m = buildRowModel({
    sheet,
    view: { ...baseView, groupBy: [trade.id] },
    read: reader(sheet),
  });

  assert.equal(m.lineOfRow.length, m.rows.length);
  m.rows.forEach((a, rowIndex) => {
    const line = m.lines[m.lineOfRow[rowIndex]];
    assert.equal(line.kind, "row");
    assert.equal(
      line.kind === "row" ? line.arranged.row.id : null,
      a.row.id,
      `row ${rowIndex} must be drawn by the line lineOfRow points at`,
    );
    assert.equal(line.kind === "row" ? line.rowIndex : -1, rowIndex);
  });
});

/**
 * ⚠ **The direction I got wrong, found by driving the grouped grid.**
 *
 * Three places convert a pointer's `y` into a row via `Math.floor(y / ROW_HEIGHT)`:
 * the grid's fill drag, the Gantt's bar hit-test and the Gantt's link drag. That
 * expression yields a LINE index. Ungrouped, lines and rows are equal, so using
 * one as the other is right by accident — and stays right until a group header
 * exists. Then a fill wrote the wrong extent and a link drag attached a
 * dependency to the wrong task, silently, because both still produced a
 * plausible row.
 */
test("rowOfLine maps a POINTER's line back to a row — the fill and link-drag direction", () => {
  const { sheet, trade } = fixture();
  const m = buildRowModel({
    sheet,
    view: { ...baseView, groupBy: [trade.id] },
    read: reader(sheet),
  });

  assert.equal(m.rowOfLine.length, m.lines.length, "every line resolves to something");

  // Every row line resolves back to its own row — the round trip.
  m.lines.forEach((line, li) => {
    if (line.kind === "row") {
      assert.equal(m.rowOfLine[li], line.rowIndex, `line ${li} did not round-trip`);
    }
  });

  // And a group header resolves to the last row ABOVE it, so dragging over a
  // header does not reach into the next group before the pointer does.
  const headerLines = m.lines.flatMap((l, i) => (l.kind === "group" ? [i] : []));
  assert.equal(headerLines.length, 3);
  assert.equal(m.rowOfLine[headerLines[0]], 0, "the first header has nothing above it");
  for (const li of headerLines.slice(1)) {
    const prev = m.lines[li - 1];
    assert.equal(prev.kind, "row");
    assert.equal(
      m.rowOfLine[li],
      prev.kind === "row" ? prev.rowIndex : -1,
      "a header must resolve to the row immediately above it",
    );
  }

  // ⚠ The control. Ungrouped this whole mapping is the identity, which is why
  // the bug hid — assert that it really is, or the test above proves nothing
  // about what changed.
  const flat = buildRowModel({ sheet, view: baseView, read: reader(sheet) });
  assert.deepEqual(flat.rowOfLine, [0, 1, 2, 3, 4]);
  assert.notDeepEqual(
    m.rowOfLine,
    m.lines.map((_, i) => i),
    "grouped, it must NOT be the identity — that was the bug",
  );
});

test("a column §3.4 does not allow is refused, not grouped by anyway", () => {
  const { sheet } = fixture();
  const m = buildRowModel({
    sheet,
    // The Task name column is free text — grouping by it is one group per row.
    view: { ...baseView, groupBy: [sheet.columns[0].id] },
    read: reader(sheet),
  });
  assert.deepEqual(m.groupBy, []);
  assert.deepEqual(m.lineOfRow, [0, 1, 2, 3, 4], "and the hierarchy is left alone");
});

test("collapse is ignored while grouped, and restored when grouping clears", () => {
  // The hierarchy collapse folds is not on screen while grouped (§3.4). Honouring
  // it would hide rows from a group whose header still counted them.
  const { sheet, trade } = fixture();
  const view: ViewState = { ...baseView, collapsed: new Set([sheet.rows[0].id]) };

  const grouped = buildRowModel({
    sheet,
    view: { ...view, groupBy: [trade.id] },
    read: reader(sheet),
  });
  assert.equal(grouped.rows.length, 5, "every row is placed in a group");

  const ungrouped = buildRowModel({ sheet, view, read: reader(sheet) });
  assert.equal(ungrouped.rows.length, 3, "and the collapse is still there when it matters");
});

test("clearing the group restores the tree exactly (§3.4 — a view property)", () => {
  const { sheet, trade } = fixture();
  const before = buildRowModel({ sheet, view: baseView, read: reader(sheet) });
  buildRowModel({ sheet, view: { ...baseView, groupBy: [trade.id] }, read: reader(sheet) });
  const after = buildRowModel({ sheet, view: baseView, read: reader(sheet) });

  assert.deepEqual(
    after.rows.map((a) => `${nameOf(sheet, a.row.id)}@${a.depth}`),
    before.rows.map((a) => `${nameOf(sheet, a.row.id)}@${a.depth}`),
  );
  assert.deepEqual(after.rows.map((a) => a.depth), [0, 1, 1, 0, 1], "indents and all");
});

/**
 * ⚠ **The control that actually prevents the regression.**
 *
 * Every behavioural test above passes just as happily if `Gantt` goes back to
 * calling `arrange()` itself — they test the module, and the module would still
 * be right. What went wrong before was never a wrong function; it was two
 * callers of a right one. So assert the structure directly.
 *
 * There is no React test harness here (`.test.ts` only, no testing-library), so
 * the source is the only place this is checkable at all.
 */
test("only ScheduleView builds the row model — the panels take it as a prop", () => {
  const callers = ["src/render/grid/Grid.tsx", "src/render/gantt/Gantt.tsx"];
  for (const path of callers) {
    const src = readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
    assert.equal(
      /from\s+["'][^"']*\/arrange["']/.test(src),
      false,
      `${path} must not import arrange() — the row model comes from ScheduleView as a prop, ` +
        `or the two panels drift apart again and bars land beside the wrong tasks`,
    );
  }

  const view = readFileSync(new URL("../../src/render/ScheduleView.tsx", import.meta.url), "utf8");
  assert.equal(view.includes("buildRowModel"), true, "and ScheduleView is where it is built");
});

/**
 * ⚠ **The control for row height, and it has to be structural.**
 *
 * Every behavioural test passes just as happily if ONE panel goes back to a
 * fixed constant — it would still render, just at a different scale from its
 * neighbour, and the split view aligns the two by row index × row height. That
 * is the bug this repo has now had three times (`ScheduleView`'s comment,
 * `rowModel.ts`'s table, `layout.ts`'s note), and it is invisible until far
 * enough down a long programme.
 *
 * There is no React test harness here, so the source is the only place this is
 * checkable at all.
 */
test("neither panel keeps its own row height — both read the one store field", () => {
  const panels = ["src/render/grid/Grid.tsx", "src/render/gantt/gantt.tsx".replace("gantt.tsx", "Gantt.tsx")];
  for (const path of panels) {
    const src = readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

    assert.equal(
      /\bROW_HEIGHT\b/.test(src.replace(/`[^`]*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "")),
      false,
      `${path} still references a ROW_HEIGHT constant in code — row height is adjustable ` +
        `and both panels must read view.rowHeight, or they render at different scales`,
    );
    assert.equal(
      src.includes("s.view.rowHeight"),
      true,
      `${path} does not read view.rowHeight`,
    );
  }
});

// -- 3.4's collapsible groups ------------------------------------------------

/**
 * The failure these guard against is recorded in `ViewState.collapsed`'s own
 * comment: hierarchy collapse once lived in `Grid`'s local state, the Gantt could
 * not see it, and every bar below a folded phase belonged to a different task.
 * A group collapse that filtered `lines` but not `rows` rebuilds that defect from
 * the other end - the Gantt reads `rows`, the grid draws `lines`.
 */
test("collapsing a group removes its rows from BOTH lines and rows", () => {
  const { sheet, trade } = fixture();
  const open = buildRowModel({ sheet, view: { ...baseView, groupBy: [trade.id] }, read: reader(sheet) });
  const shut = buildRowModel({
    sheet,
    view: { ...baseView, groupBy: [trade.id], collapsedGroups: new Set(["Concrete"]) },
    read: reader(sheet),
  });

  assert.equal(open.rows.length, 5);
  assert.equal(shut.rows.length, 3, "Concrete's rows are gone from rows - the Gantt reads this");
  assert.equal(
    shut.lines.filter((l) => l.kind === "row").length,
    3,
    "and from lines - the grid draws this",
  );
});

test("the HEADER stays, and keeps its full count", () => {
  // A collapsed group of two still says two: the count is what the group holds,
  // not what is drawn, and 3.4 already requires an honest count.
  const { sheet, trade } = fixture();
  const shut = buildRowModel({
    sheet,
    view: { ...baseView, groupBy: [trade.id], collapsedGroups: new Set(["Concrete"]) },
    read: reader(sheet),
  });
  const header = shut.lines.find((l) => l.kind === "group" && l.header.label === "Concrete");
  assert.ok(header, "the header vanished with its rows");
  assert.equal(header.kind === "group" && header.header.count, 2);
});

test("lineOfRow and rowOfLine stay exact through a collapse", () => {
  // Geometry depends on these being consistent - an off-by-one puts a bar
  // against the wrong task, which is the whole reason there is one row model.
  const { sheet, trade } = fixture();
  const m = buildRowModel({
    sheet,
    view: { ...baseView, groupBy: [trade.id], collapsedGroups: new Set(["Groundworks"]) },
    read: reader(sheet),
  });
  assert.equal(m.lineOfRow.length, m.rows.length, "every row maps to a line");
  m.lineOfRow.forEach((line, rowIndex) => {
    const l = m.lines[line];
    assert.equal(l.kind, "row", "line " + line + " is not a row");
    assert.equal(l.kind === "row" && l.rowIndex, rowIndex, "lineOfRow disagrees with the line it points at");
  });
});

test("collapsing EVERY group leaves the headers and nothing else", () => {
  const { sheet, trade } = fixture();
  const all = buildRowModel({ sheet, view: { ...baseView, groupBy: [trade.id] }, read: reader(sheet) })
    .lines.filter((l) => l.kind === "group")
    .map((l) => (l.kind === "group" ? l.header.key : ""));
  const m = buildRowModel({
    sheet,
    view: { ...baseView, groupBy: [trade.id], collapsedGroups: new Set(all) },
    read: reader(sheet),
  });
  assert.equal(m.rows.length, 0);
  assert.ok(m.lines.length > 0, "the headers must survive - otherwise there is no way back");
  assert.ok(m.lines.every((l) => l.kind === "group"));
});

test("a collapsed key that matches no group changes nothing", () => {
  const { sheet, trade } = fixture();
  const a = buildRowModel({ sheet, view: { ...baseView, groupBy: [trade.id] }, read: reader(sheet) });
  const b = buildRowModel({
    sheet,
    view: { ...baseView, groupBy: [trade.id], collapsedGroups: new Set(["Nonexistent"]) },
    read: reader(sheet),
  });
  assert.equal(b.rows.length, a.rows.length);
});

test("collapsedGroups is IGNORED when not grouping - there are no groups to fold", () => {
  const { sheet } = fixture();
  const m = buildRowModel({
    sheet,
    view: { ...baseView, collapsedGroups: new Set(["Concrete"]) },
    read: reader(sheet),
  });
  assert.deepEqual(m.groupBy, []);
  assert.ok(m.rows.length > 0, "an ungrouped sheet lost rows to a group collapse");
});

/**
 * §12.7's header band, guarded the same way and for the same reason.
 *
 * The band is the second piece of geometry both panels must agree on, and it
 * fails identically when they do not: the grid's first row and the Gantt's first
 * bar start at different heights and every bar labels the wrong task. It is
 * worse than the row height in one respect — neither panel can even compute it
 * alone. The grid cannot see the timescale's minimum and the Gantt cannot see
 * the columns' angles, so a panel that tried would be guessing.
 *
 * ⚠ A source check, for the reason above: every behavioural test on
 * `screenHeaderHeight` passes just as happily if a panel calls it itself.
 */
test("only ScheduleView sizes the header band — the panels take it as a prop", () => {
  for (const path of ["src/render/grid/Grid.tsx", "src/render/gantt/Gantt.tsx"]) {
    const src = readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
    /**
     * ⚠ The IMPORT, not the bare name. A first version grepped
     * `/screenHeaderHeight/` and failed on the doc comment in `Grid.tsx` that
     * points readers AT it — the same trap as an `evidence` grep matching the
     * prose that explains the gap. Both panels legitimately import
     * `HEADER_HEIGHT` from this module, so the named specifier is the thing to
     * look for.
     */
    assert.equal(
      /import\s*\{[^}]*\bscreenHeaderHeight\b[^}]*\}/.test(src),
      false,
      `${path} must not size the header band — it comes from ScheduleView as a prop, or the ` +
        `two panels start their first row at different heights`,
    );
    // ⚠ And it must actually TAKE one. A panel that dropped the prop would fall
    // back to its own `HEADER_HEIGHT` default and stay 40px tall while its
    // neighbour grew — silently, with no error and a green suite.
    assert.ok(
      /headerHeight\??:\s*number/.test(src),
      `${path} no longer accepts a headerHeight prop, so the band cannot reach it`,
    );
  }

  const view = readFileSync(new URL("../../src/render/ScheduleView.tsx", import.meta.url), "utf8");
  assert.ok(
    /screenHeaderHeight\(/.test(view),
    "ScheduleView must size the band, or nothing does and both panels sit at their default",
  );
  // ⚠ Both, not one. Handing it to the grid alone is precisely the misalignment.
  const handed = view.match(/headerHeight=\{headerHeight\}/g) ?? [];
  assert.equal(
    handed.length,
    2,
    `the band reaches ${handed.length} panel(s), not both — the one left out keeps its own default`,
  );
});


/**
 * ⚠⚠ The band must ship measured by the BROWSER, not by the estimator.
 *
 * `screenHeaderHeight` takes the measurer as a parameter with a pure default, so
 * a caller that simply forgets it gets a plausible band sized by numbers that
 * are 21% wrong for one header and 17% wrong the other way for another — and
 * nothing errors, nothing looks broken, and every test above still passes
 * because they all use the default deliberately. The only place this is
 * checkable is the call site.
 */
test("the app measures the header band with real metrics, not the estimator", () => {
  const view = readFileSync(new URL("../../src/render/ScheduleView.tsx", import.meta.url), "utf8");
  assert.match(
    view,
    /screenHeaderHeight\(\s*sheet\.columns\s*,\s*measureScreenText\s*\)/,
    "ScheduleView sizes the band without passing measureScreenText — it would ship the estimator's numbers",
  );

  const grid = readFileSync(new URL("../../src/render/grid/Grid.tsx", import.meta.url), "utf8");
  assert.match(
    grid,
    /import\s*\{[^}]*\bmeasureScreenText\b[^}]*\}/,
    "Grid places rotated headers without the real measurer, so the placement and the band disagree",
  );
  // ⚠ And not the estimator alongside it: two measures in one surface is how the
  // band and the text that goes in it end up answering differently.
  assert.equal(
    /import\s*\{[^}]*\bestimateTextWidth\b[^}]*\}/.test(grid),
    false,
    "Grid still imports estimateTextWidth — the band and the placement would use different metrics",
  );
});

/**
 * §12.7's typeface must actually REACH the app — the "no caller" failure.
 *
 * ⚠⚠ This repo's signature defect is a capability implemented and wired to
 * nothing: `bar.fill` declared and read by nothing for weeks, `timescale.bands`
 * drawn and never written, §12.7's four header fields readable and unauthorable.
 * `fontLibrary.ts` is one dispatch away from being the next one — every test on
 * it passes whether or not a single caller exists.
 *
 * ⚠ A source check because there is no React harness, and because the failure is
 * a MISSING call: nothing throws, nothing renders wrong, and every plot still
 * comes out — in the shipped face, exactly as before, which is precisely what it
 * looked like when the family was ignored.
 */
test("the app plots through the font LIBRARY, not a single face set", () => {
  const readSurface = (rel: string): string => {
    const target = new URL(`../../${rel}`, import.meta.url);
    return rel.endsWith("/")
      ? readdirSync(target)
          .filter((f) => f.endsWith(".ts"))
          .map((f) => readFileSync(new URL(f, target), "utf8"))
          .join("\n")
      : readFileSync(target, "utf8");
  };
  for (const path of ["src/conductor/actions/", "src/ui/OutputPreview.tsx"]) {
    const src = readSurface(path);
    assert.match(
      src,
      /pagesToPdf\([^)]*\{\s*library:/,
      `${path} still exports a PDF without the font library — the template's family would be ignored`,
    );
    // ⚠ And the measure must use the same family, or text is FITTED in one face
    // and DRAWN in another; `plot.ts` measures once for both the SVG and the PDF.
    assert.match(
      src,
      /faceMeasurer\(template\.type\.family\)/,
      `${path} measures without the template's family, so a brand typeface truncates at the shipped face's metrics`,
    );
  }
});


/**
 * A sheet with TWO groupable columns that cross each other, for §3.4's levels.
 * ⚠ Crossing matters: if every trade held one status, a nested model and a flat
 * one would draw the same thing and the tests below would pass either way.
 */
function nestedSheet() {
  const base = createScheduleSheet();
  const name = base.columns[0].id;
  const trade = createColumn("Trade", "dropdown", { options: { values: ["Groundworks", "Concrete"] } });
  const status = createColumn("Status", "dropdown", { options: { values: ["Open", "Done"] } });
  const rows = [
    createRow({ [name]: "A", [trade.id]: "Groundworks", [status.id]: "Open" }),
    createRow({ [name]: "B", [trade.id]: "Groundworks", [status.id]: "Done" }),
    createRow({ [name]: "C", [trade.id]: "Concrete", [status.id]: "Open" }),
    createRow({ [name]: "D", [trade.id]: "Concrete", [status.id]: "Done" }),
  ];
  return {
    sheet: { ...base, columns: [...base.columns, trade, status], rows },
    trade: trade.id,
    status: status.id,
  };
}


// ---------------------------------------------------------------------------
// §3.4's nested grouping, folded
// ---------------------------------------------------------------------------

test("⛔⛔ FOLDING AN OUTER GROUP TAKES ITS INNER HEADERS WITH IT, NOT JUST ITS ROWS", () => {
  /*
   * The half-done version of this is worse than none: drop the ROWS by their leaf
   * key and an inner header keeps drawing under a trade that is shut, captioning
   * a count of rows nobody can see. `rowModel` checks ANCESTORS for both.
   */
  const { sheet, trade, status } = nestedSheet();
  const read = reader(sheet);
  const open = buildRowModel({ sheet, view: { ...baseView, groupBy: [trade, status] }, read });

  const outer = open.lines.filter((l) => l.kind === "group" && l.header.depth === 0);
  const inner = open.lines.filter((l) => l.kind === "group" && l.header.depth === 1);
  assert.ok(outer.length >= 2 && inner.length >= 3, "the control: it is nested before anything is folded");

  const target = outer[0].kind === "group" ? outer[0].header : null;
  assert.ok(target, "an outer header to fold");

  const shut = buildRowModel({
    sheet,
    view: { ...baseView, groupBy: [trade, status], collapsedGroups: new Set([target!.key]) },
    read,
  });

  const stillThere = shut.lines.filter(
    (l) => l.kind === "group" && l.header.key.startsWith(target!.key + GROUP_KEY_SEP),
  );
  assert.equal(stillThere.length, 0, "⛔ no inner header survives inside a folded outer group");
  assert.equal(
    shut.lines.some((l) => l.kind === "group" && l.header.key === target!.key),
    true,
    "⚠ the folded group's OWN header stays — that is what you click to open it",
  );
  assert.equal(
    shut.rows.length,
    open.rows.length - target!.count,
    "exactly the folded group's rows left the model",
  );
});

test("⛔⛔ FOLDING AN INNER GROUP LEAVES ITS SIBLINGS AND ITS PARENT ALONE", () => {
  const { sheet, trade, status } = nestedSheet();
  const read = reader(sheet);
  const open = buildRowModel({ sheet, view: { ...baseView, groupBy: [trade, status] }, read });
  const inner = open.lines.flatMap((l) => (l.kind === "group" && l.header.depth === 1 ? [l.header] : []));
  const parentKey = groupKeyPath(inner[0].key)[0];
  const sibling = inner.find((h) => h.key !== inner[0].key && h.key.startsWith(parentKey + GROUP_KEY_SEP));
  assert.ok(sibling, "the control: the first inner group has a sibling under the same parent");

  const shut = buildRowModel({
    sheet,
    view: { ...baseView, groupBy: [trade, status], collapsedGroups: new Set([inner[0].key]) },
    read,
  });
  const keys = shut.lines.flatMap((l) => (l.kind === "group" ? [l.header.key] : []));
  assert.ok(keys.includes(parentKey), "the parent still draws");
  assert.ok(keys.includes(sibling!.key), "and so does the sibling");
  assert.equal(shut.rows.length, open.rows.length - inner[0].count, "only the folded group's rows went");
});

test("a level naming a deleted column is dropped, and the levels around it stand", () => {
  /*
   * ⚠ Not "abandon the grouping" — deleting one column would then silently undo a
   * three-level view, and nothing on screen would say why. The surviving levels
   * are still what the author asked for.
   */
  const { sheet, trade, status } = nestedSheet();
  const gone = "col_deleted" as unknown as typeof trade;
  const m = buildRowModel({
    sheet,
    view: { ...baseView, groupBy: [gone, trade, status] },
    read: reader(sheet),
  });
  assert.deepEqual(
    m.groupBy.map((c) => c.id),
    [trade, status],
    "the dead level is dropped and the real ones keep their order",
  );
});
