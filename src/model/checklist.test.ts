import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ChecklistItemSchema,
  addChecklistItem,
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
