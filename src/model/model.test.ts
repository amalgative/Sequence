import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ColumnSchema,
  FIRST_ORDER,
  RowSchema,
  SheetSchema,
  ancestorsOf,
  childrenOf,
  descendantsOf,
  depthOf,
  idSchema,
  isDerived,
  newId,
  rowRole,
  wbsCodes,
  type Row,
} from "./index";

test("ids are prefixed, opaque, and kind-checked", () => {
  const row = newId("row");
  assert.match(row, /^row_[0-9a-f]{22}$/);
  assert.equal(idSchema("row").safeParse(row).success, true);
  // A column id must not pass where a row id is wanted — spec.md §1.4.
  assert.equal(idSchema("row").safeParse(newId("column")).success, false);
});

test("row role is emergent, and children win over zero duration", () => {
  // `order` is required and has no default — D14, and `row.ts` says why a default
  // would be a duplicate key waiting to happen. Two rows in different sibling sets
  // may share one, which is what these two do.
  const parent = RowSchema.parse({ id: newId("row"), order: FIRST_ORDER });
  const child = RowSchema.parse({ id: newId("row"), parentId: parent.id, order: FIRST_ORDER });
  assert.equal(rowRole([child], 5), "summary");
  // A summary spanning zero days is still a summary, not a milestone.
  assert.equal(rowRole([child], 0), "summary");
  assert.equal(rowRole([], 0), "milestone");
  assert.equal(rowRole([], 5), "task");
});

function tree(): Row[] {
  const a = RowSchema.parse({ id: newId("row"), order: "n" });
  const b = RowSchema.parse({ id: newId("row"), parentId: a.id, order: "n" });
  const c = RowSchema.parse({ id: newId("row"), parentId: b.id, order: "n" });
  const d = RowSchema.parse({ id: newId("row"), order: "t" });
  return [a, b, c, d];
}

test("hierarchy walks in both directions", () => {
  const [a, b, c, d] = tree();
  const rows = [a, b, c, d];
  assert.deepEqual(childrenOf(rows, null).map((r) => r.id), [a.id, d.id]);
  assert.deepEqual(descendantsOf(rows, a.id).map((r) => r.id), [b.id, c.id]);
  assert.deepEqual(ancestorsOf(rows, c.id).map((r) => r.id), [b.id, a.id]);
  assert.equal(depthOf(rows, c.id), 2);
  assert.equal(depthOf(rows, a.id), 0);
});

test("WBS codes are positional and regenerate, never stored", () => {
  const [a, b, c, d] = tree();
  const codes = wbsCodes([a, b, c, d]);
  assert.equal(codes.get(a.id), "1");
  assert.equal(codes.get(b.id), "1.1");
  assert.equal(codes.get(c.id), "1.1.1");
  assert.equal(codes.get(d.id), "2");
  // Reorder the top level: codes move, identity does not.
  const recoded = wbsCodes([d, a, b, c]);
  assert.equal(recoded.get(d.id), "1");
  assert.equal(recoded.get(a.id), "2");
});

test("derived column types are marked, so plan.md A5 can be enforced", () => {
  assert.equal(isDerived("formula"), true);
  assert.equal(isDerived("createdAt"), true);
  assert.equal(isDerived("text"), false);
  assert.equal(isDerived("duration"), false);
});

test("a sheet is not a schedule until it says so", () => {
  const sheet = SheetSchema.parse({ id: newId("sheet"), name: "Punch list" });
  assert.equal(sheet.scheduleEnabled, false);
  assert.equal(sheet.schedule.dataDate, null);
  // spec.md §4.7 — the data date is an input, never Date.now().
  assert.equal(sheet.schedule.outOfSequence, "retainedLogic");
  assert.equal(sheet.schedule.criticalThresholdDays, 0);
});

test("columns reject unknown keys but pass through type-specific options", () => {
  const col = ColumnSchema.parse({
    id: newId("column"),
    name: "Status",
    type: "dropdown",
    options: { values: ["Not started", "In progress", "Delayed"] },
  });
  assert.deepEqual(col.options.values, ["Not started", "In progress", "Delayed"]);
  assert.equal(
    ColumnSchema.safeParse({ id: newId("column"), name: "X", type: "text", bogus: 1 }).success,
    false,
  );
});
