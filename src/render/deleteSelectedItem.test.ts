import { test } from "node:test";
import assert from "node:assert/strict";
import { appendRow, createScheduleSheet } from "../model/factory";
import { useSheetStore } from "../store/sheetStore";
import { useNoticeStore } from "../state/noticeStore";
import { deleteSelectedRowsWithNotice, isDeleteItemKey, isEditableKeyTarget } from "./deleteSelectedItem";

test("isDeleteItemKey accepts bare Delete and Backspace and ignores modifiers or other keys", () => {
  assert.equal(isDeleteItemKey({ key: "Delete", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }), true);
  assert.equal(isDeleteItemKey({ key: "Backspace", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }), true);

  assert.equal(isDeleteItemKey({ key: "Delete", altKey: false, ctrlKey: true, metaKey: false, shiftKey: false }), false);
  assert.equal(isDeleteItemKey({ key: "Delete", altKey: false, ctrlKey: false, metaKey: true, shiftKey: false }), false);
  assert.equal(isDeleteItemKey({ key: "Backspace", altKey: true, ctrlKey: false, metaKey: false, shiftKey: false }), false);
  assert.equal(isDeleteItemKey({ key: "Delete", altKey: false, ctrlKey: false, metaKey: false, shiftKey: true }), false);
  assert.equal(isDeleteItemKey({ key: "Enter", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }), false);
});

test("isEditableKeyTarget handles inputs, toolbars, and item buttons safely", () => {
  assert.equal(isEditableKeyTarget(null), false);

  const origElement = globalThis.Element;
  globalThis.Element = class {} as unknown as typeof Element;
  const makeEl = (matched: string[]) => {
    const el: { closest: (sel: string) => Element | null } = {
      closest(sel: string) {
        const parts = sel.split(",").map((s) => s.trim());
        return parts.some((p) => matched.includes(p)) ? (el as unknown as Element) : null;
      },
    };
    return Object.assign(Object.create(globalThis.Element.prototype), el) as Element;
  };

  try {
    const input = makeEl(["input"]);
    assert.equal(isEditableKeyTarget(input, "[data-card]"), true);

    const toolbarBtn = makeEl(["button"]);
    assert.equal(isEditableKeyTarget(toolbarBtn, "[data-card]"), true);

    const card = makeEl(["button", "[data-card]"]);
    assert.equal(isEditableKeyTarget(card, "[data-card]"), false);

    const calBar = makeEl(["button", "[data-cal-row]"]);
    assert.equal(isEditableKeyTarget(calBar, "[data-cal-row]"), false);
  } finally {
    globalThis.Element = origElement;
  }
});

test("deleteSelectedRowsWithNotice deletes single, subtree, and multiple items with Undo notice", async () => {
  const base = createScheduleSheet("Site Works");
  const nameCol = base.columns[0]!.id;
  const rows = [...base.rows];
  const rParent = appendRow(rows, { [nameCol]: "Foundation" });
  rows.push(rParent);
  const rChild = appendRow(rows, { [nameCol]: "Pour concrete" }, rParent.id);
  rows.push(rChild);
  const rLeaf = appendRow(rows, { [nameCol]: "Fence" });
  rows.push(rLeaf);
  const rExtra = appendRow(rows, { [nameCol]: "Signage" });
  rows.push(rExtra);
  const startCount = rows.length;
  const sheet = { ...base, rows };

  useSheetStore.getState().setSheet(sheet);
  useNoticeStore.getState().dismiss();

  // Single leaf task deletion
  const okLeaf = await deleteSelectedRowsWithNotice([rLeaf.id]);
  assert.equal(okLeaf, true);
  assert.equal(useSheetStore.getState().sheet.rows.some((r) => r.id === rLeaf.id), false);
  assert.equal(useNoticeStore.getState().notice?.text, 'Deleted "Fence".');
  assert.equal(useNoticeStore.getState().notice?.undoAfter, useSheetStore.getState().sheet);

  // Undo restores it
  useSheetStore.getState().undo();
  assert.equal(useSheetStore.getState().sheet.rows.length, startCount);

  // Deleting a parent announces subtree count
  const okParent = await deleteSelectedRowsWithNotice([rParent.id]);
  assert.equal(okParent, true);
  assert.equal(useSheetStore.getState().sheet.rows.length, startCount - 2);
  assert.equal(useNoticeStore.getState().notice?.text, 'Deleted "Foundation" and 1 sub-task.');

  // Deleting multiple items at once
  useSheetStore.getState().undo();
  assert.equal(useSheetStore.getState().sheet.rows.length, startCount);
  const okMulti = await deleteSelectedRowsWithNotice([rParent.id, rExtra.id]);
  assert.equal(okMulti, true);
  assert.equal(useSheetStore.getState().sheet.rows.length, startCount - 3);
  assert.equal(useNoticeStore.getState().notice?.text, "Deleted 3 items.");
});
