import { test } from "node:test";
import assert from "node:assert/strict";
import { createColumn, createRow, createScheduleSheet } from "../../model/factory";
import { scheduleSheet } from "../../engine/bridge";
import {
  BOARD_VIRTUAL_THRESHOLD,
  buildBoard,
  canGroupBy,
  filterBoardCards,
  laneKeysFor,
  resolveBoardColumnSelection,
  shouldVirtualizeLane,
  sortBoardCards,
  UNCATEGORIZED,
  valueForLane,
  type BoardCard,
} from "./layout";
import type { Row, Sheet } from "../../model";

/** A programme with a Status dropdown (one option deliberately unused) and a Trade. */
function board(): Sheet {
  const sheet = createScheduleSheet("Board fixture");
  const status = createColumn("Status", "dropdown", {
    options: { values: ["Not started", "In progress", "Blocked", "Done"] },
  });
  const trade = createColumn("Trade", "dropdown", { options: { values: ["Groundworks", "M&E"] } });
  const columns = [...sheet.columns, status, trade];
  const nameId = columns[0].id;
  const durId = columns.find((c) => c.system === "duration")!.id;

  const rows: Row[] = [
    createRow({ [nameId]: "Excavate", [durId]: "5d", [status.id]: "In progress", [trade.id]: "Groundworks" }),
    createRow({ [nameId]: "Blinding", [durId]: "2d", [status.id]: "Not started", [trade.id]: "Groundworks" }),
    createRow({ [nameId]: "First fix", [durId]: "8d", [status.id]: "On hold", [trade.id]: "M&E" }), // NOT a declared option
    createRow({ [nameId]: "Snagging", [durId]: "3d", [trade.id]: "M&E" }),                          // no status at all
  ];
  return { ...sheet, columns, rows };
}

const sheet = board();
const statusCol = sheet.columns.find((c) => c.name === "Status")!;
const tradeCol = sheet.columns.find((c) => c.name === "Trade")!;

test("only §6.3's column types can group a board", () => {
  for (const type of ["dropdown", "contact", "symbol", "checkbox"] as const) {
    assert.ok(canGroupBy(createColumn("x", type)), `${type} should be groupable`);
  }
  for (const type of ["text", "number", "date", "duration", "formula"] as const) {
    assert.ok(!canGroupBy(createColumn("x", type)), `${type} should not be groupable`);
  }
});

test("every declared option gets a lane, including the empty one", () => {
  // An empty "Blocked" lane is information. A board that hides it looks like
  // nothing is blocked, which is the opposite of what the reader concludes.
  const keys = laneKeysFor(statusCol, sheet.rows);
  for (const declared of ["Not started", "In progress", "Blocked", "Done"]) {
    assert.ok(keys.includes(declared), `${declared} is missing`);
  }
  const blocked = buildBoard({ sheet, groupByColumnId: statusCol.id })!
    .swimlanes[0].lanes.find((l) => l.key === "Blocked")!;
  assert.equal(blocked.cards.length, 0, "the fixture must leave Blocked empty");
});

test("a value in the data but NOT in the option list is appended, never dropped", () => {
  // Usually an import or a typo. Silently vanishing rows is the worst outcome
  // available here — invariant 8, no silent truncation.
  const keys = laneKeysFor(statusCol, sheet.rows);
  assert.ok(keys.includes("On hold"), "a row's value disappeared with it");
  const b = buildBoard({ sheet, groupByColumnId: statusCol.id })!;
  const placed = b.swimlanes[0].lanes.flatMap((l) => l.cards).length;
  assert.equal(placed, sheet.rows.length, "every row must land on exactly one lane");
});

test("the uncategorized lane appears only when something is in it", () => {
  const withBlank = laneKeysFor(statusCol, sheet.rows);
  assert.ok(withBlank.includes(UNCATEGORIZED), "Snagging has no status and must land somewhere");

  const allSet = sheet.rows.filter((r) => r.cells[statusCol.id]);
  assert.ok(!laneKeysFor(statusCol, allSet).includes(UNCATEGORIZED), "an empty lane is clutter");
});

/**
 * ⚠⚠ This test used to assert only that the keys `"true"` and `"false"` EXISTED,
 * and it passed while **no card could ever land in either** — the lanes were
 * keyed on the value and the cards on `formatCell`, which renders a checkbox as
 * `"✓"` / `""`. A board grouped by a checkbox showed two permanently empty lanes,
 * the ticked rows under a heading reading `"✓"`, and the unticked ones under
 * *uncategorized*. **Asserting a lane key exists proves nothing; assert a row
 * reaches it.**
 */
test("a checkbox gets exactly two lanes and every row reaches one", () => {
  const done = createColumn("Done", "checkbox");
  const ticked = createRow({ [done.id]: true });
  const unticked = createRow({ [done.id]: false });
  const never = createRow({});
  const rows = [ticked, unticked, never];

  assert.deepEqual(laneKeysFor(done, rows), ["true", "false"]);

  const sheet2: Sheet = { ...sheet, columns: [...sheet.columns, done], rows };
  const b = buildBoard({ sheet: sheet2, groupByColumnId: done.id })!;
  const byKey = Object.fromEntries(b.swimlanes[0].lanes.map((l) => [l.key, l]));

  assert.deepEqual(byKey["true"].cards.map((c) => c.rowId), [ticked.id]);
  // ⚠ An untouched checkbox belongs with the unticked ones. `null` and `false`
  // both render as an empty cell, so separate lanes would split rows that look
  // identical on screen — and §6.3's uncategorized means "no value chosen",
  // which a two-state control does not have.
  assert.deepEqual(byKey["false"].cards.map((c) => c.rowId), [unticked.id, never.id]);
  assert.ok(!b.laneKeys.includes(UNCATEGORIZED), "a checkbox has no uncategorized state");

  // The heading is a word, not the raw value and not a glyph.
  assert.deepEqual(b.swimlanes[0].lanes.map((l) => l.label), ["Yes", "No"]);
});

test("⚠ a drop on a checkbox lane writes a BOOLEAN, not the lane's label", () => {
  // The defect this guards: `valueForLane` returned the key verbatim, so a drop
  // wrote the string "✓" into a boolean cell. `setCell` stores a typed
  // `CellValue` without coercing and `CellValue` admits any string, so nothing
  // downstream rejected it — and `formatCell("✓")` is "", so the card sprang
  // straight back to where it came from and the lane read as a dead target.
  const done = createColumn("Done", "checkbox");
  assert.equal(valueForLane("true", done), true);
  assert.equal(valueForLane("false", done), false);
  assert.equal(typeof valueForLane("true", done), "boolean");
  assert.equal(valueForLane(UNCATEGORIZED, done), null);
});

test("cards carry the configured fields, and skip the empty ones", () => {
  const b = buildBoard({
    sheet,
    groupByColumnId: statusCol.id,
    fieldColumnIds: [tradeCol.id],
  })!;
  const card = b.swimlanes[0].lanes.flatMap((l) => l.cards).find((c) => c.title === "Excavate")!;
  assert.equal(card.fields.length, 1);
  assert.deepEqual(card.fields[0], { label: "Trade", value: "Groundworks" });

  // A card with no value for a configured field shows nothing rather than a
  // labelled blank, which reads as missing data rather than as an empty field.
  const bare = buildBoard({ sheet, groupByColumnId: tradeCol.id, fieldColumnIds: [statusCol.id] })!;
  const snag = bare.swimlanes[0].lanes.flatMap((l) => l.cards).find((c) => c.title === "Snagging")!;
  assert.equal(snag.fields.length, 0);
});

test("swimlanes give a grid, and every swimlane carries every lane key", () => {
  // §6.3's second axis: status × trade. Lanes must line up across rows, or the
  // columns stop being columns.
  const b = buildBoard({ sheet, groupByColumnId: statusCol.id, swimlaneColumnId: tradeCol.id })!;
  assert.ok(b.swimlaneBy);
  assert.ok(b.swimlanes.length >= 2, "expected a swimlane per trade");
  for (const s of b.swimlanes) {
    assert.deepEqual(s.lanes.map((l) => l.key), b.laneKeys, `${s.label} has its own lane set`);
  }
  // Every row appears exactly once across the whole grid.
  const placed = b.swimlanes.flatMap((s) => s.lanes.flatMap((l) => l.cards)).length;
  assert.equal(placed, sheet.rows.length);
});

test("dropping on the uncategorized lane CLEARS the cell", () => {
  // Writing the literal string "Uncategorized" into someone's data would be a
  // value they never chose and would then have to clean up.
  assert.equal(valueForLane(UNCATEGORIZED, statusCol), null);
  assert.equal(valueForLane("Blocked", statusCol), "Blocked");
});

test("building a board never mutates the sheet", () => {
  const before = JSON.stringify(sheet);
  buildBoard({ sheet, groupByColumnId: statusCol.id, swimlaneColumnId: tradeCol.id });
  assert.equal(JSON.stringify(sheet), before);
});

test("⚠ moving a card between lanes cannot change a single date (§6.3)", () => {
  // The spec states this rule explicitly because drag-to-reschedule is a
  // plausible-sounding feature that would let anyone move a critical path from
  // a phone. This asserts the guarantee end to end: apply what a drop does —
  // write the grouping column and nothing else — and re-run the engine.
  const before = scheduleSheet(sheet)!;
  const dates = [...before.tasks.entries()].map(([id, t]) => `${id}:${t.start}:${t.finish}`).join("|");

  const dropped: Sheet = {
    ...sheet,
    rows: sheet.rows.map((r) =>
      r.cells[sheet.columns[0].id] === "Excavate"
        ? { ...r, cells: { ...r.cells, [statusCol.id]: valueForLane("Done", statusCol) } }
        : r,
    ),
  };

  const after = scheduleSheet(dropped)!;
  const dates2 = [...after.tasks.entries()].map(([id, t]) => `${id}:${t.start}:${t.finish}`).join("|");
  assert.equal(dates2, dates, "a lane change moved a date");
  assert.equal(after.projectFinish, before.projectFinish);

  // And the value really did change, or the assertion above proves nothing.
  const moved = dropped.rows.find((r) => r.cells[sheet.columns[0].id] === "Excavate")!;
  assert.equal(moved.cells[statusCol.id], "Done");
});

test("an unknown grouping column gives null rather than an empty board", () => {
  // An empty board and a misconfigured one look identical on screen.
  assert.equal(buildBoard({ sheet, groupByColumnId: "col_nope" }), null);
});

test("⚠ no system column can be a lane column", () => {
  // Found by opening the board on the demo sheet: `Critical` is a checkbox, so
  // it passed the type test and became the default — and every card landed in
  // "uncategorized", because A5 keeps derived values out of `row.cells`.
  //
  // The fix is to exclude them rather than read the result, because a lane
  // column must be WRITABLE: §6.3's interaction is dragging a card to change its
  // value, and you cannot drag a task into being critical.
  const critical = sheet.columns.find((c) => c.system === "critical");
  assert.ok(critical, "the demo schedule sheet must have a Critical column");
  assert.equal(critical!.type, "checkbox", "and it must be a checkbox, or this test proves nothing");
  assert.equal(canGroupBy(critical!), false);

  for (const col of sheet.columns.filter((c) => c.system)) {
    assert.equal(canGroupBy(col), false, `${col.system} must not be groupable`);
  }

  // ⚠ The second half, found the same way. With Critical excluded the board fell
  // to `Constraint`, which IS writable — and dragging a card into "Must finish
  // on" re-plans the job. §6.3's guarantee is that a drag never changes dates,
  // and it cannot hold for a column the engine reads as input.
  const constraint = sheet.columns.find((c) => c.system === "constraint");
  assert.ok(constraint, "the fixture must have a Constraint column");
  assert.equal(canGroupBy(constraint!), false, "a constraint drag would re-plan the schedule");
  // An ordinary dropdown is still fine.
  assert.equal(canGroupBy(statusCol), true);
});

// ---------------------------------------------------------------------------
// SWEEP TWENTY — `rowIds`, the one BoardInput field no test used.
//
// ⚠⚠ **Every test in this file lets `rowIds` default to the whole sheet**, so
// the branch that resolves a NAMED SUBSET was never executed and its row lookup
// — `sheet.rows.find((r) => r.id === id)` — survived inverting to `!==`.
// ⛔ Inverted, it returns the first row whose id DIFFERS, so a board asked to
// show one card shows a different card: the right shape, the right count, the
// wrong task. §6.3's board is what a site meeting looks at.
// ---------------------------------------------------------------------------

test("⛔⛔ `rowIds` places the rows NAMED, not whichever rows happen to be first", () => {
  const cardsOf = (b: ReturnType<typeof buildBoard>) =>
    (b?.swimlanes ?? []).flatMap((s) => s.lanes.flatMap((l) => l.cards.map((c) => c.title))).sort();

  const blinding = sheet.rows.find((r) => String(r.cells[sheet.columns[0].id]) === "Blinding")!;
  const snagging = sheet.rows.find((r) => String(r.cells[sheet.columns[0].id]) === "Snagging")!;

  // ⚠ Deliberately NOT the first row of the sheet. An inverted `find` returns
  // the first row whose id differs, which is "Excavate" — so naming Excavate
  // here would let the mutant return the right answer by accident.
  const one = buildBoard({ sheet, groupByColumnId: statusCol.id, rowIds: [String(blinding.id)] });
  assert.deepEqual(cardsOf(one), ["Blinding"], "the board placed a row other than the one named");

  const two = buildBoard({
    sheet,
    groupByColumnId: statusCol.id,
    rowIds: [String(blinding.id), String(snagging.id)],
  });
  assert.deepEqual(cardsOf(two), ["Blinding", "Snagging"], "the board placed rows other than those named");

  // ⚠ The control: the default really is the whole sheet, so the subset above is
  // a restriction rather than the only thing the board can do.
  const all = buildBoard({ sheet, groupByColumnId: statusCol.id });
  assert.equal(cardsOf(all).length, sheet.rows.length, "control: the default should place every row");
});

test("⚠ an unknown row id is dropped, not carried through as a blank card", () => {
  // The `.filter(Boolean)` beside the lookup. A board that rendered a card for a
  // row that no longer exists would show a task nobody can open.
  const b = buildBoard({ sheet, groupByColumnId: statusCol.id, rowIds: ["row_gone"] });
  const cards = (b?.swimlanes ?? []).flatMap((s) => s.lanes.flatMap((l) => l.cards));
  assert.deepEqual(cards, [], "an unknown row id produced a card");
});

// ---------------------------------------------------------------------------
// SWEEP TWENTY-ONE — the SWIMLANE axis, §6.3's second dimension.
// ---------------------------------------------------------------------------

test("⛔⛔ the swimlane column resolves to the column NAMED, not to another one", () => {
  // The same id-or-name shape as `rowIds`, on the other axis: inverting the find
  // returns the first column whose id DIFFERS, so the board swims by something
  // nobody asked for while looking entirely plausible.
  const b = buildBoard({ sheet, groupByColumnId: statusCol.id, swimlaneColumnId: tradeCol.id })!;
  assert.ok(b, "the board did not build");
  assert.equal(b.swimlaneBy?.id, tradeCol.id, "the board swam by a column other than the one named");
  assert.equal(b.swimlaneBy?.name, "Trade");

  // ⚠ The control: with no swimlane column the axis really is absent, so the
  // assertion above is about resolution rather than about it always being set.
  const flat = buildBoard({ sheet, groupByColumnId: statusCol.id })!;
  assert.equal(flat.swimlaneBy, null, "control: one axis is the normal board");
  assert.equal(flat.swimlanes.length, 1, "a board with no swimlane column should have one swimlane");
});

test("⛔⛔ each swimlane holds ITS OWN rows — the partition is by equality", () => {
  // `rows.filter((r) => keyOf(r, swimlaneBy) === key)`. Inverted, every swimlane
  // gets every row that is NOT its own — so each lane shows the other trades'
  // work under its own heading, with the right card count and the wrong cards.
  const b = buildBoard({ sheet, groupByColumnId: statusCol.id, swimlaneColumnId: tradeCol.id })!;
  const titlesIn = (key: string) =>
    b.swimlanes.find((s) => s.key === key)!.lanes.flatMap((l) => l.cards.map((c) => c.title)).sort();

  assert.ok(b.swimlanes.length >= 2, "control: the fixture must have two trades to confuse");
  assert.deepEqual(titlesIn("Groundworks"), ["Blinding", "Excavate"], "the Groundworks lane holds other trades' rows");
  assert.deepEqual(titlesIn("M&E"), ["First fix", "Snagging"], "the M&E lane holds other trades' rows");
});

test("valueForLane resolves typed values for quick-add cards across lanes and swimlanes", () => {
  assert.equal(valueForLane("In progress", statusCol), "In progress");
  assert.equal(valueForLane(UNCATEGORIZED, statusCol), null);
  assert.equal(valueForLane("Groundworks", tradeCol), "Groundworks");
  const doneCol = createColumn("Done", "checkbox");
  assert.equal(valueForLane("true", doneCol), true);
  assert.equal(valueForLane("false", doneCol), false);
});

test("resolveBoardColumnSelection keeps valid choices and recovers from empty or deleted columns", () => {
  assert.deepEqual(resolveBoardColumnSelection(["col_status"], "", ""), {
    groupById: "col_status",
    swimlaneId: "",
  });
  assert.deepEqual(resolveBoardColumnSelection(["col_trade"], "col_deleted", "col_trade"), {
    groupById: "col_trade",
    swimlaneId: "",
  });
  assert.deepEqual(resolveBoardColumnSelection(["col_a", "col_b"], "col_a", "col_b"), {
    groupById: "col_a",
    swimlaneId: "col_b",
  });
  assert.deepEqual(resolveBoardColumnSelection([], "col_deleted", "col_other"), {
    groupById: "",
    swimlaneId: "",
  });
});

test("buildBoard uses custom cellText reader for derived and formula field columns", () => {
  const startCol = sheet.columns.find((c) => c.system === "start")!;
  const pctCol = sheet.columns.find((c) => c.system === "percentCompleteDuration")!;
  const formulaCol = createColumn("Total", "formula");
  const withFormula = { ...sheet, columns: [...sheet.columns, formulaCol] };
  const b = buildBoard({
    sheet: withFormula,
    groupByColumnId: statusCol.id,
    fieldColumnIds: [startCol.id, pctCol.id, formulaCol.id],
    cellText: (_row, col) => {
      if (col.id === startCol.id) return "2026-04-06";
      if (col.id === pctCol.id) return "50%";
      if (col.id === formulaCol.id) return "1,500";
      return "";
    },
  })!;
  const firstCard = b.swimlanes[0]!.lanes.flatMap((l) => l.cards)[0]!;
  assert.deepEqual(firstCard.fields, [
    { label: startCol.name, value: "2026-04-06" },
    { label: pctCol.name, value: "50%" },
    { label: "Total", value: "1,500" },
  ]);
});

test("shouldVirtualizeLane switches on at BOARD_VIRTUAL_THRESHOLD (40)", () => {
  assert.equal(BOARD_VIRTUAL_THRESHOLD, 40);
  assert.equal(shouldVirtualizeLane(0), false);
  assert.equal(shouldVirtualizeLane(39), false);
  assert.equal(shouldVirtualizeLane(40), true);
  assert.equal(shouldVirtualizeLane(500), true);
});

test("buildBoard groups 6,000 rows cleanly and marks populated lanes for virtualization", () => {
  const base = createScheduleSheet("Large board");
  const status = createColumn("Status", "dropdown", {
    options: { values: ["Not started", "In progress", "Blocked", "Done"] },
  });
  const columns = [...base.columns, status];
  const nameId = columns[0]!.id;
  const durId = columns.find((c) => c.system === "duration")!.id;
  const statuses = ["Not started", "In progress", "Blocked", "Done"];
  const rows: Row[] = Array.from({ length: 6000 }, (_, i) =>
    createRow({
      [nameId]: `Task ${i + 1}`,
      [durId]: "2d",
      [status.id]: statuses[i % statuses.length],
    }),
  );
  const largeSheet: Sheet = { ...base, columns, rows };

  const b = buildBoard({ sheet: largeSheet, groupByColumnId: status.id })!;
  assert.ok(b);
  const totalCards = b.swimlanes.reduce((acc, s) => acc + s.lanes.reduce((n, l) => n + l.cards.length, 0), 0);
  assert.equal(totalCards, 6000);
  const populated = b.swimlanes[0]!.lanes.filter((l) => l.cards.length > 0);
  assert.equal(populated.length, 4);
  for (const lane of populated) {
    assert.equal(lane.cards.length, 1500);
    assert.equal(shouldVirtualizeLane(lane.cards.length), true);
  }
});

test("filterBoardCards and sortBoardCards filter by text and sort cleanly", () => {
  const cards: BoardCard[] = [
    { rowId: "r1", title: "Pour Slab", fields: [], percentComplete: 25, startDate: "2026-04-10", finishDate: "2026-04-15", assignees: ["Sam"] },
    { rowId: "r2", title: "Excavate", fields: [{ label: "Trade", value: "Earthworks" }], percentComplete: 90, startDate: "2026-04-01", finishDate: "2026-04-05", assignees: ["Alex"] },
  ];
  assert.deepEqual(filterBoardCards(cards, "earth").map((c) => c.rowId), ["r2"]);
  assert.deepEqual(filterBoardCards(cards, "sam").map((c) => c.rowId), ["r1"]);
  assert.deepEqual(sortBoardCards(cards, "start").map((c) => c.rowId), ["r2", "r1"]);
  assert.deepEqual(sortBoardCards(cards, "percent").map((c) => c.rowId), ["r2", "r1"]);
  assert.deepEqual(sortBoardCards(cards, "title").map((c) => c.rowId), ["r2", "r1"]);
});

test("buildBoard populates rich cover thumbnails, progress, overdue flags, and attachment/comment counts", () => {
  const excRow = sheet.rows[1]!;
  const s: Sheet = {
    ...sheet,
    attachments: [
      { id: "att_1" as never, rowId: excRow.id, name: "site.png", mime: "image/png", bytes: 120, dataUrl: "data:image/png;base64,aQ==", caption: "", addedAt: "", addedBy: "" },
    ],
  };
  const b = buildBoard({
    sheet: s,
    groupByColumnId: statusCol.id,
    derived: scheduleSheet(s),
    todayIso: "2030-01-01",
    commentCountOf: (id) => (id === String(excRow.id) ? 3 : 0),
  })!;
  const exc = b.swimlanes[0]!.lanes.flatMap((l) => l.cards).find((c) => c.rowId === String(excRow.id))!;
  assert.equal(exc.coverSrc, "data:image/png;base64,aQ==");
  assert.equal(exc.attachmentCount, 1);
  assert.equal(exc.commentCount, 3);
  assert.equal(exc.isOverdue, true);
});
