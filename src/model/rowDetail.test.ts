import { test } from "node:test";
import assert from "node:assert/strict";
import { DETAIL_SECTIONS, rowDetailFields } from "./rowDetail";
import { demoSheet } from "./factory";
import { scheduleSheet } from "../engine/bridge";

const sheet = demoSheet();
const result = scheduleSheet(sheet)!;
const row = sheet.rows[1];
const fieldsOf = () => rowDetailFields(sheet.columns, row, result.tasks.get(row.id), undefined);

test("the fixture has hidden columns, or the assertion below proves nothing", () => {
  // ⚠ The control. §3.7's whole clause is about hidden columns, and a demo sheet
  // with none would let a broken implementation pass.
  assert.ok(sheet.columns.some((c) => c.hidden), "the demo sheet must ship hidden columns");
  assert.ok(sheet.columns.some((c) => !c.hidden));
});

test("§3.7 — EVERY column appears, hidden ones included and marked", () => {
  const fields = fieldsOf();
  assert.equal(fields.length, sheet.columns.length, "a column is missing from the detail panel");
  assert.deepEqual(
    fields.map((f) => f.columnId),
    sheet.columns.map((c) => c.id),
    "fields must follow the SHEET's column order, so the panel and the grid agree",
  );
  const hidden = fields.filter((f) => f.hidden);
  assert.ok(hidden.length > 0, "hidden columns must be present and marked, not omitted");
});

test("a hidden column that carries a value still READS — it is the only place it can", () => {
  // The constraint block, §4.7's progress columns and §5.2's variances all ship
  // hidden. On a normal sheet this panel is the only surface that shows them.
  const durationCol = sheet.columns.find((c) => c.system === "duration")!;
  const fields = fieldsOf();
  const duration = fields.find((f) => f.columnId === durationCol.id)!;
  assert.ok(duration.text.length > 0, "an authored cell must read through");
  assert.equal(duration.empty, false);
});

test("engine-owned columns are marked derived and read from the RESULT, not the cell", () => {
  // A5 — derived values never live in a cell, so a panel reading `row.cells`
  // would show Start as blank on every row.
  const startCol = sheet.columns.find((c) => c.system === "start")!;
  const start = fieldsOf().find((f) => f.columnId === startCol.id)!;
  assert.equal(start.derived, true, "Start must be marked derived, so nothing offers to edit it");
  assert.match(start.text, /^\d{4}-\d{2}-\d{2}$/, "Start must read the scheduled date");
  assert.equal(row.cells[startCol.id], undefined, "the control — it is NOT in the cell");
});

test("⚠ an unbaselined variance is empty, not zero", () => {
  // "An unbaselined row is not zero variance." The panel shows a dash; a `0`
  // would claim the row is on plan against a plan nobody set.
  const varCol = sheet.columns.find((c) => c.system === "finishVariance")!;
  const v = fieldsOf().find((f) => f.columnId === varCol.id)!;
  assert.equal(v.text, "");
  assert.equal(v.empty, true);
});

test("with no schedule result the panel still lists every column", () => {
  // A sheet with the schedule off (§1.2) is a plain table, and §3.7 applies to
  // it too — "any row opens into a detail panel".
  const fields = rowDetailFields(sheet.columns, row, undefined, undefined);
  assert.equal(fields.length, sheet.columns.length);
});

test("⚠ every unbuilt section names the spec section AND what blocks it", () => {
  // A panel that silently omitted comments, attachments and linked records would
  // look complete while delivering half of §3.7. Showing them as blocked is what
  // makes the gap hard to lose.
  //
  // ⚠ **This count has moved TWICE on 2026-07-31, and the failure was the point
  // both times** — the activity log (§13.4), then comments (§13.1). A "not built"
  // list is the one piece of state that rots by other work SUCCEEDING: it starts
  // telling somebody a capability is missing while it renders on the same screen.
  // Pinning the number turns that into a failing test instead of stale copy.
  const unbuilt = DETAIL_SECTIONS.filter((s) => !s.built);
  assert.equal(unbuilt.length, 1, "§3.7 lists six parts; five are built");
  for (const s of unbuilt) {
    assert.match(s.spec, /^§/, `${s.id} must point at a spec section`);
    assert.ok(s.blockedBy && s.blockedBy.length > 8, `${s.id} must say what blocks it`);
  }
  for (const s of DETAIL_SECTIONS.filter((s) => s.built)) {
    assert.equal(s.blockedBy, undefined, "a built section cannot claim to be blocked");
  }
});

test("rowDetailFields renders computed formula column values via FormulaCellReader", () => {
  const formulaCol = { ...sheet.columns[0]!, id: "col_formula" as never, name: "ChangeTotal", type: "formula" as const, hidden: false, formula: "=1500" };
  const cols = [...sheet.columns, formulaCol];
  const fields = rowDetailFields(
    cols,
    row,
    result.tasks.get(row.id),
    undefined,
    null,
    sheet.rows.map((r) => String(r.id)),
    undefined,
    undefined,
    (_r, col) => (col.id === formulaCol.id ? { text: "1500", value: 1500 } : null),
  );
  const f = fields.find((x) => x.columnId === formulaCol.id)!;
  assert.equal(f.text, "1500");
  assert.equal(f.empty, false);
  assert.equal(f.value, 1500);
});
