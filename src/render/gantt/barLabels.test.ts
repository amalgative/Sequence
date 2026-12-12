import { test } from "node:test";
import assert from "node:assert/strict";
import { barLabelPlacements } from "./barLabels";
import { BarLabelsSchema, NAME_COLUMN } from "../../model/view";
import { createColumn, createRow, createScheduleSheet } from "../../model/factory";
import type { Sheet } from "../../model";

function fixture(): { sheet: Sheet; rowId: string; trade: string } {
  const base = createScheduleSheet();
  const name = base.columns[0].id;
  const trade = createColumn("Trade", "dropdown", { options: { values: ["Concrete"] } });
  const row = createRow({ [name]: "Pour slab", [trade.id]: "Concrete" });
  return {
    sheet: { ...base, columns: [...base.columns, trade], rows: [row] },
    rowId: row.id,
    trade: trade.id,
  };
}

const BOX = { x: 100, width: 60, top: 10, height: 16 };

/** Cells only — the derived case gets its own test. */
const cellReader = (sheet: Sheet) => (rowId: string, columnId: string) =>
  sheet.rows.find((r) => r.id === rowId)?.cells[columnId] ?? null;

const run = (sheet: Sheet, rowId: string, slots: Record<string, string | null>, ruleLabel?: string) =>
  barLabelPlacements({
    sheet,
    rowId,
    slots: BarLabelsSchema.parse(slots),
    box: BOX,
    read: cellReader(sheet),
    ...(ruleLabel !== undefined ? { ruleLabel } : {}),
  });

test("the default slots reproduce exactly what the Gantt drew before", () => {
  // ⚠ The compatibility control. `right` defaults to the name column, so an
  // untouched sheet must look identical to the single hard-coded label this
  // replaced — right of the bar, left-aligned, vertically centred on it.
  const { sheet, rowId } = fixture();
  const placed = run(sheet, rowId, {});

  assert.equal(placed.length, 1);
  assert.deepEqual(placed[0], {
    slot: "right",
    text: "Pour slab",
    x: BOX.x + BOX.width + 6,
    y: BOX.top + BOX.height / 2,
    align: "left",
    maxWidth: null,
  });
});

test("each slot lands on its own side of the bar", () => {
  const { sheet, rowId, trade } = fixture();
  const placed = run(sheet, rowId, {
    left: trade,
    right: NAME_COLUMN,
    inside: trade,
    above: trade,
  });
  const by = Object.fromEntries(placed.map((p) => [p.slot, p]));

  assert.ok(by.left.x < BOX.x, "left must sit before the bar");
  assert.equal(by.left.align, "right", "and read back toward it");
  assert.ok(by.right.x > BOX.x + BOX.width, "right must sit after the bar");
  assert.equal(by.inside.x, BOX.x + BOX.width / 2, "inside is centred on the bar");
  assert.equal(by.above.x, BOX.x + BOX.width / 2);
  assert.ok(by.above.y < by.inside.y, "above must sit above the bar's middle");
});

test("an unbound slot draws NOTHING — no stray gap, no ghost", () => {
  const { sheet, rowId } = fixture();
  assert.deepEqual(run(sheet, rowId, { right: null }), []);
});

test("a slot bound to an empty cell also draws nothing", () => {
  // ⚠ Distinct from unbound, and the control that the emptiness test is about
  // the VALUE rather than the binding.
  const { sheet, rowId } = fixture();
  const empty = createColumn("Notes", "text");
  const s: Sheet = { ...sheet, columns: [...sheet.columns, empty] };
  assert.deepEqual(run(s, rowId, { right: empty.id }), []);
});

test("inside and left labels are CLAMPED to the room they have", () => {
  // An inside label that overflows is drawn on the programme either side of its
  // own bar and reads as belonging to the neighbours. A long left label runs
  // back over earlier bars, where there is no empty timeline to spill into.
  const { sheet, rowId, trade } = fixture();
  const placed = run(sheet, rowId, { left: trade, inside: trade });
  const by = Object.fromEntries(placed.map((p) => [p.slot, p]));

  assert.equal(by.inside.maxWidth, BOX.width - 6);
  assert.equal(by.left.maxWidth, BOX.x - 6);
  // Right hangs into open timeline, so it is deliberately unbounded.
  assert.equal(run(sheet, rowId, {})[0].maxWidth, null);
});

test("a bar hard against the left edge clamps to zero rather than going negative", () => {
  const { sheet, rowId, trade } = fixture();
  const placed = barLabelPlacements({
    sheet,
    rowId,
    slots: BarLabelsSchema.parse({ left: trade }),
    box: { x: 2, width: 4, top: 10, height: 16 },
    read: cellReader(sheet),
  });
  assert.ok(placed[0].maxWidth !== null && placed[0].maxWidth >= 0);
});

test("§3.5's barLabel overrides the RIGHT slot, and only that one", () => {
  // Right is the primary caption — what the Gantt drew before slots existed and
  // what `right` still defaults to. Applying a rule's label to all four would
  // stamp the same text around the bar four times.
  const { sheet, rowId, trade } = fixture();
  const placed = run(sheet, rowId, { right: NAME_COLUMN, above: trade }, "⚠ LONG LEAD");
  const by = Object.fromEntries(placed.map((p) => [p.slot, p]));

  assert.equal(by.right.text, "⚠ LONG LEAD", "the rule did not reach the caption");
  assert.equal(by.above.text, "Concrete", "the rule leaked into another slot");
});

test("a slot bound to a DERIVED column reads through the value reader (A5)", () => {
  // ⚠ Start, Finish and Total float never live in a cell. A reader that went to
  // `row.cells` would blank exactly the columns a scheduler most wants captioned
  // — and it would look like the binding had failed.
  const { sheet, rowId } = fixture();
  const start = sheet.columns.find((c) => c.system === "start")!;
  assert.equal(sheet.rows[0].cells[start.id], undefined, "the control — no cell exists");

  const placed = barLabelPlacements({
    sheet,
    rowId,
    slots: BarLabelsSchema.parse({ right: start.id }),
    box: BOX,
    // Stands in for the engine-backed reader the Gantt passes.
    read: (_r, c) => (c === start.id ? "2026-01-05" : null),
  });
  assert.equal(placed[0].text, "2026-01-05");
});

// ---------------------------------------------------------------------------
// SWEEP TWENTY-ONE — where the `above` label sits, and what counts as a cell.
// ---------------------------------------------------------------------------

test("⛔⛔ the `above` label sits ON the bar's top edge, one pixel clear of it", () => {
  // `y: box.top - 1`. The offset is what keeps the caption clear of the bar
  // instead of overlapping its first pixel row; `- 0` puts the text baseline
  // exactly on the edge. ⚠ Its own comment explains WHY the anchor is the top
  // edge rather than the row — so that a §3.5 rule shortening the bar does not
  // move the label — and nothing asserted the offset itself.
  const { sheet, rowId } = fixture();
  const placed = run(sheet, rowId, { above: NAME_COLUMN, left: null, right: null, inside: null });
  const above = placed.find((p) => p.slot === "above")!;
  assert.ok(above, "no label was placed above the bar");
  assert.equal(above.y, BOX.top - 1, "the above label is not one pixel clear of the bar's top edge");
});

test("⛔⛔ a value that is not a cell renders as NOTHING, not as its shape", () => {
  // The same `asCell` coercion `grid/group.ts` carries: string, number, boolean
  // or array pass; anything else becomes null and draws nothing. Inverting the
  // boolean test lets an object through, and the bar is then captioned with
  // whatever `formatCell` makes of one.
  const { sheet, rowId, trade } = fixture();
  const rogue = (_rid: string, cid: string) =>
    cid === trade ? ({ unexpected: true } as unknown) : null;

  const placed = barLabelPlacements({
    sheet,
    rowId,
    slots: BarLabelsSchema.parse({ right: trade, left: null, above: null, inside: null }),
    box: BOX,
    read: rogue,
  });
  assert.deepEqual(placed, [], `an object was drawn as a bar label: ${JSON.stringify(placed)}`);
});

test("a bounded label's room is clamped at zero — a bar narrower than the gap, a bar at the timeline's edge", () => {
  // `placeBarLabels` clamps both bounded rooms at 0, and `LabelPlacement.maxWidth` is "how much
  // room the label has": a room is never negative. Pinned because nothing else asserted the clamp.
  const { sheet, rowId, trade } = fixture();
  const placed = barLabelPlacements({
    sheet,
    rowId,
    slots: BarLabelsSchema.parse({ left: trade, inside: trade, right: null }),
    box: { x: 2, width: 3, top: 10, height: 16 },
    read: cellReader(sheet),
  });
  assert.equal(placed.find((p) => p.slot === "inside")!.maxWidth, 0, "the inside label's room on a 3px bar");
  assert.equal(placed.find((p) => p.slot === "left")!.maxWidth, 0, "the left label's room on a bar 2px from the edge");
});
