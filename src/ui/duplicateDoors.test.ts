/**
 * Duplicate's doors (2026-10-07) — Edit ▸ Duplicate and the Gantt bar menu each dispatch
 * `rows.duplicate`, and the menu's result sentence stays quiet because the action shows its own
 * notice with Undo. The grid's row menu is inline JSX in `Grid.tsx` and is driven by the probe
 * (`tools/probes/duplicate-rows.mjs`) rather than here.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { MENUS } from "./MenuBar";
import { describe } from "./resultSentence";
import { barMenuEntries } from "../render/gantt/barMenu";
import { demoSheet } from "../model/factory";
import { rowNameOf } from "../render/scheduleMove";

test("Edit ▸ Duplicate dispatches rows.duplicate, beside Delete row", () => {
  const edit = MENUS.find((m) => m.label === "Edit")!;
  const at = edit.items.findIndex((i) => i.action === "rows.duplicate");
  assert.ok(at >= 0, "no Duplicate in the Edit menu");
  assert.equal(edit.items[at]!.label, "Duplicate");
  assert.equal(edit.items[at + 1]!.action, "row.delete");
});

test("the bar menu's Duplicate copies the RIGHT-CLICKED row", () => {
  const sheet = demoSheet();
  const row = sheet.rows[1]!.id as string;
  const entry = barMenuEntries({ sheet, result: null, rowId: row, identity: "Dana", nameOf: rowNameOf(sheet) }).find((e) => e.id === "duplicate")!;
  assert.equal(entry.action, "rows.duplicate");
  assert.deepEqual(entry.params, { rows: [row] });
  assert.equal(entry.disabled, undefined);
});

test("the result sentence is quiet when the action has said it — and not otherwise", () => {
  assert.deepEqual(describe("rows.duplicate", { duplicated: 2, said: "Duplicated 2 rows." }), { kind: "quiet" });
  // Control: a refusal is still shown.
  assert.notDeepEqual(describe("rows.duplicate", { error: "Select the rows to duplicate first." }), { kind: "quiet" });
});
