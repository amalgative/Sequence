import { test } from "node:test";
import assert from "node:assert/strict";
import { computeAllColumnAutoFitWidths, computeColumnAutoFitWidth } from "./columnAutoFit";
import type { Column, Row } from "./index";
import { COMMANDS } from "../render/grid/gridCommands";

const col = (id: string, name: string, hidden = false): Column =>
  ({ id, name, type: "text", width: 120, hidden }) as Column;

const row = (id: string, parentId: string | null, cells: Record<string, string>): Row =>
  ({ id, parentId, order: id, cells }) as unknown as Row;

test("computeColumnAutoFitWidth sizes by header, cell text, indentation, and clamping", () => {
  const cShort = col("c1", "ID");
  const rows: Row[] = [row("r1", null, { c1: "1" })];
  assert.equal(
    computeColumnAutoFitWidth(cShort, rows, (r, c) => String(r.cells[c.id] ?? "")),
    64,
  );

  const cLong = col("c2", "Task Name");
  const nestedRows: Row[] = [
    row("p", null, { c2: "Phase 1" }),
    row("c", "p", { c2: "Install Architectural Glazing" }),
  ];
  const primaryW = computeColumnAutoFitWidth(cLong, nestedRows, (r, c) => String(r.cells[c.id] ?? ""), {
    primary: true,
  });
  const plainW = computeColumnAutoFitWidth(cLong, nestedRows, (r, c) => String(r.cells[c.id] ?? ""), {
    primary: false,
  });
  assert.ok(primaryW > plainW, "primary column indentation adds extra width");
  assert.ok(primaryW <= 420);

  const veryLongRows: Row[] = [row("x", null, { c2: "A".repeat(120) })];
  assert.equal(
    computeColumnAutoFitWidth(cLong, veryLongRows, (r, c) => String(r.cells[c.id] ?? "")),
    420,
  );
});

test("computeAllColumnAutoFitWidths skips hidden columns and column.autoFit action resizes columns", async () => {
  const [{ demoSheet }, { useSheetStore }, { conductor }] = await Promise.all([
    import("./factory"),
    import("../store/sheetStore"),
    import("../conductor/actions"),
  ]);
  const sheet = demoSheet();
  const widths = computeAllColumnAutoFitWidths(sheet, (r, c) => String(r.cells[c.id] ?? ""));
  for (const c of sheet.columns) {
    if (c.hidden) assert.equal(widths[c.id], undefined);
    else assert.ok(typeof widths[c.id] === "number" && widths[c.id]! >= 64);
  }

  useSheetStore.getState().setSheet(sheet);
  const firstCol = sheet.columns[0]!;
  const r1 = await conductor.dispatch("column.autoFit", { columnId: firstCol.id });
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.result, {
    resized: 1,
    columns: [firstCol.id],
    width: (r1.result as { width: number }).width,
  });

  const rAll = await conductor.dispatch("column.autoFit", { all: true });
  assert.equal(rAll.ok, true);
  assert.ok(((rAll.result as { resized: number }).resized ?? 0) >= 2);
});

test("grid.fillDown fills across every column in a multi-column selection", () => {
  const calls: Array<{ rowId: unknown; colId: unknown; count: number }> = [];
  const fakeCol1 = col("c1", "A");
  const fakeCol2 = col("c2", "B");
  const r1 = row("r1", null, { c1: "1", c2: "2" });
  const r2 = row("r2", null, { c1: "", c2: "" });
  COMMANDS["grid.fillDown"]!({
    store: {
      fillDown: (rowId: unknown, colId: unknown, count: number) => {
        calls.push({ rowId, colId, count });
      },
    } as never,
    row: r1,
    col: fakeCol1,
    rows: [r1, r2],
    rowIndex: 0,
    columns: [fakeCol1, fakeCol2],
    colIndex: 0,
    rangeIds: () => ({ rowIds: [r1.id, r2.id], columnIds: [fakeCol1.id, fakeCol2.id] }),
    collapsed: new Set(),
    setCollapsed: () => {},
    sheet: {} as never,
  });
  assert.deepEqual(calls, [
    { rowId: "r1", colId: "c1", count: 1 },
    { rowId: "r1", colId: "c2", count: 1 },
  ]);
});
