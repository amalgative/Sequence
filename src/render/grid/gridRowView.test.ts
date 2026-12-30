/**
 * The grid's memoised rows — `gridRowView.ts`'s comparison, and the wiring in `Grid.tsx`.
 *
 * ⚠ `Grid.tsx` cannot be mounted here (no DOM, no React test harness), so this suite holds the two
 * halves a skipped re-render depends on separately:
 *   1. **The comparison is exact** — every field of a view, and of each of its cells, decides it,
 *      and nothing else does. A field it ignored would be a row that keeps showing an old value.
 *   2. **It actually skips work on a real edit** — views built from the real schedule of the
 *      3,000-row budget fixture, before and after a duration edit, compare equal for every row the
 *      edit did not touch (the WORK budget: the slow path redraws all sixty).
 *   3. **`Grid.tsx` uses it** — a source pin, because nothing else can see the wiring.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { largeSchedule } from "../../../test/perf/largeSchedule";
import { scheduleSheet } from "../../engine/bridge";
import { costOfFor } from "../../engine/cost";
import { activeBaseline } from "../../model/baseline";
import { derivedCellText } from "../../model/derived";
import { isDerivedColumn, type ColumnId, type RowId, type Sheet } from "../../model";
import { formatCell } from "../../model/coerce";
import { makeValueReader, resolveFormat } from "../../model/formatting";
import type { ScheduleResult } from "../../engine/schedule/types";
import { sameGridRowProps, sameRowView, type GridCellView, type GridRowView } from "./gridRowView";

/* ── every field is a primitive — so `===` per field IS comparison by value ─────────────────── */

type Primitive = string | number | boolean | null | undefined;
type OnlyPrimitives<T, Except extends keyof T = never> = false extends {
  [K in Exclude<keyof T, Except>]-?: T[K] extends Primitive ? true : false;
}[Exclude<keyof T, Except>]
  ? never
  : true;
// ⚠ COMPILE-TIME, checked by the gate's `tsc -p tsconfig.test.json`: an object-valued field (a
// `TaskResult`, a format object) would compare by IDENTITY, change on every edit and quietly put
// every row back on the slow path. Such a field turns this `true` into a type error.
const cellsArePrimitive: OnlyPrimitives<GridCellView> = true;
const rowsArePrimitive: OnlyPrimitives<GridRowView, "cells"> = true;

const cell = (over: Partial<GridCellView> = {}): GridCellView => ({
  columnId: "col_a" as ColumnId,
  selected: false,
  inRange: false,
  engine: false,
  bold: false,
  italic: false,
  textColor: null,
  background: null,
  text: "Excavate",
  markGlyph: null,
  markColor: null,
  outOfDate: false,
  peerColor: null,
  title: null,
  overridesFormula: false,
  fillTarget: false,
  fillOrigin: false,
  findMatch: null,
  pillSig: null,
  dataBarRatio: null,
  dataBarTone: null,
  jumpUrl: null,
  jumpLabel: null,
  ...over,
});
const row = (over: Partial<GridRowView> = {}): GridRowView => ({
  rowId: "row_1" as RowId,
  ri: 4,
  ariaRowIndex: 6,
  top: 104,
  height: 26,
  selected: false,
  background: "transparent",
  dimmed: false,
  depth: 2,
  contextOnly: false,
  lookAheadPredecessor: false,
  parent: false,
  collapsed: false,
  reorderable: true,
  gripActive: false,
  code: "1.2.3",
  attachmentCount: 0,
  commentCount: 0,
  pendingRequestCount: 0,
  studioBoardLabel: null,
  submittalBadge: null,
  manualConflict: null,
  cycle: false,
  locked: false,
  repeats: null,
  editingColumnId: null,
  cells: [cell(), cell({ columnId: "col_b" as ColumnId, text: 5 })],
  ...over,
});

/** A different value of the same type — what "this field changed" means for it. */
function changed(v: unknown): unknown {
  if (typeof v === "boolean") return !v;
  if (typeof v === "number") return v + 1;
  if (typeof v === "string") return `${v}′`;
  return "now set"; // null
}

test("two views with the same values are the same row, whatever their identity", () => {
  assert.ok(cellsArePrimitive && rowsArePrimitive);
  assert.equal(sameRowView(row(), row()), true, "fresh objects, same values: the row is skipped");
  assert.equal(sameRowView(row(), row({ cells: [cell(), cell({ columnId: "col_b" as ColumnId, text: 5 })] })), true);
});

test("⚠⚠ EVERY field of a row decides it — change any one and the row re-renders", () => {
  const base = row();
  const fields = Object.keys(base).filter((k) => k !== "cells") as (keyof GridRowView)[];
  assert.ok(fields.length >= 21, `only ${fields.length} row fields — the fixture no longer covers the view`);
  for (const k of fields) {
    const other = { ...base, [k]: changed(base[k]) } as GridRowView;
    assert.equal(sameRowView(base, other), false, `a change to the row's \`${String(k)}\` was not seen`);
  }
});

test("⚠⚠ EVERY field of every cell decides it — and a cell more or fewer does too", () => {
  const base = row();
  const fields = Object.keys(base.cells[1]!) as (keyof GridCellView)[];
  assert.ok(fields.length >= 17, `only ${fields.length} cell fields — the fixture no longer covers the view`);
  for (const k of fields) {
    // ⚠ In EACH cell, so a comparison that looked at only the first, or only the last, is caught.
    for (const at of [0, 1]) {
      const cells = base.cells.map((c, i) => (i === at ? ({ ...c, [k]: changed(c[k]) } as GridCellView) : c));
      assert.equal(sameRowView(base, { ...base, cells }), false, `a change to cell ${at}'s \`${String(k)}\` was not seen`);
    }
  }
  assert.equal(sameRowView(base, { ...base, cells: base.cells.slice(0, 1) }), false, "a column fewer");
  assert.equal(sameRowView(base, { ...base, cells: [...base.cells, cell()] }), false, "a column more");
  // and a field the view does not have is a different view, not a free pass
  assert.equal(sameRowView(base, { ...base, extra: 1 } as unknown as GridRowView), false);
});

test("⚠⚠ the props: a row carrying an editor ALWAYS re-renders; a shared prop compares by identity", () => {
  const columns: unknown[] = [];
  const handlers = { current: null };
  const props = (over: Record<string, unknown> = {}) => ({ view: row(), columns, frozenCount: 1, handlers, editor: null, ...over });
  assert.equal(sameGridRowProps(props(), props()), true, "nothing changed: skipped");
  assert.equal(sameGridRowProps(props({ editor: "<input>" }), props({ editor: "<input>" })), false, "an open editor is live");
  assert.equal(sameGridRowProps(props(), props({ editor: "<input>" })), false, "the editor opening");
  assert.equal(sameGridRowProps(props({ editor: "<input>" }), props()), false, "the editor closing");
  assert.equal(sameGridRowProps(props(), props({ columns: [] })), false, "a new column list redraws every row");
  assert.equal(sameGridRowProps(props(), props({ frozenCount: 2 })), false, "a new frozen block redraws every row");
  assert.equal(sameGridRowProps(props(), props({ view: row({ selected: true }) })), false, "and the view decides the rest");
});

/* ── the WORK budget: a real edit, real views ───────────────────────────────────────────────── */

const FIX = largeSchedule({ rows: 3000 });
const VISIBLE = 60; // a screenful plus the virtualiser's overscan

/**
 * The part of a row's view an EDIT can move — every column's text through the grid's own readers
 * (`derivedCellText` for engine columns, `formatCell` otherwise) and §3.5's resolved format. ⚠ Not
 * `Grid`'s builder, which needs a live component; the same readers over the same data.
 */
function viewsOf(sheet: Sheet, result: ScheduleResult): GridRowView[] {
  const baseline = activeBaseline(sheet);
  const cost = costOfFor(sheet, result, FIX.pool);
  const read = makeValueReader(sheet.columns, sheet.rows, result, baseline);
  return sheet.rows.slice(0, VISIBLE).map((r, ri) =>
    row({
      rowId: r.id,
      ri,
      cells: sheet.columns.map((col) => {
        const fmt = sheet.formatRules.length ? resolveFormat(sheet.formatRules, r.id, read, col.id).format : {};
        return cell({
          columnId: col.id,
          engine: isDerivedColumn(col),
          text: isDerivedColumn(col)
            ? (derivedCellText(col, result.tasks.get(r.id), r.id, baseline, cost(r.id)) ?? "")
            : formatCell(r.cells[col.id] ?? null, col),
          bold: !!fmt.bold,
          italic: !!fmt.italic,
          textColor: fmt.textColor ?? null,
          background: fmt.background ?? null,
        });
      }),
    }),
  );
}

function redrawnBy(edit: { rowId: string; value: string }): number {
  const before = viewsOf(FIX.sheet, scheduleSheet(FIX.sheet)!);
  const sheet = {
    ...FIX.sheet,
    rows: FIX.sheet.rows.map((r) => (r.id === edit.rowId ? { ...r, cells: { ...r.cells, [FIX.col.duration!]: edit.value } } : r)),
  };
  const after = viewsOf(sheet, scheduleSheet(sheet)!);
  return after.filter((v, i) => !sameRowView(before[i]!, v)).length;
}

test("⚠⚠ WORK — an edit below the screen re-renders NONE of the sixty rows on it (the slow path redraws all sixty)", () => {
  // The browser probe's edit: a duration a third of the way down the programme.
  const target = FIX.leafIds[Math.floor(FIX.leafIds.length / 3)]!;
  assert.ok(FIX.sheet.rows.findIndex((r) => r.id === target) >= VISIBLE, "the edited row is off screen");
  const redrawn = redrawnBy({ rowId: target, value: "17d" });
  assert.ok(redrawn <= 2, `${redrawn} of ${VISIBLE} on-screen rows re-rendered for an edit none of them shows`);
});

test("⚠⚠ …and an edit ON screen is SEEN — the edited row re-renders, so a skip never hides a change", () => {
  const onScreen = FIX.sheet.rows.slice(0, VISIBLE).find((r) => FIX.leafIds.includes(r.id))!;
  const redrawn = redrawnBy({ rowId: onScreen.id, value: "23d" });
  assert.ok(redrawn >= 1, "the edited row's new duration was compared away");
  assert.ok(redrawn < VISIBLE, `${redrawn} rows re-rendered — the rest of the screen did not change`);
});

/* ── the wiring: `Grid.tsx` draws its rows through the memo ─────────────────────────────────── */

test("⛔ Grid draws each data row through `memo(GridRow, sameGridRowProps)`, declared OUTSIDE Grid", () => {
  const gridSrc = readFileSync(new URL("./Grid.tsx", import.meta.url), "utf8");
  const rowSrc = readFileSync(new URL("./GridRow.tsx", import.meta.url), "utf8");
  assert.match(rowSrc, /^export const GridRow = memo\(function GridRow\(/m, "GridRow is a module-scope memo");
  assert.match(rowSrc, /^\}, sameGridRowProps\);$/m, "…compared by sameGridRowProps, not React's identity default");
  assert.ok(!gridSrc.includes("function GridRow("), "GridRow sits outside Grid.tsx");
  assert.match(gridSrc, /<GridRow\s+key=\{row\.id\}\s+view=\{view\}/, "Grid renders each data row as a GridRow with its view");
  // ⚠ No second, unmemoised copy of the data row left inline in Grid's loop.
  assert.equal(rowSrc.match(/aria-rowindex=\{view\.ariaRowIndex\}/g)?.length, 1, "the data row is drawn in one place");
  assert.doesNotMatch(gridSrc, /aria-rowindex=\{v\.index \+ 2\}/, "an inline data row is back in Grid's virtual loop");
});
