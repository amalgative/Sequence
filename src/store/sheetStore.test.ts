/**
 * `sheetStore` — the rules that live in the store rather than in a pure module.
 *
 * ⚠ **These are the first tests this store has ever had.** It had none, which
 * meant every rule in it was one careless edit from silently reversing. Each
 * test here pins a rule that was previously asserted nowhere but in a comment:
 *
 * - a fill refuses engine-owned columns (A5) — §3.2, and
 * - a sideways fill coerces per TARGET column and drops what will not fit, and
 * - freeze is view state while a column reorder is a commit — §2.2.
 *
 * Which values a fill series produces is `model/fill.test.ts`, not here.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { useSheetStore } from "./sheetStore";
import type { ColumnId, RowId, Sheet } from "../model";
import { FragnetSchema } from "../model/fragnet";
import { createColumn, createScheduleSheet } from "../model/factory";
import { isDerived, findSystemColumn } from "../model/column";
import { validate } from "../model/coerce";
import { arrange } from "../model/arrange";
import { createRuleSet } from "../model/ruleSet";
import { FormatRuleSchema } from "../model/formatting";
import { newId } from "../model/ids";
import { encodeLink } from "../model/predecessorCell";
import { ordersWellFormed } from "../model/rowOrder";
import { AssignmentSchema } from "../model/assignment";

/**
 * A fresh sheet with four rows.
 *
 * ⚠ `newSheet()` creates NO rows — it is a blank sheet, not a starter one. A
 * fixture that assumed otherwise silently tested nothing.
 */
function reset() {
  useSheetStore.getState().newSheet();
  for (let i = 0; i < 4; i++) useSheetStore.getState().addRow();
  return useSheetStore.getState();
}

const colId = (system: string): ColumnId =>
  useSheetStore.getState().sheet.columns.find((c) => c.system === system)!.id;
const nameCol = (): ColumnId => useSheetStore.getState().sheet.columns[0].id;
const rowIds = (): RowId[] => useSheetStore.getState().sheet.rows.map((r) => r.id);
const cell = (r: number, c: ColumnId) => useSheetStore.getState().sheet.rows[r].cells[c] ?? null;

test("a vertical fill writes the series down the column", () => {
  const s = reset();
  const ids = rowIds();
  s.setCell(ids[0], nameCol(), "Zone 1");
  s.setCell(ids[1], nameCol(), "Zone 2");

  useSheetStore
    .getState()
    .fillSeries([nameCol()], [ids[0], ids[1]], [ids[2]], false);

  assert.equal(cell(2, nameCol()), "Zone 3");
});

test("⚠ a fill REFUSES an engine-owned column (A5)", () => {
  // Writing Start or Total float produces a value the next recalculation
  // discards, which reads as the fill failing at random rather than as a rule.
  //
  // ⚠ **Both cells carry a sentinel first.** The obvious version of this test —
  // fill a derived column and assert it is still null — passes whether or not
  // the guard exists, because an unguarded fill copies null onto null. A green
  // assertion over two empty cells is not evidence.
  const s = reset();
  const ids = rowIds();
  const tf = colId("totalFloat");
  s.setCell(ids[0], tf, "SRC");
  s.setCell(ids[2], tf, "KEEP");

  useSheetStore.getState().fillSeries([tf], [ids[0]], [ids[2]], false);

  assert.equal(cell(2, tf), "KEEP", "a derived column was written by the fill");
});

test("the same fill on a NON-derived column does write — the guard is the difference", () => {
  // The control for the test above. Without it, "nothing happened" could equally
  // mean the fill is broken for every column.
  const s = reset();
  const ids = rowIds();
  s.setCell(ids[0], nameCol(), "SRC");
  s.setCell(ids[2], nameCol(), "KEEP");

  useSheetStore.getState().fillSeries([nameCol()], [ids[0]], [ids[2]], false);

  assert.equal(cell(2, nameCol()), "SRC");
});

test("a fill is ONE undoable step, not one per cell", () => {
  const s = reset();
  const ids = rowIds();
  s.setCell(ids[0], nameCol(), "Zone 1");
  const before = ids.slice(1, 4).map((_, i) => cell(i + 1, nameCol()));

  useSheetStore.getState().fillSeries([nameCol()], [ids[0]], ids.slice(1, 4), false);
  assert.equal(cell(1, nameCol()), "Zone 1", "the fill did not write");

  useSheetStore.getState().undo();
  assert.deepEqual(
    [1, 2, 3].map((i) => cell(i, nameCol())),
    before,
    "one undo did not restore every filled cell",
  );
});

test("⚠ a sideways fill DROPS a value the target column cannot hold", () => {
  // "Substructure" is not a duration. Writing it anyway would corrupt the
  // column's type quietly; §3.2's rule for paste is that nothing is silently
  // dropped, and the honest equivalent here is to leave the cell alone.
  const s = reset();
  const ids = rowIds();
  s.setCell(ids[0], nameCol(), "Substructure");
  const before = cell(0, colId("duration"));

  useSheetStore
    .getState()
    .fillSeriesAcross([ids[0]], [nameCol()], [colId("duration")], false);

  assert.equal(cell(0, colId("duration")), before, "an uncoercible value was written");
});

test("a sideways fill DOES write when the value coerces", () => {
  // The other half — a rule that refuses everything is indistinguishable from a
  // feature that does not work.
  const s = reset();
  const ids = rowIds();
  s.setCell(ids[0], nameCol(), "5d");

  useSheetStore
    .getState()
    .fillSeriesAcross([ids[0]], [nameCol()], [colId("duration")], false);

  const v = cell(0, colId("duration"));
  assert.ok(v !== null && v !== "", `expected a duration, got ${JSON.stringify(v)}`);
});

test("⚠⚠ clearBlock empties the RECTANGLE, in ONE undoable step", () => {
  /**
   * The second half of `keymap.md`'s Cut. ⚠ The rectangle, because COPY takes
   * the range — clearing one cell would make `Ctrl+X` differ from `Ctrl+C` then
   * `Delete` on any selection bigger than a cell.
   *
   * ⚠ One undo, for the reason the fill tests pin: `commit` is what makes a
   * multi-cell change one step, and N `setCell` calls would put N entries on the
   * stack and N diffs on the wire.
   */
  const s = reset();
  const ids = rowIds();
  const name = nameCol();
  const owner = colId("owner");
  s.setCell(ids[0], name, "A");
  s.setCell(ids[0], owner, "Ann");
  s.setCell(ids[1], name, "B");
  s.setCell(ids[1], owner, "Ben");

  useSheetStore.getState().clearBlock([ids[0], ids[1]], [name, owner]);
  assert.deepEqual(
    [cell(0, name), cell(0, owner), cell(1, name), cell(1, owner)],
    ["", "", "", ""],
    "the rectangle was not emptied",
  );

  useSheetStore.getState().undo();
  assert.deepEqual(
    [cell(0, name), cell(0, owner), cell(1, name), cell(1, owner)],
    ["A", "Ann", "B", "Ben"],
    "one undo did not restore every cleared cell",
  );
});

test("⚠ clearBlock leaves rows and columns OUTSIDE the rectangle alone", () => {
  // A clear that reached further than its selection would be the worst possible
  // outcome, and "it emptied what I asked" cannot tell you it did not.
  const s = reset();
  const ids = rowIds();
  const name = nameCol();
  const owner = colId("owner");
  s.setCell(ids[0], name, "in");
  s.setCell(ids[0], owner, "KEEP — wrong column");
  s.setCell(ids[1], name, "KEEP — wrong row");

  useSheetStore.getState().clearBlock([ids[0]], [name]);

  assert.equal(cell(0, name), "");
  assert.equal(cell(0, owner), "KEEP — wrong column");
  assert.equal(cell(1, name), "KEEP — wrong row");
});

test("⚠ clearBlock refuses an engine-owned column (A5)", () => {
  // ⚠ A sentinel first, for the reason the vertical fill test spells out: an
  // unguarded clear writing "" over an already-empty cell passes a naive
  // "still empty" assertion.
  const s = reset();
  const ids = rowIds();
  const tf = colId("totalFloat");
  s.setCell(ids[0], tf, "KEEP");

  useSheetStore.getState().clearBlock([ids[0]], [tf]);

  assert.equal(cell(0, tf), "KEEP", "a derived column was emptied by clearBlock");
});

test("⚠⚠ fillRight COPIES — it does not continue a series, which is what Ctrl+R means", () => {
  /**
   * The distinction the whole chord turned on. `UNWIRED` named
   * `fillSeriesAcross` as the mechanism `Mod+R` needed; it is not. The vertical
   * pair is ALREADY two operations — `Mod+D` runs `fillDown`, which copies, and
   * the fill-handle DRAG runs `fillSeries`, which extrapolates — and
   * `keymap.md` lists *Fill right* directly under *Fill down*.
   *
   * ⚠⚠ **The sentinel is a DATE, and picking it took a probe rather than a
   * guess.** The obvious choice — "Zone 1", expecting the series path to give
   * "Zone 2" — proves NOTHING: `detectSeries` needs two samples to find a step,
   * so a lone text or numeric value copies through BOTH paths. Measured, three
   * targets from one source: "Zone 1" gives `["Zone 1","Zone 1","Zone 1"]`
   * either way. A date is the one kind of value where a single sample implies a
   * step, so it is the only sentinel that separates them — and it is also the
   * live corruption, since `Ctrl+R` across a date column would otherwise walk
   * the dates rightward instead of copying one.
   */
  const s = reset();
  const ids = rowIds();
  s.setCell(ids[0], nameCol(), "2026-01-05");

  useSheetStore.getState().fillRight([ids[0]], nameCol(), [colId("owner")]);

  // ⚠ ONE target is enough: measured, the series path advances the very first
  // one to 2026-01-06. A longer run would not make the difference more visible.
  assert.equal(
    cell(0, colId("owner")),
    "2026-01-05",
    "fillRight advanced the date instead of copying it",
  );
});

test("fillRight writes every selected ROW, not just the first", () => {
  // The single-column sense applies per row — a one-column range spanning forty
  // rows is still "copy from the left", forty times.
  const s = reset();
  const ids = rowIds();
  const name = nameCol();
  s.setCell(ids[0], name, "A");
  s.setCell(ids[1], name, "B");

  useSheetStore.getState().fillRight([ids[0], ids[1]], name, [colId("owner")]);

  assert.equal(cell(0, colId("owner")), "A");
  assert.equal(cell(1, colId("owner")), "B", "only the first row was filled");
});

test("⚠ fillRight COERCES per target and drops what will not fit", () => {
  // Across a row the columns do not share a type — the reason a sideways fill
  // cannot reuse the vertical path's assumptions. "Substructure" is not a
  // duration and must leave the cell alone rather than corrupt the column.
  const s = reset();
  const ids = rowIds();
  s.setCell(ids[0], nameCol(), "Substructure");
  const before = cell(0, colId("duration"));

  useSheetStore.getState().fillRight([ids[0]], nameCol(), [colId("duration")]);

  assert.equal(cell(0, colId("duration")), before, "an uncoercible value was written");
});

test("fillRight DOES write when the value coerces — the control", () => {
  // A rule that refuses everything is indistinguishable from a broken feature.
  const s = reset();
  const ids = rowIds();
  s.setCell(ids[0], nameCol(), "5d");

  useSheetStore.getState().fillRight([ids[0]], nameCol(), [colId("duration")]);

  const v = cell(0, colId("duration"));
  assert.ok(v !== null && v !== "", `expected a duration, got ${JSON.stringify(v)}`);
});

test("⚠ fillRight refuses engine-owned targets (A5)", () => {
  // ⚠ A sentinel first, for the reason the vertical test spells out: an
  // unguarded fill copying null onto null passes a "still empty" assertion.
  const s = reset();
  const ids = rowIds();
  s.setCell(ids[0], nameCol(), "2026-01-05");
  const start = colId("start");
  const before = cell(0, start);

  useSheetStore.getState().fillRight([ids[0]], nameCol(), [start]);

  assert.equal(cell(0, start), before, "Start was written by a fill");
});

test("fillRight is ONE undoable step across every cell it touched", () => {
  const s = reset();
  const ids = rowIds();
  const name = nameCol();
  s.setCell(ids[0], name, "A");
  s.setCell(ids[1], name, "B");
  const before = [cell(0, colId("owner")), cell(1, colId("owner"))];

  useSheetStore.getState().fillRight([ids[0], ids[1]], name, [colId("owner")]);
  assert.equal(cell(0, colId("owner")), "A", "the fill did not write");

  useSheetStore.getState().undo();
  assert.deepEqual(
    [cell(0, colId("owner")), cell(1, colId("owner"))],
    before,
    "one undo did not restore every filled cell",
  );
});

test("a sideways fill also refuses engine-owned targets", () => {
  const s = reset();
  const ids = rowIds();
  s.setCell(ids[0], nameCol(), "2026-01-05");
  const before = cell(0, colId("start"));

  useSheetStore.getState().fillSeriesAcross([ids[0]], [nameCol()], [colId("start")], false);

  assert.equal(cell(0, colId("start")), before, "Start was written by a fill");
});

test("filling with no targets does nothing at all", () => {
  const s = reset();
  const ids = rowIds();
  const undoDepth = () => useSheetStore.getState().canUndo();
  const couldUndo = undoDepth();
  s.fillSeries([nameCol()], [ids[0]], [], false);
  s.fillSeriesAcross([ids[0]], [nameCol()], [], false);
  // ⚠ No commit means no undo entry. A no-op that still pushes onto the undo
  // stack makes Ctrl+Z appear broken — the first press does nothing visible.
  assert.equal(undoDepth(), couldUndo, "an empty fill pushed an undo entry");
});

// ---------------------------------------------------------------------------
// §2.2 column operations — freeze and reorder
// ---------------------------------------------------------------------------

test("moving a column reorders the sheet and is undoable", () => {
  reset();
  const before = useSheetStore.getState().sheet.columns.map((c) => c.id);
  useSheetStore.getState().moveColumn(before[0], 2);
  const after = useSheetStore.getState().sheet.columns.map((c) => c.id);
  assert.equal(after[2], before[0], "the column did not land where it was dropped");
  assert.equal(after.length, before.length, "reordering changed the column count");
  assert.deepEqual(new Set(after), new Set(before), "reordering lost or invented a column");

  useSheetStore.getState().undo();
  assert.deepEqual(
    useSheetStore.getState().sheet.columns.map((c) => c.id),
    before,
    "one undo did not restore the order",
  );
});

test("⚠ a SYSTEM column can be reordered — it just cannot be deleted or retyped", () => {
  // §2.3 says so explicitly. A reorder guard here would be a plausible-looking
  // rule that contradicts the spec and traps Duration in position two forever.
  reset();
  const duration = colId("duration");
  useSheetStore.getState().moveColumn(duration, 0);
  assert.equal(useSheetStore.getState().sheet.columns[0].id, duration);
});

test("moving a column to an out-of-range index clamps rather than dropping it", () => {
  reset();
  const ids = useSheetStore.getState().sheet.columns.map((c) => c.id);
  useSheetStore.getState().moveColumn(ids[0], 9999);
  const after = useSheetStore.getState().sheet.columns.map((c) => c.id);
  assert.equal(after[after.length - 1], ids[0]);
  assert.equal(after.length, ids.length);
});

test("moving a column onto itself does nothing at all", () => {
  reset();
  const ids = useSheetStore.getState().sheet.columns.map((c) => c.id);
  const couldUndo = useSheetStore.getState().canUndo();
  useSheetStore.getState().moveColumn(ids[1], 1);
  // ⚠ No commit, so no undo entry — a no-op that still pushes onto the stack
  // makes the first Ctrl+Z appear to do nothing.
  assert.equal(useSheetStore.getState().canUndo(), couldUndo);
});

test("⚠ freeze can never swallow every column", () => {
  // Freezing the whole sheet is indistinguishable from a grid that has stopped
  // scrolling sideways, and there is no discoverable way back out.
  reset();
  const visible = useSheetStore.getState().sheet.columns.filter((c) => !c.hidden).length;
  useSheetStore.getState().setFrozenColumnCount(9999);
  assert.equal(useSheetStore.getState().view.frozenColumnCount, visible - 1);

  useSheetStore.getState().setFrozenColumnCount(-5);
  assert.equal(useSheetStore.getState().view.frozenColumnCount, 0);
});

test("freeze is view state, not a commit", () => {
  // It is purely how the sheet is looked at, like search and sort. Putting it on
  // the undo stack would mean Ctrl+Z after a data edit un-freezes a column
  // instead of undoing the edit.
  reset();
  const couldUndo = useSheetStore.getState().canUndo();
  useSheetStore.getState().setFrozenColumnCount(1);
  assert.equal(useSheetStore.getState().view.frozenColumnCount, 1);
  assert.equal(useSheetStore.getState().canUndo(), couldUndo, "freeze entered the undo stack");
});

test("a saved view carries the frozen count back", () => {
  reset();
  useSheetStore.getState().setFrozenColumnCount(2);
  const id = useSheetStore.getState().saveView("Frozen two");
  useSheetStore.getState().setFrozenColumnCount(0);
  useSheetStore.getState().applyView(id);
  assert.equal(useSheetStore.getState().view.frozenColumnCount, 2);
});

/**
 * §6.2's divider, §6.8's saved view.
 *
 * ⚠ These pin a field that was DECLARED and unread: `ViewSchema.splitRatio` has
 * existed since views were added, documented as "the split the user left it at",
 * while the divider lived in `ScheduleView`'s `useState` and `saveView` never
 * saw it. The bug was invisible to this suite in both directions — there is no
 * DOM here — so what is asserted is the store's half of the round trip.
 */
test("a saved view carries the divider back", () => {
  reset();
  useSheetStore.getState().setSplitRatio(0.8);
  const id = useSheetStore.getState().saveView("Wide grid");

  useSheetStore.getState().setSplitRatio(null);
  assert.equal(useSheetStore.getState().view.splitRatio, null, "the control");

  useSheetStore.getState().applyView(id);
  assert.equal(useSheetStore.getState().view.splitRatio, 0.8);
});

test("⚠ a divider saved at an extreme survives the round trip — 0 is a value, not 'unset'", () => {
  // §6.2's "taken to either extreme" IS the standalone-Gantt gesture, so the
  // falsy end of the range has to travel. `v.splitRatio || null` would pass every
  // other test in this file and silently reset exactly this one layout.
  reset();
  useSheetStore.getState().setSplitRatio(0);
  const id = useSheetStore.getState().saveView("Timeline only");

  useSheetStore.getState().setSplitRatio(0.45);
  useSheetStore.getState().applyView(id);
  assert.equal(useSheetStore.getState().view.splitRatio, 0, "0 came back as the default");
});

test("a view saved before the divider was read applies as the default, not as a number", () => {
  // Every view in every file written before this landed. `null` means "the
  // default", and coercing it to 0.45 on the way in would make those views
  // indistinguishable from ones deliberately saved there.
  reset();
  // ⚠ Set explicitly rather than assumed: `newSheet()` deliberately does not
  // touch `view` — no view field resets across File ▸ New, because how you are
  // looking at a sheet is about you and not about the file. So "untouched" has
  // to be established here, and this test read the PREVIOUS test's 0 until it did.
  useSheetStore.getState().setSplitRatio(null);
  const id = useSheetStore.getState().saveView("Older view");
  const older = useSheetStore.getState().sheet.views.find((v) => v.id === id);
  assert.equal(older?.splitRatio, null, "a view saved with an untouched divider records null");

  useSheetStore.getState().setSplitRatio(0.9);
  useSheetStore.getState().applyView(id);
  assert.equal(useSheetStore.getState().view.splitRatio, null);
});

test("the divider is view state, not a commit", () => {
  // `applyView`'s own rule: how the sheet is LOOKED at never enters the undo
  // stack. Ctrl+Z after dragging the divider must undo the last data edit.
  reset();
  const couldUndo = useSheetStore.getState().canUndo();
  useSheetStore.getState().setSplitRatio(0.3);
  assert.equal(useSheetStore.getState().view.splitRatio, 0.3);
  assert.equal(useSheetStore.getState().canUndo(), couldUndo, "the divider entered the undo stack");
});

test("§3.4 — grouping refuses a column type it does not allow", () => {
  reset();
  const store = useSheetStore.getState();
  // The Task name column is free text. Grouping by it is one group per row.
  store.setGroupBy([nameCol()]);
  assert.deepEqual(useSheetStore.getState().view.groupBy, []);

  // ⚠ The control. Without it this passes just as well if `setGroupBy` is a
  // no-op that never sets anything.
  const dropdown = createColumn("Trade", "dropdown", { options: { values: ["A", "B"] } });
  useSheetStore.getState().setSheet({
    ...useSheetStore.getState().sheet,
    columns: [...useSheetStore.getState().sheet.columns, dropdown],
  });
  useSheetStore.getState().setGroupBy([dropdown.id]);
  assert.deepEqual(useSheetStore.getState().view.groupBy, [dropdown.id]);
});

test("a saved view carries the grouping back, and clearing it really clears", () => {
  reset();
  const dropdown = createColumn("Trade", "dropdown", { options: { values: ["A", "B"] } });
  useSheetStore.getState().setSheet({
    ...useSheetStore.getState().sheet,
    columns: [...useSheetStore.getState().sheet.columns, dropdown],
  });
  useSheetStore.getState().setGroupBy([dropdown.id]);
  const id = useSheetStore.getState().saveView("By trade");

  useSheetStore.getState().setGroupBy([]);
  assert.deepEqual(useSheetStore.getState().view.groupBy, [], "the control");

  useSheetStore.getState().applyView(id);
  assert.deepEqual(useSheetStore.getState().view.groupBy, [dropdown.id]);
});

test("grouping is view state, not a commit", () => {
  reset();
  const dropdown = createColumn("Trade", "dropdown", { options: { values: ["A"] } });
  useSheetStore.getState().setSheet({
    ...useSheetStore.getState().sheet,
    columns: [...useSheetStore.getState().sheet.columns, dropdown],
  });
  const couldUndo = useSheetStore.getState().canUndo();
  useSheetStore.getState().setGroupBy([dropdown.id]);
  assert.equal(useSheetStore.getState().canUndo(), couldUndo, "grouping entered the undo stack");
});

// ---------------------------------------------------------------------------
// §6.2 / §12.8 period bands
// ---------------------------------------------------------------------------

test("a period band is a COMMIT — it travels with the file and undoes", () => {
  // ⚠ Unlike grouping, a filter or a freeze. A band is something you assert
  // about the programme, not a way of looking at it, so it belongs on the undo
  // stack next to the cells.
  reset();
  useSheetStore.getState().addPeriodBand({ from: "2026-01-05", to: "2026-01-16", label: "Mobilisation" });

  assert.equal(useSheetStore.getState().sheet.periodBands.length, 1);
  assert.equal(useSheetStore.getState().sheet.periodBands[0].label, "Mobilisation");

  // ⚠ The round trip IS the assertion. `canUndo()` is a boolean and the fixture
  // has already committed four row inserts, so it reads `true` either way —
  // comparing it before and after proves nothing at all about this edit.
  useSheetStore.getState().undo();
  assert.equal(useSheetStore.getState().sheet.periodBands.length, 0, "one undo did not remove it");

  useSheetStore.getState().redo();
  assert.equal(useSheetStore.getState().sheet.periodBands.length, 1, "and redo brings it back");
});

test("bands update and delete by index", () => {
  reset();
  const st = () => useSheetStore.getState();
  st().addPeriodBand({ from: "2026-01-05", to: "2026-01-09", label: "One" });
  st().addPeriodBand({ from: "2026-01-12", to: "2026-01-16", label: "Two" });

  st().updatePeriodBand(1, { label: "Renamed" });
  assert.deepEqual(st().sheet.periodBands.map((b) => b.label), ["One", "Renamed"]);

  st().deletePeriodBand(0);
  assert.deepEqual(st().sheet.periodBands.map((b) => b.label), ["Renamed"], "the wrong band went");
});

test("⚠ setCells is ONE undo step, however many cells it writes (§2.2)", () => {
  // The other half of the drag fix. `scheduleMove.test.ts` proves ONE batch is
  // requested; this proves a batch is one commit. Either alone would pass while
  // the gesture still took two undo presses.
  reset();
  const st = () => useSheetStore.getState();
  const rowId = st().sheet.rows[0].id;
  const cols = st().sheet.columns;
  const a = cols[0].id;
  const b = cols[1].id;

  st().setCells([
    { rowId, columnId: a, value: "one" },
    { rowId, columnId: b, value: "two" },
  ]);
  assert.equal(st().sheet.rows[0].cells[a], "one");
  assert.equal(st().sheet.rows[0].cells[b], "two");

  st().undo();
  const after = st().sheet.rows.find((r) => r.id === rowId)!;
  assert.notEqual(after.cells[a], "one", "one undo did not take back the whole batch");
  assert.notEqual(after.cells[b], "two", "the second cell survived a single undo");
});

test("a setCells batch that changes nothing stays off the undo stack", () => {
  // Matches `setCell`. A no-op drag must not cost the user an undo press that
  // then appears to do nothing.
  reset();
  const st = () => useSheetStore.getState();
  const rowId = st().sheet.rows[0].id;
  const colId = st().sheet.columns[0].id;
  const existing = st().sheet.rows[0].cells[colId];

  const before = JSON.stringify(st().sheet);
  st().setCells([{ rowId, columnId: colId, value: existing as never }]);
  assert.equal(JSON.stringify(st().sheet), before, "an unchanged write still committed");
});

test("⚠ §3.8 — applying a standard is ONE undo step, however many rules it carries", () => {
  // The same rule `setCells` follows (§2.2). Applying an eight-rule standard and
  // then pressing undo eight times to get back is not an undo of what the user
  // actually did.
  reset();
  const st = () => useSheetStore.getState();
  st().addRule();
  const mine = st().sheet.formatRules.length;

  const standard = createRuleSet("House style", [
    FormatRuleSchema.parse({ id: newId("rule"), name: "a", format: { background: "#f00" } }),
    FormatRuleSchema.parse({ id: newId("rule"), name: "b", format: { bold: true } }),
    FormatRuleSchema.parse({ id: newId("rule"), name: "c", format: { italic: true } }),
  ]);

  assert.equal(st().applyRuleSet(standard), 3, "reports what landed");
  assert.equal(st().sheet.formatRules.length, mine + 3);

  st().undo();
  assert.equal(st().sheet.formatRules.length, mine, "one undo took back the whole set");
});

test("⚠ §3.8 — a standard ADDS: the sheet's own rules survive and keep precedence", () => {
  reset();
  const st = () => useSheetStore.getState();
  const id = st().addRule();
  st().updateRule(id, { name: "mine" });

  st().applyRuleSet(
    createRuleSet("theirs", [FormatRuleSchema.parse({ id: newId("rule"), name: "theirs" })]),
  );
  const names = st().sheet.formatRules.map((r) => r.name);
  assert.ok(names.includes("mine"), "the sheet's own rule was not lost on import");
  assert.equal(names[0], "mine", "and still resolves first");
});

/**
 * ⚠ **D14 — the sibling order key, tested at the CALL SITES.**
 *
 * `model/rowOrder.test.ts` proves the helpers are right. That says nothing about
 * whether the store reaches for them, and three of the four bugs found in this
 * product last session sat under a passing test of a correct component that nothing
 * called. So every one of these drives a real store mutation and then asks the
 * sheet, rather than the helper, whether the invariant holds.
 */

const wellFormed = (why: string) =>
  assert.ok(ordersWellFormed(useSheetStore.getState().sheet.rows), why);

test("⚠ the invariant check can FAIL on a real store sheet — the control", () => {
  // Without this, every assertion below could be passing over a predicate that
  // returns true for anything. Break one key by hand and the probe must notice.
  const s = reset();
  const rows = [...s.sheet.rows];
  rows[1] = { ...rows[1]!, order: rows[0]!.order };
  useSheetStore.setState({ sheet: { ...s.sheet, rows } });
  assert.equal(ordersWellFormed(useSheetStore.getState().sheet.rows), false);
});

test("addRow keys each new row after the one it follows", () => {
  reset();
  wellFormed("four appended rows");
  const ids = rowIds();
  // Insert between the first and second, which is where an index would collide.
  useSheetStore.getState().addRow(ids[0]);
  wellFormed("a row inserted mid-sheet");
  const after = rowIds();
  assert.equal(after.length, 5);
  assert.equal(after[1], useSheetStore.getState().sheet.rows[1]!.id);
});

test("⚠ repeated insertion at the SAME point stays ordered — the concurrent case, serially", () => {
  const s = reset();
  const anchor = rowIds()[0]!;
  for (let i = 0; i < 30; i++) s.addRow(anchor);
  wellFormed("thirty rows inserted at one point");
  assert.equal(useSheetStore.getState().sheet.rows.length, 34);
});

test("indent, outdent and move all leave the sheet well formed", () => {
  const s = reset();
  const ids = rowIds();
  s.indent(ids[1]!);
  wellFormed("after indent");
  s.indent(ids[2]!);
  wellFormed("after a second indent");
  s.outdent(ids[2]!);
  wellFormed("after outdent");
  s.moveRow(ids[3]!, -1);
  wellFormed("after moveRow");
  s.moveRow(ids[3]!, 1);
  wellFormed("after moving it back");
});

test("⚠ an indented row becomes its new parent's LAST child, not its first", () => {
  // ⚠ The fixture is long because `indent` only adopts the nearest row ABOVE at the
  // SAME level, and a top-level row whose predecessor is deeper cannot be indented
  // at all (`ancestorsOf` never yields `null`, so the scan breaks immediately). That
  // is pre-existing behaviour, not D14's — noted rather than worked around, and the
  // shortest sequence that reaches a parent which already HAS children is this one.
  const s = reset();
  const ids = rowIds();
  s.indent(ids[1]!); //            ids[1] becomes a child of ids[0]
  const a = s.addRow(ids[1]!); //  a sibling of ids[1], so also under ids[0]
  s.indent(a); //                  a becomes the first child of ids[1]
  const b = s.addRow(a); //        b joins it, second
  const c = s.addRow(ids[1]!); //  c sits under ids[0], after that whole subtree
  s.indent(c); //                  and now adopts ids[1], which already has two

  const rows = useSheetStore.getState().sheet.rows;
  const kids = rows.filter((r) => r.parentId === ids[1]);
  assert.deepEqual(kids.map((r) => r.id), [a, b, c], "indent did not append");
  assert.ok(kids[0]!.order < kids[1]!.order, "the second child was keyed above the first");
  assert.ok(kids[1]!.order < kids[2]!.order, "the indented row was not keyed last");
  wellFormed("after indenting into a populated parent");
});

test("⚠ an outdented row is keyed after the parent it LEFT, not at the end", () => {
  // Otherwise a task outdented out of the first phase of a fifty-phase programme
  // sorts below the last one, and only the array is holding it in place.
  const s = reset();
  const ids = rowIds();
  s.indent(ids[1]!);
  s.outdent(ids[1]!);
  const rows = useSheetStore.getState().sheet.rows;
  const byId = (id: RowId) => rows.find((r) => r.id === id)!;
  assert.equal(byId(ids[1]!).parentId, null);
  assert.ok(byId(ids[0]!).order < byId(ids[1]!).order);
  assert.ok(byId(ids[1]!).order < byId(ids[2]!).order, "it sorted past its old neighbours");
  wellFormed("after the round trip");
});

test("⚠ a paste that adds rows keys them, indentation and all", () => {
  const s = reset();
  const ids = rowIds();
  const report = s.pasteAt("Phase\n\tTask one\n\tTask two\nPhase two", ids[3]!, nameCol());
  assert.ok(report.rowsAdded > 0, "the fixture added no rows — it proves nothing");
  wellFormed("after a paste with hierarchy");
});

test("⚠ undo and redo cannot leave the sheet mis-keyed", () => {
  // Undo restores a whole previous sheet rather than replaying an inverse, so it
  // is a path that could reinstate keys from before a repair.
  const s = reset();
  const ids = rowIds();
  s.addRow(ids[0]!);
  s.indent(ids[2]!);
  s.undo();
  wellFormed("after undo");
  s.redo();
  wellFormed("after redo");
});

test("⚠ an ordinary setCell does NOT re-key anything", () => {
  // The repair runs on every commit. If it churned keys it would put a structural
  // op on the wire for every keystroke — and `reconcileOrders` returning the same
  // array is what keeps that from happening.
  const s = reset();
  const before = useSheetStore.getState().sheet.rows;
  s.setCell(rowIds()[0]!, nameCol(), "Excavate");
  const after = useSheetStore.getState().sheet.rows;
  assert.deepEqual(after.map((r) => r.order), before.map((r) => r.order));
});

/**
 * ⚠ **Rows arriving from the room — `spec.md` §13.3's structural half.**
 *
 * The claim is convergence: two clients that receive the same ops in different
 * orders must show the same programme. That cannot be checked by asserting what one
 * apply does, so the last test here replays a shuffled op log against the real store
 * and compares what the grid would draw.
 */

/** What the grid shows: every row in tree order, which is what a person compares. */
const renderOrder = (): string[] =>
  arrange(useSheetStore.getState().sheet).map((a) => a.row.id);

/** A sheet with fixed ids, so two runs start identical. */
function seeded(): void {
  const base = createScheduleSheet("Convergence");
  useSheetStore.getState().setSheet({
    ...base,
    rows: [
      { id: "row_aaaaaaaaaaaaaaaaaaaaa1" as RowId, parentId: null, order: "n", cells: {} },
      { id: "row_aaaaaaaaaaaaaaaaaaaaa2" as RowId, parentId: null, order: "t", cells: {} },
    ],
  });
}

test("a remote row is CREATED where its key says, not where it arrived", () => {
  seeded();
  useSheetStore.getState().applyRemoteRow({
    rowId: "row_bbbbbbbbbbbbbbbbbbbbb1" as RowId,
    parentId: null,
    order: "q", // between n and t
  });
  assert.deepEqual(renderOrder().map((id) => id.slice(-2)), ["a1", "b1", "a2"]);
  wellFormed("after a remote insert");
});

test("a remote row op RE-PARENTS an existing row without duplicating it", () => {
  seeded();
  const s = useSheetStore.getState();
  s.applyRemoteRow({
    rowId: "row_aaaaaaaaaaaaaaaaaaaaa2" as RowId,
    parentId: "row_aaaaaaaaaaaaaaaaaaaaa1" as RowId,
    order: "n",
  });
  const rows = useSheetStore.getState().sheet.rows;
  assert.equal(rows.length, 2, "the row was duplicated rather than moved");
  assert.equal(rows.find((r) => r.id.endsWith("a2"))!.parentId, "row_aaaaaaaaaaaaaaaaaaaaa1");
});

test("⚠ a remote row op is NOT undoable — it is not this person's edit", () => {
  seeded();
  const s = useSheetStore.getState();
  const before = useSheetStore.getState().past.length;
  s.applyRemoteRow({ rowId: "row_ccccccccccccccccccccc1" as RowId, parentId: null, order: "w" });
  assert.equal(useSheetStore.getState().past.length, before, "a colleague's row reached the undo stack");
  assert.equal(useSheetStore.getState().dirty, true, "the cache did not record the room edge");
});

test("⚠ a remote delete takes the subtree, so no row is orphaned into invisibility", () => {
  seeded();
  const s = useSheetStore.getState();
  s.applyRemoteRow({
    rowId: "row_ddddddddddddddddddddd1" as RowId,
    parentId: "row_aaaaaaaaaaaaaaaaaaaaa1" as RowId,
    order: "n",
  });
  assert.equal(useSheetStore.getState().sheet.rows.length, 3);
  s.applyRemoteRowDelete("row_aaaaaaaaaaaaaaaaaaaaa1" as RowId);
  const rows = useSheetStore.getState().sheet.rows;
  assert.deepEqual(rows.map((r) => r.id.slice(-2)), ["a2"], "a child survived its parent");
});

test("⚠ two clients receiving the same ops in ANY order see the same programme", () => {
  // The convergence claim, driven through the real store rather than the helper.
  // ⚠ Deterministic shuffle: a test that fails once a fortnight on a seed nobody
  // recorded is worse than no test.
  const ops = [
    { rowId: "row_ccccccccccccccccccccc1" as RowId, parentId: null, order: "q" },
    { rowId: "row_ccccccccccccccccccccc2" as RowId, parentId: null, order: "w" },
    { rowId: "row_ccccccccccccccccccccc3" as RowId, parentId: "row_aaaaaaaaaaaaaaaaaaaaa1" as RowId, order: "n" },
    { rowId: "row_ccccccccccccccccccccc4" as RowId, parentId: "row_aaaaaaaaaaaaaaaaaaaaa1" as RowId, order: "g" },
    // ⚠ The same key as ccccc1, which two clients inserting between the same
    // neighbours really do mint. The id tie-break is the only thing settling it.
    { rowId: "row_ccccccccccccccccccccc5" as RowId, parentId: null, order: "q" },
    { rowId: "row_aaaaaaaaaaaaaaaaaaaaa2" as RowId, parentId: "row_ccccccccccccccccccccc2" as RowId, order: "n" },
  ];

  let seed = 0x51de_0730;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  seeded();
  for (const op of ops) useSheetStore.getState().applyRemoteRow(op);
  const expected = renderOrder();
  // Two seeded rows plus five created; the sixth op re-parents one that exists.
  assert.equal(expected.length, 7, "the fixture lost a row — it proves nothing");

  for (let run = 0; run < 40; run += 1) {
    const shuffled = [...ops];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
    }
    seeded();
    for (const op of shuffled) useSheetStore.getState().applyRemoteRow(op);
    assert.deepEqual(
      renderOrder(),
      expected,
      `run ${run} diverged: ${shuffled.map((o) => o.rowId.slice(-2)).join(",")}`,
    );
  }
});

/** Three sibling rows with well-formed D14 keys. */
function threeRows() {
  const base = createScheduleSheet("Insert above");
  useSheetStore.getState().setSheet({
    ...base,
    rows: [
      { id: "row_ins1" as RowId, parentId: null, order: "n", cells: {} },
      { id: "row_ins2" as RowId, parentId: null, order: "t", cells: {} },
      { id: "row_ins3" as RowId, parentId: null, order: "x", cells: {} },
    ],
  });
}

test("⚠ addRow inserts ABOVE the reference row, as a sibling of it", () => {
  // The position a person means when they right-click a row and say "insert above".
  threeRows();
  const target = useSheetStore.getState().sheet.rows[1]!;
  const id = useSheetStore.getState().addRow(target.id, "above");

  const after = useSheetStore.getState().sheet.rows;
  const newIndex = after.findIndex((r) => r.id === id);
  const targetIndex = after.findIndex((r) => r.id === target.id);
  assert.ok(newIndex < targetIndex, "the row landed below its reference");
  assert.equal(after[newIndex]!.parentId, target.parentId, "the row is not a sibling of its reference");
  // ⚠ D14: the KEY must sort before the reference too, or two clients disagree
  // about the order the moment they sync — the array alone is not the order.
  assert.ok(after[newIndex]!.order < target.order, "the order key did not sort above");
  assert.ok(ordersWellFormed(after), "the keys are not well formed");
});

test("addRow still defaults to BELOW — every existing caller meant that", () => {
  threeRows();
  const target = useSheetStore.getState().sheet.rows[0]!;
  const id = useSheetStore.getState().addRow(target.id);
  const after = useSheetStore.getState().sheet.rows;
  assert.ok(after.findIndex((r) => r.id === id) > after.findIndex((r) => r.id === target.id));
});

test("⚠ inserting above the FIRST row works — there is no sibling above it", () => {
  threeRows();
  const first = useSheetStore.getState().sheet.rows[0]!;
  const id = useSheetStore.getState().addRow(first.id, "above");
  const after = useSheetStore.getState().sheet.rows;
  assert.equal(after[0]!.id, id, "the new row is not at the top");
  assert.ok(ordersWellFormed(after), "the order keys are not well formed");
});

// ---------------------------------------------------------------------------
// §3.3's drag-to-reorder — `moveRowTo`, the destination-taking move.
//
// ⚠ **These are ordering-shaped, so each one was mutation-tested**: the rule was
// broken in the source and the test confirmed red before being trusted. A suite
// that has only ever been green says nothing about whether it is looking.
// ---------------------------------------------------------------------------

/** A phase with two children, then two loose rows. Returns ids in array order. */
function phaseFixture() {
  useSheetStore.getState().newSheet();
  const s = () => useSheetStore.getState();
  const a = s().addRow(); //        phase A
  const b = s().addRow(a); //       becomes A's child
  s().indent(b);
  const c = s().addRow(b); //       joins b under A
  const d = s().addRow(a); //       loose row after A's subtree
  const e = s().addRow(d); //       another loose row
  return { a, b, c, d, e };
}

const order = (): string[] => useSheetStore.getState().sheet.rows.map((r) => r.id);
const parentOf = (id: string) =>
  useSheetStore.getState().sheet.rows.find((r) => r.id === id)!.parentId;

test("⚠ moveRowTo carries the row's SUBTREE — a phase never leaves its children", () => {
  const { a, b, c, e } = phaseFixture();
  // Control: the fixture really does have A above its two children.
  assert.deepEqual(order().slice(0, 3), [a, b, c], "fixture is not the shape assumed");

  useSheetStore.getState().moveRowTo(a as never, { after: e as never });

  const after = order();
  assert.deepEqual(after.slice(-3), [a, b, c], "the phase moved without its children");
  assert.equal(parentOf(b), a, "a child was orphaned");
  assert.equal(parentOf(c), a, "a child was orphaned");
  assert.ok(ordersWellFormed(useSheetStore.getState().sheet.rows));
});

test("⚠⚠ a move to a destination is ONE commit — one undo puts it back", () => {
  // The whole reason `moveRowTo` exists. Reaching the same place by repeating the
  // one-step `moveRow` would cost one undo step per step travelled, so a single
  // undo would leave the row stranded somewhere nobody chose.
  const { a, e } = phaseFixture();
  const before = order();
  const depth = useSheetStore.getState().past.length;

  useSheetStore.getState().moveRowTo(a as never, { after: e as never });
  assert.notDeepEqual(order(), before, "the move did nothing — the test proves nothing");
  assert.equal(
    useSheetStore.getState().past.length,
    depth + 1,
    "the move cost more than one undo step — it was not one commit",
  );

  useSheetStore.getState().undo();
  assert.deepEqual(order(), before, "one undo did not restore the order — it was not one commit");
});

test("⚠ dropping BEFORE a child reparents into that phase", () => {
  const { a, b, d } = phaseFixture();
  assert.equal(parentOf(d), null, "control: d starts top-level");

  useSheetStore.getState().moveRowTo(d as never, { before: b as never });

  assert.equal(parentOf(d), a, "the drop did not adopt the anchor's parent");
  assert.deepEqual(order().slice(0, 2), [a, d], "it did not land above the anchor");
  assert.ok(ordersWellFormed(useSheetStore.getState().sheet.rows));
});

test("⚠ `after` lands past the anchor's whole SUBTREE, not between it and its children", () => {
  const { a, b, c, e } = phaseFixture();
  useSheetStore.getState().moveRowTo(e as never, { after: a as never });

  assert.deepEqual(order().slice(0, 4), [a, b, c, e], "it landed inside the phase");
  assert.equal(parentOf(e), null, "it should be a sibling of the phase, not a child");
});

test("⚠ `endOf` appends as the last CHILD — the case a drag cannot express", () => {
  const { a, b, c, e } = phaseFixture();
  useSheetStore.getState().moveRowTo(e as never, { endOf: a as never });

  assert.deepEqual(order().slice(0, 4), [a, b, c, e], "it is not last in the phase");
  assert.equal(parentOf(e), a, "it did not become a child");
  assert.ok(ordersWellFormed(useSheetStore.getState().sheet.rows));
});

test("⚠ a row cannot be moved INSIDE its own subtree — declined, not clamped", () => {
  const { a, b } = phaseFixture();
  const before = order();
  // ⚠ The undo STACK DEPTH, not `undo()`. Calling undo here would walk back into
  // the fixture's own `addRow` commits and change the order whether or not the
  // declined move committed — a probe that reports red for the wrong reason is
  // no better than one that reports green for the wrong reason.
  const depth = useSheetStore.getState().past.length;

  useSheetStore.getState().moveRowTo(a as never, { before: b as never });

  assert.deepEqual(order(), before, "the phase was moved inside itself");
  assert.equal(useSheetStore.getState().past.length, depth, "a declined move cost an undo step");
});

test("⚠⚠ dropping a row where it ALREADY sits costs no commit", () => {
  // The key minters return a FRESH key every call, so a no-op detected after
  // minting is not detected at all: the row gets a new key, a commit, a history
  // entry and a wire diff for an edit that moved nothing.
  const { d, e } = phaseFixture();
  const keyBefore = useSheetStore.getState().sheet.rows.find((r) => r.id === d)!.order;

  useSheetStore.getState().moveRowTo(d as never, { before: e as never });

  const keyAfter = useSheetStore.getState().sheet.rows.find((r) => r.id === d)!.order;
  assert.equal(keyAfter, keyBefore, "a no-op drop re-keyed the row");
  // The control: a drop that DOES move it must change the key, or the assertion
  // above would pass against a store that never re-keys anything.
  useSheetStore.getState().moveRowTo(d as never, { endOf: null });
  assert.notEqual(
    useSheetStore.getState().sheet.rows.find((r) => r.id === d)!.order,
    keyBefore,
    "the control failed — this probe cannot detect a re-key",
  );
});

test("swapping two adjacent siblings leaves the keys well formed", () => {
  // ⚠ **This does NOT pin the `rest`-versus-`sheet.rows` keying**, and saying so
  // matters more than the test does. Building the key against the whole sheet
  // instead was tried here deliberately and this suite stayed green — `commit`'s
  // `reconcileOrders` repairs a mis-keyed row before anything can observe it. The
  // note on `moveRowTo` records what that construction is actually worth.
  const { d, e } = phaseFixture();
  useSheetStore.getState().moveRowTo(e as never, { before: d as never });
  const rows = useSheetStore.getState().sheet.rows;
  assert.ok(ordersWellFormed(rows), "the keys are not well formed after a sibling swap");
  assert.ok(
    rows.findIndex((r) => r.id === e) < rows.findIndex((r) => r.id === d),
    "the swap did not happen",
  );
});

/* ─── §16.2's Build quantity link ─────────────────────────────────────────── */

/**
 * ⚠⚠ **These pin the rule that the pure module cannot: the STORE must not rewrite either.**
 * `model/quantityBinding.ts` has no path that writes `accepted` — but the store could have one,
 * and §16.2's promise is about what the *product* does, not what one module does.
 */

const QTY_LINK = {
  id: "bld-5",
  name: "Blockwork to sub-contract",
  measure: "volume" as const,
  value: 12.5,
  unit: "m³",
  basisText: "measured on the wall's CENTRE LINE, gross — no deduction for openings",
  elementCount: 3,
  phase: "Existing" as const,
};

const qtyDoc = (over: Partial<typeof QTY_LINK> = {}) =>
  JSON.stringify({
    schemaVersion: 1,
    project: { name: "Riverside House", number: "2401" },
    links: [{ ...QTY_LINK, ...over }],
  });

function addQuantityColumn() {
  const col = createColumn("Quantity", "quantity");
  useSheetStore.getState().setSheet({
    ...useSheetStore.getState().sheet,
    columns: [...useSheetStore.getState().sheet.columns, col],
  });
  return col.id;
}

/** A sheet with a quantity column and a row bound to Build's link. */
function boundSheet() {
  reset();
  addQuantityColumn();
  const col = useSheetStore.getState().sheet.columns.find((c) => c.type === "quantity")!.id;
  const row = rowIds()[0];
  useSheetStore.getState().bindQuantity(row, col, QTY_LINK);
  return { row, col };
}

test("§16.2 — a bound row carries Build's quantity, and it is NOT in the row's cells", () => {
  // A5 reserves `cells` for authored values. A quantity is neither authored here nor derivable
  // here, so it lives in a binding — and if it ever appears in `cells`, a fill or a paste can
  // overwrite a number the model owns.
  const { row, col } = boundSheet();
  const sheet = useSheetStore.getState().sheet;
  assert.equal(sheet.quantityBindings.length, 1);
  assert.equal(sheet.quantityBindings[0].accepted.value, 12.5);
  assert.equal(sheet.rows.find((r) => r.id === row)!.cells[col], undefined);
});

test("⚠⚠ §16.2 — importing a CHANGED quantity flags the row and does not rewrite it", () => {
  const { row, col } = boundSheet();
  const outcome = useSheetStore.getState().importQuantities(qtyDoc({ value: 31.75 }));
  assert.ok(!("refused" in outcome));
  assert.equal(outcome.report.flagged.length, 1);

  const binding = useSheetStore
    .getState()
    .sheet.quantityBindings.find((b) => b.rowId === row && b.columnId === col)!;
  // The row is still worth what it was worth.
  assert.equal(binding.accepted.value, 12.5);
  assert.equal(binding.incoming?.value, 31.75);
});

test("⚠ §16.2 — accepting is the only thing that moves it, and it is undoable", () => {
  const { row, col } = boundSheet();
  useSheetStore.getState().importQuantities(qtyDoc({ value: 31.75 }));
  useSheetStore.getState().acceptQuantity(row, col);
  const after = () =>
    useSheetStore.getState().sheet.quantityBindings.find((b) => b.rowId === row)!;
  assert.equal(after().accepted.value, 31.75);
  assert.equal(after().incoming, undefined);

  // ⚠ Through `commit`, like every other local mutation — accepting a quantity is an edit
  // somebody made and `Ctrl+Z` has to reach it.
  useSheetStore.getState().undo();
  assert.equal(after().accepted.value, 12.5);
  assert.equal(after().incoming?.value, 31.75);
});

test("⚠ §16.2 — an import that binds NOTHING changes no quantity, and says what it saw", () => {
  // The rule that makes an import safe to run: it only ever touches bindings that already exist.
  reset();
  addQuantityColumn();
  const outcome = useSheetStore.getState().importQuantities(qtyDoc());
  assert.ok(!("refused" in outcome));
  assert.equal(useSheetStore.getState().sheet.quantityBindings.length, 0);
  assert.deepEqual(
    outcome.report.unbound.map((u) => u.linkId),
    ["bld-5"],
  );
});

test("⚠ §16.2 — re-binding REPLACES, so one cell never holds two quantities", () => {
  const { row, col } = boundSheet();
  useSheetStore.getState().bindQuantity(row, col, { ...QTY_LINK, id: "bld-9", value: 4 });
  const bindings = useSheetStore.getState().sheet.quantityBindings;
  assert.equal(bindings.length, 1);
  assert.equal(bindings[0].linkId, "bld-9");
});

test("⚠ a file that is not a quantity document is REFUSED as a value, not thrown", () => {
  boundSheet();
  const outcome = useSheetStore.getState().importQuantities("{}");
  assert.ok("refused" in outcome);
  // ⚠ And nothing moved.
  assert.equal(useSheetStore.getState().sheet.quantityBindings[0].accepted.value, 12.5);
});

test("⚠ a quantity column is one the user never authors (A5)", () => {
  // The gate that makes the whole design safe: `isDerived` already refuses an edit, so the
  // quantity column needed no second refusal path. If `quantity` ever leaves
  // DERIVED_COLUMN_TYPES, this fails rather than the grid silently becoming editable.
  assert.equal(isDerived("quantity"), true);
});

// ── §8.3's cost allocations, added 2026-08-12 ────────────────────────────────

test("⚠ emptying a row's cost split REMOVES the key rather than leaving []", () => {
  // Both read the same to `rollUpByCostCode`, but an empty array survives into
  // the `.ammg` and accumulates one dead key per row anybody ever coded and
  // uncoded. `unassign` follows the same rule for assignments.
  const sheet = createScheduleSheet("Programme");
  const row = { id: "row_cc0000000000000001" as RowId, parentId: null, order: "n", cells: {} };
  useSheetStore.getState().setSheet({ ...sheet, rows: [row] });

  const store = useSheetStore.getState();
  store.setCostAllocation(row.id as RowId, [{ codeId: "cc_1", share: 100 }]);
  assert.deepEqual(
    Object.keys(useSheetStore.getState().sheet.costAllocations),
    [String(row.id)],
    "the split was not stored",
  );

  store.setCostAllocation(row.id as RowId, []);
  assert.deepEqual(Object.keys(useSheetStore.getState().sheet.costAllocations), []);
});

test("⚠ a split is replaced WHOLESALE, and it undoes as one step", () => {
  // A split is a set of shares read together; an "add one code" mutation invites
  // a caller to leave the total at 130% one call at a time.
  const sheet = createScheduleSheet("Programme");
  const row = { id: "row_cc0000000000000002" as RowId, parentId: null, order: "n", cells: {} };
  useSheetStore.getState().setSheet({ ...sheet, rows: [row] });
  useSheetStore.setState({ past: [], future: [] });

  const store = useSheetStore.getState();
  store.setCostAllocation(row.id as RowId, [{ codeId: "cc_1", share: 100 }]);
  store.setCostAllocation(row.id as RowId, [
    { codeId: "cc_2", share: 60 },
    { codeId: "cc_3", share: 40 },
  ]);
  assert.equal(useSheetStore.getState().sheet.costAllocations[String(row.id)].length, 2);

  // ⚠ Routed through `commit`, so it undoes — the whole reason the panel does not
  // mutate the sheet directly.
  useSheetStore.getState().undo();
  assert.deepEqual(
    useSheetStore.getState().sheet.costAllocations[String(row.id)],
    [{ codeId: "cc_1", share: 100 }],
    "the split did not undo to its previous state",
  );
});

// ── §5.6's fragnet insertion, added 2026-08-12 ───────────────────────────────

/** A scheduled sheet with one row, one scenario forked from it, one fragnet. */
function withFragnet() {
  const base = createScheduleSheet("Programme");
  const nameCol = base.columns[0].id;
  const durCol = base.columns.find((c) => c.system === "duration")!.id;
  const row = {
    id: "row_fg0000000000000001" as RowId,
    parentId: null,
    order: "n",
    cells: { [nameCol]: "Erect steel", [durCol]: "5d" },
  };
  useSheetStore.getState().setSheet({ ...base, rows: [row] });

  const scenario = useSheetStore.getState().forkScenario("What-if", "2026-08-12T00:00:00Z");
  const fragnet = FragnetSchema.parse({
    id: newId("fragnet"),
    name: "Late steel delivery",
    note: "",
    rows: [
      { localId: "wait", name: "Await steel", duration: "10d", after: [] },
      { localId: "erect", name: "Re-erect", duration: "3d", after: ["wait"] },
    ],
  });
  useSheetStore.getState().setSheet({
    ...useSheetStore.getState().sheet,
    fragnets: [fragnet],
  });
  return { rowId: String(row.id), scenarioId: scenario.id, fragnetId: fragnet.id };
}

test("⚠⚠ a fragnet insertion records the effect on the project finish", () => {
  const { rowId, scenarioId, fragnetId } = withFragnet();
  const record = useSheetStore
    .getState()
    .insertFragnet(fragnetId, scenarioId, rowId, "Steel delay", "2026-08-12T01:00:00Z");

  assert.ok(record, "no impact record returned");
  assert.equal(record.name, "Steel delay");
  assert.equal(record.insertedRowIds.length, 2);
  assert.equal(record.blocked, "");
  // ⚠ Ten days of waiting plus three of re-erecting, hung off a five-day row, has
  // to push the finish out. A delta of 0 would mean the fragnet delayed nothing.
  assert.ok(record.deltaDays > 0, `the finish did not move: ${JSON.stringify(record)}`);
  assert.notEqual(record.projectFinishBefore, record.projectFinishAfter);
});

test("⚠⚠ the rows land in the SCENARIO, and the live programme is untouched", () => {
  // §5.6 and §8.6 both say "in a scenario first" — a delay event is a hypothesis
  // until somebody accepts it, and §4.10's merge is how it stops being one.
  const { rowId, scenarioId, fragnetId } = withFragnet();
  const liveBefore = useSheetStore.getState().sheet.rows.length;

  useSheetStore.getState().insertFragnet(fragnetId, scenarioId, rowId, "", "2026-08-12T01:00:00Z");

  const s = useSheetStore.getState().sheet;
  assert.equal(s.rows.length, liveBefore, "the fragnet reached the live programme");
  assert.equal(s.scenarios.find((x) => x.id === scenarioId)!.rows.length, liveBefore + 2);
});

test("⚠ the record and the rows land in ONE commit — §5.6's 'captured together'", () => {
  const { rowId, scenarioId, fragnetId } = withFragnet();
  useSheetStore.setState({ past: [], future: [] });

  useSheetStore.getState().insertFragnet(fragnetId, scenarioId, rowId, "", "2026-08-12T01:00:00Z");
  assert.equal(useSheetStore.getState().sheet.impacts.length, 1);

  // ⚠ One undo takes both back. A project finish that moved and a set of rows
  // that appeared are two facts; the record is the claim one caused the other,
  // and it is worthless if they can come apart.
  useSheetStore.getState().undo();
  const s = useSheetStore.getState().sheet;
  assert.equal(s.impacts.length, 0, "the impact record survived the undo");
  assert.equal(s.scenarios.find((x) => x.id === scenarioId)!.rows.length, 1);
});

test("an unknown fragnet or scenario returns null rather than half-inserting", () => {
  const { rowId, scenarioId, fragnetId } = withFragnet();
  assert.equal(
    useSheetStore.getState().insertFragnet("frg_nope", scenarioId, rowId, "", "2026-08-12T01:00:00Z"),
    null,
  );
  assert.equal(
    useSheetStore.getState().insertFragnet(fragnetId, "scn_nope", rowId, "", "2026-08-12T01:00:00Z"),
    null,
  );
  assert.equal(useSheetStore.getState().sheet.impacts.length, 0);
});

test("⚠⚠ the BEFORE is the scenario, not live — a scenario's own changes are not the fragnet's", () => {
  /**
   * ⚠ **Added because a mutation survived.** The other fragnet tests fork an
   * UNTOUCHED scenario, so live and scenario schedule identically and measuring
   * against the wrong one is invisible. This scenario is already three days
   * longer than live before the fragnet goes in: measuring against live would
   * fold that three days into the delay event's impact and blame the fragnet for
   * a change somebody else made.
   */
  const { rowId, scenarioId, fragnetId } = withFragnet();
  const durCol = useSheetStore.getState().sheet.columns.find((c) => c.system === "duration")!.id;

  // Stretch the scenario's own copy of the row from 5d to 8d.
  const s0 = useSheetStore.getState().sheet;
  useSheetStore.getState().setSheet({
    ...s0,
    scenarios: s0.scenarios.map((x) =>
      x.id === scenarioId
        ? { ...x, rows: x.rows.map((r) => ({ ...r, cells: { ...r.cells, [durCol]: "8d" } })) }
        : x,
    ),
  });

  const record = useSheetStore
    .getState()
    .insertFragnet(fragnetId, scenarioId, rowId, "", "2026-08-12T01:00:00Z")!;

  /**
   * ⚠ Assert the BASELINE the record used, not an arithmetic bound. The first
   * version guessed a threshold in working days while `deltaDays` counts
   * calendar days, and failed on correct output — the figure was right and my
   * expectation was wrong. Comparing `projectFinishBefore` against the two
   * candidate finishes is exact and needs no arithmetic at all.
   */
  assert.equal(record.blocked, "");
  const live = useSheetStore.getState().sheet;
  const liveFinish = recomputeFinish(live);
  const scenarioFinish = recomputeFinish({
    ...live,
    rows: live.scenarios
      .find((x) => x.id === scenarioId)!
      .rows.filter((r) => !record.insertedRowIds.includes(String(r.id))),
  });
  assert.notEqual(liveFinish, scenarioFinish, "fixture: the scenario must already differ from live");
  assert.equal(
    record.projectFinishBefore,
    scenarioFinish,
    "the impact was measured against the LIVE finish, folding the scenario's own change into it",
  );
});

/** The project finish of a candidate sheet — the store's own recompute path. */
function recomputeFinish(sheet: Sheet): string {
  const before = useSheetStore.getState().sheet;
  useSheetStore.getState().setSheet(sheet);
  const finish = useSheetStore.getState().derived?.projectFinish ?? "";
  useSheetStore.getState().setSheet(before);
  return finish;
}

/**
 * §7.4's duration triangle, where it touches the STORE.
 *
 * ⚠ `engine/triangle.test.ts` covers the arithmetic. These cover the wiring —
 * that the mode is read off the row, that the duration CELL is what gets
 * rewritten (so `bridge.ts` and both CPM passes see it as they would a typed
 * edit), and above all that the two non-Fixed-Work modes move nothing.
 */

const assignmentOn = (over: Record<string, unknown> = {}) =>
  AssignmentSchema.parse({ id: newId("assignment"), resourceId: "res_x", ...over });

/** A one-row sheet with a stated duration and a chosen triangle mode. */
function triangleRow(mode: string, duration = "10d") {
  const s = reset();
  const id = rowIds()[0];
  s.setCell(id, colId("duration"), duration);
  s.setCell(id, colId("durationType"), mode);
  return id;
}

const durationOf = (id: RowId) =>
  useSheetStore.getState().sheet.rows.find((r) => r.id === id)!.cells[colId("duration")];

test("⚠⚠ Fixed Work SHORTENS the row when a resource is assigned (§7.4)", () => {
  const id = triangleRow("fixedWork");
  // One full-time unit already on it, so there is work to hold.
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  assert.equal(durationOf(id), "10d", "the first assignment establishes the work, it does not move");

  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  assert.equal(durationOf(id), "5d", "10d × 1 unit held at 2 units is 5d");
});

test("⚠⚠ Fixed Duration moves NOTHING — §7.4's default, and every old row reads as it", () => {
  const id = triangleRow("fixedDuration");
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  assert.equal(durationOf(id), "10d");
});

test("⚠ a row with NO mode set reads as Fixed Duration and does not move", () => {
  const s = reset();
  const id = rowIds()[0];
  s.setCell(id, colId("duration"), "10d");
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  assert.equal(durationOf(id), "10d");
});

test("⚠ Fixed Units moves nothing either — two of three modes hold the duration", () => {
  const id = triangleRow("fixedUnits");
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  assert.equal(durationOf(id), "10d");
});

test("⚠⚠ a NON-DRIVING assignment never shortens a Fixed Work row (§7.3)", () => {
  // Adding an inspector must not re-plan the job.
  const id = triangleRow("fixedWork");
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  useSheetStore.getState().assign(id, assignmentOn({ units: 100, driving: false }));
  assert.equal(durationOf(id), "10d");
});

test("⚠ unassigning back to one unit restores the duration", () => {
  const id = triangleRow("fixedWork");
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  const second = assignmentOn({ units: 100 });
  useSheetStore.getState().assign(id, second);
  assert.equal(durationOf(id), "5d");

  useSheetStore.getState().unassign(id, second.id);
  assert.equal(durationOf(id), "10d", "5d × 2 units held at 1 unit is 10d");
});

test("⚠⚠ removing the LAST driving resource leaves the duration standing", () => {
  const id = triangleRow("fixedWork");
  const only = assignmentOn({ units: 100 });
  useSheetStore.getState().assign(id, only);
  useSheetStore.getState().unassign(id, only.id);
  assert.equal(durationOf(id), "10d", "an unresourced Fixed Work row has no computable duration");
});

test("⚠ the rewrite lands as a canonical duration STRING, not a number", () => {
  // `bridge.ts` parses this cell; a bare number reads back as a duration nobody
  // typed, and `durationCell` has a scar about exactly that.
  const id = triangleRow("fixedWork");
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  useSheetStore.getState().assign(id, assignmentOn({ units: 300 }));
  assert.equal(typeof durationOf(id), "string");
});

test("⚠⚠ the moved duration reaches the ENGINE — the whole point of writing a cell", () => {
  // §7 changed no dates until this. If the rewrite did not go through the cell
  // the bridge reads, the row would shorten on screen and schedule as before.
  const id = triangleRow("fixedWork");
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  const before = useSheetStore.getState().derived?.tasks.get(String(id))?.finish;
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  const after = useSheetStore.getState().derived?.tasks.get(String(id))?.finish;
  assert.ok(before && after, "fixture: the row must schedule");
  assert.notEqual(before, after, "the CPM pass did not see the shortened duration");
});

test("⚠⚠ an ODD duration round-trips exactly — the compounding bug driving found", () => {
  /**
   * 5d at one unit, resourced to two, rounds to 3d. Re-deriving work from that
   * rounded duration reads it as 6, so removing the resource gave **6d** — the
   * programme came back LONGER than it started. Storing the work holds it at 5.
   *
   * ⚠ The original test used 10d → 5d → 10d, which divides exactly and passed
   * against the bug. Only an odd duration shows it.
   */
  const id = triangleRow("fixedWork", "5d");
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  assert.equal(durationOf(id), "5d");

  const second = assignmentOn({ units: 100 });
  useSheetStore.getState().assign(id, second);
  assert.equal(durationOf(id), "3d", "5 person-days over 2 units, rounded");

  useSheetStore.getState().unassign(id, second.id);
  assert.equal(durationOf(id), "5d", "the work was held at 5, not re-derived as 6");
});

test("⚠ the work is recorded on the first assignment, before anything moves", () => {
  const id = triangleRow("fixedWork", "5d");
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  const work = useSheetStore.getState().sheet.rows.find((r) => r.id === id)!.cells[colId("work")];
  assert.equal(work, 5, "5 days at one unit is 5 person-days");
});

test("⚠⚠ a duration edited by hand WINS over the stored work", () => {
  // Otherwise the next assignment silently undoes the edit, restoring a
  // duration the user deliberately changed.
  const id = triangleRow("fixedWork", "10d");
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  assert.equal(useSheetStore.getState().sheet.rows.find((r) => r.id === id)!.cells[colId("work")], 10);

  // Somebody retypes the duration — work of 10 no longer describes this row.
  useSheetStore.getState().setCell(id, colId("duration"), "20d");
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  assert.equal(durationOf(id), "10d", "20 person-days over 2 units, from the edited duration");
});

const workOf = (id: RowId) =>
  useSheetStore.getState().sheet.rows.find((r) => r.id === id)!.cells[colId("work")];

test("⚠⚠ a Work cell edit on a Fixed Work row MOVES the duration (§7.4)", () => {
  // The gesture that makes the column worth authoring. Before this, typing into
  // Work did nothing at all — a control wired to nothing.
  const id = triangleRow("fixedWork", "10d");
  useSheetStore.getState().assign(id, assignmentOn({ units: 200 }));
  assert.equal(workOf(id), 20, "fixture: two units over ten days");

  useSheetStore.getState().setCell(id, colId("work"), 40);
  assert.equal(durationOf(id), "20d", "40 person-days over 2 units");
  assert.equal(workOf(id), 40);
});

test("⚠⚠ a Work edit on a Fixed DURATION row is restored, not accepted", () => {
  // Work is the dependent quantity there, so an edit is not an instruction.
  const id = triangleRow("fixedDuration", "10d");
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  assert.equal(workOf(id), 10);

  useSheetStore.getState().setCell(id, colId("work"), 999);
  assert.equal(workOf(id), 10, "an authored work figure was kept on a Fixed Duration row");
  assert.equal(durationOf(id), "10d");
});

test("⚠⚠ editing DURATION re-derives work — §7.4's 'changing duration changes work'", () => {
  const id = triangleRow("fixedUnits", "10d");
  useSheetStore.getState().assign(id, assignmentOn({ units: 200 }));
  assert.equal(workOf(id), 20);

  useSheetStore.getState().setCell(id, colId("duration"), "5d");
  assert.equal(workOf(id), 10, "work did not follow the edited duration");
});

test("⚠⚠ Fixed DURATION rows record work too — the column is not Fixed-Work-only", () => {
  // This is what returned a bare null once, leaving Work stale and authoritative
  // on every row that was not Fixed Work.
  const id = triangleRow("fixedDuration", "10d");
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  assert.equal(workOf(id), 10);
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  assert.equal(workOf(id), 20, "adding a second unit did not change the work");
  assert.equal(durationOf(id), "10d", "and it must not have moved the duration");
});

test("⚠ an unresourced row keeps what it has — no triangle without units", () => {
  const id = triangleRow("fixedWork", "10d");
  useSheetStore.getState().setCell(id, colId("work"), 40);
  assert.equal(durationOf(id), "10d", "a work edit moved an unresourced row");
});

test("⚠ editing an unrelated cell does not touch the triangle", () => {
  const id = triangleRow("fixedWork", "10d");
  useSheetStore.getState().assign(id, assignmentOn({ units: 100 }));
  const before = workOf(id);
  useSheetStore.getState().setCell(id, nameCol(), "Renamed");
  assert.equal(workOf(id), before);
  assert.equal(durationOf(id), "10d");
});

test("§8.1 — costing can be turned on, and turning it off keeps the amounts", () => {
  // ⚠⚠ This action did not exist until 2026-08-14. `costingEnabled` was READ in
  // ten places and WRITTEN nowhere but its own schema default of `false`, so a
  // programme authored in Sequence could never enable costing: earned value
  // answered "Costing is not enabled on this project", `costOfFor` returned a
  // reader that yields null, and §4.8's cost-weighted rollup was unreachable.
  // A grep for `costingEnabled:` across src/ returned exactly one line, and it
  // was the zod default.
  reset();
  const fixedCost = colId("fixedCost");
  const row = rowIds()[0];
  useSheetStore.getState().setCell(row, fixedCost, 900);

  assert.equal(useSheetStore.getState().sheet.costingEnabled, false, "default is off (§8.1)");

  useSheetStore.getState().setCostingEnabled(true);
  assert.equal(useSheetStore.getState().sheet.costingEnabled, true);

  // ⚠ A MODE, not a data operation — the same rule §7.2's toggle follows for
  // assignments. A switch that discarded the amounts somebody had just authored
  // would be the most expensive misclick in the product.
  useSheetStore.getState().setCostingEnabled(false);
  assert.equal(useSheetStore.getState().sheet.costingEnabled, false);
  assert.equal(
    useSheetStore.getState().sheet.rows.find((r) => r.id === row)!.cells[fixedCost],
    900,
    "turning costing off discarded a fixed cost",
  );
});

test("§8.1 — the costing toggle undoes, and is independent of resourcing", () => {
  reset();
  useSheetStore.getState().setCostingEnabled(true);
  useSheetStore.getState().undo();
  assert.equal(useSheetStore.getState().sheet.costingEnabled, false, "the toggle did not undo");

  // ⚠ §8.2's first clause: "a project may cost-load rows with fixed amounts and
  // no resources". Costing without resourcing is supported, not a mistake, so
  // neither toggle may drag the other.
  useSheetStore.getState().setCostingEnabled(true);
  assert.equal(useSheetStore.getState().sheet.resourcingEnabled, false, "costing switched resourcing on");
  useSheetStore.getState().setResourcingEnabled(true);
  useSheetStore.getState().setResourcingEnabled(false);
  assert.equal(useSheetStore.getState().sheet.costingEnabled, true, "resourcing switched costing off");
});

test("§2.2 — a column's validation rules can be authored, and they undo", () => {
  // ⚠⚠ Nothing wrote `column.validation` until 2026-08-14. `validate()` in
  // coerce.ts implements all six rules and Grid.tsx calls it on every cell
  // commit — but with no writer, `col.validation` was always undefined and the
  // check returned null on its FIRST LINE for every cell in the product. The
  // rules were unreachable, not absent.
  reset();
  const col = nameCol();
  assert.equal(
    useSheetStore.getState().sheet.columns.find((c) => c.id === col)!.validation,
    undefined,
    "a fresh column starts with no rules",
  );

  useSheetStore.getState().setColumnValidation(col, { required: true, pattern: "^[A-Z]" });
  const v = useSheetStore.getState().sheet.columns.find((c) => c.id === col)!.validation;
  assert.deepEqual(v, { required: true, pattern: "^[A-Z]" });

  // ⚠ A commit, unlike `setColumnWidth`: a rule is an authored decision about
  // what the sheet accepts, not a display preference dragged in frames.
  useSheetStore.getState().undo();
  assert.equal(
    useSheetStore.getState().sheet.columns.find((c) => c.id === col)!.validation,
    undefined,
    "authoring a validation rule did not undo",
  );
});

test("§2.2 — an empty rule set is stored as absent, not as an empty object", () => {
  // The two behave identically to `validate()`, but `{}` would make a column
  // that was never configured indistinguishable from one whose rules were
  // deliberately all cleared.
  reset();
  const col = nameCol();
  useSheetStore.getState().setColumnValidation(col, { required: true });
  useSheetStore.getState().setColumnValidation(col, {});
  assert.equal(
    useSheetStore.getState().sheet.columns.find((c) => c.id === col)!.validation,
    undefined,
  );

  useSheetStore.getState().setColumnValidation(col, { unique: true });
  useSheetStore.getState().setColumnValidation(col, null);
  assert.equal(
    useSheetStore.getState().sheet.columns.find((c) => c.id === col)!.validation,
    undefined,
    "null did not clear the rules",
  );
});

test("§2.2 — the authored rules actually reach validate()", () => {
  // ⚠ The point of the whole change: the rules must arrive at the function that
  // was already wired into the grid. Asserting only that the field was STORED
  // would pass against a `validate()` that never read it.
  reset();
  const col = nameCol();
  const column = () => useSheetStore.getState().sheet.columns.find((c) => c.id === col)!;

  assert.equal(validate("", column()), null, "no rules means nothing is refused");

  useSheetStore.getState().setColumnValidation(col, { required: true });
  assert.match(validate("", column()) ?? "", /is required/);
  assert.equal(validate("Excavate", column()), null);

  useSheetStore.getState().setColumnValidation(col, { required: true, pattern: "^[A-Z]" });
  assert.match(validate("excavate", column()) ?? "", /required format/);
  assert.equal(validate("Excavate", column()), null);
});

/**
 * ⚠⚠ **§4.4: *"the affected rows are highlighted and the last-valid dates
 * RETAINED"*.** The engine returns `tasks: new Map()` on a cycle, so adopting
 * its result blanked every date on the programme — the clause was unmet, and
 * `ROADMAP.md` 1.4 recorded a ✅ over it for months.
 *
 * ⚠ Ruled 2026-08-28: retain the last GOOD result and report the block through
 * its OWN state, never through `scheduleStale`. `scheduleStale` means *you chose
 * manual mode* and the status bar answers it with **Recalculate** — an
 * affordance that cannot help here, because recomputing a circular programme
 * hits the same cycle.
 */
test("⚠⚠ §4.4 — a cycle RETAINS the last valid dates rather than blanking them", () => {
  const base = createScheduleSheet("Circular");
  const pred = findSystemColumn(base.columns, "predecessors")!;
  const dur = findSystemColumn(base.columns, "duration")!;
  const a = "row_ccccccccccccccccccccc1" as RowId;
  const b = "row_ccccccccccccccccccccc2" as RowId;
  useSheetStore.getState().setSheet({
    ...base,
    rows: [
      { id: a, parentId: null, order: "n", cells: { [dur.id]: "2d" } },
      { id: b, parentId: null, order: "t", cells: { [dur.id]: "2d" } },
    ],
  });

  /**
   * ⚠⚠ **The STORED form, not the typed form.** `parsePredecessorCell` ("1",
   * "12FS+3d") is the GRID's edit-time parser; the cell itself holds an ARRAY of
   * `from:type:lag` strings that `readLinks` decodes. Writing the display text
   * here stores a string `readLinks` returns `[]` for — **no link, no cycle, and
   * a test that passes its preconditions and proves nothing.** That is exactly
   * what the first version of this test did.
   */
  // A sound programme first — B follows A. This is the "last valid" state.
  useSheetStore.getState().setCell(b, pred.id, [encodeLink({ from: a, type: "FS", lagDays: 0 })]);
  const good = useSheetStore.getState().derived;
  assert.ok(good && good.tasks.size > 0, "precondition: the sound programme schedules");
  assert.equal(useSheetStore.getState().blockedByCycles, null, "and is not blocked");
  const startB = good.tasks.get(b)!.start;

  // Now close the loop: A follows B as well.
  useSheetStore.getState().setCell(a, pred.id, [encodeLink({ from: b, type: "FS", lagDays: 0 })]);

  const st = useSheetStore.getState();
  assert.ok(st.blockedByCycles && st.blockedByCycles.length > 0, "the cycle is REPORTED");
  assert.equal(
    st.derived?.tasks.get(b)?.start,
    startB,
    "⚠ and the last valid dates are RETAINED — this is the §4.4 clause, and it read blank before 2026-08-28",
  );
  assert.equal(
    st.scheduleStale,
    false,
    "⚠⚠ NOT scheduleStale — that means manual mode and offers a Recalculate which cannot clear a cycle",
  );
});

/**
 * ⚠⚠ **The shrinking half: *last valid*, never *last seen*.** Retaining is only
 * right while the retained result was itself SOUND. If a blocked result could be
 * retained in turn, the first cycle's dates would pin forever and every later
 * edit would look harmless. `previous.cycles.length === 0` is the guard.
 *
 * ⚠ **The first version of this test asserted the wrong thing** — that a
 * born-circular sheet retains nothing — and it failed because `setSheet` is
 * `commit`, which passes the CURRENT derived as `previous`. **That is correct
 * for an edit** (the case §4.4 is about) and file-open passes `null` explicitly.
 * The premise was wrong, not the code.
 */
test("⚠⚠ successive edits while blocked keep the LAST VALID dates, not the last seen", () => {
  const base = createScheduleSheet("Still circular");
  const pred = findSystemColumn(base.columns, "predecessors")!;
  const dur = findSystemColumn(base.columns, "duration")!;
  const a = "row_ddddddddddddddddddddd1" as RowId;
  const b = "row_ddddddddddddddddddddd2" as RowId;
  useSheetStore.getState().setSheet({
    ...base,
    rows: [
      { id: a, parentId: null, order: "n", cells: { [dur.id]: "2d" } },
      { id: b, parentId: null, order: "t", cells: { [dur.id]: "2d" } },
    ],
  });
  useSheetStore.getState().setCell(b, pred.id, [encodeLink({ from: a, type: "FS", lagDays: 0 })]);
  const good = useSheetStore.getState().derived!.tasks.get(b)!.start;

  // Close the loop, then edit AGAIN while already blocked.
  useSheetStore.getState().setCell(a, pred.id, [encodeLink({ from: b, type: "FS", lagDays: 0 })]);
  assert.ok(useSheetStore.getState().blockedByCycles, "blocked after the first offending edit");
  useSheetStore.getState().setCell(a, dur.id, "9d");

  const st = useSheetStore.getState();
  assert.ok(st.blockedByCycles, "still blocked after a further edit");
  assert.equal(
    st.derived?.tasks.get(b)?.start,
    good,
    "⚠ and the dates are STILL the last SOUND ones — a blocked result must never become the thing retained",
  );
});

/**
 * ⚠⚠ **`recalculate` set `derived` and `scheduleStale` BY HAND**, outside
 * `gated`, so adding a third field would have left it as the one route that
 * clears a cycle warning without clearing the cycle. Routed through `gated`;
 * pinned here because the next field added would break it the same way.
 */
test("⚠⚠ Recalculate cannot clear a cycle warning while the cycle stands", () => {
  const base = createScheduleSheet("Recalc");
  const pred = findSystemColumn(base.columns, "predecessors")!;
  const dur = findSystemColumn(base.columns, "duration")!;
  const a = "row_eeeeeeeeeeeeeeeeeeeee1" as RowId;
  const b = "row_eeeeeeeeeeeeeeeeeeeee2" as RowId;
  useSheetStore.getState().setSheet({
    ...base,
    rows: [
      { id: a, parentId: null, order: "n", cells: { [dur.id]: "2d", [pred.id]: [encodeLink({ from: b, type: "FS", lagDays: 0 })] } },
      { id: b, parentId: null, order: "t", cells: { [dur.id]: "2d", [pred.id]: [encodeLink({ from: a, type: "FS", lagDays: 0 })] } },
    ],
  });
  assert.ok(useSheetStore.getState().blockedByCycles, "precondition: blocked");
  useSheetStore.getState().recalculate();
  assert.ok(
    useSheetStore.getState().blockedByCycles,
    "still blocked — a button that appeared to fix it would be worse than no button",
  );
});

/**
 * ⚠⚠ **An IMPORT is a new document and must inherit no dates from the old one.**
 * `open` already guards this, in a comment calling itself load-bearing: passing
 * the outgoing sheet's result *"would hand the PREVIOUS project's dates to this
 * one — silently, under a filename that says otherwise."* **The two importers
 * did not.**
 *
 * ⚠ Reachable with `autoCalculate: false` before 2026-08-28, and reachable
 * through a CYCLE in the imported logic once §4.4's retention landed — **a
 * pre-existing hole that the new branch widened.** `replaceSheet` closes both,
 * because it passes `previous = null` the way `open` does.
 */
test("⚠⚠ replaceSheet gives a new document NO dates from the outgoing one", () => {
  const base = createScheduleSheet("Outgoing");
  const dur = findSystemColumn(base.columns, "duration")!;
  const keep = "row_fffffffffffffffffffff1" as RowId;
  useSheetStore.getState().setSheet({
    ...base,
    rows: [{ id: keep, parentId: null, order: "n", cells: { [dur.id]: "3d" } }],
  });
  assert.ok(useSheetStore.getState().derived?.tasks.get(keep), "precondition: the outgoing document schedules");

  // A new document whose logic is circular — the case that would retain.
  const next = createScheduleSheet("Imported");
  const pred = findSystemColumn(next.columns, "predecessors")!;
  const nd = findSystemColumn(next.columns, "duration")!;
  const x = "row_fffffffffffffffffffff8" as RowId;
  const y = "row_fffffffffffffffffffff9" as RowId;
  useSheetStore.getState().replaceSheet({
    ...next,
    rows: [
      { id: x, parentId: null, order: "n", cells: { [nd.id]: "2d", [pred.id]: [encodeLink({ from: y, type: "FS", lagDays: 0 })] } },
      { id: y, parentId: null, order: "t", cells: { [nd.id]: "2d", [pred.id]: [encodeLink({ from: x, type: "FS", lagDays: 0 })] } },
    ],
  });

  const st = useSheetStore.getState();
  assert.ok(st.blockedByCycles, "the imported cycle is reported");
  assert.equal(
    st.derived?.tasks.get(keep),
    undefined,
    "⚠⚠ and the OUTGOING document's dates are gone — retaining them would show one project's dates under another's name",
  );
});


test("⛔⛔ §3.4 LEVELS — the store keeps the order, drops what cannot group, and refuses a repeat", () => {
  reset();
  const trade = createColumn("Trade", "dropdown", { options: { values: ["A", "B"] } });
  const status = createColumn("Status", "dropdown", { options: { values: ["Open"] } });
  useSheetStore.getState().setSheet({
    ...useSheetStore.getState().sheet,
    columns: [...useSheetStore.getState().sheet.columns, trade, status],
  });

  useSheetStore.getState().setGroupBy([status.id, trade.id]);
  assert.deepEqual(
    useSheetStore.getState().view.groupBy,
    [status.id, trade.id],
    "⚠ the ORDER is the semantics — Status inside Trade is a different screen from Trade inside Status",
  );

  /*
   * ⚠ The ungroupable level is DROPPED and the good ones stand. Refusing the
   * whole call would make "group by trade and notes" do nothing at all, throwing
   * away the half that was fine.
   */
  useSheetStore.getState().setGroupBy([trade.id, nameCol(), status.id]);
  assert.deepEqual(
    useSheetStore.getState().view.groupBy,
    [trade.id, status.id],
    "the free-text level is dropped, the others keep their order",
  );

  // A column inside itself makes a level where every group holds one group.
  useSheetStore.getState().setGroupBy([trade.id, trade.id]);
  assert.deepEqual(useSheetStore.getState().view.groupBy, [trade.id], "a repeat is dropped");
});

test("⛔⛔ REGROUPING CLEARS THE FOLDS — a composite key from the old levels matches nothing", () => {
  /*
   * `collapsedGroups` holds keys built from the levels in force when they were
   * folded. Kept across a regroup they are dead strings; worse, regrouping back
   * to the same columns would restore a fold the author cannot account for.
   */
  reset();
  const trade = createColumn("Trade", "dropdown", { options: { values: ["A", "B"] } });
  useSheetStore.getState().setSheet({
    ...useSheetStore.getState().sheet,
    columns: [...useSheetStore.getState().sheet.columns, trade],
  });
  useSheetStore.getState().setGroupBy([trade.id]);
  useSheetStore.getState().toggleGroupCollapsed("A");
  assert.equal(useSheetStore.getState().view.collapsedGroups.has("A"), true, "the control: it is folded");

  useSheetStore.getState().setGroupBy([]);
  assert.equal(useSheetStore.getState().view.collapsedGroups.size, 0, "clearing the grouping clears the folds");
});

test("a saved view carries EVERY level back, not just the outermost", () => {
  reset();
  const trade = createColumn("Trade", "dropdown", { options: { values: ["A", "B"] } });
  const status = createColumn("Status", "dropdown", { options: { values: ["Open"] } });
  useSheetStore.getState().setSheet({
    ...useSheetStore.getState().sheet,
    columns: [...useSheetStore.getState().sheet.columns, trade, status],
  });
  useSheetStore.getState().setGroupBy([trade.id, status.id]);
  const id = useSheetStore.getState().saveView("Trade then status");

  useSheetStore.getState().setGroupBy([]);
  assert.deepEqual(useSheetStore.getState().view.groupBy, [], "the control");

  useSheetStore.getState().applyView(id);
  assert.deepEqual(
    useSheetStore.getState().view.groupBy,
    [trade.id, status.id],
    "⚠ both levels, in order — a view that restored one would reopen coarser than it was saved",
  );
});
