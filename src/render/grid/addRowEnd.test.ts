import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { useSheetStore } from "../../store/sheetStore";

test("Grid wires data-add-row-end with presentation wrapper and appends at the bottom", () => {
  const src = readFileSync(fileURLToPath(new URL("./Grid.tsx", import.meta.url)), "utf8");
  assert.match(src, /live\.addRow\(undefined,\s*"below"\)/);
  assert.match(
    src,
    /<div\s+role="presentation"\s+style=\{\{\s*height:\s*ADD_ROW_HEIGHT,[\s\S]*?<button[\s\S]*?aria-hidden="true"\s+tabIndex=\{-1\}[\s\S]*?data-add-row-end\s+onClick=\{addRowAtEnd\}/,
  );
});

test("Gantt imports ADD_ROW_HEIGHT and matches Grid's bottom scroll padding", () => {
  const src = readFileSync(fileURLToPath(new URL("../gantt/Gantt.tsx", import.meta.url)), "utf8");
  assert.match(src, /import\s*\{[^}]*\bADD_ROW_HEIGHT\b[^}]*\}\s*from\s*"\.\.\/layout"/);
  assert.match(
    src,
    /className="timeline-surface"\s+style=\{\{\s*flex:\s*"1 1 auto",\s*overflow:\s*"auto",\s*background:\s*"var\(--bg-app\)",\s*paddingBottom:\s*ADD_ROW_HEIGHT\s*\}\}/,
  );
});

test("addRow(undefined, 'below') appends a top-level row at the end even when a mid-sheet child is selected, and undoes in one step", () => {
  const store = useSheetStore.getState();
  store.newSheet();
  const s = () => useSheetStore.getState();
  const first = s().addRow();
  const child = s().addRow(first, "below");
  s().indent(child);
  const third = s().addRow(first, "below");
  const firstCol = s().sheet.columns[0]!.id;
  s().select(child, firstCol);

  const countBefore = s().sheet.rows.length;
  const appended = s().addRow(undefined, "below");
  const rowsAfter = s().sheet.rows;

  assert.equal(rowsAfter.length, countBefore + 1);
  assert.equal(rowsAfter[rowsAfter.length - 1]?.id, appended);
  assert.equal(rowsAfter[rowsAfter.length - 1]?.parentId, null);
  assert.equal(rowsAfter[rowsAfter.length - 2]?.id, third);

  s().undo();
  assert.equal(s().sheet.rows.length, countBefore);
  assert.equal(s().sheet.rows.some((r) => r.id === appended), false);
});
