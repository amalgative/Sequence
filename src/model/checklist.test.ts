import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHECKLIST_TEMPLATES,
  ChecklistItemSchema,
  addChecklistItem,
  applyChecklistTemplate,
  checklistProgress,
  removeChecklistItem,
  renameChecklistItem,
  toggleChecklistItem,
} from "./checklist";

test("checklist CRUD and progress calculations", () => {
  assert.equal(checklistProgress(undefined), null);
  assert.equal(checklistProgress([]), null);

  let items = addChecklistItem([], "Verify rebar clearances", "chk_1");
  items = addChecklistItem(items, "Confirm concrete pour slot", "chk_2");
  items = addChecklistItem(items, "   ", "chk_empty");
  assert.equal(items.length, 2);
  ChecklistItemSchema.array().parse(items);
  assert.deepStrictEqual(checklistProgress(items), { done: 0, total: 2, percent: 0 });

  items = toggleChecklistItem(items, "chk_1");
  assert.deepStrictEqual(checklistProgress(items), { done: 1, total: 2, percent: 50 });

  items = renameChecklistItem(items, "chk_2", "Book pump truck");
  assert.equal(items[1]!.text, "Book pump truck");

  items = toggleChecklistItem(items, "chk_2", true);
  assert.deepStrictEqual(checklistProgress(items), { done: 2, total: 2, percent: 100 });

  items = removeChecklistItem(items, "chk_1");
  assert.equal(items.length, 1);
  assert.deepStrictEqual(checklistProgress(items), { done: 1, total: 1, percent: 100 });
});

test("applyChecklistTemplate appends template steps and dedupes case-insensitively", () => {
  const tpl = CHECKLIST_TEMPLATES[0]!;
  const initial = addChecklistItem([], tpl.items[0]!.toLowerCase(), "chk_existing");
  const applied = applyChecklistTemplate(initial, tpl.id);
  assert.equal(applied.length, tpl.items.length);
  assert.equal(applied[0]!.id, "chk_existing");

  // Re-applying same template produces zero duplicates
  const reapplied = applyChecklistTemplate(applied, tpl.id);
  assert.equal(reapplied.length, tpl.items.length);

  // Unknown template returns copy unchanged
  const unknown = applyChecklistTemplate(applied, "no-such-template");
  assert.deepStrictEqual(unknown, applied);
});
