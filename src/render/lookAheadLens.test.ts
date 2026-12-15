/**
 * §5.5's look-ahead MODE in the main view (2026-10-03): the grid and Gantt draw only the
 * look-ahead's rows, the pulled-in predecessors marked, and leaving the mode restores the view
 * because nothing underneath was changed.
 *
 * ⚠ The row model is asserted by ROW ID and ORDER, not by a count: a model that drew the right
 * number of the wrong rows would pass a length check, and one that kept the view's filter would
 * pass any test whose filter happened to agree with the look-ahead.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRowModel, lookAheadArranged, type LookAheadRows } from "./rowModel";
import { lensFor, lookAheadRowsOf } from "./lookAheadLens";
import { createColumn, createRow, createScheduleSheet, demoSheet } from "../model/factory";
import { scheduleSheet } from "../engine/bridge";
import type { Sheet } from "../model";
import type { ViewState } from "../store/sheetStore";
import { DEFAULT_ROW_HEIGHT } from "./layout";

function fixture() {
  const base = createScheduleSheet();
  const name = base.columns[0].id;
  const trade = createColumn("Trade", "dropdown", { options: { values: ["Groundworks", "Concrete"] } });
  const a = createRow({ [name]: "Phase A" });
  const ex = createRow({ [name]: "Excavate", [trade.id]: "Groundworks" }, a.id);
  const bl = createRow({ [name]: "Blinding", [trade.id]: "Concrete" }, a.id);
  const pour = createRow({ [name]: "Pour", [trade.id]: "Concrete" });
  const sheet: Sheet = { ...base, columns: [...base.columns, trade], rows: [a, ex, bl, pour] };
  return { sheet, trade, a, ex, bl, pour, name };
}

const view = (patch: Partial<ViewState> = {}): ViewState => ({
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
  ...patch,
});

const reader = (sheet: Sheet) => (rowId: string, columnId: string) => sheet.rows.find((r) => r.id === rowId)?.cells[columnId] ?? null;

test("showing the look-ahead draws ITS rows, in ITS order, flat — not the sheet's", () => {
  const { sheet, ex, bl, pour } = fixture();
  const lens: LookAheadRows = { rowIds: [pour.id, ex.id], predecessors: new Set([ex.id]), groupBy: null };
  const m = buildRowModel({ sheet, view: view(), read: reader(sheet), lookAhead: lens });
  assert.deepEqual(m.rows.map((r) => r.row.id), [pour.id, ex.id], "the look-ahead's order, not sheet order");
  assert.deepEqual(m.rows.map((r) => r.depth), [0, 0], "flat: no summary drawn for context");
  assert.deepEqual(m.rows.map((r) => r.lookAhead), ["window", "predecessor"]);
  assert.ok(!m.rows.some((r) => r.row.id === bl.id));
  // The control: with the mode off the same view draws the whole sheet, hierarchy and all.
  const off = buildRowModel({ sheet, view: view(), read: reader(sheet), lookAhead: null });
  assert.equal(off.rows.length, sheet.rows.length);
  assert.ok(off.rows.every((r) => r.lookAhead === undefined), "outside the mode nothing is marked");
});

test("the view's own filter, search and collapse are set ASIDE while it shows — and are still there after", () => {
  const { sheet, ex, pour, a, name } = fixture();
  const lens: LookAheadRows = { rowIds: [ex.id, pour.id], predecessors: new Set(), groupBy: null };
  // A filter matching nothing, a search matching nothing, and Excavate's phase folded shut.
  const v = view({
    search: "zzz-no-such-row",
    filter: { combinator: "and", conditions: [{ columnId: name as never, op: "equals", value: "nothing" }] },
    collapsed: new Set([a.id]),
  });
  const m = buildRowModel({ sheet, view: v, read: reader(sheet), lookAhead: lens });
  assert.deepEqual(m.rows.map((r) => r.row.id), [ex.id, pour.id]);
  // The control: the same view without the mode honours all three and shows nothing.
  assert.equal(buildRowModel({ sheet, view: v, read: reader(sheet) }).rows.length, 0);
});

test("the look-ahead's grouping replaces the view's while it shows", () => {
  const { sheet, trade, ex, bl, pour } = fixture();
  const lens: LookAheadRows = { rowIds: [ex.id, bl.id, pour.id], predecessors: new Set(), groupBy: trade.id };
  const m = buildRowModel({ sheet, view: view(), read: reader(sheet), lookAhead: lens });
  assert.deepEqual(m.groupBy.map((c) => c.id), [trade.id]);
  assert.ok(m.lines.some((l) => l.kind === "group"), "group headings are drawn");
  // And a view grouped by Trade, shown a look-ahead with NO grouping, is not grouped.
  const flat = buildRowModel({ sheet, view: view({ groupBy: [trade.id] }), read: reader(sheet), lookAhead: { ...lens, groupBy: null } });
  assert.deepEqual(flat.groupBy, []);
  assert.ok(flat.lines.every((l) => l.kind === "row"));
});

test("a look-ahead row the sheet no longer holds is dropped, not drawn blank", () => {
  const { sheet, pour } = fixture();
  const out = lookAheadArranged(sheet, { rowIds: ["row_gone", pour.id], predecessors: new Set(), groupBy: null });
  assert.deepEqual(out.map((r) => r.row.id), [pour.id]);
});

test("the lens is OFF unless the view is showing it, and on carries the remembered window", () => {
  const sheet = demoSheet();
  const derived = scheduleSheet(sheet);
  assert.equal(lensFor(sheet, derived, { offsetWeeks: 0, showing: null }, "2026-01-05"), null);
  const showing = { target: "gantt" as const, restoreDock: null, restoreSplit: null };
  const lens = lensFor({ ...sheet, lookAhead: { ...sheet.lookAhead, length: 2, unit: "weeks" } }, derived, { offsetWeeks: 1, showing }, "2026-01-05")!;
  assert.ok(lens, "a showing lens");
  assert.equal(lens.window.days, 14, "the remembered length");
  assert.equal(lens.window.offsetWeeks, 1, "the view's step");
  assert.deepEqual([...lens.rows.rowIds], lens.la.rows.map((r) => r.rowId), "ungrouped: the look-ahead's own order");
  assert.equal(lensFor(sheet, null, { offsetWeeks: 0, showing }, "2026-01-05"), null, "no schedule, no lens");
  // A remembered grouping whose column has since been deleted groups nothing (mutation sweep 2026-10-06).
  const stale = lensFor({ ...sheet, lookAhead: { ...sheet.lookAhead, groupBy: "col_gone" } }, derived, { offsetWeeks: 0, showing }, "2026-01-05")!;
  assert.equal(stale.rows.groupBy, null);
});

test("lookAheadRowsOf: rows in GROUP order, predecessors by reason", () => {
  const la = {
    from: "2026-01-05",
    to: "2026-01-11",
    groups: [
      { key: "B", rows: [{ rowId: "r2", reason: "starting" }] },
      { key: "A", rows: [{ rowId: "r1", reason: "predecessor" }, { rowId: "r3", reason: "active" }] },
    ],
    // ⚠ `rows` is in START order and differs from the group order on purpose.
    rows: [{ rowId: "r1", reason: "predecessor" }, { rowId: "r2", reason: "starting" }, { rowId: "r3", reason: "active" }],
    counts: { active: 1, starting: 1, predecessor: 1 },
  } as never;
  const out = lookAheadRowsOf(la, "col_x");
  assert.deepEqual([...out.rowIds], ["r2", "r1", "r3"]);
  assert.deepEqual([...out.predecessors], ["r1"]);
  assert.equal(out.groupBy, "col_x");
});

test("a plain TEXT grouping column draws headings in look-ahead mode — and only there (§3.4 keeps the view's rule)", () => {
  // Fixed 2026-10-03: grouping the look-ahead by Area (a text column) ordered the rows but drew no
  // headings, because the row model only grouped §3.4's four types. §5.5 groups by "any column".
  const { sheet: base, ex, bl, pour } = fixture();
  const area = createColumn("Area", "text");
  const sheet: Sheet = {
    ...base,
    columns: [...base.columns, area],
    rows: base.rows.map((r) =>
      r.id === ex.id ? { ...r, cells: { ...r.cells, [area.id]: "Level 2" } }
      : r.id === bl.id ? { ...r, cells: { ...r.cells, [area.id]: "Level 1" } }
      : r,
    ),
  };
  // Arriving as the engine groups them: Level 2, then the ungrouped Pour, then Level 1.
  const lens: LookAheadRows = { rowIds: [ex.id, pour.id, bl.id], predecessors: new Set(), groupBy: area.id };
  const m = buildRowModel({ sheet, view: view(), read: reader(sheet), lookAhead: lens });
  const headings = m.lines.flatMap((l) => (l.kind === "group" ? [l.header.label] : []));
  // ⚠ In ARRIVAL order — the panel's — not alphabetised and not with "(none)" pushed last.
  assert.deepEqual(headings, ["Level 2", "(none)", "Level 1"]);
  assert.deepEqual(m.rows.map((r) => r.row.id), [ex.id, pour.id, bl.id], "the rows keep the look-ahead's order");
  assert.deepEqual(m.groupBy.map((c) => c.id), [area.id]);

  // The control: the VIEW grouped by the same text column is not grouped — §3.4's four types stand.
  const plain = buildRowModel({ sheet, view: view({ groupBy: [area.id] }), read: reader(sheet) });
  assert.deepEqual(plain.groupBy, []);
  assert.ok(plain.lines.every((l) => l.kind === "row"), "the normal view must not start grouping by text");
});

test("a DROPDOWN grouping in look-ahead mode keeps the look-ahead's group order, not the options' order", () => {
  // Trade's options are declared Groundworks, Concrete; the look-ahead's rows arrive Concrete first.
  const { sheet, trade, ex, bl, pour } = fixture();
  const lens: LookAheadRows = { rowIds: [bl.id, pour.id, ex.id], predecessors: new Set(), groupBy: trade.id };
  const m = buildRowModel({ sheet, view: view(), read: reader(sheet), lookAhead: lens });
  assert.deepEqual(m.lines.flatMap((l) => (l.kind === "group" ? [l.header.label] : [])), ["Concrete", "Groundworks"]);
  // The control: the view's own grouping keeps the declared order (Phase A has no trade: "(none)" last).
  const viewed = buildRowModel({ sheet, view: view({ groupBy: [trade.id] }), read: reader(sheet) });
  assert.deepEqual(viewed.lines.flatMap((l) => (l.kind === "group" ? [l.header.label] : [])), ["Groundworks", "Concrete", "(none)"]);
});
