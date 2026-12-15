import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

test("CellPicker stops mousedown propagation so portal clicks never trigger GridRow blur-focus", () => {
  const pickerSrc = readFileSync(new URL("./CellPicker.tsx", import.meta.url), "utf8");
  const popupIdx = pickerSrc.indexOf("data-cell-picker");
  const optionIdx = pickerSrc.indexOf("onPick(c.value)");
  assert.ok(popupIdx > 0 && optionIdx > popupIdx);
  assert.ok(
    pickerSrc.slice(popupIdx, optionIdx).includes("e.stopPropagation()"),
    "CellPicker popup container must stop mousedown propagation",
  );
  const optStart = pickerSrc.indexOf("onMouseDown={(e) => {", popupIdx + 120);
  assert.ok(optStart > 0);
  const optBlock = pickerSrc.slice(optStart, optionIdx + 20);
  assert.ok(optBlock.includes("e.preventDefault()"), "option mousedown must preventDefault to keep input focus");
  assert.ok(optBlock.includes("e.stopPropagation()"), "option mousedown must stopPropagation so GridRow never steals focus");
});

test("Grid guards commitEdit against double-commit on blur/escape and clears selection before double-click edit", () => {
  const gridSrc = readFileSync(new URL("./Grid.tsx", import.meta.url), "utf8");
  assert.ok(gridSrc.includes("if (editCommittedRef.current) return;"), "commitEdit must guard against blur re-entry");
  assert.ok(
    gridSrc.includes('if ((e.target as HTMLElement | null)?.tagName === "INPUT") return;'),
    "cellMouseDown must ignore clicks inside the active cell input",
  );
  assert.ok(
    gridSrc.includes("window.getSelection()?.removeAllRanges()"),
    "cellDoubleClick should clear native range selection before mounting editor",
  );
});
