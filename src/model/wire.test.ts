import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CellOpSchema,
  entityKey,
  partitionOps,
  RowDeleteOpSchema,
  RowOpSchema,
  SheetOpSchema,
  SheetPresenceSchema,
  validateCellOp,
  WIRE_SCHEMA_VERSION,
  type SheetOp,
} from "./wire";
import { demoSheet } from "./factory";
import { isDerivedColumn } from "./column";

const sheet = demoSheet();
const nameCol = sheet.columns[0];
const durationCol = sheet.columns.find((c) => c.system === "duration")!;
const startCol = sheet.columns.find((c) => c.system === "start")!;
const floatCol = sheet.columns.find((c) => c.system === "totalFloat")!;

const cell = (columnId: string, value: unknown = "x"): SheetOp =>
  CellOpSchema.parse({
    kind: "cell",
    sheetId: "s1",
    rowId: "r1",
    columnId,
    value,
    ts: 1,
    author: "A",
  });

test("the fixture has BOTH authored and derived columns, or nothing below holds", () => {
  // The control. A5's whole claim is about the difference between them.
  assert.equal(isDerivedColumn(nameCol), false);
  assert.equal(isDerivedColumn(durationCol), false, "duration is typed by a person");
  assert.equal(isDerivedColumn(startCol), true, "start is computed");
  assert.equal(isDerivedColumn(floatCol), true);
});

// ---------------------------------------------------------------------------
// A5 — sync the inputs, never the outputs
// ---------------------------------------------------------------------------

test("⚠ A5 — a cell op naming a DERIVED column is REFUSED", () => {
  // Replicating a computed date means two clients that merely recalculated at
  // different moments fight over it under LWW, and whoever's packet arrives
  // second wins a value neither person typed.
  assert.deepEqual(validateCellOp(cell(startCol.id) as never, sheet.columns), {
    ok: false,
    reason: "derived-column",
  });
  assert.deepEqual(validateCellOp(cell(floatCol.id) as never, sheet.columns), {
    ok: false,
    reason: "derived-column",
  });
});

test("an authored column replicates — the control for the refusals above", () => {
  assert.deepEqual(validateCellOp(cell(nameCol.id) as never, sheet.columns), { ok: true });
  assert.deepEqual(validateCellOp(cell(durationCol.id, "5d") as never, sheet.columns), { ok: true });
});

test("a column this sheet does not have is refused, not guessed", () => {
  assert.deepEqual(validateCellOp(cell("col_nope") as never, sheet.columns), {
    ok: false,
    reason: "unknown-column",
  });
});

test("⚠ refused ops are REPORTED, never silently dropped", () => {
  // Invariant 8. A client whose op vanished because it named a derived column
  // has a bug, and swallowing it makes that bug undiscoverable — the author
  // watches their edit disappear and nothing says why.
  const ops = [cell(nameCol.id), cell(startCol.id), cell(durationCol.id, "2d")];
  const { accepted, refused } = partitionOps(ops, sheet.columns);
  assert.equal(accepted.length, 2);
  assert.equal(refused.length, 1);
  assert.equal(refused[0].reason, "derived-column");
});

test("row and rowDelete ops pass the cell gate untouched", () => {
  // They name no column, so there is nothing for A5 to refuse.
  const row = RowOpSchema.parse({
    kind: "row",
    sheetId: "s1",
    rowId: "r1",
    parentId: null,
    order: "m",
    ts: 1,
    author: "A",
  });
  const del = RowDeleteOpSchema.parse({
    kind: "rowDelete",
    sheetId: "s1",
    rowId: "r1",
    ts: 2,
    author: "A",
  });
  const { accepted, refused } = partitionOps([row, del], sheet.columns);
  assert.equal(accepted.length, 2);
  assert.equal(refused.length, 0);
});

// ---------------------------------------------------------------------------
// §2.1 — per-cell entity, row as the tombstone unit
// ---------------------------------------------------------------------------

test("§13.3 — two columns of ONE row are different LWW entities", () => {
  // "Concurrent edits to different cells apply live to everyone." If the entity
  // were the row, two people editing different columns would collide and one
  // would be told they lost — the precise thing the clause rules out.
  const a = entityKey(cell(nameCol.id));
  const b = entityKey(cell(durationCol.id));
  assert.notDeepEqual(a, b);
  assert.equal(a.scope, b.scope, "…while staying in the same room");
});

test("the same cell in two SHEETS is two entities", () => {
  const a = entityKey(cell(nameCol.id));
  const b = entityKey(
    CellOpSchema.parse({
      kind: "cell",
      sheetId: "s2",
      rowId: "r1",
      columnId: nameCol.id,
      value: "x",
      ts: 1,
      author: "A",
    }),
  );
  assert.notDeepEqual(a, b);
});

test("⚠ a row delete keys on the ROW — the tombstone unit", () => {
  const del = RowDeleteOpSchema.parse({
    kind: "rowDelete",
    sheetId: "s1",
    rowId: "r1",
    ts: 2,
    author: "A",
  });
  assert.deepEqual(entityKey(del), { scope: "s1", id: "r1" });
});

// ---------------------------------------------------------------------------
// Schema discipline
// ---------------------------------------------------------------------------

test("⚠ there is no cell DELETE — clearing a cell is an edit", () => {
  // A tombstone is for a row that is gone. Conflating "someone cleared a cell"
  // with "someone deleted the row" makes §13.4's history unauditable.
  const kinds = SheetOpSchema.options.map((o) => o.shape.kind.value);
  // ⚠ `resourceCalendar` (wire 1.1.0) is a person's whole calendar, written or cleared — not a cell.
  // ⚠ `recurrence` (wire 1.2.0) is a recurring task's whole pattern, written or cleared — not a cell.
  // ⚠ `column` (wire 1.3.0) is a column's whole shared definition, or its deletion — not a cell either.
  // ⚠ `scenario` (wire 1.4.0) is one part of a shared scenario, written or cleared — not a cell.
  assert.deepEqual(kinds.sort(), ["cell", "column", "recurrence", "resourceCalendar", "row", "rowDelete", "scenario"]);
  assert.deepEqual(validateCellOp(cell(nameCol.id, null) as never, sheet.columns), { ok: true });
});

test("an op with an unknown field is refused rather than passed through", () => {
  // The OP is strict; only the cell VALUE is loose (A15 — TypeScript owns the
  // cell content). A typo'd key that parsed silently would sync nothing.
  assert.equal(
    CellOpSchema.safeParse({
      kind: "cell",
      sheetId: "s1",
      rowId: "r1",
      columnId: "c1",
      value: "x",
      ts: 1,
      author: "A",
      nope: true,
    }).success,
    false,
  );
});

test("a stamp must carry a Lamport ts and an author, both usable", () => {
  const bad = { kind: "cell", sheetId: "s1", rowId: "r1", columnId: "c1", value: "x" };
  assert.equal(CellOpSchema.safeParse({ ...bad, ts: -1, author: "A" }).success, false);
  assert.equal(CellOpSchema.safeParse({ ...bad, ts: 1.5, author: "A" }).success, false);
  assert.equal(CellOpSchema.safeParse({ ...bad, ts: 1, author: "" }).success, false);
  assert.equal(CellOpSchema.safeParse({ ...bad, ts: 0, author: "A" }).success, true);
});

test("the schema carries a version, because the servers repo vendors it", () => {
  assert.match(WIRE_SCHEMA_VERSION, /^\d+\.\d+\.\d+$/);
});

// ---------------------------------------------------------------------------
// §13.3 — a sheet-shaped presence
// ---------------------------------------------------------------------------

test("the presence schema REFUSES things, or nothing below means anything", () => {
  // The control. Every assertion after this one is "…and this parses", which is
  // worth nothing from a schema that parses whatever it is handed.
  assert.equal(SheetPresenceSchema.safeParse({ sheetId: "" }).success, false);
  assert.equal(SheetPresenceSchema.safeParse({}).success, false, "a presence names a sheet");
  assert.equal(
    SheetPresenceSchema.safeParse({ sheetId: "s1", rowId: "" }).success,
    false,
    "an empty row id is not a row",
  );
  assert.equal(
    SheetPresenceSchema.safeParse({ sheetId: "s1", nope: true }).success,
    false,
    "strict — a typo'd key would silently report the wrong position",
  );
});

test("⚠ the editor's {x, y} cursor is NOT a sheet presence", () => {
  // The whole reason this shape exists. A markup lives at a canvas point; a cell
  // lives at a row and a column, and §2.6's filter has to ask "may this reader
  // see that ROW?" — which a pair of numbers cannot be asked.
  assert.equal(
    SheetPresenceSchema.safeParse({ sheetId: "s1", cursor: { x: 10, y: 20 } }).success,
    false,
  );
});

test("§13.3 — all four anchor combinations are legitimate", () => {
  // Not laxity: narrowing has to land on a state a reader already sees for
  // innocent reasons, so each of these must be expressible.
  const p = (rowId: string | null, columnId: string | null) =>
    SheetPresenceSchema.parse({ sheetId: "s1", rowId, columnId });
  assert.deepEqual(p("r1", "c1"), { sheetId: "s1", rowId: "r1", columnId: "c1", editing: false });
  assert.equal(p("r1", null).columnId, null, "a whole-row selection — and a withheld column");
  assert.equal(p(null, "c1").rowId, null, "a whole-column selection");
  assert.deepEqual(p(null, null), {
    sheetId: "s1",
    rowId: null,
    columnId: null,
    editing: false,
  });
});

test("⚠ a withheld column is byte-identical to a whole-row selection", () => {
  // §13.3's indistinguishability claim, asserted rather than described. If these
  // two ever differed, "that person is somewhere you may not look" would be
  // readable off the wire — the one fact §14.2 exists to avoid stating.
  const rowSelection = SheetPresenceSchema.parse({ sheetId: "s1", rowId: "r1" });
  const columnWithheld = SheetPresenceSchema.parse({
    sheetId: "s1",
    rowId: "r1",
    columnId: null,
    editing: false,
  });
  assert.deepEqual(rowSelection, columnWithheld);
});

test("⚠ presence defaults to present-and-nowhere, never to a position", () => {
  // Fail-closed on both axes: a client that reports only its sheet claims no
  // cell, and an absent `editing` never claims somebody is typing — which would
  // put a lock-shaped warning on a cell nobody is in.
  assert.deepEqual(SheetPresenceSchema.parse({ sheetId: "s1" }), {
    sheetId: "s1",
    rowId: null,
    columnId: null,
    editing: false,
  });
});
